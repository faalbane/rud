/** Who stands where: the props of the simulation, everything nobody pays for along the streets, gardens and woods, what the evacuation left behind, the base. Drawn only; the same city every time, because every choice is a hash of the place. */
import { streetsOf } from '../../sim/places/index.ts';
import { coverAt, heightAt, landHalf, shoreAt } from '../../sim/places/land.ts';
import { COVER, type PlaceId, type PlaceLayout, type PropDef, type StructureDef } from '../../types.ts';
import { airfield, coverOf, groundY, outerBlocks, settled } from '../land/height.ts';
import type { Shape, Store } from './data.ts';
import { DYN } from './shader.ts';

const P = 96, PI = Math.PI;
export const rnd = (a: number, b: number): number => { let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
/** A stream of numbers that depends on where you are. */
class Dice { private k = 0; private a: number; private b: number; constructor(x: number, z: number, salt = 0) { this.a = Math.round(x * 7) + salt * 7919; this.b = Math.round(z * 7); } next(): number { return rnd(this.a + this.k++ * 131, this.b); } in(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); } hit(p: number): boolean { return this.next() < p; } }

export const MAX = 40960, ROWS = MAX / 256; // four texels per object, 1024 wide
if (MAX > DYN) throw new Error('street: too many objects for 16 bits');
/** Every object that does not move by itself: 16 floats each, straight into a texture. */
export class Field {
  readonly data = new Float32Array(ROWS * 1024 * 4); readonly shape: (readonly Shape[])[] = []; readonly radius = new Float32Array(MAX); readonly mid = new Float32Array(MAX);
  /** Bit 0: a tree with a picture for the distance. Bit 1: gone (knocked over). Bit 2: leaves only up close. */ readonly flag = new Uint8Array(MAX);
  /** Farthest distance it is drawn from, metres. */ readonly far = new Float32Array(MAX); /** How thick it is where it is thinnest: posts and signs are nothing in a shadow map with half a metre to a texel. 0 = it lies flat on the ground and throws no shadow at all. */ readonly thick = new Float32Array(MAX); n = 0;
  constructor(private store: Store) {}
  add(name: string, x: number, y: number, z: number, yaw: number, scale = 1, o: { tint?: readonly number[]; on?: number; ground?: number; far?: number } = {}): number {
    const s = this.store.shapes.get(name); if (!s || this.n >= MAX) return -1; const i = this.n++, k = i * 16, d = this.data, b = s[0].box, t = o.tint ?? WHITE; d[k] = x; d[k + 1] = y; d[k + 2] = z; d[k + 3] = scale; d[k + 4] = 0; d[k + 5] = Math.sin(yaw / 2); d[k + 6] = 0; d[k + 7] = Math.cos(yaw / 2); d[k + 8] = t[0]; d[k + 9] = t[1]; d[k + 10] = t[2]; d[k + 11] = rnd(Math.round(x * 10), Math.round(z * 10) + 5); d[k + 12] = 0; d[k + 13] = 0; d[k + 14] = o.on ?? 1; d[k + 15] = o.ground ?? y;
    const w = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) * scale; this.shape[i] = s; this.mid[i] = ((b[1] + b[4]) / 2) * scale; this.radius[i] = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) * 0.5 * scale + Math.hypot((b[0] + b[3]) / 2, (b[2] + b[5]) / 2) * scale; this.flag[i] = 0; this.thick[i] = b[4] - b[1] < 0.09 ? 0 : Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]) * scale; this.far[i] = o.far ?? Math.min(900, 60 + w * 130); return i;
  }
  /** Metres to the nearest wall; the plan knows. */ wall: ((x: number, z: number) => number) | null = null;
  /** -1 = no room: nothing grows out of a wall, and what stands close to one has been cut back. */
  tree(name: string, x: number, y: number, z: number, yaw: number, scale: number): number { const sp = SPECIES.indexOf(name.replace(/\d$/, '')), room = this.wall ? this.wall(x, z) : 99, want = (CROWN[sp] ?? 0) * scale * 0.62; if (room < 0.7) return -1; if (room < want) scale *= Math.max(0.5, room / want); const h = rnd(Math.round(x * 9), Math.round(z * 9)), g = 0.86 + 0.28 * h, i = this.add(name, x, y, z, yaw, scale, { tint: [g * (0.94 + 0.16 * rnd(Math.round(z * 5), 3)), g, g * 0.95], on: sp }); if (i >= 0 && sp >= 0) this.flag[i] = 1; return i; }
}
const WHITE = [1, 1, 1] as const, SPECIES = ['plane', 'maple', 'lime', 'young', 'conifer', 'fanpalm', 'datepalm', 'cherry'], /** How far a crown reaches, metres. */ CROWN = [3.6, 3.1, 2.8, 1.2, 2.3, 1.9, 3.1, 3.4];
const CASES = [[0.03, 0.03, 0.035], [0.25, 0.03, 0.03], [0.04, 0.10, 0.16], [0.42, 0.40, 0.36], [0.30, 0.22, 0.06], [0.06, 0.16, 0.12]], PAINT = [[0.62, 0.60, 0.56], [0.05, 0.05, 0.06], [0.32, 0.05, 0.04], [0.05, 0.14, 0.28], [0.30, 0.42, 0.40], [0.50, 0.30, 0.05]];

