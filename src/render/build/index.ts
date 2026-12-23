/**
 * The buildings: every structure of a place, whole, damaged and falling, and the town beyond the block map. See glsl.ts for how it is drawn: four programs, a dozen draw calls.
 *   load()      layout -> instances (fill.ts: dress.ts for houses, special.ts for the rest, outer.ts for the town around), sorted by building and size, a slice at a time
 *   update()    which buildings are in view and which of their parts are worth drawing (view.ts), relief of the walls close by (relief.ts), falling pieces, damage (live.ts)
 */
import * as THREE from 'three';
import type { PlaceLayout, Quality, SimEvent } from '../../types.ts';
import { GROW } from '../land/grow.ts';
import { rudDepth, rudMaterial } from '../light/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { isMirror } from '../passes.ts';
import { setRubble } from '../rubble.ts';
import { fetchAssets } from './assets.ts';
import { accents } from './dress.ts';
import { Town } from './fill.ts';
import { KIT_FRAGMENT, selfShaded, VERTEX, WALL_FRAGMENT } from './glsl.ts';
import { heroSigns, named } from './signs.ts';
import type { Store } from './store.ts';

export { steamVents } from './steam.ts';
/** Before there is a town nothing makes way. */ const STILL = new Float32Array(20);
const METAL: Record<string, number> = { galv: 0.75, zinc: 0.6, steel: 0.4, lead: 0.4, copper: 0.3, lampw: 2, beacr: 2 };

