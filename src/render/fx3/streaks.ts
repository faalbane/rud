/**
 * Everything thin and fast: sparks, embers, glints of glass, drops of water, firework stars, and the grit that rushes past the lens.
 * The flight is a formula in the vertex shader: a particle is written once and costs the processor nothing afterwards; its trail is the path it really flew.
 */
import * as THREE from 'three';
import { AIR_GLSL, LIGHT } from '../light/index.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending } from '../passes.ts';
import { WIND } from './cloud.ts';

/** spark: glows. ember: glows and drifts. crackle: pops. glint: flashes when it catches the sun. drop: not light but matter, lit by sky and sun (water, grit). */
export const SPARK = 0, EMBER = 1, CRACKLE = 2, GLINT = 3, DROP = 4, WAKE = 5;
const STRIDE = 20, MOTES = 900, /** Of these when it is slow. */ FEW = 420;

const VERT = /* glsl */ `
attribute vec4 i0, i1, i2, i3, i4; uniform float uClock, uFloor, uShut; uniform vec3 uWind; uniform vec2 uFxSize; uniform vec4 uRush; uniform vec3 uBox, uDrift;
varying vec4 vC; varying vec3 vUvZ;
${AIR_GLSL}
float h1(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
vec3 at(float t) {
  float k = i4.x; vec3 w = i4.z > 2.5 ? vec3(0.0) : uWind, vt = w - vec3(0.0, i3.w / k, 0.0), p = i0.xyz + vt * t + (i1.xyz - vt) * (1.0 - exp(-k * t)) / k;
  if (i4.z > 0.5 && i4.z < 1.5) { float s = i4.w * 6.28; p += vec3(sin(t * 1.7 + s), 0.6 * sin(t * 2.3 + s * 3.0), cos(t * 1.3 + s * 5.0)) * min(t, 3.0) * 0.8; }
  float f = i2.w < 0.0 ? -1e6 : uFloor + 0.05; if (i4.z < 3.5 && p.y < f) { float b = f - p.y; p.y = f + b * 0.4 * exp(-b * 0.3); }
  return p;
}
void main() {
  float fine = clamp(uFxSize.y / 860.0, 1.0, 2.8), far = 46.0 / uBox.x; // as thick on the fine screen of a phone as on a coarse one
  float s = position.y, fade, w, life = i1.w, t = uClock - i0.w, u = t / life; vec3 p, q, c; float solid = 0.0, go = 0.0;
  if (uRush.w > 0.0) { // grit in the air around the camera: fixed in the world, repeated in a box that travels along. How far it has travelled is counted outside: high up the way of one picture is many boxes long
    vec3 cell = i0.xyz * uBox, d = mod(cell - uDrift, uBox) - uBox * 0.5; go = smoothstep(240.0, 620.0, length(uRush.xyz)); p = cameraPosition + d; p = mix(p, p - uRush.xyz * (0.010 + 0.016 * i4.w) * (1.0 + 0.7 * go) * far, s); q = p + uRush.xyz * 0.01;
    vec3 e = abs(d) / (uBox * 0.5); fade = uRush.w * smoothstep(1.0, 0.7, max(e.x, max(e.y, e.z))); w = (0.008 + 0.022 * i4.w * i4.w) * (1.0 + go); c = i2.rgb * (1.0 + 1.6 * go); if (p.y < uFloor + 0.1) fade = 0.0;
    vec4 v = projectionMatrix * viewMatrix * vec4(cameraPosition + d, 1.0); fade *= smoothstep(0.22, 0.62, length(v.xy / max(v.w, 0.1)) * 0.75); solid = 0.55 + 0.35 * go; // the middle of the picture stays free
  } else {
    if (t < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float tt = max(t - s * i4.y * 0.75 * uShut * clamp(distance(at(t), cameraPosition) / 32.0, 0.12, 1.0), 0.0); p = at(tt); /* a shutter time, not a string: near the lens it crosses the picture in the same moment */ q = at(tt + 0.012); w = abs(i2.w) * 0.75; fade = u < 0.02 ? u / 0.02 : 1.0; c = mix(i2.rgb, i3.rgb, smoothstep(0.1, 0.75, u)); fade *= 1.0 - smoothstep(0.55, 1.0, u);
    if (i4.z > 3.5) { solid = i4.z > 4.5 ? 0.42 : 0.8; fade *= smoothstep(0.03, 0.14, t); } // dirt comes out of the flash, it is no black star in the middle of it
    else if (i4.z > 1.5) { float f = h1(floor(t * (i4.z > 2.5 ? 18.0 : 26.0) + i4.w * 91.0) + i4.w * 777.0); fade *= i4.z > 2.5 ? pow(f, 18.0) * 6.0 + 0.03 : (u > 0.45 ? step(0.55, f) * 3.2 : 1.0); }
    else if (i4.z > 0.5) fade *= 0.65 + 0.35 * sin(t * 9.0 + i4.w * 50.0);
  }
  vec4 a = viewMatrix * vec4(p, 1.0), b = viewMatrix * vec4(q, 1.0); if (fade <= 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // a line that passes the lens has one end behind it: cut it off there. (To throw away one corner only would draw a line across the picture.)
  float near = -a.z; if (near < 0.5 && uRush.w > 0.0) { vec3 r = (viewMatrix * vec4(uRush.xyz, 0.0)).xyz; float t = (near - 0.5) / (abs(r.z) > 1e-3 ? r.z : 1e-3), l = (0.010 + 0.016 * i4.w) * (1.0 + 0.7 * go) * far; if (t < l * (s - 1.0) || t > l * s) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } a.xyz += r * t; b.xyz += r * t; near = 0.5; }
  a.z = min(a.z, -0.4);
  vec2 d = b.xy / max(-b.z, 0.5) - a.xy / max(-a.z, 0.5); float l = length(d); d = l > 1e-6 ? d / l : vec2(0.0, 1.0);
  float px = projectionMatrix[1][1] * uFxSize.y * 0.5 / max(-a.z, 0.5); w = min(w, (0.85 + 0.75 * go * i4.w) * fine / px) * (s < 0.01 ? 0.4 : 1.12 - 0.75 * s); float ww = max(w, 0.52 / px);
  a.xy += vec2(-d.y, d.x) * position.x * ww * 1.6; if (s < 0.01) a.xy += d * ww * 1.2;
  vec3 hz = rudFog(vec3(0.0), p, cameraPosition, 1.0); float T = rudFog(vec3(1.0), p, cameraPosition, 1.0).g - hz.g, k = fade * clamp(w / ww, 0.02, 1.0) * (1.0 - s) * smoothstep(0.4, 3.0, near);
  if (solid > 0.0) { vec3 lit = (uSunColor * 0.30 + rudSky(vec3(0.0, 1.0, 0.0)) * 0.9) * 0.32; lit = mix(lit, vec3(1.25, 1.3, 1.35) * dot(lit, vec3(0.33)), 0.7 * go); /* cloud, not sand */ c = c * lit * T + hz; vC = vec4(c * k * solid, k * solid); } else vC = vec4(c * k * T, min(0.9, k * 3.0)); // a spark hides the sky behind it: orange light added to blue would be pink
  vUvZ = vec3(position.x, s, -a.z); gl_Position = projectionMatrix * a;
}`;
const FRAG = /* glsl */ `
varying vec4 vC; varying vec3 vUvZ; ${DEPTH_GLSL}
void main() { float x = vUvZ.x, g = exp(-x * x * 3.5) * (1.0 - x * x); g *= step(vUvZ.z - 0.25, rudSceneZ()); gl_FragColor = vC * g; }`;

