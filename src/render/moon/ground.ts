/** The surface: geometry straight from lunarHeight(), a height + shadow map swept once towards the sun, and the regolith shader. */
import * as THREE from 'three';
import type { CraterDef, LunarLayout, Quality } from '../../types.ts';
import { lunarHeight } from '../../sim/moon.ts';
import { HERITAGE_GLSL, lcg, MOON_GLSL, REACH, SCARS, type Shared, shared, smooth, SUN_AZ, sunTan } from './common.ts';
import type { Slices } from './geo.ts';

/** Same function as the simulation, minus the craters that cannot reach this row. */
class Rows {
  private near: CraterDef[] = []; private view: LunarLayout; private z0 = 1; private z1 = 0;
  constructor(private L: LunarLayout) { this.view = { ...L, craters: this.near }; }
  at(x: number, z: number): number {
    if (z < this.z0 || z > this.z1) { this.z0 = z - 30; this.z1 = z + 30; this.near.length = 0; for (const c of this.L.craters) if (Math.abs(c.z - z) < c.r * 1.55 + 30) this.near.push(c); }
    return lunarHeight(this.view, x, z);
  }
}

export interface Ground { near: THREE.Mesh; ahead: THREE.Mesh; behind: THREE.Mesh; far: THREE.Mesh; field: THREE.DataTexture; heightAt(x: number, z: number): number; /** Something round of radius R stands here: darken the ground at its foot (dark side only, before the first upload). */ seat(x: number, z: number, R: number): void; aim(eyeZ: number, lod: number): void }

