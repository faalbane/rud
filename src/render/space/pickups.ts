/** Holographic pickup rings (orbit and approach), the red-tape ones, and the airborne targets over the city. */
import * as THREE from 'three';
import { APPROACH } from '../../config.ts';
import type { AirborneType, CityLayout, PickupDef, PickupType, Quality, SimEvent } from '../../types.ts';
import { ENV_UNIFORMS } from '../env.ts';
import { makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { Breakup } from './breakup.ts';
import { type BurstStyle, Shards } from './shards.ts';
import { fxBlending } from '../passes.ts';
import { sharedModels } from './util.ts';

const CELL: Record<PickupType, number> = { x2: 0, x3: 1, x5: 2, half: 3, fuel: 4, cash: 5 };
const COLOR: Record<PickupType, [number, number, number]> = { x2: [0.30, 0.82, 1.0], x3: [1.0, 0.66, 0.16], x5: [1.0, 0.24, 0.42], half: [1.0, 0.07, 0.035], fuel: [0.42, 1.0, 0.58], cash: [0.62, 1.0, 0.24] };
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
  const uniforms = { uShip: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3(0, 0, -1) }, uGlyph: { value: glyphs() } };
  // Drawn with the opaque layer (full resolution, MSAA, real depth test) so hairlines and numerals stay crisp; still pure light.
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uTime: ENV_UNIFORMS.uTime }, toneMapped: false, vertexShader: /* glsl */ `attribute vec4 aPos, aDir, aCol; attribute float aT0; uniform vec3 uShip, uFwd; uniform float uTime; varying vec2 vQ; varying vec4 vCol; varying float vR; varying float vK; varying float vFade; varying float vHit; varying float vDist; varying float vAge;
void main() {
  float k = aDir.w, age = aT0 >= 0.0 ? uTime - aT0 : -1.0; vec3 c = aPos.xyz, F = aDir.xyz; float r = aPos.w; vHit = 0.0; vFade = 1.0; vAge = max(age, 0.0);
  if (age > 0.62 || aPos.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (age >= 0.0) { float a = age / 0.62, e = 1.0 - pow(1.0 - a, 3.0); F = -uFwd; c = uShip + uFwd * mix(-6.0 - k * 5.0, 58.0 + k * 16.0, e); r = mix(r, 6.5 + k * 1.2, smoothstep(0.0, 0.45, a)) * (1.0 + 1.6 * smoothstep(0.55, 1.0, a)); vHit = 1.0; vFade = (1.0 - a) * (1.0 - a); if (k > 3.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } }
  else c -= F * (k < 3.5 ? k * k * 3.4 : -0.5);
  vec3 R = normalize(cross(vec3(0.0, 1.0, 0.0), F)), U = cross(F, R); float dist = distance(cameraPosition, c); vDist = dist; if (age < 0.0) r = max(r, min(dist, 1250.0) * 0.037); float s = r * 1.30; // never smaller on screen than you can read; true size well before contact
  if (k > 3.5) { s = r * 0.72; vFade = smoothstep(26.0, 130.0, dist); R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); }
  if (dot(cameraPosition - c, F) < 0.0 && age < 0.0) vFade *= 0.35; vFade *= 1.0 - smoothstep(2600.0, 3300.0, dist);
  vec3 w = c + (R * position.x + U * position.y) * s; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); vQ = position.xy * (k > 3.5 ? 1.0 : 1.30 * r); vCol = aCol; vR = r; vK = k;
}`,
    fragmentShader: /* glsl */ `uniform sampler2D uGlyph; uniform float uTime; varying vec2 vQ; varying vec4 vCol; varying float vR; varying float vK; varying float vFade; varying float vHit; varying float vDist; varying float vAge;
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
      l += exp(-pow((r - R) / (R * 0.10), 2.0)) * 0.085 + smoothstep(R, R * 0.2, r) * 0.0;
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
function makeTape(p: PickupDef): THREE.Mesh {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [], R = p.r, a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), nn = new THREE.Vector3();
  const strip = (pts: THREE.Vector3[], wid: THREE.Vector3[], len: number, kind: number) => { const o = pos.length / 3; pts.forEach((q, i) => { t.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]); nn.crossVectors(t, wid[i]).normalize(); for (const s of [-1, 1]) { a.copy(q).addScaledVector(wid[i], s); pos.push(a.x, a.y, a.z); nor.push(nn.x, nn.y, nn.z); uv.push((i / (pts.length - 1)) * len, (s * 0.5 + 0.5) * 0.98 + kind); } if (i) { const k = o + i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }); };
  const N = 560, turns = 19, tube = 1.15, P: THREE.Vector3[] = [], W: THREE.Vector3[] = [];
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

const AIR_BURST: Record<AirborneType, Partial<BurstStyle>> = { blimp: { size: 3.2, speed: 34, mix: [0, 0.05, 0.6], tint: [0.75, 0.72, 0.68], life: 6 }, weatherballoon: { size: 1.6, speed: 24, mix: [0, 0.12, 0.6], tint: [0.9, 0.88, 0.84] }, drone: { size: 0.5, speed: 26, mix: [0, 0, 0.5], tint: [0.12, 0.13, 0.15] }, banner: { size: 1.5, speed: 22, mix: [0, 0, 0.7], tint: [0.85, 0.2, 0.12] } };

export function createPickups(layout: CityLayout, quality: Quality, models: ModelLibrary | null = sharedModels()): RenderModule {
  const object = new THREE.Group(); object.name = 'pickups'; const defs = [...layout.pickups].sort((a, b) => a.id - b.id), rings = makeRings(defs); object.add(rings.mesh);
  const tapes = defs.map((p) => (p.type === 'half' ? makeTape(p) : null)), when = new Float32Array(defs.length).fill(-1); for (const t of tapes) if (t) object.add(t);
  const shards = new Shards(Math.round(80 * Math.min(1.2, quality.particles)) + 20, 4, new THREE.Color(0.14, 0.12, 0.16)); object.add(shards.mesh);
  const types = [...new Set(layout.airborne.map((a) => a.type))], mat = makeSurfMaterial({ feature: 1.5 }), dummy = new THREE.Object3D();
  const air = models ? types.map((type) => { const list = layout.airborne.filter((a) => a.type === type), m = new THREE.InstancedMesh(models.airborne(type), mat, list.length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); object.add(m); return { m, list }; }) : [];
  const parts = models ? new Breakup(types.map((key) => ({ key, geometry: models.airborne(key), count: layout.airborne.filter((a) => a.type === key).length })), (k) => ({ speed: k === 'blimp' ? 34 : 22, drag: 0.9, life: 7, gravity: k === 'weatherballoon' || k === 'banner' ? 5 : 9.8, cell: k === 'blimp' ? 6 : k === 'drone' ? 1.5 : 3 }), 1.5) : null; if (parts) object.add(parts.group);
  const pose = (a: (typeof layout.airborne)[number], time: number) => { const s = time * (a.type === 'drone' ? 2.1 : 0.5) + a.id * 1.7; dummy.position.set(a.x, a.y + Math.sin(s) * (a.type === 'blimp' ? 1.5 : 0.7), a.z); dummy.rotation.set(Math.sin(s * 0.8) * (a.type === 'drone' ? 0.09 : 0.03), a.yaw + (a.type === 'weatherballoon' ? s * 0.3 : 0), Math.cos(s * 0.9) * 0.05); };
  const shown: (boolean | null)[] = defs.map(() => null), fwd = new THREE.Vector3(), ship = new THREE.Vector3(), tmp = new THREE.Vector3();
  return {
    object,
    update(f: FrameCtx) {
      const space = f.phase === 'orbit' || f.phase === 'entry', { sim } = f, r = sim.rocket; rings.mesh.visible = f.phase !== 'crash' && f.phase !== 'settled' && f.phase !== 'entry';
      ship.fromArray(r.prev).lerp(tmp.fromArray(r.pos), f.alpha); fwd.fromArray(r.vel).normalize(); rings.uniforms.uShip.value.copy(ship); rings.uniforms.uFwd.value.copy(fwd);
      // both stages share one coordinate range near z = 0, so only the current stage's instances may show
      for (let i = 0; i < defs.length; i++) {
        const p = defs[i], here = (p.stage === 'orbit') === space, taken = !!sim.pickupTaken[p.id]; if (taken && when[i] < 0) { when[i] = f.time - 1; rings.take(i, f.time - 1); }
        if (here !== shown[i]) { shown[i] = here; rings.show(i, here); }
        const t = tapes[i]; if (!t) continue; const age = when[i] < 0 ? -1 : f.time - when[i]; t.visible = here && rings.mesh.visible && age < 0.4;
        if (t.visible) { if (age < 0) { t.position.set(p.x, p.y, p.z); t.quaternion.copy(t.userData.home); t.scale.setScalar(1); } else { t.position.copy(ship).addScaledVector(fwd, age * 50 - 4); t.rotateZ(f.dt * 9); t.scale.setScalar(Math.max(0.12, 1 - age * 2.2)); } }
      }
      for (const { m, list } of air) { m.visible = !space; if (space) continue; for (let i = 0; i < list.length; i++) { pose(list[i], f.time); dummy.scale.setScalar(sim.airborneHit[list[i].id] ? 0 : 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); } m.instanceMatrix.needsUpdate = true; }
      parts?.update(f.time);
    },
    onEvents(events: readonly SimEvent[], f: FrameCtx) {
      for (const e of events) {
        if (e.t === 'pickup') { const i = defs.findIndex((p) => p.id === e.id); when[i] = f.time; rings.take(i, f.time); }
        else if (e.t === 'airborne') { const a = layout.airborne.find((q) => q.id === e.id)!; shards.burst(e.pos[0], e.pos[1], e.pos[2], e.vel[0] * 0.35, e.vel[1] * 0.35, e.vel[2] * 0.35, f.time, a.r, { mix: [0, 0, 0.7], tint: [0.6, 0.6, 0.6], size: 2, speed: 26, gravity: 7, drag: 0.7, life: 5, ...AIR_BURST[a.type] }); pose(a, f.time); dummy.scale.setScalar(1); dummy.updateMatrix(); parts?.burst(a.type, dummy.matrix, e.vel[0] * 0.35, e.vel[1] * 0.35, e.vel[2] * 0.35, f.time); }
      }
    },
    reset() { rings.reset(); when.fill(-1); shown.fill(null); shards.reset(); parts?.reset(); },
  };
}
