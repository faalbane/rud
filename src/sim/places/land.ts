/** Reads a LandField. Exact arithmetic only: simulation and picture must agree on where the ground is. */
import type { LandField } from '../../types.ts';

function sample(a: ArrayLike<number>, l: LandField, x: number, z: number): number {
  const m = l.n - 1, u = x / l.cell + m / 2, v = z / l.cell + m / 2, cu = u < 0 ? 0 : u > m - 1e-4 ? m - 1e-4 : u, cv = v < 0 ? 0 : v > m - 1e-4 ? m - 1e-4 : v, i = Math.floor(cu), j = Math.floor(cv), f = cu - i, g = cv - j, k = i + l.n * j;
  return (a[k] * (1 - f) + a[k + 1] * f) * (1 - g) + (a[k + l.n] * (1 - f) + a[k + l.n + 1] * f) * g;
}
/** Metres to the shore: land positive, water negative; exact to about 2 m, capped at 254. */
export const shoreAt = (l: LandField, x: number, z: number): number => sample(l.shore, l, x, z) * 2;
/** Height of the ground, metres. */
export const heightAt = (l: LandField, x: number, z: number): number => sample(l.height, l, x, z) * 2;
/** Index into COVER, nearest sample. */
export const coverAt = (l: LandField, x: number, z: number): number => { const m = l.n - 1, i = Math.round(x / l.cell + m / 2), j = Math.round(z / l.cell + m / 2); return l.cover[(i < 0 ? 0 : i > m ? m : i) + l.n * (j < 0 ? 0 : j > m ? m : j)]; };
/** Half the width of the square it covers. */
export const landHalf = (l: LandField): number => ((l.n - 1) / 2) * l.cell;
