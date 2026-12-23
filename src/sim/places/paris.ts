/** Paris: stone blocks of one height for miles, a river with a bend, and one iron exception, which falls in one piece and in the direction you push. */
import { PI } from '../dmath.ts';
import type { StructureDef, Vec3 } from '../../types.ts';
import { type Builder, COMMUTER, type Place, type Recipe } from './builder.ts';
import { fuse, gas, lattice, tank } from './kits.ts';

const STONE: Vec3[] = [[0.7, 0.65, 0.55], [0.74, 0.7, 0.61], [0.66, 0.6, 0.5], [0.72, 0.68, 0.62]];
const legend: Record<string, Recipe> = {
  C: { kind: 'city', plan: 'ring', mix: [['brick', 1, 'mansard']], floors: [5.4, 6.6], cover: 1, tints: STONE, parked: 0.42 },
  M: { kind: 'city', plan: 'quad', mix: [['concrete', 4], ['brick', 2, 'mansard'], ['glass', 1]], floors: [6, 9], cover: 0.9, tints: STONE, parked: 0.3 },
  p: { kind: 'park', plan: 'trees', mix: [], floors: [0, 0], cover: 0.8, tints: [], parked: 0.2 },
};
const OVENS = ['Boulangerie (since 1789)', 'Artisanal Boulangerie', 'Very Artisanal Boulangerie', 'Croissant Laboratory', 'Gluten-Free Boulangerie', 'The Good Boulangerie', 'Baguette Dispenser'];

