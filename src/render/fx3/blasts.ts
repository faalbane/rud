/** One recipe per kind of explosion, each with its own silhouette and colour: a first frame (flash, pressure wave), a body, an aftermath. You can tell from across town what just went up. */
import { GRAVITY, WATER_Y } from '../../config.ts';
import type { PlaceLayout, SimEvent } from '../../types.ts';
import { LOOK } from './cloud.ts';
import { ANGLE, BRICK, LUMP, ROD, SHEET, SLAB, SPLINTER } from './pieces.ts';
import { E, type Kit, type RGB, rnd, SOIL, SOOT, STEAM, STREET, TAU } from './kit.ts';
import { CRACKLE, EMBER, GLINT, SPARK } from './streaks.ts';

/** Firework colours. */
export const HUES: readonly RGB[] = [[26, 3.2, 1.6], [4, 9, 28], [28, 15, 3.5], [3, 24, 6], [20, 4, 24], [22, 22, 24], [2.5, 20, 22]];
const HOT: RGB = [18, 9.5, 2.2], DULL: RGB = [8, 2.1, 0.22], PALE: RGB = [0.62, 0.58, 0.52];

export function makeBlasts(kit: Kit) {
  const { S, K, st, ground, later, light, jolt, wave, front, emitter, tint, fireball, lobe, mushroom, puff, billow, glow, spray, sparks, embers, drops, grit, rubble, panes, papers, skirt, spikes, burn, trails, detonate } = kit; let lastSat = -9;
  /** Direction the last piece of satellite came in from. */
  const incoming: [number, number, number] = [0, -1, 0];

  const gas = (x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): ReturnType<typeof fireball> => { const p = fireball(x, y, z, vx, vy, vz, size, life, 1.05); if (p) { p.drag = 0.25; p.f1 = 0.55; p.fadeOut = 0.3; p.soft = 0.4; } return p; };
  /** Nothing rolls up in a vacuum: a flash, a thin ball of gas that is gone at once, and splinters that fly straight for ever. */
  const vacuum = (x: number, y: number, z: number, s: number, vx: number, vy: number, vz: number): void => {
    lastSat = st.time; glow(LOOK.flare, x, y, z, 62 * s, 100 * s, 0.18, 24, 23, 24); glow(LOOK.glow, x, y, z, 24 * s, 110 * s, 0.55, 2.6, 2.0, 2.4); light(x, y, z, 60000 * s * s, 1.0, 1, 0.8, 0.62); jolt(x, y, z, 0.55, 160, 0.4); wave(x, y, z, 190, 0.6, 0.6);
    for (let i = st.low ? 2 : 4; i > 0; i--) gas(x + rnd(-3, 3), y + rnd(-3, 3), z + rnd(-3, 3), vx * 0.5 + rnd(-24, 24) * s, vy * 0.5 + rnd(-24, 24) * s, vz * 0.5 + rnd(-24, 24) * s, rnd(9, 16) * s, rnd(0.8, 1.3));
    const g = (n: number, v: number, w: number, c: RGB, l: number): void => spray(GLINT, n, x, y, z, vx * 0.004, vy * 0.004, vz * 0.004, 0.9, v * 0.2, v, l * 0.5, l, w, 0.05, 0, 0.05, c, c);
    g(200 * s, 130, 0.3, [18, 15, 10], 3.5); g(110 * s, 70, 0.42, [13, 15, 18], 4.5); spray(SPARK, 140 * s, x, y, z, 0, 0, 0, 1, 40, 230, 0.5, 1.6, 0.22, 0.09, 0, 0.1, HOT, DULL);
  };
  /** A satellite met at orbital speed. What it was flies on with the ship, only a little slower: the cloud hangs before the nose for a moment and then comes past the lens, piece by piece. The flash stays smaller than the picture. */
  const smash = (x: number, y: number, z: number, vx: number, vy: number, vz: number, s: number): void => {
    lastSat = st.time; const ride = (p: { vx: number; vy: number; vz: number; drag: number } | null): void => { if (p) { p.vx += vx; p.vy += vy; p.vz += vz; p.drag = 0; } };
    ride(glow(LOOK.flare, x, y, z, 17 * s, 30 * s, 0.24, 13, 12, 11)); ride(glow(LOOK.glow, x, y, z, 9 * s, 42 * s, 0.55, 1.8, 1.25, 0.95)); light(x, y, z, 26000 * s * s, 0.8, 1, 0.8, 0.62); jolt(x, y, z, 0.55, 160, 0.15); wave(x, y, z, 190, 0.6, 0.6);
    for (let i = st.low ? 2 : 4; i > 0; i--) ride(gas(x + rnd(-3, 3), y + rnd(-3, 3), z + rnd(-3, 3), rnd(-22, 22) * s, rnd(-22, 22) * s, rnd(-22, 22) * s, rnd(5, 9) * s, rnd(0.6, 1.0)));
    const g = (kind: number, n: number, v0: number, v1: number, w: number, c: RGB, e: RGB, l: number, trail: number): void => { for (let i = Math.round(n * s * st.q); i > 0; i--) { const u = rnd(-1, 1), t = rnd(0, TAU), q = Math.sqrt(1 - u * u), m = Math.random(), v = v0 + (v1 - v0) * m * m, h = Math.random(), k = 0.1 + 2 * h * h * h; K.add(kind, x, y, z, vx + Math.cos(t) * q * v, vy + u * v, vz + Math.sin(t) * q * v, rnd(l * 0.5, l), w * (0.5 + h), trail, 0, 0, c[0] * k, c[1] * k, c[2] * k, e[0] * k, e[1] * k, e[2] * k, 0); } };
    g(GLINT, 190, 10, 90, 0.26, [18, 15, 10], [18, 15, 10], 2.4, 0.004); g(GLINT, 110, 6, 50, 0.36, [13, 15, 18], [13, 15, 18], 3.0, 0.004); g(SPARK, 150, 30, 190, 0.2, HOT, DULL, 1.1, 0.006);
  };
  const star = (x: number, y: number, z: number, hue: number, s: number): void => {
    const i = Math.floor((((hue % 1) + 1) % 1) * HUES.length), A = HUES[i], B = HUES[(i + 3) % HUES.length], kind = (Math.random() * 5) | 0, sh = (n: number, k: number, v0: number, v1: number, l: number, w: number, tr: number, gr: number, dr: number, c: RGB, e: RGB, delay = 0): void => spray(k, n, x, y, z, 0, 0, 0, 1, v0 * s, v1 * s, l * 0.85, l, w, tr, gr, dr, c, e, delay);
    glow(LOOK.flare, x, y, z, 12 * s, 20 * s, 0.10, 14, 13, 12); glow(LOOK.glow, x, y, z, 40 * s, 66 * s, 0.7, A[0] * 0.035, A[1] * 0.035, A[2] * 0.035, 0.05); light(x, y, z, 14000 * s * s, 1.1, A[0] / 26, A[1] / 26, A[2] / 26); jolt(x, y, z, 0.12, 120, 0.1);
    if (kind === 0) { sh(170, SPARK, 90, 98, 2.3, 0.42, 0.16, 6, 1.5, A, B); sh(70, SPARK, 45, 50, 1.9, 0.38, 0.14, 6, 1.5, B, A); } else if (kind === 1) sh(150, SPARK, 60, 82, 5, 0.36, 0.95, 7, 1.05, [22, 12, 3.4], [12, 4, 0.6]);
    else if (kind === 2) { sh(90, SPARK, 80, 92, 1.7, 0.36, 0.3, 6, 1.4, [26, 16, 6], [18, 8, 2]); sh(160, CRACKLE, 60, 92, 2.6, 0.5, 0.03, 6, 1.4, [24, 22, 18], [26, 22, 16], 0.5); }
    else if (kind === 3) { for (let j = 11; j > 0; j--) { const a = (j / 11) * TAU, v = rnd(66, 88) * s; for (let k = 0; k < 7; k++) K.add(SPARK, x, y, z, Math.cos(a) * v + rnd(-3, 3), rnd(20, 52) * s, Math.sin(a) * v + rnd(-3, 3), rnd(2.4, 3.4), 0.5, 0.55, 13, 0.9, 26, 14, 4, A[0], A[1], A[2]); } sh(60, CRACKLE, 20, 34, 2.2, 0.5, 0.05, 6, 1.4, B, B); } else sh(250, SPARK, 70, 98, 2.8, 0.36, 0.45, 6.5, 1.35, A, [22, 18, 14]);
    for (let j = 2; j > 0; j--) { const p = puff(x + rnd(-7, 7), y + rnd(-7, 7), z + rnd(-7, 7), rnd(-4, 4), rnd(-3, 1), rnd(-4, 4), 7 * s, rnd(15, 22) * s, rnd(4, 6), PALE, 0.5); if (p) p.soft = 0.7; }
  };
  const splash = (x: number, z: number, s: number): void => {
    const y = WATER_Y; for (let i = st.low ? 1 : 2; i >= 0; i--) { const p = S.add(LOOK.water, x + rnd(-3, 3) * s * i, y, z + rnd(-3, 3) * s * i, 0, 0, 0, rnd(9, 12) * s, rnd(12, 15) * s, rnd(2.6, 3.4) * Math.sqrt(s), 1.6); if (p) { tint(p, [0.80, 0.84, 0.86]); p.aspect = i ? rnd(0.7, 1) : rnd(1.15, 1.4); p.age = -0.10 * i; p.fadeOut = 0.8; p.erode = 0.7; p.drag = 0; p.fadeIn = 0.01; } }
    for (let i = st.low ? 3 : 6; i > 0; i--) { const a = rnd(0, TAU), v = rnd(8, 18) * s, p = billow(x + Math.cos(a) * 3 * s, z + Math.sin(a) * 3 * s, Math.cos(a) * v, Math.sin(a) * v, 4 * s, rnd(9, 13) * s, rnd(2.5, 4.5), [0.74, 0.78, 0.80], 0.55, 0.2); if (p) { p.y = y; p.soft = 0.8; p.aspect = 0.5; } }
    drops(420 * s, x, y + 1, z, 0, 1, 0, 0.4, 52 * Math.sqrt(s), 3.6, 0.22, 4 * s); jolt(x, y, z, 0.35 * s, 140);
  };
  /** Windows letting go up and down the street as a front reaches them. */
  const windows = (l: PlaceLayout | null, x: number, z: number, reach: number, n: number, speed: number): void => {
    if (!l) return; const near = l.structures.filter((s) => (s.mat === 'glass' || s.mat === 'concrete' || s.mat === 'brick') && s.ny > 2 && (s.x - x) ** 2 + (s.z - z) ** 2 < reach * reach && ground.top(s.x, s.z) > 6); if (!near.length) return;
    for (n = Math.round(n * st.q); n > 0; n--) {
      const s = near[(Math.random() * near.length) | 0], c = Math.cos(s.yaw), q = Math.sin(s.yaw), hx = s.nx * s.sx * 0.5, hz = s.nz * s.sz * 0.5, dx = x - s.x, dz = z - s.z, lx = dx * c - dz * q, lz = dx * q + dz * c, side = Math.random() < Math.abs(lx) / (Math.abs(lx) + Math.abs(lz) + 1e-3), u = side ? Math.sign(lx) * (hx + 0.5) : rnd(-hx, hx), v = side ? rnd(-hz, hz) : Math.sign(lz) * (hz + 0.5);
      const X = s.x + u * c + v * q, Z = s.z - u * q + v * c, Y = Math.min(ground.top(s.x, s.z) - 1, s.y + rnd(3, s.ny * s.sy)), t = (Math.hypot(X - x, Z - z) + 1) / speed, ox = side ? Math.sign(lx) * c : Math.sign(lz) * q, oz = side ? -Math.sign(lx) * q : Math.sign(lz) * c; if (Y < 3) continue;
      later(t, () => { panes(5, X, Y, Z, ox * 5, 0, oz * 5, 2, 0.1, 0.9, 1.2); kit.glitter(7, X, Y, Z, ox * 60, 0, oz * 60, 9, 1.8, 0.09); });
    }
  };

  /** High explosive: no rolling fire. A white crack, a shell of fog, straight fingers of dirt, a disc of dust that stays on the ground, and the stock going off in the rubble. */
  const tnt = (l: PlaceLayout | null, x: number, y: number, z: number, R: number): void => {
    const s = R / 60, small = R < 24, low = st.low, rs = Math.sqrt(s); y = Math.max(y, ground.land(x, z) + 2); if (!small) S.sweep(x, y + 6, z, R * 1.5, 80);
    glow(LOOK.flare, x, y + 2, z, 60 * s, 84 * s, 0.06, 26, 25, 24); glow(LOOK.glow, x, y + 3, z, 36 * s, 62 * s, 0.14, 5, 4.7, 4.3); light(x, y + 10 * s + 3, z, 70000 * s * s, 0.10, 1, 0.95, 0.9, 8 * s); light(x, y + 10 * s + 3, z, 26000 * s * s, 0.6, 1, 0.76, 0.46, 10 * s); jolt(x, y, z, small ? 0.35 : 1, 260 * s, Math.min(1, 1.2 * s)); wave(x, y, z, 430, 0.5, Math.min(1, 0.5 + s));
    front(x, y, z, small ? 60 : 300 * s, 520, 300, small ? 0 : 0.3, small ? 0.6 : 1.1, 2, [1, 0.92, 0.8]);
    for (let i = small ? 2 : 5; i > 0; i--) { const a = rnd(0, TAU), e = rnd(0, 1.2), p = lobe(fireball(x, y + 3 * s, z, 0, 0, 0, rnd(15, 21) * s, rnd(1.5, 2.2), 1.5, 0, 2), Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), i > 4 ? 2 : rnd(8, 15) * s, 6); if (p) { p.cool = 0.8; p.heat *= 1.4; tint(p, SOIL); } } // the fire is over almost before it began
    spikes(small ? 5 : 11, x, y, z, 68 * rs, 4.2 * rs, small ? 2.6 : 5, SOIL, 0.15, 1.4, 0, 0, 1.2); if (small) { sparks(60, x, y, z, 0, 0.6, 0, 0.9, 80, 1.2, 0.1); rubble(8, x, y, z, 0, 14, 0, 16, 0.3, 0.7, [SPLINTER, SPLINTER, BRICK], [0.45, 0.32, 0.2]); burn(x, ground.top(x, z), z, 1.8); return; }
    for (let i = low ? 3 : 8; i > 0; i--) { const a = rnd(0, TAU), p = puff(x + rnd(-6, 6) * s, y + rnd(0, 8), z + rnd(-6, 6) * s, Math.cos(a) * rnd(3, 16) * s, rnd(20, 70) * s, Math.sin(a) * rnd(3, 16) * s, 7 * s, rnd(15, 22) * s, rnd(7, 11), SOIL, 0.95, rnd(0, 0.1), 1.2); if (p) { p.drag = 2.4; p.buoy = 0.9; p.grow = 7; } }
    windows(l, x, z, 190, 34, 420); skirt(x, z, 6, 13, 118 * rs, 6 * s, 20 * s, 7.5, [0.40, 0.33, 0.26], 0.95); skirt(x, z, 10 * s, 9, 62 * rs, 8 * s, 24 * s, 9, [0.36, 0.29, 0.22], 0.95, 0.15);
    rubble(120, x, y, z, 0, 26, 0, 42 * rs, 0.2, 0.95, [BRICK, BRICK, BRICK, SPLINTER, SPLINTER, ANGLE, LUMP], [0.24, 0.13, 0.095]); papers(20, x, y + 6, z, 0, 20, 0, 24); sparks(420 * s, x, y + 2, z, 0, 0.35, 0, 0.95, 240, 1.5, 0.14, 12 * s); grit(320 * s, x, y + 1, z, 0, 0.8, 0, 0.8, 120 * rs, 3.4, [0.12, 0.09, 0.07], 0.2); embers(50, x, y + 4, z, 30 * s, 3); burn(x, ground.land(x, z), z, 6 * s);
    for (let i = low ? 4 : 9; i > 0; i--) later(0.3 + 3.6 * Math.random() ** 1.3, () => { // sticks that missed the main event
      const a = rnd(0, TAU), r = rnd(4, 36) * s, X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r, Y = ground.top(X, Z) + rnd(1, 5); glow(LOOK.flare, X, Y, Z, 7, 11, 0.06, 20, 16, 10); light(X, Y + 2, Z, 5000, 0.25, 1, 0.8, 0.5); spray(CRACKLE, 34, X, Y, Z, 0, 0.7, 0, 0.8, 14, 60, 0.5, 1.3, 0.14, 0.04, GRAVITY, 0.9, [30, 24, 14], [22, 9, 2]); const p = puff(X, Y, Z, 0, 9, 0, 1.6, rnd(5, 8), 2.4, SOIL, 0.85); if (p) { p.drag = 2; p.grow = 6; } });
  };
  /** The big one: two flashes, a climbing ring of fire on a stem, steam from everything that was wet, and a crater that keeps glowing the wrong colour. */
  const reactor = (l: PlaceLayout | null, x: number, y: number, z: number, R: number): void => {
    const s = R / 120, low = st.low, g = ground.land(x, z); y = Math.max(y, g + 6); S.sweep(x, y + 20 * s, z, 210 * s, 120); glow(LOOK.flare, x, y, z, 100 * s, 140 * s, 0.07, 12, 21, 20); glow(LOOK.glow, x, y, z, 70 * s, 120 * s, 0.16, 1, 3.4, 3.1); light(x, y + 30, z, 160000 * s, 0.12, 0.5, 1, 0.92, 30); jolt(x, y, z, 1, 900, 1); wave(x, y, z, 420, 1, 1); front(x, y, z, 640 * s, 430, 185, 0.8, 1.1, 4, [0.75, 0.9, 0.8]);
    for (let i = low ? 2 : 3; i > 0; i--) { const a = rnd(0, TAU), p = fireball(x + Math.cos(a) * 6, y + rnd(2, 10), z + Math.sin(a) * 6, Math.cos(a) * rnd(5, 18), rnd(8, 26), Math.sin(a) * rnd(5, 18), rnd(16, 24) * s, rnd(2.6, 3.6), 1.2, 0, 2); if (p) { p.hue = 1; p.f0 = 0.03; } }
    spikes(6, x, y, z, 70 * s, 4.4 * s, 3.4, STREET, 0.25, 1.3, 0, 0, 1); rubble(150, x, y + 6, z, 0, 40, 0, 50, 0.3, 2.4, [SLAB, SLAB, LUMP, ROD, ANGLE, LUMP], [0.42, 0.40, 0.37]); spray(SPARK, 240, x, y + 4, z, 0, 0.7, 0, 0.8, 40, 260, 1.2, 3.4, 0.2, 0.07, GRAVITY, 0.5, [6, 28, 24], [2, 12, 9], 0, 16); windows(l, x, z, 420, 80, 300); emitter(E.Core, x, g + 3, z, 0, 0, 0, 20 * s, 1e9);
    later(0.13, () => { // the second flash lasts, and brings the fire with it
      glow(LOOK.flare, x, y + 14, z, 110 * s, 170 * s, 0.09, 16, 12, 8); glow(LOOK.glow, x, y + 20, z, 90 * s, 170 * s, 0.6, 2.2, 1.1, 0.4); light(x, y + 60 * s, z, 110000 * s * s, 4, 1, 0.56, 0.24, 50 * s); light(x, y + 130 * s, z, 70000 * s * s, 8, 1, 0.45, 0.16, 60 * s); jolt(x, y, z, 1, 900, 1); wave(x, y, z, 330, 1.2, 1); front(x, y, z, 420 * s, 290, 150, 0, 0.8, 1.6, [1, 0.6, 0.3], 0.1);
      const m = mushroom(x, z, 104 * s, 17, 1.2); if (m) { m.grow = 1.4; m.s0 = 62 * s; m.pace = 0.8; } const m2 = mushroom(x + 14 * s, z + 6 * s, 78 * s, 15, 1.1, 0.25); if (m2) { m2.s0 = 46 * s; m2.pace = 0.8; }
      for (let i = 0, n = low ? 5 : 9; i < n; i++) { const a = (i / n) * TAU + rnd(-0.1, 0.1), p = billow(x + Math.cos(a) * 30 * s, z + Math.sin(a) * 30 * s, Math.cos(a) * rnd(30, 52) * s, Math.sin(a) * rnd(30, 52) * s, 20 * s, rnd(42, 60) * s, rnd(11, 17), STEAM, 0.95, 0, 1.4); if (p) p.aspect = rnd(0.7, 0.95); } // steam round the foot
      skirt(x, z, 40 * s, 15, 145 * s, 14 * s, 46 * s, 12, STREET, 0.95); trails(low ? 4 : 10, x, y + 10, z, 105 * s, 1.8); embers(120, x, y + 20, z, 60 * s, 5); papers(40, x, y + 50, z, 0, 40, 0, 60, 30); for (let i = 0; i < 80 * st.q; i++) K.add(EMBER, x + rnd(-40, 40), y + rnd(0, 50), z + rnd(-40, 40), rnd(-24, 24), rnd(10, 60), rnd(-24, 24), rnd(4, 10), rnd(0.06, 0.13), 0.09, rnd(-1.5, 0.6), 0.6, 1.2, 9, 7, 0.4, 3, 2.4, rnd(0, 1));
    });
    for (let i = 4; i > 0; i--) { const a = (i / 4) * TAU + rnd(-0.4, 0.4), X = x + Math.cos(a) * rnd(26, 52) * s, Z = z + Math.sin(a) * rnd(26, 52) * s; burn(X, ground.land(X, Z), Z, rnd(5, 8)); }
  };
  /** A puddle catching: fire that rolls outwards along the ground and barely gets off it. */
  const fuel = (x: number, y: number, z: number, R: number): void => {
    const n = st.low ? 3 : 5; light(x, y + 5, z, 1300 * R, 1.6, 1, 0.45, 0.13, R); jolt(x, y, z, 0.3, 80, 0.1); glow(LOOK.glow, x, y + 2, z, R * 1.2, R * 2, 0.35, 2.4, 0.9, 0.2);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rnd(-0.3, 0.3), v = R * rnd(0.6, 1.3), p = fireball(x + Math.cos(a) * R * 0.15, y + 1.5, z + Math.sin(a) * R * 0.15, Math.cos(a) * v, rnd(1, 4), Math.sin(a) * v, R * rnd(0.5, 0.75), rnd(2.4, 3.6), rnd(1, 1.2), rnd(0, 0.25), 1.2); if (p) { p.aspect = rnd(0.6, 0.8); p.rot = rnd(-0.25, 0.25); } }
    for (let i = st.low ? 1 : 3; i > 0; i--) { const p = puff(x + rnd(-0.5, 0.5) * R, y + 4, z + rnd(-0.5, 0.5) * R, rnd(-2, 2), rnd(5, 9), rnd(-2, 2), R * 0.4, R * rnd(0.9, 1.3), rnd(6, 10), SOOT, 0.9, rnd(0.4, 1.4)); if (p) p.buoy = 1.6; } sparks(26, x, y + 0.5, z, 0, 0.7, 0, 0.8, 24, 1.1, 0.07); embers(26, x, y + 1, z, R * 0.7, 7);
  };
  /** Something the size of a van arriving at Mach 1: a glassy flash, then the ground stands up in a cone and falls back down. */
  const orbital = (x: number, y: number, z: number, R: number): void => {
    const s = R / 30, low = st.low, [ix, , iz] = incoming, rs = Math.sqrt(s), flat = y - ground.top(x, z) < 14, c = flat ? SOIL : STREET; glow(LOOK.flare, x, y, z, 50 * s, 74 * s, 0.07, 15, 22, 25); glow(LOOK.glow, x, y + 2, z, 40 * s, 90 * s, 0.35, 2.6, 5, 5.5); light(x, y + 8, z, 45000 * s * s, 0.2, 0.6, 0.95, 1.1); light(x, y + 6, z, 13000 * s * s, 1.3, 1, 0.68, 0.40); jolt(x, y, z, 0.85, 240, 0.5); wave(x, y, z, 380, 0.6, 0.8); front(x, y, z, 180 * s, 460, 270, 0.4, 1, 2, [0.7, 0.95, 1]);
    for (let i = low ? 2 : 4; i > 0; i--) { const a = rnd(0, TAU), v = rnd(14, 44) * s, p = fireball(x, y + 2, z, Math.cos(a) * v - ix * 14, rnd(4, 30) * s, Math.sin(a) * v - iz * 14, rnd(10, 16) * s, rnd(1.8, 2.8), 1.25, 0, 1.6); if (p) { p.drag = 2.6; p.cool = 0.5; tint(p, c, 0.8); } }
    spikes(low ? 7 : 13, x, y + 1, z, 34 * rs, 3 * s, 4, c, 0.85, 1.2, -ix * 0.25, -iz * 0.25); const w = S.add(LOOK.water, x, ground.land(x, z), z, 0, 0, 0, 12 * s, 15 * s, 3.4, 1.4); if (w) { tint(w, c, 1.05); w.aspect = 1.1; w.fadeOut = 0.75; w.drag = 0; } // the curtain is thrown, not blown: gravity gets it back
    grit(360 * s, x, y + 1, z, -ix * 0.3, 1, -iz * 0.3, 0.6, 105 * rs, 3.8, [0.13, 0.10, 0.07], 0.2); spray(SPARK, 240 * s, x, y + 1, z, 0, 0.9, 0, 0.62, 50, 130 * rs, 1.4, 3.6, 0.2, 0.09, GRAVITY, 0.25, HOT, DULL); spray(SPARK, 80 * s, x, y + 1, z, 0, 0.9, 0, 0.6, 40, 120 * rs, 1.2, 3, 0.16, 0.08, GRAVITY, 0.3, [6, 30, 26], [14, 6, 2]);
    if (flat) skirt(x, z, 4, 9, 88 * rs, 5 * s, 17 * s, 5.5, STREET, 0.9); rubble(34, x, y + 1, z, -ix * 12, 26, -iz * 12, 26, 0.3, 1.2, [LUMP, SHEET, ANGLE, LUMP], [0.3, 0.29, 0.28]); papers(16, x, y + 6, z, 0, 26, 0, 24); panes(16, x, y + 5, z, 0, 22, 0, 24, 0.1, 0.8); embers(30, x, y + 4, z, 22 * s, 3); burn(x, ground.top(x, z), z, 3.5 * s);
  };
  const vehicle = (x: number, y: number, z: number, R: number): void => {
    const k = Math.min(0.8, 0.22 + R * 0.019), low = st.low; glow(LOOK.flare, x, y + 1, z, 27 * k, 38 * k, 0.07, 20, 15, 9); glow(LOOK.glow, x, y + 2, z, 30 * k, 60 * k, 0.35, 3.4, 1.5, 0.45); light(x, y + 5, z, 15000 * k * k, 1.4, 1, 0.52, 0.2, 5); jolt(x, y, z, 0.45, 90, 0.25); wave(x, y, z, 240, 0.35, 0.45); front(x, y + 1, z, 70 * k + 12, 300, 200, 0, 0.7, 1);
    fireball(x, y + 5 * k, z, 0, 7, 0, 17 * k, rnd(3.4, 4.4), 1.15, 0, 1.6); for (let i = low ? 1 : 2; i > 0; i--) { const a = rnd(0, TAU), v = rnd(6, 20) * Math.sqrt(k); fireball(x + rnd(-1, 1), y + 1, z + rnd(-1, 1), Math.cos(a) * v, rnd(6, 20) * Math.sqrt(k), Math.sin(a) * v, rnd(9, 14) * k, rnd(2.4, 3.4), 1.1, rnd(0, 0.12), 1.3); }
    for (let i = low ? 1 : 3; i > 0; i--) { const p = puff(x + rnd(-2, 2), y + 5, z + rnd(-2, 2), rnd(-2, 2), rnd(6, 11), rnd(-2, 2), 6 * k, rnd(13, 19) * k, rnd(6, 10), SOOT, 0.92, rnd(0.8, 2.2)); if (p) p.buoy = 1.8; } skirt(x, z, 2, 5, 28, 2.4, 8, 3, STREET, 0.7);
    sparks(130 * Math.sqrt(k), x, y + 1, z, 0, 0.6, 0, 0.85, 95, 1.9, 0.13); embers(30, x, y + 2, z, 8, 8); grit(60, x, y + 1, z, 0, 0.8, 0, 0.8, 50, 2, [0.1, 0.09, 0.08]); trails(2, x, y + 1, z, 32, 0.45); rubble(14, x, y + 1, z, 0, 15, 0, 14, 0.2, 1.1, [SHEET, SHEET, ANGLE], [0.10, 0.10, 0.11], 1); panes(16, x, y + 1.5, z, 0, 8, 0, 12, 0.05, 0.3, 1); burn(x, ground.land(x, z), z, 1.7);
  };
  /** 60,000 volts looking for a way home: blue-white threads, a green flash of copper, then grey smoke of burnt oil. */
  let zapped = -9, crowd = 0; const transformer = (x: number, y: number, z: number): void => {
    crowd = st.time - zapped < 1.6 && zapped <= st.time ? Math.min(4, crowd + 1) : 0; zapped = st.time; const w = 1 / (1 + 0.6 * crowd); // three on one corner share the light: it is a street with lightning in it, not a white screen
    const zap = (k: number): void => { const X = x + rnd(-3, 3), Y = y + rnd(1, 5), Z = z + rnd(-3, 3); for (let i = crowd ? 1 : 2; i >= 0; i--) { const p = glow(LOOK.arc, X + rnd(-3, 3), Y + rnd(-2, 3), Z + rnd(-3, 3), rnd(6, 12) * k, rnd(6, 12) * k, rnd(0.10, 0.22), 1.5 * w, 3 * w, 7 * w, 0.6); if (p) { p.rot = rnd(-3, 3); p.real = 0.5; } } glow(LOOK.flare, X, Y, Z, 11 * k, 16 * k, 0.06, 5 * w, 9 * w, 15 * w); light(X, Y, Z, 6500 * k * w, 0.13, 0.5, 0.75, 1.3, 3); spray(SPARK, 34 * k, X, Y, Z, 0, 0.3, 0, 0.9, 10, 44, 0.6, 1.6, 0.09, 0.07, GRAVITY, 0.5, [22, 30, 44], [26, 9, 2]); };
    zap(1.2); glow(LOOK.glow, x, y + 4, z, 20, 46, 0.4, 0.2 * w, 1.2 * w, 0.5 * w); light(x, y + 8, z, 4000 * w, 0.6, 0.25, 1, 0.45); wave(x, y, z, 300, 0.4, 0.4); jolt(x, y, z, 0.4, 90, 0.2); for (const t of crowd ? [0.14, 0.5, 1.3] : [0.12, 0.27, 0.45, 0.8, 1.3, 2.1]) later(t + rnd(0, 0.08), () => zap(rnd(0.4, 0.9)));
    fireball(x, y + 2, z, 0, 9, 0, 8, 3, 1, 0.08, 1.4); fireball(x + 2, y + 2, z - 1, 4, 12, -3, 6, 2.4, 0.95, 0.15, 1.2); for (let i = st.low ? 2 : 4; i > 0; i--) { const p = puff(x + rnd(-2, 2), y + rnd(3, 6), z + rnd(-2, 2), rnd(-2, 2), rnd(5, 9), rnd(-2, 2), 2.6, rnd(8, 12), rnd(6, 10), [0.10, 0.10, 0.11], 0.88, rnd(0.3, 2.2)); if (p) p.buoy = 1.4; } rubble(8, x, y + 2, z, 0, 8, 0, 9, 0.2, 0.8, [SHEET, ANGLE, ROD], [0.25, 0.27, 0.26], 2); burn(x, Math.max(ground.land(x, z), y - 3), z, 2.4);
  };

  const explode = (l: PlaceLayout | null, e: Extract<SimEvent, { t: 'explosion' }>, lastBig: number): void => {
    const [x, y, z] = e.pos, s = e.radius / 48, floor = ground.top(x, z), land = ground.land(x, z), far = !st.air;
    switch (e.kind) {
      case 'satellite': if (st.time - lastSat > 0.12) vacuum(x, y, z, Math.min(1.8, Math.max(0.5, e.radius / 18)), 0, 0, 0); break;
      case 'crashbreaker': case 'impact': if (st.time - lastBig < 0.15) break; if (far) { vacuum(x, y, z, s, 0, 0, 0); break; } detonate(x, y, z, s, 0, 8, 0); burn(x, floor, z, 6 * s); break;
      case 'tnt': tnt(l, x, y, z, e.radius); break; case 'reactor': reactor(l, x, y, z, e.radius); break; case 'fuel': fuel(x, y, z, e.radius); break; case 'orbital': orbital(x, y, z, e.radius); break; case 'vehicle': vehicle(x, y, z, e.radius); break; case 'transformer': transformer(x, y, z); break;
      case 'tank': { // a tank farm: the ball lets go of the ground, rolls up and climbs on a stem
        const k = Math.sqrt(s); glow(LOOK.flare, x, y, z, 48 * s, 68 * s, 0.07, 22, 17, 11); light(x, y + 16 * s, z, 30000 * s * s, 2.4, 1, 0.52, 0.18, 18 * s); light(x, y + 36 * s, z, 15000 * s * s, 5, 1, 0.46, 0.15, 24 * s); jolt(x, y, z, s, 260 * s, 0.7); wave(x, y, z, 320, 0.8, Math.min(1, s)); front(x, y, z, 200 * s, 360, 240, 0, 1, 1.2);
        const m = mushroom(x, z, 44 * s, 7.5 + k, 1.2); if (m) m.s0 = 34 * s; for (let i = st.low ? 1 : 3; i > 0; i--) { const a = rnd(0, TAU); fireball(x + Math.cos(a) * 9 * s, y + 4 * s, z + Math.sin(a) * 9 * s, Math.cos(a) * 20 * s, rnd(2, 9), Math.sin(a) * 20 * s, rnd(13, 19) * s, rnd(3, 4.4), 1.15, 0, 1.5); }
        skirt(x, z, 8 * s, 9, 60 * s, 7 * s, 22 * s, 6, STREET, 0.85); sparks(240 * s, x, y + 2, z, 0, 0.5, 0, 0.85, 130 * k, 2.4, 0.15, 12 * s); embers(60 * s, x, y + 8 * s, z, 26 * s, 4); trails(6, x, y + 3, z, 50 * k, 0.9 * s); rubble(34, x, y + 4, z, 0, 26, 0, 26, 0.4, 2.4, [SHEET, SHEET, ANGLE, ROD], [0.44, 0.44, 0.42]); burn(x, land, z, 9 * Math.min(1.2, s)); break; }
      case 'gas': detonate(x, y, z, s * 0.9, 0, 6, 0, { heat: 1.15, life: 4 }); for (let i = 0; i < 2; i++) { const a = rnd(0, TAU); emitter(E.Jet, x, y + 3, z, Math.cos(a) * 45, 14, Math.sin(a) * 45, 4 * s, 1.4); } burn(x, floor > y ? y : land, z, 5 * s); break;
      case 'propane': detonate(x, y, z, s * 0.95, 0, 8, 0, { heat: 1.2, life: 3.4 }); for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), k = i ? 38 : 8; emitter(E.Jet, x, y + 1.5, z, Math.cos(a) * k, i ? rnd(6, 26) : 60, Math.sin(a) * k, 3.2 * s, rnd(1.2, 2.4)); } rubble(10, x, y + 1, z, 0, 22, 0, 20, 0.4, 1.2, [SHEET, SHEET, ANGLE], [0.6, 0.6, 0.58], 1); burn(x, land, z, 3 * s); break;
      case 'fireworks': detonate(x, y, z, s * 0.7, 0, 8, 0, { heat: 1.05, sparks: 1.6 }); burn(x, land, z, 5 * s);
        for (let i = Math.round((e.radius > 30 ? 44 : 12) * Math.min(1, st.q + 0.2)); i > 0; i--) later(0.1 + 5.5 * Math.random() ** 1.4, () => { const c = HUES[(Math.random() * HUES.length) | 0], X = x + rnd(-22, 22), Y = land + rnd(2, 30), Z = z + rnd(-18, 18), k = Math.random(), d: RGB = [c[0], c[1], c[2]];
          if (k < 0.35) { glow(LOOK.flare, X, Y, Z, 8, 14, 0.09, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5); spray(k < 0.15 ? CRACKLE : SPARK, 70, X, Y, Z, 0, 0.25, 0, 0.95, 24, 70, 0.7, 1.7, 0.22, 0.12, 8, 1.6, d, [14, 7, 2.5]); light(X, Y, Z, 8000, 0.5, c[0] / 26, c[1] / 26, c[2] / 26); } else { const a = rnd(0, TAU), o = emitter(E.Shell, X, land + 3, Z, Math.cos(a) * rnd(8, 62), rnd(24, 78), Math.sin(a) * rnd(8, 62), rnd(0.45, 0.8), rnd(0.6, 1.7)); o.r = Math.random(); } });
        for (let i = 6; i > 0; i--) { const c = HUES[i % HUES.length], p = puff(x + rnd(-16, 16), y + rnd(2, 12), z + rnd(-12, 12), rnd(-8, 8), rnd(6, 14), rnd(-8, 8), 6, rnd(15, 24), rnd(7, 11), [0.25 + c[0] * 0.02, 0.25 + c[1] * 0.02, 0.25 + c[2] * 0.02], 0.85, rnd(0.2, 2)); if (p) p.buoy = 1.5; } break;
      case 'mint': light(x, y, z, 40000, 0.9, 0.5, 1, 0.85); jolt(x, y, z, 0.45, 160, 0.25); wave(x, y, z, 320, 0.5, 0.7); front(x, y, z, 150, 420, 260, 0.7, 0.4, 1.4, [0.4, 1, 0.8]); glow(LOOK.flare, x, y, z, 32, 50, 0.08, 9, 19, 16); spray(GLINT, 160, x, y, z, 0, 0.2, 0, 0.95, 20, 90, 1.2, 3, 0.2, 0.03, GRAVITY, 0.4, [10, 24, 18], [8, 20, 16]); rubble(20, x, y, z, 0, 10, 0, 20, 0.3, 1.2, [SHEET, LUMP], [0.35, 0.6, 0.5]); break;
      // 'lunar' and 'core' belong to the Moon, which draws its own.
    }
  };
  /** Anything hit in orbit or in the air. */
  const knock = (e: Extract<SimEvent, { t: 'satellite' | 'airborne' }>, r: number): void => {
    const [x, y, z] = e.pos, [vx, vy, vz] = e.vel; if (!st.air) { if (st.time - lastSat > 0.12) smash(x, y, z, vx * 0.93, vy * 0.93, vz * 0.93, Math.min(1.7, Math.max(0.5, 0.5 + 0.28 * Math.log10(Math.max(1, e.value / 1e5))))); return; }
    const s = r / 24; if (s > 0.8) detonate(x, y, z, 0.55, vx * 0.15, vy * 0.1, vz * 0.15, { ring: 0, trail: 1.4, front: 0.6 }); else { sparks(70, x, y, z, 0, 0, 0, 1, 50, 1.3); fireball(x, y, z, vx * 0.2, 0, vz * 0.2, 7, 1.8, 1); light(x, y, z, 16000, 0.7); } rubble(14 * s + 4, x, y, z, vx * 0.3, vy * 0.3, vz * 0.3, 12, 0.3, 1.4, [SHEET, ANGLE], [0.5, 0.5, 0.52]);
  };
  return { explode, knock, star, splash, windows, incoming, reset(): void { lastSat = zapped = -9; crowd = 0; } };
}
