/** Everything before first contact: orbit corridor, re-entry, final approach. */
import { APPROACH, CITY, ENTRY, ORBIT, ROCKET, SIM_DT, WATER_Y } from '../config.ts';
import { clamp, dasin, dcos, dexp, dsin, lerp, quatYPR, smooth } from './dmath.ts';
import type { RudSim, SampledInput } from './sim.ts';
import { len3, segDist2 } from './vec.ts';

const DEG = 0.017453292519943295, HALF = ROCKET.LENGTH / 2;
/** Seconds of burn in a full tank. */
const BURN_TIME = 11;
/** 1 - e^(-k dt): exponential easing factor per step. */
const ease = (k: number) => 1 - dexp(-k * SIM_DT);
const E7 = ease(7), E9 = ease(9), E5 = ease(5), E45 = ease(4.5), E3 = ease(3), EBURN = ease(1.15), ECOAST = ease(0.55);

export class Flight {
  s = 0; vx = 0; vy = 0; yawRate = 0; pitchRate = 0; wobble = 0; wobbleDir = 1; boost = 0; skips = 0; lost = 0;
  /** Velocity direction, lagging behind the nose. */
  dx = 0; dy = 0; dz = -1;
  constructor(private sim: RudSim) {}

  step(i: SampledInput): void {
    const { rocket: r, phase } = this.sim;
    r.prev[0] = r.pos[0]; r.prev[1] = r.pos[1]; r.prev[2] = r.pos[2];
    r.prevQuat[0] = r.quat[0]; r.prevQuat[1] = r.quat[1]; r.prevQuat[2] = r.quat[2]; r.prevQuat[3] = r.quat[3];
    r.burning = i.burn && r.fuel > 0 && phase !== 'entry';
    if (r.burning) r.fuel = Math.max(0, r.fuel - SIM_DT / BURN_TIME);
    this.boost += ((r.burning ? 1 : 0) - this.boost) * E3;
    if (phase === 'approach') this.approach(i); else this.space(i);
    if (r.speed > this.sim.stats.topSpeed) this.sim.stats.topSpeed = r.speed;
  }

