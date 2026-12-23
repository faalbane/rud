/**
 * The two places where the city gives up: dry hills round a dry lake in the east, a wooded hillside in the west. The ground itself is drawn with the land
 * of terrain.ts (WILD_GLSL paints it, wildPatch() lifts it); this file adds what grows and lies about on it, and what a rocket leaves behind there.
 *
 * Every height comes from groundHeight(), in GLSL from landH(), which is the same formula. Whoever changes one changes the other, or the pines start to hover.
 * Draw calls: far plants (one per site, two triangles each: a ray against a cone, not a picture of a tree), near firs, near shrubs, rocks, craters.
 */
import * as THREE from 'three';
import { DRY, WOODS, groundHeight } from '../../sim/ground.ts';
import { hash2 } from '../../sim/rng.ts';
import type { CityLayout, Quality, SimEvent } from '../../types.ts';
import { ENV_UNIFORMS, SUN_DIR } from '../env.ts';
import type { FrameCtx } from '../module.ts';
import { Craters, Culler, MAP, NOISE_GLSL, SCAR, SCAR_GLSL, addScar, clearScars } from './ground.ts';

const TAU = Math.PI * 2, f1 = (v: number) => v.toFixed(3), mix = (a: number, b: number, t: number) => a + (b - a) * t, clamp01 = (v: number) => Math.min(1, Math.max(0, v)), ss = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const dryD = (x: number, z: number) => Math.hypot(x - DRY.x, (z - DRY.z) * DRY.squash), woodD = (x: number, z: number) => Math.hypot(x - WOODS.x, (z - WOODS.z) * WOODS.squash);
/** h21() of NOISE_GLSL in single precision, so that shader and scatter agree. */
export function h21(x: number, y: number): number {
  const f = Math.fround, fr = (v: number) => f(v - Math.floor(v)); let a = fr(f(x * f(0.1031))), b = fr(f(y * f(0.1031))), c = a;
  const d = f(f(f(a * f(b + f(33.33))) + f(b * f(c + f(33.33)))) + f(c * f(a + f(33.33)))); a = f(a + d); b = f(b + d); c = f(c + d); return fr(f(f(a + b) * c));
}
/** How far the wild part reaches beyond its hill here, metres: spurs and bays, or both sites would look punched out of the street plan. Same as bay() in GLSL. */
function bay(x: number, z: number): number { const u = x / 118, v = z / 118, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b); return 210 * (mix(mix(h21(i, j), h21(i + 1, j), p), mix(h21(i, j + 1), h21(i + 1, j + 1), p), q) - 0.46); }
/** Metres outside the nearer of the two outlines, negative within. */
export const wildRim = (x: number, z: number): number => { const r = Math.min(dryD(x, z) - DRY.r, woodD(x, z) - WOODS.r); return r > 160 ? r : r - Math.max(0, bay(x, z)); };

/** The dirt road, as distance from the lake's middle over bearing: out of the gate, along the inside of the ring, over the top in the south-west, down to the first street. */
const ROAD: readonly [bearing: number, d: number][] = [[2.93, 138], [2.70, 172], [1.80, 232], [1.14, 300], [0.98, 372]];
/** Metres from the middle of the road, roughly; 1e3 where there is none. */
function roadAt(x: number, z: number): number {
  const a = Math.atan2((z - DRY.z) * DRY.squash, x - DRY.x), d = dryD(x, z); if (a > ROAD[0][0] || a < ROAD[ROAD.length - 1][0]) return 1e3;
  for (let i = 1; i < ROAD.length; i++) if (a >= ROAD[i][0]) { const [a0, d0] = ROAD[i - 1], [a1, d1] = ROAD[i], s = (d1 - d0) / (a1 - a0); return Math.abs(d - (d0 + (a - a0) * s)) / Math.hypot(1, s / d); } return 1e3;
}

const EL = SUN_DIR.y / Math.hypot(SUN_DIR.x, SUN_DIR.z), SX = SUN_DIR.x / Math.hypot(SUN_DIR.x, SUN_DIR.z), SZ = SUN_DIR.z / Math.hypot(SUN_DIR.x, SUN_DIR.z);
/** groundHeight() and what follows from it: slope, and how much sun gets over the hills. */
export const LANDH_GLSL = /* glsl */ `${NOISE_GLSL}
#ifndef RUD_LANDH
#define RUD_LANDH
const vec3 DRYC = vec3(${f1(DRY.x)}, ${f1(DRY.z)}, ${f1(DRY.squash)}), WOODC = vec3(${f1(WOODS.x)}, ${f1(WOODS.z)}, ${f1(WOODS.squash)});
float dryD(vec2 p) { return length((p - DRYC.xy) * vec2(1.0, DRYC.z)); } float woodD(vec2 p) { return length((p - WOODC.xy) * vec2(1.0, WOODC.z)); }
float bay(vec2 p) { p /= 118.0; vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return 210.0 * (mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + 1.0), f.x), f.y) - 0.46); }
float landH(vec2 p) {
  float d = dryD(p); if (d < ${f1(DRY.r)}) return d <= ${f1(DRY.flat)} ? 0.0 : ${f1(DRY.h)} * smoothstep(${f1(DRY.flat)}, ${f1(DRY.crest)}, d) * (1.0 - smoothstep(${f1(DRY.crest)}, ${f1(DRY.r)}, d)) * (0.78 + 0.16 * sin(p.x * 0.031 + p.y * 0.012) + 0.12 * sin(p.y * 0.043 - p.x * 0.009));
  d = woodD(p); return d >= ${f1(WOODS.r)} ? 0.0 : ${f1(WOODS.h)} * (1.0 - smoothstep(30.0, ${f1(WOODS.r)}, d)) * (0.8 + 0.2 * sin(p.x * 0.019 + 1.0) * sin(p.y * 0.023));
}
/** h = landH(p) */
vec3 landN(vec2 p, float h) { return normalize(vec3(h - landH(p + vec2(0.7, 0.0)), 0.7, h - landH(p + vec2(0.0, 0.7)))); }
/** The hills in the way of the evening sun: 1 = full sun at height y. */
float hillSun(vec2 p, float y) { float s = 1.0; for (int i = 0; i < 6; i++) { float t = 16.0 + 44.0 * float(i); s = min(s, 1.0 - smoothstep(-1.5 - t * 0.022, 1.0 + t * 0.022, landH(p + vec2(${f1(SX)}, ${f1(SZ)}) * t) - y - t * ${EL.toFixed(4)})); } return s; }
/** Metres from the middle of the dirt road, and the distance travelled along it. */
vec2 dirtRoad(vec2 p) {
  vec2 q = (p - DRYC.xy) * vec2(1.0, DRYC.z); float d = length(q), a = atan(q.y, q.x); if (a > ${f1(ROAD[0][0])} || a < ${f1(ROAD[ROAD.length - 1][0])}) return vec2(1e3, 0.0);
  ${ROAD.slice(1).map(([a1, d1], i) => { const [a0, d0] = ROAD[i], s = (d1 - d0) / (a1 - a0); return `if (a >= ${f1(a1)}) return vec2((d - ${f1(d0)} - (a - ${f1(a0)}) * ${f1(s)}) / sqrt(1.0 + ${f1(s * s)} / (d * d)), a * d);`; }).join('\n  ')}
  return vec2(1e3, 0.0);
}
#endif
`;

