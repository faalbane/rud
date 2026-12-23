/** Decodes and packs the maps of the Earth (compose.ts) so that no frame of the game has to. One job at a time: two pictures of 8 megapixels at once are too much for a phone. */
import { compose, type Job } from './compose.ts';

let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<Job>) => {
  queue = queue.then(async () => {
    try { const m = await compose(e.data); (self as unknown as Worker).postMessage(m, m.levels.map((l) => l.buffer as ArrayBuffer)); }
    catch (x) { (self as unknown as Worker).postMessage({ id: e.data.id, levels: [], error: String(x) }); }
  });
};
