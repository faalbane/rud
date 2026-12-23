/** A vehicle in the physics engine: boxes and balance, tyres that grip until they do not, kerbs that trip, trailers that swing round, dents, and the parts that come off. */
import type * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { GRAVITY, SIM_DT } from '../config.ts';
import type { Dent, GridDef, VehicleSpec, VehicleType } from '../types.ts';
import { clamp, datan2 } from './dmath.ts';
import type { Body } from './physics.ts';
import type { Rng } from './rng.ts';

/** Bits of BodyState.lost. */
export const PART = { wheel: 1, bonnet: 16, boot: 32, front: 64, rear: 128, left: 256, right: 512 } as const;
/** Body and cabin instead of one box: these get a bonnet others can climb onto. */
const LOW: readonly VehicleType[] = ['sedan', 'hatch', 'suv', 'taxi', 'sports', 'pickup', 'police', 'limo'];
/** Articulated: the first CAB metres are a vehicle of their own, hinged HITCH metres behind the bumper. */
export const CAB = 6, HITCH = 5.2;
export const articulated = (t: VehicleType): boolean => t === 'semi' || t === 'tanker';
/** Friction of the boxes: rolling on wheels (the tyres below do the rest), and scraping along on anything else. */
const ROLLING = 0.05, SCRAPING = 0.5;
/** What rubber can do, as a share of the weight: along and across while it rolls, and once it slides. */
const GRIP = 0.95, SLIDE = 0.62;
/** Metres from the middle of a street to the kerb. */
const KERB = 10;

/** The front half of an articulated truck. */
export interface Cab { rb: Rapier.RigidBody; lx: number; ly: number; lz: number; wy: number; load: number; mass: number; hz: number }

const low = (s: VehicleSpec) => LOW.includes(s.type);
/** Centre of gravity, metres below the middle of the body. */
const ballast = (s: VehicleSpec) => s.h * (low(s) ? 0.13 : s.h > 2.4 ? 0.12 : 0.1);

function body(R: typeof Rapier, s: VehicleSpec, m: number, hx: number, hy: number, hz: number, z: number): Rapier.ColliderDesc {
  const k = m / 3; return R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(0, 0, z).setMassProperties(m, { x: 0, y: -ballast(s), z: 0 }, { x: k * (hy * hy + hz * hz) * 0.9, y: k * (hx * hx + hz * hz), z: k * (hx * hx + hy * hy) }, { x: 0, y: 0, z: 0, w: 1 });
}
/** The boxes of a vehicle, first one with all the mass. */
export function boxes(R: typeof Rapier, s: VehicleSpec): Rapier.ColliderDesc[] {
  const hx = s.w / 2, hy = s.h / 2, hz = s.l / 2, dull = (d: Rapier.ColliderDesc) => d.setFriction(SCRAPING).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.1);
  if (articulated(s.type)) return [dull(body(R, s, s.mass * 0.68, hx, hy, (s.l - CAB) / 2 + 0.3, CAB / 2 - 0.3))];
  if (!low(s)) return [dull(body(R, s, s.mass, hx, hy, hz, 0))];
  const base = body(R, s, s.mass, hx, hy * 0.6, hz, 0); base.setTranslation(0, -hy * 0.4, 0).setMassProperties(s.mass, { x: 0, y: hy * 0.4 - ballast(s), z: 0 }, { x: s.mass / 3 * (hy * hy + hz * hz) * 0.9, y: s.mass / 3 * (hx * hx + hz * hz), z: s.mass / 3 * (hx * hx + hy * hy) }, { x: 0, y: 0, z: 0, w: 1 });
  return [dull(base), dull(R.ColliderDesc.cuboid(hx * 0.8, hy * 0.4, hz * 0.52).setTranslation(0, hy * 0.6, hz * 0.08).setMass(0))];
}
/** Something heavy came down on it. */
export function flatten(b: Body, by: number): void {
  const s = b.spec; if (!s || !b.rb || b.squash <= 0.36) return; b.squash = Math.max(0.35, b.squash - by); b.hy = s.h / 2 * b.squash; const hy = b.hy, two = low(s), n = b.rb.numColliders();
  for (let k = 0; k < n; k++) { const c = b.rb.collider(k), e = c.halfExtents()!; e.y = two ? hy * (k ? 0.4 : 0.6) : hy; c.setHalfExtents(e); if (two) c.setTranslationWrtParent({ x: 0, y: k ? hy * 0.6 : -hy * 0.4, z: k ? s.l * 0.04 : 0 }); }
}

