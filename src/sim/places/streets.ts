/** Where the streets run, and everything that stands or moves on them. */
import type { PlaceLayout, PropType, RoadUse, VehicleDef, VehicleType } from '../../types.ts';
import { VEHICLES } from '../catalog.ts';
import { PI } from '../dmath.ts';
import { type Builder, COMMUTER, FLEET } from './builder.ts';
import { shoreAt } from './land.ts';

/** One straight stretch of street along grid line `i` of an axis (0: along x, 2: along z). lo and hi lie on crossings, up to one block outside the map. */
export interface Street { readonly axis: 0 | 2; readonly i: number; readonly line: number; readonly lo: number; readonly hi: number }
type Map_ = Pick<PlaceLayout, 'def' | 'grid' | 'land'>;

const P = 96, cache = new WeakMap<object, readonly Street[]>();
/** A road at street level that somebody has drawn by hand: over a canal, or across open country where no block asks for one. */
const byHand = (r: RoadUse, axis: 0 | 2, line: number, a: number) => r.kind === 'bridge' && r.y < 3 && r.axis === axis && Math.abs(r.line - line) < 1 && r.lo < a + P / 2 && r.hi > a + P / 2;
const lettered = (s: string) => s !== '~' && s !== '.' && s !== ',' && s !== ' ';

/** Is there a street on line `i` of this axis between crossing k and crossing k + 1? k = -1 and k = cols (rows) are the stretches that lead out of the map. */
export function hasStreet(l: Map_, axis: 0 | 2, i: number, k: number): boolean {
  const g = l.grid, along = axis === 0 ? g.cols : g.rows, across = axis === 0 ? g.rows : g.cols, o = axis === 0 ? g.x0 : g.z0, line = (axis === 0 ? g.z0 : g.x0) + i * P, a = o + k * P;
  if (i < 0 || i > across || k < -1 || k > along) return false;
  const dry = (from: number, to: number, margin: number) => { for (let q = 0; q <= 4; q++) { const p = from + ((to - from) * q) / 4; if ((axis === 0 ? shoreAt(l.land, p, line) : shoreAt(l.land, line, p)) < margin) return false; } return true; };
  if (l.def.roads.some((r) => byHand(r, axis, line, a))) return true;
  if (k === -1 || k === along) return hasStreet(l, axis, i, k < 0 ? 0 : along - 1) && dry(k < 0 ? a + P - 44 : a, k < 0 ? a + P : a + 44, 8);
  const at = (n: number) => l.def.blocks[axis === 0 ? n : k]?.[axis === 0 ? k : n] ?? ' ', q = at(i - 1), w = at(i); if (lettered(q) || lettered(w)) return true;
  return (q === ',' || w === ',') && q !== '.' && w !== '.' && dry(a, a + P, 13);
}
/** Every stretch of street there is. */
export function streetsOf(l: Map_): readonly Street[] {
  let out = cache.get(l.def); if (out) return out; const g = l.grid, all: Street[] = [];
  for (const axis of [0, 2] as const) { const along = axis === 0 ? g.cols : g.rows, across = axis === 0 ? g.rows : g.cols, o = axis === 0 ? g.x0 : g.z0;
    for (let i = 0; i <= across; i++) for (let k = -1; k <= along; k++) if (hasStreet(l, axis, i, k)) { let e = k; while (e < along && hasStreet(l, axis, i, e + 1)) e++; all.push({ axis, i, line: (axis === 0 ? g.z0 : g.x0) + i * P, lo: o + k * P, hi: o + (e + 1) * P }); k = e + 1; } }
  cache.set(l.def, (out = all)); return out;
}

/** The lanes of a street, metres from the middle, and which way they go: +1 = towards +x or +z. */
const LANES = [-1.75, -5.1, 1.75, 5.1] as const;
const way = (axis: 0 | 2, lane: number, left: boolean): 1 | -1 => ((axis === 2 ? lane < 0 : lane > 0) !== left ? 1 : -1);
const heading = (axis: 0 | 2, dir: number) => (axis === 0 ? (dir > 0 ? -PI / 2 : PI / 2) : dir > 0 ? PI : 0);

