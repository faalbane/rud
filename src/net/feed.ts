/**
 * Where submitted runs live: a Firebase Realtime Database, spoken to over plain HTTPS (no SDK, no login).
 * Anyone may add a run and nobody may change or remove one: database.rules.json in the repo root says so, and it is the only
 * guard on the server side. Whether a run really earns its score is found out by flying it again.
 */
import { GAME } from '../config.ts';
import { decodeReplay, MAX_CODE } from '../sim/replay.ts';
import { DOOM_BASE, MAX_DOLLARS, plausible } from '../sim/score.ts';
import { cleanName, SEASON, type Submission } from './protocol.ts';

/** What a row looks like in the database. Short keys: every visitor downloads some of these. */
interface Row { n: string; s: number; t: number; c: string; p: string; }

export interface Feed {
  /** The latest runs submitted since then (unix seconds, 0 = any time), oldest first. best: also this many of the best of each class, whenever they were flown. Throws if nobody answers. */
  read(since: number, limit: number, best?: number): Promise<Submission[]>;
  add(s: { name: string; score: number; code: string; player: string }): Promise<{ ok: boolean; id: string }>;
  /** The code of one run, or null. */
  one(id: string): Promise<string | null>;
  /** Every run after `since`, for the referee, and up to when it got (unix seconds). Throws if the database does not answer. */
  all(since: number): Promise<{ runs: Submission[]; readTo: number }>;
}

/** The same start and inputs always get the same id, whatever name is on them: a run cannot be posted twice, or by somebody else. */
export async function runId(code: string): Promise<string> {
  const r = decodeReplay(code), inputs = `${r.start.place}${r.start.drop ? 'd' : ''}|` + r.frames.map((f) => `${f.sx},${f.sy},${+f.burn}${+f.boom}`).join(';');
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
  /** rows, from, to: what came in, junk included (unix ms). */
  const get = async (query: string, wait = timeout): Promise<{ runs: Submission[]; rows: number; from: number; to: number }> => {
    const r = await fetch(`${root}.json?${query}`, { signal: AbortSignal.timeout(wait) }); if (!r.ok) throw new Error(`database: ${r.status}`);
    const rows = ((await r.json()) ?? {}) as Record<string, { t?: unknown } | null>, out: Submission[] = [], times = Object.values(rows).map((x) => x?.t).filter((t) => typeof t === 'number');
    // The database cannot work out ids itself: drop copies of somebody's run under a made-up one.
    for (const id in rows) { const s = parseRow(id, rows[id]); if (s && (await runId(s.code).catch(() => '')) === id) out.push(s); }
    return { runs: out, rows: Object.keys(rows).length, from: times.reduce((a, b) => Math.min(a, b), Infinity), to: times.reduce((a, b) => Math.max(a, b), 0) };
  };
  const by = (key: 's' | 't', o: Record<string, number>) => `orderBy="${key}"&` + Object.entries(o).map(([k, v]) => `${k}=${v}`).join('&');
  return {
    async read(since, limit, best = 0) {
      const newest = async () => {
        const a = await get(by('t', { startAt: since * 1000, limitToLast: limit })); if (a.rows < limit || a.runs.length > limit / 2) return a;
        const b = await get(by('t', { startAt: since * 1000, endAt: a.from - 1, limitToLast: limit })).catch(() => null); return b ? { ...a, runs: [...a.runs, ...b.runs] } : a; // somebody is pouring junk: look behind it once
      };
      const ask = [newest()];
      if (best) ask.push(get(by('s', { endAt: MAX_DOLLARS, limitToLast: best })), get(by('s', { startAt: DOOM_BASE / 2, limitToLast: best })));
      const got = await Promise.allSettled(ask), seen = new Map<string, Submission>(); if (!got.some((l) => l.status === 'fulfilled')) throw new Error('database: no answer');
      for (const l of got) if (l.status === 'fulfilled') for (const s of l.value.runs) seen.set(s.id, s);
      return [...seen.values()].sort((a, b) => a.at - b.at);
    },
    async add({ name, score, code, player }) {
      if (base === GAME.DB_URL && !globalThis.location) throw new Error('scripts and tests do not write on the real board');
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
    async one(id) { const r = await fetch(`${root}/${id}.json`, { signal: AbortSignal.timeout(timeout) }); return r.ok ? parseRow(id, await r.json())?.code ?? null : null; },
    async all(since) {
      const runs = new Map<string, Submission>(), page = 500; let from = since * 1000;
      for (let i = 0; i < 60; i++) {
        const got = await get(by('t', { startAt: from, limitToFirst: page }), 30_000); for (const s of got.runs) runs.set(s.id, s);
        if (got.rows < page) return { runs: [...runs.values()], readTo: Math.floor(Date.now() / 1000) };
        from = Math.max(got.to, from + 1); // junk counts too, or a page full of it would look like the end
      }
      return { runs: [...runs.values()], readTo: Math.floor(from / 1000) };
    },
  };
}
