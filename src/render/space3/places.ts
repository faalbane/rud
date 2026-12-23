/** The places on the globe as the picture needs them: axes, sun, close-ups. Built once; new places of the simulation turn up here by themselves. */
import { PRESETS } from '../light/index.ts';
import { COMING, LOS_ANGELES } from '../../sim/places/index.ts';
import type { LightName, Vec3 } from '../../types.ts';
import { type Basis, basisAt, DEG } from './geo.ts';

export interface Spot { n: number; lat: number; lon: number; name: string; light: LightName; basis: Basis; /** Where the sun stands at this place, ball space. */ sun: Vec3; }
/** Sun of a preset (azimuth clockwise from the place's own -Z, which looks `turn` degrees east of north) as a direction in ball space. */
export function sunOver(b: Basis, turn: number, light: LightName): Vec3 {
  const p = PRESETS[light], el = p.el * DEG, az = (p.az + turn) * DEG, h = Math.cos(el), e = Math.sin(az) * h, n = Math.cos(az) * h, u = Math.sin(el);
  return [b.e[0] * e + b.n[0] * n + b.u[0] * u, b.e[1] * e + b.n[1] * n + b.u[1] * u, b.e[2] * e + b.n[2] * n + b.u[2] * u];
}
export const SPOTS: readonly Spot[] = [LOS_ANGELES, ...COMING].map((d) => { const basis = basisAt(d.lat, d.lon); return { n: d.n, lat: d.lat, lon: d.lon, name: d.name, light: d.light, basis, sun: sunOver(basis, d.turn, d.light) }; }).sort((a, b) => a.n - b.n);
export const spotOf = (n: number): Spot | undefined => SPOTS.find((s) => s.n === n);
/** Axes at a place, remembered; places nobody has listed (240 and up: nowhere in particular) are worked out when they come. */
let last: { n: number; lat: number; lon: number; b: Basis } | null = null;
export function PLACES_AT(n: number, lat: number, lon: number): Basis {
  if (last && last.n === n && last.lat === lat && last.lon === lon) return last.b;
  last = { n, lat, lon, b: basisAt(lat, lon) }; return last.b;
}
