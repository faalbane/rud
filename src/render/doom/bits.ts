/** Small stuff: instanced boulders of crust and mantle, and thousands of sparks and glints. All motion is a function of time in the vertex shader. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { HASH_GLSL, lcg } from '../space/util.ts';
import type { Slices } from '../moon/geo.ts';
import { type DoomUniforms, LAVA_GLSL } from './globe.ts';

/** Shared drift law: a burst that brakes hard, then a creep that never quite stops. */
const DRIFT = /* glsl */ `float drift(float u, float A, float B) { return A * (1.0 - exp(-u / 0.75)) + B * (1.0 - exp(-u / 13.0)); }`;

const ROCK_VERT = /* glsl */ `attribute vec4 aFrom, aHow; uniform vec3 uCam, uSun, uHit; uniform vec4 uMoon; uniform float uT, uBreak; varying vec3 vP; varying vec3 vW; varying vec3 vO; varying vec3 vSee; flat varying vec3 vS; flat varying vec2 vC; ${HASH_GLSL}${DRIFT}
void main() {
  vec3 d = aFrom.xyz, r1 = h31(aHow.z * 917.0 + 1.0), r2 = h31(aHow.z * 311.0 + 5.0); float lunar = step(1.0, aHow.w), rel = fract(aHow.w), u = uT - uBreak - rel; if (u <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float D = drift(u, aHow.x, aHow.x * 0.55); vec3 c = mix(d * aFrom.w, uMoon.xyz + d * uMoon.w * aFrom.w, lunar) + d * D + (r1 - 0.5) * 0.35 * (1.0 - exp(-u / 2.0)) * aHow.x;
  vec3 ax = normalize(r2 - 0.5 + 1e-3); float an = r1.x * 6.28 + (1.0 + 4.0 * r2.x) * 1.4 * (1.0 - exp(-u / 1.4)) + u * (0.03 + 0.10 * r2.y), cs = cos(an), sn = sin(an);
  #define ROT(v) ((v) * cs + cross(ax, (v)) * sn + ax * dot(ax, (v)) * (1.0 - cs))
  #define UNROT(v) ((v) * cs - cross(ax, (v)) * sn + ax * dot(ax, (v)) * (1.0 - cs))
  vec3 s = aHow.y * mix(vec3(0.55), vec3(1.25), r1) * smoothstep(0.0, 0.12, u), p = position * s; c += ROT(p); vO = position; vP = p; vW = c; vS = UNROT(uSun); vSee = UNROT(uCam - c); vC = vec2(r2.z, lunar);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(c, 1.0);
}`;
const ROCK_FRAG = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform float uCool, uCore, uLava; varying vec3 vP; varying vec3 vW; varying vec3 vO; varying vec3 vSee; flat varying vec3 vS; flat varying vec2 vC; ${LAVA_GLSL}
void main() {
  vec3 N = normalize(cross(dFdx(vP), dFdy(vP))), V = normalize(vSee); if (dot(N, V) < 0.0) N = -N; vec2 a = texture(uNoise, vO * 0.35 + vC.x * 7.0).rg, b = texture(uNoise, vO * 1.1 + vC.x).rg;
  vec3 rock = mix(vec3(0.095, 0.075, 0.060), vec3(0.19, 0.18, 0.17), vC.y) * (0.45 + 1.1 * b.g), W = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(W, vW) > 0.0) W = -W;
  float hot = (0.10 + 0.34 * vC.x) * smoothstep(0.44, 0.62, a.r * 0.6 + b.r * 0.4 + 0.20 * dot(normalize(vO), normalize(vec3(vC.x - 0.5, 0.6, vC.x * 1.7 - 0.8)))) * uLava * (1.0 - 0.62 * uCool), r2 = dot(vW, vW);
  gl_FragColor = vec4(rock * (vec3(1.0, 0.95, 0.88) * max(dot(N, vS), 0.0) * 3.4 + vec3(0.010, 0.014, 0.025) + vec3(1.0, 0.42, 0.13) * uCore * (0.10 + 0.9 * max(dot(W, normalize(-vW)), 0.0)) * 1.5 / (0.25 + r2)) + lava(hot), 1.0);
}`;

const SPARK_VERT = /* glsl */ `attribute vec4 aFrom, aHow; uniform vec3 uCam, uHit, uRingN, uRingX; uniform vec4 uMoon; uniform float uT, uBreak, uHitT, uCool, uRingR, uPx; varying vec3 vC; ${HASH_GLSL}${DRIFT}${LAVA_GLSL}
void main() {
  vec3 d = aFrom.xyz, r = h31(aHow.z * 733.0 + 2.0), c, col; float kind = floor(aHow.w), rel = fract(aHow.w), u, size = aHow.y, gain = 1.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec3(0.0);
  if (kind < 0.5) { u = uT - uBreak - rel * 0.5; if (u <= 0.0) return; c = d * (aFrom.w + drift(u, aHow.x, aHow.x * 0.6)) + (r - 0.5) * 0.3 * (1.0 - exp(-u)); }
  else if (kind < 1.5) { u = uT - uHitT - rel * 0.6; if (u <= 0.0) return; vec3 o = normalize(uHit + (d - uHit * dot(d, uHit)) * (0.05 + 0.75 * r.x)); float hgt = aHow.x * (u * 0.62 - u * u * 0.16); if (hgt < -0.01) return; c = uHit + (o - uHit) * (0.4 + u * 0.7) + uHit * hgt; gain = exp(-u * 0.7); }
  else { u = uT - uBreak; if (u <= 0.0) return; vec3 y = cross(uRingN, uRingX); float a = rel * 6.2832 + 0.05 * u / (0.4 + aFrom.w); c = (uRingX * cos(a) + y * sin(a)) * uRingR * aFrom.w + uRingN * (r.y - 0.5) * 0.10 * uRingR * 0.5; size *= 0.8; }
  float cool = clamp(u * (0.10 + 0.55 * r.z), 0.0, 1.0), tw = 0.5 + 0.5 * sin(uT * (0.7 + 6.0 * r.y) + r.x * 40.0), glint = pow(tw, 24.0); col = lava((0.78 - 0.42 * cool) * (0.55 + 0.6 * r.x)) * (0.35 + 0.65 * (1.0 - cool)) * (0.35 + 0.65 * tw); // embers
  if (r.z > 0.62) col = col * 0.12 + vec3(1.0, 0.94, 0.86) * (0.10 + 9.0 * glint); // the rest are chips of rock, glass and sea ice catching the sun
  vec4 v = modelViewMatrix * vec4(c, 1.0); float px = size * 100.0 * uPx * projectionMatrix[1][1] / -v.z, big = clamp(px, 1.6, 22.0) ; gl_Position = projectionMatrix * v; gl_PointSize = big + 1.0; vC = col * gain * smoothstep(0.0, 0.05, u) * min(px * px / (big * big), 1.0) * mix(1.0, 0.25, smoothstep(5.0, 20.0, big));
}`;
const SPARK_FRAG = /* glsl */ `varying vec3 vC; void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; gl_FragColor = vec4(vC * exp(-r * 3.5) * 1.3, 1.0); }`;

export interface Bits { rocks: THREE.Mesh; sparks: THREE.Points }
export function* makeBits(u: DoomUniforms & Record<string, THREE.IUniform>, q: Quality): Slices<Bits> {
  const R = lcg(77), n = { low: 260, medium: 700, high: 1300, ultra: 2000 }[q.tier], g = new THREE.InstancedBufferGeometry();
  { // one jagged boulder; per-instance stretch and spin hide the repetition
    const b = new THREE.IcosahedronGeometry(1, q.tier === 'low' ? 1 : 2), p = b.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), cut = Array.from({ length: 11 }, () => new THREE.Vector4(R() - 0.5, R() - 0.5, R() - 0.5, 0.52 + 0.36 * R()));
    for (const c of cut) { v.set(c.x, c.y, c.z).normalize(); c.set(v.x, v.y, v.z, c.w); }
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const c of cut) { const d = v.x * c.x + v.y * c.y + v.z * c.z - c.w; if (d > 0) v.set(v.x - c.x * d, v.y - c.y * d, v.z - c.z * d); } p.setXYZ(i, v.x, v.y, v.z); }
    g.setAttribute('position', p); g.setIndex(b.index); yield;
  }
  const from = new Float32Array(n * 4), how = new Float32Array(n * 4), dir = (o: Float32Array, i: number, w: number) => { const z = R() * 2 - 1, a = R() * 6.2832, k = Math.sqrt(1 - z * z); o.set([k * Math.cos(a), k * Math.sin(a), z, w], i * 4); };
  for (let i = 0; i < n; i++) { const big = R(); dir(from, i, 0.55 + 0.45 * R()); how.set([0.15 + 2.1 * R() ** 1.7, 0.006 + 0.034 * big ** 5 + 0.008 * R(), R(), (i % 5 === 0 ? 1 : 0) + 0.3 * R()], i * 4); }
  g.setAttribute('aFrom', new THREE.InstancedBufferAttribute(from, 4)); g.setAttribute('aHow', new THREE.InstancedBufferAttribute(how, 4)); g.instanceCount = n;
  const rocks = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, vertexShader: ROCK_VERT, fragmentShader: ROCK_FRAG, toneMapped: false, side: THREE.DoubleSide })); rocks.frustumCulled = false; rocks.matrixAutoUpdate = false; rocks.name = 'rocks'; yield;

  const m = { low: 2600, medium: 6000, high: 11000, ultra: 16000 }[q.tier], f2 = new Float32Array(m * 4), h2 = new Float32Array(m * 4), pg = new THREE.BufferGeometry();
  for (let i = 0; i < m; i++) { const k = i % 10 < 6 ? 0 : i % 10 < 8 ? 1 : 2; dir(f2, i, k === 2 ? 0.35 + 0.66 * R() ** 0.6 : 0.6 + 0.4 * R()); h2.set([k === 1 ? 0.3 + 1.5 * R() ** 2 : 0.1 + 3.2 * R() ** 1.6, 0.005 + 0.013 * R() ** 4, R(), k + 0.999 * R()], i * 4); if (i % 2048 === 2047) yield; }
  pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m * 3), 3)); pg.setAttribute('aFrom', new THREE.BufferAttribute(f2, 4)); pg.setAttribute('aHow', new THREE.BufferAttribute(h2, 4));
  const sm = new THREE.ShaderMaterial({ uniforms: { ...u, uPx: { value: 540 } }, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending }), sparks = new THREE.Points(pg, sm);
  sparks.frustumCulled = false; sparks.matrixAutoUpdate = false; sparks.renderOrder = 5; sparks.name = 'sparks';
  sparks.onBeforeRender = (r) => { const t = r.getRenderTarget(); sm.uniforms.uPx.value = (t ? t.height : r.domElement.height) / 2; sm.uniformsNeedUpdate = true; };
  return { rocks, sparks };
}
