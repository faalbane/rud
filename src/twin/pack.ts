/** The worker's side of a tape: writes down whatever is different from what it has told already. It compares and does not ask who changed what, so nothing in src/sim has to know about it, and the first tape of a run holds all that has happened until then. */
import type { ClusterState, LedgerItem, SimEvent } from '../types.ts';
import type { RecordingSim } from '../sim/sim.ts';
import { code, DOCK, DOOM, END, FIN, GLOBE, ITEM, LANES, LOCK, NOTHING, ORIGIN, RECORD, RING, ROCKET, rows, STATS, VIEW, type Lane, type Part, type Rows, type Tape } from './tape.ts';

const T = { view: rows(VIEW), record: rows(RECORD), rocket: rows(ROCKET), stats: rows(STATS), origin: rows(ORIGIN), doom: rows(DOOM), dock: rows(DOCK), globe: rows(GLOBE), ring: rows(RING), lock: rows(LOCK), item: rows(ITEM) };
/** Numbers kept of a body and of a cluster: 17 for where it is and how it moves, then the rest; a dent has seven, a cluster six more. */
const MOVE = 17, REST = 12, DENTS = 4, BODY = MOVE + REST + 1 + DENTS * 7, CLUSTER = MOVE + 6;
type Any = Readonly<Record<string, unknown>>;
type Row3 = ArrayLike<number>;

type Small = Uint8Array | Uint16Array;
/** What the page has of one list of small numbers; and both of them four bytes at a time, because nearly always nearly all of it is the same. */
interface Told { list: Small | null; has: Small; now4: Uint32Array; has4: Uint32Array }
const four = (a: Small): Uint32Array => (a.byteOffset % 4 ? new Uint32Array(0) : new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2));
interface Shape { keys: string[]; parts: Part[] }

export class Packer {
  private f = new Float64Array(16384); private n = 0; private words: string[] = []; private readonly known = new Map<string, number>(); private readonly shapes = new Map<string, Shape[]>(); private nShapes = 0; private readonly ids = new Map<Shape, number>();
  private readonly lanes = new Map<Lane, Told>(Object.keys(LANES).map((k) => [k as Lane, { list: null, has: new Uint8Array(0), now4: new Uint32Array(0), has4: new Uint32Array(0) }]));
  private bodies: unknown = null; private nBodies = 0; private B = new Float64Array(BODY * 128); private kinds: string[] = []; private mats: string[] = [];
  private clusters: unknown = null; private nClusters = 0; private C = new Float64Array(CLUSTER * 32); private cells: number[][] = [];
  private items: LedgerItem[] = []; private bill: { value: number; label: string; note: string | undefined; hero: boolean; step: number; x: number; y: number; z: number }[] = []; private frames = 0;

  constructor(private readonly sim: RecordingSim) {}

  /** What the page does not know yet, and these events with it. buf: a tape that has been read, to be written on again. */
  pack(events: readonly SimEvent[], buf?: ArrayBuffer | null): Tape {
    const { sim } = this; if (buf && buf.byteLength >= 65536) this.f = new Float64Array(buf); else if (!this.f.length) this.f = new Float64Array(16384); this.n = 0; this.words = [];
    this.put(sim as unknown as Any, T.view); this.put(sim as unknown as Any, T.record); this.put(sim.rocket as unknown as Any, T.rocket); this.put(sim.stats as unknown as Any, T.stats); this.maybe(sim.origin, T.origin); this.maybe(sim.doom, T.doom); this.maybe(sim.dock, T.dock);
    const g = sim.globe; this.maybe(g, T.globe); if (g) { this.maybe(g.ring, T.ring); this.maybe(g.lock, T.lock); }
    for (const [name, told] of this.lanes) this.lane(told, sim[name]);
    this.solids(); this.falling(); this.ledger(); this.pieces(); this.puddles();
    const F = sim.frames; this.room(F.length - this.frames + 1); this.f[this.n++] = F.length - this.frames; for (; this.frames < F.length; this.frames++) this.f[this.n++] = code(F[this.frames]);
    for (const e of events) this.event(e as unknown as Any); this.num(END); this.num(FIN);
    const out = { buf: this.f.buffer as ArrayBuffer, n: this.n, words: this.words }; this.f = NONE; return out;
  }

