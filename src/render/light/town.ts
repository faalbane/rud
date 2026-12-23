/**
 * Sky light in the streets. The town is drawn once from above into a map of heights; from that the graphics card works out, a little per frame,
 *   tTown    how far up every spot lies in the shadow of something (any distance, any sun), and what the clouds let through,
 *   tVolume  for some 600,000 points of the air between the houses: how much of the sky they see, on which side, and how much sunlit wall and street is around them.
 * That is what makes the bottom of a street darker than its top and the shady side of it warm. Done again, quietly, when towers have fallen.
 */
import * as THREE from 'three';
import { LIGHT, OPEN, town } from './state.ts';
import type { Shadows } from './shadow.ts';

const CELLS = 160, LAYERS = 24;
const FRAG = /* glsl */ `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; in vec2 vP; out vec4 oC;
uniform sampler2D tHeight, tIn; uniform sampler3D tCloud; uniform int uMode; uniform float uStep, uTan, uSpan, uTop, uRange, uY; uniform vec2 uSun; uniform vec3 uSunV; uniform vec4 uCloudA, uCloudB; uniform vec2 uCentre;
/** Metres; the map was taken looking down, so its rows run the other way. */
float high(vec2 q) { return uTop - textureLod(tHeight, vec2(q.x, 1.0 - q.y), 0.0).r * uRange; }
float cloudAt(vec3 p) { return textureLod(tCloud, vec3(p.xz * uCloudA.xy + uCloudA.zw, (p.y - uCloudB.x) * uCloudB.y), 0.0).r; }
void main() {
  vec2 q = vP * 0.5 + 0.5;
  if (uMode == 0) { oC = vec4(high(q + uSun * uStep) - uStep * uSpan * uTan, 1.0, high(q), 1.0); return; }          // what stands two steps towards the sun, less what the ray has climbed until there
  if (uMode == 1) { vec4 a = textureLod(tIn, q, 0.0); vec2 b = q + uSun * uStep; float o = max(abs(b.x - 0.5), abs(b.y - 0.5)) > 0.5 ? -1e4 : textureLod(tIn, b, 0.0).r - uStep * uSpan * uTan; oC = vec4(max(a.r, o), a.gba); return; } // twice as far every time
  if (uMode == 2) { // the shadow of the clouds: along the ray through their layer
    vec4 a = textureLod(tIn, q, 0.0); vec3 p = vec3(uCentre.x + (q.x - 0.5) * uSpan, 0.0, uCentre.y + (q.y - 0.5) * uSpan); float s = 0.0, k = 1.0 / max(uSunV.y, 0.12);
    for (int i = 0; i < 6; i++) s += cloudAt(p + uSunV * ((uCloudB.x + (float(i) + 0.5) / 6.0 / uCloudB.y) * k)); oC = vec4(a.r, mix(1.0, 0.42, 1.0 - exp(-s * uCloudB.z)), a.ba); return; }
  // one floor of the volume
  float y = uY, roof = high(q); vec2 m = vec2(1.0 / uSpan);
  if (roof > y + 1.0) { // inside a house: speak for the nearest spot outside, or the wall would drink the light of its own inside
    vec2 best = q; bool found = false;
    for (int r = 1; r <= 4 && !found; r++) for (int i = 0; i < 8; i++) { float a = (float(i) + 0.5 * float(r & 1)) * 0.7853982; vec2 p = q + vec2(cos(a), sin(a)) * float(r) * 6.0 * m; if (high(p) < y + 1.0) { best = p; found = true; break; } }
    q = best;
  }
  float v0 = 0.0, g = 0.0; vec2 v1 = vec2(0.0), sun = uSun * -1.0; const int AZ = 12;
  for (int i = 0; i < AZ; i++) {
    float a = (float(i) + 0.5) * 6.2831853 / float(AZ), t = 0.0, at = 400.0, s = 3.0; vec2 d = vec2(cos(a), sin(a));
    for (int j = 0; j < 12; j++) { float k = (high(q + d * s * m) - y) / s; if (k > t) { t = k; at = s; } s *= 1.5; }
    float sn = t / sqrt(1.0 + t * t), open = 1.0 - sn; v0 += open; v1 += d * open;
    // the wall that ends the view, if the sun is on it; and the street in front of it
    float dark = textureLod(tIn, q + d * max(at - 5.0, 1.0) * m, 0.0).r, wall = max(dot(d, sun), 0.0) * sqrt(max(1.0 - uSunV.y * uSunV.y, 0.0)); g += sn * wall * smoothstep(dark - 5.0, dark + 5.0, y + t * at * 0.5) * 0.9;
    float s1 = min(at * 0.5, 4.0 + y); g += (0.25 + 0.5 * sn) * uSunV.y * smoothstep(3.0, -1.0, textureLod(tIn, q + d * s1 * m, 0.0).r) / (1.0 + y * 0.03) * 0.7;
  }
  oC = vec4(v0, g, v1 * 2.0) / float(AZ);
}`;

export class TownLight {
  /** The clouds of the sky module, for their shadow; null = none. */
  clouds: { tex: THREE.Texture; a: THREE.Vector4; b: THREE.Vector4 } | null = null;
  /** What the town consists of. */
  solids: readonly THREE.Mesh[] = [];
  /** Steps left until everything is up to date. */
  get busy(): boolean { return this.at >= 0; }
  readonly size: number; private readonly sheets: THREE.WebGLRenderTarget[]; private readonly volume: THREE.WebGL3DRenderTarget; private readonly depth: THREE.DepthTexture; private frame: WebGLFramebuffer | null = null;
  private readonly mat: THREE.RawShaderMaterial; private readonly quad: THREE.Mesh; private readonly view = new THREE.Camera(); private readonly cam = new THREE.OrthographicCamera(); private at = -1; private again = false; private flip = 0; private k = 0; private known = -1;

