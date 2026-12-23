/**
 * What every lunar shader shares. All shading happens in MOON SPACE (= sim space): meshes pass their untransformed position on and compare it
 * with uEye, the camera in that space, so the whole place can be tilted by rotating one Object3D without a single highlight sliding.
 */
import * as THREE from 'three';
import type { LunarLayout } from '../../types.ts';
import { LUNAR } from '../../config.ts';

/** Horizontal direction towards the sun: behind the ship and to its right, so shadows run ahead-left and the ship chases its own. */
export const SUN_AZ = new THREE.Vector2(0.66, 0.751).normalize();
export const SUN_WHITE = new THREE.Color(1.0, 0.972, 0.932);
export const SUN_POWER = 5.4;
export const EARTH_DIR = new THREE.Vector3(-0.27, 0.285, -0.92).normalize();
export const EARTHSHINE = new THREE.Color(0.24, 0.42, 0.85);
/** Light sources that come and go: exhaust, blasts, the core. */
export const LIGHTS = 4;
/** Fresh craters the surface can remember. */
export const SCARS = 6;
/** Radius up to which the city has been swept by the core going up grows at this speed (m/s): the sim knocks targets over at the same rate. */
export const WAVE_SPEED = 700;

/** Tangent of the sun's elevation over local ground. The real Moon is flat at this scale; squeezing its curve into 4 km buys long shadows and a terminator. */
export function sunTan(z: number, term: number): number {
  const d = z - term, a = THREE.MathUtils.clamp((d - 520) / 3300, 0, 1);
  return d > 520 ? 0.25 + 0.155 * a : d > -120 ? 0.02 + (0.23 * (d + 120)) / 640 : Math.max(-0.09, 0.02 + (d + 120) * 0.0002);
}

/** Alien light. Index 2 is reserved for the power core so that nothing else in town looks like it; 5 is only used for warnings. */
export const PALETTE: readonly (readonly [number, number, number])[] = [
  [0.05, 0.95, 0.82], // teal: services, streets
  [1.0, 0.10, 0.52], // magenta: commerce
  [0.66, 0.46, 1.0], // violet-white: the core and everything wired to it
  [1.0, 0.55, 0.12], // amber: things copied from a suburb
  [0.62, 0.86, 1.0], // cold white
  [1.0, 0.07, 0.05], // red: do not
  [0.42, 1.0, 0.22], // abduction green
];
const glslVec = (c: readonly number[]) => `vec3(${c.map((v) => v.toFixed(3)).join(',')})`;

export interface MoonUniforms { [k: string]: THREE.IUniform }
const vec4s = (n: number, w = 0) => Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, w));
export function makeUniforms(L: LunarLayout) {
  const slots = L.targets.length + 1, core = L.targets[L.core];
  return {
    slots,
    uEye: { value: new THREE.Vector3() }, uT: { value: 0 }, uTermZ: { value: L.terminatorZ }, uAz: { value: SUN_AZ }, uEarth: { value: EARTH_DIR },
    /** R = ground height. G = height below which a point is in shadow or, in town where there is no sun, -200 + 100 x contact occlusion. */
    uField: { value: null as THREE.Texture | null }, uFieldBox: { value: new THREE.Vector4() },
    /** City light arriving at the ground, seen from above. */
    uGlow: { value: null as THREE.Texture | null }, uGlowBox: { value: new THREE.Vector4() },
    /** Crater field: slope x, slope z, tangent of the horizon towards the sun, albedo. */
    uTile: { value: null as THREE.Texture | null },
    /** Voronoi edges coarse, cell id, fbm, Voronoi edges fine. */
    uCells: { value: null as THREE.Texture | null },
    uNear: { value: null as THREE.Texture | null },
    /** Core: x, height, z of its centre, radius. */
    uCore: { value: new THREE.Vector4(core.x, core.y + core.h * 0.5, core.z, core.r) },
    /** x = seconds since the core went (negative: it has not), y = pulse, z = how much of the city's power is left, w = unrest 0..1. */
    uWave: { value: new THREE.Vector4(-1, 0, 1, 0) },
    /** The town keeps its lights down until it has seen who is coming over the ridge: lit north of nothing, then south to north, quickly. */
    uWake: { value: L.terminatorZ },
    uLit: { value: vec4s(LIGHTS, 1) }, uLitC: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
    /** Capsules that throw a shadow: the ship, or its three pieces. w = radius (0 = none). */
    uCapA: { value: vec4s(3) }, uCapB: { value: vec4s(3) },
    /** The ring ship on the nose, or on the loose: centre + major radius (0 = none), axis + spoke angle, (tube, hub, spokes, modules). */
    uRing: { value: new THREE.Vector4() }, uRingA: { value: new THREE.Vector4(0, 0, 1, 0) }, uRingB: { value: new THREE.Vector4(5, 8, 4, 12) },
    /** 1 = the core is fine, 0 = it is not, and not in the interesting way. */
    uCoreOn: { value: 1 },
    /** x, z, radius, seconds since. */
    uScar: { value: vec4s(SCARS) }, uScarOn: { value: new Float32Array(SCARS) },
    /** Per target (last slot: the scenery): when it was hit, blast direction xz, vigour. */
    uHit: { value: vec4s(slots).map((v) => v.setX(1e9)) }, uHitO: { value: vec4s(slots) },
    uPow: { value: new Float32Array(slots).fill(1) },
    uHerA: { value: vec4s(2) }, uHerB: { value: vec4s(2) }, uHerT: { value: vec4s(2, -1) },
    uShip: { value: new THREE.Vector3() },
  };
}
export type Shared = ReturnType<typeof makeUniforms>;
/** The uniforms without the plain values. Shared by reference. */
export function shared(S: Shared): MoonUniforms { const { slots: _, ...u } = S; void _; return u as MoonUniforms; }

