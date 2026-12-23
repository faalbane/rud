/** Light without a body, one draw call on the FX layer: the glare of the sun, a slim beam and a ring on the ground at every place, the signs of pickups, the glint of a satellite too far away to be seen. */
import * as THREE from 'three';
import { GLOBE } from '../../config.ts';
import type { PickupType, SimEvent, SpaceLayout, Vec3 } from '../../types.ts';
import type { FrameCtx } from '../module.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending, LAYER_FX } from '../passes.ts';
import type { Eye } from './eye.ts';
import type { Hardware } from './hardware.ts';
import { SPOTS } from './places.ts';
import { oncePicture } from '../../boot/once.ts';
import { breath, launched } from '../../boot/warm.ts';

const CENTRE: Vec3 = [0, 0, 0], MAX = 128, STRIDE = 12, SUN = 0, BEAM = 1, RING = 2, COIN = 3, GLINT = 4, POP = 5;
/** The Endurable's lamps: one between every two modules, metres from the hub, rounds per second of the light that runs along them. That is how one knows her from far away. */
const LAMPS = 12, RIM = 41.5, ROUNDS = 0.55;
/** Colours of the signs; fx3 uses the same ones at a place. */
export const COIN_COLOR: Record<PickupType, readonly [number, number, number]> = { x2: [1.0, 0.62, 0.16], x3: [1.0, 0.42, 0.10], x4: [1.0, 0.36, 0.11], x5: [1.0, 0.30, 0.12], half: [0.8, 0.2, 0.2], heartbreaker: [0.8, 0.2, 0.2], crashbreaker: [1.0, 0.42, 0.10], fuel: [0.45, 1.0, 0.6], cash: [0.25, 0.9, 0.35] };
const GLYPH: Record<PickupType, number> = { x2: 0, x3: 1, x4: 2, x5: 2, half: 3, heartbreaker: 3, fuel: 4, crashbreaker: 4, cash: 5 };
const VERT = /* glsl */ `attribute vec4 aAt, aAxis, aTint; uniform vec3 uSunW; uniform vec4 uView; uniform sampler2D uSceneDepth; varying vec2 vQ; varying vec4 vTint; varying vec3 vW; varying float vKind, vZ, vPx; // uView: metres per pixel at one metre, angle down to the horizon, seconds, half the height of the picture at one metre
void main() {
  float kind = floor(aAt.w), glyph = fract(aAt.w) * 16.0; vec3 c = aAt.xyz, X = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), Y = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); vec2 q = position.xy; vQ = q; vTint = aTint; vKind = kind + (glyph + 0.5) / 16.0; /* half a step up: on its way to the pixel a number loses its last bit, and a 5 that arrives as 4.9999995 is something else */ vPx = 1.0; float dist = distance(c, cameraPosition), px = uView.x * dist;
  if (kind < 0.5) { // the sun: how much of it is not behind something, asked at nine points around its middle
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * uSunW, 0.0); vec2 s = p.xy / max(p.w, 1e-4); float asp = projectionMatrix[1][1] / projectionMatrix[0][0], seen = 0.0; for (int i = 0; i < 9; i++) seen += step(0.99999, textureLod(uSceneDepth, clamp((s + (vec2(float(i / 3), float(i - i / 3 * 3)) - 1.0) * vec2(0.009 / asp, 0.009)) * 0.5 + 0.5, 0.0, 1.0), 0.0).r) / 9.0;
    vTint.a *= seen * smoothstep(-0.006, 0.014, asin(clamp(uSunW.y, -1.0, 1.0)) + uView.y) * (1.0 - smoothstep(0.95, 1.4, max(abs(s.x), abs(s.y)))); gl_Position = p.w <= 0.0 || vTint.a < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(s + q * aAxis.w * vec2(1.0 / asp, 1.0), 0.0, 1.0); vW = cameraPosition + uSunW * 1e5; vZ = 1e5; return;
  }
  vec3 w; if (kind < 1.5) { vec3 up = aAxis.xyz, side = normalize(cross(up, cameraPosition - c)); float wide = max(aTint.a * 0.0 + 26.0, px * 7.0); vPx = 26.0 / wide; w = c + up * (q.y * 0.5 + 0.5) * aAxis.w + side * q.x * wide; }
  else if (kind < 2.5) { vec3 up = aAxis.xyz, side = normalize(cross(up, vec3(up.z, up.x, up.y))); w = c + (side * q.x + cross(up, side) * q.y) * aAxis.w; vPx = px / aAxis.w; }
  else { float r = kind < 3.5 ? max(aAxis.w, uView.w * dist * 0.026) : kind < 4.5 ? max(aAxis.w, px * 4.5) : aAxis.w; w = c + (X * q.x + Y * q.y) * r; vPx = px / r; }
  vW = w; vec4 e = viewMatrix * vec4(w, 1.0); vZ = -e.z; gl_Position = projectionMatrix * e;
}`;
const FRAG = /* glsl */ `${DEPTH_GLSL}
uniform vec3 uCentre; uniform vec4 uView; uniform sampler2D uGlyph; varying vec2 vQ; varying vec4 vTint; varying vec3 vW; varying float vKind, vZ, vPx;
float sq(float x) { return x * x; }
/** The Earth writes no depth: is this point in front of it? */
float clear_(vec3 w) { vec3 o = cameraPosition - uCentre, d = w - cameraPosition; float l = length(d); d /= l; float b = dot(o, d), c = dot(o, o) - ${GLOBE.R.toFixed(1)} * ${GLOBE.R.toFixed(1)}, s = b * b - c; return b > 0.0 || s < 0.0 ? 1.0 : smoothstep(-6.0, 6.0, -b - sqrt(s) - l + 6.0); }
void main() {
  float r = length(vQ), T = uView.z; vec3 c = vTint.rgb, e = vec3(0.0); float a = 0.0;
  if (vKind < 1.0) { // glare: a soft heart, six hair-thin rays, one faint ring
    if (r > 1.0) discard; float t = atan(vQ.y, vQ.x) + 0.21, f = sq(1.0 - r), ray = pow(abs(cos(t * 3.0)), 240.0) + 0.25 * pow(abs(cos(t * 7.0 + 0.6)), 90.0); e = c * (0.030 * f * f / (0.012 + r * r) + ray * f * f * 0.05 / (0.03 + r) + 0.006 * exp(-sq((r - 0.46) / 0.02))) * vTint.a; gl_FragColor = vec4(e, 0.0); return;
  }
  float s = rudSoft(vZ, 3.0); if (s <= 0.0) discard; if (vKind < 2.0 || vKind >= 3.0) s *= clear_(vW);
  if (vKind < 2.0) { float y = vQ.y * 0.5 + 0.5, x = abs(vQ.x), core = exp(-sq(x / 0.10)), halo = exp(-sq(x / 0.42)) * 0.22, up = sq(1.0 - y) * smoothstep(0.0, 0.02, y), beat = 0.75 + 0.5 * vTint.a * smoothstep(0.75, 1.0, sin(y * 26.0 - T * 5.0)); e = (mix(c, vec3(1.0), 0.55) * core * 1.9 + c * halo * 1.6) * up * beat * vTint.a * mix(0.6, 1.0, vPx); a = (core * 0.35 + halo * 0.5) * up * vTint.a; }
  else if (vKind < 3.0) { if (r > 1.0) discard; float w = max(0.014, vPx * 1.3), g = exp(-sq((r - 0.52) / w)) * 1.3 + exp(-sq((r - 0.52) / 0.08)) * 0.25, k = fract(T * 0.45), p = exp(-sq((r - 0.52 - 0.46 * k) / (w * 1.2))) * (1.0 - k) * (0.25 + 0.75 * smoothstep(0.9, 1.6, vTint.a)); float dot_ = exp(-sq(r / max(0.045, vPx * 2.0))) * 1.6; e = c * (g + p + dot_) * vTint.a * 0.8; a = (g * 0.30 + exp(-sq(r / 0.5)) * 0.22) * min(vTint.a, 1.0); }
  else if (vKind < 4.0) { // a coin that is always turned towards you: dark glass, a bright rim, a number
    if (r > 1.0) discard; float w = max(0.035, vPx * 1.2), rim = exp(-sq((r - 0.80) / w)) * 1.4 + exp(-sq((r - 0.80) / 0.13)) * 0.20, face = smoothstep(0.80, 0.77, r), t = atan(vQ.y, vQ.x), arc = exp(-sq((r - 0.93) / (w * 0.9))) * smoothstep(0.35, 0.40, abs(fract((t + T * 0.5) * 0.4774648) - 0.5) * 2.0); vec2 q = vQ / 0.62; float cell = floor(fract(vKind) * 16.0), in_ = step(max(abs(q.x), abs(q.y)), 0.98); vec2 g = texture2D(uGlyph, vec2((cell + clamp(q.x, -0.98, 0.98) * 0.5 + 0.5) / 6.0, 0.5 + q.y * 0.5)).rg * in_;
    e = (c * (rim * 1.5 + arc * 0.9 + 0.10 * face) + mix(c, vec3(1.0), 0.72) * g.r * 1.9 + c * max(g.g - g.r, 0.0) * 0.5) * vTint.a; a = (face * 0.62 + rim * 0.25) * vTint.a; }
  else if (vKind < 5.0) { if (r > 1.0) discard; e = c * vTint.a * (exp(-sq(r / 0.22)) * 1.5 + 0.12 * sq(1.0 - r)); }
  else { if (r > 1.0) discard; float k = vTint.a; e = c * (exp(-sq((r - k * 0.95) / 0.035)) * 2.5 + exp(-sq(r / 0.3)) * 1.5 * (1.0 - k)) * sq(1.0 - k); }
  gl_FragColor = vec4(e * s, clamp(a, 0.0, 1.0) * s);
}`;

