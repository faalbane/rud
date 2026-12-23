/** CERN: fields, a lake, the Jura, and a ring of eight shafts that you cannot see until you hit one. Then the bang goes round, both ways, and meets itself on the far side. */
import { dcos, dsin, PI } from '../dmath.ts';
import type { StructureDef, Vec3 } from '../../types.ts';
import { type Builder, COMMUTER, type Place, type Recipe } from './builder.ts';
import { fuse, gas, jet, sphere } from './kits.ts';
import { streetsOf } from './streets.ts';

const PLASTER: Vec3[] = [[0.72, 0.68, 0.6], [0.66, 0.6, 0.5], [0.75, 0.73, 0.7], [0.6, 0.48, 0.38]];
const legend: Record<string, Recipe> = {
  L: { kind: 'city', plan: 'rows', mix: [['concrete', 5], ['brutalist', 3], ['warehouse', 2]], floors: [3, 5], cover: 0.7, tints: [[0.58, 0.57, 0.54], [0.5, 0.52, 0.52], [0.66, 0.63, 0.57]], parked: 0.4 },
  M: { kind: 'city', plan: 'rows', mix: [['brick', 4, 'mansard'], ['concrete', 4], ['retail', 1]], floors: [4, 7], cover: 0.82, tints: PLASTER, parked: 0.36 },
  T: { kind: 'city', plan: 'quad', mix: [['brick', 5, 'mansard'], ['concrete', 2], ['glass', 1]], floors: [6, 9], cover: 0.92, tints: PLASTER, parked: 0.36 },
  h: { kind: 'suburb', plan: 'houses', mix: [['house', 1]], floors: [1, 2], cover: 0.62, tints: PLASTER, parked: 0.12 },
};
/** North-west corner of the block map. */
const X0 = -432, Z0 = -1008;
/** All eight wear the same colour: whoever sees the circle from above knows that they belong together. */
const ORANGE: Vec3 = [0.74, 0.27, 0.07];
/** The ring, clockwise from Point 1: block, what they call it, and what they say. */
const POINTS: readonly (readonly [number, number, string, string | undefined])[] = [
  [4, 10, 'Experiment Hall 1', 'Found what it was looking for'], [8, 9, 'Point 8: Beauty', 'Now slightly less'], [10, 6, 'Point 7: Beam Cleaning', 'Missed a spot'], [9, 3, 'Point 6: The Beam Dump', 'Finally used as intended'],
  [6, 1, 'Experiment Hall 5', 'Where both ends meet'], [2, 1, 'Point 4: The Accelerator Bit', 'Decelerated'], [0, 4, 'Point 3: Nobody Remembers', 'Please advise'], [1, 8, 'Point 2: Heavy Ions', 'Heavier now'],
];

