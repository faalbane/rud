import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { GAME, INPUT_EVERY } from '../src/config.ts';
import type { InputFrame, Replay, SimEvent } from '../src/types.ts';
import { Rng } from '../src/sim/rng.ts';
import { createSim, decodeReplay, encodeReplay, initPhysics, makeReplay, replayInput, runReplay, type RecordingSim } from '../src/sim/sim.ts';
import { MAX_CODE, MAX_STEPS } from '../src/sim/replay.ts';
import { novice } from '../scripts/playtest.ts';

const idle: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
interface Run { sim: RecordingSim; hashes: number[]; events: Partial<Record<SimEvent['t'], SimEvent[]>> }

/** Plays to the end, hashing the state every second. */
function run(input: (s: RecordingSim) => InputFrame): Run {
  const sim = createSim(), hashes: number[] = [], events: Run['events'] = {};
  while (sim.phase !== 'settled') {
    assert.ok(sim.step < MAX_STEPS, 'a run must always end');
    sim.tick(input(sim));
    for (const e of sim.drain()) (events[e.t] ??= []).push(e);
    if (sim.step % 60 === 0) hashes.push(sim.hash());
  }
  return { sim, hashes, events };
}
const playback = (r: Replay) => run((s) => replayInput(r.frames, s.step));

const SEEDS = [0, 3, 7, 11]; // midrises, fireworks, a tower domino, the freeway
let runs: Run[] = [], codes: string[] = [];
before(async () => {
  await Promise.all([initPhysics(), initPhysics()]); // safe to call from several places
  runs = SEEDS.map((k) => run(novice(k)));
  codes = runs.map((r) => encodeReplay(makeReplay(r.sim, 'Tester 1')));
});

test('a recorded run replays to the same state, second by second', () => {
  codes.forEach((code, i) => {
    const again = playback(decodeReplay(code));
    assert.deepEqual(again.hashes, runs[i].hashes);
    assert.equal(again.sim.total, runs[i].sim.total);
    assert.deepEqual(again.sim.stats, runs[i].sim.stats);
    again.sim.free();
  });
});

test('interleaved sims do not disturb each other', () => {
  const r = decodeReplay(codes[0]), a = createSim(), b = createSim();
  while (a.phase !== 'settled') {
    a.tick(replayInput(r.frames, a.step)); a.drain();
    if (b.step < 1500) { b.tick(idle); b.drain(); }
  }
  assert.equal(a.total, runs[0].sim.total);
  a.free(); b.free();
});

test('inputs between samples are ignored', () => {
  const r = decodeReplay(codes[1]);
  const noisy = run((s) => (s.step % INPUT_EVERY === 0 ? replayInput(r.frames, s.step) : { sx: 7, sy: -7, burn: true, boom: false }));
  assert.equal(noisy.sim.total, runs[1].sim.total);
  noisy.sim.free();
});

test('replay links are short and lossless', () => {
  codes.forEach((code, i) => {
    const s = runs[i].sim;
    assert.ok(code.length <= 500, `${code.length} characters`);
    assert.match(code, /^[A-Za-z0-9_-]+$/);
    assert.deepEqual(decodeReplay(code), { v: GAME.SIM_VERSION, name: 'Tester 1', score: s.total, steps: s.settledStep, frames: s.frames });
  });
  const g = new Rng(5); // worst case: pure noise for a minute and a half
  const frames = Array.from({ length: MAX_STEPS / INPUT_EVERY }, () => ({ sx: g.int(-7, 7), sy: g.int(-7, 7), burn: g.chance(0.5), boom: g.chance(0.5) }));
  const r: Replay = { v: 1, name: 'x', score: 999_999_999_999, steps: MAX_STEPS, frames }, code = encodeReplay(r);
  assert.ok(code.length <= MAX_CODE, `${code.length} characters`);
  assert.deepEqual(decodeReplay(code), r);
});

test('the referee accepts honest runs and rejects edited ones', () => {
  const ok = runReplay(codes[0]);
  assert.equal(ok.ok, true);
  assert.equal(ok.score, runs[0].sim.total);
  assert.equal(ok.claimed, ok.score);
  assert.equal(ok.name, 'Tester 1');
  assert.equal(ok.stats.impactPlace, runs[0].sim.stats.impactPlace);
  const r = decodeReplay(codes[2]);
  assert.equal(runReplay(encodeReplay({ ...r, score: r.score * 2 })).ok, false);
  assert.equal(runReplay(encodeReplay({ ...r, steps: r.steps - 40 })).ok, false);
  assert.equal(runReplay(encodeReplay({ ...r, v: r.v + 1 })).ok, false);
});

