/**
 * What mirrors see. Two cube maps, blurred level by level the way a rough surface blurs (GGX), so that one read gives the reflection for any roughness:
 *   tEnv     the open sky over sunlit ground; from orbit a black sky and the Earth below,
 *   tStreet  the real street around the subject of the camera, photographed one face per frame with the shaders and formats of the real picture (no new pipelines).
 * Both are made in small steps and shown when they are complete.
 */
import * as THREE from 'three';
import { AIR_GLSL, CLOUD_GLSL, DECODE_GLSL } from './glsl.ts';
import { AIR, LIGHT, light } from './state.ts';

/** Which way a texel of face `f` looks (the OpenGL convention: no flipping needed when sampling). */
export const CUBE_DIR_GLSL = /* glsl */ `vec3 cubeDir(int f, vec2 p) { return normalize(f == 0 ? vec3(1.0, -p.y, -p.x) : f == 1 ? vec3(-1.0, -p.y, p.x) : f == 2 ? vec3(p.x, 1.0, p.y) : f == 3 ? vec3(p.x, -1.0, -p.y) : f == 4 ? vec3(p.x, -p.y, 1.0) : vec3(-p.x, -p.y, -1.0)); }`;
const FRAG = /* glsl */ `precision highp float; precision highp int; ${AIR_GLSL}${CLOUD_GLSL}${CUBE_DIR_GLSL}${DECODE_GLSL}
in vec2 vP; out vec4 oC; uniform int uFace, uMode; uniform vec3 uGround, uSH[9]; uniform vec4 uPlanet; uniform float uRough, uEdge; uniform samplerCube tCube; uniform highp sampler2D tShot; uniform mat4 uShotM;
vec3 aloft(vec3 d) { // the Earth from above: lit where the sun stands high over it, a thin bright line of air at its edge
  float e = d.y + uPlanet.y, day = clamp(dot(normalize(vec3(d.x, 0.35, d.z)), uSunDir) * 1.2 + 0.1, 0.0, 1.0) * uSunColor.g; vec3 c = uGround * uSunColor * 0.3183 * day / max(uSunColor.g, 0.1);
  return e < 0.0 ? c * mix(vec3(1.5, 1.7, 1.9), vec3(1.0), smoothstep(0.0, -0.2, e)) : vec3(0.20, 0.42, 0.95) * exp(-e * 38.0) * day * 0.16;
}
vec3 open(vec3 d) {
  vec3 up = max(uSH[0] + uSH[1] - uSH[6] - uSH[8], 0.0), g = uGround * 0.3183099 * (up + uSunColor * max(uSunDir.y, 0.0) * 0.6);
  if (d.y > 0.0) { vec4 c = rudCloudFlat(vec2(0.0), d); return rudSky(d) * (1.0 - c.a) + c.rgb; }
  return mix(rudSky(vec3(d.x, 0.0, d.z)) * 0.8, g, smoothstep(0.0, -0.16, d.y));
}
float vdc(uint b) { b = (b << 16u) | (b >> 16u); b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u); b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u); b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u); b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u); return float(b) * 2.3283064365386963e-10; }
void main() {
  vec3 n = cubeDir(uFace, vP);
  if (uMode == 0) { oC = vec4(min(uPlanet.x <= 0.0 ? open(n) : uPlanet.x >= 1.0 ? aloft(n) : mix(open(n), aloft(n), uPlanet.x), 60.0), 1.0); return; }
  if (uMode == 1) { vec4 q = uShotM * vec4(n, 0.0); oC = vec4(min(rudDecode(textureLod(tShot, q.xy / q.w * 0.5 + 0.5, 0.0).rgb), 40.0), 1.0); return; }
  // One level: 24 directions around the mirror direction, spread like the highlight of this roughness, each read from a level as coarse as the gap to its neighbours.
  if (uRough <= 0.0) { oC = textureLod(tCube, n, 0.0); return; }
  vec3 u = normalize(abs(n.y) < 0.99 ? cross(vec3(0.0, 1.0, 0.0), n) : vec3(1.0, 0.0, 0.0)), v = cross(n, u), c = vec3(0.0); float a = uRough * uRough, w = 0.0; const int N = 24;
  for (int i = 0; i < N; i++) {
    float x = (float(i) + 0.5) / float(N), ph = 6.2831853 * vdc(uint(i)), ct = sqrt((1.0 - x) / (1.0 + (a * a - 1.0) * x)), st = sqrt(1.0 - ct * ct); vec3 h = u * (st * cos(ph)) + v * (st * sin(ph)) + n * ct, l = 2.0 * ct * h - n; float nl = dot(n, l); if (nl <= 0.0) continue;
    float d = ct * ct * (a * a - 1.0) + 1.0, pdf = a * a / (3.14159265 * d * d) * 0.25, lod = 0.5 * log2(uEdge * uEdge * 6.0 / (12.566371 * float(N) * pdf)) + 0.8; c += textureLod(tCube, l, max(lod, 0.0)).rgb * nl; w += nl; }
  oC = vec4(c / max(w, 1e-4), 1.0);
}`;

