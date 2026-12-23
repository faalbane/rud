/** Everything before first contact: the globe (orbit.ts), the fall from the edge of the air into a town, the dive, and what the ship touches on the way. From orbit to the street it is one line; only the units change, and nothing that anybody could see changes with them. */
import { DIVE, FUEL, GLOBE, MACH1, SHIP, SIM_DT, STACK, STEER, WATER_Y } from '../config.ts';
import type { DockView, Quat, Vec3 } from '../types.ts';
import { clamp, dasin, datan2, dcos, dsin, PI, quatYPR, smooth, TAU } from './dmath.ts';
import { latLonOf, mulInto, overGround, townFrame, townInto, turnInto, under, type Origin } from './globe.ts';
import { DEG, ease, Helm } from './helm.ts';
import { Orbit, type Host, type SampledInput, type Spot } from './orbit.ts';
import { nowhereAt, PLACES, placeOf, streetsOf } from './places/index.ts';
import { haste, STEEP } from './plunge.ts';
import { copy3, copy4, len3, segDist2 } from './vec.ts';
import { visitorAt } from './visitors.ts';

export { curve as stick } from './helm.ts';

const HALF = SHIP.LENGTH / 2;
/** Part of the speed above cruising that is still there in thick air. */
const KEEP = 0.26;
const PUSH = ease(3), SLOWER = ease(0.28), FASTER = ease(0.9), LIMIT = ease(6), HOLD = ease(4), FOLLOW = ease(7);
/** Between these heights the town lets go of the ship: above it falls into town whatever the nose does, below it goes where the nose points and nowhere else. */
const FREE = GLOBE.TOP, HELD = 2 * GLOBE.TOP;
/** Room around the town, metres: the lower the ship, the further out somebody may fall. From CALM down nobody is helped anywhere. */
const ROOM = 600, CALM = 500;
/** Real metres. Higher up there is no air to be faster than. */
const THIN = 13_000;
/** Seconds until the Earth has taken hold. */
const GRIP = 0.5;
/** While the town holds the ship the nose cannot be turned away from it by more than LOOK, nor pushed below it by more than DEEP (whoever holds the stick down because he wants to get down would come down two kilometres short), softly over the last SOFT; and how fast it is brought back if it has been, rad/s. */
const LOOK = 26 * DEG, DEEP = 14 * DEG, SOFT = 10 * DEG, BACK = 40 * DEG;

export class Flight {
  /** null from 'entry' on. */ globe: Orbit | null; scale: number = GLOBE.REAL; /** The point of the Earth that is (0, 0) down here. */ origin: Origin | null = null;
  readonly helm: Helm; yaw = 0; pitch = 0; speed = 0; /** Seconds since 'arrive'. */ age = 0; /** Metres over the ground, which is not flat: 72,000 at 'arrive'. */ height = 0;
  /** Seconds since the town began to let go. */ private free = 0; /** Lowest the ship has been. */ private lowest = 1e9; /** Somebody has steered since 'arrive'. */ private touched = false; /** How it came in, city metres per second. */ private readonly came: Vec3 = [0, 0, 0];
  /** Where the town pulls it: a point under the nose or as near to it as there is something to hit. */ private readonly to: Vec3 = [0, 0, 0]; /** 1 = the town has it, 0 = the hand has it. */ private grip = 0; /** The nose is on nothing at all, and nobody does anything about it. */ private lost = false; /** Shaken by what it hit up there. */ private wobble = 0;
  /** Seconds the stick has been pulled back all the way. */ private pull = 0; /** Levelling out has been asked for. */ private armed = false; private notch = 0; private stray = 0; /** Seconds without fuel. */ private dry = 0; private skips = 0; /** In the air after a skip, on its way back to the water. */ private hop = false; private machs = 0; private trail = 0;

  constructor(private sim: Host, places: readonly Spot[] = PLACES, private nowhere: (lat: number, lon: number) => number = nowhereAt) { this.globe = new Orbit(sim, places); this.helm = this.globe.helm; }
  get dock(): DockView | null { return this.globe ? this.globe.dock : null; }
  /** A drop-in begins in the middle of the fall. With the town there from the start it can be looked at before anything moves; if that is not possible yet, the first step does it, with the same result. */
  begin(): void { if (this.globe && this.sim.start.drop) this.arrive(this.globe); }

