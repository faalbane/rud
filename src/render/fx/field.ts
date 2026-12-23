/**
 * Coarse world knowledge the particles light and collide against, all on the CPU:
 *  - a height map of what still stands, and from it the height below which the low dusk sun is blocked;
 *  - a voxel grid around the action holding smoke opacity (self-shadowing) and fire power (glow inside the smoke).
 */
import { groundHeight } from '../../sim/ground.ts';
import type { CityLayout, SimView } from '../../types.ts';
import { SUN_DIR } from '../env.ts';

const CELL = 6, X0 = -510, Z0 = -420, W = 170, D = 150;
const GX = 36, GY = 18, GZ = 36, STRIDE_Y = GX * GZ;
/** Voxel edge: normally, and while something as tall as the reactor column stands in the picture. */
const FINE = 14, COARSE = 24;

export class Field {
  readonly height = new Float32Array(W * D);
  private shade = new Float32Array(W * D);
  readonly tau = new Float32Array(GX * GY * GZ); private tau2 = new Float32Array(GX * GY * GZ);
  readonly glow = new Float32Array(GX * GY * GZ); private glow2 = new Float32Array(GX * GY * GZ);
  private ox = 0; private oy = 0; private oz = 0; private anyGlow = false; private g = FINE;
  private dirty = true; private wait = 0;
  /** Outputs of sample(). */
  sun = 1; sky = 1; fire = 0; fx = 0; fy = 1; fz = 0;

  constructor(private layout: CityLayout) { this.raster(null); }

  markDirty(): void { this.dirty = true; }
  reset(): void { this.raster(null); this.tau.fill(0); this.glow.fill(0); this.dirty = false; this.anyGlow = false; this.g = FINE; }
  refresh(sim: SimView, dt: number): void {
    this.wait -= dt;
    if (this.dirty && this.wait <= 0) { this.raster(sim.cellAlive); this.dirty = false; this.wait = 0.25; }
  }

  private raster(alive: Uint8Array | null): void {
    const H = this.height; H.fill(0);
    for (const s of this.layout.structures) {
      const c = Math.cos(s.yaw), n = Math.sin(s.yaw), floor = s.nx * s.nz;
      for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) {
        let top = -1;
        for (let iy = s.ny - 1; iy >= 0; iy--) { const k = ix + s.nx * iz + floor * iy; if (alive ? alive[s.cell0 + k] : !s.mask || s.mask[k]) { top = iy; break; } }
        if (top < 0) continue;
        const h = s.y + (top + 1) * s.sy, lx = (ix + 0.5 - s.nx / 2) * s.sx, lz = (iz + 0.5 - s.nz / 2) * s.sz;
        const x = s.x + lx * c + lz * n, z = s.z - lx * n + lz * c, rx = s.sx * 0.45, rz = s.sz * 0.45;
        const i0 = Math.max(0, Math.round((x - rx - X0) / CELL)), i1 = Math.min(W - 1, Math.round((x + rx - X0) / CELL));
        const j0 = Math.max(0, Math.round((z - rz - Z0) / CELL)), j1 = Math.min(D - 1, Math.round((z + rz - Z0) / CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (H[i + W * j] < h) H[i + W * j] = h;
      }
    }
    // Sweep from the sun side (north-west) once: shadow ceiling = max(own height, neighbour towards the sun minus the drop).
    const S = this.shade, ax = -SUN_DIR.x, az = -SUN_DIR.z, drop = (CELL * SUN_DIR.y) / az, f = ax / az;
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
      let up = 0;
      if (j > 0) { const p = i - f, k = Math.floor(p), t = p - k; const a = k >= 0 && k < W ? S[k + W * (j - 1)] : 0, b = k + 1 >= 0 && k + 1 < W ? S[k + 1 + W * (j - 1)] : 0; up = a + (b - a) * t - drop; }
      S[i + W * j] = Math.max(H[i + W * j], up);
    }
  }

  /** The ground itself: hills east and west of town, 0 everywhere else. */
  land(x: number, z: number): number { return x > 900 || x < -890 ? groundHeight(x, z) : 0; }
  /** Top of whatever stands at (x,z), or of the hill; 0 = open ground, water level south of the quay is handled by the caller. */
  top(x: number, z: number): number {
    const i = Math.round((x - X0) / CELL), j = Math.round((z - Z0) / CELL);
    return i < 0 || j < 0 || i >= W || j >= D ? this.land(x, z) : this.height[i + W * j];
  }

