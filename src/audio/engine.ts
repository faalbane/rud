/** The sound of the game: turns SimView + SimEvent[] into noise. Pure consumer; works live and in an OfflineAudioContext. This file runs the scenes, the flight and the bill; wreckage.ts has the crash, voyage.ts everything without air. */
import type { AudioEngine, AudioFrame } from '../contracts.ts';
import { isMobile } from '../render/quality.ts';
import { CRASH, DIVE, GLOBE } from '../config.ts';
import { airAt, cabinAt, hissAt, KEEP, past, roarAt, windAt } from '../descent.ts';
import { realHeight } from '../fall.ts';
import type { SimEvent, SimView, VehicleDef, Vec3 } from '../types.ts';
import { audioAssets, grave, stems, type Assets, type Sound } from './assets.ts';
import { countIn } from './count.ts';
import { clamp, Desk, mixf, smooth } from './desk.ts';
import { Loop, Mixer, type Bus, type PlayOpts, type Voice } from './mixer.ts';
import { Score } from './score.ts';
import { Street } from './street.ts';
import { Voyage } from './voyage.ts';
import { Wreckage } from './wreckage.ts';

export { audioAssets, grave, loadAudioAssets, prepareAudio, type Assets } from './assets.ts';
export { countAhead } from './count.ts';

type Ev<T extends SimEvent['t']> = Extract<SimEvent, { t: T }>;
/** Level of the music under the crash: felt, never in front of what breaks. */
const RUSH = 0.8;
const ALARMS: Sound[] = ['alarm3', 'alarm1', 'alarm5', 'alarm2', 'alarm6', 'alarm4', 'icecream'];
/** The bill is counted in front of everything else, and every item is a little higher than the one before. */
const COUNTING: { bus: Bus; prio: number } = { bus: 'hero', prio: 4 }, STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
/** From the launch to first contact is one scene, whatever the simulation calls its parts: what changes on the way down goes by the height (descent.ts), and nothing is cut, struck or started again in between. */
const flies = (scene: string): boolean => scene === 'orbit' || scene === 'entry' || scene === 'approach';
interface Alarm { v: VehicleDef; at: Vec3; loop: Loop; from: number; until: number; dying: number; gain: number; rate: number }

/** tap: for the bench in dev/audio.html, which listens to one storey at a time. */
export function createAudio(ctx: BaseAudioContext, assets?: Assets, tap?: (mix: Mixer) => void, small = !(ctx instanceof OfflineAudioContext) && isMobile()): AudioEngine {
  const mix = new Mixer(ctx, small), hush = mix.out, e = new Engine(mix, assets ?? audioAssets()); tap?.(mix); let muted = false;
  return {
    output: hush,
    update(f, now) { e.update(f, now); },
    ui(s, now = ctx.currentTime) { e.ui(s, now); },
    setMuted(m) { if (m === muted) return; muted = m; hush.gain.cancelScheduledValues(ctx.currentTime); hush.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.02); },
    reset(now) { e.reset(now); },
  };
}

class Engine {
  private d: Desk; private score: Score; private wreck: Wreckage; private trip: Voyage; private street: Street; private loops: Record<'engine' | 'scream' | 'tear' | 'entry' | 'rattle' | 'wind' | 'city' | 'surf', Loop>;
  // run state
  private crashT = -1; private slow = 0; private burn = 0; private burnFor = 0; private riser: Voice | null = null; private beat = 0; private wasSlow = 0; private music = -1; private sec = 0; private lastFuel = 1; private leak = 0; /** What the music did when the Earth became a town: pulse, drive, cut. */ private tune = [0.2, 0.26, 20000]; /** 0 while the run is counted in and the ship stands in the air .. 1. */ private way = 1;
  private alarms: Alarm[] = []; private roused = false; private honked = false; private hushed = false; private ticks = 0; /** The figure that has been struck last, 0 = off. */ private figure = 0; private shown = 0; private slamT = -1; private shut = 0; private landed = false; private holdOn = false; private scene = ''; /** Something stands here that can end more than an evening: its sounds are unpacked on the way down. */ private special = false; /** The highest medal still to be announced, and when. */ private award = 0; private awardAt = 0;

  constructor(private mix: Mixer, private a: Assets) {
    const d = (this.d = new Desk(mix, a)); this.score = new Score(mix, a); this.wreck = new Wreckage(d); this.trip = new Voyage(d, this.score); this.street = new Street(d);
    this.loops = { engine: d.loop('engine', { to: mix.ride, wide: true, tau: 0.03 }), scream: d.loop('scream', { to: mix.ride, wide: true, tau: 0.05 }), tear: d.loop('tear', { to: mix.ride, wide: true, tau: 0.08 }), entry: d.loop('entry', { to: mix.ride, wide: true, tau: 0.1 }), rattle: d.loop('rattle', { wide: true, tau: 0.08 }), wind: d.loop('wind', { to: mix.ride, wide: true, tau: 0.15 }), city: d.loop('city', { wide: true, tau: 0.4 }), surf: d.loop('surf', { wide: true, tau: 0.5 }) };
  }

