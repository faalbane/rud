import * as THREE from 'three';
import { lcg } from './util.ts';

/** Star field as additive points at the far plane. Counts follow a real magnitude law; a third hug the Milky Way plane. */
export function makeStars(count: number, renderOrder: number, uniforms: { uDip: THREE.IUniform; uFade: THREE.IUniform; uSunO: THREE.IUniform; uTilt: THREE.IUniform }): THREE.Points {
  const r = lcg(4242), pos = new Float32Array(count * 3), col = new Float32Array(count * 4), v = new THREE.Vector3(), n = new THREE.Vector3(0.62, 0.55, 0.56).normalize();
  for (let i = 0; i < count; i++) {
    const z = r() * 2 - 1, a = r() * Math.PI * 2, k = Math.sqrt(1 - z * z); v.set(k * Math.cos(a), z, k * Math.sin(a));
    if (i % 3 === 0) { v.addScaledVector(n, -v.dot(n) * (0.72 + 0.28 * r())).normalize(); }
    pos.set([v.x, v.y, v.z], i * 3);
    const flux = Math.min(26, 0.35 * Math.pow(Math.max(r(), 1e-4), -0.62)), t = r(); // power law: few bright, many faint
    const c = t < 0.12 ? [1, 0.68, 0.42] : t < 0.3 ? [1, 0.86, 0.7] : t < 0.72 ? [0.95, 0.96, 1] : [0.66, 0.78, 1];
    col.set([c[0], c[1], c[2], flux], i * 4);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aStar', new THREE.BufferAttribute(col, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uPx: { value: 1 } }, transparent: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */ `attribute vec4 aStar; uniform float uDip, uFade, uPx; uniform vec3 uSunO; uniform vec2 uTilt; varying vec3 vC; varying float vR;
void main() { vec3 d = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * vec3(d.x, d.y * uTilt.y - d.z * uTilt.x, d.y * uTilt.x + d.z * uTilt.y), 1.0); gl_Position = p.xyww;
  float e = asin(clamp(d.y, -1.0, 1.0)) + uDip, s = aStar.w; float vis = smoothstep(0.015, 0.16, e) * uFade * (1.0 - 0.85 * smoothstep(0.80, 0.98, dot(d, uSunO)));
  float size = clamp(1.7 + sqrt(s) * 0.62, 2.0, 5.0) * uPx; vR = size; gl_PointSize = vis < 0.01 ? 0.0 : size; vC = aStar.rgb * s * vis * 0.55 / (0.6 + 0.16 * size * size / (uPx * uPx)); if (vis < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: /* glsl */ `varying vec3 vC; varying float vR; void main() { vec2 q = (gl_PointCoord - 0.5) * 2.0; float r2 = dot(q, q); gl_FragColor = vec4(vC * (exp(-r2 * 5.5) * 1.9) * step(r2, 1.0), 1.0); }`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = renderOrder; p.matrixAutoUpdate = false;
  p.onBeforeRender = (rn) => { const t = rn.getRenderTarget(); m.uniforms.uPx.value = Math.max(0.8, (t ? t.height : rn.domElement.height) / 900); m.uniformsNeedUpdate = true; };
  return p;
}