/** What grows here. Shares add up to 1. */
type Mix = readonly (readonly [name: string, share: number, lo: number, hi: number])[];
const pick = (m: Mix, h: number): Mix[number] => { let s = 0; for (const e of m) { s += e[1]; if (h < s) return e; } return m[m.length - 1]; };
const STREET: Record<PlaceId, Mix> = (() => {
  const la: Mix = [['plane0', 0.26, 0.85, 1.08], ['plane1', 0.24, 0.85, 1.08], ['maple1', 0.14, 0.85, 1.05], ['lime0', 0.10, 0.8, 1.0], ['young0', 0.26, 0.95, 1.25]], ny: Mix = [['plane0', 0.24, 0.9, 1.15], ['plane1', 0.22, 0.9, 1.15], ['lime0', 0.26, 0.85, 1.1], ['maple0', 0.10, 0.9, 1.1], ['young0', 0.18, 1, 1.25]], north: Mix = [['lime0', 0.34, 0.9, 1.1], ['maple0', 0.22, 0.9, 1.1], ['maple1', 0.18, 0.9, 1.1], ['conifer1', 0.12, 0.8, 1.05], ['young0', 0.14, 1, 1.2]], paris: Mix = [['plane0', 0.32, 0.95, 1.15], ['plane1', 0.30, 0.95, 1.15], ['lime0', 0.30, 0.9, 1.05], ['young0', 0.08, 1, 1.2]], tokyo: Mix = [['cherry0', 0.55, 0.9, 1.15], ['maple1', 0.20, 0.7, 0.95], ['lime0', 0.12, 0.7, 0.9], ['young0', 0.13, 1, 1.2]], dry: Mix = [['datepalm0', 0.8, 0.7, 0.95], ['young0', 0.2, 0.8, 1.1]];
  return { losangeles: la, newyork: ny, sandiego: la, nevada: dry, cern: north, paris, tokyo, sea: la, plain: north, desert: dry, ice: north };
})();
const PALMS: Mix = [['fanpalm0', 0.72, 0.82, 1.18], ['datepalm0', 0.28, 0.85, 1.1]];
/** Share of the streets that are lined with palms, and how close the trees of a street stand (share of the 12 m places). */
const LINED: Record<PlaceId, readonly [palms: number, close: number]> = { losangeles: [0.42, 0.74], newyork: [0, 0.76], sandiego: [0.6, 0.74], nevada: [0.4, 0.14], cern: [0, 0.6], paris: [0, 0.92], tokyo: [0, 0.74], sea: [0.5, 0.5], plain: [0, 0.4], desert: [0.5, 0.2], ice: [0, 0.3] };
/** One street, one kind of tree, as gardeners do it; a few have died and been replaced. */
const lined = (place: PlaceId, axis: number, i: number, h: number, palm?: boolean): Mix[number] => { const k = rnd(i * 13 + axis * 5 + 3, 77), p = palm ?? rnd(i * 7 + axis, 31) < LINED[place][0], m = p ? PALMS : STREET[place], e = pick(m, p ? (k < 0.7 ? 0 : 0.9) : k * (1 - m[m.length - 1][1])); return h > 0.86 && !p ? m[m.length - 1] : e; };
/** Beyond the blocks: a wood, and what stands alone between houses and in fields. */
const WOOD: Record<PlaceId, Mix> = (() => { const pine: Mix = [['conifer0', 0.40, 0.8, 1.3], ['conifer1', 0.24, 0.8, 1.3], ['maple0', 0.16, 0.9, 1.35], ['lime0', 0.20, 0.8, 1.15]], leaf: Mix = [['maple0', 0.30, 0.9, 1.4], ['lime0', 0.30, 0.9, 1.3], ['plane0', 0.24, 0.9, 1.25], ['conifer0', 0.16, 0.8, 1.2]], oak: Mix = [['maple0', 0.38, 0.7, 1.1], ['conifer1', 0.26, 0.7, 1.15], ['lime0', 0.22, 0.6, 0.95], ['conifer0', 0.14, 0.7, 1.1]], dry: Mix = [['conifer1', 0.7, 0.32, 0.55], ['conifer0', 0.3, 0.28, 0.5]]; return { losangeles: oak, newyork: leaf, sandiego: oak, nevada: dry, cern: pine, paris: leaf, tokyo: pine, sea: leaf, plain: leaf, desert: dry, ice: pine }; })();
const GARDEN: Record<PlaceId, Mix> = (() => { const cal: Mix = [['fanpalm0', 0.34, 0.7, 1.15], ['datepalm0', 0.12, 0.7, 1.0], ['maple0', 0.20, 0.6, 0.95], ['plane0', 0.18, 0.6, 0.95], ['conifer1', 0.16, 0.6, 1.0]], eu: Mix = [['maple0', 0.28, 0.6, 1.0], ['lime0', 0.30, 0.6, 1.0], ['plane0', 0.22, 0.7, 1.0], ['conifer1', 0.20, 0.6, 1.0]], jp: Mix = [['cherry0', 0.22, 0.7, 1.0], ['maple0', 0.30, 0.5, 0.8], ['conifer0', 0.28, 0.5, 0.9], ['lime0', 0.20, 0.5, 0.8]], dry: Mix = [['conifer1', 0.8, 0.3, 0.5], ['datepalm0', 0.2, 0.6, 0.9]]; return { losangeles: cal, newyork: eu, sandiego: cal, nevada: dry, cern: eu, paris: eu, tokyo: jp, sea: cal, plain: eu, desert: dry, ice: eu }; })();
const LAMP: Partial<Record<PlaceId, string>> = { newyork: 'lampB', paris: 'lampB', cern: 'lampC', tokyo: 'lampC' };

export interface Plan { field: Field; /** Object of every prop, -1 = none; and the object that goes with it (grille). */ props: Int32Array; /** Objects of the extras that something can run over. */ loose: Int32Array; wires: Int32Array }

