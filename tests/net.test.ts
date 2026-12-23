import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { GAME } from '../src/config.ts';
import { boardFor, firebaseFeed, parseRow, runId } from '../src/net/feed.ts';
import { createLeaderboard } from '../src/net/leaderboard.ts';
import { cleanName, isRude } from '../src/net/protocol.ts';
import { encodeReplay } from '../src/sim/replay.ts';
import { doomScore, doomSeconds, formatDoom, isDoom, plausible } from '../src/sim/score.ts';
import type { Replay } from '../src/types.ts';
import { startDatabase } from './database.ts';

const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
const good = await startDatabase(), silent = await startDatabase({ silent: true }), down = await startDatabase({ down: true });
after(() => { good.close(); silent.close(); down.close(); });
/** A run nobody else flew: n goes into the inputs. */
const run = (n: number, score: number, name = 'ACE'): Replay => ({ v: 2, name, score, steps: 30, frames: Array.from({ length: 10 }, (_, i) => ({ sx: ((n >> i) & 1) * 3, sy: 0, burn: false, boom: false })) });
const player = 'ab'.repeat(12);

test('names are cleaned for display, ordinary names survive', () => {
  assert.equal(cleanName('  <b>Ace</b>  '), 'bAceb');
  assert.equal(cleanName(''), 'ANONYMOUS');
  for (const n of ['Dickson', 'Scunthorpe', 'Cassandra', 'Analyst', 'Hancock', 'Sussex', 'Grape', 'Dr. Boom', 'Peacock']) assert.equal(isRude(n), false, n);
  for (const n of ['fuck', 'F.U.C.K', 'sh1t', 'xXfuckerXx', 'n1gger99', 'big dick']) assert.equal(isRude(n), true, n);
});

test('the same inputs have one id, whoever puts their name on them', async () => {
  const mine = encodeReplay(run(5, 1000, 'ME')), stolen = encodeReplay(run(5, 999999, 'THIEF'));
  assert.notEqual(mine, stolen); assert.equal(await runId(mine), await runId(stolen)); assert.notEqual(await runId(mine), await runId(encodeReplay(run(6, 1000, 'ME'))));
});

test('only the real site and the referee use the real board', () => {
  assert.equal(boardFor('faalbane.github.io'), `v${GAME.SIM_VERSION}`); assert.equal(boardFor(undefined), `v${GAME.SIM_VERSION}`); for (const h of ['localhost', '127.0.0.1', 'somebody.github.io', '']) assert.equal(boardFor(h), 'v0');
});

test('rows that do not look right are ignored', async () => {
  const code = encodeReplay(run(1, 500)), id = await runId(code), ok = { n: 'ACE', s: 500, t: 1.79e12, c: code, p: player };
  assert.equal(parseRow(id, ok)?.score, 500); assert.equal(parseRow(id, { ...ok, n: '<b>x' })?.name, 'bx');
  for (const bad of [null, 7, { ...ok, s: '500' }, { ...ok, s: 5e14 }, { ...ok, s: -1 }, { ...ok, c: '<script>' }, { ...ok, c: 'a'.repeat(7000) }, { ...ok, t: 'now' }]) assert.equal(parseRow(id, bad), null);
  assert.equal(parseRow('../../x', ok), null);
});

test('adding works once per run and never replaces anything; dead databases say no', async () => {
  const code = encodeReplay(run(2, 700)), f = firebaseFeed(good.url), s = { name: 'ACE', score: 700, code, player };
  const first = await f.add(s); assert.equal(first.ok, true);
  assert.equal((await f.add({ ...s, name: 'THIEF', score: 800 })).ok, true, 'already there counts as delivered'); assert.equal(good.db.get(first.id)?.n, 'ACE'); assert.equal(good.db.get(first.id)?.s, 700);
  good.db.set('f'.repeat(32), { n: 'THIEF', s: 700, t: Date.now(), c: code, p: player }); assert.deepEqual((await f.read(0, 9)).map((x) => x.name), ['ACE'], 'a copy under a made-up id is ignored');
  const [a, b] = await Promise.all([firebaseFeed(silent.url, 200).add(s), firebaseFeed(down.url).add(s)]); assert.deepEqual([a.ok, b.ok], [false, false]);
  await assert.rejects(firebaseFeed(silent.url, 200).read(0, 5)); await assert.rejects(firebaseFeed(down.url).all(0)); good.db.clear();
});

