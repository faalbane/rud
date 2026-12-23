/**
 * The globe stage: free flight around the whole Earth. No rails and no latitudes in the state, only a unit vector up, a level frame that is carried along without twisting, a heading, a height; so there is nothing special about the poles.
 * The ship goes where the nose points. What helps comes in only when nobody touches the stick: level off, turn towards the place you point at, and go down when it is time.
 */
import { DOCK, GLOBE, SHIP, SIM_DT, STACK, STEER } from '../config.ts';
import type { GlobeView, Phase, PickupDef, PlaceDef, PlaceLayout, Quat, RocketState, RunStats, SatelliteDef, SimEvent, SpaceLayout, Start, Vec3 } from '../types.ts';
import { dasin, datan2, dcos, dsin, clamp, lerp, PI, quatYPR, smooth, TAU } from './dmath.ts';
import { Docking, touchesRing } from './dock.ts';
import { angleOf, ballOf, bearingOf, dot3, frameInto, reachOf, sightDown, toLevel, turnBackInto, turnInto, unit3 } from './globe.ts';
import { DEG, ease, Helm } from './helm.ts';
import { satelliteAt } from './orbital.ts';
import { segDist2 } from './vec.ts';

/** What the flight asks of the simulation around it: RudSim, or the stand-in of the tests. */
export interface Host {
  readonly rocket: RocketState; readonly stats: RunStats; readonly start: Start; readonly space: SpaceLayout; readonly layout: PlaceLayout;
  readonly step: number; readonly time: number; readonly phase: Phase; readonly phaseTime: number;
  docked: boolean; fuelMax: number; tli: number;
  readonly satelliteHit: Uint8Array; readonly spaceTaken: Uint8Array; readonly pickupTaken: Uint8Array; readonly airborneHit: Uint8Array; readonly visitorHit: Uint8Array;
  emit(e: SimEvent): void; setPhase(p: Phase): void; collect(p: PickupDef): void;
  /** x, y, z in the space rocket.pos is in at the moment. */
  satelliteDown(i: number, x: number, y: number, z: number): void; airborneDown(i: number): void; visitorDown(i: number, x: number, y: number, z: number): void; boomTrail(x: number, y: number, z: number, mach: number, delay: number): void;
  /** Down from the globe: build the city of `place`, phase 'entry', event 'arrive'. */
  arrive(place: number, from: Vec3, to: Vec3, yaw: number, turn: Quat): void; toTheMoon(): void;
  readonly debris: { begin(): void; approach(): void }; readonly destruct: { cellAt(x: number, y: number, z: number, r: number): number }; readonly phys: { vehicleAt(x: number, y: number, z: number, r: number): boolean };
  readonly st: { readonly top: number }; readonly land: { wet(x: number, z: number): boolean; height(x: number, z: number): number; out(x: number, z: number): boolean; streets(x: number, z: number): boolean };
  readonly wreck: { impact(kind: 'building' | 'ground' | 'water' | 'vehicle' | 'hill', x: number, y: number, z: number, cell: number): void };
}
export interface SampledInput { sx: number; sy: number; burn: boolean; boom: boolean }
export type Spot = Pick<PlaceDef, 'n' | 'lat' | 'lon' | 'turn' | 'squeeze'>;
type Lock = { place: number; angle: number; bearing: number; eta: number; reach: boolean };

const R = GLOBE.R, HALF = SHIP.LENGTH / 2;
/** A dive towards a place comes in along a line that rises this much from it: the line the two signs over every town hang on (places/generate.ts), all the way from up here to the street. LINE: what comes of it, and where a drop-in begins. */
const GLIDE = 39.5 * DEG, LINE = 38 * DEG;
/** Close enough to a place to wave it off: a little before the nose goes down by itself. */
const WAVE = 32 * DEG;
/** Steeper down than this is on purpose: the nose stays there, and the path is a straight line through what it points at. */
const WANTED = 18 * DEG;
/** How fast the nose goes down by itself, and levels off by itself at most, rad/s. */
const NOD = 40 * DEG, LEVEL = 16 * DEG;
/** Seconds it takes until it does. */
const NOD_LAG = 0.4;
/** Seconds of burning at the Moon that commit you to it, and how close to it the nose has to be. */
const TLI = 1.5, MOON_CONE = 11 * DEG;
/** Within this of the nose the ring ship and the Moon pull it a little, like a place does. */
const NEAR_NOSE = 6 * DEG;
/** Nose up by more than this is a wish; without it (or the ring ship) nobody is pulled towards the Moon in passing. */
const MEANT = 8 * DEG;
/** Where the nose goes by itself after so many seconds without fuel. */
const droop = (t: number): number => GLOBE.FALL_NOSE * DEG * smooth(0, 17, t);
/** And as far as it can be pulled up then: less and less. */
const highest = (t: number): number => Math.max(GLOBE.FALL_NOSE, 85 - 76 * Math.min(1, t / 1.5) - 2.2 * t) * DEG;
const GAIN = ease(2.5), DRAG = ease(0.6), PICK_UP = ease(0.8), LIMIT = ease(3);
/** The last degrees before the nose cannot go any further, rad. */
const SOFT_STOP = 10 * DEG;
/** A place this far off the nose has been flown past, rad. */
const BEHIND = 80 * DEG;
/** Degrees of advantage for the place that is locked already, for the one chosen in the menu, for nearer ones, and against one that has been waved off. */
const LOYAL = 1.5, CHOSEN = 4, FAR = 0.05, WAVED = 25;

