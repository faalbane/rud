/**
 * Shadows of the sun, and the town as seen from above. Three's own shadow pass draws one box per light with a colour buffer nobody reads; this one
 * draws depth only, two boxes that share one direction (crisp around the subject, wide around that), each no more often than it has to.
 *   A mesh is in it if it is visible, in layer 0 and has castShadow. Both of its faces count. mesh.customDepthMaterial is honoured.
 */
import * as THREE from 'three';
import { type Builder, pause, type Work } from './build.ts';
import { sendTextures } from '../share.ts';
import { LIGHT } from './state.ts';
import type { StructureDef } from '../../types.ts';

const PLAIN = /* glsl */ `#include <batching_pars_vertex>
void main() { vec4 p = vec4(position, 1.0);
#ifdef USE_BATCHING
  p = getBatchingMatrix(getIndirectIndex(gl_DrawID)) * p;
#endif
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * p; }`;
/** There is no colour buffer to write to. */
export const NO_COLOR = 'void main() {}';
type Caster = THREE.Mesh & { count?: number; boundingSphere?: THREE.Sphere | null; computeBoundingSphere?: () => void };
type Hook = (...a: unknown[]) => void;
interface Props { get(o: object): { __webglTexture?: WebGLTexture } }

const GHOST: PropertyDescriptorMap = { children: { value: [] }, visible: { value: true }, frustumCulled: { value: false }, material: { value: new THREE.MeshBasicMaterial({ visible: false }) }, boundingSphere: { value: new THREE.Sphere(), writable: true }, onBeforeRender: { value: () => {} } };
/** A stand-in for a first draw: in sight, and one of its kind, even while the list of what there is to draw is still empty; or the card would meet the program later, in front of the player. The mesh itself is not touched. */
function some(m: Caster): Caster {
  const is = (value: unknown): PropertyDescriptor => ({ value, writable: true }), own: PropertyDescriptorMap = { frustumCulled: is(false), material: is([m.material].flat()[0]) }, g = m.geometry as THREE.InstancedBufferGeometry;
  if (g.isInstancedBufferGeometry && Number.isFinite(g.instanceCount)) own.geometry = is(Object.create(g, { instanceCount: is(1) }));
  if (m.count !== undefined) own.count = is(1);
  if ((m as unknown as THREE.BatchedMesh).isBatchedMesh) Object.assign(own, { _multiDrawStarts: is(new Int32Array(1)), _multiDrawCounts: is(new Int32Array([3])), _multiDrawCount: is(1) });
  return Object.create(m, own) as Caster;
}

/** Half sizes (m) a map may have; discrete, so that the edges of shadows do not crawl while the camera breathes. */
const SIZES = [18, 24, 32, 44, 60, 82, 112, 150, 205, 280, 380, 520, 720, 960];
/** From this half size on a map holds the whole town, seen from high up. A car would be two texels in it, and all cars together have more triangles than the rest: they stay out. */
const WHOLE = 700;
const pick = (want: number, now: number): number => { const s = SIZES.find((x) => x >= want) ?? SIZES[SIZES.length - 1]; return s > now || want < now * 0.68 ? s : now; };

/** Does anything reach into the sunlight that falls on a ball of r metres round p, or stand beside it? Then the ball needs the shadows of the town, too. */
export function shaded(all: readonly StructureDef[], p: THREE.Vector3, r: number): boolean {
  const S = LIGHT.uSunDir.value, flat = Math.hypot(S.x, S.z) || 1e-6, x = S.x / flat, z = S.z / flat, rise = Math.max(0.03, S.y) / flat, foot = p.y - r * 2;
  for (let i = 0; i < all.length; i++) { const s = all[i], over = s.y + s.ny * s.sy - foot; if (over < 0) continue; const X = s.x - p.x, Z = s.z - p.z, R = Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + r, along = X * x + Z * z; if (along > -R && Math.abs(X * z - Z * x) < R && over > Math.max(0, along - R) * rise) return true; }
  return false;
}

