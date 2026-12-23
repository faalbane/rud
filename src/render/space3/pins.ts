/** Where on the screen the places, the ring ship and the Moon are, for the signs the HUD puts there. */
import * as THREE from 'three';
import { GLOBE } from '../../config.ts';
import type { PinView } from '../../contracts.ts';
import type { SpaceLayout, Vec3 } from '../../types.ts';
import { landingAt, landsOn } from '../../landing.ts';
import type { FrameCtx } from '../module.ts';
import type { Eye } from './eye.ts';
import { dot, smooth } from './geo.ts';
import { SPOTS } from './places.ts';

const v = new THREE.Vector3(), up = new THREE.Vector3(), m = new THREE.Matrix4(), pool: PinView[] = [], RAD = 180 / Math.PI, INSET = 0.05, at: Vec3 = [0, 0, 0], end: Vec3 = [0, 0, 0], KM = Math.PI / 180 * GLOBE.R * GLOBE.REAL / 1000;
/** v = position in the level frame, or a direction far away. seen: not hidden by the Earth. dip: how far the horizon lies below the horizontal, for what stands on the ground. */
function put(out: PinView[], kind: PinView['kind'], place: number, f: FrameCtx, w: number, h: number, seen: boolean, angle: number, bearing: number, km: number, dip = -1): void {
  const i = out.length, p = (pool[i] ??= { kind, place, x: 0, y: 0, visible: false, limb: false, dir: 0, angle: 0, bearing: 0, km: 0, flat: 1 }), c = f.camera, t = Math.tan(c.fov * Math.PI / 360), a = w / h, side = Math.abs(bearing); let limb = false;
  if (!seen && dip >= 0 && side < 1.2) { // over the horizon, straight ahead: it stands on the edge of the world
    const o = c.position, x = v.x - o.x, z = v.z - o.z, l = Math.hypot(x, z) || 1, k = Math.cos(dip) / l; v.set(x * k, -Math.sin(dip), z * k).multiplyScalar(1e5).add(o); limb = true;
  }
  const e = v.applyMatrix4(m), front = e.z < -1e-3, z = Math.max(Math.abs(e.z), 1e-3), k = 1 - 2 * INSET; let x = e.x / (z * t * a), y = e.y / (z * t), dir = -Math.PI / 2; const on = front && Math.abs(x) < 1 && Math.abs(y) < 1 && (seen || limb); limb &&= on;
  if (!on) {
    if (front && Math.abs(x) < 1 && side < 1.4) { x = Math.max(-k, Math.min(k, x)); if (y < 0) dir = Math.PI / 2; y = y > 0 ? k : -k; } // above or below the picture
    else { const back = smooth(1.9, 3.1, side) * 0.9; x = bearing > 0 ? k : -k; y = 0.34 - 0.62 * smooth(0.6, 3.1, side); dir = bearing > 0 ? back : Math.PI - back; }
  }
  p.kind = kind; p.place = place; p.x = (x * 0.5 + 0.5) * w; p.y = (0.5 - y * 0.5) * h; p.visible = on && !limb; p.limb = limb; p.dir = dir; p.angle = angle; p.bearing = bearing; p.km = km; out.push(p);
}
/** Everything with a sign: places (the top of their beam of light), The Endurable while it flies free, the Moon, and with an empty tank the end of the fall. */
export function pins(f: FrameCtx, eye: Eye, space: SpaceLayout, W: number, h: number, out: PinView[]): PinView[] {
  const g = f.sim.globe; if (!g) return out; m.copy(f.camera.matrixWorld).invert(); const R = GLOBE.R, U = g.up, A = g.ahead, right: Vec3 = [A[1] * U[2] - A[2] * U[1], A[2] * U[0] - A[0] * U[2], A[0] * U[1] - A[1] * U[0]], side = (d: Vec3): number => Math.atan2(dot(d, right), dot(d, A)), dip = Math.acos(1 / (1 + eye.e)), p = f.sim.rocket.pos, [qx, qy, qz, qw] = f.sim.rocket.quat;
  /** Degrees between where the nose points and a direction in the level frame: what the simulation asks for before it docks or lets go for the Moon. */ const off = (x: number, y: number, z: number): number => Math.acos(Math.max(-1, Math.min(1, (-2 * (qx * qz + qw * qy) * x - 2 * (qy * qz - qw * qx) * y + (2 * (qx * qx + qy * qy) - 1) * z) / (Math.hypot(x, y, z) || 1)))) * RAD;
  for (const s of SPOTS) { const u = s.basis.u, k = R + (g.lock?.place === s.n ? 330 : 220), a = Math.acos(Math.min(1, dot(u, U))) * RAD; at[0] = u[0] * k; at[1] = u[1] * k; at[2] = u[2] * k; eye.level(at, v, eye.seen); put(out, 'place', s.n, f, W, h, eye.above(at, eye.seen), a, side(u), a * KM, dip); }
  const ring = (g as { ring?: { at: Vec3 } | null }).ring; if (ring && !f.sim.docked) { eye.level(ring.at, v); const d: Vec3 = [ring.at[0] - g.at[0], ring.at[1] - g.at[1], ring.at[2] - g.at[2]], l = Math.sqrt(dot(d, d)) || 1; put(out, 'ring', 0, f, W, h, eye.above(ring.at), off(v.x - p[0], v.y - p[1], v.z - p[2]), side(d), l * GLOBE.REAL / 1000); }
  if (g.falling && !g.lock?.reach) { // out of fuel, and nothing in the way: this is where
    const n = landingAt(f.sim, end); for (let i = 0; i < 3; i++) at[i] = n[i] * (R + 8); eye.level(at, v, eye.seen); const o = f.camera.position, x = v.x - o.x, y = v.y - o.y, z = v.z - o.z, l = Math.hypot(x, y, z) || 1;
    eye.toWorld(n, up, eye.seen); const flat = Math.max(0.06, -(x * up.x + y * up.y + z * up.z) / l); put(out, 'fall', landsOn(f.sim), f, W, h, eye.above(at, eye.seen), g.range, 0, g.range * KM, dip); out[out.length - 1].flat = flat;
  }
  const M = space.moon; eye.toWorld(M, v); const aim = off(v.x, v.y, v.z); v.multiplyScalar(1e6).add(f.camera.position); put(out, 'moon', 0, f, W, h, Math.asin(Math.max(-1, Math.min(1, dot(M, eye.up)))) > -dip, aim, side(M), 384_400); return out;
}
