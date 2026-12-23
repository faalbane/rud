/** The woods in the west: one large, shaggy, private person, the trees he lives among, and the camp of the people who would like a clearer photograph. */
import * as THREE from 'three';
import { SIM_DT } from '../../config.ts';
import { groundHeight } from '../../sim/ground.ts';
import type { CityLayout } from '../../types.ts';
import type { FrameCtx } from '../module.ts';
import { type Geo, type P3, S, lcg, smooth } from './oddGeo.ts';
import { K, type Sprites } from './oddGlow.ts';
import { type Prints, uvOf } from './oddPrint.ts';
import type { Rig } from './oddRig.ts';

const TAU = Math.PI * 2, HIP = 1.44, THIGH = 0.76, SHIN = 0.70, UP = 0.70, STRIDE = 2.7;
type Tree = [x: number, z: number, h: number];

/** Trees around the spot, leaving him, the camp and its view of him alone. */
export function plant(layout: CityLayout, n: number): Tree[] {
  const b = layout.biped, rnd = lcg(4711), fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), out: Tree[] = []; for (let i = 0; i < 400 && out.length < n; i++) {
    const a = rnd() * TAU, r = 5.5 + 44 * rnd() ** 0.8, x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r, f = (x - b.x) * fx + (z - b.z) * fz, s = Math.abs((x - b.x) * fz - (z - b.z) * fx); if (f > -2 && f < 30 && s < 6.5 + f * 0.12) continue; if (out.some((t) => Math.hypot(t[0] - x, t[1] - z) < 4.6)) continue; out.push([x, z, 10 + 11 * rnd()]);
  } return out;
}
export function conifers(g: Geo, trees: readonly Tree[]): void {
  const rnd = lcg(99), full = Math.max(0.74, g.detail), n0 = (k: number) => Math.max(3, Math.round(k * full)); for (const [x, z, H] of trees) {
    const y0 = groundHeight(x, z), lean = (rnd() - 0.5) * 0.06, R = H * (0.20 + 0.06 * rnd()), levels = n0(H * 1.25), bald = 0.12 + 0.10 * rnd(), tint = 0.8 + 0.4 * rnd(); g.push(x, y0 - 0.3, z, rnd() * TAU, lean, lean);
    g.as(0.052, 0.040, 0.034, 0.95).lathe([[H * 0.022 + 0.10, 0], [H * 0.017 + 0.03, 0.7], [H * 0.010, H * 0.5], [0.02, H * 0.97]], 8);
    for (let k = 0; k <= levels; k++) { const t = k / levels, Y = H * (bald + (0.985 - bald) * t), gap = H * (0.985 - bald) / levels, n = n0(7 - 3 * t), L0 = R * (1 - t) ** 0.82 + 0.28; for (let i = 0; i < n; i++) {
      const L = L0 * (0.75 + 0.45 * rnd()), a = (i / n) * TAU + k * 2.4 + rnd() * 0.5, droop = 0.10 + 0.34 * (1 - t) + 0.14 * rnd(), rise = 0.55 * t + (rnd() - 0.5) * 0.2, y = Math.min(H * 0.985, Y + (rnd() - 0.5) * gap * 1.5), roll = (rnd() - 0.5) * 0.5; g.ao = 1; g.as(0.030 * tint, 0.056 * tint, 0.030, 0.8, 0, S.needle, Math.min(1, L / 8)); const px = Math.cos(a), pz = Math.sin(a), W = L * 0.36 * 1.1 + 0.05;
      g.sheet(2, 2, (u, v, o) => { const s = (v * 2 - 1) * W, d = u * L, q = y + d * rise - d * d * droop / L + 0.10 * d * u * u - Math.abs(s) * 0.34 + s * roll; o[0] = px * d - pz * s; o[1] = q; o[2] = pz * d + px * s; }, { uv: (u, v) => [u * L, (v * 2 - 1) * W], normal: (u, v, o) => { o[0] = px * 0.75 - pz * (v - 0.5) * 0.7; o[1] = 0.72; o[2] = pz * 0.75 + px * (v - 0.5) * 0.7; } });
    } }
    g.ao = 1; g.pop();
  }
}

/** Stations of a limb or trunk: height, half width, half depth, centre x, centre z. */
type Station = [y: number, rx: number, rz: number, cx?: number, cz?: number];
interface Coat { long: number; each: number; from?: number; to?: number; bare?: (u: number, y: number) => boolean; lift?: number }
const HAIR: P3 = [0.112, 0.070, 0.046], SKIN: P3 = [0.040, 0.029, 0.026];

