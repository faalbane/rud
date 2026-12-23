/**
 * The referee. Runs in GitHub Actions: reads new submissions from the database, flies every contender again, and writes board.json:
 * the list most visitors see (cached and free), and the ids of fakes, so that nobody else has to check those. It cannot write to the database.
 *   tsx scripts/sync-board.ts <in board.json or -> <out board.json> [rejected.json]
 * rejected.json remembers fakes between runs so nobody can keep the referee busy with the same garbage.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { GAME } from '../src/config.ts';
import { isDoom } from '../src/sim/score.ts';
import { firebaseFeed } from '../src/net/feed.ts';
import type { Submission } from '../src/net/protocol.ts';
import type { BoardFile } from '../src/net/leaderboard.ts';
import type { BoardEntry } from '../src/types.ts';
import { decodeReplay, runReplay } from '../src/sim/replay.ts';
import { initPhysics } from '../src/sim/sim.ts';

type Row = BoardEntry & { pub?: string };
interface Moderation { players: string[]; runs: string[]; names: string[]; }
const TOP = 200, RECENT = 60, BUDGET_MS = +(process.env.BUDGET_MS ?? 240_000);
const db = process.env.DB_URL ?? GAME.DB_URL;
const [inp, out, rejectedPath] = process.argv.slice(2);
if (!out) throw new Error('usage: sync-board <in|-> <out>');
const now = Math.floor(Date.now() / 1000), started = Date.now();

const old: BoardFile & { top: Row[]; doom: Row[]; recent: Row[] } = inp !== '-' && existsSync(inp) ? JSON.parse(readFileSync(inp, 'utf8')) : { v: GAME.SIM_VERSION, updated: 0, top: [], doom: [], recent: [] };
if (old.v !== GAME.SIM_VERSION) { console.log(`new season: sim v${old.v} -> v${GAME.SIM_VERSION}`); old.top = []; old.doom = []; old.recent = []; old.updated = 0; }
const rejected = new Set<string>(rejectedPath && existsSync(rejectedPath) ? JSON.parse(readFileSync(rejectedPath, 'utf8')) : []);
const mod: Moderation = JSON.parse(readFileSync(new URL('../moderation.json', import.meta.url), 'utf8'));

// Overlap by an hour: cheap, and forgiving about clocks and runs we had no time for.
let subs: Submission[];
try { subs = db ? await firebaseFeed(db).all(old.updated ? old.updated - 3600 : 0) : []; } catch (e) {
  console.log(`no answer from the database (${(e as Error).message}); keeping the old board`); writeFileSync(out, JSON.stringify(old)); process.exit(0);
}
console.log(`${subs.length} submissions to look at`);

const banned = (s: { pub?: string; id: string; name: string }) => mod.players.includes(s.pub ?? '') || mod.runs.includes(s.id) || mod.names.some((n) => n.toLowerCase() === s.name.toLowerCase());
const known = new Map<string, Row>([...old.top, ...old.doom, ...old.recent].map((e) => [e.id, e]));
/** Inputs without the name: stops someone putting their own on another player's run. */
const inputsOf = (code: string) => { const r = decodeReplay(code); return r.frames.map((f) => `${f.sx},${f.sy},${+f.burn}${+f.boom}`).join(';'); };
const taken = new Set<string>();
for (const e of known.values()) taken.add(inputsOf(e.code));

await initPhysics();
const cut = (l: Row[]) => (l.length >= TOP ? l[TOP - 1].score : 0), cutTop = cut(old.top), cutDoom = cut(old.doom);
const makesIt = (s: Submission) => s.score > (isDoom(s.score) ? cutDoom : cutTop);
const fresh = subs.filter((s) => !known.has(s.id) && !rejected.has(s.id) && !banned(s));
const contenders = fresh.filter(makesIt).sort((a, b) => b.score - a.score);
const latest = fresh.filter((s) => !makesIt(s)).sort((a, b) => b.at - a.at).slice(0, RECENT);
let good = 0, bad = 0, skipped = 0;
const added: Row[] = [], perPlayer = new Map<string, number>();
for (const s of [...contenders, ...latest]) {
  if (Date.now() - started > BUDGET_MS) { skipped++; continue; }
  const tries = (perPlayer.get(s.pub) ?? 0) + 1; perPlayer.set(s.pub, tries);
  if (tries > 5) { skipped++; continue; }
  try {
    const k = inputsOf(s.code);
    if (taken.has(k)) { bad++; rejected.add(s.id); continue; }
    const r = runReplay(s.code);
    if (!r.ok || r.score !== s.score) { bad++; rejected.add(s.id); console.log(`rejected ${s.id.slice(0, 8)} claimed ${s.score}, simulated ${r.score}`); continue; }
    taken.add(k); good++;
    added.push({ id: s.id, name: s.name, score: s.score, at: s.at, code: s.code, verified: true, place: r.stats.impactPlace, pub: s.pub });
  } catch (e) { bad++; rejected.add(s.id); console.log(`rejected ${s.id.slice(0, 8)}: ${(e as Error).message}`); }
}
const all = [...known.values(), ...added].filter((e) => !banned(e));
/** Best run per player within a class. */
const board = (doom: boolean): Row[] => {
  const best = new Map<string, Row>();
  for (const e of all) {
    if (isDoom(e.score) !== doom) continue;
    const p = e.pub ?? e.id, b = best.get(p);
    if (!b || e.score > b.score) best.set(p, e);
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.at - b.at).slice(0, TOP);
};
const top = board(false), doom = board(true);
const recent = all.sort((a, b) => b.at - a.at).slice(0, RECENT);
// Anything skipped for time must be seen again next run, so do not move the clock past it.
const file: BoardFile = { v: GAME.SIM_VERSION, updated: skipped ? old.updated : now, top, doom, recent, bad: [...rejected].slice(-400) };
writeFileSync(out, JSON.stringify(file));
if (rejectedPath) writeFileSync(rejectedPath, JSON.stringify([...rejected].slice(-5000)));
console.log(`verified ${good}, rejected ${bad}, deferred ${skipped}; board has ${top.length} + ${doom.length} planets, best $${top[0]?.score ?? 0}`);
process.exit(0);
