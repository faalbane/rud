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
import { LAYER_FX } from '../render/passes.ts';

export type Step = void | Promise<unknown> | 'card' | 'program';
export type Work = Generator<Step, void, unknown>;
/** blank: nobody sees a picture yet, or nobody is looking. menu, flight, dive, crash: what the player is doing. still: tour and invoice. */
export type Pace = 'blank' | 'menu' | 'flight' | 'dive' | 'crash' | 'still';
/** Main thread per frame, pause between two first draws (both ms), and what may be worked on at all: ranks up to this one. */
const PACES: Record<Pace, { ms: number; gap: number; rank: number }> = {
  blank: { ms: 10, gap: 0, rank: 99 }, menu: { ms: 7, gap: 0, rank: 99 }, flight: { ms: 2.5, gap: 450, rank: 99 },
  dive: { ms: 8, gap: 120, rank: 9 }, crash: { ms: 1.5, gap: 200, rank: 9 }, still: { ms: 5, gap: 60, rank: 99 },
};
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
    const { ms, gap, rank } = PACES[this.pace_], from = performance.now(); let did = false; this.look();
    do { const j = this.jobs.find((x) => !x.asleep && x.rank <= rank && this.may(x.next, gap)); if (!j) break; did = true; this.step(j); } while (performance.now() - from < ms);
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
/** What three renders into a shadow map for a material without a side of its own (WebGLShadowMap.js). */
const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide } as Record<THREE.Side, THREE.Side>;
interface Program { name: string; type: string; isReady(): boolean }

export class Warmer {
  readonly built: Built[] = [];
  private depth = new Map<string, THREE.MeshDepthMaterial>(); private sent = new WeakMap<THREE.Texture, number>(); private seen = new Set<string>();
  private asked = new Map<Program, Built>(); private open: Built[] = [];
  private small: { of: string; hdr: THREE.WebGLRenderTarget; fx: THREE.WebGLRenderTarget; shadow: THREE.WebGLRenderTarget } | null = null;

  /** off: everything is compiled and drawn when it is first seen. For screenshots, which see little and do not mind a hitch. */
  constructor(private E: Engine, private work: Backlog, private off = false) { work.onDry = (now) => { for (const b of this.open) b.cost = Math.round((now - b.drawn) * 10) / 10; this.open.length = 0; }; }

  /** Hand the programs of these meshes to the driver. Needs neither pictures nor numbers, so do it as early as possible. */
  *ask(o: THREE.Object3D, of: string): Work { if (this.off) return; for (const m of drawables(o)) { this.compile(m, of); yield; } }

  /** Everything about `o` that would make a frame wait: pictures up, programs built and drawn once, geometry up. Costs nothing where nothing is new, so call it after every load. */
  *ready(o: THREE.Object3D, of: string): Work {
    if (this.off) return; const list = drawables(o);
    for (const x of new Set(list.flatMap((m) => this.pictures(m)))) if (this.sent.get(x) !== x.version && x.version) { yield 'card'; this.sent.set(x, x.version); this.E.renderer.initTexture(x); }
    for (const m of list) { this.compile(m, of); yield; }
    yield* this.linked(list);
    for (const m of list) { const k = this.key(m); if (this.seen.has(k)) continue; this.seen.add(k); yield 'program'; this.note(() => this.dab([m]), of); }
    // Lots of numbers in few deliveries. What has not changed since is not sent again.
    for (let i = 0; i < list.length; ) { const some: Drawable[] = []; for (let bytes = 0; i < list.length && (bytes < 3e6 || !some.length); i++) { some.push(list[i]); bytes += weight(list[i]); } yield 'card'; this.unload(some); }
  }

  /** What was true of the old targets is not true of the new ones. */
  forget(): void { this.seen.clear(); for (const b of this.asked.values()) b.drawn = 0; }

  /** The driver has finished all of these. Asking about one is free; using one that is not finished stops the page. */
  private *linked(list: readonly Drawable[]): Work {
    const from = performance.now(), wait = new Set(list.flatMap(materials)), P = this.E.renderer.properties as unknown as { get(m: THREE.Material): { currentProgram?: Program } };
    for (;;) {
      for (const m of wait) if (P.get(m).currentProgram?.isReady() !== false) wait.delete(m); for (const [p, b] of this.asked) if (!b.linked && p.isReady()) b.linked = performance.now();
      if (!wait.size || performance.now() - from > PATIENCE) return; yield pause(document.hidden ? 100 : 5);
    }
  }
  /** Any other work that draws with programs for the first time (a lens, a baked map), so that it shows up in the records. */
  note(draw: () => void, of: string): void {
    const L = this.E.renderer.info.programs as unknown as Program[], had = L.length, t = performance.now(); draw();
    for (const p of L) { let b = this.asked.get(p); if (!b) this.asked.set(p, (b = { name: p.name || p.type, of, asked: t, linked: 0, drawn: 0, cost: 0 })); if (b.drawn || !p.isReady()) continue; b.linked ||= t; if (b.of !== of && had === L.length) continue; b.drawn = t; this.built.push(b); this.open.push(b); }
  }
  /** Same pipeline, same key: program, what it draws into, and the shape of the numbers it is fed. */
  private key(m: Drawable): string {
    const G = m.geometry.attributes, a = Object.keys(G).sort().map((k) => { const x = G[k] as THREE.BufferAttribute; return `${k}${x.itemSize}${x.normalized ? 'n' : ''}${(x.array ?? (x as unknown as THREE.InterleavedBufferAttribute).data?.array)?.constructor.name}`; }).join();
    return `${materials(m).map((x) => x.uuid).join()}|${m.layers.mask}|${this.casts(m)}|${m.type}|${a}`;
  }