const FRAG = /* glsl */ `${MOON_GLSL}${HERITAGE_GLSL}
uniform vec4 uScar[${SCARS}]; uniform float uScarOn[${SCARS}]; 
varying vec3 vP; varying vec4 vN; float sq(float x) { return x * x; } // pow() of something negative is anybody's guess
/** Commercial and residential zoning, as grown rather than drawn: cell walls carry light. */
vec3 streets(vec2 p, float px, float vis) {
  vec3 c = vec3(0.0); vec4 a = texture2D(uCells, p / 430.0); float w = 0.010 + px * 0.0016;
  // lamps strung along both kerbs, a glowing gutter between them, and lanes nobody else can see
  vec4 bead = texture2D(uCells, p / 118.0), lane = texture2D(uCells, p / 205.0 + 0.37); float kerb = smoothstep(w * 1.9, w * 0.7, abs(a.r - 0.046) * 1.4), road = smoothstep(0.052, 0.030, a.r), dots = smoothstep(0.10, 0.34, bead.a);
  float run = 0.65 + 0.35 * sin(a.g * 40.0 + uT * 2.4 + (p.x + p.y) * 0.045), alley = smoothstep(0.030 + px * 0.004, 0.008, lane.a) * smoothstep(0.35, 0.60, lane.b) * smoothstep(0.075, 0.12, a.r); vec3 hc = pal(a.g > 0.74 ? 1.0 : 0.0);
  c += hc * (kerb * (0.10 + 1.25 * dots) + road * (0.045 + 0.10 * smoothstep(0.010, 0.003, abs(a.r - 0.010)))) * run + mix(hc, pal(lane.g > 0.6 ? 3.0 : 4.0), 0.45) * alley * 0.30 * (0.3 + 0.7 * dots);
  // everything in town is plugged into the same socket: lines run to the core and the light runs with them
  vec2 q = p - uCore.xz; float rho = length(q), th = atan(q.x, q.y) / 6.2831853 + 0.5, N = 34.0, k = floor(th * N), arc = (fract(th * N) - 0.5) * rho * 6.2831853 / N;
  float r1 = h11(k + 3.0), wob = (texture2D(uCells, vec2(k * 0.13, rho / 900.0)).b - 0.5) * 34.0 * smoothstep(60.0, 260.0, rho), d = abs(arc + wob), reach = 240.0 + 2400.0 * r1 * r1;
  float core = smoothstep(0.55 + px, 0.25, d), halo = exp(-d * 0.42), on = smoothstep(reach, reach * 0.82, rho) * smoothstep(uCore.w * 1.2, uCore.w * 1.7, rho), pulse = fract(rho / 130.0 + uT * (1.1 + r1) + r1 * 7.0); pulse = pow(pulse, 5.0) * 3.4 + 0.42;
  c += mix(pal(2.0), pal(0.0), smoothstep(200.0, 1300.0, rho)) * (core * 1.7 + halo * 0.20) * on * pulse * uCoreOn;
  float ring = abs(rho - 62.0 - 9.0 * step(0.5, fract(th * 12.0))); c += pal(2.0) * (smoothstep(1.0 + px, 0.4, ring) * 1.6 + exp(-ring * 0.3) * 0.14) * step(0.12, fract(th * 24.0)) * uCoreOn;
  return c * vis;
}
void main() {
  vec3 p = vP, V = uEye - p; float dist = length(V); V /= dist; vec3 gN = normalize(vN.xyz); float px = fwidth(p.x) + fwidth(p.z);
  float st = sunTan(p.z); vec3 L = normalize(vec3(uAz.x, st, uAz.y)); vec2 mslope = -gN.xz / max(gN.y, 0.2); float dark = darkSide(p.z), rel = st - dot(mslope, uAz);
  // one crater field at four scales: that is what the real one looks like too
  vec4 a = texture2D(uTile, p.xz / 330.0 + 0.13), b = texture2D(uTile, p.xz / 87.0), c = texture2D(uTile, p.xz / 21.0 + 0.4);
  vec2 s = a.rg * 0.40 + b.rg * 0.50 + c.rg * 0.52; float lit = smoothstep(-0.07, 0.05, rel - a.b * 0.40) * smoothstep(-0.07, 0.05, rel - b.b * 0.50) * smoothstep(-0.09, 0.05, rel - c.b * 0.52), alb = 0.115 * (1.0 + a.a * 0.75 + b.a * 0.7 + c.a * 0.8);
  #ifdef FINE
  if (dist < 260.0) { float w = smoothstep(260.0, 90.0, dist); vec4 e = texture2D(uTile, p.xz / 5.3 + 0.77); s += e.rg * w * 0.55; lit *= mix(1.0, smoothstep(-0.10, 0.06, rel - e.b * 0.55), w); alb *= 1.0 + e.a * 0.8 * w; }
  #endif
  vec4 g1 = texture2D(uCells, p.xz / 1700.0), g2 = texture2D(uCells, p.xz / 9.0); alb *= (0.70 + 0.60 * g1.b) * (0.74 + 0.52 * g2.b); alb *= 1.0 + vN.w * 1.35;
  // what the visitor did to it
  vec3 hot = vec3(0.0);
  for (int i = 0; i < ${SCARS}; i++) { if (uScarOn[i] <= 0.0) continue; vec2 q = p.xz - uScar[i].xy; float R = uScar[i].z, r = length(q) / R, t = uScar[i].w; if (r > 9.0) continue;
    float th = atan(q.y, q.x), n = texture2D(uCells, vec2(th * 0.9 + uScar[i].x * 0.01, 0.31)).b, n2 = texture2D(uCells, vec2(th * 3.2, r * 0.05 + 0.6)).b, grow = smoothstep(0.0, 0.35, t);
    float k = r + (n - 0.5) * 0.35; vec2 dir = q / max(length(q), 0.01); float slope = (k < 1.0 ? 1.15 * k : -1.5 * exp(-(k - 1.0) * 3.4)) * smoothstep(4.0, 1.2, k) * grow; s += dir * slope;
    lit *= mix(1.0, smoothstep(-0.12, 0.12, rel - dot(dir * slope, uAz)), step(k, 3.0)); float rays = smoothstep(0.50, 0.78, n2) * smoothstep(8.0, 1.4, r) * step(0.8, k) + exp(-max(k - 1.0, 0.0) * 2.2) * 0.7 * step(0.7, k);
    alb = mix(alb, k < 1.0 ? 0.05 : 0.25, clamp(rays + smoothstep(1.02, 0.86, k) * 0.9, 0.0, 1.0) * grow);
    // the dust that left all at once arrives all at once: a ring, its shadow running ahead of it, a paler Moon behind
    float rf = 1.0 + 7.2 * (1.0 - exp(-t * 0.75)), rk = r + (n2 - 0.5) * 0.25, fade = exp(-t * 0.55) * step(0.02, t), front = exp(-sq((rk - rf) / (0.14 + 0.05 * rf))), rs = length(q + uAz * R * 0.75) / R, shade = exp(-sq((rs - rf * 0.94) / (0.20 + 0.05 * rf))); alb *= 1.0 + 2.2 * front * fade - 0.42 * smoothstep(rf, rf * 0.75, r) * smoothstep(8.5, 3.0, r) * (0.55 + 0.9 * smoothstep(0.62, 0.35, n2)) * step(1.0, k); lit *= 1.0 - 0.88 * shade * fade * (1.0 - front);
    vec4 cr = texture2D(uCells, q / (R * 3.2) + 0.2); float seam = exp(-min(cr.r, cr.a * 1.6) * 26.0), heat = exp(-t * 0.16) * grow; float pool = smoothstep(0.92, 0.1, k + (cr.b - 0.5) * 0.5);
    vec3 warm = mix(vec3(1.0, 0.30, 0.05), vec3(1.0, 0.74, 0.40), clamp(heat * 1.6 - 0.5 + (1.0 - k), 0.0, 1.0)); warm = mix(warm, pal(2.0) * 1.2, darkSide(uScar[i].y) * 0.35);
    hot += warm * heat * uScarOn[i] * (pool * (0.5 + 3.4 * seam) * (1.4 + 5.0 * exp(-t * 1.4)) + seam * smoothstep(2.6, 0.9, k) * 1.6 + 0.25 * exp(-max(k - 0.9, 0.0) * 3.0)); }
  vec3 N = normalize(gN - vec3(s.x, 0.0, s.y) * gN.y); float mu0 = dot(N, L), mu = max(dot(N, V), 0.03), g = acos(clamp(dot(L, V), -1.0, 1.0));
  vec3 col = vec3(0.0); vec3 tint = mix(vec3(0.985, 1.0, 1.025), vec3(1.035, 1.0, 0.945), clamp(g1.b * 1.3 - 0.1 + vN.w * 0.2, 0.0, 1.0));
  if (dark < 1.0) {
    vec2 F = fieldAt(p.xz); float in1 = inField(p.xz), vis = mix(smoothstep(-0.05, 0.05, rel), smoothstep(-0.55, 0.12, F.r - F.g), in1) * lit * smoothstep(-0.02, 0.05, mu0);
    if (vis > 0.0) vis *= shipShadow(p, L) * heritageShadow(p, 0.05);
    // dark, porous and strongly back-scattering: no limb darkening, and a flare of its own where it is seen straight down the light
    float ph = 0.62 + 0.85 * exp(-g * 1.15) + 1.1 * exp(-g * 17.0), ls = max(mu0, 0.0) / (max(mu0, 0.0) + mu) * 0.62 + max(mu0, 0.0) * 0.62;
    col = alb * tint * (SUN * ls * ph * vis * 0.62 + SUN * 0.018 * (0.5 + 0.5 * N.y) * smoothstep(-0.02, 0.10, st) + EARTHSHINE * 0.030 * max(dot(N, uEarth) * 0.7 + 0.3, 0.0));
  }
  if (dark > 0.0) { // fused to black glass where they have been driving on it for a million years
    vec3 glow = cityGlow(p.xz, 0.0), wide = cityGlow(p.xz, 3.0); float up = exp(-max(p.y - 30.0, 0.0) / 130.0), pave = dark * smoothstep(0.30, 0.52, g1.b + 0.28 * smoothstep(0.05, 0.35, dot(wide, vec3(0.4)))) * smoothstep(420.0, 250.0, abs(p.x));
    vec3 nn = normalize(mix(N, gN, pave * 0.86)), H = reflect(-V, nn); float fr = 0.045 + 0.955 * pow(1.0 - clamp(dot(nn, V), 0.0, 1.0), 5.0);
    vec3 dif = (glow * 1.75 + wide * 0.75) * up * (0.55 + 0.45 * nn.y) + EARTHSHINE * 0.085 * max(dot(nn, uEarth) * 0.6 + 0.4, 0.0);
    float ao = clamp((fieldAt(p.xz).g + 200.0) * 0.01, 0.0, 1.0); dif *= 1.0 - 0.88 * ao; vec3 c2 = alb * mix(1.65, 0.55, pave) * dif;
    vec2 h = normalize(H.xz + 1e-4); vec3 mir = cityGlow(p.xz + h * 26.0, 1.0) * 0.8 + cityGlow(p.xz + h * 74.0, 2.0) * 0.9 + cityGlow(p.xz + h * 170.0, 3.0) * 0.9; c2 += mir * fr * pave * 0.75 * (1.0 - 0.7 * ao);
    float alive = 1.0; if (uWave.x >= 0.0) { float w = uWave.x - length(p.xz - uCore.xz) / 700.0; alive = w > 0.0 ? 0.0 : 1.0 + 2.5 * exp(w * 5.0) + 0.8 * step(0.5, h11(floor(uT * 24.0))); }
    c2 += streets(p.xz, px, smoothstep(0.84, 0.975, gN.y) * smoothstep(560.0, 330.0, abs(p.x)) * dark) * uWave.z * awake(p.z) * (0.45 + 0.55 * pave) * (1.0 - ao) * alive;
    // the ground gives way behind the front, and it is lit from inside
    if (uWave.x >= 0.0) { float rho = length(p.xz - uCore.xz), fr2 = uWave.x * 700.0 - rho; if (fr2 > 0.0) { vec4 k1 = texture2D(uCells, p.xz / 260.0 + 0.3), k2 = texture2D(uCells, p.xz / 95.0 + 0.6); float w = 0.012 + 0.03 * exp(-rho / 700.0) + px * 0.002, crack = smoothstep(w, w * 0.25, k1.r) + 0.55 * smoothstep(w * 1.3, w * 0.3, k2.r) * smoothstep(0.35, 0.6, k1.b), near = exp(-rho / 1500.0);
      float hotk = (0.55 + 0.45 * sin(uT * 9.0 + k1.g * 30.0)) * (0.7 + 1.5 * uWave.y); c2 *= 1.0 - 0.5 * crack; c2 += (mix(pal(2.0), vec3(1.0, 0.92, 1.0), 0.45) * crack * 7.5 + pal(2.0) * exp(-k1.r * 14.0) * 0.55) * near * hotk * smoothstep(0.0, 160.0, fr2); } }
    col = mix(col, c2, dark) ;
  }
  col += alb * 2.4 * lamps(p, N) + hot;
  gl_FragColor = vec4(col, 1.0);
}`;
const VERT = /* glsl */ `attribute vec4 aN; varying vec3 vP; varying vec4 vN; void main() { vP = position; vN = aN; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export function groundMaterial(S: Shared, q: Quality): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: shared(S), vertexShader: VERT, fragmentShader: FRAG, defines: q.tier === 'low' ? {} : { FINE: 1 }, toneMapped: false });
}

/** Builds in slices (yield = a good moment to breathe). */
export function* buildGround(L: LunarLayout, q: Quality, S: Shared, mat: THREE.Material, out: { ground?: Ground }): Slices {
  const low = q.tier === 'low', step = low ? 9 : q.tier === 'medium' ? 6 : 5, K = 3, z1 = REACH.SOUTH, z0 = REACH.NORTH(L), rows = new Rows(L), r = lcg(77);
  // columns: even where the ship can go, stretching up the walls
  const half: number[] = []; for (let x = 0; x <= 315; x += step) half.push(x); for (let x = half[half.length - 1], d = step; x < REACH.X;) { d *= 1.22; x = Math.min(REACH.X, x + d); half.push(x); } while ((2 * (half.length - 1)) % K) half.splice(half.length - 2, 1);
  const X = [...half.slice(1).reverse().map((x) => -x), ...half], nx = X.length, nz = Math.floor((z1 - z0) / step / K) * K + 1, pos = new Float32Array(nx * nz * 3), nor = new Int8Array(nx * nz * 4), sun = SUN_AZ;
  // which craters are young enough to have rays
  const fresh = L.craters.filter((c) => c.r < 125 && r() < 0.62).map((c) => ({ c, a: r() * 50, k: 0.5 + 0.5 * r() }));
  const lane = Float32Array.from({ length: 256 }, () => r()), ray = (t: number) => { const u = ((t % 256) + 256) % 256, i = u | 0, f = u - i, g = f * f * (3 - 2 * f); return lane[i] * (1 - g) + lane[(i + 1) & 255] * g; };
  for (let j = 0; j < nz; j++) {
    const z = z1 - j * step; for (let i = 0; i < nx; i++) { const o = (j * nx + i) * 3; pos[o] = X[i]; pos[o + 1] = rows.at(X[i], z); pos[o + 2] = z; }
    if ((j & 15) === 15) yield;
  }
  for (let j = 0; j < nz; j++) {
    const z = z1 - j * step, jm = Math.max(0, j - 1), jp = Math.min(nz - 1, j + 1);
    for (let i = 0; i < nx; i++) {
      const im = Math.max(0, i - 1), ip = Math.min(nx - 1, i + 1), y = (a: number, b: number) => pos[(b * nx + a) * 3 + 1], sx = (y(ip, j) - y(im, j)) / (X[ip] - X[im]), sz = (y(i, jm) - y(i, jp)) / ((jp - jm) * step), l = 126 / Math.sqrt(1 + sx * sx + sz * sz), o = (j * nx + i) * 4;
      let w = 0; for (const f of fresh) { const dx = X[i] - f.c.x, dz = z - f.c.z, R = f.c.r, d2 = dx * dx + dz * dz; if (d2 > R * R * 30) continue; const d = Math.sqrt(d2) / R, th = Math.atan2(dz, dx) / Math.PI * 128; const n = ray(th * 0.35 + f.a) * 0.55 + ray(th * 1.1 + f.a * 3) * 0.45; w += f.k * (d < 1 ? 0.25 * d * d : (0.35 * Math.exp(-(d - 1) * 2.4) + smooth(0.5, 0.78, n) * 0.62 * smooth(5.4, 1.2, d))); }
      nor[o] = -sx * l; nor[o + 1] = l; nor[o + 2] = -sz * l; nor[o + 3] = Math.min(127, w * 127);
    }
    if ((j & 7) === 7) yield;
  }
  // index blocks are row-contiguous, so any stretch of the valley is one draw range
  const mesh = function* (s: number): Slices<THREE.Mesh> {
    const cx = (nx - 1) / s, cz = (nz - 1) / s, ix = new Uint32Array(cx * cz * 6); let o = 0;
    for (let j = 0; j < cz; j++) { for (let i = 0; i < cx; i++) { const a = j * s * nx + i * s, b = a + s, c = a + s * nx, d = c + s; ix[o++] = a; ix[o++] = b; ix[o++] = c; ix[o++] = b; ix[o++] = d; ix[o++] = c; } if ((j & 255) === 255) yield; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', attrP); g.setAttribute('aN', attrN); g.setIndex(new THREE.BufferAttribute(ix, 1)); const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.userData.row = cx * 6; m.userData.rows = cz; return m;
  };
  const attrP = new THREE.BufferAttribute(pos, 3), attrN = new THREE.BufferAttribute(nor, 4, true), near = yield* mesh(1); yield;
  const ahead = yield* mesh(K), bg = new THREE.BufferGeometry(), behind = new THREE.Mesh(bg, mat); bg.setAttribute('position', attrP); bg.setAttribute('aN', attrN); bg.setIndex(ahead.geometry.index); behind.frustumCulled = false; behind.matrixAutoUpdate = false; behind.userData = ahead.userData; yield;

  // height and shadow ceiling: one sweep from the sun outwards, each column inheriting from the one before
  const T = low ? 5 : 2.5, fw = Math.round((2 * REACH.X) / T) + 1, fh = Math.floor((z1 - z0) / T) + 1, H = new Float32Array(fw * fh);
  for (let j = 0; j < fh; j++) { const z = z0 + j * T; for (let i = 0; i < fw; i++) H[j * fw + i] = rows.at(-REACH.X + i * T, z); if ((j & 15) === 15) yield; }
  const C = H.slice(); yield;
  for (const k of L.rocks) { // boulders and spires stand in the light like anything else
    const R = k.r * 1.05, i0 = Math.max(0, Math.floor((k.x - R + REACH.X) / T)), i1 = Math.min(fw - 1, Math.ceil((k.x + R + REACH.X) / T)), j0 = Math.max(0, Math.floor((k.z - R - z0) / T)), j1 = Math.min(fh - 1, Math.ceil((k.z + R - z0) / T)), base = rows.at(k.x, k.z);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(-REACH.X + i * T - k.x, z0 + j * T - k.z) / R; if (d < 1) C[j * fw + i] = Math.max(C[j * fw + i], base + (k.type === 'spire' ? k.h * (1 - d) : k.h * 0.92 * Math.sqrt(1 - d * d))); } if ((k.id & 7) === 7) yield;
  }
  yield;
  const data = new Uint16Array(fw * fh * 2), half16 = THREE.DataUtils.toHalfFloat, sh = new Float32Array(fw * fh).fill(-1e4), dz = sun.y / sun.x, ds = T / sun.x, drop = Float32Array.from({ length: fh }, (_, j) => ds * sunTan(z0 + j * T, L.terminatorZ)); yield;
  for (let i = fw - 2; i >= 0; i--) {
    for (let j = 0; j < fh; j++) { const q = j + dz, a = Math.min(fh - 1, q | 0), b = Math.min(fh - 1, a + 1), f = q - (q | 0), ia = a * fw + i + 1, ib = b * fw + i + 1; sh[j * fw + i] = Math.max(Math.max(C[ia], sh[ia]) * (1 - f) + Math.max(C[ib], sh[ib]) * f, -1e4) - drop[j]; }
    if ((i & 3) === 3) yield;
  }
  for (let k = 0; k < fw * fh; k++) { data[k * 2] = half16(H[k]); data[k * 2 + 1] = half16(Math.max(-500, Math.min(2000, sh[k]))); if ((k & 0x3fff) === 0x3fff) yield; }
  const town = Math.max(0, Math.min(fh, Math.floor((L.terminatorZ - 560 - z0) / T))), none = half16(-200); for (let k = 0; k < town * fw; k++) { data[k * 2 + 1] = none; if ((k & 0x3ffff) === 0x3ffff) yield; } yield;
  const seat = (x: number, z: number, R: number) => { const reach = R * 1.5 + 9, i0 = Math.max(0, Math.floor((x - reach + REACH.X) / T)), i1 = Math.min(fw - 1, Math.ceil((x + reach + REACH.X) / T)), j0 = Math.max(0, Math.floor((z - reach - z0) / T)), j1 = Math.min(town - 1, Math.ceil((z + reach - z0) / T));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(-REACH.X + i * T - x, z0 + j * T - z), a = 1 - smooth(R * 0.85, reach, d); if (a <= 0) continue; const o = (j * fw + i) * 2 + 1, v = Math.max(THREE.DataUtils.fromHalfFloat(data[o]), -200 + 100 * a); data[o] = half16(v); } };
  const field = new THREE.DataTexture(data, fw, fh, THREE.RGFormat, THREE.HalfFloatType); field.minFilter = field.magFilter = THREE.LinearFilter; field.wrapS = field.wrapT = THREE.ClampToEdgeWrapping; field.unpackAlignment = 4; field.needsUpdate = true;
  S.uField.value = field; S.uFieldBox.value.set(-REACH.X - T / 2, z0 - T / 2, 1 / (fw * T), 1 / (fh * T)); yield;

  // the rest of the Moon: old, rounded massifs, nothing the ship can reach
  const domes = Array.from({ length: 46 }, () => { const a = r() * Math.PI * 2, d = 2600 + 9000 * r(), x = Math.sin(a) * d, z = -2600 + Math.cos(a) * d * 1.15; return { x: Math.abs(x) < 2300 && z > z0 - 2600 && z < z1 + 2200 ? Math.sign(x || 1) * (2300 + 2500 * r()) : x, z, R: 900 + 1900 * r(), h: 180 + 620 * r() * r() }; });
  const massif = (x: number, z: number) => { let h = 0; for (const d of domes) { const q = ((x - d.x) ** 2 + (z - d.z) ** 2) / (d.R * d.R); if (q < 1) h = Math.max(h, d.h * (1 - q) * (1 - q)) + 0.35 * Math.min(h, d.h * (1 - q) * (1 - q)); } return h + 14 * Math.sin(x * 0.0031 + z * 0.0017) + 9 * Math.sin(z * 0.0052 - x * 0.002); };
  const rest = (x: number, z: number) => { const zz = Math.min(z1, Math.max(z0, z)), xx = Math.min(1500, Math.max(-1500, x)), away = smooth(620, 1700, Math.max(Math.abs(x), z - z1 + 620, (z0 - z) * 0.8 + 620)), rim = rows.at(xx, zz), past = z0 - z, crest = smooth(1900, 320, past) * Math.min(Math.max(0, past) * 1.05, Math.max(9, 54 + 30 * Math.sin(x * 0.0091 + 1.3) + 17 * Math.sin(x * 0.023) + 11 * Math.sin(x * 0.049 + 0.6))); return rim * (1 - 0.86 * away * (z < z0 ? 1 : 0.55)) + crest * smooth(2300, 500, Math.abs(x)) + massif(x, z) * away; };
  const F: number[] = [], GX = [-15000, -11500, -8800, -6800, -5300, -4200, -3400, -2800, -2300, -1900, -1580, -1320, -1120, -960, -830, -740, -640, ...Array.from({ length: 25 }, (_, i) => i * 50 - 600), 640, 740, 830, 960, 1120, 1320, 1580, 1900, 2300, 2800, 3400, 4200, 5300, 6800, 8800, 11500, 15000];
  const GZ: number[] = []; for (let d = 9000, z = z1 + 9000; z > z1 + 1; d *= 0.7) { GZ.push(z); z = z1 + (z - z1) * 0.72; if (z - z1 < 60) break; } GZ.push(z1, z1 - 90); for (let z = z1 - 220; z > z0 + 130; z -= 130) GZ.push(z); GZ.push(z0 + 90, z0, z0 - 22, z0 - 46); for (let d = 70; d < 14000; d *= 1.38) GZ.push(z0 - d);
  const fn = new Int8Array(GX.length * GZ.length * 4), fi: number[] = []; let o = 0;
  for (const z of GZ) { for (const x of GX) { const inside = Math.abs(x) <= 640 && z >= z0 && z <= z1, e = 40; F.push(x, rest(x, z) - (inside ? 1.2 : 0), z); const sx = (rest(x + e, z) - rest(x - e, z)) / (2 * e), sz = (rest(x, z + e) - rest(x, z - e)) / (2 * e), l = 126 / Math.sqrt(1 + sx * sx + sz * sz); fn[o++] = -sx * l; fn[o++] = l; fn[o++] = -sz * l; fn[o++] = 0; } yield; }
  for (let j = 0; j < GZ.length - 1; j++) for (let i = 0; i < GX.length - 1; i++) { if (GX[i] >= -600 && GX[i + 1] <= 600 && GZ[j] <= z1 - 90 && GZ[j + 1] >= z0 + 90) continue; const a = j * GX.length + i, c = a + GX.length; fi.push(a, a + 1, c, a + 1, c + 1, c); }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(F), 3)); fg.setAttribute('aN', new THREE.BufferAttribute(fn, 4, true)); fg.setIndex(fi); const far = new THREE.Mesh(fg, mat); far.frustumCulled = false; far.matrixAutoUpdate = false;

  const heightAt = (x: number, z: number) => rows.at(x, z), blocks = (nz - 1) / K;
  const aim = (eyeZ: number, lod: number) => {
    const b = (z: number) => THREE.MathUtils.clamp(Math.round((z1 - z) / step / K), 0, blocks), lo = b(eyeZ + 240 * lod), hi = b(eyeZ - 900 * lod), rn = near.userData.row, rf = ahead.userData.row;
    near.geometry.setDrawRange(lo * K * rn, (hi - lo) * K * rn); ahead.geometry.setDrawRange(Math.max(0, hi - 1) * rf, (blocks - Math.max(0, hi - 1)) * rf); behind.geometry.setDrawRange(0, Math.min(blocks, lo + 1) * rf); behind.visible = lo > 0; near.visible = hi > lo; ahead.visible = hi < blocks;
  };
  out.ground = { near, ahead, behind, far, field, heightAt, seat, aim };
}