  constructor(private readonly r: THREE.WebGLRenderer, private readonly shadows: Shadows, size: number) {
    this.size = size; const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false } as const;
    this.sheets = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(size, size, o)); this.volume = new THREE.WebGL3DRenderTarget(CELLS, CELLS, LAYERS, o); this.depth = new THREE.DepthTexture(size * 2, size * 2, THREE.UnsignedIntType);
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), u = <T>(value: T) => ({ value });
    this.mat = new THREE.RawShaderMaterial({ name: 'town light', glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; out vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
      uniforms: { tHeight: u(this.depth), tIn: u<THREE.Texture | null>(null), tCloud: u<THREE.Texture | null>(null), uMode: u(0), uStep: u(0), uTan: u(1), uSpan: u(1), uTop: u(0), uRange: u(1), uY: u(0), uSun: u(new THREE.Vector2()), uSunV: LIGHT.uSunDir, uCloudA: u(new THREE.Vector4()), uCloudB: u(new THREE.Vector4()), uCentre: u(new THREE.Vector2()) } });
    this.quad = new THREE.Mesh(g, this.mat); this.quad.frustumCulled = false; this.cam.matrixAutoUpdate = this.cam.matrixWorldAutoUpdate = false;
  }
  get material(): THREE.Material { return this.mat; }

  /** Something has changed: begin again, now or when the present round is over. */
  renew(): void { if (this.at < 0) this.at = 0; else this.again = true; }
  /** One small piece of work. Returns false when there was nothing to do. */
  step(): boolean {
    if (town.version !== this.known) { this.known = town.version; this.at = 0; this.again = false; } if (this.at < 0) return false; const U = this.mat.uniforms, n = Math.ceil(Math.log2(this.size)), span = town.half * 2;
    if (this.at === 0) { // from above
      const top = town.top, C = this.cam; C.left = C.bottom = -town.half; C.right = C.top = town.half; C.near = 0; C.far = top + 60; C.updateProjectionMatrix(); C.matrixWorld.makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)).setPosition(town.x, top, town.z); C.matrixWorldInverse.copy(C.matrixWorld).invert();
      this.frame ??= this.shadows.frameFor(this.depth); this.shadows.run(() => this.shadows.draw(C, this.frame!, this.size * 2, 2.5, this.solids), this.solids);
      const d = LIGHT.uSunDir.value, l = Math.hypot(d.x, d.z) || 1; U.uSun.value.set(d.x / l, d.z / l); U.uTan.value = Math.max(0.03, d.y) / Math.max(0.05, l); U.uSpan.value = span; U.uTop.value = top; U.uRange.value = top + 60; U.uCentre.value.set(town.x, town.z);
      this.draw(0, 2.2 / this.size, this.sheets[this.flip], null); this.k = 0;
    } else if (this.k < n) { const a = this.sheets[this.flip], b = this.sheets[1 - this.flip]; this.draw(1, 2 ** this.k / this.size, b, a.texture); this.flip = 1 - this.flip; this.k++; if (this.k === n) this.finish(); }
    else { // the volume, floor by floor
      const i = this.at - n - 1; if (i < LAYERS) { U.uY.value = town.top * ((i + 0.5) / LAYERS) ** 2; this.draw(3, 0, this.volume, this.sheets[2].texture, i); }
      if (i >= LAYERS - 1) { LIGHT.tVolume.value = this.volume.texture as THREE.Data3DTexture; this.at = this.again ? 0 : -1; this.again = false; return true; }
    }
    this.at++; return true;
  }
  /** The shadow heights are complete: put the clouds in and show them. */
  private finish(): void {
    const c = this.clouds, U = this.mat.uniforms, from = this.sheets[this.flip].texture; if (c) { U.tCloud.value = c.tex; U.uCloudA.value.copy(c.a); U.uCloudB.value.copy(c.b); }
    this.draw(c && LIGHT.uSunDir.value.y > 0.05 ? 2 : 1, c ? 0 : 2, this.sheets[2], from); LIGHT.tTown.value = this.sheets[2].texture;
    const s = 1 / (town.half * 2), bx = 0.5 - town.x * s, bz = 0.5 - town.z * s; if (LIGHT.uVolA.value.x !== s || LIGHT.uVolB.value.x !== bx || LIGHT.uVolB.value.z !== bz) LIGHT.tVolume.value = OPEN; LIGHT.uVolA.value.set(s, 1 / town.top, s); LIGHT.uVolB.value.set(bx, 0, bz);
  }
  private draw(mode: number, step: number, to: THREE.WebGLRenderTarget, from: THREE.Texture | null, layer = 0): void { const { r, mat } = this, was = r.getRenderTarget(), U = mat.uniforms; U.uMode.value = mode; U.uStep.value = step; U.tIn.value = from ?? this.sheets[1 - this.flip].texture; mat.uniformsNeedUpdate = true; r.setRenderTarget(to, layer); r.render(this.quad, this.view); r.setRenderTarget(was); }
  dispose(): void { for (const t of this.sheets) t.dispose(); this.volume.dispose(); this.depth.dispose(); this.mat.dispose(); }
}
