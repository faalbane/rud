/** Instruments nobody hoped to need: how long the reactor has, how the Moon is doing, what has stopped working. */
import { FAILSAFE } from '../config.ts';
import type { SimView, Vec3 } from '../types.ts';
import { commas } from './format.ts';
import { CALM, GOLD, ICE, RED, TAU, cased, clamp, corners, easeOut, lerp, numeral, scrim, smooth, text, type Ctx, type Stage } from './ink.ts';
import { slam, slamWidth } from './slam.ts';

const CALMING = ['Never mind.', 'Please remain calm, but faster.', 'Please remain calm.', 'Please hold.'];
/** Mean distance to the Moon, km. */
const FAR = 384_400;
const COUNT = Object.keys(FAILSAFE).length;

export class Gauges {
  private meltAt: Vec3 | null = null; private digit = -1; private digitAt = 0; private meltA = 0; private meltY = 0;
  private notes: { label: string; at: number; down: number }[] = [];
  private shown = 0; private nudgeAt = -9; private moonA = 0;
  reset(): void { this.meltAt = null; this.digit = -1; this.meltA = this.shown = this.moonA = 0; this.notes.length = 0; this.nudgeAt = -9; }
  melt(pos: Vec3): void { this.meltAt = [pos[0], pos[1], pos[2]]; }
  failsafe(label: string, down: number, now: number): void { this.notes.push({ label, down, at: now }); if (this.notes.length > 3) this.notes.shift(); }
  nudge(now: number): void { this.nudgeAt = now; }
  /** The countdown owns the middle of the screen while it runs. */
  get alarm(): number { return this.meltA; }

  /** Goes under everything else: brackets on whatever is making that noise. */
  source(c: Ctx, st: Stage): void { const m = this.meltAt; if (!m || !this.meltA || st.now % 0.24 > 0.15 || !st.project(m[0], m[1], m[2])) return; const b = clamp((50 * st.H) / st.d, 18, 90); if (!st.free(st.x - b, st.y - b, 2 * b, 2 * b)) return; c.save(); c.globalAlpha *= this.meltA; c.beginPath(); corners(c, st.x, st.y, b, b * 0.4); cased(c, RED, 2.6); c.restore(); }
  /** Before any price tag is put there: where the countdown is going to stand. (x1, y1): lower right corner of the sum, which it keeps clear of. */
  hold(st: Stage, sim: SimView, x1: number, y1: number): void {
    const n = sim.meltdownIn ?? -1, { W, H } = st, k = st.tall ? st.p * 0.62 : Math.max(st.u, 0.6), late = 1 + (3 - clamp(Math.ceil(n), 0, 3)) * 0.13; if (n < 0) return;
    this.meltY = Math.max(H * (st.tall ? 0.33 : st.small ? 0.42 : 0.36), x1 > W / 2 - 100 * k ? y1 + (40 + 158 * late) * k : 0); st.take(W / 2 - 180 * k, this.meltY - (158 * late + 34) * k, 360 * k, (158 * late + 90) * k); const th = Math.max(7, 13 * k); st.take(0, 0, W, th + 4); st.take(0, H - th - 4, W, th + 4);
  }
  countdown(c: Ctx, st: Stage, sim: SimView): void {
    const n = sim.meltdownIn ?? -1, on = n >= 0, { W, H, now, dt } = st; this.meltA += ((on ? 1 : 0) - this.meltA) * Math.min(1, dt * (on ? 14 : 20)); if (this.meltA < 0.02) { this.meltA = 0; this.digit = -1; return; }
    const k = st.tall ? st.p * 0.62 : Math.max(st.u, 0.6), d = on ? Math.ceil(n) : 0; if (on && d !== this.digit) { this.digit = d; this.digitAt = now; }
    c.save(); c.globalAlpha *= this.meltA; const th = Math.max(7, 13 * k), run = (now * 46 * k) % (th * 2); // hazard tape, top and bottom
    for (const [y, s] of [[0, 1], [H - th, -1]] as const) { c.save(); c.beginPath(); c.rect(0, y, W, th); c.clip(); c.fillStyle = '#ffc21a'; c.fillRect(0, y, W, th); c.fillStyle = '#14100a'; c.beginPath(); for (let x = -th * 4 + run * s; x < W + th * 4; x += th * 2) { c.moveTo(x, y + th); c.lineTo(x + th, y + th); c.lineTo(x + th * 2, y); c.lineTo(x + th, y); } c.fill(); c.restore(); }
    const age = now - this.digitAt, y = this.meltY, pop = lerp(1.9, 1, easeOut(age / 0.18)), late = 1 + (3 - clamp(d, 0, 3)) * 0.13, shake = CALM ? 0 : (4 - clamp(d, 0, 3)) * 1.6 * k;
    scrim(c, W / 2, y - 40 * k, 340 * k, 0.42, 0.7); c.save(); c.translate(W / 2 + Math.sin(now * 83) * shake, y + Math.cos(now * 71) * shake); c.scale(pop, pop); if (this.digit > 0) slam(c, st.dpr, String(this.digit), -5 * k, 0, 190 * k * late, 'red', { align: 'center' }); c.restore();
    slam(c, st.dpr, 'REACTOR', W / 2, y - 158 * k * late, 40 * k, 'white', { align: 'center' }); text(c, CALMING[clamp(this.digit - 1, 0, 3)], W / 2, y + 42 * k, Math.max(15, 25 * k), { align: 'center' }); c.restore();
  }