/** Paints the ground of both sites into gS, gn, gSun and gLight of groundMaterial(). wildMask() first, then wild(). */
export const WILD_GLSL = /* glsl */ `${LANDH_GLSL}
vec2 gWild = vec2(0.0); float gBay = 0.0; // how much desert, how much forest floor
void wildMask(vec2 p) {
  float a = dryD(p) - ${f1(DRY.r)}, b = woodD(p) - ${f1(WOODS.r)}; if (min(a, b) > 200.0) return; gBay = bay(p);
  float n = texture2D(tFbm, p / 260.0 + 0.13).r * 0.65 + texture2D(tFbm, p / 61.0).g * 0.35; n = clamp((n - 0.32) * 2.8, 0.0, 1.0); // tongues of it reach in between the last houses
  float fr = texture2D(tFbm, p / 7.0).b * 9.0; gWild = 1.0 - smoothstep(vec2(0.0), vec2(9.0, 7.0), vec2(a, b) - 6.0 - 50.0 * n - max(gBay, 0.0) + fr);
}
/** Round tufts with the evening shadow they throw: x = plant, y = shadow. ragged = texture2D(tDetail, p / 1.9), read by the caller because some call from a loop. */
vec2 tufts(vec2 p, vec2 ragged, float cell, float dens, float fm) {
  p += (ragged - 0.5) * 0.85 * clamp(1.4 - fm * 4.0, 0.0, 1.0); vec2 g = p / cell, id = floor(g), o = vec2(0.0); float k = clamp(1.5 - fm / cell * 1.6, 0.0, 1.0); if (k <= 0.0) return vec2(dens * 0.22, dens * 0.30);
  for (int j = 0; j < 2; j++) { vec2 c = id + vec2(float(j) * ${SX < 0 ? '-1.0' : '1.0'}, 0.0); float h = h21(c + 0.7); if (h > dens) continue; vec2 q = p - (c + 0.3 + 0.4 * vec2(h21(c + 3.1), h21(c + 5.9))) * cell; float r = cell * (0.07 + 0.13 * fract(h * 71.0)); o.x = max(o.x, smoothstep(r, r * 0.75 - fm, length(q)));
    float l = dot(q, vec2(${f1(-SX)}, ${f1(-SZ)})), w = abs(dot(q, vec2(${f1(SZ)}, ${f1(-SX)}))); o.y = max(o.y, smoothstep(r, r * 0.5 - fm, w) * smoothstep(0.0, r, l) * smoothstep(r * 5.0, r * 1.5, l)); }
  return mix(vec2(dens * 0.22, dens * 0.30), o, k);
}
/** Loose stones, one per cell at most: domes with a sunny side, a shadow, and no two alike. */
void stones(vec2 p, float cell, float dens, float fm, vec3 tint, inout vec3 alb, inout vec2 bump) {
  float k = clamp(1.6 - fm / cell * 5.0, 0.0, 1.0); if (k <= 0.0) return; vec2 g = p / cell, c = floor(g); float h = h21(c + 0.31); if (h > dens) return; float a = h21(c + 7.7), an = a * 6.28; vec2 q = (g - c - 0.32 - 0.36 * vec2(a, h21(c + 2.9))) * cell; float r = cell * (0.09 + 0.20 * fract(h * 53.0));
  vec2 u = vec2(q.x * cos(an) - q.y * sin(an), (q.x * sin(an) + q.y * cos(an)) * 1.45); float d = max(length(u), max(abs(u.x) * 0.95 + abs(u.y) * 0.45, abs(u.y) * 1.12)) / r, in_ = smoothstep(1.0 + fm / r, 1.0 - fm / r, d), l = dot(q, vec2(${f1(-SX)}, ${f1(-SZ)})), w = abs(dot(q, vec2(${f1(SZ)}, ${f1(-SX)}))), sh = smoothstep(r, r * 0.7, w) * smoothstep(0.0, r * 0.5, l) * smoothstep(r * 4.5, r * 1.2, l) * (1.0 - in_);
  alb *= 1.0 - 0.5 * sh * k; alb = mix(alb, tint * (0.65 + 0.7 * a), in_ * k * 0.9); bump = mix(bump, -q / r * 0.85, in_ * k); // the slope of a dome
}
void desert(vec2 p, float y, float steep, float fm, inout vec3 alb, inout vec2 bump, inout float open_) {
  vec2 q = (p - DRYC.xy) * vec2(1.0, DRYC.z); float d = length(q), ang = atan(q.y, q.x) / 6.2831853; vec2 T = vec2(-q.y, q.x) / max(d, 1.0); float side = smoothstep(0.012, 0.12, steep);
  vec4 a = texture2D(tFbm, p / 210.0), b = texture2D(tFbm, p / 43.0), c = texture2D(tFbm, p / 9.7), e = texture2D(tDetail, p / 3.3);
  // gullies: water runs down here once a year and makes the most of it
  float lod = max(2.0, log2(fm * 10.0)); float wander = (a.r - 0.5) * 0.55; vec2 gu = vec2(ang * 26.0 + wander, d / 230.0 + a.g * 0.12), gv = vec2(ang * 83.0 + wander * 2.0, d / 95.0); float g1 = textureLod(tFbm, gu, lod).r, g2 = textureLod(tFbm, gv, lod + 1.8).g, G = (g1 - 0.5) * 1.5 + (g2 - 0.5) * 0.9;
  float dG = (textureLod(tFbm, gu + vec2(0.030, 0.0), lod).r - g1) * 1.5 + (textureLod(tFbm, gv + vec2(0.045, 0.0), lod + 1.8).g - g2) * 0.9; bump += T * dG * 2.3 * side + (b.rg - 0.5) * 0.30 + (c.rg - 0.5) * 0.34 * clamp(1.4 - fm * 0.7, 0.0, 1.0) + (e.rg - 0.5) * 0.85 * clamp(1.2 - fm * 3.0, 0.0, 1.0) + (texture2D(tDetail, p / 0.9).rg - 0.5) * 0.6 * clamp(1.2 - fm * 9.0, 0.0, 1.0);
  alb = mix(vec3(0.225, 0.146, 0.088), vec3(0.345, 0.246, 0.158), smoothstep(0.30, 0.70, a.r * 0.45 + b.g * 0.55));
  float bed = y + (a.g - 0.5) * 15.0 + (b.r - 0.5) * 6.0, st = sin(bed * 0.62) * 0.6 + sin(bed * 1.7 + 1.0) * 0.4; alb *= mix(vec3(1.0), mix(vec3(0.72, 0.62, 0.56), vec3(1.22, 1.16, 1.08), 0.5 + 0.5 * st), side * 0.75); // old sea floors, one on top of the other
  float rock = smoothstep(0.15, 0.25, steep + (b.b - 0.5) * 0.20 + G * 0.09), crack = smoothstep(0.50, 0.62, c.g) * clamp(1.3 - fm * 0.6, 0.0, 1.0); alb = mix(alb, vec3(0.150, 0.093, 0.062) * (0.75 + 0.6 * smoothstep(-0.3, 0.6, st)) * (1.0 - 0.5 * crack), rock * 0.85); bump += (c.ba - 0.5) * 1.1 * rock * clamp(1.5 - fm * 0.6, 0.0, 1.0);
  float scree = side * (1.0 - rock) * smoothstep(0.02, -0.42, G + (b.a - 0.5) * 0.5), fan = smoothstep(40.0, 6.0, abs(d - ${f1(DRY.r + 6)})) * 0.35 + smoothstep(26.0, 4.0, abs(d - ${f1(DRY.flat + 10)})) * 0.55; scree = max(scree, fan * smoothstep(0.42, 0.62, b.g)); float stone = smoothstep(0.56, 0.74, e.b) * clamp(1.3 - fm * 2.4, 0.0, 1.0);
  alb = mix(alb, vec3(0.300, 0.246, 0.190) * (0.74 + 0.40 * c.b + 0.45 * stone), scree * 0.85); alb *= 1.0 - 0.38 * smoothstep(0.35, 0.8, e.a) * clamp(1.2 - fm * 3.0, 0.0, 1.0); alb *= mix(1.0, 0.74 + 0.52 * smoothstep(-0.5, 0.45, G), side);
  // what grows: grey sage and dead grass, more of it where the water ends up
  float wet = smoothstep(0.40, 0.66, b.g * 0.5 + a.b * 0.5 + 0.14 * smoothstep(0.1, -0.4, G) * side) * (1.0 - rock) * smoothstep(${f1(DRY.flat + 4)}, ${f1(DRY.flat + 40)}, d); alb = mix(alb, vec3(0.235, 0.195, 0.098), wet * 0.45);
  vec2 r1 = texture2D(tDetail, p / 1.9).rg, r2 = texture2D(tDetail, (p + 40.0) / 1.9).rg, t = vec2(0.0); for (int i = 0; i < 2; i++) t = max(t, tufts(i == 0 ? p : p + 40.0, i == 0 ? r1 : r2, i == 0 ? 3.1 : 7.3, i == 0 ? 0.20 + 0.45 * wet : 0.15 + 0.5 * wet, fm)); t *= step(${f1(DRY.flat + 2)}, d); alb = mix(alb * (1.0 - 0.55 * t.y), mix(vec3(0.060, 0.062, 0.034), vec3(0.135, 0.125, 0.070), c.r), t.x * 0.8); bump *= 1.0 - 0.4 * t.x;
  float loose = step(${f1(DRY.flat)}, d) * (0.10 + 0.55 * scree + 0.25 * side * (1.0 - wet));
  for (int i = 0; i < 3; i++) stones(p + (i == 0 ? 0.0 : i == 1 ? 9.0 : 31.0), i == 0 ? 0.55 : i == 1 ? 1.7 : 5.3, loose * (i == 0 ? 1.2 : i == 1 ? 0.9 : 0.7), fm, i == 0 ? vec3(0.270, 0.200, 0.145) : i == 1 ? vec3(0.250, 0.180, 0.125) : vec3(0.215, 0.150, 0.102), alb, bump);
  // the lake's edge: the same mud and salt as the bed that oddBase.ts lays over it
  float in_ = d / ${f1(DRY.flat)} + (b.r - 0.5) * 0.10; alb = mix(mix(vec3(0.33, 0.285, 0.225), vec3(0.42, 0.395, 0.355), 0.5 * smoothstep(0.7, 0.93, in_)), alb, smoothstep(0.93, 1.06, in_)); bump *= mix(0.25, 1.0, smoothstep(0.93, 1.06, in_));
  // two ruts, a crown of weeds, and the bank the grader left
  vec2 rd = dirtRoad(p); float rx = abs(rd.x + (b.g - 0.5) * 1.6), aa = max(fm, 0.12), on = smoothstep(3.6 + aa, 3.1 - aa * 0.5, rx + (c.r - 0.5) * 1.2); if (rx < 12.0) {
    float rut = bar(rx - 1.05, 0.30, aa); vec3 dirt = vec3(0.390, 0.300, 0.205) * (0.80 + 0.35 * c.g + 0.12 * stone) * (1.0 - 0.32 * rut) * (1.0 - 0.20 * bar(rx, 0.35, aa) * smoothstep(0.45, 0.6, c.b)); alb = mix(alb, dirt, on * 0.94); bump = mix(bump, (c.rg - 0.5) * 0.35 + T * rut * 0.25, on); alb *= 1.0 - 0.34 * smoothstep(3.0, 3.8, rx) * smoothstep(6.5, 4.0, rx) * side; }
  bump /= 1.0 + 0.9 * length(bump); open_ = 0.80 + 0.35 * smoothstep(-0.5, 0.4, G);
}
void forest(vec2 p, float y, float fm, inout vec3 alb, inout vec2 bump, inout float open_) {
  vec4 a = texture2D(tFbm, p / 120.0), b = texture2D(tFbm, p / 23.0), c = texture2D(tFbm, p / 5.1), e = texture2D(tDetail, p / 1.7); float r = woodD(p) - ${f1(WOODS.r)} - gBay, deep = smoothstep(22.0, -26.0, r + (a.g - 0.5) * 50.0), moss = smoothstep(0.42, 0.60, b.r * 0.6 + a.r * 0.4), near_ = clamp(1.3 - fm * 1.6, 0.0, 1.0);
  vec3 litter = mix(vec3(0.074, 0.046, 0.026), vec3(0.118, 0.078, 0.043), c.r * 0.6 + e.b * 0.5 * near_), green = mix(vec3(0.030, 0.043, 0.013), vec3(0.058, 0.074, 0.022), c.g); alb = mix(litter, green, moss * 0.85); alb *= 1.0 - 0.45 * smoothstep(0.4, 0.8, e.a) * near_;
  alb = mix(mix(vec3(0.088, 0.092, 0.036), vec3(0.135, 0.120, 0.055), c.b) * (0.75 + 0.4 * b.g), alb, deep); // rough grass out in the open
  vec2 t = tufts(p, texture2D(tDetail, p / 1.9).rg, 2.3, 0.55, fm); alb = mix(alb, vec3(0.026, 0.044, 0.014), t.x * 0.65); alb *= 1.0 - 0.3 * t.y * (1.0 - deep); stones(p + 13.0, 0.7, 0.35 * deep, fm, vec3(0.070, 0.046, 0.028), alb, bump);
  // from high up the floor is what one sees between the crowns: nearly nothing
  alb = mix(alb, vec3(0.012, 0.018, 0.008), deep * smoothstep(0.35, 1.6, fm) * 0.75); float far_ = smoothstep(0.25, 1.4, fm); open_ = mix(1.0, mix(1.55, 0.34, far_), deep); alb *= mix(1.35, 1.0, far_); bump += (b.rg - 0.5) * 0.7 + (c.rg - 0.5) * 0.6 * near_ + (e.rg - 0.5) * 0.7 * near_;
}
/** To be called after groundSurf(); mesh = the normal and height of the triangle, which a crater has of its own. */
void wild(vec3 wp, vec3 mesh, float fm, inout vec3 gn) {
  float k = max(gWild.x, gWild.y); if (k <= 0.0) return; vec2 p = wp.xz, bump = vec2(0.0); float y = landH(p), open_ = 1.0, sun; vec3 alb = vec3(0.1), slope = landN(p, y), N = normalize(mix(slope, mesh, smoothstep(0.35, 0.9, abs(wp.y - y))));
  sun = hillSun(p, wp.y);
  if (gWild.x > gWild.y) desert(p, y, 1.0 - slope.y, fm, alb, bump, open_); else { forest(p, y, fm, alb, bump, open_); float r = woodD(p) - ${f1(WOODS.r)} - gBay; sun *= mix(1.0, 0.9 * smoothstep(0.54, 0.64, texture2D(tFbm, vec2(dot(p, vec2(${f1(SZ)}, ${f1(-SX)})) / 11.0, dot(p, vec2(${f1(SX)}, ${f1(SZ)})) / 70.0)).r), smoothstep(30.0, -20.0, r)); }
  gS.alb = mix(gS.alb, alb, k); gS.n = mix(gS.n, bump, k); gS.rough = mix(gS.rough, 0.96, k); gS.puddle *= 1.0 - k; gS.metal *= 1.0 - k; gS.road *= 1.0 - k; gDamp *= 1.0 - k; gn = normalize(mix(gn, N, k)); gLight = mix(gLight, vec4(0.0, 0.0, 0.0, open_), k); gEmit *= 1.0 - k; gSun = mix(gSun, sun, k);
}
`;

