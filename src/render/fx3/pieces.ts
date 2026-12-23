/**
 * The pieces a town breaks into. Every shape is one row of a texture, a vertex finds itself by its number: 12 triangles for what is smaller than half a metre, 84 for what you can recognise.
 * Drawn from a fixed row of random numbers, so everybody gets the same rubble. Own work.
 */
import * as THREE from 'three';

/** What can be thrown. The first ten have a small version, all but five a large one, most of those in several variants. */
export const BRICK = 0, LUMP = 1, SLAB = 2, SPLINTER = 3, SHEET = 4, SHARD = 5, ROD = 6, TUFT = 7, PAPER = 8, ANGLE = 9, CLUMP = 10, FRAME = 11, BLINDS = 12, CHAIR = 13, SCREEN = 14, DESK = 15, SHELF = 16;
export const SMALL = 12 * 3, LARGE = 84 * 3, BIG = 0.5;
type P = [number, number, number]; type T = [P, P, P, number];
/** What a side is made of: broken, painted outside, plaster inside, steel bar, a brick (its tone in the fraction), the colour of the piece, dark plastic, a dead screen. */
const BREAK = 0, OUTSIDE = 1, INSIDE = 2, BAR = 3, CLAY = 4, OWN = 5, DARK = 6, GLOSS = 7, TAU = Math.PI * 2;

