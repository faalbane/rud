/** One recipe per kind of explosion. Each has its own silhouette and colour, so that you can tell from across town what just went up. */
import { GRAVITY, WATER_Y } from '../../config.ts';
import type { CityLayout, SimEvent } from '../../types.ts';
import { BEAM, BRICK, LUMP, PANEL, PLANK, REBAR, SLAB, WHEEL } from './debris.ts';
import { E, type Kit, type RGB, rnd, SOIL, STEAM, STREET, TAU } from './kit.ts';
import { PAPER } from './scraps.ts';
import * as P from './sprites.ts';
import { CRACKLE, EMBER, GLINT, SPARK } from './streaks.ts';

/** Firework colours. */
export const HUES: readonly RGB[] = [[26, 3.2, 1.6], [4, 9, 28], [28, 15, 3.5], [3, 24, 6], [20, 4, 24], [22, 22, 24], [2.5, 20, 22]];
/** What a reactor glows with. */
const ISOTOPE: RGB = [0.16, 1, 0.82];

export function makeBlasts(kit: Kit, layout: CityLayout) {
  const { S, K, d, st, field, later, light, jolt, wave, front, emitter, fireball, puff, glow, spray, sparks, embers, rubble, panes, windows, litter, papers, splinters, dustRing, spikes, burn, trailers, detonate } = kit;
  let lastSat = -9;
  /** Direction the last piece of satellite came in from. */
  const incoming: [number, number, number] = [0, -1, 0];

  const vacuumBurst = (x: number, y: number, z: number, s: number, vx: number, vy: number, vz: number) => {
    lastSat = st.time; glow(P.FLARE, x, y, z, 75 * s, 130 * s, 0.22, 26, 24, 24); glow(P.GLOW, x, y, z, 30 * s, 150 * s, 0.7, 3.5, 2.4, 2.8); light(x, y, z, 80000 * s * s, 1.2, 1, 0.75, 0.55); jolt(x, y, z, 0.55, 160, 0.5);
    const sh = glow(P.SHELL, x, y, z, 6 * s, 120 * s, 0.9, 0.7, 0.85, 1.1, 0.02); if (sh >= 0) d[sh + P.GROW] = 1.6; wave(x, y, z, 190, 0.6, 0.6);
    for (let i = st.low ? 3 : 6; i > 0; i--) { const o = fireball(x + rnd(-4, 4), y + rnd(-4, 4), z + rnd(-4, 4), vx * 0.5 + rnd(-26, 26) * s, vy * 0.5 + rnd(-26, 26) * s, vz * 0.5 + rnd(-26, 26) * s, rnd(14, 24) * s, rnd(0.8, 1.4), 1.1); if (o >= 0) { d[o + P.DRAG] = 0.3; d[o + P.F1] = 40; d[o + P.FADEOUT] = 0.3; } }
    const g = (n: number, v: number, w: number, r: number, gg: number, b: number, l: number) => spray(GLINT, n, x, y, z, vx * 0.004, vy * 0.004, vz * 0.004, 0.9, v * 0.2, v, l * 0.5, l, w, 0.05, 0, 0.05, r, gg, b, r, gg, b);
    g(220 * s, 130, 0.35, 16, 12, 6, 3.5); g(120 * s, 70, 0.5, 12, 14, 18, 4.5); spray(SPARK, 160 * s, x, y, z, 0, 0, 0, 1, 40, 230, 0.5, 1.6, 0.25, 0.09, 0, 0.1, 30, 18, 8, 18, 5, 1);
  };
  const starBurst = (x: number, y: number, z: number, hue: number, s: number) => {
    const q = st.q, i = Math.floor((((hue % 1) + 1) % 1) * HUES.length), A = HUES[i], B = HUES[(i + 3) % HUES.length], kind = (Math.random() * 6) | 0, sh = (n: number, k: number, v0: number, v1: number, l: number, w: number, tr: number, gr: number, dr: number, c: readonly number[], e: readonly number[], delay = 0) => { for (let j = Math.round(n * Math.min(1, q + 0.15)); j > 0; j--) { const u = rnd(-1, 1), a = rnd(0, TAU), h = Math.sqrt(1 - u * u), v = rnd(v0, v1) * s; K.add(k, x, y, z, Math.cos(a) * h * v, u * v, Math.sin(a) * h * v, l * rnd(0.8, 1.1), w, tr, gr, dr, c[0], c[1], c[2], e[0], e[1], e[2], delay); } };
    glow(P.FLARE, x, y, z, 26 * s, 48 * s, 0.16, 24, 22, 20); glow(P.GLOW, x, y, z, 55 * s, 90 * s, 1.1, A[0] * 0.09, A[1] * 0.09, A[2] * 0.09, 0.05); light(x, y, z, 90000 * s * s, 1.5, A[0] / 26, A[1] / 26, A[2] / 26, 1.5); jolt(x, y, z, 0.12, 120, 0.12);
    if (kind === 0) { sh(150, SPARK, 92, 98, 2.3, 0.42, 0.16, 6, 1.5, A, B); sh(60, SPARK, 45, 50, 1.9, 0.38, 0.14, 6, 1.5, B, A); }
    else if (kind === 1) sh(130, SPARK, 60, 82, 5, 0.36, 0.95, 7, 1.05, [22, 12, 3.4], [12, 4, 0.6]);
    else if (kind === 2) { const t = rnd(0, 1.2), ct = Math.cos(t), sn = Math.sin(t); for (let j = Math.round(70 * q) + 14, m = j; j > 0; j--) { const a = (j / m) * TAU, X = Math.cos(a) * 96 * s, Y = Math.sin(a) * 96 * s; K.add(SPARK, x, y, z, X, Y * sn, Y * ct, 2.2, 0.5, 0.12, 5, 1.5, A[0], A[1], A[2], A[0], A[1], A[2]); } sh(70, SPARK, 34, 40, 2, 0.4, 0.14, 5, 1.5, B, B); }
    else if (kind === 3) { sh(90, SPARK, 80, 92, 1.7, 0.36, 0.3, 6, 1.4, [26, 16, 6], [18, 8, 2]); sh(150, CRACKLE, 60, 92, 2.6, 0.5, 0.03, 6, 1.4, [24, 22, 18], [26, 22, 16], 0.5); }
    else if (kind === 4) { for (let j = 11; j > 0; j--) { const a = (j / 11) * TAU, v = rnd(66, 88) * s; for (let k = 0; k < 7; k++) K.add(SPARK, x, y, z, Math.cos(a) * v + rnd(-3, 3), rnd(20, 52) * s, Math.sin(a) * v + rnd(-3, 3), rnd(2.4, 3.4), 0.55, 0.55, 13, 0.9, 26, 14, 4, A[0], A[1], A[2]); } sh(50, CRACKLE, 20, 34, 2.2, 0.5, 0.05, 6, 1.4, B, B); }
    else sh(230, SPARK, 70, 98, 2.8, 0.36, 0.45, 6.5, 1.35, A, [22, 18, 14]);
    for (let j = 3; j > 0; j--) puff(x + rnd(-9, 9), y + rnd(-9, 9), z + rnd(-9, 9), rnd(-4, 4), rnd(-3, 1), rnd(-4, 4), 10 * s, rnd(24, 36) * s, rnd(4, 7), 0.3, 0.3, 0.33, 0.32);
  };
  const splash = (x: number, z: number, s: number) => {
    const w = [0.62, 0.68, 0.74] as const, y = WATER_Y;
    for (let i = st.low ? 3 : 7; i > 0; i--) { const o = S.add(P.DUST, x + rnd(-5, 5) * s, y, z + rnd(-5, 5) * s, 0, 0, 0, 9 * s, rnd(20, 30) * s, rnd(2.2, 3.4), 1.5); if (o >= 0) { S.tint(o, ...w); d[o + P.ASPECT] = rnd(1.2, 2.1); d[o + P.F1] = 58; d[o + P.FADEOUT] = 0.45; d[o + P.ERODE] = 0.75; d[o + P.SOFT] = 0.15; d[o + P.AGE] = -rnd(0, 0.18); } }
    for (let i = Math.round(16 * Math.min(1, st.q + 0.2)); i > 0; i--) { const a = rnd(0, TAU), v = rnd(14, 30) * s, o = puff(x, y + 1, z, Math.cos(a) * v, rnd(1, 5), Math.sin(a) * v, 4 * s, rnd(11, 17) * s, rnd(2.5, 5), ...w, 0.55); if (o >= 0) d[o + P.DRAG] = 1.3; }
    spray(SPARK, 320 * s, x, y + 1, z, 0, 1, 0, 0.42, 14, 62 * Math.sqrt(s), 1.6, 4.2, 0.16, 0.07, GRAVITY, 0.35, 0.8, 0.85, 1, 0.5, 0.55, 0.7); jolt(x, y, z, 0.35 * s, 140);
  };

  /** High explosive: no rolling fire. A white crack, straight fingers of dirt, a disc of dust that stays on the ground, and the stock going off in the rubble. */
  const tnt = (x: number, y: number, z: number, R: number) => {
    const s = R / 60, small = R < 24, low = st.low; y = Math.max(y, 2); if (!small) S.sweep(x, y + 6, z, R * 1.5, 80);
    glow(P.FLARE, x, y + 2, z, 150 * s, 230 * s, 0.1, 40, 39, 38); glow(P.GLOW, x, y + 3, z, 90 * s, 190 * s, 0.24, 13, 12.4, 12); light(x, y + 10 * s + 3, z, 300000 * s * s, 0.16, 1, 0.95, 0.9, 1); light(x, y + 10 * s + 3, z, 200000 * s * s, 0.75 + 0.4 * s, 1, 0.76, 0.46, 2.6); jolt(x, y, z, small ? 0.35 : 1, 260 * s, Math.min(1, 1.3 * s)); wave(x, y, z, 430, 0.5, Math.min(1, 0.5 + s));
    front(x, y, z, small ? 60 : 330 * s, 520, 300, small ? 0 : 0.85, small ? 0.6 : 1.1, 3, [1, 0.92, 0.8]);
    for (let i = small ? 3 : low ? 6 : 11; i > 0; i--) { // the fire is over almost before it started
      const a = rnd(0, TAU), e = rnd(0, 1.35), v = rnd(50, 130) * s, o = fireball(x + rnd(-6, 6) * s, y + rnd(0, 6) * s, z + rnd(-6, 6) * s, Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v, Math.sin(a) * Math.cos(e) * v, rnd(24, 38) * s, rnd(1.5, 2.3), 1.6, 0, 2); if (o >= 0) { d[o + P.DRAG] = 4; d[o + P.COOL] = 0.5; d[o + P.F0] = 3; S.tint(o, 0.15, 0.125, 0.1); } }
    spikes(small ? 7 : 22, x, y, z, 210 * Math.sqrt(s), 5.2 * Math.sqrt(s), small ? 2.6 : 5.5, [0.2, 0.165, 0.13], 0.12, 1.45); if (!small) spikes(9, x, y, z, 250 * Math.sqrt(s), 3.6 * s, 3.5, [0.3, 0.27, 0.23], 0.05, 0.9, 1.35);
    if (small) { sparks(60, x, y, z, 0, 0.6, 0, 0.9, 80, 1.2, 0.1); splinters(6, x, y, z, 0, 12, 0, 20); rubble(3, x, y, z, 0, 14, 0, 16, 0.3, 0.7, [PLANK, PLANK, BRICK], [0.45, 0.3, 0.17]); burn(x, field.top(x, z), z, 2.6); return; }
    for (let i = low ? 6 : 18; i > 0; i--) { const a = rnd(0, TAU), k = rnd(0.8, 1.2), o = puff(x + rnd(-10, 10) * s, y + rnd(0, 10), z + rnd(-10, 10) * s, Math.cos(a) * rnd(4, 26) * s, rnd(24, 95) * s, Math.sin(a) * rnd(4, 26) * s, 9 * s, rnd(22, 36) * s, rnd(7, 12), 0.19 * k, 0.155 * k, 0.12 * k, 0.94, 0, 1.2); if (o >= 0) { d[o + P.DRAG] = 1.5; d[o + P.BUOY] = 0.8; d[o + P.FADEOUT] = 0.5; } }
    windows(x, z, 190, 60, 420); dustRing(x, z, 6, 46, 125 * Math.sqrt(s), 5 * s, 16 * s, 7, [0.44, 0.38, 0.31], 0.92); later(0.12, () => dustRing(x, z, 10 * s, 26, 74 * Math.sqrt(s), 6 * s, 20 * s, 9, [0.4, 0.34, 0.28], 0.9));
    rubble(110, x, y, z, 0, 26, 0, 44 * Math.sqrt(s), 0.3, 1.6, [BRICK, BRICK, BRICK, PLANK, PLANK, BEAM, LUMP], [0.4, 0.2, 0.14]); splinters(90, x, y, z, 0, 22, 0, 52, 0.8); papers(24, x, y + 6, z, 0, 20, 0, 24);
    sparks(420 * s, x, y + 2, z, 0, 0.35, 0, 0.95, 240, 1.5, 0.14, 12 * s); embers(130, x, y + 4, z, 30 * s, 16); burn(x, 0, z, 8 * s);
    for (let i = low ? 6 : 16; i > 0; i--) later(0.25 + 3.6 * Math.random() ** 1.3, () => { // sticks that missed the main event
      const a = rnd(0, TAU), r = rnd(4, 36) * s, X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r, Y = field.top(X, Z) + rnd(1, 7); glow(P.FLARE, X, Y, Z, 26, 40, 0.09, 34, 28, 18); light(X, Y + 2, Z, 26000, 0.3, 1, 0.8, 0.5, 1.5); spray(CRACKLE, 34, X, Y, Z, 0, 0.7, 0, 0.8, 14, 60, 0.5, 1.3, 0.16, 0.04, GRAVITY, 0.9, 30, 24, 14, 22, 9, 2); spikes(4, X, Y, Z, 60, 1.5, 1.6, [0.3, 0.27, 0.23], 0.3, 1.3, 0, 0, 0, 4); });
  };

  /** The big one. Two flashes, a ring of fire that climbs and rolls into a cap, steam from everything that was wet, and a crater that keeps glowing the wrong colour. */
  const reactor = (x: number, y: number, z: number, R: number) => {
    const s = R / 120, low = st.low; y = Math.max(y, 6); S.sweep(x, y + 20 * s, z, 210 * s, 120);
    glow(P.FLARE, x, y, z, 330 * s, 460 * s, 0.07, 26, 46, 44); glow(P.GLOW, x, y, z, 160 * s, 330 * s, 0.2, 4, 15, 13); light(x, y + 30, z, 1.6e6 * s, 0.16, 0.5, 1, 0.92, 1); jolt(x, y, z, 1, 900, 1); wave(x, y, z, 420, 1, 1);
    front(x, y, z, 700 * s, 430, 185, 1.25, 1.1, 5, [0.75, 0.9, 0.8]); // seen from anywhere in town
    for (let i = low ? 3 : 6; i > 0; i--) { const a = rnd(0, TAU), o = fireball(x + Math.cos(a) * rnd(0, 10), y + rnd(2, 14), z + Math.sin(a) * rnd(0, 10), Math.cos(a) * rnd(5, 22), rnd(8, 34), Math.sin(a) * rnd(5, 22), rnd(26, 40) * s, rnd(2.8, 4), 1.35, 0, 2); if (o >= 0) { d[o + P.HUE] = 1; d[o + P.F0] = 3; S.tint(o, 0.2, 0.24, 0.24); } }
    spikes(16, x, y, z, 260 * s, 7 * s, 5, [0.34, 0.33, 0.31], 0.2, 1.4); rubble(120, x, y + 6, z, 0, 40, 0, 52, 0.5, 2.4, [SLAB, SLAB, LUMP, REBAR, BEAM, LUMP], [0.5, 0.48, 0.45]); spray(SPARK, 380, x, y + 4, z, 0, 0.7, 0, 0.8, 40, 260, 1.2, 3.4, 0.2, 0.07, GRAVITY, 0.5, 6, 28, 24, 2, 12, 9, 0, 16);
    windows(x, z, 420, 170, 300); const core = emitter(E.Core, x, 3, z, 0, 0, 0, 26 * s, 1e9); core.r = ISOTOPE[0]; core.g = ISOTOPE[1]; core.b = ISOTOPE[2];
    later(0.13, () => { // the second flash lasts, and brings the fire with it
      glow(P.FLARE, x, y + 14, z, 300 * s, 560 * s, 0.34, 40, 30, 20); glow(P.GLOW, x, y + 20, z, 170 * s, 380 * s, 1.5, 9, 4.6, 1.8); light(x, y + 60 * s, z, 1.15e6 * s * s, 4.6, 1, 0.56, 0.24, 1.7); light(x, y + 170 * s, z, 380000 * s * s, 8, 1, 0.45, 0.16, 1.2); jolt(x, y, z, 1, 900, 1); wave(x, y, z, 330, 1.2, 1);
      front(x, y, z, 460 * s, 290, 150, 0, 0.7, 2.4, [1, 0.6, 0.3], 0.1);
      const v = S.vortex({ x, y: y + 34 * s, z, rise: 52 * s, R: 30 * s, core: 20 * s, spin: 40 * s, grow: 11 * s, life: 15 });
      for (let i = 0, n = low ? 14 : 36; i < n; i++) { // the ring that becomes the cap
        const a = (i / n) * TAU * 3 + rnd(-0.2, 0.2), w = rnd(0, TAU), r = (30 + Math.cos(w) * 15) * s, o = fireball(x + Math.cos(a) * r, y + (30 + Math.sin(w) * 14) * s, z + Math.sin(a) * r, Math.cos(a) * rnd(10, 50) * s, rnd(20, 74) * s, Math.sin(a) * rnd(10, 50) * s, rnd(34, 52) * s, rnd(6, 11), rnd(1.15, 1.4), i > n / 2 ? rnd(0, 0.25) : 0, 1.8);
        if (o >= 0) { d[o + P.VTX] = v; d[o + P.DRAG] = 0.9; d[o + P.BUOY] = 0; S.tint(o, 0.15, 0.125, 0.105); d[o + P.FADEOUT] = 0.6; } }
      for (let i = 0, n = low ? 14 : 44; i < n; i++) { const a = (i / n) * TAU * 4, w = rnd(0, TAU), r = (34 + Math.cos(w) * 24) * s, k = rnd(0.85, 1.15), o = puff(x + Math.cos(a) * r, y + (40 + Math.sin(w) * 20) * s, z + Math.sin(a) * r, 0, rnd(40, 74) * s, 0, 20 * s, rnd(48, 70) * s, rnd(20, 30), 0.24 * k, 0.2 * k, 0.17 * k, 0.95, rnd(0.7, 2.4), 1.3); if (o >= 0) { d[o + P.VTX] = v; d[o + P.DRAG] = 0.5; d[o + P.FADEIN] = 0.06; d[o + P.FADEOUT] = 0.6; d[o + P.TURB] = 0.8; } }
      const stem = emitter(E.Stem, x, y, z, 0, 0, 0, 24 * s, 13); stem.ref = v + 0.5;
      for (let i = 0, n = low ? 9 : 22; i < n; i++) { // steam dome around the foot
        const a = (i / n) * TAU + rnd(-0.1, 0.1), k = rnd(0.9, 1.08), o = S.add(P.DUST, x + Math.cos(a) * 34 * s, 0, z + Math.sin(a) * 34 * s, Math.cos(a) * rnd(34, 58) * s, 0, Math.sin(a) * rnd(34, 58) * s, 20 * s, rnd(46, 72) * s, rnd(11, 18), 1.4); if (o >= 0) { S.tint(o, STEAM[0] * k, STEAM[1] * k, STEAM[2] * k); d[o + P.DRAG] = 0.95; d[o + P.WIND] = 0.4; d[o + P.FLOORED] = 1; d[o + P.FADEOUT] = 0.45; d[o + P.ERODE] = 0.6; d[o + P.GROW] = 2; d[o + P.FADEIN] = 0.02; d[o + P.ALPHA] = 0.95; d[o + P.ASPECT] = rnd(0.8, 1.15); } }
      dustRing(x, z, 40 * s, 44, 150 * s, 12 * s, 40 * s, 12, [0.4, 0.36, 0.31], 0.9); trailers(low ? 5 : 15, x, y + 10, z, 105 * s, 4); embers(320, x, y + 20, z, 80 * s, 24); papers(50, x, y + 50, z, 0, 40, 0, 60, 30);
      for (let i = 0; i < 90 * st.q; i++) K.add(EMBER, x + rnd(-40, 40), y + rnd(0, 50), z + rnd(-40, 40), rnd(-24, 24), rnd(10, 60), rnd(-24, 24), rnd(6, 18), rnd(0.1, 0.22), 0.05, rnd(-1.5, 0.6), 0.6, 2, 15, 12, 0.6, 5, 4, rnd(0, 1));
    });
    for (let i = 5; i > 0; i--) { const a = (i / 5) * TAU + rnd(-0.4, 0.4); burn(x + Math.cos(a) * rnd(26, 52) * s, 0, z + Math.sin(a) * rnd(26, 52) * s, rnd(6, 11)); }
  };

  /** A puddle catching: fire that rolls outwards along the ground and barely gets off it. */
  const fuel = (x: number, y: number, z: number, R: number) => {
    const n = st.low ? 5 : 11; light(x, y + 5, z, 5200 * R, 1.8, 1, 0.42, 0.1); jolt(x, y, z, 0.3, 80, 0.12); glow(P.GLOW, x, y + 2, z, R * 1.6, R * 3, 0.5, 3.4, 1.2, 0.25);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rnd(-0.3, 0.3), v = R * rnd(0.7, 1.5), o = fireball(x + Math.cos(a) * R * 0.15, y + 1.5, z + Math.sin(a) * R * 0.15, Math.cos(a) * v, rnd(1, 4), Math.sin(a) * v, R * rnd(0.55, 0.85), rnd(2.2, 3.4), rnd(1.1, 1.3), rnd(0, 0.25), 1.2); if (o >= 0) { d[o + P.BUOY] = 2.4; d[o + P.ASPECT] = rnd(0.55, 0.75); d[o + P.ROT] = rnd(-0.25, 0.25); d[o + P.FLOORED] = 1; d[o + P.DRAG] = 1.2; d[o + P.FADEOUT] = 0.42; } }
    for (let i = st.low ? 2 : 5; i > 0; i--) { const k = rnd(0.028, 0.042), o = puff(x + rnd(-0.6, 0.6) * R, y + 4, z + rnd(-0.6, 0.6) * R, rnd(-2, 2), rnd(5, 9), rnd(-2, 2), R * 0.5, R * rnd(1.1, 1.6), rnd(6, 10), k * 1.05, k, k * 0.95, 0.85, rnd(0.4, 1.4)); if (o >= 0) d[o + P.BUOY] = 1.8; }
    sparks(26, x, y + 0.5, z, 0, 0.7, 0, 0.8, 24, 1.1, 0.07); embers(26, x, y + 1, z, R * 0.7, 7);
  };

  /** Something the size of a van arriving at Mach 1. Glassy flash, then the ground stands up in a cone and falls back down. */
  const orbital = (x: number, y: number, z: number, R: number) => {
    const s = R / 30, low = st.low, [ix, iy, iz] = incoming, onGround = y - field.top(x, z) < 14, rs = Math.sqrt(s), tint = onGround ? SOIL : STREET;
    glow(P.FLARE, x, y, z, 120 * s, 190 * s, 0.12, 26, 40, 46); glow(P.GLOW, x, y + 2, z, 60 * s, 130 * s, 0.45, 3.5, 7, 7.5); light(x, y + 8, z, 210000 * s * s, 0.3, 0.6, 0.95, 1.1, 1.2); light(x, y + 6, z, 70000 * s * s, 1.8, 1, 0.5, 0.2); jolt(x, y, z, 0.85, 240, 0.6); wave(x, y, z, 380, 0.6, 0.8);
    front(x, y, z, 190 * s, 460, 270, 0.7, 1, 3, [0.7, 0.95, 1]);
    for (let i = low ? 4 : 8; i > 0; i--) { const a = rnd(0, TAU), v = rnd(18, 60) * s, o = fireball(x, y + 2, z, Math.cos(a) * v - ix * 14, rnd(4, 40) * s, Math.sin(a) * v - iz * 14, rnd(16, 26) * s, rnd(1.6, 2.6), 1.4, 0, 1.6); if (o >= 0) { d[o + P.DRAG] = 2.6; d[o + P.COOL] = 0.5; S.tint(o, tint[0] * 0.7, tint[1] * 0.68, tint[2] * 0.66); } }
    const n = low ? 14 : 34, links = low ? 4 : 7, a0 = rnd(0, TAU);
    for (let i = 0; i < n; i++) { // ejecta curtain: a hollow cone of fingers, thrown not blown, so gravity gets it back
      const a = a0 + ((i + rnd(-0.3, 0.3)) / n) * TAU, v = rnd(38, 60) * rs, el = rnd(0.92, 1.12), X = Math.cos(a) * Math.cos(el) * v - ix * 6, Z = Math.sin(a) * Math.cos(el) * v - iz * 6, Y = Math.sin(el) * v, w = rnd(0.75, 1.25) * s;
      for (let j = 1; j <= links; j++) { const u = 0.25 + (0.75 * j) / links, k = rnd(0.85, 1.1), o = puff(x + Math.cos(a) * 3 * s, y + 1, z + Math.sin(a) * 3 * s, X * u, Y * u, Z * u, 2.6 * w, (14 - 4 * u) * w, rnd(5.5, 8), tint[0] * k, tint[1] * k, tint[2] * k, 0.95, 0, 1.3); if (o >= 0) { d[o + P.DRAG] = 0.16; d[o + P.BUOY] = -GRAVITY; d[o + P.WIND] = 0.3; d[o + P.FADEIN] = 0.01; d[o + P.TURB] = 0.5; d[o + P.FADEOUT] = 0.55; } } }
    spray(SPARK, 260 * s, x, y + 1, z, 0, 0.9, 0, 0.62, 50, 130 * rs, 1.4, 3.6, 0.2, 0.09, GRAVITY, 0.25, 34, 17, 5, 22, 5, 0.6); spray(SPARK, 90 * s, x, y + 1, z, 0, 0.9, 0, 0.6, 40, 120 * rs, 1.2, 3, 0.16, 0.08, GRAVITY, 0.3, 6, 30, 26, 14, 6, 2);
    if (onGround) dustRing(x, z, 4, 22, 95 * rs, 4 * s, 15 * s, 5, STREET, 0.85); rubble(26, x, y + 1, z, -ix * 12, 26, -iz * 12, 26, 0.3, 1.2, [LUMP, PANEL, BEAM, LUMP], [0.3, 0.29, 0.28]);
    litter(PAPER, 34, x, y + 6, z, 0, 26, 0, 24, 0.4, [1.5, 0.92, 0.24]); panes(16, x, y + 5, z, 0, 22, 0, 24, 0.3, 1); embers(60, x, y + 4, z, 22 * s, 14); burn(x, field.top(x, z), z, 5 * s); later(0.35, () => spikes(5, x, y, z, 50, 2, 3, tint, 0.7, 1.4));
  };

  const explode = (e: Extract<SimEvent, { t: 'explosion' }>, lastBig: number) => {
    const [x, y, z] = e.pos, s = e.radius / 48, low = st.low;
    switch (e.kind) {
      case 'satellite': if (st.time - lastSat > 0.12) vacuumBurst(x, y, z, Math.min(1.8, Math.max(0.5, e.radius / 18)), 0, 0, 0); break;
      case 'crashbreaker': case 'impact': if (st.time - lastBig < 0.15) break; detonate(x, y, z, s, 0, 8, 0); burn(x, field.top(x, z), z, 8 * s); break;
      case 'tnt': tnt(x, y, z, e.radius); break;
      case 'reactor': reactor(x, y, z, e.radius); break;
      case 'fuel': fuel(x, y, z, e.radius); break;
      case 'orbital': orbital(x, y, z, e.radius); break;
      case 'tank': { // towering mushroom: hot core column, late cap, then a pool fire for the rest of the night
        detonate(x, y, z, s * 1.0, 0, 10, 0, { life: 4.8, rise: 1.7, heat: 1.12, smoke: 0.8 }); const v = S.vortex({ x, y: y + 22 * s, z, rise: 38 * s, R: 17 * s, core: 12 * s, spin: 22 * s, grow: 4.5 * s, life: 11 });
        for (let i = 0, n = low ? 7 : 18; i < n; i++) { const a = rnd(0, TAU), r = rnd(4, 24) * s, o = fireball(x + Math.cos(a) * r, y + rnd(8, 26) * s, z + Math.sin(a) * r, Math.cos(a) * rnd(2, 9), rnd(26, 46) * Math.sqrt(s), Math.sin(a) * rnd(2, 9), rnd(22, 34) * s * (0.7 + (i / n) * 0.5), rnd(4.4, 6), 1.28, i * 0.05, 1.8); if (o >= 0) { d[o + P.DRAG] = 0.75; d[o + P.VTX] = v; } }
        for (let i = 0, n = low ? 7 : 20; i < n; i++) { const a = (i / n) * TAU * 5, r = rnd(8, 26) * s, k = rnd(0.03, 0.05), m = puff(x + Math.cos(a) * r, y + rnd(20, 50) * s, z + Math.sin(a) * r, 0, rnd(20, 34) * s, 0, 14 * s, rnd(32, 46) * s, rnd(14, 22), k * 1.06, k, k * 0.94, 0.95, rnd(0.9, 2.4), 1.2); if (m >= 0) { d[m + P.VTX] = v; d[m + P.DRAG] = 0.22; d[m + P.WIND] = 1.3; d[m + P.FADEIN] = 0.07; d[m + P.FADEOUT] = 0.5; d[m + P.TURB] = 0.8; } }
        const stem = emitter(E.Stem, x, y, z, 0, 0, 0, 8 * s, 4); stem.ref = v + 0.5; stem.r = 0.25; light(x, y + 45 * s, z, 80000 * s * s, 4.5, 1, 0.45, 0.14, 1.4); burn(x, 0, z, 13 * Math.min(1.2, s)); rubble(24, x, y + 4, z, 0, 26, 0, 26, 0.5, 2.2, [PANEL, PANEL, BEAM], [0.5, 0.5, 0.48]); break; }
      case 'gas': detonate(x, y, z, s * 0.95, 0, 6, 0, { heat: 1.18, life: 3.5, smoke: 0.8 }); for (let i = 0; i < 2; i++) { const a = rnd(0, TAU); emitter(E.Jet, x, y + 3, z, Math.cos(a) * 45, 14, Math.sin(a) * 45, 6 * s, 1.4); } burn(x, field.top(x, z) > y ? y : 0, z, 7 * s); break;
      case 'propane': detonate(x, y, z, s, 0, 8, 0, { heat: 1.2, life: 3, smoke: 0.5 }); for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), k = i ? 38 : 8; emitter(E.Jet, x, y + 1.5, z, Math.cos(a) * k, i ? rnd(6, 26) : 60, Math.sin(a) * k, 4.5 * s, rnd(1.2, 2.4)); } burn(x, 0, z, 4 * s); break;
      case 'vehicle': { const k = Math.min(0.8, 0.2 + e.radius * 0.019);
        glow(P.FLARE, x, y + 1, z, 60 * k, 90 * k, 0.12, 26, 19, 12); glow(P.GLOW, x, y + 2, z, 50 * k, 90 * k, 0.5, 5, 2.1, 0.6); light(x, y + 5, z, 60000 * k * k, 1.6); jolt(x, y, z, 0.45, 90, 0.3); wave(x, y, z, 240, 0.35, 0.45); front(x, y + 1, z, 70 * k + 12, 300, 200, 0.16, 0.6, 1.5);
        for (let i = low ? 4 : 8; i > 0; i--) { const a = rnd(0, TAU), v = rnd(4, 26) * Math.sqrt(k); fireball(x + rnd(-2, 2), y + rnd(1, 3), z + rnd(-2, 2), Math.cos(a) * v, rnd(6, 24) * Math.sqrt(k), Math.sin(a) * v, rnd(19, 32) * k, rnd(2.2, 3.5), 1.18, i > 4 ? rnd(0, 0.15) : 0, 1.4); }
        for (let i = low ? 2 : 6; i > 0; i--) { const c = rnd(0.03, 0.05), o = puff(x + rnd(-2, 2), y + 5, z + rnd(-2, 2), rnd(-3, 3), rnd(6, 12), rnd(-3, 3), 12 * k, rnd(20, 31) * k, rnd(7, 12), c, c, c, 0.85, rnd(0.6, 2)); if (o >= 0) { d[o + P.BUOY] = 2; d[o + P.FADEOUT] = 0.5; } }
        dustRing(x, z, 3, 9, 30, 3, 10, 3, STREET, 0.5); sparks(130 * Math.sqrt(k), x, y + 1, z, 0, 0.6, 0, 0.85, 95, 1.9, 0.14); embers(30, x, y + 2, z, 8, 9); trailers(4, x, y + 1, z, 36, 1.1); rubble(7, x, y + 1, z, 0, 15, 0, 14, 0.3, 1.1, [PANEL, PANEL, BEAM], [0.12, 0.12, 0.13], 1); rubble(2, x, y + 0.5, z, 0, 9, 0, 17, 0.4, 0.42, [WHEEL], [0.1, 0.1, 0.1], 1); panes(6, x, y + 1.5, z, 0, 8, 0, 12, 0.1, 0.35, 1); break; }
      case 'transformer': {
        const zap = (k: number) => { const X = x + rnd(-3, 3), Y = y + rnd(1, 5), Z = z + rnd(-3, 3); for (let i = 3; i > 0; i--) { const o = glow(P.ARC, X + rnd(-3, 3), Y + rnd(-2, 3), Z + rnd(-3, 3), rnd(9, 17) * k, rnd(9, 17) * k, rnd(0.14, 0.34), 7, 13, 30, 0.6); if (o >= 0) { d[o + P.ROT] = rnd(-3, 3); d[o + P.SEED] = Math.random(); } } glow(P.FLARE, X, Y, Z, 40 * k, 62 * k, 0.13, 12, 20, 32); light(X, Y, Z, 50000 * k * k, 0.3, 0.45, 0.72, 1.2, 1); spray(SPARK, 70 * k, X, Y, Z, 0, 0.6, 0, 0.8, 8, 60, 0.7, 2.2, 0.11, 0.05, GRAVITY, 0.8, 20, 28, 38, 22, 10, 3); jolt(X, Y, Z, 0.2 * k, 100, 0.25 * k); };
        zap(1.2); glow(P.GLOW, x, y + 4, z, 70, 150, 0.9, 1.0, 7.5, 2.6); light(x, y + 8, z, 80000, 1.1, 0.25, 1, 0.45, 1.6); for (const t of [0.12, 0.27, 0.45, 0.8, 1.3, 2.1]) later(t + rnd(0, 0.08), () => zap(rnd(0.5, 1)));
        for (let i = 5; i > 0; i--) fireball(x + rnd(-2, 2), y + 2, z + rnd(-2, 2), rnd(-9, 9), rnd(6, 16), rnd(-9, 9), rnd(8, 13), rnd(1.6, 2.6), 0.95, rnd(0.05, 0.25));
        for (let i = low ? 3 : 7; i > 0; i--) { const k = rnd(0.05, 0.08), o = puff(x + rnd(-3, 3), y + rnd(3, 8), z + rnd(-3, 3), rnd(-2, 2), rnd(5, 9), rnd(-2, 2), 4, rnd(12, 19), rnd(6, 11), k, k, k * 1.05, 0.8, rnd(0.3, 2.4)); if (o >= 0) d[o + P.BUOY] = 1.4; } burn(x, 1, z, 3.5); break; }
      case 'fireworks': {
        detonate(x, y, z, s * 0.75, 0, 8, 0, { heat: 1.05, sparks: 1.6 }); burn(x, 0, z, 8 * s);
        for (let i = Math.round((e.radius > 30 ? 44 : 12) * Math.min(1, st.q + 0.2)); i > 0; i--) later(0.1 + 5.5 * Math.random() ** 1.4, () => { const c = HUES[(Math.random() * HUES.length) | 0], X = x + rnd(-26, 26), Y = y + rnd(2, 34), Z = z + rnd(-20, 20), k = Math.random();
          if (k < 0.35) { glow(P.FLARE, X, Y, Z, 22, 40, 0.14, c[0], c[1], c[2]); spray(k < 0.15 ? CRACKLE : SPARK, 90, X, Y, Z, 0, 0.25, 0, 0.95, 30, 84, 0.9, 2, 0.42, 0.13, 8, 1.4, c[0], c[1], c[2], 20, 12, 5); light(X, Y, Z, 42000, 0.7, c[0] / 26, c[1] / 26, c[2] / 26); }
          else { const a = rnd(0, TAU), e2 = emitter(E.Shell, X, 3, Z, Math.cos(a) * rnd(8, 62), rnd(24, 78), Math.sin(a) * rnd(8, 62), rnd(0.45, 0.8), rnd(0.6, 1.7)); e2.r = Math.random(); } });
        for (let i = 9; i > 0; i--) { const c = HUES[i % HUES.length], o = puff(x + rnd(-20, 20), y + rnd(2, 12), z + rnd(-14, 14), rnd(-8, 8), rnd(6, 14), rnd(-8, 8), 9, rnd(24, 38), rnd(7, 11), 0.12 + c[0] * 0.013, 0.12 + c[1] * 0.013, 0.12 + c[2] * 0.013, 0.7, rnd(0.2, 2)); if (o >= 0) d[o + P.BUOY] = 1.5; } break; }
      case 'mint': light(x, y, z, 60000, 0.9, 0.5, 1, 0.85); jolt(x, y, z, 0.45, 160, 0.3); wave(x, y, z, 320, 0.5, 0.7); front(x, y, z, 150, 420, 260, 0.5, 0.4, 2, [0.4, 1, 0.8]); break; // the craft itself comes apart in city/oddCraft.ts
      // 'lunar' and 'core' belong to the Moon module, which draws its own.
    }
  };
  /** Anything hit in orbit or in the air. */
  const knock = (e: Extract<SimEvent, { t: 'satellite' | 'airborne' }>) => {
    const [x, y, z] = e.pos;
    if (!st.ground) { if (st.time - lastSat > 0.12) vacuumBurst(x, y, z, Math.min(1.7, 0.6 + layout.satellites[e.id]?.r / 26 || 1), e.vel[0] * 0.05, e.vel[1] * 0.05, e.vel[2] * 0.05); return; }
    const r = layout.airborne[e.id]?.r ?? 8, s = r / 24; if (s > 0.8) detonate(x, y, z, 0.6, e.vel[0] * 0.15, e.vel[1] * 0.1, e.vel[2] * 0.15, { ring: 0, trail: 1.4, front: 0.6 }); else { sparks(70, x, y, z, 0, 0, 0, 1, 50, 1.3); fireball(x, y, z, e.vel[0] * 0.2, 0, e.vel[2] * 0.2, 11, 1.4, 1); light(x, y, z, 26000, 0.7); }
    rubble(14 * s + 4, x, y, z, e.vel[0] * 0.3, e.vel[1] * 0.3, e.vel[2] * 0.3, 12, 0.3, 1.4, [PANEL, BEAM], [0.6, 0.6, 0.62]);
  };
  return { explode, knock, starBurst, splash, incoming, reset() { lastSat = -9; } };
}
