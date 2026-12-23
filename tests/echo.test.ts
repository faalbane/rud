/** A graphics card that cannot keep up: no more pictures under way than it is about to need, and nothing at all happens where it can (src/boot/echo.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Echo } from '../src/boot/echo.ts';

interface Card { /** What a picture costs it, ms. */ cost(n: number): number; /** How much later the page hears of it. */ told?: number; /** The most the browser lets through. */ most?: number; without?: boolean; /** One picture for so many turns: a phone that spares itself. */ every?: number }
/** Flies for `seconds` on a display with a turn every `beat` ms. late: from the moment a picture is sent until the card is through with it. */
function fly({ cost, told = 0, most = Infinity, without = false, every = 1 }: Card, beat = 1000 / 60, seconds = 60) {
  let now = 0, free = 0, asked = 0, alive = 0, sent = 0, turns = 0; const under: number[] = [], late: number[] = [], drawn: number[] = [];
  const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, TIMEOUT_EXPIRED: 2, flush() {}, isContextLost: () => false, fenceSync: () => { asked++; alive++; return { done: free + told }; }, deleteSync: () => { alive--; }, clientWaitSync: (s: { done: number }) => (now >= s.done ? 3 : 2) }, echo = new Echo(gl as unknown as ConstructorParameters<typeof Echo>[0]);
  for (; now < seconds * 1000; now += beat) { while (under.length && under[0] <= now) under.shift(); if (under.length >= most) continue; turns++; if (!without && echo.full(now)) continue; if (turns % every) continue; echo.sent(); free = Math.max(free, now) + cost(sent++); under.push(free); if (now > 10_000) { late.push(free - now); drawn.push(now); } }
  late.sort((a, b) => a - b); return { mean: late.reduce((a, b) => a + b, 0) / late.length, worst: late[late.length - 1], rate: (drawn.length - 1) / (drawn[drawn.length - 1] - drawn[0]) * 1000, drawn: sent, turns, asked, alive };
}
test('a card that keeps up draws every picture, and is asked once a second', () => {
  for (const [hz, cost, told] of [[60, 5, 0], [60, 12, 45], [60, 15, 30], [120, 6, 25], [30, 9, 60], [30, 30, 30]]) { const r = fly({ cost: () => cost, told }, 1000 / hz), what = `${hz} Hz, ${cost} ms a picture, told ${told} ms later`; assert.equal(r.drawn, r.turns, what); assert.ok(r.asked <= 62 && r.alive <= 1, `${what}: asked ${r.asked} times`); }
});
test('a slow one answers to a key in a fraction of the time, and draws as many pictures as before', () => {
  for (const [cost, most, ms] of [[280, 28, 600], [83, 6, 185], [45, 6, 125]]) { const was = fly({ cost: () => cost, most, without: true }), is = fly({ cost: () => cost, most }); assert.ok(is.mean < ms && is.mean < was.mean * 0.55, `${cost} ms a picture: ${was.mean.toFixed(0)} ms behind, now ${is.mean.toFixed(0)}`); assert.ok(is.rate > was.rate * 0.93, `${was.rate.toFixed(1)} pictures a second, now ${is.rate.toFixed(1)}`); }
});
test('turns that are left out on purpose are no pictures', () => {
  for (const cost of [20, 32, 45]) { const was = fly({ cost: () => cost, most: 6, without: true, every: 2 }), is = fly({ cost: () => cost, most: 6, every: 2 }); assert.ok(is.rate > was.rate * 0.93, `${cost} ms a picture: ${was.rate.toFixed(1)} a second, now ${is.rate.toFixed(1)}`); }
});
test('a hitch passes', () => {
  const r = fly({ cost: (n) => (n % 600 === 599 ? 500 : 6) }), was = fly({ cost: (n) => (n % 600 === 599 ? 500 : 6), without: true }); assert.ok(r.drawn > was.drawn - 30 * 7, `${was.drawn - r.drawn} pictures fewer in six hitches`); assert.ok(r.worst <= was.worst + 1);
});
test('one that never answers is left alone, and asked again a minute later', () => {
  const r = fly({ cost: () => 5, told: Infinity }, 1000 / 60, 120), was = fly({ cost: () => 5, without: true }, 1000 / 60, 120); assert.ok(r.alive <= 2 && r.drawn > was.drawn * 0.7, `${r.drawn} of ${was.drawn} pictures`);
});
test('nobody waits because the page was hidden meanwhile', () => {
  let now = 0, back = Infinity; const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, TIMEOUT_EXPIRED: 2, flush() {}, isContextLost: () => false, fenceSync: () => ({ at: now }), deleteSync() {}, clientWaitSync: (s: { at: number }) => (now >= s.at + 20 && (s.at < 1080 || now > back + 50) ? 3 : 2) }, echo = new Echo(gl as unknown as ConstructorParameters<typeof Echo>[0]);
  for (; now < 1100; now += 16) { assert.equal(echo.full(now), false); echo.sent(); } now += 90_000; back = now; for (let i = 0; i < 60; i++, now += 16) { assert.equal(echo.full(now), false, `turn ${i} after it`); echo.sent(); } // the card was put to sleep with a question open, and wakes up a moment after the page
});
