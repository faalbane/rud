/** Stars: opaque points of a pixel or two, drawn over the finished sky (four samples a pixel make them glide instead of flicker). Counts follow the real law of magnitudes: a handful of bright ones, thousands one can only just see, half of those along the Milky Way. */
import * as THREE from 'three';
import { AIR_AT } from './air.ts';

const VERT = /* glsl */ `attribute vec4 aStar; uniform mat3 uToBall; uniform vec3 uUp, uSun, uSunFlat, uSunE; uniform vec4 uMoon, uEye, uNight; uniform vec3 uLid; uniform float uCity, uPx; uniform sampler2D tAir; varying vec3 vC;
${AIR_AT}
void main() {
  float c = dot(position, uUp), el = asin(clamp(c, -1.0, 1.0)) + uEye.y, seen = smoothstep(0.004, 0.030, el) * step(uCity, 0.0) * step(dot(position, uMoon.xyz), sqrt(1.0 - 1.17 / (uMoon.w * uMoon.w))) * (1.0 - smoothstep(0.985, 0.9996, dot(position, uSun)) * 0.95), flux = aStar.w * seen * (1.0 + 1.5 * uNight.w); // an eye that has got used to the dark
  float size = 1.0 + 0.42 * log2(1.0 + flux * 4.0); vec3 h = position - c * uUp; vec4 air = textureLod(tAir, airAt(acos(clamp(dot(h, uSunFlat) / max(length(h), 1e-5), -1.0, 1.0)), el), 0.0);
  vC = aStar.rgb * flux * air.a / (size * size) + air.rgb * uSunE; // a star does not blend with what is behind it, so it brings along the light of the air it shines through; otherwise it would be a black dot in the blue line
  gl_PointSize = size * uPx; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * (position * uToBall), 1.0); gl_Position = seen > 0.0 ? vec4(p.xy, uLid.y < 1.0 ? p.w : p.w * (uLid.x - 2e-5), p.w) : vec4(2.0, 2.0, 2.0, 1.0); // at the end of the world, or just in front of the lid over a town (earth.ts)
}`;
/** Pole of the Milky Way in ball space; the same one is in earth.ts. */
const POLE = new THREE.Vector3(-0.0549, 0.4941, -0.8677), CORE = new THREE.Vector3(-0.8734, -0.4448, -0.1984);
export function makeStars(count: number, shared: Record<string, THREE.IUniform>): { mesh: THREE.Points; px: THREE.IUniform<number> } {
  let s = 4242; const r = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }, pos = new Float32Array(count * 3), col = new Float32Array(count * 4), v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const z = r() * 2 - 1, a = r() * Math.PI * 2, k = Math.sqrt(1 - z * z), band = i % 2 === 0; v.set(k * Math.cos(a), z, k * Math.sin(a));
    if (band) { v.addScaledVector(POLE, v.dot(POLE) * (Math.pow(r(), 2.2) * 0.55 - 1)); if (v.dot(CORE) < 0 && r() < 0.45) v.addScaledVector(CORE, -1.6 * v.dot(CORE)); v.normalize(); }
    const flux = Math.min(14, (band ? 0.055 : 0.080) * Math.pow(Math.max(r(), 1e-5), -0.72)), t = r(), c = t < 0.10 ? [1, 0.66, 0.42] : t < 0.30 ? [1, 0.85, 0.68] : t < 0.70 ? [1, 0.97, 0.95] : [0.70, 0.81, 1];
    pos.set([v.x, v.y, v.z], i * 3); col.set([c[0], c[1], c[2], flux], i * 4);
  }
  const g = new THREE.BufferGeometry(), px = { value: 1 }; g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aStar', new THREE.BufferAttribute(col, 4));
  const { uToBall, uUp, uSun, uSunFlat, uSunE, uMoon, uEye, uNight, uCity, uLid, tAir } = shared, m = new THREE.ShaderMaterial({ name: 'stars', uniforms: { uToBall, uUp, uSun, uSunFlat, uSunE, uMoon, uEye, uNight, uCity, uLid, tAir, uPx: px }, vertexShader: VERT, fragmentShader: 'varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }', transparent: true, blending: THREE.NoBlending, depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false });
  const mesh = new THREE.Points(g, m); mesh.frustumCulled = false; mesh.renderOrder = -998; /* right after the Earth and its black sky */ mesh.matrixAutoUpdate = false; mesh.name = 'stars'; return { mesh, px };
}
