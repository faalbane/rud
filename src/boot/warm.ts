/**
 * Gets the graphics driver ready for things nobody has seen yet, without anybody noticing.
 *
 *   submit()  hands over every shader of some meshes, shadow casters included. Returns once they are handed over; the driver compiles
 *             them side by side on its own threads.
 *   rehearse() for work that renders on its own account (baked maps, reflections): goes through the motions, shaders are handed over,
 *             nothing is drawn. perform() draws a corner of what was rehearsed; after that the work has to start over.
 *   draw()    waits for those, uploads every texture and draws every mesh once into a 4x4 picture (and a 4x4 shadow map): the driver has
 *             built its pipelines.
 *
 * Both work in slices, and draw() starts the next one only when the graphics card has swallowed the last. All of it happens before anybody
 * flies: what is compiled in flight is a stutter, however small the slice. Only what hardly anybody gets to see (the Moon, the end of the
 * world) may have to be built with a picture on screen: in menus, one slice of a few milliseconds per frame.
 */
import * as THREE from 'three';
import type { Engine } from '../render/engine.ts';
import { LAYER_FX } from '../render/passes.ts';

export type Drawable = THREE.Mesh & { count?: number };
/** Some meshes in the scene, or something that has not been added to it yet. */
type What = THREE.Object3D | readonly Drawable[];
export type Rehearsed = { scene: THREE.Object3D; camera: THREE.Camera; target: THREE.WebGLRenderTarget | null }[];
/** idle = nothing is being drawn; live = something is; hold = the picture is standing still and waiting for us; off = not now, somebody is flying. */
export type Pace = 'idle' | 'live' | 'hold' | 'off';
/** Milliseconds of main thread per slice. */
const SLICE: Record<Pace, number> = { idle: 12, live: 3, hold: 24, off: 0 };
/** A wedged driver must not strand the player. */
const PATIENCE = 20_000;
/** What three renders into a shadow map for a material without a side of its own (WebGLShadowMap.js). */
const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide } as Record<THREE.Side, THREE.Side>;
const channel = new MessageChannel(), turns: (() => void)[] = []; channel.port1.onmessage = () => turns.shift()?.();
/** Let the browser breathe. Unlike a timer this is not slowed down in a background tab. */
export const turn = () => new Promise<void>((ok) => { turns.push(ok); channel.port2.postMessage(0); });
const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

export class Warmer {
  private pace: Pace = 'idle'; private wake: (() => void) | null = null; private began = 0; private last: Promise<unknown> = Promise.resolve();
  private depth = new Map<string, THREE.MeshDepthMaterial>();
  private small: { hdr: THREE.WebGLRenderTarget; fx: THREE.WebGLRenderTarget; shadow: THREE.DirectionalLightShadow['map'] } | null = null;
  /** off: everything is compiled and drawn when it is first seen. For screenshots, which see little and do not mind a hitch. */
  constructor(private E: Engine, private off = false) {}

  setPace(p: Pace): void { if (p === this.pace) return; this.pace = p; if (p === 'idle') this.tick(); }
  /** Something is being built between the frames right now. */
  get busy(): boolean { return this.jobs > 0 && this.pace !== 'off'; }
  /** Once per frame, after it has been drawn. */
  tick(): void { if (this.pace === 'off') return; const w = this.wake; this.wake = null; w?.(); }
  private frame(): Promise<void> { return this.pace === 'idle' ? turn() : new Promise((ok) => { this.wake = ok; }); }

