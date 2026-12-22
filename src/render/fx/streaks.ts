/**
 * Sparks, embers, glass glitter, tracers and firework stars. Closed-form ballistics with drag in the vertex shader: spawning writes one
 * record, after that a particle costs no CPU at all, and its trail is the true path it just flew.
 */
import * as THREE from 'three';
import { ENV_UNIFORMS, SKY_GLSL } from '../env.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending } from '../passes.ts';
import { windDir } from './sprites.ts';

export const SPARK = 0, EMBER = 1, CRACKLE = 2, GLINT = 3;
const STRIDE = 20, SEG = 5;

const VERT = /* glsl */ `
attribute vec4 i0, i1, i2, i3, i4; uniform float uClock, uGround; uniform vec2 uRange; uniform vec3 uWind; uniform vec2 uFxSize; uniform float uFogDensity;
varying vec3 vC; varying vec3 vUvZ;
${SKY_GLSL}
float h1(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
vec3 at(float t) {
  float k = i4.x; vec3 w = i4.z > 2.5 ? vec3(0.0) : uWind * step(0.5, uGround), vt = w - vec3(0.0, i3.w / k, 0.0), p = i0.xyz + vt * t + (i1.xyz - vt) * (1.0 - exp(-k * t)) / k;
  if (i4.z > 0.5 && i4.z < 1.5) { float s = i4.w * 6.28; p += vec3(sin(t * 1.7 + s), 0.6 * sin(t * 2.3 + s * 3.0), cos(t * 1.3 + s * 5.0)) * min(t, 3.0) * 0.8; }
  if (uGround > 0.5 && p.y < 0.08 && p.z < 456.0) { float b = 0.08 - p.y; p.y = 0.08 + b * 0.4 * exp(-b * 0.3); }
  return p;
}
void main() {
  float t = uClock - i0.w, life = i1.w, u = t / life;
  if (t < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float s = position.y, tt = max(t - s * i4.y, 0.0); vec3 p = at(tt), q = at(tt + 0.012);
  vec4 a = viewMatrix * vec4(p, 1.0); if (-a.z < uRange.x || -a.z >= uRange.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 b = viewMatrix * vec4(q, 1.0);
  vec2 d = b.xy / max(-b.z, 0.5) - a.xy / max(-a.z, 0.5); float l = length(d); d = l > 1e-6 ? d / l : vec2(0.0, 1.0);
  float px = projectionMatrix[1][1] * uFxSize.y * 0.5 / max(-a.z, 0.5), w = min(i2.w, 1.7 / px) * (s < 0.01 ? 0.4 : 1.12 - 0.75 * s), mw = 0.65 / px, ww = max(w, mw);
  a.xy += vec2(-d.y, d.x) * position.x * ww * 1.6; if (s < 0.01) a.xy += d * ww * 1.2;
  float fade = u < 0.02 ? u / 0.02 : 1.0; vec3 c = mix(i2.rgb, i3.rgb, smoothstep(0.1, 0.75, u)); fade *= 1.0 - smoothstep(0.55, 1.0, u);
  if (i4.z > 1.5) { float f = h1(floor(t * (i4.z > 2.5 ? 18.0 : 26.0) + i4.w * 91.0) + i4.w * 777.0); fade *= i4.z > 2.5 ? pow(f, 6.0) * 5.0 + 0.04 : (u > 0.45 ? step(0.55, f) * 3.2 : 1.0); }
  else if (i4.z > 0.5) fade *= 0.65 + 0.35 * sin(t * 9.0 + i4.w * 50.0);
  float T = rudFog(vec3(1.0), p, cameraPosition, uFogDensity).r - rudFog(vec3(0.0), p, cameraPosition, uFogDensity).r;
  vC = c * fade * T * sqrt(clamp(w / ww, 0.06, 1.0)) * (1.0 - s) * smoothstep(1.0, 5.0, -a.z); vUvZ = vec3(position.x, s, -a.z);
  gl_Position = projectionMatrix * a;
}`;
const FRAG = /* glsl */ `
varying vec3 vC; varying vec3 vUvZ; ${DEPTH_GLSL}
void main() { float x = vUvZ.x, g = exp(-x * x * 3.5) * (1.0 - x * x); g *= step(vUvZ.z - 0.4, rudSceneZ()); gl_FragColor = vec4(vC * g, 0.0); }`;