  // ───────────── plain things ─────────────
  private room(k: number): void { if (this.n + k <= this.f.length) return; const g = new Float64Array(Math.max(this.f.length * 2, this.n + k)); g.set(this.f.subarray(0, this.n)); this.f = g; }
  private num(x: number): void { this.room(1); this.f[this.n++] = x; }
  private word(s: string): number { let i = this.known.get(s); if (i === undefined) { i = this.known.size; this.known.set(s, i); this.words.push(s); } return i; }
  private put(o: Any, t: Rows): void {
    this.room(t.length * 4);
    for (let i = 0; i < t.length; i++) { const v = o[t[i][0]], k = t[i][1]; if (k === 'v') { const a = v as Row3; for (let j = 0; j < a.length; j++) this.f[this.n++] = a[j]; } else this.f[this.n++] = v === undefined ? NOTHING : k === 'n' ? (v as number) : k === 'b' ? +(v as boolean) : this.word(v as string); }
  }
  /** Something that is not always there. */
  private maybe(o: unknown, t: Rows): void { this.num(o ? 1 : 0); if (o) this.put(o as Any, t); }

  // ───────────── one small number for each cell, vehicle, tree ─────────────
  /** As runs of neighbours that have become the same: from, how many, what. A list that has been made anew (another place) begins with zeros on both sides. */
  private lane(told: Told, now: Small): void {
    if (told.list !== now) { told.list = now; told.has = now instanceof Uint16Array ? new Uint16Array(now.length) : new Uint8Array(now.length); told.now4 = four(now); told.has4 = four(told.has); this.num(now.length); } else this.num(END);
    const { has, now4, has4 } = told, k = 4 / now.BYTES_PER_ELEMENT, n = now.length; let i = 0;
    for (let w = 0; w < now4.length; w++) if (now4[w] !== has4[w]) { i = Math.max(i, w * k); const to = (w + 1) * k; while (i < to) i = now[i] === has[i] ? i + 1 : this.run(now, has, i, n); }
    i = Math.max(i, now4.length * k); while (i < n) i = now[i] === has[i] ? i + 1 : this.run(now, has, i, n); this.num(END);
  }
  /** Neighbours from i on that have become the same; says where they end. */
  private run(now: Small, has: Small, i: number, n: number): number { const v = now[i], from = i; do has[i++] = v; while (i < n && now[i] === v && has[i] !== v); this.room(3); this.f[this.n++] = from; this.f[this.n++] = i - from; this.f[this.n++] = v; return i; }

  // ───────────── what moves ─────────────
  private solids(): void {
    const l = this.sim.bodies, fresh = this.bodies !== l; this.num(fresh ? 1 : 0); if (fresh) { this.bodies = l; this.nBodies = 0; }
    if (l.length * BODY > this.B.length) { const g = new Float64Array(Math.max(this.B.length * 2, l.length * BODY)); g.set(this.B); this.B = g; } const { B } = this;
    for (let i = 0; i < l.length; i++) {
      const b = l[i], o = i * BODY, r = o + MOVE, p = b.pos, q = b.prev, a = b.quat, c = b.prevQuat, v = b.vel, d = b.dents, nd = d ? d.length : -1, bits = (b.asleep ? 1 : 0) + (b.burning ? 2 : 0) + (b.hidden ? 4 : 0), lost = b.lost ?? NOTHING, bend = b.bend ?? NOTHING, born = i >= this.nBodies;
      const moved = born || B[o] !== p[0] || B[o + 1] !== p[1] || B[o + 2] !== p[2] || B[o + 3] !== q[0] || B[o + 4] !== q[1] || B[o + 5] !== q[2] || B[o + 6] !== a[0] || B[o + 7] !== a[1] || B[o + 8] !== a[2] || B[o + 9] !== a[3]
        || B[o + 10] !== c[0] || B[o + 11] !== c[1] || B[o + 12] !== c[2] || B[o + 13] !== c[3] || B[o + 14] !== v[0] || B[o + 15] !== v[1] || B[o + 16] !== v[2];
      let other = born || B[r] !== bits || B[r + 1] !== b.hy || B[r + 2] !== b.crumple || B[r + 3] !== b.squash || B[r + 4] !== lost || B[r + 5] !== bend || B[r + 6] !== b.hx || B[r + 7] !== b.hz || B[r + 8] !== b.id || B[r + 9] !== b.ref || B[r + 10] !== b.cell || B[r + 12] !== nd || this.kinds[i] !== b.kind || this.mats[i] !== b.mat;
      for (let k = 0, s = r + 13; k < nd && !other; k++, s += 7) { const x = d![k]; other = B[s] !== x.x || B[s + 1] !== x.y || B[s + 2] !== x.z || B[s + 3] !== x.nx || B[s + 4] !== x.ny || B[s + 5] !== x.nz || B[s + 6] !== x.depth; }
      if (!moved && !other) continue; this.room(BODY + 4); this.f[this.n++] = i * 4 + (moved ? 1 : 0) + (other ? 2 : 0);
      if (moved) { B[o] = p[0]; B[o + 1] = p[1]; B[o + 2] = p[2]; B[o + 3] = q[0]; B[o + 4] = q[1]; B[o + 5] = q[2]; B[o + 6] = a[0]; B[o + 7] = a[1]; B[o + 8] = a[2]; B[o + 9] = a[3]; B[o + 10] = c[0]; B[o + 11] = c[1]; B[o + 12] = c[2]; B[o + 13] = c[3]; B[o + 14] = v[0]; B[o + 15] = v[1]; B[o + 16] = v[2]; const { f, n } = this; for (let k = 0; k < MOVE; k++) f[n + k] = B[o + k]; this.n += MOVE; }
      if (other) {
        if (nd > DENTS) throw new Error('a body with more dents than there is room for'); B[r] = bits; B[r + 1] = b.hy; B[r + 2] = b.crumple; B[r + 3] = b.squash; B[r + 4] = lost; B[r + 5] = bend; B[r + 6] = b.hx; B[r + 7] = b.hz; B[r + 8] = b.id; B[r + 9] = b.ref; B[r + 10] = b.cell; B[r + 12] = nd; this.kinds[i] = b.kind; this.mats[i] = b.mat;
        for (let k = 0, s = r + 13; k < nd; k++, s += 7) { const x = d![k]; B[s] = x.x; B[s + 1] = x.y; B[s + 2] = x.z; B[s + 3] = x.nx; B[s + 4] = x.ny; B[s + 5] = x.nz; B[s + 6] = x.depth; }
        const w = this.word(b.kind), m = this.word(b.mat), { f, n } = this, all = REST + 1 + Math.max(0, nd) * 7; for (let k = 0; k < all; k++) f[n + k] = B[r + k]; f[n + 11] = w * 65536 + m; this.n += all;
      }
    }
    this.nBodies = l.length; this.num(END);
  }

