/** The way there: globe, change of units, dive, docking, Moon. Everything a player's hand can feel is a number in here. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DIVE, GLOBE, INPUT_EVERY, SIM_DT, STACK } from '../src/config.ts';
import { Flight } from '../src/sim/flight.ts';
import { angleOf, arrival, ballOf, bearingOf, cityToBall, cross3, dot3, earthPose, frameOf, latLonOf, toBall, toLevel, turn, turnBack, unit3, type Origin } from '../src/sim/globe.ts';
import type { Host, SampledInput, Spot } from '../src/sim/orbit.ts';
import { satelliteAt } from '../src/sim/orbital.ts';
import { PLACES, spaceLayout as provisional } from '../src/sim/places/index.ts';
import { spaceLayout } from '../src/sim/places/space.ts';
import { Rng } from '../src/sim/rng.ts';
import { initPhysics, RudSim } from '../src/sim/sim.ts';
import type { InputFrame, Quat, SimEvent, SpaceLayout, Start, Vec3 } from '../src/types.ts';

await initPhysics(); Object.assign(provisional(), spaceLayout());
const DEG = Math.PI / 180, IDLE: SampledInput = { sx: 0, sy: 0, burn: false, boom: false }, BURN = { ...IDLE, burn: true };
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(3)}, expected ${b} +- ${by}`);
const wrap = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

/** All seven, whether they are built already or not. */
const SEVEN: readonly Spot[] = [[1, 33.797, -118.21, 0], [2, 40.723, -74, 29], [3, 32.7, -117.185, 0], [4, 37.25, -115.8, 0], [5, 46.265, 6.07, 0], [6, 48.862, 2.32, 0], [7, 35.65, 139.78, 0]].map(([n, lat, lon, turn]) => ({ n, lat, lon, turn, squeeze: 8 }));
/** Just enough of a simulation to fly the globe: nothing up there, no city below, unless the test puts it there. */
class Stand {
  step = 0; time = 0; phase = 'orbit'; phaseTime = 0; docked = false; fuelMax = 1; tli = 0; events: SimEvent[] = []; arrived: [number, Vec3, Vec3, number] | null = null; moon = false;
  rocket = { pos: [0, 0, 0] as Vec3, prev: [0, 0, 0] as Vec3, vel: [0, 0, 0] as Vec3, quat: [0, 0, 0, 1] as Quat, prevQuat: [0, 0, 0, 1] as Quat, yaw: 0, pitch: 0, roll: 0, speed: 0, mach: 0, fuel: 1, burning: false, heat: 0, altKm: 0, wrecked: false, live: false };
  stats = { topSpeed: 0 }; satelliteHit: Uint8Array; spaceTaken: Uint8Array; pickupTaken = new Uint8Array(0); airborneHit = new Uint8Array(0); visitorHit = new Uint8Array(0);
  layout = { def: PLACES[0], pickups: [], airborne: [], visitors: [], grid: { x0: 0, z0: 0, cols: 0, rows: 0, pitch: 96, road: 20 }, bounds: { x0: -8e5, x1: 8e5, y0: 0, y1: 100, z0: -8e5, z1: 8e5 } };
  debris = { begin() {}, approach() {} }; destruct = { cellAt: () => -1 }; phys = { vehicleAt: () => false }; st = { top: 0 }; land = { wet: () => false, height: () => 0, out: () => false, streets: () => false }; hit = ''; wreck = { impact: (kind: string) => { this.hit = kind; } };
  flight: Flight;
  constructor(readonly start: Start = { drop: false, place: 2 }, places: readonly Spot[] = SEVEN, readonly space: SpaceLayout = { ...spaceLayout(), satellites: [], pickups: [], moon: [0, -1, 0] }) { this.satelliteHit = new Uint8Array(space.satellites.length); this.spaceTaken = new Uint8Array(space.pickups.length); this.flight = new Flight(this as unknown as Host, places); }
  emit(e: SimEvent) { this.events.push(e); } setPhase(p: string) { this.phase = p; this.phaseTime = 0; this.emit({ t: 'phase', phase: p } as SimEvent); }
  collect(p: { id: number }) { this.spaceTaken[p.id] = 1; } satelliteDown(i: number) { this.satelliteHit[i] = 1; } airborneDown() {} visitorDown() {} toTheMoon() { this.moon = true; this.setPhase('lunar'); }
  arrive(place: number, from: Vec3, to: Vec3, yaw: number) { this.arrived = [place, from, to, yaw]; this.setPhase('entry'); }
  get globe() { return this.flight.globe!; }
  tick(i: SampledInput) { this.step++; this.time = this.step * SIM_DT; this.phaseTime += SIM_DT; this.flight.step(i); }
  run(i: SampledInput, seconds: number) { for (let k = Math.round(seconds / SIM_DT); k > 0; k--) this.tick(i); return this; }
}

