/** Renderer, scene, the order of a frame, render targets, dynamic resolution. Knows nothing about game rules. What the light does is in light/, what the lens does in post.ts. */
import * as THREE from 'three';
import { askable } from '../boot/driver.ts';
import { GLOBE } from '../config.ts';
import { LOOK, past } from '../descent.ts';
import { realHeight } from '../fall.ts';
import type { Quality, QualityTier } from '../types.ts';
import { AMBIENT_INTENSITY, ENV_UNIFORMS, GROUND_AMBIENT, makeFog, makeLights, shareLight, SKY_AMBIENT, SUN_COLOR, SUN_DIR, SUN_INTENSITY } from './env.ts';
import { Builder, encodeOutput, LIGHT, light, type LightPreset, Mirrors, onLight, PRESETS, setLight, setPlanet, shaded, Shadows, town, TownLight, type Work } from './light/index.ts';
import type { FrameCtx, RenderModule } from './module.ts';
import { DEPTH_UNIFORMS, LAYER_FX, LAYER_MIRROR } from './passes.ts';
import { PostChain, type PostState } from './post.ts';
import { CardClock, display, isMobile, PIPELINE, type PipelineSpec, ResolutionGovernor, TIERS } from './quality.ts';
import { sendTextures, shareUniforms } from './share.ts';
import { SIGHT } from './sight.ts';
import { Snap } from './snap.ts';