  // ───────────── what falls ─────────────
  private falling(): void {
    const l = this.sim.clusters, fresh = this.clusters !== l; this.num(fresh ? 1 : 0); if (fresh) { this.clusters = l; this.nClusters = 0; this.cells = []; }
    if (l.length * CLUSTER > this.C.length) { const g = new Float64Array(Math.max(this.C.length * 2, l.length * CLUSTER)); g.set(this.C); this.C = g; } const { C } = this;
    for (let i = 0; i < l.length; i++) {
      const c: ClusterState = l[i], o = i * CLUSTER, born = i >= this.nClusters, { pos: p, prev: q, quat: a, prevQuat: b, vel: v, origin: g } = c, done = +c.done; if (born) this.cells[i] = [];
      if (born || C[o] !== p[0] || C[o + 1] !== p[1] || C[o + 2] !== p[2] || C[o + 3] !== q[0] || C[o + 4] !== q[1] || C[o + 5] !== q[2] || C[o + 6] !== a[0] || C[o + 7] !== a[1] || C[o + 8] !== a[2] || C[o + 9] !== a[3] || C[o + 10] !== b[0] || C[o + 11] !== b[1] || C[o + 12] !== b[2] || C[o + 13] !== b[3] || C[o + 14] !== v[0] || C[o + 15] !== v[1] || C[o + 16] !== v[2]
        || C[o + 17] !== done || C[o + 18] !== g[0] || C[o + 19] !== g[1] || C[o + 20] !== g[2] || C[o + 21] !== c.id || C[o + 22] !== c.struct) {
        C[o] = p[0]; C[o + 1] = p[1]; C[o + 2] = p[2]; C[o + 3] = q[0]; C[o + 4] = q[1]; C[o + 5] = q[2]; C[o + 6] = a[0]; C[o + 7] = a[1]; C[o + 8] = a[2]; C[o + 9] = a[3]; C[o + 10] = b[0]; C[o + 11] = b[1]; C[o + 12] = b[2]; C[o + 13] = b[3]; C[o + 14] = v[0]; C[o + 15] = v[1]; C[o + 16] = v[2];
        C[o + 17] = done; C[o + 18] = g[0]; C[o + 19] = g[1]; C[o + 20] = g[2]; C[o + 21] = c.id; C[o + 22] = c.struct; this.room(CLUSTER + 1); this.f[this.n++] = i * 2; for (let k = 0; k < CLUSTER; k++) this.f[this.n++] = C[o + k];
      }
      const has = this.cells[i], now = c.cells; let same = has.length === now.length; for (let k = 0; same && k < now.length; k++) same = has[k] === now[k];
      if (!same) { this.room(now.length + 2); this.f[this.n++] = i * 2 + 1; this.f[this.n++] = now.length; has.length = now.length; for (let k = 0; k < now.length; k++) this.f[this.n++] = has[k] = now[k]; }
    }
    this.nClusters = l.length; this.num(END);
  }