export function* plan(l: PlaceLayout, store: Store): Generator<void, Plan, void> {
  const f = new Field(store), place = l.def.id, arid = place === 'nevada' || place === 'desert', props = new Int32Array(l.props.length).fill(-1), loose: number[] = [], wires: number[] = [], g = l.grid, gy = (x: number, z: number) => groundY(l, x, z);
  const kindAt = (x: number, z: number): string => { const c = Math.floor((x - g.x0) / P), r = Math.floor((z - g.z0) / P); return c < 0 || r < 0 || c >= g.cols || r >= g.rows ? 'out' : l.blocks[c + g.cols * r]; };
  // ── who is standing there already: 4 m squares
  const busy = new Map<number, number[]>(), key = (x: number, z: number) => Math.round(x / 4) * 4096 + Math.round(z / 4), taken: number[] = [], claim = (x: number, z: number, r: number): void => { const k = key(x, z), i = taken.length / 3, b = busy.get(k); taken.push(x, z, r); if (b) b.push(i); else busy.set(k, [i]); };
  const free = (x: number, z: number, r: number): boolean => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of busy.get(key(x + a * 4, z + b * 4)) ?? []) if (Math.hypot(taken[i * 3] - x, taken[i * 3 + 1] - z) < taken[i * 3 + 2] + r) return false; return true; };
  // ── and the buildings: 4 m squares as well
  const S4 = Math.ceil((Math.max(g.cols, g.rows) * P) / 4) + 8, built = new Uint8Array(S4 * S4), sq = (x: number, z: number): number => { const i = Math.floor((x - g.x0) / 4) + 4, j = Math.floor((z - g.z0) / 4) + 4; return i < 0 || j < 0 || i >= S4 || j >= S4 ? -1 : i + S4 * j; }; let work = 0;
  for (const s of l.structures) { if (s.y > 6) continue; const w = (s.nx * s.sx) / 2 + 1, d = (s.nz * s.sz) / 2 + 1, c = Math.cos(s.yaw), k = Math.sin(s.yaw); for (let a = -w; a <= w + 1.9; a += 2) for (let b = -d; b <= d + 1.9; b += 2) { const u = Math.min(a, w), v = Math.min(b, d), i = sq(s.x + u * c + v * k, s.z - u * k + v * c); if (i >= 0) built[i] = 1; } if (++work % 40 === 0) yield; }
  const open = (x: number, z: number, r: number): boolean => { for (let a = -r; a <= r; a += r) for (let b = -r; b <= r; b += r) if (built[sq(x + a, z + b)] === 1) return false; return true; };
  const walls = new Map<number, StructureDef[]>(), wk = (x: number, z: number): number => Math.floor(x / 40) * 512 + Math.floor(z / 40); // what stands on the ground, by squares of 40 m
  for (const s of l.structures) { if (s.y > 3 || s.style === 'deck' || s.nx * s.sx < 3) continue; const r = Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + 4; for (let a = Math.floor((s.x - r) / 40); a <= Math.floor((s.x + r) / 40); a++) for (let b = Math.floor((s.z - r) / 40); b <= Math.floor((s.z + r) / 40); b++) { const k = a * 512 + b, w = walls.get(k); if (w) w.push(s); else walls.set(k, [s]); } } yield;
  f.wall = (x, z) => { let d = 99; for (const s of walls.get(wk(x, z)) ?? []) { const c = Math.cos(s.yaw), k = Math.sin(s.yaw), dx = x - s.x, dz = z - s.z, u = dx * c - dz * k + (s.nx * s.sx) / 2, v = dx * k + dz * c + (s.nz * s.sz) / 2, far = (a: number, n: number, w: number): number => Math.max(-a, a - n * w), out = (a: number, b: number): number => (a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b));
    if (!s.mask) d = Math.min(d, out(far(u, s.nx, s.sx), far(v, s.nz, s.sz))); else for (let j = Math.floor(v / s.sz) - 1, J = j + 3; j < J; j++) for (let i = Math.floor(u / s.sx) - 1, I = i + 3; i < I; i++) if (i >= 0 && j >= 0 && i < s.nx && j < s.nz && s.mask[i + s.nx * j]) d = Math.min(d, out(far(u - i * s.sx, 1, s.sx), far(v - j * s.sz, 1, s.sz))); } return d; }; // courtyards, arches and legs: cell by cell
  // ── the props of the simulation
  const NAME: Partial<Record<PropDef['type'], string>> = { signal: 'signal', hydrant: 'hydrant', hotdog: 'hotdog', mailbox: 'mailbox', bench: 'bench', meter: 'meter', trash: 'trash', tubeman: 'tubeman', umbrella: 'umbrella', portapotty: 'portapotty', billboardpost: 'billboardpost', planter: 'planter', scooter: 'scooter' }, WIDE: Partial<Record<PropDef['type'], number>> = { tree: 0.9, palm: 0.7, hotdog: 1.3, bench: 1.2, umbrella: 1.5, planter: 1, billboardpost: 1, tubeman: 0.8, portapotty: 0.9 };
  const pitch = (x: number, z: number): boolean => kindAt(x - 14, z - 14) === 'stadium' && kindAt(x + 14, z - 14) === 'stadium' && kindAt(x - 14, z + 14) === 'stadium' && kindAt(x + 14, z + 14) === 'stadium'; // the layout puts traffic lights on crossings that have become a football pitch
  const masts = l.structures.filter((q) => /pole/i.test(q.name)), mast = (x: number, z: number): boolean => masts.some((q) => Math.abs(q.x - x) < 3.2 && Math.abs(q.z - z) < 3.2); for (const q of masts) claim(q.x, q.z, 2);
  work = 0; for (const p of l.props) { if (pitch(p.x, p.z) || (p.type === 'tree' && mast(p.x, p.z))) continue; // no tree grows round a pole
    const D = new Dice(p.x, p.z), y = p.y > 1 ? p.y : gy(p.x, p.z), k = kindAt(p.x, p.z), u = (p.x - g.x0) / P, v = (p.z - g.z0) / P, i = Math.round(u), j = Math.round(v), along2 = Math.abs(u - i) < Math.abs(v - j), kerb = Math.min(Math.abs(u - i), Math.abs(v - j)) * P < 14; claim(p.x, p.z, WIDE[p.type] ?? 0.5);
    if (p.type === 'tree' || p.type === 'palm') { const h = D.next(), m = kerb ? lined(place, along2 ? 2 : 0, along2 ? i : j, h, p.type === 'palm') : pick(p.type === 'palm' ? PALMS : STREET[place], h); props[p.id] = f.tree(m[0], p.x, y, p.z, p.yaw + D.next() * 6, p.scale ** 0.5 * D.in(m[2], m[3]) * (kerb || m[0] === 'young0' ? 1 : 1.12)); if (kerb && k !== 'park' && y > 0.05) f.add(p.type === 'tree' && (k === 'city' || k === 'plaza') ? 'grate' : 'pit', p.x, y, p.z, 0, m[0] === 'young0' ? 0.8 : 1); }
    else props[p.id] = f.add(p.type === 'lamp' ? LAMP[place] ?? 'lampA' : NAME[p.type]!, p.x, y, p.z, p.yaw, p.scale, p.type === 'scooter' ? {} : undefined);
    if (++work % 160 === 0) yield;
  }
  yield;
  // ── along the streets
  const left = l.def.traffic.left ? -1 : 1, wired = place === 'tokyo' ? 1 : place === 'losangeles' || place === 'sandiego' || place === 'nevada' ? 0.5 : 0, put = (name: string, x: number, z: number, yaw: number, r: number, o?: Parameters<Field['add']>[6], s = 1): number => { if (!free(x, z, r)) return -1; claim(x, z, r); const i = f.add(name, x, gy(x, z), z, yaw, s, o); if (i >= 0) loose.push(i); return i; };
  for (const s of streetsOf(l)) for (let a0 = s.lo; a0 < s.hi - 1; a0 += P) for (const side of [-1, 1]) {
    const at = (a: number, off: number): [number, number] => (s.axis === 0 ? [a, s.line + side * off] : [s.line + side * off, a]), [mx, mz] = at(a0 + 48, 16), kind = kindAt(mx, mz), D = new Dice(a0 + s.axis * 31, s.line, side + 3); if (shoreAt(l.land, mx, mz) < 4 || l.tunnels.some((t) => t.axis === s.axis && Math.abs(t.line - s.line) < 2 && a0 + 60 > t.lo && a0 + 36 < t.hi)) continue;
    // signs look at the traffic that comes along this side; furniture looks at the street
    const go = (s.axis === 0 ? side : -side) * left, sign = s.axis === 0 ? (go > 0 ? PI / 2 : -PI / 2) : go > 0 ? PI : 0, face = s.axis === 0 ? (side > 0 ? 0 : PI) : side > 0 ? PI / 2 : -PI / 2, near = go > 0 ? a0 + 19 : a0 + 77, add = (name: string, a: number, off: number, yaw: number, r: number, o?: Parameters<Field['add']>[6], sc = 1): number => { const [x, z] = at(a, off); return put(name, x, z, yaw, r, o, sc); }, lively = kind === 'city' || kind === 'plaza';
    if (D.hit(0.55)) add(['sign_speed', 'sign_oneway', 'sign_evac', 'sign_evac', 'sign_detour'][Math.floor(D.next() * 5)], near + go * D.in(0, 3), 10.7, sign, 0.4);
    if (D.hit(0.34)) { const [x, z] = at(go > 0 ? a0 + 12.2 : a0 + 83.8, 10.9); put('sign_street', x, z, 0, 0.4); }
    if (lively && D.hit(0.16)) { const a = a0 + D.in(36, 58), [x, z] = at(a, 12.4); if (free(x, z, 2.6)) { put('shelter', x, z, face + PI, 2.4); add('sign_bus', a + go * 3.0, 10.7, sign, 0.4); } }
    if (lively && D.hit(0.30)) add('newsrow', a0 + (D.hit(0.5) ? 16.5 : 78), 11.0, face, 0.95);
    if (D.hit(0.40)) add('cabinet', a0 + (D.hit(0.5) ? 14.6 : 81.4), 12.6, face + PI, 0.7);
    if (lively && D.hit(0.22)) { const a = a0 + D.in(24, 64); for (let i = 0; i < 4; i++) { const q = add('rack', a + i * 0.95, 11.5, face + PI / 2, 0.42); if (q >= 0 && D.hit(0.6)) { const [x, z] = at(a + i * 0.95 + 0.17, 11.5); f.add('bike', x, gy(x, z), z, face + (D.hit(0.5) ? PI : 0) + D.in(-0.06, 0.06), 1, { tint: PAINT[Math.floor(D.next() * 6)] }); loose.push(f.n - 1); } } }
    if ((kind === 'plaza' || kind === 'stadium') || (lively && D.hit(0.12))) for (let i = 0; i < 9; i++) add('bollard', a0 + 32 + i * 3.6, 10.5, 0, 0.3);
    if (place === 'paris' && lively && D.hit(0.16)) add('column', a0 + D.in(20, 76), 12.2, D.next() * 6, 1.2); if (place === 'tokyo' && lively) for (let i = 0; i < 3; i++) if (D.hit(0.4)) add('vending', a0 + D.in(18, 78), 13.7, face, 0.7, { tint: [[0.62, 0.62, 0.60], [0.45, 0.05, 0.04], [0.05, 0.12, 0.35]][Math.floor(D.next() * 3)] });
    for (let a = 21 + D.next() * 4; a < 80; a += D.in(3.2, 6.4)) { // small things: no parking, bags, and what people put down when they stopped running
      const h = D.next(), t = a0 + a; if (h < 0.10) add('sign_nopark', t, 10.7, sign, 0.35); else if (h < 0.135 && lively) add('bags', t, D.hit(0.5) ? 11.0 : 13.6, D.next() * 6, 0.7); else if (h < 0.150) add('parcel', t, 13.4, face + D.in(-0.4, 0.4), 0.7); else if (h < 0.170) { const i = add('suitcase', t, D.in(11.2, 13.2), D.next() * 6, 0.5, { tint: CASES[Math.floor(D.next() * 6)] }); if (i >= 0 && D.hit(0.4)) lay(f, i, D.next() * 6); } else if (h < 0.195) { const [x, z] = at(t, D.in(4, 13)); f.add('papers', x, 0, z, 0, 1, { ground: gy(x, z), on: 3, far: 70 }); f.data[(f.n - 1) * 16 + 13] = D.in(3, 7); f.data[(f.n - 1) * 16 + 7] = 0.16 + D.next() * 0.3; }
    }
    if (kind === 'lot' && D.hit(0.3)) add('dumpster', a0 + D.in(24, 70), 14.6, face, 1.2);
    if (!arid && (kind === 'suburb' || (kind === 'park' && D.hit(0.7)))) { const q0 = a0 + D.in(18, 26), q1 = a0 + D.in(66, 78); if (D.hit(kind === 'park' ? 1 : 0.6)) for (let a = q0; a < q1; a += 1.92) add('hedge0', a, kind === 'park' ? 15.6 : 15.0, s.axis === 0 ? 0 : PI / 2, 0.5, { far: 220 }); }
    // the wires: along one side only
    if (wired && side > 0 && (kind === 'suburb' || kind === 'lot' || kind === 'refinery' || kind === 'port' || kind === 'out' || rnd(s.i * 7 + s.axis, 91) < wired * 0.4)) for (let i = 0; i < 3; i++) { const a = a0 + 16 + i * 32, [x, z] = at(a, 10.95); if (!free(x, z, 1.9)) continue; claim(x, z, 1.6); const o = f.add('pole', x, gy(x, z), z, s.axis === 0 ? 0 : PI / 2, 0.94); if (o >= 0) { loose.push(o); wires.push(o, s.axis, s.i); } } // not in the crown of a tree
    // the trees nobody has insured
    { const close = LINED[place][1] * (lively || kind === 'park' ? 1 : kind === 'suburb' ? 0.85 : kind === 'out' ? 0.6 : 0.5), off = 11.7; for (let q = 0; q < 6; q++) { const a = a0 + 19.5 + q * 11.4 + D.in(-0.4, 0.4), h = D.next(), r = D.next(), [x, z] = at(a, off); if (h > close || !free(x, z, 1.5)) continue; claim(x, z, 0.9); const m = lined(place, s.axis, s.i, r), y = gy(x, z), i = f.tree(m[0], x, y, z, D.next() * 6, D.in(m[2], m[3]) * 0.96); if (i < 0) break; loose.push(i); if (y > 0.05) f.add(lively ? 'grate' : 'pit', x, y, z, 0, m[0] === 'young0' ? 0.8 : 1); } }
    // a street somebody closed, and some cones that were on their way there
    if (D.hit(0.07) && !(kind === 'out')) { const b = go > 0 ? a0 + 22 : a0 + 74; add('closed', b, 11.6, sign, 1.3); add('barrier', b + go * 3.2, 11.8, sign + 0.15, 1); for (let i = 0; i < 5; i++) add('cone', b - go * (1.2 + i * 1.7), 10.5 + D.in(0, 0.5), D.next() * 6, 0.25); } else if (D.hit(0.08)) { const b = a0 + D.in(20, 74); add('barrier', b, 11.3, sign + D.in(-0.4, 0.4), 1); for (let i = 0; i < 3; i++) add('cone', b + 1.8 + i * D.in(0.9, 1.6), D.in(10.6, 12), D.next() * 6, 0.25); }
    if (++work % 24 === 0) yield;
  }
  for (let i = 0; i + 3 < wires.length; i += 3) for (let j = i + 3; j < Math.min(wires.length, i + 12); j += 3) { if (wires[i + 1] !== wires[j + 1] || wires[i + 2] !== wires[j + 2]) continue; const a = wires[i] * 16, b = wires[j] * 16, d = f.data, dx = d[b] - d[a], dz = d[b + 2] - d[a + 2], len = Math.hypot(dx, dz); if (len < 2 || len > 70) continue; const w = f.add('wires', d[a], d[a + 1] + 10.43 * 0.94, d[a + 2], 0, 1, { far: 420 }); if (w < 0) break; const k = w * 16; d[k + 4] = dx; d[k + 5] = d[b + 1] - d[a + 1]; d[k + 6] = dz; d[k + 7] = 0.30 + len * 0.014; f.radius[w] = len / 2 + 2; f.mid[w] = 0; d[k + 8] = wires[i]; d[k + 9] = wires[j]; break; }
  yield;
  // ── squares and yards: a floor of paving or asphalt with nothing on it is what gives a town away
  const inside = (x: number, z: number): number => { const u = (x - g.x0) / P, v = (z - g.z0) / P; return Math.min(Math.abs(u - Math.round(u)), Math.abs(v - Math.round(v))) * P; };
  for (const v of l.vehicles) if (v.mode === 0 && !v.onDeck && inside(v.x, v.z) > 13) for (const q of /bus|semi|truck|tanker|mixer|garbage|rv/.test(v.type) ? [-3.6, 0, 3.6] : [0]) claim(v.x + Math.sin(v.yaw) * q, v.z + Math.cos(v.yaw) * q, 2.2);
  /** On the grass inside a stadium? Four blocks belong to one. */
  const bowl = (x: number, z: number): boolean => { if (kindAt(x, z) !== 'stadium') return false; const mid = (v: number, v0: number, on: boolean): number => v0 + (Math.floor((v - v0) / P) + +on) * P; return Math.hypot((x - mid(x, g.x0, kindAt(x + P, z) === 'stadium')) / 88, (z - mid(z, g.z0, kindAt(x, z + P) === 'stadium')) / 77) < 1; };
  const roomy = (x: number, z: number, R: number): boolean => { if (inside(x, z) < 12 + R || shoreAt(l.land, x, z) < 5 + R) return false; const d = R / Math.ceil(R / 2.4); for (let a = -R; a <= R + 0.1; a += d) for (let b = -R; b <= R + 0.1; b += d) if (!free(x + a, z + b, 1.1) || !open(x + a, z + b, 1)) return false; return true; };
  const stand = (name: string, x: number, z: number, yaw: number, R: number): void => { for (let a = -R + 1.4; a <= R; a += 2.8) for (let b = -R + 1.4; b <= R; b += 2.8) claim(x + a, z + b, 1.5); const o = f.add(name, x, gy(x, z), z, yaw, 1); if (o >= 0) loose.push(o); };
  /** Up to n of these on this block, each where it has R metres to every side: names, or 'cafe' = four tables under parasols, 'seats' = benches that face each other. */
  const furnish = (D: Dice, X: number, Z: number, names: readonly string[], R: number, n: number): void => {
    for (let t = 0; t < 26 && n > 0 && names.length; t++) {
      const k = t < 6 ? 14 : 31, x = X + D.in(-k, k), z = Z + D.in(-k, k), quarter = (Math.floor(D.next() * 4) * PI) / 2, name = names[Math.floor(D.next() * names.length)]; if (bowl(x, z) || !roomy(x, z, R)) continue; n--; if (/^(kiosk|fountain|art|play)/.test(name)) names = names.filter((q) => q !== name);
      if (name === 'cafe') for (const [a, b] of [[-1.55, -1.5], [1.5, -1.6], [-1.45, 1.55], [1.6, 1.5]]) stand('umbrella', x + a + D.in(-0.2, 0.2), z + b + D.in(-0.2, 0.2), D.next() * 6, 1.4);
      else if (name === 'seats') { for (const q of [-1, 1]) stand('bench', x + Math.sin(quarter) * q * 1.7, z + Math.cos(quarter) * q * 1.7, quarter + (q > 0 ? 0 : PI), 1.2); f.add('trash', x + Math.cos(quarter) * 1.9, gy(x, z), z - Math.sin(quarter) * 1.9, 0, 1); }
      else stand(name, x, z, quarter + (/bed|carts/.test(name) ? 0 : D.in(-0.25, 0.25)), R);
    }
  };
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
    const kind = kindAt(g.x0 + (c + 0.5) * P, g.z0 + (r + 0.5) * P), X = g.x0 + (c + 0.5) * P, Z = g.z0 + (r + 0.5) * P, D = new Dice(X, Z, 9); let near = 0; for (const [a, b] of [[-P, 0], [P, 0], [0, -P], [0, P]]) if (/city|plaza|suburb/.test(kindAt(X + a, Z + b))) near++;
    if (kind === 'city' || kind === 'plaza') { if (D.hit(0.8)) furnish(D, X, Z, arid ? ['art0', 'art1'] : ['fountain', 'fountain', 'art0', 'art1', 'playground'], 5.4, 1); furnish(D, X, Z, place === 'paris' ? ['cafe', 'cafe', 'kiosk', 'seats'] : ['cafe', 'kiosk', 'seats', 'art1'], 3.2, 3); furnish(D, X, Z, ['bed'], 2.9, D.hit(0.5) ? 5 : 2); }
    else if (kind === 'park' && !arid && near >= 1) { if (D.hit(0.7)) furnish(D, X, Z, ['fountain', 'playground', 'playground', 'art1', 'art0'], 5.6, 1); furnish(D, X, Z, ['seats', 'seats', 'kiosk'], 3, 3); }
    else if (kind === 'suburb' && !arid) furnish(D, X, Z, ['playground'], 5.8, D.hit(0.3) ? 1 : 0);
    else if (kind === 'stadium') { furnish(D, X, Z, ['cafe', 'kiosk'], 3.2, 2); furnish(D, X, Z, ['bed', 'seats'], 2.9, 5); }
    else if (kind === 'lot') { furnish(D, X, Z, ['carts', 'carts', 'pallets', 'dumpster'], 2.4, 3); furnish(D, X, Z, [LAMP[place] ?? 'lampA'], 1.6, 4); }
    else if (kind === 'port' || kind === 'refinery' || kind === 'substation') { furnish(D, X, Z, ['pipes', 'spool', 'pallets', 'drums'], 2.8, 5); furnish(D, X, Z, ['drums', 'pallets', 'spool', 'cabinet', 'barrier'], 2.1, 4); }
    if (++work % 12 === 0) yield;
  }
  yield;
  // ── parks: shrubs under and between the trees; courtyards and squares: trees in rows, somewhere to sit
  const parks = l.blocks.reduce((a, k) => a + +(k === 'park'), 0), groups = Math.min(46, Math.ceil(700 / Math.max(1, parks)));
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
    const kind = l.blocks[c + g.cols * r], X = g.x0 + (c + 0.5) * P, Z = g.z0 + (r + 0.5) * P, D = new Dice(X, Z, 5); if (kind === 'park' && !arid) for (let i = 0; i < groups; i++) { const x = X + D.in(-30, 30), z = Z + D.in(-30, 30); if (Math.hypot(x - X, z - Z) < 13 || shoreAt(l.land, x, z) < 4 || !free(x, z, 1.1) || !open(x, z, 2)) continue; for (let q = 0; q < 3; q++) { const u = x + D.in(-1, 1), v = z + D.in(-1, 1); f.add(D.hit(0.5) ? 'shrub0' : 'shrub1', u, gy(u, v) - 0.04, v, D.next() * 6, D.in(0.7, 1.35), { tint: [0.9, 0.9 + D.next() * 0.2, 0.85], far: 190 }); } }
    if (kind === 'city' || kind === 'plaza' || kind === 'stadium') { const many = D.hit(kind === 'city' ? 0.62 : 1), m = lined(place, 5, c + r * 31, 0.3, false), close = many ? D.in(0.45, 0.95) : arid ? 0 : D.in(0.16, 0.34), off = D.in(-3, 3); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const x = X + off + i * 9.2, z = Z + off + j * 9.2; if (D.next() > close || !open(x, z, 4) || !free(x, z, 2.4) || bowl(x, z)) continue; claim(x, z, 1.6); const y = gy(x, z), h = D.next(); if (h < 0.80) { const o = f.tree(m[0], x, y, z, D.next() * 6, D.in(m[2], m[3]) * 0.86); if (o >= 0) loose.push(o); f.add('grate', x, y, z, 0, 1); } else { const o = f.add(h < 0.9 ? 'planter' : 'bench', x, y, z, (Math.floor(D.next() * 4) * PI) / 2, 1); if (o >= 0) loose.push(o); } } }
    if ((c & 3) === 3) yield;
  }
  if (arid) yield* desert(l, f, kindAt, gy, free, open);
  else for (const r of l.roads) if (r.kind === 'runway') for (let a = r.lo; a <= r.hi; a += 30) for (const e of [-1, 1]) { const o = r.line + e * (r.width / 2 + 2.2), x = r.axis === 0 ? a : o, z = r.axis === 0 ? o : a; f.add('runlight', x, gy(x, z), z, 0, 1, { far: 620 }); } // lamps along the edges of the runway
  if (l.base && l.base.r > 0) yield* base(l, f, gy); if (l.biped && l.biped.r > 0) { const b = l.biped, fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), x = b.x + fx * 24, z = b.z + fz * 24; f.add('camera', x, gy(x, z), z, b.yaw + PI, 1); }
  if (l.donut && l.donut.R > 2) f.add('cradle', l.donut.x, l.donut.y - l.donut.R - l.donut.r, l.donut.z, l.donut.yaw, 1);
  yield; yield* woods(l, f, place, kindAt, gy);
  return { field: f, props, loose: Int32Array.from(loose), wires: Int32Array.from(wires) };
}
/** Tips an object over: on its side, resting on the ground. */
function lay(f: Field, i: number, yaw: number): void { const k = i * 16, d = f.data, b = f.shape[i][0].box, c = Math.cos(yaw / 2), s = Math.sin(yaw / 2), h = Math.SQRT1_2; d[k + 1] += (b[5] - b[2]) / 2; d[k + 4] = c * h; d[k + 5] = s * h; d[k + 6] = -s * h; d[k + 7] = c * h; }

