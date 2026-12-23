/**
 * The town. Its design language, so that anything added later still looks like it hatched here:
 *  - GROWN, NOT BUILT. Everything is a carapace: lobed shells, lips and stalks with growth seams. No straight wall, no flat roof, no right angle...
 *  - ...except where they copied us. The strip mall, the car park and the dealership follow suburban floor plans faithfully, in beetle wing.
 *  - Black-violet chitin under a thin film: teal -> magenta -> brass as the angle opens. The hull is never lit; it reflects the street.
 *  - Light means something. Teal = streets and services, magenta = shopping, amber = ideas borrowed from Earth, green = the Ministry,
 *    red = no. Violet-white belongs to the power core and to nothing else.
 *  - Structure is optional. Floors overhang by their full radius; one per block is not attached to anything at all.
 * Whoever orders it gets it in slices: a yield is a place where the builders may be interrupted, and changes nothing about the building.
 */
import type { LunarLayout, LunarTargetDef, RockDef } from '../../types.ts';
import { TOWERS } from '../director/probe.ts';
import { EARTH_DIR, lcg } from './common.ts';
import { Geo, M, type P3, type Slices } from './geo.ts';
import { sign, type SignName } from './signs.ts';

type Rand = () => number;
/** Ground height relative to the site's own origin, in its own frame. */
export type Local = (x: number, z: number) => number;
const TAU = Math.PI * 2, GOLD = 2.39996;
const hull = (g: Geo, s: number, hue = 0) => g.as(M.chitin, hue, 0, s), rooms = (g: Geo, s: number, hue = 0, size = 0.3) => g.as(M.windows, hue, size, s), neon = (g: Geo, hue: number, run = 0, s = 0) => g.as(M.strip, hue, run, s);

/** Lens-shaped storey with a ring of rooms and a lit lip. The basic unit of housing. */
function storey(g: Geo, R: number, H: number, hue: number, s: number, seg = 26, lip = true): void {
  const p1 = s * 40, p2 = s * 91, f = (a: number) => 1 + 0.10 * Math.cos(2 * a + p1) + 0.05 * Math.cos(3 * a + p2);
  hull(g, s, hue).lathe([[0, H * 0.02], [R * 0.42, 0], [R * 0.80, H * 0.07], [R * 0.97, H * 0.24], [R, H * 0.33]], seg, f); rooms(g, s, hue, 0.25 + s * 0.3).lathe([[R, H * 0.33], [R * 1.005, H * 0.5], [R * 0.985, H * 0.67]], seg, f);
  hull(g, s, hue).lathe([[R * 0.985, H * 0.67], [R * 1.05, H * 0.72], [R * 1.03, H * 0.79], [R * 0.86, H * 0.90], [R * 0.45, H * 0.985], [0, H]], seg, f);
  if (lip) neon(g, hue, 0.4, s).lathe([[R * 1.046, H * 0.70], [R * 1.066, H * 0.735], [R * 1.046, H * 0.77]], seg, f);
}
export function saucer(g: Geo, r: number, hue: number, s: number, seg = 16): void {
  hull(g, s, hue).lathe([[0, -0.17 * r], [r * 0.45, -0.16 * r], [r * 0.88, -0.05 * r], [r, 0.02 * r]], seg); g.as(M.ring, hue, 0.02, s).sheet(g.seg(seg, 5), 1, (u, v, o) => { const a = -u * TAU, q = r * (1.0 - v * 0.05); o[0] = Math.sin(a) * q; o[1] = r * (0.02 + 0.075 * v); o[2] = Math.cos(a) * q; }, { closed: true, flip: true, uv: [1, 1] });
  hull(g, s, hue).lathe([[r * 0.95, 0.095 * r], [r * 0.66, 0.17 * r], [r * 0.42, 0.22 * r]], seg); g.as(M.glass, hue, 0, s).lathe([[r * 0.42, 0.21 * r], [r * 0.37, 0.36 * r], [r * 0.22, 0.46 * r], [0, 0.49 * r]], seg);
}
/** Neon board on a dark back. */
function board(g: Geo, w: number, name: SignName, hue: number, x: number, y: number, z: number, s = 0.2): void { g.as(M.sign, hue, 0, s).card(w, w / 2, sign(name), x, y, z); hull(g, s, hue).box(w * 1.04, w * 0.54, w * 0.04, x, y, z - w * 0.028); }

function* condos(g: Geo, t: LunarTargetDef, r: Rand): Slices {
  const n = Math.max(6, Math.round(t.h / 9.2)), H = t.h / n, a0 = r() * TAU, hue = t.id % 2 ? 1 : 0;
  hull(g, 0.3, hue).lathe([[t.r * 0.34, -5], [t.r * 0.25, H * 0.6], [t.r * 0.15, H * 1.6], [t.r * 0.13, t.h * 0.55], [t.r * 0.10, t.h * 0.86]], 14, (a, k) => 1 + 0.2 * Math.cos(3 * a + k * 9));
  for (let i = 0; i < 3; i++) neon(g, hue, 0.5, i / 3).tube(Array.from({ length: 7 }, (_, k): P3 => { const a = (i / 3) * TAU - (k / 6) * 3, q = t.r * (0.40 - 0.23 * Math.min(1, k / 2)); return [Math.sin(a) * q, k * t.h * 0.13, Math.cos(a) * q]; }), 0.42, 0.3, 5);
  for (let i = 0; i < n; i++) { const R = t.r * (i === 0 ? 0.62 : 0.37 + 0.24 * r()), d = i === 0 ? 0 : t.r * 1.02 - R * 1.1, a = a0 + i * GOLD, y = i * H + (i === n - 1 ? H * 0.42 : 0); // the penthouse is a separate opinion
    g.in(Math.sin(a) * d, y, Math.cos(a) * d, 0, i ? (r() - 0.5) * 0.09 : 0, i ? (r() - 0.5) * 0.09 : 0, () => { storey(g, R, H * (0.80 + 0.12 * r()), r() < 0.72 ? hue : 1 - hue, r()); if (r() < 0.45) g.as(M.glass, hue, 0, r()).lathe([[R * 0.36, H * 0.84], [R * 0.32, H * 1.02], [R * 0.16, H * 1.15], [0, H * 1.18]], 14); });
    if (d && i < n - 1) hull(g, 0.7, hue).tube([[0, y + H * 0.1, 0], [Math.sin(a) * d * 0.6, y + H * 0.22, Math.cos(a) * d * 0.6]], H * 0.17, H * 0.08, 6);
    if (i % 2) g.lamp(Math.sin(a) * (d + R), y + H * 0.7, Math.cos(a) * (d + R), 9, hue, 0.35); if (i % 3 === 2) yield; }
  g.lamp(0, t.h * 1.03, 0, 16, 5, 0.9, 1); g.pool(0, 0, t.r * 3.2, hue, 1.0); g.pool(t.r * 0.8, t.r * 0.4, t.r * 1.6, 1 - hue, 0.7);
}

