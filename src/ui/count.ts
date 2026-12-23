/**
 * 3, 2, 1, GO: figures as tall as a hand over the nose of the ship, one slam each. Painted once each by the processor (PAINT, see slam.ts) for exactly this screen:
 * enlarged letters would be soft, and an outline drawn by the graphics card costs it a program in the one moment when everybody looks.
 */
import { COND, PAINT } from './fonts.ts';
import { CALM, clamp, easeOut, lerp, type Ctx, type Stage } from './ink.ts';

const WHITE = [[0, '#ffffff'], [0.55, '#f7f9fd'], [1, '#cdd8e8']] as const, GOLD = [[0, '#fff8d2'], [0.3, '#ffdf57'], [0.53, '#ffb810'], [0.56, '#ff8d05'], [1, '#ee3d0c']] as const;
/** GO stands for so many figures' time after the last one. */
const LAST = 1.25;
let sheet: HTMLCanvasElement | null = null, said = '', /** Where in it the figures stand, in its own pixels from the top. */ base = 0;
function figure(word: string, px: number, face: readonly (readonly [number, string])[]): HTMLCanvasElement {
  const key = `${word} ${px}`, s = (sheet ??= document.createElement('canvas')); if (said === key) return s; said = key;
  const t = s.getContext('2d', PAINT)!, font = `italic 900 ${px}px ${COND}`, line = px * 0.085, room = Math.ceil(line / 2) + 2;
  t.font = font; const m = t.measureText(word), x = Math.ceil(m.actualBoundingBoxLeft) + room, y = (base = Math.ceil(m.actualBoundingBoxAscent) + room); s.width = x + Math.ceil(m.actualBoundingBoxRight) + room; s.height = y + Math.ceil(m.actualBoundingBoxDescent + px * 0.03) + room;
  t.font = font; t.lineJoin = 'round'; t.lineWidth = line; t.strokeStyle = 'rgba(6,10,20,.62)'; t.strokeText(word, x, y + px * 0.02); const g = t.createLinearGradient(0, y - 0.72 * px, 0, y); for (const [at, c] of face) g.addColorStop(at, c); t.fillStyle = g; t.fillText(word, x, y); return s;
}

/** left = figures until GO, below zero: since. Returns false when there is nothing more to say. */
export function count(c: Ctx, st: Stage, left: number): boolean {
  const go = left <= 0, age = go ? -left : Math.ceil(left) - left; if (go && age >= LAST) { if (sheet && said) { sheet.width = sheet.height = 0; said = ''; } return false; }
  const { W, H, q, dpr, tall } = st, z = Math.min((tall ? 30 : 34) * q, W * 0.6) * (go ? 0.86 : 1), s = figure(go ? 'GO' : String(Math.ceil(left)), Math.round(z * dpr), go ? GOLD : WHITE), w = s.width / dpr, h = s.height / dpr, foot = H * (tall ? 0.37 : 0.34);
  const k = CALM ? 1 : go ? lerp(1.45, 1, easeOut(age / 0.2)) + 0.3 * Math.max(0, age - 0.25) : lerp(1.8, 1, easeOut(age / 0.24)) - 0.05 * age, a = go ? 1 - clamp((age - 0.45) / (LAST - 0.45)) : clamp(age / 0.08) * (1 - clamp((age - 0.8) / 0.2)); if (a <= 0) return true;
  c.save(); c.globalAlpha *= a; c.translate(W / 2, foot - z * 0.36); c.scale(k, k); c.drawImage(s, -w / 2, z * 0.36 - base / dpr, w, h); c.restore(); st.take(W / 2 - w / 2, foot - z * 0.75, w, z * 0.78); return true;
}
