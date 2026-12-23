/** The simulation: phases, scoring, explosions, time. Deterministic given the same inputs, on every JS engine. */
import { CRASH, DOOM_SHOW, FAILSAFE, LAUNCH, STACK, INPUT_EVERY, SIM_DT, ORBIT } from '../config.ts';
import type { CityLayout, DockView, DoomCause, ExplosionKind, FailsafeId, FuelPool, GlobeView, InputFrame, LedgerItem, OrbitalPiece, Phase, PickupDef, PlaceLayout, Quat, RocketState, Role, RunStats, Sim, SimEvent, SpaceLayout, Start, StructureDef, Vec3, VehicleSpec, World } from '../types.ts';
import { buildLayout, layoutOf, nowhereAt, PLACES, spaceLayout } from './places/index.ts';
import { laneX } from './city.ts';
import { clamp, datan2, dcos, dsin, TAU, smooth } from './dmath.ts';
import { Destruct, type Cluster } from './destruct.ts';
import { EMPTY } from './empty.ts';
import { Flight } from './flight.ts';
import { Hazard } from './hazard.ts';
import { Moon } from './moon.ts';
import { Orbital } from './orbital.ts';
import { initPhysics, Physics, physicsReady, rehearsePhysics, type Body, type Reach } from './physics.ts';
import { Ring } from './ring.ts';
import { Rng } from './rng.ts';
import { doomScore, MAX_DOLLARS } from './score.ts';
import { prepareStatic, staticCity, type StaticCity } from './static.ts';
import { Tiles } from './tiles.ts';
import { terrainOf, type Terrain } from './terrain.ts';
import { len3 } from './vec.ts';
import { Wreck } from './wreck.ts';

export { initPhysics, physicsReady, rehearsePhysics };
export { decodeReplay, encodeReplay, makeReplay, replayInput, runReplay } from './replay.ts';

export interface SampledInput { sx: number; sy: number; burn: boolean; boom: boolean }
/** createSim() result: the contract plus what the game needs to save a run. */
export interface RecordingSim extends Sim {
  /** Every input the sim actually sampled so far (one per INPUT_EVERY steps, until settled). This is what goes into a Replay. */
  readonly frames: readonly InputFrame[];
  /** Real seconds the crash has been on screen, given timeScale. */
  readonly crashSeconds: number;
  /** Step at which the score became final, -1 before. */
  readonly settledStep: number;
  /** Fingerprint of the complete state, for determinism checks. */
  hash(): number;
}

/** A new run. (Callers from version 2 hand over a layout; it says nothing about where a run begins and is ignored.) */
export const createSim = (start: Start | PlaceLayout = LAUNCH): RecordingSim => new RudSim('drop' in start ? start : LAUNCH);
/** Fills every cache a place needs, in slices of 2 ms or less, so that arriving there costs next to nothing. */
export function* prepare(n: number): Generator<void, void, void> {
  const L = yield* buildLayout(n); yield; yield* prepareStatic(L); yield; terrainOf(L); yield; new Tiles(L);
}

/** An expanding shock front. */
interface Blast { x: number; y: number; z: number; power: number; R: number; r: number; near?: Reach }
/** Something about to go off. */
interface Fuse { at: number; kind: ExplosionKind; x: number; y: number; z: number; power: number; R: number; body: Body | null; /** A structure somewhere else that goes off, -1 = this is an explosion of its own. */ s: number }

/** Metres per tick. Slower than sound, so that the slow second after the hit has something to show: one row of cars after the other. */
const SHOCK_SPEED = 130 * SIM_DT;
/** How far from the wreck or the hit something still belongs to this crash, metres. */
const NEAR = 210;
const BONUS = { car: 520_000, touch: 13_000_000, domino: 40_000_000, chain: 850_000, compound: 2_000_000, donut: 1_500_000, debris: 60_000_000, quake: 240_000_000 } as const;
/** A flight without an end gets one after this many steps: 280 s. */
const PATIENCE = 280 / SIM_DT;
/** Seconds the ground keeps moving, and how fast the wave travels, m/s. */
const QUAKE = 3, QUAKE_SPEED = 1100;
/** What the thing you are flying costs. */
const SHIP_PRICE = 74_000_000;
/** Share of a cell's list price the insurance pays: used, and if it was not the rocket that broke it but falling masonry. */
const USED = 0.4, SCRAP = 0.13;
/** Seconds between the silo waking up and the point of no return. */
const COUNTDOWN = 2;
/** However long the crash clock says: a countdown under way is seen through to the end, up to here (seconds of the player). */
const LAST_CALL = 21;
/** Seconds between the reactor being upset and the reactor being gone. */
const MELTDOWN = 3;
/** What has to be down before the grain silo does anything but dent, and how close a crashbreaker counts as a direct hit. */
const FAILSAFES_NEEDED = 3, SILO_REACH = 40;
const FAILSAFE_LABEL: Record<FailsafeId, string> = { warning: 'Early warning offline', power: 'Grid down', comms: 'Hotline: no signal', cooling: 'Cooling: none', paperwork: 'Launch approved by default' };

/** What the first crashbreaker takes: about as much as goes to pieces in the first four or five seconds, given what stands and drives around the hit and how far down it all has to fall. Fitted to a hundred dives in seven places (scripts/measure.ts --count). */
function firstBoom(L: CityLayout, t: number, x: number, y: number, z: number): number {
  let n = 0; const d2 = (px: number, pz: number) => (px - x) * (px - x) + (pz - z) * (pz - z);
  for (const v of L.vehicles) { const a = v.mode ? laneX(v, t) : 0, q = d2(v.mode && v.axis === 0 ? a : v.x, v.mode && v.axis === 2 ? a : v.z); if (q < 70 * 70) n += q < 40 * 40 ? 0.97 : 0.42; }
  for (const b of L.structures) if (d2(b.x, b.z) < 70 * 70) n += 1.3; return clamp(Math.round(3 + n - 0.18 * Math.min(y, 90)), 12, 40);
}

