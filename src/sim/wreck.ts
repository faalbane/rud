/** After first contact: the rocket comes apart, ploughs, gets shoved around (aftertouch) and explodes on demand (crashbreaker). */
import { COVER } from '../types.ts';
import { GRAVITY, MACH1, ROCKET, SIM_DT, STACK, WATER_Y } from '../config.ts';
import type { Quat, RoadUse } from '../types.ts';
import { clamp, dcos, dsin } from './dmath.ts';
import { coverAt } from './places/land.ts';
import type { Body } from './physics.ts';
import type { RudSim, SampledInput } from './sim.ts';
import { copy3, copy4, len3 } from './vec.ts';

/** The wreck falls faster than the city so that flings stay snappy (second value: after a crashbreaker). */
const WRECK_G = 2.6, FLING_G = 4;
const MAX_BOOMS = 3, BOOM_FUEL = 0.34;
/** Metres between the shock waves a supersonic wreck drags through town. */
const SONIC_STEP = 24;

export class Wreck {
  parts: Body[] = []; lead: Body | null = null;
  /** Aftertouch frame: horizontal heading at impact. */
  hx = 0; hz = -1;
  rest = 0; clock = 0; shockAt = -100; boomAt = -1000; lastStruct = -1; sunk = false; private sonicRun = 0;
  constructor(private sim: RudSim) {}

