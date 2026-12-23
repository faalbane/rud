/**
 * From the encoded scene to the canvas. What stands close together shades each other (half size), wet ground mirrors the picture itself, small copies
 * of the picture give glow and exposure; then one pass puts scene, effects, glow, exposure and film curve together, and one scales the result to the display.
 *   ao, ssr          with the light library: they know what the sun does at a place, so a sunlit wall is not dirtied and a puddle does not mirror twice
 *   small            everything that is only blurring or averaging, one program: AO blur, the small copy, the glow made of its mip levels, exposure
 *   final, present   every frame;  lens  replays only (focus, shutter)
 * Every change of the target costs a tiled card (Apple, phones) about as much as a million pixels: that is why the glow is one pass over the mip levels of one copy, and why small cards
 * have their canvas exactly as large as the picture and get it straight from `final` (DIRECT), with the sharpening in the same pass; the browser scales it to the display for nothing.
 */
import * as THREE from 'three';
import type { Quality } from '../types.ts';
import { type Builder, pause, type Work } from './light/build.ts';
import { DECODE_GLSL, LIGHT_GLSL } from './light/glsl.ts';
import { LIGHT, light } from './light/state.ts';
import type { PipelineSpec } from './quality.ts';

/** Refracting shock front or heat column. Centre in world space, sizes in metres, strength ~0..1. */
export interface Distortion { x: number; y: number; z: number; radius: number; width: number; strength: number }
export const MAX_WAVES = 4;

/** Everything the game/director can drive. All in presentation units, reset() on a new run. */
export interface PostState {
  /** Warm light from nearby detonations, 0..1.5: lifts the exposure a little, never a veil. */
  flash: number;
  /** Re-entry whiteout 0..1. */
  whiteout: number;
  /** Letterbox 0..1 (1 = 2.39:1-ish bars). */
  bars: number;
  /** 0..1 fade to black. */
  fade: number;
  /** Manual exposure multiplier on top of adaptation. */
  exposure: number;
  /** 0 = the lens meters the light, 1 = it stands still (space, where a black sky would blind it). */
  space: number;
  /** Darker rim for slow motion 0..1. */
  focus: number;
  /** Replays only: distance in focus (m), how shallow it is (0 = everything sharp, 1 = close-up), and how long the shutter is open (0 = no motion blur, 1 = film). */
  focusAt: number; aperture: number; shutter: number;
  /** World distance below which motion blur is suppressed (keeps the hero object sharp). */
  sharpWithin: number;
  /** 0 = nothing down there reflects (the Moon). */
  wet: number;
  /** Skip history this frame (camera cut). */
  cut: boolean;
  waves: Distortion[];
  /** Without effect since version 3; still written by version 2 code. */
  aberration: number; rush: number; mist: number;
}
export const defaultPostState = (): PostState => ({ flash: 0, whiteout: 0, bars: 0, fade: 0, exposure: 1, space: 0, focus: 0, focusAt: 100, aperture: 0, shutter: 0, sharpWithin: 60, wet: 1, cut: true, waves: [], aberration: 0, rush: 0, mist: 0 });

const VERT = /* glsl */ `precision highp float; in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const HEAD = /* glsl */ `precision highp float; precision highp int; precision highp sampler2D; in vec2 vUv; out vec4 oColor;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
/** What is not a number becomes nothing: one such pixel in the effects would spread through the glow and turn the whole picture black. Asked of the bits, because a compiler in a hurry takes for granted that every number is one. */
vec4 sane(vec4 c) { return min(mix(c, vec4(0.0), greaterThan(floatBitsToUint(c) & 0x7fffffffu, uvec4(0x7f800000u))), 2e4); }
${DECODE_GLSL}
`;
const DEPTH = /* glsl */ `uniform sampler2D tDepth; uniform vec2 uNearFar; uniform vec4 uProj; uniform mat4 uCamWorld;
float linZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
float sceneZ(vec2 uv) { return linZ(textureLod(tDepth, uv, 0.0).r); }
/** View-space position; uProj = (tan(fovx/2), tan(fovy/2), 0, 0). */
vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uProj.xy * z, -z); }
vec3 posAt(vec2 uv) { return viewPos(uv, sceneZ(uv)); }
vec3 normalAt(vec2 uv, vec3 p, vec2 e) {
  vec3 l = p - posAt(uv - vec2(e.x, 0.0)), r = posAt(uv + vec2(e.x, 0.0)) - p, d = p - posAt(uv - vec2(0.0, e.y)), u = posAt(uv + vec2(0.0, e.y)) - p;
  return normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u)); }
