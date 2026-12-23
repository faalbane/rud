/**
 * The air of the real Earth: single scattering (Rayleigh, aerosol, ozone) and a floor for light that was scattered twice, added up into one small picture of
 * the whole view (azimuth from the sun, height over the edge of the world) whenever the ship or the sun has moved. One read of it per pixel paints the blue
 * line of the limb, the orange of the terminator and the veil over everything far away, from 19,000 km up down to the street.
 */
import * as THREE from 'three';

/** For whoever reads the picture: uv of a direction. az = angle from the sun around the vertical, el = angle above the geometric horizon. */
export const AIR_AT = /* glsl */ `
const float A_MAX = 1.7;
vec2 airAt(float az, float el) { float t = pow(clamp(abs(el) / A_MAX, 0.0, 1.0), 0.3333333); return vec2(sqrt(clamp(az / 3.14159265, 0.0, 1.0)), 0.5 + (el >= 0.0 ? 0.5 : -0.5) * mix(0.007, 0.996, t)); }
`;
/** Vertical optical depth of clear air with a little haze, and what is left of the sun after it. m = cosine of its angle from the vertical. */
export const SUNLIGHT_GLSL = /* glsl */ `
const vec3 TAU = vec3(0.056, 0.122, 0.270);
/** Air mass along a ray (Rozenberg): 1 straight up, 40 at the horizon. */
float airMass(float m) { m = max(m, 0.0); return 1.0 / (m + 0.025 * exp(-11.0 * m)); }
/** Share of the sun that arrives where it stands m above the horizon; lift = sine of how far below the horizon one still sees it from up there. */
vec3 sunlight(float m, float lift) { float s = m + lift; return exp(-TAU * airMass(s) * (1.0 - lift * 6.0)) * smoothstep(-0.012, 0.010, s); }
`;
// pc_fragColor is three's own name for the output: the engine turns every gl_FragColor in the scene into ten coded bits, and these are plain numbers
const FRAG = /* glsl */ `varying vec2 vUv; uniform float uAlt; uniform vec2 uSunEl; uniform int uSteps; // km; sine and cosine of the sun's height at the camera; a number the compiler does not know, or it writes the loop out forty times
#define ER 6371.0
const vec3 BR = vec3(4.8, 12.2, 28.0) * 1e-3, BO = vec3(0.5, 1.0, 0.085) * 0.6e-3; const float BM = 6.0e-3, HR = 9.5, HM = 1.6, TOP = 100.0, A_MAX = 1.7; // a tenth thicker and a shade greener than the books: that is how it photographs
/** Air mass from height h along cosine c (Schueler's fit of the Chapman function). */
float chap(float H, float h, float c) {
  float X = ER / H, a = h / H, s = sqrt(X + a); if (c >= 0.0) return s / (s * c + 1.0) * exp(-a);
  float x0 = sqrt(max(1.0 - c * c, 0.0)) * (X + a); return 2.0 * sqrt(x0) * exp(min(X - x0, 40.0)) - s / (1.0 - c * s) * exp(-a);
}
vec3 depth(float h, float c) {
  float r = (ER + h) / (ER + 25.0), s2 = r * r * (1.0 - c * c), oz = s2 < 1.0 ? (c < 0.0 && h > 25.0 ? 2.0 : 1.0) / sqrt(1.0 - s2 + 2e-3) : 0.0; if (h > 25.0 && c >= 0.0) oz = 0.0;
  return BR * HR * chap(HR, h, c) + vec3(BM * 1.1 * HM * chap(HM, h, c)) + BO * 15.0 * oz;
}
void main() {
  float az = 3.14159265 * vUv.x * vUv.x, t = (vUv.y - 0.5) * 2.0, a = clamp((abs(t) - 0.007) / 0.989, 0.0, 1.0), e = sign(t) * A_MAX * a * a * a, ro = ER + uAlt;
  float el = clamp(e - acos(ER / ro), -1.5707, 1.5707), b = ro * sin(el), dt = b * b - (uAlt - TOP) * (2.0 * ER + uAlt + TOP), dg = b * b - uAlt * (2.0 * ER + uAlt);
  vec3 d = vec3(cos(el), sin(el), 0.0), sun = vec3(uSunEl.y * cos(az), uSunEl.x, uSunEl.y * sin(az)); pc_fragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (dt <= 0.0) return; float t0 = max(0.0, -b - sqrt(dt)), t1 = -b + sqrt(dt); if (t < 0.0 && b < 0.0) t1 = -b - sqrt(max(dg, 0.0)); if (t1 <= t0) return;
  float ds = (t1 - t0) / float(uSteps), mu = dot(d, sun), pr = 0.0597 * (1.0 + mu * mu), g = 0.76, pm = 0.0796 * 1.5 * (1.0 - g * g) / (2.0 + g * g) * (1.0 + mu * mu) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  vec3 view = vec3(0.0), L = vec3(0.0);
  for (int i = 0; i < uSteps; i++) {
    vec3 p = vec3(0.0, ro, 0.0) + d * (t0 + (float(i) + 0.5) * ds); float r = length(p), h = max(r - ER, 0.0), c = dot(p, sun) / r, dr = exp(-h / HR), dm = exp(-h / HM);
    vec3 ext = BR * dr + vec3(BM * 1.1 * dm) + BO * max(0.0, 1.0 - abs(h - 25.0) / 15.0), seen = exp(-view - ext * ds * 0.5), sunny = exp(-depth(h, c)), T = seen * sunny; view += ext * ds;
    float day = smoothstep(-0.20, 0.25, c); vec3 twice = mix(vec3(0.004, 0.007, 0.010), vec3(0.10, 0.115, 0.13), 1.0 - exp(-view.g * 1.5)) * day * seen * sqrt(sunny) * vec3(1.05, 1.12, 1.25); // light scattered more than once: little in thin air, most of it where the eye looks through hundreds of kilometres
    L += ds * ((BR * dr * pr + vec3(BM * dm * pm)) * T + (BR * dr + vec3(BM * dm)) * twice);
  }
  pc_fragColor = vec4(L, dot(exp(-view), vec3(0.3, 0.45, 0.25)));
}`;

