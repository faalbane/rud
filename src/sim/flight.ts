/** Everything before first contact: the globe (orbit.ts), the change of units, the dive, and what the ship touches on the way. */
import { DIVE, FUEL, GLOBE, MACH1, SHIP, SIM_DT, STACK, STEER, WATER_Y } from '../config.ts';
import type { DockView, Vec3 } from '../types.ts';
import { clamp, dasin, datan2, dcos, dexp, dsin, PI, quatYPR, smooth, TAU } from './dmath.ts';
import { ARRIVE_SCALE, arrival, dlog, farOf, latLonOf, sightDown, type Origin } from './globe.ts';
import { DEG, ease, Helm } from './helm.ts';
import { Orbit, type Host, type SampledInput, type Spot } from './orbit.ts';
import { nowhereAt, PLACES, streetsOf } from './places/index.ts';
import { segDist2 } from './vec.ts';
import { visitorAt } from './visitors.ts';

export { curve as stick } from './helm.ts';

const HALF = SHIP.LENGTH / 2;
/** City metres per globe metre at the moment of the change. */
const UNITS = GLOBE.TOP / GLOBE.ENTRY;
/** Part of the speed above cruising that is still there after the entry. */
const KEEP = 0.26;
const PUSH = ease(3), SLOWER = ease(0.28), FASTER = ease(0.9), LIMIT = ease(6), HOLD = ease(4);
/** Metres past which nobody in particular is waiting: a dive into nowhere has its (0, 0) no further ahead than this. */
const AHEAD = 1_500;

export class Flight {
  /** null from 'entry' on. */ globe: Orbit | null; scale: number = GLOBE.REAL; /** The point of the Earth that is (0, 0) down here. */ origin: Origin | null = null;
  readonly helm: Helm; yaw = 0; pitch = 0; speed = 0; /** Seconds since 'arrive'. */ age = 0;
  /** Seconds the stick has been pulled back all the way. */ private pull = 0; /** Levelling out has been asked for. */ private armed = false; private notch = 0; private stray = 0; /** Seconds without fuel. */ private dry = 0; private skips = 0; /** In the air after a skip, on its way back to the water. */ private hop = false; private machs = 0; private trail = 0; private fade = 0;

  constructor(private sim: Host, places: readonly Spot[] = PLACES, private nowhere: (lat: number, lon: number) => number = nowhereAt) { this.globe = new Orbit(sim, places); this.helm = this.globe.helm; }
  get dock(): DockView | null { return this.globe ? this.globe.dock : null; }

  step(i: SampledInput): void {
    const { sim, globe: g } = this, r = sim.rocket;
    if (g) { g.step(i); if (sim.phase === 'orbit' && g.down) this.arrive(g); else if (sim.phase === 'lunar') this.globe = null; } else this.dive(i);
    if (r.speed > sim.stats.topSpeed) sim.stats.topSpeed = r.speed;
  }

  /** From the globe to the city: same direction, same height angle, same heading, other units. */
  private arrive(g: Orbit): void {
    const sim = this.sim, r = sim.rocket, n = g.landing, at = g.places.find((p) => p.n === n); let o: Origin, id = n;
    if (at) o = at; else { const a = Math.min(AHEAD / UNITS, g.height * dcos(g.pitch) / Math.max(0.05, -dsin(g.pitch))) / GLOBE.R, [lat, lon] = latLonOf([0, 1, 2].map((k) => g.up[k] * dcos(a) + g.ahead[k] * dsin(a)) as Vec3); id = this.nowhere(lat, lon); o = { lat, lon, turn: 0 }; }
    const a = arrival(g.up, g.ahead, o), from: Vec3 = [r.pos[0], r.pos[1], r.pos[2]], to: Vec3 = [a.x * UNITS, g.height * UNITS, a.z * UNITS], by = a.yaw - g.yaw, c = dcos(by), s = dsin(by);
    this.globe = null; this.origin = o; sim.arrive(id, from, to, by); this.fade = dlog(ARRIVE_SCALE / sim.layout.def.squeeze); this.scale = ARRIVE_SCALE;
    this.yaw = a.yaw; this.pitch = g.pitch; this.speed = DIVE.SPEED + (g.speed - GLOBE.SPEED) * KEEP; const x = r.prev[0] - from[0], z = r.prev[2] - from[2]; r.prev[0] = to[0] + x * c + z * s; r.prev[1] += to[1] - from[1]; r.prev[2] = to[2] + z * c - x * s; for (let k = 0; k < 3; k++) r.pos[k] = to[k]; r.altKm = Math.max(0, to[1] - WATER_Y) / 1000;
    const h = by / 2, qw = dcos(h), qy = dsin(h), q = r.prevQuat, [px, py, pz, pw] = q; q[0] = qw * px + qy * pz; q[1] = qw * py + qy * pw; q[2] = qw * pz - qy * px; q[3] = qw * pw - qy * py; this.pose(); sim.debris.begin();
  }

