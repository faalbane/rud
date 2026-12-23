/** The way there: globe, change of units, dive, docking, Moon. Everything a player's hand can feel is a number in here. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { at, Pilot, race, to, type Street } from '../scripts/pilot.ts';
import { attempt, mutate, quests } from '../scripts/solve.ts';
import { landingAt } from '../src/landing.ts';
import { DIVE, DOCK, GLOBE, INPUT_EVERY, LUNAR, SIM_DT, STACK } from '../src/config.ts';
import { Flight } from '../src/sim/flight.ts';
import { angleOf, ballOf, ballR, bearingOf, cityToBall, cross3, dot3, earthPose, frameOf, latLonOf, overGround, sightDown, toBall, toLevel, townFrame, townInto, turn, turnBack, unit3, type Origin } from '../src/sim/globe.ts';
import type { Host, SampledInput, Spot } from '../src/sim/orbit.ts';
import { satelliteAt } from '../src/sim/orbital.ts';
import { layoutOf, nowhereAt, PLACES, spaceLayout, streetsOf } from '../src/sim/places/index.ts';
import { Rng } from '../src/sim/rng.ts';
import { initPhysics, RudSim } from '../src/sim/sim.ts';
import { visitorAt } from '../src/sim/visitors.ts';
import type { InputFrame, PickupDef, Quat, SatelliteDef, SimEvent, SimView, SpaceLayout, Start, Vec3 } from '../src/types.ts';

await initPhysics();
const DEG = Math.PI / 180, IDLE: SampledInput = { sx: 0, sy: 0, burn: false, boom: false }, BURN = { ...IDLE, burn: true };
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(3)}, expected ${b} +- ${by}`);
const wrap = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

/** All seven, whether they are built already or not. */
const SEVEN: readonly Spot[] = [[1, 33.797, -118.21, 0], [2, 40.723, -74, 29], [3, 32.7, -117.185, 0], [4, 37.25, -115.8, 0], [5, 46.265, 6.07, 0], [6, 48.862, 2.32, 0], [7, 35.65, 139.78, 0]].map(([n, lat, lon, turn]) => ({ n, lat, lon, turn, squeeze: 8 }));
/** Just enough of a simulation to fly the globe: nothing up there, no city below, unless the test puts it there. */
class Stand {
  step = 0; time = 0; phase = 'orbit'; phaseTime = 0; docked = false; fuelMax = 1; tli = 0; events: SimEvent[] = []; arrived: [number, Vec3, Vec3, number, Quat] | null = null; moon = false;
  rocket = { pos: [0, 0, 0] as Vec3, prev: [0, 0, 0] as Vec3, vel: [0, 0, 0] as Vec3, quat: [0, 0, 0, 1] as Quat, prevQuat: [0, 0, 0, 1] as Quat, yaw: 0, pitch: 0, roll: 0, speed: 0, mach: 0, fuel: 1, burning: false, heat: 0, altKm: 0, wrecked: false, live: false };
  stats = { topSpeed: 0 }; satelliteHit: Uint8Array; spaceTaken: Uint8Array; pickupTaken = new Uint8Array(0); airborneHit = new Uint8Array(0); visitorHit = new Uint8Array(0);
  layout = { def: PLACES[0], pickups: [], airborne: [], visitors: [], grid: { x0: -8e5, z0: -8e5, cols: 16_000, rows: 16_000, pitch: 100, road: 20 }, bounds: { x0: -8e5, x1: 8e5, y0: 0, y1: 100, z0: -8e5, z1: 8e5 } };
  debris = { begin() {}, approach() {} }; destruct = { cellAt: () => -1 }; phys = { vehicleAt: () => false }; st = { top: 0 }; land = { wet: () => false, height: () => 0, out: () => false, streets: () => false }; hit = ''; wreck = { impact: (kind: string) => { this.hit = kind; } };
  flight: Flight;
  constructor(readonly start: Start = { drop: false, place: 2 }, places: readonly Spot[] = SEVEN, readonly space: SpaceLayout = { ...spaceLayout(), satellites: [], pickups: [], moon: [0, -1, 0] }) { this.satelliteHit = new Uint8Array(space.satellites.length); this.spaceTaken = new Uint8Array(space.pickups.length); this.flight = new Flight(this as unknown as Host, places); }
  emit(e: SimEvent) { this.events.push(e); } setPhase(p: string) { this.phase = p; this.phaseTime = 0; this.emit({ t: 'phase', phase: p } as SimEvent); }
  collect(p: { id: number }) { this.spaceTaken[p.id] = 1; } satelliteDown(i: number) { this.satelliteHit[i] = 1; } airborneDown() {} visitorDown() {} boomTrail() {} toTheMoon() { this.moon = true; this.setPhase('lunar'); }
  arrive(place: number, from: Vec3, to: Vec3, yaw: number, turn: Quat) { this.arrived = [place, from, to, yaw, [...turn]]; this.setPhase('entry'); }
  get globe() { return this.flight.globe!; }
  tick(i: SampledInput) { this.step++; this.time = this.step * SIM_DT; this.phaseTime += SIM_DT; this.flight.step(i); }
  run(i: SampledInput, seconds: number) { for (let k = Math.round(seconds / SIM_DT); k > 0; k--) this.tick(i); return this; }
}

/** Nobody to go to: nothing locks, nothing helps. */
function empty(): Stand { const s = new Stand(); (s.globe as unknown as { places: Spot[] }).places = []; s.globe.lock = null; return s; }

// ───────────── geometry ─────────────
test('level frame and ball space agree, wherever you stand and look', () => {
  const rng = new Rng(7), r = () => rng.range(-1, 1);
  for (let k = 0; k < 400; k++) {
    const u = unit3([r(), r(), r()]), s = unit3(cross3(u, [r(), r(), r()])), q = frameOf(u, s), y = turn(q, [0, 1, 0]), z = turn(q, [0, 0, -1]), g = { frame: q }, pos: Vec3 = [r() * 9e4, 2_000, r() * 9e4], p: Vec3 = [r() * 1e4, r() * 1e4, r() * 1e4];
    for (let j = 0; j < 3; j++) { near(y[j], u[j], 1e-12, 'up'); near(z[j], s[j], 1e-12, 'ahead'); near(toBall(g, pos, toLevel(g, pos, p))[j], p[j], 1e-6, 'there and back'); near(turnBack(q, turn(q, p))[j], p[j], 1e-8, 'turn and back'); }
  }
});
test('a town is a true piece of the world: forty random points and headings keep every distance, every angle and what is under the nose; and the way back is exact', () => {
  const rng = new Rng(11), r = () => rng.range(-1, 1);
  for (let k = 0; k < 40; k++) {
    const o: Origin = { lat: rng.range(-70, 80), lon: rng.range(-180, 180), turn: rng.range(-180, 180) }, S = 7 + (k % 3), k0 = GLOBE.REAL / S, c = ballOf(o.lat, o.lon), T = townFrame(o, [0, 0, 0, 1]), north = unit3([-c[0] * c[1], 1 - c[1] * c[1], -c[2] * c[1]]), east = cross3(north, c), w = o.turn * DEG;
    for (let q = 0; q < 3; q++) { near(turn(T, [0, 1, 0])[q], c[q], 1e-9, 'straight up'); near(turn(T, [0, 0, -1])[q], north[q] * Math.cos(w) + east[q] * Math.sin(w), 1e-9, 'its -Z is `turn` degrees clockwise from north'); }
    const a = unit3([c[0] + r() * 0.2, c[1] + r() * 0.2, c[2] + r() * 0.2]).map((v) => v * (GLOBE.R + rng.range(0, 900))) as Vec3, b = unit3([c[0] + r() * 0.2, c[1] + r() * 0.2, c[2] + r() * 0.2]).map((v) => v * (GLOBE.R + rng.range(0, 900))) as Vec3, A = townInto(o, a, S, [0, 0, 0]), B = townInto(o, b, S, [0, 0, 0]);
    near(Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) / Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / k0, 1, 1e-9, 'distances'); near(overGround(...A, S) / k0, Math.hypot(...a) - GLOBE.R, 1e-6, 'height over the ground'); near(ballR(S) * S, GLOBE.R * GLOBE.REAL, 1e-3, 'as large as the Earth');
    const d = unit3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), e = turn(T, unit3([B[0] - A[0], B[1] - A[1], B[2] - A[2]])); near(angleOf(d, e) / DEG, 0, 1e-6, 'directions');
    const at: Vec3 = [0, 0, 0], f: Quat = [0, 0, 0, 1]; cityToBall(o, ...A, S, at, f); for (let q = 0; q < 3; q++) near(at[q], a[q], 1e-6, 'way back');
  }
});
test('once around, three great circles, one of them exactly over both poles: same point, same heading, same height, and the frame never jumps', () => {
  for (const [lat, lon] of [[85, GLOBE.START[1]], [10, 0], [-20, 77]]) {
    const s = new Stand({ drop: false, place: 9 }, [{ n: 9, lat, lon, turn: 0, squeeze: 8 }]), g = s.globe; (g as unknown as { places: Spot[] }).places = []; s.space.moon = unit3(cross3(g.up, g.ahead));
    const u0 = [...g.up] as Vec3, a0 = [...g.ahead] as Vec3; let went = 0, top = 0, jump = 0, last = [...g.up] as Vec3, f = [...g.frame];
    while (went < 2 * Math.PI) { s.tick(IDLE); went += angleOf(last, g.up); last = [...g.up] as Vec3; jump = Math.max(jump, 1 - Math.abs(f.reduce((q, v, k) => q + v * g.frame[k], 0))); f = [...g.frame]; top = Math.max(top, g.lat); }
    const extra = went - 2 * Math.PI; near(angleOf(u0, g.up), extra, 1e-6, 'place'); near(angleOf(a0, g.ahead), extra, 1e-6, 'heading'); near(g.height, GLOBE.START[2], 1e-6, 'height'); assert.ok(jump < 1e-6, 'the frame never jumps'); if (lat === 85) assert.ok(top > 89.9);
  }
});