let seed = 7; const r = (a: number, b: number): number => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
const quad = (a: P, b: P, c: P, d: P, id: number): T[] => [[a, b, c, id], [a, c, d, id]];
/** A box between two corners; `at` bends or jitters its eight corners. Sides in the order −z, +z, −y, +y, −x, +x. */
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number | readonly number[], at: (p: P) => P = (p) => p): T[] => {
  const c = Array.from({ length: 8 }, (_, i): P => at([i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0])); return [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].flatMap((q, i) => quad(c[q[0]], c[q[1]], c[q[2]], c[q[3]], typeof id === 'number' ? id : id[i]));
};
const jitter = (x: number, y: number, z: number) => (p: P): P => [p[0] + r(-x, x), p[1] + r(-y, y), p[2] + r(-z, z)];
/** A bent bar through some points, three-sided. flat = how much thinner than long the piece is that it sticks in. */
const bar = (at: P[], w: number, flat: number, id = BAR): T[] => {
  const ring = (p: P): P[] => [0, 1, 2].map((i): P => [p[0] + Math.cos(i * 2.094) * w * 0.3, p[1] + Math.cos(i * 2.094) * w * flat, p[2] + Math.sin(i * 2.094) * w]), o: T[] = [];
  for (let k = 0; k + 1 < at.length; k++) { const a = ring(at[k]), b = ring(at[k + 1]); for (let i = 0; i < 3; i++) o.push(...quad(a[i], a[(i + 1) % 3], b[(i + 1) % 3], b[i], id)); } return o;
};
const bars = (n: number, x: number, flat: number): T[] => Array.from({ length: n }, (_, i) => { const z = ((i + 0.5) / n - 0.5) * 0.74 + r(-0.03, 0.03); return bar([[x, r(-0.2, 0.2), z], [0.56 + r(0, 0.08), r(-0.3, 0.5), z + r(-0.04, 0.04)], [r(0.68, 0.98), r(-0.32, 0.55) * flat, z + r(-0.18, 0.18)]], 0.011, flat); }).flat();
/** A piece of wall or floor: a paint side, a plaster side, and all round the jagged, chipped edge where it tore. A third of the way round it kept its straight edge. */
const slab = (n: number, rods: number): T[] => {
  const top: P[] = [], mid: P[] = [], low: P[] = [], o: T[] = [];
  for (let i = 0; i < n; i++) { const a = ((i + r(-0.34, 0.34)) / n) * TAU, C = Math.cos(a), S = Math.sin(a), q = 0.5 / Math.max(Math.abs(C), Math.abs(S)), k = i < n * 0.34 ? 1 : r(0.58, 1), m = k * r(0.88, 1.08), l = k * r(0.78, 1.0); top.push([C * q * k, 0.5, S * q * k]); mid.push([C * q * m, r(-0.3, 0.3), S * q * m]); low.push([C * q * l, -0.5, S * q * l]); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; o.push([[0, 0.5, 0], top[j], top[i], OUTSIDE], [[0, -0.5, 0], low[i], low[j], INSIDE]); if (rods) o.push(...quad(top[i], top[j], low[j], low[i], BREAK)); else o.push(...quad(top[i], top[j], mid[j], mid[i], BREAK), ...quad(mid[i], mid[j], low[j], low[i], BREAK)); }
  return [...o, ...bars(rods, 0.2, 6)];
};
/** A lump: a dented ball with two or three flat sides, one of them painted. */
const lump = (fine: boolean, rods: number): T[] => {
  const g = fine ? new THREE.IcosahedronGeometry(0.5, 1) : new THREE.SphereGeometry(0.5, 6, 5).toNonIndexed(), a = g.getAttribute('position'), seen = new Map<string, P>(), cuts = [0, 1, 2].map((i) => ({ n: new THREE.Vector3(r(-1, 1), i ? r(-1, 1) : r(1, 2), r(-1, 1)).normalize(), d: r(0.24, 0.36) })), on = (p: P, i: number): boolean => Math.abs(p[0] * cuts[i].n.x + p[1] * cuts[i].n.y + p[2] * cuts[i].n.z - cuts[i].d) < 1e-3;
  const at = (i: number): P => { const key = [a.getX(i), a.getY(i), a.getZ(i)].map((v) => Math.round(v * 1e3)).join(), old = seen.get(key); if (old) return old; const k = r(0.62, 1.16), p: P = [a.getX(i) * k, a.getY(i) * k, a.getZ(i) * k]; for (const c of cuts) { const d = p[0] * c.n.x + p[1] * c.n.y + p[2] * c.n.z - c.d; if (d > 0) { p[0] -= c.n.x * d; p[1] -= c.n.y * d; p[2] -= c.n.z * d; } } seen.set(key, p); return p; };
  const o: T[] = []; for (let i = 0; i < a.count; i += 3) { const t = [at(i), at(i + 1), at(i + 2)]; o.push([t[0], t[1], t[2], t.every((p) => on(p, 0)) ? OUTSIDE : t.every((p) => on(p, 1)) ? INSIDE : BREAK]); } return [...o, ...bars(rods, 0.1, 1.2)];
};
/** Seven bricks that still hold on to each other. */
const clump = (): T[] => [[-1, 0], [0, 0], [1, 0], [-0.5, 1], [0.5, 1], [0, 2], [r(-1.2, 1.2) > 0 ? 1 : -1, 2]].flatMap(([x, y]) => { const X = x / 3 + r(-0.03, 0.03), Y = y / 3 - 1 / 3, Z = r(-0.07, 0.07), t = r(-0.12, 0.12), half = y === 0 && x ? r(0.09, 0.165) : 0.163; return box(-half, -0.163, -0.45, half, 0.163, 0.45, CLAY + r(0, 0.95), (p) => [X + p[0] + p[2] * t, Y + p[1] + r(-0.012, 0.012), Z + p[2] - p[0] * t]); });
const beam = (bow: number, turn: number): T[] => { const at = (i: number, y: number, z: number): P => { const x = i / 14 - 0.5, a = turn * x * x * 2, c = Math.cos(a), s = Math.sin(a); return [x, y * c - z * s + bow * (x * x * 4 - 0.5), y * s + z * c]; }; return Array.from({ length: 14 }, (_, i) => [...quad(at(i, 0.5, -0.5), at(i + 1, 0.5, -0.5), at(i + 1, 0.5, 0.5), at(i, 0.5, 0.5), OWN), ...quad(at(i, -0.5, -0.5), at(i + 1, -0.5, -0.5), at(i + 1, -0.5, 0.5), at(i, -0.5, 0.5), OWN), ...quad(at(i, -0.5, 0), at(i + 1, -0.5, 0), at(i + 1, 0.5, 0), at(i, 0.5, 0), OWN)]).flat(); };
const crumpled = (): T[] => { const q = Array.from({ length: 56 }, (_, k): P => { const i = k % 8, j = k >> 3, rim = i === 0 || i === 7 || j === 0 || j === 6; return [i / 7 - 0.5 + (rim ? r(-0.05, 0.05) : 0), Math.sin(i * 1.1 + j * 0.7) * 0.3 + r(-0.3, 0.3), j / 6 - 0.5 + (rim ? r(-0.06, 0.06) : 0)]; }); return Array.from({ length: 42 }, (_, k) => { const a = (k % 7) + ((k / 7) | 0) * 8; return quad(q[a], q[a + 1], q[a + 9], q[a + 8], OWN); }).flat(); };
const splinters = (): T[] => Array.from({ length: 6 }, (_, i) => { const y = r(-0.36, 0.36), z = ((i + 0.5) / 6 - 0.5) * 0.9, w = r(0.07, 0.15), a = r(-0.5, -0.1), b = r(0.15, 0.5), t = r(-0.25, 0.25); return box(a, -w, -w, b, w, w, OWN, (p) => { const k = p[0] > 0 ? r(0.05, 0.5) : 1; return [p[0] + r(-0.06, 0.06), y + p[1] * k * 1.6 + p[0] * t, z + p[2] * k]; }); }).flat();
const blinds = (): T[] => Array.from({ length: 21 }, (_, i) => { const y = i / 20 - 0.5, sag = r(-0.03, 0.03) + (i > 13 ? r(-0.16, 0.05) : 0), k = r(0.3, 0.5), at = (x: number, z: number, d: number): P => [x, y + d + z * 0.02, z * k]; return [...quad(at(-0.5, -1, 0), at(0, -1, sag * 0.4), at(0, 1, sag * 0.4), at(-0.5, 1, 0), OWN), ...quad(at(0, -1, sag * 0.4), at(0.5, -1, sag), at(0.5, 1, sag), at(0, 1, sag * 0.4), OWN)]; }).flat();
const tangle = (): T[] => Array.from({ length: 7 }, () => { const z = r(-0.3, 0.3), y = r(-0.3, 0.3); return bar([[-0.5 + r(0, 0.2), y, z], [r(-0.15, 0.15), y + r(-0.25, 0.25), z + r(-0.15, 0.15)], [0.5 - r(0, 0.15), y + r(-0.7, 0.7), z + r(-0.5, 0.5)]], 0.035, 1); }).flat();
const chair = (): T[] => [...box(-0.42, -0.05, -0.42, 0.42, 0.03, 0.42, OWN), ...box(-0.38, 0.12, 0.32, 0.38, 0.5, 0.42, OWN), ...box(-0.05, -0.42, -0.05, 0.05, 0.14, 0.05, DARK), ...box(-0.48, -0.48, -0.06, 0.48, -0.42, 0.06, DARK), ...box(-0.06, -0.48, -0.48, 0.06, -0.42, 0.48, DARK), ...box(-0.48, 0.13, -0.2, -0.41, 0.17, 0.28, DARK), ...box(0.41, 0.13, -0.2, 0.48, 0.17, 0.28, DARK)];
const screen = (): T[] => [...box(-0.5, -0.14, -0.1, 0.5, 0.5, 0.12, [GLOSS, DARK, DARK, DARK, DARK, DARK]), ...box(-0.06, -0.47, 0, 0.06, -0.1, 0.14, DARK), ...box(-0.24, -0.5, -0.42, 0.24, -0.46, 0.42, DARK)];
const desk = (): T[] => [...box(-0.5, 0.45, -0.5, 0.5, 0.5, 0.5, OWN), ...box(-0.48, -0.5, -0.45, -0.45, 0.45, 0.45, DARK), ...box(0.45, -0.5, -0.45, 0.48, 0.45, 0.45, DARK), ...box(-0.45, -0.1, 0.36, 0.45, 0.45, 0.40, OWN), ...box(0.14, -0.38, -0.44, 0.44, 0.44, 0.32, INSIDE)];
const shelf = (): T[] => [...box(-0.5, -0.5, -0.5, -0.46, 0.5, 0.5, OWN), ...box(0.46, -0.5, -0.5, 0.5, 0.5, 0.5, OWN), ...box(-0.46, -0.5, 0.44, 0.46, 0.5, 0.5, INSIDE), ...[-0.46, -0.16, 0.14, 0.44].flatMap((y) => box(-0.46, y, -0.48, 0.46, y + 0.025, 0.44, OWN))];
const frame = (): T[] => [...box(-0.5, -0.5, -0.5, 0.5, -0.46, 0.5, OWN), ...box(-0.5, 0.46, -0.5, 0.5, 0.5, 0.5, OWN), ...box(-0.5, -0.46, -0.5, -0.45, 0.46, 0.5, OWN), ...box(0.45, -0.46, -0.5, 0.5, 0.46, 0.5, OWN), ...box(-0.02, -0.46, -0.3, 0.02, 0.46, 0.3, OWN), ...box(-0.45, 0.10, -0.3, 0.45, 0.135, 0.3, OWN)];

