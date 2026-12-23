/** The crash core on its own: a sim that arrives at a place, a ship that touches something there, inputs, and nothing else that could matter. (Bit for bit the same as version 2's crash up to commit b7d5d6b; since then different on purpose.) */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CRASH } from '../src/config.ts';
import { dive } from '../src/sim/dive.ts';
import { dcos, dsin } from '../src/sim/dmath.ts';
import { initPhysics, RudSim } from '../src/sim/sim.ts';

await initPhysics();

test('arriving puts a whole place there, and nothing has happened to it yet', () => {
  const s = new RudSim(); s.drain(); s.arrive(1, [1, 2, 3], [4, 5, 6], 0.5); const e = s.drain(), L = s.layout;
  assert.deepEqual(e, [{ t: 'arrive', place: 1, from: [1, 2, 3], to: [4, 5, 6], yaw: 0.5, turn: [0, dsin(0.25), 0, dcos(0.25)] }, { t: 'phase', phase: 'entry' }]); assert.equal(s.place, 1); assert.ok(L.structures.length > 100);
  assert.equal(s.cellAlive.length, L.totalCells); assert.equal(s.vehicleAwake.length, L.vehicles.length); assert.equal(s.damage, 0); assert.equal(s.sinceImpact, -1); s.free();
});
test('the crash clock: fifteen seconds of the player, slow at first, slow while somebody steers', () => {
  const s = dive({ place: 1, at: [0, 30, 0] }), idle = { sx: 0, sy: 0, burn: false, boom: false }; assert.equal(s.crashLeft, CRASH.SECONDS);
  while (s.sinceImpact < 24) s.tick(idle); assert.ok(s.crashSeconds > 1.9 && s.crashSeconds < 2.4, String(s.crashSeconds)); // 0.35 s of the world take two
  const run = (sx: number) => { const c = s.crashSeconds, n = s.step; while (s.crashSeconds < c + 1.5) s.tick({ ...idle, sx }); return (s.step - n) / 60 / 1.5; };
  assert.ok(Math.max(run(0), run(0)) > 0.7); // a tower that goes just then may take the best moment for itself
  const first = run(7); run(7); const later = run(7); assert.ok(first < 0.62 && first > CRASH.STEER_SLOW, String(first)); assert.ok(later > first && later < CRASH.STEER_EASY + 0.03, String(later)); // whoever holds on gets the world back
  let n = 0; while (s.settledStep < 0 && n++ < 3000) s.tick({ ...idle, sx: 3 }); assert.ok(s.crashSeconds >= CRASH.SECONDS && s.crashSeconds <= CRASH.SECONDS + CRASH.GRACE + 0.3, String(s.crashSeconds)); assert.equal(s.crashLeft, -1); s.free();
});
test('same place, same line, same hands: the same crash, bit for bit, whatever happened before it', () => {
  const run = () => { const s = dive({ place: 1, at: [20, 1, 40], yaw: 0.3, pitch: -0.3, speed: 520 }); let h = ''; for (let k = 0; k < 420; k++) { const a = Math.floor(k / 60) % 4; s.tick({ sx: a === 1 ? 7 : a === 3 ? -4 : 0, sy: a === 2 ? 7 : 0, burn: false, boom: s.boomReady && k % 9 === 0 }); if (k % 70 === 0) h += s.hash() + ' '; } const out = h + s.total; s.free(); return out; };
  assert.equal(run(), run());
});
