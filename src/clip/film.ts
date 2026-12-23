/**
 * The cutting room. From a dry run (scout.ts) it knows everything that is going to happen, picks what is worth seeing, gives each moment one shot and a speed curve, and, as the film plays, places the camera for
 * the next cut with the place as it stands at that instant. What a film shows: out of space into the street in the first two seconds, the last moment before the hit through somebody's windscreen, the hit from the side,
 * the wreck from a lens that skims the asphalt beside it, then the best of the rest, and the total. Every camera stands where a person or a car could be. For replays and clips; live play never comes near it.
 */
import * as THREE from 'three';
import { SHIP, SIM_DT, STACK } from '../config.ts';
import { clamp, damp, lerp, rad, smooth } from '../render/director/math.ts';
import type { Haze } from '../render/director/haze.ts';
import { type Probe, walled } from '../render/director/probe.ts';
import type { Street } from '../render/director/street.ts';
import { LIGHT } from '../render/light/index.ts';
import { rubbleAt } from '../render/rubble.ts';
import { VEHICLES } from '../sim/catalog.ts';
import { laneX } from '../sim/city.ts';
import { toLevel } from '../sim/globe.ts';
import { satelliteAt } from '../sim/orbital.ts';
import type { InputFrame, PlaceLayout, SimView, Start, Vec3, World } from '../types.ts';
import { type Moment, type MomentKind, Scout, worldOf } from './scout.ts';

/** live: the camera of the game. dash: through a windscreen. gutter: a hand above the asphalt, looking up the street. close: beside the ship. track: skims along beside the wreck. foot: at the foot of what falls. kerb: two cars, eye level. stand: further off. */
export type ShotKind = 'live' | 'dash' | 'gutter' | 'close' | 'track' | 'foot' | 'kerb' | 'stand' | 'air' | 'sat' | 'side' | 'crane';
/** One cut: sim steps [from, to), the instant it is about, and the kinds of shot that suit it, best first. */
export interface Cut { from: number; to: number; hit: number; kinds: readonly ShotKind[]; m: Moment | null; /** Slowest playback, and how fast things run away from the hit. */ lo: number; hi: number }
/** What the camera does this frame. */
export interface Shot { p: THREE.Vector3; look: THREE.Vector3; fov: number; /** 0..1, how much blasts shake it. */ shake: number; /** Lens: focus distance in metres, aperture 0 = everything sharp. */ focus: number; aperture: number }
type At = (step: number, sim: SimView, out: THREE.Vector3) => void;
interface Take { kind: ShotKind; /** Vertical degrees, or metres that have to fit across: then the lens opens as the thing comes closer. */ fov: number; fit?: number; aperture: number; shake: number; /** How the look point follows, 1/s. */ chase: number; /** Where the camera is, t seconds of the audience after the cut. */ place(step: number, sim: SimView, t: number, out: THREE.Vector3): void; at: At }

/** Which shots suit what. The first one with a clean view wins, unless it was just used. */
const SUITS: Record<MomentKind, readonly ShotKind[]> = {
  visitor: ['stand', 'air'], satellite: ['sat'], dock: ['live'], flyby: ['dash', 'gutter'], impact: ['close', 'gutter', 'stand'], boom: ['gutter', 'track', 'stand'], blast: ['stand', 'gutter', 'foot', 'air'], fall: ['foot', 'stand', 'air'],
  crush: ['kerb', 'gutter'], pileup: ['dash', 'kerb', 'gutter'], ram: ['kerb', 'gutter'], orbital: ['stand', 'foot', 'air'], ring: ['stand', 'air'], slam: ['track', 'gutter', 'close'], launch: ['stand', 'air'], moon: ['side', 'air'], core: ['crane'], wave: ['kerb', 'dash', 'gutter'],
};
/** Seconds of sim before and after the hit, slowest rate, cruising rate. */
const PACE: Record<MomentKind, [pre: number, post: number, lo: number, hi: number]> = {
  visitor: [0.6, 0.8, 0.12, 1], satellite: [0.42, 0.42, 0.12, 1], dock: [1, 0.9, 0.6, 1], flyby: [0.36, 0.03, 0.14, 0.5], impact: [0, 0.3, 0.1, 0.3], boom: [0.2, 1, 0.16, 1], blast: [0.3, 1.05, 0.16, 1], fall: [1.2, 0.8, 0.3, 1], crush: [0.34, 0.5, 0.26, 1], pileup: [0.45, 0.85, 0.3, 1],
  ram: [0.34, 0.6, 0.2, 1], orbital: [0.7, 0.9, 0.14, 1], ring: [0.6, 1.2, 0.3, 1], slam: [0.3, 0.8, 0.18, 1], launch: [0.4, 2.1, 0.6, 1], moon: [0.4, 1.3, 0.1, 0.8], core: [0.1, 3, 0.12, 0.8], wave: [1, 0.9, 0.28, 1],
};
const DT = SIM_DT, steps = (seconds: number) => Math.round(seconds / DT);
/** Seconds of the closing shot: the total slams, then the end card. */
const TAIL = 3.7, /** A clip shorter than this looks like a mistake. */ LEAST = 16;

export class Film {
  readonly scout: Scout; cuts: Cut[] = []; rate = new Float32Array(1).fill(1);
  /** Index of the cut on screen. */ now = -1; /** True on the first frame of a cut. */ fresh = false;
  private take: Take | null = null; private t = 0; private blind = 0; private seen = 0; private bus = false; private turn = new THREE.Quaternion(); /** Changes of mind within this cut. */ private redone = 0; private rest = 0; private recent: ShotKind[] = []; private side = 1; private planned = false; private final = false; private wide = 1.78; /** What the best place for this cut was worth, taken or not. */ score = 0;
  private rig: Shot = { p: new THREE.Vector3(), look: new THREE.Vector3(), fov: 45, shake: 1, focus: 100, aperture: 0 }; private s = new THREE.Vector3(); private v = new THREE.Vector3(); private w = new THREE.Vector3(); private v3: Vec3 = [0, 0, 0];

