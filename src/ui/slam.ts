/**
 * Italic type for everything that moves or lies on the picture. Two families: the damage voice (gold, white, red: gradient and heavy outline, for
 * amounts and exclamations) and the signwriter's hand (sign, cash, alarm, cool: flat colour and a thin dark edge, for names, prices and commands,
 * legible over cloud, sea and fire without anything behind it). Glyphs are rasterised once per style and size bucket and blitted, so a screen full of
 * rolling numbers costs a hundred drawImage calls and no path strokes; a word that stands still is one. The processor paints them (PAINT), so gradient, outline and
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
/** A word that says the same for a few frames becomes one picture instead of two per letter. */
interface Word { c: HTMLCanvasElement | null; px: number; /** How often it was wanted. */ n: number; at: number; stoodIn: number }
/** A way of writing. Characters are looked up by their number: nothing is put together, and thrown away, for every letter of every frame. */
interface Hand { style: SlamStyle; weight: number; /** For each character one entry per size of RASTER. */ sets: Map<number, (Glyph | undefined)[]>; words: [Map<string, Word>, Map<string, Word>] }
const hands: Partial<Record<SlamStyle, Hand[]>> = {}, advances: Record<number, Map<number, number>> = {};
const handOf = (style: SlamStyle, weight: number): Hand => { const l = (hands[style] ??= []); return (l[weight === 900 ? 0 : 1] ??= { style, weight, sets: new Map(), words: [new Map(), new Map()] }); };
let ruler: CanvasRenderingContext2D | undefined;

const font = (weight: number, px: number) => `italic ${weight} ${px}px ${COND}`;
function adv(ch: number, weight: number): number {
  const m = (advances[weight] ??= new Map()); let a = m.get(ch);
  if (a === undefined) {
    ruler ??= document.createElement('canvas').getContext('2d', PAINT)!;
    ruler.font = font(weight, 200); a = ruler.measureText(String.fromCodePoint(ch)).width / 200; m.set(ch, a);
  }
  return a;
}
const digitW: Record<number, number> = {};
const cell = (ch: number, weight: number, tabular: boolean) => {
  if (!tabular || ch < 48 || ch > 57) return adv(ch, weight);
  const w = digitW[weight] ??= Math.max(...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => adv(48 + d, weight)));
  return ch === 49 ? (w + adv(ch, weight)) / 2 : w; // a full cell leaves holes around every 1
};

/** Text width in em. */
export function slamWidth(text: string, o: SlamOpts = {}): number {
  const weight = o.weight ?? 900, tab = !!o.tabular, tr = o.tracking ?? 0; let w = 0;
  for (let i = 0; i < text.length; i++) { const ch = text.codePointAt(i)!; if (ch > 0xffff) i++; w += cell(ch, weight, tab) + tr; }
  return w;
}