const strip = (at: (u: number) => [P, P], n: number): T[] => { const o: T[] = []; for (let i = 0; i < n; i++) { const [a, b] = at(i / n), [c, e] = at((i + 1) / n); o.push([a, b, c, OWN], [b, e, c, OWN]); } return o; };
const ball = (squash: number): T[] => { const ring = Array.from({ length: 6 }, (_, i): P => { const a = ((i + r(-0.3, 0.3)) / 6) * TAU, q = r(0.3, 0.52); return [Math.cos(a) * q, r(-0.2, 0.2), Math.sin(a) * q]; }), t: P = [r(-0.15, 0.15), r(0.3, 0.5) * squash, r(-0.15, 0.15)], b: P = [r(-0.15, 0.15), -r(0.3, 0.5) * squash, r(-0.15, 0.15)]; return ring.flatMap((p, i): T[] => [[p, ring[(i + 1) % 6], t, BREAK], [ring[(i + 1) % 6], p, b, BREAK]]); };
const small = (): T[][] => [
  box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5, CLAY + 0.5, jitter(0.03, 0.05, 0.05)), ball(1), box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5, [BREAK, BREAK, INSIDE, OUTSIDE, BREAK, BREAK], jitter(0.2, 0.04, 0.22)),
  box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5, OWN, (p) => (p[0] > 0 ? [p[0] + r(-0.05, 0.05), p[1] * 0.25, p[2] * 0.2] : [p[0] + r(-0.05, 0.05), p[1] * 0.8, p[2]])), strip((u) => { const y = Math.sin(u * 5.2) * 0.36, x = u - 0.5; return [[x, y + r(-0.1, 0.1), -0.5 + r(-0.07, 0.07)], [x + r(-0.05, 0.05), y * 0.4 + r(-0.1, 0.1), 0.5 + r(-0.07, 0.07)]]; }, 6),
  (() => { const rim = [[0, 0.52], [62, 0.2], [158, 0.38], [184, 0.5], [262, 0.24], [318, 0.27]].map(([a, q]): P => [Math.cos((a / 360) * TAU) * q, 0, Math.sin((a / 360) * TAU) * q]); return rim.slice(1, 5).map((p, i): T => [rim[0], p, rim[i + 2], OWN]); /* a blade, not a disc */ })(), bar([[-0.5, -0.3, 0], [0, 0.3, 0], [0.5, -0.2, 0]], 0.4, 0.4),
  ball(0.8).map((t): T => [t[0], t[1], t[2], OWN]), strip((u) => [[u - 0.5, Math.sin(u * 3.1) * 0.5, -0.5], [u - 0.5, Math.sin(u * 3.1 + 0.7) * 0.5, 0.5]], 6), [...strip((u) => [[u - 0.5, -0.5, -0.5], [u - 0.5, -0.5, 0.5]], 3), ...strip((u) => [[u - 0.5, -0.5, -0.5], [u - 0.5, 0.5 + r(-0.1, 0.1), -0.5]], 3)],
];
const large: readonly (readonly [number, () => T[]])[] = [
  [SLAB, () => slab(14, 0)], [SLAB, () => slab(12, 0)], [SLAB, () => slab(14, 0)], [SLAB, () => slab(13, 0)], [SLAB, () => slab(10, 3)], [SLAB, () => slab(9, 3)], [LUMP, () => lump(true, 0)], [LUMP, () => lump(true, 0)], [LUMP, () => lump(true, 0)], [LUMP, () => lump(false, 3)],
  [CLUMP, clump], [CLUMP, clump], [CLUMP, clump], [SPLINTER, splinters], [SPLINTER, splinters], [SHEET, crumpled], [SHEET, crumpled], [ROD, tangle], [ANGLE, () => beam(0.5, 0.5)], [ANGLE, () => beam(-1.1, 1.6)], [FRAME, frame], [BLINDS, blinds], [CHAIR, chair], [SCREEN, screen], [DESK, desk], [SHELF, shelf],
];
/** First row and number of variants of the large version of every kind. */
export const ROWS = new Map<number, readonly [number, number]>(); large.forEach(([k], i) => { const o = ROWS.get(k); ROWS.set(k, o ? [o[0], o[1] + 1] : [10 + i, 1]); });
export function shapes(): THREE.DataTexture {
  seed = 7; const rows = [...small(), ...large.map(([, f]) => f())], d = new Float32Array(LARGE * rows.length * 4); rows.forEach((t, row) => { let k = row * LARGE * 4; for (const [a, b, c, id] of t) for (const p of [a, b, c]) { d.set([p[0], p[1], p[2], id], k); k += 4; } });
  const t = new THREE.DataTexture(d, LARGE, rows.length, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
}
