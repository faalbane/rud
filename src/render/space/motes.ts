import * as THREE from 'three';
import { fxMaterial, fxMesh, HASH_GLSL } from './util.ts';

/** Dust and ice that wraps around the camera. Stretched along the flight direction: the streaks ARE the speed. */
export function makeMotes(count: number) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aId', new THREE.InstancedBufferAttribute(new Float32Array(count).map((_, i) => i), 1)); g.instanceCount = count;
  const uniforms = { uCamP: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3(0, 0, -900) }, uAmt: { value: 1 }, uWarm: { value: 0 } };
  const mesh = fxMesh(g, fxMaterial({
    uniforms, vertexShader: /* glsl */ `${HASH_GLSL} attribute float aId; uniform vec3 uCamP, uVel; uniform vec2 uFxSize; uniform float uAmt; varying vec2 vQ; varying float vI; varying float vZ; varying float vHue;
const vec3 BOX = vec3(230.0, 170.0, 760.0);
void main() {
  vec3 r = h31(aId * 1.37 + 5.0), r2 = h31(aId * 3.11 + 9.0); vec3 rel = mod(r * BOX - uCamP, BOX) - BOX * vec3(0.5, 0.5, 0.86);
  float rad = length(rel.xy); rel.xy *= max(1.0, 9.0 / max(rad, 0.1)); vec3 a = uCamP + rel, dir = normalize(uVel); float sp = length(uVel);
  float len = sp * (0.012 + 0.034 * r2.x * r2.x), w = 0.018 + 0.05 * r2.y * r2.y; vec3 b = a + dir * len;
  vec4 va = viewMatrix * vec4(a, 1.0), vb = viewMatrix * vec4(b, 1.0); vec2 side = normalize(vec2(-(vb.y / vb.z - va.y / va.z), vb.x / vb.z - va.x / va.z) + 1e-6);
  vec4 v = mix(va, vb, position.y); float dist = -v.z, wpx = max(w, dist * 1.15 / (projectionMatrix[1][1] * uFxSize.y)); v.xy += side * position.x * wpx * vec2(-1.0, -1.0);
  vI = uAmt * (0.25 + 0.75 * r2.z) * min(1.0, w / wpx * 1.6 + 0.10) * smoothstep(3.0, 26.0, dist) * (1.0 - smoothstep(420.0, 640.0, -va.z)) * step(r.x * 0.0 + float(mod(aId, 97.0)) / 97.0, 0.35 + 0.65 * uAmt);
  vQ = position.xy; vZ = dist; vHue = r2.x; gl_Position = -va.z < 1.5 || -vb.z < 1.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v;
}`,
    fragmentShader: /* glsl */ `varying vec2 vQ; varying float vI; varying float vZ; varying float vHue; uniform float uWarm;
void main() { float e = 1.0 - vQ.x * vQ.x, l = smoothstep(0.0, 0.25, vQ.y) * (1.0 - vQ.y * 0.75); vec3 c = mix(mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.82, 0.62), vHue), vec3(1.0, 0.45, 0.16), uWarm); gl_FragColor = vec4(c * e * l * vI * 1.7 * rudSoft(vZ, 2.0), 0.0); }`,
  }), 60);
  return { mesh, uniforms };
}

