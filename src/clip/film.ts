/**
 * The cutting room. From a dry run (scout.ts) it picks the moments worth seeing, gives each one shot (or two) and a speed curve, and, as the
 * film plays, places the camera for the next cut with the city as it stands at that instant: clear line of sight, no smoke in the way, the
 * light behind the subject. Used for watching a run and for exporting a clip; live play never comes near it.
 */
import * as THREE from 'three';
import { CITY, SIM_DT, STACK } from '../config.ts';
import type { CityLayout, InputFrame, SimView, Vec3, World } from '../types.ts';
import type { Probe } from '../render/director.ts';
import { SUN_DIR } from '../render/env.ts';
import { VEHICLES } from '../sim/catalog.ts';
import { laneX } from '../sim/city.ts';
import { inDryHills, inWoods } from '../sim/ground.ts';
import { satelliteAt } from '../sim/orbital.ts';
import { type Moment, type MomentKind, Scout, worldOf } from './scout.ts';

const { clamp, lerp, smoothstep: smooth, degToRad: rad } = THREE.MathUtils;

export type ShotKind = 'live' | 'nose' | 'street' | 'tower' | 'roof' | 'drone' | 'long' | 'perch' | 'side' | 'flyby' | 'wing' | 'sat' | 'dock' | 'crane' | 'wheel' | 'kerb';
/** One cut: sim steps [from, to), the instant it is about, and the kinds of shot that suit it, best first. */
export interface Cut { from: number; to: number; hit: number; kinds: readonly ShotKind[]; m: Moment | null; /** Slowest playback, and how fast things run away from the hit. */ lo: number; hi: number }
/** What the camera does this frame. */
export interface Rig { p: THREE.Vector3; look: THREE.Vector3; fov: number; roll: number; /** 0..1, how much blasts shake it. */ shake: number; /** Lens: focus distance in metres, aperture 0 = everything sharp. */ focus: number; aperture: number }
interface Take { kind: ShotKind; score: number; p: THREE.Vector3; /** Metres per real second. */ drift: THREE.Vector3; /** Radians per real second about the subject. */ orbit: number; fov: number; aperture: number; shake: number; /** How the look point follows, 1/s. */ chase: number; at(step: number, sim: SimView, out: THREE.Vector3): void }

/** Which shots suit what. The first one with a clean view wins, unless it was just used. */
const SUITS: Record<MomentKind, readonly ShotKind[]> = {
  visitor: ['side', 'flyby', 'drone'], satellite: ['sat'], dock: ['dock'], flyby: ['flyby', 'wing'], impact: ['nose', 'side'], boom: ['street', 'side', 'drone'], blast: ['perch', 'side', 'long', 'drone'], fall: ['tower', 'perch', 'drone', 'long'],
  crush: ['kerb', 'roof', 'street'], pileup: ['kerb', 'street', 'drone'], ram: ['kerb', 'roof', 'street'], orbital: ['side', 'perch', 'long', 'drone'], ring: ['wheel', 'perch', 'drone'], slam: ['street', 'side', 'drone'], launch: ['perch', 'drone', 'long'], moon: ['side', 'drone'], core: ['crane'],
};
/** Seconds of sim before and after the hit, slowest rate, cruising rate. */
const PACE: Record<MomentKind, [pre: number, post: number, lo: number, hi: number]> = {
  visitor: [0.6, 0.8, 0.09, 1], satellite: [0.42, 0.42, 0.10, 1], dock: [1.0, 0.9, 0.6, 1], flyby: [0.7, 0.9, 0.5, 1], impact: [0.30, 0.95, 0.07, 0.9], boom: [0.24, 0.95, 0.09, 1], blast: [0.28, 0.95, 0.10, 1], fall: [1.15, 0.75, 0.20, 1],
  crush: [0.34, 0.42, 0.16, 1], pileup: [0.5, 0.75, 0.16, 1], ram: [0.34, 0.5, 0.07, 1], orbital: [0.7, 0.9, 0.11, 1], ring: [0.6, 1.2, 0.24, 1], slam: [0.35, 0.8, 0.14, 1], launch: [0.4, 2.1, 0.6, 1], moon: [0.4, 1.3, 0.10, 0.8], core: [0.1, 3, 0.12, 0.8],
};
const mod96 = (v: number) => ((v % 96) + 96) % 96, street = (x: number, z: number, w: number) => { const u = mod96(x + 480), v = mod96(z + 384); return u < w || u > 96 - w || v < w || v > 96 - w; };
/** Where terrain.ts draws houses nothing collides with: outside the grid, not in the woods or the dry hills. */
const offGrid = (x: number, z: number) => z < 394 && z > -1440 && Math.abs(x) < 1248 && (Math.abs(x) > 480 || z < -384) && !inWoods(x, z) && !inDryHills(x, z);
/** Do those houses stand between a camera at a and its subject b? */
export function behindSprawl(a: THREE.Vector3, b: THREE.Vector3): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz), home = offGrid(b.x, b.z) && !street(b.x, b.z, 9);
  if (a.y < 14 && offGrid(a.x, a.z) && (!offGrid(b.x, b.z) || !street(a.x, a.z, 5))) return true;
  for (let s = 0, n = d - (home ? 22 : 4); s < n; s += 4) { const t = s / d, x = a.x + dx * t, z = a.z + dz * t; if (a.y + dy * t < 26 && offGrid(x, z) && !street(x, z, 9)) return true; }
  return false;
}
/** Is a loose body (container, wreck) in the picture's way? */
const bodyInWay = (sim: SimView, a: THREE.Vector3, b: THREE.Vector3, id: number) => {
  const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = Math.hypot(x, y, z) || 1;
  for (const q of sim.bodies) { if (q.hidden || q.id === id || q.kind === 'rocket') continue; const u = q.pos[0] - a.x, v = q.pos[1] - a.y, w = q.pos[2] - a.z, r = Math.max(q.hx, q.hy, q.hz), n = u * u + v * v + w * w; if (n < (r + 1.5) ** 2) return true; const t = (u * x + v * y + w * z) / l; if (t < 0 || t > l * 0.72 || r / t < 0.12) continue; if (n - t * t < (r * 0.6) ** 2) return true; }
  return false;
};
/** Seconds of the closing shot: the total slams, then the end card. */
const TAIL = 3.7;

