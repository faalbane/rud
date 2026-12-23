/** Phase 'docking': match the roll of the ring ship, arrive slowly, do not touch the throttle. */
import { DOCK, FUEL, ROCKET, SIM_DT, STACK } from '../config.ts';
import type { DockView, SatelliteDef } from '../types.ts';
import { clamp, dcos, dexp, dsin, PI, quatYPR, TAU } from './dmath.ts';
import type { RudSim, SampledInput } from './sim.ts';
import { copy3, copy4 } from './vec.ts';

const HALF = ROCKET.LENGTH / 2, E3 = 1 - dexp(-3 * SIM_DT);
/** Seconds the result stays on screen before the flight goes on. */
const LATCH = 0.6, OUCH = 0.4;

/** Does a disc of radius rad at (dx, dy) from the centre touch the hub, the ring or a spoke? */
export function touchesRing(s: SatelliteDef, time: number, dx: number, dy: number, rad: number): boolean {
  const g = s.ring!, d = Math.sqrt(dx * dx + dy * dy); if (d < g.hub + rad || Math.abs(d - g.R) < g.tube + rad) return true; if (d > g.R) return false;
  for (let k = 0; k < g.spokes; k++) { const a = k * TAU / g.spokes + s.spin[2] * time, c = dcos(a), n = dsin(a); if (dx * c + dy * n > 0 && Math.abs(dy * c - dx * n) < 1.5 + rad) return true; }
  return false;
}

export class Dock implements DockView {
  distance: number; closing: number; readonly closingMax = DOCK.CLOSING_MAX; rollRate = 0; targetRate: number; rollError: number; readonly rollMax = DOCK.ROLL_MAX; offAxis = 0; state: DockView['state'] = 'approach';
  private braking = true; private brake: number; private t = 0; private done = 0; private ox: number; private oy: number; private leak: number;
  constructor(private sim: RudSim, private s: SatelliteDef) {
    const r = sim.rocket; this.distance = r.pos[2] - HALF - s.z - s.ring!.port; this.closing = r.speed; this.targetRate = this.rollError = -s.spin[2]; this.ox = r.pos[0] - s.x; this.oy = r.pos[1] - s.y;
    this.brake = 1 - dexp(-(r.speed - DOCK.CLOSING) / Math.max(20, this.distance - DOCK.HOLD) * SIM_DT); this.leak = sim.rng.range(0, TAU);
    sim.emit({ t: 'dock', state: 'start', pos: [s.x, s.y, s.z + s.ring!.port] });
  }
  /** Returns true when the flight can go on. */
  step(i: SampledInput): boolean {
    const sim = this.sim, r = sim.rocket, s = this.s, port = s.ring!.port; this.t += SIM_DT; copy3(r.prev, r.pos); copy4(r.prevQuat, r.quat);
    if (this.state !== 'approach') { this.done += SIM_DT; r.vel[0] = r.vel[1] = r.vel[2] = 0; if (this.state === 'docked') r.roll = wrap(r.roll - this.targetRate * SIM_DT); quatYPR(0, 0, r.roll, r.quat); return this.done > (this.state === 'docked' ? LATCH : OUCH); }
    r.burning = i.burn && r.fuel > 0; if (r.burning) r.fuel = Math.max(0, r.fuel - SIM_DT / FUEL.ORBIT_BURN_TIME);
    if (this.braking) { this.closing += (DOCK.CLOSING - this.closing) * this.brake; if (this.closing < DOCK.CLOSING + 1.5) this.braking = false; }
    else this.closing = clamp(this.closing + (i.sy / 7 * DOCK.CLOSE_THRUST + (r.burning ? 90 : 0)) * SIM_DT, DOCK.CLOSING_MIN, 90);
    // somebody left a valve open
    this.rollRate = clamp(this.rollRate + (i.sx / 7 * DOCK.ROLL_THRUST + 0.1 * dsin(this.t * 1.7 + this.leak)) * SIM_DT, -2.5, 2.5); this.rollError = this.targetRate - this.rollRate;
    this.ox -= this.ox * E3; this.oy -= this.oy * E3; this.offAxis = Math.sqrt(this.ox * this.ox + this.oy * this.oy);
    this.distance -= this.closing * SIM_DT; r.roll = wrap(r.roll - this.rollRate * SIM_DT); r.speed = this.closing; r.yaw -= r.yaw * E3; r.pitch -= r.pitch * E3;
    r.pos[0] = s.x + this.ox; r.pos[1] = s.y + this.oy; r.pos[2] = s.z + port + HALF + Math.max(0, this.distance);
    for (let k = 0; k < 3; k++) r.vel[k] = (r.pos[k] - r.prev[k]) / SIM_DT; quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    if (this.distance > 0) return false;
    const ok = this.closing <= this.closingMax && Math.abs(this.rollError) <= this.rollMax; this.distance = 0; this.state = ok ? 'docked' : 'failed'; r.burning = false; sim.emit({ t: 'dock', state: ok ? 'contact' : 'failed', pos: [s.x, s.y, s.z + port] });
    if (ok) { sim.docked = true; sim.fuelMax = r.fuel = STACK.FUEL; this.closing = 0; this.rollRate = this.targetRate; this.rollError = 0; } else sim.satelliteDown(s.id, s.x, s.y, s.z);
    return false;
  }
}
const wrap = (a: number) => a > PI ? a - TAU : a < -PI ? a + TAU : a;
