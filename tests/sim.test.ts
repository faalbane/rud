/** Whole runs, from a launch or a drop-in to the invoice, flown by the scripted players of scripts/playtest.ts. What a hand feels on the way: flight.test.ts. The crash alone: contact.test.ts. */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { before, test } from 'node:test';
import { CRASH, GAME, INPUT_EVERY, LAUNCH } from '../src/config.ts';
import type { InputFrame, Replay, SimEvent } from '../src/types.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
import { MAX_STEPS } from '../src/sim/replay.ts';
import { isDoom } from '../src/sim/score.ts';
import { createSim, decodeReplay, encodeReplay, initPhysics, makeReplay, replayInput, type RecordingSim } from '../src/sim/sim.ts';
import { bots, novice, type Bot } from '../scripts/playtest.ts';

const idle: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
type Log = { [T in SimEvent['t']]?: Extract<SimEvent, { t: T }>[] };
interface Run { sim: RecordingSim; hashes: number[]; events: Log; at: Partial<Record<SimEvent['t'], number>> }
/** Plays to the end, hashing the state every second. */
function run(bot: Bot): Run {
  const sim = createSim(bot.start ?? LAUNCH), hashes: number[] = [], events: Log = {}, at: Run['at'] = {};
  while (sim.phase !== 'settled') { assert.ok(sim.step < MAX_STEPS, 'a run must always end'); sim.tick(bot(sim)); for (const e of sim.drain()) { ((events[e.t] ??= []) as SimEvent[]).push(e); at[e.t] ??= sim.step; } if (sim.step % 60 === 0) hashes.push(sim.hash()); }
  return { sim, hashes, events, at };
}
const fly = (name: string) => run(bots[name].bot()), playback = (r: Replay) => run(Object.assign((s: RecordingSim) => replayInput(r.frames, s.step), { start: r.start }));

let runs: Run[] = [], codes: string[] = [];
before(async () => {
  await Promise.all([initPhysics(), initPhysics()]); // safe to call from several places
  runs = [0, 1, 2, 3].map((k) => run(novice(k))); codes = runs.map((r) => encodeReplay(makeReplay(r.sim, 'Tester 1'))); // one beginner in each of four places
});

test('a recorded run replays to the same state, second by second', () => {
  codes.forEach((code, i) => { const again = playback(decodeReplay(code)); assert.deepEqual(again.hashes, runs[i].hashes); assert.equal(again.sim.total, runs[i].sim.total); assert.deepEqual(again.sim.stats, runs[i].sim.stats); assert.equal(again.sim.place, runs[i].sim.place); again.sim.free(); });
});
test('two runs at once do not disturb each other', () => {
  const r = decodeReplay(codes[0]), a = createSim(r.start), b = createSim({ drop: true, place: 1 });
  while (a.phase !== 'settled') { a.tick(replayInput(r.frames, a.step)); a.drain(); if (b.step < 900) { b.tick(idle); b.drain(); } } assert.equal(a.total, runs[0].sim.total); a.free(); b.free();
});
test('inputs between samples are ignored', () => {
  const r = decodeReplay(codes[1]), noisy = run(Object.assign((s: RecordingSim) => (s.step % INPUT_EVERY === 0 ? replayInput(r.frames, s.step) : { sx: 7, sy: -7, burn: true, boom: false }), { start: r.start })); assert.equal(noisy.sim.total, runs[1].sim.total); noisy.sim.free();
});
test('a run and its link agree about everything that is in both', () => codes.forEach((code, i) => { const s = runs[i].sim; assert.deepEqual(decodeReplay(code), { v: GAME.SIM_VERSION, start: s.start, place: s.place, name: 'Tester 1', score: s.total, steps: s.settledStep, frames: s.frames }); assert.ok(code.length < 700, String(code.length)); }));

