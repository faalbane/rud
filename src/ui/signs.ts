/**
 * Signs over the globe. The flight line in the middle stays free: the place you are heading for speaks at its left (name, one dry line, what it is insured for), money at its right (messages.ts).
 * The ring ship and the Moon always say what they are good for, beside the thing itself or at the edge of the picture; upright always at the edge, with a line to it while it is in the picture, so the words stand still while the world rushes. Other places say name and price where there is room; what lies outside the picture is an arrow
 * at its edge with a name and the way there, red if the fuel does not reach. With an empty tank the callout belongs to the place where the ship comes down, with the seconds left,
 * and whatever cannot be reached any more keeps quiet.
 */
import type { HudFrame, PinView } from '../contracts.ts';
import type { SimEvent } from '../types.ts';
import { GLOBE, STACK } from '../config.ts';
import { past, WAY } from '../descent.ts';
import { realHeight } from '../fall.ts';
import { placeInfo, wildSign, type AtlasEntry } from './atlas.ts';
import { SANS } from './fonts.ts';
import { commas, insured } from './format.ts';
import { GOLD, ICE, RED, TAU, cased, clamp, corners, easeOut, lerp, pointer, smooth, text, wrap, type Ctx, type Stage } from './ink.ts';
import { prefs } from './prefs.ts';
import { slam, slamWidth, type SlamStyle } from './slam.ts';

const METAL = ['#d08a4e', '#cfd8e3', GOLD] as const;
/** Places that talk besides the big one, in the picture and at its edge. */
const MOST = 4, ARROWS = 2;
/** Where an arrow looks for room, in steps of its own height along the edge. The ring ship and the Moon find some wherever it is. */
const NEAR = [0, 1, -1, 2, -2, 3], FAR = [0, 1, -1, 1.5, 2, 2.5, -2, 3, 4, 4.5, 5, -3, -4, -5, -6, -7];
/** How near the ring ship has to be before it says how to dock, m, and how slow, m/s (DOCK.SPEED in the simulation, with some room). */
const DOCKING = 5_000, SLOW = 1_250;
/** Degrees off the nose from which on nobody is flying at it: then its words may stand at the edge. */
const ASIDE = 11;
const DARK = 'rgba(3,11,28,.5)';

/** Three dots: which medals of this place are yours. */
export function medalDots(c: Ctx, x: number, y: number, r: number, medal: number, align: 'left' | 'center' = 'left'): number {
  const step = r * 2.9, w = step * 2 + r * 2, x0 = align === 'center' ? x - w / 2 + r : x + r; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(x0 + i * step, y, r, 0, TAU); c.fillStyle = i < medal ? METAL[i] : 'rgba(3,11,28,.4)'; c.fill(); c.lineWidth = Math.max(1.2, r * 0.36); c.strokeStyle = 'rgba(3,11,28,.55)'; c.beginPath(); c.arc(x0 + i * step, y, r + c.lineWidth * 0.7, 0, TAU); c.stroke(); c.strokeStyle = i < medal ? '#fff' : 'rgba(255,255,255,.86)'; c.beginPath(); c.arc(x0 + i * step, y, r, 0, TAU); c.stroke(); } return w;
}
interface Corner { x: number; y: number; left: number; }
interface Ship { x: number; y: number; r: number }
interface Big { place: number; at: number; gone: number; x: number; y: number; fresh: boolean; /** Another kind of ground lies under the end of the fall, and since when. */ next?: number; since?: number }
interface Words { name: string; sub: string; style: SlamStyle; info?: AtlasEntry }

/** Seconds until the air takes over, at this speed. */
const downIn = (f: HudFrame): number => { const g = f.sim.globe; return g ? ((g.range * Math.PI) / 180) * (GLOBE.R + g.height * 0.6) / Math.max(200, f.sim.rocket.speed) : 0; };