/** Somebody's hatchback, held as evidence. */
function hatchback(g: Geo): void {
  g.as(M.paint).tint(0.80, 0.62, 0.30, 0.8).box(1.72, 0.62, 3.9, 0, 0.62, 0); g.sheet(6, 4, (u, v, o) => { const z = -1.0 + u * 2.7, k = Math.sin(Math.min(1, u * 1.5) * Math.PI * 0.5) * (u > 0.82 ? 1 - (u - 0.82) * 2.6 : 1), a = v * Math.PI; o[0] = Math.cos(a) * 0.80; o[1] = 0.9 + Math.sin(a) ** 0.6 * 0.62 * k; o[2] = z; }); g.tint(0.1, 0.12, 0.14, 0.95).box(1.5, 0.34, 1.7, 0, 1.12, 0.45);
  g.tint(0.12, 0.12, 0.12, 0.2); for (const x of [-0.8, 0.8]) for (const z of [-1.2, 1.2]) g.in(x, 0.34, z, 0, 0, Math.PI / 2, () => g.lathe([[0, -0.12], [0.33, -0.12], [0.33, 0.12], [0, 0.12]], 12)); g.as(M.paint).tint(0.95, 0.95, 0.9, 0.9).box(1.5, 0.14, 0.04, 0, 0.72, -1.97);
}
function* ministry(g: Geo, t: LunarTargetDef, r: Rand): Slices {
  const { r: R, h: Y } = t, tw = 5.2, f = (a: number, k: number) => 1 + 0.12 * Math.cos(5 * a + k * tw), part = (ks: number[], qs: number[]) => g.lathe(ks.map((k, i) => [R * qs[i], Y * k] as const), 40, (a, _, y) => f(a, y / Y));
  hull(g, 0.55, 6); part([-0.03, 0.0, 0.03, 0.07, 0.13], [1.0, 0.98, 0.74, 0.54, 0.43]); rooms(g, 0.31, 6, 0.22); part([0.13, 0.22, 0.32, 0.42, 0.52, 0.62, 0.70], [0.43, 0.36, 0.32, 0.30, 0.30, 0.32, 0.38]);
  hull(g, 0.62, 6); part([0.70, 0.745, 0.785, 0.82], [0.38, 0.56, 0.84, 0.97]); g.as(M.ring, 6, 0.4, 0.8).sheet(44, 1, (u, v, o) => { const a = -u * TAU, y = 0.82 + v * 0.022, q = R * 0.98 * f(a, y); o[0] = Math.sin(a) * q; o[1] = y * Y; o[2] = Math.cos(a) * q; }, { closed: true, flip: true, uv: [1, 1] });
  hull(g, 0.62, 6); part([0.842, 0.87, 0.90, 0.93, 0.955, 0.975], [0.97, 0.95, 0.80, 0.52, 0.26, 0.16]); yield;
  for (let i = 0; i < 5; i++) neon(g, 6, 0.5, i / 5).tube(Array.from({ length: 9 }, (_, j): P3 => { const k = 0.02 + j * 0.085, a = (i / 5) * TAU - (k * tw) / 5, q = R * 1.13 * [0.90, 0.47, 0.36, 0.315, 0.305, 0.31, 0.335, 0.42, 0.62][j]; return [Math.sin(a) * q, k * Y, Math.cos(a) * q]; }), 0.34, 0.34, 5); yield;
  // it has been watching you since the ridge
  g.in(0, Y * 0.875, R * 0.66, 0, -0.22, 0, () => { hull(g, 0.2, 6).lathe([[R * 0.40, -1], [R * 0.44, 1.4], [R * 0.36, 3.2]], 26); g.as(M.glass, 6, 0, 0.1).ball(R * 0.35, 1, 1, 1, 20); }); g.in(0, Y * 0.875, R * 0.66, 0, Math.PI / 2 - 0.22, 0, () => { hull(g, 0.25, 6).torus(R * 0.39, R * 0.07, 30, 8); neon(g, 6, 0, 0).torus(R * 0.31, R * 0.018, 30, 5); g.in(0, R * 0.31, 0, 0, 0, 0, () => g.as(M.black).ball(R * 0.12, 0.45, 0.5, 1.2, 12)); });
  hull(g, 0.6, 6).tube([[0, Y * 0.97, 0], [0, Y * 1.0, 0], [2, Y * 1.05, 0]], R * 0.05, 0.25, 6); g.lamp(2, Y * 1.055, 0, 18, 5, 1, 1); g.lamp(0, Y * 0.875, R * 1.12, 17, 6, 0.28); g.lamp(0, Y * 0.83, 0, 62, 6, 0.10); g.pool(0, R * 1.0, R * 3.0, 6, 1.5); g.pool(0, 0, R * 4.4, 0, 0.6);
  g.in(R * 0.35, 34, R * 0.98, 0.7, 0.5, 0.35, () => { g.push(0, 0, 0, 0, 0, 0, 3.0); hatchback(g); g.pop(); }); void r;
}
/** Two ramps chasing each other upwards, with offices wherever they would have met. */
function* helix(g: Geo, t: LunarTargetDef, r: Rand): Slices {
  const { r: R, h: Y } = t, turns = 2.4;
  for (let i = 0; i < 2; i++) { const P = Array.from({ length: 15 }, (_, k): P3 => { const u = k / 14, a = i * Math.PI + u * turns * TAU, q = R * (0.84 - 0.42 * u); return [Math.sin(a) * q, -3 + u * (Y * 0.94 + 3), Math.cos(a) * q]; }); hull(g, 0.2 + i * 0.4, i).tube(P, R * 0.17, R * 0.06, 10); neon(g, i, 0.7, i * 0.5).tube(P.map((p): P3 => [p[0] * 1.17, p[1] + R * 0.05, p[2] * 1.17]), 0.42, 0.26, 5); yield; }
  hull(g, 0.8, 0).lathe([[R * 0.36, -4], [R * 0.16, Y * 0.06], [R * 0.09, Y * 0.3], [R * 0.07, Y * 0.95]], 10); const n = Math.round(Y / 13); for (let i = 1; i < n; i++) { const u = i / n; g.in(0, Y * 0.94 * u, 0, r() * TAU, 0, 0, () => storey(g, R * (0.70 - 0.36 * u), 6.4, i % 3 === 1 ? 1 : 0, r(), 22, i % 2 === 0)); if (i % 4 === 3) yield; }
  neon(g, 0, 0, 0).ball(1.6, 1, 1, 1, 10); g.in(0, Y * 0.95, 0, 0, 0, 0, () => g.as(M.glass, 1, 0, 0.4).ball(R * 0.17, 1, 1.4, 1, 14)); g.lamp(0, Y * 1.0, 0, 22, 1, 1); g.lamp(0, Y * 1.05, 0, 13, 5, 1, 1); g.pool(0, 0, R * 4, 0, 1.0); g.pool(R, R, R * 2, 1, 0.8);
}