export class Orbit implements GlobeView {
  readonly at: Vec3 = [0, 0, 0]; readonly atPrev: Vec3 = [0, 0, 0]; readonly frame: Quat = [0, 0, 0, 1]; readonly framePrev: Quat = [0, 0, 0, 1];
  readonly up: Vec3; readonly ahead: Vec3 = [0, 0, 1]; height: number = GLOBE.START[2]; lat = 0; lon = 0; falling = false; lock: Lock | null = null;
  /** The ring ship in ball space, port along its +Z; null once it is gone or on the nose. */
  ring: { at: Vec3; quat: Quat } | null = null;
  dock: Docking | null = null;
  readonly helm = new Helm(); yaw = 0; pitch = 0; speed: number = GLOBE.SPEED;
  /** The dive has begun by itself, towards this place. */ nodding = 0;
  /** -Z of the level frame in ball space. */
  private readonly n: Vec3; private readonly own: Lock = { place: 0, angle: 0, bearing: 0, eta: 0, reach: false };
  private fell = 0; private sink = 0; private wobble = 0; private kick = 0; private waved = 0; private nay = false; private chosen: number; private begged = 0; private readonly ringId: number; private passed = false; /** Satellite right in front of the nose, -1 = none. */ private prey = -1; /** Seconds for which it still pulls. */ private hunt = 0; private rangeAt = -1; private rangeWas = 0;

  constructor(private sim: Host, readonly places: readonly Spot[]) {
    const s = sim.start, to = places.find((p) => p.n === s.place) ?? places[0], from = ballOf(GLOBE.START[0], GLOBE.START[1]), c = ballOf(to.lat, to.lon), g = dot3(from, c), t = unit3([c[0] - from[0] * g, c[1] - from[1] * g, c[2] - from[2] * g]);
    this.chosen = to.n; this.up = from; this.n = t;
    if (s.drop) { // in the middle of the fall, on the line from the launch, nose on the place
      const D = GLOBE.DROP; this.height = D.HEIGHT * to.squeeze / GLOBE.REAL; const short = reachOf(this.height, LINE), a = angleOf(from, c) - short, ca = dcos(a), sa = dsin(a); for (let k = 0; k < 3; k++) { const u = from[k], v = t[k]; from[k] = u * ca + v * sa; t[k] = v * ca - u * sa; }
      this.pitch = -sightDown(this.height, short); this.speed = GLOBE.SPEED * 1.15; sim.rocket.fuel = D.FUEL;
    }
    const { rocket: r, space } = sim; r.pos[0] = r.pos[2] = 0; r.pos[1] = this.height; this.write(); this.remember();
    this.ringId = space.satellites.findIndex((q) => q.ring); if (this.ringId >= 0) { const q = space.satellites[this.ringId], p: Vec3 = [q.x, q.y, q.z], face: Vec3 = [p[0] - this.at[0], p[1] - this.at[1], p[2] - this.at[2]]; this.ring = { at: p, quat: facing(face, p) }; }
    this.find(true);
  }
  /** Puts the ship somewhere else, level, on course along `ahead`: for tests, films and dev pages, never in a run that counts. */
  put(up: Vec3, ahead: Vec3, height = this.height): void {
    const u = unit3(up), k = dot3(ahead, u), t = unit3([ahead[0] - u[0] * k, ahead[1] - u[1] * k, ahead[2] - u[2] * k]); for (let q = 0; q < 3; q++) { this.up[q] = u[q]; this.n[q] = t[q]; }
    this.yaw = this.pitch = 0; this.height = this.sim.rocket.pos[1] = height; this.helm.still(); this.lock = null; this.chosen = this.waved = this.nodding = 0; this.write(); this.remember(); this.find(true);
  }
  /** Deep enough: the rest is a matter for the city. */
  get down(): boolean { return this.height < GLOBE.ENTRY && !this.dock; }
  /** How much it still shakes from what it hit. */
  get shaken(): number { return this.wobble; }