  /** clip: short, may skip dead time. Otherwise the whole run is shown, dead time at speed. */
  constructor(from: Start | PlaceLayout, frames: readonly InputFrame[], readonly clip: boolean) { this.scout = new Scout(from, frames); }

  /** The first frame is about to be shown. */
  open(): void { this.scout.work(this.clip ? 1e9 : 12); this.plan(); }
  /** Go on with the dry run while the opening plays: it is far ahead of the audience nearly always, and only if they are about to catch up do they wait. */
  work(step: number, ms = 4): void {
    if (this.final) return; const S = this.scout; S.work(!S.done && step > (S.impact < 0 ? S.n : S.impact) - 60 ? 1e9 : ms); if (S.done || (!this.planned && S.impact >= 0)) this.plan();
  }
  dispose(): void { this.scout.dispose(); }

  // ───────────── the edit ─────────────
  private plan(): void {
    const S = this.scout, n = S.n, clip = this.clip, cuts: Cut[] = [], live = (from: number, to: number, hi = 1): Cut => ({ from, to, hit: -1, kinds: ['live'], m: null, lo: hi, hi }); this.final = S.done; if (S.impact < 0) { this.cuts = []; this.pace(n + 1300); return; } this.planned = true;
    const of = (m: Moment, k = 1): Cut => { const [pre, post, lo, hi] = PACE[m.kind]; return { from: Math.max(0, m.step - steps(pre * k)), to: Math.min(n, m.step + steps(post * k)), hit: m.step, kinds: SUITS[m.kind], m, lo, hi }; };
    const hit = S.impact, moon = S.lunar >= 0, up = S.moments.filter((m) => (m.world === 'orbit' || m.kind === 'visitor') && m.step < hit), down = S.moments.filter((m) => m.step >= hit && m.world !== 'orbit'), here = [...S.ship(hit, [0, 0, 0])] as Vec3, first = down.find((m) => m.step === hit && (m.kind === 'impact' || m.kind === 'moon')) ?? { kind: 'impact' as const, step: hit, pos: here, world: 'city' as World, size: SHIP.LENGTH, weight: 30, id: -1 };

    // Up there: the best strikes, if there were any.
    for (const m of up.filter((q) => q.kind !== 'dock' && q.weight > (clip ? 4.5 : 2.5)).slice(0, clip ? 1 : 5).sort((a, b) => a.step - b.step)) { const c = of(m, clip ? 0.85 : 1), l = cuts[cuts.length - 1]; if (l && c.from < l.to) c.from = l.to; if (c.to - c.from > 15) cuts.push(c); }
    // The fall: the planet becomes a city. That is the first thing a clip shows. Then the last moment through a windscreen.
    const after = cuts[cuts.length - 1]?.to ?? 0, eyes = moon ? hit - steps(0.2) : Math.max(after, hit - steps(PACE.flyby[0])), gate = moon ? Math.max(after, hit - steps(clip ? 2.2 : 4)) : Math.max(after, S.arrive - steps(clip ? 0.5 : 1.2), 0); let land = eyes; if (clip && !moon) for (land = Math.max(gate, S.arrive); land < eyes && S.ship(land, this.v3)[1] * S.layout.def.squeeze > 8_500; ) land++; // until the town fills the picture
    if (land - gate > 10) cuts.push(live(gate, land, clip && !moon ? 1.2 : 1)); if (!moon) cuts.push({ from: eyes, to: hit + 2, hit, kinds: SUITS.flyby, m: { ...first, kind: 'flyby' }, lo: PACE.flyby[2], hi: PACE.flyby[3] });
    // First contact from the side, at a crawl; then along with the wreck.
    const core = down.find((m) => m.kind === 'core' && m.step < hit + 60), run = moon ? steps(1.3) : steps(clip ? 1.35 : 1.7); if (moon) cuts.push({ ...of(first), kinds: core ? ['side', 'crane'] : ['side', 'air'], m: core ?? first });
    else cuts.push({ from: hit + 2, to: hit + 20, hit: hit + 5, kinds: SUITS.impact, m: first, lo: 0.1, hi: 0.26 }, { from: hit + 20, to: Math.min(n, hit + run), hit: -1, kinds: ['track', 'gutter'], m: first, lo: 0.5, hi: 0.62 });

    // Then the best of the rest.
    const begin = cuts[cuts.length - 1].to, end = S.doom >= 0 ? S.doom : S.done ? n : begin, high = (m: Moment) => { const b = S.layout.structures[S.falls.get(m.id)?.s ?? -1]; return b ? b.ny * b.sy : 0; }; if (S.done) {
      const picks: Cut[] = [], used = new Map<MomentKind, number>(), room = clip ? (S.doom >= 0 ? 1 : 5) : 12, cap: Partial<Record<MomentKind, number>> = { crush: 1, pileup: 1, wave: 1, ram: clip ? 1 : 3, fall: clip ? 1 : 4, slam: 1, blast: clip ? 2 : 4, orbital: clip ? 2 : 3, ring: 2, boom: clip ? 1 : 3 }, rest = down.filter((m) => m !== first && m !== core && m.step > begin + 8 && !(clip && m.kind === 'fall' && high(m) > 160)) /* the tallest ones fit into no street on their way down, and nobody laughs */;
      const spent = () => picks.reduce((t, c) => t + this.length(c), 0), budget = clip ? (S.doom >= 0 ? 3.2 : 8.8) : 1e9, ok = (q: Cut) => q.hit - q.from >= 8 && q.to - q.hit >= 12;
      while (picks.length < room && rest.length) { // repeats of the same kind of picture are worth less and less
        let bi = -1, bs = clip ? 3.4 : 1.2; rest.forEach((m, i) => { const u = used.get(m.kind) ?? 0; if (u >= (cap[m.kind] ?? 9)) return; const s = m.weight * 0.72 ** u; if (s > bs) { bs = s; bi = i; } }); if (bi < 0) break;
        const m = rest.splice(bi, 1)[0], c = of(m, clip ? 0.9 : 1), keep = picks.map((q) => [q, q.from, q.to] as const); c.from = Math.max(c.from, begin); c.to = Math.min(c.to, end); if (!ok(c)) continue;
        for (const q of picks) { if (q.hit < c.hit) { if (q.to > c.from) { const mid = Math.round(q.hit * 0.4 + c.hit * 0.6); q.to = Math.max(Math.min(q.to, c.from), Math.min(mid, q.to)); c.from = Math.max(c.from, q.to); } } else if (c.to > q.from) { const mid = Math.round(c.hit * 0.4 + q.hit * 0.6); c.to = Math.max(Math.min(c.to, q.from), Math.min(mid, c.to)); q.from = Math.max(q.from, c.to); } }
        if (!ok(c) || picks.some((q) => !ok(q)) || spent() + this.length(c) > budget) { for (const [q, a, b] of keep) { q.from = a; q.to = b; } continue; } picks.push(c); used.set(m.kind, (used.get(m.kind) ?? 0) + 1);
      }
      cuts.push(...picks); // The rest of the time belongs to the wreck, seen the way the player saw it: where most gets broken, and slower the less there is.
      if (clip && S.doom < 0) {
        let need = LEAST - TAIL - cuts.reduce((t, c) => t + this.length(c), 0); const gaps: [number, number][] = [], P = [...picks].sort((a, b) => a.from - b.from); for (let i = 0, at = begin; i <= P.length; i++) { const to = P[i]?.from ?? n; if (to - at > 36) gaps.push([at, to]); at = P[i]?.to ?? n; }
        const all = gaps.reduce((t, g) => t + g[1] - g[0], 0) * DT, hi = clamp(all / Math.max(need, 0.1), 0.34, 0.9); for (const [a, b] of gaps.sort((p, q) => q[1] - q[0] - p[1] + p[0])) { if (need < 0.7) break; const len = Math.min(b - a, steps(need * hi)), at = S.busiest(a, b, len), q = S.travel(at, at + len) < 7 ? S.dearest(at, at + len) : null, c: Cut = q ? { from: at, to: at + len, hit: q.step, kinds: SUITS.pileup, m: { kind: 'pileup', step: q.step, pos: q.pos, world: 'city', size: 22, weight: 0, id: -1 }, lo: 0.3, hi } : live(at, at + len, hi); /* it lies still: then where the money is lost */ cuts.push(c); need -= this.length(c); }
      }
    }
    cuts.sort((a, b) => a.from - b.from); for (let i = cuts.length - 1; i > 0; i--) if (cuts[i].from < cuts[i - 1].to) { if (cuts[i - 1].hit >= cuts[i].from) cuts[i].from = cuts[i - 1].to; else cuts[i - 1].to = cuts[i].from; }
    this.cuts = clip ? cuts : this.fill(cuts, S.done ? n : Math.max(n, begin)); this.pace(n + 1300); if (this.now >= this.cuts.length) this.now = -1;
  }
  /** Watching the whole run: what lies between the highlights is shown too, through the player's camera and a little faster. */
  private fill(cuts: Cut[], n: number): Cut[] {
    const out: Cut[] = [], S = this.scout; let at = 0; const gap = (to: number) => {
      if (to - at < 1) return; const last = out[out.length - 1]; if (last && to - at < 45) { last.to = to; at = to; return; }
      const p = S.phaseAt(at), long = to - at; out.push({ from: at, to, hit: -1, kinds: ['live'], m: null, lo: 1, hi: at >= S.impact ? (long > 240 ? 1.6 : 1.15) : p === 'orbit' ? clamp(long / 330, 1, 3.2) : p === 'docking' ? 1.6 : p === 'approach' ? clamp(long / 210, 1, 1.6) : 1 }); at = to;
    };
    for (const p of S.phases) if (p.step > 1 && p.step < S.impact && !cuts.some((c) => c.from <= p.step && c.to >= p.step)) cuts.push({ from: p.step, to: p.step, hit: -1, kinds: ['live'], m: null, lo: 1, hi: 1 }); // never let one stretch run across a change of scenery
    for (const c of cuts.sort((a, b) => a.from - b.from)) { gap(c.from); if (c.to > c.from) { out.push(c); at = c.to; } } gap(n); return out;
  }
  /** Playback speed around the hit of a cut: rush in, slam on the brakes, hang, let go all at once. x = sim seconds from the hit. */
  private curve(c: Cut, x: number): number {
    if (c.hit < 0) return c.hi; const k = c.m?.kind, fall = k === 'fall', a = fall ? 0.3 : k === 'flyby' ? 0.2 : 0.1, b = fall ? 0.14 : 0.09, z = fall ? 0.3 : 0.24, rush = k === 'flyby' ? c.hi : k && k !== 'impact' && k !== 'dock' ? 1.3 : 1;
    return x < 0 ? lerp(rush, c.lo, smooth(x, -a - 0.02, -0.015)) : lerp(c.lo, c.hi, smooth(x, b, b + z) ** 1.5);
  }
  private length(c: Cut): number { let t = 0; for (let i = c.from; i < c.to; i++) t += DT / this.curve(c, (i - c.hit) * DT); return t; }
  private pace(n: number): void { const R = (this.rate = new Float32Array(n + 2).fill(1)); for (const c of this.cuts) for (let i = c.from; i < c.to && i < n; i++) R[i] = this.curve(c, (i - c.hit) * DT); const D = this.scout.doom; if (D >= 0) R.fill(1, D); }

