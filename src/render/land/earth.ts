/** The picture of the real Earth, drawn by the space package, that the terrain turns into at its rim. Until that package is in the tree: a plain grey-green. */
import type * as THREE from 'three';
const found = Object.values(import.meta.glob('../space3/ground.ts', { eager: true }))[0] as { GROUND: Record<string, THREE.IUniform>; GROUND_GLSL: string } | undefined;
export const GROUND: Record<string, THREE.IUniform> = found?.GROUND ?? {};
export const GROUND_GLSL: string = found?.GROUND_GLSL ?? 'vec3 rudGround(vec2 xz) { return vec3(0.085, 0.088, 0.058); }\n';
