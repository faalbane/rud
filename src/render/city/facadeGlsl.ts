/** GLSL for the building cells: every pattern is analytically box-filtered by its pixel footprint, so nothing shimmers from 2 km. */

/** Cell state lookup and collapse transforms, shared by cells and kit (vertex stage). */
export const STATE_GLSL = /* glsl */ `
uniform highp sampler2D uCell; uniform highp sampler2D uXf;
#define SLOT_DEAD 255
/** r: 0 standing, 1..254 cluster slot, 255 gone · g: sides whose neighbour was destroyed · b: damage */
ivec4 cellState(int c) { return ivec4(texelFetch(uCell, ivec2(c & 127, c >> 7), 0) * 255.0 + 0.5); }
void slotXf(int slot, inout vec3 p, inout vec3 n) {
  if (slot < 1 || slot > 254) return;
  vec4 a = texelFetch(uXf, ivec2(0, slot), 0), b = texelFetch(uXf, ivec2(1, slot), 0), c = texelFetch(uXf, ivec2(2, slot), 0), h = vec4(p, 1.0);
  p = vec3(dot(a, h), dot(b, h), dot(c, h)); n = vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n));
}
/** Half boxes carry +x +y +z only; the vertex shader turns each to whichever side faces the camera (180° about a tangent keeps the winding). */
void flipBox(inout vec3 p, inout vec3 n) { p *= abs(n.x) > 0.5 ? vec3(-1.0, -1.0, 1.0) : abs(n.y) > 0.5 ? vec3(1.0, -1.0, -1.0) : vec3(-1.0, 1.0, -1.0); n = -n; }
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
uint ihash(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; return x ^ (x >> 16); }
float hh(int a, int b, int c) { return float(ihash(uint(a) * 73856093u ^ uint(b) * 19349663u ^ uint(c) * 83492791u) & 0xffffffu) / 16777215.0; }
`;

export const CELL_VERT_PARS = /* glsl */ `
${STATE_GLSL}
attribute uvec4 aCell; attribute float aFace;
attribute vec3 cPos; attribute vec4 cQuat; attribute vec3 cHalf;
uniform highp sampler2D uStruct; uniform float uChunk;
varying vec3 vL; varying vec3 vRay; varying float vTorn;
flat varying uvec4 vId;
vec4 SV(int i) { return texelFetch(uStruct, ivec2(i, int(aCell.x & 0xffffu)), 0); }
/** Shapes that are not boxes: stadium wedge, ship hull, petrol canopy. p is structure-local, p.y from 0. */
vec3 deform(int style, vec3 p, vec3 dim, vec3 sz) {
  if (style == 8) {
    vec4 a = SV(4), b = SV(5); float tx = p.x / dim.x + 0.5, tz = p.z / dim.z + 0.5;
    p.xz = mix(mix(a.xy, a.zw, tx), mix(b.xy, b.zw, tx), tz);
    p.y = min(p.y, mix(2.4, dim.y, tz));
  } else if (style == 16) {
    float t = clamp((p.x + dim.x * 0.5) / 44.0, 0.0, 1.0), y = clamp(p.y / 13.0, 0.0, 1.0);
    float w = mix(sqrt(clamp(t + 0.02, 0.0, 1.0)), smoothstep(0.0, 1.0, min(1.0, t * 0.82)), 1.0 - y);
    p.z *= mix(w, 1.0, smoothstep(0.9, 1.0, t)); p.z *= mix(1.0, 0.9, (1.0 - y) * (1.0 - y));
    p.x -= (1.0 - t) * y * 7.0; p.y += (1.0 - t) * (1.0 - t) * y * 3.4;
  } else if (style == 13) p.y = mix(sz.y - 1.05, sz.y, clamp(p.y / sz.y, 0.0, 1.0));
  return p;
}
`;

/**
 * Replaces beginnormal_vertex + begin_vertex. Writes objectNormal, transformed. Loose chunks are boxes hewn into lumps. Everything else is a unit quad:
 * aCell = structure | face << 16, first cell x y z, width | height << 8 (in cells) | merged << 16, global cell. Merged rectangles stand in for a whole
 * untouched structure; the first cell it loses switches it to single faces.
 */
