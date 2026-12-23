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
}
export function rudMaterial(s: RudMaterialSpec): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ name: s.name, vertexShader: s.vertex, fragmentShader: LIGHT_GLSL + s.fragment, uniforms: { ...LIGHT, ...s.uniforms }, defines: { ...s.defines }, toneMapped: false, ...s.rest });
  return m;
}
/** What the same object looks like to the sun (mesh.customDepthMaterial): the same vertex shader, no colour. Without `fragment` nothing is cut out. Only needed when the vertex shader moves things in a way three does not know. */
export function rudDepth(name: string, vertex: string, uniforms?: Uniforms, fragment = NO_COLOR, rest: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ name, vertexShader: vertex, fragmentShader: fragment, uniforms: { ...LIGHT, ...uniforms }, side: THREE.DoubleSide, ...rest });
}