`;

/** Ground truth ambient occlusion (Jimenez 2016), then what it does to THIS place: only the light of sky and walls is blocked, not the sun. r = factor for the finished colour, g = distance, for everybody who works at half size. */
const AO_FRAG = HEAD + DEPTH + `uniform vec3 cameraPosition;\n` + LIGHT_GLSL + /* glsl */ `uniform vec2 uSize; uniform float uRadius;
void main() {
  float z = sceneZ(vUv); if (z > 900.0) { oColor = vec4(1.0, min(z, 6e4), 0.0, 1.0); return; }
  vec3 p = viewPos(vUv, z), n = normalAt(vUv, p, 1.0 / uSize), v = normalize(-p);
  float rad = uRadius * (1.0 + z * 0.012), px = min(rad / (z * uProj.y) * 0.5 * uSize.y, 90.0), noise = ign(gl_FragCoord.xy), vis = 0.0;
  const int SLICES = 2, STEPS = 5;
  for (int s = 0; s < SLICES; s++) {
    float phi = 3.14159265 * (float(s) + noise) / float(SLICES); vec2 om = vec2(cos(phi), sin(phi));
    vec3 dir = vec3(om, 0.0), ortho = dir - v * dot(dir, v), axis = normalize(cross(dir, v)), pn = n - axis * dot(n, axis);
    float pl = length(pn) + 1e-5, cn = clamp(dot(pn, v) / pl, 0.0, 1.0), nA = sign(dot(ortho, pn)) * acos(cn);
    for (int side = 0; side < 2; side++) {
      float sg = side == 0 ? -1.0 : 1.0, ch = -1.0;
      for (int j = 0; j < STEPS; j++) {
        float t = (float(j) + fract(noise * 7.13 + float(s) * 0.37)) / float(STEPS); t = t * t + 1.2 / max(px, 1.2);
        vec3 d = posAt(vUv + sg * om * t * px / uSize) - p; float len = length(d);
        ch = max(ch, mix(-1.0, dot(d / max(len, 1e-3), v), clamp(1.6 - 1.6 * len / rad, 0.0, 1.0)));
      }
      float h = nA + clamp(sg * acos(clamp(ch, -1.0, 1.0)) - nA, -1.5707963, 1.5707963);
      vis += pl * (cn + 2.0 * h * sin(nA) - cos(2.0 * h - nA)) * 0.25;
    }
  }
  vis = pow(clamp(vis / float(SLICES), 0.0, 1.0), 1.35);
  vec3 wp = (uCamWorld * vec4(p, 1.0)).xyz, wn = mat3(uCamWorld) * n; float nl = dot(wn, uSunDir), sun = nl > 0.0 ? luma(uSunColor) * nl * rudShadow(wp, wn) : 0.0, sky = luma(rudAmbient(wp, wn));
  oColor = vec4(mix((sun + sky * vis) / max(sun + sky, 1e-4), 1.0, smoothstep(500.0, 900.0, z)), z, 0.0, 1.0);
}`;

/** Wet ground and water (alpha of the scene below 1): follow the mirrored ray through the picture. The surface has already mirrored its surroundings by cube map; what comes out is the difference between that and the truth. */
const SSR_FRAG = HEAD + DEPTH + `uniform vec3 cameraPosition;\n` + LIGHT_GLSL + /* glsl */ `uniform sampler2D tScene, tFx; uniform mat4 uView; uniform float uWet;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
uniform float uTime;
void main() { // rgb: what the mirror shows there. a: how bright the picture already has it, from the cube maps; that much is taken away before
  oColor = vec4(0.0); vec4 s4 = vec4(textureOffset(tScene, vUv, ivec2(-6)).a, textureOffset(tScene, vUv, ivec2(6, -6)).a, textureOffset(tScene, vUv, ivec2(-6, 6)).a, textureOffset(tScene, vUv, ivec2(6)).a);
  float wet = 1.0 - textureLod(tScene, vUv, 0.0).a; if (wet < 0.1) wet = 1.0 - min(min(s4.x, s4.y), min(s4.z, s4.w)); if (wet < 0.1) return; // a little further than the puddle goes: its edge is cut out at full size, in the last pass
  float z = sceneZ(vUv); if (z > 700.0) return;
  vec3 p = viewPos(vUv, z), w = (uCamWorld * vec4(p, 1.0)).xyz; bool water = w.y < -1.5; float rough = water ? 0.2 : mix(0.30, 0.025, smoothstep(0.4, 0.9, wet)), spread = water ? 0.03 : mix(0.06, 0.004, wet);
  vec2 j = vec2(ign(gl_FragCoord.xy), ign(gl_FragCoord.yx + 17.0)) - 0.5; if (water) j += vec2(vn(w.xz * 0.35 + uTime * 0.6), vn(w.zx * 0.35 - uTime * 0.5)) - 0.5;
  vec3 n = normalize(vec3(j.x * spread, 1.0, j.y * spread)), v = normalize(w - uCamWorld[3].xyz), r = reflect(v, n); r.y = abs(r.y);
  float nv = clamp(dot(-v, n), 1e-3, 1.0); vec2 ab = rudBrdf(rough, nv); float F = water ? 0.02 + 0.57 * pow(1.0 - nv, 3.8) : 0.04 * ab.x + ab.y; // the same as in the shaders of street and water
  vec3 rv = mat3(uView) * r, o = p + rv * (0.15 + z * 0.004); float st = 0.35 + z * 0.012, t = st * ign(gl_FragCoord.xy + 5.0), pt = 0.0; vec2 uv = vUv; bool hit = false;
  for (int i = 0; i < 24; i++) {
    vec3 q = o + rv * t; if (q.z > -0.5) break;
    uv = q.xy / (-q.z * uProj.xy) * 0.5 + 0.5; if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;
    float dz = -q.z - sceneZ(uv); if (dz > 0.0 && dz < st * 2.5 + 1.0) { hit = true; break; } pt = t; st *= 1.2; t += st;
  }
  if (hit) { float a = pt, b = t; for (int i = 0; i < 4; i++) { float m = (a + b) * 0.5; vec3 q = o + rv * m; vec2 u = q.xy / (-q.z * uProj.xy) * 0.5 + 0.5; if (-q.z > sceneZ(u)) { b = m; uv = u; } else a = m; } }
  vec2 e = smoothstep(vec2(0.0), vec2(0.09), uv) * smoothstep(vec2(0.0), vec2(0.09), 1.0 - uv); vec4 fx = sane(textureLod(tFx, clamp(uv, 0.0, 1.0), 0.0)); float k = uWet * F * e.x * e.y * (1.0 - smoothstep(450.0, 700.0, z)) * exp(-uAir.x * z);
  vec3 old = rudReflect(w, r, rough), c = fx.rgb + (hit ? rudDecode(textureLod(tScene, uv, 0.0).rgb) : old) * (1.0 - fx.a); c /= 1.0 + max(luma(c) - 2.0, 0.0) * 0.12; // a flash in a puddle is a glint, not a second sun
  oColor = vec4(c, luma(old)) * k;
}`;

/** One program for everything that is only a handful of reads and an average. */
const SMALL_FRAG = HEAD + /* glsl */ `uniform highp sampler2D tA; uniform sampler2D tB; uniform vec2 uNearFar; uniform int uMode; uniform vec2 uStep; uniform vec4 uK;
/** One mip level of tA through a cubic B-spline, in four reads (after Sigg and Hadwiger 2005). */
vec4 soft(float l) {
  vec2 s = vec2(textureSize(tA, int(l))), x = vUv * s - 0.5, i = floor(x), f = x - i, g = 1.0 - f, w0 = g * g * g / 6.0, w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f), w3 = f * f * f / 6.0, a = w0 + w1, b = 1.0 - a, p = (i - 0.5 + w1 / a) / s, q = (i + 1.5 + w3 / b) / s;
  return (textureLod(tA, p, l) * a.x + textureLod(tA, vec2(q.x, p.y), l) * b.x) * a.y + (textureLod(tA, vec2(p.x, q.y), l) * a.x + textureLod(tA, q, l) * b.x) * b.y; }
