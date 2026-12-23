/** The buildings of the place as the renderer sees them: grids of cells, their outer faces merged into rectangles, and the pen that writes parts in a building's own axes. */
import type { PlaceLayout, StructureDef, Vec3 } from '../../types.ts';
import type { Assets } from './assets.ts';
import { KIND, MERGED, WALL_MODE } from './glsl.ts';
import { Store, W } from './store.ts';
import { baysFor, dice, type Look, lookOf, storeysFor } from './styles.ts';

/** Tangent and normal of the six faces in the building's axes: +x -x +y -y +z -z. Walls run left to right as seen from outside. */
export const FACES = [{ n: [1, 0, 0], t: [0, 0, -1], q: Math.PI / 2 }, { n: [-1, 0, 0], t: [0, 0, 1], q: -Math.PI / 2 }, { n: [0, 1, 0], t: [1, 0, 0], q: 0 }, { n: [0, -1, 0], t: [1, 0, 0], q: 0 }, { n: [0, 0, 1], t: [1, 0, 0], q: 0 }, { n: [0, 0, -1], t: [-1, 0, 0], q: Math.PI }] as const;
export const SIDES = [0, 1, 4, 5] as const;
const H = Math.SQRT1_2;
export type Pack = (r: number, g: number, b: number, a?: number) => number;
/** Colours go through a square root so that dark ones keep their steps. */
export const pack: Pack = (r, g, b, a = 0) => (Math.round(Math.sqrt(Math.min(1, Math.max(0, r))) * 255) | (Math.round(Math.sqrt(Math.min(1, Math.max(0, g))) * 255) << 8) | (Math.round(Math.sqrt(Math.min(1, Math.max(0, b))) * 255) << 16) | (Math.round(a * 255) << 24)) >>> 0;

export interface Block { s: StructureDef; look: Look; walled: boolean; cos: number; sin: number; /** Bounding ball. */ cx: number; cy: number; cz: number; r: number; /** Bays per cell: x faces ground and upper, z faces ground and upper; storeys per cell. */ bays: [number, number, number, number]; storeys: number; broken: boolean; /** Top cells of a spire: no walls, a needle. */ tip: [number, number, number][]; }

const PLAIN = new Set(['glass', 'concrete', 'brick', 'deco', 'brutalist', 'retail', 'warehouse', 'parking', 'house']), SPECIAL_LOOKS = new Set(['navy', 'watchtower', 'lattice', 'pylon', 'cable', 'statue', 'jet', 'saucer', 'bunker', 'sphere', 'monument', 'hangar']);
/** Has walls from the facade pictures? Tanks, cranes and ships are all parts. */
function hasWalls(s: StructureDef): boolean { if (s.look === 'hall' || s.look === 'terminal' || s.look === 'collider') return true; if (SPECIAL_LOOKS.has(s.look ?? '')) return false; if (s.style === 'greenhouse') return !s.mask; return PLAIN.has(s.style) && !(s.style === 'brick' && s.nx === 1 && s.nz === 1 && s.ny > 4); }
export function blockOf(def: StructureDef): Block {
  let s = def; const tip: Block['tip'] = []; if (s.look === 'spire' && s.mask) { const n = s.nx * s.nz, mask = s.mask.slice(); for (let y = s.ny - 1; y > 0; y--) { let at = -1, k = 0; for (let i = 0; i < n; i++) if (mask[y * n + i]) { at = i; k++; } if (k > 1) break; if (k) { mask[y * n + at] = 0; tip.unshift([at % s.nx, y, Math.floor(at / s.nx)]); } } s = { ...s, mask }; }
  const look = lookOf(s), hx = s.nx * s.sx / 2, hy = s.ny * s.sy / 2, hz = s.nz * s.sz / 2, gx = baysFor(s.sx, 2.5), gz = baysFor(s.sz, 2.5), ux = baysFor(s.sx, look.bay), uz = baysFor(s.sz, look.bay);
  return { s, look, walled: hasWalls(s), cos: Math.cos(s.yaw), sin: Math.sin(s.yaw), cx: s.x, cy: s.y + hy, cz: s.z, r: Math.hypot(hx, hy, hz) + (s.style === 'crane' ? 24 : s.style === 'deck' ? 4 + Math.max(0, s.y) : 4), bays: [gz, uz, gx, ux], storeys: storeysFor(s.sy), broken: false, tip };
}
export const has = (s: StructureDef, ix: number, iy: number, iz: number): boolean => ix >= 0 && iy >= 0 && iz >= 0 && ix < s.nx && iy < s.ny && iz < s.nz && (!s.mask || s.mask[ix + s.nx * (iz + s.nz * iy)] === 1);
export const local = (s: StructureDef, ix: number, iy: number, iz: number): number => ix + s.nx * (iz + s.nz * iy);

