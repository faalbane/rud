/** Two maps of the block map, written by load(): how far the next wall is and how much light the street lamps throw, and which tree pit, footing or parking bay a point belongs to. */
import * as THREE from 'three';
import type { PlaceLayout } from '../../types.ts';
import { KINDS, Plots } from './height.ts';
import { oncePicture, pass } from '../../boot/once.ts';

const FEAT = 1088, CELL = 1.5, NEAR = 6;
/** Kinds of features: a square of earth around a tree, a parking bay, a driveway, the footing of a post, a round bed in a lawn. */
export const FEATURE = { none: 0, tree: 1, bay: 2, drive: 3, post: 4, bed: 5 } as const;

export class Site {
  /** r = metres to the next wall / 6, g = light of the street lamps, 0.75 = right under one. */ readonly tWall: THREE.DataTexture;
  /** Nearest feature: r, g = where its middle is from the middle of the texel, in 1/16 m; b = kind; a = turn, 256 = half a circle. */ readonly tFeat: THREE.DataTexture;
  /** Corner x, z. */ readonly uSite = { value: new THREE.Vector4() };
  /** Fifteen megabytes that are only needed while a place is written: they come with load() and go when the card has them. */
  private feat = new Uint8Array(0); private best = this.feat;
  /** Texels of the first map along one side: 0.75 m each, on phones 1.5 m. */ private readonly fine: number;
  constructor(small = false) {
    const N = this.fine = small ? FEAT : FEAT * 2; this.tWall = oncePicture(new THREE.DataTexture(null, N, N, THREE.RGFormat)); this.tWall.magFilter = this.tWall.minFilter = THREE.LinearFilter; this.tWall.unpackAlignment = 1;
    this.tFeat = oncePicture(new THREE.DataTexture(null, FEAT, FEAT)); this.tFeat.magFilter = this.tFeat.minFilter = THREE.NearestFilter;
  }
  private put(kind: number, x: number, z: number, yaw: number, hx: number, hz: number): void {
    const { feat, best } = this, o = this.uSite.value; x = Math.round((x - o.x) * 16) / 16; z = Math.round((z - o.y) * 16) / 16; const c = Math.cos(yaw), s = Math.sin(yaw), rx = Math.min(7.4, Math.abs(c) * hx + Math.abs(s) * hz + 0.4), rz = Math.min(7.4, Math.abs(s) * hx + Math.abs(c) * hz + 0.4);
    const turn = Math.round(((((yaw / Math.PI) % 1) + 1) % 1) * 256) & 255;
    for (let j = Math.max(0, Math.floor((z - rz) / CELL)); j <= Math.min(FEAT - 1, Math.floor((z + rz) / CELL)); j++) for (let i = Math.max(0, Math.floor((x - rx) / CELL)); i <= Math.min(FEAT - 1, Math.floor((x + rx) / CELL)); i++) {
      const dx = x - (i + 0.5) * CELL, dz = z - (j + 0.5) * CELL, u = Math.abs(dx * c - dz * s), v = Math.abs(dx * s + dz * c), d = Math.max(0, Math.min(254, Math.round((Math.max(u - hx, v - hz) + 2) * 24))), k = i + j * FEAT; if (d >= best[k]) continue;
      best[k] = d; feat[k * 4] = Math.max(0, Math.min(255, Math.round(dx * 16) + 128)); feat[k * 4 + 1] = Math.max(0, Math.min(255, Math.round(dz * 16) + 128)); feat[k * 4 + 2] = kind; feat[k * 4 + 3] = turn;
    }
  }
  *load(l: PlaceLayout): Generator<void> {
    const g = l.grid, N = this.fine, wall = new Uint8Array(N * N * 2), feat = this.feat = new Uint8Array(FEAT * FEAT * 4), best = this.best = new Uint8Array(FEAT * FEAT), S = FEAT * CELL, x0 = Math.round((g.x0 + (g.cols * g.pitch) / 2 - S / 2) / 1.5) * 1.5, z0 = Math.round((g.z0 + (g.rows * g.pitch) / 2 - S / 2) / 1.5) * 1.5; this.uSite.value.set(x0, z0, 1 / S, CELL);
    for (let i = 0; i < wall.length; i += 2) { wall[i] = 255; wall[i + 1] = 0; } yield; best.fill(255); yield;
    const w = (FEAT * CELL) / N; let n = 0;
    for (const s of l.structures) {
      if (s.y > 2 || s.style === 'deck' || s.style === 'ship' || s.style === 'canopy') continue;
      const c = Math.cos(s.yaw), q = Math.sin(s.yaw), hx = (s.nx * s.sx) / 2, hz = (s.nz * s.sz) / 2, rx = Math.abs(c) * hx + Math.abs(q) * hz + NEAR, rz = Math.abs(q) * hx + Math.abs(c) * hz + NEAR, X = s.x - x0, Z = s.z - z0;
      for (let j = Math.max(0, Math.floor((Z - rz) / w)); j <= Math.min(N - 1, Math.floor((Z + rz) / w)); j++) { const k = j * N; for (let i = Math.max(0, Math.floor((X - rx) / w)); i <= Math.min(N - 1, Math.floor((X + rx) / w)); i++) { const dx = (i + 0.5) * w - X, dz = (j + 0.5) * w - Z, u = Math.abs(dx * c - dz * q) - hx, v = Math.abs(dx * q + dz * c) - hz, d = u > 0 && v > 0 ? Math.sqrt(u * u + v * v) : Math.max(u, v), b = d <= 0 ? 0 : (d * 255) / NEAR; if (b < wall[(k + i) * 2]) wall[(k + i) * 2] = b; } n += rx; }
      if (n > 24000) { n = 0; yield; }
    }
    yield;
    const P = Plots.of(l), kindAt = (x: number, z: number) => { const c = Math.floor((x - g.x0) / g.pitch) - P.c0, r = Math.floor((z - g.z0) / g.pitch) - P.r0; return c < 0 || r < 0 || c >= P.nc || r >= P.nr ? '' : KINDS[P.kind[c + P.nc * r]] ?? ''; };
    for (const v of l.vehicles) {
      if (v.mode || v.onDeck || v.y > 1) continue; const u = (((v.x - g.x0) % g.pitch) + g.pitch) % g.pitch, t = (((v.z - g.z0) % g.pitch) + g.pitch) % g.pitch; if (Math.min(u, g.pitch - u) < 10.5 || Math.min(t, g.pitch - t) < 10.5) continue; // at the kerb: the street has bays of its own
      const big = v.type === 'semi' || v.type === 'tanker' || v.type === 'bus' || v.type === 'boxtruck' || v.type === 'garbage' || v.type === 'mixer'; this.put(big ? FEATURE.none : kindAt(v.x, v.z) === 'suburb' ? FEATURE.drive : FEATURE.bay, v.x, v.z, v.yaw, 1.5, kindAt(v.x, v.z) === 'suburb' ? 7 : 2.9);
    }
    yield;
    for (const p of l.props) {
      if (p.y > 1) continue; const lawn = kindAt(p.x, p.z), u = (((p.x - g.x0) % g.pitch) + g.pitch) % g.pitch, t = (((p.z - g.z0) % g.pitch) + g.pitch) % g.pitch, green = (lawn === 'park' || lawn === 'suburb') && Math.min(u, g.pitch - u, t, g.pitch - t) > 15.2; // on the pavement every tree has a pit
      if (p.type === 'tree' || p.type === 'palm') this.put(green ? FEATURE.bed : FEATURE.tree, p.x, p.z, 0, green ? 1.1 : 0.8, green ? 1.1 : 0.8); else if (p.type === 'lamp' || p.type === 'signal') this.put(FEATURE.post, p.x, p.z, 0, 0.34, 0.34);
    }
    yield; n = 0;
    for (const p of l.props) { // the head of a lamp hangs 2 m from its foot, 8.4 m up; the light ends about twice that far away
      if (p.type !== 'lamp' || p.y > 1) continue; const k = p.scale ?? 1, h = 8.4 * k, X = p.x + Math.cos(p.yaw) * 2 * k - x0, Z = p.z - Math.sin(p.yaw) * 2 * k - z0, r = 21;
      for (let j = Math.max(0, Math.floor((Z - r) / w)); j <= Math.min(N - 1, Math.floor((Z + r) / w)); j++) for (let i = Math.max(0, Math.floor((X - r) / w)); i <= Math.min(N - 1, Math.floor((X + r) / w)); i++) { const dx = (i + 0.5) * w - X, dz = (j + 0.5) * w - Z, d = (dx * dx + dz * dz) / (h * h), e = 1 - (dx * dx + dz * dz) / (r * r); if (e <= 0) continue; const o = (j * N + i) * 2 + 1; wall[o] = Math.min(255, wall[o] + (190 * e * e) / ((1 + d) * Math.sqrt(1 + d))); }
      if (++n % 24 === 0) yield;
    }
    this.feat = this.best = new Uint8Array(0); yield; pass(this.tWall, wall); yield; pass(this.tFeat, feat);
  }
}
