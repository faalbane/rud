/** Quality tiers, device classification and the dynamic-resolution governor. */
import type { Quality, QualityTier } from '../types.ts';

export const TIER_ORDER: readonly QualityTier[] = ['low', 'medium', 'high', 'ultra'];

export const TIERS: Record<QualityTier, Quality> = {
  low:    { tier: 'low',    maxPixelRatio: 1.5,  shadow: 1024, bloom: true, ssao: false, ssr: false, motionBlur: false, particles: 0.4,  lod: 0.6,  interiorMapping: false },
  medium: { tier: 'medium', maxPixelRatio: 1.5,  shadow: 2048, bloom: true, ssao: true,  ssr: false, motionBlur: true,  particles: 0.75, lod: 0.85, interiorMapping: true },
  high:   { tier: 'high',   maxPixelRatio: 2,    shadow: 2048, bloom: true, ssao: true,  ssr: true,  motionBlur: true,  particles: 1,    lod: 1,    interiorMapping: true },
  ultra:  { tier: 'ultra',  maxPixelRatio: 2,    shadow: 4096, bloom: true, ssao: true,  ssr: true,  motionBlur: true,  particles: 1.4,  lod: 1.35, interiorMapping: true },
};

/** Engine-private knobs per tier (not interesting to the modules). */
export interface PipelineSpec {
  /** Ceiling on shaded megapixels, whatever the display claims. */
  megapixels: number;
  /** Ceiling on the megapixels of the canvas. It has the display's own pixels, or nearly: the last lens (post.ts) scales the shaded picture up to it, edges kept sharp. */
  output: number;
  /** The canvas is exactly as large as the shaded picture and gets it from the first full-size pass; the browser scales it to the display. For small cards without anti-aliasing, shade between things, mirrors and a lens. */
  direct?: boolean;
  msaa: number;
  /** FX buffer size relative to the scene buffer. */
  fxScale: number;
  /** Draw the crisp shadow map every N frames, the wide one every M. */
  shadowNear: number; shadowFar: number;
  /** Edge of the reflection cubes, and of the map of the town's far shadows. */
  mirror: number; town: number;
}
export const PIPELINE: Record<QualityTier, PipelineSpec> = {
  low:    { megapixels: 1.25, output: 5.2, direct: true, msaa: 0, fxScale: 0.5, shadowNear: 2, shadowFar: 8, mirror: 64,  town: 512 },
  medium: { megapixels: 1.75, output: 5.2, msaa: 4, fxScale: 0.5, shadowNear: 1, shadowFar: 4, mirror: 128, town: 768 },
  high:   { megapixels: 3.4,  output: 8.3, msaa: 4, fxScale: 0.5, shadowNear: 1, shadowFar: 3, mirror: 128, town: 1024 },
  ultra:  { megapixels: 8.3,  output: 8.3, msaa: 4, fxScale: 1,   shadowNear: 1, shadowFar: 2, mirror: 256, town: 1024 },
};

/** ?q=high in the address. Anything that is not a tier counts as nothing. */
export const tierAsked = (): QualityTier | undefined => { const q = new URLSearchParams(location.search).get('q'); return TIER_ORDER.find((t) => t === q); };
export const lowerTier = (t: QualityTier): QualityTier => TIER_ORDER[Math.max(0, TIER_ORDER.indexOf(t) - 1)];

export const isMobile = (): boolean =>
  typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 2 && matchMedia('(pointer: coarse)').matches));

/** Safari, and every browser on an iPhone. */
export const isWebKit = (): boolean => typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium\//.test(navigator.userAgent);

