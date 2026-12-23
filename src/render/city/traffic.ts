/**
 * About 1460 vehicles: instanced per type with two LODs that are re-bucketed every frame into preallocated buffers, plus one draw for all
 * their lights (glows, pools on the road, streaks in the wet), and everything a crash does to them. Also the loose containers and the giant donut.
 */
import * as THREE from 'three';
import { GRAVITY, SIM_DT } from '../../config.ts';
import { VEHICLES } from '../../sim/catalog.ts';
import { inTunnel, laneX } from '../../sim/city.ts';
import { hash2 } from '../../sim/rng.ts';
import type { BodyState, CityLayout, Quality, SimEvent, VehicleDef, VehicleType } from '../../types.ts';
import { ENV_UNIFORMS } from '../env.ts';
import { makeSurfDepthMaterial, makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, LAYER_FX, fxBlending } from '../passes.ts';
import { Culler, cityMaps, plainDepth } from './ground.ts';
import { FOG_T_GLSL } from './terrain.ts';

// ───────────────────────────── Shared by traffic.ts and props.ts ─────────────────────────────

/** InstancedMesh whose instances are rewritten each frame; uploads only the used range. */
export class Bucket {
  readonly mesh: THREE.InstancedMesh; n = 0; readonly m: Float32Array; readonly c: Float32Array; readonly s: Float32Array | null;
  /** Further vec4 attributes, in the order of `extra`. */ readonly x: Float32Array[] = [];
  private attrs: THREE.InstancedBufferAttribute[]; private ranges: { start: number; count: number }[];
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly cap: number, state: boolean, shadow: boolean, depth?: THREE.Material, extra: readonly string[] = []) {
    const g = geo.clone(); // geometry data is shared by reference semantics of the GPU cache only per attribute, so reuse the source attributes
    for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.getAttribute(k)); g.setIndex(geo.index);
    this.mesh = new THREE.InstancedMesh(g, mat, cap); this.m = this.mesh.instanceMatrix.array as Float32Array;
    const col = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); this.mesh.instanceColor = col; this.c = col.array as Float32Array; this.attrs = [this.mesh.instanceMatrix, col];
    if (state) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); g.setAttribute('aState', a); this.s = a.array as Float32Array; this.attrs.push(a); } else this.s = null;
    for (const k of extra) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); g.setAttribute(k, a); this.x.push(a.array as Float32Array); this.attrs.push(a); } this.ranges = this.attrs.map(() => ({ start: 0, count: 0 }));
    for (const a of this.attrs) a.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = shadow; this.mesh.receiveShadow = true; if (depth) this.mesh.customDepthMaterial = depth;
  }
  flush() {
    const n = this.n; this.mesh.count = n; this.mesh.visible = n > 0; this.n = 0; if (!n) return;
    for (let i = 0; i < this.attrs.length; i++) { const a = this.attrs[i], r = this.ranges[i]; r.start = 0; r.count = n * a.itemSize; a.updateRanges.length = 0; a.updateRanges.push(r); a.needsUpdate = true; }
  }
}

/** Is the scene at this pixel the ground plane y0? Used to draw reflections of lights only where there is street to reflect them. */
export const STREAK_GLSL = /* glsl */ `
float onGround(vec3 ray, float y0) { float y = cameraPosition.y + ray.y * rudSceneZ(); return smoothstep(0.5, 0.12, abs(y - y0 - 0.06)); }
`;

// ───────────────────────────── Vehicle lights ─────────────────────────────

