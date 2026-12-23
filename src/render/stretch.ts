/** Large meshes of which only a part is in view: sorted into blocks when they are made, and drawn in as few stretches of their index buffer as the blocks in view leave. For the picture, the mirrors and the shadows alike, each with its own camera. */
import * as THREE from 'three';
import { isMirror } from './passes.ts';
import { SIGHT } from './sight.ts';

/** Blocks a mesh may have. A gap of this many indices is drawn along: 2,500 triangles out of sight cost less than another draw call. */
const MOST = 256, GAP = 7500;
/** Times the rows of the picture: metres (for a 55 degree lens) from which on a pixel covers a third of a metre, and the ground is drawn with its small program (#ifdef FAR in land/). */
export const AWAY = 0.31;
const FARTHER = new Int32Array(MOST);
export class Stretch extends THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  /** Balls around the blocks, and where in the index buffer they are. */ private readonly ball = new Float32Array(MOST * 4); private readonly from = new Int32Array(MOST); private readonly many = new Int32Array(MOST); private n = 0; private readonly other = new Int32Array(MOST); private readonly less = new Int32Array(MOST); private some = false;
  private readonly runs = new Int32Array(MOST * 2); private r = 0; private readonly planes = new Float32Array(24); private readonly m = new THREE.Matrix4(); private gl: WebGL2RenderingContext | null = null;
  /** The same blocks in two meshes: `near` has what is close, this one the rest, and in mirrors everything. */ private far: Stretch | null = null;
  constructor(g: THREE.BufferGeometry, m: THREE.Material, private readonly near: Stretch | null = null) {
    super(g, m); if (near) near.far = this; this.frustumCulled = false; this.onBeforeRender = (_r, _s, c) => this.pick(c, true); this.onAfterRender = (r) => this.rest(r); this.onBeforeShadow = (_r, _o, _c, c) => this.pick(c, false); this.onAfterShadow = (r) => this.rest(r);
  }
  begin(): void { this.n = 0; this.some = false; this.less.fill(0); }
  /** Block i once more in fewer triangles, for views from far away: another part of the same index buffer. */
  again(i: number, from: number, count: number): void { if (i < Math.min(this.n, MOST - 1)) { this.other[i] = from; this.less[i] = count; this.some = true; } }
  /** Blocks in the order of the index buffer. The last one takes whatever does not fit any more. */
  block(from: number, count: number, x: number, y: number, z: number, r: number): void {
    if (this.n === MOST) { this.many[MOST - 1] += count; this.ball[MOST * 4 - 1] = 1e9; return; } const i = this.n++; this.from[i] = from; this.many[i] = count; this.ball.set([x, y, z, r], i * 4);
  }
  private pick(c: THREE.Camera, picture: boolean): void {
    const all = this.near ?? this, { ball, from, many, other, less, n } = all; if (!n) return; const e = this.m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements, p = this.planes, { runs } = this, two = picture && (this.near || this.far), mirror = isMirror(c), W = c.matrixWorld.elements, away = !two || mirror ? 0 : SIGHT.rows * AWAY * SIGHT.ease * 0.5206 * c.projectionMatrix.elements[5];
    const rough = !all.some ? 1e9 : picture ? (mirror ? 0 : Math.max(away * 2.2, 700)) : (c.userData.texel ?? 0) > 0.25 ? -1e9 : 1e9; let r = 0, end = 0, later = 0;
    for (let k = 0; k < 6; k++) { const a = k >> 1, s = k & 1 ? -1 : 1, x = e[3] + s * e[a], y = e[7] + s * e[4 + a], z = e[11] + s * e[8 + a], l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1); p[k * 4] = x * l; p[k * 4 + 1] = y * l; p[k * 4 + 2] = z * l; p[k * 4 + 3] = (e[15] + s * e[12 + a]) * l; }
    const run = (at: number, count: number): void => { if (r && at >= end && at - end < GAP) runs[r * 2 - 1] = at + count - runs[r * 2 - 2]; else { runs[r * 2] = at; runs[r * 2 + 1] = count; r++; } end = at + count; };
    for (let i = 0; i < n; i++) {
      const o = i * 4, x = ball[o], y = ball[o + 1], z = ball[o + 2], w = -ball[o + 3]; let k = 0; while (k < 24 && p[k] * x + p[k + 1] * y + p[k + 2] * z + p[k + 3] > w) k += 4; if (k < 24) continue; const X = x - W[12], Y = y - W[13], Z = z - W[14], d = Math.sqrt(X * X + Y * Y + Z * Z) + w;
      if (two && d > away !== !!this.near) { end = -1e9; continue; } if (d > rough && less[i]) { FARTHER[later++] = i; continue; } run(from[i], many[i]);
    }
    for (let i = 0; i < later; i++) run(other[FARTHER[i]], less[FARTHER[i]]);
    this.r = r; if (r) this.geometry.setDrawRange(runs[0], runs[1]); else this.geometry.setDrawRange(from[0], 3); // one triangle at least: the card may be meeting the program for the first time (src/boot/warm.ts)
  }
  private rest(r: THREE.WebGLRenderer): void { if (this.r < 2) return; const gl = (this.gl ??= r.getContext() as WebGL2RenderingContext), { runs } = this, wide = this.geometry.index!.array instanceof Uint16Array ? 2 : 4, type = wide === 2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, info = r.info as unknown as { update(count: number, mode: number, instances: number): void }; for (let i = 1; i < this.r; i++) { gl.drawElements(gl.TRIANGLES, runs[i * 2 + 1], type, runs[i * 2] * wide); info.update(runs[i * 2 + 1], gl.TRIANGLES, 1); } }
}
