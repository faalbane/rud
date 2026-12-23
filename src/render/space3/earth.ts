/**
 * The Earth: one full-screen triangle at the far plane, a ray against a ball for every pixel. The same material is the globe under the ship, the fall, and the
 * far ground around a town; only the eye (eye.ts) differs. Nothing to clip, no horizon that ends, no patches that swap.
 * On the way down light (uCity), clouds (uFall), stars and air (uBlue) change one after the other, each by the height (LOOK in descent.ts), and in between the houses come up through it (uncover).
 * Texture reads per pixel, at worst (under clouds): open sea 11, land 10, land inside the close-ups 14, sky 1 (Milky Way 3, Moon 4). From a town: 8.
 */
import * as THREE from 'three';
import { AIR_GLSL, LIGHT } from '../light/index.ts';
import { AIR_AT, SUNLIGHT_GLSL, triangle } from './air.ts';
import { ALBEDO_GLSL } from './ground.ts';
import type { Maps } from './maps.ts';

/** Height of the clouds in radii of the Earth: 14 km, a little more than the truth, so that they stand off the ground. */
export const CLOUD_H = 0.0022;
const VERT = /* glsl */ `uniform mat4 uUnproject; uniform vec3 uLid; uniform vec4 uPatch; varying vec3 vRay; varying float vLid; void main() { vLid = position.z; vec2 q = position.z > 0.5 ? mix(uPatch.xy, uPatch.zw, position.xy * 0.5 + 0.5) : position.xy; gl_Position = vec4(q, position.z > 0.5 ? uLid.x : 1.0, 1.0); vec4 p = uUnproject * vec4(q, 1.0, 1.0); vRay = p.xyz / p.w; }`;

