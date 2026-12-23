/** Music: two synchronised stems for the flight, one piece of exactly fifteen seconds for the crash, two stems for the organ, and the hold line for the bill. */
import type { Assets, Sample } from './assets.ts';
import { Knob, type Mixer } from './mixer.ts';

interface Deck { src: AudioBufferSourceNode[]; amp: GainNode[]; knobs: Knob[] }
/** Loops join just ahead of the bar line, in the quiet: on the downbeat itself coding noise differs most and the join would tick. */
const EARLY = 0.015;
export class Score {
  private flight: Deck | null = null; private hold_: Deck | null = null; private choir_: Deck | null = null; private rush_: Deck | null = null; private began = 0; private section = 0;
  constructor(private mix: Mixer, private a: Assets) {}

  private deck(tracks: Sample[], now: number, offset: number, gains: number[], attack: number): Deck {
    const { ctx } = this.mix, src = tracks.map((s) => { const b = ctx.createBufferSource(); b.buffer = s.buffer; if (!s.loop) { b.start(now, s.start + offset, Math.max(0.01, s.dur - offset)); return b; } b.loop = true; b.loopStart = s.start - EARLY; b.loopEnd = b.loopStart + s.dur; b.start(now, b.loopStart + ((offset + EARLY) % s.dur)); return b; });
    const amp = src.map((b, i) => { const g = ctx.createGain(); g.gain.setValueAtTime(0, now); b.connect(g).connect(this.mix.music); const k = gains[i]; g.gain.setTargetAtTime(k, now, attack); return g; }); this.mix.looping += src.length;
    return { src, amp, knobs: amp.map((g) => new Knob(g.gain, 0.25)) };
  }
  private drop(d: Deck | null, now: number, tau: number): void { if (d) this.mix.looping -= d.src.length; if (d) d.src.forEach((s, i) => { d.amp[i].gain.cancelScheduledValues(now); d.amp[i].gain.setTargetAtTime(0, now, tau); s.stop(now + tau * 8); }); }
  /** Open the next section of the score right now, on its downbeat. Every run gets a different one. */
  hit(now: number, pulse: number, drive: number, attack = 0.003, advance = true): void {
    this.drop(this.flight, now, 0.02); this.stopRush(now, 0.35); this.stopHold(now, 0.02); if (advance) this.section = (this.section + 1) % this.a.drops.length;
    this.flight = this.deck([this.a.pulse, this.a.drive], now, this.a.drops[this.section], [pulse, drive], attack);
  }
  level(now: number, pulse: number, drive: number, tau?: number): void { this.flight?.knobs[0].to(pulse, now, tau); this.flight?.knobs[1].to(drive, now, tau); }
  /** The crash, from its second `at` on. */
  rush(now: number, at: number, gain: number, attack = 0.003): void { if (this.rush_) this.drop(this.rush_, now, 0.05); this.rush_ = null; if (at >= this.a.rush.dur - 0.1) return; this.rush_ = this.deck([this.a.rush], now, Math.max(0, at), [gain], attack); this.began = now - at; }
  /** Which second of the crash is playing, or -1. */
  rushing(now: number): number { return this.rush_ ? now - this.began : -1; }
  stopRush(now: number, tau: number): void { this.drop(this.rush_, now, tau); this.rush_ = null; }
  hold(now: number, gain: number): void { if (!this.hold_) this.hold_ = this.deck([this.a.hold], now, this.a.hold.dur - 0.015, [gain], 0.004); this.hold_.knobs[0].to(gain, now); }
  /** The organ: soft = pedal and flutes, full = everything. Starts on its first bar whenever it is not running yet. */
  choir(now: number, soft: number, full: number, tau = 0.3): void { if (!this.choir_) this.choir_ = this.deck([this.a.sounds.organ1, this.a.sounds.organ2], now, 0, [soft, full], 0.5); this.choir_.knobs[0].to(soft, now, tau); this.choir_.knobs[1].to(full, now, tau); }
  /** sag: somebody pulled the plug out of the bellows. */
  stopChoir(now: number, tau = 0.03, sag = false): void { if (sag && this.choir_) for (const s of this.choir_.src) s.playbackRate.setTargetAtTime(0.22, now, 0.22); this.drop(this.choir_, now, tau); this.choir_ = null; }
  /** Default is a hard cut: the needle does not lift, the building it was in is gone. */
  stop(now: number, tau = 0.004): void { this.drop(this.flight, now, tau); this.flight = null; this.stopRush(now, tau); this.stopHold(now, tau); this.stopChoir(now, tau); }
  private stopHold(now: number, tau: number): void { this.drop(this.hold_, now, tau); this.hold_ = null; }
}
