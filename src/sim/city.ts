import { CITY } from '../config.ts';
import type { AirborneDef, BaseDef, BipedDef, BlockKind, CityLayout, PickupDef, PropDef, PropType, SatelliteDef, SatelliteType, StructStyle, StructureDef, Vec3, VehicleDef, VehicleType, Zone, AirborneType, PickupType, VisitorDef, VisitorType } from '../types.ts';
import { AIRBORNE, PAINTS, PROPS, SATELLITES, STYLES, VEHICLES, VISITORS } from './catalog.ts';
import { dcos, dsin, PI } from './dmath.ts';
import { buildMoon } from './moon.ts';
import { DRY, groundHeight, WOODS } from './ground.ts';
import { Rng } from './rng.ts';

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
/** Block centre from column/row. */
export const blockCenter = (col: number, row: number): [number, number] => [CITY.X0 + (col + 0.5) * CITY.PITCH, CITY.Z0 + (row + 0.5) * CITY.PITCH];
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

type SOpts = Partial<Pick<StructureDef, 'name' | 'note' | 'y' | 'yaw' | 'cellValue' | 'hp' | 'explosive' | 'tint' | 'hero' | 'mat' | 'look'>> & { mask?: (ix: number, iy: number, iz: number) => boolean; valueMul?: number };

const TINTS: Record<StructStyle, Vec3[]> = {
  glass: [[0.16, 0.24, 0.32], [0.12, 0.2, 0.22], [0.22, 0.25, 0.3], [0.1, 0.13, 0.19], [0.26, 0.22, 0.17]],
  concrete: [[0.55, 0.52, 0.47], [0.62, 0.6, 0.57], [0.46, 0.45, 0.44], [0.6, 0.52, 0.42]],
  brick: [[0.42, 0.17, 0.11], [0.36, 0.21, 0.15], [0.5, 0.3, 0.19], [0.28, 0.14, 0.11], [0.55, 0.46, 0.36]],
  deco: [[0.66, 0.58, 0.45], [0.58, 0.54, 0.48], [0.5, 0.38, 0.27]],
  brutalist: [[0.4, 0.39, 0.37], [0.35, 0.34, 0.33]],
  retail: [[0.6, 0.55, 0.5], [0.35, 0.4, 0.42], [0.55, 0.32, 0.24], [0.25, 0.33, 0.3]],
  warehouse: [[0.36, 0.42, 0.46], [0.5, 0.48, 0.43], [0.42, 0.22, 0.17]],
  parking: [[0.5, 0.49, 0.47]], stadium: [[0.62, 0.63, 0.66]], deck: [[0.45, 0.44, 0.42]],
  tank: [[0.78, 0.78, 0.75]], container: [[0.5, 0.5, 0.5]], billboard: [[0.2, 0.2, 0.22]], canopy: [[0.8, 0.8, 0.8]],
  house: [[0.62, 0.57, 0.48], [0.5, 0.56, 0.6], [0.66, 0.62, 0.58], [0.55, 0.36, 0.28]],
  crane: [[0.75, 0.2, 0.08]], ship: [[0.13, 0.17, 0.24]], greenhouse: [[0.5, 0.62, 0.55]],
  cooling: [[0.66, 0.64, 0.6]], dome: [[0.72, 0.71, 0.68]], silo: [[0.62, 0.63, 0.6]],
};

const GENERIC: Partial<Record<StructStyle, string[]>> = {
  glass: ['Office Tower', 'Class-A Office Space', 'Consulting Firm', 'Hedge Fund', 'Law Offices', 'Venture Capital Office'],
  concrete: ['Apartment Block', 'Midrise Offices', 'Insurance Office', 'Hotel', 'Condo Building', 'Medical Billing Center'],
  brick: ['Walk-Up Apartments', 'Loft Building', 'Dentist Offices', 'Microbrewery', 'Podcast Studio', 'Converted Loft'],
  deco: ['Historic Tower', 'Grand Hotel', 'Old Money Building'],
  brutalist: ['Municipal Building', 'Records Office', 'Permit Office'],
  retail: ['Strip Mall', 'Mattress Store', 'Vape Shop', 'Nail Salon', 'Third-Wave Coffee', 'Axe Throwing Bar', 'Boba Shop', 'Pickleball Outlet', 'Laundromat', 'Bodega'],
  warehouse: ['Warehouse', 'Self Storage', 'Fulfillment Center', 'Functional Fitness Gym'],
  house: ['Starter Home ($1.9M)', 'Split-Level', 'Bungalow', 'Dream Home', 'HOA President’s House'],
  greenhouse: ['Greenhouse'],
};

