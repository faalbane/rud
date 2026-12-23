/** Shared plumbing for the space modules: baked textures, view-ray full-screen passes, tileable 3D noise, stateless shards, GLSL snippets. */
import * as THREE from 'three';
import { ENV_UNIFORMS } from '../env.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending, LAYER_FX } from '../passes.ts';
import { oncePicture } from '../../boot/once.ts';
import { load } from '../../boot/webp/load.ts';
import type { ModelLibrary } from '../models/index.ts';
import type { SatelliteDef, SimView, World } from '../../types.ts';
import { ENTRY } from '../../config.ts';

const pending: Promise<unknown>[] = [];
/** Resolves when every texture requested so far by the space modules is decoded, or has failed twice: a missing cloud must not cost the Moon. Await before warm-up. */
export const spaceReady = (): Promise<void> => Promise.allSettled(pending).then(() => undefined);

const maps = new Map<string, THREE.Texture>();
/** A picture that holds data, not colour: one channel, or all four with r8: false. The page keeps none of it. half: for phones. Asked for again, it is the same texture. */
export function loadMap(url: string, o: { r8?: boolean; wrap?: boolean; aniso?: number; half?: boolean } = {}): THREE.Texture {
  const key = o.half ? `${url} half` : url, hit = maps.get(key); if (hit) return hit; const grey = o.r8 !== false, t = oncePicture(new THREE.DataTexture(null, 1, 1, grey ? THREE.RedFormat : THREE.RGBAFormat));
  t.generateMipmaps = true; t.wrapS = t.wrapT = o.wrap === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = o.aniso ?? 1; maps.set(key, t);
  const get = () => load(url, { grey, half: o.half, how: { priority: 'low' } }); pending.push(get().catch(() => new Promise<void>((ok) => setTimeout(ok, 1500)).then(get)).then((p) => { t.image = { data: p.data, width: p.width, height: p.height }; t.needsUpdate = true; }));
  return t;
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const smoothstep = smooth;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));

/** Re-entry whiteout for post, 0..1: closes over the orbit scenery, opens on the city. Pure function of the sim. */
export function whiteoutAmount(sim: SimView): number {
  if (sim.phase === 'entry') return smooth(0.905, 0.99, sim.phaseTime / ENTRY.DURATION); // a crack of light, not a fade: seven frames up, one held, a dozen down
  if (sim.phase === 'approach') return 1 - smooth(0.0, 0.2, sim.phaseTime);
  return 0;
}

/** One triangle covering the screen at the far plane, so opaque geometry in front rejects it early. */
export const screenTriangle = (() => { let g: THREE.BufferGeometry | null = null; return () => { if (!g) { g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); } return g; }; })();
export const VIEW_RAY_VERT = /* glsl */ `varying vec3 vDir;
void main() { vec2 p = position.xy; gl_Position = vec4(p, 1.0, 1.0);
  vec3 v = vec3((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0);
  vDir = (vec4(v, 0.0) * viewMatrix).xyz; }`;

export function screenPass(m: THREE.ShaderMaterial, renderOrder: number, layer = 0): THREE.Mesh {
  const o = new THREE.Mesh(screenTriangle(), m); o.frustumCulled = false; o.renderOrder = renderOrder; o.layers.set(layer); o.matrixAutoUpdate = false; return o;
}

/** Blended material for the FX layer with the scene-depth helpers available in the fragment shader. */
export function fxMaterial(o: { vertexShader: string; fragmentShader: string; uniforms?: Record<string, THREE.IUniform>; defines?: Record<string, unknown>; side?: THREE.Side }): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ ...o, uniforms: { ...DEPTH_UNIFORMS, ...ENV_UNIFORMS, ...o.uniforms }, fragmentShader: DEPTH_GLSL + o.fragmentShader, side: o.side ?? THREE.DoubleSide, toneMapped: false });
  fxBlending(m); return m;
}
export function fxMesh(g: THREE.BufferGeometry, m: THREE.Material, renderOrder = 0): THREE.Mesh { const o = new THREE.Mesh(g, m); o.layers.set(LAYER_FX); o.frustumCulled = false; o.renderOrder = renderOrder; return o; }

