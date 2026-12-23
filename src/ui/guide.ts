/** Where to go in orbit, for people who have not been there: how to meet the ring ship, and what can be done with it afterwards. Quiet, and gone once it is known. */
import { DOCK, ORBIT, ROCKET } from '../config.ts';
import type { HudFrame } from '../contracts.ts';
import { GOLD, ICE, TAU, cased, clamp, corners, easeOut, keycap, lerp, scrim, smooth, text, type Ctx, type Stage } from './ink.ts';
import { pad } from './input.ts';
import { prefs } from './prefs.ts';

/** Runs with the full sentence under the marker. After that the marker alone, until the first docking. */
const LESSONS = 4;
/** The way out of orbit: upper right corner of the corridor, engine on before LAST metres and kept on for 1.5 s. Same numbers as space() in src/sim/flight.ts. */
export const EXIT = { X: ORBIT.HALF_W * 0.68, Y: ORBIT.HALF_H * 0.62, LAST: 6900 };
const far = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(0, Math.round(m / 10) * 10)} m`);

export class Guide {
  /** What this player still needs, decided once per run. */
  private ringMode: 'full' | 'mark' | 'off' | '' = ''; private moonKnown = false; private counted = false;
  private a = 0; private good = 0; private exitAt = -1; private missedAt = -1; private mx = 0; private my = 0; private push = 0;

  reset(): void { this.ringMode = ''; this.counted = false; this.a = this.good = this.push = 0; this.exitAt = this.missedAt = -1; }
  /** Once per frame, before anything is drawn. live: a person is flying this, it is not a film. */
  watch(f: HudFrame, live: boolean): void {
    const { sim } = f, s = prefs.school; if (!this.ringMode) { this.ringMode = !live || s.docked ? 'off' : s.shown < LESSONS ? 'full' : 'mark'; this.moonKnown = !live || s.left; }
    if (!live) return; if (sim.docked && !s.docked) prefs.learn({ docked: true }); if (sim.phase === 'lunar' && !s.left) prefs.learn({ left: true });
  }
  /** True while the ring ship has its own sign, so nobody else needs to label it. */
  get ring(): boolean { return this.ringMode === 'full' || this.ringMode === 'mark'; }

  /** The docking port, where you will pass it, and the one thing to do about the difference. */
  approach(c: Ctx, st: Stage, f: HudFrame): void {
    const { sim } = f, s = sim.layout.satellites.find((q) => q.ring); if (!s?.ring || sim.docked || sim.satelliteHit[s.id] || !this.ring) return;
    const { pos: p, vel: v } = sim.rocket, port = s.z + s.ring.port, gap = p[2] - ROCKET.LENGTH / 2 - port, on = gap > 60 && gap < 2400; this.a += ((on ? 1 : 0) - this.a) * Math.min(1, st.dt * 7); if (this.a < 0.02 || !st.project(s.x, s.y, port)) return;
    if (!this.counted && gap < 700) { this.counted = true; prefs.learn({ shown: prefs.school.shown + 1 }); }
    const { W, H, tall, small, u, p: q } = st, full = this.ringMode === 'full', x = st.x, y = st.y, k = (H * f.camera.projectionMatrix.elements[5] * 0.5) / st.d, r = Math.max(small || tall ? 9 : 12, DOCK.OFF_AXIS * k), rim = Math.max(r + 6, (s.ring.R + s.ring.tube) * k);
    if (x < -40 || x > W + 40 || y < -40 || y > H + 40) return;
    const t = gap / Math.max(200, -v[2]), dx = p[0] + v[0] * t * 0.35 - s.x, dy = p[1] + v[1] * t * 0.35 - s.y, off = Math.hypot(p[0] - s.x, p[1] - s.y), burning = sim.rocket.burning, lined = off < DOCK.OFF_AXIS && Math.hypot(v[0], v[1]) < DOCK.DRIFT, good = lined && !burning; this.good += ((good ? 1 : 0) - this.good) * Math.min(1, st.dt * 12);
    c.save(); c.globalAlpha *= this.a;
    c.beginPath(); for (let i = 0; i < 4; i++) { const b = (i * TAU) / 4 + TAU / 8, h = lerp(0.42, TAU / 8, this.good) + 0.004; c.moveTo(x + Math.cos(b - h) * r, y + Math.sin(b - h) * r); c.arc(x, y, r, b - h, b + h); } cased(c, ICE, full ? 2.6 : 1.6); // closes when you may let go
    if (full && !good) { const w = (st.now * 0.7) % 1, a0 = c.globalAlpha; c.globalAlpha = a0 * (1 - w) ** 1.5 * 0.9; c.beginPath(); c.arc(x, y, r + (rim + 10 - r) * easeOut(w) + 14 * w, 0, TAU); cased(c, ICE, 1.6); c.globalAlpha = a0; }
    if (off > DOCK.OFF_AXIS * 0.6) { // the nose, at the distance of the port, and the way over
      const nx = clamp(x + dx * k, 12, W - 12), ny = clamp(y - dy * k, 12, H - 12), l = Math.hypot(x - nx, y - ny), ux = (x - nx) / (l || 1), uy = (y - ny) / (l || 1), z = small ? 7 : 10; c.beginPath(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(nx + a * z * 0.35, ny + b * z * 0.35); c.lineTo(nx + a * z, ny + b * z); } cased(c, '#fff', 1.8);
      const from = z * 1.5, to = l - r - 5; if (to > from + 8) this.chevrons(c, st, nx + ux * from, ny + uy * from, nx + ux * to, ny + uy * to, small ? 4.5 : 6, '#fff');
    }
    const z = tall ? 18 * q : Math.max(small ? 14.5 : 14, (full ? 24 : 21) * u), m = z * 0.74, name = s.label.replace(/ \(.*/, '').toUpperCase(), sub = `docking port, ${far(gap)}`, line = burning ? 'Let go of the engine.' : good ? 'Lined up. Touch nothing.' : 'Line up with the hub. Let go of the engine.', wn = Math.max(text(c, name, 0, -99, z, { w: 600, track: 0.05 }), text(c, sub, 0, -99, m), full ? text(c, line, 0, -99, m) : 0), h = z * (full ? 3.6 : 2.4);
    let lx = x + rim + 14, al: CanvasTextAlign = 'left', ly = clamp(y - z * 0.4, st.mt + z * 5, H - st.mb - h); if (tall) { lx = clamp(x, wn / 2 + 12, W - wn / 2 - 12); al = 'center'; ly = Math.max(st.mt + z * 5, y - rim - z * (full ? 3.2 : 1.7)); } else if (lx + wn > W - 8) { lx = x - rim - 14; al = 'right'; } const bx = al === 'left' ? lx : al === 'right' ? lx - wn : lx - wn / 2;
    scrim(c, bx + wn / 2, ly + h * 0.25, wn * 0.75, 0.42, 0.42); text(c, name, lx, ly, z, { w: 600, track: 0.05, align: al }); text(c, sub, lx, ly + z * 1.15, m, { align: al, a: 0.9, color: ICE }); st.take(bx - 6, ly - z, wn + 12, h); st.take(x - rim, y - rim, rim * 2, rim * 2);
    const warn = burning ? GOLD : good ? ICE : '#fff'; if (full) text(c, line, lx, ly + z * 2.3, m, { align: al, color: warn });
    c.restore();
  }

  /** Little arrows walking from here to there. */
  private chevrons(c: Ctx, st: Stage, x0: number, y0: number, x1: number, y1: number, s: number, color: string): void {
    const l = Math.hypot(x1 - x0, y1 - y0), n = Math.min(9, Math.floor(l / (s * 3))), ux = (x1 - x0) / l, uy = (y1 - y0) / l, a0 = c.globalAlpha; if (n < 1) return;
    for (let i = 0; i < n; i++) { const t = ((i + ((st.now * 1.6) % 1)) / n) * l, x = x0 + ux * t, y = y0 + uy * t; c.globalAlpha = a0 * 0.95 * Math.sin((t / l) * Math.PI) ** 0.6; c.beginPath(); c.moveTo(x - ux * s * 0.6 - uy * s, y - uy * s * 0.6 + ux * s); c.lineTo(x + ux * s * 0.6, y + uy * s * 0.6); c.lineTo(x - ux * s * 0.6 + uy * s, y - uy * s * 0.6 - ux * s); cased(c, color, 1.9); }
    c.globalAlpha = a0;
  }
  /** Where the Moon hangs in the orbit view: see src/render/space/moondisc.ts. Returns its radius in px, or 0 if it is out of sight. */
  private moon(st: Stage, f: HudFrame, tli: number): number {
    const m = f.camera.matrixWorld.elements, P = f.camera.projectionMatrix.elements, asp = P[5] / P[0], az = Math.min(0.46, Math.atan(Math.tan((29 * Math.PI) / 180) * asp) * 0.6), el = 0.235, D = 1e5;
    if (!st.project(m[12] + Math.sin(az) * Math.cos(el) * D, m[13] + Math.sin(el) * D, m[14] - Math.cos(az) * Math.cos(el) * D)) return 0;
    const r = (0.046 + 0.03 * smooth(tli)) * Math.min(1, 0.55 + 0.35 * asp) * st.H * 0.5 * P[5], pd = Math.max(r * 1.4, 26); this.mx = clamp(st.x, st.ml + pd, st.W - st.mr - pd); this.my = clamp(st.y, st.mt + pd + (st.tall ? 90 * st.p : 0), st.H * 0.5); return r;
  }
  /** A borrowed ship with ten tanks: two ways to go from here. In films only the progress ring, once somebody is actually leaving. */
  exits(c: Ctx, st: Stage, f: HudFrame, live: boolean): void {
    const { sim } = f, { W, H, u, p: q, tall, small, now } = st, tli = sim.tli ?? 0, r = sim.rocket, s = -r.pos[2]; if (!sim.docked || sim.phase !== 'orbit') { this.exitAt = -1; return; } if (this.exitAt < 0) this.exitAt = now;
    const moonR = this.moon(st, f, tli); if (!moonR) return; const slide = (d: number, v: number, top: number) => (d > 0 ? d / top + 0.385 * (1 - v / top) : 0), left = EXIT.LAST - s - r.speed * Math.max(slide(EXIT.X - r.pos[0], r.vel[0], 68), slide(EXIT.Y - r.pos[1], r.vel[1], 53)) /* the way into the corner takes time too */, missed = left < 0 && tli < 0.02; if (missed && this.missedAt < 0) this.missedAt = now; else if (!missed) this.missedAt = -1;
    const teach = live && !this.moonKnown, a = easeOut((now - this.exitAt - 0.05) / 0.2) * (missed ? 1 - smooth((now - this.missedAt - 1.6) / 0.5) : 1), show = teach || tli > 0.03 ? a : a * 0.75; if (show <= 0.01 || (!live && tli < 0.03)) return;
    const high = r.pos[1] > EXIT.Y, wide = r.pos[0] > EXIT.X, there = high && wide, leaving = there && r.burning && tli > 0.02; this.push += ((leaving ? 1 : 0) - this.push) * Math.min(1, st.dt * 10);
    const x = this.mx, y = this.my, R = small ? Math.max(moonR * 1.15, 18) : Math.max(moonR * 1.55, tall ? 26 * q : 40 * u), col = there ? GOLD : ICE; c.save(); c.globalAlpha *= show;
    if (missed) c.globalAlpha *= 0.7; c.beginPath(); corners(c, x, y, R * lerp(1.22, 1, easeOut((now - this.exitAt - 0.35) / 0.5)), R * 0.36); cased(c, missed ? 'rgba(255,255,255,.6)' : col, 2); if (tli > 0.01) { c.beginPath(); c.arc(x, y, R * 0.94, -TAU / 4, -TAU / 4 + TAU * clamp(tli)); cased(c, GOLD, small ? 3 : 4 * u + 0.6); }
    // the sign: beside the Moon where there is room, over it on a tall screen (and clear of the quit button under the radar), before it on a small one
    const z = tall ? 19 * q : Math.max(15, 25 * u), left0 = tall || small, al: CanvasTextAlign = left0 ? 'right' : 'left', lx = tall ? W - st.mr - (f.touch ? 54 : 0) : small ? x - R - 12 : x + R + 14, cap = Math.max(20, z * 1.05), keys = teach && !missed && !leaving;
    const say = missed ? 'That was the exit. The city, then.' : leaving ? `Leaving Earth orbit.${live ? ' Hold it.' : ''}` : there ? 'Now hold the engine.' : 'Steer up and right, then burn.', line = teach || missed || leaving, km = `384,400 km${left > 0 && tli < 0.02 ? `. Last exit in ${far(left)}` : ''}`; let m = Math.max(12.5, z * 0.68);
    const wide0 = Math.max(text(c, km, 0, -99, m), line ? text(c, say, 0, -99, m) : 0), room = left0 ? lx - 10 : W - st.mr * 0.6 - lx; if (wide0 > room) m = Math.max(11.5, (m * room) / wide0); const wn = Math.max(text(c, 'THE MOON', 0, -99, z, { w: 600, track: 0.08 }), Math.min(wide0, room)), tallH = m * (missed ? 0 : 1.45) + (line ? m * 1.45 : 0) + (keys ? cap * 1.55 : 0);
    let ly = tall ? y - R - tallH - m * 0.9 : small ? y - z * 0.2 : y - z * 0.55; const top = ly - z; scrim(c, left0 ? lx - wn / 2 : lx + wn / 2, ly + z * 0.7, wn * 0.85, 0.5, 0.5);
    text(c, 'THE MOON', lx, ly, z, { w: 600, track: 0.08, align: al }); ly += m * 1.4; if (!missed) { text(c, km, lx, ly, m, { align: al, a: 0.85, color: ICE }); ly += m * 1.45; }
    if (line) { text(c, say, lx, ly, m, { align: al, color: there && !missed ? GOLD : '#fff' }); ly += m * 0.7; }
    if (keys) { // which ones, lit when they are the ones to press
      const g = cap * 0.16, up = prefs.invert && !f.touch ? 'S' : 'W', blink = 0.5 + 0.5 * Math.sin(now * 8), cr = cap * 0.62; let kx = lx; const wAll = f.touch ? cr * 2 + m * 0.7 + text(c, 'hold BURN', 0, -99, m) : cap * 4.7 + g * 3; if (al === 'right') kx -= wAll;
      if (f.touch) { const cx = kx + cr, cy = ly + cr + 1, d = cr * (there ? 0 : 0.35 + 0.2 * blink); c.beginPath(); c.arc(cx, cy, cr, 0, TAU); cased(c, '#fff', 1.4); c.beginPath(); c.arc(cx + d * 0.72, cy - d * 0.72, cr * 0.42, 0, TAU); c.fillStyle = '#fff'; c.fill(); text(c, 'hold BURN', cx + cr + m * 0.7, cy + m * 0.36, m, { color: there ? GOLD : '#fff' }); ly = cy + cr; }
      else { keycap(c, up, kx, ly, cap, cap, up === 'W' ? pad.keys.up : pad.keys.down, !high && blink > 0.5); keycap(c, 'D', kx + cap + g, ly, cap, cap, pad.keys.right, !wide && blink > 0.5); keycap(c, 'Space', kx + (cap + g) * 2 + g, ly, cap * 2.7, cap, pad.burn, there && blink > 0.5); ly += cap; }
    }
    st.take(left0 ? lx - wn - 6 : lx - 6, top, wn + 12, ly - top + 6); st.take(x - R, y - R, R * 2, R * 2);
    if (keys && !there && !small && st.project(r.pos[0], r.pos[1], r.pos[2] - 900)) { const sx = st.x, sy = st.y, l = Math.hypot(x - sx, y - sy), ux = (x - sx) / l, uy = (y - sy) / l, g0 = Math.min(l * 0.3, 90 * Math.max(u, 0.6)); this.chevrons(c, st, sx + ux * g0, sy + uy * g0, x - ux * R * 1.45, y - uy * R * 1.45, tall ? 7 : 11 * u, col); } // small screens have the little stick for this
    c.restore();
    if (teach && tli < 0.02) { // the other way needs no pilot
      const b = (missed ? 1 : 1 - this.push) * easeOut((now - this.exitAt - 0.9) / 0.4), cx = W / 2, cy = H * (tall ? 0.63 : small ? 0.8 : 0.84), sub = missed ? 'It is on the way down. It always was.' : 'Or do nothing. It is on the way down.', w = text(c, sub, 0, -99, m); if (b > 0.01) { c.save(); c.globalAlpha *= b; scrim(c, cx, cy + m * 0.3, w * 0.8, 0.5, 0.26); text(c, 'THE CITY', cx, cy, z, { w: 600, track: 0.08, align: 'center' }); text(c, sub, cx, cy + m * 1.35, m, { align: 'center', a: 0.92 }); const yy = cy + m * 2.3 + (st.now % 1.2) * 4, e = small ? 6 : 8; c.beginPath(); c.moveTo(cx - e, yy); c.lineTo(cx, yy + e * 0.7); c.lineTo(cx + e, yy); cased(c, '#fff', 1.8); st.take(cx - w / 2 - 6, cy - z, w + 12, z + m * 3.4); c.restore(); }
    }
  }
}
