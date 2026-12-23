/**
 * The referee's files, written by .github/workflows/board.yml whenever GitHub's clock starts it (ten minutes or some hours apart) and served by GitHub for nothing, however many people come:
 *   head.json   a few kilobytes that every visitor gets with the opening screen: the first rows of each class, and what a score has to beat
 *   board.json  the whole list, for whoever opens the leaderboard
 *   tapes.json  the replays of all its rows, for whoever wants to watch one of the lower ones
 * The database is only asked for what is newer than them: ten gigabytes a month are free there, and fifty thousand visitors a day would eat them in a week.
 */
import { GAME } from '../config.ts';
import type { BoardEntry } from '../types.ts';

export interface HeadFile {
  v: number; /** Everything before this moment has been judged, unix seconds. */ updated: number; /** Runs filed a day, going by the last hours. */ day?: number; top: BoardEntry[]; doom: BoardEntry[];
  /** Scores alone, best first, as far down as the list goes. places by their numbers. */ ranks: { top: number[]; doom: number[]; places: Record<string, number[]> };
  /** Between which claims a run would belong into the first rows, if the referee had seen it already. */ ask?: Record<'top' | 'doom', [from: number, to: number]>; /** How the ids of those begin that he has seen there, and that do not. */ out?: string[];
}
/** Rows further down come without their code: it is in tapes.json. */
export interface BoardFile {
  v: number; /** Everything before this moment has been judged, unix seconds. */ updated: number; top: BoardEntry[]; doom: BoardEntry[]; recent: BoardEntry[]; /** The best that came down at a place, by its number. */ places?: Record<string, BoardEntry[]>;
  /** Runs filed a day, going by the last hours: on a busy day everybody asks the database for less. */ day?: number;
  /** How the ids of runs begin that did not earn what they claimed. */ bad?: string[]; /** Taken off by moderation.json. */ hide?: { runs: string[]; names: string[]; players: string[] };
}
export interface TapeFile { v: number; codes: Record<string, string> }
export interface Files { head: HeadFile; board: BoardFile; tapes: TapeFile }
/** So much of an id is enough to know a fake by. */
export const SHORT = 12;

/** Fresh ones first. The second address is the copy that came with the game itself: old, but it is there when the first one says that too many people have asked. */
export const ADDRESSES = [`https://raw.githubusercontent.com/${GAME.GITHUB_USER}/${GAME.GITHUB_REPO}/data/`, './board/'];
/** Whatever is not what it should be is left out: one odd row must not cost anybody the whole board. */
const pick = <T>(ok: (x: unknown) => T | null) => (l: unknown): T[] => (Array.isArray(l) ? l.map(ok).filter((x): x is T => x !== null) : []), text = (x: unknown): string | null => (typeof x === 'string' ? x : null), num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const rows = pick((x): BoardEntry | null => { const e = x as BoardEntry; return e && typeof e === 'object' && text(e.id) && num(e.score) && num(e.at) !== null ? { ...e, name: text(e.name) ?? '', code: text(e.code) ?? '', place: text(e.place) ?? undefined, where: num(e.where) ?? undefined, pub: text(e.pub) ?? undefined, verified: e.verified === true } : null; }), nums = pick(num), words = pick(text);
const each = <T>(x: unknown, f: (v: unknown) => T): Record<string, T> => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, f(v)])) : {}), range = (x: unknown): [number, number] => { const [a, b] = nums(x); return b === undefined ? [1, 0] : [a, b]; };
const tidy: { [K in keyof Files]: (f: Files[K]) => Files[K] } = {
  head: (f) => ({ v: f.v, updated: num(f.updated) ?? 0, day: num(f.day) ?? 0, top: rows(f.top), doom: rows(f.doom), ranks: { top: nums(f.ranks?.top), doom: nums(f.ranks?.doom), places: each(f.ranks?.places, nums) }, ask: { top: range(f.ask?.top), doom: range(f.ask?.doom) }, out: words(f.out) }),
  board: (f) => ({ v: f.v, updated: num(f.updated) ?? 0, day: num(f.day) ?? 0, top: rows(f.top), doom: rows(f.doom), recent: rows(f.recent), places: each(f.places, rows), bad: words(f.bad), hide: { runs: words(f.hide?.runs), names: words(f.hide?.names), players: words(f.hide?.players) } }),
  tapes: (f) => ({ v: f.v, codes: each(f.codes, (c) => text(c) ?? '') }),
};
/** The file, null if there is one but from another season (nobody has filed anything yet), or an exception if nobody answers. */
export async function read<K extends keyof Files>(what: K, from: readonly string[] = ADDRESSES, wait = 5000): Promise<Files[K] | null> {
  let answered = false;
  for (const a of from) {
    try { const r = await fetch(a.startsWith('data:') ? a : `${a}${what}.json`, { signal: AbortSignal.timeout(wait) }); if (!r.ok) continue; const f = (await r.json()) as Files[K]; if (f?.v !== GAME.SIM_VERSION) { answered ||= typeof f?.v === 'number'; continue; } return tidy[what](f); } catch { /* the next one */ }
  }
  if (answered) return null; throw new Error('nobody answered');
}
