/** Signal path and voices. Every call takes `now`, so the same code schedules a live context or an offline render. */
import type { Sample } from './assets.ts';

type Range = 'near' | 'mid' | 'far';
export type Bus = Range | 'hero' | 'ui';
/** Set-and-forget parameter: glides to a target, and stays quiet while the target does not change. */
export class Knob {
  private last = NaN;
  constructor(readonly p: AudioParam, private tau = 0.04) {}
  /** A number that is none is not passed on: a browser would stop the frame for it, and a sound is never worth a frame. */
  to(v: number, now: number, tau = this.tau): void { if (!Number.isFinite(v)) return; if (Math.abs(v - this.last) <= Math.abs(this.last) * 0.015 && (v !== 0 || this.last === 0)) return; this.last = v; this.p.setTargetAtTime(v, now, tau); }
  jump(v: number, now: number): void { if (!Number.isFinite(v)) return; this.last = v; this.p.cancelScheduledValues(now); this.p.setValueAtTime(v, now); }
}

/** Something loud pushes something else down, at once, and lets go again later. A deeper or a longer push in progress is never cut short. */
class Ducker {
  private depth = 0; private until = 0;
  constructor(private p: AudioParam) {}
  push(now: number, depth: number, hold: number, release: number): void {
    const held = now < this.until ? this.depth : 0, end = Math.max(now + hold, held ? this.until : 0); if (depth <= held && end - this.until < 0.02) return;
    this.depth = Math.max(depth, held); this.until = end; this.p.cancelScheduledValues(now); this.p.setTargetAtTime(1 - this.depth, now, 0.006); this.p.setTargetAtTime(1, end, release);
  }
  open(now: number): void { this.depth = this.until = 0; this.p.cancelScheduledValues(now); this.p.setTargetAtTime(1, now, 0.03); }
}

const CEILING = 0.88;
/** Undoes the limiter's built-in make-up (0.6 of its reduction at full scale) and sets how loud the whole game is. */
const MAKEUP = 0.66;
/** Everything that sounds at once, loops and music included. */
const VOICES = 46;
/** Transparent up to -4 dB, then bends towards the ceiling and never crosses it. Input domain is +-2. */
function ceiling(): Float32Array<ArrayBuffer> {
  const n = 4097, c = new Float32Array(n), k = 0.62;
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 4 - 2, a = Math.abs(x); c[i] = Math.sign(x) * (a < k ? a : k + (CEILING - k) * Math.tanh((a - k) / (CEILING - k))); }
  return c;
}
const irs = new Map<number, AudioBuffer>();
/** Streets between tall buildings: a few hard slaps, then a short dark wash, quiet enough that there are holes between the hits. In slices: a tenth of a second of arithmetic. */
function* canyon(ctx: BaseAudioContext): Generator<void, AudioBuffer, void> {
  const sr = ctx.sampleRate, had = irs.get(sr); if (had) return had;
  const n = Math.floor(sr * 1.5), b = ctx.createBuffer(2, n, sr); let seed = 1; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let y = 0;
    for (let i = 0; i < n; i++) { if (i % 2048 === 2047) yield; const t = i / sr, k = 0.06 + 0.5 * Math.exp(-t * 9); y += (rnd() - y) * k; d[i] = t < 0.018 ? 0 : (y / Math.sqrt(k)) * Math.exp(-t * 5.2) * 0.022; }
    for (const [t, g] of [[0.061, 0.5], [0.097, 0.42], [0.149, 0.34], [0.213, 0.26], [0.302, 0.18]]) { const at = Math.floor((t + c * 0.011) * sr); for (let i = 0; i < sr * 0.004; i++) d[at + i] += rnd() * g * 0.26 * (1 - i / (sr * 0.004)); }
  }
  irs.set(sr, b); return b;
}

