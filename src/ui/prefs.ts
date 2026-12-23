/** What the interface remembers between visits. Same keys and format as the game's own store ('rud.' + key, JSON). No engine, no simulation: the menu needs this before either exists. */
import { store } from '../boot/settings.ts';
import { GAME } from '../config.ts';
import { isDoom } from '../sim/score.ts';
import type { BoardEntry } from '../types.ts';

const { get, set } = store;

export type Class = 'top' | 'doom';
export interface Own { score: number; code: string; }
type Row = Pick<BoardEntry, 'id' | 'name' | 'score' | 'at' | 'code' | 'verified' | 'mine'>;
/** What the player has been shown, or has worked out alone. */
export interface School { /** Runs in which the way to the ring ship was pointed out. */ shown: number; docked: boolean; /** Has flown to the Moon. */ left: boolean; /** Has worked these out: each hint is shown until its key has done its job once. */ turn: boolean; burn: boolean; aim: boolean; dive: boolean; /** Has waved a place off while the ship was already going down for it. */ on: boolean; shove: boolean; blast: boolean; }

export type Medal = 0 | 1 | 2 | 3;
/** What we know about somebody's history with a place. Short names: index.html reads this before any module is here. */
interface Been { /** Has come down there. */ v: 0 | 1; /** Best score, its medal and its replay. */ s: number; m: Medal; c: string; }

/** Scores and replays only mean something within one version of the simulation. */
const V = `v${GAME.SIM_VERSION}`;
const table = <T>(k: string): Record<string, T> => { const t = get<Record<string, T> | null>(k, null); return t && typeof t === 'object' && !Array.isArray(t) ? t : {}; };
let places = table<Been>(`places.${V}`), own: Partial<Record<Class, Own>> = table<Own>(`own.${V}`);
/** Read again before anything is written, and whenever another tab has written: two tabs share one memory. */
const again = (): void => { places = table(`places.${V}`); own = table(`own.${V}`); };
globalThis.window?.addEventListener('storage', (e) => { if (!e.key || /^rud\.(places|own)\./.test(e.key)) { again(); dispatchEvent(new Event('rud:stored')); } });
const been = (n: number): Been => places[n] ?? { v: 0, s: 0, m: 0, c: '' }, keep = (n: number, b: Been): void => { places = { ...places, [n]: b }; set(`places.${V}`, places); };
let invert = !!get<boolean>('invert', false), school: School = { shown: 0, docked: false, left: false, turn: false, burn: false, aim: false, dive: false, on: false, shove: false, blast: false, ...get<Partial<School>>('school', {}) };

export const classOf = (score: number): Class => (isDoom(score) ? 'doom' : 'top');
export const prefs = {
  /** For people who fly planes: stick forward is nose down. In flight only, see input.ts. */
  get invert(): boolean { return invert; },
  set invert(v: boolean) { invert = v; set('invert', v); },
  get school(): Readonly<School> { return school; },
  learn(s: Partial<School>): void { school = { ...school, ...s }; set('school', school); },
  /** Came down at this place (1..239): from now on it offers DROP IN. */
  visit(n: number): void { again(); if (n > 0 && n < 240 && !places[n]?.v) keep(n, { ...been(n), v: 1 }); },
  visited(): number[] { return Object.keys(places).filter((n) => places[n]?.v).map(Number); },
  /** A run at this place is over. Medals only ever go up. True if nobody here has done better there (nobody = you). */
  keepBest(n: number, score: number, medal: Medal, code: string): boolean { if (!(n > 0 && n < 240) || !(score > 0)) return false; again(); const b = been(n), better = score > b.s; keep(n, { v: 1, s: better ? score : b.s, c: better ? code : b.c, m: Math.max(b.m, medal) as Medal }); return better; },
  best(n: number): { score: number; medal: Medal; code: string } | null { const b = places[n]; return b && b.s > 0 ? { score: b.s, medal: b.m, code: b.c } : null; },
  medal(n: number): Medal { return places[n]?.m ?? 0; },
  /** The player's best run of each class, with the replay, filed or not. */
  own(c: Class): Own | null { return own[c] ?? null; },
  keepOwn(score: number, code: string): void { again(); const c = classOf(score); if (score > 0 && score > (own[c]?.score ?? 0)) { own = { ...own, [c]: { score, code } }; set(`own.${V}`, own); } },
  /** The same run under another name: links carry the name, so the code changes with it. */
  renamed(from: string, to: string): void { again(); for (const c of ['top', 'doom'] as const) if (own[c]?.code === from) { own = { ...own, [c]: { ...own[c]!, code: to } }; set(`own.${V}`, own); } for (const n of Object.keys(places)) if (places[n].c === from) keep(+n, { ...places[n], c: to }); },
  /** Delivered to the public board (its own list, see net/own.ts). */
  filed(code: string): boolean { const l = get<Row[]>(`runs.${V}`, []); return Array.isArray(l) && l.some((e) => e?.code === code && ((e as { sent?: boolean }).sent ?? e.verified)); },
  /** The top of the board as it was last seen, so that a returning player never looks at an empty one. */
  seen(c: Class): Row[] { const l = get<Row[]>(`seen.${c}.${V}`, []); return Array.isArray(l) ? l.filter((e) => e && typeof e.score === 'number' && typeof e.code === 'string') : []; },
  see(c: Class, rows: readonly BoardEntry[]): void { set(`seen.${c}.${V}`, rows.map(({ id, name, score, at, code, verified, mine }) => ({ id, name, score, at, code, verified, mine }))); },
};
