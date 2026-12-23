/** Big pieces of facade on their way down: panes, slabs, clumps of brickwork, cladding. Written once, flown by the vertex shader, and they stay where they land until the ring buffer comes round. */
import type * as THREE from 'three';
import type { Material, StructureDef, Vec3 } from '../../types.ts';
import { hash2 } from '../../sim/rng.ts';
import { Batch, type Mats } from './structBatch.ts';
import { shardGeo } from './structGeo.ts';
import { FLAG, KIND } from './structMaterials.ts';

interface Piece { kind: number; n: number; w: [number, number]; h: [number, number]; t: number; tint: Vec3 | null; k: number }
const PIECES: Record<'glass' | 'concrete' | 'brick' | 'wood' | 'steel', Piece[]> = {
  glass: [{ kind: KIND.pane, n: 4, w: [1.1, 1.9], h: [1.6, 3.6], t: 0.03, tint: [1, 1, 1], k: 1 }, { kind: KIND.metal, n: 0.5, w: [0.16, 0.2], h: [3, 5], t: 0.16, tint: [0.36, 0.15, 0.085], k: 1 }],
  concrete: [{ kind: KIND.broken, n: 1.6, w: [1.3, 3.4], h: [1.1, 2.6], t: 0.3, tint: null, k: 1 }], brick: [{ kind: KIND.brick, n: 2.6, w: [0.9, 2.2], h: [0.6, 1.3], t: 0.4, tint: null, k: 1.15 }],
  wood: [{ kind: KIND.timber, n: 2, w: [0.2, 0.4], h: [1.8, 3.4], t: 0.08, tint: [0.8, 0.8, 0.8], k: 1 }, { kind: KIND.plain, n: 1, w: [1.1, 1.5], h: [1.6, 2.4], t: 0.04, tint: null, k: 1 }], steel: [{ kind: KIND.sheet, n: 1.6, w: [1.0, 1.8], h: [2.2, 4.4], t: 0.05, tint: null, k: 1.1 }],
};
export class Falling {
  private batch: Batch; private vel: Float32Array; private head = 0; private count = 0; private lo = 0; private hi = 0; limit: number; readonly mesh: THREE.Mesh;
  constructor(readonly cap: number, mat: Mats) { this.vel = new Float32Array(cap * 4); this.batch = new Batch(shardGeo(), cap, mat, this.vel); this.mesh = this.batch.mesh; this.limit = cap; }
  /** Something of material m came off structure s at p, thrown with v. share scales how much of it becomes visible pieces. */
  shed(s: StructureDef, m: Material, seed: number, p: Vec3, v: readonly number[], share: number, now: number, ground: number): void {
    const list = PIECES[m === 'glass' || m === 'brick' || m === 'wood' || m === 'steel' ? m : m === 'fuel' ? 'steel' : 'concrete'];
    for (let j = 0; j < list.length; j++) { const q = list[j], n = Math.floor(q.n * share + hash2(seed, 40 + j)); for (let i = 0; i < n; i++) this.one(s, q, seed * 13 + j * 5 + i, p, v, now, ground); }
  }
  private one(s: StructureDef, q: Piece, sd: number, p: Vec3, v: readonly number[], now: number, ground: number): void {
    if (this.head >= this.limit) this.head = 0; const i = this.head++, a = this.batch.a, R = (k: number) => hash2(sd, k), y = R(1) * 3.14, e = 0.72 + 0.35 * R(2), c = q.tint ?? s.tint, spread = Math.min(6, 1.5 + Math.hypot(v[0], v[2]) * 0.25), vy = Math.max(-8, Math.min(9, v[1] * 0.5 + (R(5) - 0.3) * 4));
    a.n = i; a.put(p[0] + (R(6) - 0.5) * 5, Math.max(ground + 0.3, p[1] + (R(7) - 0.5) * 5), p[2] + (R(8) - 0.5) * 5, q.w[0] + (q.w[1] - q.w[0]) * R(3), q.h[0] + (q.h[1] - q.h[0]) * R(4), q.t, 0, Math.sin(y), 0, Math.cos(y), c[0] * e * q.k, c[1] * e * q.k, c[2] * e * q.k, ground, 0, q.kind, FLAG.fall | FLAG.free, sd & 0xffff, s.id);
    this.vel[i * 4] = Math.max(-22, Math.min(22, v[0] * 0.7)) + (R(9) - 0.5) * spread; this.vel[i * 4 + 1] = vy; this.vel[i * 4 + 2] = Math.max(-22, Math.min(22, v[2] * 0.7)) + (R(10) - 0.5) * spread; this.vel[i * 4 + 3] = now + R(11) * 0.35;
    if (this.hi === this.lo) { this.lo = i; this.hi = i + 1; } else { this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i + 1); } if (this.count < this.head) this.count = this.head;
  }
  flush(): void { if (this.hi > this.lo) this.batch.flush(this.lo, this.hi, this.count); this.lo = this.hi = 0; }
  clear(): void { this.head = this.count = this.lo = this.hi = 0; this.batch.flush(0, 0, 0); }
}
