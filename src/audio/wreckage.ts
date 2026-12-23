/** Things hitting things in the city: materials, cars into cars, falling glass and masonry, fuel, explosives, the power station, and what comes down from orbit. */
import type { AudioFrame } from '../contracts.ts';
import type { Material, OrbitalPiece, SimEvent, SimView, Vec3 } from '../types.ts';
import { clamp, smooth, type Desk, type Family } from './desk.ts';
import type { Loop } from './mixer.ts';

type Ev<T extends SimEvent['t']> = Extract<SimEvent, { t: T }>;
/** What a material says when something hits it: lightly, hard, at which pitch and how loudly. */
const VOICE: Record<Material, { soft: Family | 'dough'; hard: Family | 'dough'; rate: number; gain: number; /** Of two materials the one with more character speaks. */ rank: number }> = {
  steel: { soft: 'clang', hard: 'beam', rate: 1, gain: 0.85, rank: 5 }, glass: { soft: 'glass', hard: 'glass', rate: 1, gain: 0.8, rank: 6 }, concrete: { soft: 'knock', hard: 'block', rate: 1, gain: 0.9, rank: 2 }, brick: { soft: 'brick', hard: 'brick', rate: 1.1, gain: 0.85, rank: 3 },
  wood: { soft: 'wood', hard: 'wood', rate: 1.05, gain: 0.9, rank: 4 }, fuel: { soft: 'slosh', hard: 'slosh', rate: 1, gain: 0.9, rank: 3 }, asphalt: { soft: 'knock', hard: 'thud', rate: 0.95, gain: 0.7, rank: 0 }, dough: { soft: 'dough', hard: 'dough', rate: 1, gain: 1, rank: 7 },
};
/** Something that touches is 14 dB quieter than something that breaks. */
const strong = (k: number): number => 0.16 + 0.95 * k ** 1.9;
/** The first of a handful, and what bounces after it. */
const AFTER = [1, 0.7, 0.56, 0.48];
const SINGLE = new Set(['contact', 'ram', 'wall', 'floor']);
interface Offer { score: number; kind: 'contact' | 'car' | 'cell'; e: Ev<'contact'> | Ev<'vehicle'> | Ev<'cell'>; k: number }
const HEAVY = new Set(['bus', 'semi', 'tanker', 'mixer', 'garbage', 'schoolbus', 'boxtruck', 'rv']);
/** Seconds of silence before the reactor. The countdown is in the picture; the sound leaves first. */
const HUSH = 0.42;
/** Wreckage from orbit is heard this many seconds before it lands. */
const SOON = 2.8, eta = (p: OrbitalPiece) => (p.landed || p.vel[1] > -20 ? 99 : p.pos[1] / -p.vel[1]);

export class Wreckage {
  /** How much of each bed is lying around right now. */
  rubble = 0; shards = 0; blaze = 0;
  /** Centre of the noise, and where it all started. */
  readonly at: Vec3 = [0, 0, 0]; readonly hit: Vec3 = [0, 0, 0]; weight = 0;
  /** The power went: nothing electric makes a sound until then. */
  dark = -1;
  /** The breath before the reactor: the engine closes the whole street down. */
  hush = false;
  private loops: Record<'rumble' | 'debris' | 'glass' | 'fire' | 'donut' | 'roll' | 'siren', Loop>; private falling: { loop: Loop; id: number }[]; private hushed = false; private clock = 0;
  constructor(private d: Desk) {
    this.loops = { rumble: d.loop('rumble', { wide: true, tau: 0.06 }), debris: d.loop('debris', { wide: true, tau: 0.06 }), glass: d.loop('glass', { wide: true, tau: 0.05 }), fire: d.loop('fire', { tau: 0.3 }), donut: d.loop('donut', { tau: 0.08 }), roll: d.loop('roll', { tau: 0.08 }), siren: d.loop('siren', { tau: 0.03, at: 0 }) };
    this.falling = [0, 1, 2].map((i) => ({ loop: d.loop('fall', { tau: 0.06, at: i * 0.31, to: d.mix.bus.near }), id: -1 }));
  }
  reset(): void { this.rubble = this.shards = this.blaze = this.weight = 0; this.dark = -1; this.hushed = this.hush = false; for (const f of this.falling) f.id = -1; this.taken = this.next = this.last = this.peak = this.nth = 0; this.gap = true; }

