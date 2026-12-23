/** Who decides when a picture is made (src/boot/pacer.ts), against displays and phones that behave like real ones. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pacer } from '../src/boot/pacer.ts';

/** hz: of the display. own(ms since the last picture): ms the page needs for one. safari: the next picture begins as soon as a late one is done, by a clock of whole milliseconds that is a little off; elsewhere it waits for the display. */
interface Phone { hz: number; own: (ms: number, i: number) => number; safari?: boolean }
class Hand {
  t = 0; private seed = 7; private free = 0; private i = 0; readonly p = new Pacer(true); drawn: { t: number; ms: number; step: number }[] = [];
  constructor(public w: Phone, public part = 'crash') { this.p.start(0); }
  rnd(): number { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647; }
  play(s: number, lazy = false): void {
    const until = this.t + s * 1000; this.drawn = [];
    while (this.t < until) {
      const D = 1000 / this.w.hz, slot = Math.floor(this.t / D + 1e-6) + 1, tick = slot * D, late = this.free > tick, begin = this.w.safari ? (late ? this.free + 0.6 : tick + this.rnd() * 1.6) : Math.ceil(Math.max(tick, this.free) / D - 1e-6) * D;
      const at = this.w.safari ? Math.round(begin) : begin, step = this.p.tick(at, lazy); let own = 0.1; if (step) { own = this.w.own(this.p.ms, this.i++) * (0.9 + this.rnd() * 0.2); this.drawn.push({ t: at, ms: this.p.ms, step }); this.p.judge(this.part, own, false, true); }
      this.free = begin + own + 0.5; this.t = begin;
    }
  }
  get rate(): number { const d = this.drawn; return (1000 * (d.length - 1)) / (d.at(-1)!.t - d[0].t); }
  /** Share of steps that are not what most of them are. */
  get uneven(): number { const d = this.drawn.map((x) => x.step), m = [...d].sort((a, b) => a - b)[d.length >> 1]; return d.filter((v) => Math.abs(v / m - 1) > 0.1).length / d.length; }
  /** Time the world has moved on by, for every ms that has passed. */
  get true(): number { const s = this.drawn.slice(1); return s.reduce((a, x) => a + x.step, 0) / s.reduce((a, x) => a + x.ms, 0); }
}
const both = [false, true];