/** Modules (by the name of their object) the town consists of: they darken its streets and stand in its mirrors. */
const SOLID = new Set(['land', 'buildings', 'terrain', 'ground', 'structures', 'stand-in']), MIRRORED = new Set([...SOLID, 'sky', 'water']);
/** Ten bits per channel, written with rudEncode(). (three has no name of its own for this format and takes the one of WebGL.) */
const TEN = { format: THREE.RGBAFormat, type: 'UNSIGNED_INT_2_10_10_10_REV' as unknown as THREE.TextureDataType, internalFormat: 'RGB10_A2' as const, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
const HALF = { format: THREE.RGBAFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false } as const;
const sceneTarget = (w: number, h: number, samples: number): THREE.WebGLRenderTarget => { const d = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); d.minFilter = d.magFilter = THREE.NearestFilter; return new THREE.WebGLRenderTarget(w, h, { ...TEN, samples, depthTexture: d }); };
const fxTarget = (w: number, h: number): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(w, h, { ...HALF, depthBuffer: false });
type Ahead = (r: THREE.WebGLRenderer, c: THREE.Camera) => void;
const drop = (t: THREE.WebGLRenderTarget | null | undefined): void => { t?.depthTexture?.dispose(); t?.dispose(); };

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 1, 30000);
  /** Sun and sky for three's own materials. */
  readonly sun: THREE.DirectionalLight; readonly hemi: THREE.HemisphereLight;
  readonly build: Builder; readonly chain: PostChain; readonly shadows: Shadows; /** Copies of the finished picture. */ readonly snap: Snap; town!: TownLight; mirrors!: Mirrors;
  readonly governor = new ResolutionGovernor(17); private readonly clock: CardClock;
  quality: Quality; spec: PipelineSpec;
  /** Draw statistics of the last frame. */
  readonly stats = { calls: 0, triangles: 0, scale: 1, w: 0, h: 0 }; /** ms of the page the last picture needed to be told to the card. */ took = 0; /** The smallest share of the resolution so far. */ lowest = 1;
  /** Set when lots of geometry moved this frame, to force a shadow refresh. */
  shadowDirty = true;
  /** Something is being loaded or compiled behind the picture: slow frames say nothing about the graphics card now, the picture keeps its size. */
  hold = false;
  /** Finish light volume and reflections within the frame that needs them, however long it takes. For test pages and stills. */
  eager = typeof location !== 'undefined' && location.pathname.startsWith('/dev/');
  /** The driver compiles on the side and says when it is done. False in Firefox: there it does one thing after the other. */
  readonly askable: boolean;
  onLost: (() => void) | null = null; onRestored: (() => void) | null = null;

  private modules: RenderModule[] = []; private lamps: { light: THREE.Light; of: THREE.Object3D }[] = [];
  private hdr!: THREE.WebGLRenderTarget; private fx!: THREE.WebGLRenderTarget; private shot: THREE.WebGLRenderTarget | null = null; private small: { hdr: THREE.WebGLRenderTarget; fx: THREE.WebGLRenderTarget; samples: number } | null = null;
  private cssW = 960; private cssH = 540; private dpr = 1; private fixed: { w: number; h: number } | null = null;
  private relit = true; private before: { p: LightPreset; sun: THREE.Vector3 } | null = null; private readonly lastSun = new THREE.Vector3();
  private readonly solids: THREE.Mesh[] = []; /** Lists that are written for the camera of a pass, before it begins (object.userData.ahead). */ private readonly ahead: Ahead[] = []; private readonly near = { at: new THREE.Vector3(), r: 0, alone: false }; private readonly far = { at: new THREE.Vector3(), r: 0 }; private readonly fwd = new THREE.Vector3(); private readonly ship = new THREE.Vector3(); private readonly spot = new THREE.Vector3(); private readonly spotAt = new THREE.Vector3(1e9, 0, 0);
  /** Frames since the light last changed. */ private steady = 0; private fallen = 0; private sinceTown = 1e9; private sinceSpot = 1e9; private turn = 0; private shown = 0; private programs = -1;

  constructor(readonly canvas: HTMLCanvasElement, tier: QualityTier) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    const r = this.renderer; this.askable = askable(r.getContext() as WebGL2RenderingContext); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false; r.autoClear = r.autoClearStencil = false; r.capabilities.getMaxAnisotropy(); /* three remembers it. Asked for the first time when the driver is busy with our programs, the page would wait for all of them */
    // Metal and Direct3D take a flat value from the first corner of a triangle, WebGL from the last. Left alone, the browser makes up for it at every single draw call: with a new
    // index buffer each time on Apple's cards (Safari ran out of memory over it), with a geometry shader behind every program on Windows. Ours are the same at all three corners.
    const flat = r.getContext().getExtension('WEBGL_provoking_vertex') as { FIRST_VERTEX_CONVENTION_WEBGL: number; provokingVertexWEBGL(k: number): void } | null; flat?.provokingVertexWEBGL(flat.FIRST_VERTEX_CONVENTION_WEBGL);
    r.debug.checkShaderErrors = import.meta.env.DEV; r.shadowMap.enabled = true; r.shadowMap.autoUpdate = false; // three's own shadow pass never runs; `enabled` still switches ours
    r.extensions.get('EXT_color_buffer_float'); r.extensions.get('EXT_color_buffer_half_float'); r.extensions.get('OES_texture_float_linear');
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onLost?.(); });
    canvas.addEventListener('webglcontextrestored', () => this.onRestored?.());

    this.scene.fog = makeFog(); this.scene.matrixWorldAutoUpdate = false;
    const { sun, hemi } = makeLights(); this.sun = sun; this.hemi = hemi; for (const l of [sun, hemi]) { l.layers.enable(LAYER_FX); l.layers.enable(LAYER_MIRROR); }
    this.scene.add(sun, sun.target, hemi, this.camera);
    this.clock = new CardClock(r.getContext() as WebGL2RenderingContext); this.snap = new Snap(r); this.build = new Builder(r); this.build.impatient = this.eager; this.shadows = new Shadows(r, this.build); this.chain = new PostChain(r, this.build); this.quality = TIERS[tier]; this.spec = PIPELINE[tier];
    onLight.push(() => { this.relit = true; }); this.applyTier();
  }

  get post(): PostState { return this.chain.state; }

  /**
   * Lights move from the module to the scene, and into every layer: shaders are compiled for an exact number of lights, so each pass and
   * each world must see the same ones, or the driver gets to build everything a second time, in the middle of a crash.
   */
  add(m: RenderModule): void {
    this.modules.push(m); shareLight(m.object); this.scene.add(m.object); const own: THREE.Light[] = []; m.object.traverse((o) => { if ((o as THREE.Light).isLight) own.push(o as THREE.Light); this.encode(o); });
    for (const l of own) { l.layers.enable(LAYER_FX); l.layers.enable(LAYER_MIRROR); this.scene.add(l); this.lamps.push({ light: l, of: m.object }); }
  }
  private encode(o: THREE.Object3D): void { const m = (o as THREE.Mesh).material; if (!m || !(o.layers.mask & 1)) return; if (Array.isArray(m)) m.forEach(encodeOutput); else encodeOutput(m); }

  /** Someone else's sun (the Moon has its own); null = back to the light there was. Never changes the number of lights, so no shader recompiles. */
  relight(s: { dir: THREE.Vector3; color: THREE.Color; intensity: number; sky: THREE.Color; ground: THREE.Color; ambient: number; glow?: THREE.Color } | null): void {
    if (!s) { if (this.before) { const b = this.before; this.before = null; setLight(b.p, b.sun); } return; }
    if (!this.before) { this.before = { p: light.now, sun: SUN_DIR.clone() }; this.lastSun.set(9, 9, 9); }
    const c = s.color, k = s.intensity, now = light.now.sun; if (this.lastSun.distanceToSquared(s.dir) < 1e-6 && Math.abs(now[0] - c.r * k) < 0.02) return; this.lastSun.copy(s.dir);
    const g = s.glow, h: [number, number, number] = g ? [g.r, g.g, g.b] : [0, 0, 0]; setLight({ ...PRESETS.moon, sun: [c.r * k, c.g * k, c.b * k], horizon: h, under: h }, s.dir);
  }

  setTier(t: QualityTier): void {
    if (this.quality.tier === t) return;
    this.quality = TIERS[t]; this.spec = PIPELINE[t]; this.applyTier();
    for (const m of this.modules) m.setQuality?.(this.quality);
  }

  private applyTier(): void {
    const { quality: q, spec, renderer: r } = this; this.shadows.configure(q.shadow);
    if (this.mirrors?.size !== spec.mirror) { this.mirrors?.dispose(); this.mirrors = new Mirrors(r, spec.mirror); this.mirrors.shoot = (eye) => this.shoot(eye); drop(this.shot); this.shot = null; }
    if (this.town?.size !== spec.town) { this.town?.dispose(); this.town = new TownLight(r, this.shadows, spec.town); }
    this.relit = true; this.governor.reset(q.tier === 'low' && !isMobile() ? 24 : 17); this.chain.configure(q, spec); this.shadowDirty = true; this.allocate();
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
    const iw = Math.max(2, Math.round(w * scale)), ih = Math.max(2, Math.round(h * scale)), fw = Math.max(1, Math.round(iw * spec.fxScale)), fh = Math.max(1, Math.round(ih * spec.fxScale)); if (spec.direct) { w = iw; h = ih; }
    r.setPixelRatio(1); if (this.canvas.width !== w || this.canvas.height !== h) r.setSize(w, h, false);
    drop(this.hdr); drop(this.fx); this.hdr = sceneTarget(iw, ih, spec.msaa); this.fx = fxTarget(fw, fh);
    DEPTH_UNIFORMS.uFxSize.value.set(fw, fh); DEPTH_UNIFORMS.uSceneDepth.value = this.hdr.depthTexture;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.chain.resize(iw, ih, w, h); { const M = this.chain.mats; this.chain.ask(M.small, M.final, M[this.chain.last], this.mirrors.material); }
    Object.assign(this.stats, { scale, w: iw, h: ih }); if (!this.fixed && scale < this.lowest) this.lowest = scale; SIGHT.rows = ih;
  }

  /** Call at the beginning of every picture with the time since the last one, and what of it our own code took. Only a run is judged (`playing`). */
  adapt(frameMs: number, ownMs: number, playing = true, /** ms it should have been (boot/pacer.ts). */ goalMs = 0): void {
    display.playing = true; this.clock.glance(); if (!playing) return; if (this.hold) { this.governor.pause(); return; } if (this.fixed) return; if (this.governor.sample(frameMs, ownMs, this.clock.take(), goalMs)) this.allocate();
  }

  /** Who throws a shadow, what the town is made of, what mirrors may see; and materials nobody has introduced get their encoding. Once per frame. */
  private collect(hidden = false): void {
    const C = this.shadows.casters, S = this.solids, ship = this.shadows.ship; C.length = S.length = ship.length = this.ahead.length = 0;
    for (const o of this.scene.children) { const n = o.name, keep = o.visible; if (hidden && SOLID.has(n)) o.visible = true; const first = C.length; if (o.visible) this.walk(o, SOLID.has(n), (o.userData.mirror as boolean | undefined) ?? MIRRORED.has(n)); o.visible = keep; if (n === 'ship') for (let i = first; i < C.length; i++) ship.push(C[i]); }
  }
  private walk(o: THREE.Object3D, solid: boolean, mirrored: boolean): void {
    if (o.userData.ahead) this.ahead.push(o.userData.ahead as Ahead); if (o.userData.mirror === false) mirrored = false; const m = o as THREE.Mesh; if (m.isMesh && o.layers.mask & 1) { this.encode(o); if (m.castShadow) this.shadows.casters.push(m); if (solid && o.userData.solid !== false && !(m.material as THREE.Material).transparent && o.name !== 'sky') this.solids.push(m); if (mirrored) o.layers.enable(LAYER_MIRROR); else o.layers.disable(LAYER_MIRROR); }
    for (const c of o.children) if (c.visible) this.walk(c, solid, mirrored);
  }

  /** Where the two shadow maps go: crisp around what the picture is about, wide around that; high up the wide one holds the whole town; in orbit there is only the ship. */
  private boxes(f: FrameCtx): void {
    const { near, far, fwd, ship, camera } = this, c = camera.position, a = f.sim.rocket.pos, b = f.sim.rocket.prev; ship.set(b[0] + (a[0] - b[0]) * f.alpha, b[1] + (a[1] - b[1]) * f.alpha, b[2] + (a[2] - b[2]) * f.alpha);
    near.alone = false; const toShip = c.distanceTo(ship); if (!this.renderer.shadowMap.enabled) { near.r = far.r = 0; return; }
    if (f.sim.world !== 'city') { near.at.copy(ship); near.r = Math.min(Math.max(20, toShip * 0.55), 60); far.r = 0; if (f.sim.world === 'moon') { far.at.copy(ship); far.r = 380; } return; }
    const d = Math.max(4, c.distanceTo(f.focus)), up = THREE.MathUtils.smoothstep(c.y, 20, 130), low = Math.min(d, 160); camera.getWorldDirection(fwd);
    if (c.y > 130 && toShip < 130 && ship.y > 90) { near.at.copy(ship); near.r = 20; near.alone = !shaded(f.sim.layout.structures, ship, near.r); } else { near.r = Math.min(280, Math.max(24, 0.35 * THREE.MathUtils.lerp(low, d, up) + 14)); near.at.copy(c).addScaledVector(fwd, THREE.MathUtils.lerp(near.r * 0.8, d, up)); near.at.y = Math.max(0, Math.min(near.at.y, 60)); }
    far.r = Math.min(960, Math.max(150, near.r * 4, c.y * 1.25 + 160)); if (far.r > 700) far.at.set(town.x, 20, town.z); else { far.at.copy(c).addScaledVector(fwd, THREE.MathUtils.lerp(far.r * 0.6, d, up)); far.at.y = 20; }
  }

  /** Shadows every frame; light volume and reflections a small piece at a time. */
  private lighting(f: FrameCtx): void {
    const { shadows, mirrors, town: T, spec } = this, city = f.sim.world === 'city', dt = f.realDt, passing = LIGHT.uPlanet.value.x > 0 || !this.solids.length; // the hour of the globe on its way to that of the town, or no town in the picture yet: nothing to be worked out for its streets
    this.steady++; if (this.relit) { this.relit = false; this.steady = 0; this.sun.color.copy(SUN_COLOR); this.sun.intensity = SUN_INTENSITY; this.hemi.color.copy(SKY_AMBIENT); this.hemi.groundColor.copy(GROUND_AMBIENT); this.hemi.intensity = AMBIENT_INTENSITY; this.sun.position.copy(SUN_DIR).multiplyScalar(1000); mirrors.renewSky(); this.spotAt.x = 1e9; }
    if (city && !passing && (this.steady > 2 || this.eager) && !T.busy && T.stale) T.renew();
    this.boxes(f); shadows.patient = !this.eager; const { strain } = this.governor; shadows.update(this.near, this.far, spec.shadowNear + strain, spec.shadowFar * (1 + strain / 2), this.shadowDirty);
    // Fallen towers let the light in, but nobody counts the seconds until they do.
    this.sinceTown += dt; this.sinceSpot += dt; if (this.shadowDirty) this.fallen = Math.max(this.fallen, 0.001); this.shadowDirty = false; if (this.fallen > 0 && (this.fallen += dt) > 0.5 && this.sinceTown > 2) { this.fallen = 0; this.sinceTown = 0; if (city) { T.renew(); this.spotAt.x = 1e9; } }
    const c = this.camera.position; if (city && c.y < 90) { const d = c.distanceTo(f.focus), s = this.spot.copy(c).lerp(f.focus, Math.min(0.5, 9 / Math.max(d, 1))); s.y = Math.max(2.2, Math.min(s.y, 40)); if (s.distanceToSquared(this.spotAt) > 36 && this.sinceSpot > 0.7 + strain) { this.spotAt.copy(s); this.sinceSpot = 0; mirrors.renewStreet(s); } } else { mirrors.noStreet(); this.spotAt.x = 1e9; }
    if (this.eager) { if (city && !passing) while (T.step()); while (mirrors.step()); } else if (this.turn++ & 1 || !city || passing || !T.step()) mirrors.step();
  }
  /** Finish everything the light has to work out for a place, a small piece per next(). Call it when all modules have loaded it and before anybody sees it. */
  *settle(): Generator<void, void, void> { this.scene.updateMatrixWorld(); this.collect(true); this.town.solids = this.solids; this.town.renew(); while (this.town.step()) { yield; this.collect(true); } while (this.mirrors.step()) yield; }

  /** One face of the street for the mirrors, in the formats of the real picture. */
  private shoot(eye: THREE.PerspectiveCamera): THREE.Texture {
    const r = this.renderer, n = this.spec.mirror * 2, was = r.getRenderTarget(); this.shot ??= sceneTarget(n, n, this.spec.msaa); eye.layers.set(LAYER_MIRROR); r.setRenderTarget(this.shot); r.setClearColor(0, 1); r.autoClear = r.autoClearDepth = true; LIGHT.uPlanet.value.w = 1; r.render(this.scene, eye); LIGHT.uPlanet.value.w = 0; r.autoClear = false; r.setRenderTarget(was); return this.shot.texture;
  }

  /** Render everything. Modules must have been updated already. */
  render(f: FrameCtx, target: THREE.WebGLRenderTarget | null = null): void {
    const { renderer: r, scene, camera } = this, from = performance.now(); r.info.reset(); ENV_UNIFORMS.uTime.value = f.time; SIGHT.whole = this.eager;
    camera.updateMatrixWorld(); DEPTH_UNIFORMS.uNearFar.value.set(camera.near, camera.far); for (const l of this.lamps) if (!l.of.visible) l.light.intensity = 0;
    { const s = f.sim, up = s.world === 'orbit', h = up ? Math.max(200, camera.position.y) * GLOBE.REAL : s.world === 'city' ? realHeight(s) : 0, k = 1 / (1 + h / (GLOBE.R * GLOBE.REAL)); setPlanet(Math.sqrt(1 - k * k), up ? 1 : h ? 1 - past(h, LOOK.light) : 0); }
    scene.updateMatrixWorld(); this.collect(); this.town.solids = this.solids; { const n = r.info.programs?.length ?? 0; if (!(this.shown++ & (n === this.programs ? 127 : 7))) { this.programs = n; shareUniforms(r, scene, Object.values(this.chain.mats)); } } sendTextures(r); this.lighting(f);
    sendTextures(r); r.autoClear = true; r.autoClearDepth = true; camera.layers.set(0); r.setRenderTarget(this.hdr); r.setClearColor(0, 1); for (const make of this.ahead) make(r, camera); r.render(scene, camera);
    r.autoClearDepth = false; camera.layers.set(LAYER_FX); r.setRenderTarget(this.fx); r.setClearColor(0, 0); r.render(scene, camera); camera.layers.set(0); r.autoClear = false;
    this.stats.calls = r.info.render.calls; this.stats.triangles = r.info.render.triangles;
    this.chain.render(this.hdr, this.hdr.depthTexture!, this.fx, camera, f.realDt, target); if (!target && !this.eager) this.clock.end(); this.took = performance.now() - from;
  }

  /**
   * The programs of light and lens: handed to the driver together, which builds them side by side, then drawn once, one at a time. The home screen needs four of them and gets them first (allocate() has asked for them).
   * Every first draw is a hitch in somebody's first flight, so two stay out of it: the lens of the films comes with the cut a film begins with, and `exact` is of no use while the picture has to be enlarged anyway. For the list in src/boot/warm.ts.
   */
  *warm(): Work {
    const { mats: M, last } = this.chain; this.chain.ask(...Object.values(M), this.town.material); yield;
    for (const m of [...Object.values(M), this.town.material]) if (m !== M.lens && (m !== M.exact || last === 'exact')) yield* this.chain.first(m);
  }
  /** The same for the shadows of a module: call it after its load(), before it is seen. Whoever is not ready in time has no shadow for a moment, but nobody waits. */
  *prime(o: THREE.Object3D): Work { const list: THREE.Mesh[] = []; o.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh && m.castShadow && x.layers.mask & 1) list.push(m); }); yield* this.shadows.prime(list); }
  /** Targets of 4 x 4 pixels in exactly the formats of the real ones: draw something into them and the driver has built its pipeline. */
  get twins(): { hdr: THREE.WebGLRenderTarget; fx: THREE.WebGLRenderTarget } { if (this.small?.samples !== this.spec.msaa) { drop(this.small?.hdr); drop(this.small?.fx); this.small = { hdr: sceneTarget(4, 4, this.spec.msaa), fx: fxTarget(4, 4), samples: this.spec.msaa }; } return this.small!; }
}
