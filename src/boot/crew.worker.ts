/** The page's helpers (crew.ts): whatever takes longer than a frame may last. */
import { pack } from '../render/build/pack.ts';
import type { Sheet } from '../render/build/assets.ts';
import { unpack, type Order, type Piece } from '../render/land/unpack.ts';
import { compose, type Job, type Made } from '../render/space3/compose.ts';
import { know, pixels, type Pixels, type Way } from './webp/read.ts';

/** What is asked for, and what comes back, once or in pieces. */
export interface Trades { picture: [{ file: ArrayBuffer; way: Way & { flip?: boolean } }, Pixels]; map: [Job, Made]; houses: [Sheet, Uint8Array]; ground: [Order, Piece]; png: [ImageBitmap, Blob] }
export type Ask = { [K in keyof Trades]: { id: number; trade: K; order: Trades[K][0]; code: WebAssembly.Module | null } }[keyof Trades];
/** A piece, or the end of the job. */
export type Answer = { id: number; out: unknown } | { id: number; ms: number; error?: string };

const port = self as unknown as Worker; let heavy: Promise<unknown> = Promise.resolve();
async function go(a: Ask): Promise<void> {
  const send = (out: Trades[keyof Trades][1], ...give: ArrayBufferLike[]): void => port.postMessage({ id: a.id, out }, give as ArrayBuffer[]);
  switch (a.trade) {
    case 'picture': { const p = await pixels(a.order.file, a.order.way); send(p, p.data.buffer); break; }
    case 'map': { const m = await compose(a.order); send(m, ...m.levels.map((l) => l.buffer)); break; }
    case 'houses': { const d = await pack(a.order); send(d, d.buffer); break; }
    case 'ground': await unpack(a.order, (p) => send(p, p.data.buffer)); break;
    case 'png': { const p = a.order, c = new OffscreenCanvas(p.width, p.height); c.getContext('bitmaprenderer')!.transferFromImageBitmap(p); send(await c.convertToBlob({ type: 'image/png' })); }
  }
}
self.onmessage = (e: MessageEvent<Ask>) => {
  const a = e.data, run = (): Promise<void> => { const t = performance.now(), end = (error?: string): void => port.postMessage({ id: a.id, ms: performance.now() - t, error }); return go(a).then(() => end(), (x) => end(String((x as Error)?.message ?? x))); }; know(a.code);
  if (a.trade === 'picture' || a.trade === 'png') void run(); else heavy = heavy.then(run); // large jobs one after the other, a single picture in between
};
