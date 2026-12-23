/** Where can a camera be? Questions about solid things, asked against the CURRENT state of the place: a hole in a tower is a hole for the lens too. */
import * as THREE from 'three';
import type { LunarLayout, PlaceLayout, SimView, StructureDef, Vec3 } from '../../types.ts';
import { cellCenter } from '../../sim/city.ts';
import { lunarHeight } from '../../sim/moon.ts';
import { coverAt, heightAt, shoreAt } from '../../sim/places/land.ts';
import { overRubble, rubbleTop } from '../rubble.ts';
import { clamp, lerp } from './math.ts';
import { Squares } from './squares.ts';

/** `roof` = height of whatever stands within m metres of a point (-Infinity: nothing), `ray` = share of a segment that is clear, `ground` = height of the ground or the water. */
export interface Probe {
  roof(sim: SimView, x: number, y: number, z: number, m: number): number;
  ray(sim: SimView, ax: number, ay: number, az: number, bx: number, by: number, bz: number, skip?: number): number;
  ground(x: number, z: number): number;
}

/** Up on the globe there is nothing to bump into. */
export const OPEN: Probe = { roof: () => -Infinity, ray: () => 1, ground: () => -Infinity };

/** Share of a picture (seen from p towards `to`) that is a wall nearer than d metres: fifteen feelers through the frame. `steep`: a roof seen from above does not count, that is where the hole is. `most`: more than that is too much anyway, nobody needs to know how much more. */
export function walled(sim: SimView, probe: Probe, p: THREE.Vector3, to: THREE.Vector3, fov: number, aspect: number, d: number, steep = false, most = 1): number {
  let fx = to.x - p.x, fy = to.y - p.y, fz = to.z - p.z; const l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l; const h = Math.hypot(fx, fz) || 1e-3, rx = -fz / h, rz = fx / h, ux = -rz * fy, uy = h, uz = rx * fy, t = Math.tan((fov * Math.PI) / 360); let n = 0;
  for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) { const a = i * 0.4 * t * aspect, b = j * 0.62 * t, x = fx + rx * a + ux * b, y = fy + uy * b, z = fz + rz * a + uz * b, k = d / Math.hypot(x, y, z); const u = probe.ray(sim, p.x, p.y, p.z, p.x + x * k, p.y + y * k, p.z + z * k); if (u < 1 && (!steep || probe.roof(sim, p.x + x * (k * u + 0.5), p.y + y * (k * u + 0.5) + 2.5, p.z + z * (k * u + 0.5), 0.1) > -Infinity) && ++n > most * 15) return n / 15; }
  return n / 15;
}

/** The Moon: craters, rocks and exhibits. */
/** x, z, radius, height of the top: the towers of the far side that are only there to be looked at. The simulation does not know them, whoever carries a camera must (src/render/moon/aliens.ts writes them). */
export const TOWERS: number[] = [];

export class LunarProbe implements Probe {
  constructor(private L: LunarLayout) {}
  ground(x: number, z: number): number { return lunarHeight(this.L, x, z); }
  roof(sim: SimView, x: number, y: number, z: number, m: number): number {
    const L = this.L, g = lunarHeight(L, x, z); let top = y < g + m ? g : -Infinity;
    for (const t of L.targets) if (!sim.lunarHit[t.id] && y < t.y + t.h + m && Math.hypot(x - t.x, z - t.z) < t.r + m) top = Math.max(top, t.y + t.h);
    for (const k of L.rocks) { const h = k.h * (k.type === 'spire' ? 1 : 0.8); if (y < g + h + m && Math.hypot(x - k.x, z - k.z) < k.r + m) top = Math.max(top, g + h); }
    if (Math.abs(x) > 230 || z < -L.length + 200) for (let i = 0; i < TOWERS.length; i += 4) if (y < TOWERS[i + 3] + m) { const dx = x - TOWERS[i], dz = z - TOWERS[i + 1], q = TOWERS[i + 2] + m; if (dx * dx + dz * dz < q * q) top = Math.max(top, TOWERS[i + 3]); }
    return top;
  }
  ray(sim: SimView, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    const n = Math.ceil(clamp(Math.hypot(bx - ax, by - ay, bz - az) / 10, 4, 40)); for (let i = 1; i < n; i++) { const t = i / n; if (this.roof(sim, lerp(ax, bx, t), lerp(ay, by, t), lerp(az, bz, t), 0) > -Infinity) return t; }
    return 1;
  }
}

