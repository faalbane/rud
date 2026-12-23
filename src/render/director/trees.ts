/** Streetside plants four trees for every one the simulation knows of. When it has filled a place it leaves a reference to its list here; cameras read it and nothing else. */
import type { PlaceLayout } from '../../types.ts';
import { Squares } from './squares.ts';

/** As much of that list as a camera needs: 16 numbers per object, x, y, z and scale first; bit 0 = a tree, bit 1 = it is gone; the box of its model. */
export interface Grove { readonly data: ArrayLike<number>; readonly flag: ArrayLike<number>; readonly shape: readonly (readonly { readonly name: string; readonly box: readonly number[] }[])[]; readonly n: number }
export const planted: { of: PlaceLayout | null; field: Grove | null } = { of: null, field: null };

/** Every crown within R metres (as a square) of a point: middle, half width, lower and upper edge. Returns false if nobody has planted this place yet. */
export function crowns(l: PlaceLayout, x: number, z: number, R: number, put: (x: number, z: number, r: number, lo: number, hi: number) => void): boolean {
  const F = planted.of === l ? planted.field : null; if (!F) return false; const D = F.data; if (known !== F || count !== F.n) learn(F);
  for (let e = 0, n = map!.near(x, z, x, z, R); e < n; e++) { const i = trees[map!.list[e]], k = i * 16; if ((F.flag[i] & 3) !== 1 || Math.abs(D[k] - x) > R || Math.abs(D[k + 2] - z) > R) continue; const s = D[k + 3], S = F.shape[i][0], b = S.box, h = b[4] * s; put(D[k], D[k + 2], (b[3] - b[0]) * 0.42 * s, D[k + 1] + h * (S.name.includes('palm') ? 0.74 : 0.26), D[k + 1] + h); }
  return true;
}
/** The list of the last place asked for, its trees by number and by where they stand: there are thirty thousand other things in it. */
let known: Grove | null = null, count = 0, trees = new Int32Array(0), map: Squares | null = null;
/** Whoever fills the list calls this when it is complete, long before the hit, whose picture has enough to do. */
export function learn(F: Grove): void {
  const D = F.data, at: number[] = []; known = F; count = F.n; for (let i = 0; i < F.n; i++) if (F.flag[i] & 1) at.push(i);
  trees = Int32Array.from(at); map = new Squares(at.length, (e, b) => { const k = trees[e] * 16; b[0] = b[2] = D[k]; b[1] = b[3] = D[k + 2]; });
}