test('a phone that keeps up gets all sixty, in even steps', () => { for (const safari of both) { const h = new Hand({ hz: 60, safari, own: () => 9 }); h.play(20); assert.ok(h.rate > 59.5, `${h.rate}`); assert.ok(h.uneven < 0.01, `${h.uneven}`); assert.equal(h.p.half, false); } });
test('one that misses every third turn gets a steady thirty, soon', () => {
  for (const [safari, ms] of [[false, 16.2], [false, 18], [false, 25], [true, 21], [true, 25]] as const) { const h = new Hand({ hz: 60, safari, own: () => ms }); h.play(5); h.play(10); assert.ok(Math.abs(h.rate - 30) < 0.8, `${h.rate} at ${ms} ms, Safari ${safari}`); assert.ok(h.uneven < 0.03, `${h.uneven} at ${ms} ms, Safari ${safari}`); }
});
test('one that is just too slow keeps its fifty-five', () => { const h = new Hand({ hz: 60, safari: true, own: () => 17 }); h.play(30); assert.equal(h.p.half, false); assert.ok(h.rate > 54, `${h.rate}`); });
test('it remembers that for the next time, and only for the part of the run where it was so', () => {
  const h = new Hand({ hz: 60, safari: true, own: () => 22 }); h.play(5); assert.equal(h.p.half, true); h.part = 'orbit'; h.w.own = () => 6; h.play(5); assert.equal(h.p.half, false); assert.ok(h.rate > 59); h.part = 'crash'; h.w.own = () => 22; h.play(1); assert.ok(h.rate < 31.5, `${h.rate}`);
});
test('the sixty come back when the work has become light, and a mistake is not repeated at once', () => {
  const h = new Hand({ hz: 60, safari: true, own: () => 22 }); h.play(5); h.w.own = () => 5; h.play(12); assert.equal(h.p.half, false); assert.ok(h.rate > 40);
  h.w.own = (ms) => (ms > 27 ? 9 : 22); let flips = 0, was = h.p.half; for (let i = 0; i < 240; i++) { h.play(0.5); if (h.p.half !== was) { flips++; was = h.p.half; } } assert.ok(flips <= 9, `${flips} changes in two minutes`);
});
test('a phone that saves its battery: thirty is all there is, and that is not a reason for fifteen', () => {
  for (const safari of both) { const h = new Hand({ hz: 30, safari, own: () => 27 }); h.play(20); assert.ok(h.p.beat > 32 && h.p.beat < 34.5); assert.equal(h.p.half, false); assert.ok(h.rate > 29); assert.ok(h.uneven < 0.01, `${h.uneven}`); for (const d of h.drawn.slice(8)) assert.ok(Math.abs(d.step - 33.33) < 1.2, `${d.step}`); }
});
test('the same phone, late now and then: the step after a late one is short, and that does not make the display a faster one', () => {
  for (const own of [(_: number, i: number) => (i % 5 === 0 ? 44 : 20), (_: number, i: number) => (i % 2 ? 44 : 18), () => 39]) { const h = new Hand({ hz: 30, safari: true, own }); h.play(1); let least = 99; for (let i = 0; i < 40; i++) { h.play(0.5); least = Math.min(least, h.p.beat); } assert.ok(least > 32, `${least}`); h.play(20); assert.equal(h.p.half, false); assert.ok(h.rate > 24.5, `${h.rate}`); assert.ok(Math.abs(h.true - 1) < 0.005, `${h.true}`); }
});
test('steps of time are whole beats, whatever the clock rounds, and no time is lost', () => {
  for (const safari of both) for (const hz of [60, 90, 120]) { const h = new Hand({ hz, safari, own: () => 3 }); h.play(20); assert.ok(Math.abs(h.true - 1) < 0.002, `${hz} Hz: ${h.true}`); const s = h.drawn.slice(30), m = s.reduce((a, x) => a + x.step, 0) / s.length; for (const x of s) assert.ok(Math.abs(x.step / m - 1) < 0.08, `${hz} Hz: ${x.step} ms`); assert.ok(h.rate < (hz === 90 ? 91 : 61.5), `${h.rate} a second at ${hz} Hz`); }
});
test('the battery saver comes and goes in the middle of a run', () => { for (const safari of both) { const h = new Hand({ hz: 60, safari, own: () => 6 }); h.play(5); h.w.hz = 30; h.play(5); assert.ok(h.p.beat > 32); assert.ok(h.rate > 29); h.w.hz = 60; h.play(5); assert.ok(h.p.beat < 17.5); assert.ok(h.rate > 58, `${h.rate}`); } });
test('nobody plays: half as many', () => { for (const safari of both) { const h = new Hand({ hz: 60, safari, own: () => 5 }, 'home'); h.play(5, true); assert.ok(Math.abs(h.rate - 30) < 0.5, `${h.rate}`); const l = new Hand({ hz: 30, safari, own: () => 5 }, 'home'); l.play(5, true); assert.ok(l.rate > 29); } });
test('a computer: its own beat, whatever it is, and nothing left out', () => {
  for (const hz of [60, 75, 144, 165]) { const p = new Pacer(false); p.start(0); let n = 0; for (let i = 1; i <= hz * 5; i++) { const step = p.tick((i * 1000) / hz); p.judge('crash', 14, false, true); if (step) n++; if (i > 20) assert.ok(Math.abs(step * hz - 1000) < 20, `${step} at ${hz}`); } assert.equal(n, hz * 5); assert.equal(p.half, false); }
});
