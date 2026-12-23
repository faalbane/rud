/** Where on the screen the places, the ring ship and the Moon are, for the signs the HUD puts there. */
import * as THREE from 'three';
import { GLOBE } from '../../config.ts';
import type { PinView } from '../../contracts.ts';
import type { SpaceLayout, Vec3 } from '../../types.ts';
import type { FrameCtx } from '../module.ts';
import type { Eye } from './eye.ts';
import { dot } from './geo.ts';
import { SPOTS } from './places.ts';

const v = new THREE.Vector3(), m = new THREE.Matrix4(), pool: PinView[] = [], RAD = 180 / Math.PI, INSET = 0.05, at: Vec3 = [0, 0, 0];
function put(out: PinView[], kind: PinView['kind'], place: number, f: FrameCtx, w: number, h: number, seen: boolean, angle: number, bearing: number): void { // v = position in the level frame, or a direction far away
  const i = out.length, p = (pool[i] ??= { kind, place, x: 0, y: 0, visible: false, angle: 0, bearing: 0 }), e = v.applyMatrix4(m), front = e.z < -1e-3, t = Math.tan(f.camera.fov * Math.PI / 360), z = Math.max(Math.abs(e.z), 1e-3); let x = e.x / (z * t * (w / h)), y = e.y / (z * t);
  const on = seen && front && Math.abs(x) < 1 && Math.abs(y) < 1; if (!on) { if (!front && Math.abs(x) + Math.abs(y) < 1e-3) y = -1; const k = (1 - 2 * INSET) / Math.max(Math.abs(x), Math.abs(y), 1e-4); if (!front || k < 1 || !seen) { x *= k; y *= k; } }
  p.kind = kind; p.place = place; p.x = (x * 0.5 + 0.5) * w; p.y = (0.5 - y * 0.5) * h; p.visible = on; p.angle = angle; p.bearing = bearing; out.push(p);
}
/** Everything with a sign: places (the top of their beam of light), The Endurable while it flies free, the Moon. */
export function pins(f: FrameCtx, eye: Eye, space: SpaceLayout, w: number, h: number, out: PinView[]): PinView[] {
  const g = f.sim.globe; if (!g) return out; m.copy(f.camera.matrixWorld).invert(); const R = GLOBE.R, U = g.up, A = g.ahead, right: Vec3 = [A[1] * U[2] - A[2] * U[1], A[2] * U[0] - A[0] * U[2], A[0] * U[1] - A[1] * U[0]], side = (d: Vec3): number => Math.atan2(dot(d, right), dot(d, A));
  for (const s of SPOTS) { const u = s.basis.u, k = R + (g.lock?.place === s.n ? 330 : 220); at[0] = u[0] * k; at[1] = u[1] * k; at[2] = u[2] * k; eye.level(at, v, eye.seen); put(out, 'place', s.n, f, w, h, eye.above(at, eye.seen), Math.acos(Math.min(1, dot(u, U))) * RAD, side(u)); }
  const ring = (g as { ring?: { at: Vec3 } | null }).ring; if (ring && !f.sim.docked) { eye.level(ring.at, v); const d: Vec3 = [ring.at[0] - g.at[0], ring.at[1] - g.at[1], ring.at[2] - g.at[2]], l = Math.sqrt(dot(d, d)) || 1; put(out, 'ring', 0, f, w, h, eye.above(ring.at), Math.acos(Math.max(-1, Math.min(1, dot(d, A) / l))) * RAD, side(d)); }
  const M = space.moon; eye.toWorld(M, v).multiplyScalar(1e6).add(f.camera.position); put(out, 'moon', 0, f, w, h, Math.asin(Math.max(-1, Math.min(1, dot(M, eye.up)))) > -Math.acos(1 / (1 + eye.e)), Math.acos(Math.max(-1, Math.min(1, dot(M, A)))) * RAD, side(M)); return out;
}