export interface Extra { yaw?: number; /** Whole turn instead of a yaw, in the building's axes. */ q?: readonly [number, number, number, number]; tint?: number; seed?: number; group?: number; mode?: number; extra?: number; flags?: number; meshlet?: number; }
export interface Stores { walls: Store; k8: Store; k32: Store; c8: Store; c32: Store; /** The town around the block map. */ far: Store; }
/** An instance somebody may want to change later: its store and its number there. */
export interface Placed { st: Store; n: number; }
export const colour = (c: Vec3): number => pack(c[0], c[1], c[2]);
/** Shipping containers come in the colours of lines that do not exist. */
export const containerTint = (cell: number): number => { const c = ([[0.24, 0.045, 0.03], [0.03, 0.09, 0.20], [0.05, 0.13, 0.07], [0.36, 0.17, 0.03], [0.42, 0.42, 0.40], [0.13, 0.05, 0.03], [0.04, 0.15, 0.17], [0.20, 0.20, 0.21]] as const)[dice(cell, 3, 3) & 7]; return pack(c[0], c[1], c[2]); };

/** Writes instances in a building's own axes (metres from the middle of its footprint, y from its base). */
export class Pen {
  b!: Block; unit = 0; row = 0; /** true = into the pages of a running crash instead of the fixed part. */ live = false; tint = 0xffffff; seed = 0; /** Collects the instances written. */ log: Placed[] | null = null;
  constructor(readonly st: Stores, readonly a: Assets) {}
  at(b: Block, unit: number, row = unit): this { this.b = b; this.unit = unit; this.row = row; this.tint = 0xffffff; return this; }
  part(name: string, cell: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, e: Extra = {}): void {
    const m = this.a.models.get(name); if (!m) throw new Error('no part ' + name); const { s, cos, sin } = this.b, st = m.cls === 1 ? this.st.walls : m.cut ? (m.cls === 8 ? this.st.c8 : this.st.c32) : m.cls === 8 ? this.st.k8 : this.st.k32, seed = e.seed ?? (this.seed = (this.seed * 73 + 41) & 0xffff);
    let qx = 0, qy = 0, qz = 0, qw = 1; const ay = (s.yaw + (e.yaw ?? 0)) / 2, sy2 = Math.sin(ay), cy2 = Math.cos(ay); if (e.q) { const [a, b, c, d] = e.q; qx = cy2 * a + sy2 * c; qy = cy2 * b + sy2 * d; qz = cy2 * c - sy2 * a; qw = cy2 * d - sy2 * b; } else { qy = sy2; qw = cy2; }
    const wx = s.x + x * cos + z * sin, wz = s.z - x * sin + z * cos, wy = s.y + y, a0 = (cell | ((e.flags ?? 0) << 17)) >>> 0, a2 = (this.row | (seed << 16)) >>> 0, a3 = (e.tint ?? this.tint) >>> 0, lo = e.meshlet ?? 0, hi = e.meshlet === undefined ? m.count : lo + 1;
    for (let k = lo; k < hi; k++) { const a1 = ((m.first + k * m.cls) | ((e.mode ?? 0) << 16) | ((e.extra ?? 0) << 24)) >>> 0; if (this.live) { const n = st.more(this.unit, a0, a1, a2, a3, wx, wy, wz, sx, sy, sz, qx, qy, qz, qw); if (this.log && n >= 0) this.log.push({ st, n }); } else st.add(this.unit, e.group ?? 0, a0, a1, a2, a3, wx, wy, wz, sx, sy, sz, qx, qy, qz, qw); }
  }
  /** 32 quads whose places are written by somebody else, in this building's axes. Live only. */
  quads(first: number, cell: number, mode: number, tint: number): void { const { s } = this.b; this.st.k32.more(this.unit, cell >>> 0, (first | (mode << 16)) >>> 0, this.row, tint >>> 0, s.x, s.y, s.z, 1, 1, 1, 0, Math.sin(s.yaw / 2), 0, Math.cos(s.yaw / 2)); }
  /** Instance i of a store once more, somewhere else in this building and turned. Live only. */
  again(st: Store, i: number, cell: number, x: number, y: number, z: number, q: readonly [number, number, number, number], mode: number, extra: number): void {
    const { s, cos, sin } = this.b, o = i * W, S = Math.sin(s.yaw / 2), C = Math.cos(s.yaw / 2), [a, b, c, d] = q, { u, f } = st, n = st.more(this.unit, cell >>> 0, ((u[o + 1] & 0xffff) | (mode << 16) | (extra << 24)) >>> 0, u[o + 2], u[o + 3], s.x + x * cos + z * sin, s.y + y, s.z - x * sin + z * cos, f[o + 7], f[o + 8], f[o + 9], C * a + S * c, C * b + S * d, C * c - S * a, C * d - S * b); if (this.log && n >= 0) this.log.push({ st, n });
  }
  /** One cell of the facade, torn off: its lower left corner and turn in this building's axes. Live only. */
  sheet(f: number, u: number, v: number, cell: number, x: number, y: number, z: number, q: readonly [number, number, number, number]): void {
    const { s, cos, sin } = this.b, S = Math.sin(s.yaw / 2), C = Math.cos(s.yaw / 2), [a, b, c, d] = q, st = this.st.walls, n = st.more(this.unit, cell >>> 0, (255 | (f << 8) | ((WALL_MODE + KIND.facade) << 16)) >>> 0, this.row, (u | (v << 8) | (1 << 16) | (1 << 24)) >>> 0, s.x + x * cos + z * sin, s.y + y, s.z - x * sin + z * cos, f < 2 ? s.sz : s.sx, s.sy, 1, C * a + S * c, C * b + S * d, C * c - S * a, C * d - S * b); if (this.log && n >= 0) this.log.push({ st, n });
  }
  /** Rectangle of wall, nu x nv cells of face f, lower left cell (u, v) counted along the face as seen from outside. */
  wall(kind: number, f: number, cell: number, plane: number, u: number, v: number, nu: number, nv: number, flags = 0, only = 255, group = 0): void {
    const { s, cos, sin } = this.b, F = FACES[f]; let x: number, y: number, z: number, w: number, h: number, qx = 0, qy = 0, qz = 0, qw = 1; const HX = s.nx * s.sx / 2, HZ = s.nz * s.sz / 2;
    if (f === 2 || f === 3) { const top = f === 2; w = nu * s.sx; h = nv * s.sz; x = u * s.sx - HX; y = plane * s.sy; z = top ? HZ - v * s.sz : v * s.sz - HZ; const a = s.yaw / 2, S = Math.sin(a), C = Math.cos(a), t = top ? -H : H; qx = C * t; qy = S * H; qz = -S * t; qw = C * H; }
    else { const along = f < 2; w = nu * (along ? s.sz : s.sx); h = nv * s.sy; const t = u * (along ? s.sz : s.sx) - (along ? HZ : HX); x = F.n[0] * (plane * s.sx) + F.t[0] * t; z = F.n[2] * (plane * s.sz) + F.t[2] * t; y = v * s.sy; const a = (s.yaw + F.q) / 2; qy = Math.sin(a); qw = Math.cos(a); }
    const wx = s.x + x * cos + z * sin, wz = s.z - x * sin + z * cos, a0 = (cell | (flags << 17)) >>> 0, a1 = (only | (f << 8) | ((WALL_MODE + kind) << 16)) >>> 0, a2 = this.row, a3 = (u | (v << 8) | (nu << 16) | (nv << 24)) >>> 0;
    if (this.live) this.st.walls.more(this.unit, a0, a1, a2, a3, wx, s.y + y, wz, w, h, 1, qx, qy, qz, qw); else this.st.walls.add(this.unit, group, a0, a1, a2, a3, wx, s.y + y, wz, w, h, 1, qx, qy, qz, qw);
  }
}
/** A face as a grid of its own: layers from the outside in, columns from left to right as seen from outside, rows upwards. at + l * dl + u * du + v * dv = the cell behind it, l - 1 = the one in front of that. */
export interface Grid { layers: number; nu: number; nv: number; at: number; dl: number; du: number; dv: number; }
export function gridOf(s: StructureDef, f: number): Grid {
  const { nx, ny, nz } = s, Y = nx * nz;
  switch (f) {
    case 0: return { layers: nx, nu: nz, nv: ny, at: nx - 1 + (nz - 1) * nx, dl: -1, du: -nx, dv: Y }; case 1: return { layers: nx, nu: nz, nv: ny, at: 0, dl: 1, du: nx, dv: Y };
    case 4: return { layers: nz, nu: nx, nv: ny, at: (nz - 1) * nx, dl: -nx, du: 1, dv: Y }; case 5: return { layers: nz, nu: nx, nv: ny, at: nx - 1, dl: nx, du: -1, dv: Y };
    case 2: return { layers: ny, nu: nx, nv: nz, at: (ny - 1) * Y + (nz - 1) * nx, dl: -Y, du: 1, dv: -nx }; default: return { layers: ny, nu: nx, nv: nz, at: 0, dl: Y, du: 1, dv: nx };
  }
}
/** How far the face of a layer is from the middle, in cells (up: from the base). */
export const planeOf = (s: StructureDef, f: number, layer: number): number => f < 2 ? s.nx / 2 - layer : f > 3 ? s.nz / 2 - layer : f === 2 ? s.ny - layer : layer;

