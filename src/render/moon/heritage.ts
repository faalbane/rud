/** The sunlit side: other people's rubbish, now priceless. Plus the boulders that were there first. */
import type { LunarTargetDef, RockDef } from '../../types.ts';
import { EARTH_DIR, lcg } from './common.ts';
import { Geo, M, type P3, type Slices } from './geo.ts';
import { sign } from './signs.ts';

const TAU = Math.PI * 2;
const alu = (g: Geo) => g.as(M.paint).tint(0.74, 0.75, 0.77, 0.75), white = (g: Geo) => g.as(M.paint).tint(0.93, 0.92, 0.89, 0.35), dark = (g: Geo) => g.as(M.paint).tint(0.14, 0.14, 0.15, 0.4), gold = (g: Geo, s = 0) => g.as(M.foil, 0, 0, s).tint(0.98, 0.72, 0.30, 0.8), orange = (g: Geo) => g.as(M.paint).tint(0.92, 0.42, 0.12, 0.5);

function* rover(g: Geo): Slices {
  g.push(0, 0, 0, 0, 0, 0, 2.15);
  for (const x of [-1, 1]) for (const z of [-1.16, 1.16]) { g.in(x * 0.96, 0.42, z, 0, 0, Math.PI / 2, () => {
    g.as(M.paint).tint(0.60, 0.61, 0.63, 0.55).lathe([[0.30, -0.12], [0.38, -0.115], [0.415, -0.06], [0.42, 0], [0.415, 0.06], [0.38, 0.115], [0.30, 0.12]], 26, (a) => 1 + 0.018 * Math.sign(Math.sin(a * 26)));
    alu(g).lathe([[0.31, 0.10], [0.24, 0.03], [0.10, 0.05], [0.07, 0.13], [0, 0.13]], 18); alu(g).lathe([[0.0, -0.14], [0.07, -0.14], [0.10, -0.06], [0.24, -0.03], [0.31, -0.10]], 18); dark(g).lathe([[0.30, -0.12], [0.29, 0], [0.30, 0.12]], 18);
  }); yield; }
  for (const x of [-1, 1]) for (const z of [-1.16, 1.16]) orange(g).sheet(10, 1, (u, v, o) => { const a = -0.25 + u * 2.4 * 1; const q = z > 0 ? Math.PI - a : a; o[0] = x * (0.80 + v * 0.34); o[1] = 0.42 + Math.sin(q) * 0.50; o[2] = z - Math.cos(q) * 0.50 * (z > 0 ? 1 : 1); });
  alu(g).box(1.36, 0.10, 2.9, 0, 0.56, 0); for (const x of [-0.68, 0.68]) alu(g).tube([[x, 0.62, -1.5], [x, 0.62, 1.5]], 0.035); for (const z of [-1.16, 1.16]) alu(g).tube([[-0.95, 0.42, z], [0.95, 0.42, z]], 0.045);
  gold(g, 0.2).box(1.24, 0.34, 0.72, 0, 0.78, -1.06); white(g).box(0.52, 0.26, 0.5, -0.32, 1.08, -1.08); white(g).box(0.42, 0.20, 0.46, 0.34, 1.05, -1.06); yield;
  for (const x of [-0.36, 0.36]) { g.in(x, 0.86, 0.36, 0, 0, 0, () => { g.as(M.paint).tint(0.90, 0.86, 0.74, 0.15).box(0.52, 0.05, 0.52, 0, 0, 0); g.in(0, 0.32, 0.30, 0, -0.22, 0, () => g.box(0.52, 0.62, 0.04)); alu(g); for (const s of [-0.27, 0.27]) { g.tube([[s, -0.28, -0.24], [s, 0.02, -0.24], [s, 0.02, 0.26], [s, 0.66, 0.40]], 0.022, 0.022, 5); } }); }
  alu(g).tube([[0, 0.62, -0.18], [0, 1.18, -0.22]], 0.035); dark(g).in(0, 1.22, -0.24, 0, 0.7, 0, () => g.box(0.46, 0.03, 0.30)); dark(g).tube([[-0.10, 1.05, 0.08], [0.10, 1.05, 0.08]], 0.028); yield;
  // the good antenna, still listening for a call back
  alu(g).tube([[-0.46, 0.7, -1.3], [-0.46, 2.0, -1.3]], 0.028); g.in(-0.46, 2.08, -1.3, Math.atan2(-EARTH_DIR.x, -EARTH_DIR.z) - 0.6, 0.9, 0, () => { g.as(M.paint).tint(0.80, 0.68, 0.46, 0.8).lathe([[0.02, 0.0], [0.16, 0.017], [0.31, 0.062], [0.46, 0.138], [0.60, 0.235], [0.62, 0.25]], 40); alu(g).tube([[0, 0, 0], [0, 0.42, 0]], 0.012); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; alu(g).tube([[0, 0, 0], [Math.sin(a) * 0.62, 0.25, Math.cos(a) * 0.62]], 0.010, 0.010, 4); } }); yield;
  g.in(0.44, 1.42, -1.34, 0.5, 0.1, 0, () => { gold(g, 0.5).box(0.18, 0.18, 0.34); dark(g).in(0, 0, -0.2, 0, Math.PI / 2, 0, () => g.lathe([[0.07, -0.06], [0.08, 0.06]], 10)); }); alu(g).tube([[0.44, 0.7, -1.34], [0.44, 1.36, -1.34]], 0.024);
  white(g).box(0.9, 0.42, 0.34, 0, 0.84, 1.24); g.as(M.paint).tint(0.75, 0.70, 0.60, 0.1).box(0.34, 0.36, 0.26, -0.26, 1.18, 1.24); alu(g).tube([[0.36, 1.0, 1.3], [0.42, 1.9, 1.36]], 0.018); orange(g).box(0.10, 0.22, 0.10, 0.18, 1.14, 1.2);
  g.pop(); g.in(3.6, 0, 3.4, 0.35, 0, 0, () => { alu(g).tube([[0, 0, 0], [0, 1.5, 0]], 0.05); g.in(0, 1.75, 0.05, 0, -0.25, 0, () => { g.as(M.print).card(2.3, 1.12, sign('mint')); dark(g).box(2.36, 1.18, 0.05, 0, 0, -0.04); }); });
}