export class Film {
  readonly scout: Scout; cuts: Cut[] = []; rate = new Float32Array(1).fill(1);
  /** Index of the cut on screen. */
  now = -1; /** True on the first frame of a cut. */ fresh = false;
  private take: Take | null = null; private t = 0; private blind = 0; /** Changes of mind within this cut. */ private redone = 0; private stale = 0; private recent: ShotKind[] = []; private rig: Rig = { p: new THREE.Vector3(), look: new THREE.Vector3(), fov: 45, roll: 0, shake: 1, focus: 100, aperture: 0 };
  private final = false; private s = new THREE.Vector3(); private v = new THREE.Vector3(); private w = new THREE.Vector3(); private v3: Vec3 = [0, 0, 0]; private side = 1;

  /** clip: short, may skip dead time. Otherwise the whole run is shown, dead time at speed. */
  constructor(private layout: CityLayout, frames: readonly InputFrame[], readonly clip: boolean) { this.scout = new Scout(layout, frames); }

  /** Everything up to the impact is planned before the first frame. */
  open(): void { while (!this.scout.done && this.scout.impact < 0) this.scout.work(1e9, this.scout.n + 60); this.plan(); }
  /** Finish the dry run while the opening plays. Blocks only if the audience has caught up. */
  work(step: number, ms = 3): void {
    if (this.final) return; const S = this.scout, late = !S.done && step > S.impact - 90; S.work(late ? 1e9 : ms); if (S.done) this.plan();
  }
  dispose(): void { this.scout.dispose(); }