function dress(b: Builder): void {
  // 273 m of iron, bolted together for one summer
  b.claim(5, 6, 'plaza'); lattice(b, 0, 0, 9.4, 7.6, [[3, 4, 'legs'], [3, 3, 'legs'], [1, 3, 'ring'], [5, 2, 'legs'], [1, 2, 'full'], [7, 1, 'full'], [8, 1, 'cross'], [8, 0, 'one']], { name: 'Temporary Iron Tower', note: 'Permit expired in 1909', hero: true, tint: [0.36, 0.26, 0.17], cell: 1_500_000, hp: 0.8 });
  b.lot([['bus', 1]], 0, 0, 8, 1, 4.6, 14, 1); for (const s of [-1, 1]) { b.lot([['foodtruck', 1], ['icecream', 1]], 0, s * 25, 4, 1, 6, 8, 1, PI / 2); b.lot([['bus', 3], ['taxi', 2]], s * 25, 0, 2, 2, 4.8, 13, 1); } b.zone('tower', 'THE IRON TOWER', 'Falls where you push', 0, 0, 100, 1, 'tower');
  // the arch, and the avenue that nobody has crossed on foot and told of it
  b.claim(5, 3, 'plaza').add('concrete', 0, 0, 6, 6, 3, 8, 8, 8, { name: 'Arch Of A Different Triumph', note: 'Twelve avenues, no lanes, no fault', look: 'monument', yaw: 0, hero: true, tint: STONE[1], worth: 5, mask: (ix, iy) => iy > 3 || ix < 2 || ix > 3 }); b.lot([['taxi', 3], ['hatch', 5], ['sedan', 3], ['bus', 0.6]], 0, 24, 8, 1, 7, 10, 1, PI / 2); b.lot([['taxi', 3], ['hatch', 5], ['sedan', 3]], 0, -24, 9, 1, 7, 10, 1, -PI / 2);
  b.zone('arch', 'THE ROUNDABOUT', 'Priority to the right. And the left', 0, 0, 60, 0.8, 'car'); b.at(0, 0).zone('avenue', 'GRAND AVENUE', 'Window shopping. No windows', 240, -240, 70, 0.75, 'car');
  // not insured. Really
  b.claim(10, 4, 'plaza'); for (const s of [-1, 1]) b.add('deco', 0, s * 26, 9, 3, 2, 7.6, 7.4, 8, { name: 'Museum Of One Smile', note: s > 0 ? 'Self-insured. Look it up' : undefined, look: 'mansard', hero: s > 0, tint: STONE[0], worth: 14 }); b.add('greenhouse', 4, 0, 3, 3, 3, 7, 5, 7, { name: 'Glass Pyramid', note: 'Entrance. Now everywhere', hero: true, cell: 9_000_000, mask: (ix, iy, iz) => iy === 0 || (iy === 1 && (ix === 1 || iz === 1)) || (ix === 1 && iz === 1) }); b.zone('museum', 'MUSEUM', 'Contents: priceless. Cover: none', 0, 0, 55, 0.6, 'star');
  b.claim(9, 2, 'plaza').add('deco', 0, 2, 6, 5, 7, 8, 7.4, 8, { name: 'Opera House', note: 'It is over', hero: true, tint: [0.62, 0.55, 0.42], worth: 4, mask: (ix, iy, iz) => iy < 3 || (ix > 0 && ix < 5 && iz > 1) }); b.lot([['limo', 2], ['taxi', 3]], 0, -32, 7, 1, 9.4, 9, 1, PI / 2);
  // market halls: iron, glass, eleven hundred cheeses
  b.claim(10, 5, 'lot'); for (let i = 0; i < 4; i++) b.bldg('greenhouse', i % 2 ? 18 : -18, i < 2 ? -17 : 17, 30, 27, 13, { name: ['Hall of Cheese', 'Hall of Butter', 'Hall of Other Cheese', 'Hall of Regret'][i], note: i ? undefined : 'Ripe', look: 'hall', yaw: 0, hero: i === 0, worth: 4, tint: [0.4, 0.5, 0.44] }, 10); b.lot([['van', 4], ['boxtruck', 3]], 0, 0, 2, 8, 3.2, 8.6, 1); b.zone('market', 'MARKET HALLS', 'Fresh until now', 0, 0, 45, 0.6, 'grain');
  // the one tower everybody agrees about
  b.claim(8, 9, 'plaza').add('brutalist', 0, 0, 4, 28, 6, 8, 7.4, 8.4, { name: 'The Tower Nobody Likes', note: 'The view has improved', hero: true, tint: [0.2, 0.17, 0.14], worth: 1.8, hp: 0.9 }); for (const s of [-1, 1]) b.lot([['taxi', 2], ['hatch', 3], ['van', 1]], s * 27, 0, 2, 7, 5.4, 9, 0.95); b.zone('ugly', 'THE TOWER NOBODY LIKES', 'Petition: 2.1 M signatures', 0, 0, 60, 0.75, 'tower');
  // one gas main, seven ovens
  const line: StructureDef[] = []; for (let c = 5; c < 12; c++) { b.claim(c, 8); oven(b, line, c); }
  fuse(line, 0.62, true); b.at(0, 0).zone('ovens', 'RUE DE LA BOULANGERIE', 'Seven ovens, one gas main', 288, 144, 90, 0.85, 'boom');
  // where the coaches wait, next to what was ordered for the national holiday
  b.claim(6, 6, 'lot'); for (const [i, [dx, dz]] of ([[-25, -6], [3, 6], [25, -8]] as const).entries()) b.bldg('container', dx, dz, 6, 12, 5.2, { name: 'Fireworks (national holiday)', note: ['Postponed. Brought forward', undefined, 'Two years of savings'][i], hero: i === 0, tint: [0.62, 0.1, 0.12], hp: 0.5, explosive: { kind: 'fireworks', power: 2.2, radius: i === 1 ? 34 : 28, delay: 0.25 + i * 0.2 } }, 4);
  b.lot([['bus', 1]], 0, 0, 14, 4, 4.9, 16.5, 0.96); b.zone('coaches', 'COACH PARK', '53 coaches, 2 toilets', 0, 0, 45, 0.85, 'car');
  // down by the river: brandy, resting
  b.claim(7, 5, 'lot'); for (const [dx, dz] of [[-25, -23], [-25, 0], [-25, 23], [-2, 23], [21, 23]] as const) tank(b, dx, dz, 17, 12, 2.7, { name: 'Brandy Reserve', note: dz ? undefined : 'An exceptional year', tint: [0.42, 0.24, 0.12] }); b.bldg('warehouse', 14, -16, 34, 26, 12, { name: 'Two Million Corks', note: 'Popped', hero: true, worth: 3 }); b.lot([['tanker', 1], ['boxtruck', 1]], 8, 5, 5, 1, 6, 9, 1); b.zone('brandy', 'BRANDY RESERVE', 'Aged 40 years. Gone in one', 0, 0, 50, 0.85, 'boom');
  b.claim(3, 4, 'plaza').bldg('deco', 0, 0, 56, 40, 24, { name: 'Ministry Of Forms', note: 'Form 27b/6 required for rubble', hero: true, look: 'mansard', tint: STONE[1], worth: 3, role: 'paperwork' }); b.claim(2, 7, 'lot').bldg('warehouse', 0, -6, 60, 40, 14, { name: 'Strike Headquarters', note: 'Day 41. Resolved', hero: true, tint: [0.6, 0.12, 0.1] }); b.lot([['garbage', 3], ['semi', 1], ['bus', 2]], 0, 28, 13, 1, 4.6, 12, 1);
  gas(b, { kit: 'gas', col: 7, row: 7, name: 'Station-Service', note: 'Closed for lunch. And after' });
  // on the river
  b.at(0, -192); for (const [i, x] of [0, 104, 176].entries()) b.add('ship', x, i % 2 ? 12 : -10, 8, 2, 2, 6, 4, 5, { name: 'Dinner Cruise', note: ['Dessert skipped', 'Man overcharged', 'All you can sink'][i], y: -3, tint: [0.7, 0.7, 0.66], cell: 500_000, mask: (ix, iy) => iy === 0 || (ix > 1 && ix < 7) });
  b.at(0, 0); b.zone('locks', 'PONT DE LA FRANCHISE', 'That is French for deductible', 48, -192, 45, 0.6, 'car'); b.air('blimp', 420, 300, -20, 0.8); b.air('banner', -280, 240, -150, 1.3, { note: 'CLOSED IN AUGUST' }); for (let k = 0; k < 8; k++) b.air('drone', -90 + (k % 3) * 20, 150 + (k % 4) * 20, 60 - k * 16); b.air('weatherballoon', -620, 640, 260);
}
/** A block with a bakery on the corner of the street to the north, and flats around the court. */
function oven(b: Builder, line: StructureDef[], i: number): void {
  b.add('brick', -9, -18, 5, 3, 3, 10, 7.4, 10.6, { look: 'mansard', tint: STONE[i % 4], mask: (ix, _iy, iz) => iz === 0 || ix === 0 }); b.add('brick', 0, 18, 6, 3, 3, 11.4, 7.4, 10.6, { look: 'mansard', tint: STONE[(i + 1) % 4], mask: (ix, _iy, iz) => iz === 2 || ix === 0 || ix === 5 });
  line.push(b.bldg('retail', 26, -26, 15.5, 15.5, 7.4, { name: OVENS[line.length], note: ['Queue: 40 minutes', undefined, 'Sourdough: 4 days. Fuse: 0.6 s', undefined, 'Closed in shame', undefined, 'Last one, thank you'][line.length], hero: line.length % 2 === 0, tint: [0.75, 0.55, 0.3], hp: 0.6, worth: 2, explosive: { kind: 'gas', power: 2.7, radius: 37, delay: 0.12 } }));
}

