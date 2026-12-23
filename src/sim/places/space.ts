/**
 * What flies up there: trains of satellites where people actually fly, from the launch to every place on the map and from Europe on to Tokyo. The straight line is the fun line, for whoever steers: everything stands so close to it that a touch of
 * the stick is enough, and so far from it (ten metres of space between ship and satellite, tests/flight.test.ts) that nobody runs into anything before he has touched the controls.
 * Positions in ball space at time 0; everything keeps to its circle, so a train stays on its line for ever. End points are written out, so that a new place on the map moves nothing up here.
 */
import { CITY, GLOBE } from '../../config.ts';
import type { PickupDef, PickupType, SatelliteDef, SatelliteType, SpaceLayout, Vec3 } from '../../types.ts';
import { SATELLITES } from '../catalog.ts';
import { dcos, dexp, dsin, PI } from '../dmath.ts';
import { angleOf, ballOf, cross3, reachOf, unit3 } from '../globe.ts';
import { buildMoon } from '../moon.ts';
import { Rng } from '../rng.ts';

const DEG = PI / 180, START = ballOf(GLOBE.START[0], GLOBE.START[1]), LEVEL = GLOBE.START[2];
const NEW_YORK = ballOf(40.7, -74), LOS_ANGELES = ballOf(33.8, -118.2), SAN_DIEGO = ballOf(32.7, -117.2), NEVADA = ballOf(37.2, -115.8), PARIS = ballOf(48.9, 2.3), CERN = ballOf(46.2, 6.1), EUROPE = ballOf(47.6, 4.2), TOKYO = ballOf(35.7, 139.8);
/**
 * There are two ways to every place. Whoever chooses it in the menu starts with the nose on it and flies the great circle from the launch. Whoever makes up his mind on the way has to turn first, and from the end
 * of that turn on everybody flies the same line, give or take 25 m (measured with scripts/pilot.ts); these are the ends of the turns, 12 to 18 degrees from the launch. Both ways have their train.
 */