export class RudSim implements RecordingSim {
  step = 0; time = 0; phase: Phase = 'orbit'; phaseTime = 0; timeScale = 1; multiplier = 1; damage = 0; total = 0;
  boomMeter = 0; boomReady = false; boomsUsed = 0; boomOf = 25; medal: 0 | 1 | 2 | 3 = 0; impactStep = -1; crashSeconds = 0; settledStep = -1;
  readonly ledger = new Map<string, LedgerItem>();
  readonly frames: InputFrame[] = [];
  readonly rocket: RocketState = { pos: [0, 0, 0], prev: [0, 0, 0], vel: [0, 0, -ORBIT.SPEED], quat: [0, 0, 0, 1], prevQuat: [0, 0, 0, 1], yaw: 0, pitch: 0, roll: 0, speed: ORBIT.SPEED, mach: 0, fuel: 1, burning: false, heat: 0, altKm: ORBIT.ALT_START_KM, wrecked: false, live: false };
  readonly stats: RunStats = { topSpeed: 0, impactSpeed: 0, impactPlace: '', vehicles: 0, structures: 0, collapsed: 0, props: 0, booms: 0, satellites: 0, biggestChain: 0, airtime: 0, donutMetres: 0, rams: 0, totalledTwice: 0 };
  doom: { cause: DoomCause; step: number } | null = null; failsafes = 0; tli = 0; fuelMax = 1; docked = false; moonMeter = 0;
  // ── up there ──
  readonly space: SpaceLayout = spaceLayout(); readonly spaceTaken = new Uint8Array(this.space.pickups.length); readonly satelliteHit = new Uint8Array(this.space.satellites.length); readonly lunarHit = new Uint8Array(this.space.lunar.targets.length);
  readonly ringShip = this.space.satellites.findIndex((s) => s.ring); readonly debris = new Orbital(this); private flight: Flight; private moon: Moon | null = null;
  // ── down here: nothing at all until arrive() ──
  /** Number of the place we are at, 0 on the globe. */
  place = 0; layout!: CityLayout; st!: StaticCity; land!: Terrain;
  /** Every crash in a place draws from the same stream, whatever happened on the way there. */
  rng = new Rng(0x0a7bca57); destruct!: Destruct; phys!: Physics; wreck!: Wreck; hazard!: Hazard; ring!: Ring; pickupTaken!: Uint8Array; airborneHit!: Uint8Array; visitorHit!: Uint8Array; bipedAt = -1;
  private armed!: Uint8Array; private silo: StructureDef | null = null; private donutStruct = -1;
  private meltAt = -1; private meltPos: Vec3 = [0, 0, 0]; private transformers = 0; private echoes: { at: number; x: number; y: number; z: number; mach: number }[] = []; private siloAt = -1000; private donutFast = 0; private launchAt = -1; private launchFor: DoomCause = 'silo';
  private stirred = false; private quakeAt = -1; private quakes = 0; private loose: { at: number; c: number }[] = [];
  private events: SimEvent[] = [];
  private input: SampledInput = { sx: 0, sy: 0, burn: false, boom: false }; private boomLatch = false; private boomHeld = false;
  private bills: { item: LedgerItem; add: number; first: boolean }[] = []; private billed = new Map<LedgerItem, number>();
  private blasts: Blast[] = []; private fuses: Fuse[] = [];
  private chain = 0; private chainAt = -1000; private dominoes = 0; private shows: { at: number; left: number; x: number; y: number; z: number }[] = [];
  private pulls: { at: number; s: number; from: number }[] = []; private calm = 0; private dipUntil = -1; private dipTo = 1; private dips = 0; private lastBig = 0;
  /** Wrecks counted when the last crashbreaker went off; until when its own blast does not count; until when time stands almost still for it (seconds of the player). */
  private countFrom = 0; private countHold = -1; private boomSlow = -1; private meant = new Set<number>();
  /** The multiplier is what was picked up on the way times the best sign found down here. */
  private way = 1; private here = 1;

  constructor(readonly start: Start = LAUNCH) {
    this.open(EMPTY); this.flight = new Flight(this, PLACES, nowhereAt);
    this.emit({ t: 'phase', phase: 'orbit' }); if (start.drop && physicsReady()) this.flight.begin(); // the town is in the first picture
  }
  /** Everything there is to break. */
  private open(L: CityLayout): void {
    this.phys?.free(); this.layout = L; this.st = staticCity(L); this.land = terrainOf(L); this.rng = new Rng(L.seed ^ 0x5bd1e995);
    this.pickupTaken = new Uint8Array(L.pickups.length); this.airborneHit = new Uint8Array(L.airborne.length); this.visitorHit = new Uint8Array(L.visitors.length); this.armed = new Uint8Array(L.structures.length);
    this.hazard = new Hazard(this); this.ring = new Ring(this); this.destruct = new Destruct(this, this.st, this.land); this.phys = new Physics(this, this.st, this.land); this.wreck = new Wreck(this);
    this.silo = L.roles.silo?.length ? L.structures[L.roles.silo[0]] : null; const d = L.donut; this.donutStruct = -1;
    if (d) for (const s of L.structures) if (Math.abs(d.x - s.x) < s.nx * s.sx / 2 && Math.abs(d.z - s.z) < s.nz * s.sz / 2) this.donutStruct = s.id;
    this.boomOf = firstBoom(L, 0, 0, 0, 0);
  }
  /** First contact: the crashbreaker has a price now. */
  quote(x: number, y: number, z: number): void { this.boomOf = firstBoom(this.layout, this.time, x, y, z); }
  /** Down from the globe: from here on every position is in the space of `place`. The flight turns the ship (see the event in types.ts); this puts the place there. */
  arrive(place: number, from: Vec3, to: Vec3, yaw: number, turn: Quat = [0, dsin(yaw / 2), 0, dcos(yaw / 2)]): void {
    this.open(layoutOf(place)); this.place = place; this.emit({ t: 'arrive', place, from: [from[0], from[1], from[2]], to: [to[0], to[1], to[2]], yaw, turn: [turn[0], turn[1], turn[2], turn[3]] }); this.setPhase('entry');
  }
  get globe(): GlobeView | null { return this.flight.globe; }
  get scale(): number { return this.flight.scale; }
  get origin(): { lat: number; lon: number; turn: number } { return this.flight.origin ?? this.layout.def; }
  get aim(): number { return this.impactStep < 0 || this.moon ? this.rocket.yaw : this.wreck.aim; }
  get crashLeft(): number { return this.impactStep < 0 || this.over ? -1 : Math.max(0, CRASH.SECONDS - this.crashSeconds); }
  get boomIn(): number {
    if (this.impactStep < 0) return this.boomOf; if (this.over || !this.rocket.live || !this.wreck.canBoom) return -1; if (this.boomReady) return 0;
    return Math.max(1, this.moon ? Math.ceil((1 - this.boomMeter) * 10) : this.boomOf - (this.wrecks - this.countFrom));
  }
  /** What a crashbreaker is paid with. */
  /** Vehicles and buildings wrecked where the action is. What a chain does on the other side of town is billed, but it is nobody's pile-up and nobody's crashbreaker. */
  private wrecks = 0; private pile = 0;
  private near(x: number, z: number): boolean { const p = this.rocket.pos, w = this.wreck, a = x - p[0], b = z - p[2], c = x - w.ox, d = z - w.oz; return a * a + b * b < NEAR * NEAR || c * c + d * d < NEAR * NEAR; }
  get sinceImpact(): number { return this.impactStep < 0 ? -1 : this.step - this.impactStep; }
  get cellAlive(): Uint8Array { return this.destruct.alive; }
  get cellCluster(): Uint16Array { return this.destruct.member; }
  get clusters(): readonly Cluster[] { return this.destruct.clusters; }
  get bodies(): readonly Body[] { return this.phys.bodies; }
  get vehicleAwake(): Uint8Array { return this.phys.awake; }
  get vehicleWrecked(): Uint8Array { return this.phys.wrecked; }
  get propGone(): Uint8Array { return this.phys.propGone; }
  get vehicleGlass(): Uint8Array { return this.hazard.glass; }
  get dock(): DockView | null { return this.flight.dock; }
  get orbital(): readonly OrbitalPiece[] { return this.debris.pieces; }
  get pools(): readonly FuelPool[] { return this.hazard.pools; }
  get world(): World { return this.moon ? 'moon' : this.place ? 'city' : 'orbit'; }
  get launchIn(): number { return this.launchAt < 0 || this.doom ? -1 : Math.max(0, (this.launchAt - this.step) * SIM_DT); }
  get meltdownIn(): number { return this.meltAt < 0 ? -1 : Math.max(0, (this.meltAt - this.step) * SIM_DT); }
  /** 0..1: late in a crash what still stands has decided to stay standing. */
  get fatigue(): number { return clamp((this.crashSeconds - CRASH.SECONDS + 2.5) / 2.5, 0, 1); }
  /** The score is final. */
  get over(): boolean { return this.phase === 'settled' || this.doom !== null; }