const FRAG = /* glsl */ `${AIR_GLSL}${AIR_AT}${SUNLIGHT_GLSL}${ALBEDO_GLSL}
varying vec3 vRay; varying float vLid;
uniform mat3 uToBall; uniform vec3 uUp, uSun, uSunFlat, uSunE, uSkyUp, uMoonX, uMoonY; uniform vec4 uMoon, uNight; uniform vec2 uDisc; uniform float uTime, uDrift; uniform vec4 uEye; // height over radius, angle down to the horizon, share of the air below the eye, game metres per radius
uniform float uCity, uBlue, uFall, uGrain, uDusk, uFar; uniform vec3 uLid; uniform vec4 uAim, uOn; // uCity: the light is that of the town below; uBlue: so are air and sky; uFall: clouds have gone; uGrain: kilometres per pixel of tOld; uDusk: how high the sun (sine) may stand where the lamps go on; uLid.y: how much of its photograph still lies over the town; uLid.z: a sky of the town stands behind us
uniform sampler2D tDay, tFacts, tCloud, tBillow, tLand, tAir, tMoon, tNear, tMid, tWide, tOld; uniform vec4 uNear, uMid, uWide, uOld; uniform vec3 uQ, uQo; uniform mat3 uAxes, uAxesO; uniform vec2 uLat, uLatO;
#define PI 3.14159265
// What the first picture needs is half of the program. Direct3D's compiler gets that half first and the whole when LAUNCH works (src/boot/warm.ts): without the view from inside a town, the pictures of the place ahead and the lightning.
#ifdef PLAIN
#define FULL false
#define CITY 0.0
#define BLUE 0.0
#else
#define FULL true
#define CITY uCity
#define BLUE uBlue
#endif
// Night. The Moon that lights it is not the one in the sky (uNight.xyz: always a good way up over what the picture shows); w: how dark that part of the world is, for whatever an eye sees better in the dark.
const vec3 MOONLIGHT = vec3(0.180, 0.240, 0.350), AIRGLOW = vec3(0.030, 0.052, 0.018);
/** The air at a height of 95 km shines by itself, a little: a line of its own above the edge of the night. h = where the ray comes nearest to the ground, radii. */
vec3 airglow(vec3 D, float c) { if (c > 0.0) return vec3(0.0); float h = (1.0 + uEye.x) * sqrt(max(1.0 - c * c, 0.0)) - 1.0, x = (h - 0.0150) / 0.0019; return AIRGLOW * ((exp(-x * x) + 0.20 * smoothstep(0.0165, 0.0135, h)) * smoothstep(0.0, -0.22, dot(normalize(uUp - c * D), uSun))); }

// ── pictures wrapped around a ball ──
vec2 globeUv(vec3 n) { return vec2(atan(n.x, n.z) * 0.15915494 + 0.5, 0.5 - asin(clamp(n.y, -1.0, 1.0)) * 0.31830989); }
/** How uv changes when n changes by d: no seam at the date line, unlike dFdx(uv). */
vec2 globeD(vec3 n, vec3 d) { float r = max(dot(n.xz, n.xz), 1e-4); return vec2((n.z * d.x - n.x * d.z) / r * 0.15915494, -d.y / sqrt(r) * 0.31830989); }
float rise_; // left behind by tile(): how steeply the tile climbs in the direction asked for
/** A flat map is squeezed together towards the poles. Unless more of it is taken in that direction, mountains and clouds up there are combed into hairs (and the pole lies on the way to Tokyo). */
float comb(vec3 n, float x) { return sign(x) * 0.0006 * max(inversesqrt(max(1.0 - n.y * n.y, 1e-4)) - 2.0, 0.0); }
/** A tile that repeats, in a size that suits the pixel: two sizes, four times apart, one fading into the other (size = least and most of it; the same twice = it stands still). p = point on a cube face (z = main axis), to = a direction there. 1 tile = 102 km at size 0. */
vec4 tile(sampler2D t, vec3 p, vec3 px, vec3 py, vec2 to, vec2 size, out float km) {
  vec2 q = p.xy / p.z, a = (px.xy - q * px.z) / p.z * 62.2, b = (py.xy - q * py.z) / p.z * 62.2; q *= 62.2;
  float f = sqrt(abs(a.x * b.y - a.y * b.x) + 1e-14) * 1024.0; km = f * 0.1; float l = clamp(log2(f) * 0.5 + 0.2, size.x, size.y), k = floor(l), c = cos(k * 2.4), i = sin(k * 2.4), w = smoothstep(0.1, 0.9, l - k); mat2 m = mat2(c, i, -i, c), m2 = mat2(-0.7374, 0.6755, -0.6755, -0.7374) * m; vec2 s = exp2(-2.0 * vec2(k, k + 1.0));
  vec4 x = textureGrad(t, m * q * s.x + k * 0.37, m * a * s.x, m * b * s.x), y = textureGrad(t, m2 * q * s.y + k * 0.37 + 0.37, m2 * a * s.y, m2 * b * s.y); rise_ = mix(dot(x.gb - 0.5, m * to), dot(y.gb - 0.5, m2 * to), w); return mix(x, y, w);
}
vec4 cubeTile(sampler2D t, vec3 n, vec3 nx, vec3 ny, vec3 to, vec2 size, out float km) {
  vec3 a = abs(n); int f = a.y >= a.x && a.y >= a.z ? 1 : a.x >= a.z ? 0 : 2, g = f == 1 ? (a.x > a.z ? 0 : 2) : f == 0 ? (a.y > a.z ? 1 : 2) : (a.y > a.x ? 1 : 0); // the face, and the one beyond the nearest edge
  #define FACE(v, f) (f == 0 ? v.yzx : f == 1 ? v.xzy : v)
  vec4 c = tile(t, FACE(n, f), FACE(nx, f), FACE(ny, f), FACE(to, f).xy, size, km); float w = 0.5 * smoothstep(0.07, 0.0, a[f] - a[g]), z, r = rise_; if (w > 0.0) { c = mix(c, tile(t, FACE(n, g), FACE(nx, g), FACE(ny, g), FACE(to, g).xy, size, z), w); rise_ = mix(r, rise_, w); } return c;
}
/** Thunderstorms over warm seas, a cell of five degrees at a time: dark for seconds, then two or three flashes inside the cloud. */
vec3 lightning(vec3 m, vec2 uv) {
  vec2 q = uv * vec2(72.0, 36.0), c = floor(q); vec2 h = fract(sin(c * mat2(127.1, 311.7, 269.5, 183.3)) * 43758.5453); q -= c + 0.25 + 0.5 * h; float t = uTime * (0.5 + 0.4 * h.x) + 31.0 * h.y, k = floor(t), r = fract(sin(k * 12.9898 + h.x * 78.233) * 43758.5453); t -= k;
  return vec3(0.62, 0.74, 1.0) * (step(0.55, r) * smoothstep(0.80, 0.55, abs(m.y)) * (exp(-t * 26.0) + 0.8 * step(0.11, t) * exp(-(t - 0.11) * 34.0) + 0.5 * step(0.24, t) * exp(-(t - 0.24) * 20.0)) * exp(-dot(q, q) * 34.0) * 1.5);
}
float shore(float a) { a -= 0.50196; return clamp(a / max(fwidth(a), 1e-5) + 0.5, 0.0, 1.0); }
/** One close-up over what is there already: colour in rgb, land or sea in a, sharp at any size because the picture holds the way to the shore. Returns how much of it is seen. */
float lay(sampler2D t, vec4 m, float on, vec2 ll, vec2 lx, vec2 ly, inout vec4 c) {
  vec2 w = ll * m.xz + m.yw; vec4 s = textureGrad(t, w, lx * m.xz, ly * m.xz); s.a = shore(s.a); float a = on * rudInside(w); c = mix(c, s, a); return a;
}

// ── what is not the Earth ──
vec4 airSeen(vec3 D, float c) { vec3 h = D - c * uUp; return textureLod(tAir, airAt(acos(clamp(dot(h, uSunFlat) / max(length(h), 1e-5), -1.0, 1.0)), asin(clamp(c, -1.0, 1.0)) + uEye.y), 0.0); }
/** A ball as well, uMoon.w of its own radii away (60 from the Earth, 2 at the end of the way there). uDisc: how its picture lies on it, how many of its texels one radius has. */
vec3 moon(vec3 D, float px) {
  vec2 q = vec2(dot(D, uMoonX), dot(D, uMoonY)); float k = uMoon.w, r = length(q) * k, c = dot(D, uMoon.xyz); if (r > 1.1 || c < 0.0) return vec3(-1.0); px *= k;
  float t = k * c - sqrt(max(1.0 - r * r, 0.0)); vec3 n = vec3(q * t, k - t * c); vec2 uv = clamp(n.xy / sqrt(2.0 + 2.0 * n.z) * uDisc.x + 0.5, 0.004, 0.996); uv.y = 1.0 - uv.y; uv.x /= 3.0;
  float lod = max(log2(px * uDisc.y), 0.0), al = textureLod(tMoon, uv, lod).r; vec2 sl = vec2(textureLod(tMoon, uv + vec2(0.3333333, 0.0), lod).r, textureLod(tMoon, uv + vec2(0.6666667, 0.0), lod).r) * 2.0 - 1.0;
  vec3 l = vec3(dot(uSun, uMoonX), dot(uSun, uMoonY), -dot(uSun, uMoon.xyz)), N = normalize(n - vec3(sl.x, -sl.y, 0.0) * 0.6); float mu = dot(n, l), nl = max(dot(N, l), 0.0) * smoothstep(-0.03, 0.10, mu);
  return uSunE * al * al * (nl / max(nl + n.z, 0.08)) * 0.55 * clamp((1.0 - r) / px + 0.5, 0.0, 1.0) + al * al * vec3(0.004, 0.006, 0.010); // dust has no dark rim (Lommel-Seeliger); the rest is earthshine
}
vec3 space(vec3 D, float c, float px) {
  vec4 a = airSeen(D, c); vec3 sky = vec3(0.0010, 0.0012, 0.0018);
  float b = dot(D, vec3(-0.0549, 0.4941, -0.8677)), g = dot(D, vec3(-0.8734, -0.4448, -0.1984)); // the Milky Way, faint as it is: its plane and its middle
  if (abs(b) < 0.5) { vec2 q = vec2(g, dot(D, vec3(-0.4839, 0.7470, 0.4560))); float n1 = textureLod(tBillow, q * 1.3 + b * vec2(0.7, -0.5), 2.0).r, n2 = textureLod(tBillow, q * 0.6 + b, 3.0).r; float w = exp(-b * b * mix(110.0, 28.0, smoothstep(0.3, 1.0, g))), dust = smoothstep(0.42, 0.66, n1 * 0.6 + n2 * 0.4 + 0.16 * exp(-b * b * 900.0)); sky += vec3(0.0085, 0.0080, 0.0088) * w * (0.35 + 0.9 * smoothstep(-0.4, 1.0, g)) * (0.4 + n2) * (1.0 - 0.75 * dust) * (1.0 + 2.4 * uNight.w); }
  float s = dot(D, uSun); vec3 m = moon(D, px); if (m.x >= 0.0) sky = m;
  if (s > 0.9) { float r = acos(min(s, 1.0)); sky += uSunE * (14.0 * clamp((0.0052 - r) / px + 0.5, 0.0, 1.0) + 0.0018 / (0.0035 + r * r * 90.0) * 0.12); }
  return sky * mix(vec3(a.a) * vec3(1.0, 0.72, 0.45), vec3(1.0), a.a) + a.rgb * uSunE + airglow(D, c);
}

void main() {
  vec3 d = normalize(vRay), D = uToBall * d; float px = length(fwidth(d)) * 0.7;
  float e = uEye.x, k = 1.0 + e, c = dot(D, uUp), e2 = e * (2.0 + e), below = -c * abs(c) * k * k - e2, cover = clamp(below / max(fwidth(below), 1e-12) + 0.5, 0.0, 1.0);
  float T = c < 0.0 ? e2 / (-k * c + sqrt(max(below, 0.0))) : 1.0; vec3 n = normalize(k * uUp + T * D), nx = dFdx(n), ny = dFdy(n); // way to the ground in radii, exact however low the eye is
  // the clouds are a ball of their own
  float cc = (e - ${CLOUD_H}) * (2.0 + e + ${CLOUD_H}), under = k * k * c * c - cc; bool over = c < 0.0 && under > 0.0 && e > ${CLOUD_H}; float Tc = over ? cc / (-k * c + sqrt(under)) : T; vec3 m = normalize(k * uUp + Tc * D), mx = dFdx(m), my = dFdy(m);
  vec3 q = uQ + T * (uAxes * d), qo = uQo + T * (uAxesO * d); vec2 ll = rudAway(q, uLat), lx = dFdx(ll), ly = dFdy(ll), lo = rudAway(qo, uLatO), lox = dFdx(lo), loy = dFdy(lo); bool near = FULL && dot(q, q) < 0.03, nearO = dot(qo, qo) < 0.10;

  // ── the ground: colour, shore, relief ──
  vec2 uv = globeUv(n), ux = globeD(n, nx), uy = globeD(n, ny); ux.x += comb(n, ux.x); vec4 g = textureGrad(tDay, uv, ux, uy), facts = textureGrad(tFacts, uv, ux, uy); g.a = shore(g.a); float texel = 9.8, seen = 0.0, a; vec3 base = g.rgb;
  if (nearO) { a = lay(tOld, uOld, uOn.w, lo, lox, loy, g); texel = mix(texel, uGrain, a); if (uGrain > 1.0) base = g.rgb; else seen = a; } // the home screen's close-up has land colour under its sea, like the map of the world
  if (near) { a = lay(tWide, uWide, uOn.z, ll, lx, ly, g); seen += (1.0 - seen) * a; texel = mix(texel, 0.8, a); a = lay(tMid, uMid, uOn.y, ll, lx, ly, g); seen += (1.0 - seen) * a; texel = mix(texel, 0.1, a); a = lay(tNear, uNear, uOn.x, ll, lx, ly, g); seen += (1.0 - seen) * a; texel = mix(texel, 0.02, a); }
  float land = g.a;
  // black space over the blue of the town's own sky, where that stands behind us; otherwise the blue is ours, too
  float sky_ = 1.0 - uBlue * uLid.z; if (cover <= 0.0 && (vLid > 0.5 || sky_ <= 0.0)) discard; vec3 beyond = vec3(0.0); if (cover < 1.0) beyond = mix(space(D, c, px), rudSky(d), BLUE * (1.0 - uLid.z)); /* in one place: Direct3D's compiler writes every call out in full */ if (cover <= 0.0) { gl_FragColor = vec4(beyond, sky_); return; }

  float mu = dot(n, uSun), cv = clamp(-dot(n, D), 0.0, 1.0); vec3 E = normalize(vec3(n.z, 1e-5, -n.x)), N = cross(n, E); bool dark = mu < -0.07; vec3 L = dark ? uNight.xyz : uSun, LE = dark ? MOONLIGHT * smoothstep(-0.07, -0.22, mu) : uSunE; float ml = dot(n, L); vec3 flat_ = normalize(L - n * ml + 1e-5); // whatever light there is, from here on: the sun, or in the night the Moon
  vec3 wp = cameraPosition + d * (T * uEye.w); float off_ = max(abs(wp.x), abs(wp.z)), rim = smoothstep(1500.0, 2300.0, off_), stands = vLid > 0.5 ? 0.0 : 1.0 - uLid.y; // inside its square the town has a ground of its own, which ends in exactly this colour
  vec2 slope = (facts.rg * 2.0 - 1.0) * (1.0 - 0.65 * seen * smoothstep(2.4, 0.8, texel)); float steep = length(slope), km, night = smoothstep(uDusk, uDusk - 0.13, mu) * (1.0 - CITY), dusk = min(1.0, uAir.z * 0.35) * uFar * CITY; vec3 alb = vec3(0.0), lamps = vec3(0.0), streets = vec3(0.0), wave = vec3(0.5), relief = n; vec3 g0 = g.rgb; float lum = dot(g0, vec3(0.25, 0.6, 0.15));
  if (land > 0.0) {
    vec4 t = cubeTile(tLand, n, nx, ny, E, vec2(-1.0 - 1.8 * min(1.0, 4.0 * (night + uAir.z * CITY)), 6.0), km); /* finer by night: all one sees of a town then is its lamps */ float need = smoothstep(-0.5, 2.0, log2(texel / max(km, 1e-4))) * mix(1.0, rim, CITY), sand = smoothstep(0.07, 0.17, lum) * smoothstep(1.12, 0.92, g.g / max(g.r, 1e-3)), rock = smoothstep(0.07, 0.34, steep) * (1.0 - 0.3 * sand), wood = (1.0 - rock) * (1.0 - sand) * smoothstep(0.075, 0.03, lum), field = max(1.0 - rock - sand - wood, 0.0);
    float bare = CITY * (1.0 - seen); g.rgb = mix(g.rgb, vec3(lum) * vec3(1.10, 1.0, 0.78), 0.22 * (1.0 - CITY) + 0.5 * bare) * (1.0 - 0.42 * bare); /* somebody was here before the close-ups were: the map of the world is a lawn from down here */ float v = dot(t, vec4(field, wood, sand, rock) / max(field + wood + sand + rock, 1e-3)) * 3.984 - 2.0; alb = rudAlbedo(g.rgb * exp2(v * need * 1.15 * (1.0 - 0.6 * smoothstep(0.4, 0.65, lum)))); vec2 dv = clamp(vec2(dFdx(v), dFdy(v)), -0.6, 0.6) * need * (0.22 + 0.55 * rock); vec3 cx = cross(ny, n), cy = cross(n, nx); float det = dot(n, cross(nx, ny));
    relief = normalize(n + (E * slope.x + N * slope.y) * mix(1.25, 0.62, CITY) * (1.0 - need * mix(0.35, 0.70, sand)) - (dv.x * cx + dv.y * cy) * inversesqrt(max(abs(det), 1e-20)) * sign(det)); // what the tile draws stands up into the light too, equally steep from any height: behind it the wide map's softness does not show
    if (night + uAir.z * CITY > 0.0) { float l = facts.b * facts.b * rudBuilt(g0, texel), close = 0.0; vec3 rows = vec3(0.0); if (FULL && CITY > 0.0) { vec2 qx = dFdx(wp.xz), qy = dFdy(wp.xz); rows = rudLamps(wp.xz, qx, qy); streets = rows * l * 0.55 * mix(1.0, smoothstep(2300.0, 5600.0, off_), stands); close = smoothstep(200.0, 80.0, max(length(qx), length(qy))) * CITY; } /* the town's own lamps end long before its rim: from there they come back slowly */ l /= 1.0 + 1.4 * l; lamps = mix(mix(vec3(1.0, 0.50, 0.16), vec3(1.0, 0.80, 0.55), smoothstep(0.1, 0.8, l)) * mix(0.9, 0.16 + 6.0 * smoothstep(0.55, 0.76, t.r + 0.14 * l), smoothstep(0.5, 2.0, log2(9.8 / max(km, 1e-4)))), rows * (4.0 + 34.0 * smoothstep(0.46, 0.80, t.r + 0.14 * l)), close) * l * (2.6 - 0.85 * uFall); } // where the map runs out of detail, the light of a town falls apart into lamps
  }
  vec3 sea = vec3(0.0); float foil = 0.0, fres = 0.0; vec3 up = n;
  if (land < 1.0) {
    float deep = facts.a, shelf = smoothstep(0.55, 0.14, deep), warm = smoothstep(0.62, 0.36, abs(n.y)); vec4 b = cubeTile(tBillow, n, nx, ny, E, vec2(-1.0, 6.0), km); wave = b.rgb; float shoal = pow(smoothstep(0.125, 0.0, deep + (b.r - 0.5) * 0.05), 1.6) * (0.55 + 0.9 * (b.r - 0.2));
    sea = mix(mix(vec3(0.0028, 0.0115, 0.0320), vec3(0.0055, 0.0250, 0.0420), shelf), mix(vec3(0.0100, 0.0330, 0.0400), vec3(0.0300, 0.1250, 0.1400), warm), shoal); sea *= 0.72 + 0.56 * textureLod(tBillow, n.xz * 2.1 + n.y, 3.0).r; sea = sea * (1.0 - 0.55 * seen) + (g0 - base * (1.0 - seen)) * 0.9; sea = mix(sea, vec3(0.010, 0.030, 0.040), CITY * 0.8);
    float ice = smoothstep(0.972, 0.984, abs(n.y) + (b.r - 0.5) * 0.02) * (n.y > 0.0 ? 1.0 : 0.0); sea = mix(sea, vec3(0.55, 0.62, 0.68), ice); // the Arctic in December
    up = normalize(n + (E * (b.g - 0.5) + N * (b.b - 0.5)) * 0.10); vec3 H = normalize(L - D); float nh = max(dot(up, H), 1e-3), t2 = (1.0 - nh * nh) / (nh * nh), rough = 0.020 + 0.022 * b.r, w = min(exp(-t2 / rough) / (PI * rough) / (4.0 * max(cv, 0.10) * nh * nh * nh * nh), 40.0);
    fres = 0.02 + 0.98 * pow(1.0 - cv, 5.0) * 0.55; foil = (0.02 + 0.98 * pow(1.0 - clamp(dot(H, -D), 0.0, 1.0), 5.0)) * w * smoothstep(-0.02, 0.10, ml) * (1.0 - ice);
  }
  vec3 col = vec3(0.0); float day = max(ml, 0.0), nl = max(dot(relief, L), 0.0), haze = mix(0.58, 1.0, smoothstep(1.5, 9.0, 1.0 / max(cv, 0.05))), shade = 0.0, thin = uFall + uAim.w * smoothstep(0.978, 0.9985, dot(m, uAim.xyz)); vec3 S = vec3(0.0); // haze: photographs are printed clearer than the air is, but for the last degrees before the edge
  vec2 cu = globeUv(m) + vec2(uDrift, 0.0), cx = globeD(m, mx), cy = globeD(m, my), along = vec2(dot(flat_, E) * 0.15915494 / max(sqrt(max(1.0 - n.y * n.y, 0.0)), 0.05), -dot(flat_, N) * 0.31830989); cx.x += comb(m, cx.x);
  if (ml > -0.02 && uFall < 1.29) { float off = ${CLOUD_H} * sqrt(max(1.0 - ml * ml, 0.0)) / max(ml, 0.16); shade = smoothstep(0.04, 0.75, textureGrad(tCloud, uv + vec2(uDrift, 0.0) + along * off, cx * 2.0, cy * 2.0).r - (uFall + uAim.w * smoothstep(0.978, 0.9985, dot(n, uAim.xyz))) * 0.9) * 0.66; }
  if (CITY < 1.0) { // ── the ground in the light of space ──
    vec3 sun = sunlight(ml, 0.0) * LE * (1.0 - shade), sky = uSunE * vec3(0.045, 0.085, 0.165) * smoothstep(-0.16, 0.35, mu) + MOONLIGHT * 0.16 * smoothstep(0.02, -0.22, mu);
    vec3 ink = max(mix(vec3(dot(alb, vec3(0.25, 0.6, 0.15))), alb, 1.30), 0.0) * 1.22; ink.r += 0.32 * max(ink.g - ink.r, 0.0); vec3 ground = ink * (sun * mix(day, nl, smoothstep(-0.02, 0.06, ml)) + sky) / PI, water = sea * (sun * day + sky) / PI + fres * sky * 0.62 + foil * sun; col = mix(water, ground, land); // ink: richer than a map, but woods are olive from up here, never emerald
  }
  if (CITY > 0.0) { // ── and in the light of the town (rudShade without shadows). From high up its hills still have a sunny side ──
    vec3 r = reflect(d, vec3(0.0, 1.0, 0.0)); vec3 sun = uSunColor * (max(uSunDir.y, 0.0) * (1.0 - shade)), ground = alb * (sun * mix(1.0, clamp(nl / max(day, 0.08), 0.0, 2.0), dark ? 0.0 : (1.0 - uBlue) * mix(1.0, smoothstep(2300.0, 7000.0, off_), stands)) + uSkyUp) * 0.3183099 + streets * uAir.z, water = sea * (sun + uSkyUp) * 0.3183099 + rudSky(normalize(r + vec3(0.0, 0.06, 0.0))) * (0.02 + 0.98 * pow(1.0 - cv, 5.0) * 0.6) + mix(uSunColor, uSunColor.ggg, 0.6 * (1.0 - uBlue)) * (foil * mix(0.25 + 1.9 * smoothstep(0.30, 0.75, wave.r), 1.0, uBlue) * (1.0 - shade) / (1.0 + foil * uSunColor.g * mix(1.5, 0.5, smoothstep(0.35, 0.75, wave.r)))); /* the path of the sun stays golden: burnt out it is a hole in the picture. land/water.ts has the same sum. From far up it is silver, in streaks: a smooth one would be a sandbank */
    col = mix(col, mix(water, ground, land), CITY);
  }
  col += lamps * ((night + dusk) * land); // the same light of its own in either
  if (BLUE > 0.0) { col = rudHaze(col, wp, cameraPosition, 1.0); float edge = T / sqrt(e2); col = mix(col, rudSky(normalize(vec3(d.x, 0.0, d.z))), smoothstep(0.30, 0.97, edge) * smoothstep(0.30, 0.97, edge) * uBlue); } // the haze of the town; and whatever that is: at the horizon ground and sky are one
  if (BLUE < 1.0) { S = airSeen(D, c).rgb * uSunE; float a = 1.0 - BLUE; col = col * (1.0 - a * (1.0 - exp(-TAU * airMass(cv) * uEye.z * haze))) + (S * haze + AIRGLOW * (0.10 * smoothstep(0.0, -0.22, mu) * min(1.0, 0.10 / max(cv, 0.02)))) * a; } // the air of the whole Earth: what the town's things get as uVeil
  if (over && uFall < 1.29) { // ── clouds: the map says where, the tile says what they look like ──
    float map = textureGrad(tCloud, cu, cx, cy).r, v = map - thin, z; if (v > 0.012) {
      vec4 b = cubeTile(tBillow, m, mx, my, flat_, vec2(1.45), z); float thinly = 4.0 * v * (1.0 - v), r = v + (b.r - 0.52) * 1.05 * thinly, body = smoothstep(0.05, 0.70, r); // a thin deck comes apart into lumps, a thick one stays whole
      float ms = dot(m, uSun); bool dusky = ms < -0.07; vec3 CL = dusky ? MOONLIGHT * smoothstep(-0.07, -0.22, ms) : uSunE; float mc = dusky ? dot(m, uNight.xyz) : ms, low = sqrt(max(1.0 - mc * mc, 0.0)), wall = (textureGrad(tCloud, cu + along * 0.0040, cx * 2.0, cy * 2.0).r - map) * 0.80 + rise_ * 0.62, top = smoothstep(0.24, 0.70, b.r); // what stands between here and the sun; hills and valleys of the deck, or a thick one is white paint
      float lit = clamp(mc - wall * (0.30 + 0.70 * low) * smoothstep(-0.05, 0.12, mc), 0.0, 1.12); vec3 cs = exp(-TAU * 0.22 * airMass(mc + 0.055)) * smoothstep(-0.066, -0.02, mc) * CL;
      vec3 white = 1.12 * (cs * lit / PI * (0.62 + 0.50 * body) * (0.58 + 0.42 * top) + uSunE * vec3(0.032, 0.042, 0.058) * smoothstep(-0.14, 0.40, ms) + MOONLIGHT * 0.05 * smoothstep(0.02, -0.22, ms)); if (FULL && dusky) white += lightning(m, cu) * body * smoothstep(0.3, 0.8, v); float slant = 1.0 / max(-dot(m, D), 0.06);
      white = white * exp(-TAU * 0.28 * airMass(-dot(m, D))) + S * mix(0.34, 0.85, smoothstep(3.0, 14.0, slant)); col = mix(col, white, 1.0 - pow(1.0 - body, 1.2 * sqrt(min(slant, 4.0))));
    }
  }
  gl_FragColor = vec4(mix(beyond, col, cover), vLid > 0.5 ? uLid.y * cover : mix(sky_, 1.0, cover));
}`;

