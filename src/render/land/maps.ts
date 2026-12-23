/** The pictures the ground is made of: a worker unpacks them (unpack.ts), the page passes them on to the card, one layer at a time. Made by tools/land/bake.py. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import LAYERS from './layers.json';
import { TILE, unpack, type Order, type Piece } from './unpack.ts';
import { N as WAVES } from './waves.ts';

/** Order of the materials in the array, as in bake.py. */
export const MAT = Object.fromEntries(LAYERS.map((l, i) => [l.name, i])) as Record<'asphaltNew' | 'asphaltOld' | 'concrete' | 'granite' | 'cobble' | 'pavers' | 'gravel' | 'grass' | 'sand' | 'dirt' | 'rock' | 'rubble' | 'meadow' | 'playa' | 'plates' | 'snow', number>;
/** Colour of the darkest and the lightest grain (linear albedo), roughness of the same two. The mean of a layer is in layers.json. */
const LOOK: Record<keyof typeof MAT, [number, number, number, number, number, number, number, number]> = {
  asphaltNew: [0.018, 0.018, 0.020, 0.140, 0.137, 0.132, 0.90, 0.62], asphaltOld: [0.034, 0.033, 0.031, 0.225, 0.217, 0.200, 0.95, 0.72], concrete: [0.130, 0.123, 0.110, 0.52, 0.50, 0.46, 0.95, 0.78], granite: [0.090, 0.092, 0.098, 0.46, 0.445, 0.42, 0.85, 0.55],
  cobble: [0.022, 0.021, 0.019, 0.255, 0.245, 0.235, 0.95, 0.50], pavers: [0.060, 0.055, 0.050, 0.40, 0.375, 0.34, 0.92, 0.70], gravel: [0.020, 0.018, 0.016, 0.36, 0.345, 0.32, 0.95, 0.80], grass: [0.008, 0.014, 0.004, 0.115, 0.175, 0.045, 0.95, 0.70],
  sand: [0.20, 0.155, 0.100, 0.56, 0.47, 0.335, 0.98, 0.90], dirt: [0.050, 0.036, 0.024, 0.30, 0.235, 0.17, 0.98, 0.88], rock: [0.050, 0.044, 0.038, 0.38, 0.335, 0.28, 0.98, 0.82], rubble: [0.055, 0.051, 0.045, 0.58, 0.55, 0.49, 0.98, 0.85],
  meadow: [0.024, 0.023, 0.010, 0.155, 0.170, 0.060, 0.96, 0.80], playa: [0.11, 0.090, 0.066, 0.70, 0.62, 0.50, 0.98, 0.88], plates: [0.018, 0.017, 0.016, 0.190, 0.184, 0.172, 0.96, 0.75], snow: [0.35, 0.40, 0.50, 0.92, 0.94, 0.97, 0.75, 0.55],
};
/** Steepest slope a layer can hold (rise over run); chosen so that the numbers of quiet materials stay fine. */
const STEEP: Partial<Record<keyof typeof MAT, number>> = { concrete: 0.4, granite: 0.7, snow: 0.5, sand: 0.6, asphaltOld: 0.9, asphaltNew: 1.4, pavers: 1.4, playa: 1.4 };

export interface GroundMaps { /** The sixteen materials, an array. */ tMat: THREE.Texture; tNoise: THREE.DataTexture; tGlyph: THREE.DataTexture; tWave: THREE.DataTexture; /** 1 / size, slope scale, roughness of the darkest and lightest grain. */ uLay: THREE.Vector4[]; uLo: THREE.Vector3[]; uHi: THREE.Vector3[]; /** Mean tone and height. */ uAvg: THREE.Vector2[] }