export function buildCity(seed: number = CITY.SEED): Omit<CityLayout, 'def' | 'land' | 'grid' | 'bounds' | 'roads' | 'worth' | 'roles'> {
  const rng = new Rng(seed);
  const structures: StructureDef[] = [];
  const vehicles: VehicleDef[] = [];
  const props: PropDef[] = [];
  let cell0 = 0;
  const blocks: BlockKind[] = new Array(CITY.COLS * CITY.ROWS).fill('city');

  const add = (style: StructStyle, x: number, z: number, nx: number, ny: number, nz: number, sx: number, sy: number, sz: number, o: SOpts = {}): StructureDef => {
    const cells = nx * ny * nz, d = STYLES[style];
    let mask: Uint8Array | undefined;
    if (o.mask) {
      mask = new Uint8Array(cells);
      for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) mask[ix + nx * (iz + nz * iy)] = o.mask(ix, iy, iz) ? 1 : 0;
    }
    const def: StructureDef = {
      id: structures.length, style, mat: o.mat ?? d.mat, name: o.name ?? rng.pick(GENERIC[style] ?? [style]), note: o.note,
      x, y: o.y ?? 0, z, yaw: o.yaw ?? 0, nx, ny, nz, sx, sy, sz, mask,
      cellValue: Math.round((o.cellValue ?? d.value * (o.valueMul ?? 1)) * (sx * sy * sz) / (style === 'deck' || style === 'tank' || style === 'container' || style === 'house' || style === 'billboard' || style === 'canopy' || style === 'crane' || style === 'greenhouse' || o.cellValue !== undefined ? sx * sy * sz : 380)),
      hp: o.hp ?? d.hp, explosive: o.explosive, tint: o.tint ?? rng.pick(TINTS[style]), seed: rng.int(1, 1e6), hero: o.hero ?? false, look: o.look, cell0, cells,
    };
    cell0 += cells;
    structures.push(def);
    return def;
  };
  /** Building sized in metres; picks cell counts near 7.5m bays and 7.4m (two-storey) levels. */
  const bldg = (style: StructStyle, x: number, z: number, w: number, d: number, h: number, o: SOpts = {}) => {
    const nx = Math.max(1, Math.round(w / 7.5)), nz = Math.max(1, Math.round(d / 7.5)), ny = Math.max(1, Math.round(h / 7.4));
    return add(style, x, z, nx, ny, nz, w / nx, h / ny, d / nz, o);
  };
  const setback = (nx: number, ny: number, nz: number, tiers: [number, number][]) => (ix: number, iy: number, iz: number) => {
    let inset = 0;
    for (const [frac, n] of tiers) if (iy >= frac * ny) inset = n;
    return ix >= inset && ix < nx - inset && iz >= inset && iz < nz - inset;
  };
  const prop = (type: PropType, x: number, z: number, yaw = 0, scale = 1, y = 0) => {
    const ex = (x + 288) / 84, ez = (z + 96) / 72;
    if (ex * ex + ez * ez < 1) return; // keep the stadium clear
    props.push({ id: props.length, type, x, y, z, yaw, scale, value: PROPS[type].value, label: PROPS[type].label });
  };
  const car = (type: VehicleType, x: number, z: number, yaw: number, y = 0, color?: number) => {
    const c = color ?? paint(type);
    vehicles.push({ id: vehicles.length, type, mode: 0, x, y, z, yaw, axis: 0, dir: 1, speed: 0, lo: 0, hi: 1, color: c, onDeck: y > 5 });
  };
  const paint = (type: VehicleType): number => type === 'taxi' ? 0xf2b705 : type === 'police' ? 0x101216 : type === 'schoolbus' ? 0xf0a202 : type === 'limo' ? 0x0b0c0e
    : type === 'bus' ? 0xc8d3dc : type === 'sports' ? rng.pick([0xd9180f, 0xf5c400, 0x0e6fd6, 0x38b000, 0xf26b0f]) : type === 'tanker' ? 0xc9cdd1 : type === 'garbage' ? 0x2f6b3a
    : type === 'mixer' ? 0xc4551a : type === 'icecream' ? 0xf6e7ee : type === 'foodtruck' ? 0xe8703a : type === 'rv' ? 0xe9e1d2 : type === 'forklift' ? 0xf0b400 : type === 'semi' ? rng.pick([0x9b1c22, 0x173a6b, 0x16181b, 0x2f7f8a]) : rng.pick(PAINTS);
  const traffic: (readonly [VehicleType, number])[] = (Object.keys(VEHICLES) as VehicleType[]).filter((t) => VEHICLES[t].weight > 0).map((t) => [t, VEHICLES[t].weight] as const);
  const commuter: (readonly [VehicleType, number])[] = [['sedan', 26], ['hatch', 18], ['suv', 20], ['taxi', 5], ['pickup', 10], ['van', 5], ['sports', 2]];

  // ── Hand-placed districts ────────────────────────────────────────────────────────────────
  const set = (c: number, r: number, k: BlockKind) => { blocks[c + CITY.COLS * r] = k; };
  const used = new Set<number>();
  const claim = (c: number, r: number, k: BlockKind = 'city') => { used.add(c + CITY.COLS * r); set(c, r, k); return blockCenter(c, r); };

  { // Tallest thing in town. (col 5,row 3)
    const [x, z] = claim(5, 3, 'plaza');
    add('glass', x, z, 5, 32, 5, 7.6, 7.4, 7.6, { name: 'AI Startup HQ', note: 'Pre-revenue. Pre-product. Post-building.', hero: true, tint: [0.1, 0.16, 0.24], valueMul: 1.5, mask: setback(5, 32, 5, [[0.62, 1], [0.88, 2]]) });
    for (const [dx, dz] of [[-30, -30], [30, -30], [-30, 30], [30, 30]]) prop('billboardpost', x + dx, z + dz, 0);
  }
  { // Twin of nothing: one slim luxury tower. (col 4,row 4)
    const [x, z] = claim(4, 4);
    add('concrete', x - 14, z, 3, 30, 3, 7, 7.4, 7, { name: 'Luxury Condos (all vacant)', note: '0 residents displaced. 312 LLCs displaced.', hero: true, tint: [0.72, 0.7, 0.67], valueMul: 2.6 });
    bldg('retail', x + 20, z, 22, 58, 7.4, { name: 'Members-Only Salad Bar' });
  }
  { // (col 5,row 5) deco icon with setbacks
    const [x, z] = claim(5, 5);
    add('deco', x, z, 7, 21, 7, 7.4, 7.4, 7.4, { name: 'First National Bank of Oops', note: 'FDIC insured up to $250,000', hero: true, valueMul: 1.5, mask: setback(7, 21, 7, [[0.35, 1], [0.66, 2], [0.9, 3]]) });
  }
  { // (col 6,row 4) crypto + NFT
    const [x, z] = claim(6, 4);
    add('glass', x + 12, z - 4, 4, 20, 5, 7.5, 7.4, 7.5, { name: 'Crypto Exchange', note: 'Funds are safe. Building is not.', hero: true, tint: [0.3, 0.22, 0.06], valueMul: 1.4 });
    bldg('retail', x - 22, z, 20, 40, 7.4, { name: 'NFT Gallery', note: 'Assessed damage: $0', hero: true, cellValue: 0, tint: [0.75, 0.75, 0.78] });
  }
  { // (col 4,row 2) consulting
    const [x, z] = claim(4, 2);
    add('glass', x, z + 4, 6, 24, 4, 7.6, 7.4, 7.6, { name: 'Management Consultants', note: 'They recommend a new building. $4M.', hero: true, valueMul: 1.3 });
  }
  { // (col 6,row 2) brutalist permit office
    const [x, z] = claim(6, 2, 'plaza');
    add('brutalist', x, z, 8, 9, 6, 7.8, 7.4, 7.8, { name: 'Department of Permits', note: 'Demolition permit: still pending', hero: true, mask: (ix, iy) => iy < 2 ? ix > 1 && ix < 6 : iy > 6 || ix % 7 !== 6 });
  }
  { // Stadium: 2x2 blocks (cols 1-2, rows 2-3)
    const [x0, z0] = claim(1, 2, 'stadium'); claim(2, 2, 'stadium'); claim(1, 3, 'stadium'); claim(2, 3, 'stadium');
    const cx = x0 + 48, cz = z0 + 48, N = 24;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * PI * 2, rx = 70, rz = 58;
      const px = cx + rx * dcos(a), pz = cz + rz * dsin(a);
      add('stadium', px, pz, 2, 3, 2, 8.9, 7.2, 8, { name: 'Stadium', note: 'Home team was losing anyway', hero: i === 6, yaw: -a + PI / 2, tint: [0.62, 0.63, 0.66], valueMul: 0.9 });
    }
  }
  { // Central park + the World's Largest Donut diner (col 3,row 5)
    claim(3, 4, 'park'); const [x, z] = claim(3, 5, 'park');
    bldg('retail', x, z + 10, 26, 16, 6, { name: 'Donut Diner', note: 'Now 100% hole', hero: true, tint: [0.75, 0.4, 0.5] });
  }
  { // Refinery & tank farm (cols 8-9, rows 5-6)
    for (const [c, r] of [[8, 5], [9, 5], [8, 6], [9, 6]] as const) claim(c, r, 'refinery');
    const [x, z] = blockCenter(8, 5), cx = x + 48, cz = z + 48;
    const T = (dx: number, dz: number, w: number, h: number, p: number) => add('tank', cx + dx, cz + dz, 1, 1, 1, w, h, w, { name: 'Refinery Storage Tank', hero: dx < -60, explosive: { kind: 'tank', power: p, radius: p * 13 + 14, delay: 0.16 }, cellValue: Math.round(140_000 * w * h / 2) });
    for (const [dx, dz] of [[-64, -58], [-27, -62], [28, -60], [61, -56], [-64, -25], [62, -23]] as const) T(dx, dz, 24, 15, 3.4);
    for (const [dx, dz] of [[-60, 34], [-34, 34], [-60, 60], [-34, 60]] as const) T(dx, dz, 17, 17, 2.6);
    bldg('warehouse', cx - 29, cz - 30, 26, 24, 22, { name: 'Cracking Unit', note: 'It cracked', explosive: { kind: 'gas', power: 2.4, radius: 34, delay: 0.3 } });
    for (let i = 0; i < 3; i++) add('crane', cx + 18 + i * 21, cz + 32, 1, 6, 1, 6, 8, 6, { name: 'Distillation Column', tint: [0.7, 0.7, 0.68], explosive: { kind: 'gas', power: 1.8, radius: 24, delay: 0.25 } });
    bldg('brick', cx + 56, cz + 58, 22, 22, 7.4, { name: 'Refinery Safety Office', note: 'Days since last incident: 0', hero: true });
    for (let i = 0; i < 5; i++) car('tanker', cx + 15 + i * 6, cz + 60, 0);
  }
  { // Fireworks warehouse (col 9,row 3)
    const [x, z] = claim(9, 3, 'lot');
    bldg('warehouse', x, z - 8, 58, 34, 11, { name: 'Fireworks Warehouse', note: 'Cultural event', hero: true, tint: [0.62, 0.12, 0.1], explosive: { kind: 'fireworks', power: 2.2, radius: 34, delay: 0.2 }, valueMul: 2 });
    for (let i = 0; i < 6; i++) car(i % 2 ? 'boxtruck' : 'van', x - 24 + i * 9, z + 24, 0);
  }
  { // TNT factory (col 9,row 4)
    const [x, z] = claim(9, 4, 'refinery');
    bldg('brick', x, z - 12, 52, 28, 11, { name: 'TNT Factory', note: 'Smoking area: relocated', hero: true, tint: [0.42, 0.17, 0.11], hp: 0.7, valueMul: 2.4, explosive: { kind: 'tnt', power: 5.6, radius: 75, delay: 0.35 } });
    for (let i = 0; i < 3; i++) bldg('brick', x - 25 + i * 25, z + 24, 15, 15, 7.4, { name: 'Dynamite Shed', note: i === 1 ? 'Please do not throw rockets' : undefined, hp: 0.6, valueMul: 2, explosive: { kind: 'tnt', power: 2.6, radius: 34, delay: 0.25 } });
    for (const d of [-32, 32]) add('brick', x + d, z + 6, 1, 6, 1, 5, 6, 5, { name: 'Factory Chimney', hp: 0.7 });
    for (let i = 0; i < 4; i++) car('boxtruck', x - 12 + i * 8, z + 9, PI / 2);
  }
  { // Nuclear power plant (col 9,row 2)
    const [x, z] = claim(9, 2, 'substation'), ring = (ix: number, _iy: number, iz: number) => ix !== 1 || iz !== 1;
    for (const d of [-20, 20]) add('cooling', x + d, z + 21, 3, 8, 3, 9, 7, 9, { name: 'Cooling Tower', note: d < 0 ? 'Now cooling the parking lot' : undefined, hero: d < 0, mask: ring });
    add('dome', x - 20, z - 20, 2, 2, 2, 11, 10, 11, { name: 'Nuclear Power Plant', note: 'Unscheduled maintenance', hero: true });
    bldg('warehouse', x + 17, z - 22, 38, 24, 14, { name: 'Turbine Hall', note: 'Now with 100% more half-life', hero: true, tint: [0.5, 0.55, 0.6], valueMul: 5 });
    for (let i = 0; i < 3; i++) car('van', x - 4 + i * 5, z - 3, 0);
  }
  { // Definitely a farm (col 8,row 0)
    const [x, z] = claim(8, 0, 'suburb');
    add('silo', x, z, 1, 4, 1, 14, 7, 14, { name: 'Grain Silo', note: 'Definitely grain', hero: true });
    add('house', x - 26, z + 20, 2, 2, 3, 7, 4.5, 6, { name: 'Barn (load-bearing)', tint: [0.45, 0.13, 0.1], mask: (ix, iy, iz) => iy === 0 || (iz === 1 && ix < 2) });
    for (let i = 0; i < 2; i++) car('pickup', x + 18 + i * 6, z + 24, 0.3);
    for (const [dx, dz] of [[-30, -28], [30, -30], [32, 2], [-32, -4]] as const) prop('tree', x + dx, z + dz, rng.range(0, 6), rng.range(1, 1.5));
  }
  { // Substation (col 9,row 1)
    const [x, z] = claim(9, 1, 'substation');
    for (let i = 0; i < 6; i++) add('canopy', x - 22 + (i % 3) * 22, z - 14 + (i > 2 ? 28 : 0), 1, 1, 1, 7, 6, 7, { name: 'Power Transformer', tint: [0.45, 0.5, 0.48], cellValue: 7_400_000, explosive: { kind: 'transformer', power: 1.2, radius: 18, delay: 0.12 }, hero: i === 4, note: 'City-wide microwave clocks: 12:00' });
  }
  { // Data center (col 7,row 6)
    const [x, z] = claim(7, 6);
    bldg('warehouse', x, z, 62, 58, 18, { name: 'Data Center', note: 'All of your group chats. Gone.', hero: true, tint: [0.5, 0.53, 0.56], valueMul: 11 });
  }
  { // Luxury dealership (col 6,row 6)
    const [x, z] = claim(6, 6, 'lot');
    bldg('retail', x, z - 20, 50, 20, 7.4, { name: 'Supercar Dealership', note: '0% APR', hero: true, tint: [0.7, 0.7, 0.72], valueMul: 2 });
    for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) car('sports', x - 25 + i * 7, z + 4 + j * 10, PI * 0.12);
    prop('tubeman', x - 32, z + 34); prop('tubeman', x + 32, z + 34);
  }
  { // Port (cols 0-1, row 7) containers + cranes + ship
    const [x, z] = claim(0, 7, 'port'); claim(1, 7, 'port'); claim(0, 6, 'port');
    for (let i = 0; i < 8; i++) add('container', x - 28 + (i % 4) * 18.5 + (i > 3 ? 96 : 0), z - 4, 1, 4, 3, 6.1, 2.6, 12.2, { name: 'Shipping Containers', note: i === 2 ? 'Your package was in there' : undefined, mask: (_a, iy, iz) => iy < 2 + ((i * 5 + iz * 3) % 3) });
    const [x6, z6] = blockCenter(0, 6);
    for (let i = 0; i < 4; i++) add('container', x6 - 24 + i * 16, z6, 1, 5, 4, 6.1, 2.6, 12.2, { name: 'Shipping Containers', mask: (_a, iy, iz) => iy < 2 + ((i * 7 + iz * 5) % 4) });
    for (let i = 0; i < 3; i++) add('crane', x - 20 + i * 64, CITY.SHORE_Z - 8, 1, 7, 2, 7, 8, 9, { name: 'Gantry Crane', note: 'Lead time: 4 years', hero: i === 1 });
    add('ship', x + 40, CITY.SHORE_Z + 30, 22, 3, 4, 8, 6.5, 7, { name: 'Container Ship', note: 'Still faster than the canal', hero: true, y: -3, mask: (ix, iy) => iy < 2 || ix > 18 });
    for (let i = 0; i < 6; i++) car('forklift', x - 26 + i * 24, z + 26, rng.range(0, 6));
    for (let i = 0; i < 4; i++) car('semi', x6 - 28 + i * 18, z6 + 37, PI / 2);
  }
  { // Parking structures: stuffed with cars on the roof
    for (const [c, r] of [[7, 3], [3, 2], [5, 6]] as const) {
      const [x, z] = claim(c, r);
      const s = add('parking', x, z, 7, 4, 7, 8, 6.4, 8, { name: 'Parking Garage', note: 'Lost ticket fee: $45', hero: c === 7 });
      for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) if (rng.chance(0.62)) car(rng.weighted(commuter), x - 24 + i * 6, z - 22.5 + j * 15, 0, s.ny * s.sy);
    }
  }
  { // Gas stations
    for (const [c, r] of [[2, 5], [7, 1], [3, 7], [6, 7]] as const) {
      const [x, z] = claim(c, r, 'lot');
      add('canopy', x + 6, z + 14, 3, 1, 2, 8, 6, 8, { name: 'Gas Station', note: '$6.49 / gallon', hero: c === 3, tint: [0.85, 0.2, 0.12], explosive: { kind: 'gas', power: 2.7, radius: 36, delay: 0.14 } });
      bldg('retail', x + 4, z - 22, 44, 16, 6, { name: 'Gas Station Sushi', note: 'Honestly, a mercy' });
      for (let i = 0; i < 4; i++) car(rng.weighted(commuter), x - 2 + (i % 2) * 14, z + 10 + (i > 1 ? 9 : 0), 0);
      if (c !== 2) car('tanker', x - 26, z + 6, 0);
    }
  }
  { // Suburb (row 0)
    for (const c of [6, 7, 9]) {
      const [x, z] = claim(c, 0, 'suburb');
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const hx = x - 25 + i * 25, hz = z - 18 + j * 36;
        add('house', hx, hz, 2, 2, 2, 6, 3.6, 5.6, { yaw: 0, name: undefined, mask: (_ix, iy, iz) => iy === 0 || iz === (j ? 1 : 0) });
        if (rng.chance(0.75)) car(rng.weighted(commuter), hx + 9.5, hz, 0);
        prop('tree', hx - 9, hz + (j ? 10 : -10), rng.range(0, 6), rng.range(0.8, 1.3));
        prop('mailbox', hx + 6, hz + (j ? 14 : -14));
      }
    }
  }
  { // Mall + greenhouse
    const [x, z] = claim(2, 1); bldg('retail', x, z, 66, 60, 12, { name: 'Dying Mall', note: 'We put it out of its misery', hero: true, valueMul: 0.8 });
    const [x2, z2] = claim(0, 1, 'park');
    for (let i = 0; i < 3; i++) add('greenhouse', x2 - 22 + i * 22, z2, 2, 1, 6, 8, 6, 8, { name: 'Botanical Garden' });
  }

  // ── Fill the rest procedurally by distance to downtown ───────────────────────────────────
  for (let r = 0; r < CITY.ROWS; r++) for (let c = 0; c < CITY.COLS; c++) {
    if (used.has(c + CITY.COLS * r)) continue;
    const [x, z] = blockCenter(c, r);
    const d = Math.sqrt((x - 40) * (x - 40) + (z + 20) * (z + 20)) / 480;
    const inner = 34;
    if (d < 0.42) { // downtown: 1-2 big towers
      const two = rng.chance(0.6);
      if (two) for (const sx of [-1, 1]) {
        const style = rng.weighted<StructStyle>([['glass', 5], ['concrete', 3], ['deco', 2]]);
        bldg(style, x + sx * 18.5, z, rng.range(24, 30), rng.range(36, 60), rng.range(70, 150) * (c === 5 && r === 4 ? 0.6 : 1)); // keep the view of the headquarters
      } else {
        const ny = rng.int(12, 22);
        add(rng.weighted<StructStyle>([['glass', 5], ['deco', 3]]), x, z, 6, ny, 6, 7.6, 7.4, 7.6, { mask: rng.chance(0.6) ? setback(6, ny, 6, [[0.55, 1], [0.85, 2]]) : undefined });
      }
    } else if (d < 0.72) { // midtown: 4 buildings
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        if (rng.chance(0.08)) { for (let i = 0; i < 6; i++) car(rng.weighted(commuter), x + sx * 17 - 8 + (i % 3) * 7, z + sz * 17 + (i > 2 ? 7 : -7), 0); continue; }
        const style = rng.weighted<StructStyle>([['brick', 4], ['concrete', 4], ['glass', 2], ['retail', 1.5], ['brutalist', 0.6]]);
        const w = rng.range(26, 32), dd = rng.range(26, 32);
        bldg(style, x + sx * (inner - w / 2), z + sz * (inner - dd / 2), w, dd, style === 'retail' ? 7.4 : rng.range(20, 60) * (1.15 - d * 0.6));
      }
    } else { // edge: low retail/warehouse/walk-ups
      const n = rng.int(2, 3);
      for (let i = 0; i < n; i++) {
        const w = 66 / n - 4;
        const style = rng.weighted<StructStyle>([['brick', 4], ['retail', 4], ['warehouse', 3], ['concrete', 1]]);
        const sz = rng.chance(0.5) ? 1 : -1, dd = rng.range(26, 46);
        bldg(style, x - 33 + (i + 0.5) * (66 / n), z + sz * (inner - dd / 2), w, dd, style === 'retail' || style === 'warehouse' ? rng.range(7, 13) : rng.range(14, 28));
        if (rng.chance(0.6)) for (let k = 0; k < 3; k++) car(rng.weighted(commuter), x - 33 + (i + 0.5) * (66 / n) - 6 + k * 6, z - sz * 24, 0);
      }
    }
  }

  // ── Elevated freeway along the waterfront, jammed ────────────────────────────────────────
  for (let i = 0; i < 8; i++) add('deck', -560 + (i + 0.5) * 140, CITY.FREEWAY_Z, 10, 1, 2, 14, 3, CITY.FREEWAY_W / 2, { y: CITY.FREEWAY_Y - 3, name: 'Elevated Freeway', note: 'Under construction since 1987', hero: i === 4 });
  for (let lane = 0; lane < 6; lane++) {
    const dir = lane < 3 ? -1 : 1, zc = CITY.FREEWAY_Z + (lane - 2.5) * 3.7 + (lane < 3 ? -0.9 : 0.9);
    let x = -548 + rng.range(0, 10);
    while (x < 536) {
      const type = rng.weighted(traffic), L = VEHICLES[type].l;
      x += L / 2;
      if (x + L / 2 > 545) break;
      vehicles.push({ id: vehicles.length, type, mode: 2, x, y: CITY.FREEWAY_Y, z: zc, yaw: dir > 0 ? -PI / 2 : PI / 2, axis: 0, dir: dir as 1 | -1, speed: 1.6, lo: -552, hi: 552, color: paint(type), onDeck: true });
      x += L / 2 + (rng.chance(0.24) ? rng.range(12, 34) : rng.range(2.2, 6));
    }
  }

  // ── Street traffic. Constant 12 m/s with an 8 s signal cycle: N-S platoons and E-W platoons occupy
  //    alternating 48 m windows, so nothing ever collides until the player arrives. ─────────────
  const V = 12, P = CITY.PITCH;
  const lanes = (road: number, axis: 0 | 2, lo: number, hi: number, density: number) => {
    for (const lane of [-1.75, -5.1, 1.75, 5.1]) {
      const dir: 1 | -1 = (axis === 2 ? lane < 0 : lane > 0) ? 1 : -1; // drive on the right
      const phase0 = axis === 2 ? 0 : 48;
      const span = Math.round((hi - lo) / P) * P;
      for (let k = 0; k < span / P; k++) {
        let q = 7 + rng.range(0, 4);
        while (q < 42) {
          const type = rng.weighted(traffic), L = VEHICLES[type].l;
          if (q + L > 45) break;
          if (rng.chance(density)) {
            // crossing time of road line j (at X0/Z0 + jP): (line - p)/(dir V) mod 8 must be inside this axis' window
            const u = k * P + phase0 + q + L / 2;
            const p = dir > 0 ? lo + (((span - u) % span) + span) % span : lo + (u % span);
            vehicles.push({ id: vehicles.length, type, mode: 1, x: axis === 0 ? p : road + lane, y: 0, z: axis === 2 ? p : road + lane, yaw: axis === 0 ? (dir > 0 ? -PI / 2 : PI / 2) : dir > 0 ? PI : 0, axis, dir, speed: V, lo, hi: lo + span, color: paint(type), onDeck: false });
          }
          q += L + rng.range(3, 7);
        }
      }
    }
  };
  for (let i = 0; i <= CITY.COLS; i++) { const near = 1 - Math.abs(i - 5.4) / 6; lanes(CITY.X0 + i * P, 2, CITY.Z0 - P, CITY.Z0 + (CITY.ROWS) * P, 0.1 + 0.22 * near); }
  for (let j = 0; j <= CITY.ROWS; j++) { const near = 1 - Math.abs(j - 4) / 5; lanes(CITY.Z0 + j * P, 0, CITY.X0 - P, CITY.X0 + (CITY.COLS + 1) * P, 0.1 + 0.2 * near); }

  // ── Kerbside parking ─────────────────────────────────────────────────────────────────────
  for (let i = 0; i <= CITY.COLS; i++) for (let j = 0; j < CITY.ROWS; j++) for (const side of [-1, 1]) for (let k = 0; k < 8; k++) {
    if (!rng.chance(0.13)) continue;
    const kz = CITY.Z0 + j * P + 20 + k * 7.6;
    if (i === 2 && kz > -188 && kz < -4) continue; // stadium underpass
    if (i === 1 && j >= 6) continue;                // port gates
    const t = rng.weighted(commuter);
    car(t, CITY.X0 + i * P + side * 8.6, kz, side > 0 ? 0 : PI);
  }

  // ── Street furniture ─────────────────────────────────────────────────────────────────────
  for (let i = 0; i <= CITY.COLS; i++) for (let j = 0; j <= CITY.ROWS; j++) {
    const x = CITY.X0 + i * P, z = CITY.Z0 + j * P;
    prop('signal', x + 11.2, z + 11.2, 0); prop('signal', x - 11.2, z - 11.2, PI);
    if (j < CITY.ROWS) for (const s of [-1, 1]) for (const f of [0.3, 0.7]) prop('lamp', x + s * 11, z + P * f, s > 0 ? PI : 0);
    if (i < CITY.COLS) for (const s of [-1, 1]) prop('lamp', x + P * 0.5, z + s * 11, s > 0 ? PI / 2 : -PI / 2);
    if (j < CITY.ROWS && rng.chance(0.75)) prop('hydrant', x + 11.4, z + 24);
    if (j < CITY.ROWS) for (let k = 0; k < 4; k++) if (rng.chance(0.42)) prop(j === 7 ? 'palm' : 'tree', x - 12.2, z + 20 + k * 17, rng.range(0, 6), rng.range(0.75, 1.15));
    if (i < CITY.COLS && j < CITY.ROWS) {
      const T: (readonly [PropType, number])[] = [['trash', 3], ['bench', 2.4], ['meter', 3], ['mailbox', 1], ['hotdog', 1.3], ['planter', 2], ['scooter', 2.6], ['umbrella', 1.2], ['portapotty', 0.4]];
      const n = rng.int(2, 5);
      for (let k = 0; k < n; k++) { const t = rng.weighted(T); prop(t, x + 12.2, z + rng.range(18, 80), PI / 2); }
    }
  }
  for (const [c, r] of [[3, 4], [3, 5], [0, 1]] as const) { const [x, z] = blockCenter(c, r); for (let k = 0; k < 26; k++) { const px = x + rng.range(-34, 34), pz = z + rng.range(-34, 34); if (r === 5 && Math.abs(px - x) < 20 && pz > z - 24 && pz < z + 22) continue; if (c === 0 && Math.abs(pz - z) < 27) continue; prop('tree', px, pz, rng.range(0, 6), rng.range(0.9, 1.7)); } }
  for (let k = 0; k < 46; k++) prop('palm', -540 + k * 24, CITY.SHORE_Z - 13, 0, rng.range(0.9, 1.2));

  // ── Pickups ──────────────────────────────────────────────────────────────────────────────
  const pickups: PickupDef[] = [];
  const pick = (stage: 'orbit' | 'approach', type: PickupType, x: number, y: number, z: number, r: number, label: string, value: number) => pickups.push({ id: pickups.length, stage, type, x, y, z, r, label, value });
  // The approach line runs from (0,2240,3200) toward the city. Easy line = x2; greedy lines pull you off the best targets.
  pick('approach', 'x2', -60, 1420, 1990, 34, '+1 MULTIPLIER', 1);
  pick('approach', 'fuel', 150, 1290, 1830, 30, '+20% FUEL', 0.2);
  pick('approach', 'half', -120, 1010, 1430, 32, 'ENVIRONMENTAL REVIEW', 0.5);
  pick('approach', 'x3', 142, 860, 1240, 28, '+2 MULTIPLIER', 2);
  pick('approach', 'x3', -300, 760, 1090, 28, '+2 MULTIPLIER', 2);
  pick('approach', 'cash', -90, 640, 900, 28, 'DEDUCTIBLE WAIVED', 50_000_000);
  pick('approach', 'x5', 370, 250, 560, 22, '+4 MULTIPLIER', 4);
  pick('approach', 'x5', -205, 205, 470, 20, '+4 MULTIPLIER', 4);

  // ── Orbit corridor (z negative = ahead) ──────────────────────────────────────────────────
  const satellites: SatelliteDef[] = [];
  const sat = (type: SatelliteType, x: number, y: number, z: number, own: Partial<SatelliteDef> = {}) => { const d = SATELLITES[type]; satellites.push({ id: satellites.length, type, x, y, z, r: d.r, spin: [rng.range(-0.4, 0.4), rng.range(-0.5, 0.5), rng.range(-0.3, 0.3)], value: d.value, label: d.label, note: d.note, ...own }); };
  sat('comsat', -34, 12, -1100); sat('toolbag', 40, -20, -1350); pick('orbit', 'x2', 30, 44, -1500, 26, '+1 MULTIPLIER', 1);
  sat('dish', -90, -30, -1950); sat('dish', -58, -4, -2200); sat('dish', -26, 22, -2450); sat('dish', 6, 48, -2700); // a train of relays: follow the line
  sat('cubesat', 80, -45, -2300); sat('spy', 104, 46, -3150); pick('orbit', 'fuel', -70, -40, -3300, 24, '+15% FUEL', 0.15);
  sat('roadster', -20, -10, -3650); sat('station', -112, 40, -4250); sat('comsat', 70, -30, -4300);
  pick('orbit', 'x3', 24, 66, -4800, 22, '+2 MULTIPLIER', 2); sat('cubesat', 0, -62, -4700);
  sat('telescope', 118, -58, -5350); sat('dish', -60, 30, -5500); sat('dish', -84, 6, -5700); pick('orbit', 'half', -78, 34, -5930, 24, 'SAFETY BRIEFING', 0.5);
  sat('spy', -100, -52, -6300); sat('comsat', 52, 30, -6500);
  // cash or keys: ram it, or dock with it and take it for a ride
  sat('ringship', 78, 40, -2050, { spin: [0, 0, -0.8], ring: { R: 36, tube: 5, hub: 8, port: 9, modules: 12, spokes: 4 } });
  sat('station', -24, 78, -6100, { r: 18, value: 720_000_000, label: 'Space Hotel (pre-opening)', note: 'One-star review pending' });
  sat('comsat', -128, -66, -2700, { value: 260_000_000, label: 'Sports Package Satellite', note: 'Blackout restrictions apply' });
  sat('comsat', 30, -78, -3600, { value: 390_000_000, label: 'Investor Update Satellite', note: 'Pre-revenue, post-orbit' });
  // these are leaving: only a burn catches them
  sat('comsat', -70, 52, -900, { value: 640_000_000, label: 'Repossessed Satellite (fleeing)', note: 'Three payments behind', vel: [0, 0, -1150] });
  sat('cubesat', 112, -24, -1700, { r: 11, value: 310_000_000, label: 'Crypto Miner (orbital)', note: 'Proof of altitude', vel: [0, 0, -1100] });
  sat('telescope', 48, -64, -2600, { value: 1_300_000_000, label: 'Backup Telescope (they had a spare)', note: 'Had', vel: [0, 0, -1000] });

  const airborne: AirborneDef[] = [];
  const air = (type: AirborneType, x: number, y: number, z: number, yaw = 0) => { const d = AIRBORNE[type]; airborne.push({ id: airborne.length, type, x, y, z, r: d.r, yaw, value: d.value, label: d.label, note: d.note }); };
  air('weatherballoon', 90, 1560, 2210); air('weatherballoon', -170, 1200, 1700);
  air('blimp', -40, 470, 640, 0.5); air('banner', 190, 430, 620, 1.2);
  for (let k = 0; k < 9; k++) air('drone', -140 + k * 36, 330 + (k % 3) * 18, 500 - (k % 2) * 40);

  // ── Out of town ──────────────────────────────────────────────────────────────────────────
  // own random stream, so that nothing above notices
  const odd = new Rng(seed ^ 0x51), bx = DRY.x, bz = DRY.z;
  add('warehouse', bx + 62, bz - 58, 5, 2, 6, 8, 8, 8, { name: 'Hangar 1 (weather)', look: 'hangar', tint: [0.62, 0.6, 0.54] });
  add('warehouse', bx + 62, bz + 6, 5, 2, 6, 8, 8, 8, { name: 'Hangar 2 (more weather)', look: 'hangar', tint: [0.62, 0.6, 0.54] });
  add('warehouse', bx + 66, bz + 66, 4, 2, 5, 7, 7, 7, { name: 'Hangar 3 (please stop asking)', look: 'hangar', tint: [0.42, 0.42, 0.4], hero: true });
  add('concrete', bx - 74, bz - 20, 1, 4, 1, 8, 6, 8, { name: 'Cloud Observation Tower', look: 'watchtower', tint: [0.66, 0.63, 0.57] });
  const base: BaseDef = { x: bx, z: bz, r: DRY.flat, label: 'Dry Lake Weather Station', note: 'Nothing to see here', runway: { x: bx - 8, z: bz, yaw: 0.12, length: 290, width: 24 }, fence: { x: bx, z: bz, w: 270, d: 270 } };
  const navy = (x: number, z: number, yaw: number, nx: number, name: string, note: string, n: number) => add('ship', x, z, nx, 5, 2, 7, 5, 6.5, { name, note, look: 'navy', tint: [0.46, 0.5, 0.53], yaw, y: -3, hero: n === 0, valueMul: 1.3,
    mask: (ix, iy, iz) => iy < 2 ? true : iy === 2 ? ix > nx * 0.3 && ix < nx * 0.8 : iy === 3 ? ix > nx * 0.36 && ix < nx * 0.62 : iz === 0 && ix === Math.floor(nx * 0.5) });
  navy(-430, 760, 0.2, 18, 'The Cost Overrun', 'Delivered nine years late', 0); navy(-560, 660, -0.35, 14, 'The Strongly Worded Letter', 'Crew on shore leave', 1); navy(-330, 880, 0.55, 14, 'The Undisclosed Amount', 'Crew also on shore leave', 2);
  const visitors: VisitorDef[] = [];
  const visitor = (type: VisitorType, leg: number, dash: number, path: Vec3[]) => { const d = VISITORS[type]; visitors.push({ id: visitors.length, type, r: d.r, value: d.value, label: d.label, note: d.note, path, leg, dash, phase: odd.int(0, path.length - 1) }); };
  const spots = (n: number, x: [number, number], y: [number, number], z: [number, number]): Vec3[] => Array.from({ length: n }, () => [Math.round(odd.range(...x)), Math.round(odd.range(...y)), Math.round(odd.range(...z))] as Vec3);
  const home = (n: number) => spots(n, [bx - 330, bx + 300], [80, 460], [bz - 330, bz + 350]);
  visitor('ufo', 0.62, 0.7, home(13));
  visitor('ufo', 0.8, 0.75, [...home(5), ...spots(4, [-330, 330], [280, 520], [-260, 330]), ...home(3), ...spots(3, [-420, 420], [300, 640], [150, 700])]);
  visitor('ufo', 0.95, 0.75, [...home(4), ...spots(6, [-380, 460], [420, 1150], [500, 1500]), ...home(3)]);
  for (let k = 0; k < 5; k++) visitor('mint', 1 + k * 0.13, 0.85, [[-430, 760], [-370, 530], [-560, 660], [-330, 880], [-450, 700], [-330, 540], [-540, 690], [-400, 800], [-480, 600]].map(([x, z]) => [Math.round(x + odd.range(-55, 55)), Math.round(odd.range(14, 58)), Math.round(z + odd.range(-45, 45))] as Vec3));
  const biped: BipedDef = { x: WOODS.x + 62, y: groundHeight(WOODS.x + 62, WOODS.z + 74), z: WOODS.z + 74, yaw: 0.7, r: 60, value: 1_250, label: 'Blurry Photograph, Sold to Tabloid', note: 'Unconfirmed large biped. Annoyed.' };

  const at = (c: number, r: number) => blockCenter(c, r);
  const Z = (id: string, name: string, hint: string, c: number, r: number, rad: number, heat: number, icon: Zone['icon']): Zone => { const [x, z] = at(c, r); return { id, name, hint, x, z, r: rad, heat, icon }; };
  const [dx, dz] = at(3, 5);
  const zones: Zone[] = [
    Z('downtown', 'DOWNTOWN', 'Tall. Expensive. Leaning.', 5, 3, 120, 1, 'tower'),
    { ...Z('refinery', 'REFINERY', 'Everything here is a bomb', 8, 5, 90, 0.95, 'boom'), x: at(8, 5)[0] + 48, z: at(8, 5)[1] + 48 },
    { id: 'freeway', name: 'FREEWAY', hint: 'Rush hour', x: 40, z: CITY.FREEWAY_Z, r: 60, heat: 0.7, icon: 'car' },
    { ...Z('stadium', 'STADIUM', 'Off season', 1, 2, 80, 0.7, 'stadium'), x: at(1, 2)[0] + 48, z: at(1, 2)[1] + 48 },
    Z('fireworks', 'FIREWORKS WAREHOUSE', 'You know what to do', 9, 3, 45, 0.8, 'star'),
    Z('tnt', 'TNT FACTORY', 'Family owned since before the crater', 9, 4, 45, 0.85, 'tnt'),
    Z('nuclear', 'NUCLEAR PLANT', 'Clean energy, briefly', 9, 2, 48, 0.9, 'atom'),
    Z('silo', 'GRAIN SILO', 'Definitely grain', 8, 0, 20, 0.15, 'grain'),
    Z('datacenter', 'DATA CENTER', 'The cloud, on the ground', 7, 6, 45, 0.8, 'tower'),
    Z('dealership', 'SUPERCARS', '24 of them. For now.', 6, 6, 40, 0.6, 'car'),
    Z('port', 'PORT', 'Free shipping', 0, 7, 70, 0.55, 'port'),
    { ...Z('donut', 'GIANT DONUT', 'It rolls', 3, 5, 36, 0.5, 'donut'), x: dx, z: dz },
  ];
  return {
    seed, tunnels: [{ axis: 2, line: -288, lo: -168, hi: -24 }, { axis: 0, line: -96, lo: -372, hi: -204 }], structures, totalCells: cell0, vehicles, props, pickups, satellites, airborne, visitors, base, biped, zones, blocks, lunar: buildMoon(seed),
    donut: { x: dx, y: 6 + 8.6, z: dz + 10, yaw: PI / 2, R: 5.6, r: 3, value: 2_750_000, label: 'World’s Largest Donut' },
  };
}