/** The raised ground of both sites: rings of triangles over the parts that terrain.ts leaves out of the flat land. aZone = -1 says so to the shader. */
export function wildPatches(mat: THREE.Material, low: boolean): THREE.Mesh[] {
  const ring = (cx: number, cz: number, squash: number, d0: number, d1: number, rows: number, seg: number, name: string): THREE.Mesh => {
    const P: number[] = [], N: number[] = [], idx: number[] = []; for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU, d = mix(d0, d1, j / rows), x = cx + Math.cos(a) * d, z = cz + (Math.sin(a) * d) / squash, y = groundHeight(x, z), nx = groundHeight(x - 1, z) - groundHeight(x + 1, z), nz = groundHeight(x, z - 1) - groundHeight(x, z + 1), l = Math.hypot(nx, 2, nz); P.push(x, y, z); N.push(nx / l, 2 / l, nz / l); if (i && j) { const q = j * (seg + 1) + i, o = q - seg - 1; idx.push(o - 1, o, q - 1, o, q, q - 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aZone', new THREE.BufferAttribute(new Float32Array(P.length / 3).fill(-1), 1)); g.setIndex(idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; m.matrixAutoUpdate = false; return m;
  };
  return [ring(DRY.x, DRY.z, DRY.squash, DRY.flat - 1.5, DRY.r + 1.5, low ? 17 : 24, low ? 84 : 132, 'wild-dry'), ring(WOODS.x, WOODS.z, WOODS.squash, 0, WOODS.r + 1.5, low ? 17 : 26, low ? 84 : 120, 'wild-woods')];
}
/** Where the flat land has to make room for them. */
export const WILD_HOLE_GLSL = /* glsl */ `bool wildHole(vec2 p) { float d = dryD(p); return (d > ${f1(DRY.flat + 1)} && d < ${f1(DRY.r - 1)}) || woodD(p) < ${f1(WOODS.r - 1)}; }`;

// ───────────────────────────── What grows there ─────────────────────────────

const enum Kind { Fir, Shrub, Leafy, Fern, Rock }
/** Scars, wind and the numbers both plant shaders share. aI = foot, height. aJ = radius, seed, kind, tint. */
const PLANT_VS = /* glsl */ `${LANDH_GLSL}${SCAR_GLSL}
attribute vec4 aI, aJ; uniform float uTime, uZoom; uniform vec4 uNear; varying vec3 vO, vRay; flat varying vec4 vP; varying vec4 vQ;
/** x = 1 gone, y = burnt, zw = the way it fell. */
vec4 burnt(vec3 p) { vec4 o = vec4(0.0); for (int i = 0; i < uScars; i++) { vec4 s = uScar[i]; vec2 v = p.xz - s.xy; float d = length(v), r = s.z; if (d > r * 4.2) continue; o.x = max(o.x, step(d, r * 1.15)); o.y = max(o.y, smoothstep(r * 4.2, r * 3.0, d)); o.zw += v / max(d, 0.1) * smoothstep(r * 3.1, r * 1.9, d + aJ.y * r); } return o; }
`;
/** Fir, sage or oak: which green, which brown. */
const TINT_GLSL = /* glsl */ `vec3 plantTint(float kind, float seed, float tint) { vec3 c = kind < 0.5 ? mix(vec3(0.016, 0.030, 0.013), vec3(0.034, 0.047, 0.017), tint) : kind < 1.5 ? mix(vec3(0.070, 0.072, 0.042), vec3(0.150, 0.132, 0.072), tint) : kind < 2.5 ? mix(vec3(0.015, 0.025, 0.009), vec3(0.034, 0.038, 0.012), tint) : mix(vec3(0.030, 0.058, 0.016), vec3(0.070, 0.082, 0.024), tint); return c * (0.8 + 0.4 * seed); }`;

/** Plants from afar: a quad facing the camera, in which the ray meets a cone or an egg. Holds up from the side, from above and from a kilometre away. */
function farPlants(uniforms: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9 }); m.customProgramCacheKey = () => 'wild-far';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, ENV_UNIFORMS, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${PLANT_VS}`).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);').replace('#include <begin_vertex>', /* glsl */ `
      float H = aI.w, R = aJ.x; vec4 hurt = burnt(aI.xyz); if (hurt.y > 0.0) H *= (1.0 - 0.45 * hurt.y * aJ.y) * (1.0 - 0.82 * smoothstep(0.05, 0.45, length(hurt.zw))); /* blown over: from here, a low black heap */ vec3 C = aI.xyz + vec3(0.0, aI.w * 0.5, 0.0), D = cameraPosition - C; float dist = length(D) * uZoom; D /= length(D); vec3 X = normalize(vec3(D.z, 0.0, -D.x) + vec3(1e-5, 0.0, 0.0)), Y = cross(D, X);
      bool cut = hurt.x > 0.5 || dist < (aJ.z < 0.5 ? uNear.x : aJ.z < 1.5 ? uNear.y : 0.0); vec3 transformed = aI.xyz + vec3(0.0, H * 0.5, 0.0) + X * position.x * R * 1.05 + Y * position.y * (H * 0.5 * Y.y + R * abs(D.y)); vO = transformed - aI.xyz; vRay = transformed - cameraPosition; vP = vec4(H, R, aJ.z, aJ.y); vQ = vec4(aJ.w, hurt.y, hillSun(aI.xz, aI.y + H * 0.7), 1.0);`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nif (cut) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE_GLSL}${TINT_GLSL}\nvarying vec3 vO, vRay; flat varying vec4 vP; varying vec4 vQ; uniform sampler2D tFbm; uniform vec3 uSunDir, uSunColor; vec3 pN; float pSun;`)
      .replace('#include <map_fragment>', /* glsl */ `{
        vec3 d = normalize(vRay), p; float H = vP.x, R = vP.y, seed = vP.w, fm = length(fwidth(vO)), dk = clamp(1.6 - fm * 1.8, 0.0, 1.0), shade; bool fir = vP.z < 0.5;
        if (fir) {
          vec3 o = vO - vec3(0.0, H, 0.0); float k = R / H, k2 = k * k, A = dot(d.xz, d.xz) - k2 * d.y * d.y, B = dot(o.xz, d.xz) - k2 * o.y * d.y, q = B * B - A * (dot(o.xz, o.xz) - k2 * o.y * o.y); if (q < 0.0) discard; q = sqrt(q); float t0 = (-B - q) / A, t1 = (-B + q) / A, t = min(t0, t1); if (o.y + t * d.y > 0.0) t = max(t0, t1); p = o + t * d; if (p.y > 0.0) discard;
          float h = -p.y / H, a = atan(p.z, p.x) + seed * 40.0, r = max(length(p.xz), 1e-3), n = textureLod(tFbm, vec2(a * 0.36, h * 1.7) + seed * 7.0, 2.0).r, L = h * (5.0 + H * 0.28) + n * 1.5, lay = fract(L), br = 0.5 + 0.5 * sin(a * (5.0 + floor(3.0 * seed)) + floor(L) * 2.4);
          vec2 hv = normalize(d.xz + 1e-5); float w = sqrt(max(0.0, 1.0 - pow(dot(p.xz / r, hv), 2.0))), up = d.y * d.y, rf = mix(0.60, 0.96, lay) * (0.74 + 0.28 * br) + 0.10 * n; if (w > mix(mix(0.90, rf, 0.35 + 0.65 * dk), 1.3, up) || h > 0.70 + 0.18 * br + 0.24 * n) discard;
          pN = normalize(vec3(p.x / r, k + 0.55, p.z / r) + (br - 0.5) * 0.9 * dk * vec3(-p.z, 0.0, p.x) / r); shade = mix(0.72, (0.30 + 0.85 * lay) * (0.70 + 0.45 * br), dk) * (0.22 + 0.95 * smoothstep(0.95, 0.10, h)); pSun = smoothstep(0.85, 0.25, h);
        } else {
          float cy = vP.z < 1.5 ? 0.44 : 0.60, ry = vP.z < 1.5 ? 0.54 : 0.40; vec3 S = vec3(R, H * ry, R), o = (vO - vec3(0.0, H * cy, 0.0)) / S, e = d / S; float A = dot(e, e), B = dot(o, e), q = B * B - A * (dot(o, o) - 1.0); if (q < 0.0) discard; p = o + e * (-B - sqrt(q)) / A; pN = normalize(p / S); float a = atan(p.z, p.x) * 0.5, n = textureLod(tFbm, vec2(a, p.y * 0.45) + seed * 9.0, 2.6).r * 0.6 + textureLod(tFbm, vec2(a * 2.6, p.y * 1.3) + seed * 5.0, 2.6).g * 0.4, w = 1.0 - abs(dot(pN, d));
          if (w > mix(0.95, vP.z < 1.5 ? 0.24 + 1.20 * n : 0.10 + 1.45 * n, dk)) discard; if (p.y < -0.96) discard; pN = normalize(pN + vec3(0.0, 0.35, 0.0) + (n - 0.5) * 2.0 * dk * vec3(p.z, 0.4, -p.x)); shade = (0.42 + 0.68 * smoothstep(-0.9, 0.5, p.y)) * mix(1.0, smoothstep(0.24, 0.62, n) * 1.5, dk); pSun = smoothstep(-0.8, 0.2, p.y);
        }
        diffuseColor.rgb = plantTint(vP.z, seed, vQ.x) * shade * 1.25; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.010, 0.009, 0.008), vQ.y * 0.94); pSun *= vQ.z; }`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(pN, 0.0)).xyz);')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= pSun;'))
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.12; reflectedLight.indirectSpecular *= 0.35;') // needles and soot do not shine
      .replace('#include <emissivemap_fragment>', '{ vec3 d = normalize(vRay); float b = pow(max(dot(d, uSunDir), 0.0), 6.0); totalEmissiveRadiance += uSunColor * diffuseColor.rgb * b * pSun * pow(1.0 - abs(dot(pN, d)), 2.0) * 1.4; }'); // the sun behind a fir gives it an outline
  }; return m;
}