const turn = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** The pieces as they come in. Without a worker (or without canvases in workers: Safari before 16.4) the page makes them itself, slower and with pauses. */
function pieces(o: Order): () => Promise<Piece> {
  const ready: Piece[] = []; let wake = () => {}, w: Worker | null = null; const put = (p: Piece) => { ready.push(p); wake(); }, fail = (x: unknown): Piece => ({ at: -1, data: new Uint8Array(0), tone: 0, height: 0, error: String(x) });
  const here = () => { w = null; const c = document.createElement('canvas'); c.width = c.height = TILE; unpack(o, c.getContext('2d', { willReadFrequently: true })!, (p) => { put(p); return turn(0); }).catch((x) => put(fail(x))); };
  try { if (typeof OffscreenCanvas === 'undefined') throw 0; w = new Worker(new URL('./unpack.worker.ts', import.meta.url), { type: 'module' }); w.onmessage = (e: MessageEvent<Piece>) => { if (e.data.error) here(); else put(e.data); }; w.onerror = () => { if (w) here(); }; w.postMessage(o); } catch { here(); }
  return async () => { while (!ready.length) await new Promise<void>((ok) => { wake = ok; }); return ready.shift()!; };
}
/** A picture that repeats, with smaller levels. */
function sheet(data: Uint8Array, size: number, format: THREE.PixelFormat, anisotropy: number, wrap: THREE.Wrapping = THREE.RepeatWrapping): THREE.DataTexture { const t = new THREE.DataTexture(data, size, size, format); t.wrapS = t.wrapT = wrap; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = anisotropy; t.needsUpdate = true; return t; }

export async function loadMaps(r: THREE.WebGLRenderer, q: Quality): Promise<GroundMaps> {
  const small = q.tier === 'low', W = small ? TILE / 2 : TILE, L = LAYERS.length, uLay: THREE.Vector4[] = [], uLo: THREE.Vector3[] = [], uHi: THREE.Vector3[] = [], uAvg = LAYERS.map(() => new THREE.Vector2());
  // by hand: three.js would keep a second copy of these sixteen megabytes and make the smaller levels of all layers after every single one
  const gl = r.getContext() as WebGL2RenderingContext, A = gl.TEXTURE_2D_ARRAY, mat = gl.createTexture()!, state = r.state, x = gl.getExtension('EXT_texture_filter_anisotropic'); state.bindTexture(A, mat); gl.texStorage3D(A, Math.log2(W) + 1, gl.RGBA8, W, W, L); gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (x) gl.texParameterf(A, x.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(r.capabilities.getMaxAnisotropy(), small ? 2 : q.tier === 'medium' ? 4 : 8)); state.unbindTexture();
  const layers = LAYERS.map(({ name, size, relief }) => { const k = LOOK[name as keyof typeof MAT], steep = STEEP[name as keyof typeof MAT] ?? 2; uLay.push(new THREE.Vector4(1 / size, steep, k[6], k[7])); uLo.push(new THREE.Vector3(k[0], k[1], k[2])); uHi.push(new THREE.Vector3(k[3], k[4], k[5])); return { size, relief, steep }; });
  const next = pieces({ dir: new URL(`${import.meta.env.BASE_URL}assets/land/`, location.href).href, to: W, layers }), left = new Set(Array.from({ length: L + 3 }, (_, i) => i)), out = [] as THREE.DataTexture[]; let missing = L;
  while (left.size) {
    const p = await next(); if (p.error) throw new Error(`land: ${p.error}`); if (!left.delete(p.at)) continue;
    if (p.at < L) {
      uAvg[p.at].set(p.tone, p.height); state.bindTexture(A, mat); for (const k of [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL]) state.pixelStorei(k, false); for (const k of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_IMAGE_HEIGHT, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_IMAGES]) state.pixelStorei(k, 0);
      state.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage3D(A, 0, 0, 0, p.at, W, W, 1, gl.RGBA, gl.UNSIGNED_BYTE, p.data); if (!--missing) gl.generateMipmap(A); state.unbindTexture();
    } else { const t = p.at === L ? sheet(p.data, TILE, THREE.RGBAFormat, small ? 1 : 4) : p.at === L + 1 ? sheet(p.data, TILE, THREE.RedFormat, 4, THREE.ClampToEdgeWrapping) : sheet(p.data, WAVES, THREE.RGBAFormat, 8); r.initTexture(t); out[p.at - L] = t; }
    await turn(8); // a megabyte per frame is enough
  }
  return { tMat: new THREE.ExternalTexture(mat), tNoise: out[0], tGlyph: out[1], tWave: out[2], uLay, uLo, uHi, uAvg };
}
