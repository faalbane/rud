/** CPU-simulated, depth-sorted, relightable billboards. One draw call: fire is emitted light, smoke is opacity, both premultiplied. */
import * as THREE from 'three';
import { AMBIENT_INTENSITY, ENV_UNIFORMS, GROUND_AMBIENT, SKY_AMBIENT, SKY_GLSL } from '../env.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending } from '../passes.ts';
import { FIRE_CURVE, MV_RANGE } from './atlas.ts';
import type { Field } from './field.ts';

/** Flipbook sheets (quadrants of the atlas) followed by the procedural looks. */
export const FIREBALL = 0, DUST = 1, FLAME = 2, PUFF = 3, GLOW = 4, SHELL = 5, FLARE = 6, ARC = 7;

// Field offsets inside one particle record.
export const PX = 0, PY = 1, PZ = 2, VX = 3, VY = 4, VZ = 5, S0 = 6, S1 = 7, GROW = 8, AGE = 9, LIFE = 10, ROT = 11, SPIN = 12, SHEET = 13, F0 = 14, F1 = 15, FPOW = 16,
  MIRROR = 17, DRAG = 18, BUOY = 19, WIND = 20, TURB = 21, HEAT = 22, COOL = 23, ALPHA = 24, FADEIN = 25, FADEOUT = 26, R = 27, GG = 28, B = 29, ERODE = 30, PRIO = 31, SEED = 32,
  FLOORED = 33, ASPECT = 34, SUN = 35, SKY = 36, LR = 37, LX = 38, LY = 39, LZ = 40, SIZE = 41, OPAC = 42, DEPTH = 43, DARK = 44, SOFT = 45, REAL = 46, FRAME = 47,
  /** Which vortex ring carries it (1-based, 0 = none; +0.5 = only passing through, as the stem does). HUE: 0 = burning fuel, 1 = something that glows blue-green. */ VTX = 48, HUE = 49;
const N = 50, TEMPS = 64, OUT = 24, TW = 32, TH = 18;
/** Something behind the smoke that must be seen: what hangs between the lens and this point thins out. gain 0 = off. Set by the director for a glance and by fx for the doom sequence. */
export const SUBJECT = { x: 0, y: 0, z: 0, gain: 0 };
export const windDir = { x: 3.2, y: 0, z: 1.6 };
/** A smoke ring climbing out of a big blast: what makes a cap roll and a stem feed it. R = ring radius, spin = speed of the roll at the core (m/s). */
export interface Vortex { x: number; y: number; z: number; rise: number; R: number; core: number; spin: number; grow: number; age: number; life: number }

