import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { GAME } from '../src/config.ts';
import { boardFor, firebaseFeed, parseRow, runId } from '../src/net/feed.ts';
import { createLeaderboard, type LeaderboardOptions } from '../src/net/leaderboard.ts';
import { createBoard } from '../src/boot/board.ts';
import { isCopy, movesOf } from '../src/net/copies.ts';
import { SHORT } from '../src/net/list.ts';
import { prefs } from '../src/ui/prefs.ts';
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
const HEAD = { start: { drop: false, place: 2 }, place: 1 };
const run = (n: number, score: number, name = 'ACE'): Replay => ({ ...HEAD, v: 2, name, score, steps: 30, frames: Array.from({ length: 10 }, (_, i) => ({ sx: ((n >> i) & 1) * 3, sy: 0, burn: false, boom: false })) });
const player = 'ab'.repeat(12), someone = (n: number) => (1000 + n).toString(16).padStart(24, '0');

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

test('no script ever writes on the real board', async () => { await assert.rejects(firebaseFeed(GAME.DB_URL).add({ name: 'ACE', score: 5, code: encodeReplay(run(1, 5)), player }), /real board/); });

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

/** The referee's files in one: what every test board reads instead of GitHub's. */
const files = (o: Record<string, unknown> = {}) => ['data:application/json,' + encodeURIComponent(JSON.stringify({ v: GAME.SIM_VERSION, updated: 0, top: [], doom: [], recent: [], places: {}, ranks: { top: [], doom: [], places: {} }, codes: {}, ...o }))], nobody = ['http://127.0.0.1:1/x/'];
const truth: Record<string, number> = {}, verify = async (code: string) => ({ ok: true, score: truth[code] ?? 0, place: 'Downtown' });
const add = async (n: number, score: number, real = score, name = 'X') => { const code = encodeReplay(run(n, score, name)); truth[code] = real; await firebaseFeed(good.url).add({ name, score, code, player: someone(n) }); return code; };
/** The whole board after everything has been flown. */
const full = (o: LeaderboardOptions = {}) => createLeaderboard({ feed: firebaseFeed(good.url), files: files(), verify, ...o });
const settledTop = async (lb: ReturnType<typeof full>) => { let n = -1, top = await lb.top(); while (top.length !== n) { n = top.length; await lb.quiet(); top = await lb.top(); } return top; };

test('only runs that re-simulate to their claim are ranked, and everybody sees them at once', async () => {
  const honest = await add(11, 9_000_000), cheater = await add(12, 99_000_000_000, 12), also = await add(13, 4_000_000);
  const lb = full(), me = run(14, 7_000_000, 'ME'), mine = encodeReplay(me); truth[mine] = 7_000_000; const res = await lb.submit(me, mine); assert.equal(res.ok, true);
  const top = await settledTop(lb); assert.deepEqual(top.map((e) => e.code), [honest, mine, also]); assert.equal(top.find((e) => e.code === mine)?.mine, true); assert.equal((await lb.recent()).some((e) => e.code === cheater), false, 'found out: gone');
  mem.clear(); const other = await settledTop(full()); assert.deepEqual(other.map((e) => [e.code, !!e.mine]), [[honest, false], [mine, false], [also, false]]); good.db.clear();
});

test('planet-enders are their own class, ranked by speed', async () => {
  assert.ok(isDoom(doomScore(1500)) && !isDoom(900e9) && doomScore(1500) > doomScore(1600));
  assert.equal(doomSeconds(doomScore(1500)), 25); assert.equal(formatDoom(doomScore(4500)), '1:15.00'); assert.equal(plausible(5e14), false);
  const slow = await add(21, doomScore(3000)), fast = await add(22, doomScore(2000)), rich = await add(23, 40e9); await add(24, doomScore(600), 5); mem.clear();
  const lb = full(); await lb.doom(); await lb.quiet(); assert.deepEqual((await lb.doom()).map((e) => e.code), [fast, slow]); await lb.top(); await lb.quiet(); assert.deepEqual((await lb.top()).map((e) => e.code), [rich]); good.db.clear();
});

