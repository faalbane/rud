/** Everything solid that used to be the Earth or the Moon: slab mesh + surface, broken rock and lava shading, and the core inside. Space units: planet radius = 1, scaled by the parent group. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { HASH_GLSL, loadMap, noiseVolume } from '../space/util.ts';
import cloudTileUrl from '../space/assets/cloudtile.webp?url';
import earthUrl from './assets/earth.webp?url';
import cloudsUrl from './assets/clouds.webp?url';
import lightsUrl from './assets/lights.webp?url';
import moonUrl from './assets/moon.webp?url';
import cracksUrl from './assets/cracks.webp?url';
import type { Slices } from '../moon/geo.ts';
import type { Shell } from './shell.ts';

/** Direction to the sun in space. The relief baked into the maps assumes it. */
export const DOOM_SUN = new THREE.Vector3(0.90, 0.22, 0.36).normalize();
export const MAX_SLABS = 128;

/** Shared by every material of the module; index.ts writes them once per frame. */
export const makeUniforms = () => ({
  uSun: { value: DOOM_SUN.clone() }, uCam: { value: new THREE.Vector3(0, 0, 4.7) }, uT: { value: 0 },
  uNoise: { value: noiseVolume() as THREE.Texture },
  /** Where it was hit; angle the shock front has covered since. */
  uHit: { value: new THREE.Vector3(0, 0, 1) }, uFront: { value: -1 },
  /** Crack half-width (radians), lava heat, how far slabs have cooled, core output and radius, how far the core has skinned over. */
  uCrack: { value: 0 }, uLava: { value: 1 }, uCool: { value: 0 }, uCore: { value: 1 }, uCoreR: { value: 0.72 }, uSkin: { value: 0 },
  /** Moon centre (xyz) and radius, and how violently it is grinding into the Earth. */
  uMoon: { value: new THREE.Vector4(0, 0, 50, 0.3) }, uGrind: { value: 0 },
});
export type DoomUniforms = ReturnType<typeof makeUniforms>;

export const LAVA_GLSL = /* glsl */ `
/** Black-body-ish: dull red, orange, yellow, white. Same ramp as the fireballs in the city. */
vec3 lava(float f) { f = clamp(f, 0.0, 1.35); return vec3(32.0 * pow(f, 1.75), 18.5 * pow(f, 2.45), 8.5 * pow(f, 4.4)); }
vec2 disc(vec3 n) { return n.xy / sqrt(max(2.0 + 2.0 * n.z, 2e-4)) * 0.5 + 0.5; }
/** Sunlight after the air: white at noon, orange at the terminator. */
vec3 sunAt(float mu) { return exp(-vec3(0.022, 0.050, 0.105) / (max(mu, 0.0) + 0.06)) * smoothstep(-0.04, 0.10, mu); }
`;

const VERT = /* glsl */ `attribute vec3 aSlab; uniform highp sampler2D uPose; uniform int uRow; uniform vec3 uSun, uCam, uHit; uniform float uFront; uniform vec4 uAt; uniform mat3 uSpin;
varying vec3 vP; varying vec3 vV; varying vec3 vW; varying vec3 vN; varying vec2 vE; flat varying vec3 vS; flat varying vec2 vC; flat varying vec4 vQ;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  ivec2 k = ivec2(int(aSlab.x + 0.5) * 3, uRow); vec4 a = texelFetch(uPose, k, 0), q = texelFetch(uPose, k + ivec2(1, 0), 0), c = texelFetch(uPose, k + ivec2(2, 0), 0), iq = vec4(-q.xyz, q.w);
  vec3 w = uSpin * (c.xyz + a.xyz + turn(q, position - c.xyz)) * uAt.w + uAt.xyz; mat3 back = transpose(uSpin);
  vP = position; vW = w; vE = aSlab.yz; vS = turn(iq, back * uSun); vV = turn(iq, back * (uCam - w)); vN = turn(iq, back * -w); vC = vec2(a.w, c.w); vQ = iq;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(w, 1.0);
  #ifdef MOON
  float still = -uFront;
  #else
  float still = acos(clamp(dot(normalize(c.xyz), uHit), -1.0, 1.0)) - 0.5 - uFront;
  #endif
  if (aSlab.z >= 0.0 && still > 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // walls inside an unbroken ball only make seams shimmer
}`;

