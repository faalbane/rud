/** What the crash does to the buildings. Breaking a cell is four bytes in tCell; everything else here is about what becomes visible behind it: torn floors and walls, windows, soot, falling pieces, heaps of rubble. */
import type * as THREE from 'three';
import type { BodyState, PlaceLayout, SimEvent, SimView, StructureDef, Vec3 } from '../../types.ts';
import type { FrameCtx } from '../module.ts';
import { KIND, MODE } from './glsl.ts';
import { lowest, type Patches, Ruins, type Slots, wallOf } from './ruin.ts';
import { type Store, UNITS, W } from './store.ts';
import { d0, d1, d2, dice } from './styles.ts';
import { houseHue, onFace, partyWall, slopes, shaderSeed } from './dress.ts';
import { type Block, cellOn, colour, containerTint, FACES, has, local, pack, type Pen, type Placed, planeOf, SIDES } from './town.ts';
import type { View } from './view.ts';

/** Cells from here on are not real: 1,000 for loose bodies, then one that never breaks. */
export const LOOSE = 17408, ALWAYS = LOOSE + 1022; const BODIES = 1000, SPARE = 260, HEAP = 6.5, HEAPS = 170, LAST = UNITS - 1;
/** How far windows break (times the radius of a blast) and how much falls in heaps. */
const GLASS: Partial<Record<StructureDef['style'], number>> = { glass: 2.6, retail: 2.2, greenhouse: 3, concrete: 1.8, deco: 1.7, brick: 1.7, house: 1.6 };
/** A beam that has come to rest on its end: it falls over. low: where it stands, up: the way it points, axis and angle: how it goes down. */
interface Beam { t: number; long: number; low: Vec3; up: Vec3; axis: Vec3; angle: number; x: number; z: number; }
interface Heap { at: Placed[]; /** Sizes of the pieces when all of them have arrived, three each. */ size: number[]; b: Block; x: number; z: number; key: number; amount: number; shown: number; }
const RUBBLE = [pack(0.33, 0.325, 0.31), pack(0.25, 0.245, 0.235), pack(0.38, 0.365, 0.335), pack(0.29, 0.275, 0.25)], STEEL = [pack(0.085, 0.09, 0.10), pack(0.13, 0.075, 0.05), pack(0.17, 0.17, 0.175), pack(0.20, 0.085, 0.04)], PLANK = [pack(0.33, 0.24, 0.145), pack(0.24, 0.14, 0.08)];
/** Carpets and curtains. */
const CLOTH = [pack(0.19, 0.055, 0.045), pack(0.09, 0.12, 0.17), pack(0.30, 0.26, 0.19), pack(0.10, 0.13, 0.09), pack(0.36, 0.34, 0.30), pack(0.24, 0.17, 0.09), pack(0.16, 0.15, 0.15)];
const H = Math.SQRT1_2, N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

