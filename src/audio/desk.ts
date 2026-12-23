/** What every part of the soundtrack shares: the mixer, the voices, where the listener is, and a memory for not repeating itself. */
import type { Vec3 } from '../types.ts';
import type { Assets, Sound } from './assets.ts';
import { Loop, Voices, type Bus, type LoopOpts, type Mixer, type PlayOpts, type Voice } from './mixer.ts';

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x), smooth = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Interpolate frequencies by ear, not by ruler. */
export const mixf = (a: number, b: number, t: number) => a * (b / a) ** t;

export interface Place { gain: number; pan: number; bus: Bus; delay: number; d: number }
export type SpotOpts = PlayOpts & { ref?: number; tag?: string };
/** Families of takes: base name -> number of variants in the sprites. */
export type Family = 'slab' | 'glass' | 'crunch' | 'clang' | 'knock' | 'brick' | 'wood' | 'beam' | 'block' | 'slosh' | 'pour' | 'thud' | 'fold' | 'truck' | 'rain' | 'splish' | 'rend' | 'tick' | 'coin' | 'whoosh' | 'radio' | 'whoomph' | 'tnt' | 'valve' | 'alien' | 'far' | 'zap' | 'bang' | 'whistle' | 'screech' | 'smash' | 'boomS' | 'boomM' | 'boomL';
const TAKES: Record<Family, number> = { slab: 3, glass: 3, crunch: 5, clang: 3, knock: 3, brick: 2, wood: 3, beam: 3, block: 4, slosh: 2, pour: 2, thud: 3, fold: 4, truck: 3, rain: 2, splish: 2, rend: 2, tick: 3, coin: 3, whoosh: 3, radio: 3, whoomph: 2, tnt: 4, valve: 3, alien: 2, far: 3, zap: 2, bang: 2, whistle: 2, screech: 2, smash: 2, boomS: 3, boomM: 3, boomL: 3 };

export class Desk {
  /** All around is water: whatever comes down goes in. */
  sea = false;
  readonly v: Voices; readonly cam = { x: 0, y: 0, z: 0, rx: 1, rz: 0 };
  private place: Place = { gain: 1, pan: 0, bus: 'near', delay: 0, d: 0 }; private seed = 9; private last: Record<string, number> = {}; private turn: Record<string, number> = {}; private loops: Loop[] = [];
  constructor(readonly mix: Mixer, readonly a: Assets) { this.v = new Voices(mix); }

  look(c: { x: number; y: number; z: number; fx: number; fz: number }): void { const l = Math.hypot(c.fx, c.fz) || 1, o = this.cam; o.x = c.x; o.y = c.y; o.z = c.z; o.rx = -c.fz / l; o.rz = c.fx / l; }
  rnd(a = 0, b = 1): number { this.seed = (Math.imul(this.seed, 1103515245) + 12345) & 0x7fffffff; return a + (b - a) * (this.seed / 0x7fffffff); }
  /** Rate limiter: hundreds of events a second become a handful of sounds. */
  every(key: string, seconds: number, now: number): boolean { if (now - (this.last[key] ?? -9) < seconds) return false; this.last[key] = now; return true; }
  /** Next take of a family: never the same one twice in a row. */
  pick(base: Family): Sound { const n = TAKES[base], k = (this.turn[base] = ((this.turn[base] ?? Math.floor(this.rnd(0, n))) + 1 + (n > 2 ? Math.floor(this.rnd(0, n - 1)) : 0)) % n); return `${base}${k + 1}` as Sound; }
  loop(s: Sound, o?: LoopOpts): Loop { const l = new Loop(this.mix, this.a.sounds[s], o); this.loops.push(l); return l; }
  /** What the ear still has in it from the loudest thing of the last moments, and how crowded those moments were. A sound that starts far below that is only mud; in a crowd it has to be louder than what is there to be let in. That is the whole difference between a crash and a waterfall. */
  private top = 0; private topAt = -9; private crowd = 0; private crowdAt = -9;
  one(s: Sound, now: number, o: PlayOpts = {}, tag: string = s): Voice | null {
    const S = this.a.sounds[s], level = (o.gain ?? 1) * S.gain, left = this.top * Math.exp(-Math.max(0, now - this.topAt) / 0.26), late = (o.delay ?? 0) > 0.15, free = o.bus === 'ui' || o.bus === 'hero' || (o.prio ?? 1) > 5;
    if (!free) { this.crowd *= Math.exp(-(now - this.crowdAt) / 0.4); this.crowdAt = now; if (!late && level < left * (0.28 + 0.24 * Math.max(0, this.crowd - 0.6))) return null; this.crowd++; }
    if (level > left && !late && o.bus !== 'ui') { this.top = level; this.topAt = now; } return this.v.play(S, now, o, tag);
  }
  /** Straight to the front row: not muffled by slow motion or vacuum, not pushed down by explosions. */
  hero(s: Sound, now: number, gain: number, o: PlayOpts = {}): Voice | null { return this.one(s, now, { gain, bus: 'hero', prio: 6, ...o }); }

  /** Where a sound sits relative to the lens: level, pan, how much air it came through, and when it gets here. */
  locate(p: Vec3, ref = 120): Place {
    const c = this.cam, dx = p[0] - c.x, dy = p[1] - c.y, dz = p[2] - c.z, d = Math.hypot(dx, dy, dz), o = this.place;
    o.d = d; o.gain = 1 / (1 + (d / ref) ** 1.55 * 0.8); o.pan = clamp(((dx * c.rx + dz * c.rz) / (d + 25)) * 0.95, -0.9, 0.9); o.bus = d < 190 ? 'near' : d < 480 ? 'mid' : 'far';
    o.delay = clamp((d - 140) / 343, 0, 1.4); return o; // up close picture and sound stay glued; thunder from across town is late
  }
  spot(s: Sound, p: Vec3, now: number, gain: number, o: SpotOpts = {}): Voice | null { const l = this.locate(p, o.ref); return this.one(s, now, { ...o, gain: gain * l.gain, pan: l.pan, bus: l.bus, delay: l.delay + (o.delay ?? 0) }, o.tag ?? s); }
  /** Everything off. */
  silence(now: number, tau = 0.02): void { this.v.clear(now, tau); for (const l of this.loops) l.stop(now, tau); }
  reset(now: number): void { this.silence(now); this.last = {}; this.top = this.crowd = 0; this.topAt = this.crowdAt = -9; }
}
