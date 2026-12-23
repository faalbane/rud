/** How every surface of the game is made: a short shader of its own plus rudShade(). One name = one program; keep both few and short, each one costs the player 30 to 200 ms of start-up. */
import * as THREE from 'three';
import { LIGHT_GLSL } from './glsl.ts';
import { NO_COLOR } from './shadow.ts';
import { LIGHT } from './state.ts';

type Uniforms = Record<string, THREE.IUniform>;
export interface RudMaterialSpec {
  /** Shows up in program lists and error messages. */
  name: string;
  /** Whole vertex shader. Three's usual attributes and matrices are declared (position, normal, uv, instanceMatrix with InstancedMesh, modelMatrix, viewMatrix, projectionMatrix, cameraPosition). Use varyings vW (world position) and vN (world normal) by convention. */
  vertex: string;
  /** Whole fragment shader; LIGHT_GLSL is put in front of it. Write the finished colour of rudShade() to gl_FragColor, alpha 1. Only wet ground and water write less: alpha = 1 - mirror strength, 0 = a perfect mirror (screen-space reflections, post.ts). */
  fragment: string;
  uniforms?: Uniforms; defines?: Record<string, string | number>;
  /** Anything else a THREE.Material takes (side, alphaToCoverage, ...). */
  rest?: Partial<THREE.ShaderMaterialParameters>;
  /** There is a small edition of it under #ifdef PLAIN, for compilers that need seconds for the full one (src/boot/warm.ts). Same colours from afar, or one would see the change. */
  plain?: boolean;
}
export function rudMaterial(s: RudMaterialSpec): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ name: s.name, vertexShader: s.vertex, fragmentShader: LIGHT_GLSL + s.fragment, uniforms: { ...LIGHT, ...s.uniforms }, defines: { ...s.defines }, toneMapped: false, ...s.rest });
  if (s.plain) m.userData.plain = true; return m;
}
/** Meshes of nothing for StageCtx.early(): the driver hears of these programs while the things they will draw are still on their way. depth: what its shadow is drawn with, if it has one. own: its corners are not called `position`. like: anything else three makes another program for (isBatchedMesh, ...). */
export function standIns(...list: { material: THREE.Material; depth?: THREE.Material; own?: boolean; like?: object }[]): THREE.Group {
  const g = new THREE.Group();
  for (const { material, depth, own, like } of list) { const empty = new THREE.BufferGeometry().setAttribute(own ? 'aPos' : 'position', new THREE.BufferAttribute(new Float32Array(9), 3)), m = Object.assign(new THREE.Mesh(empty, material), like); empty.setDrawRange(0, 0); if (depth) { m.customDepthMaterial = depth; m.castShadow = true; } g.add(m); } return g;
}
/** What the same object looks like to the sun (mesh.customDepthMaterial): the same vertex shader, no colour. Without `fragment` nothing is cut out. Only needed when the vertex shader moves things in a way three does not know. */
export function rudDepth(name: string, vertex: string, uniforms?: Uniforms, fragment = NO_COLOR, rest: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ name, vertexShader: vertex, fragmentShader: fragment, uniforms: { ...LIGHT, ...uniforms }, side: THREE.DoubleSide, ...rest });
}
