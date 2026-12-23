/**
 * River, harbour and sea at y = -3: a round net that moves with the camera, swell in the vertices, four scales of waves in the picture. What is smaller than
 * a pixel becomes roughness, so the water is crisp at the quay and calm at the horizon, where it has the same colour as the sea of the space package.
 */
import * as THREE from 'three';
import { WATER_Y } from '../../config.ts';
import { rudMaterial } from '../light/index.ts';
import { FILTER_GLSL, LAND_FIELD_GLSL } from './surface.ts';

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
varying vec3 vW; varying float vOpen; uniform sampler2D tWave, tNoise; uniform vec4 uRing[${RINGS}]; uniform int uRings; uniform float uNow; uniform vec3 uDeep; uniform vec4 uRim; uniform vec3 uQuay, uMurk;
${FILTER_GLSL}${LAND_FIELD_GLSL}
void main() {
  vec3 E = cameraPosition - vW; float dist = length(E); vec3 V = E / dist; vec2 p = vW.xz, dx = dFdx(p), dy = dFdy(p); float t = uNow, f = max(length(dx), length(dy)), fine = min(length(dx), length(dy)); vec4 l = landAt(p); float off = -shoreOf(l), town = smoothstep(0.3, 0.7, l.b), out_ = smoothstep(uRim.x, uRim.y, max(abs(p.x), abs(p.y)));
  // slopes of the waves: swell, chop, ripples, each on its own way; the parts below a pixel are gone from the pictures and come back as roughness
  vec2 g1 = mat2(0.819, 0.574, -0.574, 0.819) * p, g3 = mat2(0.35, -0.937, 0.937, 0.35) * p; float big = texture2D(tNoise, g3 / 900.0 + t * 0.0004).r * 0.7 + texture2D(tNoise, p / 330.0 - t * 0.0011).g * 0.5; // gusts
  vec4 A = texture2D(tWave, g1 / 171.0 + vec2(-0.031, -0.018) * t * 0.6), B = texture2D(tWave, p / 47.0 + vec2(-0.055, -0.041) * t), C = texture2D(tWave, g3 / 13.7 + vec2(0.071, -0.105) * t), D = texture2D(tWave, g1 / 3.9 + vec2(-0.20, -0.13) * t);
  vec4 amp = vec4(0.10, 0.17, 0.20, 0.15) * mix(vec4(0.35, 0.50, 0.75, 0.9), vec4(1.0), vOpen) * (0.55 + 0.75 * big), see = clamp(1.35 - f / vec4(22.0, 6.5, 2.0, 0.55), 0.0, 1.0); amp *= 1.0 - 0.45 * out_;
  vec2 a = (A.rg * 2.0 - 1.0) * amp.x, b = (B.rg * 2.0 - 1.0) * amp.y, c = (C.rg * 2.0 - 1.0) * amp.z, e = (D.rg * 2.0 - 1.0) * amp.w; a = vec2(a.x * 0.819 + a.y * 0.574, -a.x * 0.574 + a.y * 0.819); c = vec2(c.x * 0.35 - c.y * 0.937, c.x * 0.937 + c.y * 0.35) * vec2(1.0, 1.0); vec2 s = a + b + c + e;
  float lost = dot(amp * amp * 0.17, 1.0 - see * see) + 0.0006, foam = 0.0;
  // rings of whatever fell in: a packet of waves running outwards, its crests faster than the packet
  for (int i = 0; i < uRings; i++) { vec4 r = uRing[i]; float age = t - r.z; if (age > 11.0 || age < 0.0) continue; vec2 v = p - r.xy; float q = length(v), front = 1.5 + age * (5.0 + 2.0 * r.w), w = 1.6 + age * 1.5, k = exp(-pow((q - front) / w, 2.0)) * r.w * exp(-age * 0.36), ph = (q - front * 1.7) * 6.2831 / (1.4 + 0.42 * age); if (k < 0.004) continue; s += v / max(q, 0.1) * cos(ph) * k * 0.62 * clamp(1.5 - f / (0.5 + 0.15 * age), 0.0, 1.0); lost += k * k * 0.02; foam = max(foam, smoothstep(0.35, 0.9, k + 0.4 * (C.a - 0.5)) + r.w * smoothstep(front * 0.9 + 1.0, 0.0, q) * exp(-age * 0.9) * 1.3); }
  vec3 N = normalize(vec3(-s.x, 1.0, -s.y)); float rough = clamp(sqrt(sqrt(lost) * 0.9), 0.10, 0.42), nv = max(dot(N, V), 0.02); vec3 R = reflect(-V, N); R.y = abs(R.y) + sqrt(lost) * 0.42; R = normalize(R); // facets that lean towards us show more of the higher sky
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0) / (1.0 + 5.0 * sqrt(lost)), sun_ = rudShadow(vW, vec3(0.0, 1.0, 0.0)); vec2 open = rudOpen(vW, vec3(0.0, 1.0, 0.0)); vec3 up = rudSH(vec3(0.0, 1.0, 0.0)) * mix(open.r, 1.0, 0.25), sun = uSunColor * sun_ * max(uSunDir.y, 0.0);
  // what comes up from below: the colour of deep water, the ground where it is shallow
  float deep = town > 0.5 ? 3.0 : max(off, 0.0) * 0.20 + 0.05; vec3 through = exp(-vec3(0.62, 0.20, 0.17) * deep * (1.0 + 1.0 / max(V.y, 0.3))), bed = mix(vec3(0.33, 0.27, 0.18), vec3(0.10, 0.10, 0.07), town); vec3 body = mix(uDeep * (0.85 + 0.5 * big), vec3(0.010, 0.030, 0.040), out_);
  vec3 col = (mix(body, bed, through * (1.0 - town * 0.7)) + vec3(0.004, 0.018, 0.014) * smoothstep(0.5, 0.95, B.b * 0.6 + A.b * 0.4) * vOpen) * (up + sun) * 0.3183;
  vec3 refl = rudReflect(vW, R, rough);
  // the quay stands upside down in the water
  if (town > 0.05 && off < 40.0 && off > -1.0) { vec2 g = vec2(shoreOf(landAt(p + vec2(3.0, 0.0))) - shoreOf(landAt(p - vec2(3.0, 0.0))), shoreOf(landAt(p + vec2(0.0, 3.0))) - shoreOf(landAt(p - vec2(0.0, 3.0)))) / 6.0; float to = dot(R.xz, g), h = max(off, 0.05) * R.y / max(to, 1e-3), k = town * smoothstep(0.05, 0.2, to) * smoothstep(3.5, 3.0, h) * smoothstep(40.0, 20.0, off); vec2 n = -normalize(g + 1e-5); refl = mix(refl, uQuay * 0.3183 * mix(0.45, 1.0, smoothstep(0.2, 1.2, h)) * (uSunColor * max(dot(vec3(n.x, 0.0, n.y), uSunDir), 0.0) + rudSH(vec3(n.x, 0.0, n.y))), k); }
  col = mix(col, refl, F); vec3 H = normalize(V + uSunDir); float nl = max(dot(N, uSunDir), 0.0); col += uSunColor * sun_ * nl * min(rudGgx(rough, max(dot(N, H), 0.0), nl, nv), 90.0) * (0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0));
  // foam: it laps at walls, runs up beaches in lines, breaks off crests in a wind
  float lace = B.a * 0.45 + C.a * 0.55, surf = 0.0; { float w = off + (big - 0.6) * 9.0, x = w * 0.42 + t * 0.55; surf = (1.0 - town) * smoothstep(13.0, 1.0, w) * smoothstep(0.35, 0.95, sin(x) * 0.6 + 0.55 * lace + 0.15) * (0.35 + 0.65 * vOpen + 0.3 * smoothstep(3.0, 0.0, w)); surf = max(surf, (1.0 - town) * smoothstep(1.6, 0.2, off + 0.7 * sin(t * 0.7 + big * 20.0)) * 0.8); surf = max(surf, town * smoothstep(0.9 + 0.5 * lace, 0.15, off) * 0.55); }
  float caps = vOpen * smoothstep(0.80, 1.0, B.a * 0.5 + A.b * 0.35 + 0.35 * big - 0.05); foam = clamp((max(max(foam, surf), caps * 0.8)) * smoothstep(0.30, 0.62, lace + 0.25 * surf + 0.3 * foam) , 0.0, 1.0) * (1.0 - out_);
  col = mix(col, vec3(0.72, 0.75, 0.76) * 0.3183 * (up + uSunColor * sun_ * nl), foam * 0.92);
  gl_FragColor = vec4(rudFog(col, vW, cameraPosition, 1.0), mix(1.0, 0.35 + foam * 0.65, smoothstep(700.0, 260.0, dist)));
}`;

export class Water {
  readonly mesh: THREE.Mesh; private readonly rings = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -99, 0)); private next = 0;
  private readonly u = { uEye: { value: new THREE.Vector2() }, uHalf: { value: 1587 }, uRing: { value: this.rings }, uRings: { value: 0 }, uDeep: { value: new THREE.Vector3(0.012, 0.032, 0.040) }, uQuay: { value: new THREE.Vector3(0.30, 0.28, 0.25) }, uMurk: { value: new THREE.Vector3() } };
  constructor(uniforms: Record<string, THREE.IUniform>) {
    const pos: number[] = [0, 0, 0], idx: number[] = [], R = (k: number) => 0.9 * (Math.exp((k / HOOPS) * Math.log(5200 / 0.9 + 1)) - 1) + k * 0.25;
    for (let k = 1; k <= HOOPS; k++) for (let i = 0; i < SPOKES; i++) { const a = ((i + (k & 1) * 0.5) / SPOKES) * 2 * Math.PI; pos.push(Math.cos(a) * R(k), 0, Math.sin(a) * R(k)); }
    for (let i = 0; i < SPOKES; i++) { idx.push(0, 1 + ((i + 1) % SPOKES), 1 + i); for (let k = 1; k < HOOPS; k++) { const a = 1 + (k - 1) * SPOKES, b = a + SPOKES, j = (i + 1) % SPOKES; if (k & 1) idx.push(a + i, b + j, b + i + (0), a + i, a + j, b + j); else idx.push(a + i, a + j, b + i, a + j, b + j, b + i); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, rudMaterial({ name: 'water', vertex: VERTEX, fragment: FRAGMENT, uniforms: { ...uniforms, ...this.u }, rest: { side: THREE.DoubleSide } })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.name = 'land water';
  }
  /** Colour of the water of a place (linear albedo) and how fast the bottom vanishes in it. */
  place(id: string, half: number, style: number): void { const d = this.u.uDeep.value, m = this.u.uMurk.value.set(0.62, 0.20, 0.17); if (id === 'paris' || id === 'cern') { d.set(0.034, 0.044, 0.024); m.set(1.7, 1.2, 1.7); } else if (id === 'newyork') { d.set(0.022, 0.033, 0.029); m.set(1.5, 0.95, 1.1); } else if (id === 'tokyo') { d.set(0.018, 0.034, 0.030); m.set(1.4, 0.85, 1.0); } else d.set(0.012, 0.036, 0.046); this.u.uHalf.value = half; this.u.uQuay.value.set(0.30, 0.28, 0.25).multiplyScalar(style === 1 ? 1.1 : 0.95); this.reset(); }
  update(eye: THREE.Vector3): void { this.u.uEye.value.set(eye.x, eye.z); }
  /** Something fell in. k 0..1.6. */
  splash(x: number, z: number, time: number, k: number): void { this.rings[this.next++ % RINGS].set(x, z, time, Math.min(k, 1.6)); this.u.uRings.value = Math.min(RINGS, this.next); }
  reset(): void { this.next = 0; this.u.uRings.value = 0; }
}