  reset(now: number): void {
    this.d.reset(now); this.wreck.reset(); this.trip.reset(); this.street.reset(); for (const a of this.alarms) a.loop.stop(now); this.score.stop(now, 0.03); this.mix.open(now);
    if (now > 0) void this.a.fetch(...this.a.drop('pads', 'hold')).catch(() => {}); // thirteen megabytes the next flight may never ask for: only the files stay at hand (a film starts at 0 and has just had them unpacked)
    this.alarms = []; this.riser = null; this.crashT = this.slamT = this.music = -1; this.lastFuel = 1; this.sec = this.leak = this.slow = this.burn = this.burnFor = this.beat = this.wasSlow = this.ticks = this.shown = this.shut = this.award = this.awardAt = 0; this.roused = this.honked = this.hushed = this.landed = this.holdOn = false; this.figure = 0; this.scene = ''; this.way = 1; this.tune = [0.2, 0.26, 20000];
  }

  ui(s: 'hover' | 'click' | 'stamp' | 'tick' | 'cash' | 'record' | 'print', now: number): void {
    const p = (k: Sound, gain: number, o: PlayOpts = {}) => { this.d.one(k, now, { bus: 'ui', gain, prio: 5, ...o }); };
    if (s === 'hover') { if (this.d.every('hover', 0.04, now)) p('hover', 0.5); } else if (s === 'click') p('click', 0.8); else if (s === 'tick') p(this.d.pick('tick'), 0.5); else if (s === 'cash') p('cash', 0.55); else if (s === 'print') p('printer', 0.6);
    else { p('stamp', 1); if (s === 'record') { p('record', 0.75, { delay: 0.22 }); this.mix.duck(now + 0.15, 0.75, 1.9, 0.5); } }
  }

  update(f: AudioFrame, now: number): void {
    const { sim, realDt: dt } = f, { d, mix } = this; d.look(f.cam); const moon = sim.world === 'moon';
    const billed = f.screen === 'invoice' || f.screen === 'clip' || (f.screen === 'board' && f.mode === 'tour'), scene = f.mode === 'menu' ? 'menu' : sim.doom ? 'doom' : billed ? 'bill' : f.tour ? 'tour' : sim.phase === 'settled' ? 'crash' : sim.phase;
    if (scene !== this.scene) { this.special = grave(sim.layout); this.enter(scene, now, moon, sim, (f.count ?? 0) > 0); if (scene === 'entry' || scene === 'approach') { this.street.arrive(sim.place); d.sea = sim.place === 240; } }
    if (f.count !== undefined) this.count(f.count, now, sim); if (sim.sinceImpact >= 0 && scene !== 'menu') this.crashT = Math.max(0, this.crashT + dt);

    // Slow motion: the world drops a fourth and goes under water, the deeper the slower; the parts that matter (hero bus) do not. No air does the second half of that for good.
    const deep = this.crashT >= 0 && scene === 'crash' ? smooth(0.62 - f.timeScale, 0, 0.5) ** 1.4 : 0; this.slow += (deep - this.slow) * (1 - Math.exp(-dt * 10));
    const calm = scene === 'bill' ? 0.55 : this.slamT >= 0 && this.holdOn ? 0.5 : 0;
    const shut = scene === 'doom' || this.wreck.hush, crash = scene === 'crash', C = this.crashT, paper = scene === 'bill' || this.holdOn;
    mix.worldCut.to(moon ? (scene === 'lunar' ? 620 : 430) : mixf(20000, 1500, Math.max(this.slow ** 1.5, calm)), now); mix.worldGain.to(shut ? 0 : paper ? 0.4 : scene === 'tour' ? 0.5 : 1, now, shut ? 0.025 : 0.2);
    mix.detail.to(0.8, now); mix.blast.to(crash ? 0.5 : 0.7, now); mix.bedding.to(crash ? 0.5 + 0.2 * smooth(C, 6, 12) : 1, now, crash ? 0.1 : 0.3); mix.wet.to(moon || scene === 'menu' || scene === 'docking' || scene === 'lunar' ? 0 : flies(scene) ? past(realHeight(sim), [42_000, 6_500]) : crash && sim.phase !== 'settled' ? 0.5 : 1, now, 0.3); // an echo needs air and walls, and in the thick of it, some restraint
    d.v.update(now, 1 - 0.25 * smooth(this.slow, 0.04, 0.4)); this.score.tick(now); this.heartbeat(f, now, dt);

    if (scene === 'doom') { this.trip.doom(f, now); return; } // nothing else matters now
    for (const e of f.events) this.on(e, f, now, moon); this.wreck.settle(sim, now, dt, this.slow);
    this.flight(f, now, dt, scene); this.wreck.update(f, now, dt, scene, this.slow, moon ? -1 : this.crashT, scene === 'approach' || scene === 'crash'); if (!moon) this.chorus(f, now, scene);
    if (scene === 'docking') this.trip.docking(sim, now, dt); else if (moon && (scene === 'lunar' || scene === 'crash')) this.trip.lunar(sim, now, dt, scene === 'crash'); else { this.trip.rest(now, scene, dt); if ((flies(scene) && !sim.globe) || scene === 'crash') this.trip.flyby(sim, now, dt); }
    if (flies(scene)) this.trip.towing(sim, now, dt, cabinAt(realHeight(sim))); if (scene === 'orbit') this.trip.leaving(sim, now);
    if (this.music > 0 && (this.music -= dt) <= 0 && flies(scene)) this.launch(now, 0.35);
    if (this.award && now >= this.awardAt) { d.hero(`medal${this.award}` as Sound, now, 0.6 + 0.08 * this.award, { prio: 8 }); mix.duck(now, 0.3 + 0.08 * this.award, 0.45, 0.5); this.award = 0; this.awardAt = now + 0.9; }
    if (scene === 'crash' && !moon) this.fifteen(f, now); if (scene === 'tour') this.tally(f, now, dt); else if (scene === 'bill') this.bill(now);
  }

