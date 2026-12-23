/**
 * Replay codec: a whole run in a link. Inputs go through an adaptive binary range coder that knows what hands do: nothing most of the time,
 * then a key and its ramp, or a stick on its way somewhere. Five minutes of lively steering are about a thousand characters.
 * Layout of format 2: format, sim version, 1 if dropped in, place it started for, place it came down at, name, score, steps, coded inputs, 24-bit checksum.
 * src/boot/link.ts reads the same head without the rest.
 */
import { GAME, INPUT_EVERY } from '../config.ts';
import type { DoomCause, InputFrame, Replay, RunStats } from '../types.ts';
import { PLACES } from './places/index.ts';
import { createSim, type RecordingSim } from './sim.ts';

const FORMAT = 2;
/** Hard limits: nothing longer is a real run. */
export const MAX_STEPS = 60 * 300, MAX_CODE = 3200;
const NAME = /^[A-Za-z0-9_ .-]{1,16}$/;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const IDLE: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };

/** Where each question's contexts begin: anything new? detonate? engine? which axis? back to the middle? which way? how far? */
const SAME = 0, BOOM = 30, BURN = 31, AXIS = 33, HOME = 60, WAY = 76, FAR = 108, CONTEXTS = 108 + 2 * 8 * 14;
/** What to expect of every context: the mean of somebody who learns fast and somebody who remembers. Both begin quickly and settle down. */
class Odds {
  private quick = new Float64Array(CONTEXTS).fill(0.5); private calm = new Float64Array(CONTEXTS).fill(0.5); private n = new Uint8Array(CONTEXTS);
  /** Chance of a 1, in 1/32768. */
  of(c: number): number { return Math.min(32600, Math.max(168, Math.floor((this.quick[c] + this.calm[c]) * 16384))); }
  learn(c: number, v: number): void { const n = this.n[c]; this.quick[c] += (v - this.quick[c]) / (Math.min(n, 14) + 1.6); this.calm[c] += (v - this.calm[c]) / (Math.min(n, 160) + 1.6); if (n < 200) this.n[c]++; }
}
const size = (v: number) => (v < 0 ? -v : v), kind = (v: number, other: number) => (v === 0 ? 0 : size(v) === 7 || (size(v) === 6 && size(other) === 6) ? 2 : 1);
/** Asks the same questions about a frame in both directions: bit(context, answer) returns the (de)coded answer. */
class Model {
  private prev: InputFrame = IDLE; private run = 0; private side = [1, 1]; private last = [0, 0];
  frame(bit: (ctx: number, v: number) => number, f: InputFrame | null): InputFrame {
    const a = this.prev, r = this.run, x = kind(a.sx, a.sy), y = kind(a.sy, a.sx), bucket = r < 4 ? r : r < 6 ? 4 : r < 9 ? 5 : r < 14 ? 6 : r < 23 ? 7 : r < 41 ? 8 : 9;
    if (bit(SAME + bucket + 10 * (x === 1 || y === 1 ? 1 : x || y ? 2 : 0), f ? +(f.sx === a.sx && f.sy === a.sy && f.burn === a.burn && !f.boom) : 0)) { this.run++; this.last = [0, 0]; if (a.boom) this.prev = { ...a, boom: false }; return this.prev; }
    this.run = 0; const boom = !!bit(BOOM, f ? +f.boom : 0), burn = bit(BURN + +a.burn, f ? +(f.burn !== a.burn) : 0) ? !a.burn : a.burn;
    const cx = bit(AXIS + x * 3 + y, f ? +(f.sx !== a.sx) : 0), cy = cx || boom || burn !== a.burn ? bit(AXIS + 9 + x * 3 + y + 9 * cx, f ? +(f.sy !== a.sy) : 0) : 1; // something has to be new
    const sx = cx ? this.axis(bit, 0, a.sx, f ? f.sx : 0) : a.sx, sy = cy ? this.axis(bit, 1, a.sy, f ? f.sy : 0) : a.sy; this.last = [cx ? sx - a.sx : 0, cy ? sy - a.sy : 0];
    return (this.prev = { sx, sy, burn, boom });
  }
  /** a -> v, which is something else. Out is away from the middle. */
  private axis(bit: (ctx: number, v: number) => number, k: number, a: number, v: number): number {
    const m = size(a), was = this.last[k], drift = was === 0 ? 0 : was > 0 === (a >= 0) ? 1 : 2, moving = drift ? 1 : 0;
    if (a && bit(HOME + m + 8 * moving, +(v === 0))) return 0;
    let sign = a < 0 ? -1 : 1, out = 1; if (a) out = m === 7 ? 0 : bit(WAY + m + 8 * drift, +(size(v) > m && v * a > 0)); else { sign = bit(WAY + 24 + k * 2 + (this.side[k] > 0 ? 1 : 0), +(v > 0)) ? 1 : -1; this.side[k] = sign; }
    // candidates in that direction, nearest first; zero is not among them any more
    const n = out ? 7 - m : m - 1 + 7, to = (i: number) => sign * (out ? m + 1 + i : i < m - 1 ? m - 1 - i : m - 2 - i); let i = 0; while (i < n - 1 && !bit(FAR + (out * 8 + m) * 14 + i, +(to(i) === v))) i++; return to(i);
  }
}

