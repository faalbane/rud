/**
 * Post chain: AO + wet-street reflections (half res) -> combine with the FX buffer -> dual-filter bloom, streak, light shafts,
 * 1x1 exposure adaptation -> one uber pass to the canvas (motion blur, speed streaks, distortion, CA, tone map, grade, vignette, grain, bars).
 */
import * as THREE from 'three';
import type { Quality } from '../types.ts';
import { CITY } from '../config.ts';
import { SUN_COLOR, SUN_DIR } from './env.ts';
import type { PipelineSpec } from './quality.ts';

/** Refracting shock front or heat column. Centre in world space, sizes in metres, strength ~0..1. */
export interface Distortion { x: number; y: number; z: number; radius: number; width: number; strength: number }
export const MAX_WAVES = 4;

/** Everything the game/director can drive. All in presentation units, reset() on a new run. */
export interface PostState {
  /** Additive light veil from nearby detonations, 0..1.5 */
  flash: number;
  /** Chromatic aberration amount 0..1 (tie to trauma). */
  aberration: number;
  /** Re-entry whiteout 0..1. */
  whiteout: number;
  /** Letterbox 0..1 (1 = 2.39:1-ish bars). */
  bars: number;
  /** 0..1 fade to black. */
  fade: number;
  /** Manual exposure multiplier on top of adaptation. */
  exposure: number;
  /** 0 = city dusk grade, 1 = neutral cold space grade. */
  space: number;
  /** Extra vignette for slow-mo focus 0..1. */
  focus: number;
  /** World distance below which camera motion blur is suppressed (keeps the hero object sharp). */
  sharpWithin: number;
  /** Radial streaking towards the edges, 0..1: speed. */
  rush: number;
  /** Lens: distance in focus (m) and how shallow it is, 0 = everything sharp, 1 = close-up. */
  focusAt: number; aperture: number;
  /** How wet the ground is: 1 = city streets, 0 = nothing down there reflects (the Moon). Water always does while this is above 0. */
  wet: number;
  /** Mist lying between the buildings, 0 = clear. */
  mist: number;
  /** Skip history this frame (camera cut). */
  cut: boolean;
  waves: Distortion[];
}
export const defaultPostState = (): PostState => ({ flash: 0, aberration: 0, whiteout: 0, bars: 0, fade: 0, exposure: 1, space: 0, focus: 0, sharpWithin: 60, rush: 0, focusAt: 100, aperture: 0, wet: 1, mist: 0, cut: true, waves: [] });

const VERT = /* glsl */ `in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const HEAD = /* glsl */ `precision highp float; precision highp int; precision highp sampler2D; in vec2 vUv; out vec4 oColor;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
/** NaN and Inf to black: one bad pixel would otherwise poison every blur behind it. */
vec3 sane(vec3 c) { return c.r + c.g + c.b < 1e4 ? clamp(c, 0.0, 200.0) : vec3(0.0); }
`;
const DEPTH = /* glsl */ `uniform sampler2D tDepth; uniform vec2 uNearFar; uniform vec4 uProj; uniform mat4 uCamWorld;
float linZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
float sceneZ(vec2 uv) { return linZ(textureLod(tDepth, uv, 0.0).r); }
/** View-space position; uProj = (tan(fovx/2), tan(fovy/2), 0, 0). */
vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uProj.xy * z, -z); }
`;
/** Nearest-depth upsample: bilinear where the 2x2 low-res footprint is one surface, nearest-in-depth across silhouettes. */
const UPSAMPLE = /* glsl */ `
vec4 upWeights(vec2 uv, vec2 size, float z, out vec2 base) {
  vec2 p = uv * size - 0.5, f = fract(p); base = (floor(p) + 0.5) / size; vec2 t = 1.0 / size;
  vec4 zs = vec4(sceneZ(base), sceneZ(base + vec2(t.x, 0.0)), sceneZ(base + vec2(0.0, t.y)), sceneZ(base + t));
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  w *= 1.0 / (0.02 + abs(zs - z) / (z * 0.04 + 0.25)); return w / dot(w, vec4(1.0));
}
vec4 upSample(sampler2D t, vec2 b, vec2 size, vec4 w) { vec2 p = 1.0 / size;
  return textureLod(t, b, 0.0) * w.x + textureLod(t, b + vec2(p.x, 0.0), 0.0) * w.y + textureLod(t, b + vec2(0.0, p.y), 0.0) * w.z + textureLod(t, b + p, 0.0) * w.w; }
`;

const AO_FRAG = HEAD + DEPTH + /* glsl */ `uniform vec2 uSize; uniform float uRadius;
vec3 posAt(vec2 uv) { return viewPos(uv, sceneZ(uv)); }
vec3 normalAt(vec2 uv, vec3 p) { vec2 e = 1.0 / uSize;
  vec3 l = p - posAt(uv - vec2(e.x, 0.0)), r = posAt(uv + vec2(e.x, 0.0)) - p, d = p - posAt(uv - vec2(0.0, e.y)), u = posAt(uv + vec2(0.0, e.y)) - p;
  return normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u)); }