  // ───────────── the edit ─────────────
  private plan(): void {
    const S = this.scout, n = S.n, clip = this.clip, live = (from: number, to: number, hi = 1): Cut => ({ from, to, hit: -1, kinds: ['live'], m: null, lo: hi, hi }), cuts: Cut[] = []; this.final = S.done;
    const of = (m: Moment, kinds = SUITS[m.kind], k = 1): Cut => { const [pre, post, lo, hi] = PACE[m.kind]; return { from: Math.max(0, m.step - Math.round((pre * k) / SIM_DT)), to: Math.min(n, m.step + Math.round((post * k) / SIM_DT)), hit: m.step, kinds, m, lo, hi }; };
    const hit = S.impact < 0 ? n : S.impact, up = S.moments.filter((m) => (m.world === 'orbit' || m.kind === 'visitor') && m.step < hit), down = S.moments.filter((m) => m.step >= hit && m.world !== 'orbit'), first = down.find((m) => m.step === hit && (m.kind === 'impact' || m.kind === 'moon')) ?? { kind: 'impact' as const, step: hit, pos: [...S.ship(hit, [0, 0, 0])] as Vec3, world: 'city' as World, size: 24, weight: 30, id: -1 };

    // Up there: the best strikes, and the docking.
    const strikes = up.slice(0, clip ? 1 : 6).filter((m) => m.weight > (clip ? 4.5 : 2.5)).sort((a, b) => a.step - b.step); for (const m of strikes) { const c = of(m, undefined, clip ? 0.8 : 1), l = cuts[cuts.length - 1]; if (l && c.from < l.to) c.from = l.to; if (c.to - c.from > 15) cuts.push(c); }
    // The way down: something rushes past the camera, then the last seconds from behind the rocket.
    const dive = Math.max(S.start(S.lunar >= 0 ? 'lunar' : 'approach') + (S.lunar >= 0 ? 200 : 45), 0), flat: Moment = { kind: 'flyby', step: Math.max(dive + 50, hit - (clip ? 118 : 200)), pos: [...S.ship(Math.max(dive + 50, hit - (clip ? 118 : 200)), [0, 0, 0])] as Vec3, world: first.world, size: 30, weight: 5, id: -1 };
    const strike = of(first), dash = clip ? 0.62 : 1.6; if (flat.step < strike.from - 30 && !(clip && strikes.length)) { const c = of(flat, undefined, clip ? 0.75 : 1); if (clip) c.from = flat.step + 2; c.to = Math.min(c.to, strike.from - Math.round(dash / SIM_DT / 2)); cuts.push(c); } if (strike.from - Math.round(dash / SIM_DT) > (cuts[cuts.length - 1]?.to ?? 0) || !clip) cuts.push(live(Math.max(strike.from - Math.round(dash / SIM_DT), cuts[cuts.length - 1]?.to ?? 0), strike.from));
    // First contact: the nose at a crawl, then the same bang from where one can see what it did.
    const split = hit + 6, core = down.find((m) => m.kind === 'core' && m.step < hit + 60); cuts.push({ ...strike, to: split }, { from: split, to: strike.to, hit: hit + 14, kinds: core ? ['drone', 'crane'] : first.world === 'moon' ? ['side', 'drone'] : ['side', 'street', 'drone', 'long'], m: core ?? first, lo: 0.17, hi: strike.hi });

    // Then the best of the rest.
    const end = S.doom >= 0 ? S.doom : S.done ? n : hit + 120; if (S.done) {
      const picks: Cut[] = [], used = new Map<MomentKind, number>(), room = clip ? (S.doom >= 0 ? 1 : 5) : 14, cap: Partial<Record<MomentKind, number>> = { crush: clip ? 1 : 2, pileup: 1, ram: clip ? 1 : 3, fall: clip ? 2 : 4, slam: 1, blast: clip ? 2 : 4, orbital: clip ? 2 : 3, ring: 2, boom: clip ? 1 : 3 }, rest = down.filter((m) => m !== first && m !== core);
      const spend = () => picks.reduce((t, c) => t + this.length(c), 0), budget = clip ? (S.doom >= 0 ? 3.2 : 8.6) : 1e9;
      while (picks.length < room && rest.length) { // repeats of the same kind of picture are worth less and less
        let bi = -1, bs = 0.8; rest.forEach((m, i) => { const u = used.get(m.kind) ?? 0; if (u >= (cap[m.kind] ?? 9)) return; const s = m.weight * 0.72 ** u; if (s > bs) { bs = s; bi = i; } }); if (bi < 0) break;
        const m = rest.splice(bi, 1)[0], c = of(m, undefined, clip ? 0.85 : 1); c.from = Math.max(c.from, strike.to); c.to = Math.min(c.to, end); if (c.hit < c.from + 6 || c.to - c.hit < 12) continue;
        for (const q of picks) { if (q.hit < c.hit) { const mid = Math.round((q.hit * 0.4 + c.hit * 0.6)); if (q.to > c.from) { q.to = Math.max(Math.min(q.to, c.from), Math.min(mid, q.to)); c.from = Math.max(c.from, q.to); } } else if (c.to > q.from) { const mid = Math.round((c.hit * 0.4 + q.hit * 0.6)); c.to = Math.max(Math.min(c.to, q.from), Math.min(mid, c.to)); q.from = Math.max(q.from, c.to); } }
        const ok = (q: Cut) => q.hit - q.from >= 8 && q.to - q.hit >= 12; if (!ok(c) || picks.some((q) => !ok(q)) || spend() + this.length(c) > budget) { if (!ok(c)) continue; if (spend() + this.length(c) > budget) continue; } picks.push(c); used.set(m.kind, (used.get(m.kind) ?? 0) + 1);
      }
      cuts.push(...picks.filter((q) => q.hit - q.from >= 6 && q.to - q.hit >= 8));
    }
    cuts.sort((a, b) => a.from - b.from); for (let i = cuts.length - 1; i > 0; i--) if (cuts[i].from < cuts[i - 1].to) { if (cuts[i - 1].hit >= cuts[i].from) cuts[i].from = cuts[i - 1].to; else cuts[i - 1].to = cuts[i].from; }
    this.cuts = clip ? cuts : this.fill(cuts, S.done ? n : Math.max(n, hit + 1), hit); this.pace(n + 1300);
    if (this.now >= this.cuts.length) this.now = -1;
  }
  /** Watching the whole run: what lies between the highlights is shown too, only faster. */
  private fill(cuts: Cut[], n: number, hit: number): Cut[] {
    const out: Cut[] = []; let at = 0; const S = this.scout, gap = (to: number) => {
      if (to - at < 1) return; const last = out[out.length - 1], mid = at >= hit;
      if (last && to - at < (mid ? 80 : 40)) { last.to = to; at = to; return; }
      out.push(mid ? { from: at, to, hit: -1, kinds: ['drone', 'crane'], m: null, lo: 1, hi: to - at > 240 ? 1.7 : 1.15 } : { from: at, to, hit: -1, kinds: ['live'], m: null, lo: 1, hi: S.phaseAt(at) === 'orbit' && to - at > 150 ? 1.9 : S.phaseAt(at) === 'docking' ? 1.5 : 1.25 }); at = to;
    };
    for (const p of S.phases) if (p.step > 1 && p.step < hit && !cuts.some((c) => c.from <= p.step && c.to >= p.step)) cuts.push({ from: p.step, to: p.step, hit: -1, kinds: ['live'], m: null, lo: 1, hi: 1 }); // never let one stretch run across a change of scenery
    for (const c of cuts.sort((a, b) => a.from - b.from)) { gap(c.from); if (c.to > c.from) { out.push(c); at = c.to; } } gap(n); return out;
  }
  /** Playback speed around the hit of a cut: rush in, slam on the brakes, hang, let go all at once. x = sim seconds from the hit. */
  private curve(c: Cut, x: number): number {
    if (c.hit < 0) return c.hi; const fall = c.m?.kind === 'fall', a = fall ? 0.3 : 0.1, b = fall ? 0.14 : 0.09, z = fall ? 0.3 : 0.24, rush = c.m && c.m.kind !== 'impact' && c.m.kind !== 'dock' ? 1.35 : 1;
    return x < 0 ? lerp(rush, c.lo, smooth(x, -a - 0.02, -0.015)) : lerp(c.lo, c.hi, smooth(x, b, b + z) ** 1.5);
  }
  private length(c: Cut): number { let t = 0; for (let i = c.from; i < c.to; i++) t += SIM_DT / this.curve(c, (i - c.hit) * SIM_DT); return t; }
  private pace(n: number): void { const R = (this.rate = new Float32Array(n + 2).fill(1)); for (const c of this.cuts) for (let i = c.from; i < c.to && i < n; i++) R[i] = this.curve(c, (i - c.hit) * SIM_DT); const D = this.scout.doom; if (D >= 0) R.fill(1, D); }

