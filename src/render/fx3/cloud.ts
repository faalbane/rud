/**
 * Fire, smoke, dust and water: few, large, relightable sprites out of the flip-books, moved and sorted on the CPU, one draw call.
 * Every sprite takes the sun, the sky and the nearest fires through its six baked light directions; big ones shade the ones behind them.
 */
import * as THREE from 'three';
import { hero as HERO } from '../director/haze.ts';
import { AIR_GLSL, LIGHT } from '../light/index.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending } from '../passes.ts';
import { BOOKS, FRAMES, GLOW, MOTION, ROW, type Book } from './books.ts';
import type { Ground } from './ground.ts';
import { BLAST, LAMPS } from './lamps.ts';
import type { Sheets } from './sheets.ts';

/** The first five are flip-books, the rest are drawn by formula. */
export const LOOK = { blast: 0, mushroom: 1, fire: 2, dust: 3, water: 4, glow: 5, flare: 6, arc: 7 } as const;
export type Look = (typeof LOOK)[keyof typeof LOOK];
const SHELF: readonly Book[] = [BOOKS.blast, BOOKS.mushroom, BOOKS.fire, BOOKS.dust, BOOKS.water], TOTAL = FRAMES.length / ROW;
/** What must stay visible: smoke between the lens and this point thins out. gain -1 = wherever the camera's focus is. */
export const SUBJECT = { x: 0, y: 0, z: 0, gain: -1 };
export const WIND = { x: 3.2, z: 1.6 };

export class Sprite {
  look: Look = 0; x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0;
  /** Half width in metres when the book is at its widest, at birth and at the end; grow = how early it gets there. */
  s0 = 1; s1 = 1; grow = 3; age = 0; life = 1; rot = 0; spin = 0;
  /** Part of the book that is played, 0..1, and how the sprite's life runs through it. */
  f0 = 0; f1 = 1; pace = 1; mirror = 1; aspect = 1; drag = 0.8; buoy = 0; wind = 1; turb = 0; heat = 0; cool = 0;
  alpha = 1; fadeIn = 0.02; fadeOut = 0.6; r = 0.1; g = 0.1; b = 0.1; dark = 0; /** 0 = crisp lobes, 1 = mist */ soft = 0; erode = 0.8; prio = 1; seed = 0; hug = false; hue = 0; /** Share of real time in slow motion: flashes must not hang in the air. */ real = 0;
  /** A finger instead of a ball: half width / half length (0 = round), lying along (ax, ay, az); size is then half its length. */ slim = 0; ax = 0; ay = 1; az = 0; wide = 1;
  size = 1; opac = 0; depth = 1e6; sun = -1; sky = 1; fire = 0; fx = 0; fy = 1; fz = 0; at = 0; next = 0; mix = 0; glow = 0;
  /** How much further away it is drawn than it is (as large as before in the picture), and what is left of it because it stands in the way. */ push = 1; thin = 1; /** Burns on the wreck itself: may lick over it. */ mine = false;
}
const N = 28, TW = 32, TH = 18, CAST = 40, BURN = 20, /** Metres behind the subject. */ BEHIND = 7, ramp01 = (t: number): number => { const x = t < 0 ? 0 : t > 1 ? 1 : t; return x * x * (3 - 2 * x); };