  emit(e: SimEvent): void { this.events.push(e); }
  drain(): SimEvent[] { const e = this.events; this.events = []; return e; }
  free(): void { this.phys.free(); }

  tick(i: InputFrame): void {
    if (i.boom && !this.boomHeld) this.boomLatch = true; this.boomHeld = i.boom;
    const s = this.input; s.boom = false;
    if (this.step % INPUT_EVERY === 0) {
      const last = this.frames.length ? this.frames[this.frames.length - 1].boom : false;
      if (this.doom) { s.sx = s.sy = 0; s.burn = false; this.boomLatch = false; } // nobody is steering any more
      else { s.sx = clamp(Math.round(i.sx) || 0, -7, 7) + 0; s.sy = clamp(Math.round(i.sy) || 0, -7, 7) + 0; s.burn = !!i.burn; s.boom = this.boomLatch && !last; this.boomLatch = false; }
      if (this.phase !== 'settled') this.frames.push({ sx: s.sx, sy: s.sy, burn: s.burn, boom: s.boom });
    }
    this.step++; this.time = this.step * SIM_DT; this.phaseTime += SIM_DT;
    if (this.phase === 'lunar') this.moon!.fly(s); else if (this.impactStep < 0) { if (this.step > PATIENCE) this.retire(); else this.flight.step(s); if (this.stirred && this.impactStep < 0 && !this.over) this.town(); } else if (this.moon) this.lunarCrash(s, this.moon); else this.crash(s);
    if (this.phase === 'doom' && this.phaseTime >= DOOM_SHOW) this.settle();
    this.flush();
  }

  /** Everything in town that moves without being steered. Runs from the first contact on, or earlier if something else has disturbed the peace. */
  private town(): void {
    this.goOff(); this.spreadBlasts(); this.hazard.step(); this.countdown(); this.tremor();
    this.destruct.step(); this.destruct.review();
    if (!this.phys.donut || this.phys.donut.asleep) this.donutFast = 0;
    this.phys.step(); this.fireworks(); this.unzip();
  }

  // ───────────── the crash ─────────────
  private crash(i: SampledInput): void {
    this.wreck.step(i); this.debris.crash(); this.ring.step(i);
    this.town(); this.wreck.follow();
    if (this.over) return;
    if (this.step < this.countHold) this.countFrom = this.wrecks; this.boomMeter = this.wreck.canBoom ? Math.min(1, (this.wrecks - this.countFrom) / this.boomOf) : 0;
    if (!this.boomReady && this.boomMeter >= 1 && this.rocket.live) { this.boomReady = true; this.emit({ t: 'boomReady' }); }
    if (!this.rocket.live && this.boomReady) this.boomReady = false;
    this.pace();
    if (this.finished()) this.settle();
  }
  /** How fast the world runs: slow at the hit, slow while somebody steers, slowest while a crashbreaker goes up. The clock of the crash runs in seconds of the player. */
  /** How long somebody has been holding the stick, seconds of the player; letting go winds it back. */
  private held = 0;
  private pace(): void {
    const t = this.sinceImpact * SIM_DT, w = this.wreck, c = this.crashSeconds, play = this.rocket.live && c < CRASH.SECONDS, holds = play && w.idle < 2 * INPUT_EVERY; let to = 1;
    this.held = clamp(this.held + (holds ? SIM_DT : -SIM_DT) / this.timeScale, 0, CRASH.STEER_EASE);
    if (t < CRASH.SLOW_TO && !w.sunk) { this.timeScale = t < CRASH.SLOW_FROM ? 1 : CRASH.SLOW; this.crashSeconds += SIM_DT / this.timeScale; return; }
    if (play && c < this.boomSlow) to = CRASH.BOOM_SLOW; else if (holds) to = CRASH.STEER_SLOW + (CRASH.STEER_EASY - CRASH.STEER_SLOW) * smooth(0.6, CRASH.STEER_EASE, this.held);
    if (this.step < this.dipUntil) to = Math.min(to, this.dipTo);
    this.timeScale += (to - this.timeScale) * Math.min(1, SIM_DT / this.timeScale * (to < this.timeScale ? 18 : 5));
    this.crashSeconds += SIM_DT / this.timeScale;
  }
  /** Brief slow motion for the big moments; rationed so it stays special. */
  dip(to: number, simSeconds: number): void { if (this.crashSeconds > CRASH.SECONDS - 2 || this.dips++ > 3) return; if (this.step >= this.dipUntil || to < this.dipTo) this.dipTo = to; this.dipUntil = Math.max(this.dipUntil, this.step + Math.round(simSeconds / SIM_DT)); }
  private finished(): boolean {
    const c = this.crashSeconds, D = this.destruct, w = this.wreck, soon = this.step + 1 / SIM_DT, falling = this.pulls.length > 0 || this.fuses.some((f) => f.at < soon) || this.donutFast > 0 || this.ring.rolling || this.debris.airborne || D.clusters.some((q) => !q.done && q.cells.length > 40 && len3(q.vel[0], q.vel[1], q.vel[2]) > 7);
    if (this.launchAt >= 0) return false; if (c >= (this.meltAt >= 0 ? LAST_CALL : this.donutFast > 0 ? CRASH.SECONDS + 3 * CRASH.GRACE : falling ? CRASH.SECONDS + CRASH.GRACE : CRASH.SECONDS)) return true;
    // a hole in a meadow does not take fifteen seconds
    const busy = falling || this.meltAt >= 0 || this.phys.traffic.coming || D.active > 0 || D.reviewing || this.blasts.length > 0 || this.fuses.some((f) => !f.body) || (this.rocket.live && w.idle * SIM_DT < 2.5) || this.damage - this.lastBig > Math.max(2_000_000, this.damage * 0.01);
    if (busy) { this.calm = 0; this.lastBig = this.damage; } else this.calm += SIM_DT / this.timeScale;
    return c > 5 && this.calm > (w.sunk ? 0.6 : 2);
  }
  /** Round and round and never down: the insurance has seen enough. */
  private retire(): void { if (this.over) return; const p = this.rocket.pos; this.stats.impactPlace = 'thin air'; this.shipLost(p[0], p[1], p[2]); this.flush(); this.finish(); }
  private settle(): void {
    if (this.doom) { this.placeLabels(); this.finish(); return; }
    const d = this.destruct; // whatever is still in the air has nowhere to go but down
    for (const cl of d.clusters) if (!cl.done) for (const c of cl.cells) this.billCell(this.layout.structures[cl.struct], d.px[c], d.py[c], d.pz[c], false);
    this.placeLabels(); this.flush(); this.finish();
  }
  private finish(): void {
    this.rocket.live = false; this.boomReady = false; this.phase = 'settled'; this.phaseTime = 0; this.settledStep = this.step; this.timeScale = 1;
    this.emit({ t: 'phase', phase: 'settled' }); this.emit({ t: 'settled', total: this.total });
  }
  /** Hang labels where the wreckage ended up, not where it started. */
  private placeLabels(): void {
    if (this.moon) return; const S = this.layout.structures;
    for (const it of this.ledger.values()) {
      if (it.kind === 'vehicle') { const b = this.phys.car[+it.key.slice(1)]; if (b) it.pos = [b.pos[0], Math.max(b.pos[1], -2), b.pos[2]]; }
      else if (it.kind === 'structure') { const s = S[+it.key.slice(1)], n = this.st.info[s.id]; if (this.destruct.count[s.id] < n.cells * 0.3) it.pos = [s.x, Math.max(s.y, 0) + Math.min(14, n.height * 0.5), s.z]; }
      else if (it.kind === 'donut' || it.key === 'b:donut') { const p = this.phys.donut!.pos; it.pos = [p[0], p[1], p[2]]; }
    }
  }

