/** A run in a link: what fits, what is refused, and that everybody who reads one reads the same thing. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { GAME, INPUT_EVERY } from '../src/config.ts';
import { peek, readLink } from '../src/boot/link.ts';
import { Rng } from '../src/sim/rng.ts';
import { decodeReplay, encodeReplay, makeReplay, MAX_CODE, MAX_STEPS, runReplay } from '../src/sim/replay.ts';
import { createSim, initPhysics } from '../src/sim/sim.ts';
import type { InputFrame, Replay } from '../src/types.ts';
import { pilot } from '../scripts/playtest.ts';

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', ALL = MAX_STEPS / INPUT_EVERY, RAMP = [0, 2, 4, 6, 7];
/** Fingers on keys: presses of lo..hi seconds, the ramp of src/ui/input.ts with the hiccups of a real clock, both axes at once now and then. */
const keys = (seed: number, n: number, lo: number, hi: number, both = 0.25): InputFrame[] => {
  const g = new Rng(seed), ax = [0, 1].map(() => ({ dir: 0, t: 0, until: 0 })); let burn = false;
  return Array.from({ length: n }, (_, i) => {
    const v = ax.map((a, k) => { if (i >= a.until) { a.dir = a.dir ? 0 : !k || g.chance(both) ? (g.chance(0.5) ? 1 : -1) : 0; a.t = 0; a.until = i + Math.round(g.range(lo, hi) * 20); } a.t += g.chance(0.12) ? 2 : g.chance(0.1) ? 0 : 1; return a.dir * RAMP[Math.min(4, a.t)] + 0; }), most = v[0] && v[1] ? 6 : 7;
    if (g.chance(0.01)) burn = !burn; return { sx: Math.max(-most, Math.min(most, v[0])), sy: Math.max(-most, Math.min(most, v[1])), burn, boom: g.chance(0.0005) };
  });
};
/** A thumb on glass: always on its way to somewhere else. */
const thumb = (seed: number, n: number, haste: number): InputFrame[] => {
  const g = new Rng(seed); let x = 0, y = 0, tx = 0, ty = 0, until = 0; const q = (v: number) => Math.max(-7, Math.min(7, Math.round((Math.abs(v) < 0.12 ? 0 : v) * 7))) + 0;
  return Array.from({ length: n }, (_, i) => { if (i >= until) { until = i + g.int(4, 40); tx = ty = 0; if (g.chance(0.7)) { tx = g.range(-1.1, 1.1); ty = g.range(-1.1, 1.1); } } x += (tx - x) * haste; y += (ty - y) * haste; return { sx: q(x), sy: q(y), burn: i < n / 3, boom: false }; });
};
const pack = (frames: InputFrame[], o: Partial<Replay> = {}): Replay => ({ v: GAME.SIM_VERSION, start: { drop: true, place: 2 }, place: 4, name: 'Somebody 1', score: 12_345_678_901, steps: frames.length * INPUT_EVERY, frames, ...o });

