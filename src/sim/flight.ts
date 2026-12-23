/** Everything before first contact: orbit corridor, re-entry, final approach. */
import { APPROACH, CITY, ENTRY, FUEL, MACH1, ORBIT, ROCKET, DOCK, SIM_DT, STACK, STEER, WATER_Y } from '../config.ts';
import type { SatelliteDef } from '../types.ts';
import { clamp, dasin, dcos, dexp, dsin, lerp, quatYPR, smooth } from './dmath.ts';
import { Dock, touchesRing } from './dock.ts';
import { groundHeight, outOfTown } from './ground.ts';
import { satelliteAt } from './orbital.ts';
import type { RudSim, SampledInput } from './sim.ts';
import { len3, segDist2 } from './vec.ts';
import { visitorAt } from './visitors.ts';

const DEG = 0.017453292519943295, HALF = ROCKET.LENGTH / 2;
/** 1 - e^(-k dt): exponential easing factor per step. */
const ease = (k: number) => 1 - dexp(-k * SIM_DT);
const SNAP = ease(STEER.SNAP), E14 = ease(14), E9 = ease(9), E5 = ease(5), E3 = ease(3), EBURN = ease(3.2), ECOAST = ease(0.8);
/** Thrust on the final approach, m/s^2: about 2.5 s from coasting to Mach 3. */
const THRUST = 290;
/** Seconds of burning into the upper right corner of the corridor that commit you to the Moon, and how late you can still go. */
const TLI = 1.5, TLI_LATEST = 6900;
/** The same, flown with a ring ship on the nose. */
const S26 = ease(2.6), S22 = ease(2.2), S3 = ease(3), S55 = ease(5.5), STACK_THRUST = 280;

/** Stick position (-7..7) to share of the full turn rate: fine near the middle, everything at the end. */
export const stick = (v: number) => { const u = v / 7; return u * (0.35 + 0.65 * u * u); };

export class Flight {
  s = 0; vx = 0; vy = 0; yawRate = 0; pitchRate = 0; wobble = 0; wobbleDir = 1; boost = 0; skips = 0; lost = 0; private machs = 0; private begging = 0; private hold = 1; private passed = false; dock: Dock | null = null;
  /** Velocity direction, lagging behind the nose. */
  dx = 0; dy = 0; dz = -1;
  constructor(private sim: RudSim) {}

  step(i: SampledInput): void {
    const { rocket: r, phase } = this.sim;
    r.prev[0] = r.pos[0]; r.prev[1] = r.pos[1]; r.prev[2] = r.pos[2];
    r.prevQuat[0] = r.quat[0]; r.prevQuat[1] = r.quat[1]; r.prevQuat[2] = r.quat[2]; r.prevQuat[3] = r.quat[3];
    if (this.dock) { if (this.dock.step(i)) this.undock(); return; }
    r.burning = i.burn && r.fuel > 0 && phase !== 'entry';
    if (r.burning) r.fuel = Math.max(0, r.fuel - SIM_DT / (phase === 'orbit' ? FUEL.ORBIT_BURN_TIME : FUEL.BURN_TIME));
    if (phase === 'orbit') r.fuel = Math.max(0, r.fuel - (i.sx * i.sx + i.sy * i.sy) / 49 * FUEL.RCS * SIM_DT);
    this.boost += ((r.burning ? 1 : 0) - this.boost) * E3;
    if (phase === 'approach') this.approach(i); else this.space(i);
    if (r.speed > this.sim.stats.topSpeed) this.sim.stats.topSpeed = r.speed;
  }

