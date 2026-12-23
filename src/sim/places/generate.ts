/** PlaceDef -> PlaceLayout. Pure, and cut into slices of a millisecond or two for the preparation in the background. */
import type { LandField, PlaceLayout, StructStyle, StructLook, VehicleType } from '../../types.ts';
import { Builder, COMMUTER, type Place, type Recipe, setback } from './builder.ts';
import { dcos, dsin, PI } from '../dmath.ts';
import { decks } from './decks.ts';
import { KITS } from './kits.ts';
import { furnish, gridlock, lanes, queue, streetsOf } from './streets.ts';

type Pick_ = readonly [StructStyle, StructLook | undefined];
const YARD: readonly (readonly [VehicleType, number])[] = [['boxtruck', 5], ['semi', 2], ['van', 4], ['garbage', 1], ['mixer', 1], ['pickup', 2]];

/** One ordinary block. Everything it uses comes from its own random stream. */
function fill(b: Builder, r: Recipe, col: number, row: number): void {
  const rng = b.luck(col + 1, row + 1), [x, z] = b.centre(col, row), I = 34, bay = r.bay ?? 7.5, [lo, hi] = r.floors, tall = () => rng.range(lo, hi) * 3.7, tint = () => (r.tints.length ? rng.pick(r.tints) : undefined);
  const kind = (): Pick_ => { const m = rng.weighted(r.mix.map((q) => [q, q[1]] as const)); return [m[0], m[2]]; }, low = (s: StructStyle, h: number) => (s === 'retail' ? 7.4 : s === 'warehouse' ? Math.min(h, 13) : h); b.at(x, z);
  const cars = (dx: number, dz: number, nx: number, nz: number, full = 0.75) => b.lot(COMMUTER, dx, dz, nx, nz, 3.1, 7, full);
  switch (r.plan) {
    case 'towers': {
      if (rng.chance(0.6)) for (const s of [-1, 1]) { const [st, look] = kind(), h = tall(), w = rng.range(25, 31), d = rng.range(36, 64) * r.cover, nx = Math.round(w / bay), nz = Math.round(d / bay), ny = Math.max(2, Math.round(h / 7.4)), step = ny > 9 && nx > 3 && nz > 3 && rng.chance(0.5); b.add(st, s * 18.5, rng.range(-1, 1) * (I - d / 2) * 0.7, nx, ny, nz, w / nx, 7.4, d / nz, { look, tint: tint(), mask: step ? setback(nx, ny, nz, [[rng.range(0.55, 0.8), 1]]) : undefined }); }
      else { const [st, look] = kind(), ny = Math.max(3, Math.round((tall() * 1.12) / 7.4)), n = Math.round((r.cover > 0.8 ? 53 : 46) / bay), m = Math.round(46 / bay); b.add(st, 0, 0, n, ny, m, 7.6 * (bay / 7.5), 7.4, 7.6 * (bay / 7.5), { look, tint: tint(), mask: rng.chance(0.75) ? setback(n, ny, m, [[rng.range(0.35, 0.55), 1], [rng.range(0.75, 0.9), m > 5 ? 2 : 1]]) : undefined }); }
      break;
    }
    case 'quad': for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      if (rng.chance(1 - r.cover)) { cars(sx * 17, sz * 17, 6, 2); continue; }
      const [st, look] = kind(), w = rng.range(26, 32), d = rng.range(26, 32); b.bldg(st, sx * (I - w / 2), sz * (I - d / 2), w, d, low(st, tall()), { look, tint: tint() }, bay);
    } break;
    case 'rows': for (const s of [-1, 1]) {
      const [st, look] = kind(), d = rng.range(20, 26), whole = rng.chance(r.cover), w = whole ? 68 : rng.range(36, 48), side = rng.chance(0.5) ? 1 : -1;
      b.bldg(st, whole ? 0 : side * (I - w / 2), s * (I - d / 2), w, d, low(st, tall()), { look, tint: tint() }, 11); if (!whole) cars(-side * (I - (68 - w) / 2), s * 21, Math.max(1, Math.floor((64 - w) / 3.4)), 1);
    } break;
    case 'ring': for (const s of [-1, 1]) { const [st, look] = kind(), ny = Math.max(1, Math.round(tall() / 7.4)); b.add(st, 0, s * 18, 6, ny, 3, 11.4, 7.4, 10.6, { look, tint: tint(), mask: (ix, _iy, iz) => (s > 0 ? iz === 2 : iz === 0) || ix === 0 || ix === 5 }); } break;
    case 'sheds': {
      const n = rng.int(1, 2), s = rng.chance(0.5) ? 1 : -1;
      for (let i = 0; i < n; i++) { const [st, look] = kind(), w = 66 / n - 4, d = rng.range(28, 44); b.bldg(st, -33 + (i + 0.5) * (66 / n), s * (I - d / 2), w, d, low(st, tall()), { look, tint: tint() }, 9); }
      b.lot(rng.chance(0.5) ? YARD : COMMUTER, 0, -s * 24, 8, 1, 7, 9, 0.55); break;
    }
    case 'houses': for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      const hx = -25 + i * 25, hz = -18 + j * 36; if (!rng.chance(r.cover)) { b.prop('tree', hx, hz, rng.range(0, 6), rng.range(1, 1.5)); continue; }
      const [, look] = kind(); b.add('house', hx, hz, 2, 2, 2, 6, 3.6, 5.6, { look, tint: tint(), mask: (_ix, iy, iz) => iy === 0 || iz === (j ? 1 : 0) }); if (rng.chance(0.75)) b.car(rng.weighted(COMMUTER), hx + 9.5, hz, 0); b.prop('tree', hx - 9, hz + (j ? 10 : -10), rng.range(0, 6), rng.range(0.8, 1.3)); if (rng.chance(0.6)) b.prop('mailbox', hx + 6, hz + (j ? 14 : -14));
    } break;
    case 'trees': { const n = Math.round(6 + r.cover * 26); for (let i = 0; i < n; i++) b.prop('tree', rng.range(-I, I), rng.range(-I, I), rng.range(0, 6), rng.range(0.9, 1.7)); for (let i = 0; i < 3; i++) b.prop('bench', rng.range(-28, 28), rng.range(-28, 28), rng.range(0, 6)); break; }
    case 'bare': break;
  }
}

