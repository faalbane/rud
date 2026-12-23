import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gap, HEAD, HERE, READY, READY_HERE, RECENT, referee, SHOWN, TOP, type Memory } from '../scripts/referee.ts';
import { SHORT, type Files } from '../src/net/list.ts';
import type { Submission } from '../src/net/protocol.ts';
import { encodeReplay } from '../src/sim/replay.ts';
import { doomScore } from '../src/sim/score.ts';
import { gzipSync } from 'node:zlib';

const NOW = 1_800_000_000, truth = new Map<string, { score: number; where: number }>(); let n = 0;
/** A run at moments of its own; `like` borrows somebody else's. */
const run = (name: string, score: number, o: { at?: number; pub?: string; real?: number; like?: number; boom?: number; /** Where it says it came down, and where it did. */ place?: number; where?: number } = {}): Submission => {
  const seed = o.like ?? ++n; let r = seed * 7919 + 1; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647; let sx = 0, burn = false;
  const frames = Array.from({ length: 300 }, (_, i) => { if (rnd() < 0.1) sx = Math.floor(rnd() * 15) - 7; if (rnd() < 0.03) burn = !burn; return { sx, sy: 0, burn, boom: i === o.boom }; });
  const code = encodeReplay({ start: { drop: false, place: 2 }, place: o.place ?? 1, v: 3, name, score, steps: 900, frames }), id = (++n).toString(16).padStart(32, '0'); truth.set(code, { score: o.real ?? score, where: o.where ?? o.place ?? 1 }); return { id, name, score, code, at: o.at ?? NOW + n, pub: o.pub ?? 'p' + n };
};
const none = { players: [], runs: [], names: [] };
/** Passes over a growing database, `can` flights each. */
const season = (can = Infinity) => {
  const db: Submission[] = []; let files: Files | null = null, memory: Memory | null = null, flights = 0;
  return { db, get file() { return files?.board as Files['board'] & { places: NonNullable<Files['board']['places']> }; }, get head() { return files!.head; }, get tapes() { return files!.tapes; }, get memory() { return memory!; }, get flights() { return flights; },
    pass(now: number, mod = none) { flights = 0; const since = (memory?.updated ?? 0) - 600, r = referee({ memory, subs: db.filter((s) => s.at >= since && s.at <= now), readTo: now, mod, fly: (c) => { flights++; const t = truth.get(c); return { ok: true, score: t?.score ?? 0, place: 'Downtown', where: t?.where ?? 0 }; }, over: () => flights >= can }); ({ memory, ...files } = JSON.parse(JSON.stringify(r)) as Files & { memory: Memory }); return r; } };
};
const names = (f: { top: { name: string }[] }) => f.top.map((e) => e.name);

test('honest runs get on, fakes do not, best per player and class', () => {
  const s = season(); s.db.push(run('A', 5e9, { pub: 'a' }), run('A', 7e9, { pub: 'a' }), run('B', 6e9), run('LIAR', 800e9, { real: 5 }), run('A', doomScore(1000), { pub: 'a' })); s.pass(NOW + 1000);
  assert.deepEqual(names(s.file), ['A', 'B']); assert.equal(s.file.top[0].score, 7e9); assert.equal(s.file.doom.length, 1); assert.deepEqual(s.file.bad!.map((x) => x.length), [SHORT]); assert.equal(s.file.recent.length, 4);
});

test('one keen player does not stop the clock, and nothing is flown twice', () => {
  const s = season(); for (let i = 0; i < 9; i++) s.db.push(run('KEEN', 1e9 + i * 1e6, { pub: 'k', at: NOW + i })); for (let i = 0; i < 70; i++) s.db.push(run('P' + i, 2e9 + i, { at: NOW + 100 + i }));
  let t = NOW + 600; s.pass(t); for (let i = 0; i < 3; i++) { const r = s.pass((t += 600)); assert.equal(r.waiting, 0); assert.equal(s.flights, 0); assert.equal(s.file.updated, t); } assert.ok(names(s.file).includes('KEEN'));
});

