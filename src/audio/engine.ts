/** The sound of the game: turns SimView + SimEvent[] into noise. Pure consumer; works live and in an OfflineAudioContext. */
import type { AudioEngine, AudioFrame } from '../contracts.ts';
import type { SimEvent, VehicleDef, Vec3 } from '../types.ts';
import { audioAssets, loadAudioAssets, type Assets, type Sound } from './assets.ts';
import { Loop, Mixer, Voices, type Bus, type PlayOpts, type Voice } from './mixer.ts';
import { Score } from './score.ts';

export { loadAudioAssets, type Assets } from './assets.ts';

const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x), smooth = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mixf = (a: number, b: number, t: number) => a * (b / a) ** t; // interpolate frequencies by ear, not by ruler
type Ev<T extends SimEvent['t']> = Extract<SimEvent, { t: T }>;
const ALARMS: Sound[] = ['alarm3', 'alarm1', 'alarm5', 'alarm2', 'alarm6', 'alarm4', 'icecream'];
interface Alarm { v: VehicleDef; loop: Loop; from: number; until: number; dying: number; gain: number; rate: number }

export function createAudio(ctx: BaseAudioContext, assets?: Assets): AudioEngine {
  const mix = new Mixer(ctx), hush = mix.out; let e: Engine | null = null, muted = false;
  const boot = () => { const a = assets ?? audioAssets(); return a ? (e ??= new Engine(mix, a)) : null; };
  if (!boot()) loadAudioAssets(ctx).catch((err) => console.warn('[audio] no sound today', err));
  return {
    output: hush,
    update(f, now) { boot()?.update(f, now); },
    ui(s) { boot()?.ui(s, ctx.currentTime); },
    setMuted(m) { if (m === muted) return; muted = m; hush.gain.cancelScheduledValues(ctx.currentTime); hush.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.02); },
    reset(now) { boot()?.reset(now); },
  };
}

class Engine {
  private v: Voices; private score: Score; private loops: Record<'engine' | 'entry' | 'rattle' | 'wind' | 'rumble' | 'debris' | 'glass' | 'fire' | 'donut', Loop>;
  private cam = { x: 0, y: 0, z: 0, rx: 1, ry: 0, rz: 0 }; private place = { gain: 1, pan: 0, bus: 'near' as Bus, delay: 0, d: 0 };
  private seed = 9; private last: Record<string, number> = {}; private turn: Record<string, number> = {};
  // run state
  private crashT = -1; private slow = 0; private burn = 0; private burnFor = 0; private riser: Voice | null = null; private beat = 0; private wasSlow = 0;
  private rubble = 0; private shards = 0; private blaze = 0; private at: Vec3 = [0, 0, 0]; private weight = 0; private hit: Vec3 = [0, 0, 0];
  private alarms: Alarm[] = []; private roused = false; private honked = false; private hushed = false; private ticks = 0; private shown = 0; private slamT = -1; private shut = 0; private landed = false; private holdOn = false; private scene = '';

  constructor(private mix: Mixer, private a: Assets) {
    this.v = new Voices(mix); this.score = new Score(mix, a); const L = (s: Sound, o?: ConstructorParameters<typeof Loop>[2]) => new Loop(mix, a.sounds[s], o);
    this.loops = { engine: L('engine', { wide: true, tau: 0.03 }), entry: L('entry', { wide: true, tau: 0.1 }), rattle: L('rattle', { wide: true, tau: 0.08 }), wind: L('wind', { wide: true, tau: 0.15 }), rumble: L('rumble', { wide: true, tau: 0.06 }), debris: L('debris', { wide: true, tau: 0.06 }), glass: L('glass', { wide: true, tau: 0.05 }), fire: L('fire', { tau: 0.3 }), donut: L('donut', { tau: 0.08 }) };
  }
  private rnd(a = 0, b = 1): number { this.seed = (Math.imul(this.seed, 1103515245) + 12345) & 0x7fffffff; return a + (b - a) * (this.seed / 0x7fffffff); }
  /** Rate limiter: hundreds of events a second become a handful of sounds. */
  private every(key: string, seconds: number, now: number): boolean { if (now - (this.last[key] ?? -9) < seconds) return false; this.last[key] = now; return true; }
  /** Next variant of a family: never the same take twice in a row. */
  private pick(base: string, n: number): Sound { const k = (this.turn[base] = ((this.turn[base] ?? Math.floor(this.rnd(0, n))) + 1 + (n > 2 ? Math.floor(this.rnd(0, n - 1)) : 0)) % n); return `${base}${k + 1}` as Sound; }
  private one(s: Sound, now: number, o: PlayOpts = {}, tag: string = s): Voice | null { return this.v.play(this.a.sounds[s], now, o, tag); }

