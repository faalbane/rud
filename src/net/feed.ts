/**
 * Where submitted runs live: a Firebase Realtime Database, spoken to over plain HTTPS (no SDK, no login).
 * Anyone may add a run and nobody may change or remove one: database.rules.json in the repo root says so, and it is the only
 * guard on the server side. Whether a run really earns its score is found out by flying it again.
 */
import { GAME } from '../config.ts';
import { decodeReplay } from '../sim/replay.ts';
import { DOOM_BASE, MAX_DOLLARS, plausible } from '../sim/score.ts';
import { cleanName, MAX_CODE, SEASON, type Submission } from './protocol.ts';

/** What a row looks like in the database. Short keys: every visitor downloads some of these. */
interface Row { n: string; s: number; t: number; c: string; p: string; }

export interface Feed {
  /** The latest runs submitted since then (unix seconds, 0 = any time), oldest first. best: also this many of the best of each class, whenever they were flown. Throws if nobody answers. */
  read(since: number, limit: number, best?: number): Promise<Submission[]>;
  add(s: { name: string; score: number; code: string; player: string }): Promise<{ ok: boolean; id: string }>;
  /** Every run after `since`, for the referee. Throws if the database does not answer. */
  all(since: number): Promise<Submission[]>;
}

/** The same inputs always get the same id, whatever name is on them: a run cannot be posted twice, or by somebody else. */
export async function runId(code: string): Promise<string> {
  const inputs = decodeReplay(code).frames.map((f) => `${f.sx},${f.sy},${+f.burn}${+f.boom}`).join(';');
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(inputs)));
  return Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Structure only. Says nothing about whether the score is real. */
export function parseRow(id: string, row: unknown): Submission | null {
  const r = row as Row;
  if (!r || typeof r !== 'object' || !/^[0-9a-f]{32}$/.test(id) || typeof r.s !== 'number' || !plausible(r.s) || typeof r.t !== 'number' || typeof r.p !== 'string') return null;
  if (typeof r.c !== 'string' || r.c.length > MAX_CODE || !/^[A-Za-z0-9_-]+$/.test(r.c)) return null;
  return { id, pub: r.p.slice(0, 32), name: cleanName(String(r.n ?? '')), score: r.s, at: Math.floor(Math.min(r.t, Date.now()) / 1000), code: r.c };
}

/** Nothing can be taken off the board again, so only the real site writes on the real one. Development, tests in a browser and copies of the game share v0. */
export const boardFor = (host: string | undefined): string => (host === undefined || host === `${GAME.GITHUB_USER}.github.io` ? SEASON : 'v0');

export function firebaseFeed(base: string, timeout = 6000): Feed {
  const root = `${base.replace(/\/+$/, '')}/runs/${boardFor(globalThis.location?.hostname)}`;
  const get = async (query: string, wait = timeout): Promise<Submission[]> => {
    const r = await fetch(`${root}.json?${query}`, { signal: AbortSignal.timeout(wait) }); if (!r.ok) throw new Error(`database: ${r.status}`);
    const rows = ((await r.json()) ?? {}) as Record<string, unknown>, out: Submission[] = [];
    // The database cannot work out ids itself: drop copies of somebody's run under a made-up one.
    for (const id in rows) { const s = parseRow(id, rows[id]); if (s && (await runId(s.code).catch(() => '')) === id) out.push(s); }
    return out;
  };
  const by = (key: 's' | 't', o: Record<string, number>) => `orderBy="${key}"&` + Object.entries(o).map(([k, v]) => `${k}=${v}`).join('&');
  return {
    async read(since, limit, best = 0) {
      const ask = [get(by('t', { startAt: since * 1000, limitToLast: limit }))];
      if (best) ask.push(get(by('s', { endAt: MAX_DOLLARS, limitToLast: best })), get(by('s', { startAt: DOOM_BASE / 2, limitToLast: best })));
      const got = await Promise.allSettled(ask), seen = new Map<string, Submission>(); if (!got.some((l) => l.status === 'fulfilled')) throw new Error('database: no answer');
      for (const l of got) if (l.status === 'fulfilled') for (const s of l.value) seen.set(s.id, s);
      return [...seen.values()].sort((a, b) => a.at - b.at);
    },
    async add({ name, score, code, player }) {
      const id = await runId(code), row = { n: cleanName(name), s: score, t: { '.sv': 'timestamp' }, c: code, p: player };
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await fetch(`${root}/${id}.json?print=silent`, { method: 'PUT', body: JSON.stringify(row), signal: AbortSignal.timeout(timeout) });
          if (r.ok) return { ok: true, id };
          // refused: most likely this very run is already up there
          if (r.status === 401 || r.status === 403) { const there = await fetch(`${root}/${id}.json`, { signal: AbortSignal.timeout(timeout) }); return { ok: there.ok && !!parseRow(id, await there.json()), id }; }
        } catch { /* once more */ }
      }
      return { ok: false, id };
    },
    async all(since) {
      const out = new Map<string, Submission>(); let from = since * 1000;
      for (let page = 0; page < 40; page++) {
        const got = (await get(by('t', { startAt: from, limitToFirst: 500 }), 30_000)).sort((a, b) => a.at - b.at), before = out.size; for (const s of got) out.set(s.id, s);
        if (out.size === before || got.length < 400) break;
        from = got[got.length - 1].at * 1000;
      }
      return [...out.values()];
    },
  };
}
