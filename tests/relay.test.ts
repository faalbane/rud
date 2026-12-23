/** The twin (src/twin), its post: recorded runs in the live loop, by hand and as films, with a worker who is quick, slow, late, dead or not there at all. Whatever happens the run has to be the recorded one, and nothing may stand still for long. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { recorded } from '../scripts/same.ts';
import type { Film } from '../src/clip/film.ts';
import { Scout } from '../src/clip/scout.ts';
import { advance, engage, free, scout, session, settled } from '../src/session.ts';
import { createSim, decodeReplay, encodeReplay, initPhysics, makeReplay } from '../src/sim/sim.ts';
import { serve, type Order, type Word } from '../src/twin/serve.ts';
import { Twin, type Agency } from '../src/twin/twin.ts';

await initPhysics(); const RUNS = recorded().runs; type Run = (typeof RUNS)[number];

/** A clock on which nothing takes time unless somebody says so: both halves live in one thread, and the post between them is as slow as one likes. */
class Clock {
  now = 0; private jobs: { at: number; f: () => void }[] = [];
  in(ms: number, f: () => void): void { const j = { at: this.now + Math.max(0, ms), f }; let i = this.jobs.length; while (i > 0 && this.jobs[i - 1].at > j.at) i--; this.jobs.splice(i, 0, j); }
  pass(ms: number): void { const to = this.now + ms; while (this.jobs.length && this.jobs[0].at <= to) { const j = this.jobs.shift()!; this.now = Math.max(this.now, j.at); j.f(); } this.now = to; }
}
/** post: ms a letter takes. step: ms he needs for one of the crash; in flight it is a tenth of that. */
interface Weather { post(): number; step(): number }
interface Man { alive: boolean; gone(why: string): void }

/** A worker by this clock: he does one thing after the other, and letters do not overtake each other. */
const worker = (clock: Clock, w: Weather, men: Man[], crash: () => boolean): Agency => (hear, gone) => {
  const me: Man = { alive: true, gone }; men.push(me); let done = 0, there = 0, back = 0, step = 0;
  const mind = serve((word: Word) => {
    done = Math.max(done, clock.now); if (word.t === 'here' || word.t === 'at') { const ms = Math.max(0, word.step - step) * w.step() * (crash() ? 1 : 0.1); step = word.step; done += ms; word.ms = ms; }
    const letter = structuredClone(word); back = Math.max(back, done + w.post()); clock.in(back - clock.now, () => { if (me.alive) hear(letter); });
  }, (f) => clock.in(Math.max(0.01, done - clock.now), () => { if (me.alive) f(); }));
  return { post(o: Order) { const letter = structuredClone(o); there = Math.max(there, clock.now + w.post()); clock.in(there - clock.now, () => { if (!me.alive) return; if (letter.t === 'run') step = 0; mind(letter); }); }, end() { me.alive = false; } };
};

/** worker: null = nobody to be had. picture: ms from one to the next. feed: on record, watched and not flown. dies: so many steps after the hit he is not heard of any more; told: and the page is told so. hand: from this many steps after the hit on a hundred steps by hand. */
interface Flight { worker: Weather | null; picture(): number; feed?: boolean; dies?: number; told?: boolean; hand?: number }
/** bad: what is wrong with the run. led: pictures the worker has counted; late, shown: see twin.ts. jump: most steps from one picture to the next, still: longest time without a step, ms, both after the hit and not in slow motion. said: how many events of which kind have arrived. */
interface Flown { bad: string; led: number; late: number; shown: number; jump: number; still: number; said: string; diary: string }

/** What a scout has found out has to be the same wherever he was: everything he has, except what he works with. */
const TOOLS = new Set(['sim', 'away', 'late', 'raw', 'cars', 'leads', 'from', 'frames', 'last']);
const same = (a: Scout, t: Run): string => { const r = decodeReplay(t.code), b = new Scout(r.start, r.frames); b.work(1e9); const bad = Object.keys(b).filter((k) => { if (TOOLS.has(k)) return false; try { assert.deepEqual(a[k as keyof Scout], b[k as keyof Scout]); return false; } catch { return true; } }); return bad.length ? `the scout is wrong about ${bad.join(', ')}` : b.done ? '' : 'the scout is not done'; };

