/** The two building programs (cells and kit) plus their shadow-pass twins. Everything else in this module is data for them. */
import * as THREE from 'three';
import '../env.ts';
import { SKY_GLSL } from '../env.ts';
import { CELL_FRAG_PARS, CELL_VERT_MAIN, CELL_VERT_PARS, NOISE_GLSL, STATE_GLSL } from './facadeGlsl.ts';
import { FACADE_MAIN } from './facadeMain.ts';

export type Uniforms = Record<string, { value: unknown }>;

/** Surface kinds of kit parts. */
export const KIND = {
  plain: 0, concrete: 1, metal: 2, sign: 3, corrugated: 4, light: 5, beacon: 6, lattice: 7, rail: 8, shingle: 9, awning: 10, louvre: 11, glass: 12, broken: 13, tank: 14, hazard: 15, wood: 16, solar: 17, box: 18, led: 19, rebar: 20, sheet: 21, stone: 22, brick: 23, glassroof: 24, plaster: 25,
} as const;
/** Kit instance flags. */
export const FLAG = { whenDead: 1, beacon: 2, free: 4, keep: 8 } as const;

const KIT_VERT_PARS = /* glsl */ `
${STATE_GLSL}
attribute vec3 kPos; attribute vec3 kScl; attribute vec4 kRot; attribute vec4 kCol; attribute uvec4 kInf; attribute vec4 aVk;
uniform highp sampler2D uStruct; uniform float uPx; uniform float uCull; uniform float uHalf;
varying vec3 vKp; varying vec3 vKn; varying vec4 vKc; flat varying vec4 vKi;
`;
const KIT_VERT_MAIN = /* glsl */ `
int kFlags = int(kInf.z), kSlot = 0; bool show = true;
if ((kFlags & 4) == 0) { ivec4 st = cellState(int(kInf.x)); kSlot = st.r; bool dead = st.r == SLOT_DEAD; show = (kFlags & 1) == 1 ? dead : !dead; if ((kFlags & 1) == 1) kSlot = 0; }
vec3 scl = kScl; float big = max(scl.x, max(scl.y, scl.z));
#ifndef RUD_DEPTH
float far_ = distance(cameraPosition, kPos) * uPx;
if ((kFlags & 2) != 0) scl = max(scl, vec3(far_ * 1.7)); else if ((kFlags & 8) == 0 && big < far_ * uCull) show = false;
#endif
vec3 bp = position, bn = normal;
if (uHalf > 0.5) { vec3 c = kPos, n = qrot(kRot, bn); slotXf(kSlot, c, n); if (dot(n, cameraPosition - c) < 0.0) flipBox(bp, bn); }
vec3 kp = bp * scl, wp = qrot(kRot, kp) + kPos, wn = qrot(kRot, normalize(bn / scl));
slotXf(kSlot, wp, wn); if (!show) wp = vec3(0.0, -9999.0, 0.0);
float kKind = aVk.w > 254.0 ? float(kInf.y) : aVk.w; int kSt = int(kInf.w >> 16);
vKp = kp; vKn = bn; vKc = vec4(kCol.rgb * aVk.rgb, kCol.a); vKi = vec4(kKind, float(kInf.w & 0xffffu), (kFlags & 4) != 0 ? 1e9 : texelFetch(uStruct, ivec2(3, kSt), 0).w, float(kFlags));
`;
const KIT_FRAG_PARS = /* glsl */ `
${NOISE_GLSL}
uniform sampler2D uSign; uniform sampler2D uWin; uniform float uT;
varying vec3 vKp; varying vec3 vKn; varying vec4 vKc; flat varying vec4 vKi; varying vec2 vKe;
struct KS { vec3 alb; vec3 emi; float rough; float metal; float ao; bool flatN; float env; } K;
bool kitCut(int kind, vec2 p, vec2 f) {
  if (kind == 7) { float s = max(min(vKe.x, vKe.y), 0.25), w = max(f.x, f.y) / s; vec2 q = p / s + 0.5; if (vKe.x > vKe.y) q = q.yx; float bar = max(max(lines(q.x, 0.09, w), lines(q.y, 0.05, w)), max(lines(q.x + q.y, 0.07, w * 1.4), lines(q.x - q.y, 0.07, w * 1.4))); return mix(bar, 1.0, smoothstep(0.25, 0.6, w)) < 0.5; }
  if (kind == 8) { float w = f.x / 0.13, rail = max(step(vKp.y, -0.44), step(0.46 - f.y, vKp.y)); return max(rail, w > 0.7 ? 0.0 : lines(p.x / 0.13, 0.13 + 0.3 * w, w)) < 0.5; }
  return false;
}
vec2 kitUv(vec3 n) { vec3 a = abs(n); return a.x > a.y && a.x > a.z ? vKp.zy * vec2(-sign(n.x), 1.0) : a.y > a.z ? vKp.xz : vKp.xy * vec2(sign(n.z), 1.0); }
`;
const KIT_FRAG_MAIN = /* glsl */ `
void kitShade() {
  int k = int(vKi.x + 0.5); vec2 p = kitUv(vKn), f = fwidth(vKp.xy) + fwidth(vKp.z); { vec3 d = fwidth(vKp), a = abs(vKn); f = a.x > a.y && a.x > a.z ? d.zy : a.y > a.z ? d.xz : d.xy; }
  float w = max(f.x, f.y), sd = vKi.y; vec4 n = texture(uNoise, p * 0.043 + sd * 0.137), m = texture(uNoise, p * 0.21 + sd * 0.071); vec3 base = vKc.rgb; bool up = vKn.y > 0.5;
  float t = uT - vKi.z, on = t < 0.0 ? 1.0 : t > 0.3 + 2.2 * fract(sd * 0.618) ? 0.0 : step(0.45, fract(sin(floor(t * 19.0) + sd) * 43758.5453));
  K.alb = base * (0.78 + 0.4 * n.r) * (0.88 + 0.24 * m.g); K.emi = vec3(0.0); K.rough = 0.85; K.metal = 0.0; K.ao = 1.0; K.flatN = false; K.env = 1.0;
  if (k == 2) { K.rough = 0.42; K.metal = 0.55; K.alb *= 1.0 - 0.35 * smoothstep(0.55, 0.9, m.r); }
  else if (k == 3) { // sign face from the atlas; sides are plain casing
    int s = int(sd); bool blade = s >= 64; vec2 cell = blade ? vec2(float(s - 64) * 0.0625, 0.75) : vec2(float(s % 4) * 0.25, float(s / 4) * 0.0625), ext = blade ? vec2(0.0625, 0.25) : vec2(0.25, 0.0625);
    K.alb = vec3(0.03); K.rough = 0.4; bool face = blade ? abs(vKn.x) > 0.5 || abs(vKn.z) > 0.5 : abs(vKn.z) > 0.5; 
    if (face) { vec2 q = clamp(p / vKe + 0.5, 0.004, 0.996); q.y = 1.0 - q.y; vec2 g = f / vKe; vec3 c = textureGrad(uSign, cell + q * ext, vec2(g.x * ext.x, 0.0), vec2(0.0, g.y * ext.y)).rgb; float buzz = fract(sd * 0.377) < 0.12 ? step(0.25, fract(sin(floor(uT * 11.0) + sd) * 43758.5)) : 1.0; K.emi = c * vKc.a * on * buzz; K.alb = c * 0.4 + 0.01; }
  }
  else if (k == 4) { float c = pulse(p.x / 0.3, 0.1, 0.5, f.x / 0.3); K.alb *= 0.7 + 0.45 * c; K.rough = 0.5; K.metal = 0.25; }
  else if (k == 5) { K.alb = vec3(0.05); K.emi = base * vKc.a * on; }
  else if (k == 6) { float b = smoothstep(0.55, 0.9, sin(uT * 2.6 + sd)); K.alb = vec3(0.05); K.emi = base * vKc.a * (0.06 + b) * on; }
  else if (k == 7) { K.rough = 0.55; K.metal = 0.2; if (kitCut(7, p, f)) discard; }
  else if (k == 8) { K.rough = 0.4; K.metal = 0.4; if (up || vKn.y < -0.5) discard; if (kitCut(8, p, f)) discard; }
  else if (k == 9) { vec2 b = vec2(p.x / 0.32, p.y / 0.26), g = f / vec2(0.32, 0.26); b.x += 0.5 * mod(floor(b.y), 2.0); K.alb = base * (0.8 + 0.4 * textureGrad(uNoise, (floor(b) + 0.5) / 256.0, vec2(g.x, 0.0) / 256.0, vec2(0.0, g.y) / 256.0).a) * (0.8 + 0.3 * n.r) * (1.0 - 0.45 * pulse(b.y, 0.0, 0.14, g.y)) * (1.0 - 0.3 * lines(b.x, 0.04, g.x)); K.rough = 0.95; }
  else if (k == 10) { float s = pulse(p.x / 0.7, 0.0, 0.5, f.x / 0.7); K.alb = mix(base, vec3(0.78, 0.75, 0.68), s) * (0.8 + 0.3 * n.r); K.emi = K.alb * vec3(1.0, 0.7, 0.42) * 0.16 * on; }
  else if (k == 11) { // AC units: louvred flanks, fans on top
    float lv = pulse(p.y / 0.13, 0.0, 0.55, f.y / 0.13); if (up) { vec2 c = (fract(p / 1.5 + 0.5) - 0.5) * 1.5; float r = length(c), a = atan(c.y, c.x) + uT * 9.0 * on; float fan = span(r, 0.12, 0.62, w) * mix(pulse(a / 1.2566, 0.0, 0.5, w / max(r, 0.1) / 1.2566), 0.5, 0.35); K.alb = mix(K.alb, vec3(0.02), span(r, -1.0, 0.66, w)); K.alb = mix(K.alb, vec3(0.18), fan); K.alb = mix(K.alb, base * 0.6, lines(r / 0.16, 0.08, w / 0.16) * step(r, 0.66)); } else K.alb *= 0.45 + 0.65 * lv; K.rough = 0.5; K.metal = 0.3; }
  else if (k == 12 || k == 24) { // tinted glass: balcony fronts, glazed roofs
    vec3 v = normalize(vViewPosition), nn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); float c1 = 1.0 - abs(dot(v, nn)); vec3 r = (vec4(reflect(-v, nn), 0.0) * viewMatrix).xyz; float F = 0.08 + 0.92 * c1 * c1 * c1 * c1;
    float fr = k == 24 ? max(lines(p.x / 1.0, 0.035, f.x), lines(p.y / 1.4, 0.03, f.y / 1.4)) : max(1.0 - span(p.y, -1.0, 0.46, f.y), 0.5 * lines(p.x / 1.3, 0.025, f.x / 1.3)); K.alb = mix(base * 0.05, vec3(0.7), fr * 0.8); K.emi = (rudSky(normalize(vec3(r.x, abs(r.y) + 0.02, r.z))) * F + (k == 24 ? vec3(0.95, 0.50, 0.42) * 0.30 * on * (0.5 + n.r) : base * vec3(0.05, 0.05, 0.06))) * (1.0 - fr); K.rough = 0.12; K.env = fr; }
  else if (k == 13 || k == 22) { K.alb = base * mix(vec3(0.40, 0.38, 0.35), vec3(0.95, 0.92, 0.86), smoothstep(0.05, 0.75, texture(uNoise, p * 0.9 + sd * 0.071).b) * 0.22 + 0.55 * m.g) * (0.45 + 0.8 * n.r); K.flatN = k == 13; K.rough = 0.96; K.alb *= mix(1.0, 0.25, smoothstep(0.55, 0.85, n.r) * (k == 13 ? 1.0 : 0.2)); if (k == 22) K.alb = base * (0.7 + 0.35 * n.r) * (0.88 + 0.2 * m.r) * (1.0 - 0.35 * lines(p.x / 1.48, 0.008, f.x / 1.48)); }
  else if (k == 14) { // storage tank shell: welded courses, rust, a safety stripe
    float ang = atan(vKp.z, vKp.x), R = length(vKp.xz), y = vKp.y; vec2 q = vec2(ang * R, y); float sm = lines(y / 2.4, 0.006, fwidth(y) / 2.4) + lines(ang * 2.5465 + 0.5 * mod(floor(y / 2.4), 2.0), 0.003, 0.01); vec4 s = texture(uNoise, vec2(ang * 2.0 + sd * 0.37, y * 0.012)), b = texture(uNoise, vec2(ang * 0.5, y * 0.05) + sd);
    if (up) { K.alb = base * (0.7 + 0.35 * n.r) * (1.0 - 0.3 * lines(atan(vKp.z, vKp.x) * 2.5, 0.012, 0.02)); } else { K.alb = base * (0.80 + 0.2 * n.r) * (1.0 - 0.32 * min(sm, 1.0)); K.alb = mix(K.alb, vec3(0.24, 0.10, 0.04), smoothstep(0.62, 1.0, s.g * 0.5 + b.r * 0.5) * 0.5 * (0.3 + 0.7 * fract(y / 2.4 + 0.5))); float top = vKc.a * 0.5; K.alb = mix(K.alb, vec3(0.55, 0.06, 0.03), span(y, top - 2.4, top - 1.0, fwidth(y)) * step(9.0, vKc.a)); K.alb *= mix(0.55, 1.0, smoothstep(-top, -top + 2.5, y)); }
    K.rough = 0.5; K.metal = 0.2; }
  else if (k == 15) { K.alb = mix(vec3(0.02), vec3(0.72, 0.50, 0.03), pulse((p.x + p.y) / 0.9, 0.0, 0.5, (f.x + f.y) / 0.9)) * (0.7 + 0.4 * n.r); }
  else if (k == 16) { float ang = atan(vKp.z, vKp.x); K.alb = base * (0.55 + 0.6 * texture(uNoise, vec2(floor(ang * 9.0) * 0.071, vKp.y * 0.02 + sd)).g) * (1.0 - 0.5 * lines(ang * 9.0, 0.06, fwidth(ang) * 9.0 > 1.0 ? 0.2 : fwidth(ang) * 9.0)); float hoop = lines(vKp.y / 0.75, 0.05, f.y / 0.75) * (1.0 - step(0.5, abs(vKn.y))); K.alb = mix(K.alb, vec3(0.16), hoop); }
  else if (k == 17) { K.alb = mix(vec3(0.012, 0.02, 0.055), vec3(0.35), max(lines(p.x / 1.0, 0.02, f.x), lines(p.y / 1.65, 0.015, f.y / 1.65))); K.rough = 0.12; vec3 v = normalize(vViewPosition), r = (vec4(reflect(-v, normalize(vNormal)), 0.0) * viewMatrix).xyz; float c1 = 1.0 - clamp(dot(v, normalize(vNormal)), 0.0, 1.0); K.emi = rudSky(normalize(vec3(r.x, abs(r.y) + 0.02, r.z))) * (0.06 + 0.9 * pow(c1, 4.0)) * step(0.2, vKn.y); K.env = 0.2; }
  else if (k == 18) { // freight container
    bool end = abs(vKn.x) > 0.5; float per = 0.28, x = p.x / per, g = f.x / per, hi = pulse(x, 0.0, 0.4, g), e1 = pulse(x, 0.40, 0.55, g), e2 = pulse(x, 0.85, 1.0, g), amp = end ? 0.25 : 1.0; K.alb = base * (0.72 + 0.45 * n.r) * (1.0 + amp * (0.12 * hi + 0.30 * e2 - 0.38 * e1)); K.alb = mix(K.alb, vec3(0.17, 0.07, 0.03), smoothstep(0.62, 0.85, texture(uNoise, vec2(p.x * 0.2, p.y * 0.03) + sd * 0.3).r) * 0.7);
    vec3 e = vKc.a * 0.5 - abs(vec3(vKp.y, 0.0, 0.0)); K.alb *= 1.0 - 0.65 * (1.0 - smoothstep(0.03, 0.06 + w, e.x)); K.rough = 0.55; K.metal = 0.15; }
  else if (k == 19) { vec2 g = p * vec2(0.13, 0.2) + uT * 0.05 + sd; float q = floor(uT * 0.3 + sd); vec3 c1 = 0.5 + 0.5 * cos(6.283 * (fract(q * 0.37) + vec3(0.0, 0.33, 0.67))), c2 = 0.5 + 0.5 * cos(6.283 * (fract(q * 0.61) + vec3(0.1, 0.4, 0.7))); K.alb = vec3(0.02); K.emi = mix(c1, c2, smoothstep(0.45, 0.55, fract(g.x + g.y * 1.5))) * vKc.a * on * (0.8 + 0.4 * pulse(p.x * 7.0, 0.1, 0.9, f.x * 7.0)); }
  else if (k == 20) { K.alb = mix(vec3(0.10, 0.045, 0.02), vec3(0.05), n.r); K.rough = 0.7; K.metal = 0.4; }
  else if (k == 21) { float c = pulse(p.x / 0.3, 0.1, 0.5, f.x / 0.3); K.alb = base * (0.55 + 0.5 * c) * (0.5 + 0.7 * n.r); K.alb = mix(K.alb, vec3(0.05), smoothstep(0.4, 0.7, m.r) * 0.6); K.rough = 0.55; K.metal = 0.35; K.flatN = true; }
  else if (k == 23) { vec2 b = vec2(p.x / 0.25, p.y / 0.085), g = f / vec2(0.25, 0.085); b.x += 0.5 * mod(floor(b.y), 2.0); float fc = pulse(b.x, 0.05, 1.0, g.x) * pulse(b.y, 0.15, 1.0, g.y); K.alb = mix(vec3(0.3), base * (0.7 + 0.6 * textureGrad(uNoise, (floor(b) + 0.5) / 256.0, vec2(g.x, 0.0) / 256.0, vec2(0.0, g.y) / 256.0).a), fc) * (0.7 + 0.5 * n.r); }
  else if (k == 25) { K.alb = base * (0.8 + 0.3 * n.r); K.flatN = true; K.alb *= mix(1.0, 0.2, smoothstep(0.5, 0.8, m.r)); }
}
`;