/**
 * One tick of rubber. `b.vel` and `b.w*` are what the engine left; what the tyres add goes back in. lock: 0 = rolls, 1 = all wheels locked.
 * Each axle resists sliding sideways up to its grip; past that it slides, and slides more easily: that is how a car spins.
 */
export function tyres(b: Body, lock: number, brake: number, G: GridDef, town: boolean, t: { x: number; y: number; z: number }): void {
  const rb = b.rb!, s = b.spec!, q = b.quat, v = b.vel, on = b.load > 0.35 && 1 - 2 * (q[0] * q[0] + q[2] * q[2]) > 0.72;
  if (on !== b.grip) { b.grip = on; for (let k = rb.numColliders() - 1; k >= 0; k--) rb.collider(k).setFriction(on ? ROLLING : SCRAPING); }
  if (!on) return;
  let fx = -2 * (q[0] * q[2] + q[3] * q[1]), fz = 2 * (q[0] * q[0] + q[1] * q[1]) - 1; const l = Math.sqrt(fx * fx + fz * fz); fx /= l; fz /= l;
  const rx = -fz, rz = fx, vf = v[0] * fx + v[2] * fz, vs = v[0] * rx + v[2] * rz, w = b.wy, a = s.l * 0.3, k2 = (s.l * s.l + s.w * s.w) / 12, g = GRAVITY * SIM_DT * Math.min(1.2, b.load);
  if (Math.abs(vf) + Math.abs(vs) + Math.abs(w) < 0.02) return; const slip = (side: number): number => { // what one axle does about sliding sideways
    const all = Math.sqrt(vf * vf * lock + side * side), most = (Math.abs(side) > 2.4 || lock > 0.5 ? SLIDE : GRIP) * g; return all < most ? -side : -side / all * most; };
  const front = slip(vs - a * w) * (b.lost & 3 ? 0.55 : 1), back = slip(vs + a * w) * (b.lost & 12 ? 0.55 : 1), speed = Math.sqrt(vf * vf + vs * vs) + 1e-6;
  const along = lock > 0.5 ? -vf * Math.min(1, SLIDE * g / speed) : clamp(-vf, -brake * SIM_DT, brake * SIM_DT), across = (front + back) / 2, turn = a * (back - front) / (2 * k2);
  let ax = 0, az = 0, up = 0;
  if (town && Math.abs(vs) + Math.abs(vf) > 5) { // over a kerb: forwards it hops, sideways it trips
    const P = G.pitch, d = (p: number, o: number) => Math.abs(p - o - Math.round((p - o) / P) * P), x = d(b.pos[0], G.x0), z = d(b.pos[2], G.z0), x0 = d(b.prev[0], G.x0), z0 = d(b.prev[2], G.z0);
    if ((x > KERB !== x0 > KERB && z > KERB) || (z > KERB !== z0 > KERB && x > KERB)) { const hop = Math.min(1, Math.abs(vs) / 9); up = 0.5 + 0.05 * Math.abs(vf) + 1.4 * hop; if (hop > 0.6) { const roll = vs * (s.h * 0.4) * 0.62 / ((s.w * s.w + s.h * s.h) / 12) * 0.7; ax = fx * roll; az = fz * roll; } }
  }
  const dx = fx * along + rx * across, dz = fz * along + rz * across; v[0] += dx; v[1] += up; v[2] += dz; b.lx += dx; b.ly += up; b.lz += dz; b.wx += ax; b.wy += turn; b.wz += az;
  t.x = v[0]; t.y = v[1]; t.z = v[2]; rb.setLinvel(t, false); t.x = b.wx; t.y = b.wy; t.z = b.wz; rb.setAngvel(t, false);
}

const N = [0, 0, 0], P = [0, 0, 0], W = [0, 0, 0];
function local(q: readonly number[], x: number, y: number, z: number, o: number[]): void { // world -> body
  const a = -q[0], b = -q[1], c = -q[2], w = q[3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); o[0] = x + w * tx + b * tz - c * ty; o[1] = y + w * ty + c * tx - a * tz; o[2] = z + w * tz + a * ty - b * tx;
}
/**
 * It has just changed its speed by (dx, dy, dz) in no time: something hit it, and the way it began to turn says where. Leaves a dent there and takes off whatever was in the way. soft: how much of the blow the metal had to swallow.
 */
