/**
 * From the pictures in public/assets/land (made by tools/land/bake.py) to the bytes the card gets: heights become slopes, four grey clouds one picture, and the
 * waves are worked out. Runs in unpack.worker.ts, so that no frame has to do it, or on the page where workers cannot draw.
 */
import { waves } from './waves.ts';

export interface Order { /** Folder of the pictures, absolute. */ dir: string; /** Width of a material as wanted; in the file it is 512. */ to: number; layers: readonly { /** metres per tile */ size: number; /** metres from the deepest to the highest point */ relief: number; /** slope that 1.0 stands for */ steep: number }[] }
/** at: a layer of the material array, then L = clouds, L + 1 = lettering, L + 2 = waves. */
export interface Piece { at: number; data: Uint8Array; /** Means of a material, 0 to 1. */ tone: number; height: number; error?: string }
/** Width of one tile in every file. */ export const TILE = 512;

type Any2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
async function picture(url: string): Promise<ImageBitmap> { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }

export async function unpack(o: Order, g: Any2D, send: (p: Piece) => void | Promise<void>): Promise<void> {
  const S = TILE, m = S - 1, W = o.to, L = o.layers.length, step = S / W, [tone, height, noise, glyph] = await Promise.all(['tone', 'height', 'noise', 'glyph'].map((n) => picture(`${o.dir}${n}.webp`)));
  /** One tile of a grey picture; every fourth byte is it. */ const read = (b: ImageBitmap, x: number, y: number) => { g.drawImage(b, -x, -y); return g.getImageData(0, 0, S, S).data; };
  for (let l = 0; l < L; l++) {
    const { size, relief, steep } = o.layers[l], x = (l % 4) * S, y = (l >> 2) * S, t = read(tone, x, y), z = read(height, x, y), data = new Uint8Array(W * W * 4), f = (relief / 255 / ((2 * step * size) / S) / steep) * 127.5;
    let mt = 0, mh = 0; for (let i = 0; i < S * S * 4; i += 4) { mt += t[i]; mh += z[i]; }
    for (let j = 0, to = 0; j < W; j++) { const b = j * step, up = ((b - step) & m) * S, down = ((b + step) & m) * S, row = b * S, next = ((b + 1) & m) * S; for (let i = 0; i < W; i++, to += 4) {
      const a = i * step, n = (a + row) * 4; if (step > 1) { const a1 = (a + 1) & m; data[to] = (t[n] + t[(a1 + row) * 4] + t[(a + next) * 4] + t[(a1 + next) * 4]) >> 2; } else data[to] = t[n];
      data[to + 1] = Math.max(0, Math.min(255, 127.5 + (z[(((a + step) & m) + row) * 4] - z[(((a - step) & m) + row) * 4]) * f)); data[to + 2] = Math.max(0, Math.min(255, 127.5 + (z[(a + down) * 4] - z[(a + up) * 4]) * f)); data[to + 3] = z[n];
    } }
    await send({ at: l, data, tone: mt / S / S / 255, height: mh / S / S / 255 });
  }
  const clouds = new Uint8Array(S * S * 4); [[0, 0], [S, 0], [0, S], [S, S]].forEach(([x, y], c) => { const p = read(noise, x, y); for (let i = c, k = 0; k < p.length; i += 4, k += 4) clouds[i] = p[k]; }); await send({ at: L, data: clouds, tone: 0, height: 0 });
  const p = read(glyph, 0, 0), letters = new Uint8Array(S * S); for (let i = 0; i < letters.length; i++) letters[i] = p[i * 4]; await send({ at: L + 1, data: letters, tone: 0, height: 0 });
  for (const b of [tone, height, noise, glyph]) b.close(); await send({ at: L + 2, data: waves(), tone: 0, height: 0 });
}
