/** The world as shaded boxes, drawn by the processor into a PNG: what a camera sees, without a browser and without anybody's materials. For contact sheets of camera work (scripts/camera.ts --sheet). */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import * as THREE from 'three';
import { GLOBE, SHIP } from '../src/config.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
import { cellCenter, laneX } from '../src/sim/city.ts';
import { lunarHeight } from '../src/sim/moon.ts';
import { heightAt, shoreAt } from '../src/sim/places/land.ts';
import { crowns } from '../src/render/director/trees.ts';
import { eachPlate, rubbleAt } from '../src/render/rubble.ts';
import { satelliteAt } from '../src/sim/orbital.ts';
import { toLevel } from '../src/sim/globe.ts';
import type { SimEvent, SimView, Vec3 } from '../src/types.ts';

type RGB = readonly [number, number, number];
const crc = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function png(path: string, w: number, h: number, rgb: Uint8Array): void {
  const chunk = (t: string, d: Uint8Array) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); b.set(d, 8); let c = 0xffffffff; for (let i = 4; i < 8 + d.length; i++) c = crc[(c ^ b[i]) & 255] ^ (c >>> 8); b.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + d.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))]));
}
const SUN = new THREE.Vector3(-0.55, 0.62, 0.56).normalize(), hash = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
/** The six faces of a unit box: normal, then four corners. */
const FACES: [Vec3, Vec3[]][] = [[[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]], [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]], [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]], [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]], [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]], [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]]];

