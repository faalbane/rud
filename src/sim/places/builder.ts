/**
 * The workbench: everything a place is made of goes through here. It keeps count, keeps cars and lamp posts off ground that is taken or wet, and gives every block and every kit
 * luck of its own (`luck`), so that a change in one corner moves nothing in another.
 */
import { LIMITS, WATER_Y } from '../../config.ts';
import type { AirborneDef, AirborneType, BaseDef, BipedDef, BlockKind, BlockRecipe, GridDef, KitUse, LandField, Material, PickupDef, PickupType, PlaceDef, PlaceLayout, PropDef, PropType, Role, StructLook, StructStyle, StructureDef, Vec3, VehicleDef, VehicleType, VisitorDef, VisitorType, Zone } from '../../types.ts';
import { AIRBORNE, PAINTS, PROPS, STYLES, VEHICLES, VISITORS } from '../catalog.ts';
import { dcos, dsin, PI } from '../dmath.ts';
import { hash2, Rng } from '../rng.ts';
import { heightAt, shoreAt } from './land.ts';

/** How a block is filled. towers: one or two high ones. quad: four, back to back. rows: two terraces. ring: closed front around a court. sheds: a hall or two and a yard. houses: single ones with gardens. trees, bare: nothing to insure. */
export type Plan = 'towers' | 'quad' | 'rows' | 'ring' | 'sheds' | 'houses' | 'trees' | 'bare';
export interface Recipe extends BlockRecipe { plan: Plan; /** Share of kerb with a car at it. */ parked?: number; /** Metres per bay, 7.5 unless said otherwise. */ bay?: number; }
/** The eight signs, where they stand. `course`: the heading of the straight dive, degrees clockwise from local -Z; the two in the sky lie on it. */
export interface Signs { course: number; cash: readonly [Vec3, Vec3]; x2: Vec3; x4: Vec3; heartbreaker: Vec3; crashbreaker: Vec3; }
/** What a person writes for one place: the description everybody can read, and what only exists here. */
export interface Place {
  def: PlaceDef & { legend: Readonly<Record<string, Recipe>> };
  /** North-west corner of the block map. (0, 0) is the obvious target. */ x0: number; z0: number;
  signs: Signs;
  /** Lines with moving traffic, by index (axis 0: along x). 'all' = every one that is not a queue. */ flow: { 0: readonly number[] | 'all'; 2: readonly number[] | 'all' };
  /** Streets full of standing cars: axis, line index, from block, to block (inclusive), how full. */ queues: readonly (readonly [0 | 2, number, number, number, number])[];
  names?: Partial<Record<StructStyle, readonly string[]>>;
  palms?: boolean;
  /** Elevated roads by name: what stands on them if it is not the usual traffic, and what is to be said. */ decks?: Readonly<Record<string, { traffic?: readonly (readonly [VehicleType, number])[]; note?: string }>>;
  dress(b: Builder): void;
}
export interface Opts {
  name?: string; note?: string; hero?: boolean; y?: number; yaw?: number; tint?: Vec3; hp?: number; mat?: Material; look?: StructLook; role?: Role; /** Factor on the usual price. */ worth?: number; /** Dollars per cell, whatever its size. */ cell?: number;
  mask?: (ix: number, iy: number, iz: number) => boolean; explosive?: StructureDef['explosive'];
}

