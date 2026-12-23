/**
 * Our own files, however bad the line is. A phone that changes cells drops every download at once, some of them half way, and others just never go on; a browser does not ask twice by itself.
 * So: read to the end, call it dead when nothing at all has come for a while (not when one file waits its turn behind the others), and ask again after 0.4, 0.8, 1.6 ... seconds, or the
 * moment the network says it is back. For the page (boot/net.ts puts it in front of every fetch) and for workers. index.html does the same for what the browser fetches itself.
 */
const TRIES = 40, SILENCE = 30_000;
/** When anything of ours last arrived. */
let heard = 0;
/** The same for everything the browser fetches by itself: scripts, pictures, sounds. On a slow line a file may wait long for its turn. */
const finished = (): number => { let t = 0; for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) if (e.responseEnd > t && e.transferSize !== 0) t = e.responseEnd; return t; };
/** Answers that another try may change: too many at once, and whatever is the server's own trouble. */
const passing = (status: number): boolean => status === 408 || status === 425 || status === 429 || status >= 500;
export const patience = (i: number): Promise<void> => new Promise((ok) => { const go = () => { clearTimeout(t); removeEventListener('online', go); ok(); }, t = setTimeout(go, Math.min(i < 20 ? 3000 : 6000, 400 * 2 ** i)); addEventListener('online', go); });

export async function stubborn(url: string, how: RequestInit = {}, ask: typeof fetch = fetch): Promise<Response> {
  for (let i = 0; ; i++) {
    let wait = i; const stop = new AbortController(), began = performance.now(), end = () => stop.abort(how.signal!.reason); if (how.signal?.aborted) end(); how.signal?.addEventListener('abort', end);
    const dog = setInterval(() => { if (performance.now() - Math.max(heard, began, finished()) > SILENCE * 2 ** Math.min(i, 3)) stop.abort(new Error('nothing comes any more')); }, 1000);
    try {
      const r = await ask(url, { ...how, signal: stop.signal, ...(i ? { cache: 'reload' as const } : {}) }); heard = performance.now();
      if (r.ok || !passing(r.status) || i >= TRIES) return r.ok && r.body ? await whole(r) : r; if (r.status === 429) wait = Math.max(i, 3);
    } catch (e) { if (how.signal?.aborted || i >= TRIES) throw e; } finally { clearInterval(dog); how.signal?.removeEventListener('abort', end); }
    await patience(wait); if (navigator.onLine === false) i--;
  }
}
/** Headers are no proof that the rest will come. */
async function whole(r: Response): Promise<Response> {
  const from = r.body!.getReader(), parts: Uint8Array<ArrayBuffer>[] = []; let size = 0; for (;;) { const { done, value } = await from.read(); if (done) break; heard = performance.now(); parts.push(value); size += value.length; }
  let all = parts[0] ?? new Uint8Array(0); if (parts.length > 1) { all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } }
  return new Response(all, { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' } });
}
