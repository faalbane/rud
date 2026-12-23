/** Bonnets, doors, bumpers, mirrors and wheels that have come off: each one a small rigid body that tumbles, slides or rolls away and lies still. */
import type { BodyState, PlaceLayout } from '../../types.ts';
import { LIMITS } from '../../config.ts';
import { groundY } from '../land/height.ts';
import type { CarType } from './pack.ts';
import { BODY_W, LOOSE, PER_LINE, type Tables } from './tables.ts';

const FIRST = LIMITS.VEHICLES, G = 9.81;
export interface Piece { type: number; part: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; qx: number; qy: number; qz: number; qw: number; wx: number; wy: number; wz: number; ground: number; age: number; still: number; from: number; r: number; on: boolean }

/** Height of the ground under a vehicle (tools give layouts without land: flat). */
export const floorAt = (l: PlaceLayout, x: number, z: number): number => (l.land ? groundY(l, x, z) : 0);
/** The same for something at height y: on a bridge or a roof it is what the thing stands on. */
export const footing = (l: PlaceLayout, x: number, z: number, foot: number): number => { const g = floorAt(l, x, z); return foot > g + 12 ? foot : g; };

export class Loose {
  readonly pieces: Piece[] = Array.from({ length: LOOSE }, () => ({ type: 0, part: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, qx: 0, qy: 0, qz: 0, qw: 1, wx: 0, wy: 0, wz: 0, ground: 0, age: 0, still: 0, from: 0, r: 1, on: false }));
  private next = 0; limit = LOOSE;
  constructor(private readonly t: Tables, private readonly types: CarType[]) {}
  reset(): void { for (const p of this.pieces) p.on = false; this.next = 0; }
  static row(i: number): number { return FIRST + i; }
  /** Part `part` of the vehicle in row s comes off. */
  drop(b: BodyState, s: number, T: CarType, part: number, seed: number, ground: number): void {
    if (!T.parts[part][1]) return; const i = this.next++ % this.limit, p = this.pieces[i], d = this.t.data, o = base(s), n = base(FIRST + i), c = T.at[part], h = (k: number): number => (seed * 731.7 * k + part * 0.377) % 1;
    d.copyWithin(n, o, o + BODY_W * 4); d[n + 12] = 0; const qx = d[o + 4], qy = d[o + 5], qz = d[o + 6], qw = d[o + 7]; p.type = this.types.indexOf(T); p.part = part; p.from = b.ref; p.on = true; p.age = p.still = 0; p.qx = qx; p.qy = qy; p.qz = qz; p.qw = qw; p.r = T.info.R; p.ground = ground;
    const r = spinBy(qx, qy, qz, qw, c.x, c.y, c.z); p.x = d[o] + r[0]; p.y = d[o + 1] + r[1]; p.z = d[o + 2] + r[2]; const e = r, l = Math.hypot(e[0], e[2]) || 1, out = part < 4 ? 2.2 : 3.2;
    p.vx = b.vel[0] * 0.7 + (e[0] / l) * out * (0.5 + h(3)); p.vz = b.vel[2] * 0.7 + (e[2] / l) * out * (0.5 + h(5)); p.vy = Math.max(0, b.vel[1]) * 0.5 + 1.5 + 3.5 * h(7); p.wx = (h(11) - 0.5) * 9; p.wy = (h(13) - 0.5) * 7; p.wz = (h(17) - 0.5) * 9; this.write(i);
  }
  update(dt: number): void { if (dt <= 0) return; const n = Math.min(4, Math.ceil(dt / 0.009)), h = Math.min(dt, 0.05) / n; for (let i = 0; i < LOOSE; i++) { const p = this.pieces[i]; if (!p.on || p.still > 20) continue; for (let k = 0; k < n; k++) this.step(p, h); p.age += dt; this.write(i); } }
  private step(p: Piece, h: number): void {
    p.vy -= G * h; p.x += p.vx * h; p.y += p.vy * h; p.z += p.vz * h; const { wx, wy, wz } = p; let { qx, qy, qz, qw } = p; const a = h * 0.5;
    const nx = qx + a * (wx * qw + wy * qz - wz * qy), ny = qy + a * (wy * qw + wz * qx - wx * qz), nz = qz + a * (wz * qw + wx * qy - wy * qx), nw = qw - a * (wx * qx + wy * qy + wz * qz), l = 1 / Math.hypot(nx, ny, nz, nw); qx = p.qx = nx * l; qy = p.qy = ny * l; qz = p.qz = nz * l; qw = p.qw = nw * l;
    const T = this.types[p.type], s = T.size[p.part], hx = s.x / 2, hy = s.y / 2, hz = s.z / 2, I = Math.max(0.02, (s.x * s.x + s.y * s.y + s.z * s.z) / 14); let hit = 0;
    const touch = (rx: number, ry: number, rz: number, mu: number): void => {
      const deep = p.ground - (p.y + ry); if (deep <= 0) return; hit++; const vx = p.vx + p.wy * rz - p.wz * ry, vy = p.vy + p.wz * rx - p.wx * rz, vz = p.vz + p.wx * ry - p.wy * rx; p.y += deep * 0.4; if (vy >= 0) return;
      const jn = (-(vy * 1.22)) / (1 + (rx * rx + rz * rz) / I), vt = Math.hypot(vx, vz), jt = vt > 1e-4 ? Math.min(mu * jn, vt / (1 + (rx * rx + ry * ry + rz * rz) / I)) / vt : 0, jx = -vx * jt, jz = -vz * jt; p.vx += jx; p.vy += jn; p.vz += jz; p.wx += (ry * jz - rz * jn) / I; p.wy += (rz * jx - rx * jz) / I; p.wz += (rx * jn - ry * jx) / I;
    };
    if (p.part < 4) { const ax = spinBy(qx, qy, qz, qw, 1, 0, 0), up = ax[1], dl = Math.sqrt(Math.max(1e-4, 1 - up * up)), dx = (up * ax[0]) / dl, dy = (up * up - 1) / dl, dz = (up * ax[2]) / dl, X = ax[0] * hx, Y = ax[1] * hx, Z = ax[2] * hx; touch(dx * p.r + X, dy * p.r + Y, dz * p.r + Z, 0.7); touch(dx * p.r - X, dy * p.r - Y, dz * p.r - Z, 0.7); }
    else for (let i = 0; i < 8; i++) { const r = spinBy(qx, qy, qz, qw, i & 1 ? hx : -hx, i & 2 ? hy : -hy, i & 4 ? hz : -hz); touch(r[0], r[1], r[2], 0.45); }
    if (hit) { const k = Math.exp(-h * (p.part < 4 ? 0.35 : 1.6)); p.wx *= k; p.wy *= k; p.wz *= k; if (Math.hypot(p.vx, p.vy, p.vz) < 0.25 && Math.hypot(p.wx, p.wy, p.wz) < 0.5) p.still++; else p.still = 0; }
  }
  /** The shader turns model coordinates about the car's origin, so the piece's own centre is taken off here. */
  private write(i: number): void { const p = this.pieces[i], c = this.types[p.type].at[p.part], r = spinBy(p.qx, p.qy, p.qz, p.qw, c.x, c.y, c.z), o = base(FIRST + i), d = this.t.data; d[o] = p.x - r[0]; d[o + 1] = p.y - r[1]; d[o + 2] = p.z - r[2]; d[o + 4] = p.qx; d[o + 5] = p.qy; d[o + 6] = p.qz; d[o + 7] = p.qw; this.t.touch(FIRST + i); }
}
const base = (s: number): number => ((s / PER_LINE) | 0) * PER_LINE * BODY_W * 4 + (s % PER_LINE) * BODY_W * 4;
const R3 = [0, 0, 0];
/** Turns a vector by a quaternion; the result is overwritten by the next call. */
function spinBy(x: number, y: number, z: number, w: number, a: number, b: number, c: number): number[] { const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); R3[0] = a + w * tx + y * tz - z * ty; R3[1] = b + w * ty + z * tx - x * tz; R3[2] = c + w * tz + x * ty - y * tx; return R3; }
