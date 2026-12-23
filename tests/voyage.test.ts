import { test } from 'node:test';
import assert from 'node:assert/strict';
import { earthAt, moonAt, seat, Trip, VOYAGE, wayAt } from '../src/render/voyage.ts';

test('the way to the Moon begins at the Earth, ends at the Moon, and never goes back', () => {
  let last = 0; for (let t = 0; t <= VOYAGE.LENGTH; t += 0.05) { const w = wayAt(t); assert.ok(w > last, `at ${t.toFixed(2)} s`); last = w; }
  assert.ok(earthAt(0) < 0.35 && earthAt(VOYAGE.LENGTH) > 55, 'the Earth goes from all of the picture to a marble'); assert.ok(moonAt(0) > 200 && moonAt(VOYAGE.LENGTH) > 1.6 && moonAt(VOYAGE.LENGTH) < 2.6, 'the Moon the other way round, and nobody lands on it yet');
});

test('nose, upright and right hand stay at right angles while the stack turns, and the sun never stands behind what is looked at', () => {
  const d = new Trip(), P = { turn: 0, far: 0, rise: 0, fov: 0 }, q = [Math.sin(-0.1), 0, 0, Math.cos(-0.1)] as const;
  for (let t = 0; t <= VOYAGE.LENGTH; t += 0.4) {
    d.set([...q], t); for (const [a, b] of [[d.f, d.w], [d.w, d.r], [d.r, d.f]] as const) assert.ok(Math.abs(a.dot(b)) < 1e-9); assert.ok(Math.abs(d.sun.length() - 1) < 1e-9);
    seat(t, P); const a = (P.turn * Math.PI) / 180, lit = d.sun.dot(d.f) * Math.cos(a) + d.sun.dot(d.r) * Math.sin(a); assert.ok(lit > 0.25, `the side towards the camera is lit at ${t.toFixed(1)} s (${lit.toFixed(2)})`);
  }
});
