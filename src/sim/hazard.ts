/** What materials do to each other: glass rains on windscreens, masonry on roofs, burning fuel on both; fuel runs along gutters, pools and wrecks set their neighbours alight, shock waves break windows. */
import { SIM_DT } from '../config.ts';
import type { FuelPool, StructureDef } from '../types.ts';
import { inTunnel, laneX } from './city.ts';
import { dcos, dsin } from './dmath.ts';
import type { Body } from './physics.ts';
import type { RudSim } from './sim.ts';
import { gridOver, type Grid } from './static.ts';

/** Edge of the tiles glass and rubble fall on. */
const T = 8;
const MAX_POOLS = 28, POOL_BURN = 4.5, SONIC_BUDGET = 110;
/** Metres from the middle of a street to the gutter, and how far fuel gets along it at a time. */
const GUTTER = 8.4, STRIDE = 5;

/** Things on their way down, added up by tile. */
class Rain {
  private much: Float64Array; private due: Int32Array; private falling: number[] = []; private now: number[] = [];
  constructor(readonly G: Grid) { this.much = new Float64Array(G.n); this.due = new Int32Array(G.n); }
  tile(x: number, z: number): number { const G = this.G, i = Math.floor((x - G.x0) / T), k = Math.floor((z - G.z0) / T); return i < 0 || k < 0 || i >= G.nx || k >= G.nz ? -1 : i + G.nx * k; }
  add(x: number, z: number, much: number, at: number): void { const k = this.tile(x, z); if (k < 0) return; if (!this.much[k]) { this.falling.push(k); this.due[k] = at; } else if (at < this.due[k]) this.due[k] = at; this.much[k] += much; }
  /** Which tiles is it landing on now? */
  land(step: number): readonly number[] { const now = this.now, f = this.falling; now.length = 0; let w = 0; for (const k of f) if (this.due[k] <= step) now.push(k); else f[w++] = k; f.length = w; for (const k of now) this.due[k] = -1; return now; }
  /** How much of it landed here a moment ago. */
  at(k: number): number { return this.due[k] < 0 ? this.much[k] : 0; }
  done(): void { for (const k of this.now) this.much[k] = this.due[k] = 0; }
}