export const CELL_VERT_MAIN = /* glsl */ `
vec4 s0 = SV(0), s1 = SV(1), s2 = SV(2);
int face = 0, ext = 0, style = int(s1.w), slot = 0, dead = 0, dmg = 0, merged = 0;
ivec3 cc = ivec3(int(aCell.y & 255u), int((aCell.y >> 8) & 255u), int((aCell.y >> 16) & 255u));
vec3 dim = s1.xyz * s2.xyz, wp, wn = normal; vec2 cs = vec2(cos(s0.w), sin(s0.w));
vTorn = 0.0;
if (uChunk > 0.5) {
  face = int(aFace); ext = int(aCell.z); dead = 63 ^ ext; dmg = 200;
  vec3 lp = (vec3(cc) + 0.5) * s2.xyz - vec3(dim.x, 0.0, dim.z) * 0.5, p = position * 2.0; int sd = int(aCell.w);
  for (int k = 0; k < 5; k++) {
    vec3 n = normalize(vec3(hh(sd, k, 1), hh(sd, k, 2), hh(sd, k, 3)) * 2.0 - 1.0 + 1e-4);
    float over = dot(p, n) - mix(0.5, 1.05, hh(sd, k, 4)); if (over > 0.0) { p -= n * over; vTorn += over * 3.0; }
  }
  ivec3 g = ivec3(round(position * 40.0)); p *= 1.0 - 0.22 * hh(g.x + g.y * 91 + g.z * 1777, sd, 5);
#ifdef RUD_DEPTH
  p *= 0.78; // cast from inside the lump: its facets have no usable normals for shadow bias
#endif
  vL = lp + p * cHalf; wp = cPos + qrot(cQuat, p * cHalf); wn = qrot(cQuat, normal);
  vec4 qi = vec4(-cQuat.xyz, cQuat.w); vRay = qrot(qi, wp - cameraPosition);
} else {
  face = int(aCell.x >> 16); merged = int(aCell.z >> 16); int ax = face >> 1, a = ax == 0 ? 2 : 0, b = ax == 1 ? 2 : 1; float out1 = (face & 1) == 0 ? 1.0 : 0.0;
  vec3 g = vec3(cc); g[ax] += out1; g[a] += (face == 0 || face == 5 ? 1.0 - position.x : position.x) * float(aCell.z & 255u); g[b] += (face == 2 ? 1.0 - position.y : position.y) * float((aCell.z >> 8) & 255u);
  vec3 bn = vec3(0.0); bn[ax] = out1 * 2.0 - 1.0; bool show = SV(13).z < 0.5;
  if (merged == 0) { ivec4 st = cellState(int(aCell.w)); slot = st.r; dead = st.g; dmg = st.b; ext = st.a; show = slot != SLOT_DEAD && ((((ext | dead) >> face) & 1) == 1); }
  vL = g * s2.xyz - vec3(dim.x, 0.0, dim.z) * 0.5;
  vec3 d = deform(style, vL, dim, s2.xyz);
  wp = vec3(s0.x + d.x * cs.x + d.z * cs.y, s0.y + d.y, s0.z - d.x * cs.y + d.z * cs.x);
  wn = vec3(bn.x * cs.x + bn.z * cs.y, bn.y, -bn.x * cs.y + bn.z * cs.x);
  slotXf(slot, wp, wn);
  vec3 ro = wp - cameraPosition;
  if (slot > 0 && slot < SLOT_DEAD) { vec4 a = texelFetch(uXf, ivec2(0, slot), 0), b = texelFetch(uXf, ivec2(1, slot), 0), c = texelFetch(uXf, ivec2(2, slot), 0); ro = a.xyz * ro.x + b.xyz * ro.y + c.xyz * ro.z; }
  vRay = vec3(ro.x * cs.x - ro.z * cs.y, ro.y, ro.x * cs.y + ro.z * cs.x);
#ifndef RUD_DEPTH
  if (dead == 0 && style != 8 && style != 16 && dot(wn, wp - cameraPosition) > 0.0) show = false; // back faces of whole cells never show
#endif
  if (!show) { wp = vec3(0.0, -9999.0, 0.0); }
}
vId = uvec4((aCell.x & 0xffffu) | (uint(slot) << 16) | (uint(dmg) << 24), aCell.y | (uint(face) << 24), uint(ext & 63) | (uint(dead) << 6) | (uint(merged) << 12), aCell.w);
`;

export const NOISE_GLSL = /* glsl */ `
uniform sampler2D uNoise;
uint ihash(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; return x ^ (x >> 16); }
float hh(int a, int b, int c) { return float(ihash(uint(a) * 73856093u ^ uint(b) * 19349663u ^ uint(c) * 83492791u) & 0xffffffu) / 16777215.0; }
vec4 hh4(int a, int b, int c) { uint h = ihash(uint(a) * 73856093u ^ uint(b) * 19349663u ^ uint(c) * 83492791u); uint k = ihash(h + 0x9e3779b9u); return vec4(h & 0xffffu, h >> 16, k & 0xffffu, k >> 16) / 65535.0; }
/** Box-filtered pulse train of period 1 that is on for fract(x) in [a,b]; w = pixel footprint in periods. */
float pulse(float x, float a, float b, float w) { w = max(w, 1.5e-3); a = clamp(a, 0.0, 1.0); b = clamp(b, 0.0, 1.0); float on = b - a; if (on <= 0.0) return 0.0; vec2 e = vec2(x + 0.5 * w, x - 0.5 * w), f = floor(e); e = f * on + clamp(e - f - a, 0.0, on); return clamp((e.x - e.y) / w, 0.0, 1.0); }
/** Thin line of half-width h centred on integers. */
float lines(float x, float h, float w) { return pulse(x + 0.5, 0.5 - h, 0.5 + h, w); }
/** Single filtered interval. */
float span(float x, float a, float b, float w) { w = max(w, 1e-4); return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0); }
`;

