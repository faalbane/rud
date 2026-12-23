/** What the crash costs: the total, how far it is to the next medal, the multiplier, the crashbreaker that wreckage winds up, and the last five seconds. */
import type { HudFrame } from '../contracts.ts';
import type { SimEvent, SimView } from '../types.ts';
import { MEDALS, goalShare, money, moneyWords, multiplierText, nextGoal } from './format.ts';
import { CALM, GOLD, clamp, easeOut, keycap, lerp, smooth, text, type Ctx, type Stage } from './ink.ts';
import { slam, slamWidth } from './slam.ts';

const METAL = ['', '#e39a5c', '#dfe7f0', GOLD] as const;

export class Tally {
  /** Where the amount stands while things are breaking: messages keep clear of it. */
  readonly box = { x0: 0, x1: 0, y1: 0 };
  /** The amount as it rolls. */
  shown = 0; private lastSum = 0; private bump = 0; private flash = 0; private mult = 1; private multAt = -9; /** The medal on display. Won with the hit itself it waits until one can look, like its fanfare (audio/engine.ts). */ private medal = 0; private medalAt = -9; private hitAt = -9; private digit = 0; private digitAt = -9; private count = 0; private countAt = -9; private fill = 0; private readyAt = -9; private boomAt = -9;
  reset(): void { this.shown = this.lastSum = this.bump = this.flash = this.medal = this.digit = this.count = this.fill = 0; this.mult = 1; this.multAt = this.medalAt = this.hitAt = this.digitAt = this.countAt = this.readyAt = this.boomAt = -9; }
  on(e: SimEvent, now: number): void { if (e.t === 'boomReady') this.readyAt = now; else if (e.t === 'boom') { this.boomAt = now; this.flash = 1; } else if (e.t === 'impact') { this.flash = 1; this.hitAt = now; } }
  watch(sim: SimView, dt: number, now: number): void {
    const sum = sim.total || sim.damage; if (sum > this.lastSum) { this.bump = Math.min(1, this.bump + clamp((sum - this.lastSum) / 3e7, 0.1, 1)); this.lastSum = sum; } if (sim.multiplier !== this.mult) { this.mult = sim.multiplier; this.multAt = now; }
    this.shown += (sum - this.shown) * Math.min(1, dt * 7.5); if (Math.abs(sum - this.shown) < Math.max(1, sum * 4e-4)) this.shown = sum; this.bump *= Math.exp(-dt * 9); this.flash *= Math.exp(-dt * 7);
    if (sim.medal > this.medal && now >= Math.max(this.hitAt + 1.1, this.medalAt + 0.9)) { this.medal = sim.medal; this.medalAt = now; } if (sim.boomIn !== this.count) { this.count = sim.boomIn; this.countAt = now; } const full = sim.boomIn < 0 ? 0 : sim.boomOf ? 1 - sim.boomIn / sim.boomOf : 1; this.fill += (full - this.fill) * Math.min(1, dt * (full < this.fill ? 4 : 11));
  }

  /** The goals as three notches on a line that fills. (x, y) = left end. */
  bar(c: Ctx, st: Stage, x: number, y: number, w: number, h: number, value: number, medals: readonly number[]): void {
    c.fillStyle = 'rgba(3,11,28,.5)'; c.fillRect(x - 2, y - 2, w + 4, h + 4); c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(x, y, w, h); const tier = medals.filter((m) => value >= m).length; c.fillStyle = tier ? METAL[tier] : '#fff'; c.fillRect(x, y, w * goalShare(value, medals), h);
    medals.forEach((m, i) => { const px = x + w * goalShare(m, medals), got = value >= m, r = h * (got ? 1.25 : 1.05) * (got && this.medal === i + 1 ? 1 + 0.9 * (1 - easeOut((st.now - this.medalAt) / 0.5)) : 1); c.beginPath(); c.arc(px, y + h / 2, r + 2, 0, 7); c.fillStyle = 'rgba(3,11,28,.75)'; c.fill(); c.beginPath(); c.arc(px, y + h / 2, r, 0, 7); c.fillStyle = got ? METAL[i + 1] : 'rgba(9,24,48,.9)'; c.fill(); c.lineWidth = 1.8; c.strokeStyle = got ? '#fff' : METAL[i + 1]; c.stroke(); });
  }
  /** "$120 M TO SILVER", or what there is to say with gold in hand. */
  private distance(value: number, medals: readonly number[]): [string, string] { const g = nextGoal(value, medals); return g ? [moneyWords(g.missing).toUpperCase(), ` TO ${MEDALS[g.tier].toUpperCase()}`] : ['GOLD', '. KEEP GOING']; }

