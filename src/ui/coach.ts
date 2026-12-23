/**
 * What the hands are told. Keys are explained in the first flight only, one at a time, each until it has done its job once, and nobody is told
 * the same thing for longer than a few seconds. On a touch screen the two
 * controls are drawn under the thumbs: the stick appears where the left one lands, the right one has the only button; what they do is said right above them, and the stick shows the movement.
 */
import type { HudFrame } from '../contracts.ts';
import type { Cockpit } from './cockpit.ts';
import { GOLD, TAU, clamp, easeOut, keycap, text, type Ctx, type Stage } from './ink.ts';
import { STICK_R, burnButton, pad, stickHome } from './input.ts';
import { prefs, type School } from './prefs.ts';
import { slam, slamWidth } from './slam.ts';

type Lesson = 'burn' | 'turn' | 'aim' | 'dive' | 'on' | 'shove';
const KEYS: Record<Lesson, { keys: string[]; word: string; thumb: string; /** Which way the stick shows it: right, down, or round. */ go: readonly [number, number] }> = {
  burn: { keys: ['SPACE'], word: 'BURN', thumb: 'HOLD', go: [0, 0] }, turn: { keys: ['A', 'D'], word: 'TURN', thumb: 'STEER', go: [1, 0] }, aim: { keys: ['A', 'D'], word: 'POINT AT A PLACE', thumb: 'POINT AT A PLACE', go: [1, 0] },
  dive: { keys: ['S'], word: 'DIVE', thumb: 'PULL TO DIVE', go: [0, 1] }, on: { keys: ['W'], word: 'FLY ON', thumb: 'PUSH TO FLY ON', go: [0, -1] }, shove: { keys: ['W', 'A', 'S', 'D'], word: 'SHOVE THE WRECK', thumb: 'SHOVE THE WRECK', go: [1, 1] },
};
/** For a thumb, turned round for people who fly the other way. */
const thumbOf = (l: Lesson): { word: string; go: readonly [number, number] } => { const o = KEYS[l], flip = prefs.invert && (l === 'dive' || l === 'on'); return flip ? { word: l === 'dive' ? 'PUSH TO DIVE' : 'PULL TO FLY ON', go: [0, -o.go[1]] } : { word: o.thumb, go: o.go }; };
/** Seconds of quiet before the first word, and between two; the longest one stays, and how long it then keeps quiet. */
const FIRST = 1.4, PAUSE = 0.5, STAY = 7, REST = 9;

export class Coach {
  private now: Lesson | null = null; private at = 0; private clock = 0; private wait = FIRST; private held: Partial<Record<Lesson, number>> = {}; private gone = 0; private told = new Map<Lesson, number>();
  reset(): void { this.now = null; this.at = this.clock = this.gone = 0; this.wait = FIRST; this.held = {}; this.told.clear(); }
  private learn(l: Lesson): void { prefs.learn({ [l]: true } as Partial<School>); if (this.now === l) { this.gone = this.clock; this.wait = this.clock + PAUSE; } }

