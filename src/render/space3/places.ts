/** The places on the globe as the picture needs them: axes, sun, close-ups. Built once; new places of the simulation turn up here by themselves. */
import { PRESETS } from '../light/index.ts';
import { PLACES } from '../../sim/places/index.ts';
import type { LightName, PlaceDef, Vec3 } from '../../types.ts';
import { type Basis, basisAt, DEG } from './geo.ts';

export interface Spot { n: number; lat: number; lon: number; name: string; light: LightName; basis: Basis; /** Where the sun stands at this place, ball space. */ sun: Vec3; }
/** Sun of a preset (azimuth clockwise from the place's own -Z, which looks `turn` degrees east of north) as a direction in ball space. */
export function sunOver(b: Basis, turn: number, light: LightName): Vec3 {
  const p = PRESETS[light], el = p.el * DEG, az = (p.az + turn) * DEG, h = Math.cos(el), e = Math.sin(az) * h, n = Math.cos(az) * h, u = Math.sin(el);
  return [b.e[0] * e + b.n[0] * n + b.u[0] * u, b.e[1] * e + b.n[1] * n + b.u[1] * u, b.e[2] * e + b.n[2] * n + b.u[2] * u];
}
type Def = Pick<PlaceDef, 'n' | 'id' | 'name' | 'lat' | 'lon' | 'turn' | 'squeeze' | 'light'>;
/** Places whose pictures are here before the town is: nobody can fly to them yet, so they get no beam. */
export const SOON: readonly Def[] = ([
  { id: 'sandiego', n: 3, name: 'San Diego', lat: 32.7, lon: -117.185, turn: 0, squeeze: 8, light: 'bay' }, { id: 'nevada', n: 4, name: 'Nevada', lat: 37.25, lon: -115.8, turn: 0, squeeze: 8, light: 'desert' }, { id: 'cern', n: 5, name: 'CERN', lat: 46.265, lon: 6.07, turn: 0, squeeze: 9, light: 'winter' },
  { id: 'paris', n: 6, name: 'Paris', lat: 48.862, lon: 2.32, turn: 0, squeeze: 7, light: 'sunset' }, { id: 'tokyo', n: 7, name: 'Tokyo', lat: 35.65, lon: 139.78, turn: 0, squeeze: 7, light: 'blue' },
] as const).filter((d) => !PLACES.some((p) => p.n === d.n));
const spot = (d: Def): Spot => { const basis = basisAt(d.lat, d.lon); return { n: d.n, lat: d.lat, lon: d.lon, name: d.name, light: d.light, basis, sun: sunOver(basis, d.turn, d.light) }; };
/** The places one can fly to. */
export const SPOTS: readonly Spot[] = PLACES.map(spot); const ALL = [...SPOTS, ...SOON.map(spot)];
export const spotOf = (n: number): Spot | undefined => ALL.find((s) => s.n === n);
/** Axes at a place, remembered; places nobody has listed (240 and up: nowhere in particular) are worked out when they come. */
let last: { n: number; lat: number; lon: number; b: Basis } | null = null;
export function PLACES_AT(n: number, lat: number, lon: number): Basis {
  if (last && last.n === n && last.lat === lat && last.lon === lon) return last.b;
  last = { n, lat, lon, b: basisAt(lat, lon) }; return last.b;
}
