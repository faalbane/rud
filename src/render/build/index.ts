/**
 * The buildings: every structure of a place, whole, damaged and falling, and the town beyond the block map. See glsl.ts for how it is drawn: four programs, a dozen draw calls.
 *   load()      layout -> instances (dress.ts, special.ts, outer.ts), sorted by building and size, a slice at a time
 *   update()    which buildings are in view and which of their parts are worth drawing (view.ts), relief of the walls close by (relief.ts), falling pieces, damage (live.ts)
 */
import * as THREE from 'three';
import type { PlaceLayout, Quality, SimEvent } from '../../types.ts';
import { rudDepth, rudMaterial } from '../light/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { fetchAssets } from './assets.ts';
import { accents, dress, shaderSeed } from './dress.ts';
import { BAY_ROW, KIT_FRAGMENT, PLAN_ROW, selfShaded, VERTEX, WALL_FRAGMENT } from './glsl.ts';
import { Live } from './live.ts';
import { Relief } from './relief.ts';
import { heroSigns } from './signs.ts';
import { special } from './special.ts';
import { Store } from './store.ts';
import { PERIOD, PLAN_NAMES, writePlans } from './styles.ts';
import { type Block, blockOf, Pen, type Stores, wallsOf } from './town.ts';
import { View } from './view.ts';

export { steamVents } from '../city/structPlant.ts';
const SW = 32, SH = 512, CELL_W = 256, CELL_H = 72, METAL: Record<string, number> = { galv: 0.75, zinc: 0.6, steel: 0.4, lead: 0.4, copper: 0.3, lampw: 2, beacr: 2 };
const data = (d: Float32Array | Uint8Array, w: number, h: number, name: string): THREE.DataTexture => { const t = new THREE.DataTexture(d as Float32Array<ArrayBuffer>, w, h, THREE.RGBAFormat, d instanceof Float32Array ? THREE.FloatType : THREE.UnsignedByteType); t.name = name; t.needsUpdate = true; return t; };

