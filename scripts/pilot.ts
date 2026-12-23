/**
 * An ordinary person on the keyboard, for tests, medals and films. He sees everything a quarter of a second late. Far off the mark he holds the key and lets go when the late picture says so, expecting two thirds of what is still to come.
 * Closer he presses for as long as he thinks it takes, wrong by up to a quarter and 40 ms either way, and waits to see what it did.
 */
import { INPUT_EVERY } from '../src/config.ts';
import { angleOf, ballOf, bearingOf, toLevel } from '../src/sim/globe.ts';
import { Rng } from '../src/sim/rng.ts';
import type { InputFrame, SimView, Vec3 } from '../src/types.ts';

/** The keyboard: the stick follows a held key in steps of 50 ms (src/ui/input.ts) and drops to zero at once. */
export const RAMP = [2, 4, 6, 7] as const;
/** Degrees one press turns the nose at 330 m/s, by its length in steps of 50 ms: what somebody knows after a few flights. */
const BY_PRESS = [0.4, 1.2, 2.7, 5, 7.9, 10.9, 14, 17, 20], LATE = 0.25, D = 180 / Math.PI, wrap = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

class Hand {
  private dir = 0; private n = 0; private left = 0; private wait = 0;
  constructor(private rng: Rng, private slack: number) {}
  private key(): number { return this.dir * RAMP[Math.min(3, this.n++)]; }
  /** e: what is missing, degrees, as seen; rate: how fast the nose was seen to turn that way, deg/s. */
  step(e: number | null, rate: number): number {
    if (e === null) { this.dir = this.n = this.left = 0; return 0; }
    if (this.left > 0) { const v = this.key(); if (!--this.left) { this.dir = 0; this.wait = 6; } return v; }
    if (this.dir) { if ((e - rate * LATE * 0.66) * this.dir > 2) return this.key(); this.dir = 0; this.wait = 6; return 0; }
    if (this.wait > 0) { this.wait--; return 0; } const a = Math.abs(e); if (a < this.slack) return 0; this.dir = e > 0 ? 1 : -1; this.n = 0;
    if (a < 18) { const want = a * this.rng.range(0.75, 1.25); let n = 0; while (n < 8 && BY_PRESS[n] < want) n++; this.left = Math.max(1, n + Math.round(this.rng.range(-0.8, 0.8))); } return this.step(e, rate);
  }
}
/** What he sees, a quarter of a second old. */
export interface Seen { step: number; x: number; y: number; z: number; yaw: number; pitch: number; speed: number; dyaw: number; dpitch: number; up: Vec3 | null; ahead: Vec3 | null; /** The place the display names, and how many degrees away it says that is. */ lock: number; far: number }
/** Heading and height angle he would like, rad; null = that hand rests. */
export interface Wish { yaw: number | null; pitch: number | null; burn?: boolean; /** Pull for all it is worth. */ pull?: boolean }
type Flown = Pick<SimView, 'rocket' | 'step' | 'phase' | 'globe'> & { tick(i: InputFrame): void };

