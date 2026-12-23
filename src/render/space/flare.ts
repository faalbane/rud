/** Sun glare: starburst and a few faint lens ghosts, occluded per frame by testing the scene depth around the sun in the vertex shader. */
import * as THREE from 'three';
import { fxMaterial, fxMesh } from './util.ts';

const KINDS = [[0, 0.62], [-0.35, 0.05], [-0.62, 0.10], [-1.15, 0.035], [-1.45, 0.17]] as const; // position along the sun-centre line, size (of screen height)
export function makeFlare(sun: THREE.IUniform, renderOrder: number): { mesh: THREE.Mesh; gain: THREE.IUniform; tint: THREE.IUniform; dip: THREE.IUniform } {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(KINDS.flatMap((k, i) => [i, k[0], k[1]])), 3)); g.instanceCount = KINDS.length;
  const gain = { value: 1 }, tint = { value: new THREE.Color(1, 0.93, 0.82) }, dip = { value: 0 };
  const mesh = fxMesh(g, fxMaterial({
    uniforms: { uSunF: sun, uGain: gain, uTint: tint, uDipF: dip },
    vertexShader: /* glsl */ `attribute vec3 aKind; uniform vec3 uSunF; uniform float uGain, uDipF; uniform sampler2D uSceneDepth; varying vec2 vQ; varying float vI; varying float vK;
void main() {
  vec4 c = projectionMatrix * vec4(mat3(viewMatrix) * uSunF, 0.0); vec2 s = c.xy / max(c.w, 1e-4); float asp = projectionMatrix[1][1] / projectionMatrix[0][0];
  float seen = 0.0; for (int i = 0; i < 9; i++) { vec2 o = vec2(float(i / 3) - 1.0, mod(float(i), 3.0) - 1.0) * vec2(0.008 / asp, 0.008); seen += step(0.99999, textureLod(uSceneDepth, clamp((s + o) * 0.5 + 0.5, 0.0, 1.0), 0.0).r); }
  float edge = 1.0 - smoothstep(0.92, 1.35, max(abs(s.x), abs(s.y))); vI = seen / 9.0 * edge * uGain * smoothstep(-0.004, 0.012, asin(uSunF.y) + uDipF); vQ = position.xy; vK = aKind.x;
  if (c.w <= 0.0 || vI < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = vec4(s * (aKind.x < 0.5 ? 1.0 : aKind.y) + position.xy * aKind.z * vec2(1.0 / asp, 1.0), 0.0, 1.0);
}`,
    fragmentShader: /* glsl */ `uniform vec3 uTint; varying vec2 vQ; varying float vI; varying float vK;
float sq(float x) { return x * x; } void main() {
  float r = length(vQ); if (r > 1.0) discard; vec3 c;
  if (vK < 0.5) { float a = atan(vQ.y, vQ.x) + 0.21;
    float rays = pow(abs(cos(a * 3.0)), 220.0) * 0.9 + pow(abs(cos(a * 7.0 + 0.6)), 90.0) * 0.22 + pow(abs(cos(a * 13.0 + 1.9)), 40.0) * 0.10; float f = (1.0 - r) * (1.0 - r);
    c = uTint * (rays * f * f * 0.55 / (0.05 + r) * 0.35 + f * f * f * 0.05 + 0.10 * exp(-sq((r - 0.42) / 0.012)) * 0.12);
    c += vec3(0.9, 0.35, 0.2) * exp(-sq((r - 0.435) / 0.012)) * 0.008 + vec3(0.2, 0.45, 0.9) * exp(-sq((r - 0.41) / 0.012)) * 0.008;
  } else { float a = atan(vQ.y, vQ.x), hex = r * cos(mod(a + 0.3, 1.0472) - 0.5236) * 1.12; float d = (1.0 - smoothstep(0.90, 0.99, hex)) * (0.45 + 0.55 * smoothstep(0.3, 0.98, hex));
    c = mix(vec3(0.10, 0.30, 0.24), mod(vK, 2.0) > 0.5 ? vec3(0.36, 0.15, 0.06) : vec3(0.08, 0.14, 0.34), 0.7) * d * 0.045; }
  gl_FragColor = vec4(c * vI, 0.0);
}`,
  }), renderOrder);
  return { mesh, gain, tint, dip };
}
