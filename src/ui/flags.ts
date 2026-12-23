/** Price tags on leader lines: Burnout's best idea, applied to real estate. No two ever overlap, and none hangs off the edge of the screen. */
import type { LedgerItem, Vec3 } from '../types.ts';
import { money } from './format.ts';
import { TAU, clamp, easeOut, lerp, text, type Ctx, type Rect, type Stage } from './ink.ts';
import { slam, slamWidth } from './slam.ts';

interface Flag {
  name: string; note: string; count: number; value: number; shown: number; pos: Vec3; born: number; touched: number; life: number; hero: boolean; tour: boolean; /** The tour names what it shows even when the thing itself is behind smoke, a tree or the camera: then the label stands in the corner. */ docked: boolean;
  /** Totalled more than once. */ again: boolean;
  alpha: number; side: 1 | -1; lift: number; pr: number;
  /** Pixels from the anchor up to the top of the text: where it is, and where it wants to be. */
  off: number; goal: number;
  ax: number; ay: number; top: number; bx: number; tw: number; nsz: number; vs: number; k: number;
}
/** In half label heights: closer to the ground first, then higher. */
const STEPS = [0, -1, 1, -2, 2, 3, 4, 5, 6];
/** "Sedan (totalled twice)" is what the ledger says; out loud it is "Sedan, totalled twice". */
const AGAIN = /^(.*) \((totalled .*|now a cube)\)$/;

export class Flags {
  private list: Flag[] = []; private owner = new Map<string, Flag>();
  clear(): void { this.list.length = 0; this.owner.clear(); }

  private add(key: string, now: number, o: Partial<Flag> & Pick<Flag, 'name' | 'value' | 'pos' | 'life'>): Flag {
    const f: Flag = { note: '', count: 1, shown: 0, born: now, touched: now, hero: false, tour: false, docked: false, again: false, alpha: 0, side: 1, lift: 0.6 + (this.owner.size * 0.37) % 0.6, pr: 0, off: NaN, goal: NaN, ax: 0, ay: 0, top: 0, bx: 0, tw: 0, nsz: 0, vs: 0, k: 1, ...o };
    this.owner.set(key, f); this.list.push(f); return f;
  }
  damage(now: number, key: string, label: string, add: number, value: number, pos: Vec3, hero: boolean): void {
    const m = AGAIN.exec(label), name = m ? `${m[1]}, ${m[2]}` : label, f = this.owner.get(key);
    if (f && now - f.touched < f.life + 0.3 && (f.count === 1 || !m)) {
      f.value += add; f.touched = now; if (m && f.name !== name) { f.name = name; f.again = true; f.born = now - 0.1; f.pos = [pos[0], pos[1], pos[2]]; } return;
    }
    for (const o of this.list) if (!o.tour && !o.hero && o.name === name && now - o.touched < 1.8 && Math.hypot(o.pos[0] - pos[0], o.pos[2] - pos[2]) < 75) {
      o.value += value; o.count++; o.touched = now; for (let i = 0; i < 3; i++) o.pos[i] += (pos[i] - o.pos[i]) / o.count; this.owner.set(key, o); return;
    }
    if (this.list.length < 60) this.add(key, now, { name, value, shown: value * 0.35, pos: [pos[0], pos[1], pos[2]], life: hero ? 3 : 2.1, hero, again: !!m });
  }
  tour(now: number, it: LedgerItem): void {
    const key = 't' + it.key; if (this.owner.has(key)) return;
    this.add(key, now, { name: it.label, note: it.note ?? '', value: it.value, pos: [...it.pos], life: 5.5, hero: true, tour: true });
    for (const o of this.list) if (!o.tour) o.touched = Math.min(o.touched, now - o.life);
  }

