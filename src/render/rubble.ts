/** What lies where buildings stood, for everybody who does not draw it: smoke, fires, the lens. The buildings hand it in; the simulation knows nothing of it. */
interface Plot { readonly b: { readonly s: { readonly x: number; readonly z: number; readonly nx: number; readonly nz: number; readonly sx: number; readonly sz: number } }; readonly high: number }
interface Field { height(x: number, z: number): number; readonly all: ReadonlyMap<number, Plot> }
let field: Field | null = null;
export const setRubble = (f: Field | null): void => { field = f; };
/** Metres of rubble over the ground at this place of the world, 0 = none. */
export const rubbleAt = (x: number, z: number): number => (field?.all.size ? field.height(x, z) : 0);
/** Metres by which the slabs, beams and stairs lying on a mound stick out of it. */
const LYING = 0.7;
/** Share of a segment that is clear of it. Both ends may stick in it: whoever lies in the furrow he has ploughed is seen from above, not across its edge. */
export function overRubble(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  if (!field?.all.size || Math.min(ay, by) > 9) return 1; const wx = bx - ax, wy = by - ay, wz = bz - az, l = Math.hypot(wx, wz); if (l < 6) return 1; let best = 1;
  for (const { b: { s }, high } of field.all.values()) {
    if (Math.min(ay, by) > high + 0.8) continue; const R = Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + 6, ex = s.x - ax, ez = s.z - az, u = (ex * wx + ez * wz) / (l * l), d2 = (ex - wx * u) ** 2 + (ez - wz * u) ** 2; if (d2 > R * R) continue;
    const half = Math.sqrt(R * R - d2) / l, t1 = Math.min(best, u + half, 1 - 1.8 / l), dt = 2.2 / l; for (let t = Math.max(u - half, 1.5 / l); t < t1; t += dt) { const h = field.height(ax + wx * t, az + wz * t); if (h > 0.5 && ay + wy * t < h + LYING) { best = t; break; } }
  }
  return best;
}
