/** The simulation: phases, scoring, explosions, time. Deterministic given the same inputs, on every JS engine. */
import { INPUT_EVERY, SIM_DT, ORBIT } from '../config.ts';
import type { CityLayout, ExplosionKind, InputFrame, LedgerItem, Phase, PickupDef, RocketState, RunStats, Sim, SimEvent, StructureDef, Vec3 } from '../types.ts';
import { buildCity } from './city.ts';
import { clamp, dcos, dsin, TAU } from './dmath.ts';
import { Destruct, type Cluster } from './destruct.ts';
import { Flight } from './flight.ts';
import { initPhysics, Physics, physicsReady, type Body } from './physics.ts';
import { Rng } from './rng.ts';
import { staticCity, type StaticCity } from './static.ts';
import { Wreck } from './wreck.ts';

export { initPhysics, physicsReady };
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

let city: CityLayout | null = null;
export const defaultCity = (): CityLayout => (city ??= buildCity());
export const createSim = (layout: CityLayout = defaultCity()): RecordingSim => new RudSim(layout);

/** An expanding shock front. */
interface Blast { x: number; y: number; z: number; power: number; R: number; r: number }
/** Something about to go off. */
interface Fuse { at: number; kind: ExplosionKind; x: number; y: number; z: number; power: number; R: number; body: Body | null }

const SHOCK_SPEED = 250 * SIM_DT;
const BONUS = { car: 11_000, domino: 50_000_000, chain: 6_000_000, donut: 1_500_000, debris: 150_000_000 } as const;
/** Share of a cell's price charged when it was not the rocket that broke it but falling masonry. */
const SCRAP = 0.25;
/** Orbital hardware is billed at depreciated value, or satellites would be worth more than the whole city. */
const ORBITAL = 0.15;
/** Real-time pacing of the crash, seconds. */
const MIN_SHOW = 8, SOFT_CAP = 12.5, HARD_CAP = 16;

export class RudSim implements RecordingSim {
  step = 0; time = 0; phase: Phase = 'orbit'; phaseTime = 0; timeScale = 1; multiplier = 1; damage = 0; total = 0;
  boomMeter = 0; boomReady = false; boomsUsed = 0; impactStep = -1; crashSeconds = 0; settledStep = -1;
  readonly ledger = new Map<string, LedgerItem>();
  readonly frames: InputFrame[] = [];
  readonly rocket: RocketState = { pos: [0, 0, 0], prev: [0, 0, 0], vel: [0, 0, -ORBIT.SPEED], quat: [0, 0, 0, 1], prevQuat: [0, 0, 0, 1], yaw: 0, pitch: 0, roll: 0, speed: ORBIT.SPEED, fuel: 1, burning: false, heat: 0, altKm: ORBIT.ALT_START_KM, wrecked: false, live: false };
  readonly stats: RunStats = { topSpeed: 0, impactSpeed: 0, impactPlace: '', vehicles: 0, structures: 0, collapsed: 0, props: 0, booms: 0, satellites: 0, biggestChain: 0, airtime: 0, donutMetres: 0 };
  readonly pickupTaken: Uint8Array; readonly satelliteHit: Uint8Array; readonly airborneHit: Uint8Array;
  readonly st: StaticCity; readonly rng: Rng; readonly destruct: Destruct; readonly phys: Physics; readonly wreck: Wreck;
  private flight: Flight;
  private events: SimEvent[] = [];
  private input: SampledInput = { sx: 0, sy: 0, burn: false, boom: false }; private boomLatch = false; private boomHeld = false;
  private bills: { item: LedgerItem; add: number; first: boolean }[] = []; private billed = new Map<LedgerItem, number>();
  private blasts: Blast[] = []; private fuses: Fuse[] = []; private armed: Uint8Array;
  private chain = 0; private chainAt = -1000; private dominoes = 0; private donutStruct = -1; private shows: { at: number; left: number; x: number; y: number; z: number }[] = [];
  private pulls: { at: number; s: number; from: number }[] = []; private calm = 0; private dipUntil = -1; private dipTo = 1; private dips = 0; private lastBig = 0;