function* lander(g: Geo): Slices {
  g.push(0, 0, 0, 0, 0, 0, 1.62); const R = 2.15, y0 = 1.75, y1 = 3.45, W = 2 * R * Math.tan(Math.PI / 8);
  for (let i = 0; i < 8; i++) g.in(0, 0, 0, (i / 8) * TAU, 0, 0, () => { // eight sides, wrapped by the lowest bidder
    if (i % 2 === 0) { gold(g, i * 0.11).box(W * 0.985, y1 - y0, 0.10, 0, (y0 + y1) / 2, R); dark(g).box(W * 0.5, 0.5, 0.06, 0, y1 - 0.45, R + 0.05); } else { (i % 4 === 1 ? g.as(M.foil, 0, 0, 0.3).tint(0.80, 0.80, 0.82, 0.8) : g.as(M.foil, 0, 0, 0.8).tint(0.28, 0.24, 0.22, 0.6)).box(W * 0.985, y1 - y0, 0.10, 0, (y0 + y1) / 2, R); }
    alu(g).box(0.10, y1 - y0 + 0.1, 0.12, W / 2, (y0 + y1) / 2, R - 0.02); });
  g.as(M.paint).tint(0.20, 0.17, 0.15, 0.2).disc(R * 1.05, y1 + 0.04, 8); g.as(M.foil, 0, 0, 0.4).tint(0.55, 0.40, 0.20, 0.5).disc(R * 1.05, y0 - 0.03, 8); yield;
  // where the top half used to be: four bolts, some plumbing, a scorch mark
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.785; alu(g).tube([[Math.sin(a) * 1.2, y1, Math.cos(a) * 1.2], [Math.sin(a) * 1.15, y1 + 0.42, Math.cos(a) * 1.15]], 0.09); dark(g).tube([[Math.sin(a + 0.4) * 0.7, y1, Math.cos(a + 0.4) * 0.7], [Math.sin(a + 0.4) * 0.74, y1 + 0.3, Math.cos(a + 0.4) * 0.8], [Math.sin(a + 0.6) * 1.0, y1 + 0.52, Math.cos(a + 0.5) * 0.9]], 0.045); }
  g.as(M.paint).tint(0.07, 0.06, 0.06, 0.1).lathe([[0.95, y1 + 0.05], [0.80, y1 + 0.16], [0.55, y1 + 0.10], [0, y1 + 0.08]], 18, (a) => 1 + 0.1 * Math.sin(a * 5) + 0.05 * Math.sin(a * 11));
  g.as(M.paint).tint(0.34, 0.30, 0.28, 0.6).lathe([[0.34, y0], [0.42, y0 - 0.35], [0.62, y0 - 0.85], [0.74, y0 - 1.25], [0.70, y0 - 1.25], [0.40, y0 - 0.4]], 22);
  for (let i = 0; i < 4; i++) { yield; g.in(0, 0, 0, (i / 4) * TAU, 0, 0, () => { // legs
    const foot: P3 = [0, 0.18, 4.55]; gold(g, 0.1 + i * 0.2).tube([[0, y1 - 0.15, R + 0.05], [0, 1.65, 3.55]], 0.15, 0.15, 8); alu(g).tube([[0, 1.65, 3.55], foot], 0.10, 0.09, 8);
    for (const s of [-1, 1]) { gold(g, 0.6).tube([[s * W * 0.5, y0 + 0.1, R], [0, 1.45, 3.62]], 0.075, 0.07, 6); alu(g).tube([[s * W * 0.5, y1 - 0.15, R], [0, 2.35, 2.95]], 0.055); }
    gold(g, 0.9).lathe([[0, 0.20], [0.12, 0.22], [0.42, 0.12], [0.50, 0.02], [0.44, 0.0], [0, 0.0]], 18, undefined, (_, o) => { o[2] = 4.55; });
    if (i === 0) { for (const s of [-0.24, 0.24]) alu(g).tube([[s, y1 - 0.1, R + 0.24], [s, 0.62, 4.32]], 0.03); for (let k = 0; k < 9; k++) { const u = k / 8.6; alu(g).tube([[-0.24, y1 - 0.2 + (0.72 - y1) * u, R + 0.3 + (4.27 - R - 0.24) * u], [0.24, y1 - 0.2 + (0.72 - y1) * u, R + 0.3 + (4.27 - R - 0.24) * u]], 0.022, 0.022, 4); } dark(g).box(0.9, 0.06, 0.7, 0, y1 + 0.02, R + 0.3); } }); }
  yield; g.pop(); g.in(5.8, 0, 6.6, 0.5, 0, 0.03, () => { alu(g).tube([[-1.1, 0, 0], [-1.1, 2.1, 0]], 0.06); alu(g).tube([[1.1, 0, 0], [1.1, 2.1, 0]], 0.06); g.as(M.print).card(3.4, 1.65, sign('half'), 0, 1.75, 0.07); white(g).box(3.46, 1.71, 0.06, 0, 1.75, 0.02); });
}

