import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { DOOM_SHOW, ENTRY, GAME, INPUT_EVERY, LAUNCH, ORBIT, SIM_DT, STACK, STEER } from '../src/config.ts';
import type { DoomCause, InputFrame, Replay, SimEvent, VisitorType } from '../src/types.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
import { doomScore, isDoom, plausible } from '../src/sim/score.ts';
import { groundHeight } from '../src/sim/ground.ts';
import { Rng } from '../src/sim/rng.ts';
import { visitorAt } from '../src/sim/visitors.ts';
import { createSim, decodeReplay, encodeReplay, initPhysics, makeReplay, replayInput, runReplay, type RecordingSim } from '../src/sim/sim.ts';
import { MAX_CODE, MAX_STEPS } from '../src/sim/replay.ts';
import { bots, novice, ring, toRing } from '../scripts/playtest.ts';

const idle: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
type Log = { [T in SimEvent['t']]?: Extract<SimEvent, { t: T }>[] };
interface Run { sim: RecordingSim; hashes: number[]; events: Log; at: Partial<Record<SimEvent['t'], number>> }

/** Plays to the end, hashing the state every second. */
function run(input: (s: RecordingSim) => InputFrame): Run {
  const sim = createSim(), hashes: number[] = [], events: Log = {}, at: Run['at'] = {};
  while (sim.phase !== 'settled') {
    assert.ok(sim.step < MAX_STEPS, 'a run must always end');
    sim.tick(input(sim));
    for (const e of sim.drain()) { ((events[e.t] ??= []) as SimEvent[]).push(e); at[e.t] ??= sim.step; }
    if (sim.step % 60 === 0) hashes.push(sim.hash());
  }
  return { sim, hashes, events, at };
}
const fly = (name: string) => run(bots[name].bot());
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
    assert.deepEqual(decodeReplay(code), { v: GAME.SIM_VERSION, start: s.start, place: s.place, name: 'Tester 1', score: s.total, steps: s.settledStep, frames: s.frames });
  });
  const g = new Rng(5); // worst case: pure noise for a minute and a half
  const frames = Array.from({ length: MAX_STEPS / INPUT_EVERY }, () => ({ sx: g.int(-7, 7), sy: g.int(-7, 7), burn: g.chance(0.5), boom: g.chance(0.5) }));
  const r: Replay = { start: LAUNCH, place: 1, v: 1, name: 'x', score: 999_999_999_999, steps: MAX_STEPS, frames }, code = encodeReplay(r);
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
  const steps = r.steps - 40; assert.equal(runReplay(encodeReplay({ ...r, steps, frames: r.frames.slice(0, Math.ceil(steps / INPUT_EVERY)) })).ok, false);
  assert.throws(() => runReplay(encodeReplay({ ...r, steps })), /leftovers/); // more inputs than time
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
    for (const e of events.damage ?? []) billed += e.add;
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
    assert.ok(s.crashSeconds >= 5 && s.crashSeconds < 21.2, `${s.crashSeconds} s`);
    const { total, damage } = s;
    for (let k = 0; k < 240; k++) { s.tick({ ...idle, sx: 7, boom: k % 3 === 0 }); s.drain(); }
    assert.equal(s.total, total); assert.equal(s.damage, damage);
  }
});

test('hands off, the default course still ends in something expensive', () => {
  const { sim: s } = run(() => idle);
  assert.ok(s.damage > 150e6 && s.damage < 600e6, `$${s.damage}`);
  assert.equal(s.multiplier, 1, 'a newcomer is not halved by default');
  s.free();
});

