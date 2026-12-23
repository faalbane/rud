/** One playthrough: a simulation, where its inputs come from, and the fixed steps it is run in. */
import { INPUT_EVERY, SIM_DT } from './config.ts';
import type { InputFrame, Replay, SimView } from './types.ts';
import type { Film } from './clip/film.ts';
import { decodeReplay, replayInput } from './sim/replay.ts';
import type { RecordingSim } from './sim/sim.ts';
import type { Relay, Twin } from './twin/twin.ts';

export const NEUTRAL: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
/** Longest stretch of simulated time one frame may owe before the game slows down instead of spiralling. */
export const MAX_TICKS = 6;

export interface Session {
  sim: RecordingSim;
  /** Recorded inputs to play back; null = live player. */
  feed: InputFrame[] | null;
  /** Watching: the edit of this run. Null = shown as it was flown. */
  film: Film | null;
  input: InputFrame; acc: number; alpha: number; name: string; code: string; mine: boolean;
  /** A film asked for on its own invoice: when it is over, that invoice comes back. */
  encore: boolean;
  /** Who counts: null = this page alone. */
  relay: Relay | null;
}
export const session = (sim: RecordingSim, name: string, feed: InputFrame[] | null = null, code = '', mine = true): Session => ({ sim, feed, film: null, input: NEUTRAL, acc: 0, alpha: 0, name, code, mine, encore: false, relay: null });

export const settled = (s: SimView): boolean => s.phase === 'settled';
export function tick(s: Session, read: (() => InputFrame) | null): void {
  if (s.sim.step % INPUT_EVERY === 0) s.input = settled(s.sim) ? NEUTRAL : s.feed ? replayInput(s.feed, s.sim.step) : read ? { ...read() } : NEUTRAL;
  s.sim.tick(s.input);
}
/** The worker that counts the crashes (src/twin), if there is one. */
let twin: Twin | null = null;
export const engage = (t: Twin | null): void => { twin = t; };
/** Who counts at the moment, and how he has done, for the curious: pictures of crashes, those that had to wait, ms for a step, what has happened. */
export const twinned = () => (twin ? { ...twin.state, diary: [...twin.diary] } : null);
/** The same as a line of the performance report. */
export function counted(): string { const t = twin?.state; return !t?.shown ? `by the page${t ? `, the worker is ${t.is}` : ''}` : `by a worker, ${t.cost.toFixed(1)} ms a step of the last crash, ${t.late} of ${t.shown} pictures had to wait; a step of the dive ${t.here.toFixed(2)} ms here, ${t.there.toFixed(2)} there`; }
/** Somebody may come down there. */
export const expect = (place: number): void => twin?.prepare(place);
/** A film begins: if the worker is there he finds out what is going to happen in it. */
export const scout = (s: Session): void => twin?.scout(s);
/** Run as many fixed steps as `seconds` allow. `read` supplies live input every INPUT_EVERY steps. real: a picture of the live loop, so many seconds after the last one, may leave the counting to the worker; whoever steps by hand counts here. */
export function advance(s: Session, seconds: number, read: (() => InputFrame) | null, most = MAX_TICKS, real = 0): void {
  if (real) s.relay ??= twin?.follow(s) ?? null; if (s.relay) { if (real) { s.relay.advance(seconds, real, read, most); return; } s.relay.home(); s.relay = null; }
  s.acc += seconds;
  for (let n = 0; s.acc >= SIM_DT; n++) { if (n >= most) { s.acc = 0; break; } tick(s, read); s.acc -= SIM_DT; }
  s.alpha = s.acc / SIM_DT;
}
/** Nobody looks at this run any more. */
export function free(s: Session): void { twin?.recall(s.film?.scout); s.relay?.end(); s.relay = null; s.sim.free(); }
/** A malformed or foreign code is an ordinary event (links get truncated), not an exception. */
export const parse = (code: string): Replay | null => { try { return decodeReplay(code); } catch { return null; } };
