/**
 * Where instances live. One Store per size of quad list (1, 8, 32) and program. Its one buffer on the card has three parts:
 *   fixed   what stands there after load(), sorted by group (0 always drawn, CROWN too, but never into the wide shadow map; 1 / 2 / 3 only nearer and nearer), within a group by unit (= building, or block of the outer town)
 *   pages   what the crash adds: opened walls, rubble, stumps; handed out to units in pages of 32. Those of single rectangles are drawn straight from here: tens of thousands, but nothing to copy
 *   view    copies of what is in view, and behind them of what throws shadows into the crisp map. Looking at a few thousand instances one by one takes less than a tenth of a millisecond, and leaves a quarter of what the buildings in view are made of.
 * An instance is twelve 32 bit numbers, see glsl.ts.
 */
import * as THREE from 'three';
import { MODE } from './glsl.ts';

export const W = 12, GROUPS = 5, PAGE = 32, UNITS = 1500; const SPARE = 5;
/** Group of what runs round a roof: a line in the picture from any distance, nothing in a shadow map with half a metre to a texel. It stands second, so the groups after it move up by one. */
export const CROWN = 9;
const fl = new Float32Array(1), un = new Uint32Array(fl.buffer);
export const bits = (x: number): number => { fl[0] = x; return un[0]; };
const s16 = (x: number): number => Math.round(Math.max(-1, Math.min(1, x)) * 32767) & 0xffff;

