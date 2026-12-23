/**
 * Instanced rubble: ballistic flight, bounce, roll-out, settle. Purely cosmetic; the sim owns the big rigid chunks. Every kind has its own manners:
 * slabs turn slowly, thud and break; bricks scatter and skip; beams are long, ring and throw sparks; sheet metal sails; planks whirl; wheels roll off.
 */
import * as THREE from 'three';
import { GRAVITY, WATER_Y } from '../../config.ts';
import { type DebrisKind, makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import { coarse } from '../space/coarse.ts';
import type { Field } from './field.ts';

export const SLAB = 0, LUMP = 1, PANEL = 2, BRICK = 3, BEAM = 4, REBAR = 5, PLANK = 6, WHEEL = 7;
interface Kind {
  kind: DebrisKind | 'plank'; variant: 0 | 1 | 2; share: number;
  /** Ends up lying on its broad side. */ flat: boolean; bounce: number;
  /** Air resistance, sideways slip of a sheet in the wind of its own fall, spin (rad/s for a 1 m piece), rolling friction, height of the centre at rest in radii. */
  drag: number; sail: number; spin: number; grip: number; rest: number;
}
const KINDS: Kind[] = [
  { kind: 'slab', variant: 0, share: 0.2, flat: true, bounce: 0.12, drag: 0.04, sail: 0, spin: 3.2, grip: 6, rest: 0.2 }, { kind: 'slab', variant: 1, share: 0.22, flat: false, bounce: 0.24, drag: 0.06, sail: 0, spin: 7, grip: 3.2, rest: 0.42 },
  { kind: 'panel', variant: 0, share: 0.14, flat: true, bounce: 0.3, drag: 0.5, sail: 9, spin: 9, grip: 2.2, rest: 0.16 }, { kind: 'brick', variant: 1, share: 0.18, flat: false, bounce: 0.36, drag: 0.08, sail: 0, spin: 12, grip: 2.6, rest: 0.34 },
  { kind: 'beam', variant: 0, share: 0.08, flat: true, bounce: 0.34, drag: 0.03, sail: 0, spin: 2.4, grip: 1.7, rest: 0.13 }, { kind: 'rebar', variant: 0, share: 0.06, flat: true, bounce: 0.3, drag: 0.1, sail: 0, spin: 5, grip: 3, rest: 0.2 },
  { kind: 'plank', variant: 0, share: 0.09, flat: true, bounce: 0.3, drag: 0.35, sail: 3, spin: 13, grip: 3, rest: 0.08 }, { kind: 'wheel', variant: 0, share: 0.03, flat: false, bounce: 0.55, drag: 0.02, sail: 0, spin: 8, grip: 0.12, rest: 0.8 },
];
/** What a hard landing should look like. */
export type Thud = (kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, cr: number, cg: number, cb: number) => void;
// Record: position 0-2, velocity 3-5, quaternion 6-9, spin 10-12, radius 13, state 14 (0 free, 1 flying, 2 resting), trail timer 15
const N = 16, ID = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v3 = new THREE.Vector3(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), s3 = new THREE.Vector3();

/** Broken lump: a ball planed down by random cuts, squashed to the kind's proportions. Stands in for any library piece that is missing. */
function hewn(k: number, [sx, sy, sz]: readonly [number, number, number]): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, n = p.count; let s = k * 7919 + 17; const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const cuts = Array.from({ length: 13 }, (_, i) => new THREE.Vector4(...(i < 2 ? [0, i ? 1 : -1, 0] : new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().toArray()) as [number, number, number], 0.45 + rand() * 0.3));
  for (let i = 0; i < n; i++) { v3.fromBufferAttribute(p, i); let m = 1; for (const c of cuts) { const q = v3.x * c.x + v3.y * c.y + v3.z * c.z; if (q * m > c.w) m = c.w / q; } p.setXYZ(i, v3.x * m * sx, v3.y * m * sy, v3.z * m * sz); }
  g.computeVertexNormals(); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4)); const u = new Float32Array(n * 4); for (let i = 0; i < n; i++) { u[i * 4] = 1; u[i * 4 + 1] = k === PANEL || k === BEAM ? 0.5 : 0.95; u[i * 4 + 2] = k === PANEL || k === BEAM ? 0.6 : 0; }
  g.setAttribute('aSurf', new THREE.BufferAttribute(u, 4)); g.deleteAttribute('uv'); return g;
}
const SHAPE: readonly (readonly [number, number, number])[] = [[1, 0.35, 0.8], [1, 0.8, 0.9], [1, 0.08, 0.7], [1, 0.55, 0.5], [0.25, 0.3, 1.8], [0.07, 0.07, 1.5], [0.16, 0.05, 1], [0.3, 0.7, 0.7]];
/** A snapped board: three staves of different length, bare wood at the breaks. */
function plank(): THREE.BufferGeometry {
  const P: number[] = [], C: number[] = [], U: number[] = [], I: number[] = [];
  for (let i = 0; i < 3; i++) { const x0 = -0.15 + i * 0.1, x1 = x0 + 0.1, z0 = -1 + [0.12, 0, 0.2][i], z1 = 1 - [0, 0.26, 0.1][i], h = 0.045, k = 0.8 + 0.15 * i, q = [[x0, -h, z0], [x1, -h, z0], [x1, -h, z1], [x0, -h, z1], [x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]];
    for (const f of [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [2, 6, 7, 3], [1, 5, 6, 2], [3, 7, 4, 0]]) { const n = P.length / 3, end = f[0] === 0 && f[1] === 4 || f[0] === 2; for (const v of f) { P.push(...q[v]); C.push(end ? 1.5 * k : k, end ? 1.2 * k : k, end ? 0.8 * k : k, 1); U.push(1, 0.85, 0, 0); } I.push(n, n + 1, n + 2, n, n + 2, n + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('aSurf', new THREE.Float32BufferAttribute(U, 4)); g.setIndex(I); const o = g.toNonIndexed(); o.computeVertexNormals(); return o;
}

/** The library's paint, plus a surface that survives being looked at from three metres: stains, pits and aggregate, sized in metres. Shrinks away right in front of the lens. */
function gritty(tN: { value: THREE.Texture | null }): THREE.MeshStandardMaterial {
  const m = makeSurfMaterial({ instancedPaint: true, feature: 0.8 }), base = m.onBeforeCompile, key = m.customProgramCacheKey; m.customProgramCacheKey = () => key.call(m) + 'grit';
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r); s.uniforms.tN = tN;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLump, vLumpN;').replace('#include <begin_vertex>', 'float size = length(instanceMatrix[0].xyz); vLump = position * size + floor(fract(size * 91.7) * 17.0); vLumpN = normal; vec3 transformed = position * smoothstep(2.0, 8.0, distance(instanceMatrix[3].xyz, cameraPosition));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tN; varying vec3 vLump, vLumpN; vec4 grit(float k) { vec3 w = vLumpN * vLumpN; w /= w.x + w.y + w.z; return texture2D(tN, vLump.zy * k) * w.x + texture2D(tN, vLump.xz * k) * w.y + texture2D(tN, vLump.xy * k) * w.z; }')
      .replace('#include <alphamap_fragment>', 'vec4 g0 = grit(0.21), g1 = grit(1.3); float rough0 = 1.0 - 0.75 * rMetal; diffuseColor.rgb *= mix(1.0, (0.45 + 1.1 * g0.a) * (0.55 + 0.9 * g1.b), rough0);')
      .replace('#include <clearcoat_normal_fragment_begin>', 'normal = normalize(normal + (viewMatrix * vec4((g1.rgr - 0.5) * 0.9 + (g0.grg - 0.5) * 0.6, 0.0)).xyz * rough0);\n#include <clearcoat_normal_fragment_begin>');
  };
  return m;
}

class Bin {
  /** Close to the lens: every facet and a shadow. Anywhere else: a third of the triangles and none. */
  readonly mesh: THREE.InstancedMesh; readonly far: THREE.InstancedMesh; readonly d: Float32Array; readonly M: Float32Array; readonly C: Float32Array; head = 0; high = 0; flying = 0; private unit: number;
  constructor(readonly id: number, readonly cap: number, readonly spec: Kind, geo: THREE.BufferGeometry, mat: THREE.Material) {
    this.d = new Float32Array(cap * N); this.M = new Float32Array(cap * 16); this.C = new Float32Array(cap * 3).fill(1); geo.computeBoundingSphere(); const R = geo.boundingSphere!.radius || 1; this.unit = 1 / R;
    const make = (g: THREE.BufferGeometry) => { const m = new THREE.InstancedMesh(g, mat, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.receiveShadow = true; m.count = 0; m.visible = false; return m; };
    this.mesh = make(geo); this.far = make(coarse(geo, R * 0.55));
  }
  clear(): void { this.d.fill(0); this.head = this.high = this.flying = 0; this.mesh.count = this.far.count = 0; this.mesh.visible = this.far.visible = false; }
  /** Sort the pieces into the two meshes for this camera. zoom = how much closer the lens brings things. */
  show(cam: THREE.PerspectiveCamera, zoom: number, close: number): void {
    const { d, M, C, mesh, far } = this; if (!this.high) return; const e = cam.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], fx = -e[8], fy = -e[9], fz = -e[10], cone = Math.cos(Math.min(1.5, Math.atan(Math.tan((cam.fov * Math.PI) / 360) * Math.hypot(1, cam.aspect)) + 0.06)), nm = mesh.instanceMatrix.array as Float32Array, nc = mesh.instanceColor!.array as Float32Array, fm = far.instanceMatrix.array as Float32Array, fc = far.instanceColor!.array as Float32Array; let n = 0, k = 0;
    for (let i = 0; i < this.high; i++) {
      const o = i * N; if (d[o + 14] === 0) continue; const x = d[o] - cx, y = d[o + 1] - cy, z = d[o + 2] - cz, l = Math.sqrt(x * x + y * y + z * z), r = d[o + 13], seen = x * fx + y * fy + z * fz > l * cone - r, near = l < close || (seen && l * zoom < close); if (!near && (!seen || r < l * zoom * 0.0011)) continue;
      const m = near ? nm : fm, c = near ? nc : fc, j = near ? n++ : k++, a = j * 16, b = i * 16; for (let q = 0; q < 16; q++) m[a + q] = M[b + q]; c[j * 3] = C[i * 3]; c[j * 3 + 1] = C[i * 3 + 1]; c[j * 3 + 2] = C[i * 3 + 2];
    }
    for (const [m, c] of [[mesh, n], [far, k]] as const) { m.count = c; m.visible = c > 0; if (!c) continue; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, c * 16); m.instanceMatrix.needsUpdate = true; const t = m.instanceColor!; t.clearUpdateRanges(); t.addUpdateRange(0, c * 3); t.needsUpdate = true; }
  }
  step(dt: number, field: Field, ground: boolean, trail: (x: number, y: number, z: number, r: number) => void, thud: Thud): void {
    if (!this.flying) return;
    const d = this.d, { bounce: e, flat, drag, sail, grip, rest: low } = this.spec, wheel = this.id === WHEEL, k = Math.exp(-drag * dt), { C, M } = this; let left = 0;
    for (let i = 0; i < this.high; i++) {
      const o = i * N; if (d[o + 14] !== 1) continue; left++;
      const r = d[o + 13]; d[o + 3] *= k; d[o + 5] *= k; if (ground) { d[o + 4] -= GRAVITY * dt; if (sail) d[o + 4] *= Math.exp(-drag * 1.4 * dt); }
      const w = Math.sqrt(d[o + 10] ** 2 + d[o + 11] ** 2 + d[o + 12] ** 2);
      qa.set(d[o + 6], d[o + 7], d[o + 8], d[o + 9]); if (w > 0.01) { qb.setFromAxisAngle(v3.set(d[o + 10] / w, d[o + 11] / w, d[o + 12] / w), w * dt); qa.premultiply(qb); }
      if (sail && ground && d[o + 1] > 3) { up.set(0, 1, 0).applyQuaternion(qa); const f = -Math.min(0, d[o + 4]) * 0.05 * sail * dt * (up.y < 0 ? -1 : 1); d[o + 3] += up.x * f; d[o + 5] += up.z * f; } // a tilted sheet slides off sideways
      const ox = d[o], oy = d[o + 1], oz = d[o + 2]; let x = ox + d[o + 3] * dt, y = oy + d[o + 4] * dt, z = oz + d[o + 5] * dt;
      if (ground) {
        const roof = field.top(x, z), was = field.top(ox, oz), sea = z > 456, hill = field.land(x, z); let g = sea ? WATER_Y : hill;
        if (roof > hill) { if (oy >= roof - r) g = roof; else if (was < roof && y < roof) { x = ox; z = oz; d[o + 3] *= -0.3; d[o + 5] *= -0.3; } } // hit a wall: drop back into the street
        if (sea && y < WATER_Y - r) { d[o + 14] = 0; left--; continue; }
        const rest = g + r * low;
        if (!sea && y < rest) {
          y = rest; const vy = d[o + 4], sp = Math.abs(d[o + 3]) + Math.abs(d[o + 5]);
          if (vy < -2.2) {
            if (vy < -6) thud(this.id, x, g, z, d[o + 3], vy, d[o + 5], r, C[i * 3], C[i * 3 + 1], C[i * 3 + 2]);
            d[o + 4] = -vy * e * (0.6 + 0.8 * Math.random()); const keep = wheel ? 0.9 : 0.62; d[o + 3] *= keep; d[o + 5] *= keep;
            if (!wheel) { const s = Math.min(9, sp * 0.25 / r); d[o + 10] = d[o + 5] / (r + 0.2) * 0.5 + (Math.random() - 0.5) * s; d[o + 12] = -d[o + 3] / (r + 0.2) * 0.5 + (Math.random() - 0.5) * s; }
          } else {
            d[o + 4] = 0; const f = Math.exp(-grip * dt); d[o + 3] *= f; d[o + 5] *= f; d[o + 11] *= f;
            if (wheel) { // upright, axle across the way it is going, until it runs out of road and topples
              const v = Math.sqrt(d[o + 3] ** 2 + d[o + 5] ** 2) + 1e-4, lean = Math.min(1, v / 2.5), ax = -d[o + 5] / v * lean, az = d[o + 3] / v * lean, turn = Math.exp(-6 * dt); d[o + 10] = d[o + 5] / r; d[o + 12] = -d[o + 3] / r; y = g + r * (0.25 + 0.55 * lean);
              up.set(1, 0, 0).applyQuaternion(qa); v3.set(ax, 1 - lean, az).normalize(); if (up.dot(v3) < 0) v3.negate(); qb.setFromUnitVectors(up, v3); qa.premultiply(qb.slerp(ID, turn)); if (v < 6) { const a = (6 - v) * 0.12 * dt, X = d[o + 3]; d[o + 3] += d[o + 5] * a; d[o + 5] -= X * a; }
            } else {
              d[o + 10] = d[o + 5] / (r + 0.2); d[o + 12] = -d[o + 3] / (r + 0.2);
              up.set(0, 1, 0).applyQuaternion(qa); if (flat) { qb.setFromUnitVectors(up, up.y < 0 ? v3.set(0, -1, 0) : Y); qa.premultiply(qb.slerp(ID, Math.exp(-9 * dt))); d[o + 10] *= 0.2; d[o + 12] *= 0.2; }
            }
            if (sp < 0.35) d[o + 14] = flat && Math.abs(up.set(0, 1, 0).applyQuaternion(qa).y) < 0.995 ? 1 : 2; if (d[o + 14] === 2) left--;
          }
        }
      }
      if (d[o + 15] > 0 && (d[o + 15] -= dt * (0.4 + w * 0.02)) <= 0 && Math.abs(d[o + 4]) > 6) { d[o + 15] = 0.09; trail(x, y, z, r); }
      d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 6] = qa.x; d[o + 7] = qa.y; d[o + 8] = qa.z; d[o + 9] = qa.w;
      m4.compose(v3.set(x, y, z), qa, s3.setScalar(r * this.unit)).toArray(M, i * 16);
    }
    this.flying = left;
  }
}

