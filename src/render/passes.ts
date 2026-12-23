/**
 * Frame structure, owned by engine.ts:
 *   1. Layer 0 (opaque + alpha-tested, shadowed) -> colour in ten bits per channel + depth texture. Shaders write linear HDR; the engine appends the encoding
 *      (light/encode.ts), so nothing in this layer may be blended additively. Alpha: 1, or 1 - mirror strength on wet ground and water.
 *   2. LAYER_FX (all blended stuff: smoke, fire, flames, plasma, clouds, rings, glows, glass sparkle) -> separate half-float buffer,
 *      cleared to (0,0,0,0), PREMULTIPLIED alpha (rgb = emitted+scattered light, a = opacity; pure additive = a 0), possibly at half
 *      resolution. That buffer has NO depth attachment: materials must set depthTest:false, depthWrite:false and fade against
 *      the scene themselves with rudSoft(). Blending: CustomBlending, One / OneMinusSrcAlpha (use fxBlending()).
 *   3. Post chain (post.ts): occlusion, FX over scene, bloom, exposure, tone map, sharpening.
 * LAYER_MIRROR marks what the street reflections see; the engine sets it. userData.mirror = false keeps a mesh (or a group) out of them, isMirror(camera) tells onBeforeRender which of the two is being drawn.
 * LAYER_FX objects render in renderOrder then submission order; sort back-to-front yourselves inside a draw.
 */
import * as THREE from 'three';

export const LAYER_FX = 1, LAYER_MIRROR = 2;
export const isMirror = (c: THREE.Camera): boolean => c.layers.mask === 1 << LAYER_MIRROR;

export const DEPTH_UNIFORMS = {
  uSceneDepth: { value: null as THREE.Texture | null },
  uNearFar: { value: new THREE.Vector2(1, 30000) },
  /** Size in pixels of the buffer FX is being rendered into. */
  uFxSize: { value: new THREE.Vector2(1, 1) },
};

export const DEPTH_GLSL = /* glsl */ `
uniform highp sampler2D uSceneDepth; uniform vec2 uNearFar; uniform vec2 uFxSize;
/** Distance along the view axis of the opaque scene at this fragment. */
float rudSceneZ() {
  float d = texture2D(uSceneDepth, gl_FragCoord.xy / uFxSize).r;
  return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
}
/** Soft-particle factor: 0 when behind the scene, 1 when 'range' metres in front. viewZ is positive distance along view axis. */
float rudSoft(float viewZ, float range) { return clamp((rudSceneZ() - viewZ) / range, 0.0, 1.0); }
`;

export function fxBlending(m: THREE.Material): void {
  m.transparent = true; m.depthTest = false; m.depthWrite = false;
  m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
}
