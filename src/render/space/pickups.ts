/** Holographic pickup rings (orbit and approach), the red-tape ones, and the airborne targets over the city. */
import * as THREE from 'three';
// @ts-expect-error three ships no types for this one
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { APPROACH } from '../../config.ts';
import type { AirborneType, CityLayout, PickupDef, PickupType, Quality, SimEvent } from '../../types.ts';
import { ENV_UNIFORMS } from '../env.ts';
import { makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { Breakup } from './breakup.ts';
import { type BurstStyle, Shards } from './shards.ts';
import { fxBlending } from '../passes.ts';
import { sharedModels, worldOf } from './util.ts';

const CELL: Record<PickupType, number> = { x2: 0, x3: 1, x5: 2, half: 3, fuel: 4, cash: 5, x4: 2, heartbreaker: 3, crashbreaker: 4 };
const COLOR: Record<PickupType, [number, number, number]> = { x2: [0.30, 0.82, 1.0], x3: [1.0, 0.66, 0.16], x5: [1.0, 0.24, 0.42], half: [1.0, 0.07, 0.035], fuel: [0.42, 1.0, 0.58], cash: [0.62, 1.0, 0.24], x4: [1.0, 0.24, 0.42], heartbreaker: [1.0, 0.07, 0.035], crashbreaker: [1.0, 0.66, 0.16] };
const FACE = `italic 900 %px "Barlow Condensed", "Arial Narrow", sans-serif-condensed, sans-serif`;
const face = (px: number) => FACE.replace('%', String(px));

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = false): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
}
/** Six glyph cells: white fill in R, soft outline glow in G. */
const glyphs = () => canvasTexture(1536, 256, (c) => {
  c.fillStyle = '#000'; c.fillRect(0, 0, 1536, 256); c.textAlign = 'center'; c.textBaseline = 'middle';
  const text = (i: number, s: string, px: number, small = '') => { const x = i * 256 + 128; c.save(); c.beginPath(); c.rect(i * 256, 0, 256, 256); c.clip(); c.shadowColor = '#0f0'; c.shadowBlur = 26; c.fillStyle = '#0f0'; c.font = face(px); const sw = small ? 66 : 0, w = c.measureText(s).width; for (let k = 0; k < 2; k++) { c.fillText(s, x + sw / 2, 134); } c.shadowBlur = 0; c.fillStyle = '#ff0'; c.fillText(s, x + sw / 2, 134); if (small) { const cx = x - w / 2 - 6, d = 27; c.strokeStyle = '#ff0'; c.lineWidth = 24; c.beginPath(); c.moveTo(cx - d - 4, 146 - d); c.lineTo(cx + d - 4, 146 + d); c.moveTo(cx + d + 4, 146 - d); c.lineTo(cx - d - 12, 146 + d); c.stroke(); } c.restore(); };
  text(0, '2', 232, '×'); text(1, '3', 232, '×'); text(2, '5', 232, '×'); text(3, '½', 210); text(5, '$', 226);
  c.save(); c.translate(4 * 256 + 128, 134); c.shadowColor = '#0f0'; c.shadowBlur = 26; for (const f of ['#0f0', '#0f0', '#ff0']) { c.fillStyle = f; if (f === '#ff0') c.shadowBlur = 0; c.beginPath(); c.moveTo(26, -104); c.lineTo(-52, 14); c.lineTo(-6, 14); c.lineTo(-28, 98); c.lineTo(56, -28); c.lineTo(8, -28); c.closePath(); c.fill(); } c.restore();
});