test('a flood of fakes delays honest runs, it does not keep them out', () => {
  const s = season(20); let t = NOW + 600; for (let i = 0; i < 100; i++) s.db.push(run('F' + i, 890e9 + i, { real: 5, at: NOW + i })); s.db.push(run('HONEST', 3e9, { at: NOW + 101 }), run('RECORD', 9e9, { at: NOW + 102 }));
  let passes = 0; while (names(s.file ?? { top: [] }).length < 2 && passes < 12) { for (let i = 0; i < 5; i++) s.db.push(run('G' + i + passes, 895e9 + i, { real: 5, at: t - 300 + i })); s.pass(t); t += 600; passes++; }
  assert.deepEqual(names(s.file), ['RECORD', 'HONEST']); assert.ok(passes <= 12, String(passes));
});

test('copies go, the original stays, whoever is flown first', () => {
  const s = season(); const a = run('CHAMP', 9e9, { at: NOW }); s.db.push(run('THIEF', 9e9, { like: 1000, boom: 7, at: NOW + 50 }), run('OWNER', 9e9, { like: 1000, at: NOW + 10 }), a); s.pass(NOW + 100); assert.deepEqual(names(s.file), ['CHAMP', 'OWNER']);
  s.db.push(run('LATER', 91e8, { like: 1000, boom: 9, at: NOW + 200 })); s.pass(NOW + 700); assert.deepEqual(names(s.file), ['CHAMP', 'OWNER']); assert.equal(s.file.recent.some((e) => e.name === 'LATER'), false); s.pass(NOW + 1300); assert.equal(s.flights, 0);
});

test("nobody loses their place to somebody else using their number", () => {
  const s = season(); s.db.push(run('VICTIM', 5e9, { pub: 'v' }), run('EVIL', 6e9, { pub: 'v' })); s.pass(NOW + 1e4); assert.deepEqual(names(s.file), ['EVIL', 'VICTIM']);
});

test('hidden stays hidden, and the browsers are told', () => {
  const s = season(); const x = run('SLUR', 8e9, { at: NOW }); s.db.push(x, run('OK', 5e9, { at: NOW })); s.pass(NOW + 600); s.pass(NOW + 1200, { ...none, names: ['slur'] } as never); assert.deepEqual(names(s.file), ['OK']); assert.deepEqual(s.file.hide!.runs, [x.id]);
  s.pass(NOW + 90_000, { ...none, names: ['slur'] } as never); assert.deepEqual(s.file.hide!.runs, [x.id]); assert.deepEqual(s.file.hide!.names, ['slur']);
});

test('a full board, a long season, a new version', () => {
  const s = season(); for (let i = 0; i < TOP + 50; i++) s.db.push(run('P' + i, 1e9 + i * 1e6, { at: NOW + i })); const t0 = performance.now(); s.pass(NOW + 600); s.pass(NOW + 90_000); s.pass(NOW + 90_600); assert.equal(s.file.top.length, SHOWN); assert.equal(s.head.ranks.top.length, TOP); assert.equal(s.file.top[0].score, 1e9 + (TOP + 49) * 1e6); assert.ok(performance.now() - t0 < 8000);
  assert.ok(s.memory.seen.length < 10, 'forgets what it will not be shown again'); assert.equal(s.memory.rows.length <= TOP + RECENT + HERE, true);
  const r = referee({ memory: { ...s.memory, v: 1 }, subs: [], readTo: 5, mod: none, fly: () => ({ ok: false, score: 0, place: '', where: 0 }), over: () => false }); assert.equal(r.board.top.length, 0); assert.deepEqual(r.board.places, {}); assert.deepEqual(r.head.ranks.top, []);
});