// ───────────── the hand ─────────────
/** Fingers on keys: the stick ramps up in 50 ms steps like src/ui/input.ts does it, and lets go at once. */
const RAMP = [2, 4, 6, 7];
class Keys { held = 0; sx = 0; private since = 0; press(x: number) { if (x !== this.held) { this.held = x; this.since = 0; } } get value() { const v = this.held ? this.held * RAMP[Math.min(3, this.since++)] : 0; return v; } }
/** Seconds of holding D until the picture (camera follows the ship at 10/s) has turned 5 degrees, and the heading 30 and 90. */
function hand(s: Stand | RudSim, yaw: () => number, tick: (i: SampledInput) => void): [number, number, number] {
  const k = new Keys(); k.press(1); const y0 = yaw(); let view = 0, t = 0, sx = 0, out: [number, number, number] = [0, 0, 0]; void s;
  while (!out[2] && t < 12) { if (Math.round(t / SIM_DT) % INPUT_EVERY === 0) sx = k.value; tick({ ...IDLE, sx }); t += SIM_DT; const a = -wrap(yaw() - y0) / DEG, turned = a < -1 ? a + 360 : a; view += (turned - view) * (1 - Math.exp(-10 * SIM_DT)); if (!out[0] && view >= 5) out[0] = t; if (!out[1] && turned >= 30) out[1] = t; if (!out[2] && turned >= 90) out[2] = t; }
  return out;
}
function diving(speed: number): Stand { const s = new Stand(); s.run(IDLE, 0.1); const g = s.globe; g.pitch = -0.3; g.height = 899; s.tick(IDLE); assert.ok(s.arrived); s.flight.speed = speed; s.flight.pitch = 0; s.rocket.pos[0] = s.rocket.pos[2] = 0; s.rocket.pos[1] = 480; s.run(IDLE, 0.6); s.flight.speed = speed; s.flight.pitch = 0; s.rocket.pos[1] = 480; return s; }
test('how long until the view has turned 5 degrees and the heading 30 and 90, at each speed', () => {
  const want: [string, number, number, number, number][] = [['dive', 330, 0.30, 0.67, 1.67], ['dive', 1_100, 0.48, 1.53, 4.28], ['globe', 900, 0.28, 0.60, 1.45]];
  for (const [where, v, a, b, c] of want) {
    const s = where === 'dive' ? diving(v) : new Stand(), f = s.flight, hold = () => { if (where === 'dive') { f.speed = v; s.rocket.pos[1] = 480; } }; const [x, y, z] = hand(s, () => (where === 'dive' ? f.yaw : s.globe.yaw), (i) => { hold(); s.tick(i); });
    near(x, a, 0.04, `${where} ${v}: view 5`); near(y, b, 0.06, `${where} ${v}: heading 30`); near(z, c, 0.12, `${where} ${v}: heading 90`);
  }
  const s = diving(330), y0 = s.flight.yaw; for (let k = 0; k < INPUT_EVERY; k++) s.tick({ ...IDLE, sx: 2 }); s.run(IDLE, 0.25); near(Math.abs(s.flight.yaw - y0) / DEG, 0.38, 0.12, 'one tap of 50 ms');
});
test('the ship goes exactly where the nose points, and lets go when you let go', () => {
  const s = diving(330); s.run({ ...IDLE, sx: 7, sy: -3 }, 0.8); const v = s.rocket.vel, q = turn(s.rocket.quat, [0, 0, -1]), l = Math.hypot(...v); for (let k = 0; k < 3; k++) near(v[k] / l, q[k], 1e-9, 'nose and course');
  s.run(IDLE, 0.25); const y = s.flight.yaw, p = s.flight.pitch; s.run(IDLE, 1); near((s.flight.yaw - y) / DEG, 0, 0.35, 'turns on after letting go'); near((s.flight.pitch - p) / DEG, 0, 0.35, 'pitches on after letting go');
});

// ───────────── the tank, the fall, the range ─────────────
/** The real thing, with all seven places on the globe even while some are still being built. */
const real = (start: Start = { drop: false, place: 2 }): RudSim => { const s = new RudSim(start); (s as unknown as { flight: Flight }).flight = new Flight(s as unknown as Host, SEVEN); return s; };
const flightOf = (s: RudSim) => (s as unknown as { flight: Flight }).flight, orbitOf = (s: RudSim) => flightOf(s).globe!;
/** Same keys until something happens; returns the event. */
function until<T extends SimEvent['t']>(s: RudSim, t: T, i: InputFrame | ((s: RudSim) => InputFrame), limit = 90): Extract<SimEvent, { t: T }> | null {
  while (s.time < limit) { s.tick(typeof i === 'function' ? i(s) : i); for (const e of s.drain()) if (e.t === t) return e as Extract<SimEvent, { t: T }>; } return null;
}
test('the way from the launch to each of the seven places: seconds and what is left of the tank, burning all the way and never', () => {
  const want: [number, number, number, number][] = [[1, 7.7, 0.36, 15.6], [2, 3.8, 0.68, 7.3], [3, 7.7, 0.36, 15.4], [4, 7.4, 0.38, 14.7], [5, 3.6, 0.7, 6.8], [6, 3.4, 0.72, 6.5], [7, 12.4, 0, 25.6]];
  for (const [n, fast, left, slow] of want) {
    const a = real({ drop: false, place: n }), e = until(a, 'arrive', BURN); assert.equal(e?.place, n); near(a.time, fast, 0.5, `burning to ${n}`); near(a.rocket.fuel, left, 0.05, `tank at ${n}`);
    const b = real({ drop: false, place: n }), q = until(b, 'arrive', IDLE); assert.equal(q?.place, n); near(b.time, slow, 0.8, `coasting to ${n}`); assert.equal(b.rocket.fuel, 1, 'coasting is free');
  }
});
test('coasting keeps the height, climbing costs speed, diving gains it, and 30,000 m is where it ends', () => {
  const s = empty(), g = s.globe; s.run(IDLE, 60); near(g.height, GLOBE.START[2], 1, 'height after a minute'); near(g.speed, GLOBE.SPEED, 1, 'speed after a minute'); assert.equal(s.rocket.fuel, 1);
  s.run({ ...IDLE, sy: 7 }, 3); assert.ok(g.pitch / DEG > 80 && g.pitch / DEG <= GLOBE.NOSE + 1, `nose at ${(g.pitch / DEG).toFixed(0)}`); assert.ok(g.speed < 760, `climbing at ${g.speed.toFixed(0)}`);
  let top = 0; for (let k = 0; k < 60 * 60; k++) { s.tick({ ...IDLE, sy: 7 }); top = Math.max(top, g.height); } assert.ok(top > 29_000 && top <= GLOBE.CEILING, `highest ${top.toFixed(0)}`);
  s.run({ ...IDLE, sy: -7 }, 3); assert.ok(g.pitch / DEG < -60); const v = g.speed; s.run({ ...IDLE, sy: -1 }, 2); assert.ok(g.speed > v + 80 && g.speed > 1_100, `diving at ${g.speed.toFixed(0)}`);
});
test('out of fuel: it falls for ten seconds and fifty degrees, steers all the way down, and the ring on the map has told the truth', () => {
  for (const [v, h, secs, far] of [[900, 2_000, 9.4, 50], [1_500, 2_000, 9.4, 54], [1_900, 2_000, 9.4, 57], [900, 8_000, 19, 92]]) {
    const s = empty(), g = s.globe; s.run(IDLE, 0.1); g.speed = v; g.height = h; s.rocket.fuel = 0; s.tick(IDLE); const said = g.range, from = [...g.up] as Vec3, t0 = s.time; assert.equal(s.events.filter((e) => e.t === 'dry').length, 1); let heads = 0, sank = 0, mid = 0;
    while (g === s.flight.globe && s.time < 60) { s.tick(IDLE); if (!heads) { heads = 1; sank = -s.rocket.vel[1]; } if (!mid && s.time - t0 > secs / 2) mid = -s.rocket.vel[1]; }
    const a = angleOf(from, g.up) / DEG; near(s.time - t0, secs, 1.2, `seconds from ${h} m`); near(a, far, 3, `degrees at ${v} m/s from ${h} m`); near(said, a, 1.6, 'what the ring said'); assert.ok(sank < 20 && mid > 60, 'it begins gently and gets faster'); assert.ok(g.pitch / DEG > -26 && g.pitch / DEG < -6, `nose at ${(g.pitch / DEG).toFixed(0)}`);
  }
  const s = empty(), g = s.globe; s.rocket.fuel = 0; s.tick(IDLE); const [, , t90] = hand(s, () => g.yaw, (i) => s.tick(i)); near(t90, 1.45, 0.15, 'a quarter turn without fuel');
  const f = empty(); f.tick(IDLE); const said = f.globe.range, from = [...f.globe.up] as Vec3, o = f.globe; let went = 0, last = from; while (f.flight.globe && f.time < 60) { f.tick(BURN); went += angleOf(last, o.up) / DEG; last = [...o.up] as Vec3; } near(said / went, 1, 0.04, 'range of a full tank');
});
test('a minute and a half too long up there and the tank begins to leak', () => {
  const s = empty(); s.run(IDLE, GLOBE.PATIENCE - 1); assert.equal(s.rocket.fuel, 1); s.run(IDLE, 1 + GLOBE.LEAK + 0.5); assert.equal(s.rocket.fuel, 0); assert.ok(s.globe.falling);
  const r = empty(); r.docked = true; r.fuelMax = r.rocket.fuel = STACK.FUEL; r.run(IDLE, GLOBE.PATIENCE_STACK - 1); assert.equal(r.rocket.fuel, STACK.FUEL); r.run(IDLE, 1 + GLOBE.LEAK + 0.5); assert.equal(r.rocket.fuel, 0);
});