/** Moving traffic. Constant 12 m/s with an 8 s signal cycle: the platoons along x and along z occupy alternating windows of 48 m, so nothing ever collides until the player arrives. */
export function lanes(b: Builder, s: Street, density: number): void {
  const span = s.hi - s.lo;
  for (const lane of LANES) {
    const dir = way(s.axis, lane, b.def.traffic.left), phase = s.axis === 2 ? 0 : 48;
    for (let k = 0; k < span / P; k++) for (let q = 7 + b.rng.range(0, 4); q < 42;) {
      const type = b.rng.weighted(b.traffic), L = VEHICLES[type].l; if (q + L > 45) break;
      if (b.rng.chance(density) && b.vehicles.length < FLEET) {
        // crossing time of crossing j: (line - p) / (dir * 12) mod 8 must be inside this axis' window
        const u = k * P + phase + q + L / 2, p = dir > 0 ? s.lo + (((span - u) % span) + span) % span : s.lo + (u % span);
        push(b, { type, mode: 1, axis: s.axis, dir, speed: 12, lo: s.lo, hi: s.hi, onDeck: false }, p, s.line + lane, 0);
      }
      q += L + b.rng.range(3, 7);
    }
  }
}
function push(b: Builder, v: Pick<VehicleDef, 'type' | 'mode' | 'axis' | 'dir' | 'speed' | 'lo' | 'hi' | 'onDeck'>, along: number, across: number, y: number): void {
  b.vehicles.push({ id: b.vehicles.length, ...v, x: v.axis === 0 ? along : across, y, z: v.axis === 0 ? across : along, yaw: heading(v.axis, v.dir), color: b.paint(v.type) });
}
/** Out of sight down there. */
const under = (b: Builder, axis: 0 | 2, line: number, p: number) => b.tunnels.some((t) => t.axis === axis && Math.abs(t.line - line) < 1 && p > t.lo - 6 && p < t.hi + 6);
/** A queue at the lights: standing cars in all four lanes between two crossings, bumper to bumper where `full` is 1. */
export function queue(b: Builder, axis: 0 | 2, line: number, from: number, full: number): void {
  for (const lane of LANES) {
    const dir = way(axis, lane, b.def.traffic.left); let q = 17.5 + b.rng.range(0, 2.5);
    while (q < 76) { const type = b.rng.weighted(b.traffic), L = VEHICLES[type].l; if (q + L > 78) break; if (b.rng.chance(full) && b.vehicles.length < FLEET) { const p = dir > 0 ? from + P - q - L / 2 : from + q + L / 2, x = axis === 0 ? p : line + lane, z = axis === 0 ? line + lane : p; if (!b.taken(x, z, 4) && !under(b, axis, line, p) && (!b.wet(x, z) || b.def.roads.some((r) => byHand(r, axis, line, from)))) push(b, { type, mode: 0, axis, dir, speed: 0, lo: 0, hi: 1, onDeck: false }, p, line + lane, 0); } q += L + b.rng.range(1.2, 3.4); }
  }
}
/** Two queues have met on a crossing and nobody has given way: something long across the middle, somebody in every mouth. */
export function gridlock(b: Builder, x: number, z: number): void {
  b.at(0, 0); if (b.vehicles.some((v) => v.mode === 0 && Math.abs(v.x - x) < 9 && Math.abs(v.z - z) < 9)) return;
  b.car(b.rng.weighted([['tanker', 3], ['bus', 3], ['boxtruck', 1.5], ['garbage', 1]] as const), x, z, b.rng.range(0.6, 0.95) + (b.rng.chance(0.5) ? PI / 2 : 0));
  for (const [dx, dz] of [[13, 0], [-13, 0], [0, 13], [0, -13]] as const) for (const k of [-1, 1]) if (b.rng.chance(0.8)) b.car(b.rng.weighted([['taxi', 3], ['sedan', 4], ['suv', 2], ['hatch', 2], ['sports', 0.5]] as const), x + dx + (dx ? 0 : k * 3.9), z + dz + (dx ? k * 3.9 : 0), (dx ? PI / 2 : 0) + (b.rng.chance(0.5) ? PI : 0) + b.rng.range(-0.16, 0.16));
}
/** An elevated road with a jam that crawls at walking pace: `n` lanes, half of them each way. */
export function jam(b: Builder, r: RoadUse, lo: number, hi: number, traffic = b.traffic, gaps: readonly [number, number] = [2.5, 9]): void {
  for (let i = 0; i < r.lanes; i++) {
    const side = i < r.lanes / 2 ? -1 : 1, lane = (i - (r.lanes - 1) / 2) * 3.7 + side * 0.9, dir = way(r.axis, lane, b.def.traffic.left); let p = lo + 4 + b.rng.range(0, 10);
    for (;;) { const type = b.rng.weighted(traffic), L = VEHICLES[type].l; if (p + L > hi - 7 || b.vehicles.length >= FLEET) break; push(b, { type, mode: 2, axis: r.axis, dir, speed: 1.6, lo, hi, onDeck: true }, p + L / 2, r.line + lane, r.y); const off = Math.abs(p - (lo + hi) / 2); p += L + (b.rng.chance(0.2) ? b.rng.range(12, 30) : b.rng.range(...gaps)) * (off < 170 ? 1 : 1 + 3.2 * Math.min(1, (off - 170) / 260)); }
  }
}