const VERT = /* glsl */ `
attribute vec4 a0, a1, a2, a3, a4, a5, a6; uniform sampler2D tF; uniform vec3 uSH[9]; uniform vec4 uBlastPos[${LAMPS}]; uniform vec3 uBlastCol[${LAMPS}];
varying vec4 vPos;
flat varying vec4 vR0, vC0, vC1, vCol, vAnim, vLook, vMisc, vSun, vFire, vFireCol; flat varying vec4 vHaze, vTop; flat varying vec3 vSide, vLow; // up vector in the three .w; vMisc = haze, sun, corner of the second frame; vHaze.w = height / width, vTop.w = how hot the heart still is
${AIR_GLSL}
vec3 sh(vec3 n) { return max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * (n.x * n.y) + uSH[5] * (n.y * n.z) + uSH[6] * (3.0 * n.z * n.z - 1.0) + uSH[7] * (n.x * n.z) + uSH[8] * (n.x * n.x - n.y * n.y), 0.0); }
void main() {
  float look = a3.w, book = step(look, 4.5), floored = step(0.5, look) * book; vec2 q = position.xy; if (floored > 0.5 && q.y < 0.0) q.x = sign(q.x);
  vec3 toCam = cameraPosition - a0.xyz; float dist = length(toCam); toCam /= dist; vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0) + camUp * 0.2, toCam)), up = cross(toCam, right), X = (right * a1.x + up * a1.y) * sign(a1.w), Y = up * a1.x - right * a1.y; vec2 l = q;
  if (book > 0.5) { // the quad is no larger than what these two frames show
    int i0 = int(a3.x + 0.5), i1 = int(a3.y + 0.5); vR0 = texelFetch(tF, ivec2(i0, 0), 0); vC0 = texelFetch(tF, ivec2(i0, 1), 0); vMisc.zw = texelFetch(tF, ivec2(i1, 0), 0).xy; vC1 = texelFetch(tF, ivec2(i1, 1), 0);
    vec2 lo = min(vC0.xy - vC0.zw, vC1.xy - vC1.zw), hi = max(vC0.xy + vC0.zw, vC1.xy + vC1.zw); vPos.xy = mix(lo, hi, q * 0.5 + 0.5); l = vPos.xy - vec2(0.5, floored > 0.5 ? 0.0 : 0.5);
  } else vPos.xy = q;
  vec3 p = a0.xyz + (X * l.x + Y * l.y * a1.z) * a0.w, c = a0.xyz + Y * (floored * 0.3 * a0.w); vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vPos.zw = vec2(-mv.z, (abs(a1.w) - 1.0) * a0.w + 0.3);
  vCol = a2; vAnim = vec4(a3.z, a6.x, a6.y, fract(a4.z)); vLook = vec4(look, a6.z, a6.w, a4.y);
  vSun = vec4(dot(uSunDir, X), dot(uSunDir, Y), dot(uSunDir, toCam), X.y);
  float s = a0.w * 0.4; vec3 col = a4.x * (look == 3.0 ? 0.45 : 1.0) * mix(vec3(1.0, 0.40, 0.10), vec3(0.16, 0.9, 0.74), a4.y), dir = a5.xyz * dot(col, vec3(0.4));
  for (int i = 0; i < ${LAMPS}; i++) { vec3 d = uBlastPos[i].xyz - c; float r2 = dot(d, d), w = uBlastPos[i].w; vec3 e = uBlastCol[i] * 0.32 / (r2 + s * s + w * w); col += e; dir += d / sqrt(r2 + s * s * 0.2 + 1.0) * dot(e, vec3(0.4)); }
  dir /= dot(col, vec3(0.4)) + 1e-5; col /= 1.0 + max(col.r, max(col.g, col.b)) * 0.4; // the sun stays the stronger light: a cloud beside a fire keeps its own colour
  vFire = vec4(dot(dir, X), dot(dir, Y), dot(dir, toCam), Y.y); vFireCol = vec4(col * (a1.z < 0.5 && look > -0.5 && book > 0.5 ? 0.28 : 1.0), toCam.y);
  vTop = vec4(sh(vec3(0.0, 1.0, 0.0)) * a5.w, floor(a4.z) / 64.0); vLow = sh(vec3(0.0, -1.0, 0.0)) * (0.4 + 0.6 * a5.w); vSide = sh(normalize(vec3(toCam.x, 0.0, toCam.z) + 1e-4)) * (0.25 + 0.75 * a5.w);
  vHaze = vec4(rudFog(vec3(0.0), c, cameraPosition, 1.0), a1.z); vMisc.xy = vec2(rudFog(vec3(1.0), c, cameraPosition, 1.0).g - vHaze.g, a4.w);
  float hot = min(1.0, vTop.w * 2.0 + vAnim.y); vCol.a *= smoothstep(0.16 + 0.30 * hot, 0.62 + 0.70 * hot, dist / (a0.w * (book > 0.5 ? vC0.z * 2.2 : 1.0))); if (vCol.a < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tA, tB, tM, tN; uniform vec3 uSunColor;
varying vec4 vPos; // place in the book, distance, softness
flat varying vec4 vR0, vC0, vC1, vCol, vAnim, vLook, vMisc, vSun, vFire, vFireCol; flat varying vec4 vHaze, vTop; flat varying vec3 vSide, vLow; // up vector in the three .w; vMisc = haze, sun, corner of the second frame; vHaze.w = height / width, vTop.w = how hot the heart still is
${DEPTH_GLSL}
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
float n1(float x) { float i = floor(x), f = fract(x); return mix(h11(i), h11(i + 1.0), f * f * (3.0 - 2.0 * f)); }
/** Light from direction l (sprite space; shorter than 1 = partly from everywhere) through the baked response. */
float six(vec3 l, vec3 pos, vec3 neg) { return dot(mix(neg, pos, step(0.0, l)), l * l); }
/** Glowing soot: dull red, orange, yellow. Never white by itself, that is left to the camera. */
vec3 ramp(float f, float hue) { vec3 c = vec3(14.0 * pow(f, 1.85), 3.3 * pow(f, 2.4), 0.6 * pow(f, 4.0)); return hue > 0.0 ? mix(c, vec3(3.0 * pow(f, 3.2), 11.0 * pow(f, 1.7), 9.6 * pow(f, 1.6)), hue) : c; }
vec2 look2(vec2 p, vec2 corner, vec4 c) { return corner + clamp((p - c.xy) / c.zw * 0.5 + 0.5, 0.006, 0.994) * vR0.zw; }
void main() {
  vec2 P = vPos.xy; float gap = rudSceneZ() - vPos.z, close = smoothstep(0.5, 6.0, vPos.z); if (gap <= 0.0 || close <= 0.0) discard; vec3 col, up = vec3(vSun.w, vFire.w, vFireCol.w); float a;
  if (vLook.x < 4.5) {
    float t = vAnim.x; vec2 mr = texture2D(tM, look2(P, vR0.xy, vC0)).rg * 2.0 - 1.00392, mv = mr * abs(mr) * ${MOTION.toFixed(5)}, n0 = P * vec2(1.0, vHaze.w) * vLook.z + vAnim.w * vec2(7.31, 3.77); float yy = 0.0; if (vHaze.w < 0.5) { yy = (P.y - vC0.y) / vC0.w; P.y = vC0.y + (P.y - vC0.y) * min(1.0, vHaze.w * 1.7); } // a finger: a strip of the cloud, not a squeezed one
    vec4 d1 = texture2D(tN, n0 - mv * (t * vLook.z)), d2 = texture2D(tN, n0 * 2.6 + 0.37); float h = d1.r * 0.62 + d2.r * 0.38; gap -= max(0.0, 0.93 - h) * min(vPos.w, 1.2) * 28.0; if (gap <= 0.0) discard; /* a cloud is no board: it meets the street and the walls lump by lump */ vec2 slope = (d1.gb - 0.5) * 1.3 + (d2.gb - 0.5) * 0.7, p = P + slope * (0.012 + 0.012 * vLook.y);
    vec2 u0 = look2(p - mv * t, vR0.xy, vC0), u1 = look2(p + mv * (1.0 - t), vMisc.zw, vC1);
    vec4 A = mix(texture2D(tA, u0), texture2D(tA, u1), t); if (vHaze.w < 0.5) A.a *= 1.0 - smoothstep(0.25, 0.95, abs(yy) + (h - 0.5) * 0.9); float wisp = mix(h, d1.a, vLook.y), er = vAnim.z, D = A.a + (wisp - 0.52) * (0.20 + 0.30 * er + 0.12 * vLook.y) * smoothstep(0.02, 0.12, A.a) * (1.0 - A.a);
    vec4 B = mix(texture2D(tB, u0), texture2D(tB, u1), t); float thick = smoothstep(0.08, 0.95, A.a), cell = (0.12 + 1.40 * smoothstep(0.77, 0.92, h)) * (0.55 + 0.9 * d1.a), e = B.a * B.a * ${GLOW.toFixed(2)} * vAnim.y * cell * mix(abs(vLook.x - 2.0) < 0.5 ? 0.9 : 0.10, 1.25, thick) + vTop.w * thick * cell * (1.0 - smoothstep(0.0, 1.0, length((P - vC0.xy) / vC0.zw))), melt = 0.24 * smoothstep(0.3, 1.0, e), burning = min(1.0, vAnim.y * 1.6 + vTop.w), soot = vLook.x < 1.5 ? smoothstep(0.36, 0.12, vCol.g) : 0.0, torn = max(burning, soot * 0.3), cut = torn * (1.0 - vCol.a) * 1.12, whole = mix(vCol.a, smoothstep(0.0, 0.42, vCol.a), torn); e = 1.3 * (1.0 - exp(-e / 1.3)); // fire that has to make room shrinks to its lumps: a thin pane of it over a blue sky would be pink, along the wisps it would become a web of veins. Smoke thins out, the black one turns brown on the way: navy blue is for ships
    // where it glows it has no edge: one flame runs into the next; the thin rim is soot, not light
    float veil = (1.0 - torn) * smoothstep(0.12, 0.75, 1.0 - vCol.a); /* a thin cloud has no outline: it is thin because there is little of it, least at the rim */
    a = smoothstep(0.07 + er * 0.62, 0.24 + er * 0.70 + vLook.y * 0.42 + melt + veil * 0.35 + er * (1.0 - burning) * 0.45, D) * mix(1.0, smoothstep(1.0, 0.25, length((P - vC0.xy) / vC0.zw) + (h - 0.55) * 0.8), veil) * smoothstep(cut - 0.46, cut + 0.06, smoothstep(0.30, 0.90, h) * 0.40 + thick * 0.60 + 0.001); a *= mix(1.0, 0.35 + 0.65 * smoothstep(0.0, 0.7, A.a), max(vLook.y, er * 0.6)); if (vLook.x > 3.5) a *= smoothstep(1.0, 0.70, abs(P.x - vC0.x) / vC0.z + (0.86 - h) * 2.6) * (0.35 + 0.75 * texture2D(tN, vec2(P.x * 3.1, P.y * 0.22) + vAnim.w).a); /* water falls in strands and has no straight sides */ if (a * whole < 0.004) discard;
    vec3 pos = vec3(A.r, A.b, B.g), neg = vec3(A.g, B.r, B.b); pos *= pos; neg *= neg;
    // The tile of billows leans the surface a little: that is what keeps a cloud hard-edged and full of folds when it fills the screen.
    vec3 lean = vec3(-slope * 0.85 + vec2(0.0, yy * 0.8), 0.0); float side = dot(pos + neg, vec3(1.0 / 6.0)), through = max(-vSun.z, 0.0), cav = 0.62 + 0.62 * h;
    float sun = six(normalize(vSun.xyz + 1e-4), pos, neg) * (1.0 + dot(lean, vSun.xyz) * 1.6) + through * through * (1.0 - a * 0.85) * 0.8;
    vec3 lit = uSunColor * (vMisc.y * max(sun, 0.0) * 1.25 + vCol.g * 0.22); // pale dust hands the sun on from grain to grain: its shadows are never black
    lit += (vTop.rgb * six(up, pos, neg) * (1.0 + dot(lean, up) * 0.8) * 0.72 + vSide * side * 0.55 + vLow * six(-up, pos, neg) * 0.42) * 1.15;
    float fl = dot(vFire.xyz, vFire.xyz); lit += vFireCol.rgb * (six(vFire.xyz, pos, neg) + side * max(0.0, 1.0 - fl));
    vec3 grain = mix(vCol.rgb, max(vCol.rgb, vec3(0.17, 0.145, 0.12)), soot * (1.0 - burning) * (1.0 - vCol.a) * 0.8); col = grain * lit * (0.3183 * cav * a) + ramp(max(e, 0.0), vLook.w) * mix(vec3(0.72, 1.55, 0.7), vec3(1.0), smoothstep(0.25, 0.95, a)) * a * (vLook.x < 1.5 ? smoothstep(0.30, 0.95, a * whole) : smoothstep(0.04, 0.50, a * whole)); a *= whole; col *= whole; // red over a blue sky would come out pink: a thin flame is yellower, a thin cloud does not glow
  } else {
    float r = length(P), edge = 1.0 - r; if (r >= 1.0) discard; a = 0.0;
    if (vLook.x < 5.5) col = vCol.rgb * edge * edge * (exp(-r * 6.0) + 0.10 * edge);
    else if (vLook.x < 6.5) { float an = atan(P.y, P.x) + vAnim.w * 6.0, sp = pow(abs(cos(an * 3.0)), 40.0) * 0.7 + pow(abs(cos(an * 7.0 + 1.0)), 24.0) * 0.35; col = vCol.rgb * edge * edge * (exp(-r * 6.5) * (0.5 + 0.8 * sp) + 2.4 * exp(-r * r * 90.0)); }
    else { float s = floor(vAnim.x * 24.0) + vAnim.w * 57.0, g = 0.0; // an electric arc: a few jittering threads
      for (int k = 0; k < 3; k++) { float kk = float(k) * 13.7 + s * 7.3; vec2 d = vec2(cos(kk), sin(kk)); float x = dot(P, d), y = dot(P, vec2(-d.y, d.x)), l = (n1(x * 5.0 + kk) - 0.5) * 0.7 + (n1(x * 17.0 + kk * 3.0) - 0.5) * 0.25; g += 0.010 / (abs(y - l * (1.0 - x * x)) + 0.006) * smoothstep(1.0, 0.55, abs(x)); }
      col = vCol.rgb * g * edge; }
    col *= vCol.a;
  }
  col = col * vMisc.x + vHaze.rgb * a; gl_FragColor = vec4(col, a) * (clamp(gap / vPos.w, 0.0, 1.0) * close);
}`;

