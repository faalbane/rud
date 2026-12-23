/** Where nobody can hear you: the docking and its organ, the Moon, and the end of the world. Sound here travels through hulls, bones and artistic licence. */
import type { AudioFrame } from '../contracts.ts';
import type { DoomCause, SimEvent, SimView } from '../types.ts';
import { SIM_DT } from '../config.ts';
import type { Sound } from './assets.ts';
import { visitorAt } from '../sim/visitors.ts';
import { clamp, mixf, smooth, type Desk } from './desk.ts';
import type { Loop, Voice } from './mixer.ts';
import type { Score } from './score.ts';

type Ev<T extends SimEvent['t']> = Extract<SimEvent, { t: T }>;
/** Seconds since doom, matched to TIMES in src/render/doom/index.ts: something arrives, everything leaves, and when the lift doors open. */
const END: Record<DoomCause, { hit: number; brk: number; floor: number }> = { silo: { hit: 2.5, brk: 4.4, floor: 6.1 }, donut: { hit: 2.5, brk: 4.4, floor: 6.1 }, moon: { hit: 1.75, brk: 3.7, floor: 5.6 } };

export class Voyage {
  private loops: Record<'cabin' | 'jet' | 'hum' | 'pad' | 'tone', Loop>;
  private roll = 0; private closing = 0; private t = -1; private spin = 0; private push = 0; private side = 0; private pull: Voice | null = null; private played = new Set<string>(); private creak = 0; private dark = 0; private readonly seen: [number, number, number] = [0, 0, 0]; private seenId = -1; private near = -1; private bend = 1; private heading = 99; private turning = 0; private puff = false; private gap = 0.3; private call = 4.2; private tick = 2;
  /** On hold, at the end of everything. */
  lift = false;
  constructor(private d: Desk, private score: Score) { this.loops = { cabin: d.loop('cabin', { wide: true, tau: 0.4 }), jet: d.loop('jet', { tau: 0.02 }), hum: d.loop('hum', { tau: 0.15 }), pad: d.loop('darkpad', { tau: 0.5, at: 0 }), tone: d.loop('tone', { to: d.mix.bus.hero, tau: 0.25 }) }; }
  reset(): void { this.t = -1; this.roll = this.closing = this.spin = this.push = this.side = this.creak = this.dark = 0; this.near = this.seenId = -1; this.bend = 1; this.heading = 99; this.turning = 0; this.puff = false; this.call = 4.2; this.tick = 2; this.pull = null; this.lift = false; this.played.clear(); }

