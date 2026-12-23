/**
 * Every replay is public, so anyone can take the best one, nudge a single input, and file it under their own name. The physics agree with
 * it, so flying it again proves nothing. But two people never move the stick at the same instants: compare the moments of change.
 */
import { decodeReplay } from '../sim/replay.ts';

/** One move: frame * STEP + channel + new value, all in one number. */
const STEP = 128;
export interface Moves { frames: number; list: number[]; at: Set<number> }
/** Detonating is left out: it does nothing for most of a run, so a thief could sprinkle it anywhere. */
export function movesOf(code: string): Moves {
  const f = decodeReplay(code).frames, list: number[] = []; let x = 0, y = 0, b = 0;
  f.forEach((q, i) => { if (q.sx !== x) list.push(i * STEP + (x = q.sx) + 8); if (q.sy !== y) list.push(i * STEP + 32 + (y = q.sy) + 8); if (+q.burn !== b) list.push(i * STEP + 64 + (b = +q.burn)); });
  return { frames: f.length, list, at: new Set(list) };
}

/** Fewer moves than this happen to be the same by chance: then the whole result has to agree. */
const FEW = 10, SAME = 0.8;
export function isCopy(a: Moves, b: Moves, sameScore: boolean): boolean {
  const [p, q] = a.list.length <= b.list.length ? [a, b] : [b, a]; if (Math.abs(p.frames - q.frames) > 6 + 0.06 * q.frames) return false;
  if (p.list.length < FEW && !sameScore) return false;
  let hit = 0; for (const k of p.list) if (q.at.has(k) || q.at.has(k - STEP) || q.at.has(k + STEP)) hit++;
  return p.list.length < FEW ? hit === p.list.length : hit >= SAME * p.list.length;
}

interface Claim { id: string; name: string; score: number; at: number; code: string; pub?: string }
export const sameHand = (a: Claim, b: Claim): boolean => a.name === b.name && (a.pub === undefined || b.pub === undefined || a.pub === b.pub);

/** Remembers decoded runs, so that a board can be searched again and again. */
export function copyFinder() {
  const seen = new Map<string, Moves | null>(), moves = (code: string) => { let m = seen.get(code); if (m === undefined) { try { m = movesOf(code); } catch { m = null; } seen.set(code, m); } return m; };
  return {
    /** The earlier run by somebody else that this one was copied from. */
    source<T extends Claim>(e: Claim, others: Iterable<T>): T | null {
      const m = moves(e.code); if (!m) return null;
      for (const o of others) { if (o.id === e.id || o.at > e.at || (o.at === e.at && o.id > e.id) || sameHand(o, e)) continue; const n = moves(o.code); if (n && isCopy(m, n, o.score === e.score)) return o; }
      return null;
    },
  };
}

/** The same for a whole season: whoever has moved the stick at the same moments is looked up, not compared with everybody. For runs in the order they were filed. */
export function copyIndex<T extends Claim>() {
  const rows: { e: T; m: Moves }[] = [], by = new Map<number, number[]>(), equal = new Map<number, number[]>(), put = (to: Map<number, number[]>, k: number, r: number) => { const l = to.get(k); if (l) l.push(r); else to.set(k, [r]); }, none: number[] = [];
  return {
    /** The first run by somebody else that this one was copied from. One that is nobody's copy is remembered for those after it. */
    source(e: T): T | null {
      let m: Moves; try { m = movesOf(e.code); } catch { return null; } const hits = new Map<number, number>(), maybe = new Set(equal.get(e.score));
      for (const k of m.list) for (const r of new Set([...(by.get(k - STEP) ?? none), ...(by.get(k) ?? none), ...(by.get(k + STEP) ?? none)])) hits.set(r, (hits.get(r) ?? 0) + 1);
      for (const [r, n] of hits) if (n >= 0.5 * SAME * Math.min(m.list.length, rows[r].m.list.length)) maybe.add(r); // roughly: isCopy() decides, and one move here can stand for two there
      for (const r of [...maybe].sort((a, b) => a - b)) if (!sameHand(rows[r].e, e) && isCopy(m, rows[r].m, rows[r].e.score === e.score)) return rows[r].e;
      const r = rows.push({ e, m }) - 1; put(equal, e.score, r); for (const k of m.list) put(by, k, r); return null;
    },
  };
}
