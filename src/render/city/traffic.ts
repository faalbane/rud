/**
 * About 1460 vehicles: instanced per type with two LODs that are re-bucketed every frame into preallocated buffers, plus one draw for all
 * their lights (glows, pools on the road, streaks in the wet). Also the loose containers and the giant donut.
 */
import * as THREE from 'three';
import { SIM_DT } from '../../config.ts';
import { VEHICLES } from '../../sim/catalog.ts';
import { inTunnel, laneX } from '../../sim/city.ts';
import { hash2 } from '../../sim/rng.ts';
import type { BodyState, CityLayout, Quality, SimEvent, VehicleType } from '../../types.ts';
import { ENV_UNIFORMS } from '../env.ts';
import { makeSurfDepthMaterial, makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, LAYER_FX, fxBlending } from '../passes.ts';
import { cityMaps } from './ground.ts';
import { FOG_T_GLSL } from './terrain.ts';

// ───────────────────────────── Shared by traffic.ts and props.ts ─────────────────────────────

/** Sphere test against the camera frustum, no allocation. */
export class Culler {
  private p = new Float32Array(24); private m = new THREE.Matrix4(); x = 0; y = 0; z = 0;
  /** Distances are multiplied by this: a long lens needs better LODs. */ zoom = 1;
  update(c: THREE.PerspectiveCamera) {
    const e = this.m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements; this.x = c.position.x; this.y = c.position.y; this.z = c.position.z; this.zoom = 1.7320508 / c.projectionMatrix.elements[5];
    for (let i = 0; i < 6; i++) { const r = i >> 1, s = i & 1 ? 1 : -1, o = i * 4, a = e[3] + s * e[r], b = e[7] + s * e[4 + r], d = e[11] + s * e[8 + r], w = e[15] + s * e[12 + r], l = 1 / Math.sqrt(a * a + b * b + d * d); this.p[o] = a * l; this.p[o + 1] = b * l; this.p[o + 2] = d * l; this.p[o + 3] = w * l; }
  }
  /** Zoom-corrected distance to the camera, or -1 when out of view. */
  see(x: number, y: number, z: number, r: number): number {
    const p = this.p; for (let i = 0; i < 24; i += 4) if (p[i] * x + p[i + 1] * y + p[i + 2] * z + p[i + 3] < -r) return -1;
    const dx = x - this.x, dy = y - this.y, dz = z - this.z; return Math.sqrt(dx * dx + dy * dy + dz * dz) * this.zoom;
  }
}