  /** What stands where something hit. */
  material(p: Vec3, sim: SimView): Material | null { let best = 12, m: Material | null = null; for (const s of sim.layout.structures) { const d = Math.max(Math.abs(p[0] - s.x) - s.nx * s.sx / 2, Math.abs(p[2] - s.z) - s.nz * s.sz / 2, p[1] - s.y - s.ny * s.sy); if (d < best) { best = d; m = s.style === 'retail' ? 'glass' : s.mat; } } return m; }
  /** Move the centre of the noise a little towards something of weight w. */
  focus(p: Vec3, w: number): void { this.weight = this.weight * 0.985 + w; const k = w / Math.max(1e-6, this.weight); for (let i = 0; i < 3; i++) this.at[i] += (p[i] - this.at[i]) * k; }
  begin(p: Vec3, surface: Ev<'impact'>['surface']): void { for (let i = 0; i < 3; i++) this.at[i] = this.hit[i] = p[i]; this.weight = 6; if (surface === 'water') return; this.rubble = 0.8; this.shards = surface === 'building' ? 0.8 : 0.2; this.blaze = 0.5; }

  // ───────────────────────────── single hits ─────────────────────────────
  // Hundreds of things touch each other every second. All of them are weighed where the listener stands, and only the loudest gets a sound: the ear can count about eight a second, everything beyond that is noise, and noise is what the beds are for.
  // They come in handfuls with holes between them, the way things fall; one every tenth of a second would be a machine.
  private readonly offers: Offer[] = Array.from({ length: 4 }, () => ({ score: 0, kind: 'contact', e: null as unknown as Offer['e'], k: 0 })); private taken = 0; private next = 0; private last = 0;
  private offer(kind: Offer['kind'], e: Offer['e'], p: Vec3, k: number, weight = 1): void {
    const score = this.d.locate(p).gain * (0.15 + k) * weight, Q = this.offers; let i = this.taken; if (i === Q.length) { if (score <= Q[i - 1].score) return; i--; } else this.taken++;
    const o = Q[i]; while (i > 0 && Q[i - 1].score < score) { Q[i] = Q[i - 1]; i--; } Q[i] = o; o.score = score; o.kind = kind; o.e = e; o.k = k;
  }
  /** The best of this frame, if it is time for one: or at any time if it is much louder than the one before. The first of a handful speaks up, what bounces after it is smaller, and nothing is as loud as the loudest thing of the last second unless it is as strong. */
  settle(sim: SimView, now: number, dt: number, slow: number): void {
    const Q = this.offers; this.peak *= Math.exp(-dt / 1.1); this.under = slow > 0.4;
    for (let i = 0; i < this.taken; i++) {
      const o = Q[i], burst = o.score > this.last * 1.7; if (now >= this.next || burst) {
        this.nth = burst || now > this.next + 0.06 || this.gap ? 0 : this.nth + 1; this.peak = Math.max(this.peak, o.score); this.accent = (0.4 + 0.6 * (o.score / this.peak) ** 1.5) * AFTER[Math.min(3, this.nth)];
        if (this.nth === 0) this.d.v.back(now, SINGLE); if (this.sound(o, sim, now)) { this.last = o.score; const more = this.nth < 3 && this.d.rnd() < 0.58; this.gap = !more; this.next = now + (more ? this.d.rnd(0.04, 0.095) : this.d.rnd(0.13, 0.34)) * (1 + 0.8 * slow); }
      }
      o.e = null as unknown as Offer['e'];
    }
    this.taken = 0; if (now > this.next + 0.25) this.last = 0;
  }
  private peak = 0; private nth = 0; private gap = true; private accent = 1;
  private sound(o: Offer, sim: SimView, now: number): boolean {
    if (o.kind === 'contact') { const e = o.e as Ev<'contact'>; if (e.ram) return this.crush(e.pos, now, o.k, 0.25, false, e.strength > 0.6); const m = e.b !== e.a && VOICE[e.b].rank > VOICE[e.a].rank ? e.b : e.a, hit = this.strike(m, e.pos, now, o.k); if (hit && e.a !== e.b && o.k > 0.5) this.strike(m === e.a ? e.b : e.a, e.pos, now, o.k * 0.7, 0.012); return hit; }
    if (o.kind === 'car') { const e = o.e as Ev<'vehicle'>; return this.crush(e.pos, now, o.k, clamp(e.crumple), HEAVY.has(sim.layout.vehicles[e.id].type), e.first); }
    const e = o.e as Ev<'cell'>, S = sim.layout.structures[e.s], m = S.style === 'retail' ? 'glass' : S.mat; return this.wall(m, e.pos, now, o.k);
  }
  private strike(m: Material, p: Vec3, now: number, k: number, delay = 0): boolean {
    const { d } = this, V = VOICE[m], hard = k > 0.42; if (d.v.playing('contact') > 4) return false; const f = hard ? V.hard : V.soft; if (f === 'glass' && this.under) return this.tinkle(p, now, k);
    return !!d.spot(f === 'dough' ? 'dough' : d.pick(f), p, now, V.gain * strong(k) * this.accent, { rate: V.rate * d.rnd(0.84, 1.2) * (1.12 - 0.26 * k), delay, prio: k > 0.5 ? 2 : 0, tag: 'contact' });
  }
  /** Deep in slow motion the world is under water, and glass is what still glitters above it. */
  private under = false;
  private tinkle(p: Vec3, now: number, k: number): boolean { const { d } = this, l = d.locate(p); return !!d.one(d.pick('glass'), now, { gain: 0.42 * strong(k) * this.accent * l.gain, pan: l.pan, bus: 'hero', world: true, rate: d.rnd(0.9, 1.3), prio: 2 }, 'contact'); }
  contact(e: Ev<'contact'>): void { if (e.strength >= 0.1) this.offer('contact', e, e.pos, e.ram ? clamp(0.3 + e.strength * 0.75, 0.3, 1) : e.strength, e.ram ? 1.3 : 1); }
  /** Car into anything: mass, metal and trim, thrown together differently every time. What was already wrecked has less left to give: duller, denser, no glass. */
  private crush(p: Vec3, now: number, k: number, spent: number, big: boolean, first: boolean): boolean {
    const { d } = this; if (d.v.playing('ram') > 4) return false; const z = d.rnd(0.88, 1.16) * (1 - 0.2 * spent) * (1.08 - 0.16 * k), prio = first || k > 0.6 ? 2 : 1, g = strong(k) * this.accent;
    return !!d.spot(d.pick(big && (first || k > 0.5) ? 'truck' : first ? 'crunch' : k > 0.7 ? 'thud' : 'fold'), p, now, g * (big ? 1.15 : 1), { rate: z, prio, tag: 'ram' });
  }
  car(e: Ev<'vehicle'>): void { this.focus(e.pos, 0.6); if (e.impulse < 1.5 && !e.first) return; const k = clamp(0.14 + 0.29 * Math.log10(1 + e.impulse), 0.15, 1); this.offer('car', e, e.pos, e.first ? Math.max(0.45, k) : k * 0.85, e.first ? 1.6 : 1); } // impulses run from a kiss (1) to a building (1000+)
  glass(e: Ev<'shards'>, now: number): void { const { d } = this; this.shards = Math.min(1.3, this.shards + 0.1); if (d.every('rain', 0.22, now) && d.v.playing('rain') < 3) d.spot(d.pick('rain'), e.pos, now, d.rnd(0.35, 0.7), { rate: d.rnd(0.82, 1.22), offset: d.rnd(0, 0.08), attack: 0.002, prio: 1, tag: 'rain' }); }