test('five minutes of lively steering fit into a link, and come out again as they went in', () => {
  const cases: [string, InputFrame[], number][] = [['nothing at all', Array.from({ length: ALL }, () => ({ sx: 0, sy: 0, burn: false, boom: false })), 60], ['relaxed', keys(1, ALL, 0.5, 3), 700], ['lively', keys(2, ALL, 0.2, 1.2), 1_200], ['frantic', keys(3, ALL, 0.1, 0.5, 0.6), 2_300], ['thumb', thumb(1, ALL, 0.25), 2_300], ['slow thumb', thumb(2, ALL, 0.08), 2_300], ['forty seconds', keys(4, 800, 0.2, 1.2), 260]];
  for (const [what, frames, most] of cases) { const r = pack(frames), code = encodeReplay(r); assert.ok(code.length <= most, `${what}: ${code.length} characters`); assert.match(code, /^[A-Za-z0-9_-]+$/); assert.deepEqual(decodeReplay(code), r, what); }
  const g = new Rng(5), noise = Array.from({ length: 1800 }, () => ({ sx: g.int(-7, 7), sy: g.int(-7, 7), burn: g.chance(0.5), boom: g.chance(0.5) })), code = encodeReplay(pack(noise)); // a minute and a half of nothing but noise
  assert.ok(code.length <= MAX_CODE, String(code.length)); assert.deepEqual(decodeReplay(code), pack(noise));
});
test('the head of a code reads the same without the simulation', async () => {
  for (const o of [{}, { start: { drop: false, place: 1 }, place: 0, name: 'a', score: 0 }, { place: 243, v: 77, score: 999_999_999_999 }, { name: 'Sixteen letters.' }]) { const r = pack(keys(9, 200, 0.2, 1), o), code = encodeReplay(r); assert.deepEqual(peek(code), { v: r.v, name: r.name, score: r.score, place: r.place }); assert.equal(readLink('#r=' + code)?.place, r.place); assert.equal(peek(code.slice(1)), null); }
  // links from before there were places: known by name and price, not playable any more
  const old = JSON.parse(await readFile(new URL('fixtures/v2.json', import.meta.url), 'utf8')) as { code: string; name: string; score: number }; assert.deepEqual(peek(old.code), { v: 2, name: old.name, score: old.score, place: 0 }); assert.throws(() => decodeReplay(old.code), /format/);
});
test('garbage is refused', () => {
  const g = new Rng(9), c = encodeReplay(pack(keys(7, 700, 0.2, 1))), junk = (n: number) => Array.from({ length: n }, () => ABC[g.int(0, 63)]).join('');
  for (const b of ['', 'AAAA', 'hello world', '<b>hello</b>....', 'A'.repeat(400), 'A'.repeat(MAX_CODE + 1), c + 'A', c.slice(0, -1), c.slice(5), null as unknown as string, 42 as unknown as string]) assert.throws(() => decodeReplay(b));
  for (let k = 0; k < 300; k++) assert.throws(() => decodeReplay(junk(g.int(12, 300))));
  for (let k = 0; k < 300; k++) { const i = g.int(0, c.length - 1), ch = ABC[g.int(0, 63)]; if (ch !== c[i]) assert.throws(() => decodeReplay(c.slice(0, i) + ch + c.slice(i + 1))); }
  assert.throws(() => decodeReplay(encodeReplay(pack([], { start: { drop: true, place: 99 } }))), /start/); assert.throws(() => decodeReplay(encodeReplay(pack([], { start: { drop: true, place: 240 } }))), /start/, 'nobody drops in nowhere');
});
test('the referee accepts an honest run and rejects edited ones', async () => {
  await initPhysics(); const bot = pilot({ place: 1, at: () => [40, 1, 20] }), s = createSim(bot.start); while (s.phase !== 'settled') { s.tick(bot(s)); s.drain(); }
  const r = makeReplay(s, 'Tester 1'), code = encodeReplay(r), total = s.total, where = s.stats.impactPlace; assert.equal(r.place, 1); assert.deepEqual(r.start, bot.start); assert.deepEqual(decodeReplay(code), r); assert.ok(code.length < 500, String(code.length)); s.free();
  const ok = runReplay(code); assert.deepEqual([ok.ok, ok.score, ok.claimed, ok.name, ok.where, ok.stats.impactPlace, ok.doom], [true, total, total, 'Tester 1', 1, where, null]);
  assert.equal(runReplay(encodeReplay({ ...r, place: 2 })).where, 1, 'where it came down is found out, not believed'); assert.equal(runReplay(encodeReplay({ ...r, score: total * 2 })).ok, false); assert.equal(runReplay(encodeReplay({ ...r, v: r.v + 1 })).ok, false);
  const steps = r.steps - 40; assert.equal(runReplay(encodeReplay({ ...r, steps, frames: r.frames.slice(0, Math.ceil(steps / INPUT_EVERY)) })).ok, false); const lively = Array.from({ length: 30 }, (_, k) => ({ sx: k % 2 ? 7 : -5, sy: k % 3 ? -6 : 4, burn: k % 2 > 0, boom: false })); assert.throws(() => runReplay(encodeReplay({ ...r, frames: [...r.frames, ...lively] })), /leftovers/, 'more inputs than time');
});
