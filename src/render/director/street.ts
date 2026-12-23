/** What stands and moves about at street level around the action: vehicles, wrecks, rubble, trees, lamp posts. A lens four metres above the asphalt must know all of it: never inside a bus, never behind a hedge. */
import * as THREE from 'three';
import type { PlaceLayout, SimView } from '../../types.ts';
import { VEHICLES } from '../../sim/catalog.ts';
import { laneX } from '../../sim/city.ts';
import { clamp } from './math.ts';
import { Squares } from './squares.ts';
import { crowns, wares } from './trees.ts';

/** x, z, cos, sin of the yaw, half width, half length, bottom, top, 1 = a tree: nothing moves it out of the way, and it does not come at you. */
const W = 9, MOST = 1400;
export class Street {
  private a = new Float64Array(W * MOST); /** Boxes in the list. */ n = 0;
  private put(x: number, z: number, c: number, s: number, hx: number, hz: number, lo: number, hi: number, tree = 0): void { if (this.n >= MOST) return; const A = this.a, k = this.n++ * W; A[k] = x; A[k + 1] = z; A[k + 2] = c; A[k + 3] = s; A[k + 4] = hx; A[k + 5] = hz; A[k + 6] = lo; A[k + 7] = hi; A[k + 8] = tree; }
  private crown = (x: number, z: number, r: number, lo: number, hi: number): void => this.put(x, z, 1, 0, r, r, lo, hi, 1); private ware = (x: number, z: number, c: number, s: number, hx: number, hz: number, lo: number, hi: number): void => this.put(x, z, c, s, hx, hz, lo, hi);
  /** Everything within R metres. except = body that is the subject of the picture. small = kiosks, cabinets, hedges too: for a lens at the kerb. */
  survey(L: PlaceLayout, sim: SimView, x: number, z: number, R: number, except = -1, small = false): void {
    this.n = 0; const near = (a: number, b: number) => Math.abs(a - x) < R && Math.abs(b - z) < R;
    for (const b of sim.bodies) if (!b.hidden && b.id !== except && b.kind !== 'rocket' && near(b.pos[0], b.pos[2])) {
      const q = b.quat, fx = 2 * (q[0] * q[2] + q[1] * q[3]), fz = 1 - 2 * (q[0] * q[0] + q[1] * q[1]), l = Math.hypot(fx, fz), flat = l > 0.5, big = Math.max(b.hx, b.hz); // on its wheels or on its roof: a box along its length; standing on end: whatever fits
      const hy = flat ? b.hy + (1 - l) * b.hz : Math.max(b.hy, b.hz); this.put(b.pos[0], b.pos[2], flat ? fz / l : 1, flat ? fx / l : 0, flat ? b.hx : big * 0.7, flat ? b.hz : big * 0.7, b.pos[1] - hy, b.pos[1] + hy);
    }
    if (this.of !== L) this.learn(L); const { cars, props } = this;
    for (let e = 0, n = cars!.near(x, z, x, z, R); e < n; e++) { const v = L.vehicles[cars!.list[e]]; if (sim.vehicleAwake[v.id]) continue; const m = v.mode ? laneX(v, sim.time) : 0, vx = v.mode && v.axis === 0 ? m : v.x, vz = v.mode && v.axis === 2 ? m : v.z; if (near(vx, vz)) { const s = VEHICLES[v.type]; this.put(vx, vz, Math.cos(v.yaw), Math.sin(v.yaw), s.w / 2, s.l / 2, v.y, v.y + s.h); } }
    const grown = crowns(L, x, z, R, this.crown); for (let e = 0, n = props!.near(x, z, x, z, R); e < n; e++) { const p = L.props[props!.list[e]]; if (sim.propGone[p.id] || !near(p.x, p.z)) continue; const tree = p.type === 'tree' || p.type === 'palm'; if (tree && grown) continue; const r = tree ? 2.4 * p.scale : 0.35; this.put(p.x, p.z, 1, 0, r, r, p.y + (tree ? 2.2 * p.scale : 0), p.y + (tree ? 8 * p.scale : p.type === 'lamp' || p.type === 'signal' ? 8.6 : p.type === 'billboardpost' ? 9 : 2.6), tree ? 1 : 0); }
    if (small) wares(L, x, z, R, this.ware);
  }
  /** Who may be where: parked cars and things on the pavement at their place, traffic all along its lane. */
  private of: PlaceLayout | null = null; private cars: Squares | null = null; private props: Squares | null = null;
  private learn(L: PlaceLayout): void {
    this.of = L; this.cars = new Squares(L.vehicles.length, (i, b) => { const v = L.vehicles[i], x = v.mode && v.axis === 0, z = v.mode && v.axis === 2; b[0] = x ? v.lo : v.x; b[2] = x ? v.hi : v.x; b[1] = z ? v.lo : v.z; b[3] = z ? v.hi : v.z; });
    this.props = new Squares(L.props.length, (i, b) => { const p = L.props[i]; b[0] = b[2] = p.x; b[1] = b[3] = p.z; });
  }
  /** Top of whatever contains the point, everything grown by m, trunks of trees too; -Infinity = free air. */
  top(x: number, y: number, z: number, m: number): number {
    const A = this.a; let top = -Infinity;
    for (let i = 0, k = 0; i < this.n; i++, k += W) { if (y > A[k + 7] + m) continue; const dx = x - A[k], dz = z - A[k + 1]; if (y < A[k + 6] - m) { if (A[k + 8] && dx * dx + dz * dz < (0.4 + 0.6 * m) ** 2) top = Math.max(top, A[k + 7]); /* its trunk */ continue; } const c = A[k + 2], s = A[k + 3]; if (Math.abs(dx * c - dz * s) < A[k + 4] + m && Math.abs(dx * s + dz * c) < A[k + 5] + m) top = Math.max(top, A[k + 7]); }
    return top;
  }
  /** Length of the longest thing on wheels (or in pieces) that has its middle within r metres of the point; 5 if there is none. */
  longest(x: number, z: number, r: number): number { const A = this.a; let l = 5; for (let i = 0, k = 0; i < this.n; i++, k += W) if (!A[k + 8] && A[k + 5] > 1 && Math.hypot(A[k] - x, A[k + 1] - z) < r + A[k + 5]) l = Math.max(l, A[k + 5] * 2); return l; }
  /** Is the point in the crown of a tree? */
  leaves(x: number, y: number, z: number, m: number): boolean {
    const A = this.a; for (let i = 0, k = 0; i < this.n; i++, k += W) if (A[k + 8] && y < A[k + 7] + m && y > A[k + 6] - m && Math.abs(x - A[k]) < A[k + 4] + m && Math.abs(z - A[k + 1]) < A[k + 5] + m) return true; return false;
  }
  /** Adds to `out` the shortest way out of every box the point is in (grown by m): over the roof if that is low, else sideways. */
  push(p: THREE.Vector3, m: number, out: THREE.Vector3): void {
    const A = this.a; for (let i = 0, k = 0; i < this.n; i++, k += W) {
      if (A[k + 8] || p.y > A[k + 7] + m || p.y < A[k + 6] - m) continue; const dx = p.x - A[k], dz = p.z - A[k + 1], c = A[k + 2], s = A[k + 3], x = dx * c - dz * s, z = dx * s + dz * c, ex = A[k + 4] + m - Math.abs(x), ez = A[k + 5] + m - Math.abs(z); if (ex <= 0 || ez <= 0) continue;
      const up = A[k + 7] + m - p.y; if (up < Math.min(ex, ez) * 2.2) out.y += up; else if (ex < ez) { const g = x < 0 ? -ex : ex; out.x += g * c; out.z -= g * s; } else { const g = z < 0 ? -ez : ez; out.x += g * s; out.z += g * c; }
    }
  }
  /** How much of the way from p to its subject is behind something: 0 = open view, 1 = a bus in front of the lens. Things close to the subject are part of the picture, not in its way. trees = false: without them, the street takes their leaves away as long as they are in the way. */
  between(p: THREE.Vector3, to: THREE.Vector3, trees = true): number {
    const A = this.a, wx = to.x - p.x, wy = to.y - p.y, wz = to.z - p.z, l = Math.hypot(wx, wz) || 1; let sum = 0;
    for (let i = 0, k = 0; i < this.n; i++, k += W) {
      if (!trees && A[k + 8]) continue; const dx = p.x - A[k], dz = p.z - A[k + 1], c = A[k + 2], s = A[k + 3], x = dx * c - dz * s, z = dx * s + dz * c, vx = wx * c - wz * s, vz = wx * s + wz * c, hx = A[k + 4], hz = A[k + 5]; let t0 = 0, t1 = Math.max(0, 1 - 5 / l);
      if (Math.abs(vx) < 1e-6) { if (Math.abs(x) > hx) continue; } else { const u = (-hx - x) / vx, w = (hx - x) / vx; t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w)); } if (t1 <= t0) continue;
      if (Math.abs(vz) < 1e-6) { if (Math.abs(z) > hz) continue; } else { const u = (-hz - z) / vz, w = (hz - z) / vz; t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w)); } if (t1 <= t0) continue;
      if (Math.min(p.y + wy * t0, p.y + wy * t1) > A[k + 7] || Math.max(p.y + wy * t0, p.y + wy * t1) < A[k + 6]) continue; sum += clamp((hx + hz) / (t0 * l * 0.5 + 1.5), 0, 1);
    }
    return Math.min(1.5, sum);
  }
  /** Share of a picture (from p towards `to`) that trees, lamps and vehicles cover, only what stands nearer to the lens than to the subject. hx, hy = tangents of half the angle of view across and up. */
  cover(p: THREE.Vector3, to: THREE.Vector3, hx: number, hy: number): number {
    const A = this.a, l = Math.hypot(to.x - p.x, to.z - p.z) || 1, dx = (to.x - p.x) / l, dz = (to.z - p.z) / l, up = (to.y - p.y) / l; let sum = 0;
    for (let i = 0, k = 0; i < this.n; i++, k += W) {
      const x = A[k] - p.x, z = A[k + 1] - p.z, f = x * dx + z * dz; if (f < 1 || f > 60 || f > l * 0.6) continue; const a = (x * dz - z * dx) / f, r = (A[k + 4] + A[k + 5]) / 2 / f;
      const w = Math.min(hx, a + r) - Math.max(-hx, a - r), h = Math.min(hy, (A[k + 7] - p.y) / f - up) - Math.max(-hy, (A[k + 6] - p.y) / f - up); if (w > 0 && h > 0) sum += w * h;
    }
    return Math.min(1, sum / (4 * hx * hy));
  }
  /** Things in the first metres, beside the line of sight too: a hedge in the corner of the frame is a black blob, a lamp post in the middle cuts it in two. half = tangent of half the horizontal angle of view. */
  corner(p: THREE.Vector3, to: THREE.Vector3, half: number): number {
    const A = this.a, l = Math.hypot(to.x - p.x, to.z - p.z) || 1, dx = (to.x - p.x) / l, dz = (to.z - p.z) / l; let sum = 0;
    for (let i = 0, k = 0; i < this.n; i++, k += W) { const x = A[k] - p.x, z = A[k + 1] - p.z, r = Math.min(A[k + 4], A[k + 5]) + 0.3, f = x * dx + z * dz; if (A[k + 8] && p.y < A[k + 6] && f > 0.5 && f < 14 && Math.abs(x * dz - z * dx) < f * 0.16 + 0.4) sum += 0.8 - f * 0.05; /* its trunk */ if (f < 0.5 || f > 9 || A[k + 7] < p.y - f * 0.3 || A[k + 6] > p.y + f * 0.5) continue; const a = Math.abs(x * dz - z * dx); if (a < f * half + r) sum += Math.min(1, (r * 1.6) / f) * 0.5 + (a < f * 0.16 + r ? 0.9 : 0); }
    return Math.min(1.5, sum);
  }
}