const FRAG = /* glsl */ `precision highp sampler3D; uniform sampler2D uMap, uClouds, uLights, uCracks, uTile; uniform sampler3D uNoise;
uniform vec3 uHit; uniform vec4 uMoon; uniform float uT, uFront, uCrack, uLava, uCool, uCore, uGrind;
varying vec3 vP; varying vec3 vV; varying vec3 vW; varying vec3 vN; varying vec2 vE; flat varying vec3 vS; flat varying vec2 vC; flat varying vec4 vQ;
${LAVA_GLSL}${HASH_GLSL}
float sq(float x) { return x * x; }
void main() {
  vec3 V = normalize(vV), S = vS, n = normalize(vP), col; float back = distance(vP, vec3(0.0)); vec2 uv = disc(n);
  float ang = acos(clamp(dot(n, uHit), -1.0, 1.0)), tile = texture2D(uTile, uv * 7.0).r, tile2 = texture2D(uTile, uv.yx * 23.0 + 0.3).r;
  float x = uFront - ang + (tile - 0.5) * 0.16 * smoothstep(0.0, 0.5, uFront);                     // > 0 once the shock front has passed
  #ifdef MOON
  float touch = abs(length(vW) - 1.0);
  #else
  float touch = abs(distance(vW, uMoon.xyz) - uMoon.w);
  #endif
  float grind = uGrind * exp(-touch / 0.035) * (0.5 + tile);
  if (vE.y < 0.0) { // the outside
    float mu = dot(n, S); vec4 fr = vec4(0.0);
    float e = vE.x + (tile2 - 0.5) * 0.010, vary = texture(uNoise, n * 0.9 + 0.6).r, open = uCrack * smoothstep(0.20, 1.0, x + (vary - 0.5) * 0.9) * (0.15 + 2.6 * smoothstep(0.36, 0.70, vary) * vary), hair = texture2D(uCracks, uv * 5.0).r;
    float on = step(1e-4, open); open = max(open, 1e-4); float seam = smoothstep(open, open * 0.25, e) * on, halo = exp(-max(e, 0.0) / (open * 1.6 + 0.004)) * on, net = smoothstep(0.50, 0.98, hair + halo * 0.25) * smoothstep(0.3, 1.3, x) * (0.12 + 0.88 * exp(-e / 0.07)) * smoothstep(0.25, 0.65, vary) * on;
  #ifdef MOON
    vec2 m = vec2(uv.x / 3.0, uv.y); float al = texture2D(uMap, m).r; vec2 sl = clamp(vec2(texture2D(uMap, m + vec2(1.0 / 3.0, 0.0)).r, texture2D(uMap, m + vec2(2.0 / 3.0, 0.0)).r) * 2.0 - 1.0, -0.98, 0.98); sl = 0.5 * log((1.0 + sl) / (1.0 - sl)) / 1.35;
    vec3 g = 0.5 * (sl.x * (vec3(1.0, 0.0, 0.0) - n * n.x) + sl.y * (vec3(0.0, 1.0, 0.0) - n * n.y)), N = normalize(n - g * 1.5 - (tile2 - 0.5) * 0.05); float nl = max(dot(N, S), 0.0) * smoothstep(-0.03, 0.06, mu), nv = max(dot(N, V), 0.0);
    al = al * al * (0.82 + 0.36 * tile2); float ls = nl / max(nl + nv, 0.05); // Lommel-Seeliger: flat to the limb, like the real one
    col = vec3(1.0, 0.965, 0.92) * al * (ls * 0.75 + nl * 0.45) * 3.9 + al * vec3(0.020, 0.030, 0.055) * (0.4 + 0.6 * max(dot(N, normalize(-vN + 1e-4)), 0.0));
    col += al * vec3(0.10, 0.20, 0.42) * 0.9 * max(dot(N, normalize(vN)), 0.0) * smoothstep(3.2, 0.9, length(vW)) * smoothstep(-0.3, 0.6, dot(normalize(vW), S)) ; // earthshine
    col *= mix(1.0, 0.45, smoothstep(0.0, 0.6, x));
  #else
    vec3 alb = texture2D(uMap, uv).rgb; alb *= alb; float sea = smoothstep(0.0, 0.012, alb.b - alb.r * 1.25);
    float m0 = texture2D(uClouds, uv).r, c = smoothstep(0.02, 1.0, m0 + (tile * 0.6 + tile2 * 0.4 - 0.52) * 0.95 * sqrt(m0)), ms = texture2D(uClouds, disc(normalize(n + S * 0.016))).r;
    #ifndef LOW
    float mf = texture2D(uClouds, disc(normalize(n + S * 0.045))).r;
    #else
    float mf = ms;
    #endif
    // the front bulldozes the weather: piled up ahead of it, gone behind it, ash instead
    float pile = exp(-sq((x + 0.035) / 0.045)) * smoothstep(0.03, 0.4, uFront), gone = smoothstep(-0.01, 0.06, x), ash = gone * smoothstep(0.42, 0.85, tile * 0.6 + texture2D(uTile, uv * 2.3 + uT * 0.004).r * 0.55) * 0.34;
    c = max(c * (1.0 - gone * 0.80), pile * (0.55 + 0.6 * tile2)); c = min(c, 1.0);
    float self = clamp(0.75 + (m0 - ms) * 1.5 + (tile2 - 0.5) * 0.35, 0.25, 1.35), shade = 1.0 - 0.55 * smoothstep(0.1, 0.9, mf) * (1.0 - m0), shg = 1.0 - 0.72 * smoothstep(0.05, 0.8, ms) * (1.0 - gone);
    vec3 sun = sunAt(mu), amb = vec3(0.0040, 0.0060, 0.0115) + vec3(0.02, 0.05, 0.12) * smoothstep(-0.16, 0.3, mu) * 0.5; float muL = max(mu, 0.0);
    float scorch = gone * smoothstep(-0.05, 0.9, x) * smoothstep(0.62, 0.20, tile * 0.55 + hair * 0.3) * 0.5; alb = mix(alb, mix(vec3(0.030, 0.024, 0.021), vec3(0.060, 0.034, 0.022), tile2), scorch); sea *= 1.0 - gone * 0.5;
    vec3 g = alb * (0.75 + 0.5 * tile2) * (sun * shg * (muL + 0.02) * 3.4 + amb * 3.0);
    vec3 H = normalize(S + V); float nh = max(dot(n, H), 0.0), a2 = mix(0.020, 0.045, tile), q = nh * nh * (a2 - 1.0) + 1.0; g += sea * sun * shg * min(a2 / (3.14159 * q * q) * (0.02 + 0.98 * pow(1.0 - clamp(dot(V, H), 0.0, 1.0), 5.0)) * 0.9, 6.0) * vec3(1.0, 0.92, 0.8);
    // city lights, browning out just before the front takes them
    float dark = 1.0 - smoothstep(-0.10, 0.10, mu), li = texture2D(uLights, uv).r, far = texture2D(uLights, uv, 4.0).r; li *= li; far *= far;
    float dying = smoothstep(0.22, 0.0, -x), alive = (1.0 - smoothstep(-0.05, -0.02, x)) * (1.0 - dying * step(0.45, h11(floor(uT * 22.0) + floor(tile2 * 9.0))) * 0.9); // uFront < 0 before the hit keeps x far below
    vec3 warm = mix(vec3(1.0, 0.44, 0.13), vec3(1.0, 0.78, 0.50), smoothstep(0.1, 0.9, li)); g += warm * (li * li * 2.1 + li * 0.18 + far * 0.04) * dark * alive;
    vec3 top = sun * self * shade * (muL * 2.0 + 0.16) * 2.3 + amb * vec3(1.6, 1.8, 2.1) + warm * far * 0.22 * dark * alive; col = mix(g, top, c * 0.95);
    vec3 ac = vec3(0.17, 0.135, 0.115) * (0.5 + 0.9 * tile2); col = mix(col, ac * (sun * (muL + 0.05) * 1.9 + amb * 3.0), ash);
    // air: blue haze thickening towards the limb, stripped away behind the front
    float nv = max(dot(n, V), 0.0), air = (1.0 - gone * 0.85) * (1.0 / (nv + 0.10)); vec3 tau = vec3(0.030, 0.072, 0.165) * air * 0.75; vec3 day = sunAt(mu + 0.10); float tw = smoothstep(-0.18, 0.08, mu);
    col = col * exp(-tau) + (1.0 - exp(-tau)) * (day * vec3(0.55, 0.75, 1.0) * (0.35 + 0.9 * muL) + vec3(0.03, 0.05, 0.10) * tw) * 1.25;
    // the front itself: white-hot lip, then a burning belt that dies down over half a radian
    float lip = exp(-sq((x - 0.012) / 0.016)), n3 = texture(uNoise, n * 3.1 + vec3(0.0, 0.0, uT * 0.05)).r, belt = step(0.0, x) * exp(-max(x, 0.0) * 4.2) * smoothstep(0.34, 0.74, n3 * 0.55 + tile * 0.45 + exp(-max(x, 0.0) * 16.0) * 0.35);
    float live = smoothstep(0.0, 0.08, uFront) * (1.0 - smoothstep(2.9, 3.4, uFront)); fr.rgb = (lava(0.44 * belt + 0.05 * exp(-max(x, 0.0) * 2.5) * step(0.0, x) * tile) + vec3(9.0, 7.6, 6.2) * lip * (0.5 + 0.8 * tile2) + vec3(0.7, 0.42, 0.24) * exp(-max(-x, 0.0) / 0.10) * step(x, 0.0) * 0.8) * live;
    col = mix(col, vec3(0.0), min(belt * live, 0.8));
  #endif
    float heat = uLava * (1.0 - 0.75 * uCool) * vC.x; vec3 glow = lava((0.26 + 0.42 * vary * smoothstep(open * 0.8, 0.0, e) + (tile2 - 0.5) * 0.14) * heat) * seam + lava(0.17 * heat) * halo * halo * (0.3 + 0.9 * tile) + lava(net * 0.24 * heat); glow *= smoothstep(0.03, 0.24, dot(n, V)); // edge-on the lines are thinner than a pixel and would crawl
    col = col * (1.0 - max(seam, net * 0.7)) + glow + fr.rgb;
  } else { // broken rock: thin crust, dark basalt, then hotter and hotter mantle
    vec3 N = normalize(cross(dFdx(vP), dFdy(vP))); if (dot(N, V) < 0.0) N = -N; vec3 q = vP * 1.15 + vC.y * 5.0; vec2 a = texture(uNoise, q).rg, b = texture(uNoise, q * 2.9).rg;
    #ifndef LOW
    vec2 e1 = texture(uNoise, q * 2.9 + vec3(0.03, 0.0, 0.0)).rg, e2 = texture(uNoise, q * 2.9 + vec3(0.0, 0.03, 0.0)).rg, e3 = texture(uNoise, q * 2.9 + vec3(0.0, 0.0, 0.03)).rg; N = normalize(N - 1.1 * vec3(e1.r - b.r, e2.r - b.r, e3.r - b.r) / 0.35);
    #endif
    float d = vE.y, layer = d + (a.r - 0.5) * 0.10 + (b.r - 0.5) * 0.05, strata = 0.75 + 0.5 * texture(uNoise, vec3(n.xy * 1.5, back * 26.0)).g;
    vec3 rock = mix(vec3(0.115, 0.088, 0.066), vec3(0.052, 0.046, 0.044), smoothstep(0.004, 0.035, layer)) * strata * (0.55 + 0.9 * b.g);
    #ifdef MOON
    rock = mix(vec3(0.20, 0.19, 0.18), vec3(0.075, 0.068, 0.064), smoothstep(0.01, 0.10, layer)) * strata * (0.55 + 0.9 * b.g);
    #endif
    // the deeper the hotter, broken into dark plates with light between them
    float seams = 1.0 - smoothstep(0.0, 0.16, abs(a.r - 0.5 + (b.r - 0.5) * 0.45)), deep = smoothstep(0.03, 0.20, layer), plate = smoothstep(0.40, 0.58, a.r * 0.45 + b.r * 0.30 + a.g * 0.25);
    float h = deep * (0.07 + (0.12 + 0.13 * vC.y) * (1.0 - plate) + 0.15 * seams * (0.4 + deep)) + seams * 0.08 * smoothstep(0.02, 0.10, layer); h *= uLava * (1.0 - uCool * (0.35 + 0.40 * plate));
    vec3 L = normalize(vN); float ds = length(vW), lit = max(dot(N, S), 0.0); float shadow = smoothstep(-0.25, 0.35, dot(normalize(vP), S) + 0.35); // walls inside the wreck rarely see the sun
    col = rock * (vec3(1.0, 0.95, 0.88) * lit * shadow * 3.4 + vec3(1.0, 0.42, 0.13) * uCore * (max(dot(N, L), 0.0) + 0.12) * 1.5 / (0.25 + ds * ds)) + lava(h * vC.x);
  }
  col += lava(0.95 * grind) * grind * 1.6; gl_FragColor = vec4(min(col, vec3(60.0)), 1.0);
}`;