  // ───────────── explosions ─────────────
  /** chained: it was set off by the mayhem (counts towards the chain) rather than by the rocket. */
  detonate(kind: ExplosionKind, x: number, y: number, z: number, power: number, R: number, chained: boolean): void {
    this.emit({ t: 'explosion', kind, pos: [x, y, z], radius: R, power });
    this.blasts.push({ x, y, z, power, R, r: 0 }); this.hazard.spark(x, y, z, R * 0.7);
    if (!chained) { this.chainAt = this.step; return; }
    if (this.over) return;
    this.chain = this.step - this.chainAt < 300 ? this.chain + 1 : 1; this.chainAt = this.step;
    if (this.chain > this.stats.biggestChain) {
      this.stats.biggestChain = this.chain; const n = this.chain;
      if (n >= 3) this.bonus('b:chain', `Chain Reaction (${n} linked)`, Math.round(BONUS.chain * n * Math.sqrt(n)), x, y + 6, z, 'Billed per bang');
    }
  }
  private goOff(): void {
    let budget = 3;
    for (let k = 0; k < this.fuses.length && budget; k++) {
      const f = this.fuses[k]; if (f.at > this.step) continue;
      this.fuses.splice(k--, 1); if (f.s >= 0) { this.ignite(this.layout.structures[f.s], 0); continue; } budget--; const b = f.body; if (b?.hidden || b?.wet) continue;
      this.detonate(f.kind, b ? b.pos[0] : f.x, b ? b.pos[1] : f.y, b ? b.pos[2] : f.z, f.power, f.R, true);
      if (b) this.phys.push(b, this.rng.range(-3, 3), 9 + 40 / (3 + b.mass), this.rng.range(-3, 3), 4);
      if (f.kind === 'tnt' && f.R > 60) { this.dip(0.22, 0.35); const r = this.rng; for (let q = 0; q < 10; q++) { const a = r.range(0, TAU), d = r.range(8, 58); this.fuse('tnt', 0.7 + q * 0.26 + r.range(0, 0.3), f.x + dcos(a) * d, r.range(1, 12), f.z + dsin(a) * d, r.range(1.1, 1.8), r.range(13, 20), null); } }
      if (f.kind === 'fireworks' && f.R > 30) { // the stock goes everywhere, sideways included
        this.shows.push({ at: this.step + 10, left: 70, x: f.x, y: f.y + 6, z: f.z }); const r = this.rng;
        for (let q = 0; q < 16; q++) { const a = r.range(0, TAU), d = r.range(24, 125); this.fuse('fireworks', 0.5 + q * 0.24 + r.range(0, 0.3), f.x + dcos(a) * d, r.range(3, 16), f.z + dsin(a) * d, r.range(1.5, 2.3), r.range(18, 26), null); }
      }
    }
  }
  private spreadBlasts(): void {
    const D = this.destruct, { cx, cy, cz, cs, info } = this.st, S = this.layout.structures;
    for (let k = 0; k < this.blasts.length; k++) {
      const b = this.blasts[k], r0 = b.r, r1 = Math.min(b.R, b.r + SHOCK_SPEED); b.r = r1;
      const n = D.query(b.x, b.y, b.z, r1 + 10);
      for (let q = 0; q < n; q++) {
        const c = D.hits[q], dx = cx[c] - b.x, dy = cy[c] - b.y, dz = cz[c] - b.z, l = Math.sqrt(dx * dx + dy * dy + dz * dz), d = Math.max(0, l - info[cs[c]].rad);
        if (d < r0 || d >= r1) continue;
        const f = 1 - d / b.R, sp = (12 + 34 * f) / (l + 0.5);
        const s = S[cs[c]], base = c - s.cell0 < s.nx * s.nz ? 1.4 : 1; // foundations take it hardest: undermined towers fall over
        D.hurt(c, base * b.power * f * Math.sqrt(f) * 1.25 * (0.72 + 0.56 * this.rng.next()), dx * sp, dy * sp + 5 * f, dz * sp, 1 + b.power * f * 0.5, 'rocket');
      }
      D.blastClusters(b.x, b.y, b.z, r0, r1, b.power, b.R); this.phys.blast(b.x, b.y, b.z, r0, r1, b.power, b.R, (b.near ??= this.phys.within(b.x, b.z, b.R)));
      if (r1 >= b.R) this.blasts.splice(k--, 1);
    }
  }
  private fuse(kind: ExplosionKind, seconds: number, x: number, y: number, z: number, power: number, R: number, body: Body | null): void { this.fuses.push({ at: this.step + Math.max(1, Math.round(seconds / SIM_DT)), kind, x, y, z, power, R, body, s: -1 }); }
  /** A falling stadium section drags its neighbours down with it, all the way round. */
  private unzip(): void { for (let k = 0; k < this.pulls.length; k++) { const p = this.pulls[k]; if (p.at > this.step) continue; this.pulls.splice(k--, 1); this.destruct.pull(p.s, p.from); } }
  private fireworks(): void {
    for (const s of this.shows) { if (!s.left || this.step < s.at) continue; const r = this.rng;
      s.left--; s.at = this.step + r.int(3, 11); this.emit({ t: 'firework', pos: [s.x + r.range(-24, 24), s.y, s.z + r.range(-14, 14)], vel: [r.range(-16, 16), r.range(42, 78), r.range(-16, 16)], hue: r.next(), fuse: r.range(1.1, 2.1) }); }
  }

