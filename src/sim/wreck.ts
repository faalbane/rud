/** After first contact: the ship comes apart, ploughs, gets shoved around for fifteen seconds (aftertouch) and explodes on demand (crashbreaker). */
import { COVER } from '../types.ts';
import { CRASH, GRAVITY, INPUT_EVERY, MACH1, ROCKET, SHIP, SIM_DT, STACK, WATER_Y } from '../config.ts';
import type { Quat, RoadUse } from '../types.ts';
import { clamp, datan2, dcos, dsin, PI, smooth } from './dmath.ts';
import { laneX } from './city.ts';
import { coverAt } from './places/land.ts';
import type { Body } from './physics.ts';
import type { RudSim, SampledInput } from './sim.ts';
import { copy3, copy4, len3, segDist2 } from './vec.ts';

/** The wreck falls faster than the city so that flings stay snappy (second value: after a crashbreaker). */
const WRECK_G = 2.6, FLING_G = 4.6;
/** Where the ship breaks: centre along local z, half length, tonnes, extra tonnes with a full tank. 0 = nose (the one you steer), 1 = middle, 2 = engines. */
const CUT = [[-7.45, 4.55, 15, 13], [1, 3.9, 9, 0], [8.45, 3.55, 10, 0]] as const;
/** What the nose keeps of its speed, m/s: through a building, and along a street. */
const CARRY = 150, SKID = 175;
/** Aftertouch: m/s^2 and top speed, on the ground and in the air. The world runs at 0.4 while somebody pushes, so what is felt is a sixth of the one and 0.4 of the other: 27 m/s^2, 31 m/s. */
const PUSH = 27, PUSH_AIR = 24, FAST = 31, FAST_AIR = 33.5;
/** What anything it runs into may lift the wreck by, m/s; and how hard whoever steers holds it down, m/s^2. */
const HOP = 8, HOLD = 34, ROUND = [[1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]] as const;
/** Aim assist: how far it looks, and within what cosine of the stick (36 degrees). */
const REACH = 85, CONE = 0.81;
/** Metres between the shock waves a supersonic wreck drags through town. */
const SONIC_STEP = 24;

export class Wreck {
  parts: Body[] = []; lead: Body | null = null;
  /** Aftertouch frame: "forward" for the stick, horizontal. Heading at impact, later the way the wreck is going. Also in rocket.yaw. */
  hx = 0; hz = -1;
  /** Where it all began. */
  ox = 0; oz = 0;
  shockAt = -100; boomAt = -1000; lastStruct = -1; sunk = false; /** Steps since anybody touched the stick. */ idle = 0; /** Caught the crashbreaker sign: one goes off at once and does not count. */ gift = false;
  private sonicRun = 0; private kick = 1; private stuck = 0; /** Where the push really goes, given where the stick points. */ private tx = 0; private tz = 0; private pointed = -1;
  constructor(private sim: RudSim) {}

