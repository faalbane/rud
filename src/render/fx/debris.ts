/** Instanced rubble: ballistic flight, bounce, roll-out, settle. Purely cosmetic; the sim owns the big rigid chunks. */
import * as THREE from 'three';
import { GRAVITY, WATER_Y } from '../../config.ts';
import { type DebrisKind, makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import type { Field } from './field.ts';

export const SLAB = 0, LUMP = 1, PANEL = 2, REBAR = 3, BEAM = 4, BRICK = 5;
const KINDS: { kind: DebrisKind; variant: 0 | 1 | 2; share: number; flat: boolean; bounce: number }[] = [
  { kind: 'slab', variant: 0, share: 0.24, flat: true, bounce: 0.24 }, { kind: 'slab', variant: 1, share: 0.26, flat: false, bounce: 0.28 }, { kind: 'panel', variant: 0, share: 0.18, flat: true, bounce: 0.34 },
  { kind: 'rebar', variant: 0, share: 0.1, flat: false, bounce: 0.3 }, { kind: 'beam', variant: 0, share: 0.08, flat: true, bounce: 0.25 }, { kind: 'brick', variant: 0, share: 0.14, flat: false, bounce: 0.3 },
];
// Record: position 0-2, velocity 3-5, quaternion 6-9, spin 10-12, radius 13, state 14 (0 free, 1 flying, 2 resting), trail timer 15
const N = 16, ID = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v3 = new THREE.Vector3(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), s3 = new THREE.Vector3(), tint = new THREE.Color();

/** Broken lump: a ball planed down by random cuts, squashed to the kind's proportions. Stands in for any library piece that is missing. */
function hewn(k: number, [sx, sy, sz]: readonly [number, number, number]): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, n = p.count; let s = k * 7919 + 17; const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const cuts = Array.from({ length: 13 }, (_, i) => new THREE.Vector4(...(i < 2 ? [0, i ? 1 : -1, 0] : new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().toArray()) as [number, number, number], 0.45 + rand() * 0.3));
  for (let i = 0; i < n; i++) { v3.fromBufferAttribute(p, i); let m = 1; for (const c of cuts) { const q = v3.x * c.x + v3.y * c.y + v3.z * c.z; if (q * m > c.w) m = c.w / q; } p.setXYZ(i, v3.x * m * sx, v3.y * m * sy, v3.z * m * sz); }
  g.computeVertexNormals(); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4)); const u = new Float32Array(n * 4); for (let i = 0; i < n; i++) { u[i * 4] = 1; u[i * 4 + 1] = k === PANEL || k === BEAM ? 0.5 : 0.95; u[i * 4 + 2] = k === PANEL || k === BEAM ? 0.6 : 0; }
  g.setAttribute('aSurf', new THREE.BufferAttribute(u, 4)); g.deleteAttribute('uv'); return g;
}
const SHAPE: readonly (readonly [number, number, number])[] = [[1, 0.35, 0.8], [1, 0.8, 0.9], [1, 0.08, 0.7], [0.07, 0.07, 1.5], [0.25, 0.3, 1.8], [1, 0.55, 0.5]];

