/** 3, 2, 1, GO: two sounds made on the spot. At the very first LAUNCH the files may still be on their way, and this one moment must not be silent. In D minor, like everything that flies here (tools/audio/cues.py). */
import type { Sample } from './assets.ts';

const TAU = Math.PI * 2;
type Note = readonly [hz: number, gain: number, tau: number];
/** Notes struck together over a thump that falls from `low` Hz. Lasts d seconds. */
function strike(ctx: BaseAudioContext, notes: readonly Note[], d: number, low: number, tau: number): Sample {
  const R = ctx.sampleRate, n = Math.round(d * R), buffer = ctx.createBuffer(1, n, R), x = buffer.getChannelData(0); let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / R, bright = 1.1 * Math.exp(-t / 0.028); let y = 0; for (const [f, g, k] of notes) y += g * Math.sin(TAU * f * t + bright * Math.sin(TAU * 2 * f * t)) * Math.exp(-t / k);
    phase += (TAU * low * (0.42 + 0.58 * Math.exp(-t / 0.03))) / R; y += 0.85 * Math.sin(phase) * Math.exp(-t / tau); x[i] = Math.tanh(1.25 * y) * (1 - Math.exp(-t / 0.0012)) * Math.min(1, (n - i) / (0.03 * R));
  }
  return { buffer, start: 0, at: 0, dur: d, gain: 1, loop: false };
}
let made: { rate: number; beat: Sample; go: Sample } | null = null;
/** Both, at the rate of this context. A few milliseconds the first time. */
export function countIn(ctx: BaseAudioContext): { beat: Sample; go: Sample } {
  if (made?.rate !== ctx.sampleRate) made = { rate: ctx.sampleRate, beat: strike(ctx, [[587.33, 0.5, 0.075], [1174.66, 0.15, 0.04]], 0.34, 165, 0.075), go: strike(ctx, [[587.33, 0.3, 0.3], [880, 0.36, 0.24], [1174.66, 0.4, 0.28]], 1.1, 175, 0.17) };
  return made;
}
