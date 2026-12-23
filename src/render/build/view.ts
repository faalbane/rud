/** Which buildings are in view, and how much of each is worth drawing. Runs over a few hundred balls per frame; copies instances only when the answer changes. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { type Store, UNITS } from './store.ts';
import type { Stores } from './town.ts';

/** Metres (from the edge of the building's ball) up to which groups 1, 2, 3 are drawn at tier high. */
const REACH = [700, 230, 95], TIER = { low: 0.55, medium: 0.85, high: 1, ultra: 1.25 };
/** Buildings behind the camera still throw shadows into the picture. */
const CAST = 150;
export class View {
  n = 0; dirty = true; readonly cx = new Float32Array(UNITS); readonly cy = new Float32Array(UNITS); readonly cz = new Float32Array(UNITS); readonly r = new Float32Array(UNITS); /** Beyond this distance a unit is not drawn at all. */ readonly far = new Float32Array(UNITS);
  private lod = new Uint8Array(UNITS); private was = new Uint8Array(UNITS).fill(255); private order = new Uint16Array(UNITS); private near = new Uint16Array(UNITS); private hit = new Uint8Array(UNITS); private dist = new Float32Array(UNITS); private m = new THREE.Matrix4(); readonly planes = new Float32Array(24);
  constructor(private readonly st: Stores) {}
  private stirred: Store[] = []; private nCast = 0; private nSeen = 0; private nBack = 0; private nAll = 0;
  /** The crisp shadow map of the last frame, and the wider box the lists were sorted for: two rows of its matrix and its half size. Three quarters of what is in view never reach into it. */
  private box = new Float64Array(9); private kept = new Float64Array(9);
  /** Instances of this store have changed in place. */
  stir(s: Store): void { if (!this.stirred.includes(s)) this.stirred.push(s); }
  begin(): void { this.n = 0; this.was.fill(255); }
  unit(i: number, x: number, y: number, z: number, r: number, far = 1e9): void { this.cx[i] = x; this.cy[i] = y; this.cz[i] = z; this.r[i] = r; this.far[i] = far; if (i >= this.n) { this.was.fill(255, this.n, i); this.r.fill(-1, this.n, i); this.r[i] = r; this.n = i + 1; } }
  private holds(): boolean { const b = this.box, k = this.kept; let turned = 0; for (let i = 0; i < 8; i++) if (i !== 3 && i !== 7) turned += Math.abs(b[i] - k[i]); return turned < 1e-6 && Math.abs(b[3] - k[3]) + b[8] <= k[8] && Math.abs(b[7] - k[7]) + b[8] <= k[8]; }
  /** Asked while the crisp map is drawn: is everything that can throw a shadow into it among the first `cast` of every list? Not after a cut to another place: then all of it is drawn once. */
  casts(cam: THREE.OrthographicCamera): boolean { const e = cam.matrixWorldInverse.elements, b = this.box; for (let i = 0; i < 4; i++) { b[i] = e[i * 4]; b[4 + i] = e[i * 4 + 1]; } b[8] = 1 / cam.projectionMatrix.elements[0]; return this.holds(); }
  /** Left, right, bottom, top, near, far as (normal, distance), pointing inwards. */
  private frustum(c: THREE.PerspectiveCamera): void { const e = this.m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements, p = this.planes; for (let k = 0; k < 6; k++) { const a = k >> 1, s = k & 1 ? -1 : 1, x = e[3] + s * e[a], y = e[7] + s * e[4 + a], z = e[11] + s * e[8 + a], w = e[15] + s * e[12 + a], l = 1 / Math.hypot(x, y, z); p[k * 4] = x * l; p[k * 4 + 1] = y * l; p[k * 4 + 2] = z * l; p[k * 4 + 3] = w * l; } }
  sees(x: number, y: number, z: number, r: number): boolean { const p = this.planes; for (let k = 0; k < 20; k += 4) if (p[k] * x + p[k + 1] * y + p[k + 2] * z + p[k + 3] < -r) return false; return true; }
  update(c: THREE.PerspectiveCamera, q: Quality): void {
    this.frustum(c); const e = c.matrixWorld.elements, X = e[12], Y = e[13], Z = e[14], t = TIER[q.tier] * Math.min(1.6, 57 / c.fov); let changed = this.dirty || !this.holds() || this.kept[8] > this.box[8] * 3 + 24;
    for (let i = 0; i < this.n; i++) {
      const r = this.r[i]; let l = 0; if (r > 0) { const d = Math.max(0, Math.hypot(this.cx[i] - X, this.cy[i] - Y, this.cz[i] - Z) - r); this.dist[i] = d; if (d < this.far[i]) { const seen = this.sees(this.cx[i], this.cy[i], this.cz[i], r); if (seen) l = d < REACH[2] * t ? 4 : d < REACH[1] * t ? 3 : d < REACH[0] * t ? 2 : 1; else if (d < CAST) l = 16 + (d < 40 ? 3 : 2); } }
      if (l !== this.was[i]) { this.was[i] = l; changed = true; }
    }
    if (!changed) { this.st.walls.flush(); this.st.k8.flush(); this.st.k32.flush(); for (const s of this.stirred) s.compose(this.order, this.nCast, this.nSeen, this.nBack, this.nAll, this.lod); this.stirred.length = 0; return; } this.stirred.length = 0;
    this.dirty = false; let n = 0, o = 0; const { order, near, dist, was, lod, hit, kept: k, st } = this; const on = this.box[8] > 0; k.set(this.box); k[8] = k[8] * 1.35 + 8; for (let i = 0; i < this.n; i++) if (was[i] > 0 && was[i] < 16) near[n++] = i;
    for (let a = 1; a < n; a++) { const v = near[a], d = dist[v]; let b = a - 1; while (b >= 0 && dist[near[b]] > d) { near[b + 1] = near[b]; b--; } near[b + 1] = v; } // near ones first: they hide the rest
    const seen = n; for (let i = 0; i < this.n; i++) if (was[i] >= 16) near[n++] = i;
    for (let a = 0; a < n; a++) { const i = near[a], x = this.cx[i], y = this.cy[i], z = this.cz[i], R = this.r[i] + k[8]; lod[i] = was[i] & 15; hit[a] = +(on && Math.abs(k[0] * x + k[1] * y + k[2] * z + k[3]) < R && Math.abs(k[4] * x + k[5] * y + k[6] * z + k[7]) < R); if (hit[a] && a < seen) order[o++] = i; }
    this.nCast = o; for (let a = 0; a < seen; a++) if (!hit[a]) order[o++] = near[a]; this.nSeen = o; for (let a = seen; a < n; a++) if (hit[a]) order[o++] = near[a]; this.nBack = o; for (let a = seen; a < n; a++) if (!hit[a]) order[o++] = near[a]; this.nAll = o;
    st.walls.compose(order, 0, seen, seen, seen, lod, false); for (const s of [st.k8, st.k32, st.c8, st.c32]) s.compose(order, this.nCast, seen, this.nBack, n, lod);
  }
}
