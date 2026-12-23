/** Decodes grey pictures and packs four of them into the four channels of a texture array. Off the main thread: it is a tenth of a second per array. */
import { bytes, pixels, scaled } from '../../boot/webp/read.ts';
import type { Sheet } from './assets.ts';

const post = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent<Sheet[]>) => void) | null };
async function pack(s: Sheet): Promise<Uint8Array> {
  const colour = s.files[0].colour, w = s.w / s.scale, h = s.h / s.scale, size = w * h * 4, out = new Uint8Array(size * (colour ? s.layers * s.files.length : s.layers));
  const files = s.files.map((f) => bytes(f.url)); files.forEach((f) => f.catch(() => {})); // all on their way at once, but one after the other unpacked: 25 MB each
  for (let fi = 0; fi < files.length; fi++) {
    const W = s.cols * w, H = Math.ceil(s.layers / s.cols) * h, p = await pixels(files[fi]), px = p.width === W && p.height === H ? p.data : scaled(p, 0, p.height, W, H), to = s.files[fi].to;
    for (let k = 0; k < s.layers; k++) { const x0 = (k % s.cols) * w, y0 = Math.floor(k / s.cols) * h; if (y0 >= H) break; let o = (colour ? k + fi * s.layers : k) * size; for (let y = 0; y < h; y++) { let i = ((y0 + y) * W + x0) * 4; if (colour) for (let x = 0; x < w; x++, i += 4, o += 4) { out[o] = px[i]; out[o + 1] = px[i + 1]; out[o + 2] = px[i + 2]; out[o + 3] = 255; } else for (let x = 0; x < w; x++, i += 4, o += 4) out[o + to] = px[i]; } }
  }
  return out;
}
post.onmessage = async (e) => { for (const s of e.data) try { const data = await pack(s); post.postMessage({ name: s.name, data }, [data.buffer]); } catch (x) { post.postMessage({ name: s.name, error: `${s.name}: ${(x as Error).message}` }); } };