/** Eleven quads per vehicle: contact shadow, 2 head glows, 2 tail glows, head and tail pools on the road, 4 reflections. */
function lightMesh(n: number, tFbm: THREE.IUniform) {
  const g = new THREE.InstancedBufferGeometry(), P: number[] = [], I: number[] = [];
  for (const q of [10, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) { for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.push(x, y, q); const o = P.length / 3 - 4; I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
  const pos = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), fwd = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), dim = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  for (const a of [pos, fwd, dim]) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iP', pos); g.setAttribute('iF', fwd); g.setAttribute('iD', dim); g.instanceCount = 0;
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS, tFbm },
    vertexShader: /* glsl */ `${FOG_T_GLSL}
      attribute vec4 iP, iF, iD; uniform vec2 uFxSize; varying vec2 vQ; varying vec3 vC, vRay; varying float vK, vZ, vY; varying vec2 vWp;
      void main() { // iP = ground point, head brightness (negative: hazard lights, amber at both ends); iF = forward, half length; iD = half width, lamp height, tail brightness, contact shadow
        float q = position.z; vec3 f = iF.xyz, s = normalize(cross(vec3(0.0, 1.0, 0.0), f) + vec3(1e-4, 0.0, 0.0)), u = cross(f, s); bool head = q < 1.5 || q == 4.0 || (q > 5.5 && q < 7.5), under = q > 9.5; float sd = mod(q, 2.0) < 0.5 ? -1.0 : 1.0;
        bool hazard = iP.w < 0.0; float e = head ? abs(iP.w) : iD.z; vec3 dir = head ? f : -f; vec3 lamp = iP.xyz + dir * (iF.w + 0.05) + s * sd * iD.x * 0.74 + u * iD.y; vec3 c = hazard ? vec3(1.0, 0.36, 0.02) : head ? vec3(1.0, 0.90, 0.74) : vec3(1.0, 0.045, 0.02);
        vec3 toCam = cameraPosition - lamp; float dist = length(toCam); toCam /= dist; float facing = dot(dir, toCam); vQ = position.xy; vY = iP.y; vec4 mv; vec3 wp; float minPx = 1.7, pxPerM = projectionMatrix[1][1] * uFxSize.y * 0.5 / max(dist, 1.0);
        if (under) { vK = -1.0; vC = vec3(iD.w * (1.0 - smoothstep(110.0, 170.0, dist))); wp = iP.xyz + s * position.x * (iD.x + 0.45) + dir * position.y * (iF.w + 0.45) + vec3(0.0, 0.04, 0.0); mv = viewMatrix * vec4(wp, 1.0); }
        else if (q == 4.0 || q == 5.0) { // pool on the road
          float len = head ? 9.0 : 2.6, wid = head ? 3.0 : 1.7; float grow = max(1.0, minPx / (wid * pxPerM)); wid *= grow; len = max(len, wid); wp = iP.xyz + dir * (iF.w + len * 0.82) + s * position.x * wid + dir * position.y * len + vec3(0.0, 0.12, 0.0); if (abs(f.y) > 0.35) e = 0.0;
          vK = head ? 0.0 : 1.0; vC = c * e * (head ? 0.18 : 0.12) / (grow * 0.6 + 0.4) * smoothstep(3.0, 9.0, dist); mv = viewMatrix * vec4(wp, 1.0); vQ.y = position.y * (head ? 1.0 : 1.0);
        } else {
          bool mir = q > 5.5; if (mir) { lamp.y = 2.0 * iP.y - lamp.y; toCam = normalize(cameraPosition - lamp); }
          float r = head ? 0.62 : 0.42; r = max(r, min(dist * 0.0055, 5.0) * (head ? 1.0 : 0.8)); float grow = max(1.0, minPx / (r * pxPerM)); r *= grow; vec2 ext = mir ? vec2(r * 0.42 + 0.1, 1.3 + dist * 0.035) : vec2(r);
          mv = viewMatrix * vec4(lamp, 1.0); mv.xy += position.xy * ext; mv.z += mir ? 0.0 : 0.35; wp = (vec4(mv.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;
          float face = head ? smoothstep(-0.05, 0.55, facing) + 1.6 * pow(max(facing, 0.0), 18.0) : smoothstep(-0.12, 0.45, facing); float graz = pow(1.0 - clamp(abs(toCam.y), 0.0, 1.0), 4.0);
          vK = mir ? 3.0 : 2.0; vC = c * e * face * (mir ? graz * (head ? 1.5 : 1.7) : head ? 3.4 : 2.7) / (grow * grow * 0.75 + 0.25); if (mir && abs(f.y) > 0.35) vC *= 0.0;
          vC *= smoothstep(1.0, 5.0, dist);
        }
        if (!under) vC *= rudT(lamp, cameraPosition); vZ = -mv.z; vRay = (wp - cameraPosition) / vZ; vWp = wp.xz; gl_Position = dot(vC, vec3(1.0)) < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `${DEPTH_GLSL}${STREAK_GLSL}
      varying vec2 vQ; varying vec3 vC, vRay; varying float vK, vZ, vY; varying vec2 vWp; uniform sampler2D tFbm;
      void main() {
        float k, r = dot(vQ, vQ); if (r > 1.0 && vK > 1.5 && vK < 2.5) discard;
        if (vK < -0.5) { vec2 e = smoothstep(1.0, 0.62, abs(vQ)); gl_FragColor = vec4(0.0, 0.0, 0.0, vC.r * e.x * e.y * onGround(vRay, vY)); return; }
        if (vK < 0.5) { float y = vQ.y * 0.5 + 0.5, w = mix(0.36, 0.95, y), x = vQ.x / w; k = exp(-x * x * 2.2) * smoothstep(0.0, 0.16, y) * exp(-y * 2.6) * 1.9 * (1.0 - smoothstep(0.75, 1.0, y)); k *= onGround(vRay, vY); }
        else if (vK < 1.5) { k = exp(-r * 3.0) * smoothstep(1.0, 0.6, r) * onGround(vRay, vY); }
        else if (vK < 2.5) { float s = 1.0 - r; k = exp(-r * 26.0) * 5.5 + exp(-r * 5.0) * 0.42 * s; k *= clamp((rudSceneZ() - vZ) / (0.6 + vZ * 0.004) + 1.0, 0.0, 1.0); }
        else { vec3 g = cameraPosition + vRay * rudSceneZ(); vec4 n = texture2D(tFbm, g.xz / 2.1); float pud = smoothstep(0.42, 0.66, texture2D(tFbm, g.xz / 83.0).r * 0.6 + texture2D(tFbm, g.xz / 21.0 + 0.37).g * 0.4); float x = vQ.x + (n.r - 0.5) * 0.7; k = exp(-x * x * 5.0) * exp(-vQ.y * vQ.y * 2.6) * smoothstep(1.0, 0.7, abs(vQ.y)) * (0.45 + 0.8 * n.g) * (0.35 + 0.65 * pud) * onGround(vRay, vY); }
        gl_FragColor = vec4(vC * k, 0.0);
      }` });
  fxBlending(m); const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.layers.set(LAYER_FX); mesh.renderOrder = -8;
  const attrs = [pos, fwd, dim], ranges = attrs.map(() => ({ start: 0, count: 0 }));
  return { mesh, p: pos.array as Float32Array, f: fwd.array as Float32Array, d: dim.array as Float32Array, flush(k: number) { g.instanceCount = k; mesh.visible = k > 0; for (let i = 0; i < 3; i++) { ranges[i].count = k * 4; attrs[i].updateRanges.length = 0; attrs[i].updateRanges.push(ranges[i]); attrs[i].needsUpdate = true; } } };
}

/** Far LOD for every type: a body with a cabin, or a box with a cab. Unit size, scaled to the vehicle by the instance matrix. */
function farVehicle(boxy: boolean): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], C: number[] = [], S: number[] = []; const paint = [1, 1, 1, 1, 1, 0.35, 0, 0], glass = [0.012, 0.014, 0.018, 1, 0, 0.05, 0, 0], dark = [0.02, 0.02, 0.022, 0.6, 0, 0.8, 0, 0];
  const hull = (y0: number, y1: number, w0: number, w1: number, zf0: number, zb0: number, zf1: number, zb1: number, side: number[], top: number[]) => {
    const a = [-w0, y0, zf0], b = [w0, y0, zf0], c = [w0, y0, zb0], d = [-w0, y0, zb0], e = [-w1, y1, zf1], f = [w1, y1, zf1], g = [w1, y1, zb1], h = [-w1, y1, zb1];
    for (const [q, m] of [[[b, a, e, f], side], [[c, b, f, g], side], [[d, c, g, h], side], [[a, d, h, e], side], [[f, e, h, g], top]] as [number[][], number[]][]) { const [p, r, s, t] = q, u = r.map((v, i) => v - p[i]), w = t.map((v, i) => v - p[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1; for (const v of [p, r, s, p, s, t]) { P.push(...v); N.push(n[0] / l, n[1] / l, n[2] / l); C.push(...m.slice(0, 4)); S.push(...m.slice(4)); } }
  };
  if (boxy) { hull(0.04, 0.16, 0.42, 0.42, -0.47, 0.47, -0.47, 0.47, dark, dark); hull(0.16, 0.42, 0.49, 0.49, -0.5, 0.5, -0.5, 0.5, paint, paint); hull(0.42, 0.68, 0.485, 0.485, -0.495, -0.2, -0.47, -0.2, glass, glass); hull(0.42, 1, 0.49, 0.48, -0.3, 0.5, -0.3, 0.5, paint, paint); hull(0.68, 0.9, 0.48, 0.46, -0.47, -0.2, -0.42, -0.2, paint, paint); }
  else { hull(0.06, 0.2, 0.46, 0.46, -0.48, 0.48, -0.48, 0.48, dark, dark); hull(0.2, 0.6, 0.49, 0.46, -0.5, 0.5, -0.49, 0.49, paint, paint); hull(0.6, 0.97, 0.45, 0.36, -0.22, 0.4, -0.05, 0.26, glass, paint); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('aSurf', new THREE.Float32BufferAttribute(S, 4)); return g;
}
const SMALL = new Set<VehicleType>(['sedan', 'hatch', 'suv', 'sports', 'taxi', 'police', 'limo', 'pickup']);

// ───────────────────────────── Containers ─────────────────────────────

/** A pair of 40-foot boxes, the size of one container cell, with real corrugation. Vertex colour a = which box, so each gets its own paint. */
function containerGeometry(hx: number, hy: number, hz: number): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], K: number[] = []; const w = hx - 0.06, h = hy * 2 - 0.08, l = hz * 2 - 0.12;
  const quad = (a: number[], b: number[], c: number[], d: number[], k: number) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L; for (const v of [a, b, c, a, c, d]) { P.push(v[0], v[1], v[2]); N.push(nx, ny, nz); K.push(k); } };
  for (const s of [0, 1]) {
    const cx = (s - 0.5) * hx, x0 = cx - w / 2, x1 = cx + w / 2, y0 = -h / 2, y1 = h / 2, z0 = -l / 2, z1 = l / 2, R = 20, step = (l - 0.5) / R, dep = 0.07;
    for (let i = 0; i < R; i++) { const z = z0 + 0.25 + i * step, za = z + step * 0.4, zb = z + step * 0.55, zc = z + step * 0.85, zd = z + step; const prof: [number, number][] = [[z, 0], [za, 0], [zb, dep], [zc, dep], [zd, 0]]; for (let j = 0; j < 4; j++) { const [a, da] = prof[j], [b, db] = prof[j + 1]; quad([x1 - da, y0, a], [x1 - da, y1, a], [x1 - db, y1, b], [x1 - db, y0, b], s); quad([x0 + da, y0, a], [x0 + db, y0, b], [x0 + db, y1, b], [x0 + da, y1, a], s); } }
    for (const [a, b] of [[z0, z0 + 0.25], [z1 - 0.25, z1]]) { quad([x1, y0, a], [x1, y1, a], [x1, y1, b], [x1, y0, b], s); quad([x0, y0, a], [x0, y0, b], [x0, y1, b], [x0, y1, a], s); }
    quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], s); quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], s); quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], s); quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], s);
    for (const x of [-0.95, -0.35, 0.35, 0.95]) for (const [z, o] of [[z1, 0.05], [z0, -0.05]]) quad([cx + x - 0.035, y0, z + o], [cx + x + 0.035, y0, z + o], [cx + x + 0.035, y1, z + o], [cx + x - 0.035, y1, z + o], s + 2);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aBox', new THREE.Float32BufferAttribute(K, 1)); return g;
}
/** Same palette and integer hash as the stacked containers in facadeMain.ts, so a box keeps its colour when it is knocked off the pile. */
const BOX_RGB = [[0.42, 0.06, 0.04], [0.03, 0.14, 0.32], [0.5, 0.22, 0.03], [0.05, 0.24, 0.13], [0.55, 0.54, 0.5], [0.34, 0.06, 0.16], [0.06, 0.26, 0.3], [0.48, 0.38, 0.05]];
const ihash = (x: number) => { x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); return (x ^ (x >>> 16)) >>> 0; };
const boxColor = (layout: CityLayout, struct: number, cell: number, half: number) => { const s = layout.structures[struct], l = cell - s.cell0, iz = Math.floor(l / s.nx) % s.nz, iy = Math.floor(l / (s.nx * s.nz)); const h = ihash(Math.imul(iy * 37 + iz * 7 + half, 73856093) ^ Math.imul(struct, 19349663) ^ Math.imul(9, 83492791)); return BOX_RGB[Math.floor(((h & 0xffff) / 65535) * 7.99)]; };

/*
 * What a crash does to a car. Every vehicle remembers its two worst hits (where from, how deep), so a car that is rear-ended and then rammed from the
 * side shows both: crush zones, a buckled bonnet, bent chassis, splayed wheels, a flattened roof, flaking paint, missing windows, a cabin on fire.
 * All of it happens in the vertex and fragment shader of the ordinary models. Plus the bits that come off: bonnets, bumpers and runaway wheels.
 */
// ───────────────────────────── Compound damage: shader ─────────────────────────────

const TYPES = 24;
/** aState: crumple, burnt, lights, seed. aHitA/B: direction the blow came from (car space), depth. aWear: roof height left, windows gone, fire, bits + 64 * type; bits 0-3 = wheels off, 4 = bonnet off. aWheel: hub x, hub z, radius, index + 1. */
const CAR_GLSL = /* glsl */ `
attribute vec4 aHitA, aHitB, aWear, aWheel; uniform vec4 uCar[${TYPES}]; // half width, height, half length, windscreen foot (z)
void carCrush(inout vec3 p, vec4 h, vec4 car, float s, inout float dent) {
  float l = length(h.xz); if (h.w < 0.01 || l < 0.3) return;
  vec2 d = h.xz / l, x = vec2(-d.y, d.x); float yn = p.y / car.y, end = abs(d.y), ea = abs(d.x) * car.x + end * car.z, ev = end * car.x + abs(d.x) * car.z, u = dot(p.xz, d), v = dot(p.xz, x);
  float w = v / 1.15 - (fract(s * 7.31) - 0.5) * 0.95 * ev / 1.15, k = h.w * mix(exp(-w * w), 1.0, 0.4 * end), lim = ea * mix(0.55, 0.44, end); // off-centre: one corner always gets the worst of it
  float depth = lim * (1.0 - exp(-k * mix(0.62, 1.25, end) / lim)) * mix(1.0, 0.6, smoothstep(0.55, 1.0, yn)), zone = depth * 2.3 + 0.15, t = clamp((u - ea + zone) / zone, 0.0, 1.25);
  float fold = t * (1.0 - 0.6 * t); p.xz += -d * depth * t * t + x * sign(v) * depth * 0.2 * fold; p.y += depth * fold * (0.30 * yn + 0.24 * sin(u * 12.0 + v * 2.5 + s * 20.0) * smoothstep(0.2, 0.6, yn));
  if (d.y < -0.4) { float th = clamp((p.z + car.z - depth) / max(car.w + car.z - depth, 0.2), 0.0, 1.0); p.y += min(depth, 0.7) * 0.75 * sin(3.1416 * th) * (1.0 - 0.45 * p.x * p.x / (car.x * car.x)) * smoothstep(0.42, 0.56, yn) * step(p.z, car.w); } // the bonnet folds up like a tent
  dent = max(dent, clamp(depth * 1.9, 0.0, 1.0) * smoothstep(0.0, 0.45, t));
}
vec3 carShape(vec3 p, vec4 st, out float dent) {
  dent = 0.0; float c = st.x, s = st.w, q = aWear.x; int id = int(aWear.w + 0.5); vec4 car = uCar[id >> 6];
  if (car.x == 0.0) return vec3(p.x, p.y * q, p.z);
  if (c < 0.002 && aHitA.w < 0.002 && q > 0.995 && (id & 31) == 0) return p;
  bool wheel = aWheel.w > 0.5; vec3 hub = vec3(aWheel.x, aWheel.z, aWheel.y), b = wheel ? hub : p; float m = smoothstep(0.35, 1.25, c), side = s > 0.5 ? 1.0 : -1.0, low = smoothstep(0.1, 0.75, b.y);
  if (car.w > -car.z && (id & 16) != 0 && !wheel) b.y -= 0.17 * smoothstep(0.50, 0.58, b.y / car.y) * smoothstep(-car.z + 0.16, -car.z + 0.34, b.z) * smoothstep(car.w, car.w - 0.16, b.z) * smoothstep(car.x * 0.78, car.x * 0.64, abs(b.x)); // engine bay
  carCrush(b, aHitA, car, s, dent); carCrush(b, aHitB, car, fract(s * 3.7 + 0.31), dent);
  if (q < 0.995) { float n = q + rudN3(b * 0.9 + s * 40.0).y * 0.5 * (1.0 - q) * smoothstep(0.3, 0.9, b.y / car.y); b.y *= mix(1.0, clamp(n, 0.28, 1.0), smoothstep(0.0, 0.8, b.y / car.y)); b.xz *= 1.0 + vec2(0.17, 0.05) * (1.0 - q); dent = max(dent, (1.0 - q) * 1.2 * low); }
  float zn = b.z / car.z, tw = (fract(s * 13.7) - 0.5) * 0.62 * m * zn;
  b.x += side * 0.15 * m * car.z * (zn * zn - 0.33); b.y += (fract(s * 5.3) > 0.45 ? 0.10 : 0.03) * m * car.z * zn * zn; b.xy += vec2(-tw * (b.y - 0.35), max(tw * b.x, -b.y * 0.6)); b.z *= 1.0 - 0.24 * smoothstep(0.7, 1.3, c); // bent, twisted, and in the end short
  if (wheel) {
    vec3 r = p - hub; float i = aWheel.w, h1 = fract(s * 17.0 + i * 0.37), broke = clamp(c * 1.3 - 0.35 + (h1 - 0.5) * 0.9, 0.0, 1.0) + (1.0 - q) * 1.3, lean = broke * (0.35 + 0.5 * h1) * sign(hub.x), steer = (hub.z < 0.0 ? 0.7 : 0.25) * (fract(h1 * 9.0) - 0.5) * min(1.0, broke * 2.0);
    if (i < 4.5 && ((id >> (int(i) - 1)) & 1) != 0) r *= 0.0; else if (st.y > 0.5 && length(r.yz) > hub.y * 0.72) r.yz *= mix(1.0, 0.74, smoothstep(0.5, 0.85, st.y)); // tyres burn away
    float cs = cos(lean), sn = sin(lean); r.xy = vec2(r.x * cs - r.y * sn, r.x * sn + r.y * cs); cs = cos(steer); sn = sin(steer); r.xz = vec2(r.x * cs + r.z * sn, -r.x * sn + r.z * cs);
    b.y = min(b.y, hub.y); b.y = mix(b.y, hub.y * max(cos(lean), 0.35), min(broke, 1.0)); return b + r;
  }
  float a = (c * 0.16 + dent * 0.20) * low; vec3 o = vec3(s * 91.7, s * 47.3, s * 71.9), n1 = rudN3(p * 0.85 + o), n2 = abs(rudN3(p * 2.1 + o.zxy)); // broad swells, then sharp creases
  b += a * n1 * vec3(1.0, 0.55, 1.1) + a * (0.35 - n2) * vec3(0.75, 0.9, 0.75); dent = clamp(dent + c * 0.35 * smoothstep(0.2, 0.7, n2.x + n2.y * 0.6), 0.0, 1.3);
  b.y = max(b.y, 0.03); return b;
}
`;
const BODY_FRAG = /* glsl */ `
if (vCar.x > 0.0) {
  float cr = rCrush, hurt = clamp(vDent * 1.1 + cr * 0.4, 0.0, 1.4), n3 = rudN1(vRObj * 5.3 + rPhase * 3.0), sk = rudN1(vRObj * vec3(2.6, 23.0, 1.5) + rPhase * 5.0), up = normalize(vRNrm).y;
  vec3 eye = normalize(vEyeO);
  bool bay = (int(vCar.w) & 16) != 0 && up > 0.3 && vRObj.z < vCar.z - 0.05 && vRObj.z > -vCar.y + 0.28 && abs(vRObj.x) < vCar.x * 0.70 && vRSurf.x > 0.5;
  if (bay) { // what was under the bonnet: a block, a battery, hoses
    vec2 q = vRObj.xz + eye.xz * 0.22 + 7.0, id = floor(q * vec2(3.1, 3.9)), f = fract(q * vec2(3.1, 3.9)); float h = rudH1(vec3(id, 3.0)), e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    diffuseColor.rgb = mix(vec3(0.012), mix(vec3(0.05), vec3(0.23, 0.225, 0.22), step(0.62, h)), smoothstep(0.03, 0.10, e) * step(0.25, h)) * (0.4 + 0.8 * n3); rMetal = step(0.62, h) * 0.8; rRough = 0.5 + 0.3 * h;
  } else if (vRSurf.x > 0.5) { // paint cracks off where the metal bends: primer first, then steel
    if (abs(up) > 0.6) sk = rudN1(vRObj * vec3(21.0, 2.6, 1.3) + rPhase * 5.0);
    float k = min(hurt, 1.05) * 0.44 - mix(sk, n3, 0.30), clean = 1.0 - smoothstep(0.08, 0.45, rBurn); diffuseColor.rgb *= 1.0 - 0.42 * min(hurt, 1.0) * smoothstep(0.3, 0.8, rN);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.195, 0.19), smoothstep(0.03, 0.09, k) * 0.85 * clean); float bare = smoothstep(0.09, 0.17, k) * clean; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.44, 0.42, 0.40) * (0.5 + 0.7 * sk), bare); rMetal = mix(rMetal, 0.8, bare); rRough = mix(rRough, 0.46, bare);
  } else if (rGlass) {
    float gone = vWear.y * smoothstep(0.30, 0.33, rudN1(vRObj * 2.3 + rPhase * 9.0) * 0.72 + rudN1(vRObj * 13.0 + rPhase) * 0.28);
    if (gone > 0.0) { // an empty window: parallax onto the seats, or onto the fire
      vec3 q = vRObj + eye * 0.5; float seat = smoothstep(0.30, 0.24, abs(abs(q.x) - 0.38)) * smoothstep(0.16, 0.10, abs(fract(q.z / 0.95 + 0.4) - 0.5) * 0.95) * smoothstep(vCar.x * 1.42, vCar.x * 1.34, q.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.006) + 0.045 * seat, gone); rRough = mix(rRough, 0.95, gone);
      float fl = rudN1(vec3(q.x * 2.6, q.y * 2.2 - uRudTime * 3.4, q.z * 2.6) + rPhase); rEmit += vec3(11.0, 2.7, 0.35) * gone * vWear.z * pow(smoothstep(0.18, 0.86, fl), 2.0) * (1.0 - 0.85 * seat);
    }
    rRough = mix(rRough, 0.35, vWear.y * (1.0 - gone));
  }
  if (rCode > 0.1) { float dead = smoothstep(0.25, 0.45, vDent); rEmit *= 1.0 - dead; diffuseColor.rgb *= 1.0 - 0.6 * dead; }
  if (vWear.z > 0.01) { float s1 = rudN1(vRObj * 3.1 + vec3(0.0, -uRudTime * 0.7, rPhase)), s2 = rudN1(vRObj * 11.0 + vec3(0.0, -uRudTime * 2.1, 3.0)); rEmit += vec3(14.0, 2.6, 0.25) * vWear.z * (bay ? pow(smoothstep(0.30, 0.80, s1 * 0.6 + s2 * 0.4), 2.0) * 2.0 : pow(smoothstep(0.07, 0.0, abs(s1 - 0.5)) * smoothstep(0.40, 0.75, s2), 1.5) * smoothstep(0.52, 0.72, rudN1(vRObj * 1.3 + rPhase * 2.0)) * smoothstep(0.12, 0.5, rBurn) * 0.8); } // fire eats out through the seams
  gHurt = clamp(vDent * 1.15 + max(0.0, cr - 0.45) * 0.45, 0.0, 1.2) * step(0.1, vRSurf.x + step(0.065, vRSurf.y));
}
`;
const NORMAL_FRAG = /* glsl */ `
if (vCar.x > 0.0 && gHurt > 0.01) { vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), fn = normalize(cross(px, py)); normal = normalize(mix(normal, fn, min(gHurt * 1.2, 0.62)));
  float fw = max(length(px), length(py)), amp = min(gHurt, 1.0) * smoothstep(0.10, 0.015, fw); if (amp > 0.02) { // creases: slope of a ridged noise in car space
    vec3 q = vRObj * vec3(4.3, 6.1, 3.2) + rPhase * 7.0; float r0 = abs(rudN1(q) - 0.5), e = 0.12; vec3 g = (vec3(abs(rudN1(q + vec3(e, 0.0, 0.0)) - 0.5), abs(rudN1(q + vec3(0.0, e, 0.0)) - 0.5), abs(rudN1(q + vec3(0.0, 0.0, e)) - 0.5)) - r0) / e * vec3(4.3, 6.1, 3.2);
    vec3 r1 = cross(py, normal), r2 = cross(normal, px); float dt = dot(px, r1); normal = normalize(abs(dt) * normal - sign(dt) * (dot(g, dFdx(vRObj)) * r1 + dot(g, dFdy(vRObj)) * r2) * 0.075 * amp); } }