function* base(l: PlaceLayout, f: Field, gy: (x: number, z: number) => number): Generator<void, void, void> {
  const b = l.base!, F = b.fence, X0 = F.x - F.w / 2, Z0 = F.z - F.d / 2, gate = Math.round(F.d / 12); let k = 0;
  for (const [x0, z0, dx, dz, len, yaw] of [[X0, Z0, 1, 0, F.w, 0], [X0, Z0 + F.d, 1, 0, F.w, PI], [X0, Z0, 0, 1, F.d, PI / 2], [X0 + F.w, Z0, 0, 1, F.d, -PI / 2]] as const) for (let i = 0; i < Math.floor(len / 6); i++) {
    const x = x0 + dx * (i * 6 + 3), z = z0 + dz * (i * 6 + 3), y = gy(x, z), west = yaw === PI / 2; if (west && Math.abs(i - gate) < 1) { if (i === gate) f.add('booth', x + 3, y, z + 6, PI / 2); continue; } if (dx && Math.abs(x - b.runway.x) < b.runway.width / 2 + 5) continue; // aircraft need the gap
    f.add('fence', x, y, z, yaw, 1, { far: 700 }); if (i % 6 === 3) f.add('warning', x - Math.sin(yaw) * 1.6, y, z - Math.cos(yaw) * 1.6, yaw, 1, { far: 500 }); if (++k % 60 === 0) yield; }
  const at = (u: number, v: number): [number, number, number] => { const x = F.x + u * F.w, z = F.z + v * F.d; return [x, gy(x, z), z]; }; f.add('radar', ...at(-0.36, 0.34), 0.3); { const r = b.runway, c = Math.cos(r.yaw), q = Math.sin(r.yaw); for (let a = -r.length / 2; a <= r.length / 2; a += 30) for (const e of [-1, 1]) { const o = e * (r.width / 2 + 2.2), x = r.x + o * c + a * q, z = r.z - o * q + a * c; f.add('runlight', x, gy(x, z), z, 0, 1, { far: 620 }); } } { const g = l.grid, off = (q: number, q0: number, way: number): number => { const road = q0 + Math.round((q - q0) / g.pitch) * g.pitch; return Math.abs(q - road) < 14 ? road + 15 * way : q; }; // floodlights stand beside the streets of the town, not on its crossings
    for (const [u, v] of [[-0.44, -0.44], [0.44, -0.44], [0.44, 0.44], [-0.44, 0.44]] as const) { const x = off(F.x + u * F.w, g.x0, -Math.sign(u)), z = off(F.z + v * F.d, g.z0, -Math.sign(v)); f.add('mast', x, gy(x, z), z, Math.atan2(-u, -v) + PI); } }
}