/** Layer, column and row of a cell on face f. */
export const cellOn = (s: StructureDef, f: number, x: number, y: number, z: number): [number, number, number] => { switch (f) { case 0: return [s.nx - 1 - x, s.nz - 1 - z, y]; case 1: return [x, z, y]; case 4: return [s.nz - 1 - z, x, y]; case 5: return [z, s.nx - 1 - x, y]; case 2: return [s.ny - 1 - y, x, s.nz - 1 - z]; default: return [y, x, z]; } };

const used = new Uint8Array(64 * 64);
/** Every outer face of the grid as few rectangles. hit(f, layer, u, v, nu, nv, cell) */
export function rectangles(s: StructureDef, hit: (f: number, layer: number, u: number, v: number, nu: number, nv: number, cell: number) => void): void {
  const m = s.mask;
  for (let f = 0; f < 6; f++) {
    const { layers, nu: NU, nv: NV, at, dl, du, dv } = gridOf(s, f);
    for (let l = 0; l < (m ? layers : 1); l++) {
      if (f === 3 && l === 0) continue; used.fill(1, 0, NU * NV); let any = false; // 1 = nothing to draw here
      for (let v = 0, k = 0; v < NV; v++) for (let u = 0, c = at + l * dl + v * dv; u < NU; u++, k++, c += du) if (!m || (m[c] && (l === 0 || !m[c - dl]))) { used[k] = 0; any = true; }
      if (any) for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) {
        const k = u + v * NU; if (used[k]) continue; let nu = 1, nv = 1; while (u + nu < NU && !used[k + nu]) nu++; grow: while (v + nv < NV) { for (let i = 0; i < nu; i++) if (used[k + nv * NU + i]) break grow; nv++; }
        for (let b = 0; b < nv; b++) used.fill(1, k + b * NU, k + b * NU + nu); hit(f, l, u, v, nu, nv, s.cell0 + at + l * dl + u * du + v * dv); u += nu - 1;
      }
    }
  }
}
export function wallsOf(pen: Pen): void { const { s } = pen.b; rectangles(s, (f, l, u, v, nu, nv, cell) => pen.wall(f === 2 ? KIND.roof : f === 3 ? KIND.under : KIND.facade, f, cell, planeOf(s, f, l), u, v, nu, nv, MERGED)); }
export type { PlaceLayout };
/** onFace() in the world. */
export function onFaceXZ(b: Block, f: number, plane: number, along: number, out: number, to: [number, number]): void { const { s } = b, F = FACES[f], d = plane * (f < 2 ? s.sx : s.sz) + out, x = F.n[0] * d + F.t[0] * along, z = F.n[2] * d + F.t[2] * along; to[0] = s.x + x * b.cos + z * b.sin; to[1] = s.z - x * b.sin + z * b.cos; }
