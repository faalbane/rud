/**
 * The page's side of a tape: a simulation that is only looked at. What stands in here is what the worker's simulation had when it wrote the tape, and every object lives as long as the thing it describes, as in
 * the real one: the picture keeps lists by number and position and may hold on to a body for a while.
 */
import type { BodyKind, BodyState, CityLayout, ClusterState, Dent, DockView, DoomCause, FuelPool, GlobeView, InputFrame, LedgerItem, Material, OrbitalPiece, Phase, Quat, RocketState, RunStats, SimEvent, SpaceLayout, Start, Vec3, World } from '../types.ts';
import { EMPTY } from '../sim/empty.ts';
import { layoutOf, spaceLayout } from '../sim/places/index.ts';
import type { RecordingSim } from '../sim/sim.ts';
import { DOCK, DOOM, END, FIN, frame, GLOBE, ITEM, LANES, LOCK, NOTHING, ORIGIN, RECORD, RING, ROCKET, rows, STATS, VIEW, type Lane, type Part, type Rows, type Tape } from './tape.ts';

const T = { view: rows(VIEW), record: rows(RECORD), rocket: rows(ROCKET), stats: rows(STATS), origin: rows(ORIGIN), doom: rows(DOOM), dock: rows(DOCK), globe: rows(GLOBE), ring: rows(RING), lock: rows(LOCK), item: rows(ITEM) };
type Any = Record<string, unknown>;
type Open<X> = { -readonly [K in keyof X]: X[K] };
const v3 = (): Vec3 => [0, 0, 0], q4 = (): Quat => [0, 0, 0, 1];
const LANE = Object.entries(LANES) as [Lane, 1 | 2][];

export class Mirror implements RecordingSim {
  layout: CityLayout = EMPTY; readonly space: SpaceLayout; place = 0; aim = 0; scale = 1; crashLeft = -1; boomIn = 0; boomOf = 0; medal: 0 | 1 | 2 | 3 = 0; step = 0; time = 0; phase: Phase = 'orbit'; phaseTime = 0; sinceImpact = -1; timeScale = 1; multiplier = 1; damage = 0; total = 0;
  boomMeter = 0; boomReady = false; boomsUsed = 0; quake = 0; bipedAt = -1; world: World = 'orbit'; failsafes = 0; meltdownIn = -1; launchIn = -1; docked = false; fuelMax = 1; tli = 0; moonMeter = 0; crashSeconds = 0; settledStep = -1;
  readonly rocket: RocketState = { pos: v3(), prev: v3(), vel: v3(), quat: q4(), prevQuat: q4(), yaw: 0, pitch: 0, roll: 0, speed: 0, mach: 0, fuel: 1, burning: false, heat: 0, altKm: 0, wrecked: false, live: false };
  readonly stats: RunStats = { topSpeed: 0, impactSpeed: 0, impactPlace: '', vehicles: 0, structures: 0, collapsed: 0, props: 0, booms: 0, satellites: 0, biggestChain: 0, airtime: 0, donutMetres: 0, rams: 0, totalledTwice: 0 };
  origin = { lat: 0, lon: 0, turn: 0 }; doom: { cause: DoomCause; step: number } | null = null; dock: DockView | null = null; globe: GlobeView | null = null;
  cellAlive = new Uint8Array(0); cellCluster = new Uint16Array(0); vehicleAwake = new Uint8Array(0); vehicleWrecked = new Uint8Array(0); vehicleGlass = new Uint8Array(0); propGone = new Uint8Array(0);
  pickupTaken = new Uint8Array(0); spaceTaken = new Uint8Array(0); satelliteHit = new Uint8Array(0); airborneHit = new Uint8Array(0); visitorHit = new Uint8Array(0); lunarHit = new Uint8Array(0);
  readonly ledger = new Map<string, LedgerItem>(); clusters: ClusterState[] = []; bodies: BodyState[] = []; readonly orbital: OrbitalPiece[] = []; readonly pools: FuelPool[] = []; readonly frames: InputFrame[] = [];

  private f = new Float64Array(0); private n = 0; private words: string[] = []; private shapes: { keys: string[]; parts: Part[] }[] = []; private events: SimEvent[] = []; private items: LedgerItem[] = [];
  /** The boxes that come and go. */
  private readonly some = { doom: { cause: 'silo', step: 0 } as { cause: DoomCause; step: number }, dock: { distance: 0, closing: 0, closingMax: 0, rollRate: 0, targetRate: 0, rollError: 0, rollMax: 0, offAxis: 0, state: 'approach' } as DockView,
    globe: { at: v3(), atPrev: v3(), frame: q4(), framePrev: q4(), up: v3(), ahead: v3(), height: 0, lat: 0, lon: 0, range: 0, falling: false, ring: null, lock: null } as Open<GlobeView>, ring: { at: v3(), quat: q4() }, lock: { place: 0, angle: 0, bearing: 0, eta: 0, reach: false } };