test('what everybody downloads is small, what few people need is somewhere else', () => {
  const s = season(); for (let i = 0; i < 1200; i++) s.db.push(run('PLAYER ' + i, i % 5 ? 1e9 + i * 1e6 : doomScore(900 + i), { at: NOW + i, place: 1 + (i % 7) })); s.pass(NOW + 2000); s.pass(NOW + 90_000); const kb = (x: unknown) => gzipSync(JSON.stringify(x)).length / 1024;
  assert.ok(kb(s.head) < 9, `head ${kb(s.head).toFixed(1)} KB`); assert.ok(kb(s.file) < 60, `board ${kb(s.file).toFixed(1)} KB`); assert.equal(s.head.top.length, HEAD); assert.equal(s.head.doom.length, HEAD); assert.deepEqual(s.head.top, s.file.top.slice(0, HEAD)); assert.deepEqual(Object.keys(s.head.ranks.places), ['1', '2', '3', '4', '5', '6', '7']);
  assert.ok(s.file.top.slice(0, READY).every((e) => e.code !== '')); assert.ok(s.file.top.slice(READY).every((e) => e.code === '')); for (const e of [...s.file.top, ...s.file.doom, ...s.file.recent, ...Object.values(s.file.places).flat()]) { assert.ok(s.tapes.codes[e.id], 'every row can be watched'); if (e.code) assert.equal(e.code, s.tapes.codes[e.id]); }
  assert.ok(s.memory.rows.every((e) => e.code !== ''), 'the referee forgets no tape');
});
test('where the opening screens look for a new record, and what they need not look at', () => {
  const s = season(); for (let i = 0; i < 9; i++) s.db.push(run('P' + i, (i + 1) * 1e9, { at: NOW + i, pub: 'q' + i })); s.pass(NOW + 600); assert.deepEqual(s.head.ask!.top, [5e9 + 1, 9e11]); assert.equal(s.head.out!.length, 0);
  s.db.push(run('P8', 8.5e9, { at: NOW + 700, pub: 'q8' }), run('CHEAT', 7e9, { at: NOW + 700, real: 5 })); s.pass(NOW + 1200); assert.equal(s.head.out!.length, 2, 'a second best and a fake'); assert.ok(s.head.out!.every((x) => x.length === SHORT)); s.pass(NOW + 90_000); s.pass(NOW + 180_000); assert.equal(s.head.out!.length, 2, 'still known when nobody remembers them otherwise');
  for (let i = 0; i < 40; i++) s.db.push(run('LIAR ' + i, 880e9 + i * 1e6, { at: NOW + 180_100 + i, real: 5 })); s.pass(NOW + 181_000); s.pass(NOW + 182_000); const [from, to] = s.head.ask!.top; assert.equal(from, 5e9 + 1); assert.ok(to > 100e9 && to <= 880.1e9, `${from} to ${to}`); assert.ok(s.head.out!.length <= 3);
  assert.deepEqual(gap(10, 1000, []), [10, 1000]); assert.deepEqual(gap(10, 1000, [10, 10, 10, 10]), [11, 1000], 'junk right at the entrance'); for (let k = 0; k < 200; k++) { const out = Array.from({ length: k % 23 }, (_, i) => 10 + ((i * 7919 + k * 104729) % 990)), [a, b] = gap(10, 1000, out); assert.ok(a >= 10 && b <= 1000 && out.filter((x) => x >= a && x <= b).length <= 3); }
});
test('it knows how busy the day is', () => {
  const s = season(); let t = NOW; for (let k = 0; k < 40; k++) { for (let i = 0; i < 40; i++) s.db.push(run('B' + k + i, 1e6 + i, { at: t + i })); t += 600; s.pass(t); } assert.ok(Math.abs(s.file.day! / 5760 - 1) < 0.1, `${s.file.day} a day`);
  for (let k = 0; k < 40; k++) { t += 600; s.pass(t); } assert.ok(s.file.day! < 300, `${s.file.day} after a quiet night`);
});
test('ten thousand rows in one night: nothing takes long, the best are on the board after the first pass', () => {
  const s = season(200); let r = 1; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647; for (let i = 0; i < 10_000; i++) s.db.push(run('N' + (i % 4000), Math.round(1e8 + rnd() * 9e9), { at: NOW + i * 3, pub: 'n' + (i % 4000), place: 1 + (i % 7), real: i % 10 ? undefined : 7 })); const best = Math.max(...s.db.filter((_, i) => i % 10).map((x) => x.score));
  let t = NOW + 30_000, worst = 0; for (let k = 0; k < 6; k++) { const t0 = performance.now(); s.pass((t += 600)); worst = Math.max(worst, performance.now() - t0); } assert.equal(s.file.top[0].score, best); assert.equal(s.head.ranks.top.length, TOP); assert.ok(worst < 6000, `${worst.toFixed(0)} ms`); assert.ok(Object.values(s.file.places).every((l) => l.length === HERE));
});