  /** Out there the music is far away: it comes closer when there is somewhere to go. */
  private launch(now: number, attack: number): void { this.score.hit(now, 0.46, 0, attack); this.mix.musicCut.jump(7000, now); this.mix.musicCut.to(2600, now, 1.2); }
  /** Off: nine engines (who starts above the roofs has had them on all the time) and the music. */
  private off(now: number, sim: SimView, attack: number): void { const G = sim.globe; if (G) this.launch(now, attack); else { this.score.hit(now, 0.2, 0.26, attack); this.mix.musicCut.jump(20000, now); } if (G && !G.falling && G.height > GLOBE.ENTRY * 1.4) { this.d.one('launch', now, { gain: 0.5, bus: 'hero', prio: 9 }); this.d.every('ignite', 0, now); this.mix.duck(now, 0.7, 0.9, 0.9); } }
  /** The run is counted in: quiet, one stroke to every figure, and at GO everything at once. (left = figures until then) */
  private count(left: number, now: number, sim: SimView): void {
    const n = left > 0 ? Math.ceil(left) : 0; if (n === this.figure) return; const stroke = countIn(n); this.figure = n;
    this.d.v.play(stroke, now, { gain: n ? 0.42 : 0.5, bus: 'hero', prio: 9 }, 'count'); if (!n) { if (flies(this.scene)) this.off(now, sim, 0.012); }
  }
  private enter(scene: string, now: number, moon: boolean, sim: SimView, counted: boolean): void {
    const was = this.scene, S = this.score; this.scene = scene; if (was === 'crash') S.next(); // another run, another piece
    if (scene === 'docking' || scene === 'lunar' || scene === 'doom' || ((scene === 'entry' || scene === 'approach') && this.special)) void this.a.want('pads').catch(() => {});
    if (scene === 'menu') { S.hit(now, 0.36, 0, 0.9); this.mix.musicCut.jump(1300, now); }
    else if (flies(scene)) { if (was === 'docking') this.music = 3.4; else if (flies(was)) { /* still on the same way */ } else if (counted) void this.a.want('lift', ...stems(this.a.tune)).catch(() => {}); /* they are to sound at GO */ else this.off(now, sim, 0.35); }
    else if (scene === 'docking') { S.stop(now, 0.1); this.mix.musicCut.jump(420, now); }
    else if (scene === 'lunar') { S.stop(now, 0.1); this.mix.musicCut.jump(500, now); }
    else if (scene === 'crash' && moon) S.stop(now); else if (scene === 'crash' && !was && sim.crashLeft > 1) S.rush(now, 15 - sim.crashLeft, RUSH, 0.4); // the sound came on in the middle of it
    else if (scene === 'tour') { S.hit(now, 0.5, 0, 0.12); this.mix.musicCut.jump(900, now); } // counting again, with a foot tapping next door
    else if (scene === 'doom') { S.stop(now, 0.004); this.d.silence(now, 0.012); for (const a of this.alarms) a.loop.stop(now, 0.004); this.alarms = []; this.riser = null; this.mix.duck(now, 0, 0.01, 0.02); }
  }

