/** What the player has chosen and achieved, in local storage. Shared by the opening screen (before there is a game) and the game. */
import type { QualityTier } from '../types.ts';

/** Storage blocked, or full: what would have gone there is remembered as long as the page is open. */
const spare = new Map<string, string>();
export const store = {
  get<T>(k: string, d: T): T { try { const v = spare.get(k) ?? localStorage.getItem('rud.' + k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set(k: string, v: unknown): void { const text = JSON.stringify(v); try { localStorage.setItem('rud.' + k, text); spare.delete(k); } catch { spare.set(k, text); } },
};
let muted = !!store.get('muted', false), tier = store.get<QualityTier | 'auto'>('tier', 'auto');
export const settings = {
  get muted(): boolean { return muted; }, set muted(m: boolean) { muted = m; store.set('muted', m); },
  get tier(): QualityTier | 'auto' { return tier; }, set tier(t: QualityTier | 'auto') { tier = t; store.set('tier', t); },
  get name(): string { return String(store.get('name', '')); }, set name(n: string) { store.set('name', n); },
};
