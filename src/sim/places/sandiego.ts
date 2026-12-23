/** San Diego: a bay full of grey ships, a flat one in the middle with aircraft on it, a high blue bridge, an airport far too close to everything, one thin beach. */
import { PI } from '../dmath.ts';
import type { Vec3 } from '../../types.ts';
import { type Builder, COMMUTER, type Place, type Recipe, setback } from './builder.ts';
import { fuse, hangar, jet, navyShip, port, sphere, tank } from './kits.ts';

const STUCCO: Vec3[] = [[0.74, 0.7, 0.62], [0.7, 0.62, 0.5], [0.78, 0.75, 0.7], [0.66, 0.5, 0.38]];
const legend: Record<string, Recipe> = {
  T: { kind: 'city', plan: 'towers', mix: [['glass', 5], ['concrete', 4]], floors: [16, 38], cover: 0.88, tints: [], parked: 0.22 },
  M: { kind: 'city', plan: 'quad', mix: [['concrete', 4], ['brick', 2], ['glass', 2], ['retail', 1]], floors: [4, 11], cover: 0.85, tints: STUCCO, parked: 0.24 },
  W: { kind: 'city', plan: 'rows', mix: [['brick', 4], ['concrete', 4, 'mission'], ['retail', 2]], floors: [3, 5], cover: 0.75, tints: STUCCO, parked: 0.34 },
  h: { kind: 'suburb', plan: 'houses', mix: [['house', 3, 'mission'], ['house', 2]], floors: [1, 2], cover: 0.72, tints: STUCCO, parked: 0.14 },
  N: { kind: 'port', plan: 'sheds', mix: [['warehouse', 1]], floors: [3, 4], cover: 0.8, tints: [[0.5, 0.52, 0.53], [0.44, 0.47, 0.5]], parked: 0.2 },
  p: { kind: 'park', plan: 'trees', mix: [], floors: [0, 0], cover: 0.7, tints: [], parked: 0.14 },
};