test('copies are found among thousands without comparing everybody with everybody', () => {
  const s = season(), like = 5_000_017, one = run('FIRST', 7e9, { at: NOW, like }); s.db.push(one); for (let i = 0; i < 6000; i++) s.db.push(run('N' + i, 1e9 + i * 1e5, { at: NOW + 10 + i })); s.db.push(run('THIEF', 71e8, { at: NOW + 7000, like, boom: 9 }));
  const t0 = performance.now(); s.pass(NOW + 8000); const ms = performance.now() - t0; assert.equal(s.file.top[0].name, 'FIRST'); assert.ok(!s.file.recent.some((e) => e.name === 'THIEF')); assert.equal(s.file.recent.length, RECENT); assert.ok(ms < 8000, `${ms.toFixed(0)} ms`);
});

test('every place keeps its best runs, however small they are next to the others', () => {
  const s = season(); for (let i = 0; i < TOP + 5; i++) s.db.push(run('BIG' + i, 9e9 + i, { at: NOW + i, place: 2 })); for (let i = 0; i < HERE + 6; i++) s.db.push(run('SMALL' + i, 1e8 + i, { at: NOW + 300 + i, place: 4 }));
  s.db.push(run('SMALL0', 2e8, { at: NOW + 400, pub: 'someone', place: 4 }), run('LOST', 3e8, { at: NOW + 401, place: 4, where: 243 })); s.pass(NOW + 600); s.pass(NOW + 90_000); s.pass(NOW + 180_000);
  const p = s.file.places; assert.deepEqual(Object.keys(p), ['2', '4', '243']); assert.equal(p[2].length, HERE); assert.equal(p[4].length, HERE); assert.equal(p[4][0].name, 'SMALL0'); assert.equal(p[4][0].score, 2e8); assert.equal(p[243][0].name, 'LOST', 'where it came down, not where it says it did');
  assert.ok(p[4].slice(0, READY_HERE).every((e) => e.code !== '')); assert.ok(p[4].slice(READY_HERE).every((e) => e.code === '' && e.id && e.where === 4)); assert.ok(p[4].every((e, i) => !i || e.score <= p[4][i - 1].score)); assert.equal(s.head.ranks.top.length, TOP);
  // the same player may lead in several places, and a better run replaces the old one there and nowhere else
  s.db.push(run('ACE', 5e8, { at: NOW + 190_000, pub: 'ace', place: 4 }), run('ACE', 4e8, { at: NOW + 190_001, pub: 'ace', place: 3 })); s.pass(NOW + 200_000); assert.equal(s.file.places[4][0].name, 'ACE'); assert.equal(s.file.places[3][0].name, 'ACE');
  s.db.push(run('ACE', 6e8, { at: NOW + 200_100, pub: 'ace', place: 3 })); s.pass(NOW + 210_000); assert.equal(s.file.places[3].length, 1); assert.equal(s.file.places[3][0].score, 6e8); assert.equal(s.file.places[4][0].score, 5e8);
});
test('the end of the world has a list of its own, not one per place', () => { const s = season(); s.db.push(run('A', doomScore(900), { place: 1 }), run('A', 1e9, { place: 1 })); s.pass(NOW + 1e6); assert.equal(s.file.doom.length, 1); assert.deepEqual(s.file.places[1].map((e) => e.score), [1e9]); });