/** Cars at the kerb, lamps, signals, trees and the small stuff along every stretch between two blocks. `busy`: 0..1, how close to where things happen. */
export function* furnish(b: Builder, busy: (x: number, z: number) => number): Generator<void, void, void> {
  const all = streetsOf(b), g = b.grid, stretches = all.reduce((a, s) => a + (s.hi - s.lo) / P, 0), thin = Math.min(1, 165 / stretches);
  const SMALL: readonly (readonly [PropType, number])[] = [['trash', 3], ['bench', 2.4], ['meter', 3], ['mailbox', 1], ['hotdog', 1.3], ['planter', 2], ['scooter', 2.6], ['umbrella', 1.2], ['portapotty', 0.4]];
  const legend = b.def.legend;
  // what is left of the fleet decides how full the kerbs are, so that no quarter goes without
  const kerb = (letter: string, B: number) => (legend[letter]?.parked ?? 0.13) * (0.55 + 0.9 * B); let wish = 0;
  for (const s of all) for (let a = s.lo; a < s.hi - 1; a += P) for (const side of [-1, 1]) { const k = Math.round((a - (s.axis === 0 ? g.x0 : g.z0)) / P), n = side < 0 ? s.i - 1 : s.i, letter = b.letter(s.axis === 0 ? k : n, s.axis === 0 ? n : k); if (lettered(letter)) wish += 7.4 * kerb(letter, busy(s.axis === 0 ? a + P / 2 : s.line, s.axis === 0 ? s.line : a + P / 2)); }
  const share = Math.min(1, (FLEET - b.vehicles.length) / wish); b.at(0, 0); yield; let done = 0;
  for (const s of all) for (let a = s.lo; a < s.hi - 1; a += P) {
    if (++done % 40 === 0) yield;
    const out = a < (s.axis === 0 ? g.x0 : g.z0) - 1 || a > (s.axis === 0 ? g.x0 + g.cols * P : g.z0 + g.rows * P) - 1; if (out) continue; const k = Math.round((a - (s.axis === 0 ? g.x0 : g.z0)) / P); b.luck(300 + s.axis * 40 + s.i, k);
    const mid = a + P / 2, kindAt = (n: number) => b.blocks[(s.axis === 0 ? k : n) + g.cols * (s.axis === 0 ? n : k)]; if (kindAt(s.i - 1) === 'stadium' && kindAt(s.i) === 'stadium') continue; // that is the pitch
    const B = busy(s.axis === 0 ? mid : s.line, s.axis === 0 ? s.line : mid), put = (type: PropType, off: number, along: number, yaw: number, scale = 1) => b.prop(type, s.axis === 0 ? a + along : s.line + off, s.axis === 0 ? s.line + off : a + along, yaw, scale);
    for (const side of [-1, 1] as const) {
      const c = s.axis === 0 ? k : side < 0 ? s.i - 1 : s.i, r = s.axis === 0 ? (side < 0 ? s.i - 1 : s.i) : k, letter = b.letter(c, r); if (!lettered(letter)) continue;
      const full = kerb(letter, B) * share;
      for (let q = 0; q < 8; q++) { if (!b.rng.chance(full)) continue; const along = 20.5 + q * 7.6, type = b.rng.weighted(COMMUTER), p = a + along, off = s.line + side * 8.6; if (under(b, s.axis, s.line, p)) continue; b.car(type, s.axis === 0 ? p : off, s.axis === 0 ? off : p, heading(s.axis, way(s.axis, side * 8.6, b.def.traffic.left))); }
      if (b.rng.chance(thin)) put('lamp', side * 11, s.axis === 0 ? 48 : side < 0 ? 30 : 66, s.axis === 0 ? (side > 0 ? PI / 2 : -PI / 2) : side > 0 ? PI : 0);
      if (s.axis === 2 && side > 0 && b.rng.chance(0.6 * thin)) put('hydrant', 11.4, 24, 0);
      const green = legend[letter]?.kind === 'park' || legend[letter]?.kind === 'suburb' ? 0.5 : 0.3; for (let q = 0; q < 4; q++) if (b.rng.chance(green * thin)) put(b.place.palms && (s.axis === 0 || b.rng.chance(0.3)) ? 'palm' : 'tree', side * 12.2, 20 + q * 17 + 6, b.rng.range(0, 6), b.rng.range(0.75, 1.15));
      const n = b.rng.chance(thin) ? b.rng.int(0, 2) + (B > 0.6 ? 1 : 0) : 0; for (let q = 0; q < n; q++) put(b.rng.weighted(SMALL), side * 12.3, b.rng.range(18, 78), s.axis === 0 ? 0 : PI / 2);
    }
  }
  yield; // signals where two streets cross
  for (let i = 0; i <= g.cols; i++) for (let j = 0; j <= g.rows; j++) {
    const arms = [hasStreet(b, 0, j, i - 1), hasStreet(b, 0, j, i), hasStreet(b, 2, i, j - 1), hasStreet(b, 2, i, j)]; if ((!arms[0] && !arms[1]) || (!arms[2] && !arms[3])) continue; b.luck(700 + i, j); const x = g.x0 + i * P, z = g.z0 + j * P;
    if (arms.filter(Boolean).length > 2 && b.rng.chance(Math.max(thin, busy(x, z)))) { b.prop('signal', x + 11.2, z + 11.2, 0); b.prop('signal', x - 11.2, z - 11.2, PI); }
  }
}
