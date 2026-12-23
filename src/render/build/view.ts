/** Which buildings are in view, and how much of each is worth drawing: first a few hundred balls per frame, then, when the answer has changed or the camera has left the room there was, the parts of those that are, one by one. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { SIGHT } from '../sight.ts';
import { type Store, UNITS } from './store.ts';
import type { Stores } from './town.ts';

/** Metres (from the edge of the building's ball) up to which groups 1, 2, 3 are drawn at tier high. */
const REACH = [700, 230, 95], TIER = { low: 0.55, medium: 0.85, high: 1, ultra: 1.25 };
/** Buildings behind the camera still throw shadows into the picture. */
const CAST = 150;
/** Parts are picked for a somewhat wider picture, so that the pick lasts for a while: the sine of the angle the camera may turn, the metres it may move, more when everything is far away. */
const TURN = 0.10, MOVE = 2.5;
/** Pixels from end to end below which a part is left out. */
const LEAST = 2;
export class View {
  n = 0; dirty = true; /** Parts have come or gone. What is gone the shader leaves out by itself, and what is new can wait for one picture: every other one is enough. */ soon = false; private wait = 0; /** Something is on the move: look again every few frames where it is. */ loose = false; private age = 0; readonly cx = new Float32Array(UNITS); readonly cy = new Float32Array(UNITS); readonly cz = new Float32Array(UNITS); readonly r = new Float32Array(UNITS); /** Beyond this distance a unit is not drawn at all. */ readonly far = new Float32Array(UNITS);
  private lod = new Uint8Array(UNITS); private was = new Uint8Array(UNITS).fill(255); private order = new Uint16Array(UNITS); private hit = new Uint16Array(UNITS); private dist = new Float32Array(UNITS); private m = new THREE.Matrix4(); readonly planes = new Float32Array(24);
  constructor(private readonly st: Stores) { this.kit = [st.k8, st.k32, st.c8, st.c32]; }
  private readonly kit: readonly Store[]; private readonly stirred: Store[] = []; private nSeen = 0; private nHit = 0;
  /** The crisp shadow map of the last frame, and the wider box the lists were sorted for: two rows of its matrix and its half size. Three quarters of what is in view never reach into it. */
  private box = new Float64Array(9); private kept = new Float64Array(9); /** How far it has moved between the last two drawings: the list is made for where it is going. */ private vx = 0; private vy = 0; private bx = 0; private by = 0; private rest = 0;
  /** Four planes for each of the two lists; and where the camera was when the first was made: right, up, back, place, half angle of the lens, metres it may move, shape of the picture. */
  private readonly pv = new Float64Array(16); private readonly ps = new Float64Array(16); private readonly pose = new Float64Array(15);
  /** Instances of this store have changed in place. */
  stir(s: Store): void { if (!this.stirred.includes(s)) this.stirred.push(s); }
  begin(): void { this.n = 0; this.was.fill(255); }
  unit(i: number, x: number, y: number, z: number, r: number, far = 1e9): void { this.cx[i] = x; this.cy[i] = y; this.cz[i] = z; this.r[i] = r; this.far[i] = far; if (i >= this.n) { this.was.fill(255, this.n, i); this.r.fill(-1, this.n, i); this.r[i] = r; this.n = i + 1; } }
  private holds(ahead = 0): boolean { const b = this.box, k = this.kept; let turned = 0; for (let i = 0; i < 8; i++) if (i !== 3 && i !== 7) turned += Math.abs(b[i] - k[i]); return turned < 1e-6 && Math.abs(b[3] + this.vx * ahead - k[3]) + b[8] <= k[8] && Math.abs(b[7] + this.vy * ahead - k[7]) + b[8] <= k[8]; }
  /** Asked while the crisp map is drawn: is the list of what throws a shadow into it good for this box? Not after a cut to another place; then the large parts of the whole town have to do for one frame. */
  casts(cam: THREE.OrthographicCamera): boolean { const e = cam.matrixWorldInverse.elements, b = this.box; for (let i = 0; i < 4; i++) { b[i] = e[i * 4]; b[4 + i] = e[i * 4 + 1]; } b[8] = 1 / cam.projectionMatrix.elements[0]; return this.holds(); }
  /** The camera is still inside the room the parts were picked for. */
  private stays(c: THREE.PerspectiveCamera): boolean {
    const e = c.matrixWorld.elements, p = this.pose, move = Math.sqrt((e[12] - p[9]) ** 2 + (e[13] - p[10]) ** 2 + (e[14] - p[11]) ** 2); if (move > p[13] || c.aspect !== p[14]) return false;
    let t = -1; for (let i = 0; i < 9; i++) t += e[(i / 3 | 0) * 4 + (i % 3)] * p[i]; return Math.acos(Math.max(-1, Math.min(1, t / 2))) + Math.max(0, c.fov * 0.0125 - p[12]) < TURN; // half the trace less one is the cosine of the turn; the corner of the picture lies up to 1.4 half angles from its middle
  }
  private settle(c: THREE.PerspectiveCamera, near: number): void {
    const e = c.matrixWorld.elements, p = this.pose, m = MOVE + Math.min(30, near * 0.05); for (let i = 0; i < 9; i++) p[i] = e[(i / 3 | 0) * 4 + (i % 3)]; p[9] = e[12]; p[10] = e[13]; p[11] = e[14]; p[12] = c.fov * 0.0125; p[13] = m; p[14] = c.aspect; for (let k = 0; k < 16; k++) this.pv[k] = this.planes[k] + (k % 4 === 3 ? m * (1 + TURN) : 0);
  }
  /** Left, right, bottom, top, near, far as (normal, distance), pointing inwards. */
  private frustum(c: THREE.PerspectiveCamera): void { const e = this.m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements, p = this.planes; for (let k = 0; k < 6; k++) { const a = k >> 1, s = k & 1 ? -1 : 1, x = e[3] + s * e[a], y = e[7] + s * e[4 + a], z = e[11] + s * e[8 + a], w = e[15] + s * e[12 + a], l = 1 / Math.hypot(x, y, z); p[k * 4] = x * l; p[k * 4 + 1] = y * l; p[k * 4 + 2] = z * l; p[k * 4 + 3] = w * l; } }
  sees(x: number, y: number, z: number, r: number): boolean { const p = this.planes; for (let k = 0; k < 20; k += 4) if (p[k] * x + p[k + 1] * y + p[k + 2] * z + p[k + 3] < -r) return false; return true; }
  /** Where the crisp map is heading, metres per drawing; nowhere after a cut, or when it has stood still for a while. */
  private heading(): void { const b = this.box, x = b[3] - this.bx, y = b[7] - this.by, cut = Math.abs(x) + Math.abs(y) > 60; this.bx = b[3]; this.by = b[7]; if (x !== 0 || y !== 0 || ++this.rest > 8) { this.vx = cut ? 0 : x; this.vy = cut ? 0 : y; this.rest = 0; } }
  update(c: THREE.PerspectiveCamera, q: Quality): void {
    this.heading(); this.frustum(c); const e = c.matrixWorld.elements, X = e[12], Y = e[13], Z = e[14], t = TIER[q.tier] * Math.min(1.6, 57 / c.fov) * SIGHT.ease, { box, kept: k, was, dist, lod, order, hit, kit, st, ps } = this, fast = Math.max(Math.abs(this.vx), Math.abs(this.vy)); let changed = this.dirty;
    for (let i = 0; i < this.n; i++) {
      const r = this.r[i]; let l = 0; if (r > 0) { const x = this.cx[i] - X, y = this.cy[i] - Y, z = this.cz[i] - Z, d = Math.max(0, Math.sqrt(x * x + y * y + z * z) - r); dist[i] = d; if (d < this.far[i]) { const seen = this.sees(this.cx[i], this.cy[i], this.cz[i], r + d * TURN + MOVE); if (seen) l = d < REACH[2] * t ? 5 : d < REACH[1] * t ? 4 : d < REACH[0] * t ? 3 : 2; else if (d < CAST) l = 16 + (d < 40 ? 4 : 3); } }
      if (l !== was[i]) { was[i] = l; changed = true; }
    }
    const moved = !this.stays(c) || (this.loose && ++this.age >= 4), light = !this.holds(1.2) || k[8] > box[8] * 3 + 24 + fast * 2, stale = this.soon || this.stirred.length > 0; if (!changed && !moved && !light && !(stale && this.wait++)) { st.walls.flush(); for (const s of kit) s.flush(); return; }
    changed ||= this.soon; this.dirty = this.soon = false; this.wait = 0; if (changed) { let n = 0; for (let i = 0; i < this.n; i++) if (was[i] > 0 && was[i] < 16) order[n++] = i; for (let a = 1; a < n; a++) { const v = order[a], d = dist[v]; let b = a - 1; while (b >= 0 && dist[order[b]] > d) { order[b + 1] = order[b]; b--; } order[b + 1] = v; } this.nSeen = n; for (let i = 0; i < this.n; i++) lod[i] = was[i] & 15; } // near ones first: they hide the rest
    if (changed || light) { // everything that can throw a shadow into a box somewhat larger than the last one
      let n = 0; if (light) { k.set(box); k[3] += this.vx * 2; k[7] += this.vy * 2; k[8] = box[8] * 1.35 + 8 + fast; for (let i = 0; i < 4; i++) { const o = i > 1 ? 4 : 0, s = i & 1 ? -1 : 1; ps[i * 4] = k[o] * s; ps[i * 4 + 1] = k[o + 1] * s; ps[i * 4 + 2] = k[o + 2] * s; ps[i * 4 + 3] = k[o + 3] * s + k[8]; } }
      if (box[8] > 0) for (let i = 0; i < this.n; i++) { if (!was[i]) continue; const x = this.cx[i], y = this.cy[i], z = this.cz[i], R = this.r[i] + k[8]; if (Math.abs(k[0] * x + k[1] * y + k[2] * z + k[3]) < R && Math.abs(k[4] * x + k[5] * y + k[6] * z + k[7]) < R) hit[n++] = i; } this.nHit = n;
    }
    this.age = 0; this.loose = false; if (moved || changed) this.settle(c, this.nSeen ? dist[order[0]] : 0); if (changed) st.walls.compose(order, this.nSeen, lod); else st.walls.flush();
    const least = LEAST / (2 * SIGHT.rows * 0.5 * c.projectionMatrix.elements[5]), eye = this.pose.subarray(9, 12), small = (k[8] / q.shadow) * 0.6; for (const s of kit) { if (!changed && !moved && !light && !this.stirred.includes(s)) { s.flush(); continue; } s.show(s.gather(order, this.nSeen, lod, this.pv, eye, TURN, least, 0, s.viewAt, s.view), s.gather(hit, this.nHit, lod, ps, eye, 0, 0, small, s.backAt, s.behind)); }
    this.stirred.length = 0;
  }
}