  // ───────────────────────────── events ─────────────────────────────
  private on(e: SimEvent, f: AudioFrame, now: number, moon: boolean): void {
    const { d, mix, wreck: W, trip } = this, { sim } = f;
    switch (e.t) {
      case 'pickup': this.pickup(e, now); break;
      case 'lock': if (!this.figure && d.every('lock', 0.35, now)) /* not into the 3 */ d.hero('lock', now, 0.5, { rate: sim.globe?.lock?.reach === false ? 0.75 : 1 }); break;
      case 'arrive': trip.turned(e.yaw); break;
      case 'dry': d.hero('dry', now, 0.7, { prio: 8 }); mix.duck(now, 0.55, 0.9, 0.8); break;
      case 'wave': d.spot(`horn${(e.n - 1) % 3 + 1}` as Sound, e.pos, now, 0.66, { ref: 330, prio: 6, rate: d.rnd(0.94, 1.06) }); break;
      case 'medal': this.award = Math.max(this.award, e.tier); this.awardAt = Math.max(this.awardAt, now + Math.max(0, 1.1 - this.crashT)); break; // a good hit wins two at once: the hit first, then one fanfare, the best
      case 'mach': if (airAt(realHeight(sim)) > 0.9) this.mach(e.n, now); break; // without air there is nothing to be faster than
      case 'satellite': d.hero(d.pick('smash'), now, 0.95, { pan: d.locate(e.pos).pan * 0.6, rate: d.rnd(0.9, 1.08) }); d.one(d.pick('boomM'), now, { gain: 0.45, bus: 'mid', prio: 4 }); d.hero('cash', now, 0.35, { delay: 0.42, prio: 4 }); mix.duck(now, 0.45, 0.2); break;
      case 'deorbit': { const big = clamp(e.pieces / 14); d.one('beam2', now, { gain: 0.5 + 0.4 * big, rate: 0.9 - 0.35 * big, bus: 'mid', delay: 0.06, prio: 5 }); if (big > 0.4) d.one('moan1', now, { gain: 0.7 * big, rate: 0.75, bus: 'mid', delay: 0.35, prio: 4 }); break; }
      case 'airborne': { const pan = d.locate(e.pos).pan * 0.6; d.one(d.pick('smash'), now, { gain: 0.6, rate: d.rnd(1.15, 1.35), pan, prio: 5 }); if (e.value > 1e6) d.one(d.pick('boomL'), now, { gain: 0.7, pan, prio: 5 }); mix.duck(now, 0.35, 0.15); break; }
      case 'visitor': trip.visitor(e, now); break;
      case 'quake': W.quake(e, now); break;
      case 'biped': trip.biped(e, now); break;
      case 'impact': if (moon) { this.crashT = 0; trip.lunarImpact(now); } else this.impact(e, f, now); break;
      case 'explosion': if (e.kind === 'satellite' || e.kind === 'crashbreaker' || e.kind === 'orbital') break; if (moon) trip.lunarBang(e, now, this.crashT < 0.05); else if (e.kind !== 'impact' || this.crashT > 0.05) W.explode(e, now); break;
      case 'orbitalHit': this.debris(e, now); break;
      case 'boomReady': d.hero('charge', now, 0.62); break;
      case 'boom': if (moon) d.hero('moonhit', now, 1.05, { rate: 1.12, prio: 9 }); else d.hero('breaker', now, 0.85, { prio: 9 }); mix.duck(now, 0.92, 0.45, 0.4, 0.85, 0.7); W.rubble = Math.min(1.5, W.rubble + 0.6); W.blaze = Math.min(1, W.blaze + 0.3); break;
      case 'cell': W.cell(e, sim); break;
      case 'cluster': W.cluster(e, now); break;
      case 'clusterHit': W.clusterHit(e, now); break;
      case 'clusterEnd': W.clusterEnd(e, now); break;
      case 'vehicle': W.car(e); if (e.first && sim.layout.vehicles[e.id].type === 'icecream' && !this.alarms.some((a) => a.v.id === e.id)) this.alarm(sim.layout.vehicles[e.id], 'icecream', now + 0.4, 1e9, 1.1); break;
      case 'slam': if (d.every('slam', 0.13, now)) { const g = clamp(0.35 + e.strength * 0.5, 0.35, 1); d.spot(d.pick('truck'), e.pos, now, 0.25 + 0.85 * g * g, { rate: d.rnd(0.8, 1.05), prio: 3 }); if (d.every('grind', 0.7, now)) d.spot('grind', e.pos, now, g * 0.55, { rate: d.rnd(0.8, 1.05), prio: 2 }); } break;
      case 'contact': W.contact(e); break;
      case 'shards': W.glass(e, now); break;
      case 'spill': W.spill(e, now); break;
      case 'ignite': W.ignite(e, now); break;
      case 'sonic': W.sonic(e, now, this.crashT < 0 ? 9 : this.crashT); break;
      case 'meltdown': W.meltdown(now); break;
      case 'failsafe': d.hero('offline', now, 0.5, { rate: 1.12 - 0.14 * e.down, delay: W.blackout ? 2.4 : 0.12, prio: 7 }); break;
      case 'silo': if (e.state === 'dented') d.spot('bong', e.pos, now, 1.1, { ref: 420, prio: 7 }); else { d.hero('hatch', now, 0.95, { prio: 8 }); d.hero('chime', now, 0.4, { delay: 0.15, prio: 7, rate: 0.84 }); mix.duck(now, 0.5, 1.8, 0.4); } break;
      case 'dock': trip.dockEvent(e, now); break;
      case 'tli': trip.tli(now); break;
      case 'tliDenied': trip.denied(now); break;
      case 'lunarHit': trip.lunarHit(e, sim, now); break;
      case 'moonNudge': trip.nudge(e, now); break;
      case 'prop': this.prop(sim.layout.props[e.id].type, e, now); break;
      case 'splash': if (d.every('splash', 0.14, now)) d.spot(e.strength > 0.55 ? 'splash' : d.pick('splish'), e.pos, now, clamp(0.25 + e.strength * 0.7, 0.25, 1.1), { ref: d.sea ? 220 : 120, rate: d.rnd(0.85, 1.2) * (e.strength > 1.5 ? 0.8 : 1), prio: e.strength > 0.55 ? 4 : 2 }); break;
      case 'firework': this.firework(e, f, now); break;
      case 'damage': if (!moon && e.first && this.crashT > 0.6 && e.value >= 2e6 && d.every('till', 0.45, now)) d.one(d.pick('coin'), now, { gain: 0.16 + 0.14 * smooth(Math.log10(e.value), 6, 8.5), bus: 'ui', rate: d.rnd(0.94, 1.1), pan: d.locate(e.pos).pan * 0.7, prio: 1 }); break; // every new kind of damage has a price, and it can be heard dropping
    }
  }
  /** Every whole Mach number: the sound drops out from under you for a moment, then comes back angrier. */
  private mach(n: number, now: number): void { const { d } = this; d.hero('mach', now, 0.34 + 0.05 * n, { rate: 1.1 - 0.06 * n, prio: 7 }); this.mix.duck(now, 0.7, 0.16 + 0.03 * n, 0.22); }
  /** Something that used to be in orbit. */
  private debris(e: Ev<'orbitalHit'>, now: number): void {
    const { d } = this, k = clamp((Math.log10(Math.max(1, e.energy)) - 7.2) / 2.6); this.wreck.focus(e.pos, 2 + 5 * k); this.wreck.rubble = Math.min(1.5, this.wreck.rubble + 0.25 + 0.4 * k); if (!d.every('orbital', 0.07, now) || d.v.playing('orbital') > 5) return;
    d.spot(d.pick(k > 0.55 ? 'boomL' : 'boomM'), e.pos, now, 0.95 + 0.35 * k, { ref: 420, rate: d.rnd(0.8, 1) * (1.1 - 0.25 * k), prio: 5, tag: 'orbital', big: true }); d.spot(d.pick(k > 0.4 ? 'smash' : 'beam'), e.pos, now, 0.6 + 0.3 * k, { ref: 380, rate: d.rnd(0.7, 0.95), delay: 0.015, prio: 4, tag: 'orbital' });
    const l = d.locate(e.pos, 420); this.mix.duck(now + l.delay, (0.4 + 0.35 * k) * (0.4 + 0.6 * l.gain), 0.22, 0.3);
  }