function* garage(g: Geo, t: LunarTargetDef, r: Rand): Slices {
  const { r: R, h: Y } = t, n = 5, H = (Y - 3) / n; hull(g, 0.4, 3).lathe([[R * 0.33, -5], [R * 0.30, 0], [R * 0.27, Y * 0.5], [R * 0.32, Y * 0.98]], 20, (a) => 1 + 0.06 * Math.cos(6 * a));
  for (let i = 0; i < n; i++) { const y = i * H + 0.4, hue = i === n - 1 ? 1 : 3; g.as(M.deck, hue, 0, 0.3).lathe([[R * 0.985, y + 0.95], [R * 0.30, y + 0.95]], 44); hull(g, 0.35, hue).lathe([[R * 0.30, y - 0.1], [R * 0.9, y], [R * 0.99, y + 0.4], [R * 0.995, y + 0.8], [R * 0.985, y + 1.6], [R * 0.96, y + 1.6], [R * 0.95, y + 0.95]], 44); neon(g, hue, 0.3, i / 5).lathe([[R * 1.0, y + 1.25], [R * 1.007, y + 1.45], [R * 1.0, y + 1.62]], 44);
    g.as(M.strip, 4, 0, 0).lathe([[R * 0.60, y - 0.08], [R * 0.64, y - 0.08]], 40); yield;
    for (let k = 0; k < 11; k++) { if (r() < 0.16) continue; const a = (k / 11) * TAU + i * 0.2; g.in(Math.sin(a) * R * 0.72, y + 2.1, Math.cos(a) * R * 0.72, a, 0, 0, () => saucer(g, 4.0 + r() * 1.3, [0, 1, 4, 0][Math.floor(r() * 4)], r(), 12)); if (k % 6 === 5) yield; } yield; }
  for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU + 0.3; hull(g, 0.5, 3).tube([[Math.sin(a) * R * 0.98, -3, Math.cos(a) * R * 0.98], [Math.sin(a + 0.16) * R * 0.90, Y * 0.35, Math.cos(a + 0.16) * R * 0.90], [Math.sin(a) * R * 0.94, Y - 3, Math.cos(a) * R * 0.94]], 0.95, 0.6, 6); } yield;
  g.in(0, Y + 3, R * 0.55, 0, 0, 0, () => board(g, 19, 'park', 3, 0, 5.4, 0, 0.3)); hull(g, 0.3, 3).tube([[-5, Y - 4, R * 0.55 - 1], [-5, Y + 7, R * 0.55 - 1]], 0.5); hull(g, 0.3, 3).tube([[5, Y - 4, R * 0.55 - 1], [5, Y + 7, R * 0.55 - 1]], 0.5);
  // ticket barrier. It does go up, if you are polite
  g.in(6, 0, R * 1.02, 0, 0, 0, () => { storey(g, 2.6, 4.2, 3, 0.6, 12); for (let i = 0; i < 6; i++) neon(g, i % 2 ? 5 : 4, 0, 0).tube([[-2 - i * 2, 2.7, 1.5], [-4 - i * 2, 2.7, 1.5]], 0.22, 0.22, 5); });
  g.lamp(0, Y + 8, R * 0.55, 34, 3, 0.55); g.pool(0, 0, R * 2.3, 3, 1.3); g.pool(0, R * 1.1, R * 1.1, 3, 1.0);
}

function* mall(g: Geo, t: LunarTargetDef, r: Rand, at: Local): Slices {
  const R = t.r, W = 11.6, names: SignName[] = ['a0', 'a4', 'mattress', 'a7', 'a3', 'a1', 'a6'], hues = [1, 0, 3, 1, 6, 1, 0];
  g.push(0, 0, -R * 0.36); for (const [i, n] of names.entries()) { const x = (i - 3) * W, z = x * x * 0.0042, H = 7.4 + 3.4 * r(), y = at(x, -R * 0.36 + z) - 0.4, s = r(), D = 15;
    g.in(x, y, z, x * -0.0085, 0, 0, () => { hull(g, s, hues[i]).sheet(g.seg(14, 6), 3, (u, v, o) => { const a = u * Math.PI; o[0] = -Math.cos(a) * W * 0.53 * (0.96 + 0.04 * v); o[1] = -2 + Math.sin(a) ** 0.55 * (H + 2) * (0.93 + 0.07 * Math.sin(v * 3)); o[2] = D * (0.5 - v); }, {});
      g.as(M.glass, hues[i] === 3 ? 3 : 4, 0, s).box(W * 0.84, 4.4, 0.3, 0, 2.3, D * 0.5 - 0.3); hull(g, s, hues[i]).box(W * 0.9, H * 0.5, 0.4, 0, 4.6 + H * 0.2, D * 0.5 - 0.5); for (const q of [-0.2, 0.2]) hull(g, 0.5).box(0.35, 4.6, 0.5, q * W, 2.3, D * 0.5); neon(g, hues[i], 0.25, s).tube([[-W * 0.5, 4.95, D * 0.5 + 2.3], [W * 0.5, 4.95, D * 0.5 + 2.3]], 0.16);
      hull(g, 0.4, hues[i]).box(W * 1.01, 0.5, 3.4, 0, 5.2, D * 0.5 + 0.7); g.as(M.sign, hues[i], 0, i === 3 ? 0.9 : 0.2).card(9.6, 4.8, sign(n), 0, H * 0.5 + 5.6, D * 0.5 + 0.5); g.lamp(0, H * 0.5 + 5.6, D * 0.5 + 1.5, 15, hues[i], 0.45); g.pool(0, D * 0.5 + 9, 26, hues[i], 1.0); }); yield; } g.pop();
  for (let i = 0; i < 13; i++) { if (r() < 0.2) continue; const x = -R * 0.68 + (i % 7) * R * 0.225, z = i < 7 ? R * 0.22 : R * 0.56; g.in(x, at(x, z) + 1.5, z, r() * 6, 0, 0, () => saucer(g, 3.6 + r(), [0, 4, 1][i % 3], r(), 12)); if (i % 5 === 4) yield; }
  // the pole sign, visible from the next solar system
  const px = -R * 0.86, py = at(px, R * 0.74); g.in(px, py, R * 0.74, 0.12, 0, 0, () => { for (const x of [-2.6, 2.6]) hull(g, 0.5, 1).tube([[x, -3, 0], [x * 0.8, t.h * 0.5, 0], [x, t.h, 0]], 0.55, 0.4, 7); board(g, 12, 'tall', 1, 0, t.h - 1.5, 0.5, 0.9); board(g, 10, 'mattress', 3, 0, t.h - 8.4, 0.5); board(g, 8, 'a5', 0, 0, t.h - 13.8, 0.5); g.lamp(0, t.h - 3, 2, 26, 1, 0.6); }); g.pool(0, R * 0.4, R * 1.7, 1, 0.8);
}