`;

/** Material and shadow caster for every vehicle. `types` fixes the order of the uCar table; the slot after the last one is the far box (never deformed). */
function wreckMaterials(types: readonly VehicleType[], models: ModelLibrary): { mat: THREE.Material; depth: THREE.Material; bonnet: Float32Array } {
  const car = Array.from({ length: TYPES }, () => new THREE.Vector4(0, 1, 1, -1e3)), bonnet = new Float32Array(types.length), uCar = { value: car };
  types.forEach((t, i) => { const S = VEHICLES[t], z = windscreen(models.vehicle(t, 0), S.h, S.l / 2); bonnet[i] = z; car[i].set(S.w / 2, S.h, S.l / 2, z); });
  const swap = (src: string, from: string, to: string) => { if (!src.includes(from)) console.warn('[wrecks] surface shader changed, missing:', from.slice(0, 60)); return src.replace(from, () => to); };
  const mat = makeSurfMaterial({ crumple: true, instancedPaint: true }), base = mat.onBeforeCompile; mat.customProgramCacheKey = () => 'wreck';
  mat.onBeforeCompile = (s, r) => {
    base.call(mat, s, r); s.uniforms.uCar = uCar;
    s.vertexShader = swap(swap(s.vertexShader, '#include <uv_pars_vertex>', `#include <uv_pars_vertex>\n${CAR_GLSL}\nvarying float vDent; varying vec3 vWear, vEyeO, vRNrm; flat varying vec4 vCar;`), 'vec3 transformed = rudCrumple(position, vRState.x, vRState.w, uFeature);', /* glsl */ `
      vec3 transformed = carShape(position, aState, vDent); { int id = int(aWear.w + 0.5); vec4 k = uCar[id >> 6]; vCar = vec4(k.x, k.z, k.w, float(id & 63)); vWear = aWear.xyz; vRNrm = normal; if (vCar.x > 0.0) vCar.x = k.x; mat3 im = mat3(instanceMatrix); vEyeO = transpose(im) * ((instanceMatrix * vec4(transformed, 1.0)).xyz - cameraPosition);
      float fr = position.z / k.z * 0.5 + 0.5; if (k.x > 0.0) vRState.y = clamp(aState.y * 2.2 - (1.0 - aState.y) * fr * 1.1, 0.0, 0.96) * step(0.001, aState.y); }`); // the fire works its way back from the engine
    s.fragmentShader = swap(swap(swap(s.fragmentShader, '#include <uv_pars_fragment>', '#include <uv_pars_fragment>\nvarying float vDent; varying vec3 vWear, vEyeO, vRNrm; flat varying vec4 vCar; float gHurt = 0.0;'), 'float roughnessFactor = rRough;', BODY_FRAG + 'float roughnessFactor = rRough;'),
      'if (rCrush > 0.01) { vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); normal = normalize(mix(normal, fn, min(rCrush * 1.6, 0.85))); }', NORMAL_FRAG);
  };
  const depth = makeSurfDepthMaterial(), dBase = depth.onBeforeCompile; depth.customProgramCacheKey = () => 'wreckdepth';
  depth.onBeforeCompile = (s, r) => { dBase.call(depth, s, r); s.uniforms.uCar = uCar; s.vertexShader = swap(swap(s.vertexShader, '#include <uv_pars_vertex>', `#include <uv_pars_vertex>\n${CAR_GLSL}`), 'vec3 transformed = rudCrumple(position, aState.x, aState.w, 1.000);', 'float dent_; vec3 transformed = carShape(position, aState, dent_);'); };
  return { mat, depth, bonnet };
}

