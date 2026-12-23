/** Buildings: breakable cells, structural failure, and falling pieces (clusters) that wreck whatever they land on. */
import { GRAVITY, SIM_DT, WATER_Y } from '../config.ts';
import type { CellFate, ClusterState, Quat, StructureDef, Vec3 } from '../types.ts';
import type { RudSim } from './sim.ts';
import { BUCKET, bucket, type StaticCity } from './static.ts';
import type { Terrain } from './terrain.ts';
import { clamp } from './dmath.ts';
import { copy3, copy4, len3, qFromAxis, qMat, qRot, qSpin, segDist2 } from './vec.ts';

/** Who broke it: decides between "your fault" and "domino". */
export type Cause = 'rocket' | 'cluster' | 'self';
/** Specific energy (m2/s2 per tonne) absorbed by crushing a cell of hp 1: higher = towers stop sooner and stay in bigger pieces. */
const CRUSH_E = 620;
const CRUSH_V = 8, MAX_CLUSTERS = 26;
/** Falling masonry is heavier than cars: big things should look like they mean it. */
const G = GRAVITY * 1.4;

interface Hinge { x: number; y: number; z: number; ax: number; az: number; th: number; om: number; limit: number; level: number }

export class Cluster implements ClusterState {
  cells: number[] = [];
  origin: Vec3 = [0, 0, 0]; pos: Vec3 = [0, 0, 0]; prev: Vec3 = [0, 0, 0];
  quat: Quat = [0, 0, 0, 1]; prevQuat: Quat = [0, 0, 0, 1];
  vel: Vec3 = [0, 0, 0]; w: Vec3 = [0, 0, 0];
  done = false; hinge: Hinge | null = null;
  M = 0; I = 1; R = 0; lost = 0; still = 0; age = 0; snapped = false; touched = false; splash = 0; bearing = 0;
  constructor(public id: number, public struct: number) {}
}

export class Destruct {
  readonly st: StaticCity;
  alive: Uint8Array; member: Uint16Array; hp: Float64Array;
  /** Current world position of cells riding a cluster. */
  px: Float64Array; py: Float64Array; pz: Float64Array;
  count: Uint16Array; level: Uint16Array;
  clusters: Cluster[] = []; active = 0;
  /** Cells found by query(). */
  hits = new Int32Array(6000);
  /** Horizontal push received by a structure (direction it will topple) and how badly it is staggered by impacts. */
  pushX: Float64Array; pushZ: Float64Array; stagger: Float64Array;
  collapsedFlag: Uint8Array;
  private bucketAlive: Uint16Array;
  private byRocket: Uint16Array; private byCluster: Uint16Array;
  private queue: number[] = []; private queued: Uint8Array;
  /** Towers that have had enough: they creak for a moment, storeys bursting at the weak level, and then they go. */
  private failing: { s: number; at: number; level: number; dx: number; dz: number }[] = [];
  private mark: Uint8Array; private stack: Int32Array;
  private m = new Float64Array(9); private t: Vec3 = [0, 0, 0];
  private lv: Float64Array; private dead: number[] = [];

  constructor(private sim: RudSim, st: StaticCity, private land: Terrain) {
    this.st = st; const n = st.layout.totalCells, ns = st.layout.structures.length;
    this.alive = st.solid.slice(); this.member = new Uint16Array(n); this.hp = st.hp.slice();
    this.px = new Float64Array(n); this.py = new Float64Array(n); this.pz = new Float64Array(n);
    this.count = Uint16Array.from(st.info, (i) => i.cells); this.level = st.levelInit.slice(); this.bucketAlive = st.bucketInit.slice();
    this.pushX = new Float64Array(ns); this.pushZ = new Float64Array(ns); this.stagger = new Float64Array(ns);
    this.collapsedFlag = new Uint8Array(ns); this.byRocket = new Uint16Array(ns); this.byCluster = new Uint16Array(ns); this.queued = new Uint8Array(ns);
    this.mark = new Uint8Array(n); this.stack = new Int32Array(n); this.lv = new Float64Array(7 * st.layout.structures.reduce((m, s) => Math.max(m, s.ny), 1));
  }

