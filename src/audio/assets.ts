/** Fetches and decodes the sound sprites baked by tools/audio/bake.py. Decoded once, shared by the live engine and by clip renders. */
import manifest from './manifest.json';

type Entry = readonly [start: number, dur: number, gain: number, loop?: number];
const PACKS = ['low', 'fx', 'big', 'pads'] as const, SPRITES = manifest as unknown as Record<(typeof PACKS)[number], Record<string, Entry>>;
const FILES = [...PACKS, 'pulse', 'drive', 'hold', 'rush'] as const;
export type Sound = keyof typeof manifest.fx | keyof typeof manifest.big | keyof typeof manifest.low | keyof typeof manifest.pads;

export interface Sample { buffer: AudioBuffer; start: number; dur: number; gain: number; loop: boolean }
export interface Assets {
  sounds: Record<Sound, Sample>;
  pulse: Sample; drive: Sample; hold: Sample;
  /** The fifteen seconds of the crash: not a loop, its last chord falls on second 15. */
  rush: Sample;
  /** Seconds into the score where a section opens with a hit. */
  drops: number[];
}

/** Plenty for material that was encoded at 24-32 kHz, and a third less memory than the hardware rate. */
const RATE = 32000;
/** Where the bake put its sync click. Encoder delay differs per decoder, so the click is found, not assumed. */
const MARK = 0.02;
let cache: Assets | null = null, pending: Promise<Assets> | null = null;
export const audioAssets = (): Assets | null => cache;

function lag(b: AudioBuffer): number {
  const d = b.getChannelData(0), n = Math.min(d.length, Math.floor(0.2 * b.sampleRate)); let k = 0;
  for (let i = 1; i < n; i++) if (Math.abs(d[i]) > Math.abs(d[k])) k = i;
  return Math.abs(d[k]) > 0.15 ? k / b.sampleRate - MARK : 0;
}

/** ctx is only needed as a fallback decoder; pass null to preload before the first user gesture. Safe to call repeatedly. */
export function loadAudioAssets(ctx: BaseAudioContext | null = null, onProgress: (p: number) => void = () => {}): Promise<Assets> {
  if (cache) { onProgress(1); return Promise.resolve(cache); }
  return (pending ??= load(ctx, onProgress).then((a) => (cache = a)).finally(() => { pending = null; }));
}

async function load(ctx: BaseAudioContext | null, onProgress: (p: number) => void): Promise<Assets> {
  let dec: BaseAudioContext; try { dec = new OfflineAudioContext(1, 1, RATE); } catch { dec = ctx ?? new OfflineAudioContext(1, 1, 44100); }
  let done = 0;
  const get = async (name: string) => {
    const url = `${import.meta.env.BASE_URL}assets/audio/${name}.mp3`, once = async () => { const r = await fetch(url); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.arrayBuffer(); };
    const buffer = await dec.decodeAudioData(await once().catch(once)); onProgress(++done / FILES.length); return { buffer, lag: lag(buffer) };
  };
  const [low, fx, big, pads, pulse, drive, hold, rush] = await Promise.all(FILES.map(get)), sounds = {} as Record<string, Sample>;
  const packs = { low, fx, big, pads };
  for (const p of PACKS) for (const [k, [start, dur, gain, loop]] of Object.entries(SPRITES[p])) { const f = packs[p]; sounds[k] = { buffer: f.buffer, start: start + f.lag, dur, gain, loop: !!loop }; }
  const { music: m, hold: h, rush: r } = manifest, tune = (f: typeof low, start: number, dur: number, loop = true): Sample => ({ buffer: f.buffer, start: start + f.lag, dur, gain: 1, loop });
  return { sounds: sounds as Assets['sounds'], pulse: tune(pulse, m.start, m.length), drive: tune(drive, m.start, m.length), hold: tune(hold, h.start, h.length), rush: tune(rush, r.start, r.length, false), drops: m.drops.map((b) => b * m.bar) };
}