export class Live {
  version = 0; private alive = new Uint8Array(0); private cluster = new Uint16Array(0); private owner = new Uint16Array(0); private l: PlaceLayout | null = null; private slot = new Map<number, number>(); private slots = 0; private bodies = new Map<number, number>(); private nBodies = 0; private heaps = new Map<number, Heap>(); private growing: Heap[] = []; private seen: Store[] = []; private touched = false; private moved = false; private todo: number[] = []; /** Cells each building has lost. */ private lost = new Uint16Array(UNITS); private beams = new Map<number, Beam>(); readonly ruins: Ruins;
  constructor(private readonly pen: Pen, private readonly blocks: Block[], private readonly cells: Uint8Array, private readonly tCell: THREE.DataTexture, private readonly xf: Float32Array, private readonly tXf: THREE.DataTexture, private readonly rows: Float32Array, private readonly tRows: THREE.DataTexture, private readonly sw: number, private readonly view: View, patches: Patches | null, much: number) { this.ruins = new Ruins(pen, this.rows_(), patches, (x, z) => this.dry(x, z), much); }
  /** Bodies and ruins ride on the same rows of tXf; the last ones are kept for bodies. */
  private rows_(): Slots { return {
    take: () => { if (this.nBodies >= BODIES - SPARE) return -1; const k = this.nBodies++, o = (LOOSE + k) * 4; this.identity(256 + k); this.cells[o] = k & 255; this.cells[o + 1] = 1 + (k >> 8); this.touched = true; return k; }, cell: (k) => (k < 0 ? ALWAYS : LOOSE + k),
    lift: (k, y) => { const o = (256 + k) * 16 + 9; if (this.xf[o] !== Math.fround(y)) { this.xf[o] = y; this.moved = true; } }, swell: (k, v) => { this.xf[(256 + k) * 16 + 12] = v; this.moved = true; }, dirty: (k) => { const o = (LOOSE + k) * 4; this.cells[o + 2] = 235; this.cells[o + 3] = 70; this.touched = true; }, free: (x, z) => this.dry(x, z) && !this.walled(x, z),
  }; }
  off(): void { this.l = null; }
  load(l: PlaceLayout): void { let n = 0; for (const s of l.structures) n = Math.max(n, s.cell0 + s.cells); if (this.alive.length < n) { this.alive = new Uint8Array(n); this.cluster = new Uint16Array(n); this.owner = new Uint16Array(n); } l.structures.forEach((s, i) => this.owner.fill(i, s.cell0, s.cell0 + s.cells)); this.l = l; this.reset(); }
  reset(): void {
    if (!this.l) return; this.cells.fill(0); for (let i = 0; i < BODIES; i++) this.cells[(LOOSE + i) * 4] = 255; this.alive.fill(1); for (const b of this.blocks) { const { s } = b; if (s.mask) for (let i = 0; i < s.cells; i++) this.alive[s.cell0 + i] = s.mask[i]; b.broken = false; this.view.r[s.id] = b.r; this.rows[(s.id * this.sw + 3) * 4 + 3] = 0; }
    this.cluster.fill(0); this.slot.clear(); this.slots = 0; this.bodies.clear(); this.nBodies = 0; this.heaps.clear(); this.growing.length = 0; this.lost.fill(0); this.beams.clear(); this.ruins.reset(); this.todo.length = 0; for (const s of Object.values(this.pen.st)) s.reset(); this.tCell.needsUpdate = this.tRows.needsUpdate = true; this.version++; this.view.dirty = true; this.view.unit(LAST, 0, 0, 0, 1e6); this.touched = false;
  }
  update(f: FrameCtx): void {
    if (!this.l) return; this.scan(f.sim); this.pieces(f.sim, f.alpha); this.loose(f.sim, f.alpha, f.dt); this.grow(f.dt); this.ruins.update(f.sim, f.dt > 0 ? Math.max(f.dt, Math.min(f.realDt, 0.05)) : 0, f.camera.position, f.focus, f.realDt, f.alpha); if (this.ruins.added) { this.ruins.added = false; this.view.dirty = true; }
    if (this.touched) { this.tCell.needsUpdate = true; this.touched = false; this.version++; } if (this.moved) { this.tXf.needsUpdate = this.view.loose = true; this.moved = false; }
  }

