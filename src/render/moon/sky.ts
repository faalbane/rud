/** Black sky, hard little stars, and the Earth: far too large, half asleep, and looking slightly worried. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { loadMap } from '../space/util.ts';
import landUrl from '../space/assets/land.webp?url';
import cloudsUrl from '../space/assets/clouds.webp?url';
import lightsUrl from '../space/assets/lights.webp?url';
import { EARTH_DIR, lcg, SUN_AZ, SUN_POWER, type Shared } from './common.ts';

/** Angular radius of the Earth in radians (the real one manages 0.017). */
export const EARTH_SIZE = 0.142;
/** Where the light on it comes from: further round than the ground's sun, so that there is a night side to put cities on. */
const LIGHT = new THREE.Vector3(0.90, 0.17, 0.10).normalize();

const FRAG = /* glsl */ `varying vec3 vDir; uniform mat3 uTilt; uniform sampler2D uLand, uClouds, uLights, uCells; uniform vec3 uEarth, uLightE, uSunD; uniform float uSize, uT, uStars, uHint; float sq(float x) { return x * x; }
vec2 globe(vec3 n) { float lat = asin(clamp(n.y, -1.0, 1.0)), lon = atan(n.x, n.z); return vec2(lon * 0.185 * (0.55 + 0.45 * cos(lat)), -lat * 0.26); }
void main() {
  vec3 d = uTilt * normalize(vDir), col = vec3(0.0); float ca = dot(d, uEarth), ang = acos(clamp(ca, -1.0, 1.0)), px = length(fwidth(d)) * 0.8;
  // Milky Way: only where the ground is dark enough for eyes to have adapted
  if (uStars > 0.01) { vec3 mn = normalize(vec3(0.75, 0.42, 0.30)); float b = dot(d, mn); if (abs(b) < 0.5) { vec3 mx = normalize(cross(mn, vec3(0.0, 1.0, 0.0))); float l = atan(dot(d, mx), dot(d, cross(mn, mx)));
    float w1 = textureLod(uCells, vec2(l * 0.24, b * 0.55 + 0.2), 2.5).b, w2 = textureLod(uCells, vec2(l * 0.62 + 0.3, b * 1.5), 1.0).b; float band = exp(-sq((b + (w1 - 0.5) * 0.10) / 0.13)), rift = smoothstep(0.42, 0.80, w2 * 0.75 + w1 * 0.15 + 0.22 * exp(-sq(b / 0.045)));
    col += mix(vec3(0.018, 0.022, 0.040), vec3(0.055, 0.040, 0.034), exp(-l * l)) * band * (0.35 + w1) * (1.0 - 0.8 * rift) * 0.9 * uStars; } }
  // something over that ridge is switched on
  if (uHint > 0.0 && d.z < 0.0) col += (vec3(0.02, 0.30, 0.27) * exp(-max(d.y, 0.0) * 15.0) + vec3(0.17, 0.09, 0.30) * exp(-max(d.y, 0.0) * 7.0) * exp(-d.x * d.x * 30.0)) * exp(-d.x * d.x * 5.0) * uHint;
  if (ang < uSize * 1.9) {
    vec3 ex = normalize(cross(vec3(0.0, 1.0, 0.0), uEarth)), ey = cross(uEarth, ex); vec2 q = vec2(dot(d, ex), dot(d, ey)) / sin(uSize); float r = length(q), aa = px / uSize; vec3 L = vec3(dot(uLightE, ex), dot(uLightE, ey), -dot(uLightE, uEarth));
    // air: a thin bright skin on the day side
    float rim = dot(vec3(q / max(r, 1e-3), 0.0), L); vec3 halo = vec3(0.10, 0.34, 1.0) * exp(-max(r - 1.0, 0.0) * 30.0) * smoothstep(-0.35, 0.5, rim) * 1.7 + vec3(0.05, 0.15, 0.5) * exp(-max(r - 1.0, 0.0) * 5.5) * smoothstep(-0.7, 0.9, rim) * 0.22;
    float disc = smoothstep(1.0 + aa, 1.0 - aa, r); col *= 1.0 - disc;
    if (r < 1.0) {
      vec3 n = vec3(q, sqrt(max(1.0 - r * r, 0.0))); float mu = dot(n, L); vec3 g = vec3(n.x, n.y * 0.92 - n.z * 0.39, n.y * 0.39 + n.z * 0.92); float sp = 0.62 + 0.2 * sin(uT * 0.006); g.xz = mat2(cos(sp), sin(sp), -sin(sp), cos(sp)) * g.xz; vec2 uv = globe(g);
      vec2 cu = globe(g) * 1.35 + vec2(0.31 + uT * 0.0006, 0.12), sh = normalize(vec2(L.x, -L.y) + 1e-4) * 0.006; float h = (texture2D(uLand, uv + 0.18).r - 0.5) / 0.42; h *= abs(h) * 1.6; float cl = texture2D(uClouds, cu).r, c2 = texture2D(uClouds, cu + sh).r, cs = texture2D(uClouds, cu + sh * 1.6).r, soft = texture2D(uClouds, cu, 3.0).r; cl = clamp(cl * 1.15 + soft * 0.35 - 0.05, 0.0, 1.0);
      float land = smoothstep(-0.004, 0.010, h), ice = smoothstep(0.80, 0.93, abs(g.y) + (h - 0.1) * 0.5), dry = smoothstep(0.62, 0.05, abs(abs(g.y) - 0.38) * 2.2) * smoothstep(0.35, 0.6, texture2D(uLand, uv * 3.7).r);
      vec3 alb = mix(vec3(0.050, 0.095, 0.035), vec3(0.33, 0.23, 0.12), dry); alb = mix(alb, vec3(0.17, 0.14, 0.10), smoothstep(0.12, 0.35, h)); vec3 sea = mix(vec3(0.007, 0.030, 0.085), vec3(0.018, 0.11, 0.14), smoothstep(-0.12, 0.0, h)); alb = mix(mix(sea, alb, land), vec3(0.72, 0.78, 0.84), ice);
      float day = smoothstep(-0.05, 0.16, mu) * max(mu * 0.92 + 0.08, 0.0); vec3 warm = mix(vec3(1.0, 0.50, 0.22), vec3(1.0), smoothstep(0.0, 0.30, mu)), sun = warm * day * ${(SUN_POWER * 0.56).toFixed(2)};
      vec3 s = alb * sun * (1.0 - 0.65 * cs); vec3 hv = normalize(L + vec3(0.0, 0.0, 1.0)); s += (1.0 - land) * (1.0 - cl) * warm * day * (pow(max(dot(n, hv), 0.0), 60.0) * 1.3 + pow(max(dot(n, hv), 0.0), 9.0) * 0.12);
      s = mix(s, sun * (0.80 + 0.55 * (cl - c2)) * 0.62, cl * 0.95);
      // blue veil, thicker towards the limb
      float fz = pow(max(1.0 - n.z, 0.0), 2.6); s = mix(s, vec3(0.16, 0.42, 1.0) * day * 2.0, 0.16 + 0.62 * fz) + vec3(0.10, 0.35, 1.0) * fz * day * 0.6;
      float night = smoothstep(0.06, -0.12, mu); vec2 lu = uv * 2.0 + 0.11; float li = texture2D(uLights, lu, -0.8).r, lg = texture2D(uLights, lu, 2.5).r; vec3 city = mix(vec3(1.0, 0.50, 0.16), vec3(1.0, 0.84, 0.6), li) * (li * li * 4.4 + lg * lg * 3.2) * smoothstep(-0.01, 0.03, (texture2D(uLand, lu).r - 0.5) + 0.03);
      s += (city * (1.0 - cl * 0.7) + vec3(0.0035, 0.006, 0.014) * (1.0 + 3.0 * cl)) * night;
      col = mix(col, s, disc); halo *= 1.0 - disc;
    }
    col += halo;
  }
  float sa = acos(clamp(dot(d, uSunD), -1.0, 1.0)); col += vec3(1.0, 0.96, 0.90) * (160.0 * smoothstep(0.0098, 0.0080, sa) + 2.6 * exp(-sa * 46.0) + 0.20 * exp(-sa * 7.0));
  gl_FragColor = vec4(col, 1.0);
}`;
const VERT = /* glsl */ `varying vec3 vDir; void main() { vec2 p = position.xy; gl_Position = vec4(p, 1.0, 1.0); vec3 v = vec3((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0); vDir = (vec4(v, 0.0) * viewMatrix).xyz; }`;

