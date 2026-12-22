/** Allocation-free quaternion/vector helpers. Only + - * / sqrt and dmath, so results are identical on every engine. */
import { dcos, dsin } from './dmath.ts';
import type { Quat, Vec3 } from '../types.ts';

type A = number[];

export function qFromAxis(ax: number, ay: number, az: number, angle: number, out: A): void {
  const s = dsin(angle / 2); out[0] = ax * s; out[1] = ay * s; out[2] = az * s; out[3] = dcos(angle / 2);
}
export function qNorm(q: A): void {
  const n = 1 / Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
  q[0] *= n; q[1] *= n; q[2] *= n; q[3] *= n;
}
/** Integrate an orientation by world angular velocity w over dt. */
export function qSpin(q: A, wx: number, wy: number, wz: number, dt: number): void {
  const h = dt / 2, x = q[0], y = q[1], z = q[2], w = q[3];
  q[0] = x + h * (wx * w + wy * z - wz * y);
  q[1] = y + h * (wy * w + wz * x - wx * z);
  q[2] = z + h * (wz * w + wx * y - wy * x);
  q[3] = w - h * (wx * x + wy * y + wz * z);
  qNorm(q);
}
/** Column-major-free 3x3 (row order r00 r01 r02 r10 ...) from a quaternion. */
export function qMat(q: A, m: Float64Array): void {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - w * z); m[2] = 2 * (x * z + w * y);
  m[3] = 2 * (x * y + w * z); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - w * x);
  m[6] = 2 * (x * z - w * y); m[7] = 2 * (y * z + w * x); m[8] = 1 - 2 * (x * x + y * y);
}
export function qRot(q: A, x: number, y: number, z: number, out: A): void {
  const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x);
  out[0] = x + q[3] * tx + q[1] * tz - q[2] * ty;
  out[1] = y + q[3] * ty + q[2] * tx - q[0] * tz;
  out[2] = z + q[3] * tz + q[0] * ty - q[1] * tx;
}
export const len3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
export const copy3 = (a: A, b: A) => { a[0] = b[0]; a[1] = b[1]; a[2] = b[2]; };
export const copy4 = (a: A, b: A) => { a[0] = b[0]; a[1] = b[1]; a[2] = b[2]; a[3] = b[3]; };
export const v3 = (a: A): Vec3 => [a[0], a[1], a[2]];
/** Squared distance from point p to segment a-b. */
export function segDist2(px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = px - ax - dx * t, y = py - ay - dy * t, z = pz - az - dz * t;
  return x * x + y * y + z * z;
}