test('a board left open learns of new runs, asks only for those, and an old list does not hide good ones', async () => {
  mem.clear(); good.db.clear(); await add(41, 90e9, 90e9, 'N41'); for (let i = 0; i < 60; i++) await add(100 + i, 1000 + i); // the good one is older than the 40 newest
  const asked: [number, number, number][] = [], real = firebaseFeed(good.url), feed = { ...real, read: (a: number, b: number, c = 0) => { asked.push([a, b, c]); return real.read(a, b, c); } }; let news = 0;
  const lb = full({ feed, files: files({ updated: Math.floor(Date.now() / 1000) - 9000 }), changed: () => { news++; } }); await lb.top(); await lb.quiet(); assert.equal((await lb.top())[0].name, 'N41'); assert.ok(news > 1, 'and the screen hears of it'); await add(42, 95e9, 95e9, 'N42');
  const clock = Date.now, later = clock() + 30_000; Date.now = () => later; try { await lb.top(); await lb.quiet(); assert.deepEqual((await lb.top()).slice(0, 2).map((e) => e.name), ['N42', 'N41']); } finally { Date.now = clock; }
  assert.equal(asked.length, 2); assert.ok(asked[1][0] > asked[0][0] && asked[1][2] === 0, 'the second time only what is new'); good.db.clear();
});

test('on a busy day everybody asks for less, and with a list of two minutes ago for nothing old', async () => {
  const asked: [number, number, number][] = [], feed = { ...firebaseFeed(good.url), read: async (a: number, b: number, c = 0) => { asked.push([a, b, c]); return []; } }, updated = Math.floor(Date.now() / 1000) - 120;
  for (const day of [100, 9000]) await full({ feed, files: files({ updated, day }) }).top(); assert.deepEqual(asked.map((a) => a[2]), [0, 0]); assert.ok(asked.every((a) => a[0] > updated - 300)); assert.ok(asked[1][1] < asked[0][1] / 2);
});

test('the list is there at once, however long the database takes, and nobody waits for a flight', async () => {
  mem.clear(); const row = { id: 'a'.repeat(32), name: 'LISTED', score: 5e9, at: 5, code: '', verified: true, place: 'Downtown', where: 2, pub: 'p' }, o = { files: files({ updated: 5, top: [row], codes: { [row.id]: 'TAPE' } }) };
  let t = performance.now(); const slow = full({ ...o, feed: firebaseFeed(silent.url, 2500) }); assert.deepEqual((await slow.top()).map((e) => e.name), ['LISTED']); assert.ok(performance.now() - t < 1200, `${performance.now() - t} ms`); assert.equal(await slow.code(row.id), 'TAPE');
  await add(51, 6e9); t = performance.now(); const lazy = full({ ...o, verify: async () => { await new Promise((ok) => setTimeout(ok, 900)); return { ok: true, score: 6e9, place: '' }; } }); assert.equal((await lazy.top()).length, 1); assert.ok(performance.now() - t < 700); await lazy.quiet(); assert.equal((await lazy.top()).length, 2); good.db.clear();
});

test('nobody answering is not an empty board', async () => {
  mem.clear(); const lb = full({ feed: firebaseFeed(down.url), files: nobody }); await assert.rejects(lb.top()); await assert.rejects(lb.recent()); assert.deepEqual(await full({ files: nobody }).top(), []);
  const r = run(32, 7000); await lb.submit(r, encodeReplay(r)); assert.equal((await lb.top()).length, 1, 'own runs are always there');
});

test('without a network a claim stays on the device, and goes out by itself the next time', async () => {
  mem.clear(); good.db.clear(); const r = run(31, 5000), code = encodeReplay(r), off = full({ feed: firebaseFeed(down.url), files: nobody }); assert.equal((await off.submit(r, code)).ok, false); assert.deepEqual((await off.top()).map((e) => [e.score, e.verified]), [[5000, false]]); assert.equal(prefs.filed(code), false);
  const on = full(); await on.quiet(); assert.equal(good.db.size, 1); assert.equal(prefs.filed(code), true); await full().quiet(); assert.equal(good.db.size, 1); assert.deepEqual((await full({ feed: null }).top()).map((e) => e.score), [5000]); good.db.clear();
  // one the database does not want (its rules have changed, say) does not keep the others at home
  mem.clear(); const l = [run(34, 9000), run(35, 8000)].map((x) => ({ x, c: encodeReplay(x) })), out = full({ feed: firebaseFeed(down.url), files: nobody }); for (const { x, c } of l) await out.submit(x, c);
  const real = firebaseFeed(good.url), picky = full({ feed: { ...real, add: async (x) => (x.score === 9000 ? { ok: false, id: '', no: true } : real.add(x)) } }); await picky.quiet(); assert.deepEqual([...good.db.values()].map((r) => r.s), [8000]); assert.equal(prefs.filed(l[0].c), false); good.db.clear();
});