function dress(b: Builder): void {
  // the flat one: hull, island, aircraft in rows, and the rest of the deck is a car park
  b.luck(1, 1); b.at(-30, 0); const deck = 15, hull = b.add('ship', 0, 0, 27, 3, 5, 7, 6, 6.6, { name: 'The Continuing Resolution', note: 'Flat on purpose. Now flatter', hero: true, y: -3, tint: [0.4, 0.43, 0.45], worth: 1.4, hp: 1.2, mask: (ix, iy, iz) => iy > 0 || (ix > 0 && ix < 26 && iz > 0 && iz < 4) || (ix > 1 && ix < 26) });
  b.add('ship', 14, -13.4, 4, 3, 1, 7, 6, 6, { name: 'The Island (of the ship)', y: deck, tint: [0.42, 0.45, 0.47], worth: 2, mask: (ix, iy) => iy < 2 || ix === 1 }); if (hull.y !== -3) return;
  for (let i = 0; i < 8; i++) jet(b, -80 + i * 17.4, 7.6, 0, deck, { name: 'Museum Jet', note: 'Not for sale. Not any more' }); for (let i = 0; i < 4; i++) jet(b, -72 + i * 18, -8.4, PI, deck, { name: 'Museum Jet' });
  b.lot(COMMUTER, 72, 9, 9, 1, 3, 8, 0.95, 0, deck); b.lot(COMMUTER, 73, 0, 9, 1, 3, 8, 0.95, 0, deck); b.lot(COMMUTER, 66, -12, 12, 1, 3, 8, 0.95, 0, deck); b.lot(COMMUTER, 41.5, -3.4, 8, 1, 3, 8, 1, 0, deck); b.lot(COMMUTER, 38, -10.2, 6, 1, 3, 8, 1, 0, deck);
  b.zone('flattop', 'THE FLAT ONE', 'Aircraft in rows. Domino, anyone', 0, 0, 110, 1, 'star');
  // the navy, at anchor, at length
  const magazine = (power: number) => ({ explosive: { kind: 'tnt' as const, power, radius: power * 13 + 14, delay: 0.35 } }); b.at(0, 0);
  const fleet = [navyShip(b, 40, 176, -0.72, 14, 'The Undisclosed Amount', 'Crew also on shore leave', false, magazine(3)), navyShip(b, -62, -104, -0.14, 12, 'The Awkward Silence', '…', false, magazine(3)), navyShip(b, -262, -66, 0.16, 18, 'The Cost Overrun', 'Delivered nine years late', true, magazine(4)), navyShip(b, -424, 10, -0.5, 14, 'The Strongly Worded Letter', 'Crew on shore leave', false, magazine(3))];
  fuse(fleet, 1.3, true); // one loses its temper, the others answer
  b.add('ship', -250, -118, 13, 1, 2, 6.5, 6, 4.5, { name: 'The Quiet Part', note: 'Said out loud', y: -3, yaw: -0.1, tint: [0.09, 0.1, 0.11], worth: 2, mask: (ix, _y, iz) => iz === 0 || (ix > 0 && ix < 12) }); b.zone('navy', 'THE NAVY', 'Short temper, long budget', -262, -66, 90, 0.5, 'port');
  // naval station: piers, ships side by side, fuel where everybody can see it
  b.claim(11, 7, 'port'); for (const [dx, dz] of [[-22, -24], [-22, 0], [-22, 24], [3, -24], [3, 24]] as const) tank(b, dx, dz, 19, 13, 2.8, { name: 'Naval Fuel Tank', note: 'Smoking lamp: out' }); sphere(b, 4, 0, 13, 2.6); b.bldg('warehouse', 27, 0, 14, 62, 11, { name: 'Procurement Office', note: 'One hammer: $640' }); for (let i = 0; i < 4; i++) b.car('tanker', -10, -30 + i * 20, 0);
  b.zone('fuelpier', 'FUEL PIER', 'Smoking lamp is lit', 0, 0, 60, 0.95, 'boom');
  port(b, { kit: 'port', col: 8, row: 5 }, 34); b.claim(11, 6, 'port').bldg('warehouse', 4, -2, 56, 56, 15, { name: 'Dry Dock (wet)', note: 'Budget: exceeded', tint: [0.46, 0.5, 0.53], worth: 2 }, 9); b.lot(COMMUTER, -31, 0, 1, 8, 3, 7, 0.9);
  b.at(0, 0); for (const [i, name] of ['The Second Opinion', 'The Friendly Reminder', 'The Terms and Conditions'].entries()) navyShip(b, 364, 394 + i * 44, 0, 12, name, ['Unnecessary surgery', 'Third and final', 'Nobody has read them'][i]);
  // flying school across the water: its own island, its own runway, rows and rows of them
  b.at(-300, 150); for (let r = 0; r < 2; r++) { for (let i = 0; i < 6; i++) jet(b, 60 + r * 28, -44 + i * 19, 0, 0, { name: r ? 'Trainer Jet' : 'Patrol Jet', note: r ? 'Student driver' : 'Unit price: classified' }); }
  for (let i = 0; i < 3; i++) hangar(b, 128, -30 + i * 56, 0, `Hangar ${'ABC'[i]}`, { note: i === 1 ? 'Doors: open. Regrettably' : undefined }); b.add('concrete', 60, 92, 1, 4, 1, 8, 6, 8, { name: 'Control Tower', note: 'Cleared to land. Not here', look: 'watchtower', yaw: 0 }); sphere(b, 78, 88, 13, 2.6, { name: 'Jet Fuel' }); sphere(b, 94, 88, 13, 2.6, { name: 'Jet Fuel' });
  b.lot([['pickup', 3], ['van', 2], ['tanker', 1], ['boxtruck', 1]], 74, 126, 10, 3, 5.6, 17.5, 0.9); b.lot([['pickup', 3], ['van', 2], ['tanker', 2]], 38, 4, 1, 7, 6, 17.5, 1); b.lot(COMMUTER, 150, 122, 14, 3, 3.1, 8, 0.8); b.zone('airstation', 'AIR STATION', 'Parked in rows, for convenience', 74, 20, 70, 0.85, 'star');
  // the airport with the famous approach
  b.at(-150, -288); b.bldg('concrete', 10, 13, 150, 18, 11, { name: 'International Airport', note: 'Now boarding: no groups', look: 'terminal', yaw: 0, hero: true, worth: 3, tint: [0.72, 0.72, 0.7] }, 11); for (let i = 0; i < 6; i++) jet(b, -56 + i * 26, -8, PI / 2, 0, { name: 'Budget Airliner', note: 'Seat pitch: irrelevant', tint: [0.8, 0.8, 0.78], cell: 9_000_000 }); b.lot([['taxi', 5], ['sedan', 4], ['hatch', 2]], 10, 28, 26, 1, 5.6, 6, 0.9, PI / 2); b.zone('airport', 'AIRPORT', 'Your flight has been moved to never', 0, 10, 80, 0.7, 'star');
  // downtown
  b.claim(8, 3, 'plaza').add('glass', -10, 0, 4, 27, 6, 8, 7.4, 8, { name: 'Biotech Startup', note: 'Phase 3: rubble', hero: true, tint: [0.2, 0.32, 0.36], worth: 1.6, mask: setback(4, 27, 6, [[0.7, 1]]) }); b.bldg('retail', 24, 0, 18, 60, 7.4, { name: 'Fish Taco Institute', note: 'Peer reviewed' }); b.zone('downtown', 'DOWNTOWN', 'Flight path', 0, 0, 90, 0.8, 'tower');
  b.claim(7, 4, 'plaza').bldg('concrete', -2, 2, 56, 40, 14, { name: 'Convention Center', note: 'Everybody was in costume anyway', look: 'terminal', yaw: 0, hero: true, worth: 2.6, tint: [0.82, 0.83, 0.82] }, 11); b.lot(COMMUTER, 0, 30, 12, 1, 3.2, 8, 0.85);
  // the grand old wooden one on the beach
  b.claim(7, 8, 'park').add('house', 0, 0, 7, 4, 5, 8.6, 5.4, 8.6, { name: 'Grand Beach Hotel', note: 'White wood, red roof, black mold', look: 'mission', hero: true, tint: [0.82, 0.8, 0.76], cell: 2_600_000, mask: (ix, iy, iz) => (ix > 0 && ix < 6 && iz === 2 ? false : iy < 3 || (ix < 2 && iz < 2)) }); b.lot(COMMUTER, 0, 31, 14, 1, 3.3, 7, 0.8); b.zone('hotel', 'GRAND BEACH HOTEL', 'Checkout: immediate', 0, 0, 45, 0.55, 'tower');
  b.at(0, 0); b.zone('bridge', 'THE BIG BLUE BRIDGE', 'Toll waived', 290, 336, 90, 0.9, 'car'); for (let k = 0; k < 40; k++) { const x = -250 + k * 16, z = 384 + (k > 18 ? (k - 18) * 7.5 : 0); b.prop('palm', x, z, 0, 0.9 + 0.3 * ((k * 7) % 5) / 5); } for (let k = 0; k < 14; k++) b.prop('umbrella', -120 + k * 13, 392, 0, 1);
  // a brisk little fleet of something, over the harbour, on no known schedule
  b.luck(9, 9); const R = b.rng, spots = [[-150, 40], [-262, -66], [40, 176], [-60, -110], [-200, 30], [70, 60], [-330, -20], [-20, 90], [-120, -60]] as const;
  for (let k = 0; k < 5; k++) b.visitor('mint', 1 + k * 0.13, 0.85, spots.map(([x, z]): Vec3 => [Math.round(x + R.range(-55, 55)), Math.round(R.range(26, 74)), Math.round(z + R.range(-45, 45))]));
  b.air('blimp', 250, 300, -30, 0.5); b.air('banner', 330, 260, 90, 1.2, { note: 'Happy hour at the fuel pier' }); for (let k = 0; k < 7; k++) b.air('drone', 110 + (k % 2) * 30, 120 + (k % 3) * 18, -60 + k * 24); b.air('weatherballoon', 760, 640, -250);
}