export class Shadows {
  /** Everything that casts, collected once per frame by the engine; and what of it is the ship. */
  readonly casters: Caster[] = []; readonly ship: Caster[] = [];
  /** Follow a sun that is turning in steps. Off for stills. */
  patient = true; private calm = 0; private readonly seen = new THREE.Vector3();
  readonly plain = new THREE.ShaderMaterial({ name: 'depth', vertexShader: PLAIN, fragmentShader: NO_COLOR, side: THREE.DoubleSide });
  /** Somebody was left out because his program was not finished yet: draw again soon. */
  private short = false; private firsts = 0; private size = 0; private maps: WebGLFramebuffer[] = []; private raw: WebGLTexture | null = null;
  private readonly gl: WebGL2RenderingContext; private readonly cut = new WeakMap<THREE.Material, THREE.MeshDepthMaterial>();
  private readonly ghosts = new WeakMap<THREE.Mesh, THREE.Mesh>(); private readonly rig = new THREE.Scene(); private readonly hook: THREE.Mesh; private work: (() => void) | null = null; private readonly none = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  private readonly cam = [0, 1].map(() => { const c = new THREE.OrthographicCamera(); c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false; return c; });
  private readonly half = [0, 0]; private readonly at = [new THREE.Vector3(1e9, 0, 0), new THREE.Vector3(1e9, 0, 0)]; private readonly age = [1e9, 1e9];
  private readonly sun = new THREE.Vector3(); private readonly X = new THREE.Vector3(); private readonly Y = new THREE.Vector3(); private readonly Z = new THREE.Vector3(); private readonly t = new THREE.Vector3(); private readonly ball = new THREE.Sphere(); private readonly v4 = new THREE.Vector4();