  /** solid: HUD blocks that a leader line stops at instead of crossing. over: something shouting in the middle, which lines pass behind. max: how many may hang at once. */
  draw(c: Ctx, st: Stage, solid: readonly Rect[], over: Rect | null, max: number): void {
    const { W, H, now, dt } = st, L = this.list, k = st.tall ? st.p : Math.max(st.u, 0.72), first = st.taken.length; let n = 0;
    for (let i = L.length - 1; i >= 0; i--) {
      const l = L[i]; if (now - l.touched > l.life + 0.4) { L.splice(i, 1); for (const [key, o] of this.owner) if (o === l && !l.tour) this.owner.delete(key); continue; }
      l.pr = Math.log10(l.value + 1) + (l.hero ? 1.6 : 0) + (l.again && now - l.born < 1.8 ? 4.6 : 0) + (l.tour ? 20 - (now - l.born) : -(now - l.touched) * 1.2) + (l.alpha > 0.5 ? 1.2 : 0);
    }
    L.sort((a, b) => b.pr - a.pr);
    c.save(); if (over) { c.beginPath(); c.rect(0, 0, W, H); c.rect(over.x, over.y, over.w, over.h); c.clip('evenodd'); }
    for (const l of L) {
      l.shown += (l.value - l.shown) * Math.min(1, dt * 9); if (l.value - l.shown < Math.max(1, l.value * 1e-3)) l.shown = l.value;
      const newest = l.tour && l === L[0], big = newest ? 1.55 : l.hero || l.value > 2e7 ? 1.18 : l.value < 3e4 && !l.again ? 0.86 : 1, title = this.title(l), nw = slamWidth(title, { weight: 700 }), note = newest ? l.note : '';
      l.k = k; l.nsz = Math.min(18.5 * k * big, (W - 40) / nw); l.vs = 25 * k * big; l.tw = Math.max(nw * l.nsz, slamWidth(money(l.value), { tabular: true }) * l.vs); const bh = l.nsz + l.vs * 1.02 + (note ? 19 * k : 0), gap = 8 * k;
      if (l.docked) { const out = l === L[0] ? clamp((l.life + 0.35 - (now - l.touched)) / 0.35) : 0; l.alpha = out ? l.alpha + (out - l.alpha) * Math.min(1, dt * 14) : l.alpha * Math.exp(-dt * 16); if (l.alpha < 0.02) l.alpha = 0; if (out) { st.take(l.bx - 4, l.top - 3, l.tw + 9, bh + 7); n++; } continue; }
      const seen = st.project(l.pos[0], l.pos[1], l.pos[2]), ax = st.x, ground = Math.min(st.y, H + 10), rim = l.tour ? 0.02 : 0.06; let ay = ground; for (const t of solid) if (ax > t.x && ax < t.x + t.w && ay > t.y) ay = t.y;
      let want = n < max && seen && ax > W * rim && ax < W * (1 - rim) && st.y > st.mt && st.y < H * 1.2;
      if (l.alpha < 0.05) l.side = ax + gap + l.tw > W - st.mr && ax - gap - l.tw > st.ml ? -1 : 1;
      l.bx = clamp(l.side > 0 ? ax + gap : ax - gap - l.tw, Math.min(st.ml, 14), Math.max(14, W - Math.min(st.mr, 14) - l.tw)); l.ax = ax; l.ay = ay;
      if (want) {
        const fits = (off: number) => { const top = ground - off; return top >= st.mt && top + bh < Math.min(H - st.mb, ay - 6) && st.free(l.bx - 4, top - 3, l.tw + 9, bh + 7) && st.free(ax - 3, top + bh, 6, ay - top - bh, first); };
        const near = l.lift * 74 * k * big + bh; let goal = l.goal;
        if (!fits(goal)) { goal = NaN; for (const s of STEPS) if (fits(near + s * bh * 0.5)) { goal = near + s * bh * 0.5; break; } }
        if (Number.isNaN(goal)) want = false;
        else { l.goal = goal; l.off = Number.isNaN(l.off) || l.alpha < 0.05 ? goal : l.off + (goal - l.off) * Math.min(1, dt * 9); if (!fits(l.off)) l.off = goal; st.take(l.bx - 4, ground - l.off - 3, l.tw + 9, bh + 7); st.take(ax - 3, ground - l.off + bh, 6, ay - ground + l.off - bh); n++; }
      }
      if (newest && !want && l.alpha < 0.05 && now - l.born > 0.1) { l.docked = true; l.side = 1; l.bx = st.ml; l.top = Math.max(st.mt, H * 0.115); while (l.top < H * 0.4 && !st.free(l.bx - 4, l.top - 3, l.tw + 9, bh + 7)) l.top += 8; l.alpha = 0; l.born = now; continue; }
      const out = clamp((l.life + 0.35 - (now - l.touched)) / 0.35), lost = !want && !st.free(l.bx, ground - l.off, l.tw, bh, first); // whoever lost its spot leaves at once
      l.alpha = want ? l.alpha + (out - l.alpha) * Math.min(1, dt * 14) : lost ? 0 : l.alpha * Math.exp(-dt * 16); if (l.alpha < 0.02) { l.alpha = 0; continue; }
      l.top = ground - l.off; const from = l.top + (ax >= l.bx && ax <= l.bx + l.tw ? bh + 2 : 2), y = lerp(ay, from, easeOut((now - l.born) / 0.16));
      c.save(); c.globalAlpha *= l.alpha; c.strokeStyle = 'rgba(4,8,18,.55)'; c.lineWidth = 4; c.beginPath(); c.moveTo(ax, ay); c.lineTo(ax, y); c.stroke(); c.strokeStyle = l.again ? '#ff9a6b' : '#fff'; c.lineWidth = newest ? 2.4 : 1.7; c.stroke();
      if (ay === ground) { c.fillStyle = c.strokeStyle; c.beginPath(); c.arc(ax, ay, newest ? 4.5 : 3, 0, TAU); c.fill(); } c.restore();
    }
    c.restore();
    for (const l of L) { // text goes over every line, never under one
      const age = now - l.born; if (!l.alpha || age < 0.03) continue; const pop = 1 + 0.35 * (1 - easeOut(age / 0.2)), right = l.side < 0, x = right ? l.bx + l.tw : l.bx, align = right ? 'right' as const : 'left' as const;
      c.save(); c.globalAlpha *= l.alpha; slam(c, st.dpr, this.title(l), x, l.top + l.nsz * 0.86, l.nsz * pop, l.again ? 'alarm' : 'sign', { weight: 700, align }); slam(c, st.dpr, money(l.shown), x, l.top + l.nsz + l.vs * 0.84, l.vs * pop, 'gold', { align, tabular: true });
      if (l === L[0] && l.tour && l.note) { let z = 15 * l.k, w = text(c, l.note, 0, -99, z); if (w > W - 20) { z *= (W - 20) / w; w = W - 20; } text(c, l.note, clamp(right ? x - 2 - w : x + 2, 10, W - 10 - w), l.top + l.nsz + l.vs + 15 * l.k, z, { a: clamp((age - 0.25) * 4) }); } c.restore();
    }
  }
  private title(l: Flag): string { return l.count > 1 ? `${l.count}× ${l.name}` : l.name; }
}