/** Five concentric light planes per ring; a taken ring slips over the hull, tightens and shatters into light. */
function makeRings(defs: PickupDef[]) {
  const LAYERS = 5, n = defs.length * LAYERS, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
  const pos = new Float32Array(n * 4), dir = new Float32Array(n * 4), col = new Float32Array(n * 4), t0 = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(-1), 1); t0.setUsage(THREE.DynamicDrawUsage); const v = new THREE.Vector3();
  defs.forEach((p, i) => { for (let k = 0; k < LAYERS; k++) { const j = i * LAYERS + k; if (p.stage === 'orbit') v.set(0, 0, 1); else v.set(APPROACH.X - p.x, APPROACH.Y - p.y, APPROACH.Z - p.z).normalize(); pos.set([p.x, p.y, p.z, p.r], j * 4); dir.set([v.x, v.y, v.z, k], j * 4); col.set([...COLOR[p.type], CELL[p.type]], j * 4); } });
  g.setAttribute('aPos', new THREE.InstancedBufferAttribute(pos, 4)); g.setAttribute('aDir', new THREE.InstancedBufferAttribute(dir, 4)); g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 4)); g.setAttribute('aT0', t0);
  const uniforms = { uShip: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3(0, 0, -1) }, /** The ring ship while it is still to be found: xyz, w = 1. */ uHub: { value: new THREE.Vector4() }, uGlyph: { value: glyphs() } };
  // Drawn with the opaque layer (full resolution, MSAA, real depth test) so hairlines and numerals stay crisp; still pure light.
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uTime: ENV_UNIFORMS.uTime }, toneMapped: false, vertexShader: /* glsl */ `attribute vec4 aPos, aDir, aCol; attribute float aT0; uniform vec3 uShip, uFwd; uniform vec4 uHub; uniform float uTime; varying vec2 vQ; varying vec4 vCol; varying float vR; varying float vK; varying float vFade; varying float vHit; varying float vDist; varying float vAge;
void main() {
  float k = aDir.w, age = aT0 >= 0.0 ? uTime - aT0 : -1.0; vec3 c = aPos.xyz, F = aDir.xyz; float r = aPos.w; vHit = 0.0; vFade = 1.0; vAge = max(age, 0.0);
  if (age > 0.62 || aPos.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (age >= 0.0) { float a = age / 0.62, e = 1.0 - pow(1.0 - a, 3.0); F = -uFwd; c = uShip + uFwd * mix(-6.0 - k * 5.0, 58.0 + k * 16.0, e); r = mix(r, 6.5 + k * 1.2, smoothstep(0.0, 0.45, a)) * (1.0 + 1.6 * smoothstep(0.55, 1.0, a)); vHit = 1.0; vFade = (1.0 - a) * (1.0 - a); if (k > 3.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } }
  else c -= F * (k < 3.5 ? k * k * 3.4 : -0.5);
  vec3 R = normalize(cross(vec3(0.0, 1.0, 0.0), F)), U = cross(F, R); float dist = distance(cameraPosition, c); vDist = dist; if (age < 0.0) { // never smaller on screen than you can read; true size well before contact
    float big = max(r, min(dist, 1250.0) * 0.037); vec3 a = c - cameraPosition, b = uHub.xyz - cameraPosition; float veil = uHub.w * step(dist, length(b)) * smoothstep(350.0, 650.0, dist) * (1.0 - smoothstep(1.0, 1.5, length(cross(a, normalize(b))) / big));
    r = mix(big, r, veil); vFade = 1.0 - veil * (k > 3.5 ? 0.88 : 0.6); // but not in front of the ship whose sign says: line up with the hub
  }
  float s = r * 1.30;
  if (k > 3.5) { s = r * 0.72; vFade *= smoothstep(26.0, 130.0, dist); R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); }
  if (dot(cameraPosition - c, F) < 0.0 && age < 0.0) vFade *= 0.35; vFade *= 1.0 - smoothstep(2600.0, 3300.0, dist);
  vec3 w = c + (R * position.x + U * position.y) * s; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); vQ = position.xy * (k > 3.5 ? 1.0 : 1.30 * r); vCol = aCol; vR = r; vK = k;
}`,
    fragmentShader: /* glsl */ `uniform sampler2D uGlyph; float sq(float x) { return x * x; } uniform float uTime; varying vec2 vQ; varying vec4 vCol; varying float vR; varying float vK; varying float vFade; varying float vHit; varying float vDist; varying float vAge;
/** Hairline that never gets thinner than a pixel; energy is mostly kept so it survives distance. */
float ln(float d, float w, float px) { float h = max(w, px * 0.9); return exp(-d * d / (h * h)) * pow(w / h, 0.55); }
void main() {
  vec3 col = vCol.rgb; float a = 0.0; vec3 e;
  if (vK > 3.5) { vec2 uv = vec2((vCol.a + clamp(vQ.x, -0.98, 0.98) * 0.5 + 0.5) / 6.0, 0.5 + vQ.y * 0.5); vec2 g = texture2D(uGlyph, uv).rg; float body = g.r, glow = max(g.g - g.r, 0.0); e = mix(vec3(1.0), col, 0.30) * body * 2.7 + col * glow * 1.15; a = body * 0.35 + glow * 0.22; }
  else {
    float r = length(vQ), px = fwidth(r) + 1e-4, an = atan(vQ.y, vQ.x), R = vR, th = uTime * (vK < 0.5 ? 0.35 : -0.22 * vK); float l = 0.0;
    if (vK < 0.5) {
      l += ln(r - R, 0.16, px) * 1.5 + ln(r - R * 0.955, 0.07, px) * 0.55;
      float seg = abs(fract((an + th) * 3.0 / 6.28318) - 0.5) * 2.0; l += ln(r - R * 1.075, 0.42, px) * smoothstep(0.52, 0.56, seg) * 0.95; // three heavy rotating arcs
      float tk = abs(fract((an - th * 0.6) * 72.0 / 6.28318) - 0.5) * 6.28318 * r / 72.0, maj = step(abs(fract((an - th * 0.6) * 12.0 / 6.28318 - 0.08333) - 0.5) * 12.0, 1.01); l += (1.0 - smoothstep(0.05 + px, 0.10 + px * 2.0, tk)) * smoothstep(R * 1.105 - px, R * 1.11, r) * smoothstep(R * (1.13 + 0.03 * maj) + px, R * (1.13 + 0.03 * maj), r) * 0.5 / (1.0 + px * 6.0);
      float br = abs(abs(an) - 0.7854), b2 = abs(abs(an) - 2.3562); l += ln(r - R * 1.20, 0.12, px) * smoothstep(0.17, 0.15, min(br, b2)) * 0.9; // corner brackets
      l += exp(-sq((r - R) / (R * 0.10))) * 0.085 + smoothstep(R, R * 0.2, r) * 0.0;
    } else { float sw = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 5.0 - vK * 1.3), 3.0); l += ln(r - R * (1.0 - vK * 0.012), 0.10, px) * (0.75 - vK * 0.14) * sw; float seg = fract((an + th) * 24.0 / 6.28318); l *= 0.55 + 0.45 * step(0.35, seg); }
    e = mix(col, vec3(1.0), clamp(l * 0.35, 0.0, 0.7)) * l * (2.6 + 3.5 * vHit); a = 0.0;
  }
  #ifdef SOLID
  if (vK < 3.5 || max(e.r, max(e.g, e.b)) * vFade < 1.4) discard;
  #endif
  gl_FragColor = vec4(e * vFade, a * vFade);
}`,
  });
  // The numerals also write depth, so clouds and smoke (drawn later, on the FX layer) stay behind them.
  const solid = mat.clone(); solid.uniforms = mat.uniforms; solid.defines = { SOLID: '' }; solid.colorWrite = false; fxBlending(mat); mat.depthTest = true;
  const mesh = new THREE.Mesh(g, mat), core = new THREE.Mesh(g, solid); mesh.frustumCulled = core.frustumCulled = false; mesh.renderOrder = 70; mesh.add(core);
  return { mesh, uniforms, show(i: number, on: boolean) { const a = g.getAttribute('aPos'); for (let k = 0; k < LAYERS; k++) a.setW(i * LAYERS + k, on ? defs[i].r : 0); a.needsUpdate = true; }, take(id: number, time: number) { for (let k = 0; k < LAYERS; k++) t0.setX(id * LAYERS + k, time); t0.needsUpdate = true; }, reset() { (t0.array as Float32Array).fill(-1); t0.needsUpdate = true; } };
}

