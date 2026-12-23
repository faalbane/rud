/** Per-structure facade parameters, packed into a float texture the cell shader reads (one row per structure). */
import * as THREE from 'three';
import type { CityLayout, Material, StructStyle, StructureDef, Vec3 } from '../../types.ts';
import { hash2 } from '../../sim/rng.ts';

export const STYLE_ID: Record<StructStyle, number> = {
  glass: 0, concrete: 1, brick: 2, deco: 3, brutalist: 4, retail: 5, warehouse: 6, parking: 7, stadium: 8, deck: 9, tank: 10, container: 11, billboard: 12, canopy: 13, house: 14, crane: 15, ship: 16, greenhouse: 17, cooling: 18, dome: 19, silo: 20,
};
/** How a cell breaks, as the shaders count it. */
export const MAT_ID: Record<Material, number> = { steel: 0, fuel: 0, glass: 1, concrete: 2, asphalt: 2, dough: 2, brick: 3, wood: 4 };
export const TEXELS = 14;
/** Seconds value meaning "power never failed". */
export const NEVER = 1e9;

export const isTransformer = (s: StructureDef): boolean => s.style === 'canopy' && s.nx === 1;
export const isColumn = (s: StructureDef): boolean => s.style === 'crane' && s.nz === 1;
/** A brick stack: one cell per level, much taller than wide. */
export const isStack = (s: StructureDef): boolean => s.style === 'brick' && s.nx === 1 && s.nz === 1 && s.ny > 3;
/** Round concrete and steel things made of curved shells (structPlant.ts). */
export const isShell = (s: StructureDef): boolean => s.style === 'cooling' || s.style === 'dome' || s.style === 'silo' || isStack(s);
/** Structures whose cells are not drawn as boxes: the kit draws them. */
export const kitOnly = (s: StructureDef): boolean => s.style === 'crane' || s.style === 'tank' || isShell(s) || isTransformer(s);
/** The TNT factory and its sheds. */
export const isExplosives = (s: StructureDef): boolean => s.explosive?.kind === 'tnt';
/** Cosmetic variant of a facade family. */
export function variant(s: StructureDef): number {
  const r = hash2(s.seed, 5);
  if (s.name === 'AI Startup HQ') return 1; if (s.name === 'Management Consultants') return 3; if (s.name === 'Crypto Exchange') return 0; if (s.name === 'Luxury Condos (all vacant)') return 1; if (s.name === 'Data Center') return 1; if (s.name === 'Turbine Hall') return 2; if (isExplosives(s)) return 1;
  switch (s.style) {
    case 'glass': return Math.floor(r * 4);
    case 'concrete': return s.ny < 4 ? (r < 0.5 ? 2 : 1) : Math.floor(r * 3);
    case 'brick': return r < 0.6 ? 0 : 1;
    default: return 0;
  }
}
export const helipad = (s: StructureDef): boolean => s.ny >= 12 && s.nx >= 4 && s.nz >= 4 && s.style !== 'deco' && !s.mask && !s.hero;

/** Distance and height of whatever stands across the street on each side (+x, -x, +z, -z), so reflections show the right neighbours. */
function neighbours(s: StructureDef, all: readonly StructureDef[]): { d: number[]; h: number[] } {
  const d = [260, 260, 260, 260], h = [0, 0, 0, 0], hw = (s.nx * s.sx) / 2, hd = (s.nz * s.sz) / 2;
  for (const o of all) {
    if (o === s || o.style === 'deck' || o.style === 'canopy') continue;
    const ow = (o.nx * o.sx) / 2, od = (o.nz * o.sz) / 2, top = o.y + o.ny * o.sy, dx = o.x - s.x, dz = o.z - s.z;
    const put = (i: number, gap: number, overlap: number) => { if (gap > 1 && overlap > 4 && gap < 260 && top / (gap + 20) > h[i] / (d[i] + 20)) { d[i] = gap; h[i] = top; } };
    const oz = Math.min(dz + od, hd) - Math.max(dz - od, -hd), ox = Math.min(dx + ow, hw) - Math.max(dx - ow, -hw);
    put(0, dx - ow - hw, oz); put(1, -dx - ow - hw, oz); put(2, dz - od - hd, ox); put(3, -dz - od - hd, ox);
  }
  return { d: d.map((v) => Math.max(v, 9)), h };
}

