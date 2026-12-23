/**
 * Italic type for everything that moves or lies on the picture. Two families: the damage voice (gold, white, red: gradient and heavy outline, for
 * amounts and exclamations) and the signwriter's hand (sign, cash, alarm, cool: flat colour and a thin dark edge, for names, prices and commands,
 * legible over cloud, sea and fire without anything behind it). Glyphs are rasterised once per style and size bucket and blitted, so a screen full of
 * rolling numbers costs a few hundred drawImage calls and no path strokes. The processor paints them (PAINT), so gradient, outline and
 * soft shadow never cost the graphics card a pipeline in the middle of the first explosion.
 */
import { COND, PAINT } from './fonts.ts';

export type SlamStyle = 'gold' | 'white' | 'bronze' | 'red' | 'sign' | 'cash' | 'alarm' | 'cool' | 'ink';
const FLAT: Partial<Record<SlamStyle, boolean>> = { sign: true, cash: true, alarm: true, cool: true, ink: true };
export interface SlamOpts { align?: 'left' | 'center' | 'right'; weight?: 700 | 900; alpha?: number; /** Fixed digit cells so rolling numbers do not wobble. */ tabular?: boolean; tracking?: number; }

const FILL: Record<SlamStyle, [number, string][]> = {
  gold: [[0, '#fff8d2'], [0.3, '#ffdf57'], [0.53, '#ffb810'], [0.56, '#ff8d05'], [1, '#ee3d0c']],
  white: [[0, '#ffffff'], [0.55, '#f7f9fd'], [1, '#cdd8e8']],
  bronze: [[0, '#fff0de'], [0.42, '#f3b981'], [0.55, '#dc8c4c'], [1, '#a2521c']],
  red: [[0, '#ffd9c2'], [0.4, '#ff6a3c'], [1, '#d41407']],
  sign: [[0, '#ffffff'], [1, '#ffffff']], cash: [[0, '#ffd35c'], [1, '#ffc02e']], alarm: [[0, '#ff7452'], [1, '#ff4a26']], cool: [[0, '#b5efff'], [1, '#8fe3ff']], ink: [[0, '#0b1220'], [1, '#0b1220']],
};
const EDGE: Record<SlamStyle, string> = { gold: 'rgba(28,8,2,.94)', white: 'rgba(6,10,20,.86)', bronze: 'rgba(26,10,2,.92)', red: 'rgba(30,2,2,.94)', sign: 'rgba(3,11,28,.8)', cash: 'rgba(24,12,2,.86)', alarm: 'rgba(28,4,2,.86)', cool: 'rgba(3,16,32,.82)', ink: 'rgba(0,0,0,0)' };
const RASTER = [16, 22, 30, 40, 56, 80, 116, 168, 240];
const PAD = 0.34, TOP = 1.02, H = 1.42; // em

interface Glyph { edge: HTMLCanvasElement; fill: HTMLCanvasElement; px: number; }
const glyphs = new Map<string, Glyph>(), advances = new Map<string, number>();
let ruler: CanvasRenderingContext2D | undefined;

const font = (weight: number, px: number) => `italic ${weight} ${px}px ${COND}`;
function adv(ch: string, weight: number): number {
  const k = weight + ch; let a = advances.get(k);
  if (a === undefined) {
    ruler ??= document.createElement('canvas').getContext('2d', PAINT)!;
    ruler.font = font(weight, 200); a = ruler.measureText(ch).width / 200; advances.set(k, a);
  }
  return a;
}
const digitW: Record<number, number> = {};
const cell = (ch: string, weight: number, tabular: boolean) => {
  if (!tabular || ch < '0' || ch > '9') return adv(ch, weight);
  const w = digitW[weight] ??= Math.max(...'0123456789'.split('').map((d) => adv(d, weight)));
  return ch === '1' ? (w + adv(ch, weight)) / 2 : w; // a full cell leaves holes around every 1
};