/** Near plants and rocks: real geometry, one program. aT = along the branch, across it, length (m per radius), what it is: 0 trunk, 1 needles, 2 the dark inside, 3 leaves, 4 stone. */
function nearPlants(uniforms: Record<string, THREE.IUniform>): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const place = /* glsl */ `
    float H = aI.w, R = aJ.x, ya = aJ.y * 40.0, cy_ = cos(ya), sy_ = sin(ya); vec4 hurt = burnt(aI.xyz); vec3 transformed = position * vec3(R, H, R); transformed.xz = mat2(cy_, -sy_, sy_, cy_) * transformed.xz;
    if (aJ.z != ${Kind.Rock}.0) { float sway = aT.x * (aJ.z < 0.5 ? 0.045 : 0.035); transformed += vec3(sin(uTime * 1.2 + aI.x + position.y * 5.0), 0.5 * sin(uTime * 2.3 + aI.z + position.x * 9.0), cos(uTime * 0.9 + aI.z)) * sway; }
    if (aJ.z < 0.5 && dot(hurt.zw, hurt.zw) > 0.02) { float l = length(hurt.zw), an = min(1.0, l * 1.5) * (1.35 + 0.15 * aJ.y); vec2 f = hurt.zw / l; float al = dot(transformed.xz, f), c = cos(an), s = sin(an), y = transformed.y; transformed.y = y * c - al * s + 0.4; transformed.xz += f * (al * c + y * s - al); } // felled, away from the noise
    if (hurt.y > 0.3 && aT.w > 0.5 && aT.w < 3.5 && fract(aJ.y * 37.0 + aT.z * 91.0) < hurt.y * 0.75) transformed *= 0.0; if (hurt.x > 0.5) transformed *= 0.0; transformed += aI.xyz;`;
  const cut = /* glsl */ `
    if (vT.w > 0.5 && vT.w < 3.5) { float d = vPx * 909.0, k = vT.w > 1.5 && vT.w < 2.5 ? smoothstep(9.0, 26.0, d) : smoothstep(1.6, 5.0, d); if (k < 1.0 && h21(gl_FragCoord.xy) >= k) discard; } // nothing in the camera's eye
    if (vT.w > 0.5 && vT.w < 1.5) { // a fir branch: a stem, twigs swept forward, needles that make them ragged
      float L = vT.z, u = vT.x, y = vT.y, x = u * L - y * L * 0.40, i = x / 0.24, id = floor(i), f = abs(fract(i) - 0.5), rd = h21(vec2(id + (vSide > 0.0 ? 31.0 : 0.0), floor(vP.w * 977.0) + floor(L * 53.0))), reach = min(1.0, 0.35 + 2.4 * u) * pow(clamp(1.0 - x / L, 0.0, 1.0), 0.7) * (0.62 + 0.42 * rd), far_ = clamp(vPx * 5.0 - 0.15, 0.0, 1.0);
      float fuzz = 0.5 + 0.5 * sin(y * L * 60.0 + f * 40.0); if (y > 0.05 + 0.03 * fuzz && (y > reach || f > mix(0.20 + 0.20 * fuzz - 0.12 * y / max(reach, 0.01), 0.47, far_))) discard;
    } else if (vT.w > 2.5 && vT.w < 3.5) { // a sprig: leaves in pairs for a fern, anyhow for sage
      float u = vT.x, y = vT.y, n = vP.z > 2.5 ? 13.0 : 7.0, i = u * n + (vP.z > 2.5 ? -y * 1.2 : (vSide > 0.0 ? 0.5 : 0.0) - y * 2.0), f = abs(fract(i) - 0.5) * 2.0, reach = vP.z > 2.5 ? pow(1.0 - u, 0.65) * min(1.0, 0.3 + 4.0 * u) : (0.45 + 0.55 * h21(vec2(floor(i), floor(vP.w * 977.0) + floor(vT.z * 71.0)))) * min(1.0, 0.25 + 2.0 * u), fz = clamp(1.4 - vPx * 25.0, 0.0, 1.0); if (y > 0.05 && (y > reach || f > mix(0.9, 0.85 - 0.55 * y / max(reach, 0.01), fz))) discard; }`;
  const vary = 'varying vec4 vT; varying vec3 vNw, vWo; varying float vPx, vSide;', mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); mat.customProgramCacheKey = () => 'wild-near'; depth.customProgramCacheKey = () => 'wild-near-d';
  const vs = (v: string, d: string) => v.replace('#include <common>', `#include <common>\n${PLANT_VS} attribute vec4 aT; ${vary}`).replace('#include <begin_vertex>', `${place}\n vO = transformed - aI.xyz; vRay = transformed - cameraPosition; vP = vec4(H, R, aJ.z, aJ.y); vT = vec4(aT.x, abs(aT.y), aT.z * R, aT.w); vSide = aT.y; vWo = transformed; ${d}`);
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, ENV_UNIFORMS, uniforms);
    s.vertexShader = vs(s.vertexShader, 'vPx = length(vRay) * 0.0011; vNw = normalize(vec3(cy_ * normal.x + sy_ * normal.z, normal.y, -sy_ * normal.x + cy_ * normal.z)); vQ = vec4(aJ.w, hurt.y, hillSun(aI.xz, aI.y + H * 0.7), 1.0);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE_GLSL}${TINT_GLSL}\n${vary} varying vec3 vO, vRay; flat varying vec4 vP; varying vec4 vQ; uniform sampler2D tFbm, tDetail; uniform vec3 uSunDir, uSunColor; float pSun; vec3 pN;`)
      .replace('#include <map_fragment>', /* glsl */ `{ ${cut} float h = clamp(vO.y / vP.x, 0.0, 1.0); pN = normalize(vNw); pSun = vQ.z; float kind = vP.z;
        if (kind > 3.5) { vec4 a = texture2D(tFbm, vWo.xz / 2.7 + vWo.y * 0.31), b = texture2D(tDetail, vWo.zy / 1.3); bool woods = vWo.x < 0.0; diffuseColor.rgb = (woods ? vec3(0.085, 0.085, 0.080) : mix(vec3(0.200, 0.128, 0.084), vec3(0.330, 0.240, 0.165), vQ.x)) * (0.55 + 0.7 * a.r + 0.35 * b.b) * (0.45 + 0.55 * smoothstep(0.0, 0.5, h)); if (woods) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030, 0.048, 0.014), smoothstep(0.35, 0.75, pN.y * 0.6 + a.g * 0.5)); pN = normalize(pN + vec3(a.g - 0.5, 0.0, a.b - 0.5) * 0.9 + vec3(b.r - 0.5, b.g - 0.5, 0.0) * 0.5); }
        else if (vT.w < 0.5) diffuseColor.rgb = vec3(0.105, 0.076, 0.058) * (0.7 + 0.6 * texture2D(tFbm, vec2(atan(vO.z, vO.x) * 0.4, vO.y * 0.12) + vP.w).b);
        else { vec3 c = plantTint(kind, vP.w, vQ.x); if (vT.w > 1.5 && vT.w < 2.5) diffuseColor.rgb = c * 0.28; else { diffuseColor.rgb = c * (0.55 + 0.95 * vT.x) * (0.85 + 0.3 * h21(floor(vT.zx * vec2(97.0, 9.0)))) * 1.35; } if (kind > 2.5) diffuseColor.rgb *= 1.7; if (kind < 0.5) { diffuseColor.rgb *= 0.70 + 0.45 * smoothstep(0.05, 0.75, h); pSun *= smoothstep(0.15, 0.7, h); } if (!gl_FrontFacing) pN = normalize(pN * vec3(0.7, 0.4, 0.7)); }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.010, 0.009, 0.008), vQ.y * (kind > 3.5 ? 0.75 : 0.94)); }`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(pN, 0.0)).xyz);')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= pSun;'))
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.12; reflectedLight.indirectSpecular *= 0.35;') // needles and soot do not shine
      .replace('#include <emissivemap_fragment>', 'if (vP.z < 3.5 && vT.w > 0.5) { vec3 d = normalize(vRay); totalEmissiveRadiance += uSunColor * diffuseColor.rgb * pow(max(dot(d, uSunDir), 0.0), 5.0) * pSun * 0.9; }');
  };
  depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, ENV_UNIFORMS, uniforms); s.vertexShader = vs(s.vertexShader, 'vPx = 0.03;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE_GLSL}\n${vary} flat varying vec4 vP;`).replace('#include <map_fragment>', cut); };
  return { mat, depth };
}

