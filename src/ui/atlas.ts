/**
 * What the opening screen and the signs in the sky know about every place, without loading the simulation.
 * The table is written by `node src/boot/bake.mjs --atlas` from src/sim/places; never edit it by hand.
 */
export interface AtlasEntry { readonly n: number; readonly id: string; readonly name: string; /** One dry line. */ readonly hint: string; readonly lat: number; readonly lon: number; /** Dollars it is insured for. */ readonly worth: number; /** Bronze, silver, gold. */ readonly medals: readonly [number, number, number] }
/** In the order of the strip on the opening screen. */
export const ATLAS: readonly AtlasEntry[] = [
  /* atlas */
  { n: 2, id: 'newyork', name: 'New York', hint: 'Hard to park.', lat: 40.7484, lon: -73.9857, worth: 53631722160, medals: [1000000000, 3000000000, 6000000000] },
  { n: 1, id: 'losangeles', name: 'Los Angeles', hint: 'Bring a car. Everybody else did.', lat: 33.797, lon: -118.21, worth: 32842746129, medals: [800000000, 3000000000, 5000000000] },
  { n: 3, id: 'sandiego', name: 'San Diego', hint: 'Home of the Navy. Ask about the mints.', lat: 32.7151, lon: -117.179, worth: 28715703236, medals: [600000000, 2000000000, 4000000000] },
  { n: 4, id: 'nevada', name: 'Nevada', hint: 'There is nothing here. Please do not hit it.', lat: 37.238, lon: -115.805, worth: 6513262406, medals: [1200000000, 4000000000, 8000000000] },
  { n: 5, id: 'cern', name: 'CERN', hint: 'They were looking for a small collision.', lat: 46.2357, lon: 6.0553, worth: 13939295780, medals: [1000000000, 4000000000, 6000000000] },
  { n: 6, id: 'paris', name: 'Paris', hint: 'Closed in August. Closed now.', lat: 48.8584, lon: 2.2945, worth: 22254114924, medals: [1200000000, 4000000000, 8000000000] },
  { n: 7, id: 'tokyo', name: 'Tokyo', hint: 'Always on time. So are you.', lat: 35.6586, lon: 139.7454, worth: 36004528509, medals: [800000000, 3000000000, 5000000000] },
  /* /atlas */
];
/** Where a flight goes if nobody says otherwise. */
export const FIRST = 2;
export const placeInfo = (n: number): AtlasEntry | undefined => ATLAS.find((e) => e.n === n);
/** Not a place, just somewhere (sea, plain, desert, ice): numbers from 240 up. */
export const isNowhere = (n: number): boolean => n >= 240;
const WILDS: Record<number, string> = { 240: 'in the sea', 241: 'in a field', 242: 'in the desert', 243: 'on the ice' };
/** What the callout calls them, with the line that then stands over the landing (src/sim/places/nowhere.ts). */
const SIGNS: Record<number, readonly [string, string]> = { 240: ['Somewhere at sea', 'Technically a landing.'], 241: ['Somewhere flat', 'One intersection in forty miles.'], 242: ['Somewhere dry', 'It was going to burn anyway.'], 243: ['Somewhere cold', 'Frozen assets.'] };
export const wildSign = (n: number): readonly [string, string] => SIGNS[n] ?? SIGNS[240];
/** "in New York", "at CERN", "in the sea": where it happened, inside a sentence. '' for the Moon and for runs that never came down. */
export const inPlace = (n: number): string => { const p = placeInfo(n); return p ? `${p.name === 'CERN' ? 'at' : 'in'} ${p.name}` : WILDS[n] ?? ''; };