  private space(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, orbit = sim.phase === 'orbit', stack = sim.docked, auth = stack ? 0.7 : 1, lazy = stack ? S26 : SNAP; this.hold += (1 - this.hold) * E3;
    r.speed = lerp(ORBIT.SPEED, ORBIT.BURN_SPEED, this.boost) * (1 - 0.1 * this.wobble) * this.hold;
    this.vx += (stick(i.sx) * STEER.SLIDE_X * auth - this.vx) * lazy; this.vy += (stick(i.sy) * STEER.SLIDE_Y * auth - this.vy) * lazy;
    const p = r.pos; p[0] += this.vx * SIM_DT; p[1] += this.vy * SIM_DT; this.s += r.speed * SIM_DT; p[2] = -this.s;
    if (Math.abs(p[0]) > ORBIT.HALF_W) { p[0] = clamp(p[0], -ORBIT.HALF_W, ORBIT.HALF_W); this.vx *= 0.5; }
    if (Math.abs(p[1]) > ORBIT.HALF_H) { p[1] = clamp(p[1], -ORBIT.HALF_H, ORBIT.HALF_H); this.vy *= 0.5; }
    r.vel[0] = this.vx; r.vel[1] = this.vy; r.vel[2] = -r.speed;
    // the nose leans into the slide; a hit rattles it
    this.wobble *= 0.965; const t = sim.time, shake = this.wobble * dsin(t * 31) * this.wobbleDir;
    r.yaw += (-this.vx * 0.0021 + shake * 0.16 - r.yaw) * E14; r.pitch += (this.vy * 0.0021 + this.wobble * dsin(t * 23) * 0.1 - r.pitch) * E14;
    r.roll += (-this.vx * 0.0052 + shake * 0.5 - r.roll) * E9;
    quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    if (orbit) {
      r.altKm = lerp(ORBIT.ALT_START_KM, ORBIT.ALT_END_KM, clamp(this.s / ORBIT.LENGTH, 0, 1)); r.heat = 0.12 * smooth(0.9, 1, this.s / ORBIT.LENGTH);
      this.sweepOrbit(); if (this.dock) return;
      const push = r.burning && (this.s < TLI_LATEST || (stack && sim.tli > 0)) && p[0] > ORBIT.HALF_W * 0.68 && p[1] > ORBIT.HALF_H * 0.62;
      if (push && !stack && this.begging >= 0) { this.begging += SIM_DT; if (this.begging > TLI) { this.begging = -1; sim.emit({ t: 'tliDenied' }); } }
      sim.tli = clamp(sim.tli + (push && stack ? SIM_DT / TLI : -SIM_DT / 0.8), 0, 1); if (sim.tli >= 1) { sim.toTheMoon(); return; }
      if (this.s >= ORBIT.LENGTH && !(push && stack)) { sim.tli = 0; sim.setPhase('entry'); }
    } else {
      const u = sim.phaseTime / ENTRY.DURATION;
      r.altKm = lerp(ENTRY.ALT_START_KM, ENTRY.ALT_END_KM, u * (2 - u)); r.heat = Math.max(0.12, smooth(0, 0.35, u) * (1 - 0.65 * smooth(0.72, 1, u)));
      if (u >= 1) this.enterCity();
    }
  }
  private sweepOrbit(): void {
    const sim = this.sim, L = sim.layout, a = sim.rocket.prev, b = sim.rocket.pos, tail = b[2] + HALF, nose = b[2] - HALF;
    for (let i = 0; i < L.satellites.length; i++) {
      const s = L.satellites[i]; if (sim.satelliteHit[i]) continue; if (s.ring) { if (!sim.docked) this.ringShip(s, i); continue; } const [x, y, z] = satelliteAt(s, sim.time, AT); if (z > tail + s.r + 30 || z < nose - s.r - 30) continue;
      const q = s.r + ROCKET.RADIUS + 2; if (segDist2(x, y, z, a[0], a[1], a[2] + HALF, b[0], b[1], b[2] - HALF) > q * q && !(sim.docked && segDist2(x, y, z, a[0], a[1], a[2] - HALF, b[0], b[1], b[2] - HALF) < (s.r + STACK.RADIUS) * (s.r + STACK.RADIUS))) continue;
      const shove = sim.docked ? 0.25 : 1.6; this.wobble = Math.min(1, 0.45 + s.r * 0.022) * (sim.docked ? 0.3 : 1); this.wobbleDir = x > b[0] ? -1 : 1;
      this.vx += (b[0] - x) * shove; this.vy += (b[1] - y) * shove; sim.satelliteDown(i, x, y, z);
    }
    for (const p of L.pickups) if (p.stage === 'orbit' && !sim.pickupTaken[p.id] && p.z < tail + 30 && p.z > nose - 30) {
      const q = p.r + ROCKET.RADIUS; if (segDist2(p.x, p.y, p.z, a[0], a[1], a[2], b[0], b[1], b[2] - HALF) < q * q) sim.collect(p);
    }
  }
  /** Arrive at the hub gently and the docking begins; touch anything and it is scrap; between the spokes there is nothing but space. */
  private ringShip(s: SatelliteDef, i: number): void {
    const sim = this.sim, r = sim.rocket, z = r.pos[2] - s.z, g = s.ring!, dx = r.pos[0] - s.x, dy = r.pos[1] - s.y, gap = z - HALF - g.port; if (z < -HALF - g.tube - r.speed * SIM_DT || gap > DOCK.RANGE) return;
    if (gap > 110 && !this.passed) { if (!r.burning && this.boost < 0.12 && dx * dx + dy * dy < DOCK.OFF_AXIS * DOCK.OFF_AXIS && this.vx * this.vx + this.vy * this.vy < DOCK.DRIFT * DOCK.DRIFT) { this.dock = new Dock(sim, s); sim.setPhase('docking'); } return; }
    this.passed = true; const near = Math.sqrt(dx * dx + dy * dy) < g.hub + ROCKET.RADIUS ? g.port : g.tube; // the hub sticks out
    if (z - HALF > near || !touchesRing(s, sim.time, dx, dy, ROCKET.RADIUS + 0.7)) return;
    this.wobble = 1; this.wobbleDir = dx > 0 ? 1 : -1; this.vx += dx * 1.4; this.vy += dy * 1.4; sim.satelliteDown(i, s.x, s.y, s.z);
  }
  /** Back under way, with or without company. */
  private undock(): void { this.dock = null; this.passed = true; this.s = -this.sim.rocket.pos[2]; this.vx = this.vy = 0; this.boost = 0; this.hold = this.sim.docked ? 0.03 : 0.5; if (!this.sim.docked) this.wobble = 1; this.sim.setPhase('orbit'); }
  private enterCity(): void {
    const sim = this.sim, r = sim.rocket, p = r.pos;
    p[0] = APPROACH.X + p[0] * 0.25; p[1] = APPROACH.Y + p[1] * 0.25; p[2] = APPROACH.Z;
    r.yaw = clamp(-this.vx * 0.0008, -0.06, 0.06); r.pitch = APPROACH.PITCH; r.roll = 0; r.speed = APPROACH.SPEED; this.yawRate = this.pitchRate = 0;
    quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    this.dx = -dsin(r.yaw) * dcos(r.pitch); this.dy = dsin(r.pitch); this.dz = -dcos(r.yaw) * dcos(r.pitch);
    for (let k = 0; k < 3; k++) r.prev[k] = p[k]; for (let k = 0; k < 4; k++) r.prevQuat[k] = r.quat[k]; // a cut, not a move
    r.vel[0] = this.dx * r.speed; r.vel[1] = this.dy * r.speed; r.vel[2] = this.dz * r.speed; sim.debris.begin(); sim.setPhase('approach');
  }

