/** Marks pinned to things in the world: where you are about to land, what is worth landing on, what is coming down behind you. */
import type { HudFrame } from '../contracts.ts';
import { satelliteAt } from '../sim/orbital.ts';
import { visitorAt } from '../sim/visitors.ts';
import type { CityLayout, PickupDef, SatelliteDef, Vec3, VisitorDef, Zone } from '../types.ts';
import { COND } from './fonts.ts';
import { moneyShort } from './format.ts';
import { GOLD, ICE, RED, TAU, cased, clamp, corners, easeOut, text, type Ctx, type Stage } from './ink.ts';
import { drawIcon, type Radar } from './radar.ts';

/** "Power Core (do not touch)" reads better on two lines. */
const split = (s: string): [string, string] => { const i = s.indexOf(' ('); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 2, -1)]; };
/** What the tracker thinks it is looking at. Changes its mind every time the thing moves. */
const GUESSES = ['BIRD', 'SWAMP GAS', 'LENS FLARE', 'KITE', 'VENUS', 'SMUDGE', 'BALLOON', 'PLANE, SORT OF', 'NOTHING'];
interface Ahead { x: number; y: number; z: number; r: number; name: string; price: string; small: string; color: string; }

export class Markers {
  readonly impact: Vec3 = [0, 0, 0]; ok = false; target: Zone | null = null;
  private targetAt = 0; private eta = 0; private at: Vec3 = [0, 0, 0]; private widths = new Map<string, number>();
  constructor(private st: Stage, private radar: Radar) {}
  private seen: VisitorDef | null = null; private bx = 0; private by = 0;
  reset(): void { this.seen = null; this.ok = false; this.target = null; this.targetAt = this.eta = 0; }

