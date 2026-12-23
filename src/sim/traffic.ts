/** Everything that still has somebody (well, something) driving it: sees the mess, brakes too late, swerves into the next lane, piles up. And three waves of it that arrive while the crash is going on. */
import { CRASH, SIM_DT } from '../config.ts';
import type { VehicleDef, VehicleSpec, VehicleType } from '../types.ts';
import { VEHICLES } from './catalog.ts';
import { inTunnel, laneX } from './city.ts';
import { clamp, datan2, dcos, dsin } from './dmath.ts';
import type { Body, Physics } from './physics.ts';
import { streetsOf } from './places/index.ts';
import type { RudSim } from './sim.ts';
import { FOREVER, Q, RUBBLE, type Tiles } from './tiles.ts';

/** Who hears the bang and takes the foot off, metres. */
const EARSHOT = 230;
/** m/s^2: an ordinary emergency stop, and what a coward manages. */
const BRAKE = 9, HARD = 11;
/** How far ahead anybody looks. */
const SIGHT = 52;
/** How far back along a street a wave looks for open road. */
const REACH = 330;
/** At the head of a wave. */
const LEADERS: readonly VehicleType[] = ['tanker', 'semi', 'bus', 'mixer', 'schoolbus', 'garbage'];

/** Behind the wheel. Position and speed along one axis, what it wants to do, and how long it takes to understand what it sees. */
export class Driver {
  /** Across the lane: where it is and where it wants to be. */ side = 0; aim = 0; braking = 0; seen = -1; calm = 0;
  constructor(public v: number, public axis: 0 | 2, public dir: number, /** Steps between seeing and doing. */ public react: number, /** Which wave it belongs to, -1 = none. */ public wave = -1) {}
}
interface Way { axis: 0 | 2; line: number; dir: 1 | -1; goal: number; off: number; room: number; used: number }
interface Wave { at: number; lead: Body; all: Body[]; axis: 0 | 2; dir: number; told: boolean; /** Along the axis: where it ends, and what stands in its way before that. */ goal: number; stop: number; /** How often another one had to be sent. */ tries: number }

export class Traffic {
  readonly waves: Wave[] = [];
  private specs: VehicleSpec[]; private moving: number[];
  constructor(private sim: RudSim, private phys: Physics, private tiles: Tiles) { const V = sim.layout.vehicles; this.specs = V.map((v) => VEHICLES[v.type]); this.moving = V.filter((v) => v.mode).map((v) => v.id); }
  get coming(): boolean { return this.waves.some((w) => !w.told); }

  /** The hit: everybody within earshot is a driver from now on, and more are on their way. */
  bang(x: number, z: number): void {
    const { sim, phys } = this, V = sim.layout.vehicles, rng = sim.rng;
    for (const i of this.moving) {
      if (phys.awake[i]) continue; const d = V[i], a = laneX(d, sim.time), vx = d.axis === 0 ? a : d.x, vz = d.axis === 2 ? a : d.z, dx = vx - x, dz = vz - z, q = dx * dx + dz * dz; if (q > EARSHOT * EARSHOT || inTunnel(sim.layout, d, a)) continue;
      const D = this.drive(i, d, vx, vz, d.speed, rng.int(12, 48)), ahead = d.axis === 0 ? -dx * d.dir : -dz * d.dir; if (ahead > -12 && ahead < 95 && d.mode === 1) { D.driver!.braking = BRAKE * rng.range(0.55, 1.1); D.driver!.seen = sim.step + D.driver!.react; } // it goes off right in front of them
    }
    this.muster(x, z);
  }
  /** Out of the lane law, into a body without an engine body: moved by step() until something touches it. */
  private drive(i: number, d: VehicleDef, x: number, z: number, v: number, react: number, wave = -1): Body { const b = this.phys.make(i, x, d.y, z, d.yaw); b.driver = new Driver(v, d.axis, d.dir, react, wave); this.speed(b); return b; }
  private speed(b: Body): void { const D = b.driver!; b.vel[0] = b.lx = D.axis === 0 ? D.v * D.dir : 0; b.vel[2] = b.lz = D.axis === 2 ? D.v * D.dir : 0; b.vel[1] = b.ly = 0; }