/** Modelled 1 high and 1 wide; the instance scales it. */
class Kit {
  private P: number[] = []; private N: number[] = []; private T: number[] = []; private I: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, l: number, kind: number): number { const k = Math.hypot(nx, ny, nz) || 1; this.P.push(x, y, z); this.N.push(nx / k, ny / k, nz / k); this.T.push(u, v, l, kind); return this.P.length / 3 - 1; }
  tri(a: number, b: number, c: number): void { this.I.push(a, b, c); }
  cone(r: number, y0: number, y1: number, seg: number, kind: number): void { const a: number[] = []; for (let i = 0; i <= seg; i++) { const t = (i / seg) * TAU; a.push(this.vert(Math.cos(t) * r, y0, Math.sin(t) * r, Math.cos(t), 0.2, Math.sin(t), 0, 0, 0, kind)); } const top = this.vert(0, y1, 0, 0, 1, 0, 0, 0, 0, kind); for (let i = 0; i < seg; i++) this.tri(a[i], top, a[i + 1]); }
  /** A leaf folded along its stem, `n` pieces long: out, up and then down again. */
  blade(a: number, y: number, len: number, wide: number, rise: number, droop: number, fold: number, n: number, kind: number): void {
    const c = Math.cos(a), s = Math.sin(a); let last: number[] | null = null; for (let i = 0; i <= n; i++) { const u = i / n, d = u * len, yy = y + rise * u - droop * u * u, w = wide * (n > 1 || i < n ? 1 : 1), row = [-1, 0, 1].map((v) => this.vert(c * d - s * v * w, yy - Math.abs(v) * fold, s * d + c * v * w, c * 0.45 - s * v * 0.75, 0.85, s * 0.45 + c * v * 0.75, u, v, len, kind)); if (last) for (let k = 0; k < 2; k++) { this.tri(last[k], row[k], row[k + 1]); this.tri(last[k], row[k + 1], last[k + 1]); } last = row; }
  }
  get triangles(): number { return this.I.length / 3; }
  build(): THREE.BufferGeometry { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(this.T, 4)); g.setIndex(this.I); return g; }
}
function firGeo(levels: number, per: number): THREE.BufferGeometry {
  const k = new Kit(); k.cone(0.085, -0.02, 0.9, 5, 0); k.cone(0.36, 0.17, 0.80, 6, 2); let q = 0; for (let j = 0; j < levels; j++) { const t = j / levels, n = Math.max(3, Math.round(per - 2.2 * t)), L = 1.08 * (1 - t) ** 0.85 + 0.08; for (let i = 0; i < n; i++) { const r = hash2(q, 31), a = (i / n) * TAU + j * 2.4 + r * 0.5, l = L * (0.72 + 0.42 * hash2(q, 32)); k.blade(a, 0.13 + 0.84 * t + (hash2(q, 33) - 0.5) * 0.04, l, l * 0.44, 0.02 + 0.05 * t, 0.075 * l + 0.02, 0.035 * l, 1, 1); q++; } } return k.build();
}
function shrubGeo(n: number, bits: number): THREE.BufferGeometry { const k = new Kit(); for (let i = 0; i < n; i++) { const up = hash2(i, 41), a = i * 2.39996 + hash2(i, 42) * 0.6, l = 0.55 + 0.5 * hash2(i, 43); k.blade(a, 0.02, l * (1 - 0.45 * up), 0.20 + 0.10 * hash2(i, 44), 0.75 + 0.75 * up, 0.35 + 0.35 * (1 - up), 0.05, bits, 3); } return k.build(); }
function rockGeo(detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = hash2(Math.round(x * 40) + 7, Math.round(y * 40) * 131 + Math.round(z * 40)), k = 0.74 + 0.42 * n; p.setXYZ(i, x * k, Math.min(y * k, 0.82) * 0.62 + 0.30, z * k * 0.86); } g.computeVertexNormals(); g.deleteAttribute('uv'); const t = new Float32Array(p.count * 4); for (let i = 0; i < p.count; i++) t[i * 4 + 3] = 4; g.setAttribute('aT', new THREE.BufferAttribute(t, 4)); return g;
}

