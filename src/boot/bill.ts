/**
 * An invoice outlives its page. Phones throw pages away while somebody is posting in another app, and graphics drivers fall over: whoever comes back finds his bill, the claim he has not filed yet
 * and the picture for the post, and not the opening screen. Kept with the tab, for half a day.
 */
import { GAME } from '../config.ts';
import type { RunSummary } from '../contracts.ts';

const KEY = 'rud.bill', HOURS = 12;
const put = (s: RunSummary): boolean => { try { sessionStorage.setItem(KEY, JSON.stringify({ v: GAME.SIM_VERSION, at: Date.now(), s })); return true; } catch { return false; } };
export const drawer = {
  /** Only what the player has flown himself. Without room for the picture, without the picture. */
  keep(s: RunSummary): void { if (s.mine && !put(s) && s.still) put({ ...s, still: undefined }); },
  empty(): void { try { sessionStorage.removeItem(KEY); } catch { /* there is none, then */ } },
  find(): RunSummary | null {
    try {
      const b = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { v?: number; at?: number; s?: RunSummary } | null, s = b?.s;
      return b?.v === GAME.SIM_VERSION && Date.now() - (b.at ?? 0) < HOURS * 3.6e6 && s?.mine && typeof s.code === 'string' && s.total >= 0 && Array.isArray(s.ledger) && Array.isArray(s.replay?.frames) ? s : null;
    } catch { return null; }
  },
};