export class Signs {
  private big: Big | null = null; /** Opacity of every sign by place (ring ship -1, Moon -2), so that nothing pops. */ private seen = new Map<number, number>(); private away = Infinity; private shut = 0; /** How many steps from where it belongs the arrow of a place found room last: it stays there. */ private step = new Map<number, number>(); /** From the ship to where it is going, on the screen. */ private line = { x: 0, y: 0, w: 0, h: 0 };
  reset(): void { this.big = null; this.seen.clear(); this.step.clear(); this.away = Infinity; this.shut = 0; }
  on(e: SimEvent, now: number): void { if (e.t === 'lock') this.big = { place: e.place, at: now, gone: 0, x: NaN, y: NaN, fresh: true }; }

  draw(c: Ctx, st: Stage, f: HudFrame, a: number, /** Our own ship. What it covers is taken already. */ ship: Ship, /** Upright, the upper corners are taken: left edge and lower edge of the little globe, lower edge of the figures. */ corner: Corner | null = null, /** The same as a, for all but the three that matter: the place one is heading for, the ring ship and the Moon. */ rest = a): void {
    if (Math.max(a, rest) <= 0.01) return; const { now, dt } = st, g = f.sim.globe, pins = f.pins, fall = pins.find((p) => p.kind === 'fall'), to = fall ? fall.place : (g?.lock?.place ?? 0), id = (p: PinView) => (p.kind === 'place' ? p.place : p.kind === 'ring' ? -1 : -2), fade = (k: number, on: boolean) => { const v = clamp((this.seen.get(k) ?? 0) + (on ? dt * 5 : -1)); this.seen.set(k, v); return Math.max(0.12, v); }, all = c.globalAlpha; c.save(); c.globalAlpha = all * a;
    if (to && this.big?.place !== to) {
      const b = this.big; if (!b || !fall || b.place < 240) this.big = { place: to, at: now, gone: 0, x: NaN, y: NaN, fresh: true }; // joined in the middle of it
      else if (b.next !== to) { b.next = to; b.since = now; } else if (now - b.since! > 0.3) b.place = to; // coasts pass quickly under the end of a fall: the words change, the sign stays
    }
    if (this.big && !to) { this.big.gone ||= now; if (now - this.big.gone > 0.3) this.big = null; } else if (this.big) this.big.gone = 0;
    const lane = (st.tall ? 2.6 : 3) * st.q, line = this.line, docked = f.sim.docked; line.x = st.W / 2 - lane; line.y = st.H * 0.14; line.w = lane * 2; line.h = st.H * 0.42; if (!docked) st.taken.push(line); // no words on the flight line; with ten tanks on the nose the Moon is where the line leads, so its words may
    const up = docked && st.tall && pins.some((p) => p.kind === 'moon' && p.visible); if (up && this.big) this.big.at = now; /* upright there is room for one big sign only: with ten tanks and the Moon ahead it is the Moon's */
    const big = up ? null : this.big, mine = fall ?? pins.find((p) => p.kind === 'place' && p.place === big?.place), out = (p: PinView) => !!g?.falling && p.km > g.range * 111.2; if (big && a > 0.01) this.chosen(c, st, f, big, mine, ship, corner);
    for (const p of pins) if (p.kind === 'ring' || p.kind === 'moon') { if (out(p)) continue; const k = fade(id(p), true) * (1 - past(realHeight(f.sim), WAY.others)); if (k < 0.01) continue; c.save(); c.globalAlpha *= k; if (p.kind === 'ring') this.ring(c, st, f, p, corner); else this.moon(c, st, f, p, corner); c.restore(); } if (docked) st.taken.push(line); if (rest <= 0.01) { st.taken.splice(st.taken.indexOf(line), 1); c.restore(); return; } c.globalAlpha = all * rest;
    let told = 0, arrows = 0; const others = pins.filter((p) => p.kind === 'place' && p !== mine && !out(p));
    for (const p of others.filter((p) => p.visible || p.limb).sort((p, q) => p.angle - q.angle)) { const room = told < MOST && this.small(c, st, f, p, this.seen.get(id(p)) ?? 0); if (room) told++; else if (p.visible) this.dot(c, st, p); fade(id(p), room); }
    for (const p of others.filter((p) => !p.visible && !p.limb).sort((p, q) => Math.abs(p.bearing) - Math.abs(q.bearing))) { if (arrows >= ARROWS) break; c.save(); c.globalAlpha *= fade(id(p) + 100, true) * 0.9; if (this.arrow(c, st, p, this.words(p), corner)) arrows++; c.restore(); }
    st.taken.splice(st.taken.indexOf(line), 1); c.restore();
  }

