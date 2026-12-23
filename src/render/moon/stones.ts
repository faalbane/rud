/** Loose rock near the camera, there to be flown past. Every stone has a fixed address; the pattern is dealt out around the eye as it moves. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { MOON_GLSL, type Shared, shared } from './common.ts';

export function makeStones(S: Shared, q: Quality): THREE.Mesh {
  const n = q.tier === 'low' ? 420 : q.tier === 'medium' ? 900 : 1500, g = new THREE.InstancedBufferGeometry(), ico = new THREE.IcosahedronGeometry(1, 1).attributes.position.array as Float32Array, p: number[] = [];
  for (let i = 0; i < ico.length; i += 3) p.push(ico[i], ico[i + 1], ico[i + 2], 0);
  // its shadow: a tongue on the ground, x across, y along
  const L: [number, number][] = [[-1, 0], [-0.94, 0.45], [-0.70, 0.80], [-0.34, 0.97], [0, 1], [0.34, 0.97], [0.70, 0.80], [0.94, 0.45], [1, 0], [0.7, -0.35], [0, -0.5], [-0.7, -0.35]];
  for (let i = 1; i + 1 < L.length; i++) p.push(L[0][0], 0, L[0][1], 1, L[i][0], 0, L[i][1], 1, L[i + 1][0], 0, L[i + 1][1], 1);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.filter((_, i) => i % 4 < 3)), 3)); g.setAttribute('aFlat', new THREE.BufferAttribute(new Float32Array(p.filter((_, i) => i % 4 === 3)), 1)); g.setAttribute('aId', new THREE.InstancedBufferAttribute(new Float32Array(n).map((_, i) => i), 1)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: shared(S), side: THREE.DoubleSide, toneMapped: false, vertexShader: /* glsl */ `${MOON_GLSL} uniform vec4 uHerA[2]; attribute float aId, aFlat; varying vec3 vP; varying vec3 vK; const float LEN = 760.0;
void main() {
  vec3 r = h31(aId * 1.93 + 4.0); float z0 = r.x * LEN, turn = floor((uEye.z + 90.0 - z0) / LEN), z = z0 + turn * LEN; vec3 h = h31(aId * 0.71 + turn * 13.7 + 2.0), h2 = h31(aId * 3.3 + turn * 5.1 + 9.0); float x = (h.x * 2.0 - 1.0); x = (x * abs(x) * 0.6 + x * 0.4) * 330.0;
  float s = 0.22 + 0.55 * h.y + 3.6 * pow(h.y, 9.0), d = length(vec2(x, z) - uEye.xz); s *= smoothstep(LEN * 0.92, LEN * 0.6, d) * (1.0 - darkSide(z) * step(0.35, h2.y)) * step(uFieldBox.y + 700.0, z); for (int i = 0; i < 2; i++) if (uHerA[i].w > 0.0) s *= smoothstep(uHerA[i].w * 0.75, uHerA[i].w * 0.95, length(vec2(x, z) - uHerA[i].xz)); float gy = fieldAt(vec2(x, z)).r; vec3 c = vec3(x, gy + s * (0.25 + 0.2 * h2.x), z), q;
  if (aFlat > 0.5) { float len = min(s * 1.25 / max(sunTan(z), 0.06), 13.0) * (1.0 - darkSide(z)) * smoothstep(0.05, 0.13, sunTan(z)), al = position.z > 0.0 ? position.z * len : position.z * s * 0.6; vec2 o = -uAz * al + vec2(uAz.y, -uAz.x) * position.x * s * 0.92; q = vec3(x + o.x, 0.0, z + o.y); q.y = fieldAt(q.xz).r + 0.07 + d * 0.0011; vK = vec3(1.0, 0.0, h2.y); }
  else { vec3 n = position * (0.72 + 0.5 * h33(floor(position * 2.3) + aId * 0.37 + turn).x); n.y *= 0.62 + 0.3 * h2.z; float a = h2.y * 6.28; n.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * n.xz * vec2(1.0, 0.75 + 0.5 * h.z); q = c + n * s; vK = vec3(0.0, n.y, h2.y); }
  if (s < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } vP = q; gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
}`, fragmentShader: /* glsl */ `${MOON_GLSL} varying vec3 vP; varying vec3 vK; void main() {
  vec3 L = sunAt(vP.z), V = normalize(uEye - vP); float dark = darkSide(vP.z), st = sunTan(vP.z); vec2 F = fieldAt(vP.xz); float sun = smoothstep(-0.5, 0.4, vP.y - F.g) * smoothstep(0.0, 0.16, st) * (1.0 - dark); vec3 amb = SUN * 0.016 * (1.0 - dark) + EARTHSHINE * 0.02;
  if (vK.x > 0.5) { gl_FragColor = vec4(0.115 * (amb + (cityGlow(vP.xz, 0.0) * 1.2 + 0.02 * EARTHSHINE) * dark), 1.0); if (dark > 0.5) discard; return; }
  vec3 n = normalize(cross(dFdx(vP), dFdy(vP))); if (dot(n, V) < 0.0) n = -n; vec4 g1 = texture2D(uTile, vP.xz / 6.1 + vP.y * 0.09), g2 = texture2D(uTile, vP.zy / 5.3 + 0.4); n = normalize(n - vec3(g1.r + g2.g * 0.5, 0.0, g1.g + g2.r * 0.5) * 0.62); float mu = max(dot(n, L), 0.0), nv = max(dot(n, V), 0.05), ph = 0.62 + 0.85 * exp(-acos(clamp(dot(L, V), -1.0, 1.0)) * 1.15);
  if (sun > 0.0) sun *= shipShadow(vP, L); vec3 alb = vec3(0.135, 0.130, 0.122) * (0.75 + 0.6 * vK.z) * (1.0 + g1.a * 0.6); gl_FragColor = vec4(alb * (SUN * (mu / (mu + nv) * 0.6 + mu * 0.75) * ph * sun * 1.3 + amb * (1.0 + 0.5 * n.y) + SUN * 0.03 * (1.0 - dark) * max(-n.y + 0.3, 0.0) + (cityGlow(vP.xz, 0.0) * 3.0 + cityGlow(vP.xz, 3.0) * 1.8) * dark * (0.7 + 0.5 * n.y) + lamps(vP, n) * 2.2), 1.0); }` }));
  m.frustumCulled = false; m.matrixAutoUpdate = false; return m;
}