const setOf = (h: Hand, ch: number) => { let s = h.sets.get(ch); if (!s) h.sets.set(ch, (s = [])); return s; };
/** The size of RASTER for so many pixels. */
const bucket = (px: number) => { for (let i = 0; i < RASTER.length; i++) if (RASTER[i] >= px * 0.96) return i; return RASTER.length - 1; };
function paint(hand: Hand, code: number, i: number): Glyph {
  const { style, weight } = hand, ch = String.fromCodePoint(code), px = RASTER[i], w = Math.ceil((adv(code, weight) + PAD * 2) * px), h = Math.ceil(H * px), x = PAD * px, y = TOP * px, flat = FLAT[style];
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = c.getContext('2d', PAINT)!; t.font = font(weight, px); t.lineJoin = 'round'; return t; };
  const e = BARE[style] ? null : make(), f = make();
  if (e) { e.shadowColor = flat ? 'rgba(3,11,28,.5)' : 'rgba(0,0,0,.55)'; e.shadowBlur = px * (flat ? 0.12 : 0.09); e.shadowOffsetY = px * (flat ? 0.03 : 0.045); e.strokeStyle = EDGE[style]; e.lineWidth = flat ? Math.max(2.2, px * 0.085) : px * (weight === 900 ? (px > 100 ? 0.105 : 0.135) : 0.12); e.strokeText(ch, x, y); }
  const grad = f.createLinearGradient(0, y - 0.72 * px, 0, y + 0.02 * px);
  for (const [s, c] of FILL[style]) grad.addColorStop(s, c);
  f.fillStyle = grad; f.fillText(ch, x, y);
  if (!flat) { f.globalCompositeOperation = 'source-atop'; f.strokeStyle = 'rgba(255,255,255,.5)'; f.lineWidth = Math.max(1, px * 0.022); f.strokeText(ch, x + px * 0.006, y + px * 0.014); }
  return (setOf(hand, code)[i] = { edge: e?.canvas ?? null, fill: f.canvas, px, stoodIn: 0 });
}
/** The drawing of a letter to use for this many pixels. A total that swells with every hit and a word that jumps out at you pass through three sizes in a tenth of a second, in the very frames that are the dearest anyway: so whatever is there between 0.7 and 2.1 times the size will do. What stands in for long is painted in the right size when there is time. */
function pick(hand: Hand, ch: number, want: number, exact: boolean): Glyph {
  const set = setOf(hand, ch), i = bucket(want), g = set[i]; if (g) return g; if (exact) return paint(hand, ch, i); let o: Glyph | undefined;
  for (let j = i + 1; !o && j < RASTER.length && RASTER[j] <= want * 2.1; j++) o = set[j];
  for (let j = i - 1; !o && j >= 0 && RASTER[j] >= want * 0.7; j--) o = set[j];
  if (!o) return paint(hand, ch, i); if (Math.abs(Math.log(o.px / want)) > 0.16 && ++o.stoodIn > 60) { o.stoodIn = 0; ahead.push([hand, ch, i]); } return o;
}

/** Words that may still be put together in this frame, how many are known, and the number of the call, to tell which have not been wanted for long. */
let fresh = 2, known = 0, call = 0;
const TWICE = 3, KEEP = 160, WIDE = 1600;
/** The word as one picture, if it has said the same for a while and all its letters are there in the right size. */
function whole(hand: Hand, text: string, tab: boolean, want: number, em: number): Word | null {
  const m = hand.words[tab ? 1 : 0]; let w = m.get(text); call++;
  if (!w) { m.set(text, (w = { c: null, px: 0, n: 0, at: call, stoodIn: 0 })); if (++known > KEEP) forget(); }
  w.at = call; w.n++; const i = bucket(want), px = RASTER[i];
  if (w.c) { if (w.px === px) { w.stoodIn = 0; return w; } if (++w.stoodIn < 60 && w.px >= want * 0.7 && w.px <= want * 2.1) return w; drop(w); w.n = 0; return null; }
  const wide = Math.ceil((em + PAD * 2) * px); if (w.n < TWICE || !fresh || wide > WIDE) return null;
  for (let k = 0; k < text.length; k++) { const ch = text.charCodeAt(k); if (ch !== 32 && !hand.sets.get(ch)?.[i]) return null; }
  fresh--; const c = document.createElement('canvas'); c.width = wide; c.height = Math.ceil(H * px); const t = c.getContext('2d', PAINT)!;
  for (let pass = BARE[hand.style] ? 1 : 0; pass < 2; pass++) for (let k = 0, x = 0; k < text.length; k++) { const ch = text.charCodeAt(k), full = cell(ch, hand.weight, tab); if (ch !== 32) { const g = hand.sets.get(ch)![i]!; t.drawImage(pass ? g.fill : g.edge!, Math.round((x + (full - adv(ch, hand.weight)) / 2) * px), 0); } x += full; }
  w.c = c; w.px = px; w.stoodIn = 0; return w;
}
const drop = (w: Word) => { if (w.c) { w.c.width = w.c.height = 0; w.c = null; } };
function forget(): void { for (const l of Object.values(hands)) for (const h of l) for (const m of h?.words ?? []) for (const [k, w] of m) if (w.at < call - KEEP) { drop(w); m.delete(k); known--; } }

