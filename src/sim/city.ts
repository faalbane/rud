/** Where the parts of a layout are: cells of a structure, vehicles in their lanes. The towns themselves are made in places/. */
import type { CityLayout, StructureDef, Vec3, VehicleDef } from '../types.ts';
import { dcos, dsin } from './dmath.ts';

/** World-space centre of a cell. */
export function cellCenter(s: StructureDef, local: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const ix = local % s.nx, r = Math.floor(local / s.nx), iz = r % s.nz, iy = Math.floor(r / s.nz);
  const lx = (ix + 0.5 - s.nx / 2) * s.sx, lz = (iz + 0.5 - s.nz / 2) * s.sz;
  const c = dcos(s.yaw), n = dsin(s.yaw);
  out[0] = s.x + lx * c + lz * n;
  out[1] = s.y + (iy + 0.5) * s.sy;
  out[2] = s.z - lx * n + lz * c;
  return out;
}
export const cellIndex = (s: StructureDef, ix: number, iy: number, iz: number) => ix + s.nx * (iz + s.nz * iy);
/** Pose of a lane-following vehicle at time t (mode 1/2). */
export function laneX(v: VehicleDef, t: number): number {
  const span = v.hi - v.lo, base = v.axis === 0 ? v.x : v.z;
  let p = (base - v.lo + v.dir * v.speed * t) % span;
  if (p < 0) p += span;
  return v.lo + p;
}

/** Lane traffic is hidden and untouchable while it is inside an underpass. */
export function inTunnel(layout: CityLayout, v: VehicleDef, along: number): boolean {
  if (v.mode !== 1) return false;
  for (const t of layout.tunnels) if (t.axis === v.axis && Math.abs((v.axis === 0 ? v.z : v.x) - t.line) < 9 && along > t.lo && along < t.hi) return true;
  return false;
}
