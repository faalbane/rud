/** From orbit to the street in one go: what the display counts, and at which heights things come and go. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { pilot } from '../scripts/playtest.ts';
import { airAt, glowAt, past, shownHeight, shownSpeed, WAY, type Span } from '../src/descent.ts';
import { realHeight } from '../src/fall.ts';
import { createSim, initPhysics } from '../src/sim/sim.ts';

await initPhysics();

for (const [name, place, burn] of [['New York', 2, false], ['Los Angeles, burning', 1, true], ['the sea', 240, false]] as const) test(`speed and height are one count from orbit to the street: ${name}`, () => {
  const fly = pilot({ place: place === 240 ? 2 : place, launch: true, burn, at: () => [0, 30, 0] }), sim = createSim(place === 240 ? { drop: true, place } : fly.start); let v = 0, h = 0, seen = 0, low = Infinity; const steps: string[] = [];
  for (let i = 0; i < 60 * 60 && sim.sinceImpact < 0; i++) {
    sim.tick(fly(sim)); if (sim.sinceImpact >= 0) break; const V = shownSpeed(sim), H = shownHeight(sim), arrived = [...sim.drain()].some((e) => e.t === 'arrive'); assert.ok(Number.isFinite(V) && Number.isFinite(H) && V > 0 && H >= 0);
    if (v) { // a tick is a sixtieth of a second
      seen++; const dv = Math.abs(Math.log(V / v)), dh = Math.log(Math.max(H, 1) / Math.max(h, 1)); if (dv > 0.16 || (arrived && dv > 0.02)) steps.push(`speed ${v.toFixed(0)} > ${V.toFixed(0)} at ${(realHeight(sim) / 1000).toFixed(1)} km`);
      if (H > 60 && (dh < -0.2 || dh > 0.02 || (arrived && dh < -0.05))) steps.push(`height ${h.toFixed(0)} > ${H.toFixed(0)} at ${(realHeight(sim) / 1000).toFixed(1)} km`);
    } v = V; h = H; low = Math.min(low, H);
  }
  assert.ok(seen > 150 && low < 400, `${seen} ticks down to ${low.toFixed(0)} m`); assert.deepEqual(steps, []);
});
test('no two things come or go at the same height, and everything has a soft beginning and a soft end', () => {
  const all = Object.entries(WAY as Record<string, Span>), ends = all.flatMap(([n, [a, b]]) => [[n, a], [n, b]] as const).sort((p, q) => p[1] - q[1]); for (const [n, [a, b]] of all) { assert.ok(a > b * 1.15, n); assert.equal(past(a, [a, b]), 0); assert.equal(past(b, [a, b]), 1); }
  for (let i = 1; i < ends.length; i++) assert.ok(ends[i][1] / ends[i - 1][1] > 1.01, `${ends[i][0]} and ${ends[i - 1][0]}`);
  let was = 0; for (let h = 200_000; h > 100; h *= 0.99) { const a = airAt(h); assert.ok(a >= was && a <= 1); was = a; } assert.equal(airAt(573_000), 0); assert.equal(airAt(8_000), 1); assert.equal(glowAt(573_000), 0); assert.equal(glowAt(20_000), 0); assert.ok(glowAt(55_000) > 0.9);
});