  /** Where a sound sits relative to the lens: level, pan, how much air it came through, and when it gets here. */
  private locate(p: Vec3, ref = 120): Engine['place'] {
    const c = this.cam, dx = p[0] - c.x, dy = p[1] - c.y, dz = p[2] - c.z, d = Math.hypot(dx, dy, dz), o = this.place;
    o.d = d; o.gain = 1 / (1 + (d / ref) ** 1.55 * 0.8); o.pan = clamp(((dx * c.rx + dy * c.ry + dz * c.rz) / (d + 25)) * 0.95, -0.9, 0.9); o.bus = d < 190 ? 'near' : d < 480 ? 'mid' : 'far';
    o.delay = clamp((d - 140) / 343, 0, 1.4); return o; // up close picture and sound stay glued; thunder from across town is late
  }
  private spot(s: Sound, p: Vec3, now: number, gain: number, o: PlayOpts & { ref?: number; tag?: string } = {}): void { const l = this.locate(p, o.ref); this.one(s, now, { ...o, gain: gain * l.gain, pan: l.pan, bus: l.bus, delay: l.delay + (o.delay ?? 0) }, o.tag ?? s); }

  reset(now: number): void {
    this.v.clear(now); for (const l of Object.values(this.loops)) l.stop(now); for (const a of this.alarms) a.loop.stop(now); this.score.stop(now, 0.03); this.mix.open(now);
    this.alarms = []; this.riser = null; this.last = {}; this.crashT = this.slamT = -1; this.slow = this.burn = this.burnFor = this.beat = this.wasSlow = this.rubble = this.shards = this.blaze = this.weight = this.ticks = this.shown = this.shut = 0; this.roused = this.honked = this.hushed = this.landed = this.holdOn = false; this.scene = '';
  }

  ui(s: 'hover' | 'click' | 'stamp' | 'tick' | 'cash' | 'record' | 'print', now: number): void {
    const p = (k: Sound, gain: number, o: PlayOpts = {}) => { this.one(k, now, { bus: 'ui', gain, prio: 5, ...o }); };
    if (s === 'hover') { if (this.every('hover', 0.04, now)) p('hover', 0.5); } else if (s === 'click') p('click', 0.8); else if (s === 'tick') p('tick', 0.5); else if (s === 'cash') p('cash', 0.55); else if (s === 'print') p('printer', 0.6);
    else { p('stamp', 1); if (s === 'record') { p('record', 0.75, { delay: 0.22 }); this.mix.duck(now + 0.15, 0.75, 1.9, 0.5); } }
  }

  update(f: AudioFrame, now: number): void {
    const { sim, realDt: dt } = f, c = this.cam;
    { const l = Math.hypot(f.cam.fx, f.cam.fz) || 1; c.x = f.cam.x; c.y = f.cam.y; c.z = f.cam.z; c.rx = -f.cam.fz / l; c.rz = f.cam.fx / l; c.ry = 0; }
    const billed = f.screen === 'invoice' || f.screen === 'clip' || (f.screen === 'board' && f.mode === 'tour'), scene = f.mode === 'menu' ? 'menu' : billed ? 'bill' : f.tour ? 'tour' : sim.phase === 'settled' ? 'crash' : sim.phase;
    if (scene !== this.scene) this.enter(scene, now);
    if (sim.sinceImpact >= 0 && scene !== 'menu') this.crashT = Math.max(0, this.crashT + dt);

    // Impact time: the world goes underwater and drops in pitch; the parts that matter (hero bus) do not.
    const deep = this.crashT >= 0 && scene === 'crash' ? smooth(0.62 - f.timeScale, 0, 0.5) ** 1.4 : 0; this.slow += (deep - this.slow) * (1 - Math.exp(-dt * 10));
    const calm = scene === 'bill' ? 0.55 : this.slamT >= 0 && this.holdOn ? 0.5 : 0; this.mix.worldCut.to(mixf(20000, 620, Math.max(this.slow, calm)), now); this.mix.worldGain.to(scene === 'bill' ? 0.4 : this.holdOn ? 0.5 : 1, now, 0.12);
    this.v.update(now, 1 - 0.4 * this.slow); this.heartbeat(f, now, dt);

    for (const e of f.events) this.on(e, f, now);
    this.flight(f, now, dt, scene); this.ruins(f, now, dt, scene); this.chorus(f, now, scene);
    if (scene === 'tour') this.tally(f, now, dt); else if (scene === 'bill') this.bill(now);
  }

