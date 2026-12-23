/**
 * The leaderboard as the opening screen and the invoice need it: a file of a few kilobytes (head.json, see src/net/list.ts) that index.html has asked
 * for already, and the player's own runs. That is all most visitors ever ask of it. Whoever opens the whole board, files a claim or wants to see a tape
 * gets the real one (src/net/leaderboard.ts), which needs the simulation, the whole list and the database.
 */
import { GAME } from '../config.ts';
import type { BoardEntry } from '../types.ts';
import { isDoom } from '../sim/score.ts';
import { ADDRESSES, read, type HeadFile } from '../net/list.ts';
import { inOrder, landed, own } from '../net/own.ts';
import { cleanName } from '../net/protocol.ts';
import type { DeepBoard, FullBoard } from '../net/leaderboard.ts';

/** How long the short list is good for, ms: the referee comes round every ten minutes. */
const FRESH = 120_000, NONE: HeadFile = { v: GAME.SIM_VERSION, updated: 0, top: [], doom: [], ranks: { top: [], doom: [], places: {} } };
export interface BoardOptions { files?: readonly string[]; /** The real one. */ deep?(changed: () => void, away: () => boolean): Promise<DeepBoard>; /** Is somebody looking at the board? */ open?(): boolean }

export function createBoard(o: BoardOptions = {}): FullBoard {
  let head: Promise<HeadFile | null> | null = null, at = 0, real: Promise<DeepBoard> | null = null;
  /** null: nobody answered. */
  const short = (): Promise<HeadFile | null> => { if (!head || Date.now() - at > FRESH) { const old = head; at = Date.now(); head = read('head', o.files ?? ADDRESSES).then((f) => f ?? NONE, async () => { at = Date.now() - FRESH + 15_000; return (await old) ?? null; }); } return head; };
  const changed = () => { globalThis.window?.dispatchEvent(new Event('rud:board')); }, away = () => o.open?.() === false;
  const deep = (): Promise<DeepBoard> => (real ??= (o.deep ?? (async (c, a) => (await import('../net/leaderboard.ts')).createLeaderboard({ changed: c, away: a })))(changed, away).catch((e: unknown) => { real = null; throw e; }));
  /** The first few of a class, together with the player's own. */
  const first = async (doom: boolean, n: number): Promise<BoardEntry[]> => {
    const f = await short(), mine = own.rows().filter((e) => isDoom(e.score) === doom); if (!f && !mine.length) throw new Error('nobody answered');
    const had = (f ?? NONE)[doom ? 'doom' : 'top'], ids = new Set(mine.map((e) => e.id)), there = new Set(had.map((e) => e.id)); return inOrder([...had.map((e) => ({ ...e, name: cleanName(e.name), mine: ids.has(e.id) })), ...mine.filter((e) => !there.has(e.id))]).slice(0, n);
  };
  /** The real one could not be had (no network, and it was never needed before): what this browser has filed is still there. */
  const alone = (ok: (e: BoardEntry) => boolean) => (e: unknown): BoardEntry[] => { const mine = own.rows().filter(ok); if (!mine.length) throw e; return mine; };
  return {
    top: async (n = 100) => (n <= 5 ? first(false, n) : deep().then((b) => b.top(n), alone((e) => !isDoom(e.score)))),
    doom: async (n = 100) => (n <= 5 ? first(true, n) : deep().then((b) => b.doom(n), alone((e) => isDoom(e.score)))),
    at: (place, n = 25) => deep().then((b) => b.at(place, n), alone((e) => !isDoom(e.score) && landed(e) === place)),
    recent: (n = 50) => deep().then((b) => b.recent(n), alone(() => true)),
    code: async (id) => own.all().find((e) => e.id === id)?.code ?? (await deep()).code(id),
    async rank(score, place = 0) {
      const f = await short(); if (!f) return 0; const doom = isDoom(score), list = place ? doom ? [] : f.ranks.places[place] ?? [] : f.ranks[doom ? 'doom' : 'top'], known = new Set(list);
      const n = 1 + list.filter((s) => s > score).length + own.rows().filter((e) => e.score > score && !known.has(e.score) && isDoom(e.score) === doom && (!place || landed(e) === place)).length; return place && n > 25 ? 0 : n;
    },
    async submit(r, code) {
      const b = await deep().catch(() => null); if (b) return b.submit(r, code);
      own.keep({ id: `local-${Date.now()}`, name: cleanName(r.name), score: r.score, at: Math.floor(Date.now() / 1000), code, verified: false, where: r.place }); return { ok: false, accepted: 0, tried: 1, id: '' }; // sent when there is a network again
    },
  };
}
