/** Shaders of the vehicles. One vertex shader for all three programs: where a vehicle is, how it has been bent, which parts hang or are gone. */

import { GROW_GLSL } from '../land/grow.ts';

/** Numbers of a material's kind, see tools/cars/mats.py. */
const KINDS = ['PLAIN', 'PAINTED', 'GLASSY', 'LENSY', 'HEADL', 'TAILL', 'TURN', 'BEACON', 'SKIN', 'TYRE', 'MESH', 'INSIDE', 'STRIPE', 'REVERSE', 'SCREENY', 'BAG', 'SEAM'].map((k, i) => `#define K_${k} ${i}`).join('\n');

export const VERTEX = /* glsl */ `
${KINDS}
uniform highp usampler2D tWho; uniform int uFirst; // which vehicle: the list of this pass, and where in it this draw begins
attribute vec4 aPos; attribute vec2 aNor, aUv; attribute vec4 aInfo;
uniform highp sampler2D tCar, tBody, tType; uniform vec4 uMatA[64], uMatB[64]; uniform float uLane, uSpan, uNight; uniform int uFive; // 5, from outside: no driver writes the loop out, and Metal sees that it ends${GROW_GLSL}#ifdef DEPTH
uniform vec3 uSunDir;
#else
varying vec3 vW, vN, vO; varying vec4 vS; varying vec2 vUv; flat varying vec4 vA, vB, vC, vL;
#endif
// ── the vehicle in hand ──
vec4 tA, tB, tC, bS, bF, bP, bQ, bR, bX; vec4 gD[4], gN[4]; float gHit; bool gHurt;
vec4 carAt(int row, int k) { return texelFetch(tCar, ivec2((row & 63) * 4 + k, row >> 6), 0); }
vec4 bodyAt(int row, int k) { return texelFetch(tBody, ivec2((row & 63) * 16 + k, row >> 6), 0); }
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float tri(float x) { return abs(fract(x) - 0.5) * 4.0 - 1.0; }
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
/** Where a point of the undamaged car ends up. A function of the place alone, so nothing that touches comes apart. */
vec3 crush(vec3 o) {
  vec3 p = o, away = normalize(vec3(o.x, (o.y - tA.z * 0.5) * 1.25, 1e-3)); float seed = bF.w, c = bS.x; gHit = 0.0;
  for (int i = 0; i < 4; i++) { // each blow: the metal in front of it is pushed in and folds, like a concertina, over a length that grows with the depth
    float d = gD[i].w; if (d <= 0.005) break; vec3 n = gN[i].xyz, q = o - gD[i].xyz; float a = dot(q, n), s = length(q - n * a), f = 1.0 - smoothstep(gN[i].w * 0.35, gN[i].w, s), L = d * 1.9 + 0.35, w = clamp(1.0 - a / L, 0.0, 1.0) * f;
    float fold = tri(a * 4.6 + tri(dot(o, vec3(1.3, 1.9, 0.5)) + seed) * 0.30 + s * 0.35) + 0.45 * tri(a * 11.0 + s * 3.1 + seed); p += n * d * w + away * fold * min(d * 0.26, 0.075) * smoothstep(0.0, 0.25, w); gHit = max(gHit, w * min(1.0, d * 3.0 + 0.25));
  }
  float k = smoothstep(0.35, 1.25, c); // totalled again and again: the whole car buckles, shrinks and turns into a parcel
  if (k > 0.0) { float u = tri(o.z * 0.93 + tri(o.y * 0.7 + seed) * 0.21 + seed), v = tri(o.x * 0.81 + o.z * 0.47 + tri(o.y * 1.1) * 0.17); p += away * (u * v * 0.13 + 0.05 * tri(o.z * 2.7 + o.x * 1.9 + seed * 3.0)) * k; p.y += u * 0.07 * k; float z = smoothstep(0.62, 1.3, c); p.z *= 1.0 - 0.30 * z; p.x *= 1.0 - 0.10 * z; p.y *= 1.0 - 0.16 * z; gHit = max(gHit, k * 0.8); }
  float sq = bS.y; // something heavy came down on it: the cabin goes first
  if (sq < 0.995) { float b = tA.w, top = tA.z * sq, yb = min(b, top * 0.84), u = clamp((p.y - b) / (tA.z - b), 0.0, 1.2), e = 1.0 - sq; p.y = p.y < b ? p.y * (yb / b) : yb + (p.y - b) * (top - yb) / (tA.z - b); p.x *= 1.0 + e * 0.30 * u * (1.4 - u); p += vec3(tri(o.z * 1.7 + seed) * 0.10, tri(o.z * 0.9 + o.x * 0.7 + seed) * 0.05, tri(o.x * 1.3 + o.y) * 0.08) * e * smoothstep(0.0, 0.3, u + 0.15); gHit = max(gHit, e * u); }
  return p;
}
/** What hangs on hinges: the place of a part's hinge, and how far the part has swung in the planes zy, xy and xz. */
void hinge(int part, out vec3 h, out vec3 g) {
  float L = tA.x * 0.5, s = part == 9 || part == 15 ? 1.0 : -1.0; h = g = vec3(0.0);
  if (part == 4) { h = vec3(0.0, tC.x, tB.w); g.x = -bP.x; } else if (part == 5) { h = vec3(0.0, tA.w + 0.12, L - 0.62); g.x = bP.y; }
  else if (part == 6 || part == 7) { float a = part == 6 ? bQ.z : bQ.w, e = part == 6 ? 1.0 : -1.0; h = vec3(sign(a) * tA.y * 0.42, 0.62, e * (0.35 - L)); g.yz = a * vec2(0.55, 0.8 * e); }
  else if (part == 8 || part == 9 || part == 14 || part == 15) { h = vec3(s * tA.y * 0.49, 0.6, part < 10 ? tC.y : tC.z); g.z = -s * (part == 8 ? bP.z : part == 9 ? bP.w : part == 14 ? bQ.x : bQ.y); }
}
void main() {
  uint who = texelFetch(tWho, ivec2(uFirst + gl_InstanceID, 0), 0).r; int row = int(who & 2047u), slot = int((who >> 11) & 2047u) - 1, loose = int((who >> 22) & 63u) - 1;
  vec4 c0 = carAt(row, 0), c1 = carAt(row, 1), c2 = carAt(row, 2), c3 = carAt(row, 3), b0 = vec4(0.0), b1 = vec4(0.0, 0.0, 0.0, 1.0); int type = int(c2.x), part = int(aInfo.y * 255.0 + 0.5), mat = int(aInfo.x * 255.0 + 0.5), wi = int(aInfo.w * 255.0 + 0.5); float seed = c2.y;
  tA = texelFetch(tType, ivec2(0, type), 0); tB = texelFetch(tType, ivec2(1, type), 0); tC = texelFetch(tType, ivec2(2, type), 0);
  bS = vec4(0.0, 1.0, 0.0, 0.0); bF = vec4(0.0, 0.0, 0.0, seed); bP = bQ = bR = bX = vec4(0.0); gHurt = false; for (int i = 0; i < 4; i++) { gD[i] = vec4(0.0); gN[i] = vec4(0.0, 0.0, 1.0, 1.0); }
  if (slot >= 0) { b0 = bodyAt(slot, 0); b1 = bodyAt(slot, 1); bS = bodyAt(slot, 2); bF = bodyAt(slot, 3); bP = bodyAt(slot, 4); bQ = bodyAt(slot, 5); bR = bodyAt(slot, 6); bX = bodyAt(slot, 7); gHurt = bS.x > 0.01 || bS.y < 0.995; if (gHurt) for (int i = 0; i < 4; i++) { gD[i] = bodyAt(slot, 8 + i); gN[i] = bodyAt(slot, 12 + i); } }
  vec4 A = uMatA[mat & 63], B = uMatB[mat & 63]; int kind = int(B.z); vec3 o = aPos.xyz * uSpan, n = vec3(aNor, 1.0 - abs(aNor.x) - abs(aNor.y)), p = o; if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0); n = normalize(n);
  if (part == 26) { // a few pixels long: two boxes with the outline of the type
    vec4 l = texelFetch(tType, ivec2(3, type), 0); int y = int(aPos.y * 4.0 + 0.5), z = int(aPos.z * 8.0 + 0.5); bool tall = tA.z > 2.2; if (tall && abs(n.x) > 0.5) { A = uMatA[0]; B = uMatB[0]; kind = int(B.z); }
    o = p = vec3(sign(aPos.x) * tA.y * (y > 1 && !tall ? 0.40 : 0.48), y == 0 ? tB.z * 0.7 : y == 1 ? tA.w : tA.z * 0.985, z == 0 ? -0.49 * tA.x : z == 1 ? l.x : z == 2 ? l.y : z == 3 ? l.z : z == 4 ? l.w : 0.49 * tA.x);
  }
  // ── what happened to this part ──
  bool shade = mat > 61, beam = mat == 62; if (beam) p = o = vec3(aUv.x * 8.0, 0.03, -tA.x * 0.5 - 0.25 - aUv.y * 28.0); else if (shade) p = o = vec3(aUv.x * (tA.y + 1.1), 0.02, aUv.y * (tA.x + 1.1));
  bool wheel = part < 4 || part == 25; int lost = int(bF.x); bool gone = !shade && loose < 0 && part < 10 && ((lost >> part) & 1) == 1; if (loose < 0 && part > 10 && part < 14 && ((lost >> (part == 13 ? 10 : part)) & 1) == 1) gone = true;
  if (kind == K_BAG && bS.x < 0.22) gone = true; if (beam && (uNight < 0.05 || (slot < 0 ? c1.w < 2.0 : bR.z < 0.5 || mod(bR.w, 2.0) > 0.5))) gone = true; float burnt = bS.z, along = 0.0; gHit = 0.0;
  // every place that has to be crushed goes through this one loop: one copy of crush() in the program, or the driver compiles it for a second
  bool rolls = wheel && loose < 0; vec4 hb = wheel ? texelFetch(tType, ivec2(4 + wi, type), 0) : vec4(o, 0.0); vec3 at5[5], h5, g5; int count = 0; float hit = 0.0, fold = tB.w - (tB.w + tA.x * 0.5) * 0.46;
  vec3 t5 = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))), s5 = cross(n, t5);
  if (gHurt && !shade) { hinge(part, h5, g5); at5[0] = rolls ? hb.xyz : o; at5[1] = o + t5 * 0.035; at5[2] = o + s5 * 0.035; at5[3] = h5; at5[4] = vec3(0.0, tC.x, fold); count = rolls ? 1 : g5 == vec3(0.0) ? 3 : part == 4 && o.z < fold ? 5 : 4; }
  for (int i = 0; i < uFive; i++) { if (i >= count) break;
    #ifdef DEPTH
    if (i == 1 || i == 2) continue;
    #endif
    at5[i] = crush(at5[i]); if (i == 0) hit = gHit;
  }
  if (rolls) { // stays round: goes with its hub, steers, leans when the axle is bent
    vec4 h = hb; vec3 d = o - h.xyz; float spin = b0.w, lean = 0.0, steer = h.w > 0.5 ? bF.z : 0.0; vec3 hub = h.xyz;
    if (slot < 0 && int(c1.w) / 2 == 1) { float base = mod(c1.w, 2.0) < 0.5 ? c0.x : c0.z, sp = c1.y - c1.x; spin = mod(base - c1.x + c1.z * uLane, sp) * sign(c1.z) / tB.z; }
    float r = length(d.yz), rim = tB.z * 0.70; if (kind == K_TYRE && burnt > 0.55) { float e = smoothstep(0.55, 0.85, burnt); d.yz *= mix(1.0, min(1.0, (rim + 0.01) / max(r, 0.01)), e); }
    if (gHurt) { vec3 m = at5[0] - h.xyz; float a = length(m.xz); hub += vec3(m.x, clamp(m.y, -0.3, 0.15), m.z); lean = clamp((a * 1.1 + (1.0 - bS.y) * 1.2) * (h.x > 0.0 ? -1.0 : 1.0) * (0.35 + fract(seed * 13.0 + float(wi) * 0.31)), -1.0, 1.0); steer += clamp(a * 1.4 * (fract(seed * 5.0 + float(wi) * 0.71) - 0.5) * 2.0, -0.7, 0.7); }
    d.yz = rot2(d.yz, spin); n.yz = rot2(n.yz, spin); d.xy = rot2(d.xy, lean); n.xy = rot2(n.xy, lean); d.xz = rot2(d.xz, -steer); n.xz = rot2(n.xz, -steer); p = hub + d;
  } else if (gHurt && !shade) {
    p = at5[0];
    #ifndef DEPTH
    vec3 m = cross(at5[1] - p, at5[2] - p); n = dot(m, m) > 1e-12 ? normalize(m) : n;
    #endif
    if (count > 3) { // swings on its hinge; the bonnet folds in the middle as well
      vec3 d = p - at5[3]; if (count == 5) { d.zy = rot2(p.zy - at5[4].zy, bP.x * 1.35) + at5[4].zy - at5[3].zy; n.zy = rot2(n.zy, bP.x * 1.35); }
      d.zy = rot2(d.zy, g5.x); d.xy = rot2(d.xy, g5.y); d.xz = rot2(d.xz, g5.z); n.zy = rot2(n.zy, g5.x); n.xy = rot2(n.xy, g5.y); n.xz = rot2(n.xz, g5.z); p = at5[3] + d; if (part == 8 || part == 9) p.y -= abs(g5.z) * 0.06 * abs(d.z);
    } else if ((part == 11 || part == 12) && bS.x > 0.18) p.y -= 0.12 * smoothstep(0.18, 0.4, bS.x) * abs(abs(o.x) - tA.y * 0.5);
  }
  gHit = hit;
  if (part == 23 && slot < 0) { // the drum of a concrete mixer turns about its leaning axis
    const vec2 t = vec2(0.98163, 0.19081); vec3 d = p - vec3(0.0, 2.55, 0.35); float a = uLane * 0.8; d.yz = vec2(dot(d.yz, t), t.x * d.z - t.y * d.y); n.yz = vec2(dot(n.yz, t), t.x * n.z - t.y * n.y); d.xy = rot2(d.xy, a); n.xy = rot2(n.xy, a); p = vec3(d.x, 2.55 + t.x * d.y - t.y * d.z, 0.35 + dot(d.zy, t)); n.yz = vec2(t.x * n.y - t.y * n.z, dot(n.zy, t)); }
  if (!shade && burnt > 0.55 && loose < 0) p.y -= 0.075 * smoothstep(0.55, 0.85, burnt) * (tB.z / 0.34);
  if (bX.x != 0.0 && part != 24 && hb.z < 6.8 - tA.x * 0.5) { // the tractor of a lorry turns on its fifth wheel, 5.2 m behind the front bumper
    float c = cos(bX.x), s = sin(bX.x), z = 5.2 - tA.x * 0.5; p = vec3(c * p.x + s * (p.z - z), p.y, z - s * p.x + c * (p.z - z)); n = vec3(c * n.x + s * n.z, n.y, c * n.z - s * n.x); }
  // ── where it stands ──
  vec3 w; vec2 foot = b0.xz; float speed = 0.0;
  if (slot >= 0) { w = b0.xyz + turn(b1, p); n = turn(b1, n); }
  else {
    float yaw = c0.w, k = 1.0; vec3 at = c0.xyz; int m = int(c1.w), mode = m / 2, axis = m - mode * 2;
    if (mode == 1) { float base = axis == 0 ? at.x : at.z, q = c1.x + mod(base - c1.x + c1.z * uLane, c1.y - c1.x); k = clamp(min(q - c1.x, c1.y - q) / 5.0, 0.0, 1.0); if (axis == 0) at.x = q; else at.z = q; speed = abs(c1.z); if (!wheel && !shade) p.y += sin(uLane * (5.0 + seed * 3.0) + seed * 50.0) * 0.006 + sin(uLane * 1.7 + seed * 20.0) * 0.006; }
    foot = at.xz; float cy = cos(yaw), sy = sin(yaw); w = at + vec3(p.x * cy + p.z * sy, p.y, p.z * cy - p.x * sy) * k; n = vec3(n.x * cy + n.z * sy, n.y, n.z * cy - n.x * sy);
  }
  if (shade && slot >= 0) { float up = turn(b1, vec3(0.0, 1.0, 0.0)).y; w = vec3(b0.x, 0.0, b0.z) + turn(b1, vec3(p.x * (1.0 - 0.1 * bS.x), 0.0, p.z * (1.0 - 0.3 * smoothstep(0.62, 1.3, bS.x)))); w.y = bX.z + 0.02; along = clamp(up, 0.0, 1.0) * bX.y; } else along = 1.0;
  if (shade) w.y += 0.0004 * distance(cameraPosition, w); if (gone || !rudThere(foot)) w = vec3(0.0, -1e4, 0.0); // the shadow on the road rises a little with the distance, or the two fight for the pixel
  #ifdef DEPTH
  w -= uSunDir * ((who >> 28) > 2u ? 0.22 : (who >> 28) > 1u ? 0.12 : 0.05); // the sun sees a coarser car than we do: a little further from the light, or its roof would shade ours
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  #ifndef DEPTH
  // ── what it is made of ──
  uint rgb = uint(c2.z); vec3 paint = vec3(float((rgb >> 16) & 255u), float((rgb >> 8) & 255u), float(rgb & 255u)) / 255.0; paint *= paint * (paint * 0.305306011 + 0.682171111) + 0.012522878; paint = min(paint, vec3(0.74));
  vUv = aUv; if (kind == K_SKIN && A.b < 0.95 && A.r > 0.99) { float k = floor(seed * 3.999); vUv = k > 2.5 ? vec2(0.002, 0.127) : aUv + vec2(0.0, k * 0.125); } // three firms, or none
  if (kind == K_STRIPE) { float k = floor(seed * 31.99); vUv = (aUv + vec2(mod(k, 8.0), floor(k / 8.0))) * vec2(0.125, 0.03125); } // one of 32 number plates
  bool own = kind == K_SEAM || (A.r > 0.99 && (kind == K_PAINTED || kind == K_SKIN)); // the colour this one was ordered in, or a fixed one: white, school bus, cream
  vA = vec4(own ? paint : A.rgb, A.w); vB = vec4(beam ? 1.0 : own && kind == K_PAINTED && fract(seed * 11.7) > 0.35 ? 0.45 : B.x, B.y, B.z, seed); vC = vec4(bS.x, burnt, bS.w, float((who >> 28) > 1u)); // two of three are metallic
  if (mat == 63) { vUv = o.xz; vA = vec4(tA.yx * 0.5, 0.0, 0.0); }
  // lamps: brake, indicator, alarm, headlamps
  float brake = 0.0, blink = 0.0, on = uNight; int mode = int(c1.w) / 2; float t = uLane; bool right = o.x > 0.0;
  if (slot >= 0) { brake = bR.x; blink = bR.y; on *= bR.z; } else { if (mode == 2) brake = sin(t * (0.25 + 0.3 * seed) + seed * 60.0) > -0.35 ? 1.0 : 0.0; if (mode == 0) on = 0.0; if (mode == 1 && fract(seed * 17.0) < 0.05) blink = right == (fract(seed * 31.0) < 0.5) && fract(t * 1.4 + seed) < 0.5 ? 1.0 : 0.0; if (c3.x > 0.5) blink = max(blink, c3.x > 1.5 ? 1.0 : 0.0); }
  vL = vec4(brake, blink, on, slot >= 0 ? (o.z < 0.0 ? mod(bR.w, 2.0) : floor(bR.w * 0.5)) : 0.0); vW = w; vN = n; vO = o; vS = vec4(aPos.w, shade ? (tB.z > 0.42 ? 0.65 : 1.0) : aInfo.z, gHit, along); /* under a lorry, which stands higher, there is more light */ if (burnt > 0.4) vC.z = 1.0; else if (part == 20) vC.z = bS.x > 0.75 ? vC.z : min(vC.z, 0.43); // laminated: a windscreen goes white before it goes
  #endif
}`;

