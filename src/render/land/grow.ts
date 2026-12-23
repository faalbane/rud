/**
 * While the ship arrives over a town, the ground around that town is still the picture of the Earth, and it is still shrinking to the town's scale: nothing would
 * fit at the rim, whatever its colour. So the town comes out of the picture from its middle outwards, with a ragged edge, and is complete when the scales agree.
 * No imports from this folder, so that houses, trees and cars of the outer town can grow with it.
 */
import * as THREE from 'three';
const ARRIVE_SCALE = 81; // until the pictures follow
import type { SimView } from '../../types.ts';

/** x: metres from the middle to where the town ends for the moment, y: width of its soft edge. 1e5 = it is complete. Shared, land fills it; spread it into your uniforms. */
export const GROW = { uGrow: { value: new THREE.Vector2(1e5, 420) } };
/** For vertex shaders of others: false = this thing is not there yet, put it nowhere. */
export const GROW_GLSL = /* glsl */ `
uniform vec2 uGrow;
bool rudThere(vec2 xz) { return uGrow.x > 9e3 || length(xz) < uGrow.x - 0.5 * uGrow.y; }
`;
const ease = (a: number, b: number, x: number) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
export function grow(sim: SimView): void {
  const q = sim.layout.def.squeeze, k = sim.phase !== 'entry' || q >= ARRIVE_SCALE ? 1 : Math.log(ARRIVE_SCALE / sim.scale) / Math.log(ARRIVE_SCALE / q);
  GROW.uGrow.value.x = k > 0.985 ? 1e5 : 750 + 550 * ease(0.2, 0.88, k) + 3300 * ease(0.88, 0.99, k); // the straight rim of the map comes last, when Earth and town have nearly the same scale
}