test('the ship answers at once, stops at once, and never turns by itself', () => {
  const DEG = Math.PI / 180, near = Math.round(0.15 / SIM_DT);
  for (const burn of [false, true]) for (const axis of ['sx', 'sy'] as const) {
    const s = createSim(), nose: number[] = [], path: number[] = [], what = `${axis}, ${burn ? 'Mach 3' : 'coasting'}`;
    while (s.phase !== 'approach' || s.phaseTime < (burn ? 1.8 : 1) || s.step % INPUT_EVERY) { s.tick({ ...idle, burn: burn && s.phase === 'approach' }); s.drain(); }
    const tick = (v: number, n: number) => {
      for (let k = 0; k < n; k++) {
        s.tick({ ...idle, [axis]: v, burn }); s.drain(); const [x, y, z] = s.rocket.vel, c = Math.cos(s.rocket.pitch);
        nose.push(axis === 'sx' ? -s.rocket.yaw * c : s.rocket.pitch); path.push(axis === 'sx' ? Math.atan2(x, -z) * c : Math.atan2(y, Math.hypot(x, z)));
      }
    };
    const rate = (a: number[], k: number) => (a[k] - a[k - 1]) / SIM_DT / DEG, last = (a: number[]) => a[a.length - 1];
    tick(0, 3); tick(7, 30);
    assert.ok(rate(nose, 2 + near) > STEER.RATE * 0.9, `${what}: ${rate(nose, 2 + near)} deg/s after 0.15 s`);
    assert.ok(rate(path, 2 + near) > STEER.RATE * 0.75, `${what}: the path does ${rate(path, 2 + near)} deg/s after 0.15 s`);
    const freed = nose.length - 1; tick(0, near); assert.ok(rate(nose, freed + near) < STEER.RATE * 0.1, `${what}: still turning`);
    tick(0, 24); const rest = last(nose); tick(0, 40);
    assert.ok(Math.abs(last(nose) - rest) < 0.05 * DEG && Math.abs(last(path) - rest) < 0.1 * DEG, `${what}: drifts`);
    for (let k = freed; k < nose.length; k++) assert.ok(nose[k] >= nose[k - 1] - 1e-4, `${what}: swings back`);
    tick(2, INPUT_EVERY); tick(0, 30); const tap = (last(nose) - rest) / DEG; assert.ok(tap > 0.02 && tap < 0.3, `${what}: a tap turns ${tap} degrees`);
    s.free();
  }
});

test('steering reaches the edge of town in time, and orbit is just as quick', () => {
  const s = createSim(); while (s.phase !== 'approach') { s.tick(idle); s.drain(); }
  let held = 0; const lands = () => { const { pos: p, vel: v } = s.rocket; return p[0] + v[0] / -v[1] * p[1]; };
  while (lands() < 480) { s.tick({ ...idle, sx: 7 }); held += SIM_DT; }
  assert.ok(held > 0.4 && held < 2, `${held} s of steering`); s.free();
  const o = createSim(), n = Math.round(0.15 / SIM_DT) + 1; while (o.step < 60) o.tick(idle);
  for (let k = 0; k < n; k++) o.tick({ ...idle, sx: 7, sy: 7 });
  assert.ok(o.rocket.vel[0] > STEER.SLIDE_X * 0.9 && o.rocket.vel[1] > STEER.SLIDE_Y * 0.9);
  for (let k = 0; k < n; k++) o.tick(idle);
  assert.ok(o.rocket.vel[0] < STEER.SLIDE_X * 0.1); o.free();
  const e = createSim(); let entry = 0; while (e.phase !== 'approach') { if (e.phase === 'entry') entry++; e.tick(idle); }
  assert.ok(Math.abs(entry * SIM_DT - ENTRY.DURATION) < 0.05); e.free();
});

test('missing the city costs one rocket and still ends', () => {
  const { sim: s } = run((q) => ({ ...idle, sy: q.phase === 'approach' ? 7 : 0 }));
  assert.ok(s.damage >= 60e6 && s.damage < 90e6, `$${s.damage}`); assert.equal(s.ledger.get('b:ship')?.value, s.damage);
  assert.ok(s.crashSeconds < 8);
  s.free();
});

test('a held burn breaks the sound barrier three times and still steers', () => {
  const turn = (burn: boolean) => { let x = 0; const r = run((s) => { if (s.phase === 'approach' && s.phaseTime < 1.5) x = s.rocket.yaw; return { ...idle, sx: s.phase === 'approach' ? 7 : 0, burn: burn && s.phase === 'approach' }; }); r.sim.free(); return { x, r }; };
  const hot = turn(true), cold = turn(false);
  assert.deepEqual(hot.r.events.mach?.map((e) => e.n), [1, 2, 3]);
  assert.ok(hot.r.sim.stats.topSpeed > 1000);
  assert.ok(Math.abs(hot.x) > Math.abs(cold.x) * 0.95, 'thrust costs no steering');
  const low = fly('Mach 3 downtown'); assert.ok(low.events.sonic?.length, 'and the city hears about it'); low.sim.free();
});