export class Store {
  readonly u: Uint32Array; readonly f: Float32Array; readonly buf: THREE.InstancedInterleavedBuffer; n = 0; readonly start: Uint32Array[] = []; readonly count: Uint16Array[] = []; readonly groupN = [0, 0, 0, 0, 0];
  /** What was added and is not sorted yet: only there while a place is being loaded. */ private tmp = new Uint32Array(0); private tf = new Float32Array(0); private tg = new Uint8Array(0); private tu = new Uint16Array(0); private pagesUsed = 0; private head: Int32Array; private tail: Int32Array; private next: Int32Array; private fill: Uint8Array; private lo = 1e9; private hi = 0; readonly viewAt: number; readonly backAt: number; /** In view; near the crisp shadow map. */ seen = 0; cast = 0; lost = 0;
  constructor(readonly quads: number, readonly fixed: number, readonly pages: number, readonly view: number, readonly behind = 0) {
    const total = fixed + pages * PAGE + view + behind; this.u = new Uint32Array(total * W); this.f = new Float32Array(this.u.buffer); this.viewAt = fixed + pages * PAGE; this.backAt = this.viewAt + view; this.buf = new THREE.InstancedInterleavedBuffer(this.u, W); this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let g = 0; g < GROUPS; g++) { this.start.push(new Uint32Array(UNITS)); this.count.push(new Uint16Array(UNITS)); }
    this.head = new Int32Array(UNITS).fill(-1); this.tail = new Int32Array(UNITS).fill(-1); this.next = new Int32Array(pages).fill(-1); this.fill = new Uint8Array(pages);
  }
  /** Geometry whose first instance is number `at` of the buffer. */
  geometry(at: number): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry(), v = new Float32Array(this.quads * 4), ix = new Uint16Array(this.quads * 6); for (let i = 0; i < v.length; i++) v[i] = i; for (let q = 0; q < this.quads; q++) ix.set([0, 1, 2, 0, 2, 3].map((k) => q * 4 + k), q * 6);
    g.setAttribute('position', new THREE.BufferAttribute(v, 1)); g.setIndex(new THREE.BufferAttribute(ix, 1)); this.attributes(at).forEach((a, i) => g.setAttribute('i' + 'ABC'[i], a)); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); return g;
  }

  attributes(at: number): THREE.InterleavedBufferAttribute[] { return [0, 1, 2].map((i) => new THREE.InterleavedBufferAttribute(this.buf, 4, at * W + i * 4)); }

  // ── filling ──
  begin(): void { if (!this.tmp.length) { this.tmp = new Uint32Array(this.fixed * W); this.tf = new Float32Array(this.tmp.buffer); this.tg = new Uint8Array(this.fixed); this.tu = new Uint16Array(this.fixed); } this.n = 0; this.seen = this.cast = this.lost = 0; }
  private static write(u: Uint32Array, f: Float32Array, o: number, a0: number, a1: number, a2: number, a3: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, qx: number, qy: number, qz: number, qw: number): void {
    u[o] = a0; u[o + 1] = a1; u[o + 2] = a2; u[o + 3] = a3; f[o + 4] = x; f[o + 5] = y; f[o + 6] = z; f[o + 7] = sx; f[o + 8] = sy; f[o + 9] = sz; u[o + 10] = s16(qx) | (s16(qy) << 16); u[o + 11] = s16(qz) | (s16(qw) << 16);
  }
  add(unit: number, group: number, a0: number, a1: number, a2: number, a3: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, qx: number, qy: number, qz: number, qw: number): void {
    if (this.n >= this.fixed) { this.lost++; return; } const i = this.n++; this.tg[i] = group === CROWN ? 1 : group ? group + 1 : 0; this.tu[i] = unit; Store.write(this.tmp, this.tf, i * W, a0, a1, a2, a3, x, y, z, sx, sy, sz, qx, qy, qz, qw);
  }
  /** Sorts what was added into place. */
  *settle(): Generator<void, void, void> {
    let o = 0; const { tg, tu, tmp, u, n } = this;
    for (let g = 0; g < GROUPS; g++) {
      const st = this.start[g], ct = this.count[g], o0 = o; ct.fill(0); for (let i = 0; i < n; i++) if (tg[i] === g) ct[tu[i]]++; for (let k = 0; k < UNITS; k++) { st[k] = o; o += ct[k]; } this.groupN[g] = o - o0;
      ct.fill(0); for (let i = 0; i < n; i++) { if (tg[i] !== g) continue; const k = tu[i], a = i * W, b = (st[k] + ct[k]++) * W; for (let j = 0; j < W; j++) u[b + j] = tmp[a + j]; } yield;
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
  touch(i: number): void { this.rad[i] = 0; if (i < this.lo) this.lo = i; if (i + 1 > this.hi) this.hi = i + 1; }
  /** Instances in pages handed out so far. Places not filled yet are zero, size included, and draw nothing. */
  get paged(): number { return this.pagesUsed * PAGE; }
  /** Pages nobody has taken yet. */
  get left(): number { return this.pages - this.pagesUsed; }

  // ── what is drawn ──
  /** How far every instance reaches from its place, metres; 0 = not looked at yet, 1e9 = it bends or is written by somebody else. */
  private rad = new Float32Array(0); /** Its second longest side, metres: how wide a ledge looks from far away. Below zero: crumbs, strips and ledges, whose shadow in the crisp map nobody misses on a small screen (lean). */ private wide = new Float32Array(0); lean = false; private box: (first: number) => Float32Array | null = () => null; private cells: Uint8Array = new Uint8Array(0); private xf: Float32Array = new Float32Array(0);
  /** Everything stands. box: smallest and largest corner of a list of quads. cells: which of them still stand (tCell); xf: where those are that have moved (tXf). */
  *measure(box: (first: number) => Float32Array | null, cells: Uint8Array, xf: Float32Array): Generator<void, void, void> {
    if (!this.rad.length) { this.rad = new Float32Array(this.viewAt); this.wide = new Float32Array(this.viewAt); } this.box = box; this.cells = cells; this.xf = xf; for (let i = 0; i < this.n; i++) { this.reach(i); if ((i & 4095) === 4095) yield; } this.rad.fill(0, this.fixed);
  }
  private reach(i: number): number {
    const { f } = this, o = i * W, a1 = this.u[o + 1], mode = (a1 >>> 16) & 255, b = mode === MODE.plain || mode === MODE.part || mode === MODE.dust ? this.box(a1 & 0xffff) : null; if (!b) return (this.rad[i] = 1e9);
    const x = Math.max(-b[0], b[3]) * Math.abs(f[o + 7]), y = Math.max(-b[1], b[4]) * Math.abs(f[o + 8]), z = Math.max(-b[2], b[5]) * Math.abs(f[o + 9]), w = (b[3] - b[0]) * Math.abs(f[o + 7]), h = (b[4] - b[1]) * Math.abs(f[o + 8]), d = (b[5] - b[2]) * Math.abs(f[o + 9]), m = w + h + d - Math.max(w, h, d) - Math.min(w, h, d); const flat = h < 1.1 && h < 0.25 * Math.min(w, d); this.wide[i] = flat && this.quads === 32 && w < 4.6 && d < 4.6 ? -0.55 * h /* a heap of crumbs is gone when its crumbs are */ : flat || h < 0.5 || m < 0.4 ? -m : m; return (this.rad[i] = Math.max(1e-9 /* nothing there yet, but looked at */, Math.sqrt(x * x + y * y + z * z)));
  }
  /**
   * Copies whatever of these units still stands and lies inside four planes (P: normal and distance, four times) to `at`, in the order given, and says how many that were. The first lod[unit] groups. What rides a falling part of a building may be anywhere and always comes along; loose bodies are looked up, with SPARE metres to go until somebody looks again.
   * slope: how much wider the planes open per metre from the eye E. least: smallest radius per metre of distance that is worth drawing, and the least width too (in pixels: 2 across, a ledge 2 wide on small cards, 0.7 on others); small: smallest radius at all (for shadows).
   */
  gather(units: Uint16Array, to: number, lod: Uint8Array, P: Float64Array, E: Float64Array, slope: number, least: number, small: number, at: number, room: number): number {
    const { u, f, rad, cells, xf, wide } = this, lean = this.lean && small > 0, thin = small > 0 ? 0 : least * (this.lean ? 2 : 0.7), end = at + room, ex = E[0], ey = E[1], ez = E[2], a0 = P[0], b0 = P[1], c0 = P[2], d0 = P[3], a1 = P[4], b1 = P[5], c1 = P[6], d1 = P[7], a2 = P[8], b2 = P[9], c2 = P[10], d2 = P[11], a3 = P[12], b3 = P[13], c3 = P[14], d3 = P[15]; let o = at;
    for (let k = 0; k < to; k++) {
      const i = units[k], l = lod[i]; let g = 0, p = -1;
      for (;;) { // the groups of the building, then its pages
        let s: number, e: number; if (g < l) { s = this.start[g][i]; e = s + this.count[g][i]; g++; } else { p = p < 0 ? this.head[i] : this.next[p]; if (p < 0) break; s = this.fixed + p * PAGE; e = s + this.fill[p]; }
        let run = s; // copied in runs: what is wanted mostly stands together
        for (let j = s, q = s * W; j <= e; j++, q += W) {
          if (j < e) {
            const c = (u[q] & 0x1ffff) * 4, slot = cells[c] + cells[c + 1] * 256; if (slot !== 255) {
              let r = rad[j] || this.reach(j); if (r > 1e8 || (slot && slot < 255)) continue; let x = f[q + 4], y = f[q + 5], z = f[q + 6]; const small_ = r < small;
              if (slot) { const t = slot * 16, A = xf[t], B = xf[t + 1], C = xf[t + 2], D = xf[t + 3]; x -= xf[t + 4]; y -= xf[t + 5]; z -= xf[t + 6]; const p0 = B * z - C * y + D * x, p1 = C * x - A * z + D * y, p2 = A * y - B * x + D * z; x += 2 * (B * p2 - C * p1) + xf[t + 8]; y += 2 * (C * p0 - A * p2) + xf[t + 9]; z += 2 * (A * p1 - B * p0) + xf[t + 10]; r += SPARE; }
              const X = x - ex, Y = y - ey, Z = z - ez, d = Math.sqrt(X * X + Y * Y + Z * Z), m = -r - d * slope;
              if (!small_ && !(lean && wide[j] < 0) && Math.abs(wide[j]) >= d * thin && r >= d * least && a0 * x + b0 * y + c0 * z + d0 >= m && a1 * x + b1 * y + c1 * z + d1 >= m && a2 * x + b2 * y + c2 * z + d2 >= m && a3 * x + b3 * y + c3 * z + d3 >= m) continue;
            }
          }
          let n = j - run; if (n > 0) { if (o + n > end) { this.lost++; n = end - o; } u.copyWithin(o * W, run * W, (run + n) * W); o += n; } run = j + 1;
        }
      }
    }
    return o - at;
  }
  /** What the picture needs, and what throws a shadow into the crisp map. */
  show(seen: number, cast: number): void { this.seen = seen; this.cast = cast; if (seen) this.buf.addUpdateRange(this.viewAt * W, seen * W); if (cast) this.buf.addUpdateRange(this.backAt * W, cast * W); this.flush(); this.buf.needsUpdate = true; }
  /** All standing instances of these units (walls: a few hundred rectangles, not worth looking at one by one). */
  compose(units: Uint16Array, n: number, lod: Uint8Array): void {
    const { u, viewAt } = this; let o = viewAt; const end = viewAt + this.view; for (let k = 0; k < n; k++) { const i = units[k], l = lod[i]; for (let g = 0; g < l; g++) { let c = this.count[g][i]; if (!c) continue; if (o + c > end) { this.lost++; c = end - o; } const a = this.start[g][i]; u.copyWithin(o * W, a * W, (a + c) * W); o += c; } }
    this.show(o - viewAt, 0);
  }
  flush(): void { if (this.hi > this.lo) { this.buf.addUpdateRange(this.lo * W, (this.hi - this.lo) * W); this.buf.needsUpdate = true; this.lo = 1e9; this.hi = 0; } }
}