type Job = 'sky' | 'street';
export class Mirrors {
  readonly size: number; readonly levels: number; private readonly raw: THREE.WebGLCubeRenderTarget; private readonly sky: THREE.WebGLCubeRenderTarget; private readonly street: THREE.WebGLCubeRenderTarget[]; private readonly quad: THREE.Mesh; private readonly view = new THREE.Camera(); private readonly mat: THREE.RawShaderMaterial;
  private job: Job | null = null; private at = 0; private flip = 0; private wantSky = false; private wantStreet: THREE.Vector3 | null = null; private readonly eye = new THREE.PerspectiveCamera(90, 1, 0.4, 4000); private readonly m = new THREE.Matrix4();
  /** Takes the picture: everything that belongs into a mirror, seen by this camera, into this target. The engine knows how. */
  shoot: ((eye: THREE.PerspectiveCamera) => THREE.Texture) | null = null;

  constructor(private readonly r: THREE.WebGLRenderer, size = 128) {
    this.size = size; this.levels = Math.log2(size) - 1; // the last one is 4 x 4 texels a face
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false } as const;
    const levelled = () => { const t = new THREE.WebGLCubeRenderTarget(size, { ...o, generateMipmaps: false }); t.texture.mipmaps = Array.from({ length: this.levels }, (_, i) => ({ width: size >> i, height: size >> i })) as unknown as THREE.CubeTexture['mipmaps']; return t; };
    this.raw = new THREE.WebGLCubeRenderTarget(size, { ...o, generateMipmaps: true }); this.sky = levelled(); this.street = [levelled(), levelled()]; const u = <T>(value: T) => ({ value });
    this.mat = new THREE.RawShaderMaterial({ name: 'mirrors', glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; out vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
      uniforms: { ...AIR, tCloud: LIGHT.tCloud, uCloudA: LIGHT.uCloudA, uCloudB: LIGHT.uCloudB, uSH: LIGHT.uSH, uPlanet: LIGHT.uPlanet, uFace: u(0), uMode: u(0), uGround: u(new THREE.Vector3()), uRough: u(0), uEdge: u(size), tCube: u<THREE.Texture | null>(null), tShot: u<THREE.Texture | null>(null), uShotM: u(this.m) } });
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), this.mat); this.quad.frustumCulled = false; LIGHT.uEnv.value.set(1, this.levels - 1);
  }
  get material(): THREE.Material { return this.mat; }
  get busy(): boolean { return this.job !== null || this.wantSky || this.wantStreet !== null; }
  /** The light has changed. */
  renewSky(): void { this.wantSky = true; }
  /** Photograph the street here when there is time. */
  renewStreet(at: THREE.Vector3): void { (this.wantStreet ??= new THREE.Vector3()).copy(at); }
  /** Nothing to see but sky (in the air, in orbit). */
  noStreet(): void { LIGHT.uStreet.value.w = 0; this.wantStreet = null; if (this.job === 'street') this.job = null; }

  /** One face, or one level of blur. */
  step(): boolean {
    if (!this.job) { if (this.wantSky) { this.job = 'sky'; this.wantSky = false; } else if (this.wantStreet && this.shoot) { this.job = 'street'; this.eye.position.copy(this.wantStreet); this.wantStreet = null; } else return false; this.at = 0; }
    const U = this.mat.uniforms, i = this.at++, to = this.job === 'sky' ? this.sky : this.street[this.flip];
    if (i < 6) {
      if (this.job === 'street') { const c = this.eye, f = FACES[i]; c.up.set(0, i === 2 || i === 3 ? 0 : 1, i === 2 ? 1 : i === 3 ? -1 : 0); c.lookAt(c.position.x + f[0], c.position.y + f[1], c.position.z + f[2]); c.updateMatrixWorld(); U.tShot.value = this.shoot!(c); this.m.copy(c.matrixWorldInverse).setPosition(0, 0, 0).premultiply(c.projectionMatrix); }
      else U.uGround.value.fromArray(light.now.ground);
      this.raw.texture.generateMipmaps = i === 5; this.draw(this.job === 'street' ? 1 : 0, i, this.raw, 0); return true;
    }
    const l = i - 6; U.tCube.value = this.raw.texture; U.uRough.value = (l / (this.levels - 1)) ** 2; for (let f = 0; f < 6; f++) this.draw(2, f, to, l); U.tCube.value = null;
    if (l === this.levels - 1) { if (this.job === 'sky') LIGHT.tEnv.value = this.sky.texture; else { LIGHT.tStreet.value = to.texture; LIGHT.uStreet.value.set(this.eye.position.x, this.eye.position.y, this.eye.position.z, 1); this.flip = 1 - this.flip; } this.job = null; }
    return true;
  }
  private draw(mode: number, face: number, to: THREE.WebGLCubeRenderTarget, level: number): void {
    const { r, mat } = this, was = r.getRenderTarget(), n = this.size >> level; mat.uniforms.uMode.value = mode; mat.uniforms.uFace.value = face; mat.uniformsNeedUpdate = true; to.viewport.set(0, 0, n, n); r.setRenderTarget(to, face, level); r.render(this.quad, this.view); to.viewport.set(0, 0, this.size, this.size); r.setRenderTarget(was);
  }
  dispose(): void { this.raw.dispose(); this.sky.dispose(); for (const t of this.street) t.dispose(); this.mat.dispose(); }
}
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