  watch(f: HudFrame, dt: number, live: boolean): void {
    this.clock += dt; if (!live) { this.now = null; return; } const { sim } = f, s = prefs.school, k = pad.keys, st = pad.stick, orbit = sim.phase === 'orbit', crash = sim.sinceImpact >= 0 && sim.phase === 'crash', did = (l: Lesson, on: boolean, need: number) => { if (s[l]) return; if (on) this.held[l] = (this.held[l] ?? 0) + dt; if ((this.held[l] ?? 0) >= need) this.learn(l); };
    const nose = orbit && !!sim.globe?.lock && sim.rocket.pitch < -0.16 && !k.down && !(st.active && st.y > 0.2); // going down by itself
    if (orbit) { did('burn', pad.burn && sim.rocket.burning, 0.5); did('turn', k.left || k.right || (st.active && Math.abs(st.x) > 0.3), 0.5); did('aim', !!sim.globe?.lock, 0); did('dive', (prefs.invert ? k.up || (st.active && st.y < -0.3) : k.down || (st.active && st.y > 0.3)) && this.now === 'dive', 0.7); }
    if (orbit && nose) did('on', prefs.invert ? k.down : k.up || (st.active && st.y < -0.3), 0.3); if (crash) did('shove', k.up || k.down || k.left || k.right || st.active, 0.6);
    const order: Lesson[] = orbit && sim.docked ? ['burn'] : orbit && !sim.globe?.falling ? (nose && s.dive ? ['on'] : ['burn', 'turn', 'aim', 'dive']) : crash && sim.rocket.live && !sim.boomReady && sim.sinceImpact > 20 && sim.crashLeft > 6.5 ? ['shove'] : [], next = order.find((l) => !s[l] && (l !== 'dive' || !!sim.globe?.lock) && this.clock > (this.told.get(l) ?? 0)) ?? null; if (this.gone && this.clock - this.gone > 0.3) { this.now = null; this.gone = 0; }
    if (!this.now && next && this.clock > this.wait) { this.now = next; this.at = this.clock; } else if (this.now && !this.gone && (this.now !== next || this.clock - this.at > (this.now === 'shove' || this.now === 'on' ? 3.4 : STAY))) { if (this.now === next) this.told.set(this.now, this.clock + (this.now === 'shove' || this.now === 'on' ? 60 : REST)); this.gone = this.clock; this.wait = this.clock + 0.35; }
  }
  /** A hint is up. */
  get on(): boolean { return !!this.now; }
  /** One line at the lower edge: keys, then what they do. (x = middle, y = baseline) On a touch screen a word right above the thumb it is for. */
  draw(c: Ctx, st: Stage, f: HudFrame, x: number, y: number): void {
    const l = this.now; if (!l) return; const o = KEYS[l], z = Math.max(19, 4 * st.q), age = this.clock - this.at, a = easeOut(age / 0.25) * (this.gone ? 1 - clamp((this.clock - this.gone) / 0.25) : 1); c.save(); c.globalAlpha *= a;
    if (f.touch) {
      const b = burnButton(st.W, st.H, f.inset), burn = l === 'burn'; above(c, st, f, l, (1 - easeOut(age / 0.25)) * 10);
      if (burn && !pad.burn) { const t = (this.clock * 0.9) % 1; c.globalAlpha *= 1 - t; c.beginPath(); c.arc(b.x, b.y, b.r + 2 + 20 * t, 0, TAU); c.lineWidth = 3; c.strokeStyle = GOLD; c.stroke(); } c.restore(); return;
    }
    const word = o.word, keys = prefs.invert && l === 'dive' ? ['W'] : prefs.invert && l === 'on' ? ['S'] : o.keys, cap = z * 1.18, cw = (k: string) => (k.length > 1 ? cap * 2.3 : cap), kw = keys.reduce((n, k) => n + cw(k) + cap * 0.14, 0), size = Math.min(z, (st.W - st.ml - st.mr - kw) / slamWidth(word)), w = kw + (kw ? cap * 0.25 : 0) + slamWidth(word) * size; let cx = x - w / 2;
    c.translate(0, (1 - easeOut(age / 0.25)) * 14); for (const k of keys) { const on = k === 'SPACE' ? pad.burn : k === 'A' ? pad.keys.left : k === 'D' ? pad.keys.right : k === 'W' ? pad.keys.up : pad.keys.down; keycap(c, k, cx, y - cap * 0.86, cw(k), cap, on, false); cx += cw(k) + cap * 0.14; } if (kw) cx += cap * 0.25; slam(c, st.dpr, word, cx, y, size, 'sign'); c.restore(); st.take(x - w / 2 - 6, y - cap, w + 12, cap * 1.4);
  }
  /** Where the knob of the untouched stick is while it shows a movement, -1 to 1. */
  show(): readonly [number, number] { const o = this.now && !this.gone ? thumbOf(this.now).go : null; if (!o) return [0, 0]; const t = this.clock - this.at, w = o[0] && o[1] ? 1 : 0, u = Math.sin(t * 3.4) * 0.55; return w ? [Math.cos(t * 4) * 0.5, Math.sin(t * 4) * 0.5] : o[0] ? [u, 0] : [0, Math.abs(Math.sin(t * 2)) * 0.6 * o[1]]; }
}

