/**
 * Italic type for everything that moves or lies on the picture. Two families: the damage voice (gold, white, red: gradient and heavy outline, for
 * amounts and exclamations) and the signwriter's hand (sign, cash, alarm, cool: flat colour and a thin dark edge, for names, prices and commands,
 * legible over cloud, sea and fire without anything behind it). Glyphs are rasterised once per style and size bucket and blitted, so a screen full of
 * rolling numbers costs a hundred drawImage calls and no path strokes; a word that stands still is one. The processor paints them (PAINT), so gradient, outline and
 * soft shadow never cost the graphics card a pipeline in the middle of the first explosion.
 */
import { isWebKit } from '../render/quality.ts';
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

/** One picture for both, no larger than they are: on the left the edge (ew by eh, none for BARE), beside it the letter (fw by fh). ex, ey, fx, fy say where in its part, in pixels, the pen stood. */
interface Glyph { c: HTMLCanvasElement; ex: number; ey: number; ew: number; eh: number; fx: number; fy: number; fw: number; fh: number; px: number; /** How often it was drawn in another size than its own. */ stoodIn: number; /** The last run that wrote it. */ run: number; /** The list (warmSlam) it belongs to. */ list: number }
/** A word that says the same for a few frames becomes one picture instead of two per letter. */
interface Word { c: HTMLCanvasElement | null; px: number; /** How often it was wanted. */ n: number; at: number; stoodIn: number }
/** A way of writing. Characters are looked up by their number: nothing is put together, and thrown away, for every letter of every frame. */
interface Hand { style: SlamStyle; weight: number; /** For each character one entry per size of RASTER. */ sets: Map<number, (Glyph | undefined)[]>; words: [Map<string, Word>, Map<string, Word>] }
const hands: Partial<Record<SlamStyle, Hand[]>> = {}, advances: Record<number, Map<number, number>> = {};
const handOf = (style: SlamStyle, weight: number): Hand => { const l = (hands[style] ??= []); return (l[weight === 900 ? 0 : 1] ??= { style, weight, sets: new Map(), words: [new Map(), new Map()] }); };
let ruler: CanvasRenderingContext2D | undefined;

const font = (weight: number, px: number) => `italic ${weight} ${px}px ${COND}`;
function measure(ch: number, weight: number): TextMetrics { ruler ??= document.createElement('canvas').getContext('2d', PAINT)!; ruler.font = font(weight, 200); return ruler.measureText(String.fromCodePoint(ch)); }
function adv(ch: number, weight: number): number {
  const m = (advances[weight] ??= new Map()); let a = m.get(ch);
  if (a === undefined) m.set(ch, (a = measure(ch, weight).width / 200));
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
  const { style, weight } = hand, ch = String.fromCodePoint(code), px = RASTER[i], flat = FLAT[style], box = measure(code, weight), k = px / 200;
  const blur = px * (flat ? 0.12 : 0.09), sink = px * (flat ? 0.03 : 0.045), line = flat ? Math.max(2.2, px * 0.085) : px * (weight === 900 ? (px > 100 ? 0.105 : 0.135) : 0.12), rim = line / 2 + blur * 1.35;
  /** How large the letter is with so much room on all sides and more below, and where in that the pen stands. */
  const room = (r: number, below: number) => { const x = Math.ceil(box.actualBoundingBoxLeft * k + r) + 1, y = Math.ceil(box.actualBoundingBoxAscent * k + r) + 1; return { x, y, w: Math.max(1, x + Math.ceil(box.actualBoundingBoxRight * k + r) + 1), h: Math.max(1, y + Math.ceil(box.actualBoundingBoxDescent * k + r + below) + 1) }; };
  const E = BARE[style] ? null : room(rim, sink), F = room(0, 0), l = E?.w ?? 0, x = l + F.x, y = F.y, c = document.createElement('canvas'); c.width = l + F.w; c.height = Math.max(E?.h ?? 0, F.h); const t = c.getContext('2d', PAINT)!; t.font = font(weight, px); t.lineJoin = 'round';
  const grad = t.createLinearGradient(0, y - 0.72 * px, 0, y + 0.02 * px);
  for (const [s, col] of FILL[style]) grad.addColorStop(s, col);
  t.fillStyle = grad; t.fillText(ch, x, y);
  if (!flat) { t.globalCompositeOperation = 'source-atop'; t.strokeStyle = 'rgba(255,255,255,.5)'; t.lineWidth = Math.max(1, px * 0.022); t.strokeText(ch, x + px * 0.006, y + px * 0.014); t.globalCompositeOperation = 'source-over'; }
  if (E) { t.beginPath(); t.rect(0, 0, l, c.height); t.clip(); t.shadowColor = flat ? 'rgba(3,11,28,.5)' : 'rgba(0,0,0,.55)'; t.shadowBlur = blur; t.shadowOffsetY = sink; t.strokeStyle = EDGE[style]; t.lineWidth = line; t.strokeText(ch, E.x, E.y); }
  return (setOf(hand, code)[i] = { c, ex: E?.x ?? 0, ey: E?.y ?? 0, ew: l, eh: E?.h ?? 0, fx: F.x, fy: y, fw: F.w, fh: F.h, px, stoodIn: 0, run, list: 0 });
}
/** The drawing of a letter to use for this many pixels. A total that swells with every hit and a word that jumps out at you pass through three sizes in a tenth of a second, in the very frames that are the dearest anyway: so whatever is there between 0.7 and 2.1 times the size will do. What stands in for long is painted in the right size when there is time. */
function pick(hand: Hand, ch: number, want: number, exact: boolean, may: boolean): Glyph | null {
  const set = setOf(hand, ch), i = bucket(want), g = set[i]; if (g) return g; if (exact) return paint(hand, ch, i); let o: Glyph | undefined;
  for (let j = i + 1; !o && j < RASTER.length && RASTER[j] <= want * 2.1; j++) o = set[j];
  for (let j = i - 1; !o && j >= 0 && RASTER[j] >= want * 0.7; j--) o = set[j];
  if (!o) { if (purse === Infinity) return paint(hand, ch, i); if (!may) { short.push([hand, ch, i, 0]); return null; } const t = performance.now(), g = seen(paint(hand, ch, i)); purse -= RATE || performance.now() - t; return g; } if (Math.abs(Math.log(o.px / want)) > 0.16 && ++o.stoodIn > 60) { o.stoodIn = 0; ahead.push([hand, ch, i, 0]); } return o;
}