  constructor(private readonly r: THREE.WebGLRenderer, private readonly build: Builder) {
    this.gl = r.getContext() as WebGL2RenderingContext;
    // Drawing outside of render() is not something three allows; so the passes run while it believes it is drawing this one empty triangle.
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); g.setDrawRange(0, 0); this.hook = new THREE.Mesh(g, this.plain); this.hook.frustumCulled = false; this.hook.onBeforeRender = () => { const w = this.work; this.work = null; w?.(); }; this.rig.add(this.hook); this.rig.matrixWorldAutoUpdate = false; build.ask(this.hook, this.plain, this.none); // the first frame of all uses it, and would wait for the driver
  }

  /** Edge of one map in texels; 0 = no shadows. */
  configure(size: number): void {
    if (size === this.size) return; const { gl, r } = this; for (const f of this.maps) gl.deleteFramebuffer(f); if (this.raw) gl.deleteTexture(this.raw); this.maps = []; this.raw = null; this.size = size; this.age.fill(1e9); LIGHT.uShadowD.value.forEach((d) => (d.z = 0)); LIGHT.tShadow.value = null; if (!size) return;
    const tex = (this.raw = gl.createTexture()!), T = gl.TEXTURE_2D_ARRAY; r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(T, tex); gl.texStorage3D(T, 1, gl.DEPTH_COMPONENT24, size, size, 2);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(T, k, v); r.state.unbindTexture();
    this.maps = [0, 1].map((layer) => this.frame((F) => gl.framebufferTextureLayer(F, gl.DEPTH_ATTACHMENT, tex, 0, layer)));
    LIGHT.tShadow.value = new THREE.ExternalTexture(tex);
  }
  /** A frame buffer that is nothing but depth. */
  frame(attach: (target: number) => void): WebGLFramebuffer { const { gl, r } = this, f = gl.createFramebuffer()!; r.state.bindFramebuffer(gl.FRAMEBUFFER, f); attach(gl.FRAMEBUFFER); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); r.state.bindFramebuffer(gl.FRAMEBUFFER, null); return f; }
  /** Same, onto a depth texture of three's. */
  frameFor(t: THREE.DepthTexture): WebGLFramebuffer { t.needsUpdate = true; this.r.initTexture(t); const h = (this.r.properties as unknown as Props).get(t).__webglTexture!; return this.frame((F) => this.gl.framebufferTexture2D(F, this.gl.DEPTH_ATTACHMENT, this.gl.TEXTURE_2D, h, 0)); }

  /** Everything old is worth nothing: the light has turned, or half the town has come down. */
  forget(): void { this.age.fill(1e9); }

  /**
   * Two boxes for this frame. near: centre and half size of what must be crisp (alone: high in the air, where nothing but the ship itself can throw a shadow; the box is no deeper than the ship then, and what lies in front of it or behind it reads the wide map); far: same for the rest, half size 0 = not needed.
   * every: redraw after that many frames, `moved` = something has fallen: the far one a little earlier.
   * A box that is still good (the light has not moved, its centre is close enough) is left alone together with its matrix, so nothing swims.
   */
  update(near: { at: THREE.Vector3; r: number; alone?: boolean }, far: { at: THREE.Vector3; r: number }, everyNear: number, everyFar: number, moved: boolean): void {
    if (!this.size) return; const { X, Y, Z, t } = this; Z.copy(LIGHT.uSunDir.value); if (Z.y < 0.03) { Z.y = 0.03; Z.normalize(); }
    // While the hour changes the sun turns a little in every picture. The shadows follow in steps of a degree and a half and come to rest with it: to draw the town anew every time would cost more than the picture.
    this.calm = this.seen.distanceToSquared(Z) > 1e-9 ? 0 : this.calm + 1; this.seen.copy(Z); const off = this.sun.distanceToSquared(Z); if (off > (this.patient && this.calm < 6 ? 7e-4 : 1e-9)) { this.sun.copy(Z); this.forget(); } else Z.copy(this.sun);
    X.crossVectors(t.set(0, 1, 0), Z); if (X.lengthSq() < 1e-6) X.set(1, 0, 0); X.normalize(); Y.crossVectors(Z, X); LIGHT.uShadowM.value.set(X.x, X.y, X.z, Y.x, Y.y, Y.z, Z.x, Z.y, Z.z);
    const todo: number[] = []; [near, far].forEach((b, i) => {
      const D = LIGHT.uShadowD.value[i], C = LIGHT.uShadowC.value[i]; if (b.r <= 0) { D.z = 0; this.age[i] = 1e9; return; }
      const r = pick(b.r, this.half[i]), texel = (2 * r) / this.size, step = texel * Math.max(1, Math.round((r * 0.08) / texel)), x = Math.round(b.at.dot(X) / step) * step, y = Math.round(b.at.dot(Y) / step) * step, z = b.at.dot(Z), a = this.at[i], out = Math.max(Math.abs(x - a.x), Math.abs(y - a.y), Math.abs(z - a.z) * 0.25) > r * 0.1;
      this.age[i]++; if (!(this.age[i] >= (i ? everyFar : everyNear) || out || r !== this.half[i] || (moved && this.age[i] >= (i ? Math.max(3, Math.floor(everyFar * 0.75)) : everyNear)))) return;
      this.age[i] = 0; this.half[i] = r; a.set(x, y, z);
      // Up-sun as far as the tallest tower can throw a shadow, both ways as far as level ground runs through the box: the lower the sun, the further.
      const only = !i && near.alone === true, deep = only ? r * 1.4 : Math.min(1600, r * Math.hypot(Z.x, Z.z) / Z.y) + 60, top = z + deep + (only ? 0 : Math.min(2600, 380 / Math.max(0.12, Z.y))), low = z - deep, cam = this.cam[i]; cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 0; cam.far = top - low; cam.userData.texel = texel; cam.updateProjectionMatrix();
      cam.matrixWorld.makeBasis(X, Y, Z).setPosition(t.set(0, 0, 0).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, top)); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      C.set(x, y, 1 / texel, this.size / 2); D.set(top, 1 / (top - low), 1, texel); todo.push(i);
    });
    if (todo.length) { this.short = false; const alone = near.alone === true, what = alone && !todo.includes(1) ? this.ship : this.casters; this.run(() => { for (const i of todo) this.draw(this.cam[i], this.maps[i], this.size, i ? (this.half[1] / this.size) * 2 : 0, alone && !i ? this.ship : this.casters); }, what); if (this.short) for (const i of todo) this.age[i] = 1e9; }
  }

  /**
   * Lets work happen while three has a render state open. Three also only sends buffers to the card for what it is about to draw itself, so everything `work` wants to draw
   * is put in front of it first: as a shadow of itself (same geometry, same instances, a material that is not visible), so that nothing is drawn and nothing of the mesh is touched.
   * Programs are asked for here as well: doing that later would bind another frame buffer in the middle of a pass.
   */
  run(work: () => void, what: readonly Caster[] = this.casters): void {
    const { r, gl, rig } = this, was = r.getRenderTarget(), clear = r.autoClear; rig.children.length = 1; for (const m of what) { let g = this.ghosts.get(m); if (!g) { g = Object.create(m, GHOST) as THREE.Mesh; this.ghosts.set(m, g); } rig.children.push(g); for (const d of this.depths(m)) this.build.ask(m, d, this.none); }
    r.autoClear = false; r.setRenderTarget(this.none); this.work = work; r.render(rig, this.cam[0]); r.autoClear = clear; r.state.bindFramebuffer(gl.FRAMEBUFFER, null); r.setRenderTarget(was); }

  /** Draws meshes into a depth map, all casters unless told otherwise. Things smaller than `least` metres are left out. Only inside run(). */
  draw(cam: THREE.OrthographicCamera, into: WebGLFramebuffer, size: number, least = 0, what: readonly Caster[] = this.casters): void {
    const { r, gl, ball, t } = this, S = r.state, w = cam.right, h = cam.top, e = cam.matrixWorldInverse.elements;
    // First what there is to draw is written into its lists and sent, then the map is opened: a card that draws in tiles cannot copy in the middle of a pass (share.ts).
    const { list } = this; let n = 0; const add = (m: Caster, mat: THREE.Material, group: THREE.GeometryGroup | null): void => { const d = this.fit(m, mat); if (!d) return; const j = (list[n++] ??= { m, d, group }); j.m = m; j.d = d; j.group = group; (m.onBeforeShadow as unknown as Hook)(r, m, cam, cam, m.geometry, d, group); }; this.firsts = 0;
    for (const m of what) {
      if (w >= WHOLE && m.parent?.name === 'cars') continue;
      if (m.frustumCulled) {
        const g = m.geometry; if (m.boundingSphere !== undefined) { if (m.boundingSphere === null) m.computeBoundingSphere!(); ball.copy(m.boundingSphere!); } else { if (g.boundingSphere === null) g.computeBoundingSphere(); ball.copy(g.boundingSphere!); }
        ball.applyMatrix4(m.matrixWorld); if (ball.radius < least) continue; t.copy(ball.center); const x = e[0] * t.x + e[4] * t.y + e[8] * t.z + e[12], y = e[1] * t.x + e[5] * t.y + e[9] * t.z + e[13]; if (Math.abs(x) - ball.radius > w || Math.abs(y) - ball.radius > h) continue;
      }
      m.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, m.matrixWorld);
      if (Array.isArray(m.material)) { for (const g of m.geometry.groups) { const mat = m.material[g.materialIndex ?? 0]; if (mat?.visible) add(m, mat, g); } } else if (m.material.visible) add(m, m.material, null);
    }
    sendTextures(r); S.bindFramebuffer(gl.FRAMEBUFFER, into); S.viewport(this.v4.set(0, 0, size, size)); S.setScissorTest(false); S.buffers.depth.setMask(true); S.buffers.depth.setClear(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    for (let i = 0; i < n; i++) { const { m, d, group } = list[i]; r.renderBufferDirect(cam, null as unknown as THREE.Scene, m.geometry, d, m, group as unknown as THREE.GeometryGroup); (m.onAfterShadow as unknown as Hook)(r, m, cam, cam, m.geometry, d, group); }
  }
  /** What this mesh is drawn with, one per material. */
  private depths(m: Caster): THREE.Material[] { return m.customDepthMaterial ? [m.customDepthMaterial] : Array.isArray(m.material) ? m.material.map((x) => this.depthOf(m, x)) : [this.depthOf(m, m.material)]; }
  /** The program for it, or null while the driver is still at work on it. */
  private fit(m: Caster, mat: THREE.Material): THREE.Material | null { const d = m.customDepthMaterial ?? this.depthOf(m, mat), B = this.build; if (!B.impatient && (!B.ready(m, d, this.none) || (B.virgin(m, d, this.none) && this.firsts++ > 0))) { this.short = true; return null; } B.fresh(m, d, this.none); return d; }
  private readonly list: { m: Caster; d: THREE.Material; group: THREE.GeometryGroup | null }[] = [];
  /** Holes cut by a picture, bones and morphs: three's depth material knows how. Everything else is a plain triangle. */
  private depthOf(m: Caster, mat: THREE.Material): THREE.Material {
    const s = mat as THREE.MeshStandardMaterial, holes = s.alphaTest > 0 && (s.map || s.alphaMap), bends = (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || m.morphTargetInfluences?.length; if (!holes && !bends) return this.plain;
    let d = this.cut.get(mat); if (!d) { d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); if (holes) { d.map = s.map; d.alphaMap = s.alphaMap; d.alphaTest = s.alphaTest; } this.cut.set(mat, d); } return d;
  }
  /** Hands the programs these meshes need here to the driver. */
  ask(what: readonly THREE.Mesh[]): void { for (const m of what) for (const d of this.depths(m)) this.build.ask(m, d, this.none); }
  /** Everything about the shadows of these meshes that would hold up a frame, done ahead of time. */
  *prime(what: readonly Caster[]): Work {
    const all = what.flatMap((m) => this.depths(m).map((d): [Caster, THREE.Material] => [m, d]));
    for (const [m, d] of all) { this.build.ask(m, d, this.none); yield; } while (!all.every(([m, d]) => this.build.ready(m, d, this.none))) yield pause(8);
    for (const [m, d] of all) if (this.build.virgin(m, d, this.none)) { yield 'program'; this.tiny ??= this.frameFor(new THREE.DepthTexture(4, 4, THREE.UnsignedIntType)); this.run(() => this.draw(this.cam[0], this.tiny!, 4, 0, [some(m)]), [m]); this.build.use(m, d, this.none); }
  }
  private tiny: WebGLFramebuffer | null = null;
  dispose(): void { this.configure(0); this.none.dispose(); this.plain.dispose(); }
}