  // ───────────── consequences ─────────────
  cellGone(S: StructureDef, c: number): void {
    this.phys.columnChanged(S, c);
    if (this.st.carries[S.id] || S.style === 'deck' || S.style === 'parking') this.phys.dropFrom(S, c);
    if (S.id === this.donutStruct && !this.phys.donut?.rb) this.phys.wakeDonut(this.rng.range(-4, 4), 3, this.rng.range(6, 12));
    if (S.mat === 'glass') { const y = this.st.cy[c]; if (y > 9) this.hazard.shower(this.st.cx[c], y, this.st.cz[c], 0, 0); }
    if (S.hero) this.consequences(S);
    if (S.explosive) this.ignite(S, S.explosive.delay + this.rng.range(0.05, 0.55));
  }
  /** It goes off in `seconds`, and takes along whatever hangs on the same pipe, cable or tunnel, each in its turn. */
  private ignite(S: StructureDef, seconds: number): void {
    const e = S.explosive; if (!e || this.armed[S.id]) return; this.armed[S.id] = 1; const r = this.rng;
    if (e.kind === 'tank') this.hazard.spill(S.x, 0, S.z, 16, r.range(0.6, 1.6)); else if (e.kind === 'gas' && S.style === 'canopy') this.hazard.spill(S.x, 0, S.z, 12, r.range(0.4, 1.2));
    if (this.is('power', S.id) && ++this.transformers >= Math.min(4, this.layout.roles.power!.length)) this.failsafe('power');
    this.fuse(e.kind, seconds, S.x, S.y + S.ny * S.sy * 0.5, S.z, e.power, e.radius, null);
    for (const l of e.lights ?? []) this.fuses.push({ at: this.step + Math.max(1, Math.round((seconds + l.after) / SIM_DT)), kind: e.kind, x: 0, y: 0, z: 0, power: 0, R: 0, body: null, s: l.id });
  }
  /** Things that matter to more than the invoice. */
  private consequences(S: StructureDef): void {
    const left = this.destruct.count[S.id] / this.st.info[S.id].cells;
    if (S.style === 'dome') { if (left <= 0.7) this.meltdown(S); }
    else if (this.is('cooling', S.id)) { if (left <= 0.3) this.meltdown(this.layout.structures.find((q) => q.style === 'dome') ?? S); }
    else if (left <= 0.5) { if (this.is('comms', S.id)) this.failsafe('comms'); else if (this.is('paperwork', S.id)) this.failsafe('paperwork'); }
  }
  private is(role: Role, s: number): boolean { return this.layout.roles[role]?.includes(s) ?? false; }
  private meltdown(S: StructureDef): void {
    if (this.meltAt !== -1) return; this.meltAt = this.step + Math.round(MELTDOWN / SIM_DT); this.meltPos = [S.x, 8, S.z];
    this.emit({ t: 'meltdown', in: MELTDOWN, pos: [S.x, 8, S.z] });
  }
  private countdown(): void {
    for (let k = 0; k < this.echoes.length; k++) { const e = this.echoes[k]; if (e.at > this.step) continue; this.echoes.splice(k--, 1); this.hazard.sonic(e.x, e.y, e.z, e.mach); }
    if (this.launchAt >= 0 && this.step >= this.launchAt) { this.triggerDoom(this.launchFor, this.silo!.x, 0, this.silo!.z); return; }
    if (this.meltAt < 0 || this.step < this.meltAt) return; this.meltAt = -2; const p = this.meltPos;
    this.dip(0.16, 0.45); this.detonate('reactor', p[0], p[1], p[2], 8.6, 120, true); this.failsafe('cooling');
  }
  /** Queue the shock wave trailing a supersonic arrival. */
  boomTrail(x: number, y: number, z: number, mach: number, delay: number): void { if (y < 70) { this.stirred = true; this.echoes.push({ at: this.step + delay, x, y, z, mach }); } }
  private failsafe(id: FailsafeId): void {
    if (this.failsafes & FAILSAFE[id]) return; this.failsafes |= FAILSAFE[id]; this.emit({ t: 'failsafe', id, label: FAILSAFE_LABEL[id], down: this.safeguards });
  }
  /** How many failsafes are down. */
  private get safeguards(): number { let n = 0; for (let m = this.failsafes; m; m &= m - 1) n++; return n; }
  /** The wreck itself touched the silo. */
  siloHit(x: number, y: number, z: number, speed: number): void {
    const S = this.silo, n = this.safeguards; if (!S || this.over || this.launchAt >= 0 || speed < 22 || this.step - this.siloAt < 25) return; this.siloAt = this.step;
    if (n >= FAILSAFES_NEEDED) { this.launch('silo', S); return; }
    this.emit({ t: 'silo', state: 'dented', pos: [x, y, z], failsafes: n }); this.bill('s' + S.id, 'structure', 'Grain Silo (dented)', 84_000, S.x, 30, S.z, true, 'Unusually robust grain');
  }
  /** A crashbreaker close enough counts as a direct hit. */
  nearSilo(x: number, y: number, z: number): void { const S = this.silo; if (!S) return; const dx = x - S.x, dy = Math.max(0, y - 28), dz = z - S.z; if (dx * dx + dy * dy + dz * dz < SILO_REACH * SILO_REACH) this.siloHit(x, y, z, 100); }
  private launch(cause: DoomCause, S: StructureDef): void {
    if (this.launchAt >= 0) return; this.launchAt = this.step + Math.round(COUNTDOWN / SIM_DT); this.launchFor = cause; this.emit({ t: 'silo', state: 'launch', pos: [S.x, 28, S.z], failsafes: this.safeguards });
  }
  /** The planet is now a matter of time, and time is now the score. */
  triggerDoom(cause: DoomCause, x: number, y: number, z: number): void {
    if (this.over) return; this.flush(); this.doom = { cause, step: this.step }; this.total = doomScore(this.step); this.rocket.live = false; this.boomReady = false; this.meltAt = Math.min(this.meltAt, -1);
    this.emit({ t: 'doom', cause, pos: [x, y, z] }); this.setPhase('doom'); this.timeScale = 1;
  }

