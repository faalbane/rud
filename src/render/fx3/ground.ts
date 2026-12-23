/** What stands where, on the CPU: a height map of the place as it is right now. Dust runs along its walls, debris lands on it, smoke asks it for the sun. */
import { heightAt, shoreAt } from '../../sim/places/land.ts';
import type { PlaceLayout, SimView, StructureDef } from '../../types.ts';
import { WATER_Y } from '../../config.ts';
import { LIGHT } from '../light/index.ts';

const N = 288, CELL = 6;

export class Ground {
  /** Highest thing in each cell, metres above zero, and the bare ground. */
  private readonly roof = new Float32Array(N * N); private readonly soil = new Float32Array(N * N); private readonly wet = new Uint8Array(N * N);
  private x0 = 0; private z0 = 0; private layout: PlaceLayout | null = null; private readonly queue: number[] = []; private queued = new Uint8Array(0);

  /** Bare ground, then every building. */
  *load(l: PlaceLayout): Generator<void, void, void> {
    const b = l.bounds, R = this.roof, S = this.soil; this.layout = l; this.x0 = (b.x0 + b.x1) / 2 - (N * CELL) / 2; this.z0 = (b.z0 + b.z1) / 2 - (N * CELL) / 2; this.queue.length = 0; this.queued = new Uint8Array(l.structures.length);
    for (let j = 0; j < N; j++) {
      const z = this.z0 + (j + 0.5) * CELL;
      for (let i = 0; i < N; i++) { const x = this.x0 + (i + 0.5) * CELL, k = i + N * j, dry = shoreAt(l.land, x, z) > 0; this.wet[k] = dry ? 0 : 1; S[k] = R[k] = dry ? heightAt(l.land, x, z) : WATER_Y; }
      if (j % 12 === 11) yield;
    }
    for (const s of l.structures) { this.raise(s, null); if (s.id % 24 === 23) yield; }
  }
  /** Something of this building has gone: measure it again when there is time. */
  touch(s: number): void { if (this.layout && !this.queued[s]) { this.queued[s] = 1; this.queue.push(s); } }
  /** One building per frame. */
  refresh(sim: SimView): void { const id = this.queue.shift(); if (id === undefined || !this.layout) return; this.queued[id] = 0; const s = this.layout.structures[id]; if (s) this.raise(s, sim.cellAlive); }

  private raise(s: StructureDef, alive: Uint8Array | null): void {
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw), floor = s.nx * s.nz, R = this.roof, rx = s.sx * 0.45, rz = s.sz * 0.45, reach = Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + CELL;
    if (alive) for (let j = Math.max(0, this.row(s.z - reach)), j1 = Math.min(N - 1, this.row(s.z + reach)); j <= j1; j++) for (let i = Math.max(0, this.col(s.x - reach)), i1 = Math.min(N - 1, this.col(s.x + reach)); i <= i1; i++) {
      const X = this.x0 + (i + 0.5) * CELL - s.x, Z = this.z0 + (j + 0.5) * CELL - s.z; if (Math.abs(X * c - Z * n) <= s.nx * s.sx * 0.5 && Math.abs(X * n + Z * c) <= s.nz * s.sz * 0.5) R[i + N * j] = this.soil[i + N * j]; }
    for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) {
      let top = -1; for (let iy = s.ny - 1; iy >= 0; iy--) { const k = ix + s.nx * iz + floor * iy; if (alive ? alive[s.cell0 + k] : !s.mask || s.mask[k]) { top = iy; break; } }
      if (top < 0) continue; const h = s.y + (top + 1) * s.sy, lx = (ix + 0.5 - s.nx / 2) * s.sx, lz = (iz + 0.5 - s.nz / 2) * s.sz, x = s.x + lx * c + lz * n, z = s.z - lx * n + lz * c;
      for (let j = Math.max(0, this.row(z - rz)), j1 = Math.min(N - 1, this.row(z + rz)); j <= j1; j++) for (let i = Math.max(0, this.col(x - rx)), i1 = Math.min(N - 1, this.col(x + rx)); i <= i1; i++) if (R[i + N * j] < h) R[i + N * j] = h;
    }
  }
  private col(x: number): number { return Math.floor((x - this.x0) / CELL); }
  private row(z: number): number { return Math.floor((z - this.z0) / CELL); }
  private at(x: number, z: number): number { const i = this.col(x), j = this.row(z); return i < 0 || j < 0 || i >= N || j >= N ? -1 : i + N * j; }
  /** Top of whatever stands here. */
  top(x: number, z: number): number { const k = this.at(x, z); return k < 0 ? 0 : this.roof[k]; }
  /** The ground itself, or the water. */
  land(x: number, z: number): number { const k = this.at(x, z); return k < 0 ? 0 : this.soil[k]; }
  water(x: number, z: number): boolean { const k = this.at(x, z); return k >= 0 && this.wet[k] === 1; }
  /** 0..1: does the sun reach this point? A few steps over the roofs, soft like the edge of a building. */
  sun(x: number, y: number, z: number): number {
    const d = LIGHT.uSunDir.value, h = Math.hypot(d.x, d.z); if (d.y <= 0.02) return 0; let open = 1;
    for (let s = 7; s < 320 && open > 0; s *= 1.45) { const Y = y + (s * d.y) / Math.max(h, 0.05); if (Y > 330) break; const gap = Y - this.top(x + (d.x / h) * s, z + (d.z / h) * s); open = Math.min(open, 0.5 + gap / (4 + s * 0.12)); }
    return open < 0 ? 0 : open;
  }
}
