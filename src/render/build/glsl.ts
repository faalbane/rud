/**
 * Shaders of the buildings. Everything is an instance of a small list of quads that stands in tQuad; one instance = three uvec4 (store.ts):
 *   iA  cell | flags << 17,  first quad | mode << 16 | extra << 24,  row in tStruct | seed << 16,  colour (kit) or rectangle in cells (walls)
 *   iB  position, scale x;   iC  scale y, scale z, quaternion as 4 x snorm16
 * tCell has one texel per breakable cell: xy = 0 standing, 255 gone, other numbers ride that falling piece (tXf); z = broken glass, w = soot.
 * tStruct has a row per building (colours, plan, grid), then the plans (which facade module where) and the facts about each module.
 */
import { GROW_GLSL } from '../land/grow.ts';
import { LIGHT_GLSL } from '../light/index.ts';
import { WAY_GLSL } from './way.ts';

export const PLAN_ROW = 420, BAY_ROW = 460, WALL_MODE = 128;
/** relief sinks into the wall with distance; cooling, hull, vault bend straight pieces into towers, ships and barrel roofs; part = a piece of a picture that goes over several cells; ruin = the mound of a fallen building, whose heights swell from one state to the next; dust = what has come down with it, extra = how much lies on it. */
export const MODE = { plain: 0, relief: 1, cooling: 2, hull: 3, part: 5, vault: 6, ruin: 7, dust: 8 } as const;
export const KIND = { facade: 0, roof: 1, torn: 2, floor: 3, under: 4 } as const;
export const MERGED = 1;

const SHARED = /* glsl */ `
precision highp int; precision highp sampler2D; precision highp sampler2DArray;
uniform sampler2D tStruct, tCell; uniform vec4 uPal[60];
#define ROW(r, k) texelFetch(tStruct, ivec2(k, r), 0)
vec4 cellAt(int i) { return floor(texelFetch(tCell, ivec2(i & 255, i >> 8), 0) * 255.0 + 0.5); }
/** Same dice as dice() in styles.ts: near and far pick the same window. */
vec3 dice(ivec3 p) { uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(p.z) * 1103515245u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; return vec3(h & 1023u, (h >> 10) & 1023u, (h >> 20) & 1023u) / 1023.0; }
/** Colour of house number ix in a row, times that of the building (houseHue() in dress.ts). Neighbours do not match. */
vec3 houseHue(vec3 h) { return mix(vec3(0.72), vec3(1.42, 1.30, 1.16), h.x) * mix(vec3(1.0), vec3(1.0, 1.34, 1.55), step(0.7, h.y) * h.z); }
`;

