/**
 * The work behind the picture. The game is on screen long before it is complete, so everything that is still to be done goes onto one list,
 * in the order of need, and is done in slices small enough for nobody to notice: a few milliseconds of every frame.
 *
 * Backlog  the list. A piece of work is a generator; every `yield` is a point where the frame may be cut:
 *            yield              carry on when there is time
 *            yield promise      sleep until it is settled (others go on meanwhile)
 *            yield 'card'       what follows sends something large to the graphics card: wait until it has swallowed the last delivery
 *            yield 'program'    what follows draws with a program for the first time, which costs the driver 30 to 150 ms on a Mac, once,
 *                               whatever we do: one at a time, and with a good gap in between while somebody is flying
 * Warmer   what there is to do for the graphics card: programs are handed over early and compiled side by side on the driver's own threads
 *          while pictures are uploaded; then each is drawn once into a few pixels, in the very state of the real frame (formats, samples, depth, blending).
 */
import * as THREE from 'three';
import type { Engine } from '../render/engine.ts';
import { shareLight } from '../render/env.ts';
import { encodeOutput } from '../render/light/encode.ts';
import { LAYER_FX } from '../render/passes.ts';

export type Step = void | Promise<unknown> | 'card' | 'program';
export type Work = Generator<Step, void, unknown>;
/** blank: nobody sees a picture yet, or nobody is looking. menu, flight, dive, crash: what the player is doing. still: tour and invoice. */
export type Pace = 'blank' | 'menu' | 'flight' | 'dive' | 'crash' | 'still';
/** Main thread per frame, pause between two first draws (both ms), and what may be worked on: ranks up to this one, and of those that may be drawn for the first time (nobody flies through a hitch for a Moon he may never see). */
const PACES: Record<Pace, { ms: number; gap: number; rank: number; first: number }> = {
  blank: { ms: 10, gap: 0, rank: 99, first: 99 }, menu: { ms: 7, gap: 20, rank: 99, first: 99 }, flight: { ms: 2.5, gap: 450, rank: 99, first: 9 },
  dive: { ms: 8, gap: 100, rank: 9, first: 9 }, crash: { ms: 1.5, gap: 200, rank: 9, first: 9 }, still: { ms: 5, gap: 60, rank: 99, first: 99 },
};
/** Seconds before the ship arrives by which everything should have been drawn once. */
const SPARE = 0.8;
/** A wedged driver must not strand the player. */
const PATIENCE = 15_000;
const channel = new MessageChannel(), turns: (() => void)[] = []; channel.port1.onmessage = () => turns.shift()?.();
/** Let the browser breathe. Unlike a timer this is not slowed down in a background tab. */
export const turn = () => new Promise<void>((ok) => { turns.push(ok); channel.port2.postMessage(0); });
const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

interface Job { name: string; rank: number; seq: number; work: Work; asleep: boolean; next: Step; oops: unknown; ok(): void; bad(e: unknown): void }

export class Backlog {
  private jobs: Job[] = []; private seq = 0; private pumping = false; private pace_: Pace = 'blank';
  private fence: WebGLSync | null = null; private fenced = 0; private drew = -1e9;
  /** Milliseconds the last slice took: the frame it was in says nothing about the graphics card. */
  spent = 0;
  /** What was done in it, for whoever wonders why a frame came late. */
  did = '';
  /** Seconds until the ship comes down on something that is still being built; and how many first draws that takes. In a hurry the hitches stand closer together, rather than all in the one frame that opens the town. */
  due = Infinity; left: () => number = () => 0;
  constructor(private gl: WebGL2RenderingContext) {}

  get pace(): Pace { return this.pace_; }
  set pace(p: Pace) { this.pace_ = p; if (p === 'blank') this.kick(); }
  /** Frames are not what they were: something is being built between them, or the card is still busy with it. */
  get busy(): boolean { return this.spent > 0.6 || !!this.fence || performance.now() - this.drew < 120; }
  /** Names of what is still to be done, for the curious. */
  get open(): string[] { return this.jobs.map((j) => j.name); }