// ───────────── where to ─────────────
/** A ship at cruising height, `short` degrees before a point, on the way there from the launch. */
function before(lat: number, lon: number, short: number, places: readonly Spot[] = SEVEN): Stand {
  const s = new Stand({ drop: false, place: 2 }), g = s.globe, u = g.up, c = ballOf(lat, lon), d = dot3(u, c), t = unit3([c[0] - u[0] * d, c[1] - u[1] * d, c[2] - u[2] * d]), a = angleOf(u, c) - short * DEG; (g as unknown as { places: readonly Spot[] }).places = places;
  g.put([0, 1, 2].map((k) => u[k] * Math.cos(a) + t[k] * Math.sin(a)) as Vec3, [0, 1, 2].map((k) => t[k] * Math.cos(a) - u[k] * Math.sin(a)) as Vec3); s.events.length = 0; return s;
}
test('the nose decides: California or Nevada, Los Angeles or San Diego, Paris or CERN; and it does not flicker', () => {
  const towards = (s: Stand, n: number) => { const p = SEVEN.find((q) => q.n === n)!; return -bearingOf(s.globe.up, s.globe.ahead, ballOf(p.lat, p.lon)); };
  for (const [a, b, short] of [[4, 3, 24], [4, 1, 24], [5, 6, 20]]) {
    const p = SEVEN.find((q) => q.n === a)!, s = before(p.lat, p.lon, short); const locks: number[] = [];
    // sweep the nose slowly from left of both to right of both, and back
    const g = s.globe, left = Math.max(towards(s, a), towards(s, b)) + 3 * DEG, right = Math.min(towards(s, a), towards(s, b)) - 3 * DEG, u = [...g.up] as Vec3, t = [...g.ahead] as Vec3; s.events.length = 0;
    const see = Object.getPrototypeOf(g).find as (quiet: boolean) => void; for (let k = 0; k <= 200; k++) { const f = left + (right - left) * (k < 100 ? k / 100 : 2 - k / 100), r = cross3(t, u); for (let q = 0; q < 3; q++) g.ahead[q] = t[q] * Math.cos(f) - r[q] * Math.sin(f); see.call(g, false); const l = g.lock!.place; if (l !== locks[locks.length - 1]) locks.push(l); }
    const mine = locks.filter((n) => n === a || n === b); assert.ok(mine.includes(a) && mine.includes(b), `${a} and ${b} can both be chosen: ${locks}`); assert.ok(locks.length <= 7, `no flicker: ${locks}`);
  }
});
test('pull up and the place is waved off: Paris goes by, CERN is next', () => {
  const p = SEVEN[5], s = before(p.lat, p.lon, 24); assert.equal(s.globe.lock?.place, 6); while (!s.globe.nodding && s.time < 60) s.tick(IDLE); assert.equal(s.globe.nodding, 6); s.run({ ...IDLE, sy: 6 }, 0.6); s.run(IDLE, 0.4); assert.ok(s.flight.globe, 'still up here'); assert.notEqual(s.globe.lock?.place, 6); while (!s.arrived && s.time < 60) s.tick(IDLE); assert.equal(s.arrived?.[0], 5, 'and it is CERN that gets it');
  const t = before(p.lat, p.lon, 24); t.run(IDLE, 6); assert.equal(t.arrived?.[0], 6, 'without a hand on the stick it is Paris');
});
test('over open sea, desert, ice and plain you come down in nowhere, and it is the right one', () => {
  for (const [lat, lon, n] of [[25, -45, 240], [23, 12, 242], [72, -40, 243], [40, -98, 241]]) {
    const s = before(lat, lon, 9, []); while (s.flight.globe && s.time < 60) s.tick({ ...IDLE, sy: s.globe.pitch > -40 * DEG ? -7 : 0 }); assert.ok(s.arrived); const o = s.flight.origin!; assert.equal(s.arrived[0], nowhereAt(o.lat, o.lon)); near(angleOf(ballOf(o.lat, o.lon), ballOf(lat, lon)) / DEG, 0, 12, 'not far from there'); assert.equal(s.arrived[0], n, `at ${o.lat.toFixed(0)}, ${o.lon.toFixed(0)}`);
    // right under the nose, wherever that is; and what the callout and the builders were told before is what came of it
    const a = s.arrived[2], y = s.arrived[3], l = Math.hypot(...a), nose: Vec3 = [-Math.sin(s.flight.yaw) * Math.cos(s.flight.pitch), Math.sin(s.flight.pitch), -Math.cos(s.flight.yaw) * Math.cos(s.flight.pitch)]; assert.ok(Number.isFinite(y)); near(angleOf(nose, [-a[0] / l, -a[1] / l, -a[2] / l]) / DEG, 0, 2, 'under the nose');
  }
});

// ───────────── the fall ─────────────
const noseOf = (s: RudSim): Vec3 => { const { yaw, pitch } = flightOf(s), c = Math.cos(pitch); return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]; };
/** How far the nose is off a point of the town, degrees; and that point, if the nose is on the ground (which is a ball). */
const offNose = (s: RudSim, x: number, y: number, z: number): number => { const p = s.rocket.pos, n = noseOf(s), d: Vec3 = [x - p[0], y - p[1], z - p[2]]; return angleOf(n, unit3(d)) / DEG; };
function underNose(s: RudSim): Vec3 | null { const R = ballR(s.scale), n = noseOf(s), p = s.rocket.pos, u: Vec3 = [p[0], p[1] + R, p[2]], b = dot3(u, n), c = dot3(u, u) - R * R, q = b * b - c; if (q < 0 || b > 0) return null; const t = -b - Math.sqrt(q); return [p[0] + n[0] * t, p[1] + n[1] * t, p[2] + n[2] * t]; }
/** What the eye sees of the speed: the share of the way to the ground under the nose, or to the middle of the town, that goes in one step. Lengths of the globe, in both spaces. */
class Zoom { private at: Vec3 = [0, 0, 0]; private q: Quat = [0, 0, 0, 1]; private was: Vec3 | null = null; private last = 0; worst = 0; from = 0; turned = 0; private f: Quat | null = null;
  constructor(private s: RudSim, private c: Vec3) {}
  step(): void { const { s, at, q, c } = this; earthPose(s as unknown as SimView, 1, at, q); const f: Quat = [...q], d = Math.hypot(at[0] - c[0], at[1] - c[1], at[2] - c[2]), w = this.was; if (w && this.f) { const rate = Math.hypot(at[0] - w[0], at[1] - w[1], at[2] - w[2]) / d, k = this.last ? Math.abs(rate / this.last - 1) : 0; if (k > this.worst) { this.worst = k; this.from = s.time; } this.last = rate; if (s.globe) this.turned = Math.max(this.turned, 2 * Math.acos(Math.min(1, Math.abs(f[0] * this.f[0] + f[1] * this.f[1] + f[2] * this.f[2] + f[3] * this.f[3]))) / DEG); } this.was = [...at]; this.f = f; } }
