/** The one light everything stands in: a set of uniforms shared by reference by every material of the game. setLight() changes the time of day for all of them at once; no shader is ever rebuilt for it. */
import * as THREE from 'three';
import { PRESETS, type LightName, type LightPreset } from './presets.ts';

const one = (() => { const t = new THREE.Data3DTexture(new Uint8Array([255, 0, 0, 255]), 1, 1, 1); t.needsUpdate = true; return t; })();
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const LIGHT = {
  /** Unit vector towards the sun. */
  uSunDir: { value: v(0, 1, 0) },
  /** Irradiance on a surface facing the sun. */
  uSunColor: { value: new THREE.Color() },
  /** Sky radiance: 0 zenith, 1 horizon away from the sun, 2 horizon under the sun, 3 glow around the sun. */
  uSky: { value: [v(), v(), v(), v()] },
  /** Irradiance of sky and lit ground on a surface with normal n, as nine numbers per colour (rudSH). */
  uSH: { value: Array.from({ length: 9 }, () => v()) },
  /** x haze per metre at sea level, y its height scale (m), z 0..1 lamps and windows, w 0..1 wet streets. */
  uAir: { value: new THREE.Vector4(0.0002, 500, 0, 0) },
  /** Reflections: a picture of the surroundings, blurrier with every mip level. y = number of levels. */
  tEnv: { value: null as THREE.CubeTexture | THREE.Texture | null }, uEnv: { value: new THREE.Vector2(1, 6) },
  /** How much of the sky each point of the city sees (r), and how much sunlit street and wall is around it (g). uVolA = 1/size, uVolB = -min/size; outside it everything counts as open. */
  tVolume: { value: one as THREE.Data3DTexture }, uVolA: { value: v() }, uVolB: { value: v(0.5, 0.5, 0.5) },
  /** Shadow of the sun: depth map with hardware comparison, world -> map, and x texel (map), y normal offset (m), z depth bias, w 1 = on. */
  tShadow: { value: null as THREE.Texture | null }, uShadowM: { value: new THREE.Matrix4() }, uShadowP: { value: new THREE.Vector4(1 / 2048, 0.05, 0.0005, 0) },
  /** Seconds, runs slower in slow motion. */
  uTime: { value: 0 },
};
/** The preset in force (blended ones have no name of their own). */
export const light: { now: LightPreset } = { now: PRESETS.dusk };

