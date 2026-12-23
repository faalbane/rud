/**
 * Replay codec: a whole run in a link. Inputs go through an adaptive binary range coder (steering is mostly "same as before"),
 * so half a minute of play is a few hundred characters. Layout: format, sim version, name, score, steps, coded inputs, 24-bit checksum.
 */
import { GAME, INPUT_EVERY, LAUNCH } from '../config.ts';
import type { DoomCause, InputFrame, Replay, RunStats } from '../types.ts';
import { createSim, type RecordingSim } from './sim.ts';

const FORMAT = 1;
/** Hard limits: nothing longer is a real run. */
export const MAX_STEPS = 60 * 90, /** 90 seconds of nothing but noise fit. */ MAX_CODE = 3200;
const NAME = /^[A-Za-z0-9_ .-]{1,16}$/;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const IDLE: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };

/** Probability model shared by both directions: contexts are the previous values and how they were moving. */
class Model {
  p = new Uint16Array(64 + 2 * 45 * 16).fill(1024);
  prev: InputFrame = IDLE; run = 0; dx = 1; dy = 1;
  /** Codes one frame through `bit(context, value)`, which returns the (de)coded value. */
  frame(bit: (ctx: number, v: number) => number, f: InputFrame | null): InputFrame {
    const a = this.prev, same = f ? +(f.sx === a.sx && f.sy === a.sy && f.burn === a.burn && !f.boom) : 0;
    const r = this.run, bucket = r < 4 ? r : r < 7 ? 4 : r < 12 ? 5 : r < 25 ? 6 : 7;
    if (bit(bucket + (a.sx || a.sy ? 8 : 0), same)) { this.run++; this.prev = a.boom ? { ...a, boom: false } : a; return this.prev; }
    this.run = 0;
    const boom = !!bit(16, f ? +f.boom : 0), burn = bit(17 + +a.burn, f ? +(f.burn !== a.burn) : 0) ? !a.burn : a.burn;
    const cx = bit(20 + (a.sx ? 1 : 0), f ? +(f.sx !== a.sx) : 0), cy = bit(24 + (a.sy ? 1 : 0) + cx * 2, f ? +(f.sy !== a.sy) : 0);
    const val = (base: number, prev: number, d: number, v: number) => { let n = 1; const c = base + ((prev + 7) * 3 + d) * 16; for (let i = 3; i >= 0; i--) n = n * 2 + bit(c + n, ((v + 7) >> i) & 1); return n - 16 - 7; };
    const sx = cx ? val(64, a.sx, this.dx, f ? f.sx : 0) : a.sx, sy = cy ? val(64 + 720, a.sy, this.dy, f ? f.sy : 0) : a.sy;
    if (cx) this.dx = sx > a.sx ? 2 : 0; if (cy) this.dy = sy > a.sy ? 2 : 0;
    return (this.prev = { sx, sy, burn, boom });
  }
}

function checksum(b: ArrayLike<number>, n: number): number {
  let h = 0x811c9dc5; for (let i = 0; i < n; i++) { h = Math.imul(h ^ b[i], 0x01000193); h ^= h >>> 13; }
  return (h ^ (h >>> 24)) & 0xffffff;
}