  /** Sim seconds per real second at a fractional step. */
  speed(step: number): number { const i = Math.max(0, Math.min(this.rate.length - 2, Math.floor(step))); return lerp(this.rate[i], this.rate[i + 1], clamp(step - i, 0, 1)); }
  /** Real seconds until step b. `a` is what frame() is told: one behind the simulation, and at the speeds of an impact a step is a quarter of a second. */
  private left(a: number, b: number): number { let t = 0; for (let s = a + 1; s < b; s++) t += (SIM_DT * Math.min(1, b - s)) / this.speed(s); return t; }
  /** Clips only: the step to jump to when nothing worth showing happens now, else -1. */
  skipTo(step: number): number { if (!this.clip) return -1; for (const c of this.cuts) { if (step < c.from) return c.from; if (step < c.to) return -1; } return this.scout.doom >= 0 ? (step < this.scout.doom ? this.scout.doom : -1) : this.scout.n; }
  /** Length of the finished clip in seconds. */
  get seconds(): number { let t = 0; for (const c of this.cuts) t += this.length(c); return t + (this.scout.doom >= 0 ? (this.scout.n - this.scout.doom) * SIM_DT + TAIL - 0.7 : TAIL); }

  // ───────────── the camera ─────────────
  /** The rig for this frame, or null to leave it to the live camera. `step` is fractional, `dt` real seconds. */
  frame(sim: SimView, step: number, dt: number, probe: Probe, haze: Haze, aspect: number): Rig | null {
    let i = this.now; const C = this.cuts; this.fresh = false; if (sim.phase === 'settled' || sim.doom) { this.take = null; return null; }
    if (i < 0 || step < C[i].from || step >= C[i].to) { i = C.findIndex((c) => step >= c.from && step < c.to); if (i < 0 && this.clip && this.now >= 0) i = this.now; /* between two cuts of a clip: hold until the jump */ if (i !== this.now || i < 0) { this.fresh = i >= 0 || this.take !== null; this.now = i; this.take = null; this.redone = 0; if (i >= 0 && C[i].kinds[0] !== 'live') this.compose(C[i], sim, step, probe, haze, aspect); } }
    const T = this.take; if (i < 0 || !T) return null; this.t += dt; const R = this.rig;
    if (!this.fresh) { T.p.addScaledVector(T.drift, dt); if (T.orbit) { const dx = T.p.x - R.look.x, dz = T.p.z - R.look.z, c = Math.cos(T.orbit * dt), s = Math.sin(T.orbit * dt); T.p.x = R.look.x + dx * c - dz * s; T.p.z = R.look.z + dx * s + dz * c; } }
    T.at(step, sim, this.s); if (this.fresh) R.look.copy(this.s); else R.look.lerp(this.s, 1 - Math.exp(-T.chase * dt)); R.p.copy(T.p); R.shake = T.shake; R.aperture = T.aperture; R.focus = R.p.distanceTo(this.s); R.fov = T.kind === 'flyby' || (T.kind === 'nose' && step < C[i].hit) ? clamp((2 * Math.atan(46 / R.focus) * 180) / Math.PI, 9, T.fov) : T.fov; // the long end first: a clip must not open on an empty sky
    // Something moved into the picture: look for a better place, but not every other frame.
    const d = R.focus, open = probe.ray(sim, R.p.x, R.p.y, R.p.z, this.s.x, this.s.y, this.s.z) * d > d - (C[i].m?.size ?? 40) - 14, seen = open && !(worldOf(sim) === 'city' && behindSprawl(R.p, this.s)) && !bodyInWay(sim, R.p, this.s, C[i].m?.id ?? -1), inside = probe.roof(sim, R.p.x, R.p.y, R.p.z, 1) > -Infinity; this.blind = seen && !inside && (worldOf(sim) === 'moon' || haze.along(R.p, this.s) < 1.25) ? 0 : this.blind + dt; /* smoke that rolls in counts as a wall; up there nothing rolls */ this.stale -= dt;
    if (this.fresh && open && this.blind) { this.stale = 0; this.blind = 9; } // something in the way from the start: look for another place now, before anybody has seen this one
    if (((inside && this.left(step, C[i].to) > 0.35 /* never for the last two frames of a cut */) || (this.blind > 0.45 && C[i].m?.kind !== 'fall' /* what hides a falling tower is the tower */ && this.left(step, C[i].to) > (open ? 1.1 : 0.55 /* a wall is worse than a short shot */))) && this.stale <= 0 && this.redone < 2) { this.compose(C[i], sim, step, probe, haze, aspect, T.kind); this.stale = 0.9; this.blind = 0; this.redone++; const N = this.take as Take | null; if (!N || (!inside && N.p.distanceTo(T.p) < 25)) this.take = T; /* nowhere better: a cut to the same place is only a stutter */ else { this.fresh = true; N.at(step, sim, this.s); R.look.copy(this.s); R.p.copy(N.p); R.fov = N.fov; R.aperture = N.aperture; R.focus = R.p.distanceTo(this.s); R.shake = N.shake; } }
    return R;
  }

