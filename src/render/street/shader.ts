/**
 * Everything that stands in the street comes out of one store: the vertex shader fetches its own triangles. One instance = one cluster of 64 triangles
 * of any model, placed by any object, so a draw call can hold a tree, a hydrant and a donut. That is why this package needs two calls for a whole city
 * instead of one per model and level of detail, and three programs instead of a dozen:
 *   street        solid things
 *   street leaf   everything cut out (alpha to coverage): leaves, tree pictures for the distance, wires, water, papers, chain-link, glass
 *   street depth  what both look like to the sun
 * An object is four texels: T0 position, scale. T1 rotation (or a direction, see modes). T2 tint, seed. T3 cut height (+ keeps what is above, - what is below), damage, switch, ground.
 */
import * as THREE from 'three';
import { GROW_GLSL } from '../land/grow.ts';
import { rudDepth, rudMaterial } from '../light/index.ts';

/** Objects above this number live in the small texture that is sent to the graphics card every frame. */
export const DYN = 0xfc00;
/** How a cluster moves. */
export const MODE = { rigid: 0, tree: 1, tube: 2, swarm: 3, jet: 4, cloth: 5, spin: 6, wire: 7, picture: 255 } as const;
/** Numbers of `kind` in the palette; the first twelve come from tools/street/geo.py. */
const K = { tint: 1, lamp: 2, red: 3, green2: 8, beacon: 9, screen: 10, glass: 11, mesh: 12, hull: 13, eye: 14, ring: 15, leaf: 16, bloom: 17, fur: 18, fly: 19, water: 20, wire: 21 } as const;