function* dealership(g: Geo, t: LunarTargetDef, r: Rand, at: Local): Slices {
  const R = t.r, cols = [0, 1, 4, 3, 6];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 5; i++) { const x = (i - 2) * R * 0.35 + (j % 2) * 3, z = R * (0.62 - j * 0.40), y = at(x, z), hue = cols[(i * 2 + j) % 5]; if (Math.hypot(x, z) > R * 0.93) continue;
    g.in(x, y, z, 0, 0, 0, () => { hull(g, 0.5, hue).lathe([[6.1, -1.5], [6.0, 0.5], [5.4, 0.9], [0, 1.0]], 20); neon(g, hue, 0.35, r()).lathe([[6.08, 0.35], [6.16, 0.55], [6.0, 0.72]], 20); g.in(0, 2.6, 0, (r() - 0.5) * 0.5, 0.24, 0, () => { saucer(g, 4.7, hue, r(), 20); g.as(M.sign, 5, 0, 0.1).card(3.4, 1.7, sign(j ? 'a1' : 'zero'), 0, 1.0, 5.6); }); }); g.lamp(x, y + 3, z, 13, hue, 0.3); g.pool(x, z, 17, hue, 0.9); if (i % 2) yield; }
  g.in(0, at(0, -R * 0.74), -R * 0.74, 0, 0, 0, () => { storey(g, 11, 8.5, 3, 0.35, 26); board(g, 15, 'saucer', 1, -8, 12.6, 1, 0.3); board(g, 12.5, 'zero', 3, 8.5, 11.4, 2, 0.95); g.lamp(0, 12, 4, 34, 1, 0.5); }); yield;
  // bunting, the one true universal language
  const n = 11, top = t.h, mast: P3 = [0, top + 1.5, -R * 0.10], P = Array.from({ length: n }, (_, k): P3 => { const a = (k / n) * TAU + 0.2, x = Math.sin(a) * R * 0.95, z = Math.cos(a) * R * 0.95; return [x, at(x, z) + 9.5, z]; }), flag = [1, 3, 0, 4, 5];
  for (const p of P) hull(g, 0.5).tube([[p[0], p[1] - 12, p[2]], p], 0.24, 0.18, 5); hull(g, 0.5).tube([[mast[0], -2, mast[2]], mast], 0.5, 0.3, 6);
  const string = (a: P3, b: P3, sag: number) => { const L = Math.hypot(a[0] - b[0], a[2] - b[2]), m = Math.floor(L / 2.3), q = (u: number): P3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u]; for (let i = 0; i < m; i++) { const p = q(i / m), e = q((i + 0.72) / m), c = q((i + 0.36) / m); neon(g, flag[i % 5], 0, 0).tri(p, e, [c[0], c[1] - 1.75, c[2]]); } };
  for (const [k, p] of P.entries()) { string(p, P[(k + 1) % n], 2.0); string(mast, p, 1.6); if (k % 4 === 3) yield; }
  // inflatable salesman, four arms, no pension
  g.push(R * 0.72, at(R * 0.72, R * 0.52), R * 0.52); g.as(M.wobble, 1).tube([[0, 0, 0], [0, 5, 0], [0, 9, 0], [0, 13, 0]], 0.95, 0.75, 10); for (let i = 0; i < 4; i++) { const from = g.uv.length, a = i * Math.PI * 0.5 + 0.5, y = i < 2 ? 9.6 : 7.4; g.tube([[0, y, 0], [Math.sin(a) * 2.2, y + 1.2, Math.cos(a) * 2.2], [Math.sin(a) * 3.6, y + 3.6, Math.cos(a) * 3.6]], 0.42, 0.18, 6); for (let q = from + 1; q < g.uv.length; q += 2) g.uv[q] = y + g.uv[q] * 0.8; } { const from = g.uv.length; g.as(M.wobble, 4); for (const x of [-0.42, 0.05, 0.5]) g.in(x, 12.1 + Math.abs(x), 0.72, 0, 0, 0, () => g.ball(0.26, 1, 1, 1, 8)); for (let q = from + 1; q < g.uv.length; q += 2) g.uv[q] = 12.1; } g.pop(); g.pool(0, 0, R * 1.8, 1, 0.8);
}