test('the opening screen and the invoice make do with the short list, and never ask the database', async () => {
  mem.clear(); const row = (n: number, score: number) => ({ id: n.toString(16).padStart(32, '0'), name: 'P' + n, score, at: n, code: 'c' + n, verified: true, where: 2, pub: 'p' + n }), top = [9e9, 8e9, 7e9, 6e9, 5e9].map((s, i) => row(i, s));
  const list = files({ top, doom: [row(9, doomScore(1200))], ranks: { top: [...top.map((e) => e.score), 4e9, 3e9], doom: [doomScore(1200)], places: { 2: [9e9, 3e9], 4: Array.from({ length: 25 }, (_, i) => 1e9 - i) } } }), deep = async () => { throw new Error('not today'); }, b = createBoard({ files: list, deep, db: '' });
  assert.deepEqual((await b.top(5)).map((e) => e.name), ['P0', 'P1', 'P2', 'P3', 'P4']); assert.equal((await b.doom(3)).length, 1); assert.equal(await b.rank(3.5e9), 7); assert.equal(await b.rank(3.5e9, 2), 2); assert.equal(await b.rank(5, 3), 1, 'nobody has been there'); assert.equal(await b.rank(5, 4), 0, 'too far down to say'); assert.equal(await b.rank(doomScore(1000)), 1);
  const r = run(33, 8.5e9), code = encodeReplay(r); assert.equal((await b.submit(r, code)).ok, false); assert.deepEqual((await b.top(5)).map((e) => [e.name, e.mine]).slice(0, 3), [['P0', false], ['ACE', true], ['P1', false]]); assert.equal(await b.rank(8.4e9), 3); assert.deepEqual((await b.recent()).map((e) => e.code), [code], 'no whole board, but one\'s own runs'); assert.equal((await b.at(1)).length, 1); await assert.rejects(b.at(3));
  mem.clear(); const half = createBoard({ files: list, deep: async (c) => full({ files: nobody, changed: c }), db: '' }); assert.deepEqual((await half.top()).map((e) => e.name), ['P0', 'P1', 'P2', 'P3', 'P4'], 'the whole list does not come through, the short one had'); assert.equal((await half.doom()).length, 1);
  const none = createBoard({ files: nobody, deep, db: '' }); await assert.rejects(none.top(5)); assert.equal(await none.rank(5), 0, 'nobody knows'); assert.deepEqual(await createBoard({ files: files({ v: 2 }), deep, db: '' }).top(5), [], 'last season does not count'); good.db.clear();
});

/** Somebody at the stick: a few dozen moves at moments of their own. */
const flown = (seed: number, score: number, name = 'ACE', change?: (f: Replay['frames']) => void): Replay => {
  let r = seed * 7919 + 1; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647, frames: Replay['frames'] = []; let sx = 0, sy = 0, burn = false;
  for (let i = 0; i < 400; i++) { if (rnd() < 0.08) sx = Math.floor(rnd() * 15) - 7; if (rnd() < 0.05) sy = Math.floor(rnd() * 15) - 7; if (rnd() < 0.03) burn = !burn; frames.push({ sx, sy, burn, boom: false }); }
  change?.(frames); return { ...HEAD, v: 2, name, score, steps: 1200, frames };
};