  /** One step of phase 'orbit' or 'docking'. */
  step(i: SampledInput): void {
    this.remember(); if (this.dock) { this.docking(i); return; }
    this.engine(i); this.steer(i); this.move(); this.write(); this.find(false); this.sweep(); if (!this.dock) this.moon();
  }
  private remember(): void {
    const r = this.sim.rocket; for (let k = 0; k < 3; k++) { r.prev[k] = r.pos[k]; this.atPrev[k] = this.at[k]; } for (let k = 0; k < 4; k++) { r.prevQuat[k] = r.quat[k]; this.framePrev[k] = this.frame[k]; }
  }

  // ───────────── engine, tank, fall ─────────────
  private engine(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, patience = sim.docked ? GLOBE.PATIENCE_STACK : GLOBE.PATIENCE; r.burning = i.burn && r.fuel > 0;
    r.fuel = Math.max(0, r.fuel - SIM_DT * ((r.burning ? 1 / GLOBE.BURN_TIME : 0) + (sim.time > patience ? sim.fuelMax / GLOBE.LEAK : 0)));
    const dry = r.fuel <= 0; if (dry && !this.falling) sim.emit({ t: 'dry' }); this.falling = dry;
    if (dry) { this.fell += SIM_DT; this.sink += GLOBE.FALL * SIM_DT; } else { this.fell = 0; this.sink *= 0.97; } // caught by a full tank
    const v = this.speed, want = GLOBE.SPEED + 45 * this.fell;
    this.speed += (r.burning ? Math.min(GLOBE.ACCEL * SIM_DT, (GLOBE.BURN_SPEED - v) * GAIN) : (want - v) * (v > want ? DRAG : PICK_UP)) - GLOBE.PULL * dsin(this.pitch) * SIM_DT;
  }

