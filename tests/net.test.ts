import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { generateSecretKey } from 'nostr-tools/pure';
import { createLeaderboard } from '../src/net/leaderboard.ts';
import { doomScore, doomSeconds, formatDoom, isDoom, plausible } from '../src/sim/score.ts';
import { bucketOf, cleanName, isRude, makeEvent, parseEvent } from '../src/net/protocol.ts';
import { publish, query } from '../src/net/relay.ts';
import type { Replay } from '../src/types.ts';
import { startRelay } from './relay.ts';

const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
const now = Math.floor(Date.now() / 1000);
const good = await startRelay(), rejects = await startRelay({ reject: true }), silent = await startRelay({ silent: true });
after(() => { good.close(); rejects.close(); silent.close(); });
const replay = (score: number, name = 'ACE'): Replay => ({ v: 1, name, score, steps: 10, frames: [] });

test('names are cleaned for display, ordinary names survive', () => {
  assert.equal(cleanName('  <b>Ace</b>  '), 'bAceb');
  assert.equal(cleanName(''), 'ANONYMOUS');
  for (const n of ['Dickson', 'Scunthorpe', 'Cassandra', 'Analyst', 'Hancock', 'Sussex', 'Grape', 'Dr. Boom', 'Peacock']) assert.equal(isRude(n), false, n);
  for (const n of ['fuck', 'F.U.C.K', 'sh1t', 'xXfuckerXx', 'n1gger99', 'big dick']) assert.equal(isRude(n), true, n);
});

test('events survive a round trip and tampering is caught', () => {
  // Always tamper with a fresh parse: nostr-tools caches "verified" on event objects.
  const json = JSON.stringify(makeEvent(generateSecretKey(), { name: 'ACE', score: 123456, code: 'abc_-9', at: now }));
  const ev = JSON.parse(json) as { tags: string[][]; content: string };
  assert.equal(parseEvent(JSON.parse(json), now)?.score, 123456);
  assert.equal(parseEvent(JSON.parse(json.replaceAll('123456', '999999')), now), null);
  assert.equal(parseEvent({ ...ev, content: 'zzz' }, now), null);
  assert.equal(parseEvent({ ...ev, content: '<script>' }, now), null);
  assert.equal(parseEvent(null, now), null);
  assert.ok(bucketOf(30e9) < 80);
});

test('relay client handles accept, reject, silence and dead hosts', async () => {
  const ev = makeEvent(generateSecretKey(), { name: 'A', score: 5, code: 'aaaa', at: now });
  const [a, b, c, d] = await Promise.all([publish(good.url, ev), publish(rejects.url, ev), publish(silent.url, ev, 300), publish('ws://127.0.0.1:1', ev, 1000)]);
  assert.deepEqual([a.ok, b.ok, c.ok, d.ok], [true, false, false, false]);
  assert.equal((await query(silent.url, [{ limit: 1 }], 300)).ok, false);
});

test('only runs that re-simulate to their claim are ranked', async () => {
  const pub = (score: number, code: string, name = 'X') => publish(good.url, makeEvent(generateSecretKey(), { name, score, code, at: now }));
  await pub(9_000_000, 'honest'); await pub(99_000_000_000, 'cheater'); await pub(4_000_000, 'alsohonest');
  const truth: Record<string, number> = { honest: 9_000_000, cheater: 12, alsohonest: 4_000_000 };
  const lb = createLeaderboard({ relays: [good.url, silent.url], sources: [], verify: async (code) => ({ ok: true, score: truth[code] ?? 0, place: 'Downtown' }) });
  const res = await lb.submit(replay(7_000_000, 'ME'), 'mine');
  assert.deepEqual([res.ok, res.accepted, res.tried], [true, 1, 2]);
  truth.mine = 7_000_000;
  const top = await lb.top();
  assert.deepEqual(top.map((e) => e.code), ['honest', 'mine', 'alsohonest']);
  assert.equal(top.find((e) => e.code === 'mine')?.mine, true);
  assert.equal(await lb.rank(8_000_000), 2);
  const cheat = (await lb.recent()).find((e) => e.code === 'cheater');
  assert.equal(cheat?.verified, false);
});

test('planet-enders are their own class, ranked by speed', async () => {
  assert.ok(isDoom(doomScore(1500)) && !isDoom(900e9) && doomScore(1500) > doomScore(1600));
  assert.equal(doomSeconds(doomScore(1500)), 25);
  assert.equal(formatDoom(doomScore(4500)), '1:15.00');
  assert.equal(plausible(5e14), false);
  const relay = await startRelay();
  const pub = (score: number, code: string) => publish(relay.url, makeEvent(generateSecretKey(), { name: 'X', score, code, at: now }));
  const truth: Record<string, number> = { slow: doomScore(3000), fast: doomScore(2000), rich: 40e9, liar: 5 };
  await pub(truth.slow, 'slow'); await pub(truth.fast, 'fast'); await pub(truth.rich, 'rich'); await pub(doomScore(600), 'liar');
  mem.clear();
  const lb = createLeaderboard({ relays: [relay.url], sources: [], verify: async (code) => ({ ok: true, score: truth[code], place: '' }) });
  assert.deepEqual((await lb.doom()).map((e) => e.code), ['fast', 'slow']);
  assert.deepEqual((await lb.top()).map((e) => e.code), ['rich']);
  assert.equal(await lb.rank(doomScore(2500)), 2);
  assert.equal(await lb.rank(50e9), 1);
  relay.close();
});
