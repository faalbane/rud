/** Version 2's modules in the shape of version 3's slots, for as long as a slot has no module of its own. They know one city. This file goes when the last of them does. */
import * as THREE from 'three';
import type { PlaceLayout, SimEvent, SimView, Vec3, Quat } from '../types.ts';
import { LAUNCH } from '../config.ts';
import { layoutOf, spaceLayout } from '../sim/places/index.ts';
import type { Engine } from './engine.ts';
import { loadModels, type ModelLibrary } from './models/index.ts';
import type { FrameCtx, PlaceModule, RenderModule, StageCtx } from './module.ts';
import type { Slot } from './stage.ts';

let models_: Promise<ModelLibrary> | null = null;
export const models = (): Promise<ModelLibrary> => (models_ ??= loadModels());

/** Several old modules as one new one. */
function wrap(mods: RenderModule[], more: object = {}, extra?: (f: FrameCtx) => void): PlaceModule {
  const object = new THREE.Group(); for (const m of mods) object.add(m.object);
  return Object.defineProperties({
    object, *load(_: PlaceLayout) { /* there is only the one */ },
    update(f: FrameCtx) { extra?.(f); for (const m of mods) m.update(f); }, onEvents(e: readonly SimEvent[], f: FrameCtx) { for (const m of mods) m.onEvents?.(e, f); },
    reset() { for (const m of mods) m.reset?.(); }, setQuality(q: StageCtx['quality']) { for (const m of mods) m.setQuality?.(q); },
  }, Object.getOwnPropertyDescriptors(more)) as PlaceModule;
}
/** three throws its reflection filters away with every map it has made. Keep one set, and the driver builds them once. */
let kept = false; const keepFilters = (r: THREE.WebGLRenderer): void => { if (kept) return; kept = true; const g = new THREE.PMREMGenerator(r); g.fromScene(new THREE.Scene(), 0.01, 0.1, 10, { size: 16 }).dispose(); };

export async function standin(slot: Slot, { renderer: r, quality: Q }: StageCtx, E: Engine): Promise<PlaceModule> {
  const L = layoutOf(1), M = await models(); keepFilters(r);
  switch (slot) {
    case 'space': { const [{ createOrbit }, { makeOrbitEnv }, { spaceReady }] = await Promise.all([import('./space/orbit.ts'), import('./space/orbitenv.ts'), import('./space/util.ts')]), m = createOrbit(L, M, Q), env = makeOrbitEnv(r); E.scene.environment = env; await spaceReady().catch(() => {}); return wrap([m], {}, () => { E.scene.environment = env; }); }
    case 'ship': { const { createRocket } = await import('./space/rocket.ts'), m = createRocket(M, Q); return wrap([m], { get shimmer() { return m.shimmer; } }); }
    case 'fx': {
      const [{ createFx }, { createPickups }, { setBlast }] = await Promise.all([import('./fx/index.ts'), import('./space/pickups.ts'), import('./city/ground.ts')]), m = createFx(L, M, Q, r); await m.preload().catch(() => m.preload()); m.prime(E.camera); m.reset();
      const p = createPickups(L, Q); return wrap([m, p], { get flash() { return m.flash; }, get shake() { return m.shake; }, get distortions() { return m.distortions; } }, () => setBlast(m.blast.pos, m.blast.color, m.blast.intensity));
    }
    case 'sky': { const [{ createSky, makeEnvMap }, { createClouds }] = await Promise.all([import('./space/sky.ts'), import('./space/clouds.ts')]); let env: THREE.Texture | null = null; return wrap([createSky(L, Q), createClouds(Q)], {}, () => { E.scene.environment = env ??= makeEnvMap(r); }); }
    case 'land': { const [a, b, c] = await Promise.all([import('./city/terrain.ts'), import('./city/ground.ts'), import('./city/water.ts')]); return wrap([a.createTerrain(L, Q), b.createGround(L, Q), c.createWater(L, Q)]); }
    case 'buildings': { const { createStructures } = await import('./city/structures.ts'); return wrap([createStructures(L, M, Q)]); }
    case 'cars': { const { createTraffic } = await import('./city/traffic.ts'); return wrap([createTraffic(L, M, Q)]); }
    case 'streetside': { const [{ createProps }, { createOddities }] = await Promise.all([import('./city/props.ts'), import('./city/oddities.ts')]); return wrap([createProps(L, M, Q), createOddities(L, Q)]); }
  }
}

/** What a frame needs to know about a run that has not begun: a ship over the ocean. The menu shows it. */
export function parked(): SimView {
  const layout = layoutOf(1), space = spaceLayout(), u8 = (n: number, v = 0) => new Uint8Array(n).fill(v), p: Vec3 = [0, 0, 0];
  const rocket = { pos: p, prev: [...p] as Vec3, vel: [0, 0, -900] as Vec3, quat: [0, 0, 0, 1] as Quat, prevQuat: [0, 0, 0, 1] as Quat, yaw: 0, pitch: 0, roll: 0, speed: 900, mach: 0, fuel: 1, burning: false, heat: 0, altKm: 408, wrecked: false, live: true };
  return {
    layout, space, spaceTaken: u8(space.pickups.length), start: LAUNCH, crashLeft: -1, boomIn: -1, boomOf: 25, medal: 0, place: 1, globe: null, scale: 8, step: 0, time: 0, world: 'orbit', phase: 'orbit', phaseTime: 0, sinceImpact: -1, timeScale: 1, multiplier: 1, damage: 0, total: 0, ledger: new Map(), boomMeter: 0, boomReady: false, boomsUsed: 0, rocket,
    clusters: [], bodies: [], stats: { topSpeed: 0, impactSpeed: 0, impactPlace: '', vehicles: 0, structures: 0, collapsed: 0, props: 0, booms: 0, satellites: 0, biggestChain: 0, airtime: 0, donutMetres: 0, rams: 0, totalledTwice: 0 },
    orbital: [], pools: [], cellCluster: new Uint16Array(layout.totalCells), cellAlive: u8(layout.totalCells, 1), vehicleAwake: u8(layout.vehicles.length), vehicleWrecked: u8(layout.vehicles.length), vehicleGlass: u8(layout.vehicles.length), propGone: u8(layout.props.length), pickupTaken: u8(layout.pickups.length), satelliteHit: u8(layout.satellites.length), airborneHit: u8(layout.airborne.length), lunarHit: u8(layout.lunar.targets.length), visitorHit: u8(layout.visitors.length),
    quake: 0, bipedAt: -1, doom: null, failsafes: 0, meltdownIn: -1, launchIn: -1, dock: null, docked: false, fuelMax: 1, tli: 0, moonMeter: 0,
  } as unknown as SimView;
}