  add(name: string, rank: number, work: Work): Promise<void> {
    const done = new Promise<void>((ok, bad) => { this.jobs.push({ name, rank, seq: this.seq++, work, asleep: false, next: undefined, oops: null, ok, bad }); });
    this.jobs.sort((a, b) => a.rank - b.rank || a.seq - b.seq); this.kick(); return done;
  }
  /** Once per frame, after it has been drawn. */
  tick(): void { this.spent = 0; this.did = ''; if (this.pace_ !== 'blank' && this.jobs.length) { const t = performance.now(); this.slice(); this.spent = performance.now() - t; } }

  /** Nobody draws frames: turn by turn, as fast as the page allows. */
  private kick(): void { if (!this.pumping && this.pace_ === 'blank') { this.pumping = true; void this.pump(); } }
  private async pump(): Promise<void> { while (this.pace_ === 'blank' && this.jobs.length) { const did = this.slice(); await (did ? turn() : pause(document.hidden ? 60 : 2)); } this.pumping = false; }

  private slice(): boolean {
    let { ms, gap } = PACES[this.pace_]; const { rank, first } = PACES[this.pace_], from = performance.now(); let did = false; this.look();
    if (this.pace_ === 'flight' && this.due < 60) { gap = Math.max(50, Math.min(gap, ((this.due - SPARE) * 1000) / Math.max(1, this.left()))); if (this.due < 6) ms = 5; }
    do { const j = this.jobs.find((x) => !x.asleep && x.rank <= (x.next === 'program' ? first : rank) && this.may(x.next, gap)); if (!j) break; did = true; this.step(j); } while (performance.now() - from < ms);
    return did;
  }
  private may(s: Step, gap: number): boolean { return typeof s !== 'string' || (!this.fence && (s === 'card' || performance.now() - this.drew >= gap)); }
  private step(j: Job): void {
    const heavy = j.next, what = typeof heavy === 'string' ? `${j.name} (${heavy})` : j.name; j.next = undefined; let r: IteratorResult<Step, void>; if (this.pace_ !== 'blank' && !this.did.includes(what)) this.did += `${this.did && ', '}${what}`;
    try { const e = j.oops; j.oops = null; r = e ? j.work.throw(e) : j.work.next(); } catch (e) { this.drop(j); j.bad(e); return; }
    if (typeof heavy === 'string') { this.fence ??= this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0); this.gl.flush(); this.fenced = performance.now(); if (heavy === 'program') this.drew = this.fenced; }
    if (r.done) { this.drop(j); j.ok(); return; }
    if (typeof r.value === 'string') j.next = r.value; else if (r.value) { j.asleep = true; r.value.catch((e: unknown) => { j.oops = e ?? new Error('failed'); }).then(() => { j.asleep = false; }); }
  }
  private drop(j: Job): void { const i = this.jobs.indexOf(j); if (i >= 0) this.jobs.splice(i, 1); }
  /** Has the card swallowed the last delivery? */
  private look(): void {
    const { gl, fence } = this; if (!fence) return; const s = gl.isContextLost() ? gl.WAIT_FAILED : gl.clientWaitSync(fence, 0, 0);
    if (s !== gl.TIMEOUT_EXPIRED || performance.now() - this.fenced > PATIENCE) { gl.deleteSync(fence); this.fence = null; this.onDry?.(performance.now()); }
  }
  /** Told whenever the card has caught up. */
  onDry: ((now: number) => void) | null = null;
}

export type Drawable = THREE.Mesh & { count?: number };
/** One program: whose it is, when it was asked for, when the driver had compiled it, when it was drawn first and how long that took (ms, page clock). */
export interface Built { name: string; of: string; asked: number; linked: number; drawn: number; cost: number }
interface Program { name: string; type: string; isReady(): boolean }
/** Parts of the engine that are nobody else's business. */
interface Inside { shadows: { depthOf(m: Drawable, of: THREE.Material): THREE.Material }; chain: { rt10(w: number, h: number): THREE.WebGLRenderTarget } }
const NOWHERE = new THREE.Scene(), SCREEN = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

export class Warmer {
  readonly built: Built[] = [];
  private sent = new WeakMap<THREE.Texture, number>(); private seen = new Set<string>(); private asked = new Map<Program, Built>(); private open: Built[] = [];
  private ten: THREE.WebGLRenderTarget | null = null; private pit: WebGLFramebuffer | null = null; private readonly sun = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  /** off: everything is compiled and drawn when it is first seen. For screenshots, which see little and do not mind a hitch. */
  constructor(private E: Engine, private work: Backlog, private off = false) { work.onDry = (now) => { for (const b of this.open) b.cost = Math.round((now - b.drawn) * 10) / 10; this.open.length = 0; }; }
  /** Programs that have been asked for and not been drawn yet. */
  get pending(): number { let n = 0; for (const b of this.asked.values()) if (!b.drawn) n++; return n; }

