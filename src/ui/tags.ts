/** Names and prices on the next few things worth hitting: satellites and pickups around the Earth, protected monuments on the Moon, wreckage of yours coming down on the city, and the traffic that is about to arrive. */
import type { HudFrame } from '../contracts.ts';
import { toLevel } from '../sim/globe.ts';
import { satelliteAt } from '../sim/orbital.ts';
import type { LunarTargetDef, PickupType, SimEvent, Vec3 } from '../types.ts';
import { insured } from './format.ts';
import { CALM, GOLD, ICE, RED, cased, clamp, corners, easeOut, type Ctx, type Stage } from './ink.ts';
import { slam, slamWidth, type SlamStyle } from './slam.ts';

const name = (s: string) => s.replace(/ \(.*/, '').toUpperCase();
interface Thing { x: number; y: number; z: number; r: number; d: number; name: string; price: string; style: SlamStyle; }
interface Goal { id: number; x: number; y: number; z: number; r: number; label: string; /** Beside the arrow, where a phone has no room. */ short: string; }
/** What it is worth to go there for it, and what it says over it. */
const WORTH: Partial<Record<PickupType, readonly [number, string, string]>> = { x4: [5, 'EVERYTHING ×4', '×4'], x2: [4, 'EVERYTHING ×2', '×2'], crashbreaker: [4, 'FREE CRASHBREAKER', 'BLAST'], cash: [3, 'CASH', 'CASH'] };
interface Hoop { x: number; y: number; r: number }
interface Wave { lead: number; n: number; at: number; label: string; pos: Vec3; }
/** Seconds a warning stays. */
const WARN = 1.7;

export class Tags {
  private waves: Wave[] = []; private at: Vec3 = [0, 0, 0];
  reset(): void { this.waves.length = 0; this.hand[0] = this.hand[1] = 0; this.goal = null; this.goalA = this.look = 0; }
  on(e: SimEvent, now: number): void { if (e.t === 'wave') { this.waves.push({ lead: e.lead, n: e.n, at: now, label: e.label, pos: [...e.pos] }); if (this.waves.length > 3) this.waves.shift(); } }

  /** Four corners round a thing and its name beside it. No room for the name: nothing at all. What is seen through the ring on our nose has its name outside of it, on a line. */
  private tag(c: Ctx, st: Stage, f: HudFrame, o: Thing, a: number, hoop: Hoop | null = null, /** Its name stands at the one before it already. */ again = false): boolean {
    const { W, H, q, dpr } = st, z = Math.max(14, 2.5 * q); if (!st.project(o.x, o.y, o.z)) return false; const px = st.x, py = st.y, wide = (o.r * 1.25 * H * f.camera.projectionMatrix.elements[5] * 0.5) / st.d, b = Math.max(9, wide); a *= clamp((H * 0.13 - wide) / (H * 0.04)); /* large enough to speak for itself */ if (a <= 0.02) return false; if (px < 8 || px > W - 8 || py < 8 || py > H - 8 || !st.free(px - b, py - b, b * 2, b * 2)) return false;
    const w = Math.max(slamWidth(o.name, { weight: 700 }), slamWidth(o.price)) * z, h = z * (o.price ? 1.95 : 1), clear = (x: number, y: number) => x > 5 && x + w < W - 5 && y > 5 && st.free(x, y, w, h) && !(hoop && x < hoop.x + hoop.r && x + w > hoop.x - hoop.r && y < hoop.y + hoop.r && y + h > hoop.y - hoop.r), through = !!hoop && Math.abs(px - hoop.x) < hoop.r + b && Math.abs(py - hoop.y) < hoop.r + b;
    if (again) { c.save(); c.globalAlpha *= a; c.beginPath(); corners(c, px, py, b, b * 0.36); cased(c, '#fff', 1.7, 'rgba(3,11,28,.5)'); c.restore(); st.take(px - b, py - b, b * 2, b * 2); return true; }
    let y = py - b, x = [px + b + 8, px - b - 8 - w].find((v) => clear(v, y)), line = false; if (x === undefined && through && hoop) { line = true; const r = hoop.x + hoop.r + 12, l = hoop.x - hoop.r - 12 - w, m = clamp(px - w / 2, 8, W - 8 - w); y = py - h / 2; x = (px < hoop.x ? [l, r] : [r, l]).find((v) => clear(v, y)); if (x === undefined) { y = hoop.y - hoop.r - h - 10; if (clear(m, y)) x = m; } } if (x === undefined) return false; const left = x + w / 2 < px, align = line && x < px && x + w > px ? 'center' as const : left ? 'right' as const : 'left' as const, tx = align === 'center' ? x + w / 2 : left ? x + w : x;
    c.save(); c.globalAlpha *= a; c.beginPath(); corners(c, px, py, b, b * 0.36); if (line) { if (align === 'center') { c.moveTo(tx, y + h + 3); c.lineTo(px, py - b); } else { c.moveTo(left ? tx + 6 : tx - 6, y + h / 2); c.lineTo(left ? px - b : px + b, py); } } cased(c, o.style === 'cash' ? '#fff' : o.style === 'alarm' ? RED : ICE, 1.7, 'rgba(3,11,28,.5)'); slam(c, dpr, o.name, tx, y + z * 0.8, z, 'sign', { weight: 700, align }); if (o.price) slam(c, dpr, o.price, tx, y + z * 1.72, z, o.style, { align }); c.restore(); st.take(px - b, py - b, b * 2, b * 2); st.take(x, y, w, h); return true;
  }

  /** Around the Earth: what lies ahead within a few seconds, two at a time. Coins speak for themselves, and nothing is written over them. */
  globe(c: Ctx, st: Stage, f: HudFrame, a: number): void {
    const { sim } = f, g = sim.globe; if (!g || a <= 0) return; const reach = 2600, list: Thing[] = [], p = sim.rocket.pos, near = (b: Vec3): boolean => (b[0] - g.at[0]) ** 2 + (b[1] - g.at[1]) ** 2 + (b[2] - g.at[2]) ** 2 <= reach * reach, add = (b: Vec3, r: number, n: string, price: string, style: SlamStyle) => { const dx = b[0] - g.at[0], dy = b[1] - g.at[1], dz = b[2] - g.at[2]; if (dx * dx + dy * dy + dz * dz > reach * reach) return; const l = toLevel(g, p, b); list.push({ x: l[0], y: l[1], z: l[2], r, d: Math.hypot(dx, dy, dz), name: n, price, style }); };
    for (const s of sim.space?.satellites ?? []) if (!s.ring && !sim.satelliteHit[s.id]) { satelliteAt(s, sim.time, this.at); if (near(this.at)) add(this.at, s.r, name(s.label), insured(s.value), 'cash'); }
    for (const q of sim.space?.pickups ?? []) if (!sim.spaceTaken[q.id] && (q.type === 'fuel' || q.type === 'half')) add([q.x, q.y, q.z], q.r, q.type === 'half' ? 'AVOID' : 'FUEL', q.type === 'half' ? '×½' : `+${Math.round(q.value * 100)}%`, q.type === 'half' ? 'alarm' : 'cool'); // the others say on their face what they are
    const k = st.H * f.camera.projectionMatrix.elements[5] * 0.5; for (const q of sim.space?.pickups ?? []) if (!sim.spaceTaken[q.id] && q.type !== 'fuel' && q.type !== 'half') { const o = this.at; o[0] = q.x; o[1] = q.y; o[2] = q.z; if (!near(o)) continue; const l = toLevel(g, p, o); if (st.project(l[0], l[1], l[2])) { const r = Math.max(st.H * 0.026, (q.r * 0.8 * k) / st.d) * 0.95; if (r < st.H * 0.2) st.take(st.x - r, st.y - r, r * 2, r * 2); } }
    let n = 0, said = ''; for (const o of list.sort((q, r) => q.d - r.d)) if (n < 2 && o.d > 60 && this.tag(c, st, f, o, a * clamp((reach - o.d) / 500) * clamp((o.d - 60) / 160), null, said === o.name)) { n++; said = o.name; }
  }
  /** On the Moon, two at a time: the next one, and the best that is in reach behind it. Then what cannot be seen yet: that there is something behind the ridge. */
  moon(c: Ctx, st: Stage, f: HudFrame, hoop: Hoop): void {
    const { sim } = f, p = sim.rocket.pos, L = sim.space.lunar, dark = p[2] < L.terminatorZ + 200; let next: LunarTargetDef | null = null, best: LunarTargetDef | null = null;
    for (const t of L.targets) { const ahead = p[2] - t.z; if (sim.lunarHit[t.id] || ahead < 60 || ahead > 1900 || t.z < L.terminatorZ !== dark) continue; if (!next || t.z > next.z) next = t; if (!best || t.value > best.value) best = t; }
    for (const t of [next, best === next ? null : best]) if (t) { const ahead = p[2] - t.z; this.tag(c, st, f, { x: t.x, y: t.y + t.h * 0.5, z: t.z, r: Math.max(6, t.r, t.h * 0.5), d: ahead, name: name(t.label), price: insured(t.value), style: 'cash' }, clamp((1900 - ahead) / 400) * clamp((ahead - 60) / 160), hoop); }
    if (!dark) { const far = p[2] - L.terminatorZ; this.tag(c, st, f, { x: 0, y: 130, z: L.terminatorZ, r: 1, d: far, name: 'THE FAR SIDE', price: far > 1400 ? 'NOBODY HAS LOOKED' : 'LIGHTS ARE ON', style: 'cool' }, clamp((far - 300) / 300) * clamp(sim.phaseTime - 3.4), hoop); }
  }
  /** Your own satellites on their way down, with the seconds they still need. */
  falling(c: Ctx, st: Stage, f: HudFrame): void {
    const { sim } = f, z = Math.max(14, 2.5 * st.q); let n = 0; for (const o of sim.orbital) { if (o.landed || o.vel[1] > -1 || o.pos[1] < 8 || n >= 1) continue; const t = o.pos[1] / -o.vel[1]; if (t > 4 || !st.project(o.pos[0], o.pos[1], o.pos[2])) continue; const { x, y } = st, b = clamp((o.r * 1.6 * st.H) / st.d, 9, 40); if (x < 20 || x > st.W - 90 || y < 20 || y > st.H * 0.8) continue; c.save(); c.beginPath(); c.moveTo(x, y - b); c.lineTo(x + b, y); c.lineTo(x, y + b); c.lineTo(x - b, y); c.closePath(); cased(c, ICE, 2); if (st.free(x + b + 6, y - z, z * 3, z * 1.4)) { slam(c, st.dpr, t.toFixed(1), x + b + 7, y + z * 0.36, z * 1.2, t < 1.2 ? 'alarm' : 'cool'); st.take(x + b + 6, y - z, z * 3, z * 1.4); } c.restore(); n++; }
  }
  /** Which of all these things is me: a small wedge over the wreck, the smaller the wreck, the clearer. And where the hand pushes it: chevrons on the ground, running that way. */
  wreck(c: Ctx, st: Stage, f: HudFrame): void {
    const { sim } = f, P = f.push; if (!P || !sim.rocket.live || sim.sinceImpact < (sim.world === 'moon' ? 90 : 24)) return; const { x: X, y: Y, z: Z } = P.at, k = 0.5 * st.H * f.camera.projectionMatrix.elements[5], m = Math.min(1, Math.hypot(P.x, P.y)), dt = Math.min(1, st.dt * 9); this.hand[0] += (P.x - this.hand[0]) * dt; this.hand[1] += (P.y - this.hand[1]) * dt;
    if (!st.project(X, Y + 2.6, Z)) return; const px = st.x, py = st.y, small = clamp((0.17 - (8 * k) / (st.d * st.W)) / 0.07), a = Math.max(small, m > 0.1 ? 0.75 : 0);
    if (a > 0.02 && px > 0 && px < st.W && py > 0 && py < st.H) { const s = Math.max(9, 1.5 * st.q), y = py - s * 1.4 - (CALM ? 0 : Math.abs(Math.sin(st.now * 5)) * s * 0.35); c.save(); c.globalAlpha *= a; c.beginPath(); c.moveTo(px - s, y - s * 0.9); c.lineTo(px, y - s * 0.45); c.lineTo(px + s, y - s * 0.9); c.lineTo(px, y + s * 0.75); c.closePath(); c.lineJoin = 'round'; c.lineWidth = 3.5; c.strokeStyle = 'rgba(3,11,28,.8)'; c.stroke(); c.fillStyle = GOLD; c.fill(); c.restore(); }
    const l = Math.hypot(this.hand[0], this.hand[1]); if (l < 0.12) return; const h = sim.aim ?? 0, C = Math.cos(h), S = Math.sin(h), u = this.hand[0] / l, v = this.hand[1] / l, dx = C * u - S * v, dz = -S * u - C * v, y = sim.world === 'moon' ? Y - 1.4 : Math.max(0.35, Y - 1.4);
    if (!st.project(X + dx * 8, y, Z + dz * 8)) return; const x0 = st.x, y0 = st.y, s0 = Math.min((1.5 * k) / st.d, 6 * st.q), away = st.project(X + dx * 11, y, Z + dz * 11); if (!away) return; const gx = st.x - x0, gy = st.y - y0, g = Math.hypot(gx, gy) || 1, X1 = gx / g, Y1 = gy / g, gap = Math.max(g / 1.4, s0 * 0.78), q = 0.74;
    c.save(); c.lineCap = 'butt'; c.lineJoin = 'miter'; for (let i = 0; i < 3; i++) { // three of them, one behind the other, lit in turn: drawn upright and at arm's length from each other, on the ground they would be flat bars, or all on one spot when they point into the picture
      const s = s0 * (1 - i * 0.12), ax = X1 * s, ay = Y1 * s, x = x0 + X1 * gap * i, Y0 = y0 + Y1 * gap * i * q;
      c.globalAlpha = Math.min(1, l * 1.3) * (CALM ? 0.8 : 0.45 + 0.55 * Math.max(0, Math.sin(st.now * 11 - i * 1.25))); c.beginPath(); c.moveTo(x - ax * 0.45 - ay, Y0 + (-ay * 0.45 + ax) * q); c.lineTo(x + ax * 0.45, Y0 + ay * 0.45 * q); c.lineTo(x - ax * 0.45 + ay, Y0 + (-ay * 0.45 - ax) * q); const t = clamp(s * 0.34, 2.5, 2 * st.q); c.lineWidth = t + 3; c.strokeStyle = 'rgba(3,11,28,.55)'; c.stroke(); c.lineWidth = t; c.strokeStyle = GOLD; c.stroke(); }
    c.restore();
  }
  private hand = [0, 0];
  private goal: Goal | null = null; private look = 0; private goalA = 0; private behind = false;
  /** Where to with it? The best thing within reach: a multiplier, a crashbreaker, cash, a tank that has not gone up yet. Its name over it, or an arrow at the border that points there, in white: gold is what belongs to the wreck. One at a time, and never while something louder is going on. */
  goals(c: Ctx, st: Stage, f: HudFrame, now: number): void {
    const { sim } = f, P = f.push, on = !!P && sim.rocket.live && sim.world !== 'moon' && sim.crashLeft < 12.6 && sim.crashLeft > 1.2; if (!on) { this.goal = null; this.goalA = 0; return; }
    const { x: X, z: Z } = P.at, h = sim.aim ?? 0, C = Math.cos(h), S = Math.sin(h), hx = C * this.hand[0] - S * this.hand[1], hz = -S * this.hand[0] - C * this.hand[1];
    if (now > this.look || now < this.look - 1) { // four times a second is enough
      this.look = now + 0.25; let best: Goal | null = null, top = 0; const E = f.camera.matrixWorld.elements, ex = E[12], ey = E[13], ez = E[14];
      const bait = (x: number, y: number, z: number): boolean => sim.layout.pickups.some((h) => { if (h.type !== 'heartbreaker' || h.stage !== 'crash' || sim.pickupTaken[h.id]) return false; const ax = x - ex, ay = y - ey, az = z - ez, t = ((h.x - ex) * ax + (h.y - ey) * ay + (h.z - ez) * az) / (ax * ax + ay * ay + az * az + 1); return t > 0.05 && t < 0.98 && Math.hypot(ex + ax * t - h.x, ey + ay * t - h.y, ez + az * t - h.z) < 5; }); // nobody is sent through the one that takes half
      const see = (id: number, x: number, y: number, z: number, r: number, w: number, reach: number, label: string, short = label): void => { const dx = x - X, dz = z - Z, d = Math.hypot(dx, dz); if (d > reach || d < 7 || bait(x, y, z)) return; let v = (w / (d + 30)) * (1 + 0.7 * ((dx * hx + dz * hz) / d)); if (this.goal?.id === id) v *= 1.45; if (v > top) { top = v; best = { id, x, y, z, r, label, short }; } };
      for (const p of sim.layout.pickups) if (p.stage === 'crash' && !sim.pickupTaken[p.id] && p.type !== 'heartbreaker' && WORTH[p.type]) see(p.id, p.x, p.y, p.z, 5, WORTH[p.type]![0], 135, WORTH[p.type]![1], WORTH[p.type]![2]);
      for (const s of sim.layout.structures) if (s.explosive && (s.explosive.radius >= 18 || s.explosive.power >= 1) && sim.cellAlive[s.cell0]) see(-1 - s.id, s.x, s.y + s.ny * s.sy * 0.5, s.z, Math.max(3, Math.min(9, s.nx * s.sx * 0.5)), 1.5, 95, name(s.name));
      if ((best as Goal | null)?.id !== this.goal?.id) this.goalA = 0; this.goal = best; const B = best as Goal | null; this.behind = !!B && !P.sees(B.x, B.y, B.z);
    }
    const g = this.goal; if (!g) return; this.goalA = Math.min(1, this.goalA + st.dt * 5); const a = this.goalA * clamp((sim.crashLeft - 1.2) * 2), { W, H, q, dpr } = st, z = Math.max(16, 2.9 * q), w = slamWidth(g.label, { weight: 700 }) * z, V = f.camera.matrixWorldInverse.elements, vx = V[0] * g.x + V[4] * g.y + V[8] * g.z + V[12], vz = V[2] * g.x + V[6] * g.y + V[10] * g.z + V[14], front = st.project(g.x, g.y, g.z), beat = CALM ? 0.5 : 0.5 + 0.5 * Math.sin(now * 6);
    if (front && st.x > W * 0.06 && st.x < W * 0.94 && st.y > H * 0.06 && st.y < H * 0.86) {
      const px = st.x, py = st.y, b = clamp((g.r * 1.2 * H * f.camera.projectionMatrix.elements[5] * 0.5) / st.d, 11, H * 0.12) * (1 + 0.6 * (1 - easeOut(this.goalA)) + 0.06 * beat), y = py - b - z * 0.45, x = clamp(px, st.ml + w / 2, W - st.mr - w / 2);
      if (this.behind) { // behind a house: its name and an arrow that says "there", no frame round a wall
        if (!st.free(x - w / 2, py - z * 1.5, w, z * 1.8)) return; c.save(); c.globalAlpha *= a * 0.9; slam(c, dpr, g.label, x, py - z * 0.5, z, 'sign', { align: 'center', weight: 700 }); c.beginPath(); const t = z * 0.3, v = py - z * 0.1 + beat * z * 0.12; c.moveTo(px - t, v); c.lineTo(px + t, v); c.lineTo(px, v + t * 1.1); c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(3,11,28,.7)'; c.stroke(); c.fillStyle = '#fff'; c.fill(); c.restore(); st.take(x - w / 2, py - z * 1.5, w, z * 1.9); return;
      }
      c.save(); c.globalAlpha *= a; c.beginPath(); corners(c, px, py, b, b * 0.4); cased(c, '#fff', 2.4, 'rgba(3,11,28,.6)'); if (y - z > st.mt && st.free(x - w / 2, y - z, w, z * 1.2)) { slam(c, dpr, g.label, x, y, z, 'sign', { align: 'center', weight: 700 }); st.take(x - w / 2, y - z, w, z * 1.25); } c.restore(); st.take(px - b, py - b, b * 2, b * 2); return;
    }
    // not in the picture: an arrow at the side it lies on
    const word = st.tall ? g.short : g.label, long = slamWidth(word, { weight: 700 }) * z, right = vx > 0, y = H * (st.tall ? 0.42 : 0.5) + (vz > 0 ? H * 0.12 : 0), s = z * 0.62, x = right ? W - st.mr - s : st.ml + s, tx = right ? x - s * 1.5 : x + s * 1.5; if (!st.free(right ? tx - long : x - s, y - z, long + s * 2.5, z * 2)) return;
    c.save(); c.globalAlpha *= a * (0.8 + 0.2 * beat); c.beginPath(); const e = right ? 1 : -1; c.moveTo(x + e * s * 0.7, y); c.lineTo(x - e * s * 0.45, y - s); c.lineTo(x - e * s * 0.1, y); c.lineTo(x - e * s * 0.45, y + s); c.closePath(); c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = 'rgba(3,11,28,.7)'; c.stroke(); c.fillStyle = '#fff'; c.fill(); slam(c, dpr, word, tx, y + z * 0.36, z, 'sign', { align: right ? 'right' : 'left', weight: 700 }); c.restore(); st.take(right ? tx - long : x - s, y - z, long + s * 2.5, z * 2);
  }
  /** "40 CARS": over the one in front, until it is there; at the border with an arrow while they are not in the picture. */
  traffic(c: Ctx, st: Stage, f: HudFrame, now: number): void {
    const { W, H, q, dpr } = st, z = Math.max(17, 3.3 * q); for (const w of this.waves) { // only the warning: once they are in the picture they speak for themselves
      const age = now - w.at; if (age > WARN) continue; const body = f.sim.bodies.find((b) => b.kind === 'vehicle' && b.ref === w.lead); if (body) { w.pos[0] = body.pos[0]; w.pos[1] = body.pos[1]; w.pos[2] = body.pos[2]; } const front = st.project(w.pos[0], w.pos[1] + 4.5, w.pos[2]), label = (w.label || `${w.n} vehicles`).toUpperCase(), sz = Math.min(z, (W * 0.5) / slamWidth(label)), tw = slamWidth(label) * sz, V = f.camera.matrixWorldInverse.elements, P = w.pos, vx = V[0] * P[0] + V[4] * P[1] + V[8] * P[2] + V[12], vz = V[2] * P[0] + V[6] * P[1] + V[10] * P[2] + V[14], side = (front && st.x > W * 0.05 && st.x < W * 0.95) || (!front && Math.abs(vx) < vz * 0.6) ? 0 : vx > 0 ? 1 : -1; /* where they come from: 0 = in the picture, or from behind the lens */ if (side && !f.push) continue; // in a film nobody can go there
      const x = side ? (side > 0 ? W - st.mr - tw / 2 - sz * 0.9 : st.ml + tw / 2 + sz * 0.9) : clamp(front ? st.x : W / 2, st.ml + tw / 2, W - st.mr - tw / 2), y = side ? H * 0.56 : clamp(front ? st.y - sz * 0.8 : H * 0.62, H * 0.3, H * 0.74), a = Math.min(1, age * 7) * clamp((WARN - age) / 0.3); if (!st.free(x - tw / 2, y - sz, tw, sz * 1.5)) continue; st.take(x - tw / 2, y - sz, tw, sz * 1.8);
      c.save(); c.globalAlpha *= a; const pop = 1 + 0.4 * (1 - easeOut(age / 0.18)); slam(c, dpr, label, x, y, sz * pop, 'sign', { align: 'center' }); c.beginPath(); const s = sz * 0.3, hop = CALM ? 0 : Math.abs(Math.sin(now * 7)) * sz * 0.14; if (side) { const ax = x + side * (tw / 2 + sz * 0.3 + hop), ay = y - sz * 0.36, S = s * 1.35; c.moveTo(ax, ay - S); c.lineTo(ax, ay + S); c.lineTo(ax + side * S * 1.1, ay); } else { const dy = y + sz * 0.32 + hop; c.moveTo(x - s, dy); c.lineTo(x + s, dy); c.lineTo(x, dy + s * 1.1); } c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(3,11,28,.7)'; c.stroke(); c.fillStyle = GOLD; c.fill(); c.restore();
    }
  }
}