  /** The place you are heading for: a callout beside the flight line. */
  private chosen(c: Ctx, st: Stage, f: HudFrame, b: Big, pin: PinView | undefined, ship: Ship, corner: Corner | null): void {
    const known = placeInfo(b.place), g = f.sim.globe, lock = g?.lock, fall = pin?.kind === 'fall', info = known ?? { name: wildSign(b.place)[0], hint: wildSign(b.place)[1], worth: 0 }; if (!known && !fall) return; const { W, H, q, now, dt, dpr, tall } = st, age = now - b.at, name = info.name.toUpperCase(), big = f.sim.docked, lane = big && !tall ? 26 * q : (tall ? 5.6 : 7.4) * q, room = W / 2 - lane - st.ml, z = Math.min((tall ? 6.4 : 7) * q, room / slamWidth(name)), line = Math.max(13.5, z * 0.35), cash = Math.max(15, z * 0.44);
    const inside = !!pin && (pin.visible || pin.limb), px = inside ? pin.x : W / 2, py = inside ? pin.y : H * 0.44, reach = !fall && lock?.reach !== false, way = g?.falling ? `DOWN IN ${Math.ceil(downIn(f))} s` : `${commas(Math.round((pin?.km ?? 0) / 50) * 50)} km`, ways = cash * (g?.falling ? 1.15 : 0.82), lw = slamWidth(way, { weight: 700 }) * ways + cash * 0.75, worth = fall ? '' : insured(info.worth), vw = slamWidth(worth) * cash, r = cash * 0.19, dots = fall ? -cash * 1.25 : r * 7.8, nw = slamWidth(name) * z, sum = lw + vw + cash * 0.5 + dots, /* our own hull is in front of it */ hidden = inside && Math.abs(px - ship.x) < ship.r * 0.36 && py > ship.y - ship.r * 1.9;
    c.font = `500 ${line}px ${SANS}`; const says = wrap(c, info.hint, Math.max(nw * 1.05, Math.min(room, 24 * q))), w = Math.max(nw, sum, ...says.map((l) => c.measureText(l).width)), under = line * (0.5 + 1.22 * says.length) + cash * 1.35;
    // Its right end stays at the left of the flight line and of the place itself, a little above it; it follows slowly, so the eye can read while the world turns.
    const tx = Math.max(st.ml + w, Math.min(px, W / 2) - lane), over = px < tx + lane * 0.5, top = (corner ? corner.left + 1.6 * q : st.mt) + z * 0.95, ty = big && tall ? top : clamp(over ? py - 3 * q - under : py - (tall ? 2.6 : 3.4) * q, top, Math.max(top, H * 0.56));
    if (b.fresh || Number.isNaN(b.x)) { b.x = tx; b.y = ty; b.fresh = false; } else { const k = Math.min(1, dt * 5); b.x += (tx - b.x) * k; b.y += (ty - b.y) * k; }
    const inn = easeOut(age / 0.22), out = b.gone ? 1 - clamp((now - b.gone) / 0.25) : 1, x = b.x, y = b.y, t1 = smooth((age - 0.16) / 0.2), tint = reach ? GOLD : RED; c.save(); c.globalAlpha *= out;
    // Underline and a line to the place, where a ring closes on it once and stays.
    const hull = fall && py > ship.y - ship.r ? ship.r * 0.17 : 0, ringR = fall ? 8.5 * q : Math.max(9, q * 1.6), flat = fall ? Math.max(0.12, pin!.flat) : 1, rr = lerp(q * 9, ringR, easeOut(age / 0.34)); c.beginPath(); c.moveTo(x - nw * inn, y); c.lineTo(x, y); if (inside && !hidden && !big) { let ax = x, ay = y; if (over && py > y + under) { ax = clamp(px, x - w, x); ay = y + under + q * 0.8; c.moveTo(ax, ay); } /* the place is under its own name: from below the words, not through them */ const dx = px - ax, dy = py - ay, l = Math.hypot(dx, dy) || 1, e = rr / Math.hypot(dx / l, dy / l / flat); if (l > e + q) c.lineTo(px - (dx / l) * e, py - (dy / l) * e); } cased(c, tint, 1.8, DARK);
    if (inside) { if (!hidden || fall) { this.hoop(c, px, py, rr, flat, ship.x - hull, ship.x + hull); cased(c, tint, 2.4, DARK); if (fall) { const t = (now * 1.1) % 1; c.save(); c.globalAlpha *= t; this.hoop(c, px, py, rr * lerp(1.9, 0.4, t), flat, ship.x - hull, ship.x + hull); cased(c, tint, 2, DARK); c.restore(); } st.take(px - ringR, py - ringR, ringR * 2, ringR * 2); } } else if (pin) this.arrow(c, st, pin, this.words(pin), corner, true);
    c.save(); c.translate(x, y - z * 0.2); const s = lerp(1.35, 1, inn); c.scale(s, s); slam(c, dpr, name, 0, 0, z, 'sign', { align: 'right', alpha: Math.min(1, age * 9) }); c.restore(); c.globalAlpha *= t1;
    if (!reach && lock && !fall) { const s2 = line * 1.35; c.save(); c.globalAlpha *= now % 0.9 < 0.6 ? 1 : 0.78; slam(c, dpr, 'TOO FAR', x, y + line * 1.3, s2, 'alarm', { align: 'right' }); c.restore(); } else says.forEach((l, i) => text(c, l, x, y + line * (1.22 + 1.22 * i), line, { align: 'right' }));
    const y2 = y + under - cash * 0.2; let cx = x - sum; slam(c, dpr, way, cx, y2, ways, reach ? 'sign' : 'alarm', { weight: 700 }); cx += lw; if (!fall) { slam(c, dpr, worth, cx, y2, cash, 'cash'); medalDots(c, cx + vw + cash * 0.5, y2 - cash * 0.33, r, prefs.medal(b.place)); }
    c.restore(); st.take(x - w - 4, y - z, w + 8, z + under + q);
  }

