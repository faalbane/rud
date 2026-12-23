/** Everything written down on the Moon, in two languages, one of which nobody here can read. */
import * as THREE from 'three';
import { lcg } from './common.ts';
import type { Slices } from './geo.ts';
import { oncePicture } from '../../boot/once.ts';

const W = 1024, H = 1024, CW = 256, CH = 128;
const NAMES = ['sold', 'resold', 'offer', 'price', 'flag', 'mint', 'half', 'lean', 'zero', 'mattress', 'saucer', 'no', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'park', 'eye', 'ticket', 'tall'] as const;
export type SignName = (typeof NAMES)[number];
/** Atlas rectangle u0 v0 u1 v1 of a sign. */
export const sign = (n: SignName): [number, number, number, number] => { const i = NAMES.indexOf(n), x = (i % 4) * CW + 3, y = Math.floor(i / 4) * CH + 3; return [x / W, 1 - (y + CH - 6) / H, (x + CW - 6) / W, 1 - y / H]; };

type Ctx = CanvasRenderingContext2D;
/** Their alphabet: hooks, eyes and dots hung from a line. */
function glyph(c: Ctx, x: number, y: number, s: number, r: () => number): void {
  c.beginPath(); const k = Math.floor(r() * 6);
  if (k < 2) { c.arc(x, y, s * 0.42, r() * 6, r() * 6 + 3 + r() * 2); } else if (k === 2) { c.moveTo(x - s * 0.4, y - s * 0.45); c.quadraticCurveTo(x + s * 0.7, y - s * 0.2, x - s * 0.1, y + s * 0.5); } else if (k === 3) { c.ellipse(x, y, s * 0.42, s * 0.24, r() * 1.2, 0, 7); } else if (k === 4) { c.moveTo(x, y - s * 0.5); c.lineTo(x, y + s * 0.3); c.arc(x + s * 0.2, y + s * 0.3, s * 0.2, Math.PI, r() * 2, true); } else { for (let i = 0; i < 3; i++) { c.moveTo(x - s * 0.35 + i * s * 0.34, y - s * 0.4 * r()); c.lineTo(x - s * 0.35 + i * s * 0.34, y + s * 0.45); } }
  c.stroke(); if (r() < 0.55) { c.beginPath(); c.arc(x + (r() - 0.5) * s * 0.6, y + (r() < 0.5 ? -0.62 : 0.1) * s, s * 0.085, 0, 7); c.fill(); }
}
const words = (c: Ctx, seed: number, n: number, s: number, y: number, x0 = 0, w = CW) => { const r = lcg(seed); c.lineWidth = s * 0.15; c.lineCap = c.lineJoin = 'round'; for (let i = 0; i < n; i++) glyph(c, x0 + (w * (i + 0.5)) / n, y, s * (0.86 + 0.28 * r()), r); };

