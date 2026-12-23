/** Tokyo: a bay full of islands, a red tower, an expressway between the houses, a neon street on one long cable. Drives on the left, crashes on both. */
import { PI } from '../dmath.ts';
import type { StructureDef, Vec3 } from '../../types.ts';
import { type Builder, COMMUTER, type Place, type Recipe, setback } from './builder.ts';
import { fuse, lattice, port, sphere } from './kits.ts';

const TILE: Vec3[] = [[0.68, 0.66, 0.62], [0.6, 0.56, 0.5], [0.74, 0.73, 0.71], [0.52, 0.42, 0.36], [0.62, 0.65, 0.66]];
const legend: Record<string, Recipe> = {
  T: { kind: 'city', plan: 'towers', mix: [['glass', 6], ['concrete', 3]], floors: [14, 32], cover: 0.86, tints: [], parked: 0.16, bay: 10 },
  S: { kind: 'city', plan: 'quad', mix: [['concrete', 5], ['glass', 2], ['brick', 1], ['retail', 1]], floors: [5, 11], cover: 0.94, tints: TILE, parked: 0.24, bay: 9.5 },
  L: { kind: 'city', plan: 'rows', mix: [['concrete', 6], ['brick', 2], ['retail', 1]], floors: [3, 7], cover: 0.8, tints: TILE, parked: 0.2 },
  A: { kind: 'city', plan: 'towers', mix: [['concrete', 1]], floors: [20, 32], cover: 0.7, tints: [[0.74, 0.73, 0.71], [0.66, 0.66, 0.66]], parked: 0.2, bay: 10 },
  w: { kind: 'port', plan: 'sheds', mix: [['warehouse', 1]], floors: [3, 4], cover: 0.8, tints: [], parked: 0.16 },
  p: { kind: 'park', plan: 'trees', mix: [], floors: [0, 0], cover: 1, tints: [], parked: 0.1 },
};
const NEON: readonly (readonly [string, Vec3])[] = [['RAMEN', [1, 0.25, 0.12]], ['KARAOKE (closed)', [0.95, 0.2, 0.7]], ['CAPSULE HOTEL', [0.2, 0.8, 1]], ['INSURANCE', [0.3, 1, 0.5]], ['ARCADE', [1, 0.8, 0.15]], ['RAMEN (better)', [1, 0.35, 0.1]], ['OPEN 25 HOURS', [0.5, 0.45, 1]], ['ROBOT BAR', [0.15, 1, 0.85]]];

