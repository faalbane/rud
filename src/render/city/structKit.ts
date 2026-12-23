/** Everything bolted onto the boxes: parapets, cornices, balconies, fire escapes, signs, plant rooms, cranes, tanks, gantries. Each part belongs to a cell and lives or falls with it. */
import type * as THREE from 'three';
import type { CityLayout, StructureDef, Vec3 } from '../../types.ts';
import { cellIndex } from '../../sim/city.ts';
import { Rng } from '../../sim/rng.ts';
import { helipad, isColumn, isExplosives, isShell, isTransformer, STYLE_ID, variant } from './facadeStyles.ts';
import { FLAG, KIND } from './structMaterials.ts';
import { plant, ShellMesh } from './structPlant.ts';
import { artSign, bladeSign, ROW_SIGNS } from './structTextures.ts';

/** cyl = smooth, for tanks; pipe = eight-sided, for everything thinner than 3 m; cage = see-through boxes whose far sides show. */
export type Shape = 'box' | 'wedge' | 'cyl' | 'pipe' | 'cone' | 'cage';
export class KitArrays {
  n = 0; pos: Float32Array; scl: Float32Array; rot: Float32Array; col: Float32Array; inf: Uint32Array;
  constructor(public cap: number) { this.pos = new Float32Array(cap * 3); this.scl = new Float32Array(cap * 3); this.rot = new Float32Array(cap * 4); this.col = new Float32Array(cap * 4); this.inf = new Uint32Array(cap * 4); }
  put(x: number, y: number, z: number, sx: number, sy: number, sz: number, qx: number, qy: number, qz: number, qw: number, r: number, g: number, b: number, a: number, cell: number, kind: number, flags: number, seed: number, struct: number): number {
    if (this.n >= this.cap) this.grow();
    const i = this.n++, i3 = i * 3, i4 = i * 4; this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z; this.scl[i3] = sx; this.scl[i3 + 1] = sy; this.scl[i3 + 2] = sz;
    this.rot[i4] = qx; this.rot[i4 + 1] = qy; this.rot[i4 + 2] = qz; this.rot[i4 + 3] = qw; this.col[i4] = r; this.col[i4 + 1] = g; this.col[i4 + 2] = b; this.col[i4 + 3] = a;
    this.inf[i4] = cell; this.inf[i4 + 1] = kind; this.inf[i4 + 2] = flags; this.inf[i4 + 3] = (seed & 0xffff) | (struct << 16); return i;
  }
  private grow(): void { const o = this as unknown as Record<string, Float32Array | Uint32Array>; this.cap *= 2; for (const [k, w] of [['pos', 3], ['scl', 3], ['rot', 4], ['col', 4], ['inf', 4]] as const) { const old = o[k], next = new (old.constructor as Float32ArrayConstructor)(this.cap * w); next.set(old as Float32Array); o[k] = next; } }
}

