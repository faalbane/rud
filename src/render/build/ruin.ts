/**
 * What stays behind where a building stood. Over every column of cells whose ground floor is gone lies a mound that follows from how much has come down there (a height field, written as quads into rows of tQuad kept for it),
 * and on it floors, slabs, beams and blocks of every size; at the edge of the plot stand the stumps of the facade. The mound swells in the shader from one state to the next (MODE.ruin); what lies on it rides on a row of tXf per column.
 * Where the wreck ploughs through, it makes room.
 */
import type { SimView, StructureDef } from '../../types.ts';
import { onFace } from './dress.ts';
import { MODE } from './glsl.ts';
import { d0, d1, d2, dice } from './styles.ts';
import { type Block, cellOn, colour, FACES, has, local, pack, type Pen, type Placed, SIDES } from './town.ts';
import { GROUPS, type Store, W } from './store.ts';
import { BOTTOM, FLAT, REACH, SLOPE, Way } from './way.ts';

/** Rows of tQuad (1024 texels) for the mounds: eight patches of 4 x 4 quads each. */
export const RUIN_ROWS = 112; const N = 4, PER = 8, FLOATS = 4096, SWELL = 0.9, RISE = 0.6, AGAIN = 0.4, SINK = 1.3, TRAIL = 96;
/** Texels of the mounds, and how they get to the card. */
export interface Patches { /** Number of the first quad. */ first: number; readonly data: Float32Array; send(row: number, rows: number, data: Float32Array): void; /** Smallest and largest x, y, z of the meshlet that begins with this quad. */ box(first: number): Float32Array | null; }
type Kind = 'frame' | 'glass' | 'brick' | 'wood' | 'scrap';
interface Column { slot: number; x: number; z: number; /** In the world. */ wx: number; wz: number; ref: number; up: number; /** Height of the mound there, and how far it is lifted now. */ h: number; y: number; /** What lies there: how far it reaches, its highest edge, how deep it has to go to be out of the way, how deep it is now, and whether it makes room for the lens. */ r: number; top: number; deep: number; down: number; low: boolean; }
interface Point { readonly x: number; readonly y: number; readonly z: number }
interface Ruin { b: Block; kind: Kind; /** Patches along x and z: the footprint and one ring around it. */ nx: number; nz: number; X: Float32Array; Z: Float32Array; h: Float32Array; from: Float32Array; open: Uint8Array; /** Columns that have opened; the first `ready` of them are in the shape of the mound already and wait for what lies on it. */ fresh: number[]; ready: number; fallen: number; columns: number; row: number; slot: number; t: number; wait: number; dirty: boolean; lying: Column[]; /** x, z, radius, top of the large pieces. */ tops: number[]; /** The largest of them, metres across, for the lens: x, z, radius, highest edge, column in `lying` (rubble.ts). */ plates: number[]; /** x, z, radius of everything that can be pushed aside. */ loose: { p: Placed; x: number; z: number; r: number }[]; high: number; core: boolean; }
/** What a slot of the falling pieces is to this file: 0..999, -1 = none left. */
export interface Slots { take(): number; /** Raises what rides on it. */ lift(slot: number, y: number): void; /** The factor of a mound, 0..1. */ swell(slot: number, k: number): void; cell(slot: number): number; /** Windows out, soot on the rest. */ dirty(slot: number): void; /** Nothing stands here. */ free(x: number, z: number): boolean; }

const smooth = (t: number): number => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }, ALWAYS_UP = -0.35;
const GREY = [pack(0.33, 0.325, 0.31), pack(0.26, 0.255, 0.245), pack(0.40, 0.385, 0.355), pack(0.30, 0.285, 0.26)], FLOOR = [pack(0.10, 0.11, 0.125), pack(0.17, 0.12, 0.08), pack(0.34, 0.33, 0.30), pack(0.13, 0.16, 0.14)], STEEL = [pack(0.085, 0.09, 0.10), pack(0.13, 0.075, 0.05), pack(0.17, 0.17, 0.175), pack(0.20, 0.085, 0.04)], TIMBER = [pack(0.33, 0.24, 0.145), pack(0.24, 0.14, 0.08), pack(0.40, 0.33, 0.24)], SHEET = [pack(0.36, 0.37, 0.38), pack(0.27, 0.13, 0.07), pack(0.30, 0.31, 0.32)];
/** Which of the models of a broken wall fits this house. */
export const wallOf = (b: Block): string => b.s.mat === 'brick' && b.look.edge !== 'stone' ? 'brick' : b.look.edge === 'stone' ? 'stone' : b.look.edge === 'concrete' || b.s.mat === 'concrete' ? 'concrete' : 'plain';
const kindOf = (b: Block): Kind => { const { s } = b; return !b.walled ? (s.mat === 'concrete' ? 'frame' : 'scrap') : s.style === 'house' || (s.mat === 'wood' && s.style !== 'retail') ? 'wood' : s.mat === 'brick' || s.style === 'retail' ? 'brick' : s.look === 'collider' || s.style === 'warehouse' ? 'scrap' : s.style === 'glass' || s.mat === 'glass' ? 'glass' : 'frame'; };
/** Share of brick in it and how much of it is burnt, 0..15 each. */
const SORT: Record<Kind, number> = { frame: 2 | (4 << 4), glass: 1 | (5 << 4), brick: 13 | (3 << 4), wood: 4 | (9 << 4), scrap: 1 | (9 << 4) };
/** How high the heap gets for the same mass. */
const HIGH: Record<Kind, number> = { frame: 6.2, glass: 5.8, brick: 5.6, wood: 2.8, scrap: 2.0 };

export class Ruins {
  readonly way = new Way(); readonly all = new Map<number, Ruin>(); private rowsUsed = 0; private trail = new Float32Array(TRAIL * 2); private nTrail = 0; private B = new Float32Array(0); private C = new Float32Array(0); /** Something has been added: the lists of what is in view have to be made again. */ added = false; private log: Placed[] = [];
  constructor(private readonly pen: Pen, private readonly slots: Slots, private readonly patches: Patches | null, private readonly dry: (x: number, z: number) => boolean, private readonly much: number) {}
  reset(): void { this.way.reset(); this.all.clear(); this.rowsUsed = 0; this.nTrail = 0; this.added = false; }