/** GPU name -> tier. The marketing name is a far better predictor than any 50 ms micro-benchmark. */
export function tierFromName(gpu: string, mobile: boolean): QualityTier | null {
  const g = gpu.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|basic render|software/.test(g)) return 'low';
  if (/rtx\s*(40[789]|50[789])|rx\s*(79|90)\d\d/.test(g)) return 'ultra';
  if (/rtx|radeon pro|rx\s*(5[67]|6|7)\d{2,3}|gtx\s*(10[678]|16)|arc\(tm\) [ab]\d{3}/.test(g)) return 'high';
  if (/apple m\d/.test(g)) return /m[1-9]\d?\s*(pro|max|ultra)|m[3-9]/.test(g) ? 'high' : 'medium';
  if (/apple gpu/.test(g)) return mobile ? 'low' : 'medium';
  if (/adreno.*?(\d{3})/.test(g)) { const n = +g.match(/adreno.*?(\d{3})/)![1]; return n >= 740 ? 'medium' : 'low'; }
  if (/mali|powervr|videocore|xclipse/.test(g)) return 'low';
  if (/iris|uhd|vega|radeon\(tm\) graphics|gtx|geforce mx|intel/.test(g)) return /hd graphics [2-5]\d{3}\b|hd graphics\b(?! 6)/.test(g) ? 'low' : 'medium';
  return null;
}

/**
 * Fill-rate probe for cards nobody has heard of: draws an ALU-heavy full-screen triangle many times and returns ms per megapixel. The best of
 * several runs, less what an empty round trip takes: while a page loads the card may be asleep, or busy with something else, and neither says how fast it is.
 */
function probe(gl: WebGL2RenderingContext): number {
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram()!;
  const vs = sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}');
  const fs = sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;out vec4 o;void main(){vec3 v=gl_FragCoord.xyx*.01;for(int i=0;i<40;i++){v=fract(v*1.31+dot(v,v.yzx+19.19));}o=vec4(v,1.);}');
  gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
  const S = 512, tex = gl.createTexture(), fb = gl.createFramebuffer(), px = new Uint8Array(4), began = performance.now();
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.useProgram(p); gl.viewport(0, 0, S, S);
  const run = (n: number) => { const t = performance.now(); for (let i = 0; i < n; i++) gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
  run(1); const idle = Math.min(run(0), run(0), run(0)); let best = Infinity;
  for (let n = 4; n <= 64 && performance.now() - began < 60; n *= 2) best = Math.min(best, Math.max(0.02, run(n) - idle) / (n * S * S / 1e6));
  gl.deleteFramebuffer(fb); gl.deleteTexture(tex); gl.deleteProgram(p); gl.deleteShader(vs); gl.deleteShader(fs);
  return best;
}

/** What the graphics card calls itself. */
export const cardName = (gl: WebGL2RenderingContext): string => { const x = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); };
/** One-shot classification at boot on a throwaway context, so it never perturbs three's state cache. */
export function detectTier(): QualityTier {
  const mobile = isMobile();
  let tier: QualityTier = mobile ? 'low' : 'medium';
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
    if (!gl) return 'low';
    const byName = tierFromName(cardName(gl), mobile);
    if (byName) tier = byName; // a known card is as fast as it is: a stopwatch started while the page is still loading only ever gets that wrong
    else { const ms = probe(gl); tier = ms < 0.35 ? 'high' : ms < 3.5 ? 'medium' : 'low'; }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* keep the hint-based guess */ }
  const mem = (navigator as { deviceMemory?: number }).deviceMemory;
  if (mem !== undefined && mem <= 3) tier = 'low';
  return tier;
}

/**
 * The rhythm of the display: how long the six fastest pictures in a row took, since the page was opened. Nothing ever comes faster than that. If not even the loading screen
 * got more than thirty pictures a second, the browser is saving the battery (an iPhone in Low Power Mode does that to every web page), and 33 ms per picture say nothing about the graphics card.
 */
export const display = {
  best: Infinity, heard: 0, last: new Float64Array(6).fill(1e3), playing: false,
  tick(ms: number): void { this.last[this.heard++ % 6] = ms; let sum = 0; for (const v of this.last) sum += v; if (sum < this.best * 6) this.best = sum / 6; },
  /** From the first line of the page until the game has pictures of its own to count. */
  watch(): void { let then = 0; const until = performance.now() + 20000, f = (t: number) => { if (this.playing) return; if (then && t > then) this.tick(t - then); then = t; if (t < until) requestAnimationFrame(f); }; requestAnimationFrame(f); },
};

