/** Nevada: a white dry lake, a runway that is on no map, hangars that are only about the weather, bunkers in a line, and a diner. */
import { PI } from '../dmath.ts';
import type { Vec3 } from '../../types.ts';
import { type Builder, COMMUTER, type Place, type Recipe } from './builder.ts';
import { bunker, fuse, gas, hangar, jet, saucer, sphere, tank } from './kits.ts';

const SAND: Vec3[] = [[0.62, 0.55, 0.43], [0.56, 0.5, 0.4], [0.66, 0.6, 0.5]];
const legend: Record<string, Recipe> = {
  b: { kind: 'lot', plan: 'rows', mix: [['warehouse', 2], ['concrete', 3], ['retail', 1]], floors: [2, 3], cover: 0.35, tints: SAND, parked: 0.3 },
  r: { kind: 'lot', plan: 'bare', mix: [], floors: [0, 0], cover: 0, tints: [], parked: 0.5 },
};

function dress(b: Builder): void {
  b.luck(1, 1); b.at(0, 0); const R = b.rng;
  // the big one, and what came out of it this morning
  b.add('warehouse', 0, 0, 11, 4, 9, 8, 8, 8, { name: 'Hangar 0 (does not exist)', note: 'You are looking at a swamp gas reflection', look: 'hangar', yaw: PI, tint: [0.6, 0.57, 0.5], hero: true, worth: 9 });
  const disc = [[84, -34], [116, -2], [84, 32]].map(([x, z], i) => saucer(b, x, z, { note: ['Origin: "Ohio"', 'Handling: no complaints received', 'Lease return'][i], hero: i === 1 })); fuse(disc, 0.55, true);
  b.lot([['suv', 1]], 82, 72, 11, 2, 3.4, 8, 1); b.lot([['van', 2], ['tanker', 1], ['boxtruck', 1]], 88, -74, 9, 1, 5, 9, 1); b.zone('hangar', 'HANGAR 0', 'There is no Hangar 0', 0, 0, 100, 1, 'star');
  // the weather station of version 2: still only weather
  b.at(-108, -150); hangar(b, 0, -58, PI / 2, 'Hangar 1 (weather)'); hangar(b, -66, -58, PI / 2, 'Hangar 2 (more weather)'); b.add('warehouse', -132, -58, 4, 2, 5, 7, 7, 7, { name: 'Hangar 3 (please stop asking)', look: 'hangar', yaw: PI / 2, tint: [0.42, 0.42, 0.4], hero: true, worth: 2.5 });
  b.add('concrete', 52, -30, 1, 4, 1, 8, 6, 8, { name: 'Cloud Observation Tower', note: 'Cirrus. Probably', look: 'watchtower', yaw: 0, tint: [0.66, 0.63, 0.57] }); for (const [i, x] of [20, -8, -36, -64].entries()) sphere(b, x, 12, 14, 2.4, { name: 'Weather, Bottled', note: i ? undefined : 'Do not shake', mat: 'fuel' });
  b.lot([['suv', 3], ['pickup', 2], ['van', 1]], -104, 6, 9, 3, 3.4, 8, 0.95, 0); b.lot([['boxtruck', 2], ['tanker', 2], ['semi', 2]], -22, -26, 9, 1, 6, 9, 1); for (let i = 0; i < 3; i++) jet(b, -134 + i * 22, 36, PI / 2, 0, { name: 'Black Jet', note: 'You did not see this line item', tint: [0.05, 0.05, 0.055], cell: 60_000_000 }); b.zone('weather', 'WEATHER STATION', 'Nothing to see here', -50, -20, 80, 0.7, 'star');
  // ten bunkers across the lake, on one cable. The last one is the one they mean
  b.at(0, 0); const row = Array.from({ length: 10 }, (_, i) => bunker(b, 30, -128 - i * 54, 0, i < 9 ? { name: `Bunker ${i + 1}`, note: ['Paperwork', 'More paperwork', 'Fireworks (evidence)', 'Paint', 'Batteries, loose', 'Paint thinner', 'Matches', 'Lighters', 'Do not stack'][i] } : { name: 'Bunker 10', note: 'The one they mean', hero: true, worth: 9, explosive: { kind: 'tnt', power: 5.6, radius: 78, delay: 0.5 } })); fuse(row, 0.42, true);
  for (let i = 0; i < 10; i++) { b.car(R.pick(['boxtruck', 'pickup', 'semi', 'suv'] as const), 9, -128 - i * 54 + 7, PI / 2 * (i % 2 ? 1 : -1)); if (i % 2) b.car('suv', 52, -128 - i * 54, 0.4); } b.lot([['boxtruck', 2], ['semi', 2], ['van', 1]], 76, -590, 4, 3, 5, 18, 0.9);
  b.add('crane', 8, -668, 3, 9, 3, 6, 7.4, 6, { name: 'Weather Machine (prototype)', note: 'Forecast: clearing', look: 'lattice', yaw: 0, hero: true, worth: 6, mask: (ix, iy, iz) => (iy < 4 ? ix !== 1 || iz !== 1 : ix === 1 && iz === 1) || iy === 3 }); b.zone('bunkers', 'TEN BUNKERS', 'One cable', 30, -330, 70, 0.55, 'tnt');
  // fuel, and the motor pool: sixty identical cars nobody owns
  b.claim(2, 8, 'lot').lot([['suv', 1]], 0, 2, 17, 7, 3.6, 8.6, 0.96, 0); b.zone('pool', 'MOTOR POOL', 'Unmarked. All of them', 0, 0, 45, 0.6, 'car');
  b.at(-104, 0); for (const [dx, dz] of [[0, -28], [24, -28], [0, -2], [24, -2]] as const) tank(b, dx, dz, 18, 12, 2.7, { name: 'Jet Fuel Tank', note: 'For the weather' }); b.car('tanker', 12, 22, PI / 2); b.car('tanker', -8, 22, PI / 2);
  // the end of the road
  gas(b, { kit: 'gas', col: 8, row: 9, name: 'Last Gas For 87 Miles', note: 'Now also the last gas' }); b.zone('gas', 'LAST GAS', 'For 87 miles', 0, 0, 40, 0.75, 'fuel');
  b.claim(9, 9, 'lot').bldg('retail', -6, -10, 44, 14, 6.5, { name: 'Diner At The End Of The Road', note: 'Pie: out', hero: true, tint: [0.7, 0.72, 0.74], worth: 2.4 }); b.add('billboard', 30, 22, 2, 3, 1, 6, 5, 2, { name: 'Neon Sign', note: 'EARTHLINGS WELCOME', tint: [0.2, 0.9, 0.5] }); b.lot([['pickup', 4], ['rv', 1], ['semi', 1], ['sedan', 3]], -4, 16, 9, 1, 5.4, 9, 0.9);
  b.claim(8, 10, 'lot').lot([['rv', 6], ['van', 2], ['pickup', 1]], 0, 0, 13, 5, 5, 13.5, 0.85); b.claim(9, 10, 'lot').lot([['rv', 5], ['van', 2], ['sedan', 3]], 0, 0, 13, 5, 5, 13.5, 0.7); for (let i = 0; i < 9; i++) b.prop('portapotty', -30 + i * 3, 36, 0); b.prop('tubeman', 34, 36); b.prop('tubeman', -36, -36);
  b.zone('raid', 'THE RAID', 'Cancelled due to parking', -48, 0, 80, 0.7, 'car');
  b.at(0, 0); b.base = { x: 70, z: -470, r: 260, label: 'Dry Lake Weather Station', note: 'Nothing to see here', runway: { x: 180, z: -170, yaw: 0, length: 860, width: 34 }, fence: { x: 0, z: -30, w: 560, d: 420 } };
  // regulars
  b.luck(9, 9); const S = b.rng, spots = (n: number, x: [number, number], y: [number, number], z: [number, number]): Vec3[] => Array.from({ length: n }, () => [Math.round(S.range(...x)), Math.round(S.range(...y)), Math.round(S.range(...z))]), home = (n: number) => spots(n, [-260, 330], [70, 380], [-420, 260]);
  b.visitor('ufo', 0.62, 0.7, home(13)); b.visitor('ufo', 0.8, 0.75, [...home(5), ...spots(4, [100, 900], [200, 620], [-420, 0]), ...home(3), ...spots(3, [-100, 420], [120, 300], [100, 330])]); b.visitor('ufo', 0.95, 0.75, [...home(4), ...spots(6, [200, 1300], [300, 980], [-460, 80]), ...home(3)]);
  for (let k = 0; k < 6; k++) b.air('weatherballoon', 130 + k * 150, 130 + k * 105, -60 - k * 40, 0, { note: ['Officially a weather balloon', 'This one really is', 'Weather'][k % 3] }); b.air('banner', 420, 190, 170, 0.4, { note: 'THEY CANNOT STOP ALL OF US (rain date: Tuesday)' });
  for (let i = 0; i < 5; i++) b.prop('billboardpost', 150 + i * 60, 226, 0);
}

