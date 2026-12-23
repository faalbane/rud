/** The places on the globe as the picture needs them: axes, sun, close-ups. Built once; new places of the simulation turn up here by themselves. */
import { PRESETS } from '../light/index.ts';
import { PLACES } from '../../sim/places/index.ts';
import type { LightName, PlaceDef, Vec3 } from '../../types.ts';
import { type Basis, basisAt, DEG } from './geo.ts';

export interface Spot { n: number; lat: number; lon: number; name: string; light: LightName; basis: Basis; /** Where the sun stands at this place, ball space. */ sun: Vec3; /** Lamps go on where the sun stands lower than this (sine): just after sunset, but a town whose hour has them burning already (PRESETS night) glows from far away too. */ dusk: number; }
/** Sun of a preset (azimuth clockwise from the place's own -Z, which looks `turn` degrees east of north) as a direction in ball space. */
export function sunOver(b: Basis, turn: number, light: LightName): Vec3 {
  const p = PRESETS[light], el = p.el * DEG, az = (p.az + turn) * DEG, h = Math.cos(el), e = Math.sin(az) * h, n = Math.cos(az) * h, u = Math.sin(el);
  return [b.e[0] * e + b.n[0] * n + b.u[0] * u, b.e[1] * e + b.n[1] * n + b.u[1] * u, b.e[2] * e + b.n[2] * n + b.u[2] * u];
}
type Def = Pick<PlaceDef, 'n' | 'name' | 'lat' | 'lon' | 'turn' | 'light'>;
const spot = (d: Def): Spot => { const basis = basisAt(d.lat, d.lon); const p = PRESETS[d.light]; return { n: d.n, lat: d.lat, lon: d.lon, name: d.name, light: d.light, basis, sun: sunOver(basis, d.turn, d.light), dusk: p.night > 0 ? Math.sin(p.el * DEG) + 0.13 * Math.min(1, 0.6 * p.night) : DUSK }; };
/** Where nobody has asked for anything else. */ export const DUSK = 0.03;
/** The places one can fly to. */
export const SPOTS: readonly Spot[] = PLACES.map(spot);
/** What the home screen looks at (home.ts): a close-up like those of the places, but nobody can go there. */
export const STRAIT = 99; const ALL = [...SPOTS, spot({ n: STRAIT, name: 'Gibraltar', lat: 36.5, lon: -1, turn: 0, light: 'gold' })];
export const spotOf = (n: number): Spot | undefined => ALL.find((s) => s.n === n);
/** Axes at a place, remembered; places nobody has listed (240 and up: nowhere in particular) are worked out when they come. */
let last: { n: number; lat: number; lon: number; b: Basis } | null = null;
export function PLACES_AT(n: number, lat: number, lon: number): Basis {
  if (last && last.n === n && last.lat === lat && last.lon === lon) return last.b;
  last = { n, lat, lon, b: basisAt(lat, lon) }; return last.b;
}
