import assert from 'node:assert/strict';
import { test } from 'node:test';
import { referee, TOP, type Memory } from '../scripts/referee.ts';
import type { BoardFile } from '../src/net/leaderboard.ts';
import type { Submission } from '../src/net/protocol.ts';
import { encodeReplay } from '../src/sim/replay.ts';
import { doomScore } from '../src/sim/score.ts';

const NOW = 1_800_000_000, truth = new Map<string, number>(); let n = 0;
/** A run at moments of its own; `like` borrows somebody else's. */
const run = (name: string, score: number, o: { at?: number; pub?: string; real?: number; like?: number; boom?: number } = {}): Submission => {
  const seed = o.like ?? ++n; let r = seed * 7919 + 1; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647; let sx = 0, burn = false;
  const frames = Array.from({ length: 300 }, (_, i) => { if (rnd() < 0.1) sx = Math.floor(rnd() * 15) - 7; if (rnd() < 0.03) burn = !burn; return { sx, sy: 0, burn, boom: i === o.boom }; });
  const code = encodeReplay({ start: { drop: false, place: 2 }, place: 1, v: 2, name, score, steps: 900, frames }), id = (++n).toString(16).padStart(32, '0'); truth.set(code, o.real ?? score); return { id, name, score, code, at: o.at ?? NOW + n, pub: o.pub ?? 'p' + n };
};
const none = { players: [], runs: [], names: [] };
/** Passes over a growing database, `can` flights each. */
const season = (can = Infinity) => {
  const db: Submission[] = []; let file: BoardFile | null = null, memory: Memory | null = null, flights = 0;
  return { db, get file() { return file!; }, get memory() { return memory!; }, get flights() { return flights; },
    pass(now: number, mod = none) { flights = 0; const since = (file?.updated ?? 0) - 3600, r = referee({ old: file, memory, subs: db.filter((s) => s.at >= since && s.at <= now), readTo: now, mod, fly: (c) => { flights++; return { ok: true, score: truth.get(c) ?? 0, place: 'Downtown' }; }, over: () => flights >= can }); file = JSON.parse(JSON.stringify(r.file)); memory = JSON.parse(JSON.stringify(r.memory)); return r; } };
};
const names = (f: BoardFile) => f.top.map((e) => e.name);

test('honest runs get on, fakes do not, best per player and class', () => {
  const s = season(); s.db.push(run('A', 5e9, { pub: 'a' }), run('A', 7e9, { pub: 'a' }), run('B', 6e9), run('LIAR', 800e9, { real: 5 }), run('A', doomScore(1000), { pub: 'a' })); s.pass(NOW + 1000);
  assert.deepEqual(names(s.file), ['A', 'B']); assert.equal(s.file.top[0].score, 7e9); assert.equal(s.file.doom.length, 1); assert.equal(s.file.bad!.length, 1); assert.equal(s.file.recent.length, 4);
});

test('one keen player does not stop the clock, and nothing is flown twice', () => {
  const s = season(); for (let i = 0; i < 9; i++) s.db.push(run('KEEN', 1e9 + i * 1e6, { pub: 'k', at: NOW + i })); for (let i = 0; i < 70; i++) s.db.push(run('P' + i, 2e9 + i, { at: NOW + 100 + i }));
  let t = NOW + 600; s.pass(t); for (let i = 0; i < 3; i++) { const r = s.pass((t += 600)); assert.equal(r.waiting, 0); assert.equal(s.flights, 0); assert.equal(s.file.updated, t); } assert.ok(names(s.file).includes('KEEN'));
});

test('a flood of fakes delays honest runs, it does not keep them out', () => {
  const s = season(20); let t = NOW + 600; for (let i = 0; i < 100; i++) s.db.push(run('F' + i, 890e9 + i, { real: 5, at: NOW + i })); s.db.push(run('HONEST', 3e9, { at: NOW + 101 }), run('RECORD', 9e9, { at: NOW + 102 }));
  let passes = 0; while (names(s.file ?? { top: [] as BoardFile['top'] } as BoardFile).length < 2 && passes < 12) { for (let i = 0; i < 5; i++) s.db.push(run('G' + i + passes, 895e9 + i, { real: 5, at: t - 300 + i })); s.pass(t); t += 600; passes++; }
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
  const s = season(); for (let i = 0; i < TOP + 50; i++) s.db.push(run('P' + i, 1e9 + i * 1e6, { at: NOW + i })); const t0 = performance.now(); s.pass(NOW + 600); s.pass(NOW + 90_000); s.pass(NOW + 90_600); assert.equal(s.file.top.length, TOP); assert.equal(s.file.top[0].score, 1e9 + (TOP + 49) * 1e6); assert.ok(performance.now() - t0 < 8000);
  assert.ok(s.memory.seen.length < 10, 'forgets what it will not be shown again'); const r = referee({ old: { ...s.file, v: 1 }, memory: { ...s.memory, v: 1 }, subs: [], readTo: 5, mod: none, fly: () => ({ ok: false, score: 0, place: '' }), over: () => false }); assert.equal(r.file.top.length, 0);
});
