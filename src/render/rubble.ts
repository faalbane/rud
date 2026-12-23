/** What lies where buildings stood, for everybody who does not draw it: smoke, fires, the lens. The buildings hand it in; the simulation knows nothing of it. */
interface Plot { readonly b: { readonly cos: number; readonly sin: number; readonly s: { readonly x: number; readonly z: number; readonly nx: number; readonly nz: number; readonly sx: number; readonly sz: number } }; readonly high: number; /** Floors, roofs and pieces of the facade that lie on the mound: x, z (axes of the building), radius, highest edge, column. */ readonly plates: readonly number[]; /** The columns: how deep what lies there has sunk, to make room for the lens. */ readonly lying: readonly { readonly down: number }[] }
interface Field { height(x: number, z: number, soon?: boolean): number; readonly all: ReadonlyMap<number, Plot> }
let field: Field | null = null;
export const setRubble = (f: Field | null): void => { field = f; };
let ahead: '' | 'mound' | 'all' = '';
/** A mound swells for a second, to a height that is known from the first moment on. Whoever looks for a place for the lens asks for that one, and says foresee('') when he is done. mound: without the slabs on it, for the crash camera: they make room for it (ruin.ts). all: as it will lie there in the end. */
export const foresee = (what: '' | 'mound' | 'all'): void => { ahead = what; };
/** Metres of rubble over the ground at this place of the world, 0 = none. */
export const rubbleAt = (x: number, z: number): number => (field?.all.size ? field.height(x, z, !!ahead) : 0);
/** Metres by which the small slabs, beams and stairs lying on a mound stick out of it. */
const LYING = 0.7;
/** The highest edge of the large pieces over this place. */
function plate(p: Plot, x: number, z: number): number {
  const { b: { s, cos, sin }, plates: P } = p, dx = x - s.x, dz = z - s.z, X = dx * cos - dz * sin, Z = dx * sin + dz * cos; let top = 0; if (ahead === 'mound') return 0;
  for (let i = 0; i < P.length; i += 5) if (P[i + 3] > top && (P[i] - X) ** 2 + (P[i + 1] - Z) ** 2 < P[i + 2] ** 2) top = Math.max(top, P[i + 3] - (ahead ? 0 : p.lying[P[i + 4]].down));
  return top;
}
/** The same as rubbleAt with everything that lies on it: whoever stands there with a lens wants to be above that. */
export function rubbleTop(x: number, z: number): number {
  if (!field?.all.size) return 0; const h = field.height(x, z, !!ahead); let top = h > 0.5 ? h + LYING * 0.5 : h;
  for (const p of field.all.values()) { const { s } = p.b, R = Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + 9; if ((s.x - x) ** 2 + (s.z - z) ** 2 < R * R) top = Math.max(top, plate(p, x, z)); }
  return top;
}
/** All large pieces in the world, for the harness: calls with x, z, radius, top. */
export function eachPlate(f: (x: number, z: number, r: number, top: number) => void): void {
  if (field) for (const { b: { s, cos, sin }, plates: P, lying } of field.all.values()) for (let i = 0; i < P.length; i += 5) f(s.x + P[i] * cos + P[i + 1] * sin, s.z - P[i] * sin + P[i + 1] * cos, P[i + 2], P[i + 3] - lying[P[i + 4]].down);
}
/** Share of a segment that is clear of it. Both ends may stick in it: whoever lies in the furrow he has ploughed is seen from above, not across its edge. */
export function overRubble(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  if (!field?.all.size || Math.min(ay, by) > 10) return 1; const wx = bx - ax, wy = by - ay, wz = bz - az, l = Math.hypot(wx, wz); if (l < 6) return 1; let best = 1;
  for (const p of field.all.values()) {
    const { b: { s }, high } = p; if (Math.min(ay, by) > high + 2.5) continue; const R = Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + 6, ex = s.x - ax, ez = s.z - az, u = (ex * wx + ez * wz) / (l * l), d2 = (ex - wx * u) ** 2 + (ez - wz * u) ** 2; if (d2 > R * R) continue;
    const half = Math.sqrt(R * R - d2) / l, t1 = Math.min(best, u + half, 1 - 1.8 / l), dt = 2.2 / l; for (let t = Math.max(u - half, 1.5 / l); t < t1; t += dt) { const x = ax + wx * t, z = az + wz * t, y = ay + wy * t, h = field.height(x, z, !!ahead); if (h > 0.5 && (y < h + LYING || y < plate(p, x, z))) { best = t; break; } }
  }
  return best;
}