  // ───────────── waves ─────────────
  /** Which streets lead here, how long they are, and how often a wave has been sent down each. */
  private ways: Way[] = []; private hit: [number, number] = [0, 0];
  /** Three convoys, taken from streets far away and put on those that lead here, on the way in already. */
  private muster(x: number, z: number): void {
    const { layout: L } = this.sim; this.hit = [x, z]; this.ways.length = 0;
    // those that pass within 90 m; where hardly any does (a pier, a beach), those that end within 220 m
    for (const near of [90, 220]) {
      if (this.ways.length >= 2) break; this.ways.length = 0;
      for (const s of streetsOf(L)) {
        const across = s.axis === 0 ? z : x, along = clamp(s.axis === 0 ? x : z, s.lo, s.hi), a = (s.axis === 0 ? x : z) - along, b = s.line - across, off = Math.sqrt(a * a + b * b); if (off > near) continue;
        for (const dir of [1, -1] as const) {
          const room = dir > 0 ? along - s.lo : s.hi - along; if (room >= 75) this.ways.push({ axis: s.axis, line: s.line, dir, goal: along, off, room, used: 0 });
        }
      }
    }
    for (let k = 0; k < CRASH.WAVES.length; k++) { const w = this.raise(k, CRASH.WAVES[k], 24 + k * 56); if (w) this.waves.push(w); }
  }
  /** Puts a convoy together on the street with the most open road nearest to the hit: `run` metres of it before the first thing in its way, `left` seconds of the player before it is due. */
  private raise(k: number, at: number, run: number): Wave | null {
    const { sim, phys } = this, { layout: L, rng } = sim, V = L.vehicles, [x, z] = this.hit, busy: Body[] = phys.bodies.filter((b) => b.driver !== null || b.kind === 'vehicle');
    const roads: { way: Way; open: number; free: number; cost: number }[] = [];
    for (const w of this.ways) {
      const c = w.line + lane(w.axis, w.dir, L.def.traffic.left, 0); let from = 0;
      for (let d = 14; ; d += Q) {
        const end = d >= Math.min(w.room + 40, REACH); if (!end && !(d < w.room && this.parked(w.axis, c, w.goal - w.dir * d))) continue;
        const f = d - from - 14, cost = from + w.off * 0.6 + w.used * 60 + Math.max(0, run - f) * 1.5; if (f > 20 && from < 200) roads.push({ way: w, open: from, free: f, cost }); from = d; if (end) break;
      }
    }
    if (!roads.length) return null; roads.sort((a, b) => a.cost - b.cost); let w = roads[0].way, open = 0, D = 0;
    const far = (i: number, r: number) => { const d = V[i]; if (phys.awake[i] || d.y > 1 || sim.vehicleGlass[i]) return false; const a = d.mode ? laneX(d, sim.time) : 0, dx = (d.mode && d.axis === 0 ? a : d.x) - x, dz = (d.mode && d.axis === 2 ? a : d.z) - z; return dx * dx + dz * dz > r * r && !(d.mode && inTunnel(L, d, a)); };
    const take = (ok: (t: VehicleType) => boolean, r: number): number => { let q = rng.int(0, V.length - 1); for (let n = 0; n < V.length; n++, q = q + 1 < V.length ? q + 1 : 0) if (ok(V[q].type) && V[q].type !== 'forklift' && far(q, r)) return q; return -1; };
    const n = rng.int(6, 12), first = take((t) => t === LEADERS[(k + rng.int(0, 1)) % LEADERS.length], 200), leader = first >= 0 ? first : take((t) => LEADERS.includes(t), 160); if (leader < 0) return null;
    const all: Body[] = []; let back0 = 0; const place = (i: number, back: number, lane2: number): Body | null => {
      const p = w.goal - w.dir * back, c = w.line + lane(w.axis, w.dir, L.def.traffic.left, lane2), px = w.axis === 0 ? p : c, pz = w.axis === 0 ? c : p; if (sim.land.wet(px, pz)) return null; const l = this.specs[i].l;
      for (const o of busy) if (Math.abs(o.pos[0] - px) < 4 + (w.axis === 0 ? l / 2 + o.hz : 0) && Math.abs(o.pos[2] - pz) < 4 + (w.axis === 2 ? l / 2 + o.hz : 0) && Math.abs(w.axis === 0 ? o.pos[2] - pz : o.pos[0] - px) < 2.4) return null;
      const b = phys.make(i, px, 0, pz, heading(w.axis, w.dir)); b.driver = new Driver(15, w.axis, w.dir, rng.int(18, 40), k); this.speed(b); busy.push(b); all.push(b); return b;
    };
    let lead: Body | null = null; const c = L.def.traffic.left;
    for (let r = 0; r < roads.length && r < 8 && !lead; r++) {
      const R = roads[r]; w = R.way; open = R.open; D = open + Math.min(run, R.free);
      for (back0 = D; back0 <= open + R.free + 1 && !lead; back0 += 12) { const p = w.goal - w.dir * back0, q = w.line + lane(w.axis, w.dir, c, 0), g = this.gap(w.axis === 0 ? p : q, w.axis === 0 ? q : p, 0, w.axis, w.dir, this.specs[leader], -1, 60); if (g.far > 12 || g.v > 5) lead = place(leader, back0, 0); }
    }
    if (!lead) return null; w.used++; back0 += lead.hz;
    for (let q = 1, tries = 0; q < n && tries < 40; tries++) { const i = take((t) => q === 3 ? LEADERS.includes(t) : !LEADERS.includes(t) || rng.next() < 0.12, 240); if (i < 0) break; if (place(i, back0 + rng.range(-2, 2), q % 2)) q++; back0 += q % 2 ? 6 : 9; }
    // whoever is on the same road ahead of them is swept along instead of standing in the way
    for (const b of phys.bodies) { const o = b.driver; if (!o || o.wave >= 0 || o.axis !== w.axis || o.dir !== w.dir || b.pos[1] > 6 || Math.abs(b.pos[2 - w.axis] - w.line) > 8) continue; const back = (w.goal - b.pos[w.axis]) * w.dir; if (back > open && back < D) { o.wave = k; o.braking = 0; o.seen = -1; all.push(b); } }
    return { at, lead, all, axis: w.axis, dir: w.dir, told: false, goal: w.goal - w.dir * open, stop: w.goal - w.dir * open, tries: 0 };
  }
  /** Does something stand there that is not going anywhere? */
  private parked(axis: 0 | 2, across: number, along: number): boolean { const T = this.tiles, S = T.standing, t = axis === 0 ? T.at(along, across) : T.at(across, along); if (t < 0) return false; if (T.when[t] >= FOREVER) return true; for (let k = S.head[t]; k >= 0; k = S.next[k]) if (!this.phys.awake[S.id[k]]) return true; return false; }
  /** They arrive on the player's clock, however slowly the world is running. */
  private conduct(): void {
    const sim = this.sim, c = sim.crashSeconds, rate = clamp(sim.timeScale * 0.6 + 0.25, 0.3, 1);
    for (let k = 0; k < this.waves.length; k++) {
      // Knocked out before anybody has heard of it (a taxi at 500 km/h does that): another one sets out while there is time, or whoever is next in line leads
      let w = this.waves[k]; const wait = w.at - c, shut = wait > CRASH.WAVE_NOTICE + 1 && (w.stop - w.lead.pos[w.axis]) * w.dir < 5; // no way on for this one, and time for another
      if (!w.told && (shut || !w.lead.driver)) {
        const w2 = wait > 1.4 && w.tries < 4 ? this.raise(k, w.at, Math.min(24 + (w.at - 2) * 14, wait * 24)) : null; w.tries++; if (w2) { w2.tries = w.tries; w = this.waves[k] = w2; }
        else if (!w.lead.driver) { const up = w.all.filter((b) => b.driver && !b.driver.braking), next = up.find((b) => LEADERS.includes(sim.layout.vehicles[b.ref].type)) ?? up[0]; if (next) w.lead = next; else { w.told = true; continue; } }
      }
      const b0 = w.lead, p = b0.pos[w.axis]; if ((sim.step + k * 2) % 6 === 0 && b0.driver) { const g = this.gap(b0.pos[0], b0.pos[2], b0.pos[1] - b0.hy, w.axis, w.dir, b0.spec!, this.phys.bodies.indexOf(b0), 220); w.stop = g.far < 1e8 && g.v < 3 && !this.light(b0) ? p + w.dir * g.far : w.goal; }
      const gap = Math.max(0, Math.min((w.goal - p) * w.dir, (w.stop - p) * w.dir)), left = Math.max(0.15, w.at - c), v = clamp(gap / (left * rate), gap < 50 ? 2.5 : 9, 29), eta = Math.max(0.2, gap / v / rate, left - 1.5);
      for (const b of w.all) if (b.driver && !b.driver.braking && b.driver.wave >= 0) b.driver.v += clamp(v - b.driver.v, -6 * SIM_DT, 14 * SIM_DT);
      if (!w.told && (c > w.at - CRASH.WAVE_NOTICE || eta < CRASH.WAVE_NOTICE)) { w.told = true; const q = w.lead.pos, n = w.all.length; sim.emit({ t: 'wave', lead: w.lead.ref, n, pos: [q[0], q[1], q[2]], eta, label: `${w.lead.spec!.label} + ${n - 1}` }); }
    }
  }

