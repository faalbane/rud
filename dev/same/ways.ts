/**
 * Recorded runs, flown again in every way a browser may fly them, and compared with the recording second by second.
 * Runs anywhere: in Node (scripts/same.ts), in a page and in its workers (page.ts), which tools/same.mjs opens in real browsers.
 */
import { SIM_DT } from '../../src/config.ts';
import { advance, session, settled, tick, type Session } from '../../src/session.ts';
import { MAX_STEPS } from '../../src/sim/replay.ts';
import { createSim, decodeReplay, encodeReplay, makeReplay, replayInput, type RecordingSim } from '../../src/sim/sim.ts';

/** hashes: the fingerprint of the whole state after every second of the simulation, eight hex digits each. */
export interface Taped { name: string; code: string; total: number; place: number; hashes: string }
export interface Tape { v: number; runs: Taped[] }

const hex = (n: number) => n.toString(16).padStart(8, '0');
/** Writes down the state after every second until the invoice, whoever does the ticking. A frame may hold a few steps more than were left: what comes after the end is nobody's business. */
export function watched(sim: RecordingSim): string[] {
  const out: string[] = [], step = sim.tick.bind(sim); sim.tick = (i) => { const on = !settled(sim); step(i); if (on && sim.step % 60 === 0) out.push(hex(sim.hash())); }; return out;
}
/** What is wrong with this run, or nothing. */
function verdict(t: Taped, sim: RecordingSim, got: string[]): string {
  const want = t.hashes.match(/.{8}/g) ?? [], n = Math.max(want.length, got.length); let at = 0; while (at < n && want[at] === got[at]) at++;
  if (at < n) return `other from second ${at + 1} of ${want.length}: ${got[at] ?? 'nothing'} instead of ${want[at] ?? 'nothing'}, $${sim.total} instead of $${t.total}`;
  return sim.total !== t.total ? `$${sim.total} instead of $${t.total}` : sim.place !== t.place ? `came down at ${sim.place} instead of ${t.place}` : '';
}
/** A clock that is not one: what a frame takes on a screen of so many hertz, or on a computer that is busy with something else. */
type Clock = () => number;
const steady = (hertz: number): Clock => () => 1 / hertz;
const hiccups = (): Clock => { let r = 77; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647; return () => (rnd() < 0.9 ? 0.004 + 0.02 * rnd() : 0.05 + 0.6 * rnd() * rnd()); };

const open = (t: Taped) => { const r = decodeReplay(t.code), sim = createSim(r.start); return { r, sim, got: watched(sim) }; };
/** The game loop: so much time has passed, run what is due, tell the others what happened. */
function frames(s: Session, clock: Clock, read: (() => ReturnType<typeof replayInput>) | null): void { while (!settled(s.sim) && s.sim.step < MAX_STEPS) { advance(s, clock(), read); s.sim.drain(); } }

const replayed = (clock: () => Clock) => (t: Taped): string => { const { r, sim, got } = open(t); frames(session(sim, r.name, r.frames), clock(), null); const v = verdict(t, sim, got); sim.free(); return v; };
/** Somebody presses the same keys at the same moments: the run must be the same, and so must the code it is saved as. */
const live = (clock: () => Clock) => (t: Taped): string => {
  const { r, sim, got } = open(t), read = () => replayInput(r.frames, sim.step); frames(session(sim, r.name), clock(), read);
  const code = encodeReplay(makeReplay(sim, r.name)), v = verdict(t, sim, got) || (code !== t.code ? 'the same run, but saved as something else' : ''); sim.free(); return v;
};
function plain(t: Taped): string { const { r, sim, got } = open(t), s = session(sim, r.name, r.frames); while (!settled(sim) && sim.step < MAX_STEPS) { tick(s, null); sim.drain(); } const v = verdict(t, sim, got); sim.free(); return v; }
/** The film of one run is prepared while another one is still on screen. */
function twoAtOnce(t: Taped, i: number, all: Taped[]): string {
  const a = open(t), b = open(all[(i + 7) % all.length]), A = session(a.sim, '', a.r.frames), B = session(b.sim, '', b.r.frames);
  while (!settled(a.sim) && a.sim.step < MAX_STEPS) { tick(A, null); a.sim.drain(); for (let k = 0; k < 2 && !settled(b.sim) && b.sim.step < MAX_STEPS; k++) { tick(B, null); b.sim.drain(); } }
  const v = verdict(t, a.sim, a.got); a.sim.free(); b.sim.free(); return v;
}

export const WAYS: Record<string, { say: string; back?: boolean; fly(t: Taped, i: number, all: Taped[]): string }> = {
  plain: { say: 'step by step, one after the other', fly: plain },
  back: { say: 'the last one first', back: true, fly: plain },
  two: { say: 'two at once, in different places', fly: twoAtOnce },
  hz30: { say: 'replay on a 30 Hz screen', fly: replayed(() => steady(30)) },
  hz60: { say: 'live at 60 Hz', fly: live(() => steady(60)) },
  hz120: { say: 'live at 120 Hz', fly: live(() => steady(120)) },
  hz144: { say: 'live at 144 Hz', fly: live(() => steady(144)) },
  hitches: { say: 'live on a machine with hiccups', fly: live(hiccups) },
};
export interface Report { way: string; name: string; bad: string; ms: number; steps: number }
/** One way through all the runs, in one go: whatever a run leaves behind, the next one has to live with. */
export function* fly(way: string, tape: Tape): Generator<Report, void, void> {
  const W = WAYS[way], order = tape.runs.map((_, i) => i); if (W.back) order.reverse();
  for (const i of order) { const t = tape.runs[i], t0 = performance.now(); let bad: string; try { bad = W.fly(t, i, tape.runs); } catch (e) { bad = `broke: ${e instanceof Error ? e.message : String(e)}`; } yield { way, name: t.name, bad, ms: performance.now() - t0, steps: Math.round(t.hashes.length / 8 / SIM_DT) }; }
}