  private compile(m: Drawable, of: string): void {
    const { renderer: r, scene, camera } = this.E, before = new Set(r.info.programs as unknown as Program[]), t = performance.now(), was = r.getRenderTarget(), layers = camera.layers.mask;
    const root = top(m), guest = root !== scene; if (guest) { scene.add(root); root.updateMatrixWorld(); } // lit like the rest
    r.setRenderTarget(this.targets.hdr); camera.layers.set(0); camera.layers.enable(LAYER_FX);
    try {
      r.compile(alias(m), camera, scene);
      if (this.casts(m)) { // the shadow pass sees no fog and no environment, and turns surfaces inside out
        const { fog, environment } = scene; scene.fog = null; scene.environment = null;
        for (const mat of materials(m)) { const d = m.customDepthMaterial ?? this.plainDepth(mat), side = d.side; d.side = mat.shadowSide ?? SHADOW_SIDE[mat.side]; r.compile(alias(m, d), camera, scene); if (m.customDepthMaterial) d.side = side; }
        scene.fog = fog; scene.environment = environment;
      }
    } finally { if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
    for (const p of r.info.programs as unknown as Program[]) if (!before.has(p)) this.asked.set(p, { name: p.name || p.type, of, asked: t, linked: 0, drawn: 0, cost: 0 });
  }
  private casts(m: Drawable): boolean { return m.castShadow && this.E.sun.castShadow && m.layers.isEnabled(0); }
  /** Stands in for the depth materials three keeps to itself: same parameters, so three finds the finished program. */
  private plainDepth(of: THREE.Material): THREE.MeshDepthMaterial {
    const { map, alphaMap, alphaTest } = of as THREE.MeshStandardMaterial, cut = alphaTest > 0 && !!(map || alphaMap), k = `${of.side}|${of.shadowSide}|${cut ? of.uuid : ''}`; let d = this.depth.get(k);
    if (!d) { d = new THREE.MeshDepthMaterial(); if (cut) { d.map = map; d.alphaMap = alphaMap; d.alphaTest = alphaTest; } this.depth.set(k, d); } return d;
  }

  /** Textures of a mesh, except those that are rendered here. Our surfaces hang theirs into a stock shader at compile time: three keeps the finished list. */
  private pictures(m: Drawable): THREE.Texture[] {
    const P = this.E.renderer.properties as unknown as { get(m: THREE.Material): { uniforms?: Record<string, THREE.IUniform> } }, out: THREE.Texture[] = [];
    for (const x of materials(m)) for (const u of [...Object.values(P.get(x).uniforms ?? {}), ...Object.values((x as THREE.ShaderMaterial).uniforms ?? {}), ...Object.values(x)] as (THREE.IUniform | null)[]) for (const t of [u?.value ?? u].flat() as (THREE.Texture & { isRenderTargetTexture?: boolean; isDepthTexture?: boolean })[]) if (t?.isTexture && !t.isRenderTargetTexture && !t.isDepthTexture) out.push(t);
    return out;
  }

  /** Some meshes of one layer, alone in the world, a few pixels big, whatever is hidden or empty right now. */
  private dab(ms: readonly Drawable[]): void {
    const { renderer: r, scene, camera, sun } = this.E, T = this.targets, undo: (() => void)[] = [], fx = !ms[0].layers.isEnabled(0), on = new Set<THREE.Object3D>(), root = top(ms[0]), guest = root !== scene; if (guest) { scene.add(root); root.updateMatrixWorld(); }
    const put = <K extends string, V>(x: Record<K, V>, k: K, v: V) => { const was = x[k]; if (was !== v) { x[k] = v; undo.push(() => { x[k] = was; }); } };
    for (const m of ms) for (let p: THREE.Object3D | null = m; p && p !== scene; p = p.parent) on.add(p);
    const strip = (o: THREE.Object3D) => { for (const c of o.children) if (!(c as THREE.Light).isLight) { put(c, 'visible', on.has(c)); if (on.has(c)) strip(c); } }; strip(scene); const drawn = new Set(ms);
    for (const o of on) if (isDrawable(o) && !drawn.has(o)) put(o.layers, 'mask', 0); // a parent that is not meant
    for (const m of ms) { put(m, 'frustumCulled', false); if (m.count === 0) put(m as { count: number }, 'count', 1); const g = m.geometry as THREE.InstancedBufferGeometry; if (g.isInstancedBufferGeometry && !g.instanceCount) put(g, 'instanceCount', 1); if (!g.drawRange.count) put(g.drawRange, 'count', 3); for (const x of materials(m)) put(x, 'visible', true); }
    const S = sun.shadow, real = S.map, w = S.mapSize.x, h = S.mapSize.y, cast = ms.some((m) => this.casts(m)), was = r.getRenderTarget(), layers = camera.layers.mask;
    if (cast) { S.map = T.shadow; S.mapSize.set(4, 4); r.shadowMap.needsUpdate = true; }
    try { r.setRenderTarget(fx ? T.fx : T.hdr); camera.layers.set(fx ? LAYER_FX : 0); r.render(scene, camera); }
    finally { if (cast) { S.map = real; S.mapSize.set(w, h); this.E.shadowDirty = true; } for (let i = undo.length - 1; i >= 0; i--) undo[i](); if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
  }

  /** three sends the buffers of whatever is in sight before it looks at the material, and draws nothing if that is invisible. */
  private unload(list: readonly Drawable[]): void {
    const { renderer: r, scene, camera, sun } = this.E, root = top(list[0]), guest = root !== scene; if (guest) scene.add(root);
    const undo: (() => void)[] = [], put = <K extends string, V>(x: Record<K, V>, k: K, v: V) => { const was = x[k]; if (was !== v) { x[k] = v; undo.push(() => { x[k] = was; }); } }, on = new Set<THREE.Object3D>(list);
    for (const m of list) for (let p: THREE.Object3D | null = m; p && p !== scene; p = p.parent) { on.add(p); put(p, 'visible', true); }
    for (const c of scene.children) if (!(c as THREE.Light).isLight && !on.has(c)) put(c, 'visible', false);
    for (const m of list) { put(m, 'frustumCulled', false); for (const x of materials(m)) put(x, 'visible', false); } root.traverse((o) => { if (isDrawable(o) && !on.has(o)) put(o.layers, 'mask', 0); });
    const cast = sun.castShadow, was = r.getRenderTarget(), layers = camera.layers.mask; sun.castShadow = false; camera.layers.enableAll();
    try { r.setRenderTarget(this.targets.hdr); r.render(scene, camera); } finally { sun.castShadow = cast; for (let i = undo.length - 1; i >= 0; i--) undo[i](); if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
  }

  /** The engine's own targets in small: same formats and samples, next to no pixels. */
  private get targets() {
    const { hdr, fx } = this.E as unknown as { hdr: THREE.WebGLRenderTarget; fx: THREE.WebGLRenderTarget }, of = `${hdr.samples}|${hdr.texture.type}|${fx.texture.type}`; if (this.small?.of === of) return this.small;
    const tiny = (t: THREE.WebGLRenderTarget) => { const c = t.clone(); c.setSize(4, 4); return c; }, real = this.E.sun.shadow.map; this.small?.hdr.dispose(); this.small?.fx.dispose();
    const depth = (real?.depthTexture?.clone() as THREE.DepthTexture | undefined) ?? new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); if (!real) { depth.format = THREE.DepthFormat; depth.compareFunction = THREE.LessEqualCompare; depth.minFilter = depth.magFilter = THREE.LinearFilter; }
    return (this.small = { of, hdr: tiny(hdr), fx: tiny(fx), shadow: new THREE.WebGLRenderTarget(4, 4, { depthTexture: depth }) });
  }
}

export const isDrawable = (x: THREE.Object3D): x is Drawable => !!((x as THREE.Mesh).isMesh || (x as unknown as THREE.Points).isPoints || (x as unknown as THREE.Line).isLine);
const top = (o: THREE.Object3D): THREE.Object3D => { while (o.parent) o = o.parent; return o; };
const drawables = (o: THREE.Object3D): Drawable[] => { const out: Drawable[] = []; o.traverse((x) => { if (isDrawable(x) && x.material) out.push(x); }); return out; };
const materials = (m: Drawable): THREE.Material[] => [m.material].flat();
const weight = (m: Drawable): number => { let n = m.geometry.index?.array.byteLength ?? 0; for (const a of Object.values(m.geometry.attributes)) n += (a as THREE.BufferAttribute).array?.byteLength ?? 0; return n + ((m as unknown as THREE.InstancedMesh).instanceMatrix?.array.byteLength ?? 0); };
/** The same mesh without its children, optionally in another material. */
const alias = (m: Drawable, material: THREE.Material | THREE.Material[] = m.material): Drawable => Object.create(m, { children: { value: [] }, material: { value: material } }) as Drawable;
