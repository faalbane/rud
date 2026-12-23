/** Everything the processor knows about the buildings: the buffers, the tables, and how a layout becomes instances. No renderer in here, so tools/build/check.ts can load every place in a second and count. */
import * as THREE from 'three';
import type { PlaceLayout } from '../../types.ts';
import type { Assets } from './assets.ts';
import { dress, shaderSeed } from './dress.ts';
import { BAY_ROW, PLAN_ROW } from './glsl.ts';
import { Live } from './live.ts';
import { outer } from './outer.ts';
import { Relief } from './relief.ts';
import { needle, special, vaulted } from './special.ts';
import { Store } from './store.ts';
import { PERIOD, PLAN_NAMES, writePlans } from './styles.ts';
import { type Block, blockOf, Pen, type Stores, wallsOf } from './town.ts';
import { Sectors } from './sectors.ts';
import { View } from './view.ts';

/** Texels per row of tStruct, its rows; tCell; rows of tXf (254 falling pieces, then loose bodies). */
const SW = 32, SH = 512, CELL_W = 256, CELL_H = 72, XF = 1280, MAX = 300;
const data = (d: Float32Array | Uint8Array, w: number, h: number, name: string): THREE.DataTexture => { const t = new THREE.DataTexture(d as Float32Array<ArrayBuffer>, w, h, THREE.RGBAFormat, d instanceof Float32Array ? THREE.FloatType : THREE.UnsignedByteType); t.name = name; t.needsUpdate = true; return t; };

export class Town {
  readonly st: Stores; readonly reliefs: Store; readonly tCell: THREE.DataTexture; readonly tStruct: THREE.DataTexture; readonly tXf: THREE.DataTexture; readonly view: View; /** The outer town by the clock. */ readonly hours: Sectors; live!: Live; relief!: Relief; readonly blocks: Block[] = [];
  private readonly rows = new Float32Array(SW * SH * 4); private readonly cells = new Uint8Array(CELL_W * CELL_H * 4); private readonly xf = new Float32Array(4 * XF * 4); private pen!: Pen; private a!: Assets;
  constructor(private readonly small: boolean) {
    this.st = { walls: new Store(1, 5000, 1500, 5000), k8: new Store(8, 32000, 320, 11000, 6000), k32: new Store(32, 8000, 320, small ? 4000 : 6000, 3000), c8: new Store(8, 2000, 48, 2000, 800), c32: new Store(32, 3500, 24, 1600, 800), far: new Store(1, 44000, 0, 0) }; this.reliefs = new Store(32, 0, 0, small ? 900 : 3400); for (const s of [this.st.k8, this.st.k32, this.st.c8, this.st.c32]) s.lean = small;
    this.tCell = data(this.cells, CELL_W, CELL_H, 'build cells'); this.tStruct = data(this.rows, SW, SH, 'build rows'); this.tXf = data(this.xf, 4, XF, 'build pieces'); this.view = new View(this.st); this.hours = new Sectors(this.st.far);
  }
  /** The parts have arrived. */
  arm(a: Assets): void {
    const { rows } = this; this.a = a; writePlans(rows, PLAN_ROW * SW * 4, SW * 4, a.bay); a.bays.forEach((b, i) => rows.set([b.w, b.h, b.room, b.span, b.blind[0], b.blind[1], 0, 0], (BAY_ROW + i) * SW * 4)); PLAN_NAMES.forEach((_, i) => { rows[(PLAN_ROW + i) * SW * 4 + 3] = 0; });
    this.pen = new Pen(this.st, a); this.relief = new Relief(this.reliefs, a, rows, SW); this.live = new Live(this.pen, this.blocks, this.cells, this.tCell, this.xf, this.tXf, rows, this.tStruct, SW, this.view, a.patches ?? null, this.small ? 0.55 : 1);
  }
  /** One row of colours and numbers per building. */
  private row(b: Block, i: number): void {
    const { s, look } = b, { rows, a } = this, o = i * SW * 4, set = (k: number, x: readonly number[], w: number): void => { rows[o + k * 4] = x[0]; rows[o + k * 4 + 1] = x[1]; rows[o + k * 4 + 2] = x[2]; rows[o + k * 4 + 3] = w; };
    set(0, look.wall, look.dirt); set(1, look.trim, PLAN_ROW + PLAN_NAMES.indexOf(look.plan)); set(2, look.frame, look.mirror); set(3, [s.sx, s.sy, s.sz], 0); set(4, b.bays, b.bays[3]); set(5, [s.nx, s.ny, s.nz], shaderSeed(s)); set(6, look.glass, look.rows ? 1 : 0); set(8, look.top, s.cell0); set(7, [b.storeys, PERIOD[look.plan] ?? 1, a.bay.get(look.roof)!], 0);
  }
  /** Layout -> instances, a slice of a millisecond or two at a time. hero: paints the names of the sights on their boards. */
  *load(l: PlaceLayout, hero: (names: string[]) => void): Generator<void, void, void> {
    const { st, view, pen, blocks, rows, live } = this, names: string[] = [], all = { all: l.structures, dims: (nx: number, ny: number, nz: number): void => { const o = pen.unit * SW * 4 + 20; rows[o] = nx; rows[o + 1] = ny; rows[o + 2] = nz; } }; let t = performance.now(); const late = (): boolean => performance.now() - t > 1.5;
    live.off(); for (const s of Object.values(st) as Store[]) s.begin(); blocks.length = 0; view.begin();
    for (const s of l.structures.slice(0, MAX)) {
      const b = blockOf(s), i = blocks.length; blocks.push(b); this.row(b, i); view.unit(i, b.cx, b.cy, b.cz, b.r); pen.at(b, i);
      if (b.walled) { wallsOf(pen); if (late()) { yield; t = performance.now(); } dress(pen, s.hero && names.length < 16 ? names.push(s.name) - 1 : -1); if (b.tip.length) needle(pen); if (b.look.plan === 'hall') { all.dims(s.nx, s.ny, s.nz); vaulted(pen); } } else special(pen, all, s.look === 'hangar' && names.length < 16 || s.style === 'ship' && s.nx * s.nz > 10 && names.length < 12 ? names.push(s.name) - 1 : -1); if (late()) { yield; t = performance.now(); }
    }
    hero(names); yield; yield* outer(l, { far: st.far, hours: this.hours, a: this.a, rows, sw: SW, row: (b, i) => this.row(b, i) }); yield; for (const s of Object.values(st) as Store[]) yield* s.settle(); this.hours.end(); for (const s of [st.k8, st.k32, st.c8, st.c32]) yield* s.measure(this.a.patches?.box ?? (() => null), this.cells, this.xf); live.load(l); yield; this.relief.load(blocks); this.tStruct.needsUpdate = true; view.dirty = true;
    if (import.meta.env?.DEV && Object.values(st).some((s: Store) => s.lost)) console.warn('[buildings] full:', this.state());
  }
  state(): string { return Object.entries(this.st).map(([k, s]: [string, Store]) => `${k} ${s.n}/${s.fixed}${s.lost ? ` lost ${s.lost}` : ''}`).join(', '); }
}