/** What stands on the coins, one per step. */
function* glyphs(): Generator<void, THREE.CanvasTexture, void> {
  const W = 192, c = document.createElement('canvas'); c.width = W * 6; c.height = W; const g = c.getContext('2d', { willReadFrequently: true })!; /* painted by the processor: soft shadows and type would cost the graphics process a second */ g.fillStyle = '#000'; g.fillRect(0, 0, c.width, W); g.textAlign = 'center'; g.textBaseline = 'middle';
  const put = (i: number, draw: () => void): void => { g.save(); g.beginPath(); g.rect(i * W, 0, W, W); g.clip(); g.translate((i + 0.5) * W, W * 0.53); g.shadowColor = g.fillStyle = '#0f0'; g.shadowBlur = 20; draw(); draw(); g.shadowBlur = 0; g.fillStyle = '#ff0'; draw(); g.restore(); }, text = (s: string, px: number) => () => { g.font = `900 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`; g.fillText(s, 0, 0, W * 0.94); };
  for (const [i, s, px] of [[0, '×2', 150], [1, '×3', 150], [2, '×5', 150], [3, '½', 150], [5, '$', 165]] as const) { put(i, text(s, px)); yield; } put(4, () => { g.beginPath(); for (const [x, y] of [[18, -78], [-40, 10], [-5, 10], [-21, 74], [42, -21], [6, -21]]) g.lineTo(x, y); g.closePath(); g.fill(); });
  const t = oncePicture(new THREE.CanvasTexture(c)); t.anisotropy = 4; return t;
}