function* dish(g: Geo, t: LunarTargetDef, r: Rand): Slices {
  const R = t.r * 0.94, y = t.h * 0.55, hue = r() < 0.5 ? 0 : 1; hull(g, 0.45, hue).lathe([[t.r * 0.62, -5], [t.r * 0.52, 0.5], [t.r * 0.26, 5], [t.r * 0.15, 11], [t.r * 0.13, y - 4], [t.r * 0.20, y]], 20, (a, k) => 1 + 0.14 * Math.cos(5 * a + k * 3)); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; neon(g, hue, 0.5, i / 5).tube([[Math.sin(a) * t.r * 0.60, 0.4, Math.cos(a) * t.r * 0.60], [Math.sin(a - 0.2) * t.r * 0.28, 6, Math.cos(a - 0.2) * t.r * 0.28], [Math.sin(a - 0.4) * t.r * 0.16, y - 6, Math.cos(a - 0.4) * t.r * 0.16]], 0.3, 0.25, 5); } yield;
  g.in(0, y, 0, Math.atan2(EARTH_DIR.x, EARTH_DIR.z) + (hue ? 0.5 : -0.12), 0.80, 0, () => { // tuned to the third planet
    const depth = (q: number) => (q * q) / (R * 2.6), ring = (a: number, b: number) => [[a, depth(a)], [(a + b) / 2, depth((a + b) / 2)], [b, depth(b)]] as [number, number][];
    hull(g, 0.7, hue).lathe([[0, 0], [R * 0.2, depth(R * 0.2)], [R * 0.4, depth(R * 0.4)], [R * 0.6, depth(R * 0.6)], [R * 0.8, depth(R * 0.8)], [R, depth(R)]], 48, (a, k) => 1 + 0.02 * Math.cos(12 * a) * k); hull(g, 0.3, hue).lathe([[R, depth(R)], [R * 1.02, depth(R) - 0.5], [R * 0.7, depth(R * 0.7) - 1.6], [R * 0.3, -2.4], [0, -2.8]], 48);
    for (const q of [0.28, 0.52, 0.76]) neon(g, hue, 0.8, q).lathe(ring(R * q, R * (q + 0.012)).map(([a, b]) => [a, b + 0.14] as const), 48); g.as(M.ring, hue, 0.35, 0.8).sheet(g.seg(48, 12), 1, (u, v, o) => { const a = -u * TAU, q = R * (1.0 + 0.012 * v); o[0] = Math.sin(a) * q; o[1] = depth(R) - 0.5 + v * 1.4; o[2] = Math.cos(a) * q; }, { closed: true, flip: true, uv: [1, 1] });
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; hull(g, 0.5, hue).tube([[Math.sin(a) * R * 0.72, depth(R * 0.72), Math.cos(a) * R * 0.72], [Math.sin(a) * R * 0.30, R * 0.52, Math.cos(a) * R * 0.30], [0, R * 0.66, 0]], 0.5, 0.32, 5); } g.in(0, R * 0.66, 0, 0, 0, 0, () => { storey(g, 2.9, 3.0, hue, 0.5, 14); g.as(M.glass, hue, 0, 0.2).ball(1.7, 1, 1, 1, 12); }); g.lamp(0, R * 0.62, 0, 22, hue, 0.9); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.lamp(Math.sin(a) * R, depth(R), Math.cos(a) * R, 8, 5, 0.6, 1); } });
  g.pool(0, 0, t.r * 2.6, hue, 1.0);
}

function pylon(g: Geo, t: LunarTargetDef): void {
  const { r: R, h: Y } = t; for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU, q = (k: number, s: number): P3 => [Math.sin(a + k * 1.6) * R * s, Y * k, Math.cos(a + k * 1.6) * R * s]; hull(g, 0.4, 2).tube([[Math.sin(a) * R * 1.05, -3, Math.cos(a) * R * 1.05], q(0.12, 0.72), q(0.34, 0.42), q(0.58, 0.24), q(0.80, 0.14)], 1.05, 0.55, 7); neon(g, 2, 0.8, i / 3).tube([q(0.02, 1.02), q(0.12, 0.80), q(0.34, 0.52), q(0.58, 0.32), q(0.78, 0.22)], 0.2, 0.16, 4); }
  for (const [k, s] of [[0.12, 0.74], [0.24, 0.55], [0.37, 0.41], [0.50, 0.31]] as const) g.in(0, Y * k, 0, 0, 0, 0, () => hull(g, 0.6, 2).torus(R * s, 0.42, 18, 5)); for (let i = 0; i < 6; i++) g.in(0, Y * (0.80 + i * 0.025), 0, 0, 0, 0, () => { g.as(M.paint).tint(0.42, 0.40, 0.50, 0.95).lathe([[0.6, -0.6], [3.4 - i * 0.28, 0], [0.6, 0.7]], 16); });
  g.in(0, Y * 0.975, 0, 0, 0, 0, () => { g.as(M.plasma, 2, 0, 0.3).ball(2.7, 1, 1, 1, 14); hull(g, 0.4, 2).torus(3.5, 0.5, 22, 6); }); g.lamp(0, Y * 0.975, 0, 44, 2, 0.8); g.pool(0, 0, R * 6, 2, 0.8);
}

function* core(g: Geo, t: LunarTargetDef): Slices {
  const y = t.y + t.h * 0.5, R = t.r; hull(g, 0.15, 2).lathe([[R * 2.1, -4], [R * 1.9, 0.4], [R * 1.25, 3], [R * 0.80, 8], [R * 0.66, t.y - 2], [R * 0.80, t.y + 0.4], [R * 0.3, t.y + 1.2], [0, t.y + 1.2]], 42, (a, k) => 1 + 0.16 * Math.cos(6 * a) * (1 - k)); neon(g, 2, 1, 0.1).lathe([[R * 0.80, t.y + 0.3], [R * 0.84, t.y + 0.7], [R * 0.80, t.y + 1.1]], 30); yield;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.26, q = (s: number, h: number): P3 => [Math.sin(a) * R * s, h, Math.cos(a) * R * s]; hull(g, 0.3, 2).tube([q(1.75, -2), q(1.55, t.y * 0.8), q(1.42, y), q(1.05, y + R * 1.0), q(0.42, y + R * 1.34)], 1.35, 0.35, 8); neon(g, 2, 1, i / 6).tube([q(1.90, 0.5), q(1.64, t.y * 0.8), q(1.51, y), q(1.13, y + R * 1.06)], 0.24, 0.16, 5); g.tube([q(1.9, 0.6), q(2.6, 0.6), q(4.6, 0.3)], 0.7, 0.5, 6); } yield;
  g.in(0, y, 0, 0, 0, 0, () => { g.as(M.plasma, 2, 1, 0.6).ball(R * 0.70, 1, 1, 1, 30); const rs = [[0.3, 0.5], [1.3, -0.4], [0.6, 1.9]]; rs.forEach(([p, q], i) => g.in(0, 0, 0, q, p, 0, () => { hull(g, 0.2 + i * 0.3, 2).torus(R * (0.98 - i * 0.07), 0.62, 44, 7); g.as(M.ring, 2, 0.3, 0.95 - i * 0.4).sheet(44, 1, (u, v, o) => { const a = -u * TAU, k = R * (0.98 - i * 0.07) - 0.64; o[0] = Math.sin(a) * k; o[1] = (v - 0.5) * 0.9; o[2] = Math.cos(a) * k; }, { closed: true, uv: [1, 1] }); })); }); yield;
  for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.42; g.in(Math.sin(a) * R * 3.0, 0, Math.cos(a) * R * 3.0, a * 0.4, 0, 0, () => { hull(g, 0.5).tube([[0, -2, 0], [0, 4, 0]], 0.2, 0.2, 5); board(g, 6.4, 'no', 5, 0, 5.4, 0, 0.1); }); }
  g.lamp(0, y, 0, 190, 2, 0.42); g.lamp(0, y, 0, 58, 2, 0.8); g.pool(0, 0, R * 19, 2, 0.85); g.pool(0, 0, R * 6, 2, 1.9);
}

