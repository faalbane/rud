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
/** blank: nobody sees a picture yet, or nobody is looking. held: the picture waits for this very work. menu, flight, dive, crash, tour: what the player is doing. still: he reads his invoice. */
export type Pace = 'blank' | 'held' | 'menu' | 'flight' | 'dive' | 'crash' | 'tour' | 'still';
/**
 * least, most: ms of the main thread per sixtieth of a second; in between, whatever the game itself leaves free (on a slow card a frame takes longer, and the main thread idles: more). gap: pause between two first draws, ms.
 * rank: what may be worked on, up to this one (nobody flies through a hitch for a Moon he may never see).
 */
const PACES: Record<Pace, { least: number; most: number; gap: number; rank: number }> = {
  blank: { least: 10, most: 10, gap: 0, rank: 99 }, held: { least: 10, most: 12, gap: 0, rank: 99 }, menu: { least: 4, most: 8, gap: 20, rank: 99 }, flight: { least: 2, most: 6, gap: 450, rank: 9 },
  dive: { least: 3, most: 8, gap: 100, rank: 9 }, crash: { least: 1, most: 3, gap: 200, rank: 9 }, tour: { least: 2, most: 5, gap: 200, rank: 9 }, still: { least: 3, most: 7, gap: 60, rank: 99 },
};
/** Of every frame, ms the browser wants for itself. Deliveries the card may still be chewing on when the next one is sent. */
const SELF = 5.5, OPEN = 3;
/** Programs the driver may be working on at the same time while somebody is looking. */
const MANY = 3;
/** From this rank on nothing is urgent, unless the picture waits for it: pause between two first draws, ms. */
const IDLE = 20, CALM = 350;
/** Seconds to go from which on the town matters more than the smoothest flight. */
const HURRY = 12;
/** Seconds before the ship arrives by which everything should have been drawn once. */
const SPARE = 0.8;
/** A wedged driver must not strand the player. */
const PATIENCE = 15_000;
const channel = new MessageChannel(), turns: (() => void)[] = []; channel.port1.onmessage = () => turns.shift()?.();
/** Let the browser breathe. Unlike a timer this is not slowed down in a background tab. */
export const turn = () => new Promise<void>((ok) => { turns.push(ok); channel.port2.postMessage(0); });
const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
let go: () => void;
/** LAUNCH works (game.ts says so): what the first picture can do without, like the sharp version of something it shows already, is fetched and sent to the card from now on. On pages without a LAUNCH it comes by itself. */
export const launched = new Promise<void>((ok) => { go = ok; setTimeout(ok, 12_000); });
export const launch = (): void => go();

interface Job { name: string; rank: number; seq: number; work: Work; asleep: boolean; next: Step; oops: unknown; ok(): void; bad(e: unknown): void }

export class Backlog {
  private jobs: Job[] = []; private seq = 0; private pumping = false; private pace_: Pace = 'blank';
  /** What has been sent to the card and not been swallowed yet, oldest first. */
  private open_: { s: WebGLSync; at: number; first: boolean }[] = []; private drew = -1e9;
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
  get busy(): boolean { return this.spent > 0.6 || this.open_.length > 0 || performance.now() - this.drew < 120; }
  /** Names of what is still to be done, for the curious. */
  get open(): string[] { return this.jobs.map((j) => j.name); }

  add(name: string, rank: number, work: Work): Promise<void> {
    const done = new Promise<void>((ok, bad) => { this.jobs.push({ name, rank, seq: this.seq++, work, asleep: false, next: undefined, oops: null, ok, bad }); });
    this.jobs.sort((a, b) => a.rank - b.rank || a.seq - b.seq); this.kick(); return done;
  }
  /** Once per frame, after it has been drawn, which took the main thread `own` ms. beat: ms from frame to frame, as a rule. */
  tick(own: number, beat = 16.7): void {
    this.spent = 0; this.did = ''; this.look(); if (this.pace_ === 'blank' || !this.jobs.length) return;
    // slow frames leave time for more, but whoever only sails round the globe shall get his sixty back
    const t = performance.now(), P = PACES[this.pace_], calm = this.pace_ === 'flight' && this.due > HURRY, k = calm ? 1 : Math.max(1, Math.min(3, beat / 16.7));
    this.slice(Math.max(P.least * k, Math.min(P.most * k, beat - SELF - own))); this.spent = performance.now() - t;
  }

