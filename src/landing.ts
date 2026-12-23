/** Where a flight without a goal comes down: the kind of ground there is needed before the ship is, by the callout and by whoever builds the place. */
import { GLOBE } from './config.ts';
import { nowhereAt } from './sim/places/index.ts';
import type { SimView, Vec3 } from './types.ts';

/** Degrees along the ground to the end of the fall, or of the dive if the engine still runs. */
export function landingIn(sim: SimView): number {
  const g = sim.globe; if (!g) return 0; if (g.falling) return g.range; const p = -sim.rocket.pitch; return p > 0.1 ? (Math.min(40, Math.max(0, g.height - GLOBE.ENTRY) / Math.tan(p) / GLOBE.R) * 180) / Math.PI : 0;
}
/** Straight up at the landing, ball space. */
export function landingAt(sim: SimView, out: Vec3): Vec3 { const g = sim.globe!, a = (landingIn(sim) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); for (let i = 0; i < 3; i++) out[i] = g.up[i] * c + g.ahead[i] * s; return out; }
const at: Vec3 = [0, 1, 0];
/** 240 sea, 241 plain, 242 desert, 243 ice. */
export const landsOn = (sim: SimView): number => { landingAt(sim, at); return nowhereAt((Math.asin(Math.max(-1, Math.min(1, at[1]))) * 180) / Math.PI, (Math.atan2(at[0], at[2]) * 180) / Math.PI); };