const middle = (place: number): Vec3 => { const d = PLACES.find((p) => p.n === place)!; return ballOf(d.lat, d.lon, GLOBE.R); };
/** A child with both thumbs on everything: another idea five times a second. */
const child = (seed: number): ((s: RudSim) => InputFrame) => { const g = new Rng(seed); let o: InputFrame = IDLE; return (s) => { if (s.step % 12 === 0) o = { sx: g.int(-7, 7), sy: g.int(-7, 7), burn: g.chance(0.4), boom: false }; return o; }; };
/** Metres outside of the streets. */
const outside = (s: RudSim): number => { const G = s.layout.grid, p = s.rocket.pos; return Math.max(0, G.x0 - p[0], p[0] - G.x0 - G.cols * G.pitch, G.z0 - p[2], p[2] - G.z0 - G.rows * G.pitch); };

test('nothing jumps at the change of units: where the ship is over the Earth, how it lies, how fast it goes, and what is under its nose', () => {
  for (const { n: place } of PLACES) for (const aside of [0, 9]) for (const burn of [false, true]) {
    const s = new RudSim({ drop: false, place }), at: Vec3 = [0, 0, 0], q: Quat = [0, 0, 0, 1], c = middle(place), was: Vec3 = [0, 0, 0]; let before: [Vec3, Vec3, number] | null = null, seen = false;
    while (!seen && s.time < 60) {
      const over = s.globe && angleOf(s.globe.up, unit3(c)) / DEG < 12; earthPose(s as unknown as SimView, 1, was, q); s.tick({ ...IDLE, sx: over && aside ? 1 : 0, burn }); earthPose(s as unknown as SimView, 1, at, q); const d = [at[0] - was[0], at[1] - was[1], at[2] - was[2]] as Vec3, nose = turn(q, turn(s.rocket.quat, [0, 0, -1])), l = Math.hypot(...d);
      if (before && !s.globe) { seen = true; near(l / before[2], 1, 0.02, 'as fast as before'); near(angleOf(unit3(d), unit3(before[0])) / DEG, 0, 0.7, 'the same course'); near(angleOf(nose, before[1]) / DEG, 0, 1.2, 'the nose stays where it is'); assert.equal(s.scale, PLACES.find((p) => p.n === place)!.squeeze); if (!aside && !burn) near(offNose(s, 0, 0, 0), 0, 0.5, 'and it is on the middle of the town'); } before = [d, nose, l];
    }
    assert.ok(seen, `arrived in ${place}`); s.free();
  }
});
test('one unbroken fall: from the launch to the roofs the ground never comes up faster from one step to the next than the eye can follow, whatever the engine does and however the ship is turned', () => {
  for (const { n: place } of PLACES) for (const [drop, hand, what] of [[false, () => IDLE, 'hands off'], [false, () => BURN, 'burning'], [true, () => IDLE, 'drop-in'], [true, () => BURN, 'burning drop-in'], [false, child(place), 'a child'], [true, child(place + 20), 'a child from the drop-in']] as [boolean, (s: RudSim) => InputFrame, string][]) {
    const s = new RudSim({ drop, place }), zoom = new Zoom(s, middle(place)); let kids = false; while ((s.globe ? s.time < 40 : flightOf(s).height > 700) && s.sinceImpact < 0 && s.time < 60) { s.tick(hand(s)); const e = s.drain(); if (e.some((x) => x.t === 'arrive' && x.place !== place)) kids = true; if (kids) break; if (s.globe && what.startsWith('a child')) continue; zoom.step(); }
    assert.ok(zoom.worst < 0.15, `${place}, ${what}: ${(zoom.worst * 100).toFixed(1)} % from one step to the next, after ${zoom.from.toFixed(2)} s`); assert.ok(zoom.turned < 1.2, `frame turned ${zoom.turned.toFixed(2)} degrees`); s.free();
  }
});
test('what is under the nose stays under the nose: point at something in town, let go, and it is still there when you are over the roofs', () => {
  const rng = new Rng(4); let n = 0, worst = 0;
  for (let k = 0; k < 28; k++) {
    const place = 1 + (k % 7), drop = k % 2 === 1, s = new RudSim({ drop, place }), burn = k % 3 === 0; while (s.globe && s.time < 60) { s.tick(IDLE); s.drain(); } const G = s.layout.grid; assert.equal(s.place, place); if (k % 5 === 0) s.docked = true;
    // somebody steers for a while, somewhere on the way down, and lets go as soon as the nose is on a street of this town
    const from = s.time + rng.range(0, 0.9), sx = rng.int(-3, 3), sy = rng.int(-2, 2); while (s.time < from) s.tick({ ...IDLE, burn }); for (let q = 0; q < 9; q++) s.tick({ ...IDLE, sx, sy, burn }); let t: Vec3 | null = null, held = 0; while (s.phase !== 'crash' && flightOf(s).height > 520) {
      s.tick({ ...IDLE, burn }); s.drain(); const u = underNose(s), h = flightOf(s).helm, inside = Math.abs(h.helpX) + Math.abs(h.helpY) + Math.abs(h.turn) + Math.abs(h.climb) < 0.01 && u && u[0] > G.x0 && u[0] < G.x0 + G.cols * G.pitch && u[2] > G.z0 && u[2] < G.z0 + G.rows * G.pitch; held = inside ? held + 1 : 0; if (!t && held > 6) t = u; if (t) { const off = offNose(s, ...t); worst = Math.max(worst, off); assert.ok(off < 1.6, `flight ${k} to ${place}: ${off.toFixed(2)} degrees off at ${flightOf(s).height.toFixed(0)} m`); }
    } if (t) n++; s.free();
  }
  assert.ok(n > 20, `${n} of 28 pointed at something`);
});
test('whatever the hand does on the way down, the town is there when it lets go: let go at 1,400 metres, and it is the town that pays', () => {
  const far: string[] = []; const hands: [string, (s: RudSim) => InputFrame][] = [...[-7, 0, 7].flatMap((sx) => [-7, 0, 7].map((sy): [string, () => InputFrame] => [`stick ${sx},${sy}`, () => ({ ...IDLE, sx, sy })])), ...Array.from({ length: 12 }, (_, k): [string, (s: RudSim) => InputFrame] => [`child ${k}`, child(k + 40)])];
  hands.forEach(([what, hand], k) => { for (const drop of [false, true]) { const place = 1 + (k % 7), s = new RudSim({ drop, place }); if (k % 4 === 3) s.docked = true; let since = 0; while (s.sinceImpact < 0 && s.time < 60) { s.tick(s.phase === 'entry' && since < 9 ? hand(s) : IDLE); s.drain(); if (!s.globe) since += SIM_DT; } assert.equal(s.place, place); const o = outside(s); if (o > 300) far.push(`${what} to ${place}${drop ? ' (drop-in)' : ''}: ${o.toFixed(0)} m outside`); assert.ok(s.sinceImpact >= 0 && since < 32, `${what} to ${place}: down after ${since.toFixed(0)} s`); s.free(); } });
  assert.ok(far.length <= 1, far.join('; '));
});
test('in from anywhere: flat, overhead, backwards, out of fuel; and nowhere at all comes down where the nose was', () => {
  const town0 = (deg: number) => (deg === 0 ? 905 : 930);
  const go = (place: number, deg: number, pitch: number, fuel: number, off: number): RudSim => { const s = new RudSim({ drop: false, place }), g = orbitOf(s), c = unit3(middle(place)), u = [...g.up] as Vec3, d = dot3(u, c), t = unit3([c[0] - u[0] * d, c[1] - u[1] * d, c[2] - u[2] * d]), a = angleOf(u, c) - deg * DEG;
    g.put([0, 1, 2].map((k) => u[k] * Math.cos(a) + t[k] * Math.sin(a)) as Vec3, [0, 1, 2].map((k) => t[k] * Math.cos(a) - u[k] * Math.sin(a)) as Vec3, town0(deg)); g.pitch = pitch * DEG; g.yaw = off * DEG; s.rocket.fuel = fuel; return s; };
  for (const [deg, pitch, fuel, off, town] of [[11, -28, 1, 0, 1], [7, -10, 0, 0, 1], [2, -20, 0, 0, 1], [0.5, -20, 0, 0, 1], [0, -70, 1, 0, 1], [7, -36, 1, 40, 1], [7, -36, 1, -60, 1], [7, -36, 1, 170, 0], [40, -60, 1, 90, 0], [-3, -20, 0, 0, 0]] as const) {
    const s = go(2, deg, pitch, fuel, off), what = `${deg} degrees off, nose at ${pitch}, ${off} aside`; let turned = 0, last: Vec3 | null = null; const g = s.globe!, said: Vec3 = [0, 1, 0]; let at0: Vec3 | null = null;
    while (s.sinceImpact < 0 && s.time < 45) { if (s.globe) { landingAt(s as unknown as SimView, said); at0 = [...said]; } s.tick(IDLE); s.drain(); if (s.globe) continue; const n = noseOf(s); if (last) turned = Math.max(turned, angleOf(last, n) / DEG / SIM_DT); last = n; }
    assert.equal(s.place === 2, !!town, `${what}: came down in ${s.place}`); assert.ok(s.sinceImpact >= 0 && outside(s) < 300, `${what}: ${outside(s).toFixed(0)} m outside`); assert.ok(turned < 160, `${what}: the nose turned at ${turned.toFixed(0)} degrees a second`);
    if (!town) { const o = flightOf(s).origin!; near(angleOf(ballOf(o.lat, o.lon), unit3(at0!)) / DEG, 0, 0.8, `${what}: the forecast`); } void g; s.free();
  }
});
test('hands off all the way: through the two signs on the line, to where every picture of the place says it ends, with and without the engine, and from the drop-in', () => {
  for (const { n } of PLACES) for (const [start, i, secs] of [[{ drop: false, place: n }, IDLE, 40], [{ drop: false, place: n }, BURN, 40], [{ drop: true, place: n }, IDLE, 7.5], [{ drop: true, place: n }, BURN, 7.5]] as [Start, InputFrame, number][]) {
    const s = new RudSim(start), e = until(s, 'impact', i, secs); assert.ok(e, `an impact in ${n}`); assert.equal(s.place, n); let past = 0; s.layout.pickups.forEach((p, k) => { if (p.stage === 'approach' && !s.pickupTaken[k]) past++; }); assert.ok(past === 0 || (i.burn && !start.drop && past < 2), `${n}${start.drop ? ', drop-in' : ''}${i.burn ? ', burning' : ''}: past ${past} signs`);
    // on the straight line to the middle, wherever something stands in the way
    const [x, y, z] = e.pos, v = e.vel, l = Math.hypot(v[0], v[2]), miss = Math.abs(x * v[2] - z * v[0]) / l, short = -(x * v[0] + z * v[2]) / l, line = y + short * (v[1] / l); assert.ok(miss < 25 && Math.abs(line) < 40, `${n}: ${miss.toFixed(0)} m beside the middle, ${line.toFixed(0)} m above it`); s.free();
  }
});
test('only space, from the launch: New York in less than nine seconds; and a drop-in has the town under it before anything moves', () => {
  const s = new RudSim({ drop: false, place: 2 }), e = until(s, 'impact', BURN)!; assert.equal(s.place, 2); assert.ok(s.time < 9, `impact after ${s.time.toFixed(1)} s`); assert.ok(e.vel && Math.hypot(...e.vel) > 700, 'fast'); s.free();
  for (const { n } of PLACES) { const d = new RudSim({ drop: true, place: n }); assert.equal(d.place, n); assert.equal(d.phase, 'entry'); assert.ok(d.drain().some((e) => e.t === 'arrive')); near(flightOf(d).height, GLOBE.DROP.HEIGHT, 1, 'height'); near(d.rocket.fuel, GLOBE.DROP.FUEL, 1e-9, 'three quarters of a tank'); while (d.phase === 'entry') d.tick(IDLE); assert.ok(d.time > 1.6 && d.time < 2.4, `${d.time.toFixed(2)} s to 1,400 m`); d.free(); }
});

