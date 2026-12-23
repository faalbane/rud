/** Renderer, scene, shadow rig, render targets, dynamic resolution. Knows nothing about game rules; src/boot/warm.ts gets the driver ready for it. */
import * as THREE from 'three';
import type { Quality, QualityTier } from '../types.ts';
import { AMBIENT_INTENSITY, ENV_UNIFORMS, GROUND_AMBIENT, makeFog, makeLights, shareLight, SKY_AMBIENT, SUN_COLOR, SUN_DIR, SUN_INTENSITY } from './env.ts';
import { LIGHT, onLight, SkyCube } from './light/index.ts';
import type { FrameCtx, RenderModule } from './module.ts';
import { DEPTH_UNIFORMS, LAYER_FX } from './passes.ts';
import { PostChain, type PostState } from './post.ts';
import { isMobile, PIPELINE, type PipelineSpec, ResolutionGovernor, TIERS } from './quality.ts';

/** Half-extents (m) the shadow box may take; discrete so texels never crawl while the camera breathes. */
const SHADOW_SIZES = [85, 130, 200, 310, 480, 720];

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 1, 30000);
  readonly sun: THREE.DirectionalLight; readonly hemi: THREE.HemisphereLight;
  readonly chain: PostChain;
  readonly governor = new ResolutionGovernor(17);
  quality: Quality; spec: PipelineSpec;
  /** Draw statistics of the last frame. */
  readonly stats = { calls: 0, triangles: 0, scale: 1, w: 0, h: 0 };
  /** Set when lots of geometry moved this frame, to force a shadow refresh. */
  shadowDirty = true;
  onLost: (() => void) | null = null; onRestored: (() => void) | null = null;

  private modules: RenderModule[] = []; private lamps: { light: THREE.Light; of: THREE.Object3D }[] = [];
  private hdr!: THREE.WebGLRenderTarget; private fx!: THREE.WebGLRenderTarget;
  private cssW = 960; private cssH = 540; private dpr = 1; private fixed: { w: number; h: number } | null = null;
  private frame = 0; private shadowLevel = 2; private shadowAt = new THREE.Vector3(1e9, 0, 0);
  private light = { x: new THREE.Vector3(), y: new THREE.Vector3(), z: SUN_DIR.clone() }; private tmp = new THREE.Vector3();
  /** The sky as mirrors see it. */
  private readonly cube: SkyCube; private relit = true;

  constructor(readonly canvas: HTMLCanvasElement, tier: QualityTier) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    const r = this.renderer; r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false; r.autoClear = false;
    r.debug.checkShaderErrors = import.meta.env.DEV;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    r.extensions.get('EXT_color_buffer_float'); r.extensions.get('EXT_color_buffer_half_float'); r.extensions.get('OES_texture_float_linear');
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onLost?.(); });
    canvas.addEventListener('webglcontextrestored', () => this.onRestored?.());

    this.scene.fog = makeFog(); this.scene.matrixWorldAutoUpdate = false;
    const { sun, hemi } = makeLights(); this.sun = sun; this.hemi = hemi; sun.layers.enable(LAYER_FX); hemi.layers.enable(LAYER_FX);
    this.scene.add(sun, sun.target, hemi, this.camera);
    this.aim(SUN_DIR); this.cube = new SkyCube(r); onLight.push(() => { this.relit = true; });
    this.chain = new PostChain(r);
    this.quality = TIERS[tier]; this.spec = PIPELINE[tier];
    this.applyTier();
  }

  get post(): PostState { return this.chain.state; }

  /**
   * Lights move from the module to the scene, and into every layer: shaders are compiled for an exact number of lights, so each pass and
   * each world must see the same ones, or the driver gets to build everything a second time, in the middle of a crash.
   */
  add(m: RenderModule): void {
    this.modules.push(m); shareLight(m.object); this.scene.add(m.object); const own: THREE.Light[] = []; m.object.traverse((o) => { if ((o as THREE.Light).isLight) own.push(o as THREE.Light); });
    for (const light of own) { light.layers.enable(LAYER_FX); this.scene.add(light); this.lamps.push({ light, of: m.object }); }
  }

  /** Axes of the shadow box for a sun in this direction. */
  private aim(d: THREE.Vector3): void { const L = this.light; L.z.copy(d); L.x.crossVectors(this.tmp.set(0, 1, 0), L.z).normalize(); L.y.crossVectors(L.z, L.x); this.shadowDirty = true; }
  /** Someone else's sun (the Moon has its own); null = back to dusk over the city. Never changes the number of lights, so no shader recompiles. */
  relight(s: { dir: THREE.Vector3; color: THREE.Color; intensity: number; sky: THREE.Color; ground: THREE.Color; ambient: number } | null): void {
    const { sun, hemi } = this, dir = s ? s.dir : SUN_DIR; if (this.light.z.distanceToSquared(dir) > 1e-7) this.aim(dir);
    sun.color.copy(s ? s.color : SUN_COLOR); sun.intensity = s ? s.intensity : SUN_INTENSITY; hemi.color.copy(s ? s.sky : SKY_AMBIENT); hemi.groundColor.copy(s ? s.ground : GROUND_AMBIENT); hemi.intensity = s ? s.ambient : AMBIENT_INTENSITY;
  }

  setTier(t: QualityTier): void {
    if (this.quality.tier === t) return;
    this.quality = TIERS[t]; this.spec = PIPELINE[t]; this.applyTier();
    for (const m of this.modules) m.setQuality?.(this.quality);
  }

  private applyTier(): void {
    const { sun, quality: q } = this;
    sun.castShadow = q.shadow > 0;
    if (q.shadow && sun.shadow.mapSize.x !== q.shadow) { sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.mapSize.set(q.shadow, q.shadow); }
    sun.shadow.radius = q.tier === 'low' ? 1.2 : 2.2;
    this.governor.reset(q.tier === 'low' ? 24 : 17);
    this.chain.configure(q, this.spec); this.shadowDirty = true; this.allocate();
  }

  setSize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = Math.max(1, cssW); this.cssH = Math.max(1, cssH); this.dpr = dpr; if (!this.fixed) { this.governor.pause(); this.allocate(); }
  }
  /** Exact output size for video export (no dynamic resolution); null returns to the window size. */
  setFixed(size: { w: number; h: number } | null): void { this.fixed = size; this.governor.pause(); this.allocate(); }

  private allocate(): void {
    const { quality: q, spec, renderer: r } = this;
    let w: number, h: number, scale = 1;
    if (this.fixed) { w = this.fixed.w; h = this.fixed.h; } else {
      // The canvas gets the display's own pixels, the scene as many as the card can shade; what is in between is up to the last lens.
      const fit = (mp: number) => Math.sqrt((mp * 1e6) / (this.cssW * this.cssH)), out = Math.min(this.dpr, isMobile() ? 2 : 3, fit(spec.output)), px = Math.min(out, q.maxPixelRatio, fit(spec.megapixels));
      // Never less than one shaded pixel per CSS pixel, unless not even the full picture has that many.
      this.governor.limit(px > 1 ? Math.max(0.7, 1 / px) : 0.8);
      w = Math.round(this.cssW * out); h = Math.round(this.cssH * out); scale = (px / out) * this.governor.scale;
    }
    r.setPixelRatio(1); r.setSize(w, h, false);
    const iw = Math.max(2, Math.round(w * scale)), ih = Math.max(2, Math.round(h * scale));
    this.hdr?.depthTexture?.dispose(); this.hdr?.dispose(); this.fx?.dispose();
    const depth = new THREE.DepthTexture(iw, ih, THREE.UnsignedIntType); depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.hdr = new THREE.WebGLRenderTarget(iw, ih, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, samples: spec.msaa, depthTexture: depth, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    const fw = Math.max(1, Math.round(iw * spec.fxScale)), fh = Math.max(1, Math.round(ih * spec.fxScale));
    this.fx = new THREE.WebGLRenderTarget(fw, fh, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    DEPTH_UNIFORMS.uFxSize.value.set(fw, fh); DEPTH_UNIFORMS.uSceneDepth.value = depth;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.chain.resize(iw, ih, w, h);
    Object.assign(this.stats, { scale, w: iw, h: ih });
  }

  /** Call with raw frame intervals while playing, and the share of them our own code took. */
  adapt(frameMs: number, ownMs: number): void { if (!this.fixed && this.governor.sample(frameMs, ownMs)) this.allocate(); }

  /** Three would make this map itself, but only in the middle of the first frame: too late for the materials that read it through LIGHT. */
  private shadowTarget(S: number): void {
    const s = this.sun.shadow; if (!s.map) { const d = new THREE.DepthTexture(S, S, THREE.UnsignedIntType); d.format = THREE.DepthFormat; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; s.map = new THREE.WebGLRenderTarget(S, S, { depthTexture: d }); }
    LIGHT.tShadow.value = s.map.depthTexture;
  }

  /** One shadow box around what the camera looks at, snapped to texels in light space. */
  private fitShadow(f: FrameCtx): void {
    const { sun, light } = this, S = this.quality.shadow; if (!S) { LIGHT.uShadowP.value.w = 0; return; }
    const dist = f.camera.position.distanceTo(f.focus), want = dist * 0.62 + 45;
    let lv = SHADOW_SIZES.findIndex((s) => s >= want); if (lv < 0) lv = SHADOW_SIZES.length - 1;
    if (lv > this.shadowLevel || (lv < this.shadowLevel && want < SHADOW_SIZES[lv] * 0.9)) { this.shadowLevel = lv; this.shadowDirty = true; }
    const r = SHADOW_SIZES[this.shadowLevel], texel = (2 * r) / S, step = texel * Math.max(1, Math.round((r * 0.12) / texel));
    // Lean the box towards the area in front of the camera, but never lose the city once it is large.
    const c = this.tmp.copy(f.focus); if (r >= 480) c.set(c.x * 0.25, 20, THREE.MathUtils.clamp(c.z, -120, 120));
    const lx = Math.round(c.dot(light.x) / step) * step, ly = Math.round(c.dot(light.y) / step) * step, lz = c.dot(light.z);
    if (Math.abs(lx - this.shadowAt.x) > 1e-3 || Math.abs(ly - this.shadowAt.y) > 1e-3) this.shadowDirty = true;
    if (!this.shadowDirty && this.frame % this.spec.shadowEvery !== 0) return;
    this.shadowAt.set(lx, ly, lz); this.shadowDirty = false;
    const T = 1700; // how far up-sun casters may stand: the sun is 9 degrees high, so a 237 m tower throws 1.5 km
    sun.target.position.set(0, 0, 0).addScaledVector(light.x, lx).addScaledVector(light.y, ly).addScaledVector(light.z, lz);
    sun.position.copy(sun.target.position).addScaledVector(light.z, T);
    const cam = sun.shadow.camera; cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 1; cam.far = T + r * 1.3 + 260; cam.updateProjectionMatrix();
    sun.shadow.bias = -0.35 / (cam.far - cam.near) - (texel * 0.4) / (cam.far - cam.near); sun.shadow.normalBias = Math.min(1.2, texel * 1.7 + 0.03);
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); this.shadowTarget(S);
    sun.shadow.updateMatrices(sun); LIGHT.uShadowM.value.copy(sun.shadow.matrix); LIGHT.uShadowP.value.set(1 / S, sun.shadow.normalBias, -sun.shadow.bias, 1);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Render everything. Modules must have been updated already. */
  render(f: FrameCtx, target: THREE.WebGLRenderTarget | null = null): void {
    const { renderer: r, scene, camera } = this;
    r.info.reset(); ENV_UNIFORMS.uTime.value = f.time;
    if (this.relit) { this.relit = false; this.relight(null); this.cube.draw(); }
    camera.updateMatrixWorld(); DEPTH_UNIFORMS.uNearFar.value.set(camera.near, camera.far);
    for (const l of this.lamps) if (!l.of.visible) l.light.intensity = 0;
    this.fitShadow(f); scene.updateMatrixWorld();
    camera.layers.set(0);
    r.setRenderTarget(this.hdr); r.setClearColor(0, 1); r.clear(true, true, false); r.render(scene, camera);
    camera.layers.set(LAYER_FX);
    r.setRenderTarget(this.fx); r.setClearColor(0, 0); r.clear(true, false, false); r.render(scene, camera);
    camera.layers.set(0);
    this.stats.calls = r.info.render.calls; this.stats.triangles = r.info.render.triangles;
    this.chain.render(this.hdr, this.hdr.depthTexture!, this.fx, camera, f.realDt, target);
    this.frame++;
  }

  /** Every program of the post chain, whether this frame needs it or not. */
  get lenses(): THREE.Material[] { return Object.values((this.chain as unknown as { mats?: Record<string, THREE.Material> }).mats ?? {}); }
}