function* mothership(g: Geo, t: LunarTargetDef, r: Rand, at: Local): Slices {
  const R = t.r, k = t.h / 62, S = 96, P = (l: [number, number][]) => l.map(([q, y]) => [(q / 104) * R, y * k] as const), band = (a: [number, number], b: [number, number], hue: number, par: number, seed: number) => g.as(M.ring, hue, par, seed).sheet(g.seg(S, 24), 1, (u, v, o) => { const an = -u * TAU, q = ((a[0] + (b[0] - a[0]) * v) / 104) * R; o[0] = Math.sin(an) * q; o[1] = (a[1] + (b[1] - a[1]) * v) * k; o[2] = Math.cos(an) * q; }, { closed: true, flip: true, uv: [1, 1] });
  const lob = (a: number, c: number) => 1 + 0.006 * Math.cos(a * 32) * Math.min(1, c * 3);
  g.as(M.plasma, 0, 0, 0.2).lathe(P([[0, 10.6], [14, 10.2]]), 36); hull(g, 0.2).lathe(P([[14, 10.2], [17, 8.6], [24, 8.8], [27, 10.4], [42, 11.0]]), S); yield; band([42, 11.0], [46, 11.5], 4, 0.25, 0.75); hull(g, 0.33).lathe(P([[46, 11.5], [60, 13.4], [70, 15.4]]), S); yield; band([70, 15.4], [75, 16.6], 0, 0.55, 0.15); hull(g, 0.24).lathe(P([[75, 16.6], [87, 20.4], [96, 24.2], [101.5, 27.4]]), S, lob); yield;
  neon(g, 0, 0, 0).lathe(P([[101.5, 27.4], [102.6, 27.9]]), S); band([102.8, 28.0], [104, 30.6], 0, 0.7, 0.92); band([104, 31.0], [102.8, 33.4], 1, 0.9, 0.08); hull(g, 0.28).lathe(P([[102.8, 33.5], [101.4, 35.0], [95, 37.0]]), S, lob); yield;
  rooms(g, 0.42, 0, 0.32).lathe(P([[95, 37.0], [92.5, 39.2], [89, 40.2]]), S); hull(g, 0.36).lathe(P([[89, 40.2], [87, 40.6], [74, 43.4]]), S); yield; rooms(g, 0.66, 4, 0.22).lathe(P([[74, 43.4], [72.4, 45.2], [70, 46.0]]), S); hull(g, 0.30).lathe(P([[70, 46.0], [62, 47.0], [57, 47.6]]), S); band([57, 47.6], [52, 49.4], 1, 0.35, 0.8); hull(g, 0.45).lathe(P([[52, 49.4], [48, 50.0], [43, 50.4], [42, 51.6]]), S); yield;
  g.as(M.glass, 0, 0, 0.3).lathe(P([[42, 51.6], [39, 55.2], [32, 58.6], [21, 60.9], [10, 61.8], [0, 62]]), 56); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; hull(g, 0.6).tube(P([[42.6, 51.6], [39.4, 55.6], [32.2, 59.0], [21, 61.3], [8, 62.3]]).map(([q, y]): P3 => [Math.sin(a) * q, y, Math.cos(a) * q]), 0.62, 0.4, 5); } yield;
  // ribs, blisters, aerials: something for the light to catch on
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; hull(g, 0.5 + (i % 3) * 0.15).tube(P([[102, 34.4], [90, 40.9], [74, 44.4], [58, 48.3]]).map(([q, y]): P3 => [Math.sin(a) * q, y, Math.cos(a) * q]), 1.3, 0.8, 6); hull(g, 0.4).tube(P([[100, 26.2], [86, 19.8], [62, 13.4], [48, 11.4]]).map(([q, y]): P3 => [Math.sin(a) * q, y, Math.cos(a) * q]), 1.5, 0.9, 6); if (i % 4 === 3) yield; }
  for (let i = 0; i < 26; i++) { const a = r() * TAU, q = 61 + r() * 26, y = 47.0 - (q - 61) * 0.26, s = 1.6 + 2.6 * r(); g.in((Math.sin(a) * q * R) / 104, y * k, (Math.cos(a) * q * R) / 104, a, 0.24, 0, () => { hull(g, r()).lathe([[s * 1.3, -0.6], [s * 1.15, s * 0.3], [s * 0.6, s * 0.62], [0, s * 0.7]], 12); if (i % 3 === 0) { hull(g, 0.5).tube([[0, 0, 0], [0, 5 + 7 * r(), 0]], 0.24, 0.1, 4); g.lamp(0, 9, 0, 6, 5, 0.8, 1); } else if (i % 3 === 1) neon(g, 0, 0, 0).lathe([[s * 0.5, s * 0.64], [s * 0.42, s * 0.70]], 10); }); if (i % 7 === 6) yield; }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.32, px = Math.sin(a), pz = Math.cos(a), fx = px * R * 0.76, fz = pz * R * 0.76, fy = at(fx, fz), top: P3 = [px * R * 0.58, 13.5 * k, pz * R * 0.58], knee: P3 = [px * R * 0.70, fy + 6.5, pz * R * 0.70];
    hull(g, 0.3).tube([top, knee, [fx, fy + 0.6, fz]], 2.5, 1.5, 9); hull(g, 0.5).tube([[px * R * 0.70, 15.5 * k, pz * R * 0.70], knee], 1.0, 1.0, 7); g.in(fx, fy, fz, a, 0, 0, () => { hull(g, 0.6).lathe([[6.4, -1.6], [6.2, 0.3], [4.6, 1.2], [1.6, 2.0]], 18); neon(g, i === 0 ? 3 : 0, 0.3, 0.2).lathe([[6.3, 0.2], [6.4, 0.42], [6.2, 0.62]], 18);
      if (i === 0) { // clamped. Out of network, and out of time on the meter
        g.in(0, 3.4, 0, 0, 0, 0, () => { g.as(M.paint).tint(1.0, 0.78, 0.05, 0.7).torus(3.4, 1.0, 26, 10, 1.3); g.in(0, 0.2, 4.2, 0, Math.PI / 2, 0, () => g.lathe([[0, -0.6], [2.7, -0.6], [3.0, -0.2], [3.0, 0.3], [0, 0.6]], 3)); g.as(M.paint).tint(0.9, 0.1, 0.08, 0.6).in(0, 0.2, 4.9, 0, Math.PI / 2, 0, () => g.lathe([[1.1, 0], [0.9, 0.35], [0, 0.4]], 14)); g.as(M.print).card(3.6, 1.8, sign('ticket'), 0, 3.6, 4.4); }); g.lamp(0, 7, 5, 16, 3, 0.9, 1); g.pool(0, 5, 26, 3, 1.8); } }); g.lamp(fx, fy + 3, fz, 10, 4, 0.4); yield; }
  // boarding ramp, facing the way customers arrive
  const zr = R * 0.40, yr = 11.2 * k, ze = R * 0.80, ye = at(0, ze) + 0.3; hull(g, 0.4).sheet(2, 6, (u, v, o) => { o[0] = (u - 0.5) * (9 + 5 * v); o[1] = yr + (ye - yr) * v; o[2] = zr + (ze - zr) * v; }); for (const s of [-0.5, 0.5]) neon(g, 4, 0.6, 0.3).tube([[s * 9, yr + 0.3, zr], [s * 14, ye + 0.4, ze]], 0.3); g.as(M.glass, 4, 0, 0.4).box(10, 5, 0.5, 0, yr + 2, zr - 1); board(g, 14, 'a2', 5, 0, yr + 9, R * 0.62, 0.95);
  for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; g.lamp((Math.sin(a) * R * 103) / 104, 30.8 * k, (Math.cos(a) * R * 103) / 104, 17, i % 2, 0.42); } for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.pool(Math.sin(a) * R * 0.8, Math.cos(a) * R * 0.8, R * 0.95, i % 2, 0.85); } g.lamp(0, 58 * k, 0, 70, 0, 0.3); g.pool(0, 0, R * 0.62, 4, 1.5); g.pool(0, 0, R * 2.4, 0, 0.6);
}