export const PARIS: Place = {
  def: {
    id: 'paris', n: 6, name: 'PARIS', hint: 'Closed in August. Closed now.', lat: 48.8584, lon: 2.2945, turn: 0, squeeze: 7, seed: 75007, light: 'sunset',
    blocks: [
      '...CCCCCCpCC..',
      '..CCCCCpCCCCC.',
      '..CCCCCCC#CCCC',
      '...CC#CCCCCCCC',
      '...#~~~~~~#CCC',
      '...C~CC#C~#CCC',
      '..CC~##CC~~~CC',
      '..#~~pp##CC~~C',
      '.CC~CCCCCCCC~~',
      'CC~~CCCC#CCCC~',
      'C~~CCCCCCCCCC.',
      '~~CCMCpCCMCC..',
      '~..MCCCMCCC...',
    ],
    legend, prices: 0.85, traffic: { density: 0.66, left: false, mix: { hatch: 44, sedan: 14, suv: 6, taxi: 9, pickup: 0.6, bus: 4, van: 9, boxtruck: 4, semi: 1, schoolbus: 0, rv: 0.4, garbage: 3, tanker: 1.6, sports: 1.6, foodtruck: 0.8, icecream: 0.7 } }, medals: [100e6, 400e6, 1200e6], kits: [{ kit: 'substation', col: 8, row: 7, name: 'CITY OF LIGHT', note: 'Off' }],
    roads: [
      { kind: 'elevated', axis: 2, line: 144, lo: -700, hi: 700, y: 13, width: 12, lanes: 2, name: 'Elevated Métro' },
      { kind: 'bridge', axis: 2, line: 48, lo: -240, hi: -144, y: 0, width: 20, lanes: 4, name: 'Pont de la Franchise' }, { kind: 'bridge', axis: 2, line: 240, lo: -240, hi: -144, y: 0, width: 20, lanes: 4, name: 'Pont du Sinistre' }, { kind: 'bridge', axis: 2, line: -48, lo: -240, hi: -144, y: 0, width: 20, lanes: 4, name: 'Pont de l’Assurance' },
      { kind: 'bridge', axis: 0, line: 48, lo: -144, hi: -48, y: 0, width: 20, lanes: 4, name: 'Pont des Réclamations' }, { kind: 'bridge', axis: 2, line: 528, lo: -48, hi: 48, y: 0, width: 20, lanes: 4, name: 'Pont des Experts' }, { kind: 'bridge', axis: 0, line: 144, lo: -240, hi: -144, y: 0, width: 20, lanes: 4, name: 'Pont Mutuel' },
    ],
  },
  x0: -528, z0: -624, decks: { 'Elevated Métro': { traffic: [['bus', 1]], note: 'Rail replacement buses' } }, names: { brick: ['Apartment (19 m², €1.2M)', 'Sixth Floor, No Elevator', 'Philosophy Café', 'Small Hotel, Smaller Rooms', 'Rent-Controlled Paradise', 'Notary', 'Café (closed for lunch)', 'Literary Apartment'], retail: ['Pharmacy', 'Bistro', 'Cheese Shop', 'Tobacconist'] },
  flow: { 0: [1, 2, 9, 11], 2: [3, 8, 10, 12] }, queues: [[0, 4, 5, 9, 0.92], [2, 5, 5, 6, 0.9], [2, 6, 5, 7, 0.9], [0, 7, 5, 7, 0.85], [0, 6, 5, 8, 0.85], [0, 8, 5, 11, 0.6], [0, 5, 6, 7, 0.4], [2, 11, 4, 5, 0.85]],
  signs: { course: 67, cash: [[48, 8, -96], [16, 8, -240]], x2: [80, 8, 48], x4: [79, 5, -86], heartbreaker: [104, 5, -106], crashbreaker: [192, 8, 144] },
  dress,
};
