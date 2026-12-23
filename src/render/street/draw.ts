/** Decides what is drawn: which objects the camera (or the sun) sees, in which detail, written as lists of clusters. Two calls for everything near, one for all the distant trees, two more for the shadow. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import type { Shape, Store } from './data.ts';
import { type Field, MAX } from './plan.ts';
import { DYN, MODE } from './shader.ts';

const CAP = 12288, TILE = 64, SPAN = 52, HALF = (SPAN * TILE) / 2; // 3.3 km of tiles
type Range = [number, number];
/** Something that moves by itself this frame. */
export interface Mover { shape: readonly Shape[]; x: number; y: number; z: number; r: number; /** Drawn only when true. */ on: boolean; /** Overrides the mode of the shape, -1 = no. */ mode: number; far: number; shadow: boolean }

/** A vertex buffer three does not upload by itself: the lists are made in the last moment, when the real camera is known, and that is after three has looked at its attributes. */
class List {
  readonly a: Uint32Array; n = 0; readonly buffer: WebGLBuffer; readonly attribute: THREE.GLBufferAttribute;
  constructor(private gl: WebGL2RenderingContext, readonly cap = CAP) { this.a = new Uint32Array(cap * 2); this.buffer = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer); gl.bufferData(gl.ARRAY_BUFFER, cap * 8, gl.DYNAMIC_DRAW); this.attribute = Object.assign(new THREE.GLBufferAttribute(this.buffer, gl.UNSIGNED_INT, 2, 4, cap), { isInstancedBufferAttribute: true, meshPerAttribute: 1 }); }
  send(): void { const { gl } = this; if (!this.n) return; gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer); gl.bufferData(gl.ARRAY_BUFFER, this.a, gl.DYNAMIC_DRAW, 0, this.n * 2); } // a new one of just the right size: the card may still be reading the last
}
const corners = (tris: number): THREE.BufferAttribute => { const p = new Float32Array(tris * 9); for (let i = 0; i < tris * 3; i++) { p[i * 3] = Math.floor(i / 3); p[i * 3 + 1] = i % 3; } return new THREE.BufferAttribute(p, 3); };