  // ───────────── steering ─────────────
  private steer(i: SampledInput): void {
    const sim = this.sim, h = this.helm; h.step(i.sx, i.sy, this.speed, sim.docked ? STEER.GLOBE_STACK : STEER.GLOBE); this.assist(i);
    const c = dcos(this.pitch); this.yaw -= (h.turn + h.helpX) * SIM_DT / Math.max(0.35, c) + this.kick * SIM_DT; this.kick *= 0.94;
    // a dive goes straight through space, everything flatter keeps its angle to the ground
    const straight = this.straight(this.pitch, this.speed * c, this.height), low = -GLOBE.NOSE * DEG, room = clamp((GLOBE.CEILING - this.height) * 0.9 / this.speed, 0, 1); let top = Math.min(-low, dasin(room));
    if (this.falling) top = Math.min(top, highest(this.fell));
    let p = this.pitch, rise = h.climb + h.helpY; rise *= clamp((rise > 0 ? top - p : p - low) / SOFT_STOP, 0, 1); p += (rise + straight) * SIM_DT; if (p > top) p += (top - p) * LIMIT;
    this.pitch = p;
  }
  /** What a steep nose gains on the horizon by going straight on over a ball, rad/s. */
  private straight(pitch: number, along: number, height: number): number { return smooth(WANTED * 0.6, WANTED, -pitch) * along / (R + height); }
  /** Where the nose would like to go if it were left alone. */
  private assist(i: SampledInput): void {
    const { sim, lock, helm: h } = this; let x = 0, y = 0; const strong = STEER.MAGNET * DEG; this.nodding = 0; this.hunt = i.sx || i.sy ? HUNT : Math.max(0, this.hunt - SIM_DT);
    const level = this.falling ? droop(this.fell) : 0, eager = this.pitch < -WANTED && !(this.falling && this.pitch > GLOBE.FALL_NOSE * DEG);
    if (!eager) y = clamp((level - this.pitch) * 1.2, -LEVEL, LEVEL);
    if (this.ring && !sim.docked && !this.passed && this.sees(this.ring.at, false) < NEAR_NOSE && !(lock && Math.abs(lock.bearing) < Math.abs(EX))) { x = clamp(EX * 1.6, -strong, strong); y = clamp(EY * 1.6, -strong, strong); }
    else if (this.prey >= 0 && this.hunt > 0 && !this.window(lock ? lock.angle * DEG : 9)) { satelliteAt(sim.space.satellites[this.prey], sim.time, P); this.sees(P, false); x = clamp(EX * 5, -strong, strong); y = clamp(EY * 5, -strong, strong); }
    else if (!this.falling && (sim.docked || this.pitch > MEANT) && this.sees(sim.space.moon, true) < NEAR_NOSE) { x = clamp(EX * 1.6, -strong, strong); y = clamp(EY * 1.6, -strong, strong); }
    else if (lock) {
      const c = this.spot(lock.place)!; x = clamp(lock.bearing * 1.6, -strong, strong) * Math.min(1, lock.angle / 4);
      if (i.sy <= 0) this.nay = false; else if (!this.nay && this.window(lock.angle * DEG, WAVE)) { this.nay = true; this.waved = lock.place; } // not here; but one pull waves off one place, or its neighbour would go with it
      if (this.window(lock.angle * DEG)) {
        if (this.waved !== lock.place) { this.nodding = lock.place; this.sees(c, false, R); x = clamp(EX * 2, -2 * strong, 2 * strong) * dcos(this.pitch); y = clamp(EY * 3.2, -NOD, NOD); }
      } else if (eager) { const off = this.sees(c, false, R); if (off < GLOBE.LOCK * DEG) { x = clamp(EX * 1.6, -strong, strong) * dcos(this.pitch); y = clamp(EY * 1.6, -strong, strong); } }
      if (i.sy < 0 && this.waved === lock.place) this.waved = 0;
    }
    h.help(x, y);
  }
  /** Close enough to a place `a` rad away for a straight dive to end in it, counting the way it takes to get the nose down; and not above it yet. */
  private window(a: number, glide = GLIDE): boolean {
    const down = sightDown(this.height, a), bend = Math.max(0, down + this.pitch), rate = Math.min(NOD, Helm.top(this.sim.docked ? STEER.GLOBE_STACK : STEER.GLOBE, this.speed) * 1.25), lead = this.speed * (dsin(bend / 2) / dcos(bend / 2) / rate + NOD_LAG) / (R + this.height);
    return a < reachOf(this.height, glide) + lead && down - a < 76 * DEG;
  }
  /** Angle between the nose and something in ball space (or in a direction, if far); leaves in EX, EY how far to turn right and up. scale: for unit vectors. */
  private sees(p: Vec3, far: boolean, scale = 1): number {
    const o = far ? 0 : 1; V[0] = p[0] * scale - this.at[0] * o; V[1] = p[1] * scale - this.at[1] * o; V[2] = p[2] * scale - this.at[2] * o; turnBackInto(this.frame, V, V);
    const l = Math.sqrt(V[0] * V[0] + V[2] * V[2]), c = dcos(this.pitch), d = (-(V[0] * dsin(this.yaw) + V[2] * dcos(this.yaw)) * c + V[1] * dsin(this.pitch)) / Math.sqrt(l * l + V[1] * V[1]);
    EX = wrap(this.yaw - datan2(-V[0], -V[2])); EY = datan2(V[1], l) - this.pitch; return PI / 2 - dasin(d);
  }