export class Cloud {
  readonly mesh: THREE.Mesh; readonly all: Sprite[]; n = 0;
  /** Screens covered last frame (the overdraw), and what is left of the budget: 1 = plenty, 0 = nothing new, please. */
  layers = 0; room = 1;
  private readonly temps: Sprite[] = Array.from({ length: 48 }, () => new Sprite()); private nt = 0; private readonly buf: THREE.InstancedInterleavedBuffer; private readonly geo: THREE.InstancedBufferGeometry; private readonly mat: THREE.ShaderMaterial;
  private readonly keys: Uint16Array; private readonly ia: Uint16Array; private readonly ib: Uint16Array; private readonly hist = new Uint32Array(256); private readonly veil = new Float32Array(TW * TH); private tick = 0;
  private readonly cast = new Float32Array(CAST * 5); private nc = 0; private readonly burn = new Float32Array(BURN * 5); private nb = 0;
  private readonly look = { x: 0, y: 0, z: 0, gain: 0 };

  constructor(readonly cap: number, public limit: number, private readonly ground: Ground) {
    this.all = Array.from({ length: cap }, () => new Sprite()); const m = cap + this.temps.length; this.keys = new Uint16Array(m); this.ia = new Uint16Array(m); this.ib = new Uint16Array(m);
    const g = this.geo = new THREE.InstancedBufferGeometry(), c = 0.62; g.setAttribute('position', new THREE.Float32BufferAttribute([-c, -1, 0, c, -1, 0, 1, -c, 0, 1, c, 0, c, 1, 0, -c, 1, 0, -1, c, 0, -1, -c, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(m * N), N, 1); this.buf.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 7; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); g.instanceCount = 0;
    const table = new Float32Array(TOTAL * 8); for (let i = 0; i < TOTAL; i++) { table.set(FRAMES.subarray(i * ROW, i * ROW + 4), i * 4); table.set(FRAMES.subarray(i * ROW + 4, i * ROW + 8), (TOTAL + i) * 4); }
    const tF = new THREE.DataTexture(table, TOTAL, 2, THREE.RGBAFormat, THREE.FloatType); tF.needsUpdate = true;
    this.mat = new THREE.ShaderMaterial({ name: 'fx sprites', vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms: { ...LIGHT, ...BLAST, ...DEPTH_UNIFORMS, tF: { value: tF }, tA: { value: null }, tB: { value: null }, tM: { value: null }, tN: { value: null } } });
    fxBlending(this.mat); this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false;
  }
  setSheets(s: Sheets): void { const u = this.mat.uniforms; u.tA.value = s.a; u.tB.value = s.b; u.tM.value = s.m; u.tN.value = s.n; }
  clear(): void { this.n = this.nt = 0; this.geo.instanceCount = 0; this.mesh.visible = false; this.layers = 0; this.room = 1; }

  /** Whatever is made from now on burns on the wreck itself. */ mine = false;
  private fresh(p: Sprite, look: Look, x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, prio: number): Sprite {
    p.look = look; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.s0 = p.size = s0; p.s1 = s1; p.life = life; p.prio = prio; p.age = 0; p.grow = 3; p.rot = p.spin = 0; p.f0 = 0; p.f1 = 1; p.pace = 1; p.mirror = Math.random() < 0.5 ? -1 : 1; p.aspect = 1; p.drag = 0.8; p.buoy = 0; p.wind = 1; p.turb = 0;
    p.heat = p.cool = p.dark = p.soft = p.hue = p.real = p.fire = 0; p.erode = 0.8; p.alpha = 1; p.fadeIn = 0.02; p.fadeOut = 0.6; p.r = p.g = p.b = 0.1; p.seed = Math.random(); p.hug = false; p.opac = 0; p.depth = 1e6; p.sun = -1; p.sky = 1; p.mine = this.mine; p.at = p.next = SHELF[look]?.at ?? 0; p.mix = p.glow = p.slim = 0; p.wide = 1; return p;
  }
  /** A new sprite with sane defaults, to be adjusted by the caller. When full, the least visible of a few steps aside; null when nothing less important is found. */
  add(look: Look, x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, prio = 1): Sprite | null {
    let p: Sprite | null = null;
    if (this.n < this.cap) p = this.all[this.n++]; else { let best = 1e9; for (let k = 0; k < 16; k++) { const c = this.all[(Math.random() * this.n) | 0], v = ((c.opac * c.size * c.size) / (c.depth * c.depth + 1)) * (1 + c.prio); if (c.prio <= prio && v < best) { best = v; p = c; } } if (prio < 1 && best > 1e-4) return null; }
    return p && this.fresh(p, look, x, y, z, vx, vy, vz, s0, s1, life, prio);
  }
  /** Light for this frame only. Call between simulate() and build(). */
  spot(look: Look, x: number, y: number, z: number, size: number, r: number, g: number, b: number, seed = 0.5): void { if (this.nt >= this.temps.length) return; const p = this.fresh(this.temps[this.nt++], look, x, y, z, 0, 0, 0, size, size, 1, 1); p.r = r; p.g = g; p.b = b; p.seed = seed; p.opac = 1; p.age = 0.3; }
  /** A blast clears the air: older smoke within R is thrown outwards and torn up, so that the new fire is seen and not the back of an old cloud. */
  sweep(x: number, y: number, z: number, R: number, push: number): void {
    for (let i = 0; i < this.n; i++) {
      const p = this.all[i], u = p.age / p.life; if (p.look > 4 || u <= 0) continue; const X = p.x - x, Y = p.y - y, Z = p.z - z, r = Math.sqrt(X * X + Y * Y + Z * Z) + 1, k = Math.min(1, (1 - (r - p.size * 0.5) / R) * 1.6); if (k <= 0) continue;
      p.vx += (X / r) * push * k; p.vy += (Math.max(0, Y / r) * 0.7 + 0.15) * push * k; p.vz += (Z / r) * push * k; p.alpha *= 1 - 0.72 * k; p.drag = Math.max(p.drag, 0.9); p.life = p.age + (p.life - p.age) * (1 - 0.7 * k); p.fadeOut = Math.max(0.01, Math.min(p.fadeOut, p.age / p.life));
    }
  }

  /** The crash is over (`since` seconds ago): what still hangs in the air from it goes fast, so that the bill can be read. Fires keep their smoke. */
  settle(dt: number, since: number): void { const k = Math.exp(-dt * 0.42); for (let i = 0; i < this.n; i++) { const p = this.all[i]; if (p.look < 5 && p.age > since) p.alpha *= k; } }
  /** What stands between two points: 0 = a free view, 1 = nothing to see. For whoever has to choose a place for a camera. */
  thickness(a: THREE.Vector3, b: THREE.Vector3): number {
    const X = b.x - a.x, Y = b.y - a.y, Z = b.z - a.z, l = X * X + Y * Y + Z * Z + 1e-3; let open = 1;
    for (let i = 0; i < this.n; i++) { const p = this.all[i]; if (p.look > 4 || p.opac < 0.02) continue; const x = p.x - a.x, y = p.y + (p.look ? p.size * 0.35 : 0) - a.y, z = p.z - a.z, t = Math.min(1, Math.max(0, (x * X + y * Y + z * Z) / l)), R = p.size * 0.6, d = ((x - X * t) ** 2 + (y - Y * t) ** 2 + (z - Z * t) ** 2) / (R * R); if (d < 1) open *= 1 - p.opac * Math.min(1, (1 - d) * 1.6) * (1 - 0.6 * Math.max(0, p.age / p.life - 0.5)); }
    return 1 - open;
  }
  simulate(dt: number, realDt: number, time: number, air: boolean): void {
    const gr = this.ground; let i = 0;
    while (i < this.n) {
      const p = this.all[i], u = (p.age += dt + (realDt > dt ? (realDt - dt) * p.real : 0)) / p.life;
      if (u >= 1) { const l = --this.n; this.all[i] = this.all[l]; this.all[l] = p; continue; }
      i++; if (u < 0) { p.opac = 0; continue; } // waits for its cue
      const v = 1 - u, size = p.size = p.s0 + (p.s1 - p.s0) * (1 - (p.grow === 3 ? v * v * v : Math.pow(v, p.grow)));
      if (p.drag > 0 || p.buoy !== 0) {
        const k = 1 - Math.exp(-p.drag * dt), w = air ? p.wind : 0, tb = p.turb * dt, s = p.seed * 100; let vx = p.vx + (WIND.x * w - p.vx) * k, vy = p.vy - p.vy * k + p.buoy * (1 - u * 0.7) * dt, vz = p.vz + (WIND.z * w - p.vz) * k;
        if (tb > 0) { const x = p.x * 0.045 + s, y = p.y * 0.045, z = p.z * 0.045 + s, t = time * 0.55; vx += Math.sin(y * 2.1 + t + z) * tb; vy += Math.sin(z * 1.7 - t * 1.3 + x) * tb * 0.6; vz += Math.sin(x * 1.9 + t * 0.8 + y) * tb; }
        if (p.hug) { // rolling dust: slides along walls and climbs them a little
          const nx = p.x + vx * dt * 2, nz = p.z + vz * dt * 2, lid = p.y + size * 0.4; if (gr.top(nx, nz) > lid && gr.top(p.x, p.z) <= lid) { const sp = Math.abs(vx) + Math.abs(vz); if (gr.top(nx, p.z) > lid) { vx *= -0.12; vz *= 1.1; } else { vz *= -0.12; vx *= 1.1; } vy += sp * 0.03; } }
        p.vx = vx; p.vy = vy; p.vz = vz;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      if (air && p.look < 5) { const rest = gr.land(p.x, p.z) + (p.look === 0 ? size * 0.3 : -size * 0.03); if (p.y < rest) { p.y = rest; if (p.vy < 0) p.vy *= -0.1; } else if (p.hug && p.y > rest + size * 0.05) p.y = Math.max(rest + size * 0.05, p.y - (5 + size * 0.6) * dt); } // rolling dust is heavier than air: past an edge it pours down, its flat foot never hangs in the sky
      const a = (u < p.fadeIn ? u / p.fadeIn : 1) * (u > p.fadeOut ? 1 - (u - p.fadeOut) / (1 - p.fadeOut) : 1); p.opac = p.alpha * (p.look > 4 ? a * a * a : a); // light is far brighter than white: a linear fade would sit at white and then blink out
      const B = SHELF[p.look]; if (!B) continue;
      let w = p.f0 + (p.f1 - p.f0) * (p.pace === 1 ? u : Math.pow(u, p.pace)); const base = B.at;
      if (B.loop) { w = (p.age * 0.75 + p.seed) % 1; const f = w * B.n, k = Math.min(B.n - 1, f | 0); p.at = base + k; p.next = base + ((k + 1) % B.n); p.mix = f - k; }
      else { let k = p.at - base; while (k < B.n - 2 && FRAMES[(base + k + 1) * ROW + 8] < w) k++; const t0 = FRAMES[(base + k) * ROW + 8], t1 = FRAMES[(base + k + 1) * ROW + 8]; p.at = base + k; p.next = p.at + 1; p.mix = Math.min(1, Math.max(0, (w - t0) / (t1 - t0 + 1e-5))); }
      p.glow = p.heat * Math.max(0, 1 - p.cool * u) * FRAMES[p.at * ROW + 9];
    }
  }
  /** 1 = nothing in the way, down to 1 - gain for smoke right in front of the subject. */
  private between(p: Sprite, cx: number, cy: number, cz: number): number {
    const S = this.look, X = S.x - cx, Y = S.y - cy, Z = S.z - cz, l = X * X + Y * Y + Z * Z + 1, a = p.x - cx, b = p.y + p.size * 0.4 - cy, c = p.z - cz, t = (a * X + b * Y + c * Z) / l; if (t > 1) return 1;
    const u = Math.max(0, t), far = Math.sqrt((a - X * u) ** 2 + (b - Y * u) ** 2 + (c - Z * u) ** 2), k = Math.min(1, Math.max(0, (far - p.size * 0.35) / (p.size * 0.9 + 8 + 14 * u))); return 1 - S.gain * (1 - k * k) * Math.min(1, (1 - t) * 5);
  }
  /** How much of the light from (dx, dy, dz) the big clouds in between take away. */
  private shade(p: Sprite, y: number, dx: number, dy: number, dz: number): number {
    const C = this.cast; let o = 1;
    for (let i = 0, k = 0; i < this.nc; i++, k += 5) { const X = C[k] - p.x, Y = C[k + 1] - y, Z = C[k + 2] - p.z, R = C[k + 3], t = X * dx + Y * dy + Z * dz; if (t < R * 0.35) continue; const d2 = X * X + Y * Y + Z * Z - t * t, r = R * 1.15; if (d2 < r * r) o *= 1 - C[k + 4] * (1 - d2 / (r * r)) * Math.min(1, (t - R * 0.35) / R); }
    return o;
  }
  /** Light, cull, sort, upload. focus = what the camera is about; clear = 0..1 how much the view of it is worth. */
  build(cam: THREE.PerspectiveCamera, focus: THREE.Vector3, clear: number): void {
    const { keys, ia, ib, hist } = this, n = this.n + this.nt, e = cam.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], ry = e[1], rz = e[2], ux = e[4], uy = e[5], uz = e[6], th = Math.tan((cam.fov * Math.PI) / 360), tw = th * cam.aspect, out = this.buf.array as Float32Array, L = LIGHT.uSunDir.value, S = this.look, C = this.cast, F = this.burn; let m = 0;
    if (SUBJECT.gain < 0) { S.x = focus.x; S.y = focus.y; S.z = focus.z; S.gain = clear; } else { S.x = SUBJECT.x; S.y = SUBJECT.y; S.z = SUBJECT.z; S.gain = SUBJECT.gain; }
    // The clouds that cast shadows and the fires that light the others: the heaviest of each.
    this.nc = this.nb = 0; let cw = 0, bw = 0;
    for (let i = 0; i < this.n; i++) { const p = this.all[i]; if (p.look > 4 || p.opac < 0.15) continue; const w = p.opac * p.size, lift = p.look ? p.size * 0.5 : 0;
      if (w > 4 && (this.nc < CAST || w > cw)) { const k = (this.nc < CAST ? this.nc++ : (this.tick + i) % CAST) * 5; C[k] = p.x; C[k + 1] = p.y + lift; C[k + 2] = p.z; C[k + 3] = p.size * 0.8; C[k + 4] = Math.min(0.85, p.opac * (1 - p.soft * 0.5) * (1 - Math.max(0, p.age / p.life - 0.5) * p.erode)); cw = Math.max(cw * 0.98, w * 0.5); }
      const h = p.glow * p.size * p.size * p.opac; if (h > 0.4 && (this.nb < BURN || h > bw)) { const k = (this.nb < BURN ? this.nb++ : (this.tick + i) % BURN) * 5; F[k] = p.x; F[k + 1] = p.y + lift * 0.6; F[k + 2] = p.z; F[k + 3] = h * 8.5; F[k + 4] = p.size * p.size * 0.35; bw = Math.max(bw * 0.98, h * 0.5); } }
    this.tick++; const sx = HERO.x - cx, sy = HERO.y - cy, sz = HERO.z - cz, sd = sx * fx + sy * fy + sz * fz, hero = sd > 4 ? HERO.k : 0;
    for (let i = 0; i < n; i++) {
      const p = i < this.n ? this.all[i] : this.temps[i - this.n], s = p.size, x = p.x - cx, y = p.y - cy, z = p.z - cz, dep = x * fx + y * fy + z * fz; p.depth = dep; p.push = p.thin = 1;
      if (p.slim > 0) { const a = p.ax * rx + p.ay * ry + p.az * rz, b = p.ax * ux + p.ay * uy + p.az * uz; p.rot = Math.atan2(b, a); p.wide = Math.max(p.slim, Math.sqrt(a * a + b * b)); p.aspect = p.slim / p.wide; }
      if (p.look < 5 && p.opac > 0 && (p.sun < 0 || (i + this.tick) % 3 === 0)) {
        const Y = p.y + (p.look ? s * 0.45 : 0), first = p.sun < 0, sun = this.ground.sun(p.x, Y + s * 0.3, p.z) * this.shade(p, Y, L.x, L.y, L.z), sky = 0.35 + 0.65 * this.shade(p, Y, 0, 1, 0); let q = 0, gx = 0, gy = 0, gz = 0;
        for (let j = 0, k = 0; j < this.nb; j++, k += 5) { const X = F[k] - p.x, Yy = F[k + 1] - Y, Z = F[k + 2] - p.z, r2 = X * X + Yy * Yy + Z * Z; if (r2 < s * s * 0.02) continue; const w = F[k + 3] / (r2 + F[k + 4] + s * s * 0.3), l = Math.sqrt(r2 + s * s * 0.3); q += w; gx += (X / l) * w; gy += (Yy / l) * w; gz += (Z / l) * w; }
        const k = first ? 1 : 0.35; p.sun = first ? sun : p.sun + (sun - p.sun) * k; p.sky += (sky - p.sky) * k; p.fire += (q - p.fire) * k; const d = 1 / (q + 1e-4); p.fx += (gx * d - p.fx) * k; p.fy += (gy * d - p.fy) * k; p.fz += (gz * d - p.fz) * k;
      }
      if (p.opac < 0.003 || dep < s * 0.12 || dep < 1) continue; const ext = s * 1.9;
      if (Math.abs(x * rx + y * ry + z * rz) > dep * tw + ext * 1.3 || Math.abs(x * ux + y * uy + z * uz) > dep * th + ext * 1.8 || (s * s) / (dep * dep * th * tw) < 6e-7) continue;
      if (p.look < 5) {
        if (S.gain > 0) { p.thin = this.between(p, cx, cy, cz); if (p.glow > 0.12 && p.thin < 1) p.thin = Math.max(0, (p.thin - 0.36) / 0.64); } // smoke may stay as a veil; flames between the lens and the wreck go altogether, rags of them are worse than none
        // The one thing a player must never lose is himself. What rolls round the wreck, or between it and the lens, keeps its place and size in the picture but is drawn BEHIND the wreck: a dark ship before its own fire instead of a fire with a ship somewhere in it.
        if (hero > 0 && s > (p.mine ? 2.2 : 0.5) && dep < sd + BEHIND) {
          const q = sd / dep, X = x * q - sx, Y = (y + (p.look ? s * 0.4 : 0)) * q - sy, Z = z * q - sz, r = s * q, over = 1 - ramp01((Math.sqrt(X * X + Y * Y + Z * Z) - r * 0.85) / (r * 0.4 + 7)), w = hero * over * ramp01((dep / sd - 0.28) / 0.3) * Math.min(1, p.mine ? (s - 2.2) / 1.6 : (s - 0.5) / 0.8);
          if (w > 0) { p.push = 1 + ((sd + BEHIND) / dep - 1) * w; p.thin += (1 - p.thin) * w * Math.min(1, p.glow * 2.5); }
        }
      }
      keys[i] = 65535 - Math.min(65535, Math.sqrt(p.look > 4 ? Math.max(1, dep - s * 0.2) : dep * p.push) * 800); ia[m++] = i;
    }
    for (let pass = 0; pass < 2; pass++) { const src = pass ? ib : ia, dst = pass ? ia : ib, sh = pass * 8; hist.fill(0); for (let i = 0; i < m; i++) hist[(keys[src[i]] >> sh) & 255]++; let sum = 0; for (let i = 0; i < 256; i++) { const t = hist[i]; hist[i] = sum; sum += t; } for (let i = 0; i < m; i++) { const k = src[i]; dst[hist[(keys[k] >> sh) & 255]++] = k; } } // far to near
    // Near to far over a coarse screen: what is behind solid smoke is never drawn, which is what keeps a close-up affordable.
    const veil = this.veil.fill(1); let w = m, drawn = 0;
    for (let j = m - 1; j >= 0; j--) {
      const p = ia[j] < this.n ? this.all[ia[j]] : this.temps[ia[j] - this.n], book = p.look < 5, x = p.x - cx, y = p.y - cy, z = p.z - cz, k = 1 / (Math.max(1, p.depth) * th); let hw = p.size, hh = p.size * p.aspect, lift = 0; if (p.slim > 0) hw = hh = p.size * p.wide;
      if (book) { const B = SHELF[p.look], q = p.at * ROW, sc = (p.size * p.wide) / B.ext; hw = FRAMES[q + 6] * sc; hh = FRAMES[q + 7] * sc * p.aspect; if (p.slim > 0) { const c = Math.abs(Math.cos(p.rot)), n = Math.abs(Math.sin(p.rot)), t = hw; hw = t * c + hh * n; hh = t * n + hh * c; } lift = (FRAMES[q + 5] - (B.floor ? 0 : 0.5)) * sc * p.aspect; }
      const X = (((x * rx + y * ry + z * rz) * k) / cam.aspect * 0.5 + 0.5) * TW, Y = ((x * ux + y * uy + z * uz + lift) * k * 0.5 + 0.5) * TH, hx = ((hw * k) / cam.aspect) * 0.5 * TW, hy = hh * k * 0.5 * TH, x0 = Math.max(0, Math.floor(X - hx)), x1 = Math.min(TW - 1, Math.floor(X + hx)), y0 = Math.max(0, Math.floor(Y - hy)), y1 = Math.min(TH - 1, Math.floor(Y + hy)); let open = x1 < x0 || y1 < y0;
      for (let b = y0; b <= y1 && !open; b++) for (let a = x0; a <= x1; a++) if (veil[a + b * TW] >= 0.04) { open = true; break; }
      if (!open) continue;
      if (book) {
        drawn += (0.85 * Math.max(0, Math.min(TW, X + hx) - Math.max(0, X - hx)) * Math.max(0, Math.min(TH, Y + hy) - Math.max(0, Y - hy))) / (TW * TH);
        const u = Math.max(0, p.age / p.life), solid = p.opac * p.thin * Math.max(0, 1 - p.erode * u * u * 1.4) * (1 - p.soft * 0.6) * Math.min(1, Math.max(0, p.depth / (p.size * 2.2) - 0.35)), t = 1 - 0.96 * solid;
        for (let b = Math.ceil(Y - hy * 0.5), b1 = Math.floor(Y + hy * 0.5) - 1; b <= b1; b++) for (let a = Math.ceil(X - hx * 0.5), a1 = Math.floor(X + hx * 0.5) - 1; a <= a1; a++) if (a >= 0 && b >= 0 && a < TW && b < TH) veil[a + b * TW] *= t;
      }
      ia[--w] = ia[j];
    }
    this.layers = drawn; this.room = Math.min(1, Math.max(0, 1.6 - (1.3 * drawn) / this.limit)); const shown = hero > 0 ? sd * 0.9 : 12, thin = drawn > this.limit * 1.4 ? Math.sqrt((this.limit * 1.4) / drawn) : 1; // beyond the budget even so: everything thins a little instead of popping
    for (let j = w, q = 0; j < m; j++, q += N) {
      const p = ia[j] < this.n ? this.all[ia[j]] : this.temps[ia[j] - this.n], u = Math.max(0, p.age / p.life), book = p.look < 5, roll = !SHELF[p.look]?.floor, dk = 1 - p.dark * u;
      // A large fire is white for its first few frames only, then the eye wants orange, black and structure; and nothing close to the lens may blind it. The glow of a large flash goes out as the lens gets into it: behind a satellite just hit it lay over the whole Earth like fog.
      const near = Math.min(1, Math.max(0, p.depth / (p.size * 1.6) - 0.2)), big = Math.min(1, Math.max(0, p.size / 7 - 0.6)), hot = (1 - big * (1 - (0.42 + 0.58 * Math.exp(-8 * Math.max(0, p.age))))) * (0.4 + 0.6 * near), heart = Math.min(255, Math.floor(p.glow * (p.look === 0 ? 215 : 90) * hot * hot)), left = p.heat * Math.max(0, 1 - p.cool * u) * hot; let size = book ? (p.size * p.wide) / SHELF[p.look].ext : Math.min(p.size, Math.max(1, p.depth) * th * (p.look === 6 ? 1.1 : p.look === 7 ? 0.75 : 1.7));
      if (book && p.depth * p.push > shown) size = Math.min(size, Math.hypot(p.x - cx, p.y - cy, p.z - cz) / ((0.62 + 0.7 * Math.min(1, heart / 32 + left)) * FRAMES[p.at * ROW + 6] * 2.2)); // a fire larger than the picture goes out (VERT, last line): from sixteen metres nothing would be left of a crashbreaker. Behind the wreck it is drawn as large as one can still see it
      out[q] = cx + (p.x - cx) * p.push; out[q + 1] = cy + (p.y - cy) * p.push; out[q + 2] = cz + (p.z - cz) * p.push; out[q + 3] = size * p.push; out[q + 4] = roll ? Math.cos(p.rot) : 1; out[q + 5] = roll ? Math.sin(p.rot) : 0; out[q + 6] = p.aspect; out[q + 7] = p.mirror * (1.06 + p.soft * 0.14);
      out[q + 8] = p.r * dk; out[q + 9] = p.g * dk; out[q + 10] = p.b * dk; out[q + 11] = p.opac * (book ? thin * p.thin : p.size > 16 ? 0.1 + 0.9 * ramp01((p.depth / p.size - 0.2) / 0.6) : 1); out[q + 12] = p.at; out[q + 13] = p.next; out[q + 14] = book ? p.mix : p.age; out[q + 15] = p.look;
      out[q + 16] = p.fire; out[q + 17] = p.hue; out[q + 18] = heart + p.seed * 0.99; out[q + 19] = Math.max(0, p.sun); out[q + 20] = p.fx; out[q + 21] = p.fy; out[q + 22] = p.fz; out[q + 23] = p.sky;
      out[q + 24] = left; out[q + 25] = p.erode * u * u; out[q + 26] = p.soft; out[q + 27] = book ? (p.slim > 0 ? 1.05 : Math.min(5, 1.6 + p.size * 0.035)) : 1;
    }
    m -= w; this.nt = 0; this.geo.instanceCount = m; this.mesh.visible = m > 0; if (m) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, m * N); this.buf.needsUpdate = true; }
  }
}