export const HASH = /* glsl */ `
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 h31(float p) { vec3 q = fract(vec3(p) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 pal(float h) { return h < 0.5 ? ${glslVec(PALETTE[0])} : h < 1.5 ? ${glslVec(PALETTE[1])} : h < 2.5 ? ${glslVec(PALETTE[2])} : h < 3.5 ? ${glslVec(PALETTE[3])} : h < 4.5 ? ${glslVec(PALETTE[4])} : h < 5.5 ? ${glslVec(PALETTE[5])} : ${glslVec(PALETTE[6])}; }
`;

const f = (n: number) => n.toFixed(4);
/** Uniforms, sun, shadows, city light. Works in both shader stages. */
export const MOON_GLSL = /* glsl */ `${HASH}
uniform vec3 uEye, uEarth, uShip; uniform float uT, uTermZ, uWake; uniform vec2 uAz; uniform highp sampler2D uField; uniform sampler2D uGlow, uTile, uCells; uniform vec4 uFieldBox, uGlowBox, uCore, uWave;
uniform vec4 uLit[${LIGHTS}]; uniform vec3 uLitC[${LIGHTS}]; uniform vec4 uCapA[3]; uniform vec4 uCapB[3]; uniform vec4 uRing, uRingA, uRingB; uniform float uCoreOn;
const vec3 SUN = vec3(${f(SUN_WHITE.r * SUN_POWER)}, ${f(SUN_WHITE.g * SUN_POWER)}, ${f(SUN_WHITE.b * SUN_POWER)});
const vec3 EARTHSHINE = vec3(${f(EARTHSHINE.r)}, ${f(EARTHSHINE.g)}, ${f(EARTHSHINE.b)});
float sunTan(float z) { float d = z - uTermZ; return d > 520.0 ? 0.25 + 0.155 * clamp((d - 520.0) / 3300.0, 0.0, 1.0) : d > -120.0 ? 0.02 + 0.23 * (d + 120.0) / 640.0 : max(-0.09, 0.02 + (d + 120.0) * 0.0002); }
vec3 sunAt(float z) { return normalize(vec3(uAz.x, sunTan(z), uAz.y)); }
vec2 fieldAt(vec2 p) { return textureLod(uField, (p - uFieldBox.xy) * uFieldBox.zw, 0.0).rg; }
float inField(vec2 p) { vec2 q = (p - uFieldBox.xy) * uFieldBox.zw; vec2 e = smoothstep(vec2(0.0), vec2(0.02, 0.004), q) * smoothstep(vec2(0.0), vec2(0.02, 0.004), 1.0 - q); return e.x * e.y; }
/** 0 on the sunlit side, 1 once the city begins. */
float darkSide(float z) { return smoothstep(uTermZ - 180.0, uTermZ - 520.0, z); }
float awake(float z) { return smoothstep(uWake, uWake + 420.0, z); }
/** Everything that leaks out of the city, arriving at ground level around p. */
vec3 cityGlow(vec2 p, float lod) { vec2 q = (p - uGlowBox.xy) * uGlowBox.zw; vec2 e = smoothstep(vec2(0.0), vec2(0.03), q) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - q); return textureLod(uGlow, q, lod).rgb * e.x * e.y; }
/** Shadow of the ship: closest approach of the ray towards the sun to a capsule, with the penumbra a half-degree sun gives. */
float shipShadow(vec3 p, vec3 L) {
  float v = 1.0;
  for (int i = 0; i < 3; i++) {
    float R = uCapA[i].w; if (R <= 0.0) continue;
    vec3 a = uCapA[i].xyz - p, d = uCapB[i].xyz - uCapA[i].xyz; float dl = dot(d, L), aa = dot(d, d), den = aa - dl * dl, ad = dot(a, d), al = dot(a, L);
    float s = clamp((dl * al - ad) / max(den, 1e-3), 0.0, 1.0); vec3 q = a + d * s; float t = dot(q, L); if (t < 0.0) continue;
    float w = 0.12 + t * 0.006, m = length(q - L * t); R *= 1.0 - 0.62 * smoothstep(0.86, 1.0, 1.0 - s); v *= smoothstep(R - w, R + w, m) * 0.98 + 0.02;
  }
  float ln = dot(L, uRingA.xyz); if (uRing.w > 0.0 && abs(ln) > 0.04) { // eighty metres of ring: where does the ray to the sun cross its plane?
    vec3 a = uRing.xyz - p; float t = dot(a, uRingA.xyz) / ln, w = 0.15 + max(t, 0.0) * 0.006; vec3 q = L * t - a; float rho = length(q);
    if (t > 0.0 && rho < uRing.w + uRingB.x * 1.6) { vec3 U = normalize(cross(uRingA.xyz, vec3(0.0, 1.0, 0.001))), W = cross(uRingA.xyz, U); float th = atan(dot(q, W), dot(q, U)) + uRingA.w, n = 6.2831853 / uRingB.z, tube = uRingB.x * (0.80 + 0.24 * smoothstep(-0.3, 0.3, cos(th * uRingB.w)));
      float gap = min(min(abs(rho - uRing.w) - tube, rho - uRingB.y), rho < uRing.w ? abs((fract(th / n + 0.5) - 0.5) * n) * rho - 1.5 : 1e3); v *= smoothstep(-w, w, gap) * 0.98 + 0.02; } }
  return v;
}
vec3 lamps(vec3 p, vec3 n) { vec3 c = vec3(0.0); for (int i = 0; i < ${LIGHTS}; i++) { vec3 l = uLit[i].xyz - p; float d2 = dot(l, l), r = uLit[i].w; c += uLitC[i] * (0.25 + 0.75 * max(dot(n, l) / sqrt(d2 + 1.0), 0.0)) * r * r / (d2 + r * r); } return c; }
`;

