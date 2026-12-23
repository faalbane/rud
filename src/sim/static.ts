/** Everything about a place that never changes during a run, computed once and shared by all sims of that place. */
import type { CityLayout, StructureDef } from '../types.ts';
import { cellCenter } from './city.ts';
import { STYLES } from './catalog.ts';
import { dcos, dsin } from './dmath.ts';

/** Edge of the buckets cells are found with, and of the map tiles whose structures are handed to the physics engine together. */
export const BUCKET = 16, TILE = 48;
/** A regular grid over the ground of a place: origin on a multiple of its cell size, so that the partition is the same for every place. */
export interface Grid { x0: number; z0: number; nx: number; nz: number; n: number }
export function gridOver(L: CityLayout, cell: number, margin: number): Grid {
  const b = L.bounds, x0 = Math.floor((b.x0 - margin) / cell) * cell, z0 = Math.floor((b.z0 - margin) / cell) * cell, nx = Math.max(1, Math.ceil((b.x1 + margin - x0) / cell)), nz = Math.max(1, Math.ceil((b.z1 + margin - z0) / cell));
  return { x0, z0, nx, nz, n: nx * nz };
}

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
  /** Uniform bucket grid over cell centres. The outermost buckets also hold everything beyond them. */
  grid: Grid; ny: number; y0: number; /** Highest cell top. */ top: number;
  bucketStart: Int32Array; bucketItems: Int32Array; bucketInit: Uint16Array;
  info: StructInfo[];
  hp: Float64Array;
  levelInit: Uint16Array; levels: number; columns: number;
  tileGrid: Grid; tiles: number[][];             // map tile -> structures whose footprint is near it
  /** Vehicles parked on a roof, by supporting cell. */
  roofCars: Map<number, number[]>;
  /** Structures with a road running through them high above the ground: decks, and the anchorages at their ends. */
  carries: Uint8Array;
  /** Stadium section -> the sections either side of it. */
  ring: Map<number, number[]>;
}

const cache = new WeakMap<CityLayout, StaticCity>();