function checksum(b: ArrayLike<number>, n: number): number {
  let h = 0x811c9dc5; for (let i = 0; i < n; i++) { h = Math.imul(h ^ b[i], 0x01000193); h ^= h >>> 13; }
  return (h ^ (h >>> 24)) & 0xffffff;
}

export function encodeReplay(r: Replay): string {
  const out: number[] = [FORMAT, r.v & 255, +r.start.drop, r.start.place & 255, r.place & 255];
  const varint = (n: number) => { while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
  const name = cleanName(r.name); out.push(name.length); for (let i = 0; i < name.length; i++) out.push(name.charCodeAt(i));
  varint(r.score); varint(r.steps);
  const m = new Model(), P = new Odds(); let low = 0, range = 0xffffffff, cache = -1, pending = 0;
  const shift = () => {
    if (low < 0xff000000 || low > 0xffffffff) { const c = low > 0xffffffff ? 1 : 0; if (cache >= 0) out.push((cache + c) & 255); for (; pending; pending--) out.push((255 + c) & 255); cache = Math.floor(low / 0x1000000) & 255; } else pending++;
    low = (low % 0x1000000) * 256;
  };
  const bit = (c: number, v: number) => {
    const bound = (range >>> 15) * P.of(c); P.learn(c, v); if (v) range = bound; else { low += bound; range -= bound; }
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
  const v = byte(), drop = byte(), from = byte(), place = byte(), len = byte(); let name = ''; if (drop > 1 || !PLACES.some((p) => p.n === from)) throw new Error('bad replay: start'); if (len > 16) throw new Error('bad replay: name'); for (let i = 0; i < len; i++) name += String.fromCharCode(byte());
  if (!NAME.test(name)) throw new Error('bad replay: name');
  const score = varint(1e15), steps = varint(MAX_STEPS), frames: InputFrame[] = [];
  const m = new Model(), P = new Odds(); let range = 0xffffffff, val = 0;
  const next = () => { if (at > end + 64) throw new Error('bad replay: truncated'); const x = at < end ? b[at] : 0; at++; return x; };
  for (let i = 0; i < 4; i++) val = (val * 256 + next()) >>> 0;
  const bit = (c: number) => {
    const bound = (range >>> 15) * P.of(c), r = val < bound ? 1 : 0; P.learn(c, r); if (r) range = bound; else { val -= bound; range -= bound; }
    while (range < 0x1000000) { range = (range * 256) >>> 0; val = (val * 256 + next()) >>> 0; }
    return r;
  };
  for (let i = 0, n = Math.ceil(steps / INPUT_EVERY); i < n; i++) { frames.push(m.frame(bit, null)); }
  if (at < end) throw new Error('bad replay: leftovers'); // no stuffing
  return { v, name, score, steps, frames, start: { drop: !!drop, place: from }, place };
}

export const cleanName = (n: string): string => { const s = n.replace(/[^A-Za-z0-9_ .-]/g, '').trim().slice(0, 16).trim(); return s || 'Anonymous'; };
/** Package a settled run. */
export const makeReplay = (sim: RecordingSim, name: string): Replay => { const n = sim.settledStep < 0 ? sim.step : sim.settledStep; return { v: GAME.SIM_VERSION, start: sim.start, place: sim.place, name: cleanName(name), score: sim.total, steps: n, frames: sim.frames.slice(0, Math.ceil(n / INPUT_EVERY)) }; };
/** What to feed tick() at a given step when playing back. */
export const replayInput = (frames: readonly InputFrame[], step: number): InputFrame => frames[Math.floor(step / INPUT_EVERY)] ?? IDLE;

export interface RunResult { ok: boolean; score: number; claimed: number; steps: number; stats: RunStats; name: string; /** Where it really came down, 0 = not in any place. */ where: number; /** What ended the world, if anything did. */ doom: DoomCause | null }
/** Re-simulate a replay headlessly. ok = same sim version, same score, same length. Needs `await initPhysics()` first; throws on malformed codes. */
export function runReplay(code: string): RunResult {
  const r = decodeReplay(code), sim = createSim(r.start);
  try {
    while (sim.phase !== 'settled' && sim.step < r.steps) { sim.tick(replayInput(r.frames, sim.step)); sim.drain(); }
    return { ok: r.v === GAME.SIM_VERSION && sim.phase === 'settled' && sim.step === r.steps && sim.total === r.score, score: sim.total, claimed: r.score, steps: sim.step, stats: { ...sim.stats }, name: r.name, where: sim.place, doom: sim.doom?.cause ?? null };
  } finally { sim.free(); }
}
