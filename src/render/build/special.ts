/** Structures that are not houses: tanks, columns, cranes, ships, stands, decks, bridges, towers, domes, silos, aircraft. Built from the parts of tools/build/special.py, cell by cell, so that they break where they are hit. */
import type { StructureDef, Vec3 } from '../../types.ts';
import { MODE } from './glsl.ts';
import { SHOPS } from './signs.ts';
import { d0, d1, d2, dice } from './styles.ts';
import { containerTint, colour, type Extra, has, local, pack, type Pen } from './town.ts';

type Q4 = readonly [number, number, number, number]; type P3 = readonly [number, number, number];
/** What a structure may need to know beyond itself. dims: the grid the shader bends ships and roofs by. */
export interface Around { all: readonly StructureDef[]; dims(nx: number, ny: number, nz: number): void }
const HALF = Math.PI / 2, WHITE = pack(0.70, 0.70, 0.67), mul = (c: Vec3, k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k], mix = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** Shortest turn that takes +y to d. */
const aim = (x: number, y: number, z: number): Q4 => { const l = Math.hypot(x, y, z) || 1, w = 1 + y / l; if (w < 1e-4) return [1, 0, 0, 0]; const k = 1 / Math.sqrt(2 * w); return [(z / l) * k, 0, (-x / l) * k, w * k]; };
/** A straight member from a to b; `name` is a model that is 1 m high. */
const strut = (p: Pen, name: string, cell: number, a: P3, b: P3, t: number, e: Extra = {}, t2 = t): void => p.part(name, cell, a[0], a[1], a[2], t, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), t2, { ...e, q: aim(b[0] - a[0], b[1] - a[1], b[2] - a[2]) });
/** The same for models centred on their middle (boxes, pipes). */
const bar = (p: Pen, name: string, cell: number, a: P3, b: P3, t: number, e: Extra = {}, t2 = t): void => p.part(name, cell, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, t, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), t2, { ...e, q: aim(b[0] - a[0], b[1] - a[1], b[2] - a[2]) });
const cellOf = (s: StructureDef, x: number, y: number, z: number): number => s.cell0 + local(s, x, y, z);
const each = (s: StructureDef, f: (ix: number, iy: number, iz: number, cell: number, x: number, y: number, z: number) => void): void => { for (let iy = 0; iy < s.ny; iy++) for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) if (has(s, ix, iy, iz)) f(ix, iy, iz, cellOf(s, ix, iy, iz), (ix + 0.5 - s.nx / 2) * s.sx, iy * s.sy, (iz + 0.5 - s.nz / 2) * s.sz); };