  // ───────────── the dive ─────────────
  private dive(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, p = r.pos, h = this.helm, stack = sim.docked; this.age += SIM_DT; for (let k = 0; k < 3; k++) r.prev[k] = p[k]; for (let k = 0; k < 4; k++) r.prevQuat[k] = r.quat[k];
    const high = sim.phase === 'entry'; if (high) this.entry(); this.engine(i); h.step(i.sx, i.sy, this.speed, stack ? STEER.DIVE_STACK : STEER.DIVE); const up = high ? h.climb : this.cushion(i); if (!high) this.lane();
    this.yaw -= (h.turn + h.helpX) * SIM_DT / Math.max(0.35, dcos(this.pitch)); this.pitch += (up + h.helpY) * SIM_DT; this.limits();
    this.pose(); for (let k = 0; k < 3; k++) p[k] += r.vel[k] * SIM_DT; r.altKm = Math.max(0, p[1] - WATER_Y) / 1000; r.heat = 0.35 + 0.65 * smooth(0, 0.3, this.age) * (1 - smooth(0.55, 1.5, this.age)); if (this.age > 1) r.heat *= 1 - smooth(1, 2.2, this.age);
    r.mach = this.speed / MACH1; while (this.machs < 5 && r.mach >= this.machs + 1) { this.machs++; sim.emit({ t: 'mach', n: this.machs, pos: [p[0], p[1], p[2]] }); }
    sim.debris.approach(); this.boom(); this.sweepAir(); this.contact();
  }
  /**
   * The ground comes up fifty times while you keep steering. It also gets flat: seen from up here the place lies up to three degrees lower than on a flat map, so the ship is moved towards it by as much as the curve goes out of the ground,
   * and what was under the nose stays under the nose. Whoever has not touched anything is on his way to the middle of the picture and gets there.
   */
  private entry(): void {
    const { sim } = this, p = sim.rocket.pos, h = this.helm, u = Math.min(1, sim.phaseTime / DIVE.ENTRY_TIME), was = this.scale / GLOBE.REAL, now = (this.scale = u < 1 ? ARRIVE_SCALE * dexp(-this.fade * smooth(0, 1, u)) : sim.layout.def.squeeze) / GLOBE.REAL, d = Math.sqrt(p[0] * p[0] + p[2] * p[2]) + 1e-9;
    const down = sightDown(p[1] * was, d * was / GLOBE.R), k = farOf(p[1] * now, down) * GLOBE.R / (now * d); p[0] *= k; p[2] *= k; if (u >= 1) sim.setPhase('approach');
    const x = wrap(this.yaw - datan2(p[0], p[2])), y = -down - this.pitch, most = STEER.MAGNET * DEG, on = Math.abs(x) < 6 * DEG && Math.abs(y) < 6 * DEG; h.help(on ? clamp(x * 3, -most, most) : 0, on ? clamp(y * 3, -most, most) : 0);
  }
  private pose(): void {
    const r = this.sim.rocket, c = dcos(this.pitch), v = this.speed; r.yaw = this.yaw; r.pitch = this.pitch; r.roll = -this.helm.bank; r.speed = v; quatYPR(r.yaw, r.pitch, r.roll, r.quat); r.vel[0] = -dsin(this.yaw) * c * v; r.vel[1] = dsin(this.pitch) * v; r.vel[2] = -dcos(this.yaw) * c * v;
  }
  /** Coasting: faster downhill than up. Burning: faster and faster until something is in the way. Empty: whatever the dive gives. */
  private engine(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, late = this.age > DIVE.PATIENCE; r.burning = i.burn && r.fuel > 0; r.fuel = Math.max(0, r.fuel - SIM_DT * ((r.burning ? 1 / FUEL.BURN_TIME : 0) + (late ? sim.fuelMax / DIVE.LEAK : 0)));
    const s = dsin(this.pitch), top = sim.docked ? DIVE.STACK_SPEED : DIVE.BURN_SPEED, down = clamp(0.5 - s, 0, 1), coast = r.fuel > 0 ? DIVE.SLOW + (DIVE.SPEED - DIVE.SLOW) * down : 60 + 290 * clamp(0.42 - 1.3 * s, 0, 1), v = this.speed;
    this.speed += r.burning ? Math.min(DIVE.THRUST * SIM_DT, (top - v) * PUSH) : (coast - v) * (v > coast ? SLOWER : FASTER);
  }
  private limits(): void {
    const { rocket: r, layout: { bounds: b } } = this.sim, p = r.pos, D = DIVE; if (this.speed < D.STALL) this.pitch -= (1 - this.speed / D.STALL) * 90 * DEG * SIM_DT;
    const x = (b.x0 + b.x1) / 2 - p[0], z = (b.z0 + b.z1) / 2 - p[2], l = Math.sqrt(x * x + z * z) + 1e-9, out = p[0] < b.x0 - D.OUTSIDE || p[0] > b.x1 + D.OUTSIDE || p[2] < b.z0 - D.OUTSIDE || p[2] > b.z1 + D.OUTSIDE;
    this.stray = out && (r.vel[0] * x + r.vel[2] * z) / l < 0.6 * this.speed * dcos(this.pitch) ? this.stray + SIM_DT : Math.max(0, this.stray - 2 * SIM_DT);
    if (this.stray > D.STRAY) { const most = D.TURN_BACK * DEG * Math.min(1, this.stray - D.STRAY) * SIM_DT; this.yaw += clamp(wrap(datan2(-x, -z) - this.yaw), -most, most); if (p[1] > 200) this.pitch += clamp(-datan2(p[1] - 200, l) - this.pitch, -most, most); } // home is where the invoice is
    this.dry = r.fuel > 0 ? 0 : this.dry + SIM_DT; // without an engine it can hold its nose up for a while, then no more
    const high = Math.min(GLOBE.NOSE, Math.max(D.DRY_LEAST, GLOBE.NOSE - (p[1] - D.ROOF) / 5), this.dry ? Math.max(D.DRY_LEAST, D.DRY_NOSE - D.DRY_SINK * this.dry) : GLOBE.NOSE), n = clamp(this.pitch, -GLOBE.NOSE * DEG, high * DEG); if (n !== this.pitch) { this.pitch += (n - this.pitch) * LIMIT; this.helm.climb = 0; }
  }

