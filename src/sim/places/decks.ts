/** Roads that need something under them: elevated ones, low bridges over canals and rivers, and big ones that hang from cables. All made from def.roads. */
import type { RoadUse } from '../../types.ts';
import type { Builder, Opts } from './builder.ts';
import { jam } from './streets.ts';

/** Local axes along the road: `along` is measured on the axis of the road, whatever that is. */
function piece(b: Builder, r: RoadUse, from: number, to: number, y: number, o: Opts): void {
  const n = Math.max(1, Math.round((to - from) / 14)), s = (to - from) / n, m = (from + to) / 2, w = r.width / 2;
  if (r.axis === 0) b.add('deck', m, r.line, n, 1, 2, s, 3, w, { y, ...o }); else b.add('deck', r.line, m, 2, 1, n, w, 3, s, { y, ...o });
}
/** Everything that is not allowed into the tunnels queues on the bridges. */
const HEAVY = (b: Builder) => b.traffic.map(([t, w]) => [t, t === 'tanker' ? w + 9 : t === 'bus' || t === 'semi' ? w * 2 : w] as const);
/** Where the ground along a line is wet, a little longer at both ends. */
function gaps(b: Builder, r: RoadUse): [number, number][] {
  const out: [number, number][] = []; let from = NaN;
  for (let p = r.lo; p <= r.hi; p += 4) { const wet = r.axis === 0 ? b.wet(p, r.line, 7) : b.wet(r.line, p, 7); if (wet && from !== from) from = p; if ((!wet || p + 4 > r.hi) && from === from) { out.push([Math.max(r.lo, from - 4), Math.min(r.hi, p + 4)]); from = NaN; } }
  return out;
}
type Put = (style: 'brick' | 'crane' | 'concrete', at: number, off: number, nAlong: number, ny: number, nAcross: number, sAlong: number, sy: number, sAcross: number, o: Opts) => void;
/** add() with the road's own axes. */
const along = (b: Builder, r: RoadUse): Put => (style, at, off, nAlong, ny, nAcross, sAlong, sy, sAcross, o) => { const f = o.mask; if (r.axis === 0) b.add(style, at, r.line + off, nAlong, ny, nAcross, sAlong, sy, sAcross, o); else b.add(style, r.line + off, at, nAcross, ny, nAlong, sAcross, sy, sAlong, { ...o, mask: f && ((ix, iy, iz) => f(iz, iy, ix)) }); };
/** A high road vanishes into a block of masonry at each end, and so does the street that leads up to it. */
function anchor(b: Builder, r: RoadUse, name: string): void {
  b.tunnels.push({ axis: r.axis, line: r.line, lo: r.lo - 2, hi: r.lo + 38 }, { axis: r.axis, line: r.line, lo: r.hi - 38, hi: r.hi + 2 });
  for (const e of [r.lo + 20, r.hi - 20]) along(b, r)('brick', e, 0, 4, 1 + Math.round((r.y + 9) / 8), 3, 9, 8, (r.width + 2) / 3, { name: `${name}, Anchorage`, note: 'Holding everything together', tint: [0.46, 0.4, 0.33], worth: 1.3 });
}
function hanging(b: Builder, r: RoadUse): void {
  const name = r.name ?? 'Suspension Bridge', put = along(b, r), wet = gaps(b, { ...r, lo: r.lo + 30, hi: r.hi - 30 }), [a, z] = wet.length ? [wet[0][0], wet[wet.length - 1][1]] : [r.lo + 80, r.hi - 80], span = z - a, p1 = a + span * 0.12, p2 = z - span * 0.12, rise = Math.max(30, span * 0.2);
  anchor(b, r, name); const lo = r.lo + 16, hi = r.hi - 16;
  const n = Math.max(1, Math.round((r.hi - r.lo - 76) / 126)), L = (r.hi - r.lo - 76) / n; for (let i = 0; i < n; i++) piece(b, r, r.lo + 38 + i * L, r.lo + 38 + (i + 1) * L, r.y - 3, { name, note: i === 0 ? 'For sale. As is.' : undefined, hero: i === n >> 1, worth: 1.4 });
  const H = r.y + rise + 6, ny = Math.round((H + 3) / 7.4), deckLevel = Math.floor((r.y + 3) / ((H + 3) / ny));
  for (const p of [p1, p2]) put('concrete', p, 0, 1, ny, 5, 9, (H + 3) / ny, (r.width + 18) / 5, { name: `${name}, Tower`, note: 'Load-bearing postcard', look: 'pylon', y: -3, tint: [0.52, 0.45, 0.36], hp: 1.3, worth: 2, hero: p === p1, mask: (_a, iy, ic) => ic === 0 || ic === 4 || (iy >= deckLevel + 3 && iy < ny) || iy < deckLevel - 1 });
  // cables: columns of cells between the road and the curve, so the mask is the curve
  const bays = (from: number, to: number, height: (q: number) => number) => { const k = Math.max(2, Math.round((to - from) / 14)), s = (to - from) / k; for (const side of [-1, 1]) put('crane', (from + to) / 2, side * (r.width / 2 + 1.5), k, 4, 1, s, rise / 4, 1.4, { name: 'Suspension Cable', note: 'Was load-bearing', look: 'cable', y: r.y, tint: [0.3, 0.32, 0.33], cell: 400_000, hp: 0.35, mask: (i, iy) => iy < Math.max(1, Math.ceil(height((i + 0.5) / k) * 4 - 0.2)) }); };
  bays(p1 + 5, p2 - 5, (q) => 0.12 + 0.88 * (2 * q - 1) * (2 * q - 1)); if (p1 - 5 - (r.lo + 38) > 24) bays(r.lo + 38, p1 - 5, (q) => q * q * 0.9 + 0.1 * q); if (r.hi - 38 - (p2 + 5) > 24) bays(p2 + 5, r.hi - 38, (q) => (1 - q) * (1 - q) * 0.9 + 0.1 * (1 - q));
  b.luck(610 + r.axis, Math.round(r.line)); jam(b, r, lo, hi, HEAVY(b));
}

export function decks(b: Builder): void {
  b.at(0, 0);
  for (const r of b.def.roads) {
    b.luck(600 + r.axis, Math.round(r.line + r.lo));
    if (r.kind === 'elevated') {
      const g = b.grid, o = r.axis === 0 ? g.x0 : g.z0, inside = r.lo > o && r.hi < o + (r.axis === 0 ? g.cols : g.rows) * 96, q = inside ? 38 : 0, n = Math.max(1, Math.round((r.hi - r.lo - 2 * q) / 140)), L = (r.hi - r.lo - 2 * q) / n; if (inside) anchor(b, r, r.name ?? 'Elevated Road');
      for (let i = 0; i < n; i++) piece(b, r, r.lo + q + i * L, r.lo + q + (i + 1) * L, r.y - 3, { name: r.name ?? 'Elevated Freeway', note: b.place.decks?.[r.name ?? '']?.note ?? (inside ? 'Toll: everything' : 'Under construction since 1987'), hero: i === n >> 1, worth: inside ? 1.6 : 1 });
      jam(b, r, r.lo + (inside ? 16 : 8), r.hi - (inside ? 16 : 8), b.place.decks?.[r.name ?? '']?.traffic ?? (inside ? HEAVY(b) : b.traffic));
    } else if (r.kind === 'bridge') { if (r.y >= 8) hanging(b, r); else for (const [a, z] of gaps(b, r)) piece(b, r, a, z, -3, { name: r.name ?? 'Bridge', note: 'Bridge out' }); }
  }
}
