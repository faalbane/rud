/** The two building programs (cells and kit) plus their shadow-pass twins. Everything else in this module is data for them. */
import * as THREE from 'three';
import '../env.ts';
import { SKY_GLSL } from '../env.ts';
import { CELL_FRAG_PARS, CELL_VERT_MAIN, CELL_VERT_PARS, NOISE_GLSL, RUIN_GLSL, STATE_GLSL } from './facadeGlsl.ts';
import { FACADE_MAIN } from './facadeMain.ts';
import { ART_GLSL } from './structTextures.ts';

export type Uniforms = Record<string, { value: unknown }>;

/** Surface kinds of kit parts. */
export const KIND = {
  plain: 0, concrete: 1, metal: 2, sign: 3, corrugated: 4, light: 5, beacon: 6, lattice: 7, rail: 8, shingle: 9, awning: 10, louvre: 11, glass: 12, broken: 13, tank: 14, hazard: 15, wood: 16, solar: 17, box: 18, led: 19, rebar: 20, sheet: 21, stone: 22, brick: 23, glassroof: 24, plaster: 25,
  /** Curved shells (structPlant.ts): cooling tower, containment, silo hull, brick stack, burst tank. */
  tower: 26, dome: 27, silo: 28, stack: 29, burst: 30,
  timber: 31, pane: 32, crate: 33, core: 34, works: 35, sticks: 36,
} as const;
/** Kit instance flags. */
export const FLAG = { whenDead: 1, beacon: 2, free: 4, keep: 8, /** Ballistic: starts at kPos at time kVel.w and lies down at height kCol.a. */ fall: 16, /** Part of a shell: aEdge = metres to its low-u, high-u, lower and upper edge; bits 8-10 and 11-13 = the side its neighbours in u are on (7 = none). */ shell: 32 } as const;

