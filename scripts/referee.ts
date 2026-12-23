/** What the referee decides, without files or network (those are in sync-board.ts), so that tests can throw anything at it. */
import { peek } from '../src/boot/link.ts';
import { GAME } from '../src/config.ts';
import { copyFinder } from '../src/net/copies.ts';
import { SHORT, type BoardFile, type Files } from '../src/net/list.ts';
import type { Submission } from '../src/net/protocol.ts';
import { DOOM_BASE, isDoom, MAX_DOLLARS } from '../src/sim/score.ts';
import type { BoardEntry as Row } from '../src/types.ts';

/** What visitors get to see, see src/net/list.ts. */
export type Board = BoardFile & { places: Record<string, Row[]> };
export interface Moderation { players: string[]; runs: string[]; names: string[]; }
/** Kept between passes next to the lists. updated: everything before that has been judged. rows: every run that is on any list, with its replay. seen: flown and fine, but on none. fakes: id and what it claimed. hidden: taken off by moderation.json. out: whatever the reason, judged and not on the opening screen, although it claims more than the last row there. pace: runs a day, going by the last hours. */
export interface Memory { v: number; updated: number; pace?: number; rows: Row[]; seen: string[]; fakes: [id: string, claimed: number][]; out?: [id: string, claimed: number][]; hidden: string[]; }
export interface Pass {
  memory: Memory | null; subs: Submission[]; /** Everything up to this moment has been read, unix seconds. */ readTo: number; mod: Moderation;
  fly(code: string): { ok: boolean; score: number; place: string; where: number }; /** True when there is no time for another flight. */ over(): boolean; log?(line: string): void;
}

/** Rows ranked, rows shown of them, fresh ones, rows per place. */
export const TOP = 200, SHOWN = 100, RECENT = 50, HERE = 25;
/** How many rows of a list bring their replay along, how many of a place, and what the opening screen gets of each class. */
export const READY = 10, READY_HERE = 3, HEAD = 5;
/** Flights one player gets per pass, class and place; the rest have to wait. */
const TRIES = 8;
/** So many runs that are known to be out may come back with every question of an opening screen: they are downloaded each time. */
const IDLE = 3;
/** Where to look for contenders: the widest range (as a ratio) with hardly any known junk in it. Without junk that is everything from the last row up. */
export function gap(from: number, to: number, out: number[]): [from: number, to: number] {
  const s = out.filter((x) => x >= from && x <= to).sort((a, b) => a - b); let best: [number, number] = [from, (s[IDLE] ?? to + 1) - 1];
  for (let i = 0; i < s.length; i++) { const lo = s[i] + 1, hi = (s[i + 1 + IDLE] ?? to + 1) - 1; if (hi / lo > best[1] / best[0]) best = [lo, hi]; } return best;
}