function* reflector(g: Geo): Slices {
  g.push(0, 0, 0, 0, 0, 0, 1.0); const yaw = Math.atan2(EARTH_DIR.x, EARTH_DIR.z);
  g.in(0, 1.9, 0, yaw, -0.72, 0, () => { alu(g).box(5.0, 3.6, 0.24, 0, 0, -0.14); g.as(M.prism).tint(0.5, 0.5, 0.55, 0.9).card(4.6, 3.2, [0, 0, 4.6, 3.2], 0, 0, 0.0); for (const s of [-1, 1]) { white(g).box(0.12, 3.6, 0.36, s * 2.52, 0, -0.08); white(g).box(5.1, 0.12, 0.36, 0, s * 1.82, -0.08); } }); yield;
  for (const [x, z] of [[-1.8, -1.2], [1.8, -1.2], [-1.8, 1.4], [1.8, 1.4]] as const) { alu(g).tube([[x, 0, z], [x * 0.9, 1.6, z * 0.5]], 0.09); white(g).lathe([[0, 0.12], [0.34, 0.10], [0.42, 0.0]], 12, undefined, (_, o) => { o[0] = x; o[2] = z; }); }
  gold(g, 0.3).box(1.1, 0.7, 0.8, -2.9, 0.38, 1.6); alu(g).tube([[-2.9, 0.7, 1.6], [-2.9, 2.6, 1.6]], 0.05); dark(g).ball(0.16, 1, 1, 1, 8); g.pop();
}