  /** Sim seconds per real second at a fractional step. */
  speed(step: number): number { const i = Math.max(0, Math.min(this.rate.length - 2, Math.floor(step))); return lerp(this.rate[i], this.rate[i + 1], clamp(step - i, 0, 1)); }
  /** Real seconds until step b. */
  private left(a: number, b: number): number { let t = 0; for (let s = a + 1; s < b; s++) t += (DT * Math.min(1, b - s)) / this.speed(s); return t; }
  /** Clips only: the step to jump to when nothing worth showing happens now, else -1. */
  skipTo(step: number): number { if (!this.clip) return -1; for (const c of this.cuts) { if (step < c.from) return c.from; if (step < c.to) return -1; } return this.scout.doom >= 0 ? (step < this.scout.doom ? this.scout.doom : -1) : this.scout.n; }
  /** Length of the finished clip in seconds. */
  get seconds(): number { let t = 0; for (const c of this.cuts) t += this.length(c); return t + (this.scout.doom >= 0 ? (this.scout.n - this.scout.doom) * DT + TAIL - 0.7 : TAIL); }

  // ───────────── the camera ─────────────
  /** The shot for this frame, or null to leave it to the live camera. `step` is fractional, `dt` seconds of the audience. */
  frame(sim: SimView, step: number, dt: number, probe: Probe, street: Street, haze: Haze, aspect: number): Shot | null {
    let i = this.now; const C = this.cuts, R = this.rig; this.fresh = false; this.wide = aspect; if (sim.doom) { this.take = null; return null; } if (sim.phase === 'settled') return this.take ? R : null; // over: hold the last picture until the round or the total begins
    if (i < 0 || step < C[i].from || step >= C[i].to) { i = C.findIndex((c) => step >= c.from && step < c.to); if (i < 0 && this.clip && this.now >= 0) i = this.now; /* between two cuts of a clip: hold until the jump */ if (i !== this.now || i < 0) { this.fresh = i >= 0 ? this.take !== null || C[i].kinds[0] !== 'live' || this.clip : this.take !== null; this.now = i; this.take = null; this.redone = 0; this.rest = 0.4; if (i >= 0 && C[i].kinds[0] !== 'live') this.compose(C[i], sim, step, probe, street, haze, aspect); } }
    const T = this.take; if (i < 0 || !T) return null; this.t += dt; T.at(step, sim, this.s); if (this.fresh) R.look.copy(this.s); else R.look.lerp(this.s, 1 - Math.exp(-T.chase * dt)); T.place(step, sim, this.t, R.p); this.set(T, dt);
    // Something moved into the picture: look for a better place, but not every other frame, and not for the last two of a cut.
    const c = C[i], d = R.focus, size = c.m?.size ?? 30, wall = probe.roof(sim, R.p.x, R.p.y, R.p.z, 0.4) > -Infinity || this.swallowed(sim, R.p), road = T.kind !== 'dash' && T.kind !== 'live' && worldOf(sim) === 'city'; if (road && this.seen++ % 6 === 0) { street.survey(sim.layout, sim, R.p.x, R.p.z, 40); this.bus = street.between(R.p, this.s) > 0.9; } const open = !(road && this.bus) /* a truck that was thrown at the lens fills the picture for a moment, not for the rest of the shot */ && probe.ray(sim, R.p.x, R.p.y, R.p.z, this.s.x, this.s.y, this.s.z) * d > d - size * 0.6 - 8; this.blind = open && !wall && (c.m?.kind === 'impact' /* the ball of fire is what we came for */ || haze.along(R.p, this.s) < 1.5) ? 0 : this.blind + dt; this.rest -= dt;
    if (((wall && this.left(step, c.to) > 0.3) || (this.blind > 0.4 && c.m?.kind !== 'fall' /* what hides a falling tower is the tower */ && this.left(step, c.to) > 0.8)) && this.rest <= 0 && this.redone < 2) {
      this.redone++; this.rest = 0.9; this.blind = 0; this.compose(c, sim, step, probe, street, haze, aspect, T.kind); const N = this.take as Take | null; if (!N) { this.take = wall ? null : T; if (wall) { this.fresh = true; return null; } return R; }
      N.place(step, sim, 0, this.w); if (!wall && this.w.distanceTo(R.p) < 8) { this.take = T; return R; } this.fresh = true; N.at(step, sim, this.s); R.look.copy(this.s); R.p.copy(this.w); this.set(N, 0);
    }
    return R;
  }
  /** Is the lens inside a piece of the ship? */
  private swallowed(sim: SimView, p: THREE.Vector3): boolean {
    const l = this.w; for (const b of sim.bodies) if (b.kind === 'rocket' && !b.hidden) { l.set(p.x - b.pos[0], p.y - b.pos[1], p.z - b.pos[2]).applyQuaternion(this.turn.fromArray(b.quat).invert()); if (Math.abs(l.x) < b.hx + 1 && Math.abs(l.y) < b.hy + 1 && Math.abs(l.z) < b.hz + 1) return true; } return false;
  }
  private set(T: Take, dt: number): void { const R = this.rig; R.shake = T.shake; R.aperture = T.aperture; R.focus = dt ? damp(R.focus, R.p.distanceTo(this.s), 14, dt) : R.p.distanceTo(this.s); if (this.fresh) R.focus = R.p.distanceTo(this.s); R.fov = T.fit ? clamp((2 * Math.atan(T.fit / 2 / Math.max(this.wide, 0.9) / Math.max(4, R.p.distanceTo(this.s))) * 180) / Math.PI, 18, T.fov) : T.fov; }