  // ───────────── the Moon ─────────────
  toTheMoon(): void { this.rocket.fuel = Math.max(0, this.rocket.fuel - STACK.TLI_COST); this.moon = new Moon(this, this.space.lunar); this.emit({ t: 'tli' }); this.setPhase('lunar'); this.moon.begin(); }
  private lunarCrash(i: SampledInput, m: Moon): void {
    m.after(i); if (this.over) return; const t = this.sinceImpact * SIM_DT, r = this.rocket, c = this.crashSeconds;
    const to = m.coreAt >= 0 ? (t < 0.5 ? 0.12 : 0.8) : t < 0.31 ? 0.12 : r.live && !(this.step - this.wreck.boomAt < 200) ? 0.4 + 0.6 * clamp((c - 2.6) / 2.4, 0, 1) : 1;
    const real = SIM_DT / this.timeScale; if (t < SIM_DT * 1.5) this.timeScale = to; else this.timeScale += (to - this.timeScale) * Math.min(1, real * (to < this.timeScale ? 14 : 3.2)); this.crashSeconds += SIM_DT / this.timeScale;
    if (m.coreAt < 0 && (c > CRASH.SECONDS + CRASH.GRACE || (c > 6 && m.quiet))) this.settle();
  }
  /** Explosions up there have nothing to do with the city. */
  lunarBang(kind: ExplosionKind, x: number, y: number, z: number, power: number, R: number): void { this.emit({ t: 'explosion', kind, pos: [x, y, z], radius: R, power }); }
  moonBill(key: string, label: string, value: number, x: number, y: number, z: number, note?: string, hero = false): void { if (key === 'dust') this.bill('b:dust', 'bonus', label, value, x, y + 4, z, false, note); else { this.stats.structures++; this.bill(key, 'structure', label, value, x, y, z, hero, note); } }