  // ───────────── moving ─────────────
  /** Along the great circle ahead, carrying the level frame with it. */
  private move(): void {
    const { rocket: r } = this.sim, v = this.speed * dcos(this.pitch) * SIM_DT, cy = dcos(this.yaw), sy = dsin(this.yaw); this.slide(-sy * v, -cy * v);
    this.height = Math.min(GLOBE.CEILING, this.height + (this.speed * dsin(this.pitch) - this.sink) * SIM_DT); r.pos[1] = this.height;
  }
  /** Moves the ship x, z metres (at its own height) in the level frame. */
  private slide(x: number, z: number): void {
    const { up: u, n } = this, l = Math.sqrt(x * x + z * z), p = this.sim.rocket.pos; p[0] += x; p[2] += z; if (l < 1e-12) return;
    const s = x / l, c = -z / l, a = l / (R + this.height), ca = dcos(a), sa = dsin(a), rx = n[1] * u[2] - n[2] * u[1], ry = n[2] * u[0] - n[0] * u[2], rz = n[0] * u[1] - n[1] * u[0]; // right of the frame
    const ax = rx * s + n[0] * c, ay = ry * s + n[1] * c, az = rz * s + n[2] * c, ux = u[0], uy = u[1], uz = u[2]; // the way it goes
    u[0] = ux * ca + ax * sa; u[1] = uy * ca + ay * sa; u[2] = uz * ca + az * sa; const k = 1 / Math.sqrt(dot3(u, u)); u[0] *= k; u[1] *= k; u[2] *= k;
    n[0] += c * (ax * (ca - 1) - ux * sa); n[1] += c * (ay * (ca - 1) - uy * sa); n[2] += c * (az * (ca - 1) - uz * sa); const d = dot3(n, u); n[0] -= u[0] * d; n[1] -= u[1] * d; n[2] -= u[2] * d; const m = 1 / Math.sqrt(dot3(n, n)); n[0] *= m; n[1] *= m; n[2] *= m;
  }
  /** What everybody else reads. */
  private write(): void {
    const { rocket: r, time: t } = this.sim, { up: u, n, ahead: a, at } = this, cy = dcos(this.yaw), sy = dsin(this.yaw), cp = dcos(this.pitch), h = R + this.height;
    frameInto(u, n, this.frame); at[0] = u[0] * h; at[1] = u[1] * h; at[2] = u[2] * h; this.lat = dasin(u[1]) / DEG; this.lon = datan2(u[0], u[2]) / DEG;
    const rx = n[1] * u[2] - n[2] * u[1], ry = n[2] * u[0] - n[0] * u[2], rz = n[0] * u[1] - n[1] * u[0]; a[0] = n[0] * cy - rx * sy; a[1] = n[1] * cy - ry * sy; a[2] = n[2] * cy - rz * sy;
    this.wobble *= 0.965; const w = this.wobble, k = w * dsin(t * 31); r.yaw = this.yaw + k * 0.12; r.pitch = this.pitch + w * dsin(t * 23) * 0.08; r.roll = k * 0.5 - this.helm.bank; quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    r.speed = this.speed; r.vel[0] = -sy * cp * this.speed; r.vel[1] = dsin(this.pitch) * this.speed - this.sink; r.vel[2] = -cy * cp * this.speed;
    r.altKm = this.height * GLOBE.REAL / 1000; r.heat = 0.45 * smooth(GLOBE.ENTRY + 650, GLOBE.ENTRY, this.height); r.mach = 0;
  }

  // ───────────── where to ─────────────
  spot(n: number): Vec3 | null { for (let k = 0; k < this.places.length; k++) if (this.places[k].n === n) return (this.centres[k] ??= ballOf(this.places[k].lat, this.places[k].lon)); return null; }
  private readonly centres: Vec3[] = [];
  /** The place the nose is on: sideways as long as the flight is level, exactly where it points in a dive. The nearer of two in the same direction, and the present one unless another is clearly better; on its way down to a place the ship keeps to it until somebody steers. */
  private find(quiet: boolean): void {
    const was = this.lock ? this.lock.place : 0, dive = smooth(26 * DEG, 40 * DEG, -this.pitch); let best = 1e9, to = 0;
    for (let k = 0; k < this.places.length; k++) {
      const n = this.places[k].n, c = this.spot(n)!, a = angleOf(this.up, c), b = Math.abs(bearingOf(this.up, this.ahead, c)); if (b > PI / 2 && a > 2 * DEG) continue;
      const flat = b * clamp(a / (10 * DEG), 0.2, 1), off = lerp(flat, dive > 0 ? this.sees(c, false, R) : 0, dive) / DEG, mine = n === was ? n === this.nodding && this.helm.idleX > 0.25 ? 40 : LOYAL : 0; if (off - mine > GLOBE.LOCK) continue;
      const s = off - mine + a / DEG * FAR * (1 - dive) + (n === this.waved ? WAVED : 0) - (n === this.chosen ? CHOSEN : 0); if (s < best) { best = s; to = n; }
    }
    if (this.waved && angleOf(this.up, this.spot(this.waved)!) > 40 * DEG) this.waved = 0;
    if (to !== was) { if (was && was === this.chosen) this.chosen = 0; if (!quiet || to) this.sim.emit({ t: 'lock', place: to }); }
    if (!to) { this.lock = null; return; }
    const c = this.spot(to)!, l = this.own, a = angleOf(this.up, c) / DEG; l.place = to; l.angle = a; l.bearing = bearingOf(this.up, this.ahead, c); l.eta = a * DEG * (R + this.height) / Math.max(200, this.speed * dcos(this.pitch)); l.reach = a < this.range + GLOBE.CAPTURE * 0.75; this.lock = l;
  }
  /** Where the ship is about to come down: what it was heading for (from a little further out, if the nose is right on it, or if it went down for that place by itself: then the display has been saying so for seconds), else the nearest place within reach, never one that is behind it, else 0. */
  get landing(): number {
    const l = this.lock, C = GLOBE.CAPTURE, off = l ? this.sees(this.spot(l.place)!, false, R) : BEHIND; if (l && off < BEHIND && (l.angle <= C || (l.angle < C + 3.5 && off < 7 * DEG) || (l.place === this.nodding && l.angle < C + 5.5))) return l.place; let best: number = C * DEG, to = 0;
    for (const p of this.places) { const a = angleOf(this.up, this.spot(p.n)!); if (a <= best && this.sees(this.spot(p.n)!, false, R) < BEHIND) { best = a; to = p.n; } } return to;
  }
  /** How far it goes if the engine burns until the tank is dry and nobody touches anything afterwards, degrees. */
  get range(): number {
    const { sim } = this; if (this.rangeAt === sim.step) return this.rangeWas; this.rangeAt = sim.step; const dt = 0.1; let v = this.speed, h = this.height, w = this.sink, f = this.fell, p = this.pitch, a = 0, burn = sim.rocket.fuel * GLOBE.BURN_TIME;
    if (burn > 0) { const k = Math.min(burn, (GLOBE.BURN_SPEED - v) / 600), q = Math.max(0, k); a += ((v + v + q * 600) / 2 * q + GLOBE.BURN_SPEED * (burn - q)) / (R + h); v = Math.max(v, Math.min(GLOBE.BURN_SPEED, v + burn * 600)); f = w = p = 0; burn = 0; }
    for (let k = 0; k < 900 && h > GLOBE.ENTRY; k++) {
      f += dt; w += GLOBE.FALL * dt; const want = GLOBE.SPEED + 45 * f; v += ((want - v) * (v > want ? 0.6 : 0.8) - GLOBE.PULL * dsin(p)) * dt;
      const c = v * dcos(p); p += (clamp((droop(f) - p) * 1.2, -LEVEL, LEVEL) + this.straight(p, c, h)) * dt; p -= Math.max(0, p - highest(f)) * 0.26; a += c * dt / (R + h); h += (v * dsin(p) - w) * dt;
    }
    return (this.rangeWas = a / DEG);
  }

