/**
 * What the opening screen and the signs in the sky know about every place, without loading the simulation.
 * The table is written by `node src/boot/bake.mjs --atlas` from src/sim/places; never edit it by hand.
 */
export interface AtlasEntry { readonly n: number; readonly id: string; readonly name: string; /** One dry line. */ readonly hint: string; readonly lat: number; readonly lon: number; /** Dollars it is insured for. */ readonly worth: number; /** Bronze, silver, gold. */ readonly medals: readonly [number, number, number] }
/** In the order of the strip on the opening screen. */
export const ATLAS: readonly AtlasEntry[] = [
  /* atlas */
  { n: 2, id: 'newyork', name: 'New York', hint: 'Hard to park.', lat: 40.723, lon: -74, worth: 214e9, medals: [950e6, 3300e6, 5900e6] },
  { n: 1, id: 'losangeles', name: 'Los Angeles', hint: 'Bring a car. Everybody else did.', lat: 33.797, lon: -118.21, worth: 31.4e9, medals: [100e6, 400e6, 1200e6] },
  { n: 3, id: 'sandiego', name: 'San Diego', hint: 'The navy asked nicely.', lat: 32.7, lon: -117.185, worth: 58e9, medals: [500e6, 1700e6, 3000e6] },
  { n: 4, id: 'nevada', name: 'Nevada', hint: 'There is nothing here. Keep walking.', lat: 37.25, lon: -115.8, worth: 22e9, medals: [300e6, 1000e6, 1900e6] },
  { n: 5, id: 'cern', name: 'CERN', hint: 'They were nearly finished.', lat: 46.265, lon: 6.07, worth: 47e9, medals: [400e6, 1400e6, 2500e6] },
  { n: 6, id: 'paris', name: 'Paris', hint: 'No parking on Sundays.', lat: 48.862, lon: 2.32, worth: 96e9, medals: [600e6, 2100e6, 3800e6] },
  { n: 7, id: 'tokyo', name: 'Tokyo', hint: 'Drive on the left. Land wherever.', lat: 35.65, lon: 139.78, worth: 131e9, medals: [800e6, 2700e6, 4900e6] },
  /* /atlas */
];
/** Where a flight goes if nobody says otherwise. */
export const FIRST = 2;
export const placeInfo = (n: number): AtlasEntry | undefined => ATLAS.find((e) => e.n === n);
/** Not a place, just somewhere (sea, plain, desert, ice): numbers from 240 up. */
export const isNowhere = (n: number): boolean => n >= 240;
const WILDS: Record<number, string> = { 240: 'in the sea', 241: 'in a field', 242: 'in the desert', 243: 'on the ice' };
/** "in New York", "at CERN", "in the sea": where it happened, inside a sentence. '' for the Moon and for runs that never came down. */
export const inPlace = (n: number): string => { const p = placeInfo(n); return p ? `${p.name === 'CERN' ? 'at' : 'in'} ${p.name}` : WILDS[n] ?? ''; };
