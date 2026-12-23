/**
 * Dry run of a replay for the film crew: the same deterministic sim, nobody watching. Afterwards the whole future is known, so cameras
 * can stand where things are going to happen. Can be done in slices while the opening is already on screen.
 */
import { INPUT_EVERY, SIM_DT } from '../config.ts';
import type { InputFrame, Phase, PlaceLayout, SimEvent, Start, Vec3, World } from '../types.ts';
import { cellCenter } from '../sim/city.ts';
import { EMPTY } from '../sim/empty.ts';
import { layoutOf } from '../sim/places/index.ts';
import { replayInput } from '../sim/replay.ts';
import { createSim, physicsReady, type RecordingSim } from '../sim/sim.ts';

/** What a shot can be about. */
export type MomentKind = 'visitor' | 'satellite' | 'dock' | 'flyby' | 'impact' | 'boom' | 'blast' | 'fall' | 'crush' | 'pileup' | 'ram' | 'orbital' | 'ring' | 'slam' | 'launch' | 'moon' | 'core' | 'wave';
export interface Moment {
  kind: MomentKind; step: number; pos: Vec3; world: World;
  /** Radius of the thing worth seeing, metres. */
  size: number;
  /** How much it deserves screen time. */
  weight: number;
  /** satellite, cluster, body or piece id; of a wave: the vehicle in front. */
  id: number;
  /** Which way the thing it is about was going, if that is not the ship. */
  dir?: Vec3;
}
/** A piece of building on its way down. path = centre every PATH steps. */
export interface Fall { id: number; s: number; cells: number; from: number; to: number; hit: number; half: number; path: number[] }
export const PATH = 2;
/** Steps: a tank lasts three minutes, with the ring ship on four and a half, then the dive and the crash. */
const LONGEST = 60 * 330, NTH = 3;

/** How much a bang is worth on screen, on top of what it costs. */
const BANG: Partial<Record<string, number>> = { reactor: 9, tnt: 6, core: 9, fireworks: 3.5, orbital: 3, tank: 3, gas: 2.4, propane: 2, lunar: 2.5, transformer: 1.5, vehicle: 0.6 };

/** What a dry run somewhere else (src/twin) has found out so far. way: position, speed and scale of time, seven numbers a step; bills: step, money, where, house, six each. */
export interface Known { n: number; done: boolean; impact: number; lost: number; doom: number; lunar: number; arrive: number; ringFrom: number; place: number; way: Float32Array<ArrayBuffer>; bills: Float64Array<ArrayBuffer>; ring: number[]; dirt: number[]; phases: { step: number; phase: Phase }[]; falls: Fall[]; moments: Moment[] }

/** Docking happens in orbit, whatever the sim calls it. */
export const worldOf = (sim: { phase: Phase; world: World }): World => (sim.phase === 'docking' ? 'orbit' : sim.world);

export class Scout {
  /** Steps recorded. After `done`, state of the world exists for steps 0..n-1. */
  n = 0; done = false; impact = -1; /** Step at which the wreck was gone: sunk. */ lost = -1; doom = -1; lunar = -1; /** Step at which the globe becomes a city. */ arrive = -1;
  /** The place it came down in. Empty until then. */ layout: PlaceLayout = EMPTY;
  /** Somebody else is at it: nothing is done here until he says what he has found out, or that he will not come back. */ away = false; /** He has not: it is begun again here, and nobody must wait for it. */ late = false;
  readonly pos = new Float32Array(LONGEST * 3); readonly vel = new Float32Array(LONGEST * 3); readonly scale = new Float32Array(LONGEST);
  readonly phases: { step: number; phase: Phase }[] = []; readonly falls = new Map<number, Fall>(); readonly moments: Moment[] = [];
  /** The ring ship on the loose: x, y, z per step from ringFrom on, until it lies down. */
  readonly ring: number[] = []; ringFrom = -1;
  /** Where smoke and dust will come from: x, y, z, radius, step. */
  readonly dirt: number[] = [];
  private bills: { step: number; add: number; x: number; y: number; z: number; /** Part of a house: its bill is written at its middle, whatever broke. */ house: boolean }[] = []; private raw: Moment[] = []; private cars: { step: number; x: number; z: number }[] = []; /** Waves on their way: the vehicle in front, how many. */ private leads = new Map<number, number>(); private sim: RecordingSim | null = null; private readonly last: number;