const VERT = /* glsl */ `
attribute vec4 a0, a1, a2, a3, a4, a5;
uniform vec3 uSunDir, uLPos[4], uLCol[4]; uniform float uFogDensity;
varying vec2 vQ; varying float vZ;
flat varying vec4 vCol, vAnim, vMisc; flat varying vec3 vSun, vFire, vFireCol, vHaze; flat varying vec4 vAmb; flat varying vec4 vMore;
${SKY_GLSL}
void main() {
  vec2 q = position.xy; float sheet = a3.y, size = a0.w, floorSheet = step(0.5, sheet) * step(sheet, 2.5);
  if (floorSheet > 0.5 && q.y < 0.0) q.x = sign(q.x);
  vec3 toCam = cameraPosition - a0.xyz; float dist = length(toCam); toCam /= dist;
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0) + camUp * 0.2, toCam)), up = cross(toCam, right);
  vec3 X = (right * a1.x + up * a1.y) * sign(a1.w), Y = (up * a1.x - right * a1.y);
  vec3 c = a0.xyz + up * size * a1.z * floorSheet * 0.96, p = c + X * q.x * size + Y * q.y * size * a1.z;
  vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vZ = -mv.z; vQ = q;
  vCol = a2; vAnim = a3; vMisc = vec4(size, abs(a1.w) - 1.0, dist, 0.0);
  vSun = vec3(dot(uSunDir, X), dot(uSunDir, Y), dot(uSunDir, toCam));
  // Fire light: glow grid plus the few explicit flashes, folded into one direction and colour.
  vec3 col = a4.x * mix(vec3(1.0, 0.36, 0.09), vec3(0.16, 0.9, 0.74), a4.y), dir = a5.xyz * dot(col, vec3(0.4));
  for (int i = 0; i < 4; i++) { vec3 d = uLPos[i] - c; float r2 = dot(d, d); vec3 e = uLCol[i] / (r2 + size * size + 500.0); col += e; dir += d / sqrt(r2 + size * size * 0.2 + 1.0) * dot(e, vec3(0.4)); }
  dir /= dot(col, vec3(0.4)) + 1e-5; vFire = vec3(dot(dir, X), dot(dir, Y), dot(dir, toCam)); vFireCol = col;
  vec3 up3 = vec3(X.y, Y.y, toCam.y); vAmb = vec4(up3, a5.w);
  vHaze = rudFog(vec3(0.0), c, cameraPosition, uFogDensity); vMisc.w = rudFog(vec3(1.0), c, cameraPosition, uFogDensity).r - vHaze.r;
  vMore = vec4(a4.w, a4.y, clamp(1.5 + size * 0.045, 1.6, 4.6), a4.z);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tA, tB, tM, tN; uniform vec3 uSunColor, uSkyA, uGroundA; uniform float uTime;
varying vec2 vQ; varying float vZ;
flat varying vec4 vCol, vAnim, vMisc; flat varying vec3 vSun, vFire, vFireCol, vHaze; flat varying vec4 vAmb; flat varying vec4 vMore; // sun visibility, hue, noise tiles, seed
${DEPTH_GLSL}
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
float n1(float x) { float i = floor(x), f = fract(x); return mix(h11(i), h11(i + 1.0), f * f * (3.0 - 2.0 * f)); }
/** Light arriving from direction l (sprite space, may be shorter than 1 = partly ambient) through the baked six-way response. */
vec3 six(vec3 l, vec3 pos, vec3 neg) { vec3 w = l * l; return mix(neg, pos, step(0.0, l)) * w; }
/** Incandescent soot: dull red -> orange -> yellow-white, HDR; or, with hue 1, what comes out of a reactor. */
vec3 ramp(float f, float hue) { vec3 c = vec3(33.0 * pow(f, 1.65), 15.5 * pow(f, 2.4), 7.5 * pow(f, 4.3)); return hue > 0.0 ? mix(c, vec3(9.0 * pow(f, 3.4), 27.0 * pow(f, 1.8), 24.0 * pow(f, 1.6)), hue) : c; }
void main() {
  float sheet = vAnim.y, soft = rudSoft(vZ, vMisc.x * vMisc.y + 0.4) * smoothstep(0.25, 1.45, vZ / vMisc.x);
  if (soft <= 0.0) discard;
  vec3 col; float a;
  if (sheet < 3.5) {
    float loop = step(1.5, sheet) * step(sheet, 2.5), f = loop > 0.5 ? mod(vAnim.x, 64.0) : clamp(vAnim.x, 0.0, 62.999), i = floor(f), t = f - i;
    vec2 quad = vec2(mod(sheet, 2.0), floor(sheet * 0.5)) * 8.0, uv = vec2(vQ.x, -vQ.y) * 0.4985 + 0.5;
    vec2 o0 = quad + vec2(mod(i, 8.0), floor(i / 8.0)); i = mod(i + 1.0, 64.0); vec2 o1 = quad + vec2(mod(i, 8.0), floor(i / 8.0));
    vec2 m = (texture2D(tM, (o0 + uv) / 16.0).rg - 0.50196) * ${(2 * MV_RANGE).toFixed(4)}; m.y = -m.y;
    // Turbulence finer than a frame: it warps the lookups, frays the edges and carves creases, boiling slowly with age.
    vec2 nq = vQ * vMore.z * 0.5 + vec2(vMore.w * 7.31, vMore.w * 3.77), roll = vec2(0.021, -0.013) * vAnim.x; vec4 n1 = texture2D(tN, nq + roll), n2 = texture2D(tN, nq * 2.17 - roll * 1.6 + 0.37);
    vec2 bend = (n1.rg - 0.5) * 0.046 + (n2.rg - 0.5) * 0.026; float lobe = n1.b * 0.62 + n2.b * 0.38, wisp = n1.a * 0.5 + n2.a * 0.5; uv += bend;
    vec2 u0 = (o0 + clamp(uv - m * t, 0.004, 0.996)) / 16.0, u1 = (o1 + clamp(uv + m * (1.0 - t), 0.004, 0.996)) / 16.0;
    vec4 A = mix(texture2D(tA, u0), texture2D(tA, u1), t);
    float er = vAnim.w; a = clamp(A.a * 1.55 - 1.1 * (1.0 - A.a * 0.5) * (1.0 - mix(lobe, wisp, 0.45)), 0.0, 1.0); a = er > 0.0 ? smoothstep(er * 0.9, er * 0.9 + 0.12 + 0.88 * (1.0 - er), a) * a : a;
    if (a < 0.004) discard;
    vec4 E = mix(texture2D(tB, u0), texture2D(tB, u1), t);
    vec3 pos = vec3(A.r, A.b, E.g), neg = vec3(A.g, E.r, E.b); pos *= pos; neg *= neg; // stored as sqrt
    float through = max(-vSun.z, 0.0);
    vec3 lit = uSunColor * vMore.x * dot(six(vSun, pos, neg), vec3(1.0)) * (0.42 + 0.5 * through * through * (1.0 - a * 0.6));
    vec3 am = vAmb.xyz; float side = dot(pos + neg, vec3(1.0 / 6.0));
    vec3 up6 = six(am, pos, neg), dn6 = six(-am, pos, neg);
    lit += (uSkyA * (dot(up6, vec3(0.7)) + side * 0.4) + uGroundA * (dot(dn6, vec3(0.6)) + side * 0.25)) * vAmb.w * 0.55;
    float fl = dot(vFire, vFire); lit += vFireCol * (dot(six(vFire, pos, neg), vec3(1.0)) + side * max(0.0, 1.0 - fl));
    lit *= 0.66 + 0.68 * lobe; float e = E.a * E.a * vAnim.z * (0.5 + 1.05 * mix(lobe, n2.a, 0.35)) * smoothstep(0.0, 0.25, a);
    col = vCol.rgb * lit * a + ramp(min(e, 1.35), vMore.y) * step(0.001, e);
    a *= vCol.a; col *= vCol.a;
  } else {
    float r = length(vQ); a = 0.0;
    if (r >= 1.0) discard;
    float edge = 1.0 - r;
    if (sheet < 4.5) { col = vCol.rgb * edge * edge * (exp(-r * 6.0) + 0.12 * edge); }
    else if (sheet < 5.5) { // compressed-air shell: bright limb, faint body
      float w = vAnim.x, rr = r / 0.97, rim = pow(rr, 14.0) * smoothstep(1.0, 0.94, rr) + 0.05 * rr * rr * step(rr, 1.0);
      float br = 0.75 + 0.5 * n1(atan(vQ.y, vQ.x) * 4.0 + vAnim.w * 40.0); col = vCol.rgb * rim * br; a = rim * w * br; }
    else if (sheet < 6.5) { // flash with diffraction spikes
      float an = atan(vQ.y, vQ.x) + vAnim.w * 6.0, sp = pow(abs(cos(an * 3.0)), 40.0) * 0.7 + pow(abs(cos(an * 7.0 + 1.0)), 24.0) * 0.35;
      col = vCol.rgb * edge * edge * (exp(-r * 5.0) * (0.7 + 0.7 * sp) + 2.4 * exp(-r * r * 90.0)); }
    else { // electric arc: a few jittering filaments
      float s = floor(vAnim.x * 24.0) + vAnim.w * 57.0, g = 0.0;
      for (int k = 0; k < 3; k++) { float kk = float(k) * 13.7 + s * 7.3; vec2 d = vec2(cos(kk), sin(kk)); float x = dot(vQ, d), y = dot(vQ, vec2(-d.y, d.x));
        float l = (n1(x * 5.0 + kk) - 0.5) * 0.7 + (n1(x * 17.0 + kk * 3.0) - 0.5) * 0.25; g += 0.010 / (abs(y - l * (1.0 - x * x)) + 0.006) * smoothstep(1.0, 0.55, abs(x)); }
      col = vCol.rgb * g * edge; }
    col *= vCol.a; a *= vCol.a;
  }
  col = col * vMisc.w + vHaze * a; gl_FragColor = vec4(col * soft, a * soft);
}`;