  step(i: SampledInput): void {
    this.begin(); const { sim, globe: g } = this, r = sim.rocket;
    if (g) { g.step(i); if (sim.phase === 'orbit' && g.down) this.arrive(g); else if (sim.phase === 'lunar') this.globe = null; } else this.dive(i);
    if (r.speed > sim.stats.topSpeed) sim.stats.topSpeed = r.speed;
  }

  /** From the globe into the space of the town: the same point, the same direction, the same speed, in other units. */
  private arrive(g: Orbit): void {
    const sim = this.sim, r = sim.rocket, n = g.landing, at = g.places.find((p) => p.n === n); let o: Origin, id = n;
    if (at) o = at; else { const a = under(g.height, g.pitch), [lat, lon] = latLonOf([0, 1, 2].map((k) => g.up[k] * dcos(a) + g.ahead[k] * dsin(a)) as Vec3); id = this.nowhere(lat, lon); o = { lat, lon, turn: 0 }; }
    const S = placeOf(id).squeeze, from: Vec3 = [r.pos[0], r.pos[1], r.pos[2]], to = townInto(o, g.at, S, [0, 0, 0]), was = townInto(o, g.atPrev, S, [0, 0, 0]), T = townFrame(o, [0, 0, 0, 1]), home: Quat = [-T[0], -T[1], -T[2], T[3]], turned = mulInto(home, g.frame, [0, 0, 0, 1]);
    // attitude: where the nose points and how the ship leans, seen from the town
    const q = quatYPR(g.yaw, g.pitch, -g.helm.bank) as Quat, f = turnInto(turned, turnInto(q, [0, 0, -1], [0, 0, 0]), [0, 0, 0]), u = turnInto(turned, turnInto(q, [0, 1, 0], [0, 0, 0]), [0, 0, 0]);
    this.yaw = datan2(-f[0], -f[2]); this.pitch = dasin(f[1]); const cy = dcos(this.yaw), sy = dsin(this.yaw), sp = f[1], lean = datan2(u[0] * cy - u[2] * sy, u[0] * sy * sp + u[1] * dcos(this.pitch) + u[2] * cy * sp); this.helm.bank = lean;
    this.globe = null; this.origin = o; this.scale = S; sim.arrive(id, from, to, this.yaw - g.yaw, turned); this.speed = DIVE.SPEED + (g.speed - GLOBE.SPEED) * KEEP; this.wobble = g.shaken;
    copy3(r.pos, to); copy3(r.prev, was); mulInto(mulInto(home, g.framePrev, turned), r.prevQuat, r.prevQuat); this.sink(); for (let k = 0; k < 3; k++) this.came[k] = (to[k] - was[k]) / SIM_DT;
    if (sim.start.drop) { this.age = GRIP; this.pose(); this.age = 0; for (let k = 0; k < 3; k++) this.came[k] = r.vel[k] * STILL; copy4(r.prevQuat, r.quat); } this.pose(); sim.debris.begin();
  }