  // ───────────────────────────── docking ─────────────────────────────
  dockEvent(e: Ev<'dock'>, now: number): void {
    const { d, score } = this;
    if (e.state === 'start') { d.hero('cutoff', now, 0.4, { rate: 0.8 }); d.hero('valve1', now, 0.4, { delay: 0.3, rate: 0.7 }); }
    else if (e.state === 'contact') { score.stopChoir(now, 0.05); d.mix.duck(now, 0.8, 1.2, 0.8); d.hero('docked', now, 0.5, { prio: 9 }); d.hero('clamps', now, 0.75, { prio: 8 }); }
    else { score.stopChoir(now, 0.22, true); d.hero('beam1', now, 0.9, { rate: 0.55, prio: 8 }); d.hero('moan1', now, 0.6, { rate: 0.7, delay: 0.25, prio: 7 }); d.hero('dud', now, 0.35, { rate: 0.62, delay: 0.75, prio: 7 }); }
  }
  /** The closer the two spins are, the more of the organ you get. It is the instrument panel. */
  docking(sim: SimView, now: number, dt: number): void {
    const { d } = this, { mix } = d, D = sim.dock, L = this.loops; L.cabin.set(now, 0.2, 1, 900); if (!D) return;
    if (this.t >= 0 && sim.time > this.t) { const h = sim.time - this.t; this.spin += ((D.rollRate - this.roll) / h - this.spin) * 0.6; this.push += ((D.closing - this.closing) / h - this.push) * 0.6; } this.t = sim.time; this.roll = D.rollRate; this.closing = D.closing;
    if (D.state !== 'approach') { L.jet.set(now, 0); return; }
    const near = 1 - smooth(D.distance, 0, 200), match = 1 - clamp(Math.abs(D.rollError) / 1.1), ok = Math.abs(D.rollError) < D.rollMax ? 1 : 0.72, full = match ** 1.7 * (0.3 + 0.7 * near) * ok;
    this.score.choir(now, 0.17 + 0.12 * near, 0.4 * full, 0.22); mix.musicCut.to(mixf(420, 11000, clamp(0.25 + 0.75 * match * (0.45 + 0.55 * near))), now, 0.2);
    // thrusters: whatever changes the spin faster than a leaking valve does, and whatever changes the closing speed
    const turn = Math.abs(this.spin) > 0.28 ? clamp(Math.abs(this.spin) / 1.5) : 0, slow = Math.abs(this.push) > 3 ? clamp(Math.abs(this.push) / 40, 0.3, 1) : 0; if (turn) this.side += (Math.sign(this.spin) * 0.7 - this.side) * Math.min(1, dt * 12); else this.side *= 0.95;
    L.jet.set(now, Math.max(0.15 * turn, 0.2 * slow), slow > turn ? 0.72 : 1.05, slow > turn ? 1500 : 2600, slow > turn ? 0 : this.side);
    const on = turn || slow; if (on && (!this.puff || d.every('valve', this.gap, now))) { d.one(d.pick('valve'), now, { gain: this.puff ? 0.2 : 0.42, rate: slow > turn ? d.rnd(0.72, 0.82) : d.rnd(0.94, 1.1), pan: slow > turn ? 0 : this.side, bus: 'hero', prio: 3 }, 'valve'); this.gap = d.rnd(0.18, 0.6); } this.puff = on > 0; // one good click when it opens, and now and then another
  }
  /** Flying with eighty metres of somebody else's space station on the nose. */
  towing(sim: SimView, now: number, dt: number, /** 1 in space .. 0 where the air drowns it. */ space: number): void {
    const on = sim.docked && sim.sinceImpact < 0; if (space > 0.02) this.aboard(sim, now, dt, space); else this.loops.jet.set(now, 0); this.loops.cabin.set(now, (on ? 0.2 : 0.13) * space, 1, 700); if (!on) return;
    this.creak -= dt * (sim.rocket.burning ? 1 : 0.4); if (this.creak <= 0) { this.creak = this.d.rnd(1.5, 3.4); this.d.one(this.d.rnd() < 0.5 ? 'moan1' : 'moan2', now, { gain: sim.rocket.burning ? 0.34 : 0.2, rate: this.d.rnd(0.5, 0.72), bus: space > 0.5 ? 'far' : 'mid', pan: this.d.rnd(-0.5, 0.5), prio: 3 }, 'creak'); }
  }

