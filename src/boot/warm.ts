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
/** blank: nobody sees a picture yet, or nobody is looking. held: the picture waits for this very work. menu, flight, dive, crash, tour: what the player is doing. still: he reads his invoice. quiet: he is falling onto a town that stands, or has just hit it, and nothing but that is to be done. */
export type Pace = 'blank' | 'held' | 'menu' | 'flight' | 'dive' | 'crash' | 'tour' | 'still' | 'quiet';
/**
 * least, most: ms of the main thread per sixtieth of a second; in between, whatever the game itself leaves free (on a slow card a frame takes longer, and the main thread idles: more). gap: pause between two first draws, ms.
 * rank: what may be worked on, up to this one (nobody flies through a hitch for a Moon he may never see). What is above VITAL may cost a hitch and nobody is waiting for it: never on the way down and in the crash, in the tour only with a cut, which hides it.
 */
const PACES: Record<Pace, { least: number; most: number; gap: number; rank: number }> = {
  blank: { least: 10, most: 10, gap: 0, rank: 99 }, held: { least: 10, most: 12, gap: 0, rank: 99 }, menu: { least: 4, most: 8, gap: 20, rank: 99 }, flight: { least: 2, most: 6, gap: 450, rank: 10 },
  dive: { least: 3, most: 8, gap: 100, rank: 9 }, crash: { least: 1, most: 3, gap: 200, rank: 9 }, tour: { least: 2, most: 5, gap: 200, rank: 12 }, still: { least: 3, most: 7, gap: 60, rank: 99 }, quiet: { least: 0, most: 0, gap: 0, rank: -1 },
};
/** Of the time a picture leaves free the work gets this much at first. Whenever a picture comes late after one with work in it, a quarter less; with every one that comes in time a little more. So a slow phone finds out by itself how much is too much. */
const LESS = 0.75, MORE = 0.02, FLOOR = 0.2;
/** Of every frame, ms the browser wants for itself. Deliveries the card may still be chewing on when the next one is sent. */
const SELF = 5.5, OPEN = 3;
const CORES = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
/** Programs the driver may be working on at the same time while somebody is looking: it has threads of its own, but so have the browser, the physics and whoever unpacks our files. */
const MANY = Math.max(3, Math.min(6, CORES - 2));
/** The same for Direct3D, whose compilers have precedence over everything else in the machine: left to themselves they take all cores but one for as long as they are at it, and then no file gets through to the page, and no picture is asked for.
 * Longest standstill with four cores: two at a time 0.15 s, three 0.4, four 1.3, six 2.2 to 3. So half as many as there are cores. (More than four cores: never measured, there is no such machine to be had.) */