function dress(b: Builder): void {
  // 304 m, red, and it knows whom it looks like
  b.claim(4, 5, 'plaza'); lattice(b, 0, 0, 10.4, 7.6, [[4, 3, 'legs'], [1, 3, 'ring'], [6, 2, 'legs'], [2, 2, 'full'], [12, 1, 'full'], [6, 1, 'cross'], [9, 0, 'one']], { name: 'Slightly Taller Iron Tower', note: 'Nine metres taller. It was worth it', hero: true, tint: [0.78, 0.2, 0.07], cell: 1_900_000, hp: 0.8 });
  b.lot([['bus', 2], ['taxi', 1]], 0, 0, 7, 2, 4.8, 13, 1); for (const s of [-1, 1]) b.lot(COMMUTER, s * 27, 0, 2, 3, 3.6, 7, 1); b.zone('tower', 'THE RED TOWER', 'Falls where you push', 0, 0, 95, 1, 'tower');
  // everybody crosses at once. Today it is the cars
  b.at(-192, 48).zone('scramble', 'THE SCRAMBLE', 'All directions. All at once', 0, 0, 70, 0.9, 'car');
  // the neon street: a transformer on every pole, one cable
  const poles: StructureDef[] = []; b.at(0, 0); for (let i = 0; i < 15; i++) { const x = -412 + i * 24 + (i % 4) * 0.01; if (Math.abs(((x + 432) % 96) - 0) < 13 || ((x + 432) % 96) > 83) continue; poles.push(b.add('canopy', x, 59.4, 1, 1, 1, 2.6, 7.5, 2.6, { name: 'Pole Transformer', note: i === 7 ? 'City of 38 million: 12:00' : undefined, tint: [0.42, 0.44, 0.44], cell: 2_600_000, hp: 0.3, explosive: { kind: 'transformer', power: 1.9, radius: 27, delay: 0.08 }, role: 'power' })); } fuse(poles, 0.3, true);
  for (let i = 0; i < 16; i++) { const [text, tint] = NEON[i % 8], s = i % 2 ? 1 : -1; b.add('billboard', -404 + Math.floor(i / 2) * 48 + (i % 4 > 1 ? 14 : 0), 48 + s * 13.2, 1, 4, 1, 3.4, 5.2, 1.6, { name: `Neon: ${text}`, tint, y: 7, cell: 900_000 }); } b.at(-240, 48).zone('neon', 'NEON STREET', 'One long cable', -110, 0, 60, 0.85, 'boom');
  // fish market: ice machines are full of ammonia
  b.claim(9, 8, 'port'); for (const s of [-1, 1]) b.bldg('greenhouse', -4, s * 19, 58, 26, 11, { name: 'Fish Market', note: s > 0 ? 'Sold! To the explosion' : 'Tuna, seared', look: 'hall', yaw: 0, hero: s > 0, worth: 5, tint: [0.55, 0.62, 0.64] }, 10); for (const z of [-20, 0, 20]) sphere(b, 32, z, 11, 2.5, { name: 'Ammonia Tank', note: z ? undefined : 'Refrigeration, briefly' }); b.lot([['forklift', 5], ['van', 1]], -6, 0, 13, 2, 4.2, 5, 1); b.zone('fish', 'FISH MARKET', 'Auction at five. Explosion at six', 0, 0, 50, 0.8, 'grain');
  // the most expensive lawn in the world
  b.claim(5, 1, 'park').add('house', 0, 0, 3, 2, 3, 6, 5, 6, { name: 'Tea House, 1989 Prices', note: 'The lawn alone was worth more than California', hero: true, cell: 95_000_000, tint: [0.3, 0.24, 0.18], mask: (ix, iy, iz) => iy === 0 || (ix === 1 && iz === 1) }); for (let k = 0; k < 34; k++) { const dx = b.rng.range(-34, 34), dz = b.rng.range(-34, 34); if (Math.abs(dx) > 16 || Math.abs(dz) > 16) b.prop('tree', dx, dz, b.rng.range(0, 6), b.rng.range(0.9, 1.6)); } b.zone('lawn', 'EXPENSIVE LAWN', 'Keep off', 0, 0, 60, 0.35, 'star');
  // towers of their own kind
  b.claim(7, 3, 'plaza').add('glass', 0, 0, 7, 30, 5, 8, 7.4, 8, { name: 'Headquarters Of Everything', note: 'Lifetime employment, revised', hero: true, tint: [0.14, 0.2, 0.26], worth: 1.8, mask: setback(7, 30, 5, [[0.7, 1]]) }); b.claim(3, 3, 'plaza').add('concrete', -12, 0, 4, 9, 5, 7, 7.2, 8, { name: 'Capsule Tower', note: '140 rooms. Total: 400 m²', hero: true, tint: [0.66, 0.65, 0.6], worth: 2, mask: (ix, iy, iz) => (ix * 5 + iy * 3 + iz * 7) % 9 !== 0 || (ix > 0 && ix < 3 && iz > 0 && iz < 4) }); b.bldg('retail', 22, 0, 18, 56, 7.4, { name: 'Vending Machines, Wholesale' });
  b.claim(8, 1).bldg('concrete', 0, 0, 62, 44, 22, { name: 'Central Station', note: 'Departed 0.4 seconds early', look: 'terminal', yaw: 0, hero: true, worth: 5, tint: [0.5, 0.26, 0.18] }); b.lot([['taxi', 1]], 0, 29, 12, 1, 5.4, 8, 1, PI / 2); b.lot([['bus', 1]], 0, -29, 5, 1, 12.6, 8, 1, PI / 2); b.zone('station', 'CENTRAL STATION', 'Never late. Until now', 0, 0, 60, 0.6, 'star');
  // islands: a wheel, a ball, containers
  b.claim(9, 11, 'park').add('crane', 0, 0, 11, 12, 1, 8.8, 8.8, 9, { name: 'Big Wheel', note: 'One careful owner', hero: true, tint: [0.7, 0.72, 0.78], cell: 1_600_000, mask: (ix, iy) => { const x = ix - 5, y = iy - 6, d = x * x + y * y; return (d > 18 && d < 31) || (x === 0 && Math.abs(y) < 6) || (y === 0 && Math.abs(x) < 6) || (iy === 0 && Math.abs(x) < 4); } }); b.lot([['bus', 1], ['van', 2], ['hatch', 4]], 0, 27, 14, 1, 4.6, 12, 0.9); b.lot(COMMUTER, 0, -26, 18, 2, 3.4, 8, 0.85); b.zone('wheel', 'THE BIG WHEEL', 'All downhill from here', 0, 0, 60, 0.6, 'donut');
  b.claim(9, 10).add('glass', 0, 0, 8, 9, 3, 8, 7.4, 9, { name: 'Television With A Ball In It', note: 'The ball is structural', hero: true, tint: [0.4, 0.44, 0.48], worth: 3, role: 'comms', mask: (ix, iy) => iy < 2 || ix < 2 || ix > 5 || iy > 6 }); b.add('tank', 0, 0, 1, 1, 1, 24, 24, 24, { name: 'The Ball', note: 'Was structural', look: 'sphere', y: 21, tint: [0.72, 0.74, 0.76], cell: 60_000_000, mat: 'steel' });
  port(b, { kit: 'port', col: 6, row: 10, turn: 3, name: 'SHORT-TERM STORAGE' }); port(b, { kit: 'port', col: 10, row: 12, turn: 1, name: 'CONTAINER PORT' });
  b.claim(9, 9, 'refinery'); for (const [dx, dz] of [[-24, -20], [0, -20], [24, -20], [-24, 6], [0, 6]] as const) sphere(b, dx, dz, 17, 2.8, { name: 'City Gas Sphere', note: dx || dz > 0 ? undefined : 'Smells like rotten eggs. Used to' }); b.lot([['tanker', 2], ['boxtruck', 1]], 0, 28, 10, 1, 5.6, 12, 1); b.zone('gasworks', 'CITY GAS', 'Five spheres by the bridge', 0, 0, 55, 0.9, 'fuel');
  b.at(0, 0); b.zone('bridge', 'BAY BRIDGE', 'All colors included', 290, 336, 90, 0.85, 'car'); for (const [x, z, name, note] of [[260, 180, 'Floating Restaurant', 'Now a diving restaurant'], [330, 470, 'Party Boat', 'Karaoke until the end']] as const) b.add('ship', x, z, 9, 2, 3, 6, 4.4, 4.6, { name, note, y: -3, yaw: 0.4, tint: [0.62, 0.2, 0.12], cell: 500_000, mask: (ix, iy) => iy === 0 || (ix > 1 && ix < 8) });
  b.air('blimp', 210, 330, -90, 1.2, { note: 'Sponsored by regret' }); b.air('banner', -260, 280, 160, 0.4, { note: 'PLEASE STAND BEHIND THE LINE' }); for (let k = 0; k < 10; k++) b.air('drone', -120 + (k % 5) * 16, 170 + Math.floor(k / 5) * 22, -70 + k * 7); b.air('weatherballoon', -100, 700, -560);
}