  /** The flight path swings onto the nose within a fraction of a second, so aim along the nose, not the velocity. */
  predict(f: HudFrame): void {
    const { pos: p, vel: v, quat: q } = f.sim.rocket, sp = Math.hypot(v[0], v[1], v[2]), I = this.impact, t = this.at; this.ok = false; if (sp < 5) return;
    const dx = -2 * (q[0] * q[2] + q[3] * q[1]), dy = 2 * (q[3] * q[0] - q[1] * q[2]), dz = 2 * (q[0] * q[0] + q[1] * q[1]) - 1; let s = 0;
    for (let i = 0; i < 900 && s < 6000; i++) {
      const y = p[1] + dy * s, h = this.radar.height(p[0] + dx * s, p[2] + dz * s);
      if (y <= Math.max(h, 0)) { this.ok = true; break; }
      s += y > 280 ? Math.max(8, dy < 0 ? (y - 270) / -dy : 60) : 6;
    }
    if (!this.ok) return;
    const k = this.eta > 0 ? 0.4 : 1; this.eta = s / sp; t[0] = p[0] + dx * s; t[1] = Math.max(0, p[1] + dy * s); t[2] = p[2] + dz * s; for (let i = 0; i < 3; i++) I[i] += (t[i] - I[i]) * k;
    let best: Zone | null = null, bd = Infinity; for (const z of f.sim.layout.zones) { const d = Math.hypot(z.x - t[0], z.z - t[2]) - z.r; if (d < bd) { bd = d; best = z; } }
    if (bd > 30) best = null; if (best !== this.target) { this.target = best; this.targetAt = this.st.now; }
  }
  private ring(c: Ctx, rad: number, a0: number, a1: number): void { const { st, impact: I } = this; let on = false; for (let i = 0; i <= 20; i++) { const t = a0 + ((a1 - a0) * i) / 20; if (st.project(I[0] + Math.cos(t) * rad, I[1] + 1.5, I[2] + Math.sin(t) * rad)) { if (on) c.lineTo(st.x, st.y); else c.moveTo(st.x, st.y); on = true; } } }
  /** Ground reticle, with what you are about to ruin spelled out next to it. heat 0..1: how unreasonable the speed is. */
  reticle(c: Ctx, f: HudFrame, a: number, heat: number): void {
    const { st, impact: I, target } = this, { now, W } = st; if (!this.ok || a <= 0) return;
    const cam = f.camera.matrixWorld.elements, r = Math.max(20, Math.hypot(cam[12] - I[0], cam[13] - I[1], cam[14] - I[2]) * 0.026), y = I[1] + 1.5, col = heat > 0.02 ? `rgb(255,${Math.round(177 - 100 * heat)},${Math.round(43 - 13 * heat)})` : '#ffb12b';
    c.save(); c.globalAlpha *= a; c.lineCap = 'butt'; c.beginPath(); const spin = now * (0.7 + heat * 3);
    for (let q = 0; q < 4; q++) this.ring(c, r, spin + (q * TAU) / 4 + 0.16, spin + ((q + 1) * TAU) / 4 - 0.16);
    for (let q = 0; q < 4; q++) { const t = (q * TAU) / 4; if (st.project(I[0] + Math.cos(t) * r * 0.55, y, I[2] + Math.sin(t) * r * 0.55)) { c.moveTo(st.x, st.y); st.project(I[0] + Math.cos(t) * r * 0.12, y, I[2] + Math.sin(t) * r * 0.12); c.lineTo(st.x, st.y); } }
    cased(c, col, st.small ? 1.6 : 2.2, 'rgba(10,6,2,.6)');
    if (st.project(I[0], y, I[2])) {
      const s = Math.max(12, 14 * st.u), px = st.x, py = st.y; st.project(I[0], y, I[2] + r); const by = Math.max(st.y, py) + s * 1.7; text(c, `IMPACT  ${this.eta.toFixed(1)} s`, px, by, s * 1.05, { w: 600, align: 'center', track: 0.06, color: '#ffcf6b' }); st.take(px - s * 4, py - s * 2.4, s * 8, by - py + s * 2.8);
      if (target) {
        const nm = s * 1.5, b = by - py - s * 0.6, q = easeOut((now - this.targetAt) / 0.2), lead = s * 1.6, wide = Math.max(this.width(c, target.name, nm), target.hint.length * s * 0.5) + 8, right = px + b + lead + wide < W, dir = right ? 1 : -1, x1 = px + dir * (b + lead), y1 = py - s * 1.5, al = right ? 'left' as const : 'right' as const;
        c.strokeStyle = GOLD; c.lineWidth = 1.5; c.beginPath(); c.moveTo(px + dir * b * 0.8, py - b * 0.35); c.lineTo(x1, y1); c.lineTo(x1 + dir * wide * q, y1); c.stroke();
        text(c, target.name, x1 + dir * 4, y1 - s * 0.45, nm, { w: 600, track: 0.05, align: al, color: '#ffd766', a: q }); text(c, target.hint, x1 + dir * 4, y1 + s * 1.15, s * 0.98, { align: al, a: q * 0.95 }); st.take(right ? x1 : x1 - wide, y1 - s * 2, wide, s * 3.6);
      } }
    c.restore();
  }
  private width(c: Ctx, s: string, size: number): number { let w = this.widths.get(s); if (!w) { c.font = `600 100px ${COND}`; w = c.measureText(s).width / 100; this.widths.set(s, w); } return w * size * 1.08; }