  // ───────────────────────────── buildings ─────────────────────────────
  cell(e: Ev<'cell'>, sim: SimView): void {
    const S = sim.layout.structures[e.s], m = S.style === 'retail' ? 'glass' : S.mat, w = e.fate === 'dust' ? 0.6 : 1; this.rubble = Math.min(1.5, this.rubble + 0.055 * w); if (m === 'glass') this.shards = Math.min(1.3, this.shards + 0.07 * w); this.focus(e.pos, w);
    this.offer('cell', e, e.pos, clamp(0.25 + e.energy * 0.13, 0.25, 0.85));
  }
  /** A room gives in: its floor, or what it was clad in, by turns. */
  private wall(m: Material, p: Vec3, now: number, k: number): boolean {
    const { d } = this; if (d.v.playing('wall') > 4) return false; const floor = d.rnd() < (m === 'concrete' ? 0.6 : m === 'glass' ? 0.4 : 0.3), f: Family = floor ? 'slab' : m === 'glass' ? 'glass' : m === 'steel' ? (d.rnd() < 0.5 ? 'beam' : 'fold') : m === 'wood' ? 'wood' : m === 'brick' ? 'brick' : m === 'fuel' ? 'slosh' : 'block'; if (f === 'glass' && this.under) return this.tinkle(p, now, k);
    return !!d.spot(d.pick(f), p, now, strong(k) * this.accent, { rate: d.rnd(0.84, 1.24) * (1.1 - 0.2 * k), prio: k > 0.6 ? 2 : 1, tag: 'wall' });
  }
  cluster(e: Ev<'cluster'>, now: number): void { if (e.cells < 6) return; this.focus(e.pos, 4); if (this.d.every('moan', 1.1, now)) this.d.spot(e.cells > 90 ? 'moan1' : e.cells > 30 ? 'moan2' : 'moan3', e.pos, now, clamp(0.26 + e.cells / 420, 0.26, 0.6), { ref: 200, prio: 4, rate: this.d.rnd(0.86, 1.1), tag: 'moan' }); }
  clusterHit(e: Ev<'clusterHit'>, now: number): void {
    const { d } = this, k = clamp(e.crushed / 14); this.rubble = Math.min(1.5, this.rubble + 0.03 * Math.sqrt(e.crushed + 1)); this.focus(e.pos, Math.sqrt(e.crushed));
    const wet = d.sea && e.pos[1] < 8; if (d.every('floor', wet ? 0.45 : 0.24, now) && d.v.playing('floor') < 3) { const v = d.spot(wet ? 'splash' : d.pick('slab'), e.pos, now, 0.45 + 0.75 * k, { ref: 170, rate: d.rnd(0.62, 0.9), prio: 3, tag: 'floor', big: k > 0.35 }); if (v && k > 0.35) d.mix.duck(now, 0.45 * k, 0.12, 0.25); }
    if (e.crushed > 5 && d.every('pour', 0.9, now)) d.spot(wet ? 'gush' : d.pick('pour'), e.pos, now, 0.4, { ref: 190, rate: d.rnd(0.8, 1.1), prio: 2, tag: 'pour' });
  }
  /** The top of a building arrives in the street. */
  clusterEnd(e: Ev<'clusterEnd'>, now: number): void { const { d } = this; if (!d.every('land', 0.7, now)) return; const l = d.locate(e.pos, 260).gain; d.spot(d.pick('far'), e.pos, now, d.sea ? 0.6 : 0.78, { ref: 260, rate: d.rnd(0.9, 1.2), prio: 4, tag: 'land', big: true }); d.spot(d.sea ? 'splash' : d.pick('pour'), e.pos, now, d.sea ? 0.95 : 0.5, { ref: 200, rate: d.rnd(0.72, 1), delay: 0.12, prio: d.sea ? 4 : 2, tag: 'pour' }); d.mix.duck(now, 0.6 * l, 0.25, 0.4); }

