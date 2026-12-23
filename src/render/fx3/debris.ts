/**
 * What things are made of once they are broken: bricks, lumps of concrete, splinters, bent sheet metal, glass, insulation, paper. Little meshes (pieces.ts), thousands of them in two draws. The whole flight is worked out when a piece is thrown (walls, one bounce, a skid) and played back by the vertex shader; then it lies there.
 */
import * as THREE from 'three';
import { GRAVITY } from '../../config.ts';
import { rudMaterial } from '../light/index.ts';
import { caster, FLIGHT } from './caster.ts';
import type { Ground } from './ground.ts';
import { BIG, LARGE, PAPER, ROWS, shapes, SMALL } from './pieces.ts';

/** Surface: stone and everything rough, wood, metal, glass, soft, and things from the rooms. */
export const STONE = 0, WOOD = 1, METAL = 2, GLASS = 3, SOFT = 4, THING = 5;
const STRIDE = 28;

const VERT = `${FLIGHT}
varying vec3 vW, vL; flat varying vec4 vTint; flat varying vec2 vMat;
void main() { float side; if (!debris(vW, vL, side)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } vTint = d6; vMat = vec2(floor(d5.x / 64.0 + 0.001), side); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FRAG = `
uniform sampler2D tN; varying vec3 vW, vL; flat varying vec4 vTint; flat varying vec2 vMat; // vMat = material, side
void main() {
  vec3 n = cross(dFdx(vW), dFdy(vW)); n = dot(n, n) > 0.0 ? normalize(n) : vec3(0.0, 1.0, 0.0); vec3 q = abs(cross(dFdx(vL), dFdy(vL))); vec2 uv = q.y > q.x && q.y > q.z ? vL.xz : q.x > q.z ? vL.zy : vL.xy;
  vec4 g = texture2D(tN, uv * 0.7 + vTint.w * 7.0), k = texture2D(tN, uv * 2.9 + vTint.w * 3.0); float id = floor(vMat.y + 0.001), bump = 0.5, u = clamp(g.r * 2.8 - 1.8, 0.0, 1.0), w = clamp(k.r * 2.8 - 1.8, 0.0, 1.0); /* billows run from 0.65 to 1 */ Surf s = rudSurf(vTint.rgb, n); s.ao = 0.9; s.rough = 0.92;
  if (vMat.x < 0.5) { // stone: grey and full of pebbles where it broke, or burnt clay; paint outside, plaster inside, rust on the steel in it
    float clay = smoothstep(1.5, 1.9, vTint.r / max(vTint.g, 0.01)); vec3 core = mix(vec3(0.29, 0.275, 0.25), vec3(0.235, 0.115, 0.085), clay) * (0.46 + 0.40 * g.a + 0.62 * k.a) * (0.80 + 0.20 * w); vec4 fine = texture2D(tN, uv * 8.7 + vTint.w * 5.0); core *= 0.70 + 0.62 * fine.a; core = mix(core, vec3(0.40, 0.385, 0.36) * (0.5 + 0.8 * fine.a), (1.0 - clay) * smoothstep(0.60, 0.66, k.b) * 0.75);
    vec3 skin = id < 1.5 ? min(vTint.rgb, vec3(0.44)) * (0.78 + 0.34 * g.a) : vec3(0.40, 0.39, 0.365) * (0.74 + 0.4 * g.a);
    if (id > 0.5 && id < 1.5 && clay > 0.5) { vec2 b = uv / vec2(0.235, 0.075); b.x += 0.5 * mod(floor(b.y), 2.0); vec2 e = abs(fract(b) - 0.5); skin = mix(vTint.rgb * (0.7 + 0.65 * texture2D(tN, floor(b) * 0.137 + 0.03).a), vec3(0.36, 0.34, 0.31), max(step(0.475, e.x), step(0.42, e.y))); }
    float bare = id < 0.5 || id > 2.5 ? 1.0 : 1.0 - smoothstep(0.26, 0.36, u * 0.65 + w * 0.35); s.albedo = mix(skin, core, bare); bump = mix(0.16, 2.3, bare); k.gb = mix(k.gb, fine.gb, 0.35);
    if (id > 2.5) { bump = 0.5; s.albedo = id < 3.5 ? vec3(0.13, 0.07, 0.04) * (0.6 + 0.6 * w) : vec3(0.25, 0.12, 0.085) * (0.6 + 0.75 * fract(vMat.y)) * (0.72 + 0.30 * w) * (0.72 + 0.56 * fine.a); } }
  else if (vMat.x < 1.5) { s.albedo *= 0.55 + 0.75 * texture2D(tN, uv * vec2(0.4, 6.0) + vTint.w).a; s.rough = 0.85; }
  else if (vMat.x < 2.5) { float bare = smoothstep(0.60, 0.85, u * 0.35 + w * 0.65); s.albedo = id > 2.5 && id < 3.5 ? vec3(0.13, 0.07, 0.04) * (0.6 + 0.6 * w) : mix(s.albedo, vec3(0.42, 0.42, 0.43), bare) * (0.66 + 0.4 * g.a); s.metal = bare * 0.3; s.rough = 0.42 + 0.25 * g.a; bump = 0.2; }
  else if (vMat.x < 3.5) { vec3 v = normalize(cameraPosition - vW); float f = max(0.0, 1.0 - abs(dot(n, v))); f *= f * f; if (f < 0.5 && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5) discard; s.albedo = vTint.rgb * 0.45; s.rough = 0.09; s.coat = 0.6; s.emit = rudSky(reflect(-v, n)) * (0.16 + 0.6 * f) * vec3(0.86, 1.0, 0.97); bump = 0.0; } // glass: every second pixel is what lies behind it, the rest mirrors the sky
  else if (vMat.x < 4.5) { s.albedo *= 0.7 + 0.45 * u; s.rough = 1.0; }
  else { s.albedo = id < 2.5 ? vec3(0.38, 0.38, 0.37) : id < 5.5 ? vTint.rgb : id < 6.5 ? vec3(0.035, 0.036, 0.04) : vec3(0.008); s.albedo = mix(s.albedo, vec3(0.34, 0.32, 0.29), 0.40 * smoothstep(0.2, 0.8, u)); s.rough = id > 6.5 ? 0.1 : 0.6; bump = 0.06; } // chairs, screens, desks: with a coat of dust
  vec2 b = (g.gb - 0.5) * 0.7 + (k.gb - 0.5); s.normal = normalize(n + (b.x * vec3(0.8, 0.2, -0.5) + b.y * vec3(-0.4, 0.3, 0.8)) * bump);
  gl_FragColor = vec4(rudShade(s, vW), 1.0);
}`;

/** One pool: a ring of records, the oldest makes room. */
class Pool {
  readonly mesh: THREE.Mesh; private readonly geo = new THREE.InstancedBufferGeometry(); private readonly buf: THREE.InstancedInterleavedBuffer; private head = 0; private from = -1; private count = 0; used = 0;
  constructor(readonly cap: number, mat: THREE.Material, corners: number) {
    const none = new THREE.Float32BufferAttribute(new Float32Array(corners * 3), 3); this.geo.setAttribute('position', none); this.geo.setAttribute('normal', none); /* unused, but without it three builds the shadow program a second time */ this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE).fill(-1), STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 7; i++) this.geo.setAttribute('d' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); this.geo.instanceCount = 0; this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.mesh.onBeforeRender = () => { this.geo.instanceCount = this.used; }; this.mesh.onBeforeShadow = (_r, _o, _c, cam) => { this.geo.instanceCount = (cam.userData.texel as number) > 0.25 ? 0 : this.used; }; // a brick in the wide map is less than a texel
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
  readonly group = new THREE.Group(); clock = 0; private last = -1; private readonly big: Pool; private readonly small: Pool; private readonly u = { uClock: { value: 0 }, tShape: { value: shapes() }, tN: { value: null as THREE.Texture | null } };
  /** Where and when the last piece thrown comes down for the first time. */
  readonly down = { x: 0, y: 0, z: 0, t: 0, v: 0 };
  constructor(cap: number, private readonly ground: Ground) {
    const mat = rudMaterial({ name: 'fx debris', vertex: VERT, fragment: FRAG, uniforms: { ...this.u, uLeast: { value: 0 } }, rest: { side: THREE.DoubleSide } }), few = Math.round(cap * 0.1); this.big = new Pool(few, mat, LARGE); this.small = new Pool(cap - few, mat, SMALL);
    this.big.mesh.castShadow = true; this.big.mesh.customDepthMaterial = caster(false, { ...this.u, uLeast: { value: 0.5 } });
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
      floor = top <= py + 0.8 ? Math.max(top > land + 2 ? Math.min(top, G.top(X + 1.8, Z), G.top(X - 1.8, Z), G.top(X, Z + 1.8), G.top(X, Z - 1.8)) : top, land) : land; if (Y <= floor) { T1 = t - h * Math.min(1, (floor - Y) / Math.max(py - Y, 1e-3)); px = X; pz = Z; break; }
      px = X; py = Y; pz = Z;
    }
    const e = Math.exp(-k * T1), q = (1 - e) / k, ax = x + wx * T1 + (vx - wx) * q, az = z + wz * T1 + (vz - wz) * q, wall = nx !== 0 || nz !== 0, ay = wall ? y + fall * T1 + (vy - fall) * q : floor, hx = wx + (vx - wx) * e, hy = fall + (vy - fall) * e, hz = wz + (vz - wz) * e;
    const soft = mat === SOFT || shape === PAPER, rest = soft ? 0 : 0.14 + 0.16 * Math.random(), ux = (nx ? Math.abs(hx) * nx * 0.3 : hx * (soft ? 0.05 : 0.45)) + (Math.random() - 0.5) * 2, uz = (nz ? Math.abs(hz) * nz * 0.3 : hz * (soft ? 0.05 : 0.45)) + (Math.random() - 0.5) * 2, uy = wall ? Math.min(0, hy * 0.4) : Math.min(7, -hy * rest);
    const T2 = (uy + Math.sqrt(Math.max(0, uy * uy + 2 * GRAVITY * (ay - floor)))) / GRAVITY, T3 = soft ? 0.05 : 0.25 + Math.random() * 0.5, slide = 0.45; const rows = Math.max(sx, sz) > BIG ? ROWS.get(shape) : undefined, P = rows ? this.big : this.small, row = rows ? rows[0] + ((Math.random() * rows[1]) | 0) : shape, o = P.slot(), a = P.array; this.last = rows ? -1 : o;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = this.clock + wait; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = k; a[o + 8] = ax; a[o + 9] = ay; a[o + 10] = az; a[o + 11] = T1; a[o + 12] = ux; a[o + 13] = uy; a[o + 14] = uz; a[o + 15] = T2; a[o + 16] = ux * slide; a[o + 17] = uz * slide; a[o + 18] = T3; a[o + 19] = wind;
    a[o + 20] = row + 64 * mat; a[o + 21] = sx; a[o + 22] = sy; a[o + 23] = sz; a[o + 24] = r; a[o + 25] = g; a[o + 26] = b; a[o + 27] = Math.random(); const D = this.down; D.x = ax; D.y = ay; D.z = az; D.t = T1 + wait; D.v = -hy;
  }
  /** More of the same: small pieces that take the way of the last one a step beside it, for the price of a copy. */
  again(n: number, spread: number): void {
    const from = this.last, P = this.small, a = P.array; if (from < 0) return;
    for (; n > 0; n--) { const o = P.slot(); if (o === from) return; a.copyWithin(o, from, from + STRIDE); const dx = (Math.random() - 0.5) * spread, dz = (Math.random() - 0.5) * spread, k = 0.35 + 0.75 * Math.random(); a[o] += dx; a[o + 2] += dz; a[o + 3] += Math.random() * 0.12; a[o + 8] += dx; a[o + 10] += dz; a[o + 21] *= k; a[o + 22] *= k; a[o + 23] *= k; a[o + 27] = Math.random(); }
  }
  update(dt: number): void { this.clock += dt; this.u.uClock.value = this.clock; this.big.flush(); this.small.flush(); }
  clear(): void { this.clock = 0; this.big.clear(); this.small.clear(); }
}
