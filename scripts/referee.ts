/** What the referee decides, without files or network (those are in sync-board.ts), so that tests can throw anything at it. */
import { peek } from '../src/boot/link.ts';
import { GAME } from '../src/config.ts';
import { copyFinder } from '../src/net/copies.ts';
import type { BoardFile } from '../src/net/leaderboard.ts';
import type { Submission } from '../src/net/protocol.ts';
import { isDoom } from '../src/sim/score.ts';
import type { BoardEntry as Row } from '../src/types.ts';

/** What visitors get to see. places: number of a place -> the best runs that came down there; only the first few with their codes, the rest is fetched by id. */
export type Board = BoardFile & { places: Record<string, Row[]> };
export interface Moderation { players: string[]; runs: string[]; names: string[]; }
/** Kept between passes next to the board. seen: flown and fine, but not on the board. fakes: id and what it claimed. hidden: taken off by moderation.json. */
export interface Memory { v: number; seen: string[]; fakes: [id: string, claimed: number][]; hidden: string[]; }
export interface Pass {
  old: (BoardFile & { places?: Record<string, Row[]> }) | null; memory: Memory | null; subs: Submission[]; /** Everything up to this moment has been read, unix seconds. */ readTo: number; mod: Moderation;
  fly(code: string): { ok: boolean; score: number; place: string; where: number }; /** True when there is no time for another flight. */ over(): boolean; log?(line: string): void;
}

export const TOP = 200, RECENT = 60, /** Runs kept per place, and how many of them can be watched without asking the database. */ HERE = 25, READY = 5;
/** Flights one player gets per pass, class and place; the rest have to wait. */
const TRIES = 8;