  /** While things are breaking. Upper left, centred under the notch of a phone, or on the right where a replay has its name on the left. top: where it may begin. Returns the y below. */
  running(c: Ctx, st: Stage, f: HudFrame, a: number, side: 'left' | 'center' | 'right', top: number): number {
    const { sim } = f, { W, dpr, q, now, tall } = st, value = this.shown, str = money(value), mult = this.mult !== 1, medals = f.sim.layout.def?.medals, room = side === 'center' ? W - st.ml - st.mr : W * 0.48, mz = 0.6, em = slamWidth(str, { tabular: true }) + (mult ? 0.16 + slamWidth(multiplierText(this.mult)) * mz : 0), z = Math.min(tall ? 11.5 * q : 11 * q, room / em) * (1 + this.bump * 0.07), w = em * z, x = side === 'center' ? W / 2 - w / 2 : side === 'left' ? st.ml : W - st.mr - w, y = top + 0.75 * z; if (a <= 0.01) return y; const B = this.box; B.x0 = x; B.x1 = x + w; B.y1 = top + (0.95 * z) / (1 + this.bump * 0.07); // without the bump, or the message would hop along
    c.save(); c.globalAlpha *= a; slam(c, dpr, str, x, y, z, 'gold', { tabular: true }); if (this.flash > 0.02) slam(c, dpr, str, x, y, z, 'glint', { tabular: true, alpha: Math.min(1, this.flash * 1.1) }); if (mult) slam(c, dpr, multiplierText(this.mult), x + (slamWidth(str, { tabular: true }) + 0.16) * z, y, z * mz * (1 + 0.8 * (1 - easeOut((now - this.multAt) / 0.3))), this.mult < 1 ? 'red' : 'white');
    let y1 = y + z * 0.24; if (medals && medals[2] > 0 && sim.place > 0 && sim.place < 240) { const mid = side === 'center', bw = mid ? Math.min(room, 74 * q) * 0.8 : Math.max(210, 38 * q), bx = mid ? W / 2 - bw / 2 : side === 'left' ? x + 3 : W - st.mr - bw - 6, h = Math.max(6, q * 0.85); this.bar(c, st, bx, y1, bw, h, value, medals); const t = Math.max(14.5, 2.7 * q), won = now - this.medalAt; y1 += h;
      if (won < 1.4) { const big = Math.max(26, 5.4 * q) * (1 + 0.7 * (1 - easeOut(won / 0.2))), word = MEDALS[this.medal].toUpperCase(), ww = slamWidth(word) * big; y1 += Math.max(26, 5.4 * q) * 0.98; c.save(); c.globalAlpha *= Math.min(1, won * 16) * (1 - smooth((won - 1.15) / 0.25)); slam(c, dpr, word, mid ? W / 2 - ww / 2 : side === 'left' ? bx : W - st.mr - ww, y1, big, this.medal === 3 ? 'gold' : this.medal === 2 ? 'white' : 'bronze'); c.restore(); } // out of its point on the line, and out of the way again
      else { const [n, to] = this.distance(value, medals), nw = slamWidth(n, { weight: 900 }) * t, tw = slamWidth(to, { weight: 700 }) * t, tx = mid ? W / 2 - (nw + tw) / 2 : side === 'left' ? bx : W - st.mr - nw - tw; y1 += t * 1.22; slam(c, dpr, n, tx, y1, t, 'cash'); slam(c, dpr, to, tx + nw, y1, t, 'sign', { weight: 700 }); } y1 += t * 0.3; }
    c.restore(); if (side === 'left') st.take(0, 0, x + w + z * 0.3, y1 + 6); else st.take(x - z * 0.2, top - 6, W, y1 - top + 12); return y1;
  }

  /** The end: the same line, large, where the eye is, while the tour counts it all up again. t = seconds since it began, floor = how far down it may go. */
  final(c: Ctx, st: Stage, f: HudFrame, value: number, sum: number, t: number, floor: number): void {
    const { W, H, dpr, q, tall } = st, medals = f.sim.layout.def?.medals ?? [0, 0, 0], inn = easeOut(t / 0.3), str = money(value), counted = value >= sum * 0.9995, maxW = W - st.ml - st.mr, z = Math.min(tall ? 17 * q : 16 * q, (maxW * 0.96) / slamWidth(money(sum), { tabular: true })), goal = medals[2] > 0 && f.sim.place < 240, y = floor - (goal ? 11.5 : 4) * q - (f.clip && tall ? 7 * q : 0);
    c.save(); c.globalAlpha *= inn; const w = slamWidth(str, { tabular: true }) * z; slam(c, dpr, str, W / 2 - w / 2, y + (1 - inn) * q * 5, z * (1 + 0.05 * this.bump), 'gold', { tabular: true });
    if (goal) { const bw = Math.min(maxW * 0.9, 88 * q), h = Math.max(7, q * 0.95), t2 = Math.max(18, 4.2 * q); this.bar(c, st, W / 2 - bw / 2, y + z * 0.17, bw, h, value, medals); if (counted) { const [n, to] = this.distance(sum, medals), full = slamWidth(n) + slamWidth(to, { weight: 700 }), s = Math.min(t2, maxW / full), x = W / 2 - (full * s) / 2, by = y + z * 0.17 + h + s * 1.2; slam(c, dpr, n, x, by, s, 'cash'); slam(c, dpr, to, x + slamWidth(n) * s, by, s, 'sign', { weight: 700 }); } }
    c.restore(); st.take(W / 2 - Math.max(w, 60 * q) / 2, y - z, Math.max(w, 60 * q), H - y + z);
  }