const FEW = Math.max(1, Math.min(8, CORES >> 1));
/** The driver hears of the programs before anything else is done for them. What shadows are drawn with can wait until everything one looks at has been asked for. */
const ASK = 0.4, SHADE = 10;
/** When the full edition of a surface has its turn, unless its material says when (userData.plain): after everything a first dive needs. With eight cores that is still in orbit, with fewer not before the whole town stands (when). */
const FULL = 19;
/** From this rank on nothing is urgent, unless the picture waits for it: pause between two first draws, ms. */
const IDLE = 20, CALM = 350;
/** Seconds to go from which on the town matters more than the smoothest flight. */
const HURRY = 12;
/** Seconds before the ship arrives by which everything should have been drawn once. */
const SPARE = 0.8;
/** A wedged driver must not strand the player. */
const PATIENCE = 15_000;
const VITAL = 9;
/** Full editions: after everything that is missing altogether, and best while the town is out of sight. */
const FINER = 9.5;
const channel = new MessageChannel(), turns: (() => void)[] = []; channel.port1.onmessage = () => turns.shift()?.();
/** Let the browser breathe. Unlike a timer this is not slowed down in a background tab. */
export const turn = () => new Promise<void>((ok) => { turns.push(ok); channel.port2.postMessage(0); });
const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** For those who send pictures to the card by themselves, a megabyte at a time: the next one with the next frame; and where frames are slow, still about sixty a second. While somebody falls onto a town that stands: when he has had his crash (Pace, quiet). */
export const breath = () => new Promise<void>((ok) => { if (hushed) return void waiting.push(ok); if (document.hidden) return void setTimeout(ok, 0); const go = (): void => { clearTimeout(t); cancelAnimationFrame(f); ok(); }, f = requestAnimationFrame(go), t = setTimeout(go, 20); });
let hushed = false; const waiting: (() => void)[] = [];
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
  /** The picture that has just been drawn is a new shot: if the next one is late, nobody can tell. */
  cut = false;
  /** What every kind of work has cost the main thread so far: ms, the longest step, steps. */
  readonly bill = new Map<string, [ms: number, most: number, steps: number]>();
  constructor(private gl: WebGL2RenderingContext) {}

  get pace(): Pace { return this.pace_; }
  set pace(p: Pace) { this.pace_ = p; if (hushed !== (p === 'quiet')) { hushed = !hushed; if (!hushed) for (const f of waiting.splice(0)) f(); } if (p === 'blank') this.kick(); }
  /** Frames are not what they were: something is being built between them, or the card is still busy with it. */
  get busy(): boolean { return this.spent > 0.6 || this.open_.length > 0 || performance.now() - this.drew < 120; }
  /** Something is still missing that the town or the crash cannot do without. */
  get vital(): boolean { for (const j of this.jobs) if (j.rank <= VITAL && j.rank !== ASK) return true; return false; }
  /** Names of what is still to be done, for the curious. */
  get open(): string[] { return this.jobs.map((j) => j.name); }

  add(name: string, rank: number, work: Work): Promise<void> {
    const done = new Promise<void>((ok, bad) => { this.jobs.push({ name, rank, seq: this.seq++, work, asleep: false, next: undefined, oops: null, ok, bad }); });
    this.jobs.sort((a, b) => a.rank - b.rank || a.seq - b.seq); this.kick(); return done;
  }
  /** How much of the free time it takes, 0 to 1 (LESS, MORE). */
  share = 0.7; private owned = 0; private skipped = 0;
  /** Once per frame, after it has been drawn, which took the main thread `own` ms. beat: ms from frame to frame, as a rule. ms: how long it was since the last one. */
  tick(own: number, beat = 16.7, ms = beat): void {
    if (this.spent > 1 && this.owned < beat * 0.7) this.share = ms > beat * 1.4 ? Math.max(FLOOR, this.share * LESS) : Math.min(1, this.share + MORE); // whoever was late by himself says nothing about the work
    this.spent = 0; this.did = ''; this.owned = own; const P = PACES[this.pace_]; this.look(); if (P.rank < 0 || this.pace_ === 'blank' || !this.jobs.length) return;
    // where pictures are slow there are fewer of them, and each has to take more. In orbit nobody waits for the town yet: there the work takes what is free and no more, and a little of every third picture where nothing is
    const t = performance.now(), calm = this.pace_ === 'flight' && this.due > HURRY, k = calm ? 1 : Math.max(1, Math.min(3, beat / 16.7)), idle = (beat - SELF - own) * this.share, free = beat > 28 ? Math.min(idle, 100) : Math.min(P.most * k, idle);
    if (calm && free < P.least && ++this.skipped % 3) return; this.slice(Math.max(P.least * k, free), Math.max(OPEN, Math.min(12, Math.round(beat / 8)))); this.spent = performance.now() - t;
  }

  /** Nobody draws frames: turn by turn, as fast as the page allows. */
  private kick(): void { if (!this.pumping && this.pace_ === 'blank') { this.pumping = true; void this.pump(); } }
  private async pump(): Promise<void> { while (this.pace_ === 'blank' && this.jobs.length) { const did = this.slice(PACES.blank.most); await (did ? turn() : pause(document.hidden ? 60 : 2)); } this.pumping = false; }

  private slice(ms: number, open = OPEN): boolean {
    const { rank } = PACES[this.pace_], from = performance.now(); let { gap } = PACES[this.pace_], did = false; this.look();
    if (this.pace_ === 'flight' && this.due < 60) gap = Math.max(50, Math.min(gap, ((this.due - SPARE) * 1000) / Math.max(1, this.left())));
    const wait = (r: number): number => (r > VITAL && this.pace_ === 'tour' ? (this.cut ? 0 : Infinity) : gap && r >= IDLE ? Math.max(gap, CALM) : gap);
    for (let spent = 0; spent < ms; spent = performance.now() - from) { const j = this.jobs.find((x) => !x.asleep && x.rank <= rank && this.may(x.next, wait(x.rank), open)); if (!j || (did && spent + this.guess(j) > ms * 1.2)) break; did = true; this.step(j); }
    return did;
  }
  /** ms its next step will probably take: what those before it took as a rule. */
  private guess(j: Job): number { const b = this.bill.get(j.name); return b ? b[0] / b[2] : 1; }
  private may(s: Step, gap: number, open: number): boolean { return typeof s !== 'string' || (s === 'card' ? this.open_.length < open : !this.open_.some((f) => f.first) && performance.now() - this.drew >= gap); }
  private step(j: Job): void {
    const heavy = j.next, what = typeof heavy === 'string' ? `${j.name} (${heavy})` : j.name; j.next = undefined; let r: IteratorResult<Step, void>; if (this.pace_ !== 'blank' && !this.did.includes(what)) this.did += `${this.did && ', '}${what}`;
    const t = performance.now(), paid = (): void => { const ms = performance.now() - t, b = this.bill.get(j.name); if (b) { b[0] += ms; b[1] = Math.max(b[1], ms); b[2]++; } else this.bill.set(j.name, [ms, ms, 1]); };
    try { const e = j.oops; j.oops = null; r = e ? j.work.throw(e) : j.work.next(); } catch (e) { this.drop(j); j.bad(e); return; } finally { paid(); }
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
/** userData.easel of a mesh that only stands for its material: the module paints with it into a picture of its own. That is another program than it would be in the town (light, fog) and has to be built for it, or it is built in the middle of the first crash. */
export interface Easel { scene: THREE.Scene; camera: THREE.Camera; into: THREE.WebGLRenderTarget; /** Paints something that nobody sees. */ dab(r: THREE.WebGLRenderer): void }
/** One program: whose it is, when it was asked for, when the driver had compiled it, when it was drawn first and how long that took (ms, page clock). */
export interface Built { name: string; of: string; asked: number; linked: number; drawn: number; cost: number }
interface Program { name: string; type: string; program: WebGLProgram; isReady(): boolean }
/** A surface that shows its plain edition for the time being, and the full one it waits for. */
interface Rough { full: Program | null; meshes: Set<Drawable>; of: string }
/**
 * Behind Windows' browsers sits Direct3D, whose compiler takes ten times as long as the others, seconds for our largest surfaces. It has threads of its own, so the page does not feel it; but the town would be late.
 * There a material with userData.plain has a second, small edition (#define PLAIN), which stands in until the full one has arrived.
 */
const isSlow = (gl: WebGL2RenderingContext): boolean => { const x = gl.getExtension('WEBGL_debug_renderer_info'); return /direct3d|d3d11/i.test(String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER))); };