  private enter(scene: string, now: number): void {
    const was = this.scene; this.scene = scene; const S = this.score;
    if (scene === 'menu') { S.hit(now, 0.36, 0, 0.9, false); this.mix.musicCut.jump(900, now); }
    else if (scene === 'orbit') { S.hit(now, 0.6, 0, 0.02); this.mix.musicCut.jump(9000, now); this.mix.musicCut.to(20000, now, 2); }
    else if (scene === 'approach') { S.hit(now, 0.5, 0.68, 0.003, was === ''); this.mix.musicCut.jump(20000, now); }
  }

  // ───────────────────────────── events ─────────────────────────────
  private on(e: SimEvent, f: AudioFrame, now: number): void {
    const { v, mix } = this;
    switch (e.t) {
      case 'phase': if (e.phase === 'approach') { this.one('punch', now, { gain: 1.05, bus: 'hero', prio: 6 }); mix.duck(now, 0.5, 0.25, 0.25); } break;
      case 'pickup': this.pickup(e, now); break;
      case 'satellite': this.one(this.pick('smash', 2), now, { gain: 0.95, bus: 'hero', prio: 6, pan: this.locate(e.pos).pan * 0.6, rate: this.rnd(0.9, 1.08) }); this.one(this.pick('boomM', 3), now, { gain: 0.45, bus: 'mid', prio: 4 }); this.one('cash', now, { gain: 0.35, bus: 'hero', delay: 0.42, prio: 4 }); mix.duck(now, 0.45, 0.2); break;
      case 'airborne': { const d = this.locate(e.pos).pan * 0.6; this.one(this.pick('smash', 2), now, { gain: 0.6, rate: this.rnd(1.15, 1.35), pan: d, prio: 5 }); if (e.value > 1e6) this.one(this.pick('boomL', 3), now, { gain: 0.7, pan: d, prio: 5 }); mix.duck(now, 0.35, 0.15); break; }
      case 'impact': this.impact(e, f, now); break;
      case 'explosion': this.explode(e, now); break;
      case 'boomReady': this.one('charge', now, { gain: 0.62, bus: 'hero', prio: 6 }); break;
      case 'boom': this.one('breaker', now, { gain: 1.35, bus: 'hero', prio: 9 }); mix.duck(now, 0.85, 0.5, 0.5); this.rubble = Math.min(1.5, this.rubble + 0.6); this.blaze = Math.min(1, this.blaze + 0.3); break;
      case 'cell': { const S = f.sim.layout.structures[e.s], glass = S.style === 'glass' || S.style === 'greenhouse' || S.style === 'retail', w = e.fate === 'dust' ? 0.6 : 1; this.rubble = Math.min(1.5, this.rubble + 0.055 * w); if (glass) this.shards = Math.min(1.3, this.shards + 0.07 * w); this.focus(e.pos, w);
        if (this.every('slab', 0.11, now) && v.playing('slab') < 5) this.spot(this.pick('slab', 2), e.pos, now, clamp(0.3 + e.energy * 0.12, 0.3, 0.75), { rate: this.rnd(0.85, 1.35), tag: 'slab' });
        if (glass && this.every('pane', 0.14, now) && v.playing('pane') < 4) this.spot(this.pick('glass', 3), e.pos, now, this.rnd(0.35, 0.65), { rate: this.rnd(0.82, 1.2), tag: 'pane' }); break; }
      case 'cluster': if (e.cells < 6) break; this.focus(e.pos, 4); if (this.every('moan', 0.55, now)) this.spot(e.cells > 90 ? 'moan1' : e.cells > 30 ? 'moan2' : 'moan3', e.pos, now, clamp(0.45 + e.cells / 260, 0.45, 1), { ref: 200, prio: 4, rate: this.rnd(0.86, 1.1), tag: 'moan' }); break;
      case 'clusterHit': this.rubble = Math.min(1.5, this.rubble + 0.03 * Math.sqrt(e.crushed + 1)); this.focus(e.pos, Math.sqrt(e.crushed));
        if (this.every('floor', 0.15, now) && v.playing('floor') < 4) this.spot(this.pick('slab', 2), e.pos, now, clamp(0.4 + e.crushed * 0.05, 0.4, 1), { ref: 170, rate: this.rnd(0.62, 0.95), prio: 2, tag: 'floor' }); break;
      case 'clusterEnd': if (this.every('land', 0.3, now)) this.spot(this.pick('far', 2), e.pos, now, 0.8, { ref: 260, rate: this.rnd(0.9, 1.2), prio: 3, tag: 'land' }); break;
      case 'vehicle': this.car(e, f, now); break;
      case 'slam': if (this.every('slam', 0.13, now)) { const g = clamp(0.35 + e.strength * 0.5, 0.35, 1); this.spot(this.pick('crunch', 5), e.pos, now, g, { rate: this.rnd(0.62, 0.8), prio: 3 }); if (this.every('grind', 0.7, now)) this.spot('grind', e.pos, now, g * 0.55, { rate: this.rnd(0.8, 1.05), prio: 2 }); } break;
      case 'contact': if (e.strength > 0.08 && this.every(e.mat, 0.075, now) && v.playing('contact') < 6) this.spot(this.pick(e.mat === 'metal' ? 'clang' : e.mat === 'glass' ? 'glass' : 'knock', e.mat === 'glass' ? 3 : 2), e.pos, now, clamp(e.strength, 0.12, 0.7) * 0.7, { rate: this.rnd(0.75, 1.4), prio: 0, tag: 'contact' }); break;
      case 'prop': this.prop(f.sim.layout.props[e.id].type, e, now); break;
      case 'splash': if (this.every('splash', 0.09, now)) this.spot('splash', e.pos, now, clamp(0.25 + e.strength * 0.6, 0.25, 1), { rate: e.strength > 0.6 ? this.rnd(0.85, 1) : this.rnd(1.25, 1.7), prio: 2 }); break;
      case 'firework': this.firework(e, f, now); break;
      case 'damage': if (e.first && this.crashT > 0.6 && e.value >= 2e7 && this.every('till', 0.8, now)) this.one('cash', now, { gain: 0.16, rate: this.rnd(1, 1.15), bus: 'hero', prio: 1 }); break;
    }
  }
  private focus(p: Vec3, w: number): void { this.weight = this.weight * 0.985 + w; const k = w / Math.max(1e-6, this.weight); for (let i = 0; i < 3; i++) this.at[i] += (p[i] - this.at[i]) * k; }

