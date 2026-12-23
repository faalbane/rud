/** The page's helpers (crew.ts): whatever takes longer than a frame may last. */
import { pack } from '../render/build/pack.ts';
import { pack as cars, type Pack as Cars } from '../render/cars/pack.ts';
import type { Sheet } from '../render/build/assets.ts';
import { learn, paint, type Board, type Boards } from '../render/build/painter.ts';
import { unpack, type Order, type Piece } from '../render/land/unpack.ts';
import { compose, type Job, type Made } from '../render/space3/compose.ts';
import { models, type Models, type Shape } from '../render/space3/kit.ts';
import { pack as street, type Pack as Street } from '../render/street/pack.ts';
import type { Face } from '../ui/fonts.ts';
import { painted, type Letter, type Letters } from '../ui/letters.ts';
import { step } from './step.ts';
import { know, pixels, type Pixels, type Way } from './webp/read.ts';

/** What is asked for, and what comes back, once or in pieces. */
export interface Trades { picture: [{ file: ArrayBuffer; way: Way & { flip?: boolean } }, Pixels]; map: [Job, Made]; houses: [Sheet, Uint8Array]; ground: [Order, Piece]; /** By their addresses. */ cars: [string, Cars]; street: [string, Street]; kit: [Models, Shape]; signs: [Boards, Board]; /** Of the display. */ letters: [Letters & { faces: readonly Face[] }, Letter[]]; step: [WebAssembly.Module, null]; png: [ImageBitmap, Blob] }
export type Ask = { [K in keyof Trades]: { id: number; trade: K; order: Trades[K][0]; code: WebAssembly.Module | null } }[keyof Trades];
/** A piece, or the end of the job. */
export type Answer = { id: number; out: unknown } | { id: number; ms: number; error?: string };

const port = self as unknown as Worker;
async function go(a: Ask): Promise<void> {
  const send = (out: Trades[keyof Trades][1], ...give: (ArrayBufferLike | ImageBitmap)[]): void => port.postMessage({ id: a.id, out }, give as Transferable[]);
  switch (a.trade) {
    case 'picture': { const p = await pixels(a.order.file, a.order.way); send(p, p.data.buffer); break; }
    case 'map': { const m = await compose(a.order); send(m, ...m.levels.map((l) => l.buffer)); break; }
    case 'houses': { const d = await pack(a.order); send(d, d.buffer); break; }
    case 'ground': await unpack(a.order, (p) => send(p, p.data.buffer)); break;
    case 'cars': { const p = await cars(a.order); send(p, p.pos.buffer, p.nor.buffer, p.uv.buffer, p.info.buffer, p.index.buffer); break; }
    case 'street': { const p = await street(a.order); send(p, p.base.buffer, p.V.buffer, p.T.buffer, p.pal.buffer); break; }
    case 'kit': await models(a.order, (s) => send(s, s.pos.buffer, s.nor.buffer, s.col.buffer, s.surf.buffer, s.idx.buffer, ...(s.cut ? [s.cut.buffer] : []))); break;
    case 'signs': await paint(a.order, (b) => send(b, b.data.buffer)); break;
    case 'letters': { await learn(a.order.faces); const l = painted(a.order); send(l, ...l.map((x) => x.c)); break; }
    case 'step': step(a.order); break;
    case 'png': { const p = a.order, c = new OffscreenCanvas(p.width, p.height); c.getContext('bitmaprenderer')!.transferFromImageBitmap(p); send(await c.convertToBlob({ type: 'image/png' })); }
  }
}
self.onmessage = (e: MessageEvent<Ask>) => {
  const a = e.data, run = (): Promise<void> => { const t = performance.now(), end = (error?: string): void => port.postMessage({ id: a.id, ms: performance.now() - t, error }); return go(a).then(() => end(), (x) => end(String((x as Error)?.message ?? x))); }; know(a.code);
  void run(); // crew.ts sees to it that there is only one large job at a time
};