  /** Where the subject of a cut is at a given step. */
  private subject(c: Cut, sim: SimView): At {
    const S = this.scout, m = c.m, v3 = this.v3, k = m?.kind, ship: At = (s, _, o) => { o.fromArray(S.ship(s, v3)); }; if (!m) return ship;
    if (k === 'fall') { const f = S.falls.get(m.id); if (f) return (s, _, o) => { o.fromArray(S.fall(f, s, v3)); o.y = Math.max(o.y - f.half * 0.15 * smooth(s, f.from, m.step), 6); }; }
    if (k === 'crush') return (_, now, o) => { o.fromArray(m.pos); for (const b of now.bodies) if (b.id === m.id) { o.fromArray(b.pos); break; } };
    if (k === 'wave') return (s, now, o) => { o.fromArray(m.pos); if (Math.abs(s - now.step) < 4) for (const b of now.bodies) if (b.kind === 'vehicle' && b.ref === m.id) { o.lerp(this.w.fromArray(b.pos), 0.85); break; } o.y = Math.max(o.y, 2.6); }; // the lorry in front, until it is one no longer
    if (k === 'ring') return (s, _, o) => { o.fromArray(S.wheel(s, v3)); };
    if (k === 'orbital') { const p = sim.orbital.find((q) => q.id === m.id), v = p ? p.vel : ([0, -200, 0] as Vec3), a: Vec3 = [...m.pos], w: Vec3 = [...v]; return (s, _, o) => { const t = Math.min(0, (s - m.step) * DT) * 0.45; o.set(a[0] + w[0] * t, a[1] + w[1] * t + 4, a[2] + w[2] * t); }; }
    if (k === 'satellite') { const d = sim.space.satellites[m.id]; return (s, now, o) => { if (now.globe) { satelliteAt(d, Math.min(s, m.step) * DT, v3); toLevel(now.globe, now.rocket.pos, v3, v3); o.fromArray(v3); } else o.fromArray(m.pos); this.w.fromArray(now.rocket.pos); o.lerp(this.w, 0.35 * smooth(o.distanceTo(this.w), 260, 60)); }; }
    if (k === 'blast' || k === 'pileup' || k === 'ram' || k === 'launch' || k === 'core') return (s, _, o) => { o.fromArray(m.pos); if (k === 'blast') o.y += m.size * 0.22 * smooth(s, m.step, m.step + 40); else if (k !== 'core') o.y = Math.max(o.y, 2.6); /* cars, not asphalt */ };
    return ship; // impact, flyby, boom, slam, moon, visitor
  }