/** What people put along the water, on whatever is dry of a ',' block: a car park, a row of sheds, or a promenade. */
function quay(b: Builder, col: number, row: number): void {
  const rng = b.luck(col + 1, row + 1), [x, z] = b.centre(col, row), dry: [number, number][] = [], all = (dx: number, dz: number, m: number) => [[0, 0], [8, 8], [8, -8], [-8, 8], [-8, -8]].every(([u, v]) => !b.wet(x + dx + u, z + dz + v, m)); b.at(x, z);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const dx = -25.5 + i * 17, dz = -25.5 + j * 17; if (all(dx, dz, 7)) dry.push([dx, dz]); }
  const what = b.def.traffic.mix.rv && b.def.light === 'desert' ? 2 : rng.next() < 0.45 ? 0 : rng.chance(0.55) ? 1 : 2;
  const free = (cx: number, cz: number, w: number) => { for (let i = -2; i <= 2; i++) for (const dz of [-12, 0, 12]) { const [px, pz] = b.to(cx + (i * w) / 4, cz + dz); if (b.taken(px, pz, 7)) return false; } return true; };
  if (what === 1 && b.structures.length < 285) for (const j of [0, 2]) { const row_ = dry.filter(([, dz]) => Math.abs(dz + 25.5 - j * 17) < 1), below = dry.filter(([, dz]) => Math.abs(dz + 25.5 - (j + 1) * 17) < 1); if (row_.length > 2 && below.length > 2) { const x0 = Math.max(row_[0][0], below[0][0]) - 8, x1 = Math.min(row_[row_.length - 1][0], below[below.length - 1][0]) + 8; if (x1 - x0 > 32 && b.cells < 16_800 && free((x0 + x1) / 2, -17 + j * 17, x1 - x0)) b.bldg('warehouse', (x0 + x1) / 2, -17 + j * 17, x1 - x0, 24, rng.range(8, 12), {}, 9); } }
  for (const [dx, dz] of dry) if (what === 2) { for (let k = 0; k < 2; k++) b.prop(b.place.palms ? 'palm' : 'tree', dx + rng.range(-7, 7), dz + rng.range(-7, 7), rng.range(0, 6), rng.range(0.9, 1.5)); if (rng.chance(0.3)) b.prop(rng.chance(0.6) ? 'bench' : 'umbrella', dx + rng.range(-6, 6), dz + rng.range(-6, 6), rng.range(0, 6)); } else b.lot(what ? YARD : COMMUTER, dx, dz, what ? 2 : 5, what ? 1 : 2, what ? 7 : 3.1, 8, what ? 0.35 : 0.42);
}