// ───────────── geometry ─────────────
test('level frame and ball space agree, wherever you stand and look', () => {
  const rng = new Rng(7), r = () => rng.range(-1, 1);
  for (let k = 0; k < 400; k++) {
    const u = unit3([r(), r(), r()]), s = unit3(cross3(u, [r(), r(), r()])), q = frameOf(u, s), y = turn(q, [0, 1, 0]), z = turn(q, [0, 0, -1]), g = { frame: q }, pos: Vec3 = [r() * 9e4, 2_000, r() * 9e4], p: Vec3 = [r() * 1e4, r() * 1e4, r() * 1e4];
    for (let j = 0; j < 3; j++) { near(y[j], u[j], 1e-12, 'up'); near(z[j], s[j], 1e-12, 'ahead'); near(toBall(g, pos, toLevel(g, pos, p))[j], p[j], 1e-6, 'there and back'); near(turnBack(q, turn(q, p))[j], p[j], 1e-8, 'turn and back'); }
  }
});
test('arrival: 40 random points and headings keep distance, direction, heading and height angle; and the way back is exact', () => {
  const rng = new Rng(11);
  for (let k = 0; k < 40; k++) {
    const o: Origin = { lat: rng.range(-70, 80), lon: rng.range(-180, 180), turn: rng.range(-180, 180) }, a = rng.range(0.05, 8) * DEG, b = rng.range(0, 2 * Math.PI), h = rng.range(0, 2 * Math.PI), pitch = rng.range(-80, -5) * DEG;
    // stand at the place looking along its -Z, walk `a` in direction b (clockwise), then turn to heading h
    const c = ballOf(o.lat, o.lon), north = unit3([-c[0] * c[1], 1 - c[1] * c[1], -c[2] * c[1]]), east = cross3(north, c), axis = (w: number): Vec3 => [0, 1, 2].map((q) => north[q] * Math.cos(w) + east[q] * Math.sin(w)) as Vec3, t = axis(b + o.turn * DEG);
    const up = [0, 1, 2].map((q) => c[q] * Math.cos(a) + t[q] * Math.sin(a)) as Vec3, on = [0, 1, 2].map((q) => t[q] * Math.cos(a) - c[q] * Math.sin(a)) as Vec3, right = cross3(on, up), ahead = [0, 1, 2].map((q) => on[q] * Math.cos(h) + right[q] * Math.sin(h)) as Vec3;
    const p = arrival(up, ahead, o); near(Math.hypot(p.x, p.z), a * GLOBE.R, 0.01, 'distance'); near(wrap(Math.atan2(p.x, -p.z) - b) / DEG, 0, 0.01, 'direction'); near(wrap(-p.yaw - (b + h)) / DEG, 0, 0.01, 'heading');
    // what the eye checks: angle between the nose and the place, before (on the ball) and after (on the flat map, straight distance)
    const at: Vec3 = [0, 0, 0], f: Quat = [0, 0, 0, 1]; cityToBall(o, p.x, 900, p.z, GLOBE.REAL, at, f); for (let q = 0; q < 3; q++) near(at[q], up[q] * (GLOBE.R + 900), 0.01, 'way back');
    const nose = turn(f, [-Math.sin(p.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(p.yaw) * Math.cos(pitch)]), was = [0, 1, 2].map((q) => ahead[q] * Math.cos(pitch) + up[q] * Math.sin(pitch)) as Vec3; near(angleOf(nose, was) / DEG, 0, 0.01, 'nose');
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
function diving(speed: number): Stand { const s = new Stand(); s.run(IDLE, 0.1); const g = s.globe; g.pitch = -0.3; g.height = 899; s.tick(IDLE); assert.ok(s.arrived); s.flight.speed = speed; s.flight.pitch = 0; s.rocket.pos[1] = 1_200; return s; }
test('how long until the view has turned 5 degrees and the heading 30 and 90, at each speed', () => {
  const want: [string, number, number, number, number][] = [['dive', 330, 0.30, 0.67, 1.67], ['dive', 1_100, 0.48, 1.53, 4.28], ['globe', 900, 0.28, 0.60, 1.45]];
  for (const [where, v, a, b, c] of want) {
    const s = where === 'dive' ? diving(v) : new Stand(), f = s.flight, hold = () => { if (where === 'dive') f.speed = v; }; const [x, y, z] = hand(s, () => (where === 'dive' ? f.yaw : s.globe.yaw), (i) => { hold(); s.tick(i); });
    near(x, a, 0.04, `${where} ${v}: view 5`); near(y, b, 0.06, `${where} ${v}: heading 30`); near(z, c, 0.12, `${where} ${v}: heading 90`);
  }
  const s = diving(330), y0 = s.flight.yaw; for (let k = 0; k < INPUT_EVERY; k++) s.tick({ ...IDLE, sx: 2 }); s.run(IDLE, 0.25); near(Math.abs(s.flight.yaw - y0) / DEG, 0.38, 0.12, 'one tap of 50 ms');
});
test('the ship goes exactly where the nose points, and lets go when you let go', () => {
  const s = diving(330); s.run({ ...IDLE, sx: 7, sy: 3 }, 0.8); const v = s.rocket.vel, q = turn(s.rocket.quat, [0, 0, -1]), l = Math.hypot(...v); for (let k = 0; k < 3; k++) near(v[k] / l, q[k], 1e-9, 'nose and course');
  s.run(IDLE, 0.25); const y = s.flight.yaw, p = s.flight.pitch; s.run(IDLE, 1); near((s.flight.yaw - y) / DEG, 0, 0.35, 'turns on after letting go'); near((s.flight.pitch - p) / DEG, 0, 0.35, 'pitches on after letting go');
});