/** Priced by the piece. Everything else by volume: 380 m3 is an ordinary cell. */
const BY_PIECE = new Set<StructStyle>(['deck', 'tank', 'container', 'house', 'billboard', 'canopy', 'crane', 'greenhouse']);
/** These have a front and are really turned. The others are dealt out anew, so that they stay on the axes. */
const FRONT = new Set<StructLook>(['navy', 'hangar', 'watchtower', 'statue', 'hall', 'terminal', 'lattice', 'jet', 'saucer', 'bunker', 'monument']);
const TINTS: Record<StructStyle, Vec3[]> = {
  glass: [[0.16, 0.24, 0.32], [0.12, 0.2, 0.22], [0.22, 0.25, 0.3], [0.1, 0.13, 0.19], [0.26, 0.22, 0.17]], concrete: [[0.55, 0.52, 0.47], [0.62, 0.6, 0.57], [0.46, 0.45, 0.44], [0.6, 0.52, 0.42]],
  brick: [[0.42, 0.17, 0.11], [0.36, 0.21, 0.15], [0.5, 0.3, 0.19], [0.28, 0.14, 0.11], [0.55, 0.46, 0.36]], deco: [[0.66, 0.58, 0.45], [0.58, 0.54, 0.48], [0.5, 0.38, 0.27]], brutalist: [[0.4, 0.39, 0.37], [0.35, 0.34, 0.33]],
  retail: [[0.6, 0.55, 0.5], [0.35, 0.4, 0.42], [0.55, 0.32, 0.24], [0.25, 0.33, 0.3]], warehouse: [[0.36, 0.42, 0.46], [0.5, 0.48, 0.43], [0.42, 0.22, 0.17]], parking: [[0.5, 0.49, 0.47]], stadium: [[0.62, 0.63, 0.66]], deck: [[0.45, 0.44, 0.42]],
  tank: [[0.78, 0.78, 0.75]], container: [[0.5, 0.5, 0.5]], billboard: [[0.2, 0.2, 0.22]], canopy: [[0.8, 0.8, 0.8]], house: [[0.62, 0.57, 0.48], [0.5, 0.56, 0.6], [0.66, 0.62, 0.58], [0.55, 0.36, 0.28]], crane: [[0.75, 0.2, 0.08]], ship: [[0.13, 0.17, 0.24]],
  greenhouse: [[0.5, 0.62, 0.55]], cooling: [[0.66, 0.64, 0.6]], dome: [[0.72, 0.71, 0.68]], silo: [[0.62, 0.63, 0.6]],
};
const NAMES: Partial<Record<StructStyle, readonly string[]>> = {
  glass: ['Office Tower', 'Class-A Office Space', 'Consulting Firm', 'Hedge Fund', 'Law Offices', 'Venture Capital Office'], concrete: ['Apartment Block', 'Midrise Offices', 'Insurance Office', 'Hotel', 'Condo Building', 'Medical Billing Center'],
  brick: ['Walk-Up Apartments', 'Loft Building', 'Dentist Offices', 'Microbrewery', 'Podcast Studio', 'Converted Loft'], deco: ['Historic Tower', 'Grand Hotel', 'Old Money Building'], brutalist: ['Municipal Building', 'Records Office', 'Permit Office'],
  retail: ['Strip Mall', 'Mattress Store', 'Vape Shop', 'Nail Salon', 'Third-Wave Coffee', 'Axe Throwing Bar', 'Boba Shop', 'Pickleball Outlet', 'Laundromat', 'Bodega'], warehouse: ['Warehouse', 'Self Storage', 'Fulfillment Center', 'Functional Fitness Gym'],
  house: ['Starter Home ($1.9M)', 'Split-Level', 'Bungalow', 'Dream Home', 'HOA President’s House'], greenhouse: ['Greenhouse'],
};
export const COMMUTER: readonly (readonly [VehicleType, number])[] = [['sedan', 26], ['hatch', 18], ['suv', 20], ['taxi', 5], ['pickup', 10], ['van', 5], ['sports', 2]];
/** Vehicles beyond this belong to the crash (waves). */
export const FLEET = LIMITS.VEHICLES - 60;
const TILE = 48;

/** Steps back from the edge towards the top: [share of the height, cells in]. */
export const setback = (nx: number, ny: number, nz: number, tiers: readonly (readonly [number, number])[]) => (ix: number, iy: number, iz: number): boolean => {
  let inset = 0; for (const [frac, n] of tiers) if (iy >= frac * ny) inset = n;
  return ix >= inset && ix < nx - inset && iz >= inset && iz < nz - inset;
};

export class Builder {
  readonly def: Place['def']; readonly grid: GridDef;
  readonly structures: StructureDef[] = []; readonly vehicles: VehicleDef[] = []; readonly props: PropDef[] = []; readonly pickups: PickupDef[] = []; readonly airborne: AirborneDef[] = []; readonly visitors: VisitorDef[] = []; readonly zones: Zone[] = [];
  readonly tunnels: PlaceLayout['tunnels'] = []; readonly roles: Partial<Record<Role, number[]>> = {}; readonly blocks: BlockKind[]; readonly claimed = new Set<number>();
  /** Ordinary traffic of this place. */ readonly traffic: readonly (readonly [VehicleType, number])[];
  donut?: PlaceLayout['donut']; base?: BaseDef; biped?: BipedDef;
  rng: Rng; cells = 0;
  private x = 0; private z = 0; private t = 0; private price: number; private built = new Map<number, number[]>();

