/**
 * Italic type for everything that moves or lies on the picture. Two families: the damage voice (gold, white, red: gradient and heavy outline, for
 * amounts and exclamations) and the signwriter's hand (sign, cash, alarm, cool: flat colour and a thin dark edge, for names, prices and commands,
 * legible over cloud, sea and fire without anything behind it). Glyphs are rasterised once per style and size bucket and blitted, so a screen full of
 * rolling numbers costs a few hundred drawImage calls and no path strokes. The processor paints them (PAINT), so gradient, outline and
 * soft shadow never cost the graphics card a pipeline in the middle of the first explosion.
 */
import { COND, PAINT } from './fonts.ts';

export type SlamStyle = 'gold' | 'white' | 'bronze' | 'red' | 'sign' | 'cash' | 'alarm' | 'cool' | 'ink' | 'glint';
const FLAT: Partial<Record<SlamStyle, boolean>> = { sign: true, cash: true, alarm: true, cool: true, ink: true, glint: true }, /** Laid over other letters: no edge of their own. */ BARE: Partial<Record<SlamStyle, boolean>> = { ink: true, glint: true };
export interface SlamOpts { align?: 'left' | 'center' | 'right'; weight?: 700 | 900; alpha?: number; /** Fixed digit cells so rolling numbers do not wobble. */ tabular?: boolean; tracking?: number; /** For a picture that is kept: only letters painted for exactly this size. */ exact?: boolean; }

const FILL: Record<SlamStyle, [number, string][]> = {
  gold: [[0, '#fff8d2'], [0.3, '#ffdf57'], [0.53, '#ffb810'], [0.56, '#ff8d05'], [1, '#ee3d0c']],
  white: [[0, '#ffffff'], [0.55, '#f7f9fd'], [1, '#cdd8e8']],
  bronze: [[0, '#fff0de'], [0.42, '#f3b981'], [0.55, '#dc8c4c'], [1, '#a2521c']],
  red: [[0, '#ffd9c2'], [0.4, '#ff6a3c'], [1, '#d41407']],
  sign: [[0, '#ffffff'], [1, '#ffffff']], cash: [[0, '#ffd35c'], [1, '#ffc02e']], alarm: [[0, '#ff7452'], [1, '#ff4a26']], cool: [[0, '#b5efff'], [1, '#8fe3ff']], ink: [[0, '#0b1220'], [1, '#0b1220']],
  glint: [[0, '#ffffff'], [0.55, '#fff7cf'], [1, '#ffd65a']], // gold as it comes out of the fire
};
const EDGE: Record<SlamStyle, string> = { gold: 'rgba(28,8,2,.94)', white: 'rgba(6,10,20,.86)', bronze: 'rgba(26,10,2,.92)', red: 'rgba(30,2,2,.94)', sign: 'rgba(3,11,28,.8)', cash: 'rgba(24,12,2,.86)', alarm: 'rgba(28,4,2,.86)', cool: 'rgba(3,16,32,.82)', ink: '', glint: '' };
const RASTER = [16, 22, 30, 40, 56, 80, 116, 168, 240];
const PAD = 0.34, TOP = 1.02, H = 1.42; // em

interface Glyph { edge: HTMLCanvasElement | null; fill: HTMLCanvasElement; px: number; /** How often it was drawn in another size than its own. */ stoodIn: number; }
/** For each style, weight and character one entry per size of RASTER. */
const glyphs = new Map<string, (Glyph | undefined)[]>(), advances = new Map<string, number>();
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

