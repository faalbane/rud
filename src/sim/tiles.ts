/** Who is standing where: tiles of 4 m, two storeys (the street, and whatever runs above it). */
import type { CityLayout, VehicleDef } from '../types.ts';
import { VEHICLES } from './catalog.ts';
import { dcos, dsin } from './dmath.ts';
import { gridOver, type Grid } from './static.ts';

/** Edge of a tile. */
export const Q = 4;
export const RUBBLE = -1, FOREVER = 1e9;
/** Vehicles that stand still until something hits them, by tile: a chain of entries per tile, the same for every run in a place. */
export interface Standing { head: Int32Array; next: Int32Array; id: Int32Array }

export class Tiles {
  readonly G: Grid; readonly N: number;
  /** 0 = nobody, RUBBLE, else index in bodies + 1; and the step at which it was there. */
  readonly who: Int32Array; readonly when: Int32Array;
  /** Step at which something very heavy came down here. */
  readonly crush: Int32Array; readonly standing: Standing;
  constructor(L: CityLayout) {
    const G = (this.G = gridOver(L, Q, 24)); this.N = G.n; this.who = new Int32Array(G.n * 2); this.when = new Int32Array(G.n * 2); this.crush = new Int32Array(G.n);
    let s = cache.get(L); if (!s) cache.set(L, (s = this.park(L.vehicles))); this.standing = s;
  }
  private park(V: readonly VehicleDef[]): Standing {
    const head = new Int32Array(this.N).fill(-1), next: number[] = [], id: number[] = [];
    for (const d of V) {
      if (d.mode || d.y > 5) continue; const h = VEHICLES[d.type].l / 2, n = Math.ceil(h / 1.5), c = dcos(d.yaw), s = dsin(d.yaw); let was = -1;
      for (let k = -n; k <= n; k++) { const a = (h - 0.3) * k / n, t = this.at(d.x + s * a, d.z + c * a); if (t < 0 || t === was) continue; was = t; next.push(head[t]); id.push(d.id); head[t] = id.length - 1; }
    }
    return { head, next: Int32Array.from(next), id: Int32Array.from(id) };
  }
  at(x: number, z: number): number {
    const G = this.G, i = Math.floor((x - G.x0) / Q), k = Math.floor((z - G.z0) / Q);
    return i < 0 || k < 0 || i >= G.nx || k >= G.nz ? -1 : i + G.nx * k;
  }
  /** Something the size of a truck, from (x, z) along (lx, lz): every tile under its long axis is taken. */
  occupy(i: number, x: number, y: number, z: number, lx: number, lz: number, half: number, stamp: number): void {
    if (y > 20) return; const up = y > 6.5 ? this.N : 0, n = half > 3 ? Math.ceil(half / 1.8) : 1;
    for (let k = -n; k <= n; k++) { const a = (half - 0.2) * k / n, t = this.at(x + lx * a, z + lz * a); if (t >= 0) { this.who[up + t] = i + 1; this.when[up + t] = stamp; } }
  }
  /** Rubble that traffic runs into for the rest of the run. */
  block(x: number, z: number, up = 0): void { const t = this.at(x, z); if (t >= 0) { this.who[up + t] = RUBBLE; this.when[up + t] = FOREVER; } }
  /** A slab of masonry lands around (x, z). */
  crushAt(x: number, z: number, step: number): void { for (let a = -3; a <= 3; a += 3) for (let b = -3; b <= 3; b += 3) { const t = this.at(x + a, z + b); if (t >= 0) this.crush[t] = step; } }
}
const cache = new WeakMap<CityLayout, Standing>();
