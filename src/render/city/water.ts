/**
 * The harbour at y = -3. Waves are one tileable slope texture sampled at four scales whose lost detail turns into roughness, so the
 * sea is sharp at the quay and calm at the horizon. Reflections: sky, sun glitter, the baked skyline (tCity from ground.ts) smeared
 * into the long broken columns every night harbour has, the freeway, the far shore, and explosions.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY, WATER_Y } from '../../config.ts';
import { hash2 } from '../../sim/rng.ts';
import type { CityLayout, Quality, SimEvent } from '../../types.ts';
import { ENV_UNIFORMS, SKY_GLSL } from '../env.ts';
import type { RenderModule } from '../module.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, LAYER_FX, fxBlending } from '../passes.ts';
import { BLAST, BLAST_GLSL, NOISE_GLSL, TRACE_GLSL, cityMaps, setBlast } from './ground.ts';
import { LAND_GLSL } from './terrain.ts';

const RINGS = 6, TILE = 256;

/** Tileable wave slopes: a Phillips-like sum of plane waves. rg = slope, b = height, a = foam noise. */
function waveTexture(): THREE.DataTexture {
  const N = TILE, d = new Uint8Array(N * N * 4), sx = new Float32Array(N * N), sy = new Float32Array(N * N), h = new Float32Array(N * N);
  for (let w = 0; w < 46; w++) {
    const a = 0.5 + (hash2(w, 1) - 0.5) * 2.6, k = 2 + Math.floor(Math.pow(hash2(w, 2), 1.6) * 26), kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k), m = Math.hypot(kx, ky); if (!m) continue;
    const amp = 1 / Math.pow(m, 1.45), ph = hash2(w, 3) * 6.283, cx = new Float32Array(N), s = new Float32Array(N), f = 6.28318 / N;
    for (let i = 0; i < N; i++) { cx[i] = Math.cos(i * kx * f); s[i] = Math.sin(i * kx * f); }
    for (let y = 0; y < N; y++) { const cy = Math.cos(y * ky * f + ph), syy = Math.sin(y * ky * f + ph); for (let x = 0; x < N; x++) { const c = cx[x] * cy - s[x] * syy, sn = s[x] * cy + cx[x] * syy, i = y * N + x; h[i] += sn * amp; sx[i] += c * amp * kx; sy[i] += c * amp * ky; } }
  }
  let ms = 0, mh = 0; for (let i = 0; i < N * N; i++) { ms = Math.max(ms, Math.abs(sx[i]), Math.abs(sy[i])); mh = Math.max(mh, Math.abs(h[i])); }
  for (let i = 0; i < N * N; i++) { d[i * 4] = 127.5 + 127 * sx[i] / ms; d[i * 4 + 1] = 127.5 + 127 * sy[i] / ms; d[i * 4 + 2] = 127.5 + 127 * h[i] / mh; d[i * 4 + 3] = 127.5 + 60 * Math.sin(h[i] / mh * 9) + 60 * (hash2(i % N >> 1, i / N >> 1) - 0.5); }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

