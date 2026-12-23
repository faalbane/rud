/** What goes up: satellites knocked out in orbit come down on the place the ship gets to, roughly where it is heading, a moment after it. */
import { GLOBE, SIM_DT, WATER_Y } from '../config.ts';
import type { OrbitalPiece, SatelliteDef, SpaceLayout, Vec3 } from '../types.ts';
import { clamp, dcos, dsin, PI } from './dmath.ts';
import { ease } from './helm.ts';
import { untilGround } from './plunge.ts';
import { Rng } from './rng.ts';
import type { RudSim } from './sim.ts';
import { copy3, len3 } from './vec.ts';

const MAX_PIECES = 16;
/** Share of a satellite's price billed when it is hit; the rest arrives with the pieces. */
const UP_THERE = 0.6;
/** Metres a big piece will go out of its way for something expensive. */
const PULL = 60;
const NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const EASE = ease(1.2), HOME = ease(3);

/** Where a satellite is at a given moment, in ball space: every one of them is on a circle round the Earth. */
export function satelliteAt(s: SpaceLayout['satellites'][number], time: number, out: Vec3): Vec3 {
  const o = s.orbit, { x, y, z } = s; if (!o) { out[0] = x; out[1] = y; out[2] = z; return out; }
  const a = o.axis, w = o.rate * time, c = dcos(w), n = dsin(w), k = (a[0] * x + a[1] * y + a[2] * z) * (1 - c);
  out[0] = x * c + (a[1] * z - a[2] * y) * n + a[0] * k; out[1] = y * c + (a[2] * x - a[0] * z) * n + a[1] * k; out[2] = z * c + (a[0] * y - a[1] * x) * n + a[2] * k; return out;
}
/** Height over the ground, which is what makes it hard to hit. */
export const heightOf = (s: SatelliteDef): number => len3(s.x, s.y, s.z) - GLOBE.R;

interface Piece extends OrbitalPiece {
  /** Seconds to go, seconds behind the ship, where it is heading, offset from the common aim, direction it comes from. */
  eta: number; after: number; ax: number; az: number; ox: number; oz: number; bx: number; by: number; bz: number; speed: number; share: number; of: number; hit: boolean;
}

export class Orbital {
  readonly pieces: Piece[] = [];
  private down: { sat: number; n: number }[] = []; private count = 0; private landings = new Map<number, number>(); private gx = 0; private gz = 0; private aimed = false; private taken = new Set<number>();
  constructor(private sim: RudSim) {}

  /** A satellite was knocked out: returns how many pieces will make it down and what is billed right away. */
  knock(sat: number): { pieces: number; now: number } {
    const s = this.sim.space.satellites[sat], n = Math.min(s.r >= 24 ? 5 : s.r >= 17 ? 3 : s.r >= 13 ? 2 : 1, MAX_PIECES - this.count);
    if (!n) return { pieces: 0, now: s.value }; this.count += n; this.down.push({ sat, n }); return { pieces: n, now: Math.round(s.value * UP_THERE) };
  }

  // ───────────── over the city, before the crash ─────────────
  /** They arrive on courses of their own: a stream that belongs to the wreckage, so that the crash draws the same numbers with and without company. */
  begin(): void {
    if (!this.down.length) return; const { space, layout } = this.sim, rng = new Rng(layout.seed ^ 0x0b17a1); let late = 1; this.aim(1); const eta = this.lead();
    for (const d of this.down) {
      const s = space.satellites[d.sat], az = rng.range(-1.35, 1.35);
      for (let k = 0; k < d.n; k++) {
        const a = az + rng.range(-0.22, 0.22), el = rng.range(0.55, 0.95), w = rng.range(0, 2 * PI), far = k ? rng.range(45, 135) : rng.range(8, 42), c = dcos(el), after = late + k * 0.55 + rng.range(0, 0.25), yaw = this.sim.rocket.yaw + a;
        const p: Piece = {
          id: this.pieces.length, sat: d.sat, pos: [0, 0, 0], prev: [0, 0, 0], vel: [0, 0, 0], r: Math.min(8, Math.max(1.8, s.r * 0.3)) * (k ? rng.range(0.75, 0.95) : 1), landed: false, eta: eta + after, after, ax: 0, az: 0, ox: dcos(w) * far, oz: dsin(w) * far,
          bx: -dsin(yaw) * c, by: dsin(el), bz: -dcos(yaw) * c, speed: rng.range(230, 310) - Math.min(26, s.r) * 1.5, share: Math.round(s.value * (1 - UP_THERE) / d.n), of: d.n, hit: false, // from beyond the place, seen from the ship, so that you see them coming
        };
        p.vel[0] = -p.bx * p.speed; p.vel[1] = -p.by * p.speed; p.vel[2] = -p.bz * p.speed; this.pieces.push(p);
      }
      late = Math.min(4.4, late + 0.7);
    }
    this.place(); for (const p of this.pieces) copy3(p.prev, p.pos);
  }
  /** Seconds until the ship gets there. */
  private lead(): number { const { pos: p, speed: v, pitch } = this.sim.rocket; return Math.min(14, untilGround(Math.max(0, p[1]), v, -dsin(pitch) * v)); }
  /** Moves the common aim towards the point the ship is going to hit: k = 1 at once, otherwise unhurried. */
  private aim(k: number): void {
    const { rocket: { pos: p, vel: v }, layout: { grid: G } } = this.sim, t = Math.min(14, Math.max(0, p[1]) / Math.max(60, -v[1])), x = clamp(p[0] + v[0] * t, G.x0 + 20, G.x0 + G.cols * G.pitch - 20), z = clamp(p[2] + v[2] * t, G.z0 + 20, G.z0 + G.rows * G.pitch - 20);
    const dx = (x - this.gx) * k, dz = (z - this.gz) * k, l = Math.sqrt(dx * dx + dz * dz), f = k === 1 ? 1 : Math.min(1, 160 * SIM_DT / (l + 1e-9)); this.gx += dx * f; this.gz += dz * f;
  }
  private place(): void { for (const p of this.pieces) { if (p.landed) continue; const d = p.speed * p.eta; copy3(p.prev, p.pos); if (!this.aimed) { p.ax = this.gx + p.ox; p.az = this.gz + p.oz; } p.pos[0] = p.ax + p.bx * d; p.pos[1] = p.by * d; p.pos[2] = p.az + p.bz * d; } }
  /** Keeps pace with the ship: nothing lands before it does. */
  approach(): void { if (!this.pieces.length) return; this.aim(EASE); const eta = this.lead(); for (const p of this.pieces) p.eta = Math.max(p.eta - SIM_DT, eta + p.after); this.place(); }

