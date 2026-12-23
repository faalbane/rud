/** The way down: how long it will still take, the towers that rush past, and one or two things every place is known for. */
import type { SimView } from '../types.ts';
import type { Sound } from './assets.ts';
import { clamp, type Desk } from './desk.ts';

/** at: heard this many seconds before the ground. side: -1 left, 1 right. */
interface Passer { s: Sound; at: number; side: number; gain: number; rate?: number }
const TOWN: Record<number, readonly Passer[]> = {
  1: [{ s: 'gull1', at: 2.5, side: -0.7, gain: 0.5 }, { s: 'horn3', at: 1.35, side: 0.7, gain: 0.55 }],
  2: [{ s: 'train', at: 2.4, side: 0.7, gain: 0.7 }, { s: 'horn2', at: 1.2, side: -0.7, gain: 0.55 }],
  3: [{ s: 'foghorn', at: 2.5, side: -0.5, gain: 0.7 }, { s: 'gull2', at: 1.4, side: 0.7, gain: 0.5 }],
  5: [{ s: 'cowbells', at: 2.4, side: -0.6, gain: 0.7 }, { s: 'church', at: 1.5, side: 0.5, gain: 0.45, rate: 1.12 }],
  6: [{ s: 'church', at: 2.5, side: 0.6, gain: 0.6 }, { s: 'horn2', at: 1.1, side: -0.7, gain: 0.45, rate: 1.3 }],
  7: [{ s: 'crossing', at: 2.5, side: -0.6, gain: 0.7 }, { s: 'train', at: 1.6, side: 0.7, gain: 0.6, rate: 1.12 }],
  240: [{ s: 'gull1', at: 2.6, side: 0.6, gain: 0.5 }, { s: 'foghorn', at: 2.0, side: -0.6, gain: 0.55 }, { s: 'gull2', at: 1.1, side: -0.5, gain: 0.45 }],
};
/** How much town there is to hear: machines on roofs, traffic lights, a hum. */
const BUSY: Record<number, number> = { 1: 1, 2: 1, 3: 0.9, 5: 0.45, 6: 0.9, 7: 1 };
/** The loudest moment of a whoosh is this far into it. */
const LEAD = 0.19, CLOSE = 42;

export class Street {
  /** Seconds until something is in the way, along the path as it is now; 99 = not soon. */
  T = 99; busy = 1; sea = 0;
  private next = 0; private readonly near: SimView['layout']['structures'][number][] = [];
  constructor(private d: Desk) {}
  reset(): void { this.T = 99; this.next = 0; }
  arrive(place: number): void { this.busy = BUSY[place] ?? 0; this.sea = place === 240 ? 1 : 0; this.next = 0; }

  /** Looks ahead, two and a half seconds far. */
  look(sim: SimView): number {
    const { pos: p, vel: v } = sim.rocket, near = this.near; near.length = 0; if (p[1] > 900) return (this.T = 99); const reach = Math.hypot(v[0], v[2]) * 2 + 60;
    const S = sim.layout.structures; for (let i = 0; i < S.length; i++) { const s = S[i]; if (Math.abs(s.x - p[0]) < reach && Math.abs(s.z - p[2]) < reach && s.ny * s.sy > 8) near.push(s); }
    for (let t = 0.05; t < 2.6; t += 0.05) { const x = p[0] + v[0] * t, y = p[1] + v[1] * t, z = p[2] + v[2] * t; if (y < 5) return (this.T = t); for (let i = 0; i < near.length; i++) { const s = near[i], r = (s.nx * s.sx + s.nz * s.sz) * 0.27; if (y < s.y + s.ny * s.sy && Math.abs(x - s.x) < r && Math.abs(z - s.z) < r) return (this.T = t); } }
    return (this.T = 99);
  }
  /** Towers and town, going by. */
  pass(sim: SimView, now: number, dt: number): void {
    const { d } = this, { pos: p, vel: v } = sim.rocket, h = Math.hypot(v[0], v[2]), speed = Math.hypot(h, v[1]);
    if (h > 40) for (let i = 0; i < this.near.length; i++) {
      const s = this.near[i], top = s.y + s.ny * s.sy, y = p[1] + v[1] * LEAD; if (y > top + 4 && y + v[1] * dt > top) continue; const dx = s.x - p[0], dz = s.z - p[2], along = (dx * v[0] + dz * v[2]) / h - h * LEAD, edge = y <= top && y - v[1] * dt > top && along > 0;
      if (!edge && (along > 0 || along <= -h * dt)) continue; const gap = Math.abs(dx * v[2] - dz * v[0]) / h - (s.nx * s.sx + s.nz * s.sz) * 0.25; if (gap > CLOSE || gap < -2 || !d.every('whoosh', 0.13, now)) continue;
      const k = 1 - Math.max(0, gap) / CLOSE; d.one(d.pick('whoosh'), now, { gain: (0.25 + 0.55 * k) * clamp(speed / 320, 0.3, 1), pan: dx * d.cam.rx + dz * d.cam.rz > 0 ? 0.75 : -0.75, rate: d.rnd(0.9, 1.12) * clamp(0.75 + speed / 1100, 0.8, 1.25), bus: 'near', prio: 6, world: false }, 'whoosh'); break;
    }
    const L = TOWN[sim.place], q = L?.[this.next]; if (!q || this.T > q.at) return; this.next++;
    const late = q.at - this.T, r = q.rate ?? 1, w = d.one(q.s, now, { gain: q.gain, pan: q.side, rate: r * 1.12, bus: 'near', prio: 6, world: false, attack: 0.22 }, 'town'); if (w) { w.src.playbackRate.setValueAtTime(r * 1.12, now); w.src.playbackRate.setTargetAtTime(r * 0.8, now + Math.max(0.1, (q.at - late) * 0.45), 0.22); } // it comes, and it goes
  }
}
