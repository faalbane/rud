/**
 * What flies up there: trains of satellites on the great circles people actually fly, launch to New York and on to California, launch to Europe and on to Tokyo, launch to Tokyo over the ice. The straight line is the fun line.
 * Positions in ball space at time 0; everything keeps to its circle, so a train stays on its line for ever. End points are written out, so that a new place on the map moves nothing up here.
 */
import { CITY, GLOBE } from '../../config.ts';
import type { PickupDef, PickupType, SatelliteDef, SatelliteType, SpaceLayout, Vec3 } from '../../types.ts';
import { SATELLITES } from '../catalog.ts';
import { PI } from '../dmath.ts';
import { angleOf, ballOf, cross3, dot3, latLonOf, reachOf, unit3 } from '../globe.ts';
import { dcos, dsin } from '../dmath.ts';
import { buildMoon } from '../moon.ts';
import { Rng } from '../rng.ts';

const DEG = PI / 180, START = ballOf(GLOBE.START[0], GLOBE.START[1]), LEVEL = GLOBE.START[2];
const NEW_YORK = ballOf(40.7, -74), CALIFORNIA = ballOf(34, -117.5), EUROPE = ballOf(47.6, 4.2), TOKYO = ballOf(35.7, 139.8);
/** Metres per second of ordinary traffic, and of what is running from its creditors (faster than coasting, slower than burning). */
const TRAFFIC = 34, FLEEING = 1_080;

interface Line { readonly from: Vec3; readonly to: Vec3; readonly axis: Vec3; readonly length: number }
const line = (a: Vec3, b: Vec3): Line => { const axis = unit3(cross3(a, b)); return { from: a, to: cross3(axis, a), axis, length: angleOf(a, b) / DEG }; };
/** `along` degrees from the beginning, `side` metres to the right of it, at this height. */
const on = (l: Line, along: number, side: number, height: number): Vec3 => { const c = dcos(along * DEG), s = dsin(along * DEG), h = GLOBE.R + height; return [0, 1, 2].map((k) => (l.from[k] * c + l.to[k] * s) * h - l.axis[k] * side) as Vec3; };