void main() {
  float z = sceneZ(vUv);
  if (z > 900.0) { oColor = vec4(1.0); return; }
  vec3 p = viewPos(vUv, z), n = normalAt(vUv, p), v = normalize(-p);
  float rad = uRadius * (1.0 + z * 0.012), px = min(rad / (z * uProj.y) * 0.5 * uSize.y, 96.0), noise = ign(gl_FragCoord.xy), vis = 0.0;
  const int SLICES = 3, STEPS = 5;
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
  vis = clamp(vis / float(SLICES), 0.0, 1.0);
  oColor = vec4(mix(pow(vis, 1.5), 1.0, smoothstep(500.0, 900.0, z)));
}`;

/** Separable depth-aware blur shared by AO (r) and reflections (rgba). */
const BLUR_FRAG = HEAD + DEPTH + /* glsl */ `uniform sampler2D tIn; uniform vec2 uDir;
void main() { float z = sceneZ(vUv), sum = 1.0; vec4 c = textureLod(tIn, vUv, 0.0);
  for (int i = -3; i <= 3; i++) { if (i == 0) continue; vec2 uv = vUv + uDir * float(i); float w = exp(-float(i * i) * 0.16) * max(0.0, 1.0 - abs(sceneZ(uv) - z) / (z * 0.02 + 0.15)); c += textureLod(tIn, uv, 0.0) * w; sum += w; }
  oColor = c / sum; }`;

/** Wet asphalt: march the mirrored ray for near-horizontal low surfaces; explosions in the FX buffer reflect too. */
const SSR_FRAG = HEAD + DEPTH + /* glsl */ `uniform sampler2D tScene; uniform sampler2D tFx; uniform mat4 uView; uniform vec2 uSize; uniform float uTime; uniform float uWet;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  oColor = vec4(0.0);
  float z = sceneZ(vUv); if (z > 700.0) return;
  vec3 p = viewPos(vUv, z), w = (uCamWorld * vec4(p, 1.0)).xyz;
  if (w.y > 0.45 || w.y < -4.0) return;
  vec3 ddx = dFdx(w), ddy = dFdy(w), nn = normalize(cross(ddx, ddy)); if (abs(nn.y) < 0.93) return;
  bool water = w.y < -1.5;
  // Rain falls on the town, not on the dry lake, the hills or the lawns: tarmac shines, everything between the kerbs only where a puddle stands.
  vec2 town = 1.0 - smoothstep(vec2(HALF_X, HALF_Z), vec2(HALF_X, HALF_Z) + 60.0, abs(w.xz - vec2(0.0, 36.0)));
  vec2 lane = abs(mod(w.xz - vec2(GRID_X, GRID_Z) + PITCH * 0.5, PITCH) - PITCH * 0.5); float road = 1.0 - smoothstep(ROAD - 0.5, ROAD + 0.5, min(lane.x, lane.y)), sky = town.x * town.y * mix(0.22, 1.0, road);
  if (!water && sky < 0.01) return;
  float puddle = smoothstep(0.38, 0.72, vn(w.xz * 0.11) * 0.65 + vn(w.xz * 0.43) * 0.35), wet = water ? 1.0 : mix(0.3 * road, 1.0, puddle) * sky, rough = water ? 0.03 : mix(0.085, 0.006, puddle);
  vec2 j = vec2(ign(gl_FragCoord.xy), ign(gl_FragCoord.yx + 17.0)) - 0.5;
  if (water) j += vec2(vn(w.xz * 0.35 + uTime * 0.6), vn(w.zx * 0.35 - uTime * 0.5)) - 0.5;
  vec3 n = normalize(vec3(j.x * rough, 1.0, j.y * rough)), v = normalize(w - uCamWorld[3].xyz), r = reflect(v, n); r.y = abs(r.y);
  float cosV = max(dot(-v, n), 0.0), F = 0.025 + 0.975 * pow(1.0 - cosV, 5.0);
  vec3 rv = mat3(uView) * r, o = p + rv * (0.15 + z * 0.004); float t = 0.0, st = 0.35 + z * 0.012; vec2 uv = vUv; bool hit = false; float pt = 0.0;
  t = st * ign(gl_FragCoord.xy + 5.0);
  for (int i = 0; i < 26; i++) {
    vec3 q = o + rv * t; if (q.z > -0.5) break;
    uv = q.xy / (-q.z * uProj.xy) * 0.5 + 0.5; if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;
    float dz = -q.z - sceneZ(uv);
    if (dz > 0.0 && dz < st * 2.5 + 1.0) { hit = true; break; }
    pt = t; st *= 1.19; t += st;
  }
  if (hit) { float a = pt, b = t; for (int i = 0; i < 4; i++) { float m = (a + b) * 0.5; vec3 q = o + rv * m; vec2 u = q.xy / (-q.z * uProj.xy) * 0.5 + 0.5; if (-q.z > sceneZ(u)) { b = m; uv = u; } else a = m; } }
  vec2 e = smoothstep(vec2(0.0), vec2(0.09), uv) * smoothstep(vec2(0.0), vec2(0.09), 1.0 - uv); float edge = e.x * e.y;
  vec4 fx = textureLod(tFx, clamp(uv, 0.0, 1.0), 0.0); vec3 c = fx.rgb; if (hit) c += sane(textureLod(tScene, uv, 0.0).rgb) * (1.0 - fx.a);
  c /= 1.0 + luma(c) * 0.16; // a flash in a puddle is a glint, not a second sun
  float k = wet * F * edge * (1.0 - smoothstep(450.0, 700.0, z));
  oColor = vec4(c * k * uWet, (hit ? k : k * fx.a) * uWet);
}`;

const COMBINE_FRAG = HEAD + DEPTH + UPSAMPLE + /* glsl */ `uniform sampler2D tScene; uniform sampler2D tFx; uniform sampler2D tAo; uniform sampler2D tSsr; uniform vec2 uSize; uniform vec2 uFxSz; uniform vec2 uHalf; uniform float uMist; uniform vec3 uSunD;
/** Evening mist in the streets: thickest at the kerb, gone above the roofs, glowing towards the sun and blue away from it. Pulls the rows of buildings apart. */
vec3 mist(vec3 c, float z) {
  vec3 cam = uCamWorld[3].xyz, d = mat3(uCamWorld) * viewPos(vUv, 1.0); float l = length(d), dist = min(z * l, 1500.0); d /= l; const float H = 24.0;
  float a = d.y / H, od = 0.00125 * uMist * exp(-max(cam.y, 0.0) / H) * (abs(a * dist) < 1e-3 ? dist : (1.0 - exp(-a * dist)) / a), f = (1.0 - exp(-max(od, 0.0))) * 0.8;
  float s = dot(normalize(d.xz + 1e-5), normalize(uSunD.xz)) * 0.5 + 0.5; s *= s; return mix(c, mix(vec3(0.050, 0.062, 0.115), vec3(0.62, 0.25, 0.095), s * s * s), f);
}
#ifdef FXAA
vec3 scene(vec2 uv) { // Lottes' console FXAA on reinhard luma, in one go with the composite
  vec2 e = 1.0 / uSize; vec3 m = textureLod(tScene, uv, 0.0).rgb;
  vec3 a = textureLod(tScene, uv + vec2(-0.5, -0.5) * e, 0.0).rgb, b = textureLod(tScene, uv + vec2(0.5, -0.5) * e, 0.0).rgb, c = textureLod(tScene, uv + vec2(-0.5, 0.5) * e, 0.0).rgb, d = textureLod(tScene, uv + vec2(0.5, 0.5) * e, 0.0).rgb;
  #define L(x) (luma(x) / (1.0 + luma(x)))
  float la = L(a), lb = L(b), lc = L(c), ld = L(d), lm = L(m), mn = min(lm, min(min(la, lb), min(lc, ld))), mx = max(lm, max(max(la, lb), max(lc, ld)));
  if (mx - mn < max(0.03, mx * 0.09)) return m;
  vec2 dir = vec2(-((la + lb) - (lc + ld)), (la + lc) - (lb + ld)); float k = 1.0 / (min(abs(dir.x), abs(dir.y)) + max((la + lb + lc + ld) * 0.03, 0.008));
  dir = clamp(dir * k, -6.0, 6.0) * e;
  vec3 s1 = 0.5 * (textureLod(tScene, uv - dir / 6.0, 0.0).rgb + textureLod(tScene, uv + dir / 6.0, 0.0).rgb), s2 = s1 * 0.5 + 0.25 * (textureLod(tScene, uv - dir * 0.5, 0.0).rgb + textureLod(tScene, uv + dir * 0.5, 0.0).rgb);
  float l2 = L(s2); return l2 < mn || l2 > mx ? s1 : s2; }
