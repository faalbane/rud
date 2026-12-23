/** Modelling kit for the oddities: sheets, boxes, pipes and signs, every vertex tagged with the bone that moves it and the building cell it dies with. */
import * as THREE from 'three';

/** What a surface is made of; the shader in oddSolid.ts switches on it. uv are metres, except on a print (atlas). par: ribbed = rust, lamp = brightness / 30, window = share of lit panes, inner = how brightly lit, plate = 1 for a hull with a waterline, cloth = light behind it, fur = seed, needle = length of the branch / 8 m. */
export const S = { paint: 0, ribbed: 1, plate: 2, concrete: 3, print: 4, lamp: 5, window: 6, deck: 7, cloth: 8, glass: 9, inner: 10, torn: 11, fur: 12, needle: 13 } as const;
export type P3 = [number, number, number];
/** A point of light, drawn by oddGlow.ts. blink 0 = steady, else phase. cell as in Geo. wet = has a reflection in the harbour. */
export interface Lamp { x: number; y: number; z: number; size: number; r: number; g: number; b: number; blink: number; cell: number; wet: boolean }

const TAU = Math.PI * 2, v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), qt = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), t4 = new THREE.Matrix4();

export class Geo {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private col: number[] = []; private srf: number[] = []; private rig: number[] = []; private idx: number[] = [];
  readonly lamps: Lamp[] = []; readonly m = new THREE.Matrix4(); private stack: THREE.Matrix4[] = []; private nm = new THREE.Matrix3();
  private rgb: P3 = [0.5, 0.5, 0.5]; private s4: [number, number, number, number] = [0.6, 0, 0, 0]; ao = 1;
  /** Row of the bone table; 0 = never moves. */ bone = 0;
  /** Index of the building cell + 1; 0 = belongs to none. */ cell = 0;
  /** detail scales every segment count. */
  constructor(readonly detail = 1) {}
  get triangles(): number { return this.idx.length / 3; }