  /** A cell of this building has gone to pieces; all = how many by now. */
  fell(b: Block, all: number): void { const r = this.all.get(b.s.id); if (r && r.fallen !== all) { r.fallen = all; r.dirty = true; } }
  /** The ground floor of a column is gone. before: cells of the building that had already fallen. */
  opened(b: Block, ix: number, iz: number, before: number): void {
    const { s } = b; if (s.y > 4 || s.style === 'deck' || s.style === 'ship' || !this.dry(s.x, s.z)) return; let r = this.all.get(s.id); if (!r) { r = this.begin(b, before); this.all.set(s.id, r); }
    const k = ix + iz * s.nx; if (r.open[k]) return; r.open[k] = 1; r.columns++; r.fresh.push(k); r.dirty = true;
  }
  private begin(b: Block, fallen: number): Ruin {
    const { s } = b, nx = s.nx + 2, nz = s.nz + 2, ring = (w: number): number => Math.min(8.5, Math.max(5, w)), axis = (n: number, w: number): Float32Array => { const a = new Float32Array((n + 2) * N + 1), H = (n * w) / 2, R = ring(w); for (let i = 0; i < a.length; i++) { const c = i / N - 1; a[i] = c < 0 ? -H + c * R : c > n ? H + (c - n) * R : -H + c * w; } return a; };
    const X = axis(s.nx, s.sx), Z = axis(s.nz, s.sz), n = X.length * Z.length, rows = Math.ceil((nx * nz) / PER); let row = -1, slot = -1;
    if (this.patches && this.rowsUsed + rows <= RUIN_ROWS) { slot = this.slots.take(); if (slot >= 0) { row = this.rowsUsed; this.rowsUsed += rows; } }
    const r: Ruin = { b, kind: kindOf(b), nx, nz, X, Z, h: new Float32Array(n).fill(ALWAYS_UP), from: new Float32Array(n).fill(ALWAYS_UP), open: new Uint8Array(s.nx * s.nz), fresh: [], ready: 0, fallen, columns: 0, row, slot, t: 1, wait: 0.12, dirty: true, lying: [], tops: [], plates: [], loose: [], high: 0, core: false };
    if (row >= 0) { const pen = this.at(b); this.patches!.data.fill(0, row * FLOATS, (row + rows) * FLOATS); for (let k = 0; k < nx * nz; k += 2) pen.quads(this.patches!.first + row * PER * N * N + k * N * N, this.slots.cell(slot), MODE.ruin | (SORT[r.kind] << 8), colour(b.look.wall)); this.slots.swell(slot, 0); this.slots.lift(slot, 0); this.added = true; }
    return r;
  }
  private at(b: Block): Pen { const pen = this.pen.at(b, b.s.id); pen.live = true; return pen; }

  /** eye, at: the lens and what it looks at. real: seconds of the audience: in slow motion a mound that kept the time of the crash would lie bare for four of them. alpha: how far between two steps. */
  update(sim: SimView, dt: number, eye?: Point, at?: Point, real = dt, alpha = 1): void {
    const swift = dt > 0 ? Math.max(dt, Math.min(real, 0.05)) : 0;
    const { rocket: { pos: p, prev: q, wrecked } } = sim; if (wrecked && p[1] < 7) this.way.plough(q[0] + (p[0] - q[0]) * alpha, q[2] + (p[2] - q[2]) * alpha, dt); else this.way.lifted();
    if (!this.all.size) { if (sim.rocket.wrecked) this.follow(sim); return; } const moved = this.follow(sim); let budget = 5; // columns per frame: forty of them at once would be a hitch
    const E = this.eye, cut = !!eye && Math.hypot(eye.x - E[0], eye.y - E[1], eye.z - E[2]) > 9, look = eye && at && sim.phase === 'crash'; if (eye) { E[0] = eye.x; E[1] = eye.y; E[2] = eye.z; } this.way.look(look ? eye : null, look ? at : null);
    for (const r of this.all.values()) {
      if (moved && this.near(r, moved[0], moved[1], 9)) { r.dirty = true; this.shove(r, moved[0], moved[1]); }
      r.wait -= swift; if (r.t < 1) { r.t = Math.min(1, r.t + swift / SWELL); if (r.slot >= 0) this.slots.swell(r.slot, smooth(r.t)); }
      if (r.dirty && r.wait <= 0) { this.shape(r); r.dirty = false; r.wait = AGAIN; r.t = 0; if (r.slot >= 0) this.slots.swell(r.slot, 0); r.ready = r.fresh.length; }
      while (r.ready > 0 && budget > 0) { r.ready--; budget--; const k = r.fresh.shift()!; this.lay(r, k % r.b.s.nx, Math.floor(k / r.b.s.nx)); this.added = true; }
      for (const c of r.lying) { // a slab between the lens and the wreck settles into the rubble, and stays there until nobody sees it come back
        if (c.top > 0 && (c.low ? cut : look)) { const h = !!look && this.hides(c, eye!, at!); if (c.low && !h) c.up = 1; c.low = h; }
        if (c.up !== (c.low ? 0 : 1) || r.t < 1 || r.dirty || c.down !== (c.low ? c.deep : 0)) { c.up = c.low ? Math.max(0, c.up - Math.max(dt, real * 0.7) / 0.3) : Math.min(1, c.up + swift / RISE); c.down = (1 - smooth(c.up)) * c.deep; c.h = this.now(r, c.x, c.z); }
        const y = Math.min(c.h, this.way.room(c.wx, c.wz)) - c.ref - c.down; if (Math.abs(y - c.y) > 0.004) { c.y = y; this.slots.lift(c.slot, y); }
      }
    }
  }
  /** Notes where the wreck goes; the place if it is a new one. */
  private follow(sim: SimView): [number, number] | null { const { rocket: R } = sim; if (!R.wrecked || R.pos[1] > 7) return null; const T = this.trail, i = this.nTrail; if (i && Math.hypot(R.pos[0] - T[i * 2 - 2], R.pos[2] - T[i * 2 - 1]) < 2) return null; if (i >= TRAIL) return null; T[i * 2] = R.pos[0]; T[i * 2 + 1] = R.pos[2]; this.nTrail++; return [R.pos[0], R.pos[2]]; }
  private near(r: Ruin, x: number, z: number, d: number): boolean { const { s, cos, sin } = r.b, dx = x - s.x, dz = z - s.z, lx = dx * cos - dz * sin, lz = dx * sin + dz * cos; return Math.abs(lx) < -r.X[0] + d && Math.abs(lz) < -r.Z[0] + d; }
  private eye = [0, 0, 0];
  /** Does what lies on this column stand up into the picture before the wreck? */
  private hides(c: Column, e: Point, t: Point): boolean {
    const x = c.wx - e.x, z = c.wz - e.z, dx = t.x - e.x, dz = t.z - e.z, l = Math.hypot(dx, dz); if (l < 6 || l > 90) return false; const d = (x * dx + z * dz) / l, u = Math.max(0, d) / l;
    return u < 1 && Math.hypot(x - dx * u, z - dz * u) < c.r + 1 + 3 * u && c.top > e.y + (t.y - e.y) * u - 1.5 - 0.06 * d;
  }
  /** What stood or lay in the way of the wreck is gone. */
  private shove(r: Ruin, x: number, z: number): void { const { s, cos, sin } = r.b, dx = x - s.x, dz = z - s.z, lx = dx * cos - dz * sin, lz = dx * sin + dz * cos; for (let i = r.loose.length - 1; i >= 0; i--) { const o = r.loose[i]; if (Math.hypot(o.x - lx, o.z - lz) > FLAT - 0.4 + o.r) continue; const { st, n } = o.p; st.f[n * W + 7] = st.f[n * W + 8] = st.f[n * W + 9] = 0; st.touch(n); r.loose[i] = r.loose[r.loose.length - 1]; r.loose.pop(); this.added = true; } for (let P = r.plates, i = 0; i < P.length; i += 5) if (Math.hypot(P[i] - lx, P[i + 1] - lz) < FLAT - 0.4 + P[i + 2]) P[i + 2] = 0; }