test('vehicles keep accumulating damage, up to a point', () => {
  let twice = 0;
  for (const { sim: s } of runs) {
    twice += s.stats.totalledTwice;
    for (const [key, l] of s.ledger) if (l.kind === 'vehicle') { const v = VEHICLES[s.layout.vehicles[+key.slice(1)].type]; assert.ok(l.value <= v.value * 2.5 + 1, `${l.label} ${l.value}`); }
    for (const b of s.bodies) if (b.kind === 'vehicle') { assert.ok(b.crumple >= 0 && b.crumple <= 1.3); assert.ok(b.squash >= 0.35 && b.squash <= 1); if (s.vehicleWrecked[b.ref]) assert.ok(b.crumple >= 0.5); }
  }
  assert.ok(twice > 0);
});

test('contacts know what hit what, and fuel burns out', () => {
  const all = new Set<string>();
  for (const { sim: s, events } of runs) {
    for (const e of events.contact ?? []) { all.add(e.a); all.add(e.b); }
    for (const e of events.ignite ?? []) assert.ok(events.spill?.some((q) => q.id === e.id));
    for (const p of s.pools) assert.ok(['wet', 'burning', 'out'].includes(p.state) && p.r > 0);
  }
  for (const m of ['steel', 'glass', 'concrete', 'asphalt']) assert.ok(all.has(m), m);
});

test('an upset reactor counts down, goes off, and takes the cooling with it', () => {
  const { sim: s, events, at } = fly('nuclear'), boom = events.explosion?.filter((e) => e.kind === 'reactor');
  assert.equal(events.meltdown?.length, 1); assert.equal(boom?.length, 1);
  assert.ok(boom![0].radius >= 120);
  assert.ok(events.failsafe?.some((e) => e.id === 'cooling')); assert.ok(at.failsafe! >= at.meltdown!);
  assert.equal(s.meltdownIn, -1); assert.equal(s.doom, null);
  s.free();
});

test('on an ordinary day the grain silo is just a very sturdy silo', () => {
  const { sim: s, events } = fly('grain silo');
  assert.equal(events.silo?.[0].state, 'dented'); assert.equal(s.doom, null); assert.ok(!isDoom(s.total)); assert.ok(s.damage < 300e6, `$${s.damage}`);
  s.free();
});

test('the Moon is a place, and hitting almost any of it is not enough', () => {
  const { sim: s, events } = fly('moon, mothership');
  assert.equal(events.tli?.length, 1); assert.equal(s.world, 'moon'); assert.equal(s.doom, null);
  assert.ok(s.moonMeter >= 0.7 && s.moonMeter < 1); assert.ok(events.lunarHit?.some((e) => e.label.startsWith('Mothership')));
  assert.equal(s.total, Math.round(s.damage * s.multiplier));
  s.free();
});

test('what is knocked out of orbit comes down on the city, and is billed twice', () => {
  const { sim: s, events } = fly('space station'), hit = s.layout.satellites.findIndex((q) => q.label === 'Space Station');
  assert.equal(s.satelliteHit[hit], 1); const out = events.deorbit!.find((e) => e.sat === hit)!; assert.ok(out.pieces >= 4);
  assert.equal(events.orbitalHit!.filter((e) => e.sat === hit).length, out.pieces); for (const e of events.orbitalHit!) assert.ok(e.pos.every(Number.isFinite) && Math.abs(e.pos[0]) < 900);
  assert.ok(s.orbital.every((q) => q.landed)); const up = s.ledger.get('o' + hit)!, down = s.ledger.get('r' + hit)!;
  assert.ok(down.label.startsWith('Space Station (')); assert.ok(Math.abs(up.value + down.value - s.layout.satellites[hit].value) < 10);
  s.free();
});

test('coasting is free, chasing things is not', () => {
  const s = createSim(); while (s.phase !== 'approach') { s.tick(idle); s.drain(); } assert.equal(s.rocket.fuel, 1); assert.equal(s.satelliteHit.reduce((a, b) => a + b, 0), 0); s.free();
  const g = createSim(); while (g.phase !== 'entry') { g.tick({ sx: g.step % 80 < 40 ? 7 : -7, sy: 0, burn: true, boom: false }); g.drain(); } assert.ok(g.rocket.fuel < 0.6, String(g.rocket.fuel)); g.free();
});