  private space(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, orbit = sim.phase === 'orbit', auth = orbit ? 1 : 0.35;
    r.speed = ORBIT.SPEED * (1 + 0.55 * this.boost) * (1 - 0.1 * this.wobble);
    this.vx += (i.sx / 7 * 138 * auth - this.vx) * E7; this.vy += (i.sy / 7 * 108 * auth - this.vy) * E7;
    const p = r.pos; p[0] += this.vx * SIM_DT; p[1] += this.vy * SIM_DT; this.s += r.speed * SIM_DT; p[2] = -this.s;
    if (Math.abs(p[0]) > ORBIT.HALF_W) { p[0] = clamp(p[0], -ORBIT.HALF_W, ORBIT.HALF_W); this.vx *= 0.5; }
    if (Math.abs(p[1]) > ORBIT.HALF_H) { p[1] = clamp(p[1], -ORBIT.HALF_H, ORBIT.HALF_H); this.vy *= 0.5; }
    r.vel[0] = this.vx; r.vel[1] = this.vy; r.vel[2] = -r.speed;
    // the nose leans into the slide; a hit rattles it
    this.wobble *= 0.965; const t = sim.time, shake = this.wobble * dsin(t * 31) * this.wobbleDir;
    r.yaw += (-this.vx * 0.0021 + shake * 0.16 - r.yaw) * E9; r.pitch += (this.vy * 0.0021 + this.wobble * dsin(t * 23) * 0.1 - r.pitch) * E9;
    r.roll += (-this.vx * 0.0052 + shake * 0.5 - r.roll) * E5;
    quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    if (orbit) {
      r.altKm = lerp(ORBIT.ALT_START_KM, ORBIT.ALT_END_KM, clamp(this.s / ORBIT.LENGTH, 0, 1)); r.heat = 0.12 * smooth(0.9, 1, this.s / ORBIT.LENGTH);
      this.sweepOrbit();
      if (this.s >= ORBIT.LENGTH) sim.setPhase('entry');
    } else {
      const u = sim.phaseTime / ENTRY.DURATION;
      r.altKm = lerp(ENTRY.ALT_START_KM, ENTRY.ALT_END_KM, u * (2 - u)); r.heat = Math.max(0.12, smooth(0, 0.35, u) * (1 - 0.65 * smooth(0.72, 1, u)));
      if (u >= 1) this.enterCity();
    }
  }
  private sweepOrbit(): void {
    const sim = this.sim, L = sim.layout, a = sim.rocket.prev, b = sim.rocket.pos, tail = b[2] + HALF, nose = b[2] - HALF;
    for (let i = 0; i < L.satellites.length; i++) {
      const s = L.satellites[i]; if (sim.satelliteHit[i] || s.z > tail + s.r + 30 || s.z < nose - s.r - 30) continue;
      const q = s.r + ROCKET.RADIUS + 2; if (segDist2(s.x, s.y, s.z, a[0], a[1], a[2] + HALF, b[0], b[1], b[2] - HALF) > q * q) continue;
      this.wobble = Math.min(1, 0.45 + s.r * 0.022); this.wobbleDir = s.x > b[0] ? -1 : 1;
      this.vx += (b[0] - s.x) * 1.6; this.vy += (b[1] - s.y) * 1.6; sim.satelliteDown(i);
    }
    for (const p of L.pickups) if (p.stage === 'orbit' && !sim.pickupTaken[p.id] && p.z < tail + 30 && p.z > nose - 30) {
      const q = p.r + ROCKET.RADIUS; if (segDist2(p.x, p.y, p.z, a[0], a[1], a[2], b[0], b[1], b[2] - HALF) < q * q) sim.collect(p);
    }
  }
  private enterCity(): void {
    const sim = this.sim, r = sim.rocket, p = r.pos;
    p[0] = APPROACH.X + p[0] * 0.25; p[1] = APPROACH.Y + p[1] * 0.25; p[2] = APPROACH.Z;
    r.yaw = clamp(-this.vx * 0.0008, -0.06, 0.06); r.pitch = APPROACH.PITCH; r.roll = 0; r.speed = 420; this.yawRate = this.pitchRate = 0;
    quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    this.dx = -dsin(r.yaw) * dcos(r.pitch); this.dy = dsin(r.pitch); this.dz = -dcos(r.yaw) * dcos(r.pitch);
    for (let k = 0; k < 3; k++) r.prev[k] = p[k]; for (let k = 0; k < 4; k++) r.prevQuat[k] = r.quat[k]; // a cut, not a move
    sim.setPhase('approach');
  }

