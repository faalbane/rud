/** The second simulation of a page, away from it. The referee: { id, code } in, { id, ok, score, place } out. And the twin, who counts the crash that is on screen: orders in, words out (src/twin/serve.ts). One file for both, because nearly all of it is the simulation. */
import { serve, type Order } from '../twin/serve.ts';
import { initPhysics } from './sim.ts';
import { runReplay } from './replay.ts';

/** A turn of this thread's own loop: whatever the page has said in the meantime is heard first. */
const turn = new MessageChannel(), next: (() => void)[] = []; turn.port1.onmessage = () => next.shift()?.();
const twin = serve((word, give) => self.postMessage(word, { transfer: give }), (f) => { next.push(f); turn.port2.postMessage(0); });
self.onmessage = async (e: MessageEvent<Order | { id: number | string; code: string }>) => {
  if ('t' in e.data) { twin(e.data); return; } const { id, code } = e.data;
  try { await initPhysics(); const r = runReplay(code); self.postMessage({ id, ok: r.ok, score: r.score, place: r.stats.impactPlace }); }
  catch { self.postMessage({ id, ok: false, score: 0, place: '' }); }
};