/** Bodywork, wheels, inside. */
export const SOLID = /* glsl */ `
${KINDS}
varying vec3 vW, vN, vO; varying vec4 vS; varying vec2 vUv; flat varying vec4 vA, vB, vC, vL; uniform sampler2D tGrit, tSkin; uniform float uTime;
void main() {
  int kind = int(vB.z + 0.5); vec3 N = normalize(vN), V = normalize(cameraPosition - vW), G = normalize(cross(dFdx(vW), dFdy(vW))); float dist = length(cameraPosition - vW); bool inner = dot(G, V) * dot(G, N) < 0.0; if (dot(N, V) < 0.0 && inner) N = -N;
  Surf s = rudSurf(vA.rgb, N); s.rough = vA.w; s.metal = vB.x; s.coat = vB.y; s.ao = vS.y; float near = 1.0 - smoothstep(14.0, 40.0, dist), seed = vB.w;
  vec3 a = abs(vN); vec2 uv = a.x > max(a.y, a.z) ? vO.zy : a.y > a.z ? vO.xz : vO.xy; vec3 grit = texture2D(tGrit, uv * 0.55 + seed).rgb, more = texture2D(tGrit, vC.y > 0.02 ? uv * 0.17 + seed * 3.1 : vC.x > 0.01 ? uv * vec2(0.11, 1.7) + 0.2 : uv * 9.0).rgb; // a second look for what this one has: clouds of rust, streaks, or flakes
  if (inner && kind == K_PAINTED) { s.albedo = vec3(0.035); s.rough = 0.8; s.coat = 0.0; s.ao *= 0.6; } // the back of the sheet metal: lining, sound proofing
  else if (kind == K_PAINTED && vB.x > 0.4) { float light = dot(vA.rgb, vec3(0.33)); s.rough = 0.40; s.albedo *= 1.1 + (more.g - 0.5) * 0.7 * (1.0 - smoothstep(3.0, 9.0, dist)) * step(vC.x, 0.01) * smoothstep(0.01, 0.1, light); } // metallic: the flakes show from close by
  else if (kind == K_SEAM) { s.albedo = mix(vec3(0.004), vA.rgb * 0.7, smoothstep(2.0, 11.0, dist) * 0.72); s.coat = 0.5; s.rough = 0.6; }
  else if (kind == K_TYRE) { float r = vUv.y, tread = step(0.40, r) * step(r, 0.66); s.albedo *= 0.8 + 0.5 * grit.r; s.albedo *= 1.0 - tread * 0.7 * step(0.5, fract(vUv.x * 64.0 + abs(r - 0.53) * 9.0)) * near; }
  else if (kind == K_MESH) { vec2 q = vO.xy * vec2(46.0, 80.0); q.x += step(1.0, mod(q.y, 2.0)) * 0.5; vec2 f = abs(fract(q) - 0.5); float hole = smoothstep(0.42, 0.34, max(f.x, f.y)); s.albedo = mix(vec3(0.03), vec3(0.002), hole * near); s.rough = 0.4; s.ao *= mix(1.0, 0.3, hole * near); }
  else if (kind == K_STRIPE || kind == K_SKIN) { vec4 q = texture2D(tSkin, vUv); s.albedo = mix(vA.rgb, q.rgb, kind == K_SKIN ? q.a : 1.0); }
  else if (kind == K_SCREENY) s.emit += (vA.r > 0.5 ? vA.rgb : vec3(0.02, 0.05, 0.08)) * uAir.z * (1.0 - vC.x);
  if (kind == K_INSIDE) s.ao = mix(s.ao, 1.0, 0.25 + 0.2 * vC.z); // light falls in through the windows, and more of it where one is gone
  if (vC.w > 0.5 && (kind == K_HEADL || kind == K_TAILL)) s.albedo *= 0.35; // from afar a lamp by day is a dark hole with a pane on it, not a white label
  float lamp = 1.0 - vL.w; // a broken lamp stays dark
  if (kind == K_HEADL) s.emit += vec3(9.0, 8.6, 7.6) * vL.z * lamp; else if (kind == K_TAILL) { vec2 f = fract(vO.xy * 60.0); s.albedo *= 0.75 + 0.5 * f.x * near; s.emit += vec3(1.6, 0.05, 0.02) * (vL.x * 1.2 + vL.z * 0.35) * lamp; } else if (kind == K_TURN) s.emit += vec3(2.4, 0.85, 0.05) * vL.y * lamp;
  else if (kind == K_BEACON) { float f = fract(uTime * 1.9 + seed), on = vO.x < 0.0 ? step(f, 0.5) : step(0.5, f); s.emit += vA.rgb * 22.0 * on * step(0.25, fract(f * 6.0)) * step(0.5, vL.y + step(0.02, vC.x)) * (1.0 - smoothstep(0.5, 0.7, vC.x)) * (1.0 - vC.y); }
  // road dirt from below, dust from above
  if (!inner && kind != K_INSIDE) { float low = smoothstep(0.62, 0.12, vO.y + (grit.r - 0.5) * 0.35) * (0.25 + 0.75 * fract(seed * 3.7)), top = smoothstep(0.75, 1.0, vN.y) * (0.035 + 0.05 * grit.g) * (0.4 + 1.2 * fract(seed * 5.3)), d = clamp(low * 0.75 + top, 0.0, 0.85); s.albedo = mix(s.albedo, vec3(0.13, 0.112, 0.09), d); s.rough = mix(s.rough, 0.9, d); s.coat *= 1.0 - d; s.metal *= 1.0 - d; }
  float hit = vS.z; if (hit > 0.02 && !inner) { // scratched to the primer and to the metal, creases catch the light
    bool tank = s.metal > 0.9; float h = texture2D(tGrit, uv * (tank ? 0.24 : 0.9) + 0.37).b, streak = more.g; // streaks along the car, chips, and the paint cracks off where the sheet is folded
    s.coat *= 1.0 - 0.75 * smoothstep(0.2, 0.7, hit); s.rough = mix(s.rough, tank ? 0.36 : 0.62, smoothstep(0.2, 0.7, hit)); float e = min(hit, 0.72) * 0.72 + max(grit.g, streak) * 0.72 + (1.0 - h) * 0.17 * hit - 0.90, primer = smoothstep(0.0, 0.05, e), bare = smoothstep(0.13, 0.20, e); if (kind == K_PAINTED) { s.albedo = mix(mix(s.albedo, vec3(0.20, 0.188, 0.175), primer), vec3(0.30), bare); s.metal = mix(s.metal * (1.0 - primer), 0.8, bare); s.coat *= 1.0 - primer; s.rough = mix(mix(s.rough, 0.68, primer), 0.5, bare); } vec3 dx = dFdx(vW), dy = dFdy(vW), r1 = cross(dy, N), r2 = cross(N, dx); float det = dot(dx, r1); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); s.normal = normalize(abs(det) * N - g * (tank ? 0.024 : 0.035) * hit * near); /* polished steel shows every dent: few and wide ones, or it is a sheet of kitchen foil */ }
  float b = vC.y; if (b > 0.02) { float big = more.r, m = smoothstep(0.0, 0.25, b * 1.25 - grit.r * 0.45), up = smoothstep(0.3, 0.9, N.y), hot = smoothstep(0.5, 0.95, b), bare = float(kind == K_PAINTED); // soot first; where it burnt longest the metal is bare: rust on the sides, pale and chalky on top
    float rust = hot * bare * smoothstep(0.34, 0.56, big * 0.7 + grit.r * 0.45 - up * 0.10 - smoothstep(0.45, 0.15, vO.y) * 0.3), pale = hot * bare * smoothstep(0.46, 0.66, more.b * 0.7 + grit.r * 0.3 + up * 0.14);
    vec3 c = mix(vec3(0.026, 0.024, 0.0225) * (0.5 + grit.r), mix(vec3(0.050, 0.021, 0.012), vec3(0.21, 0.082, 0.032), grit.r * grit.r + grit.g * 0.3), rust); c = mix(c, vec3(0.27, 0.255, 0.24) * (0.65 + 0.6 * grit.r), pale * 0.85); s.albedo = mix(s.albedo, c, m); s.rough = mix(s.rough, 0.95, m); s.metal *= 1.0 - m; s.coat *= 1.0 - m; }
  gl_FragColor = vec4(rudShade(s, vW), 1.0);
}`;