/** Bureaucracy, wound around the good intentions: hazard tape on the rim, printed red tape across the opening. */
function makeTape(p: PickupDef, low: boolean): THREE.Mesh {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [], R = p.r, a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), nn = new THREE.Vector3();
  const strip = (pts: THREE.Vector3[], wid: THREE.Vector3[], len: number, kind: number) => { const o = pos.length / 3; pts.forEach((q, i) => { t.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]); nn.crossVectors(t, wid[i]).normalize(); for (const s of [-1, 1]) { a.copy(q).addScaledVector(wid[i], s); pos.push(a.x, a.y, a.z); nor.push(nn.x, nn.y, nn.z); uv.push((i / (pts.length - 1)) * len, (s * 0.5 + 0.5) * 0.98 + kind); } if (i) { const k = o + i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }); };
  const N = low ? 320 : 560, turns = 19, tube = 1.15, P: THREE.Vector3[] = [], W: THREE.Vector3[] = [];
  for (let i = 0; i <= N; i++) { const u = (i / N) * Math.PI * 2, w = u * turns, wob = 1 + 0.22 * Math.sin(u * 7) + 0.12 * Math.sin(u * 23 + 1), c = Math.cos(u), s = Math.sin(u), rr = R + Math.cos(w) * tube * wob; P.push(new THREE.Vector3(c * rr, s * rr, Math.sin(w) * tube * wob)); W.push(new THREE.Vector3(-s, c, 0.25).normalize().multiplyScalar(1.25)); }
  strip(P, W, 60, 0);
  const cross = (ang: number, off: number, sag: number, z: number, w: number) => { const L = Math.sqrt(R * R - off * off) * 1.02, A: THREE.Vector3[] = [], B: THREE.Vector3[] = [], c = Math.cos(ang), s = Math.sin(ang); for (let i = 0; i <= 28; i++) { const x = (i / 28) * 2 - 1, y = off - sag * (1 - x * x), tw = Math.sin(x * 2.2 + ang) * 0.35; b.set(x * L, y, z * (1 - x * x) + Math.sin(x * 9 + ang * 5) * 0.25); A.push(new THREE.Vector3(b.x * c - b.y * s, b.x * s + b.y * c, b.z)); B.push(new THREE.Vector3(-s * Math.cos(tw), c * Math.cos(tw), Math.sin(tw)).multiplyScalar(w)); } strip(A, B, 2, 1); };
  cross(0.30, 0.30 * R, 0.6, 1.6, 2.5); cross(-0.42, -0.36 * R, 0.8, -1.4, 2.5); cross(1.25, 0.52 * R, 0.4, 0.6, 2.0); cross(-1.05, 0.55 * R, 0.5, -0.8, 2.0);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const tex = canvasTexture(2048, 128, (c) => { c.fillStyle = '#c40a10'; c.fillRect(0, 0, 2048, 128); c.fillStyle = '#fff4ea'; c.fillRect(0, 7, 2048, 6); c.fillRect(0, 115, 2048, 6); c.font = face(104); c.textBaseline = 'middle'; const s = `${p.label}  ■  `, w = c.measureText(s).width, k = Math.max(1, Math.round(2048 / w)); c.save(); c.scale(2048 / (w * k), 1); for (let i = 0; i < k; i++) c.fillText(s, i * w, 68); c.restore(); }, true); tex.wrapS = THREE.RepeatWrapping;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { ...ENV_UNIFORMS, uTex: { value: tex } }, vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vW; uniform float uTime; void main(){ vUv = uv; vec3 p = position; p.z += sin(uv.x * 9.0 + uTime * 5.0) * 0.10 * step(1.0, uv.y); vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `uniform sampler2D uTex; uniform vec3 uSunDir, uSunColor; varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main() { vec3 c; if (vUv.y < 0.99) { float s = fract(vUv.x * 1.6 + vUv.y * 0.55), w = fwidth(vUv.x * 1.6 + vUv.y * 0.55); c = mix(vec3(0.95, 0.62, 0.03), vec3(0.015), smoothstep(0.5 - w, 0.5 + w, s) * smoothstep(1.0, 1.0 - w * 2.0, s)); c = mix(c, vec3(0.5, 0.33, 0.02), smoothstep(0.35, 1.1, w)); } else c = texture2D(uTex, vec2(gl_FrontFacing ? -vUv.x : vUv.x, vUv.y - 1.0)).rgb;
      vec3 n = normalize(vN), v = normalize(cameraPosition - vW); if (dot(n, v) < 0.0) n = -n; float d = max(dot(n, uSunDir), 0.0), tr = max(-dot(n, uSunDir), 0.0), s = pow(max(dot(n, normalize(v + uSunDir)), 0.0), 50.0); gl_FragColor = vec4(c * (0.62 + uSunColor * (d * 0.45 + tr * 0.22)) + uSunColor * s * 0.35, 1.0); }` }));
  m.position.set(p.x, p.y, p.z); if (p.stage === 'approach') m.lookAt(APPROACH.X, APPROACH.Y, APPROACH.Z); m.userData.home = m.quaternion.clone(); return m;
}