export class Pilot {
  /** What he is doing with the keys right now. */ input: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
  private past: Seen[] = []; private x: Hand; private y: Hand; private last = { yaw: 0, pitch: 0 }; private world = true; private asked = -1;
  constructor(readonly sim: Flown, seed = 1, slack = 0.8, private late = Math.round(LATE * 60)) { const r = new Rng(seed); this.x = new Hand(r, slack); this.y = new Hand(r, slack); }
  tick(want: (o: Seen) => Wish): void { this.sim.tick(this.hand(want)); }
  /** The keys for this step, for somebody else who ticks and asks every step or whenever a new input is due. */
  hand(want: (o: Seen) => Wish): InputFrame {
    const s = this.sim, r = s.rocket, g = s.globe; if (this.world !== !!g) { this.world = !!g; this.past.length = 0; this.last = { yaw: r.yaw, pitch: r.pitch }; }
    const n = 60 / Math.max(1, s.step - this.asked); this.asked = s.step; this.past.push({ step: s.step, x: r.pos[0], y: r.pos[1], z: r.pos[2], yaw: r.yaw, pitch: r.pitch, speed: r.speed, dyaw: wrap(r.yaw - this.last.yaw) * n, dpitch: (r.pitch - this.last.pitch) * n, up: g && [g.up[0], g.up[1], g.up[2]], ahead: g && [g.ahead[0], g.ahead[1], g.ahead[2]], lock: g?.lock?.place ?? 0, far: g?.lock?.angle ?? 0 });
    this.last = { yaw: r.yaw, pitch: r.pitch }; while (this.past.length > 1 && this.past[1].step <= s.step - this.late + 1) this.past.shift();
    if (s.step % INPUT_EVERY === 0) {
      const o = this.past[0], w = want(o), c = Math.cos(o.pitch) * D, i = this.input = { sx: this.x.step(w.yaw === null ? null : -wrap(w.yaw - o.yaw) * c, -o.dyaw * c), sy: w.pull ? 7 : this.y.step(w.pitch === null ? null : (w.pitch - o.pitch) * D, o.dpitch * D), burn: !!w.burn, boom: false };
      if (i.sx && i.sy) { i.sx = Math.max(-6, Math.min(6, i.sx)); i.sy = Math.max(-6, Math.min(6, i.sy)); }
    }
    return this.input;
  }
}
/** Nose on a point; in the last 0.8 s he only hopes. */
export const at = (x: number, y: number, z: number) => (o: Seen): Wish => { const dx = x - o.x, dz = z - o.z, l = Math.hypot(dx, dz); return Math.hypot(l, o.y - y) < 0.8 * o.speed ? { yaw: null, pitch: null } : { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(y - o.y, l) }; };
/** On the globe: turn towards the sign of place n until the display names it, burn, let go. If the display names a nearer one in the same direction, pull up for a moment: not this one. */
export function to(n: number, lat: number, lon: number, burn = true): (o: Seen) => Wish {
  const c = ballOf(lat, lon); return (o) => {
    if (!o.up || !o.ahead) return { yaw: null, pitch: null }; const b = bearingOf(o.up, o.ahead, c), a = angleOf(o.up, c) * D, wrong = o.lock !== n, over = wrong && o.lock > 0 && o.far < a - 9 && Math.abs(b) < 0.1;
    return { yaw: wrong && !over || (a > 25 && Math.abs(b) > 0.05) ? o.yaw - b * (Math.abs(b) < 0.3 ? 1.25 : 1) : null, pitch: null, pull: over && o.pitch < 0.12, burn: burn && Math.abs(b) < 0.4 };
  };
}
/** To the ring ship, nose on its middle until the port is close. In the docking itself: a tap against the roll, a tap towards 8 m/s. */
export function ringShip(s: SimView, burnTo = 1_500): (o: Seen) => Wish {
  return (o) => { const g = s.globe; if (!g?.ring) return { yaw: null, pitch: null }; const q = toLevel(g, s.rocket.pos, g.ring.at), dx = q[0] - o.x, dy = q[1] - o.y, dz = q[2] - o.z, l = Math.hypot(dx, dy, dz); return l < 120 ? { yaw: null, pitch: null } : { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), burn: l > burnTo }; };
}
/** Down a street at the height of the traffic lights: first over its beginning, then along it, then pull. */
export interface Street { axis: 0 | 2; line: number; from: number; to: number }
export function race(s: Street, burn = false): (o: Seen) => Wish {
  const dir = s.to > s.from ? 1 : -1, yaw = s.axis === 2 ? (dir > 0 ? Math.PI : 0) : dir > 0 ? -Math.PI / 2 : Math.PI / 2, gate = s.from - dir * 330; let part = 0;
  return (o) => {
    if (o.up) return { yaw: null, pitch: null }; const x = s.axis === 2 ? s.line : gate, z = s.axis === 2 ? gate : s.line, side = s.line - (s.axis === 2 ? o.x : o.z), along = ((s.axis === 2 ? o.z : o.x) - s.from) * dir;
    if (part === 0) { const turn = Math.abs(wrap(yaw - o.yaw)); if (Math.hypot(o.x - x, o.z - z) < 120 + o.speed / 1.05 * Math.tan(turn / 2)) part = 1; else return { yaw: Math.atan2(o.x - x, o.z - z), pitch: Math.atan2(330 - o.y, Math.hypot(o.x - x, o.z - z)) }; }
    if (part === 1 && o.y < 135) part = 2; if (part === 2 && o.pitch > -0.05) part = 3;
    return { yaw: s.axis === 2 ? Math.atan2(-side, -dir * 300) : Math.atan2(-dir * 300, -side), pitch: part === 1 ? Math.max(-0.6, Math.min(-0.3, Math.atan2(110 - o.y, along < 0 ? 100 - along : 60))) : null, pull: part === 2, burn: burn && part === 3 };
  };
}