export class Glow {
  readonly mesh: THREE.Mesh; private n = 0; private buf = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * STRIDE), STRIDE); private geo = new THREE.InstancedBufferGeometry(); private taken: Float32Array; private pops: { at: Vec3; born: number; size: number; tint: readonly [number, number, number] }[] = []; /** Share of the ship's speed a pop keeps: it opens round the nose, not behind the lens. */ private static readonly RIDE = 0.94; private v = new THREE.Vector3(); private up = new THREE.Vector3(); private p: Vec3 = [0, 0, 0];
  private u = { ...DEPTH_UNIFORMS, uSunW: { value: new THREE.Vector3(0, 1, 0) }, uView: { value: new THREE.Vector4() }, uCentre: { value: new THREE.Vector3() }, uGlyph: { value: null as THREE.Texture | null } };
  constructor(private space: SpaceLayout, eager: boolean) {
    const g = this.geo; this.buf.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); ['aAt', 'aAxis', 'aTint'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4))); this.taken = new Float32Array(space.pickups.length).fill(-1);
    void this.write(eager); const m = new THREE.ShaderMaterial({ name: 'glow', uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, toneMapped: false }); fxBlending(m); this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.layers.set(LAYER_FX); this.mesh.renderOrder = 60; this.mesh.name = 'glow'; g.instanceCount = 0;
  }
  /** Nobody sees a coin before LAUNCH, and the first type a page paints takes a Mac a quarter of a second: so that is done afterwards, and a little at a time. */
  private async write(eager: boolean): Promise<void> { if (!eager) await launched; const work = glyphs(); for (;;) { const r = work.next(); if (r.done) { this.u.uGlyph.value = r.value; return; } if (!eager) await breath(); } }
  private add(x: number, y: number, z: number, kind: number, ax: number, ay: number, az: number, size: number, r: number, g: number, b: number, a: number): void { if (this.n >= MAX) return; const A = this.buf.array as Float32Array, o = this.n++ * STRIDE; A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = kind; A[o + 4] = ax; A[o + 5] = ay; A[o + 6] = az; A[o + 7] = size; A[o + 8] = r; A[o + 9] = g; A[o + 10] = b; A[o + 11] = a; }
  /** glare: how much of the sun is that of space; signs: how much there still is of what marks the places. */
  update(f: FrameCtx, eye: Eye, sun: THREE.Vector3, hardware: Hardware, glare: number, signs: number): void {
    const { sim, camera: c } = f, u = this.u, R = GLOBE.R, v = this.v; this.n = 0; u.uSunW.value.copy(sun); u.uView.value.set(2 * Math.tan(c.fov * Math.PI / 360) / Math.max(f.renderer.domElement.height, 1), Math.atan(Math.sqrt(eye.e * (2 + eye.e))), f.time, Math.tan(c.fov * Math.PI / 360) * 2); eye.stand(CENTRE, u.uCentre.value);
    if (glare > 0) this.add(0, 0, 0, SUN, 0, 0, 0, 0.75, 1, 0.94, 0.84, glare);
    if (sim.globe) {
      const lock = sim.globe.lock?.place ?? 0, p = this.p;
      if (signs > 0) for (const s of SPOTS) { const b = s.basis.u, on = s.n === lock, high = on ? 640 : 430; p[0] = b[0] * R; p[1] = b[1] * R; p[2] = b[2] * R; eye.stand(p, v); eye.toWorld(b, this.up, eye.seen); const U = this.up, k = (on ? 1.7 : 0.85) * signs; this.add(v.x, v.y, v.z, RING, U.x, U.y, U.z, on ? 190 : 130, 1.0, 0.70, 0.30, k); this.add(v.x, v.y, v.z, BEAM, U.x, U.y, U.z, high, 1.0, 0.72, 0.34, k); }
      const calm = sim.phase === 'docking' ? 1 - Math.min(1, sim.phaseTime / 0.5) : sim.docked ? Math.min(1, Math.max(0, (sim.phaseTime - 2) / 0.6)) : 1; for (let i = 0; calm > 0 && i < this.space.pickups.length; i++) { // at the port there is one thing to look at
        const d = this.space.pickups[i], gone = !!sim.spaceTaken[i]; if (gone && this.taken[i] < 0) this.taken[i] = f.time; if (gone) continue; p[0] = d.x; p[1] = d.y; p[2] = d.z; eye.level(p, v); const far = v.distanceTo(c.position); if (far > 5200 || !eye.above(p)) continue;
        const t = COIN_COLOR[d.type], size = d.r * 0.8, fade = Math.min(1, (5200 - far) / 900) * Math.min(1, Math.max(0, (far / size - 1.3) / 2.6)) * calm; /* nobody needs a coin that fills the picture */ this.add(v.x, v.y, v.z, COIN + GLYPH[d.type] / 16, 0, 0, 0, size, t[0], t[1], t[2], fade);
      }
      for (const t of hardware.things) { if (sim.satelliteHit[t.def.id] || (t.def.ring && sim.docked)) continue; const far = eye.level(t.ball, v).distanceTo(c.position); if (far < 500 || far > 9000 || !eye.above(t.ball)) continue; const k = Math.min(1, (far - 500) / 900) * Math.min(1, (9000 - far) / 2500) * (0.65 + 0.35 * Math.sin(f.time * 1.7 + t.def.id * 2.1)); this.add(v.x, v.y, v.z, GLINT, 0, 0, 0, 10, 1.0, 0.95, 0.85, k * 0.9); }
      for (const t of hardware.things) if (t.def.ring && t.mesh.visible) { const far = v.setFromMatrixPosition(t.mesh.matrix).distanceTo(c.position), k = Math.min(1, 0.45 + far / 900); for (let i = 0; i < LAMPS; i++) { const a = (i + 0.5) / LAMPS * Math.PI * 2, run = Math.pow(Math.max(0, Math.cos((i / LAMPS - f.time * ROUNDS) * Math.PI * 2)), 6); v.set(Math.cos(a) * RIM, Math.sin(a) * RIM, 0).applyMatrix4(t.mesh.matrix); this.add(v.x, v.y, v.z, GLINT, 0, 0, 0, Math.max(4.4, far * u.uView.value.w * 0.0065), 0.62, 0.88, 1.0, k * (1.2 + 5 * run)); } }
    }
    for (let i = this.pops.length - 1; i >= 0; i--) { const q = this.pops[i], k = (f.time - q.born) / 0.7; if (k >= 1 || k < 0) { this.pops.splice(i, 1); continue; } for (let j = 0; j < 3; j++) q.at[j] += sim.rocket.vel[j] * Glow.RIDE * f.dt; this.add(q.at[0], q.at[1], q.at[2], POP, 0, 0, 0, q.size, q.tint[0], q.tint[1], q.tint[2], k); }
    this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; this.buf.needsUpdate = true;
  }
  onEvent(e: SimEvent, f: FrameCtx): void { if (e.t === 'pickup' && f.sim.globe) this.pops.push({ at: [...e.pos] as Vec3, born: f.time, size: 26, tint: COIN_COLOR[e.type] }); else if (e.t === 'satellite') this.pops.push({ at: [...e.pos] as Vec3, born: f.time, size: 44, tint: [1, 0.72, 0.42] }); }
  reset(): void { this.pops.length = 0; this.taken.fill(-1); }
}
