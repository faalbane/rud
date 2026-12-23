/** The city half of the show, 1.6 seconds: the roof of the grain silo opens, and what comes out is longer than the silo is tall. Pure function of time, so it seeks. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityLayout, Quality } from '../../types.ts';
import { SUN_COLOR, SUN_DIR } from '../env.ts';
import { fxMaterial, fxMesh, HASH_GLSL, lcg, noiseVolume, screenTriangle, sharedModels, smoothstep, VIEW_RAY_VERT } from '../space/util.ts';
import type { Slices } from '../moon/geo.ts';
import { LAVA_GLSL } from './globe.ts';
import { LAYER_FX } from '../passes.ts';
import { oncePicture } from '../../boot/once.ts';

/** Our silo is a size up from the one in the layout, so it swallows whatever the city draws there, corners included. */
const WALL = 30, RAD = 10.1, LEN = 64, BODY = 6.2, LIT = 0.16, OPEN = 0.02;
/** Where the camera stands, metres from the silo: low in the street to the south, sunset at the left edge of the frame. */
const SPOT = new THREE.Vector3(-9, 2.4, 52);
/** Height of the missile's tail above the ground. It starts well under it. */
const tailAt = (t: number) => { const u = Math.max(0, t - LIT); return -LEN + 27 + 38 * u + 28 * u * u; };

const wheat = (x: CanvasRenderingContext2D, X: number, Y: number, s: number) => { x.save(); x.translate(X, Y); x.lineWidth = s * 0.05; x.beginPath(); x.moveTo(0, s * 0.62); x.lineTo(0, -s * 0.25); x.stroke(); for (let i = 0; i < 9; i++) { const k = Math.floor(i / 2), side = i === 8 ? 0 : i % 2 ? 1 : -1; x.save(); x.translate(side * s * 0.12, s * (0.18 - k * 0.19) - (i === 8 ? 0.02 * s : 0)); x.rotate(side * 0.55); x.beginPath(); x.ellipse(0, 0, s * 0.072, s * 0.145, 0, 0, 7); x.fill(); x.restore(); } x.restore(); };
/** k: painted at that part of its size, for phones. */
const canvas = function* (w: number, h: number, k: number, draw: (x: CanvasRenderingContext2D) => Slices): Slices<THREE.CanvasTexture> { const c = document.createElement('canvas'), x = (c.width = w * k, c.height = h * k, c.getContext('2d', { willReadFrequently: true })!); x.scale(k, k); yield* draw(x); yield; const t = oncePicture(new THREE.CanvasTexture(c)); t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; };
const FONT = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';

