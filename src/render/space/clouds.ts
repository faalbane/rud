/** Cloud deck the rocket bursts out of, scud whipping past, and scattered dusk cumulus. Impostors with baked six-way lighting, sorted on the CPU. */
import * as THREE from 'three';
import { APPROACH } from '../../config.ts';
import type { Quality } from '../../types.ts';
import { SKY_GLSL, SUN_DIR } from '../env.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import cloudAUrl from './assets/cloudA.webp?url';
import cloudBUrl from './assets/cloudB.webp?url';
import cloudTileUrl from './assets/cloudtile.webp?url';
import { fxBlending, LAYER_FX } from '../passes.ts';
import { fxMaterial, fxMesh, lcg, loadMap, noiseVolume, screenPass, smoothstep, VIEW_RAY_VERT, worldOf } from './util.ts';

interface Puff { x: number; y: number; z: number; size: number; tile: number; alpha: number; flip: number; scud: number }

/** Deterministic placement. Nothing sits on the flight path below the deck or in front of the sun as seen from downtown. */
function layout(low: boolean): Puff[] {
  const r = lcg(777), out: Puff[] = [], dx = 0, dy = Math.sin(APPROACH.PITCH), dz = -Math.cos(APPROACH.PITCH);
  const add = (x: number, y: number, z: number, size: number, tile: number, alpha = 1, scud = 0) => out.push({ x, y, z, size, tile, alpha, flip: r() < 0.5 ? -1 : 1, scud });
  const clearOfSun = (x: number, y: number, z: number, size: number) => { const l = Math.hypot(x, y - 60, z), c = (x * SUN_DIR.x + (y - 60) * SUN_DIR.y + z * SUN_DIR.z) / l; return Math.acos(Math.min(1, c)) > 0.05 + (size * 0.62) / l; };
  for (let i = 0, n = low ? 26 : 44; i < n; i++) { // the broken deck, all round the horizon
    const a = (i / n) * Math.PI * 2 * 5 + r() * 0.5, d = 1700 + 5200 * Math.sqrt((i + 0.5) / n), size = 340 + 900 * r() ** 1.6 + d * 0.05, x = Math.sin(a) * d, z = Math.cos(a) * d - 200, y = 1500 + 700 * r() + size * 0.15;
    if (z > 1700 && Math.abs(x) < 500 && y < 1900) continue; if (clearOfSun(x, y, z, size)) add(x, y, z, size, Math.floor(r() * 5));
  }
  for (let i = 0; i < 9; i++) { const a = i * 0.7 + r() * 0.4, d = 260 + 420 * r(); add(Math.sin(a) * d, 1960 + 170 * r(), 2760 + Math.cos(a) * d * 0.9, 340 + 220 * r(), i % 5); } // roof over the exit hole
  const side = [[-520, 1180, 1500, 300], [610, 1010, 1250, 340], [-760, 760, 700, 380], [860, 820, 380, 420], [-430, 1420, 2050, 230], [450, 1330, 1980, 210], [-1050, 900, -300, 460], [1150, 980, -700, 520]]; // parallax beside the dive
  side.forEach(([x, y, z, s], i) => { // each one a small family: main tower, two flanking heaps, torn vapour around the base
    add(x, y, z, s, i % 5, 0.97); const a = r() * 6.283; add(x + Math.cos(a) * s * 0.52, y - s * (0.02 + 0.06 * r()), z + Math.sin(a) * s * 0.52, s * (0.62 + 0.2 * r()), (i + 2) % 5, 0.94); add(x - Math.cos(a + 0.5) * s * 0.6, y - s * 0.07, z - Math.sin(a + 0.5) * s * 0.6, s * (0.42 + 0.2 * r()), (i + 3) % 5, 0.9);
    if (!low) add(x + (r() - 0.5) * s * 0.5, y - s * 0.12, z + (r() - 0.5) * s * 0.5, s * 1.5, 5 + (i % 3), 0.4);
  });
  for (let i = 0, n = low ? 16 : 30; i < n; i++) { const s = -40 + 470 * ((i + r()) / n) ** 1.25, a = r() * 6.283, d = 16 + 44 * r(), size = 40 + 66 * r(); add(APPROACH.X + dx * s + Math.cos(a) * d, APPROACH.Y + dy * s + Math.sin(a) * d * 0.8 + 6, APPROACH.Z + dz * s, size, 5 + Math.floor(r() * 3), 0.6 * (1 - s / 620), 1); }
  return out;
}

