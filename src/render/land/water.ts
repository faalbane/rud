/**
 * River, harbour and sea at y = -3: a round net that moves with the camera, swell in the vertices, four scales of waves in the picture. What is smaller than
 * a pixel becomes roughness, so the water is crisp at the quay and calm at the horizon, where it has the same colour as the sea of the space package.
 */
import * as THREE from 'three';
import { WATER_Y } from '../../config.ts';
import { rudMaterial } from '../light/index.ts';
import { GROUND, GROUND_GLSL } from './earth.ts';
import { FILTER_GLSL, LAND_FIELD_GLSL, NOT_YET_GLSL, RIM_GLSL } from './surface.ts';

const RINGS = 10, SPOKES = 128, HOOPS = 76;
const VERTEX = /* glsl */ `
uniform vec2 uEye; uniform float uNow, uHalf; varying vec3 vW; varying float vOpen;
${LAND_FIELD_GLSL}
void main() {
  vec2 p = clamp(position.xz + uEye, -uHalf, uHalf); float d = length(position.xz), y = 0.0; vOpen = smoothstep(14.0, 230.0, -shoreOf(landAt(p)));
  if (d < 420.0) { float k = (0.30 + 0.70 * vOpen) * smoothstep(420.0, 60.0, d); vec4 a = vec4(dot(p, vec2(0.61, 0.33)), dot(p, vec2(-0.21, 0.42)), dot(p, vec2(0.24, 0.13)), dot(p, vec2(0.10, -0.15))) + uNow * vec4(2.6, 2.1, 1.6, 1.3); y = dot(sin(a), vec4(0.030, 0.045, 0.085, 0.13)) * k; }
  vW = vec3(p.x, ${WATER_Y.toFixed(1)} + y, p.y); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAGMENT = /* glsl */ `