  // ───────────── what flies up here ─────────────
  /** The ship's own direction in ball space goes into D. */
  private nose(): void { const c = dcos(this.pitch); D[0] = -dsin(this.yaw) * c; D[1] = dsin(this.pitch); D[2] = -dcos(this.yaw) * c; turnInto(this.frame, D, D); }
  private sweep(): void {
    const sim = this.sim, S = sim.space.satellites, a = this.atPrev, b = this.at, wide = sim.docked ? STACK.RADIUS * 0.8 : SHIP.RADIUS + 5; this.nose(); const fx = D[0] * HALF, fy = D[1] * HALF, fz = D[2] * HALF, far = this.speed * AIM_TIME; let best = AIM_CONE; this.prey = -1;
    for (let i = 0; i < S.length; i++) {
      if (sim.satelliteHit[i]) continue; const s = S[i]; if (s.ring) { if (this.ring && !sim.docked) { this.meet(s, i); if (this.dock) return; } continue; }
      satelliteAt(s, sim.time, P); const q = s.r + wide, dx = P[0] - b[0], dy = P[1] - b[1], dz = P[2] - b[2], d2 = dx * dx + dy * dy + dz * dz; if (d2 > (q + 80) * (q + 80)) { if (d2 < far * far) { const along = (dx * D[0] + dy * D[1] + dz * D[2]) / Math.sqrt(d2); if (along > best) { best = along; this.prey = i; } } continue; }
      satelliteAt(s, sim.time - SIM_DT, Q); if (segDist2(0, 0, 0, a[0] - fx - Q[0], a[1] - fy - Q[1], a[2] - fz - Q[2], b[0] + fx - P[0], b[1] + fy - P[1], b[2] + fz - P[2]) > q * q) continue;
      this.rattle(P, Math.min(1, 0.45 + s.r * 0.022) * (sim.docked ? 0.3 : 1)); this.speed *= sim.docked ? 0.98 : 0.93; toLevel(this, sim.rocket.pos, P, P); sim.satelliteDown(i, P[0], P[1], P[2]);
    }
    const L = sim.space.pickups; for (let i = 0; i < L.length; i++) { const p = L[i], q = p.r + SHIP.RADIUS; if (sim.spaceTaken[i] || Math.abs(p.x - b[0]) > q + 60 || Math.abs(p.y - b[1]) > q + 60 || Math.abs(p.z - b[2]) > q + 60) continue; if (segDist2(p.x, p.y, p.z, a[0], a[1], a[2], b[0] + fx, b[1] + fy, b[2] + fz) < q * q) sim.collect(p); }
  }
  /** A hit throws the ship off a little, away from what it hit. */
  private rattle(p: Vec3, much: number): void { this.sees(p, false); this.wobble = much; this.kick = (EX > 0 ? -0.35 : 0.35) * much; }

