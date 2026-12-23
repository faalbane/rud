/** The drawing vocabulary every HUD part shares, and the facts about the current frame. */
import { COND, PAINT, SANS } from './fonts.ts';

export type Ctx = CanvasRenderingContext2D;
export interface Rect { x: number; y: number; w: number; h: number; }
export const TAU = Math.PI * 2;
/** prefers-reduced-motion: no shaking type. */
export const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;
export const smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
/** Gold is money, ice is "this one is good for you", red is not. */
export const GOLD = '#ffc531', ICE = '#8fe8ff', RED = '#ff5a36';

/** The current frame. One instance per HUD, rewritten every frame. */
export class Stage {
  W = 0; H = 0; /** One per cent of the picture's height, or of what a phone held upright has room for: sizes of type are given in these. */ q = 7.2; /** Type scale, 1 at 1280x720. */ u = 1; /** Portrait type scale, 1 on a 390 px phone. */ p = 1; dpr = 1; tall = false; small = false; ml = 0; mr = 0; mt = 0; mb = 0; now = 0; dt = 0;
  /** Areas already spoken for this frame. */
  readonly taken: Rect[] = [];
  /** Result of the last project(): CSS pixels and depth. */
  x = 0; y = 0; d = 0;
  private M = new Float64Array(16);
  setCamera(proj: ArrayLike<number>, view: ArrayLike<number>): void { const M = this.M; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) M[r + 4 * c] = proj[r] * view[4 * c] + proj[r + 4] * view[4 * c + 1] + proj[r + 8] * view[4 * c + 2] + proj[r + 12] * view[4 * c + 3]; }
  project(x: number, y: number, z: number): boolean {
    const M = this.M, w = M[3] * x + M[7] * y + M[11] * z + M[15]; if (w < 0.5) return false;
    this.x = ((M[0] * x + M[4] * y + M[8] * z + M[12]) / w * 0.5 + 0.5) * this.W; this.y = (0.5 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w * 0.5) * this.H; this.d = w; return true;
  }
  take(x: number, y: number, w: number, h: number): void { this.taken.push({ x, y, w, h }); }
  free(x: number, y: number, w: number, h: number, from = 0): boolean { const T = this.taken; for (let i = from; i < T.length; i++) { const t = T[i]; if (x < t.x + t.w && x + w > t.x && y < t.y + t.h && y + h > t.y) return false; } return true; }
}