  /** Nobody draws frames: turn by turn, as fast as the page allows. */
  private kick(): void { if (!this.pumping && this.pace_ === 'blank') { this.pumping = true; void this.pump(); } }
  private async pump(): Promise<void> { while (this.pace_ === 'blank' && this.jobs.length) { const did = this.slice(PACES.blank.most); await (did ? turn() : pause(document.hidden ? 60 : 2)); } this.pumping = false; }

  private slice(ms: number): boolean {
    const { rank } = PACES[this.pace_], from = performance.now(); let { gap } = PACES[this.pace_], did = false; this.look();
    if (this.pace_ === 'flight' && this.due < 60) gap = Math.max(50, Math.min(gap, ((this.due - SPARE) * 1000) / Math.max(1, this.left())));
    do { const j = this.jobs.find((x) => !x.asleep && x.rank <= rank && this.may(x.next, gap && x.rank >= IDLE ? Math.max(gap, CALM) : gap)); if (!j) break; did = true; this.step(j); } while (performance.now() - from < ms);
    return did;
  }
  private may(s: Step, gap: number): boolean { return typeof s !== 'string' || (s === 'card' ? this.open_.length < OPEN : !this.open_.some((f) => f.first) && performance.now() - this.drew >= gap); }
  private step(j: Job): void {
    const heavy = j.next, what = typeof heavy === 'string' ? `${j.name} (${heavy})` : j.name; j.next = undefined; let r: IteratorResult<Step, void>; if (this.pace_ !== 'blank' && !this.did.includes(what)) this.did += `${this.did && ', '}${what}`;
    try { const e = j.oops; j.oops = null; r = e ? j.work.throw(e) : j.work.next(); } catch (e) { this.drop(j); j.bad(e); return; }
    if (typeof heavy === 'string') { const f = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0), at = performance.now(), first = heavy === 'program'; this.gl.flush(); if (f) this.open_.push({ s: f, at, first }); if (first) this.drew = at; }
    if (r.done) { this.drop(j); j.ok(); return; }
    if (typeof r.value === 'string') j.next = r.value; else if (r.value) { j.asleep = true; r.value.catch((e: unknown) => { j.oops = e ?? new Error('failed'); }).then(() => { j.asleep = false; }); }
  }
  private drop(j: Job): void { const i = this.jobs.indexOf(j); if (i >= 0) this.jobs.splice(i, 1); }
  /** What has the card swallowed? */
  private look(): void {
    const { gl } = this, F = this.open_, now = performance.now();
    while (F.length) { const s = gl.isContextLost() ? gl.WAIT_FAILED : gl.clientWaitSync(F[0].s, 0, 0); if (s === gl.TIMEOUT_EXPIRED && now - F[0].at < PATIENCE) return; const f = F.shift()!; gl.deleteSync(f.s); if (f.first) this.onDry?.(now); }
  }
  /** Told when the card is through with a first draw. */
  onDry: ((now: number) => void) | null = null;
}

export type Drawable = THREE.Mesh & { count?: number };
/** One program: whose it is, when it was asked for, when the driver had compiled it, when it was drawn first and how long that took (ms, page clock). */
export interface Built { name: string; of: string; asked: number; linked: number; drawn: number; cost: number }
interface Program { name: string; type: string; program: WebGLProgram; isReady(): boolean }

export class Warmer {
  readonly built: Built[] = [];
  private sent = new WeakMap<THREE.Texture, number>(); private seen = new Set<string>(); private asked = new Map<Program, Built>(); private open: Built[] = [];

