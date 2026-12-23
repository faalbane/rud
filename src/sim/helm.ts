/** The steering law, the same on the globe, in the dive and over the Moon: the ship goes where the nose points, and the faster it goes, the wider it turns. Let go of the engine to turn tighter. */
import { SIM_DT, STEER } from '../config.ts';
import { dexp } from './dmath.ts';

export const DEG = 0.017453292519943295;
/** 1 - e^(-k dt): exponential easing factor per step. */
export const ease = (k: number): number => 1 - dexp(-k * SIM_DT);
/** Stick (-7..7) to share of the full turn rate: fine near the middle, everything at the end. */
export const curve = (v: number): number => { const u = v / 7; return u * (0.55 + 0.45 * u * u); };

/** TURN: deg/s at most. SIDE_G: m/s2 sideways at most. IN, OUT: 1/s, how fast a turn builds up and how fast it stops. */
export interface Law { readonly TURN: number; readonly SIDE_G: number; readonly IN: number; readonly OUT: number }

export class Helm {
  /** What the stick has built up, rad/s: to the right and nose up are positive. */
  turn = 0; climb = 0;
  /** What the help adds while nobody steers, rad/s. */
  helpX = 0; helpY = 0;
  /** Seconds since each axis was last touched. */
  idleX = 0; idleY = 0;
  /** Lean into the turn, rad, right positive. Looks only. */
  bank = 0;
  private law: Law | null = null; private in = 0; private out = 0;

  /** The most the ship can turn at this speed, rad/s. */
  static top(law: Law, speed: number): number { return Math.min(law.TURN * DEG, law.SIDE_G / Math.max(1, speed)); }

  step(sx: number, sy: number, speed: number, law: Law): void {
    if (law !== this.law) { this.law = law; this.in = ease(law.IN); this.out = ease(law.OUT); }
    const top = Helm.top(law, speed), x = curve(sx) * top, y = curve(sy) * top * STEER.PITCH;
    this.turn += (x - this.turn) * (x * this.turn >= 0 && Math.abs(x) > Math.abs(this.turn) ? this.in : this.out);
    this.climb += (y - this.climb) * (y * this.climb >= 0 && Math.abs(y) > Math.abs(this.climb) ? this.in : this.out);
    this.idleX = sx ? 0 : this.idleX + SIM_DT; this.idleY = sy ? 0 : this.idleY + SIM_DT;
    this.bank += (STEER.BANK * DEG * clamp1((this.turn + this.helpX) / top) - this.bank) * BANK;
  }
  /** Ease the help towards what is wanted; a touch of the stick takes it away at once. */
  help(x: number, y: number): void { this.across(x, this.idleX > STEER.IDLE); this.helpY += ((this.idleY > STEER.IDLE ? y : 0) - this.helpY) * (this.idleY ? SOFT : FIRM); }
  across(x: number, on: boolean): void { this.helpX += ((on ? x : 0) - this.helpX) * (on || this.idleX ? SOFT : FIRM); }
  still(): void { this.turn = this.climb = this.helpX = this.helpY = 0; }
}
const BANK = ease(9), SOFT = ease(9), FIRM = ease(25);
const clamp1 = (v: number) => (v < -1 ? -1 : v > 1 ? 1 : v);