function dress(b: Builder): void {
  const ring: StructureDef[] = [];
  for (const [i, [c, r, name, note]] of POINTS.entries()) {
    const main = i % 4 === 0; b.claim(c, r, 'lot');
    ring.push(main ? b.bldg('warehouse', -4, -8, 59, 42, 34, { name, note, look: 'collider', yaw: 0, hero: true, tint: ORANGE, worth: 3.4, explosive: { kind: 'transformer', power: 4, radius: 50, delay: 0.25 } }, 8.4)
      : b.bldg('warehouse', -4, -12, 42, 24, 17, { name, note, look: 'collider', yaw: 0, hero: true, tint: ORANGE, worth: 3, explosive: { kind: 'transformer', power: 2.2, radius: 30, delay: 0.25 } }, 8.4));
    sphere(b, 33, -24, 12, main ? 2.2 : 1.5, { name: 'Liquid Helium', note: i === 2 ? 'Everybody sounds funny now' : undefined, tint: [0.8, 0.82, 0.84] }); if (main) sphere(b, 33, -8, 12, 2.2, { name: 'Liquid Helium', tint: [0.8, 0.82, 0.84] });
    b.lot([['hatch', 6], ['sedan', 5], ['van', 2], ['boxtruck', 0.6]], 0, main ? 27 : 21, 15, main ? 1 : 3, 4.3, 10.5, main ? 0.95 : 0.7);
    b.zone(i ? `p${i}` : 'hall1', name.toUpperCase().replace(/^POINT \d: /, ''), i ? 'One of eight' : 'One of eight. They are connected', 0, 0, i ? 48 : 70, i ? 0.6 : 1, i ? 'atom' : 'star');
  }
  // above the tunnel they have begun to dig the next one: a strip of open earth, a perfect circle, trees along its edge and a convoy that has lost its foreman
  const all = streetsOf(b), free = (x: number, z: number, m: number) => b.letter(Math.floor((x - X0) / 96), Math.floor((z - Z0) / 96)) === '.' && !all.some((s) => (s.axis === 0 ? Math.abs(z - s.line) < 10 + m && x > s.lo - 10 - m && x < s.hi + 10 + m : Math.abs(x - s.line) < 10 + m && z > s.lo - 10 - m && z < s.hi + 10 + m));
  b.at(92, -458); b.luck(2, 2); for (let k = 0; k < 170; k++) { const a = (k / 170) * 2 * PI, x = 508 * dsin(a), z = 508 * dcos(a); if (free(92 + x, z - 458, 4)) b.prop('tree', x, z, b.rng.range(0, 6), 1.5); }
  for (let k = 0; k < 128; k++) { const a = (k / 128) * 2 * PI, r = 459 + (k % 2) * 15, x = r * dsin(a), z = r * dcos(a); if (free(92 + x, z - 458, 9) && b.rng.chance(0.74)) b.car(b.rng.weighted([['mixer', 5], ['garbage', 3], ['boxtruck', 2], ['pickup', 3], ['semi', 1], ['forklift', 1]]), x, z, a + PI / 2); }
  for (const k of [-1, 0, 1]) b.add('container', -432, 30 + k * 13, 1, 2, 1, 6.1, 2.8, 12.2, { name: 'Even Larger Collider, Site Office', note: k ? undefined : 'Ground: broken', tint: [0.85, 0.62, 0.1], hero: !k });
  fuse(ring, 1.15, true); // eight stations, a closed ring: from the last one back to the first
  const last = ring[7], first = ring[0]; last.explosive = { ...last.explosive!, lights: [...last.explosive!.lights!, { id: first.id, after: 1.15 }] }; first.explosive = { ...first.explosive!, lights: [...first.explosive!.lights!, { id: last.id, after: 1.15 }] };

  // the campus around the first one, on Open Day
  b.claim(5, 10, 'plaza').add('tank', -8, 0, 1, 1, 1, 34, 27, 34, { name: 'Wooden Globe', note: 'Contained one gift shop', look: 'sphere', hero: true, tint: [0.5, 0.34, 0.2], cell: 45_000_000 }); b.lot([['bus', 1]], 26, 0, 3, 4, 5, 15, 1); b.zone('globe', 'OPEN DAY', 'Poor timing', 0, 0, 50, 0.85, 'atom');
  b.claim(4, 11).bldg('concrete', 0, 12, 60, 20, 22, { name: 'Main Building', note: 'Room 1-1-1: vacant', hero: true, tint: [0.6, 0.58, 0.54], worth: 2.4 }); b.lot(COMMUTER, 0, -18, 19, 3, 3.3, 9, 0.95);
  b.claim(3, 11).bldg('brutalist', 0, 0, 60, 60, 11, { name: 'Computing Centre', note: 'The web is down', hero: true, worth: 7, role: 'comms', tint: [0.44, 0.45, 0.46] }); b.claim(5, 11).bldg('warehouse', 0, -10, 62, 36, 14, { name: 'Antimatter Factory', note: 'Yield: enough', hero: true, worth: 5, tint: [0.3, 0.42, 0.55], explosive: { kind: 'reactor', power: 4.2, radius: 62, delay: 0.8 } }, 9); b.lot(COMMUTER, 0, 24, 17, 2, 3.5, 9, 0.9);

  // town: everything a small rich country keeps in a shed
  b.claim(7, 12).bldg('warehouse', 0, -6, 62, 46, 15, { name: 'A Very Quiet Warehouse', note: 'It was full of watches', hero: true, tint: [0.42, 0.42, 0.42], worth: 26 }, 9); b.lot([['van', 1]], 0, 28, 12, 1, 5, 9, 1); b.zone('watches', 'QUIET WAREHOUSE', 'Ticking', 0, 0, 45, 0.7, 'star');
  b.claim(7, 13).bldg('brick', -14, -4, 38, 48, 15, { name: 'Strategic Cheese Reserve', note: 'Fondue, involuntary', hero: true, tint: [0.72, 0.55, 0.2], worth: 4, explosive: { kind: 'gas', power: 2.6, radius: 36, delay: 0.4 } }); sphere(b, 22, -18, 13, 2.6, { name: 'Fondue Gas' }); sphere(b, 22, 2, 13, 2.6, { name: 'Fondue Gas' }); b.lot([['boxtruck', 3], ['tanker', 1]], 0, 28, 8, 1, 8, 9, 0.9); b.zone('cheese', 'CHEESE RESERVE', 'Fondue season', 0, 0, 45, 0.75, 'grain');
  b.claim(7, 14).bldg('deco', 0, 4, 44, 40, 30, { name: 'Bank Without A Name', note: 'Can neither confirm nor deny', hero: true, worth: 9, tint: [0.6, 0.58, 0.52] }); b.lot([['limo', 2], ['suv', 1], ['sports', 1]], 0, -27, 11, 1, 5.6, 9, 0.95);
  b.claim(6, 14).bldg('warehouse', 0, 0, 62, 60, 18, { name: 'Tax-Free Storage', note: 'Contents: "miscellaneous paintings"', hero: true, worth: 14, tint: [0.68, 0.68, 0.66] }, 9);
  gas(b, { kit: 'gas', col: 6, row: 12, name: 'Gas Station', note: 'CHF 2.10. Per sip' });

  // the airport with a border down the middle
  b.at(656, 0); b.bldg('concrete', -44, 60, 80, 20, 12, { name: 'Airport, French Sector', note: 'On strike anyway', look: 'terminal', yaw: 0, hero: true, tint: [0.7, 0.7, 0.68], worth: 3 }, 10); b.bldg('concrete', 44, 60, 80, 20, 12, { name: 'Airport, Swiss Sector', note: 'Demolished on schedule', look: 'terminal', yaw: 0, hero: true, tint: [0.7, 0.7, 0.68], worth: 5 }, 10);
  for (let i = 0; i < 8; i++) jet(b, -84 + i * 24, 34, PI / 2, 0, { name: i < 3 ? 'Budget Airliner' : 'Private Jet', note: i === 5 ? 'Here for the climate summit' : undefined, tint: [0.8, 0.8, 0.8], cell: i < 3 ? 9_000_000 : 16_000_000 }); b.lot([['taxi', 4], ['sports', 1], ['sedan', 4]], 0, 78, 27, 2, 6, 5, 0.95, PI / 2); b.zone('airport', 'AIRPORT', 'Nothing to declare', 0, 50, 90, 0.65, 'star');
  b.at(0, 0); b.biped = { x: -440, y: b.ground(-440, 160), z: 160, yaw: -1.2, r: 60, value: 1_250, label: 'Blurry Photograph, Peer-Reviewed', note: 'Unconfirmed large biped. Not the particle they were looking for.' }; // in the woods below the mountains
  b.air('weatherballoon', -520, 520, -420, 0); b.air('blimp', -240, 260, -160, 1.4); b.air('banner', -420, 330, 60, 1.4, { note: 'OPEN DAY! PLEASE DO NOT TOUCH' }); for (let k = 0; k < 7; k++) b.air('drone', -60 - (k % 2) * 30, 80 + (k % 3) * 16, -40 + k * 16);
}

