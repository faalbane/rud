/** Los Angeles: beach and port to the south, refinery and everything else that burns to the east, downtown in the middle, one donut. Version 2's city, block for block. */
import { CITY } from '../../config.ts';
import { PI } from '../dmath.ts';
import type { Builder, Place, Recipe } from './builder.ts';
import { COMMUTER, setback } from './builder.ts';

const legend: Record<string, Recipe> = {
  D: { kind: 'city', plan: 'towers', mix: [['glass', 5], ['concrete', 3], ['deco', 2]], floors: [19, 40], cover: 0.85, tints: [], parked: 0.2 },
  M: { kind: 'city', plan: 'quad', mix: [['brick', 4], ['concrete', 4], ['glass', 2], ['retail', 1.5], ['brutalist', 0.6]], floors: [5, 13], cover: 0.92, tints: [], parked: 0.17 },
  E: { kind: 'city', plan: 'sheds', mix: [['brick', 4], ['retail', 4], ['warehouse', 3], ['concrete', 1]], floors: [3, 7], cover: 0.7, tints: [] },
  h: { kind: 'suburb', plan: 'houses', mix: [['house', 1]], floors: [1, 2], cover: 1, tints: [], parked: 0.1 },
  p: { kind: 'park', plan: 'trees', mix: [], floors: [0, 0], cover: 0.8, tints: [] },
};

function garage(b: Builder, c: number, r: number, hero: boolean): void {
  b.claim(c, r); const s = b.add('parking', 0, 0, 7, 4, 7, 8, 6.4, 8, { name: 'Parking Garage', note: 'Lost ticket fee: $45', hero }); b.lot(COMMUTER, 0, 0, 9, 4, 6, 15, 0.62, 0, s.ny * s.sy);
}
function dress(b: Builder): void {
  // the tallest thing in town
  b.claim(5, 3, 'plaza').add('glass', 2, 13, 5, 32, 5, 7.6, 7.4, 7.6, { name: 'AI Startup HQ', note: 'Pre-revenue. Pre-product. Post-building.', hero: true, tint: [0.1, 0.16, 0.24], worth: 1.5, mask: setback(5, 32, 5, [[0.62, 1], [0.88, 2]]) });
  for (const [dx, dz] of [[-30, -30], [30, -30], [-30, 30], [30, 30]]) b.prop('billboardpost', dx, dz);
  b.zone('downtown', 'DOWNTOWN', 'Tall. Expensive. Leaning.', 0, 0, 120, 1, 'tower');
  b.claim(4, 4).add('concrete', -14, 0, 3, 30, 3, 7, 7.4, 7, { name: 'Luxury Condos (all vacant)', note: '0 residents displaced. 312 LLCs displaced.', hero: true, tint: [0.72, 0.7, 0.67], worth: 2.6 }); b.bldg('retail', 20, 0, 22, 58, 7.4, { name: 'Members-Only Salad Bar' });
  b.claim(5, 5).add('deco', 0, 0, 7, 21, 7, 7.4, 7.4, 7.4, { name: 'First National Bank of Oops', note: 'FDIC insured up to $250,000', hero: true, worth: 1.5, mask: setback(7, 21, 7, [[0.35, 1], [0.66, 2], [0.9, 3]]) });
  b.claim(6, 4).add('glass', 12, -4, 4, 20, 5, 7.5, 7.4, 7.5, { name: 'Crypto Exchange', note: 'Funds are safe. Building is not.', hero: true, tint: [0.3, 0.22, 0.06], worth: 1.4 }); b.bldg('retail', -22, 0, 20, 40, 7.4, { name: 'NFT Gallery', note: 'Assessed damage: $0', hero: true, cell: 0, tint: [0.75, 0.75, 0.78] });
  b.claim(4, 2).add('glass', 0, 4, 6, 24, 4, 7.6, 7.4, 7.6, { name: 'Management Consultants', note: 'They recommend a new building. $4M.', hero: true, worth: 1.3 });
  b.claim(6, 2, 'plaza').add('brutalist', 0, 0, 8, 9, 6, 7.8, 7.4, 7.8, { name: 'Department of Permits', note: 'Demolition permit: still pending', hero: true, role: 'paperwork', mask: (ix, iy) => (iy < 2 ? ix > 1 && ix < 6 : iy > 6 || ix % 7 !== 6) });
  { // the park, the diner and what is on its roof
    b.claim(3, 5, 'park').bldg('retail', 0, 10, 26, 16, 6, { name: 'Donut Diner', note: 'Now 100% hole', hero: true, tint: [0.75, 0.4, 0.5] }); const [x, z] = b.centre(3, 5); b.donut = { x, y: 6 + 8.6, z: z + 10, yaw: PI / 2, R: 5.6, r: 3, value: 2_750_000, label: 'World’s Largest Donut' };
    b.zone('donut', 'GIANT DONUT', 'It rolls', 0, 0, 36, 0.5, 'donut'); for (let k = 0; k < 22; k++) { const dx = b.rng.range(-34, 34), dz = b.rng.range(-34, 34); if (Math.abs(dx) > 20 || dz < -24 || dz > 22) b.prop('tree', dx, dz, b.rng.range(0, 6), b.rng.range(0.9, 1.7)); }
  }
  garage(b, 7, 3, true); garage(b, 3, 2, false); garage(b, 5, 6, false);
  b.claim(2, 1).bldg('retail', 0, 0, 66, 60, 12, { name: 'Dying Mall', note: 'We put it out of its misery', hero: true, worth: 0.8 });
  b.claim(0, 1, 'park'); for (let i = 0; i < 3; i++) b.add('greenhouse', -22 + i * 22, 0, 2, 1, 6, 8, 6, 8, { name: 'Botanical Garden' }); for (let k = 0; k < 22; k++) { const dz = b.rng.range(-34, 34); if (Math.abs(dz) > 27) b.prop('tree', b.rng.range(-34, 34), dz, b.rng.range(0, 6), b.rng.range(0.9, 1.7)); }
  // the port has two and a half blocks and the whole south-western shore
  b.claim(1, 7, 'port'); b.claim(0, 6, 'port'); for (let i = 0; i < 4; i++) b.add('container', -24 + i * 16, 0, 1, 5, 4, 6.1, 2.6, 12.2, { name: 'Shipping Containers', mask: (_x, iy, iz) => iy < 2 + ((i * 7 + iz * 5) % 4) }); for (let i = 0; i < 4; i++) b.car('semi', -28 + i * 18, 37, PI / 2);
  b.claim(0, 7, 'port'); for (let i = 0; i < 8; i++) b.add('container', -28 + (i % 4) * 18.5 + (i > 3 ? 96 : 0), -4, 1, 4, 3, 6.1, 2.6, 12.2, { name: 'Shipping Containers', note: i === 2 ? 'Your package was in there' : undefined, mask: (_x, iy, iz) => iy < 2 + ((i * 5 + iz * 3) % 3) });
  const quay = CITY.SHORE_Z - b.centre(0, 7)[1]; for (let i = 0; i < 3; i++) b.add('crane', -20 + i * 64, quay - 12, 1, 7, 2, 7, 8, 9, { name: 'Gantry Crane', note: 'Lead time: 4 years', hero: i === 1 });
  b.add('ship', 40, quay + 30, 22, 3, 4, 8, 6.5, 7, { name: 'Container Ship', note: 'Still faster than the canal', hero: true, y: -3, mask: (ix, iy) => iy < 2 || ix > 18 }); for (let i = 0; i < 6; i++) b.car('forklift', -26 + i * 24, 26, b.rng.range(0, 6)); b.zone('port', 'PORT', 'Free shipping', 0, 0, 70, 0.55, 'port');
  b.at(0, 0).zone('freeway', 'FREEWAY', 'Rush hour', 40, CITY.FREEWAY_Z, 60, 0.7, 'car'); for (let k = 0; k < 46; k++) b.prop('palm', -540 + k * 24, CITY.SHORE_Z - 13, 0, 0.9 + 0.3 * ((k * 7) % 5) / 5);
  // somebody lives in the wooded hills west of town and would like to be left alone
  b.at(0, 0); b.biped = { x: -1060, y: b.ground(-1060, -420), z: -420, yaw: 0.7, r: 60, value: 1_250, label: 'Blurry Photograph, Sold to Tabloid', note: 'Unconfirmed large biped. Annoyed.' };
  // up in the air, on the way in from the desert
  b.air('weatherballoon', 1010, 860, -330); b.air('weatherballoon', 760, 660, -180); b.air('blimp', 330, 400, -40, 0.5); b.air('banner', 470, 330, -210, 1.2); for (let k = 0; k < 9; k++) b.air('drone', 420 - (k % 2) * 40, 230 + (k % 3) * 18, -200 + k * 36);
}

