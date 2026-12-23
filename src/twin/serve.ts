/**
 * The worker's half of the twin (twin.ts is the page's): it flies the run of the page from its inputs, step by step, and when the page wants to see something it writes a tape. A run is its inputs, so what it finds is
 * what the page would have found. Knows nothing of windows and workers: orders come in, words go out. In the game it lives in the referee's file (sim/verify.worker.ts), which has all of the simulation in it already.
 */
import { Scout, type Known } from '../clip/scout.ts';
import { INPUT_EVERY } from '../config.ts';
import { dive } from '../sim/dive.ts';
import { crates } from '../sim/physics.ts';
import { createSim, initPhysics, prepare, type RecordingSim } from '../sim/sim.ts';
import type { InputFrame, SimEvent, Start } from '../types.ts';
import { Packer } from './pack.ts';
import { frame, type Tape } from './tape.ts';

/** What the page wants. Inputs are numbers (tape.ts, code), one for every third step. */
export type Order =
  /** Good morning. engine: the physics engine, as the page has compiled it. drag: be so many times slower than you are, to see on a fast machine what a slow one does. */
  | { t: 'up'; engine?: unknown; drag?: number }
  /** Somebody may come down there: have it ready. */
  | { t: 'place'; place: number }
  /** A new run; the last one is over. feed: it is on record, all of it. */
  | { t: 'run'; id: number; start: Start; feed: number[] | null }
  /** Fly on to step `to`; add: what the hands have done since the last order; tape: and write down what there is to be seen then; mark: with a fingerprint. bufs: tapes that have been read. Of a run on record every step up to there is wanted, as soon as it is known. */
  | { t: 'on'; id: number; to: number; add: number[]; tape: boolean; mark: boolean; bufs: ArrayBuffer[] }
  /** A film is made of this run: what is going to happen in it? (clip/scout.ts) */
  | { t: 'scout'; id: number; start: Start; feed: number[] }
  | { t: 'end'; id: number };
export type Word =
  | { t: 'ready' }
  /** No physics here, or something broke (id: in this run). */ | { t: 'sorry'; id: number; why: string }
  /** That far, and how long it took, ms. */ | { t: 'here'; id: number; step: number; ms: number }
  /** mark: fingerprint of the whole state, or 0. */ | { t: 'at'; id: number; step: number; tape: Tape; mark: number; ms: number }
  /** What will happen in the film: up to the hit first, then all of it. */ | { t: 'known'; id: number; known: Known };

interface Run { id: number; sim: RecordingSim; packer: Packer; log: number[]; input: InputFrame; events: SimEvent[]; /** On record: how far to go. */ feed: boolean; goal: number; /** Tapes written so far. */ told: number; bufs: ArrayBuffer[] }
const NEUTRAL: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
/** A run on record is known this many steps before it is watched. */
export const AHEAD = 12;
/** Longest stretch of work without listening, ms; and how long a run on record may take that never crashes, steps. */
const SLICE = 10, LONGEST = 60 * 300;

/** Everything about a place that takes time, and the crash before the first crash: browsers compile code when it is used often enough, and the first crash of a worker would take four times as long as any after it. */
function* ready(place: number, warm: boolean, done: () => void): Generator<void, void, void> {
  yield* prepare(place); if (warm) return; yield; yield* crates(); yield; const s = dive({ place, at: [0, 30, 0], yaw: 0.6, pitch: -0.65, fuel: 1 }), p = new Packer(s); let buf: ArrayBuffer | null = null;
  try { for (let k = 0; k < 150 && s.settledStep < 0; k++) { yield; s.tick({ sx: k % 90 < 30 ? 7 : 0, sy: k % 90 > 60 ? 7 : 0, burn: false, boom: k % 50 === 0 && s.boomReady }); if (k === 60) s.boomOf = 1; buf = p.pack(s.drain(), buf).buf; } s.hash(); done(); } finally { s.free(); }
}

