/** Version 2's modules in the shape of version 3's slots, for as long as a slot has no module of its own. This file goes when the last of them does. */
import * as THREE from 'three';
import type { CityLayout, PlaceLayout, SimEvent } from '../types.ts';
import { layoutOf } from '../sim/places/index.ts';
import type { Engine } from './engine.ts';
import { loadModels, type ModelLibrary } from './models/index.ts';
import type { FrameCtx, PlaceModule, RenderModule, StageCtx } from './module.ts';
import type { Slot } from './stage.ts';

let models_: Promise<ModelLibrary> | null = null;
export const models = (): Promise<ModelLibrary> => (models_ ??= loadModels());

/** Several old modules as one new one. They are built for one city, so another place gets new ones: slow, and gone soon. */
function wrap(make: (L: CityLayout) => RenderModule[], more: object = {}, extra?: (f: FrameCtx) => void): PlaceModule {
  const object = new THREE.Group(); let of = layoutOf(1), mods = make(of); const hang = () => { object.clear(); for (const m of mods) object.add(m.object); }; hang();
  return Object.defineProperties({
    object, *load(l: PlaceLayout) { if (l.def.n === of.def.n) return; of = l as CityLayout; for (const m of mods) m.object.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); mods = make(of); hang(); },
    update(f: FrameCtx) { extra?.(f); for (const m of mods) m.update(f); }, onEvents(e: readonly SimEvent[], f: FrameCtx) { for (const m of mods) m.onEvents?.(e, f); },
    reset() { for (const m of mods) m.reset?.(); }, setQuality(q: StageCtx['quality']) { for (const m of mods) m.setQuality?.(q); },
  }, Object.getOwnPropertyDescriptors(more)) as PlaceModule;
}
/** three throws its reflection filters away with every map it has made. Keep one set, and the driver builds them once. */
let kept = false; const keepFilters = (r: THREE.WebGLRenderer): void => { if (kept) return; kept = true; const g = new THREE.PMREMGenerator(r); g.fromScene(new THREE.Scene(), 0.01, 0.1, 10, { size: 16 }).dispose(); };

export async function standin(slot: Slot, { renderer: r, quality: Q }: StageCtx, E: Engine): Promise<PlaceModule> {
  const L = layoutOf(1), M = await models(); keepFilters(r);
  switch (slot) {
    case 'space': { const [{ createOrbit }, { makeOrbitEnv }, { spaceReady }] = await Promise.all([import('./space/orbit.ts'), import('./space/orbitenv.ts'), import('./space/util.ts')]), m = createOrbit(L, M, Q), env = makeOrbitEnv(r); E.scene.environment = env; await spaceReady().catch(() => {}); return wrap(() => [m], {}, () => { E.scene.environment = env; }); }
    case 'ship': { const { createRocket } = await import('./space/rocket.ts'), m = createRocket(M, Q); return wrap(() => [m], { get shimmer() { return m.shimmer; } }); }
    case 'fx': {
      const [{ createFx }, { createPickups }, { setBlast }] = await Promise.all([import('./fx/index.ts'), import('./space/pickups.ts'), import('./city/ground.ts')]), m = createFx(L, M, Q, r); await m.preload().catch(() => m.preload()); m.prime(E.camera); m.reset();
      const p = createPickups(L, Q); return wrap(() => [m, p], { get flash() { return m.flash; }, get shake() { return m.shake; }, get distortions() { return m.distortions; } }, () => setBlast(m.blast.pos, m.blast.color, m.blast.intensity));
    }
    case 'sky': { const [{ createSky, makeEnvMap }, { createClouds }] = await Promise.all([import('./space/sky.ts'), import('./space/clouds.ts')]); let env: THREE.Texture | null = null; return wrap((l) => [createSky(l, Q), createClouds(Q)], {}, () => { E.scene.environment = env ??= makeEnvMap(r); }); }
    case 'land': { const [a, b, c] = await Promise.all([import('./city/terrain.ts'), import('./city/ground.ts'), import('./city/water.ts')]); return wrap((l) => [a.createTerrain(l, Q), b.createGround(l, Q), c.createWater(l, Q)]); }
    case 'buildings': { const { createStructures } = await import('./city/structures.ts'); return wrap((l) => [createStructures(l, M, Q)]); }
    case 'cars': { const { createTraffic } = await import('./city/traffic.ts'); return wrap((l) => [createTraffic(l, M, Q)]); }
    case 'streetside': { const [{ createProps }, { createOddities }] = await Promise.all([import('./city/props.ts'), import('./city/oddities.ts')]); return wrap((l) => (l.def.n === 1 ? [createProps(l, M, Q), createOddities(l, Q)] : [])); /* they know the props of one city only */ }
  }
}