  /** Ends a slice if its time is up: gives way, and waits until the card has caught up. */
  async breathe(force = false, patience = 4000): Promise<void> {
    if (!force && performance.now() - this.began < SLICE[this.pace]) return;
    const gl = this.E.renderer.getContext() as WebGL2RenderingContext, sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); await this.frame();
    if (sync) { const from = performance.now(); while (!document.hidden && !gl.isContextLost() && performance.now() - from < patience) { const s = gl.clientWaitSync(sync, 0, 0); if (s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED || s === gl.WAIT_FAILED) break; if (this.pace === 'idle') await pause(2); else await this.frame(); } gl.deleteSync(sync); }
    this.began = performance.now();
  }
  /** One thing at a time, in the order asked. */
  private queue<T>(work: () => Promise<T>): Promise<T> { this.jobs++; const run = this.last.then(() => { this.began = performance.now(); return work(); }).finally(() => { this.jobs--; }); this.last = run.catch(() => {}); return run; }
  private jobs = 0;

  submit(what: What, more: readonly THREE.Material[] = []): Promise<void> {
    if (this.off) return Promise.resolve();
    return this.queue(async () => {
      const list = [...drawables(what), ...more.map((m) => new THREE.Mesh(BLANK, m) as Drawable)];
      for (const m of list) { this.inScene(what, () => this.compile(m)); if (performance.now() - this.began > SLICE[this.pace]) { await this.frame(); this.began = performance.now(); } }
    });
  }

  draw(what: What): Promise<void> {
    if (this.off) return Promise.resolve();
    return this.queue(async () => {
      const list = drawables(what); await this.settled();
      for (const m of new Set(list.flatMap(materials))) for (const x of pictures({ ...this.driver.get(m).uniforms, ...m })) await this.upload(x);
      // Never more at a time than the card swallows in one go: the next batch would ask the driver a question, and the answer has to wait for the last one.
      for (const layer of [list.filter((m) => m.layers.isEnabled(0)), list.filter((m) => !m.layers.isEnabled(0))]) for (let i = 0; i < layer.length; ) { const batch = layer.slice(i, (i += this.pace === 'live' || this.pace === 'off' ? 1 : 8)); this.inScene(what, () => this.dab(batch)); await this.breathe(true); }
    });
  }
  /** All shaders handed over so far are finished, not just those of one mesh: asking a driver about one program while it is busy with another can hold up the page. */
  private async settled(): Promise<void> {
    const from = performance.now(), busy = () => { for (const m of this.awaited) if (this.driver.get(m).currentProgram?.isReady() !== false) this.awaited.delete(m); return this.awaited.size > 0; }; if (!this.awaited.size) return;
    while (busy() && performance.now() - from < PATIENCE) { await pause(document.hidden ? 100 : 6); if (this.pace !== 'idle') await this.frame(); this.began = performance.now(); }
    await this.breathe(true, PATIENCE); // a driver without that extension is done when it gets to the end of its queue
  }
  private awaited = new Set<THREE.Material>(); private sent = new WeakSet<THREE.Texture>();
  private get driver() { return this.E.renderer.properties as unknown as { get(m: THREE.Material): { currentProgram?: { isReady(): boolean }; uniforms?: Record<string, THREE.IUniform> } }; }
  private async upload(x: THREE.Texture): Promise<void> { if (this.sent.has(x) || !x.version) return; this.sent.add(x); this.E.renderer.initTexture(x); await this.breathe(); }
  /** Geometry, and the pictures that are here already: large deliveries that need no shader and are best made while nobody is flying. */
  haul(what: What): Promise<void> {
    if (this.off) return Promise.resolve();
    return this.queue(async () => {
      this.inScene(what, () => this.unload(drawables(what))); await this.breathe();
      for (const m of new Set(drawables(what).flatMap(materials))) {
        // Our surfaces hang their own pictures into a stock shader at compile time: hand them a stock shader and see what they add.
        const lib = (m as THREE.MeshStandardMaterial).isMeshStandardMaterial ? THREE.ShaderLib.standard : (m as THREE.MeshBasicMaterial).isMeshBasicMaterial ? THREE.ShaderLib.basic : null, s = { uniforms: {}, ...(lib && { ...lib, uniforms: { ...lib.uniforms } }) };
        if (lib) try { m.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, this.E.renderer); } catch { /* wants more than that: its pictures go up with the rest */ }
        for (const x of pictures({ ...s.uniforms, ...(m as THREE.ShaderMaterial).uniforms, ...m })) await this.upload(x);
      }
    });
  }

  /** Returns what the work wanted to render. */
  rehearse(work: () => void): Rehearsed {
    const r = this.E.renderer, seen: Rehearsed = [], render = r.render, clear = r.clear;
    r.render = (scene, camera) => { const o = scene as THREE.Object3D; seen.push({ scene: o, camera, target: r.getRenderTarget() }); if (!this.off && (o.children.length || isDrawable(o))) for (const m of r.compile(o, camera)) this.awaited.add(m as THREE.Material); }; r.clear = () => {};
    try { work(); } finally { r.render = render; r.clear = clear; } return seen;
  }
  /** Even what had nothing to show when it was rehearsed (no scorch marks yet) gets its first stroke. One corner will do, whoever rehearsed starts over anyway. */
  perform(seen: Rehearsed): Promise<void> {
    if (this.off) return Promise.resolve();
    return this.queue(async () => {
      const r = this.E.renderer; await this.settled();
      for (const { scene, camera, target } of seen) { const was = r.getRenderTarget(), blank = drawables(scene).flatMap((m) => { const g = m.geometry as THREE.InstancedBufferGeometry; return g.isInstancedBufferGeometry && g.instanceCount === 0 ? [g] : []; }); for (const g of blank) g.instanceCount = 1; if (target) { target.scissor.set(0, 0, 4, 4); target.scissorTest = true; } r.setRenderTarget(target); r.render(scene, camera); if (target) { target.scissorTest = false; target.scissor.set(0, 0, target.width, target.height); } r.setRenderTarget(was); for (const g of blank) g.instanceCount = 0; await this.breathe(true); }
    });
  }

  /** Any other piece of work that belongs between two frames. */
  run(work: () => void): Promise<void> { return this.queue(async () => { work(); await this.breathe(true); }); }

  /** Things that have not been added to the scene yet stand in it while they are being worked on, so that they are lit like the rest. */
  private inScene(what: What, work: () => void): void {
    const { scene, renderer: r, camera } = this.E, guest = isObject(what) && !what.parent ? what : null, target = r.getRenderTarget(), layers = camera.layers.mask; if (guest) { scene.add(guest); guest.updateMatrixWorld(); }
    try { work(); } finally { if (guest) scene.remove(guest); r.setRenderTarget(target); camera.layers.mask = layers; }
  }

  private compile(m: Drawable): void {
    const { renderer: r, scene, camera } = this.E; r.setRenderTarget(this.targets.hdr); camera.layers.set(0); camera.layers.enable(LAYER_FX);
    for (const x of r.compile(alias(m), camera, scene)) this.awaited.add(x as THREE.Material); if (!this.casts(m)) return;
    // The shadow pass sees no fog and no environment, and turns surfaces inside out.
    const { fog, environment } = scene; scene.fog = null; scene.environment = null;
    for (const mat of [m.material].flat()) { const d = m.customDepthMaterial ?? this.plainDepth(mat), side = d.side; d.side = mat.shadowSide ?? SHADOW_SIDE[mat.side]; r.compile(alias(m, d), camera, scene); this.awaited.add(d); if (m.customDepthMaterial) d.side = side; }
    scene.fog = fog; scene.environment = environment;
  }
  private casts(m: Drawable): boolean { return m.castShadow && this.E.sun.castShadow && m.layers.isEnabled(0); }
  /** Stands in for the depth materials three keeps to itself: same parameters, so three finds the finished program. */
  private plainDepth(of: THREE.Material): THREE.MeshDepthMaterial {
    const { map, alphaMap, alphaTest } = of as THREE.MeshStandardMaterial, cut = alphaTest > 0 && !!(map || alphaMap), k = `${of.side}|${of.shadowSide}|${cut ? of.uuid : ''}`; let d = this.depth.get(k);
    if (!d) { d = new THREE.MeshDepthMaterial(); if (cut) { d.map = map; d.alphaMap = alphaMap; d.alphaTest = alphaTest; } this.depth.set(k, d); } return d;
  }

  /** Some meshes of one layer, alone in the world, a few pixels big. */
  private dab(ms: readonly Drawable[]): void {
    const { renderer: r, scene, camera, sun } = this.E, T = this.targets, undo: (() => void)[] = [], fx = !ms[0].layers.isEnabled(0), on = new Set<THREE.Object3D>();
    const put = <K extends string, V>(x: Record<K, V>, k: K, v: V) => { const was = x[k]; if (was !== v) { x[k] = v; undo.push(() => { x[k] = was; }); } };
    for (const m of ms) for (let p: THREE.Object3D | null = m; p && p !== scene; p = p.parent) on.add(p);
    const strip = (o: THREE.Object3D) => { for (const c of o.children) if (!(c as THREE.Light).isLight) { put(c, 'visible', on.has(c)); if (on.has(c)) strip(c); } }; strip(scene); const drawn = new Set(ms);
    for (const o of on) if (isDrawable(o) && !drawn.has(o)) put(o.layers, 'mask', 0); // a parent that is not meant
    for (const m of ms) { put(m, 'frustumCulled', false); if (m.count === 0) put(m as { count: number }, 'count', 1); const g = m.geometry as THREE.InstancedBufferGeometry; if (g.isInstancedBufferGeometry && g.instanceCount === 0) put(g, 'instanceCount', 1); }
    const S = sun.shadow, real = S.map, size = S.mapSize.x, cast = ms.some((m) => this.casts(m));
    if (cast) { S.map = T.shadow; S.mapSize.set(4, 4); r.shadowMap.needsUpdate = true; }
    try { r.setRenderTarget(fx ? T.fx : T.hdr); camera.layers.set(fx ? LAYER_FX : 0); r.render(scene, camera); }
    finally { if (cast) { T.shadow = S.map; S.map = real; S.mapSize.set(size, size); this.E.shadowDirty = true; } for (let i = undo.length - 1; i >= 0; i--) undo[i](); }
  }

  /** three sends the buffers of whatever is in sight before it looks at the material, and draws nothing if that is invisible. */
  private unload(list: readonly Drawable[]): void {
    const { renderer: r, scene, camera } = this.E, mats = [...new Set(list.flatMap(materials))].filter((m) => m.visible), sight = list.filter((m) => m.frustumCulled), others = scene.children.filter((c) => c.visible && !(c as THREE.Light).isLight && !list.some((m) => inside(m, c)));
    for (const m of mats) m.visible = false; for (const m of sight) m.frustumCulled = false; for (const c of others) c.visible = false; camera.layers.enableAll();
    const S = this.E.sun, cast = S.castShadow; S.castShadow = false;
    try { r.setRenderTarget(this.targets.hdr); r.render(scene, camera); } finally { S.castShadow = cast; for (const m of mats) m.visible = true; for (const m of sight) m.frustumCulled = true; for (const c of others) c.visible = true; }
  }

  /** Same formats and sample count as the real buffers, but next to no pixels. */
  private get targets() {
    if (this.small && this.small.hdr.samples === this.E.spec.msaa) return this.small; this.small?.hdr.dispose(); this.small?.fx.dispose();
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false } as const, d = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); d.minFilter = d.magFilter = THREE.NearestFilter;
    return (this.small = { hdr: new THREE.WebGLRenderTarget(4, 4, { ...o, samples: this.E.spec.msaa, depthTexture: d }), fx: new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: false }), shadow: null });
  }
}