// ───────────── the dive ─────────────
/** A ship in the air over a town, wherever the test wants it. */
function over(place: number, x: number, y: number, z: number, yaw: number, pitch: number, speed = 330): RudSim {
  const s = new RudSim({ drop: true, place }); while (s.phase !== 'approach') s.tick(IDLE); const f = flightOf(s), r = s.rocket; r.pos[0] = r.prev[0] = x; r.pos[1] = r.prev[1] = y; r.pos[2] = r.prev[2] = z; f.yaw = yaw; f.pitch = pitch; f.speed = speed; f.helm.still(); s.drain(); return s;
}
test('coasting 230 up to 330 down, burning up to 800, and what a tank is good for', () => {
  const fly = (s: Stand, i: InputFrame, seconds: number) => { for (let k = 0; k < seconds * 60; k++) { s.rocket.pos[1] = 480; s.tick(i); } };
  const s = diving(330); s.flight.pitch = -0.5; fly(s, IDLE, 2); near(s.flight.speed, DIVE.SPEED, 8, 'downhill'); s.flight.pitch = 0.6; fly(s, IDLE, 6); near(s.flight.speed, DIVE.SLOW, 25, 'uphill'); assert.equal(s.rocket.fuel, 1);
  const b = diving(330); b.flight.pitch = -0.5; let t = 0; while (b.flight.speed < DIVE.BURN_SPEED - 8 && t < 12) { fly(b, BURN, SIM_DT); t += SIM_DT; } near(t, 7, 0.8, 'seconds from 330 to 800'); fly(b, BURN, 11 - t + 0.2); assert.equal(b.rocket.fuel, 0);
});
test('it cannot stay up for ever: after twenty seconds the tank leaks, then the nose sinks; and whoever leaves is turned back', () => {
  const s = new RudSim({ drop: true, place: 2 }), e = until(s, 'impact', (q) => ({ ...IDLE, sy: q.phase === 'approach' && q.rocket.pitch < 0.1 ? 7 : 0 }), 70); assert.ok(e && s.time > 20 && s.time < 55, `down after ${s.time.toFixed(0)} s`); s.free();
  const a = new RudSim({ drop: true, place: 2 }); let far = 0, back = false; const B = layoutOf(2).bounds; while (a.sinceImpact < 0 && a.time < 60) { a.tick({ ...IDLE, sy: a.phase === 'approach' && a.rocket.pitch < 0.02 ? 5 : 0, burn: a.time > 1.5 && a.time < 9 }); if (a.phase === 'entry') continue; const p = a.rocket.pos, d = Math.max(p[0] - B.x1, B.x0 - p[0], p[2] - B.z1, B.z0 - p[2]); if (d > far) far = d; else if (d < far - 200) back = true; } assert.ok(far < 6_000 && (back || far < 700), `strayed ${far.toFixed(0)} m`); a.free();
  for (const burn of [false, true]) { const u = new RudSim({ drop: true, place: 2 }); while (u.phase === 'entry') u.tick(IDLE); let top = 0; while (u.sinceImpact < 0 && u.time < 14) { u.tick({ ...IDLE, burn, sy: u.phase === 'approach' ? 7 : 0 }); top = Math.max(top, u.rocket.pos[1]); } assert.ok(top > 1_500 && top < (burn ? 2_600 : 1_950), `as high as ${top.toFixed(0)} m over a place`); u.free(); }
});