const got: (Glyph | null)[] = [], left: number[] = [];
/** Draw at baseline y. Returns the width in user units. */
export function slam(ctx: CanvasRenderingContext2D, dpr: number, text: string, x: number, y: number, size: number, style: SlamStyle, o: SlamOpts = {}): number {
  const weight = o.weight ?? 900, tab = !!o.tabular, tr = o.tracking ?? 0, alpha = o.alpha ?? 1, em = slamWidth(text, o), width = em * size;
  if (alpha <= 0.004 || size < 1) return width;
  const want = size * dpr, hand = handOf(style, weight), x0 = o.align === 'center' ? x - width / 2 : o.align === 'right' ? x - width : x, prev = ctx.globalAlpha;
  if (alpha !== 1) ctx.globalAlpha = prev * alpha;
  const w = tr || o.exact || text.length < 2 ? null : whole(hand, text, tab, want, em);
  if (w) { const k = size / w.px; ctx.drawImage(w.c!, x0 - PAD * size, y - TOP * size, w.c!.width * k, w.c!.height * k); }
  else {
    let n = 0, cx = x0;
    for (let i = 0; i < text.length; i++) { const ch = text.codePointAt(i)!; if (ch > 0xffff) i++; const c = cell(ch, weight, tab); if (ch !== 32) { got[n] = pick(hand, ch, want, !!o.exact); left[n++] = cx + ((c - adv(ch, weight)) / 2 - PAD) * size; } cx += (c + tr) * size; }
    for (let pass = BARE[style] ? 1 : 0; pass < 2; pass++) for (let i = 0; i < n; i++) { const g = got[i]!, im = pass ? g.fill : g.edge!, k = size / g.px; ctx.drawImage(im, left[i], y - TOP * size, im.width * k, im.height * k); }
  }
  if (alpha !== 1) ctx.globalAlpha = prev;
  return width;
}
/** For __rud.letters(): how many pictures of letters and words there are, and their size in MB by style, weight and size. */
export function letters(): Record<string, string> {
  const by: Record<string, number> = {}, n: Record<string, number> = {}, put = (k: string, c: HTMLCanvasElement | null) => { if (c) { by[k] = (by[k] ?? 0) + (c.width * c.height * 4) / 1048576; n[k] = (n[k] ?? 0) + 1; } };
  for (const l of Object.values(hands)) for (const h of l) if (h) { for (const s of h.sets.values()) for (const g of s) if (g) for (const c of [g.edge, g.fill]) { put('all', c); put(`${h.style} ${h.weight} ${g.px}`, c); } for (const m of h.words) for (const w of m.values()) { put('all', w.c); put('words', w.c); } }
  return Object.fromEntries(Object.entries(by).sort((x, y) => y[1] - x[1]).map(([k, v]) => [k, `${v.toFixed(2)} MB ${n[k]}x`]));
}
const ahead: [hand: Hand, ch: number, bucket: number][] = [];
/** What a run is going to write, the most urgent first: which characters, in what hand, how large. So that the first explosion does not also pay for typography. */
export function warmSlam(dpr: number, words: readonly (readonly [chars: string, style: SlamStyle, weight: 700 | 900, size: number])[]): void {
  ahead.length = 0; for (const [chars, style, weight, size] of words) for (const ch of chars) ahead.push([handOf(style, weight), ch.codePointAt(0)!, bucket(size * dpr)]);
}
/** Some of it, once per frame: all at once would hold up the picture for a quarter of a second. A canvas puts its painting off until somebody looks, so look. */
export function warmSome(ms = 2): void {
  fresh = 2; for (const t = performance.now(); ahead.length && performance.now() - t < ms; ) { const [hand, ch, i] = ahead.shift()!; if (setOf(hand, ch)[i]) continue; const g = paint(hand, ch, i); for (const c of [g.edge, g.fill]) c?.getContext('2d')!.getImageData(0, 0, 1, 1); }
}