export const SAN_DIEGO: Place = {
  def: {
    id: 'sandiego', n: 3, name: 'SAN DIEGO', hint: 'Home of the Navy. Ask about the mints.', lat: 32.7151, lon: -117.179, turn: 0, squeeze: 8, seed: 92101, light: 'bay',
    blocks: [
      'hh,....MMMppM',
      'hh,,,,,,TTppM',
      ',~~~~~~,TTTMW',
      ',~~~~~~,#TTMh',
      '~,..,~~#M##hh',
      '~....h~~###hh',
      '~....hhh~~~#h',
      '~,,,,,hp~~~#N',
      '~~~~~~,#~~~NN',
      '~~~~~~~~,,~,N',
      '~~~~~~~~~,~~,',
    ],
    legend, prices: 1.3, traffic: { density: 0.7, left: false, mix: { taxi: 6, pickup: 16, police: 3.5 } }, medals: [600e6, 2000e6, 4000e6],
    kits: [{ kit: 'stadium', col: 9, row: 4, name: 'Ballpark', note: 'Seventh-inning stretch marks' }, { kit: 'gas', col: 11, row: 8, note: '$6.89 / gallon, plus the bridge' }],
    roads: [{ kind: 'elevated', axis: 0, line: 336, lo: 106, hi: 474, y: 30, width: 18, lanes: 4, name: 'The Big Blue Bridge' }, { kind: 'bridge', axis: 0, line: -240, lo: -336, hi: 48, y: 0, width: 20, lanes: 4, name: 'Harbor Drive' }, { kind: 'runway', axis: 0, line: -318, lo: -330, hi: 30, y: 0, width: 26, lanes: 0, name: 'Runway 27' }, { kind: 'runway', axis: 2, line: -350, lo: 80, hi: 380, y: 0, width: 26, lanes: 0, name: 'Runway 18' }],
  },
  x0: -624, z0: -336, palms: true, flow: { 0: [1, 2, 6, 9], 2: 'all' }, queues: [[0, 3, 7, 10, 0.85], [0, 4, 7, 9, 0.85], [0, 7, 11, 12, 0.85], [2, 8, 3, 4, 0.85], [2, 12, 6, 8, 0.8], [2, 11, 6, 8, 0.7]],
  signs: { course: 246, cash: [[-30, 23, 0], [144, 8, 48]], x2: [144, 8, 80], x4: [-103, 6, 0], heartbreaker: [-103, 6, 30], crashbreaker: [192, 8, 48] },
  dress,
};