  /** whole: smashed by the rocket or an explosion. Otherwise it is collateral and billed as scrap. */
  billCell(S: StructureDef, x: number, y: number, z: number, whole: boolean): void {
    const key = 's' + S.id; if (!this.over && !this.ledger.has(key)) { this.stats.structures++; if (this.near(x, z)) this.wrecks++; }
    this.bill(key, 'structure', S.name, Math.round(S.cellValue * (whole ? USED : SCRAP)), x, y, z, S.hero, S.note);
  }
  collapsed(S: StructureDef, domino: boolean): void {
    if (S.style === 'stadium') for (const id of this.st.ring.get(S.id) ?? []) if (this.rng.next() < 0.9) this.pulls.push({ at: this.step + this.rng.int(9, 17), s: id, from: S.id });
    if (this.over) return; this.stats.collapsed++; if (S.hero && this.st.info[S.id].cells > 200) this.dip(0.35, 0.2);
    if (domino && S.style !== 'stadium') { this.dominoes++; this.bonus('b:domino', this.dominoes > 1 ? `Domino Effect x${this.dominoes}` : 'Domino Effect', BONUS.domino * this.dominoes, S.x, 30, S.z, 'It was like that when we got here'); }
  }
  clusterBorn(cl: Cluster, S: StructureDef): void {
    this.emit({ t: 'cluster', id: cl.id, s: S.id, cells: cl.cells.length, pos: [cl.pos[0], cl.pos[1], cl.pos[2]] });
    if (cl.cells.length > 150) this.dip(0.3, 0.2);
  }
  clusterHit(cl: Cluster, x: number, y: number, z: number, speed: number, crushed: number): void {
    this.emit({ t: 'clusterHit', id: cl.id, pos: [x, y, z], vel: [cl.vel[0], cl.vel[1], cl.vel[2]], crushed }); void speed;
  }
  wreckHit(b: Body, dv: number): void { const w = this.wreck, p = b.pos; w.shock(b, p[0], Math.max(1, p[1] - 2), p[2], dv * 1.15, b === w.lead ? 0 : 1); }
  vehicleHurt(b: Body, from: number, to: number, impulse: number): void {
    const s = b.spec!, p = b.pos; this.emit({ t: 'vehicle', id: b.ref, body: b.id, pos: [p[0], p[1], p[2]], vel: [b.vel[0], b.vel[1], b.vel[2]], impulse, first: from === 0, crumple: b.crumple });
    if (s.type === 'tanker' && from < 0.45 && to >= 0.45 && to < 1 && !b.wet) this.leak(b, this.rng.range(1.4, 3)); // it holds, but not all of it
    if (from < 1.5 && to >= 1.5 && !this.over) { const n = ++this.stats.totalledTwice; if (n >= 3) this.bonus('b:compound', `Compound Damage (${n} totalled twice)`, BONUS.compound * n, p[0], 6, p[2], 'Depreciation, but faster'); }
    const what = to >= 2.25 ? 'now a cube' : to >= 2 ? 'totalled three times' : to >= 1.5 ? 'totalled twice' : to >= 1 ? b.how : '', label = what ? `${s.label} (${what})` : s.label;
    this.bill('v' + b.ref, 'vehicle', label, Math.round(s.value * to) - Math.round(s.value * from), p[0], p[1], p[2], false);
  }
  vehicleScratched(v: number, s: VehicleSpec, x: number, y: number, z: number): void { this.bill('v' + v, 'vehicle', s.label, Math.round(s.value * 0.14), x, y, z, false); }
  /** It is on fire and it knows it. */
  vehicleFuse(b: Body, seconds: number): void { const s = b.spec!; if (s.explosive) this.fuse('vehicle', seconds * 0.6, 0, 0, 0, s.explosive.power, s.explosive.radius, b); else this.fuse('vehicle', seconds, 0, 0, 0, 1.15 + s.mass * 0.02, 11 + s.mass * 0.25, b); }
  vehicleTotalled(b: Body): void {
    const s = b.spec!, r = this.rng, p = b.pos;
    if (s.type === 'tanker' && !b.wet) { if (!b.burning) this.fuse('vehicle', r.range(0.9, 1.6), 0, 0, 0, s.explosive!.power, s.explosive!.radius, b); this.leak(b, r.range(0.3, 0.8)); }
    else if (s.explosive && !b.wet) { if (!b.burning) this.fuse('vehicle', r.range(0.15, 0.8), 0, 0, 0, s.explosive.power, s.explosive.radius, b); }
    else if (!b.wet && !b.burning && r.next() < 0.22) { b.burning = true; if (!this.over) { this.vehicleFuse(b, r.range(0.5, 3.2)); this.hazard.catch(b, 0); } }
    if (this.over) return;
    this.stats.vehicles++; if (!this.near(p[0], p[2])) return; this.wrecks++; const n = ++this.pile;
    if (n >= 5) this.bonus('b:pileup', `${n}-Vehicle Pile-Up`, Math.round(BONUS.car * n * Math.sqrt(n)), p[0], 6, p[2], 'Expect delays');
  }
  /** Out it runs, under the truck and along the gutter, and finds a spark within `seconds`. */
  private leak(b: Body, seconds: number): void { const p = b.pos; this.hazard.spill(p[0], p[1] > 7 ? 10 : 0, p[2], 7, seconds); if (p[1] < 7) this.hazard.trail(p[0], p[2], 5); }
  /** The wreck itself ran into something while somebody was steering it: the insurance draws its conclusions. what = vehicle, or -1 - structure. */
  onPurpose(what: number, x: number, z: number): void {
    if (this.over || !this.rocket.live || this.wreck.idle > 20 || this.sinceImpact < 30 || this.meant.has(what)) return; this.meant.add(what);
    const n = this.meant.size; if (n >= 3) this.bonus('b:touch', `Deliberate Contact (${n} times)`, BONUS.touch * n, x, 8, z, 'You steered into it. We have footage.');
  }
  propHit(i: number, vx: number, vy: number, vz: number): void {
    const p = this.layout.props[i]; this.emit({ t: 'prop', id: i, pos: [p.x, p.y, p.z], vel: [vx, vy, vz] });
    if (this.over) return; this.stats.props++; this.bill('p' + i, 'prop', p.label, p.value, p.x, p.y + 2, p.z, false);
  }
  donutHit(b: Body): void { const d = this.layout.donut!; this.bill('donut', 'donut', d.label, d.value, b.pos[0], b.pos[1], b.pos[2], true, 'Glaze everywhere'); }
  donutRolled(m: number, speed: number, b: Body): void {
    if (this.over) return; const S = this.silo; this.donutFast = speed > 14 && this.land.streets(b.pos[0], b.pos[2]) ? 1 : 0;
    if (S) {
      const dx = b.pos[0] - S.x, dz = b.pos[2] - S.z; if (dx * dx + dz * dz < 21 * 21 && b.pos[1] < 42) { this.launch('donut', S); return; } // it fits perfectly
      const near = Math.sqrt(dx * dx + dz * dz); if (near < 170 && speed > 8 && b.pos[1] < 60) { const a = 60 * (1 - near / 170) * SIM_DT / near; this.phys.push(b, -dx * a, 0, -dz * a); } // like a putt that wants to go in
    }
    const was = Math.floor(this.stats.donutMetres / 10); this.stats.donutMetres += m; const n = Math.floor(this.stats.donutMetres / 10);
    if (n > was && n >= 3) this.bonus('b:donut', `Donut Distance: ${n * 10} m`, BONUS.donut * n * 10, b.pos[0], b.pos[1] + 10, b.pos[2], 'Current world record');
  }
  satelliteDown(i: number, x: number, y: number, z: number): void {
    const s = this.space.satellites[i], v = this.rocket.vel, { pieces, now: value } = this.debris.knock(i); this.satelliteHit[i] = 1; const n = ++this.stats.satellites;
    this.emit({ t: 'deorbit', sat: i, pieces, pos: [x, y, z] }); this.emit({ t: 'satellite', id: i, pos: [x, y, z], vel: [v[0], v[1], v[2]], value, label: s.label });
    this.emit({ t: 'explosion', kind: 'satellite', pos: [x, y, z], radius: s.r * 2.2, power: 0.6 + s.r * 0.05 });
    this.bill('o' + i, 'satellite', s.label, value, x, y, z, s.value > 1e9, s.note);
    if (s.type === 'spy' && this.space.satellites.every((q, k) => q.type !== 'spy' || this.satelliteHit[k])) this.failsafe('warning');
    if (n >= 4) this.bonus('b:debris', `Orbital Debris Field (${n})`, BONUS.debris * (n - 3), x, y + 10, z, 'No GPS until further notice');
  }
  /** Whatever else happens, this is on the invoice. */
  shipLost(x: number, y: number, z: number): void {
    this.bill('b:ship', 'bonus', 'Orbital Rocket (yours)', SHIP_PRICE, x, y + 6, z, false, 'You had one'); if (!this.docked) return;
    const s = this.space.satellites[this.ringShip]; this.satelliteHit[this.ringShip] = 1; this.debrisBill(this.ringShip, `${s.label} (delivered)`, s.value, x, y + 20, z);
  }
  /** Wreckage of a satellite reached the ground. */
  debrisBill(sat: number, label: string, value: number, x: number, y: number, z: number): void { const s = this.space.satellites[sat]; this.bill('r' + sat, 'satellite', label, value, x, y, z, s.value > 1e9, 'What goes up'); }
  airborneDown(i: number): void {
    const a = this.layout.airborne[i], v = this.rocket.vel; this.airborneHit[i] = 1; this.emit({ t: 'airborne', id: i, pos: [a.x, a.y, a.z], vel: [v[0], v[1], v[2]], value: a.value, label: a.label });
    this.bill('a' + i, 'airborne', a.label, a.value, a.x, a.y, a.z, false, a.note);
  }
  visitorDown(i: number, x: number, y: number, z: number): void {
    const d = this.layout.visitors[i], v = this.rocket.vel; this.visitorHit[i] = 1; this.stirred = true; if (d.type === 'ufo') { this.way = Math.min(8, this.way + 2); this.multiplier = Math.min(8, this.way * this.here); }
    this.emit({ t: 'visitor', id: i, type: d.type, pos: [x, y, z], vel: [v[0], v[1], v[2]], value: d.value, label: d.label, multiplier: this.multiplier }); this.bill('u' + i, 'airborne', d.label, d.value, x, y, z, true, d.note);
    if (d.type === 'mint') this.detonate('mint', x, y, z, 9, 125, false); else this.shake(x, z);
  }
  /** An earthquake, more or less: whatever is badly built comes loose as the wave passes. */
  private shake(x: number, z: number): void {
    const r = this.rng, S = this.layout.structures, D = this.destruct; this.quakeAt = this.step; this.emit({ t: 'quake', pos: [x, 0, z], strength: 1, seconds: QUAKE });
    const when = (px: number, pz: number) => this.step + 4 + Math.round(Math.sqrt((px - x) * (px - x) + (pz - z) * (pz - z)) / QUAKE_SPEED / SIM_DT + r.range(0, 30));
    for (const s of S) {
      if (s.hero || s.explosive || s.look || s.style === 'silo' || s.style === 'deck' || s.style === 'dome' || s.style === 'cooling' || s.style === 'stadium' || D.count[s.id] < s.cells * 0.3) continue; const n = s.nx * s.nz, at = when(s.x, s.z);
      if (n <= 2 || s.style === 'billboard' || s.style === 'greenhouse') { if (r.next() < 0.55) for (let k = 0; k < n; k++) this.loose.push({ at, c: s.cell0 + k }); continue; }
      if (s.ny < 3 || r.next() > 0.42) continue;
      for (let k = r.int(3, 8); k > 0; k--) this.loose.push({ at: at + r.int(0, 40), c: s.cell0 + r.int(n, s.cells - 1) });
    }
    for (const p of this.layout.props) if (r.next() < 0.03) this.loose.push({ at: when(p.x, p.z), c: -1 - p.id });
    this.bonus('b:quake', 'Seismic Event (weather-related)', BONUS.quake * ++this.quakes, x, 30, z, 'The ground was like that');
  }
  private tremor(): void {
    for (let k = 0; k < this.loose.length; k++) {
      const q = this.loose[k]; if (q.at > this.step) continue; this.loose[k--] = this.loose[this.loose.length - 1]; this.loose.pop(); const r = this.rng;
      if (q.c < 0) { this.phys.knock(-1 - q.c, r.range(-3, 3), 3, r.range(-3, 3)); continue; } if (!this.destruct.alive[q.c]) continue;
      const S = this.layout.structures[this.st.cs[q.c]], dx = this.st.cx[q.c] - S.x, dz = this.st.cz[q.c] - S.z, l = Math.sqrt(dx * dx + dz * dz) + 1; this.destruct.break(q.c, dx / l * 9, 1, dz / l * 9, 1, 'self');
    }
  }
  get quake(): number { const t = this.quakeAt < 0 ? 1 : (this.step - this.quakeAt) * SIM_DT / QUAKE; return t >= 1 ? 0 : (1 - t) * (1 - t); }
  /** Somebody was standing there. */
  sighting(x: number, z: number): void {
    const b = this.layout.biped; if (!b) return; const dx = b.x - x, dz = b.z - z; if (dx * dx + dz * dz > b.r * b.r) return; this.bipedAt = this.step;
    this.emit({ t: 'biped', pos: [b.x, b.y, b.z], yaw: datan2(-dx, -dz) }); this.bill('b:biped', 'bonus', b.label, b.value, b.x, b.y + 3, b.z, false, b.note);
  }
  collect(p: PickupDef): void {
    const up = this.space.pickups[p.id] === p; (up ? this.spaceTaken : this.pickupTaken)[p.id] = 1;
    if (p.type === 'fuel') this.rocket.fuel = Math.min(this.fuelMax, this.rocket.fuel + p.value);
    else if (p.type === 'cash') this.bill('b:cash', 'bonus', 'Deductible Waived', p.value, p.x, p.y, p.z, false, 'A clerical error in your favour');
    else if (p.type === 'crashbreaker') this.wreck.gift = true;
    else if (p.type === 'heartbreaker') { this.way = this.here = 1; this.bill('b:heart', 'bonus', 'Goodwill Discount (50%)', -Math.floor(this.damage / 2), p.x, p.y, p.z, true, 'You could have gone around it'); }
    else if (p.type === 'half') this.way = Math.max(0.5, Math.floor(this.way) / 2);
    else if (up) this.way = Math.min(8, this.way + p.value); else this.here = Math.max(this.here, p.type === 'x4' ? 4 : 2);
    this.multiplier = Math.min(8, this.way * this.here);
    this.total = this.dollars;
    this.emit({ t: 'pickup', id: p.id, type: p.type, pos: [p.x, p.y, p.z], label: p.label, ...(up && { space: true }) });
  }

