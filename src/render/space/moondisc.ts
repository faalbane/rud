/** The Moon as seen from orbit: a thin bright crescent in the upper right, earthlight on the rest, and something on the dark part that it would be best not to stare at. */
import * as THREE from 'three';
import { ENV_UNIFORMS } from '../env.ts';
import { damp, loadMap, smoothstep } from './util.ts';
import moonUrl from './assets/moondisc.webp?url';

export function makeMoonDisc(sun: THREE.Vector3, aniso: number) {
  const g = new THREE.PlaneGeometry(2, 2), u = { ...ENV_UNIFORMS, uMap: { value: loadMap(moonUrl, { wrap: false, aniso }) }, uAt: { value: new THREE.Vector3(0.42, 0.24, -0.87) }, uSize: { value: 0.045 }, uLight: { value: new THREE.Vector3() }, uPull: { value: 0 }, uFade: { value: 1 } };
  const mat = new THREE.ShaderMaterial({ uniforms: u, depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `uniform vec3 uAt; uniform float uSize; varying vec2 vQ; void main() { vec4 c = projectionMatrix * vec4(mat3(viewMatrix) * uAt, 0.0); vec2 k = vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * uSize * 4.0; vQ = position.xy * 4.0; gl_Position = c.w <= 0.05 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(c.xy + position.xy * k, c.w, c.w); }`,
    fragmentShader: /* glsl */ `uniform sampler2D uMap; float sq(float x) { return x * x; } uniform vec3 uLight; uniform float uPull, uFade, uTime; varying vec2 vQ;
void main() { float r = length(vQ); vec3 c = vec3(0.0); float px = fwidth(r), a = 1.0 - smoothstep(1.0 - px, 1.0 + px * 0.5, r);
  if (a > 0.0) { vec3 n = vec3(vQ, sqrt(max(1.0 - r * r, 0.0))); vec2 uv = clamp((n.xy / sqrt(2.0 + 2.0 * n.z)) * 0.7071 * 0.985 + 0.5, 0.002, 0.998); vec2 m = vec2(uv.x / 3.0, uv.y);
    float al = texture2D(uMap, m).r; al = al * al * 2.2; vec2 sl = vec2(texture2D(uMap, m + vec2(0.33333, 0.0)).r, texture2D(uMap, m + vec2(0.66667, 0.0)).r) * 2.0 - 1.0;
    vec3 N = normalize(n - vec3(sl * 0.75, 0.0)); float mu = dot(n, uLight), nl = max(dot(N, uLight), 0.0) * smoothstep(-0.05, 0.08, mu), ls = nl / max(nl + max(N.z, 0.0), 0.06);
    c = vec3(1.0, 0.96, 0.90) * al * (ls * 1.3 + nl * 0.8) * (2.4 + 1.2 * uPull) + al * vec3(0.030, 0.045, 0.080) * (0.35 + 0.65 * n.z) * (1.0 + uPull);
    vec2 q = vQ - vec2(0.52, -0.16); float t = fract(uTime * 0.31), wink = exp(-sq((t - 0.12) / 0.030)) + 0.6 * exp(-sq((t - 0.30) / 0.018)); // nothing to see here
    c += (vec3(0.50, 0.24, 1.0) * exp(-dot(q, q) * 420.0) * 1.7 + vec3(0.10, 0.75, 0.62) * exp(-dot(q - 0.05, q - 0.05) * 900.0) * 0.5) * wink * (1.0 + 2.0 * uPull); }
  float h = max(r - 1.0, 0.0), side = 0.5 + 0.5 * dot(vQ / max(r, 1e-3), normalize(uLight.xy + 1e-4)); c += vec3(0.75, 0.82, 1.0) * (exp(-h * 5.0) * 0.050 * side * side + exp(-h * 1.8) * 0.030 * uPull) * (1.0 - a) * smoothstep(4.0, 2.4, r);
  gl_FragColor = vec4(c * uFade, a * uFade); }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 902; mesh.matrixAutoUpdate = false; let pull = 0; const right = new THREE.Vector3(), up = new THREE.Vector3(), at = u.uAt.value;
  return {
    mesh, reset() { pull = 0; },
    /** tli 0..1: it answers. */
    update(cam: THREE.PerspectiveCamera, tli: number, fade: number, dt: number): void {
      pull = damp(pull, tli, 5, dt); const hv = THREE.MathUtils.degToRad(29), hh = Math.atan(Math.tan(hv) * cam.aspect), az = Math.min(0.46, hh * 0.60), el = 0.235; // phones get it closer to the middle
      at.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)); u.uSize.value = (0.046 + 0.030 * smoothstep(0, 1, pull)) * Math.min(1, 0.55 + 0.35 * cam.aspect); u.uPull.value = pull; u.uFade.value = fade; mesh.visible = fade > 0.01;
      right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1); u.uLight.value.set(right.dot(sun) * 1.6, up.dot(sun) * 1.3, -0.42).normalize(); // a crescent, turned towards the real sun
    },
  };
}