  constructor(readonly start: Start, space: SpaceLayout = spaceLayout()) { this.space = space; }

  /** Makes all of this what it was in the worker when it wrote the tape. */
  read(t: Tape): void {
    this.f = new Float64Array(t.buf, 0, t.n); this.n = 0; for (const w of t.words) this.words.push(w);
    const at = this.place, self = this as unknown as Any; this.fill(self, T.view); this.fill(self, T.record); if (this.place !== at) this.layout = this.place ? layoutOf(this.place) : EMPTY;
    this.fill(this.rocket as unknown as Any, T.rocket); this.fill(this.stats as unknown as Any, T.stats); this.maybe(this.origin, T.origin); this.doom = this.maybe(this.some.doom, T.doom); this.dock = this.maybe(this.some.dock, T.dock);
    const g = this.maybe(this.some.globe, T.globe); if (g) { g.ring = this.maybe(this.some.ring, T.ring); g.lock = this.maybe(this.some.lock, T.lock); } this.globe = g;
    for (const [name, size] of LANE) this.lane(name, size);
    this.solids(); this.falling(); this.bills(); this.pieces(); this.puddles();
    for (let k = this.f[this.n++]; k > 0; k--) this.frames.push(frame(this.f[this.n++]));
    this.happened(); if (this.f[this.n++] !== FIN || this.n !== t.n) throw new Error('twin: a tape that does not end where it should'); this.f = NONE;
  }

  private fill(o: Any, t: Rows): void {
    const { f } = this; for (let i = 0; i < t.length; i++) { const name = t[i][0], k = t[i][1]; if (k === 'v') { const a = o[name] as number[]; for (let j = 0; j < a.length; j++) a[j] = f[this.n++]; } else { const v = f[this.n++]; o[name] = v === NOTHING ? undefined : k === 'n' ? v : k === 'b' ? v === 1 : this.words[v]; } }
  }
  private maybe<X>(box: X, t: Rows): X | null { if (!this.f[this.n++]) return null; this.fill(box as Any, t); return box; }

  private lane(name: Lane, size: 1 | 2): void {
    const { f } = this, fresh = f[this.n++]; if (fresh !== END) (this as unknown as Any)[name] = size === 2 ? new Uint16Array(fresh) : new Uint8Array(fresh); const a: Uint8Array | Uint16Array = this[name];
    for (;;) { const from = f[this.n++]; if (from === END) return; const k = f[this.n++], v = f[this.n++]; if (k === 1) a[from] = v; else a.fill(v, from, from + k); }
  }

  private solids(): void {
    const { f, words } = this; if (f[this.n++]) this.bodies = []; const l = this.bodies;
    for (;;) {
      const what = f[this.n++]; if (what === END) return; const i = what >> 2; let b = l[i]; if (!b) b = l[i] = { id: 0, kind: 'chunk', ref: 0, cell: -1, hx: 0, hy: 0, hz: 0, pos: v3(), prev: v3(), quat: q4(), prevQuat: q4(), vel: v3(), asleep: false, burning: false, mat: 'steel', crumple: 0, squash: 1, dents: undefined, lost: undefined, bend: undefined, hidden: false };
      let n = this.n; if (what & 1) { const p = b.pos, q = b.prev, a = b.quat, c = b.prevQuat, v = b.vel; p[0] = f[n]; p[1] = f[n + 1]; p[2] = f[n + 2]; q[0] = f[n + 3]; q[1] = f[n + 4]; q[2] = f[n + 5]; a[0] = f[n + 6]; a[1] = f[n + 7]; a[2] = f[n + 8]; a[3] = f[n + 9]; c[0] = f[n + 10]; c[1] = f[n + 11]; c[2] = f[n + 12]; c[3] = f[n + 13]; v[0] = f[n + 14]; v[1] = f[n + 15]; v[2] = f[n + 16]; n += 17; }
      if (what & 2) {
        const bits = f[n], names = f[n + 11], nd = f[n + 12]; b.asleep = (bits & 1) > 0; b.burning = (bits & 2) > 0; b.hidden = (bits & 4) > 0; b.hy = f[n + 1]; b.crumple = f[n + 2]; b.squash = f[n + 3]; b.lost = f[n + 4] === NOTHING ? undefined : f[n + 4]; b.bend = f[n + 5] === NOTHING ? undefined : f[n + 5];
        b.hx = f[n + 6]; b.hz = f[n + 7]; b.id = f[n + 8]; b.ref = f[n + 9]; b.cell = f[n + 10]; b.kind = words[Math.floor(names / 65536)] as BodyKind; b.mat = words[names % 65536] as Material; n += 13;
        if (nd < 0) b.dents = undefined; else { const D = (b.dents ??= []) as Dent[]; D.length = Math.min(D.length, nd); while (D.length < nd) D.push({ x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, depth: 0 }); for (const x of D) { x.x = f[n]; x.y = f[n + 1]; x.z = f[n + 2]; x.nx = f[n + 3]; x.ny = f[n + 4]; x.nz = f[n + 5]; x.depth = f[n + 6]; n += 7; } }
      }
      this.n = n;
    }
  }

