/** Fuel, speed and height. The gauge does not count litres: it shows how far you will still get, with a tick where the place you are heading for lies. */
import { DIVE, ENTRY, GLOBE } from '../config.ts';
import type { HudFrame } from '../contracts.ts';
import type { SimView } from '../types.ts';
import { commas } from './format.ts';
import { GOLD, RED, clamp, lerp, text, type Ctx, type Stage } from './ink.ts';
import { slam, slamWidth } from './slam.ts';

/** Degrees the ship still falls round the Earth after the tank is dry: the pale start of the bar. */
const GLIDE = 50;
/** One degree along the ground, km. */
export const DEGREE_KM = 111.2;
/** Orbital speed, km/s, and what a full burn adds: just short of leaving for good. */
const ORBIT = 7.8, BURN = 3.2;
const globeKmh = (v: number) => (ORBIT + Math.max(-2, (v - GLOBE.SPEED) / (GLOBE.BURN_SPEED - GLOBE.SPEED)) * BURN) * 3600;
let last = ORBIT * 3600;
/** km/h that somebody with a stopwatch on the real Earth would measure. During the entry it runs down from orbital speed to that of a falling rocket. */
export function kmh(sim: SimView): number { const v = sim.rocket.speed; if (sim.globe) return (last = globeKmh(v)); if (sim.phase !== 'entry') return v * 3.6; const t = clamp(sim.phaseTime / ENTRY.DURATION); return Math.exp(lerp(Math.log(last), Math.log(Math.max(30, v * 3.6)), t)); }
/** Kilometres above the ground, as in the picture: during the entry the town below is still the whole Earth, and its metres are real ones times `scale`. From the position: in the tick of the change altKm still holds the kilometres of the globe, which times the scale made 234,124 of them. */
const above = (sim: SimView): number => (sim.phase === 'entry' ? ((Math.max(0, sim.rocket.pos[1]) / 1000) * sim.scale) / sim.layout.def.squeeze ** clamp(sim.phaseTime / DIVE.ENTRY_TIME) : sim.rocket.altKm);
const height = (km: number): [string, string] => (km >= 100 ? [commas(Math.round(km)), 'km'] : km >= 10 ? [km.toFixed(1), 'km'] : [commas(Math.max(0, Math.round((km * 1000) / 10) * 10)), 'm']);

export class Cockpit {
  /** Most degrees seen so far: the right end of the bar. */ private full = 120; private shown = 0; private hot = 0; /** Seconds it has been running out by itself. */ private lost = 0; private fuel = -1;
  reset(): void { this.full = 120; this.shown = this.hot = this.lost = 0; this.fuel = -1; }
  /** Fuel is disappearing without anybody burning it. */
  get leaking(): boolean { return this.lost > 0.4; }
  watch(f: HudFrame, dt: number): void {
    const { rocket: r, globe } = f.sim; if (globe) { this.full = Math.max(this.full, globe.range); this.shown = this.shown ? this.shown + (globe.range - this.shown) * Math.min(1, dt * 8) : globe.range; } this.hot += ((r.burning && !r.wrecked ? 1 : 0) - this.hot) * Math.min(1, dt * 9); this.lost = this.fuel >= 0 && r.fuel < this.fuel - 1e-6 && !r.burning && globe && !globe.falling ? this.lost + dt : 0; this.fuel = r.fuel;
  }

  /** One figure with its unit. Returns the width. */
  private figure(c: Ctx, st: Stage, n: string, unit: string, x: number, y: number, z: number, align: 'left' | 'right' = 'left'): number {
    const nw = slamWidth(n, { tabular: true }) * z, uz = Math.max(12, z * 0.42), uw = text(c, unit, 0, -99, uz), w = nw + z * 0.14 + uw, x0 = align === 'left' ? x : x - w; slam(c, st.dpr, n, x0, y, z, 'sign', { tabular: true }); text(c, unit, x0 + nw + z * 0.14, y, uz, { a: 0.95 }); return w;
  }
  /** Speed and height side by side, on the baseline y. Returns the width. */
  figures(c: Ctx, st: Stage, f: HudFrame, x: number, y: number, z: number, stacked = false): number {
    const v = kmh(f.sim), s = commas(Math.round(v / (v > 9999 ? 20 : 10)) * (v > 9999 ? 20 : 10)), [h, u] = height(above(f.sim)), w = this.figure(c, st, s, 'km/h', x, y, z); if (stacked) return Math.max(w, this.figure(c, st, h, `${u} up`, x, y + z * 1.02, z)); return w + z * 0.62 + this.figure(c, st, h, `${u} up`, x + w + z * 0.62, y, z);
  }