export const CERN: Place = {
  def: {
    id: 'cern', n: 5, name: 'CERN', hint: 'They were looking for a small collision.', lat: 46.2357, lon: 6.0553, turn: 0, squeeze: 9, seed: 1954, light: 'winter',
    blocks: [
      '..............',
      '..#..h#.......',
      '....hhh...h...',
      '..h......#....',
      '#hh...........',
      '.hh...........',
      '..........#...',
      '...........h..',
      '.#.........h..',
      '...LL...#.....',
      '...L##L.......',
      '..L###LM......',
      '...LMM##MM....',
      '...hhMM#TTM...',
      '....hM##TTTTM.',
      '......MMTTTTT.',
    ],
    legend, prices: 0.75, traffic: { density: 0.7, left: false, mix: { hatch: 30, sedan: 22, suv: 14, pickup: 1, semi: 3, tanker: 3.5, taxi: 3, rv: 0.6, schoolbus: 0, garbage: 1, icecream: 0.2, foodtruck: 0.5, limo: 1 } }, medals: [800e6, 3000e6, 5000e6], kits: [],
    roads: [
      { kind: 'bridge', axis: 2, line: -240, lo: -816, hi: 144, y: 0, width: 14, lanes: 4, name: 'Route du Boson' }, { kind: 'bridge', axis: 0, line: -912, lo: -240, hi: 240, y: 0, width: 14, lanes: 4, name: 'Route de la Fromagerie' }, { kind: 'bridge', axis: 0, line: -816, lo: 144, hi: 528, y: 0, width: 14, lanes: 4, name: 'Route de la Fromagerie' },
      { kind: 'bridge', axis: 2, line: 528, lo: -816, hi: 144, y: 0, width: 14, lanes: 4, name: 'Route de l’Aéroport' }, { kind: 'bridge', axis: 0, line: -48, lo: -240, hi: 528, y: 0, width: 14, lanes: 4, name: 'Route de Meyrin' }, { kind: 'bridge', axis: 0, line: -336, lo: -240, hi: -144, y: 0, width: 14, lanes: 4, name: 'Chemin Vert' }, { kind: 'bridge', axis: 0, line: -240, lo: 528, hi: 624, y: 0, width: 14, lanes: 4, name: 'Chemin du Lac' }, { kind: 'bridge', axis: 0, line: 144, lo: 528, hi: 816, y: 0, width: 14, lanes: 4, name: 'Route de l’Aéroport' },
      { kind: 'runway', axis: 0, line: -16, lo: 546, hi: 900, y: 0, width: 26, lanes: 0, name: 'Runway 22' },
    ],
  },
  x0: X0, z0: Z0, flow: { 0: [1, 2, 10, 12, 14], 2: [2, 5, 7, 10] }, queues: [[0, 11, 3, 6, 0.85], [2, 4, 10, 11, 0.85], [2, 6, 12, 14, 0.7], [0, 13, 6, 8, 0.75]],
  signs: { course: 75, cash: [[88, 34, 0], [-48, 8, 64]], x2: [48, 8, 48], x4: [137, 5, 170], heartbreaker: [144, 6, 150], crashbreaker: [-48, 8, -40] },
  dress,
};
