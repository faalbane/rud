/** City light on the ground: every sign, street and window paints a soft disc into a small top-down map, which the ground, the hulls and the mist all read. */
import * as THREE from 'three';
import type { LunarLayout } from '../../types.ts';
import { HASH, REACH, type Shared, shared, WAVE_SPEED } from './common.ts';
import type { Pool } from './geo.ts';
import { offscreen, Once } from './tiles.ts';

/** How much light a site still gives, given what has happened to it. */
export const powerGlsl = (slots: number) => /* glsl */ `uniform vec4 uHit[${slots}]; uniform float uPow[${slots}];
float powerOf(int id, vec2 c, vec4 core, vec4 wave, float now) { float w = wave.x < 0.0 ? -1.0 : wave.x - length(c - core.xz) / ${WAVE_SPEED.toFixed(1)}, t = id == ${slots - 1} ? w : now - uHit[id].x, k = uPow[id]; if (id == ${slots - 1} && t < 0.0) k = wave.z * smoothstep(uWake, uWake + 420.0, c.y);
  if (wave.x >= 0.0) k *= 1.0 + 1.3 * exp(-w * w * 9.0); if (t > 0.0) k *= exp(-t * 1.3) * step(0.35, fract(sin(floor(now * 19.0) + c.x) * 4375.5) + exp(-t * 2.0) * 0.5); return k; }`;

export class GlowMap {
  readonly target: THREE.WebGLRenderTarget; private scene = new THREE.Scene(); private cam = new THREE.Camera(); private last = -1; /** Its program, for whoever builds them ahead. */ readonly work: Once;
  constructor(L: LunarLayout, S: Shared, pools: readonly Pool[]) {
    const z0 = REACH.NORTH(L) - 40, z1 = L.terminatorZ + 160, w = 160, h = Math.round((w * (z1 - z0)) / (2 * REACH.X + 160)), X = REACH.X + 80;
    this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    S.uGlowBox.value.set(-X, z0, 1 / (2 * X), 1 / (z1 - z0)); S.uGlow.value = this.target.texture;
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(pools.flatMap((p) => [p.x, p.z, p.r, p.hue])), 4)); g.setAttribute('aQ', new THREE.InstancedBufferAttribute(new Float32Array(pools.flatMap((p) => [p.gain, p.id])), 2)); g.instanceCount = pools.length;
    const { uGlow: _, ...u } = shared(S); void _;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false,
      vertexShader: /* glsl */ `${HASH} uniform vec4 uGlowBox, uCore, uWave; uniform float uT, uWake; ${powerGlsl(S.slots)} attribute vec4 aP; attribute vec2 aQ; varying vec2 vQ; varying vec3 vC; void main() { vQ = position.xy; float k = powerOf(int(aQ.y + 0.5), aP.xy, uCore, uWave, uT); if (aP.w > 1.5 && aP.w < 2.5) k *= 0.78 + 0.22 * uWave.y; vC = pal(aP.w) * aQ.x * k; vec2 c = (aP.xy + position.xy * aP.z - uGlowBox.xy) * uGlowBox.zw; gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0); }`,
      fragmentShader: 'varying vec2 vQ; varying vec3 vC; void main() { float d2 = dot(vQ, vQ); if (d2 > 1.0) discard; float f = (1.0 - d2); gl_FragColor = vec4(vC * f * f / (1.0 + d2 * 9.0), 1.0); }' }));
    m.frustumCulled = false; this.scene.add(m); this.work = new Once('glow map', this.scene, this.cam, this.target, m, (r) => offscreen(r, this.target, this.scene, this.cam));
  }
  /** A calm town is redrawn a few times a second; one that is coming apart, every frame. */
  update(r: THREE.WebGLRenderer, time: number, urgent: boolean): void { if (!urgent && this.last >= 0 && time - this.last < 0.12 && time >= this.last) return; this.last = time; offscreen(r, this.target, this.scene, this.cam); }
  reset(): void { this.last = -1; }
}
