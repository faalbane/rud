/** The outer town lies around the block map like the numbers around a clock. Its houses are sorted by hour, so that the hours in the picture are one stretch of the buffer, or two where it wraps round. */
import * as THREE from 'three';
import type { Store } from './store.ts';

const N = 12, F = 7;
export class Sectors {
  /** Per hour: a box that holds its houses, turned to look at the middle: centre, half sizes outwards, up and across. */
  private readonly box = new Float32Array(N * F); private readonly raw = new Float32Array(N * 5); private X = 0; private Z = 0; private readonly on = new Uint8Array(N); private readonly attrs: THREE.InterleavedBufferAttribute[][] = [];
  /** Stretch of hours last picked: first, how many. */ private from = 0; private many = 0;
  constructor(private readonly st: Store) {}
  begin(x: number, z: number): void { this.X = x; this.Z = z; for (let i = 0; i < N; i++) this.raw.set([1e9, -1e9, 1e9, -1e9, 0], i * 5); }
  /** Hour of a house; r = how far it reaches, y0 to y1 its height. */
  of(x: number, z: number, r: number, y0: number, y1: number): number {
    const dx = x - this.X, dz = z - this.Z, i = Math.min(N - 1, Math.floor((Math.atan2(dz, dx) / (2 * Math.PI) + 0.5) * N)), a = ((i + 0.5) / N - 0.5) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), b = this.raw, o = i * 5, out = dx * c + dz * s, across = Math.abs(dz * c - dx * s);
    b[o] = Math.min(b[o], out - r); b[o + 1] = Math.max(b[o + 1], out + r); b[o + 2] = Math.min(b[o + 2], y0); b[o + 3] = Math.max(b[o + 3], y1); b[o + 4] = Math.max(b[o + 4], across + r); return i;
  }
  /** After the store has settled. */
  end(): void {
    const { raw: b, box: B } = this; this.attrs.length = 0;
    for (let i = 0; i < N; i++) { const o = i * 5, a = ((i + 0.5) / N - 0.5) * 2 * Math.PI, m = (b[o] + b[o + 1]) / 2; B.set(b[o] > b[o + 1] ? [0, -1e9, 0, 0, 0, 0, a] : [this.X + m * Math.cos(a), (b[o + 2] + b[o + 3]) / 2, this.Z + m * Math.sin(a), (b[o + 1] - b[o]) / 2, (b[o + 3] - b[o + 2]) / 2, b[o + 4], a], i * F); this.attrs.push(this.st.attributes(this.first(i))); }
  }
  private first(i: number): number { let n = 0; for (let k = 0; k < i; k++) n += this.st.count[0][k]; return n; }
  /** Is hour i on the right side of a plane? */
  private touches(i: number, nx: number, ny: number, nz: number, d: number): boolean { const B = this.box, o = i * F, c = Math.cos(B[o + 6]), s = Math.sin(B[o + 6]); return nx * B[o] + ny * B[o + 1] + nz * B[o + 2] + d + Math.abs(nx * c + nz * s) * B[o + 3] + Math.abs(ny) * B[o + 4] + Math.abs(nz * c - nx * s) * B[o + 5] >= 0; }
  /** What lies inside these planes (normal and distance, four numbers each). */
  see(planes: Float32Array | Float64Array, n: number): this { for (let i = 0; i < N; i++) { let on = this.st.count[0][i] > 0; for (let k = 0; on && k < n * 4; k += 4) on = this.touches(i, planes[k], planes[k + 1], planes[k + 2], planes[k + 3]); this.on[i] = +on; } return this.span(); }
  all(): this { this.on.fill(1); return this.span(); }
  /** The longest gap stays out, everything else is drawn. */
  private span(): this {
    const { on } = this; let best = 0, end = 0; for (let i = 0; i < N; i++) { let k = 0; while (k < N && !on[(i + k) % N]) k++; if (k > best) { best = k; end = (i + k) % N; } } this.from = best ? end : 0; this.many = N - best; return this;
  }
  /** Points a geometry at its half of the stretch: up to the end of the buffer, or what comes after the wrap. */
  aim(g: THREE.InstancedBufferGeometry, rest: boolean): void {
    const past = Math.max(0, this.from + this.many - N), a = rest ? 0 : this.from, b = rest ? past : this.from + this.many - past; let n = 0; for (let i = a; i < b; i++) n += this.st.count[0][i]; g.instanceCount = n; const at = this.attrs[a]; if (at && n) for (let i = 0; i < 3; i++) g.attributes['i' + 'ABC'[i]] = at[i];
  }
}
