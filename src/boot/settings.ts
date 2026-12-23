/** What the player has chosen and achieved, in local storage. Shared by the opening screen (before there is a game) and the game. */
import { GAME } from '../config.ts';
import type { QualityTier } from '../types.ts';

export const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('rud.' + k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set(k: string, v: unknown): void { try { localStorage.setItem('rud.' + k, JSON.stringify(v)); } catch { /* private mode: play on */ } },
};
/** A score only means something within one version of the simulation. */
const BEST = `best.v${GAME.SIM_VERSION}`;
let muted = !!store.get('muted', false), tier = store.get<QualityTier | 'auto'>('tier', 'auto');
export const settings = {
  get muted(): boolean { return muted; }, set muted(m: boolean) { muted = m; store.set('muted', m); },
  get tier(): QualityTier | 'auto' { return tier; }, set tier(t: QualityTier | 'auto') { tier = t; store.set('tier', t); },
  get name(): string { return String(store.get('name', '')); }, set name(n: string) { store.set('name', n); },
  get best(): number { return +store.get(BEST, 0) || 0; }, set best(b: number) { store.set(BEST, b); },
};