  // ── cells ──
  private scan(sim: SimView): void {
    const a = sim.cellAlive, c = sim.cellCluster, n = Math.min(a.length, this.l!.structures.length ? this.alive.length : 0), { alive, cluster, cells, todo } = this; todo.length = 0;
    for (let i = 0; i < n; i++) {
      if (a[i] === alive[i] && c[i] === cluster[i]) continue; if (!alive[i]) { cluster[i] = c[i]; continue; } if (!a[i]) { alive[i] = 0; cells[i * 4] = 255; } else { let k = 0; if (c[i]) { k = this.slot.get(c[i]) ?? 0; if (!k) { k = 1 + (this.slots++ % 254); this.slot.set(c[i], k); this.identity(k); } } cells[i * 4] = k; } cluster[i] = c[i]; todo.push(i);
    }
    if (!todo.length) return; this.touched = this.view.dirty = true; const pen = this.pen; pen.live = true;
    for (const i of todo) { const b = this.blocks[this.owner[i]]; if (b && !b.broken) this.split(b); } for (const i of todo) { const b = this.blocks[this.owner[i]]; if (!b) continue; if (b.walled) this.around(b, i); this.gone(b, i); } pen.live = false;
  }
  /** Counts what has fallen, and tells the ruins when a column has lost its foot. */
  private gone(b: Block, c: number): void { const { s } = b, k = c - s.cell0, ix = k % s.nx, iz = Math.floor(k / s.nx) % s.nz; if (!this.alive[c]) this.lost[s.id]++; this.ruins.fell(b, this.lost[s.id]); if (lowest(s, ix, iz) === k) { this.ruins.opened(b, ix, iz, this.lost[s.id]); this.pen.live = true; } }
  private identity(k: number): void { const o = k * 16; this.xf.fill(0, o, o + 16); this.xf[o + 3] = 1; this.moved = true; }
  /** First damage: the big rectangles of this building give way to one face per cell. */
  private split(b: Block): void {
    b.broken = true; const { s } = b; this.rows[(s.id * this.sw + 3) * 4 + 3] = 1; this.tRows.needsUpdate = true; this.view.r[s.id] = b.r + 12; if (!b.walled) return; const pen = this.pen.at(b, s.id), all = colour(b.look.wall), e = b.look.edge, seed = shaderSeed(s);
    for (let iy = 0; iy < s.ny; iy++) for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) {
      const k = local(s, ix, iy, iz), c = s.cell0 + k; if (!has(s, ix, iy, iz) || !this.alive[c]) continue; const roof = !has(s, ix, iy + 1, iz), hue = b.look.rows ? colour(houseHue(b.look.wall, ix, seed)) : all;
      for (let f = 0; f < 6; f++) {
        const n = FACES[f].n; if (has(s, ix + n[0], iy + n[1], iz + n[2]) || (f === 3 && iy === 0)) continue; const [layer, u, v] = cellOn(s, f, ix, iy, iz), plane = planeOf(s, f, layer); pen.wall(f === 2 ? KIND.roof : f === 3 ? KIND.under : KIND.facade, f, c, plane, u, v, 1, 1);
        if (f === 2 || f === 3) continue; const w = f < 2 ? s.sz : s.sx, half = (f < 2 ? s.nz : s.nx) * w / 2, mid = (u + 0.5) * w - half; if (roof && e !== 'none') { const [x, z] = onFace(s, f, plane, mid, 0); pen.part('parapet_' + e, c, x, (iy + 1) * s.sy, z, w, 1, 1, { yaw: FACES[f].q, tint: hue }); } if (roof && b.look.cornice) { const [x, z] = onFace(s, f, plane, mid, 0); pen.part(b.look.cornice, c, x, (iy + 1) * s.sy, z, w, 1, 1, { yaw: FACES[f].q, tint: hue }); } if (roof && s.look === 'mansard') slopes(pen, f, plane, (iy + 1) * s.sy, u, 1, c);
      }
      if (b.look.corner !== 'none') for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) if (!has(s, ix + dx, iy, iz) && !has(s, ix, iy, iz + dz)) pen.part('corner_' + b.look.corner, c, (ix + (dx > 0 ? 1 : 0) - s.nx / 2) * s.sx, iy * s.sy, (iz + (dz > 0 ? 1 : 0) - s.nz / 2) * s.sz, 1, s.sy, 1, { yaw: dx < 0 ? (dz > 0 ? 0 : -Math.PI / 2) : dz > 0 ? Math.PI / 2 : Math.PI, tint: hue });
    }
  }
  /** Cell c is gone or has come loose: its neighbours that are still there show what was inside, and so does c if it rides away. */
  private around(b: Block, c: number): void {
    const { s } = b, k = c - s.cell0, ix = k % s.nx, r = Math.floor(k / s.nx), iz = r % s.nz, iy = Math.floor(r / s.nz), here = this.alive[c], mine = this.cluster[c];
    for (let f = 0; f < 6; f++) { const n = N6[f], x = ix + n[0], y = iy + n[1], z = iz + n[2]; if (!has(s, x, y, z)) continue; const o = s.cell0 + local(s, x, y, z); if (!this.alive[o] || (here && this.cluster[o] === mine)) continue; this.open(b, o, x, y, z, f ^ 1); if (here) this.open(b, c, ix, iy, iz, f); this.hurt(o, 150 + (dice(o, c, 3) & 95), here ? 0 : 60); }
  }
  /** The side f of a cell stands open. The last pages are kept for rubble. */
  private open(b: Block, c: number, ix: number, iy: number, iz: number, f: number): void {
    const { s } = b, pen = this.pen.at(b, s.id), [layer, u, v] = cellOn(s, f, ix, iy, iz), plane = planeOf(s, f, layer), h = dice(c, f, 77), hue = colour(b.look.wall); pen.wall(f === 2 || f === 3 ? KIND.floor : KIND.torn, f, c, plane, u, v, 1, 1);
    if (s.look === 'mansard' && f !== 2 && f !== 3 && !has(s, ix, iy + 1, iz)) partyWall(pen, f, plane, (iy + 1) * s.sy, u, c);
    if (pen.st.k32.left < 50) return; const frame = s.mat !== 'brick' && s.mat !== 'wood' && s.style !== 'house', x0 = (ix + 0.5 - s.nx / 2) * s.sx, z0 = (iz + 0.5 - s.nz / 2) * s.sz, wide = Math.min(s.sx, s.sz) / 7.5;
    if (f === 3) { if (frame && d0(h) < 0.6) pen.part('tear_under', c, x0, iy * s.sy, z0, s.sx / 7.5, 1, s.sz / 7.5, { yaw: Math.floor(d1(h) * 4) * Math.PI / 2 * (s.sx === s.sz ? 1 : 2) }); return; }
    if (f === 2) { // the floor lies open: heaps, stumps of columns, and here and there the foot of the storey that stood on it
      const y = (iy + 1) * s.sy; if (d0(h) < 0.5) { const k = 0.55 + 0.4 * d1(h), e = { yaw: d2(h) * 6.28, tint: hue }, w = wide * 7.5 / 8.4 * k * 1.15, name = 'heap_' + heapOf(s); pen.part(name, c, x0, y - 0.03, z0, w, w * 0.8, w, e); pen.part(name + '_b', c, x0, y - 0.03, z0, w, w * 0.8, w, { ...e, meshlet: h & 1 }); }
      if (frame && d1(h) < 0.4) pen.part(`ruin_stump_${h & 1}`, c, x0 + s.sx * (d2(h) < 0.5 ? 0.42 : -0.42), y, z0 + s.sz * (d0(h) < 0.25 ? 0.42 : -0.42), 0.9, 0.5 + 0.7 * d2(h), 0.9, { yaw: d0(h) * 6.28 });
      for (const g of SIDES) { const k = dice(c, g, 79), [dx, , dz] = FACES[g].n; if (has(s, ix + dx, iy, iz + dz) || d0(k) > 0.62 || iy + 1 >= s.ny) continue; const [l2, u2] = cellOn(s, g, ix, iy, iz), w = g < 2 ? s.sz : s.sx, [x, z] = onFace(s, g, planeOf(s, g, l2), (u2 + 0.5) * w - (g < 2 ? s.nz : s.nx) * w / 2, 0); pen.part(s.style === 'glass' ? 'ruin_wall_glass_0' : `ruin_wall_${wallOf(b)}_${k & 1}`, c, x, y, z, w / 7.5, s.sy / 7.4 * (0.55 + 0.6 * d1(k)), 1, { yaw: FACES[g].q, tint: hue }); }
      return; }
    const w = f < 2 ? s.sz : s.sx, half = (f < 2 ? s.nz : s.nx) * w / 2, [x, z] = onFace(s, f, plane, (u + 0.5) * w - half, 0), kind = frame ? 'frame' : s.mat === 'brick' ? 'brick' : 'wood', e = { yaw: FACES[f].q, tint: hue }, n = dice(h, 3, 5), cloth = { ...e, tint: CLOTH[(n >>> 5) % CLOTH.length] }, put = (name: string): void => { pen.part(name, c, x, iy * s.sy, z, w / 7.5, s.sy / 7.4, 1, name.startsWith('tear_') ? cloth : e); };
    put(kind === 'frame' && d0(n) < 0.7 ? `tear_edge_${n & 1}` : kind === 'brick' && d0(n) < 0.5 ? 'tear_edge_2' : 'torn_' + kind); if (d1(n) < 0.86) put(kind === 'frame' && d2(n) < 0.8 ? `tear_${Math.floor(d2(n) * 5)}` : kind === 'brick' && d2(n) < 0.55 ? 'tear_4' : `torn_${kind}_b`);
  }
  private hurt(c: number, glass: number, soot: number): void { const o = c * 4, g = Math.min(255, glass), t = Math.min(255, soot); if (g > this.cells[o + 2]) { this.cells[o + 2] = g; this.touched = true; } if (t > this.cells[o + 3]) { this.cells[o + 3] = t; this.touched = true; } }
  /** A blast breaks windows much further out than walls, and blackens what is close. */
  private blast(x: number, y: number, z: number, radius: number, force: number, burns: boolean): void {
    for (const b of this.blocks) {
      const { s } = b, R = radius * (GLASS[s.style] ?? 1.5); if (Math.hypot(b.cx - x, b.cy - y, b.cz - z) > b.r + R) continue; const dx = x - s.x, dz = z - s.z, lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos, ly = y - s.y;
      for (let iy = 0, i = 0; iy < s.ny; iy++) for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++, i++) { const c = s.cell0 + i; if (!this.alive[c]) continue; const d = Math.hypot((ix + 0.5 - s.nx / 2) * s.sx - lx, (iy + 0.5) * s.sy - ly, (iz + 0.5 - s.nz / 2) * s.sz - lz); if (d < R) this.hurt(c, 290 * force * (1 - d / R), burns && d < radius * 0.8 ? 230 * force * (1 - d / (radius * 0.8)) : 0); }
    }
  }

  // ── things that move ──
  private put(slot: number, b: { pos: Vec3; prev: Vec3; quat: readonly number[]; prevQuat: readonly number[] }, a: number, origin: Vec3 | null): void {
    const x = this.xf, o = slot * 16, q = b.quat, p = b.prevQuat, s = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3] < 0 ? -1 : 1; let l = 0; for (let i = 0; i < 4; i++) { const v = p[i] + (q[i] * s - p[i]) * a; x[o + i] = v; l += v * v; } l = 1 / Math.sqrt(l || 1); for (let i = 0; i < 4; i++) x[o + i] *= l;
    for (let i = 0; i < 3; i++) { x[o + 4 + i] = origin ? origin[i] : 0; x[o + 8 + i] = b.prev[i] + (b.pos[i] - b.prev[i]) * a; } this.moved = true;
  }
  private pieces(sim: SimView, a: number): void {
    for (const c of sim.clusters) { if (c.done) continue; const k = this.slot.get(c.id); if (!k) continue; this.put(k, c, a, c.origin); const b = this.blocks[c.struct], v = this.view; if (!b) continue; const r = b.r + 12 + Math.hypot(c.pos[0] - c.origin[0], c.pos[1] - c.origin[1], c.pos[2] - c.origin[2]); if (r > v.r[c.struct]) { v.r[c.struct] = r + 6; v.dirty = true; } } // what has come loose may leave the ball of its building
  }
  /** Large blocks of wall and slab, and containers that have come off the stack. */
  private loose(sim: SimView, a: number, dt: number): void {
    for (const b of sim.bodies) {
      if (b.kind !== 'chunk' && b.kind !== 'container') continue; let k = this.bodies.get(b.id); if (k === undefined) { if (b.hidden || this.nBodies >= BODIES) continue; k = this.nBodies++; this.bodies.set(b.id, k); this.cells[(LOOSE + k) * 4] = k & 255; this.cells[(LOOSE + k) * 4 + 1] = 1 + (k >> 8); this.cells[(LOOSE + k) * 4 + 3] = 45 + (dice(b.id, b.cell, 3) % 115); /* nothing that has been torn out of a house is clean */ this.shape(b, k); this.touched = this.view.dirty = true; }
      const o = (LOOSE + k) * 4; if (b.hidden) { if (this.cells[o] !== 255 || this.cells[o + 1]) { this.cells[o] = 255; this.cells[o + 1] = 0; this.touched = true; } continue; } if (b.mat === 'steel' && b.hz > 2 && b.kind === 'chunk' && this.topple(b, k, dt)) continue; if (b.asleep && b.pos[0] === b.prev[0] && b.pos[1] === b.prev[1] && this.xf[(256 + k) * 16 + 3] !== 0 && Math.abs(this.xf[(256 + k) * 16 + 8] - b.pos[0]) < 1e-4 && Math.abs(this.xf[(256 + k) * 16 + 9] - b.pos[1]) < 1e-4) continue; this.put(256 + k, b, a, null);
    }
  }
  /** The simulation leaves a few beams standing on their ends. Nobody believes that for long, so they are drawn falling over, to a side where there is room. */
  private topple(b: BodyState, k: number, dt: number): boolean {
    let m = this.beams.get(k); const q = b.quat, p = b.pos; if (!b.asleep || (m && (m.x !== p[0] || m.z !== p[2]))) { if (m) this.beams.delete(k); return false; }
    if (!m) {
      const ax = 2 * (q[0] * q[2] + q[3] * q[1]), ay = 2 * (q[1] * q[2] - q[3] * q[0]), az = 1 - 2 * (q[0] * q[0] + q[1] * q[1]), s = ay > 0 ? 1 : -1, foot = p[1] - Math.abs(ay) * b.hz; if (Math.abs(ay) < 0.26 || foot > 2.5) return false;
      const up: Vec3 = [ax * s, ay * s, az * s], h = dice(b.id, k, 21), lean = Math.hypot(up[0], up[2]), a0 = lean > 0.1 ? Math.atan2(up[2], up[0]) : d0(h) * 6.283, low: Vec3 = [p[0] - up[0] * b.hz, Math.max(foot, 0.24), p[2] - up[2] * b.hz]; let a = a0; for (let i = 0; i < 9; i++) { a = a0 + ((i + 1) >> 1) * (i & 1 ? 1 : -1) * 0.7; if (!this.walled(low[0] + Math.cos(a) * b.hz * 2, low[2] + Math.sin(a) * b.hz * 2) && !this.walled(low[0] + Math.cos(a) * b.hz, low[2] + Math.sin(a) * b.hz)) break; }
      const e = 0.02 + 0.10 * d1(h), to: Vec3 = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], c: Vec3 = [up[1] * to[2] - up[2] * to[1], up[2] * to[0] - up[0] * to[2], up[0] * to[1] - up[1] * to[0]], l = Math.hypot(...c) || 1; m = { t: 0, long: 1.1 + 0.12 * b.hz, low, up, axis: [c[0] / l, c[1] / l, c[2] / l], angle: Math.acos(Math.min(1, Math.max(-1, up[0] * to[0] + up[1] * to[1] + up[2] * to[2]))), x: p[0], z: p[2] }; this.beams.set(k, m);
    }
    if (m.t >= 1) return true; m.t = Math.min(1, m.t + dt / m.long); const u = m.t, f = u < 0.86 ? (u / 0.86) ** 2.7 : 1 - 0.035 * Math.sin(((u - 0.86) / 0.14) * Math.PI), an = m.angle * f, S = Math.sin(an / 2), C = Math.cos(an / 2), [x, y, z] = m.axis, r = [x * S, y * S, z * S, C] as const, x_ = this.xf, o = (256 + k) * 16;
    x_[o] = r[3] * q[0] + r[0] * q[3] + r[1] * q[2] - r[2] * q[1]; x_[o + 1] = r[3] * q[1] - r[0] * q[2] + r[1] * q[3] + r[2] * q[0]; x_[o + 2] = r[3] * q[2] + r[0] * q[1] - r[1] * q[0] + r[2] * q[3]; x_[o + 3] = r[3] * q[3] - r[0] * q[0] - r[1] * q[1] - r[2] * q[2];
    const [ux, uy, uz] = m.up, cs = Math.cos(an), sn = Math.sin(an), d = (x * ux + y * uy + z * uz) * (1 - cs); x_[o + 4] = x_[o + 5] = x_[o + 6] = 0; x_[o + 8] = m.low[0] + b.hz * (ux * cs + (y * uz - z * uy) * sn + x * d); x_[o + 9] = m.low[1] + b.hz * (uy * cs + (z * ux - x * uz) * sn + y * d); x_[o + 10] = m.low[2] + b.hz * (uz * cs + (x * uy - y * ux) * sn + z * d); this.moved = true; return true;
  }
  /** Does a building still stand here? */
  private walled(x: number, z: number): boolean { for (const b of this.blocks) { const { s } = b, dx = x - s.x, dz = z - s.z; if (Math.abs(dx) + Math.abs(dz) > b.r * 1.5 || s.y > 3) continue; const ix = Math.floor((dx * b.cos - dz * b.sin) / s.sx + s.nx / 2), iz = Math.floor((dx * b.sin + dz * b.cos) / s.sz + s.nz / 2); if (has(s, ix, 0, iz) && this.alive[s.cell0 + local(s, ix, 0, iz)] && !this.cluster[s.cell0 + local(s, ix, 0, iz)]) return true; } return false; }
  private shape(b: BodyState, k: number): void {
    const own = this.blocks[b.ref]; if (!own) return; const pen = this.pen.at(own, LAST, own.s.id), { s } = own, h = dice(b.id, b.cell, 9), hue = colour(own.look.wall), cell = LOOSE + k; pen.live = true; const free = { s: { ...s, x: 0, y: 0, z: 0, yaw: 0 }, look: own.look, walled: false, cos: 1, sin: 0, cx: 0, cy: 0, cz: 0, r: 1, bays: own.bays, storeys: 1, broken: false, tip: [] } satisfies Block; pen.b = free;
    const x = b.hx * 2, y = b.hy * 2, z = b.hz * 2, tint = containerTint(b.cell * 4 + (h & 1));
    if (b.kind === 'container' || s.style === 'container') { const n = x > 4 ? 2 : 1; for (let i = 0; i < n; i++) { const o = (i + 0.5 - n / 2) * (x / n), t = i ? containerTint(b.cell * 4 + 1 - (h & 1)) : tint; pen.part('box_corrugated', cell, o, 0, 0, Math.min(2.44, x / n), y, z, { tint: t }); pen.part('cont_detail', cell, o, -b.hy, 0, Math.min(1, x / n / 2.44), y / 2.6, z / 12.2, { tint: t }); } }
    else if (b.mat === 'glass') pen.part(`chunk_glass_${h & 1}`, cell, 0, 0, 0, x, z, 0.55, { tint: hue, q: [H, 0, 0, H] }); // a pane lies flat in its body
    else if (b.mat === 'steel') pen.part(own.walled && s.style !== 'warehouse' && h & 1 ? 'column' : 'girder', cell, 0, 0, 0, Math.max(x, 0.42), Math.max(y, 0.5), z, { tint: own.walled || s.style === 'ship' ? (h & 2 ? 0x353433 : s.style === 'ship' ? 0x402a22 : 0x33394a) : hue }); // out of a house come concrete columns and dark steel; a crane keeps its paint, a ship is primer and rust inside
    else pen.part(`chunk_${b.mat === 'brick' ? 'brick' : b.mat === 'wood' ? 'wood' : 'slab'}_${h & 1}`, cell, 0, 0, 0, x, y, z, { tint: hue });
    pen.live = false;
  }

  // ── rubble ──
  private pile(b: Block, x: number, z: number, amount: number): void {
    if (this.ruins.covers(b, x, z)) return; const gx = Math.floor(x / HEAP), gz = Math.floor(z / HEAP), key = gx * 8192 + gz; let m = this.heaps.get(key);
    if (!m) { if (this.heaps.size >= HEAPS) return; const h = dice(gx, gz, 5); m = { at: [], size: [], b, x: (gx + 0.1 + 0.8 * d0(h)) * HEAP, z: (gz + 0.1 + 0.8 * d1(h)) * HEAP, key, amount: 0, shown: 0 }; this.heaps.set(key, m); this.heap(m, 0); }
    if (m.amount === m.shown) this.growing.push(m); const was = m.amount; m.amount = Math.min(9, was + amount); for (const k of [1.6, 4]) if (was < k && m.amount >= k) this.heap(m, k);
  }
  /** What lies in the street in one place: a dozen pieces of what this building is made of, few large and many small, and under a lot of them a low mound. They come one after the other. */
  private heap(m: Heap, more: number): void {
    const { b } = m, { s } = b, pen = this.pen.at(b, s.id), kind = heapOf(s), hue = colour(b.look.wall), x0 = m.x - s.x, z0 = m.z - s.z, wide = more > 2 ? 3.6 : more ? 3.0 : 2.4, n = more ? 10 : 9, scrap = kind === 'steel' && !b.walled; pen.live = true; pen.b = { ...b, s: { ...s, yaw: 0, y: 0 }, cos: 1, sin: 0 }; pen.log = m.at;
    const put = (name: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, e: Parameters<Pen['part']>[8]): void => { const k = m.at.length; pen.part(name, ALWAYS, x0 + x, y, z0 + z, 0, 0, 0, e); for (let i = k; i < m.at.length; i++) m.size.push(sx, sy, sz); };
    if (more > 2) put(`heap_${kind}`, 0, -0.06, 0, 0.72, 0.42, 0.72, { yaw: d2(dice(m.key, 4, 4)) * 6.28, tint: hue });
    for (let i = 0; i < n; i++) {
      const h = dice(m.key, i, 7 + more), g = dice(m.key, i, 8 + more), a = d0(h) * 6.283, d = wide * Math.sqrt(d1(h)), L = Math.min(2.6, 0.30 * Math.pow(0.02 + (0.98 * (i + d2(h))) / n, -0.58)) * (more ? 0.85 : 1), w = L * (0.5 + 0.4 * d0(g)), p = d1(g), y = more * 0.10 * (1 - d / wide), t = 0.04 + 0.45 * d2(g) ** 2, ax = d0(g >>> 4) * 6.283, S = Math.sin(t / 2), C = Math.cos(t / 2), yw = (d1(h >>> 3) * 6.283) / 2, sy = Math.sin(yw), cy = Math.cos(yw), ux = Math.sin(ax), uz = -Math.cos(ax), e = { q: [ux * S * cy - uz * S * sy, C * sy, uz * S * cy + ux * S * sy, C * cy] as const, mode: MODE.dust, extra: 150 }, X = Math.cos(a) * d, Z = Math.sin(a) * d, grey = RUBBLE[g & 3], long = 1 + L * 1.2;
      if (scrap && p < 0.6) { if (p < 0.35) put('rb_sheet', X, y + 0.08, Z, L * 1.3, 0.9, w * 1.4, { ...e, tint: hue }); else put('rb_steel', X, y + 0.14, Z, 0.22, 0.28, long, { ...e, tint: p < 0.45 ? hue : STEEL[g & 3] }); }
      else if (kind === 'wood' && p < 0.65) put('rb_plank', X, y + 0.05, Z, 0.13, 0.05, long, { ...e, tint: p < 0.2 ? hue : PLANK[g & 1] });
      else if (kind === 'brick' && p < 0.55) put('rb_brick', X, y + L * 0.14, Z, 0.3 + L * 0.35, 0.25 + L * 0.22, 0.28 + L * 0.2, e);
      else if (p < 0.72) put(`rs_${(g >>> 5) % 6}`, X, y + 0.06 + L * 0.03, Z, L, 0.08 + L * 0.07, w, { ...e, tint: d2(h >>> 2) < 0.3 ? hue : grey }); else if (p < 0.90) put(`rb_${(g >>> 5) % 3}`, X, y + L * 0.12, Z, L * 0.6, w * 0.5, w * 0.6, { ...e, tint: grey }); else if (p < 0.95) put('rb_steel', X, y + 0.12, Z, 0.18, 0.24, long, { ...e, tint: STEEL[g & 3] }); else put('rb_bars', X, y, Z, 0.8, 0.8, 0.8, e);
    }
    pen.log = null; pen.live = false; const v = this.view, R = Math.hypot(x0, z0) + 6; if (R > v.r[s.id]) v.r[s.id] = R;
  }
  private grow(dt: number): void {
    if (!this.growing.length) return; const { seen } = this; seen.length = 0; for (let i = this.growing.length - 1; i >= 0; i--) {
      const m = this.growing[i], was = m.shown; m.shown += (m.amount - m.shown) * Math.min(1, dt * 3.5); if (m.amount - m.shown < 0.02) { m.shown = m.amount; this.growing[i] = this.growing[this.growing.length - 1]; this.growing.pop(); }
      for (let j = 0; j < m.at.length; j++) { const T = j < 9 ? j * 0.09 : 1.2 + (j - 9) * 0.22, k = Math.min(1, Math.max(0, (m.shown - T) * 3)); if (k <= 0 || (was - T) * 3 >= 1) continue; const { st: q, n } = m.at[j], o = n * W; q.f[o + 7] = m.size[j * 3] * k; q.f[o + 8] = m.size[j * 3 + 1] * k; q.f[o + 9] = m.size[j * 3 + 2] * k; q.touch(n); if (!seen.includes(q)) seen.push(q); }
    }
    for (const q of seen) this.view.stir(q);
  }

  events(events: readonly SimEvent[], _f: FrameCtx): void {
    if (!this.l) return;
    for (const e of events) {
      if (e.t === 'explosion') this.blast(e.pos[0], e.pos[1], e.pos[2], e.radius * 1.4, 0.9, true); else if (e.t === 'boom') this.blast(e.pos[0], e.pos[1], e.pos[2], 60, 1, true); else if (e.t === 'impact') this.blast(e.pos[0], e.pos[1], e.pos[2], 46, 1, false);
      else if (e.t === 'cell') {
        const b = this.blocks[e.s]; if (!b || !this.dry(e.pos[0], e.pos[2])) continue; const { s } = b, low = e.pos[1] - s.y < 13, k = low ? 0.25 : 0.55, R = Math.max(s.nx * s.sx, s.nz * s.sz) * 0.5; if (!low && e.fate === 'chunk') continue; const h = dice(e.c, 1, 1), v = Math.min(1.6, s.sx * s.sy * s.sz / 400);
        if (!low && Math.hypot(e.pos[0] - s.x, e.pos[2] - s.z) < R * 1.3) { // from high up it lands all over the plot; where the ground floor still stands, in front of it
          const a = d0(h) * 6.283, C = Math.cos(a), S = Math.sin(a); let d = R * 1.35 * Math.sqrt(d1(h)); const ix = Math.floor((C * d * b.cos - S * d * b.sin) / s.sx + s.nx / 2), iz = Math.floor((C * d * b.sin + S * d * b.cos) / s.sz + s.nz / 2); if (has(s, ix, 0, iz) && this.alive[s.cell0 + local(s, ix, 0, iz)]) d = R * 1.05 + d1(h) ** 2 * 16; this.pile(b, s.x + C * d, s.z + S * d, 0.8 * v);
        } else this.pile(b, e.pos[0] + Math.max(-14, Math.min(14, e.vel[0] * k)), e.pos[2] + Math.max(-14, Math.min(14, e.vel[2] * k)), (low ? 1.2 : 0.6) * v);
      }
    }
  }
  /** Rubble does not pile up on water. */
  private dry(x: number, z: number): boolean { const g = this.l!.grid, c = Math.floor((x - g.x0) / g.pitch), r = Math.floor((z - g.z0) / g.pitch); return this.l!.def.blocks[r]?.[c] !== '~'; }
}
const heapOf = (s: StructureDef): string => s.mat === 'brick' ? 'brick' : s.mat === 'wood' || s.style === 'house' ? 'wood' : s.mat === 'glass' || s.mat === 'steel' ? 'steel' : 'concrete';