  private pickup(e: Ev<'pickup'>, now: number): void {
    const o = { bus: 'hero' as Bus, prio: 6 };
    if (e.type === 'half') this.one('dud', now, { ...o, gain: 0.6 }); else if (e.type === 'fuel') this.one('fuel', now, { ...o, gain: 0.6 }); else if (e.type === 'cash') this.one('cash', now, { ...o, gain: 0.7 });
    else this.one('pickup', now, { ...o, gain: 0.62, rate: e.type === 'x5' ? 1.335 : e.type === 'x3' ? 1.122 : 1 });
  }

  private impact(e: Ev<'impact'>, f: AudioFrame, now: number): void {
    const wet = e.surface === 'water', { mix } = this; this.score.stop(now); if (this.riser) { this.v.kill(this.riser, now, 0.004); this.riser = null; }
    this.crashT = 0; this.hit = [...e.pos]; this.at = [...e.pos]; this.weight = 6; mix.duck(now, 0.9, 0.9, 0.7);
    this.one('impact', now, { gain: wet ? 0.8 : 1.5, bus: 'hero', prio: 9, rate: wet ? 0.8 : 1 });
    if (wet) this.one('splash', now, { gain: 1.1, bus: 'hero', prio: 8, rate: 0.72 });
    else { this.one(this.pick('crunch', 5), now, { gain: 0.8, bus: 'hero', prio: 7, rate: 0.6, delay: 0.01 }); this.one('glass2', now, { gain: e.surface === 'building' ? 0.7 : 0.25, bus: 'hero', prio: 6, rate: 0.7, delay: 0.05 }); this.rubble = 0.8; this.shards = e.surface === 'building' ? 0.8 : 0.2; this.blaze = 0.5; }
    // Whoever was still driving has just seen it.
    const cars = f.sim.layout.vehicles.filter((c) => c.mode === 1 && Math.hypot(c.z - e.pos[2], c.x - e.pos[0]) < 260); for (let i = 0; i < Math.min(3, cars.length); i++) this.one(this.pick('screech', 2), now, { gain: 0.3, rate: this.rnd(0.85, 1.25), pan: this.rnd(-0.8, 0.8), bus: 'near', delay: 0.5 + i * this.rnd(0.3, 0.55), prio: 2 });
  }