  // ───────────── the dive ─────────────
  private dive(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, p = r.pos, h = this.helm, stack = sim.docked; this.age += SIM_DT; copy3(r.prev, p); copy4(r.prevQuat, r.quat); this.height = overGround(p[0], p[1], p[2], this.scale);
    const high = this.height > CALM && this.clear > 300; this.grip = sim.phase === 'entry' ? smooth(FREE, HELD, this.height) : 0; if (this.height < HELD) this.free += SIM_DT; if (high) this.hold(i); this.engine(i); h.step(i.sx, i.sy, this.speed, stack ? STEER.DIVE_STACK : STEER.DIVE); const up = high ? h.climb : this.cushion(i); if (!high) this.lane();
    let x = h.turn + h.helpX, y = up + h.helpY; if (high) { const k = smooth(0, GRIP, this.age), g = this.grip * k; x = leash(x, OX * dcos(this.pitch), g, LOOK); y = OY > 0 ? leash(y, OY, smooth(CALM, FREE, this.height) * k, DEEP) : leash(y, OY, g, LOOK); }
    this.yaw -= x * SIM_DT / Math.max(0.35, dcos(this.pitch)); this.pitch += y * SIM_DT; this.limits();
    this.pose(); for (let k = 0; k < 3; k++) p[k] += r.vel[k] * SIM_DT; this.sink(); if (sim.phase === 'entry' && this.height < GLOBE.TOP) sim.setPhase('approach');
    const was = Math.floor(r.mach), n = Math.floor(r.mach = this.speed / MACH1); if (n > was && n > this.machs && this.height * this.scale < THIN) { this.machs = n; sim.emit({ t: 'mach', n, pos: [p[0], p[1], p[2]] }); }
    sim.debris.approach(); this.boom(); this.sweepAir(); this.contact();
  }
  /** What the height says. */
  private sink(): void {
    const r = this.sim.rocket, p = r.pos, h = (this.height = overGround(p[0], p[1], p[2], this.scale)); if (h < this.lowest) this.lowest = h; r.altKm = Math.max(0, h - WATER_Y) / 1000;
    const q = h * this.scale / 8; r.heat = (0.45 + 0.55 * smooth(70_000, 36_000, q)) * smooth(2_200, 14_000, q) * (this.sim.start.drop ? smooth(0, 0.6, this.age) : 1);
  }
  /**
   * High up a degree is a kilometre and nobody can aim at a street. So what the Earth adds to the speed (plunge.ts) goes straight towards the point under the nose as long as that is in town, and towards the nearest part of the town if it is not:
   * what is under the nose stays under the nose, and whoever looks away for a moment still arrives. Hands off, a nose that is on nothing at all comes back to town. Whoever has not touched anything gets to the middle.
   */
  private hold(i: SampledInput): void {
    const { rocket: { pos: p }, layout: { grid: G, bounds: b } } = this.sim, h = this.helm, t = this.to, c = dcos(this.pitch), s = dsin(this.pitch); let x = 0, z = 0, hx = 0, hy = 0; if (i.sx || i.sy) this.touched = true;
    if (this.touched) {
      const far = s < -0.02 ? -p[1] / s : 1e6, w = G.cols * G.pitch / 2, d = G.rows * G.pitch / 2, X = Math.max(0, w - G.pitch), Z = Math.max(0, d - G.pitch), room = ROOM * (1 - smooth(CALM, HELD, this.height)); x = p[0] - dsin(this.yaw) * c * far; z = p[2] - dcos(this.yaw) * c * far;
      const ex = clamp(x, G.x0 + w - X, G.x0 + w + X), ez = clamp(z, G.z0 + d - Z, G.z0 + d + Z); if ((x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) && (s < -0.1 || this.grip > 0)) this.lost = true; else if (ex === x && ez === z) this.lost = false;
      if (this.lost) { this.look(ex, ez); hx = pullIn(OX * c); hy = pullIn(OY); } x = clamp(x, b.x0 - room, b.x1 + room); z = clamp(z, b.z0 - room, b.z1 + room);
    }
    t[0] += (x - t[0]) * FOLLOW; t[2] += (z - t[2]) * FOLLOW; this.look(t[0], t[2]); copy3(A, B); this.look(x, z); if (!this.touched) { hx = pullIn(OX * c); hy = pullIn(OY); } h.help(hx, hy);
  }
  /** Which way a point on the ground is, and how far the nose has to turn to it: into B, OX, OY. */
  private look(x: number, z: number): void { const p = this.sim.rocket.pos; x -= p[0]; z -= p[2]; const y = -p[1], l = Math.sqrt(x * x + y * y + z * z) + 1e-9; B[0] = x / l; B[1] = y / l; B[2] = z / l; OX = wrap(this.yaw - datan2(-x, -z)); OY = dasin(B[1]) - this.pitch; }
  /** Attitude and velocity: its own speed along the nose, and what the Earth adds to it. Low enough to be let go, whoever levels off is braked by the air. */
  private pose(): void {
    const r = this.sim.rocket, c = dcos(this.pitch), v = this.speed, m = NOSE, e = haste(this.height, v); m[0] = -dsin(this.yaw) * c; m[1] = dsin(this.pitch); m[2] = -dcos(this.yaw) * c; r.yaw = this.yaw; r.pitch = this.pitch; r.roll = -this.helm.bank; r.speed = v;
    if (this.wobble > 0.001) { this.wobble *= 0.965; const w = this.wobble, k = w * dsin(this.sim.time * 31); r.yaw += k * 0.12; r.pitch += w * dsin(this.sim.time * 23) * 0.08; r.roll += k * 0.5; } quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    if (!e) { r.vel[0] = m[0] * v; r.vel[1] = m[1] * v; r.vel[2] = m[2] * v; return; }
    const g = this.grip, y = m[1] + (A[1] - m[1]) * g, pull = e * clamp(STEEP / Math.max(0.05, -y), 0.6, 1.25 + 0.35 * g) * (g + (1 - g) * smooth(0.07, 0.4, -m[1])), k = smooth(0, GRIP, this.age); for (let q = 0; q < 3; q++) r.vel[q] = (m[q] * v + (m[q] + (A[q] - m[q]) * g) * pull) * k + this.came[q] * (1 - k);
  }
  /** Coasting: faster downhill than up. Burning: faster and faster until something is in the way. Empty: whatever the dive gives. */
  private engine(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, late = this.free > DIVE.PATIENCE; r.burning = i.burn && r.fuel > 0; r.fuel = Math.max(0, r.fuel - SIM_DT * ((r.burning ? 1 / FUEL.BURN_TIME : 0) + (late ? sim.fuelMax / DIVE.LEAK : 0)));
    const s = dsin(this.pitch), top = sim.docked ? DIVE.STACK_SPEED : DIVE.BURN_SPEED, down = clamp(0.5 - s, 0, 1), coast = r.fuel > 0 ? DIVE.SLOW + (DIVE.SPEED - DIVE.SLOW) * down : 60 + 290 * clamp(0.42 - 1.3 * s, 0, 1), v = this.speed;
    this.speed += r.burning ? Math.min(DIVE.THRUST * SIM_DT, (top - v) * PUSH) : (coast - v) * (v > coast ? SLOWER : FASTER);
  }
  private limits(): void {
    const { rocket: r, layout: { bounds: b } } = this.sim, p = r.pos, D = DIVE; if (this.speed < D.STALL) this.pitch -= (1 - this.speed / D.STALL) * 90 * DEG * SIM_DT;
    const x = (b.x0 + b.x1) / 2 - p[0], z = (b.z0 + b.z1) / 2 - p[2], l = Math.sqrt(x * x + z * z) + 1e-9, out = p[0] < b.x0 - D.OUTSIDE || p[0] > b.x1 + D.OUTSIDE || p[2] < b.z0 - D.OUTSIDE || p[2] > b.z1 + D.OUTSIDE;
    this.stray = out && this.height < HELD && -(dsin(this.yaw) * x + dcos(this.yaw) * z) / l < 0.6 ? this.stray + SIM_DT : Math.max(0, this.stray - 2 * SIM_DT);
    if (this.stray > D.STRAY) { const most = D.TURN_BACK * DEG * Math.min(1, this.stray - D.STRAY) * SIM_DT; this.yaw += clamp(wrap(datan2(-x, -z) - this.yaw), -most, most); if (p[1] > 200) this.pitch += clamp(-datan2(p[1] - 200, l) - this.pitch, -most, most); } // home is where the invoice is
    this.dry = r.fuel > 0 ? 0 : this.dry + SIM_DT; // without an engine it can hold its nose up for a while, then no more
    const high = Math.min(GLOBE.NOSE, Math.max(D.DRY_LEAST, GLOBE.NOSE - (this.height - Math.max(D.ROOF, this.lowest)) / 5), this.dry ? Math.max(D.DRY_LEAST, D.DRY_NOSE - D.DRY_SINK * this.dry) : GLOBE.NOSE), n = clamp(this.pitch, -GLOBE.NOSE * DEG, high * DEG); if (n !== this.pitch) { this.pitch += (n - this.pitch) * LIMIT; this.helm.climb = 0; }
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
    const fx = NOSE[0] * HALF, fy = NOSE[1] * HALF, fz = NOSE[2] * HALF, wide = sim.docked ? STACK.RADIUS : SHIP.RADIUS;
    for (let i = 0; i < L.airborne.length; i++) { const t = L.airborne[i], q = t.r + wide + 1; if (!sim.airborneHit[i] && segDist2(t.x, t.y, t.z, a[0] - fx, a[1] - fy, a[2] - fz, b[0] + fx, b[1] + fy, b[2] + fz) < q * q) sim.airborneDown(i); }
    // both of you are moving: what counts is the path in the visitor's own frame, whole ship included
    for (let i = 0; i < L.visitors.length; i++) {
      const d = L.visitors[i]; if (sim.visitorHit[i]) continue; const [x, y, z] = visitorAt(d, sim.time, AT), q = d.r + wide; if (Math.abs(x - b[0]) > 160 || Math.abs(y - b[1]) > 160 || Math.abs(z - b[2]) > 160) continue; visitorAt(d, sim.time - SIM_DT, TO);
      if (segDist2(x, y, z, b[0] - fx, b[1] - fy, b[2] - fz, b[0] + fx, b[1] + fy, b[2] + fz) < q * q || segDist2(0, 0, 0, a[0] - TO[0], a[1] - TO[1], a[2] - TO[2], b[0] - x, b[1] - y, b[2] - z) < q * q) { this.speed *= d.type === 'ufo' ? 0.82 : 0.93; sim.visitorDown(i, x, y, z); }
    }
  }
  /** March the nose along this step's path until it touches something. */
  private contact(): void {
    const { sim } = this, { rocket: r, land } = sim, b = r.prev, v = r.vel, [nx, ny, nz] = NOSE; if (r.pos[1] > SKY) return; if (sim.docked && this.rim(nx, ny, nz)) return;
    const n = Math.ceil(len3(v[0], v[1], v[2]) * SIM_DT / 2.5), top = sim.st.top; for (let k = 1; k <= n; k++) {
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
    const { sim } = this, { rocket: r, land } = sim, b = r.prev, v = r.vel, n = Math.ceil(len3(v[0], v[1], v[2]) * SIM_DT / 5), h = Math.sqrt(nx * nx + nz * nz) + 1e-9, rx = -nz / h, rz = nx / h, ux = -rz * ny, uy = rz * nx - rx * nz, uz = rx * ny, d = HALF + 9; if (r.pos[1] > sim.st.top + STACK.RADIUS + 40 && r.pos[1] > 330) return false;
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
/** Higher than any roof and any hill, ship included: up here there is nothing to run into. */
const SKY = 700;
/** Part of its speed a drop-in has at the very beginning: it hangs there, and then it falls. */
const STILL = 0.2;
const AT: Vec3 = [0, 0, 0], TO: Vec3 = [0, 0, 0], wrap = (a: number): number => a - Math.round(a / TAU) * TAU;
/** Unit vectors, as of the last step: along the nose, and towards the point the town pulls the ship to; and how far right and up the nose has to turn to get there. */
const NOSE: Vec3 = [0, 0, -1], A: Vec3 = [0, -1, 0], B: Vec3 = [0, -1, 0]; let OX = 0, OY = 0;
/** Help towards something `a` rad away: as gentle as everywhere if it is near, with some determination if it is not. */
const pullIn = (a: number): number => { const most = STEER.MAGNET * DEG + 0.6 * Math.abs(a); return clamp(a * 3, -most, most); };
/** A turn of `v` rad/s, with `a` rad to go to the town in that direction: away from it only as far as `most`, and back if it is further. */
const leash = (v: number, a: number, grip: number, most: number): number => {
  const far = Math.abs(a), away = v * a < 0; if (away) v *= 1 - grip * (1 - clamp((most - far) / SOFT, 0, 1)); return far > most ? v + grip * (a > 0 ? 1 : -1) * Math.min(BACK, (far - most) * 4) : v;
};
