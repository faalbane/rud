/** Tiny in-memory stand-in for the Firebase Realtime Database REST API, with database.rules.json written out as code. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Row = { n: string; s: number; t: number; c: string; p: string };
const legal = (r: Record<string, unknown>): boolean => Object.keys(r).sort().join() === 'c,n,p,s,t' && typeof r.n === 'string' && /^[A-Za-z0-9_ .-]{1,16}$/.test(r.n) && typeof r.s === 'number' && r.s > 0 && r.s < 1e15
  && JSON.stringify(r.t) === '{".sv":"timestamp"}' && typeof r.c === 'string' && /^[A-Za-z0-9_-]{12,3200}$/.test(r.c) && typeof r.p === 'string' && /^[0-9a-f]{24}$/.test(r.p);

export async function startDatabase(o: { silent?: boolean; down?: boolean } = {}) {
  const db = new Map<string, Row>(); let clock = Date.now(), reads = 0;
  const srv = createServer((q, a) => {
    if (o.silent) return;
    const u = new URL(q.url!, 'http://x'), m = /^\/runs\/(v\d+)(?:\/([0-9a-f]{32}))?\.json$/.exec(u.pathname), send = (code: number, body: unknown) => { a.writeHead(code, { 'content-type': 'application/json' }); a.end(JSON.stringify(body)); };
    if (o.down || !m) return send(o.down ? 402 : 401, { error: 'Permission denied' });
    if (q.method === 'PUT') {
      let text = ''; q.on('data', (c) => { text += c; }); q.on('end', () => { const r = JSON.parse(text); if (!m[2] || db.has(m[2]) || !legal(r)) return send(401, { error: 'Permission denied' }); db.set(m[2], { ...r, t: clock++ }); a.writeHead(204); a.end(); });
      return;
    }
    if (q.method !== 'GET') return send(401, { error: 'Permission denied' });
    if (m[2]) return send(200, db.get(m[2]) ?? null);
    const last = +(u.searchParams.get('limitToLast') ?? NaN), first = +(u.searchParams.get('limitToFirst') ?? NaN); if (!(last <= 50 || first <= 500)) return send(401, { error: 'Permission denied' }); // no bulk reads
    reads++; const P = u.searchParams, key = JSON.parse(P.get('orderBy') ?? '"t"') as 's' | 't', num = (k: string, d: number) => (P.has(k) ? +P.get(k)! : d);
    let rows = [...db].filter(([, r]) => r[key] >= num('startAt', -Infinity) && r[key] <= num('endAt', Infinity)).sort((x, y) => x[1][key] - y[1][key]);
    if (P.has('limitToFirst')) rows = rows.slice(0, num('limitToFirst', 0)); if (P.has('limitToLast')) rows = rows.slice(-num('limitToLast', 0));
    send(200, rows.length ? Object.fromEntries(rows.reverse()) : null); // unsorted, like the real one
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`, db, reads: () => reads, close: () => { srv.closeAllConnections(); srv.close(); } };
}
