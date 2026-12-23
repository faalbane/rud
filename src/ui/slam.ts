/**
 * Italic type for everything that moves or lies on the picture. Two families: the damage voice (gold, white, red: gradient and heavy outline, for
 * amounts and exclamations) and the signwriter's hand (sign, cash, alarm, cool: flat colour and a thin dark edge, for names, prices and commands,
 * legible over cloud, sea and fire without anything behind it). Glyphs are rasterised once per style and size bucket and blitted, so a screen full of
 * rolling numbers costs a hundred drawImage calls and no path strokes; a word that stands still is one. The processor paints them (PAINT), so gradient, outline and
 * soft shadow never cost the graphics card a pipeline in the middle of the first explosion. And a worker's processor at that (letters.ts), so they do not cost the page a picture either.
 */
import { isWebKit } from '../render/quality.ts';
import { work } from '../boot/crew.ts';
import { faces, PAINT } from './fonts.ts';
import { BARE, letter, measure, type Letters, paper, type Shape, type SlamStyle } from './letters.ts';

export type { SlamStyle } from './letters.ts';
export interface SlamOpts { align?: 'left' | 'center' | 'right'; weight?: 700 | 900; alpha?: number; /** Fixed digit cells so rolling numbers do not wobble. */ tabular?: boolean; tracking?: number; /** For a picture that is kept: only letters painted for exactly this size. */ exact?: boolean; }

const RASTER = [16, 22, 30, 40, 56, 80, 116, 168, 240];
const PAD = 0.34, TOP = 1.02, H = 1.42; // em

type Picture = HTMLCanvasElement | ImageBitmap;
interface Glyph extends Shape { c: Picture; px: number; /** How often it was drawn in another size than its own. */ stoodIn: number; /** The last run that wrote it. */ run: number; /** The list (warmSlam) it belongs to. */ list: number }
/** A word that says the same for a few frames becomes one picture instead of two per letter. */
interface Word { c: HTMLCanvasElement | null; px: number; /** How often it was wanted. */ n: number; at: number; stoodIn: number }
/** A way of writing. Characters are looked up by their number: nothing is put together, and thrown away, for every letter of every frame. */
interface Hand { style: SlamStyle; weight: number; /** For each character one entry per size of RASTER. */ sets: Map<number, (Glyph | undefined)[]>; /** When a letter was ordered from the worker, by code * 16 + size. */ due: Map<number, number>; words: [Map<string, Word>, Map<string, Word>] }
const hands: Partial<Record<SlamStyle, Hand[]>> = {}, advances: Record<number, Map<number, number>> = {};
const handOf = (style: SlamStyle, weight: number): Hand => { const l = (hands[style] ??= []); return (l[weight === 900 ? 0 : 1] ??= { style, weight, sets: new Map(), due: new Map(), words: [new Map(), new Map()] }); };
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
const keep = (hand: Hand, code: number, i: number, c: Picture, shape: Shape, list: number): Glyph => (setOf(hand, code)[i] = { c, ...shape, px: RASTER[i], stoodIn: 0, run, list });
function paint(hand: Hand, code: number, i: number): Glyph { const c = paper() as HTMLCanvasElement; return keep(hand, code, i, c, letter(c, hand.style, hand.weight, RASTER[i], code), 0); }