/** post: a word to the page, with what it may keep. later: when everybody else has had his say. */
export function serve(post: (w: Word, give: ArrayBuffer[]) => void, later: (f: () => void) => void): (o: Order) => void {
  let up = false, called = false, run: Run | null = null, chore: Generator<void, void, void> | null = null, warm = false, busy = false, drag = 1, far: { id: number; scout: Scout; hit: boolean } | null = null; const waiting: Order[] = [];
  const slower = (t: number): void => { if (drag > 1) { const end = t + (performance.now() - t) * drag; while (performance.now() < end); } };
  const end = (): void => { run?.sim.free(); run = null; }, stay = (): void => { far?.scout.dispose(); far = null; };
  const step = (r: Run): void => {
    const { sim } = r; if (sim.step % INPUT_EVERY === 0) { const k = r.log[sim.step / INPUT_EVERY]; r.input = sim.phase === 'settled' || k === undefined ? NEUTRAL : frame(k); } sim.tick(r.input);
    const e = sim.drain(); if (r.told) for (const x of e) r.events.push(x); // before the first tape the page has seen everything by itself
  };
  const tell = (r: Run, t: number, sign: boolean): void => { const tape = r.packer.pack(r.events, r.bufs.pop()), mark = sign ? r.sim.hash() : 0; r.told++; r.events = []; slower(t); post({ t: 'at', id: r.id, step: r.sim.step, tape, mark, ms: performance.now() - t }, [tape.buf]); };
  const safe = (id: number, f: () => void): void => { try { f(); } catch (e) { end(); post({ t: 'sorry', id, why: e instanceof Error ? `${e.message} ${e.stack ?? ''}` : String(e) }, []); } };
  /** A run on record: up to the hit without a word, that step and every one after it on tape. */
  const wanted = (r: Run): boolean => r.feed && (r.sim.sinceImpact < 0 ? r.sim.phase !== 'settled' && r.sim.step < LONGEST : !r.told || r.sim.step < r.goal);
  const watch = (r: Run): void => { const t = performance.now(), { sim } = r; if (sim.sinceImpact < 0 || r.told) step(r); if (sim.sinceImpact < 0) return; if (!r.told) r.goal = Math.max(r.goal, sim.step + AHEAD); tell(r, t, !r.told); };
  const look = (F: NonNullable<typeof far>): void => {
    const { scout: S } = F, t = performance.now(), done = S.work(3); slower(t); if (!done && (F.hit || S.impact < 0)) return; F.hit = true; const known = S.tell(); post({ t: 'known', id: F.id, known }, [known.way.buffer, known.bills.buffer]); if (done) stay();
  };
  const work = (): void => {
    const from = performance.now(); do {
      const r = run; if (r && wanted(r)) safe(r.id, () => watch(r)); else if (far) { const { id } = far; try { look(far); } catch (e) { stay(); post({ t: 'sorry', id, why: String(e) }, []); } } else if (chore) { try { if (chore.next().done) chore = null; } catch (e) { chore = null; console.warn('[twin] rehearsal', e); } } else { busy = false; return; }
    } while (performance.now() - from < SLICE); later(work);
  };
  const wake = (): void => { if (!busy) { busy = true; later(work); } };
  const obey = (o: Order): void => {
    if (o.t === 'place') { chore?.return(); chore = ready(o.place, warm, () => { warm = true; }); wake(); }
    else if (o.t === 'run') { end(); safe(o.id, () => { const sim = createSim(o.start); run = { id: o.id, sim, packer: new Packer(sim), log: o.feed ?? [], input: NEUTRAL, events: [], feed: !!o.feed, goal: 0, told: 0, bufs: [] }; if (o.feed) wake(); }); }
    else if (o.t === 'on' && run?.id === o.id) {
      const r = run; for (const k of o.add) r.log.push(k); for (const b of o.bufs) r.bufs.push(b); if (r.feed) { r.goal = o.to; wake(); return; }
      if (o.tape && chore) { chore.return(); chore = null; } // it is serious now
      safe(o.id, () => { const t = performance.now(); while (r.sim.step < o.to) step(r); if (o.tape) { tell(r, t, o.mark); return; } slower(t); post({ t: 'here', id: r.id, step: r.sim.step, ms: performance.now() - t }, []); });
    } else if (o.t === 'scout') { stay(); far = { id: o.id, scout: new Scout(o.start, o.feed.map(frame)), hit: false }; wake(); }
    else if (o.t === 'end') { if (run?.id === o.id) end(); if (far?.id === o.id) stay(); }
  };
  return (o) => {
    if (o.t !== 'up') { if (up) obey(o); else waiting.push(o); return; } if (called) return; called = true; drag = o.drag ?? 1; const { engine } = o; if (engine) (globalThis as { __physics?: unknown }).__physics = () => engine;
    initPhysics().then(() => { up = true; post({ t: 'ready' }, []); for (const w of waiting.splice(0)) obey(w); }, (e: unknown) => post({ t: 'sorry', id: 0, why: String(e) }, []));
  };
}