export class Sprites {
  readonly mesh: THREE.Mesh;
  readonly d: Float32Array; n = 0;
  /** Sum of screen fractions covered last frame: overdraw layers. `room` shrinks from 1 to 0 as that nears the budget. */
  layers = 0; room = 1;
  /** View depth of the smoke cloud's near face; huge when the air is clear. */
  front = 1e9;
  readonly lights = { pos: [0, 1, 2, 3].map(() => new THREE.Vector3()), col: [0, 1, 2, 3].map(() => new THREE.Vector3()) };
  private buf: THREE.InstancedInterleavedBuffer; private geo: THREE.InstancedBufferGeometry; private mat: THREE.ShaderMaterial;
  private keys: Uint16Array; private ia: Uint16Array; private ib: Uint16Array; private hist = new Uint32Array(256); private veil = new Float32Array(TW * TH); private tick = 0; private temps = 0;
  readonly vortices: Vortex[] = [0, 1, 2].map(() => ({ x: 0, y: 0, z: 0, rise: 0, R: 1, core: 1, spin: 0, grow: 0, age: 0, life: 0 }));

  constructor(readonly cap: number, public maxLayers: number, private field: Field) {
    const all = cap + TEMPS; this.d = new Float32Array(all * N); this.keys = new Uint16Array(all); this.ia = new Uint16Array(all); this.ib = new Uint16Array(all);
    const g = this.geo = new THREE.InstancedBufferGeometry(), c = 0.7;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-c, -1, 0, c, -1, 0, 1, -c, 0, 1, c, 0, c, 1, 0, -c, 1, 0, -1, c, 0, -1, -c, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(all * OUT), OUT, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 6; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4));
    g.instanceCount = 0;
    const amb = AMBIENT_INTENSITY;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
      uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS, tA: { value: null }, tB: { value: null }, tM: { value: null }, tN: { value: null }, uSkyA: { value: SKY_AMBIENT.clone().multiplyScalar(amb) }, uGroundA: { value: GROUND_AMBIENT.clone().multiplyScalar(amb) }, uLPos: { value: this.lights.pos }, uLCol: { value: this.lights.col } },
    });
    fxBlending(this.mat); this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false;
  }
  setTextures(a: THREE.Texture, b: THREE.Texture, m: THREE.Texture, noise: THREE.Texture): void { const u = this.mat.uniforms; u.tA.value = a; u.tB.value = b; u.tM.value = m; u.tN.value = noise; }
  clear(): void { this.n = this.temps = 0; this.geo.instanceCount = 0; this.layers = 0; this.room = 1; for (const v of this.vortices) v.life = 0; }

  /**
   * Claim a record with sane defaults and return its base offset (never fails when prio >= 1: it evicts the least visible of some
   * random candidates; low-priority requests return -1 when full). Callers then tweak fields through `d[o + FIELD]`.
   */
  add(sheet: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, prio = 1): number {
    const d = this.d; let o: number;
    if (this.n < this.cap) o = this.n++ * N;
    else {
      let best = -1, bv = 1e9;
      for (let k = 0; k < 18; k++) { const c = ((Math.random() * this.n) | 0) * N; if (d[c + PRIO] > prio) continue; const v = (d[c + OPAC] * d[c + SIZE] * d[c + SIZE]) / (d[c + DEPTH] * d[c + DEPTH] + 1) * (1 + d[c + PRIO]); if (v < bv) { bv = v; best = c; } }
      if (best < 0 || (prio < 1 && bv > 1e-4)) return -1;
      o = best;
    }
    d.fill(0, o, o + N);
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz; d[o + S0] = d[o + SIZE] = s0; d[o + S1] = s1; d[o + LIFE] = life; d[o + PRIO] = prio;
    d[o + SHEET] = sheet; d[o + GROW] = 3; d[o + F1] = 63; d[o + FPOW] = sheet === FIREBALL ? 0.8 : sheet === DUST ? 0.625 : sheet === PUFF ? 0.87 : 1;
    d[o + MIRROR] = Math.random() < 0.5 ? -1 : 1; d[o + SEED] = Math.random(); d[o + ALPHA] = 1; d[o + FADEIN] = 0.02; d[o + FADEOUT] = 0.6; d[o + ASPECT] = 1; d[o + SKY] = d[o + SUN] = -1; d[o + SOFT] = 0.3; d[o + DEPTH] = 1e6;
    d[o + R] = d[o + GG] = d[o + B] = 0.1; d[o + FRAME] = 0;
    return o;
  }
  /** A glow for this frame only: beacons, burning things on the move. Call between simulate() and build(). */
  spot(sheet: number, x: number, y: number, z: number, size: number, r: number, g: number, b: number, seed = 0.5): number {
    if (this.temps >= TEMPS) return -1; const d = this.d, o = (this.n + this.temps++) * N; d.fill(0, o, o + N); d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + S0] = d[o + S1] = d[o + SIZE] = size; d[o + LIFE] = 1; d[o + AGE] = 0.3; d[o + SHEET] = sheet; d[o + MIRROR] = 1; d[o + SEED] = seed; d[o + ALPHA] = d[o + OPAC] = d[o + ASPECT] = 1; d[o + SOFT] = 0.5; d[o + SUN] = d[o + SKY] = 1; this.tint(o, r, g, b); return o;
  }
  /** Start a vortex ring; pass its number to sprites as VTX. Replaces the oldest. */
  vortex(v: Omit<Vortex, 'age'>): number { let k = 0; this.vortices.forEach((c, i) => { const w = this.vortices[k]; if (c.life - c.age < w.life - w.age) k = i; }); Object.assign(this.vortices[k], v, { age: 0 }); return k + 1; }
  /** A blast clears the air: older smoke, dust and dying flames within R are thrown outwards and torn up, so that the new fire is seen and not the back of an old cloud. Call before adding the new one. */
  sweep(x: number, y: number, z: number, R: number, push: number): void {
    const d = this.d; for (let i = 0; i < this.n; i++) {
      const o = i * N, u = d[o + AGE] / d[o + LIFE]; if (d[o + SHEET] > 3 || u <= 0) continue; const X = d[o] - x, Y = d[o + 1] - y, Z = d[o + 2] - z, r = Math.sqrt(X * X + Y * Y + Z * Z) + 1, k = 1 - (r - d[o + SIZE] * 0.5) / R; if (k <= 0) continue; const q = Math.min(1, k * 1.6);
      d[o + VX] += (X / r) * push * q; d[o + VY] += (Math.max(0, Y / r) * 0.7 + 0.15) * push * q; d[o + VZ] += (Z / r) * push * q; d[o + ALPHA] *= 1 - 0.72 * q; d[o + VTX] = 0; if (d[o + DRAG] < 0.9) d[o + DRAG] = 0.9;
      const left = d[o + LIFE] - d[o + AGE], keep = left * (1 - 0.7 * q); d[o + LIFE] = d[o + AGE] + keep; if (d[o + FADEOUT] > u) d[o + FADEOUT] = Math.max(0.01, Math.min(d[o + FADEOUT], d[o + AGE] / d[o + LIFE]));
    }
  }
  private between(o: number, cx: number, cy: number, cz: number): number {
    const S = SUBJECT, d = this.d, X = S.x - cx, Y = S.y - cy, Z = S.z - cz, l = X * X + Y * Y + Z * Z + 1, a = d[o] - cx, b = d[o + 1] - cy, c = d[o + 2] - cz, t = (a * X + b * Y + c * Z) / l; if (t > 1) return 1;
    const u = Math.max(0, t), far = Math.sqrt((a - X * u) ** 2 + (b - Y * u) ** 2 + (c - Z * u) ** 2), k = Math.min(1, Math.max(0, (far - d[o + SIZE] * 0.25) / (d[o + SIZE] * 0.8 + 14 + 26 * u))); return 1 - S.gain * (1 - k * k) * Math.min(1, (1 - t) * 6);
  }
  tint(o: number, r: number, g: number, b: number): void { const d = this.d; d[o + R] = r; d[o + GG] = g; d[o + B] = b; }

  /** Integrate everything; ground is y=0 inland and the water line in the harbour. */
  simulate(dt: number, realDt: number, time: number, ground: boolean): void {
    const { d, field } = this; let i = 0;
    for (const v of this.vortices) if (v.life > 0) { if ((v.age += dt) > v.life) { v.life = 0; continue; } const k = Math.exp(-dt / (v.life * 0.42)); v.x += windDir.x * dt; v.z += windDir.z * dt; v.y += v.rise * dt; v.R += v.grow * dt; v.core += v.grow * 0.4 * dt; v.rise *= k; v.spin *= k; v.grow *= k; }
    while (i < this.n) {
      const o = i * N, life = d[o + LIFE]; let u = (d[o + AGE] += dt + (realDt > dt ? (realDt - dt) * d[o + REAL] : 0)) / life; // flashes must not hang in slow motion
      if (u >= 1) { const l = --this.n * N; if (l !== o) d.copyWithin(o, l, l + N); continue; }
      if (u < 0) { d[o + OPAC] = 0; i++; continue; } // still waiting for its cue
      const sheet = d[o + SHEET], v = 1 - u, g = 1 - (d[o + GROW] === 3 ? v * v * v : Math.pow(v, d[o + GROW])), size = d[o + SIZE] = d[o + S0] + (d[o + S1] - d[o + S0]) * g;
      if (d[o + DRAG] > 0 || d[o + BUOY] !== 0) {
        const k = 1 - Math.exp(-d[o + DRAG] * dt), w = d[o + WIND], sd = d[o + SEED] * 100;
        let vx = d[o + VX], vy = d[o + VY], vz = d[o + VZ]; const tb = d[o + TURB] * dt;
        vx += (windDir.x * w - vx) * k; vy += -vy * k + d[o + BUOY] * (1 - u * 0.7) * dt; vz += (windDir.z * w - vz) * k;
        if (tb > 0) { const x = d[o] * 0.045 + sd, y = d[o + 1] * 0.045, z = d[o + 2] * 0.045 + sd, t = time * 0.55; vx += Math.sin(y * 2.1 + t + z) * tb; vy += Math.sin(z * 1.7 - t * 1.3 + x) * tb * 0.6; vz += Math.sin(x * 1.9 + t * 0.8 + y) * tb; }
        const V = d[o + VTX] > 0 ? this.vortices[(d[o + VTX] | 0) - 1] : null;
        if (V && V.life > 0) { // up through the middle, out over the top, down the outside and in again underneath
          const X = d[o] - V.x, Y = d[o + 1] - V.y, Z = d[o + 2] - V.z, r = Math.sqrt(X * X + Z * Z) + 0.01, a = r - V.R, q = (2 * V.spin * V.core) / (a * a + Y * Y + V.core * V.core), cap = d[o + VTX] % 1 === 0, stem = Y < 0 ? Math.exp(-(r * r) / (V.R * V.R * 0.5)) * 0.8 : 0, near = cap ? 1 : Math.exp(-(a * a + Y * Y) / (6 * V.core * V.core)), far = Math.sqrt(a * a + Y * Y), hold = cap ? Math.max(0, 1 - (1.15 * V.core) / (far + 0.01)) * 1.5 : 0;
          const out = Y * q - (!cap && Y < -V.core ? r * 0.12 : 0) - a * hold, e = Math.min(1, dt * (cap ? 4 : 2.6)); vx += ((X / r) * out + windDir.x - vx) * e; vz += ((Z / r) * out + windDir.z - vz) * e; vy += (-a * q - Y * hold + (cap ? V.rise : Math.max(V.rise * near, Math.max(V.rise, 27) * stem)) - vy) * e;
        }
        if (d[o + FLOORED] > 0) { // rolling dust: hugs the street, slides along walls and climbs them a little
          const nx = d[o] + vx * dt, nz = d[o + 2] + vz * dt, lid = d[o + 1] + size * 0.5;
          if (field.top(nx, nz) > lid && field.top(d[o], d[o + 2]) <= lid) {
            const sp = Math.abs(vx) + Math.abs(vz);
            if (field.top(nx, d[o + 2]) > lid) { vx *= -0.15; vz *= 1.12; vy += sp * 0.1; } else { vz *= -0.15; vx *= 1.12; vy += sp * 0.1; }
          }
        }
        d[o + VX] = vx; d[o + VY] = vy; d[o + VZ] = vz;
      }
      d[o] += d[o + VX] * dt; d[o + 1] += d[o + VY] * dt; d[o + 2] += d[o + VZ] * dt; d[o + ROT] += d[o + SPIN] * dt;
      if (ground && sheet < 4 && d[o + 1] < size * 0.16 && d[o + 2] < 470) { const rest = sheet === DUST || sheet === FLAME ? -size * 0.04 : size * 0.16; if (d[o + 1] < rest) { d[o + 1] = rest; if (d[o + VY] < 0) d[o + VY] *= -0.1; } }
      const fi = d[o + FADEIN], fo = d[o + FADEOUT], a = (u < fi ? u / fi : 1) * (u > fo ? 1 - (u - fo) / (1 - fo) : 1);
      d[o + OPAC] = d[o + ALPHA] * (sheet === GLOW || sheet === FLARE ? a * a * a : a); // light is far brighter than white: a linear fade would sit at white and then blink out
      i++;
    }
  }

  /** Light, cull, sort and upload. */
  build(cam: THREE.PerspectiveCamera): void {
    const { d, field, keys, ia, ib, hist } = this, n = this.n + this.temps, e = cam.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], ry = e[1], rz = e[2], ux = e[4], uy = e[5], uz = e[6];
    const th = Math.tan((cam.fov * Math.PI) / 360), tw = th * cam.aspect, out = this.buf.array as Float32Array; let m = 0;
    // Smoke/fire field centred on the opacity-weighted middle of the cloud (last frame's is good enough).
    let wx = 0, wy = 0, wz = 0, ws = 1e-4, wd = 0, wq = 0, mass = 0, wt = 0;
    for (let i = 0; i < n; i++) { const o = i * N; if (d[o + SHEET] > 3) continue; const w = d[o + OPAC] * d[o + SIZE]; wx += d[o] * w; wy += d[o + 1] * w; wz += d[o + 2] * w; ws += w; if (w > 12 && d[o + 1] > wt) wt = d[o + 1]; if (d[o + SHEET] === DUST || w < 2) continue; const z = (d[o] - cx) * fx + (d[o + 1] - cy) * fy + (d[o + 2] - cz) * fz; wd += z * w; wq += z * z * w; mass += w; }
    if (mass > 25) { const m = wd / mass; this.front = Math.max(0, m - 0.9 * Math.sqrt(Math.max(0, wq / mass - m * m)) - 8); } else this.front = 1e9;
    const phase = this.tick++ & 1; // the light grid refreshes on even frames; half the sprites read it each frame
    if (!phase) field.begin(wx / ws, wy / ws, wz / ws, wt);
    for (let i = phase ? n : 0; i < n; i++) {
      const o = i * N, sh = d[o + SHEET]; if (sh > 3) continue;
      const s = d[o + SIZE], u = d[o + AGE] / d[o + LIFE], lift = sh === DUST || sh === FLAME ? s : 0;
      const heat = d[o + HEAT] * (1 - d[o + COOL] * u), c = FIRE_CURVE[sh * 64 + ((d[o + FRAME] | 0) & 63)];
      field.deposit(d[o], d[o + 1] + lift, d[o + 2], d[o + OPAC] * s * s * 1.5, heat > 0 ? heat * heat * c * s * s * 0.05 * d[o + OPAC] : 0);
    }
    if (!phase) field.end();
    for (let i = 0; i < n; i++) {
      const o = i * N, s = d[o + SIZE], x = d[o] - cx, y = d[o + 1] - cy, z = d[o + 2] - cz, dep = x * fx + y * fy + z * fz; d[o + DEPTH] = dep;
      if (d[o + SHEET] < 4 && (d[o + SUN] < 0 || (i & 1) === phase)) {
        field.sample(d[o], d[o + 1] + s * 0.3, d[o + 2], s); const f = d[o + SUN] < 0 ? 1 : 0.35;
        d[o + SUN] = f === 1 ? field.sun : d[o + SUN] + (field.sun - d[o + SUN]) * f; d[o + SKY] = f === 1 ? field.sky : d[o + SKY] + (field.sky - d[o + SKY]) * f;
        d[o + LR] += (field.fire - d[o + LR]) * (f === 1 ? 1 : 0.5); const l = f === 1 ? 1 : 0.4; d[o + LX] += (field.fx - d[o + LX]) * l; d[o + LY] += (field.fy - d[o + LY]) * l; d[o + LZ] += (field.fz - d[o + LZ]) * l;
      }
      const ext = s * 1.5;
      if (d[o + OPAC] < 0.002 || dep < s * 0.1 || dep < 1) continue;
      if (Math.abs(x * rx + y * ry + z * rz) > dep * tw * 1.0 + ext * 1.35 || Math.abs(x * ux + y * uy + z * uz) > dep * th + ext * 2) continue;
      const px = Math.min(2.2, (s * s) / (dep * dep * th * tw)); if (px * 1e6 < 0.6) continue;
      keys[i] = 65535 - Math.min(65535, Math.sqrt(d[o + SHEET] === GLOW || d[o + SHEET] === FLARE ? Math.max(1, dep - s * 0.2) : dep) * 800); ia[m++] = i;
    }
    for (let pass = 0; pass < 2; pass++) { // LSD radix, far to near
      const src = pass ? ib : ia, dst = pass ? ia : ib, sh = pass * 8; hist.fill(0);
      for (let i = 0; i < m; i++) hist[(keys[src[i]] >> sh) & 255]++;
      let sum = 0; for (let i = 0; i < 256; i++) { const t = hist[i]; hist[i] = sum; sum += t; }
      for (let i = 0; i < m; i++) { const k = src[i]; dst[hist[(keys[k] >> sh) & 255]++] = k; }
    }
    // Near to far over a coarse screen grid: billows behind solid smoke are never drawn, which is what keeps a close-up affordable.
    const veil = this.veil.fill(1); let w = m, drawn = 0;
    for (let j = m - 1; j >= 0; j--) {
      const o = ia[j] * N, s = d[o + SIZE], x = d[o] - cx, y = d[o + 1] - cy, z = d[o + 2] - cz, dep = d[o + DEPTH], k = 1 / (Math.max(1, dep) * th), sh = d[o + SHEET], lift = sh === DUST || sh === FLAME ? s * 0.9 : 0;
      const X = ((x * rx + y * ry + z * rz) * k / cam.aspect * 0.5 + 0.5) * TW, Y = (((x * ux + y * uy + z * uz + lift) * k) * 0.5 + 0.5) * TH, hx = s * k / cam.aspect * 0.5 * TW, hy = s * d[o + ASPECT] * k * 0.5 * TH;
      const x0 = Math.max(0, Math.floor(X - hx)), x1 = Math.min(TW - 1, Math.floor(X + hx)), y0 = Math.max(0, Math.floor(Y - hy)), y1 = Math.min(TH - 1, Math.floor(Y + hy)); let open = x1 < x0 || y1 < y0;
      for (let b = y0; b <= y1 && !open; b++) for (let a = x0; a <= x1; a++) if (veil[a + b * TW] >= 0.03) { open = true; break; }
      if (!open) continue;
      if (sh < 4) {
        drawn += (0.8 * Math.max(0, Math.min(TW, X + hx) - Math.max(0, X - hx)) * Math.max(0, Math.min(TH, Y + hy) - Math.max(0, Y - hy))) / (TW * TH); const u = Math.max(0, d[o + AGE] / d[o + LIFE]), solid = d[o + OPAC] * (SUBJECT.gain > 0 ? this.between(o, cx, cy, cz) : 1) * Math.max(0, 1 - d[o + ERODE] * u * u * 1.3) * (sh === FLAME ? 0.3 : 0.8) * Math.min(1, Math.max(0, dep / s - 0.2)), t = 1 - solid;
        for (let b = Math.ceil(Y - hy * 0.42), e1 = Math.floor(Y + hy * 0.42) - 1; b <= e1; b++) for (let a = Math.ceil(X - hx * 0.42), e0 = Math.floor(X + hx * 0.42) - 1; a <= e0; a++) if (a >= 0 && b >= 0 && a < TW && b < TH) veil[a + b * TW] *= t;
      }
      ia[--w] = ia[j];
    }
    this.layers = drawn; this.room = Math.min(1, Math.max(0, 1.6 - (1.3 * drawn) / this.maxLayers));
    // Past the budget even so, everything thins a little instead of popping.
    const thin = drawn > this.maxLayers * 1.5 ? Math.sqrt((this.maxLayers * 1.5) / drawn) : 1;
    for (let j = w, q = 0; j < m; j++, q += OUT) {
      const o = ia[j] * N, u = Math.max(0, d[o + AGE] / d[o + LIFE]), sheet = d[o + SHEET], book = sheet < 4;
      const cr = Math.cos(d[o + ROT]), sr = Math.sin(d[o + ROT]), g = book ? d[o + LR] : 0;
      out[q] = d[o]; out[q + 1] = d[o + 1]; out[q + 2] = d[o + 2]; out[q + 3] = d[o + SIZE];
      out[q + 4] = cr; out[q + 5] = sr; out[q + 6] = d[o + ASPECT]; out[q + 7] = d[o + MIRROR] * (1 + d[o + SOFT]);
      const dk = 1 - d[o + DARK] * u;
      out[q + 8] = d[o + R] * dk; out[q + 9] = d[o + GG] * dk; out[q + 10] = d[o + B] * dk; out[q + 11] = d[o + OPAC] * (book ? thin : 1) * (SUBJECT.gain > 0 ? this.between(o, cx, cy, cz) : 1);
      out[q + 12] = book ? (d[o + FRAME] = d[o + F0] + (d[o + F1] - d[o + F0]) * (d[o + FPOW] === 1 ? u : Math.pow(u, d[o + FPOW]))) : sheet === ARC ? d[o + AGE] : 0.35; out[q + 13] = sheet; out[q + 14] = d[o + HEAT] * (1 - d[o + COOL] * u); out[q + 15] = book ? d[o + ERODE] * u * u : d[o + SEED];
      out[q + 16] = g; out[q + 17] = d[o + HUE]; out[q + 18] = d[o + SEED]; out[q + 19] = d[o + SUN];
      out[q + 20] = d[o + LX]; out[q + 21] = d[o + LY]; out[q + 22] = d[o + LZ]; out[q + 23] = d[o + SKY];
    }
    m -= w; this.temps = 0; this.geo.instanceCount = m; this.mesh.visible = m > 0;
    if (m) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, m * OUT); this.buf.needsUpdate = true; }
  }
}
