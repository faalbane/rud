/** Paints one letter of the display, for the page and for a worker (boot/crew.worker.ts): five hundred of them, with gradient, outline and soft shadow, are half a second of work on a Mac and more than one on a phone. */
import { COND, PAINT } from './fonts.ts';

export type SlamStyle = 'gold' | 'white' | 'bronze' | 'red' | 'sign' | 'cash' | 'alarm' | 'cool' | 'ink' | 'glint';
const FLAT: Partial<Record<SlamStyle, boolean>> = { sign: true, cash: true, alarm: true, cool: true, ink: true, glint: true };
/** Laid over other letters: no edge of their own. */
export const BARE: Partial<Record<SlamStyle, boolean>> = { ink: true, glint: true };
const FILL: Record<SlamStyle, [number, string][]> = {
  gold: [[0, '#fff8d2'], [0.3, '#ffdf57'], [0.53, '#ffb810'], [0.56, '#ff8d05'], [1, '#ee3d0c']],
  white: [[0, '#ffffff'], [0.55, '#f7f9fd'], [1, '#cdd8e8']],
  bronze: [[0, '#fff0de'], [0.42, '#f3b981'], [0.55, '#dc8c4c'], [1, '#a2521c']],
  red: [[0, '#ffd9c2'], [0.4, '#ff6a3c'], [1, '#d41407']],
  sign: [[0, '#ffffff'], [1, '#ffffff']], cash: [[0, '#ffd35c'], [1, '#ffc02e']], alarm: [[0, '#ff7452'], [1, '#ff4a26']], cool: [[0, '#b5efff'], [1, '#8fe3ff']], ink: [[0, '#0b1220'], [1, '#0b1220']],
  glint: [[0, '#ffffff'], [0.55, '#fff7cf'], [1, '#ffd65a']], // gold as it comes out of the fire
};
const EDGE: Record<SlamStyle, string> = { gold: 'rgba(28,8,2,.94)', white: 'rgba(6,10,20,.86)', bronze: 'rgba(26,10,2,.92)', red: 'rgba(30,2,2,.94)', sign: 'rgba(3,11,28,.8)', cash: 'rgba(24,12,2,.86)', alarm: 'rgba(28,4,2,.86)', cool: 'rgba(3,16,32,.82)', ink: '', glint: '' };

/** One picture for both, no larger than they are: on the left the edge (ew by eh, none for BARE), beside it the letter (fw by fh). ex, ey, fx, fy say where in its part, in pixels, the pen stood. */
export interface Shape { ex: number; ey: number; ew: number; eh: number; fx: number; fy: number; fw: number; fh: number }
type Paper = HTMLCanvasElement | OffscreenCanvas; type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export const paper = (): Paper => (typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas'));
const pen = (c: Paper): Pen => c.getContext('2d', PAINT) as Pen, font = (weight: number, px: number): string => `italic ${weight} ${px}px ${COND}`;
let ruler: Pen | undefined;
/** Of a letter 200 pixels high. */
export function measure(code: number, weight: number): TextMetrics { ruler ??= pen(paper()); ruler.font = font(weight, 200); return ruler.measureText(String.fromCodePoint(code)); }

/** Paints it on c, which becomes as large as that takes. */
export function letter(c: Paper, style: SlamStyle, weight: number, px: number, code: number): Shape {
  const ch = String.fromCodePoint(code), flat = FLAT[style], box = measure(code, weight), k = px / 200;
  const blur = px * (flat ? 0.12 : 0.09), sink = px * (flat ? 0.03 : 0.045), line = flat ? Math.max(2.2, px * 0.085) : px * (weight === 900 ? (px > 100 ? 0.105 : 0.135) : 0.12), rim = line / 2 + blur * 1.35;
  /** How large the letter is with so much room on all sides and more below, and where in that the pen stands. */
  const room = (r: number, below: number) => { const x = Math.ceil(box.actualBoundingBoxLeft * k + r) + 1, y = Math.ceil(box.actualBoundingBoxAscent * k + r) + 1; return { x, y, w: Math.max(1, x + Math.ceil(box.actualBoundingBoxRight * k + r) + 1), h: Math.max(1, y + Math.ceil(box.actualBoundingBoxDescent * k + r + below) + 1) }; };
  const E = BARE[style] ? null : room(rim, sink), F = room(0, 0), l = E?.w ?? 0, x = l + F.x, y = F.y; c.width = l + F.w; c.height = Math.max(E?.h ?? 0, F.h); const t = pen(c); t.font = font(weight, px); t.lineJoin = 'round';
  const grad = t.createLinearGradient(0, y - 0.72 * px, 0, y + 0.02 * px); for (const [s, col] of FILL[style]) grad.addColorStop(s, col); t.fillStyle = grad; t.fillText(ch, x, y);
  if (!flat) { t.globalCompositeOperation = 'source-atop'; t.strokeStyle = 'rgba(255,255,255,.5)'; t.lineWidth = Math.max(1, px * 0.022); t.strokeText(ch, x + px * 0.006, y + px * 0.014); t.globalCompositeOperation = 'source-over'; }
  if (E) { t.beginPath(); t.rect(0, 0, l, c.height); t.clip(); t.shadowColor = flat ? 'rgba(3,11,28,.5)' : 'rgba(0,0,0,.55)'; t.shadowBlur = blur; t.shadowOffsetY = sink; t.strokeStyle = EDGE[style]; t.lineWidth = line; t.strokeText(ch, E.x, E.y); }
  return { ex: E?.x ?? 0, ey: E?.y ?? 0, ew: l, eh: E?.h ?? 0, fx: F.x, fy: y, fw: F.w, fh: F.h };
}

/** What a worker is asked for: these letters, each in a picture of its own. */
export interface Letters { style: SlamStyle; weight: number; px: number; codes: number[] }
export interface Letter { code: number; shape: Shape; c: ImageBitmap }
export function painted({ style, weight, px, codes }: Letters): Letter[] { const c = paper() as OffscreenCanvas; return codes.map((code) => ({ code, shape: letter(c, style, weight, px, code), c: c.transferToImageBitmap() })); }