  /** The world has been turned (event 'arrive'), not the ship. */
  turned(yaw: number): void { if (this.heading < 9) this.heading += yaw; }
  /** Up there is nothing to hear but the ship: a hum, a hull that ticks when the sun moves, jets when it turns, and now and then somebody on the radio who sounds as if he knew. */
  private aboard(sim: SimView, now: number, dt: number, loud: number): void {
    const { d } = this, a = sim.rocket.yaw, falling = !sim.globe || sim.globe.falling, by = dt > 0 && this.heading < 9 ? Math.atan2(Math.sin(a - this.heading), Math.cos(a - this.heading)) / dt : 0; this.heading = a; this.turning += (clamp(Math.abs(by) < 0.12 || falling ? 0 : by / 0.7, -1, 1) - this.turning) * Math.min(1, dt * 14);
    const k = Math.abs(this.turning); this.loops.jet.set(now, k > 0.12 ? (0.08 + 0.12 * k) * loud : 0, 1.05, 2200, -0.7 * Math.sign(this.turning)); if (k > 0.3 && !this.puff) d.one(d.pick('valve'), now, { gain: 0.2 * loud, rate: d.rnd(0.9, 1.1), pan: -0.6 * Math.sign(this.turning), bus: 'hero', prio: 2 }); this.puff = k > (this.puff ? 0.12 : 0.3);
    if (falling || sim.docked) return; if ((this.call -= dt) <= 0) { this.call = d.rnd(7, 12); d.one(d.pick('radio'), now, { gain: 0.3, bus: 'hero', prio: 2, pan: 0.25 }); } if ((this.tick -= dt) <= 0) { this.tick = d.rnd(1.8, 5.5); d.one(d.pick('valve'), now, { gain: d.rnd(0.05, 0.12), rate: d.rnd(0.42, 0.7), pan: d.rnd(-0.8, 0.8), bus: 'mid', prio: 0 }); }
  }

