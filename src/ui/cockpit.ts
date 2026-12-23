/** Fuel, speed and height. The gauge does not count litres: it shows how far you will still get, with a tick where the place you are heading for lies. */
import type { HudFrame } from '../contracts.ts';
import { shownHeight, shownSpeed } from '../descent.ts';
import type { GlobeView } from '../types.ts';
import { commas } from './format.ts';
import { GOLD, RED, clamp, lerp, text, type Ctx, type Stage } from './ink.ts';
import { slam, slamWidth } from './slam.ts';

/** Degrees the ship still falls round the Earth after the tank is dry: the pale start of the bar. */
const GLIDE = 50;
/** One degree along the ground, km. */
export const DEGREE_KM = 111.2;
const height = (m: number): [string, string] => (m >= 99_950 ? [commas(Math.round(m / 1000)), 'km'] : m >= 9_995 ? [(m / 1000).toFixed(1), 'km'] : [commas(Math.max(0, Math.round(m / 10) * 10)), 'm']), speed = (v: number): string => { const step = v > 9999 ? 20 : 10; return commas(Math.round(v / step) * step); };

export class Cockpit {
  /** Most degrees seen so far: the right end of the bar. */ private full = 120; private shown = 0; private hot = 0; /** Seconds it has been running out by itself. */ private lost = 0; private fuel = -1;
  reset(): void { this.full = 120; this.shown = this.hot = this.lost = 0; this.fuel = -1; }
  /** Fuel is disappearing without anybody burning it. */
  get leaking(): boolean { return this.lost > 0.4; }
  watch(f: HudFrame, dt: number): void {
    const { rocket: r, globe } = f.sim; if (globe) { this.full = Math.max(this.full, globe.range); this.shown = this.shown ? this.shown + (globe.range - this.shown) * Math.min(1, dt * 8) : globe.range; } this.hot += ((r.burning && !r.wrecked ? 1 : 0) - this.hot) * Math.min(1, dt * 9); this.lost = this.fuel >= 0 && r.fuel < this.fuel - 1e-6 && !r.burning && globe && !globe.falling ? this.lost + dt : 0; this.fuel = r.fuel;
  }

  /** One figure with its unit. Returns the width. */
  private figure(c: Ctx, st: Stage, n: string, unit: string, x: number, y: number, z: number): number {
    const nw = slamWidth(n, { tabular: true }) * z, uz = Math.max(12, z * 0.42); slam(c, st.dpr, n, x, y, z, 'sign', { tabular: true }); return nw + z * 0.14 + text(c, unit, x + nw + z * 0.14, y, uz, { a: 0.95 });
  }
  /** Speed and height on the baseline y, side by side or one above the other. The height keeps its place, however few digits the speed has left. Returns the width. */
  figures(c: Ctx, st: Stage, f: HudFrame, x: number, y: number, z: number, stacked = false): number {
    const [h, u] = height(shownHeight(f.sim)), w = this.figure(c, st, speed(shownSpeed(f.sim)), 'km/h', x, y, z); if (stacked) return Math.max(w, this.figure(c, st, h, `${u} up`, x, y + z * 1.02, z));
    const x2 = x + (slamWidth('88,888', { tabular: true }) + 0.76) * z + text(c, 'km/h', 0, -99, Math.max(12, z * 0.42)); return x2 - x + this.figure(c, st, h, `${u} up`, x2, y, z);
  }

