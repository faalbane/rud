/** What a challenge link says about itself, without the simulation: who, how much, and under which laws of physics. */
import { GAME } from '../config.ts';

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export interface Peek { v: number; name: string; score: number }
export interface Link { code: string; name: string; score: number; v: number }

/** Reads the head of a replay code (layout: src/sim/replay.ts). Null = truncated, mistyped, or not a replay. */
export function peek(code: string): Peek | null {
  if (code.length < 12 || code.length > 6000 || code.length % 4 === 1) return null;
  const b: number[] = []; let acc = 0, bits = 0, h = 0x811c9dc5, at = 3;
  for (const c of code) { const v = ABC.indexOf(c); if (v < 0) return null; acc = ((acc << 6) | v) & 0xffffff; bits += 6; if (bits >= 8) { bits -= 8; b.push((acc >> bits) & 255); } }
  const end = b.length - 3; for (let i = 0; i < end; i++) { h = Math.imul(h ^ b[i], 0x01000193); h ^= h >>> 13; } h = (h ^ (h >>> 24)) & 0xffffff;
  if (b[0] !== 1 || b[end] !== (h & 255) || b[end + 1] !== ((h >> 8) & 255) || b[end + 2] !== h >> 16 || b[2] > 16) return null;
  const name = String.fromCharCode(...b.slice(at, (at += b[2]))); let score = 0; for (let k = 1; at < end; k *= 128) { score += (b[at] & 127) * k; if (b[at++] < 128) break; }
  return /^[A-Za-z0-9_ .-]{1,16}$/.test(name) ? { v: b[1], name, score } : null;
}
export const readLink = (hash: string): Link | null => { const code = /^#r=([^&]+)/.exec(hash)?.[1], p = code ? peek(code) : null; return p && { code: code!, ...p }; };
/** The same inputs would end in a different crash today. */
export const outdated = (code: string): boolean => { const p = peek(code); return !!p && p.v !== GAME.SIM_VERSION; };
