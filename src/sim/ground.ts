/** The land beyond the last street: flat, apart from the dry hills in the east and the woods in the west. */
import { CITY } from '../config.ts';
import { dsin, smooth } from './dmath.ts';

/** Dry hills: a rough ring around a dry lake (flat, y = 0, radius `flat`). Wooded hills: two rounded humps. r = outer radius along X, squash = how much shorter Z distances count. */
export const DRY = { x: 1215, z: -330, flat: 165, crest: 232, r: 305, squash: 0.85, h: 46 } as const;
export const WOODS = { x: -1230, z: -520, r: 330, squash: 0.9, h: 72 } as const;

/** Height of the solid ground at (x, z), metres above y = 0 (0 almost everywhere). Contacts use this; the terrain has to be drawn from it as well. Says nothing about water. */
export function groundHeight(x: number, z: number): number {
  let dx = x - DRY.x, dz = (z - DRY.z) * DRY.squash, d = Math.sqrt(dx * dx + dz * dz);
  if (d < DRY.r) return d <= DRY.flat ? 0 : DRY.h * smooth(DRY.flat, DRY.crest, d) * (1 - smooth(DRY.crest, DRY.r, d)) * (0.78 + 0.16 * dsin(x * 0.031 + z * 0.012) + 0.12 * dsin(z * 0.043 - x * 0.009));
  dx = x - WOODS.x; dz = (z - WOODS.z) * WOODS.squash; d = Math.sqrt(dx * dx + dz * dz); if (d >= WOODS.r) return 0;
  return WOODS.h * (1 - smooth(30, WOODS.r, d)) * (0.8 + 0.2 * dsin(x * 0.019 + 1) * dsin(z * 0.023));
}
/** Past the city limits: nothing to skid through, flights that end here end quickly. The dry lake counts as town. */
export function outOfTown(x: number, z: number): boolean {
  if (Math.abs(x) <= CITY.LAND_HALF_X && z >= CITY.LAND_NORTH) return false;
  const dx = x - DRY.x, dz = (z - DRY.z) * DRY.squash; return dx * dx + dz * dz > DRY.flat * DRY.flat;
}
export const inWoods = (x: number, z: number): boolean => { const dx = x - WOODS.x, dz = (z - WOODS.z) * WOODS.squash; return dx * dx + dz * dz < WOODS.r * WOODS.r; };
export const inDryHills = (x: number, z: number): boolean => { const dx = x - DRY.x, dz = (z - DRY.z) * DRY.squash; return dx * dx + dz * dz < DRY.r * DRY.r; };
