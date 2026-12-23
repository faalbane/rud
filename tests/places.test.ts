/** Every place keeps to the limits, stands on dry ground, hangs together, is built quickly, and once released never changes. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { audit, chains } from '../scripts/audit.ts';
import { fingerprint } from '../scripts/fingerprint.ts';
import { laneX } from '../src/sim/city.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
import { buildLayout, layoutOf, nowhereAt, NOWHERES, PLACES, streetsOf } from '../src/sim/places/index.ts';

const frozen = JSON.parse(readFileSync(new URL('./places.json', import.meta.url), 'utf8')) as Record<string, string>;

for (const p of [...PLACES, ...NOWHERES]) {
  test(`${p.name}: sound`, () => assert.deepEqual(audit(layoutOf(p.n)), []));
  test(`${p.name}: as it was released`, () => { const want = frozen[p.id]; if (want) assert.equal(fingerprint(layoutOf(p.n)), want, `${p.name} has changed. A released place is frozen: runs and links depend on it.`); });
  test(`${p.name}: streets and what moves on them`, () => {
    const L = layoutOf(p.n), all = streetsOf(L); assert.ok(all.length > 0 || p.n >= 240); // nowhere has no streets, or two
    for (const s of all) { assert.equal((s.hi - s.lo) % 96, 0); assert.equal((s.line - (s.axis === 0 ? L.grid.z0 : L.grid.x0)) % 96, 0); }
    const moving = L.vehicles.filter((v) => v.mode === 1); let worst = 0;
    for (const v of moving) assert.ok(all.some((s) => s.axis === v.axis && Math.abs(s.line - (v.axis === 0 ? v.z : v.x)) < 6 && s.lo <= v.lo && s.hi >= v.hi), `vehicle ${v.id} has no street`);
    for (let t = 0; t < 40; t += 2.5) { // the platoons of crossing streets never meet
      const at = moving.map((v) => { const q = laneX(v, t); return v.axis === 0 ? [q, v.z, VEHICLES[v.type].l, 2] : [v.x, q, 2, VEHICLES[v.type].l]; }).sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length && at[j][0] - at[i][0] < 18; j++) if (Math.abs(at[i][0] - at[j][0]) < (at[i][2] + at[j][2]) / 2 && Math.abs(at[i][1] - at[j][1]) < (at[i][3] + at[j][3]) / 2) worst++;
    }
    assert.equal(worst, 0, 'traffic collides with itself');
  });
}

test('a place is built in small slices, in less than 40 ms', () => {
  for (const p of PLACES) { // slice by slice the best of six runs: what else this machine is doing is not our fault
    const best: number[] = []; for (let k = 0; k < 6; k++) { const g = buildLayout(p.n, true); for (let i = 0; ; i++) { const t = performance.now(), r = g.next(), d = performance.now() - t; best[i] = Math.min(best[i] ?? Infinity, d); if (r.done) break; } }
    const total = best.reduce((a, b) => a + b, 0), longest = Math.max(...best); assert.ok(total < 40, `${p.name}: ${total.toFixed(0)} ms`); assert.ok(longest < 6, `${p.name}: slice ${best.indexOf(longest)} of ${best.length} took ${longest.toFixed(1)} ms`);
  }
});

test('eight signs, always the same eight', () => {
  for (const p of [...PLACES, ...NOWHERES]) { const L = layoutOf(p.n); assert.deepEqual(L.pickups.map((q) => q.type), ['fuel', 'cash', 'cash', 'cash', 'x2', 'x4', 'heartbreaker', 'crashbreaker']); assert.equal(L.pickups.filter((q) => q.stage === 'approach').length, 2); }
});

test('at least three things in every town go on by themselves once somebody has started them', () => {
  for (const p of PLACES) assert.ok(chains(layoutOf(p.n)).filter((c) => c.links > 2).length >= 3, p.name);
});

test('nowhere in particular: sea, plain, desert, ice', () => {
  for (const [lat, lon, want] of [[30, -40, 240], [0, -140, 240], [48, 2, 241], [41, -97, 241], [23, 12, 242], [-25, 133, 242], [72, -40, 243], [-85, 0, 243], [89, 170, 243], [55, 90, 241], [30, 320, 240]]) assert.equal(nowhereAt(lat, lon), want, `${lat}, ${lon}`);
});
