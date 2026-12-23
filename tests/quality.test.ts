/** The governor of the resolution against displays and cards that behave like real ones: does it leave the picture alone when the display is the slow one, and help quickly when the card is? */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ResolutionGovernor } from '../src/render/quality.ts';

/** hz: of the display. card(scale): ms the card needs for a picture. own: ms of our code. seen: can anybody look at the card's clock? */
interface World { hz: number; card: (scale: number) => number; own: number; seen: boolean; queue?: boolean; /** ms a picture should take, where somebody knows (boot/pacer.ts). */ goal?: number }
class Machine {
  t = 0; private busy = 0; private before = 0; private n = 0; private seed = 1; readonly g: ResolutionGovernor; readonly rhythm = { best: Infinity, heard: 0 }; readonly changes: number[] = []; private readonly last: number[] = [];
  constructor(public w: World, budget = 17) { this.g = new ResolutionGovernor(budget, this.rhythm); this.idle(3); }
  private rnd(): number { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647; }
  private hear(ms: number): void { this.last.push(ms); if (this.last.length > 6) this.last.shift(); this.rhythm.heard++; if (this.last.length === 6) this.rhythm.best = Math.min(this.rhythm.best, this.last.reduce((a, x) => a + x, 0) / 6); }
  /** The loading screen: nothing to draw. */
  idle(s: number): void { for (let i = 0; i < s * this.w.hz; i++) this.hear(1000 / this.w.hz + this.rnd() - 0.5); this.t += s * 1000; }
  /** One picture. With a queue the browser starts the next one while the card still works on this one, without it waits. */
  frame(): void {
    const { w, g } = this, D = 1000 / w.hz, start = this.t, done = start + w.own + (this.rnd() < 0.01 ? 60 : 0), ms = w.card(g.scale), end = Math.max(done, this.busy) + ms, free = w.queue ? this.busy : end;
    const next = Math.ceil((Math.max(start + D * 0.99, done, free) - 1e-6) / D) * D; this.busy = end; this.t = next; const took = next - start + this.rnd() * 0.6 - 0.3; this.hear(took); this.before = took;
    if (g.sample(took, w.own, w.seen && ++this.n % 8 === 0 ? end - done + this.rnd() * 4 : NaN, w.goal)) this.changes.push(this.t);
  }
  play(s: number): number { const until = this.t + s * 1000; let n = 0; const from = this.t; while (this.t < until) { this.frame(); n++; } return (this.t - from) / n; }
}
const phone = (o: Partial<World>): World => ({ hz: 60, card: (s) => 4 + 10 * s * s, own: 4, seen: true, ...o });

test('a display that takes thirty pictures a second is not a slow card', () => {
  for (const seen of [true, false]) for (const full of [10, 18, 25]) for (const queue of [false, true]) { const m = new Machine(phone({ hz: 30, seen, queue, card: (s) => 4 + (full - 4) * s * s })); m.play(40); assert.equal(m.changes.length, 0, `card ${full} ms, clock ${seen}`); assert.equal(m.g.overloaded, false); }
});
test('a card that is too slow gets a smaller picture soon, and then rest', () => {
  for (const seen of [true, false]) for (const queue of [false, true]) { const m = new Machine(phone({ seen, queue, own: 2, card: (s) => 3 + (queue ? 20 : 14.5) * s * s })); m.play(6); assert.ok(m.g.scale < 0.9, `after 6 s ${m.g.scale}`); const at = m.changes.length; const ms = m.play(60); assert.ok(ms < 21, `${ms} ms`); assert.ok(m.changes.length - at < 8, `${m.changes.length - at} changes in a minute`); assert.equal(m.g.overloaded, false); }
});
test('the pixels come back when the picture has become cheap', () => {
  const m = new Machine(phone({ queue: true, card: (s) => 3 + 20 * s * s })); m.play(8); assert.ok(m.g.scale < 0.9); m.w.card = (s) => 2 + 8 * s * s; m.play(6); assert.equal(m.g.scale, 1);
});
test('if it is not the pixels, they come back, and the next run does without some effects', () => {
  const m = new Machine(phone({ card: (s) => 36 + 4 * s * s })); m.play(15); assert.equal(m.g.scale, 1); assert.equal(m.g.overloaded, true);
});
test('the battery saver goes on and off in the middle of a run', () => {
  const m = new Machine(phone({ card: (s) => 3 + 4 * s * s })); m.play(5); m.w.hz = 30; m.play(20); assert.equal(m.g.scale, 1); assert.ok(m.g.beat > 30); m.w.hz = 60; m.play(3); assert.equal(m.g.beat, 0); assert.equal(m.changes.length, 0);
});
test('on a display with thirty pictures a second a card that cannot even do that gets help', () => {
  const m = new Machine(phone({ hz: 30, card: (s) => 8 + 32 * s * s })); m.play(8); assert.ok(m.g.scale < 0.95, `${m.g.scale}`); assert.ok(m.play(10) < 36);
});
test('at thirty a second a card that is only just in time gets a little less to do, before it is late', () => {
  const m = new Machine(phone({ hz: 30, goal: 33.3, card: (s) => 4 + 25 * s * s })); m.play(6); assert.ok(m.g.scale < 0.97 && m.g.scale > 0.85, `${m.g.scale}`); const n = m.changes.length; m.play(60); assert.ok(m.changes.length - n < 8, `${m.changes.length - n} changes in a minute`); assert.equal(m.g.overloaded, false);
});
test('a phone that gets hot: smaller at once, larger again bit by bit', () => {
  const m = new Machine(phone({ hz: 30, goal: 33.3, queue: true, card: (s) => 3 + 17 * s * s })); m.play(10); assert.equal(m.g.scale, 1); m.w.card = (s) => 1.9 * (3 + 17 * s * s); m.play(3.4); assert.ok(m.play(2) < 35, 'in time again after three seconds and a half'); assert.ok(m.g.scale < 0.9, `${m.g.scale}`);
  m.w.card = (s) => 3 + 17 * s * s; m.changes.length = 0; m.play(30); assert.equal(m.g.scale, 1); for (let i = 1; i < m.changes.length; i++) assert.ok(m.changes[i] - m.changes[i - 1] > 900, 'not in one go');
});
test('a card for which even the smallest picture is too much goes without something, and gets it back later', () => {
  let load = 60; const m = new Machine(phone({ hz: 30, goal: 33.3, queue: true, card: (s) => load * (0.4 + 0.6 * s * s) * (1 - 0.1 * m.g.strain) })); m.play(12); assert.equal(m.g.strain, 2); assert.ok(m.g.scale <= 0.81, `${m.g.scale}`); load = 20; m.play(12); assert.equal(m.g.strain, 0); m.play(20); assert.equal(m.g.scale, 1);
});