vec3 lit(vec2 uv) { vec4 f = sane(textureLod(tB, uv, 0.0)); return rudDecode(textureLod(tA, uv, 0.0).rgb) * (1.0 - min(f.a, 1.0)) + f.rgb; }
void main() {
  if (uMode == 0) { // blur along uStep, but not across the edge of a thing: tB.g is the distance
    float z = textureLod(tB, vUv, 0.0).g, sum = 1.0; vec4 c = textureLod(tA, vUv, 0.0); for (int i = -3; i <= 3; i++) { if (i == 0) continue; vec2 uv = vUv + uStep * float(i); float w = exp(-float(i * i) * 0.16) * max(0.0, 1.0 - abs(textureLod(tB, uv, 0.0).g - z) / (z * 0.02 + 0.15)); c += textureLod(tA, uv, 0.0) * w; sum += w; }
    oColor = c / sum; return; }
  if (uMode == 1) { // first copy: rgb = only what is brighter than a sunlit white wall, a = logarithm of the brightness, for the exposure; more than white counts as white, or the street would go dark around every fireball
    vec3 s = vec3(0.0); float ws = 0.0, l = 0.0; for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) { vec3 c = lit(vUv + (vec2(x, y) - 1.0) * uStep); float a = luma(c), w = 1.0 / (1.0 + a), m = max(c.r, max(c.g, c.b)); l += log2(clamp(a, 0.004, 1.5)); s += c * (smoothstep(uK.x, uK.x * 3.0, m) * w); ws += w; }
    oColor = vec4(min(s / ws, 60.0), l / 9.0); return; }
  if (uMode == 2) { // the glow: all sizes of the copy at once, each magnified without corners. alpha: only the largest, for the eye that adapts to a part of the picture
    const float glow[LEVELS] = float[LEVELS](GLOW); vec4 c = vec4(0.0); for (int i = 0; i < LEVELS; i++) { vec4 t = soft(float(i)); c += vec4(t.rgb, i < LEVELS - 2 ? 0.0 : t.a * 0.5) * vec4(vec3(glow[i]), 1.0); }
    oColor = c; return; }
  if (uMode == 5) { oColor = vec4(1.0, uNearFar.x * uNearFar.y / (uNearFar.y - textureLod(tA, vUv, 0.0).r * (uNearFar.y - uNearFar.x)), 0.0, 1.0); return; } // nothing but the distance
  // exposure: mean of the logarithms, the middle counts more, moving slowly; with uK.y the eye rests at the value that changes nothing (-1.9, see FINAL_VERT)
  float s = 0.0, ws = 0.0; for (int y = 0; y < 5; y++) for (int x = 0; x < 8; x++) { vec2 uv = (vec2(x, y) + 0.5) / vec2(8.0, 5.0), q = uv - 0.5; float w = exp(-dot(q, q) * 3.0); s += textureLod(tA, uv, float(LEVELS - 2)).a * w; ws += w; }
  oColor = vec4(mix(sane(textureLod(tB, vec2(0.5), 0.0)).r, mix(s / ws, -1.9, uK.y), uK.x));
}`;

const FINAL_VERT = /* glsl */ `precision highp float; in vec3 position; out vec2 vUv; flat out vec2 vEv; uniform highp sampler2D tExposure; uniform vec4 uExpose;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); float mean = textureLod(tExposure, vec2(0.5), 0.0).r; vEv = vec2(exp2(clamp((-1.9 - mean) * 0.6, -0.5, 2.0) * uExpose.y) * uExpose.x, mean); }`;
const FINAL_FRAG = HEAD.replace('in vec2 vUv;', 'in vec2 vUv; flat in vec2 vEv;') + DEPTH + /* glsl */ `
uniform sampler2D tScene, tFx, tAo, tSsr, tBloom; uniform vec2 uSize, uHalf; uniform float uFlash, uWhite, uFade, uFocus, uGlow, uLocal, uSharp, uBars; uniform vec4 uWave[${MAX_WAVES}]; uniform vec2 uWaveK[${MAX_WAVES}];
#ifdef FXAA
vec3 scene(vec2 uv) { // Lottes' console FXAA; the buffer is encoded the way the eye sees, which is what it wants
  vec2 e = 1.0 / uSize; vec3 m = textureLod(tScene, uv, 0.0).rgb, a = textureLod(tScene, uv + vec2(-0.5, -0.5) * e, 0.0).rgb, b = textureLod(tScene, uv + vec2(0.5, -0.5) * e, 0.0).rgb, c = textureLod(tScene, uv + vec2(-0.5, 0.5) * e, 0.0).rgb, d = textureLod(tScene, uv + vec2(0.5, 0.5) * e, 0.0).rgb;
  float la = luma(a), lb = luma(b), lc = luma(c), ld = luma(d), lm = luma(m), mn = min(lm, min(min(la, lb), min(lc, ld))), mx = max(lm, max(max(la, lb), max(lc, ld)));
#ifdef DIRECT
  vec3 sharp = max(m + (m - (a + b + c + d) * 0.25) * uSharp, 0.0); // the sharpening of the last lens, with what has been read already
#else
  vec3 sharp = m;
#endif
  if (mx - mn < max(0.03, mx * 0.09)) return rudDecode(sharp);
  vec2 dir = vec2(-((la + lb) - (lc + ld)), (la + lc) - (lb + ld)); float k = 1.0 / (min(abs(dir.x), abs(dir.y)) + max((la + lb + lc + ld) * 0.03, 0.008)); dir = clamp(dir * k, -6.0, 6.0) * e;
  vec3 s1 = 0.5 * (textureLod(tScene, uv - dir / 6.0, 0.0).rgb + textureLod(tScene, uv + dir / 6.0, 0.0).rgb), s2 = s1 * 0.5 + 0.25 * (textureLod(tScene, uv - dir * 0.5, 0.0).rgb + textureLod(tScene, uv + dir * 0.5, 0.0).rgb); float l2 = luma(s2); return rudDecode(l2 < mn || l2 > mx ? s1 : s2); }