/** Four storeys, the upper ones push the lower ones down: `big` (the hit, explosions, whole floors), details (every other single thing), beds (what lies around), music. Signals and the hero stand beside them. */
export class Mixer {
  readonly out: GainNode; readonly bus: Record<Bus, AudioNode>;
  /** The same three distances for whatever may push everything else aside. */
  readonly big: Record<Range, AudioNode>;
  readonly beds: GainNode; readonly music: GainNode;
  /** Engine and wind. They live in the basement, so on a telephone they are brought upstairs. */
  readonly ride: AudioNode;
  readonly worldCut: Knob; readonly worldGain: Knob; readonly musicCut: Knob; readonly detail: Knob; readonly blast: Knob; readonly bedding: Knob;
  /** Echo off the buildings: 1 in the street, 0 where there are none. */
  readonly wet: Knob;
  /** Sources currently looping. One-shots get whatever is left of VOICES. */
  looping = 0;
  private downDetail: Ducker; private downBeds: Ducker; private downMusic: Ducker;

  /** small: comes out of a telephone. What its loudspeaker cannot play only pushes the limiter, so there is less of that and more of what it can. */
  constructor(readonly ctx: BaseAudioContext, small = false) {
    const gain = (v: number, to?: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const eq = (type: BiquadFilterType, f: number, db: number, to: AudioNode) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = db; b.Q.value = 0.6; b.connect(to); return b; };
    const low = (f: number, to: AudioNode) => { const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; b.Q.value = 0.4; b.connect(to); return b; };
    // The basement belongs to the hit and to explosions: a hundred small things that all have a bottom are a drone, and nobody hears any of them.
    // Master: one limiter that lets the first milliseconds of a blow through, and a soft ceiling that catches them. Nothing here makes quiet things loud: the hit is loud because the rest is not.
    const limit = ctx.createDynamicsCompressor(), shaper = ctx.createWaveShaper(), master = gain(small ? 1.25 : 1, small ? eq('lowshelf', 180, -4.5, eq('peaking', 2300, 3.5, limit)) : limit); limit.threshold.value = -1; limit.knee.value = 1; limit.ratio.value = 20; limit.attack.value = 0.003; limit.release.value = 0.08; shaper.curve = ceiling();
    this.out = gain(1); limit.connect(gain(0.5 * MAKEUP)).connect(shaper).connect(this.out);
    const worldGain = gain(1, master), world = low(20000, worldGain); this.worldGain = new Knob(worldGain.gain, 0.05); this.worldCut = new Knob(world.frequency, 0.035);
    const duckDetail = gain(1, world), duckBeds = gain(1, world), duckMusic = gain(1, master), detail = gain(1, eq('highpass', 130, 0, eq('highshelf', 2600, 5, duckDetail))), blast = gain(1, eq('highpass', 38, 0, eq('highshelf', 2600, 3, world))), bedding = gain(1, duckBeds); this.downDetail = new Ducker(duckDetail.gain); this.downBeds = new Ducker(duckBeds.gain); this.downMusic = new Ducker(duckMusic.gain); this.detail = new Knob(detail.gain, 0.15); this.blast = new Knob(blast.gain, 0.15); this.bedding = new Knob(bedding.gain, 0.2);
    const verb = ctx.createConvolver(), wet = gain(1, world); verb.normalize = false; this.echo(verb); verb.connect(wet); this.wet = new Knob(wet.gain, 0.1);
    const tight = eq('highpass', 220, 0, verb), sends = [gain(0.2, tight), gain(0.36, tight), gain(0.5, tight)], ranges = (to: AudioNode): Record<Range, AudioNode> => { const near = gain(1, to), mid = low(8500, to), far = low(2300, to); near.connect(sends[0]); mid.connect(sends[1]); far.connect(sends[2]); return { near, mid, far }; };
    this.big = ranges(blast); this.bus = { ...ranges(detail), hero: gain(1, master), ui: gain(1, master) };
    this.beds = gain(1, bedding); this.ride = small ? eq('highshelf', 450, 7, this.beds) : this.beds; const mc = low(20000, duckMusic); this.musicCut = new Knob(mc.frequency, 0.12); this.music = gain(1, mc);
  }
  /** A film needs its echo from the first sample. Live there is none in orbit, where all of this begins: it is worked out bit by bit, long before the first street. */
  private echo(verb: ConvolverNode): void {
    const work = canyon(this.ctx), step = (ms: number): boolean => { const end = performance.now() + ms; for (;;) { const r = work.next(); if (r.done) { verb.buffer = r.value; return true; } if (performance.now() > end) return false; } };
    if (this.ctx instanceof OfflineAudioContext || irs.has(this.ctx.sampleRate)) step(Infinity); else { const go = () => { if (!step(1.5)) setTimeout(go, 24); }; setTimeout(go, 600); }
  }
  /** Pushes beds, details and music out of the way. `voices` is how far the single things go down, `music` the same for the score. */
  duck(now: number, depth: number, hold: number, release = 0.3, voices = depth * 0.75, music = depth * 0.8): void {
    this.downBeds.push(now, depth, hold, release); if (voices > 0) this.downDetail.push(now, voices, hold, release * 0.8); if (music > 0) this.downMusic.push(now, music, hold, release);
  }
  open(now: number): void { for (const d of [this.downDetail, this.downBeds, this.downMusic]) d.open(now); this.worldCut.jump(20000, now); for (const k of [this.worldGain, this.detail, this.blast, this.bedding, this.wet]) k.jump(1, now); this.musicCut.jump(20000, now); }
}

