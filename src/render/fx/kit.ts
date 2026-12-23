/** The toolbox: owns every particle system plus the shared state, and offers the building blocks (fireball, puff, spray, rubble, ring...) that index.ts and blasts.ts compose. */
import * as THREE from 'three';
import { GRAVITY } from '../../config.ts';
import type { CityLayout, Quality } from '../../types.ts';
import type { ModelLibrary } from '../models/index.ts';
import { BEAM, BRICK, Debris, LUMP, PANEL, PLANK, REBAR, SLAB, WHEEL } from './debris.ts';
import { Field } from './field.ts';
import { GLASS, LEAF, PAPER, Scraps, SPLINTER } from './scraps.ts';
import { Shocks } from './shock.ts';
import * as P from './sprites.ts';
import { EMBER, GLINT, SPARK, Streaks } from './streaks.ts';

export const TIER = {
  low: { sprites: 900, streaks: 1300, rubble: 420, kinds: 5, scraps: 420, layers: 14, fires: 6 }, medium: { sprites: 1900, streaks: 5200, rubble: 1100, kinds: 8, scraps: 1700, layers: 26, fires: 10 },
  high: { sprites: 2800, streaks: 9000, rubble: 1800, kinds: 8, scraps: 3000, layers: 42, fires: 14 }, ultra: { sprites: 3600, streaks: 13000, rubble: 2500, kinds: 8, scraps: 4500, layers: 60, fires: 16 },
} as const;
export const rnd = (a: number, b: number) => a + Math.random() * (b - a), TAU = Math.PI * 2;
export type RGB = readonly [number, number, number];
export const STREET: RGB = [0.34, 0.3, 0.26], SOIL: RGB = [0.2, 0.155, 0.115], STEAM: RGB = [0.74, 0.77, 0.8];
/** Long-lived sources. Fire sits still, Trailer and Shell fly ballistically, Jet, Vent and Water blow along (vx, vy, vz), Pool covers a disc, Core glows in a crater, Stem feeds vortex `ref`. */
export const enum E { Off, Fire, Trailer, Shell, Jet, Water, Billow, Pool, Vent, Core, Stem }
export interface Emitter { kind: E; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; acc: number; acc2: number; seed: number; r: number; g: number; b: number; flick: number; ref: number }
export interface Flash { x: number; y: number; z: number; r: number; g: number; b: number; power: number; age: number; life: number; pow: number; now: number }