  private approach(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, p = r.pos, rate = 28 * DEG * (r.burning ? 0.66 : 1);
    this.yawRate += (-i.sx / 7 * rate - this.yawRate) * E5; this.pitchRate += (i.sy / 7 * rate - this.pitchRate) * E5;
    r.yaw += this.yawRate * SIM_DT / Math.max(0.35, dcos(r.pitch)); r.pitch += this.pitchRate * SIM_DT;
    // hands off the yaw and the guidance computer drifts back towards something insured
    if (!i.sx) { const ax = -p[0], az = -40 - p[2], off = (ax * -dcos(r.yaw) + az * dsin(r.yaw)) / len3(ax, 0, az); if (Math.abs(off) > 0.16) r.yaw += clamp(off, -0.6, 0.6) * 17 * DEG * SIM_DT; }
    if (!r.burning) r.pitch -= 0.26 * DEG * SIM_DT; // coasting sags a little
    // nobody gets to loiter: the later it is, the heavier the nose
    if (Math.abs(p[0]) > 780 || p[2] < -560) this.lost += SIM_DT;
    const top = (8 - 14 * Math.max(0, sim.phaseTime - 12) - 40 * this.lost) * DEG;
    if (r.pitch < -85 * DEG) { r.pitch = -85 * DEG; this.pitchRate = Math.max(0, this.pitchRate); } else if (r.pitch > top) { r.pitch += (top - r.pitch) * E5; this.pitchRate = Math.min(0, this.pitchRate); }
    r.roll += (this.yawRate * 1.75 - r.roll) * E3;
    quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    const nx = -dsin(r.yaw) * dcos(r.pitch), ny = dsin(r.pitch), nz = -dcos(r.yaw) * dcos(r.pitch);
    this.dx += (nx - this.dx) * E45; this.dy += (ny - this.dy) * E45; this.dz += (nz - this.dz) * E45;
    const n = 1 / len3(this.dx, this.dy, this.dz); this.dx *= n; this.dy *= n; this.dz *= n;
    const target = r.burning || this.lost > 0.5 ? APPROACH.BURN_SPEED : APPROACH.SPEED - 60 * Math.max(0, ny);
    r.speed = Math.max(APPROACH.MIN_SPEED, r.speed + (target - r.speed) * (r.burning ? EBURN : ECOAST));
    const v = r.vel; v[0] = this.dx * r.speed; v[1] = this.dy * r.speed; v[2] = this.dz * r.speed;
    p[0] += v[0] * SIM_DT; p[1] += v[1] * SIM_DT; p[2] += v[2] * SIM_DT;
    r.altKm = Math.max(0, p[1] - WATER_Y) / 1000; r.heat = 0.35 * (1 - smooth(0, 1.6, sim.phaseTime));
    this.sweepAir(); this.contact(nx, ny, nz);
  }
  private sweepAir(): void {
    const sim = this.sim, L = sim.layout, a = sim.rocket.prev, b = sim.rocket.pos;
    for (const p of L.pickups) if (p.stage === 'approach' && !sim.pickupTaken[p.id]) { const q = p.r + ROCKET.RADIUS; if (segDist2(p.x, p.y, p.z, a[0], a[1], a[2], b[0], b[1], b[2]) < q * q) sim.collect(p); }
    for (let i = 0; i < L.airborne.length; i++) { const t = L.airborne[i], q = t.r + ROCKET.RADIUS; if (!sim.airborneHit[i] && segDist2(t.x, t.y, t.z, a[0], a[1], a[2], b[0], b[1], b[2]) < q * q) sim.airborneDown(i); }
  }
  /** March the nose along this step's path until it touches something. */
  private contact(nx: number, ny: number, nz: number): void {
    const sim = this.sim, r = sim.rocket, sp = r.speed, n = Math.ceil(sp * SIM_DT / 2.5), b = r.prev, v = r.vel;
    if (r.pos[1] + ny * HALF > 262) return;
    for (let k = 1; k <= n; k++) {
      const t = k / n * SIM_DT, x = b[0] + v[0] * t + nx * HALF, y = b[1] + v[1] * t + ny * HALF, z = b[2] + v[2] * t + nz * HALF;
      const c = sim.destruct.cellAt(x, y, z, 1.8); if (c >= 0) { sim.wreck.impact('building', x, y, z, c); return; }
      const hill = Math.max(Math.abs(x) - CITY.LAND_HALF_X, CITY.LAND_NORTH - z);
      if (hill > 0 && y < 12 + hill * 0.35) { sim.wreck.impact('hill', x, y, z, -1); return; }
      if (z > CITY.SHORE_Z && y < WATER_Y + 1) {
        // shallow and fast: it skips like a very expensive stone
        if (this.skips < 3 && this.dy > -0.3 && sp > 200) { this.skips++; this.dy = Math.abs(this.dy) * 0.55 + 0.03; r.pitch = Math.max(r.pitch, dasin(this.dy) * 0.8); this.pitchRate = 0; r.speed *= 0.93; r.pos[1] = Math.max(r.pos[1], b[1] + 0.5); sim.emit({ t: 'splash', pos: [x, WATER_Y, z], strength: 1.4 }); return; }
        sim.wreck.impact('water', x, y, z, -1); return;
      }
      if (z <= CITY.SHORE_Z && y < 1) { sim.wreck.impact('ground', x, y, z, -1); return; }
      if (y < 14 && sim.phys.vehicleAt(x, y, z, 2.4)) { sim.wreck.impact('vehicle', x, y, z, -1); return; }
    }
  }
}