  // ───────────── a handful of things in space, a few puddles: all of them every time ─────────────
  private pieces(): void {
    const l = this.sim.orbital; this.room(l.length * 13 + 1); const { f } = this; let { n } = this; f[n++] = l.length;
    for (let i = 0; i < l.length; i++) { const o = l[i], p = o.pos, q = o.prev, v = o.vel; f[n++] = o.id; f[n++] = o.sat; f[n++] = p[0]; f[n++] = p[1]; f[n++] = p[2]; f[n++] = q[0]; f[n++] = q[1]; f[n++] = q[2]; f[n++] = v[0]; f[n++] = v[1]; f[n++] = v[2]; f[n++] = o.r; f[n++] = +o.landed; } this.n = n;
  }
  private puddles(): void {
    const l = this.sim.pools; this.room(l.length * 7 + 1); const { f } = this; let { n } = this; f[n++] = l.length;
    for (let i = 0; i < l.length; i++) { const o = l[i]; f[n++] = o.id; f[n++] = o.x; f[n++] = o.y; f[n++] = o.z; f[n++] = o.r; f[n++] = this.word(o.state); f[n++] = o.since; } this.n = n;
  }

  // ───────────── what it costs ─────────────
  private ledger(): void {
    const L = this.sim.ledger, { items, bill } = this; if (L.size !== items.length) { let i = 0; for (const it of L.values()) items[i++] = it; }
    for (let i = 0; i < items.length; i++) {
      const it = items[i], p = it.pos, t = (bill[i] ??= { value: NaN, label: '', note: undefined, hero: false, step: 0, x: 0, y: 0, z: 0 }); if (t.value === it.value && t.label === it.label && t.note === it.note && t.hero === it.hero && t.step === it.step && t.x === p[0] && t.y === p[1] && t.z === p[2]) continue;
      t.value = it.value; t.label = it.label; t.note = it.note; t.hero = it.hero; t.step = it.step; t.x = p[0]; t.y = p[1]; t.z = p[2]; this.num(i); this.put(it as unknown as Any, T.item); this.num(it.note === undefined ? NOTHING : this.word(it.note));
    }
    this.num(END);
  }

  // ───────────── what has happened ─────────────
  /** Events come in a few dozen shapes, and new ones may come with every season: whoever sends the first of a shape describes it, afterwards its number and the values are enough. */
  private event(e: Any): void {
    const s = this.shape(e), { keys, parts } = s; this.num(this.ids.get(s)!);
    for (let i = 0; i < keys.length; i++) { const v = e[keys[i]], p = parts[i]; if (typeof p === 'number') { this.room(p); const a = v as Row3; for (let k = 0; k < p; k++) this.f[this.n++] = a[k]; } else if (p === 'n') this.num(v as number); else if (p === 'b') this.num(+(v as boolean)); else if (p === 's') this.num(this.word(v as string)); else if (p === 'j') this.num(this.word(JSON.stringify(v))); }
  }
  private shape(e: Any): Shape {
    const t = e.t as string; let l = this.shapes.get(t); if (!l) this.shapes.set(t, (l = []));
    next: for (const s of l) { let i = 0; for (const k in e) { if (s.keys[i] !== k || s.parts[i] !== part(e[k])) continue next; i++; } if (i === s.keys.length) return s; }
    const s: Shape = { keys: Object.keys(e), parts: [] }; for (const k of s.keys) s.parts.push(part(e[k])); l.push(s); this.ids.set(s, this.nShapes++); this.num(-2); this.num(this.word(JSON.stringify(s))); return s;
  }
}
const NONE = new Float64Array(0);
const part = (v: unknown): Part => (typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : typeof v === 'string' ? 's' : v === undefined ? 'u' : v === null ? '0' : Array.isArray(v) && numbers(v) ? v.length : 'j');
const numbers = (a: readonly unknown[]): boolean => { for (let i = 0; i < a.length; i++) if (typeof a[i] !== 'number') return false; return true; };