test('docking: gently or not at all', () => {
  const orbit = (stop: (s: RecordingSim) => InputFrame) => { const s = createSim(), seen: string[] = []; while (s.phase === 'orbit' || s.phase === 'docking') { s.tick(s.docked || s.phase === 'orbit' && s.rocket.pos[2] < ring.z ? idle : stop(s)); for (const e of s.drain()) if (e.t === 'dock') seen.push(e.state); if (s.phase === 'docking') assert.ok(s.dock && Number.isFinite(s.dock.rollError)); } return { s, seen }; };
  const good = orbit((s) => toRing(s)); assert.deepEqual(good.seen, ['start', 'contact']); assert.equal(good.s.docked, true); assert.equal(good.s.fuelMax, STACK.FUEL); assert.ok(good.s.rocket.fuel > 9); assert.equal(good.s.satelliteHit[ring.id], 0); good.s.free();
  const lazy = orbit((s) => s.phase === 'docking' ? idle : toRing(s)); assert.deepEqual(lazy.seen, ['start', 'failed']); assert.equal(lazy.s.docked, false); assert.equal(lazy.s.fuelMax, 1); assert.equal(lazy.s.satelliteHit[ring.id], 1); lazy.s.free();
});

test('without the ring ship nobody leaves for the Moon, however hard they push', () => {
  const s = createSim(); let denied = 0, most = 0;
  while (s.phase === 'orbit') { s.tick({ sx: 7, sy: 7, burn: true, boom: false }); s.rocket.fuel = Math.max(s.rocket.fuel, 0.9); most = Math.max(most, s.tli); for (const e of s.drain()) if (e.t === 'tliDenied') denied++; }
  assert.equal(s.phase, 'entry'); assert.equal(denied, 1); assert.equal(most, 0); assert.ok(-s.rocket.pos[2] >= ORBIT.LENGTH - 40); s.free();
});

test('the ring ship rolls through town and is billed as itself', () => {
  const s = createSim(), bot = bots['ring, downtown'].bot(); let far = 0, from: number[] | null = null, rings = 0;
  while (s.phase !== 'settled') { s.tick(bot(s)); s.drain(); const b = s.bodies.find((q) => q.kind === 'ring'); if (b) { from ??= [b.pos[0], b.pos[2]]; far = Math.max(far, Math.hypot(b.pos[0] - from[0], b.pos[2] - from[1])); assert.ok(b.pos.every(Number.isFinite) && b.quat.every(Number.isFinite)); } rings = s.bodies.filter((q) => q.kind === 'ring').length; assert.ok(rings <= 1); }
  assert.equal(rings, 1); assert.ok(far > 120, `rolled ${far.toFixed(0)} m`); assert.equal(s.fuelMax, 1); assert.ok(s.rocket.fuel <= 1); assert.ok(s.damage > 7e9 && s.damage < 14e9, String(s.damage));
  assert.equal(s.ledger.get('r' + ring.id)?.value, ring.value); assert.ok(s.ledger.has('b:ship')); s.free();
});

const doomed = JSON.parse(await readFile(new URL('fixtures/doom.json', import.meta.url), 'utf8')) as { runs: { cause: DoomCause; step: number; code: string }[]; stack: { score: number; code: string }; odd: Record<VisitorType, { score: number; code: string }> };
test('the reference ring ship landing still pays the same', () => { const r = runReplay(doomed.stack.code); assert.equal(r.ok, true); assert.equal(r.score, doomed.stack.score); assert.equal(r.doom, null); });
for (const cause of ['silo', 'donut', 'moon'] as const) test(`total loss is possible: ${cause}`, () => {
  const f = doomed.runs.find((r) => r.cause === cause); assert.ok(f, 'has a fixture');
  const ref = runReplay(f.code); assert.equal(ref.ok, true); assert.equal(ref.doom, cause); assert.equal(ref.score, doomScore(f.step)); assert.ok(plausible(ref.score));
  const { sim: s, events, at } = playback(decodeReplay(f.code));
  assert.equal(events.doom?.length, 1); assert.equal(at.doom, f.step); assert.deepEqual(s.doom, { cause, step: f.step });
  assert.ok(Math.abs(s.settledStep - f.step - DOOM_SHOW * 60) <= 1);
  assert.deepEqual(events.phase?.slice(-2).map((e) => e.phase), ['doom', 'settled']);
  const total = s.total; for (let k = 0; k < 90; k++) { s.tick({ ...idle, boom: k % 3 === 0 }); s.drain(); } assert.equal(s.total, total);
  s.free();
});