class Bin {
  readonly mesh: THREE.InstancedMesh; readonly d: Float32Array; head = 0; high = 0; flying = 0; private unit: number;
  constructor(readonly cap: number, readonly spec: (typeof KINDS)[number], geo: THREE.BufferGeometry, mat: THREE.Material) {
    this.d = new Float32Array(cap * N); geo.computeBoundingSphere(); this.unit = 1 / (geo.boundingSphere!.radius || 1);
    const m = this.mesh = new THREE.InstancedMesh(geo, mat, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    m.frustumCulled = false; m.receiveShadow = true; m.count = 0; m.visible = false;
  }
  clear(): void { this.d.fill(0); this.head = this.high = this.flying = 0; this.mesh.count = 0; this.mesh.visible = false; }
  step(dt: number, field: Field, ground: boolean, trail: (x: number, y: number, z: number, r: number) => void): void {
    if (!this.flying) return;
    const d = this.d, k = Math.exp(-0.12 * dt), e = this.spec.bounce; let left = 0;
    for (let i = 0; i < this.high; i++) {
      const o = i * N; if (d[o + 14] !== 1) continue; left++;
      const r = d[o + 13]; if (ground) d[o + 4] -= GRAVITY * dt; d[o + 3] *= k; d[o + 5] *= k;
      const ox = d[o], oy = d[o + 1], oz = d[o + 2]; let x = ox + d[o + 3] * dt, y = oy + d[o + 4] * dt, z = oz + d[o + 5] * dt;
      const w = Math.sqrt(d[o + 10] ** 2 + d[o + 11] ** 2 + d[o + 12] ** 2);
      qa.set(d[o + 6], d[o + 7], d[o + 8], d[o + 9]); if (w > 0.01) { qb.setFromAxisAngle(v3.set(d[o + 10] / w, d[o + 11] / w, d[o + 12] / w), w * dt); qa.premultiply(qb); }
      if (ground) {
        const roof = field.top(x, z), was = field.top(ox, oz), sea = z > 456; let g = sea ? WATER_Y : 0;
        if (roof > 0) { if (oy >= roof - r) g = roof; else if (was < roof && y < roof) { x = ox; z = oz; d[o + 3] *= -0.3; d[o + 5] *= -0.3; } } // hit a wall: drop back into the street
        if (sea && y < WATER_Y - r) { d[o + 14] = 0; left--; m4.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, m4); continue; }
        const rest = g + r * (this.spec.flat ? 0.28 : 0.42);
        if (!sea && y < rest) {
          y = rest; const vy = d[o + 4], sp = Math.abs(d[o + 3]) + Math.abs(d[o + 5]);
          if (vy < -2.2) { d[o + 4] = -vy * e * (0.6 + 0.8 * Math.random()); d[o + 3] *= 0.62; d[o + 5] *= 0.62; const s = Math.min(9, sp * 0.25 / r); d[o + 10] = d[o + 5] / (r + 0.2) * 0.5 + (Math.random() - 0.5) * s; d[o + 12] = -d[o + 3] / (r + 0.2) * 0.5 + (Math.random() - 0.5) * s; }
          else { d[o + 4] = 0; const f = Math.exp(-3.2 * dt); d[o + 3] *= f; d[o + 5] *= f; d[o + 10] = d[o + 5] / (r + 0.2); d[o + 12] = -d[o + 3] / (r + 0.2); d[o + 11] *= f;
            up.set(0, 1, 0).applyQuaternion(qa); if (this.spec.flat) { qb.setFromUnitVectors(up, up.y < 0 ? v3.set(0, -1, 0) : Y); qa.premultiply(qb.slerp(ID, Math.exp(-7 * dt))); }
            if (sp < 0.35) { d[o + 14] = 2; left--; if (this.spec.flat) { qb.setFromUnitVectors(up, up.y < 0 ? v3.set(0, -1, 0) : Y); qa.premultiply(qb); } } }
        }
      }
      if (d[o + 15] > 0 && (d[o + 15] -= dt * (0.4 + w * 0.02)) <= 0 && Math.abs(d[o + 4]) > 6) { d[o + 15] = 0.09; trail(x, y, z, r); }
      d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 6] = qa.x; d[o + 7] = qa.y; d[o + 8] = qa.z; d[o + 9] = qa.w;
      this.mesh.setMatrixAt(i, m4.compose(v3.set(x, y, z), qa, s3.setScalar(r * this.unit)));
    }
    this.flying = left; this.mesh.instanceMatrix.clearUpdateRanges(); this.mesh.instanceMatrix.addUpdateRange(0, this.high * 16); this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Debris {
  readonly group = new THREE.Group(); private bins: Bin[];
  constructor(total: number, models: Pick<ModelLibrary, 'debris'>, private field: Field, shadows: boolean, kinds: number) {
    const mat = makeSurfMaterial({ instancedPaint: true, feature: 0.8 }), used = KINDS.slice(0, kinds), sum = used.reduce((s, k) => s + k.share, 0);
    const piece = (s: (typeof KINDS)[number], i: number) => { try { return models.debris(s.kind, s.variant); } catch { return hewn(i, SHAPE[i]); } };
    this.bins = used.map((s, i) => new Bin(Math.ceil((total * s.share) / sum), s, piece(s, i), mat));
    for (const b of this.bins) this.group.add(b.mesh); this.setShadows(shadows);
  }
  setShadows(on: boolean): void { for (const b of this.bins) b.mesh.castShadow = on; }
  get flying(): number { let n = 0; for (const b of this.bins) n += b.flying; return n; }
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, cr: number, cg: number, cb: number, trail = false): void {
    const b = this.bins[kind < this.bins.length ? kind : kind % 2], d = b.d; let i = b.head;
    if (b.high < b.cap) i = b.high++; else { for (let k = 0; k < 6 && d[i * N + 14] === 1; k++) i = (i + 1) % b.cap; if (d[i * N + 14] === 1) return; } // recycle resting pieces only
    b.head = (i + 1) % b.cap; const o = i * N, s = Math.min(14, 9 / r);
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz; qa.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(); d[o + 6] = qa.x; d[o + 7] = qa.y; d[o + 8] = qa.z; d[o + 9] = qa.w;
    d[o + 10] = (Math.random() - 0.5) * s; d[o + 11] = (Math.random() - 0.5) * s; d[o + 12] = (Math.random() - 0.5) * s; d[o + 13] = r; if (d[o + 14] !== 1) b.flying++; d[o + 14] = 1; d[o + 15] = trail ? 0.02 : 0;
    b.mesh.setColorAt(i, tint.setRGB(cr, cg, cb)); const c = b.mesh.instanceColor!; if (c.updateRanges.length > 40) { c.clearUpdateRanges(); c.addUpdateRange(0, b.cap * 3); } c.addUpdateRange(i * 3, 3); c.needsUpdate = true;
    b.mesh.count = b.high; b.mesh.visible = true; b.mesh.setMatrixAt(i, m4.compose(v3.set(x, y, z), qa, s3.setScalar(0.0001))); 
  }
  update(dt: number, ground: boolean, trail: (x: number, y: number, z: number, r: number) => void): void { for (const b of this.bins) b.step(dt, this.field, ground, trail); }
  clear(): void { for (const b of this.bins) b.clear(); }
}
