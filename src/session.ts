/** One playthrough: a simulation, where its inputs come from, and the fixed steps it is run in. */
import { INPUT_EVERY, SIM_DT } from './config.ts';
import type { InputFrame, Replay, SimView, Start } from './types.ts';
import type { Film } from './clip/film.ts';
import { decodeReplay, replayInput } from './sim/replay.ts';
import * as SIM from './sim/sim.ts';
import type { RecordingSim } from './sim/sim.ts';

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
}
export const session = (sim: RecordingSim, name: string, feed: InputFrame[] | null = null, code = '', mine = true): Session => ({ sim, feed, film: null, input: NEUTRAL, acc: 0, alpha: 0, name, code, mine, encore: false });

export const settled = (s: SimView): boolean => s.phase === 'settled';
export function tick(s: Session, read: (() => InputFrame) | null): void {
  if (s.sim.step % INPUT_EVERY === 0) s.input = settled(s.sim) ? NEUTRAL : s.feed ? replayInput(s.feed, s.sim.step) : read ? { ...read() } : NEUTRAL;
  s.sim.tick(s.input);
}
/** Run as many fixed steps as `seconds` allow. `read` supplies live input every INPUT_EVERY steps. */
export function advance(s: Session, seconds: number, read: (() => InputFrame) | null, most = MAX_TICKS): void {
  s.acc += seconds;
  for (let n = 0; s.acc >= SIM_DT; n++) { if (n >= most) { s.acc = 0; break; } tick(s, read); s.acc -= SIM_DT; }
  s.alpha = s.acc / SIM_DT;
}
/** A malformed or foreign code is an ordinary event (links get truncated), not an exception. */
export const parse = (code: string): Replay | null => { try { return decodeReplay(code); } catch { return null; } };

type Sim3 = typeof SIM & { prepare?(place: number): Generator<void, void, void> }; const NEW: Sim3 = { ...SIM };
/** Until the globe is there a run needs its city, and with it the physics engine, from the first step on. */
export const EARLY_PHYSICS = !NEW.prepare;
export const newSim = (start: Start): RecordingSim => (SIM.createSim as unknown as (s?: Start) => RecordingSim)(EARLY_PHYSICS ? undefined : start);
/** Fills the simulation's caches for a place, 2 ms at a time. */
export const prepareSim = (place: number): Generator<void, void, void> | null => NEW.prepare?.(place) ?? null;
