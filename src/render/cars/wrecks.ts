/** Vehicles that have been hit: reads the simulation, eases the damage in, decides what hangs open, and writes one row of numbers per vehicle for the shaders. */
import type { BodyState, Dent, PlaceLayout, SimView } from '../../types.ts';
import { LIMITS } from '../../config.ts';
import { hash2 } from '../../sim/rng.ts';
import { footing, Loose } from './loose.ts';
import { PART, type CarType } from './pack.ts';
import { BODY_W, PER_LINE, type Tables } from './tables.ts';

const MAX = LIMITS.VEHICLES;
const ease = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const EXTRA = { ROOF: 1 << 10, MIRROR_L: 1 << 11, MIRROR_R: 1 << 12 } as const;

export class Wrecks {
  /** Vehicle -> row in the body texture, -1 = still in the traffic. */
  readonly slot = new Int16Array(MAX).fill(-1);
  /** Where each hit vehicle is, and whether there is anything to draw. */
  readonly at = new Float32Array(MAX * 3); readonly shown = new Uint8Array(MAX);
  readonly loose: Loose; private used = 0; private stamp = 0;
  private readonly seen = new Int32Array(MAX); private readonly crumple = new Float32Array(MAX); private readonly squash = new Float32Array(MAX); private readonly burnt = new Float32Array(MAX); private readonly glass = new Float32Array(MAX); private readonly spin = new Float32Array(MAX); private readonly raw = new Float32Array(MAX);
  private readonly vel = new Float32Array(MAX * 3); private readonly calm = new Uint8Array(MAX); private readonly lost = new Int32Array(MAX); private readonly since = new Float32Array(MAX);
  /** Per vehicle four blows of x, y, z, depth, nx, ny, nz, depth shown so far. */
  private readonly blows = new Float32Array(MAX * 32); private readonly nb = new Uint8Array(MAX);
  constructor(private readonly t: Tables, private readonly types: CarType[]) { this.loose = new Loose(t, types); }
  reset(): void { this.slot.fill(-1); this.shown.fill(0); this.used = 0; this.loose.reset(); }