export interface Sky { group: THREE.Group; size: THREE.IUniform; stars: THREE.IUniform; hint: THREE.IUniform; tilt: THREE.Matrix3 }
export function makeSky(S: Shared, q: Quality): Sky {
  const group = new THREE.Group(), tilt = new THREE.Matrix3(), size = { value: EARTH_SIZE }, stars = { value: 0 }, hint = { value: 0 }, half = q.tier === 'low', an = half ? 2 : 8, sunD = new THREE.Vector3(SUN_AZ.x, 0.40, SUN_AZ.y).normalize();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTilt: { value: tilt }, uLand: { value: loadMap(landUrl, { aniso: an, half }) }, uClouds: { value: loadMap(cloudsUrl, { aniso: an, half }) }, uLights: { value: loadMap(lightsUrl, { aniso: an, half }) }, uEarth: { value: EARTH_DIR }, uLightE: { value: LIGHT }, uSunD: { value: sunD }, uSize: size, uT: S.uT, uStars: stars, uHint: hint, uCells: S.uCells }, vertexShader: VERT, fragmentShader: FRAG, depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false }));
  m.frustumCulled = false; m.renderOrder = 900; group.add(m);

  const count = q.tier === 'low' ? 1300 : 3200, r = lcg(4242), pos = new Float32Array(count * 3), col = new Float32Array(count * 4), v = new THREE.Vector3(), n = new THREE.Vector3(0.75, 0.42, 0.30).normalize();
  for (let i = 0; i < count; i++) { const y = r() * 1.12 - 0.12, a = r() * Math.PI * 2, k = Math.sqrt(Math.max(0, 1 - y * y)); v.set(k * Math.cos(a), y, k * Math.sin(a)); if (i % 3 === 0) v.addScaledVector(n, -v.dot(n) * (0.72 + 0.28 * r())).normalize(); pos.set([v.x, v.y, v.z], i * 3); const t = r(); col.set([...(t < 0.12 ? [1, 0.68, 0.42] : t < 0.3 ? [1, 0.86, 0.7] : t < 0.72 ? [0.95, 0.96, 1] : [0.66, 0.78, 1]), Math.min(24, 0.35 * Math.max(r(), 1e-4) ** -0.62)], i * 4); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('aStar', new THREE.BufferAttribute(col, 4));
  const px = { value: 1 }, sm = new THREE.ShaderMaterial({ uniforms: { uPx: px, uStars: stars, uSize: size, uEarth: { value: EARTH_DIR } }, depthWrite: false, blending: THREE.AdditiveBlending, transparent: false, toneMapped: false,
    vertexShader: /* glsl */ `attribute vec4 aStar; uniform float uPx, uStars, uSize; uniform vec3 uEarth; varying vec3 vC; void main() { gl_Position = (projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0)).xyww; float s = aStar.w, size = clamp(1.5 + sqrt(s) * 0.6, 1.8, 4.6) * uPx; gl_PointSize = size; vC = aStar.rgb * s * mix(0.10, 0.55, uStars) / (0.6 + 0.16 * size * size / (uPx * uPx)); if (dot(position, uEarth) > cos(uSize * 1.03)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: 'varying vec3 vC; void main() { vec2 q = (gl_PointCoord - 0.5) * 2.0; float r2 = dot(q, q); gl_FragColor = vec4(vC * exp(-r2 * 5.0) * 1.9 * step(r2, 1.0), 1.0); }' });
  const p = new THREE.Points(sg, sm); p.frustumCulled = false; p.renderOrder = 901; p.onBeforeRender = (rn) => { const t = rn.getRenderTarget(); px.value = Math.max(0.8, (t ? t.height : rn.domElement.height) / 900); sm.uniformsNeedUpdate = true; }; group.add(p);
  return { group, size, stars, hint, tilt };
}