  constructor(readonly layout: CityLayout) {
    this.st = staticCity(layout); this.rng = new Rng(layout.seed ^ 0x5bd1e995);
    this.pickupTaken = new Uint8Array(layout.pickups.length); this.satelliteHit = new Uint8Array(layout.satellites.length); this.airborneHit = new Uint8Array(layout.airborne.length); this.armed = new Uint8Array(layout.structures.length);
    this.destruct = new Destruct(this, this.st); this.phys = new Physics(this, this.st); this.flight = new Flight(this); this.wreck = new Wreck(this);
    const d = layout.donut; for (const s of layout.structures) if (Math.abs(d.x - s.x) < s.nx * s.sx / 2 && Math.abs(d.z - s.z) < s.nz * s.sz / 2) this.donutStruct = s.id;
    this.emit({ t: 'phase', phase: 'orbit' });
  }
  get sinceImpact(): number { return this.impactStep < 0 ? -1 : this.step - this.impactStep; }
  get cellAlive(): Uint8Array { return this.destruct.alive; }
  get cellCluster(): Uint16Array { return this.destruct.member; }
  get clusters(): readonly Cluster[] { return this.destruct.clusters; }
  get bodies(): readonly Body[] { return this.phys.bodies; }
  get vehicleAwake(): Uint8Array { return this.phys.awake; }
  get vehicleWrecked(): Uint8Array { return this.phys.wrecked; }
  get propGone(): Uint8Array { return this.phys.propGone; }
  private get over(): boolean { return this.phase === 'settled'; }

  emit(e: SimEvent): void { this.events.push(e); }
  drain(): SimEvent[] { const e = this.events; this.events = []; return e; }
  free(): void { this.phys.free(); }

  tick(i: InputFrame): void {
    if (i.boom && !this.boomHeld) this.boomLatch = true; this.boomHeld = i.boom;
    const s = this.input; s.boom = false;
    if (this.step % INPUT_EVERY === 0) {
      const last = this.frames.length ? this.frames[this.frames.length - 1].boom : false;
      s.sx = clamp(Math.round(i.sx) || 0, -7, 7) + 0; s.sy = clamp(Math.round(i.sy) || 0, -7, 7) + 0; s.burn = !!i.burn; s.boom = this.boomLatch && !last; this.boomLatch = false;
      if (!this.over) this.frames.push({ sx: s.sx, sy: s.sy, burn: s.burn, boom: s.boom });
    }
    this.step++; this.time = this.step * SIM_DT; this.phaseTime += SIM_DT;
    if (this.impactStep < 0) this.flight.step(s); else this.crash(s);
    this.flush();
  }

