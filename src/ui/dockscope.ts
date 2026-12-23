/** The docking instrument. The only place in this game where nobody shouts. */
import { DOCK } from '../config.ts';
import type { SimView } from '../types.ts';
import { GOLD, ICE, RED, TAU, cased, clamp, easeOut, keycap, lerp, numeral, scrim, smooth, text, type Ctx, type Stage } from './ink.ts';

type Key = 'A' | 'D' | 'S' | '';
const TOP = -TAU / 4, /** Full deflection of the roll needle, and the rate it stands for (rad/s). */ SWEEP = 0.84, RATE = 1;

export class DockScope {
  private from = 1; private d = 0; private v = 0; private vMax = 1; private e = 0; private eMax = 1; private off = 0; private ox = 0; private oy = 0; private burning = false;
  private at = -9; private endAt = -9; private ok = false; private spin = 0; private cx = 0; private cy = 0; private tanks = 0;
  private line = ''; private key: Key = ''; private next = ''; private nextAt = 0;

  reset(): void { this.at = this.endAt = -9; this.spin = 0; this.line = ''; }
  start(now: number): void { this.at = now; this.endAt = -9; this.from = 0; this.cx = 0; this.line = ''; }
  end(now: number, ok: boolean): void { this.endAt = now; this.ok = ok; }
  /** 0..1: how much of the screen this instrument is asking for. */
  presence(now: number): number { return this.at < 0 ? 0 : clamp((now - this.at) / 0.4) * (this.endAt < 0 ? 1 : 1 - clamp((now - this.endAt - (this.ok ? 1.5 : 0.3)) / 0.5)); }