// ───────────── an ordinary person at the keyboard ─────────────
const people = <T>(n: number, one: (seed: number) => T): T[] => Array.from({ length: n }, (_, k) => one(k + 1));
test('he gets to every one of the seven places from the launch, wherever it lies, and it says so on the way', () => {
  for (const p of SEVEN) { const times = people(5, (seed) => { const s = real(), him = new Pilot(s, seed), way = to(p.n, p.lat, p.lon); let got = -1; while (s.phase !== 'approach' && s.time < 60 && got < 0) { him.tick(way); for (const e of s.drain()) if (e.t === 'arrive') got = e.place; } assert.equal(got, p.n, `pilot ${seed} wanted ${p.n}`); return s.time; }); assert.ok(Math.max(...times) < (p.n === 7 ? 15 : 11), `${p.n}: ${times.map((t) => t.toFixed(1))}`); }
});
/** How far beside the crossing he has chosen he comes down, metres. He chooses one that he can see. */
function aims(place: number, n: number): number[] {
  const L = layoutOf(place), S = streetsOf(L), ns = S.filter((s) => s.axis === 2), ew = S.filter((s) => s.axis === 0), rng = new Rng(77), out: number[] = [];
  const scout = new RudSim({ drop: true, place }); while (scout.phase !== 'approach') scout.tick(IDLE); const p = scout.rocket.pos, open = (x: number, z: number) => { for (let t = 0.3; t < 0.96; t += 0.005) if (scout.destruct.cellAt(p[0] + (x - p[0]) * t, p[1] * (1 - t), p[2] + (z - p[2]) * t, 8) >= 0) return false; return true; };
  const spots = ns.flatMap((a) => ew.filter((b) => b.line > a.lo && b.line < a.hi && a.line > b.lo && a.line < b.hi && Math.hypot(a.line, b.line) < 520 && open(a.line, b.line)).map((b): [number, number] => [a.line, b.line])); scout.free();
  for (let seed = 1; seed <= n; seed++) {
    const [x, z] = spots[rng.int(0, spots.length - 1)], s = new RudSim({ drop: true, place }), him = new Pilot(s, seed); const e: SimEvent[] = []; while (s.sinceImpact < 0 && s.time < 30) { him.tick(at(x, 0, z)); e.push(...s.drain()); }
    const hit = e.find((q) => q.t === 'impact') as Extract<SimEvent, { t: 'impact' }>, [px, py, pz] = hit.pos, v = hit.vel, sp = Math.hypot(...v), d = [v[0] / sp, v[1] / sp, v[2] / sp], w = [x - px, 0 - py, z - pz], k = w[0] * d[0] + w[1] * d[1] + w[2] * d[2]; out.push(Math.hypot(w[0] - d[0] * k, w[1] - d[1] * k, w[2] - d[2] * k)); s.free();
  }
  return out.sort((a, b) => a - b);
}
test('he hits the crossing he has chosen: half of the time within nine metres, four times out of five within fifteen', () => {
  for (const place of [1, 2]) { const m = aims(place, 24), q = (f: number) => m[Math.floor((m.length - 1) * f)]; assert.ok(q(0.5) < 9 && q(0.8) < 15, `${place}: median ${q(0.5).toFixed(1)}, four out of five ${q(0.8).toFixed(1)}, worst ${q(1).toFixed(1)}`); }
});
test('he races down an avenue of New York for three seconds, below the third floor, in the middle of the street', () => {
  const lines = [-48, 48, 144], got = people(12, (seed) => {
    const s = new RudSim({ drop: true, place: 2 }), way: Street = { axis: 2, line: lines[seed % 3], from: -528, to: 816 }, him = new Pilot(s, seed), wish = race(way); let low = 0, off = 0, high = 0, n = 0;
    while (s.sinceImpact < 0 && s.rocket.pos[2] < way.to + 90) { him.tick(wish); s.drain(); const p = s.rocket.pos; if (p[1] < 45) { low += SIM_DT; if (low > 0.8) { off += Math.abs(p[0] - way.line); high += p[1]; n++; } } } s.free(); return { low, off: off / Math.max(1, n), high: high / Math.max(1, n) };
  });
  const good = got.filter((g) => g.low > 2.7); assert.ok(good.length >= 9, `${good.length} of 12: ${got.map((g) => g.low.toFixed(1))}`); for (const g of good) assert.ok(g.off < 12 && g.high < 26, `${g.off.toFixed(1)} m off the middle at ${g.high.toFixed(0)} m`); assert.ok(good.reduce((a, g) => a + g.off, 0) / good.length < 3, 'mostly right in the middle');
});
test('over a street the ship levels out by itself once you pull, never below ten metres, and never climbs for you', () => {
  for (const pitch of [-12, -20, -28]) for (const pull of [165, 120, 90]) {
    const s = over(2, 48, 420, -420, Math.PI, pitch * DEG), least = 330 * (1 - Math.cos(pitch * DEG)) / (DIVE_TURN * 0.8); let low = 1e9, up = 0; while (s.sinceImpact < 0 && s.rocket.pos[2] < 800) { s.tick({ ...IDLE, sy: s.rocket.pos[1] < pull && s.rocket.pitch < 0 ? 7 : 0 }); s.drain(); low = Math.min(low, s.rocket.pos[1]); up = Math.max(up, s.rocket.vel[1]); }
    if (pull > least * 330 * 0.6 + DIVE.LEVEL) assert.ok(low > 9 && low < 40, `${pitch} degrees, pulled at ${pull} m: lowest ${low.toFixed(0)} m`); assert.ok(up < 6, `climbs at ${up.toFixed(1)} m/s`); s.free();
  }
  const s = over(2, 48, 420, -420, Math.PI, -20 * DEG); let hit = false; while (s.sinceImpact < 0 && s.time < 30) s.tick(IDLE); hit = s.sinceImpact >= 0; assert.ok(hit && s.rocket.pos[1] < 20, 'nobody pulls, nobody levels out'); s.free();
});
const DIVE_TURN = 60 * DEG;

// ───────────── what flies up there ─────────────
test('some ninety things up there, on both ways to every place, straight from the menu or made up on the way: more than one in two seconds comes close, and fuel on the long ones; the ring ship and the Moon in plain sight', () => {
  const L = spaceLayout(), all = [...L.satellites, ...L.pickups]; assert.ok(all.length >= 55 && all.length <= 96, `${all.length} things`); assert.equal(spaceLayout(), L); L.satellites.forEach((s, i) => assert.equal(s.id, i)); L.pickups.forEach((p, i) => assert.equal(p.id, i));
  for (const s of L.satellites) if (s.orbit) near(Math.hypot(...s.orbit.axis), 1, 1e-9, 'axis');
  for (const p of PLACES) for (const seed of [0, 1, 2]) {
    const s = new RudSim({ drop: false, place: seed ? 2 : p.n }), him = new Pilot(s, seed), way = to(p.n, p.lat, p.lon), met = new Set<object>(), q: Vec3 = [0, 0, 0];
    while (s.phase === 'orbit' && s.time < 30) { if (seed) him.tick(way); else s.tick(BURN); s.drain(); const g = s.globe, me = s.rocket.pos; if (g) for (const o of all) { if ('spin' in o) satelliteAt(o as SatelliteDef, s.time, q); else { q[0] = o.x; q[1] = o.y; q[2] = o.z; } toLevel(g, me, q, q); if (Math.hypot(q[0] - me[0], q[1] - me[1], q[2] - me[2]) < 150) met.add(o); } }
    assert.ok(met.size / s.time > (seed ? 0.5 : 1), `to ${p.name}: ${met.size} in ${s.time.toFixed(1)} s`); if ([1, 4, 7].includes(p.n)) assert.ok([...met].some((o) => (o as PickupDef).type === 'fuel'), `fuel on the way to ${p.name}`); s.free();
  }
  const s = new RudSim({ drop: false, place: 2 }), g = orbitOf(s), r = s.rocket, ring = toLevel(g, r.pos, g.ring!.at), dx = ring[0] - r.pos[0], dy = ring[1] - r.pos[1], dz = ring[2] - r.pos[2], b = Math.atan2(dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw), -dx * Math.sin(r.yaw) - dz * Math.cos(r.yaw)) / DEG; near(b, 12, 3, 'ring ship to the right'); assert.ok(Math.hypot(dx, dy, dz) < 2_500);
  const m = turnBack(g.frame, L.moon); near(Math.asin(m[1]) / DEG, 5, 1, 'the Moon above the horizon'); near(wrap(Math.atan2(-m[0], -m[2]) - r.yaw) / DEG, 20, 2, 'the Moon to the left');
});
test('nobody runs into anything up there before he has touched the controls, burning or not; and one touch is enough to hit something', () => {
  for (const { n: place, name } of PLACES) {
    for (const burn of [() => false, () => true, (t: number) => t < 1.2, (t: number) => t > 1.5, (t: number) => t % 2 < 1]) { const s = new RudSim({ drop: false, place }), q: Vec3 = [0, 0, 0]; let near = 1e9, who = ''; while (s.globe && s.time < 40) { s.tick({ ...IDLE, burn: burn(s.time) }); s.drain(); const g = s.globe; if (g) for (const o of s.space.satellites) { satelliteAt(o, s.time, q); const d = Math.hypot(q[0] - g.at[0], q[1] - g.at[1], q[2] - g.at[2]) - o.r - 12; if (!o.ring && d < near) { near = d; who = o.label; } } } assert.equal([...s.satelliteHit].filter(Boolean).length, 0, `to ${name}`); assert.ok(near > 3, `to ${name}: ${near.toFixed(1)} m from the ${who}`); assert.equal(s.place, place); s.free(); }
    let hit = false; for (const sx of [-1, 1, -2, 2]) for (const at of [0.2, 0.8, 1.5, 2.4, 3.2]) { if (hit) continue; const s = new RudSim({ drop: false, place }); while (s.globe && s.time < 30 && !hit) { s.tick({ ...IDLE, sx: s.time > at && s.time < at + 0.15 ? sx : 0 }); hit = s.drain().some((e) => e.t === 'satellite'); } s.free(); } assert.ok(hit, `a tap on the way to ${name} is enough to hit something`);
  }
});
test('ramming works from every side, and only if you hit', () => {
  const L = spaceLayout(), rng = new Rng(5); let hits = 0, n = 0;
  for (const s0 of L.satellites) { if (s0.ring || s0.id % 3) continue; for (const miss of (s0.orbit?.rate ?? 0) > 0.01 ? [0] : [0, 1]) { // the fleeing ones come across by themselves
    const s = new RudSim({ drop: false, place: 2 }), g = orbitOf(s), T = 0.6, p = satelliteAt(s0, T, [0, 0, 0]) as Vec3, u = unit3(p), w = unit3([rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)]), side = unit3(cross3(u, w)), h = Math.hypot(...p) - GLOBE.R, off = miss ? s0.r + 25 : 0, away = GLOBE.SPEED * T / (GLOBE.R + h);
    // stand T seconds away in a random direction, nose on it (or beside it)
    const right = cross3(side, u); (g as unknown as { places: Spot[] }).places = []; g.put([0, 1, 2].map((k) => u[k] * Math.cos(away) - side[k] * Math.sin(away) + right[k] * off / (GLOBE.R + h)) as Vec3, [0, 1, 2].map((k) => side[k] * Math.cos(away) + u[k] * Math.sin(away)) as Vec3, h); g.speed = GLOBE.SPEED;
    for (let k = 0; k < 60; k++) s.tick(miss ? { ...IDLE, sx: k % 6 < 3 ? 1 : -1, sy: k % 6 < 3 ? 1 : -1 } : IDLE); n++; assert.equal(s.satelliteHit[s0.id], miss ? 0 : 1, `${s0.label} ${miss ? 'missed' : 'rammed'}`); hits += 1 - miss; } }
  assert.ok(hits >= 14, `${hits} of ${n}`);
});
test('what you break up there comes down where you do', () => {
  for (const place of [2, 1]) {
    const s = new RudSim({ drop: false, place }), orbital: SimEvent[] = []; s.satelliteDown(0, ...(s.rocket.pos as Vec3)); s.satelliteDown(3, ...(s.rocket.pos as Vec3)); const at: Vec3[] = []; const B = layoutOf(place).bounds;
    while (s.sinceImpact < 60 * 12 && s.time < 60) { s.tick({ ...BURN, burn: s.phase === 'orbit' }); for (const e of s.drain()) { if (e.t === 'orbitalHit') { orbital.push(e); at.push(e.pos); } } }
    assert.equal(s.place, place); assert.ok(orbital.length >= 2, `${orbital.length} pieces came down in ${place}`); for (const p of at) assert.ok(p[0] > B.x0 - 60 && p[0] < B.x1 + 60 && p[2] > B.z0 - 60 && p[2] < B.z1 + 60, `piece at ${p}`); s.free();
  }
});