  /** Where the subject of a cut is at a given step. */
  private subject(c: Cut, sim: SimView): (step: number, out: THREE.Vector3) => void {
    const S = this.scout, m = c.m, v3 = this.v3, k = m?.kind;
    if (!m) { const d = S.ringFrom >= 0 && c.from < S.ringFrom + S.ring.length / 3 - 60; return d ? (s, o) => { o.fromArray(S.wheel(s, v3)); } : (s, o) => { o.fromArray(S.ship(s, v3)); o.y = clamp(o.y, 6, 60); }; }
    if (k === 'fall') { const f = S.falls.get(m.id); if (f) return (s, o) => { o.fromArray(S.fall(f, s, v3)); o.y = Math.max(o.y - f.half * 0.15 * smooth(s, f.from, m.step), 8); }; }
    if (k === 'crush') { const b = sim.bodies.find((q) => q.id === m.id); if (b) return (s, o) => { o.fromArray(b.pos).lerp(this.w.fromArray(m.pos), 0.25); void s; }; return (_, o) => { o.fromArray(m.pos); }; }
    if (k === 'ring') return (s, o) => { o.fromArray(S.wheel(s, v3)); };
    if (k === 'orbital') { const p = sim.orbital.find((q) => q.id === m.id), v = p ? p.vel : ([0, -200, 0] as Vec3), a: Vec3 = [...m.pos], w: Vec3 = [...v]; return (s, o) => { const t = Math.min(0, (s - m.step) * SIM_DT) * 0.45; o.set(a[0] + w[0] * t, a[1] + w[1] * t + 6, a[2] + w[2] * t); }; }
    if (k === 'satellite') { const d = this.layout.satellites[m.id]; return (s, o) => { satelliteAt(d, Math.min(s, m.step) * SIM_DT, v3); o.fromArray(v3); S.ship(s, v3); this.w.fromArray(v3); o.lerp(this.w, 0.35 * smooth(o.distanceTo(this.w), 260, 60)); }; }
    if (k === 'blast' || k === 'pileup' || k === 'ram' || k === 'launch' || k === 'core' || k === 'dock') return (s, o) => { o.fromArray(m.pos); if (k === 'blast') o.y += m.size * 0.22 * smooth(s, m.step, m.step + 40); };
    if (k === 'impact' && c.from > m.step) return (s, o) => { o.fromArray(S.ship(s, v3)).lerp(this.w.fromArray(m.pos), 0.55); }; // after the bang: what is left of the ship, but not without the place it hit
    return (s, o) => { o.fromArray(S.ship(s, v3)); }; // impact, boom, slam, flyby, moon
  }