const WEST = ballOf(37.33, -51.9), TO_PARIS = ballOf(38.29, -28.28), TO_CERN = ballOf(37.85, -28.07), NORTH = ballOf(40.97, -33.46);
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
  /** On the way down to the end of a line: how far along it a ship is at this height, if the place sees it e degrees above the horizon then. */
  const down = (l: Line, height: number, e: number) => l.length - reachOf(height, e * DEG) / DEG;

  // ── launch to New York: the first ten seconds anybody sees ──
  const ny = line(START, NEW_YORK);
  sat(ny, 'comsat', 3.6, -52, 18); sat(ny, 'toolbag', 5.4, 26, -16); x2(ny, 7, 22, 26);
  sat(ny, 'dish', 9.2, 32, 8); sat(ny, 'dish', 11.4, -48, -8); sat(ny, 'dish', 13.6, -40, -30); // a train of relays: follow the line
  sat(ny, 'spy', 16.2, 34, 26); sat(ny, 'cubesat', 18.4, -20, -44); // straight on, or down
  sat(ny, 'roadster', down(ny, 1_620, 32), -14, 1_620 - LEVEL, { speed: 0 }); x2(ny, down(ny, 1_300, 36), 16, 1_300 - LEVEL);
  // cash or keys: ram it, or dock with it and take it for a ride
  const ring = line(START, unit3(on(ny, 10, 372, 0))); sat(ring, 'ringship', ring.length, 0, 130, { spin: [0, 0, -0.8], ring: { R: 36, tube: 5, hub: 8, port: 9, modules: 12, spokes: 4 }, speed: 0 });
  // this one is leaving: only a burn catches it
  sat(ny, 'comsat', 6.4, 70, 60, { value: 640_000_000, label: 'Repossessed Satellite (fleeing)', note: 'Three payments behind', speed: FLEEING });

  // ── on to the west, chosen in the menu: Los Angeles and San Diego 120 to 220 m apart, one to the right and one to the left of the middle; Nevada further north ──
  const coast = line(START, unit3([0, 1, 2].map((k) => LOS_ANGELES[k] + SAN_DIEGO[k]) as Vec3)), desert = line(START, NEVADA);
  sat(coast, 'dish', 23.5, 34, 14); sat(coast, 'comsat', 29.5, -46, -16); sat(coast, 'dish', 35, 106, 24); fuel(coast, 38, 0, 0); sat(coast, 'cubesat', 41.5, -76, 10); sat(coast, 'dish', 46.5, 82, -12); sat(coast, 'comsat', 51, -90, 18);
  sat(desert, 'dish', 22, 30, 14); sat(desert, 'comsat', 28, -28, -8); sat(desert, 'cubesat', 34, 20, 20); fuel(desert, 40, 66, 0); sat(desert, 'dish', 46, -22, 12);
  // ── made up on the way: whoever gets there has waved New York off and is higher now, by LOW if he was burning, by HIGH if he was not; changing between the two is half the fun ──
  const la = line(WEST, LOS_ANGELES), sd = line(WEST, SAN_DIEGO), nv = line(WEST, NEVADA), LOW = (along: number) => 1_080 - 290 * dexp(-along / 6), HIGH = 1_190;
  sat(la, 'comsat', 5.5, -18, LOW(5.5), { value: 390_000_000, label: 'Investor Update Satellite', note: 'Pre-revenue, post-orbit' }); sat(la, 'station', 10.5, -36, HIGH + 10); fuel(la, 16, -48, LOW(16) + 20);
  sat(la, 'dish', 20.5, 8, HIGH + 12); x3(la, 28, -30, HIGH + 10); sat(la, 'spy', 31, 16, LOW(31) + 4); sat(la, 'comsat', 34.5, -18, HIGH, { value: 260_000_000, label: 'Sports Package Satellite', note: 'Blackout restrictions apply' });
  sat(la, 'toolbag', down(la, 1_700, 37.8), 10, 1_700 - LEVEL, { speed: 0 }); x2(la, down(la, 1_350, 37.9), -14, 1_350 - LEVEL);
  sat(sd, 'cubesat', 21.5, -10, HIGH + 8); sat(sd, 'dish', 26, 24, LOW(26) + 4); x2(sd, 30, -16, HIGH + 20); sat(sd, 'comsat', 32, 14, LOW(32) - 16, { value: 290_000_000, label: 'Timeshare Broadcaster', note: 'Free breakfast, some conditions' }); sat(sd, 'toolbag', down(sd, 1_650, 37.6), -8, 1_650 - LEVEL, { speed: 0 });
  sat(nv, 'dish', 7, 12, LOW(7) - 10); sat(nv, 'comsat', 13, -28, HIGH + 14, { value: 340_000_000, label: 'Desert Observation Satellite', note: 'Sees sand' }); fuel(nv, 19, 22, LOW(19) + 10); sat(nv, 'cubesat', 24, -12, HIGH + 18); sat(nv, 'dish', 28.5, 24, LOW(28.5) - 8); x3(nv, down(nv, 2_100, 37.3), -16, 100); sat(nv, 'toolbag', down(nv, 1_500, 37.6), 8, 1_500 - LEVEL, { speed: 0 });
  sat(la, 'cubesat', 9, -90, LOW(9) - 40, { r: 11, value: 310_000_000, label: 'Crypto Miner (orbital)', note: 'Proof of altitude', speed: FLEEING });

  // ── to Europe, chosen in the menu: Paris, and the laboratory to the right of it ──
  const pa = line(START, PARIS), ce = line(START, CERN);
  sat(pa, 'comsat', 4.3, 44, 8); sat(pa, 'dish', 8.5, -26, 12); sat(pa, 'telescope', 12.5, -36, 18); sat(pa, 'cubesat', 16.8, 10, -130); x2(pa, down(pa, 1_400, 35.6), -14, 1_400 - LEVEL);
  sat(ce, 'dish', 9, 26, 10); sat(ce, 'comsat', 13.5, 26, -14, { value: 230_000_000, label: 'Time Signal Satellite', note: 'Two seconds late' }); sat(ce, 'roadster', 18.5, -12, -110, { speed: 0 }); x2(ce, down(ce, 1_400, 35.6), 14, 1_400 - LEVEL);
  // ── made up on the way ──
  const paris = line(TO_PARIS, PARIS), cern = line(TO_CERN, CERN);
  sat(paris, 'dish', -3, -32, 8); sat(paris, 'comsat', 1.5, 34, -14); sat(paris, 'dish', 6, -10, 6); sat(paris, 'cubesat', down(paris, 1_600, 38), 12, 1_600 - LEVEL, { speed: 0 }); x2(paris, down(paris, 1_280, 39), -14, 1_280 - LEVEL);
  sat(cern, 'dish', 6, 14, 10); sat(cern, 'toolbag', down(cern, 1_650, 34), -10, 1_650 - LEVEL, { speed: 0 }); x2(cern, down(cern, 1_280, 36.8), 14, 1_280 - LEVEL);

  // ── Europe to Tokyo ──
  const far = line(EUROPE, TOKYO), last = far.length;
  sat(far, 'comsat', 9, -20, 10); sat(far, 'station', 19, 40, 30, { r: 18, value: 720_000_000, label: 'Space Hotel (pre-opening)', note: 'One-star review pending' }); x3(far, 29, -34, 24); fuel(far, last * 0.6, 10, 0); pick(far, 'half', last * 0.72, -12, 10, 'SAFETY BRIEFING', 0.5); x2(far, down(far, 1_300, 36.5), 14, 1_300 - LEVEL);

  // ── to Tokyo, the short way over the ice, chosen in the menu ──
  const ice = line(START, TOKYO);
  sat(ice, 'comsat', 4.5, 30, -14); sat(ice, 'dish', 11, -26, 12); sat(ice, 'toolbag', 18, 28, 0); x3(ice, 25, -32, 28); sat(ice, 'comsat', 32, 34, -16); sat(ice, 'dish', 39, 30, 20); sat(ice, 'cubesat', 46, -12, 24);
  sat(ice, 'telescope', 53, 40, -20, { value: 1_300_000_000, label: 'Backup Telescope (they had a spare)', note: 'Had' }); sat(ice, 'comsat', 61, -24, 18); fuel(ice, 68, -68, 0); sat(ice, 'dish', 75, 22, 28);
  sat(ice, 'station', 82, -40, -26, { r: 18, value: 540_000_000, label: 'Space Hotel (second location)', note: 'The first one had complaints' }); sat(ice, 'dish', 89, -18, -8); sat(ice, 'toolbag', down(ice, 1_650, 34), -10, 1_650 - LEVEL, { speed: 0 }); x2(ice, down(ice, 1_300, 36.3), 12, 1_300 - LEVEL);
  // ── made up on the way: 500 m to the left of it for most of the time ──
  const north = line(NORTH, TOKYO);
  sat(north, 'dish', -4, -30, 10); sat(north, 'comsat', 3, 24, -10); sat(north, 'dish', 12, -10, 8); x2(north, 20, 30, 24); sat(north, 'comsat', 28, 26, -14); sat(north, 'cubesat', 36, -12, 20); sat(north, 'comsat', 46, -28, 18, { value: 210_000_000, label: 'Weather Satellite (retired)', note: 'It is snowing' }); sat(north, 'dish', 54, 12, 0); fuel(north, 62, -60, 0); sat(north, 'dish', 71, 26, 10); sat(north, 'comsat', 80, -20, -8);

  // 5 degrees above the horizontal and 20 to the left of the line to New York, as seen from the launch: in the first picture, and well away from the first burn
  const left = cross3(START, ny.to), c = dcos(20 * DEG), s = dsin(20 * DEG), e = dsin(5 * DEG), f = dcos(5 * DEG), moon = unit3([0, 1, 2].map((k) => (ny.to[k] * c + left[k] * s) * f + START[k] * e) as Vec3);
  return (made = { satellites, pickups, moon, lunar: buildMoon(CITY.SEED) });
}