  as(r: number, g: number, b: number, rough = 0.6, metal = 0, code: number = S.paint, par = 0): this { this.rgb = [r, g, b]; this.s4 = [rough, metal, code, par]; return this; }
  /** Self-luminous. */
  lit(r: number, g: number, b: number, k: number): this { return this.as(r, g, b, 0.3, 0, S.lamp, Math.min(1, k / 30)); }
  push(x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0): this { this.stack.push(this.m.clone()); this.m.multiply(t4.compose(v0.set(x, y, z), qt.setFromEuler(eu.set(pitch, yaw, roll)), sc)); return this; }
  pop(): this { this.m.copy(this.stack.pop()!); return this; }
  in(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, f: () => void): this { this.push(x, y, z, yaw, pitch, roll); f(); return this.pop(); }
  /** Everything drawn by f hangs on this bone. */
  on(bone: number, f: () => void): this { const b = this.bone; this.bone = bone; f(); this.bone = b; return this; }
  of(cell: number, f: () => void): this { const c = this.cell; this.cell = cell; f(); this.cell = c; return this; }
  seg(n: number, min = 3): number { return Math.max(min, Math.round(n * this.detail)); }
  world(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 { return out.set(x, y, z).applyMatrix4(this.m); }

  private vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number): number {
    const i = this.pos.length / 3; p.applyMatrix4(this.m); n.applyMatrix3(this.nm).normalize(); this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v);
    this.col.push(this.rgb[0], this.rgb[1], this.rgb[2], this.ao); this.srf.push(this.s4[0], this.s4[1], this.s4[2] / 255, this.s4[3]); this.rig.push(this.bone, this.cell); return i;
  }
  /** Sheet f(u, v), u and v in 0..1 (f must also make sense just outside, for the normals, unless o.clamp). Front = dp/du x dp/dv, unless flipped. uv: metres measured along the sheet, or o.uv. */
  sheet(nu: number, nv: number, f: (u: number, v: number, o: P3) => void, o: { flip?: boolean; uv?: (u: number, v: number) => [number, number]; clamp?: boolean; normal?: (u: number, v: number, o: P3) => void } = {}): this {
    this.nm.getNormalMatrix(this.m); const a: P3 = [0, 0, 0], b: P3 = [0, 0, 0], p = new THREE.Vector3(), n = new THREE.Vector3(), du = new THREE.Vector3(), dv = new THREE.Vector3(), e = 1e-3, W = nu + 1, first = this.pos.length / 3, len = (u0: number, w0: number, u1: number, w1: number) => { f(u0, w0, a); f(u1, w1, b); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
    let U = 0, V = 0; if (!o.uv) { for (let i = 0; i < nu; i++) U += len(i / nu, 0.5, (i + 1) / nu, 0.5); for (let j = 0; j < nv; j++) V += len(0, j / nv, 0, (j + 1) / nv); }
    const c = o.clamp ? (x: number) => Math.min(1, Math.max(0, x)) : (x: number) => x, diff = (u0: number, w0: number, u1: number, w1: number, to: THREE.Vector3) => { f(u1, w1, b); f(u0, w0, a); to.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); };
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv; diff(c(u - e), v, c(u + e), v, du); diff(u, c(v - e), u, c(v + e), dv); if (du.lengthSq() < 1e-14) { const w = v < 0.5 ? v + 0.02 : v - 0.02; diff(c(u - e), w, c(u + e), w, du); } if (dv.lengthSq() < 1e-14) { const w = u < 0.5 ? u + 0.02 : u - 0.02; diff(w, c(v - e), w, c(v + e), dv); }
      n.crossVectors(du, dv); if (n.lengthSq() < 1e-20) n.set(0, 1, 0); if (o.flip) n.negate(); if (o.normal) { o.normal(u, v, a); n.fromArray(a); } f(u, v, a); const q = o.uv?.(u, v); this.vert(p.fromArray(a), n, q ? q[0] : u * U, q ? q[1] : v * V);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = first + j * W + i, r = q + W; if (o.flip) this.idx.push(q, r, q + 1, q + 1, r, r + 1); else this.idx.push(q, q + 1, r, q + 1, r + 1, r); }
    return this;
  }
  /** Surface of revolution about +Y through [radius, height] points going up on the outside. Hard = facetted profile. */
  lathe(profile: readonly (readonly [number, number])[], seg = 20, hard = false): this {
    const n = profile.length - 1, at = (v: number): [number, number] => { const k = Math.min(n - 1, Math.max(0, Math.floor(v * n))), t = Math.min(1, Math.max(0, v * n - k)), A = profile[k], B = profile[k + 1]; return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; };
    if (hard) { for (let k = 0; k < n; k++) this.lathe([profile[k], profile[k + 1]], seg); return this; }
    return this.sheet(this.seg(seg, 5), n, (u, v, o) => { const [r, y] = at(v); o[0] = -Math.sin(-u * TAU) * r; o[1] = y; o[2] = Math.cos(u * TAU) * r; }, { clamp: false });
  }
  /** Straight pipe (r0 to r1), or a bent one through more than two points. No caps. */
  tube(pts: readonly P3[], r0: number, r1 = r0, seg = 6): this {
    const c = pts.length === 2 ? null : new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n = c ? this.seg((pts.length - 1) * 4, 3) : 1, A = new THREE.Vector3(...pts[0]), B = new THREE.Vector3(...pts[pts.length - 1]), p = new THREE.Vector3(), t = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3();
    return this.sheet(this.seg(seg, 3), n, (u, w, o) => { const v = Math.min(1, Math.max(0, w)); if (c) { c.getPoint(v, p); c.getTangent(v, t); } else { p.lerpVectors(A, B, v); t.subVectors(B, A).normalize(); } y.set(0, 1, 0); if (Math.abs(t.y) > 0.95) y.set(1, 0, 0); x.crossVectors(y, t).normalize(); y.crossVectors(t, x); const a = u * TAU, r = r0 + (r1 - r0) * v; o[0] = p.x + (x.x * Math.cos(a) + y.x * Math.sin(a)) * r; o[1] = p.y + (x.y * Math.cos(a) + y.y * Math.sin(a)) * r; o[2] = p.z + (x.z * Math.cos(a) + y.z * Math.sin(a)) * r; }, { clamp: false });
  }
  ball(r: number, sx = 1, sy = 1, sz = 1, seg = 14): this { return this.sheet(this.seg(seg, 6), this.seg(seg / 2, 4), (u, v, o) => { const a = u * TAU, b = (v - 0.5) * Math.PI; o[0] = Math.sin(a) * Math.cos(b) * r * sx; o[1] = Math.sin(b) * r * sy; o[2] = Math.cos(a) * Math.cos(b) * r * sz; }); }
  disc(r: number, y = 0, seg = 16, r0 = 0): this { return this.sheet(this.seg(seg, 6), 1, (u, v, o) => { const a = u * TAU, q = r + (r0 - r) * v; o[0] = Math.sin(a) * q; o[1] = y; o[2] = Math.cos(a) * q; }, { uv: (u, v) => { const a = u * TAU, q = r + (r0 - r) * v; return [Math.sin(a) * q, Math.cos(a) * q]; } }); }
  /** Box, centred on (x, y, z), sides aligned with the current frame. skip: faces to leave out, any of 'xXyYzZ' (small = negative side). */
  box(w: number, h: number, d: number, x = 0, y = 0, z = 0, skip = ''): this {
    this.nm.getNormalMatrix(this.m); const e = [w / 2, h / 2, d / 2], p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
      if (skip.includes('xyz'[a]) && s < 0 || skip.includes('XYZ'[a]) && s > 0) continue; const b = (a + 1) % 3, c = (a + 2) % 3, i: number[] = [];
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q: P3 = [0, 0, 0], m: P3 = [0, 0, 0]; q[a] = s * e[a]; q[b] = u * e[b]; q[c] = v * e[c]; m[a] = s; i.push(this.vert(p.set(q[0] + x, q[1] + y, q[2] + z), n.fromArray(m), a === 0 ? q[2] : q[0], a === 1 ? q[2] : q[1])); }
      if (s > 0) this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]); else this.idx.push(i[0], i[2], i[1], i[0], i[3], i[2]);
    }
    return this;
  }
  /** Flat polygon with four corners, counter-clockwise seen from the front. uv in metres from a, or an atlas rectangle [u0, v0, u1, v1] with a at the lower left. */
  quad(a: P3, b: P3, c: P3, d: P3, uv?: readonly number[]): this {
    this.nm.getNormalMatrix(this.m); v0.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); v1.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]); if (v0.lengthSq() < 1e-9) v0.set(c[0] - d[0], c[1] - d[1], c[2] - d[2]); if (v1.lengthSq() < 1e-9) v1.set(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
    const n = new THREE.Vector3().crossVectors(v0, v1).normalize(), U = v0.length(), V = v1.length(), t = uv ?? [0, 0, U, V], q: [P3, number, number][] = [[a, t[0], t[1]], [b, t[2], t[1]], [c, t[2], t[3]], [d, t[0], t[3]]], i = q.map(([p, u, v]) => this.vert(new THREE.Vector3(...p), n.clone(), u, v)); this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]); return this;
  }
  /** Both sides. */
  quad2(a: P3, b: P3, c: P3, d: P3): this { return this.quad(a, b, c, d).quad(b, a, d, c); }
  /** Upright card facing +Z. */
  card(w: number, h: number, uv?: readonly number[], x = 0, y = 0, z = 0): this { const X = w / 2, Y = h / 2; return this.quad([x - X, y - Y, z], [x + X, y - Y, z], [x + X, y + Y, z], [x - X, y + Y, z], uv); }
  lamp(x: number, y: number, z: number, size: number, r: number, g: number, b: number, o: { blink?: number; wet?: boolean } = {}): this { this.world(x, y, z, v0); this.lamps.push({ x: v0.x, y: v0.y, z: v0.z, size, r, g, b, blink: o.blink ?? 0, cell: this.cell, wet: !!o.wet }); return this; }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.pos.length / 3, u8 = (a: number[]) => Uint8Array.from(a, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), N = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) N[i * 4 + k] = Math.round(this.nor[i * 3 + k] * 127);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aCol', new THREE.BufferAttribute(u8(this.col.map((v, i) => (i % 4 === 3 ? v : Math.sqrt(v)))), 4, true)); g.setAttribute('aSrf', new THREE.BufferAttribute(u8(this.srf), 4, true)); g.setAttribute('aRig', new THREE.BufferAttribute(new Uint16Array(this.rig), 2));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
/** Small repeatable random stream for scenery. */
export const lcg = (seed: number) => () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