const KIT_VERT_PARS = /* glsl */ `
${STATE_GLSL}
attribute vec3 kPos; attribute vec3 kScl; attribute vec4 kRot; attribute vec4 kCol; attribute uvec4 kInf; attribute vec4 aVk; attribute vec4 kVel; attribute vec4 aEdge;
uniform highp sampler2D uStruct; uniform float uPx; uniform float uCull; uniform float uHalf; uniform highp float uT;
varying vec3 vKp; varying vec3 vKn; varying vec4 vKc; flat varying vec4 vKi; varying vec4 vKx;
vec4 qmul(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
`;
const KIT_VERT_MAIN = /* glsl */ `
int kFlags = int(kInf.z), kSlot = 0; bool show = true; float kDmg = 0.0; vec3 scl = kScl, org = kPos; vec4 rot = kRot; vKx = vec4(99.0);
if ((kFlags & 16) != 0) { // ballistic: a pure function of time, nothing to update
  int sd = int(kInf.w & 0xffffu); bool sail = kInf.y == 32u; float t = uT - kVel.w, G = sail ? 10.0 : 15.0, th = (kVel.y + sqrt(max(kVel.y * kVel.y + 2.0 * G * (kPos.y - kCol.a), 0.0))) / G, tt = clamp(t, 0.0, th), sp = mix(1.2, 5.5, hh(sd, 4, 1)); show = t >= 0.0;
  vec3 ax = normalize(vec3(hh(sd, 1, 1), hh(sd, 2, 1) * 0.6, hh(sd, 3, 1)) * 2.0 - vec3(1.0, 0.6, 1.0) + 1e-3); float an = sp * tt * 0.5; org += kVel.xyz * tt; org.y -= 0.5 * G * tt * tt;
  if (sail) org.xz += vec2(sin(tt * 2.3 + float(sd)), cos(tt * 1.9 + float(sd))) * min(tt, 1.5) * 0.5;
  if (t < th) rot = qmul(vec4(ax * sin(an), cos(an)), rot); else { float y = hh(sd, 5, 1) * 3.14159; rot = qmul(vec4(0.0, sin(y), 0.0, cos(y)), vec4(0.7071, 0.0, 0.0, 0.7071)); org.y = kCol.a + 0.03 + 0.05 * hh(sd, 6, 1); if (sail) scl.xy *= smoothstep(9.0, 5.0, t - th) * 0.75; }
} else if ((kFlags & 4) == 0) { ivec4 st = cellState(int(kInf.x)); kSlot = st.r; kDmg = float(st.b) / 255.0; bool dead = st.r == SLOT_DEAD; show = (kFlags & 1) == 1 ? dead : !dead; if ((kFlags & 1) == 1) kSlot = 0;
  if ((kFlags & 32) != 0) { int d = st.g; vKx = vec4(((d >> ((kFlags >> 8) & 7)) & 1) == 1 ? aEdge.x : 99.0, ((d >> ((kFlags >> 11) & 7)) & 1) == 1 ? aEdge.y : 99.0, (d & 8) != 0 ? aEdge.z : 99.0, (d & 4) != 0 ? aEdge.w : 99.0); } }
float big = max(scl.x, max(scl.y, scl.z));
#ifndef RUD_DEPTH
float far_ = distance(cameraPosition, org) * uPx;
if ((kFlags & 2) != 0) scl = max(scl, vec3(far_ * 1.7)); else if ((kFlags & 8) == 0 && big < far_ * uCull) show = false;
#endif
vec3 bp = position, bn = normal;
if (uHalf > 0.5) { vec3 c = org, n = qrot(rot, bn); slotXf(kSlot, c, n); if (dot(n, cameraPosition - c) < 0.0) flipBox(bp, bn); }
vec3 kp = bp * scl, wp = qrot(rot, kp) + org, wn = qrot(rot, normalize(bn / scl));
slotXf(kSlot, wp, wn); if (!show) wp = vec3(0.0, -9999.0, 0.0);
float kKind = aVk.w > 254.0 ? float(kInf.y) : aVk.w; int kSt = int(kInf.w >> 16);
vKp = kp; vKn = bn; vKc = vec4(kCol.rgb * aVk.rgb, kCol.a); vKi = vec4(kKind, float(kInf.w & 0xffffu), (kFlags & 4) != 0 ? 1e9 : texelFetch(uStruct, ivec2(3, kSt), 0).w, float(kFlags));
`;
const KIT_FRAG_PARS = /* glsl */ `
${NOISE_GLSL}
${RUIN_GLSL}
${ART_GLSL}
uniform sampler2D uSign; uniform sampler2D uWin; uniform highp float uT; uniform float uOops; uniform vec4 uDent[4]; uniform float uLaunch;
varying vec3 vKp; varying vec3 vKn; varying vec4 vKc; flat varying vec4 vKi; varying vec3 vKe; varying vec4 vKx;
struct KS { vec3 alb; vec3 emi; float rough; float metal; float ao; bool flatN; float env; float h; } K;
vec4 art(int i, vec2 q, vec2 g) { q = clamp(q, 0.004, 0.996); vec4 r = ART[i]; return textureGrad(uSign, r.xy + vec2(q.x, 1.0 - q.y) * r.zw, vec2(g.x * r.z, 0.0), vec2(0.0, g.y * r.w)); }
/** Torn edge of a shell: true where nothing is left. s = position along the shell, y = height. */
bool shellCut(vec2 p, float per, float w, bool brick) {
  float e = min(vKx.x, vKx.y), v = min(vKx.z, vKx.w); if (min(e, v) > 50.0) return false; vec2 q = brick ? floor(p / vec2(0.5, 0.51)) * vec2(0.5, 0.51) : p;
  float a = textureLod(uNoise, vec2(q.y * 0.021, 0.3), 1.0).r, b = textureLod(uNoise, vec2(q.x * 0.021, 0.7), 1.0).r, c = textureLod(uNoise, q * 0.11, 0.0).g, u = e - max(0.0, a - 0.22) * per * 13.0 - (c - 0.5) * 1.8, t = v - max(0.0, b - 0.22) * per * 13.0 - (c - 0.5) * 1.8, m = min(u, t); if (m > 0.0) return false; if (brick) return true;
  float g = u < t ? lines(p.y / per, 0.09, w / per) : lines(p.x / per, 0.09, w / per); return !(m > -0.6 - 2.6 * hh(int(floor((u < t ? p.y : p.x) / per + 0.5)) + 300, 5, 5) && g > 0.45);
}
bool kitCut(int kind, vec2 p, vec2 f) {
  if (kind == 7) { float s = max(min(vKe.x, vKe.y), 0.25), w = max(f.x, f.y) / s; vec2 q = p / s + 0.5; if (vKe.x > vKe.y) q = q.yx; float bar = max(max(lines(q.x, 0.09, w), lines(q.y, 0.05, w)), max(lines(q.x + q.y, 0.07, w * 1.4), lines(q.x - q.y, 0.07, w * 1.4))); return mix(bar, 1.0, smoothstep(0.25, 0.6, w)) < 0.5; }
  if (kind == 8) { float w = f.x / 0.13, rail = max(step(vKp.y, -0.44), step(0.46 - f.y, vKp.y)); return max(rail, w > 0.7 ? 0.0 : lines(p.x / 0.13, 0.13 + 0.3 * w, w)) < 0.5; }
  if (kind == 36) { float w = f.x / 0.34; return p.y < 0.52 && (w > 0.7 ? false : lines(p.x / 0.34 + 0.5, 0.56, w) < 0.5); }
  return false;
}
vec2 kitUv(vec3 n) { vec3 a = abs(n); return a.x > a.y && a.x > a.z ? vKp.zy * vec2(-sign(n.x), 1.0) : a.y > a.z ? vKp.xz : vKp.xy * vec2(sign(n.z), 1.0); }
`;
const KIT_FRAG_MAIN = /* glsl */ `
/** Curved shells. vKp is local to the structure: angle and height around its axis are the wall coordinates. */
void shell(int k, vec4 n, vec4 m, vec3 base, float sd, float dm, float on) {
  float R = length(vKp.xz), ang = atan(vKp.x, vKp.z), y = vKp.y, fy = max(fwidth(y), 1e-3), fa = min(fwidth(ang), 0.1), fr = fwidth(R); vec2 p = vec2(ang * vKc.a, y), f = vec2(fa * vKc.a, fy); bool in_ = !gl_FrontFacing; float H = vKe.y;
  vec4 st = texture(uNoise, vec2(ang * 1.9 + sd * 0.1, y * 0.007)), big = texture(uNoise, vec2(ang * 0.33, y * 0.011) + sd * 0.07); K.alb = base * (0.80 + 0.35 * big.r) * (0.9 + 0.2 * m.g);
  if (k == 26) { // cooling tower: meridional ribs, climbing-form joints, streaks from the rim down and algae from the basin up
    if (shellCut(p, 0.55, max(f.x, f.y), false)) discard; float rb = ang * 11.459; float rib = pulse(rb, 0.40, 0.60, fa * 11.459); K.h = rib * 0.10; K.alb *= (1.0 + 0.10 * rib) * (1.0 - 0.28 * pulse(rb, 0.60, 0.72, fa * 11.459)) * (1.0 - 0.30 * lines(y / 1.75, 0.02, f.y / 1.75));
    K.alb *= 1.0 - 0.42 * smoothstep(0.42, 0.78, st.g) * smoothstep(0.30, 1.0, y / H); K.alb = mix(K.alb, vec3(0.13, 0.15, 0.09), 0.55 * smoothstep(0.45, 0.8, st.r) * smoothstep(0.42, 0.0, y / H)); K.alb *= mix(1.0, 0.55, smoothstep(H - 3.2, H - 0.4, y) * smoothstep(0.35, 0.7, st.r));
    float band = span(y, H - 5.2, H - 2.6, fy); K.alb = mix(K.alb, vec3(0.42, 0.05, 0.035) * (0.7 + 0.5 * big.r), band * step(0.5, fract(ang * 1.2732)) * 0.9); K.alb = mix(K.alb, vec3(0.80, 0.78, 0.73) * (0.7 + 0.4 * big.r), band * (1.0 - step(0.5, fract(ang * 1.2732))) * 0.8);
    vec2 q = vec2((ang * 9.6) / 5.0 + 0.5, (y - 14.5) / 20.0); if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) K.alb = mix(K.alb, vec3(0.05, 0.13, 0.26), art(3, q, vec2(fa * 9.6 / 5.0, fy / 20.0)).r * 0.82 * (0.75 + 0.4 * m.r));
    if (in_) { K.alb = vec3(0.50, 0.49, 0.45) * (0.45 + 0.75 * st.g) * (0.75 + 0.35 * big.r) * (1.0 - 0.35 * lines(y / 1.75, 0.03, f.y / 1.75)); K.h = 0.0; K.emi += K.alb * rudSky(vec3(0.0, 1.0, 0.0)) * (0.25 + 1.3 * smoothstep(0.1, 1.0, y / H)); } else spall(p + 90.0, dm, f, K.alb, K.h); K.rough = 0.93;
    if (!in_) K.emi += K.alb * vec3(1.0, 0.72, 0.44) * 0.55 * exp(-y / 13.0) * on * (0.5 + 0.5 * cos(ang * 8.0)); }
  else if (k == 27) { // containment: smooth white, a painted band, tendon buttresses are geometry
    if (shellCut(p, 0.6, max(f.x, f.y), false)) discard; K.alb *= 1.0 - 0.30 * lines(y / 2.4, 0.014, fy / 2.4); K.alb *= 1.0 - 0.38 * smoothstep(0.48, 0.85, st.g) * smoothstep(0.05, 0.6, y / H); float ds = step(H * 0.52, y); K.alb *= 1.0 - 0.22 * ds * lines(ang * 3.8197, 0.012, fa * 3.8197);
    float b = span(y, H * 0.40, H * 0.47, fy); K.alb = mix(K.alb, mix(vec3(0.70, 0.48, 0.02), vec3(0.03), pulse((ang * 11.0 + y) / 2.2, 0.0, 0.5, (fa * 11.0 + fy) / 2.2)) * (0.75 + 0.4 * big.r), b);
    if (in_) { K.alb = mix(vec3(0.40, 0.42, 0.44), vec3(0.17, 0.07, 0.04), smoothstep(0.45, 0.75, big.r)) * (0.5 + 0.5 * m.g); K.emi += vec3(0.08, 0.42, 1.0) * (0.10 + 0.75 * exp(-abs(y - 7.0) * 0.16)) * (0.7 + 0.3 * m.r); K.metal = 0.3; K.rough = 0.5; } else { spall(p + 40.0, dm, f, K.alb, K.h); K.emi += K.alb * vec3(1.0, 0.80, 0.55) * 0.42 * exp(-abs(y - 1.0) / 8.0) * on * (0.55 + 0.45 * cos(ang * 4.0)); } K.rough = max(K.rough, 0.5); }
  else if (k == 28) { // grain, definitely: corrugated sheets over something with a blast rating
    float c = pulse(y / 0.32, 0.0, 0.5, fy / 0.32); bool roof = R < vKc.a * 0.965 || y > H + 0.2;
    if (roof) { float s8 = ang * 1.27324, seam = lines(s8, 0.10 / max(R * 0.7854, 0.6), fwidth(R) / max(R * 0.7854, 0.6)), haz = pulse((R + y) / 1.1, 0.0, 0.5, fr / 1.1), wide = lines(s8, 0.42 / max(R * 0.7854, 0.6), 0.02); K.alb = base * (0.7 + 0.4 * n.r) * (1.0 - 0.3 * lines(R / 1.6, 0.03, fr / 1.6)); K.alb = mix(K.alb, mix(vec3(0.70, 0.48, 0.02), vec3(0.025), haz), wide * 0.9); K.alb = mix(K.alb, vec3(0.01), seam); K.emi += vec3(1.0, 0.32, 0.06) * seam * uLaunch * 9.0 * (0.7 + 0.3 * sin(uT * 30.0)); K.rough = 0.45; K.metal = 0.4; }
    else { K.alb = base * (0.72 + 0.4 * big.r) * (0.76 + 0.34 * c) * (1.0 - 0.45 * lines(ang * 3.8197, 0.012, fa * 3.8197)); K.h = c * 0.03; K.alb = mix(K.alb, vec3(0.24, 0.11, 0.05), smoothstep(0.60, 0.95, st.g * 0.6 + big.r * 0.4) * 0.6); K.rough = 0.42; K.metal = 0.45;
      if (y < 3.4) { K.alb = vec3(0.40, 0.385, 0.36) * (0.6 + 0.6 * n.r) * (1.0 - 0.4 * lines(ang * 2.5465, 0.01, fa * 2.5465)); K.metal = 0.0; K.rough = 0.95; K.h = 0.0; K.alb = mix(K.alb, mix(vec3(0.72, 0.50, 0.02), vec3(0.02), pulse((ang * 7.0 + y) / 1.1, 0.0, 0.5, (fa * 7.0 + fy) / 1.1)), span(y, 2.5, 3.2, fy)); }
      vec2 q = vec2(ang * 7.0 / 10.4 + 0.5, (y - 10.2) / 7.8); if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) { K.alb = art(2, q, vec2(fa * 7.0 / 10.4, fy / 7.8)).rgb * (0.7 + 0.4 * big.r) * (0.85 + 0.2 * c); K.metal = 0.0; K.emi += K.alb * vec3(1.0, 0.8, 0.55) * 0.55 * (1.0 - 0.6 * q.y); } }
    for (int i = 0; i < 4; i++) { float d = distance(vKp, uDent[i].xyz), r = uDent[i].w; if (r <= 0.0 || d > r) continue; float g = 1.0 - d / r; K.h -= g * g * 1.9 + 0.12 * g * n.g; float sc = smoothstep(0.02, 0.62, g + 0.55 * (m.r - 0.45)) * 0.9; K.alb = mix(K.alb, vec3(0.035), sc); K.emi *= 1.0 - sc; K.alb = mix(K.alb, vec3(0.72, 0.70, 0.66), smoothstep(0.60, 0.66, m.g) * smoothstep(0.1, 0.5, g)); }
    K.emi += K.alb * vec3(1.0, 0.16, 0.06) * (0.05 + 0.6 * uLaunch) * (0.6 + 0.4 * sin(uT * 4.0 + ang * 3.0)) * smoothstep(H - 9.0, H, y); }
  else if (k == 29) { // brick stack: iron hoops, soot from the lip down, white letters
    if (shellCut(p, 0.5, max(f.x, f.y), true)) discard; vec2 b = vec2(p.x / 0.25, p.y / 0.085), g = f / vec2(0.25, 0.085); b.x += 0.5 * mod(floor(b.y), 2.0); K.alb = mix(vec3(0.34), base * (0.7 + 0.6 * textureGrad(uNoise, (floor(b) + 0.5) / 256.0, vec2(g.x, 0.0) / 256.0, vec2(0.0, g.y) / 256.0).a), pulse(b.x, 0.05, 1.0, g.x) * pulse(b.y, 0.15, 1.0, g.y)) * (0.75 + 0.4 * big.r);
    vec2 q = vec2(ang * vKc.a / 3.3 + 0.5, (y - H * 0.40) / 9.9); if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) K.alb = mix(K.alb, vec3(0.78, 0.75, 0.68), art(4, q, vec2(f.x / 3.3, fy / 9.9)).r * (0.55 + 0.5 * m.r)); K.alb = mix(K.alb, vec3(0.05), lines(y / 4.6, 0.02, fy / 4.6)); K.alb *= mix(1.0, 0.22, smoothstep(H - 6.0, H + 0.5, y + 3.0 * (st.r - 0.5))); if (in_) K.alb = vec3(0.03); else unbrick(p + 50.0, dm, f, base, K.alb, K.h); }
  else { // burst tank: paint outside, soot and heat inside
    K.alb = base * (0.6 + 0.5 * big.r) * (1.0 - 0.3 * lines(y / 2.4, 0.012, fy / 2.4)); K.alb = mix(K.alb, vec3(0.03), smoothstep(0.30, 0.62, big.r + 0.05 * y)); K.alb = mix(K.alb, vec3(0.45, 0.15, 0.05), smoothstep(0.55, 0.8, st.g) * 0.5); if (in_) { K.alb = mix(vec3(0.028), vec3(0.20, 0.08, 0.04), smoothstep(0.5, 0.8, m.r)); float t = max(uT - vKi.z, 0.0); K.emi += vec3(3.0, 0.55, 0.06) * smoothstep(0.62, 0.9, big.r) * exp(-t * 0.12) * 0.5; } K.rough = 0.5; K.metal = 0.35; }
}
void kitShade() {
  int k = int(vKi.x + 0.5); vec2 p = kitUv(vKn), f = fwidth(vKp.xy) + fwidth(vKp.z); { vec3 d = fwidth(vKp), a = abs(vKn); f = a.x > a.y && a.x > a.z ? d.zy : a.y > a.z ? d.xz : d.xy; }
  float w = max(f.x, f.y), sd = vKi.y; vec4 n = texture(uNoise, p * 0.043 + sd * 0.137), m = texture(uNoise, p * 0.21 + sd * 0.071); vec3 base = vKc.rgb; bool up = vKn.y > 0.5;
  float t = uT - vKi.z, on = t < 0.0 ? 1.0 : t > 0.3 + 2.2 * fract(sd * 0.618) ? 0.0 : step(0.45, fract(sin(floor(t * 19.0) + sd) * 43758.5453));
  K.alb = base * (0.78 + 0.4 * n.r) * (0.88 + 0.24 * m.g); K.emi = vec3(0.0); K.rough = 0.85; K.metal = 0.0; K.ao = 1.0; K.flatN = false; K.env = 1.0; K.h = 0.0; float dm = vKe.z; if (dm > 0.8) on *= step(fract(sd * 0.377), 0.3);
  if (k == 2) { K.rough = 0.42; K.metal = 0.55; K.alb *= 1.0 - 0.35 * smoothstep(0.55, 0.9, m.r); }
  else if (k == 3) { // sign face from the atlas; sides are plain casing
    int s = int(sd); if (s == 80 && uOops > 0.5) s = 81; bool blade = s >= 64 && s < 80; vec2 cell = blade ? vec2(float(s - 64) * 0.0625, 12.0 * SIGN_V) : vec2(float(s % 4) * 0.25, float(s < 48 ? s / 4 : s / 4 + 4) * SIGN_V), ext = blade ? vec2(0.0625, 4.0 * SIGN_V) : vec2(0.25, SIGN_V); if (s >= 80) { cell = ART[s - 80].xy; ext = ART[s - 80].zw; }
    K.alb = vec3(0.03); K.rough = 0.4; bool face = blade ? abs(vKn.x) > 0.5 || abs(vKn.z) > 0.5 : abs(vKn.z) > 0.5; 
    if (face) { vec2 q = clamp(p / vKe.xy + 0.5, 0.004, 0.996); q.y = 1.0 - q.y; vec2 g = f / vKe.xy; vec3 c = textureGrad(uSign, cell + q * ext, vec2(g.x * ext.x, 0.0), vec2(0.0, g.y * ext.y)).rgb; float buzz = fract(sd * 0.377) < 0.12 ? step(0.25, fract(sin(floor(uT * 11.0) + sd) * 43758.5)) : 1.0; K.emi = c * vKc.a * on * buzz; K.alb = c * 0.4 + 0.01; }
  }
  else if (k == 4) { float c = pulse(p.x / 0.3, 0.1, 0.5, f.x / 0.3); K.alb *= 0.7 + 0.45 * c; K.rough = 0.5; K.metal = 0.25; }
  else if (k == 5) { K.alb = vec3(0.05); K.emi = base * vKc.a * on; }
  else if (k == 6) { float b = smoothstep(0.55, 0.9, sin(uT * 2.6 + sd)); K.alb = vec3(0.05); K.emi = base * vKc.a * (0.06 + b) * on; }
  else if (k == 7) { K.rough = 0.55; K.metal = 0.2; if (kitCut(7, p, f)) discard; }
  else if (k == 8) { K.rough = 0.4; K.metal = 0.4; if (up || vKn.y < -0.5) discard; if (kitCut(8, p, f)) discard; }
  else if (k == 9) { vec2 b = vec2(p.x / 0.32, p.y / 0.26), g = f / vec2(0.32, 0.26); b.x += 0.5 * mod(floor(b.y), 2.0); K.alb = base * (0.8 + 0.4 * textureGrad(uNoise, (floor(b) + 0.5) / 256.0, vec2(g.x, 0.0) / 256.0, vec2(0.0, g.y) / 256.0).a) * (0.8 + 0.3 * n.r) * (1.0 - 0.45 * pulse(b.y, 0.0, 0.14, g.y)) * (1.0 - 0.3 * lines(b.x, 0.04, g.x)); K.rough = 0.95; }
  else if (k == 10) { float s = pulse(p.x / 0.7, 0.0, 0.5, f.x / 0.7); K.alb = mix(base, vec3(0.78, 0.75, 0.68), s) * (0.8 + 0.3 * n.r); K.emi = K.alb * vec3(1.0, 0.7, 0.42) * 0.16 * on; }
  else if (k == 11) { // AC units: louvred flanks, fans on top
    float lv = pulse(p.y / 0.13, 0.0, 0.55, f.y / 0.13); if (up) { vec2 c = (fract(p / 1.5 + 0.5) - 0.5) * 1.5; float r = length(c), a = atan(c.y, c.x) + uT * 9.0 * on; float fan = span(r, 0.12, 0.62, w) * mix(pulse(a / 1.2566, 0.0, 0.5, w / max(r, 0.1) / 1.2566), 0.5, 0.35); K.alb = mix(K.alb, vec3(0.02), span(r, -1.0, 0.66, w)); K.alb = mix(K.alb, vec3(0.18), fan); K.alb = mix(K.alb, base * 0.6, lines(r / 0.16, 0.08, w / 0.16) * step(r, 0.66)); } else K.alb *= 0.45 + 0.65 * lv; K.rough = 0.5; K.metal = 0.3; }
  else if (k == 12 || k == 24) { // tinted glass: balcony fronts, glazed roofs
    vec3 v = normalize(vViewPosition), nn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); float c1 = 1.0 - abs(dot(v, nn)); vec3 r = (vec4(reflect(-v, nn), 0.0) * viewMatrix).xyz; float F = 0.08 + 0.92 * c1 * c1 * c1 * c1;
    float fr = k == 24 ? max(lines(p.x / 1.0, 0.035, f.x), lines(p.y / 1.4, 0.03, f.y / 1.4)) : max(1.0 - span(p.y, -1.0, 0.46, f.y), 0.5 * lines(p.x / 1.3, 0.025, f.x / 1.3)); K.alb = mix(base * 0.05, vec3(0.7), fr * 0.8); K.emi = (rudSky(normalize(vec3(r.x, abs(r.y) + 0.02, r.z))) * F + (k == 24 ? vec3(0.95, 0.50, 0.42) * 0.30 * on * (0.5 + n.r) : base * vec3(0.05, 0.05, 0.06))) * (1.0 - fr); K.rough = 0.12; K.env = fr; }
  else if (k == 13 || k == 22) { K.alb = base * mix(vec3(0.40, 0.38, 0.35), vec3(0.95, 0.92, 0.86), smoothstep(0.05, 0.75, texture(uNoise, p * 0.9 + sd * 0.071).b) * 0.22 + 0.55 * m.g) * (0.45 + 0.8 * n.r); K.flatN = k == 13; K.rough = 0.96; if (k == 13) K.alb *= vec3(1.65, 1.60, 1.50); K.alb *= mix(1.0, 0.25, smoothstep(0.55, 0.85, n.r) * (k == 13 ? 1.0 : 0.2)); if (k == 22) K.alb = base * (0.7 + 0.35 * n.r) * (0.88 + 0.2 * m.r) * (1.0 - 0.35 * lines(p.x / 1.48, 0.008, f.x / 1.48)); }
  else if (k == 14) { // storage tank shell: welded courses, rust, a safety stripe
    float ang = atan(vKp.z, vKp.x), R = length(vKp.xz), y = vKp.y; vec2 q = vec2(ang * R, y); float sm = lines(y / 2.4, 0.006, fwidth(y) / 2.4) + lines(ang * 2.5465 + 0.5 * mod(floor(y / 2.4), 2.0), 0.003, 0.01); vec4 s = texture(uNoise, vec2(ang * 2.0 + sd * 0.37, y * 0.012)), b = texture(uNoise, vec2(ang * 0.5, y * 0.05) + sd);
    if (up) { K.alb = base * (0.7 + 0.35 * n.r) * (1.0 - 0.3 * lines(atan(vKp.z, vKp.x) * 2.5, 0.012, 0.02)); } else { K.alb = base * (0.80 + 0.2 * n.r) * (1.0 - 0.32 * min(sm, 1.0)); K.alb = mix(K.alb, vec3(0.24, 0.10, 0.04), smoothstep(0.62, 1.0, s.g * 0.5 + b.r * 0.5) * 0.5 * (0.3 + 0.7 * fract(y / 2.4 + 0.5))); float top = vKc.a * 0.5; K.alb = mix(K.alb, vec3(0.55, 0.06, 0.03), span(y, top - 2.4, top - 1.0, fwidth(y)) * step(9.0, vKc.a)); K.alb *= mix(0.55, 1.0, smoothstep(-top, -top + 2.5, y)); }
    K.rough = 0.5; K.metal = 0.2; }
  else if (k == 15) { K.alb = mix(vec3(0.02), vec3(0.72, 0.50, 0.03), pulse((p.x + p.y) / 0.9, 0.0, 0.5, (f.x + f.y) / 0.9)) * (0.7 + 0.4 * n.r); }
  else if (k == 16) { float ang = atan(vKp.z, vKp.x); K.alb = base * (0.55 + 0.6 * texture(uNoise, vec2(floor(ang * 9.0) * 0.071, vKp.y * 0.02 + sd)).g) * (1.0 - 0.5 * lines(ang * 9.0, 0.06, fwidth(ang) * 9.0 > 1.0 ? 0.2 : fwidth(ang) * 9.0)); float hoop = lines(vKp.y / 0.75, 0.05, f.y / 0.75) * (1.0 - step(0.5, abs(vKn.y))); K.alb = mix(K.alb, vec3(0.16), hoop); }
  else if (k == 17) { K.alb = mix(vec3(0.012, 0.02, 0.055), vec3(0.35), max(lines(p.x / 1.0, 0.02, f.x), lines(p.y / 1.65, 0.015, f.y / 1.65))); K.rough = 0.12; vec3 v = normalize(vViewPosition), r = (vec4(reflect(-v, normalize(vNormal)), 0.0) * viewMatrix).xyz; float c1 = 1.0 - clamp(dot(v, normalize(vNormal)), 0.0, 1.0); K.emi = rudSky(normalize(vec3(r.x, abs(r.y) + 0.02, r.z))) * (0.06 + 0.9 * pow(c1, 4.0)) * step(0.2, vKn.y); K.env = 0.2; }
  else if (k == 18) { // freight container
    bool end = abs(vKn.x) > 0.5; float per = 0.28, x = p.x / per, g = f.x / per, hi = pulse(x, 0.0, 0.4, g), e1 = pulse(x, 0.40, 0.55, g), e2 = pulse(x, 0.85, 1.0, g), amp = end ? 0.25 : 1.0; K.alb = base * (0.72 + 0.45 * n.r) * (1.0 + amp * (0.12 * hi + 0.30 * e2 - 0.38 * e1)); K.alb = mix(K.alb, vec3(0.17, 0.07, 0.03), smoothstep(0.62, 0.85, texture(uNoise, vec2(p.x * 0.2, p.y * 0.03) + sd * 0.3).r) * 0.7);
    vec3 e = vKc.a * 0.5 - abs(vec3(vKp.y, 0.0, 0.0)); K.alb *= 1.0 - 0.65 * (1.0 - smoothstep(0.03, 0.06 + w, e.x)); K.rough = 0.55; K.metal = 0.15; }
  else if (k == 19) { vec2 g = p * vec2(0.13, 0.2) + uT * 0.05 + sd; float q = floor(uT * 0.3 + sd); vec3 c1 = 0.5 + 0.5 * cos(6.283 * (fract(q * 0.37) + vec3(0.0, 0.33, 0.67))), c2 = 0.5 + 0.5 * cos(6.283 * (fract(q * 0.61) + vec3(0.1, 0.4, 0.7))); K.alb = vec3(0.02); K.emi = mix(c1, c2, smoothstep(0.45, 0.55, fract(g.x + g.y * 1.5))) * vKc.a * on * (0.8 + 0.4 * pulse(p.x * 7.0, 0.1, 0.9, f.x * 7.0)); }
  else if (k == 20) { K.alb = mix(vec3(0.10, 0.045, 0.02), vec3(0.05), n.r); K.rough = 0.7; K.metal = 0.4; }
  else if (k == 21) { float c = pulse(p.x / 0.3, 0.1, 0.5, f.x / 0.3); K.alb = base * (0.55 + 0.5 * c) * (0.5 + 0.7 * n.r); K.alb = mix(K.alb, vec3(0.05), smoothstep(0.4, 0.7, m.r) * 0.6); K.rough = 0.55; K.metal = 0.35; K.flatN = true; }
  else if (k == 23) { vec2 b = vec2(p.x / 0.25, p.y / 0.085), g = f / vec2(0.25, 0.085); b.x += 0.5 * mod(floor(b.y), 2.0); float fc = pulse(b.x, 0.05, 1.0, g.x) * pulse(b.y, 0.15, 1.0, g.y); K.alb = mix(vec3(0.3), base * (0.7 + 0.6 * textureGrad(uNoise, (floor(b) + 0.5) / 256.0, vec2(g.x, 0.0) / 256.0, vec2(0.0, g.y) / 256.0).a), fc) * (0.7 + 0.5 * n.r); }
  else if (k == 25) { K.alb = base * (0.8 + 0.3 * n.r); K.flatN = true; K.alb *= mix(1.0, 0.2, smoothstep(0.62, 0.9, m.r)); }
  else if (k == 31) { vec2 q = abs(vKn.y) > 0.5 ? p.yx : p; K.alb = vec3(0.70, 0.47, 0.24) * mix(vec3(1.0), base / max(max(base.r, base.g), max(base.b, 0.01)), step(base.g * 2.0, base.r) * 0.9) * clamp(dot(base, vec3(0.6)), 0.7, 1.25) * (0.55 + 0.75 * texture(uNoise, vec2(q.x * 0.06, q.y * 0.9) + sd * 0.13).g) * (0.8 + 0.3 * n.r); K.alb *= mix(1.0, 0.18, smoothstep(0.66, 0.9, m.r)); K.flatN = true; K.rough = 0.9; }
  else if (k == 32) { // a pane that has gone white: diced, glittering, catching the sky
    vec4 c = texture(uNoise, p * 0.36 + sd * 0.017); float ed = 1.0 - smoothstep(0.0, 0.2, c.b), fl = fract(sin(dot(floor(p * 7.0) + sd, vec2(12.9898, 78.233)) + floor(uT * 14.0) * 1.7) * 43758.5453); vec3 v = normalize(vViewPosition), nn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), rr = (vec4(reflect(-v, nn), 0.0) * viewMatrix).xyz; float c1 = 1.0 - abs(dot(v, nn));
    K.alb = vec3(0.60, 0.70, 0.73) * (0.55 + 0.6 * ed) * (0.8 + 0.4 * n.g); K.rough = 0.22; K.flatN = true; vec3 sk = rudSky(normalize(vec3(rr.x, abs(rr.y) + 0.03, rr.z))); K.emi = mix(sk, vec3(dot(sk, vec3(0.45)) + 0.03), 0.62) * (0.45 + 0.9 * c1 * c1) + rudSky(RUD_SUN) * pow(max(dot(normalize(rr), RUD_SUN), 0.0), 24.0) * 2.0 + vec3(1.0, 0.78, 0.5) * step(0.985, fl) * 2.5 * (1.0 - smoothstep(0.02, 0.10, w)); }
  else if (k == 33) { // crate: planks, battens, a stencil
    vec2 h = vKe.xy * 0.5, q = p / vKe.xy + 0.5; float bd = p.y / 0.2, bat = clamp(step(h.x - 0.13, abs(p.x)) + step(h.y - 0.13, abs(p.y)), 0.0, 1.0); K.alb = base * (0.6 + 0.6 * texture(uNoise, vec2(p.x * 0.07, floor(bd) * 0.17) + sd * 0.11).g) * (1.0 - 0.55 * lines(bd, 0.05, f.y / 0.2) * (1.0 - bat)) * (0.82 + 0.3 * bat);
    if (abs(vKn.y) < 0.5) K.alb = mix(K.alb, vec3(0.045, 0.03, 0.025), art(6, q, f / vKe.xy).r * 0.85 * (0.7 + 0.5 * m.r)); }
  else if (k == 34) { K.alb = vec3(0.05); float c = texture(uNoise, p * 0.09 + uT * 0.006).r, a = 1.0 - smoothstep(0.0, 0.16, texture(uNoise, p * 0.12).b); K.emi = mix(vec3(0.10, 0.55, 1.0) * 2.4, vec3(0.6, 0.95, 1.0) * 7.0, a) * (0.4 + 0.9 * c) * (0.85 + 0.15 * sin(uT * 5.0)); K.rough = 0.9; }
  else if (k == 35) { // factory glazing: small panes, warm light, one in seven replaced with whatever was lying about
    vec2 g = p / vec2(0.62, 0.80), c = floor(g), h = vec2(hh(int(c.x) + 60, int(c.y) + 60, int(sd)), hh(int(c.y) + 60, int(c.x) + 60, int(sd) + 3)); float fr = max(lines(g.x, 0.05, f.x / 0.62), lines(g.y, 0.045, f.y / 0.80)), gone = step(1.0 - dm * 1.1, h.y); K.alb = mix(vec3(0.03), vec3(0.10, 0.09, 0.08), fr); K.rough = 0.3;
    K.emi = base * vKc.a * on * (1.0 - fr) * (0.55 + 0.6 * h.x) * (0.65 + 0.5 * smoothstep(-0.5, 0.5, p.y / max(vKe.y, 0.1))) * mix(1.0, 0.12, step(0.86, h.x)) * (1.0 - 0.8 * gone) * (0.8 + 0.35 * n.r); }
  else if (k == 36) { K.alb = base * (0.6 + 0.5 * n.r); K.rough = 0.6; if (kitCut(36, p, f)) discard; float cap = step(0.52, p.y); K.alb = mix(K.alb, vec3(0.75, 0.7, 0.6), cap); K.alb *= 0.55 + 0.6 * abs(cos((p.x / 0.34 - floor(p.x / 0.34) - 0.5) * 3.0)); }
  else if (k >= 26) shell(k, n, m, base, sd, dm, on);
  if (dm > 0.02 && k != 32 && k != 5 && k != 6) { K.alb *= 1.0 - 0.75 * smoothstep(0.62, 1.0, n.r * 0.8 + dm * 0.4); K.emi *= 1.0 - 0.4 * dm; }
}
`;

