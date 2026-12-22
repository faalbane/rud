/** Music: two synchronised stems for the flight, and the hold line for the bill. */
import type { Assets, Sample } from './assets.ts';
import { Knob, type Mixer } from './mixer.ts';

interface Deck { src: AudioBufferSourceNode[]; amp: GainNode[]; knobs: Knob[] }
/** Loops join just ahead of the bar line, in the quiet: on the downbeat itself coding noise differs most and the join would tick. */
const EARLY = 0.015;
export class Score {
  private flight: Deck | null = null; private hold_: Deck | null = null; private section = 0;
  constructor(private mix: Mixer, private a: Assets) {}
  get playing(): 'flight' | 'hold' | null { return this.flight ? 'flight' : this.hold_ ? 'hold' : null; }

  private deck(tracks: Sample[], now: number, offset: number, gains: number[], attack: number): Deck {
    const { ctx } = this.mix, src = tracks.map((s) => { const b = ctx.createBufferSource(); b.buffer = s.buffer; b.loop = true; b.loopStart = s.start - EARLY; b.loopEnd = b.loopStart + s.dur; b.start(now, b.loopStart + ((offset + EARLY) % s.dur)); return b; });
    const amp = src.map((b, i) => { const g = ctx.createGain(); g.gain.setValueAtTime(0, now); b.connect(g).connect(this.mix.music); const k = gains[i]; g.gain.setTargetAtTime(k, now, attack); return g; });
    return { src, amp, knobs: amp.map((g) => new Knob(g.gain, 0.25)) };
  }
  private drop(d: Deck | null, now: number, tau: number): void { if (d) d.src.forEach((s, i) => { d.amp[i].gain.cancelScheduledValues(now); d.amp[i].gain.setTargetAtTime(0, now, tau); s.stop(now + tau * 8); }); }
  /** Open the next section of the score right now, on its downbeat. Every run gets a different one. */
  hit(now: number, pulse: number, drive: number, attack = 0.003, advance = true): void {
    this.drop(this.flight, now, 0.02); this.stopHold(now, 0.02); if (advance) this.section = (this.section + 1) % this.a.drops.length;
    this.flight = this.deck([this.a.pulse, this.a.drive], now, this.a.drops[this.section], [pulse, drive], attack);
  }
  level(now: number, pulse: number, drive: number, tau?: number): void { this.flight?.knobs[0].to(pulse, now, tau); this.flight?.knobs[1].to(drive, now, tau); }
  hold(now: number, gain: number): void { if (!this.hold_) this.hold_ = this.deck([this.a.hold], now, this.a.hold.dur - 0.015, [gain], 0.004); this.hold_.knobs[0].to(gain, now); }
  /** Default is a hard cut: the needle does not lift, the building it was in is gone. */
  stop(now: number, tau = 0.004): void { this.drop(this.flight, now, tau); this.flight = null; this.stopHold(now, tau); }
  private stopHold(now: number, tau: number): void { this.drop(this.hold_, now, tau); this.hold_ = null; }
}