  private pickup(e: Ev<'pickup'>, now: number): void {
    const o = { bus: 'hero' as Bus, prio: 6 };
    if (e.type === 'half') this.d.one('dud', now, { ...o, gain: 0.6 }); else if (e.type === 'heartbreaker') { this.d.one('dud', now, { ...o, gain: 0.75, rate: 0.8 }); this.d.one('glass3', now, { ...o, gain: 0.5, delay: 0.04 }); } else if (e.type === 'crashbreaker') { this.d.one('charge', now, { ...o, gain: 0.6 }); this.d.one('pickup', now, { ...o, gain: 0.5 }); } else if (e.type === 'fuel') this.d.one('fuel', now, { ...o, gain: 0.6 }); else if (e.type === 'cash') this.d.one('cash', now, { ...o, gain: 0.7 });
    else this.d.one('pickup', now, { ...o, gain: 0.62, rate: e.type === 'x5' ? 1.335 : e.type === 'x4' ? 1.26 : e.type === 'x3' ? 1.122 : 1 });
  }

  private impact(e: Ev<'impact'>, f: AudioFrame, now: number): void {
    const wet = e.surface === 'water', { mix } = this; this.score.stop(now); if (!wet && f.sim.place > 0 && f.sim.place < 240) this.score.rush(now, 0, RUSH); if (this.riser) { this.d.v.kill(this.riser, now, 0.004); this.riser = null; }
    this.crashT = 0; this.wreck.begin(e.pos, e.surface); mix.duck(now, 0.94, 0.3, 0.35, 0.8, 0.75);
    // One blow, always the same size, and over it what was hit: the ship itself is steel, the house has windows, and a wall comes down after the rest. The tanks go up a fifth of a second later: two low blows at once eat each other.
    const { d } = this, m = wet ? null : e.surface === 'building' ? (this.wreck.material(e.pos, f.sim) ?? 'concrete') : e.surface === 'vehicle' ? 'steel' : 'asphalt', o = { bus: 'hero' as Bus, prio: 8 };
    d.one('impact', now, { ...o, gain: wet ? 0.8 : 1.12, prio: 9, rate: wet ? 0.86 : d.rnd(0.97, 1.03) });
    if (wet) d.one('splash', now, { ...o, gain: 1.2, delay: 0.01, rate: 0.9 });
    else { d.one(d.pick('boomL'), now, { ...o, gain: 0.8, delay: 0.19, rate: d.rnd(0.84, 0.94) }); d.one(d.pick('rend'), now, { ...o, gain: m === 'steel' ? 1.15 : 0.95, delay: 0.05, rate: d.rnd(0.86, 0.98) }); if (m !== 'asphalt') d.one('shatter', now, { ...o, gain: m === 'glass' ? 0.55 : 0.3, delay: 0.09, rate: d.rnd(0.92, 1.05) }); if (m !== 'steel') d.one('rubble', now, { ...o, gain: m === 'glass' ? 0.75 : 0.95, delay: 0.14, rate: d.rnd(0.84, 0.98) }); }
    // Whoever was still driving has just seen it.
    const cars = f.sim.layout.vehicles.filter((c) => c.mode === 1 && Math.hypot(c.z - e.pos[2], c.x - e.pos[0]) < 260); for (let i = 0; i < Math.min(3, cars.length); i++) this.d.one(this.d.pick('screech'), now, { gain: 0.3, rate: this.d.rnd(0.85, 1.25), pan: this.d.rnd(-0.8, 0.8), bus: 'near', delay: 0.5 + i * this.d.rnd(0.3, 0.55), prio: 2 });
  }

  /** The clock of the crash: its music stays on it, whatever the machine does, and the last five seconds are struck one by one. */
  private fifteen(f: AudioFrame, now: number): void {
    const { sim } = f, left = sim.crashLeft, at = CRASH.SECONDS - left, t = this.score.rushing(now); this.mix.musicCut.to(mixf(20000, 1300, this.slow ** 1.6), now, 0.08);
    if (t >= 0) { if (sim.phase === 'settled' && t < CRASH.SECONDS - 0.4) this.score.stopRush(now, 0.3); else if (left > 0.3 && Math.abs(t - at) > 0.3 && this.d.every('sync', 1.5, now)) this.score.rush(now, at, RUSH, 0.05); }
    const n = left > 0 && left <= 5 ? Math.ceil(left) : 0; if (n !== this.sec) { this.sec = n; if (n && t >= 0) this.d.hero('tock', now, 0.5, { rate: n === 1 ? 1.19 : 1, prio: 7 }); }
  }