  private explode(e: Ev<'explosion'>, now: number): void {
    if (e.kind === 'satellite' || e.kind === 'crashbreaker' || (e.kind === 'impact' && this.crashT < 0.05)) return;
    const p = e.power, big = p >= 2.5 ? 2 : p >= 1.5 ? 1 : 0, l = this.locate(e.pos, [110, 170, 240][big]), near = l.gain, tag = `blast${big}`; this.blaze = Math.min(1, this.blaze + 0.06 + p * 0.05); this.focus(e.pos, p * 3);
    if (this.v.playing(tag) < [4, 5, 5][big] && this.every(tag, [0.05, 0.07, 0.1][big], now)) this.spot(this.pick(['boomS', 'boomM', 'boomL'][big], 3), e.pos, now, clamp(0.6 + p * 0.14, 0.6, 1.1), { ref: [110, 170, 240][big], rate: this.rnd(0.88, 1.1), prio: 3 + big, tag });
    if (big === 2 && this.every('thunder', 0.4, now)) this.spot(this.pick('far', 2), e.pos, now, 0.75, { ref: 420, delay: 0.16, rate: this.rnd(0.9, 1.05), prio: 3, tag: 'thunder' });
    if (e.kind === 'transformer') this.spot(this.pick('zap', 2), e.pos, now, 0.85, { ref: 200, rate: this.rnd(0.9, 1.1), prio: 5, tag: 'zap' });
    if (e.kind === 'fireworks' && this.every('fizz', 0.18, now)) this.spot('crackle', e.pos, now, 0.7, { ref: 220, delay: 0.1, rate: this.rnd(0.85, 1.15), prio: 3 });
    if (near * p > 0.7) this.mix.duck(now + l.delay, clamp(0.25 + near * p * 0.16, 0, 0.7), 0.12 + p * 0.03, 0.28);
    if (near > 0.3) this.shards = Math.min(1.3, this.shards + 0.12 * p * near);
  }