export class Streaks {
  /** Two draws over one buffer: sparks beyond the smoke's front face go under it, the rest over it. */
  readonly group = new THREE.Group(); clock = 0; private geo: THREE.InstancedBufferGeometry; private range = [new THREE.Vector2(0, 1e9), new THREE.Vector2(0, 0)];
  private buf: THREE.InstancedInterleavedBuffer; private head = 0; private from = 0; private fresh = 0; private high = 0; private dead = 0; private shared: { uClock: { value: number }; uGround: { value: number } };
  constructor(readonly cap: number) {
    const g = new THREE.InstancedBufferGeometry(), p: number[] = [], ix: number[] = [];
    for (let i = 0; i <= SEG; i++) { p.push(-1, i / SEG, 0, 1, i / SEG, 0); if (i < SEG) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 5; i++) g.setAttribute('i' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4));
    g.instanceCount = 0;
    this.geo = g; this.shared = { uClock: { value: 0 }, uGround: { value: 1 } };
    for (let i = 0; i < 2; i++) {
      const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS, ...this.shared, uRange: { value: this.range[i] }, uWind: { value: new THREE.Vector3(windDir.x, 0, windDir.z) } } });
      fxBlending(m); const s = new THREE.Mesh(g, m); s.frustumCulled = false; s.renderOrder = i ? 2 : -1; this.group.add(s);
    }
  }
  /** Depth at which the smoke cloud begins for this camera (Infinity-like when there is none). */
  split(z: number): void { this.range[0].x = this.range[1].y = z; }
  /** width in metres, trail in seconds of flight; colours are HDR radiance at birth and near death. */
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, width: number, trail: number, gravity: number, drag: number, r: number, g: number, b: number, r2: number, g2: number, b2: number, delay = 0): void {
    const a = this.buf.array as Float32Array, o = this.head * STRIDE;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = this.clock + delay; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life; a[o + 8] = r; a[o + 9] = g; a[o + 10] = b; a[o + 11] = width;
    a[o + 12] = r2; a[o + 13] = g2; a[o + 14] = b2; a[o + 15] = gravity; a[o + 16] = Math.max(0.02, drag); a[o + 17] = trail; a[o + 18] = kind; a[o + 19] = Math.random();
    this.head = (this.head + 1) % this.cap; this.fresh = Math.min(this.cap, this.fresh + 1); this.high = Math.min(this.cap, Math.max(this.high, this.head || this.cap)); this.dead = Math.max(this.dead, this.clock + delay + life);
  }
  update(dt: number, ground: boolean): void {
    this.clock += dt; this.shared.uClock.value = this.clock; this.shared.uGround.value = ground ? 1 : 0;
    if (this.fresh) {
      const b = this.buf, s = this.from, e = s + this.fresh; // three clears the ranges once uploaded, which may be several updates from now
      if (b.updateRanges.length > 24) { b.clearUpdateRanges(); b.addUpdateRange(0, this.cap * STRIDE); }
      b.addUpdateRange(s * STRIDE, (Math.min(e, this.cap) - s) * STRIDE); if (e > this.cap) b.addUpdateRange(0, (e - this.cap) * STRIDE);
      b.needsUpdate = true; this.from = this.head; this.fresh = 0;
    }
    const on = this.clock < this.dead; this.group.visible = on; this.geo.instanceCount = on ? this.high : 0; if (!on) { this.high = 0; this.head = this.from = 0; }
  }
  clear(): void { this.clock = this.dead = 0; this.head = this.from = this.high = this.fresh = 0; this.group.visible = false; }
}