  update(sim: SimView, l: PlaceLayout, kind: Uint8Array, seeds: Float32Array, alpha: number, dt: number, time: number): void {
    this.stamp++; const k = 1 - Math.exp(-dt * 14), d = this.t.data;
    for (const b of sim.bodies) {
      if (b.kind !== 'vehicle' || b.ref < 0 || b.ref >= MAX) continue; const v = b.ref, def = l.vehicles[v]; if (!def) continue; const T = this.types[kind[v]]; let s = this.slot[v];
      if (s < 0) { s = this.slot[v] = this.used++; this.crumple[s] = this.burnt[s] = this.glass[s] = this.spin[s] = this.raw[s] = this.since[s] = 0; this.squash[s] = 1; this.nb[s] = this.lost[s] = this.calm[s] = 0; const u = def.mode === 1 ? def.speed * def.dir : 0; this.vel[s * 3] = def.axis === 0 ? u : 0; this.vel[s * 3 + 1] = 0; this.vel[s * 3 + 2] = def.axis === 2 ? u : 0; }
      this.seen[s] = this.stamp; this.shown[s] = b.hidden ? 0 : 1; if (b.hidden) continue; const o = ((s / PER_LINE) | 0) * PER_LINE * BODY_W * 4 + (s % PER_LINE) * BODY_W * 4;
      if (b.asleep && this.calm[s] > 12 && !b.burning && b.crumple === this.raw[s]) { this.lamps(d, o, s, seeds[v], time); continue; }
      this.calm[s] = b.asleep ? Math.min(250, this.calm[s] + 1) : 0; this.blow(b, s, T); this.pose(b, s, T, o, alpha, dt); const floor = footing(l, b.pos[0], b.pos[2], b.pos[1] - b.hy); d[o + 28] = (b as { bend?: number }).bend ?? 0; d[o + 29] = 1 - ease(0.05, 0.6, Math.abs(d[o + 1] - floor)); d[o + 30] = floor; this.since[s] += dt;
      const c = (this.crumple[s] += (b.crumple - this.crumple[s]) * k); this.squash[s] += (b.squash - this.squash[s]) * k; if (b.burning) this.burnt[s] = Math.min(0.96, this.burnt[s] + dt * 0.2 * (1.25 - this.burnt[s]));
      this.glass[s] += ((sim.vehicleGlass[v] ? 1 : Math.min(0.42, c * 0.9)) - this.glass[s]) * k * 0.6; d[o + 8] = c; d[o + 9] = this.squash[s]; d[o + 10] = this.burnt[s]; d[o + 11] = this.glass[s];
      this.bend(b, s, T, o, seeds[v], c, k, floor); this.lamps(d, o, s, seeds[v], time); this.t.touch(s);
    }
    this.loose.update(dt); this.t.flush();
  }
  /** Interpolated pose; the model stands on its wheels at the origin, the body is held at its centre. */
  private pose(b: BodyState, s: number, T: CarType, o: number, a: number, dt: number): void {
    const d = this.t.data, p = b.pos, q = b.prev, u = b.quat, w = b.prevQuat, f = u[0] * w[0] + u[1] * w[1] + u[2] * w[2] + u[3] * w[3] < 0 ? -1 : 1; let x = w[0] * f + (u[0] - w[0] * f) * a, y = w[1] * f + (u[1] - w[1] * f) * a, z = w[2] * f + (u[2] - w[2] * f) * a, e = w[3] * f + (u[3] - w[3] * f) * a; const n = 1 / Math.hypot(x, y, z, e); x *= n; y *= n; z *= n; e *= n;
    const ux = 2 * (x * y - e * z), uy = 1 - 2 * (x * x + z * z), uz = 2 * (y * z + e * x), px = q[0] + (p[0] - q[0]) * a, py = q[1] + (p[1] - q[1]) * a, pz = q[2] + (p[2] - q[2]) * a; this.at[s * 3] = px; this.at[s * 3 + 1] = py; this.at[s * 3 + 2] = pz;
    const fx = -2 * (x * z + e * y), fz = -(1 - 2 * (x * x + y * y)), v = b.vel[0] * fx + b.vel[2] * fz; if (this.crumple[s] < 0.45) this.spin[s] = (this.spin[s] - (v / T.info.R) * dt) % 6.2831853;
    d[o] = px - ux * b.hy; d[o + 1] = py - uy * b.hy; d[o + 2] = pz - uz * b.hy; d[o + 3] = this.spin[s]; d[o + 4] = x; d[o + 5] = y; d[o + 6] = z; d[o + 7] = e;
  }
  /** The blows: from the simulation when it keeps them, else worked out from the jolt that went with the damage. */
  private blow(b: BodyState, s: number, T: CarType): void {
    const B = this.blows, o = s * 32, dv = this.vel, i = s * 3;
    if (b.dents?.length) { let n = 0; for (const x of b.dents as readonly Dent[]) { if (n > 3) break; const q = o + n * 8; if (B[q] !== x.x || B[q + 2] !== x.z) { B[q] = x.x; B[q + 1] = x.y + T.H / 2; B[q + 2] = x.z; B[q + 4] = x.nx; B[q + 5] = x.ny; B[q + 6] = x.nz; if (n >= this.nb[s]) B[q + 7] = 0; } B[q + 3] = x.depth; n++; } this.nb[s] = n; }
    else if (b.crumple > this.raw[s] + 0.015) {
      const g = b.crumple - this.raw[s], q = b.quat, jx = dv[i] - b.vel[0], jy = dv[i + 1] - b.vel[1], jz = dv[i + 2] - b.vel[2], cx = -q[0], cy = -q[1], cz = -q[2], cw = q[3], tx = 2 * (cy * jz - cz * jy), ty = 2 * (cz * jx - cx * jz), tz = 2 * (cx * jy - cy * jx); let x = jx + cw * tx + cy * tz - cz * ty, y = jy + cw * ty + cz * tx - cx * tz, z = jz + cw * tz + cx * ty - cy * tx; const m = Math.hypot(x, y, z);
      if (m < 0.4) { const a = hash2(b.ref, 5) * 6.283; x = Math.sin(a); z = -Math.cos(a); y = 0; } else { x /= m; y /= m; z /= m; } y *= 0.4;
      const r = 1 / Math.max(Math.abs(x) / (T.W / 2), Math.abs(z) / (T.L / 2), 1e-3), side = Math.abs(x) * T.L > Math.abs(z) * T.W * 1.5, off = (hash2(b.ref, 9 + this.nb[s]) - 0.5) * 0.7; let j = -1; for (let n = 0; n < this.nb[s]; n++) if (B[o + n * 8 + 4] * -x + B[o + n * 8 + 6] * -z > 0.8) j = n; if (j < 0) { j = this.nb[s] < 4 ? this.nb[s]++ : 3; const e = o + j * 8; B[e] = Math.max(-T.W / 2, Math.min(T.W / 2, x * r + (side ? 0 : off * T.W * 0.6))); B[e + 1] = 0.62; B[e + 2] = Math.max(-T.L / 2, Math.min(T.L / 2, z * r + (side ? off * T.L * 0.4 : 0))); B[e + 3] = B[e + 7] = 0; const h = 1 / Math.hypot(x, y, z); B[e + 4] = -x * h; B[e + 5] = -y * h; B[e + 6] = -z * h; }
      B[o + j * 8 + 3] = Math.min(side ? 0.55 : 1.15, B[o + j * 8 + 3] + g * (side ? 0.75 : 1.25));
    }
    this.raw[s] = b.crumple; dv[i] = b.vel[0]; dv[i + 1] = b.vel[1]; dv[i + 2] = b.vel[2];
  }
  /** What the blows do to everything on hinges, and what comes off. */
  private bend(b: BodyState, s: number, T: CarType, o: number, seed: number, c: number, k: number, floor: number): void {
    const B = this.blows, d = this.t.data, h = (n: number): number => (seed * 977.13 * n) % 1; let front = 0, rear = 0, left = 0, right = 0, fs = 0, rs = 0;
    for (let j = 0; j < 4; j++) {
      const q = s * 32 + j * 8, e = o + 32 + j * 4, g = o + 48 + j * 4; if (j >= this.nb[s]) { d[e + 3] = 0; continue; } const p = (B[q + 7] += (B[q + 3] - B[q + 7]) * k); d[e] = B[q]; d[e + 1] = B[q + 1]; d[e + 2] = B[q + 2]; d[e + 3] = p; d[g] = B[q + 4]; d[g + 1] = B[q + 5]; d[g + 2] = B[q + 6]; d[g + 3] = (Math.abs(B[q + 6]) > 0.7 ? 0.85 : 0.6) + p * 1.25;
      if (B[q + 2] < -T.L * 0.2) { const u = Math.max(0, B[q + 6]) * p; front += u; if (u > 0.05) fs = B[q] || 0.1; } if (B[q + 2] > T.L * 0.2) { const u = Math.max(0, -B[q + 6]) * p; rear += u; if (u > 0.05) rs = B[q] || 0.1; } left += Math.max(0, B[q + 4]) * p; right += Math.max(0, -B[q + 4]) * p;
    }
    let lost = b.lost ?? 0; if (b.lost === undefined) { // no word from the simulation: a plausible guess
      if (front > 0.42 && h(3) < 0.7) lost |= 1 << PART.FRONT; if (rear > 0.42 && h(5) < 0.7) lost |= 1 << PART.REAR; if (front > 0.7 && h(7) < 0.45) lost |= 1 << PART.BONNET; if (rear > 0.7 && h(11) < 0.4) lost |= 1 << PART.BOOT; if (c > 0.7 && h(13) < 0.5) lost |= 1 << PART.DOOR_L; if (c > 0.7 && h(17) < 0.5) lost |= 1 << PART.DOOR_R; if (front > 0.35) { if (h(19) < 0.35) lost |= 1; else if (h(19) > 0.7) lost |= 2; } if (c > 0.85) { if (h(23) < 0.4) lost |= 4; if (h(29) < 0.4) lost |= 8; }
    }
    if (c > 0.3 + 0.4 * h(31) || b.squash < 0.8) lost |= EXTRA.MIRROR_L; if (c > 0.3 + 0.4 * h(37) || b.squash < 0.8) lost |= EXTRA.MIRROR_R; if (c > 0.35 + 0.35 * h(41) || b.squash < 0.93) lost |= EXTRA.ROOF; lost |= this.lost[s];
    const fresh = lost & ~this.lost[s]; if (fresh) { this.lost[s] = lost; for (let j = 0; j < 13; j++) if (fresh & (1 << j)) this.loose.drop(b, s, T, j < 10 ? j : j === 10 ? PART.ROOF : j === 11 ? PART.MIRROR_L : PART.MIRROR_R, seed, floor); }
    d[o + 12] = lost; d[o + 13] = 0; d[o + 14] = (h(43) - 0.5) * Math.min(1, c * 2) * 0.9; d[o + 15] = seed;
    d[o + 16] = front > 0.1 ? Math.min(0.85, 0.12 + front * 1.15) : 0; d[o + 17] = rear > 0.1 ? Math.min(1.1, 0.12 + rear * 1.5) : 0; d[o + 18] = h(47) < 0.5 ? ease(0.35, 0.8, c) * (0.25 + h(53) * 0.9) : left > 0.25 ? 0.12 : 0; d[o + 19] = h(59) < 0.5 ? ease(0.35, 0.8, c) * (0.25 + h(61) * 0.9) : right > 0.25 ? 0.12 : 0;
    d[o + 20] = h(67) < 0.35 ? ease(0.45, 0.9, c) * (0.2 + h(71) * 0.7) : 0; d[o + 21] = h(73) < 0.35 ? ease(0.45, 0.9, c) * (0.2 + h(79) * 0.7) : 0; d[o + 22] = front > 0.08 ? Math.sign(fs) * Math.min(0.42, front * 0.8) * (0.3 + 0.7 * h(83)) : 0; d[o + 23] = rear > 0.08 ? Math.sign(rs) * Math.min(0.42, rear * 0.8) * (0.3 + 0.7 * h(89)) : 0; d[o + 27] = (front > 0.07 || c > 0.6 ? 1 : 0) + (rear > 0.07 || c > 0.6 ? 2 : 0);
  }
  /** Brake lights while the driver still brakes, then hazard lights until the battery gives up. */
  private lamps(d: Float32Array, o: number, s: number, seed: number, time: number): void {
    const c = this.crumple[s], age = this.since[s], dead = this.burnt[s] > 0.15 || c > 0.75, v = Math.hypot(this.vel[s * 3], this.vel[s * 3 + 2]), blink = !dead && age > 1.5 && age < 30 && seed < 0.75 && (time * (1.25 + 0.35 * seed) + seed * 9) % 1 < 0.5 ? 1 : 0, brake = !dead && age < 2.5 && v > 0.5 ? 1 : 0, on = dead ? 0 : 1; if (this.calm[s] > 12) this.since[s] += 1 / 60;
    if (d[o + 24] !== brake || d[o + 25] !== blink || d[o + 26] !== on) { d[o + 24] = brake; d[o + 25] = blink; d[o + 26] = on; this.t.touch(s); }
  }
  /** Shown this frame? A body that has been taken away is not. */
  has(s: number): boolean { return this.shown[s] === 1 && this.seen[s] === this.stamp; }
}
