/** What this browser has filed, in local storage: shown on the board whatever the network says, and sent again if it never arrived. Light: the opening screen needs it before there is a simulation. */
import { peek } from '../boot/link.ts';
import { store } from '../boot/settings.ts';
import { GAME } from '../config.ts';
import type { BoardEntry } from '../types.ts';

/** Per season: a run from an older simulation neither replays nor compares. */
const RUNS = `runs.v${GAME.SIM_VERSION}`, KEEP = 20;
/** sent: it is in the database. (Rows from before there was such a word have verified instead.) */
export type OwnRun = BoardEntry & { sent?: boolean };
export const wasSent = (e: OwnRun): boolean => e.sent ?? e.verified;

export const own = {
  all(): OwnRun[] { const l = store.get<OwnRun[]>(RUNS, []); return Array.isArray(l) ? l.filter((e) => e && typeof e.score === 'number' && typeof e.code === 'string' && typeof e.id === 'string') : []; },
  /** As the board shows them: nobody has judged them yet. */
  rows(): BoardEntry[] { const pub = store.get<string>('player', ''); return own.all().map(({ sent, ...e }) => ({ ...e, verified: false, mine: true, pub })); },
  keep(e: OwnRun): void { store.set(RUNS, [e, ...own.all().filter((x) => x.id !== e.id && x.code !== e.code)].sort((a, b) => b.score - a.score).slice(0, KEEP)); },
  /** Delivered. The number is only known for certain now. */
  arrived(code: string, id: string): void { store.set(RUNS, own.all().map((e) => (e.code === code ? { ...e, id, sent: true } : e))); },
  /** Who this browser is on the board: a random number, nothing about the person. */
  player(): string {
    const saved = store.get<unknown>('player', null); if (typeof saved === 'string' && /^[0-9a-f]{24}$/.test(saved)) return saved;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); store.set('player', id); return id;
  },
};
/** Where a run came down: the referee knows, until then its own header says so. */
export const landed = (e: { code: string; where?: number }): number => e.where ?? peek(e.code)?.place ?? 0;
/** Best first, and one place per player, like the referee does it. */
export function inOrder(rows: BoardEntry[]): BoardEntry[] { const who = new Set<string>(); return [...rows].sort((a, b) => b.score - a.score || a.at - b.at).filter((e) => { const k = `${e.pub ?? e.id}|${e.name}`; return !who.has(k) && who.add(k); }); }