function limb(g: Geo, st: readonly Station[], coat: Coat | null, rnd: () => number, col: P3 = HAIR, seg = 14): void {
  const n = st.length - 1, at = (v: number, k: number): number => { const f = Math.min(1, Math.max(0, v)) * n, i = Math.min(n - 1, Math.floor(f)), t = f - i, p = (j: number) => st[Math.min(n, Math.max(0, j))][k] ?? 0, a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2); return k === 0 ? b + (c - b) * t : b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); };
  const P = (u: number, v: number, o: P3) => { const a = u * TAU, sx = Math.sin(a), cz = Math.cos(a); o[0] = at(v, 3) + Math.max(0, at(v, 1)) * sx; o[1] = at(v, 0); o[2] = at(v, 4) + Math.max(0, at(v, 2)) * cz; };
  g.as(col[0] * (coat ? 0.5 : 1), col[1] * (coat ? 0.5 : 1), col[2] * (coat ? 0.5 : 1), 0.9).sheet(g.seg(seg, 7), n * (g.detail > 0.6 ? 2 : 1), P, { clamp: true }); if (!coat) return;
  // the coat: locks laid like shingles, each with a mind of its own
  const p: P3 = [0, 0, 0], q: P3 = [0, 0, 0], N = new THREE.Vector3(), D = new THREE.Vector3(), W = new THREE.Vector3(), dv = new THREE.Vector3(), arc = [0]; for (let i = 1; i <= 48; i++) { const a = (i - 1) / 48, b = i / 48; arc.push(arc[i - 1] + Math.hypot(at(b, 0) - at(a, 0), (at(b, 1) + at(b, 2) - at(a, 1) - at(a, 2)) / 2)); } const len = arc[48], rows = Math.max(2, Math.round(len / coat.each / (g.detail > 0.6 ? 1 : 0.62)));
  for (let j = 0; j <= rows; j++) { let q0 = 0; while (q0 < 47 && arc[q0 + 1] < (j / rows) * len) q0++; const v0 = Math.min(1, (q0 + ((j / rows) * len - arc[q0]) / Math.max(1e-6, arc[q0 + 1] - arc[q0])) / 48), r = (Math.abs(at(v0, 1)) + Math.abs(at(v0, 2))) / 2, m = Math.max(3, Math.round((TAU * r) / (coat.each * 1.05) * Math.max(0.6, g.detail))); for (let i = 0; i < m; i++) {
    const u = (i + 0.5 * (j & 1) + (rnd() - 0.5) * 0.8) / m, v = Math.min(1, Math.max(0, v0 + ((rnd() - 0.5) * 0.8) / rows)); P(u, v, p); if ((coat.from !== undefined && p[1] < coat.from) || (coat.to !== undefined && p[1] > coat.to) || coat.bare?.(((u % 1) + 1) % 1, p[1])) continue;
    P(u + 0.01, v, q); W.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]); P(u, Math.min(1, v + 0.02), q); const e: P3 = [0, 0, 0]; P(u, Math.max(0, v - 0.02), e); dv.set(q[0] - e[0], q[1] - e[1], q[2] - e[2]); if (dv.y < 0) { dv.negate(); } N.crossVectors(W, dv).normalize(); if (N.x * (p[0] - at(v, 3)) + N.z * (p[2] - at(v, 4)) < 0) N.negate(); if (!Number.isFinite(N.x) || N.lengthSq() < 0.5) N.set(0, 1, 0);
    D.copy(dv).normalize().negate().addScaledVector(N, (coat.lift ?? 0.34) + 0.30 * rnd()); D.x += (rnd() - 0.5) * 0.5; D.z += (rnd() - 0.5) * 0.5; D.normalize(); const curl = (rnd() - 0.5) * 0.5; W.crossVectors(D, N).normalize().addScaledVector(N, (rnd() - 0.5) * 1.1).normalize(); const L = coat.long * (0.65 + 0.7 * rnd()), w = coat.each * (0.62 + 0.4 * rnd()) / Math.max(0.6, g.detail), k = 0.78 + 0.5 * rnd(), nx = N.x, ny = N.y, nz = N.z, sag = 0.35 * L;
    g.as(col[0] * k, col[1] * k * (0.92 + 0.12 * rnd()), col[2] * k, 0.72, 0, S.fur, rnd()); g.ao = 0.55; g.sheet(1, g.detail > 0.6 ? 2 : 1, (a, b, o) => { const t = b * L, x = (a - 0.5) * w * 2 * (1 - 0.35 * b) + curl * b * b * L; o[0] = p[0] - nx * 0.03 + W.x * x + D.x * t; o[1] = p[1] - ny * 0.03 + W.y * x + D.y * t - b * b * sag * 0.4; o[2] = p[2] - nz * 0.03 + W.z * x + D.z * t; }, { uv: (a, b) => [a, b], normal: (a, b, o) => { o[0] = nx + W.x * (a - 0.5) * 0.9; o[1] = ny + 0.25 * (1 - b); o[2] = nz + W.z * (a - 0.5) * 0.9; } }); g.ao = 1;
  } }
}

const enum B { hips, chest, head, armL, foreL, armR, foreR, thighL, shinL, footL, thighR, shinR, footR, count }

