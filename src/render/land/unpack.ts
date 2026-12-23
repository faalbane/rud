/**
 * From the pictures in public/assets/land (made by tools/land/bake.py) to the bytes the card gets: heights become slopes, four grey clouds one picture, and the
 * waves are worked out. Runs in a worker (boot/crew.ts), so that no frame has to do it, or on the page where there are none.
 */
import { bytes, pixels, type Pixels } from '../../boot/webp/read.ts';
import { waves } from './waves.ts';

export interface Order { /** Folder of the pictures, absolute. */ dir: string; /** Width of a material as wanted; in the file it is 512. */ to: number; layers: readonly { /** metres per tile */ size: number; /** metres from the deepest to the highest point */ relief: number; /** slope that 1.0 stands for */ steep: number }[] }
/** at: a layer of the material array, then L = clouds, L + 1 = lettering, L + 2 = waves. */
export interface Piece { at: number; data: Uint8Array; /** Means of a material, 0 to 1. */ tone: number; height: number; error?: string }
/** Width of one tile in every file. */ export const TILE = 512;

export async function unpack(o: Order, send: (p: Piece) => void | Promise<void>): Promise<void> {
  const S = TILE, m = S - 1, W = o.to, L = o.layers.length, step = S / W, files = ['tone', 'height', 'noise', 'glyph'].map((n) => bytes(`${o.dir}${n}.webp`)); files.forEach((f) => f.catch(() => {}));
  const picture = (i: number): Promise<Pixels> => pixels(files[i], { grey: true });
  /** One tile of a grey picture. */ const read = ({ data: d, width: w }: Pixels, x: number, y: number): Uint8Array => { const t = new Uint8Array(S * S); for (let r = 0; r < S; r++) { const a = (y + r) * w + x; t.set(d.subarray(a, a + S), r * S); } return t; };
  const [tone, height] = [await picture(0), await picture(1)];
  for (let l = 0; l < L; l++) {
    const { size, relief, steep } = o.layers[l], x = (l % 4) * S, y = (l >> 2) * S, t = read(tone, x, y), z = read(height, x, y), data = new Uint8Array(W * W * 4), f = (relief / 255 / ((2 * step * size) / S) / steep) * 127.5;
    let mt = 0, mh = 0; for (let i = 0; i < S * S; i++) { mt += t[i]; mh += z[i]; }
    for (let j = 0, to = 0; j < W; j++) { const b = j * step, up = ((b - step) & m) * S, down = ((b + step) & m) * S, row = b * S, next = ((b + 1) & m) * S; for (let i = 0; i < W; i++, to += 4) {
      const a = i * step, n = a + row; if (step > 1) { const a1 = (a + 1) & m; data[to] = (t[n] + t[a1 + row] + t[a + next] + t[a1 + next]) >> 2; } else data[to] = t[n];
      data[to + 1] = Math.max(0, Math.min(255, 127.5 + (z[((a + step) & m) + row] - z[((a - step) & m) + row]) * f)); data[to + 2] = Math.max(0, Math.min(255, 127.5 + (z[a + down] - z[a + up]) * f)); data[to + 3] = z[n];
    } }
    await send({ at: l, data, tone: mt / S / S / 255, height: mh / S / S / 255 });
  }
  const noise = await picture(2), clouds = new Uint8Array(S * S * 4); [[0, 0], [S, 0], [0, S], [S, S]].forEach(([x, y], c) => { const p = read(noise, x, y); for (let i = c, k = 0; k < p.length; i += 4, k++) clouds[i] = p[k]; }); await send({ at: L, data: clouds, tone: 0, height: 0 });
  await send({ at: L + 1, data: read(await picture(3), 0, 0), tone: 0, height: 0 });
  await send({ at: L + 2, data: waves(), tone: 0, height: 0 });
}
