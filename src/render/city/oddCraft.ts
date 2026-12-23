/** The things in the sky: three saucers and five mints. Where they are comes from visitorAt(); how they lean, smear, shine and come apart is decided here. */
import * as THREE from 'three';
import { CITY, SIM_DT, WATER_Y } from '../../config.ts';
import { groundHeight } from '../../sim/ground.ts';
import { hash2 } from '../../sim/rng.ts';
import { visitorAt } from '../../sim/visitors.ts';
import type { CityLayout, Quality, SimEvent, VisitorDef } from '../../types.ts';
import { ENV_UNIFORMS, SKY_GLSL } from '../env.ts';
import type { FrameCtx } from '../module.ts';
import { Geo } from './oddGeo.ts';
import { K, type Beams, type Pulse, type Sprites } from './oddGlow.ts';
import { NOISE3_GLSL } from './oddSolid.ts';

const VIOLET = [0.72, 0.58, 1] as const, TEAL = [0.45, 1, 0.92] as const;
/** What a patch of craft is: see MATTER. */
const C = { hull: 0, eye: 1, ring: 2, rim: 3, mint: 4, dark: 5 } as const;

/** Points of a smooth curve through the given ones. */
const bend = (p: [number, number][], n: number): [number, number][] => new THREE.SplineCurve(p.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(n).map((v) => [Math.max(0, v.x), v.y]);

/** 18 m across, 2.8 m thick. Two shells with a dark slot between them; the rim turns in the slot. */
function saucer(detail: number): THREE.BufferGeometry {
  const g = new Geo(detail), seg = 58, k = (n: number) => g.seg(n, 3), as = (code: number) => g.as(1, 1, 1, 0.5, 1, code);
  as(C.eye).lathe(bend([[0, -1.2], [0.7, -1.17], [1.3, -1.05], [1.75, -0.82]], k(8)), 40);
  as(C.dark).lathe(bend([[1.72, -0.76], [1.9, -1.02], [2.15, -1.2], [2.55, -1.24], [2.86, -1.16]], k(7)), 48); g.lathe([[2.86, -1.16], [2.96, -0.86]], 48);
  as(C.ring).lathe([[2.96, -0.86], [3.66, -0.82]], 56); as(C.dark).lathe([[3.66, -0.82], [3.76, -1.1]], 56);
  as(C.hull).lathe(bend([[3.76, -1.1], [4.3, -1.05], [5.5, -0.8], [6.8, -0.48], [7.6, -0.27], [7.96, -0.14]], k(9)), seg); as(C.dark).lathe([[7.96, -0.14], [6.7, -0.06]], seg);
  as(C.dark).lathe([[6.7, 0.07], [7.96, 0.17]], seg); as(C.hull).lathe(bend([[7.96, 0.17], [7.7, 0.29], [6.6, 0.45], [5.0, 0.68], [3.6, 1.0], [2.5, 1.32], [1.4, 1.53], [0.6, 1.6], [0, 1.61]], k(16)), seg);
  as(C.rim); g.on(1, () => g.lathe(bend([[7.0, -0.05], [8.2, -0.125], [8.75, -0.085], [9, 0], [8.75, 0.085], [8.2, 0.125], [7.0, 0.05]], k(14)), seg));
  return g.build();
}
/** 13 m of nothing in particular. */
function mint(detail: number): THREE.BufferGeometry {
  const g = new Geo(detail), p: [number, number][] = [], n = g.seg(30, 12); for (let i = 0; i <= n; i++) { const a = (i / n - 0.5) * Math.PI, y = Math.sin(a); p.push([2.75 * Math.cos(a) ** 0.9, 6.5 * Math.sign(y) * Math.abs(y) ** 0.78]); } // neither a pill nor an egg
  p[0][0] = p[n][0] = 0; g.as(1, 1, 1, 0.4, 0, C.mint).in(0, 0, 0, 0, Math.PI / 2, 0, () => g.lathe(p, 34)); return g.build();
}

const LIGHT = /* glsl */ `${SKY_GLSL}${NOISE3_GLSL} uniform vec3 uSunColor; uniform float uTime;
vec3 around(vec3 d, float ro) { vec3 up = rudSky(normalize(vec3(d.x, max(d.y, 0.0) + ro * 0.12, d.z))), g = mix(vec3(0.032, 0.027, 0.034), vec3(0.085, 0.052, 0.036), dot(normalize(d.xz + 1e-5), normalize(RUD_SUN.xz)) * 0.5 + 0.5) + vec3(0.10, 0.058, 0.028) * exp(-abs(d.y) * 10.0); return mix(g, up, smoothstep(-0.05 - ro * 0.4, 0.05 + ro * 0.4, d.y)); }
vec3 bounce(vec3 N) { float s = dot(N, normalize(vec3(RUD_SUN.x, 0.0, RUD_SUN.z))) * 0.5 + 0.5; return mix(vec3(0.050, 0.042, 0.048), mix(vec3(0.10, 0.12, 0.24), vec3(0.40, 0.20, 0.15), s * s * s), smoothstep(-0.75, 0.55, N.y)) * 1.9; }
vec3 sugar(vec3 N, vec3 V, float gloss) { // smooth white shell: light goes in a little way and comes out softer
  float l = dot(N, RUD_SUN), w = clamp((l + 0.35) / 1.35, 0.0, 1.0); vec3 c = vec3(0.90, 0.915, 0.93) * (bounce(N) * 1.15 + uSunColor * 0.33 * w * w * mix(vec3(1.0), vec3(1.0, 0.72, 0.62), smoothstep(0.35, 0.0, l) * 0.6)); float F = 0.04 + 0.96 * pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 5.0); vec3 R = reflect(-V, N), H = normalize(V + RUD_SUN);
  return c * (1.0 - F * gloss) + (around(R, 0.25) * F + uSunColor * (0.05 * pow(max(dot(N, H), 0.0), 220.0) * 14.0 + 0.02 * pow(max(dot(N, H), 0.0), 30.0)) * step(0.0, l)) * gloss;
}`;

const CRAFT_VS = /* glsl */ `
attribute vec4 aSrf; attribute vec2 aRig; attribute vec4 iP, iQ, iV, iS; uniform float uTime; varying vec3 vN, vW, vO; varying vec4 vI; varying vec3 vT; flat varying int vCode;
vec3 turn(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() { // iP = position, scale. iQ = attitude. iV = smear (metres it moved while the shutter was open). iS = seed, hover, shiver, unused
  vCode = int(aSrf.z * 255.0 + 0.5); vI = iS; float a = vCode == ${C.mint} ? 0.0 : (aRig.x > 0.5 ? -0.62 : 0.23) * uTime + iS.x * 6.0, c = cos(a), s = sin(a); mat3 M = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); vO = position; vec3 p = M * position, n = M * normal;
  p *= 1.0 + vec3(1.0, -1.6, 1.0) * iS.z * 0.06; vT = turn(M * normalize(vec3(position.z, 0.0, -position.x) + 1e-5), iQ); vN = turn(n, iQ); vec3 o = turn(p * iP.w, iQ); float l = length(iV.xyz); if (l > 0.01) o -= iV.xyz * smoothstep(1.0, -1.0, dot(o, iV.xyz) / (l * 9.0));
  vW = iP.xyz + o; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const CRAFT_FS = /* glsl */ `${LIGHT}
varying vec3 vN, vW, vO; varying vec4 vI; varying vec3 vT; flat varying int vCode;
float hair(float x, float w, float f) { return clamp((w - abs(x)) / max(f, 1e-4) + 0.5, 0.0, 1.0); }
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW), T = normalize(vT), B = cross(N, T), c; float r = length(vO.xz), a = atan(vO.x, vO.z), fr = fwidth(r), breath = 0.82 + 0.18 * sin(uTime * 1.7 + vI.x * 20.0); if (dot(N, V) < 0.0) N = -N; vec3 lamp = vec3(${VIOLET.join()});
  if (vCode == ${C.mint}) { N = normalize(N + (vec3(oN(vO * 1.1), oN(vO * 1.1 + 5.0), oN(vO * 1.1 + 9.0)) - 0.5) * 0.030); c = sugar(N, V, 0.9); c += vec3(0.5, 0.95, 0.9) * 0.035 * pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 2.5); }
  else if (vCode == ${C.eye}) { // the lens underneath: petals of light behind thick glass
    float q = r / 1.75, pet = 0.5 + 0.5 * cos(a * 9.0 + q * 5.0 - uTime * 0.5), core = exp(-q * q * 5.0); c = lamp * (0.35 + 1.0 * vI.y) * (core * 26.0 + 7.0 * pow(pet, 3.0) * (1.0 - q) * q * 3.0 + 0.9) * breath; c += around(reflect(-V, N), 0.02) * 0.5; }
  else if (vCode == ${C.ring}) { float s = a * 24.0 / 6.28318, f = fract(s) - 0.5, id = floor(s), run = 0.5 + 0.5 * sin(id * 0.7854 - uTime * 5.0); c = mix(vec3(1.0, 0.95, 1.0), lamp, 0.55) * (4.0 + 17.0 * mix(0.45, run, 0.6)) * hair(f, 0.44, fwidth(s)) * (0.45 + 0.75 * vI.y) + 0.02; }
  else {
    bool rim = vCode == ${C.rim}, dark = vCode == ${C.dark}; float up = sign(vO.y), F0 = 0.42, seam = 0.0, glow = 0.0, jit = 0.0;
    float br = clamp(1.4 - fr * 26.0, 0.0, 1.0); jit = (oN(vec3(r * 46.0, 1.0, up)) - 0.5) * br + (oN(vec3(r * 9.0, 4.0, a * 0.6)) - 0.5) * 0.6; F0 *= 0.86 + 0.34 * oN(vec3(r * 21.0, a * 1.5, up));
    if (!rim && !dark) { // spiral plates, like a shell, and three hairline rings
      float sp = a / 6.28318 * 11.0 + log(max(r, 0.4)) * 2.6 * up, f = fract(sp) - 0.5, wM = 6.28318 * r / 11.0, on = smoothstep(1.55, 1.75, r); seam = hair(f * wM, 0.020, fwidth(vO.x) + fwidth(vO.z)) * on; float g = abs(r - 5.6), g2 = abs(r - 1.62), g3 = abs(r - 7.35); seam = max(seam, max(hair(g, 0.018, fr), max(hair(g2, 0.022, fr), hair(g3, 0.014, fr))));
      float plate = floor(sp + 0.5); F0 *= 0.70 + 0.55 * oH(vec3(plate, up, step(5.6, r))) * on; jit += (oH(vec3(plate, up, 4.0)) - 0.5) * 1.6 * on; float dots = step(0.5, fract(r * 3.1)) * hair(f * wM - 0.11, 0.028, fr + 0.004) * smoothstep(5.75, 5.9, r) * smoothstep(7.2, 7.0, r); glow = dots * (0.4 + 0.6 * sin(uTime * 2.0 - r * 2.5 + plate) ) * clamp(1.5 - fr * 14.0, 0.0, 1.0); }
    if (rim) { float s = a * 48.0 / 6.28318, f = fract(s) - 0.5; float slot = hair(f - (r - 8.3) * 0.5, 0.12, fwidth(s)) * smoothstep(7.98, 8.04, r) * smoothstep(8.62, 8.56, r); glow = slot * (0.10 + 0.55 * smoothstep(0.1, 1.0, sin(a * 3.0 + uTime * 3.0)) + 0.25 * oH(vec3(floor(s), vI.x * 50.0, 1.0))); seam = slot * 0.8; }
    if (dark) { F0 = 0.07; }
    float sun = 0.0; vec3 L = vec3(0.0); float wd = dark ? 0.05 : 0.42; for (int i = -3; i <= 3; i++) { float x = float(i) / 3.0; vec3 n = normalize(N + B * (x * wd + jit * 0.10) + T * jit * 0.02); L += around(reflect(-V, n), 0.10) * (1.0 - 0.7 * x * x); } L /= 4.4; // turned metal: every groove mirrors, so the highlight smears across the grooves
    vec3 H = normalize(V + RUD_SUN); float ht = dot(H, T), hb = dot(H, B) + jit * 0.10, hn = max(dot(H, N), 0.05); sun = exp(-(ht * ht / 0.0022 + hb * hb / 0.060) / (hn * hn)) * step(0.0, dot(N, RUD_SUN)) * (0.6 + 0.8 * oN(vec3(r * 46.0, 7.0, up)));
    float F = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 5.0); vec3 f0 = F0 * mix(vec3(0.94, 0.95, 1.06), vec3(1.06, 0.94, 1.08), oN(vO * 0.5)); L = mix(L, vec3(dot(L, vec3(0.3, 0.5, 0.2))), 0.62) * 0.9 + bounce(N) * 0.20; c = L * mix(f0, vec3(1.0), F * 0.7) * (1.0 - seam * 0.9) + uSunColor * sun * f0 * 1.5 * (1.0 - seam);
    if (vO.y < 0.0) { float d = r - 3.3; c += lamp * (0.4 + vI.y) * breath * (0.75 / (1.0 + d * d * 3.0) * F0 * 3.0 + 0.10 * exp(-abs(d) * 0.8)) * smoothstep(9.0, 4.0, r); } if (dark && !rim) { float slotLight = smoothstep(6.6, 7.0, r) * smoothstep(8.0, 7.4, r); c += lamp * slotLight * 2.6 * (0.5 + vI.y) * (0.7 + 0.3 * sin(a * 6.0 - uTime * 2.0)); }
    c += lamp * glow * (rim ? 7.0 : 3.5) * (0.35 + 0.9 * vI.y);
  }
  gl_FragColor = vec4(rudFog(c, vW, cameraPosition, 1.0), 1.0);
}`;

/** Pieces per wreck, and how many wrecks can be in the air at once. */
const WRECKS = 8;
const PIECE_VS = /* glsl */ `
attribute vec4 iO, iR; uniform vec4 uAt[${WRECKS}], uGo[${WRECKS}]; uniform float uTime; uniform vec2 uFloor[${WRECKS}]; varying vec3 vN, vW; varying float vKind, vHot; varying vec2 vRnd;
vec3 spin(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
void main() { // iO = place in the craft, wreck. iR = random. uAt = where and when. uGo = velocity, kind (0 saucer, 1 mint)
  int w = int(iO.w); vec4 at = uAt[w], go = uGo[w]; float t = uTime - at.w, kind = go.w; vKind = kind; vRnd = iR.xy; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vHot = 0.0; vN = vec3(0.0); vW = vec3(0.0); if (t < 0.0 || t > 9.0) return;
  float suck = kind > 0.5 ? 0.02 : 0.16, s = max(t - suck, 0.0), size = mix(0.5 + 2.7 * iR.x * iR.x * iR.x, 0.18 + 0.75 * iR.x * iR.x, kind); vec3 o = iO.xyz * mix(vec3(1.0), vec3(0.30, 0.9, 0.36), kind); vec3 dir = normalize(o * vec3(1.0, 2.2, 1.0) + (iR.xyz - 0.5) * 6.0 + 1e-3), p;
  float in_ = min(t / suck, 1.0), sp = mix(26.0 + 95.0 * iR.y * iR.y, 18.0 + 42.0 * iR.y, kind), drag = mix(1.25, 2.1, kind) * (0.7 + 0.8 * iR.z), d = (1.0 - exp(-drag * s)) / drag; p = at.xyz + o * mix(1.0, 0.12, in_ * in_) + dir * sp * d + go.xyz * 0.16 * (1.0 - exp(-0.9 * s)) / 0.9;
  float vt = mix(13.0, 8.0, kind) * (0.55 + 0.7 * iR.w), k = 9.8 / vt; p.y -= vt * (s - (1.0 - exp(-k * s)) / k); p.xz += vec2(sin(s * 2.1 + iR.x * 20.0), cos(s * 1.7 + iR.z * 20.0)) * min(s, 2.0) * 0.8; bool down = p.y < uFloor[w].x + 0.1; p.y = max(p.y, uFloor[w].x + 0.1);
  vec3 axis = normalize(iR.wzx - 0.5 + 1e-3); float a = (4.0 + 16.0 * iR.w) * (1.0 - exp(-0.35 * s)) / 0.35; size *= smoothstep(8.6, 5.6, s + iR.z * 2.0) * smoothstep(0.0, 0.05, t); vec3 q = position * vec3(1.0, 1.0, 0.55 + iR.y) * size; if (down) a = floor(a / 3.14159) * 3.14159;
  vN = spin(normal, axis, a); vW = p + spin(q, axis, a); vHot = exp(-s * 1.1); vec4 mv = viewMatrix * vec4(vW, 1.0); gl_Position = projectionMatrix * mv;
}`;
const PIECE_FS = /* glsl */ `${LIGHT}
varying vec3 vN, vW; varying float vKind, vHot; varying vec2 vRnd;
void main() { vec3 N = normalize(vN), V = normalize(cameraPosition - vW), c; if (dot(N, V) < 0.0) N = -N;
  if (vKind > 0.5) c = sugar(N, V, 0.15) * 1.05 + vec3(0.4, 1.0, 0.92) * vHot * 0.7;
  else { vec3 R = reflect(-V, N); float g = max(dot(R, RUD_SUN), 0.0), f = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 3.0); vec3 film = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + vRnd.x + f * 0.9)); c = around(R, 0.05) * mix(vec3(0.55), film, 0.35) * 1.1 + uSunColor * (pow(g, 60.0) * 9.0 + pow(g, 12.0) * 0.5) + vec3(${VIOLET.join()}) * (vHot * vHot * vHot * 3.0 + 0.03 + 1.4 * smoothstep(0.92, 1.0, sin(uTime * (3.0 + 5.0 * vRnd.x) + vRnd.y * 40.0))); }
  gl_FragColor = vec4(rudFog(c, vW, cameraPosition, 1.0), 1.0);
}`;
/** A bent splinter, thick enough to catch the light on its edge. */
function splinter(): THREE.BufferGeometry {
  const P = [[-1, 0, -0.6], [-0.2, 0.16, -1], [1, -0.05, -0.35], [0.7, 0, 0.8], [-0.4, 0.14, 0.95]], pos: number[] = [], nor: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), tri = (x: number[], y: number[], z: number[]) => { a.set(y[0] - x[0], y[1] - x[1], y[2] - x[2]); b.set(z[0] - x[0], z[1] - x[1], z[2] - x[2]); a.cross(b).normalize(); for (const q of [x, y, z]) { pos.push(...q); nor.push(a.x, a.y, a.z); } };
  const top = P.map(([x, y, z]) => [x * 0.5, y + 0.03, z * 0.5]), low = P.map(([x, y, z]) => [x * 0.5, y - 0.03, z * 0.5]), n = P.length; for (let i = 1; i < n - 1; i++) { tri(top[0], top[i + 1], top[i]); tri(low[0], low[i], low[i + 1]); } for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(top[i], top[j], low[j]); tri(top[i], low[j], low[i]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}

interface Flier { def: VisitorDef; pos: [number, number, number]; vel: THREE.Vector3; speed: number; hover: number; /** The hover light: follows `hover`, but swells and fades, for the stops last a fifth of a second. */ lit: number; gone: number }
interface Pop { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; mint: boolean; id: number }

class Fleet {
  readonly mesh: THREE.Mesh; readonly a: Float32Array[]; private attr: THREE.InstancedBufferAttribute[]; private g = new THREE.InstancedBufferGeometry(); n = 0;
  constructor(geo: THREE.BufferGeometry, cap: number, mat: THREE.Material, name: string) {
    for (const k of ['position', 'normal', 'aSrf', 'aRig']) this.g.setAttribute(k, geo.getAttribute(k)); this.g.setIndex(geo.index); this.attr = ['iP', 'iQ', 'iV', 'iS'].map((k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute(k, a); return a; }); this.a = this.attr.map((a) => a.array as Float32Array);
    this.mesh = new THREE.Mesh(this.g, mat); this.mesh.name = name; this.mesh.frustumCulled = false; this.g.instanceCount = 0;
  }
  end(): void { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) for (const a of this.attr) a.needsUpdate = true; this.n = 0; }
}

export interface Craft { object: THREE.Group; fliers: readonly Flier[]; update(f: FrameCtx): void; hit(e: Extract<SimEvent, { t: 'visitor' }>, now: number): void; reset(): void }

export function makeCraft(layout: CityLayout, quality: Quality, sprites: Sprites, beams: Beams, pulse: Pulse): Craft {
  const object = new THREE.Group(), list = layout.visitors ?? [], detail = quality.tier === 'low' ? 0.5 : quality.tier === 'medium' ? 0.75 : 1; object.name = 'odd-craft';
  const mat = new THREE.ShaderMaterial({ vertexShader: CRAFT_VS, fragmentShader: CRAFT_FS, uniforms: { ...ENV_UNIFORMS }, side: THREE.DoubleSide }), count = (t: string) => Math.max(1, list.filter((v) => v.type === t).length);
  const saucers = new Fleet(saucer(detail), count('ufo'), mat, 'odd-saucers'), mints = new Fleet(mint(detail), count('mint'), mat, 'odd-mints'); object.add(saucers.mesh, mints.mesh);
  const at = Array.from({ length: WRECKS }, () => new THREE.Vector4(0, 0, 0, -99)), go = Array.from({ length: WRECKS }, () => new THREE.Vector4()), floors = Array.from({ length: WRECKS }, () => new THREE.Vector2()), pg = new THREE.InstancedBufferGeometry(), sg = splinter(); pg.setAttribute('position', sg.getAttribute('position')); pg.setAttribute('normal', sg.getAttribute('normal'));
  const PIECES = quality.tier === 'low' ? 64 : 120;
  const O = new Float32Array(PIECES * WRECKS * 4), R = new Float32Array(PIECES * WRECKS * 4); for (let i = 0; i < PIECES * WRECKS; i++) { const a = hash2(i, 61) * 6.283, r = 9 * Math.sqrt(hash2(i, 62)); O.set([Math.sin(a) * r, (hash2(i, 63) - 0.5) * 2 * (1.6 - r * 0.15), Math.cos(a) * r, Math.floor(i / PIECES)], i * 4); for (let k = 0; k < 4; k++) R[i * 4 + k] = hash2(i, 64 + k); }
  pg.setAttribute('iO', new THREE.InstancedBufferAttribute(O, 4)); pg.setAttribute('iR', new THREE.InstancedBufferAttribute(R, 4)); pg.instanceCount = 0;
  const pieces = new THREE.Mesh(pg, new THREE.ShaderMaterial({ vertexShader: PIECE_VS, fragmentShader: PIECE_FS, side: THREE.DoubleSide, uniforms: { ...ENV_UNIFORMS, uAt: { value: at }, uGo: { value: go }, uFloor: { value: floors } } })); pieces.name = 'odd-pieces'; pieces.frustumCulled = false; pieces.visible = false; object.add(pieces);

  const fliers: Flier[] = list.map((def) => ({ def, pos: [0, 0, 0], vel: new THREE.Vector3(), speed: 0, hover: 1, lit: 1, gone: -1 })), pops: Pop[] = Array.from({ length: WRECKS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: -99, mint: false, id: -1 })); let nextPop = 0, wasT = -9;
  const before: [number, number, number] = [0, 0, 0], past: [number, number, number] = [0, 0, 0], q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), e = new THREE.Euler(0, 0, 0, 'YXZ'), low = quality.tier === 'low';
  const floorAt = (x: number, z: number): number => (z > CITY.SHORE_Z && z < 6000 ? WATER_Y : groundHeight(x, z));
  const put = (F: Fleet, p: readonly number[], scale: number, Q: THREE.Quaternion, sx: number, sy: number, sz: number, seed: number, hover: number, shiver: number): void => { const o = F.n++ * 4, P = F.a[0], A = F.a[1], V = F.a[2], S = F.a[3]; P[o] = p[0]; P[o + 1] = p[1]; P[o + 2] = p[2]; P[o + 3] = scale; A[o] = Q.x; A[o + 1] = Q.y; A[o + 2] = Q.z; A[o + 3] = Q.w; V[o] = sx; V[o + 1] = sy; V[o + 2] = sz; S[o] = seed; S[o + 1] = hover; S[o + 2] = shiver; };

  /** A mint goes off: crack, bubble, and a cloud of sugar that hangs about and drifts off. */
  const sugarPop = (P: Pop, t: number): void => {
    const s = P.id * 97 + 13, k = Math.exp(-t * 17); if (t < 0.4) sprites.put(K.star, P.x, P.y, P.z, 24 + 50 * t, 8 * k, 12.5 * k, 11.5 * k);
    if (t < 0.5) { const u = t / 0.5, r = 7 + 44 * (1 - (1 - u) ** 3); sprites.put(K.shell, P.x, P.y, P.z, r, 3.2 * TEAL[0] * (1 - u) ** 2, 3.2 * (1 - u) ** 2, 3.2 * TEAL[2] * (1 - u) ** 2, 0, 0, 0, 0, P.id); }
    const n = low ? 14 : 32, life = 5.2, hot = 5 * Math.exp(-t * 7); if (t < life) for (let i = 0; i < n; i++) {
      const a = hash2(s, i) * 6.283, u = hash2(s + 1, i) * 2 - 1, h = Math.sqrt(1 - u * u), v = (i < n * 0.6 ? 22 : 58) * (0.35 + 0.65 * hash2(s + 2, i)), dr = 3.4, d = (v * (1 - Math.exp(-dr * t))) / dr, m = (0.10 * (1 - Math.exp(-1.6 * t))) / 1.6, age = Math.min(1, t / (life * (0.62 + 0.38 * hash2(s + 3, i))));
      if (age >= 1) continue; const size = (i < n * 0.6 ? 3.4 + 5.0 * hash2(s + 4, i) : 1.8 + 3 * hash2(s + 4, i)) * (0.40 + 1.10 * (1 - Math.exp(-3.4 * t))) + t * 0.8;
      sprites.put(K.puff, P.x + Math.cos(a) * h * d + P.vx * m + t * 1.6, Math.max(P.y + u * d * 0.8 + P.vy * m - t * t * 0.22 - t * 0.5, floorAt(P.x, P.z) + size * 0.25), P.z + Math.sin(a) * h * d + P.vz * m + t * 0.7, size, 0.93, 0.95, 0.96, Math.min(1, t * 14) * (1 - age * age * age), 0, 0, 0, hash2(s + 5, i), hot, age, size * 0.5);
    }
  };
  /** A saucer folds into itself without a sound, then the light it was holding gets out. */
  const implode = (P: Pop, t: number): void => {
    if (t < 0.16) { const u = t / 0.16; sprites.put(K.glow, P.x, P.y, P.z, 26 * (1 - u) + 3, 2.2 * u, 1.7 * u, 3.4 * u); return; } const s = t - 0.16, k = Math.exp(-s * 9);
    if (s < 0.6) sprites.put(K.star, P.x, P.y, P.z, 30 + 46 * s, 8.5 * k, 6.6 * k, 12 * k);
    if (s < 5) { const g = Math.exp(-s * 0.8), n = low ? 10 : 26; for (let i = 0; i < n; i++) { const a = hash2(P.id + 40, i) * 6.283, r = 60 * hash2(P.id + 41, i) * (1 - Math.exp(-1.3 * s)), w = Math.sin(s * (7 + 9 * hash2(P.id + 42, i)) + i); if (w > 0.55) sprites.put(K.glow, P.x + Math.cos(a) * r + P.vx * 0.12 * (1 - Math.exp(-0.9 * s)), P.y + (hash2(P.id + 43, i) - 0.5) * r - 6.5 * s * hash2(P.id + 44, i) * Math.min(1, s), P.z + Math.sin(a) * r + P.vz * 0.12 * (1 - Math.exp(-0.9 * s)), 0.6, 7 * g * w, 6 * g * w, 10 * g * w); } }
  };

  return {
    object, fliers,
    update(f) {
      const sim = f.sim, t = sim.time - SIM_DT * (1 - f.alpha), H = 1 / 240, dT = t - wasT, cut = dT < 0 || dT > 0.25, up6 = 1 - Math.exp(-6 * dT), dn2 = 1 - Math.exp(-2.2 * dT); wasT = t;
      for (const F of fliers) {
        const d = F.def, i = d.id; if (sim.visitorHit?.[i]) { if (F.gone < 0) F.gone = f.time - 1; } else F.gone = -1; const since = F.gone < 0 ? -1 : f.time - F.gone; if (since > 0.16) continue;
        if (since < 0) { visitorAt(d, t, F.pos); visitorAt(d, Math.max(0, t - H), before); if (t >= H) F.vel.set(F.pos[0] - before[0], F.pos[1] - before[1], F.pos[2] - before[2]).divideScalar(H); F.speed = F.vel.length(); const h = 1 - F.speed / 130; F.hover = h > 0 ? h * (2 - h) : 0; F.lit = cut ? F.hover : F.lit + (F.hover - F.lit) * (F.hover > F.lit ? up6 : dn2); }
        const p = F.pos, v = F.vel, sp = F.speed, seed = hash2(i, 77), shut = Math.min(9, sp * 0.0085) / Math.max(1, sp), shrink = since < 0 ? 1 : d.type === 'mint' ? 0.001 : Math.max(0.02, 1 - (since / 0.16) ** 2);
        if (d.type === 'ufo') {
          const k = Math.min(0.55, sp / 1500), w = 0.05 * F.hover; up.set((sp > 1 ? (v.x / sp) * k : 0) + w * Math.sin(t * 2.3 + seed * 9), 1, (sp > 1 ? (v.z / sp) * k : 0) + w * Math.cos(t * 1.9 + seed * 5)).normalize(); q.setFromUnitVectors(Y, up); put(saucers, p, shrink, q, v.x * shut, v.y * shut, v.z * shut, seed, F.lit, 0); if (since >= 0) continue;
          const g = 0.45 + 0.55 * F.lit; sprites.put(K.glow, p[0] - up.x * 1.6, p[1] - 1.6, p[2] - up.z * 1.6, 4.2, 1.1 * g, 0.9 * g, 1.6 * g);
          if (sp > 60) { visitorAt(d, Math.max(0, t - 0.085), past); const s = Math.min(1, sp / 700); const ax = past[0] - p[0], ay = past[1] - p[1], az = past[2] - p[2]; sprites.put(K.smear, p[0], p[1] - 0.1, p[2], 7.6, 0.55 * s, 0.45 * s, 0.9 * s, 0, ax, ay, az, seed * 50); sprites.put(K.smear, p[0], p[1] - 0.8, p[2], 0.9, 2.2 * s, 1.8 * s, 3.4 * s, 0, ax * 0.7, ay * 0.7, az * 0.7, seed * 50 + 9); }
          // It stands still for a fifth of a second. What anybody gets to see of that is a flash, a column of light that takes its time to go out, and the line it drew getting there.
          const u = t / d.leg + d.phase, k0 = Math.floor(u), into = (u - k0) * d.leg, there = d.dash * 0.90 * d.leg, n = d.path.length, A = d.path[k0 % n], B = d.path[(k0 + 1) % n]; if (sp > 40 || into > there) { const past_ = Math.max(0, into - d.dash * d.leg), fade = Math.exp(-past_ * 9), ax = A[0] - p[0], ay = A[1] - p[1], az = A[2] - p[2], l = Math.hypot(ax, ay, az); if (l > 30 && fade > 0.05) { sprites.put(K.smear, p[0], p[1] - 0.6, p[2], 4.6, 0.42 * fade, 0.35 * fade, 0.72 * fade, 0, ax, ay, az, seed * 50 + k0); sprites.put(K.smear, p[0], p[1] - 0.8, p[2], 1.0, 2.6 * fade, 2.2 * fade, 4.0 * fade, 0, ax * 0.8, ay * 0.8, az * 0.8, seed * 50 + k0 + 5); } }
          for (let q0 = 0; q0 < 2; q0++) { const S = q0 ? A : B, age = q0 ? into + d.leg - there : into - there; if (age < 0) continue; const flash = Math.min(1, age * 40 + 0.3) * Math.exp(-age * 10), glow = Math.min(1, age * 14 + 0.2) * Math.exp(-Math.max(0, age - 0.12) * 3.4), fs = floorAt(S[0], S[2]), hs = S[1] - fs; if (glow < 0.03) continue;
            if (flash > 0.02) { sprites.put(K.star, S[0], S[1] - 1, S[2], 30 + 26 * flash, 6.4 * flash, 5.2 * flash, 9.6 * flash); sprites.put(K.glow, S[0], S[1] - 1, S[2], 44, 0.55 * flash, 0.45 * flash, 0.85 * flash); }
            if (hs > 8 && hs < 460) { const r1 = 4 + hs * 0.13, sx = Math.sin(k0 * 2.1 + seed * 30 - q0 * 2.1) * 0.07, sz = Math.cos(k0 * 1.7 + seed * 20 - q0 * 1.7) * 0.07, lb = 1 / Math.hypot(sx, 1, sz), v = glow * (1 + 1.4 * flash); beams.put(S[0], S[1] - 1.1, S[2], sx * lb, -lb, sz * lb, hs / lb, 2.6, r1, 0.62 * v, 0.51 * v, 0.84 * v); sprites.put(K.pool, S[0] + sx * hs, fs + 0.15, S[2] + sz * hs, r1 * 1.7, 0.74 * v, 0.62 * v, 1.02 * v, 0, 0, 0, 0, 0.5, 0, 30); } }
        } else {
          const u = t / d.leg + d.phase, rest = Math.max(0, u - Math.floor(u) - d.dash) * d.leg, ring = Math.exp(-rest * 9) * Math.sin(rest * 62) * (rest > 0 ? 1 : 0); e.set(0.10 * Math.sin(t * 0.9 + seed * 7) + ring * 0.10, seed * 6.283 + 0.35 * Math.sin(t * 0.37 + seed * 20) + Math.floor(u) * 1.1, 0.06 * Math.sin(t * 1.3 + seed * 3)); q.setFromEuler(e); put(mints, p, shrink, q, v.x * shut, v.y * shut, v.z * shut, seed, F.hover, ring); if (since >= 0) continue;
          sprites.put(K.glow, p[0], p[1], p[2], 6, 0.10, 0.13, 0.14); if (sp > 90) { visitorAt(d, Math.max(0, t - 0.06), past); const s = Math.min(1, sp / 420) * 0.22; sprites.put(K.smear, p[0], p[1], p[2], 2.6, s, s * 1.08, s * 1.12, 0, past[0] - p[0], past[1] - p[1], past[2] - p[2], seed * 50); }
          const h = p[1] - WATER_Y; if (h < 46 && p[2] > CITY.SHORE_Z + 8) sprites.put(K.foam, p[0], WATER_Y + 0.12, p[2], 1, 0, 1, 0, 0.75 * (1 - h / 46) * (0.3 + 0.7 * F.hover), 1, 0, 0, seed * 40, 0, 0, 13);
        }
      }
      q2.identity(); saucers.end(); mints.end(); let last = 0;
      for (let i = 0; i < WRECKS; i++) { const P = pops[i], age = f.time - P.t; if (age < 0 || age > 9) continue; last = i + 1; if (P.mint) sugarPop(P, age); else implode(P, age); } pieces.visible = last > 0; pg.instanceCount = last * PIECES;
    },
    hit(ev, now) {
      const F = fliers[ev.id]; if (!F) return; F.gone = now; F.pos[0] = ev.pos[0]; F.pos[1] = ev.pos[1]; F.pos[2] = ev.pos[2]; const i = nextPop++ % WRECKS, P = pops[i], mintish = ev.type === 'mint'; P.x = ev.pos[0]; P.y = ev.pos[1]; P.z = ev.pos[2]; P.vx = ev.vel[0]; P.vy = ev.vel[1]; P.vz = ev.vel[2]; P.t = now; P.mint = mintish; P.id = ev.id;
      at[i].set(P.x, P.y, P.z, now); const s = Math.min(1, 700 / Math.max(1, Math.hypot(P.vx, P.vy, P.vz))); go[i].set(P.vx * s, P.vy * s, P.vz * s, mintish ? 1 : 0); floors[i].set(floorAt(P.x, P.z), 0); if (!mintish) pulse.fire(P.x, P.y, P.z, now);
    },
    reset() { nextPop = 0; for (const p of pops) p.t = -99; for (const a of at) a.w = -99; for (const F of fliers) F.gone = -1; pg.instanceCount = 0; pieces.visible = false; },
  };
}