  // ───────────── during the crash ─────────────
  crash(): void {
    if (!this.pieces.length) return; if (!this.aimed) this.settleAims();
    for (const p of this.pieces) if (!p.landed) { p.eta -= SIM_DT; p.ax += (p.ox - p.ax) * HOME; p.az += (p.oz - p.az) * HOME; }
    this.place(); for (const p of this.pieces) if (!p.landed) this.fall(p);
  }
  get airborne(): boolean { for (const p of this.pieces) if (!p.landed) return true; return false; }
  /** Final targets (kept in ox/oz): the bigger the piece, the pickier. */
  private settleAims(): void {
    this.aimed = true; const { layout: L, destruct: D, rocket: r } = this.sim, G = L.grid;
    const cx = clamp(r.pos[0], G.x0, G.x0 + G.cols * G.pitch), cz = clamp(r.pos[2], G.z0, G.z0 + G.rows * G.pitch);
    for (const p of this.pieces) {
      let x = (this.gx + cx) / 2 + p.ox, z = (this.gz + cz) / 2 + p.oz, best = 0, to = -1;
      if (p.r > 3) for (const s of L.structures) { const dx = s.x - x, dz = s.z - z, d = Math.sqrt(dx * dx + dz * dz); if (d > PULL || this.taken.has(s.id) || s.style === 'silo') continue; const v = D.count[s.id] * s.cellValue / (30 + d); if (v > best) { best = v; to = s.id; } }
      if (to >= 0) { const s = L.structures[to]; this.taken.add(to); x = s.x; z = s.z; } p.ox = x; p.oz = z;
    }
  }
  /** The first thing it touches takes the blast; then it goes on through whatever is below, down to the street. */
  private fall(p: Piece): void {
    const sim = this.sim, D = sim.destruct, land = sim.land, a = p.prev, b = p.pos; if (b[1] > sim.st.top + 20) return; const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], n = Math.ceil(len3(dx, dy, dz) / 3);
    for (let k = 1; k <= n; k++) {
      const x = a[0] + dx * k / n, y = a[1] + dy * k / n, z = a[2] + dz * k / n, wet = land.wet(x, z), floor = wet ? WATER_Y : Math.max(0, land.height(x, z));
      if (y < floor + 1) { if (!p.hit) this.strike(p, x, Math.max(y, wet ? WATER_Y : floor + 1), z, wet); p.landed = true; p.pos[0] = x; p.pos[1] = wet ? WATER_Y - 6 : floor + 1; p.pos[2] = z; return; }
      const c = D.cellAt(x, y, z, p.r * 0.6); if (c < 0) continue;
      if (!p.hit) this.strike(p, x - p.bx * p.r * 0.7, y - p.by * p.r * 0.7, z - p.bz * p.r * 0.7, false);
      D.break(c, p.vel[0] * 0.2, p.vel[1] * 0.12, p.vel[2] * 0.2, 1.6, 'rocket');
    }
  }
  private strike(p: Piece, x: number, y: number, z: number, wet: boolean): void {
    const sim = this.sim, s = sim.space.satellites[p.sat], nth = this.landings.get(p.sat) ?? 0; this.landings.set(p.sat, nth + 1); p.hit = true;
    sim.emit({ t: 'orbitalHit', id: p.id, sat: p.sat, pos: [x, y, z], energy: 60 * p.r * p.r * p.r * p.speed * p.speed });
    if (wet) sim.emit({ t: 'splash', pos: [x, WATER_Y, z], strength: Math.min(3, p.r * 0.5) });
    else { sim.detonate('orbital', x, Math.max(1, y), z, 1 + 0.5 * p.r, 10 + 4.2 * p.r, false); if (p.r > 7) sim.dip(0.25, 0.25); }
    sim.debrisBill(p.sat, `${s.label.replace(/ \(.*/, '')} (${p.of > 1 ? `${NTH[nth]} impact` : 'returned to sender'})`, p.share, x, Math.max(4, y), z);
  }
}