  constructor(readonly place: Place, readonly land: LandField) {
    const d = (this.def = place.def), rows = d.blocks.length, cols = d.blocks.reduce((a, r) => Math.max(a, r.length), 0);
    this.grid = { x0: place.x0, z0: place.z0, cols, rows, pitch: 96, road: 20 }; this.price = d.prices; this.rng = new Rng(d.seed);
    this.blocks = Array.from({ length: cols * rows }, (_, k) => d.legend[this.letter(k % cols, Math.floor(k / cols))]?.kind ?? 'park');
    this.traffic = (Object.keys(VEHICLES) as VehicleType[]).map((t) => [t, d.traffic.mix[t] ?? VEHICLES[t].weight] as const).filter((w) => w[1] > 0);
  }
  /** What the map says at (col, row); a space outside it. */
  letter(c: number, r: number): string { return this.def.blocks[r]?.[c] ?? ' '; }
  centre(c: number, r: number): [number, number] { return [this.grid.x0 + (c + 0.5) * 96, this.grid.z0 + (r + 0.5) * 96]; }
  /** A random stream that depends on the place and these two numbers only. */
  luck(a: number, b: number): Rng { return (this.rng = new Rng(Math.floor(hash2(this.def.seed ^ Math.imul(a + 77, 7919), b * 131 + 7) * 4294967296))); }
  /** What follows is placed relative to (x, z), turned left by t quarter turns; dearer by `worth`. */
  at(x: number, z: number, t = 0, worth = 1): this { this.x = x; this.z = z; this.t = t & 3; this.price = this.def.prices * worth; return this; }
  /** Takes a block out of the general filling and goes there. */
  claim(c: number, r: number, kind?: BlockKind, t = 0, worth = 1): this { this.claimed.add(c + this.grid.cols * r); if (kind) this.blocks[c + this.grid.cols * r] = kind; this.luck(c + 1, r + 1); const [x, z] = this.centre(c, r); return this.at(x, z, t, worth); }
  kit(u: KitUse, kind?: BlockKind): this { return this.claim(u.col, u.row, kind, u.turn ?? 0, u.worth ?? 1); }
  to(dx: number, dz: number): [number, number] { const t = this.t; return t === 0 ? [this.x + dx, this.z + dz] : t === 1 ? [this.x + dz, this.z - dx] : t === 2 ? [this.x - dx, this.z - dz] : [this.x - dz, this.z + dx]; }