  /** A circle on the ground, as it looks from up here; open where the hull stands in front of it (from, to: its edges, across). */
  private hoop(c: Ctx, x: number, y: number, r: number, flat: number, from = 0, to = 0): void {
    const a = Math.acos(clamp((from - x) / r, -1, 1)), b = Math.acos(clamp((to - x) / r, -1, 1)); c.save(); c.translate(x, y); c.scale(1, flat); c.beginPath(); if (to <= from) c.arc(0, 0, r, 0, TAU); else { if (b > 0.01) { c.moveTo(Math.cos(b) * r, -Math.sin(b) * r); c.arc(0, 0, r, -b, b); } if (a < Math.PI - 0.01) { c.moveTo(Math.cos(a) * r, Math.sin(a) * r); c.arc(0, 0, r, a, TAU - a); } } c.restore();
  }

  private words(p: PinView): Words {
    const info = p.kind === 'place' ? placeInfo(p.place) : undefined, away = `${commas(Math.round(p.km / 100) * 100)} km`; return info ? { name: info.name.toUpperCase(), sub: p.visible ? insured(info.worth) : away, style: 'cash', info } : p.kind === 'ring' ? { name: 'THE ENDURABLE', sub: p.visible ? 'TEN TANKS OF FUEL' : `TEN TANKS · ${away}`, style: 'cool' } : { name: 'THE MOON', sub: 'NEEDS TEN TANKS', style: 'cool' };
  }
  /** Two short lines at (x, y), the first free spot of several. False if there is none. */
  private pair(c: Ctx, st: Stage, o: Words, z: number, spots: readonly [x: number, y: number, align: 'left' | 'right' | 'center'][]): boolean {
    const s = Math.max(12.5, z * 0.72), w = Math.max(slamWidth(o.name, { weight: 700 }) * z, slamWidth(o.sub, { weight: 700 }) * s), h = z + s * 1.1;
    for (const [px, y, align] of spots) { const x = align === 'center' ? clamp(px, 7 + w / 2, st.W - 7 - w / 2) : px, x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2; if (x0 < 6 || x0 + w > st.W - 6 || y < st.mt * 0.5 || y + h > st.H - st.mb * 0.5 || !st.free(x0 - 5, y - 3, w + 10, h + 6)) continue; slam(c, st.dpr, o.name, x, y + z * 0.8, z, 'sign', { weight: 700, align }); slam(c, st.dpr, o.sub, x, y + z + s * 0.82, s, o.style, { weight: 700, align }); st.take(x0 - 5, y - 3, w + 10, h + 6); return true; }
    return false;
  }
  /** Can the thing itself be seen, m up and down from its middle? What stands on the flight line can: only words keep off it. */
  private clear(st: Stage, p: PinView, m: number): boolean { const { taken: t } = st, i = t.indexOf(this.line); if (i >= 0) t.splice(i, 1); const ok = p.visible && st.free(p.x - 1, p.y - m, 2, m * 2); if (i >= 0) t.push(this.line); return ok; }
  /** Where words beside it start: g away from its middle, and outside of the flight line if it stands on that. */
  private beside(p: PinView, g: number, side: 1 | -1): number { const { x, w } = this.line, on = p.x > x && p.x < x + w; return side > 0 ? Math.max(p.x + g, on ? x + w + 6 : 0) : Math.min(p.x - g, on ? x - 6 : 1e9); }
  /** The Endurable: brackets round the real thing, and how to get on board once it is near. */
  private ring(c: Ctx, st: Stage, f: HudFrame, p: PinView, corner: Corner | null): void {
    const { H, q } = st, o = this.words(p), d = (p.km * 1000) / GLOBE.REAL, r = f.sim.rocket, z = Math.max(15, 3 * q), closer = d < this.away; this.away = d; if (d < DOCKING && p.angle < 40 && closer && (r.burning || r.speed > SLOW)) { o.sub = 'LET GO AND IT DOCKS'; o.style = 'gold'; }
    if (!this.clear(st, p, q)) { this.arrow(c, st, p, o, corner); return; } const b = clamp((STACK.RADIUS * 1.3 * H * f.camera.projectionMatrix.elements[5] * 0.5) / Math.max(1, d), 1.7 * q, H * 0.4), g = b + 1.1 * q; if (b < H * 0.3) { c.beginPath(); corners(c, p.x, p.y, b, b * 0.34); cased(c, ICE, 2, DARK); }
    st.take(p.x - b, p.y - b, b * 2, b * 2); const h = z * 1.8, R = this.beside(p, g, 1), L = this.beside(p, g, -1), aside = p.angle > ASIDE, tie = b * 1.25; if (st.tall && aside && this.arrow(c, st, p, o, corner, false, tie)) return; if (!this.pair(c, st, o, z, [[R, p.y - h / 2, 'left'], [L, p.y - h / 2, 'right'], [p.x, p.y + g, 'center'], [p.x, p.y - g - h, 'center'], [R, p.y + b * 0.5, 'left'], [L, p.y + b * 0.5, 'right']]) && aside) this.arrow(c, st, p, o, corner, false, tie);
  }
  /** The Moon. With ten tanks on the nose it says what to do, and a circle closes while it is being done. */
  private moon(c: Ctx, st: Stage, f: HudFrame, p: PinView, corner: Corner | null): void {
    const { q } = st, { sim } = f, o = this.words(p), z = Math.max(15, 3 * q), go = sim.docked, on = go && p.angle < 11, big = z * (go ? (st.tall ? 1.45 : 1.3) : 1), low = (corner ? corner.left : st.mt) + q; if (go) { o.sub = on ? (sim.rocket.burning ? 'KEEP BURNING' : 'NOW BURN') : 'POINT AT IT AND BURN'; o.style = 'gold'; }
    const r = (go ? 4.4 : 2.6) * q; if (!this.clear(st, p, go ? q : r * 0.8)) { this.arrow(c, st, p, o, corner, go); return; } const g = r + 1.2 * q, h = big * 1.8; this.shut += (clamp(sim.tli) - this.shut) * Math.min(1, st.dt * 12); c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); cased(c, on ? GOLD : ICE, go ? 2.4 : 1.6, DARK);
    if (this.shut > 0.01) { c.beginPath(); c.arc(p.x, p.y, r + 1.1 * q, -TAU / 4, -TAU / 4 + TAU * this.shut); cased(c, GOLD, 1.1 * q, DARK); } st.take(p.x - r, p.y - r, r * 2, r * 2); const aside = !go && p.angle > ASIDE; if (st.tall && aside && this.arrow(c, st, p, o, corner, false, r)) return; const below = Math.max(p.y + g, low), under: [number, number, 'center'][] = [[p.x, below, 'center'], [st.W / 2, Math.max(p.y + g, corner ? corner.y + 2.4 * q : low), 'center']]; if (go && st.tall && this.pair(c, st, o, big, under)) return; /* upright always under it: beside it there is room only now and then */
    if (!this.pair(c, st, o, big, [[go ? p.x + g : this.beside(p, g, 1), Math.max(p.y - h / 2, st.mt * 0.55), 'left'], [go ? p.x - g : this.beside(p, g, -1), p.y - h / 2, 'right'], [p.x, p.y + g, 'center'], [p.x, p.y - g - h, 'center'], ...under]) && aside) this.arrow(c, st, p, o, corner, false, r);
  }
  /** Name and price: on a thin mast, or beside the dot where the mast would run into something. Beyond the horizon: name and distance, on the edge of the world. False if there is no room at all. */
  private small(c: Ctx, st: Stage, f: HudFrame, p: PinView, was: number): boolean {
    const { q, dpr, W, H } = st, o = this.words(p), z = Math.max(15, 3.3 * q), s = z * 0.82, wt = p.limb ? 700 : 900, nw = slamWidth(o.name, { weight: 700 }) * z, sw = slamWidth(o.sub, { weight: wt }) * s, dots = p.limb ? 0 : z * 1.15, w = Math.max(nw, sw + dots), h = z + s * 1.02, mast = q * 3.4, gap = q * 1.5, side = h * 0.42;
    if (p.y > H - st.mb || !st.free(p.x - 5, p.y - 5, 10, 10)) return false; let x = NaN, top = 0; const near = clamp(p.x, st.ml * 0.5 + w / 2, W - st.mr * 0.5 - w / 2), spots: [number, number][] = [[Math.abs(near - p.x) > w / 2 ? NaN : near, p.y - mast - h], [p.x + gap + w / 2, p.y - side], [p.x - gap - w / 2, p.y - side], [near, p.y + gap]];
    for (const [sx, sy] of spots) if (sx - w / 2 > 6 && sx + w / 2 < W - 6 && sy > st.mt * 0.6 && sy + h < H - st.mb * 0.5 && st.free(sx - w / 2 - 6, sy - 4, w + 12, h + 8)) { x = sx; top = sy; break; } if (Number.isNaN(x)) return false; const up = top < p.y - mast; st.take(x - w / 2 - 6, top - 4, w + 12, h + (up ? mast + 6 : 8)); st.take(p.x - 6, p.y - 6, 12, 12);
    const far = f.sim.globe && p.angle > f.sim.globe.range; c.save(); c.globalAlpha *= Math.max(0.12, was) * (far || p.limb ? 0.75 : 1); if (up) { c.beginPath(); c.moveTo(p.x, p.y - 5); c.lineTo(p.x, top + h + 1); cased(c, '#fff', 1.5, DARK); } if (!p.limb) this.dot(c, st, p);
    slam(c, dpr, o.name, x, top + z * 0.8, z, 'sign', { weight: 700, align: 'center' }); const y2 = top + z + s * 0.76; slam(c, dpr, o.sub, x - (sw + dots) / 2, y2, s, p.limb ? (far ? 'alarm' : 'sign') : 'cash', { weight: wt }); if (dots) medalDots(c, x - (sw + dots) / 2 + sw + z * 0.3, y2 - s * 0.33, z * 0.115, prefs.medal(p.place)); c.restore(); return true;
  }
  private dot(c: Ctx, st: Stage, p: PinView): void { const r = Math.max(3.4, st.q * 0.52); c.beginPath(); c.arc(p.x, p.y, r + 1.4, 0, TAU); c.fillStyle = DARK; c.fill(); c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fillStyle = '#ff4f2b'; c.fill(); c.lineWidth = 1.7; c.strokeStyle = '#fff'; c.stroke(); }
  /** Beside you, behind you, or above: which way to turn, what is there, and how far. Moves up or down along the edge until it finds room. With `tie` the thing is in the picture, that large: a line leads to it instead. */
  private arrow(c: Ctx, st: Stage, p: PinView, o: Words, corner: Corner | null, loud = false, tie = 0): boolean {
    const { W, H, q } = st, place = p.kind === 'place', id = place ? p.place : p.kind === 'ring' ? -1 : -2, r = (loud ? 1.9 : 1.25) * q + 2, z = Math.max(14, (place ? 2.4 : 2.8) * q) * (loud && p.kind === 'moon' ? 1.35 : 1), up = Math.abs(Math.cos(p.dir)) < 0.3, edge = up && !tie && (place || !st.tall), left = place ? p.x < W / 2 : p.bearing < 0, s = Math.max(12.5, z * 0.72), w = Math.max(slamWidth(o.name, { weight: 700 }) * z, slamWidth(o.sub, { weight: 700 }) * s), h = z + s * 1.1, box = edge || tie ? w : r * 2.6 + w, tall = edge ? r * 2.4 + h : Math.max(h, r * 2); if (place) o.style = 'sign';
    const home = edge ? p.y : up ? H * (st.tall ? 0.42 : 0.33) : p.y + (st.tall && !place ? H * 0.09 : 0) /* below the figures of the count, above the ship */, list = place ? NEAR : FAR, last = this.step.get(id) ?? 0;
    for (let i = -1; i < list.length; i++) {
      const n = i < 0 ? last : list[i], x = edge ? clamp(p.x + n * w * 1.1, st.ml * 0.6 + w / 2, W - st.mr * 0.6 - w / 2) : left ? st.ml * 0.55 + r : W - st.mr * 0.55 - r, y = edge ? (p.y < H / 2 ? (corner ? corner.left + r + 4 : st.mt * 0.7 + r) : H - st.mb * 0.7 - r) : home + n * tall * 1.12, x0 = edge ? x - w / 2 : left ? x - r : x + r - box, y0 = edge ? (p.y < H / 2 ? y - r : y + r - tall) : y - tall / 2; if (y0 < st.mt * 0.5 || y0 + tall > H - st.mb * 0.5 || !st.free(x0 - 4, y0 - 3, box + 8, tall + 6)) continue;
      this.step.set(id, n); st.take(x0 - 4, y0 - 3, box + 8, tall + 6); const colour = loud ? GOLD : place ? '#fff' : ICE;
      if (tie) { const ax = clamp(p.x, x0 + 4, x0 + box - 4), ay = p.y < y ? y0 - 1 : y0 + tall + 2, dx = p.x - ax, dy = p.y - ay, l = Math.hypot(dx, dy) || 1; if (l > tie + q) { c.beginPath(); c.moveTo(ax, ay); c.lineTo(p.x - (dx / l) * tie, p.y - (dy / l) * tie); cased(c, colour, 1.4, DARK); } } else pointer(c, x, y, r, p.dir, colour);
      const align = edge ? 'center' as const : left ? 'left' as const : 'right' as const, tx = edge ? x : tie ? (left ? x0 : x0 + box) : left ? x + r * 1.6 : x - r * 1.6, ty = edge ? (p.y < H / 2 ? y + r * 1.4 : y - r * 1.4 - h) : y - h / 2; slam(c, st.dpr, o.name, tx, ty + z * 0.8, z, 'sign', { weight: 700, align }); slam(c, st.dpr, o.sub, tx, ty + z + s * 0.82, s, o.style, { weight: 700, align }); return true;
    }
    return false;
  }
}