export class Grey {
  readonly rgb: Uint8Array; private z: Float32Array; private puffs: { p: Vec3; r: number; t: number; fire: boolean }[] = [];
  private m = new THREE.Matrix4(); private eye = new THREE.Vector3(); private P: number[] = []; private a = new THREE.Vector3(); private q = new THREE.Quaternion(); private c = new THREE.Vector3(); private n = new THREE.Vector3(); private cell: Vec3 = [0, 0, 0];
  constructor(readonly w: number, readonly h: number) { this.rgb = new Uint8Array(w * h * 3); this.z = new Float32Array(w * h); }
  /** The real particles are painted instead of the guess (fire.ts). */ real = false;
  clear(): void { this.puffs.length = 0; }
  /** Smoke and fire, roughly where and as long as they would be. Call for every frame, drawn or not. */
  see(events: readonly SimEvent[], dt: number): void {
    for (const e of events) if (e.t === 'explosion' && e.radius > 6) this.puffs.push({ p: [...e.pos], r: e.radius, t: 0, fire: true }); else if (e.t === 'clusterEnd') this.puffs.push({ p: [e.pos[0], 8, e.pos[2]], r: 26, t: 0, fire: false }); else if (e.t === 'impact') this.puffs.push({ p: [...e.pos], r: 16, t: 0, fire: false });
    for (const p of this.puffs) p.t += dt; this.puffs = this.puffs.filter((p) => p.t < 4);
  }
  draw(cam: THREE.PerspectiveCamera, sim: SimView, alpha: number): void {
    const { w, h, rgb, z } = this; z.fill(1e9); this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.eye.copy(cam.position); const globe = sim.phase === 'orbit' || sim.phase === 'docking', moon = sim.world === 'moon', E = this.eye, L = sim.layout, G = L.grid, R = sim.rocket, tan = Math.tan((cam.fov * Math.PI) / 360), d = this.a, ex = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), ey = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), ez = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 2);
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { // backdrop: planet, ground, water, sky, at half resolution
      const u = ((x + 1) / w * 2 - 1) * tan * cam.aspect, v = (1 - (y + 1) / h * 2) * tan; d.copy(ez).negate().addScaledVector(ex, u).addScaledVector(ey, v).normalize(); let r = 0, g = 0, b = 0;
      if (globe) { const cy = -GLOBE.R, oy = E.y - cy, ox = E.x - R.pos[0], oz = E.z - R.pos[2], B = d.x * ox + d.y * oy + d.z * oz, C = ox * ox + oy * oy + oz * oz - GLOBE.R ** 2, D = B * B - C; if (D > 0 && B < 0) { const t = -B - Math.sqrt(D), px = ox + d.x * t, py = oy + d.y * t, pz = oz + d.z * t, cell = (Math.floor(px / 420) + Math.floor(pz / 420)) & 1, k = Math.max(0.1, (px * SUN.x + py * 0.35 + pz * SUN.z) / GLOBE.R + 0.5); r = (cell ? 40 : 30) * k; g = (cell ? 90 : 78) * k; b = (cell ? 150 : 165) * k; } else { const e = Math.sqrt(Math.max(0, -D)) / 900; r = 20 * Math.exp(-e * 3) + 4; g = 60 * Math.exp(-e * 3) + 5; b = 140 * Math.exp(-e * 3) + 12; } }
      else { const gy = moon ? lunarHeight(sim.space.lunar, R.pos[0], R.pos[2]) : 0, t = d.y < -1e-3 ? (gy - E.y) / d.y : -1; if (t > 0 && t < 9000) { const px = E.x + d.x * t, pz = E.z + d.z * t, f = Math.exp(-t / 2600); if (moon) r = g = b = 95 + 20 * ((Math.floor(px / 20) + Math.floor(pz / 20)) & 1); else if (G.cols && shoreAt(L.land, px, pz) < 0) { r = 52; g = 92; b = 118; } else { const A = Math.abs((px - G.x0) / G.pitch - Math.round((px - G.x0) / G.pitch)) * G.pitch, B = Math.abs((pz - G.z0) / G.pitch - Math.round((pz - G.z0) / G.pitch)) * G.pitch, on = A < G.road / 2 || B < G.road / 2, line = (A < 0.25 && Math.floor(pz / 4) & 1) || (B < 0.25 && Math.floor(px / 4) & 1); if (line) r = g = b = 200; else if (on) { r = 74; g = 76; b = 82; } else { const c = 118 + 12 * ((Math.floor(px / 6) + Math.floor(pz / 6)) & 1); r = c; g = c - 4; b = c - 14; } if (heightAt(L.land, px, pz) > 0.5) { r = 104; g = 112; b = 74; } } r = r * f + 196 * (1 - f); g = g * f + 208 * (1 - f); b = b * f + 222 * (1 - f); } else if (moon) { r = g = b = 6; } else { const k = Math.max(0, d.y); r = 200 - 110 * k; g = 214 - 80 * k; b = 232 - 30 * k; } }
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { if (x + i >= w || y + j >= h) continue; const o = ((y + j) * w + x + i) * 3; rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b; }
    }
    if (globe) { for (const s of sim.space.satellites) { if (sim.satelliteHit[s.id] || !sim.globe) continue; const p: Vec3 = [0, 0, 0]; satelliteAt(s, sim.time, p); toLevel(sim.globe, R.pos, p, p); if (Math.hypot(p[0] - E.x, p[1] - E.y, p[2] - E.z) < 4000) this.box(p[0], p[1], p[2], s.r * 0.5, s.r * 0.3, s.r, this.q.identity(), [210, 190, 90]); } }
    else if (!moon) this.town(sim); this.loose(sim); this.ship(sim, alpha);
    if (!globe && !moon) for (let i = -30; i <= 30; i++) for (let j = -30; j <= 30; j++) { const x = (Math.round(E.x / 1.5) + i) * 1.5, y = (Math.round(E.z / 1.5) + j) * 1.5, k = rubbleAt(x, y); if (k > 0.2) this.box(x, k / 2, y, 0.75, k / 2, 0.75, this.q.identity(), [150 + 20 * hash(i * 61 + j), 128, 100]); }
    if (!globe && !moon) eachPlate((x, z, r, top) => { if (Math.hypot(x - E.x, z - E.z) < 50) this.box(x, top - 0.3, z, r * 0.75, 0.3, r * 0.75, this.q.identity(), [188, 184, 176]); });
    if (!this.real) for (const p of this.puffs) { const near = this.c.set(...p.p).distanceTo(E); if (near > 900) continue; const r = p.fire && p.t < 0.35 ? p.r * (0.4 + p.t) : p.r * (0.55 + p.t * 0.12); this.disc(p.p[0], p.p[1] + p.t * 3, p.p[2], r, p.fire && p.t < 0.35 ? [255, 190, 80] : [120, 116, 110], p.fire && p.t < 0.35 ? 0.9 : 0.55 * (1 - p.t / 4)); }
  }
  private town(sim: SimView): void {
    const L = sim.layout, E = this.eye, q = this.q, Y = new THREE.Vector3(0, 1, 0), at = this.cell; for (const s of L.structures) {
      const far = Math.hypot(s.x - E.x, s.z - E.z) > 1500; if (far) { let top = 0; for (let j = s.ny - 1; j >= 0 && !top; j--) if (sim.cellAlive[s.cell0 + s.nx * s.nz * j]) top = j + 1; if (top) this.box(s.x, s.y + (top * s.sy) / 2, s.z, (s.nx * s.sx) / 2, (top * s.sy) / 2, (s.nz * s.sz) / 2, q.setFromAxisAngle(Y, s.yaw), [150, 148, 144]); continue; }
      q.setFromAxisAngle(Y, s.yaw); const base = 120 + 70 * hash(s.id), tint: RGB = [base, base * (0.9 + 0.1 * hash(s.id + 7)), base * (0.78 + 0.2 * hash(s.id + 3))], n = s.nx * s.ny * s.nz, xz = s.nx * s.nz; for (let c = 0; c < n; c++) {
        const g = s.cell0 + c; if (!sim.cellAlive[g] || sim.cellCluster[g]) continue; const ix = c % s.nx, iz = Math.floor((c % xz) / s.nx), iy = Math.floor(c / xz), up = (k: number) => k >= 0 && k < n && sim.cellAlive[s.cell0 + k] && !sim.cellCluster[s.cell0 + k]; if (ix > 0 && ix < s.nx - 1 && iz > 0 && iz < s.nz - 1 && iy < s.ny - 1 && up(c - 1) && up(c + 1) && up(c - s.nx) && up(c + s.nx) && up(c + xz)) continue;
        cellCenter(s, c, at); const v = 0.9 + 0.2 * hash(g); this.box(at[0], at[1], at[2], s.sx / 2, s.sy / 2, s.sz / 2, q, [tint[0] * v, tint[1] * v, tint[2] * v], true);
      } }
    for (const k of sim.clusters) { if (k.done) continue; const s = L.structures[k.struct]; q.fromArray(k.quat).multiply(new THREE.Quaternion().setFromAxisAngle(Y, s.yaw)); const Q = new THREE.Quaternion().fromArray(k.quat); for (const g of k.cells) { if (!sim.cellAlive[g]) continue; cellCenter(s, g - s.cell0, at); this.c.set(at[0] - k.origin[0], at[1] - k.origin[1], at[2] - k.origin[2]).applyQuaternion(Q); this.box(this.c.x + k.pos[0], this.c.y + k.pos[1], this.c.z + k.pos[2], s.sx / 2, s.sy / 2, s.sz / 2, q, [186, 120, 96], true); } }
    for (const v of L.vehicles) if (!sim.vehicleAwake[v.id]) { const m = v.mode ? laneX(v, sim.time) : 0, x = v.mode && v.axis === 0 ? m : v.x, y = v.y, z = v.mode && v.axis === 2 ? m : v.z; if (Math.hypot(x - E.x, z - E.z) < 700) this.car(x, y + VEHICLES[v.type].h / 2, z, q.setFromAxisAngle(Y, v.yaw), VEHICLES[v.type], v.color); }
    q.identity(); const grown = crowns(L, E.x, E.z, 260, (x, z, r, lo, hi) => { this.box(x, lo / 2, z, 0.2, lo / 2, 0.2, q, [90, 70, 50]); this.box(x, (lo + hi) / 2, z, r, (hi - lo) / 2, r, q, [84, 122, 62]); });
    for (const p of L.props) { if (sim.propGone[p.id] || Math.hypot(p.x - E.x, p.z - E.z) > 260) continue; if (p.type === 'tree' || p.type === 'palm') { if (grown) continue; this.box(p.x, p.y + 1.5 * p.scale, p.z, 0.2, 1.5 * p.scale, 0.2, q, [90, 70, 50]); this.box(p.x, p.y + 5 * p.scale, p.z, 1.9 * p.scale, 2.4 * p.scale, 1.9 * p.scale, q, [84, 122, 62]); } else if (p.type === 'lamp' || p.type === 'signal') this.box(p.x, p.y + 4, p.z, 0.12, 4, 0.12, q, [70, 74, 78]); else this.box(p.x, p.y + 0.6, p.z, 0.4, 0.6, 0.4, q, [170, 80, 60]); }
  }
  /** Everything that rolls and flies about; the ring ship as a hoop. */
  private loose(sim: SimView): void {
    const q = this.q, L = sim.layout, t = new THREE.Quaternion(); if (sim.world === 'moon') for (const o of sim.space.lunar.targets) this.box(o.x, o.y + o.h / 2, o.z, o.r * 0.7, o.h / 2, o.r * 0.7, q.identity(), [150, 150, 170]);
    for (const b of sim.bodies) { if (b.hidden || b.kind === 'rocket') continue; q.fromArray(b.quat); if (b.kind === 'vehicle' && b.ref >= 0 && L.vehicles[b.ref]) { const v = L.vehicles[b.ref]; this.car(b.pos[0], b.pos[1], b.pos[2], q, { l: b.hz * 2, w: b.hx * 2, h: b.hy * 2 }, v.color); } else if (b.kind === 'ring') for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; this.c.set(Math.cos(a) * b.hx * 0.92, Math.sin(a) * b.hx * 0.92, 0).applyQuaternion(q); this.box(b.pos[0] + this.c.x, b.pos[1] + this.c.y, b.pos[2] + this.c.z, 3, b.hx * 0.13, 4, t.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a)), k & 1 ? [232, 232, 236] : [190, 192, 200]); } else this.box(b.pos[0], b.pos[1], b.pos[2], b.hx, b.hy, b.hz, q, b.kind === 'container' ? [60, 120, 170] : [140, 130, 120]); }
  }
  private car(x: number, y: number, z: number, q: THREE.Quaternion, s: { l: number; w: number; h: number }, color: number): void {
    const c: RGB = [Math.max(30, (color >> 16) & 255), Math.max(30, (color >> 8) & 255), Math.max(30, color & 255)]; if (s.h > 2.2) { this.box(x, y, z, s.w / 2, s.h / 2, s.l / 2, q, c); return; } this.c.set(0, -s.h * 0.18, 0).applyQuaternion(q); this.box(x + this.c.x, y + this.c.y, z + this.c.z, s.w / 2, s.h * 0.3, s.l / 2, q, c); this.c.set(0, s.h * 0.28, s.l * 0.05).applyQuaternion(q); this.box(x + this.c.x, y + this.c.y, z + this.c.z, s.w * 0.42, s.h * 0.22, s.l * 0.27, q, [38, 46, 56]);
  }
  private ship(sim: SimView, a: number): void {
    const R = sim.rocket, q = new THREE.Quaternion().fromArray(R.prevQuat).slerp(new THREE.Quaternion().fromArray(R.quat), a), hull = (x: number, y: number, z: number, r: number, l: number, Q: THREE.Quaternion, c: RGB) => { const t = new THREE.Quaternion(); for (const k of [0, Math.PI / 4]) this.box(x, y, z, r * 0.8, r * 0.8, l, t.copy(Q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), k)), c); }; let any = false;
    for (const b of sim.bodies) if (b.kind === 'rocket' && !b.hidden) { any = true; hull(b.pos[0], b.pos[1], b.pos[2], Math.max(b.hx, b.hy), Math.min(b.hz, 4.6), new THREE.Quaternion().fromArray(b.quat), b.ref === 0 ? [250, 120, 20] : [230, 226, 220]); } if (any) return;
    const p = [0, 1, 2].map((k) => R.prev[k] + (R.pos[k] - R.prev[k]) * a), far = Math.abs(R.pos[0] - R.prev[0]) + Math.abs(R.pos[2] - R.prev[2]) > 90; if (far) for (let k = 0; k < 3; k++) p[k] = R.pos[k]; const put = (z: number, r: number, l: number, c: RGB) => { this.c.set(0, 0, z).applyQuaternion(q); hull(p[0] + this.c.x, p[1] + this.c.y, p[2] + this.c.z, r, l, q, c); }, H = SHIP.LENGTH / 2;
    put(1.5, SHIP.RADIUS, H - 1.5, [235, 232, 226]); put(-H + 1.6, SHIP.RADIUS * 0.62, 1.6, [250, 120, 20]); this.box(p[0], p[1], p[2], 0.1, 0.1, 0.1, q, [0, 0, 0]); for (const s of [1, -1]) { this.c.set(s * 2.2, 0, H - 3).applyQuaternion(q); this.box(p[0] + this.c.x, p[1] + this.c.y, p[2] + this.c.z, 1.3, 0.12, 2, q, [60, 62, 66]); } if (R.burning) put(H + 5, 0.9, 5, [255, 214, 120]);
  }
  private box(x: number, y: number, z: number, hx: number, hy: number, hz: number, q: THREE.Quaternion, c: RGB, seam = false): void {
    const e = this.m.elements, r = Math.hypot(hx, hy, hz), cw = e[3] * x + e[7] * y + e[11] * z + e[15]; if (cw < -r) return; const cx = e[0] * x + e[4] * y + e[8] * z + e[12], cy = e[1] * x + e[5] * y + e[9] * z + e[13], k = r * 2.4; if (Math.abs(cx) > Math.abs(cw) + k || Math.abs(cy) > Math.abs(cw) + k) return;
    for (const [n, v] of FACES) {
      const N = this.n.set(n[0], n[1], n[2]).applyQuaternion(q), sx = x + N.x * (n[0] ? hx : n[1] ? hy : hz), sy = y + N.y * (n[0] ? hx : n[1] ? hy : hz), sz = z + N.z * (n[0] ? hx : n[1] ? hy : hz); if ((this.eye.x - sx) * N.x + (this.eye.y - sy) * N.y + (this.eye.z - sz) * N.z <= 0) continue;
      const s = 0.42 + 0.72 * Math.max(0, N.dot(SUN)) + 0.12 * Math.max(0, N.y), P: number[] = []; for (const p of v) { const a = this.a.set(p[0] * hx, p[1] * hy, p[2] * hz).applyQuaternion(q); const X = a.x + x, Y = a.y + y, Z = a.z + z; P.push(e[0] * X + e[4] * Y + e[8] * Z + e[12], e[1] * X + e[5] * Y + e[9] * Z + e[13], e[3] * X + e[7] * Y + e[11] * Z + e[15]); } this.poly(P, c[0] * s, c[1] * s, c[2] * s, seam);
    }
  }
  /** A convex quad in clip space (x, y, w), depth = w. */
  private poly(P: number[], r: number, g: number, b: number, seam: boolean): void {
    const near = 0.15, Q: number[] = []; const n = P.length / 3; for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = P[i * 3 + 2], c = P[j * 3 + 2]; if (a > near) Q.push(P[i * 3], P[i * 3 + 1], a); if (a > near !== c > near) { const t = (near - a) / (c - a); Q.push(P[i * 3] + (P[j * 3] - P[i * 3]) * t, P[i * 3 + 1] + (P[j * 3 + 1] - P[i * 3 + 1]) * t, near); } } const m = Q.length / 3; if (m < 3) return; const { w, h, z, rgb } = this, S: number[] = []; let y0 = 1e9, y1 = -1e9; for (let i = 0; i < m; i++) { const k = 1 / Q[i * 3 + 2], X = (Q[i * 3] * k * 0.5 + 0.5) * w, Y = (0.5 - Q[i * 3 + 1] * k * 0.5) * h; S.push(X, Y, k); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
    for (let y = Math.max(0, Math.ceil(y0 - 0.5)); y <= Math.min(h - 1, Math.floor(y1 - 0.5)); y++) { const Y = y + 0.5; let xa = 1e9, xb = -1e9, ka = 0, kb = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m, Ya = S[i * 3 + 1], Yb = S[j * 3 + 1]; if (Ya <= Y === Yb <= Y) continue; const t = (Y - Ya) / (Yb - Ya), X = S[i * 3] + (S[j * 3] - S[i * 3]) * t, k = S[i * 3 + 2] + (S[j * 3 + 2] - S[i * 3 + 2]) * t; if (X < xa) { xa = X; ka = k; } if (X > xb) { xb = X; kb = k; } }
      if (xb < 0 || xa > w) continue; const dk = (kb - ka) / Math.max(1e-6, xb - xa); for (let x = Math.max(0, Math.ceil(xa - 0.5)); x < Math.min(w, Math.ceil(xb - 0.5)); x++) { const D = 1 / (ka + (x + 0.5 - xa) * dk), o = y * w + x; if (D >= z[o]) continue; z[o] = D; const f = Math.exp(-D / 2600), edge = seam && (x + 0.5 - xa < 0.9 || xb - x - 0.5 < 0.9 || Y - y0 < 0.9 || y1 - Y < 0.9) ? 0.72 : 1, i = o * 3; rgb[i] = Math.min(255, r * edge * f + 196 * (1 - f)); rgb[i + 1] = Math.min(255, g * edge * f + 208 * (1 - f)); rgb[i + 2] = Math.min(255, b * edge * f + 222 * (1 - f)); } }
  }
  /** One particle: an ellipse with a soft rim, tested against the depth; `add` = light on top of what is there. `kind` remembers what covers a pixel. */
  sprite(x: number, y: number, z: number, rx: number, ry: number, turn: number, c: RGB, k: number, add: boolean, name: number, kind: Uint8Array): void {
    const e = this.m.elements, W = e[3] * x + e[7] * y + e[11] * z + e[15]; if (W < 0.5) return; const X = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / W * 0.5 + 0.5) * this.w, Y = (0.5 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / W * 0.5) * this.h, s = (Math.hypot(e[1], e[5], e[9]) * this.h) / 2 / W, A = Math.max(0.6, rx * s), B = Math.max(0.6, ry * s), R = Math.max(A, B), co = Math.cos(turn), si = Math.sin(turn);
    for (let j = Math.max(0, Math.floor(Y - R)); j < Math.min(this.h, Y + R); j++) for (let i = Math.max(0, Math.floor(X - R)); i < Math.min(this.w, X + R); i++) { const u = i - X, v = Y - j, d = Math.hypot((u * co + v * si) / A, (v * co - u * si) / B); if (d > 1) continue; const at = j * this.w + i, gap = this.z[at] - W; if (gap <= 0) continue; const a = k * (add ? (1 - d) ** 3 : Math.min(1, (1 - d) * 3.2)) * Math.min(1, gap / 2), o = at * 3; for (let q = 0; q < 3; q++) this.rgb[o + q] = add ? Math.min(255, this.rgb[o + q] + c[q] * a) : this.rgb[o + q] + (c[q] - this.rgb[o + q]) * a; if (a > 0.45 || (add && this.rgb[o + 2] > 225)) kind[at] = name; }
  }
  private disc(x: number, y: number, z: number, r: number, c: RGB, k: number): void {
    const e = this.m.elements, W = e[3] * x + e[7] * y + e[11] * z + e[15]; if (W < 1) return; const X = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / W * 0.5 + 0.5) * this.w, Y = (0.5 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / W * 0.5) * this.h, R = Math.min(this.w * 2, (r * Math.hypot(e[1], e[5], e[9]) * this.h) / 2 / W);
    for (let j = Math.max(0, Math.floor(Y - R)); j < Math.min(this.h, Y + R); j++) for (let i = Math.max(0, Math.floor(X - R)); i < Math.min(this.w, X + R); i++) { const d = Math.hypot(i - X, j - Y) / R; if (d > 1 || this.z[j * this.w + i] < W - r * 0.5) continue; const a = k * (1 - d * d), o = (j * this.w + i) * 3; for (let q = 0; q < 3; q++) this.rgb[o + q] += (c[q] - this.rgb[o + q]) * a; }
  }
}
/** Pictures side by side. */
export class Sheet {
  readonly rgb: Uint8Array; private n = 0; constructor(readonly w: number, readonly h: number, readonly cols: number, readonly rows: number) { this.rgb = new Uint8Array(w * cols * h * rows * 3); }
  get full(): boolean { return this.n >= this.cols * this.rows; }
  add(p: Uint8Array): void { if (this.full) return; const X = (this.n % this.cols) * this.w, Y = Math.floor(this.n / this.cols) * this.h, W = this.w * this.cols; for (let y = 0; y < this.h - 2; y++) this.rgb.set(p.subarray(y * this.w * 3, (y * this.w + this.w - 2) * 3), ((Y + y) * W + X) * 3); this.n++; }
  save(path: string): void { const rows = Math.max(1, Math.ceil(this.n / this.cols)); png(path, this.w * this.cols, this.h * rows, this.rgb.subarray(0, this.w * this.cols * this.h * rows * 3)); }
}
