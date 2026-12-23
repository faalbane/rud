/**
 * Signs over the globe: every place says its name and what it is insured for. At most five talk at once, the rest are dots; what lies outside the picture
 * is an arrow at its edge. The one you are heading for is large, says its one dry line, and tells whether you will get there.
 */
import type { HudFrame, PinView } from '../contracts.ts';
import type { SimEvent } from '../types.ts';
import { placeInfo, type AtlasEntry } from './atlas.ts';
import { SANS } from './fonts.ts';
import { insured } from './format.ts';
import { GOLD, ICE, RED, TAU, clamp, easeOut, lerp, smooth, text, wrap, type Ctx, type Stage } from './ink.ts';
import { prefs } from './prefs.ts';
import { slam, slamWidth, type SlamStyle } from './slam.ts';

const METAL = ['#d08a4e', '#cfd8e3', GOLD] as const;
/** Talking signs besides the big one. */
const MOST = 5, ARROWS = 3;

/** Three dots: which medals of this place are yours. */
export function medalDots(c: Ctx, x: number, y: number, r: number, medal: number, align: 'left' | 'center' = 'left'): number {
  const step = r * 2.9, w = step * 2 + r * 2, x0 = align === 'center' ? x - w / 2 + r : x + r; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(x0 + i * step, y, r, 0, TAU); c.fillStyle = i < medal ? METAL[i] : 'rgba(3,11,28,.4)'; c.fill(); c.lineWidth = Math.max(1.2, r * 0.36); c.strokeStyle = 'rgba(3,11,28,.55)'; c.beginPath(); c.arc(x0 + i * step, y, r + c.lineWidth * 0.7, 0, TAU); c.stroke(); c.strokeStyle = i < medal ? '#fff' : 'rgba(255,255,255,.86)'; c.beginPath(); c.arc(x0 + i * step, y, r, 0, TAU); c.stroke(); } return w;
}
interface Corner { x: number; y: number; left: number; }
interface Big { place: number; at: number; gone: number; x: number; y: number; fresh: boolean; }

export class Signs {
  private big: Big | null = null; /** Opacity of every sign by place, so that nothing pops. */ private seen = new Map<number, number>();
  /** Below this there is nothing of the place you are heading for: messages stand there. */
  bottom = 0;
  reset(): void { this.big = null; this.seen.clear(); this.bottom = 0; }
  on(e: SimEvent, now: number): void { if (e.t === 'lock') this.big = { place: e.place, at: now, gone: 0, x: NaN, y: NaN, fresh: true }; }

  draw(c: Ctx, st: Stage, f: HudFrame, a: number, /** Our own ship: nothing may lie on it. */ ship: { x: number; y: number; r: number }, /** Upright, the upper corners are taken: left edge and lower edge of the little globe, lower edge of the figures. */ corner: Corner | null = null): void {
    this.bottom = 0; if (a <= 0.01) return; const { now, dt } = st, lock = f.sim.globe?.lock ?? null, pins = f.pins; c.save(); c.globalAlpha *= a;
    if (lock && this.big?.place !== lock.place) this.big = { place: lock.place, at: now, gone: 0, x: NaN, y: NaN, fresh: true }; // joined in the middle of it
    if (this.big && !lock) { this.big.gone ||= now; if (now - this.big.gone > 0.3) this.big = null; } else if (this.big) this.big.gone = 0;
    st.take(ship.x - ship.r, ship.y - ship.r, ship.r * 2, ship.r * 2);
    if (this.big) this.chosen(c, st, f, this.big, pins.find((p) => p.kind === 'place' && p.place === this.big!.place), ship, corner);
    const rest = pins.filter((p) => !(p.kind === 'place' && p.place === this.big?.place)), near = rest.filter((p) => p.visible).sort((p, q) => weight(p) - weight(q)), far = rest.filter((p) => !p.visible).sort((p, q) => Math.abs(p.bearing) - Math.abs(q.bearing)); let told = 0, arrows = 0;
    for (const p of near) { const id = p.kind === 'place' ? p.place : p.kind === 'ring' ? -1 : -2, room = told < MOST && this.small(c, st, f, p, this.seen.get(id) ?? 0); if (room) told++; else this.dot(c, st, p); this.seen.set(id, clamp((this.seen.get(id) ?? 0) + (room ? dt * 5 : -1))); }
    c.globalAlpha *= this.big ? 0.68 : 1; for (const p of far) { this.arrow(c, st, p, arrows < ARROWS && !this.big); arrows++; }
    c.restore();
  }

