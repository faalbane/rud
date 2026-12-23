/** What can be wrong with a place. Used by scripts/map.ts and tests/places.test.ts. */
import { LIMITS } from '../src/config.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
import type { PlaceLayout, StructureDef } from '../src/types.ts';
import { shoreAt } from '../src/sim/places/land.ts';

type Box2 = { x: number; z: number; c: number; s: number; w: number; d: number };
const boxOf = (s: StructureDef): Box2 => ({ x: s.x, z: s.z, c: Math.cos(s.yaw), s: Math.sin(s.yaw), w: (s.nx * s.sx) / 2, d: (s.nz * s.sz) / 2 });
/** Two turned rectangles overlap by more than `slack` metres (separating axes). */
function meet(a: Box2, b: Box2, slack: number): boolean {
  for (const q of [a, b]) for (const [ax, az] of [[q.c, -q.s], [q.s, q.c]]) { const r = (p: Box2) => p.w * Math.abs(p.c * ax - p.s * az) + p.d * Math.abs(p.s * ax + p.c * az); if (Math.abs((a.x - b.x) * ax + (a.z - b.z) * az) > r(a) + r(b) - slack) return false; }
  return true;
}
/** Cell by cell, for things with holes: does a solid cell of `a` reach into a solid cell of `b`? */
function pierce(a: StructureDef, b: StructureDef): boolean {
  const ca = Math.cos(a.yaw), sa = Math.sin(a.yaw), cb = Math.cos(b.yaw), sb = Math.sin(b.yaw);
  for (let k = 0; k < a.cells; k++) { if (a.mask && !a.mask[k]) continue; const ix = k % a.nx, iz = Math.floor(k / a.nx) % a.nz, iy = Math.floor(k / (a.nx * a.nz));
    for (const [u, v, w] of [[0, 0, 0], [0.42, 0.42, 0.42], [-0.42, 0.42, -0.42], [0.42, -0.42, -0.42], [-0.42, -0.42, 0.42]]) {
      const lx = (ix + 0.5 + u - a.nx / 2) * a.sx, ly = a.y + (iy + 0.5 + v) * a.sy, lz = (iz + 0.5 + w - a.nz / 2) * a.sz, x = a.x + lx * ca + lz * sa - b.x, z = a.z - lx * sa + lz * ca - b.z, bx = Math.floor((x * cb - z * sb) / b.sx + b.nx / 2), bz = Math.floor((x * sb + z * cb) / b.sz + b.nz / 2), by = Math.floor((ly - b.y) / b.sy);
      if (bx >= 0 && by >= 0 && bz >= 0 && bx < b.nx && by < b.ny && bz < b.nz && (!b.mask || b.mask[bx + b.nx * (bz + b.nz * by)])) return true; } }
  return false;
}
/** What a ship hits with nobody at the stick: the first thing in a tube of 5 m round the line that ends in (0, 0, 0), 38 degrees steep. */
export function handsOff(L: PlaceLayout): StructureDef | null {
  const f = L.pickups[0], h = Math.hypot(f.x, f.z), ux = f.x / h, uz = f.z / h;
  for (let d = 1200; d >= 0; d -= 2) for (const [side, up] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) {
    const x = ux * d - uz * side, z = uz * d + ux * side, y = d * 0.781 + up; if (y < 0) continue;
    for (const s of L.structures) { const c = Math.cos(s.yaw), n = Math.sin(s.yaw), ex = x - s.x, ez = z - s.z, ix = Math.floor((ex * c - ez * n) / s.sx + s.nx / 2), iz = Math.floor((ex * n + ez * c) / s.sz + s.nz / 2), iy = Math.floor((y - s.y) / s.sy); if (ix >= 0 && iz >= 0 && iy >= 0 && ix < s.nx && iz < s.nz && iy < s.ny && (!s.mask || s.mask[ix + s.nx * (iz + s.nz * iy)])) return s; }
  }
  return null;
}
/** Share of the straight dives (up to 40 degrees off the course, 14 to 62 degrees steep) that touch a sign before they touch anything else. */
export function reach(L: PlaceLayout, p: { x: number; y: number; z: number }, course: number, wide = 40): number {
  const tall = L.structures.filter((s) => Math.abs(s.x - p.x) < 900 && Math.abs(s.z - p.z) < 900 && s.y + s.ny * s.sy > p.y); let free = 0, all = 0;
  for (let a = -wide; a <= wide; a += 5) for (let e = 14; e <= 62; e += 4) {
    const h = ((course + a) * Math.PI) / 180, q = (e * Math.PI) / 180, dx = -Math.sin(h) * Math.cos(q), dy = Math.sin(q), dz = Math.cos(h) * Math.cos(q); let hit = false; all++;
    for (const s of tall) { const c = Math.cos(s.yaw), n = Math.sin(s.yaw), top = s.y + s.ny * s.sy; for (let t = 4; t < 900; t += 3) { const y = p.y + dy * t; if (y > top) break; if (y < s.y) continue; const ex = p.x + dx * t - s.x, ez = p.z + dz * t - s.z, ix = Math.floor((ex * c - ez * n) / s.sx + s.nx / 2), iz = Math.floor((ex * n + ez * c) / s.sz + s.nz / 2), iy = Math.floor((y - s.y) / s.sy); if (ix < 0 || iz < 0 || ix >= s.nx || iz >= s.nz) continue; if (!s.mask || s.mask[ix + s.nx * (iz + s.nz * iy)]) { hit = true; break; } } if (hit) break; }
    if (!hit) free++;
  }
  return free / all;
}
/** What goes on by itself once it has begun: everything that explodes, joined where one blast reaches the next or a fuse leads there. The longest first. */
export function chains(L: PlaceLayout): { at: string; links: number }[] {
  const all = [...L.structures.filter((s) => s.explosive).map((s) => ({ id: s.id, x: s.x, z: s.z, w: Math.max(s.nx * s.sx, s.nz * s.sz) / 2, r: s.explosive!.radius, to: s.explosive!.lights ?? [] })),
    ...L.vehicles.filter((v) => v.mode !== 1 && VEHICLES[v.type].explosive).map((v) => ({ id: -1, x: v.x, z: v.z, w: 3, r: VEHICLES[v.type].explosive!.radius, to: [] as { id: number }[] }))];
  const root = all.map((_, i) => i), find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const [i, a] of all.entries()) for (const [j, b] of all.entries()) if (i !== j && (Math.hypot(a.x - b.x, a.z - b.z) < 0.8 * a.r + b.w || (b.id >= 0 && a.to.some((q) => q.id === b.id)))) root[find(i)] = find(j);
  const groups = new Map<number, typeof all>(); for (const [i, a] of all.entries()) { const k = find(i); groups.set(k, [...(groups.get(k) ?? []), a]); }
  return [...groups.values()].sort((a, b) => b.length - a.length).map((g) => { let best = L.zones[0], near = Infinity; for (const z of L.zones) for (const a of g) { const d = Math.hypot(a.x - z.x, a.z - z.z); if (d < near) { near = d; best = z; } } return { at: best.name, links: g.length }; });
}
export function audit(L: PlaceLayout): string[] {
  const out: string[] = [], S = L.structures, at = (x: number, z: number) => `(${Math.round(x)}, ${Math.round(z)})`, name = (s: StructureDef) => `${s.name} ${at(s.x, s.z)}`;
  const over = (what: string, n: number, max: number) => { if (n > max) out.push(`${what}: ${n} of ${max}`); };
  over('blocks', L.grid.cols * L.grid.rows, LIMITS.BLOCKS); over('structures', S.length, LIMITS.STRUCTURES); over('cells', L.totalCells, LIMITS.CELLS); over('vehicles', L.vehicles.length, LIMITS.VEHICLES - 60); over('props', L.props.length, LIMITS.PROPS);
  for (const s of S) over(`${name(s)} height`, s.y + s.ny * s.sy, LIMITS.HEIGHT);
  const g = L.grid; L.def.blocks.forEach((line, r) => [...line].forEach((ch, c) => { const here = (q: { x: number; z: number }) => Math.abs(q.x - g.x0 - (c + 0.5) * 96) < 36 && Math.abs(q.z - g.z0 - (r + 0.5) * 96) < 36; if (ch === '#' && !S.some(here) && L.vehicles.filter(here).length < 20) out.push(`nothing on the reserved block (${c}, ${r})`); }));
  const boxes = S.map(boxOf);
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const a = S[i], b = S[j]; if ((a.style === 'deck' && b.look === 'pylon') || (b.style === 'deck' && a.look === 'pylon')) continue; if (a.y + a.ny * a.sy < b.y + 0.5 || b.y + b.ny * b.sy < a.y + 0.5 || (a.style === 'stadium' && b.style === 'stadium')) continue; if (meet(boxes[i], boxes[j], 0.3) && ((!a.mask && !b.mask) || pierce(a, b) || pierce(b, a))) out.push(`overlap: ${name(a)} / ${name(b)}`); }
  for (const [i, s] of S.entries()) {
    const b = boxes[i], floats = s.style === 'ship' || s.style === 'deck' || s.y > 2 || s.y < 0; if (floats) continue; // y < 0: founded in the water, or drifting
    for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const x = s.x + u * b.w * b.c + v * b.d * b.s, z = s.z - u * b.w * b.s + v * b.d * b.c, m = shoreAt(L.land, x, z); if (m < (s.style === 'crane' ? 0 : 3)) { out.push(`wet feet (${m.toFixed(0)} m): ${name(s)}`); break; } }
  }
  for (const s of S) if (s.style === 'ship' && shoreAt(L.land, s.x, s.z) > -4) out.push(`aground: ${name(s)}`);
  // everything must hang together from the ground up, or it comes down at the first look
  for (const s of S) { if (s.ny < 2 || !s.mask) continue; const seen = new Uint8Array(s.cells), todo: number[] = [], row = s.nx, lvl = s.nx * s.nz; for (let k = 0; k < lvl; k++) if (s.mask[k]) { seen[k] = 1; todo.push(k); }
    while (todo.length) { const k = todo.pop()!, ix = k % row, iz = Math.floor(k / row) % s.nz, iy = Math.floor(k / lvl); for (const [ok, q] of [[ix > 0, k - 1], [ix < s.nx - 1, k + 1], [iz > 0, k - row], [iz < s.nz - 1, k + row], [iy > 0, k - lvl], [iy < s.ny - 1, k + lvl]] as const) if (ok && s.mask[q] && !seen[q]) { seen[q] = 1; todo.push(q); } }
    let loose = 0; for (let k = 0; k < s.cells; k++) if (s.mask[k] && !seen[k]) loose++; if (loose) out.push(`${loose} loose cells: ${name(s)}`); }
  let inside = 0; for (const v of L.vehicles) { if (v.mode !== 0 || v.y > 3) continue; const q = VEHICLES[v.type], c: Box2 = { x: v.x, z: v.z, c: Math.cos(v.yaw), s: Math.sin(v.yaw), w: q.w / 2, d: q.l / 2 }; if (S.some((s, i) => s.y < 3 && s.y > -2 && (s.style !== 'canopy' || s.look) && Math.abs(s.x - v.x) < 90 && Math.abs(s.z - v.z) < 90 && meet(boxes[i], c, 0.1))) inside++; }
  if (inside) out.push(`${inside} cars inside buildings`);
  const still = L.vehicles.filter((v) => v.mode === 0).map((v) => ({ x: v.x, z: v.z, c: Math.cos(v.yaw), s: Math.sin(v.yaw), w: VEHICLES[v.type].w / 2, d: VEHICLES[v.type].l / 2, y: v.y })); let touching = 0, where = '';
  for (let i = 0; i < still.length; i++) for (let j = i + 1; j < still.length; j++) if (Math.abs(still[i].x - still[j].x) < 18 && Math.abs(still[i].z - still[j].z) < 18 && Math.abs(still[i].y - still[j].y) < 1 && meet(still[i], still[j], 0.05)) { touching++; where ||= at(still[i].x, still[i].z); }
  if (touching) out.push(`${touching} standing cars inside each other, first at ${where}`);
  for (const p of L.pickups) if (p.stage === 'crash' && S.some((s) => Math.abs(p.x - s.x) < (s.nx * s.sx) / 2 + 5 && Math.abs(p.z - s.z) < (s.nz * s.sz) / 2 + 5 && p.y - 5 < s.y + s.ny * s.sy && p.y + 5 > s.y && s.yaw === 0 && !s.mask)) out.push(`sign ${p.type} inside something ${at(p.x, p.z)}`);
  if (L.def.n < 240) { const s = handsOff(L), T = L.zones[0]; if (!s || Math.hypot(s.x - T.x, s.z - T.z) > 60) out.push(`with nobody at the stick the ship hits ${s?.name ?? 'the ground'}, not ${T.name}`); }
  if (L.def.n < 240) { const x4 = L.pickups.find((p) => p.type === 'x4')!, f = L.pickups[0], open = reach(L, x4, (Math.atan2(-f.x, f.z) * 180) / Math.PI); if (open > 0.03) out.push(`x4 is open to ${(open * 100).toFixed(0)} % of the straight dives`); }
  for (const z of L.zones) if (z.heat >= 0.6) { const near = Math.max(100, z.r + 40), n = L.vehicles.filter((v) => (v.x - z.x) * (v.x - z.x) + (v.z - z.z) * (v.z - z.z) < near * near).length; if (n < 30) out.push(`only ${n} vehicles within ${near} m of ${z.name}`); }
  return out;
}