#else
vec3 scene(vec2 uv) { return textureLod(tScene, uv, 0.0).rgb; }
#endif
void main() {
  vec3 c = sane(scene(vUv)); float z = sceneZ(vUv); vec2 b; vec4 w;
#if defined(AO) || defined(SSR)
  w = upWeights(vUv, uHalf, z, b);
#endif
#ifdef AO
  float ao = upSample(tAo, b, uHalf, w).r; float l = luma(c); c *= mix(vec3(ao) + (1.0 - ao) * ao * c / (l + 0.2) * 0.5, vec3(1.0), smoothstep(0.7, 3.0, l)); // spare emitters and sunlit walls
#endif
#ifdef SSR
  vec4 r = upSample(tSsr, b, uHalf, w); c = c * (1.0 - r.a) + r.rgb;
#endif
#ifdef FX_FULL
  vec4 fx = textureLod(tFx, vUv, 0.0);
#else
  w = upWeights(vUv, uFxSz, z, b); vec4 fx = upSample(tFx, b, uFxSz, w);
#endif
  if (uMist > 0.0 && z < 9000.0) c = mist(c, z);
  c = c * (1.0 - clamp(fx.a, 0.0, 1.0)) + fx.rgb;
  oColor = vec4(sane(c), 1.0);
}`;

/** Shallow focus for the close-ups and long lenses of a replay: golden-angle gather, near things may bleed over far ones but not the other way round. */
const LENS_FRAG = HEAD + DEPTH + /* glsl */ `uniform sampler2D tIn; uniform vec2 uTexel; uniform float uFocusAt; uniform float uCoc;
float coc(float z) { return min(abs(z - uFocusAt) / max(z, uFocusAt * 0.35), 1.0) * uCoc; }
void main() {
  float z = sceneZ(vUv), own = coc(z); vec3 c = textureLod(tIn, vUv, 0.0).rgb; float tot = 1.0, a = ign(gl_FragCoord.xy) * 6.2832;
  for (int i = 1; i <= 34; i++) {
    float r = sqrt(float(i) / 34.0) * uCoc; a += 2.39996; vec2 q = vUv + vec2(cos(a), sin(a)) * r * uTexel; float sz = sceneZ(q), sc = coc(sz); if (sz > z) sc = min(sc, own * 2.0);
    vec3 s = min(textureLod(tIn, q, 0.0).rgb, vec3(24.0)); c += mix(c / tot, s, smoothstep(r - 0.7, r + 0.7, sc)); tot += 1.0;
  }
  oColor = vec4(c / tot, 1.0);
}`;

const DOWN_FRAG = HEAD + /* glsl */ `uniform sampler2D tIn; uniform vec2 uTexel; uniform float uKaris;
vec4 kw(vec3 c) { float w = mix(1.0, 1.0 / (1.0 + luma(c)), uKaris); return vec4(c * w, w); }
void main() { vec2 t = uTexel;
  #define S(x, y) textureLod(tIn, vUv + vec2(x, y) * t, 0.0).rgb
  vec3 a = S(-2, 2), b = S(0, 2), c = S(2, 2), d = S(-2, 0), e = S(0, 0), f = S(2, 0), g = S(-2, -2), h = S(0, -2), i = S(2, -2), j = S(-1, 1), k = S(1, 1), l = S(-1, -1), m = S(1, -1);
  vec4 r = kw((j + k + l + m) * 0.25) * 0.5 + kw((a + b + d + e) * 0.25) * 0.125 + kw((b + c + e + f) * 0.25) * 0.125 + kw((d + e + g + h) * 0.25) * 0.125 + kw((e + f + h + i) * 0.25) * 0.125;
  oColor = vec4(r.rgb / r.a, 1.0); }`;
const UP_FRAG = HEAD + /* glsl */ `uniform sampler2D tIn; uniform sampler2D tBase; uniform vec2 uTexel; uniform float uMix;
void main() { vec2 t = uTexel;
  vec3 c = textureLod(tIn, vUv, 0.0).rgb * 4.0; 
  c += (textureLod(tIn, vUv + vec2(t.x, 0), 0.0).rgb + textureLod(tIn, vUv - vec2(t.x, 0), 0.0).rgb + textureLod(tIn, vUv + vec2(0, t.y), 0.0).rgb + textureLod(tIn, vUv - vec2(0, t.y), 0.0).rgb) * 2.0;
  c += textureLod(tIn, vUv + t, 0.0).rgb + textureLod(tIn, vUv - t, 0.0).rgb + textureLod(tIn, vUv + vec2(t.x, -t.y), 0.0).rgb + textureLod(tIn, vUv + vec2(-t.x, t.y), 0.0).rgb;
  oColor = vec4(mix(textureLod(tBase, vUv, 0.0).rgb, c / 16.0, uMix), 1.0); }`;
/** Anamorphic streak: only small, extreme highlights (a lamp, a flash far off), blurred horizontally in two hops that fade to nothing at their ends. A big bright area has bright neighbours above and below and gets none: otherwise it would smear into a band. */
const STREAK_FRAG = HEAD + /* glsl */ `uniform sampler2D tIn; uniform vec2 uStep; uniform float uCut; uniform float uUp;
vec3 pick(vec2 uv) { vec3 c = textureLod(tIn, uv, 0.0).rgb; if (uCut <= 0.0) return c; float l = luma(c); if (l <= uCut) return vec3(0.0); // too dark to streak: its neighbours need not be read
  vec3 n = max(max(textureLod(tIn, uv + vec2(0.0, uUp), 0.0).rgb, textureLod(tIn, uv - vec2(0.0, uUp), 0.0).rgb), max(textureLod(tIn, uv + vec2(0.0, uUp * 2.6), 0.0).rgb, textureLod(tIn, uv - vec2(0.0, uUp * 2.6), 0.0).rgb));
  float k = smoothstep(uCut, uCut * 3.0, l) * clamp(1.0 - 1.5 * luma(n) / (l + 1e-3), 0.0, 1.0); return c * k / (1.0 + l * 0.05); }