export class Warmer {
  readonly built: Built[] = [];
  private sent = new WeakMap<THREE.Texture, number>(); private seen = new Set<string>(); private asked = new Map<Program, Built>(); private open: Built[] = [];

  /** off: everything is compiled and drawn when it is first seen. For screenshots, which see little and do not mind a hitch. later: names of materials that the very first picture can do without. */
  constructor(private E: Engine, private work: Backlog, private off = false, private later: RegExp | null = null) { let ok = nothing; this.stood = new Promise((x) => { ok = x; }); this.stands = ok; this.slow = !off && isSlow(E.renderer.getContext() as WebGL2RenderingContext); work.onDry = (now) => { for (const b of this.open) b.cost = Math.round((now - b.drawn) * 10) / 10; this.open.length = 0; }; }
  readonly slow: boolean;
  /** Firefox on Windows: every program stops the picture for as long as it takes. So streets and countryside keep their small editions, and the Earth has only the full one. */
  private get single(): boolean { return this.slow && !this.E.askable; }
  /** The driver has heard of something of it. */
  heard(of: string): boolean { for (const b of this.asked.values()) if (b.of === of) return true; return false; }
  /** Programs that have been asked for and not been drawn yet. */
  get pending(): number { let n = 0; for (const b of this.asked.values()) if (!b.drawn) n++; return n; }