/** Shadows heritage pieces throw, from a depth image taken once from the sun. Only the two sites nearest the camera are looked up. */
export const HERITAGE_GLSL = /* glsl */ `uniform highp sampler2D uNear; uniform vec4 uHerA[2]; uniform vec4 uHerB[2]; uniform vec4 uHerT[2];
float heritageShadow(vec3 p, float bias) {
  float v = 1.0;
  for (int i = 0; i < 2; i++) {
    if (uHerT[i].x < 0.0) continue; vec3 d = p - uHerA[i].xyz; float E = uHerA[i].w; if (dot(d, d) > E * E * 60.0) continue;
    vec3 L = uHerB[i].xyz, U = normalize(vec3(-L.x * L.y, 1.0 - L.y * L.y, -L.z * L.y)), R = cross(U, L); vec2 q = vec2(dot(d, R), dot(d, U)) / E; if (max(abs(q.x), abs(q.y)) > 0.98) continue;
    vec2 T = vec2(textureSize(uNear, 0)), uv = (uHerT[i].xy + (q * 0.5 + 0.5) * uHerT[i].zw) * T - 0.5, f = fract(uv); ivec2 b = ivec2(floor(uv)); float z = dot(d, L) + bias;
    vec4 s = step(vec4(z), vec4(texelFetch(uNear, b, 0).r, texelFetch(uNear, b + ivec2(1, 0), 0).r, texelFetch(uNear, b + ivec2(0, 1), 0).r, texelFetch(uNear, b + ivec2(1, 1), 0).r));
    v *= 1.0 - mix(mix(s.x, s.y, f.x), mix(s.z, s.w, f.x), f.y);
  }
  return v;
}`;

/** Half extent of the corridor the detailed ground covers, and how far it runs: up the end wall until it is higher than any ship can be. */
export const REACH = { X: 640, NORTH: (L: LunarLayout) => -L.length + 150 - (LUNAR.CEILING + 14) / 1.1, SOUTH: LUNAR.TRANSFER * 1000 + 260 } as const;
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lcg = (seed: number) => () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
