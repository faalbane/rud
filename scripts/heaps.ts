/** The mounds of rubble without the town that draws them: the same class, fed with the same cells, so that whoever tests a camera in Node has something in the way. */
import { setRubble } from '../src/render/rubble.ts';
import { lowest, Ruins } from '../src/render/build/ruin.ts';
import { type Block, blockOf } from '../src/render/build/town.ts';
import { shoreAt } from '../src/sim/places/land.ts';
import type { PlaceLayout, SimView } from '../src/types.ts';

type Point = { readonly x: number; readonly y: number; readonly z: number };
/** Puts nothing on paper, but the mound remembers where its largest pieces lie. */
const PEN = { live: true, log: [], st: {}, at: () => PEN, part: () => {}, sheet: () => {}, quads: () => {}, again: () => {} };

export class Heaps {
  private l: PlaceLayout | null = null; private blocks: Block[] = []; private alive = new Uint8Array(0); private owner = new Uint16Array(0); private lost: number[] = []; private ruins: Ruins | null = null;
  update(sim: SimView, dt: number, eye?: Point, at?: Point, real?: number, alpha?: number): void {
    if (sim.world !== 'city' || !sim.layout.structures.length) return; if (this.l !== sim.layout) this.load(sim.layout); const R = this.ruins!, a = sim.cellAlive;
    for (let i = 0; i < this.alive.length; i++) if (!a[i] && this.alive[i]) { this.alive[i] = 0; const b = this.blocks[this.owner[i]], { s } = b, k = i - s.cell0, ix = k % s.nx, iz = Math.floor(k / s.nx) % s.nz; R.fell(b, ++this.lost[this.owner[i]]); if (lowest(s, ix, iz) === k) R.opened(b, ix, iz, this.lost[this.owner[i]]); }
    R.update(sim, dt, eye, at, real, alpha);
  }
  private load(l: PlaceLayout): void {
    this.l = l; let n = 0; for (const s of l.structures) n = Math.max(n, s.cell0 + s.cells); this.alive = new Uint8Array(n).fill(1); this.owner = new Uint16Array(n); this.lost = l.structures.map(() => 0); this.blocks = l.structures.map((s, i) => { this.owner.fill(i, s.cell0, s.cell0 + s.cells); if (s.mask) for (let k = 0; k < s.cells; k++) this.alive[s.cell0 + k] = s.mask[k]; return blockOf(s); });
    const R = (this.ruins = new Ruins(PEN as never, { take: () => 0, lift: () => {}, swell: () => {}, cell: () => 0, dirty: () => {}, free: () => true }, null, (x, z) => shoreAt(l.land, x, z) > 2, 0)); setRubble({ all: R.all, height: (x, z, soon) => R.height(x, z, soon) });
  }
}