  /** Hand the programs of these meshes to the driver. Needs neither pictures nor numbers, so do it as early as possible. */
  *ask(o: THREE.Object3D, of: string): Work { if (this.off) return; shareLight(o); for (const m of this.veil(drawables(o))) { yield* this.turn(); this.compile(m, of); } }
  /** What the driver has not heard of yet, the most urgent first. */
  private wishes: { m: Drawable; of: string; rank: number; what: 'mesh' | 'full' | 'shadow' }[] = []; private asking = false;
  /** The same for a module that has just been made, along with everybody else's: plain editions first, then the rest in the order of need (rank), then what shadows are drawn with; full editions not before LAUNCH works, on a small machine not before the town stands. Come as early as you can: the materials have to hang on meshes, nothing else has to be there. */
  want(o: THREE.Object3D, of: string, rank: number): void {
    if (this.off) return; shareLight(o); const W = this.wishes;
    for (const m of this.veil(drawables(o))) { const two = this.slow && !this.single && materials(m).map((x) => x.userData.plain as true | number | undefined).find((x) => x); W.push({ m, of, rank: two ? 0 : rank, what: 'mesh' }); if (two) void this.when(two).then(() => { W.push({ m, of, rank: two === true ? FULL : two, what: 'full' }); this.go(); }); if (m.castShadow && this.mask(m) & 1) W.push({ m, of, rank: rank + SHADE, what: 'shadow' }); }
    this.go();
  }
  /** The town is complete (stage.ts), if perhaps a little plain: time for the rest. */
  readonly stands: () => void; private readonly stood: Promise<void>;
  private when(plain: true | number): Promise<void> { return plain === true && CORES < 8 ? this.stood : launched; }
  private go(): void { this.wishes.sort((a, b) => a.rank - b.rank); if (!this.asking && this.wishes.length) { this.asking = true; void this.work.add('programs', ASK, this.grant()).catch((e: unknown) => console.warn('[warm] programs', e)); } }
  private *grant(): Work {
    try {
      while (this.wishes.length) {
        yield* this.turn(); if (this.wishes[0]?.what === 'full' && CORES < 8 && /^(dive|crash)$/.test(this.work.pace)) { yield pause(100); continue; } // its compilers would take the cores the crash needs
        const w = this.wishes.shift(); if (!w) continue;
        if (w.what === 'shadow') this.wrote(w.of, () => this.E.shadows.ask([w.m])); else if (w.what === 'full') this.full(w.m, w.of); else if (this.met.get(w.m) !== version(w.m)) this.compile(w.m, w.of);
      }
    } finally { this.asking = false; }
  }
  /** Before every order to the driver, once there are frames to be drawn: one per frame, and never more than a few under way. (Direct3D takes its orders without a hitch.) */
  private *turn(): Work { if (this.work.pace === 'blank') { yield; return; } while (this.busy() >= (!this.E.askable ? 1 : this.slow ? FEW : MANY)) yield pause(8); yield this.slow && this.E.askable ? undefined : 'card'; }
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
    const solid = list.filter((m) => !m.userData.easel); for (let i = 0; i < solid.length; ) { const some: Drawable[] = []; for (let bytes = 0; i < solid.length && (bytes < 3e6 || !some.length); i++) { some.push(solid[i]); bytes += weight(solid[i]); } yield 'card'; this.unload(some); }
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
    if (this.single) { for (const x of materials(m)) if (x.userData.plain === true) edition(x, true); }
    else if (this.slow) for (const x of materials(m)) if (x.userData.plain && !this.fine.has(x)) { let r = this.rough.get(x); if (!r) { this.rough.set(x, (r = { full: null, meshes: new Set(), of })); edition(x, true); void this.work.add(`${of}: finer`, FINER, this.finer(x, r)).catch((e: unknown) => console.warn('[warm] finer', e)); } r.meshes.add(m); }
    this.met.set(m, version(m)); if (this.mask(m) & 1) materials(m).forEach(encodeOutput);
    const { renderer: r, scene, camera } = this.E, was = r.getRenderTarget(), easel = m.userData.easel as Easel | undefined; if (easel) { r.setRenderTarget(easel.into); try { this.wrote(of, () => r.compile(alias(m), easel.camera, easel.scene)); } finally { r.setRenderTarget(was); } return; }
    const layers = camera.layers.mask, root = top(m), guest = root !== scene; if (guest) { scene.add(root); root.updateMatrixWorld(); } // lit like the rest
    r.setRenderTarget(this.E.twins.hdr); camera.layers.set(0); camera.layers.enable(LAYER_FX);
    try { this.wrote(of, () => r.compile(alias(m), camera, scene)); } finally { if (guest) scene.remove(root); r.setRenderTarget(was); camera.layers.mask = layers; }
  }
  /** Writes down which programs are new after this. */
  private wrote(of: string, ask: () => void): void { const had = new Set(this.programs), t = performance.now(); ask(); for (const p of this.programs) if (!had.has(p)) this.write(p, of, t); }

  // ── Two editions ─────────────────────────────────────────────────────────────────────────────
  private readonly rough = new Map<THREE.Material, Rough>(); private readonly fine = new WeakSet<THREE.Material>();
  /** Asks for the full editions of what this mesh is made of. It goes on showing the plain ones. */
  private full(m: Drawable, of: string): void {
    for (const x of materials(m)) { const r = this.rough.get(x); if (!r || r.full) continue; edition(x, false); this.fine.add(x); try { this.compile(m, of); r.full = this.program(x) ?? null; } finally { this.fine.delete(x); edition(x, true); this.compile(m, of); } }
  }
  /** The full edition has arrived: drawn once where nobody looks, and from the next picture on it is the one that is seen. */
  private *finer(x: THREE.Material, r: Rough): Work {
    yield this.when(x.userData.plain as true | number); while (!r.full) { if (r.meshes.size && !this.asking) this.full([...r.meshes][0], r.of); else yield pause(50); }
    while (!r.full.isReady()) yield pause(30); const b = this.asked.get(r.full); if (b) b.linked ||= performance.now();
    yield 'program'; edition(x, false); this.rough.delete(x); this.fine.add(x);
    for (const m of r.meshes) { this.compile(m, r.of); const k = this.key(m); if (this.seen.has(k)) continue; this.seen.add(k); this.first(() => this.dab(m), r.of, [x]); }
  }

  /** Textures of a mesh, except those that are rendered here. Our surfaces hang theirs into a stock shader at compile time: three keeps the finished list. */
  private pictures(m: Drawable): THREE.Texture[] {
    const P = this.E.renderer.properties as unknown as { get(m: THREE.Material): { uniforms?: Record<string, THREE.IUniform> } }, out: THREE.Texture[] = [];
    for (const x of materials(m)) for (const u of [...Object.values(P.get(x).uniforms ?? {}), ...Object.values((x as THREE.ShaderMaterial).uniforms ?? {}), ...Object.values(x)] as (THREE.IUniform | null)[]) for (const t of [u?.value ?? u].flat() as (THREE.Texture & { isRenderTargetTexture?: boolean; isDepthTexture?: boolean; isExternalTexture?: boolean })[]) if (t?.isTexture && !t.isRenderTargetTexture && !t.isDepthTexture && !t.isExternalTexture) out.push(t);
    return out;
  }

  /** One mesh, alone in the world, a few pixels big, whatever is hidden or empty right now. */
  private dab(m: Drawable): void {
    const easel = m.userData.easel as Easel | undefined; if (easel) { const r = this.E.renderer, was = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false; try { easel.dab(r); } finally { r.autoClear = auto; r.setRenderTarget(was); } return; }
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
const nothing = (): void => {};
/** At least one of it, wherever it is. (Cars, houses and trees set their numbers in onBeforeRender, to none as long as nobody is near: then nothing was drawn here either, and the hitch came in the dive.) */
function some(m: Drawable, put: Put): void { put(m, 'frustumCulled', false); put(m as { onBeforeRender: unknown }, 'onBeforeRender', nothing); if (m.count === 0) put(m as { count: number }, 'count', 1); const g = m.geometry as THREE.InstancedBufferGeometry; if (g.isInstancedBufferGeometry && !g.instanceCount) put(g, 'instanceCount', 1); if (!g.drawRange.count) put(g.drawRange, 'count', 3);
  if ((m as unknown as THREE.BatchedMesh).isBatchedMesh) { const B = m as unknown as { _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number }; put(B, '_multiDrawStarts', new Int32Array(1)); put(B, '_multiDrawCounts', new Int32Array([3])); put(B, '_multiDrawCount', 1); } // the list of cars is empty until somebody looks
}
export const isDrawable = (x: THREE.Object3D): x is Drawable => !!((x as THREE.Mesh).isMesh || (x as unknown as THREE.Points).isPoints || (x as unknown as THREE.Line).isLine);
const top = (o: THREE.Object3D): THREE.Object3D => { while (o.parent) o = o.parent; return o; };
const drawables = (o: THREE.Object3D): Drawable[] => { const out: Drawable[] = []; o.traverse((x) => { if (isDrawable(x) && x.material) out.push(x); }); return out; };
const materials = (m: Drawable): THREE.Material[] => [m.material].flat();
const edition = (x: THREE.Material, plain: boolean): void => { const d = (x.defines ??= {}); if (plain === 'PLAIN' in d) return; if (plain) { d.PLAIN = 1; if ('FAR' in d) { delete d.FAR; x.userData.far = true; } /* near and far share the plain one */ } else { delete d.PLAIN; if (x.userData.far) d.FAR = ''; } x.needsUpdate = true; };
const version = (m: Drawable): string => materials(m).map((x) => `${x.uuid} ${x.version}`).join();
const weight = (m: Drawable): number => { let n = m.geometry.index?.array.byteLength ?? 0; for (const a of Object.values(m.geometry.attributes)) n += (a as THREE.BufferAttribute).array?.byteLength ?? 0; return n + ((m as unknown as THREE.InstancedMesh).instanceMatrix?.array.byteLength ?? 0); };
/** The same mesh without its children. */
const alias = (m: Drawable): Drawable => Object.create(m, { children: { value: [] } }) as Drawable;
