/**
 * The referee at work. Runs in GitHub Actions: reads new submissions from the database, flies every contender again, and writes the lists that
 * visitors get (src/net/list.ts), cached and free, with the ids of fakes, so that nobody else has to check those. It cannot write to the database.
 *   tsx scripts/sync-board.ts <folder>      with head.json, board.json, tapes.json, and referee.json: what it remembers from one pass to the next
 * Who gets on the board is decided in referee.ts.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GAME } from '../src/config.ts';
import { firebaseFeed } from '../src/net/feed.ts';
import { runReplay } from '../src/sim/replay.ts';
import { initPhysics } from '../src/sim/sim.ts';
import { referee, type Memory, type Moderation } from './referee.ts';

const arg = process.argv[2] ?? '', folder = arg.endsWith('.json') ? dirname(arg) : arg, db = process.env.DB_URL ?? GAME.DB_URL, budget = +(process.env.BUDGET_MS ?? 240_000), started = Date.now();
if (!folder) throw new Error('usage: sync-board <folder, or a file in it>');
const load = <T>(file: string): T | null => { try { return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null; } catch { return null; } };
const memory = load<Memory>(join(folder, 'referee.json')), since = memory?.v === GAME.SIM_VERSION && memory.rows ? memory.updated : 0;

// Ten minutes twice: rows carry the database's own time, and its clock need not be ours. More would be paid for with every pass.
const got = db ? await firebaseFeed(db).all(Math.max(0, since - 600)).catch((e: Error) => { console.log(`no answer from the database (${e.message}); keeping the old board`); process.exit(0); }) : { runs: [], readTo: Math.floor(started / 1000) };
console.log(`${got.runs.length} submissions to look at`);
await initPhysics();
const { good, bad, waiting, ...files } = referee({
  memory, subs: got.runs, readTo: got.readTo, mod: JSON.parse(readFileSync(new URL('../moderation.json', import.meta.url), 'utf8')) as Moderation,
  fly: (code) => { const x = runReplay(code); return { ok: x.ok, score: x.score, place: x.stats.impactPlace, where: x.where }; }, over: () => Date.now() - started > budget, log: (l) => console.log(l),
});
mkdirSync(folder, { recursive: true }); for (const [name, f] of Object.entries(files)) writeFileSync(join(folder, name === 'memory' ? 'referee.json' : `${name}.json`), JSON.stringify(f));
console.log(`verified ${good}, rejected ${bad}, deferred ${waiting}; board has ${files.board.top.length} + ${files.board.doom.length} planets in ${Object.keys(files.board.places ?? {}).length} places, best $${files.board.top[0]?.score ?? 0}`);
process.exit(0);
