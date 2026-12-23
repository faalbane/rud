/** Small geometry shared by everything up here. Ball space as in src/sim/globe.ts, but in ordinary floating point: nothing here goes back into the simulation. */
import type { Vec3 } from '../../types.ts';

/** Radius of the Earth in metres; GLOBE.R game metres on the globe. */
export const EARTH = 6_371_000, DEG = Math.PI / 180;
export const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** East, north and up at a point of the globe, ball space. */
export interface Basis { e: Vec3; n: Vec3; u: Vec3; }
export function basisAt(lat: number, lon: number): Basis {
  const a = lat * DEG, o = lon * DEG, c = Math.cos(a), s = Math.sin(a), co = Math.cos(o), so = Math.sin(o);
  return { e: [co, 0, -so], n: [-s * so, c, -s * co], u: [c * so, s, c * co] };
}
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