/** The Moon as it always hangs there: middle of its picture to the edge of the visible half, texels. */
export const DISC = [0.6964, 90] as const;
/** Metres: whatever is closer than this belongs to the ship; and so far from its middle, in every direction, a town may reach. */
const LID = 260, HALF = 2_300;
export function makeEarth(maps: Maps, air: THREE.Texture, moon: THREE.Texture) {
  const v3 = () => ({ value: new THREE.Vector3() }), v4 = () => ({ value: new THREE.Vector4() }), m3 = () => ({ value: new THREE.Matrix3() }), v2 = () => ({ value: new THREE.Vector2(0.6, 0.8) }), tex = (t: THREE.Texture) => ({ value: t }), [near, mid, wide, old] = [maps.close[2], maps.close[1], maps.close[0], maps.close[3]];
  const u = {
    ...LIGHT, uUnproject: { value: new THREE.Matrix4() }, uToBall: m3(), uUp: v3(), uSun: v3(), uSunFlat: v3(), uSunE: { value: new THREE.Vector3(5.2, 5.0, 4.7) }, uSkyUp: v3(), uMoon: v4(), uNight: v4(), uDrift: { value: 0 }, uMoonX: v3(), uMoonY: v3(), uDisc: { value: new THREE.Vector2(...DISC) }, uEye: v4(), uCity: { value: 0 }, uBlue: { value: 0 }, uStars: { value: 1 }, uGrain: { value: 0.8 }, uDusk: { value: 0.03 }, uLid: v3(), uPatch: { value: new THREE.Vector4(-1, -1, 1, 1) }, uFall: { value: 0 }, uAim: v4(), uOn: v4(),
    tDay: tex(maps.day.tex), tFacts: tex(maps.facts.tex), tCloud: tex(maps.cloud.tex), tBillow: tex(maps.billow.tex), tLand: tex(maps.ground.tex), tAir: tex(air), tMoon: tex(moon), tNear: tex(near.sheet.tex), tMid: tex(mid.sheet.tex), tWide: tex(wide.sheet.tex), tOld: tex(old.sheet.tex),
    uNear: { value: near.map }, uMid: { value: mid.map }, uWide: { value: wide.map }, uOld: { value: old.map }, uQ: v3(), uQo: v3(), uAxes: m3(), uAxesO: m3(), uLat: v2(), uLatO: v2(),
  };
  // Drawn after the sky's dome, which is in the list of transparent things too; the lid, a patch of the same thing at another depth, after everything. One state of blending for both: a Mac compiles another one like another program. What alpha there is stays as it is (encode.ts).
  const mat = new THREE.ShaderMaterial({ name: 'earth', uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false }), lid = u.uLid.value, patch = u.uPatch.value, v = new THREE.Vector4(), m4 = new THREE.Matrix4(); mat.userData.plain = 0.5;
  const make = (g: THREE.BufferGeometry, order: number, name: string): THREE.Mesh => { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order; m.name = name; return m; }, mesh = make(triangle(), -999, 'earth'), over = make(square(1), 999, 'earth over the town'); over.visible = false;
  /**
   * How much of the town shows, 0..1. Its houses stand on their own spot of the picture from any height (eye.ts), but from two hundred kilometres up a house is smaller than a pixel, and the photograph is what the eye knows. So there the
   * photograph lies over the town like a lid, everything nearer than LID metres (the ship) excepted, and thins out on the way down. Only where the town is on the screen: elsewhere it would be the same picture twice.
   */
  const uncover = (show: number, camera: THREE.PerspectiveCamera, sky: boolean): void => {
    const P = camera.projectionMatrix.elements; lid.set(Math.min(1, P[14] / LID - P[10]), 1 - show, sky ? 1 : 0); over.visible = show > 0 && show < 1; if (!over.visible) return;
    m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
    for (let i = 0; i < 8; i++) { v.set(i & 1 ? HALF : -HALF, i & 4 ? 420 : -20, i & 2 ? HALF : -HALF, 1).applyMatrix4(m4); if (v.w < camera.near) { x0 = y0 = -1; x1 = y1 = 1; break; } const x = v.x / v.w, y = v.y / v.w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    patch.set(Math.max(-1, x0), Math.max(-1, y0), Math.min(1, x1), Math.min(1, y1)); over.visible = x0 < 1 && y0 < 1 && x1 > -1 && y1 > -1;
  };
  return { mesh, over, u, uncover };
}
/** Two triangles, no index, so that both meshes are one pipeline. */
const square = (z: number): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, z, 1, -1, z, 1, 1, z, -1, -1, z, 1, 1, z, -1, 1, z]), 3)); return g; };
