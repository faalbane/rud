/**
 * The little globe: the same Earth as in the picture, seen from further away. The ship is always in the middle and flies up, so what lies to the right on
 * it lies to the right of the nose. Land is solid, the far side shows through like glass. The ring is as far as the fuel and the fall will take you.
 */
import type { GlobeView, SpaceLayout, Vec3 } from '../types.ts';
import { cross3, dot3, unit3 } from '../sim/globe.ts';
import { ATLAS } from './atlas.ts';
import { coast } from './coast.ts';
import { PAINT } from './fonts.ts';
import { GOLD, ICE, RED, TAU, clamp, type Ctx } from './ink.ts';
import { prefs } from './prefs.ts';

const RAD = Math.PI / 180, ball = (lat: number, lon: number): Vec3 => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];
/** Every place as a point on the unit ball. */
export const SPOTS: readonly { n: number; at: Vec3 }[] = ATLAS.map((a) => ({ n: a.n, at: ball(a.lat, a.lon) }));
/** The track: a point per degree flown, this many at most. */
const TRACK = 160;
const METAL = ['', '#d08a4e', '#cfd8e3', GOLD] as const;
/** The sea, painted once. */
let water: HTMLCanvasElement | null = null;
function sea(): HTMLCanvasElement {
  if (water) return water; const s = 384, r = s / 2; water = document.createElement('canvas'); water.width = water.height = s; const c = water.getContext('2d', PAINT)!, g = c.createRadialGradient(r * 0.65, r * 0.6, r * 0.1, r, r, r); g.addColorStop(0, 'rgba(44,92,148,.92)'); g.addColorStop(1, 'rgba(9,30,64,.92)'); c.fillStyle = g; c.beginPath(); c.arc(r, r, r, 0, TAU); c.fill(); return water;
}

export class WorldMap {
  /** Smoothed axes of the picture in ball space: right, up (= ahead), out (= the ship's zenith). */
  private X: Vec3 = [1, 0, 0]; private Y: Vec3 = [0, 1, 0]; private Z: Vec3 = [0, 0, 1]; private fresh = true;
  private track: Vec3[] = []; private range = 0;
  reset(): void { this.track.length = 0; this.fresh = true; this.range = 0; }

  follow(g: GlobeView, dt: number): void {
    const k = this.fresh ? 1 : Math.min(1, dt * 5), z = unit3(g.up), a = this.Y, y0: Vec3 = [a[0] + (g.ahead[0] - a[0]) * k, a[1] + (g.ahead[1] - a[1]) * k, a[2] + (g.ahead[2] - a[2]) * k], d = dot3(y0, z), y = unit3([y0[0] - z[0] * d, y0[1] - z[1] * d, y0[2] - z[2] * d]);
    this.Z = z; this.Y = y; this.X = cross3(y, z); this.range = this.fresh ? g.range : this.range + (g.range - this.range) * Math.min(1, dt * 6); this.fresh = false;
    const last = this.track[this.track.length - 1]; if (!last || dot3(last, z) < 0.99985) { this.track.push(z); if (this.track.length > TRACK) this.track.shift(); }
  }

