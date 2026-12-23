/**
 * The ground between and around the squares of the town, and the walls where a town ends at the water. One mesh, written by load(): 24 m to a square on open
 * ground, 6 m where the land slopes into the water, nothing where a street square lies. The picture comes from the same materials as the streets; towards the
 * rim it turns into the picture of the Earth that the space package draws beyond.
 */
import * as THREE from 'three';
import { heightAt, landHalf, shoreAt } from '../../sim/places/land.ts';
import type { PlaceLayout } from '../../types.ts';
import { once } from '../../boot/once.ts';
import { Stretch } from '../stretch.ts';
import { rudMaterial } from '../light/index.ts';
import { GROUND, GROUND_GLSL } from './earth.ts';
import { aprons, groundY, KERB, lowDecks, Plots, wildY } from './height.ts';
import { FAR_WILD_GLSL, FILTER_GLSL, HURT_GLSL, LAND_FIELD_GLSL, layerDefines, MATERIAL_GLSL, NOT_YET_GLSL, PLAIN_WILD_GLSL, RIM_GLSL, WILD_GLSL, WOUND_GLSL } from './surface.ts';

const VERTEX = /* glsl */ `
attribute vec4 aWhat; varying vec3 vW, vN; varying vec3 vK; flat varying float vPart;
${HURT_GLSL}
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPart = aWhat.w; vK = aWhat.xyz; if (vPart < 0.5 && uHurts > 0.5 && hurtEdge(w.xz, 2) < 0.99) w.y += dent(hurtLevel(w.xz, 2).a); vW = w.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAGMENT = /* glsl */ `
varying vec3 vW, vN, vK; flat varying float vPart; uniform int uStyle; uniform vec4 uRoad[6]; uniform int uRoads;
${FILTER_GLSL}${MATERIAL_GLSL}${NOT_YET_GLSL}${LAND_FIELD_GLSL}${WILD_GLSL}${HURT_GLSL}${WOUND_GLSL}${GROUND_GLSL}${RIM_GLSL}
#ifdef PLAIN
${PLAIN_WILD_GLSL}
/** The small edition, for as long as Direct3D's compiler needs for the other one (src/boot/warm.ts): one material of the same mean colour, sun and shadow, and the same way into the picture of the Earth. */
void main() {
  vec2 P = vW.xz, dx = dFdx(P), dy = dFdy(P), fw = max(abs(dx) + abs(dy), vec2(4e-4)); float f = max(fw.x, fw.y); vec3 N = normalize(vN), kx = dFdx(vK), ky = dFdy(vK); int part = int(vPart + 0.5); if (notYet(P)) discard;
  vec4 nA = texture2D(tNoise, P / 16.0), nB = texture2D(tNoise, mat2(0.8, 0.6, -0.6, 0.8) * P / 71.0), l = landAt(P); float steep = length(N.xz) / max(N.y, 0.05), rim = 0.0, dark = 1.0, pk = 0.0; vec3 pc = vec3(0.70, 0.69, 0.67); int la = M_concrete; vec3 ta = vec3(0.62, 0.60, 0.56);
  if (part == 0) {
    vec4 t = plainWild(P, l, nA, nB, f); la = int(t.a + 0.5); ta = t.rgb; float far = outward(P), open = uRim.w, rock = smoothstep(0.42, 0.72, steep + (nB.g - 0.5) * 0.5); if (rock > 0.5) { la = M_rock; ta = vec3(1.0, 0.95, 0.88); }
    if (far > uRim.x - 620.0) { float n = textureLod(tNoise, P / 610.0, 1.0).r - 0.5; rim = max(max(smoothstep(uRim.x, uRim.y, far + n * mix(420.0, 600.0, open) + (nB.g - 0.5) * mix(90.0, 420.0, open)), smoothstep(uRim.y - mix(40.0, 100.0, open), uRim.z - 60.0 * open, far)), 0.40 * (1.0 - open) * smoothstep(uRim.x - 470.0, uRim.x + 50.0, far + n * 300.0)); }
    for (int i = 0; i < uRoads; i++) { vec4 r = uRoad[i]; vec2 c = r.x < 0.5 ? P.yx : P; float x = abs(c.x - r.y); if ((c.y - r.z) * r.w > 0.0 && x < 7.1) { la = l.b < 0.5 && uLand.y < 0.75 && dot(textureLod(tCover, P * uLand.x + 0.5, 0.0), vec4(1.0)) < 0.5 ? M_snow : M_asphaltOld; ta = la == M_snow ? vec3(0.79) : vec3(1.02); } } }
  else if (part == 1) { if (uStyle != 0) { la = M_granite; ta = vec3(0.74, 0.70, 0.62); } ta = mix(ta, vec3(0.20, 0.26, 0.13), 0.85 * smoothstep(0.15, -0.55, vW.y + 2.05)); P = vK.xy; dx = kx.xy; dy = ky.xy; }
  else if (part == 3) { ta = vec3(0.76, 0.745, 0.71); pc = vec3(0.62, 0.40, 0.03); pk = bar(abs(mod(vK.x + vK.z * 0.5, vK.z) - vK.z * 0.5), 0.10, length(vec2(kx.x, ky.x)) + 4e-4); }
  else { float ax = abs(vK.x), al = vK.z - abs(vK.y); vec2 w = max(vec2(length(vec2(kx.x, ky.x)), length(vec2(kx.y, ky.y))), vec2(4e-4)); la = M_asphaltOld; ta = vec3(1.05); vec3 k = bars(vec3(ax, ax - 10.8, al - 11.0), vec3(0.45, 0.45, 7.5), vec3(w.x, w.x, w.y)); pk = k.x * dash(vK.y + 300.0, 30.0, 18.0, w.y) * step(34.0, al) + k.y + k.z * dash(ax + 0.45, 1.8, 0.9, w.x) * step(ax, 9.4) * step(0.6, ax); dark = 1.0 - 0.45 * exp(-pow((ax - 2.4) * 0.42, 2.0)) * smoothstep(20.0, 48.0, al) * smoothstep(120.0, 60.0, al); }
  Mat A = mat(la, P, dx, dy); vec2 sl = A.slope; Surf s = rudSurf(mix(mix(uLo[la], uHi[la], A.tone) * ta * dark * (0.80 + 0.26 * nB.r + 0.16 * nA.g), pc, clamp(pk, 0.0, 1.0) * 0.72), N); s.rough = mix(uLay[la].z, uLay[la].w, A.tone); P = vW.xz;
  if (part == 0 && steep > 0.05) { Mat G = mat(M_rock, P * 0.034, dx * 0.034, dy * 0.034); float k = smoothstep(0.05, 0.35, steep); sl += G.slope * 0.55 * k; s.albedo *= mix(1.0, 0.62 + 0.76 * G.tone, k * 0.8); }
  if (rim > 0.002) { rudGroundPx = f; vec4 g = rudGroundAt(P); if ((COARSE || g.a < 0.0) && beyond(P, 130.0) > 0.0) discard; s.albedo = mix(s.albedo, bare(g.rgb) * mix(clamp(A.tone * 2.0, 0.6, 1.5), 1.0, smoothstep(0.5, 1.0, rim)), rim); s.rough = mix(s.rough, 1.0, rim); sl *= 1.0 - rim; N = normalize(mix(N, vec3(0.0, 1.0, 0.0), rim)); }
  if (uHurts > 0.5 && part != 1 && hurtEdge(P, 2) < 0.99) { vec4 d = hurtLevel(P, 2); s.albedo = mix(mix(s.albedo, vec3(0.33, 0.31, 0.27), 0.8 * smoothstep(0.04, 0.62, d.g)), vec3(0.03, 0.028, 0.026), 0.95 * smoothstep(0.05, 0.98, d.r)); }
  float wet = uAir.w * (1.0 - rim) * (la == M_grass || la == M_meadow ? 0.4 : 0.9); s.albedo *= mix(1.0, 0.50, wet); s.rough = mix(s.rough, 0.30, wet * 0.85); s.normal = part == 1 ? N : normalize(N + vec3(-sl.x, 0.0, -sl.y)); s.emit = s.albedo * vec3(1.0, 0.70, 0.40) * (uAir.z * l.b * (1.0 - rim) * 0.12 * step(float(part), 0.5));
  float k = 1.0 - smoothstep(0.45, 1.0, rim); if (k < 1.0) { s.emit += s.albedo * 0.3183099 * (uSunColor * max(uSunDir.y, 0.0) * (1.0 - k * k * k) + rudSH(vec3(0.0, 1.0, 0.0)) * (1.0 - k * k)); s.albedo *= k; s.metal = 1.0 - k; rudSelf = k; }
  gl_FragColor = vec4(rudShade(s, vW), 1.0);
}
#elif defined(FAR)
${FAR_WILD_GLSL}
/** From a few hundred metres away, like the far edition of the street: the full plan and its tones, every material but one as its mean colour. What is changed below and can be seen from 300 m has to be changed here as well. */
void main() {
  vec2 P = vW.xz, dx = dFdx(P), dy = dFdy(P), fw = max(abs(dx) + abs(dy), vec2(4e-4)); float f = max(fw.x, fw.y); vec3 N = normalize(vN), kx = dFdx(vK), ky = dFdy(vK); int part = int(vPart + 0.5); if (notYet(P)) discard;
  vec4 nA = texture2D(tNoise, P / 16.0), nB = texture2D(tNoise, mat2(0.8, 0.6, -0.6, 0.8) * P / 71.0), l = landAt(P); float steep = length(N.xz) / max(N.y, 0.05), rim = 0.0, dark = 1.0, pk = 0.0, damp = 0.0; vec3 pc = vec3(0.70, 0.69, 0.67); int la = M_concrete; vec3 ta = vec3(0.62, 0.60, 0.56);
  if (part == 0) {
    vec4 t = farWild(P, l, steep, nA, nB, f); la = int(t.a + 0.5); ta = t.rgb; float far = outward(P), open = uRim.w; damp = smoothstep(0.6, -0.25, vW.y + 2.2 + (nA.r - 0.5) * 0.9) * (1.0 - l.b);
    if (far > uRim.x - 620.0) { float n = textureLod(tNoise, P / 610.0, 1.0).r - 0.5; rim = max(max(smoothstep(uRim.x, uRim.y, far + n * mix(420.0, 600.0, open) + (nB.g - 0.5) * mix(90.0, 420.0, open)), smoothstep(uRim.y - mix(40.0, 100.0, open), uRim.z - 60.0 * open, far)), 0.40 * (1.0 - open) * smoothstep(uRim.x - 470.0, uRim.x + 50.0, far + n * 300.0)); }
    for (int i = 0; i < 6; i++) { if (i >= uRoads) break; vec4 r = uRoad[i]; vec2 c = r.x < 0.5 ? P.yx : P, w = r.x < 0.5 ? fw.yx : fw; float x = abs(c.x - r.y), al = (c.y - r.z) * r.w; if (al > 0.0 && x < 7.1) { bool ice = l.b < 0.5 && uLand.y < 0.75 && dot(textureLod(tCover, P * uLand.x + 0.5, 0.0), vec4(1.0)) < 0.5; la = ice ? M_snow : M_asphaltOld; ta = ice ? vec3(0.78, 0.80, 0.84) : vec3(1.02); vec3 k = bars(vec3(x - 6.8, x - (uStyle == 0 ? 0.165 : 0.0), x - 3.43), vec3(0.06, 0.055, 0.055), vec3(w.x)); pk = ice ? 0.0 : k.x + k.y + k.z * dash(al, 12.0, 3.0, w.y); if (uStyle == 0 && x < 1.0) pc = vec3(0.62, 0.335, 0.03); } } }
  else if (part == 1) { if (uStyle != 0) { la = M_granite; ta = vec3(0.74, 0.70, 0.62); } ta = mix(ta, vec3(0.20, 0.26, 0.13), 0.85 * smoothstep(0.15, -0.55, vW.y + 2.05)); damp = smoothstep(0.35, -0.2, vW.y + 2.05); P = vK.xy; dx = kx.xy; dy = ky.xy; }
  else { float ax = abs(vK.x), al = vK.z - abs(vK.y); vec2 w = max(vec2(length(vec2(kx.x, ky.x)), length(vec2(kx.y, ky.y))), vec2(4e-4)); la = M_asphaltOld; ta = vec3(1.05); vec3 k = bars(vec3(ax, ax - 10.8, al - 11.0), vec3(0.45, 0.45, 7.5), vec3(w.x, w.x, w.y)); pk = k.x * dash(vK.y + 300.0, 30.0, 18.0, w.y) * step(34.0, al) + k.y + k.z * dash(ax + 0.45, 1.8, 0.9, w.x) * step(ax, 9.4) * step(0.6, ax); dark = 1.0 - 0.45 * exp(-pow((ax - 2.4) * 0.42, 2.0)) * smoothstep(20.0, 48.0, al) * smoothstep(120.0, 60.0, al); }
  mat2 r2 = mat2(0.7986, 0.6018, -0.6018, 0.7986) * 0.231; Mat A = mat(la, r2 * P + 3.3, r2 * dx, r2 * dy); A.tone = mix(uAvg[la].x, A.tone, 0.42); vec2 sl = (A.slope * r2) / 0.231 * 0.35; Surf s = rudSurf(mix(mix(uLo[la], uHi[la], A.tone) * ta * dark * (0.80 + 0.26 * nB.r + 0.16 * nA.g), pc, clamp(pk, 0.0, 1.0) * 0.72), N); s.rough = mix(uLay[la].z, uLay[la].w, A.tone); P = vW.xz;
  if (part == 0 && steep > 0.05) { Mat G = mat(M_rock, P * 0.034, dx * 0.034, dy * 0.034); float k = smoothstep(0.05, 0.35, steep); sl += G.slope * 0.55 * k; s.albedo *= mix(1.0, 0.62 + 0.76 * G.tone, k * 0.8); }
  if (rim > 0.002) { rudGroundPx = f; vec4 g = rudGroundAt(P); if ((COARSE || g.a < 0.0) && beyond(P, 130.0) > 0.0) discard; rim *= smoothstep(-5.0, 45.0, g.a); s.albedo = mix(s.albedo, bare(g.rgb) * mix(clamp(A.tone * 2.0, 0.6, 1.5), 1.0, smoothstep(0.5, 1.0, rim)), rim); s.rough = mix(s.rough, 1.0, rim); sl *= 1.0 - rim; N = normalize(mix(N, vec3(0.0, 1.0, 0.0), rim)); }
  if (uHurts > 0.5 && part != 1 && hurtEdge(P, 2) < 0.99) { vec4 d = hurtLevel(P, 2); float du = smoothstep(0.04, 0.62, d.g + (nA.g - 0.5) * 0.34 * step(0.01, d.g)); s.albedo = mix(mix(s.albedo, vec3(0.335, 0.312, 0.275) * (0.72 + 0.42 * nA.g), du * 0.80), vec3(0.021, 0.0195, 0.0185) + s.albedo * 0.09 + vec3(0.115, 0.110, 0.103) * smoothstep(0.50, 0.86, nA.r * 0.62 + 0.2), 0.95 * smoothstep(0.05, 0.98, d.r * (0.78 + 0.5 * nA.g))); s.rough = mix(s.rough, 0.93, max(du, d.r)); }
  float wet = max(damp, uAir.w * (la == M_grass || la == M_meadow ? 0.4 : 0.9)) * (1.0 - rim); s.albedo *= mix(1.0, 0.50, wet); s.rough = mix(s.rough, 0.30, wet * 0.85); s.normal = part == 1 ? N : normalize(N + vec3(-sl.x, 0.0, -sl.y)); s.rough = clamp(s.rough + 0.10, 0.03, 1.0); if (uAir.z > 0.05 && part == 0 && l.b > 0.02) { vec2 q = P / 40.0, id = floor(q); vec4 dice = h24(id + 5.0); float d = length((q - id - 0.2 - 0.6 * dice.xy) * 40.0) / 6.5; s.emit = s.albedo * vec3(1.0, 0.70, 0.40) * uAir.z * l.b * (1.0 - rim) * (0.05 + 1.1 * step(dice.z, 0.25 + 0.5 * lit(P, nB)) / (1.0 + d * d * d)); }
  float k = 1.0 - smoothstep(0.45, 1.0, rim); if (k < 1.0) { s.emit += s.albedo * 0.3183099 * (uSunColor * max(uSunDir.y, 0.0) * (1.0 - k * k * k) + rudSH(vec3(0.0, 1.0, 0.0)) * (1.0 - k * k)); s.albedo *= k; s.metal = 1.0 - k; rudSelf = k; }
  gl_FragColor = vec4(rudShade(s, vW), 1.0);
}
#else
bool ice(vec4 l) { return uLand.y < 0.75 && l.b < 0.5 && dot(textureLod(tCover, vW.xz * uLand.x + 0.5, 0.0), vec4(1.0)) < 0.5; }
void main() {
  vec3 kx = dFdx(vK), ky = dFdy(vK); vec2 P = vW.xz, dx = dFdx(P), dy = dFdy(P), fw = max(abs(dx) + abs(dy), vec2(4e-4)); float f = max(fw.x, fw.y); vec3 N = normalize(vN); int part = int(vPart + 0.5); if (notYet(P)) discard;
  vec4 nA = texture2D(tNoise, P / 16.0), nB = texture2D(tNoise, mat2(0.8, 0.6, -0.6, 0.8) * P / 71.0), l = landAt(P); float shore = shoreOf(l), steep = length(N.xz) / max(N.y, 0.05);
  int la = M_concrete, lb = M_dirt; vec3 ta = vec3(1.0), tb = vec3(1.0), pc = vec3(0.74, 0.735, 0.71); vec2 pa = P, dax = dx, day = dy; float kb = 0.0, soft = 0.0, dark = 1.0, ro = 0.0, pk = 0.0, ao = 1.0, wall = 0.0, rim = 0.0, damp = 0.0;
  if (part == 0) { Wild w = wild(P, l, steep, nA, nB, f); la = w.la; lb = w.lb; ta = w.ta; tb = w.tb; kb = w.kb; soft = w.soft; float far = outward(P); if (far > uRim.x - 620.0) { float n = textureLod(tNoise, P / 610.0, 1.0).r - 0.5, open = uRim.w; rim = max(max(smoothstep(uRim.x, uRim.y, far + n * mix(420.0, 600.0, open) + (nB.g - 0.5) * mix(90.0, 420.0, open)), smoothstep(uRim.y - mix(40.0, 100.0, open), uRim.z - 60.0 * open, far)), 0.40 * (1.0 - open) * smoothstep(uRim.x - 470.0, uRim.x + 50.0, far + n * 300.0)); } damp = smoothstep(0.6, -0.25, vW.y + 2.2 + (nA.r - 0.5) * 0.9) * (1.0 - l.b);
    for (int i = 0; i < uRoads; i++) { vec4 r = uRoad[i]; vec2 c = r.x < 0.5 ? P.yx : P; float x = abs(c.x - r.y), al = (c.y - r.z) * r.w; if (al < 0.0 || x > 9.5) continue; vec2 w = r.x < 0.5 ? fw.yx : fw; x += (nA.r - 0.5) * 0.35; // country roads go on to the horizon
      if (x < 7.1) { la = lb = ice(l) ? M_snow : M_asphaltOld; ta = tb = ice(l) ? vec3(0.78, 0.80, 0.84) : vec3(1.02); kb = 0.0; pk = ice(l) ? 0.0 : clamp(bar(x - 6.8, 0.06, w.x) + bar(x - (uStyle == 0 ? 0.165 : 0.0), 0.055, w.x) + bar(x - 3.43, 0.055, w.x) * dash(al, 12.0, 3.0, w.y), 0.0, 1.0); if (uStyle == 0 && x < 1.0) pc = vec3(0.62, 0.335, 0.03); } else if (!ice(l)) { float k = smoothstep(8.6, 7.8, x + (nA.g - 0.5) * 0.9); if (k > kb) { lb = M_gravel; tb = vec3(0.95, 0.88, 0.80); kb = k; soft = 0.0; } } } }
  else if (part == 1) { // quay wall: blocks of stone or cast concrete, green up to the high-water mark
    wall = 1.0; pa = vK.xy; dax = kx.xy; day = ky.xy; vec2 w = max(abs(dax) + abs(day), vec2(4e-4)); vec2 z = uStyle == 1 ? vec2(1.35, 0.52) : uStyle == 2 ? vec2(1.1, 0.62) : vec2(6.0, 4.0); float row = floor(pa.y / z.y), off = uStyle == 0 ? 0.0 : mod(row, 2.0) * 0.5 * z.x; vec4 dice = h24(vec2(floor((pa.x + off) / z.x), row));
    la = uStyle == 0 ? M_concrete : M_granite; float top = step(0.7, N.y); ta = (uStyle == 0 ? vec3(0.62, 0.60, 0.56) : vec3(0.74, 0.70, 0.62)) * (0.86 + 0.28 * dice.x); float j = max(dash(pa.x + off + 900.0 * z.x, z.x, 0.022, w.x), dash(pa.y + 90.0 * z.y, z.y, 0.020, w.y) * (1.0 - top)); dark *= 1.0 - 0.65 * j; pa += (dice.yz - 0.5) * 2.0 * step(0.5, float(uStyle));
    float hm = vW.y + 2.05 + (nA.r - 0.5) * 0.7; damp = smoothstep(0.35, -0.2, hm); ta = mix(ta, vec3(0.20, 0.26, 0.13), 0.85 * smoothstep(0.15, -0.55, hm)); dark *= 1.0 - 0.30 * smoothstep(0.45, 0.75, textureLod(tNoise, vec2(vK.x / 9.0, vK.y / 60.0), levelOf(w.x / 9.0)).r) * (1.0 - top); ao = mix(0.75, 1.0, smoothstep(-3.0, 0.0, vW.y)); }
  else if (part == 3) { // where aircraft stand: slabs, tar in the joints, oil, a yellow line under every row. vK.x across the rows, vK.y along them, vK.z from row to row
    vec2 w = max(abs(kx.xy) + abs(ky.xy), vec2(4e-4)), z = vec2(6.1), q = vK.xy + 610.0; ta = vec3(0.80, 0.785, 0.75) * (0.86 + 0.24 * h21(floor(q / z))); dark *= 1.0 - 0.60 * max(dash(q.x, z.x, 0.035, w.x), dash(q.y, z.y, 0.035, w.y)); dark *= 1.0 - 0.42 * smoothstep(0.50, 0.74, nB.g * 0.6 + nA.r * 0.45); damp = 0.12;
    pc = vec3(0.62, 0.40, 0.03); pk = bar(abs(mod(vK.x + vK.z * 0.5, vK.z) - vK.z * 0.5), 0.10, w.x); }
  else { // runway: vK.x across, vK.y along from the middle, vK.z half the length
    float ax = abs(vK.x), al = vK.z - abs(vK.y), hw = 12.0; vec2 w = max(vec2(length(vec2(kx.x, ky.x)), length(vec2(kx.y, ky.y))), vec2(4e-4)); la = M_asphaltOld; ta = vec3(1.10); lb = M_asphaltNew; { vec2 z = vec2(3.75, 26.0), r = (vK.xy + 600.0) / z, id = floor(r), e = (0.5 - abs(r - id - 0.5)) * z; kb = step(0.74, h21(vec2(floor(id.x / 2.0), id.y))); dark *= 1.0 - 0.5 * kb * bar(e.y, 0.03, w.y); } dark *= 1.0 - 0.6 * dash(vK.x + 60.0, 3.75, 0.014, w.x) - 0.5 * inside(nA.b * 0.2 - 0.004, f) * clamp(0.02 / f, 0.0, 1.0);
    pk = bar(ax, 0.45, w.x) * dash(vK.y + 300.0, 30.0, 18.0, w.y) * step(34.0, al) + bar(ax - hw + 1.2, 0.45, w.x) + bar(al - 11.0, 7.5, w.y) * dash(ax + 0.45, 1.8, 0.9, w.x) * step(ax, 9.4) * step(0.6, ax); pk += bar(ax - 5.0, 1.5, w.x) * (bar(al - 62.0, 7.0, w.y) + bar(al - 100.0, 7.0, w.y)); dark *= 1.0 - 0.62 * exp(-pow((ax - 2.4) * 0.42, 2.0)) * smoothstep(20.0, 48.0, al) * smoothstep(120.0, 60.0, al) * (0.6 + 0.6 * nA.r); dark *= 1.0 - 0.3 * nA.a; }
  Mat A = mat(la, pa, dax, day); mat2 r2 = mat2(0.7986, 0.6018, -0.6018, 0.7986) * 0.231; Mat A2 = mat(la, r2 * pa + 3.3, r2 * dax, r2 * day); float tone = mix(A.tone, A2.tone, 0.42), h = mix(A.h, A2.h, 0.3); vec2 sl = mix(A.slope, (A2.slope * r2) / 0.231, 0.35);
  vec3 col = mix(uLo[la], uHi[la], tone) * ta; float rough = mix(uLay[la].z, uLay[la].w, tone);
  if (kb > 0.004) { bool cliff = lb == M_rock; vec2 q = cliff && steep > 0.9 ? vec2(dot(P, normalize(vec2(-N.z, N.x))), vW.y * 1.2) : P; mat2 rq = cliff ? mat2(1.0) : mat2(0.6, 0.8, -0.8, 0.6); Mat B = mat(lb, rq * q, rq * dx, rq * dy); float k = over(kb, B.h - h, soft); if (cliff) { Mat C = mat(M_rock, q * 0.11, dx * 0.11, dy * 0.11); B.tone = mix(B.tone, C.tone, 0.5); B.slope = B.slope * 0.7 + C.slope * 0.9; }
    col = mix(col, mix(uLo[lb], uHi[lb], B.tone) * tb, k); sl = mix(sl, B.slope * rq, k); h = mix(h, B.h, k); rough = mix(rough, mix(uLay[lb].z, uLay[lb].w, B.tone), k); }
  if (part == 0 && steep > 0.05) { Mat G = mat(M_rock, P * 0.034, dx * 0.034, dy * 0.034); float k = smoothstep(0.05, 0.35, steep); sl += G.slope * 0.55 * k; col *= mix(1.0, 0.62 + 0.76 * G.tone, k * 0.8); } // gullies: what a hill is made of, seen from afar
  col *= dark * (0.80 + 0.26 * nB.r + 0.16 * nA.g);
  if (pk > 0.003) { float left = smoothstep(0.20, 0.52, h * 0.5 + tone * 0.25 + (nB.g - 0.5) * 0.5 + 0.22); pk = clamp(pk, 0.0, 1.0) * left; col = mix(col, pc * (0.78 + 0.25 * tone), pk); rough = mix(rough, 0.6, pk); }
  if (rim > 0.002) { rudGroundPx = f; vec4 g = rudGroundAt(P); if ((COARSE || g.a < 0.0) && beyond(P, 130.0) > 0.0) discard; rim *= smoothstep(-5.0, 45.0, g.a); /* where the picture shows water there is land of ours: that keeps its own colour */ col = mix(col, bare(g.rgb) * mix(clamp(tone * 2.0, 0.6, 1.5), 1.0, smoothstep(0.5, 1.0, rim)), rim); rough = mix(rough, 1.0, rim); sl *= 1.0 - rim; ao = 1.0; N = normalize(mix(N, vec3(0.0, 1.0, 0.0), rim)); h = mix(h, 1.0, rim); }
  Surf s = rudSurf(col, N); s.rough = clamp(rough + ro, 0.04, 1.0); s.ao = ao * mix(1.0, 0.6 + 0.4 * smoothstep(0.0, 0.5, h), 0.5); float wet = max(damp, uAir.w * (la == M_grass || la == M_meadow ? 0.4 : 0.9)) * (1.0 - rim); s.albedo *= mix(1.0, 0.50, wet); s.rough = mix(s.rough, 0.30, wet * 0.85); sl *= mix(1.0, 0.6, wet);
  if (uAir.z > 0.05 && part == 0 && l.b > 0.02) { // the far suburbs after dark: here and there a lamp at a corner or over a door, and what all of them give together
    vec2 q = P / 40.0, id = floor(q); vec4 dice = h24(id + 5.0); float d = length((q - id - 0.2 - 0.6 * dice.xy) * 40.0) / 6.5; s.emit += s.albedo * vec3(1.0, 0.70, 0.40) * uAir.z * l.b * (1.0 - rim) * (0.05 + 1.1 * step(dice.z, 0.25 + 0.5 * lit(P, nB)) / (1.0 + d * d * d)); }
  if (part != 1) { if (uHurts > 0.5) wound(s, sl, P, dx, dy, f, nA, nB); pool(s, sl, P, nA, f); s.normal = normalize(N + vec3(-sl.x, 0.0, -sl.y)); }
  else { vec3 t = N.y > 0.7 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(-N.z, 0.0, N.x)); s.normal = normalize(N - t * sl.x * 0.8 - vec3(0.0, sl.y * 0.8, 0.0)); }
  s.rough = clamp(s.rough + 0.10 * smoothstep(0.02, 0.3, f), 0.03, 1.0);
  float k = 1.0 - smoothstep(0.45, 1.0, rim); if (k < 1.0) { s.emit += s.albedo * 0.3183099 * (uSunColor * max(uSunDir.y, 0.0) * (1.0 - k * k * k) + rudSH(vec3(0.0, 1.0, 0.0)) * (1.0 - k * k)); s.albedo *= k; s.metal = 1.0 - k; rudSelf = k; } // towards the rim lit like the Earth beyond, without gloss and shadow: on dark ground the gloss alone drew a line
  gl_FragColor = vec4(rudShade(s, vW), 1.0);
}
#endif`;
export const terrainMaterial = (uniforms: Record<string, THREE.IUniform>, rest?: Partial<THREE.ShaderMaterialParameters>, far = false): THREE.ShaderMaterial => rudMaterial({ name: far ? 'terrain far' : 'terrain', vertex: VERTEX, fragment: FRAGMENT, uniforms: { ...GROUND, ...uniforms }, defines: { ...layerDefines(), ...(far ? { FAR: '' } : {}) }, rest, plain: true });