  /** Things that have quietly stopped working. Nobody says why that matters. Returns the y below the last one. */
  notices(c: Ctx, st: Stage, x: number, y: number): number {
    const s = st.tall ? 14 * st.p : Math.max(13, 16.5 * st.u), h = s * 1.75;
    for (const q of this.notes) {
      const age = st.now - q.at, a = Math.min(1, age * 7) * clamp((6.5 - age) / 0.6); if (a <= 0) continue; const n = Math.floor(age * 34), blink = age < 1.2 && age % 0.3 > 0.17; c.save(); c.globalAlpha *= a;
      const w = s * 1.5 + text(c, q.label, x + s * 1.5, -99, s) + s * (1.1 + COUNT * 0.62), slide = (1 - easeOut(age / 0.25)) * -30; c.translate(slide, 0); c.fillStyle = 'rgba(6,11,24,.55)'; c.fillRect(x, y, w, h * 0.92); c.fillStyle = RED; c.fillRect(x, y, 2.5, h * 0.92);
      if (!blink) { c.beginPath(); c.arc(x + s * 0.85, y + h * 0.46, s * 0.24, 0, TAU); c.fill(); } text(c, q.label.slice(0, n), x + s * 1.5, y + h * 0.62, s);
      for (let i = 0; i < COUNT; i++) { c.fillStyle = i < q.down ? RED : 'rgba(255,255,255,.28)'; c.fillRect(x + w - s * (0.5 + (COUNT - i) * 0.62), y + h * 0.46 - s * 0.2, s * 0.4, s * 0.4); } c.restore(); st.take(x, y, w, h); y += h;
    }
    return y;
  }

