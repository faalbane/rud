/** Quality tiers, device classification and the dynamic-resolution governor. */
import type { Quality, QualityTier } from '../types.ts';

export const TIER_ORDER: readonly QualityTier[] = ['low', 'medium', 'high', 'ultra'];

export const TIERS: Record<QualityTier, Quality> = {
  low:    { tier: 'low',    maxPixelRatio: 1.5,  shadow: 1024, bloom: true, ssao: false, ssr: false, motionBlur: false, particles: 0.4,  lod: 0.6,  interiorMapping: false },
  medium: { tier: 'medium', maxPixelRatio: 1.5,  shadow: 2048, bloom: true, ssao: false, ssr: false, motionBlur: true,  particles: 0.75, lod: 0.85, interiorMapping: true },
  high:   { tier: 'high',   maxPixelRatio: 2,    shadow: 4096, bloom: true, ssao: true,  ssr: true,  motionBlur: true,  particles: 1,    lod: 1,    interiorMapping: true },
  ultra:  { tier: 'ultra',  maxPixelRatio: 2,    shadow: 4096, bloom: true, ssao: true,  ssr: true,  motionBlur: true,  particles: 1.4,  lod: 1.35, interiorMapping: true },
};

/** Engine-private knobs per tier (not interesting to the modules). */
export interface PipelineSpec {
  /** Ceiling on shaded megapixels, whatever the display claims. */
  megapixels: number;
  msaa: number;
  /** FX buffer size relative to the scene buffer. */
  fxScale: number;
  /** Refresh the shadow map every N frames when only small things move. */
  shadowEvery: number;
  godRays: boolean;
}
export const PIPELINE: Record<QualityTier, PipelineSpec> = {
  low:    { megapixels: 0.95, msaa: 0, fxScale: 0.5, shadowEvery: 4, godRays: false },
  medium: { megapixels: 1.75, msaa: 4, fxScale: 0.5, shadowEvery: 2, godRays: true },
  high:   { megapixels: 3.4,  msaa: 4, fxScale: 0.5, shadowEvery: 1, godRays: true },
  ultra:  { megapixels: 8.3,  msaa: 4, fxScale: 1,   shadowEvery: 1, godRays: true },
};

export const lowerTier = (t: QualityTier): QualityTier => TIER_ORDER[Math.max(0, TIER_ORDER.indexOf(t) - 1)];

export const isMobile = (): boolean =>
  typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 2 && matchMedia('(pointer: coarse)').matches));

/** GPU name -> tier. The marketing name is a far better predictor than any 50 ms micro-benchmark. */
function tierFromName(gpu: string, mobile: boolean): QualityTier | null {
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

/** Fill-rate probe: draws an ALU-heavy full-screen triangle a few times and returns ms per megapixel. */
function probe(gl: WebGL2RenderingContext): number {
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram()!;
  const vs = sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}');
  const fs = sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;out vec4 o;void main(){vec3 v=gl_FragCoord.xyx*.01;for(int i=0;i<40;i++){v=fract(v*1.31+dot(v,v.yzx+19.19));}o=vec4(v,1.);}');
  gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
  const S = 512, tex = gl.createTexture(), fb = gl.createFramebuffer(), px = new Uint8Array(4);
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.useProgram(p); gl.viewport(0, 0, S, S);
  const run = (n: number) => { const t = performance.now(); for (let i = 0; i < n; i++) gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
  run(1);
  let n = 2, ms = run(n);
  while (ms < 6 && n < 64) { n *= 4; ms = run(n); }
  gl.deleteFramebuffer(fb); gl.deleteTexture(tex); gl.deleteProgram(p); gl.deleteShader(vs); gl.deleteShader(fs);
  return ms / (n * S * S / 1e6);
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
    if (byName === 'low' && /swiftshader|llvmpipe|software/i.test(name)) tier = 'low';
    else {
      const ms = probe(gl);
      const bySpeed: QualityTier = ms < 0.35 ? 'high' : ms < 3.5 ? 'medium' : 'low';
      tier = byName ?? bySpeed;
      if (ms > 6) tier = 'low'; else if (ms > 1.6 && (tier === 'high' || tier === 'ultra')) tier = 'medium';
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* keep the hint-based guess */ }
  const mem = (navigator as { deviceMemory?: number }).deviceMemory;
  if (mem !== undefined && mem <= 3) tier = 'low';
  return tier;
}

/**
 * Dynamic resolution. Feed it raw frame intervals; it returns the internal render scale. Drops fast, recovers slowly. When two
 * drops in a row buy nothing, the bottleneck is not fill rate (CPU, 30 Hz battery saver), so it gives the pixels back and rests.
 */
export class ResolutionGovernor {
  static readonly STEPS = [1, 0.87, 0.75, 0.64, 0.55];
  level = 0;
  /** Set once the smallest scale still misses the budget: the game steps the tier down between runs. */
  overloaded = false;
  private ema = 16; private slow = 0; private fast = 0; private hold = 0; private before = 0; private futile = 0;
  constructor(private budgetMs: number) {}
  get scale(): number { return ResolutionGovernor.STEPS[this.level]; }
  get frameMs(): number { return this.ema; }
  reset(budgetMs = this.budgetMs): void {
    this.budgetMs = budgetMs; this.level = this.slow = this.fast = this.hold = this.before = this.futile = 0; this.ema = 16; this.overloaded = false;
  }
  /** Returns true when the scale changed. */
  sample(ms: number): boolean {
    if (ms > 250) return false; // tab switch or a GC pause, not load
    this.ema += (ms - this.ema) * 0.08;
    if (this.hold > 0) { this.hold--; return false; }
    if (ms > this.budgetMs * 1.18) { this.slow++; this.fast = 0; } else { this.slow = Math.max(0, this.slow - 0.5); this.fast++; }
    const last = ResolutionGovernor.STEPS.length - 1;
    if (this.slow > 14) {
      this.slow = this.fast = 0;
      if (this.before > 0 && this.ema > this.before * 0.94) this.futile++; else this.futile = 0;
      if (this.futile >= 2) { this.level = Math.max(0, this.level - 2); this.futile = 0; this.before = 0; this.hold = 900; return true; }
      if (this.level === last) { this.overloaded = true; this.hold = 120; return false; }
      this.before = this.ema;
      this.level = Math.min(last, this.level + (this.ema > this.budgetMs * 1.9 ? 2 : 1));
      this.hold = 24;
      return true;
    }
    if (this.fast > 420 && this.level > 0) { this.level--; this.fast = 0; this.before = 0; this.hold = 40; return true; }
    return false;
  }
}
