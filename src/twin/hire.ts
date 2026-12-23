/** Where the twin comes from: a worker with the referee's file, which has all of the simulation in it. Fetched when a run is on and nothing is more urgent (game.ts, twinned). */
import { compiled } from '../boot/engine.ts';
import { isWebKit } from '../render/quality.ts';
import { engage } from '../session.ts';
import type { Word } from './serve.ts';
import { Twin, type Agency } from './twin.ts';

/** Seconds without a run. WebKit does not clean up after a worker that has nothing to do, and an iPhone ends a page that holds too much: there he goes home (src/boot/crew.ts). */
const NAP = 8;
const agency: Agency = (hear, gone) => {
  try {
    const w = new Worker(new URL('../sim/verify.worker.ts', import.meta.url), { type: 'module' }); w.onmessage = (e: MessageEvent<Word>) => hear(e.data); w.onerror = (e) => gone(`the worker: ${e.message ?? 'did not come'}`);
    return { post: (o, give) => { try { w.postMessage(o, give); } catch (e) { if (o.t !== 'up') throw e; w.postMessage({ ...o, engine: undefined }); } }, end: () => w.terminate() }; // a browser that does not hand over compiled code: he compiles for himself
  } catch { return null; }
};
/** place: where somebody may come down first. drag: see serve.ts. */
export function hire(place: number, drag: number): void { const t = new Twin(agency, { engine: compiled ?? undefined, drag, nap: isWebKit() ? NAP : 0 }); t.prepare(place); engage(t); }
