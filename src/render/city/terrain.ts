/**
 * Everything beyond the playable grid, out to the horizon: the street pattern carries on (same shader as ground.ts, rotated per
 * district), instanced blocks of low-rise, suburbs and secondary downtowns, viaducts with moving traffic, a suspension bridge
 * over the river, wooded hills with beacons, and about ten thousand street lamps. 13 draw calls; the blocks are culled and get their detail per frame.
 * The dry hills and the woods that a rocket can actually hit are in oddWilds.ts, painted by the same ground shader; everything built keeps away from them.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY } from '../../config.ts';
import { Rng, hash2 } from '../../sim/rng.ts';
import type { CityLayout, Quality } from '../../types.ts';
import { ENV_UNIFORMS, SKY_GLSL } from '../env.ts';
import type { RenderModule } from '../module.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, LAYER_FX, fxBlending } from '../passes.ts';
import { Culler, MAP, NOISE_GLSL, cityMaps, groundMaterial } from './ground.ts';
import { WILD_GLSL, WILD_HOLE_GLSL, createWilds, h21, wildPatches, wildRim } from './oddWilds.ts';

// ───────────────────────────── Coastline & districts, identical in GLSL and TypeScript ─────────────────────────────

/** landSDF > 0 on land (roughly metres to the shore). Straight quay for |x| < 1250, a curving bay outside, a river in the east, land again far south. */
export const LAND_GLSL = /* glsl */ `
float shoreZ(float x) {
  float w = max(-1250.0 - x, 0.0), e = max(x - 1250.0, 0.0);
  return ${CITY.SHORE_Z}.0 + 1500.0 * smoothstep(0.0, 3200.0, w) + smoothstep(0.0, 700.0, w) * (110.0 * sin(x / 290.0) + 45.0 * sin(x / 101.0 + 1.0))
    + 900.0 * smoothstep(300.0, 3800.0, e) + smoothstep(0.0, 800.0, e) * (90.0 * sin(x / 260.0 + 2.0) + 40.0 * sin(x / 93.0));
}
float riverX(float z) { return 1850.0 + 260.0 * sin(z / 1250.0); }
float riverW(float z) { return 270.0 * smoothstep(-5600.0, 400.0, z); }
float landSDF(vec2 p) {
  float s = shoreZ(p.x) - p.y; if (p.y < 1500.0) s = min(s, abs(p.x - riverX(p.y)) - riverW(p.y));
  return max(s, p.y - 6200.0 - 420.0 * sin(p.x / 1700.0) - 120.0 * sin(p.x / 410.0));
}`;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const shoreZ = (x: number) => {
  const w = Math.max(-1250 - x, 0), e = Math.max(x - 1250, 0);
  return CITY.SHORE_Z + 1500 * smooth(0, 3200, w) + smooth(0, 700, w) * (110 * Math.sin(x / 290) + 45 * Math.sin(x / 101 + 1)) + 900 * smooth(300, 3800, e) + smooth(0, 800, e) * (90 * Math.sin(x / 260 + 2) + 40 * Math.sin(x / 93));
};
const riverX = (z: number) => 1850 + 260 * Math.sin(z / 1250), riverW = (z: number) => 270 * smooth(-5600, 400, z);
export function landSDF(x: number, z: number): number {
  let s = shoreZ(x) - z; if (z < 1500) s = Math.min(s, Math.abs(x - riverX(z)) - riverW(z));
  return Math.max(s, z - 6200 - 420 * Math.sin(x / 1700) - 120 * Math.sin(x / 410));
}

const EDGE_X = 1248, EDGE_Z = -1440;
/** Rotated street grids: [angle, pivot x, pivot z, lattice offset]. 0 = the city's own grid. */
const DISTRICTS = [[0, 0, 0, 0], [0.2, -EDGE_X, 0, 960], [-0.15, 0, EDGE_Z, 1920], [0.32, 1850, 0, 2880]] as const;
function districtOf(x: number, z: number): number {
  if (z > 5000) return 2; if (x > riverX(z)) return 3;
  if (x < -EDGE_X && x + EDGE_X < z - EDGE_Z) return 1; return z < EDGE_Z ? 2 : 0;
}
const DISTRICT_GLSL = /* glsl */ `
int districtOf(vec2 p) { if (p.y > 5000.0) return 2; if (p.x > riverX(p.y)) return 3; if (p.x < -${EDGE_X}.0 && p.x + ${EDGE_X}.0 < p.y - (${EDGE_Z}.0)) return 1; return p.y < ${EDGE_Z}.0 ? 2 : 0; }
vec2 districtP(vec2 p, int d) {
  vec4 k = d == 1 ? vec4(${DISTRICTS[1].map((v) => v.toFixed(3)).join()}) : d == 2 ? vec4(${DISTRICTS[2].map((v) => v.toFixed(3)).join()}) : d == 3 ? vec4(${DISTRICTS[3].map((v) => v.toFixed(3)).join()}) : vec4(0.0);
  float c = cos(k.x), s = sin(k.x); p -= k.yz; return vec2(p.x * c - p.y * s, p.x * s + p.y * c) + k.w;
}`;
/** District lattice -> world. */
function unDistrict(d: number, u: number, v: number): [number, number] { const [a, px, pz, o] = DISTRICTS[d], c = Math.cos(a), s = Math.sin(a), x = u - o, z = v - o; return [x * c + z * s + px, -x * s + z * c + pz]; }

/** Extra atmosphere helper for additive sprites: transmittance matching rudFog(). */
export const FOG_T_GLSL = /* glsl */ `
float rudT(vec3 wp, vec3 cam) { vec3 v = wp - cam; float dist = length(v), a = v.y / max(dist, 1e-3) / 520.0; float od = 0.00026 * exp(-max(cam.y, 0.0) / 520.0) * (abs(a * dist) < 1e-3 ? dist : (1.0 - exp(-a * dist)) / a); return exp(-max(od, 0.0)); }
`;

// ───────────────────────────── Viaducts ─────────────────────────────