  /** The strip at the lower left: how much more has to break, then the one button. */
  strip(c: Ctx, st: Stage, f: HudFrame, a: number, floor: number, stuck: boolean, held: boolean): void {
    const { sim } = f, { W, q, dpr, now } = st, ready = sim.boomReady || sim.boomIn === 0, gone = sim.boomIn < 0 && !ready, since = now - this.boomAt, own = !f.clip && !f.replay; if (a <= 0.01 || (gone && since > 0.6)) return;
    const h = Math.max(30, 6 * q), k = 0.21, z = Math.max(17, 3.9 * q), w = Math.max(clamp(W * 0.37, 250, 82 * q), k * h + z * (1.2 + slamWidth('CRASHBREAKER IN', { weight: 700 }) + 1.5 * slamWidth('8'.repeat(Math.max(2, `${sim.boomIn}`.length)), { tabular: true }))), key = ready && own ? h * 2.5 : 0, x = st.ml + key, y = floor - h, pop = ready ? 1 + 0.035 * Math.sin(now * 10) + 0.25 * (1 - easeOut((now - this.readyAt) / 0.25)) : 1; c.save(); c.globalAlpha *= a * (gone ? 1 - clamp(since / 0.5) : 1);
    if (ready && own) { /* a key is of use to whoever sits at it, not in a film */ const dim = stuck ? now % 0.4 < 0.2 : true; keycap(c, 'SPACE', st.ml, y, h * 2.3, h, dim && held && !stuck, dim); if (stuck) text(c, 'Let go, then press', st.ml, y - h * 0.32, Math.max(14, 2.2 * q)); }
    c.translate(x + w / 2, y + h / 2); c.scale(pop, pop); c.translate(-w / 2, -h / 2); const word = 'CRASHBREAKER', n = ready ? '' : String(Math.max(0, sim.boomIn)), v = ready ? 1 : clamp(this.fill), body = () => { c.beginPath(); c.moveTo(k * h, 0); c.lineTo(w + k * h, 0); c.lineTo(w, h); c.lineTo(0, h); c.closePath(); };
    body(); c.fillStyle = 'rgba(3,11,28,.55)'; c.fill(); c.lineWidth = 1.6; c.strokeStyle = 'rgba(255,255,255,.75)'; c.stroke(); const words = (style: 'sign' | 'ink') => { const by = h * 0.5 + z * 0.35; if (ready) slam(c, dpr, word, w / 2 + (k * h) / 2, by + z * 0.06, z * 1.18, style, { align: 'center' }); else { const all = `${word} IN`; slam(c, dpr, all, k * h + z * 0.4, by, z, style, { weight: 700 }); slam(c, dpr, n, w - z * 0.35, h * 0.5 + z * 0.52, z * 1.5 * (1 + 0.3 * (1 - easeOut((now - this.countAt) / 0.18))), style, { align: 'right', tabular: true }); } };
    words('sign'); c.save(); body(); c.clip(); c.beginPath(); c.moveTo(-1, -1); c.lineTo(w * v + k * h, -1); c.lineTo(w * v, h + 1); c.lineTo(-1, h + 1); c.closePath(); c.clip(); c.fillStyle = ready && !CALM && now % 0.34 < 0.12 ? '#fff3c4' : GOLD; c.fillRect(-1, -1, w + k * h + 2, h + 2); words('ink'); c.restore(); c.restore(); st.take(0, y - (stuck && ready ? h : 8), x + w * 1.04, h * 2 + st.mb);
  }

  /** Five, four, three. */
  seconds(c: Ctx, st: Stage, sim: SimView, y: number): void {
    const n = sim.crashLeft, on = n > 0 && n <= 5, d = on ? Math.ceil(n) : 0; if (d !== this.digit) { this.digit = d; this.digitAt = st.now; } if (!on) return; const { W, q, dpr, now, tall } = st, age = now - this.digitAt, z = Math.max(52, (tall ? 13 : 13.5) * q), s = z * lerp(1.7, 1, easeOut(age / 0.16)); c.save(); c.globalAlpha *= Math.min(1, age * 16) * (1 - 0.35 * smooth((age - 0.55) / 0.4)); slam(c, dpr, String(d), W / 2, y, s, d <= 2 ? 'red' : 'white', { align: 'center' }); c.restore(); st.take(W / 2 - z * 0.5, y - z, z, z * 1.1);
  }
}