/** Every part is modelled around its own joint; bone() rows hold joint-to-world matrices. Faces -Z, his right is +X. */
function body(g: Geo, bones: readonly number[]): void {
  const rnd = lcg(2024), part = (b: B, f: () => void) => g.on(bones[b], f), E = 0.085;
  part(B.hips, () => limb(g, [[-0.30, 0.10, 0.10], [-0.24, 0.26, 0.22], [-0.05, 0.37, 0.31], [0.14, 0.38, 0.32], [0.34, 0.34, 0.28]], { long: 0.26, each: E }, rnd));
  part(B.chest, () => limb(g, [[-0.12, 0.33, 0.27], [0.10, 0.40, 0.335, 0, -0.03], [0.36, 0.46, 0.36, 0, -0.03], [0.62, 0.56, 0.37], [0.84, 0.60, 0.35, 0, 0.03], [1.00, 0.50, 0.30, 0, 0.03], [1.14, 0.30, 0.24, 0, -0.02], [1.20, 0.08, 0.08, 0, -0.04]], { long: 0.23, each: 0.072 }, rnd, HAIR, 20));
  part(B.head, () => {
    const bare = (u: number, y: number) => { const a = Math.abs(u - 0.5) * TAU; return a < 0.62 && y > 0.02 && y < 0.27; }; limb(g, [[-0.16, 0.19, 0.18, 0, 0.02], [0.02, 0.235, 0.25], [0.18, 0.235, 0.265], [0.34, 0.20, 0.235, 0, 0.02], [0.47, 0.125, 0.16, 0, 0.05], [0.56, 0.03, 0.05, 0, 0.07]], { long: 0.17, each: 0.062, bare, lift: 0.22 }, rnd);
    limb(g, [[-0.10, 0.10, 0.06, 0, -0.20], [0.02, 0.155, 0.10, 0, -0.20]], { long: 0.24, each: 0.055, lift: 0.5, bare: (u) => Math.abs(u - 0.5) > 0.3 }, rnd); // beard
    // the face, in one piece: heavy brow, small eyes far back under it, a broad flat nose, a long upper lip, and a mouth that has said all it is going to say
    const G = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2)), face = (u: number, v: number, o: P3) => {
      const a = (u - 0.5) * 2.0, y = -0.03 + v * 0.36, w = Math.abs(a); let r = 0.232; r += 0.034 * G(y, 0.245, 0.030) * (1 - 0.35 * G(a, 0, 0.12)) * G(a, 0, 0.75); r -= 0.026 * G(w, 0.34, 0.15) * G(y, 0.195, 0.030); // brow, sockets
      r += 0.020 * G(a, 0, 0.13) * G(y, 0.19, 0.05) + 0.044 * G(a, 0, 0.20) * G(y, 0.138, 0.026) + 0.012 * G(w, 0.19, 0.07) * G(y, 0.128, 0.018) - 0.018 * G(w, 0.085, 0.040) * G(y, 0.116, 0.011); // bridge, nose, nostrils
      r += 0.040 * G(a, 0, 0.42) * G(y, 0.055, 0.055) - 0.020 * G(y - 0.018 * w, 0.040, 0.0065) * G(a, 0, 0.36) + 0.010 * G(a, 0, 0.30) * G(y, 0.022, 0.012) + 0.016 * G(w, 0.62, 0.20) * G(y, 0.15, 0.05); // muzzle, mouth, lower lip, cheeks
      r -= 0.004 * Math.sin(y * 190) * G(y, 0.29, 0.03) + 0.006 * G(w - (0.16 - y) * 1.1, 0.24, 0.025) * G(y, 0.09, 0.05); o[0] = Math.sin(a) * r * 0.86; o[1] = y; o[2] = -Math.cos(a) * r * 1.06 - 0.028; };
    g.as(...SKIN, 0.55).sheet(g.seg(44, 14), g.seg(40, 12), face, { flip: true });
    for (const s of [-1, 1]) g.as(0.006, 0.004, 0.003, 0.05).push(s * 0.071, 0.192, -0.232).ball(0.019, 1.15, 0.8, 1, 10).pop();
    limb(g, [[0.235, 0.16, 0.19, 0, -0.06], [0.285, 0.17, 0.205, 0, -0.05]], { long: 0.050, each: 0.034, lift: 1.1, bare: (u) => Math.abs(u - 0.5) > 0.2 }, rnd); // eyebrows
  });
  for (const s of [-1, 1]) {
    part(s < 0 ? B.armL : B.armR, () => limb(g, [[-0.76, 0.115, 0.115], [-0.58, 0.135, 0.135], [-0.30, 0.175, 0.18], [-0.04, 0.205, 0.215], [0.12, 0.16, 0.17], [0.20, 0.05, 0.05]], { long: 0.24, each: 0.075 }, rnd));
    part(s < 0 ? B.foreL : B.foreR, () => {
      limb(g, [[-0.66, 0.075, 0.065], [-0.46, 0.098, 0.09], [-0.20, 0.125, 0.12], [0.02, 0.118, 0.118], [0.08, 0.06, 0.06]], { long: 0.27, each: 0.07 }, rnd);
      limb(g, [[-0.86, 0.035, 0.075], [-0.80, 0.048, 0.092], [-0.70, 0.045, 0.075], [-0.62, 0.05, 0.055]], null, rnd, SKIN, 9); g.as(...SKIN, 0.7); for (let k = 0; k < 4; k++) { const z = -0.062 + k * 0.041, l = 0.19 - 0.03 * Math.abs(k - 1.4); g.tube([[0, -0.83, z], [-s * 0.012, -0.83 - l * 0.55, z * 1.08], [-s * 0.045, -0.83 - l, z * 1.04]], 0.024, 0.015, 5); } g.tube([[-s * 0.01, -0.70, -0.06], [-s * 0.03, -0.78, -0.125], [-s * 0.045, -0.86, -0.135]], 0.025, 0.017, 5);
    });
    part(s < 0 ? B.thighL : B.thighR, () => limb(g, [[-0.80, 0.135, 0.14], [-0.60, 0.155, 0.165], [-0.30, 0.205, 0.215], [0, 0.225, 0.235], [0.16, 0.16, 0.17]], { long: 0.24, each: 0.082 }, rnd));
    part(s < 0 ? B.shinL : B.shinR, () => limb(g, [[-0.74, 0.082, 0.09], [-0.56, 0.095, 0.10], [-0.26, 0.135, 0.145, 0, 0.025], [0.02, 0.135, 0.135], [0.09, 0.07, 0.07]], { long: 0.28, each: 0.075, lift: 0.42 }, rnd));
    part(s < 0 ? B.footL : B.footR, () => { // the famous ones
      g.as(...SKIN, 0.75).sheet(g.seg(10, 6), g.seg(8, 5), (u, v, o) => { const a = u * TAU, z = 0.17 - v * 0.52, w = 0.070 + 0.070 * smooth(0.0, 0.85, v), h = 0.105 - 0.062 * smooth(0.25, 1, v), k = v < 0.06 ? 0.55 : v > 0.98 ? 0.8 : 1; o[0] = Math.sin(a) * w * k + s * 0.02 * v; o[1] = -0.10 + h * k * (1 + Math.cos(a)) * 0.62; o[2] = z; }, { flip: false }); for (let k = 0; k < 5; k++) { const x = -s * 0.105 + s * k * 0.052 + s * 0.02, r = k ? 0.029 - k * 0.002 : 0.042; g.push(x, -0.10 + r, -0.375 + (k ? k * 0.012 : -0.01)).ball(r, 1, 1, 1.5, 7).pop(); }
      limb(g, [[-0.055, 0.085, 0.13, 0, 0.0], [0.03, 0.09, 0.10], [0.10, 0.07, 0.07]], { long: 0.17, each: 0.06, lift: 0.7 }, rnd);
    });
  }
}

