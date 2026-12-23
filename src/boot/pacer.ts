/**
 * When a picture is made, and by how much the world moves on with it.
 *
 * A display takes one picture every 16.7 ms, a phone that saves its battery or has got hot one every 33.3. Whoever needs 22 misses every third turn, now this one, now that one, and what moves stumbles:
 * thirty pictures a second in even steps look better than forty-five in uneven ones. So a phone that is late again and again in one part of a run (the crash, say) makes every second picture there, and
 * begins with that the next time it gets there. It tries the full rhythm again when its own work has become light, after longer and longer pauses.
 *
 * Clocks of browsers are coarse (Safari counts whole milliseconds, from when it got round to it) and jump when somebody was late: the steps of time are whole beats of the display wherever that is what they were,
 * and the rest is made up for in amounts nobody sees. Safari on a phone does not wait for the display after a late picture but begins the next one at once (RemoteLayerTreeDrawingAreaProxy, "missed didRefreshDisplay"),
 * and the one after that comes early, with the display again: such a short step does not mean that the display has become faster.
 */
/** A picture is late when it took this many times what it should. */
export const LATE = 1.4;
/** It was not in time, which is less than late: by more than a coarse clock can be wrong. */
export const overdue = (ms: number, goal: number): boolean => ms > goal + Math.max(3.4, goal * 0.1);
/** A second is bad when its pictures took so much longer than they should (at sixty: fewer than fifty of them; a hitch counts as three at most); and it is the page's doing, not the card's, when the page needed more than this share of a beat. */
const BAD = 1.2, HEAVY = 0.6;
/** ms a verdict is based on, and pictures at least. Bad ones in a row before every second picture is left out: when the page is what is slow, and when the card is, which can be helped with a smaller picture first. Light ones before it tries again, doubled with every try. */
const SPAN = 1000, LEAST = 20, SOON = 2, LATER = 7, LIGHT = 6;
/** ms between two pictures of the displays phones have. */
const PHONES = [1000 / 30, 1000 / 60, 1000 / 90, 1000 / 120, 1000 / 144];

interface Habit { half: boolean; bad: number; good: number; patience: number }

export class Pacer {
  /** ms from one picture of the display to the next, as a rule. */
  beat = 1000 / 60;
  /** ms since the last picture of ours, and what it should have been. */
  ms = 1000 / 60; goal = 1000 / 60;
  /** ms since the last picture of the display. */
  raw = 1000 / 60;
  private heard = 0; private then = 0; private debt = 0; private readonly ring = new Float64Array(16).fill(1000 / 60); private at = 0; private sum = 16 * (1000 / 60);
  private readonly habits = new Map<string, Habit>(); private now: Habit | null = null; private key = ''; private n = 0; private took = 0; private heavy = 0; private span = 0;
  /** gentle: a phone. No more than sixty pictures a second there, whatever its display could show, and every second one where it cannot keep up. */
  constructor(private readonly gentle = false) {}

  /** The page was away, or begins. */
  start(t: number): void { this.heard = this.then = t; this.debt = 0; this.clear(); }
  /** Every second picture is left out. */
  get half(): boolean { return !!this.now?.half; }
  /** The parts of a run in which that is so. */
  get halves(): string[] { return [...this.habits].filter(([, h]) => h.half).map(([k]) => k); }

  /** The display wants a picture, at t (ms). Returns by how many ms the world moves on in it; 0 = this one is left out. lazy: nobody plays, half as many will do. full: the card has enough to do (boot/echo.ts). */
  tick(t: number, lazy = false, full = false): number {
    this.raw = t - this.heard; this.heard = t; if (this.raw > 0) this.hear(this.raw); const B = this.beat, ms = t - this.then;
    let n = this.gentle && B < 10.5 ? Math.max(1, Math.round(16 / B)) : 1; if (this.half && B * n < 20) n *= 2; if (lazy && this.gentle) n = Math.max(n, Math.round(33 / B)); if (full || ms <= 0 || ms < (n > 1 ? n - 0.25 : 0.35) * B) return 0;
    this.then = t; this.ms = ms; this.goal = n * B; return this.even(ms);
  }
  /** Whole beats, as long as that is what it was. */
  private even(ms: number): number {
    const B = this.beat, n = Math.round(ms / B), whole = n * B; if (n < 1 || n > 6 || Math.abs(ms - whole) > Math.max(3, Math.min(B * 0.25, 4))) { const all = Math.max(ms * 0.5, ms + this.debt); this.debt = 0; return all; }
    this.debt += ms - whole; const c = this.debt * 0.1; this.debt -= c; return whole + c;
  }
  /**
   * The beat of the display. A phone's is one of a few, and in 16 steps there cannot have been fewer than 15 of them, however late some were and however early the next one after that; hitches count as three.
   * A computer's can be anything: two in a row that were no longer than this, the shortest such pair of the last eight, and then the mean of all that agree with it.
   */
  private hear(ms: number): void {
    const R = this.ring, k = this.at++ & 15, v = Math.min(ms, 50); this.sum += v - R[k]; R[k] = v;
    if (this.gentle) { const most = (this.sum + 3) / 15; for (const p of PHONES) if (p <= most) { this.beat = p; return; } this.beat = most; return; }
    let c = Infinity; for (let i = this.at + 8; i < this.at + 15; i++) c = Math.min(c, Math.max(R[i & 15], R[(i + 1) & 15]));
    if (Math.abs(this.beat - c) > c * 0.12) this.beat = c; const n = Math.round(ms / this.beat); if (n > 0 && n < 4 && Math.abs(ms - n * this.beat) < this.beat * 0.15) this.beat += (ms / n - this.beat) * 0.04;
  }

  private clear(): void { this.n = this.took = this.heavy = this.span = 0; }
  /**
   * What became of the last picture: `own` ms of it were the page's own work. part: where in a run we are. building: something was being made behind it, which says nothing about how it would run without.
   * helpless: a smaller picture would not help any more, or is not what is missing.
   */
  judge(part: string, own: number, building: boolean, helpless: boolean): void {
    if (part !== this.key) { this.key = part; this.clear(); let h = this.habits.get(part); if (!h) this.habits.set(part, (h = { half: false, bad: 0, good: 0, patience: LIGHT })); this.now = h; return; } // the picture between two parts belongs to neither
    const h = this.now!; if (!this.gentle || building || this.ms > 400) return; if (this.beat > 20) { this.clear(); return; } // thirty a second is all this display takes
    this.n++; this.span += this.ms; this.took += Math.min(this.ms, this.goal * 3); if (own > this.beat * HEAVY) this.heavy++; if (this.n < LEAST || this.span < SPAN) return;
    const bad = this.took > this.n * this.goal * BAD, heavy = this.heavy > this.n * 0.2; this.clear();
    if (h.half) { h.good = heavy || bad ? 0 : h.good + 1; if (h.good >= h.patience) { h.half = false; h.bad = h.good = 0; h.patience = Math.min(60, h.patience * 2); } }
    else { h.bad = bad ? h.bad + 1 : Math.max(0, h.bad - 1); if (h.bad >= (heavy || helpless ? SOON : LATER)) { h.half = true; h.bad = h.good = 0; } }
  }
}