  /** The place you are heading for: the only large type while you fly. */
  private chosen(c: Ctx, st: Stage, f: HudFrame, b: Big, pin: PinView | undefined, ship: { x: number; y: number; r: number }, corner: Corner | null): void {
    const info = placeInfo(b.place), lock = f.sim.globe?.lock; if (!info) return; const { W, H, q, now, dt, dpr } = st, age = now - b.at, name = info.name.toUpperCase(), max = Math.min(W - st.ml - st.mr, W * 0.8, corner ? corner.x - 8 - st.ml : W), full = Math.min(st.tall ? 9.6 * q : 9 * q, max / slamWidth(name)); c.font = `500 ${Math.max(14, full * 0.29)}px ${SANS}`;
    // Its line may take two rows on a narrow phone; everything is a little smaller then, so that the block stays as high as it was.
    const says = wrap(c, info.hint, max), z = says.length > 1 ? full * 0.87 : full, line = Math.max(14, z * 0.29), cash = Math.max(17, z * 0.42), rows = line * (0.25 + 1.2 * says.length), w = Math.max(slamWidth(name) * z, z * 3.4, ...says.map((l) => c.measureText(l).width)), h = z * 0.8 + rows + cash * 1.5;
    // Above the pin if there is room, beside the ship if not; it follows slowly, so the eye can read while the world turns.
    const px = pin ? pin.x : W / 2, py = pin ? pin.y : H * 0.3, inside = !!pin?.visible, ringR = Math.max(9, q * 1.7), head = (corner ? corner.y + 8 : st.mt) + h; let tx = clamp(px, st.ml + w / 2, W - st.mr - w / 2), ty = clamp(py - H * 0.045, head, Math.max(head, H * 0.56)); const hits = (x: number, y: number) => x + w / 2 > ship.x - ship.r && x - w / 2 < ship.x + ship.r && y > ship.y - ship.r && y - h < ship.y + ship.r; if (hits(tx, ty)) ty = Math.max(head, ship.y - ship.r - 8);
    // Under the little globe it would stand on its own target, which waits at the horizon for most of the flight, or on our nose before that has risen: then it goes up beside the globe.
    const clear = (inside ? py : H * 0.337) - ringR - 3; if (corner && ty > clear) { tx = Math.min(tx, lerp(W - st.mr - w / 2, corner.x - 8 - w / 2, clamp((ty - clear) / 14))); ty = Math.max(corner.left + 4 + h, clear); }
    if (b.fresh || Number.isNaN(b.x)) { b.x = tx; b.y = ty; b.fresh = false; } else { const k = Math.min(1, dt * 5); b.x += (tx - b.x) * k; b.y += (ty - b.y) * k; }
    const inn = easeOut(age / 0.22), out = b.gone ? 1 - clamp((now - b.gone) / 0.25) : 1, x = b.x, bottom = b.y, reach = lock?.reach !== false, t1 = smooth((age - 0.16) / 0.2);
    c.save(); c.globalAlpha *= out;
    if (inside) { // the ring closes on it once and stays
      const r = lerp(q * 9, ringR, easeOut(age / 0.34)); c.lineWidth = 4.5; c.strokeStyle = 'rgba(3,11,28,.5)'; c.beginPath(); c.arc(px, py, r, 0, TAU); c.stroke(); c.lineWidth = 2.4; c.strokeStyle = reach ? GOLD : RED; c.stroke(); c.beginPath(); c.arc(px, py, 3.2, 0, TAU); c.fillStyle = '#fff'; c.fill();
      const y1 = bottom + q * 0.6, dx = clamp(px, x - w * 0.42, x + w * 0.42), over = Math.min(dx, px) < ship.x + ship.r && Math.max(dx, px) > ship.x - ship.r && y1 < ship.y && py > ship.y; if (py - r - y1 > 4 && !over) { c.beginPath(); c.moveTo(dx, y1); c.lineTo(px, py - r); c.lineWidth = 3.6; c.strokeStyle = 'rgba(3,11,28,.45)'; c.stroke(); c.lineWidth = 1.6; c.strokeStyle = '#fff'; c.stroke(); }
    } else if (pin) this.arrow(c, st, pin, false, true);
    c.translate(x, bottom - h); c.save(); c.translate(0, z * 0.76); const s = lerp(1.5, 1, inn); c.scale(s, s); slam(c, dpr, name, 0, 0, z, 'sign', { align: 'center', alpha: Math.min(1, age * 9) }); c.restore(); c.globalAlpha *= t1;
    says.forEach((l, i) => text(c, l, 0, z * 0.8 + line * (1.12 + 1.2 * i), line, { align: 'center' })); const y2 = z * 0.8 + rows + cash * 1.12, label = 'INSURED FOR', lw = slamWidth(label, { weight: 700 }) * cash * 0.72, worth = insured(info.worth), vw = slamWidth(worth) * cash, r = cash * 0.2, gap = cash * 0.36, dots = r * 7.8, all = lw + gap + vw + gap * 1.5 + dots; let cx = -all / 2;
    slam(c, dpr, label, cx, y2, cash * 0.72, 'sign', { weight: 700 }); cx += lw + gap; slam(c, dpr, worth, cx, y2, cash, 'cash'); cx += vw + gap * 1.5; medalDots(c, cx, y2 - cash * 0.33, r, prefs.medal(b.place));
    c.restore(); st.take(x - w / 2, bottom - h, w, h + q); this.bottom = bottom + q * (reach ? 1 : 5); if (inside) { st.take(px - 12, py - 12, 24, 24); this.bottom = Math.max(this.bottom, py + q * 3); }
    if (!reach && lock && out > 0.5) { const s2 = Math.max(16, cash * 0.92); c.save(); c.globalAlpha *= t1 * (now % 0.9 < 0.6 ? 1 : 0.78); const y3 = bottom + s2 * 1.1, on = inside && Math.abs(px - x) < w / 2 && py + ringR > bottom && py - ringR < y3; /* beside the ring: below it is our own nose */ if (on) slam(c, dpr, 'TOO FAR', px - ringR - s2 * 0.4, py + s2 * 0.35, s2, 'alarm', { align: 'right' }); else slam(c, dpr, 'TOO FAR', x, Math.min(y3, H - 60), s2, 'alarm', { align: 'center' }); c.restore(); }
  }

