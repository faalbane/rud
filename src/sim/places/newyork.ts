/** New York: a long island between two rivers, tower canyons around one needle, bridges that hang from cables, a green lady in the harbour. The southern tip is a park and old stone, on purpose. */
import { PI } from '../dmath.ts';
import { type Builder, COMMUTER, type Place, type Recipe, setback } from './builder.ts';
import { sphere, statue, tank } from './kits.ts';

const STONE: [number, number, number][] = [[0.62, 0.56, 0.46], [0.55, 0.5, 0.43], [0.47, 0.36, 0.27], [0.66, 0.62, 0.55]], BRICK: [number, number, number][] = [[0.42, 0.18, 0.12], [0.36, 0.2, 0.15], [0.5, 0.31, 0.2], [0.3, 0.17, 0.13], [0.57, 0.45, 0.34]];
const legend: Record<string, Recipe> = {
  T: { kind: 'city', plan: 'towers', mix: [['glass', 5], ['deco', 4], ['concrete', 2]], floors: [26, 44], cover: 0.92, tints: [], parked: 0.3 },
  M: { kind: 'city', plan: 'quad', mix: [['brick', 4], ['deco', 2], ['concrete', 3], ['glass', 1.2]], floors: [5, 10], cover: 0.95, tints: [], parked: 0.32 },
  W: { kind: 'city', plan: 'rows', mix: [['brick', 5, 'walkup'], ['brick', 5, 'brownstone'], ['brick', 1]], floors: [5, 7], cover: 0.8, tints: BRICK, parked: 0.4 },
  S: { kind: 'city', plan: 'quad', mix: [['deco', 5], ['brick', 3], ['concrete', 1]], floors: [6, 13], cover: 0.95, tints: STONE, parked: 0.25 },
  L: { kind: 'city', plan: 'rows', mix: [['brick', 4, 'walkup'], ['brick', 3, 'brownstone'], ['warehouse', 3], ['retail', 1.5]], floors: [3, 6], cover: 0.78, tints: BRICK, parked: 0.24 },
  p: { kind: 'park', plan: 'trees', mix: [], floors: [0, 0], cover: 0.75, tints: [], parked: 0.2 },
};