export function encodeReplay(r: Replay): string {
  const out: number[] = [FORMAT, r.v & 255];
  const varint = (n: number) => { while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
  const name = cleanName(r.name); out.push(name.length); for (let i = 0; i < name.length; i++) out.push(name.charCodeAt(i));
  varint(r.score); varint(r.steps);
  const m = new Model(), P = m.p; let low = 0, range = 0xffffffff, cache = -1, pending = 0;
  const shift = () => {
    if (low < 0xff000000 || low > 0xffffffff) { const c = low > 0xffffffff ? 1 : 0; if (cache >= 0) out.push((cache + c) & 255); for (; pending; pending--) out.push((255 + c) & 255); cache = Math.floor(low / 0x1000000) & 255; } else pending++;
    low = (low % 0x1000000) * 256;
  };
  const bit = (c: number, v: number) => {
    const bound = (range >>> 11) * P[c];
    if (v) { low += bound; range -= bound; P[c] -= P[c] >> 4; } else { range = bound; P[c] += (2048 - P[c]) >> 4; }
    while (range < 0x1000000) { range = (range * 256) >>> 0; shift(); }
    return v;
  };
  for (const f of r.frames) m.frame(bit, f);
  for (let i = 0; i < 5; i++) shift();
  while (out.length && out[out.length - 1] === 0) out.pop(); // the decoder reads zeros past the end
  const h = checksum(out, out.length); out.push(h & 255, (h >> 8) & 255, h >> 16);
  let s = ''; for (let i = 0; i < out.length; i += 3) { const n = out.length - i, w = (out[i] << 16) | ((out[i + 1] ?? 0) << 8) | (out[i + 2] ?? 0); s += ABC[w >> 18] + ABC[(w >> 12) & 63] + (n > 1 ? ABC[(w >> 6) & 63] : '') + (n > 2 ? ABC[w & 63] : ''); }
  return s;
}

/** Throws on anything that is not a well-formed replay. */
export function decodeReplay(code: string): Replay {
  if (typeof code !== 'string' || code.length < 12 || code.length > MAX_CODE || code.length % 4 === 1) throw new Error('bad replay: size');
  const b: number[] = []; let acc = 0, bits = 0;
  for (let i = 0; i < code.length; i++) { const v = ABC.indexOf(code[i]); if (v < 0) throw new Error('bad replay: alphabet'); acc = ((acc << 6) | v) & 0xffffff; bits += 6; if (bits >= 8) { bits -= 8; b.push((acc >> bits) & 255); } }
  if (acc & ((1 << bits) - 1)) throw new Error('bad replay: padding'); // one run, one code
  const end = b.length - 3, h = checksum(b, end); if (b[end] !== (h & 255) || b[end + 1] !== ((h >> 8) & 255) || b[end + 2] !== h >> 16) throw new Error('bad replay: checksum');
  let at = 0; const byte = () => { if (at >= end) throw new Error('bad replay: truncated'); return b[at++]; };
  const varint = (max: number) => { let n = 0, k = 1; for (let i = 0; i < 8; i++) { const v = byte(); n += (v & 127) * k; k *= 128; if (v < 128) { if (n > max) break; return n; } } throw new Error('bad replay: number'); };
  if (byte() !== FORMAT) throw new Error('bad replay: format');
  const v = byte(), len = byte(); let name = ''; if (len > 16) throw new Error('bad replay: name'); for (let i = 0; i < len; i++) name += String.fromCharCode(byte());
  if (!NAME.test(name)) throw new Error('bad replay: name');
  const score = varint(1e15), steps = varint(MAX_STEPS), frames: InputFrame[] = [];
  const m = new Model(), P = m.p; let range = 0xffffffff, val = 0;
  const next = () => { if (at > end + 8) throw new Error('bad replay: truncated'); const x = at < end ? b[at] : 0; at++; return x; };
  for (let i = 0; i < 4; i++) val = (val * 256 + next()) >>> 0;
  const bit = (c: number) => {
    const bound = (range >>> 11) * P[c]; let r = 0;
    if (val >= bound) { val -= bound; range -= bound; P[c] -= P[c] >> 4; r = 1; } else { range = bound; P[c] += (2048 - P[c]) >> 4; }
    while (range < 0x1000000) { range = (range * 256) >>> 0; val = (val * 256 + next()) >>> 0; }
    return r;
  };
  for (let i = 0, n = Math.ceil(steps / INPUT_EVERY); i < n; i++) { const f = m.frame(bit, null); if (f.sx > 7 || f.sy > 7) throw new Error('bad replay: input'); frames.push(f); }
  if (at < end) throw new Error('bad replay: leftovers'); // no stuffing
  return { v, name, score, steps, frames, start: LAUNCH, place: 1 };
}

export const cleanName = (n: string): string => { const s = n.replace(/[^A-Za-z0-9_ .-]/g, '').trim().slice(0, 16).trim(); return s || 'Anonymous'; };
/** Package a settled run. */
export const makeReplay = (sim: RecordingSim, name: string): Replay => { const n = sim.settledStep < 0 ? sim.step : sim.settledStep; return { v: GAME.SIM_VERSION, start: sim.start, place: sim.place, name: cleanName(name), score: sim.total, steps: n, frames: sim.frames.slice(0, Math.ceil(n / INPUT_EVERY)) }; };
/** What to feed tick() at a given step when playing back. */
export const replayInput = (frames: readonly InputFrame[], step: number): InputFrame => frames[Math.floor(step / INPUT_EVERY)] ?? IDLE;

export interface RunResult { ok: boolean; score: number; claimed: number; steps: number; stats: RunStats; name: string; /** What ended the world, if anything did. */ doom: DoomCause | null }
/** Re-simulate a replay headlessly. ok = same sim version, same score, same length. Needs `await initPhysics()` first; throws on malformed codes. */
export function runReplay(code: string): RunResult {
  const r = decodeReplay(code), sim = createSim(r.start);
  try {
    while (sim.phase !== 'settled' && sim.step < r.steps) { sim.tick(replayInput(r.frames, sim.step)); sim.drain(); }
    return { ok: r.v === GAME.SIM_VERSION && sim.phase === 'settled' && sim.step === r.steps && sim.total === r.score, score: sim.total, claimed: r.score, steps: sim.step, stats: { ...sim.stats }, name: r.name, doom: sim.doom?.cause ?? null };
  } finally { sim.free(); }
}
