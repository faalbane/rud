/** Nowhere in particular: sea, plain, desert, ice. Where you come down if you point at nothing. Worth next to nothing, and each has exactly the wrong thing exactly where you hit. */
import type { LandField, Vec3 } from '../../types.ts';
import { dcos, dsin, PI } from '../dmath.ts';
import { hash2 } from '../rng.ts';
import { COMMUTER, type Place, type Recipe } from './builder.ts';
import { gas, jet, lattice, sphere, tank } from './kits.ts';
import world from './fields/world.ts';

type Kind = 0 | 1 | 2 | 3;
let table: Uint8Array | null = null;
/** 240 sea, 241 plain, 242 desert, 243 ice. */
export function nowhereAt(lat: number, lon: number): number {
  if (!table) { table = new Uint8Array(360 * 180); for (let i = 0, at = 0; i < world.length; i++) { const v = world.charCodeAt(i) - 35, k = v >> 2; for (let n = k < 15 ? k + 1 : 16 << (k - 15); n > 0; n--) table[at++] = v & 3; } }
  const i = Math.floor((((lon + 180) % 360) + 360) % 360), j = Math.floor(90 - lat); return 240 + table[i + 360 * (j < 0 ? 0 : j > 179 ? 179 : j)];
}

/** Rolling ground out of nothing but arithmetic, level around the thing in the middle. */
export function* wild(kind: Kind): Generator<void, LandField, void> {
  const n = 128, shore = new Int8Array(n * n).fill(kind ? 127 : -127), height = new Uint8Array(n * n), cover = new Uint8Array(n * n), high = [0, 9, 34, 12][kind];
  const bump = (x: number, z: number, s: number) => { const u = x / s + 40, v = z / s + 40, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g), h = (p: number, q: number) => hash2(p + kind * 911, q); return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = i + n * j, x = (i - (n - 1) / 2) * 25, z = (j - (n - 1) / 2) * 25, out = Math.max(Math.abs(x), Math.abs(z)) - 430, r = Math.min(1, Math.max(0, out / 380)), q = hash2(Math.floor((x + 1600) / 192) + 7, Math.floor((z + 1600) / 192) * (kind + 3));
      if (kind === 3) shore[k] = Math.max(-127, Math.min(127, Math.round((Math.abs(z - 250 - 40 * bump(x, 0, 300)) - 34) / 2))); // somebody cut a channel. It is closing again
      height[k] = Math.round((high * r * r * (3 - 2 * r) * (0.7 * bump(x, z, 420) + 0.3 * bump(x, z, 130))) / 2) * (shore[k] > 20 ? 1 : 0);
      cover[k] = shore[k] < 0 ? 0 : kind === 1 ? (q < 0.55 ? 4 : q < 0.9 ? 3 : 2) : kind === 2 ? 5 : 6;
    }
    if (j % 24 === 23) yield;
  }
  return { n, cell: 25, shore, height, cover };
}

const BARE: Record<string, Recipe> = {}, open = (c: string) => Array.from({ length: 8 }, () => c.repeat(8));
/** Course 250: anybody can come from anywhere, so the two signs in the sky are a suggestion. */
const at = (n: number, id: 'sea' | 'plain' | 'desert' | 'ice', name: string, hint: string, light: Place['def']['light'], more: Partial<Place['def']>, rest: Omit<Place, 'def' | 'x0' | 'z0'>): Place => ({
  def: { id, n, name, hint, lat: 0, lon: 0, turn: 0, squeeze: 8, seed: n * 101, light, blocks: open(id === 'sea' ? '~' : '.'), legend: BARE, kits: [], roads: [], prices: 0.12, traffic: { density: 0.9, left: false, mix: {} }, medals: [90e6, 200e6, 400e6], ...more }, x0: -384, z0: -384, ...rest });