  constructor(private readonly from: Start | PlaceLayout, private readonly frames: readonly InputFrame[]) { this.last = frames.length * INPUT_EVERY + 1200; }

  /** Down at the edge of the air without a physics engine (it is still loading): not a step further. */
  private get waits(): boolean { let s = this.sim; if (!s) { s = this.sim = createSim(this.from); this.layout = s.layout; } return s.phase === 'orbit' && !!s.globe && s.rocket.pos[1] < 1100 && !physicsReady(); }
  /** Simulate for about `ms` milliseconds or up to a step. Returns true when there is nothing left to find out. */
  work(ms: number, until = Infinity): boolean {
    if (this.away) return this.done; const t = performance.now(); while (!this.done && this.n < until && !this.waits && performance.now() - t < ms) this.tick(); return this.done;
  }
  dispose(): void { this.sim?.free(); this.sim = null; }

  private tick(): void {
    const sim = this.sim!, k = this.n * 3, R = sim.rocket; this.scale[this.n] = sim.timeScale; for (let i = 0; i < 3; i++) { this.pos[k + i] = R.pos[i]; this.vel[k + i] = R.vel[i]; }
    this.n++; sim.tick(replayInput(this.frames, sim.step)); for (const e of sim.drain()) this.note(e, sim);
    if (this.impact < 0 && sim.sinceImpact >= 0) this.impact = this.n; if (this.impact >= 0 && this.lost < 0 && !sim.rocket.live) this.lost = this.n; if (this.doom < 0 && sim.doom) this.doom = this.n;
    if (this.n % PATH === 0) for (const c of sim.clusters) if (!c.done) { const f = this.falls.get(c.id); if (f) f.path.push(c.pos[0], c.pos[1], c.pos[2]); }
    if (this.impact >= 0 && this.ring.length < 9000) for (const b of sim.bodies) if (b.kind === 'ring' && !b.hidden && !b.asleep) { if (this.ringFrom < 0) this.ringFrom = this.n; this.ring.push(b.pos[0], b.pos[1], b.pos[2]); }
    if (sim.phase === 'settled' || this.n >= Math.min(LONGEST, this.last)) { this.done = true; this.wrapUp(); this.dispose(); }
  }
  private note(e: SimEvent, sim: RecordingSim): void {
    const step = this.n, world = worldOf(sim), add = (kind: MomentKind, p: Vec3, size: number, weight: number, id = -1, dir?: Vec3) => this.raw.push({ kind, step, pos: [p[0], p[1], p[2]], world, size, weight, id, dir: dir && [dir[0], 0, dir[2]] });
    switch (e.t) {
      case 'phase': this.phases.push({ step, phase: e.phase }); if (e.phase === 'lunar') this.lunar = step; break;
      case 'arrive': this.arrive = step; this.layout = sim.layout; break;
      case 'satellite': { const s = sim.space.satellites[e.id]; add('satellite', e.pos, s.r, 1.5 + Math.log10(1 + e.value / 1e7) * 2.2, e.id); break; }
      case 'dock': if (e.state === 'contact') add('dock', e.pos, 45, 9); break;
      case 'wave': this.leads.set(e.lead, e.n); break; // worth seeing once the one in front gets it, wherever that is
      case 'impact': add(world === 'moon' ? 'moon' : 'impact', e.pos, 24, 30); this.dirt.push(...e.pos, 34, step); break;
      case 'visitor': add('visitor', e.pos, 26, 16, e.id); break; // nobody will believe it without footage
      case 'boom': add('boom', e.pos, 34, 5); this.dirt.push(...e.pos, 34, step); break;
      case 'explosion': if (e.radius > 11 && e.kind !== 'fuel' && e.kind !== 'satellite') { if (world === 'moon' && e.radius > 300) add('core', e.pos, 260, 40); else add('blast', e.pos, e.radius, (BANG[e.kind] ?? 1) * Math.min(1.6, 0.35 + e.power * 0.32)); } if (e.radius > 9) this.dirt.push(...e.pos, e.radius * 0.95, step); break;
      case 'cluster': { const S = this.layout.structures[e.s], c = sim.clusters.find((q) => q.id === e.id); let lo = 1e9, hi = -1e9; const p: Vec3 = [0, 0, 0]; if (c) for (const g of c.cells) { cellCenter(S, g - S.cell0, p); lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
        this.falls.set(e.id, { id: e.id, s: e.s, cells: e.cells, from: step, to: step + 200, hit: -1, half: Math.max(8, (hi - lo + S.sy) / 2), path: [...e.pos] }); break; }
      case 'clusterHit': { const f = this.falls.get(e.id); if (f && e.crushed > 0) { if (f.hit < 0) f.hit = step; this.dirt.push(...e.pos, Math.min(40, 12 + e.crushed * 1.5), step); } break; }
      case 'clusterEnd': { const f = this.falls.get(e.id); if (f) { f.to = step; if (f.cells > 20) this.dirt.push(e.pos[0], 12, e.pos[2], Math.min(60, 20 + f.cells * 0.16), step); } break; }
      case 'vehicle': { this.cars.push({ step, x: e.pos[0], z: e.pos[2] }); const n = this.leads.get(e.id); if (n) { this.leads.delete(e.id); add('wave', e.pos, 22, 3 + Math.min(2.5, n * 0.15), e.id, e.vel); } const b = sim.bodies.find((q) => q.id === e.body); if (b && b.squash < 0.75 && b.pos[1] < 20) add('crush', e.pos, 5, 1.2 + 2.4 * (1 - b.squash), e.body); break; }
      case 'contact': if (e.ram && e.strength > 0.55 && e.pos[1] < 14 && this.impact >= 0 && step > this.impact + 20) { const [v, dir] = this.liveliest(sim, e.pos, 14); if (v > 7) add('ram', e.pos, 6, (2.2 + 2.6 * Math.min(1.2, e.strength)) * Math.min(1.25, 0.4 + v / 25), -1, dir); } break; // two lorries leaning on each other weigh a lot and are no picture
      case 'orbitalHit': add('orbital', e.pos, 22, 3.5 + Math.min(4, Math.log10(1 + e.energy / 1e8)), e.id); break;
      case 'silo': if (e.state === 'launch') add('launch', e.pos, 30, 24); break;
      case 'slam': if (e.strength > 0.45) add('slam', e.pos, 16, 1 + e.strength * 1.6); break;
      case 'damage': if (e.key[0] !== 'b' || e.key === 'b:ship') this.bills.push({ step, add: e.add, x: e.pos[0], y: e.pos[1], z: e.pos[2], house: e.key[0] === 's' }); break;
    }
  }

  /** The fastest thing near a point: how fast, and which way. */
  private liveliest(sim: RecordingSim, p: Vec3, r: number): [number, Vec3] {
    let v = 0; const d: Vec3 = [0, 0, 0]; for (const b of sim.bodies) if ((b.kind === 'vehicle' || b.kind === 'rocket') && !b.hidden && Math.abs(b.pos[0] - p[0]) < r && Math.abs(b.pos[2] - p[2]) < r) { const k = Math.hypot(b.vel[0], b.vel[1], b.vel[2]); if (k > v) { v = k; d[0] = b.vel[0]; d[2] = b.vel[2]; } } return [v, d];
  }

  /** Merge echoes of the same thing and price what is left. */
  private wrapUp(): void {
    for (const f of this.falls.values()) { // the picture is the moment it lands, not the moment it lets go
      if (f.cells < 24) continue; const step = f.hit > 0 ? Math.max(f.hit, f.from + 24) : f.to, S = this.layout.structures[f.s], p = this.fall(f, step, [0, 0, 0]); this.raw.push({ kind: 'fall', step, pos: p, world: 'city', size: Math.min(90, f.half + Math.max(S.nx * S.sx, S.nz * S.sz) * 0.3), weight: 1.6 + Math.min(5, f.cells / 45) + (S.hero ? 1.5 : 0), id: f.id });
    }
    for (const m of this.raw) if (m.kind === 'wave') { let n = 0; for (const c of this.cars) if (c.step >= m.step - 4 && c.step < m.step + 50 && Math.hypot(c.x - m.pos[0], c.z - m.pos[2]) < 24) n++; const v = m.dir ? Math.hypot(m.dir[0], m.dir[2]) : 0; m.weight *= Math.min(1, n / 7) * Math.min(1, Math.max(0, (v - 5) / 12)); } // a bus that leans on the car before it is no picture
    { // the liveliest half second on the road
      let best = 0, at = 0; const C = this.cars; for (let i = 0; i < C.length; i += NTH) { let n = 0; for (let j = i; j < C.length && C[j].step - C[i].step < 34; j++) if (Math.hypot(C[j].x - C[i].x, C[j].z - C[i].z) < 34) n++; if (n > best) { best = n; at = i; } }
      if (best >= 7) this.raw.push({ kind: 'pileup', step: C[at].step + 6, pos: [C[at].x, 2, C[at].z], world: 'city', size: 22, weight: 1.5 + Math.min(4, best * 0.14), id: -1 });
    }
    if (this.ringFrom >= 0 && this.ring.length > 180) { const m = this.ring.length / 3; for (const u of [0.22, 0.6]) { const i = Math.floor(m * u) * 3; this.raw.push({ kind: 'ring', step: this.ringFrom + i / 3, pos: [this.ring[i], this.ring[i + 1], this.ring[i + 2]], world: this.lunar >= 0 ? 'moon' : 'city', size: 46, weight: 9, id: -1 }); } }
    for (const m of this.raw) { let v = 0; for (const b of this.bills) if (b.step >= m.step - 12 && b.step <= m.step + 45 && Math.hypot(b.x - m.pos[0], b.z - m.pos[2]) < m.size + 45) v += b.add; m.weight += 1.7 * Math.log10(1 + v / 1.5e7); }
    this.raw.sort((a, b) => b.weight - a.weight); const must = (m: Moment) => m.kind === 'impact' || m.kind === 'moon' || m.kind === 'core' || m.kind === 'launch'; for (const m of this.raw) if (must(m) || !this.moments.some((q) => q.world === m.world && (Math.abs(q.step - m.step) < 26 || (Math.abs(q.step - m.step) < 60 && Math.hypot(q.pos[0] - m.pos[0], q.pos[2] - m.pos[2]) < 45)))) this.moments.push(m);
  }

  /** All of it, for somebody who is not here. Whoever adds a field to a scout adds it here, too: tests/relay.test.ts looks. */
  tell(): Known {
    const { n, bills: B, falls, layout, done, impact, lost, doom, lunar, arrive, ringFrom, ring, dirt, phases, moments } = this, way = new Float32Array(n * 7), bills = new Float64Array(B.length * 6); way.set(this.pos.subarray(0, n * 3)); way.set(this.vel.subarray(0, n * 3), n * 3); way.set(this.scale.subarray(0, n), n * 6);
    B.forEach((b, i) => bills.set([b.step, b.add, b.x, b.y, b.z, +b.house], i * 6)); return { n, done, impact, lost, doom, lunar, arrive, ringFrom, place: layout === EMPTY ? 0 : layout.def.n, way, bills, ring, dirt, phases, falls: [...falls.values()], moments };
  }
  learn(k: Known): void {
    const { n, way, bills: B } = k; this.wipe(); this.n = n; this.done = k.done; this.impact = k.impact; this.lost = k.lost; this.doom = k.doom; this.lunar = k.lunar; this.arrive = k.arrive; this.ringFrom = k.ringFrom; this.layout = k.place ? layoutOf(k.place) : EMPTY; this.pos.set(way.subarray(0, n * 3)); this.vel.set(way.subarray(n * 3, n * 6)); this.scale.set(way.subarray(n * 6));
    for (const x of k.ring) this.ring.push(x); for (const x of k.dirt) this.dirt.push(x); this.phases.push(...k.phases); this.moments.push(...k.moments); for (const f of k.falls) this.falls.set(f.id, f); for (let i = 0; i < B.length; i += 6) this.bills.push({ step: B[i], add: B[i + 1], x: B[i + 2], y: B[i + 3], z: B[i + 4], house: B[i + 5] > 0 });
  }
  /** He will not come back: from the beginning, here, unless he had said everything. */
  home(): void { this.away = false; if (this.done) return; this.late = true; this.wipe(); this.n = 0; this.impact = this.lost = this.doom = this.lunar = this.arrive = this.ringFrom = -1; this.layout = EMPTY; }
  private wipe(): void { this.dispose(); this.ring.length = this.dirt.length = this.phases.length = this.moments.length = this.bills.length = this.raw.length = this.cars.length = 0; this.falls.clear(); this.leads.clear(); }

  /** Metres the rocket or the wreck covers between two steps; on its way to the bottom of the sea nobody sees it move. */
  travel(from: number, to: number): number { let d = 0; const P = this.pos; for (let i = Math.max(1, from); i < Math.min(to, this.n, this.lost < 0 ? 1e9 : this.lost); i++) { const k = i * 3; d += Math.min(12, Math.hypot(P[k] - P[k - 3], P[k + 1] - P[k - 2], P[k + 2] - P[k - 1])); } return d; }
  /** The spot in the street where most money is lost between two steps, null if nothing much is. */
  dearest(from: number, to: number): { step: number; pos: Vec3 } | null {
    const B = this.bills.filter((b) => b.step >= from + 14 && b.step < to - 14 && b.y < 30 && !b.house).sort((a, b) => b.add - a.add).slice(0, 40); let best = 6e5, at = -1; B.forEach((b, i) => { let v = 0; for (const q of B) if (Math.hypot(q.x - b.x, q.z - b.z) < 26) v += q.add; if (v > best) { best = v; at = i; } }); return at < 0 ? null : { step: B[at].step, pos: [B[at].x, 2.6, B[at].z] };
  }
  /** Between two steps: where the `len` steps begin in which most gets broken, and the wreck is on its way. */
  busiest(from: number, to: number, len: number): number {
    if (to - from <= len) return from; let at = from, best = -1; for (let a = from; a <= to - len; a += 6) { let v = 0; for (const b of this.bills) if (b.step >= a && b.step < a + len) v += Math.log10(1 + b.add / 2e4); v += Math.min(60, this.travel(a, a + len)) * 0.15; if (v > best + 0.5) { best = v; at = a; } } return at;
  }
  /** Rocket or wreck at a fractional step. */
  ship(s: number, out: Vec3): Vec3 { const a = Math.max(0, Math.min(this.n - 2, s)), i = Math.floor(a), t = a - i, k = i * 3, P = this.pos; for (let q = 0; q < 3; q++) out[q] = P[k + q] + (P[k + 3 + q] - P[k + q]) * (i + 1 === this.arrive ? 0 : t); return out; }
  /** Centre of a falling piece. */
  fall(f: Fall, s: number, out: Vec3): Vec3 { const n = f.path.length / 3, a = Math.max(0, Math.min(n - 1.001, (s - f.from) / PATH)), i = Math.floor(a), t = a - i, k = i * 3, P = f.path; if (n < 2) { for (let q = 0; q < 3; q++) out[q] = P[q]; return out; } for (let q = 0; q < 3; q++) out[q] = P[k + q] + (P[k + 3 + q] - P[k + q]) * t; return out; }
  /** Centre of the rolling ring. */
  wheel(s: number, out: Vec3): Vec3 { const n = this.ring.length / 3, i = Math.max(0, Math.min(n - 1, Math.round(s - this.ringFrom))) * 3; for (let q = 0; q < 3; q++) out[q] = this.ring[i + q]; return out; }
  phaseAt(s: number): Phase { let p: Phase = 'orbit'; for (const q of this.phases) if (q.step <= s) p = q.phase; return p; }
  /** First step of a phase, -1 if it never came. */
  start(p: Phase): number { return this.phases.find((q) => q.phase === p)?.step ?? -1; }
  /** Real seconds between two steps at a given playback rate per step. */
  static seconds(rate: Float32Array, from: number, to: number): number { let t = 0; for (let i = from; i < to; i++) t += SIM_DT / rate[i]; return t; }
}
