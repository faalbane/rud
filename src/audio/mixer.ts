/** Signal path and voices. Every call takes `now`, so the same code schedules a live context or an offline render. */
import type { Sample } from './assets.ts';

export type Bus = 'near' | 'mid' | 'far' | 'hero' | 'ui';
/** Set-and-forget parameter: glides to a target, and stays quiet while the target does not change. */
export class Knob {
  private last = NaN;
  constructor(readonly p: AudioParam, private tau = 0.04) {}
  /** A number that is none is not passed on: a browser would stop the frame for it, and a sound is never worth a frame. */
  to(v: number, now: number, tau = this.tau): void { if (!Number.isFinite(v)) return; if (Math.abs(v - this.last) <= Math.abs(this.last) * 0.015 && (v !== 0 || this.last === 0)) return; this.last = v; this.p.setTargetAtTime(v, now, tau); }
  jump(v: number, now: number): void { if (!Number.isFinite(v)) return; this.last = v; this.p.cancelScheduledValues(now); this.p.setValueAtTime(v, now); }
}

const CEILING = 0.88;
/** Everything that sounds at once, loops and music included. */
const VOICES = 46;
/** Transparent up to -4 dB, then bends towards the ceiling and never crosses it. Input domain is +-2. */
function ceiling(): Float32Array<ArrayBuffer> {
  const n = 4097, c = new Float32Array(n), k = 0.62;
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 4 - 2, a = Math.abs(x); c[i] = Math.sign(x) * (a < k ? a : k + (CEILING - k) * Math.tanh((a - k) / (CEILING - k))); }
  return c;
}
const irs = new Map<number, AudioBuffer>();
/** Streets between tall buildings: a few hard slaps, then a short dark wash. In slices: a tenth of a second of arithmetic. */
function* canyon(ctx: BaseAudioContext): Generator<void, AudioBuffer, void> {
  const sr = ctx.sampleRate, had = irs.get(sr); if (had) return had;
  const n = Math.floor(sr * 1.5), b = ctx.createBuffer(2, n, sr); let seed = 1; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let y = 0;
    for (let i = 0; i < n; i++) { if (i % 2048 === 2047) yield; const t = i / sr, k = 0.06 + 0.5 * Math.exp(-t * 9); y += (rnd() - y) * k; d[i] = t < 0.018 ? 0 : (y / Math.sqrt(k)) * Math.exp(-t * 5.2) * 0.05; }
    for (const [t, g] of [[0.061, 0.5], [0.097, 0.42], [0.149, 0.34], [0.213, 0.26], [0.302, 0.18]]) { const at = Math.floor((t + c * 0.011) * sr); for (let i = 0; i < sr * 0.004; i++) d[at + i] += rnd() * g * 0.22 * (1 - i / (sr * 0.004)); }
  }
  irs.set(sr, b); return b;
}

export class Mixer {
  readonly out: GainNode; readonly bus: Record<Bus, AudioNode>;
  /** Continuous beds sit on their own bus so that blasts can push them down. */
  readonly beds: GainNode; readonly music: GainNode;
  readonly worldCut: Knob; readonly worldGain: Knob; readonly musicCut: Knob;
  /** Echo off the buildings: 1 in the street, 0 where there are none. */
  readonly wet: Knob;
  /** Sources currently looping. One-shots get whatever is left of VOICES. */
  looping = 0;
  private duckers: GainNode[]; private dip = { depth: 0, until: 0 };

  constructor(readonly ctx: BaseAudioContext) {
    const gain = (v: number, to?: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const low = (f: number, to: AudioNode) => { const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; b.Q.value = 0.4; b.connect(to); return b; };
    const comp = (threshold: number, knee: number, ratio: number, attack: number, release: number) => { const c = ctx.createDynamicsCompressor(); c.threshold.value = threshold; c.knee.value = knee; c.ratio.value = ratio; c.attack.value = attack; c.release.value = release; return c; };
    // master: glue -> limiter -> soft ceiling. The gains between them undo the compressors' built-in make-up.
    const master = gain(0.85), glue = comp(-10, 8, 2.5, 0.006, 0.14), limit = comp(-3, 0, 20, 0.001, 0.06), shaper = ctx.createWaveShaper(); shaper.curve = ceiling();
    this.out = gain(1); master.connect(glue).connect(gain(0.72)).connect(limit).connect(gain(0.94 / 2)).connect(shaper).connect(this.out);
    const worldGain = gain(1, master), world = low(20000, worldGain); this.worldGain = new Knob(worldGain.gain, 0.05); this.worldCut = new Knob(world.frequency, 0.035);
    const duckBeds = gain(1, world), duckMusic = gain(1, master); this.duckers = [duckBeds, duckMusic];
    const verb = ctx.createConvolver(), wet = gain(1, world); verb.normalize = false; this.echo(verb); verb.connect(wet); this.wet = new Knob(wet.gain, 0.1);
    const near = gain(1, world), mid = low(4600, world), far = low(850, world); near.connect(gain(0.22, verb)); mid.connect(gain(0.42, verb)); far.connect(gain(0.6, verb));
    this.bus = { near, mid, far, hero: gain(1, master), ui: gain(1, master) };
    this.beds = gain(1, duckBeds); const mc = low(20000, duckMusic); this.musicCut = new Knob(mc.frequency, 0.12); this.music = gain(1, mc);
  }
  /** A film needs its echo from the first sample. Live there is none in orbit, where all of this begins: it is worked out bit by bit, long before the first street. */
  private echo(verb: ConvolverNode): void {
    const work = canyon(this.ctx), step = (ms: number): boolean => { const end = performance.now() + ms; for (;;) { const r = work.next(); if (r.done) { verb.buffer = r.value; return true; } if (performance.now() > end) return false; } };
    if (this.ctx instanceof OfflineAudioContext || irs.has(this.ctx.sampleRate)) step(Infinity); else { const go = () => { if (!step(1.5)) setTimeout(go, 24); }; setTimeout(go, 600); }
  }
  /** Blasts push music and beds out of the way; a deeper dip in progress wins. */
  duck(now: number, depth: number, hold: number, release = 0.3): void {
    if (now < this.dip.until && depth < this.dip.depth) return; this.dip = { depth, until: now + hold };
    for (const g of this.duckers) { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(1 - depth, now, 0.008); g.gain.setTargetAtTime(1, now + hold, release); }
  }
  open(now: number): void { this.dip.until = 0; for (const g of this.duckers) { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(1, now, 0.03); } this.worldCut.jump(20000, now); this.worldGain.jump(1, now); this.wet.jump(1, now); this.musicCut.jump(20000, now); }
}

export interface PlayOpts { gain?: number; rate?: number; pan?: number; bus?: Bus; delay?: number; prio?: number; offset?: number; attack?: number; /** Follows slow motion. */ world?: boolean }
export interface Voice { src: AudioBufferSourceNode; amp: GainNode; end: number; prio: number; rate: number; world: boolean; tag: string }

/** One-shots. Polyphony is bounded by clock arithmetic rather than 'ended' events, which never fire before an offline render. */
export class Voices {
  private list: Voice[] = []; private rate = 1;
  constructor(private mix: Mixer, private max = 32) {}
  get count(): number { return this.list.length; }
  playing(tag: string): number { let n = 0; for (const v of this.list) if (v.tag === tag) n++; return n; }

