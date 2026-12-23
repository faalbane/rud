/** Phase 'docking': match the roll of the ring ship, arrive slowly, do not touch the throttle. Knows nothing about the globe: distance along the line through both ships, and how far beside it. */
import { DOCK, GLOBE, SIM_DT } from '../config.ts';
import type { DockView, RocketState, SatelliteDef } from '../types.ts';
import { clamp, dcos, dsin, TAU } from './dmath.ts';
import { ease } from './helm.ts';
import type { SampledInput } from './sim.ts';

const E3 = ease(3);
/** Seconds the result stays on screen before the flight goes on. */
const LATCH = 0.6, OUCH = 0.4;

/** Does a disc of radius rad at (dx, dy) from the centre touch the hub, the ring or a spoke? */
export function touchesRing(s: SatelliteDef, time: number, dx: number, dy: number, rad: number): boolean {
  const g = s.ring!, d = Math.sqrt(dx * dx + dy * dy); if (d < g.hub + rad || Math.abs(d - g.R) < g.tube + rad) return true; if (d > g.R) return false;
  for (let k = 0; k < g.spokes; k++) { const a = k * TAU / g.spokes + s.spin[2] * time, c = dcos(a), n = dsin(a); if (dx * c + dy * n > 0 && Math.abs(dy * c - dx * n) < 1.5 + rad) return true; }
  return false;
}

export class Docking implements DockView {
  readonly closingMax = DOCK.CLOSING_MAX; readonly rollMax = DOCK.ROLL_MAX; rollRate = 0; readonly targetRate: number; rollError: number; state: DockView['state'] = 'approach';
  /** Metres beside the line, and how fast that grows. */
  drift = 0; private slip: number; private braking = true; private readonly brake: number; private t = 0; private done = 0;
  /** distance: nose to port. The ship comes at `speed` with its nose cos, sin off the line. leak: phase of the draught from the valve somebody left open. */
  constructor(s: SatelliteDef, public distance: number, speed: number, cos: number, sin: number, public roll: number, private leak: number) {
    this.closing = Math.max(DOCK.CLOSING, speed * cos); this.slip = speed * sin; this.targetRate = this.rollError = -s.spin[2];
    this.brake = ease((this.closing - DOCK.CLOSING) / Math.max(20, distance - DOCK.HOLD));
  }
  closing: number;
  get offAxis(): number { return Math.abs(this.drift); }
  /** Returns true when the flight can go on. The step in which `state` stops being 'approach' is the one that touches. */
  step(i: SampledInput, r: RocketState): boolean {
    this.t += SIM_DT; r.burning = false;
    if (this.state !== 'approach') { this.done += SIM_DT; if (this.state === 'docked') this.roll = wrap(this.roll - this.targetRate * SIM_DT); return this.done > (this.state === 'docked' ? LATCH : OUCH); }
    r.burning = i.burn && r.fuel > 0; if (r.burning) r.fuel = Math.max(0, r.fuel - SIM_DT / GLOBE.BURN_TIME);
    if (this.braking) { this.closing += (DOCK.CLOSING - this.closing) * this.brake; if (this.closing < DOCK.CLOSING + 1.5) this.braking = false; }
    else this.closing = clamp(this.closing + (i.sy / 7 * DOCK.CLOSE_THRUST + (r.burning ? 90 : 0)) * SIM_DT, DOCK.CLOSING_MIN, 90);
    this.rollRate = clamp(this.rollRate + (i.sx / 7 * DOCK.ROLL_THRUST + 0.1 * dsin(this.t * 1.7 + this.leak)) * SIM_DT, -2.5, 2.5); this.rollError = this.targetRate - this.rollRate; this.roll = wrap(this.roll - this.rollRate * SIM_DT);
    this.drift += this.slip * SIM_DT; this.slip -= this.slip * E3; this.drift -= this.drift * E3; this.distance -= this.closing * SIM_DT; if (this.distance > 0) return false;
    this.distance = 0; this.drift = 0; r.burning = false; const ok = this.closing <= this.closingMax && Math.abs(this.rollError) <= this.rollMax; this.state = ok ? 'docked' : 'failed'; this.closing = 0; if (ok) { this.rollRate = this.targetRate; this.rollError = 0; }
    return false;
  }
}
const wrap = (a: number) => a - Math.round(a / TAU) * TAU;