  // ───────────────────────────── bangs ─────────────────────────────
  explode(e: Ev<'explosion'>, now: number): void {
    const { d } = this, p = e.power; if (e.kind === 'fuel') return; if (e.kind === 'reactor') { this.reactor(e.pos, now); return; }
    const size = p >= 2.5 ? 2 : p >= 1.5 ? 1 : 0, ref = [110, 170, 240][size], l = d.locate(e.pos, ref), near = l.gain, late = l.delay, tag = `blast${size}`, hard = e.kind === 'tnt'; this.blaze = Math.min(1, this.blaze + 0.06 + p * 0.05); this.focus(e.pos, p * 3);
    if (hard) { const main = e.radius > 60; if (main) { d.hero(d.pick('tnt'), now, 0.8 * near + 0.25, { prio: 8 }); d.one('quake', now, { gain: 0.6, bus: 'mid', delay: 0.1, prio: 4, big: true }); } if (d.every('tnt', 0.028, now) && d.v.playing('tnt') < 6) d.spot(d.pick('tnt'), e.pos, now, clamp(0.75 + p * 0.1, 0.75, 1.15), { ref: 210, rate: d.rnd(0.86, 1.2), prio: 5, tag: 'tnt', big: true }); }
    if (d.v.playing(tag) < [3, 4, 4][size] && d.every(tag, [0.09, 0.13, 0.2][size], now)) d.spot(d.pick((['boomS', 'boomM', 'boomL'] as const)[size]), e.pos, now, clamp(0.6 + p * 0.2, 0.6, 1.35) * (hard ? 0.8 : 1), { ref, rate: d.rnd(0.88, 1.1), prio: 3 + size, tag, big: true });
    if (size === 2 && d.every('thunder', 1.4, now)) d.spot(d.pick('far'), e.pos, now, 0.5, { ref: 420, delay: 0.16, rate: d.rnd(0.9, 1.05), prio: 3, tag: 'thunder', big: true });
    if (e.kind === 'transformer') d.spot(d.pick('zap'), e.pos, now, 0.85, { ref: 200, rate: d.rnd(0.9, 1.1), prio: 5, tag: 'zap' });
    if (e.kind === 'fireworks' && d.every('fizz', 0.18, now)) d.spot('crackle', e.pos, now, 0.7, { ref: 220, delay: 0.1, rate: d.rnd(0.85, 1.15), prio: 3 });
    if (near * p > 0.45) d.mix.duck(now + late, clamp(0.35 + near * p * 0.2, 0, 0.85), 0.1 + p * 0.03, 0.28);
    if (near > 0.3) this.shards = Math.min(1.3, this.shards + 0.12 * p * near);
  }
  spill(e: Ev<'spill'>, now: number): void { if (this.d.every('gush', 0.2, now) && this.d.v.playing('gush') < 3) this.d.spot('gush', e.pos, now, clamp(0.3 + e.radius * 0.03, 0.3, 0.8), { ref: 150, rate: this.d.rnd(0.8, 1.15), prio: 1, tag: 'gush' }); }
  ignite(e: Ev<'ignite'>, now: number): void { const { d } = this; this.blaze = 1; this.focus(e.pos, 2); if (d.every('whoomph', 0.09, now) && d.v.playing('whoomph') < 4) d.spot(d.pick('whoomph'), e.pos, now, clamp(0.36 + e.radius * 0.025, 0.36, 0.8), { ref: 200, rate: d.rnd(0.82, 1.15) * (e.radius > 12 ? 0.9 : 1.08), prio: 4, tag: 'whoomph' }); }
  sonic(e: Ev<'sonic'>, now: number, sinceImpact: number): void {
    const { d } = this; if (!d.every('sonic', 0.22, now) || d.v.playing('sonic') > 1) return; const wait = Math.max(0, 0.45 - sinceImpact); // never on top of the impact itself
    d.spot('sonic', e.pos, now, clamp(0.45 + 0.16 * e.mach, 0.5, 1), { ref: 300, rate: d.rnd(0.9, 1.08), delay: wait, prio: 4, tag: 'sonic' }); if (e.mach > 1.5) d.spot(d.pick('rain'), e.pos, now, 0.6, { ref: 240, delay: wait + 0.14, rate: d.rnd(0.8, 1.05), prio: 2, tag: 'rain' });
  }

