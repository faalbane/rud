/**
 * Everything between the houses. The fragment shader first works out where it is (carriageway, kerb, pavement, what kind of plot), then what lies there: one main
 * material, one that shows through or is laid over it, joints, paint. Only then are the pictures read, in one place, at most eleven times:
 * clouds 2, main material 2, second material 1, walls 1, features 1, lettering 1, shore 1 (only by the water), damage 1 (3 more inside it), fuel 1.
 */
import type * as THREE from 'three';
import { rudMaterial } from '../light/index.ts';
import { KERB } from './height.ts';
import { FAR_WILD_GLSL, FILTER_GLSL, HURT_GLSL, LAND_FIELD_GLSL, layerDefines, MATERIAL_GLSL, PLAIN_WILD_GLSL, WILD_GLSL, WOUND_GLSL } from './surface.ts';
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
  { vec2 k = clamp((48.0 - a.yx) / 3.25, 0.0, 1.0) * step(37.995, a) * vec2(has); y += 0.05 * max(k.x * step(1.5, p.x < 0.0 ? vSeed.x : vSeed.y), k.y * step(1.5, p.y < 0.0 ? vSeed.z : vSeed.w)); } // the deck of a bridge ends under this street, at the same height
  vec4 l = landAt(w); vN = vec3(0.0, 1.0, 0.0); if (vInfo.w > 0.5) { y += heightOf(l); vN = normalize(vec3(heightOf(landAt(w - vec2(9.0, 0.0))) - heightOf(landAt(w + vec2(9.0, 0.0))), 18.0, heightOf(landAt(w - vec2(0.0, 9.0))) - heightOf(landAt(w + vec2(0.0, 9.0))))); }
  if (kind == 9 && vInfo.z > 0.5) y -= wildDrop(l); if (uHurts > 0.5 && hurtEdge(w, 2) < 0.99) y += dent(hurtLevel(w, 2).a);
  vB = b; vK = vec2(uv.x * s.x * s.y, uv.y); vZone = aZone; vFace = 1.0 - normal.y; vW = vec3(w.x, y, w.y); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vW, vN; varying vec2 vB, vK; centroid varying float vFace; flat varying float vZone; flat varying vec4 vRoad, vInfo, vGroup, vSeed, vCross;
uniform sampler2D tGlyph, tWall; uniform highp sampler2D tFeat; uniform vec4 uTile; uniform vec4 uSite; uniform int uStyle; uniform float uHand; // 0 American, 1 European, 2 Japanese; 1 = drive on the right, -1 = left
${FILTER_GLSL}${MATERIAL_GLSL}${LAND_FIELD_GLSL}${WILD_GLSL}${HURT_GLSL}${WOUND_GLSL}
/** Yards and car parks are mended in rectangles. x: this one is newer, y: distance to its edge, metres. */
vec2 relaid(vec2 b, vec2 z, float seed, float share) { vec2 q = (b + 48.0) / z, id = floor(q), e = (0.5 - abs(q - id - 0.5)) * z; float n = step(1.0 - share, h21(id + seed * 71.0)); return vec2(n, min(e.x, e.y)); }
#ifdef PLAIN
${PLAIN_WILD_GLSL}
/** Mean colour of every kind of plot (0..10): material, tint. */
const int LA[11] = int[11](M_concrete, M_grass, M_grass, M_concrete, M_concrete, M_asphaltOld, M_grass, M_granite, M_gravel, M_dirt, M_concrete);
const vec3 TA[11] = vec3[11](vec3(0.72, 0.69, 0.66), vec3(1.04, 1.0, 0.82), vec3(0.86, 1.06, 0.84), vec3(0.62, 0.59, 0.55), vec3(0.52, 0.50, 0.47), vec3(1.0), vec3(1.0, 0.96, 0.79), vec3(0.88, 0.84, 0.78), vec3(1.05, 1.04, 1.02), vec3(1.0), vec3(0.72, 0.69, 0.66));
/** The small edition, for as long as Direct3D's compiler needs for the other one (src/boot/warm.ts): the same plan of the ground in the same mean colours, the lines that make a street of it, sun and shadow. */
void main() {
  vec2 P = vW.xz, dx = dFdx(P), dy = dFdy(P), b = vB, a = abs(b), fw = max(abs(dx) + abs(dy), vec2(4e-4)); float f = max(fw.x, fw.y);
  int kind = int(vInfo.x + 0.5); float coast = 400.0; vec4 field = landAt(P); if (vInfo.z > 0.5) { coast = shoreOf(field); if (coast < 0.18 && !(kind == 9 && field.b < 0.5)) discard; }
  vec2 cs = vec2(b.x < 0.0 ? vRoad.x : vRoad.y, b.y < 0.0 ? vRoad.z : vRoad.w), hv = step(0.5, cs); float R = hv.x * hv.y * 3.0; vec2 q = a - 64.0 + 26.0 * hv + R; float kd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - R;
  bool ground = kind == 9; int zone = int(vZone + 0.5); if (kd < -0.25) zone = 2; if (ground && zone == 1) zone = kd > -0.02 ? 0 : 2; if (ground && zone == 0 && max(cs.x, cs.y) > 5.5 && min(48.0 - a.x + 99.0 * (1.0 - hv.x), 48.0 - a.y + 99.0 * (1.0 - hv.y)) > 7.1) zone = 2;
  vec4 nA = texture2D(tNoise, P / 16.0), nB = texture2D(tNoise, mat2(0.8, 0.6, -0.6, 0.8) * P / 71.0); int la = M_concrete; vec3 ta = vec3(0.80, 0.79, 0.765), pc = vec3(0.70, 0.69, 0.67); float pk = 0.0, ao = 1.0, lamp = 0.0;
  if (zone == 0) {
    bool inX = hv.x > 0.5 && a.x > 38.0, cross_ = inX == (hv.y > 0.5 && a.y > 38.0); vec2 u = inX ? vec2(b.x, -b.y) : b.yx, sd = inX ? vSeed.xy : vSeed.zw; float ax = 48.0 - abs(u.x), al = 48.0 - abs(u.y), s2 = fract((u.x < 0.0 ? sd.x : sd.y) * 57.31); int cls = int((inX ? cs.x : cs.y) - 0.5); vec2 fa = inX ? fw : fw.yx;
    bool open_ = cls == 5, old = open_ || !(cls == 1 || (cls == 0 && s2 > 0.62) || (uStyle == 2 && cls != 4)); la = old ? M_asphaltOld : M_asphaltNew; ta = vec3(old ? 0.92 : 1.14); if (cls == 3) { la = M_concrete; ta = vec3(0.70, 0.69, 0.67); } if (uStyle == 1 && cls == 2) { la = M_cobble; ta = vec3(0.95, 0.96, 1.0); } if (open_ && uTile.w > 0.5) { la = M_snow; ta = vec3(0.78, 0.80, 0.84); }
    if (!cross_) { if (cls == 1 && uStyle != 1 && al > 17.3 && ax > 3.43 && ax < 7.3) ta = mix(ta, uStyle == 0 ? vec3(1.95, 0.70, 0.60) : vec3(1.75, 0.86, 0.62), 0.80 * smoothstep(0.18, 0.60, nA.g * 0.6 + nB.r * 0.5)); // bus lane
      vec3 k = bars(vec3(ax - (uStyle == 0 ? 0.165 : 0.0), ax - 3.43, ax - 7.38), vec3(uStyle == 0 ? 0.055 : 0.068, 0.055, 0.053), vec3(fa.x)) * dashes(vec3(u.y + 96.0), vec3(12.0, 8.0, 1.0), vec3(cls == 4 ? 3.0 : 12.0, 3.0, 1.0), vec3(fa.y)) * smoothstep(17.3, 17.32, al);
      pk = (k.x + (cls == 4 || cls == 2 ? 0.0 : k.y + k.z) + (cls == 3 || open_ ? 0.0 : bar(al - 14.2, 1.5, fa.y) * dash(u.x + 96.0, 1.2, 0.6, fa.x) * step(ax, 9.45))) * step(float(la), 1.5); if (uStyle == 0 && k.x > k.y + k.z) pc = vec3(0.62, 0.335, 0.03); }
    ta *= 1.0 - 0.45 * exp(-max(kd, 0.0) * 5.0);
  } else if (zone == 2 && (kd < -4.5 || ground)) {
    vec2 u = (P - uSite.xy) * uSite.z; float wall = 1.0; if (vInfo.w < 0.5 && min(u.x, u.y) > 0.0 && max(u.x, u.y) < 1.0) { vec4 w = textureLod(tWall, u, 0.0); lamp = w.g; wall = w.r; ao = mix(0.42, 1.0, smoothstep(0.0, 0.25, wall)); }
    la = LA[kind]; ta = TA[kind]; if (kind == 0 && vInfo.y < 0.42) { la = M_asphaltOld; ta = vec3(1.1); }
    if (vInfo.w > 0.5) { vec2 c = vInfo.y > 0.5 ? b : b.yx, y = vec2(kind == 6 ? 16.75 : 22.333, 33.5), p = (c + 33.5) / y; float h = h21(floor(p) + vInfo.y * 93.0); p = fract(p) * y; vec2 e = min(p, y - p); if (kind == 0 || kind == 5) { la = h < 0.34 ? M_concrete : h < 0.70 ? M_asphaltOld : h < 0.84 ? M_gravel : M_pavers; ta = h < 0.34 ? vec3(0.70, 0.685, 0.65) : h < 0.70 ? vec3(1.0) : vec3(0.98, 0.90, 0.80); if (kind == 0 && fract(h * 91.0) > 0.62 && abs(p.y - 33.5 * step(0.5, floor((c.y + 33.5) / y.y))) < 11.0) { la = M_grass; ta = vec3(1.0, 0.98, 0.85); } } ta *= (0.84 + 0.30 * h) * (1.0 - 0.45 * bar(min(e.x, e.y), 0.25, f)); } // parcels
    else if (kind == 10 && coast > 7.5) { float h = h21(floor((P + 9.6) / vec2(32.0, 48.0)) + 11.0); if (h < 0.42) { la = M_grass; ta = vec3(1.05, 0.99, 0.79); } else if (h < 0.72) la = M_asphaltOld; } // behind the promenade
    if (kind == 1) { float r = length(b * vec2(1.0, 1.1)); if (wall < 0.167 || min(abs(r - 23.0), abs(a.x - a.y) * 0.7071) < 1.5) { la = M_gravel; ta = wall < 0.167 ? vec3(1.1) : vec3(1.35, 1.15, 0.90); } }
    if (kind == 2) { vec2 c = P - vGroup.xy; if (vGroup.w > vGroup.z) c = c.yx; vec2 hs = vec2(42.0, 26.0) * clamp(min(vGroup.z, vGroup.w) / 96.0, 0.42, 1.0); float el = length(c / (hs * 1.6)); if (el > 1.0) { la = M_concrete; ta = vec3(0.72); } else if (el > 0.8) { la = M_asphaltNew; ta = vec3(3.4, 0.98, 0.72); } }
    if (ground) { vec4 t = plainWild(P, field, nA, nB, f); la = int(t.a + 0.5); ta = t.rgb; }
  } else if (zone == 2 && uStyle != 0) { la = uStyle == 1 ? M_asphaltNew : M_pavers; ta = uStyle == 1 ? vec3(1.75, 1.72, 1.72) : vec3(0.79, 0.73, 0.67); }
  Mat A = mat(la, P, dx, dy); Surf s = rudSurf(mix(mix(uLo[la], uHi[la], A.tone) * ta * (0.80 + 0.26 * nB.r + 0.16 * nA.g), pc, clamp(pk, 0.0, 1.0) * 0.72), normalize(normalize(vN) + vec3(-A.slope.x, 0.0, -A.slope.y))); s.rough = mix(uLay[la].z, uLay[la].w, A.tone); s.ao = ao; float wet = uAir.w * step(float(zone), 1.5);
  if (uHurts > 0.5 && hurtEdge(P, 2) < 0.99) { vec4 d = hurtLevel(P, 2); s.albedo = mix(mix(s.albedo, vec3(0.33, 0.31, 0.27), 0.8 * smoothstep(0.04, 0.62, d.g)), vec3(0.03, 0.028, 0.026), 0.95 * smoothstep(0.05, 0.98, d.r)); }
  s.albedo *= mix(1.0, 0.52, wet); s.rough = mix(s.rough, 0.3 * s.rough + 0.05, wet); s.emit = s.albedo * rudLamp(lamp, 0.16 * step(vInfo.w, 0.5), f, 60.0); gl_FragColor = vec4(rudShade(s, vW), 1.0 - 0.3333 * smoothstep(0.3, 0.7, wet));
}
#elif defined(FAR)
${FAR_WILD_GLSL}
/**
 * From a few hundred metres away, where a pixel covers a foot and more: the same plan in the same tones as the full edition below, but no grain, joints, letters, puddles or flames. It needs a third of the
 * registers, and a card pays for registers: over a town this is a quarter of the whole frame. Whatever is changed below and can be seen from 300 m has to be changed here as well.
 */
