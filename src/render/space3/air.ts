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
const FRAG = /* glsl */ `varying vec2 vUv; uniform float uAlt; uniform vec2 uSunEl; // km; sine and cosine of the sun's height at the camera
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
  const int N = 40; float ds = (t1 - t0) / float(N), mu = dot(d, sun), pr = 0.0597 * (1.0 + mu * mu), g = 0.76, pm = 0.0796 * 1.5 * (1.0 - g * g) / (2.0 + g * g) * (1.0 + mu * mu) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  vec3 view = vec3(0.0), L = vec3(0.0);
  for (int i = 0; i < N; i++) {
    vec3 p = vec3(0.0, ro, 0.0) + d * (t0 + (float(i) + 0.5) * ds); float r = length(p), h = max(r - ER, 0.0), c = dot(p, sun) / r, dr = exp(-h / HR), dm = exp(-h / HM);
    vec3 ext = BR * dr + vec3(BM * 1.1 * dm) + BO * max(0.0, 1.0 - abs(h - 25.0) / 15.0), seen = exp(-view - ext * ds * 0.5), sunny = exp(-depth(h, c)), T = seen * sunny; view += ext * ds;
    float day = smoothstep(-0.20, 0.25, c); vec3 twice = mix(vec3(0.004, 0.007, 0.010), vec3(0.10, 0.115, 0.13), 1.0 - exp(-view.g * 1.5)) * day * seen * sqrt(sunny) * vec3(1.05, 1.12, 1.25); // light scattered more than once: little in thin air, most of it where the eye looks through hundreds of kilometres
    L += ds * ((BR * dr * pr + vec3(BM * dm * pm)) * T + (BR * dr + vec3(BM * dm)) * twice);
  }
  pc_fragColor = vec4(L, dot(exp(-view), vec3(0.3, 0.45, 0.25)));
}`;

export const triangle = (): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); return g; };
export class Air {
  readonly target = new THREE.WebGLRenderTarget(192, 192, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  private mat = new THREE.ShaderMaterial({ name: 'air', uniforms: { uAlt: { value: 400 }, uSunEl: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG });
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