/** The same vertices with a coarser index: what a model is worth once it is only a few dozen pixels wide. */
function coarse(g: THREE.BufferGeometry, triangles: number): THREE.BufferGeometry {
  const P = g.getAttribute('position'), N = g.getAttribute('normal'), C = g.getAttribute('color'), n = P.count, pos = new Float32Array(n * 3), at = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) { pos.set([P.getX(i), P.getY(i), P.getZ(i)], i * 3); at.set([N.getX(i), N.getY(i), N.getZ(i), C.getX(i), C.getY(i), C.getZ(i)], i * 6); }
  // 'Permissive' may fold hard edges and colour seams, which these models are full of; without it, it gets stuck halfway and starts leaving parts out. Shape first, then paint.
  const simpler = (from: Uint32Array, count: number, err: number) => (MeshoptSimplifier as { simplifyWithAttributes(...a: unknown[]): [Uint32Array<ArrayBuffer>, number] }).simplifyWithAttributes(from, pos, 3, at, 6, [0.02, 0.02, 0.02, 0.06, 0.06, 0.06], null, count * 3, err, ['Permissive'])[0];
  // Wide hoops as thin as a finger, the guards of rotors, are within any tolerance of not being there, and cannot be folded into fewer sides. They become a ribbon between vertices they already have, top outside to bottom inside, to be seen from everywhere.
  const hoop = (l: number[], flat: number): number[] | null => {
    const [p, q] = [(flat + 1) % 3, (flat + 2) % 3], K = 9, hi = new Int32Array(K).fill(-1), lo = new Int32Array(K).fill(-1), at = (i: number, a: number) => pos[i * 3 + a], c = box.getCenter(v).toArray(), o: number[] = []; let inner = Infinity, outer = 0;
    for (const i of l) { const r = Math.hypot(at(i, p) - c[p], at(i, q) - c[q]); inner = Math.min(inner, r); outer = Math.max(outer, r); } if (inner < outer * 0.8) return null; // blades and plates are no hoops
    for (let k = 0; k < K; k++) { const w = (k / K) * Math.PI * 2, x = c[p] + Math.cos(w) * outer, y = c[q] + Math.sin(w) * outer, near = (d: number) => l.reduce((b, i) => { const s = Math.hypot(at(i, p) - x, at(i, q) - y) - d * (at(i, flat) - c[flat]) * 2 - d * 0.5 * Math.hypot(at(i, p) - c[p], at(i, q) - c[q]); return s < b[1] ? [i, s] : b; }, [-1, Infinity])[0]; hi[k] = near(1); lo[k] = near(-1); }
    for (let k = 0; k < K; k++) { const m = (k + 1) % K, [A, B, C, D] = [hi[k], hi[m], lo[m], lo[k]]; o.push(A, B, C, A, C, D, A, C, B, A, D, C); } return o;
  };
  const full = g.index!.array, first = new Map<string, number>(), up = Uint32Array.from({ length: n }, (_, i) => { const k = `${Math.round(pos[i * 3] * 1e3)},${Math.round(pos[i * 3 + 1] * 1e3)},${Math.round(pos[i * 3 + 2] * 1e3)}`; if (!first.has(k)) first.set(k, i); return first.get(k)!; });
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let i = 0; i < full.length; i += 3) { const r = root(full[i]); up[root(full[i + 1])] = r; up[root(full[i + 2])] = root(r); }
  const parts = new Map<number, number[]>(); for (let i = 0; i < full.length; i += 3) { const r = root(full[i]); let l = parts.get(r); if (!l) parts.set(r, l = []); l.push(full[i], full[i + 1], full[i + 2]); }
  const size = new THREE.Vector3(), box = new THREE.Box3(), v = new THREE.Vector3(), R = g.boundingSphere!.radius, bulk: number[] = [], hoops: number[] = [];
  for (const l of parts.values()) { box.makeEmpty(); for (const i of l) box.expandByPoint(v.fromArray(pos, i * 3)); box.getSize(size); const d = size.toArray(), flat = d.indexOf(Math.min(...d)), ring = l.length > 120 && d[flat] < 0.03 * R && Math.min(d[(flat + 1) % 3], d[(flat + 2) % 3]) > 0.3 * R ? hoop(l, flat) : null; for (const i of ring ?? l) (ring ? hoops : bulk).push(i); }
  const idx = [...simpler(Uint32Array.from(bulk), triangles - hoops.length / 3, 0.1), ...hoops];
  const o = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) o.setAttribute(k, a); o.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1)); o.boundingSphere = g.boundingSphere; return o;
}
/** Triangles of a distant one. */ const FAR: Record<AirborneType, number> = { blimp: 460, weatherballoon: 340, drone: 400, banner: 440 };
/** What the detailed versions may cost in all, per tier, and how big (radius over half the height of the picture) one must be to deserve it. */
const NEAR: Record<Quality['tier'], [number, number]> = { low: [3600, 0.17], medium: [9000, 0.1], high: [13000, 0.075], ultra: [36000, 0.05] };