/** Tent, tripod (pointing the wrong way), folding chair, lantern, plaster casts, and two signs. */
export function camp(g: Geo, layout: CityLayout, prints: Prints): { x: number; y: number; z: number } {
  const b = layout.biped, f = (d: number, s: number): [number, number] => [b.x - Math.sin(b.yaw) * d + Math.cos(b.yaw) * s, b.z - Math.cos(b.yaw) * d - Math.sin(b.yaw) * s], on = (d: number, s: number, turn: number, k: () => void) => { const [x, z] = f(d, s); g.in(x, groundHeight(x, z), z, b.yaw + turn, 0, 0, k); }, pole = (a: P3, c: P3, r = 0.018) => g.tube([a, c], r, r, 5);
  on(14.5, -3.6, 0.5, () => { // ridge tent, lit from inside
    const L = 1.7, W = 1.25, H = 1.75; g.as(0.42, 0.30, 0.13, 0.95, 0, S.cloth, 0.42); const roof = (s: number) => (u: number, v: number, o: P3) => { const z = (u * 2 - 1) * L, sag = 0.10 * (1 - (z / L) ** 2) * Math.sin(v * Math.PI * 0.5); o[0] = s * (W * (1 - v) + 0.0) - s * 0.10 * Math.sin(v * Math.PI); o[1] = 0.04 + (H - 0.04) * v - sag; o[2] = z; }; for (const s of [-1, 1]) g.sheet(6, 4, roof(s), { flip: s > 0 });
    g.as(0.36, 0.26, 0.12, 0.95, 0, S.cloth, 0.30); g.quad([-W, 0.04, -L], [W, 0.04, -L], [0, H, -L], [0, H, -L]); g.quad([-W, 0.04, L], [-0.25, 0.04, L], [0, H, L], [0, H, L]); g.quad([0.55, 0.04, L + 0.35], [W, 0.04, L], [0, H, L], [0, H, L]); g.as(0.13, 0.10, 0.07, 0.95).quad([-W, 0.03, L], [W, 0.03, L], [W, 0.03, -L], [-W, 0.03, -L]); g.lit(1, 0.62, 0.28, 11).push(0, 0.55, 0.2).ball(0.09, 1, 1.4, 1, 8).pop(); g.lamp(0, 0.6, 0.35, 0.5, 5, 3.0, 1.3);
    g.as(0.10, 0.36, 0.42, 0.9, 0, S.cloth, 0.1).box(0.7, 0.16, 1.9, -0.4, 0.12, -0.4); g.as(0.5, 0.48, 0.42, 0.9); for (const z of [-1, 1]) { pole([0, H, z * L], [0, 0.0, z * (L + 1.5)], 0.007); for (const s of [-1, 1]) pole([s * W * 0.55, H * 0.5, z * L * 0.9], [s * (W + 0.8), 0, z * (L + 0.3)], 0.006); }
  });
  on(9.5, 1.0, 0, () => { // the tripod: it has been filming a fern since spring
    g.as(0.16, 0.16, 0.17, 0.4, 0.6); for (let k = 0; k < 3; k++) { const a = k * TAU / 3 + 0.4; pole([Math.sin(a) * 0.06, 1.32, Math.cos(a) * 0.06], [Math.sin(a) * 0.52, 0, Math.cos(a) * 0.52]); } pole([0, 1.1, 0], [0, 1.5, 0], 0.025);
    g.in(0, 1.6, 0, 0.35, -0.10, 0, () => { g.as(0.030, 0.031, 0.034, 0.45).box(0.17, 0.15, 0.10); g.box(0.09, 0.05, 0.07, 0, 0.095, 0); g.push(0, 0, -0.05, 0, -Math.PI / 2).lathe([[0.052, 0], [0.055, 0.10], [0.07, 0.13], [0.074, 0.36], [0.085, 0.38], [0.085, 0.50], [0.07, 0.50], [0.06, 0.44], [0, 0.43]], 14).pop(); g.lit(1, 0.05, 0.03, 10).box(0.012, 0.012, 0.004, 0.06, 0.05, 0.052); });
  });
  on(9.9, 2.4, 2.9, () => { // folding chair, sagging in the middle
    g.as(0.20, 0.21, 0.22, 0.4, 0.5); for (const s of [-1, 1]) { pole([s * 0.28, 0, -0.26], [s * 0.28, 0.62, 0.22], 0.013); pole([s * 0.28, 0, 0.26], [s * 0.28, 0.46, -0.24], 0.013); pole([s * 0.28, 0.44, 0.2], [s * 0.28, 1.02, 0.36], 0.013); pole([s * 0.28, 0.64, -0.24], [s * 0.28, 0.64, 0.26], 0.018); } g.as(0.10, 0.14, 0.09, 0.9, 0, S.cloth); g.sheet(5, 3, (u, v, o) => { o[0] = (u - 0.5) * 0.56; o[1] = 0.46 - 0.09 * Math.sin(u * Math.PI); o[2] = 0.22 - v * 0.46; }); g.sheet(5, 3, (u, v, o) => { o[0] = (u - 0.5) * 0.56; o[1] = 0.55 + v * 0.44; o[2] = 0.25 + v * 0.11 + 0.05 * Math.sin(u * Math.PI); }, { flip: true });
    g.as(0.55, 0.52, 0.44, 0.6).push(0.42, 0.665, -0.05).lathe([[0.035, 0], [0.038, 0.09], [0.03, 0.09], [0, 0.03]], 9).pop(); });
  on(10.6, -0.7, 0.3, () => { // folding table with three plaster casts and a lantern
    g.as(0.30, 0.22, 0.13, 0.8).box(1.7, 0.04, 0.75, 0, 0.72, 0); g.as(0.2, 0.2, 0.2, 0.5, 0.4); for (const x of [-0.75, 0.75]) for (const s of [-1, 1]) pole([x, 0.7, s * 0.3], [x, 0, -s * 0.3], 0.014); for (let k = 0; k < 3; k++) g.in(-0.55 + k * 0.42, 0.75, 0, 0.1 * (k - 1), 0, 0, () => { g.as(0.72, 0.70, 0.65, 0.9).box(0.34, 0.05, 0.62); g.as(0.42, 0.40, 0.36, 0.95).push(0, 0.027, 0.03).lathe([[0, 0], [0, 0]], 3).pop(); g.sheet(12, 1, (u, v, o) => { const a = u * TAU, t = Math.cos(a); o[0] = Math.sin(a) * (0.085 - 0.03 * t) * v; o[1] = 0.029; o[2] = t * 0.21 * v + 0.03; }, { flip: true }); for (let i = 0; i < 5; i++) g.push(-0.075 + i * 0.037, 0.026, -0.225 + Math.abs(i - 1) * 0.012).ball(i ? 0.017 : 0.026, 1, 0.3, 1.2, 6).pop(); });
    g.in(0.68, 0.74, 0.12, 0, 0, 0, () => { g.as(0.06, 0.12, 0.08, 0.5).lathe([[0.09, 0], [0.09, 0.05], [0.06, 0.07]], 10); g.lathe([[0.075, 0.24], [0.10, 0.25], [0.04, 0.32], [0, 0.33]], 10); g.lit(1, 0.66, 0.30, 26).lathe([[0.05, 0.07], [0.062, 0.15], [0.05, 0.24]], 10); g.lamp(0, 0.16, 0, 0.32, 4.4, 2.7, 1.15); }); });
  on(7.0, 4.6, Math.PI - 0.5, () => { const p = prints.camp[0]; g.as(0.20, 0.14, 0.09, 0.95); for (const x of [-0.62, 0.62]) g.box(0.09, 1.9, 0.09, x, 0.95, -0.06); g.as(1, 1, 1, 0.8, 0, S.print, 0.25).card(1.7, 1.7 / p[4], uvOf(p), 0, 1.42, 0); g.as(0.22, 0.16, 0.10, 0.9).quad([0.85, 0.91, -0.02], [-0.85, 0.91, -0.02], [-0.85, 1.93, -0.02], [0.85, 1.93, -0.02]); });
  on(4.2, -3.0, Math.PI + 0.35, () => { const p = prints.camp[1]; g.as(0.20, 0.14, 0.09, 0.95).box(0.08, 1.35, 0.08, 0, 0.6, -0.05); g.as(1, 1, 1, 0.8, 0, S.print, 0.25).card(1.15, 1.15 / p[4], uvOf(p), 0, 1.1, 0); g.as(0.22, 0.16, 0.10, 0.9).quad([0.575, 0.88, -0.02], [-0.575, 0.88, -0.02], [-0.575, 1.32, -0.02], [0.575, 1.32, -0.02]); });
  // ferns, stones, a log: somewhere to put a foot down
  const rnd = lcg(77); for (let i = 0; i < g.seg(46, 16); i++) { const d = -9 + 30 * rnd(), s = (rnd() - 0.5) * 26; if (Math.hypot(d, s) < 1.8 || (d > 6 && d < 18 && Math.abs(s) < 5.5)) continue; on(d, s, rnd() * TAU, () => { const h = 0.45 + 0.55 * rnd(), n = g.seg(8, 5), t = 0.8 + 0.5 * rnd(); if (i % 5 === 4) { g.as(0.10 * t, 0.095 * t, 0.085 * t, 0.95).push(0, h * 0.12, 0).sheet(8, 5, (u, v, o) => { const a = u * TAU, p = (v - 0.5) * Math.PI, q = 1 + 0.2 * Math.sin(a * 3 + i) * Math.cos(p * 2 + i); o[0] = Math.sin(a) * Math.cos(p) * h * q; o[1] = Math.sin(p) * h * 0.6 * q; o[2] = Math.cos(a) * Math.cos(p) * h * 0.8 * q; }).pop(); return; }
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU + rnd() * 0.5, L = h * (1.1 + 0.6 * rnd()), px = Math.cos(a), pz = Math.sin(a), W = L * 0.36 + 0.05; g.as(0.040 * t, 0.075 * t, 0.026, 0.8, 0, S.needle, L / 8).sheet(4, 1, (u, v, o) => { const s2 = (v * 2 - 1) * W, d2 = u * L * 0.85; o[0] = px * d2 - pz * s2; o[1] = L * (0.95 * u - 0.75 * u * u); o[2] = pz * d2 + px * s2; }, { uv: (u, v) => [u * L, (v * 2 - 1) * W], normal: (u, _v, o) => { o[0] = px * 0.5; o[1] = 0.9 - 0.3 * u; o[2] = pz * 0.5; } }); } }); }
  on(3.4, 3.3, 0.9, () => { g.as(0.075, 0.055, 0.042, 0.95).tube([[-1.9, 0.20, 0], [0, 0.24, 0.1], [1.8, 0.18, 0]], 0.25, 0.20, 10); g.as(0.26, 0.19, 0.12, 0.9); for (const e of [-1, 1]) g.push(e * (e < 0 ? 1.9 : 1.8), e < 0 ? 0.20 : 0.18, 0, 0, 0, -e * Math.PI / 2).disc(e < 0 ? 0.25 : 0.2, 0, 10).pop(); });
  const [x, z] = f(10.6, -0.2); return { x, y: groundHeight(x, z), z };
}

