/** 3, 2, 1, GO: two sounds made on the spot. At the very first LAUNCH the files may still be on their way, and this one moment must not be silent. In D minor, like everything that flies here (tools/audio/cues.py). */
import type { Sample } from './assets.ts';

const TAU = Math.PI * 2;
/** Enough for what is in them, and half the work. */
const R = 24000;
type Note = readonly [hz: number, gain: number, tau: number];
/** Notes struck together over a thump that falls from `low` Hz. Lasts d seconds. Everything that fades is multiplied down and every steady tone is turned on by one step, sample by sample: with Math.exp and Math.sin all the way a phone would miss two pictures over it. */
function* strike(notes: readonly Note[], d: number, low: number, tau: number): Generator<void, Sample> {
  const n = Math.round(d * R), buffer = new AudioBuffer({ length: n, sampleRate: R, numberOfChannels: 1 }), x = buffer.getChannelData(0), fade = (k: number) => Math.exp(-1 / (R * k)), down = fade(0.028), drop = fade(0.03), out = fade(tau), snap = fade(0.0012), tail = 0.03 * R;
  for (const [f, g, k] of notes) {
    const w = (TAU * f) / R, cw = Math.cos(w), sw = Math.sin(w), kd = fade(k); let s = 0, c = 1, e = g, bright = 1.1;
    for (let i = 0; i < n; i++) { x[i] += e * (bright > 0.002 ? Math.sin(w * i + bright * 2 * s * c) : s); const q = s * cw + c * sw; c = c * cw - s * sw; s = q; e *= kd; bright *= down; }
    yield;
  }
  let phase = 0, fall = 1, e = 0.85, open = 1;
  for (let i = 0; i < n; i++) { phase += (TAU * low * (0.42 + 0.58 * fall)) / R; x[i] = Math.tanh(1.25 * (x[i] + Math.sin(phase) * e)) * (1 - open) * Math.min(1, (n - i) / tail); fall *= drop; e *= out; open *= snap; }
  return { buffer, start: 0, at: 0, dur: d, gain: 1, loop: false };
}
let beat: Sample | null = null, go: Sample | null = null;
function* makeBeat(): Generator<void, Sample> { return (beat ??= yield* strike([[587.33, 0.5, 0.075], [1174.66, 0.15, 0.04]], 0.34, 165, 0.075)); }
function* makeGo(): Generator<void, Sample> { return (go ??= yield* strike([[587.33, 0.3, 0.3], [880, 0.36, 0.24], [1174.66, 0.4, 0.28]], 1.1, 175, 0.17)); }
const now = (g: Generator<void, Sample>): Sample => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
/** Slice by slice while the opening screen stands. */
export function* countAhead(): Generator<void> { yield* makeBeat(); yield; yield* makeGo(); }
/** The stroke for `n` figures left, 0 = GO, which whoever was quicker than the opening screen gets made on the 2: at GO there is enough to do. */
export const countIn = (n: number): Sample => { if (n === 2) now(makeGo()); return now(n ? makeBeat() : makeGo()); };