// ───────────── The Endurable, and the other way out ─────────────
const wrapDeg = (a: number) => wrap(a) / DEG;
/** Flies at the ring ship, late and with a steady hand; `hands`: what he does on the last metres. */
function dock(first: number, seconds: number, hands: (s: RudSim) => InputFrame, burn = false): { s: RudSim; events: SimEvent[] } {
  const s = new RudSim({ drop: false, place: 2 }), him = new Pilot(s, 3, 2), events: SimEvent[] = [];
  while (s.time < 45 && !s.docked && s.globe?.ring) {
    const g = s.globe; if (s.phase === 'docking') s.tick(hands(s)); else if (s.time < seconds) s.tick({ ...IDLE, sx: first });
    else him.tick((o) => { const q = toLevel(g, s.rocket.pos, g.ring!.at), dx = q[0] - o.x, dy = q[1] - o.y, dz = q[2] - o.z, near = Math.hypot(dx, dy, dz) < 120; return { yaw: near ? null : Math.atan2(-dx, -dz), pitch: near ? null : Math.atan2(dy, Math.hypot(dx, dz)), burn }; });
    events.push(...s.drain());
  }
  return { s, events };
}
/** Matches the roll with a third of a second of delay, and brakes. */
const careful = (): ((s: RudSim) => InputFrame) => { const seen: number[][] = []; return (s) => { const d = s.dock!; seen.push([d.rollError, d.closing, d.distance]); const [e, v, x] = seen[Math.max(0, seen.length - 20)]; return { sx: Math.abs(e) > 0.1 ? Math.sign(e) * (Math.abs(e) > 0.5 ? 7 : 3) : 0, sy: x < 60 && v > 8.5 ? -7 : 0, burn: false, boom: false }; }; };
test('docking: from any side, by an ordinary person; no hands or no patience and it is scrap; and burning at it is a ramming', () => {
  for (const [turn, secs] of [[0, 0], [-4, 1], [7, 1.2], [-7, 1.1], [0, 5], [3, 5]]) {
    const { s, events } = dock(turn, secs, careful()); assert.ok(s.docked, `turned ${turn} for ${secs} s: ${events.filter((e) => e.t === 'dock').map((e) => JSON.stringify(e))}`); const d = events.filter((e) => e.t === 'dock').map((e) => (e as { state: string }).state); assert.deepEqual(d, ['start', 'contact']);
    while (s.phase === 'docking') s.tick(IDLE); assert.equal(s.phase, 'orbit'); assert.ok(s.rocket.fuel > STACK.FUEL - 0.05 && s.fuelMax === STACK.FUEL); assert.equal(s.globe!.ring, null); const h = s.rocket.pos[1]; for (let k = 0; k < 300; k++) s.tick(IDLE); near(s.rocket.pos[1], h, 160, 'flies on, more or less at the same height'); assert.ok(Math.abs(s.rocket.pitch) < 2 * DEG, 'and levels off');
  }
  const no = dock(0, 0, () => IDLE); assert.ok(!no.s.docked); assert.deepEqual(no.events.filter((e) => e.t === 'dock').map((e) => (e as { state: string }).state), ['start', 'failed']); assert.ok(no.events.some((e) => e.t === 'satellite')); while (no.s.phase === 'docking') no.s.tick(IDLE); assert.equal(no.s.phase, 'orbit', 'and the flight goes on');
  const ram = new RudSim({ drop: false, place: 2 }), seen: string[] = []; while (ram.time < 4 && ram.globe!.ring) { const g = ram.globe!, r = ram.rocket, q = toLevel(g, r.pos, g.ring!.at), x = q[0] - r.pos[0], y = q[1] - r.pos[1], z = q[2] - r.pos[2]; ram.tick({ ...BURN, sx: Math.max(-7, Math.min(7, -Math.round(wrapDeg(Math.atan2(-x, -z) - r.yaw)))), sy: Math.max(-7, Math.min(7, Math.round((Math.atan2(y, Math.hypot(x, z)) - r.pitch) / DEG))) }); for (const e of ram.drain()) seen.push(e.t); }
  assert.ok(!ram.docked && seen.includes('satellite') && !seen.includes('dock'), `burning at it: ${seen}`);
});
test('the ship and the ring do not jump when the docking begins, goes on, and ends', () => {
  const s = new RudSim({ drop: false, place: 2 }), hands = careful(), at: Vec3 = [0, 0, 0], q: Quat = [0, 0, 0, 1], was: Vec3 = [0, 0, 0], wq: Quat = [0, 0, 0, 1]; let worst = 0, turned = 0, n = 0; earthPose(s as unknown as SimView, 1, was, wq);
  while (!(s.docked && s.phase === 'orbit') && s.time < 30) {
    const g = s.globe!, r = s.rocket, p = toLevel(g, r.pos, g.ring?.at ?? [0, 0, 0]), a = Math.atan2(-(p[0] - r.pos[0]), -(p[2] - r.pos[2])), b = Math.atan2(p[1] - r.pos[1], Math.hypot(p[0] - r.pos[0], p[2] - r.pos[2])), v = r.speed, nose = turn(wq, turn(r.quat, [0, 0, -1]));
    s.tick(s.phase === 'docking' ? hands(s) : { ...IDLE, sx: Math.max(-7, Math.min(7, Math.round(-wrapDeg(a - r.yaw)))), sy: Math.max(-7, Math.min(7, Math.round((b - r.pitch) / DEG))) }); s.drain(); earthPose(s as unknown as SimView, 1, at, q);
    const d = Math.hypot(at[0] - was[0], at[1] - was[1], at[2] - was[2]); worst = Math.max(worst, d - Math.max(v, s.rocket.speed) * SIM_DT); turned = Math.max(turned, angleOf(nose, turn(q, turn(s.rocket.quat, [0, 0, -1]))) / DEG); for (let k = 0; k < 3; k++) was[k] = at[k]; for (let k = 0; k < 4; k++) wq[k] = q[k]; n++;
  }
  assert.ok(s.docked && n > 100); assert.ok(worst < 0.8, `a jump of ${worst.toFixed(2)} m`); assert.ok(turned < 1.6, `the nose jumps by ${turned.toFixed(2)} degrees`);
});
test('down into the town with eighty metres of ring on the nose: the ring gets there first', () => {
  const { s } = dock(0, 0, careful()); const e = until(s, 'impact', (q) => ({ ...IDLE, burn: q.phase === 'orbit' && q.time > 9 }), 60); assert.ok(e, 'an impact'); assert.ok(PLACES.some((p) => p.n === s.place)); assert.ok(e.pos[1] < 340); assert.ok(s.docked); let ring = 0; for (let k = 0; k < 120; k++) s.tick(IDLE); for (const b of s.bodies) if (b.kind === 'ring') ring++; assert.ok(ring > 0, 'and it is still there in the wreckage'); s.free();
});
test('towards the Moon: ten tanks needed; with them, one and a half seconds', () => {
  const to = (s: RudSim): InputFrame => { const g = s.globe!, r = s.rocket, m = turnBack(g.frame, s.space.moon), x = -wrapDeg(Math.atan2(-m[0], -m[2]) - r.yaw), y = Math.asin(m[1]) / DEG - r.pitch / DEG; return { sx: Math.max(-7, Math.min(7, Math.round(x))), sy: Math.max(-7, Math.min(7, Math.round(y))), burn: Math.hypot(x, y) < 8, boom: false }; };
  const a = new RudSim({ drop: false, place: 2 }); assert.ok(until(a, 'tliDenied', to, 8), 'no'); let again = 0; for (let k = 0; k < 240; k++) { a.tick(to(a)); for (const e of a.drain()) if (e.t === 'tliDenied') again++; } assert.equal(again, 0, 'once is enough'); assert.equal(a.phase, 'orbit');
  const { s } = dock(0, 0, careful()); while (s.phase === 'docking') s.tick(IDLE); const t = s.time; let turning = 0; while (s.phase === 'orbit' && s.time < 40) { const i = to(s); if (!i.burn) turning = s.time; s.tick(i); } assert.equal(s.world, 'moon'); near(s.time - turning, 1.5, 0.4, 'seconds of burning'); assert.ok(s.time - t < 8, 'and not much longer to turn round');
});
test('over the Moon: the nose leans as far as the stick, the corridor holds, and a person keeps clear of the ground', () => {
  const s = new RudSim({ drop: false, place: 2 }); s.docked = true; s.toTheMoon(); while (s.phaseTime < LUNAR.TRANSFER + 0.1) s.tick(IDLE); const r = s.rocket, x0 = r.pos[0]; for (let k = 0; k < 90; k++) s.tick({ ...IDLE, sx: 7, sy: 2 }); assert.ok(r.yaw < -0.15 && r.vel[0] > 140, `sideways at ${r.vel[0].toFixed(0)}`); assert.ok(r.pos[0] > x0 + 120); const q = turn(r.quat, [0, 0, -1]), l = Math.hypot(...r.vel); for (let k = 0; k < 3; k++) near(r.vel[k] / l, q[k], 1e-9, 'nose and course');
  for (let k = 0; k < 30; k++) s.tick({ ...IDLE, sy: 1 }); assert.ok(Math.abs(r.yaw) < 0.05, 'and comes back'); for (let k = 0; k < 90 && s.phase === 'lunar'; k++) s.tick({ ...IDLE, sx: 7, sy: 4 }); assert.ok(r.pos[0] <= LUNAR.HALF_W);
});

