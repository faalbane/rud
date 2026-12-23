/**
 * Where maps are made: in the workers (boot/crew.ts), with a first round of work that can begin long before the rest of the game is there. Imports nothing heavy, so that
 * the shell can call headStartMaps() in the first moments of the page; the textures (maps.ts) come for the results when they exist.
 */
import { call, work } from '../../boot/crew.ts';
import { bytes } from '../../boot/webp/read.ts';
import { compose, type Job, type Made, type Part } from './compose.ts';

const DIR = `${import.meta.env.BASE_URL}assets/space3/`; type Order = Omit<Job, 'id'>;
/** Files asked for so far, for the test page. */ export const asked = new Set<string>();
let last = 0, open = 0;
/** ahead: index.html has asked for these files, so the page picks them up and hands them over. All others are fetched by the worker. turn: see TURN in crew.ts. */
export async function make(order: Order, ahead = false, turn?: number): Promise<Made> {
  for (const p of order.parts) asked.add(p.url); const job: Job = { ...order, id: ++last, parts: order.parts.map((p) => ({ ...p, url: new URL(DIR + p.url, location.href).href })) }; open++;
  try {
    let files: ArrayBuffer[] = [], j = job, made: Made | null = null; const urls = ahead ? [...new Set(job.parts.map((p) => p.url))] : [];
    if (ahead) try { files = await Promise.all(urls.map((u) => bytes(u))); j = { ...job, files: urls.map((u, i) => [u, files[i]] as const) }; } catch { files = []; /* the worker asks again */ }
    await work('map', j, (m) => { made = m; }, files, turn).catch(async () => { made = await compose(job); }); return made!;
  } catch (x) { return { id: job.id, levels: [], error: String(x) }; } finally { open--; }
}
/** Maps still being made. */ export const pending = (): number => open;

const band = (k: number, to: Part['to']): Part => ({ url: 'maps-2k.webp', to, band: [k, 4] });
/** The first picture's maps, none larger than its file: where a texture is larger, its finest level stays empty until the scene stands (Maps.rest). */
const FIRST = {
  day: { w: 2048, h: 1024, channels: 4, parts: [{ url: 'day-2k.webp', to: 'rgb' }, { url: 'coast-4k.webp', to: 'a' }] }, facts: { w: 2048, h: 1024, channels: 4, parts: [band(0, 'r'), band(1, 'g'), band(2, 'b'), band(3, 'a')] },
  cloud: { w: 2048, h: 1024, channels: 1, parts: [{ url: 'cloud-2k.webp', to: 'r' }] }, billow: { w: 1024, h: 1024, channels: 4, parts: [{ url: 'billow.webp', to: 'r' }], slopes: 1.6 },
} as const satisfies Record<string, Order>;
const early = new Map<string, Promise<Made>>();
/** As early as possible, once: begins with everything the first picture needs. About 0.3 s of work on two threads; the results wait. */
export function headStartMaps(): void { call(); for (const k of Object.keys(FIRST) as (keyof typeof FIRST)[]) if (!early.has(k)) early.set(k, make(FIRST[k], true)); }
export function first(k: keyof typeof FIRST): Promise<Made> { const p = early.get(k) ?? make(FIRST[k]); early.delete(k); return p; }
