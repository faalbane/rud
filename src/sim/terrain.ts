/** The ground of a place: where it is wet, how high it is, and what the physics engine gets to see of it. */
import type * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import type { CityLayout } from '../types.ts';
import { heightAt, landHalf, shoreAt } from './places/land.ts';

export class Terrain {
  /** Column by column, as the physics engine wants it; null where everything is flat. A little below the slab, so that nothing ever touches both. */
  private hills: Float32Array | null = null;
  constructor(readonly layout: CityLayout) {
    const { n, height } = layout.land; if (!height.some((h) => h > 0)) return;
    const h = (this.hills = new Float32Array(n * n)); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) h[i * n + j] = height[i + n * j] * 2 - 0.4;
  }
  /** Metres to the water, land positive. */
  shore(x: number, z: number): number { return shoreAt(this.layout.land, x, z); }
  wet(x: number, z: number): boolean { return shoreAt(this.layout.land, x, z) < 0; }
  height(x: number, z: number): number { return this.hills ? heightAt(this.layout.land, x, z) : 0; }
  /** Past the city limits. */
  out(x: number, z: number): boolean { const b = this.layout.bounds; return x < b.x0 - 60 || x > b.x1 + 60 || z < b.z0 - 60 || z > b.z1 + 60; }
  /** Between the outermost streets, give or take a pavement. */
  streets(x: number, z: number): boolean { const G = this.layout.grid; return x > G.x0 - 80 && x < G.x0 + G.cols * G.pitch + 80 && z > G.z0 - 80 && z < G.z0 + G.rows * G.pitch + 80; }
  /** One flat slab, under the water too (what gets wet stops colliding with it, see Physics), and the hills. */
  lay(R: typeof Rapier, w: Rapier.World, groups: number): void {
    w.createCollider(R.ColliderDesc.cuboid(4000, 20, 4000).setTranslation(0, -20, 0).setFriction(0.75).setCollisionGroups(groups)); if (!this.hills) return;
    const { n } = this.layout.land, D = 2 * landHalf(this.layout.land); w.createCollider(R.ColliderDesc.heightfield(n - 1, n - 1, this.hills, { x: D, y: 1, z: D }).setFriction(0.9).setCollisionGroups(groups));
  }
}
const cache = new WeakMap<CityLayout, Terrain>();
export function terrainOf(L: CityLayout): Terrain { let t = cache.get(L); if (!t) cache.set(L, (t = new Terrain(L))); return t; }