  // ───────────── flying low ─────────────
  /** Height over whatever is below. */
  private get clear(): number { const p = this.sim.rocket.pos; return p[1] - (this.sim.land.wet(p[0], p[2]) ? WATER_Y : Math.max(0, this.sim.land.height(p[0], p[2]))); }
  /**
   * Pull up over a street and the ship levels out LEVEL m above it, whether you began a little early or a little late; the stick then catches for a moment at the horizontal, so that holding it too long does not send you up again. Push down and it is off.
   * Anywhere else it only makes a late pull a little stronger. Returns the rate of climb of the nose, rad/s.
   */
  private cushion(i: SampledInput): number {
    const h = this.helm, D = DIVE, low = this.clear; if (this.hop) { if (i.sy) this.hop = false; else { this.level(0); return -HOP / this.speed; } } this.pull = i.sy >= 6 ? this.pull + SIM_DT : 0; if (i.sy < 0) { this.armed = false; this.notch = 0; } else if (this.pull > 0.15 && low < D.CUSHION && this.pitch < 0) { this.armed = true; this.notch = 0.45; } // a tap is a correction, a pull is a decision
    const most = Helm.top(this.sim.docked ? STEER.DIVE_STACK : STEER.DIVE, this.speed) * STEER.PITCH; let level = 0;
    if (this.armed && this.pitch < -0.004) {
      const need = this.speed * (1 - dcos(this.pitch)) / Math.max(1.5, low - D.LEVEL); if (this.street) { const w = clamp(need * 1.06, 0.15 * most, 1.7 * most); h.climb += (w - h.climb) * HOLD * 3; return Math.max(0, h.climb); }
      return Math.max(h.climb, Math.min(need, 1.5 * most));
    }
    if (this.armed && this.notch > 0) { this.notch -= SIM_DT; h.climb = 0; this.pitch *= 0.8; return 0; } if (this.armed && i.sy > 0) this.armed = false;
    if (low < 90 && Math.abs(this.pitch) < (this.armed ? 6 : 2.5) * DEG && this.speed > D.STALL) level = -this.pitch * 3; this.level(level); return h.climb;
  }
  private level(y: number): void { const h = this.helm; h.helpY += ((h.idleY > 0.1 ? y : 0) - h.helpY) * HOLD * 2; }
  /** True while there is a street under the nose that runs its way. */
  private street = false;
  /** Low, shallow and roughly along a street, hands off (or already steering there): the ship finds the middle of it and keeps to it. Whoever comes steeply, or across, is aiming at something and is left alone, unless he has pulled up. */
  private lane(): void {
    const { rocket: { pos: p }, layout: L, land } = this.sim, h = this.helm; this.street = false; let x = 0;
    const q = Math.round(this.yaw / (PI / 2)), off = wrap(this.yaw - q * PI / 2), down = -this.pitch, wish = this.armed ? 1 : Math.max(smooth(31 * DEG, 20 * DEG, down), smooth(40 * DEG, 29 * DEG, down) * smooth(22 * DEG, 12 * DEG, Math.abs(off)));
    if (p[1] < LANE_FROM && wish > 0 && land.streets(p[0], p[2])) {
      const axis = q % 2 ? 0 : 2, way = ((q % 4) + 4) % 4 < 2 ? -1 : 1, side = axis ? p[0] : p[2], along = axis ? p[2] : p[0], next = along + way * this.speed * 0.5; let e = 1e9; // e: metres to the right of the middle
      if (Math.abs(off) < 24 * DEG) { const S = streetsOf(L); for (let k = 0; k < S.length; k++) { const s = S[k], d = side - s.line; if (s.axis === axis && Math.abs(d) < Math.abs(e) && Math.abs(d) < 48 && next > s.lo && next < s.hi) e = d; } }
      if (e < 1e8) {
        if ((axis === 2) === (way > 0)) e = -e; // right is +x going north, +z going east, and the other way round
        const most = LANE_RATE * DEG * wish * smooth(LANE_FROM, LANE_FROM * 0.6, p[1]); this.street = Math.abs(off) < 15 * DEG && Math.abs(e) < 26; x = clamp((off - dasin(clamp(e / Math.max(90, this.speed * 0.5), -0.4, 0.4))) * 5, -most, most);
      }
    }
    h.across(x, h.idleX > 0.1 || h.turn * x > 0);
  }
  /** What a supersonic pass between the houses does to the windows, a moment after the ship. */
  private boom(): void {
    const { sim } = this, r = sim.rocket, m = r.mach, p = r.pos; if (m < 1.15 || p[1] > 70) { this.trail = 0; return; } this.trail += this.speed * SIM_DT; if (this.trail < TRAIL) return; this.trail -= TRAIL;
    sim.boomTrail(p[0], p[1], p[2], m, 2 + Math.round(this.clear * Math.sqrt(m * m - 1) / (m * MACH1 * SIM_DT)));
  }

