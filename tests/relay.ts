/** Tiny in-memory Nostr relay for tests. */
import { WebSocketServer } from 'ws';
import type { AddressInfo } from 'node:net';
type Ev = { id: string; kind: number; created_at: number; pubkey: string; tags: string[][] };
type F = { kinds?: number[]; '#t'?: string[]; since?: number; until?: number; limit?: number };
export async function startRelay(o: { reject?: boolean; silent?: boolean } = {}) {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' }), db: Ev[] = [];
  await new Promise((r) => wss.once('listening', r));
  wss.on('connection', (ws) => ws.on('message', (raw) => {
    if (o.silent) return;
    const m = JSON.parse(String(raw));
    if (m[0] === 'EVENT') { if (!o.reject) db.push(m[1]); ws.send(JSON.stringify(['OK', m[1].id, !o.reject, o.reject ? 'blocked: no' : ''])); }
    if (m[0] === 'REQ') {
      for (const f of m.slice(2) as F[]) {
        const hit = db.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f['#t'] || e.tags.some((t) => t[0] === 't' && f['#t']!.includes(t[1]))) && (!f.since || e.created_at >= f.since) && (!f.until || e.created_at <= f.until));
        for (const e of hit.sort((a, b) => b.created_at - a.created_at).slice(0, f.limit ?? 500)) ws.send(JSON.stringify(['EVENT', m[1], e]));
      }
      ws.send(JSON.stringify(['EOSE', m[1]]));
    }
  }));
  return { url: `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, db, close: () => { for (const c of wss.clients) c.terminate(); wss.close(); } };
}