test('out of town: hills are hills, and the weather station is not worth the trip', () => {
  const s = createSim(), L = s.layout; s.free();
  assert.ok(groundHeight(L.base.x, L.base.z) === 0 && groundHeight(L.base.x + 232, L.base.z) > 25 && groundHeight(0, 0) === 0);
  assert.equal(groundHeight(L.biped.x, L.biped.z), L.biped.y);
  const wild = fly('biped'); assert.ok(wild.events.biped?.length, 'somebody was standing there'); assert.ok(wild.sim.bipedAt > 0);
  assert.equal(wild.sim.damage, 74_000_000 + L.biped.value); wild.sim.free();
  const base = fly('desert base'); assert.match(base.sim.stats.impactPlace, /Hangar/); assert.ok(base.sim.damage > 90e6 && base.sim.damage < 400e6, `$${base.sim.damage}`); base.sim.free();
  const navy = fly('navy'); assert.ok(navy.sim.damage > 150e6 && navy.sim.damage < 900e6, `$${navy.sim.damage}`); navy.sim.free();
});

test('unidentified objects can be hit in flight, with consequences', () => {
  /** Puts the ship on a collision course with a visitor for a moment, then back where it was. */
  const meet = (type: string) => {
    const s = createSim(), got: SimEvent[] = [], { id } = s.layout.visitors.find((v) => v.type === type)!, p = s.rocket.pos;
    while (s.phase !== 'approach' || s.phaseTime < 1) { s.tick(idle); s.drain(); }
    const at = visitorAt(s.layout.visitors[id], s.time + 0.05), back = [...p];
    for (let k = 0; k < 3; k++) p[k] = at[k] - s.rocket.vel[k] * 0.05;
    for (let k = 0; k < 12 && !s.visitorHit[id]; k++) s.tick(idle);
    assert.equal(s.visitorHit[id], 1); assert.equal(s.sinceImpact, -1, 'you fly on');
    for (let k = 0; k < 3; k++) p[k] = back[k];
    got.push(...s.drain()); for (let k = 0; k < 300; k++) { s.tick(idle); got.push(...s.drain()); }
    return { s, got };
  };
  const u = meet('ufo'); assert.equal(u.s.multiplier, 3); assert.ok(u.got.some((e) => e.t === 'quake')); assert.ok(u.got.filter((e) => e.t === 'cell').length > 40, 'facades come down');
  assert.ok(u.s.ledger.has('b:quake')); assert.equal(u.s.failsafes, 0); assert.equal(u.s.quake, 0, 'and it stops'); u.s.free();
  const m = meet('mint'); assert.ok(m.got.some((e) => e.t === 'explosion' && e.kind === 'mint')); assert.equal(m.s.multiplier, 1); assert.ok(m.s.damage > 85e6 && m.s.damage < 700e6, `$${m.s.damage}`); m.s.free();
});

for (const type of ['ufo', 'mint'] as const) test(`the reference sighting still counts: ${type}`, () => {
  const run = doomed.odd[type], r = runReplay(run.code); assert.equal(r.ok, true); assert.equal(r.score, run.score);
  const q = playback(decodeReplay(run.code)); assert.ok(q.events.visitor?.some((e) => e.type === type)); q.sim.free();
});

test('nothing in the simulation depends on engine-specific maths, clocks or luck', async () => {
  const dir = new URL('../src/sim/', import.meta.url), banned = /Math\.(random|sin|cos|tan|a?sinh?|a?cosh?|a?tanh?|atan2|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt)\b|\bDate\b|\bperformance\b|\*\*/g;
  for (const f of (await readdir(dir, { recursive: true })).filter((n) => n.endsWith('.ts'))) {
    const code = (await readFile(new URL(f, dir), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal(code.match(banned), null, f);
  }
});