/** Text width in em. */
export function slamWidth(text: string, o: SlamOpts = {}): number {
  let w = 0; for (const ch of text) w += cell(ch, o.weight ?? 900, !!o.tabular) + (o.tracking ?? 0);
  return w;
}

function glyph(ch: string, style: SlamStyle, weight: number, px: number): Glyph {
  const k = style + weight + '|' + px + ch; let g = glyphs.get(k);
  if (g) return g;
  const w = Math.ceil((adv(ch, weight) + PAD * 2) * px), h = Math.ceil(H * px), x = PAD * px, y = TOP * px;
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = c.getContext('2d', PAINT)!; t.font = font(weight, px); t.lineJoin = 'round'; return t; };
  const e = make(), f = make();
  const flat = FLAT[style];
  if (style !== 'ink') { e.shadowColor = flat ? 'rgba(3,11,28,.5)' : 'rgba(0,0,0,.55)'; e.shadowBlur = px * (flat ? 0.12 : 0.09); e.shadowOffsetY = px * (flat ? 0.03 : 0.045); e.strokeStyle = EDGE[style]; e.lineWidth = flat ? Math.max(2.2, px * 0.085) : px * (weight === 900 ? (px > 100 ? 0.105 : 0.135) : 0.12); e.strokeText(ch, x, y); }
  const grad = f.createLinearGradient(0, y - 0.72 * px, 0, y + 0.02 * px);
  for (const [s, c] of FILL[style]) grad.addColorStop(s, c);
  f.fillStyle = grad; f.fillText(ch, x, y);
  if (!flat) { f.globalCompositeOperation = 'source-atop'; f.strokeStyle = 'rgba(255,255,255,.5)'; f.lineWidth = Math.max(1, px * 0.022); f.strokeText(ch, x + px * 0.006, y + px * 0.014); }
  g = { edge: e.canvas, fill: f.canvas, px }; glyphs.set(k, g);
  return g;
}

/** Draw at baseline y. Returns the width in user units. */
export function slam(ctx: CanvasRenderingContext2D, dpr: number, text: string, x: number, y: number, size: number, style: SlamStyle, o: SlamOpts = {}): number {
  const weight = o.weight ?? 900, tab = !!o.tabular, tr = o.tracking ?? 0, alpha = o.alpha ?? 1, width = slamWidth(text, o) * size;
  if (alpha <= 0.004 || size < 1) return width;
  const want = size * dpr, px = RASTER.find((r) => r >= want * 0.96) ?? RASTER[RASTER.length - 1], k = size / px;
  const x0 = o.align === 'center' ? x - width / 2 : o.align === 'right' ? x - width : x, prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * alpha;
  for (let pass = 0; pass < 2; pass++) {
    let cx = x0;
    for (const ch of text) {
      const c = cell(ch, weight, tab);
      if (ch !== ' ') { const g = glyph(ch, style, weight, px), im = pass ? g.fill : g.edge; ctx.drawImage(im, cx + ((c - adv(ch, weight)) / 2 - PAD) * size, y - TOP * size, im.width * k, im.height * k); }
      cx += (c + tr) * size;
    }
  }
  ctx.globalAlpha = prev;
  return width;
}
const ahead: [string, number][] = [];
/** The amounts a run will need, most urgent size first, so that the first explosion does not also pay for typography. */
export function warmSlam(dpr: number, sizes: number[]): void {
  ahead.length = 0; for (const s of sizes) { const px = RASTER.find((r) => r >= s * dpr * 0.96) ?? 240; for (const ch of '0123456789$,+×') ahead.push([ch, px]); }
}
/** Some of them, once per frame: all at once they take the processor 90 ms. A canvas puts its painting off until somebody looks, so look. */
export function warmSome(ms = 2): void {
  for (const t = performance.now(); ahead.length && performance.now() - t < ms; ) { const [ch, px] = ahead.shift()!, g = glyph(ch, 'gold', 900, px); for (const c of [g.edge, g.fill]) c.getContext('2d')!.getImageData(0, 0, 1, 1); }
}
