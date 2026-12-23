/** The one light everything stands in: a set of uniforms shared by reference by every material of the game. setLight() changes the time of day for all of them at once; no shader is ever rebuilt for it. */
import * as THREE from 'three';
import { BLAST } from '../fx3/lamps.ts';
import { PRESETS, type LightName, type LightPreset } from './presets.ts';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), v4 = (x = 0, y = 0, z = 0, w = 0) => new THREE.Vector4(x, y, z, w);
/** No town around: all of the sky, nothing else. */
export const OPEN = (() => { const t = new THREE.Data3DTexture(new Uint8Array([255, 0, 0, 0]), 1, 1, 1); t.needsUpdate = true; return t; })();
const plain = (() => { const t = new THREE.DataTexture(new Float32Array([-1e4, 1, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; })();

export const LIGHT = {
  /** Unit vector towards the sun. */
  uSunDir: { value: v(0, 1, 0) },
  /** Irradiance on a surface facing the sun. */
  uSunColor: { value: new THREE.Color() },
  /** Sky radiance: 0 zenith, 1 horizon away from the sun, 2 horizon under the sun, 3 glow around the sun. */
  uSky: { value: [v(), v(), v(), v()] },
  /** Irradiance of sky and lit ground on a surface with normal n, as nine numbers per colour (rudSH). */
  uSH: { value: Array.from({ length: 9 }, () => v()) },
  /** x haze per metre at sea level, y its height scale (m), z lamps and windows (0 off, 1 on, 2 when they rule the picture), w 0..1 wet streets. */
  uAir: { value: v4(0.0002, 500, 0, 0) },
  /** For a ship that falls out of space, zero at all other times: how much of a town's own haze is not there yet, and in its place the air of the whole Earth between the ship and the ground (light added, share swallowed). The space package fills them. */
  uThin: { value: 0 }, uVeil: { value: v4(0, 0, 0, 0) },
  /** The same ship by night: 1 = from so far up a lit town is a carpet of gold, 0 = down here it is lamps (LOOK.lamps). Whoever throws lamplight on the ground multiplies by it (land/surface.ts rudLamp, space3/earth.ts). */
  uFar: { value: 0 },
  /** Reflections: the open sky over sunlit ground, blurrier with every mip level. x brightness, y last level. */
  tEnv: { value: null as THREE.CubeTexture | THREE.Texture | null }, uEnv: { value: new THREE.Vector2(1, 6) },
  /** The street around the camera's subject as a mirror standing there sees it; uStreet = where that is, w = 0 none .. 1. */
  tStreet: { value: null as THREE.CubeTexture | THREE.Texture | null }, uStreet: { value: v4() },
  /** The town's own light, cell by cell: r share of the sky seen, g sunlit walls and streets around, ba which way it is open (x, z). Texture axes x, z, sqrt(height); position * uVolA + uVolB, outside 0..1 everything is open. */
  tVolume: { value: OPEN as THREE.Data3DTexture }, uVolA: { value: v() }, uVolB: { value: v(2, 2, 2) },
  /** The same area from above: r = up to this height it is in the shadow of something, g = what the clouds let through, b = height of roof or ground. */
  tTown: { value: plain as THREE.Texture },
  /** Shadow of the sun: two depth maps with hardware comparison. uShadowM: world -> plane of light (metres), z towards the sun. Per map: C = centre x, y, texels per metre, half its size in texels; D = z of the near plane, 1 / depth, 1 = in use, metres per texel. */
  tShadow: { value: null as THREE.Texture | null }, uShadowM: { value: new THREE.Matrix3() }, uShadowC: { value: [v4(), v4()] }, uShadowD: { value: [v4(), v4()] },
  /** x how much of what surrounds us is space, 1 in orbit .. 0 over a town; y sine of how far the edge of the Earth lies below eye level. w 1 while the street is being photographed for the mirrors. */
  uPlanet: { value: v4() },
  /** The layer of cumulus (sky module): how far inside a cloud a point is, a tile that repeats. A: x 1 / tile (m), zw where it lies; B: x height of the flat bellies, y 1 / thickness of the layer, z metres they have grown, w 0..1 there are any. */
  tCloud: { value: OPEN as THREE.Data3DTexture }, uCloudA: { value: v4(1 / 6144, 0, 0, 0) }, uCloudB: { value: v4(1250, 1 / 600, 0, 0) },
  /** Explosions and fires, four at a time; the effects write them. */
  ...BLAST,
  /** Seconds, runs slower in slow motion. */
  uTime: { value: 0 },
};
/** The part of it AIR_GLSL reads. */
export const AIR = { uSunDir: LIGHT.uSunDir, uSunColor: LIGHT.uSunColor, uSky: LIGHT.uSky, uAir: LIGHT.uAir, uThin: LIGHT.uThin, uVeil: LIGHT.uVeil };
/** The preset in force (blended ones have no name of their own). */
export const light: { now: LightPreset } = { now: PRESETS.dusk };

/** The part of the world that has a light volume; the sky module sets it when a place is loaded. */
export const town = { x: 0, z: 60, half: 960, top: 340, version: 0 };
export function setTown(b: { x0: number; x1: number; y1: number; z0: number; z1: number }): void { town.x = (b.x0 + b.x1) / 2; town.z = (b.z0 + b.z1) / 2; town.half = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + 40; town.top = Math.max(120, b.y1 + 20); town.version++; openTown(); }
/** Whatever stood there is gone: all of the sky for everybody, until the light of the new town is known. */
export function openTown(): void { LIGHT.tVolume.value = OPEN; LIGHT.tTown.value = plain; LIGHT.uVolB.value.set(2, 2, 2); }

const D = Math.PI / 180, mix3 = (a: readonly number[], b: readonly number[], k: number): [number, number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export const sunVector = (p: LightPreset, out = v()): THREE.Vector3 => out.set(Math.sin(p.az * D) * Math.cos(p.el * D), Math.sin(p.el * D), -Math.cos(p.az * D) * Math.cos(p.el * D));

const LAMPS = [0.10, 0.062, 0.034];
/** The same sky as rudSky() in glsl.ts, for the CPU. Keep the two in step. */
export function skyAt(x: number, y: number, z: number, p: LightPreset, sun: THREE.Vector3, out: [number, number, number]): void {
  const h = Math.max(y, 0), hl = Math.hypot(x, z) + 1e-5, sl = Math.hypot(sun.x, sun.z) + 1e-5, s = ((x * sun.x + z * sun.z) / (hl * sl)) * 0.5 + 0.5, s4 = s * s * s * s, k = 1 - Math.exp(-h * (7.5 - 2.5 * s)), t = Math.min(1, Math.max(0, (h - 0.02) / 0.78)), up = t * t * (3 - 2 * t);
  const g = Math.max(x * sun.x + y * sun.y + z * sun.z, 0), g2 = g * g, g4 = g2 * g2, g8 = g4 * g4, g16 = g8 * g8, g32 = g16 * g16, glow = g8 * 0.12 + g32 * g32 * 0.5; const lamps = p.night * Math.exp(-h * 9);
  for (let i = 0; i < 3; i++) { const hor = p.horizon[i] + (p.under[i] - p.horizon[i]) * s4, mid = hor * 0.42 + p.zenith[i] * 0.58; out[i] = hor + (mid + (p.zenith[i] - mid) * up - hor) * k + p.glow[i] * glow + LAMPS[i] * lamps; }
}

/** Directions all over the ball with their share of it and the nine smooth functions, once and for all. */
const LAT = 20, LON = 40, DIRS = LAT * LON, dirs = new Float32Array(DIRS * 13), seen = new Float64Array(DIRS * 3);
/** The same functions summed over the first 0, 1, 2 .. LAT rings from the top. */
const caps = new Float64Array((LAT + 1) * 9);
{
  const Y0 = 0.282095, Y1 = 0.488603, Y2 = 1.092548, Y3 = 0.315392, Y4 = 0.546274; let o = 0;
  for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++) {
    const th = ((i + 0.5) / LAT) * Math.PI, st = Math.sin(th), ph = ((j + 0.5) / LON) * 2 * Math.PI, x = st * Math.cos(ph), y = Math.cos(th), z = st * Math.sin(ph), w = st * (Math.PI / LAT) * (2 * Math.PI / LON);
    dirs.set([x, y, z, w, Y0 * w, Y1 * y * w, Y1 * z * w, Y1 * x * w, Y2 * x * y * w, Y2 * y * z * w, Y3 * (3 * z * z - 1) * w, Y2 * x * z * w, Y4 * (x * x - y * y) * w], o); for (let k = 0; k < 9; k++) caps[(i + 1) * 9 + k] += dirs[o + 4 + k]; o += 13;
  }
  for (let i = 9; i < caps.length; i++) caps[i] += caps[i - 9];
}
const NORM = (() => { const Y0 = 0.282095, Y1 = 0.488603, Y2 = 1.092548, Y3 = 0.315392, Y4 = 0.546274, A = Math.PI, B = 2.094395, C = 0.785398; return [Y0 * A, Y1 * B, Y1 * B, Y1 * B, Y2 * C, Y2 * C, Y3 * C, Y2 * C, Y4 * C]; })();
const sum = new Float64Array(27), sky = [0, 0, 0], col: [number, number, number] = [0, 0, 0];
/** Projects sky and sunlit ground onto nine smooth functions; what is stored is irradiance, ready to use (Ramamoorthi and Hanrahan 2001). 0.1 ms in the air, next to nothing in space, where it is wanted most often; halfway down it is both, share by share. */
function project(p: LightPreset, sun: THREE.Vector3): void {
  const planet = LIGHT.uPlanet.value, space = planet.x, air = 1 - space, edge = -planet.y * space, S = p.sun, G = p.ground; sky.fill(0);
  if (air > 0) { // what every direction above the ground looks like
    // Clouds cover some of the blue with white: more light, less colour. Seen from below they are about half as bright as a sunlit sheet of paper.
    const cover = p.clouds * 0.55, high = Math.max(0.15, sun.y), w0 = (S[0] * high + p.horizon[0]) * 0.2, w1 = (S[1] * high + p.horizon[1]) * 0.2, w2 = (S[2] * high + p.horizon[2]) * 0.2;
    for (let o = 0, q = 0; o < dirs.length; o += 13, q += 3) {
      const y = dirs[o + 1]; if (y <= 0) break; skyAt(dirs[o], y, dirs[o + 2], p, sun, col); const k = cover * Math.min(1, y * 4), w = y * dirs[o + 3]; // from the top down
      sky[0] += (seen[q] = col[0] + (w0 - col[0]) * k) * w; sky[1] += (seen[q + 1] = col[1] + (w1 - col[1]) * k) * w; sky[2] += (seen[q + 2] = col[2] + (w2 - col[2]) * k) * w;
    }
  }
  // 0.6: some of the ground lies in shadow. From orbit it is the lit half of the Earth.
  for (let i = 0; i < 3; i++) sky[i] *= air; const up = space * Math.max(sun.y * 0.9 + 0.1, 0) + air * Math.max(sun.y, 0) * 0.6, e0 = G[0] / Math.PI * (sky[0] + S[0] * up), e1 = G[1] / Math.PI * (sky[1] + S[1] * up), e2 = G[2] / Math.PI * (sky[2] + S[2] * up);
  // Whole rings of directions look the same: the ground, and in space also the dark (starlight, and a photographer's reflector: whoever flies towards the sun is still a ship and not a hole in the sky).
  const at = Math.acos(edge) / Math.PI * LAT, ring = Math.min(LAT - 1, Math.floor(at)), part = at - ring, Z = p.zenith; // the edge moves from ring to ring without a jump
  for (let i = 0; i < 9; i++) { const a = caps[ring * 9 + i] * (1 - part) + caps[ring * 9 + 9 + i] * part, b = caps[LAT * 9 + i] - a, d = a * space; sum[i * 3] = Z[0] * d + e0 * b; sum[i * 3 + 1] = Z[1] * d + e1 * b; sum[i * 3 + 2] = Z[2] * d + e2 * b; }
  if (air > 0) for (let o = 4, q = 0; q < DIRS / 2 * 3; o += 13, q += 3) { const r = seen[q] * air, g = seen[q + 1] * air, b = seen[q + 2] * air; for (let i = 0; i < 9; i++) { const f = dirs[o + i]; sum[i * 3] += r * f; sum[i * 3 + 1] += g * f; sum[i * 3 + 2] += b * f; } }
  const N = LIGHT.uSH.value; for (let i = 0; i < 9; i++) N[i].set(sum[i * 3] * NORM[i], sum[i * 3 + 1] * NORM[i], sum[i * 3 + 2] * NORM[i]);
}

/** Everybody who must know when the light has changed (the engine: shadows, reflections, light volume). */
export const onLight: ((p: LightPreset) => void)[] = [];
/** Change the time of day. `sun` overrides where the sun stands (on the globe it follows the place). Cheap enough for every frame of a transition. */
export function setLight(p: LightPreset, sun?: THREE.Vector3): void {
  light.now = p; if (sun) LIGHT.uSunDir.value.copy(sun).normalize(); else sunVector(p, LIGHT.uSunDir.value);
  LIGHT.uSunColor.value.setRGB(p.sun[0], p.sun[1], p.sun[2]);
  const S = LIGHT.uSky.value; S[0].fromArray(p.zenith); S[1].fromArray(p.horizon); S[2].fromArray(p.under); S[3].fromArray(p.glow);
  LIGHT.uAir.value.set(p.haze, p.hazeTop, p.night, p.wet); project(p, LIGHT.uSunDir.value);
  for (const f of onLight) f(p);
}
/** In orbit the ground is a ball a long way down: `dip` = sine of the angle between eye level and its edge, `share` = how much of what surrounds us is still that (LOOK.light on the way down, 0 = back on the ground). The engine calls this. */
export function setPlanet(dip: number, share: number): void {
  const P = LIGHT.uPlanet.value; if (!share) dip = 0; if ((P.x === share || (Math.abs(P.x - share) < 0.02 && share > 0 && share < 1)) && Math.abs(P.y - dip) < 0.01) return; P.x = share; P.y = dip; project(light.now, LIGHT.uSunDir.value); for (const f of onLight) f(light.now);
}
/** Halfway between two times of day; the sun takes the short way round. */
export function mixPreset(a: LightPreset, b: LightPreset, k: number): LightPreset {
  const m = (x: number, y: number) => x + (y - x) * k, turn = ((b.az - a.az + 540) % 360) - 180;
  return { el: m(a.el, b.el), az: a.az + turn * k, sun: mix3(a.sun, b.sun, k), zenith: mix3(a.zenith, b.zenith, k), horizon: mix3(a.horizon, b.horizon, k), under: mix3(a.under, b.under, k), glow: mix3(a.glow, b.glow, k), ground: mix3(a.ground, b.ground, k), haze: m(a.haze, b.haze), hazeTop: m(a.hazeTop, b.hazeTop), night: m(a.night, b.night), wet: m(a.wet, b.wet), exposure: m(a.exposure, b.exposure), clouds: m(a.clouds, b.clouds) };
}
export const preset = (n: LightName): LightPreset => PRESETS[n];
setLight(PRESETS.dusk);