/** The second and the last run along the feet of the woods and of the dry hills, not through them: the authority had a rocket to look at the plans. */
const PATHS: [number, number, number][][] = [
  [[-548, 10, 420], [-800, 10, 420], [-1150, 10, 424], [-1700, 9, 560], [-2300, 9, 980], [-3100, 9, 1420], [-4400, 9, 1800], [-7500, 9, 2300]],
  [[548, 10, 420], [900, 10, 420], [1300, 16, 420], [1560, 34, 420], [1850, 44, 420], [2140, 34, 420], [2420, 16, 440], [3000, 9, 640], [4300, 9, 1000], [7500, 9, 1300]],
  [[-864, 10, 428], [-864, 9, 260], [-864, 9, -180], [-864, 9, -620], [-880, 9, -900], [-1040, 9, -1200], [-1270, 9, -1440], [-1600, 9, -2500], [-2300, 9, -4200], [-2900, 9, -7500]],
  [[-1270, 9, -1440], [-500, 9, -1440], [400, 9, -1440], [1248, 9, -1440], [1700, 22, -1480], [2400, 9, -1600], [3900, 9, -2100], [7000, 9, -2500]],
  [[864, 10, 428], [864, 9, 260], [864, 9, -180], [864, 9, -520], [888, 9, -800], [1030, 9, -1140], [1248, 9, -1440], [1000, 9, -2300], [900, 9, -3800], [1300, 9, -7500]],
];
const SAMPLES = 128;

// ───────────────────────────── Block kits ─────────────────────────────

