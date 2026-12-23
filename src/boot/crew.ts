/**
 * Two workers for everything that can be done away from the page: unpacking pictures, putting together the maps of the Earth and the textures of houses and ground (crew.worker.ts).
 * They are hired with the first job. JavaScriptCore does not collect the garbage of a worker that has nothing to do, so in Safari, where memory matters most (an iPhone
 * ends a page that holds too much), they are let go as soon as nobody has asked for anything for a few seconds, and hired again when somebody does.
 */
import { isWebKit } from '../render/quality.ts';
import type { Answer, Ask, Trades } from './crew.worker.ts';
import { decoder, inWorker } from './webp/read.ts';

interface Hand { w: Worker; jobs: number; /** Has the decoder. */ told: boolean }
interface Open { hand: Hand; trade: string; asked: number; got(r: unknown): void; ok(): void; no(e: unknown): void }
const SIZE = 2, PATIENCE = 4000, open = new Map<number, Open>(); let crew: Hand[] = [], none = !inWorker || typeof Worker === 'undefined', last = 0, bell = 0;

/** What they have done: which trade, when it was asked for and when it was finished (page clock, ms), and how long somebody was at it. For the curious. */
export const diary: [trade: string, asked: number, done: number, took: number][] = [];

function hire(): Hand | null {
  try {
    const hand: Hand = { w: new Worker(new URL('./crew.worker.ts', import.meta.url), { type: 'module' }), jobs: 0, told: false };
    hand.w.onmessage = (e: MessageEvent<Answer>) => { const a = e.data, o = open.get(a.id); if (!o) return; if ('out' in a) { o.got(a.out); return; } open.delete(a.id); hand.jobs--; diary.push([o.trade, o.asked, performance.now(), a.ms]); if (a.error === undefined) o.ok(); else o.no(new Error(a.error)); if (!open.size && isWebKit()) bell = window.setTimeout(leave, PATIENCE); };
    hand.w.onerror = () => { none = true; crew = []; const all = [...open.values()]; open.clear(); for (const o of all) o.no(new Error('no workers here')); };
    crew.push(hand); return hand;
  } catch { none = true; return null; }
}
/** They and the decoder take a moment to come: call them while the first files are still on their way. */
export const call = (): void => { while (!none && crew.length < SIZE) hire(); void decoder(); };
const leave = (): void => { if (!open.size) for (const h of crew.splice(0)) h.w.terminate(); };
/** Has a job done; got() is called with every piece of the result. Rejects if it could not be done there, and then the page has to do it itself. give: what the page hands over for good. */
export async function work<K extends keyof Trades>(trade: K, order: Trades[K][0], got: (r: Trades[K][1]) => void, give: Transferable[] = []): Promise<void> {
  clearTimeout(bell); const hand = none ? null : (crew.find((h) => !h.jobs) ?? (crew.length < SIZE ? hire() : crew.reduce((a, b) => (b.jobs < a.jobs ? b : a)))); if (!hand) throw new Error('no workers here');
  const id = ++last; hand.jobs++; const done = new Promise<void>((ok, no) => { open.set(id, { hand, trade, asked: performance.now(), got: got as (r: unknown) => void, ok, no }); }), code = hand.told ? null : await decoder(); if (!open.has(id)) return done;
  hand.told = true; hand.w.postMessage({ id, trade, order, code } as Ask, give); return done;
}