  // ───────────── driving ─────────────
  step(): void {
    const { sim, phys, tiles } = this, step = sim.step, V = sim.layout.vehicles, w = sim.rocket.pos, rare = (step & 12) !== 0; this.conduct();
    // those who are still following their lane: is something in the way? Far from the wreck nobody looks more often than four times a second
    for (let q = step & 3; q < this.moving.length; q += 4) {
      const i = this.moving[q]; if (phys.awake[i]) continue; const d = V[i], a = laneX(d, sim.time); if (inTunnel(sim.layout, d, a)) continue; const x = d.axis === 0 ? a : d.x, z = d.axis === 2 ? a : d.z; if (rare && (Math.abs(x - w[0]) > 300 || Math.abs(z - w[2]) > 300)) continue; const t = tiles.at(x, z); if (t < 0) continue;
      if (d.y < 5 && tiles.crush[t] >= step - 4 && tiles.crush[t] > 0) { phys.buried(phys.wake(i, 0, 0, 0, 0, 0, 0)); continue; }
      if (this.gap(x, z, d.y, d.axis, d.dir, this.specs[i], -1).far < d.speed * d.speed / (2 * BRAKE) + 14) this.drive(i, d, x, z, d.speed, sim.rng.int(6, 30));
    }
    for (let i = 0, n = phys.bodies.length; i < n; i++) { const b = phys.bodies[i]; if (b.driver) this.advance(b, i); }
  }
  private advance(b: Body, i: number): void {
    const { sim, phys, tiles } = this, D = b.driver!, s = b.spec!, p = b.pos, k = D.axis, o = 2 - k; b.prev[0] = p[0]; b.prev[1] = p[1]; b.prev[2] = p[2]; for (let q = 0; q < 4; q++) b.prevQuat[q] = b.quat[q];
    const t = tiles.at(p[0], p[2]); if (t >= 0 && p[1] < 6 && tiles.crush[t] >= sim.step - 1 && tiles.crush[t] > 0) { phys.buried(phys.solid(b)); return; }
    if ((sim.step + b.ref) % 3 === 0 && D.v > 0) {
      const g = this.gap(p[0], p[2], p[1] - b.hy, k, D.dir, s, i), rel = D.v - g.v, stop = rel > 0 ? rel * rel / (2 * BRAKE) : 0, through = D.wave >= 0 && D.v > 5 && this.light(b);
      if (g.far < 0.35 + rel * SIM_DT * 3) { if (!through) { this.meet(b, g.body, g.parked); return; } this.shove(b, D, g.body ?? phys.wake(g.parked, 0, 0, 0, 0, 0, 0)); }
      else if (!through && g.far < stop + (D.wave >= 0 ? 3 : 9)) { if (D.seen < 0) D.seen = sim.step + D.react; else if (sim.step >= D.seen) { D.braking = Math.max(D.braking, g.far < stop ? HARD : BRAKE); if (g.far < stop * 0.8 && !D.aim && D.v > 8 && s.l < 10) D.aim = this.dodge(b, k, o); } }
      else if (D.braking && g.far > stop + 24 && D.v < 3 && D.wave < 0) { D.braking = 0; D.seen = -1; }
    }
    if (D.braking && sim.step >= D.seen) D.v = Math.max(0, D.v - D.braking * SIM_DT);
    if (D.v <= 0 && b.vel[k] !== 0) { this.speed(b); b.prev[k] = p[k]; }
    if (D.v > 0) {
      p[k] += D.dir * D.v * SIM_DT; const slide = clamp((D.aim - D.side) * 3.4, -0.32 * D.v, 0.32 * D.v), was = D.side; D.side += slide * SIM_DT; p[o] += D.side - was; this.speed(b); b.vel[o] = slide; if (o) b.lz = slide; else b.lx = slide;
      const yaw = heading(k, D.dir) + (k === 0 ? -1 : 1) * D.dir * datan2(slide, D.v + 1); b.quat[1] = dsin(yaw / 2); b.quat[3] = dcos(yaw / 2);
      if (sim.land.wet(p[0], p[2]) && p[1] < 6) { phys.solid(b); return; } if (sim.land.out(p[0], p[2])) { D.v = 0; this.speed(b); }
    }
    const h = b.hz, lx = -2 * b.quat[1] * b.quat[3], lz = 2 * b.quat[1] * b.quat[1] - 1; tiles.occupy(i, p[0], p[1], p[2], lx, lz, h, D.v > 0 ? sim.step : FOREVER);
  }
  /** Which way out? Towards the emptier side, or the wrong one. */
  private dodge(b: Body, k: 0 | 2, o: number): number {
    const D = b.driver!, p = b.pos, look = (side: number) => { let n = 0; for (let d = 4; d < 28; d += 4) { const x = k === 0 ? p[0] + D.dir * d : p[0] + side * 3.4, z = k === 0 ? p[2] + side * 3.4 : p[2] + D.dir * d, t = this.tiles.at(x, z); if (t >= 0 && (this.tiles.when[t] >= this.sim.step - 4 && this.tiles.when[t] > 0)) n++; if (this.parked(k, k === 0 ? z : x, k === 0 ? x : z)) n++; } return n; }, l = look(-1), r = look(1); void o;
    return (l === r ? (this.sim.rng.next() < 0.5 ? -1 : 1) : l < r ? -1 : 1) * this.sim.rng.range(2.4, 4.2);
  }
  /** Is what gap() has just found so light that this one would not stop for it? */
  private light(b: Body): boolean { const { body, parked } = this.view; return (body ? (body.kind === 'vehicle' ? body.mass : 1e9) : parked >= 0 ? this.specs[parked].mass : 1e9) < b.mass * 0.55; }
  /** A convoy is expected. What leads it weighs ten tonnes and more, and shoves aside what does not. */
  shove(b: Body, D: Driver, o: Body): void {
    const { phys, sim } = this, k = D.axis, w = 2 - k; if (sim.step - o.ramAt < 12) return; o.ramAt = sim.step; const side = o.pos[w] >= b.pos[w] ? 1 : -1, v = [0, 2.4, 0]; phys.solid(o); v[k] = Math.max(0, D.v * 1.15 - o.vel[k] * D.dir) * D.dir; v[w] = side * (4 + D.v * 0.3); phys.push(o, v[0], v[1], v[2], 1.6);
    if (o.spec) phys.damage(o, 0.75, 30, 'crash'); phys.damage(b, 0.08, 10, 'crash'); D.v *= 1 - 0.45 * o.mass / b.mass; if (!sim.over) sim.stats.rams++;
    sim.emit({ t: 'contact', pos: [(b.pos[0] + o.pos[0]) / 2, 1, (b.pos[2] + o.pos[2]) / 2], strength: Math.min(1, D.v * Math.sqrt(o.mass) / 60), mat: 'metal', a: 'steel', b: 'steel', ram: true });
  }
  /** Bumper to bumper: the rest is for the engine to work out. */
  private meet(b: Body, other: Body | null, parked: number): void { const { phys } = this; phys.solid(b); if (other?.driver) phys.solid(other); if (parked >= 0) phys.wake(parked, 0, 0, 0, 0, 0, 0); }

