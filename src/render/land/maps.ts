/** The pictures the ground is made of: decoded, turned into slopes, sent to the card one layer at a time. Made by tools/land/bake.py. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import LAYERS from './layers.json';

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
const S = 512;

export interface GroundMaps { tMat: THREE.DataArrayTexture; tNoise: THREE.DataTexture; tGlyph: THREE.DataTexture; /** 1 / size, slope scale, roughness of the darkest and lightest grain. */ uLay: THREE.Vector4[]; uLo: THREE.Vector3[]; uHi: THREE.Vector3[]; /** Mean tone and height. */ uAvg: THREE.Vector2[] }

const base = import.meta.env.BASE_URL, turn = () => new Promise<void>((r) => setTimeout(r));
async function picture(name: string): Promise<ImageBitmap> { const r = await fetch(`${base}assets/land/${name}.webp`); if (!r.ok) throw new Error(`land: ${name}.webp ${r.status}`); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }
/** One tile of a grey picture as bytes (every fourth is it). */
function reader(size: number) { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d', { willReadFrequently: true })!; return (b: ImageBitmap, x: number, y: number) => { g.drawImage(b, -x, -y); return g.getImageData(0, 0, size, size).data; }; }

export async function loadMaps(r: THREE.WebGLRenderer, q: Quality): Promise<GroundMaps> {
  const [tone, height, noise, glyph] = await Promise.all(['tone', 'height', 'noise', 'glyph'].map(picture)), read = reader(S), small = q.tier === 'low', W = small ? S / 2 : S, L = LAYERS.length, data = new Uint8Array(W * W * 4 * L), h = new Float32Array(S * S);
  const tMat = new THREE.DataArrayTexture(data, W, W, L); tMat.format = THREE.RGBAFormat; tMat.type = THREE.UnsignedByteType; tMat.wrapS = tMat.wrapT = THREE.RepeatWrapping; tMat.magFilter = THREE.LinearFilter; tMat.minFilter = THREE.LinearMipmapLinearFilter; tMat.generateMipmaps = true; tMat.anisotropy = Math.min(r.capabilities.getMaxAnisotropy(), small ? 2 : q.tier === 'medium' ? 4 : 8);
  const uLay: THREE.Vector4[] = [], uLo: THREE.Vector3[] = [], uHi: THREE.Vector3[] = [], uAvg: THREE.Vector2[] = [], step = S / W;
  for (let l = 0; l < L; l++) {
    const { name, size, relief } = LAYERS[l], k = LOOK[name as keyof typeof MAT], steep = STEEP[name as keyof typeof MAT] ?? 2, x = (l % 4) * S, y = (l >> 2) * S, t = read(tone, x, y).slice(), z = read(height, x, y), to = l * W * W * 4;
    uLay.push(new THREE.Vector4(1 / size, steep, k[6], k[7])); uLo.push(new THREE.Vector3(k[0], k[1], k[2])); uHi.push(new THREE.Vector3(k[3], k[4], k[5]));
    let mt = 0, mh = 0; for (let i = 0; i < S * S; i++) { h[i] = z[i * 4]; mt += t[i * 4]; mh += h[i]; } uAvg.push(new THREE.Vector2(mt / S / S / 255, mh / S / S / 255));
    const f = (relief / 255 / ((2 * step * size) / S) / steep) * 127.5, m = S - 1;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const a = i * step, b = j * step, o = to + (i + j * W) * 4, n = a + b * S;
      const sx = (h[((a + step) & m) + b * S] - h[((a - step) & m) + b * S]) * f, sy = (h[a + ((b + step) & m) * S] - h[a + ((b - step) & m) * S]) * f;
      if (small) { const a1 = (a + 1) & m, b1 = ((b + 1) & m) * S; data[o] = (t[n * 4] + t[(a1 + b * S) * 4] + t[(a + b1) * 4] + t[(a1 + b1) * 4]) >> 2; } else data[o] = t[n * 4];
      data[o + 1] = Math.max(0, Math.min(255, 127.5 + sx)); data[o + 2] = Math.max(0, Math.min(255, 127.5 + sy)); data[o + 3] = h[n];
    }
    tMat.addLayerUpdate(l); tMat.needsUpdate = true; r.initTexture(tMat); await turn();
  }
  const rgba = new Uint8Array(S * S * 4), parts = [[0, 0], [S, 0], [0, S], [S, S]]; parts.forEach(([x, y], c) => { const p = read(noise, x, y); for (let i = 0; i < S * S; i++) rgba[i * 4 + c] = p[i * 4]; });
  const tNoise = new THREE.DataTexture(rgba, S, S); tNoise.wrapS = tNoise.wrapT = THREE.RepeatWrapping; tNoise.magFilter = THREE.LinearFilter; tNoise.minFilter = THREE.LinearMipmapLinearFilter; tNoise.generateMipmaps = true; tNoise.anisotropy = small ? 1 : 4; tNoise.needsUpdate = true;
  const g = read(glyph, 0, 0), sdf = new Uint8Array(S * S); for (let i = 0; i < S * S; i++) sdf[i] = g[i * 4];
  const tGlyph = new THREE.DataTexture(sdf, S, S, THREE.RedFormat); tGlyph.magFilter = THREE.LinearFilter; tGlyph.minFilter = THREE.LinearMipmapLinearFilter; tGlyph.generateMipmaps = true; tGlyph.anisotropy = 4; tGlyph.needsUpdate = true;
  for (const b of [tone, height, noise, glyph]) b.close();
  return { tMat, tNoise, tGlyph, uLay, uLo, uHi, uAvg };
}