export function makeStructTexture(layout: CityLayout): THREE.DataTexture {
  const n = layout.structures.length, a = new Float32Array(n * TEXELS * 4);
  const stadium = layout.structures.filter((s) => s.style === 'stadium');
  let cx = 0, cz = 0; for (const s of stadium) { cx += s.x / stadium.length; cz += s.z / stadium.length; }
  const lerp3 = (p: Vec3, q: Vec3, t: number): Vec3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  for (const s of layout.structures) {
    const o = s.id * TEXELS * 4, v = variant(s), R = (k: number) => hash2(s.seed, k), set = (t: number, x: number, y: number, z: number, w: number) => { a[o + t * 4] = x; a[o + t * 4 + 1] = y; a[o + t * 4 + 2] = z; a[o + t * 4 + 3] = w; };
    let bays: [number, number] = [2, 2], floors = 2, ground = 0, win: number[] = [0.5, 0.9, 0.5, 0.25], mull: number[] = [2, 0, 0.06, 0], light: number[] = [0.05, 0, 1, 0], coat: Vec3 = [0.3, 0.34, 0.38], fin = 0.1, accent: Vec3 = [0.1, 0.1, 0.11], vv = v;
    const fh = s.sy / 2;
    switch (s.style) {
      case 'glass': {
        bays = [Math.max(3, Math.round(s.sz / 1.5)), Math.max(3, Math.round(s.sx / 1.5))]; ground = s.ny > 3 ? s.sy : fh; win = [0, [0.95, 0.75, 1.35, 0.7][v], 0, 0];
        mull = [0, 0, [0.06, 0.14, 0.05, 0.055][v], 3]; fin = [0.1, 0.42, 0.08, 0.08][v]; accent = [[0.16, 0.17, 0.18], [0.46, 0.47, 0.48], R(3) < 0.5 ? [0.52, 0.52, 0.51] : [0.23, 0.18, 0.13], [0.72, 0.72, 0.70]][v] as Vec3;
        coat = lerp3(s.tint, [0.3, 0.36, 0.42], 0.35); light = [[0.36, 0.28, 0.24, 0.34][v], 0, 0.95, 2]; break;
      }
      case 'concrete': case 'brutalist': case 'ship': {
        ground = s.ny > 2 && s.style !== 'ship' ? (v === 1 ? fh : s.sy) : 0; const resi = v === 1; light = [0.06, resi ? 1 : 0, resi ? 1.05 : 0.95, ground ? (R(9) < 0.5 && !resi ? 1 : 2) : 0];
        if (v === 0) { bays = [2, 2]; win = [0.28, 0.45, 0.4, 0.5]; mull = [2, 0, 0.06, 0]; accent = [0.06, 0.065, 0.07]; } else if (v === 1) { bays = [2, 2]; win = [0.5, 0.12, 0.75, 0.3]; mull = [3, 0, 0.05, 7]; accent = [0.10, 0.10, 0.10]; } else { bays = [3, 3]; win = [0.52, 0.85, 0.6, 0.28]; mull = [2, 0, 0.05, 0]; accent = [0.32, 0.31, 0.29]; }
        if (s.style === 'brutalist') { bays = [2, 2]; win = [0.42, 1.25, 0.75, 1.05]; mull = [3, 0, 0.07, 6]; accent = [0.05, 0.045, 0.04]; light = [0.06, 0, 0.9, 2]; ground = s.sy; vv = 0; }
        if (s.style === 'ship') { bays = [3, 3]; win = [0.7, 1.1, 0.95, 0.06]; mull = [0, 0, 0.09, 3]; light = [0.06, 1, 1.5, 0]; vv = 0; }
        break;
      }
      case 'brick': ground = R(8) < 0.7 ? Math.min(s.sy, 4.4) : fh; light = [0.05, 1, 1, R(8) < 0.7 ? 1 : 2]; if (isExplosives(s)) { ground = 0; light = [0.05, 1, 1.5, 0]; floors = 1; } coat = [0.3, 0.32, 0.34];
        if (v === 0) { bays = [3, 3]; win = [0.66, 0.8, 0.72, 0.22]; mull = [0, 0.52, 0.065, 1]; accent = R(4) < 0.5 ? [0.70, 0.68, 0.62] : [0.06, 0.09, 0.08]; } else { bays = [2, 2]; win = [0.42, 0.75, 0.5, 0.3]; mull = [4, 3, 0.05, 1]; accent = [0.04, 0.045, 0.045]; }
        if (isExplosives(s)) { win = [1.05, 2.3, 1.5, 0.3]; mull = [5, 7, 0.07, 1]; } break;
      case 'deco': bays = [3, 3]; ground = s.sy; win = [0.62, 1.15, 0.35, 0.42]; mull = [2, 0.5, 0.05, 2]; light = [0.06, 0, 1.0, 2]; accent = [0.13, 0.10, 0.07]; break;
      case 'retail': bays = [2, 2]; ground = Math.min(4.3, s.sy * 0.62); win = [0.7, 1.2, 1.0, 0.2]; mull = [2, 0, 0.06, 7]; light = [0.05, 0, 0.9, 1]; accent = R(4) < 0.4 ? [0.10, 0.10, 0.11] : lerp3(s.tint, [0.5, 0.42, 0.33], 0.6); if (s.name === 'Supercar Dealership') { light[3] = 4; accent = [0.5, 0.5, 0.5]; } break;
      case 'warehouse': floors = 1; light = [0.05, 0, 0.8, 3]; accent = v === 1 ? [0.10, 0.30, 0.55] : v === 2 ? [0.62, 0.50, 0.06] : R(4) < 0.5 ? [0.62, 0.30, 0.05] : [0.12, 0.22, 0.34]; break;
      case 'house': floors = 1; bays = [2, 2]; win = [0.85, 0.95, 0.75, 0.08]; mull = [2, 0.5, 0.05, 5]; light = [0.05, 1, 1.15, 0]; break;
      case 'parking': floors = 2; vv = Math.floor(R(3) * 2); break;
      case 'stadium': floors = 1; break; case 'deck': floors = 1; break;
      default: break;
    }
    if (helipad(s)) vv += 16;
    set(0, s.x, s.y, s.z, s.yaw); set(1, s.nx, s.ny, s.nz, STYLE_ID[s.style]); set(2, s.sx, s.sy, s.sz, R(1) * 97); set(3, s.tint[0], s.tint[1], s.tint[2], NEVER);
    set(4, bays[0], bays[1], floors, ground); set(5, win[0], win[1], win[2], win[3]); set(6, mull[0], mull[1], mull[2], mull[3]); set(7, light[0], light[1], light[2], light[3]); set(8, coat[0], coat[1], coat[2], fin); set(9, accent[0], accent[1], accent[2], vv);
    const nb = neighbours(s, layout.structures); set(10, nb.d[0], nb.d[1], nb.d[2], nb.d[3]); set(11, nb.h[0], nb.h[1], nb.h[2], nb.h[3]);
    if (s.style === 'deco' || (s.hero && (s.style === 'concrete' || s.style === 'brutalist'))) { // architectural uplighting at the foot of every setback
      const tiers: number[] = []; for (let iy = 1; iy < s.ny; iy++) { let lo = 0, hi = 0; for (let k = 0; k < s.nx * s.nz; k++) { lo += s.mask ? s.mask[k + s.nx * s.nz * (iy - 1)] : 1; hi += s.mask ? s.mask[k + s.nx * s.nz * iy] : 1; } if (hi < lo) tiers.push(iy * s.sy); }
      set(12, s.ny > 2 ? s.sy : 0, tiers[0] ?? 1e5, tiers[1] ?? 1e5, s.hero ? 0.85 : 0.5);
    } else set(12, 1e5, 1e5, 1e5, 0);
    set(13, s.cell0, MAT_ID[s.mat], 0, 0); // z: some cell has gone, faces are drawn one by one · w: some cell is hurt
    if (s.style === 'stadium') { // share corners with the neighbouring wedge so the ring closes
      const i = stadium.indexOf(s), N = stadium.length, c = Math.cos(s.yaw), n2 = Math.sin(s.yaw), P = (sideA: number, out: number) => {
        const t = ((i + sideA) / N) * Math.PI * 2, wx = cx + (70 + out) * Math.cos(t) - s.x, wz = cz + (58 + out) * Math.sin(t) - s.z; return [wx * c - wz * n2, wx * n2 + wz * c];
      };
      const l0 = P(0.5, -8), r0 = P(-0.5, -8), l1 = P(0.5, 8), r1 = P(-0.5, 8); // local -x side is the next wedge
      set(4, l0[0], l0[1], r0[0], r0[1]); set(5, l1[0], l1[1], r1[0], r1[1]);
    }
  }
  const t = new THREE.DataTexture(a, TEXELS, n, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
  return t;
}