/** What a beating does to a skin. Every function takes the position on the wall in metres, damage 0..1 and the pixel footprint, repaints alb, sinks h and returns how much of the skin is gone. Shared by cells and shells. */
export const RUIN_GLSL = /* glsl */ `
/** Crack network, wider where it hurts more. */
float cracks(vec2 p, float d) {
  vec2 q = p + (textureLod(uNoise, p * 0.07, 1.0).rg - 0.5) * 1.3; float a = texture(uNoise, q * 0.029).b, b = texture(uNoise, q * 0.083 + 0.37).b;
  return clamp((1.0 - smoothstep(0.0, 0.03 + 0.05 * d, a)) * smoothstep(0.06, 0.3, d) + (1.0 - smoothstep(0.0, 0.05 + 0.06 * d, b)) * smoothstep(0.35, 0.8, d) * 0.7, 0.0, 1.0);
}
/** Concrete: cracks, then the cover comes off and the reinforcement shows, rusty on pale fresh stone. */
float spall(vec2 p, float d, vec2 f, inout vec3 alb, inout float h) {
  vec4 n = texture(uNoise, p * 0.043 + 0.21), m = texture(uNoise, p * 0.24); float v = n.r * 0.66 + m.g * 0.26 + n.b * 0.08, t = mix(1.04, 0.30, smoothstep(0.10, 1.0, d)), s = smoothstep(t, t + 0.02 + max(f.x, f.y) * 0.15, v);
  vec3 raw = vec3(0.66, 0.62, 0.55) * (0.42 + 0.62 * m.g) * (0.75 + 0.35 * texture(uNoise, p * 0.9).b); float deep = smoothstep(t + 0.05, t + 0.10, v), bar = max(lines(p.x / 0.46, 0.06, f.x / 0.46), lines(p.y / 0.62, 0.04, f.y / 0.62));
  raw = mix(raw * (1.0 - 0.35 * deep), vec3(0.27, 0.085, 0.028), bar * deep);
  alb = mix(alb * (1.0 - 0.8 * cracks(p, d)), raw, s); alb = mix(alb, vec3(0.74, 0.70, 0.63), smoothstep(t - 0.045, t, v) * (1.0 - s) * 0.55); h -= s * 0.05 + deep * 0.03; return s;
}
/** Brickwork: comes out in courses, leaving stair-stepped holes down to the inner leaf. */
float brickOut(vec2 id, float t) { vec2 c = vec2((id.x + 0.5 * mod(id.y, 2.0)) * 0.5, id.y * 0.255); return step(t, textureLod(uNoise, c * 0.05 + 0.13, 0.0).r * 0.78 + textureLod(uNoise, c * 0.31, 0.0).g * 0.22); }
float unbrick(vec2 p, float d, vec2 f, vec3 tint, inout vec3 alb, inout float h) {
  float t = mix(1.05, 0.30, smoothstep(0.10, 1.0, d)), row = floor(p.y / 0.255), x = p.x / 0.5 - 0.5 * mod(row, 2.0); vec2 id = vec2(floor(x), row), c = vec2((id.x + 0.5 * mod(row, 2.0)) * 0.5, row * 0.255);
  float o = brickOut(id, t), up = brickOut(vec2(id.x + (mod(row, 2.0) < 0.5 ? (fract(x) < 0.5 ? -1.0 : 0.0) : (fract(x) < 0.5 ? 0.0 : 1.0)), row + 1.0), t), shade = (1.0 - up) * smoothstep(0.10, 0.255, fract(p.y / 0.255) * 0.255);
  vec4 m = texture(uNoise, p * 0.24); vec2 b = vec2(p.x / 0.25, p.y / 0.085), w = f / vec2(0.25, 0.085); b.x += 0.5 * mod(floor(b.y), 2.0); float fc = pulse(b.x, 0.06, 1.0, w.x) * pulse(b.y, 0.18, 1.0, w.y);
  vec3 inner = mix(vec3(0.46, 0.41, 0.35), mix(vec3(0.62, 0.23, 0.10), tint * 1.4, 0.25) * (0.6 + 0.7 * m.g), fc) * (1.0 - 0.75 * shade);
  alb = mix(alb * (1.0 - 0.75 * cracks(c, d)), inner, o); h -= o * 0.05; return o;
}
/** Sheet metal: dented, scraped bright, then whole sheets peel off the girts. n = tilt of the dents. */
float peel(vec2 p, float d, vec2 f, inout vec3 alb, inout float h, inout vec3 n) {
  vec2 g = vec2(floor(p.x / 1.1), floor(p.y / 3.1)); vec4 r = hh4(int(g.x) + 91, int(g.y), 17), a = texture(uNoise, p * 0.05); float e = 0.035;
  vec2 dent = vec2(a.r - texture(uNoise, (p + vec2(e * 20.0, 0.0)) * 0.05).r, a.r - texture(uNoise, (p + vec2(0.0, e * 20.0)) * 0.05).r) * 7.0; n = normalize(n + vec3(dent * smoothstep(0.05, 0.6, d), 0.0));
  alb *= 1.0 + clamp((dent.x - dent.y) * 0.5, -0.5, 0.6) * smoothstep(0.05, 0.5, d); vec4 st = texture(uNoise, vec2(p.x * 0.11 + p.y * 0.07, p.y * 0.02)); alb = mix(alb, vec3(0.62, 0.63, 0.64), smoothstep(0.60, 0.72, st.g) * smoothstep(0.1, 0.6, d) * 0.8);
  float lift = fract(p.y / 3.1) * 3.1, off = step(r.y * 0.9 + 0.12, d) * step(r.z * 1.2 * lift, 3.1 * d);
  vec3 in_ = vec3(0.045, 0.04, 0.036); float girt = max(lines(p.y / 1.55, 0.06, f.y / 1.55), lines(p.x / 7.4, 0.02, f.x / 7.4)), wool = step(0.55, r.w) * step(0.45, texture(uNoise, p * 0.10 + r.xy).r);
  in_ = mix(in_, vec3(0.62, 0.47, 0.16) * (0.5 + 0.6 * texture(uNoise, p * 0.4).g), wool); in_ = mix(in_, vec3(0.34, 0.12, 0.05), girt); alb = mix(alb, in_, off); h -= off * 0.05; return off;
}
/** Timber frame: siding gone board by board, then plywood, then studs with pink wool between them. */
float strip(vec2 p, float d, vec2 f, inout vec3 alb, inout float h) {
  vec2 g = vec2(floor(p.x / 2.3 + 0.37 * floor(p.y / 0.38)), floor(p.y / 0.38)); vec4 r = hh4(int(g.x), int(g.y), 23), m = texture(uNoise, vec2(p.x * 0.05, p.y * 0.7)); float off = step(r.x * 0.85 + 0.13, d), ply = step(hh(int(floor(p.x / 1.22)), int(floor(p.y / 2.44)), 5) * 0.75 + 0.38, d);
  vec3 b = vec3(0.60, 0.40, 0.19) * (0.65 + 0.6 * m.g) * (1.0 - 0.5 * lines(p.x / 1.22, 0.01, f.x / 1.22) - 0.5 * lines(p.y / 2.44, 0.006, f.y / 2.44)); float stud = max(lines(p.x / 0.61, 0.09, f.x / 0.61), lines(p.y / 2.6, 0.02, f.y / 2.6));
  vec3 deep = mix(vec3(0.70, 0.30, 0.34) * (0.35 + 0.8 * texture(uNoise, p * 0.3).g), vec3(0.72, 0.50, 0.26) * (0.7 + 0.4 * m.g), stud); alb = mix(alb * (1.0 - 0.5 * cracks(p, d)), mix(b, deep, ply), off); h -= off * 0.03; return off;
}
`;

