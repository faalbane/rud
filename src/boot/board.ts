/**
 * The leaderboard, but quick. The real one (src/net/leaderboard.ts) re-flies fresh runs before it shows them and therefore needs the
 * whole simulation; the opening screen wants eight names in the first second. Until the real one has given its first answer, this
 * reads the referee's list by itself and adds the player's own runs.
 */
import { GAME } from '../config.ts';
import type { BoardEntry } from '../types.ts';
import { isDoom } from '../sim/score.ts';
import { cleanName } from '../net/protocol.ts';
import type { FullBoard } from '../net/leaderboard.ts';
import { peek } from './link.ts';
import { sure } from './net.ts';
import { store } from './settings.ts';

/** index.html asks for this very address before any script runs, see vite.config.ts. */
export const BOARD_URL = `https://raw.githubusercontent.com/${GAME.GITHUB_USER}/${GAME.GITHUB_REPO}/data/board.json`;
interface Lists { top: BoardEntry[]; doom: BoardEntry[]; recent: BoardEntry[]; places?: Record<string, BoardEntry[]> }
const landed = (e: BoardEntry): number => e.where ?? peek(e.code)?.place ?? 0;

export function createQuickBoard(): FullBoard {
  let real: FullBoard | null = null;
  const arriving = sure('net/leaderboard.ts', () => import('../net/leaderboard.ts')).then((m) => { const b = m.createLeaderboard(); void Promise.all([b.top(8), b.doom(8)]).then(() => { real = b; }, () => { real = b; }); return b; });
  arriving.catch(() => {}); // whoever asks gets the reason
  const list: Promise<Lists | null> = fetch(BOARD_URL, { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)).then((f: (Lists & { v: number }) | null) => (f && f.v === GAME.SIM_VERSION && Array.isArray(f.top) && Array.isArray(f.doom) && Array.isArray(f.recent) ? f : null)).catch(() => null);
  const own = (): BoardEntry[] => { const l = store.get<BoardEntry[]>(`runs.v${GAME.SIM_VERSION}`, []); return Array.isArray(l) ? l.filter((e) => e && typeof e.score === 'number' && typeof e.code === 'string') : []; };
  /** From the referee's list, or null: ask the real one. */
  const quick = async (kind: 'top' | 'doom' | 'recent' | number): Promise<BoardEntry[] | null> => {
    if (real) return null; const f = await list; if (!f) return null;
    const mine = own(), pub = store.get<string>('player', ''), ids = new Set(mine.map((e) => e.id)), had = typeof kind === 'number' ? f.places?.[kind] ?? f.top.filter((e) => landed(e) === kind) : f[kind], rows: BoardEntry[] = had.map((e) => ({ ...e, name: cleanName(e.name), mine: ids.has(e.id) })), there = new Set(rows.map((e) => e.id));
    for (const e of mine) if (!there.has(e.id) && (kind === 'recent' || (isDoom(e.score) === (kind === 'doom') && (typeof kind !== 'number' || landed(e) === kind)))) rows.push({ ...e, pub, mine: true });
    if (kind === 'recent') return rows.sort((a, b) => b.at - a.at);
    const who = new Set<string>(); return rows.sort((a, b) => b.score - a.score || a.at - b.at).filter((e) => { const k = `${e.pub ?? e.id}|${e.name}`; return !who.has(k) && who.add(k); }); // one place per player, like the real one
  };
  const full = async (): Promise<FullBoard> => real ?? arriving;
  return {
    top: async (n = 100) => (await quick('top'))?.slice(0, n) ?? (await full()).top(n),
    at: async (place, n = 25) => (await quick(place))?.slice(0, n) ?? (await full()).at(place, n),
    code: async (id) => own().find((e) => e.id === id)?.code ?? (await full()).code(id),
    doom: async (n = 100) => (await quick('doom'))?.slice(0, n) ?? (await full()).doom(n),
    recent: async (n = 50) => (await quick('recent'))?.slice(0, n) ?? (await full()).recent(n),
    async rank(score) { const l = await quick(isDoom(score) ? 'doom' : 'top'); return l ? 1 + l.filter((e) => e.score > score).length : (await full()).rank(score); },
    submit: async (r, code) => (await full()).submit(r, code),
  };
}