// ───────────── what else can happen on the way down ─────────────
test('flat and fast over water it skips, three times at most', () => {
  const s = over(2, -900, 60, 750, Math.PI, -8 * DEG, 420); let splash = 0; while (s.sinceImpact < 0 && s.time < 40) { s.tick(IDLE); for (const e of s.drain()) if (e.t === 'splash') splash++; } assert.ok(splash >= 3 && splash <= 4, `${splash} splashes`); assert.ok(s.time < 16); s.free();
  const d = over(2, -900, 200, 750, Math.PI, -40 * DEG, 420); let wet = ''; while (!wet && d.time < 20) { d.tick(IDLE); for (const e of d.drain()) if (e.t === 'impact') wet = e.surface; } assert.equal(wet, 'water', 'steeply it does not'); d.free();
  const late = (pull: boolean): string => { const p = over(2, -900, 40, 750, Math.PI, -30 * DEG, 420); let what = ''; while (!what && p.time < 20) { p.tick({ ...IDLE, sy: pull ? 7 : 0 }); for (const e of p.drain()) if (e.t === 'impact') what ||= e.surface; else if (e.t === 'splash') what ||= 'skips'; } p.free(); return what; }; assert.equal(late(true), 'skips', 'pulled up a little late'); assert.equal(late(false), 'water', 'not pulled up at all');
});
test('whatever flies about down there can be hit', () => {
  let tried = 0; for (const { n } of PLACES) { const L = layoutOf(n); for (const v of L.visitors.slice(0, 3)) {
    const s = over(n, 0, 900, 0, 0, 0), t = s.time + 1, p = visitorAt(v, t, [0, 0, 0]); if (p[1] < 60) { s.free(); continue; } const f = flightOf(s), r = s.rocket; r.pos[0] = r.prev[0] = p[0]; r.pos[1] = r.prev[1] = p[1] + 100; r.pos[2] = r.prev[2] = p[2] + 300; f.pitch = -Math.atan2(100, 300); f.yaw = 0; for (let k = 0; k < 300 && s.sinceImpact < 0 && !s.visitorHit[v.id]; k++) { const q = visitorAt(v, s.time + SIM_DT, [0, 0, 0]), d = [q[0] - r.pos[0], q[1] - r.pos[1], q[2] - r.pos[2]]; f.yaw = Math.atan2(-d[0], -d[2]); f.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); f.speed = 420; s.tick(IDLE); } assert.equal(s.visitorHit[v.id], 1, `${v.type} in ${n}`); tried++; s.free();
  } for (const a of L.airborne.slice(0, 3)) { const s = over(n, a.x, a.y + 25, a.z + 60, 0, -Math.atan2(25, 60)); for (let k = 0; k < 80 && s.sinceImpact < 0; k++) s.tick(IDLE); assert.equal(s.airborneHit[a.id], 1, `${a.type} in ${n}`); tried++; s.free(); } } assert.ok(tried > 0);
});

// ───────────── the same again ─────────────
test('three times the same keys: three times the same flight, bit for bit', () => {
  const run = () => { const s = new RudSim({ drop: false, place: 2 }), him = new Pilot(s, 9), way = to(1, 33.797, -118.21), marks: number[] = []; while (s.sinceImpact < 240 && s.time < 60) { him.tick(way); s.drain(); if (s.step % 120 === 0) marks.push(s.hash()); } marks.push(s.hash()); s.free(); return marks.join(); }; const a = run(); assert.ok(a.split(',').length > 5); assert.equal(run(), a); assert.equal(run(), a);
});
test('the rare endings are rare, not impossible: somebody who knows what he is doing gets there within fifteen attempts', () => {
  for (const c of ['silo', 'moon'] as const) { const q = quests[c], g = new Rng(3), at = q.dials.map((d) => d.at); let n = 0, cause = ''; while (n++ < 15 && !cause) { const { sim } = attempt(q, q.bot(n > 1 ? mutate(q, g, at, 0.8) : at)); cause = sim.doom?.cause ?? ''; sim.free(); } assert.equal(cause, c, `${n - 1} attempts`); }
});
test('a step on the globe costs a few microseconds and makes no new arrays', () => {
  const s = new RudSim({ drop: false, place: 2 }), g = orbitOf(s); (g as unknown as { places: readonly Spot[] }).places = SEVEN; g.put([0, -0.6, 0.8], [1, 0, 0]); const parts = [g.at, g.up, g.ahead, g.frame, g.ring, g.ring!.quat]; for (let k = 0; k < 2_000; k++) s.tick({ ...IDLE, sx: 1 }); s.drain();
  const t = process.hrtime.bigint(); for (let k = 0; k < 6_000; k++) s.tick({ ...IDLE, sx: 1 }); const us = Number(process.hrtime.bigint() - t) / 6e6; assert.equal(s.phase, 'orbit'); assert.ok(us < 250, `${us.toFixed(1)} microseconds`); assert.deepEqual([g.at, g.up, g.ahead, g.frame, g.ring, g.ring!.quat].map((p, k) => p === parts[k]), parts.map(() => true));
});