// ───────────────────────────── Compound damage: reading the models ─────────────────────────────

/** Foot of the windscreen: where the bonnet ends. -1000 for anything flat-nosed. */
function windscreen(g: THREE.BufferGeometry, h: number, hl: number): number {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), s = g.getAttribute('aSurf'); let z = 1e3;
  for (let i = 0; i < p.count; i++) if (s.getY(i) < 0.065 && s.getX(i) < 0.5 && s.getZ(i) < 0.5 && s.getW(i) < 0.1 && n.getZ(i) < -0.2 && p.getY(i) > h * 0.5 && Math.abs(p.getX(i)) < 0.7) z = Math.min(z, p.getZ(i));
  return z < 1e3 && z + hl > 0.75 ? z - 0.04 : -1e3;
}
/** aWheel per vertex: connected pieces that are as high as they are long and touch the road are tyres; whatever sits inside their bounds turns with them. */
function markWheels(g: THREE.BufferGeometry): { attr: THREE.BufferAttribute; hubs: [number, number, number][] } {
  const p = g.getAttribute('position'), n = p.count, ix = g.index!, root = new Int32Array(n).map((_, i) => i), out = new Float32Array(n * 4), box = new Map<number, number[]>();
  const find = (i: number) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < ix.count; i += 3) { const a = find(ix.getX(i)); root[find(ix.getX(i + 1))] = a; root[find(ix.getX(i + 2))] = a; }
  for (let i = 0; i < n; i++) { const r = find(i), x = p.getX(i), y = p.getY(i), z = p.getZ(i), b = box.get(r); if (b) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.min(b[2], z); b[3] = Math.max(b[3], x); b[4] = Math.max(b[4], y); b[5] = Math.max(b[5], z); } else box.set(r, [x, y, z, x, y, z]); }
  const tyres = [...box.values()].filter((b) => b[1] < 0.08 && b[4] > 0.45 && b[4] < 1.2 && Math.abs(b[5] - b[2] - b[4] + b[1]) < 0.12 && b[3] - b[0] < 0.8 && b[0] * b[3] > 0), hubs: [number, number, number][] = [];
  const wheels: number[][] = []; for (const t of tyres) { const w = wheels.find((o) => Math.abs(o[2] - t[2]) < 0.2 && Math.abs(o[0] + o[3] - t[0] - t[3]) < 0.6); if (w) for (let k = 0; k < 6; k++) w[k] = k < 3 ? Math.min(w[k], t[k]) : Math.max(w[k], t[k]); else wheels.push([...t]); }
  wheels.sort((a, b) => a[2] - b[2] || a[0] - b[0]); for (const b of wheels) hubs.push([(b[0] + b[3]) / 2, (b[2] + b[5]) / 2, b[4] / 2]);
  const of = new Map<number, number>(); for (const [r, b] of box) { const k = wheels.findIndex((w) => b[0] > w[0] - 0.08 && b[3] < w[3] + 0.08 && b[1] > w[1] - 0.03 && b[4] < w[4] + 0.03 && b[2] > w[2] - 0.03 && b[5] < w[5] + 0.03); if (k >= 0) of.set(r, k); }
  for (let i = 0; i < n; i++) { const k = of.get(find(i)); if (k !== undefined) out.set([hubs[k][0], hubs[k][1], hubs[k][2], k + 1], i * 4); }
  return { attr: new THREE.BufferAttribute(out, 4), hubs };
}