/** The edge (pass 0) or the letter (1) with the pen at x, y, k times its size. */
const blit = (t: CanvasRenderingContext2D, g: Glyph, pass: number, x: number, y: number, k: number): void => { if (pass) t.drawImage(g.c, g.ew, 0, g.fw, g.fh, x - g.fx * k, y - g.fy * k, g.fw * k, g.fh * k); else t.drawImage(g.c, 0, 0, g.ew, g.eh, x - g.ex * k, y - g.ey * k, g.ew * k, g.eh * k); };
/** Words that may still be put together in this frame, how many are known, and the number of the call, to tell which have not been wanted for long. */
let fresh = 2, known = 0, call = 0;
/** Frames a word has to stand before it becomes a picture: a number that rolls on every few frames would only leave canvases behind, thirty a second. */
const STANDS = 12, KEEP = 160, WIDE = 1600;
/** The word as one picture, if it has said the same for a while and all its letters are there in the right size. */
function whole(hand: Hand, text: string, tab: boolean, want: number, em: number): Word | null {
  const m = hand.words[tab ? 1 : 0]; let w = m.get(text); call++;
  if (!w) { m.set(text, (w = { c: null, px: 0, n: 0, at: call, stoodIn: 0 })); if (++known > KEEP) forget(); }
  w.at = call; w.n++; const i = bucket(want), px = RASTER[i];
  if (w.c) { if (w.px === px) { w.stoodIn = 0; return w; } if (++w.stoodIn < 60 && w.px >= want * 0.7 && w.px <= want * 2.1) return w; drop(w); w.n = 0; return null; }
  const wide = Math.ceil((em + PAD * 2) * px); if (w.n < STANDS || !fresh || wide > WIDE) return null;
  for (let k = 0; k < text.length; k++) { const ch = text.charCodeAt(k); if (ch !== 32 && !hand.sets.get(ch)?.[i]) return null; }
  fresh--; const c = spare.pop() ?? document.createElement('canvas'); c.width = wide; c.height = Math.ceil(H * px); const t = c.getContext('2d', PAINT)!;
  for (let pass = BARE[hand.style] ? 1 : 0; pass < 2; pass++) for (let k = 0, x = PAD; k < text.length; k++) { const ch = text.charCodeAt(k), full = cell(ch, hand.weight, tab); if (ch !== 32) { const g = hand.sets.get(ch)![i]!, X = Math.round((x + (full - adv(ch, hand.weight)) / 2) * px), Y = Math.round(TOP * px); g.run = run; blit(t, g, pass, X, Y, 1); } x += full; }
  w.c = c; w.px = px; w.stoodIn = 0; return w;
}
/** Emptied canvases for the next words. */
const spare: HTMLCanvasElement[] = [];
const drop = (w: Word) => { if (w.c) { w.c.width = w.c.height = 0; if (spare.length < 24) spare.push(w.c); w.c = null; } };
function forget(): void { for (const l of Object.values(hands)) for (const h of l) for (const m of h?.words ?? []) for (const [k, w] of m) if (w.at < call - KEEP) { drop(w); m.delete(k); known--; } }