test('garbage is refused', () => {
  const g = new Rng(9), c = codes[0], junk = (n: number) => Array.from({ length: n }, () => ABC[g.int(0, 63)]).join('');
  const bad = ['', 'AAAA', 'hello world', '<b>hello</b>....', 'A'.repeat(400), 'A'.repeat(MAX_CODE + 1), c + 'A', c.slice(0, -1), c.slice(5), null as unknown as string, 42 as unknown as string];
  for (const b of bad) assert.throws(() => decodeReplay(b));
  for (let k = 0; k < 300; k++) assert.throws(() => decodeReplay(junk(g.int(12, 300))));
  for (let k = 0; k < 300; k++) {
    const i = g.int(0, c.length - 1), ch = ABC[g.int(0, 63)];
    if (ch !== c[i]) assert.throws(() => decodeReplay(c.slice(0, i) + ch + c.slice(i + 1)));
  }
});

test('the invoice adds up', () => {
  for (const { sim: s, events } of runs) {
    let sum = 0, billed = 0, vehicles = 0;
    for (const l of s.ledger.values()) {
      assert.ok(Number.isInteger(l.value) && l.value >= 0, l.label);
      assert.ok(l.pos.every(Number.isFinite), l.label);
      sum += l.value; if (l.kind === 'vehicle') vehicles++;
    }
    for (const e of events.damage ?? []) if (e.t === 'damage') billed += e.add;
    assert.equal(sum, s.damage);
    assert.equal(billed, s.damage, 'damage events tell the same story');
    assert.equal(s.total, Math.round(s.damage * s.multiplier));
    assert.ok(s.multiplier >= 0.5 && s.multiplier <= 8);
    assert.ok(vehicles >= s.stats.vehicles);
  }
});

test('state stays finite, bounded and consistent', () => {
  for (const { sim: s } of runs) {
    assert.ok(s.bodies.length < 700);
    for (const b of s.bodies) assert.ok(b.pos.every(Number.isFinite) && b.quat.every(Number.isFinite));
    const seen = new Set<number>();
    for (const c of s.clusters) for (const k of c.cells) {
      assert.equal(s.cellAlive[k], 0); assert.equal(s.cellCluster[k], c.id);
      assert.ok(!seen.has(k), 'a cell rides one cluster only'); seen.add(k);
    }
  }
});

test('one impact, one ending, on time, and then the score is final', () => {
  for (const { sim: s, events } of runs) {
    assert.equal(events.impact?.length, 1);
    assert.equal(events.settled?.length, 1);
    assert.ok(s.crashSeconds >= 5 && s.crashSeconds < 16.2, `${s.crashSeconds} s`);
    const { total, damage } = s;
    for (let k = 0; k < 240; k++) { s.tick({ ...idle, sx: 7, boom: k % 3 === 0 }); s.drain(); }
    assert.equal(s.total, total); assert.equal(s.damage, damage);
  }
});

test('hands off: the guidance computer still finds something expensive', () => {
  const { sim: s } = run(() => idle);
  assert.ok(s.damage > 300e6 && s.damage < 1.2e9, `$${s.damage}`);
  assert.equal(s.multiplier, 0.5);
  s.free();
});

test('missing the city costs next to nothing and still ends', () => {
  const { sim: s } = run((q) => ({ ...idle, sy: q.phase === 'approach' ? 7 : 0 }));
  assert.ok(s.damage < 5e6, `$${s.damage}`);
  assert.ok(s.crashSeconds < 8);
  s.free();
});

test('nothing in the simulation depends on engine-specific maths, clocks or luck', async () => {
  const dir = new URL('../src/sim/', import.meta.url), banned = /Math\.(random|sin|cos|tan|a?sinh?|a?cosh?|a?tanh?|atan2|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt)\b|\bDate\b|\bperformance\b|\*\*/g;
  for (const f of await readdir(dir)) {
    const code = (await readFile(new URL(f, dir), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal(code.match(banned), null, f);
  }
});
