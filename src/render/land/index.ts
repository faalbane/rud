/** Everything flat and wet: streets, pavements, plots, open country, quays, water, and what the crash does to them. Three programs for the picture (street, terrain, water), one that paints the marks (hurt). */
import * as THREE from 'three';
import { heightAt, landHalf, shoreAt } from '../../sim/places/land.ts';
import { COVER, type PlaceLayout, type Quality, type SimEvent } from '../../types.ts';
import { LIGHT } from '../light/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { GROW, grow } from './grow.ts';
import { coverOf } from './height.ts';
import { Hurt } from './hurt.ts';
import { type GroundMaps, loadMaps } from './maps.ts';
import { Site } from './site.ts';
import { farStreetMaterial, streetMaterial } from './street.ts';
import { Terrain } from './terrain.ts';
import { Tiles } from './tiles.ts';
import { Water } from './water.ts';
export { groundY, KERB, outerBlocks, settled } from './height.ts';

const N = 128, turn = () => new Promise<void>((r) => setTimeout(r));
/** Where the water is the sea and its shore a beach; anywhere else rivers and lakes have banks. */
const SEASIDE = ['losangeles', 'sandiego', 'sea'], CITY = ['losangeles', 'newyork', 'sandiego', 'paris', 'tokyo'], DRY: Record<string, number> = { losangeles: 0.5, sandiego: 0.45, nevada: 1, desert: 1 };
/** American, European, Japanese paint and paving. */
const styleOf = (l: PlaceLayout) => (l.def.id === 'tokyo' ? 2 : l.def.id === 'paris' || l.def.id === 'cern' ? 1 : 0);

