/** Where a flight without a goal comes down: the kind of ground there is needed before the ship is, by the callout and by whoever builds the place. */
import { GLOBE } from './config.ts';
import { under } from './sim/globe.ts';
import { nowhereAt } from './sim/places/index.ts';
import type { SimView, Vec3 } from './types.ts';

/** Degrees along the ground to the point the ship comes down at: the end of a fall, or of a dive if the engine still runs. Either way it goes on straight ahead from the edge of the air, to what is under its nose there. */
export function landingIn(sim: SimView): number {
  const g = sim.globe, R = GLOBE.R, D = 180 / Math.PI; if (!g) return 0; if (g.falling) return g.range + under(GLOBE.ENTRY, sim.rocket.pitch) * D; const p = -sim.rocket.pitch, b = (R + g.height) * Math.cos(p); if (p < 0.1) return 0;
  const flat = Math.acos(Math.min(1, b / (R + Math.min(g.height, GLOBE.ENTRY)))); return Math.min(70, Math.max(0, p - flat) * D + under(GLOBE.ENTRY, -flat) * D); // a straight line gets flatter over a ball
}
/** Straight up at the landing, ball space. */
export function landingAt(sim: SimView, out: Vec3): Vec3 { const g = sim.globe!, a = (landingIn(sim) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); for (let i = 0; i < 3; i++) out[i] = g.up[i] * c + g.ahead[i] * s; return out; }
const at: Vec3 = [0, 1, 0];
/** 240 sea, 241 plain, 242 desert, 243 ice. */
export const landsOn = (sim: SimView): number => { landingAt(sim, at); return nowhereAt((Math.asin(Math.max(-1, Math.min(1, at[1]))) * 180) / Math.PI, (Math.atan2(at[0], at[2]) * 180) / Math.PI); };
