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
  msaa: number;
  /** FX buffer size relative to the scene buffer. */
  fxScale: number;
  /** Draw the crisp shadow map every N frames, the wide one every M. */
  shadowNear: number; shadowFar: number;
  /** Edge of the reflection cubes, and of the map of the town's far shadows. */
  mirror: number; town: number;
}
export const PIPELINE: Record<QualityTier, PipelineSpec> = {
  low:    { megapixels: 1.25, output: 5.2, msaa: 0, fxScale: 0.5, shadowNear: 2, shadowFar: 8, mirror: 64,  town: 512 },
  medium: { megapixels: 1.75, output: 5.2, msaa: 4, fxScale: 0.5, shadowNear: 1, shadowFar: 4, mirror: 128, town: 768 },
  high:   { megapixels: 3.4,  output: 8.3, msaa: 4, fxScale: 0.5, shadowNear: 1, shadowFar: 3, mirror: 128, town: 1024 },
  ultra:  { megapixels: 8.3,  output: 8.3, msaa: 4, fxScale: 1,   shadowNear: 1, shadowFar: 2, mirror: 256, town: 1024 },
};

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

/** One-shot classification at boot on a throwaway context, so it never perturbs three's state cache. */
export function detectTier(): QualityTier {
  const mobile = isMobile();
  let tier: QualityTier = mobile ? 'low' : 'medium';
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
    if (!gl) return 'low';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const byName = tierFromName(name, mobile);
    if (byName) tier = byName; // a known card is as fast as it is: a stopwatch started while the page is still loading only ever gets that wrong
    else { const ms = probe(gl); tier = ms < 0.35 ? 'high' : ms < 3.5 ? 'medium' : 'low'; }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* keep the hint-based guess */ }
  const mem = (navigator as { deviceMemory?: number }).deviceMemory;
  if (mem !== undefined && mem <= 3) tier = 'low';
  return tier;
}

/** Frames judged together, and what may pass between two verdicts without being looked at (new buffers take a moment). */
const WINDOW = 40, SETTLE = 12;
/**
 * Dynamic resolution. Judges the median of whole windows of frames, so a hitch (a shader, a garbage collection, a house being built) counts
 * for nothing, and a slow processor does not either. It goes down in small steps to a floor that still looks sharp, and only for as long as
 * that buys time: if the smallest picture takes as long as the full one, the card was never the problem (a 30 Hz battery saver, say) and all
 * the pixels come back for good.
 */
export class ResolutionGovernor {
  /** Share of the full resolution per axis. */
  scale = 1;
  /** The card is too slow even for the smallest picture: the game does without some effects from the next run on. */
  overloaded = false;
  private floor = 0.8; private ms: number[] = []; private cpu: number[] = []; private skip = 0; private bad = 0; private good = 0; private late = 0; private done = false;
  /** Median at full size when the trouble began. */
  private full = 0;
  /** Good windows it takes to try one step up; doubles whenever that turned out to be a mistake. */
  private patience = 10; private raised = 99;
  constructor(private budgetMs: number) {}
  reset(budgetMs = this.budgetMs): void { this.budgetMs = budgetMs; this.scale = 1; this.overloaded = this.done = false; this.patience = 10; this.raised = 99; this.pause(); }
  /** Whatever was going on is over: begin a new window. */
  pause(): void { this.ms.length = this.cpu.length = 0; this.skip = SETTLE; this.bad = this.good = this.late = 0; }
  /** The smallest share allowed for this window. */
  limit(floor: number): void { this.floor = Math.min(1, floor); if (this.scale < this.floor) this.scale = this.floor; }
  /** Feed it raw frame intervals, and how much of each the game's own code took. Returns true when the scale changed. */
  sample(ms: number, cpu = 0): boolean {
    if (this.done || ms > 250) return false; if (this.skip > 0) { this.skip--; return false; }
    this.ms.push(ms); this.cpu.push(cpu); if (this.ms.length < WINDOW) return false;
    const took = median(this.ms), own = median(this.cpu), fine = took <= this.budgetMs * 1.18; this.ms.length = this.cpu.length = 0; this.raised++;
    if (fine || own > took * 0.7) { this.bad = this.late = 0; if (!fine || this.scale === 1 || ++this.good < this.patience) return false; this.raised = 0; return this.to(this.scale / 0.92, 1); }
    // Slow, and not our own doing. Twice in a row, or it was just a bad moment.
    this.good = 0; if (++this.bad < 2) return false; if (this.raised < 4) this.patience *= 2;
    if (this.scale === 1) this.full = took;
    if (this.scale > this.floor + 1e-3) return this.to(this.scale * Math.min(0.94, Math.max(0.84, Math.sqrt(this.budgetMs / took))), 1);
    if (took > this.full * 0.93 && this.floor < 0.95) { this.done = true; return this.to(1, 0); }
    if (took > this.budgetMs * 1.35 && ++this.late >= 3) this.overloaded = true; return false;
  }
  private to(scale: number, bad: number): boolean {
    this.scale = scale > 0.985 ? 1 : Math.max(this.floor, scale); this.bad = this.scale > this.floor + 1e-3 ? bad : 0; this.good = this.late = 0; this.skip = SETTLE; return true;
  }
}
const median = (a: readonly number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1];