varying vec3 vW; varying float vOpen; uniform sampler2D tWave, tNoise; uniform vec4 uRing[${RINGS}]; uniform int uRings; uniform float uNow; uniform vec3 uDeep; uniform vec3 uQuay, uMurk;
uniform vec2 uMarch; uniform int uStrides; // the same number whole: Metal sees that the loop ends
${NOT_YET_GLSL}${FILTER_GLSL}${LAND_FIELD_GLSL}${GROUND_GLSL}${RIM_GLSL}
/** The town upside down in the water: along the mirrored line of sight over the map of heights (light/town.ts), further with every step. a = how much of it stands in the way of the sky. */
vec4 skyline(vec3 a, vec3 r, float soft, float s) {
  float across = max(length(r.xz), 1e-3), up = r.y / across; vec2 d = r.xz / across; vec4 c = vec4(0.0); vec3 n = vec3(-d.x, 0.0, -d.y), sky = rudSH(n) * 0.10, sun = uSunColor * max(dot(n, uSunDir), 0.0) * 0.11, lamps = vec3(0.30, 0.25, 0.19) * uAir.z;
  for (int i = 0; i < uStrides; i++) {
    vec2 p = a.xz + d * s, q = p * uVolA.xz + uVolB.xz; if (c.a > 0.97 || max(abs(q.x - 0.5), abs(q.y - 0.5)) > 0.5) break;
    vec4 h = textureLod(tTown, q, 0.0); float y = a.y + up * s, w = 0.6 + s * soft, k = smoothstep(-w, w, h.b - y) * smoothstep(1.0, 4.0, h.b); if (h.b > 21.0 && h.b < 48.0) k *= mix(1.0, smoothstep(h.b - 9.0, h.b - 7.0, y), step(shoreOf(landAt(p)), 0.0)); // a bridge has air under it
    if (k > 0.004) { vec4 e = textureLod(tNoise, p / 83.0, 2.5), g = textureLod(tNoise, vec2(p.x + p.y, p.y - p.x) / 23.0 + y / 160.0, 3.5); c += (1.0 - c.a) * k * vec4((sky + sun * smoothstep(-2.0, 2.0, y - h.r)) * (0.4 + 1.2 * e.r) + lamps * mix(mix(vec3(1.45, 0.90, 0.48), vec3(0.62, 0.98, 1.50), smoothstep(0.45, 0.6, e.b)), vec3(1.7, 0.35, 0.8), smoothstep(0.62, 0.72, e.a)) * (0.12 + 1.15 * smoothstep(0.50, 0.80, g.r) * smoothstep(0.35, 0.70, e.g)), 1.0); } s *= uMarch.y; }
  return c;
}
void main() {
  vec3 E = cameraPosition - vW; float dist = length(E); vec3 V = E / dist; vec2 p = vW.xz, dx = dFdx(p), dy = dFdy(p); float t = uNow, f = max(length(dx), length(dy)), fine = min(length(dx), length(dy)); vec4 l = landAt(p); float off = -shoreOf(l), town = smoothstep(0.3, 0.7, l.b), line = beyond(p, 255.0), out_ = smoothstep(-300.0 - max(600.0 * uRim.w, 800.0 * smoothstep(120.0, 700.0, cameraPosition.y)), -20.0, line + outward(p) - max(abs(p.x), abs(p.y))); // from high up both seas are in one picture: there they need a long way to become each other
  if (line > 0.0) discard; // from the ragged line on the Earth's own sea, and its own coast
  if (notYet(p * (1.0 + 0.0011 * max(off, 0.0) * (1.0 - town)))) discard; // the open sea comes last: until then the one in the picture does better
  // slopes of the waves: swell, chop, ripples, each on its own way; the parts below a pixel are gone from the pictures and come back as roughness
  mat2 m1 = mat2(0.819, 0.574, -0.574, 0.819), m3 = mat2(0.35, -0.937, 0.937, 0.35); vec2 g1 = m1 * p, g3 = m3 * p; vec4 G = texture2D(tNoise, g3 / vec2(1500.0, 420.0) + t * 0.0004), g = texture2D(tNoise, p / 330.0 - t * 0.0011); float big = G.r * 0.7 + g.g * 0.5, slick = smoothstep(0.54, 0.70, G.g * 0.75 + g.r * 0.3) * (1.0 - 0.6 * vOpen); // gusts, and the smooth streaks between them
  vec4 A = texture2D(tWave, g1 / 171.0 + vec2(-0.031, -0.018) * t * 0.6), B = texture2D(tWave, p / 47.0 + vec2(-0.055, -0.041) * t), C = vec4(0.5), D = C, see = clamp(1.35 - f / vec4(22.0, 6.5, 2.0, 0.55), 0.0, 1.0); if (see.z > 0.0) C = textureGrad(tWave, g3 / 13.7 + vec2(0.071, -0.105) * t, m3 * dx / 13.7, m3 * dy / 13.7); if (see.w > 0.0) D = textureGrad(tWave, g1 / 3.9 + vec2(-0.20, -0.13) * t, m1 * dx / 3.9, m1 * dy / 3.9);
  vec4 amp = vec4(0.13, 0.20, 0.21, 0.16) * mix(vec4(0.45, 0.60, 0.80, 0.9), vec4(1.0), vOpen) * (0.50 + 0.85 * big) * (1.0 - vec4(0.15, 0.45, 0.70, 0.80) * slick); amp *= 1.0 - 0.45 * out_;
  vec2 a = (A.rg * 2.0 - 1.0) * amp.x, b = (B.rg * 2.0 - 1.0) * amp.y, c = (C.rg * 2.0 - 1.0) * amp.z, e = (D.rg * 2.0 - 1.0) * amp.w; a = vec2(a.x * 0.819 + a.y * 0.574, -a.x * 0.574 + a.y * 0.819); c = vec2(c.x * 0.35 - c.y * 0.937, c.x * 0.937 + c.y * 0.35) * vec2(1.0, 1.0); vec2 s = a + b + c + e;
  float lost = dot(amp * amp * 0.17, 1.0 - see * see) + 0.0006, foam = 0.0;
  // rings of whatever fell in: a packet of waves running outwards, its crests faster than the packet
  for (int i = 0; i < uRings; i++) { vec4 r = uRing[i]; float age = t - r.z; if (age > 11.0 || age < 0.0) continue; vec2 v = p - r.xy; float q = length(v), front = 1.5 + age * (5.0 + 2.0 * r.w), w = 1.6 + age * 1.5, k = exp(-pow((q - front) / w, 2.0)) * r.w * exp(-age * 0.36), ph = (q - front * 1.7) * 6.2831 / (1.4 + 0.42 * age); if (k < 0.004) continue; s += v / max(q, 0.1) * cos(ph) * k * 0.62 * clamp(1.5 - f / (0.5 + 0.15 * age), 0.0, 1.0); lost += k * k * 0.02; float net = C.a * 0.6 + B.a * 0.4; foam = max(foam, max(0.85 * smoothstep(0.30, 1.05, k * (0.45 + 1.1 * net)), min(r.w, 1.0) * smoothstep(front * 0.95 + 1.0, front * 0.2, q) * exp(-age * 0.55) * smoothstep(0.20 + 0.10 * min(age, 4.0), 0.55 + 0.10 * min(age, 4.0), net))); } // foam is a net with holes that grow, not a plate
  vec3 N = normalize(vec3(-s.x, 1.0, -s.y)); float rough = clamp(sqrt(sqrt(lost) * 0.9), 0.10, 0.42), nv = max(dot(N, V), 0.02); vec3 R = reflect(-V, N); R.y = abs(R.y) + sqrt(lost) * 0.42; R = normalize(R); // facets that lean towards us show more of the higher sky
  float sg = sqrt(lost), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * pow(sg, 1.5)), sun_ = rudShadow(vW, vec3(0.0, 1.0, 0.0)); vec2 open = rudOpen(vW, vec3(0.0, 1.0, 0.0)); vec3 up = rudSH(vec3(0.0, 1.0, 0.0)) * mix(open.r, 1.0, 0.25), sun = uSunColor * sun_ * max(uSunDir.y, 0.0);
  // what comes up from below: the colour of deep water, the ground where it is shallow
  float deep = max(off, 0.0) * 0.20 + 0.05 + town * 4.0; vec3 through = exp(-uMurk * deep * (1.0 + 1.0 / max(V.y, 0.3))), bed = mix(vec3(0.24, 0.20, 0.14), vec3(0.10, 0.10, 0.07), town), body = uDeep * (0.80 + 0.45 * big) * mix(vec3(1.0), vec3(1.55, 1.40, 1.08), smoothstep(110.0, 5.0, off) * (0.6 + 0.8 * g.g)); // stirred up mud along the shore
  float face = clamp(dot(s, V.xz) / max(V.y, 0.35), -0.6, 0.9) * (1.0 - out_); body = mix(body * (1.0 + 1.1 * face), vec3(0.010, 0.030, 0.040), out_ * 0.8); // a wave that leans towards us shows its inside, one that leans away the sky
  vec3 col = (mix(body, bed, through) + vec3(0.004, 0.018, 0.014) * smoothstep(0.5, 0.95, B.b * 0.6 + A.b * 0.4) * vOpen) * (up + sun) * 0.3183;
  vec3 refl; if (uMarch.x < 0.5) refl = rudReflect(vW, R, rough); else { float by = uStreet.w * smoothstep(75.0, 40.0, length(vW - uStreet.xyz)); vec4 c = F > 0.04 && by < 1.0 ? skyline(vW, R, 0.02 + 0.45 * sg, 8.0) * smoothstep(0.04, 0.09, F) * (1.0 - by) : vec4(0.0); refl = rudMirror(vW, R, rough, vec4(1.4, 0.0, 0.0, 0.0)) * (1.0 - c.a) + c.rgb; }
  // the quay stands upside down in the water
  if (town > 0.05 && off < 40.0 && off > -1.0) { vec2 g = vec2(shoreOf(landAt(p + vec2(3.0, 0.0))) - shoreOf(landAt(p - vec2(3.0, 0.0))), shoreOf(landAt(p + vec2(0.0, 3.0))) - shoreOf(landAt(p - vec2(0.0, 3.0)))) / 6.0; float to = dot(R.xz, g), h = max(off, 0.05) * R.y / max(to, 1e-3), k = town * smoothstep(0.05, 0.2, to) * smoothstep(3.5, 3.0, h) * smoothstep(40.0, 20.0, off); vec2 n = -normalize(g + 1e-5); refl = mix(refl, uQuay * 0.3183 * mix(0.45, 1.0, smoothstep(0.2, 1.2, h)) * (uSunColor * max(dot(vec3(n.x, 0.0, n.y), uSunDir), 0.0) + rudSH(vec3(n.x, 0.0, n.y))), k); }
  col = mix(col, refl, F); vec3 H = normalize(V + uSunDir); float nl = max(dot(N, uSunDir), 0.0); col += uSunColor * sun_ * nl * min(rudGgx(rough, max(dot(N, H), 0.0), nl, nv), 90.0) * (0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0));
  if (out_ > 0.0) { // before it the very sum that sea is made of (space3/earth.ts), or the path of the sun would break there; the satellite picture is a fifth of its colour
    rudGroundPx = f; vec4 there = rudGroundAt(p); vec3 g = mix(there.rgb, vec3(0.018, 0.032, 0.040), uRim.w > 0.5 ? 0.0 : smoothstep(-60.0, 5.0, there.a)) /* land in the picture that is water here must not shimmer through */, day = uSunColor * max(uSunDir.y, 0.0) + rudSH(vec3(0.0, 1.0, 0.0)), r = reflect(-V, vec3(0.0, 1.0, 0.0)), h = normalize(uSunDir + V); float c = max(V.y, 0.0), n = max(h.y, 1e-3), w = min(exp((1.0 - 1.0 / (n * n)) / 0.031) / (0.0974 * 4.0 * max(c, 0.10) * n * n * n * n), 40.0) * (0.02 + 0.98 * pow(1.0 - max(dot(h, V), 0.0), 5.0));
    vec3 sea = mix(vec3(0.0089, 0.0280, 0.0396), vec3(0.0084, 0.0258, 0.0354) + 0.072 * g, uGroundK.x) * day * 0.3183 + rudSky(normalize(r + vec3(0.0, 0.06, 0.0))) * (0.02 + 0.98 * pow(1.0 - c, 5.0) * 0.6) + uSunColor * w / (1.0 + w * uSunColor.g);
    col = mix(col, uRim.w > 0.5 && there.a > 0.0 ? bare(g) * day * 0.3183 : sea, out_); } // the channel in the ice freezes over again

  // foam: it laps at walls, runs up beaches in lines, breaks off crests in a wind
  float lace = B.a * 0.45 + C.a * 0.55, surf = 0.0; { float w = off + (big - 0.6) * 9.0, x = w * 0.42 + t * 0.55; surf = uLand.w * (1.0 - town) * smoothstep(13.0, 1.0, w) * smoothstep(0.35, 0.95, sin(x) * 0.6 + 0.55 * lace + 0.15) * (0.35 + 0.65 * vOpen + 0.3 * smoothstep(3.0, 0.0, w)); surf = max(surf, (1.0 - town) * smoothstep(1.6, 0.2, off + 0.7 * sin(t * 0.7 + big * 20.0)) * mix(0.22, 0.8, uLand.w)); surf = max(surf, town * smoothstep(0.30 + 0.75 * lace, 0.05, off) * 0.42); }
  float caps = vOpen * smoothstep(0.80, 1.0, B.a * 0.5 + A.b * 0.35 + 0.35 * big - 0.05); foam = clamp((max(max(foam, surf), caps * 0.8)) * smoothstep(0.30, 0.62, lace + 0.25 * surf + 0.3 * foam), 0.0, 1.0) * (1.0 - out_);
  col = mix(col, mix(vec3(0.72, 0.75, 0.76), vec3(0.56, 0.50, 0.42), town) * 0.3183 * (up + uSunColor * sun_ * nl), foam * 0.92); // between quays it is thin and dirty
  gl_FragColor = vec4(rudFog(col, vW, cameraPosition, 1.0), mix(1.0, 0.35 + foam * 0.65, smoothstep(700.0, 260.0, dist)));
}`;

/** Colour of deep water (linear albedo), and how fast each colour is lost in it, per metre. */
const BODY: Record<string, readonly number[]> = {
  sea: [0.011, 0.036, 0.050, 0.62, 0.20, 0.17], losangeles: [0.016, 0.042, 0.054, 0.70, 0.26, 0.22], newyork: [0.017, 0.033, 0.048, 1.5, 0.95, 1.0], tokyo: [0.022, 0.042, 0.048, 1.4, 0.85, 0.95], paris: [0.040, 0.050, 0.034, 1.7, 1.2, 1.6], cern: [0.020, 0.044, 0.050, 0.9, 0.40, 0.40],
};

export class Water {
  readonly mesh: THREE.Mesh; private readonly rings = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -99, 0)); private next = 0;
  private readonly u = { uEye: { value: new THREE.Vector2() }, uHalf: { value: 1587 }, uRing: { value: this.rings }, uRings: { value: 0 }, uDeep: { value: new THREE.Vector3(0.012, 0.032, 0.040) }, uQuay: { value: new THREE.Vector3(0.30, 0.28, 0.25) }, uMurk: { value: new THREE.Vector3() }, uMarch: { value: new THREE.Vector2() }, uStrides: { value: 0 } };
  /** steps: how finely the town is looked up that is reflected in the water; 0 = only as dark or bright. */
  constructor(uniforms: Record<string, THREE.IUniform>, steps: number) {
    if (steps) this.u.uMarch.value.set(steps, Math.pow(80, 1 / steps)); this.u.uStrides.value = steps;
    const pos: number[] = [0, 0, 0], idx: number[] = [], R = (k: number) => 0.9 * (Math.exp((k / HOOPS) * Math.log(5200 / 0.9 + 1)) - 1) + k * 0.25;
    for (let k = 1; k <= HOOPS; k++) for (let i = 0; i < SPOKES; i++) { const a = ((i + (k & 1) * 0.5) / SPOKES) * 2 * Math.PI; pos.push(Math.cos(a) * R(k), 0, Math.sin(a) * R(k)); }
    for (let n = 0; n < SPOKES * 2; n++) { const i = n % SPOKES; idx.push(0, 1 + ((i + 1) % SPOKES), 1 + i); for (let k = 1; k < HOOPS; k++) { const a = 1 + (k - 1) * SPOKES, b = a + SPOKES, j = (i + 1) % SPOKES; if (k & 1) idx.push(a + i, b + j, b + i + (0), a + i, a + j, b + j); else idx.push(a + i, a + j, b + i, a + j, b + j, b + i); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, rudMaterial({ name: 'water', vertex: VERTEX, fragment: FRAGMENT, uniforms: { ...GROUND, ...uniforms, ...this.u }, rest: { side: THREE.DoubleSide } })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.name = 'land water'; this.mesh.onBeforeRender = (_r, _s, c) => this.sector(c as THREE.PerspectiveCamera);
  }
  place(id: string, half: number, style: number): void {
    const [r, g, b, x, y, z] = BODY[id] ?? BODY.sea; this.u.uDeep.value.set(r, g, b); this.u.uMurk.value.set(x, y, z);
    this.u.uHalf.value = half; this.u.uQuay.value.set(0.30, 0.28, 0.25).multiplyScalar(style === 1 ? 1.1 : 0.95); this.reset();
  }
  update(eye: THREE.Vector3): void { this.u.uEye.value.set(eye.x, eye.z); }
  /** Only the spokes in view: the net lies around the camera, and its lens is a cone. Every camera that stands elsewhere (mirrors) gets all of them. The buffer goes round twice, so one stretch is enough. */
  private sector(c: THREE.PerspectiveCamera): void {
    const m = c.matrixWorld.elements, e = this.u.uEye.value, all = SPOKES * 3 * (2 * HOOPS - 1), g = this.mesh.geometry; g.setDrawRange(0, all); if (Math.abs(m[12] - e.x) + Math.abs(m[14] - e.y) > 0.01) return;
    const x = -m[8], z = -m[10], flat = Math.sqrt(x * x + z * z), wide = Math.tan((c.fov * Math.PI) / 360) * Math.sqrt(1 + c.aspect * c.aspect), k = wide / Math.sqrt(1 + wide * wide) / Math.max(flat, 1e-3); if (k > 0.98) return; // steeply up or down: all round
    const half = Math.asin(k) + (3 * Math.PI) / SPOKES, a = Math.atan2(z, x) - half, s = SPOKES / (2 * Math.PI), i0 = Math.floor((a < 0 ? a + 2 * Math.PI : a) * s) % SPOKES, n = Math.min(SPOKES, Math.ceil(2 * half * s) + 1); g.setDrawRange((i0 * all) / SPOKES, (n * all) / SPOKES);
  }
  /** Something fell in. k 0..1.6. */
  splash(x: number, z: number, time: number, k: number): void { this.rings[this.next++ % RINGS].set(x, z, time, Math.min(k, 1.6)); this.u.uRings.value = Math.min(RINGS, this.next); }
  reset(): void { this.next = 0; this.u.uRings.value = 0; }
}