export interface PlayOpts { gain?: number; rate?: number; pan?: number; bus?: Bus; delay?: number; prio?: number; offset?: number; attack?: number; /** Follows slow motion. */ world?: boolean; /** Belongs to the storey above the details: not pushed down by its own kind. */ big?: boolean }
export interface Voice { src: AudioBufferSourceNode; amp: GainNode; at: number; gain: number; end: number; prio: number; rate: number; world: boolean; tag: string; /** Has stepped back already. */ back: boolean }

/** One-shots. Polyphony is bounded by clock arithmetic rather than 'ended' events, which never fire before an offline render. */
export class Voices {
  private list: Voice[] = []; private rate = 1;
  constructor(private mix: Mixer, private max = 32) {}
  get count(): number { return this.list.length; }
  playing(tag: string): number { let n = 0; for (let i = 0; i < this.list.length; i++) if (this.list[i].tag === tag) n++; return n; }

  play(s: Sample, now: number, o: PlayOpts = {}, tag = ''): Voice | null {
    const { gain = 1, rate = 1, pan = 0, bus = 'near', delay = 0, prio = 1, offset = 0, attack = 0, world = bus !== 'ui' && bus !== 'hero', big = false } = o; if (gain < 0.004 || !s.buffer) return null;
    if (this.list.length && this.list.length >= Math.min(this.max, VOICES - this.mix.looping)) { let w = this.list[0]; for (const v of this.list) if (v.prio < w.prio || (v.prio === w.prio && v.end < w.end)) w = v; if (w.prio > prio) return null; this.kill(w, now); }
    const { ctx } = this.mix, at = now + delay, src = ctx.createBufferSource(), amp = ctx.createGain(), r = rate * (world ? this.rate : 1), g = gain * s.gain, dur = s.dur - offset; let tail: AudioNode = amp;
    src.buffer = s.buffer; src.playbackRate.value = r; src.connect(amp);
    if (attack) { amp.gain.setValueAtTime(0, at); amp.gain.linearRampToValueAtTime(g, at + attack); } else amp.gain.value = g;
    if (Math.abs(pan) > 0.03) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); tail = amp.connect(p); }
    tail.connect(big && bus !== 'hero' && bus !== 'ui' ? this.mix.big[bus] : this.mix.bus[bus]); src.start(at, s.start + offset, dur);
    const v = { src, amp, at, gain: g, end: at + dur / r, prio, rate, world, tag, back: false }; this.list.push(v); return v;
  }
  kill(v: Voice, now: number, tau = 0.012): void { const i = this.list.indexOf(v); if (i < 0) return; this.list.splice(i, 1); v.amp.gain.cancelScheduledValues(now); v.amp.gain.setTargetAtTime(0, now, tau); v.src.stop(now + tau * 8); }
  /** Somebody else is speaking now: what these had left to say goes on far behind. The blow that makes it necessary also covers it up. */
  back(now: number, tags: ReadonlySet<string>, older = 0.09): void { for (let i = 0; i < this.list.length; i++) { const v = this.list[i]; if (!v.back && now - v.at > older && tags.has(v.tag)) { v.back = true; v.amp.gain.setTargetAtTime(v.gain * 0.16, now, 0.035); } } }
  update(now: number, slow: number): void {
    const L = this.list; let k = 0; for (let i = 0; i < L.length; i++) if (L[i].end > now) L[k++] = L[i]; if (k < L.length) L.length = k;
    if (Math.abs(slow - this.rate) > 0.012) { this.rate = slow; for (const v of this.list) if (v.world) { v.src.playbackRate.setTargetAtTime(v.rate * slow, now, 0.03); if (slow < 1) v.end = Math.max(v.end, now + (v.end - now) / slow); } }
  }
  /** Kill everything below a priority. */
  clear(now: number, tau = 0.02, below = Infinity): void { for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].prio < below) this.kill(this.list[i], now, tau); }
  reset(): void { this.rate = 1; }
}

