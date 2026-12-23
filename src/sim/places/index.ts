/** The places: who is there, and what a place looks like once it is built. Pure and cached. */
import { CITY } from '../../config.ts';
import type { CityLayout, LandField, PlaceDef } from '../../types.ts';
import { buildMoon } from '../moon.ts';
import type { Place } from './builder.ts';
import { CERN } from './cern.ts';
import { generate } from './generate.ts';
import { unpack } from './land.ts';
import { LOS_ANGELES } from './losangeles.ts';
import { NEVADA } from './nevada.ts';
import { NEW_YORK } from './newyork.ts';
import { NOWHERE, wild } from './nowhere.ts';
import { PARIS } from './paris.ts';
import { SAN_DIEGO } from './sandiego.ts';
import cern from './fields/cern.ts';
import { TOKYO } from './tokyo.ts';
import losangeles from './fields/losangeles.ts';
import nevada from './fields/nevada.ts';
import newyork from './fields/newyork.ts';
import paris from './fields/paris.ts';
import sandiego from './fields/sandiego.ts';
import tokyo from './fields/tokyo.ts';

export { nowhereAt } from './nowhere.ts';
export { spaceLayout } from './space.ts';
export { hasStreet, streetsOf, type Street } from './streets.ts';

interface Entry { readonly place: Place; land(): Generator<void, LandField, void> }
const real = (place: Place, field: string): Entry => ({ place, land: () => unpack(field) });
/** Seven places, and four times nowhere. */
const REAL: readonly Entry[] = [real(LOS_ANGELES, losangeles), real(NEW_YORK, newyork), real(SAN_DIEGO, sandiego), real(NEVADA, nevada), real(CERN, cern), real(PARIS, paris), real(TOKYO, tokyo)], ALL: readonly Entry[] = [...REAL, ...NOWHERE.map((w) => ({ place: w.place, land: () => wild(w.kind) }))], entry = (n: number) => ALL.find((a) => a.place.def.n === n) ?? ALL[0];
/** The ones with a name, a beam of light and a place on the board. */
export const PLACES: readonly PlaceDef[] = REAL.map((a) => a.place.def);
export const NOWHERES: readonly PlaceDef[] = NOWHERE.map((w) => w.place.def);
export const placeOf = (n: number): PlaceDef => entry(n).place.def;

const built = new Map<number, CityLayout>(), far = { x: 0, y: -1e6, z: 1e6 };
/** Builds a place in slices of a millisecond or two; layoutOf(n) is free afterwards. `again`: even if it is there already (tests). */
export function* buildLayout(n: number, again = false): Generator<void, CityLayout, void> {
  const { place, land: field } = entry(n), done = built.get(place.def.n); if (done && !again) return done;
  const land = yield* field(), l = yield* generate(place, land);
  // until SimView.layout is a PlaceLayout: version 2's oddities, out of reach where a place has none
  const all: CityLayout = { satellites: [], lunar: buildMoon(CITY.SEED), ...l, donut: l.donut ?? { ...far, yaw: 0, R: 1, r: 1, value: 0, label: '' }, biped: l.biped ?? { ...far, yaw: 0, r: 0, value: 0, label: '', note: '' }, base: l.base ?? { ...far, r: 0, label: '', note: '', runway: { ...far, yaw: 0, length: 0, width: 0 }, fence: { ...far, w: 0, d: 0 } } };
  if (!done) built.set(place.def.n, all); return all;
}
/** Everything a place is, from what a person wrote down. */
export function layoutOf(n: number): CityLayout { const g = buildLayout(n); for (;;) { const r = g.next(); if (r.done) return r.value; } }