export class Draw {
  readonly object = new THREE.Group(); readonly solid: THREE.Mesh; readonly leaf: THREE.Mesh; readonly far: THREE.Mesh; readonly movers: Mover[] = [];
  /** Near and far version cross over from x to y, near trees turn into pictures from z to w. */ private lod: THREE.Vector4; /** Where the player looks from; decides detail in the shadow pass too. */ private eye: THREE.Vector3; private pixel: { value: number };
  /** For the budget: triangles of the last picture and of the last shadow, padding included. */ readonly count = { main: 0, shadow: 0, pictures: 0 };
  private field: Field | null = null; private order = new Uint16Array(MAX); private start = new Uint32Array(SPAN * SPAN + 1); private pics = new Uint32Array(MAX * 2); private picStart = new Uint32Array(SPAN * SPAN + 1); private tall = new Float32Array(SPAN * SPAN); private wide = new Float32Array(SPAN * SPAN); private low = new Float32Array(SPAN * SPAN); /** From how far anything of a tile can be seen, apart from pictures. */ private reach = new Float32Array(SPAN * SPAN); private picOf = new Int32Array(MAX); /** Tiles with something in them, and the ball around each: middle, radius. */ private used = new Uint16Array(SPAN * SPAN); private usedN = 0; private ball = new Float32Array(SPAN * SPAN * 4);
  private A: List; private B: List; private C: List; private F = new THREE.Frustum(); private M = new THREE.Matrix4(); private planes = new Float32Array(24); private seenBy: THREE.Camera | null = null; private seenIn = -1; private low_ = false;
  constructor(private store: Store, renderer: THREE.WebGLRenderer, mats: { solid: THREE.Material; leaf: THREE.Material; depth: THREE.Material }, shared: { lod: THREE.Vector4; eye: THREE.Vector3; pixel: { value: number } }) {
    this.lod = shared.lod; this.eye = shared.eye; this.pixel = shared.pixel;
    const gl = renderer.getContext() as WebGL2RenderingContext; this.A = new List(gl); this.B = new List(gl); this.C = new List(gl, MAX); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    const make = (name: string, list: List, tris: number, m: THREE.Material, cast: boolean): THREE.Mesh => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', corners(tris)); g.setAttribute('aPart', list.attribute as unknown as THREE.BufferAttribute); g.instanceCount = 0; const o = new THREE.Mesh(g, m); o.name = name; o.frustumCulled = false; o.matrixAutoUpdate = false; o.castShadow = cast; o.receiveShadow = true; o.customDepthMaterial = mats.depth; this.object.add(o); return o; };
    this.solid = make('street', this.A, 64, mats.solid, true); this.leaf = make('street leaf', this.B, 64, mats.leaf, false); this.far = make('street far trees', this.C, 2, mats.leaf, true); const inst = (m: THREE.Mesh, n: number): void => { (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n; };
    // one picture after the other uses the same lists: the sun's (twice: two maps), then the player's. Whoever draws first makes them
    const again = (r: THREE.WebGLRenderer, cam: THREE.Camera): boolean => { const f = r.info.render.frame; if (this.seenBy === cam && this.seenIn === f) return false; this.seenBy = cam; this.seenIn = f; return true; };
    const main = (r: THREE.WebGLRenderer, cam: THREE.Camera): void => { if (again(r, cam)) { const p = cam as THREE.PerspectiveCamera; this.pixel.value = (2 * Math.tan((p.fov * Math.PI) / 360)) / Math.max(1, r.getRenderTarget()?.height ?? r.domElement.height); this.fill(cam, false); this.A.send(); this.B.send(); this.C.send(); this.count.main = (this.A.n + this.B.n) * 64; this.count.pictures = this.C.n * 2; } };
    this.object.userData.ahead = (r: THREE.WebGLRenderer, c: THREE.Camera) => { main(r, c); this.seenIn++; }; // for the pass that begins now: nothing may be sent in the middle of it (share.ts)
    this.solid.onBeforeRender = (r, _s, c) => { main(r, c); inst(this.solid, this.A.n); }; this.leaf.onBeforeRender = (r, _s, c) => { main(r, c); inst(this.leaf, this.B.n); }; this.far.onBeforeRender = (r, _s, c) => { main(r, c); inst(this.far, this.C.n); };
    const shade = (r: THREE.WebGLRenderer, cam: THREE.Camera): void => { if (again(r, cam)) { this.fill(cam, true); this.A.send(); this.C.send(); this.count.shadow = this.A.n * 64 + this.C.n * 2; } };
    this.solid.onBeforeShadow = (r, _o, _c, s) => { shade(r, s); inst(this.solid, this.A.n); }; this.far.onBeforeShadow = (r, _o, _c, s) => { shade(r, s); inst(this.far, this.C.n); };
  }
  quality(q: Quality): void { this.low_ = q.tier === 'low'; this.lod.set(...((q.tier === 'high' ? [30, 38, 130, 165] : q.tier === 'medium' ? [20, 26, 95, 125] : [0, 0.1, 55, 75]) as [number, number, number, number])); }
  /** Sorts a finished plan into tiles. */
  *take(f: Field): Generator<void, void, void> {
    const n = f.n, d = f.data, tile = new Uint16Array(n), count = new Uint32Array(SPAN * SPAN + 1), pc = new Uint32Array(SPAN * SPAN + 1); this.tall.fill(-1e9); this.low.fill(1e9); this.wide.fill(0); this.reach.fill(0);
    for (let i = 0; i < n; i++) { const k = i * 16, tx = Math.min(SPAN - 1, Math.max(0, Math.floor((d[k] + HALF) / TILE))), tz = Math.min(SPAN - 1, Math.max(0, Math.floor((d[k + 2] + HALF) / TILE))), t = (tile[i] = tx + SPAN * tz), y = d[k + 1] + f.mid[i]; count[t + 1]++; if (f.flag[i] & 1) pc[t + 1]++; this.tall[t] = Math.max(this.tall[t], y + f.radius[i]); this.low[t] = Math.min(this.low[t], y - f.radius[i]); this.wide[t] = Math.max(this.wide[t], f.radius[i]); this.reach[t] = Math.max(this.reach[t], f.flag[i] & 1 ? 170 : f.far[i]); }
    yield; for (let t = 0; t < SPAN * SPAN; t++) { count[t + 1] += count[t]; pc[t + 1] += pc[t]; } this.start.set(count); this.picStart.set(pc); this.picOf.fill(-1);
    for (let i = 0; i < n; i++) { const t = tile[i]; this.order[count[t]++] = i; if (f.flag[i] & 1) { const p = pc[t]++; this.pics[p * 2] = i << 16; this.pics[p * 2 + 1] = 255; this.picOf[i] = p; } }
    this.usedN = 0; for (let t = 0; t < SPAN * SPAN; t++) { if (this.start[t] === this.start[t + 1]) continue; const lo = this.low[t], hi = this.tall[t], B = this.ball, w = TILE * 0.7072 + this.wide[t]; this.used[this.usedN++] = t; B[t * 4] = -HALF + ((t % SPAN) + 0.5) * TILE; B[t * 4 + 1] = (lo + hi) / 2; B[t * 4 + 2] = -HALF + (Math.floor(t / SPAN) + 0.5) * TILE; B[t * 4 + 3] = Math.sqrt(w * w + ((hi - lo) / 2) ** 2); } this.field = f;
  }
  /** Takes an object out (it has been knocked over), or puts it back. */
  hide(i: number, gone: boolean): void { const f = this.field; if (!f || i < 0) return; f.flag[i] = gone ? f.flag[i] | 2 : f.flag[i] & ~2; const p = this.picOf[i]; if (p >= 0) this.pics[p * 2 + 1] = gone ? 254 : 255; }
  clear(): void { this.field = null; }

  private push(L: List, id: number, r: Range, mode: number, lod: number): void { const a = L.a, base = this.store.base, head = id << 16, bits = mode | (lod << 4); let n = L.n * 2; for (let c = r[0], e = c + r[1]; c < e && n < CAP * 2; c++) { a[n++] = head | c; a[n++] = (base[c] << 8) | bits; } L.n = n / 2; }
  /** Is any of this ball in the picture (six planes: in the box of the sun)? */
  private seen(x: number, y: number, z: number, r: number, planes: number): boolean { const Q = this.planes; for (let k = 0, e = planes * 4; k < e; k += 4) if (Q[k] * x + Q[k + 1] * y + Q[k + 2] * z + Q[k + 3] < -r) return false; return true; }
  private fill(cam: THREE.Camera, shadow: boolean): void {
    const { A, B, C, F, planes: Q, eye: E, lod: D, field: f } = this; A.n = B.n = C.n = 0; F.setFromProjectionMatrix(this.M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); for (let i = 0; i < 6; i++) { const p = F.planes[i]; Q[i * 4] = p.normal.x; Q[i * 4 + 1] = p.normal.y; Q[i * 4 + 2] = p.normal.z; Q[i * 4 + 3] = p.constant; }
    const ex = E.x, ey = E.y, ez = E.z, planes = shadow ? 6 : 5, reach = (this.low_ ? 0.6 : 1) * (shadow ? 0.45 : 1), near = this.low_ ? 0.4 : 1, texel = shadow ? (cam.userData.texel as number | undefined) ?? 0 : 0, thin = texel > 0.15 ? texel * 2.5 : 1e-6;
    if (f) {
      const d = f.data, { order, used, ball, pics, picStart, start } = this, P = C.a; for (let j = 0; j < this.usedN; j++) {
        const t = used[j], cx = ball[t * 4], cy = ball[t * 4 + 1], cz = ball[t * 4 + 2], R = ball[t * 4 + 3]; if (!this.seen(cx, cy, cz, R, planes)) continue;
        const p1 = picStart[t + 1] * 2, away = Math.sqrt((cx - ex) ** 2 + (cy - ey) ** 2 + (cz - ez) ** 2); let p = picStart[t] * 2; if (p1 > p && away + R > D.z) { let n = C.n * 2; while (p < p1) P[n++] = pics[p++]; C.n = n / 2; }
        if (away - R > this.reach[t]) continue; for (let q = start[t], i1 = start[t + 1]; q < i1; q++) {
          const i = order[q], k = i * 16, fl = f.flag[i]; if (fl & 2) continue; const x = d[k], y = d[k + 1], z = d[k + 2], mid = y + f.mid[i], flat = (x - ex) ** 2 + (z - ez) ** 2, r = f.radius[i];
          if (fl & 1) { const u = Math.sqrt(flat + (y + 4 - ey) ** 2); if (u > D.w || !this.seen(x, mid, z, r, planes)) continue; const s = f.shape[i], a = s[0], b = s[1]; if (shadow) { this.push(A, i, b.solid, 1, 1); this.push(A, i, b.leaf, 1, 0); continue; } if (u < D.y) { this.push(A, i, a.solid, 1, 0); this.push(B, i, a.leaf, 1, 0); } else this.push(A, i, b.solid, 1, 1); if (u > D.x) this.push(B, i, b.leaf, 1, 1); continue; }
          if (shadow && f.thick[i] < thin && (thin > 0.1 || f.shape[i][0].mode !== MODE.wire)) continue; const dist = Math.sqrt(flat + (mid - ey) ** 2); if (dist > f.far[i] * reach) continue; const s = f.shape[i], m = s[0], wire = m.mode === MODE.wire; if (!this.seen(wire ? x + d[k + 4] / 2 : x, mid, wire ? z + d[k + 6] / 2 : z, r, planes)) continue;
          const lod = s.length > 1 && dist > Math.min(42, 7 + r * 7) * near * (shadow ? 0.5 : 1) ? 1 : 0, g = s[lod]; if (m.mode >= MODE.swarm && m.mode !== MODE.cloth && m.mode !== MODE.spin) { if (!shadow) this.push(B, i, m.leaf, m.mode, 0); continue; } this.push(A, i, g.solid, m.mode, lod); if (g.leaf[1]) this.push(shadow ? A : B, i, g.leaf, m.mode, lod);
        }
      }
    }
    for (let i = 0; i < this.movers.length; i++) {
      const m = this.movers[i]; if (!m || !m.on || (shadow && (!m.shadow || m.r < texel * 4))) continue; const dist = Math.sqrt((m.x - ex) ** 2 + (m.y - ey) ** 2 + (m.z - ez) ** 2); if (dist > m.far || !this.seen(m.x, m.y, m.z, m.r, planes)) continue; const s = m.shape, lod = s.length > 1 && dist > Math.min(260, 8 + m.r * 7) * near * (shadow ? 0.6 : 1) ? 1 : 0, g = s[lod], mode = m.mode >= 0 ? m.mode : g.mode;
      if (g.solid[1]) this.push(A, DYN + i, g.solid, mode, lod); if (g.leaf[1]) this.push(shadow ? A : B, DYN + i, g.leaf, mode, lod);
    }
  }
}
