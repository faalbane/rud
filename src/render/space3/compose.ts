/**
 * From files to finished texture levels, away from the main thread: several grey or coloured pictures become the channels of one RGBA texture (each
 * compressed on its own, so that a coastline never leaks into a cloud), mipmaps included. Runs in maps.worker.ts, or on the page where there are no workers.
 */
import { know, pixels, scaled, type Pixels } from '../../boot/webp/read.ts';

export interface Part {
  url: string; /** Channels it fills: 'rgb', or one of them from the picture's red. */ to: 'rgb' | 'r' | 'g' | 'b' | 'a';
  /** Horizontal band of a stacked picture: which, out of how many. */ band?: readonly [number, number];
}
export interface Job { id: number; w: number; h: number; channels: 1 | 4; parts: readonly Part[]; /** The red channel is a height: fill green and blue with its slopes (it repeats in both directions). */ slopes?: number; /** Files the page has fetched already, and the decoder. */ files?: readonly (readonly [string, ArrayBuffer])[]; code?: WebAssembly.Module | null }
export interface Made { id: number; levels: Uint8Array[]; error?: string; }

const pictures = new Map<string, Promise<Pixels>>();
/** Bands of one file are asked for one after the other: fetch and decode it once. */
function picture(url: string, last: boolean): Promise<Pixels> {
  let p = pictures.get(url);
  if (!p) pictures.set(url, (p = pixels(url)));
  if (last) pictures.delete(url); return p;
}
export async function compose(j: Job): Promise<Made> {
  know(j.code); for (const [url, file] of j.files ?? []) pictures.set(url, pixels(file));
  const { w, h, channels: n } = j, base = new Uint8Array(w * h * n), wide = n === 4 ? new Uint32Array(base.buffer) : null; if (n === 4) base.fill(255);
  for (let i = 0; i < j.parts.length; i++) {
    const p = j.parts[i], pic = await picture(p.url, !j.parts.slice(i + 1).some((q) => q.url === p.url)), [k, of] = p.band ?? [0, 1], bh = pic.height / of, fits = pic.width === w && bh === h, all = fits ? pic.data : scaled(pic, k * bh, bh, w, h), from = fits ? k * w * h * 4 : 0;
    if (p.to === 'rgb') { const d = new Uint32Array(all.buffer, all.byteOffset + from, w * h); for (let q = 0; q < d.length; q++) wide![q] = (wide![q] & 0xff000000) | (d[q] & 0xffffff); }
    else for (let q = from, o = n === 1 ? 0 : 'rgba'.indexOf(p.to), end = base.length; o < end; q += 4, o += n) base[o] = all[q];
  }
  if (j.slopes) for (let y = 0, o = 0; y < h; y++) {
    const row = y * w * 4, up = ((y + h - 1) % h) * w * 4, down = ((y + 1) % h) * w * 4;
    for (let x = 0; x < w; x++, o += 4) { base[o + 1] = 127.5 + j.slopes * (base[row + ((x + 1) % w) * 4] - base[row + ((x + w - 1) % w) * 4]); base[o + 2] = 127.5 + j.slopes * (base[down + x * 4] - base[up + x * 4]); }
  }
  const levels = [base], M = 0x00ff00ff;
  for (let lw = w, lh = h, s = base; lw > 1 || lh > 1;) {
    const nw = Math.max(1, lw >> 1), nh = Math.max(1, lh >> 1), t = new Uint8Array(nw * nh * n), dx = lw > 1 ? 1 : 0, dy = lh > 1 ? lw : 0;
    if (n === 4) { // four channels, two at a time in one number
      const S = new Uint32Array(s.buffer), T = new Uint32Array(t.buffer); for (let y = 0, o = 0; y < nh; y++) for (let x = 0, q = y * 2 * lw; x < nw; x++, q += 2, o++) { const a = S[q], b = S[q + dx], c = S[q + dy], d = S[q + dx + dy]; T[o] = (((a & M) + (b & M) + (c & M) + (d & M) + 0x00020002) >>> 2 & M) | ((((a >>> 8 & M) + (b >>> 8 & M) + (c >>> 8 & M) + (d >>> 8 & M) + 0x00020002) >>> 2 & M) << 8); }
    } else for (let y = 0, o = 0; y < nh; y++) for (let x = 0, q = y * 2 * lw; x < nw; x++, q += 2, o++) t[o] = (s[q] + s[q + dx] + s[q + dy] + s[q + dx + dy] + 2) >> 2;
    levels.push(t); s = t; lw = nw; lh = nh;
  }
  return { id: j.id, levels };
}