const SEA = at(240, 'sea', 'SOMEWHERE AT SEA', 'Technically a landing.', 'bay', {}, {
  flow: { 0: [], 2: [] }, queues: [], signs: { course: 250, cash: [[40, 40, 30], [150, 34, -70]], x2: [-60, 9, 30], x4: [0, 7, 2], heartbreaker: [0, 7, 22], crashbreaker: [120, 30, -80] },
  dress(b) {
    b.luck(1, 1); b.at(0, 0); // legs in the water, paperwork on top
    b.add('concrete', 0, 0, 9, 9, 7, 8, 6, 8, { name: 'Offshore Account', note: 'Literally', hero: true, y: -3, tint: [0.82, 0.5, 0.08], worth: 1.6, mask: (ix, iy, iz) => (iy < 3 ? ix % 8 < 2 && iz % 6 < 2 && (ix < 2 || ix > 7) : iy === 3 ? true : ix < 3 && iz < 5 && iy < 8 - (ix === 0 ? 0 : 1)) });
    lattice(b, 24, -12, 5, 7, [[3, 1, 'legs'], [2, 1, 'cross'], [3, 1, 'one']], { name: 'Drilling For Loopholes', y: 21, tint: [0.8, 0.25, 0.1], cell: 300_000 });
    sphere(b, 28, 20, 11, 2.4, { name: 'Liquid Assets', note: 'Highly', y: 21 }); sphere(b, 14, 20, 11, 2.4, { name: 'Liquid Assets', y: 21 });
    b.lot([['sports', 5], ['limo', 1]], -8, 4, 8, 3, 3.2, 7.5, 1, 0.1, 21); b.zone('offshore', 'OFFSHORE ACCOUNT', 'Literally', 0, 0, 70, 1, 'star');
    b.at(150, -80); b.add('ship', 0, 0, 20, 5, 5, 8, 6, 6.4, { name: 'Car Carrier', note: 'Roll-on, roll-off, roll over', hero: true, y: -3, yaw: 0.3, tint: [0.75, 0.76, 0.72], worth: 0.7, mask: (ix, iy, iz) => iy > 0 || (ix > 0 && ix < 19 && iz > 0 && iz < 4) });
    const c = dcos(0.3), s = dsin(0.3); for (let i = 0; i < 26; i++) for (const w of [-12, -6, 0, 6, 12]) if (b.rng.chance(0.94)) { const u = -72 + i * 5.7; b.car(b.rng.weighted([['sedan', 4], ['hatch', 4], ['suv', 2]]), u * c + w * s, -u * s + w * c, 0.3 + PI / 2, 27); }
    b.zone('roro', 'CAR CARRIER', 'Roll-on, roll-off, roll over', 0, 0, 80, 0.8, 'car');
    b.at(-100, -80); for (let i = 0; i < 18; i++) b.add('container', ((i % 6) - 2.5) * 15.5 + b.rng.range(-1, 1), (Math.floor(i / 6) - 1) * 16 + b.rng.range(-1, 1), 1, 1, 1, 6.1, 2.6, 12.2, { name: '28,800 Rubber Ducks', note: i % 3 ? undefined : 'Lost since 1992. Lost again', y: -1.6, yaw: b.rng.range(0, 3), tint: [0.95, 0.75, 0.05] });
    b.zone('ducks', 'RUBBER DUCKS', '28,800 per container', 0, 0, 60, 0.4, 'donut'); b.at(0, 0); b.air('blimp', -160, 260, 60, 1); b.air('weatherballoon', 260, 420, -120);
  },
});
const PLAIN = at(241, 'plain', 'SOMEWHERE FLAT', 'One intersection in forty miles. Everybody is at it.', 'gold', {
  roads: [{ kind: 'bridge', axis: 0, line: 0, lo: -480, hi: 480, y: 0, width: 14, lanes: 4, name: 'County Road 1' }, { kind: 'bridge', axis: 2, line: 0, lo: -480, hi: 480, y: 0, width: 14, lanes: 4, name: 'County Road 2' }],
  traffic: { density: 0.9, left: false, mix: { taxi: 0, limo: 0, pickup: 40, semi: 9, tanker: 5, rv: 6, bus: 0.5, sports: 0.6 } } }, {
  flow: { 0: [], 2: [] }, queues: [[0, 4, 2, 5, 0.94], [2, 4, 2, 5, 0.94], [0, 4, 1, 1, 0.5], [0, 4, 6, 6, 0.5]], signs: { course: 250, cash: [[-40, 7, 0], [30, 44, -52]], x2: [0, 8, 60], x4: [46, 7, -78], heartbreaker: [18, 7, -78], crashbreaker: [0, 8, -60] },
  dress(b) {
    b.luck(1, 1); b.at(0, 0); b.zone('stop', 'FOUR-WAY STOP', 'Everybody waved. Nobody went.', 0, 0, 80, 1, 'car');
    for (let i = 0; i < 4; i++) tank(b, 28 + i * 14, -52, 13, 36, 2.8, { name: 'Grain Elevator', note: i ? undefined : 'Going down', hero: i === 1, tint: [0.76, 0.74, 0.69], cell: 700_000 }); b.add('concrete', 88, -52, 1, 7, 1, 8, 7.4, 10, { name: 'Grain Elevator (the elevator)', hero: true }); b.zone('elevator', 'GRAIN ELEVATOR', 'Going down', 50, -52, 50, 0.8, 'grain');
    sphere(b, -52, -46, 26, 0.6, { name: 'Second-Largest Ball Of Twine', note: 'Unwound', tint: [0.72, 0.58, 0.33], explosive: undefined, cell: 900_000, hero: true }); b.bldg('retail', -52, -76, 24, 9, 6, { name: 'Twine Gift Shop' }); b.lot([['rv', 2], ['sedan', 3], ['pickup', 2]], -84, -46, 5, 4, 4.4, 11, 0.85);
    gas(b, { kit: 'gas', col: 4, row: 4, name: 'Gas, Bait, Notary', note: 'Signed, sealed, gone' }); b.at(0, 0); b.add('house', -50, 48, 3, 2, 2, 7, 4.5, 6, { name: 'Homeowners’ Association Of One', note: 'Lawn: out of compliance', tint: [0.7, 0.7, 0.66], mask: (_ix, iy, iz) => iy === 0 || iz === 1 }); b.car('pickup', -30, 46, 0.4); b.prop('mailbox', -38, 20);
    for (let k = 0; k < 40; k++) b.prop('tree', -120 + b.rng.range(-26, 26), 60 + b.rng.range(-26, 60), 0, b.rng.range(0.9, 1.6)); for (let k = -4; k < 5; k++) { if (k) b.prop('billboardpost', k * 90, -14, 0); } b.air('banner', 180, 170, -90, 2, { note: 'YOU ARE HERE. SORRY.' });
  },
});
const DESERT = at(242, 'desert', 'SOMEWHERE DRY', 'It was going to burn anyway.', 'desert', { medals: [120e6, 400e6, 800e6], traffic: { density: 0.9, left: false, mix: {} } }, {
  flow: { 0: [], 2: [] }, queues: [], signs: { course: 250, cash: [[0, 10, 34], [-250, 9, 60]], x2: [44, 8, -40], x4: [0, 7, 0], heartbreaker: [0, 7, 14], crashbreaker: [-60, 8, 0] },
  dress(b) {
    b.luck(1, 1); b.at(0, 0); lattice(b, 0, 0, 6, 6.4, [[2, 3, 'legs'], [1, 3, 'ring'], [3, 2, 'legs'], [1, 2, 'full'], [3, 1, 'full'], [2, 1, 'cross'], [2, 1, 'one']], { name: 'Large Wooden Thing', note: 'Was going to burn anyway', hero: true, tint: [0.5, 0.34, 0.18], cell: 500_000, hp: 0.4 });
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 2 * PI + 0.3; tank(b, 36 * dsin(a), 36 * dcos(a), 5, 4, 1.8, { name: 'Generator, Artisanal', explosive: { kind: 'fireworks', power: 2, radius: 34, delay: 0.2 }, tint: [0.7, 0.3, 0.1] }); }
    for (const [r, n, full] of [[62, 34, 0.9], [84, 46, 0.86], [106, 58, 0.8], [130, 70, 0.7]] as const) for (let k = 0; k < n; k++) { const a = (k / n) * 2 * PI; if (a % (PI / 2) > 0.14 && b.rng.chance(full)) b.car(b.rng.weighted([['rv', 6], ['van', 3], ['pickup', 2], ['foodtruck', 0.6], ['schoolbus', 0.4]]), r * dsin(a), r * dcos(a), a); }
    for (let k = 0; k < 18; k++) b.prop('portapotty', 146 + (k % 3) * 2.6, -20 + Math.floor(k / 3) * 3, PI / 2); b.zone('thing', 'LARGE WOODEN THING', 'Was going to burn anyway', 0, 0, 90, 1, 'boom');
    b.at(-250, 60); for (let i = 0; i < 18; i++) jet(b, (i % 6) * 21 - 52, Math.floor(i / 6) * 24 - 24, PI / 2, 0, { name: 'Stored Airliner', note: i % 5 ? undefined : 'Temporarily, since 2009', tint: [0.72, 0.71, 0.68], cell: 6_000_000 }); b.lot([['tanker', 2], ['forklift', 2], ['pickup', 2], ['boxtruck', 1]], 0, 52, 14, 3, 6, 13, 0.9); b.zone('boneyard', 'BONEYARD', 'Next flight: also no', 0, 0, 75, 0.7, 'star');
    b.at(0, 0); b.add('canopy', 190, 90, 2, 1, 2, 8, 6, 8, { name: 'The Only Shade In 90 Miles', note: 'Was', tint: [0.8, 0.8, 0.76] }); for (let i = 0; i < 5; i++) b.car('sports', 186 + (i % 2) * 5, 82 + i * 4, PI / 2); b.air('banner', -120, 200, 40, 0.5, { note: 'LEAVE NO TRACE' }); for (let k = 0; k < 6; k++) b.air('drone', -60 + k * 24, 90 + (k % 2) * 14, 30);
  },
});
const ICE = at(243, 'ice', 'SOMEWHERE COLD', 'Frozen assets.', 'winter', {
  roads: [{ kind: 'bridge', axis: 0, line: 96, lo: -480, hi: 480, y: 0, width: 14, lanes: 4, name: 'Ice Road' }], medals: [120e6, 400e6, 800e6], traffic: { density: 0.9, left: false, mix: { taxi: 0, limo: 0, semi: 20, tanker: 8, boxtruck: 12, suv: 10, sedan: 3, hatch: 2, schoolbus: 0, sports: 0.4, bus: 0 } } }, {
  flow: { 0: [], 2: [] }, queues: [[0, 5, 2, 5, 0.94], [0, 5, 1, 1, 0.6]], signs: { course: 250, cash: [[60, 7, 96], [-100, 9, -40]], x2: [20, 7, 60], x4: [-34, 7, 0], heartbreaker: [-34, 7, 22], crashbreaker: [0, 8, 96] },
  dress(b) {
    b.luck(1, 1); b.at(0, 0); b.add('brutalist', 0, 0, 6, 4, 5, 8, 6.4, 8, { name: 'Frozen Assets Depository', note: 'Liquidated', hero: true, tint: [0.56, 0.6, 0.64], worth: 4, mask: (ix, iy, iz) => iy < 3 || (ix > 0 && ix < 5 && iz > 0 && iz < 4) }); b.zone('vault', 'FROZEN ASSETS', 'Liquidated', 0, 0, 70, 1, 'star');
    for (const [dx, dz] of [[44, -20], [44, 2], [44, 24], [62, -9]] as const) tank(b, dx, dz, 14, 11, 2.6, { name: 'Antifreeze', note: dz === 2 ? 'Did not' : undefined, tint: [0.2, 0.62, 0.5] });
    for (let i = 0; i < 3; i++) b.add('container', -96, -58 + i * 26, 4, 3, 1, 6.1, 4.4, 9, { name: ['Peer Review Station', 'Peer Review Station (Reviewer 2)', 'Sauna'][i], note: ['Accepted, with major revisions', 'Rejected', 'Warmest building in 400 miles'][i], hero: i === 1, tint: [[0.7, 0.16, 0.1], [0.12, 0.3, 0.55], [0.6, 0.42, 0.2]][i] as Vec3, cell: 300_000, mask: (ix, iy) => iy < 2 || ix === 1 });
    b.lot([['suv', 2], ['pickup', 1], ['van', 1]], -60, -30, 4, 6, 4, 9, 0.9); b.lot(COMMUTER, 0, -62, 22, 4, 3.4, 9, 0.95); b.zone('tyres', 'WINTER TIRE TEST', 'Inconclusive', 0, -62, 45, 0.6, 'car');
    b.add('ship', 60, 270, 14, 4, 3, 7, 6, 6.4, { name: 'Icebreaker (out of order)', note: 'The ice broke first', hero: true, y: -3, yaw: 0.05, tint: [0.65, 0.12, 0.08], worth: 1, mask: (ix, iy, iz) => iy < 2 || (ix > 6 && ix < 12 && (iy === 2 || iz === 1)) }); b.zone('breaker', 'ICEBREAKER', 'Out of order', 60, 270, 60, 0.4, 'port');
    b.add('billboard', -30, 78, 2, 2, 1, 5, 4, 1.6, { name: 'Sign: "Bridge May Be Icy"', tint: [0.9, 0.7, 0.1] }); b.air('weatherballoon', 120, 300, -80); b.air('drone', -40, 60, -40);
  },
});
export const NOWHERE: readonly { readonly place: Place; readonly kind: Kind }[] = [{ place: SEA, kind: 0 }, { place: PLAIN, kind: 1 }, { place: DESERT, kind: 2 }, { place: ICE, kind: 3 }];