// ───────────────────────────── Compound damage: memory ─────────────────────────────

/** Damage as the eye sees it: eased towards what the simulation says, with the directions of the blows worked out from sudden changes of velocity. */
class Damage {
  /** Eased values for the shader, by vehicle. */
  readonly crumple: Float32Array; readonly burnt: Float32Array; readonly squash: Float32Array; readonly fire: Float32Array; readonly hits: Float32Array; readonly bits: Uint8Array;
  private aim: Float32Array; private seen: Float32Array; private vel: Float32Array; private q = new THREE.Quaternion(); private v = new THREE.Vector3();
  constructor(readonly n: number) { const f = (k = 1) => new Float32Array(n * k); this.crumple = f(); this.burnt = f(); this.squash = f().fill(1); this.fire = f(); this.hits = f(8); this.bits = new Uint8Array(n); this.aim = f(2); this.seen = f(); this.vel = f(3); }
  /** Call every frame for an awake vehicle. ease = how much of the way to go this frame, dt = scaled seconds. */
  follow(i: number, b: BodyState, ease: number, dt: number): void {
    const { hits, aim, vel } = this, o = i * 8, v = i * 3, rise = b.crumple - this.seen[i];
    if (rise > 0.004) {
      this.seen[i] = b.crumple; const p = this.v.set(vel[v] - b.vel[0], (vel[v + 1] - b.vel[1]) * 0.6, vel[v + 2] - b.vel[2]), dv = p.length();
      if (dv > 1.5) {
        p.divideScalar(dv).applyQuaternion(this.q.set(-b.quat[0], -b.quat[1], -b.quat[2], b.quat[3])); const k = Math.min(1.1, rise * 1.5 + Math.min(0.35, dv * 0.012)), A = hits[o] * p.x + hits[o + 1] * p.y + hits[o + 2] * p.z, B = hits[o + 4] * p.x + hits[o + 5] * p.y + hits[o + 6] * p.z;
        const s = aim[i * 2] === 0 || (A > 0.72 && A >= B) ? 0 : aim[i * 2 + 1] === 0 || B > 0.72 ? 1 : aim[i * 2] < aim[i * 2 + 1] ? 0 : 1, w = aim[i * 2 + s], h = o + s * 4; // same side: deeper; new side: second dent; third side: into the shallower one
        p.multiplyScalar(k).add(TMP.set(hits[h], hits[h + 1], hits[h + 2]).multiplyScalar(w)).normalize(); hits[h] = p.x; hits[h + 1] = p.y; hits[h + 2] = p.z; aim[i * 2 + s] = Math.min(1.5, w + k);
      }
    }
    vel[v] = b.vel[0]; vel[v + 1] = b.vel[1]; vel[v + 2] = b.vel[2];
    this.crumple[i] += (b.crumple - this.crumple[i]) * ease; this.squash[i] += ((b.squash ?? 1) - this.squash[i]) * ease; hits[o + 3] += (aim[i * 2] - hits[o + 3]) * ease; hits[o + 7] += (aim[i * 2 + 1] - hits[o + 7]) * ease;
    if (b.burning) this.burnt[i] = Math.min(0.96, this.burnt[i] + dt * 0.2 * (1.25 - this.burnt[i])); this.fire[i] += ((b.burning ? 1 - 0.55 * this.burnt[i] : 0) - this.fire[i]) * Math.min(1, dt * 3);
  }
  /** What it was doing before it woke up, so that the first blow has a direction. */
  moving(i: number, vx: number, vz: number): void { this.vel[i * 3] = vx; this.vel[i * 3 + 2] = vz; }
  reset(): void { this.crumple.fill(0); this.burnt.fill(0); this.squash.fill(1); this.fire.fill(0); this.hits.fill(0); this.bits.fill(0); this.aim.fill(0); this.seen.fill(0); this.vel.fill(0); }
}
const TMP = new THREE.Vector3();

// ───────────────────────────── Compound damage: bits that come off ─────────────────────────────

const enum Bit { Bonnet, Bumper, Wheel }
/** Folded sheet with a dark underside, or a bumper bar with its foam showing. */
function sheet(bumper: boolean): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], C: number[] = [], S: number[] = [], nu = bumper ? 14 : 8, nv = bumper ? 4 : 7, at = (u: number, v: number, d: number): THREE.Vector3 => {
    if (bumper) { const a = v * Math.PI * 0.95 - 0.35, r = 0.13 - d; return new THREE.Vector3((u - 0.5) * 1.78 * (1 - 0.02 * v), Math.sin(a) * r * 1.35 + 0.03 * Math.sin(u * 9), -Math.cos(a) * r + (u - 0.5) ** 2 * 0.85 + 0.12 * Math.max(0, u - 0.62)); }
    const f = Math.abs(v - 0.52), k = 0.62 + 0.10 * v; return new THREE.Vector3((u - 0.5) * 2 * k * (1 - 0.06 * Math.sin(v * 3.1)), 0.24 - f * 0.55 + 0.05 * (1 - (u * 2 - 1) ** 2) + 0.05 * Math.sin(u * 7 + v * 5) - d, (v - 0.5) * 0.98);
  };
  for (const back of [0, 1]) for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const q = [at(i / nu, j / nv, back * 0.018), at(i / nu, (j + 1) / nv, back * 0.018), at((i + 1) / nu, (j + 1) / nv, back * 0.018), at((i + 1) / nu, j / nv, back * 0.018)]; if (back !== +bumper) q.reverse();
    const n = q[1].clone().sub(q[0]).cross(q[3].clone().sub(q[0])).normalize(); for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...q[k].toArray()); N.push(n.x, n.y, n.z); C.push(...(back ? [0.05, 0.05, 0.052, 0.6] : [0.95, 0.95, 0.95, 1])); S.push(back ? 0 : 1, back ? 0.8 : 0.34, 0, 0); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('aSurf', new THREE.Float32BufferAttribute(S, 4)); return g;
}
interface Piece { kind: Bit; on: boolean; rest: boolean; age: number; s: number; p: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; q: THREE.Quaternion; roll: number; yaw: number; tilt: number; rgb: THREE.Color }

