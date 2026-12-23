/** What materials do to each other: glass rains on windscreens, fuel runs out, pools and wrecks set their neighbours alight, shock waves break windows. */
import { SIM_DT } from '../config.ts';
import type { FuelPool } from '../types.ts';
import { inTunnel, laneX } from './city.ts';
import type { Body } from './physics.ts';
import type { RudSim } from './sim.ts';
import { gridOver, type Grid } from './static.ts';

/** Edge of the tiles glass falls on. */
const T = 8;
const MAX_POOLS = 18, POOL_BURN = 4.5, SONIC_BUDGET = 110;

export class Hazard {
  readonly pools: FuelPool[] = [];
  /** Per vehicle: windows gone. */
  readonly glass: Uint8Array;
  private lightAt: number[] = [];
  private G: Grid; private rain: Float64Array; private landAt: Int32Array; private falling: number[] = []; private landed: Int32Array; private now: number[] = [];
  private fires: { b: Body; at: number; gen: number }[] = []; private sonicCells = 0;
  constructor(private sim: RudSim) { this.glass = new Uint8Array(sim.layout.vehicles.length); const G = (this.G = gridOver(sim.layout, T, 0)); this.rain = new Float64Array(G.n); this.landAt = new Int32Array(G.n); this.landed = new Int32Array(G.n); }

  // ───────────── fuel ─────────────
  /** Fuel runs out over the ground and finds a spark within `seconds`. */
  spill(x: number, y: number, z: number, r: number, seconds: number): void {
    const sim = this.sim; for (let i = 0; i < this.pools.length; i++) { const p = this.pools[i]; if (p.state !== 'out' && Math.abs(p.y - y) < 4 && (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < r * r * 0.5) return; }
    if (this.pools.length >= MAX_POOLS) return;
    const p: FuelPool = { id: this.pools.length, x, y, z, r, state: 'wet', since: sim.step }; this.pools.push(p); this.lightAt.push(sim.step + Math.round(seconds / SIM_DT));
    sim.emit({ t: 'spill', id: p.id, pos: [x, y, z], radius: r });
  }
  /** A blast lights every puddle it reaches. */
  spark(x: number, y: number, z: number, R: number): void {
    for (let i = 0; i < this.pools.length; i++) { const p = this.pools[i]; if (p.state === 'wet' && Math.abs(p.y - y) < R && (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < (R + p.r) * (R + p.r)) this.lightAt[i] = Math.min(this.lightAt[i], this.sim.step + this.sim.rng.int(4, 26)); }
  }
  private burnPools(): void {
    const sim = this.sim, D = sim.destruct, { cx, cy, cz } = sim.st;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]; if (p.state === 'out') continue;
      if (p.state === 'wet') { if (sim.step >= this.lightAt[i]) { p.state = 'burning'; p.since = sim.step; sim.emit({ t: 'ignite', id: p.id, pos: [p.x, p.y, p.z], radius: p.r, seconds: POOL_BURN }); sim.emit({ t: 'explosion', kind: 'fuel', pos: [p.x, p.y + 1, p.z], radius: p.r, power: 0.8 }); this.spark(p.x, p.y, p.z, p.r); } continue; }
      const age = sim.step - p.since; if (age > POOL_BURN / SIM_DT) { p.state = 'out'; p.since = sim.step; continue; }
      if ((age + i * 5) % 15) continue;
      this.around(p.x, p.y, p.z, p.r + 1, 0, 0.45);
      const n = D.query(p.x, p.y + 2, p.z, p.r + 5); let k = 0; for (let q = 0; q < n && k < 10; q++) { const c = D.hits[q]; if (cy[c] < p.y + 9 && cy[c] > p.y) FIRE[k++] = c; }
      for (let q = 0; q < k; q++) { const c = FIRE[q]; if (D.alive[c]) D.hurt(c, 0.05 + 0.04 * sim.rng.next(), (cx[c] - p.x) * 0.2, 2, (cz[c] - p.z) * 0.2, 1.8, 'rocket'); }
    }
  }

  // ───────────── fire ─────────────
  /** Set a vehicle alight. gen = how many cars the fire has already jumped. */
  flame(b: Body, gen: number): void {
    if (b.burning || b.wet || !b.spec || this.sim.over) return; const r = this.sim.rng;
    b.burning = true; if (!b.how) b.how = 'well done'; this.sim.phys.damage(b, 0.3, 0, 'fire');
    if (r.next() < 0.7 - gen * 0.12) this.sim.vehicleFuse(b, r.range(0.7, 3)); this.catch(b, gen);
  }
  /** Something is burning here: its neighbours are next. */
  catch(b: Body, gen: number): void { if (gen < 4 && this.fires.length < 60) this.fires.push({ b, at: this.sim.step + this.sim.rng.int(35, 110), gen }); }
  private around(x: number, y: number, z: number, r: number, gen: number, chance: number): void {
    const { layout: L, phys, rng, time } = this.sim, V = L.vehicles;
    for (let i = 0; i < V.length; i++) {
      const c = phys.car[i], d = V[i]; let px: number, py: number, pz: number, a = 0;
      if (c) { if (c.burning || c.hidden) continue; px = c.pos[0]; py = c.pos[1]; pz = c.pos[2]; } else { a = d.mode ? laneX(d, time) : 0; px = d.mode && d.axis === 0 ? a : d.x; pz = d.mode && d.axis === 2 ? a : d.z; py = d.y + 1; }
      const dx = px - x, dz = pz - z, q = r + (c ? c.hz : 2.4) * 0.7; if (dx > q || dx < -q || dz > q || dz < -q || dx * dx + dz * dz > q * q || Math.abs(py - y) > 4.5 || (!c && inTunnel(L, d, a))) continue;
      if (rng.next() < chance) this.flame(phys.wake(i, 0, 0, 0, 0, 0, 0), gen);
    }
  }