export function referee(p: Pass): Files & { memory: Memory; good: number; bad: number; waiting: number } {
  const say = p.log ?? (() => {}), mem = p.memory?.v === GAME.SIM_VERSION && Array.isArray(p.memory.rows) ? p.memory : null;
  if (p.memory && !mem) say(`beginning anew: sim v${p.memory.v} -> v${GAME.SIM_VERSION}`);
  const known = new Map(mem?.rows.map((e) => [e.id, e])), seen = new Set(mem?.seen), fakes = new Map(mem?.fakes), hidden = new Set([...(mem?.hidden ?? []), ...p.mod.runs]);
  const names = new Set(p.mod.names.map((n) => n.toLowerCase())), players = new Set(p.mod.players), banned = (e: { id: string; name: string; pub?: string }) => hidden.has(e.id) || players.has(e.pub ?? '') || names.has(e.name.toLowerCase());
  for (const e of [...known.values(), ...p.subs]) if (banned(e)) hidden.add(e.id);

  /** One place per player and class. The number alone is public, so it alone must not decide whose place it is. */
  const who = (e: { id: string; name: string; score: number; pub?: string }) => `${e.pub ?? e.id}|${e.name}|${isDoom(e.score)}`;
  const board = (from: Iterable<Row>, ok: (e: Row) => boolean, n: number): Row[] => {
    const b = new Map<string, Row>(); for (const e of from) if (ok(e) && e.score > (b.get(who(e))?.score ?? 0)) b.set(who(e), e);
    return [...b.values()].sort((x, y) => y.score - x.score || x.at - y.at).slice(0, n);
  };
  const lists = (from: Row[]) => {
    const places: Board['places'] = {}; for (const n of [...new Set(from.map((e) => e.where ?? 0))].filter((w) => w > 0).sort((a, b) => a - b)) { const l = board(from, (e) => e.where === n && !isDoom(e.score), HERE); if (l.length) places[n] = l; }
    return { top: board(from, (e) => !isDoom(e.score), TOP), doom: board(from, (e) => isDoom(e.score), TOP), places };
  };
  // What a new run has to beat: the last row of a full list, and whatever its own player has there already.
  const before = lists([...known.values()].filter((e) => !banned(e))), last = (l: Row[] | undefined, n: number) => (l && l.length >= n ? l[n - 1].score : 0), cuts = [last(before.top, TOP), last(before.doom, TOP)];
  const best = new Map<string, number>(), here = (e: { id: string; name: string; score: number; pub?: string }, where: number) => `${who(e)}|${where}`, claims = new Map<string, number>(), claim = (s: Submission) => { let n = claims.get(s.id); if (n === undefined) claims.set(s.id, (n = peek(s.code)?.place ?? 0)); return n; };
  const keep = (e: { id: string; name: string; score: number; pub?: string }, where: number) => { for (const k of [who(e), here(e, where)]) best.set(k, Math.max(best.get(k) ?? 0, e.score)); }; for (const e of known.values()) if (!banned(e)) keep(e, e.where ?? 0);
  const local = (s: Submission) => { const n = claim(s); return n > 0 && !isDoom(s.score) && s.score > last(before.places[n], HERE) && s.score > (best.get(here(s, n)) ?? 0); };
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
  const now = lists(all), recent = [...all].sort((a, b) => b.at - a.at).slice(0, RECENT), listed = new Map([...now.top, ...now.doom, ...recent, ...Object.values(now.places).flat()].map((e) => [e.id, e]));

  // The opening screen asks the database for whoever claims more than its last row. It should not have to look at the same fakes, copies and second bests every time.
  const rows = [now.top, now.doom].map((l) => l.slice(0, HEAD)), floor = rows.map((l) => (l.length < HEAD ? 0 : l[HEAD - 1].score)), shown = new Set(rows.flat().map((e) => e.id)), out = new Map(mem?.out);
  for (const e of [...known.values(), ...added, ...p.subs.filter((s) => banned(s))]) out.set(e.id, e.score); for (const [id, claimed] of fakes) out.set(id, claimed);
  const junk = [...out].filter(([id, claimed]) => !shown.has(id) && claimed > floor[+isDoom(claimed)]).sort((a, b) => a[1] - b[1]), ask = [[floor[0] + 1, MAX_DOLLARS], [Math.max(floor[1] + 1, DOOM_BASE / 2), DOOM_BASE]].map(([a, b]) => gap(a, b, junk.map((j) => j[1])));

  // The clock moves up to the first run nobody had time for: the next pass begins there.
  const updated = Math.max(mem?.updated ?? 0, left.reduce((t, s) => Math.min(t, s.at), p.readTo));
  // Visitors ask the database for the newest runs, and for the best when this list is old: those are the fakes they have to know.
  const list = [...fakes], bold = [...list].sort((a, b) => b[1] - a[1]).slice(0, 300), ids = new Set([...bold, ...list.slice(-150)].map((f) => f[0])), lately = new Set(p.subs.map((s) => s.id));
  const since = Math.max(60, p.readTo - (mem?.updated ?? p.readTo - 86400)), rate = p.subs.filter((s) => s.at > (mem?.updated ?? 0)).length * 86400 / Math.max(since, 86400 * +!mem), pace = Math.round((mem?.pace ?? rate) + (rate - (mem?.pace ?? rate)) * Math.min(1, since / 7200));
  const brief = (l: Row[], ready: number, most = l.length) => l.slice(0, most).map((e, i) => (i < ready ? e : { ...e, code: '' })), scores = (l: Row[]) => l.map((e) => e.score), each = <T>(f: (l: Row[]) => T) => Object.fromEntries(Object.entries(now.places).map(([n, l]) => [n, f(l)])), v = GAME.SIM_VERSION;
  return {
    head: { v, updated, day: pace, top: rows[0], doom: rows[1], ask: { top: ask[0], doom: ask[1] }, out: junk.filter(([, x]) => ask.some(([a, b]) => x >= a && x <= b)).map(([id]) => id.slice(0, SHORT)), ranks: { top: scores(now.top), doom: scores(now.doom), places: each(scores) } },
    board: { v, updated, day: pace, top: brief(now.top, READY, SHOWN), doom: brief(now.doom, READY, SHOWN), recent: brief(recent, READY), places: each((l) => brief(l, READY_HERE)), bad: [...ids].map((id) => id.slice(0, SHORT)), hide: { runs: [...hidden], names: [...names], players: [...players] } },
    tapes: { v, codes: Object.fromEntries([...listed.values()].map((e) => [e.id, e.code])) },
    memory: { v, updated, pace, out: [false, true].flatMap((d) => junk.filter((j) => isDoom(j[1]) === d).slice(0, 1000)), rows: [...listed.values()], seen: [...seen].filter((id) => lately.has(id)), fakes: list.filter(([id], i) => lately.has(id) || ids.has(id) || i >= list.length - 3000), hidden: [...hidden] },
    good, bad, waiting: left.length,
  };
}
