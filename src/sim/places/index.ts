/** The places: who is there, and what a place looks like once it is built. Pure and cached. */
import { CITY, GLOBE } from '../../config.ts';
import type { CityLayout, PlaceDef, SpaceLayout, Vec3 } from '../../types.ts';
import { ballOf, cross3, frameOf, turn, unit3 } from '../globe.ts';
import { buildCity } from '../city.ts';
import { dcos, dsin } from '../dmath.ts';
import { buildMoon } from '../moon.ts';
import type { Place } from './builder.ts';
import { generate } from './generate.ts';
import { unpack } from './land.ts';
import { LOS_ANGELES } from './losangeles.ts';
import { NEVADA } from './nevada.ts';
import { NEW_YORK } from './newyork.ts';
import { SAN_DIEGO } from './sandiego.ts';
import losangeles from './fields/losangeles.ts';
import nevada from './fields/nevada.ts';
import newyork from './fields/newyork.ts';
import sandiego from './fields/sandiego.ts';

export { hasStreet, streetsOf, type Street } from './streets.ts';

const ALL: readonly { readonly place: Place; readonly field: string }[] = [{ place: LOS_ANGELES, field: losangeles }, { place: NEW_YORK, field: newyork }, { place: SAN_DIEGO, field: sandiego }, { place: NEVADA, field: nevada }], entry = (n: number) => ALL.find((a) => a.place.def.n === n) ?? ALL[0];
export const PLACES: readonly PlaceDef[] = ALL.map((a) => a.place.def);
export const placeOf = (n: number): PlaceDef => entry(n).place.def;

const built = new Map<number, CityLayout>(), far = { x: 0, y: -1e6, z: 1e6 };
/** Builds a place in slices of a millisecond or two; layoutOf(n) is free afterwards. `again`: even if it is there already (tests). */
export function* buildLayout(n: number, again = false): Generator<void, CityLayout, void> {
  const { place, field } = entry(n), done = built.get(place.def.n); if (done && !again) return done;
  const land = yield* unpack(field), l = yield* generate(place, land);
  // until SimView.layout is a PlaceLayout: version 2's oddities, out of reach where a place has none
  const all: CityLayout = { satellites: [], lunar: buildMoon(CITY.SEED), ...l, donut: l.donut ?? { ...far, yaw: 0, R: 1, r: 1, value: 0, label: '' }, biped: l.biped ?? { ...far, yaw: 0, r: 0, value: 0, label: '', note: '' }, base: l.base ?? { ...far, r: 0, label: '', note: '', runway: { ...far, yaw: 0, length: 0, width: 0 }, fence: { ...far, w: 0, d: 0 } } };
  if (!done) built.set(place.def.n, all); return all;
}
/** Everything a place is, from what a person wrote down. */
export function layoutOf(n: number): CityLayout { const g = buildLayout(n); for (;;) { const r = g.next(); if (r.done) return r.value; } }

let space: SpaceLayout | null = null;
/** What flies around the world: version 2's corridor, wound onto the great circle from the launch point to New York. Until places/space.ts is here. */
export function spaceLayout(): SpaceLayout {
  if (space) return space; const c = buildCity(), up = ballOf(GLOBE.START[0], GLOBE.START[1]), axis = unit3(cross3(up, ballOf(40.723, -74))), ahead = cross3(axis, up), q = frameOf(up, ahead), R = GLOBE.R + GLOBE.START[2];
  const wind = (x: number, y: number, z: number): Vec3 => { const a = -z / R, s = dsin(a), k = dcos(a), h = R + y, side = x / R; return turn(q, [side * h, k * h, -s * h]); };
  return (space = { satellites: c.satellites.map((s) => { const [x, y, z] = wind(s.x, s.y, s.z); return { ...s, x, y, z, vel: undefined }; }), pickups: c.pickups.filter((p) => p.stage === 'orbit').map((p, id) => { const [x, y, z] = wind(p.x, p.y, p.z); return { ...p, id, x, y, z }; }), moon: ballOf(12, 60), lunar: c.lunar });
}
