/** The crash core on its own: a sim that arrives at a place, a ship that touches something there, inputs, and nothing else that could matter. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { INPUT_EVERY } from '../src/config.ts';
import { initPhysics, RudSim } from '../src/sim/sim.ts';
import type { InputFrame } from '../src/types.ts';

await initPhysics();
interface Contact { name: string; step: number; phaseTime: number; contact: { kind: 'building' | 'ground' | 'vehicle'; x: number; y: number; z: number; cell: number }; rocket: object; topSpeed: number; held: InputFrame; frames: [number, number, number][]; hashes: number[]; steps: number; total: number }
const runs: Contact[] = JSON.parse(readFileSync(new URL('fixtures/contact.json', import.meta.url), 'utf8'));

test('three crashes of version 2, from first contact on, bit for bit', () => {
  for (const r of runs) {
    const s = new RudSim(), hashes: number[] = []; s.arrive(1, [0, 0, 0], [0, 0, 0], 0);
    s.step = r.step; s.time = r.step / 60; s.phase = 'approach'; s.phaseTime = r.phaseTime; Object.assign(s.rocket, structuredClone(r.rocket)); s.stats.topSpeed = r.topSpeed; Object.assign((s as unknown as { input: InputFrame }).input, r.held);
    s.wreck.impact(r.contact.kind, r.contact.x, r.contact.y, r.contact.z, r.contact.cell); if (s.step % 60 === r.step % 60) hashes.push(s.hash());
    let k = 0, last: InputFrame = r.held; while (s.settledStep < 0 && s.step < 5400) { if (s.step % INPUT_EVERY === 0) { const [sx, sy, boom] = r.frames[k++]; last = { sx, sy, burn: false, boom: !!boom }; } s.tick(last); if ((s.step - r.step) % 60 === 0) hashes.push(s.hash()); }
    assert.equal(s.step, r.steps, r.name); assert.equal(s.total, r.total, r.name); assert.deepEqual(hashes, r.hashes, r.name); s.free();
  }
});
test('arriving puts a whole place there, and nothing has happened to it yet', () => {
  const s = new RudSim(); s.drain(); s.arrive(1, [1, 2, 3], [4, 5, 6], 0.5); const e = s.drain(), L = s.layout;
  assert.deepEqual(e, [{ t: 'arrive', place: 1, from: [1, 2, 3], to: [4, 5, 6], yaw: 0.5 }, { t: 'phase', phase: 'entry' }]); assert.equal(s.place, 1); assert.ok(L.structures.length > 100);
  assert.equal(s.cellAlive.length, L.totalCells); assert.equal(s.vehicleAwake.length, L.vehicles.length); assert.equal(s.damage, 0); assert.equal(s.sinceImpact, -1); s.free();
});