/** u around the hull with the camera side at 0.5, v from the nozzles up. */
const hullMap = (k: number) => canvas(1024, 2048, k, function* (x) {
  const W = 1024, H = 2048, r = lcg(9), Y = (m: number) => H * (1 - m / LEN), M = H / LEN; x.fillStyle = '#e6e5df'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '70,62,52' : '255,255,255'},${0.02 + 0.05 * r()})`; x.fillRect(r() * W, r() * H, 1 + r() * 5, 20 + r() * 160); if (i % 400 === 399) yield; }
  x.fillStyle = '#17181a'; for (const [a, b] of [[17.2, 18.2], [35.2, 36.2], [46.0, 46.6]]) x.fillRect(0, Y(b), W, (b - a) * M); for (let i = 0; i < 4; i++) x.fillRect(i * W / 4 + (i % 2 ? W / 8 : 0) * 0, Y(9), W / 8, 5 * M); for (let i = 0; i < 4; i++) x.fillRect((i + 0.5) * W / 4, Y(4), W / 8, 4 * M);
  x.fillStyle = '#b3341f'; x.fillRect(0, Y(53), W, 1.1 * M); yield;
  x.strokeStyle = 'rgba(40,40,44,.42)'; x.lineWidth = 2; for (let m = 3; m < LEN - 6; m += 3) { x.beginPath(); x.moveTo(0, Y(m)); x.lineTo(W, Y(m)); x.stroke(); } for (let i = 0; i < 8; i++) { x.beginPath(); x.moveTo((i + 0.25) * W / 8, 0); x.lineTo((i + 0.25) * W / 8, H); x.stroke(); }
  x.fillStyle = 'rgba(40,40,44,.55)'; for (let m = 3; m < LEN - 6; m += 3) for (let i = 0; i < 96; i++) x.fillRect(i * W / 96, Y(m) - 5, 2, 2); yield;
  // a small, tasteful grain symbol
  const cx = W * 0.5, cy = Y(28), s = 104; x.fillStyle = '#17181a'; x.strokeStyle = '#17181a'; x.lineWidth = 7; x.beginPath(); x.arc(cx, cy, s, 0, 7); x.stroke(); x.fillStyle = '#c58a1d'; x.strokeStyle = '#c58a1d'; wheat(x, cx, cy + 4, s * 1.25);
  x.fillStyle = '#17181a'; x.textAlign = 'center'; x.font = `800 82px ${FONT}`; x.fillText('GRAIN', cx, cy + s + 86, 250); x.font = `600 38px ${FONT}`; x.fillText('NET WT. 50 MT', cx, cy + s + 132, 250); yield;
  for (let i = 0; i < 90; i++) { const g = x.createLinearGradient(0, H, 0, H - 260 * r()); g.addColorStop(0, 'rgba(30,26,22,.30)'); g.addColorStop(1, 'rgba(30,26,22,0)'); x.fillStyle = g; x.fillRect(r() * W, H - 260, 6 + r() * 30, 260); }
});
const canMap = (k: number) => canvas(2048, 1024, k, function* (x) {
  const W = 2048, H = 1024, r = lcg(4); x.fillStyle = '#9b9f9e'; x.fillRect(0, 0, W, H); for (let i = 0; i < 24; i++) { x.fillStyle = `rgba(${i % 3 ? '255,255,255' : '40,44,46'},${0.03 + 0.05 * r()})`; x.fillRect(i * W / 24, 0, W / 24, H); x.fillStyle = 'rgba(30,32,34,.45)'; x.fillRect(i * W / 24, 0, 5, H); } yield;
  for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(${r() < 0.6 ? '92,58,34' : '30,32,32'},${0.03 + 0.10 * r()})`; const y = r() * H * 0.9; x.fillRect(r() * W, y, 2 + r() * 7, 30 + r() * 220); if (i % 350 === 349) yield; }
  x.fillStyle = '#e8e3d2'; x.fillRect(W / 2 - 250, 250, 500, 330); x.strokeStyle = '#2b2a26'; x.lineWidth = 10; x.strokeRect(W / 2 - 236, 264, 472, 302); x.fillStyle = '#2b2a26'; x.textAlign = 'center'; x.font = `800 190px ${FONT}`; x.fillText('GRAIN', W / 2, 436, 430); x.font = `600 62px ${FONT}`; x.fillText('(DEFINITELY)', W / 2, 526, 400);
});