/** A word right above the thumb it is for. (down = px it still has to rise) */
function above(c: Ctx, st: Stage, f: HudFrame, l: Lesson, down = 0): void {
  const burn = l === 'burn', p = burn ? burnButton(st.W, st.H, f.inset) : stickHome(st.W, st.H, f.inset), word = thumbOf(l).word, w = slamWidth(word), s = Math.min(Math.max(20, 3.2 * st.q), (st.W * 0.6) / w), x = burn ? Math.min(p.x, st.W - 14 - (w * s) / 2) : Math.max(p.x, 14 + (w * s) / 2); slam(c, st.dpr, word, x, p.y - p.r - 16 + down, s, 'sign', { align: 'center' });
}
/** Figures since GO until what the hands have is no longer said; the coach has a word from then on. */
export const SAID = 1.9;
/** While the run is counted in, and a moment longer: what the hands have. By touch above either thumb, otherwise as keys at the lower edge, where the coach speaks later on. (left = figures until GO, below zero: since; from = where the instruments at the lower left end) */
export function hands(c: Ctx, st: Stage, f: HudFrame, left: number, from: number): void {
  const a = easeOut((3 - left) / 0.5) * clamp((SAID + left) / 0.5); if (a <= 0) return; c.save(); c.globalAlpha *= a; if (f.touch) { above(c, st, f, 'turn'); above(c, st, f, 'burn'); c.restore(); return; }
  const z = Math.max(19, 4 * st.q), cap = z * 1.18, gap = cap * 0.14, parts: [string, number][] = [['W', cap], ['A', cap], ['S', cap], ['D', cap], ['STEER', 0], ['SPACE', cap * 2.3], ['BURN', 0]], wide = (k: number) => parts.reduce((n, [word, w]) => n + (w ? w * k + gap * k : (slamWidth(word) * z + cap * (word === 'STEER' ? 1.1 : 0.25)) * k), 0), k = Math.min(1, (st.W - Math.max(st.ml, from) - st.mr) / wide(1)), y = st.H - st.mb - 1.2 * st.q, x0 = Math.max((st.W - wide(k)) / 2, from); let x = x0;
  for (const [word, w] of parts) if (w) { keycap(c, word, x, y - cap * 0.86 * k, w * k, cap * k, word === 'SPACE' ? pad.burn : word === 'A' ? pad.keys.left : word === 'D' ? pad.keys.right : word === 'W' ? pad.keys.up : pad.keys.down, false); x += (w + gap) * k; } else { slam(c, st.dpr, word, x + cap * 0.12 * k, y, z * k, 'sign'); x += (slamWidth(word) * z + cap * (word === 'STEER' ? 1.1 : 0.25)) * k; }
  c.restore(); st.take(x0 - 6, y - cap, wide(k) + 12, cap * 1.4);
}
/** A ring that leaves a control, one with every figure: this one, now. (t = how far it has come, 0 to 1) */
function beckon(c: Ctx, t: number, x: number, y: number, r: number): void { c.save(); c.globalAlpha *= (1 - t) * 0.9; c.lineWidth = 3; c.strokeStyle = '#fff'; c.beginPath(); c.arc(x, y, r + 26 * easeOut(t), 0, TAU); c.stroke(); c.restore(); }

