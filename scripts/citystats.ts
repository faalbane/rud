import { cellCenter, laneX } from '../src/sim/city.ts'; import { layoutOf } from '../src/sim/places/index.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
const c = layoutOf(1);
let v = 0, solid = 0; const by: Record<string, number> = {};
for (const s of c.structures) { let n = 0; for (let i = 0; i < s.cells; i++) if (!s.mask || s.mask[i]) n++; solid += n; v += n * s.cellValue; by[s.style] = (by[s.style] ?? 0) + n; }
console.log({ structures: c.structures.length, totalCells: c.totalCells, solid, valueB: (v / 1e9).toFixed(1), vehicles: c.vehicles.length, props: c.props.length, by });
const m: Record<number, number> = {}; for (const x of c.vehicles) m[x.mode] = (m[x.mode] ?? 0) + 1; console.log('modes', m);
for (const s of c.structures.filter((s) => s.hero)) { let n = 0; for (let i = 0; i < s.cells; i++) if (!s.mask || s.mask[i]) n++; console.log(s.name.padEnd(30), '$' + (n * s.cellValue / 1e6).toFixed(1) + 'M', `${s.nx}x${s.ny}x${s.nz}`); }
// traffic overlap check
let worst = 0; const mv = c.vehicles.filter((x) => x.mode === 1);
for (let t = 0; t < 40; t += 0.5) { let hits = 0; const P = mv.map((a) => { const p = laneX(a, t); return a.axis === 0 ? [p, a.z, VEHICLES[a.type].l, VEHICLES[a.type].w] : [a.x, p, VEHICLES[a.type].w, VEHICLES[a.type].l]; });
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) if (Math.abs(P[i][0] - P[j][0]) < (P[i][2] + P[j][2]) / 2 && Math.abs(P[i][1] - P[j][1]) < (P[i][3] + P[j][3]) / 2) hits++; worst = Math.max(worst, hits); }
console.log('worst simultaneous traffic overlaps', worst);