  // ───────────── the crash ─────────────
  private crash(i: SampledInput): void {
    this.wreck.step(i);
    this.goOff(); this.spreadBlasts();
    this.destruct.step(); this.destruct.review();
    this.phys.step(); this.wreck.follow();
    this.fireworks(); this.unzip();
    if (this.over) return;
    if (!this.boomReady && this.boomMeter >= 1 && this.wreck.canBoom && this.rocket.live) { this.boomReady = true; this.emit({ t: 'boomReady' }); }
    if (!this.rocket.live && this.boomReady) this.boomReady = false;
    this.pace();
    if (this.finished()) this.settle();
  }
  private pace(): void {
    const t = this.sinceImpact * SIM_DT, w = this.wreck, r = this.rocket, c = this.crashSeconds; let to: number;
    if (w.sunk) to = 1;
    else if (t < 0.31) to = 0.12;
    else if (r.live && r.speed > 2.5) {
      to = 0.36 + 0.5 * clamp((c - 3.6) / 5, 0, 1);
      if (this.step - w.boomAt > 12 && this.step - w.boomAt < 400 && r.pos[1] > 12) to = r.pos[1] + r.vel[1] * 0.45 > 0 ? 0.9 : 0.42; // hang time is dead time; the drop is not
    } else to = 1;
    if (c > SOFT_CAP) to = c > SOFT_CAP + 2 ? 1.3 : Math.max(to, 1);
    if (this.step < this.dipUntil) to = Math.min(to, this.dipTo);
    if (t < SIM_DT * 1.5) this.timeScale = to; else { const real = SIM_DT / this.timeScale; this.timeScale += (to - this.timeScale) * Math.min(1, real * (to < this.timeScale ? 14 : 3.2)); }
    this.crashSeconds += SIM_DT / this.timeScale;
  }
  /** Brief slow motion for the big moments; rationed so it stays special. */
  private dip(to: number, simSeconds: number): void { if (this.crashSeconds > SOFT_CAP - 2 || this.dips++ > 3) return; if (this.step >= this.dipUntil || to < this.dipTo) this.dipTo = to; this.dipUntil = Math.max(this.dipUntil, this.step + Math.round(simSeconds / SIM_DT)); }
  private finished(): boolean {
    const c = this.crashSeconds, busy = this.rocket.live || this.destruct.active > 0 || this.destruct.reviewing || this.blasts.length > 0 || this.pulls.length > 0 || this.fuses.some((f) => !f.body) || this.damage - this.lastBig > Math.max(10_000_000, this.damage * 0.02);
    if (busy) { this.calm = 0; this.lastBig = this.damage; } else this.calm++;
    return c > HARD_CAP || (this.wreck.sunk ? c > 5 && this.calm > 30 : c > MIN_SHOW && this.calm > 50) || this.sinceImpact > 60 * 25;
  }
  private settle(): void {
    const d = this.destruct; // whatever is still in the air has nowhere to go but down
    for (const cl of d.clusters) if (!cl.done) for (const c of cl.cells) this.billCell(this.layout.structures[cl.struct], d.px[c], d.py[c], d.pz[c], false);
    if (this.damage === 0) this.bill('b:safety', 'bonus', 'Perfect Safety Record', 0, this.rocket.pos[0], 2, this.rocket.pos[2], false, 'Nobody will ever believe you');
    this.placeLabels(); this.flush(); this.rocket.live = false; this.boomReady = false; this.phase = 'settled'; this.phaseTime = 0; this.settledStep = this.step;
    this.emit({ t: 'phase', phase: 'settled' }); this.emit({ t: 'settled', total: this.total });
  }
  /** Hang labels where the wreckage ended up, not where it started. */
  private placeLabels(): void {
    const S = this.layout.structures;
    for (const it of this.ledger.values()) {
      if (it.kind === 'vehicle') { const b = this.phys.car[+it.key.slice(1)]; if (b) it.pos = [b.pos[0], Math.max(b.pos[1], -2), b.pos[2]]; }
      else if (it.kind === 'structure') { const s = S[+it.key.slice(1)], n = this.st.info[s.id]; if (this.destruct.count[s.id] < n.cells * 0.3) it.pos = [s.x, Math.max(s.y, 0) + Math.min(14, n.height * 0.5), s.z]; }
      else if (it.kind === 'donut' || it.key === 'b:donut') { const p = this.phys.donut.pos; it.pos = [p[0], p[1], p[2]]; }
    }
  }

