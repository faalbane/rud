/**
 * A small AAC-LC encoder. X only takes MP4 with AAC, and several browsers can encode H.264 but not AAC (Firefox, Chrome on Linux,
 * Safari before 26), so the sound track must not depend on them. Long blocks only, stereo, near-constant quality; about 20x realtime.
 */
import { BOOKS } from './aacTables.ts';

const N = 2048, M = 1024;
const BANDS = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 88, 96, 108, 120, 132, 144, 160, 176, 196, 216, 240, 264, 292, 320, 352, 384, 416, 448, 480, 512, 544, 576, 608, 640, 672, 704, 736, 768, 800, 832, 864, 896, 928, 1024]; // 44.1/48 kHz
const NB = BANDS.length - 1;
/** Largest magnitude and values per codeword of each spectral book. */
const LIMIT = [0, 1, 1, 2, 2, 4, 4, 7, 7, 12, 12, 8191], ORDER = [0, 4, 4, 4, 4, 2, 2, 2, 2, 2, 2, 2], RADIX = [0, 3, 3, 3, 3, 9, 9, 8, 8, 13, 13, 17];
interface Book { code: Uint32Array; len: Uint8Array }
const books = (): Book[] => BOOKS.map((s) => { const b = atob(s), n = b.length / 3, code = new Uint32Array(n), len = new Uint8Array(n); for (let i = 0; i < n; i++) { const v = (b.charCodeAt(i * 3) << 16) | (b.charCodeAt(i * 3 + 1) << 8) | b.charCodeAt(i * 3 + 2); len[i] = v >>> 19; code[i] = v & 0x7ffff; } return { code, len }; });

/** MDCT of 2048 windowed samples into 1024 lines, scaled the way the standard's decoder expects. */
export class Mdct {
  private re = new Float64Array(M / 2); private im = new Float64Array(M / 2); private u = new Float64Array(M); private c = new Float64Array(M / 2); private s = new Float64Array(M / 2); private tw = new Float64Array(M / 2); private ti = new Float64Array(M / 2); private rev = new Uint16Array(M / 2);
  constructor() { const n = M / 2, bits = Math.log2(n); for (let i = 0; i < n; i++) { const a = (-Math.PI * (4 * i + 1)) / (4 * M); this.c[i] = Math.cos(a); this.s[i] = Math.sin(a); this.tw[i] = Math.cos((-2 * Math.PI * i) / n); this.ti[i] = Math.sin((-2 * Math.PI * i) / n); let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.rev[i] = r; } }
  run(x: Float64Array, out: Float64Array): void {
    const { u, re, im, c, s, tw, ti, rev } = this, q = N / 4, n = M / 2;
    for (let i = 0; i < q; i++) { u[i] = -x[3 * q - 1 - i] - x[3 * q + i]; u[q + i] = x[i] - x[2 * q - 1 - i]; }
    for (let i = 0; i < n; i++) { const a = u[2 * i], b = u[M - 1 - 2 * i], j = rev[i]; re[j] = a * c[i] - b * s[i]; im[j] = a * s[i] + b * c[i]; }
    for (let h = 1; h < n; h *= 2) for (let k = 0; k < h; k++) { const wr = tw[(k * n) / (2 * h)], wi = ti[(k * n) / (2 * h)]; for (let i = k; i < n; i += 2 * h) { const j = i + h, a = re[j] * wr - im[j] * wi, b = re[j] * wi + im[j] * wr; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b; } }
    for (let k = 0; k < n; k++) { out[2 * k] = 2 * (re[k] * c[k] - im[k] * s[k]); out[M - 1 - 2 * k] = -2 * (re[k] * s[k] + im[k] * c[k]); }
  }
}

class Bits {
  private b = new Uint8Array(4096); private n = 0;
  put(v: number, len: number): void { for (let i = len - 1; i >= 0; i--) { if ((v >>> i) & 1) this.b[this.n >> 3] |= 128 >> (this.n & 7); this.n++; } }
  take(): Uint8Array { const r = this.b.slice(0, (this.n + 7) >> 3); this.b.fill(0); this.n = 0; return r; }
}

interface Channel { x: Float64Array; thr: Float64Array; q: Int32Array; sf: Int32Array; cb: Uint8Array; energy: Float64Array }
const channel = (): Channel => ({ x: new Float64Array(M), thr: new Float64Array(NB), q: new Int32Array(M), sf: new Int32Array(NB), cb: new Uint8Array(NB), energy: new Float64Array(NB) });