  /** All of downtown clears its throat. */
  quake(e: Ev<'quake'>, now: number): void {
    const { d } = this, g = 0.5 + 0.5 * e.strength; d.one('quake', now, { gain: g, bus: 'near', prio: 7 }); d.one('quake', now, { gain: 0.8 * g, rate: 0.8, bus: 'mid', delay: Math.max(0.5, e.seconds * 0.4), prio: 6 }); d.one('moan1', now, { gain: 0.6 * g, rate: 0.8, bus: 'mid', pan: -0.4, delay: 0.45, prio: 5 }); d.one('moan2', now, { gain: 0.5 * g, rate: 0.9, bus: 'far', pan: 0.5, delay: 1.3, prio: 5 }); d.mix.duck(now, 0.45, 0.6, 0.6); this.rubble = Math.min(1.5, this.rubble + 0.4 * e.strength);
  }

  // ───────────────────────────── the power station ─────────────────────────────
  meltdown(now: number): void { const { d } = this; d.hero('chime', now, 0.6, { prio: 7 }); d.hero('offline', now, 0.3, { rate: 0.8, delay: 0.02 }); d.mix.duck(now, 0.45, 1.2, 0.4); }
  private reactor(p: Vec3, now: number): void {
    const { d } = this; d.v.clear(now, 0.01, 9); this.loops.siren.stop(now, 0.006); d.mix.duck(now, 0.96, 1.9, 1.1); this.hushed = true; this.hush = false; this.dark = now + 4.2;
    d.hero('reactor', now, 1.48, { prio: 10, delay: 0.1 }); d.one('quake', now, { gain: 1, bus: 'mid', delay: 1.2, prio: 6 }); d.one('rain1', now, { gain: 0.7, bus: 'mid', delay: 1.35, prio: 5 }); d.one('far1', now, { gain: 0.9, bus: 'far', delay: 2.1, prio: 5 }); this.blaze = 1; this.rubble = this.shards = 1.2; this.focus(p, 30);
  }