const depthLayer = (vertPars: string, vertMain: string, u: Uniforms, key: string, cut: string): THREE.MeshDepthMaterial => {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.defines = { RUD_DEPTH: 1 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('void main() {', `${vertPars}\nvoid main() {`).replace('#include <begin_vertex>', `${vertMain}\nvec3 transformed = wp;`);
    if (cut) s.fragmentShader = s.fragmentShader.replace('void main() {', `${KIT_FRAG_PARS}\nvoid main() {`).replace('#include <clipping_planes_fragment>', cut);
  };
  m.customProgramCacheKey = () => `rud-${key}-depth`;
  return m;
};

const litShader = (s: { vertexShader: string; fragmentShader: string }, vp: string, vm: string, fp: string, fm: string, call: string, sf: string, nrm: string) => {
  s.vertexShader = s.vertexShader.replace('void main() {', `${vp}\nvoid main() {`)
    .replace('#include <beginnormal_vertex>', `${vm}\nvec3 objectNormal = wn;`).replace('#include <begin_vertex>', 'vec3 transformed = wp;');
  s.fragmentShader = s.fragmentShader.replace('void main() {', `${SKY_GLSL}\n${fp}\n${fm}\nvoid main() {`)
    .replace('#include <map_fragment>', call).replace('#include <color_fragment>', `diffuseColor.rgb = clamp(${sf}.alb, 0.0, 1.0);`)
    .replace('#include <roughnessmap_fragment>', `float roughnessFactor = ${sf}.rough;`).replace('#include <metalnessmap_fragment>', `float metalnessFactor = ${sf}.metal;`)
    .replace('#include <normal_fragment_maps>', nrm).replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += ${sf}.emi;`)
    .replace('#include <lights_fragment_end>', `#if defined( RE_IndirectSpecular )\nradiance *= ${sf}.env;\n#endif\n#include <lights_fragment_end>`);
};

