/**
 * The referee at work. Runs in GitHub Actions: reads new submissions from the database, flies every contender again, and writes
 * board.json: the list most visitors see (cached and free), and the ids of fakes, so that nobody else has to check those.
 * It cannot write to the database.
 *   tsx scripts/sync-board.ts <in board.json or -> <out board.json> [referee.json]
 * referee.json is what it remembers from one pass to the next. Who gets on the board is decided in referee.ts.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { GAME } from '../src/config.ts';
import { firebaseFeed } from '../src/net/feed.ts';
import { runReplay } from '../src/sim/replay.ts';
import { initPhysics } from '../src/sim/sim.ts';
import { referee } from './referee.ts';

const [inp, out, notes] = process.argv.slice(2), db = process.env.DB_URL ?? GAME.DB_URL, budget = +(process.env.BUDGET_MS ?? 240_000), started = Date.now();
if (!out) throw new Error('usage: sync-board <in|-> <out> [referee.json]');
const load = (path: string | undefined) => (path && path !== '-' && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);
const old = load(inp), since = old?.v === GAME.SIM_VERSION ? old.updated : 0;

// Overlap by an hour: cheap, and forgiving about clocks.
const got = db ? await firebaseFeed(db).all(Math.max(0, since - 3600)).catch((e: Error) => { console.log(`no answer from the database (${e.message}); keeping the old board`); process.exit(0); }) : { runs: [], readTo: Math.floor(started / 1000) };
console.log(`${got.runs.length} submissions to look at`);
await initPhysics();
const r = referee({
  old, memory: load(notes), subs: got.runs, readTo: got.readTo, mod: JSON.parse(readFileSync(new URL('../moderation.json', import.meta.url), 'utf8')),
  fly: (code) => { const x = runReplay(code); return { ok: x.ok, score: x.score, place: x.stats.impactPlace, where: x.where }; }, over: () => Date.now() - started > budget, log: (l) => console.log(l),
});
writeFileSync(out, JSON.stringify(r.file)); if (notes) writeFileSync(notes, JSON.stringify(r.memory));
console.log(`verified ${r.good}, rejected ${r.bad}, deferred ${r.waiting}; board has ${r.file.top.length} + ${r.file.doom.length} planets in ${Object.keys(r.file.places).length} places, best $${r.file.top[0]?.score ?? 0}`);
process.exit(0);
