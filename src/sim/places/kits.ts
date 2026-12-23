/** Set pieces with a chain reaction of their own. Each takes its block (some take two by two, named by the north-west one) and works in coordinates relative to the middle of it, turned as the map says. */
import type { KitId, KitUse, StructureDef, VehicleType } from '../../types.ts';
import { dcos, dsin, PI } from '../dmath.ts';
import { type Builder, COMMUTER, type Opts, setback } from './builder.ts';

export type Kit = (b: Builder, k: KitUse) => void;
const TRUCKS: readonly (readonly [VehicleType, number])[] = [['boxtruck', 4], ['semi', 2], ['tanker', 2], ['van', 3]];

/** Storage tank: w wide, h high. Two of them set each other off up to about 45 m apart. */
export const tank = (b: Builder, dx: number, dz: number, w: number, h: number, power: number, o: Opts = {}) =>
  b.add('tank', dx, dz, 1, 1, 1, w, h, w, { name: 'Storage Tank', explosive: { kind: 'tank', power, radius: power * 13 + 14, delay: 0.16 }, cell: Math.round((140_000 * w * h) / 2), ...o });
/** Spherical pressure tank on legs. */
export const sphere = (b: Builder, dx: number, dz: number, w: number, power: number, o: Opts = {}) => b.add('tank', dx, dz, 1, 1, 1, w, w + 2, w, { name: 'Pressure Tank', look: 'sphere', explosive: { kind: 'propane', power, radius: power * 13 + 14, delay: 0.2 }, cell: Math.round(90_000 * w * w), ...o });
/** Parked aircraft, 16 m, nose along local -X. Full tank, naturally. */
export const jet = (b: Builder, dx: number, dz: number, yaw: number, y = 0, o: Opts = {}) => b.add('canopy', dx, dz, 3, 1, 3, 5.4, 4, 5, { name: 'Parked Jet', note: 'Unit price: classified', look: 'jet', mat: 'steel', tint: [0.42, 0.44, 0.46], y, yaw, hp: 0.3, cell: 14_000_000, explosive: { kind: 'gas', power: 1.7, radius: 27, delay: 0.1 }, mask: (ix, _y, iz) => ix === 1 || iz === 1, ...o });
/** Parked disc, 18 m. Nobody knows what it runs on, but it goes up very well. */
export const saucer = (b: Builder, dx: number, dz: number, o: Opts = {}) => b.add('canopy', dx, dz, 3, 1, 3, 6, 4.4, 6, { name: 'Unlicensed Aircraft', note: 'Origin: "Ohio"', look: 'saucer', mat: 'steel', tint: [0.6, 0.62, 0.64], hp: 0.5, cell: 90_000_000, explosive: { kind: 'mint', power: 4.4, radius: 62, delay: 0.5 }, mask: (ix, _y, iz) => ix === 1 || iz === 1, ...o });
/** Earth-covered arch, door towards local -X. */
export const bunker = (b: Builder, dx: number, dz: number, yaw: number, o: Opts = {}) => b.add('brutalist', dx, dz, 3, 1, 2, 6.5, 6.5, 6.5, { name: 'Bunker', look: 'bunker', yaw, tint: [0.5, 0.45, 0.36], hp: 0.8, worth: 3, explosive: { kind: 'tnt', power: 2.7, radius: 36, delay: 0.1 }, ...o });
/** `a` goes up, and `after` seconds later so does the next, and so on down the list. */
export const fuse = (list: readonly StructureDef[], after: number, both = false): void => { list.forEach((s, i) => { const next = [list[i + 1], both ? list[i - 1] : undefined].filter((q): q is StructureDef => !!q).map((q) => ({ id: q.id, after })); if (s.explosive && next.length) s.explosive = { ...s.explosive, lights: [...(s.explosive.lights ?? []), ...next] }; }); };
/** Canopy with pumps, the shop behind it, a few customers' cars. */
export function gas(b: Builder, k: KitUse): void {
  b.kit(k, 'lot'); b.add('canopy', 6, 14, 3, 1, 2, 8, 6, 8, { name: k.name ?? 'Gas Station', note: k.note ?? '$6.49 / gallon', hero: true, tint: [0.85, 0.2, 0.12], explosive: { kind: 'gas', power: 2.7, radius: 36, delay: 0.14 } });
  b.bldg('retail', 4, -22, 44, 16, 6, { name: 'Gas Station Sushi', note: 'Honestly, a mercy' });
  for (let i = 0; i < 4; i++) b.car(b.rng.weighted(COMMUTER), -2 + (i % 2) * 14, 10 + (i > 1 ? 9 : 0), 0);
  b.car('tanker', -26, 6, 0); b.lot(COMMUTER, 27, 22, 2, 3, 3.4, 8, 0.8);
}
function refinery(b: Builder, k: KitUse): void {
  for (const [c, r] of [[1, 1], [0, 1], [1, 0], [0, 0]]) b.claim(k.col + c, k.row + r, 'refinery'); const [x, z] = b.centre(k.col, k.row); b.at(x + 48, z + 48, k.turn ?? 0, k.worth ?? 1);
  for (const [dx, dz] of [[-64, -58], [-27, -62], [28, -60], [61, -56], [-64, -25], [62, -23]] as const) tank(b, dx, dz, 24, 15, 3.4, { name: 'Refinery Storage Tank', hero: dx < -60 });
  for (const [dx, dz] of [[-60, 34], [-34, 34], [-60, 60], [-34, 60]] as const) tank(b, dx, dz, 17, 17, 2.6, { name: 'Refinery Storage Tank' });
  b.bldg('warehouse', -29, -30, 26, 24, 22, { name: 'Cracking Unit', note: 'It cracked', explosive: { kind: 'gas', power: 2.4, radius: 34, delay: 0.3 } });
  for (let i = 0; i < 3; i++) b.add('crane', 18 + i * 21, 32, 1, 6, 1, 6, 8, 6, { name: 'Distillation Column', tint: [0.7, 0.7, 0.68], explosive: { kind: 'gas', power: 1.8, radius: 24, delay: 0.25 } });
  b.bldg('brick', 56, 58, 22, 22, 7.4, { name: 'Refinery Safety Office', note: 'Days since last incident: 0', hero: true }); for (let i = 0; i < 5; i++) b.car('tanker', 15 + i * 6, 60, 0);
  b.zone('refinery', k.name ?? 'REFINERY', k.note ?? 'Everything here is a bomb', 0, 0, 90, 0.95, 'boom');
}
function fireworks(b: Builder, k: KitUse): void {
  b.kit(k, 'lot'); b.bldg('warehouse', 0, -8, 58, 34, 11, { name: 'Fireworks Warehouse', note: 'Cultural event', hero: true, tint: [0.62, 0.12, 0.1], explosive: { kind: 'fireworks', power: 2.2, radius: 34, delay: 0.2 }, worth: 2 });
  for (let i = 0; i < 8; i++) b.car(i % 2 ? 'boxtruck' : 'van', -28 + i * 8, 24, 0); b.zone('fireworks', k.name ?? 'FIREWORKS WAREHOUSE', k.note ?? 'You know what to do', 0, 0, 45, 0.8, 'star');
}
function tnt(b: Builder, k: KitUse): void {
  b.kit(k, 'refinery'); b.bldg('brick', 0, -12, 52, 28, 11, { name: 'TNT Factory', note: 'Smoking area: relocated', hero: true, tint: [0.42, 0.17, 0.11], hp: 0.7, worth: 2.4, explosive: { kind: 'tnt', power: 5.6, radius: 75, delay: 0.35 } });
  for (let i = 0; i < 3; i++) b.bldg('brick', -25 + i * 25, 24, 15, 15, 7.4, { name: 'Dynamite Shed', note: i === 1 ? 'Please do not throw rockets' : undefined, hp: 0.6, worth: 2, explosive: { kind: 'tnt', power: 2.6, radius: 34, delay: 0.25 } });
  for (const d of [-32, 32]) b.add('brick', d, 6, 1, 6, 1, 5, 6, 5, { name: 'Factory Chimney', hp: 0.7 }); for (let i = 0; i < 4; i++) b.car('boxtruck', -13 + i * 9, 9, PI / 2);
  b.zone('tnt', k.name ?? 'TNT FACTORY', k.note ?? 'Family owned since before the crater', 0, 0, 45, 0.85, 'tnt');
}
function reactor(b: Builder, k: KitUse): void {
  b.kit(k, 'substation'); const ring = (ix: number, _iy: number, iz: number) => ix !== 1 || iz !== 1;
  for (const d of [-20, 20]) b.add('cooling', d, 21, 3, 8, 3, 9, 7, 9, { name: 'Cooling Tower', note: d < 0 ? 'Now cooling the parking lot' : undefined, hero: d < 0, mask: ring, role: 'cooling' });
  b.add('dome', -20, -20, 2, 2, 2, 11, 10, 11, { name: 'Nuclear Power Plant', note: 'Unscheduled maintenance', hero: true });
  b.bldg('warehouse', 17, -22, 38, 24, 14, { name: 'Turbine Hall', note: 'Now with 100% more half-life', hero: true, tint: [0.5, 0.55, 0.6], worth: 5 }); for (let i = 0; i < 3; i++) b.car('van', -4 + i * 5, -3, 0);
  b.zone('nuclear', k.name ?? 'NUCLEAR PLANT', k.note ?? 'Clean energy, briefly', 0, 0, 48, 0.9, 'atom');
}
function grain(b: Builder, k: KitUse): void {
  b.kit(k, 'suburb'); b.add('silo', 0, 0, 1, 4, 1, 14, 7, 14, { name: 'Grain Silo', note: 'Definitely grain', hero: true, role: 'silo' });
  b.add('house', -26, 20, 2, 2, 3, 7, 4.5, 6, { name: 'Barn (load-bearing)', tint: [0.45, 0.13, 0.1], mask: (ix, iy, iz) => iy === 0 || (iz === 1 && ix < 2) }); for (let i = 0; i < 2; i++) b.car('pickup', 18 + i * 6, 24, 0.3);
  for (const [dx, dz] of [[-30, -28], [30, -30], [32, 2], [-32, -4]] as const) b.prop('tree', dx, dz, b.rng.range(0, 6), b.rng.range(1, 1.5)); b.zone('silo', k.name ?? 'GRAIN SILO', k.note ?? 'Definitely grain', 0, 0, 20, 0.15, 'grain');
}
function substation(b: Builder, k: KitUse): void {
  b.kit(k, 'substation'); for (let i = 0; i < 6; i++) b.add('canopy', -22 + (i % 3) * 22, -14 + (i > 2 ? 28 : 0), 1, 1, 1, 7, 6, 7, { name: 'Power Transformer', tint: [0.45, 0.5, 0.48], cell: 7_400_000, explosive: { kind: 'transformer', power: 1.2, radius: 18, delay: 0.12 }, hero: i === 4, note: 'City-wide microwave clocks: 12:00', role: 'power' });
  b.bldg('brick', 0, 31, 30, 6, 7, { name: 'Control House', note: 'Out of control' }); b.zone('substation', k.name ?? 'SUBSTATION', k.note ?? 'Lights out', 0, 0, 40, 0.6, 'boom');
}
function datacentre(b: Builder, k: KitUse): void {
  b.kit(k); b.bldg('warehouse', 0, 0, 62, 58, 18, { name: 'Data Center', note: 'All of your group chats. Gone.', hero: true, tint: [0.5, 0.53, 0.56], worth: 11, role: 'comms' }); b.zone('datacenter', k.name ?? 'DATA CENTER', k.note ?? 'The cloud, on the ground', 0, 0, 45, 0.8, 'tower');
}
function stadium(b: Builder, k: KitUse): void {
  for (const [c, r] of [[1, 1], [0, 1], [1, 0], [0, 0]]) b.claim(k.col + c, k.row + r, 'stadium'); const [x, z] = b.centre(k.col, k.row), N = 24; b.at(x + 48, z + 48, 0, k.worth ?? 1);
  for (let i = 0; i < N; i++) { const a = (i / N) * PI * 2; b.add('stadium', 70 * dcos(a), 58 * dsin(a), 2, 3, 2, 8.9, 7.2, 8, { name: k.name ?? 'Stadium', note: k.note ?? 'Home team was losing anyway', hero: i === 6, yaw: -a + PI / 2, worth: 0.9 }); }
  b.tunnels.push({ axis: 2, line: x + 48, lo: z - 24, hi: z + 120 }, { axis: 0, line: z + 48, lo: x - 36, hi: x + 132 }); b.zone('stadium', k.name?.toUpperCase() ?? 'STADIUM', 'Off season', 0, 0, 80, 0.7, 'stadium');
}
function dealership(b: Builder, k: KitUse): void {
  b.kit(k, 'lot'); b.bldg('retail', 0, -20, 50, 20, 7.4, { name: 'Supercar Dealership', note: '0% APR', hero: true, tint: [0.7, 0.7, 0.72], worth: 2 });
  for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) b.car('sports', -25 + i * 7, 4 + j * 10, PI * 0.12); b.prop('tubeman', -32, 34); b.prop('tubeman', 32, 34); b.zone('dealership', k.name ?? 'SUPERCARS', k.note ?? '24 of them. For now.', 0, 0, 40, 0.6, 'car');
}
/** Stacks of containers on the block, cranes and a ship on its +Z side (turn it towards the water), the ship `off` metres along the quay. */
export function port(b: Builder, k: KitUse, off = 0): void {
  b.kit(k, 'port'); for (let i = 0; i < 8; i++) b.add('container', -27 + (i % 4) * 18, -14 + (i > 3 ? 32 : 0), 1, 4, 2, 6.1, 2.6, 12.2, { name: 'Shipping Containers', note: i === 2 ? 'Your package was in there' : undefined, mask: (_x, iy, iz) => iy < 2 + ((i * 5 + iz * 3) % 3) });
  for (let i = 0; i < 2; i++) b.add('crane', -26 + i * 52, 46, 1, 7, 2, 7, 8, 9, { name: 'Gantry Crane', note: 'Lead time: 4 years', hero: i === 1 });
  b.add('ship', off, 82, 15, 3, 4, 8, 6.5, 7, { name: 'Container Ship', note: k.note ?? 'Still faster than the canal', hero: true, y: -3, mask: (ix, iy) => iy < 2 || ix > 12 });
  for (let i = 0; i < 10; i++) b.car('forklift', -34 + (i % 5) * 14 + (i > 4 ? 7 : 0), i > 4 ? 39 : 33.4, b.rng.range(0, 6)); b.lot(TRUCKS, 0, -33, 4, 1, 18.4, 9, 0.9, PI / 2); b.lot([['boxtruck', 2], ['forklift', 2], ['van', 1]], 0, 2, 3, 4, 18, 11, 0.9); b.zone('port', k.name ?? 'PORT', 'Free shipping', 0, 20, 70, 0.6, 'port');
}
/** Grey ship, bow towards local -X. */
export const navyShip = (b: Builder, dx: number, dz: number, yaw: number, nx: number, name: string, note: string, hero = false, more: Opts = {}) => b.add('ship', dx, dz, nx, 5, 2, 7, 5, 6.5, { name, note, look: 'navy', tint: [0.46, 0.5, 0.53], yaw, y: -3, hero, worth: 1.3, ...more,
  mask: (ix, iy, iz) => (iy < 2 ? true : iy === 2 ? ix > nx * 0.3 && ix < nx * 0.8 : iy === 3 ? ix > nx * 0.36 && ix < nx * 0.62 : iz === 0 && ix === Math.floor(nx * 0.5)) });