  add(style: StructStyle, dx: number, dz: number, nx: number, ny: number, nz: number, sx: number, sy: number, sz: number, o: Opts = {}): StructureDef {
    const [x, z] = this.to(dx, dz), t = this.t, d = STYLES[style], X = nx, Z = nz, f = o.mask; let yaw = o.yaw ?? 0, solid = f;
    if (t && (o.yaw !== undefined || (o.look && FRONT.has(o.look)))) yaw += t * PI / 2;
    else if (t) { if (t !== 2) { [nx, nz] = [nz, nx]; [sx, sz] = [sz, sx]; } solid = f && ((ix, iy, iz) => t === 1 ? f(X - 1 - iz, iy, ix) : t === 2 ? f(X - 1 - ix, iy, Z - 1 - iz) : f(iz, iy, Z - 1 - ix)); }
    const cells = nx * ny * nz; let mask: Uint8Array | undefined;
    if (solid) { mask = new Uint8Array(cells); for (let iy = 0, k = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++, k++) mask[k] = solid(ix, iy, iz) ? 1 : 0; }
    const rng = this.rng, name = o.name ?? rng.pick(this.place.names?.[style] ?? NAMES[style] ?? [style]), tint = o.tint ?? rng.pick(TINTS[style]);
    const s: StructureDef = { id: this.structures.length, style, mat: o.mat ?? d.mat, name, note: o.note, x, y: o.y ?? 0, z, yaw, nx, ny, nz, sx, sy, sz, mask, cellValue: Math.round((o.cell ?? d.value * (o.worth ?? 1) * (BY_PIECE.has(style) ? 1 : (sx * sy * sz) / 380)) * this.price),
      hp: o.hp ?? d.hp, explosive: o.explosive, tint, seed: rng.int(1, 1e6), hero: o.hero ?? false, look: o.look, cell0: this.cells, cells };
    this.cells += cells; this.structures.push(s); if (o.role) (this.roles[o.role] ??= []).push(s.id);
    if (style !== 'deck' && s.y < 3) { const [ex, ez] = this.extent(s); for (let i = Math.floor((x - ex - 3) / TILE); i <= Math.floor((x + ex + 3) / TILE); i++) for (let j = Math.floor((z - ez - 3) / TILE); j <= Math.floor((z + ez + 3) / TILE); j++) { const k = i * 4096 + j, l = this.built.get(k); if (l) l.push(s.id); else this.built.set(k, [s.id]); } }
    return s;
  }
  /** Building in metres; bays near 7.5 m, two storeys (7.4 m) a level. */
  bldg(style: StructStyle, dx: number, dz: number, w: number, d: number, h: number, o: Opts = {}, bay = 7.5): StructureDef {
    const nx = Math.max(1, Math.round(w / bay)), nz = Math.max(1, Math.round(d / bay)), ny = Math.max(1, Math.round(h / 7.4)); return this.add(style, dx, dz, nx, ny, nz, w / nx, h / ny, d / nz, o);
  }
  private extent(s: StructureDef): [number, number] { const c = Math.abs(dcos(s.yaw)), n = Math.abs(dsin(s.yaw)), W = s.nx * s.sx / 2, D = s.nz * s.sz / 2; return [W * c + D * n, W * n + D * c]; }
  /** Does something stand here (within `gap` metres)? Roofs on posts do not count for cars. */
  taken(x: number, z: number, gap: number, roofs = true): boolean {
    for (const id of this.built.get(Math.floor(x / TILE) * 4096 + Math.floor(z / TILE)) ?? []) {
      const s = this.structures[id]; if (!roofs && s.style === 'canopy' && !s.look) continue;
      const ex = x - s.x, ez = z - s.z, c = dcos(s.yaw), n = dsin(s.yaw), lx = ex * c - ez * n, lz = ex * n + ez * c; if (Math.abs(lx) < s.nx * s.sx / 2 + gap && Math.abs(lz) < s.nz * s.sz / 2 + gap) return true;
    }
    return false;
  }
  wet(x: number, z: number, margin = 2): boolean { return shoreAt(this.land, x, z) < margin; }
  ground(x: number, z: number): number { return heightAt(this.land, x, z); }