export class Debris {
  readonly group = new THREE.Group(); private bins: Bin[]; private noise = { value: null as THREE.Texture | null };
  constructor(total: number, models: Pick<ModelLibrary, 'debris'>, private field: Field, shadows: boolean, kinds: number, private trail: (x: number, y: number, z: number, r: number) => void, private thud: Thud) {
    const mat = gritty(this.noise), used = KINDS.slice(0, kinds), sum = used.reduce((s, k) => s + k.share, 0);
    const piece = (s: Kind, i: number) => { if (s.kind === 'plank') return plank(); try { return models.debris(s.kind, s.variant); } catch { return hewn(i, SHAPE[i]); } };
    this.bins = used.map((s, i) => new Bin(i, Math.ceil((total * s.share) / sum), s, piece(s, i), mat));
    for (const b of this.bins) this.group.add(b.mesh, b.far); this.setShadows(shadows);
  }
  setNoise(t: THREE.Texture): void { this.noise.value = t; }
  setShadows(on: boolean): void { for (const b of this.bins) b.mesh.castShadow = on; }
  get flying(): number { let n = 0; for (const b of this.bins) n += b.flying; return n; }
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, cr: number, cg: number, cb: number, trail = false): void {
    const b = this.bins[kind < this.bins.length ? kind : kind === PLANK || kind === REBAR ? PANEL : LUMP], d = b.d; let i = b.head;
    if (b.high < b.cap) i = b.high++; else { for (let k = 0; k < 6 && d[i * N + 14] === 1; k++) i = (i + 1) % b.cap; if (d[i * N + 14] === 1) return; } // recycle resting pieces only
    b.head = (i + 1) % b.cap; const o = i * N, s = Math.min(16, 2 * b.spec.spin / Math.max(0.35, r));
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz; qa.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(); d[o + 6] = qa.x; d[o + 7] = qa.y; d[o + 8] = qa.z; d[o + 9] = qa.w;
    d[o + 10] = (Math.random() - 0.5) * s; d[o + 11] = (Math.random() - 0.5) * s; d[o + 12] = (Math.random() - 0.5) * s; d[o + 13] = r; if (d[o + 14] !== 1) b.flying++; d[o + 14] = 1; d[o + 15] = trail ? 0.02 : 0;
    b.C[i * 3] = cr; b.C[i * 3 + 1] = cg; b.C[i * 3 + 2] = cb; m4.compose(v3.set(x, y, z), qa, s3.setScalar(0.0001)).toArray(b.M, i * 16);
  }
  /** Every frame, after update(): what this camera needs to see of it. */
  show(cam: THREE.PerspectiveCamera, close: number): void { const zoom = Math.tan((cam.fov * Math.PI) / 360) * 1.43; for (const b of this.bins) b.show(cam, zoom, close); }
  update(dt: number, ground: boolean): void { for (const b of this.bins) b.step(dt, this.field, ground, this.trail, this.thud); }
  clear(): void { for (const b of this.bins) b.clear(); }
}