const VS = 'varying vec3 vWp; void main() { vWp = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWp, 1.0); }';
const FS = (steps: number) => /* glsl */ `
${SKY_GLSL}${NOISE_GLSL}${LAND_GLSL}${TRACE_GLSL}${BLAST_GLSL}
varying vec3 vWp; uniform float uTime; uniform vec3 uSunDir, uSunColor; uniform sampler2D tWave; uniform vec4 uRing[${RINGS}];
vec3 shore(float x, float hue, float d) { // one light column on the far shore / freeway / quay
  float r = h21(vec2(floor(x), hue)), r2 = h21(vec2(floor(x) + 0.5, hue)); float f = fract(x) - 0.5; float w = exp(-f * f * 28.0 / d);
  return mix(vec3(1.0, 0.5, 0.18), r2 > 0.82 ? vec3(0.5, 0.8, 1.0) : vec3(1.0, 0.78, 0.5), step(0.6, r2)) * w * step(0.25, r) * (0.3 + 1.4 * r * r);
}
void main() {
  float land = landSDF(vWp.xz); if (land > 1.5) discard;
  vec3 tv = cameraPosition - vWp; float dist = length(tv); vec3 V = tv / dist; vec2 p = vWp.xz; float t = uTime;
  // slopes: long swell to capillary ripples; each octave fades into roughness as it drops below the pixel size
  float px = dist * 0.0016 / max(V.y, 0.03); vec2 s = vec2(0.0); float lost = 0.0, sh = smoothstep(-90.0, -4.0, land); // sheltered along the quay
  vec2 pr = mat2(0.819, 0.574, -0.574, 0.819) * p, pq = mat2(0.35, -0.937, 0.937, 0.35) * p; // rotated so that the tiles never line up
  vec4 A = texture2D(tWave, pr / 233.0 + vec2(0.004, 0.0062) * t), B = texture2D(tWave, p / 61.0 + vec2(-0.0105, 0.0125) * t), C = texture2D(tWave, pq / 23.0 + vec2(0.021, -0.027) * t), D = texture2D(tWave, p / 6.7 + vec2(0.05, 0.061) * t);
  vec4 w = vec4(0.035, 0.055, 0.060, 0.055) * mix(1.0, 0.6, sh) * (0.75 + 0.6 * smoothstep(0.35, 0.7, texture2D(tWave, pq / 1310.0 + 0.004 * t).b * 0.6 + 0.4 * texture2D(tWave, p / 3700.0).b)); vec4 k = clamp(1.3 - px / vec4(7.0, 3.6, 1.5, 0.5), 0.0, 1.0);
  s += (A.rg - 0.5) * w.x * k.x * 2.0 + (B.rg - 0.5) * w.y * k.y * 2.0 + (C.gr - 0.5) * w.z * k.z * 2.0 + (D.rg - 0.5) * w.w * k.w * 2.0; lost = dot(w * w, 1.0 - k * k) * 0.35 + 0.00016;
  float rippleGlow = 0.0;
  for (int i = 0; i < ${RINGS}; i++) { vec4 r = uRing[i]; float age = t - r.z; if (age < 0.0 || age > 9.0 || r.w <= 0.0) continue; vec2 dd = p - r.xy; float q = length(dd), front = 4.0 + age * 13.0, e = exp(-pow((q - front * 0.8) / (4.0 + age * 3.0), 2.0)) * r.w * exp(-age * 0.42); s += dd / max(q, 0.1) * sin((q - front) * 1.15) * e * 0.34 * clamp(1.4 - px / 1.4, 0.0, 1.0); rippleGlow += e * 0.55 * smoothstep(0.45, 0.75, B.a * 0.5 + D.b * 0.6); }
  float rough = sqrt(lost); vec3 N = normalize(vec3(-s.x, 1.0, -s.y));
  vec3 R = reflect(-V, N); float nv = max(dot(N, V), 0.02); if (R.y < 0.0) R.y = -R.y * 0.6; R = normalize(R + vec3(0.0, rough * 0.55, 0.0));
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0) / (1.0 + 7.0 * rough);
  // ── what the mirror sees ──
  vec3 sky = rudSky(R); vec3 refl = sky;
  float occ = 0.0; vec3 lights = vec3(0.0);
  // skyline: only from the harbour and the river, looking roughly inland
  vec3 ro = vWp + vec3(0.0, 0.2, 0.0), Rm = R; Rm.xz = normalize(mix(reflect(-V, vec3(0.0, 1.0, 0.0)).xz, R.xz, 0.45)) * length(R.xz); // columns wobble sideways less than they stretch
  #if ${steps} > 0
  { float te = 0.0, z1 = ${(CITY.Z0 + CITY.ROWS * CITY.PITCH).toFixed(1)}; if (Rm.z < -0.02) te = max(0.0, (vWp.z - z1) / -Rm.z); vec3 e = ro + Rm * te;
    if (Rm.z < -0.02 && e.y < 250.0 && abs(e.x) < 900.0 && te < 2600.0) { if (abs(e.x) > 560.0) { float tx = (abs(e.x) - 560.0) / max(-sign(e.x) * Rm.x, 1e-3); e += Rm * tx; }
      vec4 tr = cityTrace(e, Rm, ${steps}, 9.0, ${steps < 12 ? '0.30' : steps < 20 ? '0.14' : '0.09'}, 1.0); occ = tr.a; lights = tr.rgb * 1.5; } }
  #endif
  // elevated freeway: a ribbon of head- and tail-lights 9..11 m up, and quay lamps at 4 m
  { float zd = vWp.z - ${CITY.FREEWAY_Z}.0; if (R.z < -0.01 && zd > 0.0) { float tt = zd / -Rm.z; vec2 h = vec2(vWp.x + Rm.x * tt, vWp.y + Rm.y * tt); float on = step(abs(h.x), 560.0), blur = 1.6 + tt * (0.05 + rough * 0.8);
      float rib = exp(-pow((h.y - 10.6) / blur, 2.0)) / (0.4 + blur * 0.35); lights += on * rib * (vec3(1.0, 0.16, 0.05) * 0.8 + shore(h.x / 9.0 + t * 0.04, 3.0, 1.0) * 2.2) * 1.5; occ = max(occ, on * smoothstep(1.5, 0.0, abs(h.y - 8.5) - 1.5) * 0.9);
      float tq = max(vWp.z - 452.0, 0.0) / -Rm.z; vec2 q = vec2(vWp.x + Rm.x * tq, vWp.y + Rm.y * tq); float b2 = 1.0 + tq * (0.05 + rough); float lx = mod(q.x, 24.0) - 12.0; lights += vec3(1.0, 0.78, 0.5) * 9.0 * exp(-lx * lx / (0.5 + tq * 0.03) - pow((q.y - 3.6) / b2, 2.0)) / b2 * step(abs(q.x), 560.0) * step(-236.0, q.x); } }
  // sprawl along every other shore: low band of lamps on the horizon
  { float az = atan(R.x, -R.z), band = exp(-R.y * R.y / (0.0016 + rough * rough * 0.9)) ; vec3 sh_ = shore(az * 130.0, 7.0, 1.0) + shore(az * 47.0, 9.0, 1.6) * 0.7; lights += sh_ * band * 0.55 * smoothstep(0.0, 900.0, dist) * (1.0 - occ); }
  refl = mix(refl, vec3(0.0), occ) + lights;
  // sun: GGX-ish lobe plus sparkling facets
  { vec3 Hh = normalize(uSunDir + V); vec2 hs = -Hh.xz / max(Hh.y, 0.05) - s; float a2 = max(lost * 2.6, 0.0016); float dG = exp(-dot(hs, hs) / a2) / (3.1416 * a2); float spark = mix(0.35 + 2.2 * smoothstep(0.62, 0.86, texture2D(tWave, pq / 3.1 - 0.07 * t).b * texture2D(tWave, pr / 9.7 + 0.05 * t).b * 2.1), 0.4 + 1.5 * smoothstep(0.3, 0.75, texture2D(tWave, pr / 47.0 + 0.02 * t).b * 0.6 + texture2D(tWave, pq / 171.0 - 0.01 * t).b * 0.4), smoothstep(0.4, 2.0, px)); refl += uSunColor * min(dG * 0.075 * spark, 9.0) * (1.0 - occ); }
  vec3 deep = vec3(0.004, 0.013, 0.018) + vec3(0.004, 0.012, 0.011) * smoothstep(0.45, 0.85, A.b) + vec3(0.02, 0.022, 0.02) * sh * 0.4;
  vec3 c = deep * (0.7 + 2.0 * rudSky(vec3(0.0, 1.0, 0.0)).b) + blastDiffuse(vWp, N) * vec3(0.010, 0.016, 0.016) + refl * F + blastMirror(vWp, R, rough * 3.0 + 0.12) * (F + 0.02);
  // foam: lapping at the walls, wind streaks, splashes
  float fn = B.a * 0.45 + texture2D(tWave, p / 9.0 + 0.012 * t).a * 0.55, lap = smoothstep(-5.0 - 2.5 * sin(p.x * 0.11 + t * 0.7) * B.b, 0.5, land);
  float foam = lap * smoothstep(0.42, 0.7, fn) * 0.7 + smoothstep(0.985, 1.0, B.b * 0.6 + A.b * 0.55) * 0.12 * smoothstep(0.3, 0.7, fn) + rippleGlow; foam = clamp(foam, 0.0, 1.0) * clamp(1.6 - px * 0.25, 0.25, 1.0);
  vec3 fl = (rudSky(vec3(0.0, 1.0, 0.0)) * 2.2 + vec3(0.10, 0.085, 0.08) + blastDiffuse(vWp, vec3(0.0, 1.0, 0.0)) * 0.3) * 0.75; c = mix(c, fl, foam);
  gl_FragColor = vec4(rudFog(c, vWp, cameraPosition, 1.0), 0.0); // alpha 0 = no screen-space reflections on top of these
}`;