/** Metres that the edge of a roof, its machines and its water tank stand above the top storey: the simulation does not know them, who looks across a roof does. */
const EAVES = 1.3;
/** Mean height of the scenery houses beyond the block map; nothing collides with them, but a lens inside one sees a wall from behind. */
const SPRAWL = 13;

type Falling = SimView['clusters'][number];
/** lo, hi and r (half the diagonal) in the frame the town was built in; far = furthest corner as seen from the middle of the piece, which was at x, y, z when that was worked out. */
interface Bounds { lo: Vec3; hi: Vec3; r: number; far: number; x: number; y: number; z: number }

export class PlaceProbe implements Probe {
  private c: Float64Array; private s: Float64Array;
  /** x, z, radius, bottom, top of every structure: a query touches hundreds of buildings and rules nearly all of them out with these. */
  private hull: Float64Array;
  /** Three hundred buildings to look through for every one of a thousand questions a picture is what made the camera the dearest part of a crash after the crash itself: only those along the way are asked. */
  private map: Squares;
  /** Local bounds of falling building pieces, by cluster id. */
  private falling = new Map<number, Bounds>(); private cell: Vec3 = [0, 0, 0];
  private x0: number; private x1: number; private z0: number; private z1: number;
  constructor(readonly layout: PlaceLayout) {
    const L = layout.structures, G = layout.grid; this.c = new Float64Array(L.length); this.s = new Float64Array(L.length);
    this.hull = new Float64Array(L.length * 5); L.forEach((d, i) => { this.hull.set([d.x, d.z, Math.hypot(d.nx * d.sx, d.nz * d.sz) / 2, d.y, d.y + d.ny * d.sy], i * 5); this.c[i] = Math.cos(d.yaw); this.s[i] = Math.sin(d.yaw); });
    this.x0 = G.x0 - 12; this.x1 = G.x0 + G.cols * G.pitch + 12; this.z0 = G.z0 - 12; this.z1 = G.z0 + G.rows * G.pitch + 12;
    this.map = new Squares(L.length, (i, b) => { const H = this.hull, k = i * 5, r = H[k + 2]; b[0] = H[k] - r; b[1] = H[k + 1] - r; b[2] = H[k] + r; b[3] = H[k + 1] + r; });
  }
  private inside(x: number, z: number): boolean { return x > this.x0 && x < this.x1 && z > this.z0 && z < this.z1; }
  ground(x: number, z: number): number { return this.inside(x, z) ? rubbleTop(x, z) : shoreAt(this.layout.land, x, z) < -4 ? -3 : heightAt(this.layout.land, x, z); }
  /** Height of the houses that only exist for the eye: outside the block map, wherever the map says town, but not on the streets, which run on along the same lines. */
  sprawl(x: number, z: number): number {
    if (this.inside(x, z)) return 0; const L = this.layout, G = L.grid, u = Math.abs((x - G.x0) / G.pitch - Math.round((x - G.x0) / G.pitch)) * G.pitch, v = Math.abs((z - G.z0) / G.pitch - Math.round((z - G.z0) / G.pitch)) * G.pitch;
    return u < 9 || v < 9 || coverAt(L.land, x, z) !== 1 || shoreAt(L.land, x, z) < 14 ? 0 : heightAt(L.land, x, z) + SPRAWL;
  }
  /** Bounds of a falling piece in its own frame. */
  bounds(c: Falling): Bounds {
    let B = this.falling.get(c.id); if (B) return B; const d = this.layout.structures[c.struct], h = Math.max(d.sx, d.sz) / 2, p = this.cell; B = { lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], r: 0, far: 0, x: NaN, y: 0, z: 0 };
    for (const g of c.cells) { cellCenter(d, g - d.cell0, p); for (let k = 0; k < 3; k++) { if (p[k] < B.lo[k]) B.lo[k] = p[k]; if (p[k] > B.hi[k]) B.hi[k] = p[k]; } } for (let k = 0; k < 3; k++) { B.lo[k] -= h; B.hi[k] += h; } B.r = Math.sqrt((B.hi[0] - B.lo[0]) ** 2 + (B.hi[1] - B.lo[1]) ** 2 + (B.hi[2] - B.lo[2]) ** 2) / 2; this.falling.set(c.id, B); return B;
  }
  /** Metres from the middle of a falling piece to the furthest corner of its bounds. The middle moves within the piece whenever something breaks off. */
  private reach(c: Falling): number {
    const B = this.bounds(c), o = c.origin; if (B.x === o[0] && B.y === o[1] && B.z === o[2]) return B.far; B.x = o[0]; B.y = o[1]; B.z = o[2]; return (B.far = Math.hypot(Math.max(o[0] - B.lo[0], B.hi[0] - o[0]), Math.max(o[1] - B.lo[1], B.hi[1] - o[1]), Math.max(o[2] - B.lo[2], B.hi[2] - o[2])) + 0.01);
  }
  /** A toppling tower is a wall too, but only where it still has cells: segment (a, b) in the frame of the cluster, first against its bounds, then cell by cell. Returns the share of the segment that is clear. */
  private hitsFalling(sim: SimView, c: Falling, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    const P = c.pos, ex = ax - P[0], ey = ay - P[1], ez = az - P[2], wx = bx - ax, wy = by - ay, wz = bz - az, far = this.reach(c); // passes it at a distance: nothing to work out
    { const l2 = wx * wx + wy * wy + wz * wz, u = l2 > 0 ? clamp(-(ex * wx + ey * wy + ez * wz) / l2, 0, 1) : 0, x = ex + wx * u, y = ey + wy * u, z = ez + wz * u; if (x * x + y * y + z * z > far * far) return 1; }
    const B = this.bounds(c), Q = c.quat, qx = -Q[0], qy = -Q[1], qz = -Q[2], qw = Q[3], fx = bx - P[0], fy = by - P[1], fz = bz - P[2], o = c.origin;
    let tx = 2 * (qy * ez - qz * ey), ty = 2 * (qz * ex - qx * ez), tz = 2 * (qx * ey - qy * ex); const Ax = ex + qw * tx + qy * tz - qz * ty, Ay = ey + qw * ty + qz * tx - qx * tz, Az = ez + qw * tz + qx * ty - qy * tx;
    tx = 2 * (qy * fz - qz * fy); ty = 2 * (qz * fx - qx * fz); tz = 2 * (qx * fy - qy * fx); const Bx = fx + qw * tx + qy * tz - qz * ty, By = fy + qw * ty + qz * tx - qx * tz, Bz = fz + qw * tz + qx * ty - qy * tx, vx = Bx - Ax, vy = By - Ay, vz = Bz - Az; let t0 = 0, t1 = 1;
    for (let k = 0; k < 3; k++) { const p = (k ? (k < 2 ? Ay : Az) : Ax) + o[k], v = k ? (k < 2 ? vy : vz) : vx, lo = B.lo[k], hi = B.hi[k]; if (Math.abs(v) < 1e-6) { if (p < lo || p > hi) return 1; continue; } const u = (lo - p) / v, w = (hi - p) / v; t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w)); if (t1 < t0) return 1; }
    const d = this.layout.structures[c.struct], C = this.c[c.struct], S = this.s[c.struct], len = Math.max(Math.sqrt(vx * vx + vy * vy + vz * vz), 1e-3), dt = (Math.min(d.sx, d.sy, d.sz) * 0.45) / len;
    for (let t = t0; t <= t1; t += dt) { const x = Ax + vx * t + o[0] - d.x, y = Ay + vy * t + o[1] - d.y, z = Az + vz * t + o[2] - d.z; if (this.holds(sim, d, x * C - z * S, y, x * S + z * C, c.id)) return t; }
    return 1;
  }
  /** Does this point of a structure (its own frame) still stand (id 0) or fall with that piece (its id)? */
  private holds(sim: SimView, d: StructureDef, lx: number, ly: number, lz: number, id: number): boolean {
    const ix = Math.floor(lx / d.sx + d.nx / 2), iy = Math.floor(ly / d.sy), iz = Math.floor(lz / d.sz + d.nz / 2); if (ix < 0 || iy < 0 || iz < 0 || ix >= d.nx || iy >= d.ny || iz >= d.nz) return false; const g = d.cell0 + ix + d.nx * (iz + d.nz * iy); return sim.cellAlive[g] === 1 && sim.cellCluster[g] === id;
  }
  /** Is a falling piece within m metres of the point? Seven feelers do. */
  private under(sim: SimView, c: Falling, x: number, y: number, z: number, m: number): boolean { const r = this.bounds(c).r + m, u = x - c.pos[0], v = y - c.pos[1], w = z - c.pos[2]; return u * u + v * v + w * w < r * r * 1.2 && (this.hitsFalling(sim, c, x - m, y, z, x + m, y, z) < 1 || this.hitsFalling(sim, c, x, y, z - m, x, y, z + m) < 1 || this.hitsFalling(sim, c, x, y - m, z, x, y + m, z) < 1); }
  roof(sim: SimView, x: number, y: number, z: number, m: number): number {
    let top = -Infinity; for (const c of sim.clusters) if (!c.done && c.cells.length > 3 && this.under(sim, c, x, y, z, Math.max(m, 0.3))) top = Math.max(top, y + m);
    const S = this.layout.structures, B = this.hull, list = this.map.list, n = this.map.near(x, z, x, z, m * 1.42);
    for (let e = 0; e < n; e++) {
      const i = list[e], k = i * 5, H = B[k + 4], q = B[k + 2] + m * 1.42, ex = x - B[k], ez = z - B[k + 1]; if (y > H + m || y < B[k + 3] - m || H <= top || ex * ex + ez * ez > q * q) continue;
      const d = S[i], c = this.c[i], s = this.s[i], lx = ex * c - ez * s, lz = ex * s + ez * c, hx = (d.nx * d.sx) / 2, hz = (d.nz * d.sz) / 2; if (Math.abs(lx) > hx + m || Math.abs(lz) > hz + m) continue;
      // The nearest cell to the point on each storey it could touch, and the ones the margin reaches into on either side.
      const i0 = clamp(Math.floor((lx - m) / d.sx + d.nx / 2), 0, d.nx - 1), i1 = clamp(Math.floor((lx + m) / d.sx + d.nx / 2), 0, d.nx - 1), k0 = clamp(Math.floor((lz - m) / d.sz + d.nz / 2), 0, d.nz - 1), k1 = clamp(Math.floor((lz + m) / d.sz + d.nz / 2), 0, d.nz - 1);
      const j0 = clamp(Math.floor((y - m - d.y) / d.sy), 0, d.ny - 1), j1 = clamp(Math.floor((y + m - d.y) / d.sy), 0, d.ny - 1); let hit = false;
      for (let j = j0; j <= j1 && !hit; j++) for (let w = k0; w <= k1 && !hit; w++) for (let u = i0; u <= i1; u++) { const g = d.cell0 + u + d.nx * (w + d.nz * j); if (sim.cellAlive[g] === 1 && sim.cellCluster[g] === 0) { hit = true; break; } }
      if (!hit) continue; const cx = clamp(lx, -hx + 0.1, hx - 0.1), cz = clamp(lz, -hz + 0.1, hz - 0.1); let t = d.y + (j1 + 1) * d.sy; for (let iy = d.ny - 1; iy > j1; iy--) if (this.holds(sim, d, cx, (iy + 0.5) * d.sy, cz, 0)) { t = d.y + (iy + 1) * d.sy; break; } top = Math.max(top, t);
    }
    if (!this.inside(x, z)) { const g = heightAt(this.layout.land, x, z); if (g > 0.5 && y < g + m) top = Math.max(top, g); const h = m > 0.2 ? Math.max(this.sprawl(x - m, z - m), this.sprawl(x + m, z - m), this.sprawl(x - m, z + m), this.sprawl(x + m, z + m)) : this.sprawl(x, z); if (h > 0 && y < h + m) top = Math.max(top, h); }
    return top;
  }
  ray(sim: SimView, ax: number, ay: number, az: number, bx: number, by: number, bz: number, skip = -1): number {
    let best = 1; const len = Math.hypot(bx - ax, by - ay, bz - az) || 1, S = this.layout.structures, B = this.hull, wx = bx - ax, wz = bz - az, l2 = wx * wx + wz * wz || 1, lo = Math.min(ay, by), hi = Math.max(ay, by), list = this.map.list, n = this.map.near(ax, az, bx, bz, 0);
    for (let e = 0; e < n; e++) {
      const i = list[e], k = i * 5; if (lo > B[k + 4] + EAVES || hi < B[k + 3]) continue; const ex = B[k] - ax, ez = B[k + 1] - az, q = B[k + 2]; let u = (ex * wx + ez * wz) / l2; u = u < 0 ? 0 : u > best ? best : u; const fx = ex - wx * u, fz = ez - wz * u; if (fx * fx + fz * fz > q * q) continue;
      const d = S[i]; if (d.id === skip) continue; const c = this.c[i], s = this.s[i], px = -ex * c + ez * s, pz = -ex * s - ez * c, vx = wx * c - wz * s, vz = wx * s + wz * c, py = ay - d.y, vy = by - ay, hx = (d.nx * d.sx) / 2, hz = (d.nz * d.sz) / 2, top = d.ny * d.sy, H = top + EAVES; let t0 = 0, t1 = best;
      if (Math.abs(vx) < 1e-9) { if (px < -hx || px > hx) continue; } else { const a = (-hx - px) / vx, b = (hx - px) / vx; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); if (t1 < t0) continue; }
      if (Math.abs(vz) < 1e-9) { if (pz < -hz || pz > hz) continue; } else { const a = (-hz - pz) / vz, b = (hz - pz) / vz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); if (t1 < t0) continue; }
      if (Math.abs(vy) < 1e-9) { if (py < 0 || py > H) continue; } else { const a = -py / vy, b = (H - py) / vy; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); if (t1 < t0) continue; }
      const dt = (Math.min(d.sx, d.sy, d.sz) * 0.45) / len; for (let t = t0 + dt * 0.1; t < t1; t += dt) { const y = py + vy * t; if (this.holds(sim, d, px + vx * t, y < top ? y : y - EAVES, pz + vz * t, 0)) { best = t; break; } }
    }
    for (const c of sim.clusters) if (!c.done && c.cells.length > 3) best = Math.min(best, this.hitsFalling(sim, c, ax, ay, az, bx, by, bz)); best = Math.min(best, overRubble(ax, ay, az, bx, by, bz));
    if (!this.inside(ax, az) || !this.inside(bx, bz)) for (let t = 0, dt = 6 / len; t < best; t += dt) { const x = ax + wx * t, z = az + wz * t, y = ay + (by - ay) * t; if (y < 60 && (y < this.ground(x, z) - 0.5 || y < this.sprawl(x, z)) && t * len > 3 && (1 - t) * len > 16) { best = t; break; } }
    return best;
  }
}