export class AacEncoder {
  /** AudioSpecificConfig for the container: AAC-LC, 48 or 44.1 kHz, stereo. */
  readonly config: Uint8Array;
  private bk = books(); private mdct = new Mdct(); private win = Float64Array.from({ length: N }, (_, i) => Math.sin((Math.PI / N) * (i + 0.5))); private buf = new Float64Array(N); private bits = new Bits(); private ch = [channel(), channel()]; private ease = 1; private quiet = 0;
  constructor(readonly sampleRate: 48000 | 44100 = 48000, private bitrate = 192000) { const i = sampleRate === 48000 ? 3 : 4; this.config = new Uint8Array([(2 << 3) | (i >> 1), ((i & 1) << 7) | (2 << 3)]); }

  /** Frame k decodes to samples [1024k, 1024k+1024) of the input: no priming delay to compensate for. */
  *encode(left: Float32Array, right: Float32Array): Generator<Uint8Array> { const n = Math.ceil(left.length / M); for (let k = 0; k < n; k++) yield this.frame([left, right], k * M); }

  private frame(pcm: Float32Array[], at: number): Uint8Array {
    const { ch, buf, win } = this; let edge = 0;
    pcm.forEach((p, c) => {
      for (let i = 0; i < N; i++) buf[i] = (at + i < p.length ? p[at + i] : 0) * 32767 * win[i];
      this.mdct.run(buf, ch[c].x); let run = this.quiet; for (let b = 0; b < 16; b++) { let e = 1; for (let i = 0; i < 128; i++) { const v = (p[at + b * 128 + i] ?? 0) * 32767; e += v * v; } if (b > 0 && e > run * 9) edge = Math.max(edge, e / run); run = Math.max(e, run * 0.7); }
    });
    // Thresholds: each band may be as noisy as its neighbourhood masks. A sudden attack gets extra precision instead of short blocks.
    const extra = edge > 0 ? Math.min(16, 5 + 2.5 * Math.log2(edge / 9 + 1)) : 0;
    for (const c of ch) {
      for (let b = 0; b < NB; b++) { let e = 0; for (let i = BANDS[b]; i < BANDS[b + 1]; i++) e += c.x[i] * c.x[i]; c.energy[b] = e; }
      for (let b = 0; b < NB; b++) { const w = BANDS[b + 1] - BANDS[b], snr = (b < 12 ? 26 : b < 26 ? 21 : 13.5 - (b - 26) * 0.25) + extra, spread = Math.max(c.energy[b], (c.energy[b - 1] ?? 0) * 0.05, (c.energy[b + 1] ?? 0) * 0.008); c.thr[b] = Math.max(spread * 10 ** (-snr / 10), w * (b > 40 ? 900 : 60)); }
    }
    const [L, R] = ch; let lr = 0, ms = 0; for (let b = 0; b < NB; b++) { let m = 1, s = 1; for (let i = BANDS[b]; i < BANDS[b + 1]; i++) { const p = (L.x[i] + R.x[i]) / 2, q = (L.x[i] - R.x[i]) / 2; m += p * p; s += q * q; } lr += Math.log2((L.energy[b] + 1) * (R.energy[b] + 1)); ms += Math.log2(m * s * 4); }
    const mid = ms < lr; if (mid) for (let b = 0; b < NB; b++) { const t = Math.min(L.thr[b], R.thr[b]) / 2; for (let i = BANDS[b]; i < BANDS[b + 1]; i++) { const p = (L.x[i] + R.x[i]) / 2, q = (L.x[i] - R.x[i]) / 2; L.x[i] = p; R.x[i] = q; } L.thr[b] = R.thr[b] = t; }
    // Rate: one knob scales all thresholds; it drifts towards the target and only steps in hard at the format's ceiling.
    const goal = (this.bitrate * M) / this.sampleRate, cap = Math.min(11000, goal * (extra ? 2.4 : 1.7)); let size = 0;
    for (let k = 0; k < 14; k++) { size = this.quantise(L, this.ease) + this.quantise(R, this.ease); if (size <= cap) break; this.ease *= 1.35; }
    if (!extra) this.ease = Math.min(400, Math.max(0.12, this.ease * Math.min(1.25, Math.max(0.8, (size / goal) ** 0.5))));
    return this.write(L, R, mid);
  }