  private prop(type: string, e: Ev<'prop'>, now: number): void {
    if (!this.d.every('prop', 0.07, now)) return; const r = this.d.rnd(0.9, 1.3);
    if (type === 'hydrant' || type === 'portapotty') this.d.spot(this.d.pick('splish'), e.pos, now, 0.4, { rate: r }); else if (type === 'tubeman') this.d.spot('dud', e.pos, now, 0.5, { rate: 1.9 }); else if (type === 'lamp' || type === 'signal' || type === 'meter' || type === 'scooter' || type === 'mailbox') this.d.spot(this.d.pick('clang'), e.pos, now, 0.45, { rate: r }); else this.d.spot(this.d.pick('knock'), e.pos, now, 0.45, { rate: r });
  }
  private firework(e: Ev<'firework'>, f: AudioFrame, now: number): void {
    const wait = e.fuse / clamp(f.timeScale, 0.35, 1.6), top: Vec3 = [e.pos[0] + e.vel[0] * e.fuse * 0.7, e.pos[1] + e.vel[1] * e.fuse * 0.7, e.pos[2] + e.vel[2] * e.fuse * 0.7];
    if (this.d.v.playing('whistle') < 3) this.d.spot(this.d.pick('whistle'), e.pos, now, 0.34, { ref: 220, rate: this.d.rnd(0.8, 1.3), tag: 'whistle' });
    if (this.d.v.playing('bang') < 5) { this.d.spot(this.d.pick('bang'), top, now, 0.72, { ref: 240, rate: this.d.rnd(0.85, 1.2), delay: wait, prio: 2, tag: 'bang' }); if (e.hue < 0.55) this.d.spot('crackle', top, now, 0.55, { ref: 240, rate: this.d.rnd(0.9, 1.25), delay: wait + 0.16, prio: 2, tag: 'bang' }); }
  }

  // ───────────────────────────── continuous ─────────────────────────────
  private heartbeat(f: AudioFrame, now: number, dt: number): void {
    const inside = this.scene === 'crash' && f.timeScale < 0.24 && f.sim.sinceImpact >= 0;
    if (inside) { this.wasSlow += dt; if ((this.beat -= dt) <= 0 && this.wasSlow > 0.75) { this.beat = 0.66; this.d.one('pulse', now, { gain: 0.5, bus: 'hero', prio: 7 }); } }
    else { if (this.wasSlow > 0.5 && this.scene === 'crash') this.d.hero('return', now, f.sim.world === 'moon' ? 0.25 : 0.5, { prio: 7 }); this.wasSlow = 0; this.beat = 0; }
  }

