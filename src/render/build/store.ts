/**
 * Where instances live. One Store per size of quad list (1, 8, 32) and program. Its one buffer on the card has three parts:
 *   fixed   what stands there after load(), sorted by group (0 always drawn, 1 / 2 / 3 only nearer and nearer), within a group by unit (= building, or block of the outer town)
 *   pages   what the crash adds: opened walls, rubble, stumps; handed out to units in pages of 32. Those of single rectangles are drawn straight from here: tens of thousands, but nothing to copy
 *   view    copies of what is in view this frame, and behind them what stands behind the camera and only throws shadows. Copying whole ranges is a memmove, costs next to nothing and makes one draw call out of hundreds.
 * An instance is twelve 32 bit numbers, see glsl.ts.
 */
import * as THREE from 'three';

export const W = 12, GROUPS = 4, PAGE = 32, UNITS = 1500;
const fl = new Float32Array(1), un = new Uint32Array(fl.buffer);
export const bits = (x: number): number => { fl[0] = x; return un[0]; };
const s16 = (x: number): number => Math.round(Math.max(-1, Math.min(1, x)) * 32767) & 0xffff;

export class Store {
  readonly u: Uint32Array; readonly f: Float32Array; readonly buf: THREE.InstancedInterleavedBuffer; n = 0; readonly start: Uint32Array[] = []; readonly count: Uint16Array[] = []; readonly groupN = [0, 0, 0, 0];
  /** What was added and is not sorted yet: only there while a place is being loaded. */ private tmp = new Uint32Array(0); private tf = new Float32Array(0); private tg = new Uint8Array(0); private tu = new Uint16Array(0); private pagesUsed = 0; private head: Int32Array; private tail: Int32Array; private next: Int32Array; private fill: Uint8Array; private lo = 1e9; private hi = 0; readonly viewAt: number; readonly backAt: number; /** In view, the first `cast` of them near the crisp shadow map; behind the camera, the first `backCast` near it. */ seen = 0; cast = 0; back = 0; backCast = 0; lost = 0;
  constructor(readonly quads: number, readonly fixed: number, readonly pages: number, readonly view: number, readonly behind = 0) {
    const total = fixed + pages * PAGE + view + behind; this.u = new Uint32Array(total * W); this.f = new Float32Array(this.u.buffer); this.viewAt = fixed + pages * PAGE; this.backAt = this.viewAt + view; this.buf = new THREE.InstancedInterleavedBuffer(this.u, W); this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let g = 0; g < GROUPS; g++) { this.start.push(new Uint32Array(UNITS)); this.count.push(new Uint16Array(UNITS)); }
    this.head = new Int32Array(UNITS).fill(-1); this.tail = new Int32Array(UNITS).fill(-1); this.next = new Int32Array(pages).fill(-1); this.fill = new Uint8Array(pages);
  }
  /** Geometry whose first instance is number `at` of the buffer. */
  geometry(at: number): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry(), v = new Float32Array(this.quads * 4), ix = new Uint16Array(this.quads * 6); for (let i = 0; i < v.length; i++) v[i] = i; for (let q = 0; q < this.quads; q++) ix.set([0, 1, 2, 0, 2, 3].map((k) => q * 4 + k), q * 6);
    g.setAttribute('position', new THREE.BufferAttribute(v, 1)); g.setIndex(new THREE.BufferAttribute(ix, 1)); for (let i = 0; i < 3; i++) g.setAttribute('i' + 'ABC'[i], new THREE.InterleavedBufferAttribute(this.buf, 4, at * W + i * 4)); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); return g;
  }

  // ── filling ──
  begin(): void { if (!this.tmp.length) { this.tmp = new Uint32Array(this.fixed * W); this.tf = new Float32Array(this.tmp.buffer); this.tg = new Uint8Array(this.fixed); this.tu = new Uint16Array(this.fixed); } this.n = 0; this.seen = this.cast = this.back = this.backCast = this.lost = 0; }
  private static write(u: Uint32Array, f: Float32Array, o: number, a0: number, a1: number, a2: number, a3: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, qx: number, qy: number, qz: number, qw: number): void {
    u[o] = a0; u[o + 1] = a1; u[o + 2] = a2; u[o + 3] = a3; f[o + 4] = x; f[o + 5] = y; f[o + 6] = z; f[o + 7] = sx; f[o + 8] = sy; f[o + 9] = sz; u[o + 10] = s16(qx) | (s16(qy) << 16); u[o + 11] = s16(qz) | (s16(qw) << 16);
  }
  add(unit: number, group: number, a0: number, a1: number, a2: number, a3: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, qx: number, qy: number, qz: number, qw: number): void {
    if (this.n >= this.fixed) { this.lost++; return; } const i = this.n++; this.tg[i] = group; this.tu[i] = unit; Store.write(this.tmp, this.tf, i * W, a0, a1, a2, a3, x, y, z, sx, sy, sz, qx, qy, qz, qw);
  }
  /** Sorts what was added into place. */
  *settle(): Generator<void, void, void> {
    let o = 0; const { tg, tu, tmp, u, n } = this;
    for (let g = 0; g < GROUPS; g++) {
      const st = this.start[g], ct = this.count[g]; st.fill(0); ct.fill(0); const o0 = o; let last = -1;
      for (let i = 0; i < n; i++) { if (tg[i] !== g) continue; const k = tu[i]; if (k !== last) { st[k] = o; last = k; } ct[k]++; const a = i * W, b = o * W; for (let j = 0; j < W; j++) u[b + j] = tmp[a + j]; o++; } this.groupN[g] = o - o0; yield;
    }
    this.tmp = new Uint32Array(0); this.tf = new Float32Array(0); this.tg = new Uint8Array(0); this.tu = new Uint16Array(0); this.reset(); this.buf.addUpdateRange(0, n * W); this.buf.needsUpdate = true;
  }

  // ── what the crash adds ──
  reset(): void { if (this.pagesUsed) { this.u.fill(0, this.fixed * W, (this.fixed + this.paged) * W); this.buf.addUpdateRange(this.fixed * W, this.paged * W); this.buf.needsUpdate = true; } this.head.fill(-1); this.tail.fill(-1); this.next.fill(-1); this.fill.fill(0); this.pagesUsed = 0; this.lo = 1e9; this.hi = 0; }
  /** Instance number of a free place that belongs to `unit`, -1 when all are taken. */
  private slot(unit: number): number { let p = this.tail[unit]; if (p < 0 || this.fill[p] >= PAGE) { if (this.pagesUsed >= this.pages) { this.lost++; return -1; } const q = this.pagesUsed++; if (p < 0) this.head[unit] = q; else this.next[p] = q; this.tail[unit] = q; p = q; } return this.fixed + p * PAGE + this.fill[p]++; }
  more(unit: number, a0: number, a1: number, a2: number, a3: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, qx: number, qy: number, qz: number, qw: number): number {
    const i = this.slot(unit); if (i < 0) return -1; Store.write(this.u, this.f, i * W, a0, a1, a2, a3, x, y, z, sx, sy, sz, qx, qy, qz, qw); this.touch(i); return i;
  }
  touch(i: number): void { if (i < this.lo) this.lo = i; if (i + 1 > this.hi) this.hi = i + 1; }
  /** Instances in pages handed out so far. Places not filled yet are zero, size included, and draw nothing. */
  get paged(): number { return this.pagesUsed * PAGE; }
  /** Pages nobody has taken yet. */
  get left(): number { return this.pages - this.pagesUsed; }

  // ── what is drawn ──
  /** Units in the order given: nSeen are in the picture, nCast of them can throw a shadow into the crisp map; then those behind the camera, which only throw shadows: up to nBack into that map, up to nAll elsewhere. */
  compose(units: Uint16Array, nCast: number, nSeen: number, nBack: number, nAll: number, lod: Uint8Array, pages = true): void {
    const { u, viewAt, backAt } = this; if (!this.behind) nBack = nAll = nSeen; let o = viewAt, end = viewAt + this.view; const copy = (a: number, c: number): void => { if (!c) return; if (o + c > end) { this.lost++; c = end - o; } u.copyWithin(o * W, a * W, (a + c) * W); o += c; };
    for (let k = 0; ; k++) {
      if (k === nCast) this.cast = o - viewAt; if (k === nSeen) { this.seen = o - viewAt; o = backAt; end = backAt + this.behind; } if (k === nBack) this.backCast = o - backAt; if (k === nAll) break;
      const i = units[k], l = lod[i]; for (let g = 0; g < l; g++) copy(this.start[g][i], this.count[g][i]); if (pages && this.head[i] >= 0) for (let p = this.head[i]; p >= 0; p = this.next[p]) copy(this.fixed + p * PAGE, this.fill[p]);
    }
    this.back = o - backAt; if (this.seen) this.buf.addUpdateRange(viewAt * W, this.seen * W); if (this.back) this.buf.addUpdateRange(backAt * W, this.back * W); this.flush(); this.buf.needsUpdate = true;
  }
  flush(): void { if (this.hi > this.lo) { this.buf.addUpdateRange(this.lo * W, (this.hi - this.lo) * W); this.buf.needsUpdate = true; this.lo = 1e9; this.hi = 0; } }
}