export function referee(p: Pass): { file: Board; memory: Memory; good: number; bad: number; waiting: number } {
  const say = p.log ?? (() => {}), old = p.old?.v === GAME.SIM_VERSION ? p.old : null, mem = p.memory?.v === GAME.SIM_VERSION ? p.memory : null;
  if (p.old && !old) say(`new season: sim v${p.old.v} -> v${GAME.SIM_VERSION}`);
  const known = new Map<string, Row>(); for (const e of [...(old?.top ?? []), ...(old?.doom ?? []), ...(old?.recent ?? []), ...Object.values(old?.places ?? {}).flat()]) if (e.code || !known.has(e.id)) known.set(e.id, e);
  const seen = new Set(mem?.seen), fakes = new Map(mem?.fakes), hidden = new Set([...(mem?.hidden ?? []), ...p.mod.runs]);
  const names = new Set(p.mod.names.map((n) => n.toLowerCase())), players = new Set(p.mod.players), banned = (e: { id: string; name: string; pub?: string }) => hidden.has(e.id) || players.has(e.pub ?? '') || names.has(e.name.toLowerCase());
  for (const e of [...known.values(), ...p.subs]) if (banned(e)) hidden.add(e.id);

  /** One place per player and class. The number alone is public, so it alone must not decide whose place it is. */
  const who = (e: { id: string; name: string; score: number; pub?: string }) => `${e.pub ?? e.id}|${e.name}|${isDoom(e.score)}`;
  const best = new Map<string, number>(), here = (e: { id: string; name: string; score: number; pub?: string }, where: number) => `${who(e)}|${where}`, claims = new Map<string, number>(), claim = (s: Submission) => { let n = claims.get(s.id); if (n === undefined) claims.set(s.id, (n = peek(s.code)?.place ?? 0)); return n; };
  const keep = (e: { id: string; name: string; score: number; pub?: string }, where: number) => { for (const k of [who(e), here(e, where)]) best.set(k, Math.max(best.get(k) ?? 0, e.score)); }; for (const e of known.values()) if (!banned(e)) keep(e, e.where ?? 0);
  const cut = (l: Row[] | undefined) => (l && l.length >= TOP ? l[TOP - 1].score : 0), cuts = [cut(old?.top), cut(old?.doom)];
  const local = (s: Submission) => { const n = claim(s), l = old?.places?.[n]; return n > 0 && !isDoom(s.score) && s.score > (l && l.length >= HERE ? l[HERE - 1].score : 0) && s.score > (best.get(here(s, n)) ?? 0); };
  const beats = (s: Submission) => (s.score > cuts[+isDoom(s.score)] && s.score > (best.get(who(s)) ?? 0)) || local(s);

  const fresh = p.subs.filter((s) => !known.has(s.id) && !seen.has(s.id) && !fakes.has(s.id) && !banned(s)).sort((a, b) => b.score - a.score || a.at - b.at);
  let good = 0, bad = 0; const added: Row[] = [], left: Submission[] = [];
  const fly = (s: Submission): boolean => {
    let r = { ok: false, score: 0, place: '', where: 0 }; try { r = p.fly(s.code); } catch { /* not a replay */ }
    if (!r.ok || r.score !== s.score) { bad++; fakes.set(s.id, s.score); say(`rejected ${s.id.slice(0, 8)} claimed ${s.score}, simulated ${r.score}`); return false; }
    good++; seen.add(s.id); keep(s, r.where); added.push({ id: s.id, name: s.name, score: s.score, at: s.at, code: s.code, verified: true, place: r.place, where: r.where, pub: s.pub }); return true;
  };
  // Everybody with a run that would make the board, best claim first. In turns: who has waited longest, and who claims most.
  // Neither a flood of fake records nor one of small fry can keep the others out.
  const hands = new Map<string, Submission[]>(); for (const s of fresh) if (beats(s)) hands.set(here(s, claim(s)), [...(hands.get(here(s, claim(s))) ?? []), s]);
  const boldest = [...hands.values()], eldest = boldest.map((h) => ({ h, since: h.reduce((t, s) => Math.min(t, s.at), Infinity) })).sort((a, b) => a.since - b.since), turns = new Set<Submission[]>(); eldest.forEach((e, i) => { turns.add(e.h); turns.add(boldest[i]); });
  for (const h of turns) for (const [i, s] of h.entries()) { if (i >= TRIES || p.over()) { left.push(...h.slice(i)); break; } if (fly(s)) break; }
  // What nobody waits for: the newest runs, for the list of fresh wreckage.
  const newest = [...known.values(), ...fresh].sort((a, b) => b.at - a.at)[RECENT - 1]?.at ?? 0;
  for (const s of fresh) if (s.at >= newest && !seen.has(s.id) && !fakes.has(s.id) && !p.over()) fly(s);

  const finder = copyFinder(), all: Row[] = [];
  for (const e of [...known.values(), ...added].filter((x) => !banned(x)).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))) {
    const from = finder.source(e, all); if (from) { bad++; fakes.set(e.id, e.score); say(`rejected ${e.id.slice(0, 8)}: a copy of ${from.id.slice(0, 8)}`); } else all.push(e);
  }
  const board = (ok: (e: Row) => boolean, n: number): Row[] => {
    const b = new Map<string, Row>(); for (const e of all) if (ok(e) && e.score > (b.get(who(e))?.score ?? 0)) b.set(who(e), e);
    return [...b.values()].sort((x, y) => y.score - x.score || x.at - y.at).slice(0, n);
  };
  const places: Board['places'] = {}; for (const n of [...new Set(all.map((e) => e.where ?? 0))].filter((w) => w > 0).sort((a, b) => a - b)) { const l = board((e) => e.where === n && !isDoom(e.score), HERE); if (l.length) places[n] = l.map((e, i) => (i < READY ? e : { ...e, code: '' })); }
  const top = board((e) => !isDoom(e.score) && e.code !== '', TOP), doom = board((e) => isDoom(e.score), TOP), recent = all.filter((e) => e.code !== '').sort((a, b) => b.at - a.at).slice(0, RECENT);

  // The clock moves up to the first run nobody had time for: the next pass begins there.
  const updated = Math.max(old?.updated ?? 0, left.reduce((t, s) => Math.min(t, s.at), p.readTo));
  // Visitors ask the database for the newest runs, and for the best when this list is old: those are the fakes they have to know.
  const list = [...fakes], bold = [...list].sort((a, b) => b[1] - a[1]).slice(0, 300), ids = new Set([...bold, ...list.slice(-150)].map((f) => f[0])), window = new Set(p.subs.map((s) => s.id));
  return {
    file: { v: GAME.SIM_VERSION, updated, top, doom, recent, places, bad: [...ids], hide: { runs: [...hidden], names: [...names], players: [...players] } },
    memory: { v: GAME.SIM_VERSION, seen: [...seen].filter((id) => window.has(id)), fakes: list.filter(([id], i) => window.has(id) || ids.has(id) || i >= list.length - 3000), hidden: [...hidden] },
    good, bad, waiting: left.length,
  };
}