  /** The ring ship turns its port to whoever comes near. Arrive without burning and roughly nose first, and the docking begins; touch anything else and it is scrap; between the spokes there is nothing but space. */
  private meet(s: SatelliteDef, i: number): void {
    const sim = this.sim, ring = this.ring!, b = this.at, a = this.atPrev, c = ring.at, dx = b[0] - c[0], dy = b[1] - c[1], dz = b[2] - c[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz), g = s.ring!; if (d > 5_000) return;
    V[0] = dx / d; V[1] = dy / d; V[2] = dz / d; if (!this.passed) swing(ring.quat, V, 1.8);
    const off = this.sees(c, false), gap = d - HALF - g.port; if (off > PI / 2 && d > 700) this.passed = false; // came round again
    if (!this.passed && gap < DOCK.REACH && gap > 110 && off < DOCK.CONE * DEG && !sim.rocket.burning && this.speed < DOCK.SPEED) { this.dock = new Docking(s, gap, this.speed, dcos(off), dsin(off), sim.rocket.roll, (sim.step % 63) / 10); this.lay(); this.tell('start'); sim.setPhase('docking'); return; }
    if (gap < 110) this.passed = true;
    // in the ring's own axes: does this step cross its disc, and where?
    V[0] = a[0] - c[0]; V[1] = a[1] - c[1]; V[2] = a[2] - c[2]; turnBackInto(ring.quat, V, V); W[0] = dx + D[0] * HALF; W[1] = dy + D[1] * HALF; W[2] = dz + D[2] * HALF; turnBackInto(ring.quat, W, W);
    if ((V[2] > 0) === (W[2] > 0) || Math.abs(V[2]) > 200) return; const k = V[2] / (V[2] - W[2]), x = V[0] + (W[0] - V[0]) * k, y = V[1] + (W[1] - V[1]) * k;
    if (!touchesRing(s, sim.time, x, y, SHIP.RADIUS + 0.7)) return; this.lose(i);
  }
  private lose(i: number): void { const c = this.ring!.at; this.rattle(c, 1); toLevel(this, this.sim.rocket.pos, c, P); this.ring = null; this.sim.satelliteDown(i, P[0], P[1], P[2]); }

  // ───────────── docking: a flat frame laid through ring and ship ─────────────
  private readonly axis: Vec3 = [0, 0, 1]; private readonly side: Vec3 = [1, 0, 0];
  private lay(): void {
    const c = this.ring!.at, b = this.at, A = this.axis, S = this.side; for (let k = 0; k < 3; k++) A[k] = b[k] - c[k]; const l = 1 / Math.sqrt(dot3(A, A)); for (let k = 0; k < 3; k++) A[k] *= l;
    const q = dot3(D, A); for (let k = 0; k < 3; k++) S[k] = D[k] - A[k] * q; const m = Math.sqrt(dot3(S, S)); if (m > 1e-6) for (let k = 0; k < 3; k++) S[k] /= m; // the way it was drifting off the line
  }
  private docking(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, d = this.dock!, c = this.ring!.at, A = this.axis, S = this.side, port = sim.space.satellites[this.ringId].ring!.port, was = d.state, done = d.step(i, r); swing(this.ring!.quat, A, 3);
    const l = port + HALF + d.distance; for (let k = 0; k < 3; k++) V[k] = c[k] + A[k] * l + S[k] * d.drift - this.at[k]; turnBackInto(this.frame, V, V); const vx = V[0] / SIM_DT, vy = V[1] / SIM_DT, vz = V[2] / SIM_DT; // the step in the level frame
    this.slide(V[0], V[2]); this.height += V[1]; r.pos[1] = this.height; this.speed = d.closing; W[0] = -A[0]; W[1] = -A[1]; W[2] = -A[2]; turnBackInto(this.frame, W, W);
    this.yaw += wrap(datan2(-W[0], -W[2]) - this.yaw) * TURN_IN; this.pitch = clamp(this.pitch + (dasin(W[1]) - this.pitch) * TURN_IN, -GLOBE.NOSE * DEG, GLOBE.NOSE * DEG);
    this.helm.still(); this.sink = 0; this.write(); r.roll = d.roll; quatYPR(this.yaw, this.pitch, r.roll, r.quat); r.vel[0] = vx; r.vel[1] = vy; r.vel[2] = vz; this.track();
    if (d.state !== was) { if (d.state === 'docked') { this.tell('contact'); sim.docked = true; sim.fuelMax = r.fuel = STACK.FUEL; } else { this.tell('failed'); toLevel(this, r.pos, c, P); this.wobble = 1; sim.satelliteDown(this.ringId, P[0], P[1], P[2]); } }
    if (!done) return;
    this.dock = null; this.ring = null; this.passed = true; this.speed = sim.docked ? 40 : 450; this.helm.bank = -wrap(r.roll); sim.setPhase('orbit'); // back under way, with or without company
  }
  private tell(state: 'start' | 'contact' | 'failed'): void { const { at, quat } = this.ring!; W[0] = 0; W[1] = 0; W[2] = this.sim.space.satellites[this.ringId].ring!.port; turnInto(quat, W, W); for (let k = 0; k < 3; k++) W[k] += at[k]; this.sim.emit({ t: 'dock', state, pos: toLevel(this, this.sim.rocket.pos, W) }); }
  private track(): void { const l = this.lock; if (!l) return; const c = this.spot(l.place)!; l.angle = angleOf(this.up, c) / DEG; l.bearing = bearingOf(this.up, this.ahead, c); }

