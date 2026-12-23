/** The season: thirty recorded runs give to the cent and to the second what they gave when they were flown. If this fails, src/sim gives other results than it did, and every run on the leaderboard and every link out there is worthless.
 *  Undo the change, or end the season on purpose: raise GAME.SIM_VERSION and record anew with npx tsx scripts/same.ts --write. The same runs in Chrome, Edge, Firefox and Safari: tools/same.mjs. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fly } from '../dev/same/ways.ts';
import { recorded } from '../scripts/same.ts';
import { GAME } from '../src/config.ts';
import { initPhysics, runReplay } from '../src/sim/sim.ts';

await initPhysics(); const tape = recorded();
test('recorded with this version, in every place and on the way there', () => { assert.equal(tape.v, GAME.SIM_VERSION); assert.equal(tape.runs.length, 30); assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 240, 241, 242, 243].filter((n) => !tape.runs.some((r) => r.place === n)), []); });
test('thirty recorded runs, second by second', () => { assert.deepEqual([...fly('plain', tape)].filter((r) => r.bad).map((r) => `${r.name}: ${r.bad}`), []); });
test('and the referee accepts them', () => { for (const t of tape.runs.slice(0, 12)) { const r = runReplay(t.code); assert.deepEqual([r.ok, r.score, r.where], [true, t.total, t.place], t.name); } });