export function makeKit(layout: CityLayout, models: Pick<ModelLibrary, 'debris'>, quality: Quality) {
  const T = TIER[quality.tier], field = new Field(layout), S = new P.Sprites(T.sprites, T.layers, field), K = new Streaks(T.streaks, quality.tier === 'low' ? 3 : 5), F = new Scraps(T.scraps, field, S.lights), W = new Shocks(), d = S.d;
  const flashes: Flash[] = Array.from({ length: 32 }, () => ({ x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, power: 0, age: 1, life: 0, pow: 2, now: 0 }));
  const emitters: Emitter[] = Array.from({ length: 112 }, () => ({ kind: E.Off, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, size: 1, acc: 0, acc2: 0, seed: 0, r: 1, g: 1, b: 1, flick: 1, ref: 0 }));
  /** Refraction for post: a crisp lens-like line, not jelly. */
  const waves = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, radius: 0, width: 0, strength: 0, age: 0, life: 0, speed: 0, peak: 0 }));
  const queue: { at: number; fn: () => void }[] = [], recent = Array.from({ length: 48 }, () => ({ x: 0, y: 0, z: 0, on: false })), camPos = new THREE.Vector3();
  /** q = particle multiplier. Tokens ration what storms of events may spawn. */
  const st = { quality, q: quality.particles, low: quality.tier === 'low', time: 0, ground: true, shake: 0, flash: 0, dust: 30, rubble: 160, scraps: 200, thuds: 8, recentAt: 0 };

  const later = (dt: number, fn: () => void) => { if (queue.length < 200) queue.push({ at: st.time + dt, fn }); };
  const light = (x: number, y: number, z: number, power: number, life: number, r = 1, g = 0.52, b = 0.2, pow = 2) => {
    let f = flashes[0]; for (const c of flashes) { if (c.life <= 0) { f = c; break; } if (c.now < f.now) f = c; }
    const p = Math.max(2.4, pow); // a light this strong has to die on a curve: a straight fade is still blinding on its last frame. Same energy, longer tail
    f.x = x; f.y = y; f.z = z; f.r = r; f.g = g; f.b = b; f.power = power; f.age = 0; f.life = (life * (1 + p)) / (1 + pow); f.pow = p; f.now = power;
  };
  const jolt = (x: number, y: number, z: number, amount: number, range: number, bright = 0) => {
    const k = 1 / (1 + ((x - camPos.x) ** 2 + (y - camPos.y) ** 2 + (z - camPos.z) ** 2) / (range * range)); st.shake = Math.min(1, st.shake + amount * k); st.flash = Math.max(st.flash, Math.min(1, bright * k * 1.4));
  };
  const wave = (x: number, y: number, z: number, speed: number, life: number, peak: number) => { let w = waves[0]; for (const c of waves) if (c.strength < w.strength) w = c; Object.assign(w, { x, y, z, speed, life, peak: peak * 0.45, age: 0, radius: 2, width: 3, strength: peak * 0.45 }); };
  /** Visible shock front: haze = condensation, dust = what it shakes off surfaces, glow = own light at birth. */
  const front = (x: number, y: number, z: number, reach: number, speed: number, slow: number, haze: number, dust: number, glow = 0, c: RGB = [1, 0.5, 0.2], wait = 0) => W.add({ x, y, z, reach, speed, slow, haze, dust, glow, r: c[0], g: c[1], b: c[2], wait });
  const emitter = (kind: E, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): Emitter => {
    let e = emitters[0]; for (const c of emitters) { if (c.kind === E.Off) { e = c; break; } if (c.life - c.age < e.life - e.age) e = c; }
    return Object.assign(e, { kind, x, y, z, vx, vy, vz, size, life, age: 0, acc: 0, acc2: rnd(0, 1), seed: rnd(0, 100), r: 1, g: 1, b: 1, flick: 1, ref: 0 });
  };
  /** Rolling fuel fire that chars into black smoke. `size` = final half-width of the billboard. */
  const fireball = (x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, heat = 1, delay = 0, prio = 1): number => {
    const g = st.ground, o = S.add(P.FIREBALL, x, y, z, vx, vy, vz, size * 0.62, size * 1.12, life, prio); if (o < 0) return o;
    d[o + P.AGE] = -delay; d[o + P.ROT] = rnd(-0.6, 0.6); d[o + P.SPIN] = rnd(-0.12, 0.12) / life; d[o + P.DRAG] = 1.7; d[o + P.BUOY] = g ? 3.5 + size * 0.09 : 0; d[o + P.WIND] = g ? 1 : 0; d[o + P.TURB] = g ? 2 : 0;
    d[o + P.HEAT] = heat * rnd(0.96, 1.18); d[o + P.FADEOUT] = 0.7; d[o + P.ERODE] = 0.75; d[o + P.FADEIN] = 0.004; const k = rnd(0.045, 0.07); S.tint(o, k, k * 0.9, k * 0.82); return o;
  };
  /** Rounded billow. albedo ~0.04 = oil smoke, ~0.45 = concrete dust. */
  const puff = (x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, r: number, g: number, b: number, alpha = 0.9, delay = 0, prio = 0.5): number => {
    const o = S.add(P.PUFF, x, y, z, vx, vy, vz, s0, s1, life, prio); if (o < 0) return o;
    d[o + P.AGE] = -delay; d[o + P.ROT] = rnd(-3, 3); d[o + P.SPIN] = rnd(-0.5, 0.5) / Math.sqrt(life); d[o + P.DRAG] = 0.8; d[o + P.WIND] = 1; d[o + P.TURB] = 1.6; d[o + P.F0] = rnd(4, 19); d[o + P.ASPECT] = rnd(0.82, 1.2); d[o + P.FADEIN] = Math.min(0.12, 0.25 / life); d[o + P.FADEOUT] = 0.35; d[o + P.ERODE] = 0.7; d[o + P.ALPHA] = alpha;
    const k = rnd(0.86, 1.1); S.tint(o, r * k, g * k, b * k); return o;
  };
  const glow = (sheet: number, x: number, y: number, z: number, s0: number, s1: number, life: number, r: number, g: number, b: number, out = 0.1): number => {
    const o = S.add(sheet, x, y, z, 0, 0, 0, s0, s1, sheet === P.SHELL ? life : life * 1.4, 2); if (o >= 0) { S.tint(o, r, g, b); d[o + P.FADEIN] = 0.01; d[o + P.FADEOUT] = out; d[o + P.SOFT] = 0.5; d[o + P.REAL] = sheet === P.SHELL ? 0 : 0.4; } return o;
  };
  /** Cone (spread 0) to full sphere (spread 1) of streaks around a direction. Most are faint and thin, a few are not. */
  const spray = (kind: number, n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, v0: number, v1: number, life0: number, life1: number, width: number, trail: number, grav: number, drag: number, r: number, g: number, b: number, r2: number, g2: number, b2: number, delay = 0, jit = 0) => {
    for (let i = Math.round(n * st.q); i > 0; i--) {
      const u = rnd(-1, 1), a = rnd(0, TAU), s = Math.sqrt(1 - u * u); let X = Math.cos(a) * s, Y = u, Z = Math.sin(a) * s; X = dx + (X - dx) * spread; Y = dy + (Y - dy) * spread; Z = dz + (Z - dz) * spread;
      const l = 1 / (Math.sqrt(X * X + Y * Y + Z * Z) + 1e-4), m = Math.random(), v = (v0 + (v1 - v0) * m * m) * l, h = Math.random(), c = 0.07 + 2.1 * h * h * h * h; if (st.ground && Y < 0 && y < 6) Y = -Y;
      K.add(kind, x + X * l * jit * m, y + Math.abs(Y) * l * jit * m, z + Z * l * jit * m, X * v, Y * v, Z * v, rnd(life0, life1), width * (0.45 + 0.95 * h), trail * rnd(0.7, 1.5), grav, drag, r * c, g * c, b * c, r2 * c, g2 * c, b2 * c, delay);
    }
  };
  const sparks = (n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, v: number, life: number, width = 0.12, jit = 0) =>
    spray(SPARK, n, x, y, z, dx, dy, dz, spread, v * 0.15, v, life * 0.35, life, width, 0.088, GRAVITY, 0.9, 36, 17, 5, 20, 4, 0.5, 0, jit);
  const glitter = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, v: number, life: number, width = 0.1, delay = 0) => spray(GLINT, n, x, y, z, vx * 0.02, vy * 0.02 + 0.3, vz * 0.02, 0.75, v * 0.15, v, life * 0.4, life, width, 0.014, GRAVITY, 0.5, 11, 8, 6, 6, 8, 12, delay);
  const embers = (n: number, x: number, y: number, z: number, r: number, life: number) => { for (let i = Math.round(n * st.q); i > 0; i--) K.add(EMBER, x + rnd(-r, r), y + rnd(0, r * 0.6), z + rnd(-r, r), rnd(-r, r) * 0.7, rnd(2, r * 0.9), rnd(-r, r) * 0.7, rnd(life * 0.3, life), rnd(0.05, 0.13), 0.05, rnd(-2.4, 0.4), 0.7, 16, 5, 0.9, 7, 1.4, 0.15, rnd(0, 0.6)); };
  const rubble = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, r0: number, r1: number, kinds: readonly number[], tint: RGB, at = 3) => {
    n = Math.min(st.rubble, Math.ceil(n * Math.min(1, st.q))); st.rubble -= n;
    for (; n > 0; n--) { const m = Math.random(), r = r0 + (r1 - r0) * m * m, k = kinds[(Math.random() * kinds.length) | 0], c = rnd(0.8, 1.15), size = k === BEAM || k === REBAR ? r * 2.1 + 0.8 : k === BRICK ? Math.min(0.75, r * 0.6 + 0.12) : k === PLANK ? r * 1.5 + 0.5 : k === WHEEL ? 0.42 : r; D.add(k, x + rnd(-at, at), Math.max(0.5, y + rnd(-at, at)), z + rnd(-at, at), vx * rnd(0.3, 1.1) + rnd(-jit, jit), vy * rnd(0.3, 1.1) + rnd(-0.3, 1) * jit, vz * rnd(0.3, 1.1) + rnd(-jit, jit), size, tint[0] * c, tint[1] * c, tint[2] * c, r > 0.9 && Math.random() < 0.5); }
  };
  const take = (n: number) => { n = Math.min(st.scraps, Math.ceil(n * Math.min(1.2, st.q))); st.scraps -= n; return n; };
  /** Panes and splinters of glass. Some of the bigger ones burst where they land, on the dot. */
  const panes = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, r0: number, r1: number, at = 3) => {
    for (n = take(n); n > 0; n--) { const m = Math.random(), r = r0 + (r1 - r0) * m * m; F.add(GLASS, x + rnd(-at, at), Math.max(0.6, y + rnd(-at, at)), z + rnd(-at, at), vx * rnd(0.2, 1) + rnd(-jit, jit), vy * rnd(0.2, 1) + rnd(-0.5, 0.8) * jit, vz * rnd(0.2, 1) + rnd(-jit, jit), r, r > 0.6 ? 0.1 : rnd(4, 14)); if (r > 0.5 && F.down.t < 6) burst(F.down.x, F.down.y, F.down.z, r, F.down.t); }
  };
  /** Windows letting go up and down the neighbourhood as a front gets to them: `n` sheets off the walls of whatever still stands within `reach`. */
  const windows = (x: number, z: number, reach: number, n: number, speed: number) => {
    const near = layout.structures.filter((s) => (s.mat === 'glass' || s.mat === 'concrete' || s.mat === 'brick') && s.ny > 2 && (s.x - x) ** 2 + (s.z - z) ** 2 < reach * reach && field.top(s.x, s.z) > 6); if (!near.length) return;
    for (n = take(n); n > 0; n--) {
      const s = near[(Math.random() * near.length) | 0], c = Math.cos(s.yaw), q = Math.sin(s.yaw), hx = s.nx * s.sx * 0.5, hz = s.nz * s.sz * 0.5, dx = x - s.x, dz = z - s.z, lx = dx * c - dz * q, lz = dx * q + dz * c, side = Math.random() < Math.abs(lx) / (Math.abs(lx) + Math.abs(lz) + 1e-3), u = side ? Math.sign(lx) * (hx + 0.5) : rnd(-hx, hx), v = side ? rnd(-hz, hz) : Math.sign(lz) * (hz + 0.5);
      const X = s.x + u * c + v * q, Z = s.z - u * q + v * c, Y = Math.min(field.top(s.x, s.z) - 1, s.y + rnd(3, s.ny * s.sy)), l = Math.sqrt((X - x) ** 2 + (Z - z) ** 2) + 1, t = l / speed; if (Y < 3) continue; const ox = side ? Math.sign(lx) * c : Math.sign(lz) * q, oz = side ? -Math.sign(lx) * q : Math.sign(lz) * c, v0 = rnd(1, 6);
      F.add(GLASS, X, Y, Z, ox * v0, rnd(-2, 1), oz * v0, rnd(0.4, 1.5), 0.1, 1, 1, 1, t); if (Math.random() < 0.6) burst(F.down.x, F.down.y, F.down.z, 0.6, F.down.t); if (Math.random() < 0.4) glitter(5, X, Y, Z, ox * 60, 0, oz * 60, 9, 1.6, 0.09, t);
    }
  };
  const burst = (x: number, y: number, z: number, r: number, delay: number) => { glitter(5 + r * 7, x, y + 0.2, z, 0, 20, 0, 5 + r * 5, 1.3, 0.07, delay); for (let i = st.low ? 1 : 3; i > 0 && st.scraps > 20; i--) { st.scraps--; F.add(GLASS, x, y + 0.2, z, rnd(-6, 6), rnd(2, 6), rnd(-6, 6), r * rnd(0.12, 0.4), rnd(5, 14), 1, 1, 1, delay); } };
  /** Light stuff that takes its time: paperwork, leaves, foil. */
  const litter = (kind: number, n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, size: number, tint: RGB, at = 3) => { for (n = take(n); n > 0; n--) { const c = rnd(0.7, 1.1); F.add(kind, x + rnd(-at, at), Math.max(0.3, y + rnd(-at, at) * 0.6), z + rnd(-at, at), vx * rnd(0.3, 1.2) + rnd(-jit, jit), vy * rnd(0.3, 1.2) + rnd(-0.2, 1) * jit, vz * rnd(0.3, 1.2) + rnd(-jit, jit), size * rnd(0.6, 1.4), rnd(6, 20), tint[0] * c, tint[1] * c, tint[2] * c); } };
  const papers = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, at = 3) => litter(PAPER, n, x, y, z, vx, vy, vz, jit, 0.24, [0.82, 0.8, 0.74], at);
  const leaves = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, at = 3) => { litter(LEAF, n * 0.6, x, y, z, vx, vy, vz, jit, 0.17, [0.16, 0.2, 0.035], at); litter(LEAF, n * 0.4, x, y, z, vx, vy, vz, jit, 0.17, [0.4, 0.17, 0.035], at); };
  const splinters = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, size = 0.5, tint: RGB = [0.5, 0.35, 0.2]) => litter(SPLINTER, n, x, y, z, vx, vy, vz, jit, size, tint, 1.5);

  /** Dust shock racing out along the street. */
  const dustRing = (x: number, z: number, r0: number, n: number, v: number, s0: number, s1: number, life: number, tint: RGB, alpha = 0.85) => {
    n = Math.round(n * Math.min(1.2, st.q + 0.15)); const a0 = rnd(0, TAU); s1 = Math.max(s1, Math.min(s1 * 1.7, ((r0 + v * 0.9) / n) * 3.6)); // closed, not a string of cotton balls
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + rnd(-0.3, 0.3)) / n) * TAU, c = Math.cos(a), s = Math.sin(a), k = i % 3 ? rnd(0.86, 1.06) : rnd(0.35, 0.8), o = puff(x + c * r0, s0 * 0.4 + field.land(x + c * r0, z + s * r0), z + s * r0, c * v * k, rnd(0.5, 4), s * v * k, s0 * rnd(0.8, 1.2), s1 * rnd(0.7, 1.25), life * rnd(0.7, 1.2), tint[0], tint[1], tint[2], alpha, 0, 0.8);
      if (o >= 0) { d[o + P.DRAG] = 1.05; d[o + P.FLOORED] = 1; d[o + P.WIND] = 0.4; d[o + P.GROW] = 2; d[o + P.TURB] = 2.5; d[o + P.FADEOUT] = 0.5; d[o + P.ASPECT] = rnd(0.62, 0.95); d[o + P.ROT] = rnd(-0.35, 0.35); d[o + P.SPIN] *= 0.3; }
    }
  };
  /** Straight fingers thrown out of a blast: strings of billows released together, each faster than the one behind it. No emitter, so no seams in slow motion. fire > 0 = burning tips of that heat. */
  const spikes = (n: number, x: number, y: number, z: number, v: number, size: number, life: number, tint: RGB, up0: number, up1: number, fire = 0, fx = 0, fz = 0, links = 6) => {
    n = Math.round(n * Math.min(1.15, st.q + 0.2)); const a0 = rnd(0, TAU);
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + rnd(-0.35, 0.35)) / n) * TAU, el = rnd(up0, up1), w = size * rnd(0.7, 1.3), k = Math.min(v * rnd(0.55, 1.15), (st.low ? 4 : 10) * 6.5 * w), X = Math.cos(a) * Math.cos(el) * k + fx, Y = Math.sin(el) * k, Z = Math.sin(a) * Math.cos(el) * k + fz, L = st.low ? Math.min(links, 4) : Math.min(10, Math.max(links, Math.round(k / (4.2 * w)))); // enough of them to still touch when it stops
      for (let j = 1; j <= L; j++) { const u = j / L, s = w * (1.25 - 0.75 * u), hot = fire > 0 && u > 0.35, o = hot ? fireball(x, y, z, X * u, Y * u, Z * u, s * 2.1, life * rnd(0.35, 0.5), fire * (0.7 + 0.5 * u), 0, 1.1) : puff(x, y, z, X * u, Y * u, Z * u, s * 0.5, s * 2.6, life * rnd(0.85, 1.1) * (1.1 - 0.45 * u), tint[0], tint[1], tint[2], 0.9, 0, 1);
        if (o >= 0) { d[o + P.DRAG] = 2.6; d[o + P.WIND] = 0.5; d[o + P.TURB] = 0.7; d[o + P.BUOY] = hot ? 1 : -2.2; d[o + P.ASPECT] = rnd(0.8, 1.25); if (hot) { d[o + P.F0] = 6; S.tint(o, tint[0] * 0.55, tint[1] * 0.52, tint[2] * 0.48); } else d[o + P.FADEIN] = 0.01; } }
    }
  };
  const burn = (x: number, y: number, z: number, size: number) => {
    let n = 0, weakest: Emitter | null = null; for (const e of emitters) if (e.kind === E.Fire) { if ((e.x - x) ** 2 + (e.y - y) ** 2 + (e.z - z) ** 2 < (e.size + size) ** 2 * 0.8) { e.size = Math.min(18, Math.max(e.size, size)); return; } n++; if (!weakest || e.size < weakest.size) weakest = e; }
    if (n >= T.fires) { if (!weakest || weakest.size > size) return; weakest.kind = E.Off; }
    emitter(E.Fire, x, y, z, 0, 0, 0, size, 1e9);
  };
  /** Set light to a few freshly broken cells near a blast, once things have flown apart. */
  const kindle = (x: number, y: number, z: number, r: number, n: number, size: number) => later(0.9, () => { for (let i = 0, k = st.recentAt; i < recent.length && n > 0; i++) { const c = recent[(k += 7) % recent.length]; if (c.on && (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2 < r * r) { c.on = false; n--; burn(c.x, c.y - 3, c.z, size * rnd(0.6, 1.2)); } } });
  const trailers = (n: number, x: number, y: number, z: number, v: number, size: number, fx = 0, fz = 0) => { for (let i = Math.round(n * Math.min(1.2, st.q + 0.1)); i > 0; i--) { const a = rnd(0, TAU), e = rnd(0.25, 1.25), k = v * rnd(0.45, 1.1); emitter(E.Trailer, x, y, z, Math.cos(a) * Math.cos(e) * k + fx, Math.sin(e) * k, Math.sin(a) * Math.cos(e) * k + fz, size * rnd(0.6, 1.3), rnd(1.6, 3.4)); } };

  /** The workhorse: a fuel-air blast. s = overall scale (1 = ~55 m cloud), v = where the momentum goes. */
  const detonate = (x: number, y: number, z: number, s: number, vx: number, vy: number, vz: number, o: { heat?: number; life?: number; rise?: number; clean?: boolean; ring?: number; sparks?: number; trail?: number; smoke?: number; front?: number } = {}) => {
    const low = st.low, n = low ? 7 : Math.round(9 + 7 * st.q), heat = o.heat ?? 1, life = o.life ?? 4, rise = o.rise ?? 1, floor = st.ground ? field.top(x, z) : -1e9, onGround = y - floor < 26 * s;
    glow(P.FLARE, x, y, z, 95 * s, 150 * s, 0.13, 30, 24, 17); glow(P.GLOW, x, y + 4 * s, z, 70 * s, 150 * s, 0.5, 6, 2.7, 0.9);
    light(x, y + 14 * s, z, 110000 * s * s, 2.8 * Math.sqrt(s), 1, 0.47, 0.15, 1.8); jolt(x, y, z, 0.9 * s, 230 * s, 0.95 * Math.min(1, s)); wave(x, y, z, 300, 0.55 + 0.25 * s, Math.min(1, s));
    if (st.ground && (o.front ?? 1) > 0) front(x, y, z, 210 * s * (o.front ?? 1), 360, 240, 0.42, onGround ? 0.85 : 0.3, 1.6);
    fireball(x, y + 8 * s, z, vx * 0.4, vy * 0.2 + 7 * rise, vz * 0.4, 50 * s, life * 1.15, heat * 1.12, 0, 2); for (const r of [6, 11]) { const a = rnd(0, TAU), h = fireball(x + Math.cos(a) * r * s, y + rnd(4, 14) * s, z + Math.sin(a) * r * s, Math.cos(a) * 9 * s + vx * 0.3, rnd(8, 20) * s * rise, Math.sin(a) * 9 * s + vz * 0.3, 40 * s, life, heat * 1.1, 0, 2); if (h >= 0) d[h + P.F0] = 5; }
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd(-0.3, 0.3), e = onGround ? rnd(0.05, 1.1) : rnd(-0.9, 1.2), v = rnd(24, 62) * s, c = Math.cos(e) * v, r = rnd(4, 13) * s, fw = rnd(0.2, 1);
      fireball(x + Math.cos(a) * r, y + Math.sin(e) * r + 3 * s, z + Math.sin(a) * r, Math.cos(a) * c + vx * fw, Math.sin(e) * v * 0.9 + vy * fw * 0.4 + 6 * rise, Math.sin(a) * c + vz * fw, rnd(20, 36) * s, life * rnd(0.75, 1.15), heat * rnd(0.88, 1.18), Math.random() < 0.35 ? rnd(0.04, 0.28) : 0, 1.5);
    }
    if (onGround && (o.ring ?? 1) > 0) dustRing(x, z, 8 * s, 20 * (o.ring ?? 1), 78 * s, 7 * s, 24 * s, 5.5, STREET, 0.75);
    if (!o.clean) for (let i = Math.round((low ? 4 : 13) * (o.smoke ?? 1)); i > 0; i--) { const k = rnd(0.032, 0.055), p = puff(x + rnd(-14, 14) * s + vx * 0.3, y + rnd(4, 24) * s, z + rnd(-14, 14) * s + vz * 0.3, rnd(-5, 5) * s + vx * 0.1, rnd(9, 17) * s * rise, rnd(-5, 5) * s + vz * 0.1, 15 * s, rnd(34, 52) * s, rnd(10, 17), k * 1.05, k, k * 0.95, 0.92, rnd(0.8, 2.6), 1); if (p >= 0) { d[p + P.BUOY] = 2.2 * rise; d[p + P.DRAG] = 0.35; d[p + P.FADEOUT] = 0.5; } }
    sparks(300 * (o.sparks ?? 1) * s, x, y + 2, z, vx * 0.006, 0.45, vz * 0.006, 0.85, 150 * Math.sqrt(s), 2.4, 0.16, 26 * s); embers(150 * s, x, y + 8 * s, z, 26 * s, 18);
    trailers((o.trail ?? 1) * (low ? 4 : 11), x, y + 3, z, 62 * Math.sqrt(s), 2.4 * s, vx * 0.35, vz * 0.35);
  };

  /** Hard landings: steel throws sparks, slabs thud and come apart, brick puffs. */
  const D = new Debris(T.rubble, models, field, quality.tier === 'high' || quality.tier === 'ultra', T.kinds,
    (x, y, z, r) => { if (S.room > 0.25) puff(x, y, z, 0, 0, 0, r * 1.1, r * 4.5, 1.7, 0.4, 0.36, 0.32, 0.5, 0, 0.25); },
    (kind, x, y, z, vx, vy, vz, r, cr, cg, cb) => {
      if (st.thuds < 1) return; const hit = Math.min(1, (-vy - 4) / 24);
      if (kind === BEAM || kind === PANEL || kind === REBAR) { if (kind === PANEL && hit < 0.4) return; st.thuds--; sparks((kind === BEAM ? 26 : 10) * (0.4 + hit), x, y + 0.2, z, vx * 0.03, 0.5, vz * 0.03, 0.75, 12 + 26 * hit, 0.8, 0.07); return; }
      if (r < 0.5 || kind === PLANK || kind === WHEEL) return; st.thuds--;
      if (S.room > 0.2) puff(x, y + 0.4, z, vx * 0.12, 1.2, vz * 0.12, r * 1.2, r * rnd(4, 6), rnd(1.6, 2.8), cr * 0.9, cg * 0.88, cb * 0.85, 0.7, 0, 0.45);
      if (kind === SLAB && r > 0.9 && hit > 0.3) for (let i = 3; i > 0; i--) D.add(LUMP, x + rnd(-r, r) * 0.6, y + 0.3, z + rnd(-r, r) * 0.6, vx * 0.5 + rnd(-6, 6), rnd(3, 9) * (0.5 + hit), vz * 0.5 + rnd(-6, 6), r * rnd(0.16, 0.36), cr, cg, cb);
    });

  return { T, S, K, F, W, D, d, field, flashes, emitters, waves, queue, recent, camPos, st, later, light, jolt, wave, front, emitter, fireball, puff, glow, spray, sparks, glitter, embers, rubble, panes, windows, litter, papers, leaves, splinters, dustRing, spikes, burn, kindle, trailers, detonate };
}
export type Kit = ReturnType<typeof makeKit>;