  private flight(f: AudioFrame, now: number, dt: number, scene: string): void {
    const { sim } = f, R = sim.rocket, G = sim.globe, { loops: L } = this, flying = flies(scene), town = flying && !G, burning = flying && R.burning && !R.wrecked, h = realHeight(sim), falling = !!G?.falling;
    this.way += (((f.count ?? 0) > 0 ? 0 : 1) - this.way) * (1 - Math.exp(-dt * 6)); const on = flying ? this.way : 0, air = flying ? airAt(h) : 1, hiss = on * hissAt(h), roar = on * roarAt(h), wind = on * windAt(h);
    const port = mixf(2400, 9500, air ** 1.3), fast = flying ? smooth(G ? R.speed : GLOBE.SPEED + (R.speed - DIVE.SPEED) / KEEP, GLOBE.SPEED, GLOBE.BURN_SPEED) * (1 - air) : 0; // up there you only hear the ship through the ship: its body carries the lower voices, the air is missing
    if (burning && this.burn < 0.15 && this.d.every('ignite', 0.9, now)) this.d.one('ignite', now, { gain: 0.62 + 0.08 * air, bus: air < 0.5 ? 'mid' : 'near', prio: 5, world: false, big: true });
    if (!burning && this.burnFor > 0.35 && flying) this.d.one('cutoff', now, { gain: 0.45 + 0.05 * air, bus: air < 0.5 ? 'mid' : 'near', prio: 4, world: false, big: true });
    this.burnFor = burning ? this.burnFor + dt : 0; this.burn += ((burning ? 1 : 0) - this.burn) * (1 - Math.exp(-dt * (burning ? 9 : 16)));
    const v = clamp((R.speed - 230) / 290, 0, 1.15), M = town ? R.mach : 0, hyper = smooth(M, 0.9, 3.6) * air, sky = 1 - smooth(R.pos[1], 500, 9000), T = town ? this.street.T : 9, near = 1 - smooth(T, 0, 2.2); // past Mach 1 the roar is left behind; what remains is the part that travels with you
    L.engine.set(now, flying ? this.burn * (0.105 + 0.115 * fast + ((0.3 + 0.26 * near) * (1 - 0.4 * hyper) - 0.105) * air) : 0, 0.9 + 0.12 * this.burn + 0.12 * fast + v * 0.05 * air + 0.24 * hyper, port * (1 + fast));
    const live = town && !R.wrecked; L.scream.set(now, live ? 0.15 * hiss + hyper * wind * (0.05 + 0.14 * this.burn) : 0, mixf(1.7, 0.6 + 0.12 * air + 0.1 * Math.min(M, 5) * air, past(h, [240_000, 34_000])) /* thin air whistles high, thick air low */, mixf(9000, 15000, Math.max(air, hyper))); L.tear.set(now, live ? 0.17 * smooth(M, 0.75, 2.6) * (0.55 + 0.45 * sky) * wind : 0, 0.8 + 0.12 * Math.min(M, 5), mixf(3000, 14000, hyper));
    L.entry.set(now, live ? 0.31 * roar ** 1.2 : 0, 0.85 + roar * 0.25, mixf(260, 14000, roar)); L.rattle.set(now, live ? 0.17 * roar ** 2 + 0.05 * v * v * v * wind : 0, 0.9 + roar * 0.25);
    const low = town ? smooth(900 - R.pos[1], 0, 800) : 0, quiet = scene === 'tour' || (scene === 'bill' && !this.street.busy) ? 0.1 + 0.08 * (1 - this.street.busy) : scene === 'menu' && this.d.cam.y < 3000 && sim.phase !== 'orbit' ? 0.06 : 0; L.wind.set(now, flying ? wind * (0.1 + 0.26 * v + 0.26 * low * (0.4 + 0.6 * near) + 0.15 * (1 - low) /* takes over from the roar: one swell, no valley between two */) : scene === 'crash' && R.live && R.pos[1] > 14 ? clamp(R.speed / 420, 0, 0.3) : quiet, 0.78 + (flying ? wind * (0.45 * v + 0.12 * low + 0.15 * near) : 0), flying ? mixf(700, mixf(2600, 15000, v), wind) : 5000);
    if (G && scene === 'orbit' && this.music <= 0) { const goal = !!G.lock && G.lock.reach && !falling, down = sim.dock ? 0 : 1 - smooth(G.height, GLOBE.ENTRY * 0.8, GLOBE.START[2]), t = this.tune; t[0] = falling ? 0.12 : goal ? 0.4 : 0.2; t[1] = goal ? 0.16 * down : 0; t[2] = falling ? 460 : goal ? 9000 : 1800; this.score.level(now, t[0], t[1], 0.7); if (this.d.every('open', 0.2, now)) this.mix.musicCut.to(t[2], now, 0.6); this.fuel(R.fuel, burning, falling, now, dt); }
    // The town runs by itself: ventilation, transformers, a crossing that beeps for nobody.
    const there = town ? 0.16 * smooth(1000 - R.pos[1], 0, 900) : scene === 'crash' ? 0.1 + 0.16 * smooth(this.crashT, 6, 14) : scene === 'tour' || scene === 'bill' ? 0.3 : 0, wall = scene === 'bill' ? 1500 : 6500; L.city.set(now, there * this.street.busy, 1, wall); L.surf.set(now, 1.3 * there * this.street.sea, 1, wall);
    if (town && !this.hushed && this.music <= 0) { // it goes on as it was and gets nearer: the closer, the more of everything. Where the roar is loudest it steps back a little
      const up = Math.max(near, 0.5 * past(h, [13_000, 1_500])), k = past(h, [540_000, 38_000]), t = this.tune, back = 1 - 0.22 * roar; this.score.level(now, (t[0] + (0.17 + 0.09 * up - t[0]) * k) * back, (t[1] + (0.24 + 0.22 * up - t[1]) * k) * back, 0.15); this.mix.musicCut.to(mixf(t[2], 20000, past(h, [560_000, 120_000])), now, 0.12);
    }
    if (town) this.dread(f, now); else if (this.riser && scene !== 'crash') { this.d.v.kill(this.riser, now, 0.1); this.riser = null; }
  }
  /** Fuel that goes without the engine running: something hisses. */
  private fuel(level: number, burning: boolean, falling: boolean, now: number, dt: number): void { this.leak = !burning && !falling && level < this.lastFuel - 1e-7 ? this.leak + dt : 0; this.lastFuel = level; if (this.leak > 0.5 && this.d.every('leak', 1.9, now)) this.d.one(this.d.pick('valve'), now, { gain: 0.3, rate: 0.55, bus: 'hero', prio: 3, attack: 0.05 }); }
  /** The riser is played so that its last sample coincides with the hit. Pull up and it lets go. */
  private dread(f: AudioFrame, now: number): void {
    const T = this.street.look(f.sim), s = this.d.a.sounds.riser; if (!this.hushed) this.street.pass(f.sim, now, f.realDt); if (this.hushed) { if (T > 0.6) this.hushed = false; return; } // missed it by a metre: the world breathes out again
    // A fifth of a second before contact everything holds its breath, so that the hit lands in a hole.
    if (T < 0.26) { this.hushed = true; this.mix.duck(now, 0.99, 0.4, 0.12, 0.97, 0.985); if (this.riser) this.d.v.kill(this.riser, now, 0.02); this.riser = null; this.d.one('gasp', now, { gain: 0.3, bus: 'hero', prio: 8 }); return; }
    if (this.riser) { const left = this.riser.end - now; if (T > left + 0.7 || left <= 0) { this.d.v.kill(this.riser, now, 0.15); this.riser = null; } return; }
    if (T < s.dur * 0.92 && T > 0.3 && this.d.every('riser', 0.8, now)) this.riser = this.d.one('riser', now, { gain: 0.64, bus: 'hero', prio: 8, offset: s.dur - T, attack: 0.25 });
  }

