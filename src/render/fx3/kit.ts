/** The toolbox: every particle system, the state they share, and the building blocks (fireball, billow, sparks, rubble, skirt of dust ...) that index.ts and blasts.ts put together. */
import * as THREE from 'three';
import { GRAVITY } from '../../config.ts';
import type { Quality, QualityTier } from '../../types.ts';
import { Cloud, LOOK, type Look, type Sprite } from './cloud.ts';
import { Debris, GLASS, METAL, SOFT, STONE, THING, WOOD } from './debris.ts';
import { ANGLE, BIG, BLINDS, BRICK, CHAIR, CLUMP, DESK, FRAME, LUMP, PAPER, ROD, SCREEN, SHARD, SHEET, SHELF, SLAB, SPLINTER, TUFT } from './pieces.ts';
import { Ground } from './ground.ts';
import { Shocks } from './shock.ts';
import { DROP, EMBER, GLINT, SPARK, Streaks, WAKE } from './streaks.ts';
import { rubbleAt } from '../rubble.ts';

/** layers = how often the whole picture may be covered by smoke. */
export const TIER: Record<QualityTier, { sprites: number; streaks: number; debris: number; layers: number; fires: number; q: number }> = {
  low: { sprites: 220, streaks: 1200, debris: 1200, layers: 5, fires: 5, q: 0.4 }, medium: { sprites: 380, streaks: 3000, debris: 3000, layers: 8, fires: 8, q: 0.75 },
  high: { sprites: 520, streaks: 5000, debris: 4700, layers: 11, fires: 11, q: 1 }, ultra: { sprites: 700, streaks: 7000, debris: 7500, layers: 14, fires: 14, q: 1.3 },
};
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a), TAU = Math.PI * 2;
export type RGB = readonly [number, number, number];
/** Dust and smoke by day: concrete dust is pale, brick dust pink, soil brown, oil smoke black. */
export const STREET: RGB = [0.50, 0.46, 0.41], SOIL: RGB = [0.27, 0.20, 0.14], STEAM: RGB = [0.86, 0.88, 0.90], SOOT: RGB = [0.085, 0.072, 0.061];
/** What goes on for a while. Fire stands still, Trail and Shell fly, Jet and Vent blow along (vx, vy, vz), Pool covers a disc, Core glows in a crater, Billow pours out of a ruin, Fuse runs along the ground to the next thing that will go off. */
export const enum E { Off, Fire, Trail, Shell, Jet, Billow, Pool, Vent, Core, Fuse }
export interface Emitter { kind: E; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; acc: number; acc2: number; seed: number; r: number; g: number; b: number }
export interface Flash { x: number; y: number; z: number; r: number; g: number; b: number; power: number; age: number; life: number; now: number; size: number }