  /** Hand the programs of these meshes to the driver. Needs neither pictures nor numbers, so do it as early as possible. */
  *ask(o: THREE.Object3D, of: string): Work { if (this.off) return; shareLight(o); for (const m of drawables(o)) { this.compile(m, of); yield; } }

  /** Everything about `o` that would make a frame wait: pictures up, programs built and drawn once, geometry up. Costs nothing where nothing is new, so call it after every load. */
  *ready(o: THREE.Object3D, of: string): Work {
    if (this.off) return; shareLight(o); const list = drawables(o);
    for (const x of new Set(list.flatMap((m) => this.pictures(m)))) if (this.sent.get(x) !== x.version && x.version) { yield 'card'; this.sent.set(x, x.version); this.E.renderer.initTexture(x); }
    for (const m of list) { this.compile(m, of); yield; }
    yield* this.linked(list.flatMap((m) => [...materials(m), ...this.depths(m)]));
    for (const m of list) {
      const k = this.key(m, materials(m)), d = this.depths(m), kd = d.length ? `sun ${this.key(m, d)}` : '';
      if (!this.seen.has(k)) { this.seen.add(k); yield 'program'; this.first(() => this.dab(m), of, materials(m)); }
      if (kd && !this.seen.has(kd)) { this.seen.add(kd); yield 'program'; this.first(() => this.shade(m), of, d); }
    }
    // Lots of numbers in few deliveries. What has not changed since is not sent again.
    for (let i = 0; i < list.length; ) { const some: Drawable[] = []; for (let bytes = 0; i < list.length && (bytes < 3e6 || !some.length); i++) { some.push(list[i]); bytes += weight(list[i]); } yield 'card'; this.unload(some); }
  }

  /** The lens, the mirrors, the light of the streets: programs that hang on no mesh. What draws straight onto the page is only compiled, its first draw is the first picture. */
  *lenses(mats: readonly THREE.Material[]): Work {
    if (this.off) return; const quads = mats.map((x) => new THREE.Mesh(SCREEN, x) as Drawable); for (const q of quads) { this.compile(q, 'light'); yield; }
    yield* this.linked(mats);
    for (const q of quads) { const x = q.material as THREE.Material, k = `lens ${x.uuid}`; if (this.seen.has(k) || PAGE.test(x.name)) continue; this.seen.add(k); yield 'program'; this.first(() => this.pass(q, TEN.test(x.name) ? this.rt10 : this.E.twins.fx), 'light', [x]); }
  }

  /** What was true of the old targets is not true of the new ones. */
  forget(): void { this.seen.clear(); this.ten?.dispose(); this.ten = null; }

  /** The driver has finished all of these. Asking about one is free; using one that is not finished stops the page. */
  private *linked(mats: readonly THREE.Material[]): Work {
    const from = performance.now(), wait = new Set(mats);
    for (;;) {
      for (const m of wait) if (this.program(m)?.isReady() !== false) wait.delete(m); for (const [p, b] of this.asked) if (!b.linked && p.isReady()) b.linked = performance.now();
      if (!wait.size || performance.now() - from > PATIENCE) return; yield pause(document.hidden ? 100 : 5);
    }
  }
  private program(m: THREE.Material): Program | undefined { return (this.E.renderer.properties as unknown as { get(m: THREE.Material): { currentProgram?: Program } }).get(m).currentProgram; }
  private write(p: Program, of: string, t: number): Built { let b = this.asked.get(p); if (!b) this.asked.set(p, (b = { name: p.name || p.type, of, asked: t, linked: 0, drawn: 0, cost: 0 })); return b; }
  /** Draws with programs that may never have been used, and writes down when that was. */
  private first(draw: () => void, of: string, mats: readonly THREE.Material[]): void {
    const t = performance.now(); draw(); for (const m of mats) { const p = this.program(m); if (!p) continue; const b = this.write(p, of, t); if (b.drawn) continue; b.drawn = t; b.linked ||= t; this.built.push(b); this.open.push(b); }
  }
  /** Same pipeline, same key: program, what it draws into, and the shape of the numbers it is fed. */
  private key(m: Drawable, mats: readonly THREE.Material[]): string {
    const G = m.geometry.attributes, a = Object.keys(G).sort().map((k) => { const x = G[k] as THREE.BufferAttribute; return `${k}${x.itemSize}${x.normalized ? 'n' : ''}${(x.array ?? (x as unknown as THREE.InterleavedBufferAttribute).data?.array)?.constructor.name}`; }).join();
    return `${mats.map((x) => x.uuid).join()}|${m.layers.mask & 3}|${m.type}|${!!(m as unknown as THREE.InstancedMesh).instanceColor}|${a}`;
  }

