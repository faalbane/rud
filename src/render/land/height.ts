/** Where streets, plots and the ground are, as they are drawn. Pure, no three.js: for everybody who puts something on the ground. */
import { coverAt, heightAt, landHalf, shoreAt } from '../../sim/places/land.ts';
import { streetsOf } from '../../sim/places/streets.ts';
import { COVER, type BlockKind, type PlaceLayout, type StructureDef } from '../../types.ts';
import { hash } from './waves.ts';
export { hash };

/** Height of pavements and plots above the carriageway, metres. The simulation's ground is y = 0. */
export const KERB = 0.15;
/** Half a street, corner radius of the kerb, width of the pavement. */
export const HALF = 10, CORNER = 3, WALK = 4.5;
const TOWN = COVER.indexOf('town');

/** What the ground of a tile is laid out as. The first nine are BlockKind; wild: open country; quay: the strip between a street and the water. */
export const KINDS = ['city', 'park', 'stadium', 'refinery', 'port', 'lot', 'suburb', 'plaza', 'substation', 'wild', 'quay'] as const;
export type TileKind = (typeof KINDS)[number];

const cache = new WeakMap<PlaceLayout, Plots>();
/** Which squares of the grid (carried on beyond the block map wherever there is a town) have streets around them. */
export class Plots {
  /** Squares before the first column and row, and how many there are each way. */
  readonly c0: number; readonly r0: number; readonly nc: number; readonly nr: number;
  /** Per square: index into KINDS, or -1 = no street touches it, only terrain. */ readonly kind: Int8Array;
  /** Per square, bits: street in the west 1, east 2, north 4, south 8. */ readonly sides: Uint8Array;
  /** Country roads that go on over open ground to the rim: axis as in roads, line, where the last square with a street ends, direction. */ readonly on: { axis: number; line: number; from: number; dir: number }[] = [];
  constructor(readonly l: PlaceLayout) {
    const g = l.grid, H = landHalf(l.land) - 4, c0 = (this.c0 = Math.ceil((-H - g.x0) / g.pitch)), r0 = (this.r0 = Math.ceil((-H - g.z0) / g.pitch)), nc = (this.nc = Math.floor((H - g.x0) / g.pitch) - c0), nr = (this.nr = Math.floor((H - g.z0) / g.pitch) - r0);
    this.kind = new Int8Array(nc * nr).fill(-1); this.sides = new Uint8Array(nc * nr);
    // what each square would like to be
    const want = new Int8Array(nc * nr).fill(-1), stadium = KINDS.indexOf('stadium'); for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) want[c + nc * r] = this.wish(c + c0, r + r0);
    const at = (c: number, r: number) => (c < 0 || r < 0 || c >= nc || r >= nr ? -1 : want[c + nc * r]), mark = (c: number, r: number, bit: number) => { if (c >= 0 && r >= 0 && c < nc && r < nr) this.sides[c + nc * r] |= bit; };
    // the streets of the plan, and beyond it one around every square of town
    for (const s of streetsOf(l)) { const o = s.axis === 0 ? g.x0 : g.z0; for (let k = Math.round((s.lo - o) / g.pitch); k < Math.round((s.hi - o) / g.pitch); k++) if (s.axis === 0) { mark(k - c0, s.i - 1 - r0, 8); mark(k - c0, s.i - r0, 4); } else { mark(s.i - 1 - c0, k - r0, 2); mark(s.i - c0, k - r0, 1); } }
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) { const C = c + c0, R = r + r0; if (at(c, r) < 0 || (C >= 0 && R >= 0 && C < g.cols && R < g.rows)) continue; mark(c, r, 15); mark(c - 1, r, 2); mark(c + 1, r, 1); mark(c, r - 1, 8); mark(c, r + 1, 4); }
    // a country road that ends in the open runs on to the horizon if the way is dry: one more square of street, then the terrain paints it
    const past = new Set<number>(); for (const r of l.roads) if (r.kind === 'bridge' && r.y === 0 && r.width < 18) for (const dir of [-1, 1]) {
      const x = r.axis === 0, end = dir < 0 ? r.lo : r.hi, u = Math.round((end - (x ? g.x0 : g.z0)) / g.pitch) - (dir < 0 ? 1 : 0) - (x ? c0 : r0), i = Math.round((r.line - (x ? g.z0 : g.x0)) / g.pitch) - (x ? r0 : c0), index = (a: number, side: number) => (x ? a + nc * (i - side) : i - side + nc * a), bits = x ? 12 : 3; if (this.on.length >= 6 || ((this.sides[index(u, 0)] | this.sides[index(u, 1)]) & bits)) continue;
      let dry = true; for (let t = 0; t < 700; t += 40) { const a = end + dir * t; dry &&= x ? shoreAt(l.land, a, r.line) > 12 && heightAt(l.land, a, r.line) < 60 : shoreAt(l.land, r.line, a) > 12 && heightAt(l.land, r.line, a) < 60; } if (!dry) continue;
      if (x) { mark(u, i - 1, 8); mark(u, i, 4); } else { mark(i - 1, u, 2); mark(i, u, 1); } past.add(index(u + dir, 0)).add(index(u + dir, 1)); this.on.push({ axis: r.axis, line: r.line, from: end + dir * g.pitch, dir });
    }
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      const me = at(c, r), k = c + nc * r; if (me === stadium) this.sides[k] &= ~((at(c - 1, r) === me ? 1 : 0) | (at(c + 1, r) === me ? 2 : 0) | (at(c, r - 1) === me ? 4 : 0) | (at(c, r + 1) === me ? 8 : 0)); // no street through a stadium
      const s = (a: number, b: number) => (a < 0 || b < 0 || a >= nc || b >= nr ? 0 : this.sides[a + nc * b]), corner = me < 0 && !this.sides[k] && !past.has(k) && ((s(c - 1, r) & 12) || (s(c + 1, r) & 12) || (s(c, r - 1) & 3) || (s(c, r + 1) & 3)); // a square without a street of its own may still have the corner of one in it
      this.kind[k] = me >= 0 ? me : this.sides[k] || corner ? (this.quay(c + c0, r + r0) ? 10 : 9) : -1;
    }
  }
  /** Block (c, r) of the map, counted from its own first block: a street kind, or -1 for water and open country. */
  private wish(c: number, r: number): number {
    const { l } = this, g = l.grid; if (c >= 0 && r >= 0 && c < g.cols && r < g.rows) { const ch = l.def.blocks[r]?.[c]; return ch === '~' || ch === '.' || ch === ',' || ch === ' ' || ch === undefined ? -1 : KINDS.indexOf(l.blocks[c + g.cols * r]); }
    const x = g.x0 + (c + 0.5) * g.pitch, z = g.z0 + (r + 0.5) * g.pitch, at = (dx: number, dz: number) => COVER[coverAt(l.land, x + dx, z + dz)] === 'town' && shoreAt(l.land, x + dx, z + dz) > 16;
    if (Math.max(Math.abs(x), Math.abs(z)) > landHalf(l.land) - 560 - 150 * hash(Math.floor(c / 3) * 5 + 1, Math.floor(r / 3) * 3 + l.seed)) return -1; // the last streets end here and there, long before the picture of the Earth takes over
    if (!at(0, 0) || !at(-46, -46) || !at(46, -46) || !at(-46, 46) || !at(46, 46)) return -1;
    let lo = 1e9, hi = -1e9; for (const dx of [-48, 0, 48]) for (const dz of [-48, 0, 48]) { const h = heightAt(l.land, x + dx, z + dz); lo = Math.min(lo, h); hi = Math.max(hi, h); } if (hi - lo > 26) return -1; // too steep for a street
    return this.use(c, r);
  }
  /** Outside the plan a town has quarters of four to seven squares, each with one use: homes, old town, works. A park now and then. */
  private use(c: number, r: number): number {
    const { l } = this, D = 5, u = Math.floor(c / D), v = Math.floor(r / D); let best = 1e9, q = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = u + i, b = v + j, x = (a + 0.15 + 0.7 * hash(a * 7 + 3, b * 11 + l.seed)) * D, y = (b + 0.15 + 0.7 * hash(a * 13 + 5, b * 5 + l.seed)) * D, d = (c + 0.5 - x) ** 2 + (r + 0.5 - y) ** 2; if (d < best) { best = d; q = hash(a * 3 + 1, b * 29 + l.seed); } }
    const g = l.grid, near = Math.max(-c, c - g.cols + 1, -r, r - g.rows + 1) < 4, h = hash(c * 31 + 7, r * 17 + l.seed); return h < 0.035 ? 1 : q < (near ? 0.35 : 0.62) ? 6 : q < 0.86 ? 0 : 5;
  }
  /** Around the block map, streets that end at the water have a quay there; where the plan says open country ('.') it is a beach. */
  private quay(c: number, r: number): boolean { const { l } = this, g = l.grid; if (l.def.blocks[r]?.[c] === '.' || c < -1 || r < -1 || c > g.cols || r > g.rows) return false; const x = g.x0 + (c + 0.5) * g.pitch, z = g.z0 + (r + 0.5) * g.pitch; let s = 1e9; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) s = Math.min(s, shoreAt(l.land, x + i * 24, z + j * 24)); return s < 3; }
  static of(l: PlaceLayout): Plots { let p = cache.get(l); if (!p) cache.set(l, (p = new Plots(l))); return p; }
}

