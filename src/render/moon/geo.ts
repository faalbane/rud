/** A very small modelling kit: parametric sheets, boxes, tubes and signs, collected per site and pre-cut into the pieces they will shatter into. */
import * as THREE from 'three';
import { lcg } from './common.ts';

/** What a surface is; the shader in surface.ts switches on it. */
export const M = { chitin: 0, windows: 1, strip: 2, glass: 3, sign: 4, ring: 5, paint: 6, foil: 7, print: 8, deck: 9, rock: 10, wobble: 11, black: 12, prism: 13, plasma: 14 } as const;
export type P3 = [number, number, number];
export interface Lamp { x: number; y: number; z: number; size: number; hue: number; gain: number; blink: number; id: number }
export interface Pool { x: number; z: number; r: number; hue: number; gain: number; id: number }

const TAU = Math.PI * 2, v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), qt = new THREE.Quaternion(), sc = new THREE.Vector3();

export class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; mat: number[] = []; col: number[] = []; idx: number[] = [];
  lamps: Lamp[] = []; pools: Pool[] = [];
  readonly m = new THREE.Matrix4(); private stack: THREE.Matrix4[] = []; private nm = new THREE.Matrix3(); private code = 0; private hue = 0; private par = 0; private seed = 0; private rgb: P3 = [0.5, 0.5, 0.5]; private gloss = 0.5;
  /** detail scales every segment count. */
  constructor(readonly id: number, readonly detail = 1) {}

  as(code: number, hue = 0, par = 0, seed = 0): this { this.code = code; this.hue = hue; this.par = par; this.seed = seed; return this; }
  /** Linear colour + gloss for painted things. */
  tint(r: number, g: number, b: number, gloss = 0.5): this { this.rgb = [r, g, b]; this.gloss = gloss; return this; }
  push(x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, s = 1): this { this.stack.push(this.m.clone()); this.m.multiply(new THREE.Matrix4().compose(v0.set(x, y, z), qt.setFromEuler(eu.set(pitch, yaw, roll)), sc.setScalar(s))); return this; }
  pop(): this { this.m.copy(this.stack.pop()!); return this; }
  in(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, f: () => void): this { this.push(x, y, z, yaw, pitch, roll); f(); return this.pop(); }
  seg(n: number, min = 3): number { return Math.max(min, Math.round(n * this.detail)); }

  private vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number): number {
    const i = this.pos.length / 3; p.applyMatrix4(this.m); n.applyMatrix3(this.nm).normalize(); this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v);
    this.mat.push(this.code, this.hue, this.par, this.seed); this.col.push(...this.rgb, this.gloss); return i;
  }
  /** Sheet p(u, v) with u, v in 0..1. Normals follow dp/dv x dp/du reversed by flip; uv come out in metres. */
  sheet(nu: number, nv: number, f: (u: number, v: number, o: P3) => void, o: { closed?: boolean; flip?: boolean; uv?: [number, number] } = {}): this {
    this.nm.getNormalMatrix(this.m); const W = nu + 1, P = new Float32Array(W * (nv + 1) * 3), t: P3 = [0, 0, 0], at = (i: number, j: number, out: THREE.Vector3) => out.fromArray(P, (j * W + i) * 3);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { f(i / nu, j / nv, t); P.set(t, (j * W + i) * 3); }
    let U = 0, V = 0; for (let i = 0; i < nu; i++) U += at(i, nv >> 1, v0).distanceTo(at(i + 1, nv >> 1, v1)); const cum = [0]; for (let j = 0; j < nv; j++) { V += at(0, j, v0).distanceTo(at(0, j + 1, v1)); cum.push(V); }
    const first = this.pos.length / 3, n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const il = i > 0 ? i - 1 : o.closed ? nu - 1 : 0, ir = i < nu ? i + 1 : o.closed ? 1 : nu, jl = Math.max(0, j - 1), jr = Math.min(nv, j + 1);
      a.copy(at(ir, j, v0)).sub(at(il, j, v1)); if (a.lengthSq() < 1e-8) { const jj = j === 0 ? 1 : nv - 1; a.copy(at(ir, jj, v0)).sub(at(il, jj, v1)); } b.copy(at(i, jr, v0)).sub(at(i, jl, v1)); n.crossVectors(b, a).multiplyScalar(o.flip ? 1 : -1); if (n.lengthSq() < 1e-10) n.set(0, 1, 0); n.normalize();
      this.vert(at(i, j, p), n, o.uv ? (i / nu) * o.uv[0] : (i / nu) * U, o.uv ? (j / nv) * o.uv[1] : cum[j]);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = first + j * W + i, r = q + W; if (o.flip) this.idx.push(q, r, q + 1, q + 1, r, r + 1); else this.idx.push(q, q + 1, r, q + 1, r + 1, r); }
    return this;
  }
  /** Surface of revolution about +Y through [radius, height] points, optionally shaped per angle. Smooth along the profile. */
  lathe(profile: readonly (readonly [number, number])[], seg = 24, shape?: (a: number, k: number, y: number) => number, bend?: (k: number, o: P3) => void): this {
    const n = profile.length - 1, b: P3 = [0, 0, 0];
    return this.sheet(this.seg(seg, 5), n, (u, v, o) => { const [r, y] = profile[Math.round(v * n)], a = -u * TAU, k = shape ? shape(a, v, y) : 1; o[0] = Math.sin(a) * r * k; o[1] = y; o[2] = Math.cos(a) * r * k; if (bend) { b[0] = b[1] = b[2] = 0; bend(v, b); o[0] += b[0]; o[1] += b[1]; o[2] += b[2]; } }, { closed: true, flip: true });
  }
  /** Round pipe through points. */
  tube(pts: readonly P3[], r0: number, r1 = r0, seg = 6): this {
    const c = pts.length === 2 ? null : new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n = c ? this.seg((pts.length - 1) * 5, 3) : 1, A = new THREE.Vector3(...pts[0]), B = new THREE.Vector3(...pts[pts.length - 1]), p = new THREE.Vector3(), t = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), up = new THREE.Vector3();
    return this.sheet(this.seg(seg, 4), n, (u, v, o) => { if (c) { c.getPoint(v, p); c.getTangent(v, t); } else { p.lerpVectors(A, B, v); t.subVectors(B, A).normalize(); } up.set(0, 1, 0); if (Math.abs(t.y) > 0.95) up.set(1, 0, 0); x.crossVectors(up, t).normalize(); y.crossVectors(t, x); const a = u * TAU, r = r0 + (r1 - r0) * v; o[0] = p.x + (x.x * Math.cos(a) + y.x * Math.sin(a)) * r; o[1] = p.y + (x.y * Math.cos(a) + y.y * Math.sin(a)) * r; o[2] = p.z + (x.z * Math.cos(a) + y.z * Math.sin(a)) * r; }, { closed: true });
  }
  torus(R: number, r: number, seg = 32, sides = 8, squash = 1): this { return this.sheet(this.seg(seg, 8), this.seg(sides, 4), (u, v, o) => { const a = -u * TAU, b = v * TAU, q = R + Math.cos(b) * r; o[0] = Math.sin(a) * q; o[1] = Math.sin(b) * r * squash; o[2] = Math.cos(a) * q; }, { closed: true, flip: true }); }
  ball(r: number, sx = 1, sy = 1, sz = 1, seg = 16): this { return this.sheet(this.seg(seg, 6), this.seg(seg / 2, 4), (u, v, o) => { const a = -u * TAU, b = (v - 0.5) * Math.PI; o[0] = Math.sin(a) * Math.cos(b) * r * sx; o[1] = Math.sin(b) * r * sy; o[2] = Math.cos(a) * Math.cos(b) * r * sz; }, { closed: true, flip: true }); }
  disc(r: number, y: number, seg = 24, r0 = 0): this { return this.sheet(this.seg(seg, 6), 1, (u, v, o) => { const a = -u * TAU, q = r0 + (r - r0) * (1 - v); o[0] = Math.sin(a) * q; o[1] = y; o[2] = Math.cos(a) * q; }, { closed: true, flip: true }); }
  /** Axis-aligned (in the current frame) box, centred. */
  box(w: number, h: number, d: number, x = 0, y = 0, z = 0): this {
    this.nm.getNormalMatrix(this.m); const p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let a = 0; a < 3; a++) for (const s of [1, -1]) { const e = [w, h, d], b = (a + 1) % 3, c = (a + 2) % 3, i: number[] = []; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = [0, 0, 0]; q[a] = (s * e[a]) / 2; q[b] = (u * e[b]) / 2; q[c] = (v * e[c]) / 2; const m = [0, 0, 0]; m[a] = s; const flat = a === 1; i.push(this.vert(p.set(q[0] + x, q[1] + y, q[2] + z), n.fromArray(m), flat ? ((u + 1) / 2) * e[b] : ((a === 0 ? v : u) + 1) / 2 * (a === 0 ? d : w), flat ? ((v + 1) / 2) * e[c] : ((a === 0 ? u : v) + 1) / 2 * h)); } if (s > 0) this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]); else this.idx.push(i[0], i[2], i[1], i[0], i[3], i[2]); }
    return this;
  }
  /** Upright card facing +Z, uv from an atlas rectangle [u0, v0, u1, v1]. */
  card(w: number, h: number, uv: readonly number[], x = 0, y = 0, z = 0): this {
    this.nm.getNormalMatrix(this.m); const p = new THREE.Vector3(), n = new THREE.Vector3(), i = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => this.vert(p.set(x + (a * w) / 2, y + (b * h) / 2, z), n.set(0, 0, 1), a < 0 ? uv[0] : uv[2], b < 0 ? uv[1] : uv[3])); this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]); return this;
  }
  tri(a: P3, b: P3, c: P3): this { this.nm.getNormalMatrix(this.m); v0.fromArray(a); v1.fromArray(b); v2.fromArray(c); const n = v1.clone().sub(v0).cross(v2.clone().sub(v0)).normalize(), i = [a, b, c].map((q, k) => this.vert(new THREE.Vector3(...q), n.clone(), k, 0)); this.idx.push(i[0], i[1], i[2]); return this; }
  /** Point of light, and light on the ground, in the current frame. */
  lamp(x: number, y: number, z: number, size: number, hue: number, gain = 1, blink = 0): this { v0.set(x, y, z).applyMatrix4(this.m); this.lamps.push({ x: v0.x, y: v0.y, z: v0.z, size, hue, gain, blink, id: this.id }); return this; }
  pool(x: number, z: number, r: number, hue: number, gain = 1): this { v0.set(x, 0, z).applyMatrix4(this.m); this.pools.push({ x: v0.x, z: v0.z, r, hue, gain, id: this.id }); return this; }
}