/** One vertex shader for all of it; WALL, KIT and neither (shadow: both kinds of instance through one program). */
export const VERTEX = /* glsl */ `${SHARED}${GROW_GLSL}
in uvec4 iA, iB, iC; uniform sampler2D tQuad, tXf; uniform vec2 uSink;${WAY_GLSL}
/** Half width of a ship, 1 = full: X -0.5 bow .. 0.5 stern, h 0 keel .. 1 deck. form 0 ship, 1 bow at both ends, 2 barge, 3 blunt. */
float beam(float X, float h, int form) { float k = form == 2 ? 0.0 : clamp(((form == 1 ? abs(X) : -X) - 0.24) / 0.26, 0.0, 1.0); return (1.0 - k * k * (form == 3 ? 0.5 : 1.0 - 0.30 * h)) * (0.86 + 0.14 * h); }
vec3 turnBy(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
#define GONE { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
#if defined(WALL) || defined(KIT)
out vec3 vW, vN, vT; out vec2 vUv;
#endif
#ifdef WALL
flat out ivec4 vI, vR; flat out ivec2 vH; flat out vec4 vC0, vC1, vC2, vC3, vK; flat out vec3 vS;
#endif
#ifdef KIT
out vec4 vBay; out float vAo; flat out vec4 vCol; flat out vec3 vTrim; flat out ivec4 vI;
#endif
void main() {
  int v = int(position.x + 0.5), cell = int(iA.x & 0x1FFFFu), flags = int(iA.x >> 17), mode = int(iA.y >> 16) & 255, extra = int(iA.y >> 24), sr = int(iA.z & 0xFFFFu), slot;
  if ((flags & ${MERGED}) != 0 && ROW(sr, 3).w > 0.5) GONE
  vec4 state = cellAt(cell); slot = int(state.x) + 256 * int(state.y); if (slot == 255) GONE
  vec4 q = normalize(vec4(unpackSnorm2x16(iC.z), unpackSnorm2x16(iC.w))); vec3 o = uintBitsToFloat(iB.xyz), s = uintBitsToFloat(uvec3(iB.w, iC.x, iC.y)), p, n, t, w;
#ifndef KIT
  if (sr >= 300 && !rudThere(o.xz)) GONE // the outer town grows out of the picture of the Earth, together with its ground
  if (mode >= ${WALL_MODE}) {
    vec2 c = vec2(v == 1 || v == 2, v > 1); if ((flags & 2) != 0 && v > 1) c.x += (v == 2 ? -1.0 : 1.0) * float(flags >> 2) / 1024.0; p = vec3(c * s.xy, 0.0); n = vec3(0.0, 0.0, 1.0); t = vec3(1.0, 0.0, 0.0);
  #ifdef WALL
    vec4 dim = ROW(sr, 5); int f = int(iA.y >> 8) & 7, nx = int(dim.x), kind = mode - ${WALL_MODE}; vR = ivec4(iA.w & 255u, (iA.w >> 8) & 255u, (iA.w >> 16) & 255u, iA.w >> 24); vUv = vec2(vR.xy) + c * vec2(vR.zw);
    vI = ivec4(cell, f == 0 ? -nx : f == 1 ? nx : f == 5 ? -1 : 1, f == 2 ? -nx : f == 3 ? nx : nx * int(dim.z), kind | (int(iA.y & 255u) << 8) | (f << 16)); vC0 = ROW(sr, 0); vC1 = ROW(sr, 1); vC2 = ROW(sr, 2); vC3 = ROW(sr, 6); if (kind == ${KIND.roof}) vC3.rgb = ROW(sr, 8).rgb;
    vH = f == 0 ? ivec2(nx - 1, 0) : f == 1 ? ivec2(0) : f == 5 ? ivec2(nx - 1 - vR.x, -1) : ivec2(vR.x, 1); // which house of a row the first column belongs to
    vec4 g = ROW(sr, 4), h = ROW(sr, 7); vec3 size = ROW(sr, 3).xyz; bool side = f < 2; vK = vec4(side ? g.xy : g.zw, h.xy); vS = vec3(side ? size.z : size.x, f == 2 || f == 3 ? size.z : size.y, float(side ? int(dim.z) : nx) + 1024.0 * dim.y); if (f == 2 || f == 3) vK.w = h.z; vC3.w += 4.0 * floor(dim.w);
    if (dim.y < 0.5) { int sd = int(iA.z >> 16); vI.yz = ivec2(0); vS.z = float(vR.z) + 1024.0 * float(vR.w); vC3.w = 4.0 * (floor(dim.w) + float(sd)); vC0.rgb *= 0.8 + 0.36 * dice(ivec3(sd, 3, 1)).x; if (kind == ${KIND.roof}) vC3.rgb *= 0.7 + 0.55 * dice(ivec3(sd, 1, 3)).y; } // outer town: no cells, height and colour per house
  #endif
  } else
#endif
  {
#ifndef WALL
    int first = int(iA.y & 0xFFFFu) * 4 + v; ivec2 at = ivec2((first * 2) & 1023, first >> 9); vec4 a = texelFetch(tQuad, at, 0), b = texelFetch(tQuad, at + ivec2(1, 0), 0); int code = int(b.z), nn = int(a.w); if (mode == ${MODE.ruin}) a.y = mix(b.x, a.y, texelFetch(tXf, ivec2(3, slot), 0).x);
    n = normalize((vec3(nn & 255, (nn >> 8) & 255, nn >> 16) - 127.0) / s); p = a.xyz;
    if (mode == ${MODE.cooling}) { float y = p.y, r = 0.72 + 0.28 * pow(abs(y - 0.76) / 0.76, 1.7); p.xz *= r; n.y = y < 0.76 ? 0.35 : -0.15; }
    else if (mode == ${MODE.hull}) { // extra = place along | place across << 5, seed = level | levels << 4 | form << 8
      int sd = int(iA.z >> 16); vec3 g = ROW(sr, 5).xyz; float row = float(extra >> 5) + 0.5 - g.z * 0.5, X = (float(extra & 31) + 0.5 + p.x) / g.x - 0.5, h = clamp((float(sd & 15) + p.y) / float((sd >> 4) & 15), 0.0, 1.0), k = clamp((-X - 0.24) / 0.26, 0.0, 1.0); int form = sd >> 8;
      if (abs(n.z) > 0.5) n = normalize(vec3((beam(X - 0.01, h, form) - beam(X + 0.01, h, form)) * 25.0 * g.z * s.z / (g.x * s.x), -0.12, sign(n.z))); p.z = beam(X, h, form) * (row + p.z) - row; if (form == 0) p.x -= k * h * h * 0.045 * g.x;
    } else if (mode == ${MODE.vault}) { // extra = strip, seed = strips; equal steps of the angle
      float c = float(int(iA.z >> 16)), row = float(extra) + 0.5 - c * 0.5, a = (row + p.z) / c * 3.14159; p.z = sin(a) * c * 0.5 - row; p.y *= cos(a); if (abs(n.x) < 0.5) n = normalize(vec3(0.0, cos(a) / s.y, sin(a) / (c * 0.5 * s.z))) * sign(n.y);
    }
  #ifdef KIT
    vBay = vec4(0.0, 0.0, 0.0, length(p.xz) / 4.2); // for heaps of rubble: 1 = where the mound ends
    if (mode == ${MODE.relief}) { vec4 bay = ROW(${BAY_ROW} + extra, 0); vBay = vec4((p + n * vec3(0.03, 0.03, 0.0)).xy / bay.xy, p.z, 1.0 - smoothstep(uSink.y, uSink.x, distance(cameraPosition, o))); p.z = p.z * vBay.w + 0.02; }
  #endif
    p *= s;
  #ifdef KIT
    bool flat_ = abs(n.y) > (mode == ${MODE.ruin} ? 0.0 : (code & 31) == 16 ? 0.6 : 0.999); t = flat_ ? normalize(vec3(1.0, 0.0, 0.0) - n * n.x) : normalize(cross(vec3(0.0, 1.0, 0.0), n)); // rubble is mapped from above: along the contour it would show rings
    vec3 h = cross(n, t); vUv = ((code & 0x40000) != 0 ? b.xy * vec2((s.x + s.z) * 0.5, (code & 31) == 16 ? (s.x + s.z) * 0.5 : s.y) : (flat_ && (code & 31) == 16 ? vec2(p.x, -p.z) : vec2(dot(p, t), dot(p, h))) + (mode == ${MODE.relief} ? vec2(0.0) : vec2(iA.z >> 16, (iA.z >> 20)) * 0.317)) / 2.5;
    int tint = (code >> 5) & 63; vec4 own = vec4(iA.w & 255u, (iA.w >> 8) & 255u, (iA.w >> 16) & 255u, iA.w >> 24) / 255.0; own.rgb *= own.rgb; vCol = tint < 3 ? vec4(ROW(sr, tint).rgb, 0.0) : tint < 5 ? own : uPal[tint]; vCol.rgb *= float((code >> 11) & 127) / 64.0; if (tint == 0 && ROW(sr, 6).w > 0.5) vCol.rgb *= houseHue(dice(ivec3((cell - int(ROW(sr, 8).w)) % int(ROW(sr, 5).x), int(ROW(sr, 5).w), 11))); vTrim = ROW(sr, 1).rgb; vAo = b.w;
    vI = ivec4(code & 31, mode, extra, int(state.w)); if ((code & 31) >= 24 && (code & 0x40000) != 0) { vUv = b.xy; if (mode == ${MODE.part}) { int k = int(iA.z >> 16); vUv = (vec2(k & 15, (k >> 4) & 15) + vUv) / vec2((k >> 8) & 15, k >> 12); } }
  #else
    if ((code & 31) == 30 || (code & 31) == 12 || (code & 31) == 24) GONE // railings are too thin for the shadow map; under a mound of rubble the ground would turn black between the crumbs; letters would throw the shadow of the whole board
    t = n;
  #endif
#endif
  }
  w = o + turnBy(q, p); n = turnBy(q, n); t = turnBy(q, t);
  if (slot > 0) { vec4 k = texelFetch(tXf, ivec2(0, slot), 0); w = turnBy(k, w - texelFetch(tXf, ivec2(1, slot), 0).xyz) + texelFetch(tXf, ivec2(2, slot), 0).xyz; n = turnBy(k, n); t = turnBy(k, t); }
#ifdef KIT
  if (mode == ${MODE.ruin}) { vec3 k = rudWay(w.xz); if (k.x < w.y) { w.y = k.x; n = normalize(vec3(-k.y, 1.0, -k.z)); t = normalize(vec3(1.0, 0.0, 0.0) - n * n.x); } }
#endif
#if defined(WALL) || defined(KIT)
  vW = w; vN = n; vT = t;
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const RELIEF = /* glsl */ `${SHARED}
uniform sampler2DArray tFaceA, tFaceB, tMat;
#define HEIGHT(h) ((h) * 2.0 - 0.25)
/** Shadow that the relief of a wall throws on itself: three looks at the height picture towards the sun. h = own height (m) over the glass, size = metres per bay. */
float selfShadow(vec3 uv, vec2 dx, vec2 dy, vec2 size, float h, vec3 T, vec3 B, vec3 N) {
  vec3 l = vec3(dot(uSunDir, T), dot(uSunDir, B), dot(uSunDir, N)); if (l.z < 0.02) return 1.0; vec2 k = clamp(l.xy / l.z, -5.0, 5.0) / size; float s = 0.0;
  s = max(s, HEIGHT(textureGrad(tFaceB, uv + vec3(k * 0.06, 0.0), dx, dy).w) - h - 0.06); s = max(s, HEIGHT(textureGrad(tFaceB, uv + vec3(k * 0.2, 0.0), dx, dy).w) - h - 0.2); s = max(s, HEIGHT(textureGrad(tFaceB, uv + vec3(k * 0.55, 0.0), dx, dy).w) - h - 0.55);
  return 1.0 - smoothstep(0.0, 0.05, s);
}
/** Large soft stains, 1 = clean. */
float stains(vec3 w) { float a = texture(tMat, vec3((w.x + w.z) * 0.021, w.y * 0.012, 13.0)).z; return 1.0 + (a - 0.5) * 0.9; }
`;

export const WALL_FRAGMENT = /* glsl */ `${RELIEF}
in vec3 vW, vN, vT; in vec2 vUv; flat in ivec4 vI, vR; flat in ivec2 vH; flat in vec4 vC0, vC1, vC2, vC3, vK; flat in vec3 vS;
uniform sampler2DArray tRoom;
/** What is behind an opening: the picture of a room, read where the line of sight meets floor, ceiling or wall. p = place in the opening (0..1), d = direction in room units (z inwards), k = room; deep: how far in that was. */
float deep;
vec3 room(vec2 p, vec3 d, int k, vec3 day, float lamp, float lod, bool flip) {
  vec3 i = 1.0 / (d + vec3(1e-4, 1e-4, 0.0)); vec2 e = (abs(i.xy) - (p * 2.0 - 1.0) * i.xy) * 0.5; float t = min(min(e.x, e.y), i.z); deep = min(d.z * t, 1.0); vec2 u = 0.5 + (p + d.xy * t - 0.5) / (1.0 + deep); if (flip) u.x = 1.0 - u.x;
  vec3 a = textureLod(tRoom, vec3(u, float(k)), lod).rgb, b = textureLod(tRoom, vec3(u, float(k + 16)), lod).rgb; return a * a * 1.8 * day + b * b * 0.62 * lamp;
}
void main() {
  vec3 N = normalize(vN), T = normalize(vT), B = cross(N, T), V = normalize(cameraPosition - vW); int kind = vI.w & 255, f = vI.w >> 16, only = (vI.w >> 8) & 255, seed = int(vC3.w) >> 2; vec2 rel = min(floor(vUv - vec2(vR.xy)), vec2(vR.zw) - 1.0); vec4 cs = cellAt(vI.x + int(rel.x) * vI.y + int(rel.y) * vI.z);
  vec3 wall = vC0.rgb, hue = vec3(1.0); if ((int(vC3.w) & 1) != 0) { hue = dice(ivec3(vH.x + int(rel.x) * vH.y, seed, 11)); wall *= houseHue(hue); hue = vec3(0.55 + 0.95 * hue.y); }
  float hurt = cs.z / 255.0, soot = cs.w / 255.0; vec3 into = vec3(-dot(V, T), -dot(V, B), max(dot(V, N), 0.04)); Surf s = rudSurf(vC0.rgb, N);
  if (kind == ${KIND.facade}) {
    float st = vUv.y * vK.z, row = floor(st), rows = floor(vS.z / 1024.0) * vK.z, along = mod(vS.z, 1024.0); bool ground = row < 0.5; float bpc = ground ? vK.x : vK.y, bx = vUv.x * bpc, col = floor(bx), nb = along * bpc; vec2 k = vec2(bpc, vK.z), dx = dFdx(vUv) * k, dy = dFdy(vUv) * k, size = vS.xy / k, m = fract(vec2(bx, st)); float lod = max(length(dx), length(dy));
    int plan = int(vC1.w), rc = ground ? 0 : row > rows - 1.5 ? 3 : row < 1.5 ? 1 : 2, cc = col < 0.5 || col > nb - 1.5 ? 7 : int(mod(col + float(seed & 7), vK.w)); vec4 pl = ROW(plan, rc * 8 + cc); vec3 r = dice(ivec3(int(col), int(row), seed * 8 + f)), sh = dice(ivec3(int(col) / 2, ground ? 0 : 1, seed * 8 + f)); int layer = only < 255 ? only : int(r.x < pl.z ? pl.y : pl.x);
    vec3 uv = vec3(bx, st, float(layer)); vec4 a = textureGrad(tFaceA, uv, dx, dy), b = textureGrad(tFaceB, uv, dx, dy), i0 = ROW(${BAY_ROW} + layer, 0), i1 = ROW(${BAY_ROW} + layer, 1); float tr = a.y, fr = a.z, gl = a.w, pane = gl * (1.0 - tr) * (1.0 - fr), open = gl * fr * (1.0 - tr);
    vec3 acc = uPal[44 + int(sh.x * 15.99)].rgb, base = (wall * (1.0 - tr) * (1.0 - fr) + vC1.rgb * tr * (1.0 - fr) + vC2.rgb * fr * (1.0 - tr) + acc * tr * fr) * a.x * 2.0; vec2 nn = b.xy * 2.0 - 1.0; s.normal = normalize(T * nn.x + B * nn.y + N * sqrt(max(1.0 - dot(nn, nn), 0.05)));
    float h = HEIGHT(b.w); rudSelf = lod < 0.6 ? selfShadow(uv, dx, dy, size, h, T, B, N) : 1.0; s.ao = b.z; s.rough = mix(0.86, 0.5, fr); s.rough = mix(s.rough, 0.28, gl * tr);
    float up = vUv.y * vS.y, dirt = vC0.w * (0.55 * smoothstep(2.2, 0.0, up) + 0.35) , st2 = stains(vW); base *= 1.0 - dirt * clamp(1.35 - st2, 0.0, 1.0); base *= 1.0 - 0.85 * soot * clamp(1.6 - st2 * 0.9, 0.0, 1.0); s.albedo = base * (1.0 - pane) * (1.0 - open);
    if (gl > 0.02) { // glass, or an opening without any
      float span = min(i0.w, nb), rx = (bx - (nb - floor(nb / span) * span) * 0.5) / span; vec2 p = vec2(fract(rx), m.y); vec3 rr = dice(ivec3(int(floor(rx)) + 91, int(row), seed * 8 + f)); int rm = int(i0.z); if (rm < 2) rm = rr.x < 0.5 ? 0 : rr.x < 0.72 ? 1 : rr.x < 0.84 ? 2 : rr.x < 0.95 ? 3 : 4; else if (rm > 4 && rm < 9) rm = 5 + int(rr.x * 4.99); else if (rm > 9 && rm < 13) rm = 10 + int(sh.y * 2.99);
      vec3 sky = rudAmbient(vW, N) * 0.3183099, d = into / vec3(size.x * span, size.y, 5.0); bool broken = r.z * 1.02 < hurt; float lamp = (rr.z < 0.62 ? 1.0 : 0.05) * uAir.z, night = uAir.z;
      float px = lod * 170.0 / span; vec3 in_ = room(p, d, rm, sky * (0.55 + 0.35 * rr.y) * (open > 0.5 || broken ? 1.5 : 1.0), lamp * 0.8, log2(max(px, 1.0)), rr.y > 0.5);
      vec2 q = m * size + into.xy / into.z * 0.09; float drop = r.y < 0.42 ? 0.0 : r.y > 0.94 ? 1.0 : (r.y - 0.42) * 1.3, edge = mix(i1.y, i1.x, drop) * size.y / i0.y; // blinds, curtains
      if (i1.y > 0.0 && !broken) {
        float fade = smoothstep(0.5, 0.12, lod), on = smoothstep(-0.01, 0.01, q.y - edge) * step(0.02, drop); vec3 cloth = mix(vec3(0.62, 0.60, 0.55), vec3(0.45, 0.42, 0.36), sh.z) * (0.86 + 0.14 * smoothstep(0.2, 0.5, abs(fract(q.y * 18.0) - 0.5)) * fade); if (rm > 4) { cloth = mix(vec3(0.60, 0.56, 0.48), mix(vec3(0.35, 0.16, 0.12), vec3(0.16, 0.22, 0.30), step(0.5, rr.x)), step(0.72, r.x)) * (0.8 + 0.2 * sin(q.x * 42.0) * fade); float side = abs(m.x - 0.5) * size.x; on = rr.z < 0.75 ? smoothstep(-0.01, 0.01, side - (0.2 + 0.5 * r.y) * 0.62) : on; }
        in_ = mix(in_, cloth * (sky * 0.75 + uSunColor * 0.3183099 * max(dot(N, uSunDir), 0.0) * 0.45 * rudSelf) + cloth * lamp * 0.22, on);
      }
      float far = smoothstep(0.25, 0.9, lod), lies = smoothstep(0.25, 0.6, N.y); vec3 g = vC3.rgb;
      if (broken) { // shards stay in the frame: triangles of twelve directions round a point near the middle, each as long as its own dice
        vec2 c = m - 0.5 - 0.35 * (r.xy - 0.5); float w = atan(c.y * size.y, c.x * size.x) * 1.9099 + r.x * 6.0, t = fract(w), k = fract(sin(floor(w) * 12.99 + r.y * 78.2) * 43758.5), tip = 0.2 + 0.6 * fract(k * 7.3), rim = min(min(m.x, 1.0 - m.x) * size.x, min(m.y, 1.0 - m.y) * size.y);
        pane *= step(rim, (0.05 + 0.9 * k * k * (1.0 - 0.75 * lies)) * min(t / tip, (1.0 - t) / (1.0 - tip))) * (1.0 - far); in_ *= 0.55;
      }
      in_ *= mix(1.0, 0.10, lies); // a piece of facade on its back has no room behind it, only rubble
      vec3 through = in_ * mix(vec3(1.0), g, 0.75) * mix(0.82, 0.34, vC2.w) * (1.0 - 0.9 * pow(1.0 - into.z, 4.0)); /* along the wall a pane shows the street, not the curtains */ s.emit = through * (gl * (1.0 - tr)) * mix(1.0, b.z, 0.5); float mirror = mix(0.055, 0.26, vC2.w) * (1.0 - 0.55 * lies); s.metal = pane; s.rough = mix(s.rough, 0.035 + 0.05 * far + 0.22 * lies, pane); s.albedo = mix(s.albedo, mix(vec3(1.0), g * 1.6, 0.4) * mirror, pane); s.ao = mix(s.ao, 0.35 + 0.65 * b.z, pane);
      s.normal = normalize(mix(s.normal, N, far * 0.6 * pane));
    }
  } else if (kind == ${KIND.roof} && vK.w > 99.0) { // tiles, shingle, sheet on a slope
    vec4 t = texture(tMat, vec3(vUv * vS.xy / 2.5, vK.w - 100.0)); vec2 nn = t.xy * 2.0 - 1.0; s.normal = normalize(T * nn.x + B * nn.y + N); s.albedo = vC3.rgb * t.z * 2.0 * (0.6 + 0.4 * stains(vW.xzy)); s.rough = t.w; s.ao = 0.95;
  } else if (kind == ${KIND.roof} || kind == ${KIND.under}) {
    vec2 m = vUv * vS.xy, u = m / vec2(10.0, 15.0) + vec2(seed & 15, seed & 7) * 0.31; float layer = kind == ${KIND.roof} ? vK.w : 8.0; if (kind == ${KIND.under}) u = m / vec2(2.5, 3.75); vec4 a = texture(tFaceA, vec3(u, layer)), b = texture(tFaceB, vec3(u, layer)); float fine = layer < 37.0 ? 13.0 : layer < 38.0 ? 21.0 : layer < 39.0 ? 0.0 : layer < 40.0 ? 11.0 : 1.0; vec4 t = texture(tMat, vec3(m / 2.5, fine)); vec2 nn = (t.xy + (b.xy - 0.5) * 0.7) * 2.0 - 1.0;
    vec3 col = layer < 37.0 ? uPal[23].rgb : layer < 38.0 ? uPal[24].rgb : layer < 39.0 ? vec3(0.60, 0.59, 0.56) : layer < 40.0 ? mix(vC0.rgb, uPal[22].rgb, 0.4) : vec3(0.42, 0.40, 0.37); if (kind == ${KIND.under}) col = vec3(0.36, 0.35, 0.33);
    s.albedo = mix(col * vC3.rgb * hue, uPal[8].rgb, a.y) * a.x * 2.0 * mix(1.0, t.z * 2.0, 0.85) * (1.0 - 0.55 * vC0.w * clamp(1.4 - stains(vW.xzy * 1.7), 0.0, 1.0)) * (1.0 - 0.8 * soot); s.normal = normalize(T * nn.x + B * nn.y + N); s.rough = mix(0.92, 0.45, step(38.5, layer) * step(layer, 39.5)); s.ao = 0.92;
  } else { // torn open
    vec2 m = fract(vUv - 1e-4 * vec2(greaterThanEqual(vUv - vec2(vR.xy), vec2(vR.zw)))) * vS.xy; float e = texture(tMat, vec3(vUv * 1.7 + float(seed & 31) * 0.17, 16.0)).z - 0.5, high = vS.y / vK.z; vec4 t = texture(tMat, vec3(vUv * vS.xy / 2.5, kind == ${KIND.floor} ? 12.0 : 16.0)); vec2 nn = t.xy * 2.0 - 1.0; s.normal = normalize(T * nn.x + B * nn.y + N * 0.8); vec3 r = dice(ivec3(int(vUv.x), int(vUv.y * vK.z), seed * 8 + f + 5)), rubble = uPal[26].rgb * t.z * 2.0;
    if (kind == ${KIND.floor}) { // carpet, parquet, lino or tiles under dust and rubble, and the line where a partition stood
      float part = vS.x * (0.36 + 0.28 * r.x), rim = min(min(m.x, vS.x - m.x), min(m.y, vS.y - m.y)), lies = e * 1.1 + 0.40 * (stains(vW.xzy * 2.3) - 1.0) + 0.22 * smoothstep(1.4, 0.1, rim), heap = max(smoothstep(0.03, 0.09, lies + (t.z - 0.5) * 0.45), step(abs(m.x - part), 0.07 + e * 0.2)); vec2 g = abs(fract(m / 0.6) - 0.5);
      vec3 finish = r.y < 0.4 ? mix(vec3(0.075, 0.09, 0.12), vec3(0.13, 0.115, 0.10), r.z) : r.y < 0.65 ? vec3(0.22, 0.135, 0.075) * (0.8 + 0.4 * fract(floor(m.x / 0.14) * 0.618)) : r.y < 0.85 ? vec3(0.19, 0.215, 0.20) : vec3(0.36, 0.35, 0.32) * (1.0 - 0.45 * step(0.485, max(g.x, g.y)));
      s.albedo = mix(mix(finish * (1.0 + e * 0.7), uPal[40].rgb * (0.85 + 0.3 * r.x), 0.72 * smoothstep(-0.34, 0.16, lies)), mix(rubble * 0.8, mix(vC0.rgb * 0.6, uPal[25].rgb, 0.4) * t.z * 2.0, t.w * 0.6), heap) * (1.0 - 0.75 * soot); heap = 0.12 + 0.88 * heap; s.normal = normalize(T * nn.x * heap + B * nn.y * heap + N); s.ao = 0.85; } // a veil of dust, and stones where it gets thick
    else {
      vec3 q = fract(r.yzx * 9.7 + 0.31); bool wide = q.x > 0.5; // no two rooms broke the same way: in half of them no partition reaches the edge
      float y = mod(m.y, high), part = vS.x * (0.30 + 0.40 * r.x), w = sin(m.x * 4.3 + q.z * 40.0), heap = 0.28 + e * 0.6 + max(q.y * 2.6 - 1.3, 0.0) * (0.55 + 0.35 * sin(m.x * 1.7 + q.y * 40.0) + 0.15 * w), slab = max(step(y, heap), step(high - 0.16 - e * 0.35, y));
      float hung = step(q.z, 0.2) * step(abs(y - high + 0.2 + 2.9 * clamp(m.x / vS.x * 1.6 - r.x, 0.0, 1.0)), 0.13 + e * 0.2), wall_ = wide ? 0.0 : step(abs(m.x - part), 0.09 + e * 0.14) * step(y, high * (0.15 + 1.2 * q.z) + 0.4 * w + e), ends = max(step(m.x, (r.y > 0.6 ? 0.34 : 0.07) + e * 0.5), step(vS.x - m.x, (q.y > 0.6 ? 0.30 : 0.07) + e * 0.5)), solid = max(max(slab, hung), max(wall_, ends));
      vec3 brick = mix(vC0.rgb, uPal[25].rgb, 0.4) * texture(tMat, vec3(m / 2.5, 2.0)).z * 2.0; s.albedo = mix(brick, rubble, max(max(slab, hung), step(abs(e), 0.06))) * (1.0 - 0.8 * soot); s.ao = 0.8;
      if (solid < 0.5) { bool left = m.x < part; vec2 a = wide ? vec2(0.0, vS.x) : left ? vec2(0.0, part) : vec2(part, vS.x), p = vec2((m.x - a.x) / (a.y - a.x), clamp((y - 0.3) / (high - 0.45), 0.0, 1.0)); int rm = int(ROW(${BAY_ROW} + int(ROW(int(vC1.w), 16).x), 0).z); if (rm < 2) rm = r.z < 0.6 ? 0 : 1; else if (rm > 4 && rm < 9) rm = 5 + int(r.z * 3.99); if (!left) rm = rm > 4 && rm < 9 ? 5 + (rm + 1) % 4 : rm < 5 ? 3 : rm;
        vec3 in_ = room(p, into / vec3(a.y - a.x, high, 6.0), rm, vec3(0.3183099 * (1.0 - 0.7 * soot)), 0.0, log2(max(length(fwidth(vUv)) * 90.0, 1.0)), r.y > 0.5); float nl = dot(N, uSunDir); // what comes in: half the sky, soon lost, and the sun as far as it reaches
        vec3 day = rudAmbient(vW, N) * (0.30 + 0.55 * q.y * q.y) * mix(1.3, 0.16, smoothstep(0.0, 0.85, deep)); if (nl > 0.0) day += uSunColor * (nl * rudShadow(vW, N) * 0.42 * smoothstep(0.62, 0.05, deep));
        s.emit = in_ * day * (0.45 + 0.65 * smoothstep(0.30, 0.62, texture(tMat, vec3(m * 0.31 + r.xy, 13.0)).z)) * mix(1.0, t.z * 2.0, 0.3) * mix(vec3(1.0, 0.90, 0.74), vec3(0.78, 0.88, 0.94), fract(r.x * 3.7 + r.z)); s.albedo = vec3(0.004); s.normal = N; s.rough = 1.0; } // dust in blotches, and not every wall is white
    }
  }
  gl_FragColor = vec4(rudShade(s, vW), 1.0);
}`;

export const KIT_FRAGMENT = /* glsl */ `${RELIEF}
in vec3 vW, vN, vT; in vec2 vUv; in vec4 vBay; in float vAo; flat in vec4 vCol; flat in vec3 vTrim; flat in ivec4 vI; uniform sampler2DArray tSign;${/uniform float uTime/.test(LIGHT_GLSL) ? '' : ' uniform float uTime;'}
void main() {
  vec3 N = normalize(vN), T = normalize(vT - N * dot(vT, N)), B = cross(N, T), col = vCol.rgb; int m = vI.x; Surf s = rudSurf(col, N); s.ao = vAo; float near = distance(cameraPosition, vW), soot = float(vI.w) / 255.0;
#ifdef CUT
  if (!gl_FrontFacing) { N = -N; s.normal = N; }
  if (m == 12 && vBay.w > 0.80 + 0.22 * texture(tMat, vec3(vUv, 12.0)).z + 0.5 * (texture(tMat, vec3(vUv * 0.61, 16.0)).z - 0.5)) discard; // the rim of a heap runs out in crumbs
  if (m == 30) { vec2 w = fwidth(vUv) * 2.5, g = abs(fract(vUv * 2.5 / vec2(0.115, 4.0)) - 0.5); float bar = clamp((0.13 - g.x) / max(w.x / 0.115, 1e-4) + 0.5, 0.0, 1.0); if (mix(bar, 0.0, smoothstep(0.14, 0.55, w.x / 0.115)) < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard; }
#endif
  if (m < 24) {
    bool mound = vI.y == ${MODE.ruin}; vec4 t = texture(tMat, vec3(m == 12 && !mound ? vUv * 2.0 : vUv, mound ? 12.0 : float(m))); vec2 nn = t.xy * 2.0 - 1.0; float kin = 0.0; // of rubble: how far a stone is brick or has the colour of the house
    if (m == 12) { kin = t.w; t.w = 0.93; }
    float px = max(fwidth(vUv.x), fwidth(vUv.y)); if (mound) { // the same stones once more, three times as large and turned: from some steps away blocks of up to two metres
      mat2 R = mat2(0.248, -0.186, 0.186, 0.248); vec4 u = textureGrad(tMat, vec3(R * vUv + vec2(0.37, 0.11), 12.0), R * dFdx(vUv), R * dFdy(vUv)); float far = 0.22 + 0.78 * smoothstep(0.0022, 0.0080, px); nn = nn * mix(1.0, 0.65, far) + (u.xy * 2.0 - 1.0) * mat2(0.84, -0.63, 0.63, 0.84) * far; t.z = 0.5 * pow(mix(2.0 * t.z, 0.6 + 0.8 * t.z, far) * mix(1.0, 0.3 + 1.4 * u.z, far), 1.4); kin = min(t.w * (1.0 - 0.6 * far) + u.w * far * 0.8, 1.0);
    }
    float close = mound ? smoothstep(0.0050, 0.0018, px) : m == 16 || m < 2 ? smoothstep(0.0018, 0.0006, px) : 0.0;
    if (m == 16 && !mound) nn *= 0.75; if (close > 0.0) { vec3 g = mound ? vec3(2.7, 0.21, 12.0) : vec3(5.3, 0.21, 16.0); vec4 c = textureGrad(tMat, vec3(vUv.yx * g.x + g.y, g.z), dFdx(vUv.yx) * g.x, dFdy(vUv.yx) * g.x); nn = nn * (1.0 - 0.35 * close) + (c.yx * 2.0 - 1.0) * 0.75 * close; t.z *= 1.0 + (c.z - 0.5) * (mound ? 1.1 : 0.8) * close; } // from two metres on: the grain of it, or it would be a blurred photograph
    float own = m == 2 ? step(0.955, t.w) : 0.0; s.normal = normalize(T * nn.x + B * nn.y + N * sqrt(max(1.0 - dot(nn, nn), 0.05))); s.albedo = mix(col, vTrim, own * 0.62) * t.z * 2.0; s.rough = m == 2 ? 0.88 : t.w; s.metal = vCol.a > 1.0 ? 0.0 : vCol.a * step(3.0, float(m)) * 0.75;
    if ((m == 6 || m == 7 || m == 11 || m == 14 || m == 15 || m == 22) ) { float rust = smoothstep(0.72, 0.90, t.w); s.albedo = mix(s.albedo, vec3(0.17, 0.075, 0.035) * t.z * 2.0, 0.75 * rust); s.metal *= 1.0 - rust; }
    if (vI.y >= ${MODE.ruin}) { // what has come down: dust on whatever faces the sky, and in the mound crumbs of everything a building is made of (extra: share of brick, how much of it burnt)
      float st = stains(vW.xzy * 5.0); vec3 dust = mix(uPal[40].rgb, uPal[26].rgb, clamp(st * 1.4 - 0.9, 0.0, 1.0)) * (0.36 + t.z * 0.95);
      if (mound) { vec2 k = vec2(vI.z & 15, vI.z >> 4) / 15.0; vec3 own = mix(col * 0.62, uPal[25].rgb * 1.1, min(1.0, k.x * 1.2 + 0.06)); s.albedo = mix(vec3(0.262, 0.258, 0.247), own, kin) * t.z * 2.0; s.albedo = mix(s.albedo, uPal[40].rgb * (0.32 + 1.2 * t.z), 0.5 * smoothstep(0.62, 1.02, s.normal.y + (st - 1.0) * 1.1)); s.albedo *= 1.0 - 0.75 * k.y * smoothstep(0.75, 1.2, st); s.rough = 0.95; s.metal = 0.0; }
      else { float k = smoothstep(0.0, 1.15, s.normal.y + (st - 1.0) * 1.5 + (t.z - 0.5) * 0.9) * float(vI.z) / 255.0; s.albedo = mix(s.albedo, dust, k); s.rough = mix(s.rough, 0.95, k); s.metal *= 1.0 - k; }
    }
#ifdef CUT
    if (m == 12) s.albedo = mix(s.albedo, uPal[25].rgb * t.z * 2.2, kin * 0.4) * (0.45 + 0.55 * smoothstep(0.15, 0.7, vAo)) * (0.75 + 0.5 * texture(tMat, vec3(vUv * 0.61, 16.0)).z); // dark between the slabs
#endif
  } else if (m == 24) { vec4 g = texture(tSign, vec3(vec2(float(vI.z & 1), float((vI.z >> 1) & 7)) * vec2(0.5, 0.125) + vUv * vec2(0.5, 0.125), float(vI.z >> 4))); 
    if (vI.z >= 64) { float k = clamp(fwidth(vUv.y) * float(textureSize(tSign, 0).y) * 0.125, 0.12, 1.0); g = vec4(mix(vec3(0.03), vec3(1.0), clamp((g.r - 0.45) / k + 0.5, 0.0, 1.0)), clamp((g.a - 0.55) / k + 0.5, 0.0, 1.0)); } // names of buildings: white with a dark rim, as sharp as the picture however near
#ifdef CUT
    if (g.a < 0.4) discard;
#endif
    s.albedo = mix(col, g.rgb, g.a); s.rough = 0.42; s.emit = s.albedo * uAir.z * 2.2; }
  else if (m == 28) { vec4 g = texture(tSign, vec3(vec2(float(vI.z & 1), float((vI.z >> 1) & 1)) * 0.5 + vUv * 0.5, float(vI.z >> 2))); s.albedo = g.rgb; s.rough = 0.5; s.emit = s.albedo * uAir.z * 1.6; }
  else if (m == 25) { s.metal = 1.0; s.albedo = vec3(0.13, 0.15, 0.16); s.rough = 0.05; s.normal = normalize(N + T * sin(vW.x * 1.7 + vW.y) * 0.004); }
  else if (m == 26) { s.albedo = vec3(0.75); s.emit = col * uAir.z * 7.0; }
  else if (m == 27) { s.albedo = col * 0.6; s.emit = col * uAir.z * 14.0 * step(0.45, fract(uTime * 0.55 + vW.x * 0.013)); }
  else if (m == 29) { float k = step(0.5, fract((vUv.x + vUv.y) * 4.0)); s.albedo = mix(vec3(0.03), vec3(0.62, 0.40, 0.03), k); s.rough = 0.6; }
  else if (m == 31) { s.albedo = vec3(0.012); s.rough = 1.0; }
  if (vI.y == ${MODE.relief}) { // the same occlusion and shadow as the flat wall behind has painted on
    vec4 i0 = ROW(${BAY_ROW} + vI.z, 0); vec3 uv = vec3(vBay.xy, float(vI.z)); vec2 dx = dFdx(vBay.xy), dy = dFdy(vBay.xy); vec4 b = textureGrad(tFaceB, uv, dx, dy), a = textureGrad(tFaceA, uv, dx, dy); s.ao = mix(1.0, b.z, 0.9); rudSelf = selfShadow(uv, dx, dy, i0.xy, max(vBay.z, 0.0) + 0.012, T, B, N); s.albedo *= mix(1.0, clamp(a.x * 2.0, 0.6, 1.2), abs(N.y) < 0.5 ? 0.6 : 0.2);
  }
  float dirty = clamp(1.32 - stains(vW), 0.0, 1.0); s.albedo *= 1.0 - 0.32 * dirty; s.albedo *= 1.0 - 0.85 * soot * clamp(1.2 - 0.6 * dirty, 0.0, 1.0);
  gl_FragColor = vec4(rudShade(s, vW), 1.0);
}`;

/** rudShade() with one more factor on the sun: the shadow a surface throws on itself. Goes away when the light library has it. */
export const selfShaded = (src: string): string => { if (/float rudSelf/.test(LIGHT_GLSL)) return src; const at = src.indexOf('vec3 rudShade('), body = src.slice(at).replace(/rudShadow\(wp, N\)/, 'rudSelf * rudShadow(wp, N)'); return `${src.slice(0, at)}float rudSelf = 1.0;\n${body}`; };