  // ───────────────────────────── the parking ─────────────────────────────
  private alarm(v: VehicleDef, s: Sound, from: number, until: number, gain = 1): void { this.alarms.push({ v, at: [v.x, v.y, v.z], loop: new Loop(this.mix, this.d.a.sounds[s], { tau: 0.012, at: this.d.rnd() }), from, until, dying: 0, gain, rate: this.d.rnd(0.94, 1.07) }); }
  /** Every parked car that is still a car objects, one after the other. */
  private chorus(f: AudioFrame, now: number, scene: string): void {
    const { sim } = f; if (this.crashT < 0 || sim.rocket.pos[1] < -20) return;
    if (this.crashT > 2.6 && !this.roused && scene !== 'bill') { // not over the paperwork: a clip saved there starts the clock again, not the cars
      this.roused = true;
      const P = this.wreck.hit, V = sim.layout.vehicles, seen = new Set<number>(), far = (v: VehicleDef) => Math.abs(Math.hypot(v.x - P[0], v.z - P[2]) - 90) + ((v.id * 37) % 60), block = (v: VehicleDef) => Math.round(v.x / 26) * 4096 + Math.round(v.z / 26);
      for (let n = 0; n < ALARMS.length; n++) { // the seven that stand best, no two of them side by side
        let v: VehicleDef | null = null, best = Infinity; for (let i = 0; i < V.length; i++) { const w = V[i]; if (w.mode !== 0 || w.type === 'forklift' || sim.vehicleWrecked[w.id] || seen.has(block(w))) continue; const q = far(w); if (q < best) { best = q; v = w; } }
        if (!v) break; seen.add(block(v)); const from = now + n * 0.8 + this.d.rnd(0, 0.5); this.alarm(v, ALARMS[n], from, n === 2 || n === 5 ? 1e9 : from + this.d.rnd(9, 17), n === 6 ? 0.9 : 1);
      }
    }
    if (this.holdOn) this.shut += f.realDt; const lift = this.wreck.blackout ? 0 : scene === 'crash' ? 0.36 + 0.44 * smooth(this.crashT, 5, 11) : 0.85 * (1 - smooth(this.shut, 1, 8)); // batteries run out; the last two hold on until we are on hold
    for (let i = 0; i < this.alarms.length; i++) {
      const a = this.alarms[i]; if (now < a.from) continue; if (now > a.until) { a.loop.set(now, 0); continue; }
      let p = a.at; if (sim.vehicleAwake[a.v.id]) { const B = sim.bodies; for (let k = 0; k < B.length; k++) if (B[k].ref === a.v.id && B[k].kind === 'vehicle') { p = B[k].pos; break; } } const l = this.d.locate(p, 150);
      if (!a.dying && sim.vehicleWrecked[a.v.id] && a.v.type !== 'icecream') { a.dying = now; a.until = now + 1.1; } // run over mid-sentence
      const sag = a.dying ? clamp((now - a.dying) / 1.1) : a.v.type === 'icecream' ? 0.12 : 0; a.loop.set(now, 0.55 * a.gain * lift * (0.25 + 0.75 * l.gain) * (1 - sag * 0.5), a.rate * (1 - 0.7 * sag), l.d < 200 ? 9000 : l.d < 450 ? 3800 : 1700, l.pan);
    }
  }

  // ───────────────────────────── the bill ─────────────────────────────
  private tally(f: AudioFrame, now: number, dt: number): void {
    const T = f.tour!, { sim } = f, d = Math.max(1, sim.damage), hero = COUNTING;
    if (!this.honked && T.t > 0.95 && this.alarms.length) { this.honked = true; this.d.one('haircut', now, { gain: 0.4, pan: 0.35, bus: 'mid', prio: 5 }); }
    if (T.shown.length > this.shown) { this.shown = T.shown.length; if (this.slamT < 0 && this.d.every('ding', 0.16, now)) this.d.one('cash', now, { ...hero, gain: 0.42, rate: 2 ** (STEPS[Math.min(10, this.shown - 1)] / 24) }); }
    if (this.slamT < 0) {
      const p = clamp(T.counted / d); this.score.level(now, 0.5 + 0.12 * p, 0.4 * p * p, 0.3); this.mix.musicCut.to(mixf(900, 7000, p), now, 0.25); this.ticks += dt * (11 + 25 * p * p); if (this.ticks >= 1 && T.counted > 0) { this.ticks %= 1; this.d.one(this.d.pick('tick'), now, { ...hero, prio: 2, gain: 0.18 + 0.16 * p, rate: 0.75 + 0.85 * p }); }
      if (T.t > 0.5 && (T.counted >= sim.damage * 0.9999 || T.t >= T.duration - 1.2)) { this.slamT = 0; this.score.stop(now, 0.01); this.d.one('slam', now, { ...hero, gain: sim.multiplier > 1 ? 1.2 : 0.9, prio: 9 }); this.mix.duck(now, 0.8, 0.7, 0.5); if (sim.multiplier < 1) this.d.one('womp', now, { ...hero, gain: 0.6, delay: 0.35, prio: 8 }); }
      return;
    }
    this.slamT += dt; if (!this.landed && this.slamT > 0.55) { this.landed = true; this.d.one('stamp', now, { ...hero, gain: 0.85, prio: 8 }); }
    if (this.slamT > (sim.multiplier < 1 ? 2.2 : 1.7)) this.bill(now); // ... and we are on hold
  }
  private bill(now: number): void { if (!this.holdOn) { this.holdOn = true; this.mix.musicCut.jump(20000, now); } this.score.hold(now, 0.42); }
}