/** The high desert: sage in patches, dry grass between it, here and there one of those trees that look like an argument. */
function* desert(l: PlaceLayout, f: Field, kindAt: (x: number, z: number) => string, gy: (x: number, z: number) => number, free: (x: number, z: number, r: number) => boolean, open: (x: number, z: number, r: number) => boolean): Generator<void, void, void> {
  const L = l.land, H = Math.min(landHalf(L) - 8, 580), cell = 6.4, n = Math.floor((2 * H) / cell), wave = (x: number, z: number): number => { const u = x / 37, v = z / 37, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, A = a * a * (3 - 2 * a), B = b * b * (3 - 2 * b); return (rnd(i, j + 900) * (1 - A) + rnd(i + 1, j + 900) * A) * (1 - B) + (rnd(i, j + 901) * (1 - A) + rnd(i + 1, j + 901) * A) * B; };
  const S = streetsOf(l), road = (x: number, z: number): boolean => { for (const r of S) { const a = r.axis === 0 ? x : z, o = (r.axis === 0 ? z : x) - r.line; if (Math.abs(o) < 15.5 && a > r.lo - 15 && a < r.hi + 15) return true; } return false; }, strip = l.base && l.base.r > 0 ? l.base.runway : undefined, F = l.base && l.base.r > 0 ? l.base.fence : undefined;
  for (let j = 0; j < n; j++) { if (j % 3 === 0) yield; for (let i = 0; i < n; i++) {
    const x = -H + (i + rnd(i, j)) * cell, z = -H + (j + rnd(j, i + 7)) * cell, w = wave(x, z), h = rnd(i * 5 + 3, j * 3 + 1); if (h > (0.16 + 1.6 * Math.max(0, w - 0.32)) * Math.min(1, (H - Math.max(Math.abs(x), Math.abs(z))) / 130)) continue; if (kindAt(x, z) === 'lot' || road(x, z) || !free(x, z, 1.2) || !open(x, z, 2) || shoreAt(L, x, z) < 4) continue; if (strip && Math.abs(x - strip.x) < strip.width / 2 + 7 && Math.abs(z - strip.z) < strip.length / 2 + 20) continue; if (COVER[coverAt(L, x, z)] === 'trees') continue;
    const y = gy(x, z), t = rnd(i + 5, j * 11), big = t < 0.03 && w > 0.45 && !(F && Math.abs(x - F.x) < F.w / 2 && Math.abs(z - F.z) < F.d / 2); if (big) { f.add('joshua0', x, y, z, h * 60, 0.75 + 0.5 * rnd(j, i + 3), { tint: [1.15, 1.10, 1.4], far: 640 }); continue; }
    const k = 1 + Math.floor(3 * rnd(i, j + 77) * w * 1.5); for (let q = 0; q < k; q++) { const u = x + (rnd(i + q * 17, j) - 0.5) * 5, v = z + (rnd(i, j + q * 19) - 0.5) * 5, c = rnd(i * 7 + q, j + 5), s = rnd(i + 9, j * 7 + q), dry = c < 0.4 ? c / 0.4 : 0; if (road(u, v) || kindAt(u, v) === 'lot') continue; if (s < 0.42) f.add('tuft0', u, gy(u, v) - 0.02, v, s * 80, 0.8 + c * 0.7, { tint: [8.6, 5.0, 8.0], far: 130 }); else f.add(c < 0.55 ? 'sage0' : 'sage1', u, gy(u, v) - 0.03, v, s * 80, 0.55 + 0.95 * c * c + 0.2 * s, { tint: [5.8 + 2.0 * dry, 3.6 + 0.4 * dry, 8.2], far: 260 }); }
    if (f.n > MAX * 0.85) return;
  } }
}