  /** (x, y) is the middle, r the radius in CSS pixels, a the opacity. */
  draw(c: Ctx, g: GlobeView, space: SpaceLayout | undefined, ring: Vec3 | null, x: number, y: number, r: number, a: number): void {
    if (a <= 0.01) return; const { X, Y, Z } = this, big = r > 60; c.save(); c.globalAlpha *= a; c.translate(x, y); c.lineJoin = 'round';
    // Sea, with the light from above left as on every printed globe, and an edge that holds against cloud and against black sky.
    c.beginPath(); c.arc(0, 0, r + 1.5, 0, TAU); c.fillStyle = 'rgba(3,11,28,.42)'; c.fill(); c.drawImage(sea(), -r, -r, r * 2, r * 2);
    this.land(c, r, -1, 'rgba(160,196,232,.16)'); this.land(c, r, 1, 'rgba(238,242,236,.94)');
    // What is still possible.
    const deg = clamp(this.range, 0, 179.5), rr = r * Math.sin(deg * RAD); if (deg > 1) { c.beginPath(); c.arc(0, 0, Math.max(3, rr), 0, TAU); c.lineWidth = big ? 4 : 3.2; c.strokeStyle = 'rgba(3,11,28,.5)'; c.stroke(); c.lineWidth = big ? 2 : 1.6; c.strokeStyle = g.falling ? RED : deg < 40 ? '#ff8a5c' : '#7fe0ff'; c.stroke(); }
    this.path(c, r);
    const P = (v: Vec3) => { this.px = dot3(v, X) * r; this.py = -dot3(v, Y) * r; return dot3(v, Z); };
    if (g.lock) { const s = SPOTS.find((q) => q.n === g.lock!.place); if (s && P(s.at) > 0) { c.beginPath(); c.moveTo(0, 0); c.lineTo(this.px, this.py); c.strokeStyle = GOLD; c.lineWidth = 1.6; c.stroke(); } }
    for (const s of SPOTS) { const d = P(s.at), on = g.lock?.place === s.n, medal = prefs.medal(s.n), q = (on ? 5.2 : 3.6) * (big ? 1 : 0.82); c.beginPath(); c.arc(this.px, this.py, d > 0 ? q : q * 0.72, 0, TAU); if (d > 0) { c.fillStyle = on ? GOLD : '#ff4f2b'; c.strokeStyle = medal ? METAL[medal] : '#fff'; c.lineWidth = medal ? 2.2 : 1.4; c.fill(); c.stroke(); } else { c.strokeStyle = 'rgba(255,255,255,.62)'; c.lineWidth = 1.2; c.stroke(); } }
    if (ring) { const d = P(unit3(ring)); c.save(); c.globalAlpha *= d > 0 ? 1 : 0.5; c.beginPath(); c.arc(this.px, this.py, big ? 4.4 : 3.4, 0, TAU); c.lineWidth = 2.4; c.strokeStyle = ICE; c.stroke(); c.restore(); }
    if (space && big) { const d = dot3(space.moon, Z), l = Math.hypot(dot3(space.moon, X), dot3(space.moon, Y)) || 1, mx = (dot3(space.moon, X) / l) * (r + 9), my = (-dot3(space.moon, Y) / l) * (r + 9); c.beginPath(); c.arc(mx, my, 4, 0, TAU); c.fillStyle = d > -0.4 ? '#eceae2' : 'rgba(236,234,226,.5)'; c.fill(); c.strokeStyle = 'rgba(3,11,28,.6)'; c.lineWidth = 1.2; c.stroke(); } // out there, in that direction
    const nx = X[1], ny = Y[1], nl = Math.hypot(nx, ny); if (big && nl > 0.12) { c.save(); c.translate((nx / nl) * (r + 1), (-ny / nl) * (r + 1)); c.rotate(Math.atan2(nx, ny)); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -5.5); c.lineTo(4, 2.5); c.lineTo(-4, 2.5); c.fill(); c.restore(); } // north
    const s = big ? 1 : 0.8; c.beginPath(); c.moveTo(0, -9 * s); c.lineTo(6 * s, 7 * s); c.lineTo(0, 3.6 * s); c.lineTo(-6 * s, 7 * s); c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(3,11,28,.85)'; c.stroke(); c.fillStyle = '#fff'; c.fill(); // you
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.lineWidth = 1.3; c.strokeStyle = 'rgba(255,255,255,.82)'; c.stroke(); c.restore();
  }
  private px = 0; private py = 0;

  /** One hemisphere: points beyond its edge are pushed out to the edge, which closes every continent along the rim. */
  private land(c: Ctx, r: number, side: 1 | -1, color: string): void {
    const { X, Y, Z } = this, { p, rings } = coast(); c.beginPath(); let k = 0;
    for (const n of rings) {
      let seen = false; for (let i = 0; i < n && !seen; i++) { const j = (k + i) * 3; seen = (p[j] * Z[0] + p[j + 1] * Z[1] + p[j + 2] * Z[2]) * side > 0; }
      if (seen) { for (let i = 0; i < n; i++) { const j = (k + i) * 3, a = p[j], b = p[j + 1], d = p[j + 2]; let x = a * X[0] + b * X[1] + d * X[2], y = a * Y[0] + b * Y[1] + d * Y[2]; if ((a * Z[0] + b * Z[1] + d * Z[2]) * side < 0) { const l = Math.hypot(x, y) || 1; x /= l; y /= l; } if (i) c.lineTo(x * r, -y * r); else c.moveTo(x * r, -y * r); } c.closePath(); } k += n;
    }
    c.fillStyle = color; c.fill();
  }
  private path(c: Ctx, r: number): void {
    const { X, Y, Z, track } = this; c.beginPath(); let on = false; for (const v of track) { if (dot3(v, Z) < 0.02) { on = false; continue; } const x = dot3(v, X) * r, y = -dot3(v, Y) * r; if (on) c.lineTo(x, y); else c.moveTo(x, y); on = true; }
    if (on) c.lineTo(0, 0); c.strokeStyle = '#ff9a3d'; c.lineWidth = 2; c.stroke();
  }
}