function dress(b: Builder): void {
  // the needle. One structure, so it comes down as one
  b.claim(4, 4, 'plaza').add('deco', 0, 0, 7, 44, 5, 8, 7.4, 8, { name: 'The Needle Building', note: 'Observation deck: now at street level', look: 'spire', hero: true, tint: [0.62, 0.58, 0.51], worth: 1.8, mask: (ix, iy, iz) => {
    const ax = Math.abs(ix - 3), az = Math.abs(iz - 2); return iy < 3 ? true : iy < 9 ? ax < 3 || az < 2 : iy < 33 ? ax < 3 && az < 2 : iy < 36 ? ax < 2 && az < 2 : ax === 0 && az === 0; } });
  b.zone('needle', 'THE NEEDLE', 'Tall, pointed, in the way', 0, 0, 110, 1, 'tower');
  // a building shaped like a slice of cake, where the avenue cuts across
  b.claim(4, 5).add('deco', -8, 2, 5, 11, 8, 7, 7.4, 7.6, { name: 'The Wedge', note: 'Narrow escape: denied', hero: true, tint: [0.58, 0.5, 0.4], worth: 1.6, mask: (ix, _y, iz) => ix <= Math.floor(((iz + 1) * 5) / 8) - (iz < 1 ? 1 : 0) || (iz === 0 && ix === 0) }); b.lot(COMMUTER, 26, -14, 2, 5, 3.4, 7, 0.8);
  // the square that never shuts up
  b.claim(3, 3, 'plaza'); for (const [dx, dz, w] of [[-26, -22, 3], [26, -24, 3], [-26, 20, 3], [26, 18, 3]] as const) b.add('glass', dx, dz, w, 9, 4, 6.6, 7.4, 7.2, { name: 'Musical Theatre', note: 'The show will not go on', tint: [0.2, 0.18, 0.26] });
  for (let i = 0; i < 4; i++) b.add('billboard', -9 + i * 6, -30 + i * 20, 1, 3, 2, 1.6, 6, 6, { name: 'Advertisement', note: '4 billion views. 1 crash.', tint: [0.9, 0.3 + i * 0.15, 0.2] }); for (let i = 0; i < 6; i++) b.prop(i % 2 ? 'hotdog' : 'billboardpost', -10 + i * 4, 30, 0);
  b.zone('square', 'THE LOUD SQUARE', 'Brought to you by everybody', 0, 0, 60, 0.6, 'star');
  // the station: a stone hall, and the tower somebody was allowed to put behind it
  b.claim(5, 3).bldg('deco', 0, 10, 60, 42, 26, { name: 'Grand Terminal', note: 'All trains delayed', hero: true, worth: 2.2, tint: [0.64, 0.59, 0.5], look: 'terminal', yaw: 0 }); b.add('glass', 0, -25, 7, 26, 2, 8, 7.4, 8, { name: 'Airline Building (no airline)', note: 'Baggage: lost', tint: [0.36, 0.36, 0.35] });
  // next door to the needle: where the carts sleep
  b.claim(4, 3, 'lot').bldg('warehouse', 0, -14, 60, 34, 13, { name: 'Hot Dog Cart Depot', note: '400 propane bottles, one permit', hero: true, tint: [0.75, 0.6, 0.12], worth: 1.4, explosive: { kind: 'propane', power: 3, radius: 46, delay: 0.3 } }, 9); b.lot([['foodtruck', 4], ['van', 1], ['icecream', 1]], 0, 13, 11, 2, 5.4, 10, 0.95); for (let i = 0; i < 22; i++) b.prop('hotdog', -31 + (i % 11) * 6.2, 27 + Math.floor(i / 11) * 5, 0); b.zone('carts', 'HOT DOG CART DEPOT', '400 propane bottles', 0, 0, 40, 0.8, 'fuel');
  // very thin, very high, very empty
  for (const [c, r, dx, ny, name] of [[3, 2, -18, 39, 'Billionaire Pencil No. 1'], [4, 2, 14, 41, 'Billionaire Pencil No. 2']] as const) { b.claim(c, r).add('glass', dx, -20, 2, ny, 2, 8, 7.4, 8, { name, note: 'Units sold: 60. Units lived in: 0', hero: true, worth: 4.2, tint: [0.3, 0.34, 0.38] }); b.bldg('deco', -dx * 0.9, -14, 28, 30, 74, { tint: STONE[c % 4] }); b.bldg('concrete', 0, 22, 66, 20, 44, {}); }
  // on the river: a slab and a low hall for people who write statements
  b.claim(6, 3, 'plaza').add('glass', -8, 4, 2, 17, 7, 9, 7.4, 8, { name: 'Headquarters of Strongly Worded Statements', note: 'Deeply concerned', hero: true, worth: 2.2, tint: [0.2, 0.32, 0.32] }); b.bldg('concrete', 18, 10, 18, 36, 12, { name: 'Hall of Resolutions', note: 'Adopted, 193 to 1' });
  b.lot([['limo', 2], ['suv', 1]], 20, -23, 5, 2, 3.6, 10.5, 1); b.zone('statements', 'STRONGLY WORDED STATEMENTS', '18,000 unpaid parking tickets', 0, 0, 50, 0.6, 'tower');
  b.claim(2, 4).bldg('warehouse', 0, 0, 66, 62, 26, { name: 'Basketball Arena', note: 'Season tickets: partially refunded', hero: true, tint: [0.5, 0.46, 0.4], worth: 3 }, 9);
  // no windows, no sign, no comment
  b.claim(5, 9).add('brutalist', -14, 0, 4, 19, 5, 7.8, 7.4, 7.8, { name: 'Windowless Skyscraper', note: 'Nobody knows. We asked.', hero: true, tint: [0.47, 0.41, 0.36], worth: 4, role: 'comms' }); b.bldg('deco', 22, 0, 22, 62, 40, { tint: STONE[1] });
  b.zone('windowless', 'WINDOWLESS SKYSCRAPER', 'It can hear you', 0, 0, 45, 0.6, 'tower');
  b.claim(5, 11).bldg('deco', 0, -8, 52, 40, 30, { name: 'The Exchange', note: 'Closing bell rung early', hero: true, worth: 5, tint: [0.68, 0.65, 0.58] }); b.zone('exchange', 'THE EXCHANGE', 'Markets react', 0, 0, 40, 0.65, 'star');
  // steam plant by the bridge: oil, transformers, darkness
  b.claim(7, 8, 'refinery'); for (const [dx, dz] of [[-24, -20], [-2, -21], [-24, 8], [-2, 9]] as const) tank(b, dx, dz, 19, 15, 2.8, { name: 'Heating Oil Tank', note: 'Winter: cancelled' }); b.bldg('brick', 26, -6, 16, 56, 26, { name: 'Steam Plant', note: 'Letting off some', tint: BRICK[0], worth: 2, explosive: { kind: 'gas', power: 2.4, radius: 34, delay: 0.3 } });
  for (const dz of [-20, 6, 28]) b.add('brick', 12.8, dz, 1, 9, 1, 5, 7.4, 5, { name: 'Smokestack', hp: 0.7 }); for (let i = 0; i < 3; i++) b.car('tanker', -26 + i * 5, 30, 0);
  b.zone('steam', 'STEAM PLANT', 'Under pressure since 1882', 0, 0, 45, 0.85, 'boom');
  // moored where everybody can see it: eleven months of the year it is a hazard, once it is a holiday
  b.at(384, 292).add('ship', 0, 0, 2, 1, 5, 9, 5, 9, { name: 'Fireworks Barge', note: 'Independence day came early', hero: true, y: -3, tint: [0.35, 0.1, 0.09], hp: 0.5, explosive: { kind: 'fireworks', power: 2.4, radius: 38, delay: 0.2 }, worth: 3 }); b.zone('barge', 'FIREWORKS BARGE', 'Do not light', 0, 0, 40, 0.8, 'star');
  b.at(-110, 850).add('ship', 0, 0, 3, 3, 9, 7, 5, 9, { name: 'Free Ferry', note: 'Worth every cent', y: -3, tint: [0.8, 0.36, 0.06], mask: (_x, iy, iz) => iy < 2 || (iz > 1 && iz < 7) }); b.claim(5, 12).bldg('concrete', 0, 14, 60, 34, 12, { name: 'Ferry Terminal', note: 'Next departure: no', look: 'terminal', yaw: 0, tint: [0.4, 0.5, 0.52] }); b.lot([['taxi', 1]], 0, -20, 12, 2, 3.6, 7, 0.9);
  b.at(-143, 1020); statue(b, 0, 0, PI * 0.9, 'Large Green Woman', 'Holding a torch for somebody'); b.zone('lady', 'LARGE GREEN WOMAN', 'Mind the torch', 0, 0, 90, 0.6, 'star'); for (let i = 0; i < 12; i++) b.prop('tree', b.rng.range(-26, 26), b.rng.range(-26, 26), 0, 1.1);
  for (const [i, dz] of [-14, 0, 14].entries()) sphere(b, -24, dz, 8, 1.8, { name: 'Torch Gas', note: i === 1 ? 'Eternal flame, monthly plan' : undefined });
  // behind her, where whatever fells her comes down: the car ferry, sold out
  b.add('ship', -74, 32, 4, 2, 11, 6.5, 5, 7.5, { name: 'The Less Free Ferry', note: 'Cars: extra', y: -3, tint: [0.8, 0.36, 0.06], mask: (ix, iy, iz) => iy === 0 || ((ix === 0 || ix === 3) && iz % 4 !== 1) }); b.lot(COMMUTER, -74, 32, 4, 11, 3.2, 7.2, 0.96, 0, 2);
  b.at(0, 0); b.zone('bridge', 'THE HANGING BRIDGE', 'For sale again', 432, 336, 90, 0.9, 'car'); b.zone('bridge2', 'THE OTHER BRIDGE', 'Also for sale', 240, 528, 80, 0.75, 'car');
  b.air('blimp', 520, 330, -170, 0.6); b.air('banner', 640, 420, -120, 1.2, { note: 'Marry me, Insurance' }); for (let k = 0; k < 8; k++) b.air('drone', 150 + (k % 3) * 22, 180 + (k % 4) * 26, -70 + k * 22); b.air('weatherballoon', 900, 760, -260);
}