  // ───────────── explosions ─────────────
  /** chained: it was set off by the mayhem (counts towards the chain) rather than by the rocket. */
  detonate(kind: ExplosionKind, x: number, y: number, z: number, power: number, R: number, chained: boolean): void {
    this.emit({ t: 'explosion', kind, pos: [x, y, z], radius: R, power });
    this.blasts.push({ x, y, z, power, R, r: 0 }); this.boost(0.03);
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
      this.fuses.splice(k--, 1); budget--; const b = f.body; if (b?.hidden || b?.wet) continue;
      this.detonate(f.kind, b ? b.pos[0] : f.x, b ? b.pos[1] : f.y, b ? b.pos[2] : f.z, f.power, f.R, true);
      if (b) this.phys.push(b, this.rng.range(-3, 3), 9 + 40 / (3 + b.mass), this.rng.range(-3, 3), 4);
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
      D.blastClusters(b.x, b.y, b.z, r0, r1, b.power, b.R); this.phys.blast(b.x, b.y, b.z, r0, r1, b.power, b.R);
      if (r1 >= b.R) this.blasts.splice(k--, 1);
    }
  }
  private fuse(kind: ExplosionKind, seconds: number, x: number, y: number, z: number, power: number, R: number, body: Body | null): void { this.fuses.push({ at: this.step + Math.max(1, Math.round(seconds / SIM_DT)), kind, x, y, z, power, R, body }); }
  /** A falling stadium section drags its neighbours down with it, all the way round. */
  private unzip(): void { for (let k = 0; k < this.pulls.length; k++) { const p = this.pulls[k]; if (p.at > this.step) continue; this.pulls.splice(k--, 1); this.destruct.pull(p.s, p.from); } }
  private fireworks(): void {
    for (const s of this.shows) { if (!s.left || this.step < s.at) continue; const r = this.rng;
      s.left--; s.at = this.step + r.int(3, 11); this.emit({ t: 'firework', pos: [s.x + r.range(-24, 24), s.y, s.z + r.range(-14, 14)], vel: [r.range(-16, 16), r.range(42, 78), r.range(-16, 16)], hue: r.next(), fuse: r.range(1.1, 2.1) }); }
  }

  // ───────────── consequences ─────────────
  cellGone(S: StructureDef, c: number): void {
    this.phys.columnChanged(S, c);
    if (S.style === 'deck' || S.style === 'parking') this.phys.dropFrom(S, c);
    if (S.id === this.donutStruct) this.phys.wakeDonut(this.rng.range(-4, 4), 3, this.rng.range(6, 12));
    const e = S.explosive; if (!e || this.armed[S.id]) return;
    this.armed[S.id] = 1; const r = this.rng;
    this.fuse(e.kind, e.delay + r.range(0.05, 0.55), S.x, S.y + S.ny * S.sy * 0.5, S.z, e.power, e.radius, null);
  }
  /** whole: smashed by the rocket or an explosion. Otherwise it is collateral and billed as scrap. */
  billCell(S: StructureDef, x: number, y: number, z: number, whole: boolean): void {
    const key = 's' + S.id; if (!this.over && !this.ledger.has(key)) this.stats.structures++;
    this.boost(0.0065 + S.cellValue * 1.6e-9); this.bill(key, 'structure', S.name, whole ? S.cellValue : Math.round(S.cellValue * SCRAP), x, y, z, S.hero, S.note);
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
    const s = b.spec!, p = b.pos; this.emit({ t: 'vehicle', id: b.ref, body: b.id, pos: [p[0], p[1], p[2]], vel: [b.vel[0], b.vel[1], b.vel[2]], impulse, first: from === 0 });
    this.bill('v' + b.ref, 'vehicle', s.label, Math.round(s.value * to) - Math.round(s.value * from), p[0], p[1], p[2], false);
  }
  vehicleTotalled(b: Body): void {
    const s = b.spec!, r = this.rng, p = b.pos;
    if (s.explosive && !b.wet) this.fuse('vehicle', r.range(0.15, 0.8), 0, 0, 0, s.explosive.power, s.explosive.radius, b);
    else if (!b.wet && r.next() < 0.25) { b.burning = true; if (!this.over) this.fuse('vehicle', r.range(0.5, 3.2), 0, 0, 0, 1.15 + s.mass * 0.02, 11 + s.mass * 0.25, b); }
    if (this.over) return;
    const n = ++this.stats.vehicles; this.boost(0.022);
    if (n >= 5) this.bonus('b:pileup', `${n}-Vehicle Pile-Up`, BONUS.car * n * n, p[0], 6, p[2], 'Expect delays');
  }
  propHit(i: number, vx: number, vy: number, vz: number): void {
    const p = this.layout.props[i]; this.emit({ t: 'prop', id: i, pos: [p.x, p.y, p.z], vel: [vx, vy, vz] });
    if (this.over) return; this.stats.props++; this.bill('p' + i, 'prop', p.label, p.value, p.x, p.y + 2, p.z, false);
  }
  donutHit(b: Body): void { const d = this.layout.donut; this.bill('donut', 'donut', d.label, d.value, b.pos[0], b.pos[1], b.pos[2], true, 'Glaze everywhere'); }
  donutRolled(m: number, b: Body): void {
    if (this.over) return; const was = Math.floor(this.stats.donutMetres / 10); this.stats.donutMetres += m; const n = Math.floor(this.stats.donutMetres / 10);
    if (n > was && n >= 3) this.bonus('b:donut', `Donut Distance: ${n * 10} m`, BONUS.donut * n * 10, b.pos[0], b.pos[1] + 10, b.pos[2], 'Current world record');
  }
  satelliteDown(i: number): void {
    const s = this.layout.satellites[i], v = this.rocket.vel, value = Math.round(s.value * ORBITAL); this.satelliteHit[i] = 1; const n = ++this.stats.satellites;
    this.emit({ t: 'satellite', id: i, pos: [s.x, s.y, s.z], vel: [v[0], v[1], v[2]], value, label: s.label });
    this.emit({ t: 'explosion', kind: 'satellite', pos: [s.x, s.y, s.z], radius: s.r * 2.2, power: 0.6 + s.r * 0.05 });
    this.bill('o' + i, 'satellite', s.label, value, s.x, s.y, s.z, false, s.note);
    if (n >= 4) this.bonus('b:debris', `Orbital Debris Field (${n})`, BONUS.debris * (n - 3), s.x, s.y + 10, s.z, 'No GPS until further notice');
  }
  airborneDown(i: number): void {
    const a = this.layout.airborne[i], v = this.rocket.vel; this.airborneHit[i] = 1; this.emit({ t: 'airborne', id: i, pos: [a.x, a.y, a.z], vel: [v[0], v[1], v[2]], value: a.value, label: a.label });
    this.bill('a' + i, 'airborne', a.label, a.value, a.x, a.y, a.z, false, a.note);
  }
  collect(p: PickupDef): void {
    this.pickupTaken[p.id] = 1; const m = this.multiplier;
    if (p.type === 'x2' || p.type === 'x3' || p.type === 'x5') this.multiplier = Math.min(8, m + p.value);
    else if (p.type === 'half') this.multiplier = Math.max(0.5, Math.floor(m) / 2);
    else if (p.type === 'fuel') this.rocket.fuel = Math.min(1, this.rocket.fuel + p.value);
    else this.bill('b:cash', 'bonus', 'Deductible Waived', p.value, p.x, p.y, p.z, false, 'A clerical error in your favour');
    this.total = Math.round(this.damage * this.multiplier);
    this.emit({ t: 'pickup', id: p.id, type: p.type, pos: [p.x, p.y, p.z], label: p.label });
  }

  // ───────────── accounting ─────────────
  /** The crashbreaker's own blast does not recharge it: you have to hit something else first. */
  private boost(a: number): void { if (!this.over && this.impactStep >= 0 && this.step - this.wreck.boomAt > 45) this.boomMeter = Math.min(1, this.boomMeter + a); }
  resetMeter(): void { this.boomMeter = 0; this.boomReady = false; }
  /** A bonus whose total is recomputed as it grows. */
  private bonus(key: string, label: string, value: number, x: number, y: number, z: number, note?: string): void {
    const it = this.ledger.get(key); this.bill(key, 'bonus', label, value - (it ? it.value : 0), x, y, z, true, note); const now = this.ledger.get(key); if (now) { now.label = label; now.pos = [x, y, z]; }
  }
  private bill(key: string, kind: LedgerItem['kind'], label: string, add: number, x: number, y: number, z: number, hero: boolean, note?: string): void {
    if (this.over) return;
    let it = this.ledger.get(key); const first = !it; if (it && !add) return;
    if (!it) { it = { key, kind, label, note, value: 0, pos: [x, y, z] as Vec3, step: this.step, hero }; this.ledger.set(key, it); }
    it.value += add; this.damage += add;
    const k = this.billed.get(it); if (k === undefined) { this.billed.set(it, this.bills.length); this.bills.push({ item: it, add, first }); } else this.bills[k].add += add;
  }
  /** One 'damage' event per item per step. */
  private flush(): void {
    if (!this.bills.length) return;
    this.total = Math.round(this.damage * this.multiplier);
    for (const b of this.bills) this.emit({ t: 'damage', key: b.item.key, label: b.item.label, add: b.add, value: b.item.value, pos: [b.item.pos[0], b.item.pos[1], b.item.pos[2]], first: b.first });
    this.bills.length = 0; this.billed.clear();
  }
  setPhase(p: Phase): void { this.phase = p; this.phaseTime = 0; this.emit({ t: 'phase', phase: p }); }

  hash(): number {
    let h = 0x811c9dc5; const f = new Float64Array(1), u = new Uint32Array(f.buffer);
    const add = (x: number) => { f[0] = x; h = Math.imul(h ^ u[0], 0x01000193); h = Math.imul(h ^ u[1], 0x01000193); h ^= h >>> 15; };
    const r = this.rocket; r.pos.forEach(add); r.quat.forEach(add); add(r.fuel); add(this.damage); add(this.multiplier); add(this.timeScale); add(this.boomMeter); add(this.rng.state);
    for (const b of this.phys.bodies) { b.pos.forEach(add); b.quat.forEach(add); }
    for (const c of this.destruct.clusters) { c.pos.forEach(add); add(c.cells.length); }
    return h >>> 0;
  }
}