function navy(b: Builder, k: KitUse): void {
  b.kit(k); navyShip(b, 0, 0, 0.2, 18, 'The Cost Overrun', 'Delivered nine years late', true); navyShip(b, -130, -100, -0.35, 14, 'The Strongly Worded Letter', 'Crew on shore leave'); navyShip(b, 100, 120, 0.55, 14, 'The Undisclosed Amount', 'Crew also on shore leave'); b.zone('navy', k.name ?? 'THE NAVY', k.note ?? 'On patrol since breakfast', 0, 0, 90, 0.8, 'port');
}
export const hangar = (b: Builder, dx: number, dz: number, yaw: number, name: string, o: Opts = {}) => b.add('warehouse', dx, dz, 5, 2, 6, 8, 8, 8, { name, look: 'hangar', tint: [0.62, 0.6, 0.54], yaw, ...o });
function airbase(b: Builder, k: KitUse): void { b.kit(k, 'lot'); for (let i = 0; i < 2; i++) hangar(b, 8, -24 + i * 50, 0, `Hangar ${i + 1}`); b.add('concrete', -28, 0, 1, 4, 1, 8, 6, 8, { name: 'Control Tower', look: 'watchtower', yaw: 0 }); b.zone('airbase', k.name ?? 'AIR STATION', k.note ?? 'Nothing takes off today', 0, 0, 60, 0.7, 'star'); }
function collider(b: Builder, k: KitUse): void { b.kit(k, 'lot'); b.bldg('warehouse', 0, 0, 44, 24, 18, { name: k.name ?? 'Experiment Hall', note: k.note, look: 'collider', worth: 6, hero: true }); }
/** Iron tower on four legs, one structure, so that it falls as one. `storeys`: from the ground up, [how many levels, half width in cells, how they are filled]; neighbours must touch face to face. */
export type Storey = readonly [number, number, 'legs' | 'ring' | 'full' | 'cross' | 'one'];
export function lattice(b: Builder, dx: number, dz: number, w: number, h: number, storeys: readonly Storey[], o: Opts): void {
  const half = storeys.reduce((a, s) => Math.max(a, s[1]), 0), n = 2 * half + 1, plan: Storey[] = storeys.flatMap((s) => Array.from({ length: s[0] }, () => s));
  b.add('crane', dx, dz, n, plan.length, n, w, h, w, { look: 'lattice', ...o, mask: (ix, iy, iz) => {
    const [, R, fill] = plan[iy], ax = Math.abs(ix - half), az = Math.abs(iz - half); if (ax > R || az > R) return false;
    return fill === 'full' || (fill === 'legs' ? ax >= R - 1 && az >= R - 1 : fill === 'ring' ? ax >= R - 1 || az >= R - 1 : fill === 'cross' ? ax === 0 || az === 0 : ax === 0 && az === 0);
  } });
}
const later: Kit = (b, k) => { b.kit(k); };
function spire(b: Builder, k: KitUse): void {
  b.kit(k, 'plaza'); // one structure: podium, shaft, crown and a needle of single cells
  const n = 7, ny = 42; b.add('deco', 0, 0, n, ny, n, 7.6, 7.4, 7.6, { name: k.name ?? 'Spire', note: k.note, look: 'spire', hero: true, worth: 1.7, tint: [0.62, 0.58, 0.5], mask: (ix, iy, iz) => (iy >= 38 ? ix === 3 && iz === 3 : setback(n, 38, n, [[0.14, 1], [0.86, 2]])(ix, iy, iz)) });
}
function market(b: Builder, k: KitUse): void { b.kit(k, 'lot'); for (const s of [-1, 1]) b.bldg('greenhouse', 0, s * 18, 60, 26, 12, { name: k.name ?? 'Market Hall', note: k.note, look: 'hall', yaw: 0, worth: 3, hero: s > 0 }, 10); b.lot(TRUCKS, 0, 0, 7, 1, 9, 6, 0.8, 0); b.zone('market', (k.name ?? 'Market Hall').toUpperCase(), 'Fresh, until now', 0, 0, 45, 0.5, 'grain'); }
export const statue = (b: Builder, dx: number, dz: number, yaw: number, name: string, note: string) => {
  b.add('concrete', dx, dz, 3, 2, 3, 8, 8, 8, { name: `${name} (plinth)`, tint: [0.6, 0.56, 0.48], worth: 1.5 }); return b.add('crane', dx, dz, 1, 6, 1, 9, 7.6, 9, { name, note, look: 'statue', y: 16, yaw, mat: 'steel', tint: [0.36, 0.6, 0.52], hero: true, cell: 38_000_000 });
};
export const KITS: Record<KitId, Kit> = { refinery, tnt, fireworks, reactor, grain, substation, datacentre, stadium, port, navy, airbase, dealership, gas, collider, spire, market, lattice: later, suspension: later, statue: (b, k) => { b.kit(k, 'park'); statue(b, 0, 0, 0, k.name ?? 'Large Green Woman', k.note ?? 'Holding a torch for somebody'); } };