const poseTex = () => { const t = new THREE.DataTexture(new Float32Array(MAX_SLABS * 3 * 2 * 4), MAX_SLABS * 3, 2, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };

/** The Moon as a picture: the root of its brightness, how it slopes to the right, how it slopes up, side by side. space3 shows it on the way there. */
export const moonMap = (q: Quality): THREE.Texture => loadMap(moonUrl, { wrap: false, aniso: q.tier === 'low' ? 2 : 8, half: q.tier === 'low' });
/** All it is painted with. Asked for early, they are there when the end is: see foresee() in stage.ts. */
export function fetchMaps(q: Quality) {
  const half = q.tier === 'low', aniso = half ? 2 : 8, o = { wrap: false, aniso, half };
  return { cracks: loadMap(cracksUrl, { aniso, half }), tile: loadMap(cloudTileUrl, { aniso }), earth: loadMap(earthUrl, { ...o, r8: false }), clouds: loadMap(cloudsUrl, o), lights: loadMap(lightsUrl, o), moon: moonMap(q) };
}
export class Globe {
  readonly mesh: THREE.Mesh; readonly at = new THREE.Vector4(0, 0, 0, 1); readonly spin = new THREE.Matrix3();
  /** rgba32f rows: [offset, heat] [quaternion] [pivot, seed] per slab. */
  static readonly pose = poseTex();
  readonly data = Globe.pose.image.data as Float32Array; private base: number;
  constructor(readonly shell: Shell, u: DoomUniforms, private row: 0 | 1, q: Quality) {
    const map = fetchMaps(q), moon = row === 1; this.base = row * MAX_SLABS * 12;
    const defines: Record<string, number> = {}; if (moon) defines.MOON = 1; if (q.tier === 'low') defines.LOW = 1;
    const m = new THREE.ShaderMaterial({
      uniforms: { ...u, uPose: { value: Globe.pose }, uRow: { value: row }, uAt: { value: this.at }, uSpin: { value: this.spin }, uCracks: { value: map.cracks }, uTile: { value: map.tile }, uMap: { value: moon ? map.moon : map.earth }, uClouds: { value: moon ? null : map.clouds }, uLights: { value: moon ? null : map.lights } },
      vertexShader: VERT, fragmentShader: FRAG, defines, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(shell.geometry, m); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.name = moon ? 'moon' : 'earth';
    shell.slabs.forEach((s, i) => { const o = this.base + i * 12, p = 1 - s.thick * 0.5; this.data.set([0, 0, 0, 1, 0, 0, 0, 1, s.c.x * p, s.c.y * p, s.c.z * p, (i * 0.618034) % 1], o); });
  }
  set(i: number, x: number, y: number, z: number, heat: number, q: THREE.Quaternion): void { const d = this.data, o = this.base + i * 12; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = heat; d[o + 4] = q.x; d[o + 5] = q.y; d[o + 6] = q.z; d[o + 7] = q.w; }
}

/** IcosahedronGeometry(1, detail) to the last bit, but one of the twenty faces at a time: in one go it is the longest pause of the whole planet. */
function* ball(detail: number): Slices<THREE.BufferGeometry> {
  const t = (1 + Math.sqrt(5)) / 2, at = [-1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0, 0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1];
  const face = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1], n = 20 * 3 * (detail + 1) ** 2, g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size));
  for (let i = 0; i < 20; i++) { const p = new THREE.PolyhedronGeometry(at, face.slice(i * 3, i * 3 + 3), 1, detail); for (const k in p.attributes) { const a = p.attributes[k].array; (g.attributes[k].array as Float32Array).set(a, a.length * i); } yield; }
  return g;
}