  private car(e: Ev<'vehicle'>, f: AudioFrame, now: number): void {
    const k = clamp(0.3 + e.impulse * 0.05, 0.3, 1); this.focus(e.pos, 0.6);
    if (e.first && f.sim.layout.vehicles[e.id].type === 'icecream' && !this.alarms.some((a) => a.v.id === e.id)) this.alarm(f.sim.layout.vehicles[e.id], 'icecream', now + 0.4, 1e9, 1.1);
    if (this.v.playing('crunch') > 6 || !this.every('crunch', e.first ? 0.045 : 0.13, now)) return;
    const m = f.sim.layout.vehicles[e.id].type, heavy = m === 'bus' || m === 'semi' || m === 'tanker' || m === 'mixer' || m === 'garbage' || m === 'schoolbus'; this.spot(this.pick('crunch', 5), e.pos, now, k * (e.first ? 0.95 : 0.5), { rate: heavy ? this.rnd(0.68, 0.84) : this.rnd(0.9, 1.22), prio: e.first ? 2 : 1, tag: 'crunch' });
  }
  private prop(type: string, e: Ev<'prop'>, now: number): void {
    if (!this.every('prop', 0.07, now)) return; const r = this.rnd(0.9, 1.3);
    if (type === 'hydrant' || type === 'portapotty') this.spot('splash', e.pos, now, 0.4, { rate: 1.7 * r }); else if (type === 'tubeman') this.spot('dud', e.pos, now, 0.5, { rate: 1.9 }); else if (type === 'lamp' || type === 'signal' || type === 'meter' || type === 'scooter' || type === 'mailbox') this.spot(this.pick('clang', 2), e.pos, now, 0.45, { rate: r }); else this.spot(this.pick('knock', 2), e.pos, now, 0.45, { rate: r });
  }
  private firework(e: Ev<'firework'>, f: AudioFrame, now: number): void {
    const wait = e.fuse / clamp(f.timeScale, 0.35, 1.6), top: Vec3 = [e.pos[0] + e.vel[0] * e.fuse * 0.7, e.pos[1] + e.vel[1] * e.fuse * 0.7, e.pos[2] + e.vel[2] * e.fuse * 0.7];
    if (this.v.playing('whistle') < 3) this.spot(this.pick('whistle', 2), e.pos, now, 0.34, { ref: 220, rate: this.rnd(0.8, 1.3), tag: 'whistle' });
    if (this.v.playing('bang') < 5) { this.spot(this.pick('bang', 2), top, now, 0.72, { ref: 240, rate: this.rnd(0.85, 1.2), delay: wait, prio: 2, tag: 'bang' }); if (e.hue < 0.55) this.spot('crackle', top, now, 0.55, { ref: 240, rate: this.rnd(0.9, 1.25), delay: wait + 0.16, prio: 2, tag: 'bang' }); }
  }

  // ───────────────────────────── continuous ─────────────────────────────
  private heartbeat(f: AudioFrame, now: number, dt: number): void {
    const inside = this.scene === 'crash' && f.timeScale < 0.24 && f.sim.sinceImpact >= 0;
    if (inside) { this.wasSlow += dt; if ((this.beat -= dt) <= 0 && this.wasSlow > 0.75) { this.beat = 0.66; this.one('pulse', now, { gain: 0.95, bus: 'hero', prio: 7 }); } }
    else { if (this.wasSlow > 0.5 && this.scene === 'crash') this.one('return', now, { gain: 0.75, bus: 'hero', prio: 7 }); this.wasSlow = 0; this.beat = 0; }
  }

  private flight(f: AudioFrame, now: number, dt: number, scene: string): void {
    const { sim } = f, R = sim.rocket, { loops: L } = this, space = scene === 'orbit' || scene === 'entry', air = scene === 'approach', flying = space || air, burning = flying && R.burning && !R.wrecked;
    const thick = space ? clamp(R.heat * 0.8) : 1, port = mixf(210, 9500, thick ** 1.5); // up there you only hear the ship through the ship
    if (burning && this.burn < 0.15 && this.every('ignite', 0.4, now)) this.one('ignite', now, { gain: space ? 0.95 : 0.8, bus: space ? 'far' : 'near', prio: 5, world: false });
    if (!burning && this.burnFor > 0.35 && flying) this.one('cutoff', now, { gain: space ? 0.8 : 0.6, bus: space ? 'far' : 'near', prio: 4, world: false });
    this.burnFor = burning ? this.burnFor + dt : 0; this.burn += ((burning ? 1 : 0) - this.burn) * (1 - Math.exp(-dt * (burning ? 9 : 16)));
    const v = clamp((R.speed - 230) / 290, 0, 1.15); L.engine.set(now, flying ? this.burn * (space ? 0.62 : 0.36) + (space ? 0.06 : 0) : 0, 0.94 + 0.12 * this.burn + (air ? v * 0.05 : 0), port);
    const heat = flying ? R.heat : 0; L.entry.set(now, scene === 'entry' || heat > 0.02 ? 0.6 * heat ** 1.3 : 0, 0.85 + heat * 0.25, mixf(260, 14000, heat)); L.rattle.set(now, scene === 'entry' ? 0.4 * heat ** 2 : air ? 0.1 * v * v * v : 0, 0.9 + heat * 0.25);
    const low = air ? smooth(900 - R.pos[1], 0, 800) : 0, quiet = scene === 'tour' ? 0.1 : scene === 'menu' && this.cam.y < 3000 && sim.phase !== 'orbit' ? 0.06 : 0; L.wind.set(now, air ? 0.09 + 0.25 * v + 0.14 * low : scene === 'crash' && R.live && R.pos[1] > 14 ? clamp(R.speed / 420, 0, 0.35) : quiet, 0.78 + (air ? 0.45 * v + 0.12 * low : 0), air ? mixf(2600, 15000, v) : 5000);
    if (scene === 'entry') { this.score.level(now, mixf(0.6, 0.26, heat), 0, 0.15); this.mix.musicCut.to(mixf(20000, 420, smooth(heat, 0.05, 0.8)), now, 0.12); }
    if (air) this.dread(f, now); else if (this.riser && scene !== 'crash') { this.v.kill(this.riser, now, 0.1); this.riser = null; }
  }
  /** The riser is played so that its last sample coincides with the ground. Pull up and it lets go. */
  private dread(f: AudioFrame, now: number): void {
    // The camera cuts to the side a quarter second before contact: everything holds its breath, so the hit lands in a hole.
    if (f.mode === 'impact' && !this.hushed) { this.hushed = true; this.mix.duck(now, 0.93, 0.5, 0.2); if (this.riser) this.v.kill(this.riser, now, 0.05); this.riser = null; this.one('gasp', now, { gain: 0.6, bus: 'hero', prio: 8 }); }
    if (this.hushed) return;
    const { pos, vel } = f.sim.rocket, T = vel[1] < -8 ? Math.max(0, (pos[1] - 16) / -vel[1]) : 99, s = this.a.sounds.riser;
    if (this.riser) { const left = this.riser.end - now; if (T > left + 0.9 || left <= 0) { this.v.kill(this.riser, now, 0.15); this.riser = null; } return; }
    if (T < s.dur * 0.92 && T > 0.25 && this.every('riser', 0.8, now)) this.riser = this.one('riser', now, { gain: 0.72, bus: 'hero', prio: 8, offset: s.dur - T, attack: 0.25 });
  }