const depthLayer = (vertPars: string, vertMain: string, u: Uniforms, key: string, cut: string): THREE.MeshDepthMaterial => {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.defines = { RUD_DEPTH: 1 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('void main() {', `${vertPars}\nvoid main() {`).replace('#include <begin_vertex>', `${vertMain}\nvec3 transformed = wp;`);
    if (cut) s.fragmentShader = s.fragmentShader.replace('void main() {', `${KIT_FRAG_PARS}\nvoid main() {`).replace('#include <clipping_planes_fragment>', cut);
  };
  m.customProgramCacheKey = () => `rud-${key}-depth`;
  return m;
};

const litShader = (s: { vertexShader: string; fragmentShader: string }, vp: string, vm: string, fp: string, fm: string, call: string, sf: string, nrm: string) => {
  s.vertexShader = s.vertexShader.replace('void main() {', `${vp}\nvoid main() {`)
    .replace('#include <beginnormal_vertex>', `${vm}\nvec3 objectNormal = wn;`).replace('#include <begin_vertex>', 'vec3 transformed = wp;');
  s.fragmentShader = s.fragmentShader.replace('void main() {', `${SKY_GLSL}\n${fp}\n${fm}\nvoid main() {`)
    .replace('#include <map_fragment>', call).replace('#include <color_fragment>', `diffuseColor.rgb = clamp(${sf}.alb, 0.0, 1.0);`)
    .replace('#include <roughnessmap_fragment>', `float roughnessFactor = ${sf}.rough;`).replace('#include <metalnessmap_fragment>', `float metalnessFactor = ${sf}.metal;`)
    .replace('#include <normal_fragment_maps>', nrm).replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += ${sf}.emi;`)
    .replace('#include <lights_fragment_end>', `#if defined( RE_IndirectSpecular )\nradiance *= ${sf}.env;\n#endif\n#include <lights_fragment_end>`);
};