  /** off: everything is compiled and drawn when it is first seen. For screenshots, which see little and do not mind a hitch. later: names of materials that the very first picture can do without. */
  constructor(private E: Engine, private work: Backlog, private off = false, private later: RegExp | null = null) { work.onDry = (now) => { for (const b of this.open) b.cost = Math.round((now - b.drawn) * 10) / 10; this.open.length = 0; }; }
  /** Programs that have been asked for and not been drawn yet. */
  get pending(): number { let n = 0; for (const b of this.asked.values()) if (!b.drawn) n++; return n; }

  /** Hand the programs of these meshes to the driver. Needs neither pictures nor numbers, so do it as early as possible. */
  *ask(o: THREE.Object3D, of: string): Work { if (this.off) return; shareLight(o); for (const m of this.veil(drawables(o))) { yield* this.turn(); this.compile(m, of); } }
  /** Before every order to the driver, once there are frames to be drawn: one per frame, and never more than a few under way. It has threads of its own, but so have the browser, the physics and whoever unpacks our files. */
  private *turn(): Work { if (this.work.pace === 'blank') { yield; return; } while (this.busy() >= MANY) yield pause(8); yield 'card'; }
  /** Programs the driver is working on. */
  private busy(): number { let n = 0; for (const [p, b] of this.asked) if (!b.linked) { if (p.isReady()) b.linked = performance.now(); else n++; } return n; }

  /** What the first picture can do without stays out of it until it is ready, whatever its module says, and the driver does not even hear of it before the rest is done. */
  private veiled = new Map<Drawable, number>();
  private veil(list: Drawable[]): Drawable[] {
    return list.filter((m) => { if (this.veiled.has(m)) return false; if (!this.later || !materials(m).some((x) => this.later!.test(x.name))) return true; this.veiled.set(m, m.layers.mask); m.layers.mask = 0; return false; });
  }
  private mask(m: Drawable): number { return this.veiled.get(m) ?? m.layers.mask; }

  /** Everything about `o` that would make a frame wait: pictures up, programs built and drawn once, geometry up. Costs nothing where nothing is new, so call it after every load. late: what the first picture did without. */
  *ready(o: THREE.Object3D, of: string, late = false): Work {
    if (this.off) return; shareLight(o); if (late) this.later = null; const list = late ? drawables(o).filter((m) => this.veiled.has(m)) : this.veil(drawables(o));
    for (const x of new Set(list.flatMap((m) => this.pictures(m)))) if (this.sent.get(x) !== x.version && x.version) { yield 'card'; this.sent.set(x, x.version); this.E.renderer.initTexture(x); }
    for (const m of list) if (this.met.get(m) !== version(m)) { yield* this.turn(); this.compile(m, of); }
    yield* this.linked(list.flatMap(materials));
    for (const m of list) { const k = this.key(m); if (this.seen.has(k)) continue; this.seen.add(k); yield 'program'; this.first(() => this.dab(m), of, materials(m)); }
    // Lots of numbers in few deliveries. What has not changed since is not sent again.
    for (let i = 0; i < list.length; ) { const some: Drawable[] = []; for (let bytes = 0; i < list.length && (bytes < 3e6 || !some.length); i++) { some.push(list[i]); bytes += weight(list[i]); } yield 'card'; this.unload(some); }
    if (late) for (const m of list) { m.layers.mask = this.mask(m); this.veiled.delete(m); }
  }

  /** Work of the same kind that somebody else does himself (light and lens, shadows), written down like our own. */
  *watch(work: Work, of: string): Work {
    if (this.off) return; for (let heavy = false; ;) { const had = new Set(this.programs), t = performance.now(); let r!: IteratorResult<Step, void>; if (heavy) this.first(() => { r = work.next(); }, of); else r = work.next(); for (const p of this.programs) if (!had.has(p)) this.write(p, of, t); if (r.done) return; heavy = r.value === 'program'; yield r.value; }
  }