test('a record filed a minute ago stands on the opening screen of everybody else, a fake one does not, and nobody waits for it', async () => {
  mem.clear(); good.db.clear(); const row = (n: number, score: number) => ({ id: n.toString(16).padStart(32, '0'), name: 'P' + n, score, at: n, code: 'c' + n, verified: true, where: 2, pub: 'p' + n }), top = [9e9, 8e9, 7e9, 6e9, 5e9].map((s, i) => row(i, s)), old = Math.floor(Date.now() / 1000) - 4000, before = good.reads();
  const list = (o: object = {}) => files({ updated: old, top, ask: { top: [5e9 + 1, 9e11], doom: [5e14, 1e15] }, out: [], ...o }), deep = async (changed: () => void) => full({ changed }), opened: ReturnType<typeof createBoard>[] = [], open = (o: object = {}, x: object = {}) => { const b = createBoard({ files: list(o), db: good.url, deep, settled: 0, luck: 0.5, ...x }); opened.push(b); return b; };
  await add(71, 4e9); assert.equal((await open().top(5)).length, 5); await new Promise((ok) => setTimeout(ok, 60)); assert.equal(good.reads(), before + 1); // too small to be asked for
  await add(72, 7.5e9, 7.5e9, 'NEW'); await add(73, 800e9, 5, 'FAKE'); const b = open(); assert.deepEqual((await b.top(5)).map((e) => e.name), ['P0', 'P1', 'P2', 'P3', 'P4'], 'the list first'); for (let i = 0; i < 50 && (await b.top(5))[2].name !== 'NEW'; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.deepEqual((await b.top(5)).map((e) => e.name), ['P0', 'P1', 'NEW', 'P2', 'P3']); assert.equal(await b.rank(7.2e9), 2, 'there are no ranks in this file, but the new one counts');
  const now = good.reads(); await b.top(5); await b.top(5); assert.equal(good.reads(), now, 'not every time'); await open({ day: 100_000 }).top(5); await open({ updated: Math.floor(Date.now() / 1000) - 60 }).top(5); await open({}, { settled: 1e9 }).top(5); await new Promise((ok) => setTimeout(ok, 60)); assert.equal(good.reads(), now, 'not on a very busy day, not right after the referee, not in the first seconds');
  const known = open({ out: [...good.db.keys()].map((id) => id.slice(0, SHORT)) }, { deep: async () => { throw new Error('nothing to fly'); } }); await known.top(5); await new Promise((ok) => setTimeout(ok, 60)); assert.equal((await known.top(5)).length, 5); good.db.clear();
});

test('a copied run is recognised, two honest ones are not', () => {
  const m = (r: Replay) => movesOf(encodeReplay(r)), a = m(flown(1, 9e9));
  const copies = [flown(1, 9e9, 'B', (f) => { f[20].boom = f[21].boom = true; }), flown(1, 91e8, 'B', (f) => { f[390].sx = f[390].sx > 0 ? f[390].sx - 1 : f[390].sx + 1; }), flown(1, 92e8, 'B', (f) => { f.splice(300, 0, f[300]); }), flown(1, 93e8, 'B', (f) => { for (let i = 330; i < 340; i++) f[i] = { ...f[i], sx: 0 }; })];
  for (const [i, c] of copies.entries()) assert.equal(isCopy(m(c), a, false), true, 'copy ' + i);
  for (let i = 2; i < 200; i++) assert.equal(isCopy(m(flown(i, 9e9)), a, true), false);
  const lazy = (at: number, score: number) => m({ ...HEAD, v: 2, name: 'L', score, steps: 1200, frames: Array.from({ length: 400 }, (_, i) => ({ sx: 0, sy: 0, burn: i > at, boom: false })) });
  assert.equal(isCopy(lazy(40, 5), lazy(41, 6), false), false, 'two beginners who hold one key'); assert.equal(isCopy(lazy(40, 5), lazy(40, 5), true), true);
});

test('fakes that were found out make room, copies and hidden players never show', async () => {
  mem.clear(); good.db.clear(); const file = async (r: Replay, n: number, real = r.score) => { const code = encodeReplay(r); truth[code] = real; assert.ok((await firebaseFeed(good.url).add({ name: r.name, score: r.score, code, player: someone(n) })).ok); };
  await file(flown(1, 9e9, 'CHAMP'), 1); good.db.forEach((r) => { r.t -= 60_000; }); for (let i = 0; i < 9; i++) await file(flown(50 + i, 890e9 + i, 'LIAR'), 50 + i, 5); await file(flown(1, 9e9, 'THIEF', (f) => { f[9].boom = true; }), 2); await file(flown(3, 8e9, 'SLUR'), 3); await file(flown(4, 7e9, 'LAST'), 4);
  const list = files({ hide: { runs: [], names: ['slur'], players: [] } }), lb = full({ files: list }); assert.equal((await lb.recent()).some((e) => e.name === 'LIAR'), false, 'nobody hears of a world record before it has been flown');
  await lb.quiet(); assert.equal((await settledTop(lb))[0].name, 'CHAMP'); assert.deepEqual((await settledTop(lb)).map((e) => e.name), ['CHAMP', 'LAST']); assert.equal((await lb.recent()).some((e) => e.name === 'LIAR' || e.name === 'SLUR'), false);
  let late = true; const slow = full({ files: list, verify: async (code) => (late ? { ok: false, score: 0, place: '', late: true } : { ok: true, score: truth[code], place: '' }) }); await slow.top(); await slow.quiet(); assert.deepEqual(await slow.top(), []); late = false; assert.equal((await settledTop(slow))[0].name, 'CHAMP', 'too slow is not the same as false');
  const told = full({ files: files({ bad: [...good.db].filter(([, r]) => r.n === 'LIAR').map(([id]) => id.slice(0, SHORT)) }), verify: async (code) => { assert.equal(truth[code] === 5, false, 'the referee has said so already'); return verify(code); } }); await settledTop(told); good.db.clear();
});

test('two people at the same moment, and both see both', async () => {
  mem.clear(); good.db.clear(); const a = run(61, 5e9, 'ANNA'), b = run(62, 6e9, 'BERT'); for (const r of [a, b]) truth[encodeReplay(r)] = r.score; await Promise.all([a, b].map((r, i) => firebaseFeed(good.url).add({ name: r.name, score: r.score, code: encodeReplay(r), player: someone(i) })));
  assert.deepEqual((await settledTop(full())).map((e) => e.name), ['BERT', 'ANNA']); good.db.clear();
});

test('nonsense in a list costs nobody the rest of it, and without a line the board shows what is on the device', async () => {
  mem.clear(); good.db.clear(); const row = (n: number, more: object = {}) => ({ id: n.toString(16).padStart(32, '0'), name: 'P' + n, score: n * 1e9, at: n, code: 'c' + n, verified: true, where: 2, pub: 'p' + n, ...more }), odd = [row(9), null, 7, 'x', { id: 5 }, row(8, { score: 'many' }), row(7, { name: { evil: 1 }, code: 5 }), row(6, { at: null }), row(5)];
  const list = files({ top: odd, doom: [null], recent: odd, places: { 2: odd, 3: 5 }, ranks: { top: [9e9, 'x', null, 5e9], doom: 7, places: null }, ask: { top: 'a' }, bad: [5], hide: 7, day: 'x', out: { a: 1 } }), lb = full({ files: list }), b = createBoard({ files: list, db: good.url, deep: async () => lb, settled: 0 });
  assert.deepEqual((await lb.top()).map((e) => e.name), ['P9', 'ANONYMOUS', 'P5']); assert.equal((await lb.at(2)).length, 3); assert.deepEqual((await b.top(5)).map((e) => e.score), [9e9, 7e9, 5e9]); assert.equal(await b.rank(6e9), 2); assert.equal((await lb.recent()).length, 3);
  const r = run(36, 4000), code = encodeReplay(r), never = createBoard({ files: nobody, db: '', deep: () => new Promise(() => {}), wait: 60 }); assert.equal((await never.submit(r, code)).ok, false); assert.deepEqual((await never.top()).map((e) => e.score), [4000]); await assert.rejects(never.at(3), /no line/); mem.clear();
});

test('pages of junk hide nothing', async () => {
  good.db.clear(); const f = firebaseFeed(good.url), r = flown(5, 6e9), code = encodeReplay(r); for (let i = 0; i < 1100; i++) good.db.set(i.toString(16).padStart(32, '0'), { n: 'J', s: 5, t: 1000 + i, c: 'AAAAAAAAAAAA', p: player });
  await f.add({ name: 'HONEST', score: 6e9, code, player }); const all = await f.all(0); assert.deepEqual(all.runs.map((x) => x.name), ['HONEST']); assert.ok(Math.abs(all.readTo - Date.now() / 1000) < 5);
  good.db.clear(); await f.add({ name: 'HONEST', score: 6e9, code, player }); for (let i = 0; i < 40; i++) good.db.set(i.toString(16).padStart(32, '0'), { n: 'J', s: 5, t: Date.now() + 5000 + i, c: 'AAAAAAAAAAAA', p: player });
  assert.deepEqual((await f.read(0, 40)).map((x) => x.name), ['HONEST']); good.db.clear();
});

test('the form and the board agree about names', () => { for (const n of ['Isis', 'Van Dyke', 'Dyke', 'Bitchin', 'K K K', 'Pussycat', 'fuuuuck', 'ASSASSIN', 'Hello']) assert.equal(isRude(n), cleanName(n) === 'ANONYMOUS', n); for (const n of ['Isis', 'Van Dyke', 'Assassin']) assert.equal(isRude(n), false, n); assert.equal(isRude('fuuuuck'), true); });