export async function createBuildings(c: StageCtx & { early?(o: THREE.Object3D): void }): Promise<PlaceModule> {
  const root = new THREE.Group(), r = c.renderer, small = c.quality.tier === 'low'; root.name = 'buildings';
  const st: Stores = { walls: new Store(1, 16000, 700, 26000), k8: new Store(8, 16000, 60, 7000), k32: new Store(32, 9000, 160, small ? 4000 : 8000), c8: new Store(8, 2000, 4, 1500), c32: new Store(32, 3500, 8, 1800) }, reliefStore = new Store(32, 0, 0, small ? 900 : 3400);
  const cells = new Uint8Array(CELL_W * CELL_H * 4), rows = new Float32Array(SW * SH * 4), xf = new Float32Array(4 * 256 * 4), tCell = data(cells, CELL_W, CELL_H, 'build cells'), tStruct = data(rows, SW, SH, 'build rows'), tXf = data(xf, 4, 256, 'build pieces');
  const none = { value: null as THREE.Texture | null }, tex = { tQuad: { ...none }, tFaceA: { ...none }, tFaceB: { ...none }, tMat: { ...none }, tRoom: { ...none }, tSign: { ...none } }, uPal = { value: Array.from({ length: 60 }, () => new THREE.Vector4()) }, uSink = { value: new THREE.Vector2(80, 45) };
  const shared = { ...tex, tCell: { value: tCell }, tStruct: { value: tStruct }, tXf: { value: tXf }, uPal, uSink }, mat = (name: string, define: string, fragment: string, rest = {}): THREE.ShaderMaterial => { const m = rudMaterial({ name, vertex: VERTEX, fragment, uniforms: shared, defines: { [define.split(' ')[0]]: 1, ...(define.includes('CUT') ? { CUT: 1 } : {}) }, rest }); m.fragmentShader = selfShaded(m.fragmentShader); return m; };
  const wall = mat('build-wall', 'WALL', WALL_FRAGMENT), kit = mat('build-kit', 'KIT', KIT_FRAGMENT), cut = mat('build-cut', 'KIT CUT', KIT_FRAGMENT, { side: THREE.DoubleSide }), depth = rudDepth('build-depth', VERTEX, shared, 'void main() { gl_FragColor = vec4(1.0); }');
  const mesh = (name: string, s: Store, at: number, m: THREE.Material, n: () => number, shade: ((cam: THREE.OrthographicCamera) => number) | null, order: number): void => {
    const g = s.geometry(at), o = new THREE.Mesh(g, m); o.name = name; o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order; o.onBeforeRender = () => { g.instanceCount = n(); }; if (shade) { o.castShadow = true; o.customDepthMaterial = depth; o.onBeforeShadow = (_r, _o, _c, cam) => { g.instanceCount = shade(cam as THREE.OrthographicCamera); }; } root.add(o);
  };
  /** Small parts only cast shadows into the crisp map around the subject; the wide one and the picture from above get walls and what is big. */
  const crisp = (cam: THREE.OrthographicCamera): boolean => 1 / cam.projectionMatrix.elements[0] < 130;
  mesh('walls', st.walls, st.walls.viewAt, wall, () => st.walls.seen, null, -8); mesh('walls-shadow', st.walls, 0, wall, () => 0, () => st.walls.standing, -8); mesh('relief', reliefStore, 0, kit, () => reliefStore.seen, null, -9);
  for (const k of ['k8', 'k32'] as const) { mesh(k, st[k], st[k].viewAt, kit, () => st[k].seen, (cam) => (crisp(cam) ? st[k].all : 0), -7); mesh(k + '-shadow', st[k], 0, kit, () => 0, (cam) => (crisp(cam) ? 0 : st[k].groupN[0]), -7); }
  mesh('c8', st.c8, st.c8.viewAt, cut, () => st.c8.seen, null, -6); mesh('c32', st.c32, st.c32.viewAt, cut, () => st.c32.seen, null, -6); c.early?.(root);

  const a = await fetchAssets(r, c.quality); tex.tQuad.value = a.quads; tex.tFaceA.value = a.faceA; tex.tFaceB.value = a.faceB; tex.tMat.value = a.mats; tex.tRoom.value = a.rooms; tex.tSign.value = a.signs;
  for (const [n, [slot, x, y, z]] of Object.entries(a.palette)) uPal.value[slot].set(x, y, z, METAL[n] ?? 0); accents.forEach((v, i) => uPal.value[44 + i].set(v[0], v[1], v[2], 0));
  writePlans(rows, PLAN_ROW * SW * 4, SW * 4, a.bay); a.bays.forEach((b, i) => rows.set([b.w, b.h, b.room, b.span, b.blind[0], b.blind[1], 0, 0], (BAY_ROW + i) * SW * 4)); PLAN_NAMES.forEach((_, i) => { rows[(PLAN_ROW + i) * SW * 4 + 3] = 0; });

  const pen = new Pen(st, a), blocks: Block[] = [], view = new View(st), relief = new Relief(reliefStore, a, rows, SW), live = new Live(pen, blocks, cells, tCell, xf, tXf, rows, tStruct, SW, view);
  /** One row of colours and numbers per building. */
  const row = (b: Block, i: number): void => {
    const { s, look } = b, o = i * SW * 4, set = (k: number, x: readonly number[], w: number): void => { rows[o + k * 4] = x[0]; rows[o + k * 4 + 1] = x[1]; rows[o + k * 4 + 2] = x[2]; rows[o + k * 4 + 3] = w; };
    set(0, look.wall, look.dirt); set(1, look.trim, PLAN_ROW + PLAN_NAMES.indexOf(look.plan)); set(2, look.frame, look.mirror); set(3, [s.sx, s.sy, s.sz], 0); set(4, b.bays, b.bays[3]); set(5, [s.nx, s.ny, s.nz], shaderSeed(s)); set(6, look.glass, 0); set(7, [b.storeys, PERIOD[look.plan] ?? 1, a.bay.get(look.roof)!], 0);
  };
  let q = c.quality;
  return {
    object: root,
    *load(l: PlaceLayout) {
      root.visible = false; live.off(); for (const s of Object.values(st)) s.begin(); blocks.length = 0; view.begin(); let hero = 0; const names: string[] = []; let t = performance.now(); const late = (): boolean => { if (performance.now() - t < 1.6) return false; return true; };
      for (const s of l.structures) {
        const b = blockOf(s), i = blocks.length; if (i >= 300) break; blocks.push(b); row(b, i); view.unit(i, b.cx, b.cy, b.cz, b.r); pen.at(b, i); const h = b.walled && s.hero && names.length < 16 ? names.push(s.name) - 1 : -1; if (b.walled) { wallsOf(pen); if (late()) { yield; t = performance.now(); } dress(pen, h); } else special(pen); hero = Math.max(hero, h); if (late()) { yield; t = performance.now(); }
      }
      heroSigns(names); yield; for (const s of Object.values(st)) yield* s.settle(); live.load(l); yield; relief.load(blocks); tStruct.needsUpdate = true; view.dirty = true; root.visible = true;
      if (Object.values(st).some((s) => s.lost)) console.warn('[buildings] full:', Object.entries(st).map(([k, s]) => `${k} ${s.n}/${s.fixed} lost ${s.lost}`).join(', '));
    },
    update(f: FrameCtx) { live.update(f); view.update(f.camera, q); relief.update(f.camera, uSink.value, live.version); },
    onEvents(e: readonly SimEvent[], f: FrameCtx) { live.events(e, f); },
    reset() { live.reset(); view.dirty = true; },
    setQuality(n: Quality) { q = n; view.dirty = true; },
  };
}