/** Glass, lamp covers and the soft shadow under each car. Blended by plain mixing (colour, share), so that it also works where the buffer is encoded. */
export const CLEAR = /* glsl */ `
${KINDS}
varying vec3 vW, vN, vO; varying vec4 vS; varying vec2 vUv; flat varying vec4 vA, vB, vC, vL; uniform sampler2D tGrit; uniform float uTime;
void main() {
  int kind = int(vB.z + 0.5);
  if (vB.x > 0.5) { vec2 q = vUv * vec2(8.0, 28.0); float d = q.y + 0.6; vec2 b = vec2(q.x - 0.62, q.x + 0.62) / (0.42 + d * 0.20); float light = dot(exp(-b * b), vec2(1.0)) / (1.0 + d * d * 0.035) * smoothstep(0.0, 0.8, q.y) * (1.0 - smoothstep(8.0, 14.0, q.y)); gl_FragColor = vec4(vec3(1.0, 0.93, 0.80) * 0.26, min(light * 0.5, 0.6) * vL.z * vS.w); return; } // headlamps on the road, by night
  if (vB.z < 0.5) { vec2 q = abs(vUv) - vA.xy + 0.35; float e = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.35, k = clamp(1.0 - e / 0.5, 0.0, 1.0); gl_FragColor = vec4(0.0, 0.0, 0.0, (e < 0.0 ? mix(0.40, 0.80, min(1.0, -e / 0.4)) : 0.40 * k * k) * vS.w * vS.y); return; } // how much sky the ground under a car and beside it has lost; e = metres from its outline
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW); if (dot(N, V) < 0.0) N = -N; float nv = max(dot(N, V), 0.0), F = 0.04 + 0.96 * pow(1.0 - nv, 5.0), broken = vC.z; vec3 grit = texture2D(tGrit, (abs(vN.x) > 0.6 ? vO.zy : vO.xy) * 1.4 + vB.w).rgb;
  float tint = kind == K_LENSY ? 0.06 : vA.x < 0.01 || vC.w > 0.5 ? 0.88 : 0.30; /* nothing is behind the panes of the far level */ vec3 body = kind == K_LENSY ? vec3(0.3) : vec3(0.012, 0.016, 0.015); float milk = 0.0;
  if (broken > 0.01) { float gone = smoothstep(0.45, 0.8, broken) * 1.4 - grit.g * 0.4, rim = vS.x; if (gone > 0.3 && rim > 0.018 + 0.05 * grit.g * grit.r) discard; float web = smoothstep(0.35, 0.75, grit.g + broken * 0.5); milk = web * smoothstep(0.0, 0.3, broken) * 0.75; }
  Surf s = rudSurf(mix(body, vec3(0.62, 0.68, 0.68), milk), N); s.rough = mix(0.03, 0.5, milk); s.ao = 1.0; float a = clamp(mix(tint, 0.9, milk) + F * (1.0 - milk), 0.0, 1.0); vec3 R = reflect(-V, N), sun = uSunColor * rudShadow(vW, N); float nl = max(dot(N, uSunDir), 0.0);
  vec3 c = s.albedo * 0.3183 * (sun * nl + rudAmbient(vW, N)) * mix(tint, 0.9, milk) + rudReflect(vW, R, s.rough) * F + sun * nl * min(rudGgx(0.07, max(dot(N, normalize(V + uSunDir)), 0.0), max(nl, 0.05), max(nv, 0.05)), 200.0) * 0.05 * (1.0 - milk);
  gl_FragColor = vec4(rudFog(c / max(a, 0.02), vW, cameraPosition, 1.0), a);
}`;
