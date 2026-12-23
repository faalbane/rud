/** The display names the town the ship is falling towards. Whoever reads LOS ANGELES for seven seconds comes down in Los Angeles: from every height somebody may fly at, with human reflexes on a keyboard. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pilot, to } from '../scripts/pilot.ts';
import { angleOf, ballOf } from '../src/sim/globe.ts';
import { PLACES } from '../src/sim/places/index.ts';
import { Rng } from '../src/sim/rng.ts';
import { createSim, initPhysics } from '../src/sim/sim.ts';

await initPhysics();
const DEG = Math.PI / 180;
/** low: height he keeps on the way there, game metres (somebody who hunts satellites flies like that); 0: straight from the launch. */
function flight(place: number, seed: number, low: number): { got: number; said: number; seconds: number } {
  const p = PLACES.find((x) => x.n === place)!, s = createSim({ drop: false, place }), him = new Pilot(s, seed), wish = to(place, p.lat, p.lon), there = ballOf(p.lat, p.lon); let said = 0, since = 0;
  while (s.phase === 'orbit' && s.step < 60 * 90) {
    const lock = s.globe?.lock?.place ?? 0; if (lock !== said) { said = lock; since = s.step; }
    him.tick((o) => { const w = wish(o); return low && angleOf(o.up!, there) > 25 * DEG && Math.abs(o.y - low) > 80 ? { ...w, pitch: Math.max(-0.15, Math.min(0.5, (low - o.y) / 2400)), pull: false } : w; }); s.drain();
  }
  const got = s.phase === 'orbit' ? -1 : s.place, seconds = (s.step - since) / 60; s.free(); return { got, said, seconds };
}
for (const [name, from, till] of [['straight from the launch', 0, 0], ['low over the water', 1050, 1500]] as const) test(`the ship comes down where the display says: ${name}`, () => {
  for (const { n } of PLACES.filter((x) => x.n <= 7)) for (let k = 0; k < 3; k++) {
    const g = new Rng(n * 1000 + k * 17), f = flight(n, k + n * 100, till ? g.range(from, till) : 0); if (f.said && f.seconds > 1) assert.equal(f.got, f.said, `flight ${k} to ${n}: the display said ${f.said} for ${f.seconds.toFixed(1)} s, down in ${f.got}`);
  }
});