  // ───────────── glass ─────────────
  /** A glass cell broke at a height: it comes down later, over the neighbouring tiles as well. */
  shower(x: number, y: number, z: number, vx: number, vz: number): void {
    const { x0: X0, z0: Z0, nx: TX, nz: TZ } = this.G, t = Math.sqrt(Math.max(0, y) * 0.143), ix = Math.floor((x + vx * t * 0.4 - X0) / T), iz = Math.floor((z + vz * t * 0.4 - Z0) / T), at = this.sim.step + Math.round(t / SIM_DT);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if (ix + a < 0 || iz + b < 0 || ix + a >= TX || iz + b >= TZ) continue; const k = ix + a + TX * (iz + b);
      if (!this.rain[k]) this.falling.push(k); this.rain[k] += a || b ? 0.16 : 0.45; this.landAt[k] = Math.max(this.landAt[k], at);
    }
  }
  private land(): void {
    if (!this.falling.length) return; const sim = this.sim, step = sim.step, { x0: X0, z0: Z0, nx: TX, nz: TZ } = this.G, now = this.now; now.length = 0;
    for (let i = 0, w = 0, n = this.falling.length; i <= n; i++) { if (i === n) { this.falling.length = w; break; } const k = this.falling[i]; if (this.landAt[k] <= step) { this.landed[k] = step; now.push(k); } else this.falling[w++] = k; }
    if (!now.length) return;
    const { layout: L, phys, time } = sim, V = L.vehicles;
    for (let i = 0; i < V.length; i++) {
      if (this.glass[i]) continue; const c = phys.car[i], d = V[i], a = c || !d.mode ? 0 : laneX(d, time);
      const x = c ? c.pos[0] : d.mode && d.axis === 0 ? a : d.x, z = c ? c.pos[2] : d.mode && d.axis === 2 ? a : d.z, ix = Math.floor((x - X0) / T), iz = Math.floor((z - Z0) / T);
      if (ix < 0 || iz < 0 || ix >= TX || iz >= TZ) continue; const k = ix + TX * iz; if (this.landed[k] !== step || (!c && inTunnel(L, d, a)) || (c && c.hidden)) continue;
      if (sim.rng.next() < this.rain[k]) this.shatter(i, x, (c ? c.pos[1] : d.y + 1), z);
    }
    for (const k of now) this.rain[k] = 0;
  }
  /** Windows out. */
  shatter(v: number, x: number, y: number, z: number): void { if (this.glass[v]) return; this.glass[v] = 1; this.sim.emit({ t: 'shards', id: v, pos: [x, y, z] }); this.sim.phys.scratch(v, x, y, z); }

  // ───────────── shock waves ─────────────
  /** Something supersonic passes over: windows and light vehicles do not like it. */
  sonic(x: number, y: number, z: number, mach: number): void {
    const sim = this.sim, D = sim.destruct, { cx, cy, cz, cs } = sim.st, S = sim.layout.structures, R = 14 + 9 * Math.min(3.3, mach);
    sim.emit({ t: 'sonic', pos: [x, y, z], radius: R, mach });
    if (this.sonicCells < SONIC_BUDGET) {
      const n = D.query(x, y, z, R); let w = 0; for (let q = 0; q < n && w < 24; q++) if (S[cs[D.hits[q]]].mat === 'glass') BOOM[w++] = D.hits[q];
      for (let q = 0; q < w; q++) { const c = BOOM[q]; if (!D.alive[c]) continue; const dx = cx[c] - x, dy = cy[c] - y, dz = cz[c] - z, f = 1 - Math.sqrt(dx * dx + dy * dy + dz * dz) / R; if (D.hurt(c, 0.5 * mach * f, dx * 0.6, 2, dz * 0.6, 1.2, 'rocket')) this.sonicCells++; }
    }
    if (y < R) sim.phys.blast(x, y, z, 0, R, 0.42 * mach, R);
  }

  step(): void {
    this.land(); if (this.sim.over) return; this.burnPools();
    for (let i = 0; i < this.fires.length; i++) { const f = this.fires[i]; if (f.at > this.sim.step) continue; this.fires.splice(i--, 1); if (f.b.hidden || f.b.wet) continue; this.around(f.b.pos[0], f.b.pos[1], f.b.pos[2], f.b.hz + 2.2, f.gen + 1, 0.55 - 0.11 * f.gen); }
  }
}
const FIRE = new Int32Array(10), BOOM = new Int32Array(24);