  zones(c: Ctx, f: HudFrame, a: number): void {
    const { st, impact: I } = this, { W, H, u, small } = st; if (a <= 0) return;
    const p = f.sim.rocket.pos, name = Math.max(12.5, 17 * u) * (st.tall ? st.p : 1), order = f.sim.layout.zones.filter((z) => z !== this.target).map((z) => ({ z, s: z.heat * 1.2 - (this.ok ? Math.hypot(z.x - I[0], z.z - I[2]) / 420 : 0) })).sort((q, r) => r.s - q.s); let n = 0;
    for (const { z, s } of order) {
      if (n >= (small ? 3 : 4) || s < -0.4) break;
      if (!st.project(z.x, Math.min(110, this.radar.height(z.x, z.z)) * 0.5 + 12, z.z)) continue;
      const x = st.x, y = st.y, b = clamp((z.r * 0.8 * H) / st.d, small ? 11 : 14, small ? 40 : 64), d = Math.hypot(p[0] - z.x, p[1], p[2] - z.z); if (x < 20 || x > W - 20 || y < 20 || y > H - 30) continue;
      const tw = this.width(c, z.name, name), left = x + b + 8 + tw > W - 8, lx = left ? x - b - 8 - tw : x + b + 8, hgt = name * 2.1; if (!st.free(lx - 4, y - b, tw + 8, hgt) || !st.free(x - b, y - b, b * 2, b * 2)) continue;
      st.take(lx - 6, y - b - 2, tw + 12, hgt + 4); st.take(x - b, y - b, b * 2, b * 2); n++;
      c.save(); c.globalAlpha *= a * 0.8; c.beginPath(); corners(c, x, y, b, b * 0.34); cased(c, '#fff', 1.3);
      if (b > 19) { c.fillStyle = c.strokeStyle = '#fff'; drawIcon(c, z.icon, x, y, small ? 6 : 8 * Math.max(1, u)); }
      text(c, z.name, lx, y - b + name * 0.86, name, { w: 600, track: 0.05 }); text(c, d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`, lx, y - b + name * 1.85, name * 0.8, { a: 0.8 });
      c.restore();
    }
  }

  /** Something is out there and the tracker cannot keep up: the box is always where it just was. */
  visitors(c: Ctx, f: HudFrame, a: number): void {
    const { st, at } = this, { sim } = f, p = sim.rocket.pos; let best: VisitorDef | null = null, bd = 1500;
    for (const v of sim.layout.visitors) { if (sim.visitorHit[v.id]) continue; visitorAt(v, sim.time, at); const d = Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]) - (v === this.seen ? 200 : 0); if (d < bd && st.project(at[0], at[1], at[2]) && st.x > 0 && st.x < st.W && st.y > 0 && st.y < st.H) { bd = d; best = v; } }
    if (!best || a <= 0) { this.seen = null; return; } visitorAt(best, sim.time, at); st.project(at[0], at[1], at[2]); const x = st.x, y = st.y, k = this.seen === best ? Math.min(1, st.dt * 9) : 1; this.bx += (x - this.bx) * k; this.by += (y - this.by) * k; this.seen = best;
    const s = Math.max(12.5, 15 * st.u) * (st.tall ? st.p : 1), b = clamp((best.r * 1.7 * st.H) / st.d, 9, 60), lost = Math.hypot(x - this.bx, y - this.by) > b * 1.3, name = `${GUESSES[(Math.floor(sim.time / best.leg + best.phase) + best.id * 4) % GUESSES.length]}?`, lw = this.width(c, name, s), left = this.bx + b + 8 + lw > st.W - 8, lx = this.bx + (left ? -b - 7 : b + 7), align = left ? 'right' as const : 'left' as const;
    c.save(); c.globalAlpha *= a * clamp((1500 - bd) / 400); c.beginPath(); corners(c, this.bx, this.by, b, b * 0.4); cased(c, lost ? 'rgba(255,255,255,.55)' : '#fff', 1.3);
    if (st.free(left ? lx - lw : lx, this.by - s, lw, s * 2.1)) { text(c, name, lx, this.by, s, { w: 600, track: 0.04, align, a: lost ? 0.6 : 1 }); text(c, moneyShort(best.value), lx, this.by + s, s, { w: 600, color: GOLD, align, a: lost ? 0.6 : 1 }); st.take(left ? lx - lw : lx, this.by - s, lw, s * 2.1); } c.restore();
  }

  /** Our own ship on screen: names do not go on top of that. hr = 0 while it is too slim to matter. */
  private hx = 0; private hy = 0; private hr = 0;
  private hull(f: HudFrame): void { const { st } = this, { sim } = f, p = sim.rocket.pos, ring = sim.docked ? sim.layout.satellites.find((s) => s.ring)?.ring : null; this.hr = 0; if (ring && st.project(p[0], p[1], p[2] - ring.port)) { this.hx = st.x; this.hy = st.y; this.hr = ((ring.R + ring.tube) * st.H * f.camera.projectionMatrix.elements[5] * 0.5) / st.d; } }

  /** The next few things worth hitting, with their sticker price, on rails ahead of the nose. */
  private mark(c: Ctx, f: HudFrame, o: Ahead, reach: number): boolean {
    const { st } = this, { W, H } = st, s = Math.max(12.5, 16 * st.u) * (st.tall ? st.p : 1), dz = f.sim.rocket.pos[2] - o.z; if (dz < 60 || dz > reach || !st.project(o.x, o.y, o.z)) return false;
    const b = clamp((o.r * 1.25 * H * f.camera.projectionMatrix.elements[5] * 0.5) / st.d, 9, H * 0.2), a = clamp((reach - dz) / 500) * clamp((dz - 60) / 160), px = st.x, py = st.y; if (px < 0 || px > W || py < 0 || py > H || !st.free(px - b, py - b, b * 2, b * 2)) return false;
    const ly = py - b + s * 0.8, lw = Math.max(this.width(c, o.name, s), o.small.length * s * 0.44), lh = s * (o.small ? 3.3 : 2.2); 
    const { hx, hy, hr } = this; if (hr && px > hx - hr - lw && px < hx + hr + lw && ly > hy - hr - s && ly - s < hy + hr) { // through the ring: the name goes above the ship, on a string
      const rx = clamp(px - lw / 2, 8, W - lw - 8); let y = hy - hr - lh + s * 0.4, i = 0; while (i < 3 && !st.free(rx, y - s, lw, lh)) { y -= lh + 4; i++; } if (i > 2 || y < s * 2 || !st.free(px - 2, y + lh - s * 0.9, 4, py - b - y - lh + s * 0.9)) return false; st.take(px - 2, y + lh - s * 0.9, 4, py - b - y - lh + s * 0.9);
      c.save(); c.globalAlpha *= a; c.beginPath(); corners(c, px, py, b, b * 0.36); c.moveTo(px, py - b); c.lineTo(px, y + lh - s * 0.9); cased(c, o.color, 1.4, 'rgba(4,8,18,.4)'); const mid = { w: 600 as const, align: 'center' as const }, mx = rx + lw / 2;
      text(c, o.name, mx, y, s, { ...mid, track: 0.04 }); if (o.price) text(c, o.price, mx, y + s * 1.02, s, { ...mid, color: o.color }); if (o.small) text(c, o.small, mx, y + s * 2.05, s * 0.82, { align: 'center', a: 0.8 }); st.take(rx, y - s, lw, lh + 4); st.take(px - b, py - b, b * 2, b * 2); c.restore(); return true;
    }
    const side = px + b + 7 + lw > W - 6 || !st.free(px + b + 7, ly - s, lw, lh) ? -1 : 1;
    const lx = px + side * (b + 7), rx = side > 0 ? lx : lx - lw;
    if (rx < 4 || rx + lw > W - 4 || !st.free(rx, ly - s, lw, lh)) return false; // no room for the name, no brackets either
    c.save(); c.globalAlpha *= a; c.beginPath(); corners(c, px, py, b, b * 0.36); cased(c, o.color, 1.4, 'rgba(4,8,18,.4)');
    const align = side > 0 ? 'left' as const : 'right' as const; text(c, o.name, lx, ly, s, { w: 600, track: 0.04, align }); if (o.price) text(c, o.price, lx, ly + s * 1.02, s, { w: 600, color: o.color, align }); if (o.small) text(c, o.small, lx, ly + s * 2.05, s * 0.82, { align, a: 0.8 }); st.take(rx, ly - s, lw, lh + s * 0.2);
    st.take(px - b, py - b, b * 2, b * 2); c.restore(); return true;
  }
  private ahead: Ahead = { x: 0, y: 0, z: 0, r: 0, name: '', price: '', small: '', color: '' };
  /** Everything in the corridor in flying order, the one with the docking port first. */
  private list: { sat: SatelliteDef | null; pick: PickupDef | null; name: string; price: string; small: string; color: string }[] = []; private of: CityLayout | null = null;
  private sort(L: CityLayout): void {
    this.of = L; const all = [...L.satellites.map((s) => ({ z: s.ring ? 1e6 : s.z, sat: s, pick: null, name: split(s.label)[0].toUpperCase(), price: moneyShort(s.value), small: s.ring ? 'docking port vacant' : '', color: s.ring ? ICE : GOLD })),
      ...L.pickups.filter((q) => q.stage === 'orbit').map((q) => ({ z: q.z, sat: null, pick: q, name: q.type === 'half' ? 'AVOID' : q.type === 'fuel' ? 'FUEL' : 'MULTIPLIER', price: q.type === 'half' ? '×½' : q.type === 'fuel' ? `+${Math.round(q.value * 100)}%` : `+${q.value}`, small: '', color: q.type === 'half' ? '#ff6a4d' : ICE }))];
    this.list = all.sort((q, r) => r.z - q.z);
  }
  /** signed: somebody else is already pointing at the ring ship. */
  orbit(c: Ctx, f: HudFrame, signed = false): void {
    const { sim } = f, o = this.ahead, at = this.at; let n = 0; if (this.of !== sim.layout) this.sort(sim.layout); this.hull(f);
    for (const { sat, pick, name, price, small, color } of this.list) {
      if (n >= 3) break; if (sat ? sim.satelliteHit[sat.id] || (sat.ring && (sim.docked || signed)) : sim.pickupTaken[pick!.id]) continue;
      if (sat) { satelliteAt(sat, sim.time, at); o.x = at[0]; o.y = at[1]; o.z = at[2]; o.r = sat.r; } else { o.x = pick!.x; o.y = pick!.y; o.z = pick!.z; o.r = pick!.r; }
      o.name = name; o.price = price; o.small = small; o.color = color; if (this.mark(c, f, o, 1700)) n++;
    }
  }
  lunar(c: Ctx, f: HudFrame): void {
    const { sim } = f, o = this.ahead; let n = 0; this.hull(f);
    for (const t of sim.layout.lunar.targets) { // already sorted along the way, or close enough: distance fades take care of the rest
      if (n >= (this.st.small ? 3 : 4)) break; if (sim.lunarHit[t.id]) continue; const [name, small] = split(t.label);
      if (this.mark(c, f, Object.assign(o, { x: t.x, y: t.y + t.h * 0.5, z: t.z, r: Math.max(6, t.r, t.h * 0.5), name: name.toUpperCase(), price: moneyShort(t.value), small, color: GOLD }), 2100)) n++;
    }
  }
  /** Your own satellites, on their way down. */
  falling(c: Ctx, f: HudFrame): void {
    const { st } = this, { sim } = f, s = Math.max(12, 15 * st.u) * (st.tall ? st.p : 1); let n = 0;
    for (const o of sim.orbital) {
      if (o.landed || o.vel[1] > -1 || o.pos[1] < 8 || n >= 2) continue; const t = o.pos[1] / -o.vel[1]; if (t > 5 || !st.project(o.pos[0], o.pos[1], o.pos[2])) continue; const x = st.x, y = st.y; if (x < 20 || x > st.W - 20 || y < 20 || y > st.H * 0.8) continue;
      const b = clamp((o.r * 1.6 * st.H) / st.d, 9, 40), [name] = split(sim.layout.satellites[o.sat]?.label ?? ''), lw = this.width(c, name.toUpperCase(), s), left = x + b + 8 + lw > st.W - 8, lx = left ? x - b - 7 : x + b + 7;
      c.save(); c.beginPath(); c.moveTo(x, y - b); c.lineTo(x + b, y); c.lineTo(x, y + b); c.lineTo(x - b, y); c.closePath(); cased(c, ICE, 1.6);
      if (st.free(left ? lx - lw : lx, y - s, lw, s * 2.1)) { const align = left ? 'right' as const : 'left' as const; text(c, name.toUpperCase(), lx, y, s, { w: 600, track: 0.04, align }); text(c, `${t.toFixed(1)} s`, lx, y + s, s, { w: 600, align, color: t < 1.2 ? RED : ICE }); st.take(left ? lx - lw : lx, y - s, lw, s * 2.1); }
      c.restore(); n++;
    }
  }
}