const MAXV = 110000, MAXI = 500000, WALLV = 60000, WALLI = 150000, /** Cells along the side of a block that is drawn or left out as one; of the shore's own grid. */ BLOCK = 12, SHORE = 8;
/** Buffers that the card has once and gets written again for every place. The page's own lists, nine megabytes, come with begin() and go when they have been passed on. */
class Buffers {
  readonly geo = new THREE.BufferGeometry(); pos!: Float32Array; nor!: Float32Array; what!: Float32Array; idx!: Uint32Array; v = 0; i = 0;
  constructor(private readonly maxV: number, private readonly maxI: number) {
    for (const [n, k] of [['position', 3], ['normal', 3], ['aWhat', 4]] as const) this.geo.setAttribute(n, new THREE.BufferAttribute(new Float32Array(maxV * k), k)); this.geo.setIndex(new THREE.BufferAttribute(new Uint32Array(maxI), 1)); this.geo.setDrawRange(0, 0); this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2400); once(this.geo);
  }
  private lend<T extends THREE.TypedArray>(a: { array: THREE.TypedArray }, make: () => T): T { if (!a.array.length) a.array = make(); return a.array as T; }
  begin(): void {
    this.v = this.i = 0; const at = (n: string, k: number): Float32Array => this.lend(this.geo.getAttribute(n) as THREE.BufferAttribute, () => new Float32Array(this.maxV * k));
    this.pos = at('position', 3); this.nor = at('normal', 3); this.what = at('aWhat', 4); this.idx = this.lend(this.geo.index!, () => new Uint32Array(this.maxI));
  }
  put(x: number, y: number, z: number, nx: number, ny: number, nz: number, a = 0, b = 0, c = 0, part = 0): number { const k = this.v++, l = Math.hypot(nx, ny, nz) || 1; this.pos[k * 3] = x; this.pos[k * 3 + 1] = y; this.pos[k * 3 + 2] = z; this.nor[k * 3] = nx / l; this.nor[k * 3 + 1] = ny / l; this.nor[k * 3 + 2] = nz / l; this.what[k * 4] = a; this.what[k * 4 + 1] = b; this.what[k * 4 + 2] = c; this.what[k * 4 + 3] = part; return k; }
  tri(a: number, b: number, c: number): void { this.idx[this.i++] = a; this.idx[this.i++] = b; this.idx[this.i++] = c; }
  done(): void {
    for (const n of ['position', 'normal', 'aWhat']) { const a = this.geo.getAttribute(n) as THREE.BufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, this.v * a.itemSize); a.needsUpdate = true; } const i = this.geo.index!; i.clearUpdateRanges(); i.addUpdateRange(0, this.i); i.needsUpdate = true; this.geo.setDrawRange(0, this.i);
    this.pos = this.nor = this.what = new Float32Array(0); this.idx = new Uint32Array(0);
  }
}