/** Stick and button. `gauge` draws the fuel round the button; in the crash the button counts down to the crashbreaker instead. */
export function thumbs(c: Ctx, st: Stage, f: HudFrame, gauge: Cockpit, stuck: boolean, shown: readonly [number, number] = [0, 0]): void {
  const { sim } = f, { W, H, dpr, now } = st, home = stickHome(W, H, f.inset), b = burnButton(W, H, f.inset), crashed = sim.sinceImpact >= 0, close = pad.docking, k = pad.stick, x = k.active ? k.ox : home.x, y = k.active ? k.oy : home.y; const left = f.count ?? -9; if (left > 0) { const t = Math.ceil(left) - left; beckon(c, t, x, y, STICK_R); beckon(c, t, b.x, b.y, b.r); } c.save(); c.globalAlpha *= k.active || left > 0 ? 1 : 0.62;
  c.beginPath(); c.arc(x, y, STICK_R, 0, TAU); c.fillStyle = 'rgba(3,11,28,.22)'; c.fill(); c.lineWidth = 3.6; c.strokeStyle = 'rgba(3,11,28,.35)'; c.stroke(); c.lineWidth = 1.8; c.strokeStyle = '#fff'; c.stroke(); c.fillStyle = '#fff'; for (let i = 0; i < 4; i++) { c.save(); c.translate(x, y); c.rotate((i * TAU) / 4); c.beginPath(); c.moveTo(0, -STICK_R + 8); c.lineTo(5.5, -STICK_R + 15); c.lineTo(-5.5, -STICK_R + 15); c.fill(); c.restore(); }
  c.beginPath(); c.arc(x + (k.active ? k.x : shown[0]) * STICK_R, y + (k.active ? k.y : shown[1]) * STICK_R, 23, 0, TAU); c.fillStyle = k.active ? '#fff' : 'rgba(255,255,255,.8)'; c.fill(); c.lineWidth = 2; c.strokeStyle = 'rgba(3,11,28,.35)'; c.stroke(); c.restore();
  if (close) { text(c, 'closer', x, y - STICK_R - 8, 13, { align: 'center' }); text(c, 'roll', x + STICK_R + 8, y + 4, 13); }
  const none = crashed && sim.boomIn < 0 && !sim.boomReady; if (none) return; const ready = crashed && (sim.boomReady || sim.boomIn === 0), lit = ready || (!crashed && pad.burn && sim.rocket.fuel > 0), r = b.r * (ready ? 1 + 0.05 * Math.sin(now * 11) : 1) * (pad.burn ? 0.95 : 1);
  c.save(); c.beginPath(); c.arc(b.x, b.y, r - 8, 0, TAU); c.fillStyle = lit ? GOLD : 'rgba(3,11,28,.34)'; c.fill(); if (!lit) { c.lineWidth = 1.4; c.strokeStyle = 'rgba(255,255,255,.5)'; c.stroke(); }
  if (crashed) { const v = ready ? 1 : clamp(1 - sim.boomIn / (sim.boomOf || 1)); c.lineWidth = 6; c.strokeStyle = 'rgba(3,11,28,.45)'; c.beginPath(); c.arc(b.x, b.y, r - 2, 0, TAU); c.stroke(); c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,.3)'; c.stroke(); c.strokeStyle = GOLD; c.beginPath(); c.arc(b.x, b.y, r - 2, -TAU / 4, -TAU / 4 + TAU * v); c.stroke(); } else gauge.arc(c, st, f, b.x, b.y, r - 2);
  if (crashed && !ready) { slam(c, dpr, String(sim.boomIn), b.x, b.y + r * 0.3, r * 0.9, 'sign', { align: 'center', tabular: true }); const t = Math.max(12, r * 0.25); slam(c, dpr, 'CRASHBREAKER IN', W - st.mr * 0.7, b.y - r - t * 0.7, t, 'sign', { weight: 700, align: 'right' }); } else { const word = crashed ? (stuck ? 'LET GO' : 'BLAST') : 'BURN'; if (!crashed && sim.rocket.fuel <= 0) c.globalAlpha *= 0.35; slam(c, dpr, word, b.x - 1, b.y + r * 0.2, r * (word.length > 4 ? 0.5 : 0.58), lit ? 'ink' : 'sign', { align: 'center' }); }
  c.restore();
}
/** Where the thumbs are: nothing else goes there. */
export function keepThumbs(st: Stage, f: HudFrame): void { const b = burnButton(st.W, st.H, f.inset), q = stickHome(st.W, st.H, f.inset); const word = 20 + Math.max(20, 3.2 * st.q) * 0.8; /* above() */ st.take(b.x - b.r - 4, b.y - b.r - word, b.r * 2 + 8, b.r * 2 + word + 4); st.take(q.x - q.r - 4, q.y - q.r - word, q.r * 2 + 8, q.r * 2 + word + 4); }
