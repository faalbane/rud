/**
 * Deterministic math. IEEE-754 guarantees + - * / and sqrt are bit-identical everywhere, but
 * Math.sin/cos/exp/pow/atan2 are implementation-defined and differ between V8, JSC and SpiderMonkey.
 * EVERYTHING under src/sim must use these instead, or replays desync between browsers.
 */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

export function dsin(x: number): number {
  let q = Math.floor(x / HALF_PI + 0.5);
  const r = x - q * HALF_PI;
  q = ((q % 4) + 4) % 4;
  if (q === 0) return sinPoly(r);
  if (q === 1) return cosPoly(r);
  if (q === 2) return -sinPoly(r);
  return -cosPoly(r);
}
export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}
function sinPoly(r: number): number {
  const s = r * r;
  return r * (1 + s * (-1 / 6 + s * (1 / 120 + s * (-1 / 5040 + s * (1 / 362880 + s * (-1 / 39916800))))));
}
function cosPoly(r: number): number {
  const s = r * r;
  return 1 + s * (-1 / 2 + s * (1 / 24 + s * (-1 / 720 + s * (1 / 40320 + s * (-1 / 3628800 + s * (1 / 479001600))))));
}
export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x), ay = Math.abs(y);
  const a = Math.min(ax, ay) / Math.max(ax, ay);
  // two half-angle reductions, then the odd series: ~1e-12 accuracy
  let t = a / (1 + Math.sqrt(1 + a * a));
  t = t / (1 + Math.sqrt(1 + t * t));
  const s = t * t;
  let r = 4 * t * (1 + s * (-1 / 3 + s * (1 / 5 + s * (-1 / 7 + s * (1 / 9 + s * (-1 / 11 + s * (1 / 13)))))));
  if (ay > ax) r = HALF_PI - r;
  if (x < 0) r = PI - r;
  return y < 0 ? -r : r;
}
export function dasin(v: number): number {
  const c = v < -1 ? -1 : v > 1 ? 1 : v;
  return datan2(c, Math.sqrt(1 - c * c));
}
export function dexp(x: number): number {
  if (x < -700) return 0;
  const LN2 = 0.6931471805599453;
  const k = Math.floor(x / LN2 + 0.5);
  const r = x - k * LN2;
  let term = 1, sum = 1;
  for (let i = 1; i < 14; i++) { term = (term * r) / i; sum += term; }
  let p = 1, b = k < 0 ? 0.5 : 2, n = k < 0 ? -k : k;
  while (n > 0) { if (n & 1) p *= b; b *= b; n >>= 1; }
  return sum * p;
}
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Quaternion (x,y,z,w) from yaw (about +Y), then pitch (about local +X), then roll (about local -Z/forward axis). */
export function quatYPR(yaw: number, pitch: number, roll: number, out: number[] = [0, 0, 0, 1]): number[] {
  const cy = dcos(yaw / 2), sy = dsin(yaw / 2), cx = dcos(pitch / 2), sx = dsin(pitch / 2), cz = dcos(roll / 2), sz = dsin(roll / 2);
  // q = qy * qx * qz
  out[0] = cy * sx * cz + sy * cx * sz;
  out[1] = sy * cx * cz - cy * sx * sz;
  out[2] = cy * cx * sz - sy * sx * cz;
  out[3] = cy * cx * cz + sy * sx * sz;
  return out;
}