export const NEVADA: Place = {
  def: {
    id: 'nevada', n: 4, name: 'NEVADA', hint: 'There is nothing here. Please do not hit it.', lat: 37.238, lon: -115.805, turn: 0, squeeze: 8, seed: 51, light: 'desert',
    blocks: ['...........', '...........', '...........', '...........', '...........', '...........', '...........', '...........', 'bb#........', 'bb......##.', '........##.'], legend, prices: 0.8, traffic: { density: 0.9, left: false, mix: { rv: 9, semi: 9, pickup: 20, suv: 26, taxi: 0, limo: 0.4, bus: 1, schoolbus: 0.4, tanker: 6, sports: 1, garbage: 0.2, icecream: 0.6, foodtruck: 0.6 } }, medals: [100e6, 400e6, 1200e6], kits: [],
    roads: [{ kind: 'bridge', axis: 0, line: 240, lo: -432, hi: 816, y: 0, width: 14, lanes: 4, name: 'Extraterrestrial-Adjacent Highway' }, { kind: 'bridge', axis: 2, line: 144, lo: 48, hi: 240, y: 0, width: 14, lanes: 4, name: 'Unnumbered Road' }, { kind: 'bridge', axis: 0, line: 48, lo: -336, hi: 144, y: 0, width: 14, lanes: 4, name: 'Unnumbered Road' },
      { kind: 'runway', axis: 2, line: 180, lo: -600, hi: 200, y: 0, width: 34, lanes: 0, name: 'Runway (on no map)' }],
  },
  x0: -336, z0: -720, flow: { 0: [10], 2: [] }, queues: [[2, 5, 8, 9, 0.75], [0, 8, 2, 4, 0.5]],
  signs: { course: 248, cash: [[60, 9, 100], [-60, 9, 20]], x2: [30, 14, -155], x4: [-141, 7, -176], heartbreaker: [-108, 7, -176], crashbreaker: [84, 12, 0] },
  dress,
};