  private approach(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, p = r.pos, stack = sim.docked, rate = (stack ? STEER.STACK_RATE : STEER.RATE) * DEG, lazy = stack ? S22 : SNAP, top0 = stack ? STACK.BURN_SPEED : APPROACH.BURN_SPEED;
    this.yawRate += (-stick(i.sx) * rate - this.yawRate) * lazy; this.pitchRate += (stick(i.sy) * rate - this.pitchRate) * lazy;
    r.yaw += this.yawRate * SIM_DT / Math.max(0.35, dcos(r.pitch)); r.pitch += this.pitchRate * SIM_DT;
    // the ship goes where it is told and nowhere else, but nobody gets to loiter: late, or off the map, the nose cannot be held up any more
    if (Math.abs(p[0]) > 1550 || p[2] < -950) this.lost += SIM_DT;
    const top = Math.max(-85, 8 - 14 * Math.max(0, sim.phaseTime - 14) - 40 * this.lost) * DEG;
    if (r.pitch < -85 * DEG) { r.pitch = -85 * DEG; this.pitchRate = Math.max(0, this.pitchRate); } else if (r.pitch > top) { r.pitch += (top - r.pitch) * E5; this.pitchRate = Math.min(0, this.pitchRate); }
    r.roll += (this.yawRate * 2.4 - r.roll) * (stack ? E3 : E9);
    quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    const nx = -dsin(r.yaw) * dcos(r.pitch), ny = dsin(r.pitch), nz = -dcos(r.yaw) * dcos(r.pitch);
    const grip = stack ? (r.burning ? S55 : S3) : SNAP; this.dx += (nx - this.dx) * grip; this.dy += (ny - this.dy) * grip; this.dz += (nz - this.dz) * grip;
    const n = 1 / len3(this.dx, this.dy, this.dz); this.dx *= n; this.dy *= n; this.dz *= n;
    if (r.burning || this.lost > 0.5) r.speed += Math.min((stack ? STACK_THRUST : THRUST) * SIM_DT, (top0 - r.speed) * EBURN);
    else r.speed = Math.max(APPROACH.MIN_SPEED, r.speed + (APPROACH.SPEED - 60 * Math.max(0, ny) - r.speed) * ECOAST);
    r.mach = r.speed / MACH1; while (this.machs < 5 && r.mach >= this.machs + 1) { this.machs++; sim.emit({ t: 'mach', n: this.machs, pos: [p[0], p[1], p[2]] }); }
    const v = r.vel; v[0] = this.dx * r.speed; v[1] = this.dy * r.speed; v[2] = this.dz * r.speed;
    p[0] += v[0] * SIM_DT; p[1] += v[1] * SIM_DT; p[2] += v[2] * SIM_DT;
    r.altKm = Math.max(0, p[1] - WATER_Y) / 1000; r.heat = 0.35 * (1 - smooth(0, 1.6, sim.phaseTime));
    sim.debris.approach(); this.sweepAir(); this.contact(nx, ny, nz);
  }
  private sweepAir(): void {
    const sim = this.sim, L = sim.layout, r = sim.rocket, a = r.prev, b = r.pos;
    for (const p of L.pickups) if (p.stage === 'approach' && !sim.pickupTaken[p.id]) { const q = p.r + ROCKET.RADIUS; if (segDist2(p.x, p.y, p.z, a[0], a[1], a[2], b[0], b[1], b[2]) < q * q) sim.collect(p); }
    for (let i = 0; i < L.airborne.length; i++) { const t = L.airborne[i], q = t.r + ROCKET.RADIUS; if (!sim.airborneHit[i] && segDist2(t.x, t.y, t.z, a[0], a[1], a[2], b[0], b[1], b[2]) < q * q) sim.airborneDown(i); }
    // both of you are moving: what counts is the path in the visitor's own frame, whole ship included
    const n = r.quat, fx = -2 * (n[0] * n[2] + n[3] * n[1]) * HALF, fy = -2 * (n[1] * n[2] - n[3] * n[0]) * HALF, fz = -(1 - 2 * (n[0] * n[0] + n[1] * n[1])) * HALF, wide = sim.docked ? STACK.RADIUS : ROCKET.RADIUS;
    for (let i = 0; i < L.visitors.length; i++) {
      const d = L.visitors[i]; if (sim.visitorHit[i]) continue; const [x, y, z] = visitorAt(d, sim.time, AT), q = d.r + wide; if (Math.abs(x - b[0]) > 160 || Math.abs(y - b[1]) > 160 || Math.abs(z - b[2]) > 160) continue; visitorAt(d, sim.time - SIM_DT, TO);
      if (segDist2(x, y, z, b[0] - fx, b[1] - fy, b[2] - fz, b[0] + fx, b[1] + fy, b[2] + fz) < q * q || segDist2(0, 0, 0, a[0] - TO[0], a[1] - TO[1], a[2] - TO[2], b[0] - x, b[1] - y, b[2] - z) < q * q) { r.speed *= d.type === 'ufo' ? 0.82 : 0.93; sim.visitorDown(i, x, y, z); }
    }
  }
  /** The ring touches first more often than not. */
  private rim(nx: number, ny: number, nz: number): boolean {
    const sim = this.sim, r = sim.rocket, b = r.prev, v = r.vel, n = Math.ceil(r.speed * SIM_DT / 5), h = Math.sqrt(nx * nx + nz * nz) + 1e-9, rx = -nz / h, rz = nx / h, ux = -rz * ny, uy = rz * nx - rx * nz, uz = rx * ny, d = HALF + 9; if (r.pos[1] > 330) return false;
    for (let k = 1; k <= n; k++) {
      const t = k / n * SIM_DT, cx = b[0] + v[0] * t + nx * d, cy = b[1] + v[1] * t + ny * d, cz = b[2] + v[2] * t + nz * d;
      for (let q = 0; q < 12; q++) {
        const a = q * 0.5235987755982988, c = dcos(a) * STACK.RADIUS, s = dsin(a) * STACK.RADIUS, x = cx + rx * c + ux * s, y = cy + uy * s, z = cz + rz * c + uz * s;
        const cell = y < 262 ? sim.destruct.cellAt(x, y, z, 1.5) : -1; if (cell >= 0) { sim.wreck.impact('building', x, y, z, cell); return true; }
        if (dry(x, z)) { if (y < 1 + groundHeight(x, z)) { sim.wreck.impact('hill', x, y, z, -1); return true; } continue; }
        if (z > CITY.SHORE_Z ? y < WATER_Y + 1 : y < 1) { sim.wreck.impact(z > CITY.SHORE_Z ? 'water' : 'ground', x, y, z, -1); return true; }
      }
    }
    return false;
  }
  /** March the nose along this step's path until it touches something. */
  private contact(nx: number, ny: number, nz: number): void {
    const sim = this.sim, r = sim.rocket, sp = r.speed, n = Math.ceil(sp * SIM_DT / 2.5), b = r.prev, v = r.vel; if (sim.docked && this.rim(nx, ny, nz)) return;
    if (r.pos[1] + ny * HALF > 262) return;
    for (let k = 1; k <= n; k++) {
      const t = k / n * SIM_DT, x = b[0] + v[0] * t + nx * HALF, y = b[1] + v[1] * t + ny * HALF, z = b[2] + v[2] * t + nz * HALF;
      const c = sim.destruct.cellAt(x, y, z, 1.8); if (c >= 0) { sim.wreck.impact('building', x, y, z, c); return; }
      if (dry(x, z)) { if (y < 1 + groundHeight(x, z)) { sim.wreck.impact('hill', x, y, z, -1); return; } continue; }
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
const AT: [number, number, number] = [0, 0, 0], TO: [number, number, number] = [0, 0, 0];
/** Out of town and on land: the quay is straight for 1,250 m either way, further out it is somebody else's coast. */
const dry = (x: number, z: number) => outOfTown(x, z) && (z <= CITY.SHORE_Z || Math.abs(x) > 1250);
