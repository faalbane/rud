/**
 * What things are made of once they are broken: bricks, lumps of concrete, splinters, bent sheet metal, glass, insulation, paper. Little meshes of twelve triangles,
 * thousands of them in two draws. The whole flight is worked out when a piece is thrown (walls, one bounce, a skid) and played back by the vertex shader; then it lies there.
 */
import * as THREE from 'three';
import { GRAVITY } from '../../config.ts';
import { rudDepth, rudMaterial } from '../light/index.ts';
import type { Ground } from './ground.ts';
import { BLAST, BLAST_GLSL } from './lamps.ts';

export const BRICK = 0, LUMP = 1, SLAB = 2, SPLINTER = 3, SHEET = 4, SHARD = 5, ROD = 6, TUFT = 7, PAPER = 8, ANGLE = 9;
/** Surface: stone and everything rough, wood, metal, glass, soft. */
export const STONE = 0, WOOD = 1, METAL = 2, GLASS = 3, SOFT = 4;
const STRIDE = 28, VERTS = 36, SHAPES = 10;

/** Twelve triangles per shape in a unit box, y = thickness. Broken edges are drawn from a fixed row of random numbers: the same rubble for everybody. */
function shapes(): THREE.DataTexture {
  const d = new Float32Array(VERTS * SHAPES * 4); let s = 7; const r = (a: number): number => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * a; }; type P = [number, number, number];
  const put = (row: number, tris: P[][]): void => { let k = row * VERTS * 4; for (const t of tris) for (const p of t) { d.set(p, k); k += 4; } };
  const box = (jx: number, jy: number, jz: number, bend: (p: P) => P = (p) => p): P[][] => {
    const c = Array.from({ length: 8 }, (_, i): P => bend([(i & 1 ? 0.5 : -0.5) + r(jx), (i & 2 ? 0.5 : -0.5) + r(jy), (i & 4 ? 0.5 : -0.5) + r(jz)]));
    return [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]].map((t) => t.map((i) => c[i]));
  };
  const strip = (at: (u: number) => [P, P], n: number): P[][] => { const o: P[][] = []; for (let i = 0; i < n; i++) { const [a, b] = at(i / n), [c, e] = at((i + 1) / n); o.push([a, b, c], [b, e, c]); } return o; };
  put(BRICK, box(0.03, 0.05, 0.05)); put(LUMP, box(0.42, 0.42, 0.42)); put(SLAB, box(0.34, 0.08, 0.38)); put(SPLINTER, box(0.1, 0.3, 0.3, (p) => (p[0] > 0 ? [p[0], p[1] * 0.25, p[2] * 0.2] : [p[0], p[1] * 0.8, p[2]])));
  put(SHEET, strip((u) => { const y = Math.sin(u * 5.2) * 0.36, x = u - 0.5; return [[x, y + r(0.2), -0.5 + r(0.14)], [x + r(0.1), y * 0.4 + r(0.2), 0.5 + r(0.14)]]; }, 6));
  const rim = Array.from({ length: 6 }, (_, i): P => { const a = (i / 6) * 6.283, q = 0.36 + r(0.28); return [Math.cos(a) * q, 0, Math.sin(a) * q]; }); put(SHARD, rim.slice(1, 5).map((p, i): P[] => [rim[0], p, rim[i + 2]]));
  put(ROD, [0, 1].flatMap((h) => { const x0 = h * 0.5 - 0.5, y0 = h ? 0.5 : -0.5, y1 = h ? -0.3 : 0.5, ring = (x: number, y: number): P[] => [0, 1, 2].map((i): P => [x, y * 0.6 + Math.cos(i * 2.094) * 0.12, Math.sin(i * 2.094) * 0.5]), a = ring(x0, y0), b = ring(x0 + 0.5, y1); return [0, 1, 2].flatMap((i): P[][] => { const j = (i + 1) % 3; return [[a[i], a[j], b[i]], [a[j], b[j], b[i]]]; }); }));
  put(TUFT, box(0.5, 0.5, 0.5, (p) => { const l = Math.hypot(...p) + 0.2; return [p[0] / l * 0.75, p[1] / l * 0.75, p[2] / l * 0.75]; })); put(PAPER, strip((u) => [[u - 0.5, Math.sin(u * 3.1) * 0.5, -0.5], [u - 0.5, Math.sin(u * 3.1 + 0.7) * 0.5, 0.5]], 3));
  put(ANGLE, [...strip((u) => [[u - 0.5, -0.5, -0.5], [u - 0.5 + r(0.03), -0.5, 0.5]], 2), ...strip((u) => [[u - 0.5, -0.5, -0.5], [u - 0.5, 0.5 + r(0.2), -0.5 + r(0.1)]], 2)]);
  const t = new THREE.DataTexture(d, VERTS, SHAPES, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
}