void main() {
  vec2 P = vW.xz, dx = dFdx(P), dy = dFdy(P), b = vB, a = abs(b), fw = max(abs(dx) + abs(dy), vec2(4e-4)); float f = max(fw.x, fw.y);
  int kind = int(vInfo.x + 0.5); float coast = 400.0; vec4 field = landAt(P); if (vInfo.z > 0.5) { coast = shoreOf(field); if (coast < 0.18 && !(kind == 9 && field.b < 0.5)) discard; }
  vec2 cs = vec2(b.x < 0.0 ? vRoad.x : vRoad.y, b.y < 0.0 ? vRoad.z : vRoad.w), hv = step(0.5, cs); float R = hv.x * hv.y * 3.0; vec2 q = a - 64.0 + 26.0 * hv + R; float kd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - R;
  bool ground = kind == 9; int zone = int(vZone + 0.5); if (kd < -0.25) zone = 2; if (ground && zone == 1) zone = kd > -0.02 ? 0 : 2; if (ground && zone == 0 && max(cs.x, cs.y) > 5.5 && min(48.0 - a.x + 99.0 * (1.0 - hv.x), 48.0 - a.y + 99.0 * (1.0 - hv.y)) > 7.1) zone = 2;
  vec4 nA = texture2D(tNoise, P / 16.0), nB = texture2D(tNoise, mat2(0.8, 0.6, -0.6, 0.8) * P / 71.0); nA.a *= smoothstep(0.42, 0.68, nB.g);
  // what lies here: a material and its tint, the mean colour of another one and its share, paint; plate: size of its slabs, each a little different
  int la = M_concrete, lb = M_asphaltNew; vec3 ta = vec3(0.80, 0.79, 0.765), tb = vec3(1.28), pc = vec3(0.74, 0.735, 0.71); vec2 plate = vec2(0.0); float kb = 0.0, dark = 1.0, pk = 0.0, ao = 1.0, mend = 0.0, green = 0.0, damp = 0.0;
  if (zone == 0) {
    kd = max(kd, 0.0); bool inX = hv.x > 0.5 && a.x > 38.0, cross_ = inX == (hv.y > 0.5 && a.y > 38.0), snow = uTile.w > 0.5; vec2 cj = b.x > 0.0 ? vCross.yw : vCross.xz, u = inX ? vec2(a.x - 48.0, -b.y) : vec2(a.y - 48.0, b.x), fa = inX ? fw : fw.yx; if ((inX ? b.x : b.y) < 0.0) u.x = -u.x; // u: across from the centre line, along
    float jc = b.y > 0.0 ? cj.y : cj.x, seed = fract(cross_ ? jc * 0.377 : inX ? (b.x < 0.0 ? vSeed.x : vSeed.y) : (b.y < 0.0 ? vSeed.z : vSeed.w)), ax = abs(u.x), al = cross_ ? 0.0 : 48.0 - abs(u.y), s2 = fract(seed * 57.31), s3 = fract(seed * 131.7), s4 = fract(seed * 311.9 + 0.37 * step(0.0, u.y)), lx = ax < 3.43 ? ax - 1.75 : ax - 5.1;
    int cls = cross_ ? (jc > 4.5 ? 1 : jc > 2.5 ? 0 : 2) : int((inX ? cs.x : cs.y) - 0.5); bool open_ = cls == 5, old = open_ || !(cls == 1 || (cls == 0 && s2 > 0.62) || (uStyle == 2 && cls != 4)), sett = uStyle == 1 && (cls == 2 || (!cross_ && ax > 7.42)), appr = u.x * u.y * uHand > 0.0;
    la = old ? M_asphaltOld : M_asphaltNew; ta = vec3((old ? 0.94 : 1.22) + 0.22 * (s3 - 0.5)) * (cls == 4 && old ? 1.14 : 1.0); lb = old ? M_asphaltNew : M_asphaltOld; tb = vec3(old ? 1.08 : 0.80);
    float dp = cross_ ? (seed > 0.5 ? box(48.0 - a, vec2(4.0 + 5.0 * s2, 9.0)) : 9.0) : min(box(vec2(u.x - (s2 - 0.5) * 13.0, u.y - (s4 - 0.5) * 40.0), vec2(0.42 + 0.4 * s4, 8.0 + 34.0 * s3)), box(vec2(u.x - (s4 > 0.5 ? 1.75 : -5.1), u.y + 28.0 * (s2 - 0.5) - 12.0 * step(0.0, u.y)), vec2(1.6, 2.2 + 5.0 * s3))); kb = inside(dp, f); // laid again here and there
    if (cls == 2 && !cross_ && uStyle != 1) { lb = M_plates; tb = vec3(1.12); kb = 0.86 * smoothstep(0.56, 0.68, nB.g * 0.62 + nA.r * 0.22 + 0.14 * exp(-lx * lx)); }
    if (cls == 3) { la = M_concrete; ta = vec3(0.70, 0.69, 0.67); lb = M_asphaltNew; kb *= step(0.4, s2); plate = vec2(3.36, 6.0); } if (open_) ta = vec3(1.02); if (open_ && snow) { la = M_snow; ta = vec3(0.78, 0.80, 0.84); kb = 0.0; } if (sett) { la = M_cobble; ta = cls == 2 ? vec3(0.95, 0.96, 1.0) : vec3(0.86); kb = 0.0; }
    // polished by tyres, oil down the middle, both darker where cars wait
    float wait = appr ? smoothstep(40.0, 17.0, al) * step(12.0, al) : 0.0, on_ = cross_ || ax > 7.3 ? 0.0 : 1.0, tr = on_ * exp(-pow((abs(lx) - 0.80) * 2.7, 2.0)); dark = (1.0 - tr * ((old ? 0.13 : 0.02) + 0.22 * wait)) * (1.0 - 0.42 * on_ * exp(-lx * lx * 5.5) * (0.35 + 0.9 * nA.r) * (0.35 + wait) - 0.30 * nA.a) * (old ? 0.97 : 1.0);
    float gut = uStyle == 1 ? 0.30 : 0.46; if (kd < gut && !ground) { la = uStyle == 1 ? M_cobble : M_concrete; ta = uStyle == 1 ? vec3(0.8) : vec3(0.60, 0.585, 0.555); kb = 0.0; plate.x = 0.0; } dark *= 1.0 - (0.30 + 0.35 * nA.r) * exp(-kd * 5.0); damp = 0.32 * exp(-kd * 2.4);
    if (!cross_ && ax < 9.95 && !snow) { // paint, without letters: what an arrow and a word leave of themselves
      bool main_ = cls <= 1, lined = cls != 4 && !(sett && cls == 2), bus = cls == 1 && ax > 3.43 && ax < 7.3, joint_ = jc > 0.5, gold = uStyle == 0 || (uStyle == 2 && main_); float o = (inX ? b.y : b.x) + 48.0, m = mod(o - 16.7, 7.6), zebra = joint_ ? smoothstep(17.3, 17.32, al) : 1.0, step_ = uStyle == 0 ? 1.2 : uStyle == 1 ? 1.0 : 0.9, wide = uStyle == 0 ? 0.0 : 0.4;
      vec3 k = bars(vec3(uStyle == 0 && cls != 4 ? ax - 0.165 : ax, ax - 3.43, ax - (open_ ? 6.80 : 7.38)), vec3(uStyle == 0 ? 0.055 : 0.068, uStyle == 1 && bus ? 0.12 : 0.055, 0.053), vec3(fa.x)) * (open_ ? (joint_ ? step(11.0, al) : 1.0) : zebra), l = bars(vec3(al - 14.2, al - 17.1, min(m, 7.6 - m)), vec3(uStyle == 1 ? 1.6 : 1.5, uStyle == 1 ? 0.25 : 0.22, 0.05), vec3(fa.y));
      k.x *= (open_ ? uStyle != 0 : uStyle == 0 ? cls == 4 : uStyle == 1 && al > 30.0) ? dash(u.y + 96.0, 12.0, open_ ? 6.0 : 3.0, fa.y) : 1.0; if (open_ || uStyle == 1 || !appr || al > 36.0) k.y *= dash(u.y + 96.0, open_ ? 12.0 : 8.0, uStyle == 2 && !open_ ? 4.0 : 3.0, fa.y); if (sett && ax < 7.42) k.x = 0.0; if (!lined) k.yz = vec2(0.0); if (!open_) k.z *= step(17.0, al) * (uStyle == 1 ? 0.5 : 1.0);
      pk = k.y + k.z; if (!open_) { pk += (joint_ ? l.x * dash(u.x + 48.0 + step_ * 0.25, step_, step_ * 0.5, fa.x) * step(ax, 9.45) * (cls != 3 ? 1.0 : 0.0) + (appr ? l.y * step(0.32, ax) * step(ax, 7.35) : 0.0) : 0.0) + l.z * step(7.0 + wide, ax) * step(ax, 9.4 + wide) * step(16.6, al) * step(o, 77.6);
        if (joint_ && appr && lined && !sett && ax < 7.2) pk = max(pk, 0.42 * inside(box(vec2(lx, al - 24.5), vec2(0.30, 2.2)), fa.y)); if (bus && uStyle != 1 && al > 17.3 && !sett) ta = mix(ta, uStyle == 0 ? vec3(1.95, 0.70, 0.60) : vec3(1.75, 0.86, 0.62), 0.80 * smoothstep(0.18, 0.60, nA.g * 0.6 + nB.r * 0.5)); }
      if (gold && k.x > pk) pc = uStyle == 2 ? vec3(0.70, 0.37, 0.03) : vec3(0.62, 0.335, 0.03); pk = max(pk, k.x); }
  } else if (zone == 2) {
    float deep = -kd, wall = 6.0, st = smoothstep(0.50, 0.74, nB.g * 0.6 + nA.r * 0.45); vec2 u = (P - uSite.xy) * uSite.z; if (vInfo.w < 0.5 && min(u.x, u.y) > 0.0 && max(u.x, u.y) < 1.0) wall = textureLod(tWall, u, 0.0).r * 6.0;
    int plot = deep < 4.5 && !ground ? -1 : vInfo.w > 0.5 && (kind == 0 || kind == 5 || kind == 6) ? -2 : kind == 10 ? (coast > 7.5 ? -3 : 0) : kind; vec2 pb = b + vec2(60.05, 48.0); float bays = 0.0;
    if (plot == -1) { if (uStyle == 0) { plate = vec2(1.4554); if (h24(floor(b / 1.4554) + vInfo.y * 91.0).x > 0.93) ta *= 1.16; } else if (uStyle == 1) { la = M_asphaltNew; ta = vec3(1.75, 1.72, 1.72); } else { la = M_pavers; ta = mix(mix(vec3(0.78, 0.77, 0.75), vec3(0.80, 0.68, 0.58), step(0.55, vInfo.y)), vec3(1.30, 0.86, 0.16), bar(deep - 2.6, 0.15, f)); } dark = 1.0 - 0.22 * nA.a - 0.16 * smoothstep(0.5, 0.8, nA.g); damp = -0.10; }
    if (plot == -2) { vec2 c = vInfo.y > 0.5 ? b : b.yx, y = vec2(kind == 6 ? 16.75 : 22.333, 33.5), p = (c + 33.5) / y, id = floor(p); p = (p - id) * y; if (id.y > 0.5) p.y = y.y - p.y; vec4 h = h24(id + vInfo.y * 93.0); float back = y.y - p.y, line_ = min(min(p.x, y.x - p.x), back);
      if (kind == 6) { green = 1.0; la = M_grass; ta = mix(vec3(0.84, 0.86, 0.72), vec3(1.60, 1.24, 0.86), smoothstep(0.25, 0.95, h.y * 0.8 + nB.r * 0.35)); lb = h.z > 0.45 ? M_concrete : M_asphaltOld; tb = h.z > 0.45 ? vec3(0.56, 0.54, 0.50) : vec3(1.2);
        float d = box(p - vec2(h.x > 0.5 ? 3.0 : y.x - 3.0, 4.0 + 5.0 * h.z), vec2(1.5 + 1.2 * step(0.7, h.w), 5.0 + 4.5 * h.z)); if (h.w > 0.35) d = min(d, box(p - vec2(y.x * (0.35 + 0.3 * h.x), 20.0 + 5.0 * h.w), vec2(2.0 + 3.0 * h.z, 1.2 + 2.2 * h.x))); kb = inside(d, f); if (h.z < 0.16) { la = M_dirt; ta = vec3(0.85, 0.78, 0.68); }
        if (h.y > 0.70 && uStyle == 0 && uLand.w > 0.5) { d = box(p - vec2(y.x * 0.5, 28.6), vec2(3.3, 1.5)) - 0.8; kb = max(kb, inside(d - 0.9, f)); tb = mix(tb, vec3(0.16, 0.62, 0.78), inside(d, f)); } }
      else { la = h.x < 0.34 ? M_concrete : h.x < 0.70 ? M_asphaltOld : h.x < 0.84 ? M_gravel : M_pavers; ta = h.x < 0.34 ? vec3(0.70, 0.685, 0.65) : h.x < 0.70 ? vec3(1.05) : h.x < 0.84 ? vec3(1.1, 1.04, 0.96) : vec3(0.92, 0.80, 0.70); lb = M_grass; tb = vec3(1.0, 0.98, 0.85); kb = kind == 0 && h.y > 0.62 ? inside(abs(back - 6.0) - 5.2, f) : 0.0; }
      ta *= 0.84 + 0.30 * fract(h.x * 37.0); float hedge = kind == 6 ? inside(line_ - 0.45 - 0.35 * nA.g, f) * step(6.0, p.y) : 0.0; if (hedge > 0.0) ta = mix(ta, vec3(0.42, 0.58, 0.40), hedge); else dark *= 1.0 - 0.55 * bar(line_, 0.10, f); }
    if (plot == -3) { vec2 y = vec2(32.0, 48.0), p = (P + 9.6) / y, id = floor(p), e = (0.5 - abs(p - id - 0.5)) * y; float h = h21(id + 11.0), edge = min(min(e.x, e.y), coast - 7.5); if (h < 0.42) { green = 1.0; la = M_grass; ta = mix(vec3(0.80, 0.88, 0.78), vec3(1.30, 1.10, 0.80), nB.r); lb = M_gravel; tb = vec3(1.25, 1.08, 0.88); kb = inside(abs(edge - 5.0 - 1.4 * sin((P.x + P.y) * 0.13)) - 1.0, f); } else if (h < 0.72) { la = M_asphaltOld; ta = vec3(1.0); pb = P + 900.05; bays = step(2.4, edge); } else { ta = vec3(0.68, 0.66, 0.62); plate = vec2(5.8216, 4.3662); dark *= 1.0 - 0.45 * st; } }
    if (plot == 0) { if (vInfo.y > 0.42 || kind == 10) { la = uStyle == 1 ? M_granite : uStyle == 2 ? M_pavers : M_concrete; if (uStyle != 2) plate = uStyle == 1 ? vec2(0.8, 0.5) : vec2(0.7277); vec3 k = bars(vec3(mod(b + 48.0, 5.8216) - 2.9108, 9.0), vec3(0.36), vec3(f)); ta = mix(vec3(0.78, 0.76, 0.73), vec3(0.70, 0.62, 0.55), step(0.7, fract(vInfo.y * 9.0))) * (1.0 - 0.34 * clamp(k.x + k.y, 0.0, 1.0)); } else { la = M_asphaltOld; ta = wall < 1.1 ? vec3(0.95) : vec3(1.02); mend = 0.45; } }
    if (plot == 7) { la = M_granite; plate = vec2(1.4554, 0.7277); ta = vec3(0.92, 0.88, 0.82) * mix(vec3(1.0), vec3(0.50, 0.47, 0.46), dash(max(a.x, a.y) + 1.4, 5.8216, 0.7277, f)); }
    if (plot == 1) { green = 1.0; la = M_grass; float ph = vInfo.y * 40.0; vec2 wob = 3.4 * sin(b.yx * vec2(0.105, 0.12) + ph * vec2(1.0, 1.7)) + 1.3 * sin(b.yx * vec2(0.27, 0.24) + ph * vec2(2.1, 1.0)), p = b + wob; float r = max(min(min(abs(length(p * vec2(1.0, 1.1)) - 23.0) - 1.55, abs(p.x - p.y) * 0.7071 - 1.35), abs(b.x + wob.y * 0.3) - (vInfo.y > 0.5 ? 1.2 : -9.0)), 0.4 - wall);
      lb = M_gravel; tb = uStyle == 1 ? vec3(1.65, 1.42, 1.05) : vec3(1.35, 1.15, 0.90); kb = wall < 1.0 ? 1.0 : inside(r, f); ta = mix(vec3(0.82, 0.86, 0.80), vec3(1.25, 1.12, 0.85), nB.r) * (0.86 + 0.28 * dash(b.x * 0.94 + b.y * 0.34 + 200.0, 2.8, 1.4, f)); }
    if (plot == 2) { vec2 c = P - vGroup.xy, fc = fw; if (vGroup.w > vGroup.z) { c = c.yx; fc = fw.yx; } vec2 hs = vec2(42.0, 26.0) * clamp(min(vGroup.z, vGroup.w) / 96.0, 0.42, 1.0); float el = length(c / (hs + vec2(20.0, 24.0) * hs.x / 42.0)), tk = (1.0 - el) * 46.0;
      if (box(c, hs + 3.0) < 2.0 || tk > 9.9) { green = 1.0; la = M_grass; ta = vec3(0.86, 1.06, 0.84) * (0.80 + 0.40 * dash(c.x + 210.0, 10.5, 5.25, fc.x)); vec3 k = bars(vec3(box(c, hs), length(c) - 7.6, c.x), vec3(0.06), vec3(f, f, fc.x)); pk = clamp(k.x + k.y + k.z * step(abs(c.y), hs.y), 0.0, 1.0); } else if (el < 1.0) { la = M_asphaltNew; ta = vec3(3.4, 0.98, 0.72); pk = dash(tk + 40.0, 1.22, 0.06, f); } else ta = vec3(0.72); }
    if (plot == 3 || plot == 4) { ta = (kind == 4 ? vec3(0.56, 0.55, 0.53) : vec3(0.66, 0.645, 0.61)) * mix(vec3(1.0), vec3(1.10, 0.86, 0.66), smoothstep(0.62, 0.8, nB.r)); plate = vec2(5.8216, 4.3662); dark *= 1.0 - 0.55 * st; mend = 0.5; pc = vec3(0.62, 0.335, 0.03);
      if (kind == 3) { vec3 k = bars(vec3(wall - 2.6, wall - 2.02, mod(b.x + 48.0, 23.2864) - 11.6432), vec3(0.07, 0.05, 0.16), vec3(f)); pk = k.x; dark *= (1.0 - 0.55 * k.y) * (1.0 - 0.45 * k.z); if (wall < 2.0) { mend = 0.0; lb = M_gravel; kb = 1.0; tb = vec3(0.9); } } else { vec3 g = dashes(vec3(b + 48.06, 0.0), vec3(18.5, 12.8, 1.0), vec3(0.12, 0.12, 0.0), vec3(fw, 1.0)); pk = max(g.x, g.y) * step(1.0, wall); pc = vec3(0.70, 0.69, 0.66); }
      if (vInfo.z > 0.5) dark *= mix(1.0, 0.55, bar(abs(abs(coast - 9.0) - 4.5), 0.10, f)); }
    if (plot == 5) { la = M_asphaltOld; ta = wall < 1.6 ? vec3(0.95) : vec3(1.0); mend = 0.5; if (wall > 2.2) bays = step(max(a.x, a.y), 31.8); }
    if (plot == 6) { green = 1.0; la = M_grass; ta = mix(vec3(0.84, 0.90, 0.80), vec3(1.35, 1.12, 0.80), smoothstep(0.35, 0.8, nB.r)); lb = M_concrete; tb = vec3(0.76, 0.75, 0.72); float x = mod(b.x + 37.5, 25.0) - 12.5; kb = max(inside(wall - 1.0, f), inside(box(vec2(x - 0.5, a.y - 30.5), vec2(0.6, 4.0)), f) * step(a.x, 37.5)); dark *= 1.0 - 0.6 * bar(abs(x) - 12.5, 0.16, fw.x) * step(a.y, 33.0) * step(1.0, wall); }
    if (plot == 8) { la = M_gravel; ta = vec3(1.05, 1.04, 1.02); }
    if (plot == 9) { green = 1.0; vec4 t = farWild(P, field, 0.0, nA, nB, f); la = int(t.a + 0.5); ta = t.rgb; }
    if (mend > 0.0) { vec2 k = relaid(b, kind == 5 ? vec2(24.0, 19.2) : kind == 0 ? vec2(16.0, 12.0) : vec2(11.6432, 13.0986), vInfo.y, 0.27); kb = k.x; dark *= 1.0 - mend * bar(k.y, 0.03, f) * (0.3 + 0.7 * k.x); }
    if (bays > 0.0) { float r = mod(pb.y, 17.4) - 8.7; pk = (dash(pb.x, 2.75, 0.10, fw.x) * bar(abs(r) - 2.6, 2.6, fw.y) + bar(r, 0.05, fw.y)) * bays; }
    dark *= 1.0 - 0.5 * nA.a * (1.0 - green); ao = mix(0.42, 1.0, smoothstep(0.0, 1.5, wall)); dark *= 1.0 - 0.28 * (1.0 - green) * exp(-wall * 2.2) * (0.5 + nA.r); damp -= 0.5 * green;
  } else if (uStyle == 1) { la = M_granite; ta = vec3(0.89, 0.87, 0.84); }
  if (plate.x > 0.0) ta *= 1.0 + 0.22 * (h21(floor(b / plate) + vInfo.y * 7.0) - 0.5) * clamp(1.5 - f / min(plate.x, plate.y) * 1.8, 0.0, 1.0);
  mat2 r2 = mat2(0.7986, 0.6018, -0.6018, 0.7986) * 0.287; Mat A = mat(la, r2 * P + 3.3, r2 * dx, r2 * dy); float tone = mix(uAvg[la].x, A.tone, 0.30 + 0.15 * green); vec3 col = mix(mix(uLo[la], uHi[la], tone) * ta, mix(uLo[lb], uHi[lb], uAvg[lb].x) * tb, kb) * (dark * (0.80 + 0.26 * nB.r + 0.16 * nA.g));
  pk = clamp(pk, 0.0, 1.0) * smoothstep(0.16, 0.50, 0.61 + (nB.g - 0.5) * 0.45 + (nA.r - 0.5) * 0.30); col = mix(col, pc * 0.80, pk * (0.92 - 0.17 * green)); Surf s = rudSurf(col, normalize(normalize(vN) + vec3(-A.slope.x, 0.0, -A.slope.y) * 0.8)); s.rough = mix(uLay[la].z, uLay[la].w, tone); s.ao = ao * 0.85;
  float mirror = 0.0; if (uAir.w > 0.01) { // puddles: in the gutters and in broad hollows
    float flat1 = zone == 1 ? 0.0 : 1.0, lie = hollow(P, nA) + damp + 0.05 * (nB.g - 0.5) + 0.01 - (1.0 - uAir.w) * 0.15, pud = smoothstep(0.665, 0.690, lie) * flat1, wet = max(uAir.w, smoothstep(0.590, 0.668, lie) * flat1), por = 1.0 - 0.7 * green;
    s.albedo *= mix(1.0, 0.52, wet * por) * (1.0 - 0.35 * pud); s.rough = pud > 0.5 ? 0.025 : mix(s.rough, 0.30 * s.rough + 0.05, wet * por); s.normal = normalize(mix(s.normal, normalize(vN), 1.0 - mix(1.0, 0.55, wet) * (1.0 - 0.97 * pud))); s.ao = mix(s.ao, 1.0, pud); mirror = max(pud, (1.0 - green) * smoothstep(0.3, 0.7, uAir.w) * 0.3333); }
  if (uHurts > 0.5 && hurtEdge(P, 2) < 0.99) { vec4 d = hurtLevel(P, 2); float du = smoothstep(0.04, 0.62, d.g + (nA.g - 0.5) * 0.34 * step(0.01, d.g)); s.albedo = mix(mix(s.albedo, vec3(0.335, 0.312, 0.275) * (0.72 + 0.42 * nA.g), du * 0.80), vec3(0.021, 0.0195, 0.0185) + s.albedo * 0.09 + vec3(0.115, 0.110, 0.103) * smoothstep(0.50, 0.86, nA.r * 0.62 + 0.2), 0.95 * smoothstep(0.05, 0.98, d.r * (0.78 + 0.5 * nA.g))); s.rough = mix(s.rough, 0.93, max(du, d.r)); mirror *= (1.0 - 0.85 * du) * (1.0 - d.r); }
  s.rough = min(s.rough + 0.10 * (1.0 - mirror), 1.0);
  if (uAir.z > 0.05) { float lamp = 0.0, mean = 0.16 * step(vInfo.w, 0.5), high = smoothstep(250.0, 800.0, cameraPosition.y); if (vInfo.w < 0.5) lamp = textureLod(tWall, (P - uSite.xy) * uSite.z, 0.0).g; else if (!ground) { vec2 sg = vec2(b.x < 0.0 ? -1.0 : 1.0, b.y < 0.0 ? -1.0 : 1.0), o = (b.yx + 48.0 + 12.0 * sg) / 48.0, r = 48.0 - a - 9.0, dice = fract((floor(o) + 2.0 * sg) * vec2(0.618, 0.755) + vInfo.y * vec2(17.0, 29.0)); o = (fract(o) - 0.5) * 48.0; o = 1.0 + (o * o + r * r) / mix(71.0, 45.0, high); o = 0.6 / (o * sqrt(o)); lamp = dot(o * hv, step(dice, vec2(lit(P, nB)))); mean = 0.12 * dot(hv, vec2(lit(P, nB))); } s.emit = s.albedo * rudLamp(lamp, mean, f, 60.0) * (1.0 - 0.40 * high); }
  gl_FragColor = vec4(rudShade(s, vW), 1.0 - mirror);
}
#else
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
  int kind = int(vInfo.x + 0.5); float coast = 400.0; vec4 field = vec4(0.0); if (vInfo.z > 0.5) { field = landAt(P); coast = shoreOf(field); if (coast < 0.18 && !(kind == 9 && field.b < 0.5)) discard; }
  vec2 cs = vec2(b.x < 0.0 ? vRoad.x : vRoad.y, b.y < 0.0 ? vRoad.z : vRoad.w), sg = vec2(b.x < 0.0 ? -1.0 : 1.0, b.y < 0.0 ? -1.0 : 1.0); bvec2 has = greaterThan(cs, vec2(0.5)); vec2 ex = vec2(has.x ? 38.0 : 64.0, has.y ? 38.0 : 64.0); float R = has.x && has.y ? 3.0 : 0.0;
  vec2 q = a - ex + R; float kd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - R; // metres outside the kerb line
  int zone = int(vZone + 0.5); if (kd < -0.25) zone = 2; if (kind == 9 && zone == 1) zone = kd > -0.02 ? 0 : 2; // the first also for the skirt under a side without a street
  float verge = 9.0; if (kind == 9 && zone == 0 && max(cs.x, cs.y) > 5.5) { // a country road: 14 m of asphalt with ragged edges, a gravel shoulder, then whatever grows there
    vec2 c = 48.0 - a, e = c - 7.1; verge = has.x && has.y ? (max(e.x, e.y) < 6.0 ? 6.0 - length(6.0 - e) : min(e.x, e.y)) : has.x ? e.x : e.y; verge += (textureLod(tNoise, P / 5.0, levelOf(f / 5.0)).r - 0.5) * 0.35; if (verge > 0.0) zone = 2; }
  vec4 nA = texture2D(tNoise, P / 16.0), nB = texture2D(tNoise, mat2(0.8, 0.6, -0.6, 0.8) * P / 71.0); nA.a *= smoothstep(0.42, 0.68, nB.g); // spots of oil and gum: here a lot, there none
  float crack = inside(nA.b * 0.2 - 0.0045, f) * clamp(0.02 / f, 0.0, 1.0);

  // what lies here: main material (la at pa), another one over it (lb, share kb), their tints, slopes of its own, paint
  int la = M_concrete, lb = -1; mat2 ra = mat2(1.0); vec2 pa = P, dax = dx, day = dy; vec3 ta = vec3(1.0), tb = vec3(1.0); float kb = 0.0, soft = 0.0, two = 1.0, dark = 1.0, ro = 0.0, metal = 0.0, ao = 1.0, damp = 0.0, worn = 1.0, flat_ = 1.0, por = 1.0, bed = 0.0, pk = 0.0; vec2 tilt = vec2(0.0); vec3 pc = vec3(0.74, 0.735, 0.71);
  // what is the same everywhere is only noted down here and drawn once, further below: joints between slabs (slab: how deep; g2, z, fj: where, size, pixel), iron in the ground (iron: 1 manhole, 2 gully, 3 lid; pm, ph: where, half size), yellow bricks with studs
  float slab = 0.0, joint = 0.012, vary = 0.16, stud = 0.0; vec2 g2 = b, z = vec2(1.4554), fj = fw, pm = vec2(9.0), ph = vec2(0.33); int iron = 0;
  vec3 yellow = vec3(0.62, 0.335, 0.03);
  bool green = false;

  if (zone == 0) { // ───────── the carriageway
    kd = max(kd, 0.0);
    bool inX = has.x && a.x > 38.0, inZ = has.y && a.y > 38.0, cross_ = inX == inZ, ns = inX;
    vec2 cj = b.x > 0.0 ? vCross.yw : vCross.xz; float jc = b.y > 0.0 ? cj.y : cj.x, seed = fract(ns ? (b.x < 0.0 ? vSeed.x : vSeed.y) : (b.y < 0.0 ? vSeed.z : vSeed.w)); int cls = int((ns ? cs.x : cs.y) - 0.5);
    float lat = ns ? b.x - 48.0 * sg.x : b.y - 48.0 * sg.y, t = ns ? -b.y : b.x, al = 48.0 - abs(t), ax = abs(lat), end = t > 0.0 ? 1.0 : 0.0; vec2 fa = ns ? fw : fw.yx; // lat: across, from the centre line; t: along, forwards for whoever keeps on the positive side
    bool appr = lat * t * uHand > 0.0; if (cross_) { seed = fract(jc * 0.377); cls = jc > 4.5 ? 1 : jc > 2.5 ? 0 : 2; al = 0.0; }
    float s2 = fract(seed * 57.31), s3 = fract(seed * 131.7), s4 = fract(seed * 311.9 + end * 0.37), lx = ax < 3.43 ? ax - 1.75 : ax - 5.1; bool body = !cross_ && ax < 7.3, open_ = cls == 5, snow = uTile.w > 0.5, sett = uStyle == 1 && (cls == 2 || (!cross_ && ax > 7.42)), old = open_ || !(cls == 1 || (cls == 0 && s2 > 0.62) || (uStyle == 2 && cls != 4));
    la = old ? M_asphaltOld : M_asphaltNew; ta = vec3((old ? 0.94 : 1.22) + 0.22 * (s3 - 0.5)); if (cls == 4 && old) ta *= 1.14;
    // laid again here and there: trenches along the street, squares, a seam of tar around each
    lb = old ? M_asphaltNew : M_asphaltOld; tb = vec3(old ? 1.08 : 0.80); float dp;
    vec2 cx = b - 48.0 * sg; vec4 hx = h24(floor(P - cx + 0.5)); // from the middle of the crossing; each has been dug up in its own places
    if (cross_) { dp = hx.x > 0.35 ? box(cx - (hx.yz - 0.5) * 11.0, vec2(1.1 + 4.2 * hx.w * hx.w, 1.0 + 3.6 * fract(hx.x * 7.3))) : 9.0; if (hx.w > 0.4) dp = min(dp, box((hx.z > 0.5 ? cx : cx.yx) - vec2((fract(hx.y * 5.7) - 0.5) * 13.0, 0.0), vec2(0.38, 10.5))); }
    else { float len = 8.0 + 34.0 * s3, c0 = (s4 - 0.5) * 40.0; dp = min(box(vec2(lat - (s2 - 0.5) * 13.0, t - c0), vec2(0.42 + 0.4 * s4, len)), box(vec2(lat - (s4 > 0.5 ? 1.75 : -5.1), t + 28.0 * (s2 - 0.5) - 12.0 * end), vec2(1.6, 2.2 + 5.0 * s3))); if (s3 > 0.45) dp = min(dp, box(vec2(lat + 4.0, t - c0 - len), vec2(6.0 * s2 + 3.0, 0.55))); }
    kb = inside(dp + (nA.g - 0.5) * 0.02, f); float seal = bar(dp + 0.01, 0.022 + 0.018 * nA.r, f) * (old ? 1.0 : 0.55);
    if (cls == 2 && !cross_ && uStyle != 1) { lb = M_plates; tb = vec3(1.12); kb = 0.86 * smoothstep(0.56, 0.68, nB.g * 0.62 + nA.r * 0.22 + 0.14 * exp(-lx * lx)); seal = 0.0; }
    if (open_) { ta = vec3(1.02); seal *= 0.6; if (snow) { la = M_snow; ta = vec3(0.78, 0.80, 0.84); kb = 0.0; seal = 0.0; } }
    if (cls == 3) { la = M_concrete; ta = vec3(0.70, 0.69, 0.67); lb = M_asphaltNew; kb *= step(0.4, s2); slab = 1.0; g2 = vec2(lat, t); z = vec2(3.36, 6.0); fj = fa; joint = 0.022; vary = 0.22; }
    if (sett) { la = M_cobble; ta = cls == 2 ? vec3(0.95, 0.96, 1.0) : vec3(0.86); kb = 0.0; seal = 0.0; two = 0.0; if (!ns && !cross_) ra = mat2(0.0, 1.0, 1.0, 0.0); pa = ra * P; dax = ra * dx; day = ra * dy; pa.x += floor(pa.y / 1.6) * 0.7123 * 1.6; }
    // two tracks polished by tyres, oil down the middle, both darker where cars wait
    float wait = appr ? smoothstep(40.0, 17.0, al) * step(12.0, al) : 0.0, tr = body ? exp(-pow((abs(lx) - 0.80) * 2.7, 2.0)) : 0.0, drip = body ? exp(-lx * lx * 5.5) * (0.35 + 0.9 * nA.r) : 0.0;
    if (cross_) tr = 0.55 * exp(-pow((length(48.0 - a - 13.0) - 9.0) * 0.45, 2.0));
    dark *= 1.0 - tr * (old ? 0.13 : 0.02) - tr * wait * 0.22; ro -= tr * 0.09; dark *= 1.0 - 0.42 * drip * (0.35 + wait) - 0.30 * nA.a * (0.3 + 0.7 * (1.0 - tr)) * (ax > 7.3 ? 1.6 : 1.0); worn = 1.0 - 0.55 * tr;
    // somebody braked here: two black lines that swing a little and fade in
    if (body && s4 > 0.42 && !sett) { float k = (al - 26.0 - 20.0 * s2) / (9.0 + 12.0 * s3), x = lat - (t > 0.0 ? 1.0 : -1.0) * uHand * (s4 > 0.7 ? 5.1 : 1.75) - (s3 - 0.5) * 2.4 * k * k; if (k > 0.0 && k < 1.0) { float g = clamp(bar(abs(x) - 0.76, 0.095, fa.x), 0.0, 1.0) * smoothstep(1.0, 0.55, k) * smoothstep(0.0, 0.06, k) * (0.45 + 0.75 * nA.g); dark *= 1.0 - 0.62 * g; ro -= 0.10 * g; worn -= 0.4 * g; } }
    // seams between the lanes, cracks, tar
    if (!sett && !snow) { vec3 k = bars(vec3(ax - 3.62, lat - 0.36, ax - 7.05), vec3(0.011, 0.009, 0.012), vec3(fa.x)); if (!cross_ && cls != 3) dark *= 1.0 - (old ? 0.55 : 0.30) * (k.x + k.y + k.z) * (0.35 + 0.65 * nA.g); dark *= 1.0 - (old ? 0.80 : 0.56 * smoothstep(0.55, 0.7, nB.r)) * crack; if (cls == 0 || cls == 4) seal = max(seal, smoothstep(0.35, 0.5, nB.r) * bar(nA.b * 0.2, 0.026, f) * 0.9); }
    // manholes and gullies
    if ((body || cross_) && !open_) { iron = 1; pm = cross_ ? vec2(abs(cx.x - (hx.x - 0.5) * 3.0) - 2.6 - 3.0 * hx.y, cx.y - (hx.z - 0.5) * 9.0) : vec2(lat - (s3 > 0.5 ? 1.75 : -1.7), abs(t - 7.0) - 14.0 - 9.0 * s2); }
    float gut = uStyle == 1 ? 0.30 : 0.46; if (kd < gut && kind != 9) { if (uStyle == 1) { la = M_cobble; two = 0.0; ta = vec3(0.8); ra = mat2(1.0); pa = P; dax = dx; day = dy; } else { la = M_concrete; ta = vec3(0.60, 0.585, 0.555); dark *= 1.0 - 0.5 * dash((ns ? b.y : b.x) + 60.0, 3.0, 0.012, fa.y); } kb = 0.0; seal = 0.0; slab = 0.0; }
    dark *= 1.0 - 0.5 * bar(kd - gut, 0.010, f); dark *= 1.0 - (0.30 + 0.35 * nA.r) * exp(-kd * 5.0); ao *= 1.0 - 0.45 * exp(-kd * 14.0); damp += 0.32 * exp(-kd * 2.4);
    if (!cross_ && kind != 9 && kd < 0.60) { iron = 2; pm = vec2(kd - 0.27, abs(abs(t) - 16.6 - 6.0 * s2)); ph = vec2(0.21, 0.36); }

    // ── paint ──
    if (!cross_ && ax < 9.95) {
      bool main_ = cls <= 1, lined = cls != 4 && !(sett && cls == 2), bus = cls == 1 && ax > 3.43 && ax < 7.3, joint_ = jc > 0.5, gold = uStyle == 0 || (uStyle == 2 && main_); float on = !joint_ ? 1.0 : open_ ? step(11.0, al) : smoothstep(17.3, 17.32, al), u = uHand * (ax - (ax < 3.43 ? 1.75 : 5.1)); // u: to the driver's right
      // along the street: the middle, between the lanes, the edge. Where, half width, rhythm; as long as its period = unbroken
      vec3 per = vec3(12.0, open_ ? 12.0 : 8.0, 1.0), len = per; if (open_ ? uStyle != 0 : uStyle == 0 ? cls == 4 : uStyle == 1 && al > 30.0) len.x = open_ ? 6.0 : 3.0; if (open_ || uStyle == 1 || !appr || al > 36.0) len.y = uStyle == 2 && !open_ ? 4.0 : 3.0; if (uStyle == 1 && !open_) len.z = 0.5;
      vec3 k = bars(vec3(uStyle == 0 && cls != 4 ? ax - 0.165 : lat, ax - 3.43, ax - (open_ ? 6.80 : 7.38)), vec3(uStyle == 0 ? 0.055 : 0.068, uStyle == 1 && bus ? 0.12 : 0.055, 0.053), vec3(fa.x)) * dashes(vec3(t + 96.0), per, len, vec3(fa.y)) * on;
      if (sett && ax < 7.42 || snow) k.x = 0.0; if (!lined || snow) k.yz = vec2(0.0); if (!open_ && al < 17.0) k.z = 0.0; float w = k.y + k.z + (gold ? 0.0 : k.x), y = gold ? k.x : 0.0;
      if (!open_) { // across it: zebra, stop line, the ends of the parking bays (they are where the parked cars are, 7.6 m each from 20 m on)
        float o = (ns ? b.y : b.x) + 48.0, m = mod(o - 16.7, 7.6), step_ = uStyle == 0 ? 1.2 : uStyle == 1 ? 1.0 : 0.9; k = bars(vec3(al - 14.2, al - 17.1, min(m, 7.6 - m)), vec3(uStyle == 1 ? 1.6 : 1.5, uStyle == 1 ? 0.25 : 0.22, 0.05), vec3(fa.y));
        w += k.x * dash(lat + 48.0 + step_ * 0.25, step_, step_ * 0.5, fa.x) * step(ax, 9.45) * (joint_ && cls != 3 ? 1.0 : 0.0) + k.y * step(0.32, ax) * step(ax, 7.35) * (joint_ && appr ? 1.0 : 0.0) + k.z * step(uStyle == 0 ? 7.0 : 7.4, ax) * step(ax, uStyle == 0 ? 9.4 : 9.9) * step(16.6, al) * step(o, 77.6);
        // arrows and words on the way to the crossing: which sign it is, where on it, how large a pixel
        int sn = -1, lw = -1; float li = 0.0; vec2 su = vec2(0.0), sw = vec2(1.0);
        if (joint_ && appr && lined && !sett && al > 19.0 && al < 62.0 && ax < 7.2) {
          bool far = uStyle == 2 && al > 36.0; if (al < 27.5) sn = cls == 2 ? -1 : cls == 1 && ax > 3.43 ? 41 : ax < 3.43 ? (uHand > 0.0 ? 42 : 43) : s4 > 0.45 ? (uHand > 0.0 ? 44 : 45) : 41; else if (far) sn = 46;
          su = vec2(u / 1.5, (al - (far ? (al < 44.0 ? 40.0 : 50.0) : 24.5)) / 5.0) + 0.5; sw = fa / vec2(1.5, 5.0);
          int word = -1; float w0 = 30.5, len = 4.0; if (uStyle == 0) { word = bus ? 2 : cls == 2 ? 0 : s4 < 0.4 && ax < 3.43 ? 1 : cls == 0 && s4 > 0.8 ? 3 : -1; if (word == 2) len = 3.0; if (word == 0) w0 = 21.5; } else if (uStyle == 1) { if (bus) { word = 2; len = 3.0; } } else { word = cls == 2 ? 5 : bus ? 6 : ax < 3.43 ? 7 : -1; len = cls == 2 ? 3.0 : 2.0; if (cls == 2) w0 = 21.0; }
          vec2 W = vec2(len < 3.5 ? 0.62 : 0.56, 2.5), g = vec2(u / W.x + len * 0.5, (al - w0) / W.y); if (word >= 0 && g.x > 0.0 && g.x < len && g.y > 0.0 && g.y < 1.0) { lw = word; li = g.x; su = vec2(fract(g.x), g.y); sw = fa / W; }
        }
        if (uStyle == 1 && ns && ax > 7.45 && s4 > 0.5) { vec2 g = vec2((b.y - 3.0 * sg.y) * -sg.x / 0.62 + 3.0, (ax - 7.9) / 1.1); if (g.x > 0.0 && g.x < 6.0 && g.y > 0.0 && g.y < 1.0) { lw = 4; li = g.x; su = vec2(fract(g.x), sg.x * uHand > 0.0 ? 1.0 - g.y : g.y); sw = fa.yx / vec2(0.62, 1.1); } }
        if (lw >= 0) sn = letter(lw, int(li)); if (sn >= 0) { float g = sign_(sn, su, sw); if (lw == 7) y += g; else w += g; }
        if (bus && uStyle != 1 && al > 17.3 && !sett) ta = mix(ta, uStyle == 0 ? vec3(1.95, 0.70, 0.60) : vec3(1.75, 0.86, 0.62), 0.80 * smoothstep(0.18, 0.60, nA.g * 0.6 + nB.r * 0.5));
      }
      pk = clamp(max(w, y), 0.0, 1.0); if (y > w) pc = uStyle == 2 ? vec3(0.70, 0.37, 0.03) : yellow;
    } else if (cross_ && uStyle == 0 && jc > 5.5) { // do not stop on the hatching
      vec2 c = 48.0 - a; float d = max(c.x, c.y); vec3 k = dashes(vec3(b.x + b.y, b.x - b.y, 0.0) + 200.0, vec3(2.4), vec3(0.10), vec3(f * 1.4)); pk = clamp(bar(d - 9.4, 0.075, f) + step(d, 9.4) * max(k.x, k.y), 0.0, 1.0);
    }
    if (seal > 0.01) { dark *= 1.0 - 0.72 * seal; ro -= 0.32 * seal; flat_ = 1.0 - 0.8 * seal; pk *= 1.0 - 0.8 * seal; }
  } else if (zone == 1) { // ───────── the kerb
    la = uStyle == 1 ? M_granite : M_concrete; pa = vK; dax = kx; day = ky; two = 0.0; ta = uStyle == 2 ? vec3(0.89) : vec3(0.89, 0.87, 0.84); slab = 1.0; vary = 0.20; g2 = vec2(vK.x, 50.0); z = vec2(uStyle == 1 ? 1.02 : uStyle == 2 ? 0.6 : 3.02, 100.0); fj = vec2(max(abs(kx.x) + abs(ky.x), 4e-4), 1.0);
    float low = clamp((vW.y - 0.01) / 0.11, 0.0, 1.0); dark *= mix(0.74, 1.0, low) * (1.0 - 0.25 * smoothstep(0.5, 0.85, nA.r) * vFace); ao = mix(0.80, 1.0, low);
    float al = min(abs(vK.x), 74.712 - abs(vK.x)); if (uStyle == 0 && vInfo.y > 0.45 && kind < 1 && al > 27.0) { pc = vec3(0.42, 0.035, 0.025); pk = 0.9; worn = 0.62; } else if (uStyle == 0 && kind == 5 && al < 22.0 && al > 5.0) { pc = yellow; pk = 0.85; worn = 0.6; }
  } else { // ───────── inside the kerb
    vec2 u = (P - uSite.xy) * uSite.z; float wall = 6.0; vec4 F = vec4(0.0); vec2 fd = vec2(9.0); bool site = vInfo.w < 0.5 && min(u.x, u.y) > 0.0 && max(u.x, u.y) < 1.0;
    if (site) { wall = textureLod(tWall, u, 0.0).r * 6.0; vec2 c = floor((P - uSite.xy) / uSite.w); F = texelFetch(tFeat, ivec2(c), 0) * 255.0; vec2 mid = (c + 0.5) * uSite.w + uSite.xy + (floor(F.rg + 0.5) - 128.0) / 16.0; float g = F.a * 0.01227185; fd = P - mid; fd = vec2(fd.x * cos(g) - fd.y * sin(g), fd.x * sin(g) + fd.y * cos(g)); }
    int feat = int(F.b + 0.5); float deep = -kd;
    // yards of all kinds: mended in rectangles (mend: how plain the seam), spots of oil, a strip of concrete along the walls (as wide as apron), marked bays (counted from pb)
    float mend = 0.0, stain = 0.0, apron = -1.0, bays = 0.0; vec2 pb = P;
    // which plot: -1 the pavement, -2 a parcel beyond the plan, -3 behind the promenade, or its kind. One after the other and not 'else if': eleven levels deep Direct3D's compiler takes a third longer
    int plot = deep < 4.5 && kind != 9 ? -1 : vInfo.w > 0.5 && (kind == 0 || kind == 5 || kind == 6) ? -2 : kind == 10 ? (coast > 7.5 ? -3 : 0) : kind;
    if (plot == -1) { // the pavement
      if (uStyle == 0) { la = M_concrete; ta = vec3(0.80, 0.79, 0.765); slab = 1.0; vary = 0.20; }
      else if (uStyle == 1) { la = M_asphaltNew; ta = vec3(1.75, 1.72, 1.72); ro -= 0.04; dark *= 1.0 - 0.35 * bar(deep - 0.17, 0.012, f); }
      else { la = M_pavers; ta = mix(vec3(0.78, 0.77, 0.75), vec3(0.80, 0.68, 0.58), step(0.55, vInfo.y)); two = 0.0; stud = bar(deep - 2.6, 0.15, f); }
      vec2 r0 = 38.0 - a; float side = min(r0.x, r0.y), al = r0.x < r0.y ? a.y : a.x; if (has.x && has.y && al > 32.0 && al < 34.9 && side > 0.18 && side < 0.95 && uStyle != 1) stud = inside(max(abs(al - 33.45) - 1.4, abs(side - 0.565) - 0.36), f); // where the kerb is lowered
      dark *= 1.0 - 0.22 * nA.a - 0.16 * smoothstep(0.5, 0.8, nA.g); damp -= 0.10;
      vec2 id = floor(b / z); vec4 h = h24(id + vInfo.y * 91.0); if (uStyle == 0 && h.x > 0.93) ta *= 1.16; if (h.y > 0.985) { iron = 3; pm = b - (id + 0.5) * z; ph = vec2(0.30, 0.22); } // the odd slab laid later, lids of the water board
    }
    if (plot == -2) { // beyond the plan: parcels back to back, each with a floor of its own under and around its house
      vec2 c = vInfo.y > 0.5 ? b : b.yx, y = vec2(kind == 6 ? 16.75 : 22.333, 33.5), p = (c + 33.5) / y, id = floor(p); p = (p - id) * y; if (id.y > 0.5) p.y = y.y - p.y; vec4 h = h24(id + vInfo.y * 93.0); float side = min(p.x, y.x - p.x), back = y.y - p.y; // p.y: metres from the pavement
      if (kind == 6) { green = true; la = M_grass; ta = mix(vec3(0.84, 0.86, 0.72), vec3(1.60, 1.24, 0.86), smoothstep(0.25, 0.95, h.y * 0.8 + nB.r * 0.35)); lb = h.z > 0.45 ? M_concrete : M_asphaltOld; tb = h.z > 0.45 ? vec3(0.56, 0.54, 0.50) : vec3(1.2);
        float d = box(p - vec2(h.x > 0.5 ? 3.0 : y.x - 3.0, 4.0 + 5.0 * h.z), vec2(1.5 + 1.2 * step(0.7, h.w), 5.0 + 4.5 * h.z)); if (h.w > 0.35) d = min(d, box(p - vec2(y.x * (0.35 + 0.3 * h.x), 20.0 + 5.0 * h.w), vec2(2.0 + 3.0 * h.z, 1.2 + 2.2 * h.x)));
        kb = inside(d, f); if (h.z < 0.16) { la = M_dirt; ta = vec3(0.85, 0.78, 0.68); }
        if (h.y > 0.70 && uStyle == 0 && uLand.w > 0.5) { d = box(p - vec2(y.x * 0.5, 28.6), vec2(3.3, 1.5)) - 0.8; kb = max(kb, inside(d - 0.9, f)); float k = inside(d, f); tb = mix(tb, vec3(0.16, 0.62, 0.78), k); ro -= 0.6 * k; } } // a pool behind every third house where the sun shines
      else { la = h.x < 0.34 ? M_concrete : h.x < 0.70 ? M_asphaltOld : h.x < 0.84 ? M_gravel : M_pavers; ta = h.x < 0.34 ? vec3(0.70, 0.685, 0.65) : h.x < 0.70 ? vec3(1.05) : h.x < 0.84 ? vec3(1.1, 1.04, 0.96) : vec3(0.92, 0.80, 0.70); lb = M_grass; tb = vec3(1.0, 0.98, 0.85); kb = kind == 0 && h.y > 0.62 ? inside(abs(back - 6.0) - 5.2, f) : 0.0; stain = 0.45; }
      ta *= 0.84 + 0.30 * fract(h.x * 37.0); float line_ = min(side, back), hedge = kind == 6 ? inside(line_ - 0.45 - 0.35 * nA.g, f) * step(6.0, p.y) : 0.0; if (hedge > 0.0) { la = M_meadow; ta = mix(ta, vec3(0.42, 0.58, 0.40), hedge); ao *= 1.0 - 0.3 * hedge; } else dark *= 1.0 - 0.55 * bar(line_, 0.10, f);
    }
    if (plot == -3) { // behind the promenade: stretches of lawn, of parked cars, of works yard
      vec2 y = vec2(32.0, 48.0), p = (P + 9.6) / y, id = floor(p), e = (0.5 - abs(p - id - 0.5)) * y; float h = h21(id + 11.0), edge = min(min(e.x, e.y), coast - 7.5);
      if (h < 0.42) { green = true; la = M_grass; ta = mix(vec3(0.80, 0.88, 0.78), vec3(1.30, 1.10, 0.80), nB.r); lb = M_gravel; tb = vec3(1.25, 1.08, 0.88); kb = inside(abs(edge - 5.0 - 1.4 * sin((P.x + P.y) * 0.13)) - 1.0, f); }
      else if (h < 0.72) { la = M_asphaltOld; stain = 0.5; pb += 900.05; bays = step(2.4, edge); }
      else { ta = vec3(0.68, 0.66, 0.62); slab = 1.0; z = vec2(5.8216, 4.3662); joint = 0.028; dark *= 1.0 - 0.45 * smoothstep(0.50, 0.74, nB.g * 0.6 + nA.r * 0.45); }
      dark *= 1.0 - 0.6 * bar(edge - 0.1, 0.012, f); if (edge < 0.1) { la = M_concrete; ta = vec3(0.85); kb = 0.0; }
    }
    if (plot == 0) { // between the buildings: paved forecourts, or yards
      if (vInfo.y > 0.42 || kind == 10) { la = uStyle == 1 ? M_granite : uStyle == 2 ? M_pavers : M_concrete; if (uStyle == 2) two = 0.0; else slab = 1.0; z = uStyle == 1 ? vec2(0.8, 0.5) : vec2(1.4554 * 0.5); vary = 0.22; vec3 k = bars(vec3(mod(b + 48.0, 5.8216) - 2.9108, 9.0), vec3(0.36), vec3(f)); ta = mix(vec3(0.78, 0.76, 0.73), vec3(0.70, 0.62, 0.55), step(0.7, fract(vInfo.y * 9.0))) * (1.0 - 0.34 * clamp(k.x + k.y, 0.0, 1.0)); }
      else { la = M_asphaltOld; ta = vec3(1.02); mend = 0.45; stain = 0.5; apron = 1.1; }
      dark *= 1.0 - 0.6 * bar(coast - 0.9, 0.02, f);
    }
    if (plot == 7) { la = M_granite; slab = 1.0; z = vec2(1.4554, 0.7277); ta = vec3(0.92, 0.88, 0.82) * mix(vec3(1.0), vec3(0.50, 0.47, 0.46), dash(max(a.x, a.y) + 1.4, 5.8216, 0.7277, f)); vary = 0.24; ro -= 0.10; if (a.x > a.y) { g2 = b.yx; fj = fw.yx; } }
    if (plot == 1) { // park: lawn, gravel paths, beds
      green = true; la = M_grass; float ph0 = vInfo.y * 40.0; vec2 wob = 3.4 * sin(b.yx * vec2(0.105, 0.12) + ph0 * vec2(1.0, 1.7)) + 1.3 * sin(b.yx * vec2(0.27, 0.24) + ph0 * vec2(2.1, 1.0)), p = b + wob; float ring = length(p * vec2(1.0, 1.1)), r = min(min(abs(ring - 23.0) - 1.55, abs(p.x - p.y) * 0.7071 - 1.35), abs(b.x + wob.y * 0.3) - (vInfo.y > 0.5 ? 1.2 : -9.0)); r = max(r, 0.4 - wall);
      bed = inside(abs(ring - 28.0) - 1.1, f) * smoothstep(0.52, 0.56, nB.r); lb = M_gravel; tb = uStyle == 1 ? vec3(1.65, 1.42, 1.05) : vec3(1.35, 1.15, 0.90); kb = inside(r, f); dark *= 1.0 - 0.5 * bar(r - 0.05, 0.06, f); if (wall < 1.0) { kb = 1.0; tb = vec3(1.1); }
      ta = mix(vec3(0.82, 0.86, 0.80), vec3(1.25, 1.12, 0.85), nB.r) * (0.86 + 0.28 * dash(b.x * 0.94 + b.y * 0.34 + 200.0, 2.8, 1.4, f));
    }
    if (plot == 2) { // sports ground
      vec2 c = P - vGroup.xy, fc = fw; if (vGroup.w > vGroup.z) { c = c.yx; fc = fw.yx; } vec2 hs = vec2(42.0, 26.0) * clamp(min(vGroup.z, vGroup.w) / 96.0, 0.42, 1.0); float el = length(c / (hs + vec2(20.0, 24.0) * hs.x / 42.0)), tk = (1.0 - el) * 46.0, r = length(c);
      if (box(c, hs + 3.0) < 2.0 || tk > 9.9) { green = true; la = M_grass; ta = vec3(0.86, 1.06, 0.84) * (0.80 + 0.40 * dash(c.x + 210.0, 10.5, 5.25, fc.x)); pc = vec3(0.78); vec2 g = vec2(abs(c.x) - hs.x, c.y); // g: from the middle of the goal
        vec3 k = bars(vec3(box(c, hs), box(g + vec2(6.8, 0.0), vec2(6.8, 16.6)), box(g + vec2(2.3, 0.0), vec2(2.3, 7.6))), vec3(0.06), vec3(f)), m = bars(vec3(c.x, r - 7.6, length(g + vec2(9.0, 0.0)) - 7.6), vec3(0.06), vec3(fc.x, f, f)); pk = clamp(k.x + k.y + k.z + m.x * step(abs(c.y), hs.y) + m.y + m.z * step(g.x, -13.6) + inside(r - 0.2, f), 0.0, 1.0) * 0.92; }
      else if (el < 1.0) { la = M_asphaltNew; ta = vec3(3.4, 0.98, 0.72); pk = dash(tk + 40.0, 1.22, 0.06, f); }
      else { ta = vec3(0.72); slab = 1.0; z = vec2(2.9108); }
    }
    if (plot == 3 || plot == 4) { // hard standing: big slabs of concrete, stains, rails
      float st = smoothstep(0.50, 0.74, nB.g * 0.6 + nA.r * 0.45); ta = (kind == 4 ? vec3(0.56, 0.55, 0.53) : vec3(0.66, 0.645, 0.61)) * mix(vec3(1.0), vec3(1.10, 0.86, 0.66), smoothstep(0.62, 0.8, nB.r)); slab = 1.0; z = vec2(5.8216, 4.3662); joint = 0.028; vary = 0.24; dark *= 1.0 - 0.55 * st; ro -= 0.16 * st; mend = 0.5; stain = 0.45; pc = yellow;
      if (kind == 3) { vec3 k = bars(vec3(wall - 2.6, wall - 2.02, mod(b.x + 48.0, 23.2864) - 11.6432), vec3(0.07, 0.05, 0.16), vec3(f)); pk = k.x; dark *= (1.0 - 0.55 * k.y) * mix(1.0, 0.12 + 0.8 * dash(b.y + 60.0, 0.07, 0.036, fw.y), k.z); metal = 0.7 * k.z; if (wall < 2.0) { mend = 0.0; lb = M_gravel; kb = 1.0; tb = vec3(0.9); } }
      else { vec3 g = dashes(vec3(b + 48.06, 0.0), vec3(18.5, 12.8, 1.0), vec3(0.12, 0.12, 0.0), vec3(fw, 1.0)), k = bars(mod(b.x + 48.0, 18.5) - vec3(9.1, 11.7, 99.0), vec3(0.07), vec3(fw.x)); float w = max(g.x, g.y) * step(1.0, wall), y = k.x + k.y; pk = max(w, y); if (w > y) pc = vec3(0.70, 0.69, 0.66); }
      if (vInfo.z > 0.5) { float r = min(abs(abs(coast - 9.0) - 4.5), 9.0); vec3 k = bars(vec3(r, r, coast - 1.35), vec3(0.036, 0.10, 0.12), vec3(f)); dark *= mix(1.0, 0.25, k.y) * mix(1.0, 7.0, k.x); metal = max(metal, k.x * 0.9); ro -= 0.45 * k.x; pk *= 1.0 - k.y; if (coast < 1.7) { pc = yellow; pk = max(pk, k.z); } } // the crane's rails, a yellow line at the edge
    }
    if (plot == 5) { la = M_asphaltOld; mend = 0.5; stain = 0.55; apron = 1.6; if (feat == 0 && wall > 2.2) { pb = b + vec2(60.05, 48.0); bays = step(max(a.x, a.y), 31.8); } }
    if (plot == 6) { green = true; la = M_grass; ta = mix(vec3(0.84, 0.90, 0.80), vec3(1.35, 1.12, 0.80), smoothstep(0.35, 0.8, nB.r)) * (0.9 + 0.2 * dash(b.x + b.y * 0.2 + 100.0, 1.7, 0.85, f)); lb = M_concrete; tb = vec3(0.76, 0.75, 0.72); kb = inside(wall - 1.0, f); float x = mod(b.x + 37.5, 25.0) - 12.5; if (feat == 0) kb = max(kb, inside(box(vec2(x - 0.5, a.y - 30.5), vec2(0.6, 4.0)), f) * step(a.x, 37.5)); dark *= 1.0 - 0.6 * bar(abs(x) - 12.5, 0.16, fw.x) * step(a.y, 33.0) * step(1.0, wall); }
    if (plot == 8) { la = M_gravel; ta = vec3(1.05, 1.04, 1.02); lb = M_concrete; tb = vec3(0.78); kb = inside(wall - 0.7, f); }
    if (plot == 9) { green = true; Wild w = wild(P, landAt(P), 0.0, nA, nB, f); la = w.la; lb = w.lb; ta = w.ta; tb = w.tb; kb = w.kb; soft = w.soft; bool road = verge < 9.0; float k = road ? smoothstep(1.5, 0.7, verge + (nA.g - 0.5) * 0.9) : smoothstep(2.2, 0.4, deep + (nA.g - 0.5) * 1.6); if (k > kb && !(road && uTile.w > 0.5)) { lb = road ? M_gravel : M_dirt; tb = road ? vec3(0.95, 0.88, 0.80) : vec3(1.0, 0.95, 0.88); kb = k; soft = 0.0; } }
    if (mend > 0.0) { vec2 k = relaid(b, kind == 5 ? vec2(24.0, 19.2) : kind == 0 ? vec2(16.0, 12.0) : vec2(11.6432, 13.0986), vInfo.y, 0.27); lb = M_asphaltNew; tb = vec3(1.28); kb = k.x; dark *= 1.0 - mend * bar(k.y, 0.03, f) * (0.3 + 0.7 * k.x); if (la == M_asphaltOld) dark *= 1.0 - 0.72 * crack; }
    if (wall < apron) { la = M_concrete; ta = vec3(0.75); kb = 0.0; dark *= 1.0 - 0.6 * bar(wall - apron + 0.01, 0.012, f); }
    if (bays > 0.0) { float r = mod(pb.y, 17.4) - 8.7; pk = (dash(pb.x, 2.75, 0.10, fw.x) * bar(abs(r) - 2.6, 2.6, fw.y) + bar(r, 0.05, fw.y)) * bays; }
    if (feat > 0) { // something stands here: 1 a tree, 2 a parked car, 3 a stop or a container, 4 a lamp or a post, 5 a bush
      float r = length(fd); vec2 hb = feat == 1 ? vec2(0.74) : feat == 2 ? vec2(1.40, 2.75) : feat == 3 ? vec2(1.6, 7.0) : vec2(0.30); float d = feat == 1 && uStyle == 1 ? r - 0.86 : box(fd, hb), k = feat == 5 ? 0.95 * smoothstep(1.35, 0.55, r + (nA.g - 0.5) * 0.8) : inside(d, f);
      if (feat == 2) { vec2 e = abs(fd) - hb; vec3 g = bars(vec3(e, 9.0), vec3(0.05), vec3(f)); pk = green ? 0.0 : max(pk * step(0.2, max(e.x, e.y)), clamp(g.x * step(e.y, 0.05) + (uStyle == 0 ? 0.0 : g.y * step(e.x, 0.05)), 0.0, 1.0)); pc = vec3(0.74, 0.735, 0.71); if (!green) dark *= 1.0 - 0.55 * smoothstep(0.75, 0.0, length(fd * vec2(1.4, 0.7) - vec2(0.0, 0.9))) * nA.r * k; }
      else { if (feat != 5) dark *= 1.0 - 0.65 * bar(d, 0.015, f); slab *= 1.0 - k; pk *= 1.0 - k; if (feat == 4) ta = mix(ta, vec3(0.9), green ? 0.0 : k); else { lb = feat == 3 ? M_concrete : M_dirt; tb = feat == 3 ? vec3(0.80, 0.78, 0.74) : vec3(0.65, 0.60, 0.545); kb = max(kb, k); }
        if (feat == 3) dark *= 1.0 - 0.6 * max(bar(fd.x, 0.008, f), dash(fd.y + 30.0, 2.4, 0.016, f)) * k; if (feat == 1 && uStyle == 1) { float g = max(bar(r - 0.80, 0.05, f), dash(r, 0.075, 0.04, f) * step(0.26, r)) * k; metal = 0.6 * g; ta = mix(ta, vec3(0.5), k); kb = max(kb - g, 0.0); dark *= mix(1.0, 0.35, g); } } }
    if (bed > 0.01) { lb = M_dirt; tb = vec3(0.55, 0.46, 0.40); kb = max(kb, bed); }
    dark *= 1.0 - stain * nA.a; ao *= mix(0.42, 1.0, smoothstep(0.0, 1.5, wall)); dark *= 1.0 - (green ? 0.0 : 0.28) * exp(-wall * 2.2) * (0.5 + nA.r); if (green) { damp -= 0.5; por = 0.3; }
  }
  if (stud > 0.0) { vec2 d = fract(b / 0.057) - 0.5; float r = length(d), k = stud * clamp(1.3 - f * 60.0, 0.0, 1.0); if (uStyle == 2) la = M_concrete; ta = mix(ta, uStyle == 2 ? vec3(1.30, 0.86, 0.16) : vec3(1.18, 0.72, 0.13), stud); tilt += d * (1.0 - smoothstep(0.30, 0.41, r)) * -2.6 * k; dark *= 1.0 - 0.35 * k * smoothstep(0.38, 0.5, r); slab *= 1.0 - stud; }
  if (iron > 0 && max(abs(pm.x), abs(pm.y)) < 1.0) { // a lid with its tread, round or square, or the bars of a grating
    float d = iron == 1 ? length(pm) - 0.33 : box(pm, ph), k = inside(d, f); vec3 g = dashes(iron == 1 ? vec3(pm, 0.0) + 40.0 : vec3(iron == 2 ? pm.y : pm.x + pm.y) + 40.0, vec3(0.08), vec3(0.04), vec3(f)); float tread = iron == 1 ? g.x * g.y : g.x;
    if (iron == 1) { lb = M_asphaltNew; tb = vec3(1.0); kb = max(kb, 0.9 * inside(box(pm, vec2(0.52)), f)); } kb *= 1.0 - k; dark *= mix(1.0, iron == 2 ? 0.10 + 0.75 * tread : 0.42 + 0.34 * tread, k) * (1.0 - (iron == 2 ? 0.0 : 0.8) * bar(d - 0.013, 0.015, f)); metal = 0.68 * k; ro -= 0.32 * k; ta = mix(ta, vec3(1.15, 1.02, 0.92), k); pk *= 1.0 - k; slab *= 1.0 - k; }
  if (slab > 0.01) { vec2 id = floor(g2 / z), h = h24(id + vInfo.y * 7.0).xy; vec3 k = dashes(vec3(g2 + 200.0 * z + joint * 0.5, 0.0), vec3(z, 1.0), vec3(joint, joint, 0.0), vec3(fj, 1.0)); float far = clamp(1.5 - f / min(z.x, z.y) * 1.8, 0.0, 1.0); ta *= 1.0 + vary * (h.x - 0.5) * far * slab; pa += (h - 0.5) * 3.7; dark *= 1.0 - 0.68 * max(k.x, k.y) * slab * (1.0 - kb); tilt += (h - 0.5) * 0.020 * far * slab; }

  // ───────── read the pictures
  Mat A = mat(la, pa, dax, day); vec2 sl = A.slope * ra; float tone = A.tone, h = A.h;
  if (two > 0.5) { mat2 r2 = mat2(0.7986, 0.6018, -0.6018, 0.7986) * 0.287; Mat A2 = mat(la, r2 * pa + 3.3, r2 * dax, r2 * day); float k = green ? 0.45 : 0.30; tone = mix(tone, A2.tone, k); sl = mix(sl, (A2.slope * r2) / 0.287, k * 0.8); h = mix(h, A2.h, k * 0.6); }
  vec3 col = mix(uLo[la], uHi[la], tone) * ta; vec2 rr = uLay[la].zw; float rough = mix(rr.x, rr.y, tone);
  if (kb > 0.004 && lb >= 0) { Mat B = mat(lb, P, dx, dy); float k = over(kb, B.h - h, soft); vec3 c = mix(uLo[lb], uHi[lb], B.tone) * tb; if (bed > 0.3) { // flowers stand in clumps of one colour with a few strays, no two of a size, between their leaves
      vec2 e = P * 8.5, q = fract(e) - 0.5; vec4 n = h24(floor(e)), m = h24(floor(P * 0.40 + (nB.rg - 0.5) * 1.7) + 7.0); q -= (n.yz - 0.5) * 0.46; float R = 0.22 + 0.22 * n.w, r = length(q), on = step(0.20, n.x) * smoothstep(R, R - 0.11, r) * clamp(1.2 - f * 3.0, 0.3, 1.0), t = fract(m.x + step(0.93, n.x) * 0.37);
      vec3 hue = (t < 0.24 ? vec3(0.62, 0.42, 0.03) : t < 0.46 ? vec3(0.50, 0.03, 0.05) : t < 0.64 ? vec3(0.62, 0.59, 0.60) : t < 0.82 ? vec3(0.27, 0.07, 0.40) : vec3(0.62, 0.20, 0.33)) * (0.66 + 0.55 * n.y); c = mix(mix(c, vec3(0.032, 0.076, 0.018) * (0.45 + 1.25 * nA.g), 0.86), hue * mix(0.42, 1.08, smoothstep(R, R * 0.3, r)), on * 0.92); sl += q * on * 1.5; }
    col = mix(col, c, k); sl = mix(sl, B.slope, k); h = mix(h, B.h, k); tone = mix(tone, B.tone, k); rough = mix(rough, mix(uLay[lb].z, uLay[lb].w, B.tone), k); }
  sl = sl * flat_ + tilt; col *= dark * (0.80 + 0.26 * nB.r + 0.16 * nA.g); rough = clamp(rough + ro + 0.08 * (nA.g - 0.5), 0.04, 1.0);
  // paint lies on the stones, not between them, and goes where the wheels run
  if (pk > 0.003) { float left = smoothstep(0.16, 0.50, (h * 0.55 + tone * 0.25) + (nB.g - 0.5) * 0.45 + (nA.r - 0.5) * 0.30 + worn * 0.42 - 0.16); pk = clamp(pk, 0.0, 1.0) * left * (green ? 0.75 : 1.0); col = mix(col, pc * (0.74 + 0.30 * tone) * (0.86 + 0.20 * nA.g) * mix(1.0, dark, 0.55), pk); rough = mix(rough, 0.58, pk); sl *= 1.0 - 0.45 * pk; metal *= 1.0 - pk; }
  Surf s = rudSurf(col, vec3(0.0, 1.0, 0.0)); s.rough = rough; s.metal = metal; s.ao = ao * mix(1.0, 0.55 + 0.45 * smoothstep(0.0, 0.55, h), 0.55);
  // rain
  float mirror = 0.0; if (uAir.w > 0.01) { // a puddle has a dark damp edge, which must not shine more than the street does: against a low sun that is a white line round every puddle; which stones look out of the water shows only close by
    float lie = hollow(P, nA) + damp + 0.05 * (nB.g - 0.5) + mix(0.01, 0.02 * (1.0 - h), smoothstep(0.035, 0.012, f)) - (1.0 - uAir.w) * 0.15, flat1 = zone == 1 ? 0.0 : 1.0, pud = smoothstep(0.665, 0.690, lie) * flat1, rim = smoothstep(0.590, 0.668, lie) * flat1, wet = max(uAir.w, rim); s.albedo *= mix(1.0, 0.52, wet * por); s.rough = mix(s.rough, s.rough * 0.30 + 0.05, uAir.w * por) * (1.0 - 0.18 * rim * por); s.rough = pud > 0.5 ? 0.025 : s.rough; sl *= mix(1.0, 0.55, wet) * (1.0 - 0.97 * pud); s.albedo *= 1.0 - 0.35 * pud; s.metal *= 1.0 - pud; s.ao = mix(s.ao, 1.0, pud); mirror = max(pud, step(0.5, por) * smoothstep(0.3, 0.7, uAir.w) * 0.3333); } // the picture keeps two bits of this: a third is the least that does not come out as dots
  float left = 1.0; if (uHurts > 0.5) left = wound(s, sl, P, dx, dy, f, nA, nB); mirror *= left; if (zone != 1) mirror = max(mirror, pool(s, sl, P, nA, min(length(dx), length(dy))));
  vec3 N = normalize(vN); s.normal = N + vec3(-sl.x, 0.0, -sl.y); if (zone == 1) { vec2 o = max(q, 0.0) + (q.x > q.y ? vec2(1e-3, 0.0) : vec2(0.0, 1e-3)); float k = clamp(vFace, 0.0, 1.0) * smoothstep(0.07, 0.015, f); s.normal = N * (1.0 - k) + vec3(o.x * (b.x < 0.0 ? -1.0 : 1.0), 0.0, o.y * (b.y < 0.0 ? -1.0 : 1.0)) / length(o) * k + vec3(-sl.x, sl.y, -sl.y) * 0.4 * (1.0 - k * 0.6); } s.normal = normalize(s.normal);
  s.rough = clamp(s.rough + 0.10 * smoothstep(0.02, 0.3, f) * (1.0 - mirror), 0.02, 1.0); s.ao = clamp(s.ao, 0.0, 1.0); s.albedo = max(s.albedo, 0.0);
  if (uAir.z > 0.05) { // under the lamps. Beyond the plan one every 48 m, left and right in turn, fewer and fewer towards the edge of the town
    float g = 0.0, mean = 0.16 * step(vInfo.w, 0.5), high = smoothstep(250.0, 800.0, cameraPosition.y); if (vInfo.w < 0.5) g = textureLod(tWall, (P - uSite.xy) * uSite.z, 0.0).g;
    else if (kind != 9) { vec2 o = (b.yx + 48.0 + 12.0 * sg) / 48.0, r = 48.0 - a - 9.0; vec2 dice = fract((floor(o) + 2.0 * sg) * vec2(0.618, 0.755) + vInfo.y * vec2(17.0, 29.0)); o = (fract(o) - 0.5) * 48.0; o = 1.0 + (o * o + r * r) / mix(71.0, 45.0, high); o = 0.6 / (o * sqrt(o)); g = dot(o * vec2(has), step(dice, vec2(lit(P, nB)))); mean = 0.12 * dot(vec2(has), vec2(lit(P, nB))); }
    s.emit += s.albedo * rudLamp(g, mean, f, 60.0) * (1.0 - 0.40 * high); } // from the air a town at dusk is points and soft lines
  gl_FragColor = vec4(rudShade(s, vW), 1.0 - mirror);
}
#endif`;

export const streetMaterial = (uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial => rudMaterial({ name: 'street', vertex: VERTEX, fragment: FRAGMENT, uniforms, defines: { ...layerDefines(), FLAMES: '' }, plain: true });
/** The same ground for squares that are far away. */
export const farStreetMaterial = (uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial => rudMaterial({ name: 'street far', vertex: VERTEX, fragment: FRAGMENT, uniforms, defines: { ...layerDefines(), FLAMES: '', FAR: '' }, plain: true });