export class Streaks {
  readonly mesh: THREE.Mesh; readonly motes: THREE.Mesh; clock = 0; private readonly geo: THREE.InstancedBufferGeometry; private readonly u = { uClock: { value: 0 }, uFloor: { value: 0 }, /** Shutter: in slow motion a spark is a point with a short tail, not a yellow stick that hangs in the air. */ uShut: { value: 1 }, uWind: { value: new THREE.Vector3(WIND.x, 0, WIND.z) } };
  private readonly buf: THREE.InstancedInterleavedBuffer; private readonly ends: Float32Array; private scan = 0; private lo = 1e9; private hi = -1; private high = 0; private readonly rush = new THREE.Vector4(); private readonly shown = new THREE.Vector3(); private readonly drift = new THREE.Vector3(); private readonly box = new THREE.Vector3(46, 26, 46);
  constructor(readonly cap: number, segments: number) {
    const p: number[] = [], ix: number[] = []; for (let i = 0; i <= segments; i++) { p.push(-1, i / segments, 0, 1, i / segments, 0); if (i < segments) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    const make = (buf: THREE.InstancedInterleavedBuffer): THREE.InstancedBufferGeometry => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); for (let i = 0; i < 5; i++) g.setAttribute('i' + i, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)); g.instanceCount = 0; return g; };
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage); this.geo = make(this.buf); this.ends = new Float32Array(cap);
    const grit = new Float32Array(MOTES * STRIDE); for (let i = 0; i < MOTES; i++) { const o = i * STRIDE, c = 0.5 + Math.random() * 0.5; grit[o] = Math.random(); grit[o + 1] = Math.random(); grit[o + 2] = Math.random(); grit[o + 8] = c; grit[o + 9] = c * 0.94; grit[o + 10] = c * 0.84; grit[o + 19] = Math.random(); }
    const mg = make(new THREE.InstancedInterleavedBuffer(grit, STRIDE, 1)); mg.instanceCount = MOTES;
    const mat = (rush: THREE.Vector4): THREE.ShaderMaterial => { const m = new THREE.ShaderMaterial({ name: 'fx streaks', vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms: { ...LIGHT, ...DEPTH_UNIFORMS, ...this.u, uRush: { value: rush }, uBox: { value: this.box }, uDrift: { value: this.drift } } }); fxBlending(m); return m; };
    this.mesh = new THREE.Mesh(this.geo, mat(new THREE.Vector4(0, 0, 0, 0))); this.motes = new THREE.Mesh(mg, mat(this.rush)); for (const m of [this.mesh, this.motes]) { m.frustumCulled = false; m.visible = false; }
  }
  /** width in metres, trail in seconds of flight; colours are radiance at birth and near death (for drops: albedo). */
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, width: number, trail: number, gravity: number, drag: number, r: number, g: number, b: number, r2: number, g2: number, b2: number, delay = 0): void {
    trail = Math.min(trail, 6 / (1 + Math.hypot(vx, vy, vz))); // no line longer than six metres, or a hundred of them become a drawing of an explosion
    let i = this.scan; while (i < this.high && this.ends[i] > this.clock) i++; if (i >= this.cap) i = (Math.random() * this.cap) | 0; else this.scan = i + 1; // the first dead one: the living stay together at the front and only they are drawn
    const a = this.buf.array as Float32Array, o = i * STRIDE; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = this.clock + delay; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life; a[o + 8] = r; a[o + 9] = g; a[o + 10] = b; a[o + 11] = width;
    a[o + 12] = r2; a[o + 13] = g2; a[o + 14] = b2; a[o + 15] = gravity; a[o + 16] = Math.max(0.02, drag); a[o + 17] = trail; a[o + 18] = kind; a[o + 19] = Math.random(); this.ends[i] = this.clock + delay + life; if (i >= this.high) this.high = i + 1; if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i;
  }
  /** floor = height of the street under the action. rush = how much of the grit by the lens is seen, 0..1; v = what the air does relative to the camera. */
  update(dt: number, floor: number, air: boolean, rush: number, v: THREE.Vector3, pace = 1): void {
    this.clock += dt; this.u.uShut.value += (0.16 + 0.84 * Math.min(1, pace) - this.u.uShut.value) * 0.35; this.u.uClock.value = this.clock; this.u.uFloor.value = air ? floor : -1e6; this.u.uWind.value.set(air ? WIND.x : 0, 0, air ? WIND.z : 0); this.shown.lerp(v, 0.3); this.rush.set(this.shown.x, this.shown.y, this.shown.z, rush); this.motes.visible = rush > 0.01; (this.motes.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(FEW + (MOTES - FEW) * Math.min(1, Math.max(0, (v.length() - 260) / 300)));
    if (this.hi >= 0) { const b = this.buf; b.addUpdateRange(this.lo * STRIDE, (this.hi - this.lo + 1) * STRIDE); b.needsUpdate = true; this.lo = 1e9; this.hi = -1; } // three clears the ranges once uploaded, which may be several updates from now
    if (this.buf.updateRanges.length > 24) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.cap * STRIDE); }
    while (this.high > 0 && this.ends[this.high - 1] <= this.clock) this.high--; this.scan = 0; this.mesh.visible = this.high > 0; this.geo.instanceCount = this.high;
  }
  /** Where the lens is on its way through the grit. The sum is kept small, or it would lose its centimetres. */
  travel(to: THREE.Vector3): void { const b = this.box; to.set(to.x - Math.floor(to.x / b.x) * b.x, to.y - Math.floor(to.y / b.y) * b.y, to.z - Math.floor(to.z / b.z) * b.z); this.drift.copy(to); }
  /** A picture held upright is narrow: the air close to the lens has to do it, and longer lines. */
  shape(aspect: number): void { const k = aspect < 1 ? 0.74 : 1; this.box.set(46 * k, 26, 46 * k); }
  /** The world has been turned (event 'arrive'), and what rushes past with it. */
  turn(yaw: number): void { this.shown.applyAxisAngle(this.mesh.up, yaw); }
  /** on: what rushes past the lens goes on. */
  clear(on = false): void { this.clock = 0; this.high = this.scan = 0; this.lo = 1e9; this.hi = -1; this.ends.fill(0); this.mesh.visible = false; if (!on) { this.motes.visible = false; this.shown.set(0, 0, 0); } }
}
