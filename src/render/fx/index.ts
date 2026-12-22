/**
 * Fire, smoke, dust, sparks and rubble. This file is the choreography: which event throws what. The machinery lives in
 * sprites.ts (relit flipbook billboards), streaks.ts (ballistic sparks), debris.ts (mesh rubble) and field.ts (shadowing and glow).
 */
import * as THREE from 'three';
import { GRAVITY, WATER_Y } from '../../config.ts';
import { cellCenter } from '../../sim/city.ts';
import type { CityLayout, Quality, SimEvent, StructStyle } from '../../types.ts';
import type { ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { LAYER_FX } from '../passes.ts';
import { isMobile } from '../quality.ts';
import { ATLAS_FILES } from './atlas.ts';
import { BEAM, BRICK, Debris, LUMP, PANEL, REBAR, SLAB } from './debris.ts';
import { Field } from './field.ts';
import * as P from './sprites.ts';
import { CRACKLE, EMBER, GLINT, SPARK, Streaks } from './streaks.ts';

/** Matches post.ts' Distortion: a refracting shock front. strength 0 = slot unused. */
export interface Wave { x: number; y: number; z: number; radius: number; width: number; strength: number }
export interface Fx extends RenderModule {
  preload(onProgress?: (p: number) => void): Promise<void>;
  readonly lights: THREE.PointLight[];
  readonly blast: { pos: THREE.Vector3; intensity: number; color: THREE.Color };
  shake: number; flash: number;
  /** Fixed set of refraction sources for post; ignore entries with strength 0. */
  readonly distortions: readonly Wave[];
  /** Put one of everything in front of the camera so a warm-up render compiles and uploads it; call reset() afterwards. Also warms the CPU side. */
  prime(camera: THREE.PerspectiveCamera): void;
  readonly stats: { sprites: number; layers: number; debris: number; fires: number };
  reset(): void;
}

const TIER = {
  low: { sprites: 900, streaks: 1800, rubble: 420, kinds: 3, layers: 14, fires: 6 }, medium: { sprites: 1700, streaks: 4500, rubble: 1000, kinds: 6, layers: 26, fires: 10 },
  high: { sprites: 2600, streaks: 8000, rubble: 1700, kinds: 6, layers: 42, fires: 14 }, ultra: { sprites: 3400, streaks: 12000, rubble: 2400, kinds: 6, layers: 60, fires: 16 },
} as const;
const rnd = (a: number, b: number) => a + Math.random() * (b - a), TAU = Math.PI * 2;
const METAL = new Set<StructStyle>(['tank', 'container', 'billboard', 'crane', 'ship', 'canopy']);
const GLASSY = new Set<StructStyle>(['glass', 'greenhouse', 'retail']);
interface Flash { x: number; y: number; z: number; r: number; g: number; b: number; power: number; age: number; life: number; pow: number; now: number }
/** Long-lived sources. FIRE sits still, TRAILER/SHELL fly ballistically, JET and WATER blow along (vx,vy,vz). */
const enum E { Off, Fire, Trailer, Shell, Jet, Water, Billow }
interface Emitter { kind: E; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; acc: number; acc2: number; seed: number; r: number; g: number; b: number; flick: number }

/** Merge a lossy greyscale image into the alpha of `rgb`; `columns` = 2 when it only covers the left half. Compression noise near zero is cut. */
function withAlpha(renderer: THREE.WebGLRenderer, rgb: THREE.Texture, grey: THREE.Texture, columns: 1 | 2): THREE.Texture {
  const { width, height } = rgb.image as HTMLImageElement, rt = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
  const mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { a: { value: rgb }, b: { value: grey } }, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D a, b; varying vec2 v; void main() { float x = v.x * ${columns}.0; gl_FragColor = vec4(texture2D(a, v).rgb, x < 1.0 ? clamp((texture2D(b, vec2(x, v.y)).r - 0.016) / 0.984, 0.0, 1.0) : 0.0); }` });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), old = renderer.getRenderTarget(); quad.frustumCulled = false;
  renderer.setRenderTarget(rt); renderer.render(quad, new THREE.Camera()); renderer.setRenderTarget(old);
  mat.dispose(); quad.geometry.dispose(); rgb.dispose(); grey.dispose(); return rt.texture;
}

export function createFx(layout: CityLayout, models: Pick<ModelLibrary, 'debris'>, quality: Quality, renderer: THREE.WebGLRenderer): Fx {
  const T = TIER[quality.tier], object = new THREE.Group(); let q = quality.particles;
  const field = new Field(layout), S = new P.Sprites(T.sprites, T.layers, field), K = new Streaks(T.streaks), D = new Debris(T.rubble, models, field, quality.tier === 'high' || quality.tier === 'ultra', T.kinds), d = S.d;
  S.mesh.layers.set(LAYER_FX); for (const m of K.group.children) m.layers.set(LAYER_FX);
  const lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffffff, 0, 0, 2); l.castShadow = false; return l; });
  object.add(S.mesh, K.group, D.group, ...lights);

  const flashes: Flash[] = Array.from({ length: 28 }, () => ({ x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, power: 0, age: 1, life: 0, pow: 2, now: 0 }));
  const emitters: Emitter[] = Array.from({ length: 96 }, () => ({ kind: E.Off, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, size: 1, acc: 0, acc2: 0, seed: 0, r: 1, g: 1, b: 1, flick: 1 }));
  const waves = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, radius: 0, width: 0, strength: 0, age: 0, life: 0, speed: 0, peak: 0 }));
  const queue: { at: number; fn: () => void }[] = [];
  const recent = Array.from({ length: 48 }, () => ({ x: 0, y: 0, z: 0, on: false })); let recentAt = 0;
  const clusterSize = new Map<number, { cells: number; tint: readonly [number, number, number] }>();
  const blast = { pos: new THREE.Vector3(), intensity: 0, color: new THREE.Color() }, camPos = new THREE.Vector3();
  let time = 0, ground = true, shake = 0, flash = 0, dustTokens = 30, rubbleTokens = 160, lastSat = -9, lastBig = -9, wreckAcc = 0, fires = 0;
  const c3: [number, number, number] = [0, 0, 0], tv = new THREE.Vector3(), tq = new THREE.Quaternion();

  // ── Building blocks ─────────────────────────────────────────────────────────────────────────
  const later = (dt: number, fn: () => void) => { if (queue.length < 160) queue.push({ at: time + dt, fn }); };
  const light = (x: number, y: number, z: number, power: number, life: number, r = 1, g = 0.52, b = 0.2, pow = 2) => {
    let f = flashes[0]; for (const c of flashes) { if (c.life <= 0) { f = c; break; } if (c.now < f.now) f = c; }
    f.x = x; f.y = y; f.z = z; f.r = r; f.g = g; f.b = b; f.power = power; f.age = 0; f.life = life; f.pow = pow; f.now = power;
  };
  const jolt = (x: number, y: number, z: number, amount: number, range: number, bright = 0) => {
    const k = 1 / (1 + ((x - camPos.x) ** 2 + (y - camPos.y) ** 2 + (z - camPos.z) ** 2) / (range * range)); shake = Math.min(1, shake + amount * k); flash = Math.max(flash, Math.min(1, bright * k * 1.4));
  };
  const wave = (x: number, y: number, z: number, speed: number, life: number, peak: number) => { let w = waves[0]; for (const c of waves) if (c.strength < w.strength) w = c; Object.assign(w, { x, y, z, speed, life, peak, age: 0, radius: 2, width: 6, strength: peak }); };
  const emitter = (kind: E, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): Emitter => {
    let e = emitters[0]; for (const c of emitters) { if (c.kind === E.Off) { e = c; break; } if (c.life - c.age < e.life - e.age) e = c; }
    return Object.assign(e, { kind, x, y, z, vx, vy, vz, size, life, age: 0, acc: 0, acc2: rnd(0, 1), seed: rnd(0, 100), r: 1, g: 1, b: 1, flick: 1 });
  };
  /** Rolling fuel fire that chars into black smoke. `size` = final half-width of the billboard. */
  const fireball = (x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, heat = 1, delay = 0, prio = 1): number => {
    const o = S.add(P.FIREBALL, x, y, z, vx, vy, vz, size * 0.62, size * 1.12, life, prio); if (o < 0) return o;
    d[o + P.AGE] = -delay; d[o + P.ROT] = rnd(-0.6, 0.6); d[o + P.SPIN] = rnd(-0.12, 0.12) / life; d[o + P.DRAG] = 1.7; d[o + P.BUOY] = ground ? 3.5 + size * 0.09 : 0; d[o + P.WIND] = ground ? 1 : 0; d[o + P.TURB] = ground ? 2 : 0;
    d[o + P.HEAT] = heat * rnd(0.88, 1.08); d[o + P.FADEOUT] = 0.7; d[o + P.ERODE] = 0.75; d[o + P.FADEIN] = 0.004; const k = rnd(0.045, 0.07); S.tint(o, k, k * 0.9, k * 0.82); return o;
  };
  /** Rounded billow. albedo ~0.04 = oil smoke, ~0.45 = concrete dust. */
  const puff = (x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, r: number, g: number, b: number, alpha = 0.9, delay = 0, prio = 0.5): number => {
    const o = S.add(P.PUFF, x, y, z, vx, vy, vz, s0, s1, life, prio); if (o < 0) return o;
    d[o + P.AGE] = -delay; d[o + P.ROT] = rnd(-3, 3); d[o + P.SPIN] = rnd(-0.5, 0.5) / Math.sqrt(life); d[o + P.DRAG] = 0.8; d[o + P.WIND] = 1; d[o + P.TURB] = 1.6; d[o + P.F0] = rnd(0, 14); d[o + P.FADEIN] = Math.min(0.12, 0.25 / life); d[o + P.FADEOUT] = 0.35; d[o + P.ERODE] = 0.7; d[o + P.ALPHA] = alpha;
    const k = rnd(0.86, 1.1); S.tint(o, r * k, g * k, b * k); return o;
  };
  const glow = (sheet: number, x: number, y: number, z: number, s0: number, s1: number, life: number, r: number, g: number, b: number, out = 0.1): number => {
    const o = S.add(sheet, x, y, z, 0, 0, 0, s0, s1, life, 2); if (o >= 0) { S.tint(o, r, g, b); d[o + P.FADEIN] = 0.01; d[o + P.FADEOUT] = out; d[o + P.SOFT] = 0.5; d[o + P.REAL] = sheet === P.SHELL ? 0 : 0.4; } return o;
  };
  /** Cone (spread 0) to full sphere (spread 1) of streaks around a direction. */
  const spray = (kind: number, n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, v0: number, v1: number, life0: number, life1: number, width: number, trail: number, grav: number, drag: number, r: number, g: number, b: number, r2: number, g2: number, b2: number, delay = 0, jit = 0) => {
    for (let i = Math.round(n * q); i > 0; i--) {
      const u = rnd(-1, 1), a = rnd(0, TAU), s = Math.sqrt(1 - u * u); let X = Math.cos(a) * s, Y = u, Z = Math.sin(a) * s; X = dx + (X - dx) * spread; Y = dy + (Y - dy) * spread; Z = dz + (Z - dz) * spread;
      const l = 1 / (Math.sqrt(X * X + Y * Y + Z * Z) + 1e-4), m = Math.random(), v = (v0 + (v1 - v0) * m * m) * l, c = rnd(0.6, 1.3); if (ground && Y < 0 && y < 6) Y = -Y;
      K.add(kind, x + X * l * jit * m, y + Math.abs(Y) * l * jit * m, z + Z * l * jit * m, X * v, Y * v, Z * v, rnd(life0, life1), width * rnd(0.6, 1.4), trail, grav, drag, r * c, g * c, b * c, r2 * c, g2 * c, b2 * c, delay);
    }
  };
  const sparks = (n: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, spread: number, v: number, life: number, width = 0.12, jit = 0) =>
    spray(SPARK, n, x, y, z, dx, dy, dz, spread, v * 0.15, v, life * 0.35, life, width, 0.055, GRAVITY, 0.9, 30, 14, 4, 18, 3.6, 0.5, 0, jit);
  const embers = (n: number, x: number, y: number, z: number, r: number, life: number) => { for (let i = Math.round(n * q); i > 0; i--) K.add(EMBER, x + rnd(-r, r), y + rnd(0, r * 0.6), z + rnd(-r, r), rnd(-r, r) * 0.7, rnd(2, r * 0.9), rnd(-r, r) * 0.7, rnd(life * 0.3, life), rnd(0.07, 0.16), 0.05, rnd(-2.4, 0.4), 0.7, 16, 5, 0.9, 7, 1.4, 0.15, rnd(0, 0.6)); };
  const rubble = (n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, jit: number, r0: number, r1: number, kinds: readonly number[], tint: readonly [number, number, number]) => {
    n = Math.min(rubbleTokens, Math.ceil(n * Math.min(1, q))); rubbleTokens -= n;
    for (; n > 0; n--) { const m = Math.random(), r = r0 + (r1 - r0) * m * m, k = kinds[(Math.random() * kinds.length) | 0]; D.add(k, x + rnd(-3, 3), Math.max(0.5, y + rnd(-3, 3)), z + rnd(-3, 3), vx * rnd(0.3, 1.1) + rnd(-jit, jit), vy * rnd(0.3, 1.1) + rnd(-0.3, 1) * jit, vz * rnd(0.3, 1.1) + rnd(-jit, jit), r, tint[0], tint[1], tint[2], r > 0.9 && Math.random() < 0.5); }
  };
  /** Dust shock racing out along the street. */
  const dustRing = (x: number, z: number, r0: number, n: number, v: number, s0: number, s1: number, life: number, tint: readonly [number, number, number], alpha = 0.85) => {
    n = Math.round(n * Math.min(1.2, q + 0.15)); const a0 = rnd(0, TAU);
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + rnd(-0.3, 0.3)) / n) * TAU, c = Math.cos(a), s = Math.sin(a), k = rnd(0.55, 1.2), o = puff(x + c * r0, s0 * 0.4, z + s * r0, c * v * k, rnd(0.5, 4), s * v * k, s0 * rnd(0.8, 1.2), s1 * rnd(0.7, 1.25), life * rnd(0.7, 1.2), tint[0], tint[1], tint[2], alpha, 0, 0.8);
      if (o >= 0) { d[o + P.DRAG] = 1.05; d[o + P.FLOORED] = 1; d[o + P.WIND] = 0.4; d[o + P.GROW] = 2; d[o + P.TURB] = 2.5; d[o + P.FADEOUT] = 0.5; }
    }
  };
  const STREET = [0.34, 0.3, 0.26] as const;
  const burn = (x: number, y: number, z: number, size: number) => {
    let n = 0, weakest: Emitter | null = null; for (const e of emitters) if (e.kind === E.Fire) { if ((e.x - x) ** 2 + (e.y - y) ** 2 + (e.z - z) ** 2 < (e.size + size) ** 2 * 0.8) { e.size = Math.min(18, Math.max(e.size, size)); return; } n++; if (!weakest || e.size < weakest.size) weakest = e; }
    if (n >= T.fires) { if (!weakest || weakest.size > size) return; weakest.kind = E.Off; }
    emitter(E.Fire, x, y, z, 0, 0, 0, size, 1e9);
  };
  /** Set light to a few freshly broken cells near a blast, once things have flown apart. */
  const kindle = (x: number, y: number, z: number, r: number, n: number, size: number) => later(0.9, () => { for (let i = 0, k = recentAt; i < recent.length && n > 0; i++) { const c = recent[(k += 7) % recent.length]; if (c.on && (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2 < r * r) { c.on = false; n--; burn(c.x, c.y - 3, c.z, size * rnd(0.6, 1.2)); } } });
  const trailers = (n: number, x: number, y: number, z: number, v: number, size: number, fx = 0, fz = 0) => { for (let i = Math.round(n * Math.min(1.2, q + 0.1)); i > 0; i--) { const a = rnd(0, TAU), e = rnd(0.25, 1.25), k = v * rnd(0.45, 1.1); emitter(E.Trailer, x, y, z, Math.cos(a) * Math.cos(e) * k + fx, Math.sin(e) * k, Math.sin(a) * Math.cos(e) * k + fz, size * rnd(0.6, 1.3), rnd(1.6, 3.4)); } };

  /** The workhorse. s = overall scale (1 = ~55 m cloud), dir = where the momentum goes. */
  const detonate = (x: number, y: number, z: number, s: number, vx: number, vy: number, vz: number, o: { heat?: number; life?: number; rise?: number; clean?: boolean; ring?: number; sparks?: number; trail?: number; smoke?: number } = {}) => {
    const low = quality.tier === 'low', n = low ? 7 : Math.round(9 + 7 * q), heat = o.heat ?? 1, life = o.life ?? 4, rise = o.rise ?? 1, floor = ground ? field.top(x, z) : -1e9, onGround = y - floor < 26 * s;
    glow(P.FLARE, x, y, z, 95 * s, 150 * s, 0.13, 30, 24, 17); glow(P.GLOW, x, y + 4 * s, z, 70 * s, 150 * s, 0.5, 6, 2.7, 0.9);
    light(x, y + 14 * s, z, 110000 * s * s, 2.8 * Math.sqrt(s), 1, 0.47, 0.15, 1.8); jolt(x, y, z, 0.9 * s, 230 * s, 0.95 * Math.min(1, s)); wave(x, y, z, 300, 0.55 + 0.25 * s, Math.min(1, s));
    fireball(x, y + 8 * s, z, vx * 0.4, vy * 0.2 + 7 * rise, vz * 0.4, 50 * s, life * 1.15, heat * 1.12, 0, 2); for (const r of [6, 11]) { const a = rnd(0, TAU), h = fireball(x + Math.cos(a) * r * s, y + rnd(4, 14) * s, z + Math.sin(a) * r * s, Math.cos(a) * 9 * s + vx * 0.3, rnd(8, 20) * s * rise, Math.sin(a) * 9 * s + vz * 0.3, 40 * s, life, heat * 1.1, 0, 2); if (h >= 0) d[h + P.F0] = 5; }
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd(-0.3, 0.3), e = onGround ? rnd(0.05, 1.1) : rnd(-0.9, 1.2), v = rnd(24, 62) * s, c = Math.cos(e) * v, r = rnd(4, 13) * s, fw = rnd(0.2, 1);
      fireball(x + Math.cos(a) * r, y + Math.sin(e) * r + 3 * s, z + Math.sin(a) * r, Math.cos(a) * c + vx * fw, Math.sin(e) * v * 0.9 + vy * fw * 0.4 + 6 * rise, Math.sin(a) * c + vz * fw, rnd(20, 36) * s, life * rnd(0.75, 1.15), heat * rnd(0.88, 1.18), Math.random() < 0.35 ? rnd(0.04, 0.28) : 0, 1.5);
    }
    if (onGround && (o.ring ?? 1) > 0) dustRing(x, z, 8 * s, 20 * (o.ring ?? 1), 78 * s, 7 * s, 24 * s, 5.5, STREET, 0.75);
    if (!o.clean) for (let i = Math.round((low ? 4 : 13) * (o.smoke ?? 1)); i > 0; i--) { const k = rnd(0.032, 0.055), p = puff(x + rnd(-14, 14) * s + vx * 0.3, y + rnd(4, 24) * s, z + rnd(-14, 14) * s + vz * 0.3, rnd(-5, 5) * s + vx * 0.1, rnd(9, 17) * s * rise, rnd(-5, 5) * s + vz * 0.1, 15 * s, rnd(34, 52) * s, rnd(10, 17), k * 1.05, k, k * 0.95, 0.92, rnd(0.8, 2.6), 1); if (p >= 0) { d[p + P.BUOY] = 2.2 * rise; d[p + P.DRAG] = 0.35; d[p + P.FADEOUT] = 0.5; } }
    sparks(230 * (o.sparks ?? 1) * s, x, y + 2, z, vx * 0.006, 0.45, vz * 0.006, 0.85, 150 * Math.sqrt(s), 2.4, 0.16, 26 * s); embers(150 * s, x, y + 8 * s, z, 26 * s, 18);
    trailers((o.trail ?? 1) * (low ? 4 : 11), x, y + 3, z, 62 * Math.sqrt(s), 2.4 * s, vx * 0.35, vz * 0.35);
  };

  // ── Set pieces ──────────────────────────────────────────────────────────────────────────────
  const vacuumBurst = (x: number, y: number, z: number, s: number, vx: number, vy: number, vz: number) => {
    lastSat = time; glow(P.FLARE, x, y, z, 75 * s, 130 * s, 0.22, 26, 24, 24); glow(P.GLOW, x, y, z, 30 * s, 150 * s, 0.7, 3.5, 2.4, 2.8); light(x, y, z, 80000 * s * s, 1.2, 1, 0.75, 0.55); jolt(x, y, z, 0.55, 160, 0.5);
    const sh = glow(P.SHELL, x, y, z, 6 * s, 120 * s, 0.9, 0.7, 0.85, 1.1, 0.02); if (sh >= 0) d[sh + P.GROW] = 1.6; wave(x, y, z, 190, 0.6, 0.6);
    for (let i = quality.tier === 'low' ? 3 : 6; i > 0; i--) { const o = fireball(x + rnd(-4, 4), y + rnd(-4, 4), z + rnd(-4, 4), vx * 0.5 + rnd(-26, 26) * s, vy * 0.5 + rnd(-26, 26) * s, vz * 0.5 + rnd(-26, 26) * s, rnd(14, 24) * s, rnd(0.8, 1.4), 1.1); if (o >= 0) { d[o + P.DRAG] = 0.3; d[o + P.F1] = 40; d[o + P.FADEOUT] = 0.3; } }
    const g = (n: number, v: number, w: number, r: number, gg: number, b: number, l: number) => spray(GLINT, n, x, y, z, vx * 0.004, vy * 0.004, vz * 0.004, 0.9, v * 0.2, v, l * 0.5, l, w, 0.05, 0, 0.05, r, gg, b, r, gg, b);
    g(220 * s, 130, 0.35, 16, 12, 6, 3.5); g(120 * s, 70, 0.5, 12, 14, 18, 4.5); spray(SPARK, 160 * s, x, y, z, 0, 0, 0, 1, 40, 230, 0.5, 1.6, 0.25, 0.09, 0, 0.1, 30, 18, 8, 18, 5, 1);
  };
  const HUES: readonly (readonly [number, number, number])[] = [[26, 3.2, 1.6], [4, 9, 28], [28, 15, 3.5], [3, 24, 6], [20, 4, 24], [22, 22, 24], [2.5, 20, 22]];
  const starBurst = (x: number, y: number, z: number, hue: number, s: number) => {
    const i = Math.floor((((hue % 1) + 1) % 1) * HUES.length), A = HUES[i], B = HUES[(i + 3) % HUES.length], kind = (Math.random() * 6) | 0, st = (n: number, k: number, v0: number, v1: number, l: number, w: number, tr: number, gr: number, dr: number, c: readonly number[], e: readonly number[], delay = 0) => { for (let j = Math.round(n * Math.min(1, q + 0.15)); j > 0; j--) { const u = rnd(-1, 1), a = rnd(0, TAU), h = Math.sqrt(1 - u * u), v = rnd(v0, v1) * s; K.add(k, x, y, z, Math.cos(a) * h * v, u * v, Math.sin(a) * h * v, l * rnd(0.8, 1.1), w, tr, gr, dr, c[0], c[1], c[2], e[0], e[1], e[2], delay); } };
    glow(P.FLARE, x, y, z, 26 * s, 48 * s, 0.16, 24, 22, 20); glow(P.GLOW, x, y, z, 55 * s, 90 * s, 1.1, A[0] * 0.09, A[1] * 0.09, A[2] * 0.09, 0.05); light(x, y, z, 90000 * s * s, 1.5, A[0] / 26, A[1] / 26, A[2] / 26, 1.5); jolt(x, y, z, 0.12, 120, 0.12);
    if (kind === 0) { st(150, SPARK, 92, 98, 2.3, 0.42, 0.16, 6, 1.5, A, B); st(60, SPARK, 45, 50, 1.9, 0.38, 0.14, 6, 1.5, B, A); }
    else if (kind === 1) st(130, SPARK, 60, 82, 5, 0.36, 0.95, 7, 1.05, [22, 12, 3.4], [12, 4, 0.6]);
    else if (kind === 2) { const t = rnd(0, 1.2), ct = Math.cos(t), sn = Math.sin(t); for (let j = Math.round(70 * q) + 14, m = j; j > 0; j--) { const a = (j / m) * TAU, X = Math.cos(a) * 96 * s, Y = Math.sin(a) * 96 * s; K.add(SPARK, x, y, z, X, Y * sn, Y * ct, 2.2, 0.5, 0.12, 5, 1.5, A[0], A[1], A[2], A[0], A[1], A[2]); } st(70, SPARK, 34, 40, 2, 0.4, 0.14, 5, 1.5, B, B); }
    else if (kind === 3) { st(90, SPARK, 80, 92, 1.7, 0.36, 0.3, 6, 1.4, [26, 16, 6], [18, 8, 2]); st(150, CRACKLE, 60, 92, 2.6, 0.5, 0.03, 6, 1.4, [24, 22, 18], [26, 22, 16], 0.5); }
    else if (kind === 4) { for (let j = 11; j > 0; j--) { const a = (j / 11) * TAU, v = rnd(66, 88) * s; for (let k = 0; k < 7; k++) K.add(SPARK, x, y, z, Math.cos(a) * v + rnd(-3, 3), rnd(20, 52) * s, Math.sin(a) * v + rnd(-3, 3), rnd(2.4, 3.4), 0.55, 0.55, 13, 0.9, 26, 14, 4, A[0], A[1], A[2]); } st(50, CRACKLE, 20, 34, 2.2, 0.5, 0.05, 6, 1.4, B, B); }
    else st(230, SPARK, 70, 98, 2.8, 0.36, 0.45, 6.5, 1.35, A, [22, 18, 14]);
    for (let j = 3; j > 0; j--) puff(x + rnd(-9, 9), y + rnd(-9, 9), z + rnd(-9, 9), rnd(-4, 4), rnd(-3, 1), rnd(-4, 4), 10 * s, rnd(24, 36) * s, rnd(4, 7), 0.3, 0.3, 0.33, 0.32);
  };
  const splash = (x: number, z: number, s: number) => {
    const w = [0.62, 0.68, 0.74] as const, y = WATER_Y;
    for (let i = quality.tier === 'low' ? 3 : 7; i > 0; i--) { const o = S.add(P.DUST, x + rnd(-5, 5) * s, y, z + rnd(-5, 5) * s, 0, 0, 0, 9 * s, rnd(20, 30) * s, rnd(2.2, 3.4), 1.5); if (o >= 0) { S.tint(o, ...w); d[o + P.ASPECT] = rnd(1.2, 2.1); d[o + P.F1] = 58; d[o + P.FADEOUT] = 0.45; d[o + P.ERODE] = 0.75; d[o + P.SOFT] = 0.15; d[o + P.AGE] = -rnd(0, 0.18); } }
    for (let i = Math.round(16 * Math.min(1, q + 0.2)); i > 0; i--) { const a = rnd(0, TAU), v = rnd(14, 30) * s, o = puff(x, y + 1, z, Math.cos(a) * v, rnd(1, 5), Math.sin(a) * v, 4 * s, rnd(11, 17) * s, rnd(2.5, 5), ...w, 0.55); if (o >= 0) d[o + P.DRAG] = 1.3; }
    spray(SPARK, 320 * s, x, y + 1, z, 0, 1, 0, 0.42, 14, 62 * Math.sqrt(s), 1.6, 4.2, 0.16, 0.07, GRAVITY, 0.35, 0.8, 0.85, 1, 0.5, 0.55, 0.7); jolt(x, y, z, 0.35 * s, 140);
  };
  const cellBatch: Extract<SimEvent, { t: 'cell' }>[] = [];
  const breakCells = () => {
    const n = cellBatch.length; if (!n) return; field.markDirty();
    const slots = Math.max(1, Math.min(n, Math.floor(dustTokens * S.room), quality.tier === 'low' ? 5 : 14)), step = n / slots, big = Math.min(2, Math.cbrt(step)); dustTokens = Math.max(0, dustTokens - slots); let glint = 170;
    for (let k = 0; k < slots; k++) {
      const c = cellBatch[Math.min(n - 1, Math.floor((k + Math.random()) * step))], s = layout.structures[c.s], [x, y, z] = c.pos, [vx, vy, vz] = c.vel, e = Math.min(1.6, 0.5 + c.energy * 0.5), t = s.tint, m = 0.45 + (t[0] + t[1] + t[2]) * 0.1;
      if (METAL.has(s.style)) { sparks(16, x, y, z, vx * 0.01, 0.4, vz * 0.01, 0.9, 38, 1.1); rubble(3 * big, x, y, z, vx * 0.6, vy * 0.5 + 4, vz * 0.6, 9, 0.5, 1.8, [PANEL, BEAM, PANEL], t); continue; }
      const dr = m * 0.62 + t[0] * 0.2, dg = m * 0.56 + t[1] * 0.2, db = m * 0.5 + t[2] * 0.2;
      for (let j = big > 1.3 && quality.tier !== 'low' ? 2 : 1; j > 0; j--) puff(x + rnd(-3, 3), y + rnd(-3, 3), z + rnd(-3, 3), vx * rnd(0.12, 0.45) + rnd(-4, 4), vy * 0.25 + rnd(-1, 4), vz * rnd(0.12, 0.45) + rnd(-4, 4), 4.2 * big, rnd(9, 15) * big * Math.sqrt(e), rnd(2.6, 5.2), dr, dg, db, 0.88);
      const glassy = GLASSY.has(s.style), r = c.fate === 'crush' ? 0.8 : 1.15;
      rubble((glassy ? 4 : 6) * Math.min(big * 1.3, 2.4) * e, x, y, z, vx * 0.55, vy * 0.4 + 5, vz * 0.55, 10, 0.25, r * (0.7 + e), glassy ? [PANEL, SLAB, REBAR, LUMP, BEAM] : s.style === 'brick' ? [BRICK, BRICK, LUMP, SLAB] : [SLAB, LUMP, LUMP, REBAR], glassy && Math.random() < 0.5 ? [0.5, 0.55, 0.6] : [dr, dg, db]);
      if (glassy && glint > 0) { const g = 15 * big; glint -= g; spray(GLINT, g, x, y, z, vx * 0.02, vy * 0.02 + 0.3, vz * 0.02, 0.75, 4, 30, 1.4, 3.6, 0.13, 0.015, GRAVITY, 0.5, 9, 6, 4.5, 5, 6, 9); }
    }
    for (let i = 0; i < n; i += Math.max(1, n >> 2)) { const r = recent[recentAt = (recentAt + 1) % recent.length], p = cellBatch[i].pos; r.x = p[0]; r.y = p[1]; r.z = p[2]; r.on = true; }
    cellBatch.length = 0;
  };

  const explode = (e: Extract<SimEvent, { t: 'explosion' }>) => {
    const [x, y, z] = e.pos, s = e.radius / 48, low = quality.tier === 'low';
    switch (e.kind) {
      case 'satellite': if (time - lastSat > 0.12) vacuumBurst(x, y, z, Math.min(1.8, Math.max(0.5, e.radius / 18)), 0, 0, 0); break;
      case 'crashbreaker': case 'impact': if (time - lastBig < 0.15) break; detonate(x, y, z, s, 0, 8, 0); burn(x, field.top(x, z), z, 8 * s); break;
      case 'tank': { // towering mushroom: hot core column, late cap, then a pool fire for the rest of the night
        detonate(x, y, z, s * 1.0, 0, 10, 0, { life: 4.8, rise: 1.7, heat: 1.12, smoke: 1.4 });
        for (let i = 0, n = low ? 5 : 12; i < n; i++) { const a = rnd(0, TAU), r = rnd(0, 9) * s, o = fireball(x + Math.cos(a) * r, y + 8 * s, z + Math.sin(a) * r, Math.cos(a) * rnd(2, 9), rnd(26, 46) * Math.sqrt(s), Math.sin(a) * rnd(2, 9), rnd(24, 38) * s * (0.7 + i / n * 0.5), rnd(4.4, 6), 1.28, i * 0.11, 1.8); if (o >= 0) { d[o + P.DRAG] = 0.75; d[o + P.BUOY] = 7; } }
        for (let i = 0, n = low ? 7 : 20; i < n; i++) { // cap rolls outward at the top of the column, the stem feeds it
          const cap = i < n * 0.6, a = (i / n) * TAU * 5 + rnd(-0.4, 0.4), r = (cap ? rnd(10, 22) : rnd(0, 6)) * s, k = rnd(0.03, 0.05), out = cap ? rnd(5, 9) * s : 0;
          const m = puff(x + Math.cos(a) * r, y + (cap ? rnd(52, 74) : rnd(8, 46)) * s, z + Math.sin(a) * r, Math.cos(a) * out, rnd(9, 14) * s, Math.sin(a) * out, (cap ? 24 : 13) * s, (cap ? rnd(38, 52) : rnd(20, 28)) * s, rnd(16, 24), k * 1.06, k, k * 0.94, 0.95, rnd(1.5, 2.6), 1.2);
          if (m >= 0) { d[m + P.DRAG] = 0.22; d[m + P.BUOY] = cap ? 0.9 : 1.3; d[m + P.WIND] = 1.3; d[m + P.FADEIN] = 0.07; d[m + P.FADEOUT] = 0.5; d[m + P.TURB] = 0.8; }
        }
        light(x, y + 45 * s, z, 80000 * s * s, 4.5, 1, 0.45, 0.14, 1.4); burn(x, 0, z, 13 * Math.min(1.2, s)); break; }
      case 'gas': detonate(x, y, z, s * 0.95, 0, 6, 0, { heat: 1.18, life: 3.5, smoke: 0.8 }); for (let i = 0; i < 2; i++) { const a = rnd(0, TAU); emitter(E.Jet, x, y + 3, z, Math.cos(a) * 45, 14, Math.sin(a) * 45, 6 * s, 1.4); } burn(x, field.top(x, z) > y ? y : 0, z, 7 * s); break;
      case 'propane': detonate(x, y, z, s, 0, 8, 0, { heat: 1.2, life: 3, smoke: 0.5 }); for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), k = i ? 38 : 8; emitter(E.Jet, x, y + 1.5, z, Math.cos(a) * k, i ? rnd(6, 26) : 60, Math.sin(a) * k, 4.5 * s, rnd(1.2, 2.4)); } burn(x, 0, z, 4 * s); break;
      case 'vehicle': { const k = Math.min(0.8, 0.2 + e.radius * 0.019);
        glow(P.FLARE, x, y + 1, z, 60 * k, 90 * k, 0.12, 26, 19, 12); glow(P.GLOW, x, y + 2, z, 50 * k, 90 * k, 0.5, 5, 2.1, 0.6); light(x, y + 5, z, 60000 * k * k, 1.6); jolt(x, y, z, 0.45, 90, 0.3); wave(x, y, z, 240, 0.35, 0.45);
        for (let i = low ? 4 : 8; i > 0; i--) { const a = rnd(0, TAU), v = rnd(4, 26) * Math.sqrt(k); fireball(x + rnd(-2, 2), y + rnd(1, 3), z + rnd(-2, 2), Math.cos(a) * v, rnd(6, 24) * Math.sqrt(k), Math.sin(a) * v, rnd(19, 32) * k, rnd(2.2, 3.5), 1.18, i > 4 ? rnd(0, 0.15) : 0, 1.4); }
        for (let i = low ? 2 : 6; i > 0; i--) { const c = rnd(0.03, 0.05), o = puff(x + rnd(-2, 2), y + 5, z + rnd(-2, 2), rnd(-3, 3), rnd(6, 12), rnd(-3, 3), 12 * k, rnd(20, 31) * k, rnd(7, 12), c, c, c, 0.85, rnd(0.6, 2)); if (o >= 0) { d[o + P.BUOY] = 2; d[o + P.FADEOUT] = 0.5; } }
        dustRing(x, z, 3, 9, 30, 3, 10, 3, STREET, 0.5); sparks(130 * Math.sqrt(k), x, y + 1, z, 0, 0.6, 0, 0.85, 95, 1.9, 0.14); embers(30, x, y + 2, z, 8, 9); trailers(4, x, y + 1, z, 36, 1.1); rubble(7, x, y + 1, z, 0, 15, 0, 14, 0.3, 1.1, [PANEL, PANEL, BEAM], [0.12, 0.12, 0.13]); break; }
      case 'transformer': {
        const zap = (k: number) => { const X = x + rnd(-3, 3), Y = y + rnd(1, 5), Z = z + rnd(-3, 3); for (let i = 3; i > 0; i--) { const o = glow(P.ARC, X + rnd(-3, 3), Y + rnd(-2, 3), Z + rnd(-3, 3), rnd(9, 17) * k, rnd(9, 17) * k, rnd(0.14, 0.34), 7, 13, 30, 0.6); if (o >= 0) { d[o + P.ROT] = rnd(-3, 3); d[o + P.SEED] = Math.random(); } } glow(P.FLARE, X, Y, Z, 40 * k, 62 * k, 0.13, 12, 20, 32); light(X, Y, Z, 50000 * k * k, 0.3, 0.45, 0.72, 1.2, 1); spray(SPARK, 70 * k, X, Y, Z, 0, 0.6, 0, 0.8, 8, 60, 0.7, 2.2, 0.11, 0.05, GRAVITY, 0.8, 20, 28, 38, 22, 10, 3); jolt(X, Y, Z, 0.2 * k, 100, 0.25 * k); };
        zap(1.2); glow(P.GLOW, x, y + 4, z, 70, 150, 0.9, 1.0, 7.5, 2.6); light(x, y + 8, z, 80000, 1.1, 0.25, 1, 0.45, 1.6); for (const t of [0.12, 0.27, 0.45, 0.8, 1.3, 2.1]) later(t + rnd(0, 0.08), () => zap(rnd(0.5, 1)));
        for (let i = 5; i > 0; i--) fireball(x + rnd(-2, 2), y + 2, z + rnd(-2, 2), rnd(-9, 9), rnd(6, 16), rnd(-9, 9), rnd(8, 13), rnd(1.6, 2.6), 0.95, rnd(0.05, 0.25));
        for (let i = low ? 3 : 7; i > 0; i--) { const k = rnd(0.05, 0.08), o = puff(x + rnd(-3, 3), y + rnd(3, 8), z + rnd(-3, 3), rnd(-2, 2), rnd(5, 9), rnd(-2, 2), 4, rnd(12, 19), rnd(6, 11), k, k, k * 1.05, 0.8, rnd(0.3, 2.4)); if (o >= 0) d[o + P.BUOY] = 1.4; } burn(x, 1, z, 3.5); break; }
      case 'fireworks': {
        detonate(x, y, z, s * 0.75, 0, 8, 0, { heat: 1.05, sparks: 1.6 }); burn(x, 0, z, 8 * s);
        for (let i = Math.round(44 * Math.min(1, q + 0.2)); i > 0; i--) later(0.1 + 5.5 * Math.random() ** 1.4, () => { const c = HUES[(Math.random() * HUES.length) | 0], X = x + rnd(-26, 26), Y = y + rnd(2, 34), Z = z + rnd(-20, 20), k = Math.random();
          if (k < 0.35) { glow(P.FLARE, X, Y, Z, 22, 40, 0.14, c[0], c[1], c[2]); spray(k < 0.15 ? CRACKLE : SPARK, 90, X, Y, Z, 0, 0.25, 0, 0.95, 30, 84, 0.9, 2, 0.42, 0.13, 8, 1.4, c[0], c[1], c[2], 20, 12, 5); light(X, Y, Z, 42000, 0.7, c[0] / 26, c[1] / 26, c[2] / 26); }
          else { const a = rnd(0, TAU), e2 = emitter(E.Shell, X, 3, Z, Math.cos(a) * rnd(8, 62), rnd(24, 78), Math.sin(a) * rnd(8, 62), rnd(0.45, 0.8), rnd(0.6, 1.7)); e2.r = Math.random(); } });
        for (let i = 9; i > 0; i--) { const c = HUES[i % HUES.length], o = puff(x + rnd(-20, 20), y + rnd(2, 12), z + rnd(-14, 14), rnd(-8, 8), rnd(6, 14), rnd(-8, 8), 9, rnd(24, 38), rnd(7, 11), 0.12 + c[0] * 0.013, 0.12 + c[1] * 0.013, 0.12 + c[2] * 0.013, 0.7, rnd(0.2, 2)); if (o >= 0) d[o + P.BUOY] = 1.5; } break; }
    }
  };

  const onEvents = (events: readonly SimEvent[], f: FrameCtx) => {
    camPos.copy(f.camera.position);
    for (const e of events) switch (e.t) {
      case 'phase': if (e.phase === 'approach') { api.reset(); } ground = e.phase !== 'orbit' && e.phase !== 'entry'; break;
      case 'impact': {
        const [x, y, z] = e.pos, [vx, vy, vz] = e.vel, v = Math.sqrt(vx * vx + vy * vy + vz * vz) + 1, s = Math.min(1.6, Math.max(0.95, 0.8 + v / 620)) * (0.75 + 0.25 * f.sim.rocket.fuel), k = 62 / v;
        lastBig = time; if (e.surface === 'water') { detonate(x, y + 4, z, s * 0.6, vx * k * 0.5, 14, vz * k * 0.5, { ring: 0 }); break; }
        const h = e.surface === 'ground' ? 0.8 : 1; detonate(x, y, z, s, vx * k * h, Math.max(-10, vy * k * 0.4), vz * k * h, { sparks: 1.5 });
        for (let i = quality.tier === 'low' ? 3 : 7; i > 0; i--) { const t = i / 7; fireball(x, y + 2, z, (vx * k * 2.4 + rnd(-14, 14)) * t, rnd(2, 16), (vz * k * 2.4 + rnd(-14, 14)) * t, rnd(18, 28) * s, rnd(2.2, 3.4), 1.1, rnd(0, 0.12), 1.6); } // tongue punched through the far side
        const sh = glow(P.SHELL, x, y, z, 10, 230 * s, 0.75, 0.5, 0.46, 0.46, 0.05); if (sh >= 0) { d[sh + P.GROW] = 1.5; d[sh + P.ALPHA] = 0.55; }
        rubble(60, x, y + 3, z, vx * 0.12, 20, vz * 0.12, 32, 0.4, 2, [PANEL, BEAM, LUMP, SLAB], [0.55, 0.55, 0.56]); burn(x, Math.max(0, Math.min(y, field.top(x, z))), z, 9 * s); kindle(x, y, z, 70, 4, 5); break; }
      case 'boom': {
        lastBig = time; const [x, y, z] = e.pos, s = Math.min(1.8, 0.95 + 0.55 * e.power); detonate(x, y, z, s, 0, 12, 0, { heat: 1.2, life: 3.8, rise: 1.4, ring: 1.6, trail: 1.5, smoke: 0.7 });
        glow(P.FLARE, x, y, z, 170 * s, 240 * s, 0.2, 26, 30, 40); light(x, y + 14, z, 260000 * s, 0.5, 0.75, 0.85, 1.1, 1.4); for (const [a, l, r] of [[0.95, 0.85, 290], [0.4, 1.25, 400]] as const) { const o = glow(P.SHELL, x, y, z, 14, r * s, l, 0.8, 0.86, 1, 0.05); if (o >= 0) { d[o + P.GROW] = 1.4; d[o + P.ALPHA] = a; } }
        wave(x, y, z, 380, 0.9, 1); jolt(x, y, z, 1, 420, 1); dustRing(x, z, 22 * s, 16, 120, 6, 19, 3.6, STREET, 0.6); burn(x, field.top(x, z), z, 7 * s); kindle(x, y, z, 90, 3, 5); break; }
      case 'explosion': explode(e); break;
      case 'satellite': case 'airborne': {
        const [x, y, z] = e.pos;
        if (!ground) { if (time - lastSat > 0.12) vacuumBurst(x, y, z, Math.min(1.7, 0.6 + layout.satellites[e.id]?.r / 26 || 1), e.vel[0] * 0.05, e.vel[1] * 0.05, e.vel[2] * 0.05); break; }
        const r = layout.airborne[e.id]?.r ?? 8, s = r / 24; if (s > 0.8) detonate(x, y, z, 0.6, e.vel[0] * 0.15, e.vel[1] * 0.1, e.vel[2] * 0.15, { ring: 0, trail: 1.4 }); else { sparks(70, x, y, z, 0, 0, 0, 1, 50, 1.3); fireball(x, y, z, e.vel[0] * 0.2, 0, e.vel[2] * 0.2, 11, 1.4, 1); light(x, y, z, 26000, 0.7); }
        rubble(14 * s + 4, x, y, z, e.vel[0] * 0.3, e.vel[1] * 0.3, e.vel[2] * 0.3, 12, 0.3, 1.4, [PANEL, BEAM], [0.6, 0.6, 0.62]); break; }
      case 'cell': cellBatch.push(e); break;
      case 'cluster': clusterSize.set(e.id, { cells: e.cells, tint: dustTint(e.s) }); field.markDirty(); break;
      case 'clusterHit': { const c = clusterSize.get(e.id), t = c?.tint ?? STREET, n = Math.min(3, Math.cbrt(e.crushed / 4)); if (dustTokens < 6) break; dustTokens -= 5; dustRing(e.pos[0], e.pos[2], 9 * n, 5 + 3 * n, 26 + 6 * n, 6 * n, 15 * n, 6, t, 0.85); jolt(e.pos[0], e.pos[1], e.pos[2], 0.1 * n, 110); break; }
      case 'clusterEnd': {
        const c = clusterSize.get(e.id), t = c?.tint ?? STREET, s = Math.min(1.6, Math.max(0.55, Math.cbrt((c?.cells ?? 60) / 90))), [x, , z] = e.pos; field.markDirty();
        dustRing(x, z, 14 * s, 38 * s, 56 * s, 11 * s, 32 * s, 12, t, 0.95); later(0.3, () => dustRing(x, z, 10 * s, 24 * s, 34 * s, 14 * s, 38 * s, 14, t, 0.95)); later(0.8, () => dustRing(x, z, 8 * s, 14 * s, 16 * s, 16 * s, 42 * s, 16, t, 0.9));
        for (let i = Math.round((quality.tier === 'low' ? 4 : 10) * s); i > 0; i--) { const o = puff(x + rnd(-16, 16) * s, rnd(4, 16) * s, z + rnd(-16, 16) * s, rnd(-6, 6), rnd(7, 15) * s, rnd(-6, 6), 14 * s, rnd(32, 48) * s, rnd(9, 15), ...t, 0.85, rnd(0, 0.7), 1); if (o >= 0) { d[o + P.DRAG] = 0.45; d[o + P.BUOY] = 0.6; } }
        const b = emitter(E.Billow, x, 4, z, 0, 0, 0, 12 * s, 4); b.r = t[0]; b.g = t[1]; b.b = t[2]; jolt(x, e.pos[1], z, 0.75 * s, 260); break; }
      case 'slam': { const [x, y, z] = e.pos, k = Math.min(1.4, e.strength); sparks(90 * k, x, y + 0.6, z, e.vel[0] * 0.01, 0.35, e.vel[2] * 0.01, 0.7, 70, 1.5, 0.15); jolt(x, y, z, 0.4 * k, 130, 0.1 * k); dustRing(x, z, 3, 7 * k, 24, 4, 12, 3.5, STREET, 0.7);
        if (k > 0.35) for (let i = 3; i > 0; i--) fireball(x + rnd(-3, 3), y + 2, z + rnd(-3, 3), e.vel[0] * 0.25 + rnd(-8, 8), rnd(4, 14), e.vel[2] * 0.25 + rnd(-8, 8), rnd(8, 15) * k, rnd(1.2, 2), 1.05); light(x, y + 3, z, 26000 * k, 0.8); break; }
      case 'vehicle': { if (!e.first && e.impulse < 0.4) break; const [x, y, z] = e.pos, k = Math.min(1, 0.4 + e.impulse * 0.3) * (S.room * 0.7 + 0.3); sparks(16 * k, x, y + 0.8, z, e.vel[0] * 0.03, 0.4, e.vel[2] * 0.03, 0.8, 34, 1);
        spray(GLINT, 14 * k, x, y + 1.2, z, e.vel[0] * 0.03, 0.4, e.vel[2] * 0.03, 0.75, 4, 18, 0.7, 1.8, 0.06, 0.012, GRAVITY, 0.6, 8, 7, 6, 6, 7, 9); if (e.first) { rubble(2, x, y + 0.8, z, e.vel[0] * 0.4, 6, e.vel[2] * 0.4, 6, 0.2, 0.6, [PANEL], hexTint(layout.vehicles[e.id]?.color ?? 0x888888)); puff(x, y + 0.8, z, e.vel[0] * 0.2, 1.5, e.vel[2] * 0.2, 1.6, 5, 1.8, 0.4, 0.37, 0.33, 0.4); } break; }
      case 'prop': { const p = layout.props[e.id], [x, y, z] = e.pos; if (!p) break;
        if (p.type === 'hydrant') emitter(E.Water, x, 0.4, z, 0, 21, 0, 1, 40); else if (p.type === 'tree' || p.type === 'palm' || p.type === 'planter') spray(GLINT, 14, x, y + 3, z, e.vel[0] * 0.03, 0.5, e.vel[2] * 0.03, 0.8, 2, 14, 1.5, 4, 0.16, 0.01, 3, 1.6, 0.35, 0.3, 0.06, 0.3, 0.2, 0.05);
        else if (p.type === 'lamp' || p.type === 'signal' || p.type === 'billboardpost' || p.type === 'hotdog') { sparks(20, x, y + 2, z, e.vel[0] * 0.02, 0.4, e.vel[2] * 0.02, 0.8, 26, 1.2, 0.09); if (Math.random() < 0.4) glow(P.FLARE, x, y + 4, z, 5, 9, 0.1, 14, 16, 22); } else sparks(5, x, y + 1, z, 0, 0.5, 0, 0.8, 16, 0.7, 0.07); break; }
      case 'contact': { const [x, y, z] = e.pos, k = e.strength; if (e.mat === 'concrete') { if (k > 0.25 && dustTokens > 3) { dustTokens--; puff(x, y + 0.5, z, 0, 1.5, 0, 1.5 + 2 * k, 5 + 6 * k, 2.4, 0.42, 0.38, 0.34, 0.6); } } else sparks(5 + 26 * k, x, y + 0.2, z, 0, 0.5, 0, 0.85, 14 + 34 * k, 0.9, 0.08); break; }
      case 'splash': splash(e.pos[0], e.pos[2], Math.min(2, 0.25 + e.strength * 0.6)); break;
      case 'firework': { const m = emitter(E.Shell, e.pos[0], e.pos[1], e.pos[2], e.vel[0], e.vel[1], e.vel[2], 1, Math.max(0.1, e.fuse)); m.r = e.hue; break; }
    }
    breakCells();
  };
  const dustTint = (s: number): readonly [number, number, number] => { const t = layout.structures[s].tint, m = 0.42; return [m * 0.72 + t[0] * 0.22, m * 0.66 + t[1] * 0.2, m * 0.58 + t[2] * 0.18]; };
  const hexTint = (c: number): readonly [number, number, number] => { const l = (v: number) => (v / 255) ** 2.2; return [l((c >> 16) & 255), l((c >> 8) & 255), l(c & 255)]; };

  // ── Continuous sources ──────────────────────────────────────────────────────────────────────
  const runEmitters = (dt: number) => {
    fires = 0; for (const e of emitters) if (e.kind === E.Fire) fires++; const share = Math.min(1, 7 / (fires + 1)) * (0.35 + 0.65 * S.room);
    for (const e of emitters) {
      if (e.kind === E.Off) continue; e.age += dt; if (e.age > e.life) { if (e.kind === E.Shell) starBurst(e.x, e.y, e.z, e.r, e.size); e.kind = E.Off; continue; }
      switch (e.kind) {
        case E.Fire: {
          const s = e.size, grow = Math.min(1, e.age / 1.5); if (((e.seed += dt * 2) | 0) & 1) { const top = Math.max(field.top(e.x, e.z), field.top(e.x + 4, e.z), field.top(e.x - 4, e.z), field.top(e.x, e.z + 4), field.top(e.x, e.z - 4)); if (e.y > top + 5) e.y = Math.max(top, e.y - 30 * dt); }
          e.flick = grow * (0.75 + 0.2 * Math.sin(time * 9 + e.seed) + 0.15 * Math.sin(time * 23.7 + e.seed * 3));
          if ((e.acc += dt * (quality.tier === 'low' ? 0.7 : 1.25) * grow) > 0.5) { e.acc -= 1; const k = rnd(0.7, 1.25), o = S.add(P.FLAME, e.x + rnd(-0.7, 0.7) * s, e.y, e.z + rnd(-0.7, 0.7) * s, 0, 0, 0, s * 1.35 * k, s * 1.5 * k, rnd(2.4, 3.4), 1.2);
            if (o >= 0) { d[o + P.F0] = rnd(0, 64); d[o + P.F1] = d[o + P.F0] + 26 * d[o + P.LIFE] * rnd(0.8, 1.1); d[o + P.HEAT] = rnd(0.95, 1.12); d[o + P.FADEIN] = 0.22; d[o + P.FADEOUT] = 0.7; S.tint(o, 0.06, 0.054, 0.05); d[o + P.SOFT] = 0.12; d[o + P.ASPECT] = rnd(0.95, 1.25); } }
          if ((e.acc2 += dt * (1.1 + s * 0.07) * share * grow) > 1) { e.acc2 -= 1; const k = rnd(0.032, 0.05), o = puff(e.x + rnd(-0.4, 0.4) * s, e.y + s * 1.7, e.z + rnd(-0.4, 0.4) * s, rnd(-1, 1), rnd(7, 10), rnd(-1, 1), s * 0.75, s * rnd(2, 3) + 4, rnd(11, 17), k * 1.08, k, k * 0.94, 0.82, 0, 0.7);
            if (o >= 0) { d[o + P.DRAG] = 0.16; d[o + P.BUOY] = 0.5; d[o + P.WIND] = 1.5; d[o + P.TURB] = 0.9; d[o + P.FADEIN] = 0.07; d[o + P.GROW] = 1.4; } if (Math.random() < 0.7) K.add(EMBER, e.x, e.y + s * 0.6, e.z, rnd(-3, 3), rnd(5, 10), rnd(-3, 3), rnd(2, 6), 0.1, 0.05, -2.5, 0.6, 15, 5, 1, 7, 1.3, 0.1); } break; }
        case E.Trailer: {
          e.vy -= GRAVITY * dt; const k = 1 - 0.35 * dt; e.vx *= k; e.vz *= k; e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt; if (e.y < 0.5) { if (ground) { e.y = 0.5; if (e.age > 0.3) { e.kind = E.Off; if (Math.random() < 0.3) burn(e.x, 0, e.z, 2.2); break; } e.vy = Math.abs(e.vy); } }
          const sp = Math.sqrt(e.vx * e.vx + e.vy * e.vy + e.vz * e.vz), fade = 1 - e.age / e.life; let n = 0; e.acc += (sp * dt) / (e.size * (quality.tier === 'low' ? 0.9 : 0.5));
          while (e.acc > 1 && n++ < 4) { e.acc -= 1; const b = e.acc * e.size / (sp + 1), x = e.x - e.vx * b, y = e.y - e.vy * b, z = e.z - e.vz * b; const o = fireball(x, y, z, e.vx * 0.12, e.vy * 0.12 + 1, e.vz * 0.12, e.size * rnd(0.9, 1.6) * (0.5 + 0.5 * fade), rnd(0.8, 2), 1.05 * (0.5 + fade * 0.5), 0, 0.6); if (o >= 0) { d[o + P.F0] = 12; d[o + P.S0] = e.size * 0.5; d[o + P.ROT] = rnd(-3, 3); d[o + P.BUOY] = 1.5; d[o + P.FADEOUT] = 0.3; } } break; }
        case E.Shell: {
          e.vy -= GRAVITY * dt; e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt; for (e.acc += dt * 130 * Math.min(1, q + 0.2); e.acc > 1; e.acc--) { const b = Math.random() * dt; K.add(SPARK, e.x - e.vx * b, e.y - e.vy * b, e.z - e.vz * b, e.vx * 0.25 + rnd(-3, 3), e.vy * 0.25 + rnd(-3, 3), e.vz * 0.25 + rnd(-3, 3), rnd(0.3, 0.9), 0.17, 0.08, 7, 1.5, 24, 13, 4, 14, 4, 0.7); }
          for (e.acc2 += dt * 24 * Math.min(1, q + 0.2); e.acc2 > 1; e.acc2--) { const b = Math.random() * dt; puff(e.x - e.vx * b, e.y - e.vy * b, e.z - e.vz * b, rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), 1.2, rnd(3, 5.5), rnd(1.6, 2.8), 0.3, 0.3, 0.32, 0.22, 0, 0.3); } break; }
        case E.Jet: { const fade = 1 - e.age / e.life; for (e.acc += dt * 26 * (0.4 + 0.6 * Math.min(1, q)); e.acc > 1; e.acc--) { const o = fireball(e.x, e.y, e.z, e.vx * rnd(0.8, 1.2) + rnd(-3, 3), e.vy * rnd(0.8, 1.2) + rnd(-3, 3), e.vz * rnd(0.8, 1.2) + rnd(-3, 3), e.size * rnd(1, 1.7), rnd(0.6, 1), 1.15 * (0.6 + 0.4 * fade), 0, 0.8); if (o >= 0) { d[o + P.S0] = e.size * 0.35; d[o + P.DRAG] = 1.2; d[o + P.F0] = 3; d[o + P.F1] = 42; d[o + P.FADEOUT] = 0.4; } } break; }
        case E.Water: { const fade = Math.min(1, (e.life - e.age) / 3); for (e.acc += dt * 70 * Math.min(1, q); e.acc > 1; e.acc--) K.add(SPARK, e.x, e.y, e.z, rnd(-1.6, 1.6), e.vy * rnd(0.75, 1.05) * fade, rnd(-1.6, 1.6), rnd(1.6, 2.7), 0.16, 0.05, GRAVITY, 0.25, 0.75, 0.8, 0.95, 0.5, 0.55, 0.68); if ((e.acc2 += dt * 2.2) > 1) { e.acc2 = 0; puff(e.x, e.y + 10 * fade, e.z, rnd(-1, 1), 1, rnd(-1, 1), 1.5, 5.5, 2.4, 0.55, 0.6, 0.66, 0.22, 0, 0.3); } break; }
        case E.Billow: for (e.acc += dt * 11 * (1 - e.age / e.life) * S.room; e.acc > 1; e.acc--) { const a = rnd(0, TAU), v = rnd(6, 24), o = puff(e.x + Math.cos(a) * e.size, rnd(2, 8), e.z + Math.sin(a) * e.size, Math.cos(a) * v, rnd(3, 9), Math.sin(a) * v, e.size * 0.7, e.size * rnd(1.8, 2.8), rnd(8, 13), e.r, e.g, e.b, 0.8); if (o >= 0) { d[o + P.DRAG] = 0.6; d[o + P.FLOORED] = 1; } } break;
      }
    }
  };
  /** Dust pouring off falling building sections, burning wrecks, and the rocket itself. */
  const followSim = (f: FrameCtx, dt: number) => {
    const sim = f.sim; let live = 0; for (const c of sim.clusters) if (!c.done && c.cells.length) live++;
    if (live) for (const c of sim.clusters) {
      if (c.done || !c.cells.length) continue; const sp = Math.abs(c.vel[1]) + Math.abs(c.vel[0]) + Math.abs(c.vel[2]); if (sp < 0.6) continue;
      const rate = Math.min(1.5, 0.35 + c.cells.length / 120) * (quality.tier === 'low' ? 13 : 34) * (0.25 + 0.75 * S.room) / Math.sqrt(live); let n = dt * rate; n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); if (!n) continue;
      const s = layout.structures[c.struct], t = clusterSize.get(c.id)?.tint ?? STREET; tq.set(c.quat[0], c.quat[1], c.quat[2], c.quat[3]);
      while (n-- > 0) { cellCenter(s, c.cells[(Math.random() * Math.min(c.cells.length, Math.random() < 0.6 ? s.nx * s.nz : 1e9)) | 0] - s.cell0, c3); tv.set(c3[0] - c.origin[0] + rnd(-4, 4), c3[1] - c.origin[1] - 3, c3[2] - c.origin[2] + rnd(-4, 4)).applyQuaternion(tq); puff(tv.x + c.pos[0], tv.y + c.pos[1], tv.z + c.pos[2], c.vel[0] * 0.35 + rnd(-6, 6), c.vel[1] * 0.35 + rnd(-1, 3), c.vel[2] * 0.35 + rnd(-6, 6), 5, rnd(12, 20), rnd(3, 6), t[0], t[1], t[2], 0.82); }
    }
    let hot = 0; for (const b of sim.bodies) if (b.burning && !b.hidden) hot++;
    if (hot) { const cap = quality.tier === 'low' ? 10 : 26, thin = Math.min(1, cap / hot) * (0.3 + 0.7 * S.room);
      for (const b of sim.bodies) { if (!b.burning || b.hidden) continue; const big = b.kind === 'rocket' ? 2.4 : Math.min(2, 0.7 + b.hz * 0.17), x = b.pos[0], y = b.pos[1], z = b.pos[2];
        if (Math.random() < dt * 7 * thin) { const o = fireball(x + rnd(-1, 1) * b.hx, y + b.hy * 0.4, z + rnd(-1, 1) * Math.min(b.hz, b.hx * 2), b.vel[0] * 0.3 + rnd(-1, 1), b.vel[1] * 0.3 + rnd(3, 6), b.vel[2] * 0.3 + rnd(-1, 1), rnd(2.4, 3.8) * big, rnd(0.8, 1.3), 1.05, 0, 0.7); if (o >= 0) { d[o + P.F0] = 7; d[o + P.F1] = 46; d[o + P.FADEOUT] = 0.35; d[o + P.FADEIN] = 0.12; } }
        if (Math.random() < dt * 1.7 * thin) { const k = rnd(0.03, 0.05), o = puff(x, y + 2.5 * big, z, b.vel[0] * 0.15, rnd(5, 7), b.vel[2] * 0.15, 2 * big, rnd(6, 9) * big, rnd(5, 9), k, k, k, 0.72, 0, 0.5); if (o >= 0) { d[o + P.DRAG] = 0.2; d[o + P.WIND] = 1.4; } } } }
    const r = sim.rocket;
    if (r.wrecked && r.live && ground) { // the comet you are steering
      const sp = Math.sqrt(r.vel[0] ** 2 + r.vel[1] ** 2 + r.vel[2] ** 2), low = quality.tier === 'low'; wreckAcc += dt * Math.min(low ? 16 : 40, (low ? 7 : 12) + sp * 0.35);
      for (let n = 0; wreckAcc > 1 && n < 4; n++) { wreckAcc -= 1; const a = Math.random(), x = r.prev[0] + (r.pos[0] - r.prev[0]) * a + rnd(-3, 3), y = r.prev[1] + (r.pos[1] - r.prev[1]) * a + rnd(-1, 2.5), z = r.prev[2] + (r.pos[2] - r.prev[2]) * a + rnd(-3, 3);
        const o = fireball(x, y, z, r.vel[0] * 0.3 + rnd(-4, 4), r.vel[1] * 0.3 + rnd(2, 7), r.vel[2] * 0.3 + rnd(-4, 4), rnd(6, 11), rnd(1, 1.7), 1.08, 0, 1); if (o >= 0) { d[o + P.F0] = 4; d[o + P.FADEOUT] = 0.4; }
        if (Math.random() < 0.45) { const k = rnd(0.032, 0.05); const m = puff(x, y + 2, z, r.vel[0] * 0.18, rnd(3, 7), r.vel[2] * 0.18, 5, rnd(14, 22), rnd(4, 7), k, k, k, 0.75, 0.25, 0.7); if (m >= 0) d[m + P.BUOY] = 1.5; } if (sp > 12 && r.pos[1] < 8) sparks(5, x, Math.max(0.3, y - 1.5), z, r.vel[0] * 0.02, 0.2, r.vel[2] * 0.02, 0.5, 30 + sp * 0.5, 0.9, 0.1); }
      heat.x = r.pos[0]; heat.y = r.pos[1] + 4; heat.z = r.pos[2]; heat.flick = 0.8 + 0.25 * Math.sin(time * 13) + 0.15 * Math.sin(time * 31); heat.size = 9;
    } else heat.size = 0;
  };
  const heat = { x: 0, y: 0, z: 0, size: 0, flick: 0 };

  /** Three real lights for the scene plus four for the smoke, given to whatever matters most from here. */
  const slots = lights.map(() => ({ key: null as object | null, i: 0 })), cand: { key: object; x: number; y: number; z: number; r: number; g: number; b: number; i: number; w: number }[] = Array.from({ length: 6 }, () => ({ key: slots, x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, i: 0, w: 0 }));
  const offer = (key: object, x: number, y: number, z: number, r: number, g: number, b: number, i: number) => { const w = i / (4000 + (x - camPos.x) ** 2 + (y - camPos.y) ** 2 + (z - camPos.z) ** 2); let k = -1, lo = w; for (let j = 0; j < cand.length; j++) if (cand[j].w < lo) { lo = cand[j].w; k = j; } if (k >= 0) { const c = cand[k]; c.key = key; c.x = x; c.y = y; c.z = z; c.r = r; c.g = g; c.b = b; c.i = i; c.w = w; } };
  const runLights = (dt: number, realDt: number) => {
    for (const c of cand) { c.w = 0; c.i = 0; c.key = slots; }
    blast.intensity = 0;
    for (const f of flashes) { if (f.life <= 0) continue; f.age += dt + Math.max(0, realDt - dt) * 0.12; if (f.age >= f.life) { f.life = 0; f.now = 0; continue; } const u = f.age / f.life; f.now = f.power * Math.pow(1 - u, f.pow) * (u > 0.12 ? 0.88 + 0.12 * Math.sin(time * 37 + f.x) : 1); offer(f, f.x, f.y, f.z, f.r, f.g, f.b, f.now); if (f.now > blast.intensity) { blast.intensity = f.now; blast.pos.set(f.x, f.y, f.z); blast.color.setRGB(f.r, f.g, f.b); } }
    for (const e of emitters) if (e.kind === E.Fire && e.flick > 0.02) offer(e, e.x, e.y + e.size * 0.9, e.z, 1, 0.42, 0.12, e.size * e.size * 90 * e.flick);
    if (heat.size) offer(heat, heat.x, heat.y, heat.z, 1, 0.46, 0.14, heat.size * heat.size * 130 * heat.flick);
    cand.sort(byWeight);
    for (let i = 0; i < 4; i++) { const c = cand[i]; S.lights.pos[i].set(c.x, c.y, c.z); const k = c.w > 0 ? c.i * 0.11 : 0; S.lights.col[i].set(c.r * k, c.g * k, c.b * k); }
    // Keep a source on its lamp while it stays in the top three; fresh sources fade in unless they are flashes.
    for (let s = 0; s < 3; s++) { const sl = slots[s]; let c = null; for (let i = 0; i < 3; i++) if (cand[i].w > 0 && cand[i].key === sl.key) c = cand[i]; if (!c) sl.key = null; }
    for (let i = 0; i < 3; i++) {
      const c = cand[i], quick = 'pow' in c.key; if (c.w <= 0) continue;
      let s = 0; while (s < 3 && slots[s].key !== c.key) s++;
      if (s === 3) { s = 0; while (s < 3 && slots[s].key) s++; if (s === 3) continue; slots[s].key = c.key; slots[s].i = quick ? c.i : 0; }
      const L = lights[s], sl = slots[s]; sl.i += (c.i - sl.i) * (quick ? 1 : Math.min(1, dt * 6)); L.position.set(c.x, c.y, c.z); L.color.setRGB(c.r, c.g, c.b); L.intensity = sl.i;
    }
    for (let s = 0; s < 3; s++) if (!slots[s].key) lights[s].intensity = 0;
  };
  const byWeight = (a: { w: number }, b: { w: number }) => b.w - a.w;
  const trailDust = (x: number, y: number, z: number, r: number) => { if (S.room > 0.25) puff(x, y, z, 0, 0, 0, r * 1.1, r * 4.5, 1.7, 0.4, 0.36, 0.32, 0.5, 0, 0.25); };

  const api: Fx = {
    object, lights, blast, distortions: waves, shake: 0, flash: 0, stats: { sprites: 0, layers: 0, debris: 0, fires: 0 },
    async preload(onProgress) {
      const small = quality.tier === 'low' || isMobile(); let done = 0; const loader = new THREE.TextureLoader();
      const tex = await Promise.all(ATLAS_FILES.map(async (name) => {
        const t = await loader.loadAsync(`${import.meta.env.BASE_URL}assets/fx/${name}${small ? '-s' : ''}.webp`); onProgress?.(++done / ATLAS_FILES.length);
        t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = name === 'm'; t.minFilter = name === 'm' ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; if (name === 'o' || name === 'e') t.format = THREE.RedFormat; t.needsUpdate = true; return t;
      }));
      S.setTextures(withAlpha(renderer, tex[0], tex[3], 1), withAlpha(renderer, tex[1], tex[4], 2), tex[2]); renderer.initTexture(tex[2]);
    },
    onEvents,
    update(f) {
      const dt = Math.min(f.dt, 0.1); time += dt; camPos.copy(f.camera.position); ground = f.phase !== 'orbit' && f.phase !== 'entry';
      dustTokens = Math.min(quality.tier === 'low' ? 14 : 34, dustTokens + dt * 70 * q); rubbleTokens = Math.min(170, rubbleTokens + dt * 420);
      if (ground) field.refresh(f.sim, dt);
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].at <= time) { const k = queue[i]; queue.splice(i, 1); k.fn(); }
      for (const w of waves) if (w.strength > 0) { w.age += dt; const u = w.age / w.life; if (u >= 1) w.strength = 0; else { w.radius = 2 + w.speed * w.age; w.width = 7 + w.radius * 0.1; w.strength = w.peak * (1 - u) * (1 - u); } }
      if (dt > 0) { runEmitters(dt); followSim(f, dt); D.update(dt, ground, trailDust); S.simulate(dt, f.realDt, time, ground); }
      K.update(dt, ground); runLights(dt, f.realDt); S.build(f.camera); K.split(S.front);
      api.shake = shake; api.flash = flash; shake = 0; flash *= Math.exp(-f.realDt * 9); if (flash < 0.01) flash = 0;
      api.stats.sprites = S.n; api.stats.layers = S.layers; api.stats.debris = D.flying; api.stats.fires = fires;
    },
    prime(camera) {
      api.reset(); const p = new THREE.Vector3(0, 0, -30).applyMatrix4(camera.matrixWorld);
      for (let s = 0; s < 8; s++) { const o = S.add(s, p.x, p.y, p.z, 0, 0, 0, 3, 3, 5); d[o + P.OPAC] = 1; }
      sparks(8, p.x, p.y, p.z, 0, 1, 0, 1, 5, 9); for (let k = 0; k < 6; k++) D.add(k, p.x, p.y, p.z, 0, 0, 0, 0.5, 1, 1, 1);
      for (let i = 0; i < 16; i++) { field.reset(); S.simulate(1e-4, 1e-4, 0, true); S.build(camera); } // let the JIT see the hot loops now, not at impact
      K.update(0.01, true); D.update(0.01, false, trailDust);
    },
    reset() {
      S.clear(); K.clear(); D.clear(); field.reset(); queue.length = 0; cellBatch.length = 0; clusterSize.clear(); for (const e of emitters) e.kind = E.Off; for (const c of flashes) { c.life = 0; c.now = 0; } for (const w of waves) w.strength = 0; for (const r of recent) r.on = false;
      for (const l of lights) l.intensity = 0; for (const s of slots) { s.key = null; s.i = 0; } heat.size = 0; blast.intensity = 0; shake = flash = api.shake = api.flash = 0; dustTokens = 30; rubbleTokens = 160; lastSat = lastBig = -9; wreckAcc = 0; time = 0;
    },
    setQuality(n) { quality = n; q = n.particles; S.maxLayers = TIER[n.tier].layers; D.setShadows(n.tier === 'high' || n.tier === 'ultra'); },
  };
  return api;
}