/** All sites in one mesh. Every triangle belongs to a shard; a shard is a centroid, and the vertex shader does the rest. */
export function fuse(sites: readonly { geo: Geo; shards: number }[]): THREE.BufferGeometry {
  let tris = 0; for (const s of sites) tris += s.geo.idx.length / 3;
  const remap = new Map<number, number>(), P: number[] = [], N: number[] = [], U: number[] = [], A: number[] = [], C: number[] = [], S: number[] = [], ix = new Uint32Array(tris * 3); let o = 0;
  for (const { geo: g, shards } of sites) {
    const n = g.idx.length / 3, r = lcg(g.id * 131 + 7 + n), k = Math.min(shards, n), seeds = new Float32Array(k * 3), sum = new Float64Array(k * 4), own = new Uint16Array(n), c = new Float32Array(n * 3);
    for (let t = 0; t < n; t++) for (let a = 0; a < 3; a++) c[t * 3 + a] = (g.pos[g.idx[t * 3] * 3 + a] + g.pos[g.idx[t * 3 + 1] * 3 + a] + g.pos[g.idx[t * 3 + 2] * 3 + a]) / 3;
    for (let i = 0; i < k; i++) { // best of a few candidates keeps the pieces about the same size
      let best = 0, far = -1; for (let q = 0; q < 6; q++) { const t = Math.floor(r() * n); let d = 1e18; for (let j = 0; j < i; j++) d = Math.min(d, (c[t * 3] - seeds[j * 3]) ** 2 + (c[t * 3 + 1] - seeds[j * 3 + 1]) ** 2 + (c[t * 3 + 2] - seeds[j * 3 + 2]) ** 2); if (d > far) { far = d; best = t; } }
      seeds.set(c.subarray(best * 3, best * 3 + 3), i * 3);
    }
    for (let t = 0; t < n; t++) { let b = 0, bd = 1e18; for (let i = 0; i < k; i++) { const d = (c[t * 3] - seeds[i * 3]) ** 2 + (c[t * 3 + 1] - seeds[i * 3 + 1]) ** 2 * 1.4 + (c[t * 3 + 2] - seeds[i * 3 + 2]) ** 2; if (d < bd) { bd = d; b = i; } } own[t] = b; sum[b * 4] += c[t * 3]; sum[b * 4 + 1] += c[t * 3 + 1]; sum[b * 4 + 2] += c[t * 3 + 2]; sum[b * 4 + 3]++; }
    remap.clear();
    for (let t = 0; t < n; t++) for (let q = 0; q < 3; q++) {
      const v = g.idx[t * 3 + q], b = own[t], key = v * 256 + b; let i = remap.get(key);
      if (i === undefined) { i = P.length / 3; remap.set(key, i); const w = sum[b * 4 + 3]; for (let a = 0; a < 3; a++) { P.push(g.pos[v * 3 + a]); N.push(g.nor[v * 3 + a] * 127); S.push(sum[b * 4 + a] / w); } N.push(0); U.push(g.uv[v * 2], g.uv[v * 2 + 1]); A.push(g.mat[v * 4], g.mat[v * 4 + 1], g.mat[v * 4 + 2] * 255, g.mat[v * 4 + 3] * 255); for (let a = 0; a < 4; a++) C.push(g.col[v * 4 + a] * 255); S.push(g.id); }
      ix[o++] = i;
    }
  }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); G.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(N), 4, true)); G.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
  G.setAttribute('aM', new THREE.BufferAttribute(new Uint8Array(A.map((v) => Math.min(255, Math.max(0, Math.round(v))))), 4)); G.setAttribute('aC', new THREE.BufferAttribute(new Uint8Array(C.map((v) => Math.min(255, Math.max(0, Math.round(v))))), 4, true)); G.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(S), 4)); G.setIndex(new THREE.BufferAttribute(ix, 1));
  return G;
}