  /**
   * The bar with its words underneath, (x, y) = its top left corner. Round the Earth (g) its length is the way that is left, pale as far as the ship would fall by itself, with a tick where the place ahead lies;
   * in a dive and on the Moon distance means nothing any more, and it is what is left in the tank. k: how far it has come from the one to the other.
   */
  gauge(c: Ctx, st: Stage, f: HudFrame, x: number, y: number, w: number, h: number, g: GlobeView | null = null, k = 1): void {
    const { rocket: r, fuelMax } = f.sim, { now, dpr } = st, tanks = fuelMax || 1; if (!g) k = 1; const far = 1 - k, full = this.full, at = (deg: number) => clamp(deg / full) * w, share = clamp(r.fuel / tanks), dry = k < 0.5 ? !!g?.falling : r.fuel <= 0, low = tanks > 1 && k >= 0.5 ? r.fuel < 0.6 : share < 0.15, blink = now % 0.6 < 0.36, slant = 0.21, end = lerp(at(this.shown), share * w, k), pale = Math.min(end, at(Math.min(GLIDE, this.shown)) * far);
    c.save(); c.translate(x, y); c.transform(1, 0, -slant, 1, slant * h, 0); c.fillStyle = 'rgba(3,11,28,.78)'; c.fillRect(-3, -3, w + 6, h + 6); c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(0, 0, w, h); if (pale > 0.5) { c.fillStyle = dry ? (blink ? RED : '#ff9c82') : 'rgba(255,255,255,.55)'; c.fillRect(0, 0, pale, h); }
    if (end > pale && !dry) { const hot = this.hot > 0.02; c.fillStyle = hot ? '#fff' : low ? (blink ? RED : '#ffb7a4') : '#fff'; c.fillRect(pale, 0, end - pale, h); if (hot) { /* glowing from its end, in five steps */ c.fillStyle = `rgba(255,122,28,${0.24 * this.hot})`; for (let i = 1; i < 6; i++) { const l = Math.min(end - pale, i * h * 0.9); c.fillRect(end - l, 0, l, h); } c.fillStyle = `rgba(255,150,40,${0.75 * this.hot})`; c.fillRect(end, -h * 0.22, h * (0.5 + 0.2 * Math.sin(now * 60)), h * 1.44); } }
    if (tanks > 1) { c.fillStyle = 'rgba(3,11,28,.8)'; for (let i = 1; i < tanks; i++) c.fillRect((w * i) / tanks - 1, 0, 2, h); }
    if (g?.lock && far > 0.01) { const q = at(g.lock.angle), ok = g.lock.reach, was = c.globalAlpha; c.globalAlpha = was * far; c.fillStyle = 'rgba(3,11,28,.85)'; c.fillRect(q - 3, -7, 6, h + 10); c.fillStyle = ok ? GOLD : RED; c.fillRect(q - 1.5, -6, 3, h + 8); c.beginPath(); c.moveTo(q - 6, -12); c.lineTo(q + 6, -12); c.lineTo(q, -4); c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(3,11,28,.7)'; c.stroke(); c.fill(); c.globalAlpha = was; } c.restore(); st.take(x - 8, y - 16, w + 16, h + 40);
    const z = Math.max(13, h * 1.04), ty = y + h + z * 1.22; slam(c, dpr, dry ? 'TANK EMPTY' : tanks > 1 ? `${r.fuel.toFixed(1)} TANKS` : 'FUEL', x, ty, z * 1.12, dry || low ? 'alarm' : 'sign', { weight: 700 }); if (far > 0.01) text(c, this.words(), x + w, ty, z, { align: 'right', a: far });
  }
  /** How far that is, in the size of the real Earth. */
  words(): string { return `${commas(Math.round((this.shown * DEGREE_KM) / 100) * 100)} km left`; }
  /** Round the button under the right thumb. */
  arc(c: Ctx, st: Stage, f: HudFrame, x: number, y: number, r: number): void {
    const { rocket, fuelMax } = f.sim, v = clamp(rocket.fuel / (fuelMax || 1)), low = v < 0.15; c.lineWidth = 6; c.strokeStyle = 'rgba(3,11,28,.45)'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke(); c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,.3)'; c.stroke(); if (v > 0.004) { c.strokeStyle = low ? (st.now % 0.6 < 0.36 ? RED : '#ffb7a4') : this.hot > 0.4 ? '#ffb33a' : '#fff'; c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * v); c.stroke(); }
  }
}
