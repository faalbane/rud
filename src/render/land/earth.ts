/** The picture of the real Earth, drawn by the space package, that the terrain turns into at its rim. Until that package is in the tree: a plain grey-green. */
import type * as THREE from 'three';
const found = Object.values(import.meta.glob('../space3/ground.ts', { eager: true }))[0] as { GROUND: Record<string, THREE.IUniform>; GROUND_GLSL: string } | undefined;
export const GROUND: Record<string, THREE.IUniform> = found?.GROUND ?? {};
/** With the size of a pixel given (metres) instead of automatic derivatives: it is only asked at the rim, inside a branch. A texel is as wide as 16 steps of the picture's shore distance. */
export const GROUND_GLSL: string = 'float rudGroundPx = 1.0;\n' + (found?.GROUND_GLSL ?? 'vec4 rudGroundAt(vec2 xz) { return vec4(0.085, 0.088, 0.058, 9.0); }\n').replace(/texture2D\((tGround(Near|Wide)), (\w)\)/g, (_, t, w, uv) => `textureLod(${t}, ${uv}, log2(max(rudGroundPx, 1e-3) / (16.0 * uGroundK.${w === 'Near' ? 'y' : 'w'})))`);