function* golf(g: Geo): Slices {
  for (const [x, z, r] of [[-0.9, 0.6, 0.42], [0.75, 1.3, 0.42]] as const) g.in(x, r * 0.86, z, 0, 0, 0, () => g.as(M.paint).tint(0.98, 0.98, 0.96, 0.6).ball(r, 1, 1, 1, 22)); yield;
  g.push(0.2, 0, -1.6); g.as(M.paint).tint(0.95, 0.95, 0.95, 0.5); for (let i = 0; i < 6; i++) { if (i % 2) g.tint(0.86, 0.20, 0.10, 0.5); else g.tint(0.95, 0.95, 0.93, 0.5); g.tube([[0, i * 1.15, 0], [0, i * 1.15 + 1.15, 0]], 0.085, 0.085, 8); }
  g.as(M.paint).tint(0.8, 0.8, 0.8, 0.7).tube([[0, 6.85, 0], [2.9, 6.85, 0]], 0.03); g.as(M.print).sheet(8, 1, (u, v, o) => { o[0] = 0.05 + u * 2.8; o[1] = 5.35 + v * 1.45 + u * (0.5 - v) * 0.9; o[2] = Math.sin(u * 7) * 0.07; }, { uv: [1, 1] }); const f = sign('flag'), n = g.uv.length; for (let i = n - 18 * 2; i < n; i += 2) { g.uv[i] = f[0] + (f[2] - f[0]) * g.uv[i]; g.uv[i + 1] = f[1] + (f[3] - f[1]) * (g.uv[i + 1] > 0.01 ? 1 : 0); }
  dark(g).lathe([[0.42, 0.02], [0.40, 0.06], [0.0, 0.05]], 14); g.pop();
  g.in(2.2, 0, 1.6, -0.12, 0, -0.06, () => { g.as(M.paint).tint(0.62, 0.45, 0.28, 0.1).box(0.09, 1.3, 0.09, 0, 0.6, -0.05); g.as(M.print).card(1.7, 0.86, sign('price'), 0, 1.35, 0.03); white(g).box(1.74, 0.90, 0.05, 0, 1.35, -0.01); });
}