/** Little moored boats: hull, cabin, mast; one merged mesh, and a plain one for everywhere but the quay. Buoys carry a blinking lamp drawn as an FX sprite. */
function boats(): { near: THREE.InstancedMesh; far: THREE.InstancedMesh; lamps: THREE.Mesh } {
  const col = (g: THREE.BufferGeometry, c: number, e = 0) => { const k = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b, e], i * 4); const o = g.index ? g.toNonIndexed() : g; const b = new Float32Array(o.getAttribute('position').count * 4); for (let i = 0; i < b.length / 4; i++) b.set([k.r, k.g, k.b, e], i * 4); o.deleteAttribute('uv'); o.setAttribute('aTint', new THREE.BufferAttribute(b, 4)); return o; };
  const sh = new THREE.Shape(); sh.moveTo(0, -5.4); sh.quadraticCurveTo(1.75, -2.4, 1.65, 1.2); sh.lineTo(1.3, 4.6); sh.lineTo(-1.3, 4.6); sh.lineTo(-1.65, 1.2); sh.quadraticCurveTo(-1.75, -2.4, 0, -5.4);
  const hull = new THREE.ExtrudeGeometry(sh, { depth: 1.25, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.12, bevelSegments: 1, curveSegments: 5 }).rotateX(Math.PI / 2).translate(0, 1.15, 0);
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const g = mergeGeometries([col(hull, 0xd9dcdc), col(box(3.15, 0.1, 8.4, 0, 1.24, 0.4), 0x6b4a2c), col(box(2.1, 1.3, 3.1, 0, 1.9, 0.3), 0xe3e4e0), col(box(2.16, 0.5, 2.5, 0, 2.1, 0.35), 0x0c1218, 0.0), col(box(1.5, 0.42, 0.06, 0, 2.1, 1.88), 0xffb765, 2.6), col(new THREE.CylinderGeometry(0.06, 0.09, 10.5, 6).translate(0, 6.6, -1.4), 0xb9bdc0), col(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 5).rotateX(Math.PI / 2).translate(0, 2.95, 0.6), 0xb9bdc0), col(new THREE.CylinderGeometry(0.22, 0.2, 3.9, 7).rotateX(Math.PI / 2).translate(0, 3.12, 0.6), 0x23456e)])!;
  const plain = new THREE.ExtrudeGeometry(sh, { depth: 1.4, bevelEnabled: false, curveSegments: 2 }).rotateX(Math.PI / 2).translate(0, 1.25, 0), pole = (w: number, h: number, d: number, x: number, y: number, z: number) => { const b = box(w, h, d, x, y, z); b.setIndex([...b.index!.array].filter((_, i) => i < 12 || i >= 24)); return b; }; // no lids on a mast
  const g1 = mergeGeometries([col(plain, 0xd9dcdc), col(box(2.1, 1.3, 3.1, 0, 1.9, 0.3), 0xc9ccca), col(pole(0.13, 10.5, 0.13, 0, 6.6, -1.4), 0xb9bdc0), col(box(0.42, 0.42, 3.9, 0, 3.12, 0.6), 0x23456e)])!;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.38 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = ENV_UNIFORMS.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTint; varying vec4 vT; uniform float uTime;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position; vT = aTint; { float ph = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.07; float r = 0.035 * sin(uTime * 1.1 + ph), q = 0.02 * sin(uTime * 0.83 + ph * 2.0); transformed.x += transformed.y * r; transformed.y += -transformed.x * r + transformed.z * q + 0.1 * sin(uTime * 0.9 + ph); }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vT;').replace('#include <color_fragment>', 'diffuseColor.rgb *= vT.rgb; totalEmissiveRadiance += vT.rgb * vT.a;');
  };
  const spots: [number, number, number, number][] = []; // x, z, yaw, scale
  for (let i = 0; i < 26; i++) { const row = i % 2; spots.push([150 + Math.floor(i / 2) * 9.5, row ? 497 : 477, (row ? 0 : Math.PI) + (hash2(i, 4) - 0.5) * 0.08, 0.85 + 0.5 * hash2(i, 5)]); }
  for (let i = 0; i < 16; i++) spots.push([-120 + hash2(i, 6) * 900, 545 + hash2(i, 7) * 420, 0.6 + (hash2(i, 8) - 0.5) * 0.7, 0.9 + 0.9 * hash2(i, 9)]);
  const make = (geo: THREE.BufferGeometry) => { const mesh = new THREE.InstancedMesh(geo, mat, spots.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  spots.forEach(([x, z, y, s], i) => mesh.setMatrixAt(i, M.compose(new THREE.Vector3(x, WATER_Y - 0.25, z), Q.setFromAxisAngle(up, y), new THREE.Vector3(s, s, s)))); mesh.computeBoundingSphere(); return mesh; };

  // anchor lights and channel buoys, each with its streak on the water
  const L: number[] = [], C: number[] = []; const lamp = (x: number, y: number, z: number, r: number, gr: number, b: number, blink: number) => { L.push(x, y, z, blink); C.push(r, gr, b); };
  spots.forEach(([x, z, , s], i) => i >= 26 ? lamp(x, WATER_Y + 11.6 * s, z, 1.3, 1.2, 1.0, 0) : i % 3 === 0 && lamp(x, WATER_Y + 3.2, z, 1.2, 0.7, 0.35, 0));
  for (let i = 0; i < 9; i++) { lamp(-40 - i * 26, WATER_Y + 2.6, 640 + i * 330, 2.6, 0.12, 0.05, 1 + i * 0.37); lamp(210 + i * 34, WATER_Y + 2.6, 640 + i * 330, 0.1, 2.2, 0.5, 1.5 + i * 0.37); }
  const fg = new THREE.InstancedBufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0, -1, -1, 1, 1, -1, 1, -1, 1, 1, 1, 1, 1], 3)); fg.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  fg.setAttribute('aL', new THREE.InstancedBufferAttribute(new Float32Array(L), 4)); fg.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(C), 3)); fg.instanceCount = L.length / 4;
  const fm = new THREE.ShaderMaterial({ uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS }, vertexShader: `attribute vec4 aL; attribute vec3 aC; uniform float uTime; varying vec3 vRay; varying float vZ; varying vec2 vQ; varying vec3 vC; varying float vS;
    void main() { vec3 p = aL.xyz; vS = position.z; if (vS > 0.5) p.y = 2.0 * ${WATER_Y.toFixed(1)} - p.y; vec4 mv = viewMatrix * vec4(p, 1.0); float d = -mv.z; float on = aL.w > 0.5 ? smoothstep(0.75, 0.95, sin(uTime * 2.4 + aL.w * 9.0)) : 1.0;
      float r = max(0.8, d * 0.0028); vec2 q = vS > 0.5 ? vec2(r * 0.55, r * 4.0) : vec2(r); vQ = position.xy; vC = aC * on * exp(-d * 0.00022) * (vS > 0.5 ? 0.35 : 1.6) * smoothstep(2.0, 8.0, d); mv.xy += position.xy * q; vZ = d; vRay = (vec4(mv.xyz / max(d, 0.1), 0.0) * viewMatrix).xyz; gl_Position = projectionMatrix * mv; }`,
    // a lamp is hidden by whatever stands before it; a streak lies on the water and nowhere else
    fragmentShader: `${DEPTH_GLSL}varying vec3 vRay; varying float vZ; varying vec2 vQ; varying vec3 vC; varying float vS; void main() { float r = dot(vQ, vQ), z = rudSceneZ(), k = vS > 0.5 ? exp(-r * 4.0) * smoothstep(0.9 + z * 0.0006, 0.3 + z * 0.0003, abs(cameraPosition.y + vRay.y * z - (${WATER_Y.toFixed(1)}))) : (exp(-r * 22.0) * 5.0 + exp(-r * 4.5) * 0.35) * clamp((z - vZ) / (0.5 + vZ * 0.002) + 1.0, 0.0, 1.0); gl_FragColor = vec4(vC * k, 0.0); }` });
  fxBlending(fm); const lamps = new THREE.Mesh(fg, fm); lamps.frustumCulled = false; lamps.layers.set(LAYER_FX); lamps.renderOrder = -5;
  return { near: make(g), far: make(g1), lamps };
}