  private view = { far: 0, v: 0, body: null as Body | null, parked: -1 };
  /** Free road ahead of the front bumper, how fast the thing at the end of it is going the same way, and what it is. self = own index in bodies. */
  private gap(x: number, z: number, y: number, axis: 0 | 2, dir: number, s: VehicleSpec, self: number, sight = SIGHT): { far: number; v: number; body: Body | null; parked: number } {
    const { tiles: T, phys, view: g, sim } = this, S = T.standing, up = y > 5 ? T.N : 0, step = sim.step; g.far = 1e9; g.v = 0; g.body = null; g.parked = -1;
    for (let d = s.l / 2 - 0.5; d < s.l / 2 + sight; d += Q) {
      const t = axis === 0 ? T.at(x + dir * d, z) : T.at(x, z + dir * d); if (t < 0) break;
      const w = T.when[up + t] >= step - 4 && T.when[up + t] > 0 ? T.who[up + t] : 0;
      if (w === RUBBLE) { g.far = Math.max(0, d - s.l / 2 - 1); return g; }
      if (w > 0 && w - 1 !== self) { const b = phys.bodies[w - 1], along = axis === 0 ? (b.pos[0] - x) * dir : (b.pos[2] - z) * dir, across = Math.abs(axis === 0 ? b.pos[2] - z : b.pos[0] - x), lie = Math.abs(axis === 0 ? 2 * b.quat[1] * b.quat[3] : 1 - 2 * b.quat[1] * b.quat[1]), long = b.hz * lie + b.hx * (1 - lie), wide = b.hx * lie + b.hz * (1 - lie); if (!b.hidden && along > 0 && across < wide + s.w / 2) { g.far = Math.max(0, along - long - s.l / 2); g.v = (axis === 0 ? b.vel[0] : b.vel[2]) * dir; g.body = b; return g; } }
      if (!up) for (let k = S.head[t]; k >= 0; k = S.next[k]) { const i = S.id[k]; if (phys.awake[i]) continue; const v = sim.layout.vehicles[i], q = this.specs[i], along = axis === 0 ? (v.x - x) * dir : (v.z - z) * dir, lie = Math.abs(axis === 0 ? dsin(v.yaw) : dcos(v.yaw)), long = (q.l * lie + q.w * (1 - lie)) / 2, wide = (q.w * lie + q.l * (1 - lie)) / 2; if (along > 0 && Math.abs(axis === 0 ? v.z - z : v.x - x) < wide + s.w / 2 - 0.1) { g.far = Math.max(0, along - long - s.l / 2); g.parked = i; return g; } }
    }
    return g;
  }
}
/** Offset from the middle of the street: the inner lane (0) or the outer one, on the side this place drives on. */
const lane = (axis: 0 | 2, dir: number, left: boolean, n: number): number => (n ? 5.1 : 1.75) * dir * (axis === 0 ? 1 : -1) * (left ? -1 : 1);
const heading = (axis: 0 | 2, dir: number): number => (axis === 0 ? (dir > 0 ? -HALF : HALF) : dir > 0 ? 2 * HALF : 0), HALF = 1.5707963267948966;