export function makeCellMaterial(u: Uniforms, low: boolean): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const setLow = (l: boolean) => { mat.defines = { STANDARD: '', ...(l ? { RUD_LOW: 1 } : {}) }; };
  setLow(low); mat.userData.setLow = setLow;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    litShader(s, CELL_VERT_PARS, CELL_VERT_MAIN, CELL_FRAG_PARS, FACADE_MAIN, 'rudShade();', 'S', /* glsl */ `
      { vec3 T = mat3(viewMatrix) * gFrame[0], B = mat3(viewMatrix) * gFrame[1], N = mat3(viewMatrix) * gFrame[2];
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), geo = normalize(cross(px, py));
        if (gStyle == 8 && gFace == 2 || gStyle == 16 || uChunk > 0.5 || !gl_FrontFacing) N = geo;
        normal = normalize(T * S.n.x + B * S.n.y + N * S.n.z);
        float hx = dFdx(S.h), hy = dFdy(S.h), k = gNear * 0.8; vec3 r1 = cross(py, N), r2 = cross(N, px); float det = dot(px, r1);
        vec3 g = sign(det) * (hx * r1 + hy * r2) * k; float gl = length(g), mx = abs(det) * 1.2; if (gl > mx) g *= mx / gl;
        normal = normalize(abs(det) * normal - g); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= S.ao; reflectedLight.directDiffuse *= S.sun;');
  };
  mat.customProgramCacheKey = () => 'rud-cells';
  return { mat, depth: depthLayer(CELL_VERT_PARS, CELL_VERT_MAIN, u, 'cells', '') };
}

export function makeKitMaterial(u: Uniforms): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const pars = KIT_VERT_PARS + 'varying vec3 vKe;\n', main = KIT_VERT_MAIN + 'vKe = vec3((kFlags & 32) != 0 ? vec2(0.0, kVel.y) : abs(bn.x) > 0.5 ? scl.zy : abs(bn.y) > 0.5 ? scl.xz : scl.xy, kDmg);\n';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    litShader(s, pars, main, KIT_FRAG_PARS, KIT_FRAG_MAIN, 'kitShade();', 'K',
      /* glsl */ `
      { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); if (K.flatN) normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        float hx = dFdx(K.h), hy = dFdy(K.h); if (abs(hx) + abs(hy) > 0.0) { vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); vec3 g = sign(det) * (hx * r1 + hy * r2); float gl = length(g), mx = abs(det) * 1.2; if (gl > mx) g *= mx / gl; normal = normalize(abs(det) * normal - g); } }`);
    s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= K.ao;').replace('#include <emissivemap_fragment>', '')
      .replace('totalEmissiveRadiance += K.emi;', 'totalEmissiveRadiance += K.emi; { vec3 wn = (vec4(normal, 0.0) * viewMatrix).xyz; totalEmissiveRadiance += diffuseColor.rgb * rudSky(normalize(wn + vec3(0.0, 0.42, 0.0))) * 0.34; }');
  };
  mat.customProgramCacheKey = () => 'rud-kit';
  return { mat, depth: depthLayer(pars, main, u, 'kit', 'int kk = int(vKi.x + 0.5); if (kk == 7 && kitCut(7, kitUv(vKn), vec2(0.05))) discard; if (kk > 25 && kk < 30 && min(min(vKx.x, vKx.y), min(vKx.z, vKx.w)) < 50.0 && shellCut(vec2(atan(vKp.x, vKp.z) * vKc.a, vKp.y), 0.5, 0.1, kk == 29)) discard;') };
}