  /** Find the best place to stand for this cut, trying the preferred kinds of shot first. */
  private compose(c: Cut, sim: SimView, step: number, probe: Probe, haze: Haze, aspect: number, not?: ShotKind): void {
    const at = this.subject(c, sim), world = worldOf(sim), space = world === 'orbit', S = this.scout, m = c.m, hitStep = c.hit < 0 ? (c.from + c.to) / 2 : c.hit, A = new THREE.Vector3(), H = new THREE.Vector3(), Z = new THREE.Vector3(), dir = new THREE.Vector3(), cam = new THREE.Vector3(); this.t = 0;
    at(step, A); at(hitStep, H); at(c.to - 1, Z); const V = S.vel, k = Math.min(S.n - 1, Math.max(0, Math.round(hitStep) - 2)) * 3; dir.set(V[k], V[k + 1], V[k + 2]); if (m?.kind === 'fall') dir.copy(H).sub(A).setY(0); if (dir.lengthSq() < 4) dir.set(SUN_DIR.x, 0, SUN_DIR.z);
    const size = Math.max(m?.size ?? 40, 5), heading = Math.atan2(-dir.x, -dir.z), sun = Math.atan2(-SUN_DIR.x, -SUN_DIR.z), tall = aspect < 1, dirt = S.dirt, best: { t: Take | null; s: number } = { t: null, s: -1e9 };
    if (world === 'city') this.clutter.survey(this.layout, sim, H);
    /** Vertical field of view that holds `w` metres across and `h` up at distance d. */
    const lens = (h: number, w: number, d: number) => clamp((2 * Math.atan(Math.max(h / 2, w / 2 / aspect) / d) * 180) / Math.PI, 7, 82);
    const offer = (kind: ShotKind, p: THREE.Vector3, o: { fov: number; like: number; drift?: THREE.Vector3; orbit?: number; aperture?: number; shake?: number; chase?: number; near?: number; margin?: number }) => {
      const margin = o.margin ?? Math.min(size * 0.6 + 10, 32), near = o.near ?? 5; let s = o.like - (kind === not ? 1.5 : 0); const r = this.recent.lastIndexOf(kind); if (r >= 0) s -= 0.75 * 0.6 ** (this.recent.length - 1 - r); if (s + 0.43 <= best.s) return; // cannot win: spare the ray casts
      if (!space) {
        if (p.y < 1.2 || (world === 'city' && behindSprawl(p, H)) || bodyInWay(sim, p, H, m?.id ?? -1)) return; if (p.y < 15 && world === 'city') { const b = this.clutter.inTheWay(p, H); if (b > 2) return; s -= b; } if (probe.roof(sim, p.x, p.y, p.z, near) > -Infinity) return;
        const from = this.w; for (const [q, w] of [[H, 1.6], [A, 0.8], [Z, 0.8]] as const) { const d = p.distanceTo(q); from.copy(q); const free = probe.ray(sim, p.x, p.y, p.z, from.x, from.y, from.z) * d; if (free < d - margin) { if (q === H) return; s -= w; } s -= haze.along(p, q) * 1.5; }
        for (let i = 0; i < dirt.length; i += 5) { const when = dirt[i + 4]; if (when < step || when > c.to) continue; const d = Math.hypot(p.x - dirt[i], p.y - dirt[i + 1], p.z - dirt[i + 2]), r = dirt[i + 3]; if (d < r * 1.05 + 3) { s -= kind === 'roof' || kind === 'nose' ? 0.25 : when < hitStep + 8 ? 1.6 : 0.7; } }
        for (const f of S.falls.values()) if (f.cells > 40 && f.to >= step && f.from <= c.to) { const l = f.path.length - 3, d = Math.hypot(p.x - f.path[l], p.z - f.path[l + 2]); if (d < f.half * 0.8 + 14 && p.y < 60) s -= 1.6; }
        const l = Math.hypot(H.x - p.x, H.z - p.z) + 1e-6; s += (((H.x - p.x) * SUN_DIR.x + (H.z - p.z) * SUN_DIR.z) / l) * (kind === 'long' ? 0.2 : 0.42);
      }
      if (s > best.s && world === 'moon') { // nor behind the rim of a crater that fills the lower half of the frame
        const d = p.distanceTo(H), l = Math.hypot(H.x - p.x, H.z - p.z) + 1e-6, t = Math.tan(rad(o.fov) / 2) * 0.35 * d, rx = -(H.z - p.z) / l, rz = (H.x - p.x) / l;
        for (const u of [-0.5, 0, 0.5]) if (probe.ray(sim, p.x, p.y, p.z, lerp(p.x, H.x, 0.35) + rx * u * t * aspect, lerp(p.y, H.y, 0.35) - 0.5 * t, lerp(p.z, H.z, 0.35) + rz * u * t * aspect) < 0.999) s -= 0.4;
      }
      if (not && s > best.s && world === 'city' && (m?.kind === 'boom' || m?.kind === 'blast')) { // a change of mind must be worth it: a clear line to the middle can still be a slit between two houses
        const l = Math.hypot(H.x - p.x, H.z - p.z) + 1e-6, half = Math.tan(rad(o.fov) / 2) * aspect * 0.72 * p.distanceTo(H), rx = -(H.z - p.z) / l, rz = (H.x - p.x) / l; let walls = 0;
        for (const u of [-0.6, -0.25, 0.25, 0.6]) if (probe.ray(sim, p.x, p.y, p.z, lerp(p.x, H.x, 0.72) + rx * u * half, lerp(p.y, H.y, 0.72), lerp(p.z, H.z, 0.72) + rz * u * half) < 0.999) walls++; s -= Math.max(0, walls - 1) * 0.35;
      }
      if (s <= best.s) return; best.s = s; best.t = { kind, score: s, p: p.clone(), drift: o.drift?.clone() ?? new THREE.Vector3(), orbit: o.orbit ?? 0, fov: o.fov, aperture: o.aperture ?? 0, shake: o.shake ?? 0.6, chase: o.chase ?? 9, at: (q, _, out) => at(q, out) };
    };
    const ring = (azs: number[], ds: number[], f: (a: number, d: number, i: number) => void) => { azs.forEach((a, i) => { for (const g of [this.side, -this.side]) for (const d of ds) f(heading + g * rad(a), d, i + (g === this.side ? 0 : 0.3)); }); };
    const around = (q: THREE.Vector3, a: number, d: number, y: number) => cam.set(q.x + Math.sin(a) * d, y, q.z + Math.cos(a) * d), creep = (speed: number, toward = 0) => this.v.set(H.z - cam.z, 0, cam.x - H.x).normalize().multiplyScalar(speed * this.side).addScaledVector(this.s.copy(H).sub(cam).normalize(), toward);

    c.kinds.concat('crane').forEach((kind, rank) => { const like = -rank * 0.55; switch (kind) {
      case 'nose': ring([78, 100, 58, 122], [26, 34, 46], (a, d, i) => { around(H, a, d, Math.max(2.4, H.y + (i % 2 ? 5 : -4))); offer('nose', cam, { fov: lens(30, 46, d), like: like + 1.2 - i * 0.12 - d * 0.006, drift: creep(1.6, 2.2), aperture: 0.6, shake: 1, near: 3.5, margin: 14 }); }); break;
      case 'side': ring([66, 88, 46, 112, 140], [size * 1.7 + 48, size * 2.2 + 74, size + 34], (a, d, i) => { for (const y of [4, H.y * 0.6 + 6, H.y + 26]) { around(H, a, d, Math.max(3, y)); offer('side', cam, { fov: lens(size * 2 + 26, size * 2.6 + 34, d), like: like + 0.6 - i * 0.12 - y * 0.002, drift: creep(3, -2), aperture: 0.12, shake: 0.8 }); } }); break;
      case 'street': ring([180, 170, 188, 150, 205, 25], [46, 72, 104, 34], (a, d, i) => { around(H, a, d, 2.1); offer('street', cam, { fov: lens(size + 34, size * 1.5 + 40, d), like: like + 0.7 - i * 0.08, drift: creep(0.8, 1.2), aperture: 0.25, shake: 1, near: 3, margin: 16 }); }); break;
      case 'tower': { const f = m ? S.falls.get(m.id) : undefined, h = f ? f.half : size; const base = f ? this.layout.structures[f.s] : null, foot = this.v.set(base?.x ?? H.x, 0, base?.z ?? H.z).clone(), top = A.y + h * 0.5; ring([72, 104, 50, 130, 158], [Math.max(38, top * 0.75), Math.max(56, top * 1.15), Math.max(80, top * 1.6)], (a, d, i) => { around(foot, a, d, 2.4); if (cam.distanceTo(Z) < h * 0.9 + 10) return; const reach = cam.distanceTo(A); offer('tower', cam, { fov: clamp(lens(h * 2.5, h * 2.1, reach * 0.9), 34, 78), like: like + 1.0 - i * 0.1, drift: creep(1.2, 0.6), shake: 1, near: 3, margin: h + 12, chase: 5 }); }); break; }
      case 'roof': ring([20, 65, 110, 160], [6.5, 9, 13], (a, d, i) => { around(H, a, d, H.y + 0.6 + d * 0.12); offer('roof', cam, { fov: 48, like: like + 1.1 - i * 0.05 - d * 0.03, drift: creep(0.35, 0.3), aperture: 1, shake: 1, near: 1.6, margin: 5 }); }); break;
      case 'kerb': ring([100, 72, 130, 48, 160], [11, 15, 21, 28], (a, d, i) => { around(H, a, d, H.y > 6 ? H.y + 2 : Math.max(1.5, Math.min(H.y, 3) + 0.4)); offer('kerb', cam, { fov: lens(9, 15, d), like: like + 1.15 - i * 0.06 - Math.abs(d - 15) * 0.02, drift: creep(0.5, 0.25), aperture: 0.7, shake: 1, near: 2.2, margin: 7 }); }); break; // two cars, eye level, long lens
      case 'wheel': ring([172, 160, 190, 90, 60], [150, 110, 200], (a, d, i) => { for (const y of [2.4, 26, 60]) { around(H, a, d, y); offer('wheel', cam, { fov: lens(108, 120, d), like: like + 1 - i * 0.12 - y * 0.004, drift: creep(2, 1), shake: 0.9, chase: 5, margin: STACK.RADIUS + 12 }); } }); break;
      case 'drone': { const d0 = Math.max(96, size * 2.1 + 40) * (tall ? 1.25 : 1); ring([40, 75, 110, 150, 10], [d0, d0 * 1.35], (a, d, i) => { for (const e of [0.42, 0.62, 0.85]) { around(H, a, d * Math.cos(e), H.y * 0.6 + Math.sin(e) * d); offer('drone', cam, { fov: 42, like: like + 0.5 - i * 0.07 - Math.abs(e - 0.5) * 0.8, orbit: 0.055 * this.side, shake: 0.4, chase: 3 }); } }); break; }
      case 'long': for (const x of [-420, -260, -120, 0, 120, 260, 420]) for (const z of [560, 700, 860]) for (const y of [12, 34, 70]) { if (world !== 'city') return; cam.set(x + H.x * 0.4, y, z); const d = cam.distanceTo(H); offer('long', cam, { fov: lens(size * 2.4 + 24, size * 2.8 + 30, d), like: like + 0.5 - Math.abs(x) * 0.0006 - y * 0.003, drift: creep(5), shake: 0.12, chase: 6, aperture: 0.3 }); } break;
      case 'perch': if (world === 'city') for (const s of this.layout.structures) { const top = s.y + s.ny * s.sy, d = Math.hypot(s.x - H.x, s.z - H.z); if (top < 22 || d < 70 || d > 460 || s.mask) continue; const l = Math.max(s.nx * s.sx, s.nz * s.sz) * 0.5; cam.set(s.x + ((H.x - s.x) / d) * l, top + 5, s.z + ((H.z - s.z) / d) * l); offer('perch', cam, { fov: lens(size * 2.2 + 22, size * 2.6 + 28, cam.distanceTo(H)), like: like + 0.75 - Math.abs(d - 210) * 0.0016 - Math.max(0, top - H.y - 60) * 0.004, drift: creep(2.5), shake: 0.35, aperture: 0.25, chase: 5, near: 3 }); } break;
      case 'flyby': ring([176, 168, 186, 150], [60, 110, 170], (a, d, i) => { const q = this.s.copy(H), up = 7 + d * 0.05; cam.set(q.x + Math.sin(a) * d, 0, q.z + Math.cos(a) * d); const t = d / Math.max(80, Math.hypot(dir.x, dir.z)); cam.y = q.y + dir.y * t + up * (i % 2 ? -2.4 : -1.6); cam.x += Math.cos(heading) * 24 * this.side; cam.z -= Math.sin(heading) * 24 * this.side; if (cam.y < 8) cam.y = 8; offer('flyby', cam, { fov: 58, like: like + 1 - i * 0.1, shake: 0.7, chase: 22, near: 8, margin: 60 }); }); break;
      case 'wing': ring([140, 40], [70], (a, d, i) => { around(H, a, d, H.y + 12); offer('wing', cam, { fov: 52, like: like - i * 0.2, shake: 0.8, chase: 20, near: 8, margin: 60, drift: this.v.copy(dir) }); }); break;
      case 'sat': { const r = size; for (const g of [1, -1]) for (const [x, y, z] of [[r + 26, r * 0.4 + 9, -(r + 34)], [r + 16, -(r * 0.3 + 10), -(r * 0.6 + 14)], [r * 1.4 + 40, 14, r + 20]] as const) { cam.set(H.x + x * g, H.y + y, H.z + z); offer('sat', cam, { fov: lens(r * 2.6 + 34, r * 3 + 50, cam.distanceTo(H)), like: like - (x > r + 27 ? 0.4 : 0) + (g === this.side ? 0.1 : 0), shake: 1, drift: this.v.set(-6 * g, 1.5, 3), chase: 12, aperture: 0.3 }); } break; }
      case 'dock': for (const g of [1, -1]) { cam.set(H.x + 62 * g, H.y + 26, H.z + 58); offer('dock', cam, { fov: lens(62, 100, 85), like: like + (g === this.side ? 0.1 : 0), shake: 0.3, drift: this.v.set(-5 * g, -2, -3), chase: 6, aperture: 0.15 }); } break;
      case 'crane': { const d = Math.max(170, size * 2.4) * (tall ? 1.3 : 1); ring([140, 60, 100, 20, 178], [d, d * 1.4], (a, r, i) => { for (const e of m?.kind === 'core' ? [0.3, 0.5] : [0.8, 1.05]) { around(H, a, r * Math.cos(e), H.y * 0.4 + Math.sin(e) * r); offer('crane', cam, { fov: 46, like: like - i * 0.05 - e * 0.3, orbit: 0.04 * this.side, drift: this.v.set(0, 4, 0), shake: 0.5, chase: 3, margin: size + 60 }); } }); break; }
    } });
    this.take = best.t; this.side = -this.side; if (best.t) { this.recent.push(best.t.kind); if (this.recent.length > 6) this.recent.shift(); }
  }
  private clutter = new Clutter();
  /** For debugging and contact sheets. */
  get label(): string { const c = this.cuts[this.now]; return c ? `${c.m?.kind ?? '-'}:${this.take?.kind ?? 'live'}` : '-'; }
}

