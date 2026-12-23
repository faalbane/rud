/**
 * Thin things in the air: panes of glass, paper, leaves, splinters. One draw call, drawn with the solid scene so that they stay sharp. Like the
 * streaks, a scrap costs nothing after it is spawned: closed-form flight with drag, tumble or flutter, a landing time worked out up front, then it lies there.
 */
import * as THREE from 'three';
import { AMBIENT_INTENSITY, ENV_UNIFORMS, GROUND_AMBIENT, SKY_AMBIENT, SKY_GLSL } from '../env.ts';
import { DEPTH_UNIFORMS } from '../passes.ts';
import type { Field } from './field.ts';
import { windDir } from './sprites.ts';

export const GLASS = 0, PAPER = 1, LEAF = 2, SPLINTER = 3;
/** Pull and drag per kind: terminal speed = pull / drag. Glass knifes down, paper takes its time. */
const PULL = [13, 5, 4.6, 13], DRAG = [0.34, 1.9, 1.5, 0.5], STRIDE = 16;

const VERT = /* glsl */ `
attribute vec4 i0, i1, i2, i3; uniform float uClock; uniform vec3 uWind; uniform vec2 uFxSize;
varying vec3 vP, vN; varying vec2 vQ; flat varying vec4 vK; flat varying vec3 vC;
float h1(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
mat3 turn(vec3 a, float w) { float c = cos(w), s = sin(w), t = 1.0 - c; return mat3(t * a.x * a.x + c, t * a.x * a.y + s * a.z, t * a.x * a.z - s * a.y, t * a.x * a.y - s * a.z, t * a.y * a.y + c, t * a.y * a.z + s * a.x, t * a.x * a.z + s * a.y, t * a.y * a.z - s * a.x, t * a.z * a.z + c); }
void main() {
  float age = uClock - i0.w, life = i1.w, kind = floor(i2.x), land = i2.z, s = i2.w * 91.7; if (age < 0.0 || age >= life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float t = min(age, land), k = i3.w, light = step(0.5, kind) * step(kind, 2.5); vec3 vt = uWind * (0.4 + light) - vec3(0.0, fract(i2.x) * 20.0 / k, 0.0), p = i0.xyz + vt * t + (i1.xyz - vt) * (1.0 - exp(-k * t)) / k;
  float air = smoothstep(0.0, 1.2, t) * light; p += vec3(sin(t * 2.3 + s), 0.0, cos(t * 1.9 + s * 1.7)) * air * 0.9;
  // Outline: an irregular hexagon; paper is a sheet, a leaf a lens, a splinter a sliver.
  float a = position.x * 1.0472, r = 0.55 + 0.45 * h1(s + position.x * 7.0); vec2 q = vec2(cos(a), sin(a)) * r;
  if (kind == 1.0) q = vec2(position.x < 2.5 ? 0.72 : -0.72, clamp(1.5 - abs(position.x - 2.5), -1.0, 1.0)); else if (kind == 2.0) q *= vec2(0.55, 1.0); else if (kind == 3.0) q *= vec2(0.09, 1.0);
  vec3 axis = normalize(vec3(h1(s) - 0.5, (h1(s + 1.0) - 0.5) * 0.6, h1(s + 2.0) - 0.5) + 1e-3), l = vec3(q.x, light * (q.x * q.x - 0.2) * 0.6 * sin(s + t * 3.0), q.y), n = vec3(-light * q.x * 0.9 * sin(s + t * 3.0), 1.0, 0.0);
  float spin = light > 0.5 ? sin(t * (1.6 + 1.5 * h1(s + 5.0)) + s) * 1.2 + t * 0.5 : t * (3.0 + 11.0 * h1(s + 4.0)) / (0.5 + i2.y * 0.5); mat3 R = turn(axis, spin + s);
  float down = smoothstep(land - 0.10, land + 0.02, age); mat3 F = turn(vec3(0.0, 1.0, 0.0), s); vec3 e = normalize(axis + vec3(0.0, 3.0, 0.0) * 6.0);
  l = mix(R * l, F * vec3(l.x, 0.02, l.z), down); n = normalize(mix(R * n, e * sign((R * n).y + 1e-3), down)); p.y += down * 0.05;
  vec4 c = viewMatrix * vec4(p, 1.0); float px = projectionMatrix[1][1] * uFxSize.y / max(-c.z, 0.5), size = i2.y * (1.0 - smoothstep(life - 1.5, life, age)), grown = max(size, 0.8 / px); vec3 w = p + l * grown;
  vP = w; vN = n; vQ = q / max(r, 0.1); vK = vec4(kind, size / grown, i2.w, smoothstep(10.0, 60.0, p.y)); vC = i3.xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const FRAG = /* glsl */ `
