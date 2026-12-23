/**
 * WebP files to plain bytes with a decoder of our own (webp.wasm, 50 kB on the wire, made by tools/webp) instead of the browser's. Why: what createImageBitmap makes belongs to Safari's
 * graphics process, came back black from there on some Macs, and asking for its pixels stops the page until that process has time. A 2D canvas also multiplies the alpha in. This way the bytes are
 * the same everywhere, so what is tested in one browser holds in all of them. 120 megapixels a second; meant for workers. Without SIMD (Safari before 16.4) the browser has to do it after all.
 */
import file from './webp.wasm?url';

export interface Pixels { /** Red, green, blue, alpha (not multiplied in), row by row from the top, or from the bottom if asked. */ data: Uint8Array<ArrayBuffer>; width: number; height: number }
interface Decoder { memory: WebAssembly.Memory; room(bytes: number): number; decode(at: number, bytes: number, flip: number): number; width(): number; height(): number }

const SIMD = typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
/** Can a worker read pictures here? If not, the page has to. */ export const inWorker = SIMD || typeof OffscreenCanvas !== 'undefined';
let code: Promise<WebAssembly.Module | null> | null = null, idle: Decoder | null = null;
/** The decoder, compiled: the page gives it to workers along with their first files, so that nothing is fetched twice at the start. */
export const decoder = (): Promise<WebAssembly.Module | null> => (SIMD ? (code ??= bytes(file).then((b) => WebAssembly.compile(b)).catch(() => (code = null))) : Promise.resolve(null));
export const know = (m: WebAssembly.Module | null | undefined): void => { if (m) code ??= Promise.resolve(m); };

/** A file; asked for a second time, past the cache, if the first answer is no good. */
export async function bytes(url: string, how: RequestInit = {}): Promise<ArrayBuffer> {
  const get = async (h: RequestInit) => { const r = await fetch(url, h); if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`); return r.arrayBuffer(); }; return get(how).catch(() => get({ ...how, cache: 'reload' }));
}
export async function pixels(from: string | ArrayBuffer | Promise<ArrayBuffer>, flip = false): Promise<Pixels> {
  const [b, m] = await Promise.all([typeof from === 'string' ? bytes(from) : from, decoder()]); if (!m) return theirs(b, flip);
  const d = idle ?? ((await WebAssembly.instantiate(m, {})).exports as unknown as Decoder); idle = null; const at = d.room(b.byteLength); if (!at) return theirs(b, flip);
  new Uint8Array(d.memory.buffer, at, b.byteLength).set(new Uint8Array(b)); const p = d.decode(at, b.byteLength, +flip); if (!p) return theirs(b, flip);
  const width = d.width(), height = d.height(), data = new Uint8Array(d.memory.buffer, p, width * height * 4).slice(); if (d.memory.buffer.byteLength < 24e6) idle = d; return { data, width, height }; // its memory never shrinks: after a large picture a fresh one
}
async function theirs(b: ArrayBuffer, flip: boolean): Promise<Pixels> {
  const i = await createImageBitmap(new Blob([b], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: flip ? 'flipY' : 'from-image' }), { width, height } = i;
  const c = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : new OffscreenCanvas(width, height), g = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  g.drawImage(i, 0, 0); i.close(); return { data: new Uint8Array(g.getImageData(0, 0, width, height).data.buffer as ArrayBuffer), width, height };
}

/** Which old pixels a new one is made of: smaller = the mean of what lies under it, larger = between its two neighbours. */
function axis(from: number, to: number): { n: number; at: Int32Array; share: Float32Array } {
  const k = from / to, n = k > 1 ? Math.ceil(k) + 1 : 2, at = new Int32Array(to * n), share = new Float32Array(to * n);
  for (let i = 0; i < to; i++) if (k > 1) { const a = i * k, b = a + k; for (let j = 0; j < n; j++) { const p = Math.floor(a) + j; at[i * n + j] = Math.min(from - 1, p); share[i * n + j] = Math.max(0, Math.min(b, p + 1) - Math.max(a, p)) / k; } }
  else { const c = Math.max(0, Math.min(from - 1, (i + 0.5) * k - 0.5)), p = Math.floor(c); at[i * n] = p; at[i * n + 1] = Math.min(from - 1, p + 1); share[i * n + 1] = c - p; share[i * n] = 1 - c + p; }
  return { n, at, share };
}
/** Rows y0 to y0 + rows of a picture, at another size. */
export function scaled(p: Pixels, y0: number, rows: number, w: number, h: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(w * h * 4), W = p.width, from = p.data.subarray(y0 * W * 4, (y0 + rows) * W * 4);
  if (W === 2 * w && rows === 2 * h && !(from.byteOffset & 3)) { // half as large, the usual case: four pixels at once, two channels in one number
    const S = new Uint32Array(from.buffer, from.byteOffset, W * rows), T = new Uint32Array(out.buffer), M = 0x00ff00ff;
    for (let y = 0, o = 0; y < h; y++) for (let x = 0, q = y * 2 * W; x < w; x++, q += 2, o++) { const a = S[q], b = S[q + 1], c = S[q + W], d = S[q + W + 1]; T[o] = (((a & M) + (b & M) + (c & M) + (d & M) + 0x00020002) >>> 2 & M) | ((((a >>> 8 & M) + (b >>> 8 & M) + (c >>> 8 & M) + (d >>> 8 & M) + 0x00020002) >>> 2 & M) << 8); }
    return out;
  }
  const X = axis(W, w), Y = axis(rows, h), lines = new Map<number, Float32Array>();
  const line = (r: number): Float32Array => { // one old row at its new width
    let l = lines.get(r); if (l) return l; l = new Float32Array(w * 4); const b = r * W * 4; for (let x = 0, o = 0; x < w; x++, o += 4) { let r0 = 0, g = 0, b0 = 0, a = 0; for (let j = x * X.n, e = j + X.n; j < e; j++) { const s = X.share[j], q = b + X.at[j] * 4; r0 += from[q] * s; g += from[q + 1] * s; b0 += from[q + 2] * s; a += from[q + 3] * s; } l[o] = r0; l[o + 1] = g; l[o + 2] = b0; l[o + 3] = a; }
    lines.set(r, l); if (lines.size > Y.n + 1) lines.delete(lines.keys().next().value!); return l;
  };
  for (let y = 0; y < h; y++) { const sum = new Float32Array(w * 4); for (let j = y * Y.n, e = j + Y.n; j < e; j++) { const s = Y.share[j]; if (s > 0) { const l = line(Y.at[j]); for (let i = 0; i < sum.length; i++) sum[i] += l[i] * s; } } for (let i = 0, o = y * w * 4; i < sum.length; i++, o++) out[o] = sum[i] + 0.5; }
  return out;
}
