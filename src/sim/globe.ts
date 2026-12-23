/** Geometry of the globe. Ball space: centre of the Earth = 0, radius GLOBE.R, x = cos lat sin lon, y = sin lat, z = cos lat cos lon. Exact arithmetic only (dmath). */
import { GLOBE } from '../config.ts';
import type { GlobeView, Quat, Vec3 } from '../types.ts';
import { dasin, datan2, dcos, dsin, PI } from './dmath.ts';

const DEG = PI / 180;
export const ballOf = (lat: number, lon: number, r = 1): Vec3 => { const c = dcos(lat * DEG); return [c * dsin(lon * DEG) * r, dsin(lat * DEG) * r, c * dcos(lon * DEG) * r]; };
/** Degrees. */
export const latLonOf = (p: Vec3): [number, number] => { const l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) || 1; return [dasin(p[1] / l) / DEG, datan2(p[0], p[2]) / DEG]; };
export const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit3 = (a: Vec3): Vec3 => { const l = Math.sqrt(dot3(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Turns v by q, and back. */
export const turn = (q: Quat, v: Vec3): Vec3 => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
export const turnBack = (q: Quat, v: Vec3): Vec3 => turn([-q[0], -q[1], -q[2], q[3]], v);
/** The rotation whose level frame has +Y = up and -Z = ahead (made square to up). */
export function frameOf(up: Vec3, ahead: Vec3): Quat {
  const y = unit3(up), k = dot3(ahead, y), z = unit3([y[0] * k - ahead[0], y[1] * k - ahead[1], y[2] * k - ahead[2]]), x = cross3(y, z), t = x[0] + y[1] + z[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}
/** Ball space to the level frame rocket.pos is in, and back. */
export const toLevel = (g: Pick<GlobeView, 'frame'>, pos: Vec3, ball: Vec3): Vec3 => { const q = turnBack(g.frame, ball); return [pos[0] + q[0], q[1] - GLOBE.R, pos[2] + q[2]]; };
export const toBall = (g: Pick<GlobeView, 'frame'>, pos: Vec3, p: Vec3): Vec3 => turn(g.frame, [p[0] - pos[0], p[1] + GLOBE.R, p[2] - pos[2]]);