  impact(kind: 'building' | 'ground' | 'water' | 'vehicle' | 'hill', x: number, y: number, z: number, cell: number): void {
    const sim = this.sim, r = sim.rocket, v = r.vel, sp = r.speed, stack = sim.docked, m = (ROCKET.DRY_MASS + ROCKET.FUEL_MASS * r.fuel + (stack ? STACK.MASS : 0)) / 1000, fuel = Math.min(1, r.fuel);
    const dx = v[0] / sp, dy = v[1] / sp, dz = v[2] / sp, h = Math.sqrt(dx * dx + dz * dz); this.ox = x; this.oz = z;
    if (h > 0.05) { this.hx = dx / h; this.hz = dz / h; } else { this.hx = -dsin(r.yaw); this.hz = -dcos(r.yaw); }
    r.wrecked = true; r.live = true; r.burning = false; sim.stats.impactSpeed = sp; sim.stats.impactPlace = this.place(kind, x, z, cell);
    sim.setPhase('crash'); sim.impactStep = sim.step;
    const surface = kind === 'hill' ? 'ground' : kind;
    sim.emit({ t: 'impact', pos: [x, y, z], vel: [v[0], v[1], v[2]], energy: 500 * m * sp * sp, surface });
    const deck = cell >= 0 && sim.layout.structures[sim.st.cs[cell]].style === 'deck', e = m * sp * sp / 1e7 * CRASH.ENERGY, n0 = e < 1 ? e : 1 + 1.1 * (Math.sqrt(e) - 1), norm = n0 > 4 ? 4 + (n0 - 4) * 0.3 : n0, flat = kind === 'ground' || kind === 'vehicle' || kind === 'hill' || kind === 'water' || (deck && dy > -0.7), bite = kind === 'hill' ? 1 : kind === 'water' ? 0.3 : flat ? Math.min(1.15, 0.45 + 1.2 * -dy) : 1;
    r.fuel = fuel; sim.fuelMax = 1; sim.shipLost(x, Math.max(2, y), z); sim.sighting(x, z); if (stack) sim.ring.release(sim.ringShip, x, y, z, v[0], v[1], v[2]);
    if (sp > MACH1 * 1.15) for (let k = 1; k < 6; k++) sim.boomTrail(x - dx * k * 30, y - dy * k * 30, z - dz * k * 30, sp / MACH1, k * 3); // its own noise catches up with it
    if (cell >= 0 && sim.layout.structures[sim.st.cs[cell]].style === 'silo') sim.siloHit(x, y, z, sp);
    if (kind === 'water') sim.emit({ t: 'splash', pos: [x, WATER_Y, z], strength: 3 });
    sim.phys.traffic.bang(x, z); sim.quote(x, y, z); sim.hazard.shed(x, y, z, v[0], v[2], fuel);
    const px = x + dx * (flat ? 0 : 5), py = Math.max(1.5, y + dy * (flat ? 0 : 5)), pz = z + dz * (flat ? 0 : 5);
    sim.detonate('impact', px, py, pz, (3 + 2.2 * norm) * bite, (34 + 12 * norm) * (0.55 + 0.45 * bite), false);
    if (flat && dy > -0.62 && kind !== 'water') this.rail(x, z, v, y > 6);
    const rng = sim.rng, q = r.quat, w = len3(v[0], v[1], v[2]) + 1e-6, keep = flat ? Math.min((0.86 - 0.35 * -dy) * (kind === 'hill' ? 0.4 : 1), SKID / w) : Math.min(0.9, CARRY / w);
    for (let i = 0; i < 3; i++) {
      const [k, half, dry, wet] = CUT[i], low = SHIP.RADIUS + 0.1, bx = r.pos[0] - dx * k, by = Math.max(low + (kind === 'hill' ? y : 0), r.pos[1] - dy * k), bz = r.pos[2] - dz * k;
      let vx = v[0] * keep, vy = v[1] * keep, vz = v[2] * keep;
      if (flat) vy = Math.min(22, Math.abs(vy) * 0.12 + 3) + (kind === 'hill' ? 14 : 0);
      if (i) { const s = i === 1 ? 0.75 : 0.5; vx = vx * s + rng.range(-24, 24); vy = Math.abs(vy) * 0.4 + rng.range(6, 20); vz = vz * s + rng.range(-24, 24); }
      const b = sim.phys.rocketPart(i, dry + wet * fuel, half, bx, by, bz, q as Quat, vx, vy, vz, rng.range(-3, 3) * (1 + i), rng.range(-2, 2), rng.range(-3, 3) * (1 + i));
      b.rb!.setGravityScale(i ? 1.4 : WRECK_G, false); this.parts.push(b);
    }
    this.lead = this.parts[0]; this.lead.keel = true; this.shockAt = sim.step; this.lastStruct = cell >= 0 ? sim.st.cs[cell] : -1;
    copy3(r.pos, this.lead.pos); copy3(r.prev, r.pos); copy4(r.prevQuat, r.quat); this.face();
  }
  /** A shallow hit does not leave the road: kerbs, parked cars and guardrails turn it into a very long skid down the lanes. */
  private rail(x: number, z: number, v: number[], high: boolean): void {
    const G = this.sim.layout.grid, P = G.pitch, s = Math.sqrt(v[0] * v[0] + v[2] * v[2]), town = this.sim.land.streets(x, z), near = (a: number, a0: number) => town && Math.abs((a - a0) - Math.round((a - a0) / P) * P) < 9, deck = high ? this.deckAt(x, z, 4) : null; let axis = -1;
    if (deck) { if (Math.abs(v[deck.axis]) > 0.22 * s) axis = deck.axis; }
    else if (near(x, G.x0) && Math.abs(v[0]) < 0.45 * s) axis = 2; else if (near(z, G.z0) && Math.abs(v[2]) < 0.45 * s) axis = 0;
    if (axis < 0) return; const o = 2 - axis;
    v[axis] = (v[axis] < 0 ? -1 : 1) * s * 0.96; v[o] = deck ? (deck.line - (o ? z : x)) * 1.2 : v[o] * 0.12;
    this.hx = v[0] / s; this.hz = v[2] / s; const l = Math.sqrt(this.hx * this.hx + this.hz * this.hz); this.hx /= l; this.hz /= l;
  }
  /** The elevated road or bridge at (x, z), give or take `slack` metres. */
  private deckAt(x: number, z: number, slack: number): RoadUse | null {
    for (const r of this.sim.layout.roads) { const across = r.axis ? x : z, along = r.axis ? z : x; if (r.y > 5 && Math.abs(across - r.line) < r.width / 2 + slack && along > r.lo && along < r.hi) return r; }
    return null;
  }
  /** Where it says on the invoice that it happened. */
  private place(kind: string, x: number, z: number, cell: number): string {
    const sim = this.sim, L = sim.layout, G = L.grid, B = L.base, the = (n: string) => (/^(AI|First|Management|Members|The |.*’s)/.test(n) ? n : `the ${n}`);
    if (kind === 'water') return L.def.n < 240 ? 'the harbour' : 'the sea'; if (cell >= 0) return the(L.structures[sim.st.cs[cell]].name); if (B && (x - B.x) * (x - B.x) + (z - B.z) * (z - B.z) < B.r * B.r) return `the ${B.label}`;
    const col = Math.floor((x - G.x0) / G.pitch), row = Math.floor((z - G.z0) / G.pitch), b = col >= 0 && row >= 0 && col < G.cols && row < G.rows ? L.blocks[col + G.cols * row] : null, deck = this.deckAt(x, z, 3);
    if (deck) return deck.kind === 'elevated' ? 'the freeway' : the(deck.name ?? 'bridge'); if (b === 'park') return 'the park'; if (!b) { const c = COVER[coverAt(L.land, x, z)]; return c === 'ice' && L.def.n === 4 ? 'the salt' : OUTSIDE[c]; }
    let name = '', d = 60 * 60; for (const s of L.structures) { const q = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z) - (s.hero ? 900 : 0); if (q < d) { d = q; name = s.name; } }
    return name ? `the street outside ${the(name)}` : 'an intersection';
  }

  step(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, b = this.lead;
    if (!b) { r.prev[0] = r.pos[0]; r.prev[1] = r.pos[1]; r.prev[2] = r.pos[2]; copy4(r.prevQuat, r.quat); return; }
    this.idle = i.sx || i.sy || i.boom ? 0 : this.idle + 1;
    if (r.live && !b.hidden) {
      if (this.gift) { this.gift = false; sim.emit({ t: 'boom', pos: [b.pos[0], b.pos[1], b.pos[2]], power: 0.8, left: CRASH.BOOMS - sim.boomsUsed }); sim.stats.booms++; this.boom(i, b, 0.8); }
      else if (i.boom && sim.boomReady && sim.step - this.boomAt > 30) this.boom(i, b, this.spend(b.pos));
      this.turn(i, b); if (i.sx || i.sy) this.steer(i, b); else this.stuck = 0; this.fence(b, 1); this.stay(b, i.sx !== 0 || i.sy !== 0);
    }
    for (let k = 1; k < 3; k++) if (!this.parts[k].hidden) this.fence(this.parts[k], 0.5);
    for (let k = 0; k < 3; k++) if (!this.parts[k].hidden) this.plough(this.parts[k], k);
  }
  /**
   * Whoever pushes this way means that bus over there: the push leans towards the nearest sign or vehicle still in one piece near the line of the stick.
   * Without it a normal player drives a 24 m wreck through the gaps between the cars and earns less than somebody who watches.
   */
  private lean(p: number[], ux: number, uz: number): void {
    const sim = this.sim, P = sim.phys, V = sim.layout.vehicles; let top = 0; this.tx = ux; this.tz = uz;
    const look = (x: number, z: number, worth: number): void => { const dx = x - p[0], dz = z - p[2], q = dx * dx + dz * dz; if (q > REACH * REACH || q < 64) return; const d = Math.sqrt(q), c = (dx * ux + dz * uz) / d; if (c < CONE) return; const w = worth * (c - 0.6) / (d + 14); if (w > top && !sim.land.wet(p[0] + dx * 0.5, p[2] + dz * 0.5) && !sim.land.wet(p[0] + dx * 0.8, p[2] + dz * 0.8)) { top = w; this.tx = dx / d; this.tz = dz / d; } };
    for (let i = 0; i < V.length; i++) { const v = V[i]; if (P.wrecked[i]) continue; const b = P.car[i], a = !b && v.mode ? laneX(v, sim.time) : 0, y = b ? b.pos[1] : v.y; if ((b && b.hidden) || y - p[1] > 9 || p[1] - y > 30) continue; look(b ? b.pos[0] + b.vel[0] * 0.25 : v.mode && v.axis === 0 ? a : v.x, b ? b.pos[2] + b.vel[2] * 0.25 : v.mode && v.axis === 2 ? a : v.z, 1); }
    for (const s of sim.layout.pickups) if (s.stage === 'crash' && !sim.pickupTaken[s.id]) look(s.x, s.z, 2.5);
  }
  /** Full strength for as long as the clock runs. The push is a stream of small kicks at one end or the other, so the wreck turns as it drifts and sweeps the street. */
  private steer(i: SampledInput, b: Body): void {
    const sim = this.sim, v = b.vel, p = b.pos, air = p[1] - sim.land.height(p[0], p[2]) > 5, k = Math.min(1, Math.sqrt(i.sx * i.sx + i.sy * i.sy) / 7), n = 1 / Math.sqrt(i.sx * i.sx + i.sy * i.sy);
    const wx = (-this.hz * i.sx + this.hx * i.sy) * n, wz = (this.hx * i.sx + this.hz * i.sy) * n, now = i.sx * 16 + i.sy;
    if (now !== this.pointed || (sim.step - sim.impactStep) % (2 * INPUT_EVERY) === 0) { this.pointed = now; this.lean(p, wx, wz); }
    const ux = this.tx, uz = this.tz, along = v[0] * ux + v[2] * uz, ts = Math.max(CRASH.STEER_SLOW, sim.timeScale), top = (air ? FAST_AIR : FAST) / ts * k, ex = p[0] - this.ox, ez = p[2] - this.oz, d = Math.sqrt(ex * ex + ez * ez) + 1e-6, out = (ux * ex + uz * ez) / d;
    const a = clamp(top - along, 0, (air ? PUSH_AIR : PUSH) / (ts * ts) * k * SIM_DT) * (out > 0 ? 1 - out * smooth(CRASH.LEASH, CRASH.FENCE - 20, d) : 1), side = air ? 0.4 : 1.3, px = v[0] - along * ux, pz = v[2] - along * uz;
    sim.phys.push(b, ux * a - px * side * SIM_DT, 0, uz * a - pz * side * SIM_DT);
    if ((sim.step - sim.impactStep) % (3 * INPUT_EVERY) === 0) { this.kick = -this.kick; sim.phys.spin(b, uz * 0.7 * k, this.kick * 1.5 * k, -ux * 0.7 * k); if (!air && r2(v) < 25) sim.phys.push(b, 0, 2.6, 0); }
    // leaning on a wall that will not move: it gives way in the end
    this.stuck = !air && along < 7 ? this.stuck + 1 : 0; if (this.stuck < 10 || this.stuck % 3) return;
    const reach = b.hz + 1.5, c = sim.destruct.cellAt(p[0] + ux * reach, p[1] + 1, p[2] + uz * reach, 1.5); if (c < 0) return; if (sim.layout.structures[sim.st.cs[c]].style === 'silo') return;
    if (sim.destruct.hurt(c, 0.16 * k, ux * 14, 4, uz * 14, 1.2, 'rocket')) this.stuck = 0;
  }
  /** The frame the stick works in swings round to where the wreck is going, but never while somebody is pushing sideways. */
  private turn(i: SampledInput, b: Body): void {
    const v = b.vel, s = Math.sqrt(v[0] * v[0] + v[2] * v[2]); if (s < 14 || Math.abs(i.sx) > 2) return;
    const cross = this.hz * v[0] - this.hx * v[2], dot = this.hx * v[0] + this.hz * v[2], a = clamp(datan2(cross, dot), -PI, PI), most = 0.7 * SIM_DT / this.sim.timeScale * Math.min(1, (s - 14) / 16), t = clamp(a, -most, most), c = dcos(t), n = dsin(t), x = this.hx * c + this.hz * n;
    this.hz = this.hz * c - this.hx * n; this.hx = x; const l = 1 / Math.sqrt(this.hx * this.hx + this.hz * this.hz); this.hx *= l; this.hz *= l; this.face();
  }
  get aim(): number { return datan2(-this.hx, -this.hz); }
  private face(): void { this.sim.rocket.yaw = this.aim; }
  /** It belongs on the street: 140 tonnes do not hop off a bus (only an explosion of its own throws them), and quays hold, for a drowned wreck has nothing left to steer. */
  private stay(b: Body, held: boolean): void {
    const sim = this.sim, P = sim.phys, L = sim.land, [x, y, z] = b.pos, [vx, vy, vz] = b.vel; if (!b.rb) return;
    if (sim.step - this.boomAt > 50) { if (vy > HOP) P.push(b, 0, HOP - vy, 0); else if (held && !b.afloat && y - L.height(x, z) > SHIP.RADIUS + 2) P.push(b, 0, -HOLD * SIM_DT, 0); }
    if (L.wet(x, z) || !L.wet(x + vx * 0.25, z + vz * 0.25) || this.deckAt(x, z, 4)) return;
    let nx = 0, nz = 0; for (const [ex, ez] of ROUND) if (L.wet(x + ex * 22, z + ez * 22)) { nx += ex; nz += ez; } const l = Math.sqrt(nx * nx + nz * nz) + 1e-6, out = (vx * nx + vz * nz) / l;
    if (out > 0) P.push(b, -nx / l * out * 1.3, 0, -nz / l * out * 1.3);
  }
  /** The further out, the less it wants to go on: the wreck stays where the damage is. */
  private fence(b: Body, k: number): void {
    const ex = b.pos[0] - this.ox, ez = b.pos[2] - this.oz, d2 = ex * ex + ez * ez; if (d2 < CRASH.LEASH * CRASH.LEASH || !b.rb) return;
    const d = Math.sqrt(d2), out = (b.vel[0] * ex + b.vel[2] * ez) / d; if (out <= 0) return;
    const s = d > CRASH.FENCE ? 1 : Math.min(1, 9 * k * smooth(CRASH.LEASH, CRASH.FENCE, d) * SIM_DT * (1 + out / 40)); this.sim.phys.push(b, -ex / d * out * s, 0, -ez / d * out * s);
  }
  /** Break through everything ahead that this much momentum can break. */
  private plough(b: Body, part: number): void {
    const sim = this.sim, v = b.vel; let sp = len3(v[0], v[1], v[2]); sim.phys.setGhost(b, sp > 24 || sim.step - this.boomAt < 14); if (sp < 9 || !b.rb) return;
    const D = sim.destruct, p = b.pos, dx = v[0] / sp, dy = v[1] / sp, dz = v[2] / sp, reach = sp * SIM_DT, n = Math.ceil(reach / 3), was = sp, fresh = sim.step - this.boomAt < 14 && part === 0;
    for (let k = 0; k <= n; k++) {
      const d = reach * k / n + 1.5, x = p[0] + dx * d, y = p[1] + dy * d, z = p[2] + dz * d, c = D.cellAt(x, y, z, 1.2);
      if (c < 0) continue;
      const S = sim.layout.structures[sim.st.cs[c]], f = sim.st.info[S.id];
      if (S.style === 'silo') { sim.siloHit(x, y, z, sp); sp *= 0.3; break; }
      if (sp < 8 + 9 * S.hp && !fresh) break;
      if (S.id !== this.lastStruct || sim.step - this.shockAt > 40) { this.lastStruct = S.id; this.shock(b, x, y, z, sp, part); if (!part) sim.onPurpose(-1 - S.id, x, z); }
      D.break(c, dx * sp * 0.4, dy * sp * 0.3 + 4, dz * sp * 0.4, 1 + sp * 0.006, 'rocket');
      const m = D.query(x, y, z, 9.5), hurt = 0.2 + 0.5 * Math.min(1.6, sp / 150); // the hole is wider than the ship
      for (let q = 0; q < m; q++) { const o = D.hits[q], ex = sim.st.cx[o] - x, ey = sim.st.cy[o] - y, ez = sim.st.cz[o] - z; NEAR[q * 4] = o; NEAR[q * 4 + 1] = ex; NEAR[q * 4 + 2] = ey; NEAR[q * 4 + 3] = ez; if (q >= 31) break; }
      for (let q = 0; q < Math.min(m, 32); q++) { const o = NEAR[q * 4]; if (D.alive[o]) D.hurt(o, hurt * (0.6 + 0.8 * sim.rng.next()), NEAR[q * 4 + 1] * 1.6 + dx * sp * 0.15, NEAR[q * 4 + 2] * 1.6 + 3, NEAR[q * 4 + 3] * 1.6 + dz * sp * 0.15, 1.2, 'rocket'); }
      if (!fresh) sp *= 1 - Math.min(0.5, f.mass * S.hp / 3300 * 28 / b.mass);
    }
    const e = reach + 3, hit = D.clusterCellNear(p[0], p[1], p[2], p[0] + dx * e, p[1] + dy * e, p[2] + dz * e, 4);
    if (hit && sp > 14) { D.chip(hit.cl, hit.k, dx * sp * 0.4, dy * sp * 0.4 + 3, dz * sp * 0.4); if (!fresh) sp *= 0.94; }
    const t = sim.phys.bowl(p[0], p[1], p[2], p[0] + dx * reach, p[1] + dy * reach, p[2] + dz * reach, v[0], v[1], v[2], part ? 2.4 : 3.4, part);
    if (t) sp *= Math.max(0.72, 1 - t / b.mass * 0.09);
    const deck = p[1] > 6 && p[1] < 50 && sp > 16 ? this.deckAt(p[0], p[2], 1) : null;
    if (sp > 16 && (p[1] < 4 || (deck && p[1] > deck.y + 1 && p[1] < deck.y + 4.5))) sp -= (10 + 0.55 * sp) * SIM_DT;
    if (sp > 90) sp -= (sp - 90) * 1.5 * SIM_DT; // nothing this shape stays fast for long
    if (!part && sp > MACH1) { this.sonicRun += reach; if (this.sonicRun > SONIC_STEP) { this.sonicRun = 0; sim.hazard.sonic(p[0], p[1], p[2], sp / MACH1); } }
    if (sp !== was) sim.phys.setVel(b, dx * sp, dy * sp, dz * sp);
  }
  /** A hard secondary hit: does damage in its own right. */
  shock(b: Body, x: number, y: number, z: number, sp: number, part: number): void {
    const sim = this.sim, s = sp > 26 ? Math.min(1, sp / 110) : 0;
    sim.emit({ t: 'slam', pos: [x, y, z], vel: [b.vel[0], b.vel[1], b.vel[2]], strength: Math.min(1, sp / 90) });
    if (!s || part || sim.step - this.shockAt < 20) return;
    this.shockAt = sim.step; sim.detonate('impact', x, y, z, 1.5 + 1.8 * s, 16 + 13 * s, false);
  }
  /** Blow up, take off, try again somewhere more expensive. */
  boom(i: SampledInput, b: Body, k: number): void {
    const sim = this.sim, p = b.pos, still = !i.sx && !i.sy; this.lastStruct = -1; this.shockAt = this.boomAt = sim.step; this.stuck = 0; sim.nearSilo(p[0], p[1], p[2]);
    sim.detonate('crashbreaker', p[0], Math.max(2, p[1]), p[2], 3 + 2.6 * k, 30 + 22 * k, false);
    b.rb!.setGravityScale(FLING_G, true); const up = Math.sqrt(2 * GRAVITY * FLING_G * (still ? 16 : 9 + 9 * k)), side = 52, vx = (-this.hz * i.sx + this.hx * i.sy) / 7 * side, vz = (this.hx * i.sx + this.hz * i.sy) / 7 * side;
    sim.phys.setVel(b, b.vel[0] * 0.25 + vx, up, b.vel[2] * 0.25 + vz); b.kicked = sim.step; b.burning = true;
    b.rb!.setAngvel({ x: sim.rng.range(-5, 5), y: sim.rng.range(-3, 3), z: sim.rng.range(-5, 5) }, true);
  }
  /** Pay for one crashbreaker with what is left in the tank; returns its strength, 0.6 to 1. */
  spend(p: readonly number[]): number {
    const sim = this.sim, r = sim.rocket, spend = Math.min(1 / CRASH.BOOMS, r.fuel), k = 0.6 + 0.4 * Math.min(1, spend * CRASH.BOOMS); r.fuel = r.fuel - spend < 0.004 ? 0 : r.fuel - spend;
    sim.boomsUsed++; sim.stats.booms++; this.boomAt = sim.step; sim.recount();
    sim.emit({ t: 'boom', pos: [p[0], p[1], p[2]], power: k, left: CRASH.BOOMS - sim.boomsUsed }); return k;
  }
  get canBoom(): boolean { return this.sim.boomsUsed < CRASH.BOOMS; }

  /** After physics: rocket state follows the lead section. */
  follow(): void {
    const sim = this.sim, r = sim.rocket, b = this.lead; if (!b) return;
    copy3(r.prev, b.prev); copy3(r.pos, b.pos); copy4(r.prevQuat, b.prevQuat); copy4(r.quat, b.quat); copy3(r.vel, b.vel);
    r.speed = len3(b.vel[0], b.vel[1], b.vel[2]); r.mach = r.speed / MACH1; r.altKm = Math.max(0, b.pos[1]) / 1000;
    if (!r.live) return; if (b.hidden) { r.live = false; this.sunk = true; return; }
    if (b.pos[1] > 7) sim.stats.airtime += SIM_DT;
    for (const p of sim.layout.pickups) if (p.stage === 'crash' && !sim.pickupTaken[p.id]) { const q = p.r * 1.0 + SHIP.RADIUS; if (segDist2(p.x, p.y, p.z, r.prev[0], r.prev[1], r.prev[2], r.pos[0], r.pos[1], r.pos[2]) < q * q) sim.collect(p); }
  }
}
const r2 = (v: readonly number[]) => v[0] * v[0] + v[2] * v[2];
const NEAR = new Float64Array(32 * 4);
const OUTSIDE = { sea: 'the harbour', town: 'the outskirts', trees: 'the woods', grass: 'a meadow', field: 'a field', bare: 'the middle of nowhere', ice: 'the ice' } as const;