/** InstancedMesh whose instances are rewritten each frame; uploads only the used range. */
export class Bucket {
  readonly mesh: THREE.InstancedMesh; n = 0; readonly m: Float32Array; readonly c: Float32Array; readonly s: Float32Array | null;
  private attrs: THREE.InstancedBufferAttribute[]; private ranges = [16, 3, 4].map(() => ({ start: 0, count: 0 }));
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly cap: number, state: boolean, shadow: boolean, depth?: THREE.Material) {
    const g = geo.clone(); // geometry data is shared by reference semantics of the GPU cache only per attribute, so reuse the source attributes
    for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.getAttribute(k)); g.setIndex(geo.index);
    this.mesh = new THREE.InstancedMesh(g, mat, cap); this.m = this.mesh.instanceMatrix.array as Float32Array;
    const col = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); this.mesh.instanceColor = col; this.c = col.array as Float32Array; this.attrs = [this.mesh.instanceMatrix, col];
    if (state) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); g.setAttribute('aState', a); this.s = a.array as Float32Array; this.attrs.push(a); } else this.s = null;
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
      void main() { // iP = ground point, head brightness; iF = forward, half length; iD = half width, lamp height, tail brightness, contact shadow
        float q = position.z; vec3 f = iF.xyz, s = normalize(cross(vec3(0.0, 1.0, 0.0), f) + vec3(1e-4, 0.0, 0.0)), u = cross(f, s); bool head = q < 1.5 || q == 4.0 || (q > 5.5 && q < 7.5), under = q > 9.5; float sd = mod(q, 2.0) < 0.5 ? -1.0 : 1.0;
        float e = head ? iP.w : iD.z; vec3 dir = head ? f : -f; vec3 lamp = iP.xyz + dir * (iF.w + 0.05) + s * sd * iD.x * 0.74 + u * iD.y; vec3 c = head ? vec3(1.0, 0.90, 0.74) : vec3(1.0, 0.045, 0.02);
        vec3 toCam = cameraPosition - lamp; float dist = length(toCam); toCam /= dist; float facing = dot(dir, toCam); vQ = position.xy; vY = iP.y; vec4 mv; vec3 wp; float minPx = 1.7, pxPerM = projectionMatrix[1][1] * uFxSize.y * 0.5 / max(dist, 1.0);
        if (under) { vK = -1.0; vC = vec3(iD.w * (1.0 - smoothstep(110.0, 170.0, dist))); wp = iP.xyz + s * position.x * (iD.x + 0.45) + dir * position.y * (iF.w + 0.45) + vec3(0.0, 0.04, 0.0); mv = viewMatrix * vec4(wp, 1.0); }
        else if (q == 4.0 || q == 5.0) { // pool on the road
          float len = head ? 9.0 : 2.6, wid = head ? 3.0 : 1.7; float grow = max(1.0, minPx / (wid * pxPerM)); wid *= grow; len = max(len, wid); wp = iP.xyz + dir * (iF.w + len * 0.82) + s * position.x * wid + dir * position.y * len + vec3(0.0, 0.12, 0.0); if (abs(f.y) > 0.35) e = 0.0;
          vK = head ? 0.0 : 1.0; vC = c * e * (head ? 0.18 : 0.36) / (grow * 0.6 + 0.4) * smoothstep(3.0, 9.0, dist); mv = viewMatrix * vec4(wp, 1.0); vQ.y = position.y * (head ? 1.0 : 1.0);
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

// ───────────────────────────── Module ─────────────────────────────

const LOD0 = { low: 26, medium: 46, high: 62, ultra: 95 } as const, LOD1 = { low: 90, medium: 140, high: 210, ultra: 330 } as const, SHADOWED = { low: false, medium: true, high: true, ultra: true } as const;
const LAMP_Y: Partial<Record<VehicleType, number>> = { bus: 0.85, schoolbus: 1.0, semi: 1.0, tanker: 1.0, boxtruck: 0.95, garbage: 1.0, mixer: 1.05, rv: 0.85, pickup: 0.95, van: 0.85, suv: 0.85, sports: 0.58, foodtruck: 0.85, icecream: 0.85, forklift: 1.6 };

export function createTraffic(layout: CityLayout, models: ModelLibrary, quality: Quality): RenderModule {
  const V = layout.vehicles, N = V.length, object = new THREE.Group(); object.name = 'traffic'; let q = quality;
  const types = [...new Set(V.map((v) => v.type))], mat = makeSurfMaterial({ crumple: true, instancedPaint: true }), depth = makeSurfDepthMaterial();
  const count = new Map<VehicleType, number>(); for (const v of V) count.set(v.type, (count.get(v.type) ?? 0) + 1);
  const buckets: Bucket[] = []; // [type * 2 + lod]
  for (const t of types) for (const l of [0, 1] as const) { const b = new Bucket(models.vehicle(t, l), mat, count.get(t)!, true, !l || SHADOWED[quality.tier], depth); b.mesh.name = `${t}@${l}`; buckets.push(b); object.add(b.mesh); }
  const farB = [false, true].map((b) => new Bucket(farVehicle(b), mat, N, true, SHADOWED[quality.tier], depth)); farB.forEach((b) => object.add(b.mesh)); const isBox = types.map((t) => (SMALL.has(t) ? 0 : 1));
  const maps = cityMaps(layout, quality), lights = lightMesh(N, maps.uniforms.tFbm); object.add(lights.mesh);

  // static per-vehicle data
  const kind = Uint8Array.from(V, (v) => types.indexOf(v.type)), cs = Float32Array.from(V, (v) => Math.cos(v.yaw)), sn = Float32Array.from(V, (v) => Math.sin(v.yaw)), rad = Float32Array.from(V, (v) => VEHICLES[v.type].l / 2), seed = Float32Array.from(V, (_, i) => hash2(i, 11)), rgb = new Float32Array(N * 3);
  const c = new THREE.Color(); V.forEach((v, i) => { c.setHex(v.color); rgb.set([c.r, c.g, c.b], i * 3); });
  const spec = V.map((v) => VEHICLES[v.type]), lampY = Float32Array.from(V, (v) => LAMP_Y[v.type] ?? 0.72);
  // state
  const target = new Float32Array(N), crumple = new Float32Array(N), burnt = new Float32Array(N), bodyOf = new Int32Array(N).fill(-1), hit = new Float32Array(N).fill(-1);

  const boxes = new Bucket(containerGeometry(3.05, 1.3, 6.1), containerMaterial(), 128, true, true); object.add(boxes.mesh);
  const donut = new THREE.Mesh(models.donut(), makeSurfMaterial()); donut.castShadow = donut.receiveShadow = true; donut.frustumCulled = false; donut.matrixAutoUpdate = false; object.add(donut); const farDonut = new THREE.Mesh(distantDonut(layout), donut.material); farDonut.castShadow = farDonut.receiveShadow = true; farDonut.frustumCulled = farDonut.matrixAutoUpdate = false; object.add(farDonut);
  const cull = new Culler(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), Pp = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), M = new THREE.Matrix4(), Yaxis = new THREE.Vector3(0, 1, 0);
  const pose = (b: BodyState, a: number) => { Pp.set(b.prev[0] + (b.pos[0] - b.prev[0]) * a, b.prev[1] + (b.pos[1] - b.prev[1]) * a, b.prev[2] + (b.pos[2] - b.prev[2]) * a); Q.set(b.prevQuat[0], b.prevQuat[1], b.prevQuat[2], b.prevQuat[3]); Q2.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]); Q.slerp(Q2, a); };

  return {
    object,
    update(f: FrameCtx) {
      const sim = f.sim, bodies = sim.bodies, awake = sim.vehicleAwake, wrecked = sim.vehicleWrecked, a = f.alpha, t = sim.time - SIM_DT * (1 - a), near = LOD0[q.tier], middle = LOD1[q.tier], city = f.phase !== 'orbit';
      object.visible = city; if (!city) return;
      cull.update(f.camera); let nl = 0; const ease = 1 - Math.exp(-f.dt * 14), soot = f.dt * 0.35;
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
          if (wrecked[i]) target[i] = Math.max(target[i], 0.58 + 0.4 * seed[i]); if (b.burning) burnt[i] = Math.min(0.94, burnt[i] + soot);
          crumple[i] += (target[i] - crumple[i]) * ease; if (hit[i] < 0) hit[i] = f.time; const age = f.time - hit[i];
          M.compose(Pp, Q, one); const e = M.elements; x = Pp.x - e[4] * b.hy; y = Pp.y - e[5] * b.hy; z = Pp.z - e[6] * b.hy; e[12] = x; e[13] = y; e[14] = z; fx = -e[8]; fy = -e[9]; fz = -e[10];
          // running lights stutter and die with the damage; parked cars' alarms go off
          const alive = burnt[i] > 0.15 || crumple[i] > 0.42 || y < -2.5 ? 0 : 1; if (v.mode) lit = alive * (age < 0.7 && Math.sin(age * 90 + i) < -0.2 ? 0.1 : 1); else lit = alive && seed[i] < 0.6 && Math.sin(f.time * 9 + seed[i] * 40) > 0 && age < 14 ? 1 : 0; head = lit; tail = lit * 1.7;
        } else {
          if (v.mode) {
            const p = laneX(v, t); if (v.axis === 0) x = p; else z = p; lit = 1; head = 1;
            if (v.mode === 1) { const m = S.l / 2 + 1.5; if (inTunnel(layout, v, p - m) && inTunnel(layout, v, p + m)) continue; scale = Math.min(1, Math.min(p - v.lo, v.hi - p) / 5); if (scale <= 0.02) continue; tail = 0.8; }
            else { const w = Math.sin(t * (0.25 + 0.3 * seed[i]) + seed[i] * 60); tail = w > -0.35 ? 1.9 : 0.8; }
          }
          fx = -sn[i]; fz = -cs[i];
        }
        const d = cull.see(x, y + S.h / 2, z, rad[i] + (up ? 6 : 9)); if (d < 0) continue;
        if (lit > 0 || d < 170) { const o = nl++ * 4, P = lights.p, F = lights.f, D = lights.d; P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = head * scale; F[o] = fx; F[o + 1] = fy; F[o + 2] = fz; F[o + 3] = rad[i]; D[o] = S.w / 2; D[o + 1] = lampY[i]; D[o + 2] = tail * scale; D[o + 3] = up ? (Math.abs(y - v.y) < 0.35 && Math.abs(fy) < 0.2 ? 0.6 : 0) : 0.6 * scale; }
        const far = d > near + rad[i]; if (d > 2600) continue; // a couple of pixels: the lights carry it
        const tiny = d > middle + rad[i], B = tiny ? farB[isBox[kind[i]]] : buckets[kind[i] * 2 + (far ? 1 : 0)], n = B.n++, m = B.m, o = n * 16;
        if (up) { const e = M.elements; for (let k = 0; k < 16; k++) m[o + k] = e[k]; }
        else { const C = cs[i] * scale, s = sn[i] * scale; m[o] = C; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = scale; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = s; m[o + 9] = 0; m[o + 10] = C; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1; }
        if (tiny) { const w = S.w, h = S.h, l = S.l; m[o] *= w; m[o + 1] *= w; m[o + 2] *= w; m[o + 4] *= h; m[o + 5] *= h; m[o + 6] *= h; m[o + 8] *= l; m[o + 9] *= l; m[o + 10] *= l; }
        const C3 = B.c, s4 = B.s!, i3 = i * 3, n3 = n * 3, n4 = n * 4; C3[n3] = rgb[i3]; C3[n3 + 1] = rgb[i3 + 1]; C3[n3 + 2] = rgb[i3 + 2]; s4[n4] = tiny ? 0 : crumple[i]; s4[n4 + 1] = burnt[i]; s4[n4 + 2] = lit; s4[n4 + 3] = seed[i];
      }
      for (const b of buckets) b.flush(); farB[0].flush(); farB[1].flush(); lights.flush(nl);
      const D = layout.donut; if (donutBody && !donutBody.hidden) { pose(donutBody, a); donut.visible = true; } else { Pp.set(D.x, D.y, D.z); Q.setFromAxisAngle(Yaxis, D.yaw); donut.visible = !donutBody; }
      const show = donut.visible, dd = cull.see(Pp.x, Pp.y, Pp.z, 60); donut.visible = show && dd >= 0 && dd < 260; farDonut.visible = show && dd >= 260; const O = donut.visible ? donut : farDonut; O.matrix.compose(Pp, Q, one); O.matrixWorldNeedsUpdate = true;
    },
    onEvents(ev: readonly SimEvent[]) { for (const e of ev) if (e.t === 'vehicle') target[e.id] = Math.min(1, Math.max(target[e.id], 0.12) + Math.min(0.75, Math.max(0, e.impulse / spec[e.id].mass - 1) / 20)); },
    reset() { target.fill(0); crumple.fill(0); burnt.fill(0); bodyOf.fill(-1); hit.fill(-1); },
    setQuality(n) { q = n; for (let i = 1; i < buckets.length; i += 2) buckets[i].mesh.castShadow = SHADOWED[n.tier]; for (const b of farB) b.mesh.castShadow = SHADOWED[n.tier]; },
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