/** Street furniture, trees and traffic around a subject: x, z, half width, top, bottom (the freeway deck has traffic of its own). Cameras at street level must not stand behind a bus or in a hedge. */
export class Clutter {
  private list: number[] = [];
  survey(L: CityLayout, sim: SimView, c: THREE.Vector3): void {
    const C = this.list, near = (x: number, z: number) => Math.abs(x - c.x) < 170 && Math.abs(z - c.z) < 170; C.length = 0;
    for (const v of L.vehicles) if (!sim.vehicleAwake[v.id]) { const a = v.mode ? laneX(v, sim.time) : 0, x = v.mode && v.axis === 0 ? a : v.x, z = v.mode && v.axis === 2 ? a : v.z; if (near(x, z)) { const s = VEHICLES[v.type], y = v.onDeck ? v.y : 0; C.push(x, z, s.l / 2, y + s.h, y); } }
    for (const b of sim.bodies) if (!b.hidden && (b.pos[1] < 8 || (b.pos[1] < 15 && Math.abs(b.pos[2] - CITY.FREEWAY_Z) < CITY.FREEWAY_W / 2)) && near(b.pos[0], b.pos[2])) C.push(b.pos[0], b.pos[2], Math.max(b.hx, b.hz), b.pos[1] + b.hy, b.pos[1] < 8 ? 0 : b.pos[1] - b.hy);
    for (const p of L.props) if (!sim.propGone[p.id] && near(p.x, p.z)) { const tree = p.type === 'tree' || p.type === 'palm'; C.push(p.x, p.z, tree ? 2.7 * p.scale : 0.6, tree ? 7.8 * p.scale : p.type === 'lamp' || p.type === 'signal' || p.type === 'billboardpost' ? 8.6 : 3, 0); }
  }
  /** 0 = open view, up to 2 = something large in the first few metres, 3 = inside it. */
  inTheWay(p: THREE.Vector3, to: THREE.Vector3): number {
    const C = this.list, l = Math.hypot(to.x - p.x, to.z - p.z) || 1, dx = (to.x - p.x) / l, dz = (to.z - p.z) / l; let worst = 0;
    for (let i = 0; i < C.length; i += 5) {
      const x = C[i] - p.x, z = C[i + 1] - p.z, r = C[i + 2]; if (C[i + 3] < p.y - 0.4 || C[i + 4] > p.y + 0.6) continue; if (x * x + z * z < (r + 1.4) ** 2) return 3;
      const along = x * dx + z * dz; if (along < 0 || along > Math.min(l - 6, 26)) continue; const off = Math.abs(x * dz - z * dx); if (off < r + along * 0.12) worst = Math.max(worst, Math.min(2, (r * 5) / along));
    }
    return worst;
  }
  /** How much of the picture is taken by things standing about within 45 m of the lens, beside the line of sight too: a hedge in the corner is a black blob in the corner. half = tangent of half the horizontal angle of view. */
  foreground(p: THREE.Vector3, to: THREE.Vector3, half: number): number {
    const C = this.list, l = Math.hypot(to.x - p.x, to.z - p.z) || 1, dx = (to.x - p.x) / l, dz = (to.z - p.z) / l, fall = (to.y - p.y) / l; let sum = 0;
    for (let i = 0; i < C.length; i += 5) {
      const x = C[i] - p.x, z = C[i + 1] - p.z, r = C[i + 2], along = x * dx + z * dz; if (along < 1 || along > Math.min(l - 8, 45)) continue; if (Math.abs(x * dz - z * dx) > along * half + r || C[i + 3] < p.y + (fall - half * 0.5) * along || C[i + 4] > p.y + 0.6) continue;
      const share = r / (along * half); if (share > 0.05) sum += share;
    }
    return Math.min(2, sum);
  }
}