  play(s: Sample, now: number, o: PlayOpts = {}, tag = ''): Voice | null {
    const { gain = 1, rate = 1, pan = 0, bus = 'near', delay = 0, prio = 1, offset = 0, attack = 0, world = bus !== 'ui' && bus !== 'hero' } = o; if (gain < 0.004) return null;
    if (this.list.length && this.list.length >= Math.min(this.max, VOICES - this.mix.looping)) { let w = this.list[0]; for (const v of this.list) if (v.prio < w.prio || (v.prio === w.prio && v.end < w.end)) w = v; if (w.prio > prio) return null; this.kill(w, now); }
    const { ctx } = this.mix, at = now + delay, src = ctx.createBufferSource(), amp = ctx.createGain(), r = rate * (world ? this.rate : 1), g = gain * s.gain, dur = s.dur - offset; let tail: AudioNode = amp;
    src.buffer = s.buffer; src.playbackRate.value = r; src.connect(amp);
    if (attack) { amp.gain.setValueAtTime(0, at); amp.gain.linearRampToValueAtTime(g, at + attack); } else amp.gain.value = g;
    if (Math.abs(pan) > 0.03) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); tail = amp.connect(p); }
    tail.connect(this.mix.bus[bus]); src.start(at, s.start + offset, dur);
    const v = { src, amp, end: at + dur / r, prio, rate, world, tag }; this.list.push(v); return v;
  }
  kill(v: Voice, now: number, tau = 0.012): void { const i = this.list.indexOf(v); if (i < 0) return; this.list.splice(i, 1); v.amp.gain.cancelScheduledValues(now); v.amp.gain.setTargetAtTime(0, now, tau); v.src.stop(now + tau * 8); }
  update(now: number, slow: number): void {
    let k = 0; for (const v of this.list) if (v.end > now) this.list[k++] = v; this.list.length = k;
    if (Math.abs(slow - this.rate) > 0.012) { this.rate = slow; for (const v of this.list) if (v.world) { v.src.playbackRate.setTargetAtTime(v.rate * slow, now, 0.03); if (slow < 1) v.end = Math.max(v.end, now + (v.end - now) / slow); } }
  }
  /** Kill everything below a priority. */
  clear(now: number, tau = 0.02, below = Infinity): void { for (const v of [...this.list]) if (v.prio < below) this.kill(v, now, tau); }
  reset(): void { this.rate = 1; }
}

export interface LoopOpts { wide?: boolean; to?: AudioNode; cut?: number; tau?: number; at?: number }
/** A looping bed that only exists while it can be heard. `wide` runs two decorrelated copies left and right. */
export class Loop {
  private n: { src: AudioBufferSourceNode[]; amp: Knob; cut: Knob; pan: Knob | null } | null = null; private idle = 0; private r = 1;
  constructor(private mix: Mixer, private s: Sample, private o: LoopOpts = {}) {}
  get on(): boolean { return this.n !== null; }
  set(now: number, gain: number, rate = 1, cut = 20000, pan = 0): void {
    if (gain < 0.003) { if (this.n) { this.n.amp.to(0, now); if (now - this.idle > 0.6) this.stop(now); } return; }
    this.idle = now; const n = (this.n ??= this.start(now, rate, cut)); n.amp.to(gain * this.s.gain, now); n.cut.to(cut, now); n.pan?.to(pan, now);
    if (Math.abs(rate - this.r) > 0.01) { this.r = rate; for (const s of n.src) s.playbackRate.setTargetAtTime(rate, now, 0.05); }
  }
  private start(now: number, rate: number, cut: number): NonNullable<Loop['n']> {
    const { ctx } = this.mix, { s, o } = this, amp = ctx.createGain(), f = ctx.createBiquadFilter(), wide = o.wide && s.buffer.numberOfChannels === 1; amp.gain.setValueAtTime(0, now); f.type = 'lowpass'; f.Q.value = 0.3; f.frequency.setValueAtTime(cut, now); this.r = rate;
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