const setOf = (ch: string, style: SlamStyle, weight: number) => { const k = style + weight + ch; let s = glyphs.get(k); if (!s) glyphs.set(k, (s = [])); return s; };
/** The size of RASTER for so many pixels. */
const bucket = (px: number) => { const i = RASTER.findIndex((r) => r >= px * 0.96); return i < 0 ? RASTER.length - 1 : i; };
function paint(ch: string, style: SlamStyle, weight: number, i: number): Glyph {
  const px = RASTER[i], w = Math.ceil((adv(ch, weight) + PAD * 2) * px), h = Math.ceil(H * px), x = PAD * px, y = TOP * px, flat = FLAT[style];
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = c.getContext('2d', PAINT)!; t.font = font(weight, px); t.lineJoin = 'round'; return t; };
  const e = BARE[style] ? null : make(), f = make();
  if (e) { e.shadowColor = flat ? 'rgba(3,11,28,.5)' : 'rgba(0,0,0,.55)'; e.shadowBlur = px * (flat ? 0.12 : 0.09); e.shadowOffsetY = px * (flat ? 0.03 : 0.045); e.strokeStyle = EDGE[style]; e.lineWidth = flat ? Math.max(2.2, px * 0.085) : px * (weight === 900 ? (px > 100 ? 0.105 : 0.135) : 0.12); e.strokeText(ch, x, y); }
  const grad = f.createLinearGradient(0, y - 0.72 * px, 0, y + 0.02 * px);
  for (const [s, c] of FILL[style]) grad.addColorStop(s, c);
  f.fillStyle = grad; f.fillText(ch, x, y);
  if (!flat) { f.globalCompositeOperation = 'source-atop'; f.strokeStyle = 'rgba(255,255,255,.5)'; f.lineWidth = Math.max(1, px * 0.022); f.strokeText(ch, x + px * 0.006, y + px * 0.014); }
  return (setOf(ch, style, weight)[i] = { edge: e?.canvas ?? null, fill: f.canvas, px, stoodIn: 0 });
}
/** The drawing of a letter to use for this many pixels. A total that swells with every hit and a word that jumps out at you pass through three sizes in a tenth of a second, in the very frames that are the dearest anyway: so whatever is there between 0.7 and 2.1 times the size will do. What stands in for long is painted in the right size when there is time. */
function pick(ch: string, style: SlamStyle, weight: number, want: number, exact: boolean): Glyph {
  const set = setOf(ch, style, weight), i = bucket(want), g = set[i]; if (g) return g; if (exact) return paint(ch, style, weight, i); let o: Glyph | undefined;
  for (let j = i + 1; !o && j < RASTER.length && RASTER[j] <= want * 2.1; j++) o = set[j];
  for (let j = i - 1; !o && j >= 0 && RASTER[j] >= want * 0.7; j--) o = set[j];
  if (!o) return paint(ch, style, weight, i); if (Math.abs(Math.log(o.px / want)) > 0.16 && ++o.stoodIn > 60) { o.stoodIn = 0; ahead.push([ch, style, weight, i]); } return o;
}

/** Draw at baseline y. Returns the width in user units. */
export function slam(ctx: CanvasRenderingContext2D, dpr: number, text: string, x: number, y: number, size: number, style: SlamStyle, o: SlamOpts = {}): number {
  const weight = o.weight ?? 900, tab = !!o.tabular, tr = o.tracking ?? 0, alpha = o.alpha ?? 1, width = slamWidth(text, o) * size;
  if (alpha <= 0.004 || size < 1) return width;
  const want = size * dpr;
  const x0 = o.align === 'center' ? x - width / 2 : o.align === 'right' ? x - width : x, prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * alpha;
  for (let pass = BARE[style] ? 1 : 0; pass < 2; pass++) {
    let cx = x0;
    for (const ch of text) {
      const c = cell(ch, weight, tab);
      if (ch !== ' ') { const g = pick(ch, style, weight, want, !!o.exact), im = pass ? g.fill : g.edge!, k = size / g.px; ctx.drawImage(im, cx + ((c - adv(ch, weight)) / 2 - PAD) * size, y - TOP * size, im.width * k, im.height * k); }
      cx += (c + tr) * size;
    }
  }
  ctx.globalAlpha = prev;
  return width;
}
const ahead: [ch: string, style: SlamStyle, weight: number, bucket: number][] = [];
/** What a run is going to write, the most urgent first: which characters, in what hand, how large. So that the first explosion does not also pay for typography. */
export function warmSlam(dpr: number, words: readonly (readonly [chars: string, style: SlamStyle, weight: 700 | 900, size: number])[]): void {
  ahead.length = 0; for (const [chars, style, weight, size] of words) for (const ch of chars) ahead.push([ch, style, weight, bucket(size * dpr)]);
}
/** Some of it, once per frame: all at once would hold up the picture for a quarter of a second. A canvas puts its painting off until somebody looks, so look. */
export function warmSome(ms = 2): void {
  for (const t = performance.now(); ahead.length && performance.now() - t < ms; ) { const [ch, style, weight, i] = ahead.shift()!; if (setOf(ch, style, weight)[i]) continue; const g = paint(ch, style, weight, i); for (const c of [g.edge, g.fill]) c?.getContext('2d')!.getImageData(0, 0, 1, 1); }
}
