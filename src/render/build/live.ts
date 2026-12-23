/** What the simulation does to the buildings: cells that go, pieces that come down, windows, soot, heaps of rubble. */
import type * as THREE from 'three';
import type { PlaceLayout, SimEvent, SimView } from '../../types.ts';
import type { FrameCtx } from '../module.ts';
import type { Block, Pen } from './town.ts';
import type { View } from './view.ts';

export class Live {
  version = 0; private alive = new Uint8Array(0); private cluster = new Uint16Array(0); private l: PlaceLayout | null = null;
  constructor(private readonly pen: Pen, private readonly blocks: Block[], private readonly cells: Uint8Array, private readonly tCell: THREE.DataTexture, private readonly xf: Float32Array, private readonly tXf: THREE.DataTexture, private readonly rows: Float32Array, private readonly tRows: THREE.DataTexture, private readonly sw: number, private readonly view: View) {}
  off(): void { this.l = null; }
  load(l: PlaceLayout): void { this.l = l; let n = 0; for (const s of l.structures) n = Math.max(n, s.cell0 + s.cells); this.alive = new Uint8Array(n).fill(1); this.cluster = new Uint16Array(n); this.reset(); }
  reset(): void { this.cells.fill(0); this.tCell.needsUpdate = true; this.alive.fill(1); this.cluster.fill(0); for (const s of Object.values(this.pen.st)) s.reset(); this.version++; }
  update(f: FrameCtx): void { this.scan(f.sim); }
  private scan(sim: SimView): void { const a = sim.cellAlive, n = Math.min(a.length, this.alive.length); let hit = false; for (let i = 0; i < n; i++) if (a[i] !== this.alive[i]) { this.alive[i] = a[i]; if (!a[i]) { this.cells[i * 4] = 255; hit = true; } } if (hit) this.tCell.needsUpdate = true; void this.blocks; void this.xf; void this.tXf; void this.rows; void this.tRows; void this.sw; void this.view; }
  events(_e: readonly SimEvent[], _f: FrameCtx): void {}
}
