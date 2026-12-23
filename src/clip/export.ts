/**
 * Turns a replay into a video file in the browser: the host draws frame after frame as fast as it can, WebCodecs compresses them,
 * the game's sound is rendered offline on the same clock, and mediabunny writes an MP4 with its index in front, as X wants it.
 */
import { sure } from '../boot/net.ts';
import type { ClipHost, ExportClip } from '../contracts.ts';
import { loadAudioAssets } from '../audio/assets.ts';
import { PAINT } from '../ui/fonts.ts';
import { RECORDER_TYPES, candidates, choose, type Pick, type Shape } from './codecs.ts';

type Options = Parameters<ExportClip>[1];
/** What the player should be told about a finished clip. webm: X will not take the upload as it is. */
export type ClipNote = 'webm' | 'silent' | 'realtime';
export interface ClipBlob extends Blob { readonly notes: readonly ClipNote[] }
/** unsupported: this browser has no video encoder at all. failed: it has one and it broke. */
export class ClipError extends Error { constructor(readonly code: 'unsupported' | 'failed', message: string, cause?: unknown) { super(message, { cause }); this.name = 'ClipError'; } }

const RATE = 48000, LONGEST = 32; // seconds of sound to reserve: its length must be fixed before the host knows the clip's
const chan = typeof MessageChannel === 'function' ? new MessageChannel() : null, waiting: (() => void)[] = []; if (chan) chan.port1.onmessage = () => waiting.shift()?.();
/** Let the page breathe. Unlike timers this is not slowed down in background tabs. */
const breathe = () => new Promise<void>((ok) => { if (!chan) { setTimeout(ok); return; } waiting.push(ok); chan.port2.postMessage(0); });
const within = <T>(p: Promise<T>, ms: number, what: string): Promise<T> => { let id: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<never>((_, no) => { id = setTimeout(() => no(new Error(`${what} timed out`)), ms); })]).finally(() => clearTimeout(id)); };

/** isConfigSupported() is optimistic on some devices, so encode three small-talk frames and see whether anything comes out. */
async function works(p: Pick): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || !(await VideoEncoder.isConfigSupported(p.config)).supported) return false;
  const c = document.createElement('canvas'); c.width = p.config.width; c.height = p.config.height; const g = c.getContext('2d', PAINT)!; let chunks = 0, described = false, bad: unknown = null;
  const enc = new VideoEncoder({ output: (_, m) => { chunks++; described ||= !!m?.decoderConfig && (p.codec !== 'avc' || !!m.decoderConfig.description); }, error: (e) => { bad = e; } });
  try { enc.configure(p.config); for (let i = 0; i < 3; i++) { g.fillStyle = `hsl(${i * 90} 60% 50%)`; g.fillRect(i * 40, 0, c.width, c.height); const f = new VideoFrame(c, { timestamp: i * 33333, duration: 33333 }); enc.encode(f, { keyFrame: !i }); f.close(); } await within(enc.flush(), 8000, 'Encoder test'); return !bad && chunks === 3 && described; } finally { if (enc.state !== 'closed') enc.close(); }
}
const picked = new Map<string, Promise<Pick | null>>(), broken = new Set<string>(); // broken: passed the test, then died in the middle of a clip
const pick = (s: Shape) => { const k = `${s.w}x${s.h}@${s.fps}`; let p = picked.get(k); if (!p) picked.set(k, (p = choose(candidates(s).filter((c) => !broken.has(c.config.codec)), works))); return p; };
const recorderType = () => (typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype) ? undefined : RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t)));

/** What a clip made here would be. All null: do not offer the button. */
export async function canExportClip(shape: Shape = { w: 1280, h: 720, fps: 30 }): Promise<{ video: string | null; audio: string | null; container: string | null }> {
  const p = await pick(shape); if (p) return { video: p.config.codec, audio: p.container === 'mp4' ? 'mp4a.40.2' : (await opus()) ? 'opus' : null, container: p.container };
  const r = recorderType(); return r ? { video: 'MediaRecorder', audio: 'MediaRecorder', container: r.includes('mp4') ? 'mp4' : 'webm' } : { video: null, audio: null, container: null };
}

const OPUS: AudioEncoderConfig = { codec: 'opus', sampleRate: RATE, numberOfChannels: 2, bitrate: 160000 };
const opus = async () => typeof AudioEncoder !== 'undefined' && !!(await AudioEncoder.isConfigSupported(OPUS).catch(() => null))?.supported;
/** The host's own complaints (a bad replay code, say) are final: another codec would not help. */
const begin = (host: ClipHost, o: Options, audio: BaseAudioContext | null) => host.begin(o.code, o.name, o.w, o.h, audio, o.signal).catch((e) => { throw new ClipError('failed', e instanceof Error ? e.message : 'Could not load the replay.', e); });
interface Track<C> { packets: C[]; meta?: unknown }
interface Sound { data: Uint8Array; t: number; d: number }