export interface TextOpts { w?: 300 | 500 | 600; a?: number; align?: CanvasTextAlign; color?: string; track?: number }
/** One line of the calm voice, with a dark edge of its own that holds over white cloud in the sun and is not seen over sea. Returns its width; far above the picture it only measures. */
export function text(c: Ctx, s: string, x: number, y: number, size: number, o: TextOpts = {}): number {
  const wt = o.w ?? 500; c.font = `${wt} ${size}px ${wt === 600 ? COND : SANS}`; c.textAlign = o.align ?? 'left'; c.letterSpacing = `${(o.track ?? 0) * size}px`;
  const w = c.measureText(s).width; if (y < -50) { c.letterSpacing = '0px'; return w; } const pa = c.globalAlpha; c.globalAlpha = pa * (o.a ?? 1); c.lineJoin = 'round'; c.lineWidth = Math.max(3, size * 0.25); c.strokeStyle = 'rgba(3,11,28,.84)'; c.strokeText(s, x, y + size * 0.02);
  c.fillStyle = o.color ?? '#fff'; c.fillText(s, x, y); c.globalAlpha = pa; c.letterSpacing = '0px'; return w;
}
let cellEm = 0;
const DIGIT = (ch: string) => ch >= '0' && ch <= '9';
/** Thin telemetry numerals in fixed cells. Returns the advance; align shifts the whole number. */
export function numeral(c: Ctx, s: string, x: number, y: number, size: number, align: 'left' | 'center' | 'right' = 'left', color = '#fff'): number {
  c.font = `300 ${size}px ${SANS}`; c.textAlign = 'left'; if (!cellEm) for (const d of '0123456789') cellEm = Math.max(cellEm, c.measureText(d).width / size);
  let total = 0; for (const ch of s) total += DIGIT(ch) ? cellEm * size : c.measureText(ch).width;
  const x0 = align === 'left' ? x : align === 'right' ? x - total : x - total / 2;
  for (let pass = 0; pass < 2; pass++) { let cx = x0; c.fillStyle = pass ? color : 'rgba(4,8,18,.5)';
    for (const ch of s) { const w = c.measureText(ch).width, cw = DIGIT(ch) ? cellEm * size : w; c.fillText(ch, cx + (cw - w) / 2 + (pass ? 0 : 0.6), y + (pass ? 0 : 1.4)); cx += cw; } }
  return total;
}
export function keycap(c: Ctx, label: string, x: number, y: number, w: number, s: number, down: boolean, gold = false): void {
  c.beginPath(); c.roundRect(x, y, w, s, s * 0.16); c.fillStyle = down ? '#fff' : gold ? 'rgba(255,177,43,.96)' : 'rgba(6,11,24,.42)'; c.fill(); c.strokeStyle = gold ? '#ffe08a' : 'rgba(255,255,255,.75)'; c.lineWidth = 1.2; c.stroke();
  c.font = `500 ${s * 0.46}px ${SANS}`; c.textAlign = 'center'; c.fillStyle = down || gold ? '#0a0f1c' : '#fff'; c.fillText(label, x + w / 2, y + s * 0.66);
}
/** Soft dark patch behind type. sy squashes it. */
let soot: HTMLCanvasElement | null = null;
export function scrim(c: Ctx, x: number, y: number, r: number, a: number, sy = 1): void {
  if (!soot) { soot = document.createElement('canvas'); soot.width = soot.height = 128; const q = soot.getContext('2d', PAINT)!, g = q.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgb(4,8,18)'); g.addColorStop(0.5, 'rgba(4,8,18,.55)'); g.addColorStop(1, 'rgba(4,8,18,0)'); q.fillStyle = g; q.fillRect(0, 0, 128, 128); }
  const was = c.globalAlpha; c.globalAlpha = was * a; c.drawImage(soot, x - r, y - r * sy, r * 2, r * 2 * sy); c.globalAlpha = was;
}
/** Four corners of a square, half size b, corner length q. */
export function corners(c: Ctx, x: number, y: number, b: number, q: number): void { for (const sx of [-1, 1]) for (const sy of [-1, 1]) { c.moveTo(x + sx * b, y + sy * (b - q)); c.lineTo(x + sx * b, y + sy * b); c.lineTo(x + sx * (b - q), y + sy * b); } }
/** Stroke the current path twice: a soft dark casing, then the colour. Keeps hairlines readable over fire and over cloud. */
/** An arrowhead that points along dir: 0 to the right, a quarter turn down. */
export function pointer(c: Ctx, x: number, y: number, r: number, dir: number, color: string): void { c.save(); c.translate(x, y); c.rotate(dir); c.beginPath(); c.moveTo(r, 0); c.lineTo(-r * 0.7, r * 0.92); c.lineTo(-r * 0.25, 0); c.lineTo(-r * 0.7, -r * 0.92); c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(3,11,28,.6)'; c.stroke(); c.fillStyle = color; c.fill(); c.restore(); }
export function cased(c: Ctx, color: string, width: number, casing = 'rgba(4,8,18,.5)'): void { c.strokeStyle = casing; c.lineWidth = width + 2; c.stroke(); c.strokeStyle = color; c.lineWidth = width; c.stroke(); }
/** Breaks a line so that it fits. Two lines part where a sentence ends, or else in the middle: a joke must not leave its last word behind. */
export function wrap(c: Ctx, s: string, max: number): string[] {
  const words = s.split(' '), wide = (a: number, b?: number) => c.measureText(words.slice(a, b).join(' ')).width, starts = [0]; for (let i = 1; i < words.length; i++) if (wide(starts[starts.length - 1], i + 1) > max) starts.push(i);
  if (starts.length === 2) { let least = Infinity; for (let i = 1; i < words.length; i++) { const w = Math.max(wide(0, i), wide(i)), cost = w - (/[.?!]$/.test(words[i - 1]) ? max * 0.3 : 0); if (w <= max && cost < least) { least = cost; starts[1] = i; } } }
  return starts.map((a, i) => words.slice(a, starts[i + 1]).join(' '));
}
