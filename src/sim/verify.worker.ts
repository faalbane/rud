/** Browser referee: { id, code } in, { id, ok, score, place } out. */
import { initPhysics } from './sim.ts';
import { runReplay } from './replay.ts';

const ready = initPhysics();
self.onmessage = async (e: MessageEvent<{ id: number | string; code: string }>) => {
  const { id, code } = e.data;
  try { await ready; const r = runReplay(code); self.postMessage({ id, ok: r.ok, score: r.score, place: r.stats.impactPlace }); }
  catch { self.postMessage({ id, ok: false, score: 0, place: '' }); }
};