#else
vec3 scene(vec2 uv) { return rudDecode(textureLod(tScene, uv, 0.0).rgb); }
#endif
/** Film: half a stop steeper than life in the middle, a toe that keeps the shade of a street open, a long shoulder (Naka and Rushton's curve). 0.2 stays 0.2, 7 is white. Per channel, so fire walks from orange over yellow to white; but what is far beyond white is dimmed as a whole first, or every flame would be a hole in the picture. */
vec3 film(vec3 x) { x /= 1.0 + 0.2 * max(max(x.r, max(x.g, x.b)) - 2.0, 0.0); x = pow(x, vec3(1.6)); return 1.02 * x / (x + 0.3122); }
void main() {
  vec2 uv = vUv; float asp = uSize.x / uSize.y;
  for (int i = 0; i < ${MAX_WAVES}; i++) { vec4 w = uWave[i]; if (w.w <= 0.0) continue; vec2 d = (uv - w.xy) * vec2(asp, 1.0); float l = length(d) + 1e-5, x = (l - w.z) / uWaveK[i].x; if (abs(x) < 1.0) { float k = 1.0 - x * x; uv -= d / l / vec2(asp, 1.0) * k * k * w.w; } }
  vec3 c = scene(uv);
#ifdef DIRECT
  vec4 fx = sane(textureLod(tFx, uv, 0.0)); float l0 = luma(c);
#else
  // Half-size pictures: blended where the four neighbours lie on one surface, the nearest in depth where they do not.
  float z = sceneZ(uv); vec2 q = uv * uHalf - 0.5, f = fract(q), t = 1.0 / uHalf, b = (floor(q) + 0.5) * t; vec4 zs;
#ifdef AO
  vec2 a0 = textureLod(tAo, b, 0.0).rg, a1 = textureLod(tAo, b + vec2(t.x, 0.0), 0.0).rg, a2 = textureLod(tAo, b + vec2(0.0, t.y), 0.0).rg, a3 = textureLod(tAo, b + t, 0.0).rg; zs = vec4(a0.g, a1.g, a2.g, a3.g);
#else
  zs = vec4(sceneZ(b), sceneZ(b + vec2(t.x, 0.0)), sceneZ(b + vec2(0.0, t.y)), sceneZ(b + t));
#endif
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y) / (0.02 + abs(zs - z) / (z * 0.04 + 0.25)); w /= dot(w, vec4(1.0));
#define UP(s) (textureLod(s, b, 0.0) * w.x + textureLod(s, b + vec2(t.x, 0.0), 0.0) * w.y + textureLod(s, b + vec2(0.0, t.y), 0.0) * w.z + textureLod(s, b + t, 0.0) * w.w)
  float l0 = luma(c);
#ifdef SSR
  vec4 glass = UP(tSsr) * (1.0 - textureLod(tScene, uv + 0.5 / uSize, 0.0).a); c *= 1.0 - min(glass.a / max(l0, 1e-3), 0.8); // darker as a whole, so that no colour can be left over
#endif
#ifdef AO
  c *= mix(dot(w, vec4(a0.r, a1.r, a2.r, a3.r)), 1.0, smoothstep(2.4, 5.0, l0)); // lamps and flames light themselves
#endif
#ifdef SSR
  c += glass.rgb;
#endif
#ifdef FX_FULL
  vec4 fx = sane(textureLod(tFx, uv, 0.0));
#else
  vec4 fx = sane(UP(tFx));
#endif
#endif
  c = max(sane(vec4(c, 0.0)).rgb * (1.0 - clamp(fx.a, 0.0, 1.0)) + fx.rgb, 0.0);
  // An eye looks into the shade and sees what is there, a lens does not: parts of the picture that are darker than the whole get up to half a stop more. own keeps the sky beside a roof from joining in, so nothing has a halo.
  vec4 wide = textureLod(tBloom, uv, 0.0); float own = log2(luma(c) + 0.002), gain = exp2(clamp((vEv.y - own - clamp(wide.a - own, -1.2, 1.2)) * 0.20, -0.2, 0.7) * uLocal);
  c = c * gain + wide.rgb * uGlow;
  c = c * (1.0 + vec3(0.5, 0.34, 0.2) * uFlash) + vec3(1.0, 0.86, 0.72) * uWhite * uWhite * 14.0;
  vec2 rc = (vUv - 0.5) * vec2(asp, 1.0); c = film(c * (vEv.x * (1.0 - smoothstep(0.25, 1.3, dot(rc, rc)) * (0.3 + 0.5 * uFocus))));
  // Rich, not loud: what is dull gets more colour, what is loud already stays as it is, deep shadows and highlights keep what they have.
  float l = luma(c), loud = 1.0 - min(c.r, min(c.g, c.b)) / max(max(c.r, max(c.g, c.b)), 1e-3); c = max(mix(vec3(l), c, 1.0 + 0.5 * (1.0 - loud) * (1.0 - abs(2.0 * sqrt(min(l, 1.0)) - 1.0)) - 0.35 * uFocus * (1.0 - smoothstep(0.2, 0.6, l))), 0.0);
  c = mix(c, vec3(1.0, 0.985, 0.96), smoothstep(0.72, 1.0, uWhite)) * (1.0 - uFade);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
