/** Everything that streaks: burning wreckage with a kilometre of fire and smoke behind it, vacuum engine jets, and the glows that sit on their ends. One draw call. */
import * as THREE from 'three';
import { SKY_GLSL } from '../env.ts';
import { fxMaterial, fxMesh, noiseVolume } from './util.ts';

/** COMET: white-hot head, flame, smoke; the pattern stands still in the air while the head runs away from it. JET: exhaust. GLOW: round, camera-facing. */
export const enum Streak { Comet, Jet, Glow }
const ROWS = 14;

const VERT = /* glsl */ `attribute vec4 aHead, aTail, aLook; uniform vec2 uFxSize; varying vec4 vK; varying vec4 vLook; varying vec2 vM; varying vec3 vW; varying float vZ; varying float vAx;
void main() {
  float kind = aTail.w, r = aHead.w; vLook = aLook; if (r <= 0.0 || aLook.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (kind > 1.5) { vec4 v = viewMatrix * vec4(aHead.xyz, 1.0); float s = max(r, -v.z * 3.0 / (projectionMatrix[1][1] * uFxSize.y)); vec2 q = vec2(position.x, position.y * 2.0 - 1.0); v.xy += q * s; v.z = min(v.z + min(r, 6.0), v.z * 0.5); vZ = -v.z; vM = q; vK = vec4(kind, r / s, r, 0.0); vW = aHead.xyz; vAx = 0.0; gl_Position = vZ < 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v; return; }
  float L = length(aTail.xyz), cap = kind < 0.5 ? 1.7 * r : 0.0, y = position.y * position.y, d = mix(-cap, L, y); vec3 T = aTail.xyz / L, p = aHead.xyz + T * d;
  float wd = max(d, 0.0), w = kind < 0.5 ? r * 1.7 + 0.30 * r * sqrt(wd / r) + aLook.y * 0.42 * pow(wd, 0.66) : r * (1.15 + aLook.y * wd / r * 0.42);
  vec3 e = normalize(cameraPosition - p), side = cross(T, e); float sl = length(side); side /= max(sl, 1e-3); vec4 v = viewMatrix * vec4(p + side * position.x * w, 1.0); vZ = -v.z; vW = p + side * position.x * w; vM = vec2(position.x * w, d); vK = vec4(kind, r, L, w); vAx = dot(vW, T);
  vLook.w *= smoothstep(6.0, 40.0 + 10.0 * r, vZ) * mix(1.0, 0.35, smoothstep(0.90, 1.0, abs(dot(T, e)))); gl_Position = vZ < 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v;
}`;
const FRAG = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; ${SKY_GLSL} float sq(float x) { return x * x; } uniform vec3 uSunDir, uSunColor; uniform float uFogDensity, uTime; varying vec4 vK; varying vec4 vLook; varying vec2 vM; varying vec3 vW; varying float vZ; varying float vAx;
void main() {
  float heat = vLook.x, smoke = vLook.y, seed = vLook.z, f = vLook.w, r = vK.y; vec3 L = vec3(0.0); float a = 0.0;
  if (vK.x > 1.5) { float q = length(vM); if (q > 1.0) discard; float g = exp(-q * q * 26.0) * 1.5 + pow(max(1.0 - q, 0.0), 4.0) * 0.42; vec3 c = smoke > 0.5 ? mix(vec3(0.42, 0.62, 1.0), vec3(1.0), g * 0.5) : mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.86, 0.64), clamp(g * heat, 0.0, 1.0)); L = c * g * heat * vK.y; }
  else if (vK.x > 0.5) { // jet
    float k = vM.y / vK.z, u = vM.x / vK.w, n = texture(uNoise, vec3(u * 0.35 + seed, vM.y / (r * 9.0) - uTime * 5.0, seed * 3.0)).r - 0.5, core = exp(-sq(vM.x / (r * (0.42 + 0.9 * k)))) * exp(-k * 5.0), s = vM.y / (r * 2.9), dia = pow(max(0.0, 1.0 - abs(fract(s) - 0.5) * 2.6 - abs(vM.x) / r), 1.5) * exp(-s * 0.55);
    float body = exp(-sq(u * (1.6 + n * 1.2)) * 1.6) * pow(max(1.0 - k, 0.0), 1.6) * (0.75 + n); L = (vec3(0.34, 0.50, 1.0) * body * 0.9 + mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.80, 0.62), 0.25) * core * 7.0 + vec3(0.9, 0.95, 1.0) * dia * 9.0) * heat * smoothstep(1.0, 0.8, abs(u)); }
  else {
    float d = vM.y, u = vM.x, o = max(d, 0.0) / vK.z, k = max(max(d, 0.0) / (r * 24.0 * (0.5 + heat)), o * 0.95), w = vK.w; vec3 q = vec3(u / (r * 7.0) + seed * 5.0, vAx / (r * 26.0), seed * 9.0);
    float n = texture(uNoise, q).r - 0.5, n2 = texture(uNoise, q * vec3(3.1, 3.6, 1.0) + 0.3).g - 0.5, fw = r * (0.85 + 0.42 * sqrt(max(d, 0.0) / r));
    if (d < 0.0) { float c = length(vec2(u, d * 0.85)) / (r * 1.45); L = mix(vec3(1.0, 0.45, 0.14), vec3(1.0, 0.92, 0.80), smoothstep(0.9, 0.2, c)) * (exp(-c * c * 3.0) * 16.0) * heat; }
    else {
      float e = abs(u) / fw + (n * 1.3 + n2 * 0.8) * smoothstep(0.0, 6.0 * r, d), body = (1.0 - smoothstep(0.15, 1.0, e + o * o * 0.8)) * smoothstep(1.0, 0.6, o), t = k + n * 0.55 + n2 * 0.3; vec3 c = mix(mix(vec3(1.0, 0.86, 0.62), vec3(1.0, 0.42, 0.10), smoothstep(0.0, 0.28, t)), vec3(0.62, 0.075, 0.012), smoothstep(0.30, 1.0, t));
      L = c * body * heat * (13.0 * exp(-k * 3.6) + 1.5 * exp(-k * 1.1)) * max(0.24 + 2.0 * (n + 0.5) * (0.75 + 2.6 * n2), 0.0); a = body * 0.55 * exp(-k * 2.0) * min(heat, 1.0);
      if (smoke > 0.0) { // left hanging in the evening light
        vec3 q2 = vec3(u / (w * 1.9) + seed * 5.0, vAx / (w * 2.6 + r * 6.0), seed * 9.0 + uTime * 0.015); float m = texture(uNoise, vec3(u / 46.0 + seed * 5.0, vAx / 120.0, seed * 9.0 + uTime * 0.012)).r, m2 = texture(uNoise, vec3(u / 13.0, vAx / 31.0, seed * 4.0)).g;
        float den = smoothstep(2.0 * r, 16.0 * r, d) * (1.0 - smoothstep(0.30, 0.95, abs(u) / w + (m - 0.5) * 1.5 + (m2 - 0.5) * 0.4)) * pow(max(1.0 - o, 0.0), 0.75) * smoke, sa = den * 0.80; vec3 vd = normalize(vW - cameraPosition);
        float side = 0.5 + 0.5 * clamp((m - 0.45) * 3.0 + 0.4, -1.0, 1.0); vec3 sc = uSunColor * (0.035 + 0.11 * side + 0.45 * pow(max(dot(vd, uSunDir), 0.0), 6.0) * (1.0 - den * 0.5)) + vec3(0.045, 0.055, 0.10) * (0.5 + m2) + vec3(1.0, 0.30, 0.06) * exp(-d / (r * 34.0)) * 1.6 * heat; sc = rudFog(sc, vW, cameraPosition, uFogDensity);
        L = L + sc * sa * (1.0 - a); a = a + sa * (1.0 - a); }
    }
  }
  float s = rudSoft(vZ, vK.x > 1.5 ? clamp(vK.z * 0.6, 0.2, 5.0) : 5.0) * f; gl_FragColor = vec4(L * s, a * s); if (max(gl_FragColor.r + gl_FragColor.b, gl_FragColor.a) < 0.002) discard;
}`;

export class Trails {
  readonly mesh: THREE.Mesh; count = 0;
  private a: THREE.InstancedBufferAttribute[]; private g = new THREE.InstancedBufferGeometry();
  constructor(readonly max: number, renderOrder = 38) {
    const pos: number[] = [], idx: number[] = []; for (let i = 0; i <= ROWS; i++) { pos.push(-1, i / ROWS, 0, 1, i / ROWS, 0); if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
    this.g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); this.g.setIndex(idx); this.a = ['aHead', 'aTail', 'aLook'].map((n) => { const b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); b.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute(n, b); return b; });
    this.mesh = fxMesh(this.g, fxMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uNoise: { value: noiseVolume() } } }), renderOrder); this.g.instanceCount = 1;
  }
  begin(): void { this.count = 0; }
  /** (tx, ty, tz) points from the head to the end of the tail. smoke: COMET 0..1 how much is left behind, JET how fast it flares, GLOW > 0.5 = blue. */
  add(kind: Streak, x: number, y: number, z: number, r: number, tx: number, ty: number, tz: number, heat: number, smoke: number, seed: number, fade = 1): void {
    if (this.count >= this.max || fade <= 0.003 || r <= 0) return; const i = this.count++ * 4, [h, t, l] = this.a, H = h.array as Float32Array, T = t.array as Float32Array, L = l.array as Float32Array;
    H[i] = x; H[i + 1] = y; H[i + 2] = z; H[i + 3] = r; T[i] = tx; T[i + 1] = ty; T[i + 2] = tz; T[i + 3] = kind; L[i] = heat; L[i + 1] = smoke; L[i + 2] = seed; L[i + 3] = fade;
  }
  glow(x: number, y: number, z: number, r: number, heat: number, blue = 0, fade = 1): void { this.add(Streak.Glow, x, y, z, r, 0, 0, 1, heat, blue, 0, fade); }
  end(): void { this.mesh.visible = this.count > 0; this.g.instanceCount = Math.max(1, this.count); if (!this.count) return; for (const b of this.a) { b.clearUpdateRanges(); b.addUpdateRange(0, this.count * 4); b.needsUpdate = true; } }
}
