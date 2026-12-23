/** GLSL that streets and terrain have in common: exact line filters, the material array, the land field, the damage maps. */
import * as THREE from 'three';
import { MAT, type GroundMaps } from './maps.ts';

/** Levels of the damage map: squares of this width (m) around the action, 1024 texels each. */
export const HURT = [64, 192, 576, 1728] as const;
export interface LandUniforms extends Record<string, THREE.IUniform> { tMat: THREE.IUniform; tNoise: THREE.IUniform; tGlyph: THREE.IUniform; tLand: THREE.IUniform; uLand: { value: THREE.Vector4 }; tHurt: THREE.IUniform; uHurt: { value: THREE.Vector4[] }; uHurts: { value: number }; tWet: THREE.IUniform; uWet: { value: THREE.Vector4 } }

export const layerDefines = (): Record<string, string> => Object.fromEntries(Object.entries(MAT).map(([k, i]) => ['M_' + k, String(i)]));
export const mapUniforms = (m: GroundMaps) => ({ tMat: { value: m.tMat }, tNoise: { value: m.tNoise }, tGlyph: { value: m.tGlyph }, uLay: { value: m.uLay }, uLo: { value: m.uLo }, uHi: { value: m.uHi } });

/** Vertex and fragment shaders. tLand: r shore, g height, b town, a field. */
export const LAND_FIELD_GLSL = /* glsl */ `
uniform sampler2D tLand; uniform vec4 uLand; // 1 / width of the field, 0.5, n, 0
vec4 landAt(vec2 p) { return textureLod(tLand, p * uLand.x + 0.5, 0.0); }
float shoreOf(vec4 l) { return (l.r * 255.0 - 128.0) * 2.0; }
float heightOf(vec4 l) { return l.g * 510.0; }
`;
/** Vertex and fragment shaders: what the crash has done. r soot and rubber, g dust and rubble, b broken glass, a dents (0.5 = the rim, 1 = the bottom). */
export const HURT_GLSL = /* glsl */ `
uniform highp sampler2DArray tHurt; uniform vec4 uHurt[4]; uniform float uHurts; // middle x, z, 1 / width, metres per texel
vec4 hurtLevel(vec2 p, int i) { return textureLod(tHurt, vec3((p - uHurt[i].xy) * uHurt[i].z + 0.5, float(i)), 0.0); }
float hurtEdge(vec2 p, int i) { vec2 q = abs(p - uHurt[i].xy) * uHurt[i].z * 2.0; return max(q.x, q.y); }
/** f: metres per pixel. The finest map that reaches this point and is not finer than the picture. */
vec4 hurtAt(vec2 p, float f) {
  int i = 0; for (; i < 3; i++) if (hurtEdge(p, i) < 0.97 && uHurt[i].w > f * 0.45) break;
  if (hurtEdge(p, i) > 0.99) return vec4(0.0);
  vec4 h = hurtLevel(p, i); if (i < 3) { float k = max(smoothstep(0.78, 0.96, hurtEdge(p, i)), smoothstep(0.9, 2.0, f / uHurt[i].w)); if (k > 0.01) h = mix(h, hurtLevel(p, i + 1), k); }
  return h;
}
/** Height of dented ground, metres: a bowl inside a low rim. */
float dent(float a) { return a < 0.004 ? 0.0 : 0.30 * smoothstep(0.0, 0.42, a) * smoothstep(0.72, 0.46, a) - 0.62 * smoothstep(0.52, 1.0, a); }
`;
export const FILTER_GLSL = /* glsl */ `
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** Share of a pixel (w metres) that is covered by |d| < hw. */
float bar(float d, float hw, float w) { return max(0.0, min(d + 0.5 * w, hw) - max(d - 0.5 * w, -hw)) / w; }
/** The same for a line that is 'on' metres long every 'per' metres. */
float dash(float s, float per, float on, float w) { vec2 e = vec2(s + 0.5 * w, s - 0.5 * w); e = floor(e / per) * on + min(mod(e, per), on); return clamp((e.x - e.y) / w, 0.0, 1.0); }
/** 1 inside (d < 0). */
float inside(float d, float w) { return clamp(0.5 - d / w, 0.0, 1.0); }
float box(vec2 p, vec2 h) { vec2 q = abs(p) - h; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
`;
export const MATERIAL_GLSL = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tMat; uniform sampler2D tNoise; uniform vec4 uLay[16]; uniform vec3 uLo[16], uHi[16];
struct Mat { float tone; vec2 slope; float h; };
Mat mat(int l, vec2 p, vec2 dx, vec2 dy) { vec4 k = uLay[l], t = textureGrad(tMat, vec3(p * k.x, float(l)), dx * k.x, dy * k.x); return Mat(t.r, (t.gb * 2.0 - 1.0039) * k.y, t.a); }
`;
/** Fragment shaders, after the surface is worked out: s = the surface so far, sl = its slope. */
export const WOUND_GLSL = /* glsl */ `
/** The scene of an accident: dust, soot, broken glass, torn up ground. Returns how much of the old surface (paint, puddles) is left. */
float wound(inout Surf s, inout vec2 sl, vec2 P, vec2 dx, vec2 dy, float f, vec4 nA, vec4 nB) {
  vec4 d = hurtAt(P, f); if (d.r + d.g + d.b + d.a < 0.006) return 1.0;
  Mat r = mat(M_rubble, P, dx, dy), k = mat(M_plates, P * 1.31, dx * 1.31, dy * 1.31); float fine = clamp(1.4 - f * 9.0, 0.0, 1.0);
  // broken ground: plates along the rim, stones and earth in the hollow
  float e = d.a, torn = smoothstep(0.10, 0.34, e + (k.h - 0.5) * 0.22 * fine), pit = smoothstep(0.50, 0.66, e + (r.h - 0.5) * 0.25);
  if (e > 0.01) { float h = 0.6 * max(uHurt[0].w, f), a = dent(hurtAt(P + vec2(h, 0.0), f).a) - dent(hurtAt(P - vec2(h, 0.0), f).a), b = dent(hurtAt(P + vec2(0.0, h), f).a) - dent(hurtAt(P - vec2(0.0, h), f).a);
    vec3 broken = mix(uLo[M_plates], uHi[M_plates], k.tone) * 1.15, earth = mix(uLo[M_dirt], uHi[M_dirt], r.tone * 0.8 + 0.1 * nA.r);
    s.albedo = mix(mix(s.albedo, broken, torn), earth, pit); s.rough = mix(s.rough, 0.93, torn); sl = mix(sl, k.slope * 1.4, torn); sl = mix(sl, r.slope, pit); sl += vec2(a, b) / (2.0 * h) * 0.9; s.ao *= mix(1.0, 0.45 + 0.55 * k.h, torn) * mix(1.0, 0.75, smoothstep(0.55, 1.0, e)); }
  // dust lies where it is low, rubble where there is much of it
  float du = smoothstep(0.04, 0.62, d.g + (nA.g - 0.5) * 0.34 * step(0.01, d.g)), grit = smoothstep(0.40, 0.80, d.g + (nA.r - 0.5) * 0.35 + (r.h - 0.5) * 0.7);
  s.albedo = mix(s.albedo, vec3(0.335, 0.312, 0.275) * (0.72 + 0.42 * nA.g) * (0.9 + 0.2 * r.tone), du * 0.80); s.albedo = mix(s.albedo, mix(uLo[M_rubble], uHi[M_rubble], r.tone), grit); s.rough = mix(s.rough, 0.95, du); sl = mix(sl, r.slope * 1.15, grit); s.ao *= mix(1.0, 0.35 + 0.65 * smoothstep(0.1, 0.6, r.h), grit);
  // soot and rubber
  float so = clamp(d.r * (0.78 + 0.5 * nA.g + 0.35 * (r.tone - 0.5) * fine), 0.0, 1.0); so = smoothstep(0.05, 0.95, so); s.albedo = mix(s.albedo, vec3(0.013, 0.012, 0.0115) + s.albedo * 0.06, so * 0.96); s.rough = mix(s.rough, 0.86, so * 0.7);
  // glass: thousands of cubes the size of a fingernail
  if (d.b > 0.01) { vec2 g = P * 41.0, id = floor(g); float n = h21(id), on = step(1.0 - 0.62 * d.b * d.b - 0.05 * d.b, n) * fine; vec2 t = vec2(h21(id + 3.1), h21(id + 7.7)) - 0.5; float far = d.b * (1.0 - fine) * 0.30; s.albedo = mix(s.albedo, vec3(0.42, 0.50, 0.48), on * 0.55 + far); s.rough = mix(s.rough, 0.08, on); sl = mix(sl, t * 1.1, on); s.rough = mix(s.rough, 0.35, far); }
  return (1.0 - du * 0.85) * (1.0 - torn) * (1.0 - grit);
}
/** Spilled fuel: r = metres inside / 8 + 0.5, g = heat. */
uniform sampler2D tWet; uniform vec4 uWet; // middle x, z, 1 / width, 1 = there is any
vec2 poolAt(vec2 P) { if (uWet.w < 0.5) return vec2(-4.0, 0.0); vec2 u = (P - uWet.xy) * uWet.z; if (max(abs(u.x), abs(u.y)) > 0.495) return vec2(-4.0, 0.0); vec4 t = textureLod(tWet, u + 0.5, 0.0); return vec2((t.r - 0.5) * 8.0, t.g); }
/** Returns how strong a mirror the pool makes of this point. */
float pool(inout Surf s, inout vec2 sl, vec2 P, vec4 nA) {
  vec2 q = poolAt(P); if (q.x < -0.6) return 0.0; float k = smoothstep(-0.10, 0.10, q.x), rim = smoothstep(-0.55, 0.0, q.x);
  float film = clamp(q.x * 1.3, 0.0, 1.0), n = fract(q.x * 0.55 + nA.r * 1.6); vec3 oil = 0.5 + 0.5 * cos(6.2831 * (n + vec3(0.0, 0.33, 0.67)));
  s.albedo *= mix(1.0, 0.34, rim); s.albedo += oil * 0.018 * k * film; s.rough = mix(s.rough, 0.045, k); sl *= 1.0 - 0.96 * k; sl += (nA.rg - 0.5) * 0.02 * k;
  if (q.y > 0.01) { s.emit += vec3(9.0, 2.6, 0.45) * q.y * (0.25 + 1.4 * smoothstep(0.45, 0.8, nA.r + 0.25 * sin(uTime * 7.0 + nA.g * 30.0))) * k; k *= 1.0 - q.y; }
  return k;
}
`;