  // ───────────────────────────── continuous ─────────────────────────────
  /** air = there is some; slow = how deep in slow motion. */
  update(f: AudioFrame, now: number, dt: number, scene: string, slow: number, since: number, live: boolean): void {
    const { sim } = f, { d, loops: L } = this, ts = clamp(f.timeScale, 0.25, 1.3), fall = Math.exp(-dt * ts); this.clock = now; this.rubble *= fall ** 1.9; this.shards *= fall ** 2.5; const shake = sim.quake ?? 0; if (since < 0) { L.rumble.set(now, 0.4 * shake, 0.8, 2600); return; }
    if (scene === 'crash' && sim.phase === 'settled') this.rubble *= fall;
    const l = d.locate(this.at, 190), g = 0.35 + 0.65 * l.gain, r = clamp(this.rubble), k = 1 - 0.3 * slow, cut = l.d < 220 ? 16000 : 5200, bed = g * (1 - 0.55 * slow);
    L.rumble.set(now, Math.max(0.3 * r * bed, 0.4 * shake), k * (0.9 + 0.15 * r), cut); L.debris.set(now, 0.26 * r * bed, k, cut); L.glass.set(now, 0.2 * clamp(this.shards) * bed, k, 16000);
    const O = sim.pools; if (O) for (let i = 0; i < O.length; i++) if (O[i].state === 'burning') { this.blaze = Math.max(this.blaze, 0.75); break; }
    const F = d.locate(this.hit, 200); L.fire.set(now, 0.34 * this.blaze * (0.4 + 0.6 * F.gain) * smooth(since, 0.8, 3), 1, 9000, F.pan * 0.5);
    this.rollers(sim, now); if (live) { this.incoming(sim, now, k); this.alarm(sim, now); } else { this.hush = false; L.siren.set(now, 0); for (let i = 0; i < 3; i++) this.falling[i].loop.set(now, 0); }
  }
  /** The two things in this game that are round. */
  private rollers(sim: SimView, now: number): void {
    let donut = 0, ring = 0, D: Vec3 = this.at, R: Vec3 = this.at;
    const B = sim.bodies; for (let i = 0; i < B.length; i++) { const b = B[i]; if ((b.kind !== 'donut' && b.kind !== 'ring') || b.asleep || b.hidden) continue; const s = Math.hypot(b.vel[0], b.vel[2]), low = b.pos[1] < b.hy * (b.kind === 'ring' ? 1.35 : 2.5); if (!low) continue; if (b.kind === 'donut') { donut = clamp(s / 22); D = b.pos; } else { ring = clamp(s / 60); R = b.pos; } }
    const { d, loops: L } = this; if (donut) { const l = d.locate(D, 170); L.donut.set(now, 0.8 * donut ** 0.7 * l.gain, 0.55 + donut * 0.8, 9000, l.pan); } else L.donut.set(now, 0);
    if (ring) { const l = d.locate(R, 260); L.roll.set(now, 0.95 * ring ** 0.6 * (0.3 + 0.7 * l.gain), 0.6 + ring * 0.6, 7000, l.pan * 0.7); } else L.roll.set(now, 0);
  }
  /** Satellites on their way down, the next three to arrive. Pitch falls as they get closer, because it always does. */
  private incoming(sim: SimView, now: number, k: number): void {
    const P = sim.orbital, Q = this.falling, n = P?.length ?? 0;
    for (let k3 = 0; k3 < 3; k3++) {
      const q = Q[k3]; let p: OrbitalPiece | null = null, t = SOON; for (let i = 0; i < n; i++) { const o = P![i]; if (o.id === q.id) { t = eta(o); if (t < SOON) p = o; } }
      if (!p) { q.id = -1; t = SOON; for (let i = 0; i < n; i++) { const o = P![i], e = eta(o); if (e < t && Q[0].id !== o.id && Q[1].id !== o.id && Q[2].id !== o.id) { t = e; p = o; } } if (p) q.id = p.id; }
      if (!p) { q.loop.set(now, 0); continue; } const u = t / SOON, l = this.d.locate(p.pos, 520); q.loop.set(now, (0.05 + 0.46 * (1 - u) ** 2) * (0.35 + 0.65 * l.gain) * clamp(0.5 + p.r * 0.09, 0.5, 1), k * (0.72 + 0.95 * u) * (1.15 - 0.03 * p.r), 2400 + 9000 * (1 - u), l.pan);
    }
  }
  /** Horns on the roof of the power station, until they cannot. The same horns are borrowed for the launch. */
  private alarm(sim: SimView, now: number): void {
    const { d } = this, melt = sim.meltdownIn ?? -1, launch = sim.launchIn ?? -1, S = this.loops.siren;
    if (melt >= 0 && melt < HUSH * sim.timeScale) { if (!this.hushed) { this.hushed = this.hush = true; d.v.clear(now, 0.03, 9); S.stop(now, 0.012); d.mix.duck(now, 0.985, 2, 0.6); d.hero('gasp', now, 0.35, { rate: 0.75, prio: 9 }); } return; } // the hole before the bang
    this.hush = false; if (melt < 0 && launch < 0) { S.set(now, 0); return; }
    const s = sim.layout.structures.find((q) => q.style === (melt >= 0 ? 'dome' : 'silo')); if (!s) return; const l = d.locate([s.x, 30, s.z], 330); S.set(now, 0.5 * (0.45 + 0.55 * l.gain), launch >= 0 ? 1.18 : 1, l.d < 350 ? 9000 : 3600, l.pan * 0.8);
  }
  /** Power is out: car alarms and other electrics keep quiet. */
  get blackout(): boolean { return this.clock < this.dark; }
}
