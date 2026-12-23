/**
 * Where maps are made: two workers, and a first round of work that can begin long before the rest of the game is there. Imports nothing heavy, so that
 * the shell can call headStartMaps() in the first moments of the page; the textures (maps.ts) come for the results when they exist.
 */
import { bytes, decoder, inWorker } from '../../boot/webp/read.ts';
import { compose, type Job, type Made, type Part } from './compose.ts';

const DIR = `${import.meta.env.BASE_URL}assets/space3/`; type Order = Omit<Job, 'id'>; type Open = { job: Job; done(m: Made): void; at: number };
/** Files asked for so far, for the test page. */ export const asked = new Set<string>();
const open = new Map<number, Open>(), busy = [0, 0]; let crew: Worker[] | null = null, last = 0;
const here = (j: Job): Promise<Made> => compose(j).catch((x) => ({ id: j.id, levels: [], error: String(x) }));
function hire(): Worker[] {
  if (!inWorker || typeof Worker === 'undefined') return [];
  let w: Worker[]; try { w = busy.map(() => new Worker(new URL('./maps.worker.ts', import.meta.url), { type: 'module' })); } catch { return []; }
  for (const x of w) { x.onmessage = (e: MessageEvent<Made>) => { const o = open.get(e.data.id); open.delete(e.data.id); if (o) { busy[o.at]--; o.done(e.data); } }; x.onerror = () => { if (!crew?.length) return; crew = []; for (const [id, o] of open) { open.delete(id); void here(o.job).then(o.done); } }; } // no worker on this machine: then the page does it itself
  return w;
}
/** ahead: index.html has asked for these files, so the page picks them up and hands them over. All others are fetched by the worker. */
export function make(order: Order, ahead = false): Promise<Made> {
  for (const p of order.parts) asked.add(p.url); const job: Job = { ...order, id: ++last, parts: order.parts.map((p) => ({ ...p, url: new URL(DIR + p.url, location.href).href })) }; crew ??= hire(); if (!crew.length) return here(job);
  const at = busy[0] <= busy[1] ? 0 : 1; busy[at]++; return new Promise((done) => {
    open.set(job.id, { job, done, at }); if (!ahead) { crew![at].postMessage(job); return; }
    const urls = [...new Set(job.parts.map((p) => p.url))], send = (j: Job, files: ArrayBuffer[] = []) => { if (open.has(job.id)) crew![at].postMessage(j, files); };
    Promise.all([decoder(), Promise.all(urls.map((u) => bytes(u)))]).then(([code, files]) => send({ ...job, code, files: urls.map((u, i) => [u, files[i]] as const) }, files)).catch(() => send(job));
  });
}
/** Maps still being made. */ export const pending = (): number => open.size;

const band = (k: number, to: Part['to']): Part => ({ url: 'maps-2k.webp', to, band: [k, 4] });
/** The first picture's maps, none larger than its file: where a texture is larger, its finest level stays empty until the scene stands (Maps.rest). */
const FIRST = {
  day: { w: 2048, h: 1024, channels: 4, parts: [{ url: 'day-2k.webp', to: 'rgb' }, { url: 'coast-4k.webp', to: 'a' }] }, facts: { w: 2048, h: 1024, channels: 4, parts: [band(0, 'r'), band(1, 'g'), band(2, 'b'), band(3, 'a')] },
  cloud: { w: 2048, h: 1024, channels: 1, parts: [{ url: 'cloud-2k.webp', to: 'r' }] }, billow: { w: 1024, h: 1024, channels: 4, parts: [{ url: 'billow.webp', to: 'r' }], slopes: 1.6 },
} as const satisfies Record<string, Order>;
const early = new Map<string, Promise<Made>>();
/** As early as possible, once: begins with everything the first picture needs. About 0.3 s of work on two threads; the results wait. */
export function headStartMaps(): void { for (const k of Object.keys(FIRST) as (keyof typeof FIRST)[]) if (!early.has(k)) early.set(k, make(FIRST[k], true)); }
export function first(k: keyof typeof FIRST): Promise<Made> { const p = early.get(k) ?? make(FIRST[k]); early.delete(k); return p; }