export const LOS_ANGELES: Place = {
  def: {
    id: 'losangeles', n: 1, name: 'LOS ANGELES', hint: 'Bring a car. Everybody else did.', lat: 33.797, lon: -118.21, turn: 0, squeeze: 8, seed: CITY.SEED, light: 'gold',
    blocks: ['EEEEEEhh#h', '#E#MMMM#E#', 'E####D#MM#', 'E##DD#M#M#', 'EEMp#D#MM#', 'EE##D#DM##', '#EEMM#####', '##E#EE#EEE'],
    legend, prices: 1.15, traffic: { density: 0.45, left: false, mix: {} }, medals: [800e6, 3000e6, 5000e6],
    kits: [
      { kit: 'stadium', col: 1, row: 2 }, { kit: 'refinery', col: 8, row: 5 }, { kit: 'fireworks', col: 9, row: 3 }, { kit: 'tnt', col: 9, row: 4 }, { kit: 'reactor', col: 9, row: 2 }, { kit: 'grain', col: 8, row: 0 }, { kit: 'substation', col: 9, row: 1 },
      { kit: 'datacentre', col: 7, row: 6 }, { kit: 'dealership', col: 6, row: 6 }, { kit: 'gas', col: 2, row: 5 }, { kit: 'gas', col: 7, row: 1 }, { kit: 'gas', col: 3, row: 7 }, { kit: 'gas', col: 6, row: 7 },
    ],
    roads: [{ kind: 'elevated', axis: 0, line: CITY.FREEWAY_Z, lo: -560, hi: 560, y: CITY.FREEWAY_Y, width: CITY.FREEWAY_W, lanes: 6, name: 'Elevated Freeway' }],
  },
  x0: CITY.X0, z0: CITY.Z0, palms: true, flow: { 0: 'all', 2: 'all' }, queues: [[0, 4, 3, 6, 0.9], [2, 9, 1, 6, 0.62], [2, 6, 2, 4, 0.6], [2, 3, 2, 3, 0.5], [2, 5, 2, 4, 0.9]],
  signs: { course: 246, cash: [[0, 8, 0], [240, 20, 96]], x2: [-96, 8, 0], x4: [96, 8, -128], heartbreaker: [96, 8, -98], crashbreaker: [144, 8, 0] },
  dress,
};