export function makeCellMaterial(u: Uniforms, low: boolean): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const setLow = (l: boolean) => { mat.defines = { STANDARD: '', ...(l ? { RUD_LOW: 1 } : {}) }; };
  setLow(low); mat.userData.setLow = setLow;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    litShader(s, CELL_VERT_PARS, CELL_VERT_MAIN, CELL_FRAG_PARS, FACADE_MAIN, 'rudShade();', 'S', /* glsl */ `
      { vec3 T = mat3(viewMatrix) * gFrame[0], B = mat3(viewMatrix) * gFrame[1], N = mat3(viewMatrix) * gFrame[2];
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), geo = normalize(cross(px, py));
        if (gStyle == 8 && gFace == 2 || gStyle == 16 || uChunk > 0.5 || !gl_FrontFacing) N = geo;
        normal = normalize(T * S.n.x + B * S.n.y + N * S.n.z);
        float hx = dFdx(S.h), hy = dFdy(S.h), k = gNear * 0.8; vec3 r1 = cross(py, N), r2 = cross(N, px); float det = dot(px, r1);
        vec3 g = sign(det) * (hx * r1 + hy * r2) * k; float gl = length(g), mx = abs(det) * 1.2; if (gl > mx) g *= mx / gl;
        normal = normalize(abs(det) * normal - g); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= S.ao; reflectedLight.directDiffuse *= S.sun;');
  };
  mat.customProgramCacheKey = () => 'rud-cells';
  return { mat, depth: depthLayer(CELL_VERT_PARS, CELL_VERT_MAIN, u, 'cells', '') };
}

export function makeKitMaterial(u: Uniforms): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const pars = KIT_VERT_PARS + 'varying vec2 vKe;\n', main = KIT_VERT_MAIN + 'vKe = abs(bn.x) > 0.5 ? scl.zy : abs(bn.y) > 0.5 ? scl.xz : scl.xy;\n';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    litShader(s, pars, main, KIT_FRAG_PARS, KIT_FRAG_MAIN, 'kitShade();', 'K',
      'if (K.flatN) normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));');
    s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= K.ao;').replace('#include <emissivemap_fragment>', '')
      .replace('totalEmissiveRadiance += K.emi;', 'totalEmissiveRadiance += K.emi; { vec3 wn = (vec4(normal, 0.0) * viewMatrix).xyz; totalEmissiveRadiance += diffuseColor.rgb * rudSky(normalize(wn + vec3(0.0, 0.42, 0.0))) * 0.34; }');
  };
  mat.customProgramCacheKey = () => 'rud-kit';
  return { mat, depth: depthLayer(pars, main, u, 'kit', 'if (int(vKi.x + 0.5) == 7 && kitCut(7, kitUv(vKn), vec2(0.05))) discard;') };
}