  private name(p: PinView): { name: string; sub: string; style: SlamStyle; info?: AtlasEntry } { const info = p.kind === 'place' ? placeInfo(p.place) : undefined; return info ? { name: info.name.toUpperCase(), sub: insured(info.worth), style: 'cash', info } : p.kind === 'ring' ? { name: 'THE ENDURABLE', sub: 'TEN TANKS OF FUEL', style: 'cool' } : { name: 'THE MOON', sub: 'NEEDS TEN TANKS', style: 'cool' }; }
  /** Name and price: on a thin mast, or beside the dot where the mast would run into something. False if there is no room at all. */
  private small(c: Ctx, st: Stage, f: HudFrame, p: PinView, was: number): boolean {
    const { q, dpr, W, H } = st, o = this.name(p), z = Math.max(15, (o.info ? 3.5 : 3.1) * q), s = o.info ? z * 0.82 : Math.max(12, z * 0.62), nw = slamWidth(o.name, { weight: 700 }) * z, sw = slamWidth(o.sub, { weight: o.info ? 900 : 700 }) * s, dots = o.info ? z * 1.15 : 0, w = Math.max(nw, sw + dots), h = z + s * 1.02, mast = q * 3.4, gap = q * 1.5, side = h * 0.42;
    if (p.y > H - st.mb || !st.free(p.x - 5, p.y - 5, 10, 10)) return false; let x = NaN, top = 0; const near = clamp(p.x, st.ml * 0.5 + w / 2, W - st.mr * 0.5 - w / 2), spots: [number, number][] = [[Math.abs(near - p.x) > w / 2 ? NaN : near, p.y - mast - h], [p.x + gap + w / 2, p.y - side], [p.x - gap - w / 2, p.y - side], [near, p.y + gap]];
    for (const [sx, sy] of spots) if (sx - w / 2 > 6 && sx + w / 2 < W - 6 && sy > st.mt * 0.6 && sy + h < H - st.mb * 0.5 && st.free(sx - w / 2 - 6, sy - 4, w + 12, h + 8)) { x = sx; top = sy; break; } if (Number.isNaN(x)) return false; const up = top < p.y - mast; st.take(x - w / 2 - 6, top - 4, w + 12, h + (up ? mast + 6 : 8)); st.take(p.x - 6, p.y - 6, 12, 12);
    const far = o.info && f.sim.globe && p.angle > f.sim.globe.range ? 0.62 : 1; c.save(); c.globalAlpha *= Math.max(0.12, was) * far; if (up) { c.beginPath(); c.moveTo(p.x, p.y - 5); c.lineTo(p.x, top + h + 1); c.lineWidth = 3.4; c.strokeStyle = 'rgba(3,11,28,.45)'; c.stroke(); c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.stroke(); } this.dot(c, st, p);
    slam(c, dpr, o.name, x, top + z * 0.8, z, 'sign', { weight: 700, align: 'center' }); const y2 = top + z + s * 0.76; slam(c, dpr, o.sub, x - (sw + dots) / 2, y2, s, o.style, { weight: o.info ? 900 : 700 }); if (o.info) medalDots(c, x - (sw + dots) / 2 + sw + z * 0.3, y2 - s * 0.33, z * 0.115, prefs.medal(p.place)); c.restore(); return true;
  }
  private dot(c: Ctx, st: Stage, p: PinView): void { const r = Math.max(3.4, st.q * 0.52), place = p.kind === 'place'; c.save(); c.beginPath(); c.arc(p.x, p.y, r + 1.4, 0, TAU); c.fillStyle = 'rgba(3,11,28,.5)'; c.fill(); c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); if (place) { c.fillStyle = '#ff4f2b'; c.fill(); } c.lineWidth = 1.7; c.strokeStyle = place ? '#fff' : ICE; c.stroke(); c.restore(); }
  /** Somewhere behind you, or beside: which way, what, and how far. */
  private arrow(c: Ctx, st: Stage, p: PinView, words: boolean, loud = false): void {
    const { W, H, q, dpr } = st, o = this.name(p), m = Math.max(16, q * 2.4), x = clamp(p.x, st.ml * 0.5 + m, W - st.mr * 0.5 - m), y = clamp(p.y, st.mt + m, H - st.mb - m), dir = Math.atan2(p.y - H / 2, p.x - W / 2), r = loud ? q * 2.2 : Math.max(8, q * 1.15); if (!loud && !st.free(x - r, y - r, r * 2, r * 2)) return; st.take(x - r, y - r, r * 2, r * 2);
    c.save(); c.translate(x, y); c.rotate(dir); c.beginPath(); c.moveTo(r, 0); c.lineTo(-r * 0.7, r * 0.86); c.lineTo(-r * 0.3, 0); c.lineTo(-r * 0.7, -r * 0.86); c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(3,11,28,.6)'; c.stroke(); c.fillStyle = loud ? GOLD : p.kind === 'place' ? '#fff' : ICE; c.fill(); c.restore();
    if (!words) return; const z = Math.max(13, q * 2.1), left = x < W / 2, side = Math.abs(Math.cos(dir)) > 0.5, w = slamWidth(o.name, { weight: 700 }) * z, d = `${Math.round(p.angle)}°`, lx = side ? x + (left ? r * 1.7 : -r * 1.7) : clamp(x, st.ml + w / 2, W - st.mr - w / 2), ly = side ? y : y + (y < H / 2 ? r * 2.4 : -r * 2.2), align = side ? (left ? 'left' as const : 'right' as const) : 'center' as const, bx = align === 'left' ? lx : align === 'right' ? lx - w : lx - w / 2;
    if (!st.free(bx - 4, ly - z, w + 8, z * 1.9)) return; st.take(bx - 4, ly - z, w + 8, z * 1.9); c.save(); c.globalAlpha *= 0.92; slam(c, dpr, o.name, lx, ly, z, 'sign', { weight: 700, align }); if (p.kind === 'place') text(c, d, lx, ly + z * 0.86, z * 0.8, { align }); c.restore();
  }
}
/** Who gets to talk first: near ones, and the ring ship. */
const weight = (p: PinView): number => p.angle - (p.kind === 'ring' ? 40 : p.kind === 'moon' ? -10 : 0);