  /** Find the best place to stand for this cut, trying the preferred kinds of shot first. */
  private compose(c: Cut, sim: SimView, step: number, probe: Probe, street: Street, haze: Haze, aspect: number, not?: ShotKind): void {
    const at = this.subject(c, sim), world = worldOf(sim), space = world === 'orbit', city = world === 'city', S = this.scout, m = c.m, hitStep = c.hit < 0 ? (c.from + c.to) / 2 : c.hit, A = new THREE.Vector3(), H = new THREE.Vector3(), Z = new THREE.Vector3(), dir = new THREE.Vector3(), cam = new THREE.Vector3(); this.t = 0;
    at(step, sim, A); at(m?.kind === 'impact' ? S.impact - 1 : hitStep, sim, H); at(c.to - 1, sim, Z); // the hit itself: where the ship was last seen whole, outside the wall
    const V = S.vel, k = Math.min(S.n - 1, Math.max(0, Math.round(hitStep) - 2)) * 3; dir.set(V[k], V[k + 1], V[k + 2]); if (m?.kind === 'fall') dir.copy(H).sub(A).setY(0); else if (m?.dir) dir.fromArray(m.dir); const sun = LIGHT.uSunDir.value; if (dir.x ** 2 + dir.z ** 2 < 4) dir.set(sun.x, 0, sun.z);
    const size = Math.max(m?.size ?? 30, 5), heading = Math.atan2(-dir.x, -dir.z), tall = aspect < 1, dirt = S.dirt, best: { t: Take | null; s: number } = { t: null, s: -1e9 }; const seen = H.clone(), secs = this.left(step, c.to); let reach = 100; if (city) street.survey(sim.layout, sim, H.x, H.z, reach, -1, true); const long = city ? street.longest(H.x, H.z, 7) : 5;
    const way: number[] = []; if (city) for (let i = step; i < Math.min(c.to, S.n - 1); i += 3) { S.ship(i, this.v3); way.push(this.v3[0], this.v3[1], this.v3[2]); } // where the wreck goes during this cut
    /** Along with the wreck, right after the hit: that is what the player's camera is best at. From a roof it would be a dot. */ const ride = city && m?.kind === 'impact' && c.hit < 0;
    /** The list of trees and cars must hold what stands round this lens: a falling tower is looked at from 150 m. */
    const look = (p: THREE.Vector3) => { if (Math.hypot(p.x - seen.x, p.z - seen.z) + 40 > reach) { reach = 70; seen.copy(p); street.survey(sim.layout, sim, p.x, p.z, reach, -1, true); } };
    /** Vertical field of view that holds `w` metres across and `h` up at distance d. */
    const lens = (h: number, w: number, d: number) => clamp((2 * Math.atan(Math.max(h / 2, w / 2 / aspect) / d) * 180) / Math.PI, 9, 78);
    /** What speaks for this place; -Infinity = impossible. beat: less than this is of no interest. */
    const judge = (kind: ShotKind, p: THREE.Vector3, like: number, near: number, margin: number, beat: number, own = false): number => {
      let s = like - (kind === not ? 1.5 : 0); const r = this.recent.lastIndexOf(kind); if (r >= 0) s -= 0.75 * 0.6 ** (this.recent.length - 1 - r); if (s + 0.4 <= beat) return -Infinity; if (space) return s;
      if (p.y < probe.ground(p.x, p.z) + 0.85 || probe.roof(sim, p.x, p.y, p.z, near) > -Infinity) return -Infinity; if (city) look(p); if (city && !own && street.top(p.x, p.y, p.z, 0.7) > -Infinity) return -Infinity;
      for (const [q, w] of [[H, 1.6], [A, 0.8], [Z, 0.8]] as const) { const d = p.distanceTo(q), free = probe.ray(sim, p.x, p.y, p.z, q.x, q.y, q.z) * d; if (free < d - margin) { if (q === H) return -Infinity; s -= q === A && m?.kind === 'flyby' ? 2.4 : w; } // the last seconds before the hit are about seeing it come
        s -= haze.along(p, q) * 1.2; }
      if (size > 18 && kind !== 'foot') { const l = Math.hypot(H.x - p.x, H.z - p.z) + 1e-6, r = size * 0.65, x = ((H.z - p.z) / l) * r, z = ((p.x - H.x) / l) * r; for (const [a, b, e] of [[x, 0, z], [-x, 0, -z], [0, r, 0]] as const) if (probe.ray(sim, p.x, p.y, p.z, H.x + a, H.y + b, H.z + e) * (l + 1) < l - size * 0.7 - 4) s -= 0.5; } // all of it, not a slit between two houses
      if (kind !== 'track') { let d = 1e9; for (let i = 0; i < way.length; i += 3) d = Math.min(d, Math.hypot(p.x - way[i], p.y - way[i + 1], p.z - way[i + 2])); if (d < 7) return -Infinity; s -= Math.max(0, 13 - d) * 0.2; } // it may slide at the lens and past it, but not over it: from inside, a nose cone is a tunnel
      if (city) { const out = own ? this.w.copy(H).sub(p).setLength(6).add(p) : p; s -= street.between(p, H) * (m?.kind === 'impact' ? 2.8 : 1.8) + (A.distanceToSquared(H) > 9 ? street.between(p, A) * 1.2 : 0) + street.corner(out, H, Math.tan(rad(28)) * aspect) * 0.8; const hid = Math.max(street.cover(out, H, 0.47 * aspect, 0.47), m?.kind === 'fall' ? street.cover(out, A, 0.47 * aspect, 0.47) : 0) /* the lens begins high up, among the leaves */; s -= Math.max(0, hid - 0.1) * 3 + Math.max(0, hid - 0.25) * 6; } // a car's own bonnet does not count, the bus in the next lane does
      for (let i = 0; i < dirt.length; i += 5) { const when = dirt[i + 4]; if (when < step || when > c.to) continue; const d = Math.hypot(p.x - dirt[i], p.y - dirt[i + 1], p.z - dirt[i + 2]), q = dirt[i + 3]; if (d < q * 0.9 + 2) s -= when < hitStep + 8 ? 1 : 0.5; }
      if (city && kind !== 'track') for (const [k, w] of [[0, 1.4], [4, 0.9], [9, 0.5]] as const) { const l = Math.hypot(H.x - p.x, H.z - p.z) + 1e-6, heap = rubbleAt(p.x + ((H.x - p.x) / l) * k, p.z + ((H.z - p.z) / l) * k); if (heap > 0.4 && p.y < heap + 5) s -= w; } // slabs stick out of a mound of rubble, right before the lens
      for (const f of S.falls.values()) if (f.cells > 40 && f.to >= step && f.from <= c.to) { const l = f.path.length - 3; if (Math.hypot(p.x - f.path[l], p.z - f.path[l + 2]) < f.half * 0.7 + 10 && p.y < 60) s -= 1.6; }
      const l = Math.hypot(H.x - p.x, H.z - p.z) + 1e-6, into = ((H.x - p.x) * sun.x + (H.z - p.z) * sun.z) / l; s += 0.16 - 0.4 * Math.max(0, into - 0.15); // light on the subject; straight into the sun it is a silhouette
      return s <= beat ? s : s - Math.max(0, walled(sim, probe, p, H, 50, aspect, Math.min(25, p.distanceTo(H) * 0.75)) - 0.07) * 4; // never a wall in the face
    };
    const offer = (kind: ShotKind, p: THREE.Vector3, o: { fov: number; fit?: number; like: number; drift?: THREE.Vector3; orbit?: number; aperture?: number; shake?: number; chase?: number; near?: number; margin?: number }) => {
      const s = judge(kind, p, o.like, o.near ?? 2, o.margin ?? Math.min(size * 0.5 + 6, 26), best.s); if (s <= best.s) return; const from = p.clone(), v = o.drift?.clone() ?? new THREE.Vector3(), spin = o.orbit ?? 0, mid = H.clone(); best.s = s; if (city) for (const k of [0.5, 1]) { const x = p.x + v.x * secs * k, y = p.y + v.y * secs * k, z = p.z + v.z * secs * k; if (street.top(x, y, z, 1) > -Infinity || probe.roof(sim, x, y, z, 1) > -Infinity) v.set(0, 0, 0); } // creeping into a tree: then rather stand still
      best.t = { kind, fov: o.fov, fit: o.fit, aperture: o.aperture ?? 0, shake: o.shake ?? 0.6, chase: o.chase ?? 9, at, place: (_s, _w, t, out) => { out.copy(from).addScaledVector(v, t); if (spin) { const x = out.x - mid.x, z = out.z - mid.z, q = Math.cos(spin * t), n = Math.sin(spin * t); out.x = mid.x + x * q - z * n; out.z = mid.z + x * n + z * q; } } };
    };
    const ring = (azs: number[], ds: number[], f: (a: number, d: number, i: number) => void) => { azs.forEach((a, i) => { for (const g of [this.side, -this.side]) for (const d of ds) f(heading + g * rad(a), d, i + (g === this.side ? 0 : 0.3)); }); };
    const around = (q: THREE.Vector3, a: number, d: number, y: number) => cam.set(q.x + Math.sin(a) * d, 0, q.z + Math.cos(a) * d).setY(Math.max(y, (space ? -1e9 : probe.ground(cam.x, cam.z)) + 1)), creep = (speed: number, toward = 0) => this.v.set(H.z - cam.z, 0, cam.x - H.x).normalize().multiplyScalar(speed * this.side).addScaledVector(this.s.copy(H).sub(cam).normalize(), toward);

    c.kinds.concat(space ? 'sat' : ride ? [] : 'air').forEach((kind, rank) => { const like = -rank * 0.55; switch (kind) {
      case 'dash': this.dash(c, sim, step, A, H, best, (p, l) => judge('dash', p, like + 1.1 + l, 0.6, Math.min(size * 0.5 + 8, 26), best.s, true), at); break;
      case 'gutter': ring([180, 168, 195, 150, 20, 125, 90], [26, 40, 58, 82], (a, d, i) => { around(H, a, d, 1.15); offer('gutter', cam, { fov: m?.kind === 'flyby' ? 66 : lens(Math.max(size, A.y - H.y) * 0.9 + 20, size + 26, d), fit: m?.kind === 'flyby' ? SHIP.LENGTH * 2.8 : undefined, like: like + 0.8 - i * 0.07 - Math.abs(d - 40) * 0.006, drift: creep(0.7, 1), aperture: 0.2, shake: 1, near: 1.2 }); }); break;
      case 'close': ring([62, 48, 78, 34, 94, 112], [27, 34, 44], (a, d, i) => { for (const y of [3, 9, -4]) { around(H, a, d, Math.max(1.4, H.y + y)); offer('close', cam, { fov: lens(26, 46, d), like: like + 1.2 - i * 0.09 - d * 0.006 - Math.abs(y - 3) * 0.012, drift: creep(1.5, 1.2), aperture: 0.2, shake: 1, near: 3, margin: 3 }); } }); break;
      case 'track': this.track(c, sim, step, probe, street, best, (p) => judge('track', p, like + 1.2, 1.2, 8, best.s), at); break;
      case 'foot': { const f = m ? S.falls.get(m.id) : undefined, h = f ? f.half : size, b = f ? sim.layout.structures[f.s] : null, foot = this.v.set(b?.x ?? H.x, 0, b?.z ?? H.z).clone(), top = A.y + h * 0.5; ring([72, 104, 50, 130, 158, 25], [Math.max(30, top * 0.6), Math.max(44, top * 0.95), Math.max(62, top * 1.35)], (a, d, i) => { around(foot, a, d, 1.7); if (cam.distanceTo(Z) < h * 0.8 + 8) return; offer('foot', cam, { fov: clamp(lens(h * 2.4, h * 2, cam.distanceTo(A) * 0.9), 36, 74), like: like + 1 - i * 0.1, drift: creep(1, 0.5), shake: 1, near: 1.4, margin: Math.min(h * 0.5, 22) + 8 /* it hides itself, a little; the house in front of it hides all of it */, chase: 5 }); }); break; }
      case 'kerb': { const L = long, d0 = m?.kind === 'wave' ? Math.max(14, L * 1.4) : Math.max(9, L * 1.15); ring(m?.kind === 'wave' ? [142, 126, 156, 108, 84] /* it comes towards us */ : [84, 104, 66, 128, 46, 24], /* beside the blow: what it throws goes past the lens, not into it */ [d0, d0 * 1.4, d0 * 1.9, d0 * 2.6], (a, d, i) => { around(H, a, d, H.y > 6 ? H.y + 1.6 : clamp((m?.pos[1] ?? H.y) + 0.4, 1, 1.8)); offer('kerb', cam, { fov: clamp(lens(8, Math.max(13, L * 1.5), d), 30, 66), like: like + 1.15 - i * 0.06 - (Math.abs(d - d0 * 1.4) / d0) * 0.2, drift: creep(0.5, 0.25), aperture: 0.4, shake: 1, near: 1.2, margin: 6 }); }); break; }
      case 'stand': { const d0 = size * 1.5 + 22; ring([40, 75, 110, 150, 10, 178], [d0, d0 * 1.5, d0 * 2.2], (a, d, i) => { for (const y of [2, 7, 16]) { around(H, a, d, y); offer('stand', cam, { fov: clamp(lens(size * 1.7 + 14, size * 2.1 + 18, d), 26, 66), like: like + 0.75 - i * 0.07 - y * 0.008 - (d / d0 - 1) * 0.15, drift: creep(2, 1), shake: 0.7, aperture: 0.1, chase: 6 }); } }); break; }
      case 'air': { const d0 = Math.max(44, size * 1.5 + 24) * (tall ? 1.2 : 1); ring([40, 75, 110, 150, 10, 178], [d0, d0 * 1.5], (a, d, i) => { for (const e of [0.14, 0.3, 0.48]) { around(H, a, d * Math.cos(e), H.y * 0.7 + Math.sin(e) * d); offer('air', cam, { fov: 46, like: like + 0.4 - i * 0.07 - e * 0.6, orbit: 0.07 * this.side, shake: 0.4, chase: 4 }); } }); break; }
      case 'sat': { const r = size; for (const g of [1, -1]) for (const [x, y, z] of [[r + 20, r * 0.4 + 7, -(r + 26)], [r + 13, -(r * 0.3 + 7), -(r * 0.6 + 11)], [r * 1.4 + 30, 10, r + 16]] as const) { const cy = Math.cos(heading), sy = Math.sin(heading), off = new THREE.Vector3(x * g * cy + z * sy, y, -x * g * sy + z * cy), q = off.clone(), s = like - (x > r + 21 ? 0.4 : 0) + (g === this.side ? 0.1 : 0); if (s <= best.s) continue; best.s = s;
        best.t = { kind, fov: lens(r * 2.4 + 24, r * 2.8 + 38, q.length()), aperture: 0.25, shake: 1, chase: 14, at, place: (st, now, t, out) => { if (now.globe) { satelliteAt(now.space.satellites[m!.id], st * DT, this.v3); toLevel(now.globe, now.rocket.pos, this.v3, this.v3); out.fromArray(this.v3); } else out.copy(H); out.add(off).addScaledVector(this.v.copy(off).normalize(), -2 * t); } }; } break; }
      case 'side': ring([66, 88, 46, 112, 140], [size * 1.3 + 30, size * 1.8 + 50, size + 24], (a, d, i) => { for (const y of [H.y - 3, H.y + 4, H.y + 16]) { around(H, a, d, Math.max(probe.ground(H.x, H.z) + 1.5, y)); offer('side', cam, { fov: lens(size * 1.6 + 20, size * 2.2 + 26, d), like: like + 0.7 - i * 0.12 - Math.abs(y - H.y) * 0.004, drift: creep(2.4, -1.5), aperture: 0.12, shake: 0.8 }); } }); break;
      case 'crane': { const d = Math.max(150, size * 2.4) * (tall ? 1.3 : 1); ring([140, 60, 100, 20, 178], [d, d * 1.4], (a, r, i) => { for (const e of [0.3, 0.5]) { around(H, a, r * Math.cos(e), H.y * 0.4 + Math.sin(e) * r); offer('crane', cam, { fov: 46, like: like - i * 0.05 - e * 0.3, orbit: 0.04 * this.side, drift: this.v.set(0, 4, 0), shake: 0.5, chase: 3, margin: Math.max(size, STACK.RADIUS) + 60 }); } }); break; }
    } });
    // The player's own camera looks at the wreck. When that lies still, or the thing happens somewhere else, nearly any place in the street shows more.
    let gone = 0, off = 1e9; for (let i = 0; i < way.length; i += 3) { if (i) gone += Math.hypot(way[i] - way[i - 3], way[i + 1] - way[i - 2], way[i + 2] - way[i - 1]); off = Math.min(off, Math.hypot(way[i] - H.x, way[i + 2] - H.z)); } const dull = city && !!m && way.length > 3 && (gone < 7 || off > 40 || (S.lost >= 0 && S.lost < c.to - 12));
    this.score = best.s; if (city && best.s < (ride ? -1.3 : m?.kind === 'impact' ? -4 : dull ? -2 : -0.25)) best.t = null; // rather the player's own camera than a bad place
    this.take = best.t; this.side = -this.side; if (best.t) { this.recent.push(best.t.kind); if (this.recent.length > 6) this.recent.shift(); }
  }
  /** Through somebody's windscreen: a car near by that happens to look the right way. It drives on until something happens to it, and then the camera goes with it. */
  private dash(c: Cut, sim: SimView, step: number, A: THREE.Vector3, H: THREE.Vector3, best: { t: Take | null; s: number }, judge: (p: THREE.Vector3, like: number) => number, at: At): void {
    const L = sim.layout, p = new THREE.Vector3(), eye = (v: PlaceLayout['vehicles'][number], time: number, out: THREE.Vector3) => { const q = VEHICLES[v.type], a = v.mode ? laneX(v, time) : 0, f = q.h > 2.2 ? q.l * 0.5 + 0.25 : q.l * 0.16; out.set((v.mode && v.axis === 0 ? a : v.x) - Math.sin(v.yaw) * f, v.y + (q.h > 2.2 ? q.h * 0.62 : q.h * 0.98 + 0.12), (v.mode && v.axis === 2 ? a : v.z) - Math.cos(v.yaw) * f); };
    const now = step * DT, then = (c.hit < 0 ? c.from : c.hit) * DT; for (const v of L.vehicles) {
      if (sim.vehicleAwake[v.id] || v.type === 'forklift') continue; eye(v, then, p); const dx = H.x - p.x, dz = H.z - p.z, d = Math.hypot(dx, dz); if (d < 15 || d > 115) continue; const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), ahead = (dx * fx + dz * fz) / d, before = ((A.x - p.x) * fx + (A.z - p.z) * fz) / (Math.hypot(A.x - p.x, A.z - p.z) + 1); if (ahead < 0.72 || before < 0.3) continue;
      const s = judge(p, (ahead - 0.72) * 1.4 - Math.abs(d - 46) * 0.006 - Math.max(0, H.y - 40) * 0.004 + (v.mode ? 0.15 : 0)); if (s <= best.s) continue; best.s = s; const id = v.id, last = new THREE.Vector3(), turn = new THREE.Quaternion(); eye(v, now, last); const local = new THREE.Vector3(0, VEHICLES[v.type].h * 0.55, -VEHICLES[v.type].l * 0.2);
      best.t = { kind: 'dash', fov: 62, fit: c.m?.kind === 'flyby' ? SHIP.LENGTH * 2.8 : undefined, aperture: 0.12, shake: 1, chase: 11, at, place: (st, w, _t, out) => { if (!w.vehicleAwake[id]) eye(v, st * DT, out); else { out.copy(last); for (const b of w.bodies) if (b.kind === 'vehicle' && b.ref === id) { out.copy(local).applyQuaternion(turn.fromArray(b.quat)); out.x += b.pos[0]; out.y = Math.max(1, out.y + b.pos[1]); out.z += b.pos[2]; break; } } last.copy(out); } };
    }
  }
  /** Beside the wreck and a little ahead of it, a metre above the road, at its own speed. The whole way must be free. */
  private track(c: Cut, sim: SimView, step: number, probe: Probe, street: Street, best: { t: Take | null; s: number }, judge: (p: THREE.Vector3) => number, at: At): void {
    const S = this.scout, a = Math.max(step, S.impact + 1), b = Math.max(a + 10, c.to), v3 = this.v3, path = (st: number, out: THREE.Vector3) => { out.set(0, 0, 0); let n = 0; for (let k = -18; k <= 18; k += 6) { S.ship(clamp(st + k, a, S.n - 2), v3); out.x += v3[0]; out.y += v3[1]; out.z += v3[2]; n++; } return out.multiplyScalar(1 / n); }, P0 = path(a, new THREE.Vector3()), P1 = path(b, new THREE.Vector3()), run = P1.clone().sub(P0).setY(0), len = run.length(); if (len < 6) run.set(S.vel[S.impact * 3], 0, S.vel[S.impact * 3 + 2]); run.normalize(); const p = new THREE.Vector3(), q = new THREE.Vector3();
    for (const g of [this.side, -this.side]) for (const [out, on] of [[12, 7], [9, 11], [15, 3], [12, -4], [8, 16], [19, 6], [10, -12]]) for (const y of [1.05, 2.2, 5]) {
      const spot = (st: number, o: THREE.Vector3) => { path(st, o); const high = o.y; o.x += -run.z * out * g + run.x * on; o.z += run.x * out * g + run.z * on; const f = probe.ground(o.x, o.z); o.y = Math.max(f + y, high - 6 + y); return o; }; let free = 0; const N = 6; for (let i = 0; i < N; i++) { const st = lerp(a, b - 1, i / (N - 1)); spot(st, p); at(st, sim, q); if (probe.roof(sim, p.x, p.y, p.z, 1) === -Infinity && street.top(p.x, p.y, p.z, 0.5) === -Infinity && probe.ray(sim, p.x, p.y, p.z, q.x, q.y, q.z) > 0.6) free++; } if (free < N - 1) continue;
      const s = judge(spot(a, p)) - y * 0.05 - out * 0.01 + (on > 0 ? 0.15 : 0) + (free === N ? 0.3 : 0); if (s <= best.s) continue; best.s = s; best.t = { kind: 'track', fov: 56, aperture: 0.22, shake: 0.9, chase: 12, at, place: (st, _w, _t, o) => { spot(st, o); } };
    }
  }
  /** For debugging and contact sheets. */
  get label(): string { const c = this.cuts[this.now]; return c ? `${c.m?.kind ?? '-'}:${this.take?.kind ?? 'live'}` : '-'; }
}