  /** Scale factors, quantised lines and cheapest books for one channel; returns the size in bits. */
  private quantise(c: Channel, ease: number): number {
    const { x, q, sf, cb, thr } = c; let low = 999;
    for (let b = 0; b < NB; b++) {
      let form = 1e-9, top = 0; for (let i = BANDS[b]; i < BANDS[b + 1]; i++) { const a = Math.abs(x[i]); form += Math.sqrt(a); if (a > top) top = a; }
      const least = Math.ceil((16 / 3) * Math.log2(Math.max(1e-9, top ** 0.75 / 8190))); sf[b] = Math.max(least, Math.floor((8 / 3) * Math.log2((6.75 * thr[b] * ease) / form))) + 100;
      if (top ** 0.75 * 2 ** (-0.1875 * (sf[b] - 100)) + 0.4054 < 1) sf[b] = -1; else low = Math.min(low, sf[b]); // -1: nothing audible here
    }
    for (let b = 0; b < NB; b++) {
      if (sf[b] < 0) { q.fill(0, BANDS[b], BANDS[b + 1]); continue; } sf[b] = Math.min(sf[b], low + 60, 255); const g = 2 ** (-0.1875 * (sf[b] - 100));
      for (let i = BANDS[b]; i < BANDS[b + 1]; i++) { const v = Math.min(8191, Math.floor(Math.abs(x[i]) ** 0.75 * g + 0.4054)); q[i] = x[i] < 0 ? -v : v; }
    }
    // Sectioning: cheapest path through (band, book), a change of book costs 9 bits.
    const cost = new Float64Array(12).fill(0), from: Uint8Array[] = [];
    for (let b = 0; b < NB; b++) {
      let best = 0; for (let k = 1; k < 12; k++) if (cost[k] < cost[best]) best = k; const enter = cost[best] + 9, prev = new Uint8Array(12); let top = 0; for (let i = BANDS[b]; i < BANDS[b + 1]; i++) top = Math.max(top, Math.abs(q[i]));
      for (let k = 0; k < 12; k++) { const stay = b && cost[k] <= enter; prev[k] = stay ? k : best; cost[k] = (stay ? cost[k] : enter) + (top > LIMIT[k] ? 1e6 : k ? this.spectral(q, BANDS[b], BANDS[b + 1], k, null) + 3 : 0); }
      from.push(prev);
    }
    let k = 0; for (let j = 1; j < 12; j++) if (cost[j] < cost[k]) k = j; const size = cost[k]; for (let b = NB - 1; b >= 0; b--) { cb[b] = k; k = from[b][k]; }
    let last = -1; for (let b = 0; b < NB; b++) if (cb[b]) { if (sf[b] < 0) sf[b] = last < 0 ? low : last; last = sf[b]; } return size;
  }

  private spectral(q: Int32Array, a: number, z: number, k: number, out: Bits | null): number {
    const { code, len } = this.bk[k], n = ORDER[k], r = RADIX[k], signed = k === 1 || k === 2 || k === 5 || k === 6, bias = signed ? LIMIT[k] : 0; let size = 0;
    for (let i = a; i < z; i += n) {
      let idx = 0, signs = 0, ns = 0; for (let j = 0; j < n; j++) { const v = q[i + j]; if (signed) idx = idx * r + v + bias; else { const m = Math.abs(v); idx = idx * r + (k === 11 ? Math.min(16, m) : m); if (m) { signs = (signs << 1) | (v < 0 ? 1 : 0); ns++; } } }
      size += len[idx] + ns; if (out) { out.put(code[idx], len[idx]); if (ns) out.put(signs, ns); }
      if (k === 11) for (let j = 0; j < 2; j++) { const m = Math.abs(q[i + j]); if (m < 16) continue; const e = 31 - Math.clz32(m) - 4; size += 2 * e + 5; if (out) { out.put((2 << e) - 2, e + 1); out.put(m - (16 << e), e + 4); } }
    }
    return size;
  }

  private write(L: Channel, R: Channel, mid: boolean): Uint8Array {
    const o = this.bits; o.put(1, 3); o.put(0, 4); o.put(1, 1); // channel pair, common window
    o.put(0, 1); o.put(0, 2); o.put(0, 1); o.put(NB, 6); o.put(0, 1); o.put(mid ? 2 : 0, 2);
    for (const c of [L, R]) {
      const { sf, cb, q } = c; let gain = 100; for (let b = 0; b < NB; b++) if (cb[b]) { gain = sf[b]; break; } o.put(gain, 8);
      for (let b = 0; b < NB;) { let e = b + 1; while (e < NB && cb[e] === cb[b]) e++; o.put(cb[b], 4); let n = e - b; while (n >= 31) { o.put(31, 5); n -= 31; } o.put(n, 5); b = e; }
      let last = gain; const S = this.bk[0]; for (let b = 0; b < NB; b++) if (cb[b]) { const d = sf[b] - last + 60; o.put(S.code[d], S.len[d]); last = sf[b]; }
      o.put(0, 3); // no pulse, TNS or gain control
      for (let b = 0; b < NB; b++) if (cb[b]) this.spectral(q, BANDS[b], BANDS[b + 1], cb[b], o);
    }
    o.put(7, 3); return o.take();
  }
}
/** Wrap a raw frame so that players can read the stream without a container (used by the tests). */
export function adts(frame: Uint8Array, sampleRate = 48000): Uint8Array { const n = frame.length + 7, i = sampleRate === 48000 ? 3 : 4, r = new Uint8Array(n); r.set([0xff, 0xf1, (1 << 6) | (i << 2), (2 << 6) | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 0x1f, 0xfc]); r.set(frame, 7); return r; }