  impact(kind: 'building' | 'ground' | 'water' | 'vehicle' | 'hill', x: number, y: number, z: number, cell: number): void {
    const sim = this.sim, r = sim.rocket, v = r.vel, sp = r.speed, stack = sim.docked, m = (ROCKET.DRY_MASS + ROCKET.FUEL_MASS * r.fuel + (stack ? STACK.MASS : 0)) / 1000, fuel = Math.min(1, r.fuel);
    const dx = v[0] / sp, dy = v[1] / sp, dz = v[2] / sp, h = Math.sqrt(dx * dx + dz * dz);
    if (h > 0.05) { this.hx = dx / h; this.hz = dz / h; } else { this.hx = -dsin(r.yaw); this.hz = -dcos(r.yaw); }
    r.wrecked = true; r.live = true; r.burning = false; sim.stats.impactSpeed = sp; sim.stats.impactPlace = this.place(kind, x, z, cell);
    sim.setPhase('crash'); sim.impactStep = sim.step;
    const surface = kind === 'hill' ? 'ground' : kind;
    sim.emit({ t: 'impact', pos: [x, y, z], vel: [v[0], v[1], v[2]], energy: 500 * m * sp * sp, surface });
    const deck = cell >= 0 && sim.layout.structures[sim.st.cs[cell]].style === 'deck', e = m * sp * sp / 1e7, n0 = e < 1 ? e : 1 + 1.1 * (Math.sqrt(e) - 1), norm = n0 > 4 ? 4 + (n0 - 4) * 0.3 : n0, flat = kind === 'ground' || kind === 'vehicle' || (deck && dy > -0.7), bite = flat ? Math.min(1.15, 0.45 + 1.2 * -dy) : 1;
    r.fuel = fuel; sim.fuelMax = 1; sim.shipLost(x, Math.max(2, y), z); sim.sighting(x, z); if (stack) sim.ring.release(sim.ringShip, x, y, z, v[0], v[1], v[2]);
    if (kind === 'water') { sim.emit({ t: 'splash', pos: [x, WATER_Y, z], strength: 3 }); this.sunk = true; r.live = false; r.vel[0] = r.vel[1] = r.vel[2] = 0; return; }
    if (sp > MACH1 * 1.15 && kind !== 'hill') for (let k = 1; k < 6; k++) sim.boomTrail(x - dx * k * 30, y - dy * k * 30, z - dz * k * 30, sp / MACH1, k * 3); // its own noise catches up with it
    if (cell >= 0 && sim.layout.structures[sim.st.cs[cell]].style === 'silo') sim.siloHit(x, y, z, sp);
    const px = x + dx * (flat ? 0 : 7), py = Math.max(1.5, y + dy * (flat ? 0 : 7)), pz = z + dz * (flat ? 0 : 7);
    sim.detonate('impact', px, py, pz, (3 + 2.2 * norm) * bite, (34 + 12 * norm) * (0.55 + 0.45 * bite), false);
    if (kind === 'hill') { this.sunk = true; r.live = false; r.vel[0] = r.vel[1] = r.vel[2] = 0; return; }
    if (flat && dy > -0.62) this.rail(x, z, v, y > 6);
    // three sections: 0 = nose (steerable), 1 = middle, 2 = engines. Local z centres -14, +2, +16.5
    const rng = sim.rng, q = r.quat, back = [-14, 2, 16.5], half = [9, 7, 6.5], mass = [16 + 16 * fuel, 9, 10];
    for (let i = 0; i < 3; i++) {
      const k = back[i], bx = r.pos[0] - dx * k, by = Math.max(3, r.pos[1] - dy * k), bz = r.pos[2] - dz * k;
      let vx = v[0], vy = v[1], vz = v[2];
      if (flat) { const keep = 0.86 - 0.35 * -dy; vx *= keep; vz *= keep; vy = Math.min(26, Math.abs(vy) * 0.1 + 3); } else { vx *= 0.9; vy *= 0.8; vz *= 0.9; }
      if (i) { const s = i === 1 ? 0.72 : 0.5; vx = vx * s + rng.range(-26, 26); vy = Math.abs(vy) * 0.4 + rng.range(8, 24); vz = vz * s + rng.range(-26, 26); }
      const b = sim.phys.rocketPart(i, mass[i], half[i], bx, by, bz, q as Quat, vx, vy, vz, rng.range(-3, 3) * (1 + i), rng.range(-2, 2), rng.range(-3, 3) * (1 + i));
      b.rb!.setGravityScale(i ? 1.4 : WRECK_G, false); this.parts.push(b);
    }
    this.lead = this.parts[0]; this.clock = 0; this.shockAt = sim.step; this.lastStruct = cell >= 0 ? sim.st.cs[cell] : -1;
    copy3(r.pos, this.lead.pos); copy3(r.prev, r.pos); copy4(r.prevQuat, r.quat);
  }
  /** A shallow hit does not leave the road: kerbs, parked cars and guardrails turn it into a very long skid down the lanes. */
  private rail(x: number, z: number, v: number[], high: boolean): void {
    const G = this.sim.layout.grid, P = G.pitch, s = Math.sqrt(v[0] * v[0] + v[2] * v[2]), near = (a: number, a0: number) => Math.abs((a - a0) - Math.round((a - a0) / P) * P) < 9, deck = high ? this.deckAt(x, z, 4) : null; let axis = -1;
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
    if (kind === 'water') return sim.land.streets(x, z) || L.def.n < 200 ? 'the harbour' : 'the sea'; if (cell >= 0) return the(L.structures[sim.st.cs[cell]].name); if (B && (x - B.x) * (x - B.x) + (z - B.z) * (z - B.z) < B.r * B.r) return `the ${B.label}`;
    const col = Math.floor((x - G.x0) / G.pitch), row = Math.floor((z - G.z0) / G.pitch), b = col >= 0 && row >= 0 && col < G.cols && row < G.rows ? L.blocks[col + G.cols * row] : null, deck = this.deckAt(x, z, 3);
    if (deck) return deck.kind === 'elevated' ? 'the freeway' : the(deck.name ?? 'bridge'); if (b === 'park') return 'the park'; if (!b) return OUTSIDE[COVER[coverAt(L.land, x, z)]];
    let name = '', d = 60 * 60; for (const s of L.structures) { const q = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z) - (s.hero ? 900 : 0); if (q < d) { d = q; name = s.name; } }
    return name ? `the street outside ${the(name)}` : 'an intersection';
  }

  step(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, b = this.lead, dt = SIM_DT;
    if (!b) { r.prev[0] = r.pos[0]; r.prev[1] = r.pos[1]; r.prev[2] = r.pos[2]; copy4(r.prevQuat, r.quat); return; }
    this.clock += dt;
    if (r.live && !b.hidden) {
      if (i.boom && sim.boomReady && sim.step - this.boomAt > 30) this.boom(i, b);
      const auth = clamp((4.6 - this.clock) / 1.4, 0, 1), a = (b.pos[1] > 7 ? 105 : 56) * auth * dt / 7;
      if (a > 0 && (i.sx || i.sy)) {
        const ax = (-this.hz * i.sx + this.hx * i.sy) * a, az = (this.hx * i.sx + this.hz * i.sy) * a;
        const v = b.vel, s0 = v[0] * v[0] + v[2] * v[2], s1 = (v[0] + ax) * (v[0] + ax) + (v[2] + az) * (v[2] + az);
        if (s1 < s0 || s1 < 130 * 130) sim.phys.push(b, ax, 0, az); else { const k = Math.sqrt(s0 / s1); sim.phys.setVel(b, (v[0] + ax) * k, v[1], (v[2] + az) * k); }
      }
    }
    for (let k = 0; k < 3; k++) if (!this.parts[k].hidden) this.plough(this.parts[k], k);
  }
  /** Break through everything ahead that this much momentum can break. */
  private plough(b: Body, part: number): void {
    const sim = this.sim, v = b.vel; let sp = len3(v[0], v[1], v[2]); sim.phys.setGhost(b, sp > 24 || sim.step - this.boomAt < 14); if (sp < 9 || !b.rb) return;
    const D = sim.destruct, p = b.pos, dx = v[0] / sp, dy = v[1] / sp, dz = v[2] / sp, reach = sp * SIM_DT, n = Math.ceil(reach / 3), was = sp, fresh = sim.step - this.boomAt < 14 && part === 0;
    for (let k = 0; k <= n; k++) {
      const d = reach * k / n + 2, x = p[0] + dx * d, y = p[1] + dy * d, z = p[2] + dz * d, c = D.cellAt(x, y, z, 1.6);
      if (c < 0) continue;
      const S = sim.layout.structures[sim.st.cs[c]], f = sim.st.info[S.id];
      if (S.style === 'silo') { sim.siloHit(x, y, z, sp); sp *= 0.3; break; }
      if (sp < 8 + 9 * S.hp && !fresh) break;
      if (S.id !== this.lastStruct || sim.step - this.shockAt > 40) { this.lastStruct = S.id; this.shock(b, x, y, z, sp, part); }
      D.break(c, dx * sp * 0.4, dy * sp * 0.3 + 4, dz * sp * 0.4, 1 + sp * 0.006, 'rocket');
      const m = D.query(x, y, z, sp > 420 ? 13 : 10.5), hurt = 0.2 + 0.5 * Math.min(1.6, sp / 260); // the hole is wider than the rocket
      for (let q = 0; q < m; q++) { const o = D.hits[q], ex = sim.st.cx[o] - x, ey = sim.st.cy[o] - y, ez = sim.st.cz[o] - z; NEAR[q * 4] = o; NEAR[q * 4 + 1] = ex; NEAR[q * 4 + 2] = ey; NEAR[q * 4 + 3] = ez; if (q >= 31) break; }
      for (let q = 0; q < Math.min(m, 32); q++) { const o = NEAR[q * 4]; if (D.alive[o]) D.hurt(o, hurt * (0.6 + 0.8 * sim.rng.next()), NEAR[q * 4 + 1] * 1.6 + dx * sp * 0.15, NEAR[q * 4 + 2] * 1.6 + 3, NEAR[q * 4 + 3] * 1.6 + dz * sp * 0.15, 1.2, 'rocket'); }
      if (!fresh) sp *= 1 - Math.min(0.5, f.mass * S.hp / 3300 * 28 / b.mass * (sp > 330 ? 1.9 : 1));
    }
    const e = reach + 3, hit = D.clusterCellNear(p[0], p[1], p[2], p[0] + dx * e, p[1] + dy * e, p[2] + dz * e, 5);
    if (hit && sp > 14) { D.chip(hit.cl, hit.k, dx * sp * 0.4, dy * sp * 0.4 + 3, dz * sp * 0.4); if (!fresh) sp *= 0.94; }
    const t = sim.phys.bowl(p[0], p[1], p[2], p[0] + dx * reach, p[1] + dy * reach, p[2] + dz * reach, v[0], v[1], v[2], part ? 3.4 : 5.2);
    if (t) sp *= Math.max(0.72, 1 - t / b.mass * 0.09);
    const deck = p[1] > 6 && p[1] < 50 && sp > 16 ? this.deckAt(p[0], p[2], 1) : null; if (sp > 16 && (p[1] < 4 || (deck && p[1] > deck.y + 1 && p[1] < deck.y + 4.5))) sp -= (14 + 0.42 * sp) * SIM_DT;
    if (sp > 260) sp -= (sp - 260) * 1.5 * SIM_DT; // nothing this shape stays hypersonic for long
    if (!part && sp > MACH1) { this.sonicRun += reach; if (this.sonicRun > SONIC_STEP) { this.sonicRun = 0; sim.hazard.sonic(p[0], p[1], p[2], sp / MACH1); } }
    if (sp !== was) sim.phys.setVel(b, dx * sp, dy * sp, dz * sp);
  }
  /** A hard secondary hit: does damage in its own right. */
  shock(b: Body, x: number, y: number, z: number, sp: number, part: number): void {
    const sim = this.sim, s = sp > 26 ? Math.min(1, sp / (sim.boomsUsed ? 95 : 260)) : 0;
    sim.emit({ t: 'slam', pos: [x, y, z], vel: [b.vel[0], b.vel[1], b.vel[2]], strength: Math.min(1, sp / 120) });
    if (!s || part || sim.step - this.shockAt < 20) return;
    this.shockAt = sim.step; sim.detonate('impact', x, y, z, 1.5 + 1.8 * s, 16 + 13 * s, false);
  }
  /** Spend fuel: blow up, take off, try again somewhere more expensive. */
  private boom(i: SampledInput, b: Body): void {
    const sim = this.sim, p = b.pos, k = this.spend(p); this.clock = 0; this.rest = 0; this.lastStruct = -1; this.shockAt = sim.step; sim.nearSilo(p[0], p[1], p[2]);
    sim.detonate('crashbreaker', p[0], Math.max(2, p[1]), p[2], 2.4 + 1.9 * k, 26 + 15 * k, false);
    b.rb!.setGravityScale(FLING_G, true); const up = Math.sqrt(2 * GRAVITY * FLING_G * (42 + 36 * k)), side = 58, vx = (-this.hz * i.sx + this.hx * i.sy) / 7 * side, vz = (this.hx * i.sx + this.hz * i.sy) / 7 * side;
    sim.phys.setVel(b, b.vel[0] * 0.25 + vx, up, b.vel[2] * 0.25 + vz); b.kicked = sim.step; b.burning = true;
    b.rb!.setAngvel({ x: sim.rng.range(-5, 5), y: sim.rng.range(-3, 3), z: sim.rng.range(-5, 5) }, true);
  }
  /** Pay for one crashbreaker; returns its strength 0..1. */
  spend(p: readonly number[]): number {
    const sim = this.sim, r = sim.rocket, spend = Math.min(BOOM_FUEL, r.fuel), k = spend / BOOM_FUEL; r.fuel -= spend; if (r.fuel < 0.004) r.fuel = 0;
    sim.boomsUsed++; sim.stats.booms++; sim.resetMeter(); this.boomAt = sim.step;
    sim.emit({ t: 'boom', pos: [p[0], p[1], p[2]], power: 0.4 + 0.6 * k, left: r.fuel > 0.03 ? MAX_BOOMS - sim.boomsUsed : 0 }); return k;
  }
  get canBoom(): boolean { return this.sim.boomsUsed < MAX_BOOMS && this.sim.rocket.fuel > 0.03; }

  /** After physics: rocket state follows the lead section. */
  follow(): void {
    const sim = this.sim, r = sim.rocket, b = this.lead; if (!b) return;
    copy3(r.prev, b.prev); copy3(r.pos, b.pos); copy4(r.prevQuat, b.prevQuat); copy4(r.quat, b.quat); copy3(r.vel, b.vel);
    r.speed = len3(b.vel[0], b.vel[1], b.vel[2]); r.mach = r.speed / MACH1; r.altKm = Math.max(0, b.pos[1]) / 1000;
    if (!r.live) return;
    if (b.wet || b.hidden) { r.live = false; this.sunk = true; return; }
    if (b.pos[1] > 7) sim.stats.airtime += SIM_DT;
    this.rest = r.speed < 2 ? this.rest + SIM_DT : 0;
    if (this.rest > (this.canBoom && (sim.boomReady || (sim.destruct.active > 0 && sim.fatigue < 1)) ? 3 : 0.6)) r.live = false;
  }
}
const NEAR = new Float64Array(32 * 4);
const OUTSIDE = { sea: 'the harbour', town: 'the outskirts', trees: 'the woods', grass: 'a meadow', field: 'a field', bare: 'the middle of nowhere', ice: 'the ice' } as const;
