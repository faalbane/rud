/** Geometry of the globe. Ball space: centre of the Earth = 0, radius GLOBE.R, x = cos lat sin lon, y = sin lat, z = cos lat cos lon. Exact arithmetic only (dmath). */
import { GLOBE } from '../config.ts';
import type { GlobeView, Quat, SimView, Vec3 } from '../types.ts';
import { dasin, datan2, dcos, dsin, PI } from './dmath.ts';

const DEG = PI / 180;
export const ballOf = (lat: number, lon: number, r = 1): Vec3 => { const c = dcos(lat * DEG); return [c * dsin(lon * DEG) * r, dsin(lat * DEG) * r, c * dcos(lon * DEG) * r]; };
/** Degrees. */
export const latLonOf = (p: Vec3): [number, number] => { const l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) || 1; return [dasin(p[1] / l) / DEG, datan2(p[0], p[2]) / DEG]; };
export const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit3 = (a: Vec3): Vec3 => { const l = Math.sqrt(dot3(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Turns v by q, and back; the Into kind writes into `out` (which may be v). */
export function turnInto(q: Quat, v: Vec3, out: Vec3): Vec3 {
  const x = q[0], y = q[1], z = q[2], w = q[3], a = v[0], b = v[1], c = v[2], tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  out[0] = a + w * tx + y * tz - z * ty; out[1] = b + w * ty + z * tx - x * tz; out[2] = c + w * tz + x * ty - y * tx; return out;
}
export function turnBackInto(q: Quat, v: Vec3, out: Vec3): Vec3 {
  const x = -q[0], y = -q[1], z = -q[2], w = q[3], a = v[0], b = v[1], c = v[2], tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  out[0] = a + w * tx + y * tz - z * ty; out[1] = b + w * ty + z * tx - x * tz; out[2] = c + w * tz + x * ty - y * tx; return out;
}
export const turn = (q: Quat, v: Vec3): Vec3 => turnInto(q, v, [0, 0, 0]);
export const turnBack = (q: Quat, v: Vec3): Vec3 => turnBackInto(q, v, [0, 0, 0]);
/** The rotation whose level frame has +Y = up and -Z = ahead (made square to up). */
export function frameInto(up: Vec3, ahead: Vec3, out: Quat): Quat {
  const l = 1 / Math.sqrt(dot3(up, up)), a = up[0] * l, b = up[1] * l, c = up[2] * l, k = ahead[0] * a + ahead[1] * b + ahead[2] * c;
  let zx = a * k - ahead[0], zy = b * k - ahead[1], zz = c * k - ahead[2]; const m = 1 / (Math.sqrt(zx * zx + zy * zy + zz * zz) || 1); zx *= m; zy *= m; zz *= m;
  const xx = b * zz - c * zy, xy = c * zx - a * zz, xz = a * zy - b * zx, t = xx + b + zz; // columns: x, up, z
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; out[0] = (c - zy) / s; out[1] = (zx - xz) / s; out[2] = (xy - a) / s; out[3] = s / 4; }
  else if (xx > b && xx > zz) { const s = Math.sqrt(1 + xx - b - zz) * 2; out[0] = s / 4; out[1] = (a + xy) / s; out[2] = (zx + xz) / s; out[3] = (c - zy) / s; }
  else if (b > zz) { const s = Math.sqrt(1 + b - xx - zz) * 2; out[0] = (a + xy) / s; out[1] = s / 4; out[2] = (zy + c) / s; out[3] = (zx - xz) / s; }
  else { const s = Math.sqrt(1 + zz - xx - b) * 2; out[0] = (zx + xz) / s; out[1] = (zy + c) / s; out[2] = s / 4; out[3] = (xy - a) / s; }
  return out;
}
export const frameOf = (up: Vec3, ahead: Vec3): Quat => frameInto(up, ahead, [0, 0, 0, 1]);
/** Ball space to the level frame rocket.pos is in, and back. */
export const toLevel = (g: Pick<GlobeView, 'frame'>, pos: Vec3, ball: Vec3, out: Vec3 = [0, 0, 0]): Vec3 => { turnBackInto(g.frame, ball, out); out[0] += pos[0]; out[1] -= GLOBE.R; out[2] += pos[2]; return out; };
export const toBall = (g: Pick<GlobeView, 'frame'>, pos: Vec3, p: Vec3, out: Vec3 = [0, 0, 0]): Vec3 => { out[0] = p[0] - pos[0]; out[1] = p[1] + GLOBE.R; out[2] = p[2] - pos[2]; return turnInto(g.frame, out, out); };

/** Angle between two unit vectors, rad; exact for small ones too. */
export const angleOf = (a: Vec3, b: Vec3): number => { const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return 2 * dasin(Math.sqrt(x * x + y * y + z * z) / 2); };
/** Which way to turn to get from a (unit) to c (unit) if you stand at a and face t: rad, right positive. */
export const bearingOf = (a: Vec3, t: Vec3, c: Vec3): number => { const rx = t[1] * a[2] - t[2] * a[1], ry = t[2] * a[0] - t[0] * a[2], rz = t[0] * a[1] - t[1] * a[0]; return datan2(c[0] * rx + c[1] * ry + c[2] * rz, dot3(c, t)); };
/** Carries v, square to a, along the great circle to b without twisting it. */
export function carry(v: Vec3, a: Vec3, b: Vec3, out: Vec3): Vec3 { const k = dot3(b, v) / (1 + dot3(a, b)), x = v[0] - (a[0] + b[0]) * k, y = v[1] - (a[1] + b[1]) * k, z = v[2] - (a[2] + b[2]) * k; out[0] = x; out[1] = y; out[2] = z; return out; }

/** a after b, as rotations: out = a * b (out may be either). */
export function mulInto(a: Quat, b: Quat, out: Quat): Quat {
  const [x, y, z, w] = a, [p, q, r, s] = b; out[0] = w * p + x * s + y * r - z * q; out[1] = w * q - x * r + y * s + z * p; out[2] = w * r + x * q - y * p + z * s; out[3] = w * s - x * p - y * q - z * r; return out;
}

// ───────────── the globe and a town are one world in different units ─────────────

/** The point of the Earth that is (0, 0, 0) of a town, and which way its -Z looks: degrees clockwise from north. */
export interface Origin { readonly lat: number; readonly lon: number; readonly turn: number }
const C: Vec3 = [0, 0, 0], E: Vec3 = [0, 0, 0], N: Vec3 = [0, 0, 0];
/** Fills C (straight up there), E (local +X) and N (local -Z). */
function axes(o: Origin): void {
  const cl = dcos(o.lat * DEG), sl = dsin(o.lat * DEG), co = dcos(o.lon * DEG), so = dsin(o.lon * DEG), ct = dcos(o.turn * DEG), st = dsin(o.turn * DEG);
  C[0] = cl * so; C[1] = sl; C[2] = cl * co; const nx = -sl * so, ny = cl, nz = -sl * co; // north; east is (co, 0, -so)
  E[0] = co * ct - nx * st; E[1] = -ny * st; E[2] = -so * ct - nz * st; N[0] = nx * ct + co * st; N[1] = ny * ct; N[2] = nz * ct - so * st;
}
/**
 * The space of a town is a true piece of the world: a straight line is straight, a metre is `scale` real ones in every direction, and the ground is a ball of eight hundred kilometres that touches y = 0 in the middle and has fallen
 * a hand's breadth by the last houses. So whatever draws the Earth and whatever draws the houses agree because they cannot do anything else, from the edge of the air down to the kerb. This is its radius.
 */
export const ballR = (scale: number): number => GLOBE.R * GLOBE.REAL / scale;
/** Metres over the ground of that ball. */
export const overGround = (x: number, y: number, z: number, scale: number): number => { const r = ballR(scale), u = r + y; return Math.sqrt(x * x + u * u + z * z) - r; };
/** A point of ball space (lengths of the globe) in the town at `o`. */
export function townInto(o: Origin, ball: Vec3, scale: number, out: Vec3): Vec3 { axes(o); const k = GLOBE.REAL / scale, x = dot3(ball, E), y = dot3(ball, C), z = dot3(ball, N); out[0] = x * k; out[1] = (y - GLOBE.R) * k; out[2] = -z * k; return out; }
/** The rotation that turns vectors of the town at `o` into ball space. */
export function townFrame(o: Origin, out: Quat): Quat { axes(o); return frameInto(C, N, out); }
/** The way back: where a point (x, y, z) of the town is in ball space, if a metre there stands for `scale` real ones, and the town's frame. */
export function cityToBall(o: Origin, x: number, y: number, z: number, scale: number, at: Vec3, frame: Quat): void {
  axes(o); const s = scale / GLOBE.REAL, h = GLOBE.R + y * s; for (let q = 0; q < 3; q++) at[q] = C[q] * h + (E[q] * x - N[q] * z) * s; frameInto(C, N, frame);
}
/**
 * For everything that draws the Earth, in every phase and without a jump at 'arrive': where the ship is (ball space, lengths of the globe) and the rotation that turns vectors of the world the camera is in into ball space.
 * An eye at world position e is at `at + frame * (e - ship) * sim.scale / GLOBE.REAL`.
 */
export function earthPose(sim: SimView, alpha: number, at: Vec3, frame: Quat): void {
  const g = sim.globe, r = sim.rocket, b = 1 - alpha;
  if (g) {
    const s = g.frame[0] * g.framePrev[0] + g.frame[1] * g.framePrev[1] + g.frame[2] * g.framePrev[2] + g.frame[3] * g.framePrev[3] < 0 ? -b : b; let l = 0;
    for (let k = 0; k < 4; k++) { frame[k] = g.frame[k] * alpha + g.framePrev[k] * s; l += frame[k] * frame[k]; } l = 1 / Math.sqrt(l); for (let k = 0; k < 4; k++) frame[k] *= l;
    for (let k = 0; k < 3; k++) at[k] = g.at[k] * alpha + g.atPrev[k] * b; return;
  }
  cityToBall((sim as { origin?: Origin }).origin ?? sim.layout.def, r.pos[0] * alpha + r.prev[0] * b, r.pos[1] * alpha + r.prev[1] * b, r.pos[2] * alpha + r.prev[2] * b, sim.scale, at, frame);
}

// ───────────── looking down ─────────────

/** Angle below the horizontal at which a ship `h` metres up sees a point on the ground `a` rad away (through the Earth, if need be). */
export const sightDown = (h: number, a: number): number => datan2(GLOBE.R + h - GLOBE.R * dcos(a), GLOBE.R * dsin(a));
/** The other way round: how far away (rad) the point is that a ship `h` metres up sees `e` rad below the horizontal. The line of sight has to reach the ground. */
export const farOf = (h: number, e: number): number => e - PI / 2 + dasin(Math.min(1, (1 + h / GLOBE.R) * dcos(e)));
/** How far away (rad) a ship `h` metres up is from a point that sees it `e` rad above its horizon. */
export const reachOf = (h: number, e: number): number => PI / 2 - e - dasin(GLOBE.R * dcos(e) / (GLOBE.R + h));
/** Nobody in particular is waiting where nothing is: the middle of it is under the nose, but never further ahead of a ship at the edge of the air than this, rad. */
const AHEAD = 7 * DEG;
/** How far ahead (rad) a ship `h` metres up that points `pitch` rad up (negative = down) comes down in nowhere. */
export const under = (h: number, pitch: number): number => (pitch < 0 && (1 + h / GLOBE.R) * dcos(pitch) < 1 ? Math.min(AHEAD, farOf(h, -pitch)) : AHEAD);