void main() { vec3 s = vec3(0.0); float ws = 0.0; for (int i = -8; i <= 8; i++) { float x = float(i) / 9.0, w = (1.0 - x * x) * (1.0 - x * x) * exp(-abs(x) * 2.0); s += pick(vUv + uStep * float(i)) * w; ws += w; } oColor = vec4(s / ws, 1.0); }`;
/** Light shafts: sky radiance near the sun, blocked by geometry and smoke, smeared away from the sun. What comes out is only the light that has been cut into beams: where the view to the sun is open all along, the sky already glows by itself. */
const RAYS_FRAG = HEAD + /* glsl */ `uniform sampler2D tDepth; uniform sampler2D tFx; uniform vec2 uSun; uniform float uAspect;
void main() { vec2 d = (uSun - vUv) / 24.0 * 0.94; vec2 uv = vUv + d * ign(gl_FragCoord.xy); float s = 0.0, o = 0.0, w = 1.0, ws = 0.0;
  for (int i = 0; i < 24; i++) { vec2 q = (uv - uSun) * vec2(uAspect, 1.0), e = min(uv, 1.0 - uv); float g = exp(-dot(q, q) * 14.0) * smoothstep(-0.02, 0.05, min(e.x, e.y)), sky = step(0.99999, textureLod(tDepth, uv, 0.0).r) * (1.0 - clamp(textureLod(tFx, uv, 0.0).a, 0.0, 1.0)); s += sky * g * w; o += g * w; ws += w; w *= 0.96; uv += d; }
  float open = s / max(o, 1e-3); oColor = vec4(vec3(s / ws * (1.0 - 0.75 * smoothstep(0.55, 1.0, open))), 1.0); }`;

/** 1x1: log-average of a small bloom mip, centre-weighted, eased towards over time. */
const EXPOSE_FRAG = HEAD + /* glsl */ `uniform sampler2D tIn; uniform sampler2D tPrev; uniform float uRateUp; uniform float uRateDown;
void main() { float s = 0.0, ws = 0.0; for (int y = 0; y < 8; y++) for (int x = 0; x < 12; x++) { vec2 uv = (vec2(x, y) + 0.5) / vec2(12.0, 8.0), q = uv - vec2(0.5, 0.45); float w = exp(-dot(q, q) * 3.0); s += log2(max(luma(textureLod(tIn, uv, 0.0).rgb), 0.002)) * w; ws += w; }
  float target = s / ws, prev = textureLod(tPrev, vec2(0.5), 0.0).r; oColor = vec4(mix(prev, target, target > prev ? uRateUp : uRateDown), 0.0, 0.0, 1.0); }`;

const FINAL_VERT = /* glsl */ `in vec3 position; out vec2 vUv; flat out float vEv; uniform highp sampler2D tExposure; uniform float uSpace;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0);
  float avg = textureLod(tExposure, vec2(0.5), 0.0).r; vEv = clamp((-2.55 - avg) * 0.42, -1.5, 0.85) * (1.0 - uSpace * 0.7); }`;
const FINAL_FRAG = HEAD.replace('in vec2 vUv;', 'in vec2 vUv; flat in float vEv;') + DEPTH + /* glsl */ `
uniform sampler2D tLit; uniform sampler2D tBloom; uniform sampler2D tStreak; uniform sampler2D tRays;
uniform vec2 uSize; uniform mat4 uPrevVP; uniform float uBlur; uniform float uSharpWithin;
uniform float uFlash; uniform float uCA; uniform float uWhite; uniform float uFade; uniform float uExposure; uniform float uSpace; uniform float uFocus; uniform float uTime; uniform vec3 uRays; uniform float uRush;
uniform vec4 uWave[${MAX_WAVES}]; uniform vec2 uWaveK[${MAX_WAVES}];
/** Lottes' filmic curve on the peak channel with per-channel crosstalk: fire walks deep orange -> amber -> yellow -> white. */
vec3 toneMap(vec3 c) {
  const float a = 1.36, ad = a * 0.977, B = TM_B, C = TM_C, CS = 6.0;
  float pk = max(max(c.r, max(c.g, c.b)), 1e-5); vec3 r = max(c / pk, 1e-4); pk = min(pk, 48.0);
  float t = clamp(pow(pk, a) / (pow(pk, ad) * B + C), 0.0, 1.0);
  r = pow(r, vec3(a / CS)); r = mix(r, vec3(1.0), pow(vec3(t), vec3(4.6, 3.2, 6.4))); return t * pow(r, vec3(CS));
}
vec3 fetch(vec2 uv) { return textureLod(tLit, uv, 0.0).rgb; }
void main() {
  vec2 uv = vUv; float asp = uSize.x / uSize.y;
  for (int i = 0; i < ${MAX_WAVES}; i++) { vec4 w = uWave[i]; if (w.w <= 0.0) continue; vec2 d = (uv - w.xy) * vec2(asp, 1.0); float l = length(d) + 1e-5, x = (l - w.z) / uWaveK[i].x; if (abs(x) < 1.0) { float k = 1.0 - x * x; uv -= d / l / vec2(asp, 1.0) * k * k * w.w; } }
  vec2 rc = (uv - 0.5) * vec2(asp, 1.0); float r2 = dot(rc, rc); vec2 ca = (uv - 0.5) * uCA * (0.25 + r2);
  vec3 c = vec3(0.0); vec2 vel = vec2(0.0); float n = ign(gl_FragCoord.xy + fract(uTime) * 61.0);
#ifdef MOTION_BLUR
  float z = sceneZ(uv); vec4 wp = uCamWorld * vec4(viewPos(uv, z), 1.0), pc = uPrevVP * wp;
  if (pc.w > 0.0) { vel = (uv - (pc.xy / pc.w * 0.5 + 0.5)) * uBlur * smoothstep(uSharpWithin * 0.75, uSharpWithin * 1.5, z); float vl = length(vel * vec2(asp, 1.0)); vel *= min(1.0, 0.03 / max(vl, 1e-6)); }
#endif
  if (uRush > 0.0) { // speed: only the rim of the picture is torn outwards. The town ahead, which is what the player is aiming at, stays as sharp as it can be
    float far = 1.0;
#ifdef MOTION_BLUR
    far = smoothstep(uSharpWithin * 0.6, uSharpWithin * 1.2, z);
#endif
    vel += (uv - 0.5) * smoothstep(0.24, 1.0, r2) * uRush * 0.045 * far;
  }
  const int taps = TAPS;
  if (dot(vel, vel) * uSize.x * uSize.x > 0.6 || dot(ca, ca) * uSize.x * uSize.x > 0.2) { // per pixel: whatever does not move costs one read
    vec3 ws = vec3(0.0); float split = length(ca) / (length(ca) + 0.8 * length(vel) + 1e-6); // colour only the lens's own share of the smear: streaks are light, not rainbows
    for (int i = 0; i < taps; i++) {
      float t = (float(i) + n) / float(taps) - 0.5; vec3 k = mix(vec3(1.0), max(vec3(0.0), 1.0 - abs(vec3(t + 0.33, t, t - 0.33)) * 2.6) * 1.7 + 0.02, split);
      vec2 q = uv + vel * t + ca * t;
#ifdef MOTION_BLUR
      float qz = sceneZ(q); k *= 0.02 + smoothstep(uSharpWithin * 0.6, uSharpWithin, max(qz, z < uSharpWithin ? 1e9 : 0.0)); // hero pixels never smear into the streaks
#endif
      c += fetch(q) * k; ws += k;
    }
    c /= ws;
  } else c = fetch(uv);
  vec3 bl = textureLod(tBloom, uv, 0.0).rgb;
  c = mix(c, bl, 0.075 + 0.11 * min(uFlash, 1.0)) + textureLod(tStreak, uv, 0.0).rgb * vec3(0.55, 0.72, 1.0) * 0.16;
#ifdef GOD_RAYS
  { float far = sceneZ(uv); c += textureLod(tRays, uv, 0.0).r * uRays * (1.0 - exp(-far / 420.0)) * (far > 12000.0 ? 0.45 : 1.0); } // haze needs depth: no veil on what stands right here, none on top of the sky's own glow
#endif
  c *= 1.0 + vec3(0.9, 0.62, 0.42) * uFlash; c += vec3(1.0, 0.56, 0.26) * uFlash * uFlash * 0.13 + vec3(1.0, 0.86, 0.72) * uWhite * uWhite * 14.0;
  c *= exp2(vEv) * uExposure * (1.0 - smoothstep(0.12, 1.25, r2) * (0.55 + 0.35 * uFocus));
  c = toneMap(c);
  // Grade in display-ish space: teal shadows, amber lights, gentle S.
  c = sqrt(c); float l = luma(c);
  vec3 shade = mix(vec3(0.955, 1.0, 1.06), vec3(0.97, 0.99, 1.05), uSpace), light = mix(vec3(1.035, 1.0, 0.95), vec3(1.0), uSpace);
  c *= mix(shade, light, smoothstep(0.12, 0.7, l)); c = mix(vec3(l), c, 1.1 - 0.35 * uFocus * (1.0 - smoothstep(0.35, 0.8, l)));
  c = clamp(c, 0.0, 1.0); c = mix(c, c * c * (3.0 - 2.0 * c), 0.28); c = c * c;
  c = mix(c, vec3(1.0, 0.985, 0.96), smoothstep(0.72, 1.0, uWhite)); c *= 1.0 - uFade;
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  oColor = vec4(c, 1.0);
}`;

/**
 * From the finished picture to the canvas, which has the display's own pixels: more than were shaded. Edges are followed rather than smeared
 * (UPSCALE 2: a kernel turned along the edge, after AMD's FidelityFX Super Resolution 1.0, MIT licence; UPSCALE 1: five-tap Catmull-Rom for small cards),
 * then a little sharpening that never overshoots. Grain comes last: it belongs to the display, not to the scene.
 */
const PRESENT_FRAG = HEAD + /* glsl */ `uniform sampler2D tPic; uniform vec2 uSize; uniform vec2 uOut; uniform float uSharp; uniform float uGrain; uniform float uTime; uniform float uBars;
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
  vec3 c = picture(vUv); float l = luma(c), asp = uOut.x / uOut.y;
  uvec2 gp = uvec2(gl_FragCoord.xy); uint gh = gp.x * 1597334677u ^ gp.y * 3812015801u ^ uint(uTime * 240.0) * 2798796415u; gh = (gh ^ (gh >> 15)) * 2246822519u; gh ^= gh >> 13; // triangular film grain, also dithers 8-bit
  float g = float(gh & 65535u) / 65535.0 - float(gh >> 16) / 65535.0; c += g * (uGrain * (1.0 - 0.6 * l) + 0.5 / 255.0);
  float bar = uBars * max(0.0, 0.5 - 0.5 * asp / 2.2) * step(1.2, asp); c *= smoothstep(bar - 0.5 / uOut.y, bar + 0.5 / uOut.y, min(vUv.y, 1.0 - vUv.y) + 1e-4);
  oColor = vec4(c, 1.0);
}`;

/** Lottes curve constants for contrast 1.36, shoulder .977, white 48, 0.18 -> 0.18. */
const TM = (() => {
  const a = 1.36, ad = a * 0.977, m = 48, i = 0.18, o = 0.18, den = (m ** ad - i ** ad) * o;
  return { TM_B: ((-(i ** a) + m ** a * o) / den).toFixed(7), TM_C: ((m ** ad * i ** a - m ** a * i ** ad * o) / den).toFixed(7) };
})();

const MIPS = 6;
type Uniforms = Record<string, THREE.IUniform>;

export class PostChain {
  readonly state: PostState = defaultPostState();
  private quad: THREE.Mesh; private cam = new THREE.Camera();
  private half: THREE.WebGLRenderTarget[] = []; private lit!: THREE.WebGLRenderTarget; private soft: THREE.WebGLRenderTarget | null = null; /** The finished picture, as many pixels as were shaded. */ private pic!: THREE.WebGLRenderTarget; /** The lens pass has been compiled. */ private primed = false; private down: THREE.WebGLRenderTarget[] = []; private up: THREE.WebGLRenderTarget[] = [];
  private streak: THREE.WebGLRenderTarget[] = []; private rays!: THREE.WebGLRenderTarget; private expose: THREE.WebGLRenderTarget[];
  private shared: Uniforms; private mats: Record<string, THREE.RawShaderMaterial> = {};
  private prevVP = new THREE.Matrix4(); private vp = new THREE.Matrix4(); private v3 = new THREE.Vector3(); private v4 = new THREE.Vector4();
  private quality!: Quality; private spec!: PipelineSpec; private w = 0; private h = 0; private outW = 0; private outH = 0; private time = 0; private flip = 0; private hdrType: THREE.TextureDataType;

  constructor(private renderer: THREE.WebGLRenderer) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g); this.quad.frustumCulled = false; this.quad.matrixAutoUpdate = false;
    this.hdrType = THREE.HalfFloatType;
    this.expose = [0, 1].map(() => this.rt(1, 1, THREE.NearestFilter));
    this.shared = { tDepth: { value: null }, uNearFar: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector4() }, uCamWorld: { value: new THREE.Matrix4() } };
  }

  private rt(w: number, h: number, filter: THREE.MagnificationTextureFilter = THREE.LinearFilter, compact = false): THREE.WebGLRenderTarget {
    // R11G11B10F halves the bandwidth of the blurred intermediates; needs EXT_color_buffer_float, else half-float RGBA.
    const small = compact && this.renderer.extensions.has('EXT_color_buffer_float');
    return new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), {
      type: small ? THREE.UnsignedInt101111Type : this.hdrType, format: small ? THREE.RGBFormat : THREE.RGBAFormat, minFilter: filter, magFilter: filter, depthBuffer: false, generateMipmaps: false,
    });
  }

  private mat(name: string, frag: string, uniforms: Uniforms, defines: Record<string, string | number> = {}, vert = VERT): THREE.RawShaderMaterial {
    this.mats[name]?.dispose();
    return (this.mats[name] = new THREE.RawShaderMaterial({ name: 'post:' + name, glslVersion: THREE.GLSL3, vertexShader: vert.replace('in vec3', 'precision highp float; in vec3'), fragmentShader: frag, uniforms: { ...this.shared, ...uniforms }, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false }));
  }

  configure(q: Quality, spec: PipelineSpec): void {
    this.quality = q; this.spec = spec;
    const tex = () => ({ value: null as THREE.Texture | null }), vec = () => ({ value: new THREE.Vector2() });
    this.mat('ao', AO_FRAG, { uSize: vec(), uRadius: { value: 2.6 } });
    this.mat('blur', BLUR_FRAG, { tIn: tex(), uDir: vec() });
    this.mat('ssr', SSR_FRAG, { tScene: tex(), tFx: tex(), uView: { value: new THREE.Matrix4() }, uSize: vec(), uTime: { value: 0 }, uWet: { value: 1 } }, { HALF_X: '500.0', HALF_Z: '430.0', GRID_X: CITY.X0.toFixed(1), GRID_Z: CITY.Z0.toFixed(1), PITCH: CITY.PITCH.toFixed(1), ROAD: (CITY.ROAD / 2).toFixed(1) });
    this.mat('combine', COMBINE_FRAG, { tScene: tex(), tFx: tex(), tAo: tex(), tSsr: tex(), uSize: vec(), uFxSz: vec(), uHalf: vec(), uMist: { value: 0 }, uSunD: { value: SUN_DIR } },
      { ...(spec.msaa ? {} : { FXAA: 1 }), ...(q.ssao ? { AO: 1 } : {}), ...(q.ssr ? { SSR: 1 } : {}), ...(spec.fxScale >= 1 ? { FX_FULL: 1 } : {}) });
    if (q.tier !== 'low') this.mat('lens', LENS_FRAG, { tIn: tex(), uTexel: vec(), uFocusAt: { value: 100 }, uCoc: { value: 0 } }); this.primed = false;
    this.mat('down', DOWN_FRAG, { tIn: tex(), uTexel: vec(), uKaris: { value: 0 } });
    this.mat('up', UP_FRAG, { tIn: tex(), tBase: tex(), uTexel: vec(), uMix: { value: 0.6 } });
    this.mat('streak', STREAK_FRAG, { tIn: tex(), uStep: vec(), uCut: { value: 0 }, uUp: { value: 0 } });
    this.mat('rays', RAYS_FRAG, { tFx: tex(), uSun: vec(), uAspect: { value: 1 } });
    this.mat('expose', EXPOSE_FRAG, { tIn: tex(), tPrev: tex(), uRateUp: { value: 1 }, uRateDown: { value: 1 } });
    this.mat('final', FINAL_FRAG, {
      tLit: tex(), tBloom: tex(), tStreak: tex(), tRays: tex(), tExposure: tex(), uSize: vec(), uPrevVP: { value: this.prevVP }, uBlur: { value: 0 }, uSharpWithin: { value: 60 },
      uFlash: { value: 0 }, uCA: { value: 0 }, uWhite: { value: 0 }, uFade: { value: 0 }, uExposure: { value: 1 }, uSpace: { value: 0 }, uFocus: { value: 0 }, uTime: { value: 0 }, uRays: { value: new THREE.Vector3() }, uRush: { value: 0 },
      uWave: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) }, uWaveK: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector2(1, 0)) },
    }, { ...TM, TAPS: q.tier === 'low' ? 5 : q.tier === 'medium' ? 7 : 11, ...(q.motionBlur ? { MOTION_BLUR: 1 } : {}), ...(spec.godRays ? { GOD_RAYS: 1 } : {}) }, FINAL_VERT);
    for (const [name, up] of [['enlarge', q.tier === 'low' ? 1 : 2], ['exact', 0]] as const) this.mat(name, PRESENT_FRAG, { tPic: tex(), uSize: vec(), uOut: vec(), uSharp: { value: 0 }, uGrain: { value: 0.013 }, uTime: { value: 0 }, uBars: { value: 0 } }, { UPSCALE: up });
    if (this.w) this.resize(this.w, this.h, this.outW, this.outH);
  }

  resize(w: number, h: number, outW: number, outH: number): void {
    this.w = w; this.h = h; this.outW = outW; this.outH = outH;
    for (const t of [this.lit, this.soft, this.pic, this.rays, ...this.half, ...this.down, ...this.up, ...this.streak]) t?.dispose();
    this.lit = this.rt(w, h, THREE.LinearFilter, this.quality.tier === 'low'); this.soft = this.quality.tier === 'low' ? null : this.rt(w, h, THREE.LinearFilter, true);
    // Ten bits per channel: enough for a night sky without bands. (three has no name of its own for this format and takes the one of WebGL.)
    this.pic = this.rt(w, h); this.pic.texture.type = 'UNSIGNED_INT_2_10_10_10_REV' as unknown as THREE.TextureDataType; this.pic.texture.internalFormat = 'RGB10_A2';
    const need = this.quality.ssao || this.quality.ssr; this.half = need ? Array.from({ length: 4 }, () => this.rt(w / 2, h / 2)) : [];
    // The bloom chain hangs off a fixed 540-line base so the look (and cost) is independent of resolution.
    const k = Math.min(1, 540 / Math.min(h, w)) * 0.5; this.down = []; this.up = [];
    for (let i = 0; i < MIPS; i++) { const s = k / 2 ** i; this.down.push(this.rt(w * s, h * s, THREE.LinearFilter, true)); if (i < MIPS - 1) this.up.push(this.rt(w * s, h * s, THREE.LinearFilter, true)); }
    this.streak = [0, 1].map(() => this.rt((w * k) / 2, (h * k) / 2, THREE.LinearFilter, true));
    this.rays = this.rt((w * k) / 2, (h * k) / 2, THREE.LinearFilter, true);
    this.state.cut = true;
  }

  private pass(name: string, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = this.mats[name]; this.renderer.setRenderTarget(target); this.renderer.render(this.quad, this.cam);
  }

  /** `dt` is unscaled seconds; `target` null = canvas. */
  render(hdr: THREE.WebGLRenderTarget, depth: THREE.Texture, fx: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, dt: number, target: THREE.WebGLRenderTarget | null = null): void {
    const { shared: S, mats: M, state: st } = this; this.time += dt;
    S.tDepth.value = depth; (S.uNearFar.value as THREE.Vector2).set(camera.near, camera.far); (S.uCamWorld.value as THREE.Matrix4).copy(camera.matrixWorld);
    const ty = 1 / camera.projectionMatrix.elements[5], tx = 1 / camera.projectionMatrix.elements[0]; (S.uProj.value as THREE.Vector4).set(tx, ty, 0, 0);
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (st.cut) this.prevVP.copy(this.vp);
    const [h0, h1, h2, h3] = this.half, hw = h0?.width ?? 1, hh = h0?.height ?? 1;
    if (this.quality.ssao) {
      M.ao.uniforms.uSize.value.set(hw, hh); this.pass('ao', h0);
      M.blur.uniforms.tIn.value = h0.texture; M.blur.uniforms.uDir.value.set(1 / hw, 0); this.pass('blur', h1);
      M.blur.uniforms.tIn.value = h1.texture; M.blur.uniforms.uDir.value.set(0, 1 / hh); this.pass('blur', h0);
    }
    if (this.quality.ssr) {
      const u = M.ssr.uniforms; u.tScene.value = hdr.texture; u.tFx.value = fx.texture; u.uView.value.copy(camera.matrixWorldInverse); u.uSize.value.set(hw, hh); u.uTime.value = this.time; u.uWet.value = st.wet; this.pass('ssr', h2);
      M.blur.uniforms.tIn.value = h2.texture; M.blur.uniforms.uDir.value.set(1.3 / hw, 0); this.pass('blur', h3);
      M.blur.uniforms.tIn.value = h3.texture; M.blur.uniforms.uDir.value.set(0, 2.2 / hh); this.pass('blur', h2);
    }
    {
      const u = M.combine.uniforms; u.tScene.value = hdr.texture; u.tFx.value = fx.texture; u.tAo.value = h0?.texture ?? null; u.tSsr.value = h2?.texture ?? null;
      u.uSize.value.set(this.w, this.h); u.uFxSz.value.set(fx.width, fx.height); u.uHalf.value.set(hw, hh); u.uMist.value = st.mist; this.pass('combine', this.lit);
    }
    let lit = this.lit; const blur = st.aperture * 0.0125 * Math.min(this.h, this.w * 0.75);
    if (this.soft && (blur > 0.6 || !this.primed)) { const u = M.lens.uniforms; u.tIn.value = lit.texture; u.uTexel.value.set(1 / this.w, 1 / this.h); u.uFocusAt.value = st.focusAt; u.uCoc.value = Math.max(0.01, blur); this.pass('lens', this.soft); this.primed = true; if (blur > 0.6) lit = this.soft; } // run once unseen during warm-up
    let src = lit;
    for (let i = 0; i < MIPS; i++) { const u = M.down.uniforms; u.tIn.value = src.texture; const s = i === 0 ? Math.max(1, this.w / this.down[0].width / 2) : 1; u.uTexel.value.set(s / src.width, s / src.height); u.uKaris.value = i === 0 ? 1 : 0; this.pass('down', this.down[i]); src = this.down[i]; }
    for (let i = MIPS - 2; i >= 0; i--) { const u = M.up.uniforms; u.tIn.value = src.texture; u.tBase.value = this.down[i].texture; u.uTexel.value.set(1 / src.width, 1 / src.height); u.uMix.value = 0.58 + i * 0.02; this.pass('up', this.up[i]); src = this.up[i]; }
    {
      const u = M.streak.uniforms, d = this.down[1]; u.tIn.value = d.texture; u.uStep.value.set(1.6 / d.width, 0); u.uCut.value = 7; u.uUp.value = 3 / d.height; this.pass('streak', this.streak[0]);
      u.tIn.value = this.streak[0].texture; u.uStep.value.set(8 / d.width, 0); u.uCut.value = 0; this.pass('streak', this.streak[1]);
    }
    const F = M.final.uniforms, facing = this.v3.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse).z < 0;
    this.v3.copy(SUN_DIR).multiplyScalar(5000).add(camera.position).project(camera);
    let shaft = 0;
    if (this.spec.godRays) {
      const off = Math.max(Math.abs(this.v3.x), Math.abs(this.v3.y)); shaft = facing ? Math.max(0, 1 - Math.max(0, off - 0.9) / 0.7) * (1 - st.space) : 0;
      if (shaft > 0) { const u = M.rays.uniforms; u.tFx.value = fx.texture; u.uSun.value.set(this.v3.x * 0.5 + 0.5, this.v3.y * 0.5 + 0.5); u.uAspect.value = this.w / this.h; this.pass('rays', this.rays); }
    }
    F.uRays.value.set(SUN_COLOR.r, SUN_COLOR.g, SUN_COLOR.b).multiplyScalar(0.5 * shaft); F.tRays.value = this.rays.texture;
    {
      const u = M.expose.uniforms, a = this.expose[this.flip], b = this.expose[1 - this.flip]; u.tIn.value = this.down[4].texture; u.tPrev.value = a.texture;
      u.uRateUp.value = st.cut ? 1 : 1 - Math.exp(-dt * 7); u.uRateDown.value = st.cut ? 1 : 1 - Math.exp(-dt * 1.3); this.pass('expose', b); this.flip = 1 - this.flip; F.tExposure.value = b.texture;
    }
    F.tLit.value = lit.texture; F.tBloom.value = src.texture; F.tStreak.value = this.streak[1].texture; F.uSize.value.set(this.w, this.h);
    // Constant 1/160 s shutter whatever the frame rate; 1/400 s flat out, or twice the speed is simply twice the smear.
    F.uBlur.value = dt > 0 ? Math.min(1, 1 / 160 / dt) * (1 - 0.6 * Math.min(1, st.rush)) : 0; F.uSharpWithin.value = st.sharpWithin;
    F.uFlash.value = st.flash; F.uCA.value = st.aberration * 0.014; F.uRush.value = st.rush < 0.02 ? 0 : st.rush; F.uWhite.value = st.whiteout; F.uFade.value = st.fade; F.uExposure.value = st.exposure; F.uSpace.value = st.space; F.uFocus.value = st.focus; F.uTime.value = this.time % 97;
    for (let i = 0; i < MAX_WAVES; i++) {
      const w = st.waves[i], o = F.uWave.value[i] as THREE.Vector4;
      if (!w || w.strength <= 0) { o.w = 0; continue; }
      this.v4.set(w.x, w.y, w.z, 1).applyMatrix4(this.vp); if (this.v4.w < 1) { o.w = 0; continue; }
      const k = 0.5 / (ty * this.v4.w); o.set(this.v4.x / this.v4.w * 0.5 + 0.5, this.v4.y / this.v4.w * 0.5 + 0.5, w.radius * k, Math.min(0.09, w.strength * w.width * k * 0.6)); (F.uWaveK.value[i] as THREE.Vector2).x = Math.max(0.01, w.width * k);
    }
    this.pass('final', this.pic);
    {
      const name = this.w === this.outW && this.h === this.outH ? 'exact' : 'enlarge', u = M[name].uniforms; u.tPic.value = this.pic.texture; u.uSize.value.set(this.w, this.h); u.uOut.value.set(this.outW, this.outH); u.uTime.value = this.time % 97; u.uBars.value = st.bars;
      u.uSharp.value = name === 'exact' ? 0.35 : 0.55; this.pass(name, target); this.renderer.setRenderTarget(null);
    }
    this.prevVP.copy(this.vp); st.cut = false;
  }

  reset(): void { const w = this.state.waves; w.length = 0; Object.assign(this.state, defaultPostState(), { waves: w }); }
}