export function* generate(p: Place, land: LandField): Generator<void, PlaceLayout, void> {
  const b = new Builder(p, land), d = p.def, g = b.grid; let work = 0;
  p.dress(b); yield;
  for (const k of d.kits) { KITS[k.kit]!(b, k); yield; }
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
    const recipe = d.legend[b.letter(c, r)]; if (!recipe || b.claimed.has(c + g.cols * r)) continue; fill(b, recipe, c, r); if (++work % 14 === 0) yield;
  }
  yield; decks(b); yield;
  // streets: queues where it hurts, moving traffic on the lines that carry on somewhere
  const hot = b.zones.filter((z) => z.heat >= 0.55), busy = (x: number, z: number) => { let m = 0; for (const h of hot) { const ex = x - h.x, ez = z - h.z, q = 1 - Math.sqrt(ex * ex + ez * ez) / (h.r + 170); if (q > m) m = q; } return Math.min(1, m * 1.6); };
  const queued = new Set<string>(); for (const [axis, i, from, to, full] of p.queues) { queued.add(`${axis}:${i}`); const o = axis === 0 ? g.x0 : g.z0, line = (axis === 0 ? g.z0 : g.x0) + i * 96; for (let k = from; k <= to; k++) if (streetsOf(b).some((s) => s.axis === axis && s.i === i && s.lo <= o + k * 96 + 1 && s.hi >= o + (k + 1) * 96 - 1)) { b.luck(500 + axis * 40 + i, k); queue(b, axis, line, o + k * 96, full); } }
  const moves = (axis: 0 | 2, i: number) => { const f = p.flow[axis]; return f === 'all' ? !queued.has(`${axis}:${i}`) : f.includes(i); };
  for (const [a, i, from, to] of p.queues) if (a === 0) for (const [e, j, up, down] of p.queues) if (e === 2 && j >= from && j <= to + 1 && i >= up && i <= down + 1 && !moves(0, i) && !moves(2, j)) { b.luck(600 + i, j); gridlock(b, g.x0 + j * 96, g.z0 + i * 96); }
  yield;
  for (const s of streetsOf(b)) {
    if (!moves(s.axis, s.i)) continue; if (s.hi - s.lo < 190) continue;
    // ends that lead nowhere: down a ramp, out of sight
    const o = s.axis === 0 ? g.x0 : g.z0, end = o + (s.axis === 0 ? g.cols : g.rows) * 96; for (const e of [s.lo, s.hi]) if (e > o - 90 && e < end + 90) b.tunnels.push(e === s.lo ? { axis: s.axis, line: s.line, lo: e - 10, hi: e + 26 } : { axis: s.axis, line: s.line, lo: e - 26, hi: e + 10 });
    b.luck(400 + s.axis * 40 + s.i, Math.round(s.lo)); let near = 0; for (let q = s.lo + 48; q < s.hi; q += 96) near = Math.max(near, busy(s.axis === 0 ? q : s.line, s.axis === 0 ? s.line : q)); lanes(b, s, d.traffic.density * (0.1 + 0.24 * near));
  }
  yield; for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) if (b.letter(c, r) === ',' && !b.claimed.has(c + g.cols * r)) quay(b, c, r);
  yield; yield* furnish(b, busy); yield;
  // the eight signs: always these, always there
  const w = p.signs, a = d.medals[2], line = (h: number): [number, number, number] => { const k = h / 0.78, r = (w.course * PI) / 180, s = dsin(r), c = dcos(r); return [-s * k, h, c * k]; };
  b.sign('approach', 'fuel', line(880), '+50% FUEL', 0.5); b.sign('approach', 'cash', line(480), 'DEDUCTIBLE WAIVED', Math.round(a * 0.01));
  b.sign('crash', 'cash', w.cash[0], 'PETTY CASH', Math.round(a * 0.025)); b.sign('crash', 'cash', w.cash[1], 'NOT SO PETTY CASH', Math.round(a * 0.05)); b.sign('crash', 'x2', w.x2, 'X2', 2); b.sign('crash', 'x4', w.x4, 'X4', 4);
  b.sign('crash', 'heartbreaker', w.heartbreaker, 'HEARTBREAKER', 0.5); b.sign('crash', 'crashbreaker', w.crashbreaker, 'CRASHBREAKER', 1);
  return b.layout();
}