  // ───────────────────────────── visitors ─────────────────────────────
  /** Whatever is being seen up there hums. Pitch is what gives away how fast it is going. */
  flyby(sim: SimView, now: number, dt: number): void {
    let best = 700, who = -1; const V = sim.layout.visitors ?? [], c = this.d.cam, p = this.seen, hit = sim.visitorHit;
    for (const v of V) { if (hit?.[v.id]) continue; visitorAt(v, sim.time, p); const q = Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z) - v.r; if (q < best) { best = q; who = v.id; } }
    if (who < 0) { this.near = -1; this.loops.hum.set(now, 0); return; }
    const v = V.find((o) => o.id === who)!; visitorAt(v, sim.time, p); const l = this.d.locate(p, 170), away = this.near >= 0 && this.seenId === who && dt > 0 ? (best - this.near) / dt : 0; this.near = best; this.seenId = who; this.bend += (clamp(1 - away / 900, 0.55, 1.8) - this.bend) * Math.min(1, dt * 9);
    this.loops.hum.set(now, 0.75 * l.gain, this.bend * (v.type === 'mint' ? 1.6 : 0.95), 9000, l.pan);
  }
  visitor(e: Ev<'visitor'>, now: number): void {
    const { d } = this, pan = d.locate(e.pos).pan * 0.6; d.mix.duck(now, 0.6, 0.35, 0.3); d.hero(d.pick('smash'), now, 0.6, { pan, rate: e.type === 'mint' ? 1.35 : 0.9 }); d.hero('cash', now, 0.35, { delay: 0.5, prio: 4 });
    if (e.type === 'mint') d.hero(d.pick('alien'), now, 0.55, { pan, rate: 1.5 }); // smooth, white, and not in any catalogue
    else { d.hero(d.pick('alien'), now, 0.9, { pan, rate: 0.62, prio: 7 }); d.hero(d.pick('zap'), now, 0.7, { rate: 0.55, prio: 7 }); d.hero(d.pick('boomM'), now, 0.5, { rate: 0.7, delay: 0.06, prio: 7 }); d.hero('pickup', now, 0.5, { rate: 1.335, delay: 0.28 }); }
  }
  /** Leaves on foot. */
  biped(e: Ev<'biped'>, now: number): void { const { d } = this; d.spot('huff', e.pos, now, 1.1, { ref: 260, delay: 1.7, prio: 7 }); for (let i = 0; i < 5; i++) d.spot(d.pick('thud'), e.pos, now, 0.6 - i * 0.1, { ref: 260, delay: 3.2 + i * 0.62, rate: 0.62 + (i % 2) * 0.05, prio: 6 }); }

  // ───────────────────────────── the Moon ─────────────────────────────
  /** Leaning on the throttle towards the upper right corner: the riser ends exactly when you are committed. */
  leaving(sim: SimView, now: number): void {
    const k = sim.tli ?? 0, s = this.d.a.sounds.riser; if (this.pull) { if (k <= 0.02 || k >= 1) { this.d.v.kill(this.pull, now, k >= 1 ? 0.03 : 0.12); this.pull = null; } return; }
    if (k > 0.04 && k < 0.9) { const left = 1.5 * (1 - k); this.pull = this.d.hero('riser', now, 0.6, { prio: 8, offset: s.dur - left, attack: 0.1 }); }
  }
  tli(now: number): void {
    const { d } = this; if (this.pull) d.v.kill(this.pull, now, 0.02); this.pull = null; this.score.stop(now, 0.12); d.hero('punch', now, 0.8, { rate: 0.8 }); d.one('ignite', now, { gain: 1, bus: 'far', prio: 6, world: false });
    for (let i = 0; i < 3; i++) d.hero('ding', now, 0.22 - i * 0.03, { rate: 0.5, delay: 0.75 + i * 0.52 }); // three days later
  }
  denied(now: number): void { this.d.hero('offline', now, 0.55); this.d.hero('dud', now, 0.4, { delay: 0.35, rate: 0.8 }); }
  /** Over the Moon, and in what is left of it afterwards. The organ stays on the sunny side. */
  lunar(sim: SimView, now: number, dt: number, crashed: boolean): void {
    const { d } = this, M = sim.space.lunar, p = sim.rocket.pos, L = this.loops, far = smooth(M.terminatorZ + 260 - p[2], 0, 420); this.dark += (far - this.dark) * Math.min(1, dt * 1.6); const sun = 1 - this.dark;
    if (!crashed && sim.phase === 'lunar') { if (sun > 0.03) { this.score.choir(now, 0.46 * sun, (sim.rocket.burning ? 0.24 : 0.07) * sun, 0.5); d.mix.musicCut.to(mixf(500, 3400, sun), now, 0.3); } else this.score.stopChoir(now, 0.3); }
    const c = M.targets[M.core], q = c ? Math.hypot(p[0] - c.x, p[1] - c.y - c.r, p[2] - c.z) : 9e3, alive = c && !sim.lunarHit[M.core] ? 1 : 0, close = 1 / (1 + (q / 900) ** 2); // the hum comes in on every radio at once
    L.pad.set(now, 0.62 * this.dark * (crashed ? 0.6 : 1), 1, 7000); L.hum.set(now, alive * this.dark * (0.08 + 0.62 * close), 0.8 + 0.42 * close, mixf(500, 7000, close)); if (!crashed) this.loops.cabin.set(now, 0.2, 1, 700);
  }
  lunarImpact(now: number): void { const { d } = this; this.score.stop(now); d.mix.duck(now, 0.85, 1.1, 0.8); d.hero('moonhit', now, 1.05, { prio: 9 }); d.one('impact', now, { gain: 1, bus: 'far', prio: 7, world: false }); d.one(d.pick('crunch'), now, { gain: 1, rate: 0.55, bus: 'near', delay: 0.03, prio: 5 }); d.one('moan1', now, { gain: 0.8, rate: 0.6, bus: 'near', delay: 0.7, prio: 5 }); }
  lunarBang(e: Ev<'explosion'>, now: number, first: boolean): void {
    const { d } = this, big = e.power;
    if (e.kind === 'core') { if (big > 12) { d.v.clear(now, 0.02, 9); d.mix.duck(now, 0.9, 1.6, 0.8); d.hero('core', now, 1.65, { prio: 10 }); d.hero('moonhit', now, 1.1, { delay: 0.25, rate: 0.82, prio: 9 }); } else if (d.v.playing('core') < 3) { d.hero('core', now, 0.75, { rate: d.rnd(0.62, 0.95), offset: 0.004, prio: 7 }); d.hero(d.pick('zap'), now, 0.3, { rate: d.rnd(0.4, 0.7), prio: 5 }); } return; }
    if (first || !d.every('moonhit', 0.16, now) || d.v.playing('moonhit') > 3) return; d.one('moonhit', now, { gain: clamp(0.4 + big * 0.12, 0.4, 1), rate: d.rnd(0.9, 1.3), bus: 'hero', pan: d.locate(e.pos).pan * 0.5, prio: 5 });
  }
  lunarHit(e: Ev<'lunarHit'>, sim: SimView, now: number): void {
    const { d } = this, T = sim.space.lunar.targets[e.id], alien = T.z < sim.space.lunar.terminatorZ, small = T.r < 7, pan = d.locate(e.pos).pan * 0.6;
    if (d.every('lunarHit', 0.07, now) && d.v.playing('lunarHit') < 5) d.one(alien ? d.pick('alien') : d.pick(small ? 'knock' : 'smash'), now, { gain: alien ? 0.5 : small ? 0.5 : 0.6, rate: alien ? d.rnd(0.6, 1.2) * (T.h > 60 ? 0.7 : 1) : d.rnd(0.6, 0.8), bus: alien ? 'hero' : 'near', pan, prio: 5 }, 'lunarHit');
    if (e.value > 1e6 && d.every('till', 0.7, now)) d.hero('cash', now, 0.16, { rate: d.rnd(1, 1.15), delay: 0.2, prio: 1 });
  }
  /** The Moon, giving a little. */
  nudge(e: Ev<'moonNudge'>, now: number): void { const { d } = this; if (e.add < 0.012 || !d.every('nudge', 0.8, now)) return; const g = clamp(0.35 + e.value * 0.6, 0.35, 0.95); d.hero('moan1', now, g, { rate: 0.36 + 0.14 * e.value, delay: 0.35, prio: 6 }); d.one('quake', now, { gain: g, bus: 'near', delay: 0.2, prio: 5 }); }

  // ───────────────────────────── the end ─────────────────────────────
  /** Plays a sound at a moment of the film, also when the film starts in the middle of it. */
  private cue(s: Sound, at: number, t: number, now: number, gain: number): void { if (t < at - 0.08 || this.played.has(s)) return; this.played.add(s); const late = Math.max(0, t - at); if (late < this.d.a.sounds[s].dur * 0.8) this.d.hero(s, now, gain, { delay: Math.max(0, at - t), offset: late, prio: 10, attack: late ? 0.05 : 0 }); }
  /** Everything stops. One low note. Then the only thing left to happen. */
  doom(f: AudioFrame, now: number): void {
    const { sim } = f, doom = sim.doom!, T = END[doom.cause], t = (sim.step - doom.step) * SIM_DT, { d } = this, { mix } = d;
    this.loops.tone.set(now, t < T.brk ? 0.7 * smooth(t, -0.2, 0.5) : t < T.floor - 0.8 ? 0.17 : 0, 1 - 0.03 * smooth(t, 0, T.hit));
    this.cue('worldhit', T.hit, t, now, 1.15); this.cue('worldend', T.brk, t, now, 1.85); this.cue('ding', T.floor, t, now, 0.5);
    if (t > T.floor + 0.75) { if (!this.lift) { this.lift = true; mix.musicCut.jump(2300, now); } this.score.hold(now, 0.27); } // the smallest loudspeaker in the universe
  }
  /** Organ and pads outside their own scenes: off. On the opening screen somebody has left the ship's door open. */
  rest(now: number, scene: string, dt: number): void {
    const L = this.loops, home = scene === 'menu'; if (scene !== 'orbit') { L.jet.set(now, 0); L.cabin.set(now, home ? 0.11 : 0, 1, 1200); } if (home && (this.call -= dt) <= 0) { this.call = this.d.rnd(13, 24); this.d.one(this.d.pick('radio'), now, { gain: 0.13, bus: 'hero', prio: 1, pan: 0.35 }); }
    L.pad.set(now, 0); if (scene !== 'entry' && scene !== 'approach' && scene !== 'crash') L.hum.set(now, 0); if (scene !== 'doom') L.tone.set(now, 0);
  }
}