  prop(type: PropType, dx: number, dz: number, yaw = 0, scale = 1, y = 0): void {
    const [x, z] = this.to(dx, dz); if (this.props.length >= LIMITS.PROPS || (y === 0 && (this.taken(x, z, 0.6) || this.wet(x, z)))) return;
    this.props.push({ id: this.props.length, type, x, y, z, yaw: yaw + this.t * PI / 2, scale, value: Math.round(PROPS[type].value * this.def.prices), label: PROPS[type].label });
  }
  paint(type: VehicleType): number {
    const r = this.rng; switch (type) {
      case 'taxi': return this.def.id === 'tokyo' ? r.pick([0x1d5c3a, 0x15171a, 0xe0b400]) : this.def.id === 'paris' || this.def.id === 'cern' ? r.pick([0x1b1d20, 0xd8dadc, 0x8d9297]) : 0xf2b705;
      case 'police': return this.def.id === 'paris' || this.def.id === 'cern' ? 0xf4f5f3 : 0x101216; case 'schoolbus': return 0xf0a202; case 'limo': return 0x0b0c0e; case 'bus': return this.def.id === 'paris' ? 0x5fb3a1 : 0xc8d3dc; case 'sports': return r.pick([0xd9180f, 0xf5c400, 0x0e6fd6, 0x38b000, 0xf26b0f]);
      case 'tanker': return 0xc9cdd1; case 'garbage': return 0x2f6b3a; case 'mixer': return 0xc4551a; case 'icecream': return 0xf6e7ee; case 'foodtruck': return 0xe8703a; case 'rv': return 0xe9e1d2; case 'forklift': return 0xf0b400; case 'semi': return r.pick([0x9b1c22, 0x173a6b, 0x16181b, 0x2f7f8a]);
      default: return r.pick(PAINTS);
    }
  }
  /** A standing car, nose towards -Z turned by yaw. Left out where something stands already, or water. */
  car(type: VehicleType, dx: number, dz: number, yaw: number, y = 0, color?: number): boolean {
    const [x, z] = this.to(dx, dz), a = yaw + this.t * PI / 2, L = VEHICLES[type].l / 2, n = dsin(a), c = dcos(a), paint = color ?? this.paint(type); if (this.vehicles.length >= FLEET) return false;
    if (y === 0) for (const k of [-1, 0, 1]) { const px = x - n * L * k, pz = z - c * L * k; if (this.taken(px, pz, 1.2, false) || this.wet(px, pz)) return false; }
    this.vehicles.push({ id: this.vehicles.length, type, mode: 0, x, y, z, yaw: a, axis: 0, dir: 1, speed: 0, lo: 0, hi: 1, color: paint, onDeck: y > 5 }); return true;
  }
  /** A field of cars: nx by nz, bay by bay, some missing. */
  lot(types: readonly (readonly [VehicleType, number])[], dx: number, dz: number, nx: number, nz: number, px: number, pz: number, full: number, yaw = 0, y = 0): void { for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (this.rng.chance(full)) this.car(this.rng.weighted(types), dx + (i - (nx - 1) / 2) * px, dz + (j - (nz - 1) / 2) * pz, yaw, y); }

  zone(id: string, name: string, hint: string, dx: number, dz: number, r: number, heat: number, icon: Zone['icon']): void { const [x, z] = this.to(dx, dz); this.zones.push({ id, name, hint, x, z, r, heat, icon }); }
  sign(stage: 'approach' | 'crash', type: PickupType, p: Vec3, label: string, value: number): void { this.pickups.push({ id: this.pickups.length, stage, type, x: p[0], y: p[1], z: p[2], r: stage === 'approach' ? 60 : 7.5, label, value }); }
  air(type: AirborneType, x: number, y: number, z: number, yaw = 0, o: Partial<AirborneDef> = {}): void { const d = AIRBORNE[type]; this.airborne.push({ id: this.airborne.length, type, x, y, z, r: d.r, yaw, value: d.value, label: d.label, note: d.note, ...o }); }
  visitor(type: VisitorType, leg: number, dash: number, path: Vec3[]): void { const d = VISITORS[type]; this.visitors.push({ id: this.visitors.length, type, r: d.r, value: d.value, label: d.label, note: d.note, path, leg, dash, phase: this.rng.int(0, path.length - 1) }); }

  /** Closes the book. */
  layout(): PlaceLayout {
    let x0 = this.grid.x0 - 110, x1 = this.grid.x0 + this.grid.cols * 96 + 110, z0 = this.grid.z0 - 110, z1 = this.grid.z0 + this.grid.rows * 96 + 110, y1 = 60, worth = 0;
    for (const s of this.structures) {
      const [ex, ez] = this.extent(s); x0 = Math.min(x0, s.x - ex - 10); x1 = Math.max(x1, s.x + ex + 10); z0 = Math.min(z0, s.z - ez - 10); z1 = Math.max(z1, s.z + ez + 10); y1 = Math.max(y1, s.y + s.ny * s.sy);
      let n = s.cells; if (s.mask) { n = 0; for (const m of s.mask) n += m; } worth += n * s.cellValue;
    }
    for (const v of this.vehicles) worth += VEHICLES[v.type].value; for (const p of this.props) worth += p.value;
    return { def: this.def, land: this.land, grid: this.grid, bounds: { x0, x1, y0: WATER_Y - 1, y1: y1 + 4, z0, z1 }, roads: this.def.roads, worth, roles: this.roles, seed: this.def.seed, structures: this.structures, totalCells: this.cells, vehicles: this.vehicles, props: this.props, pickups: this.pickups,
      airborne: this.airborne, visitors: this.visitors, zones: this.zones, tunnels: this.tunnels, blocks: this.blocks, donut: this.donut, base: this.base, biped: this.biped };
  }
}