/** One recorded run in the live loop, with somebody who presses the same keys at the same moments. */
async function fly(t: Run, F: Flight): Promise<Flown> {
  const r = decodeReplay(t.code), clock = new Clock(), men: Man[] = [], twin = new Twin(F.worker ? worker(clock, F.worker, men, () => s.sim.sinceImpact >= 0) : () => null), sim = createSim(r.start), s = session(sim, r.name, F.feed ? r.frames : null), events = new Map<string, number>(); let key = 0, after = 0, led = 0, still = 0, longest = 0, jump = 0, pictures = 0;
  const read = () => ({ ...(r.frames[key++] ?? { sx: 0, sy: 0, burn: false, boom: false }) }); engage(twin); twin.prepare(t.place); const ahead = F.feed ? new Scout(r.start, r.frames) : null; if (ahead) { s.film = { scout: ahead } as Film; scout(s); }
  while (after < 60 && pictures++ < 90_000) {
    if (pictures < 30) await null; // his physics engine is a promise, and time stands still for those here
    const ms = F.picture(), dt = Math.min(ms, 100) / 1000, was = s.sim.step, since = s.sim.sinceImpact, hand = F.hand !== undefined && since >= F.hand && since < F.hand + 100, slow = s.sim.timeScale;
    if (F.dies !== undefined && since >= F.dies) for (const m of men) if (m.alive) { m.alive = false; if (F.told) m.gone('died'); }
    clock.pass(ms); advance(s, dt * slow, read, F.feed ? 9 : 6, hand ? 0 : dt); for (const e of s.sim.drain()) { if (!events.has('settled')) events.set(e.t, (events.get(e.t) ?? 0) + 1); } // what comes after the end depends on how long somebody looks
    if (settled(s.sim)) after++; if (s.sim === sim || slow < 0.5 || settled(s.sim)) { still = 0; if (s.sim !== sim) led++; continue; } led++; const n = s.sim.step - was; jump = Math.max(jump, n); still = n ? 0 : still + ms; longest = Math.max(longest, still);
  }
  const known = !ahead ? '' : F.dies === undefined && (!ahead.done || ahead.late) ? 'the scout did not come back' : (ahead.away = false, ahead.work(1e9), same(ahead, t));
  engage(null); const { sim: end } = s, code = encodeReplay(makeReplay(end, r.name)), bill = [...end.ledger.values()].reduce((a, b) => a + b.value, 0);
  const bad = !settled(end) ? 'it does not end' : end.total !== t.total ? `$${end.total} instead of $${t.total}` : code !== t.code ? 'the same run, but saved as something else' : end.place !== t.place ? 'another place' : bill !== end.damage ? `a bill of ${bill} for ${end.damage}` : known;
  const out = { bad, led, late: twin.late, shown: twin.shown, jump, still: longest, said: [...events].map(([a, b]) => `${a} ${b}`).sort().join(', '), diary: twin.diary.join('; ') }; free(s); twin.dismiss(); return out;
}
const every = (n: number) => () => n;
const random = (seed: number) => { let r = seed; return () => (r = (r * 48271) % 2147483647) / 2147483647; };
/** What a run says of itself when the page counts alone: every event has to arrive once, and only once, whoever counts. */
const alone = new Map<string, string>();
const plain = async (t: Run): Promise<string> => { let a = alone.get(t.name); if (a === undefined) alone.set(t.name, (a = (await fly(t, { worker: null, picture: every(1000 / 60) })).said)); return a; };
/** Every third run, beginning with this one. */
const some = (from: number): Run[] => RUNS.filter((_, i) => i % 3 === from);

