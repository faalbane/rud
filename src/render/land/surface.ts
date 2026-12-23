/** GLSL that streets and terrain have in common: exact line filters, the material array, the land field, the damage maps. */
import { MAT } from './maps.ts';

/** Levels of the damage map: squares of this width (m) around the action, 1024 texels each. */
export const HURT = [64, 192, 576, 1728] as const;

export const layerDefines = (): Record<string, string> => Object.fromEntries(Object.entries(MAT).map(([k, i]) => ['M_' + k, String(i)]));

/** Vertex and fragment shaders. tLand: r shore, g height, b town, a field. */
export const LAND_FIELD_GLSL = /* glsl */ `
uniform sampler2D tLand; uniform vec4 uLand; // 1 / width of the field, how dry the place is, 1 = a place in the country, 1 = the water is the sea
vec4 landAt(vec2 p) { return textureLod(tLand, p * uLand.x + 0.5, 0.0); }
float shoreOf(vec4 l) { return (l.r * 255.0 - 128.0) * 2.0; }
float heightOf(vec4 l) { return l.g * 510.0; }
/** How far open ground lies below its height field near the water, as wildY() in height.ts. */
float wildDrop(vec4 l) { float s = shoreOf(l); return s >= 16.0 ? 0.0 : 3.0 * (1.0 - l.b) * pow(clamp(1.0 - s / 16.0, 0.0, 1.0), 1.25) + (s < 0.0 ? min(3.0, -s * 0.2) : 0.0); }
`;
/** What grows where nobody has built: the two strongest covers of this point, one laid over the other with a ragged edge. Needs MATERIAL_GLSL, FILTER_GLSL and LAND_FIELD_GLSL. Written for Direct3D's compiler: no loop, no return in the middle, no a ? b : c where a mix() will do (street and terrain are ready in half the time). */
export const WILD_GLSL = /* glsl */ `
uniform sampler2D tCover; // r trees, g grass, b field, a bare; whatever is missing to 1 (with the town) is ice
struct Wild { int la, lb; vec3 ta, tb; float kb, soft; };
float salt = 0.0; // how much of it lies here
vec3 mean_(int l) { return mix(uLo[l], uHi[l], uAvg[l].x); }
/** The outer town: rgb = tint, a = layer. */
vec4 town_(vec2 P, vec4 nB, float f) {
  vec2 q = P * uLand.x * 128.0 + 64.0, id = floor(q), p = (q - id - 0.5) * 25.0; vec4 dice = h24(id + 3.3); vec2 r = dice.xy - 0.5; float h = dice.z * mix(1.0, 0.72, step(0.5, uLand.z)), g = dice.w, front = 12.5 - p.y * (mod(id.y, 2.0) * -2.0 + 1.0), c = mod(id.x, 5.0), hand = step(0.5, g) * 2.0 - 1.0;
  float dry = step(0.75, uLand.y), h1 = step(0.72, h), h2 = step(0.86, h); // in the country nobody paves his yard, in the desert nobody waters it
  float l = mix(mix(mix(float(M_grass), float(M_concrete), h1), float(M_gravel), h2), mix(float(M_playa), float(M_gravel), step(0.5, h)), dry);
  vec3 m = mix(mix(mix(mix(vec3(0.92, 0.94, 0.80), vec3(1.55, 1.24, 0.90), smoothstep(0.2, 0.9, g * 0.55 + nB.r * 0.35 + uLand.y * 0.4)), vec3(0.56, 0.54, 0.50), h1), vec3(0.94, 0.86, 0.76), h2), vec3(0.92, 0.86, 0.80), dry) * mean_(int(l + 0.5)) * (0.88 + 0.24 * g);
  m = mix(m, vec3(0.034, 0.050, 0.019), smoothstep(0.12, 0.35, f) * max(inside(length(p - vec2(hand * -8.0, p.y - front + 21.0 + 3.0 * r.y)) - 2.3 - r.x, f), inside(length(vec2(p.x - hand * 9.0, front - 18.0) - r * 5.0) - 2.6 + r.y, f)) * 0.9); // trees, for whoever looks from far away
  m *= 1.0 - 0.45 * bar(min(25.0 - front, 12.5 - abs(p.x)), 0.30, f); float dr = inside(box(vec2(p.x - hand * 8.4, front - 7.0), vec2(1.35, 5.0)), f), way = inside(min(front, mix(mix(99.0, 12.5 - p.x, step(3.5, c)), 12.5 + p.x, step(c, 0.5))) - 2.8, f);
  m = mix(mix(m, vec3(0.255, 0.245, 0.225), dr), vec3(0.108, 0.105, 0.100), way); l = mix(l, float(M_asphaltOld), step(0.5, max(dr, way))); return vec4(m / mean_(int(l + 0.5)), l);
}
/** Parcels, each its own crop, rows ploughed along it. */
vec4 crops_(vec2 P, vec4 nA, float f) {
  vec2 q = mat2(0.921, 0.390, -0.390, 0.921) * P / vec2(148.0, 86.0); q.x += floor(q.y) * 0.37; vec2 id = floor(q), r = h24(id + 17.0).xy, m = (q - id) * vec2(148.0, 86.0), e = vec2(74.0, 43.0) - abs(m - vec2(74.0, 43.0)); float g = r.y, row = mix(m.x, m.y, step(0.5, r.x)), w = f * 1.2, k = step(0.42, g);
  vec3 t = mix(mix(mix(mix(vec3(0.98, 0.88, 0.78), vec3(0.72, 0.63, 0.55), step(0.24, g)), vec3(0.72, 0.98, 0.55), k), vec3(2.3, 1.75, 1.05), step(0.68, g)), vec3(1.35, 1.35, 0.85), step(0.86, g));
  vec3 d = dashes(vec3(row + 0.01, row, 0.0), vec3(0.9 + 0.9 * k, 24.0, 1.0), vec3(0.40 + 0.15 * k, 12.0, 0.0), vec3(w)); float edge = min(e.x, e.y); t = mix(vec3(0.70, 0.78, 0.55), t * (1.0 - 0.34 * d.x) * (0.90 + 0.2 * d.y), smoothstep(0.6, 1.4, edge + nA.g)); return vec4(t, mix(float(M_meadow), float(M_dirt), step(1.0, edge) * (1.0 - k)));
}
/** s: number and weight of the strongest cover and of the next one. */
vec4 best(vec4 s, float i, float k) { return mix(mix(s, vec4(s.xy, i, k), bvec4(k > s.w)), vec4(i, k, s.xy), bvec4(k > s.y)); }
/** One of six by its number: 0 town, 1 trees, 2 grass, 3 field, 4 bare, 5 ice. */
vec4 cover_(float k, vec4 a, vec4 b, vec4 c, vec4 d, vec4 e, vec4 g) { return mix(mix(mix(mix(mix(a, b, step(0.5, k)), c, step(1.5, k)), d, step(2.5, k)), e, step(3.5, k)), g, step(4.5, k)); }
/** How the clouds of the two noises push the border of each cover about. */
const mat4 WAY = mat4(1.1, -0.6, 0.6, 0.3, -1.0, 0.9, -0.5, 0.6, 0.5, 1.1, 0.6, -0.6, 0.2, -0.2, 0.1, 0.1);
/** l = landAt, steep = rise over run. nB comes back without its pattern. */
Wild wild(vec2 P, vec4 l, float steep, vec4 nA, inout vec4 nB, float f) {
  vec4 nC = textureLod(tNoise, mat2(0.94, -0.342, 0.342, 0.94) * P / 397.0, levelOf(f / 397.0)), n0 = nB; nB = clamp(mix((nB + nC * 1.5) * 0.4 + (nB - 0.5) * (nC.gbra - 0.5) * 1.6, nC * 0.9 + nB * 0.12 - 0.01, smoothstep(0.5, 2.5, f)), 0.0, 1.0); // slow clouds on top of the quick ones, and from the air almost alone: nothing repeats within sight
  float dry = step(0.75, uLand.y); vec2 Q = P + ((nC.rg - 0.5) * 90.0 + (n0.rg - 0.5) * 26.0) * dry; vec4 c = textureLod(tCover, Q * uLand.x + 0.5, 0.0); float ice = max(1.0 - mix(l.b, landAt(Q).b, dry) - dot(c, vec4(1.0)), 0.0), scrub = c.g * dry; vec4 w = vec4(l.b, c.r, c.g - scrub, c.b), way = vec4(nB.rg, nA.rg) - 0.5; vec2 v = vec2(c.a + (scrub + ice) * dry, ice * (1.0 - dry));
  salt = dry * smoothstep(0.02, 0.98, ice + (n0.g * 0.7 + nA.g * 0.3 - 0.5) * 3.6 * ice * (1.0 - ice)); // the crust thins out over tens of metres
  w = w + (way * WAY) * min(w * 4.0, 1.0) - 9.0 * vec4(lessThan(w, vec4(0.004))); v = v + vec2(dot(way, vec4(-0.8, -1.0, 0.6, 0.5)), dot(way, vec4(0.9, 0.3, -0.8, 0.6))) * min(v * 4.0, 1.0) - 9.0 * vec2(lessThan(v, vec2(0.004)));
  vec4 s = best(best(best(best(best(best(vec4(0.0, -1.0, 0.0, -1.0), 0.0, w.x), 1.0, w.y), 2.0, w.z), 3.0, w.w), 4.0, v.x), 5.0, v.y);
  vec4 t0 = vec4(0.0), t3 = vec4(0.0); if (min(s.x, s.z) < 0.5) t0 = town_(P, nB, f); if (s.x == 3.0 || s.z == 3.0) t3 = crops_(P, nA, f);
  vec4 t1 = vec4(mix(vec3(0.40, 0.36, 0.24), vec3(0.58, 0.50, 0.36), nA.r) * mix(1.0, 0.62, smoothstep(0.2, 2.5, f)), M_dirt), t2 = vec4(mix(mix(vec3(0.86, 1.0, 0.78), vec3(1.30, 1.16, 0.86), nB.r), vec3(2.10, 1.80, 1.60), uLand.y * 0.8), M_meadow), t5 = vec4(1.0, 1.0, 1.0, M_snow); // where it seldom rains the grass is straw
  vec4 t4 = mix(vec4(mix(vec3(0.95, 0.94, 0.90), vec3(1.45, 1.38, 1.26), nB.r), M_dirt), vec4(mix(vec3(0.82, 0.74, 0.66), vec3(1.04, 0.98, 0.92), nB.r), M_playa), dry);
  if (salt > 0.0) { // a dry lake: a crust of salt on the clay, veined by the last water, and the tracks of those who could not resist
    float y = dot(P, vec2(0.34, 0.94)) + 26.0 * sin(dot(P, vec2(0.94, -0.34)) / 140.0); vec3 m = mix(mix(vec3(0.47, 0.415, 0.33), vec3(0.60, 0.55, 0.46), smoothstep(0.0, 0.09, abs(nB.r - 0.5))), vec3(0.66, 0.62, 0.54), 0.8 * smoothstep(0.62, 0.80, nB.g));
    t4.rgb = mix(t4.rgb, m * (1.0 - 0.30 * bar(abs(mod(y, 118.0) - 59.0) - 0.9, 0.17, f)) / mean_(M_playa), salt); }
  vec4 A = cover_(s.x, t0, t1, t2, t3, t4, t5), B = cover_(s.z, t0, t1, t2, t3, t4, t5); Wild r; r.la = int(A.a + 0.5); r.lb = int(B.a + 0.5); r.ta = A.rgb; r.tb = B.rgb; r.soft = 0.0; int a = int(s.x + 0.5); float wa = s.y, wb = s.w;
  r.kb = wb < 0.0 ? 0.0 : 0.5 * smoothstep(mix(0.16, 0.42, uLand.y), 0.0, wa - wb); // the desert knows no borders, a meadow has an edge
  float away_ = smoothstep(0.09, 0.24, f); // metres to a pixel: the bushes on the ground are for the view from above, whoever is close sees real ones
  if (scrub > 0.01 && a == 4 && r.kb < 0.01 && away_ > 0.0) { // sagebrush stands in clumps with sand in between, and thins out
    float n = (n0.g * 0.50 + nC.g * 0.32 + n0.a * 0.18 - 0.115) * 1.64, d = scrub * (0.10 + 0.46 * smoothstep(0.25, 0.75, nB.g) + 0.50 * smoothstep(0.35, 0.85, n)); vec2 g = P / 2.9, i = floor(g); vec4 h = h24(i + 5.0); r.ta *= 1.0 - 0.12 * scrub * away_; // bush by bush, never as a patch with an edge: from the air that is camouflage
    float bush = smoothstep(0.46, 0.30, length(g - i - 0.5 - (h.xy - 0.5) * 0.50) / (0.50 + 0.50 * h.z) + (nA.r - 0.5) * 0.30) * step(h.w, d * 1.25);
    r.lb = M_meadow; r.tb = mix(r.ta * mean_(r.la), mix(vec3(0.130, 0.120, 0.072), vec3(0.205, 0.185, 0.115), nA.g), away_) / mean_(M_meadow); r.kb = mix(bush, d * 0.42, smoothstep(0.35, 1.3, f)); r.soft = 1.0; // it is the colour that goes: half a cover has hard edges
  } else  if (wb < 0.0 || r.kb < 0.01) { // of one kind only: bare earth shows through grass, stones through sand
    if (a == 2) { float n = nB.r * 0.62 + nA.r * 0.38; r.ta = mix(r.ta, vec3(1.42, 1.12, 0.80), 0.75 * smoothstep(0.44, 0.74, n)); r.lb = M_dirt; r.tb = vec3(0.74, 0.65, 0.53); r.kb = 0.72 * smoothstep(0.62, 0.92, n); r.soft = 1.0; }
    else if (a == 4) { r.lb = M_gravel; r.tb = vec3(1.42, 1.20, 0.96); r.kb = 0.85 * smoothstep(0.50, 0.74, nB.g * 0.62 + nA.g * 0.36) * smoothstep(0.7, 0.1, salt) * (scrub > 0.01 ? smoothstep(0.09, 0.03, f) : 1.0); r.soft = 0.6; } else if (a == 1) { r.lb = M_meadow; r.tb = vec3(0.62, 0.72, 0.50); r.kb = smoothstep(0.42, 0.6, nB.g); } }
  // the shore: a beach by the sea (uLand.w = its share), a bank of stones and mud by rivers and lakes
  float sh = shoreOf(l), sea = uLand.w, edge = sh + (nB.r - 0.5) * mix(9.0, 20.0, sea) + (nA.r - 0.5) * 5.0, beach = (1.0 - smoothstep(0.35, 0.65, l.b)) * smoothstep(mix(6.5, 24.0, sea), mix(2.5, 13.0, sea), edge) * (1.0 - ice);
  if (beach > 0.02) { bool stones = sea < 0.5 && nB.g + nA.a * 0.3 > 0.42; int m = sea > 0.5 ? M_sand : stones ? M_rubble : M_dirt; vec3 t = sea > 0.5 ? vec3(0.92, 0.89, 0.84) * (0.88 + 0.2 * nA.g) : stones ? vec3(0.48, 0.46, 0.42) : vec3(0.70, 0.64, 0.52); r.soft = 0.0; if (beach > 0.5) { r.lb = r.la; r.tb = r.ta; r.kb = 1.0 - beach; r.la = m; r.ta = t; } else { r.lb = m; r.tb = t; r.kb = beach; } }
  float rock = smoothstep(0.42, 0.72, steep + (nB.g - 0.5) * 0.5); if (rock > 0.01) { r.soft = 0.0; r.lb = M_rock; r.tb = ice > 0.5 && dry < 0.5 ? vec3(0.62, 0.66, 0.74) : vec3(1.0, 0.95, 0.88); r.kb = rock; }
  return r;
}
`;
/** The same country in the small editions of street and terrain (#ifdef PLAIN, src/boot/warm.ts): the strongest cover alone, in its mean colour. Needs WILD_GLSL. rgb = tint, a = layer. */
export const PLAIN_WILD_GLSL = /* glsl */ `
vec4 plainWild(vec2 P, vec4 l, vec4 nA, vec4 nB, float f) {
  float dry = step(0.75, uLand.y); vec4 c = textureLod(tCover, P * uLand.x + 0.5, 0.0); float ice = max(1.0 - l.b - dot(c, vec4(1.0)), 0.0), scrub = c.g * dry; vec4 w = vec4(l.b, c.r, c.g - scrub, c.b); vec2 v = vec2(c.a + (scrub + ice) * dry, ice * (1.0 - dry)); vec4 way = vec4(nB.rg, nA.rg) - 0.5;
  w += (way * WAY) * min(w * 4.0, 1.0); v += vec2(dot(way, vec4(-0.8, -1.0, 0.6, 0.5)), dot(way, vec4(0.9, 0.3, -0.8, 0.6))) * min(v * 4.0, 1.0); vec4 s = best(best(best(best(best(best(vec4(0.0, -1.0, 0.0, -1.0), 0.0, w.x), 1.0, w.y), 2.0, w.z), 3.0, w.w), 4.0, v.x), 5.0, v.y);
  vec4 t = cover_(s.x, town_(P, nB, f), mix(vec4(vec3(0.52, 0.46, 0.33) * mix(1.0, 0.62, smoothstep(0.2, 2.5, f)), M_dirt), vec4(0.62, 0.72, 0.50, M_meadow), step(0.51, nB.g)), vec4(mix(vec3(1.06, 1.06, 0.82), vec3(2.10, 1.80, 1.60), uLand.y * 0.8), M_meadow), vec4(1.2, 1.1, 0.72, M_meadow), mix(vec4(1.15, 1.1, 1.02, M_dirt), vec4(0.93, 0.86, 0.79, M_playa), dry), vec4(1.0, 1.0, 1.0, M_snow));
  t.rgb = mix(t.rgb, vec3(0.168, 0.153, 0.094) / mean_(M_playa), scrub * step(3.5, s.x) * (0.16 + 0.62 * smoothstep(0.25, 0.75, nB.g))); t.rgb = mix(t.rgb, vec3(0.56, 0.505, 0.42) / mean_(M_playa), dry * smoothstep(0.02, 0.98, ice + (nB.g * 0.7 + nA.g * 0.3 - 0.5) * 3.6 * ice * (1.0 - ice))); float sh = shoreOf(l), sea = uLand.w, beach = (1.0 - smoothstep(0.35, 0.65, l.b)) * smoothstep(mix(6.5, 24.0, sea), mix(2.5, 13.0, sea), sh + (nB.r - 0.5) * mix(9.0, 20.0, sea)) * (1.0 - ice); return mix(t, mix(vec4(0.62, 0.57, 0.48, M_dirt), vec4(0.90, 0.87, 0.82, M_sand), step(0.5, sea)), step(0.5, beach));
}
`;
/** The same country from a few hundred metres away and more (#ifdef FAR in street and terrain): the borders, parcels and clouds of wild(), but every material as its mean colour, and all of them in one. Needs WILD_GLSL. rgb = tint, a = layer. */
export const FAR_WILD_GLSL = /* glsl */ `
vec4 farWild(vec2 P, vec4 l, float steep, vec4 nA, inout vec4 nB, float f) {
  vec4 nC = textureLod(tNoise, mat2(0.94, -0.342, 0.342, 0.94) * P / 397.0, levelOf(f / 397.0)), n0 = nB; nB = clamp(mix((nB + nC * 1.5) * 0.4 + (nB - 0.5) * (nC.gbra - 0.5) * 1.6, nC * 0.9 + nB * 0.12 - 0.01, smoothstep(0.5, 2.5, f)), 0.0, 1.0);
  float dry = step(0.75, uLand.y); vec2 Q = P + ((nC.rg - 0.5) * 90.0 + (n0.rg - 0.5) * 26.0) * dry; vec4 c = textureLod(tCover, Q * uLand.x + 0.5, 0.0); float ice = max(1.0 - mix(l.b, landAt(Q).b, dry) - dot(c, vec4(1.0)), 0.0), scrub = c.g * dry; vec4 w = vec4(l.b, c.r, c.g - scrub, c.b), way = vec4(nB.rg, nA.rg) - 0.5; vec2 v = vec2(c.a + (scrub + ice) * dry, ice * (1.0 - dry));
  salt = dry * smoothstep(0.02, 0.98, ice + (n0.g * 0.7 + nA.g * 0.3 - 0.5) * 3.6 * ice * (1.0 - ice));
  w = w + (way * WAY) * min(w * 4.0, 1.0) - 9.0 * vec4(lessThan(w, vec4(0.004))); v = v + vec2(dot(way, vec4(-0.8, -1.0, 0.6, 0.5)), dot(way, vec4(0.9, 0.3, -0.8, 0.6))) * min(v * 4.0, 1.0) - 9.0 * vec2(lessThan(v, vec2(0.004)));
  vec4 s = best(best(best(best(best(best(vec4(0.0, -1.0, 0.0, -1.0), 0.0, w.x), 1.0, w.y), 2.0, w.z), 3.0, w.w), 4.0, v.x), 5.0, v.y);
  // the mean colour of each, and which material lends its grain
  vec3 dirt = mean_(M_dirt), meadow = mean_(M_meadow), t0 = vec3(0.0), t3 = vec3(0.0); if (min(s.x, s.z) < 0.5) { vec4 t = town_(P, nB, f); t0 = t.rgb * mean_(int(t.a + 0.5)); }
  if (s.x == 3.0 || s.z == 3.0) { vec2 q = mat2(0.921, 0.390, -0.390, 0.921) * P / vec2(148.0, 86.0); q.x += floor(q.y) * 0.37; vec2 id = floor(q), r = h24(id + 17.0).xy, m = (q - id) * vec2(148.0, 86.0), e = vec2(74.0, 43.0) - abs(m - vec2(74.0, 43.0)); float g = r.y, k = step(0.42, g), edge = min(e.x, e.y);
    vec3 t = mix(mix(mix(mix(vec3(0.98, 0.88, 0.78), vec3(0.72, 0.63, 0.55), step(0.24, g)), vec3(0.72, 0.98, 0.55), k), vec3(2.3, 1.75, 1.05), step(0.68, g)), vec3(1.35, 1.35, 0.85), step(0.86, g)) * (0.85 + 0.045 * k) * (0.90 + 0.2 * dash(mix(m.x, m.y, step(0.5, r.x)), 24.0, 12.0, f * 1.2)); t3 = mix(vec3(0.70, 0.78, 0.55) * meadow, t * mix(dirt, meadow, k), smoothstep(0.6, 1.4, edge + nA.g)); }
  vec3 t1 = mix(vec3(0.40, 0.36, 0.24), vec3(0.58, 0.50, 0.36), nA.r) * mix(1.0, 0.62, smoothstep(0.2, 2.5, f)) * dirt, t2 = mix(mix(vec3(0.86, 1.0, 0.78), vec3(1.30, 1.16, 0.86), nB.r), vec3(2.10, 1.80, 1.60), uLand.y * 0.8) * meadow, t4 = mix(mix(vec3(0.95, 0.94, 0.90), vec3(1.45, 1.38, 1.26), nB.r) * dirt, mix(vec3(0.82, 0.74, 0.66), vec3(1.04, 0.98, 0.92), nB.r) * mean_(M_playa), dry), t5 = mean_(M_snow);
  t4 = mix(t4, mix(mix(vec3(0.47, 0.415, 0.33), vec3(0.60, 0.55, 0.46), smoothstep(0.0, 0.09, abs(nB.r - 0.5))), vec3(0.66, 0.62, 0.54), 0.8 * smoothstep(0.62, 0.80, nB.g)) * (1.0 - 0.30 * bar(abs(mod(dot(P, vec2(0.34, 0.94)) + 26.0 * sin(dot(P, vec2(0.94, -0.34)) / 140.0), 118.0) - 59.0) - 0.9, 0.17, f)), salt);
  vec3 A = mix(mix(mix(mix(mix(t0, t1, step(0.5, s.x)), t2, step(1.5, s.x)), t3, step(2.5, s.x)), t4, step(3.5, s.x)), t5, step(4.5, s.x)), B = mix(mix(mix(mix(mix(t0, t1, step(0.5, s.z)), t2, step(1.5, s.z)), t3, step(2.5, s.z)), t4, step(3.5, s.z)), t5, step(4.5, s.z));
  int a = int(s.x + 0.5), la = a == 0 ? M_grass : a == 1 ? M_dirt : a < 4 ? M_meadow : a == 5 ? M_snow : dry > 0.5 ? M_playa : M_dirt; float kb = s.w < 0.0 ? 0.0 : 0.5 * smoothstep(mix(0.16, 0.42, uLand.y), 0.0, s.y - s.w), soft = 0.0;
  if (kb < 0.01) { if (a == 2) { float n = nB.r * 0.62 + nA.r * 0.38; A = mix(A, vec3(1.42, 1.12, 0.80) * meadow, 0.75 * smoothstep(0.44, 0.74, n)); B = vec3(0.74, 0.65, 0.53) * dirt; kb = 0.72 * smoothstep(0.62, 0.92, n); soft = 1.0; } if (a == 1) { B = vec3(0.62, 0.72, 0.50) * meadow; kb = smoothstep(0.42, 0.6, nB.g); }
    if (a == 4) { if (scrub > 0.01) { float d = scrub * (0.16 + 0.62 * smoothstep(0.25, 0.75, nB.g)), z = clamp(0.05 + f * 0.10, 0.05, 0.6), n = (n0.g * 0.50 + nC.g * 0.32 + n0.a * 0.18 - 0.115) * 1.64; A *= 1.0 - 0.12 * scrub; B = mix(vec3(0.130, 0.120, 0.072), vec3(0.205, 0.185, 0.115), nA.g); kb = mix(smoothstep(1.0 - d - z, 1.0 - d + z, n), d, smoothstep(1.5, 6.0, f)); soft = 0.4; } else { B = vec3(1.42, 1.20, 0.96) * mean_(M_gravel); kb = 0.85 * smoothstep(0.50, 0.74, nB.g * 0.62 + nA.g * 0.36) * smoothstep(0.7, 0.1, salt); soft = 0.6; } } }
  A = mix(A, B, over(kb, 0.0, soft)); float sea = uLand.w, beach = (1.0 - smoothstep(0.35, 0.65, l.b)) * smoothstep(mix(6.5, 24.0, sea), mix(2.5, 13.0, sea), shoreOf(l) + (nB.r - 0.5) * mix(9.0, 20.0, sea) + (nA.r - 0.5) * 5.0) * (1.0 - ice);
  A = mix(A, mix(mix(vec3(0.70, 0.64, 0.52) * dirt, vec3(0.48, 0.46, 0.42) * mean_(M_rubble), step(0.42, nB.g + nA.a * 0.3)), vec3(0.92, 0.89, 0.84) * (0.88 + 0.2 * nA.g) * mean_(M_sand), step(0.5, sea)), over(beach, 0.0, 0.0)); if (beach > 0.5) la = sea > 0.5 ? M_sand : M_dirt;
  float rock = smoothstep(0.42, 0.72, steep + (nB.g - 0.5) * 0.5); A = mix(A, mix(vec3(1.0, 0.95, 0.88), vec3(0.62, 0.66, 0.74), step(0.5, ice) * (1.0 - dry)) * mean_(M_rock), over(rock, 0.0, 0.0)); if (rock > 0.5) la = M_rock; return vec4(A / mean_(la), la);
}
`;
/** Vertex and fragment shaders: what the crash has done. r soot and rubber, g dust and rubble, b broken glass, a dents (0.5 = the rim, 1 = the bottom). */
export const HURT_GLSL = /* glsl */ `
uniform highp sampler2DArray tHurt; uniform vec4 uHurt[4]; uniform float uHurts; // middle x, z, 1 / width, metres per texel
vec4 hurtLevel(vec2 p, int i) { return textureLod(tHurt, vec3((p - uHurt[i].xy) * uHurt[i].z + 0.5, float(i)), 0.0); }
float hurtEdge(vec2 p, int i) { vec2 q = abs(p - uHurt[i].xy) * uHurt[i].z * 2.0; return max(q.x, q.y); }
/** f: metres per pixel. The finest map that reaches this point and is not finer than the picture; i = which. */
vec4 hurtAt(vec2 p, float f, out int i) {
  i = 3; for (int k = 0; k < 3; k++) if (hurtEdge(p, k) < 0.97 && uHurt[k].w > f * 0.45) { i = k; break; }
  if (hurtEdge(p, i) > 0.99) return vec4(0.0);
  vec4 h = hurtLevel(p, i); if (i < 3) { float k = max(smoothstep(0.78, 0.96, hurtEdge(p, i)), smoothstep(0.9, 2.0, f / uHurt[i].w)); if (k > 0.01) h = mix(h, hurtLevel(p, i + 1), k); }
  return h;
}
/** Height of dented ground, metres: a bowl inside a low rim. */
float dent(float a) { return a < 0.004 ? 0.0 : 0.30 * smoothstep(0.0, 0.42, a) * smoothstep(0.72, 0.46, a) - 0.62 * smoothstep(0.52, 1.0, a); }
`;
/** Fragment shaders with tNoise. uRim: from x to y metres from the middle the picture of the Earth takes over; z = the end of everything; w = 1 out in the open (sea, plain, desert, ice), where nothing asks for a square and the change is wide and round. */
export const RIM_GLSL = /* glsl */ `
#define COARSE (uGroundK.x < 0.98)
uniform vec4 uRim;
float outward(vec2 p) { return uRim.w > 0.5 ? length(p) : max(abs(p.x), abs(p.y)); }
/** Metres beyond a ragged line, at most 'deep' + 20 from the rim. From there on the coast is the one in the picture of the Earth; until the sharp picture of the place is there (its coast is kilometres off) everything of ours ends at that line. */
float beyond(vec2 p, float deep) { return max(abs(p.x), abs(p.y)) - uRim.z + 20.0 + deep * textureLod(tNoise, p / 610.0 + 0.37, 1.0).r; }
/** Without a close-up the Earth shows its map of the world darker and paler (space3/earth.ts, 'bare'). uGroundK: w / y is 488 with that map, 5 or 25 with a close-up. */
vec3 bare(vec3 c) { float k = (1.0 - uGroundK.x) * step(100.0, uGroundK.w / uGroundK.y); c /= 2.5 - 1.55 * c; /* rudAlbedo, backwards */ return rudAlbedo(mix(c, dot(c, vec3(0.25, 0.60, 0.15)) * vec3(1.10, 1.0, 0.78), 0.5 * k) * (1.0 - 0.42 * k)); }
`;
export const FILTER_GLSL = /* glsl */ `
uniform float uFar;
/** What lamps throw on the ground, times albedo: 'lamp' of it here, 'mean' where a pixel (f metres) holds more than one of them. From far up a town after dark is a net of gold. */
vec3 rudLamp(float lamp, float mean, float f, float more) { return vec3(1.0, 0.70, 0.40) * (1.6 * uAir.z * mix(lamp, mean, smoothstep(8.0, 30.0, f) * min(1.0, uFar * 20.0)) * (1.0 + more * uFar * uFar)); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** Four dice in one throw (after Dave Hoskins, MIT). */
vec4 h24(vec2 p) { vec4 q = fract(p.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
/** Share of a pixel (w metres) that is covered by |d| < hw. */
float bar(float d, float hw, float w) { return max(0.0, min(d + 0.5 * w, hw) - max(d - 0.5 * w, -hw)) / w; }
/** The same for a line that is 'on' metres long every 'per' metres. */
float dash(float s, float per, float on, float w) { vec2 e = vec2(s + 0.5 * w, s - 0.5 * w); e = floor(e / per) * on + min(mod(e, per), on); return clamp((e.x - e.y) / w, 0.0, 1.0); }
/** Three lines at once: a third of the work for the compiler. */
vec3 bars(vec3 d, vec3 hw, vec3 w) { return max(vec3(0.0), min(d + 0.5 * w, hw) - max(d - 0.5 * w, -hw)) / w; }
vec3 dashes(vec3 s, vec3 per, vec3 on, vec3 w) { vec3 a = s + 0.5 * w, b = s - 0.5 * w; a = floor(a / per) * on + min(mod(a, per), on); b = floor(b / per) * on + min(mod(b, per), on); return clamp((a - b) / w, 0.0, 1.0); }
/** 1 inside (d < 0). */
float inside(float d, float w) { return clamp(0.5 - d / w, 0.0, 1.0); }
float box(vec2 p, vec2 h) { vec2 q = abs(p) - h; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
/** Level of the clouds (512 texels) for a pixel that covers this share of the tile. Inside a branch nothing may be read with automatic derivatives: Direct3D's compiler would work out all branches around it at once, for half a minute. */
float levelOf(float share) { return max(log2(share * 512.0), 0.0); }
/** Share of the street lamps beyond the plan that burn here. */
float lit(vec2 p, vec4 nB) { return smoothstep(1080.0, 560.0, max(abs(p.x), abs(p.y)) + 420.0 * (nB.r - 0.5)); }
`;
export const MATERIAL_GLSL = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tMat; uniform sampler2D tNoise; uniform vec4 uLay[16]; uniform vec3 uLo[16], uHi[16]; uniform vec2 uAvg[16];
uniform int uTwo, uFour, uEight; // how often loops run. From outside, so that no driver writes them out: the program stays a fifth shorter and is ready that much sooner. Always "i < a whole uniform" or "i < number", with a counter of the loop's own: into every other loop the browsers' translator for Apple's cards puts a write to memory, and a program with a single one of them is slower by a third
struct Mat { float tone; vec2 slope; float h; };
/** Where a pixel covers a fifth of a tile and more only the mean is left: from the air nothing is read, and no tile shows. */
Mat mat(int l, vec2 p, vec2 dx, vec2 dy) {
  vec4 k = uLay[l]; vec2 m = uAvg[l]; float w = abs(dx.x * dy.y - dx.y * dy.x) * k.x * k.x; if (w > 0.04) return Mat(m.x, vec2(0.0), m.y);
  vec4 t = textureGrad(tMat, vec3(p * k.x, float(l)), dx * k.x, dy * k.x); w = smoothstep(0.012, 0.04, w); return Mat(mix(t.r, m.x, w), (t.gb * 2.0 - 1.0039) * k.y * (1.0 - w), mix(t.a, m.y, w));
}
/** How much of the upper material shows where its share is k and it stands dh higher than the lower one. soft: worn away bit by bit, otherwise it fills the gaps first. */
float over(float k, float dh, float soft) { float e = 1.0 - abs(k * 2.0 - 1.0); return mix(smoothstep(0.0, 1.0, clamp(k * 1.5 - 0.25 + dh * 0.6 * e, 0.0, 1.0)), clamp(k + dh * 0.45 * e, 0.0, 1.0), soft); }
`;
/** Fragment shaders, after the surface is worked out: s = the surface so far, sl = its slope. */
export const WOUND_GLSL = /* glsl */ `
/** The scene of an accident: dust, soot, broken glass, torn up ground. Returns how much of the old surface (paint, puddles) is left. */
float wound(inout Surf s, inout vec2 sl, vec2 P, vec2 dx, vec2 dy, float f, vec4 nA, vec4 nB) {
  int at; vec4 d = hurtAt(P, f, at); if (d.r + d.g + d.b + d.a < 0.006) return 1.0;
  Mat r = mat(M_rubble, P, dx, dy), k = mat(M_plates, P * 1.31, dx * 1.31, dy * 1.31); float fine = clamp(1.4 - f * 9.0, 0.0, 1.0);
  // broken ground: plates along the rim, stones and earth in the hollow
  float e = d.a, torn = smoothstep(0.10, 0.34, e + (k.h - 0.5) * 0.22 * fine), pit = smoothstep(0.50, 0.66, e + (r.h - 0.5) * 0.25);
  if (e > 0.01) { float h = 0.6 * max(uHurt[at].w, f); vec2 g = vec2(0.0), d1 = vec2(1.0, 0.0); for (int i = 0; i < uFour; i++) { g += d1 * dent(hurtLevel(P + h * d1, at).a); d1 = vec2(-d1.y, d1.x); }
    vec3 broken = mix(uLo[M_plates], uHi[M_plates], k.tone) * 1.15, earth = mix(uLo[M_dirt], uHi[M_dirt], r.tone * 0.8 + 0.1 * nA.r);
    s.albedo = mix(mix(s.albedo, broken, torn), earth, pit); s.rough = mix(s.rough, 0.93, torn); sl = mix(sl, k.slope * 1.4, torn); sl = mix(sl, r.slope, pit); sl += g / (2.0 * h) * 0.9; s.ao *= mix(1.0, 0.45 + 0.55 * k.h, torn) * mix(1.0, 0.75, smoothstep(0.55, 1.0, e)); }
  // dust lies where it is low, rubble where there is much of it
  float du = smoothstep(0.04, 0.62, d.g + (nA.g - 0.5) * 0.34 * step(0.01, d.g)), grit = smoothstep(0.40, 0.80, d.g + (nA.r - 0.5) * 0.35 + (r.h - 0.5) * 0.7);
  s.albedo = mix(s.albedo, vec3(0.335, 0.312, 0.275) * (0.72 + 0.42 * nA.g) * (0.9 + 0.2 * r.tone), du * 0.80); s.albedo = mix(s.albedo, mix(uLo[M_rubble], uHi[M_rubble], r.tone) * mix(vec3(1.0), vec3(1.02, 0.80, 0.68), 0.75 * smoothstep(0.62, 0.86, nB.r)), grit); /* bricks here and there */ s.rough = mix(s.rough, 0.95, du); sl = mix(sl, r.slope * 1.15, grit); s.ao *= mix(1.0, 0.35 + 0.65 * smoothstep(0.1, 0.6, r.h), grit);
  // soot and rubber
  float so = clamp(d.r * (0.78 + 0.5 * nA.g + 0.35 * (r.tone - 0.5) * fine), 0.0, 1.0), ash = smoothstep(0.50, 0.86, nA.r * 0.62 + r.tone * 0.40); so = smoothstep(0.05, 0.98, so) * (1.0 - 0.45 * grit); // ash on it, and the dust of a house that fell later
  s.albedo = mix(s.albedo, vec3(0.021, 0.0195, 0.0185) + s.albedo * 0.09 + vec3(0.115, 0.110, 0.103) * ash, so * 0.95); s.rough = mix(s.rough, 0.88, so * 0.7);
  // glass: crumbs the size of a fingernail, thickest in heaps, a few larger pieces between them
  if (d.b > 0.01) { float gl = 0.0; vec2 tip = vec2(0.0); for (int i = 0; i < uTwo; i++) { float z = i == 0 ? 74.0 : 27.0; vec2 g = P * z + (i == 0 ? nA.rg * 9.0 : vec2(0.0)), id = floor(g); vec4 dice = h24(id + float(i) * 37.0); float n = dice.x, a = n * 40.0; vec2 c = fract(g) - 0.5 - (dice.yz - 0.5) * 0.5; c = vec2(c.x * cos(a) - c.y * sin(a), c.x * sin(a) + c.y * cos(a)); float on = step(1.0 - (i == 0 ? 0.75 : 0.20) * d.b * (0.35 + 0.9 * nA.g), n) * step(max(abs(c.x) * (1.0 + n), abs(c.y) * 1.5 + c.x * 0.5), 0.30) * clamp(1.5 - f * z * 1.5, 0.0, 1.0) * (1.0 - 0.6 * du); if (on > gl) { gl = on; tip = vec2(dice.w, fract(n * 91.7)) - 0.5; } }
    float far = d.b * (0.35 + 0.9 * nA.g) * 0.42 * smoothstep(0.008, 0.03, f); s.albedo = mix(s.albedo, vec3(0.32, 0.36, 0.355), gl * 0.45 + far * 0.28); s.rough = mix(mix(s.rough, 0.40, far), 0.07, gl); sl = mix(sl, tip * 0.5, gl); }
  return (1.0 - du * 0.85) * (1.0 - torn) * (1.0 - grit);
}
/** What was spilled. x: metres inside a pool of fuel, y: its heat, z: metres inside a pool of water. */
uniform sampler2D tWet; uniform vec4 uWet; uniform float uNow; // middle x, z, 1 / width, 1 = there is any
vec3 poolAt(vec2 P) { if (uWet.w < 0.5) return vec3(-4.0, 0.0, -4.0); vec2 u = (P - uWet.xy) * uWet.z; if (max(abs(u.x), abs(u.y)) > 0.495) return vec3(-4.0, 0.0, -4.0); vec4 t = textureLod(tWet, u + 0.5, 0.0); return vec3((t.r - 0.5) * 8.0, t.g, (t.b - 0.5) * 8.0); }
/** How low the ground lies, 0..1, without the grain of the stone: water gathers in broad hollows, only its edge follows the grain. */
float hollow(vec2 P, vec4 nA) { return textureLod(tNoise, (P + (nA.rg - 0.5) * 0.40) / 37.0, 3.0).g; }
#ifdef FLAMES
/** Flames over burning fuel: upright sheets that stand still in the world, a metre apart, across the view; the line of sight is followed through them from the ground up to the eye. So the flames stand up, lick and hide what lies behind them, and yet are only a colour of the ground: nothing to sort, nothing to pay where nothing burns. rgb = light, a = how much of the ground is hidden. Only for the street, out in the fields a glow has to do. */
uniform vec3 uFire; // all that burns: middle x, z, how far it reaches (0 = nothing)
vec4 flames(vec2 P, float heat, float inside_, vec2 way, float up, float fine) {
  bool ew = abs(viewMatrix[0][2]) > abs(viewMatrix[2][2]); float c0 = ew ? P.x : P.y, la = ew ? P.y : P.x, sl = ew ? way.x : way.y, ls = ew ? way.y : way.x, dir = sl < 0.0 ? -1.0 : 1.0, t = uNow, big = smoothstep(0.30, 0.68, textureLod(tNoise, (P + vec2(0.3, -0.2) * t) / 19.0, 3.0).r), lod = max(3.7, levelOf(fine / 3.6)); sl = dir * max(abs(sl), 0.05);
  vec4 n = textureLod(tNoise, (P + vec2(0.4, -0.9) * t) / 5.2, 4.0); float low = 0.9 * smoothstep(0.52, 0.82, n.r * 0.6 + n.g * 0.4) * smoothstep(0.0, 0.9, inside_) * heat * (0.30 + 0.70 * smoothstep(0.45, 0.9, up)), first = dir * ceil((dir * c0 - 0.36)); vec4 c = vec4(mix(vec3(1.2, 0.20, 0.012), vec3(2.4, 0.80, 0.10), low) * low, low); // seen from above: burning vapour close to the ground
  for (int i = 0; i < uEight; i++) {
    float k = first + dir * float(i), y = (k + 0.30 * sin(la * 0.8 + k * 2.1 + t * 0.7) + 0.05 * sin(la * 2.9 - k * 1.3 - t * 1.9) - c0) / sl; if (y < 0.0 || y > 3.4) continue;
    vec3 q = poolAt(P + way * y); float r = fract(k * 0.618), top = (0.25 + 3.4 * big) * smoothstep(-0.2, 2.2, q.x) * q.y * (0.75 + 0.5 * r); if (top < 0.25) continue;
    n = textureLod(tNoise, vec2(la + ls * y + 0.10 * y * sin(t * 5.0 + r * 40.0 + y * 2.2 + la * 0.9), y * 0.42 - t * 1.5) / 3.6 + r * vec2(8.6, 4.7), lod); float v = y / top, d = n.r * 0.55 + n.g * 0.45 - 0.335 - 0.40 * v, a = 0.80 * smoothstep(0.0, 0.20, d) * smoothstep(0.25, 0.75, top) * smoothstep(0.0, 0.5, y + 0.25 * (n.r - 0.5));
    c = mix(c, vec4(mix(vec3(1.30, 0.20, 0.012), vec3(3.0, 1.15, 0.17), clamp(smoothstep(0.05, 0.42, d) * (1.05 - 0.85 * v), 0.0, 1.0)), 1.0), a);
  }
  return c;
}
#endif
/** Returns how strong a mirror the pool makes of this point. fine: metres per pixel across the view. */
float pool(inout Surf s, inout vec2 sl, vec2 P, vec4 nA, float fine) {
  vec3 q = poolAt(P); float k = 0.0;
  if (q.z > -0.9) { float w = smoothstep(-0.9, 0.0, q.z + (nA.g - 0.5) * 0.9); k = smoothstep(0.52, 0.60, q.z * 0.30 + hollow(P, nA)) * w; s.albedo *= mix(1.0, 0.50, w); s.rough = mix(mix(s.rough, 0.24, w), 0.03, k); sl *= (1.0 - 0.6 * w) * (1.0 - 0.95 * k); sl += (textureLod(tNoise, P / 2.3 + vec2(uNow * 0.09, 0.0), levelOf(fine / 2.3)).rg - 0.5) * 0.05 * k; }
  if (q.x > -0.6) { float in_ = smoothstep(-0.10, 0.10, q.x), rim = smoothstep(-0.55, 0.0, q.x), film = smoothstep(0.0, 0.3, q.x) * mix(1.0, 0.25, smoothstep(0.7, 2.2, q.x)); vec3 oil = 0.5 + 0.5 * cos(6.2831 * (q.x * 0.55 + textureLod(tNoise, P / 9.0 + uNow * 0.004, 4.0).r * 2.2 + vec3(0.0, 0.33, 0.67))); // the colours of a thin film: along the edge, in broad bands
  s.albedo *= mix(1.0, 0.34, rim); s.albedo += oil * 0.014 * in_ * film; s.rough = mix(s.rough, 0.045, in_); sl *= 1.0 - 0.96 * in_; sl += (nA.rg - 0.5) * 0.05 * in_; k = max(k, in_ * 0.55); } // half a mirror: a whole one with a fireball in it is a lake of lava
#ifdef FLAMES
  if (uFire.z > 0.0) { vec3 E = cameraPosition - vec3(P.x, 0.0, P.y); float up = max(E.y / length(E), 0.05); vec2 way = E.xz / (length(E) * up); s.emit += s.albedo * vec3(0.95, 0.30, 0.05) * q.y * q.y; // it lights the street around it
    if (length(P - uFire.xy) < uFire.z + 3.4 * length(way)) { vec4 c = flames(P, q.y, q.x, way, up, fine) * smoothstep(5.0, 17.0, length(E)); /* never a curtain right before the lens */ float left = 1.0 - c.a; s.emit = s.emit * left + c.rgb; s.albedo *= left; k *= left; } }
#else
  if (q.y > 0.01 && q.x > -0.1) { float on = smoothstep(-0.1, 0.6, q.x) * min(1.0, q.y * 2.0), lod = max(3.4, levelOf(fine / 7.0)), n = textureLod(tNoise, (P + vec2(0.6, -1.3) * uNow) / 7.0, lod).r * 0.5 + textureLod(tNoise, (P - vec2(0.8, 0.3) * uNow) / 23.0, lod).g * 0.5, lick = smoothstep(0.40, 0.80, n) * (0.45 + 0.55 * smoothstep(0.0, 1.5, q.x)); // black, with flames licking over it: a plain glow is a lake of peach on ice
    s.albedo *= 1.0 - 0.94 * on; s.rough = mix(s.rough, 0.9, on); k *= 1.0 - 0.93 * on; s.emit += (vec3(0.055, 0.008, 0.001) + mix(vec3(1.3, 0.17, 0.010), vec3(3.0, 0.95, 0.12), lick) * lick) * on; }
#endif
  return k;
}
`;
