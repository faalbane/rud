/** Version 2's houses in the shape of version 3's slot, for as long as that has no module of its own. This file goes when they do. */
import * as THREE from 'three';
import type { CityLayout, PlaceLayout, SimEvent } from '../types.ts';
import { layoutOf } from '../sim/places/index.ts';
import { loadModels } from './models/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from './module.ts';
import type { Slot } from './stage.ts';

export async function standin(slot: Slot, { quality: Q }: StageCtx): Promise<PlaceModule> {
  if (slot !== 'buildings') throw new Error(`no module for ${slot}`); const [M, { createStructures }] = await Promise.all([loadModels(), import('./city/structures.ts')]);
  // built for one city, so another place gets new ones
  const object = new THREE.Group(); let of = layoutOf(1), m = createStructures(of, M, Q); object.add(m.object);
  return {
    object, *load(l: PlaceLayout) { if (l.def.n === of.def.n) return; of = l as CityLayout; m.object.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); object.clear(); m = createStructures(of, M, Q); object.add(m.object); },
    update(f: FrameCtx) { m.update(f); }, onEvents(e: readonly SimEvent[], f: FrameCtx) { m.onEvents?.(e, f); }, reset() { m.reset?.(); }, setQuality(q) { m.setQuality?.(q); },
  };
}