// ── On order ──
/** ms after which the page paints a letter itself that somebody wants to write now: the workers are at something large. How many letters go into one order: together they take the worker as long as a picture or two. */
const PATIENCE = 160, MANY = 9;
let helpless = false, missing = 0; const waiting: (() => void)[] = [];
/** Letters of one hand and one size. They are there some 20 ms later, and nothing of it is the page's work. */
function order(hand: Hand, i: number, codes: number[], from: number): Promise<void> {
  const now = performance.now(), o: Letters = { style: hand.style, weight: hand.weight, px: RASTER[i], codes }, done = (): void => { for (const ch of codes) hand.due.delete(ch * 16 + i); }; for (const ch of codes) hand.due.set(ch * 16 + i, now);
  return work('letters', { ...o, faces: faces('Barlow Condensed') }, (all) => { for (const { code, shape, c } of all) if (setOf(hand, code)[i]) c.close(); else keep(hand, code, i, c, shape, from); }).then(done, (e: unknown) => { helpless = true; console.warn('[ui] letters', e); done(); });
}
/** What is wanted at once goes out in one go, by hand and size; what a crash will want (warmSlam) follows a handful at a time, so that it never stands in the way. */
let sending = false;
function send(): void {
  while (short.length) { const [hand, , i] = short[0], codes: number[] = []; for (let k = 0; k < short.length; ) if (short[k][0] === hand && short[k][2] === i) { const ch = short.splice(k, 1)[0][1]; if (!codes.includes(ch) && !hand.due.has(ch * 16 + i) && !setOf(hand, ch)[i]) codes.push(ch); } else k++; if (codes.length) { missing++; void order(hand, i, codes, 0).then(() => { if (!--missing) for (const f of waiting.splice(0)) f(); }); } }
  if (sending || !ahead.length) return; sending = true;
  void (async () => { try { while (ahead.length && !helpless) { const [hand, , i, from] = ahead[0], codes: number[] = []; while (ahead.length && codes.length < MANY && ahead[0][0] === hand && ahead[0][2] === i) { const [, ch] = ahead.shift()!, there = setOf(hand, ch)[i]; if (there) there.list = Math.max(there.list, from); else if (!hand.due.has(ch * 16 + i) && !codes.includes(ch)) codes.push(ch); } if (codes.length) await order(hand, i, codes, from); } } finally { sending = false; } })();
}
/** What somebody has asked for in vain has come by now, or never will. */
export const delivered = (): Promise<void> => (missing ? new Promise((ok) => { waiting.push(ok); }) : Promise.resolve());

/** The drawing of a letter to use for this many pixels. A total that swells with every hit and a word that jumps out at you pass through three sizes in a tenth of a second, in the very frames that are the dearest anyway: so whatever is there between 0.7 and 2.1 times the size will do. What stands in for long is painted in the right size when there is time. */
function pick(hand: Hand, ch: number, want: number, exact: boolean, may: boolean): Glyph | null {
  const set = setOf(hand, ch), i = bucket(want), g = set[i]; if (g) return g; if (exact) return paint(hand, ch, i); let o: Glyph | undefined;
  for (let j = i + 1; !o && j < RASTER.length && RASTER[j] <= want * 2.1; j++) o = set[j];
  for (let j = i - 1; !o && j >= 0 && RASTER[j] >= want * 0.7; j--) o = set[j];
  if (!o) { if (purse === Infinity) return paint(hand, ch, i); const due = hand.due.get(ch * 16 + i); if (!may || (!helpless && (due === undefined || performance.now() - due < PATIENCE))) { if (due === undefined) short.push([hand, ch, i, 0]); return null; } const t = performance.now(), g = seen(paint(hand, ch, i)); purse -= RATE || performance.now() - t; return g; } if (Math.abs(Math.log(o.px / want)) > 0.16 && ++o.stoodIn > 60) { o.stoodIn = 0; ahead.push([hand, ch, i, 0]); } return o;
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
const bin: Picture[] = []; let run = 0, since = 0, list = 0;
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
  const by: Record<string, number> = {}, n: Record<string, number> = {}, put = (k: string, c: Picture | null) => { if (c) { by[k] = (by[k] ?? 0) + (c.width * c.height * 4) / 1048576; n[k] = (n[k] ?? 0) + 1; } };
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
const seen = (g: Glyph): Glyph => { if (!RATE) (g.c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 1, 1); return g; };
/** Once per frame: orders what is missing, or paints some of it where there are no workers: all at once would hold up the picture for a quarter of a second. Returns how many of the letters are missing that somebody has asked for in vain. */
export function warmSome(ms = 2): number {
  fresh = 2; const t = performance.now(); for (let c; performance.now() - t < ms && (c = bin.pop()); ) if ('close' in c) c.close(); else c.width = c.height = 0;
  if (!helpless) { send(); return missing; }
  let n = 0; while ((short.length || ahead.length) && (RATE ? n * RATE : performance.now() - t) < ms) { const [hand, ch, i, from] = (short.shift() ?? ahead.shift())!, there = setOf(hand, ch)[i]; if (there) { if (from) there.list = from; continue; } seen(paint(hand, ch, i)).list = from; n++; }
  return short.length;
}