  private compile(m: Drawable, of: string): void {
    const { renderer: r, scene, camera } = this.E, T = this.E.twins, before = new Set(r.info.programs as unknown as Program[]), t = performance.now(), was = r.getRenderTarget(), layers = camera.layers.mask, lone = m.geometry === SCREEN;
    const root = top(m), guest = root !== scene && !lone; if (guest) { scene.add(root); root.updateMatrixWorld(); } // lit like the rest
    if (m.layers.mask & 1 && !lone) materials(m).forEach(encodeOutput); r.setRenderTarget(T.hdr); camera.layers.set(0); camera.layers.enable(LAYER_FX);
    try { r.compile(alias(m), camera, lone ? NOWHERE : scene); for (const d of this.depths(m)) r.compile(alias(m, d), camera, NOWHERE); } // the sun's own pass knows no lights and no fog
    finally { if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
    for (const p of r.info.programs as unknown as Program[]) if (!before.has(p)) this.write(p, of, t);
  }
  /** What this mesh looks like to the sun; empty = it throws no shadow. */
  private depths(m: Drawable): THREE.Material[] {
    if (!m.castShadow || !(m.layers.mask & 1) || !this.E.renderer.shadowMap.enabled || !this.E.quality.shadow) return [];
    return m.customDepthMaterial ? [m.customDepthMaterial] : materials(m).map((x) => (this.E as unknown as Inside).shadows.depthOf(m, x));
  }

  /** Textures of a mesh, except those that are rendered here. Our surfaces hang theirs into a stock shader at compile time: three keeps the finished list. */
  private pictures(m: Drawable): THREE.Texture[] {
    const P = this.E.renderer.properties as unknown as { get(m: THREE.Material): { uniforms?: Record<string, THREE.IUniform> } }, out: THREE.Texture[] = [];
    for (const x of materials(m)) for (const u of [...Object.values(P.get(x).uniforms ?? {}), ...Object.values((x as THREE.ShaderMaterial).uniforms ?? {}), ...Object.values(x)] as (THREE.IUniform | null)[]) for (const t of [u?.value ?? u].flat() as (THREE.Texture & { isRenderTargetTexture?: boolean; isDepthTexture?: boolean; isExternalTexture?: boolean })[]) if (t?.isTexture && !t.isRenderTargetTexture && !t.isDepthTexture && !t.isExternalTexture) out.push(t);
    return out;
  }

  /** One mesh, alone in the world, a few pixels big, whatever is hidden or empty right now. */
  private dab(m: Drawable): void {
    const { renderer: r, scene, camera } = this.E, T = this.E.twins, undo: (() => void)[] = [], fx = !(m.layers.mask & 1), on = new Set<THREE.Object3D>(), root = top(m), guest = root !== scene; if (guest) { scene.add(root); root.updateMatrixWorld(); }
    const put = putter(undo); for (let p: THREE.Object3D | null = m; p && p !== scene; p = p.parent) on.add(p);
    const strip = (o: THREE.Object3D) => { for (const c of o.children) if (!(c as THREE.Light).isLight) { put(c, 'visible', on.has(c)); if (on.has(c)) strip(c); } }; strip(scene);
    for (const o of on) if (isDrawable(o) && o !== m) put(o.layers, 'mask', 0); // a parent that is not meant
    some(m, put); for (const x of materials(m)) put(x, 'visible', true); const was = r.getRenderTarget(), layers = camera.layers.mask;
    try { r.setRenderTarget(fx ? T.fx : T.hdr); camera.layers.set(fx ? LAYER_FX : 0); r.render(scene, camera); } finally { for (let i = undo.length - 1; i >= 0; i--) undo[i](); if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
  }
  /** The same for the sun, into a shadow map of 4 x 4. */
  private shade(m: Drawable): void {
    const S = this.E.shadows, undo: (() => void)[] = []; if (!this.pit) { const d = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); this.pit = S.frameFor(d); } some(m, putter(undo)); m.updateWorldMatrix(true, false);
    try { S.run(() => S.draw(this.sun, this.pit!, 4, 0, [m]), [m]); } finally { for (const u of undo) u(); }
  }
  private pass(q: Drawable, to: THREE.WebGLRenderTarget): void { const r = this.E.renderer, was = r.getRenderTarget(); q.frustumCulled = false; r.setRenderTarget(to); r.render(q, this.sun); r.setRenderTarget(was); }
  private get rt10(): THREE.WebGLRenderTarget { return (this.ten ??= (this.E as unknown as Inside).chain.rt10(4, 4)); }

  /** three sends the buffers of whatever is in sight before it looks at the material, and draws nothing if that is invisible. */
  private unload(list: readonly Drawable[]): void {
    const { renderer: r, scene, camera } = this.E, root = top(list[0]), guest = root !== scene; if (guest) scene.add(root);
    const undo: (() => void)[] = [], put = putter(undo), on = new Set<THREE.Object3D>(list);
    for (const m of list) for (let p: THREE.Object3D | null = m; p && p !== scene; p = p.parent) { on.add(p); put(p, 'visible', true); }
    for (const c of scene.children) if (!(c as THREE.Light).isLight && !on.has(c)) put(c, 'visible', false);
    for (const m of list) { put(m, 'frustumCulled', false); for (const x of materials(m)) put(x, 'visible', false); } root.traverse((o) => { if (isDrawable(o) && !on.has(o)) put(o.layers, 'mask', 0); });
    const was = r.getRenderTarget(), layers = camera.layers.mask; camera.layers.enableAll();
    try { r.setRenderTarget(this.E.twins.hdr); r.render(scene, camera); } finally { for (let i = undo.length - 1; i >= 0; i--) undo[i](); if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
  }
}
/** Passes of the lens that end on the page itself, and those that end in ten bits per channel (post.ts). */
const PAGE = /^post:(exact|enlarge)$/, TEN = /^post:(final|lens)$/;

type Put = <K extends string, V>(x: Record<K, V>, k: K, v: V) => void;
const putter = (undo: (() => void)[]): Put => (x, k, v) => { const was = x[k]; if (was !== v) { x[k] = v; undo.push(() => { x[k] = was; }); } };
/** At least one of it, wherever it is. */
function some(m: Drawable, put: Put): void { put(m, 'frustumCulled', false); if (m.count === 0) put(m as { count: number }, 'count', 1); const g = m.geometry as THREE.InstancedBufferGeometry; if (g.isInstancedBufferGeometry && !g.instanceCount) put(g, 'instanceCount', 1); if (!g.drawRange.count) put(g.drawRange, 'count', 3); }
export const isDrawable = (x: THREE.Object3D): x is Drawable => !!((x as THREE.Mesh).isMesh || (x as unknown as THREE.Points).isPoints || (x as unknown as THREE.Line).isLine);
const top = (o: THREE.Object3D): THREE.Object3D => { while (o.parent) o = o.parent; return o; };
const drawables = (o: THREE.Object3D): Drawable[] => { const out: Drawable[] = []; o.traverse((x) => { if (isDrawable(x) && x.material) out.push(x); }); return out; };
const materials = (m: Drawable): THREE.Material[] => [m.material].flat();
const weight = (m: Drawable): number => { let n = m.geometry.index?.array.byteLength ?? 0; for (const a of Object.values(m.geometry.attributes)) n += (a as THREE.BufferAttribute).array?.byteLength ?? 0; return n + ((m as unknown as THREE.InstancedMesh).instanceMatrix?.array.byteLength ?? 0); };
/** The same mesh without its children, optionally in another material. */
const alias = (m: Drawable, material: THREE.Material | THREE.Material[] = m.material): Drawable => Object.create(m, { children: { value: [] }, material: { value: material } }) as Drawable;