export class Terrain {
  readonly land: Stretch; /** What of it is far away. */ readonly far: Stretch; readonly walls: Stretch; readonly runways: THREE.Mesh; readonly uRim = { value: new THREE.Vector4(1200, 1520, 1520, 0) }; readonly uRoad = { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }; readonly uRoads = { value: 0 };
  /** This place has water. */ wet = false;
  private readonly L = new Buffers(MAXV, MAXI); private readonly W = new Buffers(WALLV, WALLI); private readonly R = new Buffers(1500, 8000);
  constructor(uniforms: Record<string, THREE.IUniform>) {
    const own = { ...uniforms, uRim: this.uRim, uRoad: this.uRoad, uRoads: this.uRoads }, m = terrainMaterial(own), over = terrainMaterial({ ...uniforms, uRim: this.uRim, uRoad: this.uRoad, uRoads: this.uRoads }, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    this.land = new Stretch(this.L.geo, m); this.far = new Stretch(this.L.geo, terrainMaterial(own, undefined, true), this.land); this.far.name = 'land terrain far'; this.walls = new Stretch(this.W.geo, m); this.runways = new THREE.Mesh(this.R.geo, over); this.land.name = 'land terrain'; this.walls.name = 'land quays'; this.runways.name = 'land runways'; this.walls.castShadow = true;
  }
  *load(l: PlaceLayout): Generator<void> {
    const { L, W, R } = this, P = Plots.of(l), g = l.grid, H = landHalf(l.land) - 0.5, CELL = g.pitch / 4, i0 = Math.ceil((-H - g.x0) / CELL) - 1, j0 = Math.ceil((-H - g.z0) / CELL) - 1, ni = Math.floor((H - g.x0) / CELL) + 1 - i0, nj = Math.floor((H - g.z0) / CELL) + 1 - j0; L.begin(); W.begin(); R.begin();
    const X = (i: number) => Math.min(H, Math.max(-H, g.x0 + (i + i0) * CELL)), Z = (j: number) => Math.min(H, Math.max(-H, g.z0 + (j + j0) * CELL)), y = (x: number, z: number) => wildY(l, x, z);
    /** Kind of every cell: 0 nothing to draw, 1 coarse, 2 fine. */
    const sort = this.sort, node = this.node; sort.fill(0); node.fill(-1); this.wet = false; let hilly = 0;
    for (let j = 0; j < nj; j++) {
      for (let i = 0; i < ni; i++) {
        const c = Math.floor((i + i0) / 4) - P.c0, r = Math.floor((j + j0) / 4) - P.r0; if (c >= 0 && r >= 0 && c < P.nc && r < P.nr && P.kind[c + P.nc * r] >= 0) { if (!this.wet && shoreAt(l.land, X(i), Z(j)) < 0) this.wet = true; continue; }
        const x0 = X(i), x1 = X(i + 1), z0 = Z(j), z1 = Z(j + 1), a = shoreAt(l.land, x0, z0), b = shoreAt(l.land, x1, z0), d = shoreAt(l.land, x0, z1), e = shoreAt(l.land, x1, z1), hi = Math.max(a, b, d, e), lo = Math.min(a, b, d, e); if (lo < 0) this.wet = true; if (hi < -30) continue; sort[i + ni * j] = lo < 18 ? 2 : 1; hilly = Math.max(hilly, heightAt(l.land, x0, z0));
      }
      if (j % 8 === 7) yield;
    }
    const point = (x: number, z: number, h: number) => { const e = 9; return L.put(x, h, z, y(x - e, z) - y(x + e, z), 2 * e, y(x, z - e) - y(x, z + e)); };
    const corner = (i: number, j: number) => { const k = i + (ni + 1) * j; if (node[k] < 0) node[k] = point(X(i), Z(j), y(X(i), Z(j))); return node[k]; }, coarse = (i: number, j: number) => i >= 0 && j >= 0 && i < ni && j < nj && sort[i + ni * j] === 1, N = 4;
    /** All blocks once more for views from far away, where the fine cells have a quarter of their triangles, over the same corners; and where each block ends in that list. */
    const less: number[] = [], ends: number[] = [];
    const cell = (i: number, j: number): void => {
        const k = sort[i + ni * j]; if (!k) return;
        if (k === 1) { if (L.i + 6 > MAXI) return; const a = corner(i, j), b = corner(i + 1, j), c = corner(i, j + 1), d = corner(i + 1, j + 1); if (Math.abs(L.pos[a * 3 + 1] - L.pos[d * 3 + 1]) < Math.abs(L.pos[b * 3 + 1] - L.pos[c * 3 + 1])) { L.tri(a, c, d); L.tri(a, d, b); } else { L.tri(a, c, b); L.tri(b, c, d); } for (let t = L.i - 6; t < L.i; t++) less.push(L.idx[t]); return; }
        if (L.v + 25 > MAXV || L.i + 96 > MAXI) return;
        const x0 = X(i), x1 = X(i + 1), z0 = Z(j), z1 = Z(j + 1), first = L.v, y00 = y(x0, z0), y10 = y(x1, z0), y01 = y(x0, z1), y11 = y(x1, z1), w = coarse(i - 1, j), e = coarse(i + 1, j), n = coarse(i, j - 1), s = coarse(i, j + 1); // along a coarse neighbour the fine edge must be as straight as his
        for (let q = 0; q <= N; q++) for (let p = 0; p <= N; p++) { const u = p / N, v = q / N, x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * v; let h = y(x, z); if (p === 0 && w) h = y00 + (y01 - y00) * v; else if (p === N && e) h = y10 + (y11 - y10) * v; else if (q === 0 && n) h = y00 + (y10 - y00) * u; else if (q === N && s) h = y01 + (y11 - y01) * u; point(x, z, h); }
        for (let q = 0; q < N; q++) for (let p = 0; p < N; p++) { const a = first + p + q * (N + 1); L.tri(a, a + N + 1, a + N + 2); L.tri(a, a + N + 2, a + 1); }
        for (let q = 0; q < N; q += 2) for (let p = 0; p < N; p += 2) { const a = first + p + q * (N + 1), b = a + 2 * (N + 1); less.push(a, b, b + 2, a, b + 2, a + 2); }
    };
    this.land.begin();
    for (let J = 0; J < nj; J += BLOCK) {
      for (let I = 0; I < ni; I += BLOCK) {
        const from = L.i, i1 = Math.min(ni, I + BLOCK), j1 = Math.min(nj, J + BLOCK); for (let j = J; j < j1; j++) for (let i = I; i < i1; i++) cell(i, j); if (L.i === from) continue;
        let lo = 1e9, hi = -1e9; for (let k = from; k < L.i; k++) { const h = L.pos[L.idx[k] * 3 + 1]; if (h < lo) lo = h; if (h > hi) hi = h; } const w = X(i1) - X(I), d = Z(j1) - Z(J); this.land.block(from, L.i - from, X(I) + w / 2, (lo + hi) / 2, Z(J) + d / 2, Math.sqrt(w * w + d * d + (hi - lo) * (hi - lo)) / 2); ends.push(less.length); yield;
      }
    }
    if (L.i + less.length <= MAXI) { const at = L.i; L.idx.set(less, at); L.i += less.length; ends.forEach((e, b) => { const from = b ? ends[b - 1] : 0; this.land.again(b, at + from, e - from); }); }
    yield; yield* this.quays(l); this.runway(l); this.aprons(l); P.on.forEach((r, i) => this.uRoad.value[i].set(r.axis === 0 ? 0 : 1, r.line, r.from, r.dir)); this.uRoads.value = P.on.length;
    this.land.castShadow = hilly > 5; this.walls.visible = W.i > 0; this.runways.visible = R.i > 0; L.done(); yield; W.done(); yield; R.done();
  }
  private readonly sort = new Uint8Array(20000); private readonly node = new Int32Array(20000);
  /** Walls along the line where a paved place meets the water: a coping stone, the wall down to below the water. Everywhere else the ground itself runs on into the water. */
  private *quays(l: PlaceLayout): Generator<void> {
    const { W } = this, f = l.land, half = landHalf(f), S = f.cell / 4, s = (x: number, z: number) => shoreAt(f, x, z), P = Plots.of(l), g = l.grid;
    const paved = (x: number, z: number) => { const c = Math.floor((x - g.x0) / g.pitch) - P.c0, r = Math.floor((z - g.z0) / g.pitch) - P.r0; if (c < 0 || r < 0 || c >= P.nc || r >= P.nr) return 0; const k = P.kind[c + P.nc * r]; return k >= 0 && k !== 9 ? 1 : 0; };
    const ends: number[] = [], decks = lowDecks(l), under = (x: number, z: number) => decks.some((q) => Math.abs(x - q.x) < q.w && Math.abs(z - q.z) < q.d);
    const seg = (ax: number, az: number, bx: number, bz: number) => {
      if (W.v + 16 > WALLV) return; const in_ = under(ax, az); if (in_ !== under(bx, bz)) { let p = 0, q = 1; for (let i = 0; i < 9; i++) { const m = (p + q) / 2; if (under(ax + (bx - ax) * m, az + (bz - az) * m) === in_) p = m; else q = m; } seg(ax, az, ax + (bx - ax) * p, az + (bz - az) * p); seg(ax + (bx - ax) * q, az + (bz - az) * q, bx, bz); return; } // the wall ends in a step where a deck begins
      const len = Math.hypot(bx - ax, bz - az), u = ax + az * 0.7, e = 1.5; if (len < 0.05) return; // the water is where shore falls
      const nrm = (x: number, z: number): [number, number] => { const nx = s(x - e, z) - s(x + e, z), nz = s(x, z - e) - s(x, z + e), m = Math.hypot(nx, nz) || 1; return [nx / m, nz / m]; };
      const A = nrm(ax, az), B = nrm(bx, bz), top = (x: number, z: number, n: [number, number]) => { const X = x - n[0] * 2, Z = z - n[1] * 2; return paved(X, Z) ? heightAt(f, X, Z) + (under((ax + bx) / 2, (az + bz) / 2) ? -0.06 : KERB + 0.02) : -9; }, ta = top(ax, az, A), tb = top(bx, bz, B); if (ta < -5 && tb < -5) return; const ya = Math.max(ta, -3.4), yb = Math.max(tb, -3.4);
      const at = (x: number, z: number, n: [number, number], y: number, off: number, nx: number, ny: number, nz: number, v: number, w: number) => W.put(x + n[0] * off, y, z + n[1] * off, nx, ny, nz, v, w, 0, 1), v0 = u, v1 = u + len, quad = (a: number, b: number, c: number, d: number) => { W.tri(a, c, b); W.tri(b, c, d); };
      const rows: [number, number, number, number, number][] = [[-0.62, 0, 0, 1, -0.62], [-0.04, 0, 0, 1, -0.04], [0.02, -0.05, 1, 0.55, 0.02], [0.02, -0.38, 1, 0, 0.35], [-0.10, -0.40, 1, 0, 0.42], [-0.06, -6.2, 1, 0, 6.2]]; let pa = -1, pb = -1; // offset from the line, below the top, normal outwards and up, texture
      for (const [off, dy, no, nu, w] of rows) { const a = at(ax, az, A, ya + dy, off, A[0] * no, nu, A[1] * no, v0, w), b = at(bx, bz, B, yb + dy, off, B[0] * no, nu, B[1] * no, v1, w); if (pa >= 0) quad(pa, pb, a, b); pa = a; pb = b; }
    };
    const cell = (i: number, j: number): void => {
      const k = i + f.n * j, a = f.shore[k], b = f.shore[k + 1], c = f.shore[k + f.n], d = f.shore[k + f.n + 1]; if (Math.min(a, b, c, d) > 0 || Math.max(a, b, c, d) < 0) return; const x0 = i * f.cell - half, z0 = j * f.cell - half; let any = 0; for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]]) any += paved(x0 + p * f.cell, z0 + q * f.cell); if (!any) return;
      for (let q = 0; q < 4; q++) for (let p = 0; p < 4; p++) { // marching squares on a grid of 6 m
        const x = x0 + p * S, z = z0 + q * S, v = [s(x, z), s(x + S, z), s(x + S, z + S), s(x, z + S)], px = [x, x + S, x + S, x], pz = [z, z, z + S, z + S]; ends.length = 0;
        for (let e = 0; e < 4; e++) { const m = (e + 1) & 3, va = v[e], vb = v[m]; if (va > 0 === vb > 0) continue; const t = va / (va - vb); ends.push(px[e] + (px[m] - px[e]) * t, pz[e] + (pz[m] - pz[e]) * t); }
        for (let e = 0; e + 3 < ends.length; e += 4) { let [ax, az, bx, bz] = [ends[e], ends[e + 1], ends[e + 2], ends[e + 3]]; const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = s(mx - 1, mz) - s(mx + 1, mz), nz = s(mx, mz - 1) - s(mx, mz + 1); if ((bx - ax) * nz - (bz - az) * nx < 0) [ax, az, bx, bz] = [bx, bz, ax, az]; seg(ax, az, bx, bz); }
      }
    };
    this.walls.begin(); const last = f.n - 1, side = SHORE * f.cell;
    for (let J = 0; J < last; J += SHORE) {
      for (let I = 0; I < last; I += SHORE) {
        const from = W.i, v0 = W.v; for (let j = J; j < Math.min(last, J + SHORE); j++) for (let i = I; i < Math.min(last, I + SHORE); i++) cell(i, j); if (W.i === from) continue;
        let lo = 1e9, hi = -1e9; for (let k = v0; k < W.v; k++) { const h = W.pos[k * 3 + 1]; if (h < lo) lo = h; if (h > hi) hi = h; } this.walls.block(from, W.i - from, I * f.cell - half + side / 2, (lo + hi) / 2, J * f.cell - half + side / 2, Math.hypot(side, side, hi - lo) / 2 + 2);
      }
      yield;
    }
  }
  /** Strips for aircraft: RoadUse 'runway', or else the one of the desert base (both describe the same strip). */
  private runway(l: PlaceLayout): void {
    const { R } = this, strip = (x: number, z: number, yaw: number, len: number, wid: number, y: number) => { const c = Math.cos(yaw), s = Math.sin(yaw), n = 12; if (R.v + 2 * (n + 1) > 600) return; const first = R.v; for (let i = 0; i <= n; i++) { const v = (i / n - 0.5) * len; for (const u of [-wid / 2, wid / 2]) R.put(x + u * c + v * s, y + heightAt(l.land, x, z) + 0.02, z - u * s + v * c, 0, 1, 0, u, v, len / 2, 2); } for (let i = 0; i < n; i++) { const a = first + i * 2; R.tri(a, a + 2, a + 1); R.tri(a + 1, a + 2, a + 3); } };
    for (const r of l.roads) if (r.kind === 'runway') { const m = (r.lo + r.hi) / 2; if (r.axis === 0) strip(m, r.line, Math.PI / 2, r.hi - r.lo, r.width, r.y); else strip(r.line, m, 0, r.hi - r.lo, r.width, r.y); } if (l.base && !l.roads.some((r) => r.kind === 'runway')) { const r = l.base.runway; strip(r.x, r.z, r.yaw, r.length, r.width, 0); }
  }
  /** Concrete under parked aircraft and around hangars, with a yellow line to follow along each row. */
  private aprons(l: PlaceLayout): void {
    const { R } = this; for (const { x0, z0, x1, z1, jets } of aprons(l)) {
      const along = jets.length > 0 && Math.abs(Math.sin(jets[0].yaw)) > 0.7, lines = [...new Set(jets.map((s) => Math.round(along ? s.z : s.x)))].sort((a, b) => a - b), step = lines.length > 1 ? lines[1] - lines[0] : 999, nx = Math.ceil((x1 - x0) / 6), nz = Math.ceil((z1 - z0) / 6), first = R.v; if (first + (nx + 1) * (nz + 1) > 1500) return;
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz; R.put(x, groundY(l, x, z) + 0.02, z, 0, 1, 0, jets.length ? (along ? z : x) - lines[0] : 400, along ? x : z, step, 3); }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = first + i + j * (nx + 1), b = a + nx + 1; R.tri(a, b, a + 1); R.tri(a + 1, b, b + 1); }
    }
  }
}
