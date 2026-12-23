/**
 * The whole leaderboard, for whoever opens it: the referee's list (src/net/list.ts) at once, then what has come in since he last looked, straight from the
 * database and flown again right here before it gets a place. Nothing here is waited for: the first answer is what is known already, `changed` says that there is more.
 */
import { GAME } from '../config.ts';
import { isDoom } from '../sim/score.ts';
import type { Leaderboard } from '../contracts.ts';
import type { BoardEntry, Replay } from '../types.ts';
import { firebaseFeed, parseRow, runId, type Feed } from './feed.ts';
import { copyFinder } from './copies.ts';
import { ADDRESSES, read, SHORT, type BoardFile } from './list.ts';
import { inOrder, landed, own, wasSent } from './own.ts';
import { cleanName, type Submission } from './protocol.ts';

/** What the screens get: rows without a code can be looked up when somebody wants to see them. */
export interface FullBoard extends Leaderboard { code(id: string): Promise<string | null>; }
/** Without rank(): that takes no more than the opening screen has, see src/boot/board.ts. */
export type DeepBoard = Omit<FullBoard, 'rank'> & {
  /** Rows of the database that would belong on the opening screen: those that have been flown here and are what they say. The others are flown now, a few of them, and `changed` follows. */ contenders(rows: Record<string, unknown>): Promise<BoardEntry[]>;
  /** Everything that was asked for has been answered and flown. */ quiet(): Promise<void>;
};

/** Flights per look, and per visit. */
const SHOWN = 100, VERIFY_MAX = 6, VERIFY_ALL = 40, /** For the opening screen, where nobody has asked for anything. */ VERIFY_FEW = 3;
/** What one visitor asks of the database: the newest runs, fewer on a day with more than so many of them, and the best of each class when the referee is late (seconds). A run is about half a kilobyte. */
const NEWEST = 40, FEWER = 12, BUSY = 2000, BEST = 25, LATE = 3600, /** seconds before the referee's last look: his clock is not the database's */ OVERLAP = 120;
/** How long the list waits for the database before it is shown without it, ms. */
const BLINK = 600;

export interface LeaderboardOptions { feed?: Feed | null; files?: readonly string[]; verify?: Verify; /** There is something new to show. */ changed?(): void; /** Nobody is looking: no flights for now. */ away?(): boolean }
/** late: nobody got round to it. */
type Verify = (code: string) => Promise<{ ok: boolean; score: number; place: string; late?: boolean }>;