/**
 * How long the card is busy with a picture, looked at from outside: every eighth time a mark goes behind the last command, and timers look whether it has been passed. Good to a few ms.
 * A phone that saves its battery wakes timers every 30 ms only: such a look is worth nothing and does not count. There it is the beginning of the next picture that looks: done by then, that is all one wants to know.
 */
export class CardClock {
  /** ms of the last picture looked at; NaN = nothing new. */
  private took = NaN; private mark: WebGLSync | null = null; private at = 0; private due = 0; private n = 0; private over = false;
  constructor(private readonly gl: WebGL2RenderingContext) {}
  /** After the last command of a picture. */
  end(): void { if (this.mark || ++this.n & 7) return; this.mark = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0); if (!this.mark) return; this.gl.flush(); this.at = this.due = performance.now(); this.over = false; this.wait(); }
  take(): number { const t = this.took; this.took = NaN; return t; }
  /** The next picture begins. What is done by now may have been so for long: at thirty a second that is no reason for a smaller picture (TIGHT), and none for a larger one either. */
  glance(): void { const { gl, mark } = this; if (!mark) return; const t = performance.now(), ms = t - this.at, done = gl.getSyncParameter(mark, gl.SYNC_STATUS) === gl.SIGNALED; if (!done && ms < 150) { this.over = true; return; } gl.deleteSync(mark); this.mark = null; this.took = this.over ? ms : Math.min(ms, 28); }
  private wait(): void { this.due = performance.now() + 4; setTimeout(this.look, 4); }
  private readonly look = (): void => {
    const { gl, mark } = this, t = performance.now(); if (!mark) return; const done = gl.getSyncParameter(mark, gl.SYNC_STATUS) === gl.SIGNALED, blind = t - this.due > 9;
    if (blind) return; if (!done && t - this.at < 150) { this.wait(); return; } gl.deleteSync(mark); this.mark = null; this.took = t - this.at;
  };
}

/** Pictures judged together: at least so many, over at least so many ms. And what may pass between two verdicts without being looked at (new buffers take a moment). */
const WINDOW = 14, SPAN = 550, SETTLE = 12;
/** Below this share a phone looks better with every second picture (boot/pacer.ts) than with still fewer pixels. */
const SOFT = 0.8;
/** At thirty a second a card that needs more than this share of the time gets less to do although it is still in time: the next warm minute would make it late. (At sixty the clock is too coarse for that.) */
const TIGHT = 0.88;
/**
 * Dynamic resolution. Judges whole windows of frames without their slowest, so a hitch (a shader, a garbage collection, a house being built) counts
 * for nothing, and a slow processor does not either. It goes down in small steps to a floor that still looks sharp, and only for as long as
 * that buys time: if the smallest picture takes as long as the full one, all the pixels come back for good.
 */