#ifdef DIRECT
  float bar = uBars * max(0.0, 0.5 - 0.5 * asp / 2.2) * step(1.2, asp); c = (c + (ign(gl_FragCoord.xy) - 0.5) / 255.0) * smoothstep(bar - 0.5 / uSize.y, bar + 0.5 / uSize.y, min(vUv.y, 1.0 - vUv.y) + 1e-4);
#endif
  oColor = vec4(c, 1.0);
}`;

/** Replays: shallow focus for close-ups (near things may bleed over far ones, not the other way round) and an open shutter. Works on the finished picture; bright spots are given back some of what the film curve took from them. */
const LENS_FRAG = HEAD + DEPTH + /* glsl */ `uniform sampler2D tPic; uniform vec2 uTexel; uniform vec4 uLens; uniform mat4 uPrevVP;
float coc(float z) { return min(abs(z - uLens.x) / max(z, uLens.x * 0.35), 1.0) * uLens.y; }
vec3 read(vec2 uv) { vec3 c = textureLod(tPic, uv, 0.0).rgb; c *= c; return c / (1.04 - c); }
void main() {
  float z = sceneZ(vUv), n = ign(gl_FragCoord.xy); vec3 c = read(vUv); float tot = 1.0;
  if (uLens.y > 0.6) { float own = coc(z), a = n * 6.2832; for (int i = 1; i <= 34; i++) { float r = sqrt(float(i) / 34.0) * uLens.y; a += 2.39996; vec2 q = vUv + vec2(cos(a), sin(a)) * r * uTexel; float sz = sceneZ(q), sc = coc(sz); if (sz > z) sc = min(sc, own * 2.0); c += mix(c / tot, read(q), smoothstep(r - 0.7, r + 0.7, sc)); tot += 1.0; } }
  if (uLens.z > 0.0) {
    vec4 pc = uPrevVP * (uCamWorld * vec4(viewPos(vUv, z), 1.0)); vec2 v = pc.w > 0.0 ? (vUv - (pc.xy / pc.w * 0.5 + 0.5)) * uLens.z * smoothstep(uLens.w * 0.75, uLens.w * 1.5, z) : vec2(0.0); v *= min(1.0, 0.035 / max(length(v), 1e-6));
    if (dot(v / uTexel, v / uTexel) > 0.6) { c /= tot; tot = 1.0; for (int i = 0; i < 10; i++) { vec2 q = vUv + v * ((float(i) + n) / 10.0 - 0.5); float w = 0.02 + smoothstep(uLens.w * 0.6, uLens.w, sceneZ(q)); c += read(q) * w; tot += w; } }
  }
  c /= tot; oColor = vec4(sqrt(c * 1.04 / (1.0 + c)), 1.0);
}`;

/**
 * From the finished picture to the canvas, which has the display's own pixels: more than were shaded. Edges are followed rather than smeared
 * (UPSCALE 2: a kernel turned along the edge, after AMD's FidelityFX Super Resolution 1.0, MIT licence; UPSCALE 1: five-tap Catmull-Rom for small cards),
 * then a little sharpening that never overshoots. Half a step of noise hides the steps of an 8-bit display.
 */
const PRESENT_FRAG = HEAD + /* glsl */ `uniform sampler2D tPic; uniform vec2 uSize, uOut; uniform float uSharp, uBars;
vec3 look(vec2 uv) { return textureLod(tPic, uv, 0.0).rgb; }
#if UPSCALE == 2
float light(vec3 c) { return c.g + 0.5 * (c.r + c.b); }
/** One corner of the pixel's cell: which way the brightness runs there, and whether it is an edge or just a dot. */
void lean(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e) {
  float x = d - b, y = e - a, lx = clamp(abs(x) / max(max(abs(d - c), abs(c - b)), 1e-5), 0.0, 1.0), ly = clamp(abs(y) / max(max(abs(e - c), abs(c - a)), 1e-5), 0.0, 1.0);
  dir += vec2(x, y) * w; len += (lx * lx + ly * ly) * w;
}
void tap(inout vec4 s, vec2 o, vec2 dir, vec2 len, float lob, float clip, vec3 c) {
  vec2 v = vec2(dot(o, dir), dot(o, vec2(-dir.y, dir.x))) * len; float d = min(dot(v, v), clip), b = 0.4 * d - 1.0, a = lob * d - 1.0; s += vec4(c, 1.0) * (1.5625 * b * b - 0.5625) * a * a;
}
#define T(x, y) texelFetch(tPic, clamp(at + ivec2(x, y), ivec2(0), last), 0).rgb
vec3 picture(vec2 uv) {
  vec2 p = uv * uSize - 0.5, i = floor(p); p -= i; ivec2 at = ivec2(i), last = ivec2(uSize) - 1;
  vec3 b = T(0, -1), c = T(1, -1), e = T(-1, 0), f = T(0, 0), g = T(1, 0), h = T(2, 0), k = T(-1, 1), j = T(0, 1), m = T(1, 1), l = T(2, 1), n = T(0, 2), o = T(1, 2);
  float B = light(b), C = light(c), E = light(e), F = light(f), G = light(g), H = light(h), K = light(k), J = light(j), M = light(m), L = light(l), N = light(n), O = light(o);
  vec2 dir = vec2(0.0); float len = 0.0;
  lean(dir, len, (1.0 - p.x) * (1.0 - p.y), B, E, F, G, J); lean(dir, len, p.x * (1.0 - p.y), C, F, G, H, M); lean(dir, len, (1.0 - p.x) * p.y, F, K, J, M, N); lean(dir, len, p.x * p.y, G, J, M, L, O);
  float d2 = dot(dir, dir); dir = d2 < 3e-5 ? vec2(1.0, 0.0) : dir * inversesqrt(d2); len *= 0.5; len *= len;
  float stretch = 1.0 / max(abs(dir.x), abs(dir.y)), lob = 0.5 - 0.29 * len, clip = 1.0 / lob; vec2 l2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len); vec4 s = vec4(0.0);
  tap(s, vec2(0, -1) - p, dir, l2, lob, clip, b); tap(s, vec2(1, -1) - p, dir, l2, lob, clip, c); tap(s, vec2(-1, 0) - p, dir, l2, lob, clip, e); tap(s, -p, dir, l2, lob, clip, f); tap(s, vec2(1, 0) - p, dir, l2, lob, clip, g); tap(s, vec2(2, 0) - p, dir, l2, lob, clip, h);
  tap(s, vec2(-1, 1) - p, dir, l2, lob, clip, k); tap(s, vec2(0, 1) - p, dir, l2, lob, clip, j); tap(s, vec2(1, 1) - p, dir, l2, lob, clip, m); tap(s, vec2(2, 1) - p, dir, l2, lob, clip, l); tap(s, vec2(0, 2) - p, dir, l2, lob, clip, n); tap(s, vec2(1, 2) - p, dir, l2, lob, clip, o);
  vec3 lo = min(min(f, g), min(j, m)), hi = max(max(f, g), max(j, m)), r = s.rgb / s.w; vec2 q = 0.8 / uSize;
  vec3 soft = (look(uv + vec2(q.x, 0.0)) + look(uv - vec2(q.x, 0.0)) + look(uv + vec2(0.0, q.y)) + look(uv - vec2(0.0, q.y))) * 0.25; return clamp(r + (r - soft) * uSharp, lo, hi);
}
#elif UPSCALE == 1
vec3 picture(vec2 uv) {
  vec2 p = uv * uSize, c = floor(p - 0.5) + 0.5, f = p - c, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w3 = f * f * (-0.5 + 0.5 * f), w2 = 1.0 - w0 - w1 - w3, m = w1 + w2, t0 = (c - 1.0) / uSize, t1 = (c + w2 / m) / uSize, t3 = (c + 2.0) / uSize;
  vec3 mid = look(t1), a = look(vec2(t1.x, t0.y)), b = look(vec2(t0.x, t1.y)), d = look(vec2(t3.x, t1.y)), e = look(vec2(t1.x, t3.y));
  vec4 s = vec4(mid, 1.0) * m.x * m.y + vec4(a, 1.0) * m.x * w0.y + vec4(b, 1.0) * w0.x * m.y + vec4(d, 1.0) * w3.x * m.y + vec4(e, 1.0) * m.x * w3.y; vec3 r = s.rgb / s.w;
  return clamp(r + (r - (a + b + d + e) * 0.25) * uSharp * 0.5, min(mid, min(min(a, b), min(d, e))), max(mid, max(max(a, b), max(d, e))));
}
#else
vec3 picture(vec2 uv) {
  vec2 t = 1.0 / uSize; vec3 c = look(uv), a = look(uv + vec2(t.x, 0.0)), b = look(uv - vec2(t.x, 0.0)), d = look(uv + vec2(0.0, t.y)), e = look(uv - vec2(0.0, t.y)), lo = min(min(a, b), min(d, e)), hi = max(max(a, b), max(d, e));
  // As much as fits between black and white, after AMD's RCAS (MIT licence).
  vec3 k = max(-min(lo, c) / (4.0 * hi + 1e-4), (1.0 - max(hi, c)) / min(4.0 * lo - 4.0, -1e-4)); float w = max(-0.1875, min(max(k.r, max(k.g, k.b)), 0.0)) * uSharp; return (c + (a + b + d + e) * w) / (1.0 + 4.0 * w);
}
#endif
void main() {
  vec3 c = picture(vUv) + (ign(gl_FragCoord.xy) - 0.5) / 255.0; float asp = uOut.x / uOut.y;
  float bar = uBars * max(0.0, 0.5 - 0.5 * asp / 2.2) * step(1.2, asp); c *= smoothstep(bar - 0.5 / uOut.y, bar + 0.5 / uOut.y, min(vUv.y, 1.0 - vUv.y) + 1e-4);
  oColor = vec4(c, 1.0);
}`;

/** Shares of the mip levels in the glow. The copy of a small card is half as large and starts with what is the second level elsewhere. */
const GLOW = [0.45, 0.113, 0.173, 0.094, 0.1015, 0.0685], SMALL_GLOW = [GLOW[0] + GLOW[1], ...GLOW.slice(2)];
/** The eye follows the light over a second: it need not look at every picture. */
const LOOK = 4;
type Uniforms = Record<string, THREE.IUniform>;
const tex = () => ({ value: null as THREE.Texture | null }), vec = () => ({ value: new THREE.Vector2() }), num = (value = 0) => ({ value });

export class PostChain {
  readonly state: PostState = defaultPostState(); readonly mats: Record<string, THREE.RawShaderMaterial> = {};
  private readonly quad: THREE.Mesh; private readonly cam = new THREE.Camera(); private half: THREE.WebGLRenderTarget[] = []; /** A small copy of the picture with all its mip levels, and the glow made of them. */ private copy: THREE.WebGLRenderTarget | null = null; private glow: THREE.WebGLRenderTarget | null = null; private rest = 0; private since = 0;
  /** The finished picture, as many pixels as were shaded; the second one only exists in replays. */
  private pic: THREE.WebGLRenderTarget | null = null; private pic2: THREE.WebGLRenderTarget | null = null; private readonly expose: THREE.WebGLRenderTarget[]; private readonly shared: Uniforms;
  private readonly prevVP = new THREE.Matrix4(); private readonly vp = new THREE.Matrix4(); private readonly v4 = new THREE.Vector4(); private quality!: Quality; private spec!: PipelineSpec; private w = 0; private h = 0; private outW = 0; private outH = 0; private flip = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly build: Builder) {
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))); this.quad.frustumCulled = false; this.quad.matrixAutoUpdate = false;
    this.expose = [0, 1].map(() => this.rt(1, 1)); this.shared = { tDepth: tex(), uNearFar: vec(), uProj: { value: new THREE.Vector4() }, uCamWorld: { value: new THREE.Matrix4() } };
  }
  private rt(w: number, h: number, mips = false): THREE.WebGLRenderTarget { return new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: mips ? THREE.LinearMipmapNearestFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: mips }); }
  private rt10(w: number, h: number): THREE.WebGLRenderTarget { const t = this.rt(w, h); t.texture.type = 'UNSIGNED_INT_2_10_10_10_REV' as unknown as THREE.TextureDataType; t.texture.internalFormat = 'RGB10_A2'; return t; }
  private mat(name: string, frag: string, uniforms: Uniforms, defines: Record<string, string | number> = {}, vert = VERT): void {
    this.mats[name]?.dispose(); this.mats[name] = new THREE.RawShaderMaterial({ name: 'post:' + name, glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader: frag, uniforms: { ...this.shared, ...uniforms }, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  }

  configure(q: Quality, spec: PipelineSpec): void {
    this.quality = q; this.spec = spec; const glow = spec.direct ? SMALL_GLOW : GLOW; for (const k of Object.keys(this.mats)) { this.mats[k].dispose(); delete this.mats[k]; }
    this.mat('small', SMALL_FRAG, { tA: tex(), tB: tex(), uMode: num(), uStep: vec(), uK: { value: new THREE.Vector4() } }, { LEVELS: glow.length, GLOW: glow.map((x) => x.toFixed(4)).join(', ') });
    this.mat('final', FINAL_FRAG, { tScene: tex(), tFx: tex(), tAo: tex(), tSsr: tex(), tBloom: tex(), tExposure: tex(), uSize: vec(), uHalf: vec(), uExpose: { value: new THREE.Vector4() }, uFlash: num(), uWhite: num(), uFade: num(), uFocus: num(), uGlow: num(), uLocal: num(1), uSharp: num(), uBars: num(), uWave: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) }, uWaveK: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector2(1, 0)) } },
      { ...(spec.msaa ? {} : { FXAA: 1 }), ...(q.ssao ? { AO: 1 } : {}), ...(q.ssr ? { SSR: 1 } : {}), ...(spec.fxScale >= 1 ? { FX_FULL: 1 } : {}), ...(spec.direct ? { DIRECT: 1 } : {}) }, FINAL_VERT);
    if (!spec.direct) for (const [name, up] of [['enlarge', 2], ['exact', 0]] as const) this.mat(name, PRESENT_FRAG, { tPic: tex(), uSize: vec(), uOut: vec(), uSharp: num(), uBars: num() }, { UPSCALE: up });
    if (q.ssao) this.mat('ao', AO_FRAG, { ...LIGHT, uSize: vec(), uRadius: num(2.6) });
    if (q.ssr) this.mat('ssr', SSR_FRAG, { ...LIGHT, tScene: tex(), tFx: tex(), uView: { value: new THREE.Matrix4() }, uWet: num(1) });
    if (q.motionBlur) this.mat('lens', LENS_FRAG, { tPic: tex(), uTexel: vec(), uLens: { value: new THREE.Vector4() }, uPrevVP: { value: this.prevVP } });
    if (this.w) this.resize(this.w, this.h, this.outW, this.outH);
  }

  resize(w: number, h: number, outW: number, outH: number): void {
    this.w = w; this.h = h; this.outW = outW; this.outH = outH; const { spec, quality: q } = this; for (const t of [this.pic, this.pic2, this.copy, this.glow, ...this.half]) t?.dispose();
    this.pic = spec.direct ? null : this.rt10(w, h); this.pic2 = null; this.half = Array.from({ length: q.ssr ? 4 : q.ssao ? 2 : 0 }, () => this.rt(w / 2, h / 2));
    // The small copy hangs off a fixed 540-line base, so that look and cost do not depend on the resolution. In sixteens: its first four levels halve without a remainder.
    const k = Math.min(1, 540 / Math.min(h, w)) * (spec.direct ? 0.25 : 0.5) / 16, cw = Math.max(1, Math.round(w * k)) * 16, ch = Math.max(1, Math.round(h * k)) * 16; this.copy = this.rt(cw, ch, true); this.glow = this.rt(cw, ch);
    this.state.cut = true;
  }

  /** Hand full-screen programs to the driver. */
  ask(...ms: THREE.Material[]): void { for (const m of ms) { this.quad.material = m; this.build.ask(this.quad); } }
  /** The last lens for the size there is now. */
  get last(): 'final' | 'exact' | 'enlarge' { return this.spec.direct ? 'final' : this.w === this.outW && this.h === this.outH ? 'exact' : 'enlarge'; }
  /** One full-screen program, once, into a few pixels of the format it draws into later; the last lens into one pixel of the canvas. */
  *first(m: THREE.Material): Work {
    const { quad, renderer: r, mats: M } = this; quad.material = m; if (!this.build.virgin(quad)) return; while (!this.build.ready(quad)) { yield pause(8); quad.material = m; } yield 'program';
    quad.material = m; this.build.fresh(quad); const was = r.getRenderTarget(); if (m === M[this.last] || m === M.enlarge) { r.setRenderTarget(null); r.setScissorTest(true); r.setScissor(0, 0, 1, 1); r.render(quad, this.cam); r.setScissorTest(false); } else { const t = (this.tiny ??= [this.rt(4, 4), this.rt10(4, 4)])[m === M.final || m === M.lens ? 1 : 0]; r.setRenderTarget(t); r.render(quad, this.cam); } r.setRenderTarget(was);
  }
  private tiny: THREE.WebGLRenderTarget[] | null = null;

  /** Cleared first although everything is painted over: a tiled card would fetch the old picture back from memory otherwise. */
  private pass(name: string, target: THREE.WebGLRenderTarget | null): void { this.quad.material = this.mats[name]; this.build.fresh(this.quad); const r = this.renderer; r.setRenderTarget(target); r.clear(true, false, false); r.render(this.quad, this.cam); }
  private small(mode: number, a: THREE.Texture, b: THREE.Texture | null, x: number, y: number, to: THREE.WebGLRenderTarget, k = 0, l = 0): void { const m = this.mats.small, u = m.uniforms; u.uMode.value = mode; u.tA.value = a; u.tB.value = b; u.uStep.value.set(x, y); u.uK.value.set(k, l, 0, 0); m.uniformsNeedUpdate = true; this.pass('small', to); }

  /** `dt` is unscaled seconds; `target` null = canvas. */
  render(hdr: THREE.WebGLRenderTarget, depth: THREE.Texture, fx: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, dt: number, target: THREE.WebGLRenderTarget | null = null): void {
    const { shared: S, mats: M, state: st } = this, tx = 1 / camera.projectionMatrix.elements[0], ty = 1 / camera.projectionMatrix.elements[5], air = LIGHT.uPlanet.value.x < 0.5;
    S.tDepth.value = depth; S.uNearFar.value.set(camera.near, camera.far); S.uCamWorld.value.copy(camera.matrixWorld); S.uProj.value.set(tx, ty, 0, 0);
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (st.cut) this.prevVP.copy(this.vp);
    const F = M.final.uniforms, [h0, h1, h2, h3] = this.half, hw = h0?.width ?? fx.width, hh = h0?.height ?? fx.height;
    if (M.ao && !air) { this.small(5, depth, null, 0, 0, h0); F.tAo.value = h0.texture; } // in orbit the ship brings its own; one program less before the first picture
    else if (M.ao) {
      M.ao.uniforms.uSize.value.set(hw, hh); this.pass('ao', h0); this.small(0, h0.texture, h0.texture, 1 / hw, 0, h1); this.small(0, h1.texture, h1.texture, 0, 1 / hh, h0); F.tAo.value = h0.texture;
    }
    if (M.ssr) {
      const wet = st.wet * (air ? 1 : 0); F.tSsr.value = BLACK;
      if (wet > 0) { const u = M.ssr.uniforms; u.tScene.value = hdr.texture; u.tFx.value = fx.texture; u.uView.value.copy(camera.matrixWorldInverse); u.uWet.value = wet; this.pass('ssr', h2); this.small(0, h2.texture, h0.texture, 1.3 / hw, 0, h3); this.small(0, h3.texture, h0.texture, 0, 2.2 / hh, h2); F.tSsr.value = h2.texture; }
    }
    const C = this.copy!, G = this.glow!; this.small(1, hdr.texture, fx.texture, 0.36 / C.width, 0.36 / C.height, C, 3.2); this.small(2, C.texture, null, 0, 0, G);
    // In space, and until the air of the whole Earth has cleared from the town, the eye rests: it would take the black sky for a dark street, and the town would come out white.
    this.since += dt; if (st.cut || --this.rest <= 0) { const a = this.expose[this.flip], b = this.expose[1 - this.flip], still = st.space > 0 || LIGHT.uVeil.value.w > 0 ? 1 : 0; this.small(4, C.texture, a.texture, 0, 0, b, st.cut ? 1 : 1 - Math.exp(-this.since / 1.2), still); this.flip = 1 - this.flip; F.tExposure.value = b.texture; this.rest = LOOK; this.since = 0; }
    F.tScene.value = hdr.texture; F.tFx.value = fx.texture; F.tBloom.value = G.texture; F.uSize.value.set(this.w, this.h); F.uHalf.value.set(hw, hh); F.uGlow.value = 0.16; F.uLocal.value = 1 - st.space; F.uExpose.value.set(0.92 * st.exposure * light.now.exposure, 1 - st.space, 0, 0);
    F.uFlash.value = st.flash; F.uWhite.value = st.whiteout; F.uFade.value = st.fade; F.uFocus.value = st.focus;
    for (let i = 0; i < MAX_WAVES; i++) {
      const w = st.waves[i], o = F.uWave.value[i] as THREE.Vector4; if (!w || w.strength <= 0) { o.w = 0; continue; }
      this.v4.set(w.x, w.y, w.z, 1).applyMatrix4(this.vp); if (this.v4.w < 1) { o.w = 0; continue; }
      const k = 0.5 / (ty * this.v4.w); o.set(this.v4.x / this.v4.w * 0.5 + 0.5, this.v4.y / this.v4.w * 0.5 + 0.5, w.radius * k, Math.min(0.09, w.strength * w.width * k * 0.6)); (F.uWaveK.value[i] as THREE.Vector2).x = Math.max(0.01, w.width * k);
    }
    if (!this.pic) { F.uSharp.value = 0.9; F.uBars.value = st.bars; this.pass('final', target); this.renderer.setRenderTarget(null); this.prevVP.copy(this.vp); st.cut = false; return; }
    this.pass('final', this.pic); let pic = this.pic;
    const blur = st.aperture * 0.0125 * Math.min(this.h, this.w * 0.75), smear = dt > 0 && !st.cut ? st.shutter * Math.min(1, 1 / 48 / dt) : 0;
    if (M.lens && (blur > 0.6 || smear > 0)) { const u = M.lens.uniforms; this.pic2 ??= this.rt10(this.w, this.h); u.tPic.value = pic.texture; u.uTexel.value.set(1 / this.w, 1 / this.h); u.uLens.value.set(st.focusAt, blur, smear, st.sharpWithin); this.pass('lens', this.pic2); pic = this.pic2; }
    const name = this.last, u = M[name].uniforms; u.tPic.value = pic.texture; u.uSize.value.set(this.w, this.h); u.uOut.value.set(this.outW, this.outH); u.uBars.value = st.bars; u.uSharp.value = name === 'exact' ? 0.35 : 0.55; this.pass(name, target); this.renderer.setRenderTarget(null);
    this.prevVP.copy(this.vp); st.cut = false;
  }

  reset(): void { const w = this.state.waves; w.length = 0; Object.assign(this.state, defaultPostState(), { waves: w }); }
}
const BLACK = (() => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; })();
