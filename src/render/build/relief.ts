/** Real depth for the walls close to the camera: the same facade modules that the flat walls carry as pictures, as geometry. It sinks into the wall with distance, so nobody sees it come or go. */
import * as THREE from 'three';
import type { Assets } from './assets.ts';
import { accentOf } from './dress.ts';
import { BAY_ROW, MODE, PLAN_ROW } from './glsl.ts';
import { bits, type Store, W } from './store.ts';
import { d0, dice } from './styles.ts';
import { type Block, cellBehind, colour, FACES, gridOf, has, local, onFaceXZ, planeOf, SIDES } from './town.ts';

const FAR = 92, s16 = (x: number): number => Math.round(x * 32767) & 0xffff;
export class Relief {
  private faces = new Int32Array(0); private n = 0; private from = new Int32Array(301); private blocks: Block[] = []; private at = new THREE.Vector3(1e9, 0, 0); private dir = new THREE.Vector3(); private version = -1; private reach = FAR; private fov = 0; private m = new THREE.Matrix4(); private f = new THREE.Frustum(); private ball = new THREE.Sphere(new THREE.Vector3(), 6.6); private d = new THREE.Vector3(); private o: [number, number] = [0, 0];
  constructor(private readonly st: Store, private readonly a: Assets, private readonly rows: Float32Array, private readonly sw: number) { this.faces = new Int32Array(24000 * 4); }
  /** All outer wall cells: cell, face, column | row << 8, layer. */
  load(blocks: Block[]): void {
    this.blocks = blocks; this.n = 0; const F = this.faces; blocks.forEach((b, i) => { this.from[i] = this.n; if (!b.walled) return; const { s } = b; for (const f of SIDES) { const [layers, NU, NV] = gridOf(s, f), n = FACES[f].n; for (let l = 0; l < layers; l++) for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) { const [x, y, z] = cellBehind(s, f, l, u, v); if (!has(s, x, y, z) || has(s, x + n[0], y, z + n[2]) || this.n >= 24000) continue; const o = this.n++ * 4; F[o] = s.cell0 + local(s, x, y, z); F[o + 1] = f; F[o + 2] = u | (v << 8); F[o + 3] = l; } } }); this.from[blocks.length] = this.n; this.at.x = 1e9;
  }
  update(c: THREE.PerspectiveCamera, sink: THREE.Vector2, version: number): void {
    const e = c.matrixWorld.elements, X = e[12], Y = e[13], Z = e[14]; this.d.set(e[8], e[9], e[10]); if (this.version === version && this.fov === c.fov && Math.hypot(X - this.at.x, Y - this.at.y, Z - this.at.z) < 0.6 && this.d.dot(this.dir) > 0.9995) return;
    this.version = version; this.fov = c.fov; this.at.set(X, Y, Z); this.dir.copy(this.d); this.f.setFromProjectionMatrix(this.m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)); const { u, f: fl, view } = this.st, F = this.faces, bays = this.a.bays, R = this.reach; let n = 0, full = false; sink.set(R - 6, R * 0.55);
    for (let i = 0; i < this.blocks.length && !full; i++) {
      const b = this.blocks[i]; if (!b.walled || Math.hypot(b.cx - X, b.cy - Y, b.cz - Z) - b.r > R) continue; const { s } = b, plan = this.rows[i * this.sw * 4 + 7] * this.sw * 4, seed = this.rows[i * this.sw * 4 + 23], per = this.rows[i * this.sw * 4 + 29], sh = s.sy / b.storeys, rows = s.ny * b.storeys;
      for (let k = this.from[i], z = this.from[i + 1]; k < z && !full; k++) {
        const o = k * 4, f = F[o + 1], cu = F[o + 2] & 255, cv = F[o + 2] >> 8, side = f < 2, w = side ? s.sz : s.sx, half = (side ? s.nz : s.nx) * w / 2, plane = planeOf(s, f, F[o + 3]), nn = FACES[f].n; onFaceXZ(b, f, plane, (cu + 0.5) * w - half, 0, this.o); const px = this.o[0], pz = this.o[1], py = s.y + (cv + 0.5) * s.sy, dx = X - px, dy = Y - py, dz = Z - pz; if (dx * dx + dy * dy + dz * dz > (R + 4) * (R + 4)) continue;
        const nx = nn[0] * b.cos + nn[2] * b.sin, nz = -nn[0] * b.sin + nn[2] * b.cos; if (dx * nx + dz * nz < -0.3) continue; this.ball.center.set(px, py, pz); if (!this.f.intersectsSphere(this.ball)) continue;
        const a = (s.yaw + FACES[f].q) / 2, qy = s16(Math.sin(a)) << 16, qw = s16(Math.cos(a)) << 16;
        for (let q = 0; q < b.storeys; q++) {
          const row = cv * b.storeys + q, ground = row === 0, bpc = b.bays[(side ? 0 : 2) + (ground ? 0 : 1)], bw = w / bpc, nb = (side ? s.nz : s.nx) * bpc, rc = ground ? 0 : row > rows - 1.5 ? 3 : row < 1.5 ? 1 : 2;
          for (let j = 0; j < bpc; j++) {
            const col = cu * bpc + j, cc = col < 1 || col > nb - 2 ? 7 : (col + (seed & 7)) % per, p = plan + (rc * 8 + cc) * 4, layer = d0(dice(col, row, seed * 8 + f)) < this.rows[p + 2] ? this.rows[p + 1] : this.rows[p], y = bays[layer]; if (!y.count) continue; if (n + y.count > view) { full = true; break; }
            onFaceXZ(b, f, plane, col * bw - half, 0, this.o); const tint = colour(accentOf(col, ground, seed, f));
            for (let g = 0; g < y.count; g++) { const t = n++ * W; u[t] = F[o]; u[t + 1] = ((y.first + g * 32) | (MODE.relief << 16) | (layer << 24)) >>> 0; u[t + 2] = i; u[t + 3] = tint; fl[t + 4] = this.o[0]; fl[t + 5] = s.y + row * sh; fl[t + 6] = this.o[1]; fl[t + 7] = bw / y.w; u[t + 8] = bits(sh / y.h); u[t + 9] = bits(1); u[t + 10] = qy; u[t + 11] = qw; }
          }
        }
      }
    }
    this.reach = full ? R * 0.9 : Math.min(FAR, R * 1.04); if (full || (R < FAR && n < view * 0.85)) this.at.x = 1e9; this.st.seen = n; if (n) { this.st.buf.clearUpdateRanges(); this.st.buf.addUpdateRange(0, n * W); this.st.buf.needsUpdate = true; } void BAY_ROW; void PLAN_ROW;
  }
}