  /** Fills this.hits with alive cells whose centre is within r of the point; returns how many. */
  query(x: number, y: number, z: number, r: number): number {
    const { cx, cy, cz, bucketStart, bucketItems, grid: G, ny, y0 } = this.st, hits = this.hits, r2 = r * r, BX = G.nx, BZ = G.nz;
    const i0 = clamp(Math.floor((x - r - G.x0) / BUCKET), 0, BX - 1), i1 = clamp(Math.floor((x + r - G.x0) / BUCKET), 0, BX - 1);
    const j0 = Math.max(0, Math.floor((y - r - y0) / BUCKET)), j1 = Math.min(ny - 1, Math.floor((y + r - y0) / BUCKET));
    const k0 = clamp(Math.floor((z - r - G.z0) / BUCKET), 0, BZ - 1), k1 = clamp(Math.floor((z + r - G.z0) / BUCKET), 0, BZ - 1);
    let n = 0;
    for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const b = i + BX * (k + BZ * j); if (!this.bucketAlive[b]) continue;
      for (let q = bucketStart[b], e = bucketStart[b + 1]; q < e; q++) {
        const c = bucketItems[q]; if (!this.alive[c]) continue;
        const dx = cx[c] - x, dy = cy[c] - y, dz = cz[c] - z;
        if (dx * dx + dy * dy + dz * dz < r2 && n < hits.length) hits[n++] = c;
      }
    }
    return n;
  }
  /** First alive cell containing the point, inflated by r. */
  cellAt(x: number, y: number, z: number, r: number): number {
    if (y > this.st.top + r) return -1;
    const n = this.query(x, y, z, r + 10.5), { cx, cy, cz, cs, info } = this.st; let best = -1, bd = 1e9;
    for (let i = 0; i < n; i++) {
      const c = this.hits[i], f = info[cs[c]], dx = x - cx[c], dy = Math.abs(y - cy[c]), dz = z - cz[c];
      const lx = Math.abs(dx * f.cos - dz * f.sin), lz = Math.abs(dx * f.sin + dz * f.cos);
      if (lx < f.hx + r && dy < f.hy + r && lz < f.hz + r) { const d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = c; } }
    }
    return best;
  }

  /** Damage an intact cell; returns true if it broke. */
  hurt(c: number, dmg: number, vx: number, vy: number, vz: number, energy: number, cause: Cause): boolean {
    this.hp[c] -= dmg;
    if (this.hp[c] > 0) return false;
    this.break(c, vx, vy, vz, energy, cause); return true;
  }
  break(c: number, vx: number, vy: number, vz: number, energy: number, cause: Cause): void {
    if (!this.alive[c] || this.hp[c] > 1e6) return; // the silo does not break
    const { cx, cy, cz, cs } = this.st, s = cs[c];
    this.remove(c);
    if (cause === 'rocket') this.byRocket[s]++; else if (cause === 'cluster') this.byCluster[s]++;
    this.pushX[s] += vx; this.pushZ[s] += vz;
    this.shatter(c, cx[c], cy[c], cz[c], vx, vy, vz, energy, energy > 1.5 ? 'dust' : 'crush', 0.4, cause === 'rocket');
    this.judge(s);
  }
  /** Bill a cell and turn it into debris at a position. */
  private shatter(c: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, energy: number, fate: CellFate, chunky: number, whole: boolean): void {
    const sim = this.sim, s = this.st.layout.structures[this.st.cs[c]];
    sim.billCell(s, x, y, z, whole);
    if (sim.rng.next() < chunky && sim.phys.chunk(s, c, x, y, z, vx, vy, vz, energy)) fate = 'chunk'; else if (y > 6) sim.hazard.rubble(s, x, y, z, vx, vz);
    sim.emit({ t: 'cell', s: s.id, c, pos: [x, y, z], vel: [vx, vy, vz], energy, fate });
  }
  /** Take a cell out of the standing city (broken or carried away) and tell everyone who stood on it. */
  private remove(c: number): void {
    const st = this.st, s = st.cs[c], f = st.info[s], S = st.layout.structures[s];
    this.alive[c] = 0; this.count[s]--; this.level[f.level0 + Math.floor((c - S.cell0) / (S.nx * S.nz))]--;
    this.bucketAlive[bucket(st, st.cx[c], st.cy[c], st.cz[c])]--;
    if (!this.queued[s]) { this.queued[s] = 1; this.queue.push(s); }
    this.sim.cellGone(S, c);
  }
  /** Collapse accounting. */
  private judge(s: number): void {
    const f = this.st.info[s];
    if (this.collapsedFlag[s] || this.count[s] > f.cells * 0.3) return;
    this.collapsedFlag[s] = 1;
    this.sim.collapsed(this.st.layout.structures[s], f.cells >= 6 && this.byCluster[s] > this.byRocket[s]);
  }

  /** Yank the supports out from under a structure, towards another one. */
  pull(s: number, from: number): void {
    if (this.collapsedFlag[s] || !this.count[s]) return;
    const S = this.st.layout.structures[s], F = this.st.layout.structures[from], dx = F.x - S.x, dz = F.z - S.z, l = Math.sqrt(dx * dx + dz * dz), n = S.nx * S.nz; this.stagger[s] = 1;
    for (let i = 0; i < n; i++) this.break(S.cell0 + i, dx / l * 9, 1, dz / l * 9, 0.8, 'cluster');
  }
  /** Time-sliced structural review of damaged buildings. */
  review(): void {
    let budget = 900;
    while (this.queue.length && budget > 0) {
      const s = this.queue.shift()!; this.queued[s] = 0;
      budget -= 40 + this.st.info[s].cells;
      const S = this.st.layout.structures[s];
      if (S.ny > 1 && this.count[s] > 0) this.reviewOne(S);
    }
  }
  get reviewing(): boolean { return this.queue.length > 0 || this.failing.length > 0; }
  private creak(): void {
    const { cx, cz, layout } = this.st, step = this.sim.step, r = this.sim.rng;
    for (let i = 0; i < this.failing.length; i++) {
      const f = this.failing[i], S = layout.structures[f.s], n = S.nx * S.nz; if (f.at <= step) { this.failing.splice(i--, 1); if (this.count[f.s]) this.topple(S, f.level, f.dx, f.dz); continue; }
      if ((step + f.s) % 4) continue; let best = -1, far = -1e9; // where it is going to give way: on the side it will fall to
      for (let k = 0; k < 4; k++) { const c = S.cell0 + (f.level + r.int(0, 1)) * n + r.int(0, n - 1); if (!this.alive[c]) continue; const d = (cx[c] - S.x) * f.dx + (cz[c] - S.z) * f.dz + r.range(0, 6); if (d > far) { far = d; best = c; } }
      if (best >= 0 && this.level[this.st.info[f.s].level0 + f.level] > Math.max(1, n * 0.12)) this.break(best, f.dx * 13 + r.range(-4, 4), 2, f.dz * 13 + r.range(-4, 4), 1.3, 'self');
    }
  }

  private reviewOne(S: StructureDef): void {
    const { cx, cz, levelInit, info } = this.st, f = info[S.id], n = S.nx * S.nz, c0 = S.cell0, mark = this.mark, creaking = this.failing.find((q) => q.s === S.id);
    // 1. flood from the ground; whatever is not reached is hanging in the air
    let top = 0, reached = 0; const stack = this.stack;
    for (let i = 0; i < n; i++) if (this.alive[c0 + i]) { mark[c0 + i] = 1; stack[top++] = i; }
    while (top) { reached++; top = this.spread(S, stack[--top], top, true); }
    if (reached < this.count[S.id]) for (let i = n; i < S.cells; i++) {
      if (!this.alive[c0 + i] || mark[c0 + i]) continue;
      const part: number[] = []; mark[c0 + i] = 1; stack[0] = i; top = 1;
      while (top) { const j = stack[--top]; part.push(c0 + j); top = this.spread(S, j, top, true); }
      part.sort((a, b) => a - b); this.detach(S, part, null);
    }
    // 2. per level: how many supports are left, and how far off-centre are they from the mass above?
    const lv = this.lv; lv.fill(0);
    for (let i = 0; i < S.cells; i++) {
      const c = c0 + i; mark[c] = 0; if (!this.alive[c]) continue;
      const o = Math.floor(i / n) * 7, x = cx[c], z = cz[c]; lv[o]++; lv[o + 1] += x; lv[o + 2] += z;
    }
    let mass = 0, mx = 0, mz = 0, init = 0;
    for (let l = S.ny - 1; l >= 0; l--) { const o = l * 7; lv[o + 3] = mass; lv[o + 4] = mx; lv[o + 5] = mz; lv[o + 6] = init; mass += lv[o]; mx += lv[o + 1]; mz += lv[o + 2]; init += levelInit[f.level0 + l]; }
    const W = (S.nx * S.sx + S.nz * S.sz) / 2, limit = 3 - 1.3 * Math.min(1, this.stagger[S.id]) + 3 * this.sim.fatigue;
    for (let l = 0; l < S.ny - 1; l++) {
      const o = l * 7, sup = lv[o], above = lv[o + 3]; if (!sup || !above) break;
      const dx = lv[o + 4] / above - lv[o + 1] / sup, dz = lv[o + 5] / above - lv[o + 2] / sup, off = Math.sqrt(dx * dx + dz * dz);
      const stress = (above / lv[o + 6]) * (levelInit[f.level0 + l] / sup) * (1 + 3 * off / W);
      if (stress < limit) continue; if (creaking) { creaking.level = Math.min(creaking.level, l); return; }
      // fall towards the missing side, nudged by whatever hit it
      const push = Math.sqrt(this.pushX[S.id] * this.pushX[S.id] + this.pushZ[S.id] * this.pushZ[S.id]) + 1e-6;
      let fx = dx / W * 6 + this.pushX[S.id] / push * 0.7, fz = dz / W * 6 + this.pushZ[S.id] / push * 0.7;
      const fl = Math.sqrt(fx * fx + fz * fz); if (fl < 0.05) { fx = 0; fz = 1; } else { fx /= fl; fz /= fl; }
      const a = this.sim.rng.range(-0.25, 0.25), qx = fx - fz * a, qz = fz + fx * a, ql = Math.sqrt(qx * qx + qz * qz);
      if (above >= 40 && S.ny - l > 3) this.failing.push({ s: S.id, at: this.sim.step + this.sim.rng.int(16, 30), level: l, dx: qx / ql, dz: qz / ql }); else this.topple(S, l, qx / ql, qz / ql);
      return;
    }
  }
  /** Everything above level l comes off and goes that way: over the edge if it is tall, straight down if not. */
  private topple(S: StructureDef, l: number, dx: number, dz: number): void {
    const n = S.nx * S.nz, part: number[] = []; let held = 0; for (let i = l * n; i < S.cells; i++) if (this.alive[S.cell0 + i]) { if (i < (l + 1) * n) held++; else part.push(S.cell0 + i); }
    if (part.length) this.detach(S, part, held && (S.ny - 1 - l) * S.sy > (S.nx * S.sx + S.nz * S.sz) / 2 * 0.95 ? { dx, dz, level: l } : null);
  }
  /** Push unmarked neighbours of local cell i on the stack. standing: walk alive cells, else members of the mark set (mark==2). */
  private spread(S: StructureDef, i: number, top: number, standing: boolean): number {
    const n = S.nx * S.nz, ix = i % S.nx, iz = Math.floor((i % n) / S.nx), iy = Math.floor(i / n), c = S.cell0 + i, mark = this.mark, stack = this.stack;
    const go = (ok: boolean, d: number) => { if (!ok) return; if (standing ? this.alive[c + d] && !mark[c + d] : mark[c + d] === 2) { mark[c + d] = 1; stack[top++] = i + d; } };
    go(ix > 0, -1); go(ix < S.nx - 1, 1); go(iz > 0, -S.nx); go(iz < S.nz - 1, S.nx); go(iy > 0, -n); go(iy < S.ny - 1, n);
    return top;
  }

  private detach(S: StructureDef, part: number[], hinge: { dx: number; dz: number; level: number } | null): void {
    const { cx, cy, cz, info } = this.st, sim = this.sim, f = info[S.id];
    if (part.length < 3 || (this.active >= MAX_CLUSTERS && part.length < 80)) { for (const c of part) this.break(c, 0, -4, 0, 0.5, 'self'); return; }
    const cl = new Cluster(this.clusters.length + 1, S.id);
    for (const c of part) { this.remove(c); this.member[c] = cl.id; this.px[c] = cx[c]; this.py[c] = cy[c]; this.pz[c] = cz[c]; }
    cl.cells = part; this.clusters.push(cl); this.active++;
    this.weigh(cl); copy3(cl.pos, cl.origin); copy3(cl.prev, cl.pos);
    if (hinge) {
      const { dx, dz, level } = hinge, n = S.nx * S.nz; let ext = 0, sup = 0, sx = 0, sz = 0;
      for (let i = level * n; i < (level + 1) * n; i++) { const c = S.cell0 + i; if (this.alive[c]) { sup++; sx += cx[c]; sz += cz[c]; } }
      sx /= sup; sz /= sup;
      for (let i = level * n; i < (level + 1) * n; i++) { const c = S.cell0 + i; if (this.alive[c]) ext = Math.max(ext, (cx[c] - sx) * dx + (cz[c] - sz) * dz + f.hx * 0.8); }
      const com = (cl.origin[0] - sx) * dx + (cl.origin[2] - sz) * dz, e = Math.min(ext, com - 1.2);
      cl.hinge = { x: sx + dx * e, y: S.y + (level + 1) * S.sy, z: sz + dz * e, ax: dz, az: -dx, th: 0, om: 0.07, limit: sim.rng.range(0.42, 0.8), level };
    } else cl.w = [sim.rng.range(-0.12, 0.12), sim.rng.range(-0.05, 0.05), sim.rng.range(-0.12, 0.12)];
    sim.clusterBorn(cl, S);
    this.judge(S.id);
  }
  /** Recompute mass properties around the current cells, keeping the world transform consistent. */
  private weigh(cl: Cluster): void {
    const { cx, cy, cz, info } = this.st, f = info[cl.struct], N = cl.cells.length, o = cl.origin, t = this.t;
    let x = 0, y = 0, z = 0; for (const c of cl.cells) { x += cx[c]; y += cy[c]; z += cz[c]; }
    x /= N; y /= N; z /= N;
    const dx = x - o[0], dy = y - o[1], dz = z - o[2];
    qRot(cl.quat, dx, dy, dz, t); cl.pos[0] += t[0]; cl.pos[1] += t[1]; cl.pos[2] += t[2];
    cl.vel[0] += cl.w[1] * t[2] - cl.w[2] * t[1]; cl.vel[1] += cl.w[2] * t[0] - cl.w[0] * t[2]; cl.vel[2] += cl.w[0] * t[1] - cl.w[1] * t[0];
    qRot(cl.prevQuat, dx, dy, dz, t); cl.prev[0] += t[0]; cl.prev[1] += t[1]; cl.prev[2] += t[2];
    o[0] = x; o[1] = y; o[2] = z;
    let i = 0, r = 0; for (const c of cl.cells) { const a = cx[c] - x, b = cy[c] - y, d = cz[c] - z, q = a * a + b * b + d * d; i += q; if (q > r) r = q; }
    cl.M = N * f.mass; cl.I = f.mass * (i * 0.55 + N * f.hy * f.hy * 2); cl.R = Math.sqrt(r) + f.hx + f.hy; cl.lost = 0;
  }
  /** Give part of a cluster its own life. */
  private fork(cl: Cluster, part: number[]): void {
    const k = new Cluster(this.clusters.length + 1, cl.struct);
    copy3(k.origin, cl.origin); copy3(k.pos, cl.pos); copy3(k.prev, cl.prev); copy4(k.quat, cl.quat); copy4(k.prevQuat, cl.prevQuat); copy3(k.vel, cl.vel); copy3(k.w, cl.w);
    k.cells = part; k.snapped = cl.snapped; k.touched = cl.touched; for (const c of part) this.member[c] = k.id;
    this.clusters.push(k); this.active++; this.weigh(k);
    this.sim.emit({ t: 'cluster', id: k.id, s: k.struct, cells: part.length, pos: [k.pos[0], k.pos[1], k.pos[2]] });
  }

  step(): void {
    if (this.failing.length) this.creak();
    for (let i = 0, n = this.clusters.length; i < n; i++) if (!this.clusters[i].done) this.stepCluster(this.clusters[i]);
  }
  private stepCluster(cl: Cluster): void {
    const { cx, cy, cz, cs, info, layout } = this.st, sim = this.sim, f = info[cl.struct], S = layout.structures[cl.struct], dt = SIM_DT, h = cl.hinge, m = this.m, land = this.land;
    const { px, py, pz } = this, v = cl.vel, w = cl.w, o = cl.origin, p = cl.pos;
    copy3(cl.prev, p); copy4(cl.prevQuat, cl.quat); cl.age++;
    if (h) {
      const bx = o[0] - h.x, by = o[1] - h.y, bz = o[2] - h.z, t = this.t;
      const lever = (p[0] - h.x) * -h.az + (p[2] - h.z) * h.ax;
      h.om += 2.6 * G * Math.max(1, lever) / (bx * bx + by * by + bz * bz + cl.I / cl.M) * dt; h.th += h.om * dt;
      qFromAxis(h.ax, 0, h.az, h.th, cl.quat); qRot(cl.quat, bx, by, bz, t);
      p[0] = h.x + t[0]; p[1] = h.y + t[1]; p[2] = h.z + t[2];
      w[0] = h.ax * h.om; w[1] = 0; w[2] = h.az * h.om;
      v[0] = w[1] * t[2] - w[2] * t[1]; v[1] = w[2] * t[0] - w[0] * t[2]; v[2] = w[0] * t[1] - w[1] * t[0];
      if (h.th > h.limit) this.unhinge(cl, S);
    } else {
      v[1] -= G * dt; p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
      qSpin(cl.quat, w[0], w[1], w[2], dt);
    }
    qMat(cl.quat, m);
    const e = Math.abs(m[3]) * f.ex + Math.abs(m[4]) * f.hy + Math.abs(m[5]) * f.ez, cells = cl.cells, dead = this.dead; dead.length = 0;
    const ri = (f.ex + f.hy + f.ez) / 3 * 0.8, parity = sim.step & 1;
    let hx = 0, hy = 0, hz = 0, hv = 0, hn = 0, pen = 0, contacts = 0, broke = 0, contactLevel = -1, contactV = 0, bearing = 0, leaning = 0;
    const load = cells.length / (cl.bearing + 1), tall = load > 8 && cells.length > 40; // cells of dead weight per supporting contact
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], ax = cx[c] - o[0], ay = cy[c] - o[1], az = cz[c] - o[2];
      const rx = m[0] * ax + m[1] * ay + m[2] * az, ry = m[3] * ax + m[4] * ay + m[5] * az, rz = m[6] * ax + m[7] * ay + m[8] * az;
      const x = p[0] + rx, y = p[1] + ry, z = p[2] + rz; px[c] = x; py[c] = y; pz[c] = z;
      const sea = y < e && land.wet(x, z), floor = sea ? WATER_Y - 5 : 0, low = y - e - floor;
      if (low < 0) { // ── ground
        const cry = ry - e * 0.8, vx = v[0] + w[1] * rz - w[2] * cry, vy = v[1] + w[2] * rx - w[0] * rz, vz = v[2] + w[0] * cry - w[1] * rx;
        const vn = -vy, k2 = rz * rz + rx * rx, me = 1 / (1 / cl.M + k2 / cl.I); contacts++; bearing++;
        if (sea && !cl.splash) { cl.splash = 1; sim.emit({ t: 'splash', pos: [x, WATER_Y, z], strength: Math.min(3, cl.cells.length / 40) }); }
        sim.phys.tiles.crushAt(x, z, sim.step);
        let J = 0;
        if (vn > CRUSH_V) {
          J = Math.min(me * vn, f.mass * CRUSH_E * S.hp / vn);
          dead.push(k); hx += x; hy += y; hz += z; hv += vn; hn++;
          this.kill(cl, c, x, Math.max(y, floor + 1), z, vx * 0.45 + rx * 0.25, 3 + vn * 0.16 * sim.rng.next(), vz * 0.45 + rz * 0.25, 1 + vn * 0.03);
        } else if (tall && cl.age > 12 && (this.hp[c] -= 0.02 * (0.5 + sim.rng.next())) <= 0) { // the bottom floor is carrying all the others: pancake
          dead.push(k); hx += x; hy += y; hz += z; hv += 9; hn++; this.kill(cl, c, x, Math.max(y, floor + 1), z, rx * 0.3, 4, rz * 0.3, 1.4);
        } else { if (vn > 0) J = me * vn * 0.5; if (-low > pen) pen = -low; }
        if (J > 0) {
          this.kick(cl, rx, cry, rz, 0, 1, 0, J);
          const vt = Math.sqrt(vx * vx + vz * vz); if (vt > 0.2) this.kick(cl, rx, cry, rz, -vx / vt, 0, -vz / vt, Math.min(0.5 * J + f.mass * G * 0.6 * dt, me * vt * 0.5));
        }
        continue;
      }
      if ((k & 1) !== parity || y > this.st.top + 8) continue;
      // ── standing buildings (including our own stump)
      const j = this.touch(x, y, z, ri, h ? cl.struct : -1); if (j < 0) continue;
      const vx = v[0] + w[1] * rz - w[2] * ry, vy = v[1] + w[2] * rx - w[0] * rz, vz = v[2] + w[0] * ry - w[1] * rx, sp = len3(vx, vy, vz);
      contacts++; bearing += 2; leaning++; const ts = cs[j], g = info[ts], own = ts === cl.struct;
      if (load > 1.2 && cl.age > 12) { // nothing holds up half a skyscraper for long
        const press = (0.012 + Math.min(30, load) * 0.0045) * (0.6 + 0.8 * sim.rng.next()); this.pushX[ts] += v[0] * 0.05; this.pushZ[ts] += v[2] * 0.05;
        if (!own) this.stagger[ts] += press * 0.12;
        if (this.hurt(j, press, v[0] * 0.5, -3, v[2] * 0.5, 1, own ? 'self' : 'cluster')) { broke++; hx += x; hy += y; hz += z; hv += 6; hn++; }
        this.hp[c] -= press * 0.6; if (this.hp[c] <= 0) { dead.push(k); hx += x; hy += y; hz += z; hv += 6; hn++; this.kill(cl, c, x, y, z, v[0] * 0.5, 2, v[2] * 0.5, 1); continue; }
        if (!this.alive[j]) continue;
      }
      if (sp < 0.3) continue;
      const nx = -vx / sp, ny = -vy / sp, nz = -vz / sp;
      const kx = ry * nz - rz * ny, ky = rz * nx - rx * nz, kz = rx * ny - ry * nx, me = 1 / (1 / cl.M + (kx * kx + ky * ky + kz * kz) / cl.I);
      let J = me * sp * 0.25;
      if (sp > 5) {
        const dmg = sp * sp * 0.0016 * (f.mass / 100) * (0.7 + 0.6 * sim.rng.next()), gone = this.hp[j] - dmg <= 0;
        if (!own) { this.pushX[ts] += vx * 0.4; this.pushZ[ts] += vz * 0.4; this.stagger[ts] += me * sp / (this.count[ts] * g.mass * 24); if (!this.queued[ts]) { this.queued[ts] = 1; this.queue.push(ts); } }
        J = Math.min(me * sp * 0.5, g.mass * CRUSH_E * layout.structures[ts].hp * (gone ? 0.8 : 1.3) / sp);
        this.hurt(j, dmg, vx * 0.6, vy * 0.4, vz * 0.6, 1 + sp * 0.03, own ? 'self' : 'cluster');
        this.hp[c] -= dmg * 0.55;
        if (this.hp[c] <= 0) { dead.push(k); this.kill(cl, c, x, y, z, vx * 0.5, vy * 0.4 + 4, vz * 0.5, 1 + sp * 0.03); }
        if (gone) broke++;
        hx += x; hy += y; hz += z; hv += sp; hn++;
        if (sp > contactV) { contactV = sp; contactLevel = Math.floor((c - S.cell0) / (S.nx * S.nz)); }
      }
      this.kick(cl, rx, ry, rz, nx, ny, nz, J);
    }
    cl.bearing = bearing;
    if (pen > 0.4 && !h) p[1] += Math.min(0.25, (pen - 0.4) * 0.12);
    if (contacts) { cl.touched = true; if (!h) { const d = tall ? 0.999 : contacts > 3 ? 0.985 : 0.995; w[0] *= d; w[1] *= d; w[2] *= d; } }
    if (cl.hinge && contacts && cl.age > 30 && (hv > 40 || cl.age > 130)) this.unhinge(cl, S);
    if (hn) {
      const inv = 1 / hn; sim.clusterHit(cl, hx * inv, hy * inv, hz * inv, hv * inv, dead.length + broke);
    }
    if (dead.length) {
      let w0 = 0, d0 = 0; for (let k = 0; k < cells.length; k++) { if (d0 < dead.length && dead[d0] === k) { d0++; continue; } cells[w0++] = cells[k]; }
      cells.length = w0; cl.lost += dead.length;
    }
    if (cells.length < 3) { this.finish(cl, true); return; }
    if (contactLevel >= 0 && !cl.snapped && this.snap(cl, S, contactLevel)) return;
    if (cl.lost > Math.max(3, cells.length * 0.07)) this.regroup(cl, S);
    const quiet = !cl.hinge && (contacts > 0 || cl.touched) && (cells.length < 40 || (!leaning && !tall)) && len3(v[0], v[1], v[2]) < 1.6 && len3(w[0], w[1], w[2]) < 0.09;
    cl.still = quiet ? cl.still + 1 : 0;
    if (cl.still > 10 || cl.age > 900 || p[1] < -60) this.finish(cl, p[1] < WATER_Y - 4);
  }
  private kick(cl: Cluster, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, J: number): void {
    const a = J / cl.M, b = J / cl.I, v = cl.vel, w = cl.w;
    if (cl.hinge) { cl.hinge.om = Math.max(0.02, cl.hinge.om + ((ry * nz - rz * ny) * cl.hinge.ax + (rx * ny - ry * nx) * cl.hinge.az) * b); return; }
    v[0] += nx * a; v[1] += ny * a; v[2] += nz * a;
    w[0] += (ry * nz - rz * ny) * b; w[1] += (rz * nx - rx * nz) * b; w[2] += (rx * ny - ry * nx) * b;
  }
  /** Alive cell overlapping a falling cell of radius r. skip = structure to ignore. */
  private touch(x: number, y: number, z: number, r: number, skip: number): number {
    const { cx, cy, cz, cs, bucketStart, bucketItems, info, grid: G, ny, y0 } = this.st, q = r + 6, BX = G.nx, BZ = G.nz;
    const i0 = clamp(Math.floor((x - q - G.x0) / BUCKET), 0, BX - 1), i1 = clamp(Math.floor((x + q - G.x0) / BUCKET), 0, BX - 1);
    const j0 = Math.max(0, Math.floor((y - q - y0) / BUCKET)), j1 = Math.min(ny - 1, Math.floor((y + q - y0) / BUCKET));
    const k0 = clamp(Math.floor((z - q - G.z0) / BUCKET), 0, BZ - 1), k1 = clamp(Math.floor((z + q - G.z0) / BUCKET), 0, BZ - 1);
    for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const b = i + BX * (k + BZ * j); if (!this.bucketAlive[b]) continue;
      for (let a = bucketStart[b], e = bucketStart[b + 1]; a < e; a++) {
        const c = bucketItems[a]; if (!this.alive[c]) continue; const s = cs[c]; if (s === skip) continue; const g = info[s];
        if (Math.abs(cx[c] - x) < g.ex * 0.85 + r && Math.abs(cy[c] - y) < g.hy * 0.8 + r && Math.abs(cz[c] - z) < g.ez * 0.85 + r) return c;
      }
    }
    return -1;
  }
  private kill(cl: Cluster, c: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, energy: number): void {
    this.member[c] = 0; this.shatter(c, x, y, z, vx, vy, vz, energy, 'crush', 0.22, false);
  }
  private unhinge(cl: Cluster, S: StructureDef): void {
    const h = cl.hinge!; cl.hinge = null; const n = S.nx * S.nz; // the last supports give way
    for (let i = h.level * n; i < (h.level + 1) * n; i++) if (this.alive[S.cell0 + i]) this.break(S.cell0 + i, -h.az * 9, 2, h.ax * 9, 1, 'self');
  }
  /** Long pieces break their back on the first hard hit. */
  private snap(cl: Cluster, S: StructureDef, at: number): boolean {
    const n = S.nx * S.nz, lo = Math.floor((cl.cells[0] - S.cell0) / n), hi = Math.floor((cl.cells[cl.cells.length - 1] - S.cell0) / n);
    if (hi - lo < 7) { cl.snapped = true; return false; }
    const cut = Math.min(hi - 3, Math.max(lo + 3, at - 2)), a: number[] = [], b: number[] = [];
    for (const c of cl.cells) (Math.floor((c - S.cell0) / n) < cut ? a : b).push(c);
    if (a.length < 6 || b.length < 6 || this.active >= MAX_CLUSTERS) { cl.snapped = true; return false; }
    if (cl.hinge) this.unhinge(cl, S);
    cl.snapped = hi - lo < 14; this.fork(cl, b); cl.cells = a; this.weigh(cl);
    const k = this.clusters[this.clusters.length - 1], s = this.sim.rng.range(0.7, 0.95); k.w[0] *= s; k.w[2] *= s; cl.w[0] *= 1.12; cl.w[2] *= 1.12;
    return true;
  }
  /** Cells were lost: split into connected parts and rebalance. */
  private regroup(cl: Cluster, S: StructureDef): void {
    const mark = this.mark, stack = this.stack, parts: number[][] = [];
    for (const c of cl.cells) mark[c] = 2;
    for (const c of cl.cells) {
      if (mark[c] !== 2) continue;
      const part: number[] = []; mark[c] = 1; stack[0] = c - S.cell0; let top = 1;
      while (top) { const j = stack[--top]; part.push(S.cell0 + j); top = this.spread(S, j, top, false); }
      parts.push(part);
    }
    for (const c of cl.cells) mark[c] = 0;
    let big = 0; for (let i = 1; i < parts.length; i++) if (parts[i].length > parts[big].length) big = i;
    for (let i = 0; i < parts.length; i++) {
      if (i === big) continue; const part = parts[i].sort((a, b) => a - b);
      if (part.length >= 6 && this.active < MAX_CLUSTERS) this.fork(cl, part);
      else for (const c of part) this.kill(cl, c, this.px[c], this.py[c], this.pz[c], cl.vel[0], cl.vel[1], cl.vel[2], 1);
    }
    cl.cells = parts[big].sort((a, b) => a - b); this.weigh(cl);
  }
  /** Bill what is left and freeze (or dissolve) the piece. */
  finish(cl: Cluster, dissolve: boolean): void {
    if (cl.done) return;
    const S = this.st.layout.structures[cl.struct];
    if (dissolve) { for (const c of cl.cells) this.kill(cl, c, this.px[c], this.py[c], this.pz[c], cl.vel[0], cl.vel[1], cl.vel[2], 0.6); cl.cells.length = 0; }
    else for (const c of cl.cells) { this.sim.billCell(S, this.px[c], this.py[c], this.pz[c], false); if (this.py[c] < 9) this.sim.phys.tiles.block(this.px[c], this.pz[c]); }
    cl.done = true; this.active--; copy3(cl.prev, cl.pos); copy4(cl.prevQuat, cl.quat); cl.vel[0] = cl.vel[1] = cl.vel[2] = 0;
    this.sim.emit({ t: 'clusterEnd', id: cl.id, pos: [cl.pos[0], cl.pos[1], cl.pos[2]] });
  }
  /** Blast shell r0..r1 against falling or fallen pieces. */
  blastClusters(x: number, y: number, z: number, r0: number, r1: number, power: number, R: number): void {
    for (let i = 0, n = this.clusters.length; i < n; i++) {
      const cl = this.clusters[i]; if (!cl.cells.length) continue;
      const dx = cl.pos[0] - x, dy = cl.pos[1] - y, dz = cl.pos[2] - z, reach = r1 + cl.R;
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      let w0 = 0; const cells = cl.cells, was = cells.length;
      for (let k = 0; k < was; k++) {
        const c = cells[k], a = this.px[c] - x, b = this.py[c] - y, d = this.pz[c] - z, q = Math.max(0, Math.sqrt(a * a + b * b + d * d) - 3), q1 = q + 0.01;
        if (q >= r0 && q < r1) {
          const g = 1 - q / R, dmg = power * g * g * 1.25;
          if (!cl.done) { const J = cl.M * 0.02 * dmg / q1; cl.vel[0] += a * J / cl.M * 3; cl.vel[1] += b * J / cl.M * 3; cl.vel[2] += d * J / cl.M * 3; }
          if ((this.hp[c] -= dmg) <= 0) { const sp = 10 + 22 * g; this.member[c] = 0; if (cl.done) this.debris(c, a / q1 * sp, b / q1 * sp + 6, d / q1 * sp, 2); else this.kill(cl, c, this.px[c], this.py[c], this.pz[c], a / q1 * sp, b / q1 * sp + 6, d / q1 * sp, 2); continue; }
        }
        cells[w0++] = c;
      }
      cells.length = w0; cl.lost += was - w0;
      if (cl.done || was === w0) continue;
      if (w0 < 3) this.finish(cl, true);
    }
  }
  /** A cell of an already billed, resting piece blown apart: visual only. */
  private debris(c: number, vx: number, vy: number, vz: number, energy: number): void {
    const s = this.st.layout.structures[this.st.cs[c]], x = this.px[c], y = this.py[c], z = this.pz[c];
    const fate: CellFate = this.sim.rng.next() < 0.3 && this.sim.phys.chunk(s, c, x, y, z, vx, vy, vz, energy) ? 'chunk' : 'dust';
    this.sim.emit({ t: 'cell', s: s.id, c, pos: [x, y, z], vel: [vx, vy, vz], energy, fate });
  }
  /** Falling masonry near a segment (used by the wreck so it cannot fly through a tower that is still falling). */
  clusterCellNear(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): { cl: Cluster; k: number } | null {
    for (const cl of this.clusters) {
      if (!cl.cells.length || segDist2(cl.pos[0], cl.pos[1], cl.pos[2], ax, ay, az, bx, by, bz) > (cl.R + r) * (cl.R + r)) continue;
      for (let k = 0; k < cl.cells.length; k++) { const c = cl.cells[k]; if (segDist2(this.px[c], this.py[c], this.pz[c], ax, ay, az, bx, by, bz) < r * r) return { cl, k }; }
    }
    return null;
  }
  /** Knock one cell out of a cluster. */
  chip(cl: Cluster, k: number, vx: number, vy: number, vz: number): void {
    const c = cl.cells[k]; cl.cells.splice(k, 1); this.member[c] = 0; cl.lost++;
    if (cl.done) this.debris(c, vx, vy, vz, 2); else this.kill(cl, c, this.px[c], this.py[c], this.pz[c], vx, vy, vz, 2);
  }
}