const wrap = (a: number) => a - TAU * Math.round(a / TAU), mix = (a: number, b: number, t: number) => a + (b - a) * t, hump = (a: number, b: number, c: number, d: number, t: number) => smooth(a, b, t) * (1 - smooth(c, d, t));

/** Everything he does is a function of the time since somebody landed next to him, so a replay shows the same performance. */
export class Biped {
  private bones: number[] = []; private M = Array.from({ length: B.count }, () => new THREE.Matrix4()); private walkYaw: number; private eventYaw = NaN; private from = new THREE.Vector3(); readonly at = new THREE.Vector3(); private t4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private one = new THREE.Vector3(1, 1, 1); private v = new THREE.Vector3(); private a = new THREE.Vector3(); private x = new THREE.Vector3(); private y = new THREE.Vector3(); private z = new THREE.Vector3(); private hip = new THREE.Vector3(); private foot = new THREE.Vector3(); private look = 0; private nod = 0; private gone = false; private scale: number;
  constructor(g: Geo, private rig: Rig, private layout: CityLayout, private trees: readonly Tree[]) { for (let i = 0; i < B.count; i++) this.bones.push(rig.bone()); body(g, this.bones); const b = layout.biped; this.from.set(b.x, b.y, b.z); this.walkYaw = b.yaw; this.scale = 1.12; }
  /** The way he would like to go, unless a tree or the camp stands in it. */
  leave(yaw: number): void {
    this.eventYaw = yaw; const b = this.layout.biped; let best = Infinity; for (const o of [0, 0.12, -0.12, 0.25, -0.25, 0.4, -0.4, 0.55, -0.55]) { const y = yaw + o, dx = -Math.sin(y), dz = -Math.cos(y); let bad = Math.abs(o) * 1.4; for (const [x, z] of this.trees) { const f = (x - b.x) * dx + (z - b.z) * dz, s = Math.abs((x - b.x) * dz - (z - b.z) * dx); if (f > 0 && f < 46 && s < 1.9) bad += (2.4 - s) * 2; } { const c = wrap(y - b.yaw); if (Math.abs(c) < 0.42) bad += (0.42 - Math.abs(c)) * 14; } if (bad < best) { best = bad; this.walkYaw = y; } }
  }
  reset(): void { this.eventYaw = NaN; this.walkYaw = this.layout.biped.yaw; this.look = this.nod = 0; this.gone = false; }

