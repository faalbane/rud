/**
 * Every replay is public, so anyone can take the best one, nudge a single input, and file it under their own name. The physics agree with
 * it, so flying it again proves nothing. But two people never move the stick at the same instants: compare the moments of change.
 */
import { decodeReplay } from '../sim/replay.ts';

export interface Moves { frames: number; /** channel + frame + new value */ at: Set<string>; list: [channel: string, frame: number, value: number][]; }
/** Detonating is left out: it does nothing for most of a run, so a thief could sprinkle it anywhere. */
export function movesOf(code: string): Moves {
  const f = decodeReplay(code).frames, list: Moves['list'] = []; let x = 0, y = 0, b = 0;
  f.forEach((q, i) => { if (q.sx !== x) list.push(['x', i, (x = q.sx)]); if (q.sy !== y) list.push(['y', i, (y = q.sy)]); if (+q.burn !== b) list.push(['b', i, (b = +q.burn)]); });
  return { frames: f.length, list, at: new Set(list.map((m) => m.join())) };
}

/** Fewer moves than this happen to be the same by chance: then the whole result has to agree. */
const FEW = 10, SAME = 0.8;
export function isCopy(a: Moves, b: Moves, sameScore: boolean): boolean {
  const [p, q] = a.list.length <= b.list.length ? [a, b] : [b, a]; if (Math.abs(p.frames - q.frames) > 6 + 0.06 * q.frames) return false;
  if (p.list.length < FEW && !sameScore) return false;
  let hit = 0; for (const [c, i, v] of p.list) if (q.at.has(`${c},${i},${v}`) || q.at.has(`${c},${i - 1},${v}`) || q.at.has(`${c},${i + 1},${v}`)) hit++;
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
