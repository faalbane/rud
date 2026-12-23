/** Everything about a layout that never changes during a run, computed once and shared by all sims of that layout. */
import type { CityLayout, StructureDef } from '../types.ts';
import { cellCenter } from './city.ts';
import { STYLES } from './catalog.ts';
import { dcos, dsin } from './dmath.ts';

/** Uniform bucket grid over cell centres. The outermost buckets also hold everything beyond them. */
export const BUCKET = 16, BX = 80, BZ = 64, BY = 17, BX0 = -640, BZ0 = -448, BY0 = -8;
/** Structures are handed to the physics engine one map tile at a time. */
export const TILE = 48, TX = 44, TZ = 31, TX0 = -672, TZ0 = -528;

export interface StructInfo {
  cells: number;                 // solid cells at start
  cos: number; sin: number;
  hx: number; hy: number; hz: number;    // cell half extents, local
  ex: number; ez: number;                // cell half extents, world AABB
  rad: number;                   // rough cell radius, for blast distances (a storage tank is a single huge cell)
  mass: number;                  // tonnes per cell
  level0: number;                // offset into levelInit
  col0: number;                  // offset into the global column arrays
  R: number;                     // horizontal bounding radius
  height: number;
}
export interface StaticCity {
  layout: CityLayout;
  cx: Float64Array; cy: Float64Array; cz: Float64Array;
  cs: Uint16Array;               // cell -> structure id
  solid: Uint8Array;
  bucketStart: Int32Array; bucketItems: Int32Array; bucketInit: Uint16Array;
  info: StructInfo[];
  levelInit: Uint16Array; levels: number; columns: number;
  tiles: number[][];             // map tile -> structures whose footprint is near it
  /** Vehicles parked on a roof, by supporting cell. */
  roofCars: Map<number, number[]>;
  /** Stadium section -> the sections either side of it. */
  ring: Map<number, number[]>;
}

const cache = new WeakMap<CityLayout, StaticCity>();

export function staticCity(layout: CityLayout): StaticCity {
  const hit = cache.get(layout); if (hit) return hit;
  const n = layout.totalCells, S = layout.structures;
  const cx = new Float64Array(n), cy = new Float64Array(n), cz = new Float64Array(n), cs = new Uint16Array(n), solid = new Uint8Array(n);
  const nb = BX * BZ * BY, bucketStart = new Int32Array(nb + 1), bucketInit = new Uint16Array(nb), bucketOf = new Int32Array(n);
  const info: StructInfo[] = [];
  let levels = 0, columns = 0; const p: [number, number, number] = [0, 0, 0];
  for (const s of S) {
    const c = dcos(s.yaw), sn = dsin(s.yaw), hx = s.sx / 2, hy = s.sy / 2, hz = s.sz / 2; let count = 0;
    for (let i = 0; i < s.cells; i++) {
      if (s.mask && !s.mask[i]) continue;
      const g = s.cell0 + i; cellCenter(s, i, p);
      cx[g] = p[0]; cy[g] = p[1]; cz[g] = p[2]; cs[g] = s.id; solid[g] = 1; count++;
      const b = bucket(p[0], p[1], p[2]); bucketOf[g] = b; bucketInit[b]++;
    }
    const W = s.nx * s.sx / 2, D = s.nz * s.sz / 2;
    info.push({ cells: count, rad: Math.max(3, (hx + hy + hz) / 3), cos: c, sin: sn, hx, hy, hz, ex: Math.abs(hx * c) + Math.abs(hz * sn), ez: Math.abs(hx * sn) + Math.abs(hz * c),
      mass: STYLES[s.style].mass, level0: levels, col0: columns, R: Math.sqrt(W * W + D * D), height: s.ny * s.sy });
    levels += s.ny; columns += s.nx * s.nz;
  }
  for (let b = 0; b < nb; b++) bucketStart[b + 1] = bucketStart[b] + bucketInit[b];
  const fill = bucketStart.slice(), bucketItems = new Int32Array(bucketStart[nb]);
  for (let g = 0; g < n; g++) if (solid[g]) bucketItems[fill[bucketOf[g]]++] = g;
  const levelInit = new Uint16Array(levels);
  for (const s of S) for (let i = 0; i < s.cells; i++) if (solid[s.cell0 + i]) levelInit[info[s.id].level0 + Math.floor(i / (s.nx * s.nz))]++;
  const tiles: number[][] = [];
  for (let tz = 0; tz < TZ; tz++) for (let tx = 0; tx < TX; tx++) {
    const x = TX0 + (tx + 0.5) * TILE, z = TZ0 + (tz + 0.5) * TILE, list: number[] = [];
    for (const s of S) { const W = s.nx * s.sx / 2, D = s.nz * s.sz / 2, i = info[s.id];
      const ex = Math.abs(W * i.cos) + Math.abs(D * i.sin), ez = Math.abs(W * i.sin) + Math.abs(D * i.cos);
      if (Math.abs(s.x - x) < ex + TILE / 2 + 14 && Math.abs(s.z - z) < ez + TILE / 2 + 14) list.push(s.id); }
    tiles.push(list);
  }
  const roofCars = new Map<number, number[]>();
  for (const v of layout.vehicles) {
    if (v.mode !== 0 || v.y < 5) continue;
    const c = roofCell(S, solid, v.x, v.y, v.z); if (c < 0) continue;
    const l = roofCars.get(c); if (l) l.push(v.id); else roofCars.set(c, [v.id]);
  }
  const ring = new Map<number, number[]>(), bowl = S.filter((s) => s.style === 'stadium'); bowl.forEach((s, i) => ring.set(s.id, [bowl[(i + 1) % bowl.length].id, bowl[(i + bowl.length - 1) % bowl.length].id]));
  const out: StaticCity = { layout, cx, cy, cz, cs, solid, bucketStart, bucketItems, bucketInit, info, levelInit, levels, columns, tiles, roofCars, ring };
  cache.set(layout, out); return out;
}

export function bucket(x: number, y: number, z: number): number {
  const i = Math.floor((x - BX0) / BUCKET), j = Math.floor((y - BY0) / BUCKET), k = Math.floor((z - BZ0) / BUCKET);
  return (i < 0 ? 0 : i >= BX ? BX - 1 : i) + BX * ((k < 0 ? 0 : k >= BZ ? BZ - 1 : k) + BZ * (j < 0 ? 0 : j >= BY ? BY - 1 : j));
}
function roofCell(S: StructureDef[], solid: Uint8Array, x: number, y: number, z: number): number {
  for (const s of S) {
    if (s.yaw !== 0 || Math.abs(s.y + s.ny * s.sy - y) > 0.5) continue;
    const ix = Math.floor((x - s.x) / s.sx + s.nx / 2), iz = Math.floor((z - s.z) / s.sz + s.nz / 2);
    if (ix < 0 || iz < 0 || ix >= s.nx || iz >= s.nz) continue;
    const c = s.cell0 + ix + s.nx * (iz + s.nz * (s.ny - 1)); if (solid[c]) return c;
  }
  return -1;
}
