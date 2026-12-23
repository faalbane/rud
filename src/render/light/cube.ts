/** The surroundings as a mirror sees them: a small cube map with a mip chain, sampled by rudReflect(). First of all the clear sky over sunlit ground; whoever knows better (a camera standing in the street) may draw over single faces. */
import * as THREE from 'three';
import { AIR_GLSL } from './glsl.ts';
import { LIGHT, light } from './state.ts';

const VERT = 'out vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Which way a texel of face `uFace` looks (the OpenGL convention: no flipping needed when sampling). */
export const CUBE_DIR_GLSL = /* glsl */ `vec3 cubeDir(int f, vec2 p) { return normalize(f == 0 ? vec3(1.0, -p.y, -p.x) : f == 1 ? vec3(-1.0, -p.y, p.x) : f == 2 ? vec3(p.x, 1.0, p.y) : f == 3 ? vec3(p.x, -1.0, -p.y) : f == 4 ? vec3(p.x, -p.y, 1.0) : vec3(-p.x, -p.y, -1.0)); }`;
const FRAG = /* glsl */ `${AIR_GLSL}${CUBE_DIR_GLSL} in vec2 vP; uniform int uFace; uniform vec3 uGround, uSH[9];
void main() { vec3 d = cubeDir(uFace, vP), up = max(uSH[0] + uSH[1] - uSH[6] - uSH[8], 0.0), g = uGround * 0.3183099 * (up + uSunColor * max(uSunDir.y, 0.0) * 0.6), c = d.y > 0.0 ? rudSky(d) : mix(rudSky(vec3(d.x, 0.0, d.z)) * 0.8, g, smoothstep(0.0, -0.16, d.y));
  gl_FragColor = vec4(min(c, 60.0), 1.0); }`;

export class SkyCube {
  readonly target: THREE.WebGLCubeRenderTarget;
  private readonly quad: THREE.Mesh; private readonly cam = new THREE.Camera(); private readonly mat: THREE.ShaderMaterial;
  constructor(private readonly r: THREE.WebGLRenderer, size = 128) {
    this.target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mat = new THREE.ShaderMaterial({ name: 'sky cube', glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG.replace(/gl_FragColor/g, 'oC').replace('in vec2 vP;', 'in vec2 vP; out vec4 oC;'), uniforms: { ...LIGHT, uFace: { value: 0 }, uGround: { value: new THREE.Vector3() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    this.quad = new THREE.Mesh(g, this.mat); this.quad.frustumCulled = false; LIGHT.tEnv.value = this.target.texture; LIGHT.uEnv.value.set(1, Math.log2(size) - 1);
  }
  /** All six faces, from the light in force. A fraction of a millisecond. */
  draw(): void {
    const { r, mat, target } = this, before = r.getRenderTarget(), tex = target.texture; mat.uniforms.uGround.value.fromArray(light.now.ground);
    for (let f = 0; f < 6; f++) { mat.uniforms.uFace.value = f; mat.uniformsNeedUpdate = true; tex.generateMipmaps = f === 5; r.setRenderTarget(target, f); r.render(this.quad, this.cam); }
    r.setRenderTarget(before);
  }
}