test('a quick worker, sixty pictures a second: he takes over, and no picture waits', async () => {
  for (const t of some(0)) {
    const f = await fly(t, { worker: { post: every(0.4), step: every(3) }, picture: every(1000 / 60) }), say = `${t.name}: ${f.diary}`;
    assert.equal(f.bad, '', say); assert.ok(f.led > 60, `${say}, ${f.led} pictures`); assert.equal(f.late, 0, say); assert.ok(f.jump <= 2, `${say}, ${f.jump} steps at once`); assert.ok(f.still < 60, `${say}, stood still for ${f.still} ms`); assert.equal(f.said, await plain(t), say);
  }
});

test('a slow worker, thirty pictures a second: the world gets slower, and never jumps', async () => {
  for (const t of some(1).slice(0, 5)) {
    const f = await fly(t, { worker: { post: every(1), step: every(24) }, picture: every(1000 / 30) }), say = `${t.name}: ${f.diary}`;
    assert.equal(f.bad, '', say); assert.ok(f.led > 60, `${say}, ${f.led} pictures`); assert.ok(f.late < f.shown * 0.02, `${say}: ${f.late} of ${f.shown} late`); assert.ok(f.jump <= 2, `${say}, ${f.jump} steps at once`); assert.ok(f.still < 120, `${say}, stood still for ${f.still} ms`); assert.equal(f.said, await plain(t), say);
  }
});

test('bad weather: letters that take up to a tenth of a second, steps and pictures of all lengths', async () => {
  for (const [i, t] of some(2).slice(0, 5).entries()) {
    const r = random(31 + i), f = await fly(t, { worker: { post: () => 100 * r() ** 3, step: () => 1 + 30 * r() ** 4 }, picture: () => (r() < 0.85 ? 12 + 10 * r() : 40 + 150 * r()), feed: i % 2 === 1 }), say = `${t.name}: ${f.diary}`;
    assert.equal(f.bad, '', say); assert.ok(f.led > 60, `${say}, ${f.led} pictures`); assert.equal(f.said, await plain(t), say);
  }
});

test('a run on record: he is ahead, and no picture waits', async () => {
  for (const t of some(1).slice(5)) {
    const f = await fly(t, { worker: { post: every(0.4), step: every(4) }, picture: every(1000 / 60), feed: true }), say = `${t.name}: ${f.diary}`;
    assert.equal(f.bad, '', say); assert.ok(f.led > 60, `${say}, ${f.led} pictures`); assert.equal(f.late, 0, say); assert.ok(f.jump <= 2, `${say}, ${f.jump} steps at once`); assert.ok(f.still < 60, `${say}, stood still for ${f.still} ms`); assert.equal(f.said, await plain(t), say);
  }
});

test('he dies in the middle of it, or somebody steps by hand: the page goes on by itself', async () => {
  for (const [i, t] of some(2).slice(5).entries()) {
    const f = await fly(t, { worker: { post: every(0.5), step: every(4) }, picture: every(1000 / 60), feed: i === 0 || i === 1, ...(i < 4 ? { dies: [0, 45, 150, 300][i], told: i % 2 === 0 } : { hand: 90 }) }), say = `${t.name}, ${i}: ${f.diary}`;
    assert.equal(f.bad, '', say); assert.ok(f.led >= (i ? 20 : 0), `${say}, ${f.led} pictures`); assert.equal(f.said, await plain(t), say);
  }
});

test('he comes too late for the hit, or never, or knows nothing', async () => {
  const late = random(5), [a, b, c] = some(0);
  const f = await fly(a, { worker: { post: () => 180 + 20 * late(), step: every(2) }, picture: every(1000 / 60) }); assert.equal(f.bad, '', f.diary); assert.equal(f.said, await plain(a), f.diary);
  const g = await fly(b, { worker: { post: every(1e9), step: every(2) }, picture: every(1000 / 60) }); assert.equal(g.bad, '', g.diary); assert.equal(g.led, 0); assert.equal(g.said, await plain(b), g.diary);
  const h = await fly(c, { worker: { post: every(1), step: every(70) }, picture: every(1000 / 60) }); assert.equal(h.bad, '', h.diary); assert.equal(h.said, await plain(c), h.diary);
});
