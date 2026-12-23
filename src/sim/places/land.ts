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

/**
 * Unpacks what tools/places/cut.py wrote: 128 x 128 samples of 25 m in 4 to 9 KB of text. An adaptive binary range coder (the one in LZMA, a published method) over the difference
 * to what the neighbours suggest. Integers only. In slices, a dozen rows at a time.
 */
export function* unpack(text: string): Generator<void, LandField, void> {
  const n = 128, bin = atob(text), shore = new Int8Array(n * n), height = new Uint8Array(n * n), cover = new Uint8Array(n * n), P = new Uint16Array(640).fill(1024);
  let at = 0, range = 0xffffffff, code = 0; const byte = () => (at < bin.length ? bin.charCodeAt(at++) : 0);
  for (let i = 0; i < 5; i++) code = ((code << 8) | byte()) >>> 0;
  const bit = (c: number): number => {
    const bound = (range >>> 11) * P[c]; let b = 0;
    if (code < bound) { range = bound; P[c] += (2048 - P[c]) >> 5; } else { code -= bound; range -= bound; P[c] -= P[c] >> 5; b = 1; }
    if (range < 0x1000000) { code = ((code << 8) | byte()) >>> 0; range = (range << 8) >>> 0; }
    return b;
  };
  // zero? sign, then the size in unary, every answer with odds of its own; c = 0..2: how busy it is around here
  const delta = (base: number, c: number): number => { const o = base + c * 40; if (!bit(o)) return 0; const s = bit(o + 1); let m = 1; while (m < 200 && bit(o + 2 + Math.min(m, 36))) m++; return s ? -m : m; };
  const smooth = (a: Int8Array | Uint8Array, base: number) => (i: number, j: number) => {
    const k = i + n * j, w = i ? a[k - 1] : j ? a[k - n] : 0, u = j ? a[k - n] : w, q = i && j ? a[k - n - 1] : w, hi = Math.max(w, u), lo = Math.min(w, u), guess = q >= hi ? lo : q <= lo ? hi : w + u - q, busy = Math.abs(w - q) + Math.abs(u - q);
    a[k] = guess + delta(base, busy === 0 ? 0 : busy < 12 ? 1 : 2);
  };
  const S = smooth(shore, 0), H = smooth(height, 120);
  for (let j = 0; j < n; j++) { for (let i = 0; i < n; i++) S(i, j); if (j % 12 === 11) yield; }
  for (let j = 0; j < n; j++) { for (let i = 0; i < n; i++) H(i, j); if (j % 12 === 11) yield; }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = i + n * j, w = i ? cover[k - 1] : 0, u = j ? cover[k - n] : 0, same = w === u ? 1 : 0;
      if (!bit(240 + w * 2 + same)) cover[k] = w; else if (!same && !bit(260 + u)) cover[k] = u; else { let t = 1; for (let b = 0; b < 3; b++) t = t * 2 + bit(280 + w * 8 + t); cover[k] = t - 8; }
    }
    if (j % 12 === 11) yield;
  }
  return { n, cell: 25, shore, height, cover };
}
