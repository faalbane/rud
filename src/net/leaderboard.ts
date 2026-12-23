import { peek } from '../boot/link.ts';
import { GAME } from '../config.ts';
import { isDoom } from '../sim/score.ts';
import type { Leaderboard } from '../contracts.ts';
import type { BoardEntry, Replay } from '../types.ts';
import { firebaseFeed, runId, type Feed } from './feed.ts';
import { copyFinder } from './copies.ts';
import { cleanName, type Submission } from './protocol.ts';

/** Where a run came down: the referee knows, until then its own header says so. */
export const landed = (e: { code: string; where?: number }): number => e.where ?? peek(e.code)?.place ?? 0;
/** What the screens get: rows without a code can be looked up when somebody wants to see them. */
export interface FullBoard extends Leaderboard { code(id: string): Promise<string | null>; }
/** Written to the repo's `data` branch by .github/workflows/board.yml after re-simulating every entry. */
export interface BoardFile { v: number; updated: number; top: BoardEntry[]; doom: BoardEntry[]; recent: BoardEntry[]; /** The best that came down at a place, by its number. Only the first few have their code, the rest is asked for by id. */ places?: Record<string, BoardEntry[]>; /** Ids of runs that did not earn what they claimed. */ bad?: string[]; /** Taken off by moderation.json. */ hide?: { runs: string[]; names: string[]; players: string[] }; }

const RAW = `https://raw.githubusercontent.com/${GAME.GITHUB_USER}/${GAME.GITHUB_REPO}/data/board.json`;
const MIRROR = `https://cdn.jsdelivr.net/gh/${GAME.GITHUB_USER}/${GAME.GITHUB_REPO}@data/board.json`;
const KEEP_OWN = 20, SHOWN = 100, RANKED = 200, /** flights per look, and per visit */ VERIFY_MAX = 6, VERIFY_ALL = 40;
/** What one visitor downloads at most: the newest runs, and the best of each class when the referee's list is older than LATE seconds. A run is about half a kilobyte. */
const NEWEST = 40, BEST = 25, LATE = 3600;
/** Per season: a run from an older simulation neither replays nor compares. */
const RUNS = `runs.v${GAME.SIM_VERSION}`;

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('rud.' + k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('rud.' + k, JSON.stringify(v)); } catch { /* private mode: play on */ } },
};

export interface LeaderboardOptions { feed?: Feed | null; sources?: string[]; verify?: Verify; }
/** late: nobody got round to it. */
type Verify = (code: string) => Promise<{ ok: boolean; score: number; place: string; late?: boolean }>;