class Parts {
  readonly object = new THREE.Group();
  private pool: Piece[]; private next = 0; private mesh: THREE.InstancedMesh[]; private live = 0; private n = new Int32Array(3); private wheelR: number;
  private m = new THREE.Matrix4(); private a = new THREE.Vector3(); private j = new THREE.Vector3(); private s = new THREE.Vector3(); private dq = new THREE.Quaternion(); private e = new THREE.Euler();
  constructor(models: ModelLibrary, cap: number, shadow: boolean) {
    const wheel = models.debris('wheel', 1); wheel.computeBoundingBox(); this.wheelR = wheel.boundingBox!.max.y || 0.42; const mat = makeSurfMaterial({ instancedPaint: true }), depth = plainDepth();
    this.pool = Array.from({ length: cap }, () => ({ kind: Bit.Bonnet, on: false, rest: true, age: 0, s: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion(), roll: 0, yaw: 0, tilt: 0, rgb: new THREE.Color() }));
    this.mesh = [sheet(false), sheet(true), wheel].map((g, i) => { const m = new THREE.InstancedMesh(g, mat, cap); m.setColorAt(0, new THREE.Color(1, 1, 1)); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor!.setUsage(THREE.DynamicDrawUsage); m.name = 'part' + i; m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; m.customDepthMaterial = depth; this.object.add(m); return m; });
  }
  private take(kind: Bit, x: number, y: number, z: number, vx: number, vy: number, vz: number, seed: number): Piece {
    const o = this.pool[this.next]; this.next = (this.next + 1) % this.pool.length; o.kind = kind; o.on = true; o.rest = false; o.age = 0; o.s = 1; o.p.set(x, y, z); const h = Math.hypot(vx, vz), k = h > 24 ? 24 / h : 1; o.v.set(vx * k, Math.min(vy, 16), vz * k);
    o.w.set((hash2(seed, 31) - 0.5) * 13, (hash2(seed, 32) - 0.5) * 8, (hash2(seed, 33) - 0.5) * 13); this.live++; return o;
  }
  /** Something just hit this car hard: shed what is loose. Returns the new wheel/bonnet bits. */
  shed(b: BodyState, d: VehicleDef, bits: number, hubs: readonly [number, number, number][], bonnet: number, force: number, seed: number): number {
    const S = VEHICLES[d.type], r = hash2(seed, 41), Q = this.dq.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]), at = (x: number, y: number, z: number) => this.a.set(x, y - b.hy, z).applyQuaternion(Q), v = b.vel, up = 3.5 + 6 * force * hash2(seed, 42);
    if (bonnet > -100 && !(bits & 16) && r < 0.5) { const p = at(0, S.h * 0.68, (bonnet - S.l / 2) / 2), o = this.take(Bit.Bonnet, b.pos[0] + p.x, b.pos[1] + p.y + 0.25, b.pos[2] + p.z, v[0] * 0.6 + (r - 0.25) * 8, up + 3, v[2] * 0.6 + (hash2(seed, 43) - 0.5) * 6, seed); o.q.copy(Q); o.rgb.setHex(d.color); return bits | 16; }
    if (r < 0.72 && S.l < 7) { const end = hash2(seed, 44) < 0.65 ? -1 : 1, p = at(0, 0.45, end * S.l * 0.5), o = this.take(Bit.Bumper, b.pos[0] + p.x, Math.max(0.3, b.pos[1] + p.y), b.pos[2] + p.z, v[0] * 0.7 + (hash2(seed, 45) - 0.5) * 9, up * 0.8, v[2] * 0.7 + (hash2(seed, 46) - 0.5) * 9, seed); o.q.copy(Q); if (end > 0) o.q.multiply(HALF); o.rgb.setHex(d.color); return bits; }
    const k = Math.floor(hash2(seed, 47) * Math.min(4, hubs.length)), h = hubs[k]; if (!h || bits & (1 << k)) return bits;
    const p = at(h[0], h[2], h[1]), o = this.take(Bit.Wheel, b.pos[0] + p.x, Math.max(h[2], b.pos[1] + p.y), b.pos[2] + p.z, v[0], up * 0.7, v[2], seed), sp = Math.hypot(v[0], v[2]); // off down the road, faster than the car it came from
    o.s = h[2] / this.wheelR; o.yaw = sp > 2 ? Math.atan2(-v[0], -v[2]) + (hash2(seed, 48) - 0.5) * 1.1 : hash2(seed, 48) * 6.28; o.w.x = Math.min(24, 5 + sp * 1.15 + 5 * force); o.w.y = 1.5 + 3.5 * hash2(seed, 49); o.tilt = (hash2(seed, 50) - 0.5) * 0.3; o.roll = 0; o.rgb.setRGB(1, 1, 1); return bits | (1 << k);
  }
  private step(o: Piece, dt: number): void {
    const wet = o.p.z > 456, floor = wet ? -4 : 0.02; o.age += dt; o.v.y -= GRAVITY * dt;
    if (o.kind === Bit.Wheel) { // rolls, bounces, wobbles, lies down
      const r = this.wheelR * o.s, sp = o.w.x; o.p.x -= Math.sin(o.yaw) * sp * dt; o.p.z -= Math.cos(o.yaw) * sp * dt; o.p.y += o.v.y * dt; o.roll += (sp / r) * dt; const tired = Math.max(0, o.age - o.w.y);
      o.yaw += Math.sin(o.tilt) * dt * (1.2 + 6 / (sp + 1)); if (tired > 0) { o.w.x *= Math.exp(-dt * 0.9); o.tilt += Math.sign(o.tilt || 1) * dt * Math.min(2.6, 0.25 + tired * 1.3); } o.tilt = Math.max(-1.5, Math.min(1.5, o.tilt));
      const low = floor + r * Math.max(Math.cos(o.tilt), 0.26); if (o.p.y < low) { o.p.y = low; o.v.y = o.v.y < -2 ? -o.v.y * 0.52 : 0; if (Math.abs(o.tilt) > 1.45) o.w.x *= Math.exp(-dt * 6); }
      if ((Math.abs(o.tilt) >= 1.5 && o.w.x < 0.2 && o.v.y === 0) || o.age > 14) o.rest = true; o.q.setFromEuler(this.e.set(-o.roll, o.yaw, o.tilt, 'YZX')); return;
    }
    o.p.addScaledVector(o.v, dt); const w = o.w.length(); if (w > 1e-3) o.q.premultiply(this.dq.setFromAxisAngle(this.a.copy(o.w).divideScalar(w), w * dt)).normalize();
    const X = o.kind === Bit.Bonnet ? 0.62 : 0.88, Z = o.kind === Bit.Bonnet ? 0.48 : 0.12, I = (X * X + Z * Z) / 4; let touch = 0; // a plate on four corners
    for (let c = 0; c < 4; c++) {
      const a = this.a.set(c & 1 ? X : -X, 0, c & 2 ? Z : -Z).applyQuaternion(o.q), y = o.p.y + a.y - floor; if (y > 0) continue; touch++; o.p.y -= y * 0.5;
      const vy = o.v.y + o.w.z * a.x - o.w.x * a.z; if (vy >= 0) continue; const vx = o.v.x + o.w.y * a.z - o.w.z * a.y, vz = o.v.z + o.w.x * a.y - o.w.y * a.x, jn = (-(vy < -2 ? 1.36 : 1) * vy) / (1 + (a.x * a.x + a.z * a.z) / I), t = Math.hypot(vx, vz), jt = t > 1e-3 ? Math.min(jn * 0.5, t * 0.35) / t : 0, J = this.j.set(-vx * jt, jn, -vz * jt);
      o.v.add(J); o.w.x += (a.y * J.z - a.z * J.y) / I; o.w.y += (a.z * J.x - a.x * J.z) / I; o.w.z += (a.x * J.y - a.y * J.x) / I;
    }
    if (touch) { const k = Math.exp(-dt * (touch > 2 ? 6 : 1.5)); o.w.multiplyScalar(k); o.v.x *= k; o.v.z *= k; } o.w.clampLength(0, 17);
    if ((touch && o.age > 0.8 && o.v.lengthSq() < 0.1 && o.w.lengthSq() < 0.1) || o.age > 9) o.rest = true;
  }
  update(dt: number, cam: THREE.Vector3): void {
    if (!this.live) return; const n = this.n.fill(0), M = this.mesh; dt = Math.min(dt, 0.06);
    for (const o of this.pool) {
      if (!o.on) continue; if (!o.rest && dt > 0) { const k = dt > SIM_DT * 1.5 ? 2 : 1; for (let i = 0; i < k; i++) this.step(o, dt / k); }
      if (o.p.distanceToSquared(cam) > 260 * 260) continue; const m = M[o.kind], i = n[o.kind]++; m.setMatrixAt(i, this.m.compose(o.p, o.q, this.s.setScalar(o.s))); m.instanceColor!.setXYZ(i, o.rgb.r, o.rgb.g, o.rgb.b);
    }
    for (let k = 0; k < 3; k++) { const m = M[k]; m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = n[k] > 0; }
  }
  shadows(on: boolean): void { for (const m of this.mesh) m.castShadow = on; }
  reset(): void { for (const o of this.pool) o.on = false; for (const m of this.mesh) { m.count = 0; m.visible = false; } this.live = this.next = 0; }
}
const HALF = new THREE.Quaternion(0, 1, 0, 0);