const BLANK = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
export const isDrawable = (x: THREE.Object3D): x is Drawable => !!((x as THREE.Mesh).isMesh || (x as unknown as THREE.Points).isPoints || (x as unknown as THREE.Line).isLine);
const inside = (o: THREE.Object3D | null, top: THREE.Object3D): boolean => { for (; o; o = o.parent) if (o === top) return true; return false; };
const isObject = (w: What): w is THREE.Object3D => !!(w as THREE.Object3D).isObject3D;
const drawables = (w: What): readonly Drawable[] => { if (!isObject(w)) return w; const out: Drawable[] = []; w.traverse((x) => { if (isDrawable(x)) out.push(x); }); return out; };
const materials = (m: Drawable): THREE.Material[] => [m.material].flat();
/** Textures among the values of some uniforms, or of a material itself; not the ones that are rendered here. */
const pictures = (from: object): THREE.Texture[] => Object.values(from).flatMap((u: THREE.IUniform | null) => [u?.value ?? u].flat()).filter((x) => x?.isTexture && !x.isRenderTargetTexture && !x.isDepthTexture) as THREE.Texture[];
/** The same mesh without its children, optionally in another material. */
const alias = (m: Drawable, material: THREE.Material | THREE.Material[] = m.material): Drawable => Object.create(m, { children: { value: [] }, material: { value: material } }) as Drawable;