export function createLeaderboard(o: LeaderboardOptions = {}): FullBoard {
  const feed = o.feed !== undefined ? o.feed : GAME.DB_URL ? firebaseFeed(GAME.DB_URL) : null, sources = o.sources ?? [RAW, MIRROR];
  const verify = o.verify ?? workerVerify();
  let file: Promise<BoardFile> | null = null, fileAt = 0, fresh: Promise<Submission[]> | null = null, freshAt = 0, seenTo = 0, listed = false, answered = false;
  /** Every fresh run seen so far: after the first time only newer ones are asked for. */
  const heard = new Map<string, Submission>();
  /** Runs flown again right here: whether they earned what they claim. */
  const checked = new Map<string, { ok: boolean; place: string }>(), inAir = new Map<string, Promise<void>>(), finder = copyFinder(); let flights = 0;
  /** Fly it, once, whoever asks. No verdict (too slow, worker gone): some other time. Running is not enough, it must earn what it claims. */
  const check = (s: Submission): Promise<void> => {
    let p = inAir.get(s.id); if (!p) { flights++; p = verify(s.code).then((r) => { if (!r.late) checked.set(s.id, { ok: r.ok && r.score === s.score, place: r.place }); }, () => {}).finally(() => inAir.delete(s.id)); inAir.set(s.id, p); }
    return p;
  };

  /** Who this browser is on the board: a random number, nothing about the person. */
  const player = (): string => {
    const saved = store.get<unknown>('player', null); if (typeof saved === 'string' && /^[0-9a-f]{24}$/.test(saved)) return saved;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); store.set('player', id); return id;
  };
  const own = (): BoardEntry[] => store.get<BoardEntry[]>(RUNS, []).filter((e) => e && typeof e.score === 'number' && typeof e.code === 'string');

  const snapshot = (): Promise<BoardFile> => {
    if (file && Date.now() - fileAt < 60_000) return file;
    fileAt = Date.now();
    return (file = (async () => {
      for (const url of sources) {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
          if (!r.ok) continue;
          const f = (await r.json()) as BoardFile; listed = true;
          if (f.v === GAME.SIM_VERSION && Array.isArray(f.top) && Array.isArray(f.doom) && Array.isArray(f.recent)) return f;
        } catch { /* next source */ }
      }
      fileAt = 0; // do not cache a failure
      return { v: GAME.SIM_VERSION, updated: 0, top: [], doom: [], recent: [] };
    })());
  };

  /** Submissions the referee has not seen yet, straight from the database. Unverified. */
  const pending = (): Promise<Submission[]> => {
    if (fresh && Date.now() - freshAt < 20_000) return fresh;
    freshAt = Date.now();
    return (fresh = (async () => {
      const f = await snapshot(); if (!feed) return [];
      try {
        const first = !seenTo, late = Date.now() / 1000 - f.updated > LATE;
        for (const x of await feed.read(first ? Math.max(0, f.updated - 900) : seenTo, NEWEST, first && late ? BEST : 0)) { heard.set(x.id, x); seenTo = Math.max(seenTo, x.at); }
        answered = true;
      } catch { freshAt = Date.now() - 15_000; /* no answer: ask again soon */ }
      const known = new Set([...f.top, ...f.doom, ...f.recent].map((e) => e.id).concat(f.bad ?? [], f.hide?.runs ?? [])), names = new Set(f.hide?.names), players = new Set(f.hide?.players);
      return [...heard.values()].filter((x) => !known.has(x.id) && !names.has(x.name.toLowerCase()) && !players.has(x.pub) && checked.get(x.id)?.ok !== false).sort((x, y) => x.at - y.at);
    })());
  };

  const entry = (s: Submission, verified: boolean, place?: string): BoardEntry => ({ id: s.id, name: s.name, score: s.score, at: s.at, code: s.code, verified, place, where: landed(s), pub: s.pub });
  const merge = (lists: BoardEntry[][]): BoardEntry[] => {
    const mine = new Set(own().map((e) => e.id)), by = new Map<string, BoardEntry>(), codes = new Set<string>();
    for (const l of lists) for (const e of l) { if (by.has(e.id) || codes.has(e.code)) continue; if (e.code) codes.add(e.code); by.set(e.id, { ...e, name: cleanName(e.name), mine: e.mine || mine.has(e.id) }); }
    return [...by.values()];
  };

  /** One class of the board, or one place of it: the referee's list + fresh runs re-simulated right here + the player's own. */
  const ranked = async (doom: boolean, limit: number, at = 0): Promise<BoardEntry[]> => {
    const here = (e: { code: string; score: number; where?: number }) => isDoom(e.score) === doom && (!at || landed(e) === at);
    const [f, p] = await Promise.all([snapshot(), pending()]), list = at ? f.places?.[at] ?? f.top.filter(here) : doom ? f.doom : f.top;
    const cut = list.length >= limit ? list[limit - 1].score : 0, good: BoardEntry[] = [], bold: Submission[] = [], fair = (s: Submission) => { const c = checked.get(s.id); if (c?.ok && !finder.source(s, [...list.filter((e) => e.code), ...p])) good.push(entry(s, true, c.place)); };
    // Only a run that would make the list is worth flying here; the rest wait for the referee. In turns the boldest claim and the oldest one, so that fakes cannot crowd out the honest.
    for (const s of p) if (here(s) && s.score > cut) { if (checked.has(s.id)) fair(s); else bold.push(s); }
    const old = [...bold], turns = new Set<Submission>(); bold.sort((a, b) => b.score - a.score); old.forEach((s, i) => { turns.add(bold[i]); turns.add(s); });
    for (const s of [...turns].slice(0, Math.min(VERIFY_MAX, VERIFY_ALL - flights))) {
      if (!checked.has(s.id)) await check(s); fair(s);
    }
    const mine = own().filter(here); if (!listed && !answered && !mine.length) throw new Error('nobody answered'); // not the same as an empty board
    // One place per player, like the referee does it.
    const me = player(), rows = merge([list, good, mine.map((e) => ({ ...e, pub: me }))]).sort((a, b) => b.score - a.score || a.at - b.at), who = new Set<string>();
    return rows.filter((e) => { const k = `${e.pub ?? e.id}|${e.name}`; return !who.has(k) && who.add(k); }).slice(0, limit);
  };

  const api: FullBoard = {
    top: (limit = SHOWN) => ranked(false, limit),
    doom: (limit = SHOWN) => ranked(true, limit),
    at: (place, limit = 25) => ranked(false, limit, place),
    code: async (id) => { for (const e of own()) if (e.id === id) return e.code; return feed ? feed.one(id) : null; },
    async recent(limit = 50) {
      const [f, p] = await Promise.all([snapshot(), pending()]); if (!listed && !answered && !own().length) throw new Error('nobody answered');
      return merge([f.recent, p.filter((s) => checked.get(s.id)?.ok !== false).map((s) => entry(s, checked.get(s.id)?.ok ?? false, checked.get(s.id)?.place)), own()]).sort((a, b) => b.at - a.at).slice(0, limit);
    },
    async submit(r: Replay, code: string) {
      const name = cleanName(r.name), id = await runId(code).catch(() => 'local-' + Date.now());
      const runs = [{ id, name, score: r.score, at: Math.floor(Date.now() / 1000), code, verified: false, mine: true, where: r.place } as BoardEntry, ...own().filter((e) => e.id !== id && e.code !== code)];
      store.set(RUNS, runs.sort((a, b) => b.score - a.score).slice(0, KEEP_OWN));
      const { ok } = feed ? await feed.add({ name, score: r.score, code, player: player() }) : { ok: false };
      if (ok) store.set(RUNS, own().map((e) => (e.id === id ? { ...e, verified: true } : e)));
      fresh = null;
      return { ok, accepted: +ok, tried: 1, id };
    },
    async rank(score: number) {
      const t = await ranked(isDoom(score), RANKED).catch(() => null); if (!t || (!listed && !answered)) return 0; // who knows
      return 1 + t.filter((e) => e.score > score).length;
    },
  };
  return api;
}

/** Re-simulates candidate replays off the main thread, one at a time. */
function workerVerify(): Verify {
  let w: Worker | null = null, n = 0;
  const waiting = new Map<number, (r: Awaited<ReturnType<Verify>>) => void>();
  return (code) => new Promise((resolve) => {
    const id = ++n, fail = { ok: false, score: 0, place: '', late: true };
    if (!w) {
      w = new Worker(new URL('../sim/verify.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (m: MessageEvent<{ id: number; ok: boolean; score: number; place: string }>) => { waiting.get(m.data.id)?.(m.data); waiting.delete(m.data.id); };
      w.onerror = () => { for (const f of waiting.values()) f(fail); waiting.clear(); w = null; };
    }
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve(fail); }, 45_000);
    w.postMessage({ id, code });
  });
}