const VERTEX = /* glsl */ `
precision highp int; precision highp usampler2D;
uniform usampler2D tVert, tTri; uniform sampler2D tObj, tDyn, tPal; uniform vec3 uEye; uniform vec4 uLod, uWind, uImp[8], uBlast[4]; uniform vec2 uPush[4]; uniform float uTime, uQuake, uPixel; uniform vec3 uSeen; uniform vec2 uSpan;
attribute uvec2 aPart;
varying vec3 vW, vN, vL, vO; varying vec4 vU; flat varying vec4 vC, vM, vT, vS; varying vec4 vV;
#define KIND(k) (abs(kind - float(k)) < 0.5)
vec4 obj(int id, int k) { if (id >= ${DYN}) { int i = (id - ${DYN}) * 4 + k; return texelFetch(tDyn, ivec2(i & 1023, i >> 10), 0); } int i = id * 4 + k; return texelFetch(tObj, ivec2(i & 1023, i >> 10), 0); }
vec3 turn(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 octa(vec2 e) { e = e * 2.0 - 1.0; vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y)); float t = max(-n.z, 0.0); n.xy += vec2(n.x >= 0.0 ? -t : t, n.y >= 0.0 ? -t : t); return normalize(n); }
float r1(float n) { return fract(sin(n * 91.345 + 1.7) * 47453.5453); }
/** Pressure waves of the last explosions: a push that arrives with the sound and swings out. */
vec3 blast(vec3 p) { vec3 s = vec3(0.0); for (int i = 0; i < 4; i++) { float pw = uPush[i].x; if (pw <= 0.0) continue; vec3 d = p - uBlast[i].xyz; float l = length(d) + 1.0, t = uBlast[i].w - l / 340.0; if (t > 0.0 && t < 4.0) s += d / l * pw / (1.0 + l * 0.05) * exp(-t * 1.7) * sin(min(t * 9.0, 1.57) + max(t - 0.17, 0.0) * 6.0); } return s; }
${GROW_GLSL}
/** Nothing that grows stands between the lens and the wreck, nor right in front of the lens: 0 = in the way, 1 = not. In the plan the view is a triangle, from the eye to nose and tail. (uSeen: the middle of the wreck; y = how much this counts now. uSpan: from there to its nose) */
float across(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
float room(vec3 at) {
  vec2 e = at.xz - uEye.xz, a = uSeen.xz - uSpan - uEye.xz, b = uSeen.xz + uSpan - uEye.xz, c = b - a; float t = across(a, b), d = min(length(e - a * clamp(dot(e, a) / max(dot(a, a), 1.0), 0.0, 0.94)), length(e - b * clamp(dot(e, b) / max(dot(b, b), 1.0), 0.0, 0.94)));
  if (across(a, e) * t > 0.0 && across(e, b) * t > 0.0 && across(e - a, c) * across(-a, c) > 0.0) d = 0.0;
  return 1.0 - uSeen.y * (1.0 - smoothstep(3.2, 4.4, d)) * smoothstep(19.0, 17.0, uEye.y - at.y);
}
void away() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
void main() {
  int id = int(aPart.x >> 16), bits = int(aPart.y & 255u), mode = bits & 15, lod = bits >> 4; vec4 T0 = obj(id, 0), T1 = obj(id, 1), T2 = obj(id, 2), T3 = obj(id, 3); vT = T2; vS = vec4(T3.xyz, float(lod)); vV = vec4(0.0); vO = vec3(0.0, 1.0, 0.0); vL = vec3(0.0); vN = vO; vU = vec4(0.0); vC = vM = vec4(0.0); vW = T0.xyz; if (!rudThere(T0.xz)) { away(); return; } vec3 g = blast(T0.xyz);
#ifdef DEPTH
  vec3 V = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
#endif
#ifndef SOLID
  if (bits == 254) { away(); return; } // this one has been knocked over
  if (bits == 255) { // a tree far away: a picture of it, taken from the nearest of 8 x 4 sides
    int sp = int(T3.z + 0.5); vec4 im = uImp[sp]; vec3 c = T0.xyz + vec3(0.0, im.z * T0.w, 0.0), e = uEye - c; float d = length(e), k = smoothstep(uLod.z, 0.5 * (uLod.z + uLod.w), d); if (k <= 0.0) { away(); return; }
#ifndef DEPTH
    vec3 V = e / d;
#endif
    vec3 X = normalize(vec3(V.z, 0.0, -V.x) + vec3(1e-5, 0.0, 0.0)), U = cross(V, X); float a = fract((atan(V.x, V.z) - 2.0 * atan(T1.y, T1.w)) / 6.2831853) * 8.0, el = degrees(asin(clamp(V.y, -1.0, 1.0))); int row = el < 12.0 ? 0 : el < 37.0 ? 1 : el < 65.0 ? 2 : 3; float er = radians(row == 0 ? 0.0 : row == 1 ? 24.0 : row == 2 ? 50.0 : 80.0);
    int q = int(position.y + 0.5) + (position.x > 0.5 && position.y > 0.5 ? 1 : 0); vec2 o = vec2(q == 1 || q == 2 ? 1.0 : -1.0, q > 1 ? 1.0 : -1.0), h = vec2(im.x, im.y * cos(er) + im.x * sin(er)) * (32.0 / 30.0) * T0.w;
    vW = c + X * o.x * h.x + U * o.y * h.y; vec2 at = vec2(1024 + (sp & 1) * 512, (sp >> 1) * 256 + row * 64) + vec2(o.x * 0.5 + 0.5, 0.5 - o.y * 0.5) * 64.0; vU = vec4(at.x + 64.0 * float(int(a) & 7), at.y, 0.60 + 0.38 * o.y, k); vV = vec4(at.x + 64.0 * float((int(a) + 1) & 7), at.y, smoothstep(0.25, 0.75, fract(a)), 1.0);
    vN = normalize(X * o.x * 0.95 + U * o.y * 0.55 + V * 0.55 + vec3(0.0, 0.35, 0.0)); vC = vec4(1.0, 1.0, 1.0, 0.62); vM = vec4(0.0, 99.0, sp == 7 ? ${K.bloom}.0 : ${K.leaf}.0, 5.0); vW.xz += g.xz * smoothstep(-1.0, 1.0, o.y) * T0.w; vL = vec3(o, h.x); vO = V;
#ifdef DEPTH
    vW -= V * h.x * 0.8; // the shadow comes from the far side of the crown: from its middle a flat picture would shade one half of itself, along a straight line
#endif
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); return;
  }
#endif
  int ti = int(aPart.x & 65535u) * 64 + int(position.x + 0.5); uvec4 tr = texelFetch(tTri, ivec2(ti & 1023, ti >> 10), 0); int vi = int(aPart.y >> 8) + int(position.y < 0.5 ? tr.x : position.y < 1.5 ? tr.y : tr.z); uvec4 v = texelFetch(tVert, ivec2(vi & 1023, vi >> 10), 0);
  vec3 p = vec3(float(int(v.x << 16) >> 16), float(int(v.x) >> 16), float(int(v.y << 16) >> 16)) * 0.001, n = octa(vec2(float((v.y >> 16) & 255u), float(v.y >> 24)) / 255.0); vec2 uv = vec2(float(int(v.z << 16) >> 16), float(int(v.z) >> 16)) / 2048.0; vec4 w = vec4(uvec4(v.w, v.w >> 8, v.w >> 16, v.w >> 24) & 255u) / 255.0; // w: shade, edge, sway, number of its own
  vC = texelFetch(tPal, ivec2(0, int(tr.w)), 0); vM = texelFetch(tPal, ivec2(1, int(tr.w)), 0); vL = p; vO = n; float kind = vM.z; vU = vec4(uv, w.x, 1.0); vV = w;
#ifndef SOLID
  if (mode == ${MODE.swarm}) { // T1 speed, how many; T3 start, spread, sort (0 leaves, 1 papers, 2 petals, 3 papers that never stop), ground
    float q = w.w, s = r1(q * 7.0 + T2.w * 13.0), t = uTime - T3.x, sort = T3.z, size = sort < 0.5 ? 0.085 : sort < 1.5 ? 0.15 : sort < 2.5 ? 0.03 : 0.15; if (t < 0.0 || q > T1.w) { away(); return; } vec3 c, ax = n; float spin, lie = 0.0;
    if (sort < 2.5) { // thrown up, slowed by the air at once, then floating down
      float dr = 1.1 + 1.6 * s, e = (1.0 - exp(-dr * t)) / dr, vt = (sort < 0.5 ? 1.5 : 0.95) * (0.7 + 0.6 * s); vec3 go = T1.xyz * (0.35 + 0.65 * s) + p * (2.0 + 3.0 * s) * sqrt(length(T1.xyz) + 1.0); c = T0.xyz + p * T3.y + go * e; c.y -= vt * (t - e); c.xz += uWind.xy * (0.8 * t) * (0.5 + s) + vec2(sin(t * 2.1 + q * 40.0), cos(t * 1.7 + q * 30.0)) * 0.5 * min(t, 1.0); float hit = T3.w + 0.015 + 0.02 * s; if (c.y < hit) { float over = min((hit - c.y) / vt, t); c.y = hit; c.xz -= uWind.xy * 0.8 * over * (0.5 + s); lie = 1.0; } spin = (lie > 0.5 ? q * 40.0 : t * (3.0 + 6.0 * s) + q * 40.0); vU.w = 1.0 - smoothstep(14.0, 22.0, t + 5.0 * s);
    } else { // sheets that wander along the street: slide, lift, turn over, lie down again
      float per = 9.0 + 14.0 * s, u = uTime / per + q * 7.0, k = floor(u), f = u - k, go = smoothstep(0.35, 0.95, f); vec2 dir = uWind.xy, a = vec2(r1(k * 0.13 + q), r1(k * 0.37 + q * 3.0)) - 0.5; vec2 st = T0.xz + p.xz * T3.y + (vec2(r1(q * 5.0), r1(q * 9.0)) - 0.5) * T3.y; float walk = mod(k + go, 5.0) - 2.5; c = vec3(st.x, T3.w + 0.02, st.y); c.xz += dir * walk * 3.2 + a * 0.6 * go; float up = sin(3.14159 * clamp((f - 0.35) / 0.6, 0.0, 1.0)); c.y += up * up * (0.25 + 1.1 * s * uWind.z); spin = q * 40.0 + (k + go) * 6.2831853 * floor(1.0 + 2.0 * s); lie = 1.0 - step(0.01, up); }
    if (lie > 0.5) ax = vec3(0.0, 1.0, 0.0); vec3 X = normalize(cross(ax, vec3(0.3, 0.9, 0.31))), Y = cross(ax, X); float cs = cos(spin), sn = sin(spin); vec3 A = X * cs + Y * sn, B = Y * cs - X * sn; if (lie < 0.5) { float b = spin * 0.7; B = B * cos(b) + ax * sin(b); } vec2 o = (vec2(w.y, w.z) - 0.5) * 2.0 * size * T0.w * (sort < 1.5 ? vec2(0.86, 1.0) : vec2(1.0)); vW = c + A * o.x + B * o.y; vN = normalize(cross(A, B)); vL = vec3(0.0); vV.z = q; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); return; }
  if (mode == ${MODE.jet}) { // a broken main: 32 strips, half of them the column, half the rain it turns into. T1.w pressure 0..1, T3.w ground
    float i = p.x, H = 7.5 * T1.w * (0.92 + 0.08 * sin(uTime * 3.1 + T2.w * 9.0)); if (T1.w < 0.02) { away(); return; } vL = vec3(step(0.36, i), w.y, w.z); vec3 c; vec2 o = vec2(w.y - 0.5, 0.5 - w.z); vec3 E = uEye - T0.xyz, X = normalize(vec3(E.z, 0.0, -E.x) + 1e-5); float a = p.y * 6.2831853, u;
    if (i < 0.36) { u = i / 0.36; float h = H * (1.0 - w.z); c = T0.xyz + vec3(cos(a), 0.0, sin(a)) * (0.03 + 0.05 * h) + vec3(sin(uTime * 7.0 + a) * 0.02, h, cos(uTime * 6.0 + a) * 0.02) * vec3(h, 1.0, h); vW = c + X * o.x * (0.16 + 0.17 * h) * (0.8 + 0.5 * p.z); vV.z = uTime * 2.4 + p.z; vU.w = (0.95 - 0.25 * h / max(H, 0.1)); }
    else { float t = fract(uTime * (0.42 + 0.12 * p.z) + p.z * 9.0) * 1.55; vec2 out_ = vec2(cos(a), sin(a)) * (0.7 + 1.5 * p.z) + uWind.xy * 0.5; c = T0.xyz + vec3(out_.x * t, H * (0.80 + 0.2 * p.z) + 1.2 * t - 4.9 * t * t, out_.y * t); float s = 0.65 + 0.95 * t; vW = c + X * o.x * s * 1.4 + vec3(0.0, o.y * s * 2.1, 0.0); vW.y = max(vW.y, T3.w + 0.02); vV.z = -uTime * 1.6 + p.z * 5.0; vU.w = 0.8 * smoothstep(0.0, 0.15, t) * smoothstep(1.55, 0.9, t); if (c.y < T3.w) vU.w = 0.0; }
    vN = normalize(E / length(E) + vec3(0.0, 0.6, 0.0)); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); return; }
  if (mode == ${MODE.wire}) { // T1 = from here to there, w sag; p = share of the way, height, side
    vec3 d = T1.xyz, S = normalize(vec3(-d.z, 0.0, d.x)); float t = p.x, sw = sin(uTime * 1.1 + T2.w * 9.0 + p.z * 2.0) * 0.05 * uWind.z; vec3 c = T0.xyz + d * t + S * (p.z + sw * 4.0 * t * (1.0 - t)) + vec3(0.0, p.y - T1.w * 4.0 * t * (1.0 - t), 0.0); c.xz += g.xz * 2.4 * t * (1.0 - t); vec3 e = uEye - c; float l = length(e), real = 0.011, wide = max(real, l * uPixel * 0.75); vec3 X = normalize(cross(d, e)); vW = c + X * (w.y - 0.5) * 2.0 * wide; vN = normalize(e / l + vec3(0.0, 0.5, 0.0)); vU.w = real / wide; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); return; }
#endif
  float cut = T3.x, dmg = T3.y;
  if (cut != 0.0) { float a = atan(p.x, p.z), h = abs(cut) + 0.045 * sin(a * 3.0 + T2.w * 20.0) + 0.02 * sin(a * 7.0); if (cut > 0.0 ? p.y < h : p.y > h) { p.y = h; float r = length(p.xz); p.xz *= min(1.0, 0.13 / max(r, 1e-4)); vV.x = 2.0; vL.y = h; } }
  if (mode == ${MODE.tube}) { float h = max(p.y - 0.7, 0.0), on = T3.z, t = uTime * 1.25 + T2.w * 40.0; vec2 A = vec2(sin(t * 2.3 - h * 0.75) + 0.6 * sin(t * 3.7 - h * 1.3 + 1.0), cos(t * 1.9 - h * 0.7 + T2.w * 9.0) + 0.5 * sin(t * 4.1 - h * 1.1)); float am = 0.17 * h * smoothstep(0.0, 3.0, h) * on; p.xz += A * am; p.y -= am * am * 0.10 + h * (1.0 - on) * 0.93; p.x += (sin(h * 5.0) * 0.4 + p.x * 0.5) * (1.0 - on) * min(h, 1.0); n = normalize(n + vec3(0.0, dot(A, n.xz) * -0.25, 0.0)); if (h > 2.9 && abs(p.x - A.x * am) > 0.25) p.y += sin(t * 9.0 + sign(p.x) * 1.5) * 0.35 * (abs(p.x - A.x * am) - 0.25) * on; }
  if (mode == ${MODE.spin}) { float a = T3.y * uTime + T2.w * 6.28, c = cos(a), s = sin(a); mat2 M = mat2(c, -s, s, c); p.xz = M * p.xz; n.xz = M * n.xz; dmg = 0.0; }
  if (mode == ${MODE.cloth}) { float s = w.z, z = p.z, t = uTime * 6.5 + T2.w * 7.0; p.x += s * (0.75 * sin(z * 0.55 - t) + 0.30 * sin(z * 1.25 - t * 1.6 + p.y * 0.5)); p.y += s * 0.22 * sin(z * 0.4 - t * 0.8) - s * s * 0.6; n = normalize(n + vec3(0.0, 0.0, -sign(n.x) * s * (0.41 * cos(z * 0.55 - t) + 0.37 * cos(z * 1.25 - t * 1.6)))); dmg = 0.0; }
  if (mode == ${MODE.rigid} && dmg > 0.0) { vec3 q = p + T2.w * 10.0; p += dmg * (0.03 + 0.10 * min(length(p), 1.0)) * vec3(sin(q.y * 5.0 + q.z * 3.0), 0.7 * sin(q.x * 4.0 + q.z * 5.0), sin(q.y * 4.0 + q.x * 5.0)); n = normalize(n + dmg * 0.35 * vec3(cos(q.y * 5.0 + q.z * 3.0), cos(q.x * 4.0), cos(q.y * 4.0 + q.x * 5.0))); }
  vec3 wp = turn(p * T0.w, T1), N = turn(n, T1); vN = N;
#ifndef DEPTH
  float lies = 1.0 - turn(vec3(0.0, 1.0, 0.0), T1).y; vU.z = mix(vU.z, max(vU.z, 0.6), smoothstep(0.15, 0.6, lies)); // whoever has been knocked over shows the side he stood on: it was in the dark only while he did
  if (mode == ${MODE.rigid} && lies > 0.15 && distance(uEye, T0.xyz) < 2.2) { away(); return; } // and he does not hang before the lens
#endif
#ifndef SOLID
  if (mode == ${MODE.rigid} && KIND(${K.leaf})) wp += (N * sin(uTime * (2.7 + 2.7 * w.w) + w.w * 44.0) * 0.022 + vec3(uWind.x, 0.0, uWind.y) * (0.6 + sin(dot(T0.xz, uWind.xy) * 0.09 - uTime * 1.6)) * 0.05) * w.y * (0.3 + uWind.z) * min(p.y * 1.5, 1.0); // hedges and bushes only shiver
#endif
  if (mode == ${MODE.tree}) {
    float s = w.z, live = 1.0 - min(dmg, 1.0), gust = 0.55 + 0.35 * sin(dot(T0.xz, uWind.xy) * 0.045 - uTime * 1.05) + 0.25 * sin(uTime * 0.47 + T2.w * 6.28), H = T0.w; wp.xz += uWind.xy * uWind.z * live * (gust * 0.30 + 0.07 * sin(uTime * (1.5 + T2.w) + T2.w * 40.0)) * s * s * H * 2.0; g *= live; wp.xz += g.xz * s * H; wp.y -= length(g.xz) * s * 0.25;
#ifndef SOLID
    if (dmg > 0.0 && dmg < 0.5 && w.w < dmg * 1.9) { away(); return; } // burnt off
    if (KIND(${K.leaf}) || KIND(${K.bloom})) { float f = w.y * (0.35 + 0.65 * gust) * (0.35 + uWind.z); wp += (N * sin(uTime * (3.1 + 2.7 * w.w) + w.w * 44.0) + vec3(0.6, 0.2, -0.5) * sin(uTime * (2.2 + 1.9 * w.w) + w.w * 91.0)) * 0.035 * f * H; }
#endif
    wp.xz += uQuake * vec2(sin(uTime * 21.0 + T2.w * 9.0), cos(uTime * 17.0)) * s * 0.35; if (dmg > 0.5) wp.y = max(wp.y, T3.w - T0.y + 0.03 + 0.25 * w.w * w.w);
#ifndef DEPTH
    float seen = room(dmg > 0.5 ? T0.xyz + turn(vec3(0.0, 0.6 * T0.w, 0.0), T1) : T0.xyz); // one that has been felled lies where its crown is
#ifdef SOLID
    if (seen < 0.05) { away(); return; } // a trunk goes with the last of its crown
#else
    if (seen < 1.0 && w.w >= seen * seen) { away(); return; } // a crown opens by whole twigs, one after the other: half of every pixel would be a pale ghost, and stripes where the picture is enlarged
#endif
#endif
    float d = distance(uEye, T0.xyz + vec3(0.0, 4.0, 0.0)), m = 0.5 * (uLod.x + uLod.y); // one version is whole before the other begins to go: half of each would be a tree one can look through
    vU.w = dmg > 0.5 ? 1.0 : (lod == 0 ? 1.0 - smoothstep(m, uLod.y, d) : smoothstep(uLod.x, m, d)) * (1.0 - smoothstep(0.5 * (uLod.z + uLod.w), uLod.w, d));
#ifdef DEPTH
    vU.w = 1.0; // the shadow takes one version of a tree, whole
#endif
  } else if (T3.w > -900.0 && mode == ${MODE.rigid} && cut <= 0.0 && dmg == 0.0) wp.xz += uQuake * vec2(sin(uTime * 23.0 + T2.w * 9.0), cos(uTime * 19.0 + T2.w * 7.0)) * p.y * 0.012;
  vW = T0.xyz + wp;
#ifdef DEPTH
  if (vM.y > 90.0 && !KIND(${K.mesh})) vW -= V * 0.10; // leaves shade each other through the map, not themselves
#else
  if (vM.y > 90.0) vU.w *= smoothstep(1.4, 4.2, distance(uEye, vW)); // a tree that comes flying past the lens opens before it: nobody wants to look at the inside of a crown
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

const COMMON = /* glsl */ `
#define KIND(k) (abs(vM.z - float(k)) < 0.5)
varying vec3 vW, vN, vL, vO; varying vec4 vU; flat varying vec4 vC, vM, vT, vS; varying vec4 vV;
`;
const LEAF_ALPHA = /* glsl */ `
uniform sampler2D tLeaf; uniform float uHard;
/** Phones have the atlas at half its size: everything lies one level higher there. */
float leafLess() { return log2(2048.0 / float(textureSize(tLeaf, 0).x)); }
/** The atlas at the right sharpness. Its own level of detail: at most 3 or 4 steps down, or neighbours run into each other; slanted cards take the middle between their two scales. */
vec4 leafAt(vec2 at, vec2 way, float top) { vec2 a = dFdx(way), b = dFdy(way); float l = clamp(0.25 * log2(max(dot(a, a), 1e-7) * max(dot(b, b), 1e-7)) - 0.35, 0.0, top); vec4 t = textureLod(tLeaf, at / vec2(2048.0, 1024.0), l - leafLess()); t.a *= 1.0 + 0.24 * l; return t; } // smaller pictures of leaves are thinner than they should be: give that back
/** What a card shows. The far version of a tree has fewer cards of twice the size: they show the cluster four times, turned over, so that a leaf stays as large as it was. */
vec4 card() {
  bool pic = vM.w > 4.0; vec2 at = pic ? vU.xy : vU.xy * vec2(256.0, 128.0), way = at;
  if (!pic && vS.w > 0.5 && at.y < 512.0 && at.x < 1024.0) { vec2 c = floor(at / 256.0), l = (at / 256.0 - c) * 2.0, q = step(1.0, l); l = abs(l - 1.0); at = (c + clamp(q.y > 0.5 ? l : l.yx, 0.006, 0.994)) * 256.0; way *= 2.0; }
  return leafAt(at, way, pic ? 3.0 : 4.0);
}
float edge(float a) { return clamp((a - 0.5) / max(fwidth(a), 0.10) + 0.5, 0.0, 1.0); }
float spots(vec2 p) { vec2 i = floor(p), f = p - i; f *= f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(0.0, 1.0, 57.0, 58.0) + mod(i.x, 512.0) + 57.0 * mod(i.y, 512.0)) * 43758.547); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
`;

const SOLID_FRAGMENT = /* glsl */ `${COMMON}
precision mediump sampler2DArray; uniform sampler2DArray tSurf; uniform float uSig[6]; uniform float uTime, uName;
float h1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
void main() {
  vec3 N = normalize(vN), c, base = vC.rgb; float layer = vM.y, rough = vC.a, metal = vM.x, wear = vM.w; vec2 uv, gx, gy; vec3 dx = dFdx(vL), dy = dFdy(vL), an = abs(vO); if (KIND(${K.tint})) base *= vT.rgb;
  if (vV.w < 0.002) { uv = vU.xy; gx = dFdx(uv); gy = dFdy(uv); } else if (an.x > an.y && an.x > an.z) { uv = vec2(vL.z, -vL.y); gx = vec2(dx.z, -dx.y); gy = vec2(dy.z, -dy.y); } else if (an.y > an.z) { uv = vL.zx; gx = dx.zx; gy = dy.zx; } else { uv = vec2(vL.x, -vL.y); gx = vec2(dx.x, -dx.y); gy = vec2(dy.x, -dy.y); }
  if (layer < 7.5) uv += vT.w * 3.7 * step(0.002, vV.w); else if (layer < 8.5 && uv.x > 0.5 && uv.x < 0.793 && uv.y > 0.336 && uv.y < 0.494) uv.y += uName; c = textureGrad(tSurf, vec3(uv, layer), gx, gy).rgb; float lum = dot(c, vec3(0.3, 0.5, 0.2)), px = length(dx) + length(dy);
  vec3 al = base * c * 2.0; if (layer > 7.5) al = c * base; else { float k = wear * smoothstep(0.045, 0.13, c.r - c.b); al = mix(al, c, k); rough = mix(rough, 0.92, k); metal *= 1.0 - k;
    float e = smoothstep(0.80, 1.0, vV.y + (lum - 0.5) * 1.6) * min(wear * 1.4, 1.0) * clamp(1.6 - px * 60.0, 0.0, 1.0); al = mix(al, vec3(0.27, 0.26, 0.25), e * 0.8); rough = mix(rough, 0.45, e); } // where hands and shoes pass, the paint is gone
  float relief = layer < 0.5 ? 0.0004 : layer < 1.5 ? 0.0012 : layer < 2.5 ? 0.0003 : layer < 3.5 ? 0.004 : layer < 4.5 ? 0.003 : layer < 5.5 ? 0.004 : layer < 6.5 ? 0.030 : layer < 7.5 ? 0.030 : 0.0; relief *= clamp(1.5 - px * 14.0, 0.0, 1.0);
  if (relief > 0.0) { vec3 px_ = dFdx(vW), py_ = dFdy(vW), a = cross(py_, N), b = cross(N, px_); float d = dot(px_, a), s = lum * relief; N = normalize(abs(d) * N - sign(d) * (dFdx(s) * a + dFdy(s) * b)); rough = clamp(rough + (0.5 - lum) * 0.25, 0.05, 1.0); }
  float foot = vS.x <= 0.0 && vS.y == 0.0 ? smoothstep(0.0, 0.45, vL.y) : 1.0; al *= mix(0.72, 1.0, foot); al *= 1.0 - 0.45 * clamp(vS.y, 0.0, 1.0) * smoothstep(0.35, 0.65, lum * 0.6 + h1(floor(vL.y * 9.0)) * 0.4); if (vV.x > 1.5) { al = mix(al, vec3(0.45, 0.43, 0.40), 0.6); rough = 0.5; }
  Surf s = rudSurf(al, N); s.rough = rough; s.metal = metal; s.ao = vU.z; float night = uAir.z * vS.z;
  if (KIND(${K.lamp})) s.emit = vec3(1.0, 0.80, 0.52) * 9.0 * smoothstep(0.10, 0.5, uAir.z) * vS.z;
  else if (vM.z > 2.5 && vM.z < 8.5) { int i = int(vM.z + 0.5) - 3, q = i % 3; float on = uSig[i] * vS.z; vec3 k = q == 0 ? vec3(1.0, 0.045, 0.02) : q == 1 ? vec3(1.0, 0.42, 0.03) : vec3(0.05, 0.95, 0.42); float r = length(vL.xy - floor(vL.xy)); s.emit = k * on * (2.6 + 3.0 * uAir.z) * (0.75 + 0.25 * sin(vL.x * 260.0) * sin(vL.y * 260.0) * clamp(1.5 - px * 200.0, 0.0, 1.0)); s.albedo *= 0.35 + 0.65 * on; s.coat = 0.6; }
  else if (KIND(${K.beacon})) s.emit = vC.rgb * vC.rgb * 9.0 * step(0.62, fract(uTime * 0.9 + vT.w * 7.0)) * vS.z;
  else if (KIND(${K.screen})) s.emit = vC.rgb * (1.2 + 2.5 * uAir.z) * vS.z;
  else if (KIND(${K.hull})) { // turned metal in spiral plates
    float r = length(vL.xz), a = atan(vL.x, vL.z), sp = a * 1.7507 + log(max(r, 0.4)) * 2.6 * sign(vL.y), f = abs(fract(sp) - 0.5), fw = fwidth(r) * 1.5 + 1e-4; float seam = smoothstep(0.02 + fw, 0.02, f * 0.571 * r) + smoothstep(0.02 + fw, 0.02, abs(r - 5.6)) + smoothstep(0.02 + fw, 0.02, abs(r - 1.62)); vec3 T = normalize(cross(N, vec3(0.0, 1.0, 0.0) + 1e-3)); N = normalize(N + cross(N, T) * (sin(r * 90.0) + sin(r * 37.0)) * 0.03 * clamp(1.5 - fw * 30.0, 0.0, 1.0)); s.normal = N; s.albedo = vC.rgb * (0.72 + 0.30 * h1(floor(sp + 0.5) + step(5.6, r) * 17.0)) * (1.0 - 0.85 * clamp(seam, 0.0, 1.0)); s.rough = 0.24 + 0.10 * h1(floor(sp + 0.5) * 3.0); s.metal = 1.0; s.ao = 1.0; }
  else if (KIND(${K.eye})) { float r = length(vL.xz) / 1.75, a = atan(vL.x, vL.z); s.albedo = vec3(0.03); s.rough = 0.05; s.emit = vec3(0.72, 0.58, 1.0) * (0.35 + vS.z) * (exp(-r * r * 5.0) * 7.0 + 2.2 * pow(0.5 + 0.5 * cos(a * 9.0 + r * 5.0 - uTime * 0.5), 3.0) * (1.0 - r) * r * 3.0 + 0.3); }
  else if (KIND(${K.ring})) { float s24 = atan(vL.x, vL.z) * 3.8197, id = floor(s24); s.albedo = vec3(0.05); s.emit = vec3(0.86, 0.78, 1.0) * (0.6 + 3.6 * pow(0.5 + 0.5 * sin(id * 0.7854 - uTime * 5.0), 2.0)) * smoothstep(0.46, 0.40, abs(fract(s24) - 0.5)) * (0.3 + vS.z); }
  if (KIND(${K.lamp}) || KIND(${K.beacon})) s.coat = 0.7;
  gl_FragColor = vec4(rudShade(s, vW), 1.0);
}`;

const LEAF_FRAGMENT = /* glsl */ `${COMMON}${LEAF_ALPHA}
uniform float uTime;
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW), at = vW; float a = 1.0; vec4 t = vec4(1.0); Surf s;
  if (KIND(${K.wire})) { s = rudSurf(vec3(0.03), N); s.rough = 0.6; a = vU.w; }
  else if (KIND(${K.glass})) { s = rudSurf(vec3(0.02, 0.026, 0.026), faceforward(N, -V, N)); s.rough = 0.05; s.coat = 0.0; float f = pow(1.0 - abs(dot(N, V)), 5.0); a = 0.20 + 0.75 * f; }
  else if (KIND(${K.mesh})) { vec2 q = vU.xy * 2.0, gx = dFdx(q) * 256.0, gy = dFdy(q) * 256.0; float l = clamp(0.25 * log2(max(dot(gx, gx), 1e-7) * max(dot(gy, gy), 1e-7)), 0.0, 5.0); t = textureLod(tLeaf, (vec2(256.0, 768.0) + clamp(fract(q), 0.004, 0.996) * 256.0) / vec2(2048.0, 1024.0), min(l, 4.0) - leafLess()); a = l > 2.0 ? mix(t.a, 0.24, clamp(l - 2.0, 0.0, 1.0)) : t.a; s = rudSurf(t.rgb, faceforward(N, -V, N)); s.rough = 0.45; s.metal = 0.5; }
  else if (KIND(${K.water})) { // threads and drops with nothing between them, thick in the middle and torn at the edges. vL: is it the rain?, across, down
    vec2 e = vL.yz * 2.0 - 1.0; bool rain = vL.x > 0.5; vec2 g = rain ? vec2(vL.y * 26.0 + floor(vV.z) * 7.0, vL.z * 7.0 + vV.z * 1.6) : vec2(vL.y * 9.0, vL.z * 9.0 + vV.z * 2.0);
    float thread = 0.6 * spots(g) + 0.4 * spots(g * vec2(2.7, 2.3) + 5.0), thick = rain ? 0.86 * sqrt(max(1.0 - dot(e, e), 0.0)) : (1.0 - e.x * e.x) * (0.62 + 0.75 * vL.z) * smoothstep(0.0, 0.22, vL.z);
    a = (rain ? smoothstep(0.30, 0.86, thick * (0.10 + 1.25 * thread)) * 0.85 : smoothstep(0.34, 0.70, thick * (0.18 + 1.25 * thread))) * vU.w; s = rudSurf(vec3(0.66, 0.80, 0.92) * (0.72 + 0.45 * thread), N); s.rough = 0.35; if (dot(N, uSunDir) < 0.0) s.normal = -N; }
  else {
    float lit = dot(N, uSunDir); vec3 al; t = card(); a = vU.w; bool pic = vM.w > 4.0;
    if (pic) { vec4 w = leafAt(vV.xy, vV.xy, 3.0); vec3 c = mix(t.rgb * t.a, w.rgb * w.a, vV.z); t.a = mix(t.a, w.a, vV.z); t.rgb = c / max(t.a, 1e-3); at += vO * vL.z * 0.8 * sqrt(max(0.0, 1.0 - dot(vL.xy, vL.xy))); } // a picture: two neighbouring sides, blended
    else a *= smoothstep(0.22, 0.34, abs(dot(normalize(cross(dFdx(vW), dFdy(vW))), V))); // a card seen from the side is only a bundle of lines: leave it out
    a *= edge(t.a); al = t.rgb * vT.rgb; s = rudSurf(al, N); s.rough = 0.8; s.ao = 0.70 + 1.05 * vU.z;
    if (pic) s.albedo = al * (KIND(${K.bloom}) ? vec3(1.0) : mix(vec3(0.80, 0.86, 0.42), vec3(0.52, 0.59, 0.78), smoothstep(0.0, 0.5, lit))); // a whole crown lets no light through, only its rim glows
    else if (KIND(${K.leaf})) { if (lit < 0.0) { s.normal = -N; s.albedo = al * vec3(0.95, 1.0, 0.45); } else s.albedo = al * vec3(0.60, 0.68, 0.90); s.normal = normalize(s.normal + vec3(0.0, 0.3, 0.0)); } // light comes through a leaf warmer and greener than it goes back, and the sky from both sides
    else if (KIND(${K.bloom})) { if (lit < 0.0) { s.normal = -N; s.albedo = al * vec3(0.85, 0.66, 0.68); s.rough = 0.9; } }
    else if (KIND(${K.fly})) { if (!gl_FrontFacing) s.normal = -N; }
  }
  if (a < mix(0.04, 0.5, uHard)) discard; gl_FragColor = vec4(rudShade(s, at), a);
}`;
const DEPTH_FRAGMENT = /* glsl */ `${COMMON}${LEAF_ALPHA}
void main() { if (vM.y > 90.0) { if (KIND(${K.wire}) || KIND(${K.glass}) || KIND(${K.water}) || KIND(${K.fly})) discard; if (KIND(${K.mesh})) { vec2 q = abs(fract(vec2(vU.x + vU.y, vU.x - vU.y) * 10.0) - 0.5); if (max(q.x, q.y) < 0.40) discard; } else { if (card().a * vU.w < 0.45) discard; } } gl_FragColor = vec4(1.0); }`;

type U = Record<string, THREE.IUniform>;
/** Alpha in the picture says how mirror-like the ground is; the coverage of a leaf must not end up there. So: colours as they are, the larger alpha of the two. */
const KEEP = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendEquation: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation } as const;
export function materials(uniforms: U): { solid: THREE.ShaderMaterial; leaf: THREE.ShaderMaterial; depth: THREE.ShaderMaterial } {
  return {
    solid: rudMaterial({ name: 'street things', vertex: `#define SOLID\n${VERTEX}`, fragment: SOLID_FRAGMENT, uniforms }),
    leaf: rudMaterial({ name: 'street leaf', vertex: VERTEX, fragment: LEAF_FRAGMENT, uniforms, rest: { side: THREE.DoubleSide, alphaToCoverage: true, ...KEEP } }),
    depth: rudDepth('street depth', `#define DEPTH\n${VERTEX}`, uniforms, DEPTH_FRAGMENT),
  };
}
