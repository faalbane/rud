/**
 * What moves and what is broken, as two small textures that every oddities shader reads: a table of bones (radars, dishes, limbs, falling parts of buildings)
 * and one texel per cell of the structures this module draws (see StructureDef.look): standing, riding a falling part, or gone, and how battered.
 */
import * as THREE from 'three';
import type { CityLayout, SimView, StructureDef } from '../../types.ts';

const ROWS = 128, W = 64, GONE = 255, FALLING = 24;

export const RIG_GLSL = /* glsl */ `
uniform highp sampler2D tRig, tCell;
vec3 rigP(vec3 p, int b) { if (b == 0) return p; vec4 h = vec4(p, 1.0); return vec3(dot(texelFetch(tRig, ivec2(0, b), 0), h), dot(texelFetch(tRig, ivec2(1, b), 0), h), dot(texelFetch(tRig, ivec2(2, b), 0), h)); }
vec3 rigN(vec3 n, int b) { if (b == 0) return n; return vec3(dot(texelFetch(tRig, ivec2(0, b), 0).xyz, n), dot(texelFetch(tRig, ivec2(1, b), 0).xyz, n), dot(texelFetch(tRig, ivec2(2, b), 0).xyz, n)); }
/** x: 0 = standing, 255 = gone, else the bone of the falling part it belongs to. y: battered 0..1. */
vec2 rigCell(float cell) { if (cell < 0.5) return vec2(0.0); int c = int(cell - 0.5); vec4 t = texelFetch(tCell, ivec2(c % ${W}, c / ${W}), 0); return vec2(floor(t.r * 255.0 + 0.5), t.g); }
`;

export class Rig {
  private bones = new Float32Array(ROWS * 12); private boneTex = new THREE.DataTexture(this.bones, 3, ROWS, THREE.RGBAFormat, THREE.FloatType);
  private cells: Uint8Array; private cellTex: THREE.DataTexture; readonly uniforms: { tRig: THREE.IUniform; tCell: THREE.IUniform };
  private next = 1 + FALLING; private slotId = new Int32Array(FALLING); private slots = 0; private seen: Uint32Array; private touched = true; private stir = true; private q0 = new THREE.Quaternion(); private q1 = new THREE.Quaternion();
  /** First own cell index of structure id, for those in `own`. */ private first = new Map<number, number>(); private n = 0;
  constructor(readonly own: readonly StructureDef[]) {
    for (const s of own) { this.first.set(s.id, this.n); this.n += s.cells; } const rows = Math.max(1, Math.ceil(this.n / W)); this.cells = new Uint8Array(W * rows * 4); this.cellTex = new THREE.DataTexture(this.cells, W, rows, THREE.RGBAFormat, THREE.UnsignedByteType); this.seen = new Uint32Array(this.n);
    this.uniforms = { tRig: { value: this.boneTex }, tCell: { value: this.cellTex } }; for (let i = 0; i < ROWS; i++) this.bones[i * 12] = this.bones[i * 12 + 5] = this.bones[i * 12 + 10] = 1; this.boneTex.needsUpdate = this.cellTex.needsUpdate = true;
  }
  bone(): number { if (this.next >= ROWS) throw new Error('oddities: out of bones'); return this.next++; }
  /** Tag for Geo.cell. */
  tag(s: StructureDef, ix: number, iy: number, iz: number): number { const x = Math.min(s.nx - 1, Math.max(0, ix)), y = Math.min(s.ny - 1, Math.max(0, iy)), z = Math.min(s.nz - 1, Math.max(0, iz)); return this.first.get(s.id)! + x + s.nx * (z + s.nz * y) + 1; }
  /** 0 = standing. */
  state(tag: number): number { return tag ? this.cells[(tag - 1) * 4] : 0; }
  set(b: number, m: THREE.Matrix4): void { const e = m.elements, a = this.bones, o = b * 12; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) a[o + r * 4 + c] = e[c * 4 + r]; this.stir = true; }

  private slotFor(id: number): number { for (let i = 0; i < this.slots; i++) if (this.slotId[i] === id) return i + 1; if (this.slots >= FALLING) return GONE; this.slotId[this.slots++] = id; return this.slots; }
  /** Follow the simulation. Call once a frame, before flush(). */
  follow(sim: SimView, alpha: number): void {
    const A = sim.cellAlive, C = sim.cellCluster; if (!A) return;
    for (const s of this.own) {
      const o = this.first.get(s.id)!;
      for (let i = 0; i < s.cells; i++) {
        const c = s.cell0 + i, now = s.mask && !s.mask[i] ? 1 : C[c] ? C[c] + 2 : A[c] ? 1 : 2, k = o + i; if (this.seen[k] === now) continue; const fresh = this.seen[k] === 0; this.seen[k] = now; this.touched = true;
        this.cells[k * 4] = now === 1 ? 0 : now === 2 ? GONE : this.slotFor(C[c]); if (fresh || now === 1) continue;
        const x = i % s.nx, r = Math.floor(i / s.nx), z = r % s.nz, y = Math.floor(r / s.nz); // the neighbours show it
        for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= s.nx || Y >= s.ny || Z >= s.nz) continue; const j = (o + X + s.nx * (Z + s.nz * Y)) * 4 + 1; this.cells[j] = Math.min(255, this.cells[j] + (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 2 ? 66 : 24)); }
      }
    }
    if (this.slots) for (const c of sim.clusters) {
      let k = -1; for (let i = 0; i < this.slots; i++) if (this.slotId[i] === c.id) k = i; if (k < 0) continue; this.stir = true;
      const { x, y, z, w } = this.q0.set(c.prevQuat[0], c.prevQuat[1], c.prevQuat[2], c.prevQuat[3]).slerp(this.q1.set(c.quat[0], c.quat[1], c.quat[2], c.quat[3]), alpha), a = this.bones, o = (k + 1) * 12, O = c.origin;
      a[o] = 1 - 2 * (y * y + z * z); a[o + 1] = 2 * (x * y - w * z); a[o + 2] = 2 * (x * z + w * y); a[o + 4] = 2 * (x * y + w * z); a[o + 5] = 1 - 2 * (x * x + z * z); a[o + 6] = 2 * (y * z - w * x); a[o + 8] = 2 * (x * z - w * y); a[o + 9] = 2 * (y * z + w * x); a[o + 10] = 1 - 2 * (x * x + y * y);
      for (let i = 0; i < 3; i++) a[o + i * 4 + 3] = c.prev[i] + (c.pos[i] - c.prev[i]) * alpha - (a[o + i * 4] * O[0] + a[o + i * 4 + 1] * O[1] + a[o + i * 4 + 2] * O[2]);
    }
  }
  flush(): void { if (this.touched) this.cellTex.needsUpdate = true; if (this.stir) this.boneTex.needsUpdate = true; this.touched = this.stir = false; }
  reset(): void { this.cells.fill(0); this.seen.fill(0); this.slots = 0; this.touched = true; }
}