export class ResolutionGovernor {
  /** Share of the full resolution per axis. */
  scale = 1;
  /** The card is too slow even for the smallest picture: the game does without some effects from the next run on. */
  overloaded = false;
  /** What a card goes without for which even the smallest picture is too much, 0 to 2: shadows and mirrors are looked after less often, and there is a little less of smoke and rubble (engine.ts, stage.ts). Nobody sees it come or go. */
  strain = 0;
  /** ms from picture to picture that are not our doing: the display, or a browser that saves the battery, takes no more. 0 = as many as we like. */
  beat = 0;
  private floor = 0.8; private ms: number[] = []; private cpu: number[] = []; private card: number[] = []; private span = 0; private skip = 0; private bad = 0; private good = 0; private late = 0; private vain = 0; private done = false;
  /** ms per picture at full size when the trouble began. */
  private full = 0;
  /** Good windows it takes to try one step up if nobody knows how busy the card is; doubles whenever that turned out to be a mistake. */
  private patience = 12; private raised = 99;
  constructor(private budgetMs: number, private readonly rhythm: { best: number; heard: number } = display) {}
  reset(budgetMs = this.budgetMs): void { this.budgetMs = budgetMs; this.scale = 1; this.strain = 0; this.overloaded = this.done = false; this.vain = 0; this.patience = 12; this.raised = 99; this.pause(); }
  /** Whatever was going on is over: begin a new window. */
  pause(): void { this.clear(); this.skip = SETTLE; this.bad = this.good = this.late = 0; }
  private clear(): void { this.ms.length = this.cpu.length = this.card.length = this.span = 0; }
  /** The smallest share allowed for this window. */
  limit(floor: number): void { this.floor = Math.min(1, floor); if (this.scale < this.floor) this.scale = this.floor; }
  /** A smaller picture would not help any more, or it would show. */
  get helpless(): boolean { return this.done || this.scale <= Math.max(this.floor, SOFT) + 1e-3; }
  /** Feed it raw frame intervals, how much of each the game's own code took, what the card needed if somebody has looked (else NaN), and what the interval should have been if somebody knows. Returns true when the scale changed. */
  sample(ms: number, cpu = 0, card = NaN, goal = 0): boolean {
    if (this.done || ms > 250) return false; if (this.skip > 0) { this.skip--; return false; }
    this.ms.push(ms); this.cpu.push(cpu); if (card > 0) this.card.push(card); if (this.ms.length < WINDOW || (this.span += ms) < SPAN) return false;
    // `busy`: how long the card worked on one picture; NaN if there were too few looks. More than the interval means it had several in hand.
    const took = usual(this.ms), own = median(this.cpu), busy = this.card.length > 1 ? Math.min(median(this.card), took) : NaN; this.clear(); this.raised++;
    if (took < this.beat * 0.8) this.beat = 0;
    if (took > this.budgetMs * 1.18 && (own + busy < this.budgetMs * 0.9 || (this.rhythm.heard > 60 && this.rhythm.best > took * 0.85 && !(busy > took * 0.9)))) this.beat = took; // nobody was at work half the time, or it has never been any faster: that is the display
    const budget = Math.max(this.budgetMs, this.beat, goal), fine = took <= budget * 1.18 && !(budget > 25 && busy > budget * TIGHT && this.scale > this.floor + 1e-3);
    if (fine || own > took * 0.7) {
      this.bad = this.late = 0; if (!fine) return false; if (this.strain) { if (++this.good > 5) { this.good = 0; this.strain--; } return false; } if (this.scale === 1) return false; const up = Math.min(1, this.scale / 0.92), room = busy * (up / this.scale) ** 2 < budget * 0.8;
      if (++this.good < (room ? 2 : this.patience)) return false; this.raised = 0; return this.to(up, 1);
    }
    // Slow, and not our own doing. Twice in a row, or it was just a bad moment.
    this.good = 0; if (++this.bad < 2) return false; if (this.raised < 8) this.patience *= 2;
    if (this.scale === 1) this.full = took;
    if (this.scale > this.floor + 1e-3) return this.to(this.scale * Math.min(0.94, Math.max(0.84, Math.sqrt(Math.min(budget / took, busy > budget * TIGHT ? (budget * 0.85) / busy : 1)))), 1);
    if (took > this.full * 0.93 && this.floor < 0.95) { if (busy > took * 0.7) { this.overloaded = this.done = true; this.strain = 2; } else { this.beat = took; this.done = ++this.vain > 1; } return this.to(1, 0); } // not the pixels. If the card is busy all the same, it is everything else
    this.strain = Math.min(2, this.strain + 1); if (took > budget * 1.35 && ++this.late >= 6) this.overloaded = true; return false;
  }
  private to(scale: number, bad: number): boolean {
    this.scale = scale > 0.985 ? 1 : Math.max(this.floor, scale); this.bad = this.scale > this.floor + 1e-3 ? bad : 0; this.good = this.late = 0; this.skip = SETTLE; return true;
  }
}
const median = (a: readonly number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1];
/** The mean of all but the slowest tenth. (Not the median: two pictures in time and the third late, again and again, is what a card looks like that is a little too slow.) */
const usual = (a: readonly number[]): number => { const b = [...a].sort((x, y) => x - y), n = Math.max(1, Math.floor(b.length * 0.9)); let s = 0; for (let i = 0; i < n; i++) s += b[i]; return s / n; };