export const NEW_YORK: Place = {
  def: {
    id: 'newyork', n: 2, name: 'NEW YORK', hint: 'Hard to park.', lat: 40.7484, lon: -73.9857, turn: 29, squeeze: 8, seed: 10001, light: 'crisp',
    blocks: [
      ',~WppW,~,LLL',
      ',~MppM,~,LLL',
      ',~T##TM~,##L',
      ',~T####~,##L',
      ',~#T#TM~~LLL',
      ',~MM#MM~~LLL',
      'L~,MMMM,~~LL',
      'L~~MWWW#~~LL',
      'L~~,WWW#~~LL',
      'L,~,S#~~~LLL',
      'L,~,pS~~LLLL',
      'L,~~S#~~#LLL',
      'p,~~p#~~LLLL',
    ],
    legend, prices: 1.35, traffic: { density: 0.62, left: false, mix: { taxi: 46, limo: 2.5, pickup: 4, bus: 6, schoolbus: 2, rv: 0.2, garbage: 3.5, foodtruck: 2.6 } }, medals: [100e6, 400e6, 1200e6],
    kits: [{ kit: 'substation', col: 7, row: 7 }, { kit: 'stadium', col: 9, row: 2, name: 'Baseball Stadium', note: 'Rained out' }, { kit: 'port', col: 8, row: 11, turn: 3 }],
    roads: [{ kind: 'bridge', axis: 0, line: 336, lo: 292, hi: 572, y: 26, width: 24, lanes: 6, name: 'The Hanging Bridge' }, { kind: 'bridge', axis: 0, line: 528, lo: 100, hi: 384, y: 24, width: 22, lanes: 6, name: 'The Other Bridge' }],
  },
  x0: -432, z0: -432, flow: { 0: [2, 6, 11], 2: 'all' }, queues: [[0, 4, 2, 5, 0.84], [0, 4, 9, 10, 0.5], [0, 5, 2, 6, 0.84], [0, 3, 2, 4, 0.55], [0, 8, 4, 6, 0.75], [0, 10, 4, 5, 0.8], [2, 4, 3, 5, 0.85]],
  signs: { course: 245, cash: [[-96, 8, 48], [-48, 8, -64]], x2: [-144, 8, 48], x4: [-48, 8, 112], heartbreaker: [-48, 8, 82], crashbreaker: [96, 8, 48] },
  dress,
};
