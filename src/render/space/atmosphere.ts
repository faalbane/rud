/**
 * Single-scattering atmosphere (Rayleigh + Mie + ozone) evaluated into a small sky-view table whenever altitude or sun move:
 * u = azimuth from the sun, v = elevation from the geometric horizon (cubic, so the thin limb gets a third of the rows).
 */
import * as THREE from 'three';
import { screenTriangle } from './util.ts';

export const EARTH_R = 6371;

/** Shared by the table pass and everything that looks into it. Units: km. */
export const ATMO_GLSL = /* glsl */ `
#define ER ${EARTH_R.toFixed(1)}
const float ATOP = 110.0; const float EMAX = 1.7;
float skyV(float e) { float t = pow(clamp(abs(e) / EMAX, 0.0, 1.0), 1.0 / 3.0); return e >= 0.0 ? 0.5 + 0.5 * mix(0.008, 0.996, t) : 0.5 - 0.5 * mix(0.008, 0.996, t); }
/** Elevation above the horizon of a unit direction seen from altitude alt (km). */
float horizonDip(float alt) { return acos(ER / (ER + alt)); }
`;

const FRAG = /* glsl */ `${ATMO_GLSL}
varying vec2 vUv; uniform float uAlt; uniform vec2 uSunEl; // sin, cos of the sun's elevation at the ship
const vec3 BR = vec3(5.8, 13.5, 33.1) * 1e-3; const float BM = 8.5e-3; const vec3 BO = vec3(0.65, 1.88, 0.085) * 0.45e-3;
const float HR = 8.4, HM = 1.6;
/** Schueler's Chapman function approximation: air mass from altitude h along cosine c. */
float chap(float H, float h, float c) {
  float X = ER / H, a = h / H, s = sqrt(X + a);
  if (c >= 0.0) return s / (s * c + 1.0) * exp(-a);
  float x0 = sqrt(max(1.0 - c * c, 0.0)) * (X + a); return 2.0 * sqrt(x0) * exp(min(X - x0, 40.0)) - s / (1.0 - c * s) * exp(-a);
}
float shell(float h, float c) { float k = (ER + h) / (ER + 25.0), s2 = k * k * (1.0 - c * c); return s2 >= 1.0 ? 0.0 : 1.0 / sqrt(1.0 - s2 + 1e-4); }
vec3 od(float h, float c) {
  float oz = h < 25.0 ? shell(h, c) : 0.0;
  if (c < 0.0) { float ht = (ER + h) * sqrt(1.0 - c * c) - ER; if (ht < 25.0 && h >= 25.0) oz = 2.0 * shell(ht, 0.0); }
  return BR * HR * chap(HR, h, c) + vec3(BM * 1.1 * HM * chap(HM, h, c)) + BO * 15.0 * oz;
}
void main() {
  float az = 3.14159265 * vUv.x * vUv.x, t = (vUv.y - 0.5) * 2.0, a = clamp((abs(t) - 0.008) / 0.988, 0.0, 1.0), e = sign(t) * EMAX * a * a * a;
  float el = clamp(e - horizonDip(uAlt), -1.5707, 1.5707); vec3 d = vec3(cos(el), sin(el), 0.0), sun = vec3(uSunEl.y * cos(az), uSunEl.x, uSunEl.y * sin(az));
  float ro = ER + uAlt, b = ro * d.y, top = ER + ATOP;
  float dt = b * b - (ro * ro - top * top), dg = b * b - uAlt * (2.0 * ER + uAlt);
  if (dt <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float t0 = max(0.0, -b - sqrt(dt)), t1 = -b + sqrt(dt); if (t < 0.0 && b < 0.0) t1 = -b - sqrt(max(dg, 0.0));
  if (t1 <= t0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  const int N = 44; float ds = (t1 - t0) / float(N); vec3 view = vec3(0.0), L = vec3(0.0);
  float mu = dot(d, sun), pr = 0.0597 * (1.0 + mu * mu), g = 0.78, pm = 0.0796 * 1.5 * (1.0 - g * g) / (2.0 + g * g) * (1.0 + mu * mu) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  for (int i = 0; i < N; i++) {
    float s = t0 + (float(i) + 0.5) * ds; vec3 p = vec3(0.0, ro, 0.0) + d * s; float r = length(p), h = max(r - ER, 0.0);
    float dr = exp(-h / HR), dm = exp(-h / HM), oz = max(0.0, 1.0 - abs(h - 25.0) / 15.0); vec3 ext = BR * dr + vec3(BM * 1.1 * dm) + BO * oz;
    vec3 half_ = view + ext * ds * 0.5; vec3 T = exp(-half_ - od(h, dot(p, sun) / r)); view += ext * ds;
    // second term: a crude isotropic multiple-scattering floor that keeps the blue hour blue
    float day = smoothstep(-0.22, 0.12, dot(p, sun) / r); vec3 ms = vec3(0.10, 0.21, 0.36) * day * day * 0.035 * exp(-half_);
    L += ds * ((BR * dr * pr + vec3(BM * dm * pm)) * T + (BR * dr + vec3(BM * dm)) * ms);
  }
  gl_FragColor = vec4(L * 13.0, dot(exp(-view), vec3(0.3, 0.45, 0.25)));
}`;

export class Atmosphere {
  readonly target = new THREE.WebGLRenderTarget(192, 160, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  private mat = new THREE.ShaderMaterial({ uniforms: { uAlt: { value: 400 }, uSunEl: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG });
  private scene = new THREE.Scene(); private cam = new THREE.Camera(); private alt = -1; private sun = 9;
  constructor() { const m = new THREE.Mesh(screenTriangle(), this.mat); m.frustumCulled = false; this.scene.add(m); }
  /** Re-integrates only when something moved visibly. */
  update(r: THREE.WebGLRenderer, alt: number, sunEl: number): void {
    if (Math.abs(alt / this.alt - 1) < 0.004 && Math.abs(sunEl - this.sun) < 0.0007) return;
    this.alt = alt; this.sun = sunEl; this.mat.uniforms.uAlt.value = alt; this.mat.uniforms.uSunEl.value.set(Math.sin(sunEl), Math.cos(sunEl));
    this.draw(r);
  }
  /** Compile and run the pass once, unless it has been. */
  prime(r: THREE.WebGLRenderer): void { if (this.alt < 0) this.draw(r); }
  private draw(r: THREE.WebGLRenderer): void { const old = r.getRenderTarget(); r.setRenderTarget(this.target); r.render(this.scene, this.cam); r.setRenderTarget(old); }
  invalidate(): void { this.alt = -1; }
}
