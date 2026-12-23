/**
 * An invoice outlives its page. Phones throw pages away while somebody is posting in another app, and graphics drivers fall over: whoever comes back finds his bill, the claim he has not filed yet
 * and the picture for the post, and not the opening screen. Kept with the tab, for half a day.
 */
import { GAME } from '../config.ts';
import type { RunSummary } from '../contracts.ts';
import { adjuster, seedOf } from '../ui/invoice.ts';

const KEY = 'rud.bill', HOURS = 12;
/** What the adjuster wrote on it: he comes with the game, the bill is there long before that. */
interface Said { notes: [item: number, note?: string | null][]; house: ReturnType<typeof adjuster.house>; fine: string }
const said = (s: RunSummary): Said => { const h = seedOf(s); return { notes: s.ledger.flatMap((it, i) => { const r = adjuster.remark(it, h); return r === it.note ? [] : [[i, r] as [number, string?]]; }), house: adjuster.house(h), fine: adjuster.fine(h) }; };
const put = (s: RunSummary): boolean => { try { sessionStorage.setItem(KEY, JSON.stringify({ v: GAME.SIM_VERSION, at: Date.now(), s, said: said(s) })); return true; } catch { return false; } };
export const drawer = {
  /** Only what the player has flown himself. Without room for the picture, without the picture. */
  keep(s: RunSummary): void { if (s.mine && !put(s) && s.still) put({ ...s, still: undefined }); },
  empty(): void { try { sessionStorage.removeItem(KEY); } catch { /* there is none, then */ } },
  /** Before there is a game. */
  find(): RunSummary | null {
    try {
      const b = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { v?: number; at?: number; s?: RunSummary; said?: Said } | null, s = b?.s;
      if (!(b?.v === GAME.SIM_VERSION && Date.now() - (b.at ?? 0) < HOURS * 3.6e6 && s?.mine && typeof s.code === 'string' && s.total >= 0 && Array.isArray(s.ledger) && Array.isArray(s.replay?.frames))) return null;
      if (b.said) { const { notes, house, fine } = b.said, by = new Map(notes.map(([i, n]) => [s.ledger[i], n ?? undefined])), other = adjuster.remark; adjuster.remark = (it, h) => (by.has(it as typeof s.ledger[number]) ? by.get(it as typeof s.ledger[number]) : other(it, h)); adjuster.house = () => house; adjuster.fine = () => fine; }
      return s;
    } catch { return null; }
  },
};
