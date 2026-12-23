/** Everything of the oddities that glows or is see-through, all in the FX layer: one draw for sprites, one for searchlight cones, one for the light pulse of a dying saucer, one for chain-link. */
import * as THREE from 'three';
import { WATER_Y } from '../../config.ts';
import { ENV_UNIFORMS, SKY_GLSL } from '../env.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, LAYER_FX, fxBlending } from '../passes.ts';
import type { Lamp } from './oddGeo.ts';
import { RIG_GLSL, type Rig } from './oddRig.ts';
import { NOISE3_GLSL } from './oddSolid.ts';
import { FOG_T_GLSL } from './terrain.ts';

/** glow: lamp. smear: ribbon from the position along `axis`. mirror: a lamp's reflection in the harbour. pool: light on whatever ground lies there, flat or not. puff: lit sugar dust. foam: on the water, along `axis`. star: flash. shell: thin expanding bubble. */
export const K = { glow: 0, smear: 1, mirror: 2, pool: 3, puff: 4, foam: 5, star: 6, shell: 7 } as const;

const SPRITE_VS = /* glsl */ `${FOG_T_GLSL}${RIG_GLSL}
attribute vec4 aA, aB, aC, aD; uniform float uTime; uniform vec2 uFxSize; varying vec2 vQ; varying vec4 vC; varying vec4 vD; varying vec3 vRay; varying float vZ; flat varying int vK;
void main() { // aA = position, size. aB = axis, kind. aC = colour, opacity. aD = blink phase | seed, cell, extra, extra
  vK = int(aB.w + 0.5); vec3 p = aA.xyz, wp; float size = aA.w, grow = 1.0, live = 1.0; vQ = position.xy; vC = aC; vD = aD; gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (vK == ${K.glow} || vK == ${K.mirror}) {
    vec2 st = rigCell(aD.y); if (st.x > 254.5) return; p = rigP(p, int(st.x)); if (st.y > 0.5) live *= step(0.35, fract(sin(floor(uTime * 11.0) * 12.9 + aD.y) * 43758.5)); if (aD.x > 0.0) live *= smoothstep(0.80, 0.95, sin(uTime * 2.7 + aD.x * 9.0));
  }
  if (vK == ${K.mirror}) p.y = 2.0 * ${WATER_Y.toFixed(1)} - p.y;
  vec3 to = cameraPosition - p; float dist = length(to); to /= dist; float perPx = dist / (projectionMatrix[1][1] * uFxSize.y * 0.5); vec4 mv;
  if (vK == ${K.smear}) { vec3 side = normalize(cross(aB.xyz, to) + vec3(1e-4, 0.0, 0.0)); float w = max(size, perPx * 1.3); grow = w / size; wp = p + aB.xyz * (position.y * 0.5 + 0.5) + side * position.x * w; vQ.y = position.y * 0.5 + 0.5; mv = viewMatrix * vec4(wp, 1.0); }
  else if (vK == ${K.pool}) { // a window onto the ground in question: facing the camera, or filling the screen for whoever stands in the light
    vD.y = size; vD.z = max(aD.z, 1.6); vD.w = p.y; mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * size * 1.25; if (dist < size * 1.7) mv.xyz = vec3(position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0) * 2.0; wp = (vec4(mv.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz; vQ = (wp.xz - p.xz) / size; }
  else if (vK == ${K.foam}) { vec2 a = aB.xz, n = vec2(-a.y, a.x), e = vec2(size + aD.w, aD.z + aD.w); vec2 q = position.xy * e; vQ = q; wp = p + vec3(a.x * q.x + n.x * q.y, 0.0, a.y * q.x + n.y * q.y); mv = viewMatrix * vec4(wp, 1.0); }
  else {
    vec2 ext = vec2(size); if (vK == ${K.glow} || vK == ${K.star}) { float r = max(size, max(perPx * 1.7, min(dist * 0.0030, 3.0))); grow = r / size; ext = vec2(r); } else if (vK == ${K.mirror}) { float r = max(size * 0.8, dist * 0.0022); ext = vec2(r * 0.55, r * 4.0 + 1.0); }
    mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * ext; if (vK == ${K.glow}) mv.z += 0.4; wp = (vec4(mv.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;
  }
  float T = rudT(p, cameraPosition); vC.rgb *= live * T; vC.a *= vK == ${K.puff} || vK == ${K.foam} ? 1.0 : T; if (vK == ${K.glow}) vC.rgb *= smoothstep(0.6, 3.5, dist) / (1.0 + max(0.0, grow - 1.0) * 0.40); if (vK == ${K.smear}) vC.rgb /= mix(1.0, grow, 0.7);
  vZ = -mv.z; vRay = (wp - cameraPosition) / vZ; if (dot(vC.rgb, vec3(1.0)) + vC.a < 0.004) return; gl_Position = projectionMatrix * mv;
}`;
const SPRITE_FS = /* glsl */ `${SKY_GLSL}${DEPTH_GLSL}${NOISE3_GLSL}
varying vec2 vQ; varying vec4 vC; varying vec4 vD; varying vec3 vRay; varying float vZ; flat varying int vK; uniform float uTime; uniform vec3 uSunColor;
const mat3 OM = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64); // turned between octaves, so that no lattice shows
float fbm(vec3 p) { float s = 0.52 * oN(p); p = OM * p * 2.13 + 7.0; s += 0.27 * oN(p); p = OM * p * 2.07 + 3.0; s += 0.14 * oN(p); p = OM * p * 2.11; return s + 0.07 * oN(p); }
void main() {
  float r = dot(vQ, vQ), k; gl_FragColor = vec4(0.0);
  if (vK == ${K.glow}) { if (r > 1.0) discard; float s = 1.0 - r; k = (exp(-r * 30.0) * 4.5 + exp(-r * 6.0) * 0.32 * s) * clamp((rudSceneZ() - vZ) / (0.5 + vZ * 0.004) + 1.0, 0.0, 1.0); gl_FragColor = vec4(vC.rgb * k, 0.0); }
  else if (vK == ${K.star}) { if (r > 1.0) discard; vec2 a = abs(vQ); k = exp(-r * 18.0) * 3.0 + exp(-r * 4.0) * 0.5 * (1.0 - r) + exp(-a.y * 34.0) * exp(-a.x * 3.2) * (1.0 - a.x) * 1.6 + exp(-a.x * 34.0) * exp(-a.y * 4.5) * (1.0 - a.y); gl_FragColor = vec4(vC.rgb * k * rudSoft(vZ, 14.0), 0.0); }
  else if (vK == ${K.smear}) { float x = vQ.x, y = clamp(vQ.y, 0.0, 1.0), w = mix(1.0, 0.14, sqrt(y)); float xs = x / w, fil = oN(vec3(xs * 13.0, vD.x, y * 1.1)); k = exp(-xs * xs * 4.0) * pow(1.0 - y, 2.2) * smoothstep(0.0, 0.04, y) * (0.06 + 1.7 * fil * fil * fil) * (0.7 + 0.3 * oN(vec3(y * 30.0, vD.x, 3.0))); k += exp(-121.0 * (xs - (fil - 0.5) * 0.15) * (xs - (fil - 0.5) * 0.15)) * pow(1.0 - y, 1.6) * 0.5; gl_FragColor = vec4(vC.rgb * k * smoothstep(1.0, 0.7, abs(x)) * rudSoft(vZ, 3.0), 0.0); }
  else if (vK == ${K.mirror}) { vec3 g = cameraPosition + vRay * rudSceneZ(); float n = oN(vec3(g.xz * vec2(0.5, 1.7), uTime * 0.9)); k = exp(-vQ.x * vQ.x * 5.0 - vQ.y * vQ.y * 3.0) * smoothstep(1.0, 0.7, abs(vQ.y)) * (0.25 + 1.3 * smoothstep(0.35, 0.75, n)) * smoothstep(0.9, 0.3, abs(g.y - (${WATER_Y.toFixed(1)}))); gl_FragColor = vec4(vC.rgb * k, 0.0); }
  else if (vK == ${K.pool}) { float s = rudSceneZ(); vec3 g = cameraPosition + vRay * s; vec2 q = vQ + vRay.xz * (s - vZ) / vD.y; r = dot(q, q); if (r > 1.0) discard; k = pow(vD.x / (vD.x + r), 1.5) * (1.0 - r) * smoothstep(1.0, 0.3, abs(g.y - vD.w) / vD.z); /* measured on whatever ground is really there */ gl_FragColor = vec4(vC.rgb * k * (0.75 + 0.5 * oN(g * 0.8)), 0.0); }
  else if (vK == ${K.shell}) { if (r > 1.0) discard; float q = sqrt(r); float e = clamp(fwidth(q) * 1.5, 0.004, 0.2), a = atan(vQ.y, vQ.x); k = pow(smoothstep(0.72, 1.0 - e, q), 7.0) * smoothstep(1.0, 1.0 - e, q) * (0.35 + 1.1 * oN(vec3(cos(a) * 2.4, sin(a) * 2.4, vD.x))) + 0.012 * q; gl_FragColor = vec4(vC.rgb * k * rudSoft(vZ, 6.0), 0.0); }
  else if (vK == ${K.puff}) { if (r > 1.0) discard; // sugar: brilliant white, gone in a moment
    float z = sqrt(1.0 - r), age = vD.z, hot = vD.y; vec3 q = vec3(vQ * 1.35, z) + vD.x * vec3(13.0, 7.0, 3.0) + vec3(0.0, 0.0, age * 0.5); float n = fbm(q * 1.7), fray = oN(OM * q * 11.0), d = n * (0.40 + 0.80 * z) + 0.16 * z + (fray - 0.5) * 0.10, a = smoothstep(0.34 + age * 0.36, 0.78 + age * 0.22, d) * vC.a * rudSoft(vZ, vD.w); if (a < 0.003) discard;
    vec3 bump = vec3(fbm(q * 2.4 + 11.0), fbm(q * 2.4 + 23.0), 0.5) - 0.5, Nv = normalize(vec3(vQ, z * 0.8) + bump * 2.4), N = (vec4(Nv, 0.0) * viewMatrix).xyz, g = cameraPosition + vRay * vZ; float w = clamp(dot(N, RUD_SUN) * 0.55 + 0.45, 0.0, 1.0), through = pow(max(dot(normalize(vRay), RUD_SUN), 0.0), 6.0) * (1.0 - a);
    vec3 c = vC.rgb * (mix(uSunColor, vec3(dot(uSunColor, vec3(0.3333))), 0.45) * 0.30 * (w * w + through) * (0.45 + 1.1 * n) + mix(vec3(0.20, 0.19, 0.23), vec3(0.42, 0.48, 0.66), N.y * 0.5 + 0.5)) + vec3(0.55, 1.0, 0.95) * hot * (0.3 + 1.6 * n * n); // the pop still shines inside it
    c += vec3(5.0) * step(0.982, oH(floor(g * 3.4) + floor(uTime * 9.0))) * smoothstep(0.42, 0.16, length(fract(g * 3.4) - 0.5)) * smoothstep(90.0, 25.0, vZ) * (1.0 - age); c = rudFog(c, g, cameraPosition, 1.0); gl_FragColor = vec4(c * a, a); }
  else { // foam: a frayed edge around a hull (or, with no beam, a boiling patch)
    float hl = vD.y, hb = vD.z, x = vQ.x; float taper = hb > 1.0 ? hb * pow(clamp((x + hl) / (hl * 0.62), 0.0, 1.0), 0.75) : 0.0; float d = hb > 1.0 ? max(abs(vQ.y) - taper, abs(x) - hl) : length(vQ); vec3 g = cameraPosition + vRay * vZ; float n = fbm(vec3(g.xz * 0.55, uTime * 0.25 + vD.x)), n2 = oN(vec3(g.xz * 2.1, uTime * 0.6)), e = vD.w;
    float a = hb > 1.0 ? smoothstep(e, 0.0, d - 0.4) * smoothstep(-0.8, 0.2, d) * smoothstep(0.42 + 0.30 * clamp(d / e, 0.0, 1.0), 0.75, n * 0.75 + n2 * 0.35) : smoothstep(e, e * 0.35, d) * smoothstep(0.40, 0.62, n * 0.7 + n2 * 0.4 + 0.10 * sin(d * 2.4 - uTime * 9.0)); a *= vC.a * smoothstep(-1.2, -0.2, rudSceneZ() - vZ); if (a < 0.004) discard;
    vec3 c = rudFog((rudSky(vec3(0.0, 1.0, 0.0)) * 2.0 + vec3(0.10, 0.09, 0.09)) * 0.9, g, cameraPosition, 1.0); gl_FragColor = vec4(c * a, a); }
}`;