  /** What was true of the old targets is not true of the new ones. */
  forget(): void { this.seen.clear(); }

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
  private get programs(): Program[] { return this.E.renderer.info.programs as unknown as Program[]; }
  /** Draws with programs that may never have been used, and writes down when that was. */
  private first(draw: () => void, of: string, mats: readonly THREE.Material[] = []): void {
    const t = performance.now(), gl = this.E.renderer.getContext(), which = () => gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null, was = which(); draw(); const now = which(), last = now === was ? undefined : this.programs.find((p) => p.program === now);
    for (const p of new Set([...mats.map((m) => this.program(m)), last])) { if (!p) continue; const b = this.write(p, of, t); if (b.drawn) continue; b.drawn = t; b.linked ||= t; this.built.push(b); this.open.push(b); }
  }
  /** Same pipeline, same key: program, what it draws into, and the shape of the numbers it is fed. */
  private key(m: Drawable): string {
    const G = m.geometry.attributes, a = Object.keys(G).sort().map((k) => { const x = G[k] as THREE.BufferAttribute; return `${k}${x.itemSize}${x.normalized ? 'n' : ''}${(x.array ?? (x as unknown as THREE.InterleavedBufferAttribute).data?.array)?.constructor.name}`; }).join();
    return `${version(m)}|${this.mask(m) & 3}|${m.type}|${!!(m as unknown as THREE.InstancedMesh).instanceColor}|${a}`;
  }

  /** Meshes the driver has heard of, and which edition of their materials. */
  private met = new WeakMap<Drawable, string>();
  private compile(m: Drawable, of: string): void {
    this.met.set(m, version(m));
    const { renderer: r, scene, camera } = this.E, had = new Set(this.programs), t = performance.now(), was = r.getRenderTarget(), layers = camera.layers.mask, root = top(m), guest = root !== scene; if (guest) { scene.add(root); root.updateMatrixWorld(); } // lit like the rest
    if (this.mask(m) & 1) materials(m).forEach(encodeOutput); r.setRenderTarget(this.E.twins.hdr); camera.layers.set(0); camera.layers.enable(LAYER_FX);
    try { r.compile(alias(m), camera, scene); } finally { if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; } for (const p of this.programs) if (!had.has(p)) this.write(p, of, t);
  }

  /** Textures of a mesh, except those that are rendered here. Our surfaces hang theirs into a stock shader at compile time: three keeps the finished list. */
  private pictures(m: Drawable): THREE.Texture[] {
    const P = this.E.renderer.properties as unknown as { get(m: THREE.Material): { uniforms?: Record<string, THREE.IUniform> } }, out: THREE.Texture[] = [];
    for (const x of materials(m)) for (const u of [...Object.values(P.get(x).uniforms ?? {}), ...Object.values((x as THREE.ShaderMaterial).uniforms ?? {}), ...Object.values(x)] as (THREE.IUniform | null)[]) for (const t of [u?.value ?? u].flat() as (THREE.Texture & { isRenderTargetTexture?: boolean; isDepthTexture?: boolean; isExternalTexture?: boolean })[]) if (t?.isTexture && !t.isRenderTargetTexture && !t.isDepthTexture && !t.isExternalTexture) out.push(t);
    return out;
  }