/** Sound for `seconds` of clip as a list of packets. AAC is our own encoder: hardly any browser outside Mac and Windows has one, and its timing is exact. */
async function encodeSound(pcm: Float32Array[], container: 'mp4' | 'webm', signal: AbortSignal): Promise<Track<Sound> | null> {
  if (container === 'mp4') {
    const { AacEncoder } = await sure('clip/aac.ts', () => import('./aac.ts')), enc = new AacEncoder(RATE), packets: Sound[] = []; let last = performance.now();
    for (const data of enc.encode(pcm[0], pcm[1])) { packets.push({ data, t: (packets.length * 1024) / RATE, d: 1024 / RATE }); if (performance.now() - last > 12) { await breathe(); signal.throwIfAborted(); last = performance.now(); } }
    return { packets, meta: { decoderConfig: { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, description: enc.config } } };
  }
  if (!(await opus())) return null;
  const out: Track<Sound> = { packets: [] }; let bad: unknown = null, enc: AudioEncoder; enc = new AudioEncoder({ output: (c, m) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); out.packets.push({ data, t: c.timestamp / 1e6, d: (c.duration ?? 20000) / 1e6 }); if (m?.decoderConfig) out.meta ??= m; }, error: (e) => { bad = e; } });
  try {
    enc.configure(OPUS); const n = pcm[0].length, step = RATE / 5;
    for (let i = 0; i < n; i += step) { const k = Math.min(step, n - i), data = new Float32Array(k * 2); data.set(pcm[0].subarray(i, i + k)); data.set(pcm[1].subarray(i, i + k), k); const a = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round((i / RATE) * 1e6), data }); enc.encode(a); a.close(); }
    await within(enc.flush(), 20000, 'Audio encoder'); if (bad) throw bad; return out;
  } finally { if (enc.state !== 'closed') enc.close(); }
}

/** The offline way, for every browser with WebCodecs. Exported for dev/clip.html, which forces combinations the browser would not choose. */
export async function encodeClip(host: ClipHost, o: Options, p: Pick): Promise<ClipBlob> {
  const { signal, fps } = o, notes: ClipNote[] = p.container === 'webm' ? ['webm'] : [], chunks: EncodedVideoChunk[] = []; let meta: EncodedVideoChunkMetadata | undefined, bad: unknown = null, wake: (() => void) | null = null;
  let actx: OfflineAudioContext | null = null; try { actx = new OfflineAudioContext(2, RATE * LONGEST, RATE); await loadAudioAssets(); } catch (e) { console.warn('[clip] no sound', e); actx = null; }
  const enc = new VideoEncoder({ output: (c, m) => { chunks.push(c); if (m?.decoderConfig) meta ??= m; }, error: (e) => { bad = e; wake?.(); } }); enc.addEventListener('dequeue', () => wake?.());
  try {
    signal.throwIfAborted(); const seconds = await begin(host, o, actx), frames = Math.max(1, Math.round(seconds * fps)); enc.configure(p.config); let last = performance.now();
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted(); if (bad) throw bad;
      const f = new VideoFrame(host.frame(i / fps, 1 / fps), { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) }); try { enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); } finally { f.close(); }
      while (enc.encodeQueueSize > 3 && !bad) { await within(new Promise<void>((ok) => { wake = ok; }), 250, 'dequeue').catch(() => {}); wake = null; signal.throwIfAborted(); if (performance.now() - last > 60000) throw new Error('Video encoder stalled'); }
      if (performance.now() - last > 12) { await breathe(); last = performance.now(); } o.onProgress((0.93 * (i + 1)) / frames);
    }
    await within(enc.flush(), 60000, 'Video encoder'); if (bad) throw bad; if (!chunks.length || !meta) throw new Error('Encoder returned nothing'); signal.throwIfAborted();
    let sound: Track<Sound> | null = null;
    if (actx) try {
      const buf = await within(actx.startRendering(), 90000, 'Sound'), n = Math.min(buf.length, Math.round((frames / fps) * RATE)), pcm = [0, 1].map((c) => buf.getChannelData(c).slice(0, n)), fade = Math.round(RATE * 0.35);
      for (const a of pcm) for (let i = 0; i < fade && i < n; i++) { a[n - 1 - i] *= i / fade; if (i < 480) a[i] *= i / 480; } // no click where the player loops it
      o.onProgress(0.96); sound = await encodeSound(pcm, p.container, signal);
    } catch (e) { signal.throwIfAborted(); console.warn('[clip] silent clip', e); }
    if (!sound) notes.push('silent'); o.onProgress(0.98);

    const M = await sure('clip/mux.ts', () => import('./mux.ts')), target = new M.BufferTarget(), out = new M.Output({ target, format: p.container === 'mp4' ? new M.Mp4OutputFormat({ fastStart: 'in-memory' }) : new M.WebMOutputFormat() });
    const v = new M.EncodedVideoPacketSource(p.codec), a = sound && new M.EncodedAudioPacketSource(p.container === 'mp4' ? 'aac' : 'opus'); out.addVideoTrack(v, { frameRate: fps }); if (a) out.addAudioTrack(a); out.setMetadataTags({ title: `R.U.D. - ${o.name}` });
    await out.start(); let j = 0; const S = sound?.packets ?? [], add = (s: Sound) => a!.add(new M.EncodedPacket(s.data, 'key', s.t, s.d), j++ ? undefined : (sound!.meta as EncodedAudioChunkMetadata));
    for (let i = 0; i < chunks.length; i++) { const c = chunks[i], t = Math.round((c.timestamp * fps) / 1e6) / fps, data = new Uint8Array(c.byteLength); c.copyTo(data); while (j < S.length && S[j].t <= t) await add(S[j]); await v.add(new M.EncodedPacket(data, c.type, t, 1 / fps), i ? undefined : meta); }
    while (j < S.length) await add(S[j]); await out.finalize(); o.onProgress(1);
    return Object.assign(new Blob([target.buffer!], { type: `video/${p.container}` }), { notes });
  } finally { if (enc.state !== 'closed') enc.close(); host.end(); }
}