  // ── the mound ──
  private shape(r: Ruin): void {
    const { b, X, Z, h, from, open } = r, { s } = b, nX = X.length, nZ = Z.length, k = smooth(r.t); for (let i = 0; i < h.length; i++) from[i] += (h[i] - from[i]) * k;
    const fell = (r.fallen * s.sy) / Math.max(1, r.columns); r.high = (HIGH[r.kind] * (1 - Math.exp(-fell / 24)) + (r.kind === 'scrap' ? 0 : Math.min(3, fell * 0.014))) * Math.min(1, 0.55 + 0.05 * Math.min(s.nx, s.nz) * Math.max(s.sx, s.sz) / 4);
    // open ground = 1, blurred over one ring to each side: half the height at the edge of the plot, nothing a ring further; next to what still stands it stays high
    const mx = nX - 1, mz = nZ - 1, n = mx * mz; if (this.B.length < n + 1) { this.B = new Float32Array(n + 1); this.C = new Float32Array(Math.max(n + 1, nX * nZ)); } const { B, C } = this; for (let j = 0; j < mz; j++) for (let i = 0; i < mx; i++) { const cx = Math.floor(i / N) - 1, cz = Math.floor(j / N) - 1, inside = cx >= 0 && cz >= 0 && cx < s.nx && cz < s.nz; B[i + j * mx] = !inside ? 0 : open[cx + cz * s.nx] ? 1 : has(s, cx, 0, cz) ? 0.62 : 0; }
    this.blur(B, C, mx, mz, 1, mx); this.blur(C, B, mz, mx, mx, 1);
    const cell = (i: number, j: number): number => B[Math.min(mx - 1, Math.max(0, i)) + Math.min(mz - 1, Math.max(0, j)) * mx], seed = s.id * 7 + 3, a0 = d0(dice(seed, 1, 2)) * 6, a1 = d1(dice(seed, 1, 2)) * 6;
    for (let j = 0; j < nZ; j++) for (let i = 0; i < nX; i++) {
      const o = i + j * nX; if (!i || !j || i === mx || j === mz) { h[o] = ALWAYS_UP; continue; } const f = smooth((cell(i - 1, j - 1) + cell(i, j - 1) + cell(i - 1, j) + cell(i, j)) / 4), x = X[i], z = Z[j], w = Math.sin(x * 0.34 + a0 + 1.4 * Math.sin(z * 0.23 + a1)) * Math.sin(z * 0.31 + a1 + 1.2 * Math.sin(x * 0.19)), v = d0(dice(i, j, seed)) - 0.5;
      h[o] = (r.high - ALWAYS_UP) * f * (0.80 + 0.26 * w) + Math.sqrt(f) * v * Math.min(1.1, 0.35 + r.high * 0.16) + ALWAYS_UP;
    }
    // it runs out towards the patches that stay empty, or it would end there like a cake that has been cut
    const { nx, nz } = r, on = (cx: number, cz: number): boolean => { if (cx >= 0 && cz >= 0 && cx < s.nx && cz < s.nz && (open[cx + cz * s.nx] || has(s, cx, 0, cz))) return true; for (let a = -1; a < 2; a++) for (let b_ = -1; b_ < 2; b_++) { const x = cx + a, z = cz + b_; if (x >= 0 && z >= 0 && x < s.nx && z < s.nz && open[x + z * s.nx]) return true; } return false; };
    for (let pz = 0; pz < nz; pz++) for (let px = 0; px < nx; px++) { if (on(px - 1, pz - 1)) continue; for (let j = Math.max(0, (pz - 1) * N); j <= Math.min(nZ - 1, (pz + 2) * N); j++) for (let i = Math.max(0, (px - 1) * N); i <= Math.min(nX - 1, (px + 2) * N); i++) { const u = i / N, v = j / N, d = Math.hypot(Math.max(px - u, u - px - 1, 0), Math.max(pz - v, v - pz - 1, 0)); if (d < 1) { const o = i + j * nX; h[o] = Math.min(h[o], ALWAYS_UP + (r.high + 1) * smooth(d)); } } }
    this.furrow(r); if (r.row >= 0) this.write(r);
  }
  /** Running mean over a ring to each side (2 N + 1 cells), along `step`. */
  private blur(a: Float32Array, to: Float32Array, n: number, lines: number, step: number, next: number): void { const R = N; for (let l = 0; l < lines; l++) { const o = l * next; let sum = 0; for (let i = 0; i < Math.min(R, n); i++) sum += a[o + i * step]; for (let i = 0; i < n; i++) { if (i + R < n) sum += a[o + (i + R) * step]; if (i - R - 1 >= 0) sum -= a[o + (i - R - 1) * step]; to[o + i * step] = sum / (2 * R + 1); } } }
  /** The way of the wreck through the rubble. It is open at once: in the picture it has been for a while (way.ts). */
  private furrow(r: Ruin): void {
    const { X, Z, h, from } = r, { s, cos, sin } = r.b, T = this.trail; for (let p = 0; p < this.nTrail; p++) {
      const x = T[p * 2], z = T[p * 2 + 1]; if (!this.near(r, x, z, REACH)) continue; const dx = x - s.x, dz = z - s.z, lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      for (let j = 0; j < Z.length; j++) { const ez = Z[j] - lz; if (Math.abs(ez) > REACH) continue; for (let i = 0; i < X.length; i++) { const ex = X[i] - lx, d2_ = ex * ex + ez * ez; if (d2_ > REACH * REACH) continue; const o = i + j * X.length, top = BOTTOM + Math.max(0, Math.sqrt(d2_) - FLAT) * SLOPE; if (h[o] > top) h[o] = top; if (from[o] > top) from[o] = top; } }
    }
  }
  /** Height of the mound now, building axes. */
  private now(r: Ruin, x: number, z: number): number { const k = smooth(r.t); return this.read(r, x, z, r.from) * (1 - k) + this.read(r, x, z, r.h) * k; }
  private read(r: Ruin, x: number, z: number, h: Float32Array): number { const { X, Z } = r, i = find(X, x), j = find(Z, z), u = Math.min(1, Math.max(0, (x - X[i]) / (X[i + 1] - X[i]))), v = Math.min(1, Math.max(0, (z - Z[j]) / (Z[j + 1] - Z[j]))), o = i + j * X.length, p = o + X.length; return (h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[p] * (1 - u) + h[p + 1] * u) * v; }
  /** Metres of rubble over the ground at this place of the world, 0 = none. soon: once it has swollen to what it is going to be. */
  height(x: number, z: number, soon = false): number { let top = 0; for (const r of this.all.values()) { if (!this.near(r, x, z, 0)) continue; const { s, cos, sin } = r.b, dx = x - s.x, dz = z - s.z; top = Math.max(top, soon ? this.read(r, dx * cos - dz * sin, dx * sin + dz * cos, r.h) : this.now(r, dx * cos - dz * sin, dx * sin + dz * cos)); } return soon || top <= 0 ? top : Math.min(top, this.way.room(x, z)); }
  /** Is this column of cells rubble? */
  covers(b: Block, x: number, z: number): boolean { const r = this.all.get(b.s.id); if (!r || r.row < 0) return false; const { s, cos, sin } = b, dx = x - s.x, dz = z - s.z, ix = Math.floor((dx * cos - dz * sin) / s.sx + s.nx / 2), iz = Math.floor((dx * sin + dz * cos) / s.sz + s.nz / 2); return ix >= 0 && iz >= 0 && ix < s.nx && iz < s.nz && r.open[ix + iz * s.nx] === 1; }
  private write(r: Ruin): void {
    const { X, Z, h, from, open, nx, nz } = r, { s } = r.b, nX = X.length, P = this.patches!, d = P.data, base = r.row * FLOATS, H = (i: number, j: number): number => h[Math.min(nX - 1, Math.max(0, i)) + Math.min(Z.length - 1, Math.max(0, j)) * nX];
    const is = (cx: number, cz: number): boolean => cx >= 0 && cz >= 0 && cx < s.nx && cz < s.nz && open[cx + cz * s.nx] === 1; let o = base;
    for (let pz = 0; pz < nz; pz++) for (let px = 0; px < nx; px++) {
      const cx = px - 1, cz = pz - 1; let on = is(cx, cz); if (!on && !has(s, cx, 0, cz)) for (let a = -1; a < 2 && !on; a++) for (let b = -1; b < 2; b++) if (is(cx + a, cz + b)) on = true;
      if (!on) { d.fill(0, o, o + N * N * 32); o += N * N * 32; continue; }
      for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) for (let c = 0; c < 4; c++) {
        const i = px * N + a + (c === 1 || c === 2 ? 1 : 0), j = pz * N + b + (c < 2 ? 1 : 0), k = i + j * nX, y = h[k]; let gx = (H(i - 1, j) - H(i + 1, j)) / (X[Math.min(nX - 1, i + 1)] - X[Math.max(0, i - 1)]), gz = (H(i, j - 1) - H(i, j + 1)) / (Z[Math.min(Z.length - 1, j + 1)] - Z[Math.max(0, j - 1)]); const l = 1 / Math.hypot(gx, 1, gz); gx *= l; gz *= l;
        d[o] = X[i]; d[o + 1] = y; d[o + 2] = Z[j]; d[o + 3] = Math.round(gx * 127) + 127 + (Math.round(l * 127) + 127) * 256 + (Math.round(gz * 127) + 127) * 65536; d[o + 4] = from[k]; d[o + 5] = 0; d[o + 6] = 16 | (4 << 5) | (64 << 11); d[o + 7] = Math.min(1, Math.max(0.42, 0.88 + (y - (H(i - 2, j) + H(i + 2, j) + H(i, j - 2) + H(i, j + 2)) / 4) * 0.35)); o += 8;
      }
    }
    P.send(r.row, Math.ceil((nx * nz) / PER), d.subarray(base, base + Math.ceil((nx * nz) / PER) * FLOATS));
  }

  // ── what lies on it ──
  private lay(r: Ruin, ix: number, iz: number): void {
    const { b, kind } = r, { s } = b, x0 = (ix + 0.5 - s.nx / 2) * s.sx, z0 = (iz + 0.5 - s.nz / 2) * s.sz, k = ix + iz * s.nx, area = s.sx * s.sz, hue = colour(b.look.wall), many = this.much * Math.min(1, 44 / (s.nx * s.nz)) * Math.min(s.nx * s.nz < 4 ? 5 : 1.7, area / 56); let roll = 0; const next = (): number => dice(k * 64 + roll++, s.id, 41);
    const slot = this.slots.take(); if (slot < 0) return; const { cos, sin } = b, c: Column = { slot, x: x0, z: z0, wx: s.x + x0 * cos + z0 * sin, wz: s.z - x0 * sin + z0 * cos, ref: this.read(r, x0, z0, r.h), up: 0, h: 0, y: -99, r: 0, top: 0, deep: SINK, down: SINK, low: false }, large = r.plates.length; r.lying.push(c); this.slots.lift(slot, this.now(r, x0, z0) - c.ref - SINK); const cell = this.slots.cell(slot), pen = this.at(b); pen.log = this.log;
    /** Puts a part on the mound: size = how far it reaches, tilt in radians on top of the slope. */
    const put = (name: string, h: number, size: number, sx: number, sy: number, sz: number, tilt: number, tint: number, wide = 0.42, dust = 130, lift = 0, px?: number, pz?: number): void => {
      const x = px ?? x0 + (d0(h) - 0.5) * s.sx * wide * 2, z = pz ?? z0 + (d1(h) - 0.5) * s.sz * wide * 2, e = 0.8, y0 = Math.max(px === undefined ? -9 : 0, this.read(r, x, z, r.h)), gx = (this.read(r, x - e, z, r.h) - this.read(r, x + e, z, r.h)) / (2 * e), gz = (this.read(r, x, z - e, r.h) - this.read(r, x, z + e, r.h)) / (2 * e), a = d2(h) * 6.283, t = tilt; const nx = gx * 0.7 + Math.sin(t) * Math.cos(a), nz = gz * 0.7 + Math.sin(t) * Math.sin(a), len = Math.hypot(nx, nz), th = Math.atan(len), yaw = d0(dice(h, 3, 5)) * 6.283;
      let y = y0; if (size > 1.6) { for (let i = 0; i < r.tops.length; i += 4) { const d = Math.hypot(r.tops[i] - x, r.tops[i + 1] - z), R = (r.tops[i + 2] + size) * 0.40; if (d < R) y = Math.max(y, r.tops[i + 3] - 0.15); } if (r.tops.length < 1200) r.tops.push(x, z, size, Math.min(y0 + 1.7, y + sy * (name[0] === 'r' && name[1] === 's' ? 1 : 0.5) + size * 0.10)); }
      const S = Math.sin(th / 2), C = Math.cos(th / 2), ux = len > 1e-4 ? nz / len : 0, uz = len > 1e-4 ? -nx / len : 0, sy2 = Math.sin(yaw / 2), cy2 = Math.cos(yaw / 2), q = [ux * S * cy2 - uz * S * sy2, C * sy2, uz * S * cy2 + ux * S * sy2, C * cy2] as const; this.log.length = 0;
      if (size > 2.4) r.plates.push(x, z, size * 0.46, y + lift + size * 0.3 * Math.sin(th) + (name[0] === 'r' && name[1] === 'u' ? 0.8 : 0.3), r.lying.length - 1);
      pen.part(name, cell, x, y + lift - size * 0.16 * Math.sin(th), z, sx, sy, sz, { q, tint, mode: MODE.dust, extra: dust }); for (const p of this.log) r.loose.push({ p, x, z, r: size * 0.4 }); // what lies tilted has its lower edge in the dirt
    };
    // one large thing on every second or third column
    const h0 = next(), u = d0(h0), v = h0 >>> 7, scale = 0.82 + 0.4 * d1(h0), big = Math.min(1.25, Math.min(s.sx, s.sz) / 6.6) * scale, steep = d2(h0) < 0.22 ? 0.42 + 0.3 * d1(h0) : 0.08 + 0.26 * d1(h0);
    if (kind === 'frame' || kind === 'glass') { const f = kind === 'glass'; if (u < 0.36) put(`ruin_floor_${v % 3}`, h0, 5.5 * big, big, 1, big, steep, hue, 0.3); else if (u < 0.52) put(`ruin_stack_${v % 2}`, h0, 5 * big, big, 1, big, 0.05, hue, 0.2, 170); else if (u < (f ? 0.70 : 0.60)) put(`ruin_steel_${v % 2}`, h0, 4 * big, big, 1, big, 0.1, hue, 0.3, 120); else if (u < 0.78) put('ruin_ducts', h0, 4 * big, 1, 1, 1, 0.14, hue, 0.3, 120); else if (u < 0.88) put('ruin_office', h0, 3, 1, 1, 1, 0.12, hue, 0.3, 110, 0.05); }
    else if (kind === 'brick') { if (u < 0.22) put(`ruin_floor_${v % 3}`, h0, 5 * big, big * 0.9, 0.85, big * 0.9, steep, hue, 0.3); else if (u < 0.55) put('ruin_timber', h0, 4 * big, big, big, big, 0.12, hue, 0.3, 130); else if (u < 0.65) put('ruin_ducts', h0, 4 * big, 1, 1, 1, 0.14, hue, 0.3, 120); else if (u < 0.74) put('ruin_office', h0, 3, 1, 1, 1, 0.12, hue, 0.3, 110, 0.05); }
    else if (kind === 'wood') { if (u < 0.5) put('ruin_roof', h0, 5 * big, big, 1, big, steep * 0.8, pack(0.13, 0.12, 0.12), 0.25, 90); if (u > 0.25) put('ruin_timber', next(), 4 * big, big, big, big, 0.12, hue, 0.3, 90); }
    else { if (u < 0.5) put(`ruin_steel_${v % 2}`, h0, 4.4 * big, big * 1.1, 1.1, big * 1.1, 0.10, hue, 0.35, 90); if (u > 0.55 && b.walled) put('ruin_ducts', next(), 4, 1, 1, 1, 0.14, hue, 0.3, 120); for (let i = 0; i < 2; i++) { const h = next(); put('rb_sheet', h, 4.5, 3.4 + 3 * d1(h), 1.1 + d2(h), 2.6 + 2.2 * d0(h), 0.05 + 0.25 * d2(h), d0(h >>> 4) < 0.6 ? hue : SHEET[v % 3], 0.5, 90, 0.1); } }
    this.remains(r, ix, iz, cell, pen, kind === 'scrap' ? 4 : kind === 'wood' ? 2 : 3); if (b.walled && kind !== 'scrap' && kind !== 'wood') this.facade(r, ix, iz, cell, slot, pen);
    for (let i = large; i < r.plates.length; i += 5) { c.r = Math.max(c.r, Math.hypot(r.plates[i] - x0, r.plates[i + 1] - z0) + r.plates[i + 2]); c.top = Math.max(c.top, r.plates[i + 3]); } c.deep = Math.max(SINK, c.top - c.ref + 0.4);
    if (!r.core && b.walled && kind !== 'wood' && kind !== 'scrap' && s.nx * s.nz >= 6 && ix > 0 && iz > 0 && ix < s.nx - 1 && iz < s.nz - 1 && d0(dice(k, s.id, 77)) < 0.3) { r.core = true; pen.part('ruin_core', this.standing(), x0, 0, z0, 1, 0.85 + 0.35 * d1(h0), 1, { yaw: (v & 3) * Math.PI / 2, mode: MODE.dust, extra: 120 }); this.keep(r, x0, z0, 2.4); }
    // slabs, blocks and beams: few large ones, many small
    const n = Math.round((kind === 'scrap' ? 17 : 27) * many); for (let i = 0; i < n; i++) {
      const h = next(), g = next(), p = d0(g), L = Math.min(3.7, 0.40 * Math.pow(0.018 + (0.982 * (i + d1(g))) / n, -0.56)), w = L * (0.55 + 0.4 * d2(g)), t = L > 1 ? 0.16 + 0.14 * d2(h) : L * (0.3 + 0.4 * d2(h)), tilt = 0.06 + 0.5 * d0(g >>> 3) ** 2;
      if (kind === 'scrap') { if (p < 0.45) put('rb_sheet', h, L * 1.3, L * 1.3, 0.8 + L * 0.4, w * 1.5, tilt, d1(g) < 0.5 ? hue : SHEET[g % 3], 0.5, 90, 0.05); else if (p < 0.72) put('rb_steel', h, L, 0.20 + 0.06 * L, 0.26 + 0.07 * L, 1 + L * 1.7, tilt * 0.6, d1(h) < 0.3 ? hue : STEEL[g & 3], 0.5, 100, 0.12); else if (p < 0.9) put(`rb_${g % 3}`, h, L * 0.6, w * 0.6, w * 0.5, L * 0.6, tilt, GREY[g & 3], 0.5); else put('rb_bars', h, 1, 1.1, 1, 1.1, tilt, 0, 0.5, 60); }
      else if (kind === 'wood') { if (p < 0.62) put('rb_plank', h, L, 0.10 + 0.10 * d2(h), 0.045 + 0.03 * d0(h), 1 + L * 1.1, tilt, d2(g) < 0.3 ? hue : TIMBER[g % 3], 0.5, 90, 0.06); else if (p < 0.8) put('rs_2', h, L, L * 0.9, 0.09, w, tilt, d2(h) < 0.6 ? hue : GREY[2], 0.5, 110); else put('rb_brick', h, 0.5, 0.4 + 0.3 * d2(h), 0.3, 0.45, tilt, 0, 0.5, 120); }
      else if (kind === 'brick' && p < 0.42) put('rb_brick', h, L * 0.7, 0.35 + L * 0.42, 0.3 + L * 0.26, 0.3 + w * 0.4, tilt * 1.4, 0, 0.5, 100); else if (kind === 'brick' && p < 0.60) put('rb_plank', h, L, 0.14, 0.24, 1.2 + L * 1.2, tilt * 0.7, TIMBER[g % 3], 0.5, 130, 0.1);
      else if (p < 0.66) put(`rs_${g % 6}`, h, L, L, t, w, tilt, d2(h) < 0.22 ? hue : g % 6 === 1 ? FLOOR[(g >>> 8) & 3] : GREY[(g >>> 6) & 3], 0.5, 120, t * 0.3); else if (p < 0.84) put(`rb_${g % 3}`, h, L * 0.6, L * 0.62, w * 0.5, w * 0.62, tilt, GREY[(g >>> 6) & 3], 0.5, 110, 0.05); else if (p < 0.93) put('rb_steel', h, L, 0.18 + 0.05 * L, 0.24 + 0.07 * L, 1 + L * 1.5, tilt * 0.6, STEEL[g & 3], 0.5, 120, 0.12); else put('rb_bars', h, 0.8, 1, 0.9, 1, tilt, 0, 0.5, 60);
    }
    const crumbs = (h: number, wide: number, px?: number, pz?: number): void => { const k = 0.7 + 0.9 * d2(h) ** 2; put(`ruin_crumbs_${h % 3}`, h, 1.5, k, k * (0.8 + 0.4 * d0(h >>> 3)), k, 0.04, GREY[(h >>> 6) & 3], wide, 110, 0, px, pz); };
    for (let i = 0, m = Math.round(4.5 * many); i < m; i++) crumbs(next(), 0.5);
    // and what has rolled or been thrown into the street
    for (const f of SIDES) { const F = FACES[f]; if (has(s, ix + F.n[0], 0, iz + F.n[2])) continue; for (let i = 0, m = Math.round(13 * many); i < m; i++) { const h = next(), g = next(), out = 0.5 + 6.5 * d0(g) + 6 * d2(g) ** 3, along = (d1(g) - 0.5) * (f < 2 ? s.sz : s.sx) * 1.5, X = x0 + F.n[0] * (s.sx / 2 + out) + F.t[0] * along, Z = z0 + F.n[2] * (s.sz / 2 + out) + F.t[2] * along; if (this.slots.free(s.x + X * b.cos + Z * b.sin, s.z - X * b.sin + Z * b.cos)) crumbs(h, 0, X, Z); } for (let i = 0, m = Math.round(20 * many); i < m; i++) {
      const h = next(), g = next(), out = 1 + 15 * d0(h) ** 1.7, along = (d1(h) - 0.5) * (f < 2 ? s.sz : s.sx) * 1.5, X = x0 + F.n[0] * (s.sx / 2 + out) + F.t[0] * along, Z = z0 + F.n[2] * (s.sz / 2 + out) + F.t[2] * along, L = Math.min(1.9, 0.26 * Math.pow(0.03 + 0.97 * d2(h), -0.55)) * (1 - 0.025 * out), p = d0(g); if (!this.slots.free(s.x + X * b.cos + Z * b.sin, s.z - X * b.sin + Z * b.cos)) continue;
      const y = Math.max(0.02, this.read(r, X, Z, r.h)), q = turned(d2(g) * 6.283, d1(g) * 6.283, 0.05 + 0.3 * d0(g >>> 5)), e = { q, mode: MODE.dust, extra: 105 }, brick = kind === 'brick' && p < 0.5; if (y > 0.5 && out < 2) continue;
      if (kind === 'wood' && p < 0.6) pen.part('rb_plank', cell, X, y + 0.05, Z, 0.09, 0.05, L * 2.2, { ...e, tint: TIMBER[g % 3] }); else if (kind === 'scrap' && p < 0.5) pen.part('rb_sheet', cell, X, y + 0.05, Z, L * 1.2, 0.6, L, { ...e, tint: p < 0.3 ? hue : SHEET[g % 3] }); else if (brick) pen.part('rb_brick', cell, X, y + L * 0.12, Z, L * 0.6, L * 0.42, L * 0.45, e); else if (p < 0.72) pen.part(`rb_${g % 3}`, cell, X, y + L * 0.18, Z, L * 0.8, L * 0.55, L * 0.7, { ...e, tint: GREY[(g >>> 6) & 3] }); else pen.part(`rs_${g % 6}`, cell, X, y + 0.05, Z, L * 1.2, 0.1 + L * 0.08, L, { ...e, tint: d1(g) < 0.3 ? hue : GREY[(g >>> 6) & 3] });
    } }
    // the stumps that never fell: a wall per open side of the plot, a column on a corner of the grid
    if (b.walled && kind !== 'scrap') for (const f of SIDES) {
      const F = FACES[f], q = dice(k, f, s.id); if (has(s, ix + F.n[0], 0, iz + F.n[2]) || d0(q) > (kind === 'wood' ? 0.4 : 0.62)) continue; const w = f < 2 ? s.sz : s.sx, along = F.t[0] * x0 + F.t[2] * z0, plane = f === 0 ? ix + 1 - s.nx / 2 : f === 1 ? s.nx / 2 - ix : f === 4 ? iz + 1 - s.nz / 2 : s.nz / 2 - iz, [x, z] = onFace(s, f, plane, along, -0.05); if (this.passed(b, x, z, 3.5)) continue;
      pen.part(kind === 'glass' ? 'ruin_wall_glass_0' : `ruin_wall_${wallOf(b)}_${q & 1}`, this.standing(), x, 0, z, w / 7.5, kind === 'wood' ? 0.45 + 0.35 * d1(q) : 0.55 + 0.6 * d1(q) ** 1.5, 1, { yaw: F.q, mode: MODE.dust, extra: 90 }); this.keep(r, x, z, w * 0.4);
    }
    if (b.walled && kind === 'wood' && s.nx * s.nz <= 6 && r.columns === 1) { pen.part('ruin_chimney', this.standing(), x0 + s.sx * 0.3, 0, z0 - s.sz * 0.25, 1, 1 + 0.4 * d1(h0), 1, { mode: MODE.dust, extra: 60 }); this.keep(r, x0 + s.sx * 0.3, z0 - s.sz * 0.25, 0.8); }
    if (b.walled && (kind === 'frame' || kind === 'glass') && d0(dice(k, 5, s.id)) < 0.42) { const x = x0 + s.sx * 0.5, z = z0 + s.sz * 0.5; if (!this.passed(b, x, z, 3)) { pen.part(`ruin_stump_${v & 1}`, this.standing(), x, 0, z, 1, 0.7 + d1(h0) * (0.5 + r.high * 0.28), 1, { yaw: d2(h0) * 1.5, mode: MODE.dust, extra: 110 }); this.keep(r, x, z, 0.8); } }
    pen.log = null; pen.live = false;
  }
  /** What the building was made of, lying about: parts of this column of cells, turned onto their flat side. */
  private remains(r: Ruin, ix: number, iz: number, cell: number, pen: Pen, n: number): void {
    const { b } = r, { s } = b, unit = s.id, col = ix + iz * s.nx, per = s.nx * s.nz, best: { st: Store; i: number; k: number; B: Float32Array }[] = [], { k8, k32, c8, c32 } = pen.st; if (!this.patches) return;
    for (const st of [k32, c32, k8, c8]) for (let g = 0; g < GROUPS - 1; g++) { const a = st.start[g][unit], e = a + st.count[g][unit]; for (let i = a; i < e; i++) {
      const o = i * W, c = (st.u[o] & 0x1ffff) - s.cell0, mode = (st.u[o + 1] >>> 16) & 255; if (c < 0 || c >= s.cells || c % per !== col || (mode !== MODE.plain && mode !== MODE.part)) continue; const B = this.patches.box(st.u[o + 1] & 0xffff); if (!B) continue; const x = (B[3] - B[0]) * st.f[o + 7], y = (B[4] - B[1]) * st.f[o + 8], z = (B[5] - B[2]) * st.f[o + 9], long = Math.max(x, y, z); if (!(long > 0.9 && long < 15) || x * y + y * z + z * x < 0.5) continue;
      const k = d0(dice(i, unit, 13)) ** (4 / Math.min(6, long)); let j = best.length; if (j < n) best.push({ st, i, k, B }); else { j = 0; for (let q = 1; q < n; q++) if (best[q].k < best[j].k) j = q; if (best[j].k < k) best[j] = { st, i, k, B }; } } }
    for (const { st, i, B } of best) {
      const o = i * W, h = dice(i, unit, 17), g = dice(i, unit, 19), S = [st.f[o + 7], st.f[o + 8], st.f[o + 9]], e = [0, 1, 2].map((a) => (B[a + 3] - B[a]) * S[a]), thin = e[0] < e[2] ? 0 : 2, x = ((ix + 0.5 - s.nx / 2) + (d0(h) - 0.5) * 0.9) * s.sx, z = ((iz + 0.5 - s.nz / 2) + (d1(h) - 0.5) * 0.9) * s.sz;
      // flat things lie down, whatever is a box sits askew and half sunk: most of them have no underside
      const m = e[thin] < 0.4 * e[1] ? thin : 1, up = d2(h) < 0.5 ? 1 : -1, lie: Q4 = m === 1 ? [0, 0, 0, 1] : m === 0 ? [0, 0, Math.SQRT1_2 * up, Math.SQRT1_2] : [Math.SQRT1_2 * up, 0, 0, Math.SQRT1_2], q = times(turned(d0(g) * 6.283, d1(g) * 6.283, 0.08 + (m === 1 ? 0.42 : 0.26) * d2(g)), lie), c = spin(q, ((B[0] + B[3]) / 2) * S[0], ((B[1] + B[4]) / 2) * S[1], ((B[2] + B[5]) / 2) * S[2]), y = this.read(r, x, z, r.h) + e[m] * (e[m] > 0.8 ? 0.22 : 0.4), mode = (st.u[o + 1] >>> 16) & 255; this.log.length = 0;
      pen.again(st, i, cell, x - c[0], y - c[1], z - c[2], q, mode === MODE.part ? mode : MODE.dust, mode === MODE.part ? st.u[o + 1] >>> 24 : 130); for (const p of this.log) r.loose.push({ p, x, z, r: Math.max(...e) * 0.35 }); if (Math.max(...e) > 2.4) r.plates.push(x, z, Math.max(...e) * 0.42, y + e[m] * 0.5 + Math.max(...e) * 0.35 * Math.sin(0.08 + (m === 1 ? 0.42 : 0.26) * d2(g)), r.lying.length - 1);
    }
  }
  /** Pieces of the facade, two storeys high, that slid down its foot and lean on the heap. */
  private facade(r: Ruin, ix: number, iz: number, cell: number, slot: number, pen: Pen): void {
    const { b } = r, { s } = b; if (s.ny < 2) return; for (const f of SIDES) {
      const F = FACES[f], h = dice(ix + iz * s.nx, f, s.id * 3 + 1); if (has(s, ix + F.n[0], 0, iz + F.n[2]) || d0(h) > 0.5) continue; const w = f < 2 ? s.sz : s.sx, iy = 1 + Math.floor(d1(h) * Math.min(s.ny - 1, 4) * 0.999); if (!has(s, ix, iy, iz)) continue; const x0 = (ix + 0.5 - s.nx / 2) * s.sx, z0 = (iz + 0.5 - s.nz / 2) * s.sz, [nx, , nz] = F.n, [tx, , tz] = F.t, out = 0.4 + 2.4 * d2(h), g = dice(h, 1, 2);
      const X = x0 + nx * (s.sx / 2 + out), Z = z0 + nz * (s.sz / 2 + out); if (this.passed(b, X, Z, 5)) continue; const y0 = Math.max(-0.1, this.read(r, X, Z, r.h)), y1 = this.read(r, X - nx * 6, Z - nz * 6, r.h), a = Math.min(1.25, Math.atan2(y1 - y0, 6) + 0.08 + 0.35 * d0(g) ** 2), turn_ = (d1(g) - 0.5) * 0.5, C = Math.cos(turn_), S = Math.sin(turn_), T: V3 = [tx * C - nx * S, 0, tz * C - nz * S], O: V3 = [nx * C + tx * S, 0, nz * C + tz * S], U: V3 = [-O[0] * Math.cos(a), Math.sin(a), -O[2] * Math.cos(a)], M: V3 = [O[0] * Math.sin(a), Math.cos(a), O[2] * Math.sin(a)];
      const [, u, v] = cellOn(s, f, ix, iy, iz), y = y0 - 0.25, H = s.sy; this.log.length = 0; pen.sheet(f, u, v, cell, X - T[0] * w / 2 + M[0] * 0.17, y + M[1] * 0.17, Z - T[2] * w / 2 + M[2] * 0.17, axes(T, U, M));
      pen.part('ruin_panel', cell, X + U[0] * H / 2, y + U[1] * H / 2, Z + U[2] * H / 2, w * 1.01, 0.32, H * 1.01, { q: axes(T, M, [-U[0], -U[1], -U[2]]), mode: MODE.dust, extra: 90 }); this.slots.dirty(slot); for (const p of this.log) r.loose.push({ p, x: X + U[0] * 2, z: Z + U[2] * 2, r: w * 0.4 }); r.tops.push(X + U[0] * H / 2, Z + U[2] * H / 2, w, y + U[1] * H * 0.6); r.plates.push(X + U[0] * H / 2, Z + U[2] * H / 2, Math.max(w, H) * 0.5, y + U[1] * H + 0.3, r.lying.length - 1);
    }
  }
  private standing(): number { this.log.length = 0; return this.slots.cell(-1); }
  private keep(r: Ruin, x: number, z: number, radius: number): void { for (const p of this.log) r.loose.push({ p, x, z, r: radius }); }
  /** Has the wreck been here? Building axes. */
  private passed(b: Block, x: number, z: number, d: number): boolean { const { s, cos, sin } = b, wx = s.x + x * cos + z * sin, wz = s.z - x * sin + z * cos; for (let i = 0; i < this.nTrail; i++) if (Math.hypot(this.trail[i * 2] - wx, this.trail[i * 2 + 1] - wz) < d) return true; return false; }
}
type Q4 = readonly [number, number, number, number]; type V3 = [number, number, number];
/** A turn about the vertical, then a tilt of t radians towards a. */
const turned = (yaw: number, a: number, t: number): Q4 => { const S = Math.sin(t / 2), C = Math.cos(t / 2), ux = Math.sin(a), uz = -Math.cos(a), s = Math.sin(yaw / 2), c = Math.cos(yaw / 2); return [ux * S * c - uz * S * s, C * s, uz * S * c + ux * S * s, C * c]; };
const times = (a: Q4, b: Q4): Q4 => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const spin = (q: Q4, x: number, y: number, z: number): V3 => { const [a, b, c, w] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx]; };
/** The turn that makes x, y, z out of the three axes. */
const axes = (x: V3, y: V3, z: V3): Q4 => { const t = x[0] + y[1] + z[2]; if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); return [(y[2] - z[1]) * s, (z[0] - x[2]) * s, (x[1] - y[0]) * s, 0.25 / s]; } if (x[0] > y[1] && x[0] > z[2]) { const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]); return [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; } if (y[1] > z[2]) { const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]); return [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; } const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]); return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s]; };
const find = (a: Float32Array, x: number): number => { let lo = 0, hi = a.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m] <= x) lo = m; else hi = m - 1; } return lo; };
/** Cells of a column that still stand on the ground: the lowest one there is. */
export const lowest = (s: StructureDef, ix: number, iz: number): number => { for (let iy = 0; iy < s.ny; iy++) if (has(s, ix, iy, iz)) return local(s, ix, iy, iz); return -1; };