export interface WaterModule extends RenderModule { setBlast: typeof setBlast }

export function createWater(layout: CityLayout, quality: Quality): WaterModule {
  const maps = cityMaps(layout, quality), object = new THREE.Group(), rings = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -99, 0)); let next = 0;
  // concentric tessellation is unnecessary: the surface is flat, detail lives in the normals
  const g = new THREE.BufferGeometry(); const X = 17000, Z0 = -9000, Z1 = 17000; g.setAttribute('position', new THREE.Float32BufferAttribute([-X, 0, Z0, -X, 0, Z1, X, 0, Z1, X, 0, Z0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS(quality.tier === 'low' ? 10 : quality.tier === 'medium' ? 18 : 26), uniforms: { ...ENV_UNIFORMS, ...BLAST, tCity: maps.uniforms.tCity, tWave: { value: waveTexture() }, uRing: { value: rings } } });
  const sea = new THREE.Mesh(g, mat); sea.position.y = WATER_Y; sea.frustumCulled = false; sea.renderOrder = 5;
  const b = boats(); object.add(sea, b.near, b.far, b.lamps); object.name = 'water';
  const ring = (x: number, z: number, k: number) => rings[next++ % RINGS].set(x, z, ENV_UNIFORMS.uTime.value, Math.min(k, 1.6));
  return {
    object, setBlast,
    update(f) {
      object.visible = (f.sim.world ?? 'city') === 'city'; if (!object.visible) return; maps.sync(f.renderer, f.sim);
      const c = f.camera.position; b.near.visible = Math.hypot(Math.max(0, Math.abs(c.x - 210) - 60), c.y, c.z - 487) < (quality.tier === 'low' ? 70 : 170); b.far.visible = !b.near.visible;
    },
    onEvents(ev: readonly SimEvent[], f) { if ((f.sim.world ?? 'city') === 'city') for (const e of ev) if (e.t === 'splash') ring(e.pos[0], e.pos[2], 0.35 + e.strength * 0.5); else if (e.t === 'impact' && e.surface === 'water') ring(e.pos[0], e.pos[2], 1.6); },
    reset() { for (const r of rings) r.w = 0; },
  };
}