export const CELL_FRAG_PARS = /* glsl */ `
${NOISE_GLSL}
${RUIN_GLSL}
uniform sampler2D uWin; uniform sampler2D uSign; uniform highp sampler2D uStruct; uniform highp sampler2D uXf; uniform highp sampler2D uCell; uniform float uT; uniform float uChunk;
varying vec3 vL; varying vec3 vRay; varying float vTorn; flat varying uvec4 vId;

struct Surf { vec3 alb; vec3 emi; float rough; float metal; float ao; float sun; float env; float h; vec3 n; };
Surf S; bool gHeli;
int gSid, gFace, gStyle, gExt, gDead, gSlot, gVar, gK, gMat, gCell0; ivec3 gC, gN; vec3 gDim, gSz, gTint, gRd; float gSeed, gFail, gDmg, gNear, gW, gCw, gWin; vec2 gUV, gFp; mat3 gFrame; bool gHurt;
vec4 P(int i) { return texelFetch(uStruct, ivec2(i, gSid), 0); }
vec4 noiseAt(vec2 p) { return texture(uNoise, p); }
ivec4 cellTexel(ivec3 c) { int i = gCell0 + c.x + gN.x * (c.z + gN.z * c.y); return ivec4(texelFetch(uCell, ivec2(i & 127, i >> 7), 0) * 255.0 + 0.5); }
float cellDmg(ivec3 c, float own) { if (any(lessThan(c, ivec3(0))) || any(greaterThanEqual(c, gN))) return own; ivec4 t = cellTexel(c); return t.a == 255 ? own : t.r != gSlot ? 1.0 : float(t.b) / 255.0; }
/** Damage at a point of this wall, smooth from cell to cell; a hole counts as 1. */
float dmgAt(vec2 uv) {
  if (!gHurt) return 0.0; if (uChunk > 0.5) return gDmg;
  int ax = gFace >> 1, a = ax == 0 ? 2 : 0, b = ax == 1 ? 2 : 1; vec2 q = vec2(gFace == 0 || gFace == 5 ? gW - uv.x : uv.x, uv.y) / vec2(gSz[a], gSz[b]) - 0.5, f = fract(q); f = smoothstep(0.0, 1.0, f);
  ivec3 c = gC; c[a] = int(floor(q.x)); c[b] = int(floor(q.y)); ivec3 da = ivec3(0), db = ivec3(0); da[a] = 1; db[b] = 1;
  return mix(mix(cellDmg(c, gDmg), cellDmg(c + da, gDmg), f.x), mix(cellDmg(c + db, gDmg), cellDmg(c + da + db, gDmg), f.x), f.y);
}
vec3 gHaze; // the sky it catches: rudShade() works it out where glass is broken
/** Crazed glass: lets the room through as an even glow and catches the sky. */
vec3 milky(vec3 rad) { return vec3(0.66, 0.76, 0.80) * (dot(rad, vec3(0.28)) + rad * 0.30 + gHaze * 1.25 + 0.05); }
/** A pane after d worth of shaking. x: white with cracks, y: fallen out. p = position in the pane (m), e = its size, r = its luck. */
vec2 shattered(vec2 p, vec2 e, vec4 r, float d) {
  float s = d * 1.3 - r.y * 0.85 - 0.04; if (s <= 0.0) return vec2(0.0);
  vec2 v = p - e * (0.2 + 0.6 * r.xw), ed = min(p, e - p); float w = max(gFp.x, gFp.y), R = max(length(v), 0.03), a = atan(v.y, v.x) / 0.4833, sec = floor(a), web = 0.0; vec4 n = noiseAt(p * 0.21 + r.zw * 7.0);
  web = lines(a + 0.3 * (n.r - 0.5), 0.012 / R + 0.02, w / (R * 0.48)) + lines(R / 0.30 + 0.5 * hh(int(sec) + 20, int(r.x * 900.0), 3) + abs(fract(a) - 0.5) * 0.3, 0.05, w / 0.30); web *= smoothstep(1.2 + s * 9.0, 0.2, R);
  float dice = 1.0 - smoothstep(0.0, 0.22, noiseAt(p * 0.33 + r.xy).b), white = max(clamp(web, 0.0, 1.0) * 0.75, smoothstep(0.10, 0.16, s) * (0.50 + 0.5 * dice) * (0.75 + 0.4 * n.g));
  float rim = min(ed.x, ed.y) - 0.28 * n.g, gone = step(0.92 - s * 2.0, n.r) * step(0.20, s) * step(s > 0.55 ? 0.07 : 0.0, rim); return vec2(white, gone);
}

/** Structure space to world, including the topple of the cluster it rides. */
mat3 worldFrame(vec3 T, vec3 B, vec3 N) {
  float yaw = P(0).w, c = cos(yaw), s = sin(yaw); mat3 m = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c) * mat3(T, B, N);
  if (gSlot > 0 && gSlot < 255) m = transpose(mat3(texelFetch(uXf, ivec2(0, gSlot), 0).xyz, texelFetch(uXf, ivec2(1, gSlot), 0).xyz, texelFetch(uXf, ivec2(2, gSlot), 0).xyz)) * m;
  return m;
}

// ── light ───────────────────────────────────────────────────────────────────────────────────
vec3 lampColor(float b) { return mix(mix(vec3(1.0, 0.54, 0.23), vec3(1.0, 0.74, 0.46), clamp(b * 3.4, 0.0, 1.0)), vec3(0.84, 0.94, 1.0), smoothstep(0.36, 0.7, b)); }
/** Mains power: windows stutter and die at different moments once the building has failed. */
float mains(float r, float avg) {
  float t = uT - gFail; if (t < 0.0) return 1.0;
  float keep = gSlot == 0 ? 0.34 : 0.0, m = 1.0 - smoothstep(0.2, 3.0, t) * (1.0 - keep);
  float die = 0.15 + r * r * 3.0, on = t > die ? (fract(r * 7.13) < keep ? 1.0 : 0.0) : step(0.42, fract(sin(floor(t * 19.0) * 12.9898 + r * 78.233) * 43758.5453));
  return mix(on, m, avg);
}
/** One texel per window; past the pixel footprint the mip chain supplies the honest average. */
vec4 winTex(vec2 U, vec2 w) {
  float f = smoothstep(0.35, 0.9, max(w.x, w.y)); vec2 c = mix(floor(U) + 0.5, U, f) + floor(vec2(gSeed * 3.0 + float(gFace) * 37.0, gSeed * 7.0));
  return textureGrad(uWin, c / 128.0, vec2(w.x, 0.0) / 128.0, vec2(0.0, w.y) / 128.0);
}

/** What a pane sees: dusk sky, the real block across the street (distance/height baked per side), or wet asphalt. r is in the facade frame. */
vec3 cityMirror(vec3 r, vec3 wr) {
  vec3 c = rudSky(normalize(vec3(wr.x, max(wr.y, 0.004), wr.z)));
#ifndef RUD_LOW
  int i = gFace < 2 ? gFace : gFace - 2; float D = P(10)[i], H = P(11)[i];
  float k = D / max(r.z, 0.04); vec2 q = gUV + r.xy * k, w = vec2(3.4, 3.8);
  float b = floor(q.x / 29.0 + gSeed), hgt = H * (0.62 + 0.5 * hh(int(b), gSid, 3));
  float cover = 1.0 - smoothstep(-0.4, 0.4 + k * 0.012, q.y - hgt);
  if (cover > 0.0) {
    vec2 u = q / w; vec4 t = textureLod(uWin, (u + b * 11.0) / 128.0, clamp(log2(k * 0.007 + 0.5), 0.0, 5.0));
    float bl = 0.05 + max(gFp.x, gFp.y) * 0.3 + k * 0.0022, m = pulse(u.x, 0.2, 0.8, bl) * pulse(u.y, 0.25, 0.8, bl);
    vec3 f = vec3(0.020, 0.021, 0.030) * (0.6 + 0.8 * hh(int(b), 5, 7)) + lampColor(t.b) * mix(smoothstep(0.55, 0.9, t.g), t.g * 0.45, clamp(k * 0.02 - 0.6, 0.0, 1.0)) * m * 0.6;
    float g = -gUV.y / min(r.y, -1e-3); // ground hit
    vec3 road = vec3(0.018, 0.017, 0.020) + vec3(1.0, 0.55, 0.24) * 0.10 * pulse((gUV.x + r.x * g) / 24.0, 0.3, 0.7, 0.35);
    c = mix(c, q.y < 0.0 ? road : f, cover * smoothstep(900.0, 250.0, k));
  }
#else
  c = mix(c, vec3(0.03, 0.026, 0.03), smoothstep(0.08, -0.12, r.y) * 0.85);
#endif
  return c;
}

/** Ray-traced box room behind a window or a fracture. p = entry point (m) from the room's lower left, d = direction with z into the building. */
void room(vec2 p, vec3 sz, vec3 d, vec4 r, vec3 lamp, out vec3 alb, out vec3 emi) {
  vec3 inv = 1.0 / max(abs(d), 1e-3);
  float tx = (d.x > 0.0 ? sz.x - p.x : p.x) * inv.x, ty = (d.y > 0.0 ? sz.y - p.y : p.y) * inv.y, tz = sz.z * inv.z, t = min(min(tx, ty), tz);
  vec3 q = vec3(p, 0.0) + d * t;
  vec3 paint = r.y < 0.55 ? mix(vec3(0.62, 0.57, 0.48), vec3(0.70, 0.70, 0.68), r.x) : r.y < 0.8 ? vec3(0.34, 0.44, 0.47) : vec3(0.56, 0.42, 0.34);
  emi = vec3(0.0);
  if (t == tz) {
    alb = paint; float door = span(q.x, sz.x * r.z * 0.7, sz.x * r.z * 0.7 + 0.95, 0.03) * step(q.y, 2.1);
    alb = mix(alb, vec3(0.19, 0.12, 0.08), door);
    float art = span(q.x, sz.x * 0.62, sz.x * 0.62 + 1.1, 0.02) * span(q.y, 1.3, 2.1, 0.02); alb = mix(alb, vec3(0.16) + r.wzx * 0.12, art * step(0.5, r.w));
  } else if (t == tx) alb = paint * 0.86;
  else if (d.y > 0.0) { alb = vec3(0.70); emi = lamp * 5.0 * pulse(q.x / 1.9 + r.x, 0.3, 0.72, 0.02) * pulse(q.z / 2.1 + 0.2, 0.36, 0.64, 0.02); }
  else alb = mix(vec3(0.20, 0.12, 0.07), vec3(0.13, 0.14, 0.17), step(0.5, r.w));
  vec3 e3 = min(q, sz - q); float cr = t == tz ? min(e3.x, e3.y) : t == tx ? min(e3.y, e3.z) : min(e3.x, e3.z), hy = clamp(q.y / sz.y, 0.0, 1.0);
  float glow = (0.24 + 0.62 * hy * hy + 0.3 * exp(-3.0 * abs(q.z / sz.z - 0.45))) * (0.5 + 0.5 * smoothstep(0.0, 0.7, cr));
  float zf = mix(0.8, sz.z * 0.5, r.z), tf = zf * inv.z; bool home = r.w < 0.4;
  for (int k = 0; k < 2; k++) { // two rows of furniture as cut-outs: desks with screens or sofas and lamps, and tall cabinets
    if (tf < t) {
      vec2 f = p + d.xy * tf; float s = f.x / 1.8 + 20.0, x = fract(s) * 1.8; int i = int(floor(s)); vec4 h = hh4(i, int(r.x * 999.0), k + 3); vec3 mat = vec3(0.10 + 0.24 * h.w) * mix(vec3(1.0), vec3(1.0, 0.72, 0.48), h.z), glo = vec3(0.0); bool on = false;
      if (h.x > 0.78) { on = x > 0.15 && x < 1.25 && f.y < 1.95; mat *= f.y > 1.88 || abs(x - 0.7) < 0.015 || abs(f.y - 1.1) < 0.02 ? 0.35 : 1.0; }
      else if (h.x > 0.25 && home) { bool arm = x < 0.22 || x > 1.48; on = x < 1.7 && f.y < (arm ? 0.62 : 0.82) && f.y > 0.08; mat = mix(mat, vec3(0.16, 0.20, 0.24), step(0.5, h.z)) * (f.y < 0.42 ? 0.7 : 1.0); if (h.y > 0.6 && abs(x - 1.74) < (f.y > 1.35 ? 0.05 + (1.7 - f.y) * 0.3 : 0.015) && f.y < 1.7) { on = true; glo = vec3(2.2, 1.45, 0.75) * step(1.35, f.y); } }
      else if (h.x > 0.25) { on = x < 1.6 && (abs(f.y - 0.72) < 0.03 || (f.y < 0.72 && (x < 0.06 || x > 1.54 || (x > 1.1 && f.y > 0.12)))); float mx = abs(x - 0.75); if (mx < 0.33 && f.y > 0.86 && f.y < 1.26) { on = true; mat = vec3(0.02); glo = vec3(0.30, 0.42, 0.55) * step(mx, 0.30) * step(0.55, h.y) * step(abs(f.y - 1.06), 0.17); } else if (mx < 0.03 && f.y > 0.72 && f.y < 0.9) { on = true; mat = vec3(0.03); } }
      if (on && f.y > 0.0) { t = tf; alb = mat; emi = glo * min(1.0, dot(lamp, vec3(0.5))); glow = 0.26 + 0.35 * f.y; break; }
    }
    tf += sz.z * 0.28 * inv.z;
  }
  emi += alb * lamp * glow * 2.4;
  alb *= exp(-t * 0.28);
}

// ── wall materials ──────────────────────────────────────────────────────────────────────────
/** 0 concrete · 1 brick · 2 ashlar · 3 metal panel · 4 corrugated · 5 clapboard · 6 board-formed · 7 stucco */
vec3 wallMat(int kind, vec3 base) {
  vec2 p = gUV, f = gFp; vec4 big = noiseAt(p * vec2(0.013, 0.009) + gSeed), mid = noiseAt(p * 0.071 + gSeed * 1.7);
  float streak = noiseAt(vec2(p.x * 0.09, p.y * 0.006) + gSeed).r; vec3 c = base * (0.80 + 0.40 * big.r) * (0.88 + 0.24 * mid.g); S.rough = 0.9;
  if (kind == 1) {
    vec2 b = vec2(p.x / 0.25, p.y / 0.085), w = f / vec2(0.25, 0.085); float row = floor(b.y); b.x += 0.5 * mod(row, 2.0);
    float face = pulse(b.x, 0.05, 1.0, w.x) * pulse(b.y, 0.15, 1.0, w.y), tone = textureGrad(uNoise, (vec2(floor(b.x), row) + 0.5) / 256.0, vec2(w.x, 0.0) / 256.0, vec2(0.0, w.y) / 256.0).a;
    c *= 0.72 + 0.56 * tone; c = mix(vec3(0.36, 0.33, 0.30) * (0.6 + 0.5 * mid.r), c * vec3(1.05, 0.98, 0.94), face); S.h += face * 0.012;
  } else if (kind == 2) {
    vec2 b = vec2(p.x / 1.48, p.y / 0.74), w = f / vec2(1.48, 0.74); b.x += 0.5 * mod(floor(b.y), 2.0); float j = lines(b.x, 0.012, w.x) + lines(b.y, 0.02, w.y);
    c *= 0.9 + 0.2 * textureGrad(uNoise, (floor(b) + 0.5) / 256.0, vec2(w.x, 0.0) / 256.0, vec2(0.0, w.y) / 256.0).a; c *= 1.0 - 0.45 * min(j, 1.0); S.h -= j * 0.012; S.rough = 0.8;
  } else if (kind == 3) {
    float j = lines(p.x / 1.5, 0.006, f.x / 1.5) + lines(p.y / 1.23, 0.008, f.y / 1.23); c = base * (0.9 + 0.2 * mid.r) * (1.0 - 0.6 * min(j, 1.0)); S.rough = 0.42; S.metal = 0.35;
  } else if (kind == 4) {
    float x = p.x / 0.32, w = f.x / 0.32; float hi = pulse(x, 0.08, 0.46, w), ed = pulse(x, 0.46, 0.58, w), eu = pulse(x, 0.96, 1.0, w) + pulse(x, 0.0, 0.08, w);
    c *= 0.72 + 0.34 * hi + 0.35 * eu - 0.34 * ed; c *= 1.0 - 0.35 * lines(p.y / 2.9, 0.006, f.y / 2.9); c = mix(c, vec3(0.20, 0.09, 0.04), smoothstep(0.62, 0.9, streak) * 0.45); S.rough = 0.55; S.metal = 0.25; S.h += hi * 0.03;
  } else if (kind == 5) {
    float y = p.y / 0.19, w = f.y / 0.19; c *= 1.0 - 0.45 * pulse(y, 0.0, 0.13, w); c *= 0.94 + 0.12 * pulse(y, 0.55, 1.0, w); S.h -= pulse(y, 0.0, 0.13, w) * 0.02; S.rough = 0.75;
  } else if (kind == 6) {
    float x = p.x / 0.22; float t = textureGrad(uNoise, vec2((floor(x) + 0.5) / 256.0, floor(p.y / 3.7) * 0.13), vec2(f.x / 0.22 / 256.0, 0.0), vec2(0.0, f.y / 256.0)).a;
    c *= 0.84 + 0.26 * t; c *= 1.0 - 0.25 * lines(x, 0.03, f.x / 0.22); c *= 0.85 + 0.3 * noiseAt(vec2(p.x * 0.9, p.y * 0.03)).g; c *= 1.0 - 0.4 * lines(p.y / 3.7, 0.01, f.y / 3.7);
  } else if (kind == 7) { S.rough = 0.95; }
  else {
    c *= 1.0 - 0.42 * min(lines(p.x / gCw, 0.0035, f.x / gCw) + lines(p.y / 3.7, 0.006, f.y / 3.7), 1.0);
    float tie = pulse(p.x / 1.25, 0.47, 0.53, f.x / 1.25) * pulse(p.y / 1.23, 0.47, 0.53, f.y / 1.23); c *= 1.0 - 0.5 * tie;
  }
  c *= 1.0 - 0.36 * smoothstep(0.45, 0.85, streak); // rain streaks
  c *= mix(0.62, 1.0, smoothstep(0.0, 1.6, p.y + mid.r * 1.2)); // splash zone
  return c;
}

/** Fins standing proud of the glass, seen at an angle: x = front coverage, y = visible flank. */
vec2 fins(float x, float hw, float depth, float period, float slope, float w) {
  float s = clamp(slope * depth / period, -0.95, 0.95), front = lines(x - s, hw, w), any = pulse(x + 0.5, 0.5 - hw + min(0.0, s), 0.5 + hw + max(0.0, s), w);
  return vec2(front, max(any - front, 0.0));
}

/**
 * What a facade asks for, and what it gets. Compilers copy a function to every place that calls it, and a room behind glass with the city mirrored in front of it is
 * half this shader: so each facade comes in two halves, and rudShade() goes through the glass once in between, for whoever asked.
 */
const int NOTHING = 0, PANE = 1, SHOP = 2, MIRROR = 3, ROOM = 4;
int qLook, qKind; vec2 qAt; vec3 qRoom; vec2 qId; vec4 qWin, qLuck; float qLit, qF0, qTilt, qBroken; vec3 qCoat, qRay;
/** Radiance of a window. A pane: position in the room (m) seen through it, room size, pane id, window texel, light, coating at 0°, its colour, how crooked it hangs, broken. */
void askPane(vec2 at, vec3 size, vec2 id, vec4 w, float lit, float f0, vec3 coat, float tilt) { qLook = PANE; qAt = at; qRoom = size; qId = id; qWin = w; qLit = lit; qF0 = f0; qCoat = coat; qTilt = tilt; }
/** Street level behind glass. kind 1: stocked shops · 2: tower lobbies · 4: car showroom. at = position in the bay, size = of the bay. */
void askShop(vec2 at, vec3 size, vec2 id, int kind) { qLook = SHOP; qAt = at; qRoom = size; qId = id; qKind = kind; }
/** Only what is mirrored along a ray in the facade frame. */
void askMirror(vec3 r) { qLook = MIRROR; qRay = r; }
/** Only a lit room. */
void askRoom(vec2 at, vec3 size, vec4 luck) { qLook = ROOM; qAt = at; qRoom = size; qLuck = luck; }

vec3 look() {
  bool pane = qLook == PANE, shop = qLook == SHOP && qKind == 1, open_ = qLook == ROOM; vec2 rp = qAt; vec3 rs = qRoom, d = vec3(gRd.xy, -gRd.z), n = vec3(0.0, 0.0, 1.0), lamp = vec3(0.0), c = vec3(0.0), a = vec3(0.0), e = vec3(0.0);
  vec4 r = open_ ? qLuck : hh4(pane ? int(qId.x) : shop ? int(qId.x) + 700 : 7, pane ? int(qId.y) : 3, gSid * 8 + gFace);
  if (qLook != MIRROR) lamp = lampColor(pane ? qWin.b : open_ ? 0.55 : qKind == 2 ? 0.16 + 0.14 * r.y : qKind == 4 ? 0.62 : r.y * r.y) * (pane ? qLit : shop && r.x >= 0.82 ? 0.05 : 1.0) * mains(r.w, open_ ? 0.0 : 1.0 - gNear);
  c = pane ? lamp * vec3(0.92, 0.88, 0.84) : lamp * (qKind == 4 ? 1.7 : 1.05);
#ifdef RUD_LOW
  if (open_) room(rp, rs, d, r, lamp, a, e);
  else if (pane) c *= (0.7 + 0.5 * clamp(rp.y / rs.y, 0.0, 1.0)) * (1.0 - 0.45 * (1.0 - smoothstep(-0.02, 0.02 + gFp.y, rp.y - 0.25 - 1.0 * r.z)));
  else if (qLook == SHOP) c *= (0.45 + 0.75 * rp.y / rs.y) * (1.0 - 0.5 * step(rp.y, 0.5 + 1.1 * hh(int(floor(gUV.x / 1.3)), gSid, 3)));
#else
  if (open_ || (gNear > 0.0 && (pane || shop))) room(pane ? clamp(rp, vec2(0.0), rs.xy) : rp, rs, d, shop ? vec4(r.x, r.y, 0.9, 0.2) : r, shop ? lamp * 0.95 : lamp, a, e);
  if (gNear > 0.0 && qLook <= SHOP) {
    float iz = 1.0 / max(d.z, 0.05);
    if (pane) {
      e += a * vec3(0.05, 0.055, 0.08);
      float cut = rs.y * (1.0 - fract(r.w * 5.7) * 0.9) * step(0.45, r.z) + rs.y * step(r.z, 0.45); // blind lowered to here
      float bl = smoothstep(cut - gFp.y, cut + gFp.y, rp.y) * (1.0 - qBroken);
      float slat = 0.75 + 0.35 * pulse(rp.y / 0.09, 0.0, 0.6, gFp.y / 0.09);
      e = mix(e, (lamp * vec3(1.05, 0.95, 0.8) * 0.62 + vec3(0.022, 0.023, 0.03)) * slat, bl);
    } else if (shop) {
      for (int k = 0; k < 2; k++) { // gondola shelving, two aisles deep
        vec2 q = rp + d.xy * iz * (1.3 + 1.7 * float(k)); float x = q.x / 1.5 + 0.37 * float(k) + r.z, rk = fract(x) * 1.5, H = k == 0 ? 1.35 : 2.0; if (rk > 1.18 || q.y > H || q.y < 0.0) continue;
        vec2 g = vec2(q.x / (0.12 + 0.14 * hh(int(floor(q.y / 0.38)), int(floor(x)), 6)), q.y / 0.38); vec4 h = hh4(int(floor(g.x)) + 40, int(floor(g.y)) + 9 * k, int(r.x * 999.0) + int(floor(x))); float board = step(fract(g.y), 0.10), it = step(fract(g.y), 0.35 + 0.55 * h.w) * step(0.08, fract(g.x)) * step(0.12, h.x);
        vec3 goods = mix(vec3(dot(h.xyz, vec3(0.33))), h.xyz, 0.24); goods *= goods * 0.8; float gf = smoothstep(0.03, 0.09, max(gFp.x, gFp.y)); goods = mix(goods, vec3(0.16, 0.13, 0.11), 0.25 + 0.75 * gf); it = mix(it, 0.6, gf); board = mix(board, 0.1, gf); e = mix(vec3(0.05), goods, it) * lamp * (0.9 + 0.7 * q.y / H); e = mix(e, lamp * 0.42, board); break;
      }
    } else {
      float D = qKind == 4 ? 9.0 : 7.0, ty = (d.y > 0.0 ? rs.y - rp.y : rp.y) / max(abs(d.y), 1e-3), t = min(D * iz, ty); vec3 q = vec3(gUV.x, rp.y, 0.0) + d * t; float hy = clamp(q.y / rs.y, 0.0, 1.0);
      if (t < D * iz) e = d.y > 0.0 ? lamp * (0.30 + 7.0 * pulse(q.x / 2.4, 0.42, 0.58, 0.04) * pulse(q.z / 2.4, 0.42, 0.58, 0.04)) : lamp * vec3(0.30, 0.27, 0.24) * (0.35 + 0.5 * q.z / D) * (1.0 - 0.3 * lines(q.x / 1.2, 0.01, 0.03) - 0.3 * lines(q.z / 1.2, 0.01, 0.03));
      else { // back wall: timber or stone, lift doors, light slots
        float bay = q.x / 5.4, f = fract(bay); vec3 w = qKind == 4 ? vec3(0.72) : r.x < 0.5 ? vec3(0.42, 0.26, 0.15) * (0.75 + 0.4 * pulse(q.x / 0.16, 0.0, 0.7, 0.2)) : vec3(0.55, 0.51, 0.46);
        e = w * lamp * (0.40 + 0.85 * hy * hy); if (qKind == 2) { float dr = pulse(bay, 0.30, 0.70, 0.02) * step(q.y, 2.5); e = mix(e, lamp * vec3(0.32, 0.31, 0.30) * (0.35 + 0.35 * abs(f - 0.5)), dr); e += lamp * 2.6 * pulse(bay, 0.02, 0.055, 0.012); }
        e = mix(e, lamp * 0.10, step(q.y, 0.95) * pulse(q.x / 16.0, 0.35, 0.62, 0.01));
      }
      vec2 pl = vec2(gUV.x, rp.y) + d.xy * iz * 2.2; if (2.2 * iz < t && abs(fract(pl.x / gCw) - 0.5) < 0.035) e = lamp * vec3(0.30, 0.28, 0.26) * (0.5 + 0.7 * pl.y / rs.y);
      if (qKind == 4) for (int k = 0; k < 2; k++) { vec2 p = vec2(gUV.x, rp.y) + d.xy * iz * (1.4 + 3.2 * float(k)); float s = p.x / 5.6 + 0.43 * float(k), x = (fract(s) - 0.5) * 5.6; if (abs(x) > 2.25 || p.y < 0.0) continue; float top = 0.62 + 0.55 * smoothstep(1.7, 0.6, abs(x + 0.15)); if (p.y > top) continue; vec4 h = hh4(int(floor(s)), k, 77); vec3 pc = h.x < 0.4 ? vec3(0.65, 0.02, 0.01) : h.x < 0.6 ? vec3(0.7, 0.42, 0.0) : h.x < 0.8 ? vec3(0.01, 0.12, 0.5) : vec3(0.5); float wh = length(vec2(abs(x) - 1.35, p.y - 0.33)); e = wh < 0.33 ? vec3(0.02) + 0.12 * step(wh, 0.2) : p.y > 0.72 ? vec3(0.03, 0.04, 0.05) : p.y < 0.16 ? vec3(0.01) : pc * lamp * (0.35 + 1.5 * smoothstep(0.35, 0.75, p.y)); break; }
    }
    c = mix(c, e, gNear);
  }
#endif
  if (open_) return e;
  vec3 rr = qRay; float c1 = 1.0, F = 1.0;
  if (qLook != MIRROR) { // old glass is never quite flat
    vec2 warp = textureLod(uNoise, pane ? gUV * 0.031 + r.zy * 3.0 : gUV * 0.05, pane ? 4.5 : 4.0).rg - 0.5;
    n = normalize(vec3(pane ? ((r.xy - 0.5) * qTilt + warp * 0.05) * (1.0 - smoothstep(0.25, 1.1, max(gFp.x, gFp.y))) : warp * 0.02, 1.0)); rr = reflect(gRd, n); rr.z = abs(rr.z);
    c1 = 1.0 - clamp(pane ? dot(-gRd, n) : -gRd.z, 0.0, 1.0); float f0 = pane ? qF0 : 0.06; F = f0 + (1.0 - f0) * c1 * c1 * c1 * c1 * c1;
  }
  vec3 m = cityMirror(rr, gFrame * rr); if (!pane) return c * (1.0 - F) + m * F;
  S.n = n; F *= 1.0 - qBroken;
  return c * mix(vec3(1.0), qCoat * 1.5, 0.35 * step(0.1, qF0)) * (1.0 - F) + m * F * mix(qCoat * 3.6, vec3(1.0), 0.25 + 0.75 * c1 * c1 * c1);
}
`;