  /** The Moon's orbit, seen from the side by somebody who is supposed to be keeping an eye on it. (x1, y0) is the top right corner. Returns the lower edge. */
  moon(c: Ctx, st: Stage, sim: SimView, x1: number, y0: number, alpha: number): number {
    const m = sim.moonMeter ?? 0, { now, dt, dpr } = st; this.moonA += (alpha - this.moonA) * Math.min(1, dt * 5); if (this.moonA < 0.02) return y0; this.shown += (m - this.shown) * Math.min(1, dt * 3.2);
    const k = st.tall ? st.p * 0.78 : clamp(st.u, 0.68, 2.4), v = this.shown, hit = clamp(1 - (now - this.nudgeAt) / 0.9), jit = CALM ? 0 : hit * hit * 5 * k, col = v < 0.3 ? '#fff' : v < 0.65 ? GOLD : RED, z = Math.max(12, 16 * k), big = 40 * k, pct = `${Math.max(0, Math.round((1 - v) * 100))}%`, w = 204 * k, h = big + w * 0.36 + (v < 0.02 ? 0 : z * 1.5);
    c.save(); c.globalAlpha *= this.moonA; c.translate(Math.sin(now * 80) * jit, Math.cos(now * 67) * jit); st.take(x1 - w - 6, y0 - 4, w + 12, h + 10);
    slam(c, dpr, pct, x1, y0 + big * 0.82, big, v < 0.3 ? 'sign' : v < 0.65 ? 'gold' : 'alarm', { align: 'right', tabular: true }); const x = x1 - slamWidth(pct, { tabular: true }) * big - 9 * k;
    slam(c, dpr, 'ORBITAL STABILITY', x, y0 + z * 0.94, z, 'sign', { weight: 700, align: 'right' }); text(c, v < 0.02 ? 'as usual' : v < 0.3 ? 'slightly off' : v < 0.65 ? 'wobbly' : v < 0.985 ? 'very wobbly' : 'not applicable', x, y0 + z * 2.05, z * 0.94, { align: 'right' });
    // Ellipse with the Earth in one focus; the Moon sits at the far end and the near end comes closer with every shove.
    const ra = w * 0.46, rp = ra * Math.max(0.004, 1 - v) ** 1.35, A = (ra + rp) / 2, B = Math.sqrt(ra * rp) * 0.36, ex = x1 - ra - 8 * k, ey = y0 + big + w * 0.18, cx = ex + ra - A;
    c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(ex, ey, ra, ra * 0.36, 0, 0, TAU); c.stroke(); c.beginPath(); c.ellipse(cx, ey, A, B, 0, 0, TAU); cased(c, col, 2.2);
    c.fillStyle = 'rgba(3,11,28,.6)'; c.beginPath(); c.arc(ex, ey, 11 * k, 0, TAU); c.fill(); c.fillStyle = '#4fb4ff'; c.beginPath(); c.arc(ex, ey, 9 * k, 0, TAU); c.fill(); c.fillStyle = 'rgba(5,10,22,.5)'; c.beginPath(); c.arc(ex - 3 * k, ey, 9 * k, 0, TAU); c.fill();
    const wob = v > 0.02 && !CALM ? Math.sin(now * (3 + v * 9)) * v * 4 * k : 0; c.fillStyle = 'rgba(3,11,28,.6)'; c.beginPath(); c.arc(ex + ra, ey + wob, 7.5 * k, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(ex + ra, ey + wob, 5.5 * k, 0, TAU); c.fill(); if (hit > 0) { c.strokeStyle = `rgba(255,255,255,${hit})`; c.lineWidth = 1.5; c.beginPath(); c.arc(ex + ra, ey, (6 + (1 - hit) * 26) * k, 0, TAU); c.stroke(); }
    if (v >= 0.02) { const far = Math.max(0, FAR * (rp / ra)); text(c, `comes as near as ${commas(Math.round(far / 100) * 100)} km`, x1, y0 + h, z * 0.94, { align: 'right', color: v < 0.65 ? '#fff' : '#ffb7a4' }); } c.restore(); return y0 + h + 8;
  }

  /** What you knocked out of orbit and has not come down yet: one tick per piece. x is the centre. */
  inbound(c: Ctx, st: Stage, x: number, y: number, total: number, landed: number, a: number): void {
    if (total <= 0 || a <= 0) return; const s = st.tall ? 12 * st.p : Math.max(11, 13.5 * st.u), g = s * 0.95, left = total - landed; c.save(); c.globalAlpha *= a;
    const w = Math.max(text(c, left ? `${left} STILL FALLING` : 'ALL DELIVERED', x, y, s, { w: 600, track: 0.1, align: 'center', a: 0.92 }), g * total); st.take(x - w / 2 - 4, y - s, w + 8, s * 2.3);
    for (let i = 0; i < total; i++) { const px = x - ((total - 1) * g) / 2 + i * g, py = y + s * 0.75, q = s * 0.32, down = i < landed; c.beginPath(); c.moveTo(px, py - q); c.lineTo(px + q, py); c.lineTo(px, py + q); c.lineTo(px - q, py); c.closePath(); if (down) { c.fillStyle = GOLD; c.fill(); } else { c.strokeStyle = ICE; c.lineWidth = 1.4; c.stroke(); } } c.restore();
  }

  /** "3 days later": the only cut in the game. t 0..1 over the transfer. */
  cut(c: Ctx, st: Stage, t: number): void {
    if (t <= 0 || t >= 1) return; const a = smooth((t - 0.16) / 0.14) * (1 - smooth((t - 0.68) / 0.12)), z = st.tall ? 30 * st.p : 46 * Math.max(st.u, 0.62); if (a <= 0) return; c.save(); c.globalAlpha *= a;
    text(c, '3 days later', st.W / 2 + z * 0.06, st.H * 0.5, z, { w: 300, align: 'center', track: 0.12 }); text(c, 'The snacks ran out on day one.', st.W / 2, st.H * 0.5 + z * 0.95, Math.max(13, z * 0.36), { align: 'center', a: 0.7 * smooth((t - 0.32) / 0.1) }); c.restore();
  }
}