export class Hazard {
  readonly pools: FuelPool[] = [];
  /** Per vehicle: windows gone. */
  readonly glass: Uint8Array;
  private lightAt: number[] = [];
  private panes: Rain; private stones: Rain; private blobs: { at: number; x: number; z: number; r: number }[] = []; private runs: { at: number; x: number; z: number; dx: number; dz: number; left: number }[] = [];
  private fires: { b: Body; at: number; gen: number }[] = []; private sonicCells = 0;
  constructor(private sim: RudSim) { this.glass = new Uint8Array(sim.layout.vehicles.length); const G = gridOver(sim.layout, T, 0); this.panes = new Rain(G); this.stones = new Rain(G); }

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
  /** What was left in the tank goes on without the ship: burning, downwards, over whatever is parked there. */
  shed(x: number, y: number, z: number, vx: number, vz: number, fuel: number): void {
    const { rng, destruct, land, step } = this.sim, n = 2 + Math.round(5 * fuel), h = Math.sqrt(vx * vx + vz * vz) + 1e-6, far = 14 + Math.min(80, y) * 0.45;
    for (let k = 0, tries = 0; k < n && tries < 30; tries++) {
      const a = rng.range(-2, 2), d = far * rng.range(0.35, 1.25), c = dcos(a), s = dsin(a), px = x + (vx * c - vz * s) / h * d, pz = z + (vz * c + vx * s) / h * d;
      if (land.wet(px, pz) || destruct.cellAt(px, 2, pz, 1) >= 0) continue; this.blobs.push({ at: step + 8 + Math.round(Math.min(y, 70) / rng.range(60, 120) / SIM_DT), x: px, z: pz, r: rng.range(4.5, 8) }); k++;
    }
  }
  /** Fuel finds the gutter and runs along it, the way the rain does: downhill, and that is towards the water. */
  trail(x: number, z: number, n: number): void {
    const { layout: { grid: G }, land, step } = this.sim, line = (p: number, o: number) => o + Math.round((p - o) / G.pitch) * G.pitch, lx = line(x, G.x0), lz = line(z, G.z0), ax = Math.abs(x - lx), az = Math.abs(z - lz); if (!land.streets(x, z) || Math.min(ax, az) > 14) return;
    const down = (ux: number, uz: number) => (land.shore(x + ux * 40, z + uz * 40) - land.shore(x - ux * 40, z - uz * 40) < 0 ? STRIDE : -STRIDE);
    if (ax < az) this.runs.push({ at: step + 8, x: lx + (x < lx ? -GUTTER : GUTTER), z, dx: 0, dz: down(0, 1), left: n }); else this.runs.push({ at: step + 8, x, z: lz + (z < lz ? -GUTTER : GUTTER), dx: down(1, 0), dz: 0, left: n });
  }
  private flow(): void {
    const step = this.sim.step;
    for (let i = 0; i < this.blobs.length; i++) { const b = this.blobs[i]; if (b.at > step) continue; this.blobs.splice(i--, 1); this.spill(b.x, 0, b.z, b.r, 0.02); }
    for (let i = 0; i < this.runs.length; i++) { const r = this.runs[i]; if (r.at > step) continue; r.at = step + 14; this.spill(r.x, 0, r.z, 3.4, 5); r.x += r.dx; r.z += r.dz; if (--r.left <= 0) this.runs.splice(i--, 1); }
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

  // ───────────── what comes down ─────────────
  /** A glass cell broke at a height: it comes down later, over the neighbouring tiles as well. */
  shower(x: number, y: number, z: number, vx: number, vz: number): void {
    const t = Math.sqrt(Math.max(0, y) * 0.143), at = this.sim.step + Math.round(t / SIM_DT), px = x + vx * t * 0.4, pz = z + vz * t * 0.4;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) this.panes.add(px + a * T, pz + b * T, a || b ? 0.16 : 0.45, at);
  }
  /** So did a piece of wall or floor, and nobody kept track of it: half of it is blown down into the street, the rest falls. */
  rubble(S: StructureDef, x: number, y: number, z: number, vx: number, vz: number): void {
    const r = this.sim.rng, all = Math.sqrt(y * 0.143), k = S.mat === 'glass' ? 0.3 : 0.45, wide = this.sim.st.info[S.id].R;
    for (let n = 0; n < 2; n++) {
      const t = n ? all * r.range(0.6, 1) : Math.min(all, 0.1 + Math.min(y, 75) / r.range(55, 130)); let dx = x + vx * t * 0.7 + r.range(-7, 7) - S.x, dz = z + vz * t * 0.7 + r.range(-7, 7) - S.z; const d = Math.sqrt(dx * dx + dz * dz) + 1e-6;
      if (d < wide) { const out = (wide * 0.74 + r.range(0, 18)) / d; dx *= out; dz *= out; } this.stones.add(S.x + dx, S.z + dz, k, this.sim.step + Math.round(t / SIM_DT)); // not back into the house it came from
    }
  }
  private land(): void {
    const sim = this.sim, step = sim.step, { panes, stones } = this, g = panes.land(step).length, s = stones.land(step); if (!g && !s.length) return;
    const { layout: L, phys, time, rng } = sim, V = L.vehicles;
    for (let i = 0; i < V.length; i++) {
      const c = phys.car[i], d = V[i], a = c || !d.mode ? 0 : laneX(d, time), x = c ? c.pos[0] : d.mode && d.axis === 0 ? a : d.x, z = c ? c.pos[2] : d.mode && d.axis === 2 ? a : d.z, k = panes.tile(x, z); if (k < 0) continue;
      const glass = this.glass[i] ? 0 : panes.at(k), rock = stones.at(k); if ((!glass && !rock) || (!c && inTunnel(L, d, a)) || (c && c.hidden)) continue;
      if (glass && rng.next() < glass) this.shatter(i, x, c ? c.pos[1] : d.y + 1, z); if (rock && rng.next() < rock) phys.pelt(phys.wake(i, 0, 0, 0, 0, 0, 0), Math.min(1.6, rock));
    }
    for (const k of s) if (stones.at(k) > 0.7) phys.tiles.block(stones.G.x0 + (k % stones.G.nx + rng.next()) * T, stones.G.z0 + (Math.floor(k / stones.G.nx) + rng.next()) * T);
    panes.done(); stones.done();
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
    this.land(); if (this.sim.over) return; this.flow(); this.burnPools();
    for (let i = 0; i < this.fires.length; i++) { const f = this.fires[i]; if (f.at > this.sim.step) continue; this.fires.splice(i--, 1); if (f.b.hidden || f.b.wet) continue; this.around(f.b.pos[0], f.b.pos[1], f.b.pos[2], f.b.hz + 2.2, f.gen + 1, 0.55 - 0.11 * f.gen); }
  }
}
const FIRE = new Int32Array(10), BOOM = new Int32Array(24);
