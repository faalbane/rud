/**
 * Everything between the houses. The fragment shader first works out where it is (carriageway, kerb, pavement, what kind of plot), then what lies there: one main
 * material, one that shows through or is laid over it, joints, paint. Only then are the pictures read, in one place, at most eleven times:
 * clouds 2, main material 2, second material 1, walls 1, features 1, lettering 1, shore 1 (only by the water), damage 1 (3 more inside it), fuel 1.
 */
import type * as THREE from 'three';
import { rudMaterial } from '../light/index.ts';
import { KERB } from './height.ts';
import { FILTER_GLSL, HURT_GLSL, LAND_FIELD_GLSL, layerDefines, MATERIAL_GLSL, NOT_YET_GLSL, WILD_GLSL, WOUND_GLSL } from './surface.ts';
import { SPAN, TEXELS } from './tiles.ts';

const VERTEX = /* glsl */ `
attribute float aTile, aZone; uniform highp sampler2D tTile; uniform vec4 uTile;
varying vec3 vW, vN; varying vec2 vB, vK; centroid varying float vFace; flat varying float vZone; flat varying vec4 vRoad, vInfo, vGroup, vSeed, vCross;
${LAND_FIELD_GLSL}${HURT_GLSL}
void main() {
  int id = int(aTile + 0.5), col = id % ${SPAN}, row = id / ${SPAN}; ivec2 t = ivec2(col * ${TEXELS}, row);
  vRoad = texelFetch(tTile, t, 0); vInfo = texelFetch(tTile, t + ivec2(1, 0), 0); vGroup = texelFetch(tTile, t + ivec2(2, 0), 0); vSeed = texelFetch(tTile, t + ivec2(3, 0), 0); vCross = texelFetch(tTile, t + ivec2(4, 0), 0);
  vec2 p = position.xz, a = abs(p), s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0); bvec2 has = bvec2((p.x < 0.0 ? vRoad.x : vRoad.y) > 0.5, (p.y < 0.0 ? vRoad.z : vRoad.w) > 0.5);
  if (!(has.x && has.y)) { // a side without a street: the plot goes on to the edge of the square, the corner is square
    vec2 v = a - 35.0; if (min(v.x, v.y) > 0.0) { float l = length(v), m = max(v.x, v.y); if (l < 3.01) a = 35.0 + v * l / m; }
    if (!has.x) a.x = a.x < 30.0 ? a.x * 1.3333333 : min(a.x + 10.0, 48.0); if (!has.y) a.y = a.y < 30.0 ? a.y * 1.3333333 : min(a.y + 10.0, 48.0);
  }
  vec2 b = a * s, w = uTile.xy + (vec2(float(col), float(row)) + 0.5) * uTile.z + b;
  int kind = int(vInfo.x + 0.5); float y = position.y;
  if (y > 0.0) {
    float al = min(uv.x, 74.712 - uv.x), low = 0.0; // metres from the middle of this side of the plot
    if (has.x && has.y) low = smoothstep(31.0, 32.0, al) * (1.0 - smoothstep(34.6, 36.2, al));
    if (kind == 3 || kind == 4 || kind == 5 || kind == 8) low = max(low, 1.0 - smoothstep(4.0, 5.0, al));
    y *= ${KERB.toFixed(3)} * (kind == 9 ? 0.0 : 1.0 - 0.88 * low * smoothstep(-1.5, -0.16, uv.y) * step(-15.0, uv.y));
  }
  vec4 l = landAt(w); vN = vec3(0.0, 1.0, 0.0); if (vInfo.w > 0.5) { y += heightOf(l); vN = normalize(vec3(heightOf(landAt(w - vec2(9.0, 0.0))) - heightOf(landAt(w + vec2(9.0, 0.0))), 18.0, heightOf(landAt(w - vec2(0.0, 9.0))) - heightOf(landAt(w + vec2(0.0, 9.0))))); }
  if (kind == 9 && vInfo.z > 0.5) y -= wildDrop(l); if (uHurts > 0.5 && hurtEdge(w, 2) < 0.99) y += dent(hurtLevel(w, 2).a);
  vB = b; vK = vec2(uv.x * s.x * s.y, uv.y); vZone = aZone; vFace = 1.0 - normal.y; vW = vec3(w.x, y, w.y); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vW, vN; varying vec2 vB, vK; centroid varying float vFace; flat varying float vZone; flat varying vec4 vRoad, vInfo, vGroup, vSeed, vCross;
uniform sampler2D tGlyph, tWall; uniform highp sampler2D tFeat; uniform vec4 uTile; uniform vec4 uSite; uniform int uStyle; uniform float uHand; // 0 American, 1 European, 2 Japanese; 1 = drive on the right, -1 = left
${FILTER_GLSL}${MATERIAL_GLSL}${NOT_YET_GLSL}${LAND_FIELD_GLSL}${WILD_GLSL}${HURT_GLSL}${WOUND_GLSL}
/** Yards and car parks are mended in rectangles. x: this one is newer, y: distance to its edge, metres. */
vec2 relaid(vec2 b, vec2 z, float seed, float share) { vec2 q = (b + 48.0) / z, id = floor(q), e = (0.5 - abs(q - id - 0.5)) * z; float n = step(1.0 - share, h21(id + seed * 71.0)); return vec2(n, min(e.x, e.y)); }
/** Sign n of the lettering atlas at uv 0..1 (x to the right, y down), w = width of a pixel in uv. */
float sign_(int n, vec2 uv, vec2 w) { if (n < 0 || min(uv.x, uv.y) < 0.0 || max(uv.x, uv.y) > 1.0) return 0.0; float d = textureGrad(tGlyph, (uv * 0.96 + 0.02 + vec2(float(n % 8), float(n / 8))) * 0.125, vec2(w.x, 0.0) * 0.125, vec2(0.0, w.y) * 0.125).r; return clamp((d - 0.5) * 0.22 / max(max(w.x, w.y), 0.004) + 0.5, 0.0, 1.0); }
#define LET(a) (a - 65)
/** Letter i of word w, -1 = none. */
int letter(int w, int i) {
  const int T[56] = int[56](LET(83), LET(84), LET(79), LET(80), -1, -1, -1,  LET(79), LET(78), LET(76), LET(89), -1, -1, -1,  LET(66), LET(85), LET(83), -1, -1, -1, -1,  LET(83), LET(76), LET(79), LET(87), -1, -1, -1,  LET(80), LET(65), LET(89), LET(65), LET(78), LET(84), -1,  36, 37, 38, -1, -1, -1, -1,  39, 40, -1, -1, -1, -1, -1,  30, 26, -1, -1, -1, -1, -1);
  return T[w * 7 + i];
}
void main() {
  vec2 P = vW.xz, dx = dFdx(P), dy = dFdy(P), kx = dFdx(vK), ky = dFdy(vK), b = vB, a = abs(b), fw = max(abs(dx) + abs(dy), vec2(4e-4)); float f = max(fw.x, fw.y);
  if (notYet(P)) discard; int kind = int(vInfo.x + 0.5); float coast = 400.0; vec4 field = vec4(0.0); if (vInfo.z > 0.5) { field = landAt(P); coast = shoreOf(field); if (coast < 0.18 && !(kind == 9 && field.b < 0.5)) discard; }
  bvec2 has = bvec2((b.x < 0.0 ? vRoad.x : vRoad.y) > 0.5, (b.y < 0.0 ? vRoad.z : vRoad.w) > 0.5); vec2 ex = vec2(has.x ? 38.0 : 64.0, has.y ? 38.0 : 64.0); float R = has.x && has.y ? 3.0 : 0.0;
  vec2 q = a - ex + R; float kd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - R; // metres outside the kerb line
  int zone = int(vZone + 0.5); if (kd < -0.25) zone = 2; if (kind == 9 && zone == 1) zone = kd > -0.02 ? 0 : 2; // the first also for the skirt under a side without a street
  float verge = 9.0; if (kind == 9 && zone == 0 && max(b.x < 0.0 ? vRoad.x : vRoad.y, b.y < 0.0 ? vRoad.z : vRoad.w) > 5.5) { // a country road: 14 m of asphalt with ragged edges, a gravel shoulder, then whatever grows there
    vec2 c = 48.0 - a, e = c - 7.1; verge = has.x && has.y ? (max(e.x, e.y) < 6.0 ? 6.0 - length(6.0 - e) : min(e.x, e.y)) : has.x ? e.x : e.y; verge += (textureLod(tNoise, P / 5.0, levelOf(f / 5.0)).r - 0.5) * 0.35; if (verge > 0.0) zone = 2; }
  vec4 nA = texture2D(tNoise, P / 16.0), nB = texture2D(tNoise, mat2(0.8, 0.6, -0.6, 0.8) * P / 71.0); nA.a *= smoothstep(0.42, 0.68, nB.g); // spots of oil and gum: here a lot, there none
  float crack = inside(nA.b * 0.2 - 0.0045, f) * clamp(0.02 / f, 0.0, 1.0);

  // what lies here: main material (la at pa), another one over it (lb, share kb), their tints, joints, slopes of its own, paint
  int la = M_concrete, lb = -1; mat2 ra = mat2(1.0); vec2 pa = P, dax = dx, day = dy; vec3 ta = vec3(1.0), tb = vec3(1.0); float kb = 0.0, soft = 0.0, two = 1.0, dark = 1.0, ro = 0.0, metal = 0.0, ao = 1.0, damp = 0.0, worn = 1.0, flat_ = 1.0, por = 1.0, bed = 0.0; vec2 tilt = vec2(0.0); vec3 pc = vec3(0.74, 0.735, 0.71); float pk = 0.0;
  vec3 yellow = vec3(0.62, 0.335, 0.03);
  bool green = false;

  if (zone == 0) { // ───────── the carriageway
    kd = max(kd, 0.0);
    bool inX = has.x && a.x > 38.0, inZ = has.y && a.y > 38.0, cross_ = inX == inZ, ns = inX; vec2 sg = vec2(b.x < 0.0 ? -1.0 : 1.0, b.y < 0.0 ? -1.0 : 1.0);
    int corner = (b.x > 0.0 ? 1 : 0) + (b.y > 0.0 ? 2 : 0); float jc = vCross[corner], code = ns ? (b.x < 0.0 ? vRoad.x : vRoad.y) : (b.y < 0.0 ? vRoad.z : vRoad.w), seed = ns ? (b.x < 0.0 ? vSeed.x : vSeed.y) : (b.y < 0.0 ? vSeed.z : vSeed.w); int cls = int(code - 0.5);
    float lat = ns ? b.x - 48.0 * sg.x : b.y - 48.0 * sg.y, t = ns ? -b.y : b.x, al = 48.0 - abs(t), ax = abs(lat); vec2 fa = ns ? fw : fw.yx; float way = ns ? sg.x : sg.y, end = t > 0.0 ? 1.0 : 0.0; // lat: across, from the centre line; t: along, forwards for whoever keeps on the positive side
    bool appr = lat * t * uHand > 0.0; if (cross_) { seed = fract(jc * 0.377); cls = jc > 4.5 ? 1 : jc > 2.5 ? 0 : 2; al = 0.0; }
    float s2 = fract(seed * 57.31), s3 = fract(seed * 131.7), s4 = fract(seed * 311.9 + end * 0.37), lx = ax < 3.43 ? ax - 1.75 : ax - 5.1; bool body = !cross_ && ax < 7.3;
    la = cls == 1 || (cls == 0 && s2 > 0.62) || (uStyle == 2 && cls != 4) ? M_asphaltNew : M_asphaltOld; bool old = la == M_asphaltOld; ta = vec3((old ? 0.94 : 1.22) + 0.22 * (s3 - 0.5)); if (cls == 4 && old) ta *= 1.14;
    // laid again here and there: trenches along the street, squares, a seam of tar around each
    lb = old ? M_asphaltNew : M_asphaltOld; tb = vec3(old ? 1.08 : 0.80); float dp;
    if (cross_) { vec2 c = 48.0 - a; dp = seed > 0.5 ? box(c, vec2(4.0 + 5.0 * s2, 9.0)) : 9.0; }
    else { float l0 = (s2 - 0.5) * 13.0, len = 8.0 + 34.0 * s3, c0 = (s4 - 0.5) * 40.0; dp = box(vec2(lat - l0, t - c0), vec2(0.42 + 0.4 * s4, len)); dp = min(dp, box(vec2(lat - (s4 > 0.5 ? 1.75 : -5.1), t + 28.0 * (s2 - 0.5) - 12.0 * end), vec2(1.6, 2.2 + 5.0 * s3))); if (s3 > 0.45) dp = min(dp, box(vec2(lat + 4.0, t - c0 - len), vec2(6.0 * s2 + 3.0, 0.55))); }
    kb = inside(dp + (nA.g - 0.5) * 0.02, f); float seal = bar(dp + 0.01, 0.022 + 0.018 * nA.r, f) * (old ? 1.0 : 0.55);
    if (cls == 2 && !cross_ && uStyle != 1) { lb = M_plates; tb = vec3(1.12); kb = 0.86 * smoothstep(0.56, 0.68, nB.g * 0.62 + nA.r * 0.22 + 0.14 * exp(-lx * lx)); seal = 0.0; }
    if (cls == 5) { la = M_asphaltOld; ta = vec3(1.02); seal *= 0.6; if (uTile.w > 0.5) { la = M_snow; ta = vec3(0.78, 0.80, 0.84); kb = 0.0; seal = 0.0; } }
    if (cls == 3) { la = M_concrete; ta = vec3(0.70, 0.69, 0.67); lb = M_asphaltNew; kb *= step(0.4, s2); vec2 z = vec2(3.36, 6.0), g = vec2(lat, t) / z, id = floor(g); float j = max(dash(lat + 0.01, z.x, 0.022, fa.x), dash(t + 0.01, z.y, 0.022, fa.y)); dark *= 1.0 - 0.75 * j * (1.0 - kb); ta *= 0.9 + 0.22 * h21(id + seed * 99.0); }
    bool sett = uStyle == 1 && (cls == 2 || (!cross_ && ax > 7.42)); if (sett) { la = M_cobble; ta = cls == 2 ? vec3(0.95, 0.96, 1.0) : vec3(0.86); kb = 0.0; seal = 0.0; two = 0.0; if (!ns && !cross_) { ra = mat2(0.0, 1.0, 1.0, 0.0); } pa = ra * P; dax = ra * dx; day = ra * dy; pa.x += floor(pa.y / 1.6) * 0.7123 * 1.6; }
    // two tracks polished by tyres, oil down the middle, both darker where cars wait
    float wait = appr ? smoothstep(40.0, 17.0, al) * step(12.0, al) : 0.0, tr = body ? exp(-pow((abs(lx) - 0.80) * 2.7, 2.0)) : 0.0, drip = body ? exp(-lx * lx * 5.5) * (0.35 + 0.9 * nA.r) : 0.0;
    if (cross_) { float r = length(48.0 - a - 13.0); tr = 0.55 * exp(-pow((r - 9.0) * 0.45, 2.0)); }
    dark *= 1.0 - tr * (old ? 0.13 : 0.02) - tr * wait * 0.22; ro -= tr * 0.09; dark *= 1.0 - 0.42 * drip * (0.35 + wait) - 0.30 * nA.a * (0.3 + 0.7 * (1.0 - tr)) * (ax > 7.3 ? 1.6 : 1.0); worn = 1.0 - 0.55 * tr;
    // somebody braked here: two black lines that swing a little and fade in
    if (body && s4 > 0.42 && !sett) { float w = (s4 > 0.7 ? 5.1 : 1.75), c0 = 26.0 + 20.0 * s2, len = 9.0 + 12.0 * s3, k = (al - c0) / len, x = lat - (t > 0.0 ? 1.0 : -1.0) * uHand * w - (s3 - 0.5) * 2.4 * k * k; if (k > 0.0 && k < 1.0) { float g = clamp(bar(abs(x) - 0.76, 0.095, fa.x), 0.0, 1.0) * smoothstep(1.0, 0.55, k) * smoothstep(0.0, 0.06, k) * (0.45 + 0.75 * nA.g); dark *= 1.0 - 0.62 * g; ro -= 0.10 * g; worn -= 0.4 * g; } }
    // seams between the lanes, cracks, tar
    if (!cross_ && !sett && cls != 3 && uTile.w < 0.5) dark *= 1.0 - (old ? 0.55 : 0.30) * (bar(ax - 3.62, 0.011, fa.x) + bar(lat - 0.36, 0.009, fa.x) + bar(ax - 7.05, 0.012, fa.x)) * (0.35 + 0.65 * nA.g);
    if (!sett && uTile.w < 0.5) { float c = nA.b * 0.2, on = old ? 1.0 : smoothstep(0.55, 0.7, nB.r) * 0.7; dark *= 1.0 - 0.80 * on * crack; if (cls == 0 || cls == 4) seal = max(seal, smoothstep(0.35, 0.5, nB.r) * bar(c, 0.026, f) * 0.9); }
    // manholes and gullies
    if ((body || cross_) && cls != 5) { vec2 m = cross_ ? 48.0 - a - vec2(2.6 + 3.0 * s2, 3.4) : vec2(lat - (s3 > 0.5 ? 1.75 : -1.7), abs(t - 7.0) - 14.0 - 9.0 * s2); float r = length(m); if (r < 1.1) { float in_ = inside(r - 0.33, f), ring = bar(r - 0.345, 0.018, f), collar = inside(box(m, vec2(0.52)), f) * (1.0 - in_); vec2 g = m * 12.5; float tread = dash(g.x + 40.0, 1.0, 0.5, f * 12.5) * dash(g.y + 40.0, 1.0, 0.5, f * 12.5);
      lb = M_asphaltNew; tb = vec3(1.0); kb = mix(max(kb, collar * 0.9), 0.0, in_); dark *= mix(1.0, 0.42 + 0.36 * tread, in_); dark *= 1.0 - 0.85 * ring; metal = in_ * 0.65; ro -= in_ * 0.34; pk *= 1.0 - in_; worn *= 1.0 - in_; ta = mix(ta, vec3(1.15, 1.02, 0.92), in_); seal *= 1.0 - in_; } }
    float gut = uStyle == 1 ? 0.30 : 0.46; if (kd < gut && kind != 9) { if (uStyle == 1) { la = M_cobble; two = 0.0; ta = vec3(0.8); ra = mat2(1.0); pa = P; dax = dx; day = dy; } else { la = M_concrete; ta = vec3(0.60, 0.585, 0.555); dark *= 1.0 - 0.5 * dash((ns ? b.y : b.x) + 60.0, 3.0, 0.012, fa.y); } kb = 0.0; seal = 0.0; }
    dark *= 1.0 - 0.5 * bar(kd - gut, 0.010, f); float dirt = exp(-max(kd, 0.0) * 5.0); dark *= 1.0 - (0.30 + 0.35 * nA.r) * dirt; ao *= 1.0 - 0.45 * exp(-kd * 14.0); damp += 0.32 * exp(-kd * 2.4);
    if (!cross_ && kind != 9 && kd < 0.60) { vec2 g = vec2(kd - 0.27, abs(abs(t) - 16.6 - 6.0 * s2)); if (g.y < 0.6) { float k = bar(g.x, 0.21, f) * bar(g.y, 0.36, f); dark *= mix(1.0, 0.10 + 0.75 * dash(abs(t) + 9.0, 0.074, 0.038, f), k); metal = max(metal, k * 0.7); ro -= 0.25 * k; } }

    // ── paint ──
    if (cls == 5) { float on = jc > 0.5 ? step(11.0, al) : 1.0, w = bar(ax - 6.80, 0.06, fa.x) + bar(ax - 3.43, 0.055, fa.x) * dash(t + 96.0, 12.0, 3.0, fa.y), y = uStyle == 0 ? bar(ax - 0.165, 0.055, fa.x) : 0.0; if (uStyle != 0) w += bar(lat, 0.065, fa.x) * dash(t + 96.0, 12.0, 6.0, fa.y); pk = uTile.w > 0.5 ? 0.0 : clamp(max(w, y), 0.0, 1.0) * on; if (y > w) pc = yellow; }
    else if (!cross_ && ax < 9.95) {
      float w = 0.0, y = 0.0, red = 0.0, on = smoothstep(17.3, 17.32, al); bool main_ = cls <= 1, lined = cls != 4 && !(sett && cls == 2), bus = cls == 1 && ax > 3.43 && ax < 7.3; float u = uHand * (ax - (ax < 3.43 ? 1.75 : 5.1)), fwd = al; // u: to the driver's right
      vec2 z = uStyle == 1 ? vec2(14.2, 1.6) : vec2(14.2, 1.5); bool joint_ = jc > 0.5; if (!joint_) { on = 1.0; }
      float per = uStyle == 0 ? 1.2 : uStyle == 1 ? 1.0 : 0.9;
      if (joint_ && cls != 3) w += bar(al - z.x, z.y, fa.y) * dash(lat + 48.0 + per * 0.25, per, per * 0.5, fa.x) * step(ax, uStyle == 0 ? 9.55 : 9.3);
      if (joint_ && appr && ax < 7.35) w += bar(al - 17.1, uStyle == 1 ? 0.25 : uStyle == 2 ? 0.225 : 0.22, fa.y) * step(0.32, ax);
      if (uStyle == 0) { if (cls != 4) y += bar(ax - 0.165, 0.055, fa.x) * on; else y += bar(lat, 0.055, fa.x) * on * dash(t + 96.0, 12.0, 3.0, fa.y); }
      else if (uStyle == 1) { if (!(sett && ax < 7.42)) w += bar(lat, 0.065, fa.x) * on * (al < 30.0 ? 1.0 : dash(t + 96.0, 12.0, 3.0, fa.y)); }
      else { if (main_) y += bar(lat, 0.075, fa.x) * on; else w += bar(lat, 0.07, fa.x) * on; }
      if (lined) { w += bar(ax - 3.43, uStyle == 1 && bus ? 0.12 : 0.055, fa.x) * on * (appr && al < 36.0 && uStyle != 1 ? 1.0 : uStyle == 2 ? dash(t + 96.0, 8.0, 4.0, fa.y) : dash(t + 96.0, 8.0, 3.0, fa.y));
        w += bar(ax - 7.38, 0.05, fa.x) * on * (uStyle == 1 ? dash(t + 96.0, 1.0, 0.5, fa.y) : 1.0) * (al > 17.0 ? 1.0 : 0.0); }
      // parking: the bays are where the parked cars are, 7.6 m each from 20 m on
      { float m = mod((ns ? b.y : b.x) + 48.0 - 16.7, 7.6), in_ = step(16.6, al) * step((ns ? b.y : b.x) + 48.0, 77.6); m = min(m, 7.6 - m); w += (uStyle == 0 ? bar(m, 0.05, fa.y) * step(7.0, ax) * step(ax, 9.4) : bar(m, 0.05, fa.y) * step(7.4, ax)) * in_; }
      // arrows and words on the way to the crossing: which sign it is, where on it, how large a pixel
      int sn = -1, lw = -1; float li = 0.0; vec2 su = vec2(0.0), sw = vec2(1.0);
      if (joint_ && appr && lined && !sett && al > 19.0 && al < 62.0 && ax < 7.2) {
        vec2 g = vec2(u, al); int n = -1; vec2 at, sz;
        if (al < 27.5) { at = vec2(0.0, 24.5); sz = vec2(1.5, 5.0); n = ax < 3.43 ? (uHand > 0.0 ? 42 : 43) : s4 > 0.45 ? (uHand > 0.0 ? 44 : 45) : 41; if (cls == 1 && ax > 3.43) n = 41; if (cls == 2) n = -1; }
        else if (uStyle == 2 && al > 36.0) { at = vec2(0.0, al < 44.0 ? 40.0 : 50.0); sz = vec2(1.5, 5.0); n = 46; }
        if (n >= 0) { sn = n; su = vec2(g.x / sz.x + 0.5, (g.y - at.y) / sz.y + 0.5); sw = fa / sz; }
        int word = -1; float w0 = 30.5, len = 4.0; if (uStyle == 0) { word = bus ? 2 : cls == 2 ? 0 : s4 < 0.4 && ax < 3.43 ? 1 : cls == 0 && s4 > 0.8 ? 3 : -1; if (word == 2) len = 3.0; if (word == 0) w0 = 21.5; } else if (uStyle == 1) { if (bus) { word = 2; len = 3.0; } } else { if (cls == 2) { word = 5; len = 3.0; w0 = 21.0; } else if (bus) { word = 6; len = 2.0; } else if (ax < 3.43) { word = 7; len = 2.0; } }
        if (word >= 0) { float W = len < 3.5 ? 0.62 : 0.56, H = 2.5; vec2 g1 = vec2(g.x / W + len * 0.5, (al - w0) / H); if (g1.x > 0.0 && g1.x < len && g1.y > 0.0 && g1.y < 1.0) { lw = word; li = g1.x; su = vec2(fract(g1.x), g1.y); sw = fa / vec2(W, H); } }
      }
      if (uStyle == 1 && ns && ax > 7.45 && s4 > 0.5) { vec2 g1 = vec2((b.y - 3.0 * sg.y) * -sg.x / 0.62 + 3.0, (ax - 7.9) / 1.1); if (g1.x > 0.0 && g1.x < 6.0 && g1.y > 0.0 && g1.y < 1.0) { lw = 4; li = g1.x; su = vec2(fract(g1.x), sg.x * uHand > 0.0 ? 1.0 - g1.y : g1.y); sw = fa.yx / vec2(0.62, 1.1); } }
      if (lw >= 0) sn = letter(lw, int(li)); if (sn >= 0) { float k = sign_(sn, su, sw); if (lw == 7) y += k; else w += k; }
      if (bus && uStyle != 1 && al > 17.3 && !sett) { ta = mix(ta, uStyle == 0 ? vec3(1.95, 0.70, 0.60) : vec3(1.75, 0.86, 0.62), 0.80 * smoothstep(0.18, 0.60, nA.g * 0.6 + nB.r * 0.5)); }
      pk = max(clamp(w, 0.0, 1.0), clamp(y, 0.0, 1.0)); if (y > w) pc = uStyle == 2 ? vec3(0.70, 0.37, 0.03) : yellow;
    } else if (cross_ && uStyle == 0 && jc > 5.5) { // do not stop on the hatching
      vec2 c = 48.0 - a; float d = max(c.x, c.y), g = bar(d - 9.4, 0.075, f) + step(d, 9.4) * max(dash(b.x + b.y + 200.0, 2.4, 0.10, f * 1.4), dash(b.x - b.y + 200.0, 2.4, 0.10, f * 1.4)); pk = clamp(g, 0.0, 1.0);
    }
    if (seal > 0.01) { dark *= 1.0 - 0.72 * seal; ro -= 0.32 * seal; flat_ = 1.0 - 0.8 * seal; pk *= 1.0 - 0.8 * seal; }
  } else if (zone == 1) { // ───────── the kerb
    la = uStyle == 1 ? M_granite : M_concrete; pa = vK; dax = kx; day = ky; two = 0.0; float z = uStyle == 1 ? 1.02 : uStyle == 2 ? 0.6 : 3.02, id = floor(vK.x / z); ta = (uStyle == 1 ? vec3(0.90, 0.88, 0.86) : uStyle == 2 ? vec3(0.90) : vec3(0.90, 0.88, 0.84)) * (0.90 + 0.18 * h21(vec2(id, vInfo.y * 77.0))); pa.x += id * 0.37;
    dark *= 1.0 - 0.72 * dash(vK.x + 200.0 * z, z, 0.012, max(abs(kx.x) + abs(ky.x), 4e-4)); float low = clamp((vW.y - 0.01) / 0.11, 0.0, 1.0); dark *= mix(0.74, 1.0, low) * (1.0 - 0.25 * smoothstep(0.5, 0.85, nA.r) * vFace); ao = mix(0.80, 1.0, low);
    float al = min(abs(vK.x), 74.712 - abs(vK.x)); if (uStyle == 0 && vInfo.y > 0.45 && kind < 1 && al > 27.0) { pc = vec3(0.42, 0.035, 0.025); pk = 0.9; worn = 0.62; } else if (uStyle == 0 && kind == 5 && al < 22.0 && al > 5.0) { pc = yellow; pk = 0.85; worn = 0.6; }
  } else { // ───────── inside the kerb
    vec2 u = (P - uSite.xy) * uSite.z; float wall = 6.0; vec4 F = vec4(0.0); vec2 fd = vec2(9.0); float fy = 0.0; bool site = vInfo.w < 0.5 && min(u.x, u.y) > 0.0 && max(u.x, u.y) < 1.0;
    if (site) { wall = textureLod(tWall, u, 0.0).r * 6.0; vec2 c = floor((P - uSite.xy) / uSite.w); F = texelFetch(tFeat, ivec2(c), 0) * 255.0; vec2 mid = (c + 0.5) * uSite.w + uSite.xy + (floor(F.rg + 0.5) - 128.0) / 16.0; float g = F.a * 0.01227185; fd = P - mid; fd = vec2(fd.x * cos(g) - fd.y * sin(g), fd.x * sin(g) + fd.y * cos(g)); }
    vec2 rl = relaid(b, kind == 5 ? vec2(24.0, 19.2) : kind == 0 ? vec2(16.0, 12.0) : vec2(11.6432, 13.0986), vInfo.y, 0.27); int feat = int(F.b + 0.5); float deep = -kd; bool walk = deep < 4.5 && kind != 9; vec2 z = vec2(1.4554); float joint = 0.012, vary = 0.16, slab = 0.0; vec2 g2 = b;
    if (walk) {
      if (uStyle == 0) { la = M_concrete; ta = vec3(0.80, 0.79, 0.765); slab = 1.0; vary = 0.20; }
      else if (uStyle == 1) { la = M_asphaltNew; ta = vec3(1.75, 1.72, 1.72); ro -= 0.04; slab = 0.0; dark *= 1.0 - 0.35 * bar(deep - 0.17, 0.012, f); }
      else { la = M_pavers; ta = mix(vec3(0.78, 0.77, 0.75), vec3(0.80, 0.68, 0.58), step(0.55, vInfo.y)); two = 0.0; float k = bar(deep - 2.6, 0.15, f) * step(R, 0.5 + 9.0 * step(max(q.x, q.y) - min(q.x, q.y), 90.0)); if (k > 0.0) { la = M_concrete; ta = mix(ta, vec3(1.30, 0.86, 0.16), k); vec2 d = fract(b / 0.06) - 0.5; tilt += d * (1.0 - smoothstep(0.32, 0.42, length(d))) * -2.2 * k * clamp(1.3 - f * 60.0, 0.0, 1.0); } }
      // ramps: a plate with studs
      vec2 r0 = 38.0 - a; float side = min(r0.x, r0.y), al = r0.x < r0.y ? a.y : a.x; if (has.x && has.y && al > 32.0 && al < 34.9 && side > 0.18 && side < 0.95 && uStyle != 1) { float k = inside(max(abs(al - 33.45) - 1.4, abs(side - 0.565) - 0.36), f); ta = mix(ta, uStyle == 2 ? vec3(1.30, 0.86, 0.16) : vec3(1.18, 0.72, 0.13), k); vec2 d = fract(b / 0.055) - 0.5; float dm = clamp(1.3 - f * 60.0, 0.0, 1.0); tilt += d * (1.0 - smoothstep(0.28, 0.40, length(d))) * -3.0 * k * dm; dark *= 1.0 - 0.35 * k * dm * smoothstep(0.38, 0.5, length(d)); slab *= 1.0 - k; }
      dark *= 1.0 - 0.22 * nA.a - 0.16 * smoothstep(0.5, 0.8, nA.g); damp -= 0.10;
      // the odd slab laid later, lids of the water board
      vec2 id = floor(b / z); if (uStyle == 0 && h21(id + vInfo.y * 91.0) > 0.93) ta *= 1.16; vec2 lid = b - (id + 0.5) * z; if (h21(id * 1.7 + 9.0 + vInfo.y * 31.0) > 0.985) { float k = inside(box(lid, vec2(0.30, 0.22)), f); metal = 0.7 * k; ro -= 0.35 * k; dark *= mix(1.0, 0.42 + 0.3 * dash(lid.x + lid.y + 9.0, 0.05, 0.025, f), k); dark *= 1.0 - 0.7 * bar(box(lid, vec2(0.30, 0.22)), 0.008, f); }
    } else if (vInfo.w > 0.5 && (kind == 0 || kind == 5 || kind == 6)) { // beyond the plan: parcels back to back, each with a floor of its own under and around its house
      vec2 c = vInfo.y > 0.5 ? b : b.yx, fc = vInfo.y > 0.5 ? fw : fw.yx, z = vec2(kind == 6 ? 16.75 : 22.333, 33.5), p = (c + 33.5) / z, id = floor(p); p = (p - id) * z; if (id.y > 0.5) p.y = z.y - p.y; float h = h21(id + vInfo.y * 93.0), g = h21(id + vInfo.y * 41.0 + 7.0), side = min(p.x, z.x - p.x), back = z.y - p.y; // p.y: metres from the pavement
      if (kind == 6) { green = true; float h2 = h21(id + vInfo.y * 17.0 + 3.0), h3 = h21(id + vInfo.y * 59.0 + 9.0); la = M_grass; ta = mix(vec3(0.84, 0.86, 0.72), vec3(1.60, 1.24, 0.86), smoothstep(0.25, 0.95, g * 0.8 + nB.r * 0.35)); lb = h2 > 0.45 ? M_concrete : M_asphaltOld; tb = h2 > 0.45 ? vec3(0.56, 0.54, 0.50) : vec3(1.2); float d = box(p - vec2(h > 0.5 ? 3.0 : z.x - 3.0, 4.0 + 5.0 * h2), vec2(1.5 + 1.2 * step(0.7, h3), 5.0 + 4.5 * h2)); if (h3 > 0.35) d = min(d, box(p - vec2(z.x * (0.35 + 0.3 * h), 20.0 + 5.0 * h3), vec2(2.0 + 3.0 * h2, 1.2 + 2.2 * h)));
        kb = inside(d, f); if (h2 < 0.16) { la = M_dirt; ta = vec3(0.85, 0.78, 0.68); }
        if (g > 0.70 && uStyle == 0 && uLand.w > 0.5) { d = box(p - vec2(z.x * 0.5, 28.6), vec2(3.3, 1.5)) - 0.8; kb = max(kb, inside(d - 0.9, f)); float k = inside(d, f); tb = mix(tb, vec3(0.16, 0.62, 0.78), k); ro -= 0.6 * k; } } // a pool behind every third house where the sun shines
      else { la = h < 0.34 ? M_concrete : h < 0.70 ? M_asphaltOld : h < 0.84 ? M_gravel : M_pavers; ta = h < 0.34 ? vec3(0.70, 0.685, 0.65) : h < 0.70 ? vec3(1.05) : h < 0.84 ? vec3(1.1, 1.04, 0.96) : vec3(0.92, 0.80, 0.70); lb = M_grass; tb = vec3(1.0, 0.98, 0.85); kb = kind == 0 && g > 0.62 ? inside(abs(back - 6.0) - 5.2, f) : 0.0; dark *= 1.0 - 0.45 * nA.a; }
      ta *= 0.84 + 0.30 * h21(id + 5.0); float line_ = min(side, back), hedge = kind == 6 ? inside(line_ - 0.45 - 0.35 * nA.g, f) * step(6.0, p.y) : 0.0; if (hedge > 0.0) { la = M_meadow; ta = mix(ta, vec3(0.42, 0.58, 0.40), hedge); ao *= 1.0 - 0.3 * hedge; } else dark *= 1.0 - 0.55 * bar(line_, 0.10, f);
    } else if (kind == 10 && coast > 7.5) { // behind the promenade: stretches of lawn, of parked cars, of works yard
      vec2 z2 = vec2(32.0, 48.0), qy = (P + 9.6) / z2, id = floor(qy), e2 = (0.5 - abs(qy - id - 0.5)) * z2; float h = h21(id + 11.0), edge = min(min(e2.x, e2.y), coast - 7.5); ta = vec3(1.0);
      if (h < 0.42) { green = true; la = M_grass; ta = mix(vec3(0.80, 0.88, 0.78), vec3(1.30, 1.10, 0.80), nB.r); lb = M_gravel; tb = vec3(1.25, 1.08, 0.88); kb = inside(abs(edge - 5.0 - 1.4 * sin((P.x + P.y) * 0.13)) - 1.0, f); }
      else if (h < 0.72) { la = M_asphaltOld; dark *= 1.0 - 0.5 * nA.a; float r = mod(P.y + 900.0, 17.4) - 8.7; pk = (dash(P.x + 900.05, 2.75, 0.10, fw.x) * bar(abs(r) - 2.6, 2.6, fw.y) + bar(r, 0.05, fw.y)) * step(2.4, edge); }
      else { la = M_concrete; ta = vec3(0.68, 0.66, 0.62); slab = 1.0; z = vec2(5.8216, 4.3662); joint = 0.028; dark *= 1.0 - 0.45 * smoothstep(0.50, 0.74, nB.g * 0.6 + nA.r * 0.45); }
      dark *= 1.0 - 0.6 * bar(edge - 0.1, 0.012, f); if (edge < 0.1) { la = M_concrete; ta = vec3(0.85); kb = 0.0; pk = 0.0; }
    } else if (kind == 0 || kind == 10) { // between the buildings: paved forecourts, or yards
      bool fine = vInfo.y > 0.42 || kind == 10; if (fine) { la = uStyle == 1 ? M_granite : uStyle == 2 ? M_pavers : M_concrete; two = uStyle == 2 ? 0.0 : 1.0; slab = uStyle == 2 ? 0.0 : 1.0; z = uStyle == 1 ? vec2(0.8, 0.5) : vec2(1.4554 * 0.5); ta = mix(vec3(0.78, 0.76, 0.73), vec3(0.70, 0.62, 0.55), step(0.7, fract(vInfo.y * 9.0))); vary = 0.22; float band = bar(mod(b.x + 48.0, 5.8216) - 2.9108, 0.36, f) + bar(mod(b.y + 48.0, 5.8216) - 2.9108, 0.36, f); ta *= 1.0 - 0.34 * clamp(band, 0.0, 1.0); }
      else { la = M_asphaltOld; ta = vec3(1.02); lb = M_asphaltNew; tb = vec3(1.25); kb = rl.x; dark *= (1.0 - 0.45 * bar(rl.y, 0.03, f) * (0.4 + 0.6 * rl.x)) * (1.0 - 0.5 * nA.a) * (1.0 - 0.7 * crack); if (wall < 1.1) { la = M_concrete; ta = vec3(0.72); kb = 0.0; dark *= 1.0 - 0.6 * bar(wall - 1.09, 0.012, f); } }
      if (kind == 10) { float c = coast - 0.9; dark *= 1.0 - 0.6 * bar(c, 0.02, f); }
    } else if (kind == 7) { la = M_granite; slab = 1.0; z = vec2(1.4554, 0.7277); ta = vec3(0.92, 0.88, 0.82); float r = max(a.x, a.y); ta *= mix(vec3(1.0), vec3(0.50, 0.47, 0.46), dash(r + 1.4, 5.8216, 0.7277, f)); vary = 0.24; ro -= 0.10; g2 = a.x > a.y ? b.yx : b; }
    else if (kind == 1) { // park: lawn, gravel paths, beds
      green = true; la = M_grass; float ph = vInfo.y * 40.0; vec2 wob = 3.4 * vec2(sin(b.y * 0.105 + ph), sin(b.x * 0.12 + ph * 1.7)) + 1.3 * vec2(sin(b.y * 0.27 + ph * 2.1), sin(b.x * 0.24 + ph)); vec2 p1 = b + wob; float r = abs(length(p1 * vec2(1.0, 1.1)) - 23.0) - 1.55; r = min(r, abs(p1.x - p1.y) * 0.7071 - 1.35); r = min(r, abs(b.x + wob.y * 0.3) + 0.0 - (vInfo.y > 0.5 ? 1.2 : -9.0)); r = max(r, 0.4 - wall); float in_ = inside(r, f);
      bed = inside(abs(length(p1 * vec2(1.0, 1.1)) - 28.0) - 1.1, f) * smoothstep(0.52, 0.56, nB.r) ; lb = M_gravel; tb = uStyle == 1 ? vec3(1.65, 1.42, 1.05) : vec3(1.35, 1.15, 0.90); kb = in_; dark *= 1.0 - 0.5 * bar(r - 0.05, 0.06, f); if (wall < 1.0) { lb = M_gravel; kb = 1.0; tb = vec3(1.1); }
      ta = mix(vec3(0.82, 0.86, 0.80), vec3(1.25, 1.12, 0.85), nB.r) * (0.86 + 0.28 * dash(b.x * 0.94 + b.y * 0.34 + 200.0, 2.8, 1.4, f));
    } else if (kind == 2) { // sports ground
      vec2 c = P - vGroup.xy; bool turn_ = vGroup.w > vGroup.z; if (turn_) c = c.yx; vec2 hs = vec2(42.0, 26.0) * clamp(min(vGroup.z, vGroup.w) / 96.0, 0.42, 1.0), e = abs(c); float el = length(c / (hs + vec2(20.0, 24.0) * hs.x / 42.0)), fr = f; vec2 fc = turn_ ? fw.yx : fw;
      la = M_asphaltNew; ta = vec3(3.4, 0.98, 0.72); two = 1.0; float tk = (1.0 - el) * 46.0; pk = dash(tk + 40.0, 1.22, 0.06, f) * step(0.0, tk) * step(tk, 9.9); if (el > 1.0) { la = M_concrete; ta = vec3(0.72); slab = 1.0; z = vec2(2.9108); pk = 0.0; }
      float lawn = box(c, hs + 3.0) - 2.0; if (lawn < 0.0 || tk > 9.9) { green = true; la = M_grass; ta = vec3(0.86, 1.06, 0.84) * (0.80 + 0.40 * dash(c.x + 210.0, 10.5, 5.25, fc.x)); pk = 0.0; pc = vec3(0.78);
        vec2 in2 = step(e, hs + 0.06); float ln = (bar(e.x - hs.x, 0.06, fc.x) + bar(e.y - hs.y, 0.06, fc.y) + bar(c.x, 0.06, fc.x)) * in2.x * in2.y + bar(length(c) - 7.6, 0.06, f) + inside(length(c) - 0.2, f); vec2 b1 = vec2(hs.x - 13.6, 16.6), b2 = vec2(hs.x - 4.6, 7.6); ln += (bar(e.x - b1.x, 0.06, fc.x) * step(e.y, b1.y) + bar(e.y - b1.y, 0.06, fc.y) * step(b1.x, e.x) + bar(e.x - b2.x, 0.06, fc.x) * step(e.y, b2.y) + bar(e.y - b2.y, 0.06, fc.y) * step(b2.x, e.x)) * in2.x * in2.y; ln += bar(length(vec2(e.x - hs.x + 9.0, c.y)) - 7.6, 0.06, f) * step(e.x, b1.x); pk = clamp(ln, 0.0, 1.0) * 0.92; worn = 1.0; }
    } else if (kind == 3 || kind == 4) { // hard standing: big slabs of concrete, stains, rails
      la = M_concrete; ta = kind == 4 ? vec3(0.56, 0.55, 0.53) : vec3(0.66, 0.645, 0.61); slab = 1.0; z = vec2(5.8216, 4.3662); joint = 0.028; vary = 0.24; float st = smoothstep(0.50, 0.74, nB.g * 0.6 + nA.r * 0.45); dark *= 1.0 - 0.55 * st; ro -= 0.16 * st; ta *= mix(vec3(1.0), vec3(1.10, 0.86, 0.66), smoothstep(0.62, 0.8, nB.r)); lb = M_asphaltNew; kb = rl.x; tb = vec3(1.35); dark *= 1.0 - 0.45 * nA.a - 0.5 * rl.x * bar(rl.y, 0.03, f);
      if (kind == 3) { pc = yellow; pk = bar(wall - 2.6, 0.07, f); if (wall < 2.0) { lb = M_gravel; kb = 1.0; tb = vec3(0.9); } dark *= 1.0 - 0.55 * bar(wall - 2.02, 0.05, f); float dr = mod(b.x + 48.0, 23.2864) - 11.6432, k = bar(dr, 0.16, f); dark *= mix(1.0, 0.12 + 0.8 * dash(b.y + 60.0, 0.07, 0.036, fw.y), k); metal = 0.7 * k; }
      else { pc = vec3(0.70, 0.69, 0.66); float g = max(dash(b.x + 48.06, 18.5, 0.12, fw.x), dash(b.y + 48.06, 12.8, 0.12, fw.y)) * step(1.0, wall); pk = g; float yl = bar(mod(b.x + 48.0, 18.5) - 9.1, 0.07, fw.x) + bar(mod(b.x + 48.0, 18.5) - 11.7, 0.07, fw.x); if (yl > g) { pk = yl; pc = yellow; } }
      if (vInfo.z > 0.5) { float rl = min(abs(abs(coast - 9.0) - 4.5), 9.0), k = bar(rl, 0.036, f), bedd = bar(rl, 0.10, f); dark *= mix(1.0, 0.25, bedd); dark *= mix(1.0, 7.0, k); metal = max(metal, k * 0.9); ro -= 0.45 * k; pk *= 1.0 - bedd; if (coast < 1.7) { pc = yellow; pk = max(pk, bar(coast - 1.35, 0.12, f)); } }
    } else if (kind == 5) { la = M_asphaltOld; ta = vec3(1.0); lb = M_asphaltNew; tb = vec3(1.25); kb = rl.x; dark *= (1.0 - 0.55 * nA.a) * (1.0 - 0.5 * bar(rl.y, 0.03, f) * (0.3 + 0.7 * rl.x)) * (1.0 - 0.75 * crack); if (wall < 1.6) { la = M_concrete; ta = vec3(0.78); kb = 0.0; slab = 1.0; dark *= 1.0 - 0.6 * bar(wall - 1.59, 0.012, f); }
      if (feat == 0 && wall > 2.2) { float r = mod(b.y + 48.0, 17.4) - 8.7; pk = (dash(b.x + 60.05, 2.75, 0.10, fw.x) * bar(abs(r) - 2.6, 2.6, fw.y) + bar(r, 0.05, fw.y)) * step(max(a.x, a.y), 31.8); } }
    else if (kind == 6) { green = true; la = M_grass; ta = mix(vec3(0.84, 0.90, 0.80), vec3(1.35, 1.12, 0.80), smoothstep(0.35, 0.8, nB.r)) * (0.9 + 0.2 * dash(b.x + b.y * 0.2 + 100.0, 1.7, 0.85, f)); lb = M_concrete; tb = vec3(0.76, 0.75, 0.72); kb = inside(wall - 1.0, f); if (feat == 0) { vec2 h = vec2(mod(b.x + 37.5, 25.0) - 12.5, a.y); kb = max(kb, inside(box(h - vec2(0.5, 30.5), vec2(0.6, 4.0)), f) * step(a.x, 37.5)); }
      float hd = bar(abs(mod(b.x + 37.5, 25.0) - 12.5) - 12.5, 0.16, fw.x) * step(a.y, 33.0) * step(1.0, wall); dark *= 1.0 - 0.6 * hd; }
    else if (kind == 8) { la = M_gravel; ta = vec3(1.05, 1.04, 1.02); lb = M_concrete; tb = vec3(0.78); kb = inside(wall - 0.7, f); }
    else { green = true; Wild w = wild(P, landAt(P), 0.0, nA, nB, f); la = w.la; lb = w.lb; ta = w.ta; tb = w.tb; kb = w.kb; soft = w.soft; if (verge < 9.0) { float k = smoothstep(1.5, 0.7, verge + (nA.g - 0.5) * 0.9); if (k > kb && uTile.w < 0.5) { lb = M_gravel; tb = vec3(0.95, 0.88, 0.80); kb = k; soft = 0.0; } } else if (deep < 2.2) { float k = smoothstep(2.2, 0.4, deep + (nA.g - 0.5) * 1.6); if (k > kb) { lb = M_dirt; tb = vec3(1.0, 0.95, 0.88); kb = k; } } }
    if (feat == 1) { float d = box(fd, vec2(0.74)); if (uStyle == 1) d = length(fd) - 0.86; float k = inside(d, f); dark *= 1.0 - 0.6 * bar(d, 0.02, f); lb = M_dirt; tb = vec3(0.62, 0.58, 0.54); kb = max(kb, k); slab *= 1.0 - k; pk *= 1.0 - k; if (uStyle == 1) { float r = length(fd), gr = max(bar(r - 0.80, 0.05, f), dash(r, 0.075, 0.04, f) * step(0.26, r)) * k; metal = 0.6 * gr; ta = mix(ta, vec3(0.5), k); kb = max(kb - gr, 0.0); dark *= mix(1.0, 0.35, gr); } }
    else if (feat == 2) { vec2 e = abs(fd) - vec2(1.40, 2.75); float ln = bar(abs(fd.x) - 1.40, 0.05, f) * step(e.y, 0.05) + (uStyle == 0 ? 0.0 : bar(abs(fd.y) - 2.75, 0.05, f) * step(e.x, 0.05)); pk = max(pk * step(0.2, max(e.x, e.y)), clamp(ln, 0.0, 1.0)); pc = vec3(0.74, 0.735, 0.71); if (green) pk = 0.0; dark *= 1.0 - 0.55 * smoothstep(0.75, 0.0, length(fd * vec2(1.4, 0.7) - vec2(0.0, 0.9))) * nA.r * step(max(e.x, e.y), 0.0) * (green ? 0.0 : 1.0); }
    else if (feat == 3) { float d = box(fd, vec2(1.6, 7.0)), k = inside(d, f); kb = max(kb, k); lb = M_concrete; tb = vec3(0.80, 0.78, 0.74); dark *= 1.0 - 0.6 * max(bar(fd.x, 0.008, f), dash(fd.y + 30.0, 2.4, 0.016, f)) * k; }
    else if (feat == 4) { float d = box(fd, vec2(0.30)), k = inside(d, f); ta = mix(ta, vec3(0.9), k * (1.0 - float(green))); dark *= 1.0 - 0.7 * bar(d, 0.012, f); slab *= 1.0 - k; }
    else if (feat == 5) { float k = smoothstep(1.35, 0.55, length(fd) + (nA.g - 0.5) * 0.8); lb = M_dirt; tb = vec3(0.7, 0.62, 0.55); kb = max(kb, k * 0.95); }
    if (bed > 0.01) { lb = M_dirt; tb = vec3(0.55, 0.46, 0.40); kb = max(kb, bed); }
    if (slab > 0.01) { vec2 id = floor(g2 / z), h = vec2(h21(id + vInfo.y * 7.0), h21(id + 5.5)); vec2 fj = g2 == b ? fw : fw.yx; float j = 1.0 - (1.0 - dash(g2.x + 200.0 * z.x + joint * 0.5, z.x, joint, fj.x)) * (1.0 - dash(g2.y + 200.0 * z.y + joint * 0.5, z.y, joint, fj.y)), far = clamp(1.5 - f / min(z.x, z.y) * 1.8, 0.0, 1.0); ta *= 1.0 + vary * (h.x - 0.5) * far * slab; pa += (h - 0.5) * 3.7; dark *= 1.0 - 0.66 * j * slab * (1.0 - kb); tilt += (h - 0.5) * 0.020 * far * slab; }
    ao *= mix(0.42, 1.0, smoothstep(0.0, 1.5, wall)); dark *= 1.0 - (green ? 0.0 : 0.28) * exp(-wall * 2.2) * (0.5 + nA.r); damp -= green ? 0.5 : 0.0; por = green ? 0.3 : 1.0;
  }

  // ───────── read the pictures
  Mat A = mat(la, pa, dax, day); vec2 sl = A.slope * ra; float tone = A.tone, h = A.h;
  if (two > 0.5) { mat2 r2 = mat2(0.7986, 0.6018, -0.6018, 0.7986) * 0.287; Mat A2 = mat(la, r2 * pa + 3.3, r2 * dax, r2 * day); float k = green ? 0.45 : 0.30; tone = mix(tone, A2.tone, k); sl = mix(sl, (A2.slope * r2) / 0.287, k * 0.8); h = mix(h, A2.h, k * 0.6); }
  vec3 col = mix(uLo[la], uHi[la], tone) * ta; vec2 rr = uLay[la].zw; float rough = mix(rr.x, rr.y, tone);
  if (kb > 0.004 && lb >= 0) { Mat B = mat(lb, P, dx, dy); float k = over(kb, B.h - h, soft); vec3 c = mix(uLo[lb], uHi[lb], B.tone) * tb; if (lb == M_dirt && bed > 0.3) { vec2 id = floor(P * 9.0); float n = h21(id), r = length(fract(P * 9.0) - 0.5 - (vec2(h21(id + 1.0), h21(id + 2.0)) - 0.5) * 0.4), on = step(0.35, n) * smoothstep(0.42, 0.30, r); c = mix(mix(c, vec3(0.035, 0.075, 0.02), 0.7), n > 0.8 ? vec3(0.62, 0.50, 0.05) : n > 0.6 ? vec3(0.55, 0.05, 0.08) : vec3(0.60, 0.56, 0.60), on * 0.9 * clamp(1.2 - f * 3.0, 0.25, 1.0)); }
    col = mix(col, c, k); sl = mix(sl, B.slope, k); h = mix(h, B.h, k); tone = mix(tone, B.tone, k); rough = mix(rough, mix(uLay[lb].z, uLay[lb].w, B.tone), k); }
  sl = sl * flat_ + tilt; col *= dark * (0.80 + 0.26 * nB.r + 0.16 * nA.g); rough = clamp(rough + ro + 0.08 * (nA.g - 0.5), 0.04, 1.0);
  // paint lies on the stones, not between them, and goes where the wheels run
  if (pk > 0.003) { float left = smoothstep(0.16, 0.50, (h * 0.55 + tone * 0.25) + (nB.g - 0.5) * 0.45 + (nA.r - 0.5) * 0.30 + worn * 0.42 - 0.16); pk = clamp(pk, 0.0, 1.0) * left * (green ? 0.75 : 1.0); col = mix(col, pc * (0.74 + 0.30 * tone) * (0.86 + 0.20 * nA.g) * mix(1.0, dark, 0.55), pk); rough = mix(rough, 0.58, pk); sl *= 1.0 - 0.45 * pk; metal *= 1.0 - pk; }
  Surf s = rudSurf(col, vec3(0.0, 1.0, 0.0)); s.rough = rough; s.metal = metal; s.ao = ao * mix(1.0, 0.55 + 0.45 * smoothstep(0.0, 0.55, h), 0.55);
  // rain
  float mirror = 0.0; if (uAir.w > 0.01) { float wet = uAir.w, pud = smoothstep(0.665, 0.690, hollow(P, nA) + damp + 0.05 * (nB.g - 0.5) + 0.02 * (1.0 - h) - (1.0 - wet) * 0.15) * step(zone == 1 ? 1.0 : 0.0, 0.5); s.albedo *= mix(1.0, 0.52, wet * por); s.rough = mix(s.rough, s.rough * 0.30 + 0.05, wet * por); s.rough = mix(s.rough, 0.025, pud); sl *= mix(1.0, 0.55, wet) * (1.0 - 0.97 * pud); s.albedo *= 1.0 - 0.35 * pud; s.metal *= 1.0 - pud; s.ao = mix(s.ao, 1.0, pud); mirror = max(pud, wet * por * 0.40); }
  float left = 1.0; if (uHurts > 0.5) left = wound(s, sl, P, dx, dy, f, nA, nB); mirror *= left; if (zone != 1) mirror = max(mirror, pool(s, sl, P, nA, min(length(dx), length(dy))));
  vec3 N = normalize(vN); s.normal = N + vec3(-sl.x, 0.0, -sl.y); if (zone == 1) { vec2 o = max(q, 0.0) + (q.x > q.y ? vec2(1e-3, 0.0) : vec2(0.0, 1e-3)); float k = clamp(vFace, 0.0, 1.0) * smoothstep(0.07, 0.015, f); s.normal = N * (1.0 - k) + vec3(o.x * (b.x < 0.0 ? -1.0 : 1.0), 0.0, o.y * (b.y < 0.0 ? -1.0 : 1.0)) / length(o) * k + vec3(-sl.x, sl.y, -sl.y) * 0.4 * (1.0 - k * 0.6); } s.normal = normalize(s.normal);
  s.rough = clamp(s.rough + 0.10 * smoothstep(0.02, 0.3, f) * (1.0 - mirror), 0.02, 1.0); s.ao = clamp(s.ao, 0.0, 1.0); s.albedo = max(s.albedo, 0.0);
  if (uAir.z > 0.05) { // under the lamps; beyond the plan they stand every 24 m
    float g = 0.0; if (vInfo.w < 0.5) g = textureLod(tWall, (P - uSite.xy) * uSite.z, 0.0).g; else if (kind != 9) { vec2 m = mod(b.yx + 48.0, 24.0) - 12.0, r = vec2(48.0 - a - 9.0); vec2 d = 1.0 + (m * m + r * r) / 71.0; d = 0.6 / (d * sqrt(d)); g = (has.x ? d.x : 0.0) + (has.y ? d.y : 0.0); }
    s.emit += s.albedo * vec3(1.0, 0.70, 0.40) * 1.6 * uAir.z * g; }
  gl_FragColor = vec4(rudShade(s, vW), 1.0 - mirror);
}`;

export const streetMaterial = (uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial => rudMaterial({ name: 'street', vertex: VERTEX, fragment: FRAGMENT, uniforms, defines: { ...layerDefines(), FLAMES: '' } });
