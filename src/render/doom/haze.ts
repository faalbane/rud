/** The blended half of the apocalypse, two draws on the FX layer: a raymarched dust and fire volume with light shafts leaving through the real cracks, and one
 * full-screen pass of analytic optics (air, the shed atmosphere, the ejecta ring, core glare, flash, lens). Space units: planet radius = 1. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { LAYER_FX } from '../passes.ts';
import { fxMaterial, fxMesh, loadMap, screenTriangle } from '../space/util.ts';
import cloudTileUrl from '../space/assets/cloudtile.webp?url';
import { type DoomUniforms, LAVA_GLSL } from './globe.ts';

const VOLUME = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform sampler2D uGaps; uniform vec3 uCam, uSun, uHit; uniform float uT, uFront, uCore, uReach, uGas, uHot, uShaft, uPlume, uCoreR, uSunk; varying vec3 vP; varying float vZ; ${LAVA_GLSL}
float sq(float x) { return x * x; }
float jitter() { vec2 p = floor(gl_FragCoord.xy), b = mod(p, 2.0); return 0.36 + 0.28 * fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 ro = uCam, v = vP - ro; float len = length(v); vec3 rd = v / len; float b = dot(ro, rd), D = b * b - dot(ro, ro) + uReach * uReach; if (D <= 0.0) discard; D = sqrt(D);
  float sc = rudSceneZ() * len / max(vZ, 1e-3), t0 = max(-b - D, 0.05), t1 = min(-b + D, sc); if (t1 <= t0) discard;
  float dt = (t1 - t0) / float(STEPS), t = t0 + dt * jitter(), T = 1.0; vec3 L = vec3(0.0); float grow = 1.0 / mix(1.0, uReach, 0.85);
  for (int i = 0; i < STEPS; i++, t += dt) {
    vec3 p = ro + rd * t; float r = length(p); if (r > uReach || r < uCoreR * 0.8) continue; vec3 d = p / r, e = vec3(0.0); float sig = 0.0, k = r / uReach;
    float gap = texture2D(uGaps, disc(d)).r;
    if (uGas > 0.0) { // ejecta: streamers drawn out along the radius, bright at the root, sunlit dust at the tips
      vec3 q = d * 1.05 + vec3(0.0, uT * 0.002, 0.0) - d * r * 0.10; float n = texture(uNoise, q).r, m = texture(uNoise, d * 3.1 + r * 0.42).r, f = n * 0.60 + m * 0.40;
      float prof = smoothstep(1.0, 0.45, k + (n - 0.5) * 0.7), rho = smoothstep(0.50, 0.74, f) * prof * uGas / (0.35 + r * r);
      if (rho > 0.002) {
        float up = smoothstep(0.50, 0.74, texture(uNoise, q + uSun * 0.05).r * 0.60 + m * 0.40), sunlit = clamp(0.55 + (rho / max(prof * uGas, 0.05) * (0.35 + r * r) - up) * 0.9, 0.05, 1.0);
        float hot = uHot * exp(-(r - uCoreR) * 1.5) * (0.35 + 1.0 * m); sig += rho * 4.0;
        e += rho * 4.0 * (vec3(0.30, 0.235, 0.20) * sunlit * 1.5 + vec3(1.0, 0.33, 0.08) * uCore * (0.3 + 0.9 * gap) * 0.34 / (0.12 + r * r) + lava(hot));
      }
      e += vec3(1.0, 0.36, 0.10) * uCore * exp(-r * 2.6) * 0.30 * uGas;
    }
    // shafts: whatever leaves the core leaves through the cracks
    float shaft = pow(gap, 5.0) * uShaft * smoothstep(0.98, 1.04, r) * exp(-(r - 1.0) * 2.6) * smoothstep(1.0, 0.6, k) / (r * r) * smoothstep(0.1, 0.7, uFront - acos(clamp(dot(d, uHit), -1.0, 1.0)));
    e += mix(vec3(1.0, 0.70, 0.38), vec3(1.0, 0.38, 0.12), smoothstep(1.0, 1.7, r)) * shaft * (0.45 + 0.9 * texture(uNoise, d * 2.1 + r * 0.05).r) * 2.4;
    if (uPlume > 0.0) { // what the hit threw up: a leaning crown with fire at the root
      float c = dot(d, uHit), a = acos(clamp(c, -1.0, 1.0)), hgt = r - 1.0, w = 0.10 + uPlume * 0.42, rim = exp(-sq((a - w - hgt * 0.55) / (0.05 + 0.10 * uPlume))), top = smoothstep(0.42 * uPlume + 0.04, 0.10 * uPlume, hgt);
      float n = texture(uNoise, p * 1.7 + uHit * uPlume * -0.6).r, m = texture(uNoise, p * 5.1).r, rho = max(rim * 0.9 + exp(-a * a / (w * w)) * 0.35 * uSunk, 0.0) * top * step(0.0, hgt) * smoothstep(0.36, 0.72, n * 0.6 + m * 0.4) * (1.0 - smoothstep(0.75, 1.0, uPlume));
      sig += rho * 16.0; e += rho * 16.0 * (vec3(0.50, 0.40, 0.33) * max(dot(d, uSun) * 0.7 + 0.4, 0.05) * 1.6 + lava((0.46 - hgt * 1.1) * (1.0 - uPlume * 0.8) * (0.45 + 0.9 * m)));
    }
    L += T * e * dt; T *= exp(-sig * dt); if (T < 0.02) break;
  }
  gl_FragColor = vec4(min(L, vec3(40.0)), 1.0 - T); if (T > 0.998 && max(L.r, L.g) < 0.002) discard;
}`;

const OPTICS = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform sampler2D uTile; uniform vec3 uCam, uSun, uHit, uRingN, uRingX; uniform float uT, uFront, uCore, uShed, uShedR, uRing, uRingR, uGlare, uAsp, uAirOn, uHalo; uniform vec4 uStarA, uStarB; varying vec3 vDir; varying vec2 vS; varying vec3 vF; ${LAVA_GLSL}
float sq(float x) { return x * x; }
/** Photographed point of light: hot disc, spikes, a wide veil. s = xy screen (ndc) and gain, w = size. */
vec3 star(vec4 s, vec3 tint) {
  if (s.z <= 0.0) return vec3(0.0); vec2 d = (vS - s.xy) * vec2(uAsp, 1.0); float r = length(d) / s.w, a = atan(d.y, d.x);
  vec2 q1 = vec2(dot(d, vec2(0.82, 0.57)), dot(d, vec2(-0.57, 0.82))) / s.w, q2 = vec2(dot(d, vec2(0.42, -0.91)), dot(d, vec2(0.91, 0.42))) / s.w; // two hair-thin diffraction spikes, constant width
  float spikes = exp(-abs(q1.y) * 130.0) * exp(-abs(q1.x) * 3.0) + 0.7 * exp(-abs(q2.y) * 130.0) * exp(-abs(q2.x) * 3.8), rays = pow(0.5 + 0.5 * cos(a * 9.0 + 0.7) * cos(a * 14.0 - 1.1), 3.0);
  return s.z * (tint * (3.0 * exp(-r * r * 90.0) + (0.10 + 0.05 * rays) / (0.02 + r * r * 5.0) * exp(-r * 2.2) + spikes * 0.9) + vec3(0.30, 0.52, 1.0) * exp(-abs(d.y) / (0.007 * s.w)) * exp(-abs(d.x) / (0.7 * s.w)) * 0.45);
}
void main() {
  vec3 rd = normalize(vDir), ro = uCam, L = vec3(0.0); float far = rudSceneZ(), b = -dot(ro, rd), h = sqrt(max(dot(ro, ro) - b * b, 0.0)); vec3 pt = ro + rd * b, pn = pt / max(h, 1e-3); float zs = 100.0 * dot(rd, normalize(vF)); // unit ray length to scene depth
  float open = smoothstep(0.98, 1.02, far / max((b - 0.20) * zs, 1.0)); // nothing solid before the closest approach
  if (uAirOn > 0.0 && b > 0.0) { // air standing over the limb
    float al = max(h - 1.0, 0.0), mu = dot(pn, uSun), x = uFront - acos(clamp(dot(pn, uHit), -1.0, 1.0)), left = 1.0 - smoothstep(-0.05, 0.12, x);
    vec3 thin = exp(-al / vec3(0.0085, 0.0125, 0.0185)) * vec3(0.55, 0.85, 1.35) + exp(-al / 0.060) * vec3(0.012, 0.035, 0.085);
    L += thin * (sunAt(mu + 0.12) * (0.25 + 0.75 * smoothstep(-0.2, 0.6, mu)) + vec3(0.02, 0.03, 0.05)) * 1.15 * left * uAirOn * open * smoothstep(0.984, 1.0, h);
    float lit = exp(-sq((x - 0.05) / 0.10)) * smoothstep(0.05, 0.3, uFront) * (1.0 - smoothstep(3.0, 3.3, uFront)); L += vec3(2.6, 1.15, 0.42) * exp(-al / 0.022) * lit * open * smoothstep(0.984, 1.0, h) * 1.6; // the front seen edge-on, rolling over the limb
  }
  if (uShed > 0.002) { // the atmosphere, leaving: a thin bright-rimmed bubble torn open by the blast
    float w = uShedR * 0.05, a = sqrt(max(uShedR * uShedR - h * h, 0.0)), c = sqrt(max((uShedR - w) * (uShedR - w) - h * h, 0.0)), path = (a - c) / w;
    if (a > 0.0) {
      vec3 p1 = normalize(ro + rd * (b - a)), p2 = normalize(ro + rd * (b + a)); float n1 = texture(uNoise, p1 * 0.9 + 0.2).r * 0.65 + texture(uNoise, p1 * 3.3).r * 0.35, n2 = texture(uNoise, p2 * 0.9 + 0.2).r * 0.65 + texture(uNoise, p2 * 3.3).r * 0.35;
      float f1 = smoothstep(0.42, 0.72, n1), f2 = smoothstep(0.42, 0.72, n2) * step((b + a) * zs, far); vec3 cA = mix(vec3(0.16, 0.42, 1.0), vec3(0.62, 0.24, 0.85), smoothstep(0.35, 0.75, n1)), cB = mix(cA, vec3(1.0, 0.42, 0.14), 0.45);
      float rim = smoothstep(0.90, 1.0, h / uShedR); L += (cA * f1 + cB * f2 * 0.7) * path * uShed * 0.20 + vec3(0.45, 0.72, 1.0) * rim * path * uShed * 0.07 * (0.4 + f1);
    }
  }
  if (uRing > 0.002) { // the ring: a sheet of ejecta in one plane, leading edge brightest
    float den = dot(rd, uRingN), t = -dot(ro, uRingN) / (abs(den) < 1e-4 ? 1e-4 : den); vec3 p = ro + rd * t; float r = length(p);
    if (t > 0.0 && r < uRingR * 1.15) {
      vec3 y = cross(uRingN, uRingX); vec2 q = vec2(dot(p, uRingX), dot(p, y)) / max(r, 1e-4); float x = r / uRingR, ang = atan(q.y, q.x) * 0.159155, s1 = textureLod(uTile, vec2(ang * 2.0, x * 0.05 + 0.1), 1.0).r, s2 = textureLod(uTile, vec2(ang * 9.0, x * 0.16 + 0.5), 2.0).r, s = s1 * 0.45 + s2 * 0.55, body = smoothstep(0.30, 0.62, s1);
      float edge = exp(-sq((x - 0.975 - (s1 - 0.5) * 0.012) / 0.007)) * (0.18 + 0.82 * body) * (0.55 + 0.6 * s2), sheet = smoothstep(0.20, 0.97, x) * smoothstep(1.0, 0.955, x) * smoothstep(0.40, 0.80, s) * (0.2 + 0.8 * body), vis = smoothstep(-0.03, 0.03, (far - t * zs) * 0.01), graze = min(1.0 / (abs(den) + 0.12), 4.0);
      L += (vec3(1.0, 0.70, 0.44) * edge * 2.2 + mix(vec3(1.0, 0.34, 0.09), vec3(0.72, 0.42, 0.30), x) * sheet * 0.9) * uRing * vis * graze * 0.55;
    }
  }
  L += vec3(1.0, 0.43, 0.14) * uHalo * (0.22 * exp(-h * h * 2.2) + 0.05 * exp(-h * 1.1)) + vec3(1.0, 0.80, 0.55) * uGlare * 0.45 * exp(-h * h * 9.0);
  L += star(uStarA, vec3(1.0, 0.93, 0.84)) + star(uStarB, vec3(1.0, 0.78, 0.52));
  if (uGlare > 0.01) for (int i = 0; i < 4; i++) { // lens ghosts of the core
    float fi = float(i), k = -0.45 - fi * 0.42, sz = 0.07 + 0.05 * fract(fi * 2.6); vec2 d = (vS - uStarB.xy * k) * vec2(uAsp, 1.0); float r = length(d) / sz, a = atan(d.y, d.x), hex = r * cos(mod(a + 0.3, 1.0472) - 0.5236) * 1.1;
    L += (1.0 - smoothstep(0.9, 1.0, hex)) * (0.4 + 0.6 * smoothstep(0.3, 1.0, hex)) * mix(vec3(1.0, 0.45, 0.16), vec3(0.25, 0.55, 0.9), fract(fi * 0.5)) * 0.022 * uGlare;
  }
  gl_FragColor = vec4(L, 0.0); if (max(max(L.r, L.g), L.b) < 0.0008) discard;
}`;

export interface Haze { group: THREE.Group; u: Record<string, THREE.IUniform>; volume: THREE.Mesh; optics: THREE.Mesh }
export function makeHaze(base: DoomUniforms, gaps: THREE.Texture, q: Quality): Haze {
  const u: Record<string, THREE.IUniform> = {
    ...base, uGaps: { value: gaps }, uTile: { value: loadMap(cloudTileUrl) }, uReach: { value: 1.5 }, uGas: { value: 0 }, uHot: { value: 0 }, uShaft: { value: 0 }, uPlume: { value: 0 }, uSunk: { value: 1 },
    uShed: { value: 0 }, uShedR: { value: 1 }, uRing: { value: 0 }, uRingR: { value: 1 }, uRingN: { value: new THREE.Vector3(0.28, 0.90, 0.34).normalize() }, uRingX: { value: new THREE.Vector3(1, 0, 0) },
    uGlare: { value: 0 }, uHalo: { value: 0 }, uAsp: { value: 16 / 9 }, uAirOn: { value: 1 }, uStarA: { value: new THREE.Vector4(0, 0, 0, 1) }, uStarB: { value: new THREE.Vector4(0, 0, 0, 1) },
  };
  const N = u.uRingN.value as THREE.Vector3; (u.uRingX.value as THREE.Vector3).set(1, 0, 0).addScaledVector(N, -N.x).normalize();
  const volume = fxMesh(new THREE.BoxGeometry(2, 2, 2), fxMaterial({
    uniforms: u, side: THREE.BackSide, defines: { STEPS: { low: 14, medium: 20, high: 30, ultra: 42 }[q.tier] },
    vertexShader: 'uniform float uReach; varying vec3 vP; varying float vZ; void main() { vP = position * uReach; vec4 m = modelViewMatrix * vec4(vP, 1.0); vZ = -m.z; gl_Position = projectionMatrix * m; }', fragmentShader: VOLUME,
  }), 10); volume.matrixAutoUpdate = false; volume.name = 'volume';
  const optics = new THREE.Mesh(screenTriangle(), fxMaterial({
    uniforms: u, vertexShader: /* glsl */ `varying vec3 vDir; varying vec2 vS; varying vec3 vF; void main() { vec2 p = position.xy; vS = p; vF = vec3(-viewMatrix[0][2], -viewMatrix[1][2], -viewMatrix[2][2]); gl_Position = vec4(p, 1.0, 1.0); vDir = (vec4((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0, 0.0) * viewMatrix).xyz; }`, fragmentShader: OPTICS,
  })); optics.frustumCulled = false; optics.renderOrder = 30; optics.layers.set(LAYER_FX); optics.matrixAutoUpdate = false; optics.name = 'optics';
  const group = new THREE.Group(); group.add(volume, optics); return { group, u, volume, optics };
}
