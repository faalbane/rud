/** Minimal Nostr relay client: one-shot queries and publishes with hard timeouts. Uses the global WebSocket (browser, Node 22+). */
import type { NostrEvent } from './protocol.ts';

export interface Filter { kinds?: number[]; '#t'?: string[]; authors?: string[]; since?: number; until?: number; limit?: number; }

function session<T>(url: string, timeout: number, fallback: () => T, run: (ws: WebSocket, done: (v: T) => void) => (msg: unknown[]) => void): Promise<T> {
  return new Promise((resolve) => {
    let ws: WebSocket, over = false;
    const done = (v: T) => { if (over) return; over = true; clearTimeout(timer); try { ws?.close(); } catch { /* already closed */ } resolve(v); };
    const timer = setTimeout(() => done(fallback()), timeout);
    try { ws = new WebSocket(url); } catch { done(fallback()); return; }
    let onMsg: ((m: unknown[]) => void) | null = null;
    ws.onopen = () => { onMsg = run(ws, done); };
    ws.onmessage = (m) => { try { const d = JSON.parse(String(m.data)); if (Array.isArray(d)) onMsg?.(d); } catch { /* not for us */ } };
    ws.onerror = ws.onclose = () => done(fallback());
  });
}

/** Everything the relay returned before EOSE/timeout. `ok` is false if it never answered properly. */
export function query(url: string, filters: Filter[], timeout = 5000): Promise<{ ok: boolean; events: NostrEvent[] }> {
  const events: NostrEvent[] = [];
  return session<{ ok: boolean; events: NostrEvent[] }>(url, timeout, () => ({ ok: false, events }), (ws, done) => {
    ws.send(JSON.stringify(['REQ', 'rud', ...filters]));
    return (m) => {
      if (m[0] === 'EVENT' && events.length < 5000) events.push(m[2] as NostrEvent);
      else if (m[0] === 'EOSE') done({ ok: true, events });
      else if (m[0] === 'CLOSED') done({ ok: false, events });
    };
  });
}

export function publish(url: string, ev: NostrEvent, timeout = 7000): Promise<{ ok: boolean; reason: string }> {
  return session<{ ok: boolean; reason: string }>(url, timeout, () => ({ ok: false, reason: 'no answer' }), (ws, done) => {
    ws.send(JSON.stringify(['EVENT', ev]));
    return (m) => { if (m[0] === 'OK' && m[1] === ev.id) done({ ok: m[2] === true, reason: String(m[3] ?? '') }); };
  });
}
