/** The one material behind everything solid and man-made among the oddities: ships, hangars, fences, tents. Reads Geo's attributes and the Rig. */
import * as THREE from 'three';
import { ENV_UNIFORMS } from '../env.ts';
import { S } from './oddGeo.ts';
import { RIG_GLSL, type Rig } from './oddRig.ts';

export const NOISE3_GLSL = /* glsl */ `
#ifndef ODD_NOISE
#define ODD_NOISE
float oH(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float oN(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(oH(i), oH(i + vec3(1, 0, 0)), f.x), mix(oH(i + vec3(0, 1, 0)), oH(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(oH(i + vec3(0, 0, 1)), oH(i + vec3(1, 0, 1)), f.x), mix(oH(i + vec3(0, 1, 1)), oH(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
#endif
`;
const VERT = /* glsl */ `
attribute vec4 aCol, aSrf; attribute vec2 aRig; varying vec4 vCol, vSrf; varying vec3 vObj; varying vec2 vUvM; varying float vHurt; uniform float uOddTime;
${RIG_GLSL}${NOISE3_GLSL}
vec2 gCell;
vec3 oddRest(vec3 p) { gCell = rigCell(aRig.y); if (abs(aSrf.z * 255.0 - ${S.needle}.0) < 0.5) p += vec3(sin(uOddTime * 1.1 + p.x * 0.21 + p.y * 0.3), 0.6 * sin(uOddTime * 1.9 + p.z * 0.9 + p.x), cos(uOddTime * 0.9 + p.z * 0.23)) * 0.045 * uv.x; if (gCell.y > 0.0) { vec3 q = p * 0.33; p += (vec3(oN(q), oN(q + 19.0), oN(q + 37.0)) - 0.5) * 1.7 * gCell.y * gCell.y; } return gCell.x > 254.5 ? vec3(0.0) : rigP(rigP(p, int(aRig.x + 0.5)), int(gCell.x)); }
`;
const FRAG = /* glsl */ `
varying vec4 vCol, vSrf; varying vec3 vObj; varying vec2 vUvM; varying float vHurt; uniform sampler2D tPrint; uniform float uOddTime; uniform vec3 uOddSun;
${NOISE3_GLSL}
float oBar(float d, float hw, float w) { return clamp((hw - abs(d)) / max(w, 1e-4) + 0.5, 0.0, 1.0); }
`;
const COLOR = /* glsl */ `
int code = int(vSrf.z * 255.0 + 0.5); float par = vSrf.w, rRough = vSrf.x, rMetal = vSrf.y; vec3 P = vObj, rEmit = vec3(0.0), glowing = vec3(0.0); vec2 slope = vec2(0.0), fw = fwidth(vUvM); float fm = max(fw.x, fw.y);
diffuseColor.rgb = vCol.rgb * vCol.rgb; float n0 = oN(P * 0.45), n1 = oN(P * 2.3 + 7.0), n2 = oN(P * 9.0 + 3.0) * clamp(1.5 - fm * 6.0, 0.0, 1.0) + 0.5 * clamp(fm * 6.0 - 0.5, 0.0, 1.0);
if (code == ${S.paint}) { diffuseColor.rgb *= 0.86 + 0.28 * mix(n1, n2, 0.4); rRough = clamp(rRough * (0.85 + 0.3 * n1), 0.05, 1.0); }
else if (code == ${S.ribbed}) { // corrugated sheets, bolted in rows, rusting from the joints down
  float f = vUvM.x / 0.32, k = clamp(1.5 - fw.x / 0.32 * 2.4, 0.0, 1.0), a = f * 6.28318; slope.x = cos(a) * 0.55 * k; diffuseColor.rgb *= 1.0 - 0.17 * (0.5 - 0.5 * sin(a)) * k;
  vec2 sh = vec2(vUvM.x / 1.28, vUvM.y / 3.1), id = floor(sh); float t = oH(vec3(id, 3.0)), sh2 = clamp(1.4 - fm * 0.8, 0.0, 1.0); diffuseColor.rgb *= 0.84 + 0.30 * mix(0.5, t, sh2);
  float lap = fract(sh.y) * 3.1, seam = oBar(lap - 0.05, 0.05, fw.y); diffuseColor.rgb *= 1.0 - 0.45 * seam * clamp(1.4 - fw.y * 2.0, 0.0, 1.0);
  float st = oN(vec3(vUvM.x * 2.6, vUvM.y * 0.16, P.x * 0.05)), r = smoothstep(0.62 - 0.42 * par, 0.92 - 0.3 * par, st * 0.62 + n1 * 0.26 + 0.26 * smoothstep(1.4, 0.0, 3.1 - lap)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.120, 0.052, 0.024) * (0.6 + 0.8 * n2), r * 0.72); rMetal *= 1.0 - r; rRough = mix(rRough, 0.92, r);
} else if (code == ${S.plate}) { // welded steel over frames: the plating sags between them, which is what makes a ship look like a ship
  vec2 q = vUvM / vec2(0.95, 2.3); float k = clamp(1.5 - fm * 1.6, 0.0, 1.0), a = q.x * 6.28318, h = q.y * 6.28318, fade = clamp(1.2 - fm / 7.0, 0.0, 1.0); slope = vec2(sin(a) * 0.050, sin(h) * 0.030) * (0.35 + 1.3 * n0) * fade * (par > 0.5 ? 1.0 : 0.35);
  vec2 w = vec2(fract(vUvM.x / 7.6), fract(vUvM.y / 2.3)) * vec2(7.6, 2.3); float weld = max(oBar(w.x - 0.04, 0.03, fw.x), oBar(w.y - 0.04, 0.03, fw.y)) * k; diffuseColor.rgb *= 1.0 - 0.18 * weld; slope += weld * 0.2; diffuseColor.rgb *= 0.90 + 0.18 * oH(vec3(floor(vUvM.x / 7.6), floor(vUvM.y / 2.3), 1.0)) * k + 0.10 * n1;
  float st = oN(vec3(vUvM.x * 1.9, vUvM.y * 0.13, floor(P.x * 0.03))), hi = oN(vec3(vUvM.x * 0.33, 2.0, 5.0)); float r = smoothstep(0.74, 1.0, st * 0.72 + hi * 0.36) * 0.6; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.055, 0.024), r);
  if (par > 0.5) { float y = P.y + 3.0 + (n1 - 0.5) * 0.10; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.013, 0.015), smoothstep(1.30, 1.24, y)); float wet = smoothstep(0.9, 0.2, y + n1 * 0.5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030, 0.038, 0.026), wet * 0.8); rRough = mix(rRough, 0.24, max(wet, smoothstep(1.7, 1.2, y) * 0.6)); }
} else if (code == ${S.concrete}) { vec2 q = vUvM / vec2(2.7, 1.35), e = abs(fract(q) - 0.5); float k = clamp(1.4 - fm * 1.4, 0.0, 1.0), j = max(oBar(0.5 - e.x, 0.006, fw.x / 2.7), oBar(0.5 - e.y, 0.012, fw.y / 1.35)) * k, st = oN(vec3(vUvM.x * 1.3, vUvM.y * 0.10, 4.0)); diffuseColor.rgb *= (0.72 + 0.30 * n0 + 0.22 * n2) * (1.0 - 0.35 * j) * mix(1.0, 0.62, smoothstep(0.52, 0.86, st)); rRough = 0.92; }
else if (code == ${S.print}) { vec4 t = texture2D(tPrint, vUvM); diffuseColor.rgb = t.rgb / max(t.a, 0.05) * (0.80 + 0.22 * n1); if (t.a < 0.4) discard; float ch = smoothstep(0.74, 0.86, n1 * 0.45 + n2 * 0.55 + 0.10 * n0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.12, 0.08), ch * par); }
else if (code == ${S.lamp}) { rEmit = diffuseColor.rgb * par * 30.0; diffuseColor.rgb *= 0.2; }
else if (code == ${S.window}) { vec2 q = vUvM / vec2(1.25, 1.0); float k = clamp(1.4 - fw.x, 0.0, 1.0), m = oBar(abs(fract(q.x) - 0.5) - 0.5, 0.05, fw.x / 1.25) * k, id = floor(q.x), on = step(oH(vec3(id, floor(P.x * 0.1), 9.0)), par); on = mix(par, on, k); diffuseColor.rgb = mix(vec3(0.012, 0.015, 0.020), diffuseColor.rgb, m); rEmit = vec3(1.0, 0.60, 0.27) * 1.5 * on * (1.0 - m) * (0.35 + 0.65 * oN(vec3(vUvM * vec2(1.7, 2.6), id))); rRough = mix(0.06, 0.6, m); rMetal = 0.0; }
else if (code == ${S.deck}) { diffuseColor.rgb *= 0.70 + 0.34 * n0 + 0.24 * n2; rRough = 0.95; float w = max(oBar(fract(vUvM.x / 7.0) * 7.0 - 0.05, 0.03, fw.x), oBar(fract(vUvM.y / 6.5) * 6.5 - 0.05, 0.03, fw.y)) * clamp(1.3 - fm * 2.0, 0.0, 1.0); diffuseColor.rgb *= 1.0 - 0.3 * w; }
else if (code == ${S.cloth}) { float k = clamp(1.3 - fm * 70.0, 0.0, 1.0); vec2 a = vUvM * 520.0; diffuseColor.rgb *= 0.9 + 0.2 * n1 + 0.10 * k * sin(a.x) * sin(a.y); slope = (vec2(n1, oN(P * 2.3 + 40.0)) - 0.5) * 0.25; rEmit = diffuseColor.rgb * par * vec3(3.4, 2.0, 0.95) * (0.6 + 0.6 * n1); rRough = 0.95; }
else if (code == ${S.glass}) { rRough = 0.05; rMetal = 0.0; rEmit = vec3(1.0, 0.62, 0.30) * par; }
else if (code == ${S.inner}) { vec2 q = vUvM / vec2(4.0, 2.0); float k = clamp(1.3 - fm, 0.0, 1.0), rib = max(oBar(fract(q.x) * 4.0 - 0.12, 0.10, fw.x), oBar(fract(q.y) * 2.0 - 0.06, 0.05, fw.y)) * k; diffuseColor.rgb *= (0.8 + 0.3 * n1) * mix(1.0, 1.5, rib); rEmit = diffuseColor.rgb * vec3(1.0, 0.70, 0.40) * par * 2.4 * (0.35 + 0.65 * smoothstep(0.0, 9.0, P.y)); }
else if (code == ${S.torn}) { vec2 q = vUvM; float pipe = oBar(fract(q.y / 1.9) * 1.9 - 0.4, 0.11, fw.y) + oBar(fract(q.x / 2.6) * 2.6 - 0.5, 0.07, fw.x); diffuseColor.rgb *= 0.5 + 0.7 * n1 + 1.4 * pipe * clamp(1.3 - fm * 2.0, 0.0, 1.0); diffuseColor.rgb *= 1.0 - 0.8 * smoothstep(0.35, 0.7, n0); glowing = vec3(1.0, 0.24, 0.04) * 1.1 * smoothstep(0.1, 0.4, vHurt) * smoothstep(0.70, 0.90, n1 * 0.45 + n0 * 0.35 + n2 * 0.30) * (0.7 + 0.3 * sin(uOddTime * 3.0 + P.x)); }
else if (code == ${S.fur}) { // a lock of hair: five strands, dark at the root, bleached at the tip
  float v = vUvM.y, x = vUvM.x + (oN(vec3(v * 2.2, par * 90.0, 1.0)) - 0.5) * 0.30 * v, f = fract(x * 5.0) - 0.5, id = floor(x * 5.0), l = 0.62 + 0.38 * oH(vec3(id, par * 255.0, 2.0)), w = clamp(fw.x * 5.0, 0.0, 1.0), e = 0.52 * (1.0 - v / l) + 0.10 * w; if (w < 0.9 ? v > l || abs(f) > e + 0.14 * (1.0 - v) : abs(vUvM.x - 0.5) > 0.5 - 0.42 * v * v) discard; // from afar the lock is one shape, or it would crawl
  diffuseColor.rgb *= (0.40 + 0.95 * v) * mix(0.74 + 0.52 * oH(vec3(id, par * 255.0, 5.0)), 1.0, w) * mix(1.12, 0.72, smoothstep(0.0, 0.5, abs(f)) * (1.0 - w)); }
else if (code == ${S.needle}) { // one fir branch: twigs off a stem, needles off the twigs
  float L = par * 8.0, y = abs(vUvM.y), x0 = vUvM.x - y * 0.75, i = x0 / 0.125, id = floor(i), f = (fract(i) - 0.5) * 0.125, t = clamp(x0 / L, 0.0, 1.0), rd = oH(vec3(id, par * 255.0, step(0.0, vUvM.y))), reach = L * 0.36 * min(1.0, 0.45 + 2.2 * t) * pow(clamp(1.0 - t, 0.0, 1.0), 0.8) * (0.65 + 0.45 * rd) + 0.05, s = y / reach, far = clamp(fm * 9.0 - 0.3, 0.0, 1.0);
  float needles = 0.5 + 0.5 * sin(y * 190.0 + f * 260.0 * sign(f)), wd = 0.008 + 0.018 * (1.0 - s) + 0.026 * needles * (1.0 - far) + 0.042 * far; bool stem = y < 0.022 + 0.05 * (1.0 - vUvM.x / L) * needles; if (!stem && (s > 1.0 || abs(f) > wd)) discard; if (vUvM.x > L) discard; { float d = length(vViewPosition); if (d < 5.0 && oH(vec3(gl_FragCoord.xy, 1.0)) > smoothstep(1.5, 5.0, d)) discard; } // never a branch in the camera's eye
  diffuseColor.rgb *= (0.62 + 0.75 * s * t + 0.30 * rd) * mix(1.0 - 0.45 * smoothstep(0.01, 0.05, abs(f)), 0.85, far) * (0.8 + 0.4 * n0); rRough = 0.8; }
if (vHurt > 0.01) { float s = smoothstep(0.9 - vHurt, 1.5 - vHurt, n0 * 0.6 + n1 * 0.5 + vHurt * 0.35); diffuseColor.rgb *= mix(1.0, 0.13, s); rRough = mix(rRough, 0.95, s); rMetal *= 1.0 - s; rEmit = rEmit * (1.0 - s * 0.9) + glowing; }
`;
const NORMAL = /* glsl */ `
if (code >= ${S.fur}) { normal = normalize(vNormal); vec3 V = normalize(vViewPosition), sun = (viewMatrix * vec4(uOddSun, 0.0)).xyz; float back = pow(max(dot(-V, sun), 0.0), 5.0), rim = pow(clamp(1.0 - abs(dot(normal, V)), 0.0, 1.0), 3.0); rEmit += diffuseColor.rgb * vCol.a * (vec3(3.6, 1.8, 0.8) * back * 0.55 * (0.3 + rim) + vec3(0.16, 0.20, 0.34) * rim * 0.8); }
if (dot(slope, slope) > 1e-6) { vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vUvM), s1 = dFdy(vUvM); vec3 a = cross(q1, normal), b = cross(normal, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y; float d = max(dot(T, T), dot(B, B)), k = d == 0.0 ? 0.0 : inversesqrt(d); normal = normalize(normal - (T * slope.x + B * slope.y) * k); }
`;
const AO = /* glsl */ `
{ float ao = vCol.a, nv = saturate(dot(geometryNormal, geometryViewDir)); reflectedLight.indirectDiffuse *= ao; reflectedLight.directDiffuse *= mix(0.6, 1.0, ao); reflectedLight.indirectSpecular *= clamp(pow(nv + ao, exp2(-16.0 * material.roughness - 1.0)) - 1.0 + ao, 0.0, 1.0); }
`;