/** Fixed lamps first (written once), then whatever moves (rewritten every frame). */
export class Sprites {
  readonly mesh: THREE.Mesh; private g = new THREE.InstancedBufferGeometry(); private a: Float32Array[]; private attr: THREE.InstancedBufferAttribute[]; private ranges: { start: number; count: number }[]; private fixed = 0; private n = 0; private was = 0;
  constructor(readonly cap: number, rig: Rig) {
    this.g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); this.g.setIndex([0, 1, 2, 2, 1, 3]);
    this.attr = ['aA', 'aB', 'aC', 'aD'].map((k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute(k, a); return a; }); this.a = this.attr.map((a) => a.array as Float32Array); this.ranges = this.attr.map(() => ({ start: 0, count: 0 }));
    const m = new THREE.ShaderMaterial({ vertexShader: SPRITE_VS, fragmentShader: SPRITE_FS, side: THREE.DoubleSide, uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS, ...rig.uniforms } }); fxBlending(m);
    this.mesh = new THREE.Mesh(this.g, m); this.mesh.name = 'odd-sprites'; this.mesh.frustumCulled = false; this.mesh.layers.set(LAYER_FX); this.mesh.renderOrder = -6; this.g.instanceCount = 0;
  }
  put(kind: number, x: number, y: number, z: number, size: number, r: number, g: number, b: number, a = 0, ax = 0, ay = 0, az = 0, d0 = 0, d1 = 0, d2 = 0, d3 = 0): void {
    if (this.n >= this.cap) return; const o = this.n++ * 4, A = this.a[0], B = this.a[1], C = this.a[2], D = this.a[3]; A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = size; B[o] = ax; B[o + 1] = ay; B[o + 2] = az; B[o + 3] = kind; C[o] = r; C[o + 1] = g; C[o + 2] = b; C[o + 3] = a; D[o] = d0; D[o + 1] = d1; D[o + 2] = d2; D[o + 3] = d3;
  }
  lamps(l: readonly Lamp[]): void { for (const p of l) { this.put(K.glow, p.x, p.y, p.z, p.size, p.r, p.g, p.b, 0, 0, 0, 0, p.blink, p.cell); if (p.wet) this.put(K.mirror, p.x, p.y, p.z, p.size * 1.5, p.r * 0.5, p.g * 0.5, p.b * 0.5, 0, 0, 0, 0, p.blink, p.cell); } }
  /** Everything put so far stays. */
  seal(): void { this.fixed = this.was = this.n; for (const a of this.attr) a.needsUpdate = true; this.g.instanceCount = this.n; }
  begin(): void { this.n = this.fixed; }
  end(): void { this.g.instanceCount = this.n; const k = this.n - this.fixed; if (k <= 0) { this.was = this.n; return; } for (let i = 0; i < 4; i++) { const r = this.ranges[i], a = this.attr[i]; r.start = this.fixed * 4; r.count = k * 4; a.updateRanges.length = 0; a.updateRanges.push(r); a.needsUpdate = true; } this.was = this.n; }
}