/** Anything new in town that nobody told the art department about. */
const generic = (g: Geo, t: LunarTargetDef, r: Rand) => { const n = Math.max(1, Math.round(t.h / 10)); for (let i = 0; i < n; i++) g.in(0, (i * t.h) / n, 0, r() * TAU, 0, 0, () => storey(g, t.r * (0.95 - 0.4 * (i / n)), t.h / n, i % 2, r())); g.pool(0, 0, t.r * 3, 0, 1); };

export function* alien(g: Geo, t: LunarTargetDef, base: number, hAt: (x: number, z: number) => number): Slices {
  const r = lcg(t.id * 613 + 29), face = t.type === 'mall' ? Math.max(-0.5, Math.min(0.5, -t.x * 0.003)) : t.type === 'tower' ? -t.x * 0.0018 : t.type === 'mothership' || t.type === 'core' || t.type === 'saucers' || t.type === 'garage' ? 0 : t.yaw, c = Math.cos(face), s = Math.sin(face), at: Local = (x, z) => hAt(t.x + x * c + z * s, t.z - x * s + z * c) - base;
  // the sim measures the core from absolute zero, everything else stands on the ground
  g.push(t.x, base, t.z, face); switch (t.type) { case 'condos': yield* condos(g, t, r); break; case 'garage': yield* garage(g, t, r); break; case 'mall': yield* mall(g, t, r, at); break; case 'saucers': yield* dealership(g, t, r, at); break; case 'dish': yield* dish(g, t, r); break; case 'pylon': pylon(g, t); break; case 'tower': yield* (t.hero ? ministry : helix)(g, t, r); break; case 'mothership': yield* mothership(g, t, r, at); break; case 'core': yield* core(g, { ...t, y: t.y + t.r - t.h * 0.5 - base }); break; default: generic(g, t, r); } g.pop();
}

/** Natural-looking only if you grew up here. Solid enough either way. */
export function spire(g: Geo, k: RockDef, base: number, wired: boolean): void {
  const r = lcg(k.id * 331 + 3), n = 12, hue = wired ? 2 : r() < 0.6 ? 0 : 1, p1 = r() * TAU, lean = (u: number): [number, number] => { const q = u * u * k.r * 0.7; return [Math.sin(p1) * q + Math.sin(u * 7 + p1) * k.r * 0.10 * u, Math.cos(p1) * q]; }, tw = (r() - 0.5) * 4;
  g.push(k.x, base, k.z); hull(g, r(), hue).lathe(Array.from({ length: n + 1 }, (_, i) => { const u = i / n; return [k.r * (1 - 0.76 * u) * (i === n ? 0.05 : 1) * (1 + 0.07 * Math.sin(u * 26)), -4 + u * (k.h + 4)] as const; }), k.h > 100 ? 18 : 12, (a, u) => 1 + 0.15 * Math.cos(5 * a + u * tw), (u, o) => { const q = lean(u); o[0] = q[0]; o[2] = q[1]; });
  for (let i = 0; i < (wired ? 5 : 2); i++) neon(g, hue, 0.8, i / 5).tube(Array.from({ length: 8 }, (_, j): P3 => { const u = (j / 7) * (wired ? 0.92 : 0.62 + 0.3 * r()), a = (i / 5) * TAU - (u * tw) / 5, q = k.r * (1 - 0.76 * u) * 1.16, l = lean(u); return [Math.sin(a) * q + l[0], -1 + u * k.h, Math.cos(a) * q + l[1]]; }), 0.36, 0.16, 4);
  const l = lean(1); g.lamp(l[0], k.h + 1, l[1], wired ? 26 : 14, wired ? 2 : 5, 0.9, wired ? 0 : 1); g.pool(0, 0, k.r * 5, hue, wired ? 1.0 : 0.6); g.pop();
}