  private joint(b: B, parent: THREE.Matrix4, x: number, y: number, z: number, pitch: number, yaw: number, roll: number): THREE.Matrix4 { return this.M[b].multiplyMatrices(parent, this.t4.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(pitch, yaw, roll)), this.one.set(1, 1, 1))); }
  /** A bone from A down to C; its back is this.z turned round. */
  private bar(b: B, A: THREE.Vector3, C: THREE.Vector3, k: number): void { const z = this.z, y = this.y.subVectors(A, C).normalize(), x = this.x.set(y.z * z.y - y.y * z.z, y.x * z.z - y.z * z.x, y.y * z.x - y.x * z.y).normalize(); this.M[b].makeBasis(x, y, this.v.crossVectors(x, y)).scale(this.one.set(k, k, k)).setPosition(A); }
  /** Thigh and shin from hip to ankle, knee to the front. */
  private leg(s: number, yaw: number, ankle: THREE.Vector3, pitch: number, splay: number): void {
    const k = this.scale, l1 = THIGH * k, l2 = SHIN * k, H = this.hip.set(s * 0.19, -0.04, 0).applyMatrix4(this.M[B.hips]), d = this.a.subVectors(ankle, H); let D = d.length(); d.divideScalar(D); D = Math.min(D, l1 + l2 - 0.012 * k); const y = yaw - s * splay, fx = -Math.sin(y), fz = -Math.cos(y), a = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), dot = fx * d.x + fz * d.z, z = this.z.set(fx - d.x * dot, -d.y * dot, fz - d.z * dot).normalize(), knee = this.foot.set(H.x + d.x * a + z.x * h, H.y + d.y * a + z.y * h, H.z + d.z * a + z.z * h);