  private ruins(f: AudioFrame, now: number, dt: number, scene: string): void {
    const { sim } = f, { loops: L } = this, ts = clamp(f.timeScale, 0.25, 1.3), fall = Math.exp(-dt * ts); this.rubble *= fall ** 1.9; this.shards *= fall ** 2.5; if (this.crashT < 0) return;
    const l = this.locate(this.at, 190), g = 0.35 + 0.65 * l.gain, r = clamp(this.rubble), slow = 1 - 0.3 * this.slow, cut = l.d < 220 ? 16000 : 5200;
    const bed = g * (1 - 0.55 * this.slow); L.rumble.set(now, 0.34 * r * bed, slow * (0.9 + 0.15 * r), cut); L.debris.set(now, 0.27 * r * bed, slow, cut); L.glass.set(now, 0.24 * clamp(this.shards) * bed, slow, 16000);
    const F = this.locate(this.hit, 200); L.fire.set(now, 0.34 * this.blaze * (0.4 + 0.6 * F.gain) * smooth(this.crashT, 0.8, 3), 1, 9000, F.pan * 0.5);
    let roll = 0, at: Vec3 | null = null; for (const b of sim.bodies) if (b.kind === 'donut' && !b.asleep && !b.hidden) { const s = Math.hypot(b.vel[0], b.vel[2]); if (b.pos[1] < b.hy * 2.5) { roll = clamp(s / 22); at = b.pos; } }
    if (at) { const d = this.locate(at, 170); L.donut.set(now, 0.8 * roll ** 0.7 * d.gain, 0.55 + roll * 0.8, 9000, d.pan); } else L.donut.set(now, 0);
    if (scene === 'crash' && sim.phase === 'settled') this.rubble *= fall;
  }