/** Instances rewritten every frame, nearest things only. */
class Near {
  readonly mesh: THREE.Mesh; n = 0; private a: Float32Array; private b: THREE.InstancedInterleavedBuffer; private g = new THREE.InstancedBufferGeometry(); private range = { start: 0, count: 0 };
  constructor(geo: THREE.BufferGeometry, readonly cap: number, mat: THREE.Material, name: string, depth: THREE.Material | null) {
    for (const k of ['position', 'normal', 'aT']) this.g.setAttribute(k, geo.getAttribute(k)); this.g.setIndex(geo.index); this.a = new Float32Array(cap * 8); this.b = new THREE.InstancedInterleavedBuffer(this.a, 8, 1); this.b.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute('aI', new THREE.InterleavedBufferAttribute(this.b, 4, 0)); this.g.setAttribute('aJ', new THREE.InterleavedBufferAttribute(this.b, 4, 4)); this.g.instanceCount = 0;
    const m = this.mesh = new THREE.Mesh(this.g, mat); m.name = name; m.frustumCulled = false; m.receiveShadow = true; m.matrixAutoUpdate = false; m.visible = false; if (depth) { m.castShadow = true; m.customDepthMaterial = depth; }
  }
  copy(s: Float32Array, o: number): void { if (this.n >= this.cap) return; const t = this.a, j = this.n++ * 8; for (let k = 0; k < 8; k++) t[j + k] = s[o + k]; }
  put(x: number, y: number, z: number, h: number, r: number, seed: number, kind: number, tint: number): void { if (this.n >= this.cap) return; const t = this.a, j = this.n++ * 8; t[j] = x; t[j + 1] = y; t[j + 2] = z; t[j + 3] = h; t[j + 4] = r; t[j + 5] = seed; t[j + 6] = kind; t[j + 7] = tint; }
  end(): void { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) { this.range.start = 0; this.range.count = this.n * 8; this.b.updateRanges.length = 0; this.b.updateRanges.push(this.range); this.b.needsUpdate = true; } }
}

