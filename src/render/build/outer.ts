/**
 * The town beyond the block map: every square that land leads streets around, and the loose quarters on slopes and shores, filled with houses out of the place's own recipes. Five to nine rectangles
 * each, in the same facade pictures as everything else. Nothing here breaks, so it is one buffer, sorted by the hour of the clock it stands at (sectors.ts), and one draw call or two. Bigger things nearer to the middle, bungalows further out.
 */
import { landHalf, shoreAt } from '../../sim/places/land.ts';
import { type BlockKind, type BlockRecipe, COVER, type PlaceLayout, type StructureDef, type Vec3 } from '../../types.ts';
import { groundY, outerBlocks, Plots, settled } from '../land/height.ts';
import type { Assets } from './assets.ts';
import { KIND, WALL_MODE } from './glsl.ts';
import { ALWAYS } from './live.ts';
import type { Sectors } from './sectors.ts';
import type { Store } from './store.ts';
import { d0, d1, d2, dice } from './styles.ts';
import { type Block, blockOf } from './town.ts';

const FIRST = 300, LAST = 419, H = Math.SQRT1_2, TILE = 100, WALLED = new Set(['glass', 'concrete', 'brick', 'deco', 'brutalist', 'retail', 'warehouse', 'house']), MAT = { shingle: 9, claytile: 10, seam: 11 };
const ROOFS: Record<'shingle' | 'claytile' | 'seam', readonly Vec3[]> = { shingle: [[0.075, 0.072, 0.07], [0.12, 0.10, 0.085], [0.15, 0.085, 0.065], [0.10, 0.11, 0.115]], claytile: [[0.36, 0.15, 0.085], [0.30, 0.13, 0.08], [0.40, 0.20, 0.12]], seam: [[0.20, 0.22, 0.235], [0.24, 0.25, 0.255]] };
type Shape = 'rows' | 'court' | 'small' | 'big' | 'houses' | 'sheds';
/** One row of the table of looks: a style in one colour. */
interface Sort { row: number; shape: Shape; roof: 'flat' | 'gable' | 'hip' | 'mansard'; cell: number; storey: number; low: number; high: number; plain: number; }
interface Out { far: Store; hours: Sectors; a: Assets; rows: Float32Array; sw: number; row(b: Block, i: number): void; }

