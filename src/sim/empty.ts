/** No place at all: what there is to crash into while the ship is still on the globe. */
import type { CityLayout, PlaceLayout } from '../types.ts';

const far = { x: 0, y: -1e6, z: 0 };
const NOWHERE: PlaceLayout = {
  def: { id: 'sea', n: 0, name: '', hint: '', lat: 0, lon: 0, turn: 0, squeeze: 8, seed: 0, light: 'gold', blocks: [], legend: {}, kits: [], roads: [], prices: 1, traffic: { density: 0, left: false, mix: {} }, medals: [1, 2, 3] },
  land: { n: 2, cell: 1e4, shore: new Int8Array(4).fill(-127), height: new Uint8Array(4), cover: new Uint8Array(4) }, grid: { x0: 0, z0: 0, cols: 0, rows: 0, pitch: 96, road: 20 }, bounds: { x0: -8, x1: 8, y0: -8, y1: 8, z0: -8, z1: 8 },
  roads: [], worth: 0, roles: {}, seed: 0, structures: [], totalCells: 0, vehicles: [], props: [], pickups: [], airborne: [], visitors: [], zones: [], tunnels: [], blocks: [],
};
/** Typed as version 2's city, with the oddities out of reach, for as long as SimView.layout is one. */
export const EMPTY: CityLayout = {
  ...NOWHERE, satellites: [], lunar: { length: 0, terminatorZ: 0, craters: [], rocks: [], targets: [], core: 0 }, donut: { ...far, yaw: 0, R: 0, r: 0, value: 0, label: '' }, biped: { ...far, yaw: 0, r: 0, value: 0, label: '', note: '' },
  base: { x: 0, z: 1e6, r: 0, label: '', note: '', runway: { x: 0, z: 0, yaw: 0, length: 0, width: 0 }, fence: { x: 0, z: 0, w: 0, d: 0 } },
};