  // ───────────── the other way out ─────────────
  private moon(): void {
    const sim = this.sim, r = sim.rocket, push = r.burning && this.sees(sim.space.moon, true) < MOON_CONE;
    if (push && !sim.docked && this.begged >= 0) { this.begged += SIM_DT; if (this.begged > TLI) { this.begged = -1; sim.emit({ t: 'tliDenied' }); } }
    sim.tli = clamp(sim.tli + (push && sim.docked ? SIM_DT / TLI : -SIM_DT / 0.8), 0, 1); if (sim.tli >= 1) sim.toTheMoon();
  }
}
const TURN_IN = ease(4);
let EX = 0, EY = 0;
/** A satellite this near the nose (cosine of 2.2 degrees), no more than AIM_TIME seconds away, gets the last correction for free, if the hand is off the stick. */
const AIM_CONE = 0.99926, AIM_TIME = 0.9;
/** But only for somebody who has just steered: nobody is flown into a satellite by himself. Seconds. */
const HUNT = 1;
const V: Vec3 = [0, 0, 0], W: Vec3 = [0, 0, 0], D: Vec3 = [0, 0, 0], P: Vec3 = [0, 0, 0], Q: Vec3 = [0, 0, 0];
const wrap = (a: number): number => a - Math.round(a / TAU) * TAU;
/** Attitude whose +Z looks along `z`, with +Y as far up (away from the Earth) as it goes. */
function facing(z: Vec3, up: Vec3): Quat { const n = unit3([-z[0], -z[1], -z[2]]), u = unit3(up), k = dot3(n, u), y: Vec3 = [u[0] - n[0] * k, u[1] - n[1] * k, u[2] - n[2] * k]; return frameInto(dot3(y, y) > 1e-9 ? y : [n[1], n[2], n[0]], n, [0, 0, 0, 1]); }
/** Turns the +Z axis of q towards the unit vector z, `rate` rad/s at most, gently at the end. */
function swing(q: Quat, z: Vec3, rate: number): void {
  W[0] = 0; W[1] = 0; W[2] = 1; turnInto(q, W, W); let ax = W[1] * z[2] - W[2] * z[1], ay = W[2] * z[0] - W[0] * z[2], az = W[0] * z[1] - W[1] * z[0]; const s = Math.sqrt(ax * ax + ay * ay + az * az), a = datan2(s, dot3(W, z)); if (a < 1e-9) return;
  if (s < 1e-9) { ax = W[2]; ay = W[0]; az = W[1]; } const l = 1 / Math.sqrt(ax * ax + ay * ay + az * az), h = Math.min(a * SWING, rate * SIM_DT) / 2, k = dsin(h) * l, w = dcos(h), x = ax * k, y = ay * k, e = az * k, [qx, qy, qz, qw] = q;
  q[0] = w * qx + x * qw + y * qz - e * qy; q[1] = w * qy - x * qz + y * qw + e * qx; q[2] = w * qz + x * qy - y * qx + e * qw; q[3] = w * qw - x * qx - y * qy - e * qz;
  const m = 1 / Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]); for (let j = 0; j < 4; j++) q[j] *= m;
}
const SWING = ease(5);