/** Decks of bridges whose top lies as high as the street (y = 0). They reach a few metres onto the land at both ends: middle and half sizes. */
export const lowDecks = (l: PlaceLayout): { x: number; z: number; w: number; d: number }[] => l.structures.filter((s) => s.style === 'deck' && Math.abs(s.y + s.ny * s.sy) < 0.3).map((s) => ({ x: s.x, z: s.z, w: (s.nx * s.sx) / 2, d: (s.nz * s.sz) / 2 }));

/** Concrete where aircraft stand and around hangars: each group of them in one rectangle, which stops at a runway. */
export interface Apron { x0: number; z0: number; x1: number; z1: number; /** The aircraft on it. */ jets: StructureDef[] }
const parked = new WeakMap<PlaceLayout, Apron[]>();
export function aprons(l: PlaceLayout): Apron[] {
  let out = parked.get(l); if (out) return out; out = []; const rest = l.structures.filter((s) => Math.abs(s.y) < 1 && (s.look === 'jet' || s.look === 'hangar'));
  while (rest.length) {
    const row = [rest.pop()!]; for (let i = 0; i < row.length; i++) for (let k = rest.length - 1; k >= 0; k--) if (Math.hypot(rest[k].x - row[i].x, rest[k].z - row[i].z) < 68) row.push(...rest.splice(k, 1));
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const s of row) { const r = s.look === 'jet' ? 13 : Math.max(s.nx * s.sx, s.nz * s.sz) / 2 + 9; x0 = Math.min(x0, s.x - r); x1 = Math.max(x1, s.x + r); z0 = Math.min(z0, s.z - r); z1 = Math.max(z1, s.z + r); }
    for (const r of l.roads) if (r.kind === 'runway') { const a = r.line - r.width / 2, b = r.line + r.width / 2; if (r.axis === 0 ? a < z1 && b > z0 && r.lo < x1 && r.hi > x0 : a < x1 && b > x0 && r.lo < z1 && r.hi > z0) { if (r.axis === 0) { if (r.line < (z0 + z1) / 2) z0 = b; else z1 = a; } else if (r.line < (x0 + x1) / 2) x0 = b; else x1 = a; } }
    out.push({ x0, z0, x1, z1, jets: row.filter((s) => s.look === 'jet') });
  }
  parked.set(l, out); return out;
}
/** Within m metres of a runway, or a third of that of parked aircraft? Grass is all that may grow there. */
export const airfield = (l: PlaceLayout, x: number, z: number, m: number): boolean => l.roads.some((r) => { const a = r.axis === 0 ? x : z; return r.kind === 'runway' && Math.abs((r.axis === 0 ? z : x) - r.line) < r.width / 2 + m && a > r.lo - m && a < r.hi + m; }) || aprons(l).some((a) => x > a.x0 - m * 0.3 && x < a.x1 + m * 0.3 && z > a.z0 - m * 0.3 && z < a.z1 + m * 0.3);
const grown = new WeakMap<PlaceLayout, Uint8Array>();
/** The cover of the land as it is drawn. On the open squares inside the plan nobody lives, whatever the map of the land says: gardens without houses give the game away. So there is a meadow, with a wood in it here and there. */
export function coverOf(l: PlaceLayout): Uint8Array {
  let out = grown.get(l); if (out) return out; const f = l.land, g = l.grid, m = (f.n - 1) / 2, GRASS = COVER.indexOf('grass'), TREES = COVER.indexOf('trees'); out = f.cover.slice(); let woods = 0; for (const c of f.cover) if (c === TREES) woods++; const wooded = woods > f.cover.length * 0.02; // in the desert it would be a floor of moss
  const open = (x: number, z: number): boolean => l.def.blocks[Math.floor((z - g.z0) / g.pitch)]?.[Math.floor((x - g.x0) / g.pitch)] === '.', soft = (u: number, v: number): number => { const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; return (hash(i, j + 41) * (1 - a) + hash(i + 1, j + 41) * a) * (1 - b) + (hash(i, j + 42) * (1 - a) + hash(i + 1, j + 42) * a) * b; };
  for (let k = 0; k < out.length; k++) { if (out[k] !== TOWN) continue; const x = ((k % f.n) - m) * f.cell, z = (Math.floor(k / f.n) - m) * f.cell; if (x < g.x0 || z < g.z0 || x > g.x0 + g.cols * g.pitch || z > g.z0 + g.rows * g.pitch) continue; if (open(x, z) || open(x - 25, z) || open(x + 25, z) || open(x, z - 25) || open(x, z + 25)) out[k] = wooded && soft(x / 70, z / 70) > 0.54 && !airfield(l, x, z, 95) ? TREES : GRASS; }
  grown.set(l, out); return out;
}
/** Share of town in the cover around a point, 0..1, without steps. */
function townAt(l: PlaceLayout, x: number, z: number): number {
  const f = l.land, own = coverOf(l), m = f.n - 1, u = Math.min(m - 1e-4, Math.max(0, x / f.cell + m / 2)), v = Math.min(m - 1e-4, Math.max(0, z / f.cell + m / 2)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = i + f.n * j, t = (n: number) => (own[n] === TOWN ? 1 : 0);
  return (t(k) * (1 - a) + t(k + 1) * a) * (1 - b) + (t(k + f.n) * (1 - a) + t(k + f.n + 1) * a) * b;
}
/** Open ground, away from the squares of the town. The last 16 m of natural land slope down into the water (y = -3) and on below it. */
export function wildY(l: PlaceLayout, x: number, z: number): number {
  const s = shoreAt(l.land, x, z), y = heightAt(l.land, x, z); return s >= 16 ? y : y - 3 * (1 - townAt(l, x, z)) * Math.min(1, 1 - s / 16) ** 1.25 - (s < 0 ? Math.min(3, -s * 0.2) : 0);
}

/** Height of the ground as it is drawn at (x, z): 0 on a carriageway, KERB on pavements and plots, hills outside the town, beaches down to the water. */
export function groundY(l: PlaceLayout, x: number, z: number): number {
  const g = l.grid, P = Plots.of(l), u = (x - g.x0) / g.pitch, v = (z - g.z0) / g.pitch, c = Math.floor(u) - P.c0, r = Math.floor(v) - P.r0, y = heightAt(l.land, x, z);
  if (c >= 0 && r >= 0 && c < P.nc && r < P.nr) {
    const k = P.kind[c + P.nc * r], s = P.sides[c + P.nc * r];
    if (k >= 0) {
      if (k === 9) return wildY(l, x, z); const bx = (u - Math.floor(u) - 0.5) * g.pitch, bz = (v - Math.floor(v) - 0.5) * g.pitch, ex = s & (bx < 0 ? 1 : 2) ? 48 - HALF : 60, ez = s & (bz < 0 ? 4 : 8) ? 48 - HALF : 60, R = ex < 50 && ez < 50 ? CORNER : 0;
      const qx = Math.abs(bx) - ex + R, qz = Math.abs(bz) - ez + R; return y + (Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - R < 0 ? KERB : 0);
    }
  }
  return wildY(l, x, z);
}
/** Random number of a square, counted from the first one of the block map: the look of its ground. */
export const diceOf = (l: PlaceLayout, c: number, r: number): number => hash(c * 13 + l.def.n, r * 7 + l.seed);
/** The town does not end on a ruler: towards the rim of the land fewer and fewer plots are taken. h = a random number 0..1 of the plot; false = leave it empty. For houses, trees and cars outside the block map. */
export const settled = (x: number, z: number, h: number): boolean => Math.max(Math.abs(x), Math.abs(z)) + 130 * Math.sin(x * 0.0063 + 1.7) * Math.sin(z * 0.0071 + 0.4) + 70 * Math.sin((x + z) * 0.0117 + 2.2) < 1150 + 330 * h;
/** The squares outside the block map that streets lead around, as far as somebody has built there: middle, what the plot is, and whether the rows of parcels painted there run along z instead of x. */
export function outerBlocks(l: PlaceLayout): { x: number; z: number; kind: BlockKind; turn: boolean }[] {
  const P = Plots.of(l), g = l.grid, out: { x: number; z: number; kind: BlockKind; turn: boolean }[] = [];
  for (let r = 0; r < P.nr; r++) for (let c = 0; c < P.nc; c++) { const k = P.kind[c + P.nc * r], C = c + P.c0, R = r + P.r0; if (k >= 0 && k < 9 && (C < 0 || R < 0 || C >= g.cols || R >= g.rows) && settled(g.x0 + (C + 0.5) * g.pitch, g.z0 + (R + 0.5) * g.pitch, hash(C * 5 + 3, R * 11 + l.seed))) out.push({ x: g.x0 + (C + 0.5) * g.pitch, z: g.z0 + (R + 0.5) * g.pitch, kind: KINDS[k] as BlockKind, turn: diceOf(l, C, R) <= 0.5 }); }
  return out;
}
