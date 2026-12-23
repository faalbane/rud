/** What the shaders know about each vehicle, in three small float textures, and the draw lists: one entry per vehicle in the picture. */
import * as THREE from 'three';
import { LIMITS } from '../../config.ts';
import type { CarType, Mat, Range } from './pack.ts';

export const LOOSE = 160; // pieces that can lie about at the same time
export const ROWS = LIMITS.VEHICLES + LOOSE;
/** Texels per vehicle: in the traffic (written once per place), and after it has been hit (written while it moves). 64 vehicles share a line of the texture, because three uploads line by line. */
export const CAR_W = 4, BODY_W = 16, PER_LINE = 64;
const float = (w: number, h: number): THREE.DataTexture => { const t = new THREE.DataTexture(new Float32Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.FloatType); whole(t); return t; };

/** Marks one line of a texture for sending. Lines that are still waiting (nothing was drawn since) must not be forgotten; without any mark three sends the whole picture. */
export function line(t: THREE.DataTexture, i: number, n: number): void { if (t.userData.whole) return; for (const r of t.updateRanges) if (r.start === i * n) { t.needsUpdate = true; return; } t.addUpdateRange(i * n, n); t.needsUpdate = true; }
/** All of it, once, however many lines are marked before it goes. */
export function whole(t: THREE.DataTexture): void { t.clearUpdateRanges(); t.userData.whole = true; t.onUpdate = () => { t.userData.whole = false; }; t.needsUpdate = true; }

export class Tables {
  readonly car = float(CAR_W * PER_LINE, Math.ceil(LIMITS.VEHICLES / PER_LINE)); readonly body = float(BODY_W * PER_LINE, Math.ceil(ROWS / PER_LINE)); readonly type: THREE.DataTexture; readonly matA: THREE.Vector4[]; readonly matB: THREE.Vector4[];
  private readonly dirty = new Uint8Array(Math.ceil(ROWS / PER_LINE)); private any = false;
  constructor(types: CarType[], mats: Mat[]) {
    this.type = float(16, types.length); const d = this.type.image.data as Float32Array;
    types.forEach((t, i) => { const o = i * 64, k = t.info; d.set([t.L, t.W, t.H, k.belt, k.ax[0], k.ax[k.ax.length - 1], k.R, k.hood[0], k.hood[1], k.doorz[0], k.rdoorz, t.wheels.length], o); t.wheels.forEach((w, j) => d.set(w, o + 16 + j * 4)); });
    this.matA = Array.from({ length: 64 }, (_, i) => new THREE.Vector4(...(mats[i]?.[1] ?? [0, 0, 0]), mats[i]?.[2] ?? 1)); this.matB = Array.from({ length: 64 }, (_, i) => new THREE.Vector4(mats[i]?.[3] ?? 0, mats[i]?.[4] ?? 0, mats[i]?.[5] ?? 0, 0));
  }
  /** Numbers of a hit vehicle; tell touch() when they changed. */
  get data(): Float32Array { return this.body.image.data as Float32Array; }
  touch(row: number): void { this.dirty[row >> 6] = 1; this.any = true; }
  /** Sends the lines that changed. */
  flush(): void { if (!this.any) return; this.any = false; for (let i = 0; i < this.dirty.length; i++) if (this.dirty[i]) { this.dirty[i] = 0; line(this.body, i, BODY_W * PER_LINE * 4); } }
}

/** A list of stretches of the index buffer for one multi-draw, with a number for each that says whose it is. */
export class DrawList {
  static readonly MAX = 2048;
  readonly starts = new Int32Array(DrawList.MAX); readonly counts = new Int32Array(DrawList.MAX); readonly who: THREE.DataTexture; n = 0; indices = 0;
  constructor() { this.who = new THREE.DataTexture(new Uint32Array(DrawList.MAX), DrawList.MAX, 1, THREE.RedIntegerFormat, THREE.UnsignedIntType); this.who.internalFormat = 'R32UI'; this.who.needsUpdate = true; }
  clear(): void { this.n = 0; this.indices = 0; }
  /** row: vehicle, or 0 for a loose piece. slot: row in `body` + 1, 0 = still in the traffic. part + 1 for a loose piece. */
  add(r: Range, row: number, slot: number, part: number, lod: number): void { if (!r[1] || this.n >= DrawList.MAX) return; this.starts[this.n] = r[0] * 4; this.counts[this.n] = r[1]; (this.who.image.data as Uint32Array)[this.n++] = row | (slot << 11) | (part << 22) | (lod << 28); this.indices += r[1]; }
  /** three counts update ranges in fours, as if every texture were RGBA. */
  done(): void { this.who.clearUpdateRanges(); if (this.n) { this.who.addUpdateRange(0, this.n * 4); this.who.needsUpdate = true; } }
}

/** A mesh that three draws with one multiDrawElements call. Two lists: what the camera sees and what the sun sees. */
export class ManyMesh extends THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  readonly isBatchedMesh = true; _colorsTexture = null; _matricesTexture: THREE.DataTexture; _indirectTexture: THREE.DataTexture; _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount = 0;
  constructor(g: THREE.BufferGeometry, m: THREE.Material, t: THREE.DataTexture, private readonly seen: DrawList) { super(g, m); this._matricesTexture = t; this._indirectTexture = seen.who; this._multiDrawStarts = seen.starts; this._multiDrawCounts = seen.counts; this.frustumCulled = false; this.onBeforeRender = () => this.use(this.seen); }
  use(l: DrawList): void { this._indirectTexture = l.who; this._multiDrawStarts = l.starts; this._multiDrawCounts = l.counts; this._multiDrawCount = l.n; }
}