/** Standard city shading plus firelight from the engines below (or from inside the silo). */
const lit = (o: THREE.MeshStandardMaterialParameters, uFire: THREE.IUniform, inside = false, gain = 1) => {
  const m = new THREE.MeshStandardMaterial(o); m.customProgramCacheKey = () => `doomlit${+inside}${gain}`;
  m.onBeforeCompile = (s) => { s.uniforms.uFire = uFire; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFw; varying vec3 vFn;').replace('#include <fog_vertex>', '#include <fog_vertex>\n{ vec4 fw = vec4(transformed, 1.0); vec3 fn = objectNormal;\n#ifdef USE_INSTANCING\nfw = instanceMatrix * fw; fn = mat3(instanceMatrix) * fn;\n#endif\nvFw = (modelMatrix * fw).xyz; vFn = mat3(modelMatrix) * fn; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFw; varying vec3 vFn; uniform vec4 uFire;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 fv = uFire.xyz - vFw, fn = normalize(vFn) * (gl_FrontFacing ? 1.0 : -1.0); float fd = length(fv); totalEmissiveRadiance += (diffuseColor.rgb * 0.8 + 0.12) * ${gain < 1 ? 'vec3(1.0, 0.66, 0.50)' : 'vec3(1.0, 0.42, 0.13)'} * uFire.w * ${gain.toFixed(2)} * max(dot(fn, fv / fd) * 0.88 + 0.12, 0.0) * ${inside ? '26.0 / (1.0 + fd * fd * 0.02)' : '9.0 / (1.0 + fd * fd * 0.006)'}; }`); };
  return m;
};

const BLAST = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform vec3 uAt, uSunC; uniform float uT, uTail, uOn, uBeam, uVent, uTop; varying vec3 vP; varying float vZ; ${LAVA_GLSL}
float sq(float x) { return x * x; }
void main() {
  vec3 ro = cameraPosition - uAt, v = vP - ro; float len = length(v); vec3 rd = v / len; float R = 62.0, A = max(dot(rd.xz, rd.xz), 1e-5), B = dot(ro.xz, rd.xz), D = B * B - A * (dot(ro.xz, ro.xz) - R * R); if (D <= 0.0) discard; D = sqrt(D);
  float t0 = max((-B - D) / A, 1.0), t1 = min((-B + D) / A, rudSceneZ() * len / max(vZ, 1e-3)), ry = abs(rd.y) < 1e-6 ? 1e-6 : rd.y, y0 = (0.0 - ro.y) / ry, y1 = (uTop - ro.y) / ry; t0 = max(t0, min(y0, y1)); t1 = min(t1, max(y0, y1)); if (t1 <= t0) discard;
  vec2 pj = floor(gl_FragCoord.xy); float dt = (t1 - t0) / float(STEPS), t = t0 + dt * (0.3 + 0.4 * fract(52.9829189 * fract(dot(pj, vec2(0.06711056, 0.00583715))))), T = 1.0, reach = max(uTail - ${WALL.toFixed(1)}, 0.0); vec3 L = vec3(0.0);
  for (int i = 0; i < STEPS; i++, t += dt) {
    vec3 p = ro + rd * t, e = vec3(0.0); float r = length(p.xz) / 1.37, z = uTail - p.y, sig = 0.0, up = p.y - ${WALL.toFixed(1)}; vec3 q = vec3(p.x, p.y + uT * 26.0, p.z);
    float n = texture(uNoise, q * 0.021).r, m = texture(uNoise, vec3(p.x, p.y + uT * 60.0, p.z) * 0.062).r, f = n * 0.62 + m * 0.38;
    if (uOn > 0.0 && z > 0.0 && up > -1.0) { // the pillar
      float w = 3.1 + z * 0.035 + (n - 0.5) * 5.0 * smoothstep(2.0, 24.0, z), core = exp(-sq(r / max(w, 1.0)) * 1.6), k = z / 70.0; e += (lava(clamp(0.98 - k * 0.75 + (m - 0.5) * 0.6, 0.0, 1.15)) * 0.36 + vec3(7.0, 4.8, 2.7) * exp(-z * 0.16)) * core * uOn; sig += core * 0.05;
      // smoke it leaves standing: older further down, wider with age
      float age = z / (22.0 + uTail * 0.35), ws = 7.0 + 20.0 * (1.0 - exp(-age * 1.5)), rho = smoothstep(0.42, 0.56, f + 0.20 - 0.46 * smoothstep(0.35, 1.1, r / ws)) * smoothstep(0.22, 0.95, age) * smoothstep(1.3, 0.8, r / ws);
      sig += rho * 0.42; e += rho * 0.42 * (lava(0.44 * exp(-max(r - w, 0.0) * 0.30) * (0.55 + 0.9 * m)) * exp(-z * 0.012) + vec3(0.07, 0.075, 0.11) + uSunC * 0.26 * clamp(0.20 + (f - texture(uNoise, (q - vec3(${(SUN_DIR.x * -5).toFixed(2)}, -1.0, ${(SUN_DIR.z * -5).toFixed(2)})) * 0.021).r) * 3.4, 0.0, 1.8));
    }
    if (uVent > 0.0) { // steam forced out sideways under the eaves and through the bottom
      float g = uVent, a = atan(p.z, p.x), jet = 0.45 + 0.55 * sq(0.5 + 0.5 * cos(a * 7.0 + 0.6)), out1 = 7.0 + 24.0 * g * jet, ring = smoothstep(out1, out1 * 0.45, r) * smoothstep(6.6, 7.6, r), hi = exp(-sq((p.y - 28.5 - (r - 7.0) * 0.10) / max(1.2 + (r - 7.0) * 0.20, 1.0))), lo = exp(-max(p.y, 0.0) / (2.0 + (r - 7.0) * 0.16)) * smoothstep(9.0 + 38.0 * g * jet, 6.0, r) * smoothstep(6.6, 7.6, r);
      vec3 flow = vec3(p.x, 0.0, p.z) / max(r, 1.0) * uT; float cloud = texture(uNoise, p * 0.032 - flow * 0.8).r * 0.60 + texture(uNoise, p * 0.105 - flow * 2.2).r * 0.40, rho = smoothstep(0.50, 0.66, cloud + 0.34 * (ring * hi + lo) - 0.16) * min((ring * hi + lo) * 2.2, 1.0) * (1.0 - 0.25 * g); sig += rho * 0.55; e += rho * 0.55 * (vec3(0.13, 0.14, 0.20) + uSunC * 0.22 * clamp((cloud - texture(uNoise, p * 0.032 - flow * 0.8 + vec3(-0.10, 0.05, -0.12)).r * 0.60 - 0.18) * 3.0, 0.0, 1.0) + uSunC * 0.10 + vec3(1.0, 0.40, 0.11) * 1.7 * uBeam * exp(-max(r - 7.0, 0.0) * 0.10));
    }
    if (up > 0.0) { float c = r / (5.4 + up * 0.16), st = texture(uNoise, vec3(p.xz * 0.11 / (1.0 + up * 0.03), uT * 0.6)).r; e += mix(vec3(1.0, 0.80, 0.52), vec3(1.0, 0.45, 0.14), smoothstep(0.0, 1.2, c)) * uBeam * exp(-c * c * 1.5) * exp(-up / 15.0) * smoothstep(0.25, 0.8, st) * 0.62; } // light out of the opening
    L += T * e * dt; T *= exp(-sig * dt); if (T < 0.02) break;
  }
  gl_FragColor = vec4(min(L, vec3(60.0)), 1.0 - T); if (T > 0.998 && L.r < 0.002) discard;
}`;
/** Firelight on the neighbourhood: no real light (a new light would recompile every material in the city), just a lamp added from the depth buffer. */
const LAMP = /* glsl */ `varying vec3 vDir; uniform vec4 uFire; uniform vec3 uAt; void main() { float z = rudSceneZ(); if (z > 900.0) discard; vec3 rd = normalize(vDir), f = vec3(-viewMatrix[0][2], -viewMatrix[1][2], -viewMatrix[2][2]), p = cameraPosition + rd * z / dot(rd, f), g = cross(dFdx(p), dFdy(p)), v = uFire.xyz - p; if (length(p.xz - uAt.xz) < 11.5 && p.y - uAt.y > 0.5) discard;
  vec3 N = normalize(g + vec3(0.0, 1e-5, 0.0)); if (dot(N, rd) > 0.0) N = -N; float d2 = dot(v, v), l = max(dot(N, v) / sqrt(d2), 0.0); gl_FragColor = vec4(vec3(1.0, 0.40, 0.12) * uFire.w * (0.3 + 0.7 * l) * 300.0 / (d2 + 500.0), 0.0); }`;
const GRAIN_VERT = /* glsl */ `attribute vec4 aHow; uniform float uT, uPx; uniform vec4 uFire; uniform vec3 uAt; varying vec3 vC; ${HASH_GLSL}
void main() { vec3 r = h31(aHow.w * 611.0 + 3.0); float u = uT - ${(OPEN + 0.10).toFixed(2)} - aHow.z * 0.75, a = aHow.x * 6.2832; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec3(0.0); if (u <= 0.0) return;
  vec3 p = uAt + vec3(cos(a) * (7.4 + 1.8 * r.x), ${WALL.toFixed(1)}, sin(a) * (7.4 + 1.8 * r.x)) + vec3(cos(a), 0.0, sin(a)) * u * (3.0 + 15.0 * r.y * r.y) + vec3(0.0, u * (9.0 + 26.0 * r.z) - 9.8 * u * u, 0.0); if (p.y < uAt.y) return;
  vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; float px = (0.12 + 0.20 * r.x) * uPx * projectionMatrix[1][1] / -v.z; gl_PointSize = clamp(px, 1.5, 14.0); float d2 = dot(uFire.xyz - p, uFire.xyz - p); vC = vec3(0.72, 0.42, 0.10) * (0.35 + 0.5 * r.y + uFire.w * 420.0 / (d2 + 60.0)) * vec3(1.0, 0.8, 0.5) * min(px * px / 2.25, 1.0); }`;

export interface Silo { group: THREE.Group; warm(): void; update(t: number, withDonut: boolean): void; camera(t: number, cam: THREE.PerspectiveCamera, look: THREE.Vector3): void; dispose(): void }
export function* makeSilo(layout: CityLayout, q: Quality): Slices<Silo> {
  const s = layout.structures.find((a) => a.style === 'silo'), at = new THREE.Vector3(s?.x ?? 0, s?.y ?? 0, s?.z ?? 0), group = new THREE.Group(), low = q.tier === 'low'; group.name = 'silo';
  const uFire = { value: new THREE.Vector4(at.x, at.y + 20, at.z, 0) }, uT = { value: 0 }, seg = low ? 40 : 72, toCam = Math.atan2(SPOT.x, SPOT.z), junk: { dispose(): void }[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = group) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; parent.add(o); junk.push(g, m); return o; }, turn = (g: THREE.BufferGeometry) => g.rotateY(toCam + Math.PI); // LatheGeometry: u = 0 faces +z, so put u = 0.5 there instead
  group.position.copy(at);
  { // corrugated steel, real ribs: they catch the low sun
    const n = low ? 48 : 112, pts = Array.from({ length: n + 1 }, (_, i) => new THREE.Vector2(RAD + 0.09 * Math.sin(i / n * Math.PI * 2 * 30), i / n * WALL)), map = yield* canMap(low ? 0.5 : 1); junk.push(map);
    add(turn(new THREE.LatheGeometry(pts, seg)), lit({ map, roughness: 0.42, metalness: 0.55 }, uFire)); yield; add(new THREE.TorusGeometry(RAD + 0.05, 0.22, 8, seg).rotateX(Math.PI / 2).translate(0, WALL, 0), lit({ color: 0x6d7070, roughness: 0.5, metalness: 0.6 }, uFire));
    add(new THREE.CylinderGeometry(RAD - 0.25, RAD - 0.25, 16, seg, 1, true).translate(0, WALL - 8, 0), lit({ color: 0x4a4640, roughness: 0.9, metalness: 0, side: THREE.BackSide }, uFire, true)); yield;
  }
  // the roof: eight petals hinged at the eaves
  const petal = mergeGeometries([new THREE.CylinderGeometry(0.05, RAD + 0.4, 4.8, 8, 1, true, -Math.PI / 8, Math.PI / 4).translate(0, 2.4, -RAD), ...[-0.36, 0, 0.36].map((a) => new THREE.BoxGeometry(0.18, 0.32, 10.8).rotateX(Math.atan2(4.8, RAD + 0.4)).translate(0, 2.5, RAD / 2 + 0.2).rotateY(a).translate(0, 0, -RAD))])!, lids = new THREE.InstancedMesh(petal, lit({ color: 0x8b8f8d, roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide }, uFire), 8); lids.frustumCulled = false; lids.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(lids); junk.push(petal, lids.material as THREE.Material, lids); yield;
  const mA = new THREE.Matrix4(), mB = new THREE.Matrix4();
  // the missile
  const missile = new THREE.Group(); group.add(missile); {
    const p: [number, number][] = [[4.9, 0], [5.7, 0.7], [BODY, 1.9], [BODY, 35], [5.85, 36.2], [5.85, 46]]; for (let i = 1; i <= 16; i++) { const k = i / 16; p.push([5.85 * Math.sqrt(Math.max(1 - k * k * (0.72 + 0.28 * k), 0)), 46 + k * 18]); } p[p.length - 1][0] = 0.02;
    const g = turn(new THREE.LatheGeometry(p.map((a) => new THREE.Vector2(...a)), seg)), uv = g.attributes.uv, pos = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setY(i, pos.getY(i) / LEN); yield; const map = yield* hullMap(low ? 0.5 : 1); junk.push(map); add(g, lit({ map, roughness: 0.38, metalness: 0.05 }, uFire), missile); yield;
    const dark = lit({ color: 0x2b2c2f, roughness: 0.45, metalness: 0.7, side: THREE.DoubleSide }, uFire), white = lit({ color: 0xdedcd4, roughness: 0.4, metalness: 0.05 }, uFire);
    const fin = (i: number) => new THREE.ExtrudeGeometry(new THREE.Shape([[BODY - 0.3, 0.6], [BODY + 3.0, -2.0], [BODY + 3.0, 5.0], [BODY - 0.3, 16]].map((a) => new THREE.Vector2(...a as [number, number]))), { depth: 0.36, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 1 }).translate(0, 0, -0.18).rotateY(toCam + Math.PI / 4 + i * Math.PI / 2), bell = (i: number) => { const a = i * Math.PI / 2 + toCam, r = i === 4 ? 0 : 3.15; return new THREE.CylinderGeometry(1.0, 1.8, 3.4, 20, 1, true).translate(Math.cos(a) * r, -1.4, Math.sin(a) * r); };
    add(mergeGeometries([fin(0), fin(2)])!, lit({ color: 0xb3341f, roughness: 0.4, metalness: 0.05 }, uFire), missile); yield; add(mergeGeometries([fin(1), fin(3)])!, white, missile); add(mergeGeometries([0, 1, 2, 3, 4].map(bell))!, dark, missile); yield;
  }
  let donut: THREE.Mesh | null = null;
  // fire, smoke, steam, light on the street, and yes, some actual grain
  const blast = fxMesh(new THREE.BoxGeometry(1, 1, 1), fxMaterial({ uniforms: { uNoise: { value: noiseVolume() }, uAt: { value: at }, uSunC: { value: SUN_COLOR }, uT, uTail: { value: 0 }, uOn: { value: 0 }, uBeam: { value: 0 }, uVent: { value: 0 }, uTop: { value: 60 } }, side: THREE.BackSide, defines: { STEPS: { low: 20, medium: 30, high: 40, ultra: 56 }[q.tier] },
    vertexShader: 'uniform vec3 uAt; uniform float uTop; varying vec3 vP; varying float vZ; void main() { vP = (position + vec3(0.0, 0.5, 0.0)) * vec3(126.0, uTop, 126.0); vec4 v = viewMatrix * vec4(vP + uAt, 1.0); vZ = -v.z; gl_Position = projectionMatrix * v; }', fragmentShader: BLAST }), 20), bu = (blast.material as THREE.ShaderMaterial).uniforms; blast.name = 'launch';
  const lamp = new THREE.Mesh(screenTriangle(), fxMaterial({ uniforms: { uFire, uAt: { value: at } }, vertexShader: VIEW_RAY_VERT, fragmentShader: LAMP })); lamp.frustumCulled = false; lamp.renderOrder = -20; lamp.layers.set(LAYER_FX); lamp.name = 'lamp';
  const n = low ? 700 : 2400, r = lcg(31), how = new Float32Array(n * 4).map(() => r()), gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); gg.setAttribute('aHow', new THREE.BufferAttribute(how, 4));
  const gm = new THREE.ShaderMaterial({ uniforms: { uT, uFire, uAt: { value: at }, uPx: { value: 400 } }, vertexShader: GRAIN_VERT, fragmentShader: 'varying vec3 vC; void main() { vec2 q = (gl_PointCoord * 2.0 - 1.0) * vec2(1.6, 1.0); if (dot(q, q) > 1.0) discard; gl_FragColor = vec4(vC * (1.0 - 0.4 * gl_PointCoord.y), 1.0); }', toneMapped: false }), grain = new THREE.Points(gg, gm); grain.frustumCulled = false; grain.name = 'grain'; grain.onBeforeRender = (x) => { const t = x.getRenderTarget(); gm.uniforms.uPx.value = (t ? t.height : x.domElement.height) / 2; gm.uniformsNeedUpdate = true; };
  group.add(blast, lamp, grain); junk.push(blast.geometry, blast.material as THREE.Material, lamp.material as THREE.Material, gg, gm);
  return {
    group,
    warm() { const g = sharedModels()?.donut(); if (g && !donut) { donut = new THREE.Mesh(g, lit({ vertexColors: true, roughness: 0.42, metalness: 0 }, uFire, false, 0.30)); donut.frustumCulled = false; donut.name = 'topping'; missile.add(donut); junk.push(donut.material as THREE.Material); } },
    update(t, withDonut) {
      const y = tailAt(t), on = smoothstep(LIT - 0.10, LIT + 0.12, t), fl = 1 + 0.06 * Math.sin(t * 91) + 0.05 * Math.sin(t * 157 + 1), beam = smoothstep(OPEN, 0.22, t); uT.value = t; missile.position.y = y; missile.rotation.z = 0.006 * Math.sin(t * 7);
      for (let i = 0; i < 8; i++) { const k = Math.max(0, t - OPEN - 0.012 * ((i * 5) % 8)), open = 2.5 * (1 - Math.exp(-k * 11) * (Math.cos(k * 14) + 0.4 * Math.sin(k * 14))); lids.setMatrixAt(i, mA.makeRotationY((i + 0.5) * Math.PI / 4 + toCam).multiply(mB.makeTranslation(0, WALL, RAD)).multiply(mB.makeRotationX(open))); } lids.instanceMatrix.needsUpdate = true;
      uFire.value.set(at.x, at.y + Math.max(y - 6, 14), at.z, (0.35 * beam + 0.9 * on) * fl); bu.uTail.value = y; bu.uTop.value = Math.max(62, y + 1); bu.uOn.value = on * fl; bu.uBeam.value = 0.60 * beam * (1 - 0.85 * smoothstep(0.2, 0.5, t)) * fl; bu.uVent.value = t < OPEN ? 0 : 1 - Math.exp(-(t - OPEN) * 2.1);
      // the donut had come to rest on the roof; the roof throws it up, the nose catches it
      this.warm(); if (donut) { donut.visible = withDonut; const k = Math.max(0, t - OPEN), hop = 34.6 + 34 * k - 60 * k * k, seat = y + LEN - 2.6, on1 = smoothstep(-2, 1, seat - hop), sway = 0.03 + 0.05 * on1; donut.position.set(0.14 * Math.sin(t * 9) * on1, Math.max(hop, seat) - y, 0); donut.rotation.set(-Math.PI / 2 + sway * Math.sin(t * 8.3) + 0.35 * k * (1 - on1), sway * Math.sin(t * 6.7 + 1), t * 0.5); }
    },
    camera(t, cam, look) {
      const tall = cam.aspect < 1, nose = tailAt(t - 0.05) + LEN, k = smoothstep(0.55, 1.5, t), z = SPOT.z + (tall ? 14 : 0), a = Math.atan2(nose - SPOT.y, z) - 0.29, lo = tall ? 0.34 : 0.33, tilt = lo + Math.log(1 + Math.exp((a - lo) * 14)) / 14; // follow the nose, softly, from a resting frame of the whole silo
      cam.position.set(at.x + SPOT.x + 1.5 * k, at.y + SPOT.y, at.z + z); cam.fov = (tall ? 68 : 60) - 15 * k; look.set(at.x + 0.5, at.y + SPOT.y + z * Math.tan(tilt), at.z);
    },
    dispose() { for (const j of junk) j.dispose(); group.clear(); },
  };
}