  // ───────────── accounting ─────────────
  private get dollars(): number { return Math.min(MAX_DOLLARS, Math.round(this.damage * this.multiplier)); }
  /** One crashbreaker has gone: the next one takes twice as many wrecks, and those of its own blast do not count. */
  recount(): void { this.boomReady = false; this.boomMeter = 0; this.boomOf *= 2; this.countFrom = this.wrecks; this.countHold = this.step + 40; this.boomSlow = this.crashSeconds + CRASH.BOOM_SECONDS; }
  /** A bonus whose total is recomputed as it grows, at local prices: a pile-up in a meadow is a pile of old cars. */
  private bonus(key: string, label: string, list: number, x: number, y: number, z: number, note?: string): void {
    const it = this.ledger.get(key), value = Math.round(list * (this.place ? this.layout.def.prices : 1)); this.bill(key, 'bonus', label, value - (it ? it.value : 0), x, y, z, true, note); const now = this.ledger.get(key); if (now) { now.label = label; now.pos = [x, y, z]; }
  }
  private bill(key: string, kind: LedgerItem['kind'], label: string, add: number, x: number, y: number, z: number, hero: boolean, note?: string): void {
    if (this.over) return;
    let it = this.ledger.get(key); const first = !it; if (it && !add) return;
    if (!it) { it = { key, kind, label, note, value: 0, pos: [x, y, z] as Vec3, step: this.step, hero }; this.ledger.set(key, it); }
    it.value += add; this.damage += add; if (kind === 'vehicle' || kind === 'satellite') { it.label = label; if (kind === 'satellite') it.pos = [x, y, z]; }
    const k = this.billed.get(it); if (k === undefined) { this.billed.set(it, this.bills.length); this.bills.push({ item: it, add, first }); } else this.bills[k].add += add;
  }
  /** One 'damage' event per item per step. */
  private flush(): void {
    if (!this.bills.length) return;
    if (!this.doom) this.total = this.dollars; if (this.impactStep >= 0 && this.place) this.award();
    for (const b of this.bills) this.emit({ t: 'damage', key: b.item.key, label: b.item.label, add: b.add, value: b.item.value, pos: [b.item.pos[0], b.item.pos[1], b.item.pos[2]], first: b.first });
    this.bills.length = 0; this.billed.clear();
  }
  private award(): void { const M = this.layout.def.medals; for (const tier of [1, 2, 3] as const) if (this.medal < tier && M[tier - 1] > 0 && this.total >= M[tier - 1]) { this.medal = tier; this.emit({ t: 'medal', tier }); } } // none to be had in the middle of nowhere
  setPhase(p: Phase): void { this.phase = p; this.phaseTime = 0; this.emit({ t: 'phase', phase: p }); }

  hash(): number {
    let h = 0x811c9dc5; const f = new Float64Array(1), u = new Uint32Array(f.buffer);
    const add = (x: number) => { f[0] = x; h = Math.imul(h ^ u[0], 0x01000193); h = Math.imul(h ^ u[1], 0x01000193); h ^= h >>> 15; };
    const r = this.rocket; r.pos.forEach(add); r.quat.forEach(add); add(r.fuel); add(this.damage); add(this.multiplier); add(this.timeScale); add(this.held); add(this.boomMeter); add(this.flight.dock?.rollRate ?? 0); add(this.rng.state); add(this.failsafes); this.visitorHit.forEach(add); add(this.loose.length); add(this.moonMeter); add(this.hazard.pools.length); const g = this.globe, d = this.flight; if (g) { g.at.forEach(add); g.frame.forEach(add); add(g.height); } else { add(d.yaw); add(d.pitch); add(d.speed); } for (const p of this.debris.pieces) p.pos.forEach(add); add(this.stats.rams);
    for (const b of this.phys.bodies) { b.pos.forEach(add); b.quat.forEach(add); add(b.dmg); add(b.squash); }
    for (const c of this.destruct.clusters) { c.pos.forEach(add); add(c.cells.length); }
    return h >>> 0;
  }
}