const FLIGHT = /* glsl */ `
attribute vec4 d0, d1, d2, d3, d4, d5, d6; uniform sampler2D tShape; uniform float uClock, uLeast;
/** World position of this corner; local = the same point on the piece itself. False when there is nothing to draw. */
bool debris(out vec3 wp, out vec3 local) {
  float t = uClock - d0.w, T1 = d2.w, T2 = d3.w, T3 = max(d4.z, 0.01), k = d1.w; vec3 p; if (d0.w < -0.5 || t < 0.0) return false;
  if (t < T1) { vec3 vt = vec3(d4.w * 3.0, -${GRAVITY.toFixed(1)} / k, d4.w * 1.5); p = d0.xyz + vt * t + (d1.xyz - vt) * (1.0 - exp(-k * t)) / k; }
  else { float s = min(t - T1, T2); p = d2.xyz + d3.xyz * s; p.y -= ${(GRAVITY / 2).toFixed(1)} * s * s; float q = clamp(t - T1 - T2, 0.0, T3); p.xz += d4.xy * (q - q * q / (2.0 * T3)); }
  vec3 size = d5.yzw; float big = max(size.x, size.z); if (big < uLeast || projectionMatrix[1][1] * 500.0 * big < distance(p, cameraPosition) * 0.9) return false;
  float shape = mod(d5.x, 16.0), left = max(T1 + T2 + T3 * 0.6 - t, 0.0), a = left * (4.0 + 9.0 * fract(d6.w * 7.7)) * (fract(d6.w * 3.3) < 0.5 ? -1.0 : 1.0) + (fract(d6.w * 5.1) - 0.5) * (d5.x > 47.5 && d5.x < 64.0 ? 0.9 : 0.22), y = d6.w * 6.2832;
  local = texelFetch(tShape, ivec2(gl_VertexID, int(shape + 0.5)), 0).xyz * size; vec3 ax = normalize(vec3(sin(d6.w * 40.0), 0.35, cos(d6.w * 40.0))), v = local; float c = cos(a), s = sin(a);
  v = v * c + cross(ax, v) * s + ax * dot(ax, v) * (1.0 - c); v = vec3(v.x * cos(y) + v.z * sin(y), v.y, v.z * cos(y) - v.x * sin(y)); wp = p + v; wp.y += size.y * 0.42 * step(left, 0.0); return true;
}`;
const VERT = `${FLIGHT}
varying vec3 vW, vL; flat varying vec4 vTint; flat varying float vMat;
void main() { if (!debris(vW, vL)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } vTint = d6; vMat = floor(d5.x / 16.0 + 0.01); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FRAG = `
uniform sampler2D tN; varying vec3 vW, vL; flat varying vec4 vTint; flat varying float vMat; ${BLAST_GLSL}
void main() {
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW))), q = abs(cross(dFdx(vL), dFdy(vL))); vec2 uv = q.y > q.x && q.y > q.z ? vL.xz : q.x > q.z ? vL.zy : vL.xy; vec4 g = texture2D(tN, uv * 0.9 + vTint.w * 7.0);
  Surf s = rudSurf(vTint.rgb, n); s.ao = 0.85;
  if (vMat < 0.5) { s.albedo *= 0.62 + 0.62 * g.r; s.rough = 0.95; s.normal = normalize(n + (g.g - 0.5) * vec3(0.7, 0.2, -0.4) + (g.b - 0.5) * vec3(-0.3, 0.3, 0.7)); }
  else if (vMat < 1.5) { s.albedo *= 0.6 + 0.7 * texture2D(tN, uv * vec2(0.4, 6.0) + vTint.w).a; s.rough = 0.85; }
  else if (vMat < 2.5) { float bare = smoothstep(0.55, 0.72, g.r); s.albedo = mix(s.albedo, vec3(0.50, 0.50, 0.52), bare) * (0.7 + 0.4 * g.a); s.metal = bare; s.rough = 0.38 + 0.2 * g.a; s.normal = normalize(n + (g.g - 0.5) * 0.35); }
  else if (vMat < 3.5) { s.albedo = vTint.rgb * 0.35; s.rough = 0.09; s.coat = 0.6; }
  else { s.albedo *= 0.8 + 0.35 * g.r; s.rough = 1.0; }
  vec3 c = rudShade(s, vW); c += s.albedo * 0.3183 * rudBlast(vW, s.normal) * rudFog(vec3(1.0), vW, cameraPosition, 1.0).g; gl_FragColor = vec4(c, 1.0);
}`;

/** One pool: a ring of records, the oldest makes room. */
class Pool {
  readonly mesh: THREE.Mesh; private readonly geo = new THREE.InstancedBufferGeometry(); private readonly buf: THREE.InstancedInterleavedBuffer; private head = 0; private from = -1; private count = 0; used = 0;
  constructor(readonly cap: number, mat: THREE.Material) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(VERTS * 3), 3)); this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE).fill(-1), STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 7; i++) this.geo.setAttribute('d' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); this.geo.instanceCount = 0; this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  slot(): number { const i = this.head; this.head = (this.head + 1) % this.cap; if (this.from < 0) this.from = i; if (this.count < this.cap) this.count++; this.used = Math.max(this.used, i + 1); return i * STRIDE; }
  get array(): Float32Array { return this.buf.array as Float32Array; }
  flush(): void {
    if (this.from >= 0) { const b = this.buf, a = this.from, end = a + this.count; b.addUpdateRange(a * STRIDE, (Math.min(end, this.cap) - a) * STRIDE); if (end > this.cap) b.addUpdateRange(0, (end - this.cap) * STRIDE); b.needsUpdate = true; this.from = -1; this.count = 0; }
    if (this.buf.updateRanges.length > 24) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.used * STRIDE); }
    this.geo.instanceCount = this.used; this.mesh.visible = this.used > 0;
  }
  clear(): void { this.head = this.used = this.count = 0; this.from = -1; this.geo.instanceCount = 0; this.mesh.visible = false; }
}

export class Debris {
  readonly group = new THREE.Group(); clock = 0; private readonly big: Pool; private readonly small: Pool; private readonly u = { uClock: { value: 0 }, tShape: { value: shapes() }, tN: { value: null as THREE.Texture | null } };
  /** Where and when the last piece thrown comes down for the first time. */
  readonly down = { x: 0, y: 0, z: 0, t: 0, v: 0 };
  constructor(cap: number, private readonly ground: Ground) {
    const mat = rudMaterial({ name: 'fx debris', vertex: VERT, fragment: FRAG, uniforms: { ...this.u, ...BLAST, uLeast: { value: 0 } }, rest: { side: THREE.DoubleSide } }), few = Math.round(cap * 0.16); this.big = new Pool(few, mat); this.small = new Pool(cap - few, mat);
    this.big.mesh.castShadow = true; this.big.mesh.customDepthMaterial = rudDepth('fx debris depth', `${FLIGHT}\nvoid main() { vec3 w, l; gl_Position = debris(w, l) ? projectionMatrix * viewMatrix * vec4(w, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`, { ...this.u, uLeast: { value: 0.5 } }, 'void main() { gl_FragColor = vec4(1.0); }');
    this.group.add(this.big.mesh, this.small.mesh);
  }
  setNoise(t: THREE.Texture): void { this.u.tN.value = t; }
  get count(): number { return this.big.used + this.small.used; }
  /** Throw a piece. size in metres (length, thickness, width); drag 0.1 = stone, 5 = paper; wind = how much of it the piece feels. */
  add(shape: number, mat: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number, r: number, g: number, b: number, drag = 0.12, wait = 0): void {
    const G = this.ground, k = drag, wind = drag > 1 ? 1 : 0, wx = wind * 3, wz = wind * 1.5, fall = -GRAVITY / k; let t = 0, px = x, py = y, pz = z, T1 = 9, nx = 0, nz = 0, floor = G.land(x, z);
    for (let h = 0.05; t < 9; h = Math.min(0.28, h * 1.12)) { // step along until it meets something
      t += h; const e = (1 - Math.exp(-k * t)) / k, X = x + wx * t + (vx - wx) * e, Y = y + fall * t + (vy - fall) * e, Z = z + wz * t + (vz - wz) * e, top = G.top(X, Z), was = G.top(px, pz), land = G.land(X, Z);
      if (top > Y + 0.8 && was <= py + 0.8) { const side = G.top(X, pz) > Y + 0.8; nx = side ? -Math.sign(X - px) : 0; nz = side ? 0 : -Math.sign(Z - pz); T1 = t - h * 0.5; floor = G.land(px, pz); break; } // a wall
      floor = top <= py + 0.8 ? Math.max(top, land) : land; if (Y <= floor) { T1 = t - h * Math.min(1, (floor - Y) / Math.max(py - Y, 1e-3)); px = X; pz = Z; break; }
      px = X; py = Y; pz = Z;
    }
    const e = Math.exp(-k * T1), q = (1 - e) / k, ax = x + wx * T1 + (vx - wx) * q, az = z + wz * T1 + (vz - wz) * q, wall = nx !== 0 || nz !== 0, ay = wall ? y + fall * T1 + (vy - fall) * q : floor, hx = wx + (vx - wx) * e, hy = fall + (vy - fall) * e, hz = wz + (vz - wz) * e;
    const soft = mat === SOFT || shape === PAPER, rest = soft ? 0 : 0.14 + 0.16 * Math.random(), ux = (nx ? Math.abs(hx) * nx * 0.3 : hx * (soft ? 0.05 : 0.45)) + (Math.random() - 0.5) * 2, uz = (nz ? Math.abs(hz) * nz * 0.3 : hz * (soft ? 0.05 : 0.45)) + (Math.random() - 0.5) * 2, uy = wall ? Math.min(0, hy * 0.4) : Math.min(7, -hy * rest);
    const T2 = (uy + Math.sqrt(Math.max(0, uy * uy + 2 * GRAVITY * (ay - floor)))) / GRAVITY, T3 = soft ? 0.05 : 0.25 + Math.random() * 0.5, slide = 0.45; const P = Math.max(sx, sz) > 0.5 ? this.big : this.small, o = P.slot(), a = P.array;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = this.clock + wait; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = k; a[o + 8] = ax; a[o + 9] = ay; a[o + 10] = az; a[o + 11] = T1; a[o + 12] = ux; a[o + 13] = uy; a[o + 14] = uz; a[o + 15] = T2; a[o + 16] = ux * slide; a[o + 17] = uz * slide; a[o + 18] = T3; a[o + 19] = wind;
    a[o + 20] = shape + 16 * mat; a[o + 21] = sx; a[o + 22] = sy; a[o + 23] = sz; a[o + 24] = r; a[o + 25] = g; a[o + 26] = b; a[o + 27] = Math.random(); const D = this.down; D.x = ax; D.y = ay; D.z = az; D.t = T1 + wait; D.v = -hy;
  }
  update(dt: number): void { this.clock += dt; this.u.uClock.value = this.clock; this.big.flush(); this.small.flush(); }
  clear(): void { this.clock = 0; this.big.clear(); this.small.clear(); }
}
