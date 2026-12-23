/**
 * The sounds baked by tools/audio/bake.py, one file per moment of a run. Every sound exists from the start and is silent until its file has been
 * unpacked: nobody waits for sound, and what most runs never need (the organ, the Moon, the end of the world) never lies in memory. Shared by the live engine and by films.
 */
import manifest from './manifest.json';

type Entry = readonly [start: number, dur: number, gain: number, loop?: number];
const PACKS = ['go', 'lift', 'low', 'fx', 'big', 'rare', 'pads'] as const;
export type Pack = (typeof PACKS)[number] | 'hold' | 'rush' | `pulse${1 | 2 | 3 | 4}` | `drive${1 | 2 | 3 | 4}`;
type M = typeof manifest;
export type Sound = keyof M['go'] | keyof M['lift'] | keyof M['low'] | keyof M['fx'] | keyof M['big'] | keyof M['rare'] | keyof M['pads'];
/** buffer: null as long as the file is not here. */
export interface Sample { buffer: AudioBuffer | null; start: number; dur: number; gain: number; loop: boolean; /** Position in the file as baked; `start` has the delay of this browser's decoder in it. */ readonly at: number }

/** Four pieces of flight music, eight bars each; a run has one of them. */
export const TUNES = 4;
/** Where the bake put its sync click. Encoder delay differs per decoder, so the click is found, not assumed. */
const MARK = 0.02;
function lag(b: AudioBuffer): number {
  const d = b.getChannelData(0), n = Math.min(d.length, Math.floor(0.2 * b.sampleRate)); let k = 0;
  for (let i = 1; i < n; i++) if (Math.abs(d[i]) > Math.abs(d[k])) k = i;
  return Math.abs(d[k]) > 0.15 ? k / b.sampleRate - MARK : 0;
}

export class Assets {
  readonly sounds = {} as Record<Sound, Sample>; readonly pulse: Sample[]; readonly drive: Sample[]; readonly hold: Sample;
  /** The fifteen seconds of the crash: not a loop, its last chord falls on second 15. */
  readonly rush: Sample;
  /** Which of the four pieces is lying ready. */
  tune = 0;
  private readonly of = new Map<Pack, Sample[]>(); private readonly jobs = new Map<Pack, Promise<void>>(); private readonly bytes = new Map<Pack, Promise<ArrayBuffer>>();
  constructor() {
    const one = (p: Pack, start: number, dur: number, gain = 1, loop = true): Sample => { const s = { buffer: null, start, at: start, dur, gain, loop }; this.of.set(p, [...(this.of.get(p) ?? []), s]); return s; }, { music: m, hold: h, rush: r } = manifest;
    for (const p of PACKS) for (const [k, [start, dur, gain, loop]] of Object.entries(manifest[p] as unknown as Record<string, Entry>)) this.sounds[k as Sound] = one(p, start, dur, gain, !!loop);
    const tunes = [1, 2, 3, 4] as const; this.pulse = tunes.map((i) => one(`pulse${i}`, m.start, m.length)); this.drive = tunes.map((i) => one(`drive${i}`, m.start, m.length)); this.hold = one('hold', h.start, h.length); this.rush = one('rush', r.start, r.length, 1, false);
  }
  /** Get the file without unpacking it: a tenth of the memory, and when it is needed it is only a moment away. */
  fetch(...packs: Pack[]): Promise<unknown> { return Promise.all(packs.map((p) => { if (this.jobs.has(p)) return null; let b = this.bytes.get(p); if (!b) { const url = `${import.meta.env.BASE_URL}assets/audio/${p}.mp3`, once = async () => { const r = await fetch(url); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.arrayBuffer(); }; b = once().catch(once); b.catch(() => this.bytes.delete(p)); this.bytes.set(p, b); } return b; })); }
  /** These are needed now. Resolves when they sound; asking again costs nothing. */
  want(...packs: Pack[]): Promise<unknown> { return Promise.all(packs.map((p) => { let j = this.jobs.get(p); if (!j) { j = this.unpack(p); this.jobs.set(p, j); j.catch(() => this.jobs.delete(p)); } return j; })); }
  /** Out of memory again. Whatever is sounding sounds to its end. Returns what was really there. */
  drop(...packs: Pack[]): Pack[] { return packs.filter((p) => { const all = this.of.get(p)!; if (!all[0].buffer) return false; this.jobs.delete(p); for (const s of all) s.buffer = null; return true; }); }
  private async unpack(p: Pack): Promise<void> {
    await this.fetch(p); const raw = await this.bytes.get(p)!; this.bytes.delete(p); let dec: BaseAudioContext; const rate = (manifest.rate as Record<string, number>)[p.replace(/\d/, '')]; try { dec = new OfflineAudioContext(1, 1, rate); } catch { dec = new OfflineAudioContext(1, 1, 44100); }
    const buffer = await dec.decodeAudioData(raw), late = lag(buffer); for (const s of this.of.get(p)!) { s.buffer = buffer; s.start = s.at + late; }
  }
}

export const stems = (i: number): Pack[] => [`pulse${i + 1}`, `drive${i + 1}`] as Pack[];
let cache: Assets | null = null;
/** One set for the whole page. */
export const audioAssets = (): Assets => (cache ??= new Assets());
/** A dome or a silo stands here: a reactor may go up, or the world end. */
export const grave = (l: { structures: readonly { style: string }[] }): boolean => l.structures.some((q) => q.style === 'dome' || q.style === 'silo');
/** For films: everything a run can meet, before the first picture. The organ, the Moon, reactors and the end of the world are eleven megabytes that few runs need: rare = this one does. */
export async function loadAudioAssets(rare = false): Promise<Assets> { const a = audioAssets(); await a.want(...PACKS.filter((p) => rare || p !== 'pads'), 'hold', 'rush', ...stems(a.tune)); return a; }
/** For the game: what the first seconds need first, then the crash, and the rest only as files. */
export async function prepareAudio(): Promise<void> { const a = audioAssets(); await a.want('go', 'lift', ...stems(a.tune)); await a.want('low', 'fx', 'big', 'rare', 'rush'); await a.fetch('hold', 'pads'); }
