/** The leaderboard of one place: who came down there, whoever knows it (the referee's list, the row, or the header of the run itself). */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { GAME } from '../src/config.ts';
import { firebaseFeed, runId } from '../src/net/feed.ts';
import { createLeaderboard } from '../src/net/leaderboard.ts';
import { landed } from '../src/net/own.ts';
import { PLACES, layoutOf } from '../src/sim/places/index.ts';
import { encodeReplay } from '../src/sim/replay.ts';
import type { BoardEntry, Replay } from '../src/types.ts';
import { insured } from '../src/ui/format.ts';
import { placeInfo } from '../src/ui/atlas.ts';
import { startDatabase } from './database.ts';

const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
const good = await startDatabase(); after(() => good.close());
const run = (n: number, place: number, score: number, start = place): Replay => ({ v: GAME.SIM_VERSION, name: 'X', score, steps: 30, start: { drop: false, place: start }, place, frames: Array.from({ length: 10 }, (_, i) => ({ sx: ((n >> i) & 1) * 3, sy: 0, burn: false, boom: false })) });
const player = (n: number) => (1000 + n).toString(16).padStart(24, '0'), truth = new Map<string, number>(), verify = async (code: string) => ({ ok: truth.has(code), score: truth.get(code) ?? 0, place: 'Downtown' });

test('a place shows its own runs: from its list, from the best of all, fresh ones and mine', async () => {
  const add = async (n: number, place: number, score: number) => { const code = encodeReplay(run(n, place, score)); truth.set(code, score); await firebaseFeed(good.url).add({ name: `P${n}`, score, code, player: player(n) }); return code; };
  const tokyo = await add(1, 7, 9e6), paris = await add(2, 6, 8e6), late = await add(3, 7, 7e6);
  const row = (id: string, score: number, code: string, where?: number): BoardEntry => ({ id, name: id, score, at: 1000, code, verified: true, where, pub: id });
  const file = { v: GAME.SIM_VERSION, updated: 1, doom: [], recent: [], top: [row('a', 6e6, encodeReplay(run(9, 6, 6e6)), 6), row('b', 5e6, encodeReplay(run(10, 3, 5e6)))], places: { 7: [row('c', 4e6, encodeReplay(run(11, 7, 4e6)), 7), row('d', 3e6, '', 7), row('e', 2e6, '', 7)] } };
  const url = `data:application/json,${encodeURIComponent(JSON.stringify(file))}`, board = createLeaderboard({ feed: firebaseFeed(good.url), files: [url], verify }); for (const n of [7, 6]) { await board.at(n); await board.quiet(); }
  assert.deepEqual((await board.at(7)).map((e) => e.score), [9e6, 7e6, 4e6, 3e6, 2e6], 'rows without a tape are no copies of each other'); assert.deepEqual((await board.at(7)).slice(0, 2).map((e) => e.code), [tokyo, late]);
  assert.deepEqual((await board.at(6)).map((e) => e.score), [8e6, 6e6]); assert.equal((await board.at(6))[0].code, paris); assert.deepEqual((await board.at(3)).map((e) => landed(e)), [3], 'the run says where it ended');
  const mine = run(20, 3, 1e6), code = encodeReplay(mine); assert.equal((await board.submit(mine, code)).ok, true); assert.deepEqual((await board.at(3)).map((e) => [e.score, !!e.mine]), [[5e6, false], [1e6, true]]);
});

test('a tape is fetched by its number; the same moves from another start are another run', async () => {
  const code = encodeReplay(run(30, 2, 3e6)), other = encodeReplay(run(30, 2, 3e6, 7)), feed = firebaseFeed(good.url), { id } = await feed.add({ name: 'P30', score: 3e6, code, player: player(30) });
  assert.equal(await createLeaderboard({ feed, files: [], verify }).code(id), code); assert.equal(await feed.one('0'.repeat(32)), null); assert.notEqual(await runId(code), await runId(other));
});

test('the opening screen promises what the places hold', () => {
  for (const p of PLACES.filter((q) => q.n < 240)) {
    const a = placeInfo(p.n), worth = layoutOf(p.n).worth ?? 0, say = `${p.name}: run node src/boot/bake.mjs --atlas`; assert.ok(a, say);
    assert.deepEqual([a.id, a.hint, [...a.medals]], [p.id, p.hint, [...p.medals]], say); assert.ok(Math.abs(a.worth / worth - 1) < 0.03, `${say} (${insured(a.worth)}, now ${insured(worth)})`);
  }
});