export function createClouds(quality: Quality): RenderModule {
  const object = new THREE.Group(); object.name = 'clouds'; const low = quality.tier === 'low', puffs = layout(low), n = puffs.length;
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const a0 = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), a1 = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); for (const a of [a0, a1]) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aPos', a0); g.setAttribute('aLook', a1); g.instanceCount = n;
  const mesh = fxMesh(g, fxMaterial({
    uniforms: { uA: { value: loadMap(cloudAUrl, { r8: false, wrap: false, aniso: 2 }) }, uB: { value: loadMap(cloudBUrl, { r8: false, wrap: false, aniso: 2 }) }, uTile: { value: loadMap(cloudTileUrl) } },
    vertexShader: /* glsl */ `attribute vec4 aPos, aLook; uniform vec3 uSunDir; uniform float uTime; varying vec2 vUv, vQ; varying vec3 vW; varying float vZ; varying vec4 vWt; varying vec4 vK;
void main() {
  vec3 c = aPos.xyz + vec3(uTime * 1.6, 0.0, uTime * -0.7) * (1.0 - aLook.w), to = cameraPosition - c; float dist = length(to); vec3 F = to / dist, R = normalize(cross(vec3(0.0, 1.0, 0.0), F) + vec3(1e-4, 0.0, 0.0)), U = cross(F, R);
  vec2 q = position.xy; float s = aPos.w * 0.5; vW = c + R * q.x * s + U * q.y * s; vec4 v = viewMatrix * vec4(vW, 1.0); vZ = -v.z; gl_Position = projectionMatrix * v;
  vec2 t = vec2(mod(aLook.x, 4.0), floor(aLook.x / 4.0)); vUv = (t + vec2(q.x * aLook.z, -q.y) * 0.496 + 0.5) / vec2(4.0, 2.0); vQ = q;
  float lx = dot(uSunDir, R) * aLook.z, ly = dot(uSunDir, U), lz = dot(uSunDir, F); vWt = vec4(max(lx, 0.0), max(-lx, 0.0), max(ly, 0.0), 0.0); vWt *= vWt; vWt.w = max(-ly, 0.0) * max(-ly, 0.0);
  float near = smoothstep(aLook.w > 0.5 ? 4.0 : 30.0, aLook.w > 0.5 ? 46.0 : 60.0 + aPos.w * 0.55, dist); vK = vec4(lz * abs(lz), aLook.y * near, pow(max(dot(-F, uSunDir), 0.0), 6.0), aPos.w);
}`,
    fragmentShader: /* glsl */ `${SKY_GLSL} uniform sampler2D uA, uB, uTile; uniform vec3 uSunColor; uniform float uFogDensity; varying vec2 vUv, vQ; varying vec3 vW; varying float vZ; varying vec4 vWt; varying vec4 vK;
void main() {
  vec3 b = texture2D(uB, vUv).rgb; b.b = clamp(b.b * 1.04 - 0.035, 0.0, 1.0); if (b.b * vK.y < 0.006) discard; vec3 a = texture2D(uA, vUv).rgb;
  float d = texture2D(uTile, vQ * vK.w / 330.0 + vUv).r, al = clamp(b.b + (d - 0.5) * 0.8 * b.b * (1.0 - b.b) * 2.0, 0.0, 1.0); al *= vK.y * rudSoft(vZ, vK.w * 0.12);
  float sun = dot(vWt.xyz, a) + max(vK.x, 0.0) * b.g + max(-vK.x, 0.0) * b.r * b.r + vWt.w * 0.25 * (1.0 - a.b), up = a.b;
  sun = (sun * sun * 1.2 + sun * 0.04) * (0.55 + 0.9 * d) * mix(0.55, 1.0, smoothstep(0.05, 0.6, a.b)); sun *= mix(0.35, 1.0, smoothstep(0.0, 0.75, b.b)); // multiple scattering dies out in the thinnest edges, so no sticker outline
  vec3 c = uSunColor * vec3(1.0, 0.92, 0.98) * sun * 0.40 + uSunColor * vec3(0.9, 0.95, 1.1) * 0.10 * pow(b.r * 0.5 + b.g * 0.5, 0.6) + mix(vec3(0.044, 0.040, 0.062), vec3(0.080, 0.100, 0.185), up) * (0.75 + 0.5 * (d - 0.5) * 2.0);
  c = rudFog(c, vW, cameraPosition, uFogDensity); gl_FragColor = vec4(c * al, al);
}`,
  }), 10);
  // the inside of the cloud: a tunnel of vapour streaming past the lens for the first moments of the approach
  const veil = { uVeil: { value: 0 }, uAxis: { value: new THREE.Vector3(0, 0, -1) }, uRun: { value: 0 }, uNoise: { value: noiseVolume() } };
  const vm = new THREE.ShaderMaterial({ uniforms: veil, vertexShader: VIEW_RAY_VERT, toneMapped: false, fragmentShader: /* glsl */ `precision highp sampler3D; ${SKY_GLSL} varying vec3 vDir; uniform sampler3D uNoise; uniform float uVeil, uRun; uniform vec3 uAxis;
void main() { vec3 d = normalize(vDir), x = normalize(cross(uAxis, vec3(0.0, 1.0, 0.0))), y = cross(x, uAxis); float c = dot(d, uAxis); vec2 p = vec2(dot(d, x), dot(d, y)); float s = max(length(p), 0.02), dep = c / s; vec2 q = p / s;
  float n = 0.0, a = 0.0; for (int i = 0; i < 3; i++) { float R = 1.0 + float(i) * 0.9; float v = texture(uNoise, vec3(q * 0.34 * R, (dep * R * 0.32 - uRun * (0.030 - 0.006 * float(i))) * 0.55 + float(i) * 0.31)).r; float l = smoothstep(1.02 - uVeil * 0.86, 1.30 - uVeil * 0.70, v + 0.18 * uVeil); n += (1.0 - a) * l * (0.55 + 0.7 * v); a += (1.0 - a) * l * 0.72; }
  a = max(a * smoothstep(0.0, 0.25, uVeil) * smoothstep(0.02, 0.16, length(p)), smoothstep(0.55, 1.0, uVeil)); n = max(n, a * 0.7); float g = pow(max(dot(d, RUD_SUN), 0.0), 3.0);
  vec3 col = mix(vec3(0.24, 0.20, 0.26), vec3(0.95, 0.64, 0.48), 0.35 + 0.4 * d.y + 0.5 * g) * (0.55 + 0.7 * n) + vec3(1.0, 0.5, 0.2) * g * 0.8; gl_FragColor = vec4(col * a, a); }` });
  fxBlending(vm); const veilMesh = screenPass(vm, 80, LAYER_FX);
  object.add(mesh, veilMesh);

  const order = new Int32Array(n).map((_, i) => i), key = new Float32Array(n); let first = true;
  const write = () => { for (let i = 0; i < n; i++) { const p = puffs[order[i]]; a0.setXYZW(i, p.x, p.y, p.z, p.size); a1.setXYZW(i, p.tile, p.alpha, p.flip, p.scud); } a0.needsUpdate = a1.needsUpdate = true; };
  return {
    object,
    update(f: FrameCtx) {
      object.visible = worldOf(f.sim) === 'city'; if (!object.visible) return;
      const c = f.camera.position, m = f.camera.matrixWorldInverse.elements; let moved = first; first = false;
      for (let i = 0; i < n; i++) { const p = puffs[i]; key[i] = m[2] * (p.x - c.x) + m[6] * (p.y - c.y) + m[10] * (p.z - c.z); } // view z: most negative = farthest
      for (let i = 1; i < n; i++) { const o = order[i], k = key[o]; let j = i - 1; while (j >= 0 && key[order[j]] > k) { order[j + 1] = order[j]; j--; } if (j + 1 !== i) { order[j + 1] = o; moved = true; } }
      if (moved) write();
      const t = f.sim.phaseTime, v = f.phase === 'approach' ? 1 - smoothstep(0.02, 0.55, t) : 0; /* torn open at once: the city is what we came for */ veil.uVeil.value = v; veilMesh.visible = v > 0.01;
      if (veilMesh.visible) { veil.uAxis.value.fromArray(f.sim.rocket.vel).normalize(); veil.uRun.value = t * f.sim.rocket.speed; }
    },
  };
}