export function staticCity(layout: CityLayout): StaticCity {
  const g = prepareStatic(layout); for (;;) { const r = g.next(); if (r.done) return r.value; }
}
/** The same in slices of a millisecond or two. */
export function* prepareStatic(layout: CityLayout): Generator<void, StaticCity, void> {
  const hit = cache.get(layout); if (hit) return hit;
  const n = layout.totalCells, S = layout.structures;
  const cx = new Float64Array(n), cy = new Float64Array(n), cz = new Float64Array(n), cs = new Uint16Array(n), solid = new Uint8Array(n), hp = new Float64Array(n);
  const grid = gridOver(layout, BUCKET, 0), y0 = -BUCKET / 2, ny = Math.max(1, Math.ceil((layout.bounds.y1 - y0) / BUCKET)), nb = grid.n * ny, bucketStart = new Int32Array(nb + 1), bucketInit = new Uint16Array(nb), bucketOf = new Int32Array(n);
  const out = { layout, cx, cy, cz, cs, solid, hp, grid, ny, y0, top: 0, bucketStart, bucketInit } as StaticCity, info: StructInfo[] = (out.info = []);
  let levels = 0, columns = 0, work = 0; const p: [number, number, number] = [0, 0, 0];
  for (const s of S) {
    const c = dcos(s.yaw), sn = dsin(s.yaw), hx = s.sx / 2, hy = s.sy / 2, hz = s.sz / 2; let count = 0; hp.fill(s.hp, s.cell0, s.cell0 + s.cells);
    for (let i = 0; i < s.cells; i++) {
      if (s.mask && !s.mask[i]) continue;
      const g = s.cell0 + i; cellCenter(s, i, p);
      cx[g] = p[0]; cy[g] = p[1]; cz[g] = p[2]; cs[g] = s.id; solid[g] = 1; count++;
      const b = bucket(out, p[0], p[1], p[2]); bucketOf[g] = b; bucketInit[b]++;
    }
    const W = s.nx * s.sx / 2, D = s.nz * s.sz / 2; out.top = Math.max(out.top, s.y + s.ny * s.sy);
    info.push({ cells: count, rad: Math.max(3, (hx + hy + hz) / 3), cos: c, sin: sn, hx, hy, hz, ex: Math.abs(hx * c) + Math.abs(hz * sn), ez: Math.abs(hx * sn) + Math.abs(hz * c),
      mass: STYLES[s.style].mass, level0: levels, col0: columns, R: Math.sqrt(W * W + D * D), height: s.ny * s.sy });
    levels += s.ny; columns += s.nx * s.nz; if ((work += s.cells + 60) > 4000) { work = 0; yield; }
  }
  for (let b = 0; b < nb; b++) bucketStart[b + 1] = bucketStart[b] + bucketInit[b];
  yield;
  const fill = bucketStart.slice(), bucketItems = (out.bucketItems = new Int32Array(bucketStart[nb]));
  for (let g = 0; g < n; g++) if (solid[g]) bucketItems[fill[bucketOf[g]]++] = g;
  const levelInit = (out.levelInit = new Uint16Array(levels)); out.levels = levels; out.columns = columns;
  for (const s of S) for (let i = 0; i < s.cells; i++) if (solid[s.cell0 + i]) levelInit[info[s.id].level0 + Math.floor(i / (s.nx * s.nz))]++;
  yield;
  const T = (out.tileGrid = gridOver(layout, TILE, TILE)), tiles: number[][] = (out.tiles = Array.from({ length: T.n }, () => []));
  for (const s of S) { // a structure belongs to every tile its footprint comes within 14 m of
    const W = s.nx * s.sx / 2, D = s.nz * s.sz / 2, i = info[s.id], ex = Math.abs(W * i.cos) + Math.abs(D * i.sin) + TILE / 2 + 14, ez = Math.abs(W * i.sin) + Math.abs(D * i.cos) + TILE / 2 + 14, at = (k: number) => T.x0 + (k + 0.5) * TILE, up = (k: number) => T.z0 + (k + 0.5) * TILE;
    for (let tz = Math.max(0, Math.floor((s.z - ez - T.z0) / TILE) - 1); tz < T.nz && up(tz) < s.z + ez; tz++) { if (Math.abs(s.z - up(tz)) >= ez) continue; for (let tx = Math.max(0, Math.floor((s.x - ex - T.x0) / TILE) - 1); tx < T.nx && at(tx) < s.x + ex; tx++) if (Math.abs(s.x - at(tx)) < ex) tiles[tx + T.nx * tz].push(s.id); }
  }
  yield;
  const roofCars = (out.roofCars = new Map<number, number[]>()); work = 0;
  for (const v of layout.vehicles) {
    if (v.mode !== 0 || v.y < 5) continue; if (++work % 60 === 0) yield;
    const c = roofCell(S, solid, v.x, v.y, v.z); if (c < 0) continue;
    const l = roofCars.get(c); if (l) l.push(v.id); else roofCars.set(c, [v.id]);
  }
  const carries = (out.carries = new Uint8Array(S.length)), lanes = new Set<string>();
  for (const v of layout.vehicles) {
    if (!v.onDeck || !v.mode) continue; const at = v.axis ? v.x : v.z, k = `${v.axis} ${Math.round(at)} ${v.lo} ${v.hi} ${v.y}`; if (lanes.has(k)) continue; lanes.add(k);
    for (const s of S) { const i = info[s.id], along = v.axis ? s.z : s.x, e = i.R, over = Math.abs(at - (v.axis ? s.x : s.z)) < e; if (over && s.y < v.y && s.y + i.height > v.y - 5 && along + e > v.lo && along - e < v.hi) carries[s.id] = 1; }
  }
  const bowl = S.filter((s) => s.style === 'stadium'); out.ring = new Map(); bowl.forEach((s, i) => out.ring.set(s.id, [bowl[(i + 1) % bowl.length].id, bowl[(i + bowl.length - 1) % bowl.length].id]));
  cache.set(layout, out); return out;
}

export function bucket(st: StaticCity, x: number, y: number, z: number): number {
  const G = st.grid, i = Math.floor((x - G.x0) / BUCKET), j = Math.floor((y - st.y0) / BUCKET), k = Math.floor((z - G.z0) / BUCKET);
  return (i < 0 ? 0 : i >= G.nx ? G.nx - 1 : i) + G.nx * ((k < 0 ? 0 : k >= G.nz ? G.nz - 1 : k) + G.nz * (j < 0 ? 0 : j >= st.ny ? st.ny - 1 : j));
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