export const TOKYO: Place = {
  def: {
    id: 'tokyo', n: 7, name: 'TOKYO', hint: 'Always on time. So are you.', lat: 35.6586, lon: 139.7454, turn: 0, squeeze: 7, seed: 1050011, light: 'blue',
    blocks: [
      'LLLLpppLT~~L',
      'LLLLp#pT#L~L',
      'LLLTpppTLL~L',
      'LLT#TTT#S~~L',
      'LSSTSSSS~~~,',
      'SSST#TSp~A~L',
      'SSSTTSL~~A~,',
      'LSSLLL~~~~ww',
      'LLLTLL~~~#ww',
      'LLLLLL~~~#ww',
      'LLLLL~#~~#A~',
      'LLLLL~~~A#w~',
      'LLL,~~~~AA#~',
    ],
    legend, prices: 0.7, traffic: { density: 0.95, left: true, mix: { hatch: 34, sedan: 16, suv: 5, taxi: 22, pickup: 1.5, van: 10, boxtruck: 9, semi: 2, bus: 4, tanker: 1.8, schoolbus: 0, rv: 0.1, garbage: 1.6, sports: 2.4, foodtruck: 0.6, limo: 1 } }, medals: [1000e6, 3000e6, 6000e6], kits: [{ kit: 'gas', col: 0, row: 0, name: 'Service Station', note: 'Bowed. Did not help' }],
    roads: [{ kind: 'elevated', axis: 0, line: -144, lo: -500, hi: 790, y: 14, width: 18, lanes: 4, name: 'Metropolitan Expressway' }, { kind: 'bridge', axis: 0, line: 336, lo: 106, hi: 474, y: 30, width: 22, lanes: 6, name: 'Bay Bridge' }],
  },
  x0: -432, z0: -528, decks: { 'Metropolitan Expressway': { note: 'Toll: 1,950 yen. Exit: none' } }, names: { concrete: ['Offices, Eight Tiny Floors', 'Apartment (11 m²)', 'Business Hotel', 'Cram School', 'Stationery Paradise', 'Department Store', 'Karaoke, Nine Floors'], glass: ['Trading House', 'Very Polite Bank', 'Electronics, Twelve Floors', 'Reinsurance Company'], retail: ['Convenience Store', 'The Other Convenience Store', 'Noodle Shop', 'Pachinko Hall'], brick: ['Apartment (11 m²)', 'Family Business, 14th Generation', 'Noodle Shop'] },
  flow: { 0: [1, 3, 8, 10], 2: [1, 3, 8, 11] }, queues: [[0, 6, 0, 5, 0.92], [2, 2, 4, 7, 0.9], [0, 5, 3, 5, 0.85], [2, 4, 4, 6, 0.9], [2, 5, 4, 6, 0.85], [2, 9, 8, 9, 0.7], [2, 10, 11, 12, 0.6], [0, 2, 8, 8, 0.8], [2, 6, 10, 10, 0.8], [0, 11, 6, 6, 0.8], [0, 12, 9, 10, 0.75]],
  signs: { course: 172, cash: [[-192, 8, 48], [48, 8, -112]], x2: [0, 22, -144], x4: [-80, 8, 48], heartbreaker: [-112, 8, 48], crashbreaker: [48, 8, 48] },
  dress,
};
