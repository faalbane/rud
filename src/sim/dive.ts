/** A crash without the flight before it: for tests, balance and pictures. Whatever is hit, the crash core cannot tell the difference. */
import type { Vec3 } from '../types.ts';
import { dcos, dsin, quatYPR } from './dmath.ts';
import { crates } from './physics.ts';
import { prepare, RudSim } from './sim.ts';
import { copy3, copy4 } from './vec.ts';

/** Down onto `at` (y = where the nose touches if nothing is in the way), yaw 0 = towards -z, pitch in radians (negative = down). */
export interface Dive { place: number; at: Vec3; yaw?: number; pitch?: number; speed?: number; fuel?: number; /** Steps before the hit; decides where the traffic is. */ step?: number }

export function dive(d: Dive): RudSim {
  const s = new RudSim(), r = s.rocket, yaw = d.yaw ?? 0, pitch = d.pitch ?? -0.6, sp = d.speed ?? 700, c = dcos(pitch), v: Vec3 = [-dsin(yaw) * c, dsin(pitch), -dcos(yaw) * c];
  s.arrive(d.place, [0, 0, 0], [0, 0, 0], 0); s.setPhase('approach'); s.step = d.step ?? 600; s.time = s.step / 60;
  r.fuel = d.fuel ?? 0.4; r.yaw = yaw; r.pitch = pitch; r.speed = s.stats.topSpeed = sp; r.vel = [v[0] * sp, v[1] * sp, v[2] * sp]; quatYPR(yaw, pitch, 0, r.quat); copy4(r.prevQuat, r.quat);
  const n: Vec3 = [d.at[0] - v[0] * 900, d.at[1] - v[1] * 900, d.at[2] - v[2] * 900]; // the nose, a metre at a time
  for (let q = 0; q < 2400; q++) {
    for (let k = 0; k < 3; k++) n[k] += v[k]; const [x, y, z] = n, cell = y < s.st.top + 3 ? s.destruct.cellAt(x, y, z, 1.4) : -1, ground = s.land.height(x, z), wet = s.land.wet(x, z);
    const kind = cell >= 0 ? 'building' : wet ? (y < -3 ? 'water' : null) : y <= ground ? (ground > 1 ? 'hill' : 'ground') : y < 6 && s.phys.vehicleAt(x, y, z, 1.4) ? 'vehicle' : null; if (!kind) continue;
    for (let k = 0; k < 3; k++) r.pos[k] = n[k] - v[k] * NOSE; copy3(r.prev, r.pos); s.wreck.impact(kind, x, y, z, cell); return s;
  }
  throw new Error('that goes nowhere');
}
/** From the middle of the ship to its tip. */
const NOSE = 12;
/**
 * The crash before the first crash. Browsers compile code when it is used often enough, and first use would be the moment of impact: four times slower than any crash after it.
 * So let one happen where nobody sees it, a tick per slice (1 to 8 ms, a few longer ones at the start). Needs initPhysics(). Leaves nothing behind.
 */
export function* rehearse(place = 1): Generator<void, void, void> {
  yield* crates(); yield; yield* prepare(place); yield; const s = dive({ place, at: [0, 30, 0], yaw: 0.6, pitch: -0.65, fuel: 1 }); yield;
  for (let k = 0; k < 260 && s.settledStep < 0; k++) { s.tick({ sx: k % 90 < 30 ? 7 : 0, sy: k % 90 > 60 ? 7 : 0, burn: false, boom: k % 50 === 0 && s.boomReady }); if (k === 60) s.boomOf = 1; s.drain(); if (k % 40 === 0) s.hash(); yield; }
  s.free();
}
