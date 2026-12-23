/** Raymarched exhaust and re-entry plasma. Both live in the rocket's local frame (nose -Z, engines +Z, metres) on the FX layer. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { fxMaterial, fxMesh, HASH_GLSL, noiseVolume } from './util.ts';

const VERT = /* glsl */ `uniform vec3 uMin, uMax; varying vec3 vP; varying vec3 vO; varying float vViewZ;
void main() { vP = mix(uMin, uMax, position + 0.5); vO = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; vec4 v = viewMatrix * modelMatrix * vec4(vP, 1.0); vViewZ = -v.z; gl_Position = projectionMatrix * v; }`;
const HEAD = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform vec3 uMin, uMax; uniform float uTime; varying vec3 vP; varying vec3 vO; varying float vViewZ; ${HASH_GLSL}
float sq(float x) { return x * x; } /** 2x2 ordered offsets (the half-res upsample averages them back together) plus a pinch of moving grain. */
float jitter() { vec2 p = floor(gl_FragCoord.xy), b = mod(p, 2.0); return fract((b.x * 2.0 + b.y * 3.0 - 4.0 * b.x * b.y) * 0.25 + 0.22 * h11(dot(p, vec2(1.0, 113.7)) + fract(uTime) * 571.0)); }
/** Ray span inside the box, stopped at the opaque scene. */
bool span(out vec3 ro, out vec3 rd, out float t0, out float t1, out float hull) {
  ro = vO; vec3 v = vP - vO; float len = length(v); rd = v / len; vec3 inv = 1.0 / (rd + vec3(equal(rd, vec3(0.0))) * 1e-6), a = (uMin - ro) * inv, b = (uMax - ro) * inv, lo = min(a, b), hi = max(a, b);
  float sc = rudSceneZ() * len / max(vViewZ, 1e-3); t0 = max(max(lo.x, lo.y), max(lo.z, 0.5)); t1 = min(min(hi.x, hi.y), hi.z); hull = step(sc, t1); t1 = min(t1, sc); return t1 > t0;
}
/** Shrink the span to the paraboloid r^2 = K (z - zb) so no step is wasted on empty space. */
bool clipTo(float K, float zb, vec3 ro, vec3 rd, inout float t0, inout float t1) {
  float A = max(dot(rd.xy, rd.xy), 1e-5), B = dot(ro.xy, rd.xy) - 0.5 * K * rd.z, D = B * B - A * (dot(ro.xy, ro.xy) - K * (ro.z - zb)); if (D <= 0.0) return false; D = sqrt(D); t0 = max(t0, (-B - D) / A); t1 = min(t1, (-B + D) / A); return t1 > t0;
}
`;

/** Exhaust. uThr 0..1.3 throttle, uVac 0 = sea level (tight, shock diamonds) .. 1 = vacuum (wide, blue, faint). */
const FLAME = HEAD + /* glsl */ `uniform float uThr, uVac, uLen, uIgn, uZ0, uCell;
/** Distance to the nearest of nine jets (one centre, eight on a ring), melting into a single column downstream. */
float jets(vec2 p, float z) {
  float r = length(p), a = atan(p.y, p.x); a = mod(a + 0.3927, 0.7854) - 0.3927; float d = min(r, length(vec2(cos(a), sin(a)) * r - vec2(1.45, 0.0)));
  return mix(d * 2.6, r, smoothstep(0.0, 7.0, z));
}
void main() {
  vec3 ro, rd; float t0, t1, hull; if (!span(ro, rd, t0, t1, hull) || !clipTo(mix(1.7, 22.0, uVac), uZ0 - mix(8.0, 1.0, uVac), ro, rd, t0, t1)) discard;
  float ax = abs(rd.z), dt = (t1 - t0) / float(STEPS), t = t0 + dt * (0.25 + 0.5 * jitter()), T = 1.0; vec3 L = vec3(0.0);
  float end = mix(1.0, 0.17, smoothstep(0.72, 0.985, ax)), gem = mix(1.0, 2.6, smoothstep(0.72, 0.985, ax)); // looking up the exhaust the path is long: keep it translucent
  for (int i = 0; i < STEPS; i++, t += dt) {
    vec3 p = ro + rd * t; float z = p.z - uZ0; if (z < 0.0) continue; float r = length(p.xy), k = z / uLen; if (k > 1.0) continue;
    float n = texture(uNoise, vec3(p.xy * 0.085, z * 0.034 - uTime * 3.1)).r - 0.5, n2 = texture(uNoise, vec3(p.xy * 0.27 + 0.3, z * 0.085 - uTime * 5.3)).g - 0.5; vec3 e = vec3(0.0); float sig = 0.0;
    if (uVac < 0.98) { // sea level
      float j = jets(p.xy, z), wide = 2.1 + z * 0.075 - z * z * 0.0011, q = r / wide + (n * 1.15 + n2 * 0.75) * smoothstep(0.0, 16.0, z) + k * k * k * 0.75;
      float body = 1.0 - smoothstep(0.35, 0.95, q), rim = smoothstep(0.25, 0.75, q); // brightest in the sheath, glassy in the middle, so the diamonds read
      float s = z / (5.6 * uCell) * (1.0 + 0.022 * z / uCell), ph = abs(fract(s) - 0.5) * 2.0, amp = exp(-s * (0.40 - 0.16 * min(uCell - 1.0, 1.0))) * smoothstep(5.6 + 2.0 * (uCell - 1.0), 3.4, s), waist = 1.0 - 0.52 * (1.0 - ph) * amp;
      float core = exp(-sq(j / (1.5 * waist)) * 1.7) * exp(-z * 0.10 / uCell), dia = pow(clamp(1.0 - ph * 1.05 - r / 1.7, 0.0, 1.0), 1.35) * amp * smoothstep(0.8, 2.2, z); // rhombic shock cells, sharp near the bells, gone after five
      vec3 hot = mix(mix(vec3(1.0, 0.62, 0.26), vec3(1.0, 0.36, 0.08), smoothstep(0.03, 0.30, k)), vec3(0.75, 0.075, 0.015), smoothstep(0.35, 0.95, k + n * 0.5)); hot = mix(hot, vec3(1.0, 0.16, 0.02), smoothstep(0.42, 0.92, q) * 0.75);
      e += (hot * body * (0.16 + 0.60 * rim) * max(0.62 + 2.9 * n + 2.3 * n2, 0.03) * (1.0 + 2.2 * exp(-k * 7.0)) * (1.0 - k * 0.5) + mix(vec3(0.46, 0.68, 1.0), vec3(1.0, 0.70, 0.40), smoothstep(0.05, 0.40, k)) * core * 2.3 + vec3(1.0, 0.90, 0.74) * dia * 12.0 * gem) * (1.0 - uVac); sig += body * 0.045 * (1.0 - uVac);
    }
    if (uVac > 0.02) { // vacuum: the gas just keeps expanding
      float w = 1.9 + z * 0.36 + 0.0016 * z * z, q = r / w, j = jets(p.xy, z * 0.7), thin = pow(1.9 / w, 1.35), st = texture(uNoise, vec3(p.xy / w * 0.42 + 0.2, z * 0.006 - uTime * 1.3)).r, f = 0.25 + 1.6 * smoothstep(0.30, 0.78, st); // rays frozen into the expansion
      e += (vec3(0.42, 0.58, 1.0) * exp(-q * q * 2.6) * thin * 0.22 * f + vec3(0.42, 0.34, 0.85) * exp(-sq((q - 0.80 - n * 0.10) / 0.13)) * thin * 0.16 * f + mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.62, 0.36), smoothstep(4.0, 34.0, z)) * exp(-sq(j / (1.1 + z * 0.045))) * exp(-z * 0.10) * 1.5) * (1.0 - smoothstep(0.45, 1.0, k)) * uVac;
    }
    e += vec3(1.0, 0.86, 0.66) * uIgn * exp(-dot(vec3(p.xy, z - 1.5), vec3(p.xy, z - 1.5)) / 6.5) * 6.0;
    e *= smoothstep(5.0, 34.0, t) * (1.0 - smoothstep(0.80, 1.0, r / uMax.x)); L += T * e * dt; T *= exp(-sig * dt); if (T < 0.05) break;
  }
  L *= uThr * end * 1.7; gl_FragColor = vec4(L, (1.0 - T) * min(uThr, 1.0) * end); if (max(L.r, L.b) < 0.0015) discard;
}`;

/** Re-entry sheath: detached bow shock, white-hot stagnation cap, boundary layer, streaming filaments in a hollow wake. */
const PLASMA = HEAD + /* glsl */ `uniform float uHeat, uWhite; uniform vec2 uSlip;
void main() {
  vec3 ro, rd; float t0, t1, hull; if (!span(ro, rd, t0, t1, hull)) discard; t0 = max(t0, 9.0); if (!clipTo(6.2, -28.0, ro, rd, t0, t1)) discard;
  float dt = (t1 - t0) / float(STEPS), t = t0 + dt * (0.28 + 0.44 * jitter()), T = 1.0; vec3 L = vec3(0.0); float ramp = uHeat * uHeat;
  for (int i = 0; i < STEPS; i++, t += dt) {
    vec3 p = ro + rd * t; float zn = p.z + 27.5; if (zn < 0.0) continue; p.xy += uSlip * zn * zn * 0.0016; float r = length(p.xy), R = 1.75 * sqrt(zn), s = r / max(R, 0.6);
    vec2 c = p.xy / (0.8 * R + 3.0); // conical coordinates: noise stretched along the flow lines
    float a = texture(uNoise, vec3(c * 0.62, zn * 0.0085 - uTime * 1.9)).r, b = texture(uNoise, vec3(c * 1.9 + 0.4, zn * 0.020 - uTime * 3.4)).g, fil = smoothstep(0.42, 0.78, a * 0.6 + b * 0.4);
    float w = 0.16 + 0.10 * a, sheet = exp(-sq((s - 0.96 - (a - 0.5) * 0.20) / w)) * exp(-zn * mix(0.060, 0.020, ramp)), cap = exp(-sq(length(vec3(p.xy, (p.z + 25.2) * 1.3)) / 3.1));
    float layer = exp(-max(r - 2.35, 0.0) / (1.1 + zn * 0.012)) * exp(-zn * mix(0.075, 0.012, ramp)) * step(p.z, 26.0), tail = smoothstep(40.0, 62.0, zn) * exp(-(zn - 40.0) * 0.017) * exp(-sq((s - 0.52) / 0.30)) * fil * fil * 2.6;
    vec3 e = vec3(1.0, 0.86, 0.68) * cap * 9.0 * ramp + vec3(1.0, 0.44, 0.13) * layer * (0.10 + 1.9 * fil * fil) * 1.3 * uHeat + mix(vec3(1.0, 0.22, 0.30), vec3(1.0, 0.34, 0.12), smoothstep(6.0, 60.0, zn) * 0.8) * sheet * (0.02 + 1.7 * fil * fil * fil) * 0.46 * uHeat + mix(vec3(1.0, 0.36, 0.09), vec3(0.75, 0.16, 0.40), a) * tail * ramp * 0.42;
    e *= smoothstep(6.0, 58.0, t); L += T * e * dt; T *= exp(-(cap * 0.10 + layer * 0.018 * fil) * uHeat * dt);
  }
  L = mix(L, vec3(1.0, 0.86, 0.74) * dot(L, vec3(0.42, 0.42, 0.16)) * 2.1, uWhite * smoothstep(0.1, 1.6, L.r)); // air this hot is simply white
  L *= 1.0 - 0.82 * hull; T = mix(T, 1.0, hull * 0.7); // the ship stays a dark shape inside its own fire
  float a = max((1.0 - T) * 0.7, 0.8 * (1.0 - exp(-max(L.r, L.g) * 0.9)) * (1.0 - hull)); // glowing gas hides what is behind it, which keeps the colours saturated over a bright Earth
  gl_FragColor = vec4(L, a);
}`;

const BOX = new THREE.BoxGeometry(1, 1, 1);
export class Plume {
  readonly flame: THREE.Mesh; readonly plasma: THREE.Mesh;
  readonly f = { uThr: { value: 0 }, uVac: { value: 1 }, uLen: { value: 50 }, uIgn: { value: 0 }, uZ0: { value: 23 }, uCell: { value: 1 }, uMin: { value: new THREE.Vector3() }, uMax: { value: new THREE.Vector3() }, uNoise: { value: noiseVolume() } };
  readonly p = { uHeat: { value: 0 }, uWhite: { value: 0 }, uSlip: { value: new THREE.Vector2() }, uMin: { value: new THREE.Vector3(-23, -23, -29) }, uMax: { value: new THREE.Vector3(23, 23, 130) }, uNoise: this.f.uNoise };
  private thr = 0; private was = false;
  constructor(q: Quality) {
    const steps = { low: 16, medium: 22, high: 28, ultra: 40 }[q.tier], mk = (frag: string, uniforms: Record<string, THREE.IUniform>, n: number) => fxMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, defines: { STEPS: n }, side: THREE.BackSide });
    this.flame = fxMesh(BOX, mk(FLAME, this.f, steps), 40); this.plasma = fxMesh(BOX, mk(PLASMA, this.p, steps), 41);
  }
  /** Eases the throttle: ignition kicks past 1 with a flash, shutdown coughs out over a quarter second. vac 0..1; fast 0..1 stretches the flame and its shock cells. */
  update(burning: boolean, vac: number, heat: number, dt: number, time: number, fast = 0): void {
    const f = this.f; if (burning && !this.was) f.uIgn.value = 1; this.was = burning;
    f.uIgn.value *= Math.exp(-9 * dt); this.thr += ((burning ? 1 : 0) - this.thr) * (1 - Math.exp(-(burning ? 16 : 9) * dt)); if (this.thr < 0.004 && !burning) this.thr = 0;
    const flick = 1 + 0.05 * Math.sin(time * 71) + 0.04 * Math.sin(time * 113 + 1) + (burning ? 0 : 0.35 * Math.sin(time * 47) * Math.sin(time * 29)), on = this.thr * flick;
    f.uThr.value = on * (1 + 0.45 * f.uIgn.value); f.uVac.value = vac; f.uCell.value = 1 + 0.75 * fast; const len = (vac * 82 + (1 - vac) * (44 + 46 * fast)) * (0.35 + 0.65 * this.thr) * (1 + 0.18 * f.uIgn.value), w = 4.6 + (1 - vac) * 1.8 + vac * len * 0.44;
    f.uLen.value = len; f.uMin.value.set(-w, -w, f.uZ0.value); f.uMax.value.set(w, w, f.uZ0.value + len); this.flame.visible = this.thr > 0.004;
    this.p.uHeat.value = heat; this.plasma.visible = heat > 0.015;
  }
  get throttle(): number { return this.f.uThr.value; }
  reset(): void { this.thr = 0; this.was = false; this.f.uIgn.value = 0; }
}
