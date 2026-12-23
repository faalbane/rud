/** One tileable noise texture, made on the GPU at load: detail for billows the flipbooks are too coarse for, and grain for shock fronts. RG = warp vector, B = cauliflower lobes, A = wisps. */
import * as THREE from 'three';

const FRAG = /* glsl */ `
varying vec2 v;
vec2 h2(vec2 p, float n, float s) { p = mod(p, n) + s; vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float grad(vec2 p, float n, float s) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float r[4];
  for (int k = 0; k < 4; k++) { vec2 o = vec2(float(k & 1), float(k >> 1)); float a = h2(i + o, n, s).x * 6.2832; r[k] = dot(vec2(cos(a), sin(a)), f - o); }
  return mix(mix(r[0], r[1], u.x), mix(r[2], r[3], u.x), u.y) * 1.5;
}
float fbm(vec2 p, float n, float s) { float a = 0.5, t = 0.0; for (int i = 0; i < 4; i++) { t += a * grad(p * n, n, s + float(i) * 17.0); n *= 2.0; a *= 0.55; } return t; }
/** Round lobes with creases between them, like the surface of a fireball. */
float lobes(vec2 p, float n, float s) { vec2 i = floor(p * n), f = p * n - i; float d = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)), c = o + 0.15 + 0.7 * h2(i + o, n, s) - f; d = min(d, dot(c, c)); } return 1.0 - sqrt(d); }
void main() {
  vec2 w = vec2(fbm(v, 4.0, 3.0), fbm(v, 4.0, 91.0)), q = v + w * 0.05;
  float b = lobes(q, 5.0, 7.0) * 0.5 + lobes(q + 0.31, 11.0, 23.0) * 0.32 + lobes(q + 0.73, 23.0, 41.0) * 0.18;
  gl_FragColor = vec4(0.5 + w * 0.9, clamp(b * 1.5 - 0.2, 0.0, 1.0), clamp(0.5 + 1.1 * fbm(q, 8.0, 133.0), 0.0, 1.0));
}`;

export function makeNoise(renderer: THREE.WebGLRenderer): THREE.Texture {
  const rt = new THREE.WebGLRenderTarget(256, 256, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), old = renderer.getRenderTarget(); quad.frustumCulled = false;
  renderer.setRenderTarget(rt); renderer.render(quad, new THREE.Camera()); renderer.setRenderTarget(old); mat.dispose(); quad.geometry.dispose(); return rt.texture;
}