/** Remembers where smoke has been made, so that cameras can stay out of it. */
export class Haze {
  private a = new Float32Array(5 * 96); private n = 0; private clock = 0;
  reset(): void { this.a.fill(0); this.n = 0; this.clock = 0; }
  tick(dt: number): void { this.clock += dt; }
  puff(p: readonly number[], r: number): void { const i = (this.n++ % 96) * 5; this.a.set([p[0], p[1], p[2], r, this.clock], i); }
  /** Rough optical depth between two points, 0 = clear. Smoke rises, spreads, leans with the wind and thins out. */
  along(a: THREE.Vector3, b: THREE.Vector3): number {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz || 1, l = Math.sqrt(l2), A = this.a; let sum = 0;
    for (let i = 0; i < A.length; i += 5) {
      const r0 = A[i + 3]; if (!r0) continue; const age = this.clock - A[i + 4], live = Math.exp(-age / 14); if (live < 0.05) continue; const r = r0 + Math.min(20, age * 2.2), x = A[i] - 1.6 * age, y = A[i + 1] + Math.min(60, 4.5 * age) * 0.6 + r * 0.3, z = A[i + 2] + 0.5 * age;
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / l2, 0, 1), d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y, a.z + dz * t - z); if (d > r) continue;
      sum += live * (1 - (d / r) ** 2) * (t < 0.98 || r < l * 0.5 ? 1 : 0.4) * Math.min(1, r / 30);
    }
    return sum;
  }
}
