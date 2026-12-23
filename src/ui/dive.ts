/**
 * The dive: where you are and what gold costs there, signs on masts over the good targets, and a thin mark where you will hit. Every sign stands above the
 * middle third of the picture, however low its target lies, so the city itself stays free; the one you are about to hit turns gold.
 */
import { DIVE } from '../config.ts';
import type { HudFrame } from '../contracts.ts';
import { visitorAt } from '../sim/visitors.ts';
import type { PlaceLayout, StructureDef, Vec3, VisitorDef, Zone } from '../types.ts';
import { isNowhere, placeInfo } from './atlas.ts';
import { SANS } from './fonts.ts';
import { insured, moneyWords } from './format.ts';
import { CALM, GOLD, TAU, cased, clamp, corners, pointer, smooth, text, wrap, type Ctx, type Stage } from './ink.ts';
import { prefs } from './prefs.ts';
import { slam, slamWidth } from './slam.ts';

/** What the tracker thinks it is looking at. Changes its mind every time the thing moves. */
const GUESSES = ['BIRD', 'SWAMP GAS', 'LENS FLARE', 'KITE', 'VENUS', 'SMUDGE', 'BALLOON', 'PLANE, SORT OF', 'NOTHING'];
interface Target { z: Zone; name: string; price: string; worth: number; top: number; a: number; x: number; y: number; w: number; h: number; hot: number; }
const MOST = 5;

export class Dive {
  readonly impact: Vec3 = [0, 0, 0]; ok = false; private aim: Target | null = null; private eta = 0; private at: Vec3 = [0, 0, 0]; private of: PlaceLayout | null = null; private list: Target[] = []; private seen: VisitorDef | null = null; private bx = 0; private by = 0; private shown = 0; private lost = 0; private stray = 0;
  reset(): void { this.of = null; this.list = []; this.ok = false; this.aim = this.seen = null; this.eta = this.shown = this.lost = this.stray = 0; }