export function createLeaderboard(o: LeaderboardOptions = {}): DeepBoard {
  const feed = o.feed !== undefined ? o.feed : GAME.DB_URL ? firebaseFeed(GAME.DB_URL) : null, from = o.files ?? ADDRESSES, verify = o.verify ?? workerVerify(), changed = () => o.changed?.();
  let file: Promise<BoardFile> | null = null, fileAt = 0, fresh: Promise<void> | null = null, freshAt = 0, seenTo = 0, listed = false, answered = false;
  /** Every fresh run seen so far: after the first time only newer ones are asked for. */
  const heard = new Map<string, Submission>();
  /** Runs flown again right here: whether they earned what they claim. */
  const checked = new Map<string, { ok: boolean; place: string }>(), finder = copyFinder(), waiting: Submission[] = []; let flights = 0, flying: Promise<void> | null = null;

  const snapshot = (): Promise<BoardFile> => {
    if (file && Date.now() - fileAt < 60_000) return file; fileAt = Date.now(); const none: BoardFile = { v: GAME.SIM_VERSION, updated: 0, top: [], doom: [], recent: [] };
    return (file = read('board', from).then((f) => { listed = true; return f ?? none; }, () => { fileAt = 0; /* do not cache a failure */ return none; }));
  };
  /** Submissions the referee has not seen yet, straight from the database. Unverified. */
  const ask = (): Promise<void> => {
    if (!feed || (fresh && Date.now() - freshAt < 20_000)) return fresh ?? Promise.resolve(); freshAt = Date.now();
    return (fresh = (async () => {
      const f = await snapshot(), first = !seenTo, late = Date.now() / 1000 - f.updated > LATE, n = heard.size;
      try { for (const x of await feed.read(first ? Math.max(0, f.updated - OVERLAP) : seenTo, (f.day ?? 0) > BUSY ? FEWER : NEWEST, first && late ? BEST : 0)) { heard.set(x.id, x); seenTo = Math.max(seenTo, x.at); } answered = true; }
      catch { freshAt = Date.now() - 15_000; /* no answer: ask again soon */ } if (heard.size > n) changed();
    })());
  };
  const pending = (f: BoardFile): Submission[] => {
    const known = new Set([f.top, f.doom, f.recent, ...Object.values(f.places ?? {})].flat().map((e) => e.id).concat(f.hide?.runs ?? [])), bad = new Set(f.bad?.map((id) => id.slice(0, SHORT))), names = new Set(f.hide?.names), players = new Set(f.hide?.players);
    return [...heard.values()].filter((x) => !known.has(x.id) && !bad.has(x.id.slice(0, SHORT)) && !names.has(x.name.toLowerCase()) && !players.has(x.pub) && checked.get(x.id)?.ok !== false).sort((x, y) => x.at - y.at);
  };
  /** Both of them, but nobody looks at an empty screen because the database is slow. */
  const look = async (): Promise<{ f: BoardFile; p: Submission[] }> => { const f = await snapshot(), asked = ask(); if (listed && f.updated) await Promise.race([asked, new Promise((ok) => setTimeout(ok, BLINK))]); else await asked; if (!listed && !answered && !own.all().length) throw new Error('nobody answered'); /* not the same as an empty board */ return { f, p: pending(f) }; };

  /** One flight after the other, in the background. No verdict (too slow, worker gone): some other time. Running is not enough, a run must earn what it claims. In turns the boldest claim and the oldest one, so that fakes cannot crowd out the honest. */
  const fly = (l: Submission[], most = VERIFY_MAX): void => {
    const bold = l.filter((s) => !checked.has(s.id) && !waiting.includes(s)), old = [...bold], turns = new Set<Submission>(); bold.sort((a, b) => b.score - a.score); old.forEach((s, i) => { turns.add(bold[i]); turns.add(s); });
    for (const s of [...turns].slice(0, Math.max(0, most - waiting.length))) waiting.push(s);
    flying ??= (async () => { let s: Submission | undefined; while ((s = waiting[0]) && flights < VERIFY_ALL && !o.away?.()) { flights++; const r = await verify(s.code).catch(() => null); if (r && !r.late) checked.set(s.id, { ok: r.ok && r.score === s.score, place: r.place }); waiting.shift(); if (r && !r.late) changed(); } waiting.length = 0; })().finally(() => { flying = null; });
  };
  const entry = (s: Submission): BoardEntry => ({ id: s.id, name: s.name, score: s.score, at: s.at, code: s.code, verified: !!checked.get(s.id)?.ok, place: checked.get(s.id)?.place, where: landed(s), pub: s.pub });
  const merge = (lists: BoardEntry[][]): BoardEntry[] => {
    const mine = new Set(own.all().map((e) => e.id)), by = new Map<string, BoardEntry>(), codes = new Set<string>();
    for (const l of lists) for (const e of l) { if (by.has(e.id) || (e.code && codes.has(e.code))) continue; if (e.code) codes.add(e.code); by.set(e.id, { ...e, name: cleanName(e.name), mine: e.mine || mine.has(e.id) }); }
    return [...by.values()];
  };
  /** One class of the board, or one place of it: the referee's list + fresh runs that have been flown right here + the player's own. */
  const ranked = async (doom: boolean, limit: number, at = 0): Promise<BoardEntry[]> => {
    const { f, p } = await look(), here = (e: { code: string; score: number; where?: number }) => isDoom(e.score) === doom && (!at || landed(e) === at), list = at ? f.places?.[at] ?? f.top.filter(here) : doom ? f.doom : f.top, cut = list.length >= limit ? list[limit - 1].score : 0;
    // Only a run that would make the list is worth flying here; the rest wait for the referee.
    const claims = p.filter((s) => here(s) && s.score > cut), rivals = [...list.filter((e) => e.code), ...p]; fly(claims);
    return inOrder(merge([list, claims.filter((s) => checked.get(s.id)?.ok && !finder.source(s, rivals)).map(entry), own.rows().filter(here)])).slice(0, limit);
  };
  /** What never arrived, because there was no network that day. A phone says it is online again before it is, so once is not enough. */
  let sending: Promise<void> | null = null, pause = 5000, later = 0; const refused = new Set<string>(), left = () => own.all().filter((x) => !wasSent(x) && !refused.has(x.code));
  const send = (): Promise<void> => (sending ??= (async () => { if (feed) for (const e of left().slice(0, 5)) { const r = await feed.add({ name: e.name, score: e.score, code: e.code, player: own.player() }).catch(() => null); if (r?.no) refused.add(e.code); else if (!r?.ok) break; else { own.arrived(e.code, r.id); pause = 5000; } } })().finally(() => {
    sending = null; if (!feed || !globalThis.window || !left().length) return; clearTimeout(later); later = window.setTimeout(() => { void send(); }, pause); pause = Math.min(pause * 2, 600_000);
  }));
  void send(); globalThis.window?.addEventListener('online', () => { pause = 5000; void send(); });

  return {
    top: (limit = SHOWN) => ranked(false, limit),
    doom: (limit = SHOWN) => ranked(true, limit),
    at: (place, limit = 25) => ranked(false, limit, place),
    code: async (id) => own.all().find((e) => e.id === id)?.code ?? heard.get(id)?.code ?? (await read('tapes', from).catch(() => null))?.codes[id] ?? (feed ? feed.one(id) : null),
    async recent(limit = 50) {
      const { f, p } = await look(), best = [false, true].map((d) => (d ? f.doom : f.top)[0]?.score ?? 0), wild = p.filter((s) => !checked.has(s.id) && s.score > best[+isDoom(s.score)]); fly(wild); // the world record is flown before anybody hears of it
      return merge([f.recent, p.filter((s) => !wild.includes(s)).map(entry), own.rows()]).sort((a, b) => b.at - a.at).slice(0, limit);
    },
    async submit(r: Replay, code: string) {
      const name = cleanName(r.name), id = await runId(code).catch(() => 'local-' + Date.now()); own.keep({ id, name, score: r.score, at: Math.floor(Date.now() / 1000), code, verified: false, where: r.place });
      const { ok } = feed ? await feed.add({ name, score: r.score, code, player: own.player() }) : { ok: false }; if (ok) own.arrived(code, id); else void send(); fresh = null; return { ok, accepted: +ok, tried: 1, id };
    },
    async contenders(rows) {
      const l: Submission[] = []; for (const id in rows) { const s = parseRow(id, rows[id]); if (s && (checked.has(id) || (await runId(s.code).catch(() => '')) === id)) l.push(s); }
      fly(l, VERIFY_FEW); return l.filter((s) => checked.get(s.id)?.ok && !finder.source(s, l)).map(entry);
    },
    async quiet() { do { await sending; await fresh; await flying; } while (flying || sending); },
  };
}

/** Re-simulates candidate replays off the main thread, one at a time. The worker holds a whole simulation, so it goes home when there is nothing left to do. */
function workerVerify(): Verify {
  let w: Worker | null = null, n = 0, home = 0;
  const waiting = new Map<number, (r: Awaited<ReturnType<Verify>>) => void>(), rest = () => { clearTimeout(home); home = window.setTimeout(() => { if (!waiting.size) { w?.terminate(); w = null; } }, 8000); };
  return (code) => new Promise((resolve) => {
    const id = ++n, fail = { ok: false, score: 0, place: '', late: true };
    if (!w) {
      w = new Worker(new URL('../sim/verify.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (m: MessageEvent<{ id: number; ok: boolean; score: number; place: string }>) => { waiting.get(m.data.id)?.(m.data); waiting.delete(m.data.id); rest(); };
      w.onerror = () => { for (const f of waiting.values()) f(fail); waiting.clear(); w = null; };
    }
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) { resolve(fail); rest(); } }, 45_000);
    w.postMessage({ id, code });
  });
}