const vnoise = (x: number, z: number) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return mix(mix(hash2(i, j), hash2(i + 1, j), u), mix(hash2(i, j + 1), hash2(i + 1, j + 1), u), v); };

/** `roads` = [x, z] samples of the viaducts, which want to be left alone; `land` tells dry ground from river. */
export function createWilds(layout: CityLayout, quality: Quality, tex: { tFbm: THREE.IUniform; tDetail: THREE.IUniform }, ground: THREE.Material, roads: readonly (readonly [number, number])[], land: (x: number, z: number) => number) {
  const low = quality.tier === 'low', mid = quality.tier === 'medium', object = new THREE.Group(), cull = new Culler(), uniforms = { ...tex, ...SCAR, uNear: { value: new THREE.Vector4() }, uZoom: { value: 1 } }, near = uniforms.uNear.value; object.name = 'wilds';
  const offRoad = (x: number, z: number, d: number) => { for (const [a, b] of roads) if ((a - x) ** 2 + (b - z) ** 2 < d * d) return false; return true; }, B = layout.biped, base = layout.base;
  // ── the wood: denser than anybody could walk through, except where somebody does ──
  const firs: number[] = [], sage: number[] = [], rocks: number[] = [], add = (to: number[], x: number, z: number, h: number, r: number, kind: Kind, tint: number, sink = 0.1) => to.push(x, groundHeight(x, z) - sink, z, h, r, hash2(Math.round(x * 10), Math.round(z * 10)), kind, tint);
  { const step = low ? 8.0 : mid ? 6.6 : 5.7, X = WOODS.r + 150, Z = WOODS.r / WOODS.squash + 160; for (let i = -Math.ceil(X / step); i * step < X; i++) for (let j = -Math.ceil(Z / step); j * step < Z; j++) {
    const x = WOODS.x + (i + 0.15 + 0.7 * hash2(i, j * 3 + 1)) * step, z = WOODS.z + (j + 0.15 + 0.7 * hash2(i, j * 3 + 2)) * step, rim = woodD(x, z) - WOODS.r - bay(x, z), n = vnoise(x / 58, z / 58) * 0.65 + vnoise(x / 19 + 9, z / 19) * 0.35, h = hash2(i * 7 + 3, j); if (rim > 60) continue;
    const dens = 1 - ss(-30, 34, rim - (n - 0.5) * 60), glade = ss(0.30, 0.24, vnoise(x / 47 + 31, z / 47 + 5)) * 0.9; if (h > dens * (1 - glade) || (B && Math.hypot(x - B.x, z - B.z) < 47) || !offRoad(x, z, 19) || land(x, z) < 14) continue;
    const edge = ss(-30, 30, rim), H = (low ? 1.14 : 1) * (12.5 + 13 * hash2(i, j * 5 + 4) ** 1.4) * (1 - 0.28 * edge), leafy = hash2(i + 91, j) < 0.015 + 0.26 * edge * edge; add(firs, x, z, leafy ? H * 0.62 : H, leafy ? H * 0.27 : H * (0.165 + 0.055 * hash2(i, j + 77)) * (low ? 1.22 : 1), leafy ? Kind.Leafy : Kind.Fir, clamp01(n * 1.5 - 0.3 + 0.4 * edge), 0.35);
  } }
  // ── sage on the dry hills, none on the lake, none in the ruts; it stands where the ground shader puts the dead grass ──
  { const step = low ? 13.5 : mid ? 9.2 : 7.4, X = DRY.r + 170, Z = DRY.r / DRY.squash + 180; for (let i = -Math.ceil(X / step); i * step < X; i++) for (let j = -Math.ceil(Z / step); j * step < Z; j++) {
    const x = DRY.x + (i + hash2(i + 5, j * 3 + 1)) * step, z = DRY.z + (j + hash2(i + 5, j * 3 + 2)) * step, d = dryD(x, z), rim = d - DRY.r - Math.max(0, bay(x, z)); if (d < DRY.flat + 5 || rim > 80 || land(x, z) < 10 || roadAt(x, z) < 5.5 || !offRoad(x, z, 15)) continue; const n = vnoise(x / 33, z / 33) * 0.6 + vnoise(x / 11, z / 11 + 4) * 0.4; if (hash2(i, j * 9 + 5) > (0.28 + 1.0 * n) * (1 - ss(20, 80, rim))) continue;
    const big = hash2(i * 3, j + 8), H = 0.7 + 1.5 * big * big + (low ? 0.4 : 0); add(sage, x, z, H, H * (0.75 + 0.35 * hash2(i, j + 60)) * (low ? 1.2 : 1), Kind.Shrub, hash2(i + 2, j * 2)); } }
  // ── stones: under the steep parts, and a few the ice left in the wood ──
  for (let i = 0, n = low ? 150 : 420; i < n; i++) { const a = hash2(i, 201) * TAU, wood = i % 5 === 4, out = hash2(i, 202), d = wood ? WOODS.r * Math.sqrt(out) * 0.95 : i % 5 < 2 ? mix(DRY.flat + 4, DRY.flat + 26, out * out) : i % 5 === 2 ? DRY.r - 26 + 44 * out : mix(DRY.flat + 20, DRY.r - 20, out), c = wood ? WOODS : DRY, x = c.x + Math.cos(a) * d, z = c.z + (Math.sin(a) * d) / c.squash; if ((!wood && (roadAt(x, z) < 6 || vnoise(x / 22, z / 22) < 0.42)) || land(x, z) < 6 || (wood && B && Math.hypot(x - B.x, z - B.z) < 12) || (base && Math.abs(x - base.fence.x) < base.fence.w / 2 + 6 && Math.abs(z - base.fence.z) < base.fence.d / 2 + 6)) continue; const s = 0.5 + 2.9 * hash2(i, 203) ** 4 + 0.5 * hash2(i, 204); add(rocks, x, z, s, s * (0.9 + 0.5 * hash2(i, 205)), Kind.Rock, hash2(i, 206), s * 0.16); }

  const far = farPlants(uniforms), quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  const crowd = (list: number[], c: typeof DRY | typeof WOODS, name: string): Float32Array => { const g = new THREE.InstancedBufferGeometry(), a = Float32Array.from(list), b = new THREE.InstancedInterleavedBuffer(a, 8, 1); g.setAttribute('position', quad.getAttribute('position')); g.setAttribute('normal', quad.getAttribute('position')); g.setIndex(quad.index); g.setAttribute('aI', new THREE.InterleavedBufferAttribute(b, 4, 0)); g.setAttribute('aJ', new THREE.InterleavedBufferAttribute(b, 4, 4)); g.instanceCount = a.length / 8; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(c.x, c.h / 2, c.z), c.r / c.squash + 160); const m = new THREE.Mesh(g, far); m.name = name; m.receiveShadow = true; m.matrixAutoUpdate = false; object.add(m); return a; };
  const F = crowd(firs, WOODS, 'wild-firs'), G = crowd(sage, DRY, 'wild-sage'), O = Float32Array.from(rocks), solid = nearPlants(uniforms), REACH = low ? 46 : mid ? 66 : 84, WANT = low ? 46 : mid ? 85 : 115, SAGE = low ? 40 : 75, FERN = low ? 24 : 40, STONE = low ? 260 : 480;
  const nf = new Near(low ? firGeo(8, 4) : firGeo(12, 5.4), 700, solid.mat, 'wild-near-firs', null), ns = new Near(low ? shrubGeo(7, 1) : shrubGeo(10, 2), low ? 260 : 620, solid.mat, 'wild-near-shrubs', low ? null : solid.depth), nr = new Near(rockGeo(low ? 0 : 1), O.length / 8, solid.mat, 'wild-rocks', low ? null : solid.depth); object.add(nf.mesh, ns.mesh, nr.mesh);
  for (const m of [ns.mesh, nr.mesh]) if (m.castShadow) m.onBeforeShadow = () => {};
  const craters = new Craters(ground, 3, low ? 30 : 48, low ? 8 : 12); object.add(...craters.meshes); let reach = REACH;

  /** Something hit the ground out here. r = radius of the hole. */
  const hit = (x: number, y: number, z: number, r: number, hole: boolean, seed: number): void => { if ((Math.abs(x) < 576 && z > MAP.z0) || land(x, z) < 0) return; const h = groundHeight(x, z); if (y - h > 16) return; addScar(x, z, r, ENV_UNIFORMS.uTime.value); if (hole && craters.free(x, z, r)) craters.dig(x, z, r * 0.86, seed, groundHeight); };
  return {
    object, tris: (): Record<string, number> => ({ firs: F.length / 4, sage: G.length / 4, nearFirs: nf.n, shrubs: ns.n, rocks: nr.n }),
    update(f: FrameCtx): void {
      cull.update(f.camera); const { x: cx, y: cy, z: cz } = cull, S = SCAR.uScar.value, nS = SCAR.uScars.value; uniforms.uZoom.value = cull.zoom; nf.n = ns.n = nr.n = 0;
      const dw = woodD(cx, cz) - WOODS.r - 150, dd = dryD(cx, cz) - DRY.r - 150, range = reach / cull.zoom, gy = groundHeight(cx, cz);
      if (dw < range && cy - WOODS.h < range + 30) {
        for (let i = 0; i < F.length; i += 8) { if (F[i + 6] > 0.5) continue; const dx = F[i] - cx, dz = F[i + 2] - cz; if (dx * dx + dz * dz > range * range) continue; const d = cull.see(F[i], F[i + 1] + F[i + 3] / 2, F[i + 2], F[i + 3] * 0.62); if (d >= 0 && d < reach) nf.copy(F, i); }
        // ferns: no list, the ground itself knows where they are
        const R = FERN / cull.zoom, c = low ? 3.4 : 2.3; if (cy - gy < R && R < 220) { const n = Math.ceil(R / c), i0 = Math.floor(cx / c), j0 = Math.floor(cz / c); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const a = i0 + i, b = j0 + j, h = hash2(a, b); if (h > 0.62) continue; const x = (a + hash2(a, b + 9001)) * c, z = (b + hash2(a + 9001, b)) * c; if (woodD(x, z) - bay(x, z) > WOODS.r + 12) continue; const k = 1 - Math.hypot(x - cx, z - cz) / R; if (k <= 0 || cull.see(x, groundHeight(x, z), z, 1.5) < 0) continue; const s = (0.45 + 0.75 * h) * ss(0, 0.25, k); ns.put(x, groundHeight(x, z) - 0.05, z, s, s * 1.25, hash2(b, a), Kind.Fern, h * 1.6); } }
      }
      if (dd < SAGE / cull.zoom) for (let i = 0; i < G.length; i += 8) { const d = cull.see(G[i], G[i + 1] + G[i + 3] / 2, G[i + 2], G[i + 4] + 1); if (d >= 0 && d < SAGE) ns.copy(G, i); }
      if (dd < STONE / cull.zoom || dw < STONE / cull.zoom) for (let i = 0; i < O.length; i += 8) { const d = cull.see(O[i], O[i + 1], O[i + 2], O[i + 4]); if (d < 0 || d > STONE * Math.min(1, 0.25 + 0.3 * O[i + 3])) continue; let hole = false; for (let k = 0; k < nS; k++) hole ||= (S[k].x - O[i]) ** 2 + (S[k].y - O[i + 2]) ** 2 < S[k].z ** 2; if (!hole) nr.copy(O, i); }
      near.set(reach, SAGE, 0, 0); if (nf.n > WANT) reach = Math.max(18, reach * 0.93); else if (nf.n < WANT * 0.7 && reach < REACH) reach = Math.min(REACH, reach * 1.03); // a crowd in the picture: look closely at fewer
      nf.end(); ns.end(); nr.end();
    },
    onEvents(ev: readonly SimEvent[], f: FrameCtx): void {
      for (const e of ev) {
        if (e.t === 'impact') { if (e.surface !== 'water') hit(e.pos[0], e.pos[1], e.pos[2], 13, true, f.sim.step % 97); } else if (e.t === 'boom') hit(e.pos[0], e.pos[1], e.pos[2], 11, true, f.sim.step % 89); else if (e.t === 'slam') hit(e.pos[0], e.pos[1], e.pos[2], 3.5 + 1.4 * Math.min(3, e.strength), false, 1);
        else if (e.t === 'explosion' && e.kind !== 'lunar' && e.kind !== 'core' && e.kind !== 'mint' && e.kind !== 'fuel') { const big = e.kind === 'reactor' || e.kind === 'orbital' || (e.kind === 'tnt' && e.radius > 28); hit(e.pos[0], e.pos[1], e.pos[2], Math.min(24, e.radius * (big ? 0.24 : 0.18)), big, f.sim.step % 83 + Math.round(e.radius)); }
      }
    },
    reset(): void { clearScars(); craters.reset(); reach = REACH; },
  };
}