  /** Centre and top of the cloud. */
  begin(cx: number, cy: number, cz: number, top: number): void {
    if (top > 230) this.g = COARSE; else if (top < 170) this.g = FINE; const G = this.g;
    this.ox = Math.round(cx / G - GX / 2) * G; this.oy = Math.round((cy - GY * G * 0.35) / G) * G; if (this.oy < -G) this.oy = -G; this.oz = Math.round(cz / G - GZ / 2) * G;
    this.tau.fill(0); if (this.anyGlow) this.glow.fill(0); this.anyGlow = false;
  }
  /** Splat a sprite: opacity in m^2 of blocked area, fire in arbitrary radiant power. */
  deposit(x: number, y: number, z: number, area: number, fire: number): void {
    const G = this.g; fire *= (FINE * FINE) / (G * G);
    const gx = (x - this.ox) / G - 0.5, gy = (y - this.oy) / G - 0.5, gz = (z - this.oz) / G - 0.5;
    const i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
    if (i < 0 || j < 0 || k < 0 || i > GX - 2 || j > GY - 2 || k > GZ - 2) return;
    const a = gx - i, b = gy - j, c = gz - k, o = i + GX * k + STRIDE_Y * j, t = this.tau, e = area / (G * G);
    const w0 = (1 - a) * (1 - b), w1 = a * (1 - b), w2 = (1 - a) * b, w3 = a * b, d = 1 - c;
    t[o] += e * w0 * d; t[o + 1] += e * w1 * d; t[o + GX] += e * w0 * c; t[o + GX + 1] += e * w1 * c;
    t[o + STRIDE_Y] += e * w2 * d; t[o + STRIDE_Y + 1] += e * w3 * d; t[o + STRIDE_Y + GX] += e * w2 * c; t[o + STRIDE_Y + GX + 1] += e * w3 * c;
    if (fire > 0) {
      this.anyGlow = true; const g = this.glow;
      g[o] += fire * w0 * d; g[o + 1] += fire * w1 * d; g[o + GX] += fire * w0 * c; g[o + GX + 1] += fire * w1 * c;
      g[o + STRIDE_Y] += fire * w2 * d; g[o + STRIDE_Y + 1] += fire * w3 * d; g[o + STRIDE_Y + GX] += fire * w2 * c; g[o + STRIDE_Y + GX + 1] += fire * w3 * c;
    }
  }
  end(): void {
    this.blur(this.tau, this.tau2);
    if (this.anyGlow) { this.blur(this.glow, this.glow2); this.blur(this.glow, this.glow2); }
  }
  /** Separable 1-2-1 on the interior, ping-ponged through scratch. */
  private blur(a: Float32Array, b: Float32Array): void {
    const N = a.length;
    for (let i = 1; i < N - 1; i++) b[i] = 0.5 * a[i] + 0.25 * (a[i - 1] + a[i + 1]);
    for (let i = GX; i < N - GX; i++) a[i] = 0.5 * b[i] + 0.25 * (b[i - GX] + b[i + GX]);
    b.set(a); for (let i = STRIDE_Y; i < N - STRIDE_Y; i++) a[i] = 0.5 * b[i] + 0.25 * (b[i - STRIDE_Y] + b[i + STRIDE_Y]);
  }
  private at(x: number, y: number, z: number): number {
    const G = this.g, i = Math.floor((x - this.ox) / G), j = Math.floor((y - this.oy) / G), k = Math.floor((z - this.oz) / G);
    return i < 0 || j < 0 || k < 0 || i >= GX || j >= GY || k >= GZ ? -1 : i + GX * k + STRIDE_Y * j;
  }
  /** Sun and sky visibility plus fire glow (strength and direction) for a sprite of radius r. */
  sample(x: number, y: number, z: number, r: number): void {
    const t = this.tau, G = this.g, sx = SUN_DIR.x * G, sy = SUN_DIR.y * G, sz = SUN_DIR.z * G; let o = 0, k: number;
    const s0 = Math.max(0.6, (r * 0.55) / G);
    for (let i = 0; i < 6; i++) { const q = s0 + i; k = this.at(x + sx * q, y + sy * q, z + sz * q); if (k < 0) break; o += t[k]; }
    let u = 0; for (let i = 0; i < 4; i++) { k = this.at(x, y + (s0 + i * 1.3) * G, z); if (k < 0) break; u += t[k] * 1.3; }
    let vis = 1;
    for (let s = 0; s < 5; s++) { // averaged over the billow, or neighbours flip between sun and shade
      const i = Math.round((x + (s === 1 ? r : s === 2 ? -r : 0) * 0.7 - X0) / CELL), j = Math.round((z + (s === 3 ? r : s === 4 ? -r : 0) * 0.7 - Z0) / CELL);
      if (i >= 0 && j >= 0 && i < W && j < D) { const h = this.shade[i + W * j], e = Math.max(5, r); vis -= 0.2 * (1 - Math.min(1, Math.max(0, (y - h + e) / (2 * e)))); }
    }
    this.sun = vis * (0.12 + 0.88 * Math.exp(-o * 1.5)); this.sky = 0.25 + 0.75 * Math.exp(-u * 0.75);
    // Glow and its gradient, trilinear: anything coarser steps visibly when a billow drifts across a voxel in slow motion.
    this.fire = 0; if (!this.anyGlow) return;
    const gx = (x - this.ox) / G - 0.5, gy = (y - this.oy) / G - 0.5, gz = (z - this.oz) / G - 0.5, i = Math.floor(gx), j = Math.floor(gy), l = Math.floor(gz); if (i < 0 || j < 0 || l < 0 || i > GX - 2 || j > GY - 2 || l > GZ - 2) return;
    const a = gx - i, b = gy - j, c = gz - l, g = this.glow, o0 = i + GX * l + STRIDE_Y * j, o1 = o0 + GX, o2 = o0 + STRIDE_Y, o3 = o2 + GX, A = 1 - a, B = 1 - b, C = 1 - c;
    const x0 = (g[o0] * C + g[o1] * c) * B + (g[o2] * C + g[o3] * c) * b, x1 = (g[o0 + 1] * C + g[o1 + 1] * c) * B + (g[o2 + 1] * C + g[o3 + 1] * c) * b, y0 = (g[o0] * A + g[o0 + 1] * a) * C + (g[o1] * A + g[o1 + 1] * a) * c, y1 = (g[o2] * A + g[o2 + 1] * a) * C + (g[o3] * A + g[o3 + 1] * a) * c;
    const z0 = (g[o0] * A + g[o0 + 1] * a) * B + (g[o2] * A + g[o2 + 1] * a) * b, z1 = (g[o1] * A + g[o1 + 1] * a) * B + (g[o3] * A + g[o3 + 1] * a) * b; this.fire = x0 * A + x1 * a;
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, m = Math.sqrt(dx * dx + dy * dy + dz * dz) + this.fire * 0.12 + 1e-6; this.fx = dx / m; this.fy = dy / m; this.fz = dz / m; // short vector = ambient glow
  }
}
