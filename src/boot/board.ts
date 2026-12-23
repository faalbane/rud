/**
 * The leaderboard as the opening screen and the invoice need it: a file of a few kilobytes (head.json, see src/net/list.ts) that index.html has asked for already, the player's own runs, and one small
 * question to the database: has anybody filed something since that would belong up here? (The referee comes when GitHub's clock feels like it, a record should be there at once.) That is all most
 * visitors ever ask of it. Whoever opens the whole board, files a claim or wants to see a tape gets the real one (src/net/leaderboard.ts), with the simulation, the whole list and the database.
 */
import { GAME } from '../config.ts';
import type { BoardEntry } from '../types.ts';
import { isDoom } from '../sim/score.ts';
import { ADDRESSES, read, SHORT, type HeadFile } from '../net/list.ts';
import { inOrder, landed, own, wasSent } from '../net/own.ts';
import { boardFor, cleanName } from '../net/protocol.ts';
import type { DeepBoard, FullBoard } from '../net/leaderboard.ts';
import { sure } from './net.ts';

/** How long the short list is good for, ms. */
const FRESH = 120_000, NONE: HeadFile = { v: GAME.SIM_VERSION, updated: 0, top: [], doom: [], ranks: { top: [], doom: [], places: {} }, ask: { top: [1, 9e11], doom: [5e14, 1e15] } };
/** Ask for contenders if the referee was here longer ago than this (s), at most every so many ms, a little more seldom each time, and not in the first seconds, when there are better things to do. */
const LATE = 600, EVERY = 60_000, SETTLED = 3500;
/** One such question costs about 7 kB, ten gigabytes a month are free, and there are perhaps thirty visitors for every run that is filed. On a day with more runs than this only some of the visitors ask, the others see what the referee has. */
const CROWD = 800;
export interface BoardOptions { files?: readonly string[]; db?: string; /** The real one. */ deep?(changed: () => void, away: () => boolean): Promise<DeepBoard>; /** Is somebody looking at the board, or the opening screen? */ open?(): boolean; /** For tests: 0 to 1, whether this visitor asks on a busy day; when he may begin to, ms; how long the board waits for its code. */ luck?: number; settled?: number; wait?: number }

