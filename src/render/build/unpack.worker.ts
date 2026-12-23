/** Decodes grey pictures and packs four of them into the four channels of a texture array. Off the main thread: it is a tenth of a second per array. */
import { bytes, fitted } from '../../boot/webp/read.ts';
import type { Sheet } from './assets.ts';

const post = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent<Sheet[]>) => void) | null };
async function pack(s: Sheet): Promise<Uint8Array> {
  const colour = s.files[0].colour, w = s.w / s.scale, h = s.h / s.scale, size = w * h * 4, out = new Uint8Array(size * (colour ? s.layers * s.files.length : s.layers));
  const files = s.files.map((f) => bytes(f.url)); files.forEach((f) => f.catch(() => {})); // all on their way at once, but one after the other unpacked
  for (let fi = 0; fi < files.length; fi++) {
    const W = s.cols * w, H = Math.ceil(s.layers / s.cols) * h, to = s.files[fi].to;
    await fitted(await files[fi], !colour, W, H, (rows, from, n) => {
      for (let r = 0; r < n; r++) for (let c = 0, y = from + r, k = Math.floor(y / h) * s.cols; c < s.cols && k < s.layers; c++, k++) { // one line of one layer
        let o = ((colour ? k + fi * s.layers : k) * h + (y % h)) * w * 4, i = r * W + c * w; const e = i + w; if (!colour) for (o += to; i < e; i++, o += 4) out[o] = rows[i]; else for (; i < e; i++, o += 4) { const q = i * 4; out[o] = rows[q]; out[o + 1] = rows[q + 1]; out[o + 2] = rows[q + 2]; out[o + 3] = 255; }
      }
    });
  }
  return out;
}
post.onmessage = async (e) => { for (const s of e.data) try { const data = await pack(s); post.postMessage({ name: s.name, data }, [data.buffer]); } catch (x) { post.postMessage({ name: s.name, error: `${s.name}: ${(x as Error).message}` }); } };
