/** What the crash does to the buildings. Breaking a cell is four bytes in tCell; everything else here is about what becomes visible behind it: torn floors and walls, windows, soot, falling pieces, heaps of rubble. */
import type * as THREE from 'three';
import type { BodyState, PlaceLayout, SimEvent, SimView, StructureDef, Vec3 } from '../../types.ts';
import type { FrameCtx } from '../module.ts';
import { KIND } from './glsl.ts';
import { UNITS, W } from './store.ts';
import { d0, d1, d2, dice } from './styles.ts';
import { houseHue, onFace, partyWall, slopes, shaderSeed } from './dress.ts';
import { type Block, colour, containerTint, FACES, has, local, type Pen, type Placed, planeOf } from './town.ts';
import type { View } from './view.ts';

/** Cells from here on are not real: 1,000 for loose bodies, then one that never breaks. */
export const LOOSE = 17408, ALWAYS = LOOSE + 1022; const BODIES = 1000, HEAP = 6.5, HEAPS = 170, LAST = UNITS - 1;
/** How far windows break (times the radius of a blast) and how much falls in heaps. */
const GLASS: Partial<Record<StructureDef['style'], number>> = { glass: 2.6, retail: 2.2, greenhouse: 3, concrete: 1.8, deco: 1.7, brick: 1.7, house: 1.6 };
interface Heap { at: Placed[]; b: Block; x: number; z: number; yaw: number; amount: number; shown: number; }
const H = Math.SQRT1_2, N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

export class Live {
  version = 0; private alive = new Uint8Array(0); private cluster = new Uint16Array(0); private owner = new Uint16Array(0); private l: PlaceLayout | null = null; private slot = new Map<number, number>(); private slots = 0; private bodies = new Map<number, number>(); private nBodies = 0; private heaps = new Map<number, Heap>(); private growing: Heap[] = []; private touched = false; private moved = false; private todo: number[] = [];
  constructor(private readonly pen: Pen, private readonly blocks: Block[], private readonly cells: Uint8Array, private readonly tCell: THREE.DataTexture, private readonly xf: Float32Array, private readonly tXf: THREE.DataTexture, private readonly rows: Float32Array, private readonly tRows: THREE.DataTexture, private readonly sw: number, private readonly view: View) {}
  off(): void { this.l = null; }
  load(l: PlaceLayout): void { let n = 0; for (const s of l.structures) n = Math.max(n, s.cell0 + s.cells); if (this.alive.length < n) { this.alive = new Uint8Array(n); this.cluster = new Uint16Array(n); this.owner = new Uint16Array(n); } l.structures.forEach((s, i) => this.owner.fill(i, s.cell0, s.cell0 + s.cells)); this.l = l; this.reset(); }
  reset(): void {
    if (!this.l) return; this.cells.fill(0); for (let i = 0; i < BODIES; i++) this.cells[(LOOSE + i) * 4] = 255; this.alive.fill(1); for (const b of this.blocks) { const { s } = b; if (s.mask) for (let i = 0; i < s.cells; i++) this.alive[s.cell0 + i] = s.mask[i]; b.broken = false; this.view.r[s.id] = b.r; this.rows[(s.id * this.sw + 3) * 4 + 3] = 0; }
    this.cluster.fill(0); this.slot.clear(); this.slots = 0; this.bodies.clear(); this.nBodies = 0; this.heaps.clear(); this.growing.length = 0; this.todo.length = 0; for (const s of Object.values(this.pen.st)) s.reset(); this.tCell.needsUpdate = this.tRows.needsUpdate = true; this.version++; this.view.dirty = true; this.view.unit(LAST, 0, 0, 0, 1e6); this.touched = false;
  }
  update(f: FrameCtx): void {
    if (!this.l) return; this.scan(f.sim); this.pieces(f.sim, f.alpha); this.loose(f.sim, f.alpha); this.grow(f.dt);
    if (this.touched) { this.tCell.needsUpdate = true; this.touched = false; this.version++; } if (this.moved) { this.tXf.needsUpdate = true; this.moved = false; }
  }