export interface LoopOpts { wide?: boolean; to?: AudioNode; cut?: number; tau?: number; at?: number }
/** A looping bed that only exists while it can be heard. `wide` runs two decorrelated copies left and right. */
export class Loop {
  private n: { src: AudioBufferSourceNode[]; amp: Knob; cut: Knob; pan: Knob | null } | null = null; private idle = 0; private r = 1;
  constructor(private mix: Mixer, private s: Sample, private o: LoopOpts = {}) {}
  get on(): boolean { return this.n !== null; }
  set(now: number, gain: number, rate = 1, cut = 20000, pan = 0): void {
    if (gain < 0.003 || !this.s.buffer) { if (this.n) { this.n.amp.to(0, now); if (now - this.idle > 0.6) this.stop(now); } return; }
    this.idle = now; const n = (this.n ??= this.start(now, rate, cut)); n.amp.to(gain * this.s.gain, now); n.cut.to(cut, now); n.pan?.to(pan, now);
    if (Math.abs(rate - this.r) > 0.01) { this.r = rate; for (const s of n.src) s.playbackRate.setTargetAtTime(rate, now, 0.05); }
  }
  private start(now: number, rate: number, cut: number): NonNullable<Loop['n']> {
    const { ctx } = this.mix, { s, o } = this, amp = ctx.createGain(), f = ctx.createBiquadFilter(), wide = o.wide && s.buffer!.numberOfChannels === 1; amp.gain.setValueAtTime(0, now); f.type = 'lowpass'; f.Q.value = 0.3; f.frequency.setValueAtTime(cut, now); this.r = rate;
    let pan: Knob | null = null; const to = o.to ?? this.mix.beds; if (wide) f.connect(amp).connect(to); else { const p = ctx.createStereoPanner(); f.connect(amp).connect(p).connect(to); pan = new Knob(p.pan, 0.06); }
    const src = (wide ? [-0.75, 0.75] : [0]).map((side, i) => {
      const b = ctx.createBufferSource(); b.buffer = s.buffer; b.loop = true; b.loopStart = s.start; b.loopEnd = s.start + s.dur; b.playbackRate.value = rate;
      if (wide) { const p = ctx.createStereoPanner(); p.pan.value = side; b.connect(p).connect(f); } else b.connect(f);
      b.start(now, s.start + ((o.at ?? 0.37) + i * 0.47) % 1 * s.dur); return b;
    }); this.mix.looping += src.length;
    return { src, amp: new Knob(amp.gain, o.tau ?? 0.05), cut: new Knob(f.frequency, 0.06), pan };
  }
  stop(now: number, tau = 0.015): void { const n = this.n; if (!n) return; this.n = null; this.mix.looping -= n.src.length; n.amp.p.cancelScheduledValues(now); n.amp.p.setTargetAtTime(0, now, tau); for (const s of n.src) s.stop(now + tau * 8); }
}
