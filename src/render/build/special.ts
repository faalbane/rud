/** Structures that are not houses: tanks, columns, cranes, ships, stands, decks, bridges, domes, silos ... built from parts, cell by cell so that they break where they are hit. */
import type { Vec3 } from '../../types.ts';
import { colour, has, local, type Pen } from './town.ts';

export function special(p: Pen): void {
  const { s } = p.b; const c: Vec3 = [s.tint[0] * 0.8, s.tint[1] * 0.8, s.tint[2] * 0.8];
  for (let iy = 0; iy < s.ny; iy++) for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) { if (!has(s, ix, iy, iz)) continue; p.part('box_plate', s.cell0 + local(s, ix, iy, iz), (ix + 0.5 - s.nx / 2) * s.sx, (iy + 0.5) * s.sy, (iz + 0.5 - s.nz / 2) * s.sz, s.sx * 0.98, s.sy * 0.98, s.sz * 0.98, { tint: colour(c) }); }
}