function tank(p: Pen): void {
  const { s } = p.b, c = s.cell0, w = s.sx * 0.97, h = s.sy - 0.9, k = dice(s.id, s.seed, 3), yaw = d0(k) * 6.28;
  if (s.look === 'sphere' || Math.abs(s.sy - s.sx) < 0.01) {
    const free = s.y > 5, wood = s.tint[0] > s.tint[2] * 1.6, d = wood || free ? w : Math.min(w, s.sy * 0.9), cy = wood || free ? s.sy * 0.5 : s.sy - d / 2 - 0.2, tint = colour(wood ? mul(s.tint, 0.8) : free ? [0.46, 0.48, 0.51] : mix(s.tint, [0.72, 0.72, 0.69], 0.5)); p.part(wood ? 'sphere_timber' : free ? 'sphere_metal' : 'sphere_plate', c, 0, cy, 0, d, wood ? s.sy : d, d, { tint });
    if (!free && !wood) { p.part('sphere_legs', c, 0, 0, 0, d, cy / 0.5, d, { tint: WHITE }); p.part('drum_metal', c, 0, cy, 0, d * 1.03, 0.5, d * 1.03, { tint: WHITE, group: 1 }); p.part('tank_rail', c, 0, cy + d * 0.5 - 15.1, 0, d * 0.14 / 10, 1, d * 0.14 / 10, { group: 2 }); } else if (free) { p.part('drum_metal', c, 0, cy, 0, d * 1.012, 3, d * 1.012, { tint: pack(0.03, 0.04, 0.05) }); for (const k of [-1.7, 1.7]) p.part('drum_metal', c, 0, cy + k, 0, d * 1.035, 0.4, d * 1.035, { tint }); // a gallery with a view all round
    } else if (wood) for (let i = 0; i < 12; i++) bar(p, 'box_timber', c, [Math.sin(i * 0.5236) * w * 0.33, 0, Math.cos(i * 0.5236) * w * 0.33], [Math.sin(i * 0.5236 + 0.3) * w * 0.42, s.sy * 0.22, Math.cos(i * 0.5236 + 0.3) * w * 0.42], 0.5, { tint }); return;
  }
  const paint = colour(d1(k) < 0.7 ? mix(s.tint, [0.72, 0.71, 0.66], 0.75) : mul(s.tint, 0.8)), e = { yaw, tint: paint }; p.part('drum_concrete', c, 0, 0.2, 0, w * 1.05, 0.44, w * 1.05, { tint: pack(0.36, 0.35, 0.33) }); p.part('tank_shell', c, 0, 0.4, 0, w, h, w, e); p.part('tank_top', c, 0, 0.4, 0, w, h, w, e); p.part('tank_ring', c, 0, 0.4, 0, w, h, w, { ...e, group: 1 });
  p.part('tank_stair', c, 0, 0.4, 0, w / 20, h / 15, w / 20, { yaw, group: 1 }); p.part('tank_rail', c, 0, 0.4 + h - 15, 0, w / 20, 1, w / 20, { yaw, group: 1 }); p.part('tank_pipes', c, 0, 0, w / 2 - 10, 1, 1, 1, { tint: paint, group: 1 }); p.part('vents', c, w * 0.12, 0.4 + h * 1.02, -w * 0.1, 1, 1, 1, { group: 2 });
}
function column(p: Pen): void {
  const { s } = p.b, tint = colour(mix(s.tint, [0.66, 0.67, 0.66], 0.6)), slim = Math.min(1.1, s.sx / 6), yaw = d0(dice(s.id, 1, 1)) * 6.28; let top = 0; for (let iy = 0; iy < s.ny; iy++) if (has(s, 0, iy, 0)) top = iy;
  for (let iy = 0; iy <= top; iy++) { const c = cellOf(s, 0, iy, 0), y = iy * s.sy, k = iy > top - 2 ? 0.78 : 1; p.part('col_seg', c, 0, y, 0, slim * k, s.sy / 8, slim * k, { yaw, tint }); p.part('col_deck', c, 0, y, 0, slim * k, s.sy / 8, slim * k, { yaw: yaw + (iy & 1 ? 0 : 2.4), group: 1 }); }
  p.part('col_top', cellOf(s, 0, top, 0), 0, (top + 1) * s.sy - 8, 0, slim * 0.78, 1, slim * 0.78, { yaw, tint }); p.part('drum_concrete', s.cell0, 0, 0.3, 0, 5, 0.6, 5, { tint: pack(0.36, 0.35, 0.33) }); p.part('tank_pipes', s.cell0, 0, 0, 1.9 - 10, 1, 1, 1, { tint, yaw: 0, group: 1 });
}
/** Container crane: legs and portal over the quay, boom over the water, house and counterweight behind. */
function gantry(p: Pen, w: Around): void {
  const { s } = p.b, ax = s.nx === 2, h = dice(s.id, 4, 4), tint = colour(mix(s.tint, d0(h) < 0.5 ? [0.04, 0.12, 0.28] : [0.50, 0.07, 0.04], 0.85)), H = s.sy, at = Math.min(5, s.ny - 2), kx = (ax ? s.sz : s.sx) / 7, kz = (ax ? s.sx : s.sz) / 9;
  let to = 1, best = 1e9; for (const o of w.all) if (o.style === 'ship' || o.style === 'container') { const d = Math.hypot(o.x - s.x, o.z - s.z) * (o.style === 'ship' ? 0.4 : 1); if (d < best) { best = d; to = Math.sign(ax ? o.x - s.x : o.z - s.z) * (o.style === 'ship' ? 1 : -1) || 1; } } // the water is where the ship is, or where the stacks are not
  const yaw = (ax ? HALF : 0) + (to < 0 ? Math.PI : 0), c = (y: number, side: number): number => { const k = (side > 0) === (to > 0) ? 1 : 0, iy = Math.min(s.ny - 1, y); return ax ? cellOf(s, k, iy, 0) : cellOf(s, 0, iy, k); }, S = Math.sin(yaw), C = Math.cos(yaw), put = (n: string, cell: number, y: number, z: number, a: number, hh: number, b: number, e: Extra = {}): void => p.part(n, cell, S * z, y, C * z, a, hh, b, { tint, ...e, yaw: yaw + (e.yaw ?? 0) });
  for (const z of [-1, 1]) { for (let y = 0; y <= at; y++) put('gc_leg', c(y, z), y * H, z * 7.5 * kz, kx, H / 8, 1); put('gc_foot', c(0, z), 0, z * 7.5 * kz, kx, 1, 1); for (const y of [3, at]) put('gc_portal', c(y, z), y * H, 0, kx, H / 8, kz, { yaw: z > 0 ? Math.PI : 0 }); }
  const y = (at + 1) * H - 1.4, t = 14 + d1(h) * 16; put('gc_boom', c(at, 1), y, 0, 1, 1, 1); put('gc_back', c(at, -1), y, 0, 1, 1, 1); put('gc_apex', c(s.ny - 1, 1), (s.ny - 1) * H, 0, 1, 1, 1); put('gc_trolley', c(at, 1), y - 0.6, t, 1, 1, 1); if (d2(h) < 0.6) put('box_corrugated', c(at, 1), y - 15.5, t, 2.44, 2.6, 12.2, { tint: containerTint(s.id) });
}
function wheel(p: Pen): void {
  const { s } = p.b, cx = (s.nx - 1) / 2, cy = Math.round((s.ny - 1) / 2 + 0.01) , R = 4.95 * s.sx, Y = (cy + 0.5) * s.sy, N = 40, white = colour(mix(s.tint, [0.72, 0.73, 0.74], 0.5)), hub = cellOf(s, cx, cy, 0);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, x = Math.sin(a) * R, y = Math.cos(a) * R; let c = hub, best = 1e9; for (let iy = 0; iy < s.ny; iy++) for (let ix = 0; ix < s.nx; ix++) { if (!has(s, ix, iy, 0)) continue; const d = Math.hypot((ix - cx) * s.sx - x, (iy - cy) * s.sy - y); if (d < best) { best = d; c = cellOf(s, ix, iy, 0); } }
    p.part('wheel_rim', c, x, Y + y, 0, (Math.PI * 2 * R) / N * 1.03, 1, 1, { q: [0, 0, -Math.sin(a / 2), Math.cos(a / 2)], tint: white }); for (const z of [-0.6, 0.6]) strut(p, 'spoke', c, [0, Y, z * 2.6], [x * 0.96, Y + y * 0.96, z], 0.14, { tint: white, group: 1 }); p.part('wheel_cabin', c, Math.sin(a) * (R + 2), Y + Math.cos(a) * (R + 2), 0, 1, 1, 1, { tint: colour(([[0.62, 0.05, 0.05], [0.7, 0.42, 0.03], [0.05, 0.28, 0.14], [0.05, 0.16, 0.42]] as Vec3[])[i & 3]) });
  }
  p.part('drum_metal', hub, 0, Y, 0, 5, 11, 5, { q: [Math.SQRT1_2, 0, 0, Math.SQRT1_2], tint: white }); for (const sx of [-1, 1]) for (const z of [-5.2, 5.2]) for (let k = 0; k < cy; k++) { const a = k / cy, b = (k + 1) / cy, c = cellOf(s, cx, k, 0); bar(p, 'pipe_plate', c, [sx * 24 * (1 - a), Y * a, z * (1.5 - 0.5 * a)], [sx * 24 * (1 - b), Y * b, z * (1.5 - 0.5 * b)], 1.8, { tint: white }); }
  each(s, (_x, iy, _z, c, x) => { if (iy === 0) p.part('box_concrete', c, x, 0.8, 0, s.sx, 1.6, 14, { tint: pack(0.36, 0.35, 0.33) }); });
}
/** Riveted iron on splayed legs. The mask gives steps; the curve goes smoothly through them. */
function lattice(p: Pen): void {
  const { s } = p.b, cx = (s.nx - 1) / 2, cz = (s.nz - 1) / 2, red = s.tint[0] > 2.2 * s.tint[1], iron = colour(mul(s.tint, 0.62)), WARN = pack(0.60, 0.59, 0.56), band = (y: number): number => (red && Math.floor(y / 44) % 2 ? WARN : iron), R: number[] = [], one: boolean[] = []; for (let iy = 0; iy < s.ny; iy++) { let r = 0; for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) if (has(s, ix, iy, iz)) r = Math.max(r, Math.abs(ix - cx), Math.abs(iz - cz)); R.push(r + 0.5); one.push(r < 0.75); }
  let H = Array.from({ length: s.ny + 1 }, (_, i) => (i === 0 ? R[0] * 1.06 : i === s.ny ? R[s.ny - 1] * (one[s.ny - 1] ? 0.3 : 0.7) : (R[i - 1] + R[i]) / 2)); for (let k = 0; k < 3; k++) H = H.map((v, i) => (i === 0 || i === s.ny ? v : (H[i - 1] + 2 * v + H[i + 1]) / 4));
  each(s, (ix, iy, iz, c, _x, y) => {
    const a = H[iy] / R[iy], b = H[iy + 1] / R[iy], X = (ix - cx) * s.sx, Z = (iz - cz) * s.sz, k = (a + b) / 2; p.part('lattice', c, X * a, y, Z * a, s.sx * k, Math.hypot(s.sy, X * (b - a), Z * (b - a)), s.sz * k, { q: aim(X * (b - a), s.sy, Z * (b - a)), tint: band(y), group: iy > 12 ? 1 : 0 });
    if (iy + 1 < s.ny && R[iy + 1] < R[iy] - 0.4 && !one[iy]) p.part('lat_deck', c, X * b * 1.05, y + s.sy, Z * b * 1.05, s.sx * b * 1.06, 8, s.sz * b * 1.06, { tint: red ? WARN : iron });
  });
  // each arch hangs from the lowest cell over its middle, where the legs have met: when that goes, it goes
  const crown = (f: number): number => { for (let iy = 0; iy < s.ny; iy++) { const r = Math.round(R[iy] - 0.5), ix = Math.round(cx) + (f === 0 ? r : f === 1 ? -r : 0), iz = Math.round(cz) + (f === 2 ? r : f === 3 ? -r : 0); if (has(s, ix, iy, iz)) return cellOf(s, ix, iy, iz); } return s.cell0; };
  if (cx >= 2) for (let f = 0; f < 4; f++) { const w = (R[0] - 2) * 2 * s.sx; p.part('lat_arch', crown(f), (f === 0 ? 1 : f === 1 ? -1 : 0) * H[1] * s.sx * 0.93, 0, (f === 2 ? 1 : f === 3 ? -1 : 0) * H[1] * s.sz * 0.93, w * 1.2, s.sy * 2.6, 24, { yaw: f < 2 ? HALF : 0, tint: iron }); }
  let top = s.ny - 1; while (top > 0 && !has(s, Math.floor(cx), top, Math.floor(cz))) top--; const c = cellOf(s, Math.floor(cx), top, Math.floor(cz)); if (one[top]) { p.part('mast', c, 0, (top + 1) * s.sy, 0, 1.4, 1.6, 1.4, {}); p.part('box_beacon', c, 0, (top + 1) * s.sy + 16, 0, 0.5, 0.7, 0.5, { tint: pack(1, 0.06, 0.03) }); p.part('panels', c, 0, (top + 0.4) * s.sy, 0, 2.2, 1.6, 2.2, { group: 1 }); }
}
/** Anything that floats. Bow towards local -x (or -z when it is longer that way). */
function ship(p: Pen, w: Around): void {
  const { s } = p.b, ax = s.nx * s.sx >= s.nz * s.sz, N = ax ? s.nx : s.nz, M = ax ? s.nz : s.nx, L = ax ? s.sx : s.sz, B = ax ? s.sz : s.sx, base = ax ? 0 : -HALF, V = s.ny, seed = dice(s.id, s.seed, 9);
  const ok = (u: number, y: number, v: number): boolean => (ax ? has(s, u, y, v) : has(s, s.nx - 1 - v, y, u)), cell = (u: number, y: number, v: number): number => (ax ? cellOf(s, u, y, v) : cellOf(s, s.nx - 1 - v, y, u)), part = (n: string, c: number, u: number, y: number, v: number, a: number, h: number, b: number, e: Extra = {}): void => p.part(n, c, ax ? u : -v, y, ax ? v : u, a, h, b, { ...e, yaw: base + (e.yaw ?? 0) });
  let hull = 0; for (let y = 0; y < V; y++) { let n = 0; for (let u = 0; u < N; u++) for (let v = 0; v < M; v++) if (ok(u, y, v)) n++; if (n < N * M * 0.72) break; hull++; } if (s.y > 5) hull = 0; w.dims(N, V, M); const X = (u: number): number => (u + 0.5 - N / 2) * L, Z = (v: number): number => (v + 0.5 - M / 2) * B, navy = s.look === 'navy' || M === 5 || s.y > 5, cargo = /container/i.test(s.name), carrier = M === 5 && V === 3, tint = s.tint, paint = colour(navy ? mul(tint, 0.62) : cargo ? ([[0.03, 0.07, 0.16], [0.05, 0.12, 0.09], [0.16, 0.03, 0.025]] as Vec3[])[seed % 3] : mul(tint, 0.8)), house = navy ? colour(mul(tint, 0.70)) : /restaurant|boat/i.test(s.name) ? colour(mul(tint, 0.9)) : WHITE;
  if (hull === 1 && V === 1 && N > 8) { submarine(p, part, cell, X, N, M, L, s.sy, B); return; }
  const form = N <= 5 ? 2 : N === 9 && M === 3 && V === 3 ? 1 : M === 5 ? 3 : 0, deck = navy ? pack(0.16, 0.17, 0.18) : /cruise|ferry|restaurant|boat/i.test(s.name) ? pack(0.30, 0.20, 0.12) : pack(0.20, 0.075, 0.05);
  for (let y = 0; y < hull; y++) for (let u = 0; u < N; u++) for (let v = 0; v < M; v++) {
    if (!ok(u, y, v)) continue; const c = cell(u, y, v), e = { mode: MODE.hull, extra: u | (v << 5), seed: y | (hull << 4) | (form << 8), tint: paint }, H = y * s.sy, put = (n: string, g = 0, x: Extra = {}): void => part(n, c, X(u), H, Z(v), L, s.sy, B, { ...e, group: g, ...x });
    for (const [side, q] of [[v === 0 || !ok(u, y, v - 1), 'l'], [v === M - 1 || !ok(u, y, v + 1), 'r']] as const) if (side) { put(`hull_${y ? 'up' : 'low'}_${q}`); put('hull_in_' + q, 1); if (y === hull - 1 && !carrier) part((u < N * 0.22 && form !== 2 ? 'hull_bulwark_' : 'hull_rail_') + q, c, X(u), hull * s.sy, Z(v), L, 1.15, B, { ...e, group: 1, seed: 0 | (1 << 4) | (form << 8), tint: u < N * 0.22 ? paint : WHITE }); }
    if (u === 0 || u === N - 1) put('hull_stern'); if (y > 0 && !ok(u, y - 1, v)) put('hull_floor'); if (!ok(u, y + 1, v) || y === hull - 1) put('hull_deck_' + (carrier ? 'road' : deck === pack(0.30, 0.20, 0.12) ? 'wood' : 'steel'), 0, { tint: carrier ? pack(0.075, 0.078, 0.082) : deck });
    if (y !== hull - 1 || ok(u, y + 1, v)) continue; const top = hull * s.sy, h = dice(c, 2, s.seed);
    if (cargo && u > 0 && u < N - 2) for (let k = 0; k < 3; k++) { const n = u < 2 ? 2 : 3 + ((h >> (k * 3)) & 1); for (let i = 0; i < n; i++) if (i === n - 1 || (v === 0 && k === 0) || (v === M - 1 && k === 2)) part('box_corrugated', c, X(u), top + 0.7 + i * 2.62 + 1.3, Z(v) + (k - 1) * 2.36, 2.3, 2.58, L * 0.95, { yaw: HALF, tint: containerTint(c * 16 + k * 4 + i) }); }
    else if (carrier) { if (v === 2 && u % 2 === 0) part('box_plaster', c, X(u), top + 0.03, Z(v), L * 1.1, 0.04, 0.5, { tint: WHITE, group: 1 }); if (v === 0 && u > 4) part('box_plaster', c, X(u), top + 0.03, Z(v) - B * 0.38, L, 0.04, 0.22, { tint: pack(0.6, 0.38, 0.03), group: 1 }); }
    else if (v === M >> 1 && u === 1) part('winch', c, X(u), top, Z(v), 1, 1, 1, { group: 1 }); else if (navy && v === 0 && u === Math.round(N * 0.17)) part('navygun', c, X(u), top, 0, 1, 1, 1, { tint: paint }); else if (form === 0 && !navy && N > 12 && v === M >> 1 && u === Math.round(N * 0.25)) part('deckcrane', c, X(u), top, 0, 1, 1, 1, { tint: pack(0.6, 0.38, 0.03), yaw: 0.4 });
  }
  if ((navy || carrier) && hull) for (let u = 1; u < N; u++) for (const sg of [-1, 1]) { // scuttles, boats, launchers, what hangs under the edge of a flight deck
    const v = sg > 0 ? M - 1 : 0, y = hull - 1, c = cell(u, y, v), top = hull * s.sy, h = (y + 0.55) / hull, z = sg * (M * B / 2) * (0.86 + 0.14 * h); if (!ok(u, y, v)) continue; const flat = u > N * 0.3 || form === 3;
    if (flat && !carrier) for (const k of [-0.3, 0.1]) part('box_glass', c, X(u) + k * L, top - s.sy * 0.42, z, 0.55, 0.55, 0.16, { group: 1 });
    if (carrier && u > 2 && u % 5 < 3) { part('box_plate', c, X(u), top - 1.5, sg * (M * B / 2 + 1.1), L, 2.6, 2.6, { tint: paint }); part('box_net', c, X(u), top - 0.1, sg * (M * B / 2 + 2.4), L, 0.9, 0.1, { group: 2 }); } if (carrier && u % 7 === 5) part('box_concrete', c, X(u), top - s.sy * 0.75, z + sg * 0.1, L * 1.4, s.sy * 0.75, 0.5, { tint: pack(0.03, 0.032, 0.035) });
    if (!carrier && u === N - 5 && !ok(u, hull, v)) part('box_louvre', c, X(u), top + 1.3, sg * M * B * 0.27, 5.2, 2.2, 2.4, { tint: paint, yaw: sg * 0.35 }); if (!carrier && (u === N - 7 || u === Math.round(N * 0.45))) part('lifeboat', c, X(u), top + 0.5, sg * (M * B / 2 - 0.6), 0.8, 0.8, 0.8, { yaw: sg < 0 ? Math.PI : 0, group: 1 });
  }
  if (navy && !carrier && hull && s.y < 5 && !ok(N - 2, hull, 0)) { const c = cell(N - 2, hull - 1, 0), k = Math.min(M * B * 0.42, L * 1.2) / 5; part('helipad_ring', c, X(N - 2) - L * 0.2, hull * s.sy + 0.05, 0, k, 1, k, { group: 1 }); }
  if (form === 2 && V === 1 && hull) for (let u = 0; u < N; u++) for (let v = 0; v < M; v++) { // a working barge: rubbing strake, tyres, racks of mortars and crates of what goes into them
    const c = cell(u, 0, v), h = dice(c, 5, s.seed), top = s.sy, sg = v ? 1 : -1, z = sg * (M * B / 2 + 0.12), black = pack(0.025, 0.025, 0.026); if (v === 0 || v === M - 1) { part('box_timber', c, X(u), top - 0.35, z, L, 0.5, 0.3, { tint: pack(0.10, 0.07, 0.05) }); part('box_plaster', c, X(u), top - 1.1, z - sg * 0.1, L, 0.35, 0.06, { tint: WHITE, group: 1 }); for (const k of [-0.33, 0, 0.33]) p.part('drum_metal', c, ax ? X(u) + k * L : -z, top - 1.5, ax ? z : X(u) + k * L, 1.25, 0.45, 1.25, { q: ax ? [Math.SQRT1_2, 0, 0, Math.SQRT1_2] : [0, 0, Math.SQRT1_2, Math.SQRT1_2], tint: black, group: 1 }); }
    for (let i = 0; i < 6; i++) { const x = X(u) + ((i % 3) - 1) * L * 0.3, zz = Z(v) + (i < 3 ? -1 : 1) * B * 0.2; if ((h >> i) & 1) { part('box_timber', c, x, top + 0.55, zz, 2.2, 1.1, 1.5, { tint: pack(0.24, 0.17, 0.10) }); for (let k = 0; k < 4; k++) part('pipe_steel', c, x + (k - 1.5) * 0.5, top + 1.3, zz, 0.3, 1.5, 0.3, { tint: black, group: 1 }); } else if ((h >> (i + 7)) & 1) part('box_corrugated', c, x, top + 1.3, zz, 2.44, 2.6, 5.0, { yaw: HALF, tint: containerTint(c + i) }); }
  }
  // deck houses, funnel, masts, boats
  let top = -1, tu = 0, tv = 0, aft = 0; for (let y = hull; y < V; y++) for (let u = 0; u < N; u++) for (let v = 0; v < M; v++) {
    if (!ok(u, y, v)) continue; const c = cell(u, y, v), H = y * s.sy, last = y === V - 1 || (!ok(u, y + 1, v)), sides: [number, number, number, number, number][] = [[1, 0, HALF, L / 2, B], [-1, 0, -HALF, L / 2, B], [0, 1, 0, B / 2, L], [0, -1, Math.PI, B / 2, L]]; if (y > top) { top = y; tu = u; tv = v; } if (y === hull) aft = Math.max(aft, u);
    for (const [du, dv, yaw, out, wide] of sides) { if (ok(u + du, y, v + dv)) continue; part(last && du < 0 && !navy ? 'sup_bridge' : navy ? 'sup_plain' : 'sup_wall', c, X(u) + du * out, H, Z(v) + dv * out, wide, s.sy, navy ? s.sy : 1, { yaw, tint: house }); if (last && navy) part('sup_bridge', c, X(u) + du * (out - 0.6), H + s.sy, Z(v) + dv * (out - 0.6), wide - 0.8, 2.6, 2, { yaw, tint: house }); }
    if (last) part('sup_roof', c, X(u), H + (navy ? 2.6 : 0), Z(v), L, s.sy, B, { tint: navy ? deck : house });
  }
  if (top < 0) return; const tc = cell(tu, top, tv), y = (top + 1) * s.sy + (navy ? 2.6 : 0); part('shipmast', tc, X(tu), y, 0, 1, 1, 1, { tint: house }); part('radome', tc, X(tu) + 2.6, y, 2.2, 1, 1, 1, { group: 1 });
  if (hull) { const c = ((): number => { for (let v = 0; v < M; v++) for (let q = V - 1; q >= hull; q--) if (ok(aft, q, v)) return cell(aft, q, v); return tc; })(); let q = V - 1; while (q > hull && !ok(aft, q, M >> 1)) q--; if (s.sy > 4.5) part('funnel', c, X(aft) + 0.5, (q + 1) * s.sy - (navy ? 1 : 0), 0, navy ? 0.8 : 1, navy ? 0.7 : 0.9, 1, { tint: navy ? house : colour(mul(tint, 0.7)) }); if (!navy && N > 10) for (const v of [-1, 1]) part('lifeboat', c, X(aft) - L * 0.6, hull * s.sy + 2.4, v * (M * B / 2 + 0.3), 1, 1, 1, { yaw: v < 0 ? Math.PI : 0, group: 1 }); }
}
type Part = (n: string, c: number, u: number, y: number, v: number, a: number, h: number, b: number, e?: Extra) => void;
/** Mostly below the surface, as intended: the back of a long black tube, a sail, a rudder. */
function submarine(p: Pen, part: Part, cell: (u: number, y: number, v: number) => number, X: (u: number) => number, N: number, M: number, L: number, H: number, B: number): void {
  const tint = colour(p.b.s.tint), W = M * B; for (let u = 0; u < N; u++) { const c = cell(Math.min(Math.max(u, 0), N - 1), 0, 0), e = u === 0 || u === N - 1, k = e ? 0.72 : 1; if (e) part('ball', c, X(u) + (u ? -L / 2 : L / 2), H * 0.18, 0, L * 2.1, H * 1.12, W * 0.86, { tint }); else part('pipe_plate', c, X(u), H * 0.18, 0, W * 0.86 * k, L * 1.01, H * 1.12 * k, { q: [0, 0, Math.SQRT1_2, Math.SQRT1_2], tint }); }
  const c = cell(Math.round(N * 0.36), 0, 0); part('box_plate', c, X(Math.round(N * 0.36)), H * 0.7 + 2.4, 0, 9, 5.4, 2.1, { tint }); part('pipe_steel', c, X(Math.round(N * 0.36)) - 1, H * 0.7 + 6.2, 0.2, 0.3, 3, 0.3, { tint, group: 1 }); part('box_plate', c, X(Math.round(N * 0.36)) - 1, H * 0.7 + 3, 0, 2, 0.3, 8, { tint }); part('box_plate', cell(N - 1, 0, 0), X(N - 1) + 2, H * 0.5 + 1.4, 0, 2.6, 4.2, 0.4, { tint });
}
function stand(p: Pen): void {
  const { s } = p.b, seats = colour(mul(([[0.42, 0.05, 0.05], [0.05, 0.14, 0.40], [0.05, 0.14, 0.40], [0.50, 0.50, 0.48]] as Vec3[])[(s.id >> 1) & 3], 0.9)), k: [number, number, number] = [s.sx / 8.9, s.sy / 7.2, s.sz / 8];
  for (let i = 0; i < 2; i++) {
    const h = i ? 'b' : 'a', c = (y: number, z: number): number => cellOf(s, i, y, z), put = (n: string, cell: number, group = 0, e: Extra = {}): void => p.part(`${n}_${h}`, cell, 0, 0, 0, ...k, { tint: seats, group, ...e });
    put('st_low', c(0, 0)); put('st_low_n', c(0, 0), 2); put('st_lip', c(1, 0), 0, { extra: 8 + ((s.id * 2 + i) % 8) }); put('st_out0', c(0, 1)); put('st_up0', c(1, 1)); put('st_up0_n', c(1, 1), 2); put('st_out1', c(1, 1)); put('st_up1', c(2, 1)); put('st_up1_n', c(2, 1), 2); put('st_out2', c(2, 1)); put('st_roof_in', c(2, 0)); put('st_roof_out', c(2, 1)); put('st_truss', c(2, 1)); put('st_lights', c(2, 0), 1);
  }
}
function deck(p: Pen, w: Around): void {
  const { s } = p.b, ax = s.nz === 2 && (s.nx !== 2 || s.sx > s.sz), N = ax ? s.nx : s.nz, L = ax ? s.sx : s.sz, W = ax ? s.sz : s.sx, hangs = w.all.some((o) => o.look === 'pylon' && o.name.startsWith(s.name)), low = s.y < 0, grey = pack(0.36, 0.35, 0.33), steel = colour(hangs ? mul(s.tint[1] > 0.3 ? s.tint : [0.16, 0.24, 0.30], 0.7) : [0.10, 0.20, 0.34]), blue = /blue/i.test(s.name), base = ax ? 0 : -HALF, K = s.sy / 3;
  const at = (n: string, c: number, u: number, y: number, v: number, a: number, h: number, b: number, e: Extra = {}): void => p.part(n, c, ax ? u : -v, y, ax ? v : u, a, h, b, { ...e, yaw: base + (e.yaw ?? 0) });
  for (let u = 0; u < N; u++) {
    for (let v = 0; v < 2; v++) {
      const c = ax ? cellOf(s, u, 0, v) : cellOf(s, 1 - v, 0, u), U = (u + 0.5 - N / 2) * L, yaw = v ? 0 : Math.PI, sg = v ? 1 : -1; at('deck_slab', c, U, 0, 0, L, K, W, { yaw, tint: pack(0.066, 0.066, 0.07) }); at('deck_paint', c, U, 0, 0, L, K, W, { yaw, group: 1 }); at('deck_barrier', c, U, 0, sg * (W - 0.12), L, K, 1, { yaw }); if (s.y > 6) at('deck_rail', c, U, 0, sg * (W - 0.12), L, K, 1, { yaw, group: 1, tint: blue ? pack(0.03, 0.10, 0.28) : pack(0.42, 0.43, 0.44) });
      if (hangs || blue) at('deck_truss', c, U, 0, sg * (W - 0.5), L, 1, 1, { yaw, tint: blue ? pack(0.03, 0.10, 0.28) : steel }); at(low ? 'deck_beam' : hangs || blue ? 'deck_girder' : 'deck_beam', c, U, 0, 0, L, K, W, { yaw, tint: steel });
    }
    if (hangs || u % 2 || (low && N < 3)) continue; const U = (u + 0.5 - N / 2) * L, c = ax ? cellOf(s, u, 0, 0) : cellOf(s, 0, 0, u), down = -s.y - (low ? 5 : 4), y1 = blue ? -3.6 : 0; if (low) { at('box_concrete', c, U, (down + 1.4) / 2, 0, 1.6, 1.4 - down, W * 1.7, { tint: grey }); continue; }
    at('pier_head', c, U, y1 + 0.3, 0, 1.2, 1, W * 0.92, {}); const h = y1 - 0.55 - down, tall = s.y > 16; if (tall) for (const v of [-0.55, 0.55]) at('box_concrete', c, U, down + h / 2, v * W, 2.2, h, 2.6, { tint: grey }); else at('pier_shaft', c, U, down, 0, 2.3, h, 2.9, {}); if (tall) at('box_concrete', c, U, down + h * 0.55, 0, 1.6, 2.0, W * 1.1, { tint: grey }); else at('pier_foot', c, U, -s.y, 0, 1, 1, 1, { group: 1 });
  }
}
/** Towers of a suspension bridge: ashlar, corner piers, pointed arches over the roadway. */
function pylon(p: Pen): void {
  const { s } = p.b, ax = s.nx === 5, C = ax ? s.sx : s.sz, D = ax ? s.sz : s.sx, stone = colour(mul(s.tint, 0.85)), pale = colour(mul(s.tint, 1.0)), base = ax ? 0 : HALF, H = s.sy, ok = (i: number, y: number): boolean => (ax ? has(s, i, y, 0) : has(s, 0, y, i));
  for (let y = 0; y < s.ny; y++) for (let i = 0; i < 5; i++) {
    if (!ok(i, y)) continue; const c = ax ? cellOf(s, i, y, 0) : cellOf(s, 0, y, i), leg = i === 0 || i === 4, X = (i - 2) * C, k = 1 - 0.18 * (y / s.ny), at = (n: string, x: number, yy: number, z: number, a: number, h: number, b: number, e: Extra = {}): void => p.part(n, c, ax ? x : z, yy, ax ? z : -x, a, h, b, { tint: stone, ...e, yaw: base + (e.yaw ?? 0) });
    if (leg) { at('box_ashlar', X, (y + 0.5) * H, 0, C * 0.96, H, D * k); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) at('box_stone', X + a * C * 0.46, (y + 0.5) * H, b * D * k * 0.5, 1.1, H, 1.1, { tint: pale }); if (y % 3 === 2 || y === s.ny - 1) at('box_stone', X, (y + 1) * H - 0.3, 0, C * 1.12, 0.6, D * k + 1.0, { tint: pale }); }
    else if (y > 1 && !ok(i, y - 1)) at(`arch3_${ax ? i - 1 : 3 - i}`, X, y * H, 0, C * 1.02, H, D * k * 0.9); else at('box_ashlar', X, (y + 0.5) * H, 0, C * 1.02, H, D * k * 0.86); if (y === s.ny - 1) at('box_stone', X, s.ny * H + 0.4, 0, C * 1.06, 1.3, D * k + 1.8, { tint: pale });
  }
}
/** Main cable and hangers: one cell of the mask is one bay. The curve is the one the layout cut the mask by (places/decks.ts). */
function cable(p: Pen): void {
  const { s } = p.b, ax = s.nx >= s.nz, N = ax ? s.nx : s.nz, L = ax ? s.sx : s.sz, rise = s.ny * s.sy, ok = (u: number, y: number): boolean => (ax ? has(s, u, y, 0) : has(s, 0, y, u)), n = (u: number): number => { let k = 0; while (k < s.ny && ok(u, k)) k++; return k; }, a = n(0), z = n(N - 1), f = a > 2 && z > 2 ? (q: number) => 0.12 + 0.88 * (2 * q - 1) ** 2 : z >= a ? (q: number) => q * q * 0.9 + 0.1 * q : (q: number) => (1 - q) ** 2 * 0.9 + 0.1 * (1 - q), tint = colour(mul(s.tint, 0.8)), at = (u: number, y: number): P3 => (ax ? [u, y, 0] : [0, y, u]);
  for (let u = 0; u < N; u++) { const c = ax ? cellOf(s, u, Math.max(0, n(u) - 1), 0) : cellOf(s, 0, Math.max(0, n(u) - 1), u), x0 = (u - N / 2) * L; for (let k = 0; k < 3; k++) { const q0 = (u + k / 3) / N, q1 = (u + (k + 1) / 3) / N, a0 = at(x0 + (k / 3) * L, f(q0) * rise + 1), a1 = at(x0 + ((k + 1) / 3) * L, f(q1) * rise + 1); bar(p, 'pipe_steel', c, a0, a1, 0.62, { tint }); strut(p, 'hanger', ax ? cellOf(s, u, 0, 0) : cellOf(s, 0, 0, u), at(a0[ax ? 0 : 2], -3), a0, 0.09, { tint, group: 1 }); } }
}
function containers(p: Pen): void {
  const { s } = p.b, home = s.ny === 3 && s.nx > 1, duck = s.cells === 1, ax = s.sx > s.sz * 1.5, wide = ax ? s.sz : s.sx, L = ax ? s.sx : s.sz, n = home || wide < 4 ? 1 : 2, w = wide / n, base = ax ? HALF : 0;
  each(s, (ix, iy, iz, c, x, y, z) => { for (let k = 0; k < n; k++) { const tint = home || duck ? colour(mul(s.tint, 0.62)) : containerTint(c * 4 + k), o = (k + 0.5 - n / 2) * w, X = ax ? x : x + o, Z = ax ? z + o : z, sw = home ? s.sx * 0.96 : 2.44; p.part('box_corrugated', c, X, y + s.sy * 0.497, Z, sw, s.sy * 0.99, L * 0.985, { tint, yaw: base }); p.part('cont_detail', c, X, y, Z, sw / 2.44, s.sy / 2.62, L / 12.4, { tint, group: 2, yaw: base + ((ix + iy + iz) & 1 ? Math.PI : 0) }); if (home) for (const f of [-1, 1]) p.part('box_glass', c, X, y + s.sy * 0.55, Z + f * L * 0.493, s.sx * 0.6, s.sy * 0.3, 0.1, { group: 1 }); } });
}
/** Boards on posts, walls of adverts, tall signs on the front of a house. */
function billboard(p: Pen): void {
  const { s } = p.b, ax = s.nx * s.sx >= s.nz * s.sz * 1.01, NU = ax ? s.nx : s.nz, w = ax ? s.sx : s.sz, D = ax ? s.sz : s.sx, tall = NU * w < s.ny * s.sy * 0.5, wall = s.y > 1, foot = !wall && s.ny > 2 ? 1 : 0, seed = dice(s.id, s.seed, 6), rows = Math.max(1, Math.round((NU * w) / 2 / s.sy)), at = (n: string, c: number, u: number, y: number, v: number, a: number, h: number, b: number, e: Extra = {}): void => p.part(n, c, ax ? u : v, y, ax ? v : -u, a, h, b, { ...e, yaw: (ax ? 0 : HALF) + (e.yaw ?? 0) });
  for (let y = 0; y < s.ny; y++) for (let u = 0; u < NU; u++) {
    const iu = ax ? u : s.nz - 1 - u; if (!(ax ? has(s, iu, y, 0) : has(s, 0, y, iu))) continue; const c = ax ? cellOf(s, iu, y, 0) : cellOf(s, 0, y, iu), U = (u + 0.5 - NU / 2) * w, Y = y * s.sy; if (y < foot) { at('box_steel', c, U, Y + s.sy / 2, 0, 0.7, s.sy, 0.7, { tint: pack(0.12, 0.125, 0.13) }); at('box_concrete', c, U, 0.25, 0, 1.6, 0.5, 1.6, { tint: pack(0.36, 0.35, 0.33) }); continue; }
    const v = y - foot, H = s.ny - foot, block = Math.floor(v / rows), n = Math.min(rows, H - block * rows), id = (seed + block) & 7; at('box_metal', c, U, Y + s.sy / 2, 0, w, s.sy, D * 0.8, { tint: pack(0.05, 0.052, 0.056) });
    for (const f of [1, -1]) { const uu = f > 0 ? u : NU - 1 - u; if (tall) at('sign_face', c, U, Y + s.sy / 2, f * (D * 0.4 + 0.03), w * 0.94, s.sy, 1, { yaw: f > 0 ? 0 : Math.PI, mode: MODE.part, extra: seed % SHOPS.length, seed: (s.ny - 1 - y) | (s.ny << 8) | (1 << 12), tint: colour(mul(s.tint, 0.8)) }); else at('ad_face', c, U, Y + s.sy / 2, f * (D * 0.4 + 0.03), w * 0.995, s.sy * 0.995, 1, { yaw: f > 0 ? 0 : Math.PI, mode: MODE.part, extra: 8 + id, seed: uu | ((v % rows) << 4) | (NU << 8) | (n << 12) }); if (y === foot && !tall && !wall) at('bb_walk', c, U, Y, f * D * 0.42, w, 1, 1, { yaw: f > 0 ? 0 : Math.PI, group: 1 }); }
  }
}
function canopy(p: Pen): void {
  const { s } = p.b, c0 = s.cell0;
  if (/pole/i.test(s.name)) { p.part('poletrafo', c0, 0, 0, 0, 1, s.sy / 8, 1); return; } if (s.explosive?.kind === 'transformer' || /transformer/i.test(s.name)) { p.part('trafo', c0, 0, 0, 0, s.sx / 7, s.sy / 6, s.sz / 7, { tint: colour(mul(s.tint, 0.75)) }); return; }
  const tint = colour(mul(s.tint, 0.75)), gas = s.explosive?.kind === 'gas';
  each(s, (ix, iy, iz, c, x, y, z) => { p.part('gas_top', c, x, y, z, s.sx, s.sy, s.sz); if (gas) p.part('gas_pump', c, x, y, z, 1, 1, 1, { tint }); else for (const k of [-1, 1]) p.part('box_metal', c, x + k * s.sx * 0.36, y + s.sy * 0.41, z, 0.3, s.sy * 0.82, 0.3, { tint: WHITE }); for (const [dx, dz, yaw, o, w] of [[1, 0, HALF, s.sx / 2, s.sz], [-1, 0, -HALF, s.sx / 2, s.sz], [0, 1, 0, s.sz / 2, s.sx], [0, -1, Math.PI, s.sz / 2, s.sx]] as const) if (!has(s, ix + dx, iy, iz + dz)) p.part('gas_edge', c, x + dx * o, y, z + dz * o, w, s.sy, 1, { yaw, tint }); });
}
function jet(p: Pen): void { const { s } = p.b, tint = colour(mul(s.tint, 0.85)), c = (x: number, z: number): number => cellOf(s, x, 0, z), e = { tint }; p.part('jet_nose', c(0, 1), 0, 0, 0, 1, 1, 1, e); p.part('jet_cockpit', c(0, 1), 0, 0, 0, 1, 1, 1, e); p.part('jet_mid', c(1, 1), 0, 0, 0, 1, 1, 1, e); p.part('jet_tail', c(2, 1), 0, 0, 0, 1, 1, 1, e); p.part('jet_fins', c(2, 1), 0, 0, 0, 1, 1, 1, e); p.part('jet_wing_l', c(1, 0), 0, 0, 0, 1, 1, 1, e); p.part('jet_wing_r', c(1, 2), 0, 0, 0, 1, 1, 1, e); }
function saucer(p: Pen): void { const { s } = p.b, tint = pack(0.50, 0.51, 0.52), arms = [[1, 2], [2, 1], [1, 0], [0, 1]]; for (let k = 0; k < 4; k++) p.part(`saucer_${k}`, cellOf(s, arms[k][0], 0, arms[k][1]), 0, 0, 0, 1, 1, 1, { tint }); p.part('saucer_core', cellOf(s, 1, 0, 1), 0, 0, 0, 1, 1, 1, { tint }); p.part('saucer_lamps', cellOf(s, 1, 0, 1), 0, 0, 0, 1, 1, 1, { group: 1 }); }
/** Barrel roof over the whole footprint, axis along x, one strip per cell. */
function vault(p: Pen, y: number, rise: number, kind: string, tint: number, inset = 0, turn = false): void {
  const { s } = p.b; for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) { let iy = s.ny - 1; while (iy >= 0 && !has(s, ix, iy, iz)) iy--; if (iy < 0) continue; const c = cellOf(s, ix, iy, iz), x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, n = turn ? s.nx : s.nz, full = turn ? s.sx : s.sz, w = full - (inset * 2) / n, k = w / full, d = turn ? s.sz : s.sx, e = { mode: MODE.vault, extra: turn ? ix : iz, seed: n, tint, yaw: turn ? HALF : 0 }, X = turn ? x * k : x, Z = turn ? z : z * k; p.part('vault_' + kind, c, X, y, Z, d, rise, w, e); p.part('vault_rib', c, turn ? X : X - d / 2, y, turn ? Z + d / 2 : Z, d, rise, w, { ...e, group: 1 }); }
}
function hangar(p: Pen): void {
  const { s } = p.b, W = s.nz * s.sz, L = s.nx * s.sx, H = s.ny * s.sy, wall = H * 0.36, rise = H - wall, tint = colour(mul(s.tint, 0.72)), pale = colour(mul(s.tint, 0.9)); vault(p, wall, rise, 'metal', tint);
  for (let ix = 0; ix < s.nx; ix++) for (const z of [0, s.nz - 1]) p.part('hangar_door', cellOf(s, ix, 0, z), (ix + 0.5 - s.nx / 2) * s.sx, 0, (z ? 1 : -1) * W / 2, s.sx, wall, 1, { yaw: z ? 0 : Math.PI, tint });
  for (let iz = 0; iz < s.nz; iz++) { const z = (iz + 0.5 - s.nz / 2) * s.sz, e = { mode: MODE.vault, extra: iz, seed: s.nz, tint }, front = cellOf(s, 0, s.ny - 1, iz), back = cellOf(s, s.nx - 1, s.ny - 1, iz); p.part('vault_end_a_corrugated', front, -L / 2 + s.sx / 2 + 0.3, wall, z, s.sx, rise, s.sz, e); p.part('vault_end_b_corrugated', back, L / 2 - s.sx / 2 - 0.3, wall, z, s.sx, rise, s.sz, e); p.part('hangar_door', cellOf(s, s.nx - 1, 0, iz), L / 2 - 0.3, 0, z, s.sz, wall, 1, { yaw: HALF, tint }); const mid = iz >= s.nz / 2 - 1 && iz < s.nz / 2 + 1; if (!mid) p.part('hangar_door', cellOf(s, 0, 0, iz), -L / 2 - 0.1 - (iz & 1) * 0.4, 0, z, s.sz, wall * 1.02, 1, { yaw: -HALF, tint: pale }); }
  p.part('box_concrete', s.cell0, 0, 0.04, 0, L, 0.1, W, { tint: pack(0.30, 0.29, 0.28) });
}
function bunker(p: Pen): void {
  const { s } = p.b, L = s.nx * s.sx, W = s.nz * s.sz, H = s.ny * s.sy, earth = pack(0.20, 0.15, 0.09); vault(p, 0, H, 'earth', earth); for (let iz = 0; iz < s.nz; iz++) { const z = (iz + 0.5 - s.nz / 2) * s.sz, e = { mode: MODE.vault, extra: iz, seed: s.nz, tint: earth }; p.part('vault_end_b_concrete', cellOf(s, s.nx - 1, 0, iz), L / 2 - s.sx / 2, 0, z, s.sx, H, s.sz, e); p.part('vault_end_a_concrete', cellOf(s, 0, 0, iz), -L / 2 + s.sx / 2, 0, z, s.sx, H, s.sz, e); p.part('box_concrete', cellOf(s, 0, 0, iz), -L / 2 - 0.3, H * 0.36, z * 1.08, 0.9, H * 0.72, s.sz * 1.08, { tint: pack(0.36, 0.35, 0.33) }); }
  p.part('blastdoor', cellOf(s, 0, 0, 0), -L / 2 - 0.8, 0, 0, 1, H / 7, 1, { yaw: -HALF, tint: pack(0.20, 0.21, 0.19) }); p.part('vents', cellOf(s, 1, 0, 0), 0, H * 0.96, 0, 1.4, 1.2, 1.4, { group: 1 });
}
function watchtower(p: Pen): void {
  const { s } = p.b, top = s.ny - 1, tint = colour(mul(s.tint, 0.8)), w = s.sx * 0.62; for (let y = 0; y < top; y++) { const c = cellOf(s, 0, y, 0); p.part('box_concrete', c, 0, (y + 0.5) * s.sy, 0, w, s.sy, w, { tint }); for (let f = 0; f < 4; f++) { const a = f * HALF; p.part('box_glass', c, Math.sin(a) * w / 2, (y + 0.55) * s.sy, Math.cos(a) * w / 2, f & 1 ? 0.1 : 0.9, s.sy * 0.55, f & 1 ? 0.9 : 0.1, { group: 1 }); } p.part('box_stone', c, 0, (y + 1) * s.sy - 0.12, 0, w + 0.3, 0.24, w + 0.3, { tint, group: 1 }); }
  const c = cellOf(s, 0, top, 0), y = top * s.sy; p.part('cab', c, 0, y, 0, 1, s.sy / 5.4, 1, { tint }); p.part('mast', c, 0.4, y + s.sy, 0.4, 0.8, 0.7, 0.8, { group: 0 }); p.part('dishes', c, -0.6, y + s.sy, -0.4, 0.8, 0.8, 0.8, { group: 1 }); p.part('box_beacon', c, 0.4, y + s.sy + 7.1, 0.4, 0.3, 0.4, 0.3, { tint: pack(1, 0.06, 0.03) }); p.part('tank_rail', c, 0, y - 14.75, 0, 0.44, 1, 0.44, { group: 1 });
}
function monument(p: Pen): void {
  const { s } = p.b, stone = colour(mul(s.tint, 0.85)), pale = colour(mul(s.tint, 0.95)), hole: number[] = []; for (let ix = 0; ix < s.nx; ix++) if (!has(s, ix, 0, 0)) hole.push(ix); const W = s.nx * s.sx, D = s.nz * s.sz;
  each(s, (ix, iy, iz, c, x, y, z) => {
    const k = hole.indexOf(ix); if (k >= 0 && !has(s, ix, iy - 1, iz) && hole.length === 2) p.part(`arch2_${k}`, c, x, y, z, s.sx, s.sy, s.sz, { tint: stone }); else p.part('box_ashlar', c, x, y + s.sy / 2, z, s.sx, s.sy, s.sz, { tint: stone });
    for (const [f, dz] of [[iz === s.nz - 1, 1], [iz === 0, -1]] as const) if (f && k < 0) { const e = { yaw: dz > 0 ? 0 : Math.PI, tint: pale }; if (iy === 2 || iy === 0) p.part('relief_panel', c, x, y, z + dz * s.sz / 2, s.sx * 0.94, s.sy, 2.2, { ...e, group: 1 }); if (iy === s.ny - 1) p.part('relief_panel', c, x, y + 1.6, z + dz * s.sz / 2, s.sx * 0.9, s.sy * 0.62, 2, { ...e, group: 1 }); }
  });
  for (const [y, o, h] of [[4, 1.6, 0.9], [s.ny - 1, 2.6, 1.2], [s.ny, 1.8, 1.4]] as const) for (let ix = 0; ix < s.nx; ix++) for (const z of [-1, 1]) { const iz = z < 0 ? 0 : s.nz - 1, Y = Math.min(s.ny - 1, y); if (!has(s, ix, Y, iz)) continue; p.part('box_stone', cellOf(s, ix, Y, iz), (ix + 0.5 - s.nx / 2) * s.sx * (1 + o / W), y * s.sy, z * (D / 2 + o / 4), s.sx * (1 + o / W) + 0.01, h, o / 2 + 0.8, { tint: pale }); }
  for (const x of [-1, 1]) for (let iz = 0; iz < s.nz; iz++) for (const [y, o, h] of [[4, 1.6, 0.9], [s.ny - 1, 2.6, 1.2], [s.ny, 1.8, 1.4]] as const) p.part('box_stone', cellOf(s, x < 0 ? 0 : s.nx - 1, Math.min(s.ny - 1, y), iz), x * (W / 2 + o / 4), y * s.sy, (iz + 0.5 - s.nz / 2) * s.sz * (1 + o / D), o / 2 + 0.8, h, s.sz * (1 + o / D), { tint: pale });
}
function statue(p: Pen): void { const { s } = p.b, tint = colour(mul(s.tint, 0.85)), k = (s.ny * s.sy) / 47, c = (y: number): number => cellOf(s, 0, Math.min(s.ny - 1, Math.floor(y / s.sy)), 0); for (let i = 0; i < 5; i++) p.part(`statue_${i}`, c((i * 6.6 + 1) * k), 0, 0, 0, k, k, k, { tint }); p.part('statue_head', c(35 * k), 0, 0, 0, k, k, k, { tint }); p.part('statue_crown', c(36 * k), 0, 0, 0, k, k, k, { tint }); p.part('statue_arm', c(33 * k), 0, 0, 0, k, k, k, { tint }); p.part('statue_shawl', c(28 * k), 0, 0, 0, k, k, k, { tint }); }
function cooling(p: Pen): void {
  const { s } = p.b, W = s.nx * s.sx * 0.99, H = s.ny * s.sy, tint = colour(mix(mul(s.tint, 0.8), [0.42, 0.40, 0.37], 0.6)), ring = [[1, 2], [2, 2], [2, 1], [2, 0], [1, 0], [0, 0], [0, 1], [0, 2]];
  for (let iy = 0; iy < s.ny; iy++) for (let k = 0; k < 8; k++) { const c = cellOf(s, ring[k][0], iy, ring[k][1]), e = { yaw: (k * Math.PI) / 4, tint, mode: MODE.cooling }; p.part(`cool_${Math.min(7, Math.floor((iy * 8) / s.ny))}`, c, 0, 0, 0, W, H, W, e); if (iy === s.ny - 1) p.part('cool_rim', c, 0, 0, 0, W, H, W, e); if (iy === 0) p.part('cool_legs', c, 0, 0, 0, W / 27, (H * 0.069) / 4.2, W / 27, { yaw: e.yaw, tint }); }
}
function dome(p: Pen): void { const { s } = p.b, k: [number, number, number] = [(s.nx * s.sx) / 22, (s.ny * s.sy) / 20.4, (s.nz * s.sz) / 22], tint = colour(mix(s.tint, [0.62, 0.61, 0.57], 0.6)); for (let q = 0; q < 4; q++) { const [ix, iz] = [[1, 1], [1, 0], [0, 0], [0, 1]][q], yaw = q * HALF; p.part('dome_low', cellOf(s, ix, 0, iz), 0, 0, 0, ...k, { yaw, tint }); p.part('dome_top', cellOf(s, ix, 1, iz), 0, 0, 0, ...k, { yaw, tint }); } p.part('dome_cap', cellOf(s, 1, 1, 1), 0, 0, 0, ...k, { group: 0 }); }
function silo(p: Pen): void { const { s } = p.b, k = s.sx / 14, tint = pack(0.52, 0.53, 0.53); for (let y = 0; y < s.ny; y++) { const c = s.cell0 + y; p.part('silo_seg', c, 0, y * s.sy, 0, k, s.sy / 7, k, { tint }); p.part('silo_leg', c, 0, y * s.sy, 0, k, s.sy / 7, k, { yaw: 0.6 }); } const c = s.cell0 + s.ny - 1, y = s.ny * s.sy; p.part('silo_top', c, 0, y, 0, k, 1, k, { tint }); p.part('silo_head', c, 0, y, 0, k, 1, k, { yaw: 0.6 }); p.part('drum_concrete', s.cell0, 0, 0.3, 0, s.sx * 1.02, 0.7, s.sx * 1.02, { tint: pack(0.36, 0.35, 0.33) }); }
function chimney(p: Pen): void { const { s } = p.b, w = s.sx * 0.94, tint = colour(mul(s.tint, 0.62)); for (let y = 0; y < s.ny; y++) { const k = w * 0.95 ** y; p.part('stack_seg', s.cell0 + y, 0, y * s.sy, 0, k, s.sy, k, { tint }); } p.part('tank_rail', s.cell0 + s.ny - 1, 0, s.ny * s.sy - 16, 0, (w * 0.95 ** s.ny) / 19, 1, (w * 0.95 ** s.ny) / 19, { group: 2 }); }
function pyramid(p: Pen): void { const { s } = p.b, W = s.nx * s.sx, H = s.ny * s.sy, side = [[1, 0, 2], [2, 0, 1], [1, 0, 0], [0, 0, 1]]; for (let f = 0; f < 4; f++) p.part('pyramid', cellOf(s, side[f][0], 0, side[f][2]), 0, 0, 0, W, H, W, { yaw: f * HALF }); p.part('box_stone', cellOf(s, 1, 0, 1), 0, 0.2, 0, W + 1.4, 0.5, W + 1.4, { tint: pack(0.42, 0.40, 0.36) }); }
/** Needle of a skyscraper: the cells the mask leaves alone at the top. */
export function needle(p: Pen): void {
  const { s, tip } = p.b, tint = pack(0.42, 0.43, 0.44), w = Math.min(s.sx, s.sz) * 0.8, last = tip.length - 1; tip.forEach(([ix, iy, iz], i) => {
    const c = cellOf(s, ix, iy, iz), x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, k = w * 0.8 ** i, y = iy * s.sy; p.part('needle', c, x, y, z, k, s.sy, k, { tint, yaw: 0.39 }); p.part('drum_metal', c, x, y + 0.3, z, k * 1.24, 0.6, k * 1.24, { tint: pack(0.30, 0.31, 0.32) });
    for (let f = 0; f < 4; f++) bar(p, 'box_metal', c, [x + Math.sin(f * HALF) * k * 0.56, y, z + Math.cos(f * HALF) * k * 0.56], [x + Math.sin(f * HALF) * k * 0.45, y + s.sy, z + Math.cos(f * HALF) * k * 0.45], 0.32, { tint, group: 1 }); if (i === last) { p.part('mast', c, x, y + s.sy, z, 0.9, 1.5, 0.9); p.part('box_beacon', c, x, y + s.sy + 15.2, z, 0.5, 0.6, 0.5, { tint: pack(1, 0.06, 0.03) }); }
  });
}
/** Glass houses and market halls: a barrel of glass over the glass walls, along the longer side. */
export function vaulted(p: Pen): void {
  const { s, look } = p.b, turn = s.nz * s.sz > s.nx * s.sx * 1.2, W = turn ? s.nx * s.sx : s.nz * s.sz, L = turn ? s.nz * s.sz : s.nx * s.sx, rise = Math.min(6, W * 0.26), y = s.ny * s.sy + 0.5, tint = colour(look.frame); vault(p, y, rise, 'glass', tint, 0.3, turn);
  const n = turn ? s.nx : s.nz, d = turn ? s.sz : s.sx, w = turn ? s.sx : s.sz, iy = s.ny - 1; for (let i = 0; i < n; i++) for (const e of [-1, 1]) { const u = e * (L / 2 - d / 2), v = (i + 0.5 - n / 2) * w, c = turn ? cellOf(s, i, iy, e > 0 ? 0 : s.nz - 1) : cellOf(s, e > 0 ? s.nx - 1 : 0, iy, i); p.part(`vault_end_${e > 0 ? 'b' : 'a'}_glass`, c, turn ? v : u, y, turn ? -u : v, d, rise, w, { mode: MODE.vault, extra: i, seed: n, tint, yaw: turn ? HALF : 0 }); }
}

