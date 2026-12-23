/** The ring ship, downtown: eighty metres of wheel, looking for somewhere to park. Moves on rails of its own rather than in the physics engine, so it always looks deliberate. */
import { GRAVITY, SIM_DT, STACK, WATER_Y } from '../config.ts';
import { clamp, datan2, dcos, dsin, PI, quatYPR, TAU } from './dmath.ts';
import type { Body } from './physics.ts';
import type { RudSim, SampledInput } from './sim.ts';
import { copy3, copy4 } from './vec.ts';

const R = STACK.RADIUS, RIM = R - 4, HALF_PI = PI / 2;
/** Slower than this it falls over. */
const TIRED = 15;
const TOUCHED = new Int32Array(48);

export class Ring {
  body: Body | null = null; down = false;
  private heading = 0; private speed = 0; private yaw = 0; private lean = 0; private leanRate = 0; private spin = 0; private side = 1; private slamAt = -100; private hx = 0; private hz = -1;
  constructor(private sim: RudSim) {}
  /** Tear loose at the point of impact and keep going. */
  release(ref: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const sim = this.sim, h = Math.sqrt(vx * vx + vz * vz), sp = Math.sqrt(h * h + vy * vy); this.heading = h > 5 ? datan2(-vx, -vz) : 0; this.speed = clamp(48 + sp * 0.13, 60, 165) * clamp(0.55 + h / sp * 0.6, 0.6, 1);
    this.yaw = this.heading; const b = sim.phys.loose('ring', ref, STACK.MASS / 1000, R, R, 5, x, Math.max(y, R * 0.8), z, [0, 0, 0, 1], 'steel'); quatYPR(this.yaw, 0, 0, b.quat); copy4(b.prevQuat, b.quat); b.burning = true; b.vel[1] = 14; this.body = b; this.side = sim.rng.chance(0.5) ? 1 : -1;
  }
  get rolling(): boolean { return this.body !== null && !this.down; }

  step(i: SampledInput): void {
    const b = this.body; if (!b || this.down) return; const sim = this.sim, p = b.pos, v = b.vel; copy3(b.prev, p); copy4(b.prevQuat, b.quat);
    if (sim.rocket.live && !this.lean) this.heading -= i.sx / 7 * 0.4 * SIM_DT; // it leans the way you lean
    this.hx = -dsin(this.heading); this.hz = -dcos(this.heading);
    this.yaw += clamp(this.heading + HALF_PI - this.yaw, -4.2 * SIM_DT, 4.2 * SIM_DT); // the axle swings round until it rolls instead of sliding
    const land = sim.land, edge = sim.layout.bounds, far = land.out(p[0], p[2]), high = land.height(p[0], p[2]) + (this.lean ? R * dcos(this.lean) + 5 * dsin(this.lean) : R), wet = land.shore(p[0], p[2]) < -12;
    v[1] -= GRAVITY * 2 * SIM_DT; p[1] += v[1] * SIM_DT;
    if (!wet && p[1] < high) { p[1] = high; if (v[1] < -9) { this.thud(-v[1] / 50); v[1] *= -0.3; } else v[1] = 0; }
    this.speed = Math.max(0, this.speed - (this.lean ? 14 : far ? 30 : 3.2) * SIM_DT); v[0] = this.hx * this.speed; v[2] = this.hz * this.speed; p[0] += v[0] * SIM_DT; p[2] += v[2] * SIM_DT; this.spin = (this.spin + this.speed / R * SIM_DT) % TAU;
    if (!this.lean && (this.speed < TIRED || p[0] < edge.x0 + 200 || p[0] > edge.x1 - 200 || p[2] < edge.z0 - 120)) { this.lean = 0.03; this.leanRate = 0.25; }
    if (this.lean) { this.leanRate += (1.4 * dsin(this.lean) + 0.1) * SIM_DT; this.lean += this.leanRate * SIM_DT; }
    quatYPR(this.yaw, -this.lean * this.side, -this.spin, b.quat);
    if (wet) {
      if (!b.wet) { b.wet = true; b.burning = false; sim.emit({ t: 'splash', pos: [p[0], WATER_Y, p[2]], strength: 3 }); }
      this.speed *= 0.985; if (p[1] < WATER_Y - R) { this.down = b.asleep = b.hidden = true; v[0] = v[1] = v[2] = 0; } return;
    }
    this.plough(); sim.phys.bowl(p[0] - this.hx * 6, 4, p[2] - this.hz * 6, p[0] + this.hx * 12, 4, p[2] + this.hz * 12, v[0], 0, v[2], 7, false);
    if (this.lean > 1.45) this.flop();
  }
  /** Everything the rim runs into goes. */
  private plough(): void {
    const sim = this.sim, D = sim.destruct, { cx, cy, cz, cs, info } = sim.st, S = sim.layout.structures, p = this.body!.pos, sp = this.speed, side = this.side, sl = dsin(this.lean), cl = dcos(this.lean); let k = 1, cells = 0;
    for (let q = -4; q <= 5; q++) { // from the kerb in front, up and over
      const a = q * 0.36, f = dcos(a) * RIM, u = dsin(a) * RIM, x = p[0] + this.hx * f + this.hz * u * sl * side, y = p[1] + u * cl, z = p[2] + this.hz * f - this.hx * u * sl * side;
      const n = D.query(x, y, z, 6.5); let m = 0; for (let j = 0; j < n && m < 48; j++) TOUCHED[m++] = D.hits[j];
      for (let j = 0; j < m && cells < 40; j++) {
        const c = TOUCHED[j]; if (!D.alive[c]) continue; const T = S[cs[c]]; if (T.style === 'silo') { k *= 0.6; break; } cells++; k *= 1 - Math.min(0.05, 0.0034 * T.hp * info[T.id].mass / 100);
        D.break(c, this.hx * sp * 0.5 + (cx[c] - x), 6 + (cy[c] - y), this.hz * sp * 0.5 + (cz[c] - z), 1.6, 'rocket');
      }
    }
    this.speed *= k; if (cells > 6) this.thud(sp / 120);
  }
  private thud(strength: number): void {
    const sim = this.sim, { pos: p, vel: v } = this.body!; if (sim.step - this.slamAt < 14) return; this.slamAt = sim.step;
    sim.emit({ t: 'slam', pos: [p[0] + this.hx * 20, 6, p[2] + this.hz * 20], vel: [v[0], 0, v[2]], strength: Math.min(1, strength) });
  }
  /** Down it goes, flat, on whatever is there. */
  private flop(): void {
    const sim = this.sim, b = this.body!, p = b.pos; this.down = b.asleep = true; b.vel[0] = b.vel[1] = b.vel[2] = 0; this.lean = HALF_PI; quatYPR(this.yaw, -HALF_PI * this.side, -this.spin, b.quat); p[1] = 5 + sim.land.height(p[0], p[2]); this.slamAt = -100; this.thud(1);
    for (let k = 0; k < 6; k++) { const a = k * TAU / 6; sim.detonate('orbital', p[0] + dcos(a) * RIM, 3, p[2] + dsin(a) * RIM, 2.6, 24, false); }
    sim.dip(0.3, 0.3);
  }
}