export const HASH_GLSL = /* glsl */ `
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec3 h31(float p) { vec3 q = fract(vec3(p) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

/** Tileable fbm in a 3D texture: R = billowy fbm, G = higher-frequency detail. 48^3, built once (~40 ms). */
let noise3: THREE.Data3DTexture | null = null;
export function noiseVolume(): THREE.Data3DTexture {
  if (noise3) return noise3;
  const N = 48, out = new Uint8Array(N * N * N * 2), f = new Float32Array(N * N * N), g = new Float32Array(N * N * N);
  let seed = 1234567; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const octave = (dst: Float32Array, per: number, amp: number) => {
    const L = new Float32Array(per * per * per).map(rnd), i0 = new Int32Array(N), i1 = new Int32Array(N), w = new Float32Array(N);
    for (let i = 0; i < N; i++) { const p = (i / N) * per, k = Math.floor(p), t = p - k; i0[i] = k % per; i1[i] = (k + 1) % per; w[i] = t * t * (3 - 2 * t); }
    for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) {
      const a = per * (i0[y] + per * i0[z]), b = per * (i1[y] + per * i0[z]), c = per * (i0[y] + per * i1[z]), d = per * (i1[y] + per * i1[z]), wy = w[y], wz = w[z];
      const wa = (1 - wy) * (1 - wz), wb = wy * (1 - wz), wc = (1 - wy) * wz, wd = wy * wz;
      for (let x = 0; x < N; x++, o++) { const l = i0[x], r = i1[x], t = w[x]; dst[o] += amp * ((L[a + l] * wa + L[b + l] * wb + L[c + l] * wc + L[d + l] * wd) * (1 - t) + (L[a + r] * wa + L[b + r] * wb + L[c + r] * wc + L[d + r] * wd) * t); }
    }
  };
  octave(f, 4, 0.5); octave(f, 8, 0.27); octave(f, 16, 0.15); octave(f, 24, 0.08); octave(g, 12, 0.6); octave(g, 24, 0.4);
  for (let i = 0; i < f.length; i++) { out[i * 2] = Math.max(0, Math.min(255, (f[i] - 0.5) * 340 + 128)); out[i * 2 + 1] = Math.max(0, Math.min(255, (g[i] - 0.5) * 340 + 128)); }
  noise3 = new THREE.Data3DTexture(out, N, N, N); noise3.format = THREE.RGFormat; noise3.type = THREE.UnsignedByteType; noise3.minFilter = noise3.magFilter = THREE.LinearFilter;
  noise3.wrapS = noise3.wrapT = noise3.wrapR = THREE.RepeatWrapping; noise3.unpackAlignment = 1; noise3.needsUpdate = true;
  return noise3;
}

/** Which of the three coordinate spaces everything is in right now. */
export const worldOf = (s: SimView): World => (s.phase === 'docking' ? 'orbit' : s.world ?? (s.phase === 'orbit' || s.phase === 'entry' ? 'orbit' : 'city'));
/** Same rule as src/sim/orbital.ts: some of them are going places. */
export function satelliteAt(s: SatelliteDef, time: number, out: [number, number, number]): void { const v = s.vel; out[0] = s.x + (v ? v[0] * time : 0); out[1] = s.y + (v ? v[1] * time : 0); out[2] = s.z + (v ? v[2] * time : 0); }

/** Deterministic little generator for layout jitter. */
export const lcg = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

/** Environment map for city phases; set by sky.ts' makeEnvMap, read by materials that swap reflections between space and city. */
export const dusk: { map: THREE.Texture | null } = { map: null };
/** The model library, so createPickups(layout, quality) can draw the airborne targets without another argument. */
let library: ModelLibrary | null = null;
export const shareModels = (m: ModelLibrary): void => { library = m; };
export const sharedModels = (): ModelLibrary | null => library;