  draw(c: Ctx, st: Stage, sim: SimView, o: { touch: boolean; coach: boolean }): void {
    const { now, dt } = st, D = sim.dock, live = this.endAt < 0;
    if (D && live) {
      this.from ||= D.distance; this.d = D.distance; this.v = D.closing; this.vMax = D.closingMax; this.e = D.rollError; this.eMax = D.rollMax; this.off = D.offAxis; this.burning = sim.rocket.burning;
      const s = sim.layout.satellites.find((q) => q.ring); if (s) { this.ox = sim.rocket.pos[0] - s.x; this.oy = sim.rocket.pos[1] - s.y; }
    } else if (this.at >= 0 && live && sim.phase !== 'docking') this.endAt = now - 9; // left without a word (replay scrubbing)
    const pres = this.presence(now); if (pres <= 0) return;
    const R0 = st.tall ? 116 * st.p : clamp(st.H * 0.235, 82, 320), k = R0 / 170, R = R0 * lerp(1.4, 1, easeOut((now - this.at) / 0.7)), s = Math.max(12.5, 17 * k); this.aim(st, sim, dt); const { cx, cy } = this;
    c.save(); c.globalAlpha *= pres; c.lineCap = 'butt'; scrim(c, cx, cy, R0 * 1.9, 0.34);
    if (live) { this.bezel(c, R, k); this.roll(c, R, k, s); this.range(c, st, R, k, s); this.speed(c, st, R, k, s); this.port(c, R, k); this.wheel(c, R, k, dt); this.advise(c, st, R0, s, o); } else this.outcome(c, st, R0, k, now - this.endAt);
    c.restore();
  }
  /** Sit on the docking port as long as that leaves room for the numbers. */
  private aim(st: Stage, sim: SimView, dt: number): void {
    const { W, H } = st, s = sim.layout.satellites.find((q) => q.ring), home = st.tall ? H * 0.4 : H * 0.455; let x = W / 2, y = home;
    if (s?.ring && this.endAt < 0 && st.project(s.x, s.y, s.z + s.ring.port)) { x = clamp(st.x, W * (st.tall ? 0.48 : 0.38), W * (st.tall ? 0.52 : 0.62)); y = clamp(st.y, H * (st.small ? 0.42 : 0.36), H * (st.tall ? 0.46 : 0.5)); }
    const f = this.cx ? Math.min(1, dt * 5) : 1; this.cx += (x - this.cx) * f; this.cy += (y - this.cy) * f;
  }
  private bezel(c: Ctx, R: number, k: number): void {
    const { cx, cy } = this; c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.stroke(); c.beginPath();
    for (let i = 0; i < 72; i++) { const a = (i * TAU) / 72, l = (i % 6 ? 4 : 9) * k, x = Math.cos(a), y = Math.sin(a); c.moveTo(cx + x * R, cy + y * R); c.lineTo(cx + x * (R - l), cy + y * (R - l)); } c.stroke();
  }
  /** How the ring ship turns as seen from the cockpit. Four arcs that grow into a closed circle as the roll rates match. */
  private wheel(c: Ctx, R: number, k: number, dt: number): void {
    const { cx, cy } = this, e = Math.abs(this.e), good = e <= this.eMax, near = smooth(1 - (e - this.eMax * 0.7) / 0.75), half = lerp(0.2, TAU / 8, near) + 0.004, r = R * 0.82; this.spin += this.e * dt;
    c.beginPath(); for (let q = 0; q < 4; q++) { const a = this.spin + (q * TAU) / 4; c.moveTo(cx + Math.cos(a - half) * r, cy + Math.sin(a - half) * r); c.arc(cx, cy, r, a - half, a + half); }
    cased(c, good ? ICE : '#fff', 3.2 * k); c.beginPath();
    for (let q = 0; q < 4; q++) { const a = this.spin + (q * TAU) / 4, x = Math.cos(a), y = Math.sin(a); c.moveTo(cx + x * r, cy + y * r); c.lineTo(cx + x * r * 0.86, cy + y * r * 0.86); } cased(c, good ? ICE : '#fff', 1.6 * k);
    if (good) { c.globalAlpha *= 0.3; c.strokeStyle = ICE; c.lineWidth = 11 * k; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke(); c.globalAlpha /= 0.3; }
  }
  /** Needle on the top of the bezel: push towards it and it comes home. */
  private roll(c: Ctx, R: number, k: number, s: number): void {
    const { cx, cy } = this, good = Math.abs(this.e) <= this.eMax, w = (this.eMax / RATE) * SWEEP, a = TOP + clamp(this.e / RATE, -1, 1) * SWEEP, r = R * 1.055, late = !good && this.d < 22;
    c.lineWidth = 1.2; c.strokeStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.arc(cx, cy, r, TOP - SWEEP, TOP + SWEEP); c.stroke(); c.lineWidth = 3.4 * k; c.strokeStyle = ICE; c.beginPath(); c.arc(cx, cy, r, TOP - w, TOP + w); c.stroke();
    c.beginPath(); for (const q of [-w, w]) { const x = Math.cos(TOP + q), y = Math.sin(TOP + q); c.moveTo(cx + x * (r - 5 * k), cy + y * (r - 5 * k)); c.lineTo(cx + x * (r + 6 * k), cy + y * (r + 6 * k)); } c.lineWidth = 1.5; c.stroke();
    const x = Math.cos(a), y = Math.sin(a), n = 11 * k, r1 = r + 4 * k; c.fillStyle = good ? ICE : late ? RED : '#fff'; c.strokeStyle = 'rgba(4,8,18,.6)'; c.lineWidth = 2; c.beginPath(); c.moveTo(cx + x * r1, cy + y * r1); c.lineTo(cx + x * (r1 + n) - y * n * 0.6, cy + y * (r1 + n) + x * n * 0.6); c.lineTo(cx + x * (r1 + n) + y * n * 0.6, cy + y * (r1 + n) - x * n * 0.6); c.closePath(); c.stroke(); c.fill();
    const deg = Math.round(this.e * 57.3), ty = cy - R * 1.2; scrim(c, cx, ty - s * 0.8, s * 5, 0.52, 0.62); numeral(c, `${deg > 0 ? '+' : deg < 0 ? '−' : ''}${Math.abs(deg)}°/s`, cx, ty, s * 1.35, 'center', good ? ICE : '#fff'); text(c, 'ROLL', cx, ty - s * 1.4, s * 0.74, { w: 600, track: 0.2, align: 'center', a: 0.7 });
  }
  private side(c: Ctx, st: Stage, R: number, s: number, dir: 1 | -1, name: string, val: string, unit: string, sub: string, color: string): void {
    const { cx, cy } = this, x = cx + dir * R * 1.16, al = dir > 0 ? 'left' as const : 'right' as const, n = st.tall ? s * 1.9 : s * 2.4; if (!st.tall) scrim(c, x + dir * s * 3.4, cy, s * 7.4, 0.58, 0.62); text(c, name, x, cy - n * 0.72, s * 0.74, { w: 600, track: st.tall ? 0.08 : 0.2, align: al, a: 0.7 });
    if (st.tall) { numeral(c, val, x, cy + n * 0.36, n, al, color); text(c, unit, x, cy + n * 0.36 + s * 1.2, s * 0.85, { align: al, a: 0.8 }); if (sub) text(c, sub, x, cy + n * 0.36 + s * 2.35, s * 0.8, { align: al, a: 0.7 }); return; }
    const w = dir > 0 ? numeral(c, val, x, cy + n * 0.36, n, 'left', color) : text(c, unit, x, cy + n * 0.36, s, { align: 'right', a: 0.8 }); if (dir > 0) text(c, unit, x + w + s * 0.35, cy + n * 0.36, s, { a: 0.8 }); else numeral(c, val, x - w - s * 0.35, cy + n * 0.36, n, 'right', color);
    if (sub) text(c, sub, x, cy + n * 0.36 + s * 1.35, s * 0.85, { align: al, a: 0.72 });
  }
  private range(c: Ctx, st: Stage, R: number, k: number, s: number): void {
    const { cx, cy } = this, h = 0.62, a0 = Math.PI - h, f = clamp(this.d / Math.max(1, this.from)), r = R * 1.055; c.lineWidth = 1.2; c.strokeStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.arc(cx, cy, r, a0, a0 + 2 * h); c.stroke();
    c.lineWidth = 3.4 * k; c.strokeStyle = '#fff'; c.beginPath(); c.arc(cx, cy, r, a0, a0 + 2 * h * Math.sqrt(f)); c.stroke(); this.side(c, st, R, s, -1, 'DISTANCE', this.d < 100 ? this.d.toFixed(1) : this.d.toFixed(0), 'm', this.d > 0.5 ? `${st.tall ? '' : 'contact '}in ${(this.d / Math.max(1, this.v)).toFixed(0)} s` : '', '#fff');
  }
  /** Limit exactly at three o'clock; below it is fine. */
  private speed(c: Ctx, st: Stage, R: number, k: number, s: number): void {
    const { cx, cy } = this, h = 0.62, r = R * 1.055, good = this.v <= this.vMax, a = h - clamp(this.v / (2 * this.vMax)) * 2 * h, late = !good && this.d < 22, col = good ? ICE : late ? RED : '#fff';
    c.lineWidth = 1.2; c.strokeStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.arc(cx, cy, r, -h, h); c.stroke(); c.lineWidth = 3.4 * k; c.strokeStyle = ICE; c.beginPath(); c.arc(cx, cy, r, 0, h - (DOCK.CLOSING_MIN / (2 * this.vMax)) * 2 * h); c.stroke();
    c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx + r - 5 * k, cy); c.lineTo(cx + r + 6 * k, cy); c.stroke();
    const x = Math.cos(a), y = Math.sin(a), n = 11 * k, r1 = r - 4 * k; c.fillStyle = col; c.strokeStyle = 'rgba(4,8,18,.6)'; c.lineWidth = 2; c.beginPath(); c.moveTo(cx + x * r1, cy + y * r1); c.lineTo(cx + x * (r1 - n) - y * n * 0.6, cy + y * (r1 - n) + x * n * 0.6); c.lineTo(cx + x * (r1 - n) + y * n * 0.6, cy + y * (r1 - n) - x * n * 0.6); c.closePath(); c.stroke(); c.fill();
    this.side(c, st, R, s, 1, 'CLOSING', this.v.toFixed(this.v < 100 ? 1 : 0), 'm/s', `limit ${this.vMax}`, col);
  }
  /** Port in the middle, our nose as a cross, and a circle that shrinks onto the port as the metres run out. */
  private port(c: Ctx, R: number, k: number): void {
    const { cx, cy } = this, r = R * 0.1, good = this.off < 1.5, f = clamp(this.d / Math.max(DOCK.HOLD, 1)), q = Math.min(1, (R * 0.62) / Math.max(1e-6, Math.hypot(this.ox, this.oy) * (R * 0.6 / DOCK.OFF_AXIS))) * (R * 0.6 / DOCK.OFF_AXIS), x = cx + this.ox * q, y = cy - this.oy * q;
    c.beginPath(); c.arc(cx, cy, r, 0, TAU); cased(c, ICE, 1.6); c.globalAlpha *= 0.55; c.beginPath(); c.arc(cx, cy, lerp(r, R * 0.68, Math.sqrt(f)), 0, TAU); cased(c, '#fff', 1); c.globalAlpha /= 0.55;
    const n = 15 * k, g = 4 * k; c.beginPath(); for (let i = 0; i < 4; i++) { const a = (i * TAU) / 4, u = Math.cos(a), v = Math.sin(a); c.moveTo(x + u * g, y + v * g); c.lineTo(x + u * (g + n), y + v * (g + n)); } cased(c, good ? ICE : GOLD, 1.8);
  }
  /** One dry line. The worst problem goes first. */
  private advise(c: Ctx, st: Stage, R: number, s: number, o: { touch: boolean; coach: boolean }): void {
    const slow = this.v <= this.vMax, still = Math.abs(this.e) <= this.eMax; let t: string, key: Key = '';
    if (this.burning) t = 'That is the main engine. Please let go.'; else if (this.v > DOCK.CLOSING + 3) t = 'Braking. Hands off the paintwork.';
    else if (!still && (slow || this.d > 26)) { t = `Roll ${this.e > 0 ? 'right' : 'left'} until it holds still`; key = this.e > 0 ? 'D' : 'A'; } else if (!slow) { t = this.d < 26 ? 'Slower. Much slower.' : 'Now slow down'; key = 'S'; }
    else t = this.d < 14 ? 'Touch nothing.' : 'Hold that.';
    if (t !== this.next) { this.next = t; this.nextAt = st.now; } if (!this.line || st.now - this.nextAt > 0.16) { this.line = t; this.key = key; }
    const y = this.cy + R * 1.2 + s * 1.75, z = s * 1.25, cap = z * 1.6, hint = this.key && o.coach, tw = text(c, this.line, 0, -99, z), w = tw + (hint ? cap * 1.35 : 0); let x = this.cx - w / 2; scrim(c, this.cx, y - z * 0.34, w * 0.72 + z * 2, 0.6, 0.2);
    if (hint) { if (o.touch) { const r = cap * 0.5, dx = this.key === 'D' ? 1 : this.key === 'A' ? -1 : 0, dy = this.key === 'S' ? 1 : 0, b = 0.3 + 0.25 * Math.sin(st.now * 6); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.4; c.beginPath(); c.arc(x + r, y - z * 0.34, r, 0, TAU); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x + r + dx * r * b, y - z * 0.34 + dy * r * b, r * 0.42, 0, TAU); c.fill(); } else keycap(c, this.key, x, y - z * 0.34 - cap / 2, cap, cap, false); x += cap * 1.35; }
    text(c, this.line, x, y, z);
  }
  private outcome(c: Ctx, st: Stage, R: number, k: number, t: number): void {
    const { cx, cy } = this;
    if (!this.ok) { const u = easeOut(t / 0.8), v = clamp(1 - t / 0.75); c.globalAlpha *= v; for (let q = 0; q < 4; q++) { const a = this.spin + (q * TAU) / 4; c.save(); c.translate(cx + Math.cos(a) * u * R * 1.5, cy + Math.sin(a) * u * R * 1.5); c.rotate((q % 2 ? 1.7 : -1.3) * u); c.beginPath(); c.arc(0, 0, R * 0.82, a - 0.5, a + 0.5); cased(c, RED, 3.4 * k); c.restore(); } return; }
    const u = easeOut(t / 0.55), r = lerp(R * 0.82, R * 0.1, u); c.save(); c.globalAlpha *= 1 - smooth((t - 0.7) / 0.6); c.beginPath(); c.arc(cx, cy, r, 0, TAU); cased(c, ICE, lerp(3.2, 2, u) * k); c.beginPath(); c.arc(cx, cy, R * (0.1 + 1.5 * easeOut(t / 1.1)), 0, TAU); c.globalAlpha *= clamp(1 - t / 1.1) * 0.8; c.strokeStyle = ICE; c.lineWidth = 1.5; c.stroke(); c.restore();
    const a = smooth((t - 0.12) / 0.25), z = Math.min(52 * k * (st.tall ? 0.9 : 1), 60 * st.p), y = cy + R * 0.62, track = lerp(0.62, 0.34, easeOut((t - 0.1) / 0.9)), w = text(c, 'CONTACT', cx + track * z * 0.5, y, z, { w: 300, track, align: 'center', a }), ln = R * 0.7 * easeOut((t - 0.2) / 0.5);
    c.globalAlpha *= a; c.fillStyle = 'rgba(255,255,255,.75)'; if (!st.tall) { c.fillRect(cx - w / 2 - 18 * k - ln, y - z * 0.34, ln, 1.2); c.fillRect(cx + w / 2 + 18 * k, y - z * 0.34, ln, 1.2); }
    text(c, `${this.tanks} tanks aboard. None of them yours.`, cx, y + z * 0.75, Math.max(13, 18 * k), { align: 'center', a: smooth((t - 0.45) / 0.3) * 0.9 });
  }
  /** What the captured ship carries, for the caption under CONTACT. */
  loaded(tanks: number): void { this.tanks = Math.round(tanks); }
}
