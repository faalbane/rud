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
    types.forEach((t, i) => { const o = i * 64, k = t.info; d.set([t.L, t.W, t.H, k.belt, k.ax[0], k.ax[k.ax.length - 1], k.R, k.hood[0], k.hood[1], k.doorz[0], k.rdoorz, t.wheels.length, ...k.line], o); t.wheels.forEach((w, j) => d.set(w, o + 16 + j * 4)); });
    this.matA = Array.from({ length: 64 }, (_, i) => new THREE.Vector4(...(mats[i]?.[1] ?? [0, 0, 0]), mats[i]?.[2] ?? 1)); this.matB = Array.from({ length: 64 }, (_, i) => new THREE.Vector4(mats[i]?.[3] ?? 0, mats[i]?.[4] ?? 0, mats[i]?.[5] ?? 0, 0));
  }
  /** Numbers of a hit vehicle; tell touch() when they changed. */
  get data(): Float32Array { return this.body.image.data as Float32Array; }
  touch(row: number): void { this.dirty[row >> 6] = 1; this.any = true; }
  /** Sends the lines that changed. */
  flush(): void { if (!this.any) return; this.any = false; for (let i = 0; i < this.dirty.length; i++) if (this.dirty[i]) { this.dirty[i] = 0; line(this.body, i, BODY_W * PER_LINE * 4); } }
}

/** What one pass draws: every vehicle in the picture, sorted by the stretch of the index buffer it is made of, so that all sedans at one level of detail are one instanced draw. (One multi-draw for all looks cheaper and is not: browsers turn it into a draw of its own for every car.) */
export class DrawList {
  static readonly MAX = 2048;
  readonly who: THREE.DataTexture; n = 0; indices = 0; /** Draws of this pass: first index, number of indices, first instance, number of instances. */ readonly draws = new Int32Array(DrawList.MAX * 4); many = 0;
  private readonly rows: Uint32Array; private readonly raw = new Uint32Array(DrawList.MAX); private readonly kind = new Uint16Array(DrawList.MAX); private readonly count: Uint16Array; private readonly at: Uint16Array;
  constructor(private readonly ranges: readonly Range[]) {
    this.rows = new Uint32Array(DrawList.MAX); this.who = new THREE.DataTexture(this.rows, DrawList.MAX, 1, THREE.RedIntegerFormat, THREE.UnsignedIntType); this.who.internalFormat = 'R32UI'; this.who.needsUpdate = true; this.count = new Uint16Array(ranges.length); this.at = new Uint16Array(ranges.length);
  }
  clear(): void { this.n = this.indices = this.many = 0; this.count.fill(0); }
  /** r: number of the range. row: vehicle, or 0 for a loose piece. slot: row in `body` + 1, 0 = still in the traffic. part + 1 for a loose piece. */
  add(r: number, row: number, slot: number, part: number, lod: number): void { const c = this.ranges[r][1]; if (!c || this.n >= DrawList.MAX) return; this.kind[this.n] = r; this.raw[this.n++] = row | (slot << 11) | (part << 22) | (lod << 28); this.count[r]++; this.indices += c; }
  /** three counts update ranges in fours, as if every texture were RGBA. */
  done(): void {
    const { count, at, ranges, draws, kind, raw, rows } = this; let o = 0, d = 0; for (let r = 0; r < count.length; r++) { const c = count[r]; if (!c) continue; at[r] = o; draws[d] = ranges[r][0]; draws[d + 1] = ranges[r][1]; draws[d + 2] = o; draws[d + 3] = c; d += 4; o += c; } this.many = d / 4;
    for (let i = 0; i < this.n; i++) rows[at[kind[i]]++] = raw[i]; this.who.clearUpdateRanges(); if (this.n) { this.who.addUpdateRange(0, this.n * 4); this.who.needsUpdate = true; }
  }
}

/** A mesh that is a list of instanced draws. three makes the first of them and leaves its program and buffers bound; the others follow by hand, with the number of their first instance. */
export class ManyMesh extends THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material> {
  private list: DrawList; private full = false; private readonly gl: WebGL2RenderingContext;
  constructor(g: THREE.BufferGeometry, m: THREE.Material, private readonly renderer: THREE.WebGLRenderer, seen: DrawList, private readonly sun: DrawList | null = null) {
    const own = new THREE.InstancedBufferGeometry(); own.index = g.index; for (const k in g.attributes) own.setAttribute(k, g.attributes[k]); own.boundingSphere = g.boundingSphere; own.instanceCount = 0; own.setDrawRange(0, 3); super(own, m); this.list = seen; this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.frustumCulled = false; this.onBeforeRender = () => this.first(seen); this.onAfterRender = (_r, _s, _c, _g, mat) => this.rest(mat); this.onAfterShadow = (_r, _o, _c, _s, _g, mat) => this.rest(mat);
  }
  /** An empty list leaves the geometry alone if it was empty before: src/boot/warm.ts and light/shadow.ts put one triangle there, so that the card meets the program ahead of time. */
  first(l: DrawList): void { this.list = l; const g = this.geometry, d = l.draws; if (l.many) { g.setDrawRange(d[0], d[1]); g.instanceCount = d[3]; } else if (this.full) { g.instanceCount = 0; g.setDrawRange(0, 3); } this.full = l.many > 0; }
  private rest(mat: THREE.Material): void {
    const { gl, list: { draws: d, many } } = this; if (many < 2) return; const info = this.renderer.info as unknown as { update(count: number, mode: number, instances: number): void }, u = (this.renderer.properties as unknown as { get(m: THREE.Material): { currentProgram?: { getUniforms(): { map: Record<string, { setValue(gl: WebGL2RenderingContext, v: number): void }> } } } }).get(mat).currentProgram?.getUniforms().map.uFirst; if (!u) return;
    for (let i = 1; i < many; i++) { u.setValue(gl, d[i * 4 + 2]); gl.drawElementsInstanced(gl.TRIANGLES, d[i * 4 + 1], gl.UNSIGNED_INT, d[i * 4] * 4, d[i * 4 + 3]); info.update(d[i * 4 + 1], gl.TRIANGLES, d[i * 4 + 3]); } u.setValue(gl, 0);
  }
}