const swap = (src: string, from: string, to: string): string => { if (src && !src.includes(from)) console.warn('[oddities] three changed, missing:', from); return src.replace(from, () => to); };
/** leafy: both sides, for hair, branches and canvas. */
export function makeSolid(rig: Rig, prints: THREE.Texture, leafy = false): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, side: leafy ? THREE.DoubleSide : THREE.FrontSide }), depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: leafy ? THREE.DoubleSide : THREE.FrontSide }); mat.customProgramCacheKey = () => 'oddSolid'; depth.customProgramCacheKey = () => 'oddSolidDepth';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, rig.uniforms, { tPrint: { value: prints }, uOddTime: ENV_UNIFORMS.uTime, uOddSun: ENV_UNIFORMS.uSunDir });
    s.vertexShader = swap(swap(swap(s.vertexShader, '#include <common>', '#include <common>\n' + VERT), '#include <beginnormal_vertex>', 'vec3 transformed = oddRest(position); vec3 objectNormal = rigN(rigN(normal, int(aRig.x + 0.5)), gCell.x > 254.5 ? 0 : int(gCell.x));'), '#include <begin_vertex>', 'vCol = aCol; vSrf = aSrf; vObj = position; vUvM = uv; vHurt = gCell.y;');
    s.fragmentShader = swap(swap(swap(swap(swap(swap(swap(s.fragmentShader, '#include <common>', '#include <common>\n' + FRAG), '#include <color_fragment>', COLOR), '#include <roughnessmap_fragment>', 'float roughnessFactor = rRough;'), '#include <metalnessmap_fragment>', 'float metalnessFactor = rMetal;'), '#include <normal_fragment_maps>', NORMAL), '#include <emissivemap_fragment>', 'totalEmissiveRadiance += rEmit;'), '#include <aomap_fragment>', AO);
  };
  depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, rig.uniforms, { uOddTime: ENV_UNIFORMS.uTime }); s.vertexShader = swap(swap(s.vertexShader, '#include <common>', `#include <common>\nuniform float uOddTime; attribute vec4 aSrf; attribute vec2 aRig;\n${RIG_GLSL}${NOISE3_GLSL}${VERT.slice(VERT.indexOf('vec2 gCell;'))}`), '#include <begin_vertex>', 'vec3 transformed = oddRest(position);'); };
  return { mat, depth };
}