const D = Math.PI / 180, mix3 = (a: readonly number[], b: readonly number[], k: number): [number, number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export const sunVector = (p: LightPreset, out = v()): THREE.Vector3 => out.set(Math.sin(p.az * D) * Math.cos(p.el * D), Math.sin(p.el * D), -Math.cos(p.az * D) * Math.cos(p.el * D));

/** The same sky as rudSky() in glsl.ts, for the CPU. Keep the two in step. */
export function skyAt(x: number, y: number, z: number, p: LightPreset, sun: THREE.Vector3, out: [number, number, number]): void {
  const h = Math.max(y, 0), hl = Math.hypot(x, z) + 1e-5, sl = Math.hypot(sun.x, sun.z) + 1e-5, s = ((x * sun.x + z * sun.z) / (hl * sl)) * 0.5 + 0.5, s4 = s * s * s * s, k = 1 - Math.exp(-h * (7.5 - 2.5 * s)), t = Math.min(1, Math.max(0, (h - 0.02) / 0.78)), up = t * t * (3 - 2 * t);
  const g = Math.max(x * sun.x + y * sun.y + z * sun.z, 0), g8 = g ** 8 * 0.12 + g ** 64 * 0.5;
  for (let i = 0; i < 3; i++) { const hor = p.horizon[i] + (p.under[i] - p.horizon[i]) * s4, mid = (hor * 0.42 + p.zenith[i] * 0.58), c = hor + (mid + (p.zenith[i] - mid) * up - hor) * k; out[i] = c + p.glow[i] * g8; }
}

/** Projects sky and sunlit ground onto nine smooth functions; what is stored is irradiance, ready to use (Ramamoorthi and Hanrahan 2001). */
function project(p: LightPreset, sun: THREE.Vector3): void {
  const N = LIGHT.uSH.value; for (const n of N) n.set(0, 0, 0);
  const c: [number, number, number] = [0, 0, 0], sum = Array.from({ length: 9 }, () => [0, 0, 0]), LAT = 32, LON = 64, sky = [0, 0, 0];
  const dirs: [number, number, number, number][] = [];
  for (let i = 0; i < LAT; i++) { const th = (i + 0.5) / LAT * Math.PI, st = Math.sin(th), w = st * (Math.PI / LAT) * (2 * Math.PI / LON); for (let j = 0; j < LON; j++) { const ph = (j + 0.5) / LON * 2 * Math.PI; dirs.push([st * Math.cos(ph), Math.cos(th), st * Math.sin(ph), w]); } }
  for (const [x, y, z, w] of dirs) if (y > 0) { skyAt(x, y, z, p, sun, c); for (let k = 0; k < 3; k++) sky[k] += c[k] * y * w; }
  const E = [0, 1, 2].map((k) => p.ground[k] / Math.PI * (sky[k] + p.sun[k] * Math.max(sun.y, 0) * 0.6)); // 0.6: some of the ground lies in shadow
  const Y0 = 0.282095, Y1 = 0.488603, Y2 = 1.092548, Y3 = 0.315392, Y4 = 0.546274, A = [Math.PI, 2.094395, 0.785398];
  for (const [x, y, z, w] of dirs) {
    if (y > 0) skyAt(x, y, z, p, sun, c); else { c[0] = E[0]; c[1] = E[1]; c[2] = E[2]; }
    const b = [Y0, Y1 * y, Y1 * z, Y1 * x, Y2 * x * y, Y2 * y * z, Y3 * (3 * z * z - 1), Y2 * x * z, Y4 * (x * x - y * y)];
    for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) sum[i][k] += c[k] * b[i] * w;
  }
  const norm = [Y0 * A[0], Y1 * A[1], Y1 * A[1], Y1 * A[1], Y2 * A[2], Y2 * A[2], Y3 * A[2], Y2 * A[2], Y4 * A[2]];
  for (let i = 0; i < 9; i++) N[i].set(sum[i][0] * norm[i], sum[i][1] * norm[i], sum[i][2] * norm[i]);
}

/** Everybody who must know when the light has changed (the engine: shadow box, reflections). */
export const onLight: ((p: LightPreset) => void)[] = [];
/** Change the time of day. `sun` overrides where the sun stands (on the globe it follows the place). Cheap enough for every frame of a transition. */
export function setLight(p: LightPreset, sun?: THREE.Vector3): void {
  light.now = p; if (sun) LIGHT.uSunDir.value.copy(sun).normalize(); else sunVector(p, LIGHT.uSunDir.value);
  LIGHT.uSunColor.value.setRGB(p.sun[0], p.sun[1], p.sun[2]);
  const S = LIGHT.uSky.value; S[0].fromArray(p.zenith); S[1].fromArray(p.horizon); S[2].fromArray(p.under); S[3].fromArray(p.glow);
  LIGHT.uAir.value.set(p.haze, p.hazeTop, p.night, p.wet); project(p, LIGHT.uSunDir.value);
  for (const f of onLight) f(p);
}
/** Halfway between two times of day; the sun takes the short way round. */
export function mixPreset(a: LightPreset, b: LightPreset, k: number): LightPreset {
  const m = (x: number, y: number) => x + (y - x) * k, turn = ((b.az - a.az + 540) % 360) - 180;
  return { el: m(a.el, b.el), az: a.az + turn * k, sun: mix3(a.sun, b.sun, k), zenith: mix3(a.zenith, b.zenith, k), horizon: mix3(a.horizon, b.horizon, k), under: mix3(a.under, b.under, k), glow: mix3(a.glow, b.glow, k), ground: mix3(a.ground, b.ground, k), haze: m(a.haze, b.haze), hazeTop: m(a.hazeTop, b.hazeTop), night: m(a.night, b.night), wet: m(a.wet, b.wet), exposure: m(a.exposure, b.exposure) };
}
export const preset = (n: LightName): LightPreset => PRESETS[n];
setLight(PRESETS.dusk);