export async function signFonts(): Promise<void> { try { await Promise.all([document.fonts.load('900 60px "Barlow Condensed"'), document.fonts.load('italic 900 60px "Barlow Condensed"')]); } catch { /* the fallback stack will do */ } }
export function* makeSigns(): Slices<THREE.CanvasTexture> {
  const k = document.createElement('canvas'); k.width = W; k.height = H; const c = k.getContext('2d', { willReadFrequently: true })!; c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.textAlign = 'center'; c.textBaseline = 'middle';
  const cell = (n: SignName, bg: string, draw: () => void) => { const i = NAMES.indexOf(n); c.save(); c.translate((i % 4) * CW, Math.floor(i / 4) * CH); c.beginPath(); c.rect(0, 0, CW, CH); c.clip(); c.fillStyle = bg; c.fillRect(0, 0, CW, CH); draw(); c.restore(); };
  const text = (s: string, y: number, px: number, fill: string, max = CW - 26) => { c.fillStyle = fill; c.font = `900 ${px}px "Barlow Condensed", "Arial Narrow", Impact, sans-serif`; c.fillText(s, CW / 2, y, max); };
  const frame = (col: string, w = 7) => { c.strokeStyle = col; c.lineWidth = w; c.strokeRect(9, 9, CW - 18, CH - 18); };
  cell('sold', '#f4f1ea', () => { frame('#b3140f'); text('SOLD', 68, 104, '#b3140f'); });
  cell('resold', '#f4f1ea', () => { frame('#b3140f'); text('SOLD', 50, 70, '#b3140f'); text('(TWICE)', 99, 34, '#222'); });
  cell('offer', '#f0c53a', () => { frame('#1c1a15'); text('UNDER', 44, 52, '#1c1a15'); text('OFFER', 91, 52, '#1c1a15'); });
  cell('price', '#ffffff', () => { text('$12', 46, 82, '#0d0d0d'); text('THE PAIR', 102, 34, '#b3140f'); });
  cell('flag', '#ff6a13', () => { text('19', 66, 100, '#fff'); }); yield;
  cell('mint', '#0b3a2a', () => { frame('#e9d9a0', 5); text('MINT', 46, 64, '#e9d9a0'); text('CONDITION', 95, 38, '#e9d9a0'); });
  cell('half', '#f4f1ea', () => { frame('#1b1b1b', 5); text('TOP HALF', 46, 50, '#1b1b1b'); text('SOLD SEPARATELY', 90, 32, '#b3140f'); });
  cell('lean', '#101010', () => text('PLEASE DO NOT LEAN', 64, 32, '#777')); yield;
  // theirs: only the red channel matters, the colour is light
  const lit = (n: SignName, draw: () => void) => cell(n, '#000', () => { c.strokeStyle = c.fillStyle = '#fff'; draw(); });
  for (let i = 0; i < 8; i++) lit(`a${i}` as SignName, () => { if (i % 3 === 0) { words(c, 11 + i * 7, 3 + (i % 2), 62, 66); } else if (i % 3 === 1) { words(c, 11 + i * 7, 4, 50, 46); words(c, 90 + i, 8, 20, 102); } else { c.lineWidth = 6; c.beginPath(); c.roundRect(14, 14, CW - 28, CH - 28, 40); c.stroke(); words(c, 11 + i * 7, 4, 42, 64, 26, CW - 52); } });
  lit('zero', () => { c.font = '900 118px "Barlow Condensed", "Arial Narrow", Impact, sans-serif'; c.fillText('0%', 84, 70); words(c, 77, 2, 40, 40, 160, 90); words(c, 78, 4, 18, 92, 158, 94); });
  lit('mattress', () => { c.lineWidth = 9; c.beginPath(); c.roundRect(20, 66, 150, 34, 14); c.stroke(); for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(42 + i * 35, 83, 4, 0, 7); c.fill(); } c.beginPath(); c.moveTo(34, 102); c.lineTo(34, 116); c.moveTo(156, 102); c.lineTo(156, 116); c.stroke(); c.font = '900 52px "Barlow Condensed", sans-serif'; c.fillText('z', 176, 52); c.font = '900 36px "Barlow Condensed", sans-serif'; c.fillText('z', 206, 34); c.fillText('z', 230, 18); c.beginPath(); c.ellipse(58, 50, 24, 13, 0, 0, 7); c.stroke(); });
  lit('saucer', () => { c.beginPath(); c.ellipse(128, 74, 92, 20, 0, 0, 7); c.fill(); c.beginPath(); c.arc(128, 66, 36, Math.PI, 0); c.fill(); c.fillStyle = '#000'; for (let i = -2; i <= 2; i++) { c.beginPath(); c.arc(128 + i * 33, 76, 5, 0, 7); c.fill(); } });
  yield; lit('no', () => { c.lineWidth = 13; c.beginPath(); c.arc(128, 64, 50, 0, 7); c.moveTo(94, 30); c.lineTo(162, 98); c.stroke(); });
  lit('park', () => { c.lineWidth = 15; c.lineCap = 'round'; c.beginPath(); c.moveTo(104, 108); c.lineTo(104, 24); c.arc(128, 46, 26, -1.9, 1.7); c.stroke(); c.beginPath(); c.arc(172, 34, 9, 0, 7); c.arc(172, 62, 9, 0, 7); c.fill(); });
  lit('eye', () => { c.lineWidth = 10; c.beginPath(); c.ellipse(128, 64, 92, 44, 0, 0, 7); c.stroke(); c.beginPath(); c.arc(128, 64, 24, 0, 7); c.fill(); });
  cell('ticket', '#ffe14a', () => { c.strokeStyle = c.fillStyle = '#2a1b00'; words(c, 501, 5, 32, 34); words(c, 502, 9, 18, 72); words(c, 503, 9, 18, 100); });
  lit('tall', () => { words(c, 610, 5, 44, 64); });
  const t = oncePicture(new THREE.CanvasTexture(k)); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t;
}