  private falling(): void {
    const { f } = this; if (f[this.n++]) this.clusters = []; const l = this.clusters;
    for (;;) {
      const what = f[this.n++]; if (what === END) return; const i = what >> 1; let c = l[i]; if (!c) c = l[i] = { id: 0, struct: 0, cells: [], origin: v3(), pos: v3(), prev: v3(), quat: q4(), prevQuat: q4(), vel: v3(), done: false };
      if (what & 1) { const k = f[this.n++], { cells } = c; cells.length = Math.min(cells.length, k); for (let j = 0; j < k; j++) cells[j] = f[this.n++]; continue; }
      const { pos: p, prev: q, quat: a, prevQuat: b, vel: v, origin: g } = c, n = this.n; p[0] = f[n]; p[1] = f[n + 1]; p[2] = f[n + 2]; q[0] = f[n + 3]; q[1] = f[n + 4]; q[2] = f[n + 5]; a[0] = f[n + 6]; a[1] = f[n + 7]; a[2] = f[n + 8]; a[3] = f[n + 9]; b[0] = f[n + 10]; b[1] = f[n + 11]; b[2] = f[n + 12]; b[3] = f[n + 13]; v[0] = f[n + 14]; v[1] = f[n + 15]; v[2] = f[n + 16];
      c.done = f[n + 17] === 1; g[0] = f[n + 18]; g[1] = f[n + 19]; g[2] = f[n + 20]; c.id = f[n + 21]; c.struct = f[n + 22]; this.n = n + 23;
    }
  }

  private pieces(): void {
    const { f, orbital: l } = this; let { n } = this; const k = f[n++]; l.length = Math.min(l.length, k); while (l.length < k) l.push({ id: 0, sat: 0, pos: v3(), prev: v3(), vel: v3(), r: 0, landed: false });
    for (const o of l) { const p = o.pos, q = o.prev, v = o.vel; o.id = f[n++]; o.sat = f[n++]; p[0] = f[n++]; p[1] = f[n++]; p[2] = f[n++]; q[0] = f[n++]; q[1] = f[n++]; q[2] = f[n++]; v[0] = f[n++]; v[1] = f[n++]; v[2] = f[n++]; o.r = f[n++]; o.landed = f[n++] === 1; } this.n = n;
  }
  private puddles(): void {
    const { f, words, pools: l } = this; let { n } = this; const k = f[n++]; l.length = Math.min(l.length, k); while (l.length < k) l.push({ id: 0, x: 0, y: 0, z: 0, r: 0, state: 'wet', since: 0 });
    for (const o of l) { o.id = f[n++]; o.x = f[n++]; o.y = f[n++]; o.z = f[n++]; o.r = f[n++]; o.state = words[f[n++]] as FuelPool['state']; o.since = f[n++]; } this.n = n;
  }

  private bills(): void {
    const { f, items } = this; for (;;) {
      const i = f[this.n++]; if (i === END) return; let it = items[i]; const born = !it; if (!it) it = items[i] = { key: '', kind: 'bonus', label: '', note: undefined, value: 0, pos: v3(), step: 0, hero: false };
      this.fill(it as unknown as Any, T.item); const note = f[this.n++]; it.note = note === NOTHING ? undefined : this.words[note]; if (born) this.ledger.set(it.key, it);
    }
  }

  private happened(): void {
    const { f } = this; for (;;) {
      const what = f[this.n++]; if (what === END) return; if (what === -2) { this.shapes.push(JSON.parse(this.words[f[this.n++]]) as { keys: string[]; parts: Part[] }); continue; }
      const { keys, parts } = this.shapes[what], e: Any = {};
      for (let i = 0; i < keys.length; i++) { const p = parts[i]; let v: unknown; if (typeof p === 'number') { const a: number[] = []; for (let k = 0; k < p; k++) a.push(f[this.n++]); v = a; } else if (p === 'n') v = f[this.n++]; else if (p === 'b') v = f[this.n++] === 1; else if (p === 's') v = this.words[f[this.n++]]; else if (p === '0') v = null; else if (p === 'j') v = JSON.parse(this.words[f[this.n++]]); e[keys[i]] = v; }
      this.events.push(e as unknown as SimEvent);
    }
  }

  drain(): SimEvent[] { const e = this.events; this.events = []; return e; }
  /** The tape to be read next. */
  tape: Tape | null = null;
  /** Here a tick is whatever has been counted elsewhere since the last one, be it a step or six. */
  tick(): void { const t = this.tape; if (t) { this.tape = null; this.read(t); } }
  hash(): number { throw new Error('ask the worker'); }
  free(): void {}
}
const NONE = new Float64Array(0);