export async function createBuildings(c: StageCtx): Promise<PlaceModule> {
  const root = new THREE.Group(), r = c.renderer, town = new Town(c.quality.tier === 'low'), { st } = town; root.name = 'buildings'; root.userData.town = town; // for dev/ and tools/
  const none = { value: null as THREE.Texture | null }, tex = { tQuad: { ...none }, tFaceA: { ...none }, tFaceB: { ...none }, tMat: { ...none }, tRoom: { ...none }, tSign: { ...none } }, uPal = { value: Array.from({ length: 60 }, () => new THREE.Vector4()) }, uSink = { value: new THREE.Vector2(80, 45) };
  const shared = { ...tex, tCell: { value: town.tCell }, tStruct: { value: town.tStruct }, tXf: { value: town.tXf }, uPal, uSink, uWay: { get value() { return town.live?.ruins.way.v ?? STILL; } }, ...GROW }, mat = (name: string, define: string, fragment: string, rest = {}): THREE.ShaderMaterial => { const m = rudMaterial({ name, vertex: VERTEX, fragment, uniforms: shared, defines: { [define.split(' ')[0]]: 1, ...(define.includes('CUT') ? { CUT: 1 } : {}) }, rest }); m.fragmentShader = selfShaded(m.fragmentShader); return m; };
  const wall = mat('build-wall', 'WALL', WALL_FRAGMENT), kit = mat('build-kit', 'KIT', KIT_FRAGMENT), cut = mat('build-cut', 'KIT CUT', KIT_FRAGMENT, { side: THREE.DoubleSide }), depth = rudDepth('build-depth', VERTEX, shared, 'void main() { gl_FragColor = vec4(1.0); }');
  /** Mirrors are a few hundred pixels wide: they get whole walls, those behind the camera too, and none of what sticks out of them. */
  const mirrored = new Set(['walls-shadow', 'broken']);
  const mesh = (name: string, s: Store, at: number, m: THREE.Material, n: (mirror: boolean) => number, shade: ((cam: THREE.OrthographicCamera) => number) | null, order: number): void => {
    const g = s.geometry(at), o = new THREE.Mesh(g, m); o.name = name; o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order; o.userData.mirror = mirrored.has(name); o.userData.solid = name === 'walls-shadow' || name === 'broken' || (name.endsWith('-shadow') && c.quality.tier !== 'low'); o.onBeforeRender = (_r, _s, cam) => { g.instanceCount = n(isMirror(cam)); }; if (shade) { o.castShadow = true; o.customDepthMaterial = depth; o.onBeforeShadow = (_r, _o, _c, cam) => { g.instanceCount = shade(cam as THREE.OrthographicCamera); }; } root.add(o);
  };
  let q = c.quality;
  /** Small parts only cast shadows into the crisp map around the subject; the wide one and the picture from above get walls and what is big (ledges and beams have half of all its triangles and are a texel wide on a small card). */
  const crisp = (cam: THREE.OrthographicCamera): boolean => 1 / cam.projectionMatrix.elements[0] < 130;
  mesh('walls', st.walls, st.walls.viewAt, wall, () => st.walls.seen, null, -8); mesh('walls-shadow', st.walls, 0, wall, (mirror) => (mirror ? st.walls.n : 0), () => st.walls.n, -8); mesh('broken', st.walls, st.walls.fixed, wall, () => st.walls.paged, () => st.walls.paged, -8); mesh('relief', town.reliefs, 0, kit, () => town.reliefs.seen, null, -9);
  /** The outer town needs a crisp shadow only while something happens at the edge of the map. */
  let edge = false; const sides = new Float64Array(16), m4 = new THREE.Matrix4(), hours = town.hours;
  for (const rest of [false, true]) {
    const g = st.far.geometry(0), o = new THREE.Mesh(g, wall); o.name = rest ? 'outer-rest' : 'outer'; o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = -8; o.castShadow = true; o.customDepthMaterial = depth; o.userData.mirror = c.quality.tier !== 'low'; root.add(o);
    const aim = (cam: THREE.Camera): void => { const e = m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements; for (let i = 0; i < 4; i++) { const r = i >> 1, s = i & 1 ? -1 : 1; for (let k = 0; k < 4; k++) sides[i * 4 + k] = e[k * 4 + 3] + s * e[k * 4 + r]; } hours.see(sides, 4).aim(g, rest); };
    o.onBeforeRender = (_r, _s, cam) => aim(cam); o.onBeforeShadow = (_r, _o, _c, cam) => { if (edge || !crisp(cam as THREE.OrthographicCamera)) aim(cam); else g.instanceCount = 0; };
  }
  for (const [k, m, order] of [['k8', kit, -7], ['k32', kit, -7], ['c8', cut, -6], ['c32', cut, -6]] as const) { mesh(k, st[k], st[k].viewAt, m, () => st[k].seen, null, order); mesh(k + '-near', st[k], st[k].backAt, m, () => 0, (cam) => (crisp(cam) && town.view.casts(cam) ? st[k].cast : 0), order); mesh(k + '-shadow', st[k], 0, m, () => 0, (cam) => (crisp(cam) && town.view.casts(cam) ? 0 : k === 'k8' && q.tier === 'low' && !crisp(cam) ? 0 : st[k].groupN[0]), order); } c.early?.(root); await c.files?.();

  const a = await fetchAssets(r, c.quality); tex.tQuad.value = a.quads; tex.tFaceA.value = a.faceA; tex.tFaceB.value = a.faceB; tex.tMat.value = a.mats; tex.tRoom.value = a.rooms; tex.tSign.value = a.signs;
  for (const [n, [slot, x, y, z]] of Object.entries(a.palette)) uPal.value[slot].set(x, y, z, METAL[n] ?? 0); accents.forEach((v, i) => uPal.value[44 + i].set(v[0], v[1], v[2], 0)); town.arm(a);
  setRubble({ get all() { return town.live.ruins.all; }, height: (x, z, soon) => town.live.ruins.height(x, z, soon) }); // not before there is a town.live: on a slow machine a crash asks earlier
  const mid = new THREE.Vector2(), half = new THREE.Vector2();
  return {
    object: root,
    there: () => named,
    *load(l: PlaceLayout) { root.visible = false; yield* town.load(l, heroSigns); const g = l.grid; half.set((g.cols * g.pitch) / 2, (g.rows * g.pitch) / 2); mid.set(g.x0, g.z0).add(half); half.subScalar(160); root.visible = true; },
    update(f: FrameCtx) { const p = f.camera.position; edge = Math.abs(p.x - mid.x) > half.x || Math.abs(p.z - mid.y) > half.y; town.live.update(f); town.view.update(f.camera, q); town.relief.update(f.camera, uSink.value, town.live.version); },
    onEvents(e: readonly SimEvent[], f: FrameCtx) { town.live.events(e, f); },
    reset() { town.live.reset(); town.view.dirty = true; },
    setQuality(n: Quality) { q = n; town.view.dirty = true; },
  };
}