/** Browsers without WebCodecs: play the clip at normal speed and record it. */
export async function recordClip(host: ClipHost, o: Options, type: string): Promise<ClipBlob> {
  const { signal } = o, ctx = new AudioContext({ sampleRate: RATE }), tap = ctx.createMediaStreamDestination(), webm = type.includes('webm'); let rec: MediaRecorder | null = null; await ctx.suspend();
  Object.defineProperty(ctx, 'destination', { value: tap }); // the host connects to audio.destination: that must be the recorder, not the speakers
  try {
    await loadAudioAssets().catch(() => {}); signal.throwIfAborted(); const seconds = await begin(host, o, ctx), canvas = host.frame(0, 1 / o.fps), parts: Blob[] = [];
    rec = new MediaRecorder(new MediaStream([...canvas.captureStream(o.fps).getVideoTracks(), ...tap.stream.getAudioTracks()]), { mimeType: type, videoBitsPerSecond: candidates(o)[0].config.bitrate, audioBitsPerSecond: 160000 });
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; const done = new Promise<void>((ok, no) => { rec!.onstop = () => ok(); rec!.onerror = (e) => no((e as ErrorEvent).error ?? new Error('Recorder failed')); }); done.catch(() => {});
    const hum = ctx.createConstantSource(); hum.offset.value = 1e-5; hum.connect(tap); hum.start(); // an idle stream sends nothing and the sound would start late
    await ctx.resume(); const t0 = performance.now() - ctx.currentTime * 1000; rec.start(1000); let t = 0;
    while (t < seconds) { await new Promise((ok) => requestAnimationFrame(ok)); signal.throwIfAborted(); const now = Math.min(seconds, (performance.now() - t0) / 1000); if (now - t < 0.8 / o.fps && now < seconds) continue; host.frame(now, Math.min(0.1, now - t)); t = now; o.onProgress((0.97 * t) / seconds); }
    rec.stop(); await within(done, 15000, 'Recorder'); const raw = new Blob(parts, { type: webm ? 'video/webm' : 'video/mp4' }); if (raw.size < 1000) throw new Error('Recorder returned nothing');
    return Object.assign(await sure('clip/tidy.ts', () => import('./tidy.ts')).then((m) => m.tidy(raw, webm)).catch(() => raw), { notes: webm ? (['realtime', 'webm'] as const) : (['realtime'] as const) });
  } finally { if (rec && rec.state !== 'inactive') rec.stop(); host.end(); void ctx.close(); }
}
async function make(host: ClipHost, o: Options): Promise<ClipBlob> {
  o.signal.throwIfAborted(); const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    const type = recorderType(); let why: unknown = null;
    for (let tries = 0; tries < 2; tries++) { const p = await pick(o); if (!p) break; try { return await encodeClip(host, o, p); } catch (e) { o.signal.throwIfAborted(); if (e instanceof ClipError) throw e; why = e; console.warn(`[clip] ${p.config.codec} failed`, e); broken.add(p.config.codec); picked.clear(); } }
    if (!why && !type) throw new ClipError('unsupported', 'This browser cannot encode video.');
    if (type) try { return await recordClip(host, o, type); } catch (e) { o.signal.throwIfAborted(); if (e instanceof ClipError) throw e; why ??= e; }
    throw new ClipError('failed', 'The video encoder gave up.', why);
  } finally { void lock?.release().catch(() => {}); }
}
let queue: Promise<unknown> = Promise.resolve();
/** One at a time: a clip started while a cancelled one is still packing up waits for it. Rejects with signal.reason when aborted, else with ClipError. */
export const exportClip = ((host, o) => { const job = queue.then(() => make(host, o)); queue = job.catch(() => {}); return job; }) satisfies ExportClip as (host: ClipHost, o: Options) => Promise<ClipBlob>;