function* deeds(g: Geo, t: LunarTargetDef): Slices {
  const r = lcg(909), n = 7, s = (t.r * 1.42) / n; let i = 0;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const x = (a - (n - 1) / 2) * s + (r() - 0.5) * 0.7, z = (b - (n - 1) / 2) * s + (r() - 0.5) * 0.7, k = r();
    g.in(x, 0, z, (r() - 0.5) * 0.5, (r() - 0.5) * 0.12, (r() - 0.5) * 0.14, () => { g.as(M.paint).tint(0.70, 0.52, 0.34, 0.1).box(0.13, 1.9, 0.10, 0, 0.9, -0.05); g.as(M.print).card(2.4, 1.2, sign(k < 0.10 ? 'resold' : k < 0.17 ? 'offer' : 'sold'), 0, 2.1, 0.03); white(g).box(2.45, 1.25, 0.05, 0, 2.1, -0.01); });
    if (a < n - 1 && (b === 0 || b === n - 1)) { const x1 = x + s; white(g).tube([[x, 1.1, z], [x + s / 2, 0.8, z], [x1, 1.1, z]], 0.025, 0.025, 3); } if (++i % 8 === 0) yield; }
  g.in(-t.r * 0.72, 0, t.r * 0.74, 0.12, 0, 0, () => { for (const x of [-2.4, 2.4]) g.as(M.paint).tint(0.70, 0.52, 0.34, 0.1).box(0.24, 5, 0.2, x, 2.4, -0.1); g.as(M.print).card(6.6, 3.3, sign('sold'), 0, 4.2, 0.08); white(g).box(6.7, 3.4, 0.1, 0, 4.2, 0.0); });
}

function* monolith(g: Geo, t: LunarTargetDef): Slices { const h = t.h; g.in(0, h / 2 - 0.2, 0, 0.32, 0, 0, () => g.as(M.black).box((h * 4) / 9, h, h / 9)); g.in(4.6, 0, 3.0, 0.2, 0, 0, () => { alu(g).tube([[0, 0, 0], [0, 0.9, 0]], 0.03); g.as(M.print).in(0, 0.95, 0, 0, -0.6, 0, () => g.card(1.3, 0.62, sign('lean'))); }); }

/** Fallback for any target type this file has never heard of on the sunny side. */
function* crate(g: Geo, t: LunarTargetDef): Slices { gold(g).box(t.r, t.h * 0.8, t.r, 0, t.h * 0.4, 0); }

export function* heritage(g: Geo, t: LunarTargetDef, base: number): Slices {
  const facing = t.type === 'golfballs' || t.type === 'deeds' || t.type === 'monolith' || t.type === 'reflector'; g.push(t.x, base, t.z, facing ? 0 : t.yaw % 0.9 - 2.6);
  yield* (t.type === 'rover' ? rover : t.type === 'lander' ? lander : t.type === 'reflector' ? reflector : t.type === 'golfballs' ? golf : t.type === 'deeds' ? deeds : t.type === 'monolith' ? monolith : crate)(g, t); g.pop();
}

/** A boulder is what is left after a few billion years of planes being knocked off a lump. */
export function boulder(g: Geo, k: RockDef, base: number): void {
  const r = lcg(k.id * 977 + 5), N: [number, number, number, number][] = []; for (let i = 0; i < 15; i++) { const y = r() * 1.5 - 0.5, a = r() * TAU, q = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y))); N.push([Math.cos(a) * q, y, Math.sin(a) * q, 0.70 + 0.26 * r()]); }
  const seg = k.r > 12 ? 22 : 16, amp = 0.05, ph = r() * 9; g.push(k.x, base, k.z, r() * TAU); g.as(M.rock).tint(r(), 0, 0, 0);
  g.sheet(g.seg(seg, 8), g.seg(seg * 0.6, 5), (u, v, o) => { const a = -u * TAU, e = (v * 1.12 - 0.12) * Math.PI * 0.5, x = Math.sin(a) * Math.cos(e), y = Math.sin(e), z = Math.cos(a) * Math.cos(e); let d = 1.02; for (const n of N) { const c = x * n[0] + y * n[1] + z * n[2]; if (c > 0.05) d = Math.min(d, n[3] / c); } d *= 1 + amp * Math.sin(x * 7 + ph) * Math.sin(y * 6 + ph * 2) + amp * 0.6 * Math.sin(z * 13 + y * 9 + ph); o[0] = x * d * k.r * 1.02; o[1] = y * d * k.h * 1.02 - 0.3; o[2] = z * d * k.r * 1.02; }, { closed: true, flip: true }); g.pop();
}
