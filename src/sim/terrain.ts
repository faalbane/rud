/** The ground of a place: where it is wet, how high it is, and what the physics engine gets to see of it. */
import type * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { CITY } from '../config.ts';
import type { CityLayout } from '../types.ts';
import { DRY, groundHeight, outOfTown } from './ground.ts';

export class Terrain {
  private hills: Float32Array;
  constructor(readonly layout: CityLayout) {
    const n = HILLS, D = 2 * DRY.r / DRY.squash, h = (this.hills = new Float32Array((n + 1) * (n + 1))); for (let c = 0; c <= n; c++) for (let q = 0; q <= n; q++) h[c * (n + 1) + q] = groundHeight(DRY.x + (c / n - 0.5) * D, DRY.z + (q / n - 0.5) * D) - 0.4;
  }
  /** Metres to the water, land positive. */
  shore(_x: number, z: number): number { return CITY.SHORE_Z - z; }
  wet(x: number, z: number): boolean { return this.shore(x, z) < 0; }
  height(x: number, z: number): number { return groundHeight(x, z); }
  /** Past the city limits. */
  out(x: number, z: number): boolean { return outOfTown(x, z); }
  /** Between the outermost streets, give or take a pavement. */
  streets(x: number, z: number): boolean { const G = this.layout.grid; return x > G.x0 - 80 && x < G.x0 + G.cols * G.pitch + 80 && z > G.z0 - 80 && z < G.z0 + G.rows * G.pitch + 80; }
  /** One flat slab, and the hills anything can roll into. */
  lay(R: typeof Rapier, w: Rapier.World, groups: number): void {
    const z0 = -2600, D = 2 * DRY.r / DRY.squash; w.createCollider(R.ColliderDesc.cuboid(2600, 20, (CITY.SHORE_Z - z0) / 2).setTranslation(0, -20, (CITY.SHORE_Z + z0) / 2).setFriction(0.75).setCollisionGroups(groups));
    w.createCollider(R.ColliderDesc.heightfield(HILLS, HILLS, this.hills, { x: D, y: 1, z: D }).setTranslation(DRY.x, 0, DRY.z).setFriction(0.9).setCollisionGroups(groups));
  }
}
const HILLS = 30, cache = new WeakMap<CityLayout, Terrain>();
export function terrainOf(L: CityLayout): Terrain { let t = cache.get(L); if (!t) cache.set(L, (t = new Terrain(L))); return t; }