export function* outer(l: PlaceLayout, o: Out): Generator<void, void, void> {
  const mid = l.grid, X0 = mid.x0 + (mid.cols * mid.pitch) / 2, Z0 = mid.z0 + (mid.rows * mid.pitch) / 2, away2 = (q: { x: number; z: number }): number => (q.x - X0) ** 2 + (q.z - Z0) ** 2, squares = [...outerBlocks(l)].sort((a, b) => away2(a) - away2(b)), sorts = new Map<BlockKind, Sort[]>(); let hour = 0; o.hours.begin(X0, Z0); if (!squares.length) return; let next = FIRST; const base = l.structures[0], roofAt = (r: number, c: Vec3): void => { o.rows.set(c, (r * o.sw + 8) * 4); };
  const sort = (style: StructureDef['style'], look: StructureDef['look'], tint: Vec3, low: number, high: number, times: number, into: Sort[]): void => {
    if (next > LAST) return; const row = next++, home = style === 'house' || look === 'mission', cell = home ? 5 : 7.5, storey = home ? 3.1 : style === 'warehouse' ? 6 : 3.72, k = dice(row, l.seed, 3), b = blockOf({ ...base, id: row, name: '', look, style, tint, seed: k & 0xffff, nx: 2, ny: 3, nz: 2, sx: cell, sy: storey, sz: cell, mask: undefined }); o.row(b, row); const e = row * o.sw * 4; o.rows[e + 20] = o.rows[e + 21] = o.rows[e + 22] = 0;
    const clay = look === 'mission' || b.look.plan === 'stucco', roof: Sort['roof'] = look === 'mansard' ? 'mansard' : home ? (clay || d0(k) < 0.4 ? 'hip' : 'gable') : 'flat', cover = roof === 'mansard' ? 'seam' : clay ? 'claytile' : 'shingle'; if (roof !== 'flat') roofAt(row, ROOFS[cover][(k >>> 7) % ROOFS[cover].length]); if (roof === 'mansard') o.rows[e + 30] = TILE + MAT.seam; else if (roof !== 'flat') o.rows[e + 30] = TILE + MAT[cover];
    const shape: Shape = look === 'mansard' ? 'court' : look === 'brownstone' || look === 'walkup' ? 'rows' : look === 'neon' || look === 'tiled' ? 'small' : home ? 'houses' : style === 'warehouse' || style === 'retail' ? 'sheds' : 'big'; for (let i = 0; i < times; i++) into.push({ row, shape, roof, cell, storey, low, high, plain: o.a.bay.get(b.look.plan === 'house' ? 'house_wall' : 'conc_blank')! });
  };
  // the place's own recipes, each colour a sort of its own
  const recipes = Object.values(l.def.legend) as BlockRecipe[], GREY: Vec3[] = [[0.55, 0.53, 0.48], [0.44, 0.42, 0.38], [0.62, 0.60, 0.55]], HOME: Vec3[] = [[0.70, 0.68, 0.62], [0.62, 0.55, 0.44], [0.50, 0.54, 0.55], [0.66, 0.52, 0.42], [0.45, 0.48, 0.42]], RED: Vec3[] = [[0.42, 0.22, 0.16], [0.50, 0.30, 0.20], [0.36, 0.20, 0.15]];
  const kindOf = (k: BlockKind): Sort[] => {
    let s = sorts.get(k); if (s) return s; s = []; sorts.set(k, s); const own = recipes.filter((r) => r.mix.length && (r.kind === k || (k === 'lot' && r.kind === 'city'))); let any = false;
    for (const r of own) for (const [style, share, look] of r.mix) { if (!WALLED.has(style) || (k === 'lot') !== (style === 'warehouse' || style === 'retail') || (style === 'glass' && share < 5)) continue; any = true; const tints = r.tints.length ? r.tints : style === 'house' ? HOME : style === 'brick' ? RED : style === 'glass' ? [[0.1, 0.16, 0.2] as Vec3] : GREY, n = Math.min(3, tints.length), hi = Math.min(r.floors[1], style === 'warehouse' ? 1 : 9); for (let i = 0; i < (style === 'house' ? tints.length : n); i++) sort(style, look, tints[(i * 2 + (share | 0)) % tints.length], Math.max(1, Math.min(r.floors[0], hi) * 0.5), hi, Math.max(1, Math.round(share)), s); }
    if (!any) { if (k === 'suburb') for (const t of HOME) sort('house', undefined, t, 1, 2, 1, s); else if (k === 'lot') { sort('retail', undefined, GREY[0], 1, 1, 1, s); sort('warehouse', undefined, GREY[1], 1, 1, 1, s); } else { for (const t of GREY) sort('concrete', undefined, t, 2, 6, 1, s); for (const t of RED) sort('brick', undefined, t, 2, 5, 1, s); } }
    return s;
  };
  const { far } = o, put = (t: Sort, kind: number, f: number, only: number, x: number, y: number, z: number, w: number, h: number, nu: number, nv: number, qx: number, qy: number, qz: number, qw: number, seed: number, inset = -1): void => far.add(hour, 0, (ALWAYS | ((inset < 0 ? 0 : 2 | (Math.round(inset * 1024) << 2)) << 17)) >>> 0, (only | (f << 8) | ((WALL_MODE + kind) << 16)) >>> 0, (t.row | (seed << 16)) >>> 0, ((nu << 16) | (nv << 24)) >>> 0, x, y, z, w, h, 1, qx, qy, qz, qw);
  /** Sloping rectangle or trapezium over the eave of one side: a = where it faces, d = eave from the middle, w = its length, run and rise of the slope, inset = how much shorter it is at the top, on each side. */
  const slope = (t: Sort, x: number, y: number, z: number, a: number, d: number, w: number, run: number, rise: number, inset: number, seed: number): void => { const S = Math.sin(a), C = Math.cos(a), b = (Math.atan2(rise, run) - Math.PI / 2) / 2, sb = Math.sin(b), cb = Math.cos(b), s2 = Math.sin(a / 2), c2 = Math.cos(a / 2), len = Math.hypot(run, rise); put(t, KIND.roof, 2, 255, x + S * d - (C * w) / 2, y, z + C * d + (S * w) / 2, w, len, Math.max(1, Math.round(w / t.cell)), Math.max(1, Math.round(len / t.cell)), c2 * sb, s2 * cb, -s2 * sb, c2 * cb, seed, inset); };
  const house = (t: Sort, x: number, z: number, yaw: number, W: number, D: number, floors: number, seed: number, dy = 0): void => {
    if (far.n + 12 > far.fixed) return; // a place with more houses than fit goes without the last ones: nearest first, so those at the horizon
    const S = Math.sin(yaw), C = Math.cos(yaw), at = (u: number, v: number): number => groundY(l, x + u * C + v * S, z - u * S + v * C), lo = Math.min(at(-W / 2, -D / 2), at(W / 2, -D / 2), at(-W / 2, D / 2), at(W / 2, D / 2)) - 0.25, y = dy || lo, nu = Math.max(1, Math.round(W / t.cell)), nd = Math.max(1, Math.round(D / t.cell)), h = floors * t.storey + (dy ? 0 : 0.35), top = y + h; hour = o.hours.of(x, z, Math.hypot(W, D) / 2 + 1, y, top + 6);
    for (let i = 0; i < 4; i++) { const a = yaw + (i * Math.PI) / 2, s = Math.sin(a), c = Math.cos(a), w = i & 1 ? D : W, d = (i & 1 ? W : D) / 2; put(t, KIND.facade, [4, 0, 5, 1][i], dy ? t.plain : 255, x + s * d - (c * w) / 2, y, z + c * d + (s * w) / 2, w, h, i & 1 ? nd : nu, floors, 0, Math.sin(a / 2), 0, Math.cos(a / 2), seed); }
    const flat = (yy: number, w: number, d: number): void => { const c2 = Math.cos(yaw / 2) * H, s2 = Math.sin(yaw / 2) * H; put(t, KIND.roof, 2, 255, x - (w / 2) * C + (d / 2) * S, yy, z + (w / 2) * S + (d / 2) * C, w, d, Math.max(1, Math.round(w / t.cell)), Math.max(1, Math.round(d / t.cell)), -c2, s2, s2, c2, seed); }, P = Math.PI / 2;
    if (t.roof === 'flat') return flat(top, W, D); if (t.roof === 'mansard') { const run = 1.7; slope(t, x, top, z, yaw, D / 2, W, run, 3.6, run / W, seed); slope(t, x, top, z, yaw + P * 2, D / 2, W, run, 3.6, run / W, seed); slope(t, x, top, z, yaw + P, W / 2, D, run, 3.6, run / D, seed); slope(t, x, top, z, yaw - P, W / 2, D, run, 3.6, run / D, seed); return flat(top + 3.6, W - run * 2, D - run * 2); }
    if (D > W) { const w = W; W = D; D = w; yaw += P; } const e = 0.55, run = D / 2 + e, rise = run * (t.roof === 'hip' ? 0.42 : 0.62), ye = top - (e * rise) / run;
    if (t.roof === 'hip') { const w = W + e * 2, d = D + e * 2; for (const k of [0, 2]) slope(t, x, ye, z, yaw + P * k, D / 2 + e, w, run, rise, Math.min(0.5, run / w), seed); for (const k of [1, 3]) slope(t, x, ye, z, yaw + P * k, W / 2 + e, d, run, rise, 0.5, seed); return; }
    for (const k of [0, 2]) slope(t, x, ye, z, yaw + P * k, D / 2 + e, W + e * 2, run, rise, 0, seed); for (const k of [1, 3]) { const a = yaw + P * k, s = Math.sin(a), c = Math.cos(a), g = (D / 2) * (rise / run); put(t, KIND.facade, 0, t.plain, x + s * (W / 2) - (c * D) / 2, top, z + c * (W / 2) + (s * D) / 2, D, g, Math.max(1, Math.round(D / t.cell)), 1, 0, Math.sin(a / 2), 0, Math.cos(a / 2), seed, 0.5); }
  };
  const g = l.grid, hx = (g.cols * g.pitch) / 2, hz = (g.rows * g.pitch) / 2, mx = g.x0 + hx, mz = g.z0 + hz, M = 33.2; let n = 0;
  for (const q of squares) {
    if (q.kind === 'park') continue; if (!settled(q.x, q.z, d2(dice(Math.round(q.x), Math.round(q.z), 77)))) continue; const kind = q.kind === 'suburb' || q.kind === 'lot' ? q.kind : 'city', all = kindOf(kind); if (!all.length) continue; const s0 = dice(Math.round(q.x), Math.round(q.z), l.seed), away = Math.hypot(Math.max(0, Math.abs(q.x - mx) - hx), Math.max(0, Math.abs(q.z - mz) - hz)), tall = Math.max(0.35, 1 - away / 1100), turn = d1(s0) < 0.5 ? 0 : Math.PI / 2, tS = Math.sin(turn), tC = Math.cos(turn), one = all[(s0 >>> 4) % all.length];
    const spot = (t: Sort, u: number, v: number, W: number, D: number, h: number, flip = 0): void => { const floors = Math.max(1, Math.round((t.low + (t.high - t.low) * d2(h) * d2(h)) * tall)); house(t, q.x + u * tC + v * tS, q.z - u * tS + v * tC, turn + flip, W, D, floors, h & 0xffff); if (t.roof === 'flat' && floors > 2 && t.shape !== 'sheds' && d1(h) < 0.6) { const y = groundY(l, q.x, q.z) - 0.25 + floors * t.storey + 0.3, a = (d0(h) - 0.5) * W * 0.5; house({ ...t, storey: 2.8 }, q.x + (u + a) * tC + v * tS, q.z - (u + a) * tS + v * tC, turn, 5, 4, 1, h & 0xffff, y); } };
    const line = (v: number, D: number, flip: number, len: number): void => { const parts = 3 + (dice(s0, v | 0, 1) % 3), w = Array.from({ length: parts }, (_, i) => 0.7 + d0(dice(s0, i, v | 0))), sum = w.reduce((a, b) => a + b, 0); let u = -len / 2; for (let i = 0; i < parts; i++) { const W = (w[i] / sum) * len, h = dice(s0, i + 7, (v | 0) + 3), same = all.filter((t) => t.shape === one.shape); spot(same[h % same.length], u + W / 2, v, W, D, h, flip); u += W; } };
    if (one.shape === 'houses') { for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) { const h = dice(s0, i, r + 11); if (d0(h) < 0.06) continue; const t = all[(h >>> 5) % all.length]; if (t.shape === 'houses') spot(t, (i - 2) * 13.4 + (d1(h) - 0.5) * 2, (r ? 1 : -1) * (19 + d2(h) * 3), 8.6 + d1(h) * 2.6, 9 + d0(h) * 4.5, h, r ? 0 : Math.PI); } }
    else if (one.shape === 'rows' || one.shape === 'court') { const D = one.shape === 'court' ? 14 : 15.5; line(M - D / 2, D, 0, M * 2); line(D / 2 - M, D, Math.PI, M * 2); if (one.shape === 'court') for (const k of [-1, 1]) spot(one, k * (M - 7), 0, M * 2 - D * 2, 14, dice(s0, k, 5), Math.PI / 2); }
    else if (one.shape === 'small') { for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) { const h = dice(s0, i, r + 23), same = all.filter((t) => t.shape === 'small'), t = same[h % same.length]; spot(t, (i - 1.5) * 16.6, (r - 1.5) * 16.6, 11.5 + d0(h) * 4.4, 11.5 + d1(h) * 4.4, h, r < 2 ? Math.PI : 0); } }
    else if (one.shape === 'sheds') { const h = dice(s0, 1, 1), W = 34 + d0(h) * 26, D = 24 + d1(h) * 16; spot(one, 0, -M + D / 2 + 2, W, D, h); if (d2(h) < 0.6 && D < 32) spot(one, -14 + d0(h) * 20, M - 11, 22 + d1(h) * 12, 18, dice(h, 2, 2)); }
    else { const big = all.filter((t) => t.shape === 'big'); for (let r = 0; r < 2; r++) for (let i = 0; i < 2; i++) { const h = dice(s0, i, r + 31); if (d0(h) < 0.1) continue; const t = big[h % big.length], W = 24 + d1(h) * 8, D = 18 + d2(h) * 13; spot(t, (i ? 1 : -1) * (M - W / 2), (r ? 1 : -1) * (M - D / 2), W, D, h, r ? 0 : Math.PI); } }
    if (++n % 4 === 0) yield;
  }
  // no streets lead there: slopes, shores, corners. One house per sample of the land
  const P = Plots.of(l), f = l.land, TOWN = COVER.indexOf('town'), half = landHalf(f), loose = kindOf('suburb').filter((t) => t.shape === 'houses'); if (!loose.length) return;
  for (let q = 0; q < (f.n - 3) * 2; q++) { // from the middle outwards, for the same reason
    const j = (f.n >> 1) + (q & 1 ? -1 : 1) * ((q + 1) >> 1); if (j < 1 || j >= f.n - 1) continue;
    for (let i = 1; i < f.n - 1; i++) {
      if (f.cover[i + f.n * j] !== TOWN) continue; const h = dice(i, j, l.seed + 5), x = i * f.cell - half + (d0(h) - 0.5) * 5, z = j * f.cell - half + (d1(h) - 0.5) * 5, u = (x - g.x0) / g.pitch, v = (z - g.z0) / g.pitch, c = Math.floor(u) - P.c0, r = Math.floor(v) - P.r0, inside = c >= 0 && r >= 0 && c < P.nc && r < P.nr, k = inside ? P.kind[c + P.nc * r] : -1; if ((k >= 0 && k < 9) || (u > 0 && v > 0 && u < g.cols && v < g.rows) || shoreAt(f, x, z) < 15 || !settled(x, z, d2(h))) continue;
      const near = (q: number): number => Math.abs(q - Math.round(q)) * g.pitch; if (k >= 0 && (near(u) < 20 || near(v) < 20)) continue; house(loose[h % loose.length], x, z, (j & 1 ? Math.PI : 0) + (d2(h) - 0.5) * 0.06, 8.6 + d1(h) * 3, 9 + d2(h) * 4, 1 + ((h >>> 13) & 1), h & 0xffff);
    }
    if (q % 8 === 0) yield;
  }
}