  // ───────────── what it touches ─────────────
  private sweepAir(): void {
    const sim = this.sim, L = sim.layout, r = sim.rocket, a = r.prev, b = r.pos;
    for (let i = 0; i < L.pickups.length; i++) { const p = L.pickups[i]; if (p.stage !== 'approach' || sim.pickupTaken[i]) continue; const q = p.r + SHIP.RADIUS; if (segDist2(p.x, p.y, p.z, a[0], a[1], a[2], b[0], b[1], b[2]) < q * q) sim.collect(p); }
    const f = 1 / this.speed, fx = r.vel[0] * f * HALF, fy = r.vel[1] * f * HALF, fz = r.vel[2] * f * HALF, wide = sim.docked ? STACK.RADIUS : SHIP.RADIUS;
    for (let i = 0; i < L.airborne.length; i++) { const t = L.airborne[i], q = t.r + wide + 1; if (!sim.airborneHit[i] && segDist2(t.x, t.y, t.z, a[0] - fx, a[1] - fy, a[2] - fz, b[0] + fx, b[1] + fy, b[2] + fz) < q * q) sim.airborneDown(i); }
    // both of you are moving: what counts is the path in the visitor's own frame, whole ship included
    for (let i = 0; i < L.visitors.length; i++) {
      const d = L.visitors[i]; if (sim.visitorHit[i]) continue; const [x, y, z] = visitorAt(d, sim.time, AT), q = d.r + wide; if (Math.abs(x - b[0]) > 160 || Math.abs(y - b[1]) > 160 || Math.abs(z - b[2]) > 160) continue; visitorAt(d, sim.time - SIM_DT, TO);
      if (segDist2(x, y, z, b[0] - fx, b[1] - fy, b[2] - fz, b[0] + fx, b[1] + fy, b[2] + fz) < q * q || segDist2(0, 0, 0, a[0] - TO[0], a[1] - TO[1], a[2] - TO[2], b[0] - x, b[1] - y, b[2] - z) < q * q) { this.speed *= d.type === 'ufo' ? 0.82 : 0.93; sim.visitorDown(i, x, y, z); }
    }
  }
  /** March the nose along this step's path until it touches something. */
  private contact(): void {
    const { sim } = this, { rocket: r, land } = sim, b = r.prev, v = r.vel, f = 1 / this.speed, nx = v[0] * f, ny = v[1] * f, nz = v[2] * f; if (sim.docked && this.rim(nx, ny, nz)) return;
    const n = Math.ceil(this.speed * SIM_DT / 2.5), top = sim.st.top; for (let k = 1; k <= n; k++) {
      const t = k / n * SIM_DT, x = b[0] + v[0] * t + nx * HALF, y = b[1] + v[1] * t + ny * HALF, z = b[2] + v[2] * t + nz * HALF, c = y < top + 2 ? sim.destruct.cellAt(x, y, z, 1.8) : -1; if (c >= 0) { sim.wreck.impact('building', x, y, z, c); return; }
      if (land.wet(x, z)) {
        if (y >= WATER_Y + 1) continue; // shallow and fast: it skips like a very expensive stone
        if (this.skips < 3 && ny > (this.pull > 0 ? SKIP_PULLED : SKIP) && this.speed > 200) { this.skips++; this.hop = true; this.pitch = dasin(Math.min(0.2, Math.abs(ny) * 0.55 + 0.03)); this.helm.climb = 0; this.speed *= 0.93 - 0.4 * Math.max(0, SKIP - ny); r.pos[1] = Math.max(r.pos[1], b[1] + 0.5); this.pose(); sim.emit({ t: 'splash', pos: [x, WATER_Y, z], strength: 1.4 }); return; }
        sim.wreck.impact('water', x, y, z, -1); return;
      }
      if (y < 1 + Math.max(0, land.height(x, z))) { sim.wreck.impact(land.out(x, z) ? 'hill' : 'ground', x, y, z, -1); return; }
      if (y < 14 && sim.phys.vehicleAt(x, y, z, 2.4)) { sim.wreck.impact('vehicle', x, y, z, -1); return; }
    }
  }
  /** The ring touches first more often than not. */
  private rim(nx: number, ny: number, nz: number): boolean {
    const { sim } = this, { rocket: r, land } = sim, b = r.prev, v = r.vel, n = Math.ceil(this.speed * SIM_DT / 5), h = Math.sqrt(nx * nx + nz * nz) + 1e-9, rx = -nz / h, rz = nx / h, ux = -rz * ny, uy = rz * nx - rx * nz, uz = rx * ny, d = HALF + 9; if (r.pos[1] > sim.st.top + STACK.RADIUS + 40 && r.pos[1] > 330) return false;
    for (let k = 1; k <= n; k++) {
      const t = k / n * SIM_DT, cx = b[0] + v[0] * t + nx * d, cy = b[1] + v[1] * t + ny * d, cz = b[2] + v[2] * t + nz * d;
      for (let q = 0; q < 12; q++) {
        const a = q * TAU / 12, c = dcos(a) * STACK.RADIUS, s = dsin(a) * STACK.RADIUS, x = cx + rx * c + ux * s, y = cy + uy * s, z = cz + rz * c + uz * s, cell = y < sim.st.top + 2 ? sim.destruct.cellAt(x, y, z, 1.5) : -1, wet = land.wet(x, z);
        if (cell >= 0) { sim.wreck.impact('building', x, y, z, cell); return true; }
        if (y < (wet ? WATER_Y : Math.max(0, land.height(x, z))) + 1) { sim.wreck.impact(wet ? 'water' : land.out(x, z) ? 'hill' : 'ground', x, y, z, -1); return true; }
      }
    }
    return false;
  }
}
/** Below this height the ship looks for a street to follow, and turns this many degrees per second at most to get there. */
const LANE_FROM = 330, LANE_RATE = 22;
/** The steepest dive (its sine) the water throws back: 17 degrees, or 31 for somebody who has pulled the stick all the way back and is only a little late, as under a bridge. */
const SKIP = -0.3, SKIP_PULLED = -0.52;
/** What pulls the ship down again after it has skipped, m/s2. */
const HOP = 38;
/** Metres between two bangs of a sonic boom. */
const TRAIL = 40;
const AT: Vec3 = [0, 0, 0], TO: Vec3 = [0, 0, 0], wrap = (a: number): number => a - Math.round(a / TAU) * TAU;
