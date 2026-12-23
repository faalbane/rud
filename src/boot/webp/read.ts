/**
 * WebP files to plain bytes with a decoder of our own (webp.wasm, 50 kB on the wire, made by tools/webp) instead of the browser's. Why: what createImageBitmap makes belongs to Safari's
 * graphics process, came back black from there on some Macs, and asking for its pixels stops the page until that process has time. A 2D canvas also multiplies the alpha in. This way the bytes are
 * the same everywhere, so what is tested in one browser holds in all of them. 120 megapixels a second; meant for workers. Without SIMD (Safari before 16.4) the browser has to do it after all.
 */
import file from './webp.wasm?url';

export interface Pixels { /** Row by row from the top, or from the bottom if asked: red, green, blue, alpha (not multiplied in), or one byte if grey. */ data: Uint8Array<ArrayBuffer>; width: number; height: number; /** Bytes per pixel, 4 if not said. */ channels?: 1 | 4 }
export interface Way { /** One byte per pixel, the picture's red. A third less work, and a quarter of the room. */ grey?: boolean; /** Half as wide and high: the mean of four pixels. */ half?: boolean }
/** Gets rows y to y + n of a picture. They lie where the next ones will be, so take them now. */
export type Put = (rows: Uint8Array, y: number, n: number, width: number, height: number) => void;
type From = string | ArrayBuffer | Promise<ArrayBuffer>;
interface Decoder { memory: WebAssembly.Memory; room(bytes: number): number; decode(at: number, bytes: number, how: number): number; width(): number; height(): number }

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
const none = (): void => {}; let take: (at: number, y: number, n: number) => void = none; const PAGE = { page: { strip: (at: number, y: number, n: number) => take(at, y, n) } };
/** Decodes a picture that is never there as a whole: put gets its rows as soon as they are finished, sixteen or so at a time. */
export async function strips(from: From, { grey = false, half = false }: Way, put: Put): Promise<void> {
  const [b, m] = await Promise.all([typeof from === 'string' ? bytes(from) : from, decoder()]);
  if (m) {
    const d = idle ?? ((await WebAssembly.instantiate(m, PAGE)).exports as unknown as Decoder); idle = null; const at = d.room(b.byteLength); let ok = 0;
    if (at) { new Uint8Array(d.memory.buffer, at, b.byteLength).set(new Uint8Array(b)); take = (p, y, n) => { const w = d.width(); put(new Uint8Array(d.memory.buffer, p, n * w * (grey ? 1 : 4)), y, n, w, d.height()); }; ok = d.decode(at, b.byteLength, +grey + 2 * +half); take = none; }
    if (d.memory.buffer.byteLength < 8e6) idle = d; if (ok) return; // its memory never shrinks: after a picture without loss, which it has to hold as a whole, a fresh one
  }
  const { data, width, height } = await theirs(b), w = half ? width >> 1 : width, h = half ? height >> 1 : height, small = half ? scaled({ data, width, height }, 0, height, w, h) : data; if (!grey) { put(small, 0, h, w, h); return; }
  const red = new Uint8Array(w * h); for (let i = 0, q = 0; i < red.length; i++, q += 4) red[i] = small[q]; put(red, 0, h, w, h);
}
/** A whole picture. */
export async function pixels(from: From, way: Way & { flip?: boolean } = {}): Promise<Pixels> {
  const c = way.grey ? 1 : 4; let data = new Uint8Array(0), width = 0, height = 0;
  await strips(from, way, (rows, y, n, w, h) => { if (!y) { data = new Uint8Array(w * h * c); width = w; height = h; } if (!way.flip) data.set(rows, y * w * c); else for (let r = 0, l = w * c; r < n; r++) data.set(rows.subarray(r * l, (r + 1) * l), (h - 1 - y - r) * l); });
  return { data, width, height, channels: c };
}
/** Width and height, as the file says. */
export function size(b: ArrayBuffer): [number, number] { const v = new DataView(b), k = v.getUint8(15), x = v.getUint32(21, true); return k === 0x58 ? [1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8)] : k === 0x4c ? [1 + (x & 0x3fff), 1 + (x >>> 14 & 0x3fff)] : [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff]; }
/** A picture at the size wanted, in strips: as it is or halved, and only if neither fits reckoned from the whole. A stack of pictures (bands) keeps their edges apart. */
export async function fitted(file: ArrayBuffer, grey: boolean, w: number, h: number, put: Put, bands = 1): Promise<void> {
  const [W, H] = size(file); if ((W === w && H === h) || (W === 2 * w && H === 2 * h)) return strips(file, { grey, half: W !== w }, put);
  const p = await pixels(file, { grey }), one = H / bands, to = h / bands; for (let k = 0; k < bands; k++) put(scaled(p, k * one, one, w, to), k * to, to, w, h);
}
async function theirs(b: ArrayBuffer): Promise<Pixels> {
  const i = await createImageBitmap(new Blob([b], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width, height } = i;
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
  const n = p.channels ?? 4, out = new Uint8Array(w * h * n), W = p.width, from = p.data.subarray(y0 * W * n, (y0 + rows) * W * n);
  if (n === 4 && W === 2 * w && rows === 2 * h && !(from.byteOffset & 3)) { // half as large, the usual case: four pixels at once, two channels in one number
    const S = new Uint32Array(from.buffer, from.byteOffset, W * rows), T = new Uint32Array(out.buffer), M = 0x00ff00ff;
    for (let y = 0, o = 0; y < h; y++) for (let x = 0, q = y * 2 * W; x < w; x++, q += 2, o++) { const a = S[q], b = S[q + 1], c = S[q + W], d = S[q + W + 1]; T[o] = (((a & M) + (b & M) + (c & M) + (d & M) + 0x00020002) >>> 2 & M) | ((((a >>> 8 & M) + (b >>> 8 & M) + (c >>> 8 & M) + (d >>> 8 & M) + 0x00020002) >>> 2 & M) << 8); }
    return out;
  }
  const X = axis(W, w), Y = axis(rows, h), lines = new Map<number, Float32Array>(), sum = new Float32Array(w * n);
  const line = (r: number): Float32Array => { // one old row at its new width
    let l = lines.get(r); if (l) return l; l = new Float32Array(w * n); const b = r * W * n; for (let x = 0; x < w; x++) for (let j = x * X.n, e = j + X.n; j < e; j++) { const s = X.share[j], q = b + X.at[j] * n; for (let c = 0; c < n; c++) l[x * n + c] += from[q + c] * s; }
    lines.set(r, l); if (lines.size > Y.n + 1) lines.delete(lines.keys().next().value!); return l;
  };
  for (let y = 0; y < h; y++) { sum.fill(0); for (let j = y * Y.n, e = j + Y.n; j < e; j++) { const s = Y.share[j]; if (s > 0) { const l = line(Y.at[j]); for (let i = 0; i < sum.length; i++) sum[i] += l[i] * s; } } for (let i = 0, o = y * w * n; i < sum.length; i++, o++) out[o] = sum[i] + 0.5; }
  return out;
}