  // ── cells ──
  private scan(sim: SimView): void {
    const a = sim.cellAlive, c = sim.cellCluster, n = Math.min(a.length, this.l!.structures.length ? this.alive.length : 0), { alive, cluster, cells, todo } = this; todo.length = 0;
    for (let i = 0; i < n; i++) {
      if (a[i] === alive[i] && c[i] === cluster[i]) continue; if (!alive[i]) { cluster[i] = c[i]; continue; } if (!a[i]) { alive[i] = 0; cells[i * 4] = 255; } else { let k = 0; if (c[i]) { k = this.slot.get(c[i]) ?? 0; if (!k) { k = 1 + (this.slots++ % 254); this.slot.set(c[i], k); this.identity(k); } } cells[i * 4] = k; } cluster[i] = c[i]; todo.push(i);
    }
    if (!todo.length) return; this.touched = this.view.dirty = true; const pen = this.pen; pen.live = true;
    for (const i of todo) { const b = this.blocks[this.owner[i]]; if (b && !b.broken) this.split(b); } for (const i of todo) { const b = this.blocks[this.owner[i]]; if (b?.walled) this.around(b, i); } pen.live = false;
  }
  private identity(k: number): void { const o = k * 16; this.xf.fill(0, o, o + 16); this.xf[o + 3] = 1; this.moved = true; }
  /** First damage: the big rectangles of this building give way to one face per cell. */
  private split(b: Block): void {
    b.broken = true; const { s } = b; this.rows[(s.id * this.sw + 3) * 4 + 3] = 1; this.tRows.needsUpdate = true; this.view.r[s.id] = b.r + 12; if (!b.walled) return; const pen = this.pen.at(b, s.id), all = colour(b.look.wall), e = b.look.edge, seed = shaderSeed(s);
    for (let iy = 0; iy < s.ny; iy++) for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) {
      const k = local(s, ix, iy, iz), c = s.cell0 + k; if (!has(s, ix, iy, iz) || !this.alive[c]) continue; const roof = !has(s, ix, iy + 1, iz), hue = b.look.rows ? colour(houseHue(b.look.wall, ix, seed)) : all;
      for (let f = 0; f < 6; f++) {
        const n = FACES[f].n; if (has(s, ix + n[0], iy + n[1], iz + n[2]) || (f === 3 && iy === 0)) continue; const [layer, u, v] = this.place(s, f, ix, iy, iz), plane = planeOf(s, f, layer); pen.wall(f === 2 ? KIND.roof : f === 3 ? KIND.under : KIND.facade, f, c, plane, u, v, 1, 1);
        if (f === 2 || f === 3) continue; const w = f < 2 ? s.sz : s.sx, half = (f < 2 ? s.nz : s.nx) * w / 2, mid = (u + 0.5) * w - half; if (roof && e !== 'none') { const [x, z] = onFace(s, f, plane, mid, 0); pen.part('parapet_' + e, c, x, (iy + 1) * s.sy, z, w, 1, 1, { yaw: FACES[f].q, tint: hue }); } if (roof && b.look.cornice) { const [x, z] = onFace(s, f, plane, mid, 0); pen.part(b.look.cornice, c, x, (iy + 1) * s.sy, z, w, 1, 1, { yaw: FACES[f].q, tint: hue }); } if (roof && s.look === 'mansard') slopes(pen, f, plane, (iy + 1) * s.sy, u, 1, c);
      }
      if (b.look.corner !== 'none') for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) if (!has(s, ix + dx, iy, iz) && !has(s, ix, iy, iz + dz)) pen.part('corner_' + b.look.corner, c, (ix + (dx > 0 ? 1 : 0) - s.nx / 2) * s.sx, iy * s.sy, (iz + (dz > 0 ? 1 : 0) - s.nz / 2) * s.sz, 1, s.sy, 1, { yaw: dx < 0 ? (dz > 0 ? 0 : -Math.PI / 2) : dz > 0 ? Math.PI / 2 : Math.PI, tint: hue });
    }
  }
  /** Layer, column and row of a cell on face f (the inverse of cellBehind). */
  private place(s: StructureDef, f: number, x: number, y: number, z: number): [number, number, number] { switch (f) { case 0: return [s.nx - 1 - x, s.nz - 1 - z, y]; case 1: return [x, z, y]; case 4: return [s.nz - 1 - z, x, y]; case 5: return [z, s.nx - 1 - x, y]; case 2: return [s.ny - 1 - y, x, s.nz - 1 - z]; default: return [y, x, z]; } }
  /** Cell c is gone or has come loose: its neighbours that are still there show what was inside, and so does c if it rides away. */
  private around(b: Block, c: number): void {
    const { s } = b, k = c - s.cell0, ix = k % s.nx, r = Math.floor(k / s.nx), iz = r % s.nz, iy = Math.floor(r / s.nz), here = this.alive[c], mine = this.cluster[c];
    for (let f = 0; f < 6; f++) { const n = N6[f], x = ix + n[0], y = iy + n[1], z = iz + n[2]; if (!has(s, x, y, z)) continue; const o = s.cell0 + local(s, x, y, z); if (!this.alive[o] || (here && this.cluster[o] === mine)) continue; this.open(b, o, x, y, z, f ^ 1); if (here) this.open(b, c, ix, iy, iz, f); this.hurt(o, 150 + (dice(o, c, 3) & 95), here ? 0 : 60); }
  }
  /** The side f of a cell stands open. The last pages are kept for rubble. */
  private open(b: Block, c: number, ix: number, iy: number, iz: number, f: number): void {
    const { s } = b, pen = this.pen.at(b, s.id), [layer, u, v] = this.place(s, f, ix, iy, iz), plane = planeOf(s, f, layer), h = dice(c, f, 77), hue = colour(b.look.wall); pen.wall(f === 2 || f === 3 ? KIND.floor : KIND.torn, f, c, plane, u, v, 1, 1);
    if (s.look === 'mansard' && f !== 2 && f !== 3 && !has(s, ix, iy + 1, iz)) partyWall(pen, f, plane, (iy + 1) * s.sy, u, c);
    if (f === 3 || pen.st.k32.left < 50) return; if (f === 2) { if (d0(h) < 0.5) { const y = (iy + 1) * s.sy, x = (ix + 0.5 - s.nx / 2) * s.sx, z = (iz + 0.5 - s.nz / 2) * s.sz, k = 0.55 + 0.4 * d1(h); const e = { yaw: d2(h) * 6.28, tint: hue }, w = Math.min(s.sx, s.sz) / 8.4 * k * 1.15, name = 'heap_' + heapOf(s); pen.part(name, c, x, y - 0.03, z, w, w * 0.8, w, e); pen.part(name + '_b', c, x, y - 0.03, z, w, w * 0.8, w, { ...e, meshlet: h & 1 }); } return; }
    const w = f < 2 ? s.sz : s.sx, half = (f < 2 ? s.nz : s.nx) * w / 2, [x, z] = onFace(s, f, plane, (u + 0.5) * w - half, 0), kind = s.mat === 'brick' ? 'brick' : s.mat === 'wood' || s.style === 'house' ? 'wood' : 'frame', e = { yaw: FACES[f].q, tint: hue };
    pen.part('torn_' + kind, c, x, iy * s.sy, z, w / 7.5, s.sy / 7.4, 1, e); if (d0(h) < 0.75) pen.part(`torn_${kind}_b`, c, x, iy * s.sy, z, w / 7.5, s.sy / 7.4, 1, e);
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
  private loose(sim: SimView, a: number): void {
    for (const b of sim.bodies) {
      if (b.kind !== 'chunk' && b.kind !== 'container') continue; let k = this.bodies.get(b.id); if (k === undefined) { if (b.hidden || this.nBodies >= BODIES) continue; k = this.nBodies++; this.bodies.set(b.id, k); this.cells[(LOOSE + k) * 4] = k & 255; this.cells[(LOOSE + k) * 4 + 1] = 1 + (k >> 8); this.shape(b, k); this.touched = this.view.dirty = true; }
      const o = (LOOSE + k) * 4; if (b.hidden) { if (this.cells[o] !== 255 || this.cells[o + 1]) { this.cells[o] = 255; this.cells[o + 1] = 0; this.touched = true; } continue; } if (b.asleep && b.pos[0] === b.prev[0] && b.pos[1] === b.prev[1] && this.xf[(256 + k) * 16 + 3] !== 0 && Math.abs(this.xf[(256 + k) * 16 + 8] - b.pos[0]) < 1e-4 && Math.abs(this.xf[(256 + k) * 16 + 9] - b.pos[1]) < 1e-4) continue; this.put(256 + k, b, a, null);
    }
  }
  private shape(b: BodyState, k: number): void {
    const own = this.blocks[b.ref]; if (!own) return; const pen = this.pen.at(own, LAST, own.s.id), { s } = own, h = dice(b.id, b.cell, 9), hue = colour(own.look.wall), cell = LOOSE + k; pen.live = true; const free = { s: { ...s, x: 0, y: 0, z: 0, yaw: 0 }, look: own.look, walled: false, cos: 1, sin: 0, cx: 0, cy: 0, cz: 0, r: 1, bays: own.bays, storeys: 1, broken: false, tip: [] } satisfies Block; pen.b = free;
    const x = b.hx * 2, y = b.hy * 2, z = b.hz * 2, tint = containerTint(b.cell * 4 + (h & 1));
    if (b.kind === 'container' || s.style === 'container') { const n = x > 4 ? 2 : 1; for (let i = 0; i < n; i++) { const o = (i + 0.5 - n / 2) * (x / n), t = i ? containerTint(b.cell * 4 + 1 - (h & 1)) : tint; pen.part('box_corrugated', cell, o, 0, 0, Math.min(2.44, x / n), y, z, { tint: t }); pen.part('cont_detail', cell, o, -b.hy, 0, Math.min(1, x / n / 2.44), y / 2.6, z / 12.2, { tint: t }); } }
    else if (b.mat === 'glass') pen.part(`chunk_glass_${h & 1}`, cell, 0, 0, 0, x, z, 0.55, { tint: hue, q: [H, 0, 0, H] }); // a pane lies flat in its body
    else if (b.mat === 'steel') pen.part(own.walled && s.style !== 'warehouse' && h & 1 ? 'column' : 'girder', cell, 0, 0, 0, Math.max(x, 0.42), Math.max(y, 0.5), z, { tint: own.walled ? (h & 2 ? 0x353433 : 0x33394a) : hue }); // out of a house come concrete columns and dark steel; a crane keeps its paint
    else pen.part(`chunk_${b.mat === 'brick' ? 'brick' : b.mat === 'wood' ? 'wood' : 'slab'}_${h & 1}`, cell, 0, 0, 0, x, y, z, { tint: hue });
    pen.live = false;
  }

  // ── rubble ──
  private pile(b: Block, x: number, z: number, amount: number): void {
    const gx = Math.floor(x / HEAP), gz = Math.floor(z / HEAP), key = gx * 8192 + gz; let m = this.heaps.get(key);
    if (!m) { if (this.heaps.size >= HEAPS) return; const h = dice(gx, gz, 5); m = { at: [], b, x: (gx + 0.2 + 0.6 * d0(h)) * HEAP, z: (gz + 0.2 + 0.6 * d1(h)) * HEAP, yaw: d2(h) * 6.28, amount: 0, shown: 0 }; this.heaps.set(key, m); this.heap(m, ['', '_b']); }
    if (m.amount === m.shown) this.growing.push(m); if (m.amount < 1.5 && m.amount + amount >= 1.5) this.heap(m, ['_c']); m.amount = Math.min(11, m.amount + amount);
  }
  /** Mound and pages of pieces that lie on it, all in one place and with one turn. */
  private heap(m: Heap, parts: readonly string[]): void { const { b } = m, pen = this.pen.at(b, LAST, b.s.id); pen.live = true; pen.b = { ...b, s: { ...b.s, yaw: 0 }, cos: 1, sin: 0 }; pen.log = m.at; for (const n of parts) pen.part(`heap_${heapOf(b.s)}${n}`, ALWAYS, m.x - b.s.x, -b.s.y - 0.04, m.z - b.s.z, 0.01, 0.01, 0.01, { yaw: m.yaw, tint: colour(b.look.wall) }); pen.log = null; pen.live = false; }
  private grow(dt: number): void {
    if (!this.growing.length) return; const { st } = this.pen; for (let i = this.growing.length - 1; i >= 0; i--) { const m = this.growing[i]; m.shown += (m.amount - m.shown) * Math.min(1, dt * 3.5); if (m.amount - m.shown < 0.02) { m.shown = m.amount; this.growing[i] = this.growing[this.growing.length - 1]; this.growing.pop(); } const w = Math.min(1, m.shown * 2.5) * 0.6 + 0.27 * Math.sqrt(m.shown), h = w * (1 + 0.03 * m.shown); for (const { st: s, n } of m.at) { const o = n * W; s.f[o + 7] = w; s.f[o + 8] = h; s.f[o + 9] = w; s.touch(n); } }
    this.view.stir(st.k32); this.view.stir(st.c32);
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
