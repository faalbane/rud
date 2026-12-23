/** Streetside plants four trees for every one the simulation knows of. When it has filled a place it leaves a reference to its list here; cameras read it and nothing else. */
import type { PlaceLayout } from '../../types.ts';

/** As much of that list as a camera needs: 16 numbers per object, x, y, z and scale first; bit 0 = a tree, bit 1 = it is gone; the box of its model. */
export interface Grove { readonly data: ArrayLike<number>; readonly flag: ArrayLike<number>; readonly shape: readonly (readonly { readonly name: string; readonly box: readonly number[] }[])[]; readonly n: number }
export const planted: { of: PlaceLayout | null; field: Grove | null } = { of: null, field: null };

/** The trees near the last few questions, so that nobody walks through the whole town eight times a second: which town, middle, reach, who. They stand where they stand, only `flag` changes. */
const hold = { of: null as Grove | null, x: 0, z: 0, r: -1, who: new Int32Array(4096), n: 0 };

/** Every crown within R metres (as a square) of a point: middle, half width, lower and upper edge. Returns false if nobody has planted this place yet. */
export function crowns(l: PlaceLayout, x: number, z: number, R: number, put: (x: number, z: number, r: number, lo: number, hi: number) => void): boolean {
  const F = planted.of === l ? planted.field : null; if (!F) return false; const D = F.data;
  if (hold.of !== F || Math.max(Math.abs(x - hold.x), Math.abs(z - hold.z)) + R > hold.r) { hold.of = F; hold.x = x; hold.z = z; hold.r = R + 45; hold.n = 0; for (let i = 0, k = 0; i < F.n; i++, k += 16) if ((F.flag[i] & 1) && Math.abs(D[k] - x) < hold.r && Math.abs(D[k + 2] - z) < hold.r) { if (hold.n === hold.who.length) { const w = new Int32Array(hold.n * 2); w.set(hold.who); hold.who = w; } hold.who[hold.n++] = i; } }
  for (let j = 0; j < hold.n; j++) { const i = hold.who[j], k = i * 16; if ((F.flag[i] & 3) !== 1 || Math.abs(D[k] - x) > R || Math.abs(D[k + 2] - z) > R) continue; const s = D[k + 3], S = F.shape[i][0], b = S.box, h = b[4] * s; put(D[k], D[k + 2], (b[3] - b[0]) * 0.42 * s, D[k + 1] + h * (S.name.includes('palm') ? 0.74 : 0.26), D[k + 1] + h); }
  return true;
}

/** What else streetside has put up near a point and is large enough to stand before a lens at the kerb: cabinets, kiosks, shelters, hedges, bags. Films ask for it, not the player's camera, which looks down on all of it. */
export function wares(l: PlaceLayout, x: number, z: number, R: number, put: (x: number, z: number, c: number, s: number, hx: number, hz: number, lo: number, hi: number) => void): void {
  const F = planted.of === l ? planted.field : null; if (!F) return; const D = F.data;
  for (let i = 0, k = 0; i < F.n; i++, k += 16) {
    if (F.flag[i] & 3 || Math.abs(D[k] - x) > R || Math.abs(D[k + 2] - z) > R) continue; const S = F.shape[i][0], b = S.box, w = b[3] - b[0], d = b[5] - b[2]; if (b[4] < 0.6 || Math.min(w, d) < 0.45 || Math.max(w, d) > 9 || /pole|sign|lamp|wires|papers|shrub/.test(S.name)) continue;
    const q = D[k + 3], c = 1 - 2 * D[k + 5] * D[k + 5], s = 2 * D[k + 5] * D[k + 7], mx = ((b[0] + b[3]) / 2) * q, mz = ((b[2] + b[5]) / 2) * q; put(D[k] + mx * c + mz * s, D[k + 2] - mx * s + mz * c, c, s, (w / 2) * q, (d / 2) * q, D[k + 1], D[k + 1] + b[4] * q);
  }
}