export function blow(b: Body, dx: number, dy: number, dz: number, dv: number, soft: number, rng: Rng): void {
  const s = b.spec, l = Math.sqrt(dx * dx + dy * dy + dz * dz); if (!s || dv < 2 || l < 1e-6) return; const hx = s.w / 2, hy = s.h / 2, hz = s.l / 2; local(b.quat, dx / l, dy / l, dz / l, N); local(b.quat, b.wx - b.ox, b.wy - b.oy, b.wz - b.oz, W);
  // angular impulse per tonne, then the arm it needs
  const tx = W[0] * (s.h * s.h + s.l * s.l) / 12, ty = W[1] * (s.w * s.w + s.l * s.l) / 12, tz = W[2] * (s.w * s.w + s.h * s.h) / 12; P[0] = clamp((N[1] * tz - N[2] * ty) / dv, -hx, hx); P[1] = clamp((N[2] * tx - N[0] * tz) / dv, -hy, hy); P[2] = clamp((N[0] * ty - N[1] * tx) / dv, -hz, hz);
  let far = 1e9; const H = [hx, hy, hz]; for (let k = 0; k < 3; k++) if (Math.abs(N[k]) > 0.02) far = Math.min(far, ((N[k] < 0 ? H[k] : -H[k]) - P[k]) / -N[k]); for (let k = 0; k < 3; k++) P[k] = clamp(P[k] - N[k] * far, -H[k], H[k]);
  const end = Math.abs(N[2]) > 0.6, under = N[1] > 0.75, depth = Math.min(end ? 0.95 : 0.5, 0.036 * (dv - 1.5) * soft * (0.8 + 0.4 * rng.next())); if (under && dv < 9) return;
  if (depth > 0.05) dent(b.dents, { x: P[0], y: P[1], z: P[2], nx: N[0], ny: N[1], nz: N[2], depth });
  const nose = P[2] < -hz * 0.45, tail = P[2] > hz * 0.45; let off = 0;
  if (nose && dv > 4) off |= PART.front; if (nose && dv > 9 && rng.next() < 0.6) off |= PART.bonnet; if (tail && dv > 4) off |= PART.rear; if (tail && dv > 10 && rng.next() < 0.5) off |= PART.boot;
  if (!end && dv > 7 && Math.abs(P[2]) < hz * 0.6 && rng.next() < 0.5) off |= P[0] < 0 ? PART.left : PART.right;
  if (dv > 11 && (nose || tail) && P[1] < 0.2 && rng.next() < 0.45) off |= PART.wheel << ((tail ? 2 : 0) + (P[0] > 0 ? 1 : 0));
  b.lost |= off;
}
/** At most four; a blow next to an old one makes that one deeper, a deep one elsewhere takes the place of the shallowest. */
export function dent(all: Dent[], d: Dent): void {
  let least = 0; for (let k = 0; k < all.length; k++) { const o = all[k], x = o.x - d.x, y = o.y - d.y, z = o.z - d.z; if (x * x + y * y + z * z < 0.8 && o.nx * d.nx + o.ny * d.ny + o.nz * d.nz > 0.5) { if (d.depth > o.depth) { o.nx = d.nx; o.ny = d.ny; o.nz = d.nz; } o.depth = Math.min(1, Math.sqrt(o.depth * o.depth + d.depth * d.depth)); return; } if (o.depth < all[least].depth) least = k; }
  if (all.length < 4) all.push(d); else if (all[least].depth < d.depth) Object.assign(all[least], d);
}
/** An explosion in or next to it: everything that opens is open now. */
export function strip(b: Body, rng: Rng, chance: number): void { for (const p of [PART.bonnet, PART.boot, PART.left, PART.right, PART.front, PART.rear, PART.wheel, PART.wheel << 1, PART.wheel << 2, PART.wheel << 3]) if (rng.next() < (p < 16 ? chance * 0.4 : chance)) b.lost |= p; }

/** Angle between tractor and trailer, + = nose to the left. */
export function bendOf(b: Body, c: { x: number; y: number; z: number; w: number }): number {
  const q = b.quat, y = q[3] * c.y - q[1] * c.w - q[2] * c.x + q[0] * c.z, w = q[3] * c.w + q[0] * c.x + q[1] * c.y + q[2] * c.z; return 2 * datan2(w < 0 ? -y : y, Math.abs(w));
}