/** Civic pride: ribs over the high street, every one of them well above the altitude at which anybody is licensed to fly. */
export function* ribs(g: Geo, L: LunarLayout, hAt: (x: number, z: number) => number): Slices {
  const core = L.targets[L.core], span = L.terminatorZ - 620 - core.z, n = 5;
  for (let i = 0; i <= n; i++) { const z = core.z + (span * i) / n, last = i === 0, hue = last ? 2 : i % 2, A = 452 - (i % 2) * 14, B = 398 + (i % 3) * 16, P: P3[] = [], S: P3[] = [], N = 26; for (let k = 0; k <= N; k++) { const a = (k / N) * Math.PI, x = -Math.cos(a) * A, y = Math.sin(a) * B, zz = z + Math.sin(a) * 26 - 13; P.push([x, k === 0 || k === N ? hAt(x, zz) - 12 : Math.max(y, hAt(x, zz) - 6), zz]); S.push([x * 0.985, P[k][1] * 0.985 - 1, zz + 5.5]); }
    g.push(); hull(g, i / 7, hue).tube(P, 9.5, 9.5, 8); yield; neon(g, hue, 0.12, i / 6).tube(S, 1.15, 1.15, 4); g.pop(); yield;
    for (let k = 3; k < N - 2; k += 2) { const p = P[k]; hull(g, 0.5, hue).in(p[0], p[1], p[2], 0, 0, 0, () => g.tube([[0, 4, 0], [0, 20 + 10 * Math.sin((k / N) * Math.PI), -9]], 3.0, 0.5, 5)); if (k % 4 === 3) g.lamp(p[0], p[1] - 11, p[2] + 6, 20, hue, 0.7); }
    for (const s of [-1, 1]) g.pool(s * A, z, 130, hue, 1.0); g.pool(0, z, 260, hue, 0.35); yield; }
}

/** Scenery out of reach: hundreds of addresses up the valley walls, and pods low enough to fly over. */
export function* outskirts(g: Geo, z0: number, z1: number, count: number, hAt: (x: number, z: number) => number, free: (x: number, z: number, r: number) => boolean, seat: (x: number, z: number, R: number) => void): Slices {
  const r = lcg(2718); let made = 0; TOWERS.length = 0;
  for (let i = 0; i < count * 6 && made < count; i++) {
    const end = r() < 0.30, side = r() < 0.5 ? -1 : 1, R = 9 + 15 * r() * r(), x = end ? (r() * 2 - 1) * 600 : side * (300 + R + 290 * r() ** 1.35), z = end ? z0 - 12 - 262 * r() : z0 + (z1 - z0) * r(), y = hAt(x, z), s = r(), hue = r() < 0.62 ? 0 : r() < 0.72 ? 1 : 4, h = (34 + 120 * r() ** 2.1) * (R / 15), kind = r(); if (!end && !free(x, z, R)) continue; made++; TOWERS.push(x, z, R, y + h);
    seat(x, z, R * 0.75); const seg = 10, foot = -12 - R * 1.3; g.push(x, y, z, r() * TAU);
    if (kind < 0.34) { rooms(g, s, hue, 0.8).lathe([[R * 0.95, foot], [R * 0.9, 0], [R * 0.62, h * 0.12], [R * 0.44, h * 0.45], [R * 0.5, h * 0.68], [R * 0.74, h * 0.84]], seg, (a) => 1 + 0.12 * Math.cos(3 * a)); hull(g, s, hue).lathe([[R * 0.74, h * 0.84], [R * 0.6, h * 0.92], [R * 0.1, h]], seg); neon(g, hue, 0.3, s).lathe([[R * 0.75, h * 0.83], [R * 0.79, h * 0.85]], seg); }
    else if (kind < 0.66) { hull(g, s, hue).lathe([[R * 0.45, foot], [R * 0.4, 0], [R * 0.16, h * 0.3], [R * 0.14, h * 0.9]], 6); const n = 3 + Math.floor(h / 28); for (let k = 0; k < n; k++) { const q = R * (0.62 + 0.36 * r()), yy = (h * (k + 0.4)) / n, a = k * GOLD, d = R * 0.34; g.in(Math.sin(a) * d, yy, Math.cos(a) * d, 0, 0, 0, () => { hull(g, s, hue).lathe([[q * 0.4, -q * 0.22], [q, 0]], seg); rooms(g, s, hue, 0.8).lathe([[q, 0], [q * 0.98, q * 0.34]], seg); hull(g, s, hue).lathe([[q * 0.98, q * 0.34], [0, q * 0.52]], seg); }); } }
    else if (kind < 0.84) { hull(g, s, hue).lathe([[R * 0.6, foot], [R * 0.55, 0], [R * 0.2, h * 0.2], [R * 0.15, h * 0.72]], 6); g.in(0, h * 0.8, 0, 0, 0, 0, () => rooms(g, s, hue, 0.8).ball(R * 0.95, 1, 0.8, 1, seg)); neon(g, hue, 0.3, s).in(0, h * 0.8, 0, 0.3, 0.2, 0, () => g.torus(R * 1.25, 0.5, 14, 4)); }
    else { rooms(g, s, hue, 0.8).sheet(4, 5, (u, v, o) => { const a = (u - 0.5) * 1.8; o[0] = Math.sin(a) * R * 1.2 * (1 - 0.35 * v); o[1] = foot + v * (h - foot); o[2] = Math.cos(a) * R * 1.2 - R * 1.2 + v * v * R * 0.7; }); neon(g, hue, 0.4, s).tube([[-R * 0.62, h, R * 0.1], [0, h + 1, R * 0.7], [R * 0.62, h, R * 0.1]], 0.5, 0.5, 4); }
    if (r() < 0.6) g.lamp(0, h * 1.02, 0, 12 + 10 * r(), r() < 0.35 ? 5 : hue, 0.7, r() < 0.35 ? 1 : 0); g.pool(0, 0, R * 5, hue, 0.8); g.pop(); if (made % 4 === 0) yield;
  }
  for (let i = 0; i < count * 0.6; i++) { const x = (r() * 2 - 1) * 262, z = z0 + (z1 - 160 - z0) * r(), R = 3 + 4 * r(), hue = [0, 0, 1, 4, 3][Math.floor(r() * 5)], s = r(); if (!free(x, z, R + 6)) continue; seat(x, z, R * 1.1); g.push(x, hAt(x, z), z); hull(g, s, hue).lathe([[R * 1.3, -1.2], [R * 1.1, 0.5], [R * 0.8, 0.9]], 9); g.as(M.glass, hue, 0, s).lathe([[R * 0.8, 0.9], [R * 0.6, 1.9], [0, 2.5]], 9); neon(g, hue, 0, 0).lathe([[R * 1.12, 0.5], [R * 1.17, 0.7]], 9); g.lamp(0, 2.4, 0, 9, hue, 0.35); g.pool(0, 0, R * 7, hue, 0.9); g.pop(); if (i % 12 === 0) yield; }
}