/** Woods where the land says so, single trees in fields, gardens and streets of the town around the blocks. */
function* woods(l: PlaceLayout, f: Field, place: PlaceId, kindAt: (x: number, z: number) => string, gy: (x: number, z: number) => number): Generator<void, void, void> {
  const L = { ...l.land, cover: coverOf(l) }, H = landHalf(L) - 6, cell = 12.5, n = Math.floor((2 * H) / cell), DENS: Partial<Record<(typeof COVER)[number], number>> = { trees: 0.80, town: place === 'nevada' ? 0.05 : 0.15, grass: 0.035, field: 0.010, bare: place === 'nevada' || place === 'desert' ? 0.02 : 0.006 };
  let want = 0; for (let j = 0; j < n; j += 2) { if (j % 32 === 0) yield; for (let i = 0; i < n; i += 2) { const c = COVER[coverAt(L, -H + (i + 0.5) * cell, -H + (j + 0.5) * cell)]; want += (c === 'trees' ? 8 : 4) * (DENS[c] ?? 0); } } yield; let k = 0;
  // the streets of the outer town carry on in the same grid: rows of trees on their pavements, one kind per street; parks in between
  const outer = outerBlocks(l), close = LINED[place][1] * 0.62, most = MAX * 0.72; yield; for (const b of outer) { if (++k % 40 === 0) yield; if (f.n > most) break; const D = new Dice(b.x, b.z, 9); if (b.kind === 'park') for (let i = 0; i < 16; i++) { const x = b.x + D.in(-31, 31), z = b.z + D.in(-31, 31), m = pick(GARDEN[place], D.next()); f.tree(m[0], x, gy(x, z), z, D.next() * 6, D.in(m[2], m[3]) * 1.1); }
    for (let q = 0; q < 4; q++) { const s = q & 1 ? 1 : -1, axis = q < 2 ? 0 : 2, line = Math.round(((axis ? b.x : b.z) + s * 48 - (axis ? l.grid.x0 : l.grid.z0)) / P); for (let i = 0; i < 6; i++) { const a = -28.5 + i * 11.4 + D.in(-0.6, 0.6), h = D.next(), r = D.next(), v = D.next(); if (h > close) continue; const x = b.x + (axis ? s * 36.3 : a), z = b.z + (axis ? a : s * 36.3); if (shoreAt(L, x, z) < 6 || !settled(x, z, v)) continue; const m = lined(place, axis, line, r); f.tree(m[0], x, gy(x, z), z, r * 60, (m[2] + (m[3] - m[2]) * v) * 0.96); } } }
  yield; const B = l.biped && l.biped.r > 0 ? l.biped : undefined, thin = Math.min(1, (MAX - f.n - 64) / Math.max(1, want)), grow = Math.min(1.35, 1 / Math.sqrt(thin));
  for (let j = 0; j < n; j++) { if (j % 3 === 0) yield; for (let q = 0; q < n * 2; q++) { // two rounds: in a wood there are two trees to a cell, so that the crowns close
    const i = q % n, again = q >= n ? 5000 : 0, h = rnd(i * 3 + 1 + again, j * 5 + l.seed), cx = -H + (i + 0.5) * cell, cz = -H + (j + 0.5) * cell; if (h > 0.85 * thin && h > 0.85) continue; const k = kindAt(cx, cz); if (k !== 'out' && l.def.blocks[Math.floor((cz - l.grid.z0) / P)]?.[Math.floor((cx - l.grid.x0) / P)] !== '.') continue;
    const c = COVER[coverAt(L, cx, cz)], d = (DENS[c] ?? 0) * thin; if (h > d || (again && c !== 'trees')) continue; const x = cx + (rnd(i + again, j * 7 + 1) - 0.5) * cell * 0.9, z = cz + (rnd(i * 7 + 2 + again, j) - 0.5) * cell * 0.9; if (shoreAt(L, x, z) < 9 || airfield(l, x, z, 40)) continue; if (c === 'town' && (!settled(x, z, h / d) || Math.abs(((x - l.grid.x0) % P + P) % P - 48) > 32 || Math.abs(((z - l.grid.z0) % P + P) % P - 48) > 32)) continue; if (l.base && l.base.r > 0 && Math.abs(x - l.base.fence.x) < l.base.fence.w / 2 + 4 && Math.abs(z - l.base.fence.z) < l.base.fence.d / 2 + 4) continue;
    if (B && Math.hypot(x - B.x, z - B.z) < 60) { const u = (x - B.x) * -Math.sin(B.yaw) + (z - B.z) * -Math.cos(B.yaw), v = Math.abs((x - B.x) * -Math.cos(B.yaw) - (z - B.z) * -Math.sin(B.yaw)); if (Math.hypot(x - B.x, z - B.z) < 4 || (u > 0 && u < 34 && v < 6)) continue; }
    const m = pick(c === 'trees' ? WOOD[place] : GARDEN[place], rnd(i + 11 + again, j * 3)); f.tree(m[0], x, heightAt(L, x, z) - 0.1, z, rnd(i + again, j) * 6.28, (m[2] + (m[3] - m[2]) * rnd(j, i + again)) * (c === 'trees' ? grow * 1.25 : 1)); if (f.n >= MAX - 8) return; // trees of a wood are older than those of a street, and their crowns touch
  } }
}