  /** What stands in and around each zone, at the price on the invoice. */
  private open(L: PlaceLayout): void {
    this.of = L; const near = (s: StructureDef, z: Zone) => Math.hypot(s.x - z.x, s.z - z.z) < z.r + Math.max(s.nx * s.sx, s.nz * s.sz) * 0.35;
    this.list = L.zones.map((z) => { const all = L.structures.filter((s) => near(s, z)), worth = all.reduce((n, s) => n + s.cellValue * count(s), 0), cars = L.vehicles.reduce((n, v) => n + (Math.hypot(v.x - z.x, v.z - z.z) < z.r ? 1 : 0), 0), top = all.reduce((m, s) => Math.max(m, s.y + s.ny * s.sy), 6); return { z, name: z.name.replace(/ \(.*/, '').toUpperCase(), price: worth > 5e6 ? insured(worth) : cars > 9 ? `${cars} CARS` : '', worth, top: Math.min(top, 130), a: 0, x: NaN, y: NaN, w: 0, h: 0, hot: 0 }; }).sort((p, q) => q.worth * (0.3 + q.z.heat) - p.worth * (0.3 + p.z.heat));
  }
  /** Straight along the nose until something is in the way: the flight path swings onto it within a fraction of a second. */
  predict(f: HudFrame): void {
    const L = f.sim.layout, { pos: p, vel: v, quat: q } = f.sim.rocket, sp = Math.hypot(v[0], v[1], v[2]), I = this.impact, t = this.at; if (this.of !== L) this.open(L); this.ok = false; if (sp < 5) return;
    const dx = -2 * (q[0] * q[2] + q[3] * q[1]), dy = 2 * (q[3] * q[0] - q[1] * q[2]), dz = 2 * (q[0] * q[0] + q[1] * q[1]) - 1; let s = dy < -0.02 ? p[1] / -dy : Infinity;
    for (const b of L.structures) { const hx = (b.nx * b.sx) / 2, hz = (b.nz * b.sz) / 2, y1 = b.y + b.ny * b.sy; let a0 = 0, a1 = s; const cut = (o: number, d: number, lo: number, hi: number) => { if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) a1 = -1; return; } const u = (lo - o) / d, w = (hi - o) / d; a0 = Math.max(a0, Math.min(u, w)); a1 = Math.min(a1, Math.max(u, w)); }; cut(p[0], dx, b.x - hx, b.x + hx); if (a1 > a0) cut(p[1], dy, b.y, y1); if (a1 > a0) cut(p[2], dz, b.z - hz, b.z + hz); if (a1 > a0 && a0 > 0) s = a0; }
    if (s > 9000) return; this.ok = true; const k = this.eta > 0 ? 0.4 : 1; this.eta = s / sp; t[0] = p[0] + dx * s; t[1] = Math.max(0, p[1] + dy * s); t[2] = p[2] + dz * s; for (let i = 0; i < 3; i++) I[i] += (t[i] - I[i]) * k;
    let best: Target | null = null, bd = 24; for (const z of this.list) { const d = Math.hypot(z.z.x - t[0], z.z.z - t[2]) - z.z.r; if (d < bd) { bd = d; best = z; } } this.aim = best;
  }
  /** Four short arcs lying on whatever is there, and a dot. */
  mark(c: Ctx, st: Stage, f: HudFrame, a: number): void {
    const I = this.impact; if (!this.ok || a <= 0) return; const cam = f.camera.matrixWorld.elements, r = Math.max(9, Math.hypot(cam[12] - I[0], cam[13] - I[1], cam[14] - I[2]) * 0.03), y = I[1] + 1.2, turn = st.now * 0.5; c.save(); c.globalAlpha *= a; c.beginPath();
    for (let q = 0; q < 4; q++) { let on = false; for (let i = 0; i <= 8; i++) { const t = turn + ((q + 0.18 + (i / 8) * 0.64) * TAU) / 4; if (st.project(I[0] + Math.cos(t) * r, y, I[2] + Math.sin(t) * r)) { if (on) c.lineTo(st.x, st.y); else c.moveTo(st.x, st.y); on = true; } } } cased(c, this.aim ? GOLD : '#fff', st.small ? 2 : 2.6, 'rgba(3,11,28,.6)');
    if (st.project(I[0], y, I[2])) { c.beginPath(); c.arc(st.x, st.y, st.small ? 2.6 : 3.2, 0, TAU); c.fillStyle = this.aim ? GOLD : '#fff'; c.fill(); c.lineWidth = 1.4; c.strokeStyle = 'rgba(3,11,28,.7)'; c.stroke(); st.take(st.x - 26, st.y - 20, 52, 40); } c.restore();
  }
  /** Above the good targets. A line beside the price starts right under the name. */
  signs(c: Ctx, st: Stage, a: number): void {
    if (a <= 0) return; const { W, H, q, dpr, dt } = st, z = Math.max(16, (st.tall ? 4.3 : 4.1) * q), pz = z * 0.86, rows = z + pz * 1.05; let n = 0; const order = this.aim ? [this.aim, ...this.list.filter((t) => t !== this.aim)] : this.list;
    for (const t of order) {
      const on = n < MOST && st.project(t.z.x, t.top + 4, t.z.z) && st.x > W * 0.03 && st.x < W * 0.97 && st.y > st.mt && st.y < H * 0.9, px = st.x, py = st.y, nw = slamWidth(t.name, { weight: 700 }) * z, pw = slamWidth(t.price) * pz, w = Math.max(nw, pw), h = t.price ? rows : z; t.hot += ((t === this.aim ? 1 : 0) - t.hot) * Math.min(1, dt * 12); let show = false;
      if (on) { // above the middle third; if somebody stands there already, a row higher, and one more
        const side = Math.abs(px - W / 2) > W / 6 + w / 2, base = Math.min(py - z * 0.9, side ? H * 0.66 : H * 0.345), x = clamp(px, st.ml * 0.6 + w / 2, W - st.mr * 0.6 - w / 2); let y = NaN; for (let i = 0; i < 4; i++) { const top = base - h - i * rows * 0.62; if (top < st.mt * 0.5) break; if (st.free(x - w / 2 - 5, top - 3, w + 10, h + 6) && st.free(px - 3, top + h, 6, Math.max(1, py - top - h - 4))) { y = top; break; } }
        if (!Number.isNaN(y)) { n++; show = t.a > 0.05 || !this.leaving(x, y, w, h); if (Number.isNaN(t.x) || t.a < 0.05) { t.x = x; t.y = y; } else { t.x += (x - t.x) * Math.min(1, dt * 14); t.y += (y - t.y) * Math.min(1, dt * 9); } st.take(x - w / 2 - 5, y - 3, w + 10, h + 6); st.take(px - 3, y + h, 6, Math.max(1, py - y - h)); }
      }
      t.w = w; t.h = h; t.a = clamp(t.a + (show ? dt * 6 : -dt * 12)); if (t.a <= 0.01) continue; c.save(); c.globalAlpha *= a * t.a; const y1 = t.y + (t.price && Math.abs(px - t.x) > pw / 2 + 4 ? z : h) + 2; if (on && py > y1) { c.beginPath(); c.moveTo(clamp(px, t.x - w / 2, t.x + w / 2), y1); c.lineTo(px, py); c.lineWidth = 3.6; c.strokeStyle = 'rgba(3,11,28,.45)'; c.stroke(); c.lineWidth = 1.6; c.strokeStyle = t.hot > 0.5 ? GOLD : '#fff'; c.stroke(); c.beginPath(); c.arc(px, py, 3.4, 0, TAU); c.fillStyle = c.strokeStyle; c.fill(); }
      const s = 1 + 0.12 * t.hot; slam(c, dpr, t.name, t.x, t.y + z * 0.8, z * s, t.hot > 0.5 ? 'cash' : 'sign', { weight: 700, align: 'center' }); if (t.price) slam(c, dpr, t.price, t.x, t.y + z + pz * 0.8, pz * s, 'cash', { align: 'center' }); c.restore();
    }
    this.shown = n;
  }
  /** Another one still stands or fades in this place: two names on top of each other are none. */
  private leaving(x: number, y: number, w: number, h: number): boolean { for (const o of this.list) if (o.a > 0.2 && Math.abs(o.x - x) < (o.w + w) / 2 + 4 && o.y < y + h && o.y + o.h > y) return true; return false; }
  /** Metres outside the map. */
  private outside(f: HudFrame): number { const b = f.sim.layout.bounds, p = f.sim.rocket.pos; return Math.max(b.x0 - p[0], p[0] - b.x1, b.z0 - p[2], p[2] - b.z1); }
  /** Far outside and still leaving: a moment later the ship turns round by itself (flight.ts does the same sum). True once, just before, so that somebody can say so. */
  turning(f: HudFrame, dt: number): boolean {
    const { layout: { bounds: b }, rocket: { pos: p, vel: v } } = f.sim, x = (b.x0 + b.x1) / 2 - p[0], z = (b.z0 + b.z1) / 2 - p[2], away = this.outside(f) > DIVE.OUTSIDE && v[0] * x + v[2] * z < 0.6 * Math.hypot(v[0], v[2]) * Math.hypot(x, z), was = this.stray, say = DIVE.STRAY - 0.6;
    this.stray = away ? was + dt : Math.max(0, was - 2 * dt); return was < say && this.stray >= say;
  }
  /** No sign in the picture: an arrow at its edge says where the best of the town is, and how far. From the fields outside it points to the town itself. */
  way(c: Ctx, st: Stage, f: HudFrame, a: number): void {
    const T = this.list[0], { W, H, q, dpr, dt, now } = st; if (!T) return; const out = this.outside(f), town = out > 60, tx = T.z.x, ty = town ? 60 : T.top, tz = T.z.z, e = f.camera.matrixWorldInverse.elements, P = f.camera.projectionMatrix.elements, x = e[0] * tx + e[4] * ty + e[8] * tz + e[12], y = e[1] * tx + e[5] * ty + e[9] * tz + e[13], d = -(e[2] * tx + e[6] * ty + e[10] * tz + e[14]), front = d > 1, nx = front ? (x * P[0]) / d : 0, ny = front ? (y * P[5]) / d : 0, mid = front && Math.abs(nx) < 0.94;
    this.lost = clamp(this.lost + (this.shown || (mid && Math.abs(ny) < 1) ? -4 : 1) * dt, 0, 0.6); const v = a * smooth((this.lost - 0.25) / 0.3); if (v <= 0.01) return;
    const p = f.sim.rocket.pos, far = Math.hypot(tx - p[0], tz - p[2]), name = town ? (placeInfo(f.sim.place)?.name ?? f.sim.layout.def?.name ?? T.name).toUpperCase() : T.name, sub = far > 950 ? `${(far / 1000).toFixed(1)} km` : `${Math.round(far / 50) * 50} m`, z = Math.max(18, 3.5 * q), s = z * 0.74, r = 1.7 * q + 4, w = Math.max(slamWidth(name, { weight: 700 }) * z, slamWidth(sub, { weight: 700 }) * s), left = x < 0, push = CALM ? 0 : (0.5 + 0.5 * Math.sin(now * 6)) * 0.7 * q, color = out > DIVE.OUTSIDE ? GOLD : '#fff';
    c.save(); c.globalAlpha *= v; const words = (wx: number, wy: number, align: 'left' | 'center' | 'right') => { slam(c, dpr, name, wx, wy, z, 'sign', { weight: 700, align }); slam(c, dpr, sub, wx, wy + s * 1.02, s, 'sign', { weight: 700, align }); };
    if (mid) { const px = clamp(((nx + 1) * W) / 2, W * 0.24, W * 0.76), py = ny < 0 ? H - st.mb - (f.touch ? (st.tall ? 210 : 40) : 10 * q) : st.mt + 12 * q; pointer(c, px, py + push * (ny < 0 ? 1 : -1), r, ny < 0 ? Math.PI / 2 : -Math.PI / 2, color); words(px, ny < 0 ? py - r * 1.5 - s : py + r * 1.3 + z, 'center'); st.take(px - w / 2 - 6, ny < 0 ? py - r * 1.5 - s - z : py - r, w + 12, z + s + r * 2.6); }
    else { const px = left ? st.ml * 0.6 + r + push * -0.5 : W - st.mr * 0.6 - r + push * 0.5, py = H * 0.47; pointer(c, px, py, r, left ? Math.PI : 0, color); words(left ? px + r * 1.7 : px - r * 1.7, py - s * 0.2, left ? 'left' : 'right'); st.take(left ? 0 : px - r * 1.7 - w - 6, py - z * 1.2, w + r * 2.7 + 12 + st.ml, z * 1.2 + s * 1.3); }
    c.restore();
  }

  /** "NEW YORK, GOLD $5.9 BILLION" in the corner where the little globe was; (x, y): that corner, right: at the right edge of the picture. It does not move, it only comes. Returns the y below. */
  town(c: Ctx, st: Stage, f: HudFrame, a: number, x: number, y: number, right: boolean, max: number): number {
    const def = f.sim.layout.def; if (!def || a <= 0.01) return y; const place = f.sim.place, { q, dpr } = st, name = (placeInfo(place)?.name ?? def.name).toUpperCase(), z = Math.min(5.5 * q, max / slamWidth(name)), s = z * 0.56, align = right ? 'right' as const : 'left' as const, gold = def.medals[2] ?? 0, best = f.replay ? null : prefs.best(place), y0 = y + z * 0.74; let y1 = y0 + s * 1.08, wide = slamWidth(name) * z;
    c.save(); c.globalAlpha *= a; slam(c, dpr, name, x, y0, z, 'sign', { align });
    if (!isNowhere(place) && gold > 0) { const sum = moneyWords(gold).toUpperCase(), w = slamWidth('GOLD ', { weight: 700 }) * s, all = w + slamWidth(sum) * s, x0 = right ? x - all : x; wide = Math.max(wide, all); slam(c, dpr, 'GOLD ', x0, y1, s, 'sign', { weight: 700 }); slam(c, dpr, sum, x0 + w, y1, s, 'cash'); if (best) { const t = Math.max(13, s * 0.52); y1 += t * 1.4; text(c, `Your best ${insured(best.score)}`, x + (right ? 0 : 2), y1, t, { align }); } }
    else { const t = Math.max(14, s * 0.6); c.font = `500 ${t}px ${SANS}`; y1 += t * 0.78 - s * 0.7; for (const l of wrap(c, def.hint, max)) { wide = Math.max(wide, text(c, l, x + (right ? 0 : 2), y1, t, { align })); y1 += t * 1.22; } y1 -= t * 1.22; }
    c.restore(); st.take(right ? x - wide - 12 : 0, 0, right ? st.W : x + wide + 12, y1 + 8); return y1;
  }

  /** Something is out there and the tracker cannot keep up: the box is always where it just was. */
  visitors(c: Ctx, st: Stage, f: HudFrame, a: number): void {
    const { at } = this, { sim } = f, p = sim.rocket.pos; let best: VisitorDef | null = null, bd = 1500; for (const v of sim.layout.visitors ?? []) { if (sim.visitorHit[v.id]) continue; visitorAt(v, sim.time, at); const d = Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]) - (v === this.seen ? 200 : 0); if (d < bd && st.project(at[0], at[1], at[2]) && st.x > 0 && st.x < st.W && st.y > 0 && st.y < st.H) { bd = d; best = v; } }
    if (!best || a <= 0) { this.seen = null; return; } visitorAt(best, sim.time, at); st.project(at[0], at[1], at[2]); const x = st.x, y = st.y, k = this.seen === best ? Math.min(1, st.dt * 9) : 1; this.bx += (x - this.bx) * k; this.by += (y - this.by) * k; this.seen = best;
    const z = Math.max(13, 2.2 * st.q), b = clamp((best.r * 1.7 * st.H) / st.d, 9, 60), lost = Math.hypot(x - this.bx, y - this.by) > b * 1.3, name = `${GUESSES[(Math.floor(sim.time / best.leg + best.phase) + best.id * 4) % GUESSES.length]}?`, lw = slamWidth(name, { weight: 700 }) * z, left = this.bx + b + 8 + lw > st.W - 8, lx = this.bx + (left ? -b - 7 : b + 7), align = left ? 'right' as const : 'left' as const;
    c.save(); c.globalAlpha *= a * clamp((1500 - bd) / 400) * (lost ? 0.6 : 1); c.beginPath(); corners(c, this.bx, this.by, b, b * 0.4); cased(c, '#fff', 1.5); if (st.free(left ? lx - lw : lx, this.by - z, lw, z * 2.1)) { slam(c, st.dpr, name, lx, this.by, z, 'sign', { weight: 700, align }); slam(c, st.dpr, insured(best.value), lx, this.by + z, z, 'cash', { align }); st.take(left ? lx - lw : lx, this.by - z, lw, z * 2.1); } c.restore();
  }
}
const count = (s: StructureDef): number => { if (!s.mask) return s.cells; let n = 0; for (const m of s.mask) n += m; return n; };