  /** One mesh, alone in the world, a few pixels big, whatever is hidden or empty right now. */
  private dab(m: Drawable): void {
    const { renderer: r, scene, camera } = this.E, T = this.E.twins, undo: (() => void)[] = [], fx = !(this.mask(m) & 1), on = new Set<THREE.Object3D>(), root = top(m), guest = root !== scene; if (guest) { scene.add(root); root.updateMatrixWorld(); }
    const put = putter(undo); for (let p: THREE.Object3D | null = m; p && p !== scene; p = p.parent) on.add(p);
    const strip = (o: THREE.Object3D) => { for (const c of o.children) if (!(c as THREE.Light).isLight) { put(c, 'visible', on.has(c)); if (on.has(c)) strip(c); } }; strip(scene);
    for (const o of on) if (isDrawable(o) && o !== m) put(o.layers, 'mask', 0); // a parent that is not meant
    some(m, put); put(m.layers, 'mask', this.mask(m)); for (const x of materials(m)) put(x, 'visible', true); const was = r.getRenderTarget(), layers = camera.layers.mask;
    try { r.setRenderTarget(fx ? T.fx : T.hdr); camera.layers.set(fx ? LAYER_FX : 0); r.render(scene, camera); } finally { for (let i = undo.length - 1; i >= 0; i--) undo[i](); if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
  }
  /** three sends the buffers of whatever is in sight before it looks at the material, and draws nothing if that is invisible. */
  private unload(list: readonly Drawable[]): void {
    const { renderer: r, scene, camera } = this.E, root = top(list[0]), guest = root !== scene; if (guest) scene.add(root);
    const undo: (() => void)[] = [], put = putter(undo), on = new Set<THREE.Object3D>(list);
    for (const m of list) for (let p: THREE.Object3D | null = m; p && p !== scene; p = p.parent) { on.add(p); put(p, 'visible', true); }
    for (const c of scene.children) if (!(c as THREE.Light).isLight && !on.has(c)) put(c, 'visible', false);
    for (const m of list) { put(m, 'frustumCulled', false); put(m.layers, 'mask', this.mask(m)); for (const x of materials(m)) put(x, 'visible', false); } root.traverse((o) => { if (isDrawable(o) && !on.has(o)) put(o.layers, 'mask', 0); });
    const was = r.getRenderTarget(), layers = camera.layers.mask; camera.layers.enableAll();
    try { r.setRenderTarget(this.E.twins.hdr); r.render(scene, camera); } finally { for (let i = undo.length - 1; i >= 0; i--) undo[i](); if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
  }
}
type Put = <K extends string, V>(x: Record<K, V>, k: K, v: V) => void;
const putter = (undo: (() => void)[]): Put => (x, k, v) => { const was = x[k]; if (was !== v) { x[k] = v; undo.push(() => { x[k] = was; }); } };
/** At least one of it, wherever it is. */
function some(m: Drawable, put: Put): void { put(m, 'frustumCulled', false); if (m.count === 0) put(m as { count: number }, 'count', 1); const g = m.geometry as THREE.InstancedBufferGeometry; if (g.isInstancedBufferGeometry && !g.instanceCount) put(g, 'instanceCount', 1); if (!g.drawRange.count) put(g.drawRange, 'count', 3);
  if ((m as unknown as THREE.BatchedMesh).isBatchedMesh) { const B = m as unknown as { _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number }; put(B, '_multiDrawStarts', new Int32Array(1)); put(B, '_multiDrawCounts', new Int32Array([3])); put(B, '_multiDrawCount', 1); } // the list of cars is empty until somebody looks
}
export const isDrawable = (x: THREE.Object3D): x is Drawable => !!((x as THREE.Mesh).isMesh || (x as unknown as THREE.Points).isPoints || (x as unknown as THREE.Line).isLine);
const top = (o: THREE.Object3D): THREE.Object3D => { while (o.parent) o = o.parent; return o; };
const drawables = (o: THREE.Object3D): Drawable[] => { const out: Drawable[] = []; o.traverse((x) => { if (isDrawable(x) && x.material) out.push(x); }); return out; };
const materials = (m: Drawable): THREE.Material[] => [m.material].flat();
const version = (m: Drawable): string => materials(m).map((x) => `${x.uuid} ${x.version}`).join();
const weight = (m: Drawable): number => { let n = m.geometry.index?.array.byteLength ?? 0; for (const a of Object.values(m.geometry.attributes)) n += (a as THREE.BufferAttribute).array?.byteLength ?? 0; return n + ((m as unknown as THREE.InstancedMesh).instanceMatrix?.array.byteLength ?? 0); };
/** The same mesh without its children. */
const alias = (m: Drawable): Drawable => Object.create(m, { children: { value: [] } }) as Drawable;