export async function createLand(c: StageCtx): Promise<PlaceModule> {
  // First the materials, on the meshes they belong to: the street is the largest program of all, and the driver can begin with it while the pictures are still on their way.
  // A picture may be missing when they are drawn for the first time, a list may not (three asks for its first entry): with a quick compiler on a slow line the full street is rehearsed before any file is here.
  const list = <T>(make: () => T) => ({ value: Array.from({ length: 16 }, make) }), pic: Record<keyof GroundMaps, THREE.IUniform> = { tMat: { value: null }, tNoise: { value: null }, tGlyph: { value: null }, tWave: { value: null }, uLay: list(() => new THREE.Vector4()), uLo: list(() => new THREE.Vector3()), uHi: list(() => new THREE.Vector3()), uAvg: list(() => new THREE.Vector2()) };
  const small = c.quality.tier === 'low', hurt = new Hurt(pic.tNoise, small), site = new Site(small), land = new Uint8Array(N * N * 4), cover = new Uint8Array(N * N * 4), field = (d: Uint8Array) => { const t = new THREE.DataTexture(d, N, N); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }, tLand = field(land), tCover = field(cover);
  const uLand = { value: new THREE.Vector4(1 / (N * 25), 0.5, 0, 0) }, uStyle = { value: 0 }, uHand = { value: 1 }, { tGlyph, tWave, ...ground } = pic, u = { ...ground, ...GROW, uTwo: { value: 2 }, uFour: { value: 4 }, uEight: { value: 8 }, tLand: { value: tLand }, tCover: { value: tCover }, uLand, uStyle, uNow: LIGHT.uTime, ...hurt.uniforms };
  const uTile = { value: new THREE.Vector4() }, tTile = { value: null as THREE.Texture | null }, seen = { ...u, tGlyph, tWall: { value: site.tWall }, tFeat: { value: site.tFeat }, uSite: site.uSite, uHand, uTile, tTile }, tiles = new Tiles(streetMaterial(seen), farStreetMaterial(seen), hurt.uniforms.uFire.value, small); uTile.value = tiles.uTile.value; tTile.value = tiles.tTile; hurt.onDig = (x, z, r) => tiles.dig(x, z, r); await turn();
  const terrain = new Terrain(u), water = new Water({ tLand: { value: tLand }, uLand, tWave, tNoise: pic.tNoise, uNow: LIGHT.uTime, uRim: terrain.uRim, ...GROW }, c.quality.tier === 'ultra' ? 28 : c.quality.tier === 'high' ? 14 : 0), object = new THREE.Group(); object.name = 'land';
  terrain.land.renderOrder = terrain.far.renderOrder = 6; terrain.far.userData.solid = false; /* the same blocks once more */ terrain.walls.renderOrder = 5; terrain.runways.renderOrder = 7; tiles.meshes.forEach((m, i) => { m.renderOrder = 2 + i * 0.1; }); object.add(...tiles.meshes, terrain.walls, terrain.land, terrain.far, terrain.runways, water.mesh, hurt.keep); c.early?.(object); await c.files?.();
  const maps = await loadMaps(c.renderer, c.quality); for (const k of Object.keys(pic) as (keyof GroundMaps)[]) pic[k].value = maps[k];
  const planes = Array.from({ length: 6 }, () => new THREE.Vector4()), eye = new THREE.Vector3(), M = new THREE.Matrix4(), wake = new THREE.Vector2(1e9, 0); let zoom = 1, time = 0;
  /** Distance corrected for the lens, -1 = not in the picture. */
  const see = (x: number, y: number, z: number, r: number): number => { for (let i = 0; i < 5; i++) { const p = planes[i]; if (p.x * x + p.y * y + p.z * z + p.w < -r) return -1; } return Math.hypot(x - eye.x, y - eye.y, z - eye.z) * zoom; };
  return {
    object,
    *load(l: PlaceLayout) {
      const f = l.land, own = coverOf(l), w = [0, 0, 0, 0, 0, 0, 0]; hurt.reset(); uStyle.value = styleOf(l); uHand.value = l.def.traffic.left ? -1 : 1; uLand.value.set(1 / (f.n * f.cell), DRY[l.def.id] ?? 0, CITY.includes(l.def.id) ? 0 : 1, SEASIDE.includes(l.def.id) ? 1 : 0);
      for (let j = 0; j < f.n; j++) { for (let i = 0; i < f.n; i++) { const k = i + f.n * j, o = k * 4, v = own[k]; land[o] = f.shore[k] + 128; land[o + 1] = f.height[k]; w.fill(0); let seaside = v; if (COVER[v] === 'sea') { let best = 1e9; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const I = i + a, J = j + b; if (I < 0 || J < 0 || I >= f.n || J >= f.n) continue; const n = own[I + f.n * J], d = a * a + b * b; if (COVER[n] !== 'sea' && d < best) { best = d; seaside = n; } } if (best > 1e8) seaside = 5; } // under water: what the nearest shore is made of
        w[seaside] = 255; land[o + 2] = w[1]; land[o + 3] = 255; cover[o] = w[2]; cover[o + 1] = w[3]; cover[o + 2] = w[4]; cover[o + 3] = w[5]; } if (j % 24 === 23) yield; }
      tLand.needsUpdate = tCover.needsUpdate = true; yield;
      yield* tiles.load(l, (x, z) => heightAt(f, x, z), (x, z) => shoreAt(f, x, z)); yield* site.load(l); yield* terrain.load(l); const H = landHalf(f) - 0.5; if (l.def.n >= 240) terrain.uRim.value.set(H - 690, H - 340, H - 50, 1); else terrain.uRim.value.set(H - 330, H - 50, H - 50, 0); uTile.value.w = l.def.id === 'ice' ? 1 : 0; water.place(l.def.id, H, uStyle.value); water.mesh.visible = terrain.wet;
    },
    update(f: FrameCtx) {
      grow(f.sim); time = LIGHT.uTime.value; const cam = f.camera, e = M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements; eye.setFromMatrixPosition(cam.matrixWorld); zoom = Math.tan((cam.fov * Math.PI) / 360) / 0.5206; // 55 degrees is what the distances are chosen for
      for (let i = 0; i < 6; i++) { const p = planes[i], a = i >> 1, s = i & 1 ? -1 : 1; p.set(e[3] + s * e[a], e[7] + s * e[4 + a], e[11] + s * e[8 + a], e[15] + s * e[12 + a]); p.divideScalar(Math.hypot(p.x, p.y, p.z) || 1); }
      tiles.cull(see, f.focus); water.update(eye); hurt.update(f); const r = f.sim.rocket; if (r.wrecked && r.pos[1] < 3 && Math.hypot(r.pos[0] - wake.x, r.pos[2] - wake.y) > 7) { const first = wake.x > 1e8; wake.set(r.pos[0], r.pos[2]); if (!first && shoreAt(f.sim.layout.land, wake.x, wake.y) < -1) water.splash(wake.x, wake.y, time, 0.55); } else if (!r.wrecked) wake.x = 1e9;
    },
    onEvents(ev: readonly SimEvent[], f) {
      if (f.sim.world !== undefined && f.sim.world !== 'city') return; hurt.events(ev, f.sim);
      for (const e of ev) if (e.t === 'splash') water.splash(e.pos[0], e.pos[2], time, 0.35 + e.strength * 0.5); else if (e.t === 'impact' && e.surface === 'water') water.splash(e.pos[0], e.pos[2], time, 1.6); else if (e.t === 'orbitalHit' && shoreAt(f.sim.layout.land, e.pos[0], e.pos[2]) < 0) water.splash(e.pos[0], e.pos[2], time, 1.3);
    },
    reset() { hurt.reset(); tiles.reset(); water.reset(); },
    setQuality(_: Quality) { /* the pictures are cut to size when the module is made; everything else is the same at every level */ },
  };
}