/** Letters are kept for as long as they are written: what the run that has just ended did not need goes when the next one begins, and so do the words, unless it is on the list of what a crash writes (warmSlam). Otherwise every place, every size and every film leaves its own behind: 40 MB after two runs on a phone. */
export function tidyLetters(): void {
  if (call - since < 200) return; since = call; run++; // else nothing much was written: the home screen between two runs
  for (const l of Object.values(hands)) for (const h of l) if (h) { for (const s of h.sets.values()) for (let i = 0; i < s.length; i++) { const g = s[i]; if (g && g.run < run - 1 && g.list !== list) { bin.push(g.c); s[i] = undefined; } } for (const m of h.words) { for (const w of m.values()) if (w.c) bin.push(w.c); m.clear(); } } known = 0;
}
/** Emptied by hand, a few per frame (warmSome): browsers give a canvas back only when they clean up. */
const bin: HTMLCanvasElement[] = []; let run = 0, since = 0, list = 0;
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
    const may = purse > 0; let n = 0, cx = x0, all = true;
    for (let i = 0; i < text.length; i++) { const ch = text.codePointAt(i)!; if (ch > 0xffff) i++; const c = cell(ch, weight, tab); if (ch !== 32) { const g = pick(hand, ch, want, !!o.exact, may); if (g) { (got[n] = g).run = run; left[n++] = cx + ((c - adv(ch, weight)) / 2) * size; } else all = false; } cx += (c + tr) * size; }
    if (all) for (let pass = BARE[style] ? 1 : 0; pass < 2; pass++) for (let i = 0; i < n; i++) { const g = got[i]!; blit(ctx, g, pass, left[i], y, size / g.px); }
  }
  if (alpha !== 1) ctx.globalAlpha = prev;
  return width;
}
/** For __rud.letters(): how many pictures of letters and words there are, and their size in MB by style, weight and size. */
export function letters(): Record<string, string> {
  const by: Record<string, number> = {}, n: Record<string, number> = {}, put = (k: string, c: HTMLCanvasElement | null) => { if (c) { by[k] = (by[k] ?? 0) + (c.width * c.height * 4) / 1048576; n[k] = (n[k] ?? 0) + 1; } };
  for (const l of Object.values(hands)) for (const h of l) if (h) { for (const s of h.sets.values()) for (const g of s) if (g) { put('all', g.c); put(`${h.style} ${h.weight} ${g.px}`, g.c); } for (const m of h.words) for (const w of m.values()) { put('all', w.c); put('words', w.c); } }
  return Object.fromEntries(Object.entries(by).sort((x, y) => y[1] - x[1]).map(([k, v]) => [k, `${v.toFixed(2)} MB ${n[k]}x`]));
}
const ahead: [hand: Hand, ch: number, bucket: number, list: number][] = [];
/** What a run is going to write, the most urgent first: which characters, in what hand, how large. So that the first explosion does not also pay for typography. */
export function warmSlam(dpr: number, words: readonly (readonly [chars: string, style: SlamStyle, weight: 700 | 900, size: number])[]): void {
  ahead.length = 0; list++; for (const [chars, style, weight, size] of words) for (const ch of chars) ahead.push([handOf(style, weight), ch.codePointAt(0)!, bucket(size * dpr), list]);
}
/** Before anybody writes for the first time (game.ts, inked): the browser looks up the faces and measures every letter once, which takes it 50 ms and more in one go. Here it is a few at a time. */
export function* measured(): Generator<void> { for (const weight of [900, 700]) for (let ch = 36; ch < 91; ch++) { adv(ch, weight); if (ch % 6 === 0) yield; } }
/** ms that may go into letters nobody has painted yet, from now on: a word that comes after that and lacks one is left out of the picture as a whole, and warmSome paints what it needs before anything else. The display of a flight sets itself a limit, so that it comes in over a few frames and never stops one; films, bills and stills want all of it. */
export const spend = (ms = Infinity): void => { purse = ms; };
let purse = Infinity; const short: typeof ahead = [];
/** In Safari another process paints, and whoever looks waits for everything that one has to do: a whole second while it builds shaders (GitHub's Mac). So nobody looks there, and a letter counts for so many ms. */
const RATE = isWebKit() ? 0.5 : 0;
/** A canvas puts its painting off until somebody looks, so look. */
const seen = (g: Glyph): Glyph => { if (!RATE) g.c.getContext('2d')!.getImageData(0, 0, 1, 1); return g; };
/** Some of it, once per frame: all at once would hold up the picture for a quarter of a second. Returns how many of the letters are missing that somebody has asked for in vain. */
export function warmSome(ms = 2): number {
  fresh = 2; const t = performance.now(); for (let c; performance.now() - t < ms && (c = bin.pop()); ) c.width = c.height = 0;
  let n = 0; while ((short.length || ahead.length) && (RATE ? n * RATE : performance.now() - t) < ms) { const [hand, ch, i, from] = (short.shift() ?? ahead.shift())!, there = setOf(hand, ch)[i]; if (there) { if (from) there.list = from; continue; } seen(paint(hand, ch, i)).list = from; n++; }
  return short.length;
}