const AIR_BURST: Record<AirborneType, Partial<BurstStyle>> = { blimp: { size: 3.2, speed: 34, mix: [0, 0.05, 0.6], tint: [0.75, 0.72, 0.68], life: 6 }, weatherballoon: { size: 1.6, speed: 24, mix: [0, 0.12, 0.6], tint: [0.9, 0.88, 0.84] }, drone: { size: 0.5, speed: 26, mix: [0, 0, 0.5], tint: [0.12, 0.13, 0.15] }, banner: { size: 1.5, speed: 22, mix: [0, 0, 0.7], tint: [0.85, 0.2, 0.12] } };

export function createPickups(layout: CityLayout, quality: Quality, models: ModelLibrary | null = sharedModels()): RenderModule {
  const object = new THREE.Group(); object.name = 'pickups'; const defs = [...layout.pickups].sort((a, b) => a.id - b.id), rings = makeRings(defs); object.add(rings.mesh);
  const tapes = defs.map((p) => (p.type === 'half' ? makeTape(p, quality.tier === 'low') : null)), when = new Float32Array(defs.length).fill(-1); for (const t of tapes) if (t) object.add(t);
  const shards = new Shards(Math.round(80 * Math.min(1.2, quality.particles)) + 20, 4, new THREE.Color(0.14, 0.12, 0.16)); object.add(shards.mesh);
  const types = [...new Set(layout.airborne.map((a) => a.type))], mat = makeSurfMaterial({ feature: 1.5 }), dummy = new THREE.Object3D();
  // Each kind twice: the model itself for the few that are close, a coarse one for the rest. Only the close ones cast shadows, onto themselves: what the sun does with something at 400 m lands in the sea.
  const air = models ? types.map((type) => { const list = layout.airborne.filter((a) => a.type === type), full = models.airborne(type), [near, far] = [0, 1].map((k) => { const m = new THREE.InstancedMesh(full, mat, list.length); m.castShadow = !k; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.name = `${type}-${k ? 'far' : 'near'}`; object.add(m); return m; }); return { near, far, list, cost: full.index!.count / 3, size: new Float32Array(list.length) }; }) : [];
  if (models) void (MeshoptSimplifier as { ready: Promise<void> }).ready.then(() => { types.forEach((type, i) => { air[i].far.geometry = coarse(models.airborne(type), FAR[type]); }); }, () => {}); // without it the far ones stay as they are
  let afford = NEAR[quality.tier]; const eye = new THREE.Matrix4(), q = new THREE.Vector3();
  const parts = models ? new Breakup(types.map((key) => ({ key, geometry: models.airborne(key), count: Math.min(3, layout.airborne.filter((a) => a.type === key).length) })), (k) => ({ speed: k === 'blimp' ? 34 : 22, drag: 0.9, life: 7, gravity: k === 'weatherballoon' || k === 'banner' ? 5 : 9.8, cell: k === 'blimp' ? 6 : k === 'drone' ? 1.5 : 3 }), 1.5) : null; if (parts) object.add(parts.group);
  const pose = (a: (typeof layout.airborne)[number], time: number) => { const s = time * (a.type === 'drone' ? 2.1 : 0.5) + a.id * 1.7; dummy.position.set(a.x, a.y + Math.sin(s) * (a.type === 'blimp' ? 1.5 : 0.7), a.z); dummy.rotation.set(Math.sin(s * 0.8) * (a.type === 'drone' ? 0.09 : 0.03), a.yaw + (a.type === 'weatherballoon' ? s * 0.3 : 0), Math.cos(s * 0.9) * 0.05); };
  /** Sorts the airborne targets into near, far and out of sight. */
  const fly = (f: FrameCtx) => {
    const c = f.camera, t = Math.tan(c.fov * Math.PI / 360); eye.copy(c.matrixWorld).invert(); let left = afford[0];
    for (const a of air) for (let i = 0; i < a.list.length; i++) { const d = a.list[i]; q.set(d.x, d.y, d.z).applyMatrix4(eye); const r = d.r * 1.3, z = -q.z, h = Math.max(1, z) * t; a.size[i] = f.sim.airborneHit[d.id] || z < -r || Math.abs(q.y) > h * 1.15 + r * 1.3 || Math.abs(q.x) > h * c.aspect * 1.15 + r * 1.3 ? 0 : d.r / h; }
    for (;;) { // the biggest first, as long as the money lasts
      let best = null as (typeof air)[number] | null, k = 0, s = 0; for (const a of air) for (let i = 0; i < a.list.length; i++) if (a.size[i] > s) { s = a.size[i]; best = a; k = i; } if (!best) break; best.size[k] = 0;
      const rich = s > afford[1] && left >= best.cost, m = rich ? best.near : best.far; if (rich) left -= best.cost; pose(best.list[k], f.time); dummy.scale.setScalar(1); dummy.updateMatrix(); m.setMatrixAt(m.count++, dummy.matrix); m.instanceMatrix.needsUpdate = true;
    }
  };
  const hub = layout.satellites.find((q) => q.ring), shown: (boolean | null)[] = defs.map(() => null), fwd = new THREE.Vector3(), ship = new THREE.Vector3(), tmp = new THREE.Vector3();
  return {
    object,
    update(f: FrameCtx) {
      const space = worldOf(f.sim) !== 'city', { sim } = f, r = sim.rocket; rings.mesh.visible = f.phase !== 'crash' && f.phase !== 'settled' && f.phase !== 'entry' && f.phase !== 'docking' && f.sim.world !== 'moon';
      ship.fromArray(r.prev).lerp(tmp.fromArray(r.pos), f.alpha); fwd.fromArray(r.vel).normalize(); rings.uniforms.uShip.value.copy(ship); rings.uniforms.uFwd.value.copy(fwd); if (hub) rings.uniforms.uHub.value.set(hub.x, hub.y, hub.z, space && !sim.docked && !sim.satelliteHit[hub.id] ? 1 : 0);
      // both stages share one coordinate range near z = 0, so only the current stage's instances may show
      for (let i = 0; i < defs.length; i++) {
        const p = defs[i], here = (p.stage === 'orbit') === space, taken = !!sim.pickupTaken[p.id]; if (taken && when[i] < 0) { when[i] = f.time - 1; rings.take(i, f.time - 1); }
        if (here !== shown[i]) { shown[i] = here; rings.show(i, here); }
        const t = tapes[i]; if (!t) continue; const age = when[i] < 0 ? -1 : f.time - when[i]; t.visible = here && rings.mesh.visible && age < 0.4;
        if (t.visible) { if (age < 0) { t.position.set(p.x, p.y, p.z); t.quaternion.copy(t.userData.home); t.scale.setScalar(1); } else { t.position.copy(ship).addScaledVector(fwd, age * 50 - 4); t.rotateZ(f.dt * 9); t.scale.setScalar(Math.max(0.12, 1 - age * 2.2)); } }
      }
      for (const a of air) { a.near.count = a.far.count = 0; a.near.visible = a.far.visible = !space; } if (!space) fly(f);
      parts?.update(f.time);
    },
    onEvents(events: readonly SimEvent[], f: FrameCtx) {
      for (const e of events) {
        if (e.t === 'pickup') { const i = defs.findIndex((p) => p.id === e.id); when[i] = f.time; rings.take(i, f.time); }
        else if (e.t === 'airborne') { const a = layout.airborne.find((q) => q.id === e.id)!; shards.burst(e.pos[0], e.pos[1], e.pos[2], e.vel[0] * 0.35, e.vel[1] * 0.35, e.vel[2] * 0.35, f.time, a.r, { mix: [0, 0, 0.7], tint: [0.6, 0.6, 0.6], size: 2, speed: 26, gravity: 7, drag: 0.7, life: 5, ...AIR_BURST[a.type] }); pose(a, f.time); dummy.scale.setScalar(1); dummy.updateMatrix(); parts?.burst(a.type, dummy.matrix, e.vel[0] * 0.35, e.vel[1] * 0.35, e.vel[2] * 0.35, f.time); }
      }
    },
    setQuality(q) { afford = NEAR[q.tier]; },
    reset() { rings.reset(); when.fill(-1); shown.fill(null); shards.reset(); parts?.reset(); },
  };
}