test('only runs that re-simulate to their claim are ranked, and everybody sees them at once', async () => {
  const truth: Record<string, number> = {}, add = async (n: number, score: number, real = score) => { const code = encodeReplay(run(n, score, 'X')); truth[code] = real; await firebaseFeed(good.url).add({ name: 'X', score, code, player }); return code; };
  const honest = await add(11, 9_000_000), cheater = await add(12, 99_000_000_000, 12), also = await add(13, 4_000_000);
  const verify = async (code: string) => ({ ok: true, score: truth[code] ?? 0, place: 'Downtown' }), board = () => createLeaderboard({ feed: firebaseFeed(good.url), sources: [], verify });
  const lb = board(), me = run(14, 7_000_000, 'ME'), mine = encodeReplay(me); truth[mine] = 7_000_000;
  const res = await lb.submit(me, mine); assert.equal(res.ok, true);
  const top = await lb.top(); assert.deepEqual(top.map((e) => e.code), [honest, mine, also]); assert.equal(top.find((e) => e.code === mine)?.mine, true);
  assert.equal(await lb.rank(8_000_000), 2); assert.equal((await lb.recent()).find((e) => e.code === cheater)?.verified, false);
  mem.clear(); const other = await board().top(); assert.deepEqual(other.map((e) => [e.code, !!e.mine]), [[honest, false], [mine, false], [also, false]]);
  good.db.clear();
});

test('planet-enders are their own class, ranked by speed', async () => {
  assert.ok(isDoom(doomScore(1500)) && !isDoom(900e9) && doomScore(1500) > doomScore(1600));
  assert.equal(doomSeconds(doomScore(1500)), 25); assert.equal(formatDoom(doomScore(4500)), '1:15.00'); assert.equal(plausible(5e14), false);
  const truth: Record<string, number> = {}, add = async (n: number, score: number, real = score) => { const code = encodeReplay(run(n, score)); truth[code] = real; await firebaseFeed(good.url).add({ name: 'X', score, code, player }); return code; };
  const slow = await add(21, doomScore(3000)), fast = await add(22, doomScore(2000)), rich = await add(23, 40e9); await add(24, doomScore(600), 5); mem.clear();
  const lb = createLeaderboard({ feed: firebaseFeed(good.url), sources: [], verify: async (code) => ({ ok: true, score: truth[code], place: '' }) });
  assert.deepEqual((await lb.doom()).map((e) => e.code), [fast, slow]); assert.deepEqual((await lb.top()).map((e) => e.code), [rich]);
  assert.equal(await lb.rank(doomScore(2500)), 2); assert.equal(await lb.rank(50e9), 1); good.db.clear();
});

test('a board left open learns of new runs, asks only for those, and an old list does not hide good ones', async () => {
  const truth: Record<string, number> = {}, add = async (n: number, score: number) => { const code = encodeReplay(run(n, score)); truth[code] = score; await firebaseFeed(good.url).add({ name: 'N' + n, score, code, player }); };
  mem.clear(); good.db.clear(); await add(41, 90e9); for (let i = 0; i < 60; i++) await add(100 + i, 1000 + i); // the good one is older than the 40 newest
  const asked: [number, number, number][] = [], real = firebaseFeed(good.url), feed = { ...real, read: (a: number, b: number, c = 0) => { asked.push([a, b, c]); return real.read(a, b, c); } };
  const list = 'data:application/json,' + JSON.stringify({ v: GAME.SIM_VERSION, updated: Math.floor(Date.now() / 1000) - 9000, top: [], doom: [], recent: [] });
  const lb = createLeaderboard({ feed, sources: [list], verify: async (code) => ({ ok: true, score: truth[code], place: '' }) }); assert.equal((await lb.top())[0].name, 'N41'); await add(42, 95e9);
  const clock = Date.now, later = clock() + 30_000; Date.now = () => later; try { assert.deepEqual((await lb.top()).slice(0, 2).map((e) => e.name), ['N42', 'N41']); } finally { Date.now = clock; }
  assert.equal(asked.length, 2); assert.ok(asked[1][0] > asked[0][0] && asked[1][2] === 0, 'the second time only what is new'); good.db.clear();
});

test('nobody answering is not an empty board', async () => {
  mem.clear(); const verify = async () => ({ ok: false, score: 0, place: '' }), lb = createLeaderboard({ feed: firebaseFeed(down.url), sources: ['http://127.0.0.1:1/x'], verify });
  await assert.rejects(lb.top()); await assert.rejects(lb.recent()); assert.equal(await lb.rank(5), 1); const empty = createLeaderboard({ feed: firebaseFeed(good.url), sources: ['http://127.0.0.1:1/x'], verify }); assert.deepEqual(await empty.top(), []);
  const r = run(32, 7000); await lb.submit(r, encodeReplay(r)); assert.equal((await lb.top()).length, 1, 'own runs are always there');
});

test('without a database the board still has your own runs, and says that nothing was sent', async () => {
  mem.clear(); const lb = createLeaderboard({ feed: null, sources: [], verify: async () => ({ ok: false, score: 0, place: '' }) }), r = run(31, 5000);
  assert.equal((await lb.submit(r, encodeReplay(r))).ok, false); assert.deepEqual((await lb.top()).map((e) => e.score), [5000]);
});