test('the invoice adds up', () => {
  for (const { sim: s, events } of runs) {
    let sum = 0, billed = 0, vehicles = 0; for (const l of s.ledger.values()) { assert.ok(Number.isInteger(l.value) && (l.value >= 0 || l.key === 'b:heart'), l.label); assert.ok(l.pos.every(Number.isFinite), l.label); sum += l.value; if (l.kind === 'vehicle') vehicles++; }
    for (const e of events.damage ?? []) billed += e.add; assert.equal(sum, s.damage); assert.equal(billed, s.damage, 'damage events tell the same story'); assert.equal(s.total, Math.round(s.damage * s.multiplier)); assert.ok(s.multiplier >= 1 && s.multiplier <= 8); assert.ok(vehicles >= s.stats.vehicles);
  }
});
test('state stays finite, bounded and consistent', () => {
  for (const { sim: s } of runs) {
    assert.ok(s.bodies.length < 1_200); for (const b of s.bodies) assert.ok(b.pos.every(Number.isFinite) && b.quat.every(Number.isFinite)); const seen = new Set<number>();
    for (const c of s.clusters) for (const k of c.cells) { assert.equal(s.cellAlive[k], 0); assert.equal(s.cellCluster[k], c.id); assert.ok(!seen.has(k), 'a cell rides one cluster only'); seen.add(k); }
  }
});
test('one impact, one ending, on time, and then the score is final', () => {
  for (const { sim: s, events } of runs) {
    assert.equal(events.impact?.length, 1); assert.equal(events.settled?.length, 1); assert.ok(s.crashSeconds < CRASH.SECONDS + CRASH.GRACE + 3.2, `${s.crashSeconds} s`);
    const { total, damage } = s; for (let k = 0; k < 240; k++) { s.tick({ ...idle, sx: 7, boom: k % 3 === 0 }); s.drain(); } assert.equal(s.total, total); assert.equal(s.damage, damage);
  }
});
test('contacts know what hit what, and fuel burns out', () => {
  const all = new Set<string>(); for (const { sim: s, events } of runs) { for (const e of events.contact ?? []) { all.add(e.a); all.add(e.b); } for (const e of events.ignite ?? []) assert.ok(events.spill?.some((q) => q.id === e.id)); for (const p of s.pools) assert.ok(['wet', 'burning', 'out'].includes(p.state) && p.r > 0); }
  for (const m of ['steel', 'glass', 'concrete', 'asphalt']) assert.ok(all.has(m), m);
});
test('vehicles keep accumulating damage, up to a point, and it shows', () => {
  let twice = 0, dents = 0, parts = 0;
  for (const { sim: s } of runs) {
    twice += s.stats.totalledTwice; for (const [key, l] of s.ledger) if (l.kind === 'vehicle') { const v = VEHICLES[s.layout.vehicles[+key.slice(1)].type]; assert.ok(l.value <= v.value * 2.5 + 1, `${l.label} ${l.value}`); }
    for (const b of s.bodies) if (b.kind === 'vehicle') {
      const v = VEHICLES[s.layout.vehicles[b.ref].type]; assert.ok(b.crumple >= 0 && b.crumple <= 1.3); assert.ok(b.squash >= 0.35 && b.squash <= 1); if (s.vehicleWrecked[b.ref]) assert.ok(b.crumple >= 0.5);
      assert.ok(b.dents!.length <= 4); for (const d of b.dents!) { dents++; assert.ok(Math.abs(d.x) <= v.w / 2 + 1e-9 && Math.abs(d.y) <= v.h / 2 + 1e-9 && Math.abs(d.z) <= v.l / 2 + 1e-9 && d.depth > 0 && d.depth <= 1 && Math.abs(Math.hypot(d.nx, d.ny, d.nz) - 1) < 1e-6, JSON.stringify(d)); } if (b.lost) parts++;
    }
  }
  assert.ok(twice > 0); assert.ok(dents > 60, `${dents} dents`); assert.ok(parts > 20, `${parts} vehicles with something missing`);
});

test('a launch with nobody at the controls ends somewhere, soon, and costs something', () => { const { sim: s } = run(() => idle); assert.ok(s.time < 60); assert.ok(s.damage > 74e6); assert.ok(s.multiplier >= 1, 'nobody is halved by default'); s.free(); });
test('the sea costs one ship and whatever happened to be there', () => { const { sim: s } = fly('sea'); assert.ok(s.place >= 240, String(s.place)); assert.ok(s.ledger.has('b:ship')); assert.ok(s.damage < 400e6, `$${s.damage}`); assert.ok(s.crashSeconds < CRASH.SECONDS + CRASH.GRACE + 0.3); s.free(); });
test('an upset reactor counts down, goes off, and takes the cooling with it', () => {
  const { sim: s, events, at } = fly('nuclear'), boom = events.explosion?.filter((e) => e.kind === 'reactor'); assert.equal(events.meltdown?.length, 1); assert.equal(boom?.length, 1); assert.ok(boom![0].radius >= 120);
  assert.ok(events.failsafe?.some((e) => e.id === 'cooling')); assert.ok(at.failsafe! >= at.meltdown!); assert.equal(s.meltdownIn, -1); assert.equal(s.doom, null); s.free();
});
test('on an ordinary day the grain silo is just a very sturdy silo', () => { const { sim: s, events } = fly('grain silo'); assert.equal(events.silo?.[0].state, 'dented'); assert.equal(s.doom, null); assert.ok(!isDoom(s.total)); assert.ok(s.damage < 400e6, `$${s.damage}`); s.free(); });
test('the Moon is a place, and hitting almost any of it is not enough', () => {
  const { sim: s, events } = fly('moon, mothership'); assert.equal(events.tli?.length, 1); assert.equal(s.world, 'moon'); assert.equal(s.doom, null); assert.ok(s.moonMeter >= 0.7 && s.moonMeter < 1); assert.ok(events.lunarHit?.some((e) => e.label.startsWith('Mothership'))); assert.equal(s.total, Math.round(s.damage * s.multiplier)); s.free();
});
test('the ring ship rolls through town and is billed as itself', () => {
  const bot = bots['ring, downtown'].bot(), s = createSim(bot.start), id = s.space.satellites.findIndex((q) => q.ring); let far = 0, from: number[] | null = null, rings = 0;
  while (s.phase !== 'settled') { s.tick(bot(s)); s.drain(); const b = s.bodies.find((q) => q.kind === 'ring'); if (b) { from ??= [b.pos[0], b.pos[2]]; far = Math.max(far, Math.hypot(b.pos[0] - from[0], b.pos[2] - from[1])); assert.ok(b.pos.every(Number.isFinite) && b.quat.every(Number.isFinite)); } rings = s.bodies.filter((q) => q.kind === 'ring').length; assert.ok(rings <= 1); }
  assert.equal(rings, 1); assert.ok(far > 100, `rolled ${far.toFixed(0)} m`); assert.equal(s.fuelMax, 1); assert.ok(s.rocket.fuel <= 1); assert.equal(s.ledger.get('r' + id)?.value, s.space.satellites[id].value); assert.ok(s.ledger.has('b:ship')); s.free();
});

test('nothing in the simulation depends on engine-specific maths, clocks or luck', async () => {
  const dir = new URL('../src/sim/', import.meta.url), banned = /Math\.(random|sin|cos|tan|a?sinh?|a?cosh?|a?tanh?|atan2|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt)\b|\bDate\b|\bperformance\b|\*\*/g;
  for (const f of (await readdir(dir, { recursive: true })).filter((n) => n.endsWith('.ts'))) { const code = (await readFile(new URL(f, dir), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); assert.equal(code.match(banned), null, f); }
});