/** Searchlights: a cone seen from outside or inside, the light in it added up along the view ray. */
export class Beams {
  readonly mesh: THREE.Mesh; private g = new THREE.InstancedBufferGeometry(); private p: Float32Array; private d: Float32Array; private c: Float32Array; private attr: THREE.InstancedBufferAttribute[]; private n = 0;
  constructor(readonly cap: number, steps: number) {
    const s = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false).translate(0, 0.5, 0); this.g.setAttribute('position', s.getAttribute('position')); this.g.setIndex(s.index); const mk = (k: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute(k, a); return a; };
    this.attr = [mk('aP'), mk('aDir'), mk('aCol')]; [this.p, this.d, this.c] = this.attr.map((a) => a.array as Float32Array); this.g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS }, vertexShader: /* glsl */ `${FOG_T_GLSL}
      attribute vec4 aP, aDir, aCol; varying vec3 vW, vA, vU; varying vec4 vS; varying vec3 vC; // aP = apex, radius there. aDir = unit axis, length. aCol = colour, radius at the far end
      void main() { vec3 u = aDir.xyz, s = normalize(abs(u.y) > 0.95 ? cross(u, vec3(1.0, 0.0, 0.0)) : cross(u, vec3(0.0, 1.0, 0.0))), t = cross(s, u); float R = mix(aP.w, aCol.w, position.y) * 1.09; vW = aP.xyz + u * position.y * aDir.w + (s * position.x + t * position.z) * R; vA = aP.xyz; vU = u; vS = vec4(aP.w, aCol.w, aDir.w, 0.0); vC = aCol.rgb * rudT(aP.xyz + u * aDir.w * 0.5, cameraPosition); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: /* glsl */ `${DEPTH_GLSL}${NOISE3_GLSL}
      varying vec3 vW, vA, vU; varying vec4 vS; varying vec3 vC; uniform float uTime;
      void main() { // entry and exit of the cone, then a few samples between them
        vec3 rd = vW - cameraPosition; float t1 = length(rd); rd /= t1; float zPer = dot(rd, -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])), tMax = min(t1, rudSceneZ() / max(zPer, 1e-3));
        vec3 co = cameraPosition - vA; float k = (vS.y - vS.x) / vS.z, dv = dot(rd, vU), cv = dot(co, vU), r0 = vS.x + k * cv; vec3 a = rd - vU * dv, b = co - vU * cv; float A = dot(a, a) - k * k * dv * dv, B = dot(a, b) - k * dv * r0, C = dot(b, b) - r0 * r0, D = B * B - A * C; if (D <= 0.0) discard; D = sqrt(D);
        float n0 = (-B - D) / A, n1 = (-B + D) / A; float t0 = max(0.0, min(n0, n1)), te = min(tMax, max(n0, n1)); if (A < 0.0) { t0 = 0.0; te = tMax; } float c0 = -cv / dv, c1 = (vS.z - cv) / dv; t0 = max(t0, min(c0, c1)); te = min(te, max(c0, c1)); if (te <= t0) discard;
        float s = 0.0, dt = (te - t0) / ${steps}.0; for (int i = 0; i < ${steps}; i++) { vec3 p = co + rd * (t0 + dt * (float(i) + 0.5)); float h = dot(p, vU), R = vS.x + k * h, q = length(p - vU * h) / R; float e = max(0.0, 1.0 - q * q); s += e * e * (vS.x * vS.x + 1.0) / (R * R) * (0.72 + 0.56 * oN((p + vA) * vec3(0.11, 0.05, 0.11) + vec3(uTime * 0.3, 0.0, 0.0))) * (1.0 - smoothstep(0.55, 1.0, h / vS.z)); }
        gl_FragColor = vec4(vC * s * dt, 0.0); }` });
    fxBlending(m); this.mesh = new THREE.Mesh(this.g, m); this.mesh.name = 'odd-beams'; this.mesh.frustumCulled = false; this.mesh.layers.set(LAYER_FX); this.mesh.renderOrder = -4;
  }
  begin(): void { this.n = 0; }
  put(x: number, y: number, z: number, ux: number, uy: number, uz: number, len: number, r0: number, r1: number, r: number, g: number, b: number): void { if (this.n >= this.cap) return; const o = this.n++ * 4; this.p[o] = x; this.p[o + 1] = y; this.p[o + 2] = z; this.p[o + 3] = r0; this.d[o] = ux; this.d[o + 1] = uy; this.d[o + 2] = uz; this.d[o + 3] = len; this.c[o] = r; this.c[o + 1] = g; this.c[o + 2] = b; this.c[o + 3] = r1; }
  end(): void { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) for (const a of this.attr) a.needsUpdate = true; }
}

export const PULSES = 2;
/** What a saucer leaves behind: a shell of light that shrinks to nothing, then runs out over the country, lighting whatever it touches. */
export class Pulse {
  readonly mesh: THREE.Mesh; private at = Array.from({ length: PULSES }, () => new THREE.Vector4(0, 0, 0, -99)); private next = 0;
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const m = new THREE.ShaderMaterial({ uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS, uAt: { value: this.at } }, vertexShader: 'varying vec3 vRay; void main() { vec3 v = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0); vRay = (vec4(v, 0.0) * viewMatrix).xyz; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `${DEPTH_GLSL}${NOISE3_GLSL} varying vec3 vRay; uniform vec4 uAt[${PULSES}]; uniform float uTime;
      void main() {
        float z = rudSceneZ(); vec3 wp = cameraPosition + vRay * z, rd = normalize(vRay), c = vec3(0.0); float far = length(vRay) * z; bool sky = z > uNearFar.y * 0.9; vec3 N = sky ? vec3(0.0) : normalize(cross(dFdx(wp), dFdy(wp)) + 1e-9); if (dot(N, vRay) > 0.0) N = -N;
        for (int i = 0; i < ${PULSES}; i++) {
          float t = uTime - uAt[i].w; if (t < 0.0 || t > 3.2) continue; vec3 o = uAt[i].xyz; float s = max(t - 0.16, 0.0), R = 30.0 + 620.0 * s + 90.0 * s * s, w = 10.0 + 46.0 * s, fade = exp(-s * 1.25) * smoothstep(3.2, 2.2, t); if (t < 0.16) { R = 95.0 * (1.0 - t / 0.16); w = 5.0; fade = 0.5; }
          if (!sky) { vec3 v = wp - o; float d = length(v), x = (d - R) / w, facing = 0.35 + 0.65 * max(dot(N, -v / max(d, 1.0)), 0.0); // sharp front, long tail, and faint rings inside it
            c += (exp(-x * x * (x > 0.0 ? 9.0 : 1.2)) * vec3(0.95, 0.72, 1.55) + exp(-max(-x, 0.0) * 0.42) * step(x, 0.0) * vec3(0.12, 0.07, 0.30) * (0.65 + 0.35 * sin(x * 5.0))) * fade * facing * (0.75 + 0.5 * oN(wp * 0.21)) * 1.3; }
          vec3 co = cameraPosition - o; float b = dot(co, rd), h = b * b - dot(co, co) + R * R; if (h > 0.0) { h = sqrt(h); float graze = w * 0.5 / max(h, w * 0.35); c += (step(0.0, -b - h) * step(-b - h, far) + step(0.0, -b + h) * step(-b + h, far)) * graze * fade * vec3(0.16, 0.11, 0.30); } // the shell itself, brightest at its rim
        }
        if (c.g < 0.0008) discard; gl_FragColor = vec4(c * exp(-far * 0.00018), 0.0);
      }` });
    fxBlending(m); this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'odd-pulse'; this.mesh.frustumCulled = false; this.mesh.layers.set(LAYER_FX); this.mesh.renderOrder = -5; this.mesh.visible = false;
  }
  fire(x: number, y: number, z: number, t: number): void { this.at[this.next++ % PULSES].set(x, y, z, t); }
  update(t: number): void { let on = false; for (const a of this.at) if (t - a.w < 3.2) on = true; this.mesh.visible = on; }
  reset(): void { for (const a of this.at) a.w = -99; this.mesh.visible = false; }
}

/** Chain-link between posts that are given as a polyline. uv in metres; far away it turns into a grey haze instead of a moire. */
export function chainLink(runs: readonly (readonly [number, number, number])[][], height: number): THREE.Mesh {
  const P: number[] = [], U: number[] = [], I: number[] = []; for (const r of runs) { let s = 0; r.forEach(([x, y, z], i) => { if (i) s += Math.hypot(x - r[i - 1][0], z - r[i - 1][2]); const o = P.length / 3; P.push(x, y, z, x, y + height, z); U.push(s, 0, s, height); if (i) I.push(o - 2, o, o - 1, o - 1, o, o + 1); }); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS }, vertexShader: 'varying vec2 vU; varying vec3 vW; varying float vZ; void main() { vU = uv; vW = position; vec4 mv = viewMatrix * vec4(position, 1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: /* glsl */ `${SKY_GLSL}${DEPTH_GLSL} varying vec2 vU; varying vec3 vW; varying float vZ; uniform vec3 uSunColor;
    float wire(float x, float w) { float f = abs(fract(x) - 0.5), a = max(w, 1e-4); return clamp((0.035 + a * 0.5 - f) / a, 0.0, 1.0) * min(1.0, 0.07 / max(w, 0.07)); }
    void main() { vec2 q = vec2(vU.x + vU.y, vU.x - vU.y) / 0.115; float w = max(fwidth(q.x), fwidth(q.y)), top = ${height.toFixed(2)} - vU.y; float a = max(wire(q.x, w), wire(q.y, w)); { float f = max(fwidth(vU.y), 0.01); a = max(a, clamp((0.03 - min(abs(top - 0.02), abs(vU.y - 0.08))) / f + 0.5, 0.0, 1.0) * min(1.0, 0.09 / f)); } a *= clamp((rudSceneZ() - vZ) / 0.08 + 0.5, 0.0, 1.0); if (a < 0.004) discard;
      vec3 c = vec3(0.17, 0.175, 0.18) * (vec3(0.22, 0.26, 0.40) + uSunColor * 0.10); c = rudFog(c, vW, cameraPosition, 1.0); gl_FragColor = vec4(c * a, a); }` });
  fxBlending(m); const mesh = new THREE.Mesh(g, m); mesh.name = 'odd-fence'; mesh.layers.set(LAYER_FX); mesh.renderOrder = -9; mesh.matrixAutoUpdate = false; return mesh;
}