uniform vec3 uSunDir, uSunColor, uSkyA, uGroundA, uLPos[4], uLCol[4]; uniform float uFogDensity, uTime;
varying vec3 vP, vN; varying vec2 vQ; flat varying vec4 vK; flat varying vec3 vC;
${SKY_GLSL}
void main() {
  vec3 v = normalize(cameraPosition - vP), n = normalize(vN); if (dot(n, v) < 0.0) n = -n; float glass = step(vK.x, 0.5), a = 1.0; vec3 col, fire = vec3(0.0), r = reflect(-v, n), spark = vec3(0.0);
  for (int i = 0; i < 4; i++) { vec3 d = uLPos[i] - vP; float r2 = dot(d, d); vec3 e = uLCol[i] / (r2 + 260.0); d *= inversesqrt(r2 + 1e-3); fire += e * (0.35 + 0.65 * abs(dot(n, d))); spark += e * pow(max(dot(r, d), 0.0), 90.0) * 7.0; }
  if (glass > 0.5) {
    n = normalize(n + (vec3(vQ, vQ.x * vQ.y) * 0.035)); r = reflect(-v, n); float f = 0.05 + 0.95 * pow(1.0 - max(dot(n, v), 0.0), 5.0), rim = smoothstep(0.80, 0.97, length(vQ));
    vec3 env = r.y > 0.0 ? rudSky(r) : mix(vec3(0.05, 0.045, 0.055), vec3(0.9, 0.5, 0.2), step(0.93, fract(dot(floor(r * 23.0), vec3(0.37, 0.71, 0.53))))) * 0.7;
    col = env * f * 1.6 + vec3(0.02, 0.034, 0.033) + rudSky(-v) * vec3(0.24, 0.31, 0.30) * 0.8 + rim * (rudSky(vec3(0.0, 1.0, 0.0)) * 2.0 + vec3(0.10, 0.17, 0.15)) + fire * (0.05 + 0.3 * rim) * vec3(0.8, 1.0, 0.95) + spark;
    col += uSunColor * (pow(max(dot(r, uSunDir), 0.0), 700.0) * 26.0 + pow(max(dot(r, uSunDir), 0.0), 40.0) * 0.16) * mix(0.25, 1.0, vK.w); a = clamp(0.34 + f * 1.5 + rim * 0.5 + dot(spark, vec3(0.2)), 0.0, 1.0);
  } else {
    float d = dot(n, uSunDir), sun = mix(0.10, 1.0, vK.w) * (max(d, 0.0) + 0.45 * max(-d, 0.0)); if (vK.x > 2.5) sun = mix(0.10, 1.0, vK.w) * max(d, 0.0);
    col = vC * (uSunColor * sun + mix(uGroundA, uSkyA, n.y * 0.5 + 0.5) * 1.5 + fire); if (vK.x < 1.5) col *= 1.0 - 0.35 * step(0.5, fract(vQ.y * 5.0)) * step(abs(vQ.x), 0.55) * step(abs(vQ.y), 0.8); // small print
  }
  gl_FragColor = vec4(rudFog(col, vP, cameraPosition, uFogDensity), a * clamp(vK.y * vK.y * 1.3, 0.12, 1.0));
}`;

export class Scraps {
  readonly mesh: THREE.Mesh; clock = 0;
  private buf: THREE.InstancedInterleavedBuffer; private geo: THREE.InstancedBufferGeometry; private head = 0; private from = 0; private fresh = 0; private high = 0; private dead = 0;
  /** Where and when the scrap added last comes down. */
  readonly down = { x: 0, y: 0, z: 0, t: 0 };
  constructor(readonly cap: number, private field: Field, lights: { pos: THREE.Vector3[]; col: THREE.Vector3[] }) {
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4, 0, 0, 5, 0, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 4; i++) g.setAttribute('i' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, alphaToCoverage: true, uniforms: { ...ENV_UNIFORMS, uFxSize: DEPTH_UNIFORMS.uFxSize, uClock: { value: 0 }, uWind: { value: new THREE.Vector3(windDir.x, 0, windDir.z) }, uSkyA: { value: SKY_AMBIENT.clone().multiplyScalar(AMBIENT_INTENSITY) }, uGroundA: { value: GROUND_AMBIENT.clone().multiplyScalar(AMBIENT_INTENSITY) }, uLPos: { value: lights.pos }, uLCol: { value: lights.col } } });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.name = 'scraps';
  }
  /** lie = seconds it stays where it lands. */
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, lie: number, r = 1, g = 1, b = 1, delay = 0): void {
    const a = this.buf.array as Float32Array, o = this.head * STRIDE, k = DRAG[kind] * (0.8 + 0.4 * Math.random()), pull = PULL[kind], w = kind === PAPER || kind === LEAF ? 1.4 : 0.4, ux = windDir.x * w, uy = -pull / k, uz = windDir.z * w, D = this.down;
    // March along the path until it meets a roof or the street.
    let t = 0, px = x, py = y, pz = z, dt = Math.min(0.5, Math.max(0.05, y * 0.01)); const from = this.field.top(x, z);
    for (let i = 0; i < 60; i++) { t += dt; const e = (1 - Math.exp(-k * t)) / k, X = x + ux * t + (vx - ux) * e, Y = y + uy * t + (vy - uy) * e, Z = z + uz * t + (vz - uz) * e, top = Z > 456 ? -3 : this.field.top(X, Z), floor = top > 0 && py >= top - 2 && !(top === from && y < from) ? top : top < 0 ? top : 0; if (Y <= floor) { const u = (py - floor) / (py - Y + 1e-4); t -= dt * (1 - Math.min(1, Math.max(0, u))); px += (X - px) * u; pz += (Z - pz) * u; py = floor; break; } px = X; py = Y; pz = Z; dt = Math.min(0.6, dt * 1.12); }
    t = Math.max(0.05, t); D.x = px; D.y = py; D.z = pz; D.t = t + delay; const life = t + lie * (0.6 + 0.8 * Math.random());
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = this.clock + delay; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life; a[o + 8] = kind + pull / 20; a[o + 9] = size; a[o + 10] = t; a[o + 11] = Math.random(); a[o + 12] = r; a[o + 13] = g; a[o + 14] = b; a[o + 15] = k;
    this.head = (this.head + 1) % this.cap; this.fresh = Math.min(this.cap, this.fresh + 1); this.high = Math.min(this.cap, Math.max(this.high, this.head || this.cap)); this.dead = Math.max(this.dead, this.clock + delay + life);
  }
  update(dt: number): void {
    this.clock += dt; (this.mesh.material as THREE.ShaderMaterial).uniforms.uClock.value = this.clock;
    if (this.fresh) {
      const b = this.buf, s = this.from, e = s + this.fresh; if (b.updateRanges.length > 24) { b.clearUpdateRanges(); b.addUpdateRange(0, this.cap * STRIDE); }
      b.addUpdateRange(s * STRIDE, (Math.min(e, this.cap) - s) * STRIDE); if (e > this.cap) b.addUpdateRange(0, (e - this.cap) * STRIDE); b.needsUpdate = true; this.from = this.head; this.fresh = 0;
    }
    const on = this.clock < this.dead; this.mesh.visible = on; this.geo.instanceCount = on ? this.high : 0; if (!on) this.high = this.head = this.from = 0;
  }
  clear(): void { this.clock = this.dead = 0; this.head = this.from = this.high = this.fresh = 0; this.mesh.visible = false; }
}