export function special(p: Pen, w: Around): void {
  const { s } = p.b; w.dims(s.nx, s.ny, s.nz);
  switch (s.look) { case 'navy': return ship(p, w); case 'watchtower': return watchtower(p); case 'lattice': return lattice(p); case 'pylon': return pylon(p); case 'cable': return cable(p); case 'statue': return statue(p); case 'jet': return jet(p); case 'saucer': return saucer(p); case 'bunker': return bunker(p); case 'sphere': return tank(p); case 'monument': return monument(p); case 'hangar': return hangar(p); default: }
  switch (s.style) {
    case 'tank': return tank(p); case 'ship': return ship(p, w); case 'stadium': return stand(p); case 'deck': return deck(p, w); case 'container': return containers(p); case 'billboard': return billboard(p); case 'canopy': return canopy(p); case 'cooling': return cooling(p); case 'dome': return dome(p); case 'silo': return silo(p); case 'brick': return chimney(p); case 'greenhouse': return pyramid(p);
    case 'crane': return s.nx > 8 && s.nz === 1 ? wheel(p) : s.nx === 1 && s.nz === 1 ? column(p) : s.nx + s.nz === 3 ? gantry(p, w) : lattice(p);
    default: each(s, (_x, _y, _z, c, x, y, z) => p.part('box_concrete', c, x, y + s.sy / 2, z, s.sx, s.sy, s.sz, { tint: colour(mul(s.tint, 0.72)) }));
  }
}