export function createBoard(o: BoardOptions = {}): FullBoard {
  let head: Promise<HeadFile | null> | null = null, at = 0, real: Promise<DeepBoard> | null = null; const db = o.db ?? GAME.DB_URL, luck = o.luck ?? Math.random();
  /** null: nobody answered. */
  const short = (): Promise<HeadFile | null> => { if (!head || Date.now() - at > FRESH) { const old = head; at = Date.now(); head = read('head', o.files ?? ADDRESSES).then((f) => f ?? NONE, async () => { at = Date.now() - FRESH + 15_000; return (await old) ?? null; }); } return head; };
  const changed = () => { globalThis.window?.dispatchEvent(new Event('rud:board')); }, away = () => o.open?.() === false;
  const deep = (): Promise<DeepBoard> => (real ??= (o.deep ?? (async (c, a) => (await sure('net/leaderboard.ts', () => import('../net/leaderboard.ts'))).createLeaderboard({ changed: c, away: a })))(changed, away).catch((e: unknown) => { real = null; throw e; }));
  /** Nobody looks at grey bars because of a line that carries nothing: after a while it has to go without him. When he does come, the board is drawn again. */
  const soon = async (): Promise<DeepBoard> => { let late = false; const him = deep(); him.then(() => { if (late) changed(); }, () => {}); return Promise.race([him, new Promise<never>((_, no) => setTimeout(() => { late = true; no(new Error('no line')); }, globalThis.navigator?.onLine === false ? 400 : o.wait ?? 9000))]); };
  /** What the database has said last, by class: rows as they stand there that the referee has not seen, and those of them that have been flown here. */
  const heard = { top: { at: 0, n: 0, rows: {} as Record<string, unknown>, good: [] as BoardEntry[] }, doom: { at: 0, n: 0, rows: {} as Record<string, unknown>, good: [] as BoardEntry[] } };
  /** Has somebody filed a run that would belong up here? Nobody waits for the answer, which is nearly always no: `changed` tells the screen when there is one more row to show. */
  const contenders = async (kind: 'top' | 'doom', f: HeadFile): Promise<void> => {
    const h = heard[kind], range = f.ask?.[kind], now = Date.now(); if (!db || !range || !(range[1] >= range[0]) || now / 1000 - f.updated < LATE || luck > CROWD / Math.max(f.day ?? 0, 1) || globalThis.navigator?.onLine === false) { h.good = []; return; }
    const known = new Set([...f[kind].map((e) => e.id), ...own.all().map((e) => e.id), ...(f.out ?? [])].map((id) => id.slice(0, SHORT)));
    if (now - h.at > EVERY * h.n && performance.now() > (o.settled ?? SETTLED)) {
      h.at = now; h.n++; const q = `orderBy="s"&startAt=${range[0]}&endAt=${range[1]}&limitToLast=${f[kind].length + 6}`;
      const r = await fetch(`${db.replace(/\/+$/, '')}/runs/${boardFor(globalThis.location?.hostname)}.json?${q}`, { signal: AbortSignal.timeout(6000) }); if (r.ok) h.rows = ((await r.json()) ?? {}) as Record<string, unknown>;
    }
    const rows = Object.fromEntries(Object.entries(h.rows).filter(([id]) => !known.has(id.slice(0, SHORT)))), had = h.good.length; h.good = Object.keys(rows).length ? await (await deep()).contenders(rows) : []; if (h.good.length !== had) changed();
  };
  /** The first few of a class, together with the player's own. */
  const first = async (doom: boolean, n: number): Promise<BoardEntry[]> => {
    const f = await short(), kind = doom ? 'doom' : 'top', mine = own.rows().filter((e) => isDoom(e.score) === doom), late = heard[kind].good; void contenders(kind, f ?? NONE).catch(() => {}); if (!f && !mine.length && !late.length) throw new Error('nobody answered');
    const ids = new Set(mine.map((e) => e.id)), had = [...new Map([...(f ?? NONE)[kind], ...late].map((e) => [e.id, e])).values()], there = new Set(had.map((e) => e.id)); return inOrder([...had.map((e) => ({ ...e, name: cleanName(e.name), mine: ids.has(e.id) })), ...mine.filter((e) => !there.has(e.id))]).slice(0, n);
  };
  if (globalThis.window && own.all().some((x) => !wasSent(x))) setTimeout(() => { void deep().catch(() => {}); }, o.settled ?? 9000); // filed on a day without a network: he sends it as soon as he is there
  /** The real one could not be had (no network, and it was never needed before): what this browser has filed is still there. */
  const alone = (ok: (e: BoardEntry) => boolean) => (e: unknown): BoardEntry[] => { const mine = own.rows().filter(ok); if (!mine.length) throw e; return mine; };
  /** The whole list has not come through, but the short one had: five rows are better than the claim that there are none. */
  const least = (doom: boolean) => async (l: BoardEntry[]): Promise<BoardEntry[]> => { const few = l.length < 5 ? await first(doom, 5).catch(() => l) : l; return few.length > l.length ? few : l; };
  return {
    top: async (n = 100) => (n <= 5 ? first(false, n) : soon().then((b) => b.top(n)).then(least(false), alone((e) => !isDoom(e.score)))),
    doom: async (n = 100) => (n <= 5 ? first(true, n) : soon().then((b) => b.doom(n)).then(least(true), alone((e) => isDoom(e.score)))),
    at: (place, n = 25) => soon().then((b) => b.at(place, n), alone((e) => !isDoom(e.score) && landed(e) === place)),
    recent: (n = 50) => soon().then((b) => b.recent(n), alone(() => true)),
    code: async (id) => own.all().find((e) => e.id === id)?.code ?? (await deep()).code(id),
    async rank(score, place = 0) {
      void deep().catch(() => {}); // an invoice is up: whoever files it now should not have to wait for the clerk
      const f = await short(); if (!f) return 0; const doom = isDoom(score), list = place ? doom ? [] : f.ranks.places[place] ?? [] : f.ranks[doom ? 'doom' : 'top'], known = new Set(list);
      const more = [...new Map([...heard[doom ? 'doom' : 'top'].good, ...own.rows()].map((e) => [e.id, e])).values()], n = 1 + list.filter((s) => s > score).length + more.filter((e) => e.score > score && !known.has(e.score) && isDoom(e.score) === doom && (!place || landed(e) === place)).length; return place && n > 25 ? 0 : n;
    },
    async submit(r, code) {
      const b = await soon().catch(() => null); if (b) return b.submit(r, code);
      own.keep({ id: `local-${Date.now()}`, name: cleanName(r.name), score: r.score, at: Math.floor(Date.now() / 1000), code, verified: false, where: r.place }); return { ok: false, accepted: 0, tried: 1, id: '' }; // sent when there is a network again
    },
  };
}