export function makeKit(quality: Quality) {
  const T = TIER[quality.tier], ground = new Ground(), S = new Cloud(T.sprites, T.layers, ground), K = new Streaks(T.streaks, quality.tier === 'low' ? 3 : 4), D = new Debris(T.debris, ground), W = new Shocks();
  const flashes: Flash[] = Array.from({ length: 24 }, () => ({ x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, power: 0, age: 1, life: 0, now: 0, size: 1 })), emitters: Emitter[] = Array.from({ length: 72 }, () => ({ kind: E.Off, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, size: 1, acc: 0, acc2: 0, seed: 0, r: 1, g: 1, b: 1 }));
  /** Refraction for post: a crisp line that runs through the picture, not jelly. */
  const waves = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, radius: 0, width: 0, strength: 0, age: 0, life: 0, speed: 0, peak: 0 })), queue: { at: number; fn: () => void }[] = [], recent = Array.from({ length: 40 }, () => ({ x: 0, y: 0, z: 0, on: false })), eye = new THREE.Vector3();
  /** Tokens ration what a storm of events may throw. */
  const st = { quality, q: T.q, low: quality.tier === 'low', time: 0, air: true, shake: 0, flash: 0, dust: 14, rubble: 220, thuds: 6, recentAt: 0 };

  const later = (dt: number, fn: () => void): void => { if (queue.length < 160) queue.push({ at: st.time + dt, fn }); };
  /** By day a blast outshines the sun close by and never further than 25 m from it: the rest of the street keeps its own colours. */
  const light = (x: number, y: number, z: number, power: number, life: number, r = 1, g = 0.52, b = 0.2, size = 6): void => {
    let f = flashes[0]; for (const c of flashes) { if (c.life <= 0) { f = c; break; } if (c.now < f.now) f = c; }
    power = Math.min(power * 0.22, 4.2 * (625 + size * size)); f.x = x; f.y = y; f.z = z; f.r = r; f.g = g; f.b = b; f.power = power; f.age = 0; f.life = life; f.now = power; f.size = size;
  };
  const jolt = (x: number, y: number, z: number, amount: number, range: number, bright = 0): void => { const k = 1 / (1 + ((x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2) / (range * range)); st.shake = Math.min(1, st.shake + amount * k); st.flash = Math.max(st.flash, Math.min(1, bright * k * 1.2)); };
  const wave = (x: number, y: number, z: number, speed: number, life: number, peak: number): void => { let w = waves[0]; for (const c of waves) if (c.strength < w.strength) w = c; Object.assign(w, { x, y, z, speed, life, peak: peak * 0.45, age: 0, radius: 2, width: 3, strength: peak * 0.45 }); };
  /** Shock front: haze = water squeezed out of the air, dust = what it shakes off every surface it crosses, glow = own light at birth. */
  const front = (x: number, y: number, z: number, reach: number, speed: number, slow: number, haze: number, dust: number, glow = 0, c: RGB = [1, 0.5, 0.2], wait = 0): void => W.add({ x, y, z, reach, speed, slow, haze, dust, glow, r: c[0], g: c[1], b: c[2], wait });
  const emitter = (kind: E, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): Emitter => { let e = emitters[0]; for (const c of emitters) { if (c.kind === E.Off) { e = c; break; } if (c.life - c.age < e.life - e.age) e = c; } return Object.assign(e, { kind, x, y, z, vx, vy, vz, size, life, age: 0, acc: 0, acc2: rnd(0, 1), seed: rnd(0, 100), r: 1, g: 1, b: 1 }); };
  const tint = (p: Sprite, c: RGB, k = 1): Sprite => { p.r = c[0] * k; p.g = c[1] * k; p.b = c[2] * k; return p; };

  /** Rolling fuel fire that chars into black smoke: there at once, then slower and slower. size = half width when it is largest. */
  const fireball = (x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, heat = 1, delay = 0, prio = 1): Sprite | null => {
    const p = S.add(LOOK.blast, x, y, z, vx, vy, vz, size * 0.70, size * 1.10, life, prio); if (!p) return p; tint(p, SOOT, rnd(0.8, 1.25)); p.age = -delay; p.rot = rnd(-0.7, 0.7); p.spin = rnd(-0.1, 0.1) / life; p.drag = 1.5; p.buoy = st.air ? 2.5 + size * 0.10 : 0; p.turb = st.air ? 1.2 : 0; p.heat = heat * rnd(0.96, 1.15); p.fadeOut = 0.74; p.erode = 0.85; p.fadeIn = 0.003; p.pace = 1.25; p.grow = 9; return p;
  };
  /** Pushed out of the middle and braked hard: ends up `reach` metres away in direction (dx, dy, dz) and climbs from there. Several of these around a heart stay one mass. */
  const lobe = (p: Sprite | null, dx: number, dy: number, dz: number, reach: number, rise: number, k = 9): Sprite | null => { if (!p) return p; p.drag = k; p.vx = dx * reach * k; p.vy = dy * reach * k; p.vz = dz * reach * k; p.buoy = rise * k; p.wind = 0.6; return p; };
  /** A fire that opens instead of being there at once: a sixth of its size at first, two thirds after 1/k seconds of the world, which is two seconds of the player in slow motion. */
  const bloom = (p: Sprite | null, k: number, from = 0.17): Sprite | null => { if (p) { p.s0 = p.size = p.s1 * from; p.grow = k * p.life; } return p; };
  /** A straight finger of dirt or smoke shot out of a blast: long lumps that overlap, thinner towards the tip. */
  const finger = (x: number, y: number, z: number, dx: number, dy: number, dz: number, long: number, wide: number, life: number, c: RGB, heat = 0): void => {
    const k = 3.2, n = st.low ? 2 : 5, D: RGB = [c[0] * 0.62, c[1] * 0.60, c[2] * 0.58]; for (let j = 0; j < n; j++) { const u = (0.10 + j * 0.90) / n + 0.05, l = (long * 0.80) / n, X = dx + rnd(-0.07, 0.07), Y = dy + rnd(-0.05, 0.05), Z = dz + rnd(-0.07, 0.07), p = puff(x, y, z, X * long * u * k, Y * long * u * k, Z * long * u * k, l * 0.10, l * rnd(0.8, 1.35), life * rnd(0.6, 1) * (1 - (0.5 * j) / n), j ? D : c, 0.86 - 0.08 * j, 0, 1); if (!p) continue; p.slim = Math.min(0.34, (wide / l) * (1.1 - (0.95 * j) / n) * rnd(0.55, 1.2)); p.ax = X; p.ay = Y; p.az = Z; p.drag = k; p.grow = k * life; p.wind = 0.5; p.turb = 1.4; p.buoy = -2.4 * k * 0.5; p.fadeIn = 0.08 / life; p.f0 = rnd(0.34, 0.5); p.f1 = 0.95; p.fadeOut = 0.08; p.erode = 1; p.soft = 0.12; if (heat > 0) { p.heat = heat * (j ? 0.6 : 1); p.cool = 6; p.f0 = 0.12; } } // torn earth, dark and ragged: a smooth pale one is a log
  };
  /** Fuel going up from the ground: rolls itself into a ring, climbs, pulls a stem behind it. */
  const mushroom = (x: number, z: number, size: number, life: number, heat = 1, delay = 0): Sprite | null => { const p = S.add(LOOK.mushroom, x, ground.land(x, z), z, 0, 0, 0, size * 0.92, size * 1.06, life, 2); if (!p) return p; tint(p, SOOT, 1.2); p.age = -delay; p.wind = 0.5; p.drag = 0.15; p.heat = heat; p.fadeOut = 0.8; p.erode = 0.8; p.fadeIn = 0.003; p.pace = 1.1; return p; };
  /** A lump of smoke, cut out of the later, colder part of an explosion. */
  const puff = (x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, c: RGB, alpha = 0.9, delay = 0, prio = 0.5): Sprite | null => {
    const p = S.add(LOOK.blast, x, y, z, vx, vy, vz, s0, s1, life, prio); if (!p) return p; tint(p, c, rnd(0.9, 1.08)); p.age = -delay; p.rot = rnd(-3, 3); p.spin = rnd(-0.35, 0.35) / Math.sqrt(life); p.wind = 1; p.turb = 1.4; p.f0 = rnd(0.30, 0.52); p.f1 = rnd(0.86, 0.97); p.aspect = rnd(0.86, 1.16); p.fadeIn = Math.min(0.12, 0.2 / life); p.fadeOut = 0.45; p.erode = 0.85; p.alpha = alpha; return p;
  };
  /** Dust that stands on the ground and rolls: spreads flat, climbs walls, thins out. */
  const billow = (x: number, z: number, vx: number, vz: number, s0: number, s1: number, life: number, c: RGB, alpha = 0.92, delay = 0, prio = 0.8): Sprite | null => {
    const p = S.add(LOOK.dust, x, ground.land(x, z) - 0.4, z, vx, 0, vz, s0, s1, life, prio); if (!p) return p; tint(p, c, rnd(0.76, 0.94)); p.dark = 0.12; p.age = -delay; p.drag = 0.95; p.wind = 0.35; p.grow = 2; p.hug = true; p.f0 = rnd(0.10, 0.22); p.f1 = 0.96; p.pace = 0.9; p.aspect = rnd(0.62, 0.9); p.fadeIn = Math.min(0.1, 0.12 / life); p.fadeOut = 0.5; p.erode = 0.8; p.alpha = alpha; p.soft = 0.12; return p;
  };
  const glow = (look: Look, x: number, y: number, z: number, s0: number, s1: number, life: number, r: number, g: number, b: number, out = 0.1): Sprite | null => { const p = S.add(look, x, y, z, 0, 0, 0, s0, s1, life * 1.4, 2); if (p) { p.r = r; p.g = g; p.b = b; p.fadeIn = 0.01; p.fadeOut = out; p.soft = 1; p.real = 0.4; p.drag = 0; } return p; };

  /** Cone (spread 0) to full ball (spread 1) of streaks around a direction. Most are faint and thin, a few are not. */
  const spray = (kind: number, n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, v0: number, v1: number, life0: number, life1: number, width: number, trail: number, grav: number, drag: number, a: RGB, e: RGB, delay = 0, jit = 0): void => {
    for (let i = Math.round(n * st.q); i > 0; i--) {
      const u = rnd(-1, 1), t = rnd(0, TAU), s = Math.sqrt(1 - u * u); let X = Math.cos(t) * s, Y = u, Z = Math.sin(t) * s; X = dx + (X - dx) * spread; Y = dy + (Y - dy) * spread; Z = dz + (Z - dz) * spread;
      const l = 1 / (Math.sqrt(X * X + Y * Y + Z * Z) + 1e-4), m = Math.random(), v = (v0 + (v1 - v0) * m * m) * l, h = Math.random(), c = kind === DROP ? 1 : 0.07 + 2.1 * h * h * h * h; if (st.air && Y < 0 && y < 6) Y = -Y;
      K.add(kind, x + X * l * jit * m, y + Math.abs(Y) * l * jit * m, z + Z * l * jit * m, X * v, Y * v, Z * v, rnd(life0, life1), width * (0.45 + 0.95 * h), trail * rnd(0.7, 1.5), grav, drag, a[0] * c, a[1] * c, a[2] * c, e[0] * c, e[1] * c, e[2] * c, delay);
    }
  };
  const sparks = (n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, v: number, life: number, width = 0.12, jit = 0): void => spray(SPARK, n, x, y, z, dx, dy, dz, spread, v * 0.12, v, life * 0.15, life, width * 0.5, 0.075, GRAVITY, 1.1, [13, 6.8, 1.5], [7, 1.8, 0.2], 0, jit);
  const glitter = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, v: number, life: number, width = 0.1, delay = 0): void => spray(GLINT, n, x, y, z, vx * 0.02, vy * 0.02 + 0.3, vz * 0.02, 0.75, v * 0.15, v, life * 0.4, life, width * 0.7, 0.012, GRAVITY, 0.5, [7, 6.5, 6], [5, 5.6, 6.6], delay);
  const embers = (n: number, x: number, y: number, z: number, r: number, life: number): void => { for (let i = Math.round(n * st.q); i > 0; i--) K.add(EMBER, x + rnd(-r, r) * 0.6, y + rnd(0, r * 0.4), z + rnd(-r, r) * 0.6, rnd(-r, r), rnd(2, r * 1.2), rnd(-r, r), rnd(life * 0.3, life), rnd(0.04, 0.09), 0.10, rnd(-2.4, 1.5), 0.7, 20, 6, 1, 6, 1, 0.1, rnd(0, 0.4)); };
  const drops = (n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, v: number, life: number, width = 0.14, jit = 0): void => spray(DROP, n, x, y, z, dx, dy, dz, spread, v * 0.2, v, life * 0.5, life, width, 0.06, GRAVITY, 0.4, [0.9, 0.95, 1], [0.8, 0.9, 1], 0, jit);
  /** Grains and gravel that draw dark lines through the air. */
  const grit = (n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, v: number, life: number, c: RGB, width = 0.1): void => spray(DROP, n, x, y, z, dx, dy, dz, spread, v * 0.25, v, life * 0.5, life, width, 0.05, GRAVITY, 0.25, c, c);

  const take = (n: number): number => { n = Math.min(st.rubble, Math.ceil(n * st.q)); st.rubble -= n; return Math.max(0, n); };
  /** Length, thickness and depth of a piece, r = its size in metres. */
  const cut = (k: number, r: number): RGB => {
    switch (k) {
      case BRICK: return [0.235, 0.075, 0.115]; case CLUMP: { const m = rnd(0.9, 1.35); return [0.71 * m, 0.225 * m, 0.24]; } case SLAB: return [r, Math.min(rnd(0.10, 0.28), r * 0.4), r * rnd(0.6, 1)]; case SPLINTER: return [r * 1.6 + 0.15, 0.04 + r * 0.09, 0.05 + r * 0.12];
      case SHEET: return [r * 1.2, r * 0.28, r]; case ROD: { const a = r * 2.4 + 0.1; return a > BIG ? [a, r * 0.4, r * 0.4] : [a, 0.04, 0.04]; } case ANGLE: { const a = r * 2.2 + 0.15; return a > BIG ? [a, 0.14 + r * 0.1, 0.14 + r * 0.1] : [a, 0.09, 0.09]; } case FRAME: return [1.1, 1.5, 0.08]; case BLINDS: return [1.3, 1.1, 0.10];
      case CHAIR: return [0.62, 1.0, 0.62]; case SCREEN: return [0.58, 0.46, 0.22]; case DESK: return [1.5, 0.74, 0.75]; case SHELF: return [0.9, 1.7, 0.36]; default: return [r, r * rnd(0.6, 0.9), r * rnd(0.7, 1)];
    }
  };
  const PAINT: Record<number, readonly RGB[]> = { [CHAIR]: [[0.045, 0.05, 0.06], [0.16, 0.04, 0.035], [0.04, 0.07, 0.14]], [SCREEN]: [[0.04, 0.04, 0.045]], [DESK]: [[0.36, 0.25, 0.15], [0.33, 0.32, 0.31], [0.24, 0.14, 0.08]], [SHELF]: [[0.24, 0.25, 0.24], [0.32, 0.22, 0.13]], [BLINDS]: [[0.44, 0.43, 0.40]], [FRAME]: [[0.42, 0.42, 0.41], [0.07, 0.07, 0.075]] };
  /** Hard pieces, r0..r1 = size in metres. Every small one brings three more along, so four in five are smaller than 0.6 m; the large ones drag dust behind them and kick some up where they land. */
  const rubble = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, r0: number, r1: number, kinds: readonly number[], c: RGB, at = 3): void => {
    for (n = take(n); n > 0; n--) {
      const u = Math.random(), top = Math.min(r1, 2.2), r = r0 + (top - r0) * (u < 0.52 ? rnd(0, 0.22) : u < 0.90 ? rnd(0.22, 0.6) : rnd(0.6, 1)), k = kinds[(Math.random() * kinds.length) | 0], own = PAINT[k], t = rnd(0.8, 1.12), p = own ? own[(Math.random() * own.length) | 0] : c;
      const mat = k === SHEET || k === ANGLE || k === ROD || k === FRAME ? METAL : k === SPLINTER ? WOOD : k === TUFT ? SOFT : own ? THING : STONE, [a, h, w] = cut(k, r), X = x + rnd(-at, at), Y = Math.max(ground.land(x, z) + 0.3, y + rnd(-at, at)), Z = z + rnd(-at, at), big = Math.max(a, w), slow = 1 / (0.8 + big * 0.3), U = (vx * rnd(0.3, 1.1) + rnd(-jit, jit)) * slow, V = (vy * rnd(0.3, 1.1) + rnd(-0.3, 1) * jit) * slow, W0 = (vz * rnd(0.3, 1.1) + rnd(-jit, jit)) * slow;
      D.add(k, mat, X, Y, Z, U, V, W0, a, h, w, p[0] * t, p[1] * t, p[2] * t, k === TUFT ? 1.6 : k === BLINDS ? 0.8 : 0.1); if (big <= BIG) { D.again(3, 2.4); continue; } if (mat !== STONE) { if (mat === METAL && r > 0.8 && st.thuds >= 1 && D.down.t < 5) { st.thuds--; const { x: X1, y: Y1, z: Z1, t: wait, v } = D.down; later(wait, () => sparks(10, X1, Y1 + 0.2, Z1, 0, 0.5, 0, 0.8, 10 + v * 0.6, 0.8, 0.06)); } continue; }
      K.add(WAKE, X, Y, Z, U, V, W0, 1.3, big * 0.55, 0.26, GRAVITY, 0.1, 0.42, 0.39, 0.35, 0.42, 0.39, 0.35);
      if (st.thuds >= 1 && D.down.t < 5) { st.thuds--; const { x: X1, z: Z1, t: wait } = D.down; later(wait, () => billow(X1, Z1, 0, 0, big * 0.8, big * 2.6, rnd(1.4, 2.4), [c[0] * 0.5 + 0.22, c[1] * 0.5 + 0.21, c[2] * 0.5 + 0.19], 0.7, 0, 0.3)); }
    }
  };
  /** Glass: crumbs and blades, and the flashes they make on the way down. */
  const panes = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, r0: number, r1: number, at = 3): void => { for (n = take(n); n > 0; n--) { const m = Math.random(), r = r0 + (r1 - r0) * m * m * m; D.add(SHARD, GLASS, x + rnd(-at, at), Math.max(ground.land(x, z) + 0.3, y + rnd(-at, at)), z + rnd(-at, at), vx * rnd(0.2, 1) + rnd(-jit, jit), vy * rnd(0.2, 1) + rnd(-0.5, 0.8) * jit, vz * rnd(0.2, 1) + rnd(-jit, jit), r, 0.012, r * rnd(0.5, 1), 0.20, 0.30, 0.30, r > 0.5 ? 0.5 : 0.25); } };
  const papers = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, at = 3): void => { for (n = take(n); n > 0; n--) { const c = rnd(0.62, 0.8); D.add(PAPER, SOFT, x + rnd(-at, at), y + rnd(-at, at) * 0.6, z + rnd(-at, at), vx * rnd(0.3, 1.2) + rnd(-jit, jit), vy * rnd(0.3, 1.2) + rnd(0, 1) * jit, vz * rnd(0.3, 1.2) + rnd(-jit, jit), 0.30, 0.05, 0.21, c, c * 0.98, c * 0.92, rnd(2.6, 5)); } };

  /** Thrown past the lens: pieces that miss it by a metre or three, t0..t1 seconds of the world from now. In slow motion one watches them come. */
  const past = (n: number, x: number, y: number, z: number, t0: number, t1: number, kinds: readonly number[], c: RGB, r0: number, r1: number): void => {
    const dx = eye.x - x, dy = eye.y - y, dz = eye.z - z, d = Math.hypot(dx, dy, dz), h = Math.hypot(dx, dz) + 1e-3, k = 0.1; if (d < 7 || d > 80) return;
    for (n = Math.round(n * (0.5 + 0.5 * st.q)); n > 0; n--) {
      const t = rnd(t0, t1) * (0.6 + 0.4 * Math.min(1.5, d / 28)), a = rnd(0, TAU), m = rnd(1.5, 4), i = kinds[(Math.random() * kinds.length) | 0], r = rnd(r0, r1), sx = x + rnd(-2, 2), sy = Math.max(ground.land(x, z) + 0.4, y + rnd(-1, 3)), sz = z + rnd(-2, 2), e = (1 - Math.exp(-k * t)) / k, fall = -GRAVITY / k, q = rnd(0.8, 1.1);
      const X = eye.x + (dz / h) * Math.cos(a) * m, Y = eye.y + Math.sin(a) * m * 0.8 + 0.3, Z = eye.z - (dx / h) * Math.cos(a) * m, vx = (X - sx) / e, vy = (Y - sy - fall * t) / e + fall, vz = (Z - sz) / e;
      if (i === SHARD) D.add(SHARD, GLASS, sx, sy, sz, vx, vy, vz, r, 0.012, r * rnd(0.5, 1), 0.20, 0.30, 0.30, k); else { const [l, w, b] = cut(i, r); D.add(i, i === SPLINTER ? WOOD : i === SHEET || i === ANGLE || i === ROD ? METAL : STONE, sx, sy, sz, vx, vy, vz, l, w, b, c[0] * q, c[1] * q, c[2] * q, k); }
      if (Math.random() < 0.5) for (let j = 0; j < 3; j++) K.add(SPARK, sx, sy, sz, vx * rnd(0.85, 1.15) + rnd(-6, 6), vy + rnd(-6, 6), vz * rnd(0.85, 1.15) + rnd(-6, 6), t * rnd(0.6, 1.1), 0.045, 0.05, GRAVITY, 0.1, 15, 8, 2, 9, 2.6, 0.3);
    }
  };
  /** Dust racing out along the streets as one front: a few wide sprites side by side, each going its own way round the corners. */
  const skirt = (x: number, z: number, r0: number, n: number, v: number, s0: number, s1: number, life: number, c: RGB, alpha = 0.9, delay = 0): void => { n = Math.max(4, Math.round(n * Math.min(1.1, st.q + 0.2))); const a0 = rnd(0, TAU); for (let i = 0; i < n; i++) { const a = a0 + ((i + rnd(-0.3, 0.3)) / n) * TAU, C = Math.cos(a), Z = Math.sin(a), k = i % 3 ? rnd(0.86, 1.08) : rnd(0.5, 0.8); billow(x + C * r0, z + Z * r0, C * v * k, Z * v * k, s0 * rnd(0.85, 1.15), s1 * rnd(0.8, 1.2), life * rnd(0.8, 1.15), c, alpha, delay, 0.9); } };
  /** A crown of fingers, up0..up1 = their height above the ground in radians. */
  const spikes = (n: number, x: number, y: number, z: number, long: number, wide: number, life: number, c: RGB, up0: number, up1: number, fx = 0, fz = 0, heat = 0): void => {
    n = Math.round(n * Math.min(1.1, st.q + 0.2)); const a0 = rnd(0, TAU); for (let i = 0; i < n; i++) { const a = a0 + ((i + rnd(-0.6, 0.6)) / n) * TAU, h = rnd(0, 1), el = up0 + (up1 - up0) * h * (0.45 + 0.55 * h), far = (0.28 + 0.95 * rnd(0, 1) * rnd(0.6, 1)) * (1.12 - 0.35 * h), X = Math.cos(a) * Math.cos(el) + fx, Y = Math.sin(el), Z = Math.sin(a) * Math.cos(el) + fz, l = 1 / Math.hypot(X, Y, Z); finger(x, y, z, X * l, Y * l, Z * l, long * far, wide * rnd(0.7, 1.2) * Math.sqrt(far + 0.25), life * (0.55 + 0.5 * far), c, heat); } // no two alike: a row of equal ones reads as palm trees
  };
  const burn = (x: number, y: number, z: number, size: number): void => {
    const heap = rubbleAt(x, z); if (heap > 0.4) y = Math.max(y, ground.land(x, z) + heap); // on the rubble, not under it
    let n = 0, weakest: Emitter | null = null; for (const e of emitters) if (e.kind === E.Fire) { if ((e.x - x) ** 2 + (e.y - y) ** 2 + (e.z - z) ** 2 < (e.size + size) ** 2 * 1.2) { e.size = Math.min(12, Math.max(e.size, size)); return; } n++; if (!weakest || e.size < weakest.size) weakest = e; }
    if (n >= T.fires) { if (!weakest || weakest.size > size) return; weakest.kind = E.Off; } emitter(E.Fire, x, y, z, 0, 0, 0, size, 1e9);
  };
  /** Set light to a few freshly broken cells near a blast, once things have flown apart. */
  const kindle = (x: number, y: number, z: number, r: number, n: number, size: number): void => later(0.9, () => { for (let i = 0, k = st.recentAt; i < recent.length && n > 0; i++) { const c = recent[(k += 7) % recent.length]; if (c.on && (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2 < r * r) { c.on = false; n--; burn(c.x, c.y - 2, c.z, size * rnd(0.6, 1.2)); } } });
  /** Burning bits that arc out and leave a line of smoke. */
  const trails = (n: number, x: number, y: number, z: number, v: number, size: number, fx = 0, fz = 0): void => { for (let i = Math.round(n * Math.min(1.1, st.q)); i > 0; i--) { const a = rnd(0, TAU), e = rnd(0.3, 1.2), k = v * rnd(0.5, 1.1); emitter(E.Trail, x, y, z, Math.cos(a) * Math.cos(e) * k + fx, Math.sin(e) * k, Math.sin(a) * Math.cos(e) * k + fz, size * rnd(0.7, 1.3), rnd(1.4, 2.4)); } };

  /**
   * The workhorse, a fuel-air blast. s = overall scale (1 = about 40 m of fire), v = where the momentum goes. One mass: a white-hot heart, lobes pushed out of it and braked, black smoke pressing out between them.
   * It opens while the world is slow, lets go of the ground and climbs out of the picture: after two seconds one sees the street again.
   */
  const detonate = (x: number, y: number, z: number, s: number, vx: number, vy: number, vz: number, o: { heat?: number; life?: number; rise?: number; ring?: number; sparks?: number; trail?: number; front?: number; dirt?: RGB; /** 1 / seconds it takes to open. */ open?: number } = {}): void => {
    const heat = o.heat ?? 1, life = o.life ?? 3.4, rise = (o.rise ?? 1) * 8.5, k = o.open ?? 7, floor = st.air ? ground.top(x, z) : -1e9, low = y - floor < 22 * s, n = st.low ? 3 : 5, dirt = o.dirt ?? STREET, mx = vx * 0.16, mz = vz * 0.16, a0 = rnd(0, TAU);
    glow(LOOK.flare, x, y + 2, z, 44 * s, 64 * s, 0.07, 22, 17, 12); glow(LOOK.glow, x, y + 7 * s, z, 30 * s, 46 * s, 0.2, 6, 3, 1.1); light(x, y + 9 * s, z, 23000 * s * s, 1.7 * Math.sqrt(s), 1, 0.52, 0.20, 12 * s); jolt(x, y, z, 0.9 * s, 200 * s, 0.8 * Math.min(1, s)); wave(x, y, z, 320, 0.5 + 0.25 * s, Math.min(1, s));
    if (st.air && (o.front ?? 1) > 0) front(x, y, z, 150 * s * (o.front ?? 1), 360, 240, 0, low ? 0.9 : 0.3, 1.2);
    bloom(lobe(fireball(x, y + 2, z, 0, 0, 0, 22 * s, life * 1.15, heat * 1.5, 0, 2), mx / 12, 1, mz / 12, 13 * s, rise, k), k, 0.42);
    for (let i = 0; i < n; i++) { const a = a0 + (i / n) * TAU + rnd(-0.3, 0.3), e = low ? rnd(0.15, 1.1) : rnd(-0.7, 0.8), C = Math.cos(e); bloom(lobe(fireball(x, y + 2 * s, z, 0, 0, 0, rnd(12, 17) * s, life * rnd(0.75, 1), heat * rnd(0.95, 1.2), rnd(0, 0.05), 1.5), Math.cos(a) * C, Math.sin(e) + 0.25, Math.sin(a) * C, rnd(11, 18) * s, rise * rnd(0.7, 1.1), k), k * rnd(0.85, 1.2), 0.32); }
    if (mx * mx + mz * mz > 9) { const l = 1 / Math.hypot(mx, mz), t = st.low ? 1 : 2; for (let i = 1; i <= t; i++) bloom(lobe(fireball(x, y + 3 * s, z, 0, 0, 0, (15 - 3 * i) * s, life * 0.8, heat * 1.1, 0.03 * i, 1.6), mx * l, 0.45, mz * l, (12 + 9 * i) * s, rise * 0.8, k), k); } // where the momentum goes
    for (let i = st.low ? 1 : 3; i > 0; i--) { const a = a0 + ((i + 0.5) / 3) * TAU + rnd(-0.3, 0.3), e = rnd(0.7, 1.35), C = Math.cos(e), p = lobe(puff(x, y + 7 * s, z, 0, 0, 0, 5 * s, rnd(12, 16) * s, life * rnd(1.0, 1.35), SOOT, 0.95, rnd(0.2, 0.5), 1.2), Math.cos(a) * C, Math.sin(e), Math.sin(a) * C, rnd(18, 25) * s, rise * 1.35, k); if (p) { p.f0 = 0.26; p.grow = 5; } }
    if (low && (o.ring ?? 1) > 0) skirt(x, z, 7 * s, 9 * (o.ring ?? 1), 58 * s, 5 * s, 15 * s, 3.8, dirt, 0.72);
    sparks(130 * (o.sparks ?? 1) * s, x, y + 2, z, vx * 0.006, 0.45, vz * 0.006, 0.85, 140 * Math.sqrt(s), 1.5, 0.13, 12 * s); embers(40 * s, x, y + 6 * s, z, 20 * s, 3); if (low) grit(150 * s, x, y + 1, z, vx * 0.004, 0.7, vz * 0.004, 0.75, 75 * Math.sqrt(s), 3, [0.09, 0.08, 0.07], 0.16); trails((o.trail ?? 1) * (st.low ? 2 : 5), x, y + 3, z, 44 * Math.sqrt(s), 0.8 * s, vx * 0.3, vz * 0.3);
  };
  return { T, S, K, D, W, ground, flashes, emitters, waves, queue, recent, eye, st, later, light, jolt, wave, front, emitter, tint, fireball, lobe, bloom, finger, mushroom, puff, billow, glow, spray, sparks, glitter, embers, drops, grit, rubble, panes, papers, past, skirt, spikes, burn, kindle, trails, detonate };
}
export type Kit = ReturnType<typeof makeKit>;