// ───────────────────────────── Module ─────────────────────────────

const LOD0 = { low: 17, medium: 46, high: 62, ultra: 95 } as const, LOD1 = { low: 70, medium: 135, high: 210, ultra: 330 } as const, SHADOWED = { low: false, medium: true, high: true, ultra: true } as const;
const LAMP_Y: Partial<Record<VehicleType, number>> = { bus: 0.85, schoolbus: 1.0, semi: 1.0, tanker: 1.0, boxtruck: 0.95, garbage: 1.0, mixer: 1.05, rv: 0.85, pickup: 0.95, van: 0.85, suv: 0.85, sports: 0.58, foodtruck: 0.85, icecream: 0.85, forklift: 1.6 };

export function createTraffic(layout: CityLayout, models: ModelLibrary, quality: Quality): RenderModule {
  const V = layout.vehicles, N = V.length, object = new THREE.Group(); object.name = 'traffic'; let q = quality;
  const types = [...new Set(V.map((v) => v.type))], { mat, depth, bonnet } = wreckMaterials(types, models), EXTRA = ['aHitA', 'aHitB', 'aWear'];
  const count = new Map<VehicleType, number>(); for (const v of V) count.set(v.type, (count.get(v.type) ?? 0) + 1);
  const buckets: Bucket[] = [], hubs: [number, number, number][][] = []; // buckets[type * 2 + lod]
  for (const t of types) for (const l of [0, 1] as const) { const w = markWheels(models.vehicle(t, l)), b = new Bucket(models.vehicle(t, l), mat, count.get(t)!, true, !l || SHADOWED[quality.tier], depth, EXTRA); b.mesh.geometry.setAttribute('aWheel', w.attr); if (!l) hubs.push(w.hubs); b.mesh.name = `${t}@${l}`; buckets.push(b); object.add(b.mesh); }
  const farB = [false, true].map((b) => new Bucket(farVehicle(b), mat, N, true, SHADOWED[quality.tier], depth, EXTRA)); farB.forEach((b) => { const g = b.mesh.geometry; g.setAttribute('aWheel', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 4), 4)); object.add(b.mesh); }); const isBox = types.map((t) => (SMALL.has(t) ? 0 : 1));
  const maps = cityMaps(layout, quality), lights = lightMesh(N, maps.uniforms.tFbm); object.add(lights.mesh);

  // static per-vehicle data
  const kind = Uint8Array.from(V, (v) => types.indexOf(v.type)), cs = Float32Array.from(V, (v) => Math.cos(v.yaw)), sn = Float32Array.from(V, (v) => Math.sin(v.yaw)), rad = Float32Array.from(V, (v) => VEHICLES[v.type].l / 2), seed = Float32Array.from(V, (_, i) => hash2(i, 11)), rgb = new Float32Array(N * 3);
  const c = new THREE.Color(); V.forEach((v, i) => { c.setHex(v.color); rgb.set([c.r, c.g, c.b], i * 3); });
  const spec = V.map((v) => VEHICLES[v.type]), lampY = Float32Array.from(V, (v) => LAMP_Y[v.type] ?? 0.72);
  // state
  const dmg = new Damage(N), bodyOf = new Int32Array(N).fill(-1), hit = new Float32Array(N).fill(-1), alarm = new Float32Array(N).fill(-1), parts = new Parts(models, quality.tier === 'low' ? 36 : 90, SHADOWED[quality.tier]); object.add(parts.object);
  /** Parked cars start flashing when something touches them, or goes off nearby. */
  const startle = (i: number, now: number) => { if (!V[i].mode && alarm[i] === -1 && seed[i] < 0.7) alarm[i] = now + seed[i] * 0.4; };
  let shedLeft = 0;
  const shed = (b: BodyState, force: number, salt: number) => { const i = b.ref; if (shedLeft <= 0 || b.hidden || cull.distance(b.pos[0], b.pos[1], b.pos[2]) > 260) return; shedLeft--; dmg.bits[i] = parts.shed(b, V[i], dmg.bits[i], hubs[kind[i]], bonnet[kind[i]], force, i * 131 + salt); };

  const boxes = new Bucket(containerGeometry(3.05, 1.3, 6.1), containerMaterial(), 128, true, true, plainDepth()); object.add(boxes.mesh);
  const donut = new THREE.Mesh(models.donut(), makeSurfMaterial()); donut.castShadow = donut.receiveShadow = true; donut.frustumCulled = false; donut.matrixAutoUpdate = false; object.add(donut); const farDonut = new THREE.Mesh(distantDonut(layout), donut.material); farDonut.castShadow = farDonut.receiveShadow = true; donut.customDepthMaterial = farDonut.customDepthMaterial = plainDepth(); farDonut.frustumCulled = farDonut.matrixAutoUpdate = false; object.add(farDonut);
  const cull = new Culler(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), Pp = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), M = new THREE.Matrix4(), Yaxis = new THREE.Vector3(0, 1, 0);
  const pose = (b: BodyState, a: number) => { Pp.set(b.prev[0] + (b.pos[0] - b.prev[0]) * a, b.prev[1] + (b.pos[1] - b.prev[1]) * a, b.prev[2] + (b.pos[2] - b.prev[2]) * a); Q.set(b.prevQuat[0], b.prevQuat[1], b.prevQuat[2], b.prevQuat[3]); Q2.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]); Q.slerp(Q2, a); };

  return {
    object,
    update(f: FrameCtx) {
      const sim = f.sim, bodies = sim.bodies, awake = sim.vehicleAwake, glass = sim.vehicleGlass, a = f.alpha, t = sim.time - SIM_DT * (1 - a), near = LOD0[q.tier], middle = LOD1[q.tier], city = f.phase !== 'orbit' && (sim.world ?? 'city') === 'city';
      object.visible = city; if (!city) return; shedLeft = 4;
      cull.update(f.camera); let nl = 0; const ease = 1 - Math.exp(-f.dt * 16);
      let donutBody: BodyState | null = null;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i]; if (b.kind === 'vehicle') bodyOf[b.ref] = i; else if (b.kind === 'donut') donutBody = b;
        else if (b.kind === 'container' && !b.hidden && boxes.n < 128) {
          pose(b, a); const n = boxes.n++; M.compose(Pp, Q, one); boxes.m.set(M.elements, n * 16); const k0 = boxColor(layout, b.ref, b.cell, 0), k1 = boxColor(layout, b.ref, b.cell, 1), s = boxes.s!; for (let k = 0; k < 3; k++) { boxes.c[n * 3 + k] = k0[k]; s[n * 4 + k] = k1[k]; } s[n * 4 + 3] = b.burning ? 1 : 0;
        }
      }
      boxes.flush();
      for (let i = 0; i < N; i++) {
        const v = V[i], S = spec[i]; let x = v.x, y = v.y, z = v.z, head = 0, tail = 0, scale = 1, lit = 0, fx: number, fy = 0, fz: number; const up = awake[i] !== 0;
        if (up) {
          const b = bodies[bodyOf[i]]; if (!b || b.kind !== 'vehicle' || b.ref !== i || b.hidden) continue; pose(b, a);
          if (hit[i] < 0) { hit[i] = f.time; startle(i, f.time); if (v.mode === 1) { const u = (laneX(v, t) - laneX(v, t - 0.05)) * 20; if (Math.abs(u) < 60) dmg.moving(i, v.axis === 0 ? u : 0, v.axis === 0 ? 0 : u); } }
          dmg.follow(i, b, ease, f.dt); const age = f.time - hit[i], cr = dmg.crumple[i];
          M.compose(Pp, Q, one); const e = M.elements; x = Pp.x - e[4] * b.hy; y = Pp.y - e[5] * b.hy; z = Pp.z - e[6] * b.hy; e[12] = x; e[13] = y; e[14] = z; fx = -e[8]; fy = -e[9]; fz = -e[10];
          if (v.mode && dmg.burnt[i] < 0.15 && y > -2.5) lit = cr > 0.75 ? 0 : cr > 0.35 || age < 0.7 ? (Math.sin(f.time * (31 + 40 * seed[i]) + i) + Math.sin(f.time * 13.7 + i) < -0.5 ? 0.08 : cr > 0.35 ? 0.45 : 1) : 1; // running lights stutter and die with the damage
          head = lit; tail = lit * 1.7;
        } else {
          if (v.mode) {
            const p = laneX(v, t); if (v.axis === 0) x = p; else z = p; lit = 1; head = 1;
            if (v.mode === 1) { const m = S.l / 2 + 1.5; if (inTunnel(layout, v, p - m) && inTunnel(layout, v, p + m)) continue; scale = Math.min(1, Math.min(p - v.lo, v.hi - p) / 5); if (scale <= 0.02) continue; tail = 0.8; }
            else { const w = Math.sin(t * (0.25 + 0.3 * seed[i]) + seed[i] * 60); tail = w > -0.35 ? 1.9 : 0.8; }
          }
          fx = -sn[i]; fz = -cs[i];
        }
        if (alarm[i] >= 0) { const age = f.time - alarm[i]; if (age > 26 || dmg.burnt[i] > 0.15 || dmg.crumple[i] > 0.62 || y < -2.5) alarm[i] = -2; else if (age > 0) { lit = (age * (1.25 + 0.35 * seed[i])) % 1 < 0.5 ? 1 : 0; head = -lit * 0.75; tail = lit * 1.1; } }
        const d = cull.see(x, y + S.h / 2, z, rad[i] + (up ? 6 : 9)); if (d < 0) continue;
        if (lit > 0 || d < 170) { const o = nl++ * 4, P = lights.p, F = lights.f, D = lights.d; P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = head * scale; F[o] = fx; F[o + 1] = fy; F[o + 2] = fz; F[o + 3] = rad[i]; D[o] = S.w / 2; D[o + 1] = lampY[i]; D[o + 2] = tail * scale; D[o + 3] = up ? (Math.abs(y - v.y) < 0.35 && Math.abs(fy) < 0.2 ? 0.6 : 0) : 0.6 * scale; }
        const far = d > near + rad[i]; if (d > 2600) continue; // a couple of pixels: the lights carry it
        const tiny = d > middle + rad[i], B = tiny ? farB[isBox[kind[i]]] : buckets[kind[i] * 2 + (far ? 1 : 0)], n = B.n++, m = B.m, o = n * 16;
        if (up) { const e = M.elements; for (let k = 0; k < 16; k++) m[o + k] = e[k]; }
        else { const C = cs[i] * scale, s = sn[i] * scale; m[o] = C; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = scale; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = s; m[o + 9] = 0; m[o + 10] = C; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1; }
        if (tiny) { const w = S.w, h = S.h, l = S.l; m[o] *= w; m[o + 1] *= w; m[o + 2] *= w; m[o + 4] *= h; m[o + 5] *= h; m[o + 6] *= h; m[o + 8] *= l; m[o + 9] *= l; m[o + 10] *= l; }
        const C3 = B.c, s4 = B.s!, i3 = i * 3, n3 = n * 3, n4 = n * 4; C3[n3] = rgb[i3]; C3[n3 + 1] = rgb[i3 + 1]; C3[n3 + 2] = rgb[i3 + 2]; s4[n4 + 1] = dmg.burnt[i]; s4[n4 + 2] = lit; s4[n4 + 3] = seed[i];
        const wear = B.x[2]; wear[n4 + 1] = glass && glass[i] ? 1 : 0; wear[n4 + 3] = (tiny ? TYPES - 1 : kind[i]) * 64 + dmg.bits[i];
        if (up) { const A = B.x[0], Z = B.x[1], h = dmg.hits, h8 = i * 8; s4[n4] = dmg.crumple[i]; wear[n4] = dmg.squash[i]; wear[n4 + 2] = dmg.fire[i]; for (let k = 0; k < 4; k++) { A[n4 + k] = h[h8 + k]; Z[n4 + k] = h[h8 + 4 + k]; } } else { s4[n4] = B.x[0][n4 + 3] = B.x[1][n4 + 3] = wear[n4 + 2] = 0; wear[n4] = 1; }
      }
      parts.update(f.dt, f.camera.position); for (const b of buckets) b.flush(); farB[0].flush(); farB[1].flush(); lights.flush(nl);
      const D = layout.donut; if (donutBody && !donutBody.hidden) { pose(donutBody, a); donut.visible = true; } else { Pp.set(D.x, D.y, D.z); Q.setFromAxisAngle(Yaxis, D.yaw); donut.visible = !donutBody; }
      const show = donut.visible, dd = cull.see(Pp.x, Pp.y, Pp.z, 60); donut.visible = show && dd >= 0 && dd < 260; farDonut.visible = show && dd >= 260; const O = donut.visible ? donut : farDonut; O.matrix.compose(Pp, Q, one); O.matrixWorldNeedsUpdate = true;
    },
    onEvents(ev: readonly SimEvent[], f: FrameCtx) {
      if ((f.sim.world ?? 'city') !== 'city') return; const bodies = f.sim.bodies;
      for (const e of ev) {
        if (e.t === 'vehicle') { const dv = e.impulse / spec[e.id].mass; startle(e.id, f.time); if (dv > 6 && e.crumple > 0.3 && hash2(e.id, f.sim.step) < dv * 0.045) for (const b of bodies) if (b.id === e.body) shed(b, Math.min(1, dv / 25), f.sim.step); }
        else if (e.t === 'contact' && e.ram && e.strength > 0.45) { let best: BodyState | null = null, r = 30; for (const b of bodies) if (b.kind === 'vehicle' && !b.hidden) { const d = (b.pos[0] - e.pos[0]) ** 2 + (b.pos[1] - e.pos[1]) ** 2 + (b.pos[2] - e.pos[2]) ** 2; if (d < r) { r = d; best = b; } } if (best) shed(best, e.strength, f.sim.step + 7); }
        else if (e.t === 'shards') startle(e.id, f.time);
        else if (e.t === 'explosion' && e.kind !== 'lunar') { const R = (e.radius * 1.5 + 12) ** 2; for (let i = 0; i < N; i++) if (!V[i].mode && (V[i].x - e.pos[0]) ** 2 + (V[i].z - e.pos[2]) ** 2 < R) startle(i, f.time + 0.1); }
      }
    },
    reset() { dmg.reset(); parts.reset(); bodyOf.fill(-1); hit.fill(-1); alarm.fill(-1); },
    setQuality(n) { q = n; for (let i = 1; i < buckets.length; i += 2) buckets[i].mesh.castShadow = SHADOWED[n.tier]; for (const b of farB) b.mesh.castShadow = SHADOWED[n.tier]; parts.shadows(SHADOWED[n.tier]); },
  };
}

