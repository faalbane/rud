/** Which encoder to use for a clip. Pure logic, no browser needed: the caller supplies the function that asks (and tries) the encoder. */
export interface Shape { w: number; h: number; fps: number }
export interface Pick { codec: 'avc' | 'vp9' | 'vp8'; container: 'mp4' | 'webm'; config: VideoEncoderConfig }

/** H.264 levels: [level_idc, macroblocks per second, macroblocks per frame, Mbit/s for Main]. */
const LEVELS = [[30, 40500, 1620, 10], [31, 108000, 3600, 14], [32, 216000, 5120, 20], [40, 245760, 8192, 20], [42, 522240, 8704, 50], [50, 589824, 22080, 135], [51, 983040, 36864, 240], [52, 2073600, 36864, 240]] as const;
const hex = (n: number) => n.toString(16).padStart(2, '0');

/** 10 Mbit/s for 720p30, 12 from 1080p on: above what X keeps after its own re-encode, below what makes uploads slow. */
export const bitrateFor = (s: Shape): number => Math.round(Math.min(12e6, Math.max(4e6, 10e6 * ((s.w * s.h * s.fps) / (1280 * 720 * 30)) ** 0.5)));

/** Lowest level that covers the picture, then the roomier ones: some hardware encoders only admit to a few of them. */
export function levelsFor(s: Shape, bitrate: number): number[] {
  const mb = Math.ceil(s.w / 16) * Math.ceil(s.h / 16), ok = LEVELS.filter((l) => l[1] >= mb * s.fps && l[2] >= mb && l[3] * 1e6 >= bitrate).map((l) => l[0]); return ok.slice(0, 4);
}
/** Best first. High profile at every level before Main before Baseline: X accepts all three, High looks best per bit. */
export function candidates(s: Shape): Pick[] {
  if (s.w % 2 || s.h % 2) throw new RangeError(`Clip size must be even, got ${s.w}x${s.h}`);
  const bitrate = bitrateFor(s), base = { width: s.w, height: s.h, framerate: s.fps, bitrate, bitrateMode: 'variable', latencyMode: 'quality' } as const, out: Pick[] = [], levels = levelsFor(s, bitrate);
  for (const profile of ['6400', '4d00', '42e0', '4200']) for (const l of levels) out.push({ codec: 'avc', container: 'mp4', config: { ...base, codec: `avc1.${profile}${hex(l)}`, avc: { format: 'avc' } } });
  const px = s.w * s.h * s.fps, vp9 = px <= 36864000 ? '31' : px <= 83558400 ? '40' : '51';
  out.push({ codec: 'vp9', container: 'webm', config: { ...base, codec: `vp09.00.${vp9}.08` } }, { codec: 'vp8', container: 'webm', config: { ...base, codec: 'vp8' } });
  return out;
}
/** The encoder behind it: levels of one profile are the same machine with another number on it. */
export const profile = (codec: string): string => (codec.startsWith('avc1.') ? codec.slice(0, 9) : codec);
/** First candidate that really works. `works` may throw: that counts as no. 'stuck' = it takes pictures and gives none back: then its other levels need not be asked, each of them would cost seconds. */
export async function choose(list: Iterable<Pick>, works: (p: Pick) => Promise<boolean | 'stuck'>): Promise<Pick | null> {
  const stuck = new Set<string>(); for (const p of list) { const kind = profile(p.config.codec); if (stuck.has(kind)) continue; const how = await works(p).catch(() => false); if (how === true) return p; if (how === 'stuck') stuck.add(kind); } return null;
}
/** MediaRecorder types for browsers without WebCodecs, best first. */
export const RECORDER_TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