  /** The bar with its words underneath. (x, y) = its top left corner. */
  gauge(c: Ctx, st: Stage, f: HudFrame, x: number, y: number, w: number, h: number, words = true): void {
    const { rocket: r, globe: g, fuelMax } = f.sim, { now, dpr } = st, tanks = fuelMax || 1; if (!g) return; const full = this.full, at = (deg: number) => (clamp(deg / full) * w), fall = Math.min(GLIDE, this.shown), end = at(this.shown), low = r.fuel / tanks < 0.15, blink = now % 0.6 < 0.36, k = 0.21; c.save(); c.translate(x, y); c.transform(1, 0, -k, 1, k * h, 0);
    c.fillStyle = 'rgba(3,11,28,.78)'; c.fillRect(-3, -3, w + 6, h + 6); c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(0, 0, w, h); c.fillStyle = g.falling ? (blink ? RED : '#ff9c82') : 'rgba(255,255,255,.55)'; c.fillRect(0, 0, at(fall), h);
    if (end > at(fall)) { if (this.hot > 0.02) { /* glowing from its end, in five steps */ c.fillStyle = '#fff'; c.fillRect(at(fall), 0, end - at(fall), h); c.fillStyle = `rgba(255,122,28,${0.24 * this.hot})`; for (let i = 1; i < 6; i++) { const l = Math.min(end - at(fall), i * h * 0.9); c.fillRect(end - l, 0, l, h); } } else { c.fillStyle = low ? (blink ? RED : '#ffb7a4') : '#fff'; c.fillRect(at(fall), 0, end - at(fall), h); } if (this.hot > 0.02) { c.fillStyle = `rgba(255,150,40,${0.75 * this.hot})`; c.fillRect(end, -h * 0.22, h * (0.5 + 0.2 * Math.sin(now * 60)), h * 1.44); } }
    if (tanks > 1) { c.fillStyle = 'rgba(3,11,28,.8)'; for (let i = 1; i < tanks; i++) c.fillRect((w * i) / tanks - 1, 0, 2, h); }
    if (g.lock) { const q = at(g.lock.angle), ok = g.lock.reach; c.fillStyle = 'rgba(3,11,28,.85)'; c.fillRect(q - 3, -7, 6, h + 10); c.fillStyle = ok ? GOLD : RED; c.fillRect(q - 1.5, -6, 3, h + 8); c.beginPath(); c.moveTo(q - 6, -12); c.lineTo(q + 6, -12); c.lineTo(q, -4); c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(3,11,28,.7)'; c.stroke(); c.fill(); } c.restore(); st.take(x - 8, y - 16, w + 16, h + 40); if (!words) return;
    const z = Math.max(13, h * 1.04), ty = y + h + z * 1.22; slam(c, dpr, g.falling ? 'TANK EMPTY' : tanks > 1 ? `${r.fuel.toFixed(1)} TANKS` : 'FUEL', x, ty, z * 1.12, g.falling || low ? 'alarm' : 'sign', { weight: 700 }); text(c, this.words(), x + w, ty, z, { align: 'right' });
  }
  /** Away from the Earth no distance means anything: tanks, and what is left of them. */
  tank(c: Ctx, st: Stage, f: HudFrame, x: number, y: number, w: number, h: number): void {
    const { rocket: r, fuelMax } = f.sim, tanks = fuelMax || 1, v = clamp(r.fuel / tanks), low = tanks > 1 ? r.fuel < 0.6 : v < 0.15, dry = r.fuel <= 0, k = 0.21, blink = st.now % 0.6 < 0.36; c.save(); c.translate(x, y); c.transform(1, 0, -k, 1, k * h, 0); c.fillStyle = 'rgba(3,11,28,.78)'; c.fillRect(-3, -3, w + 6, h + 6); c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(0, 0, w, h); c.fillStyle = low ? (blink ? RED : '#ffb7a4') : '#fff'; c.fillRect(0, 0, w * v, h);
    if (this.hot > 0.02 && !dry) { c.fillStyle = `rgba(255,122,28,${0.24 * this.hot})`; for (let i = 1; i < 6; i++) { const l = Math.min(w * v, i * h * 0.9); c.fillRect(w * v - l, 0, l, h); } c.fillStyle = `rgba(255,150,40,${0.75 * this.hot})`; c.fillRect(w * v, -h * 0.22, h * (0.5 + 0.2 * Math.sin(st.now * 60)), h * 1.44); }
    c.fillStyle = 'rgba(3,11,28,.8)'; for (let i = 1; i < tanks; i++) c.fillRect((w * i) / tanks - 1, 0, 2, h); c.restore(); const z = Math.max(13, h * 1.04); slam(c, st.dpr, dry ? 'TANK EMPTY' : tanks > 1 ? `${r.fuel.toFixed(1)} TANKS` : 'FUEL', x, y + h + z * 1.22, z * 1.12, low ? 'alarm' : 'sign', { weight: 700 }); st.take(x - 8, y - 6, w + 16, h + z * 1.7 + 6);
  }
  /** How far that is, in the size of the real Earth. */
  words(): string { return `${commas(Math.round((this.shown * DEGREE_KM) / 100) * 100)} km left`; }
  /** Round the button under the right thumb. */
  arc(c: Ctx, st: Stage, f: HudFrame, x: number, y: number, r: number): void {
    const { rocket, fuelMax } = f.sim, v = clamp(rocket.fuel / (fuelMax || 1)), low = v < 0.15; c.lineWidth = 6; c.strokeStyle = 'rgba(3,11,28,.45)'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke(); c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,.3)'; c.stroke(); if (v > 0.004) { c.strokeStyle = low ? (st.now % 0.6 < 0.36 ? RED : '#ffb7a4') : this.hot > 0.4 ? '#ffb33a' : '#fff'; c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * v); c.stroke(); }
  }
}