/** 600 triangles of donut for views from the sky. Axis along Z, icing towards -Z and +Z edges like the model. */
function distantDonut(layout: CityLayout): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(layout.donut.R, layout.donut.r, 12, 28), n = g.getAttribute('position').count, nz = g.getAttribute('normal'), c = new Float32Array(n * 4), s = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { c.set(Math.abs(nz.getZ(i)) > 0.35 ? [0.52, 0.035, 0.25, 0.9] : [0.36, 0.17, 0.055, 0.8], i * 4); s.set([0, 0.35, 0, 0], i * 4); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 4)); g.setAttribute('aSurf', new THREE.BufferAttribute(s, 4)); return g;
}

function containerMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.15 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBox; attribute vec4 aState; varying vec3 vB, vO; varying float vChar;').replace('#include <color_vertex>', 'vB = aBox > 1.5 ? vec3(0.4) : aBox > 0.5 ? aState.rgb : instanceColor.rgb; vO = position; vChar = aState.w;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB, vO; varying float vChar; float hc(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); } float nc(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hc(i), hc(i + vec3(1, 0, 0)), f.x), mix(hc(i + vec3(0, 1, 0)), hc(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hc(i + vec3(0, 0, 1)), hc(i + vec3(1, 0, 1)), f.x), mix(hc(i + vec3(0, 1, 1)), hc(i + vec3(1, 1, 1)), f.x), f.y), f.z); }')
      .replace('#include <color_fragment>', 'float n_ = nc(vO * vec3(1.7, 0.6, 1.7) + vB * 40.0), n2_ = nc(vO * 6.0); diffuseColor.rgb = vB * (0.7 + 0.5 * n_); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.07, 0.03), smoothstep(0.62, 0.8, n_ * 0.7 + n2_ * 0.3) * 0.8); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), vChar * smoothstep(0.2, 0.6, n_ + 0.2));');
  };
  return m;
}