this.bar(s < 0 ? B.thighL : B.thighR, H, knee, k); this.y.copy(H).addScaledVector(d, D); const end = this.hip.copy(this.y); this.bar(s < 0 ? B.shinL : B.shinR, knee, end, k); this.M[s < 0 ? B.footL : B.footR].compose(end, this.q.setFromEuler(this.e.set(pitch, y, 0)), this.one.set(k, k, k));
  }
  update(f: FrameCtx): void {
    if (this.gone && f.sim.bipedAt >= 0) return; const b = this.layout.biped, at = f.sim.bipedAt ?? -1, T = at < 0 ? -1 : Math.max(0, (f.sim.step - at - 1 + f.alpha) * SIM_DT), t = f.time, k = this.scale, S0 = 0.25; if (T >= 0 && Number.isNaN(this.eventYaw)) this.leave(b.yaw + 2.2);
    // where along his way he is: 2.3 s of feelings first, then 2.1 m/s
    const u = Math.max(0, T - 2.3), speed = 2.1, D = u < 1 ? speed * u * u * 0.5 : speed * (u - 0.5), turn = wrap(this.walkYaw - b.yaw), yaw = b.yaw + turn * smooth(1.25, 2.6, T), dx = -Math.sin(this.walkYaw), dz = -Math.cos(this.walkYaw), walk = smooth(0, 0.9, u), px = b.x + dx * D, pz = b.z + dz * D;
    if (D > 170) { this.gone = true; this.t4.makeScale(0, 0, 0); for (const i of this.bones) this.rig.set(i, this.t4); return; }
    const gy = groundHeight(px, pz), p = D / STRIDE, shock = T >= 0 ? hump(0, 0.10, 0.18, 0.42, T) : 0, rage = T >= 0 ? hump(0.30, 0.55, 1.25, 1.75, T) : 0, tick = Math.sin(TAU * 2 * p), pose = T >= 0 ? hump(4.9, 5.5, 6.7, 7.4, T) : 0, bah = T >= 0 ? hump(9.0, 9.4, 10.0, 10.6, T) : 0;
    const bob = walk * (0.045 * Math.cos(TAU * 2 * p + 0.5) - 0.085) - 0.20 * shock + 0.03 * rage - 0.012 * (1 - walk) * (1 - Math.cos(t * 1.7)), sway = walk * 0.06 * Math.sin(TAU * p + 0.4) + (1 - walk) * 0.035 * Math.sin(t * 0.43), sx = Math.cos(yaw), sz = -Math.sin(yaw), slope = (groundHeight(px + dx * 2, pz + dz * 2) - groundHeight(px - dx * 2, pz - dz * 2)) / 4;
    // hips: turned with the leg that goes forward
    const hipYaw = walk * 0.13 * Math.sin(TAU * p), lean = walk * (0.20 + 0.25 * Math.max(0, slope)) + 0.10 * shock - 0.08 * rage + 0.05; this.at.set(px + sx * sway * k, gy + (HIP + bob) * k, pz + sz * sway * k); this.M[B.hips].compose(this.at, this.q.setFromEuler(this.e.set(-lean * 0.35, yaw - hipYaw, walk * 0.06 * Math.sin(TAU * p))), this.one.set(k, k, k));
    // where he would like to look: about, at the commotion, straight ahead, or once over his shoulder at whoever is filming
    const cx = f.camera.position.x - px, cz = f.camera.position.z - pz, cy = f.camera.position.y - gy - 2.8 * k, cam = Math.max(-1.75, Math.min(1.75, wrap(Math.atan2(-cx, -cz) - yaw))), noise = Number.isNaN(this.eventYaw) ? 0 : Math.max(-1.2, Math.min(1.2, wrap(this.eventYaw + Math.PI - yaw))), idle = 0.55 * Math.sin(t * 0.31) * smooth(-0.2, 0.6, Math.sin(t * 0.17)), stare = T < 0 ? 0 : hump(0.05, 0.3, 1.5, 2.2, T);
    this.look = mix(mix(T < 0 ? idle : 0.08 * tick, noise, stare), cam, pose); this.nod = mix(T < 0 ? 0.05 + 0.08 * Math.sin(t * 0.23) : 0.10, Math.max(-0.35, Math.min(0.3, -Math.atan2(cy, Math.hypot(cx, cz)))), Math.max(pose, stare)) + (T >= 0 ? 0.10 * hump(7.0, 7.2, 8.0, 8.3, T) : 0); const shake = T >= 0 ? hump(7.1, 7.3, 8.2, 8.5, T) * 0.26 * Math.sin((T - 7.1) * 11) : 0;
    const breath = 0.012 * Math.sin(t * 1.9), hurl = rage * 0.07 * Math.sin(T * 31), chest = this.joint(B.chest, this.M[B.hips], 0, 0.20, 0, -lean * 0.8 - breath + 0.10 * rage + 0.05 * bah, hipYaw * 2.3 + this.look * (0.13 + 0.30 * pose), -walk * 0.05 * Math.sin(TAU * p) + 0.04 * bah);
    this.joint(B.head, chest, 0, 1.12, -0.14, lean * 0.95 - this.nod - 0.12 * rage, this.look * (0.68 - 0.08 * pose) + shake, 0.05 * Math.sin(t * 0.3) * (1 - walk));
    const swing = walk * 0.62; for (let s = -1; s < 2; s += 2) {
      const c = Math.sin(TAU * p) * s, scratch = T < 0 && s > 0 ? smooth(0.55, 0.8, Math.sin(t * 0.37 + 1)) : 0, fling = rage, wave = s > 0 ? bah : 0; // arms hang forward, swing against the legs, go up in despair
      const pitch = 0.16 + swing * c + 0.10 * lean - 0.35 * shock + fling * (2.55 + 0.12 * s) + hurl * s + scratch * 0.35 + wave * 1.5, roll = s * (0.13 + 0.05 * walk + 0.42 * fling + 0.35 * shock + 0.25 * scratch + 0.75 * wave), elbow = 0.34 + walk * (0.22 + 0.30 * Math.max(0, c)) + 0.55 * shock + 0.42 * fling + 0.9 * scratch + 0.10 * scratch * Math.sin(t * 13) + wave * (0.9 + 0.7 * Math.sin(T * 9));
      this.joint(s < 0 ? B.armL : B.armR, chest, s * 0.53, 0.90, 0, pitch, 0, roll); this.joint(s < 0 ? B.foreL : B.foreR, this.M[s < 0 ? B.armL : B.armR], 0, -UP, 0, elbow, s * (0.25 + 0.65 * scratch), 0);
    }
    for (let s = -1; s < 2; s += 2) { // feet: planted while they carry him, no sliding
      const off = s < 0 ? 0.5 : 0, c0 = p + off, n = Math.floor(c0), c = c0 - n, W = 0.62, mid = W / 2, w = c < W ? 0 : (c - W) / (1 - W), e = w * w * (3 - 2 * w), L = (n + mid - off + e) * STRIDE, stance = S0 + 0.02, gx = b.x + dx * L + Math.cos(this.walkYaw) * s * 0.13 * k, gz = b.z + dz * L - Math.sin(this.walkYaw) * s * 0.13 * k;
      const st = s > 0 ? smooth(1.35, 1.85, T) : smooth(1.85, 2.35, T), fy = b.yaw + turn * st, hx = b.x + Math.cos(fy) * s * stance * k - Math.sin(fy) * 0.05 * s, hz = b.z - Math.sin(fy) * s * stance * k - Math.cos(fy) * 0.05 * s, go = smooth(0.02, s < 0 ? 0.75 : 1.5, D), x = mix(hx, gx, go), z = mix(hz, gz, go), roll = c < W ? -0.75 * smooth(0.42, W, c) : mix(-0.75, 0.38, e), heel = c < 0.08 ? 0.38 * (1 - c / 0.08) : 0, tilt = (roll + heel) * go, lift = (Math.sin(w * Math.PI) * 0.20 + Math.max(0, -tilt) * 0.24 + Math.max(0, tilt) * 0.10) * go + Math.sin(st * Math.PI) * 0.16 * +(Math.abs(turn) > 0.2) + (go > 0 && go < 1 ? 0.10 * Math.sin(go * Math.PI) : 0);
      const ground = groundHeight(x, z); this.a.set(x, ground + (0.10 + lift) * k, z); this.y.copy(this.a); this.v.copy(this.a); const ankle = ANKLE.copy(this.a), gs = (groundHeight(x - Math.sin(yaw), z - Math.cos(yaw)) - ground) * (1 - walk * w); this.leg(s, mix(fy, this.walkYaw, go), ankle, tilt + Math.atan(gs), 0.10);
    }
    for (let i = 0; i < B.count; i++) this.rig.set(this.bones[i], this.M[i]);
  }
  /** Bounding sphere for culling. */
  get centre(): THREE.Vector3 { return this.at; }
}
const ANKLE = new THREE.Vector3();
/** Warm light around the camp: put once. */
export function campGlow(sprites: Sprites, c: { x: number; y: number; z: number }): void { sprites.put(K.pool, c.x, c.y + 0.3, c.z, 6, 0.20, 0.112, 0.044, 0, 0, 0, 0, 0.12, 0, 5); }