export interface Opt { aux?: number; flags?: number; seed?: number; yaw?: number; pitch?: number; roll?: number; shape?: Shape }
/** Structure-local metres (x,z centred, y from base). */
export type Add = (x: number, y: number, z: number, w: number, h: number, d: number, kind: number, c: Vec3, o?: Opt) => void;
export type Beam = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, kind: number, c: Vec3, flags?: number) => void;
/** Face index -> outward normal (x,z) and the yaw that turns local +z outwards. */
const FACE: Record<number, { nx: number; nz: number; yaw: number }> = { 0: { nx: 1, nz: 0, yaw: Math.PI / 2 }, 1: { nx: -1, nz: 0, yaw: -Math.PI / 2 }, 4: { nx: 0, nz: 1, yaw: 0 }, 5: { nx: 0, nz: -1, yaw: Math.PI } };
const SIDES = [0, 1, 4, 5] as const;
const WARM: Vec3 = [1, 0.62, 0.3], COOL: Vec3 = [0.85, 0.94, 1], STEEL: Vec3 = [0.42, 0.43, 0.44], DARK: Vec3 = [0.07, 0.07, 0.075], RED: Vec3 = [1, 0.06, 0.03];
const mul = (c: Vec3, k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const HERO_SIGNS: Record<string, number> = { 'AI Startup HQ': 0, 'Crypto Exchange': 1, 'Management Consultants': 2, 'First National Bank of Oops': 3, 'Department of Permits': 4, 'Data Center': 5, 'Fireworks Warehouse': 6, 'Donut Diner': 7, 'Supercar Dealership': 8, 'Dying Mall': 9, 'NFT Gallery': 10, 'Gas Station': 11, 'Gas Station Sushi': 12, 'Members-Only Salad Bar': 13, 'Parking Garage': 14, 'Refinery Safety Office': 39, 'TNT Factory': 49, 'Dynamite Shed': 50, 'Turbine Hall': 52 };
const SHOP_SIGN: Record<string, string> = { 'Mattress Store': 'MATTRESSED', 'Vape Shop': 'VAPE NOOK', 'Nail Salon': 'NAILED IT', 'Third-Wave Coffee': 'COFFEE³', 'Axe Throwing Bar': 'AXE BAR', 'Boba Shop': 'BOBA BOBA', 'Pickleball Outlet': 'PICKLED', Laundromat: 'SUDS', Bodega: 'BODEGA', 'Self Storage': 'STORAGE', 'Fulfillment Center': 'FULFILLED', 'CrossFit Gym': 'SWOLE', 'Podcast Studio': 'OPEN LATE' };

export function buildKit(layout: CityLayout): Record<Shape, KitArrays> & { shells: THREE.BufferGeometry } {
  const out: Record<Shape, KitArrays> = { box: new KitArrays(26000), wedge: new KitArrays(700), cyl: new KitArrays(300), pipe: new KitArrays(2000), cone: new KitArrays(100), cage: new KitArrays(6000) }, shells = new ShellMesh();
  let s!: StructureDef, r!: Rng, cy = 1, sy = 0, cell = 0, serial = 0;
  const add: Add = (x, y, z, w, h, d, kind, c, o = {}) => {
    const yaw = (s.yaw + (o.yaw ?? 0)) / 2, p = (o.pitch ?? 0) / 2, q = (o.roll ?? 0) / 2, a = Math.cos(yaw), b = Math.sin(yaw), e = Math.cos(p), f = Math.sin(p), g = Math.cos(q), i = Math.sin(q);
    out[kind === KIND.lattice || kind === KIND.rail || kind === KIND.sticks ? 'cage' : o.shape === 'cyl' && Math.max(w, d) < 3 ? 'pipe' : o.shape ?? 'box'].put(s.x + x * cy + z * sy, s.y + y, s.z - x * sy + z * cy, w, h, d, a * f * g + b * e * i, b * e * g - a * f * i, a * e * i - b * f * g, a * e * g + b * f * i, c[0], c[1], c[2], o.aux ?? 0, cell, kind, o.flags ?? 0, o.seed ?? serial++ * 7, s.id);
  };
  const beam: Beam = (ax, ay, az, bx, by, bz, t, kind, c, flags = 0) => {
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz); add((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, t, t, L, kind, c, { yaw: Math.atan2(dx, dz), pitch: -Math.asin(dy / L), flags });
  };
  const has = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && z >= 0 && x < s.nx && y < s.ny && z < s.nz && (!s.mask || s.mask[cellIndex(s, x, y, z)] === 1);
  /** Placement on a face: u along the wall from the cell centre, v above the cell base, d outwards. */
  const onFace = (ix: number, iy: number, iz: number, f: number, u: number, v: number, d: number, w: number, h: number, t: number, kind: number, c: Vec3, o: Opt = {}): void => {
    const F = FACE[f], cx = (ix + 0.5 - s.nx / 2) * s.sx, cz = (iz + 0.5 - s.nz / 2) * s.sz, half = F.nx ? s.sx / 2 : s.sz / 2;
    add(cx + F.nx * (half + d) + F.nz * u, iy * s.sy + v, cz + F.nz * (half + d) - F.nx * u, w, h, t, kind, c, { ...o, yaw: F.yaw + (o.yaw ?? 0) });
  };
  const at = (ix: number, iy: number, iz: number): void => { cell = s.cell0 + cellIndex(s, ix, iy, iz); };
  const cellsOf = (cb: (ix: number, iy: number, iz: number) => void): void => { for (let iy = 0; iy < s.ny; iy++) for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) if (has(ix, iy, iz)) { at(ix, iy, iz); cb(ix, iy, iz); } };
  const open = (ix: number, iy: number, iz: number, f: number): boolean => !has(ix + FACE[f].nx, iy, iz + FACE[f].nz);
  const width = (f: number): number => (f < 2 ? s.sz : s.sx);
  /** A run of trim along every roof edge (or every storey edge) with closed corners. */
  const edge = (ix: number, iy: number, iz: number, f: number, v: number, d: number, h: number, t: number, kind: number, c: Vec3): void => {
    const F = FACE[f], l = !has(ix - F.nz, iy, iz + F.nx) ? d + t / 2 : 0, q = !has(ix + F.nz, iy, iz - F.nx) ? d + t / 2 : 0; onFace(ix, iy, iz, f, (q - l) / 2, v, d, width(f) + l + q, h, t, kind, c);
  };

  // ── Roofs ────────────────────────────────────────────────────────────────────────────────
  const acUnit = (x: number, y: number, z: number, k: number, yaw: number): void => { const g = r.range(0.42, 0.62); add(x, y + 0.2, z, 2.6 * k, 0.12, 1.2 * k, KIND.metal, DARK, { yaw }); add(x, y + 0.25 + 0.8 * k, z, 3.0 * k, 1.6 * k, 1.5 * k, KIND.louvre, [g, g, g * 0.98], { yaw }); };
  const vent = (x: number, y: number, z: number): void => { const h = r.range(0.5, 1.4); add(x, y + h / 2, z, 0.4, h, 0.4, KIND.metal, STEEL, { shape: 'cyl' }); add(x, y + h + 0.1, z, 0.7, 0.16, 0.7, KIND.metal, STEEL, { shape: 'cyl' }); };
  const duct = (x: number, y: number, z: number, L: number, yaw: number): void => { add(x, y + 0.75, z, L, 0.7, 0.9, KIND.metal, [0.5, 0.51, 0.52], { yaw }); add(x, y + 0.2, z, L * 0.8, 0.4, 0.2, KIND.metal, DARK, { yaw }); };
  const bulkhead = (x: number, y: number, z: number, c: Vec3): void => { add(x, y + 1.5, z, 3.4, 3, 4.4, KIND.concrete, c); add(x, y + 3.1, z, 3.8, 0.22, 4.8, KIND.concrete, mul(c, 0.8)); add(x, y + 1.1, z + 2.22, 1, 2.1, 0.08, KIND.metal, [0.2, 0.1, 0.07]); add(x, y + 2.5, z + 2.3, 0.35, 0.2, 0.16, KIND.light, WARM, { aux: 9 }); };
  const waterTank = (x: number, y: number, z: number): void => {
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) { beam(x + a * 1.35, y, z + b * 1.35, x + a * 1.1, y + 3, z + b * 1.1, 0.16, KIND.metal, [0.14, 0.12, 0.11]); }
    beam(x - 1.3, y + 0.3, z + 1.3, x + 1.2, y + 2.8, z + 1.2, 0.07, KIND.metal, DARK); beam(x + 1.3, y + 0.3, z - 1.3, x - 1.2, y + 2.8, z - 1.2, 0.07, KIND.metal, DARK); add(x, y + 3.1, z, 3.5, 0.2, 3.5, KIND.metal, DARK);
    add(x, y + 4.9, z, 3.3, 3.5, 3.3, KIND.wood, [0.30, 0.17, 0.09], { shape: 'cyl' }); add(x, y + 7.2, z, 3.6, 1.2, 3.6, KIND.sheet, [0.32, 0.24, 0.19], { shape: 'cone' });
  };
  const mast = (x: number, y: number, z: number, h: number): void => {
    add(x, y + h * 0.3, z, 0.7, h * 0.6, 0.7, KIND.lattice, [0.5, 0.12, 0.06]); add(x, y + h / 2, z, 0.16, h, 0.16, KIND.metal, [0.6, 0.6, 0.6], { shape: 'cyl', flags: FLAG.keep });
    for (let i = 0; i < 3; i++) add(x + r.range(-0.5, 0.5), y + h * r.range(0.4, 0.7), z + 0.45, 0.35, 1.5, 0.12, KIND.plain, [0.75, 0.75, 0.75]);
    add(x, y + h, z, 0.55, 0.55, 0.55, KIND.beacon, RED, { aux: 38, flags: FLAG.beacon }); if (h > 16) add(x, y + h * 0.55, z, 0.4, 0.4, 0.4, KIND.beacon, RED, { aux: 26, flags: FLAG.beacon });
  };
  const roofKit = (ix: number, iy: number, iz: number): void => {
    const y = (iy + 1) * s.sy, x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, main = iy === s.ny - 1, k = r.next(), yaw = r.chance(0.5) ? 0 : Math.PI / 2;
    if (helipad(s) && main && Math.hypot(x, z) < 11) return;
    if (!main && !has(ix, iy, iz)) return;
    const inner = has(ix - 1, iy, iz) && has(ix + 1, iy, iz) && has(ix, iy, iz - 1) && has(ix, iy, iz + 1);
    if (!main) { if (k < 0.12) acUnit(x, y, z, 0.8, yaw); return; }
    if (s.ny > 9 && inner) { // plant level on towers
      add(x, y + 2, z, s.sx, 4, s.sz, KIND.louvre, mix(s.tint, [0.3, 0.3, 0.3], 0.5)); add(x, y + 4.1, z, s.sx, 0.25, s.sz, KIND.concrete, [0.25, 0.25, 0.25]); if (k < 0.4) acUnit(x, y + 4.2, z, 1, yaw); else if (k < 0.6) vent(x, y + 4.2, z); return;
    }
    if (k < 0.30) { acUnit(x + r.range(-1, 1), y, z + r.range(-1, 1), r.range(0.8, 1.15), yaw); if (r.chance(0.5)) vent(x + 2.4, y, z - 2.4); }
    else if (k < 0.42) duct(x, y, z, 5.5, yaw); else if (k < 0.60) { vent(x + r.range(-2, 2), y, z + r.range(-2, 2)); vent(x + r.range(-2, 2), y, z + r.range(-2, 2)); }
    else if (k < 0.70) for (let i = 0; i < 3; i++) add(x, y + 0.75, z - 2.2 + i * 2.1, 5.6, 0.07, 1.65, KIND.solar, [1, 1, 1], { pitch: 0.42 });
  };

  // ── Building families ────────────────────────────────────────────────────────────────────
  const fireEscape = (ix: number, iz: number, f: number): void => {
    const iron: Vec3 = r.chance(0.5) ? [0.045, 0.045, 0.05] : [0.20, 0.07, 0.05], fh = s.sy / 2;
    for (let iy = 0; iy < s.ny; iy++) { if (!has(ix, iy, iz) || !open(ix, iy, iz, f)) return; at(ix, iy, iz); for (let k = 0; k < 2; k++) { const v = k * fh + 0.35; if (iy === 0 && k === 0) continue; onFace(ix, iy, iz, f, 0, v, 0.65, 5, 0.09, 1.2, KIND.metal, iron); onFace(ix, iy, iz, f, 0, v + 0.55, 0.65, 5, 1.0, 1.2, KIND.rail, iron); onFace(ix, iy, iz, f, 0, v + fh / 2, 0.75, 0.6, Math.hypot(fh, 3), 0.08, KIND.metal, iron, { roll: (k + iy) % 2 ? 0.72 : -0.72 }); } }
  };
  const shopSigns = (ix: number, iz: number, f: number, chance: number): void => {
    if (!r.chance(chance) || HERO_SIGNS[s.name] !== undefined) return; const known = SHOP_SIGN[s.name], idx = known ? (ROW_SIGNS as readonly string[]).indexOf(known) : r.int(16, 39), w = Math.min(width(f) * 0.72, 5.2);
    onFace(ix, 0, iz, f, r.range(-0.4, 0.4), 3.82, 0.16, w, w / 5, 0.3, KIND.sign, [1, 1, 1], { aux: r.range(2.4, 4.2), seed: idx });
  };
  const awning = (ix: number, iz: number, f: number): void => { const c = r.pick<Vec3>([[0.32, 0.03, 0.03], [0.03, 0.13, 0.08], [0.04, 0.08, 0.22], [0.38, 0.22, 0.03], [0.05, 0.05, 0.05]]), w = width(f) - 0.7; onFace(ix, 0, iz, f, 0, 3.05, 0.8, w, 0.85, 1.6, KIND.awning, c, { shape: 'wedge' }); };
  const building = (): void => {
    const st = s.style, v = variant(s), stone: Vec3 = st === 'deco' ? mul(s.tint, 1.05) : [0.46, 0.42, 0.36], tall = s.ny > 6, resi = st === 'concrete' && v === 1, topRoof = s.ny - 1;
    const pk = st === 'brick' ? KIND.brick : st === 'deco' ? KIND.stone : st === 'glass' || st === 'warehouse' ? KIND.metal : KIND.concrete, pc: Vec3 = st === 'glass' ? mix(s.tint, [0.35, 0.36, 0.37], 0.6) : st === 'warehouse' ? mul(s.tint, 0.8) : s.tint, ph = st === 'glass' ? 1.5 : st === 'warehouse' ? 0.35 : st === 'retail' ? 0.95 : 1.05;
    const glassRail = r.chance(0.6), railC = r.pick<Vec3>([[0.05, 0.05, 0.055], [0.5, 0.5, 0.5], [0.3, 0.25, 0.2]]), awn = r.chance(st === 'brick' ? 0.55 : 0.4), escape = st === 'brick' && s.ny > 1 ? r.int(0, 1) * 5 + (r.chance(0.5) ? 0 : 4) : -1;
    cellsOf((ix, iy, iz) => {
      const roof = !has(ix, iy + 1, iz);
      for (const f of SIDES) {
        if (!open(ix, iy, iz, f)) continue;
        if (roof) {
          edge(ix, iy, iz, f, s.sy + ph / 2, -0.17, ph, 0.34, pk, pc); edge(ix, iy, iz, f, s.sy + ph + 0.06, -0.17, 0.12, 0.5, st === 'glass' || st === 'warehouse' ? KIND.metal : KIND.stone, st === 'glass' ? mul(pc, 0.7) : mul(stone, 0.9));
          if (st === 'brick') { edge(ix, iy, iz, f, s.sy - 0.25, 0.22, 0.5, 0.44, KIND.stone, stone); edge(ix, iy, iz, f, s.sy + 0.12, 0.34, 0.24, 0.68, KIND.stone, mul(stone, 0.9)); for (let k = 0; k < 5; k++) onFace(ix, iy, iz, f, ((k + 0.5) / 5 - 0.5) * width(f), s.sy - 0.72, 0.17, 0.26, 0.5, 0.34, KIND.stone, mul(stone, 0.95)); }
          if (st === 'deco') { edge(ix, iy, iz, f, s.sy - 0.1, 0.16, 0.7, 0.4, KIND.stone, stone); for (let k = 0; k < 4; k++) onFace(ix, iy, iz, f, (k / 3 - 0.5) * (width(f) - 0.9), s.sy + 0.9, 0.02, 0.8, 3.4 - Math.abs(k - 1.5) * 0.9, 0.6, KIND.stone, stone); edge(ix, iy, iz, f, s.sy - 0.62, 0.3, 0.1, 0.12, KIND.light, WARM); }
        }
        if (st === 'deco' && iy > 0 && !has(ix, iy - 1, iz)) continue;
        if (st === 'brick' && iy === 0) edge(ix, iy, iz, f, Math.min(s.sy, 4.4) + 0.05, 0.12, 0.3, 0.26, KIND.stone, stone);
        if ((st === 'concrete' && v !== 1 || st === 'deco') && iy === 0 && s.ny > 2) edge(ix, iy, iz, f, s.sy, 0.18, 0.45, 0.4, KIND.stone, stone);
        if (st === 'brutalist' && (iy > 0 || s.ny < 3)) for (const k of [0, 1]) edge(ix, iy, iz, f, (k + 1) * s.sy / 2 - 0.35, 0.3, 0.75, 0.7, KIND.concrete, mul(s.tint, 0.95));
        if (st === 'glass' && v === 3) { edge(ix, iy, iz, f, s.sy, 0.2, 0.75, 0.42, KIND.metal, [0.72, 0.72, 0.7]); onFace(ix, iy, iz, f, -width(f) / 2, s.sy / 2, 0.2, 0.75, s.sy, 0.42, KIND.metal, [0.72, 0.72, 0.7]); }
        if (resi && (iy > 0)) for (const k of [0, 1]) for (const b of [-0.25, 0.25]) {
          if ((ix * 3 + iz + (b > 0 ? 1 : 0) + (s.seed % 3)) % 3 === 0 && !s.hero) continue; const v0 = k * s.sy / 2, bw = width(f) / 2 - 0.5;
          onFace(ix, iy, iz, f, b * width(f), v0, 0.75, bw, 0.2, 1.5, KIND.concrete, mul(s.tint, 1.05)); if (glassRail) onFace(ix, iy, iz, f, b * width(f), v0 + 0.62, 1.46, bw, 1.05, 0.06, KIND.glass, [0.4, 0.55, 0.55]); else onFace(ix, iy, iz, f, b * width(f), v0 + 0.62, 0.75, bw, 1.05, 1.46, KIND.rail, railC);
        }
        if (st === 'brick' && iy > 0 && r.chance(0.35)) onFace(ix, iy, iz, f, (r.int(0, 2) - 1) * width(f) / 3, r.int(0, 1) * s.sy / 2 + 1.05, 0.22, 0.72, 0.45, 0.5, KIND.louvre, [0.5, 0.5, 0.47]);
        if (iy === 0) {
          if (st === 'retail' || (st === 'brick' && Math.min(s.sy, 4.4) === 4.4)) { shopSigns(ix, iz, f, st === 'retail' ? 0.62 : 0.4); if (awn && HERO_SIGNS[s.name] === undefined && r.chance(0.7)) awning(ix, iz, f); if (r.chance(0.10)) onFace(ix, 0, iz, f, width(f) / 2 - 0.4, 5.9, 0.85, 0.22, 4, 1, KIND.sign, [1, 1, 1], { aux: 3.6, seed: bladeSign(r.int(0, 15)) }); }
          else if (st === 'concrete' && !tall) shopSigns(ix, iz, f, 0.18);
          const mid = f < 2 ? iz === s.nz >> 1 : ix === s.nx >> 1; if (mid && (tall || resi || st === 'brutalist') && st !== 'retail') { onFace(ix, 0, iz, f, 0, 3.7, 1.6, Math.min(6, width(f)), 0.3, 3.4, KIND.metal, DARK); onFace(ix, 0, iz, f, 0, 3.53, 1.6, Math.min(5.4, width(f) - 0.6), 0.06, 2.8, KIND.light, WARM, { aux: 5 }); }
        }
      }
      if (roof && st !== 'warehouse') roofKit(ix, iy, iz); else if (roof && r.chance(0.2)) vent((ix + 0.5 - s.nx / 2) * s.sx, (iy + 1) * s.sy, (iz + 0.5 - s.nz / 2) * s.sz);
      if (iy === topRoof && ix === 0 && iz === 0 && !s.hero && !helipad(s) && (st === 'brick' || st === 'concrete' || st === 'deco') && s.nx > 2) { const x = (0.5 - s.nx / 2) * s.sx + 0.5, z = (0.5 - s.nz / 2) * s.sz + 0.5; if (st === 'brick' && r.chance(0.75)) waterTank(x, s.ny * s.sy, z); else bulkhead(x, s.ny * s.sy, z, mul(s.tint, 0.9)); }
    });
    if (escape >= 0) fireEscape(r.int(0, s.nx - 1), escape === 4 ? s.nz - 1 : 0, escape === 4 ? 4 : 5);
    if (st === 'brick' && s.ny > 1) fireEscape(r.chance(0.5) ? 0 : s.nx - 1, r.int(0, s.nz - 1), 0), fireEscape(0, r.int(0, s.nz - 1), 1);
  };
  /** Illuminated name on the roof edge, facing the approach and its opposite. */
  const heroSign = (): void => {
    const i = HERO_SIGNS[s.name]; if (i === undefined) return; const y = s.ny * s.sy; let w = s.style === 'canopy' ? 7 : Math.min(s.nx * s.sx * (s.ny > 3 ? 0.92 : 0.6), s.ny > 10 ? 26 : s.style === 'warehouse' ? 15 : 20), ix = s.nx >> 1, z = (s.nz * s.sz) / 2, iz = s.nz - 1; if (s.mask && s.ny > 10) { while (iz > 0 && !has(ix, s.ny - 1, iz)) iz--; z = (iz + 1 - s.nz / 2) * s.sz; w = Math.min(w, 20); }
    at(Math.min(ix, s.nx - 1), s.ny - 1, iz); const h = w / 4, lift = s.style === 'canopy' ? 0.3 : s.ny > 10 ? 2.2 : 1.4, aux = s.ny > 10 ? 5 : 4;
    add(0, y + lift + h / 2, z - 0.6, w, h, 0.5, KIND.sign, [1, 1, 1], { aux, seed: i }); for (const k of [-0.4, -0.13, 0.13, 0.4]) { add(k * w, y + (lift + h) / 2, z - 1.1, 0.18, lift + h, 0.18, KIND.metal, DARK); beam(k * w, y + lift + h * 0.8, z - 1.1, k * w, y, z - 1.1 - h * 0.5, 0.12, KIND.metal, DARK); }
    if (s.style === 'glass' || s.style === 'deco') { at(Math.min(ix, s.nx - 1), s.ny - 1, s.nz - 1 - iz); add(0, y + lift + h / 2, -z + 0.6, w, h, 0.5, KIND.sign, [1, 1, 1], { aux, seed: i, yaw: Math.PI }); }
  };
  const crown = (): void => { // skyline signatures
    const y = s.ny * s.sy, c = s.nx >> 1, d = s.nz >> 1; at(c, s.ny - 1, d);
    if (s.name === 'First National Bank of Oops') { for (let k = 0; k < 4; k++) add(0, y + 2 + k * 3.2, 0, 7 - k * 1.7, 3.4, 7 - k * 1.7, KIND.stone, mul(s.tint, 1.05)); for (let k = 0; k < 4; k++) add(0, y + 0.6 + k * 3.2, 0, 7.5 - k * 1.7, 0.18, 7.5 - k * 1.7, KIND.light, WARM, { aux: 5 }); add(0, y + 21, 0, 1.3, 14, 1.3, KIND.metal, [0.5, 0.36, 0.14], { shape: 'cone' }); add(0, y + 28, 0, 0.7, 0.7, 0.7, KIND.beacon, RED, { aux: 40, flags: FLAG.beacon }); }
    else if (s.name === 'AI Startup HQ') { mast(0, y + 4, 0, 34); }
    else if (s.ny > 13) mast(helipad(s) ? s.nx * s.sx * 0.4 : 0, y + (helipad(s) || s.nx < 3 ? 0 : 3.9), helipad(s) ? s.nz * s.sz * 0.4 : 0, r.range(12, 22));
    if (s.style === 'glass' && (s.hero || r.chance(0.35))) cellsOf((ix, iy, iz) => { if (iy === s.ny - 1 || !has(ix, iy + 1, iz)) for (const f of SIDES) if (open(ix, iy, iz, f)) edge(ix, iy, iz, f, s.sy + 1.62, -0.1, 0.16, 0.2, KIND.light, s.name === 'Crypto Exchange' ? [1, 0.62, 0.12] : s.hero ? [0.35, 0.7, 1] : COOL); });
  };

  const house = (home = true): void => {
    const roofC = r.pick<Vec3>([[0.16, 0.13, 0.12], [0.22, 0.11, 0.08], [0.12, 0.14, 0.17], [0.20, 0.18, 0.14]]), up = (ix: number, iz: number) => has(ix, 1, iz); cellsOf((ix, iy, iz) => {
      if (has(ix, iy + 1, iz)) return; const x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, y = (iy + 1) * s.sy, o = 0.45, end = ix === 0 ? -o / 2 : ix === s.nx - 1 ? o / 2 : 0;
      if (iy === 1) for (const k of [-1, 1]) { const d = s.sz / 2 + o; add(x + end, y + 1.05, z + k * (d / 2), s.sx + o, 2.2, d, KIND.shingle, roofC, { shape: 'wedge', yaw: k < 0 ? Math.PI : 0 }); }
      else { const k = up(ix, iz === 0 ? 1 : 0) ? (iz === 0 ? -1 : 1) : iz === 0 ? -1 : 1; add(x + end, y + 0.85, z + (k * o) / 2, s.sx + o, 1.8, s.sz + o, KIND.shingle, roofC, { shape: 'wedge', yaw: k < 0 ? Math.PI : 0 }); }
      for (const f of SIDES) if (open(ix, iy, iz, f)) edge(ix, iy, iz, f, s.sy - 0.1, 0.18, 0.22, 0.3, KIND.plain, [0.72, 0.71, 0.68]);
      if (ix === 1 && iy === 1) add(x + 1.6, y + 1.6, z + 0.4, 0.9, 3.4, 0.9, KIND.brick, [0.36, 0.16, 0.11]);
    });
    if (!home) return;
    const f = s.mask && s.mask[cellIndex(s, 0, 1, 1)] ? 4 : 5, iz = f === 4 ? 1 : 0; at(0, 0, iz); onFace(0, 0, iz, f, 0, 1.25, 0.03, 4.2, 2.4, 0.1, KIND.corrugated, [0.7, 0.69, 0.66]); onFace(0, 0, iz, f, 0, 2.75, 0.14, 0.4, 0.22, 0.2, KIND.light, WARM, { aux: 9 });
    at(1, 0, iz); onFace(1, 0, iz, f, 0, 2.75, 1, 4.4, 0.18, 2.1, KIND.plain, [0.7, 0.69, 0.66]); for (const k of [-2, 2]) onFace(1, 0, iz, f, k, 1.35, 1.9, 0.18, 2.7, 0.18, KIND.plain, [0.75, 0.74, 0.7]); onFace(1, 0, iz, f, 0, 0.15, 1, 4.4, 0.3, 2.1, KIND.concrete, [0.42, 0.41, 0.39]); onFace(1, 0, iz, f, 0, 1.3, 0.04, 1.05, 2.15, 0.1, KIND.plain, r.pick<Vec3>([[0.35, 0.04, 0.03], [0.03, 0.1, 0.2], [0.05, 0.16, 0.1], [0.4, 0.28, 0.03]])); onFace(1, 0, iz, f, 0.95, 2.3, 0.12, 0.2, 0.3, 0.18, KIND.light, WARM, { aux: 12 });
  };
  const deck = (): void => {
    const c: Vec3 = [0.44, 0.43, 0.41]; cellsOf((ix, _y, iz) => {
      const x = (ix + 0.5 - s.nx / 2) * s.sx, side = iz ? 1 : -1; edge(ix, 0, iz, iz ? 4 : 5, s.sy + 0.42, -0.2, 0.95, 0.32, KIND.concrete, c); edge(ix, 0, iz, iz ? 4 : 5, s.sy + 1.12, -0.2, 0.1, 0.12, KIND.metal, STEEL);
      if (!iz) add(x, s.sy + 0.42, 0, s.sx, 0.95, 0.42, KIND.concrete, c);
      if (ix % 2 === 0) { // bent: capital and column on each side, falls with its deck cell
        add(x - s.sx / 2 + 0.2, -0.9, side * 5.6, 2.1, 1.8, 11.2, KIND.concrete, c); add(x - s.sx / 2 + 0.2, -4.3, side * 6.6, 1.9, 5.6, 1.9, KIND.concrete, mul(c, 0.95), { shape: 'cyl' }); add(x - s.sx / 2 + 0.2, -6.7, side * 6.6, 2.8, 0.7, 2.8, KIND.concrete, mul(c, 0.8));
        if (!iz) { add(x, s.sy + 5, 0, 0.22, 9.2, 0.22, KIND.metal, STEEL, { shape: 'cyl' }); for (const k of [-1, 1]) { beam(x, s.sy + 9.3, 0, x, s.sy + 9.9, k * 3, 0.12, KIND.metal, STEEL); add(x, s.sy + 9.88, k * 3.2, 0.35, 0.12, 0.9, KIND.light, [1, 0.72, 0.42], { aux: 22 }); } }
      }
      if (ix === 4 && s.id % 2 === 0) { const y = s.sy; add(x, y + 3.6, side * 12.6, 0.4, 7.2, 0.4, KIND.metal, STEEL); add(x, y + 7, side * 6.4, 0.5, 0.9, 12.8, KIND.lattice, STEEL); add(x + 0.4, y + 7.2, side * 6, 8, 2, 0.25, KIND.sign, [1, 1, 1], { aux: 1.1, seed: side < 0 ? 40 : 41, yaw: side < 0 ? Math.PI / 2 : -Math.PI / 2 }); }
    });
  };
  const tank = (): void => {
    at(0, 0, 0); const R = s.sx * 0.485, h = s.sy, c: Vec3 = r.chance(0.7) ? [0.72, 0.71, 0.67] : [0.55, 0.58, 0.56]; add(0, h / 2, 0, R * 2, h, R * 2, KIND.tank, c, { shape: 'cyl', aux: h }); add(0, h + 0.55, 0, R * 2.02, 1.1, R * 2.02, KIND.tank, mul(c, 0.95), { shape: 'cone' }); add(0, h, 0, R * 2.03, 0.25, R * 2.03, KIND.metal, STEEL, { shape: 'cyl' }); add(0, h * 0.62, 0, R * 2.02, 0.18, R * 2.02, KIND.metal, STEEL, { shape: 'cyl' }); add(0, 0.3, 0, R * 2.12, 0.6, R * 2.12, KIND.concrete, [0.35, 0.34, 0.33], { shape: 'cyl' });
    const steps = 26, a0 = r.range(0, 6), sweep = 2.6, rise = h - 0.4, seg = (R * sweep) / steps, slope = Math.atan(rise / (R * sweep)); for (let i = 0; i < steps; i++) { const a = a0 + (i / steps) * sweep, y = 0.6 + (i / steps) * rise; add(Math.sin(a) * (R + 0.5), y, Math.cos(a) * (R + 0.5), seg * 0.8, 0.08, 1, KIND.metal, STEEL, { yaw: a }); add(Math.sin(a) * (R + 1), y + 0.55, Math.cos(a) * (R + 1), seg / Math.cos(slope) + 0.12, 1.0, 0.05, KIND.rail, STEEL, { yaw: a, roll: slope }); }
    for (let i = 0; i < 20; i++) { const a = (i / 20) * 6.2832; add(Math.sin(a) * (R - 0.1), h + 0.65, Math.cos(a) * (R - 0.1), (R * 6.2832) / 20, 1.1, 0.07, KIND.rail, STEEL, { yaw: a }); if (i % 5 === 0) add(Math.sin(a) * R, h + 1.5, Math.cos(a) * R, 0.3, 0.25, 0.3, KIND.light, WARM, { aux: 16, flags: FLAG.beacon }); }
    add(Math.sin(a0 + 3.6) * (R + 0.6), 1.3, Math.cos(a0 + 3.6) * (R + 0.6), 0.7, 0.7, 6, KIND.metal, [0.5, 0.42, 0.1], { shape: 'cyl', yaw: a0 + 3.6, pitch: Math.PI / 2 }); add(Math.sin(a0 + 4.4) * R * 1.005, 3.2, Math.cos(a0 + 4.4) * R * 1.005, 2.6, 2.6, 0.12, KIND.hazard, [1, 1, 1], { yaw: a0 + 4.4 });
    shells.burst(s, cell, R, h, c, r);
    add(0, 0.25, 0, R * 1.96, 0.5, R * 1.96, KIND.plain, [0.02, 0.018, 0.017], { shape: 'cyl', flags: FLAG.whenDead });
  };
  const column = (): void => {
    const R = 1.9 + (s.id % 3) * 0.35, c: Vec3 = [0.62, 0.62, 0.6]; for (let iy = 0; iy < s.ny; iy++) {
      at(0, iy, 0); const y = iy * s.sy, k = iy > 3 ? 0.8 : 1; add(0, y + s.sy / 2, 0, R * 2 * k, s.sy, R * 2 * k, KIND.tank, c, { shape: 'cyl', aux: s.sy }); add(0, y + s.sy - 0.6, 0, R * 2 * k + 2.4, 0.16, R * 2 * k + 2.4, KIND.metal, STEEL, { shape: 'cyl' }); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.2832, q = R * k + 1.15; add(Math.sin(a) * q, y + s.sy, Math.cos(a) * q, q * 0.64, 1.05, 0.06, KIND.rail, [0.55, 0.42, 0.06], { yaw: a }); if (i % 3 === 0) add(Math.sin(a) * q, y + s.sy + 0.75, Math.cos(a) * q, 0.24, 0.2, 0.24, KIND.light, WARM, { aux: 20, flags: FLAG.beacon }); }
      add(R + 0.35, y + s.sy / 2, 0.6, 0.45, s.sy, 0.45, KIND.metal, [0.52, 0.5, 0.45], { shape: 'cyl' }); add(R + 0.3, y + s.sy / 2, -0.7, 0.28, s.sy, 0.28, KIND.metal, [0.35, 0.12, 0.08], { shape: 'cyl' }); add(-R - 0.35, y + s.sy / 2, 0, 0.1, s.sy, 0.7, KIND.rail, STEEL);
      if (iy < 5) beam(-3, y, 3, -3, y + s.sy, 3, 0.22, KIND.metal, DARK); if (iy === s.ny - 1) { add(0, y + s.sy + 0.7, 0, R * 1.6, 1.5, R * 1.6, KIND.tank, c, { shape: 'cone' }); add(0, y + s.sy + 2.5, 0, 0.12, 3, 0.12, KIND.metal, STEEL); add(0, y + s.sy + 4.1, 0, 0.45, 0.45, 0.45, KIND.beacon, RED, { aux: 34, flags: FLAG.beacon }); }
    }
  };
  const gantry = (): void => {
    const red: Vec3 = [0.55, 0.10, 0.035], h = s.sy; for (let iy = 0; iy < s.ny; iy++) for (let iz = 0; iz < 2; iz++) {
      at(0, iy, iz); const y = iy * h, z = iz ? 8 : -8, o = iz ? 1 : -1;
      if (iy < 5) { for (const x of [-3, 3]) add(x, y + h / 2, z, 1.15, h, 1.15, KIND.metal, red); add(0, y + h - 0.5, z, 6, 0.8, 0.8, KIND.metal, red); if (iy > 0) { beam(-3, y, z, 3, y + h, z, 0.4, KIND.metal, red); } if (iy === 0) { add(0, 0.7, z, 9, 1.4, 1.8, KIND.hazard, [1, 1, 1]); for (const x of [-3.6, -1.2, 1.2, 3.6]) add(x, 0.4, z, 0.8, 0.8, 0.5, KIND.metal, DARK, { shape: 'cyl', pitch: Math.PI / 2 }); }
        if (iy === 1 || iy === 4) for (const x of [-3, 3]) add(x, y + h - 0.6, o * 4, 1, 1.4, 8, KIND.metal, red); if (iy === 2 || iy === 3) for (const x of [-3, 3]) beam(x, y + (iz ? 0 : h) * 1, 0, x, y + (iz ? h : 0), z, 0.45, KIND.metal, red); add(o * 3.7, y + h / 2, z, 0.8, h, 0.06, KIND.rail, STEEL); }
      if (iy === 5) { const z0 = iz ? 0 : -24, z1 = iz ? 52 : 0, L = z1 - z0, m = (z0 + z1) / 2, seg = Math.round(L / 13); for (const x of [-2.4, 2.4]) add(x, y + 1.6, m, 0.7, 1.7, L, KIND.metal, red); for (let i = 0; i < seg; i++) { const q = z0 + ((i + 0.5) * L) / seg; for (const x of [-2.4, 2.4]) add(x, y + 3.4, q, 0.12, 2.2, L / seg, KIND.lattice, red); add(0, y + 0.8, q, 5, 0.25, 0.5, KIND.metal, red); add(0, y + 0.55, q, 0.7, 0.2, 0.7, KIND.light, COOL, { aux: 24, flags: FLAG.beacon }); } add(3.1, y + 2.6, m, 0.9, 1.1, L, KIND.rail, STEEL);
        if (iz) { const q = 24 + (s.id % 3) * 7; add(0, y - 0.2, q, 5.4, 1, 4, KIND.metal, [0.5, 0.42, 0.06]); add(1.9, y - 1.8, q + 2.6, 2, 2.3, 2, KIND.glass, [0.5, 0.6, 0.6]); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) add(a, y - 7, q + b, 0.06, 13, 0.06, KIND.metal, DARK, { flags: FLAG.keep }); add(0, y - 13.6, q, 12.2, 0.5, 2.4, KIND.metal, [0.6, 0.45, 0.05]); add(0, y - 15.2, q, 12.2, 2.6, 2.44, KIND.box, [0.05, 0.22, 0.3], { aux: 2.6 }); }
        else { add(0, y + 4, -12, 6, 5, 9, KIND.corrugated, [0.6, 0.6, 0.58]); add(0, y + 4.2, -7.4, 3, 1.2, 0.1, KIND.light, WARM, { aux: 2.5 }); } }
      if (iy === 6) { for (const x of [-2.4, 2.4]) { beam(x, y - h + 2, z * 0.7, x * 0.6, y + 11, iz ? 2 : -2, 0.7, KIND.metal, red); if (iz) { beam(x * 0.6, y + 11, 2, x, y - h + 3, 44, 0.24, KIND.metal, red); beam(x * 0.6, y + 11, 2, x, y - h + 3, 24, 0.24, KIND.metal, red); } else beam(x * 0.6, y + 11, -2, x, y - h + 3, -22, 0.24, KIND.metal, red); } if (iz) { add(0, y + 11, 0, 4, 1, 4.6, KIND.metal, red); add(0, y + 12.2, 0, 0.6, 0.6, 0.6, KIND.beacon, RED, { aux: 40, flags: FLAG.beacon }); } }
    }
  };
  const transformer = (): void => {
    at(0, 0, 0); const g: Vec3 = [0.30, 0.34, 0.32]; add(0, 0.25, 0, 7, 0.5, 7, KIND.concrete, [0.4, 0.39, 0.37]); add(0, 2.2, 0, 4.4, 3.4, 2.8, KIND.metal, g); for (const k of [-1, 1]) for (let i = 0; i < 6; i++) add(-1.9 + i * 0.75, 2, k * 2.1, 0.16, 2.6, 1.2, KIND.metal, mul(g, 0.9)); add(0, 4.7, 0.9, 1.1, 3.4, 1.1, KIND.metal, g, { shape: 'cyl', roll: Math.PI / 2 });
    for (let i = -1; i <= 1; i++) { for (let k = 0; k < 5; k++) add(i * 1.4, 4.2 + k * 0.38, -0.7, 0.62 - k * 0.05, 0.14, 0.62 - k * 0.05, KIND.plain, [0.28, 0.10, 0.06], { shape: 'cyl' }); add(i * 1.4, 5, -0.7, 0.2, 2.4, 0.2, KIND.metal, STEEL, { shape: 'cyl' }); beam(i * 1.4, 6.2, -0.7, i * 1.4, 8.6, 0, 0.06, KIND.metal, DARK); }
    for (const x of [-3.2, 3.2]) { add(x, 4.6, 0, 0.7, 9.2, 0.7, KIND.lattice, STEEL); } add(0, 9, 0, 7.2, 0.7, 0.7, KIND.lattice, STEEL); add(0, 1.4, 3.42, 1.2, 0.9, 0.06, KIND.hazard, [1, 1, 1]); for (const f of [0, 1, 4, 5]) onFace(0, 0, 0, f, 0, 1.2, -0.05, 7, 2.3, 0.05, KIND.rail, STEEL); add(3.2, 9.5, 0, 0.35, 0.3, 0.35, KIND.light, WARM, { aux: 16, flags: FLAG.beacon });
  };
  const forecourt = (): void => { cellsOf((ix, _y, iz) => { const x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, side = iz ? 1 : -1; if (ix !== 1) { add(x, 2.5, z - side * 1.5, 0.45, 5, 0.45, KIND.metal, [0.75, 0.75, 0.74]); } if (ix !== 1) { add(x, 0.12, z - side * 1.5, 1.3, 0.24, 5, KIND.concrete, [0.5, 0.5, 0.48]); for (const k of [-1.3, 1.3]) { add(x, 1.2, z - side * 1.5 + k, 0.7, 2, 1.1, KIND.plain, s.tint); add(x, 1.55, z - side * 1.5 + k, 0.76, 0.6, 0.7, KIND.led, [1, 1, 1], { aux: 1.6 }); add(x, 2.32, z - side * 1.5 + k, 0.8, 0.25, 1.2, KIND.light, [1, 0.9, 0.8], { aux: 3 }); } } }); };
  const ship = (): void => {
    const pal: Vec3[] = [[0.42, 0.06, 0.04], [0.03, 0.14, 0.32], [0.5, 0.22, 0.03], [0.05, 0.24, 0.13], [0.55, 0.54, 0.5], [0.34, 0.06, 0.16], [0.06, 0.26, 0.3], [0.48, 0.38, 0.05]]; cellsOf((ix, iy, iz) => {
      const x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, y = (iy + 1) * s.sy; if (iy === 1 && ix >= 3 && ix <= 18 && !has(ix, 2, iz)) { const n = r.int(2, 5) - (ix < 5 ? 1 : 0); for (let l = 0; l < n; l++) for (let j = 0; j < 3; j++) if (l < n - 1 || r.chance(0.75)) add(x, y + 0.7 + l * 2.62 + 1.3, z + (j - 1) * 2.36, 7.7, 2.58, 2.3, KIND.box, mul(r.pick(pal), r.range(0.8, 1.2)), { aux: 2.58 }); }
      if (iy === 1) for (const f of [4, 5]) if (open(ix, iy, iz, f) && ix > 5) onFace(ix, iy, iz, f, 0, s.sy + 0.55, -0.1, s.sx, 1.1, 0.06, KIND.rail, [0.6, 0.6, 0.58]);
      if (iy === 2 && !has(ix, 3, iz)) { for (const f of SIDES) if (open(ix, iy, iz, f)) edge(ix, iy, iz, f, s.sy + 0.5, 0.2, 1, 0.1, KIND.rail, [0.7, 0.7, 0.68]); if (ix === 19) { add(x, y + 1.5, z, s.sx * 0.7, 3, s.sz + 0.02, KIND.plain, [0.72, 0.72, 0.7]); add(x - s.sx * 0.352, y + 1.8, z, 0.1, 1.2, s.sz * 0.96, KIND.light, [0.5, 0.75, 0.8], { aux: 1.6 }); if (iz === 1) mast(x, y + 3, z + 3.5, 9); } if (ix === 21 && iz === 1) { add(x, y + 3, z + 3.5, 5, 6, 5, KIND.metal, s.tint); add(x, y + 5, z + 3.5, 5.1, 1.1, 5.1, KIND.metal, [0.6, 0.3, 0.05]); } }
      if (iy === 1 && ix === 1 && iz === 1) mast(x, y + 2.6, z + 3.5, 8);
    });
  };
  const glasshouse = (): void => { cellsOf((ix, _y, iz) => { const x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz; add(x, s.sy + 1.4, z, s.sz, 2.8, s.sx, KIND.glassroof, [0.4, 0.6, 0.45], { shape: 'wedge', yaw: ix ? Math.PI / 2 : -Math.PI / 2 }); if (iz % 2 === 0 && !ix) add(s.sx / 2 + x, s.sy + 3, z, 0.7, 0.5, 2.4, KIND.metal, [0.7, 0.7, 0.68]); }); };
  const parking = (): void => { cellsOf((ix, iy, iz) => { if (iy !== s.ny - 1) return; const x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, y = s.ny * s.sy; for (const f of SIDES) if (open(ix, iy, iz, f)) { edge(ix, iy, iz, f, s.sy + 0.52, -0.12, 1.05, 0.24, KIND.concrete, s.tint); } if (ix % 3 === 1 && iz % 3 === 0) { add(x + 4, y + 3.2, z + 4, 0.2, 6.4, 0.2, KIND.metal, STEEL, { shape: 'cyl' }); for (const k of [-0.7, 0.7]) add(x + 4 + k, y + 6.4, z + 4, 0.8, 0.14, 0.4, KIND.light, COOL, { aux: 20 }); } if (ix === 6 && iz === 6) { add(x, y + 2.2, z, 7.6, 4.4, 7.6, KIND.concrete, s.tint); add(x, y + 2.6, z + 3.84, 4, 2, 0.05, KIND.light, COOL, { aux: 1.8 }); } }); };
  const stand = (): void => {
    const D = s.nz * s.sz, H = s.ny * s.sy, i = s.id; for (let ix = 0; ix < 2; ix++) { at(ix, 2, 1); const x = (ix - 0.5) * 9.6; add(x, H + 2.6, 2.2, 10.2, 0.35, 15, KIND.metal, [0.78, 0.79, 0.8], { pitch: 0.12 }); add(x, H + 2.15, -4.9, 10, 0.22, 0.3, KIND.light, COOL, { aux: 9 }); for (const k of [-3.2, 1.6]) { beam(x + k, H - 5, D / 2 + 0.6, x + k, H + 3.4, 9.4, 0.4, KIND.metal, [0.7, 0.7, 0.72]); beam(x + k, H - 1, D / 2 - 1.5, x + k, H + 3.1, -3.6, 0.3, KIND.metal, [0.7, 0.7, 0.72]); } }
    if (i % 4 === 1) { at(0, 2, 1); add(0, H + 9, D / 2 + 1, 1.1, 24, 1.1, KIND.lattice, [0.62, 0.62, 0.62]); add(0, H + 22, D / 2 + 0.6, 9, 5, 0.6, KIND.metal, DARK, { pitch: 0.3 }); for (let a = 0; a < 5; a++) for (let b = 0; b < 3; b++) add((a - 2) * 1.7, H + 20.4 + b * 1.6, D / 2 + 0.1 - b * 0.5, 1.2, 1.1, 0.16, KIND.light, [0.92, 0.97, 1], { aux: 42, pitch: 0.3 }); add(0, H + 25, D / 2 + 0.6, 0.5, 0.5, 0.5, KIND.beacon, RED, { aux: 34, flags: FLAG.beacon }); }
  };
  /** Drying racks full of red sticks, on a trolley frame. Runs along local x. */
  const rack = (x: number, z: number, L: number, yaw: number): void => { const c: Vec3 = [0.20, 0.15, 0.10]; for (const y of [1.05, 2.65]) { add(x, y, z, L, 1.35, 0.5, KIND.sticks, [0.80, 0.06, 0.035], { yaw }); add(x, y + 0.72, z, L + 0.3, 0.12, 0.9, KIND.timber, [1, 1, 1], { yaw }); } const cs = Math.cos(yaw), sn = Math.sin(yaw); for (const e of [-0.5, 0, 0.5]) add(x + cs * e * L, 1.75, z - sn * e * L, 0.16, 3.5, 0.9, KIND.metal, c, { yaw }); add(x, 3.62, z, L + 0.8, 0.1, 1.9, KIND.corrugated, [0.42, 0.40, 0.36], { yaw, pitch: 0.12 }); };
  const crate = (x: number, y: number, z: number, q: number, yaw: number): void => add(x, y + q / 2, z, q, q, q, KIND.crate, mul([0.52, 0.34, 0.17], r.range(0.8, 1.2)), { yaw });
  /** The incident board. It flips to 0 by itself. */
  const board = (x: number, y: number, z: number, w: number): void => { add(x, y + w / 4, z, w, w / 2, 0.4, KIND.sign, [1, 1, 1], { aux: 2.6, seed: artSign('board') }); add(x, y + w / 2 + 0.3, z + 0.5, w * 0.9, 0.16, 0.5, KIND.light, WARM, { aux: 9 }); for (const k of [-0.36, 0.36]) { add(x + k * w, y + w / 4 - 0.6, z - 0.4, 0.3, w / 2 + 1.2, 0.3, KIND.metal, DARK); beam(x + k * w, y + w * 0.42, z - 0.4, x + k * w, y - 0.8, z - 0.4 - w * 0.22, 0.2, KIND.metal, DARK); } };
  /** Kaboom & Sons: saw-tooth roofs glowing at the approach, crates by the wall, racks between the sheds. */
  const explosives = (): void => {
    const D = (s.nz * s.sz) / 2, W = (s.nx * s.sx) / 2, H = s.ny * s.sy, big = s.nx > 3, red: Vec3 = [0.40, 0.035, 0.02], stone: Vec3 = [0.50, 0.46, 0.40]; cellsOf((ix, iy, iz) => {
      const x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, th = big ? 3.5 : 2.4;
      if (iy === s.ny - 1) { add(x, H + th / 2, z, s.sx, th, s.sz, KIND.sheet, big ? [0.30, 0.31, 0.32] : [0.34, 0.30, 0.27], { shape: 'wedge', yaw: Math.PI }); add(x, H + th * 0.52, z + s.sz / 2 + 0.03, s.sx - 0.5, th * 0.74, 0.1, KIND.works, [1, 0.70, 0.36], { aux: 2.2 }); add(x, H + th + 0.08, z + s.sz / 2 - 0.1, s.sx, 0.22, 0.5, KIND.metal, DARK); }
      for (const f of SIDES) if (open(ix, iy, iz, f)) { edge(ix, iy, iz, f, 0.6, 0.06, 1.2, 0.3, KIND.stone, stone); if (iy === s.ny - 1) edge(ix, iy, iz, f, H - 0.2, 0.12, 0.5, 0.45, KIND.stone, stone); onFace(ix, iy, iz, f, -width(f) / 2, s.sy / 2, 0.12, 0.8, s.sy, 0.34, KIND.brick, mul(s.tint, 0.9)); if (iy === 0 && !big && f === 4 && ix === s.nx >> 1) { onFace(ix, 0, iz, f, 0, 1.9, 0.12, 3.4, 3.8, 0.2, KIND.hazard, [1, 1, 1]); onFace(ix, 0, iz, f, 0, 1.75, 0.24, 2.7, 3.4, 0.16, KIND.corrugated, red); onFace(ix, 0, iz, f, 0, 4.3, 0.5, 0.5, 0.35, 0.5, KIND.beacon, RED, { aux: 30, flags: FLAG.beacon }); } }
    });
    at(s.nx >> 1, 0, s.nz - 1);
    if (big) {
      board(W * 0.5, H + 0.9, D + 0.6, 13); at(1, 0, s.nz - 1); add(-W * 0.45, H + 4.4, D + 0.5, 21, 5.25, 0.5, KIND.sign, [1, 1, 1], { aux: 4, seed: HERO_SIGNS[s.name] }); for (const k of [-0.42, 0, 0.42]) { add(-W * 0.45 + k * 21, H + 3, D + 0.1, 0.25, 6.6, 0.25, KIND.metal, DARK); beam(-W * 0.45 + k * 21, H + 6, D + 0.1, -W * 0.45 + k * 21, H, D - 3, 0.18, KIND.metal, DARK); }
      for (let ix = 0; ix < s.nx; ix++) { if (ix === s.nx >> 1) continue; at(ix, 0, s.nz - 1); const x = (ix + 0.5 - s.nx / 2) * s.sx; for (let n = r.int(1, 3), i = 0; i < n; i++) { const q = r.range(1.5, 2.1), u = x + (i - (n - 1) / 2) * 2.35, v = D + 1.5 + r.range(0, 0.7); crate(u, 0, v, q, r.range(-0.2, 0.2)); if (r.chance(0.6)) crate(u + 0.2, q, v, q * r.range(0.7, 0.95), r.range(-0.4, 0.4)); } }
      at(s.nx >> 1, 0, s.nz - 1); add(0, 2.6, D + 0.12, 5.6, 5.2, 0.2, KIND.hazard, [1, 1, 1]); add(0, 2.45, D + 0.24, 4.8, 4.8, 0.2, KIND.corrugated, red); add(0, 5.9, D + 1.4, 6.6, 0.25, 2.8, KIND.metal, DARK); add(0, 5.72, D + 1.4, 5.4, 0.08, 1.4, KIND.light, WARM, { aux: 7 }); add(-W * 0.55, 6.6, D + 0.2, 1, 1, 1, KIND.beacon, RED, { aux: 12, flags: FLAG.beacon });
      // pipes from the boiler house to its stacks
      for (const q of layout.structures) if (q.name === 'Factory Chimney' && Math.abs(q.x - s.x) < 60 && Math.abs(q.z - s.z) < 60) { const e = Math.sign(q.x - s.x), dz = q.z - s.z; at(e > 0 ? s.nx - 1 : 0, 0, s.nz - 1); beam(e * (W - 1), 7.4, D - 2, q.x - s.x - e * 1.6, 7.4, dz, 1.1, KIND.metal, [0.33, 0.28, 0.24]); }
    } else {
      add(0, H + 3.4, D + 0.35, 9.2, 2.3, 0.4, KIND.sign, [1, 1, 1], { aux: 3, seed: HERO_SIGNS[s.name] }); for (const k of [-3.6, 3.6]) add(k, H + 2, D, 0.2, 4, 0.2, KIND.metal, DARK);
      const next = layout.structures.some((q) => q !== s && q.name === s.name && Math.abs(q.z - s.z) < 1 && q.x > s.x && q.x - s.x < 40); if (next) { at(s.nx - 1, 0, s.nz >> 1); for (const z of [-4.6, -0.2, 4.2]) rack(W + 5, z, 6.8, 0); }
      at(0, 0, s.nz - 1); crate(-W + 1.4, 0, D + 1.5, 1.6, 0.1); crate(-W + 3.3, 0, D + 1.4, 1.5, -0.1); crate(-W + 2.2, 1.6, D + 1.4, 1.4, 0.25); at(s.nx - 1, 0, s.nz - 1); crate(W - 1.8, 0, D + 1.4, 1.7, -0.15);
    }
  };
  const turbineHall = (): void => { // roof monitor, ridge vents, gantry doors
    const H = s.ny * s.sy, W = s.nx * s.sx, D = s.nz * s.sz; cellsOf((ix, iy, iz) => { if (iy !== s.ny - 1 || iz !== s.nz >> 1) return; const x = (ix + 0.5 - s.nx / 2) * s.sx; add(x, H + 1.5, 0, s.sx, 3, D * 0.34, KIND.louvre, [0.42, 0.44, 0.46]); add(x, H + 3.1, 0, s.sx, 0.25, D * 0.40, KIND.metal, mul(s.tint, 0.7)); add(x, H + 1.5, D * 0.17 + 0.06, s.sx - 0.8, 1.5, 0.1, KIND.works, [1, 0.80, 0.52], { aux: 1.8 }); });
    at(0, 0, s.nz - 1); add(-W * 0.36, 3.4, D / 2 + 0.16, 6.2, 6.8, 0.24, KIND.corrugated, [0.10, 0.22, 0.26]); add(-W * 0.36, 7.1, D / 2 + 0.3, 6.8, 0.5, 0.5, KIND.hazard, [1, 1, 1]);
  };
  const barn = (): void => { // load-bearing
    const x = (0.5 - s.nx / 2) * s.sx, z = (s.nz * s.sz) / 2, white: Vec3 = [0.78, 0.76, 0.70]; house(false); for (const ix of [0, 1]) { at(ix, 0, s.nz - 1); const u = x + ix * s.sx, w = 2.5, h = 3.1; add(u, h / 2, z + 0.08, w * 2, h, 0.16, KIND.timber, [0.62, 0.16, 0.12]); for (const e of [-1, 1]) { beam(u + e * 0.12, 0.2, z + 0.24, u + e * (w - 0.1), h - 0.15, z + 0.24, 0.22, KIND.plain, white); beam(u + e * 0.12, h - 0.15, z + 0.24, u + e * (w - 0.1), 0.2, z + 0.24, 0.22, KIND.plain, white); add(u + e * (w - 0.05), h / 2, z + 0.2, 0.22, h, 0.12, KIND.plain, white); } add(u, h + 0.1, z + 0.2, w * 2 + 0.3, 0.24, 0.16, KIND.plain, white); }
    at(0, 0, s.nz - 1); add(0, 4.2, z + 0.3, 5.2, 1.3, 0.2, KIND.sign, [1, 1, 1], { aux: 2.2, seed: (ROW_SIGNS as readonly string[]).indexOf('A BARN') });
  };
  const boxes = (): void => { cellsOf((ix, iy, iz) => { if (has(ix, iy + 1, iz)) return; if (r.chance(0.12)) add((ix + 0.5 - s.nx / 2) * s.sx, (iy + 1) * s.sy + 0.05, (iz + 0.5 - s.nz / 2) * s.sz, 5.6, 0.12, 11, KIND.sheet, [0.04, 0.16, 0.3]); }); };

  for (s of layout.structures) {
    r = new Rng(s.seed * 31 + 7); cy = Math.cos(s.yaw); sy = Math.sin(s.yaw); if (isShell(s)) { plant(s, shells, { add, beam, at, layout }); continue; } if (isExplosives(s)) { explosives(); continue; }
    switch (s.style) {
      case 'house': if (s.name.startsWith('Barn')) barn(); else house(); break; case 'deck': deck(); break; case 'tank': tank(); break; case 'crane': if (isColumn(s)) column(); else gantry(); break; case 'canopy': if (isTransformer(s)) transformer(); else { forecourt(); heroSign(); } break;
      case 'ship': ship(); break; case 'greenhouse': glasshouse(); break; case 'parking': parking(); heroSign(); break; case 'stadium': stand(); break; case 'container': boxes(); break; case 'billboard': break;
      default: building(); if (STYLE_ID[s.style] <= 6) { crown(); heroSign(); } if (s.name === 'Turbine Hall') turbineHall(); if (s.name === 'Refinery Safety Office') { at(s.nx >> 1, 0, s.nz - 1); board(0, 3.0, (s.nz * s.sz) / 2 + 0.7, 8.4); }
    }
  }
  return { ...out, shells: shells.build() };
}