/** The same sum in numbers, for one direction: light scattered into the way from km high along the angle el (above the horizontal), az away from the sun, whose height has the sine sun. */
export function scattered(km: number, sun: number, az: number, el: number, out: THREE.Vector3): THREE.Vector3 {
  const ER = 6371, BR = [4.8e-3, 12.2e-3, 28e-3], BO = [0.3e-3, 0.6e-3, 0.051e-3], BM = 6e-3, HR = 9.5, HM = 1.6, TOP = 100, ro = ER + km, b = ro * Math.sin(el), dt = b * b - (km - TOP) * (2 * ER + km + TOP), dg = b * b - km * (2 * ER + km); out.set(0, 0, 0); if (dt <= 0) return out;
  const t0 = Math.max(0, -b - Math.sqrt(dt)); let t1 = -b + Math.sqrt(dt); if (b < 0 && dg > 0) t1 = -b - Math.sqrt(dg); if (t1 <= t0) return out;
  const chap = (H: number, h: number, c: number): number => { const X = ER / H, a = h / H, s = Math.sqrt(X + a); if (c >= 0) return s / (s * c + 1) * Math.exp(-a); const x0 = Math.sqrt(Math.max(1 - c * c, 0)) * (X + a); return 2 * Math.sqrt(x0) * Math.exp(Math.min(X - x0, 40)) - s / (1 - c * s) * Math.exp(-a); };
  const N = 16, ds = (t1 - t0) / N, cs = Math.sqrt(Math.max(0, 1 - sun * sun)), dx = Math.cos(el), dy = Math.sin(el), mu = dx * cs * Math.cos(az) + dy * sun, g = 0.76, pr = 0.0597 * (1 + mu * mu), pm = 0.0796 * 1.5 * (1 - g * g) / (2 + g * g) * (1 + mu * mu) / Math.pow(1 + g * g - 2 * g * mu, 1.5), view = [0, 0, 0], L = [0, 0, 0], two = [1.05, 1.12, 1.25];
  for (let i = 0; i < N; i++) {
    const t = t0 + (i + 0.5) * ds, x = dx * t, y = ro + dy * t, r = Math.hypot(x, y), h = Math.max(r - ER, 0), c = (x * cs * Math.cos(az) + y * sun) / r, dr = Math.exp(-h / HR), dm = Math.exp(-h / HM), day = Math.min(1, Math.max(0, (c + 0.2) / 0.45)), far = 1 - Math.exp(-view[1] * 1.5), q = (ER + h) / (ER + 25), s2 = q * q * (1 - c * c), oz = h > 25 && c >= 0 ? 0 : s2 < 1 ? (c < 0 && h > 25 ? 2 : 1) / Math.sqrt(1 - s2 + 2e-3) : 0;
    for (let k = 0; k < 3; k++) {
      const ext = BR[k] * dr + BM * 1.1 * dm + BO[k] * Math.max(0, 1 - Math.abs(h - 25) / 15), seen = Math.exp(-view[k] - ext * ds * 0.5), sunny = Math.exp(-(BR[k] * HR * chap(HR, h, c) + BM * 1.1 * HM * chap(HM, h, c) + BO[k] * 15 * oz)), twice = ([0.004, 0.007, 0.010][k] * (1 - far) + [0.10, 0.115, 0.13][k] * far) * day * day * (3 - 2 * day) * seen * Math.sqrt(sunny) * two[k];
      view[k] += ext * ds; L[k] += ds * ((BR[k] * dr * pr + BM * dm * pm) * seen * sunny + (BR[k] * dr + BM * dm) * twice);
    }
  }
  return out.set(L[0], L[1], L[2]);
}

export const triangle = (z = 0): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, z, 3, -1, z, -1, 3, z]), 3)); return g; };
export class Air {
  readonly target = new THREE.WebGLRenderTarget(192, 192, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  private mat = new THREE.ShaderMaterial({ name: 'air', uniforms: { uAlt: { value: 400 }, uSunEl: { value: new THREE.Vector2() }, uSteps: { value: 40 } }, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG });
  /** Also hangs, invisible, under the module's object, so that whoever builds programs ahead of time finds it. */
  readonly mesh = new THREE.Mesh(triangle(), this.mat); private scene = new THREE.Scene(); private cam = new THREE.Camera(); private km = -1; private sun = 9;
  constructor() { this.mesh.frustumCulled = false; const m = new THREE.Mesh(this.mesh.geometry, this.mat); m.frustumCulled = false; this.scene.add(m); this.mesh.visible = false; }
  /** km = height of the camera, sun = sine of the sun's height there. */
  update(r: THREE.WebGLRenderer, km: number, sun: number): void {
    km = Math.max(km, 0.05); if (Math.abs(km / this.km - 1) < 0.003 && Math.abs(sun - this.sun) < 0.0006) return;
    this.km = km; this.sun = sun; this.mat.uniforms.uAlt.value = km; this.mat.uniforms.uSunEl.value.set(sun, Math.sqrt(Math.max(0, 1 - sun * sun)));
    const old = r.getRenderTarget(); r.setRenderTarget(this.target); r.render(this.scene, this.cam); r.setRenderTarget(old);
  }
}
