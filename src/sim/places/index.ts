/**
 * The places. FIRST VERSION: one place, today's city, and a handful of satellites on the way to it, so that everybody else has something real to build on.
 */
import { CITY, GLOBE } from '../../config.ts';
import type { CityLayout, LandField, PlaceDef, PlaceLayout, SpaceLayout, Vec3 } from '../../types.ts';
import { ballOf, cross3, frameOf, turn, unit3 } from '../globe.ts';
import { buildCity } from '../city.ts';
import { dcos, dsin } from '../dmath.ts';
import { groundHeight, inDryHills, inWoods } from '../ground.ts';

export const LOS_ANGELES: PlaceDef = {
  id: 'losangeles', n: 1, name: 'LOS ANGELES', hint: 'Bring a car. Everybody else did.', lat: 33.797, lon: -118.21, turn: 0, squeeze: 8, seed: CITY.SEED, light: 'gold',
  blocks: [], legend: {}, kits: [], roads: [{ kind: 'elevated', axis: 0, line: CITY.FREEWAY_Z, lo: -CITY.LAND_HALF_X, hi: CITY.LAND_HALF_X, y: CITY.FREEWAY_Y, width: CITY.FREEWAY_W, lanes: 6, name: 'The 405' }],
  prices: 1, traffic: { density: 1, left: false, mix: {} }, medals: [100e6, 400e6, 1200e6],
};
/** Where the others will be; only for pins and pictures until they exist. */
export const COMING: readonly Pick<PlaceDef, 'id' | 'n' | 'name' | 'lat' | 'lon' | 'turn' | 'squeeze' | 'light'>[] = [
  { id: 'newyork', n: 2, name: 'NEW YORK', lat: 40.723, lon: -74.0, turn: 29, squeeze: 7, light: 'crisp' }, { id: 'sandiego', n: 3, name: 'SAN DIEGO', lat: 32.7, lon: -117.185, turn: 0, squeeze: 8, light: 'bay' },
  { id: 'nevada', n: 4, name: 'NEVADA', lat: 37.25, lon: -115.8, turn: 0, squeeze: 8, light: 'desert' }, { id: 'cern', n: 5, name: 'CERN', lat: 46.265, lon: 6.07, turn: 0, squeeze: 9, light: 'winter' },
  { id: 'paris', n: 6, name: 'PARIS', lat: 48.862, lon: 2.32, turn: 0, squeeze: 7, light: 'sunset' }, { id: 'tokyo', n: 7, name: 'TOKYO', lat: 35.65, lon: 139.78, turn: 0, squeeze: 7, light: 'blue' },
];

function land(): LandField {
  const n = 128, cell = 25, shore = new Int8Array(n * n), height = new Uint8Array(n * n), cover = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * cell, z = (j - (n - 1) / 2) * cell, k = i + n * j, d = CITY.SHORE_Z - z;
    shore[k] = Math.max(-127, Math.min(127, Math.round(d / 2))); height[k] = Math.min(255, Math.round(groundHeight(x, z) / 2)); cover[k] = d < 0 ? 0 : inWoods(x, z) ? 2 : inDryHills(x, z) ? 5 : 1;
  }
  return { n, cell, shore, height, cover };
}
let la: CityLayout | null = null, space: SpaceLayout | null = null;
/** Everything a place is, from what a person wrote down. Pure and cached. */
export function layoutOf(_n: number): CityLayout {
  if (la) return la; const c = buildCity(), S = c.structures, role = (f: (s: (typeof S)[number]) => boolean) => S.filter(f).map((s) => s.id);
  const worth = S.reduce((a, s) => a + s.cellValue * (s.mask ? s.mask.reduce((q, m) => q + m, 0) : s.cells), 0);
  return (la = { ...c, def: LOS_ANGELES, land: land(), grid: { x0: CITY.X0, z0: CITY.Z0, cols: CITY.COLS, rows: CITY.ROWS, pitch: CITY.PITCH, road: CITY.ROAD }, bounds: { x0: -900, x1: 900, y0: -4, y1: 300, z0: -520, z1: 640 }, roads: LOS_ANGELES.roads, worth,
    roles: { power: role((s) => s.explosive?.kind === 'transformer'), comms: role((s) => s.name === 'Data Center'), cooling: role((s) => s.style === 'cooling'), paperwork: role((s) => s.name === 'Department of Permits'), silo: role((s) => s.style === 'silo') } });
}
/** What flies around the world: version 2's corridor, wound onto the great circle from the launch point to New York. */
export function spaceLayout(): SpaceLayout {
  if (space) return space; const c = layoutOf(1), up = ballOf(GLOBE.START[0], GLOBE.START[1]), axis = unit3(cross3(up, ballOf(40.723, -74))), ahead = cross3(axis, up), q = frameOf(up, ahead), R = GLOBE.R + GLOBE.START[2];
  const wind = (x: number, y: number, z: number): Vec3 => { const a = -z / R, s = dsin(a), k = dcos(a), h = R + y, side = x / R; return turn(q, [side * h, k * h, -s * h]); };
  return (space = { satellites: c.satellites.map((s) => { const [x, y, z] = wind(s.x, s.y, s.z); return { ...s, x, y, z, vel: undefined }; }), pickups: c.pickups.filter((p) => p.stage === 'orbit').map((p, id) => { const [x, y, z] = wind(p.x, p.y, p.z); return { ...p, id, x, y, z }; }), moon: ballOf(12, 60), lunar: c.lunar });
}