/** Vertex attribute aPart: x = 0 wall, 1 roof, 2 foliage, 3 pitched roof; y = building index (hashes height, colour, existence). Walls are unit-height boxes scaled in the shader. */
function kit(parts: { g: THREE.BufferGeometry; part: (ny: number) => number; idx: number }[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(({ g, part, idx }) => {
    const o = g.index ? g.toNonIndexed() : g; o.deleteAttribute('uv'); const n = o.getAttribute('normal'), a = new Float32Array(n.count * 2);
    for (let i = 0; i < n.count; i++) { a[i * 2] = part(n.getY(i)); a[i * 2 + 1] = idx; } o.setAttribute('aPart', new THREE.BufferAttribute(a, 2)); return o;
  }))!;
}
const boxTop = (w: number, d: number, x: number, z: number, lid = true) => { const g = new THREE.BoxGeometry(w, 1, d).toNonIndexed(), p = g.getAttribute('position'), n = g.getAttribute('normal'); const P: number[] = [], N: number[] = []; for (let i = 0; i < p.count; i++) if (n.getY(i) > -0.5 && (lid || n.getY(i) < 0.5)) { P.push(p.getX(i) + x, p.getY(i) + 0.5, p.getZ(i) + z); N.push(n.getX(i), n.getY(i), n.getZ(i)); } const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return o; };
const wall = (ny: number) => (ny > 0.5 ? 1 : 0), foliage = () => 2;
/** level 2: a knobbly crown for close-ups, 1: a plain one, 0: eight triangles. */
const tree = (x: number, z: number, r: number, h: number, level: number) => {
  const g = level ? new THREE.IcosahedronGeometry(1, level - 1) : new THREE.OctahedronGeometry(1.15, 0).rotateY(x), p = g.getAttribute('position');
  if (level > 1) { for (let i = 0; i < p.count; i++) { const k = 0.80 + 0.42 * hash2(Math.round(p.getX(i) * 50) + Math.round(x * 7), Math.round(p.getY(i) * 50) * 31 + Math.round(p.getZ(i) * 50)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } g.computeVertexNormals(); }
  g.scale(r, h * 0.42, r).translate(x, h * 0.62, z); if (!level) return g; g.deleteAttribute('uv'); return mergeGeometries([g, boxTop(0.45, 0.45, x, z, false).scale(1, h * 0.3, 1)])!;
};
const BLDG: [number, number, number, number][] = [[27, 25, -18, -19], [25, 30, 19, -17], [22, 24, -22, 18], [18, 26, 2, 19], [17, 20, 25, 22], [9, 12, -1, -26]];
function urbanKit(n: number, level = 0) {
  const near = n > 5;
  const p: Parameters<typeof kit>[0] = BLDG.slice(0, n).map(([w, d, x, z], i) => ({ g: boxTop(w, d, x, z), part: wall, idx: i }));
  if (near) { BLDG.forEach(([w, d, x, z], i) => { if (i < 5) p.push({ g: boxTop(w * 0.3, d * 0.24, x + w * 0.18, z - d * 0.2), part: (ny) => 4 + wall(ny) * 0.5, idx: i }); }); for (let i = 0; i < 7; i++) p.push({ g: tree(-36 + (i % 4) * 24, i < 4 ? 35.5 : -35.5, 2.6, 7.5, level), part: foliage, idx: i }); }
  return kit(p);
}
/** Six houses and `trees` trees; -1 = just the roofs, for when the eaves hide everything else. */
function suburbKit(trees: number, level = 0) {
  const p: Parameters<typeof kit>[0] = [];
  for (let i = 0; i < 6; i++) {
    const x = -25 + (i % 3) * 25, z = i < 3 ? -18 : 18, w = 12, d = 9.5; if (trees >= 0) p.push({ g: boxTop(w, d, x, z, false), part: () => 0, idx: i });
    const r = new THREE.BufferGeometry(), hw = w / 2 + 0.6, hd = d / 2 + 0.7, A = [x - hw, 1, z - hd], B = [x + hw, 1, z - hd], C = [x + hw, 1, z + hd], D = [x - hw, 1, z + hd], E = [x - hw, 2, z], F = [x + hw, 2, z];
    r.setAttribute('position', new THREE.Float32BufferAttribute([D, C, F, D, F, E, B, A, E, B, E, F, A, D, E, C, B, F].flat(), 3)); r.computeVertexNormals(); p.push({ g: r, part: () => 3, idx: i });
  }
  for (let i = 0; i < trees; i++) p.push({ g: tree(-34 + hash2(i, 1) * 68, (i % 3 - 1) * 33 + (hash2(i, 2) - 0.5) * 6, 2.4 + hash2(i, 3) * 1.8, 6 + hash2(i, 4) * 4, level), part: foliage, idx: i });
  return kit(p);
}
function groveKit(n: number, level: number) { const p: Parameters<typeof kit>[0] = []; for (let i = 0; i < n; i++) p.push({ g: tree((hash2(i, 5) - 0.5) * 74, (hash2(i, 6) - 0.5) * 74, (3.2 + hash2(i, 7) * 2.4) * (level ? 1 : 1.45), 8 + hash2(i, 8) * 6, level), part: foliage, idx: i }); return kit(p); }

/** Instanced, self-varying blocks. aI = x, z, yaw, seed; aH = height scale, tower amount. */
function sprawlMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${NOISE_GLSL}\nattribute vec2 aPart; attribute vec4 aI; attribute vec2 aH; varying vec3 vL; varying vec4 vK; varying vec3 vTint; varying float vN;`)
      .replace('#include <beginnormal_vertex>', 'float ca = cos(aI.z), sa = sin(aI.z); vec3 objectNormal = vec3(normal.x * ca + normal.z * sa, normal.y, -normal.x * sa + normal.z * ca);')
      .replace('#include <begin_vertex>', /* glsl */ `
        float r1 = h21(vec2(aPart.y * 3.7 + 0.5, aI.w)), r2 = h21(vec2(aPart.y + 9.3, aI.w + 2.0)), r3 = h21(vec2(aPart.y + 21.7, aI.w + 5.0)); vec3 transformed = position; float kind = aPart.x;
        float H = kind == 2.0 ? 1.0 : aH.x * (0.45 + 1.1 * r1 * r1) * (1.0 + aH.y * step(0.45, r2) * (0.6 + 2.4 * r3)); if (kind == 0.0 || kind == 1.0 || kind >= 4.0) H = max(H, 3.4);
        if (kind == 3.0) transformed.y = min(H, 5.6) + (position.y - 1.0) * 3.0; else if (kind >= 4.0) { transformed.y = H + position.y * (2.0 + 3.0 * r2); } else if (kind == 2.0) { transformed.y *= 0.8 + 0.5 * r1; transformed.xz += (vec2(r2, r3) - 0.5) * 3.0; } else transformed.y *= aH.x < 6.0 ? min(H, 5.6) : H;
        if (kind > 5.5) transformed.y = kind > 6.5 ? 7.95 + 0.14 * position.y : 8.0 * position.y;
        vL = vec3(transformed.x, transformed.y, transformed.z); vN = abs(normal.x) > 0.5 ? position.z : position.x;
        transformed = vec3(transformed.x * ca + transformed.z * sa + aI.x, transformed.y, -transformed.x * sa + transformed.z * ca + aI.y);
        vK = vec4(kind, r1, r2, r3); vTint = kind > 5.5 ? vec3(0.02) : kind == 2.0 ? mix(vec3(0.018, 0.034, 0.012), vec3(0.045, 0.055, 0.016), r2) : mix(mix(vec3(0.30, 0.27, 0.23), vec3(0.24, 0.12, 0.08), step(0.55, r2)), vec3(0.17, 0.19, 0.22), step(0.8, r3)) * (0.34 + 0.40 * r1);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE_GLSL}\nvarying vec3 vL; varying vec4 vK; varying vec3 vTint; varying float vN;`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        diffuseColor.rgb = vTint; float kd_ = vK.x;
        if (kd_ < 0.5) {
          vec2 c = vec2(vN / 3.0, vL.y / 3.4), fc = fract(c), fw = vec2(fwidth(vN) / 3.0, fwidth(vL.y) / 3.4); float det = clamp(1.5 - max(fw.x, fw.y) * 1.8, 0.0, 1.0);
          float w = bar(fc.x - 0.5, 0.3, max(fw.x, 0.02)) * bar(fc.y - 0.55, 0.27, max(fw.y, 0.02)), r = h21(floor(c) + floor(vK.yz * 91.0)), dens = 0.09 + 0.31 * vK.w * vK.w;
          float lit = step(r, dens) * w * (0.4 + 2.0 * fract(r * 113.0)); float grp = h21(floor(c / vec2(3.0, 4.0)) + floor(vK.wy * 57.0)), e = mix(dens * 0.42 * mix(1.0, 3.4 * grp * grp * grp + 0.12, clamp(1.5 - max(fw.x, fw.y) * 0.45, 0.0, 1.0)), lit, det); // floors by the dozen before single windows
          vec3 tint = mix(vec3(1.0, 0.56, 0.22), vec3(0.75, 0.86, 1.0), step(0.84, fract(vK.y * 7.0 + (det > 0.3 ? r * 3.0 : 0.0))) * 0.7);
          totalEmissiveRadiance += tint * e * 2.6; diffuseColor.rgb *= 1.0 - 0.55 * mix(0.32, w, det);
          float g0 = 1.0 - smoothstep(3.3, 3.5, vL.y), open_ = step(0.45, fract(vK.z * 13.0)); vec2 sc = vec2(vN / 4.6, vL.y); float sr = h21(vec2(floor(sc.x), floor(vK.y * 50.0))), sx = fract(sc.x), sw = max(fwidth(sc.x), 0.02);
          float pane = bar(sx - 0.5, 0.42, sw) * bar(sc.y - 1.65, 1.1, max(fw.y * 3.4, 0.03)) * (1.0 - bar(sx - 0.5, 0.012, sw)) * (1.0 - 0.8 * bar(sc.y - 2.2, 0.04, max(fw.y * 3.4, 0.03))), goods = 0.55 + 0.45 * h21(floor(vec2(vN * 1.7, vL.y * 2.3)) + sr * 40.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03), g0 * open_ * pane); totalEmissiveRadiance = mix(totalEmissiveRadiance, mix(vec3(1.0, 0.62, 0.32), vec3(0.6, 0.85, 1.0), step(0.8, sr)) * step(0.4, sr) * pane * mix(0.6, goods * (0.35 + 0.65 * smoothstep(0.6, 2.8, vL.y)), det) * 2.1, g0 * open_);
          float awn = bar(vL.y - 3.15, 0.28, max(fw.y * 3.4, 0.05)) * open_; diffuseColor.rgb = mix(diffuseColor.rgb, 0.35 * abs(sin(vec3(1.0, 2.1, 3.7) * (sr + vK.z) * 9.0)), awn * 0.9); totalEmissiveRadiance += (0.2 + 0.8 * abs(cos(vec3(1.0, 2.6, 4.1) * vK.y * 19.0))) * awn * step(0.7, sr) * 0.8;
          diffuseColor.rgb *= 1.0 - 0.35 * bar(fract((vL.y - 3.6) / 3.4) - 0.98, 0.03, fw.y) - 0.2 * bar(fract(vL.y * 2.7) - 0.5, 0.06, fwidth(vL.y) * 2.7);
          diffuseColor.rgb *= 0.55 + 0.45 * smoothstep(0.0, 14.0, vL.y);
        } else if (kd_ < 1.5) { diffuseColor.rgb = vec3(0.096, 0.094, 0.098) * (0.5 + 0.9 * vK.z); }
        else if (kd_ < 2.5) { diffuseColor.rgb *= 0.55 + 0.6 * smoothstep(2.0, 9.0, vL.y); }
        else if (kd_ < 3.5) { diffuseColor.rgb = mix(vec3(0.070, 0.054, 0.048), vec3(0.125, 0.115, 0.110), vK.z); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vK.x > 0.5 && vK.x < 1.5 ? 0.5 : 0.85;');
  };
  return m;
}

/** Blocks of one kind. Every frame the ones in view are copied into the buffer of the kit for their distance: [geometry, up to this many metres]. */
class Blocks {
  readonly inst: number[][] = []; private src!: Float32Array; private r!: Float32Array; private out: { n: number; a: THREE.InstancedInterleavedBuffer; m: THREE.Mesh; g: THREE.InstancedBufferGeometry; r: { start: number; count: number } }[] = [];
  constructor(private mat: THREE.Material, private size: number, private kits: [THREE.BufferGeometry, number][]) {}
  seal(to: THREE.Object3D): void {
    const n = this.inst.length; this.src = Float32Array.from(this.inst.flat()); this.r = Float32Array.from(this.inst, (v) => this.size + v[4] * v[5] * 1.6);
    for (const [geo] of this.kits) {
      const g = new THREE.InstancedBufferGeometry(), a = new THREE.InstancedInterleavedBuffer(new Float32Array(n * 6), 6, 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer; for (const k of ['position', 'normal', 'aPart']) g.setAttribute(k, geo.getAttribute(k));
      g.setAttribute('aI', new THREE.InterleavedBufferAttribute(a, 4, 0)); g.setAttribute('aH', new THREE.InterleavedBufferAttribute(a, 2, 4)); g.instanceCount = 0; const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; to.add(m); this.out.push({ n: 0, a, m, g, r: { start: 0, count: 0 } });
    }
    this.inst.length = 0;
  }
  select(c: Culler): void {
    const s = this.src, O = this.out, K = this.kits; for (const o of O) o.n = 0;
    for (let i = 0, k = 0; i < this.r.length; i++, k += 6) { const d = c.see(s[k], this.r[i] * 0.3, s[k + 1], this.r[i]); if (d < 0) continue; let l = 0; while (l < K.length && d > K[l][1]) l++; if (l === K.length) continue; const o = O[l], t = o.a.array, j = o.n++ * 6; for (let q = 0; q < 6; q++) t[j + q] = s[k + q]; }
    for (const o of O) { o.g.instanceCount = o.n; o.m.visible = o.n > 0; if (o.n) { o.r.start = 0; o.r.count = o.n * 6; o.a.updateRanges.length = 0; o.a.updateRanges.push(o.r); o.a.needsUpdate = true; } }
  }
}

/** What groundMaterial() has to know about the land beyond the maps; range = as far as the instanced blocks reach. */
export const farGround = (range: number) => ({ pars: LAND_GLSL + DISTRICT_GLSL + WILD_GLSL + WILD_HOLE_GLSL, uniforms: {}, skip: 'max(gWild.x, gWild.y) >= 1.0', pre: /* glsl */ `
  float landD = landSDF(vWp.xz); if (landD < 0.0 && vWn.y > 0.9) discard; if (vZone > -1.5 && abs(vWp.y) < 0.01 && wildHole(vWp.xz)) discard; wildMask(vWp.xz);
  int dist_ = districtOf(vWp.xz); gP = districtP(vWp.xz, dist_); gSouth = dist_ == 0 && abs(vWp.x) < 1300.0 ? 1.0 : 0.0;`,
  post: /* glsl */ `// beyond the instanced blocks the city is painted: roofs, window light and street light per block, thinning out into woodland below the hills
  float R_ = length(vWp.xz * vec2(1.0, vWp.z > 0.0 ? 0.8 : 1.0)), carpet = smoothstep(${(range * 0.7).toFixed(1)}, ${(range * 1.02).toFixed(1)}, R_);
  if (carpet > 0.0) {
    float town = texture2D(tFbm, vWp.xz / 5200.0 + 0.2).r * 0.7 + texture2D(tFbm, vWp.xz / 1500.0).g * 0.3, wood = smoothstep(-0.06, 0.12, smoothstep(5200.0, 9800.0, R_) - town + 0.16);
    vec2 c0 = gP / 96.0, c1 = gP / 32.0; float a0 = h21(floor(c0) + 3.7), a1 = h21(floor(c1) + 1.3), k0 = clamp(1.6 - gFm / 60.0, 0.0, 1.0), k1 = clamp(1.6 - gFm / 20.0, 0.0, 1.0); vec2 e1 = abs(fract(c1) - 0.5);
    float roof = mix(0.45, step(max(e1.x, e1.y), 0.36) * step(0.25, a1), k1); vec3 blk = mix(gS.alb, vec3(0.13, 0.11, 0.095) * (0.5 + a1), roof * 0.8);
    gS.alb = mix(gS.alb, mix(blk, vec3(0.020, 0.030, 0.013) * (0.7 + 0.6 * a1 * k1), wood), carpet);
    vec3 tint = mix(vec3(1.0, 0.50, 0.20), vec3(1.0, 0.80, 0.55), step(0.6, h21(floor(c0 / 3.0) + 5.0)));
    gLight.rgb *= 1.0 - carpet * mix(0.35, 1.0, wood); gEmit += tint * carpet * (1.0 - wood) * mix(0.030, 0.42 * pow(a1, 7.0) * step(max(e1.x, e1.y), 0.3) + 0.02 * a0, k1) * mix(1.0, 0.35 + 1.3 * a0, k0);
    gS.puddle *= 1.0 - carpet; gSun = mix(gSun, 0.35, carpet * wood);
  }
  wild(vWp, normalize(vWn), gFm, gn);` });

export function createTerrain(layout: CityLayout, quality: Quality): RenderModule {
  const maps = cityMaps(layout, quality), object = new THREE.Group(), rng = new Rng(7331), low = quality.tier === 'low'; object.name = 'terrain';
  const NEAR = low ? 760 : quality.tier === 'medium' ? 950 : 1150; // more lamps per block inside this radius
  const RANGE = low ? 2350 : quality.tier === 'medium' ? 3900 : 4800;

  const curves = PATHS.map((p) => new THREE.CatmullRomCurve3(p.map((v) => new THREE.Vector3(...v)), false, 'centripetal')), viaducts: [number, number][] = []; for (const c of curves) for (const p of c.getSpacedPoints(Math.ceil(c.getLength() / 22))) if (Math.hypot(p.x, p.z) < RANGE + 200) viaducts.push([p.x, p.z]);
  // ── land ──
  let landMat: THREE.MeshStandardMaterial;
  {
    const xs = [-17000, -9000, -5000, -3000, -2000, -1248, -912, -576, 576, 912, 1248, 2000, 3000, 5000, 9000, 17000], zs = [-17000, -9000, -5000, -3000, -1920, -1440, -960, -480, 0, 456, 1000, 1800, 2800, 5600, 9000, 17000];
    const P: number[] = [], N: number[] = [], q = (a: number[], b: number[], c: number[], d: number[], n: number[]) => { P.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) N.push(...n); };
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) { const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1]; if (x0 >= MAP.x0 && x1 <= MAP.x0 + MAP.w && z0 >= MAP.z0 && z1 <= CITY.SHORE_Z) continue; if (z0 >= 2800 && z1 <= 5600) continue; q([x0, 0, z0], [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [0, 1, 0]); }
    // rip-rap along the coast and the river so the land has thickness
    const bank = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => q([ax, 0, az], [ax + nx * 6, -4, az + nz * 6], [bx + nx * 6, -4, bz + nz * 6], [bx, 0, bz], [nx * 0.7, 0.5, nz * 0.7]);
    for (let x = -9000; x < 9000; x += 30) { const m = x + 15; if (Math.abs(m) < 576 || Math.abs(m - riverX(shoreZ(m))) < riverW(456)) continue; bank(x, shoreZ(x), x + 30, shoreZ(x + 30), 0, 1); }
    for (let z = -5500; z < 900; z += 40) for (const s of [-1, 1]) { const a = riverX(z) + s * riverW(z), b = riverX(z + 40) + s * riverW(z + 40); if (z < shoreZ(a)) (s < 0 ? bank(a, z, b, z + 40, 1, 0) : bank(b, z + 40, a, z, -1, 0)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aZone', new THREE.BufferAttribute(new Float32Array(P.length / 3), 1));
    const mat = landMat = groundMaterial(maps, quality, farGround(RANGE));
    const land = new THREE.Mesh(g, mat); land.frustumCulled = false; land.receiveShadow = true; land.renderOrder = 3; // after everything that stands on it
    object.add(land, ...wildPatches(mat, low));
  }

  // ── blocks ──
  const crown = low ? 1 : 2, mat = sprawlMaterial(), post = kit([{ g: boxTop(0.2, 0.2, 0, 0, false), part: () => 6, idx: 0 }, { g: boxTop(0.75, 0.32, 0, 0), part: () => 7, idx: 0 }]), reach = low ? 190 : quality.tier === 'medium' ? 380 : 520;
  const blocks = [new Blocks(mat, 66, [[urbanKit(6, crown), reach], [urbanKit(low ? 4 : 5), 1e9]]), new Blocks(mat, 54, [[suburbKit(low ? 0 : 11, crown), reach], [suburbKit(0), 1400], [suburbKit(-1), 1e9]]), new Blocks(mat, 58, [[groveKit(low ? 9 : 18, crown), reach], [groveKit(low ? 5 : 8, 0), 1e9]]), new Blocks(mat, 6, [[post, reach * 1.2]])], cull = new Culler();
  const lamps: number[] = [], lampC: number[] = [];
  const point = (x: number, y: number, z: number, size: number, r: number, g: number, b: number, blink = 0) => { lamps.push(x, y, z, size + blink * 10); lampC.push(r, g, b); };
  const HUBS = [[-2350, -350, 1.3, 520], [2750, -250, 1.5, 600], [350, -2700, 1.2, 520], [-900, -950, 0.5, 260], [3600, 1000, 0.7, 420], [-3000, 1100, 0.7, 380]] as const;
  {
    const urban = blocks[0].inst, suburb = blocks[1].inst, grove_ = blocks[2].inst, posts = blocks[3].inst;
    for (let d = 0; d < 4; d++) { const N = Math.ceil(RANGE * 1.6 / 96); for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
      const base = Math.floor(DISTRICTS[d][3] / 96), id = i + base, jd = j + base; if (d === 0 && id >= 0 && id < CITY.COLS && jd >= 0 && jd < CITY.ROWS) continue;
      const [x, z] = unDistrict(d, CITY.X0 + (id + 0.5) * 96, CITY.Z0 + (jd + 0.5) * 96), r = Math.hypot(x, z * (z > 0 ? 0.8 : 1)); if (r > RANGE || districtOf(x, z) !== d || landSDF(x, z) < 58) continue;
      if (d === 0 && z > 394) continue; // the waterfront strip belongs to the viaduct
      const out = wildRim(x, z), bare = out < 56 + 34 * h21(id + 1.7, jd + 8.3) || (d === 0 && z > -1000 && z < 300 && viaducts.some(([vx, vz]) => Math.max(Math.abs(vx - x), Math.abs(vz - z)) < 42)); // no houses in the hills, nor under a viaduct
      const near = r < NEAR, h = h21(id + 3.7, jd + 3.7), yaw = -DISTRICTS[d][0], seed = Math.floor(rng.next() * 900);
      if (!near && r > 2400 && rng.chance((r - 2400) / (RANGE - 2300) * 0.55)) continue;
      let hub = 0; for (const [hx, hz, k, w] of HUBS) hub += k * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (w * w));
      if (bare) { rng.int(0, 3); if (out < -40) continue; }
      const q = bare ? 0 : rng.int(0, 3) * Math.PI / 2, grove = h < 0.07, sub = h >= 0.07 && h < 0.4 && hub < 0.25, centre = Math.max(0, 1 - r / 1700);
      if (bare) { /* nothing */ } else if (grove) grove_.push([x, z, yaw + q, seed, 1, 0]); else if (sub) suburb.push([x, z, yaw, seed, 4.6, 0]); else urban.push([x, z, yaw + q, seed, 9 + 9 * centre + 16 * hub + rng.next() * 6, hub * 1.5]);
      if (!bare && hub > 0.8 && rng.chance(0.25)) point(x, 30 + 70 * hub, z, 5, 3, 0.15, 0.08, 1);
      // street lamps: the same lattice as latticeLight()
      const hue = h21(Math.floor(id / 3) + 5, Math.floor(jd / 3) + 5), c = hue < 0.6 ? [1, 0.5, 0.18] : [1, 0.8, 0.56], lx = CITY.X0 + id * 96, lz = CITY.Z0 + jd * 96, k = 0.7 + 0.6 * rng.next();
      const pts = near ? [[-8.8, 28.8], [-8.8, 67.2], [8.8, 28.8], [8.8, 67.2], [48, 8.8], [48, -8.8]] : [[8.8, 28.8], [-8.8, 67.2], [48, 8.8]];
      for (const [ax, az] of pts) { if (!near && rng.chance(0.15)) continue; const [wx, wz] = unDistrict(d, lx + ax, lz + az); if ((d === 0 && Math.abs(wx) < 490 && wz > -390) || wildRim(wx, wz) < 46) continue; point(wx, 8, wz, near ? 1.5 : 2.6, c[0] * k, c[1] * k, c[2] * k); if (r < (low ? 680 : 900)) posts.push([wx, wz, yaw, seed, 1, 0]); }
      if (!near && !grove && !bare && rng.chance(0.5)) point(x + (rng.next() - 0.5) * 60, 9 + 20 * hub, z + (rng.next() - 0.5) * 60, 2.2, ...(rng.chance(0.3) ? [0.6, 0.85, 1.1] : [1.1, 0.7, 0.35]) as [number, number, number]);
    } }
    for (const b of blocks) b.seal(object);
  }

  // ── viaducts, suspension bridge, masts ──
  const pathTex = new Float32Array(SAMPLES * PATHS.length * 4), lengths: number[] = [];
  {
    const P: number[] = [], C: number[] = []; const quad = (a: number[], b: number[], c: number[], d: number[], col: number[]) => { P.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) C.push(...col); };
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, col: number[]) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), a = g.getAttribute('position'); for (let i = 0; i < a.count; i++) { P.push(a.getX(i), a.getY(i), a.getZ(i)); C.push(...col); } };
    const stick = (x: number, y0: number, y1: number, z: number, w: number, d: number, col: number[]) => { const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2; quad([a, y0, e], [b, y0, e], [b, y1, e], [a, y1, e], col); quad([b, y0, c], [a, y0, c], [a, y1, c], [b, y1, c], col); quad([b, y0, e], [b, y0, c], [b, y1, c], [b, y1, e], col); quad([a, y0, c], [a, y0, e], [a, y1, e], [a, y1, c], col); };
    const road = [0.05, 0.05, 0.052], conc = [0.22, 0.215, 0.2], rust = [0.34, 0.075, 0.035], tmp = new THREE.Vector3(), tan = new THREE.Vector3();
    curves.forEach((c, k) => {
      const len = c.getLength(); lengths.push(len); const n = SAMPLES, W = k < 2 ? 13 : 11; let prev: number[] | null = null;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1); c.getPointAt(u, tmp); c.getTangentAt(u, tan); pathTex.set([tmp.x, tmp.y, tmp.z, len], (k * n + i) * 4); const nx = -tan.z / Math.hypot(tan.x, tan.z), nz = tan.x / Math.hypot(tan.x, tan.z);
        const cur = [tmp.x + nx * W, tmp.y, tmp.z + nz * W, tmp.x - nx * W, tmp.y, tmp.z - nz * W];
        if (low && i % 2 && i < n - 1 && k !== 1) continue; if (prev) { const [a, b, c2, d, e, f] = prev, [g, h, i2, j, l, m] = cur; quad([a, b, c2], [d, e, f], [j, l, m], [g, h, i2], road); quad([a, b + 0.9, c2], [g, h + 0.9, i2], [g, h - 2.2, i2], [a, b - 2.2, c2], conc); quad([d, e + 0.9, f], [d, e - 2.2, f], [j, l - 2.2, m], [j, l + 0.9, m], conc); }
        prev = cur;
        if (landSDF(tmp.x, tmp.z) > 6 && i % (low ? 4 : 2) === 0) stick(tmp.x, 0, tmp.y - 2, tmp.z, 3, 3, conc);
      }
      const nl = Math.floor(len / (low ? 90 : 52)); for (let i = 0; i < nl; i++) { const u = (i + 0.5) / nl; c.getPointAt(u, tmp); if (tmp.length() < 6500) point(tmp.x, tmp.y + 9, tmp.z, 2.4, 1.1, 0.62, 0.25); }
    });
    // bridge over the river mouth: two portals, catenary cables, hangers, a necklace of lamps
    const T = [1632, 2068], top = 128, deckY = (x: number) => { const q = Math.min(1, Math.max(0, Math.abs(x - 1850) / 290)); return 44 - 10 * q * q; };
    for (const x of T) for (const s of [-1, 1]) { box(x, top / 2 - 2, 420 + s * 15, 7, top + 4, 5, rust); if (s > 0) for (const y of [38, 74, 100, 124]) box(x, y, 420, 5, 5, 30, rust); point(x, top + 4, 420 + s * 15, 5, 3.4, 0.16, 0.08, 1); }
    const cable = (x: number) => { if (x < T[0]) return deckY(1330) + 2 + (top - deckY(1330) - 2) * ((x - 1330) / (T[0] - 1330)) ** 1.35; if (x > T[1]) return deckY(2370) + 2 + (top - deckY(2370) - 2) * ((2370 - x) / (2370 - T[1])) ** 1.35; const u = (x - 1850) / 218; return deckY(1850) + 5 + (top - deckY(1850) - 5) * u * u; };
    for (let x = 1330; x < 2370; x += 13) for (const s of [-1, 1]) { const y0 = cable(x), y1 = cable(x + 13), z = 420 + s * 15; quad([x, y0 - 0.7, z], [x + 13, y1 - 0.7, z], [x + 13, y1 + 0.7, z], [x, y0 + 0.7, z], rust); quad([x, y0, z - 0.6], [x, y0, z + 0.6], [x + 13, y1, z + 0.6], [x + 13, y1, z - 0.6], rust); { const d0 = deckY(x), d1 = Math.max(y0, d0 + 0.1); quad([x - 0.2, d0, z], [x + 0.2, d0, z], [x + 0.2, d1, z], [x - 0.2, d1, z], rust); quad([x, d0, z - 0.2], [x, d0, z + 0.2], [x, d1, z + 0.2], [x, d1, z - 0.2], rust); } point(x, y0 + 1.2, z, 1.7, 1.25, 1.05, 0.8); }
    for (const [x, z] of [[-6900, -4300], [-6500, -4650], [-3200, -8100], [1500, -8600], [-8200, -900]]) { const y = hillHeight(x, z); box(x, y + 75, z, 7, 160, 7, [0.05, 0.05, 0.055]); for (const h of [50, 100, 156]) point(x, y + h, z, 22, 4.5, 0.16, 0.08, 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide })); m.frustumCulled = false; object.add(m);
  }

  let quay: THREE.Object3D | null = null;
  // ── promenade on the quay: railing, bollards, lamps every 24 m where ground.ts baked their pools ──
  {
    const P: number[] = [], C: number[] = [], b = (x: number, y: number, z: number, w: number, h: number, d: number, c: number[]) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), a = g.getAttribute('position'); for (let i = 0; i < a.count; i++) { P.push(a.getX(i), a.getY(i), a.getZ(i)); C.push(...c); } }, iron = [0.035, 0.04, 0.045], y0 = 0.02;
    b(12, 0.45, 0.6, 0.5, 0.5, 0.5, [0.3, 0.29, 0.27]); b(12, 2.0, 0.6, 0.13, 4.0, 0.13, iron); b(12, 4.02, 0.6, 0.62, 0.10, 0.62, iron); b(12, 3.72, 0.6, 0.30, 0.44, 0.30, [6, 4.1, 2.2]);
    for (let i = 0; i < 12; i += low ? 3 : 1) b(1 + i * 2, y0 + 0.55, 3.9, 0.07, 1.1, 0.07, iron); for (const y of [1.12, 0.78, 0.44]) b(12, y, 3.9, 24, y > 1 ? 0.09 : 0.04, y > 1 ? 0.12 : 0.04, y > 1 ? [0.16, 0.09, 0.045] : iron);
    for (const x of [5, 19]) { b(x, 0.45, -0.6, 1.9, 0.09, 0.55, [0.15, 0.085, 0.045]); b(x, 0.75, -0.88, 1.9, 0.4, 0.07, [0.15, 0.085, 0.045]); for (const s of [-0.7, 0.7]) b(x + s, 0.22, -0.6, 0.1, 0.44, 0.5, iron); } b(0.3, 0.35, 4.6, 0.42, 0.7, 0.42, iron); b(0.3, 0.72, 4.6, 0.6, 0.12, 0.6, iron);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
    const q = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), 33), M = new THREE.Matrix4(); q.material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'if (vColor.r > 1.0) totalEmissiveRadiance += vColor.rgb * 1.6;'); };
    let n = 0; for (let x = -232; x < 552 && n < 33; x += 24) { q.setMatrixAt(n++, M.makeTranslation(x, 0, 450.6)); point(x + 12, 3.72, 451.2, 0.85, 1.6, 0.95, 0.45); } q.count = n; q.computeBoundingSphere(); quay = q; object.add(q);
  }

  object.add(hills(low ? 110 : 160, low ? 14 : 22));

  // ── airfield on the western shore: runway edge, threshold and approach lights ──
  for (let i = 0; i < 46; i++) for (const s of [-1, 1]) { const a = -0.32, u = (i - 23) * 42, x = -4100 + u * Math.cos(a) + s * 24 * Math.sin(a), z = 420 + u * Math.sin(a) - s * 24 * Math.cos(a); if (landSDF(x, z) > 10) { point(x, 1.5, z, 3, i < 2 ? 0.1 : i > 43 ? 2.4 : 1.6, i < 2 ? 2 : i > 43 ? 0.1 : 1.5, i < 2 ? 0.4 : i > 43 ? 0.1 : 1.2); point(x + s * 60 * Math.sin(a), 1.5, z - s * 60 * Math.cos(a), 2.4, 0.08, 0.25, 1.6); } }
  // ── the city thins out: scattered lights beyond the instanced blocks ──
  for (let i = 0; i < (low ? 1500 : 4200); i++) {
    const a = rng.next() * Math.PI * 2, r = RANGE * 0.86 + (9200 - RANGE * 0.86) * rng.next() ** 1.7, x0 = Math.cos(a) * r, z0 = Math.sin(a) * r, d = districtOf(x0, z0), D = DISTRICTS[d], ca = Math.cos(D[0]), sa = Math.sin(D[0]); if (landSDF(x0, z0) < 40 || z0 > 3600) continue;
    const u = Math.round(((x0 - D[1]) * ca - (z0 - D[2]) * sa) / 96) * 96 + D[3] + 8.8, v = (x0 - D[1]) * sa + (z0 - D[2]) * ca + D[3], [x, z] = unDistrict(d, u, v), w = rng.next(), k = 0.7 + rng.next(); point(x, 8, z, 5, ...(w < 0.62 ? [k, 0.5 * k, 0.18 * k] : w < 0.9 ? [k, 0.8 * k, 0.56 * k] : [0.6 * k, 0.8 * k, 1.1 * k]) as [number, number, number]);
  }
  // ── far shore, south ──
  for (let i = 0; i < 900; i++) { const x = (rng.next() * 2 - 1) * 9000, z = 6250 + rng.next() ** 2 * 1900; if (landSDF(x, z) > 20) { const w = rng.next(); point(x, 6 + rng.next() * 26 * (w > 0.8 ? 4 : 1), z, 7, w < 0.65 ? 1.2 : 0.8, w < 0.65 ? 0.62 : 0.9, w < 0.65 ? 0.25 : 1.1); } }

  // ── light points: lamps, beacons, then traffic streams on the viaducts ──
  {
    const count = lamps.length / 4, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3)); g.setAttribute('aP', new THREE.Float32BufferAttribute(lamps, 4)); g.setAttribute('aC', new THREE.Float32BufferAttribute(lampC, 3));
    object.add(points(g, 'attribute vec4 aP;', 'vec3 p = aP.xyz; float blink = step(9.99, aP.w), size = aP.w - blink * 10.0; float on = mix(1.0, smoothstep(0.35, 0.75, sin(uTime * 2.2 + aP.x)), blink); c *= on * (0.85 + 0.15 * sin(uTime * 9.0 + aP.x * 3.0 + aP.z));'));
    const nCars = low ? 1100 : 2600, a = new Float32Array(nCars * 4), col = new Float32Array(nCars * 3), sum = lengths.reduce((x, y) => x + y, 0);
    for (let i = 0; i < nCars; i++) { let r = rng.next() * sum, k = 0; while (r > lengths[k] && k < lengths.length - 1) { r -= lengths[k]; k++; } const lane = rng.int(0, 5), jam = k < 2 ? 0.5 : 1; a.set([k, (rng.next() + 0.06 * Math.sin(rng.next() * 40)) % 1, lane, (13 + rng.next() * 9 + (lane % 3) * 3) * jam / lengths[k]], i * 4); const head = lane < 3; col.set(head ? [1.7, 1.55, 1.3] : [1.9, 0.09, 0.04], i * 3); }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(nCars * 3), 3)); cg.setAttribute('aP', new THREE.BufferAttribute(a, 4)); cg.setAttribute('aC', new THREE.BufferAttribute(col, 3));
    const tex = new THREE.DataTexture(pathTex, SAMPLES, PATHS.length, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
    // heads come towards the city (lanes 0-2), tails leave; seen from the other side the colours swap
    object.add(points(cg, 'attribute vec4 aP; uniform highp sampler2D tPath;', /* glsl */ `float dir = aP.z < 2.5 ? -1.0 : 1.0; float u = fract(aP.y + dir * aP.w * uTime) * ${(SAMPLES - 1).toFixed(1)}; int i = int(u); vec4 A = texelFetch(tPath, ivec2(i, int(aP.x)), 0), B = texelFetch(tPath, ivec2(min(i + 1, ${SAMPLES - 1}), int(aP.x)), 0);
      vec3 p = mix(A.xyz, B.xyz, fract(u)); vec2 tn = normalize(B.xz - A.xz); float off = (aP.z < 2.5 ? -(1.9 + aP.z * 3.5) : 1.9 + (aP.z - 3.0) * 3.5); p.xz += vec2(-tn.y, tn.x) * off; p.y += 0.8; float size = 1.5;
      float toward = dot(tn * dir, normalize(cameraPosition.xz - p.xz)); c = mix(vec3(1.9, 0.09, 0.04), vec3(1.7, 1.5, 1.2), smoothstep(-0.12, 0.12, toward)) * (0.35 + 0.75 * abs(toward)) * mix(1.0, 0.55, smoothstep(1200.0, 4000.0, distance(cameraPosition, p)));`, { tPath: { value: tex } }));
  }
  const wilds = createWilds(layout, quality, { tFbm: maps.uniforms.tFbm, tDetail: maps.uniforms.tDetail }, landMat, viaducts, landSDF); object.add(wilds.object);
  return { object, onEvents(ev, f) { if ((f.sim.world ?? 'city') === 'city') wilds.onEvents(ev, f); }, reset: wilds.reset, update(f) {
    object.visible = (f.sim.world ?? 'city') === 'city'; if (!object.visible) return; maps.sync(f.renderer, f.sim); cull.update(f.camera); for (const b of blocks) b.select(cull); wilds.update(f);
    if (quay) quay.visible = Math.hypot(Math.max(0, Math.abs(cull.x - 160) - 392), cull.y, cull.z - 451) * cull.zoom < (low ? 260 : 460);
  } };
}

/** Additive light points with a minimum on-screen size; energy is preserved by dimming, occlusion tested against the scene. */
function points(g: THREE.BufferGeometry, pars: string, body: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.Points {
  const m = new THREE.ShaderMaterial({ uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS, ...uniforms },
    vertexShader: `${FOG_T_GLSL}uniform float uTime; uniform vec2 uFxSize; ${pars} attribute vec3 aC; varying vec3 vC; varying float vZ;
      void main() { vec3 c = aC; ${body} vec4 mv = viewMatrix * vec4(p, 1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv; float px = size * projectionMatrix[1][1] * uFxSize.y / max(vZ, 1.0); float s = clamp(px, 1.7, 22.0); gl_PointSize = s;
        vC = c * 2.3 * min(px * px / (s * s) * 3.0 + 0.28 * min(px, 1.0), 1.0) * rudT(p, cameraPosition) * smoothstep(5.0, 60.0, vZ); }`,
    fragmentShader: `${DEPTH_GLSL} varying vec3 vC; varying float vZ; void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); float k = exp(-r * 3.2) * smoothstep(1.0, 0.7, r); gl_FragColor = vec4(vC * k * clamp((rudSceneZ() - vZ) / (2.0 + vZ * 0.012) + 1.0, 0.0, 1.0), 0.0); }` });
  fxBlending(m); const p = new THREE.Points(g, m); p.frustumCulled = false; p.layers.set(LAYER_FX); p.renderOrder = -10; return p;
}

// ───────────────────────────── Hills ─────────────────────────────

const vnoise = (x: number, z: number) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (hash2(i, j) * (1 - u) + hash2(i + 1, j) * u) * (1 - v) + (hash2(i, j + 1) * (1 - u) + hash2(i + 1, j + 1) * u) * v; };
function hillHeight(x: number, z: number): number {
  const r = Math.hypot(x, z), az = Math.atan2(x, -z) / Math.PI; // 0 = north, -0.5 = west, 0.5 = east
  const env = Math.max(0.16, 1 - Math.max(0, Math.abs(az + 0.26) - 0.32) * 2.6), rise = smooth(5600, 9500, r) * (1 - 0.35 * smooth(12000, 15500, r));
  let h = 0, a = 1, s = 1 / 2600; for (let i = 0; i < 5; i++) { h += a * (1 - Math.abs(2 * vnoise(x * s + 7 * i, z * s + 3) - 1)) ** 1.5; a *= 0.48; s *= 2.1; }
  return Math.max(-70, h * 600 * env * rise - 55); // the plain cuts through it well above the depth buffer's resolution
}
function hills(A: number, R: number): THREE.Mesh {
  const P: number[] = [], idx: number[] = [];
  for (let i = 0; i < A; i++) { const az = -0.86 * Math.PI + (i / (A - 1)) * 1.52 * Math.PI; for (let j = 0; j < R; j++) { const r = 5600 + 9400 * (j / (R - 1)) ** 1.15, x = Math.sin(az) * r, z = -Math.cos(az) * r; P.push(x, landSDF(x, z) > 0 || z < -5000 ? hillHeight(x, z) : -70, z); if (i && j) { const a = (i - 1) * R + j - 1, b = i * R + j - 1; idx.push(a, b, a + 1, b, b + 1, a + 1); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: 0x0f1a10, roughness: 1 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE_GLSL}varying vec3 vWp;`).replace('#include <emissivemap_fragment>', /* glsl */ `
      vec2 q = vWp.xz / 46.0; float r = h21(floor(q)), fw = max(length(dFdx(vWp)), length(dFdy(vWp))); diffuseColor.rgb = mix(vec3(0.020, 0.030, 0.013), diffuseColor.rgb, smoothstep(0.0, 90.0, vWp.y)) * (0.75 + 0.5 * h21(floor(vWp.xz / 90.0)));
      float d = length(fract(q) - 0.5) * 46.0, s_ = max(5.0, fw * 0.7), k = step(0.975 + 0.02 * smoothstep(120.0, 420.0, vWp.y), r) * exp(-d * d / (s_ * s_)) * min(1.0, 36.0 / (s_ * s_) + 0.12); totalEmissiveRadiance += vec3(1.0, 0.62, 0.3) * k * 5.0;`);
  };
  const h = new THREE.Mesh(g, m); h.frustumCulled = false; return h;
}
