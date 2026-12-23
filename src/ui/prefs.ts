/** What the interface remembers between visits. Same keys and format as the game's own store ('rud.' + key, JSON). No engine, no simulation: the menu needs this before either exists. */
import { GAME } from '../config.ts';
import { isDoom } from '../sim/score.ts';
import type { BoardEntry } from '../types.ts';

const get = <T>(k: string, d: T): T => { try { const v = localStorage.getItem('rud.' + k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } };
const set = (k: string, v: unknown): void => { try { localStorage.setItem('rud.' + k, JSON.stringify(v)); } catch { /* private mode: play on */ } };

export type Class = 'top' | 'doom';
export interface Own { score: number; code: string; }
type Row = Pick<BoardEntry, 'id' | 'name' | 'score' | 'at' | 'code' | 'verified' | 'mine'>;
/** What the player has been shown, or has worked out alone. */
export interface School { /** Runs in which the way to the ring ship was pointed out. */ shown: number; docked: boolean; /** Has flown to the Moon. */ left: boolean; }

/** Scores and replays only mean something within one version of the simulation. */
const V = `v${GAME.SIM_VERSION}`;
let invert = !!get<boolean>('invert', false), own = get<Partial<Record<Class, Own>>>(`own.${V}`, {}), school: School = { shown: 0, docked: false, left: false, ...get<Partial<School>>('school', {}) };

export const classOf = (score: number): Class => (isDoom(score) ? 'doom' : 'top');
export const prefs = {
  /** For people who fly planes: stick forward is nose down. In flight only, see input.ts. */
  get invert(): boolean { return invert; },
  set invert(v: boolean) { invert = v; set('invert', v); },
  get school(): Readonly<School> { return school; },
  learn(s: Partial<School>): void { school = { ...school, ...s }; set('school', school); },
  /** The player's best run of each class, with the replay, filed or not. */
  own(c: Class): Own | null { return own[c] ?? null; },
  keepOwn(score: number, code: string): void { const c = classOf(score); if (score > 0 && score > (own[c]?.score ?? 0)) { own = { ...own, [c]: { score, code } }; set(`own.${V}`, own); } },
  /** The same run under another name: links carry the name, so the code changes with it. */
  renamed(from: string, to: string): void { for (const c of ['top', 'doom'] as const) if (own[c]?.code === from) { own = { ...own, [c]: { ...own[c]!, code: to } }; set(`own.${V}`, own); } },
  /** Delivered to the public board (its own list, see net/leaderboard.ts). */
  filed(code: string): boolean { const l = get<Row[]>(`runs.${V}`, []); return Array.isArray(l) && l.some((e) => e?.code === code && e.verified); },
  /** The top of the board as it was last seen, so that a returning player never looks at an empty one. */
  seen(c: Class): Row[] { const l = get<Row[]>(`seen.${c}.${V}`, []); return Array.isArray(l) ? l.filter((e) => e && typeof e.score === 'number' && typeof e.code === 'string') : []; },
  see(c: Class, rows: readonly BoardEntry[]): void { set(`seen.${c}.${V}`, rows.map(({ id, name, score, at, code, verified, mine }) => ({ id, name, score, at, code, verified, mine }))); },
};