let made: SpaceLayout | null = null;
export function spaceLayout(): SpaceLayout {
  if (made) return made; const rng = new Rng(0x5ace), satellites: SpaceLayout['satellites'] = [], pickups: PickupDef[] = [];
  const sat = (l: Line, type: SatelliteType, along: number, side = 0, up = 0, own: Partial<SatelliteDef> & { speed?: number } = {}) => {
    const { speed = TRAFFIC, ...rest } = own, d = SATELLITES[type], [x, y, z] = on(l, along, side, LEVEL + up), h = GLOBE.R + LEVEL + up;
    satellites.push({ id: satellites.length, type, x, y, z, r: d.r, spin: [rng.range(-0.4, 0.4), rng.range(-0.5, 0.5), rng.range(-0.3, 0.3)], value: d.value, label: d.label, note: d.note, ...(speed ? { orbit: { axis: l.axis, rate: speed / h } } : {}), ...rest });
  };
  const pick = (l: Line, type: PickupType, along: number, side: number, up: number, label: string, value: number, r = 38) => { const [x, y, z] = on(l, along, side, LEVEL + up); pickups.push({ id: pickups.length, stage: 'orbit', type, x, y, z, r, label, value }); };
  const x2 = (l: Line, a: number, s: number, u: number) => pick(l, 'x2', a, s, u, '+1 MULTIPLIER', 1), x3 = (l: Line, a: number, s: number, u: number) => pick(l, 'x3', a, s, u, '+2 MULTIPLIER', 2), fuel = (l: Line, a: number, s: number, u: number) => pick(l, 'fuel', a, s, u, '+50% FUEL', 0.5, 46);
  /** The straight way down to the end of a line: how far along it a ship is at this height. */
  const down = (l: Line, height: number) => l.length - reachOf(height, 32 * DEG) / DEG;

  // ── launch to New York: the first ten seconds anybody sees ──
  const ny = line(START, NEW_YORK);
  sat(ny, 'comsat', 3.6, -26, 8); sat(ny, 'toolbag', 5.4, 30, -14); x2(ny, 7, 22, 26);
  sat(ny, 'dish', 9.2, 6, 6); sat(ny, 'dish', 11.4, -22, -4); sat(ny, 'dish', 13.6, -40, -30); // a train of relays: follow the line
  sat(ny, 'spy', 16.2, 34, 26); sat(ny, 'cubesat', 18.4, -20, -44); // straight on, or down
  sat(ny, 'roadster', down(ny, 1_620), -14, 1_620 - LEVEL, { speed: 0 }); x2(ny, down(ny, 1_300), 16, 1_300 - LEVEL);
  // cash or keys: ram it, or dock with it and take it for a ride
  const ring = line(START, unit3(on(ny, 10, 372, 0))); sat(ring, 'ringship', ring.length, 0, 130, { spin: [0, 0, -0.8], ring: { R: 36, tube: 5, hub: 8, port: 9, modules: 12, spokes: 4 }, speed: 0 });
  // this one is leaving: only a burn catches it
  sat(ny, 'comsat', 6.4, 70, 60, { value: 640_000_000, label: 'Repossessed Satellite (fleeing)', note: 'Three payments behind', speed: FLEEING });

  // ── on to California ──
  const west = line(START, CALIFORNIA);
  sat(west, 'comsat', 23.5, 30, 10, { value: 390_000_000, label: 'Investor Update Satellite', note: 'Pre-revenue, post-orbit' }); sat(west, 'station', 28, -52, 24); fuel(west, 33, 26, 0);
  sat(west, 'dish', 37.5, 10, -10); sat(west, 'dish', 40, 34, 8); sat(west, 'dish', 42.5, 12, 30); x3(west, 46, -46, 34);
  sat(west, 'spy', 49.5, 24, -8); sat(west, 'comsat', 53, -30, 14, { value: 260_000_000, label: 'Sports Package Satellite', note: 'Blackout restrictions apply' }); sat(west, 'toolbag', down(west, 1_700), 10, 1_700 - LEVEL, { speed: 0 }); x2(west, down(west, 1_350), -14, 1_350 - LEVEL);
  sat(west, 'cubesat', 30, -80, -50, { r: 11, value: 310_000_000, label: 'Crypto Miner (orbital)', note: 'Proof of altitude', speed: FLEEING });

  // ── launch to Europe ──
  const east = line(START, EUROPE);
  sat(east, 'dish', 4, 20, 6); sat(east, 'dish', 6.6, -6, 20); sat(east, 'dish', 9.2, -34, 2); x2(east, 12, 30, -24);
  sat(east, 'telescope', 15, -44, 18); sat(east, 'comsat', 18.5, 26, -18); sat(east, 'cubesat', down(east, 1_600), 12, 1_600 - LEVEL, { speed: 0 }); x2(east, down(east, 1_280), -16, 1_280 - LEVEL);

  // ── Europe to Tokyo ──
  const far = line(EUROPE, TOKYO), last = far.length;
  sat(far, 'comsat', 8, -20, 10); sat(far, 'cubesat', 14, 30, -20); sat(far, 'station', 21, 40, 30, { r: 18, value: 720_000_000, label: 'Space Hotel (pre-opening)', note: 'One-star review pending' }); x3(far, 28, -40, 24);
  sat(far, 'dish', 34, 0, 0); sat(far, 'dish', 36.8, 24, 14); sat(far, 'dish', 39.6, 40, -6); sat(far, 'roadster', 46, -34, 12); fuel(far, last * 0.64, 10, 0);
  sat(far, 'comsat', last * 0.72, 30, 16); pick(far, 'half', last * 0.76, -12, 10, 'SAFETY BRIEFING', 0.5); sat(far, 'comsat', last * 0.8, -26, -12); x2(far, down(far, 1_300), 14, 1_300 - LEVEL);

  // ── launch to Tokyo, the short way over the ice ──
  const ice = line(START, TOKYO), end = ice.length;
  sat(ice, 'comsat', 5, 24, -10); sat(ice, 'dish', 11, -10, 8); sat(ice, 'dish', 14, -34, 22); sat(ice, 'toolbag', 20, 28, 0); x3(ice, 26, 40, 34); sat(ice, 'comsat', 33, -28, -14); sat(ice, 'cubesat', 40, 12, 26);
  sat(ice, 'telescope', 48, 46, -20, { value: 1_300_000_000, label: 'Backup Telescope (they had a spare)', note: 'Had' }); sat(ice, 'comsat', 56, -30, 18); sat(ice, 'dish', 63, 8, 0); sat(ice, 'dish', 66, 30, 12); fuel(ice, end * 0.66, -14, 0);
  sat(ice, 'comsat', end * 0.74, 26, 10); sat(ice, 'station', end * 0.8, -40, -26, { r: 18, value: 540_000_000, label: 'Space Hotel (second location)', note: 'The first one had complaints' }); sat(ice, 'toolbag', down(ice, 1_650), -10, 1_650 - LEVEL, { speed: 0 }); x2(ice, down(ice, 1_300), 12, 1_300 - LEVEL);

  // 5 degrees above the horizontal and 20 to the left of the line to New York, as seen from the launch: in the first picture, and well away from the first burn
  const left = cross3(START, ny.to), c = dcos(20 * DEG), s = dsin(20 * DEG), e = dsin(5 * DEG), f = dcos(5 * DEG), moon = unit3([0, 1, 2].map((k) => (ny.to[k] * c + left[k] * s) * f + START[k] * e) as Vec3);
  return (made = { satellites, pickups, moon, lunar: buildMoon(CITY.SEED) });
}
/** For plots and tests: the lines, as (lat, lon) every two degrees. */
export const lanes = (): [number, number][][] => [line(START, NEW_YORK), line(START, CALIFORNIA), line(START, EUROPE), line(EUROPE, TOKYO), line(START, TOKYO)].map((l) => Array.from({ length: Math.ceil(l.length / 2) + 1 }, (_, k) => latLonOf(on(l, Math.min(l.length, k * 2), 0, 0))));
void dot3;