  // ───────────────────────────── the parking ─────────────────────────────
  private alarm(v: VehicleDef, s: Sound, from: number, until: number, gain = 1): void { this.alarms.push({ v, loop: new Loop(this.mix, this.a.sounds[s], { tau: 0.012, at: this.rnd() }), from, until, dying: 0, gain, rate: this.rnd(0.94, 1.07) }); }
  /** Every parked car that is still a car objects, one after the other. */
  private chorus(f: AudioFrame, now: number, scene: string): void {
    const { sim } = f; if (this.crashT < 0 || sim.rocket.pos[1] < -20) return;
    if (this.crashT > 2.6 && !this.roused) {
      this.roused = true;
      const P = this.hit, near = sim.layout.vehicles.filter((v) => v.mode === 0 && v.type !== 'forklift' && !sim.vehicleWrecked[v.id]).map((v) => ({ v, d: Math.abs(Math.hypot(v.x - P[0], v.z - P[2]) - 90) + ((v.id * 37) % 60) })).sort((a, b) => a.d - b.d);
      const seen = new Set<string>(); let n = 0; for (const { v } of near) { const cell = `${Math.round(v.x / 26)},${Math.round(v.z / 26)}`; if (seen.has(cell)) continue; seen.add(cell); const from = now + n * 0.8 + this.rnd(0, 0.5); this.alarm(v, ALARMS[n], from, n === 2 || n === 5 ? 1e9 : from + this.rnd(9, 17), n === 6 ? 0.9 : 1); if (++n >= ALARMS.length) break; }
    }
    if (this.holdOn) this.shut += f.realDt; const lift = scene === 'crash' ? 0.36 + 0.44 * smooth(this.crashT, 5, 11) : 0.85 * (1 - smooth(this.shut, 1, 8)); // batteries run out; the last two hold on until we are on hold
    for (const a of this.alarms) {
      if (now < a.from) continue; if (now > a.until) { a.loop.set(now, 0); continue; }
      const body = sim.vehicleAwake[a.v.id] ? sim.bodies.find((b) => b.kind === 'vehicle' && b.ref === a.v.id) : null, p: Vec3 = body ? body.pos : [a.v.x, a.v.y, a.v.z], l = this.locate(p, 150);
      if (!a.dying && sim.vehicleWrecked[a.v.id] && a.v.type !== 'icecream') { a.dying = now; a.until = now + 1.1; } // run over mid-sentence
      const sag = a.dying ? clamp((now - a.dying) / 1.1) : a.v.type === 'icecream' ? 0.12 : 0; a.loop.set(now, 0.55 * a.gain * lift * (0.25 + 0.75 * l.gain) * (1 - sag * 0.5), a.rate * (1 - 0.7 * sag), l.d < 200 ? 9000 : l.d < 450 ? 3800 : 1700, l.pan);
    }
  }

  // ───────────────────────────── the bill ─────────────────────────────
  private tally(f: AudioFrame, now: number, dt: number): void {
    const T = f.tour!, { sim } = f, d = Math.max(1, sim.damage), hero = { bus: 'hero' as Bus, prio: 4 };
    if (!this.honked && T.t > 0.95 && this.alarms.length) { this.honked = true; this.one('haircut', now, { gain: 0.4, pan: 0.35, bus: 'mid', prio: 5 }); }
    if (T.shown.length > this.shown) { this.shown = T.shown.length; if (this.slamT < 0 && this.every('ding', 0.16, now)) this.one('cash', now, { ...hero, gain: 0.42, rate: 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][Math.min(10, this.shown - 1)] / 24) }); }
    if (this.slamT < 0) {
      const p = clamp(T.counted / d); this.ticks += dt * (11 + 25 * p * p); if (this.ticks >= 1 && T.counted > 0) { this.ticks %= 1; this.one('tick', now, { ...hero, prio: 2, gain: 0.18 + 0.16 * p, rate: 0.75 + 0.85 * p }); }
      if (T.t > 0.5 && (T.counted >= sim.damage * 0.9999 || T.t >= T.duration - 1.2)) { this.slamT = 0; this.one('slam', now, { ...hero, gain: sim.multiplier > 1 ? 1.2 : 0.9, prio: 9 }); this.mix.duck(now, 0.8, 0.7, 0.5); if (sim.multiplier < 1) this.one('womp', now, { ...hero, gain: 0.6, delay: 0.35, prio: 8 }); }
      return;
    }
    this.slamT += dt; if (!this.landed && this.slamT > 0.55) { this.landed = true; this.one('stamp', now, { ...hero, gain: 0.85, prio: 8 }); }
    if (this.slamT > (sim.multiplier < 1 ? 2.2 : 1.7)) this.bill(now); // ... and we are on hold
  }
  private bill(now: number): void { if (!this.holdOn) { this.holdOn = true; this.mix.musicCut.jump(20000, now); } this.score.hold(now, 0.42); }
}