/** The molten heart: a lumpy ball whose skin of dark plates thickens as it cools. */
export function* makeCore(u: DoomUniforms, q: Quality): Slices<THREE.Mesh> {
  const g = yield* ball(q.tier === 'low' ? 20 : 36), m = new THREE.ShaderMaterial({
    uniforms: { ...u }, toneMapped: false,
    vertexShader: /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform float uCoreR, uT, uCool; varying vec3 vP; varying vec3 vW; varying float vH;
void main() { vec3 n = normalize(position); float a = texture(uNoise, n * 0.42 + vec3(0.0, uT * 0.004, 0.0)).r - 0.5, b = texture(uNoise, n * 1.35 + 0.4).r - 0.5; vH = a * 0.7 + b * 0.5; vP = n; vW = n * uCoreR * (1.0 + a * 0.34 + b * 0.16); gl_Position = projectionMatrix * modelViewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform float uT, uSkin, uCore; uniform vec3 uCam; varying vec3 vP; varying vec3 vW; varying float vH; ${LAVA_GLSL}
void main() { vec3 n = normalize(vP), V = normalize(uCam - vW), N = normalize(cross(dFdx(vW), dFdy(vW))); float a = texture(uNoise, n * 0.8 + vec3(0.0, uT * 0.006, 0.0)).r, b = texture(uNoise, n * 2.1 - vec3(uT * 0.008, 0.0, 0.0)).r, c = texture(uNoise, n * 4.3 + a * 0.3).g;
  float seam = 1.0 - smoothstep(0.0, 0.17, abs(a - 0.5 + (b - 0.5) * 0.35)), seam2 = 1.0 - smoothstep(0.0, 0.10, abs(b - 0.5 + (c - 0.5) * 0.3)), cell = a * 0.55 + b * 0.30 + c * 0.15, nv = max(dot(N, V), 0.0);
  float hot = 0.62 + 0.9 * (cell - 0.5) + 0.22 * seam, cold = 0.13 + 0.42 * seam * (0.55 + 0.6 * c) + 0.16 * seam2 + 0.7 * max(cell - 0.56, 0.0);
  gl_FragColor = vec4(lava(mix(hot, cold, uSkin) * uCore * (0.72 + 0.28 * nv)) + vec3(0.010, 0.006, 0.005), 1.0); }`,
  });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.name = 'core'; return o;
}
