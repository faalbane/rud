/** Fetches what tools/street/ built (pack.ts takes it apart): models, surfaces, leaf atlas. */
import * as THREE from 'three';
import { work } from '../../boot/crew.ts';
import { oncePicture } from '../../boot/once.ts';
import { load, sheet } from '../../boot/webp/load.ts';
import { pack, W, type Pack, type Shape } from './pack.ts';

export type { Shape };
export interface Store {
  shapes: Map<string, Shape[]>; /** First vertex of every cluster. */ base: Uint32Array; species: string[]; imp: THREE.Vector4[];
  tVert: THREE.DataTexture; tTri: THREE.DataTexture; tPal: THREE.DataTexture; tSurf: THREE.DataArrayTexture; tLeaf: THREE.Texture; bytes: number;
}
const URL_ = `${import.meta.env.BASE_URL}assets/street/`;
/** The models. A worker takes them apart; where there are none, the page does. */
async function models(): Promise<Pack> { const from = new URL(`${URL_}street.bin`, location.href).href; let p: Pack | undefined; await work('street', from, (x) => { p = x; }).catch((e: unknown) => console.warn('[street] worker', e)); return p ?? pack(from); }

/** small: pictures of half the size, for a phone. */
export async function loadStore(renderer: THREE.WebGLRenderer, small = false): Promise<Store> {
  const [{ shapes, base, V, T, pal, species, imp }, surf, leaf] = await Promise.all([models(), load(`${URL_}surfaces.webp`, { twin: small }), load(`${URL_}leaves.webp`, { twin: small })]);
  const data = (d: Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>, w: number, f: THREE.PixelFormat, t: THREE.TextureDataType, internal: THREE.PixelFormatGPU): THREE.DataTexture => { const x = new THREE.DataTexture(d, w, d.byteLength / (w * (t === THREE.UnsignedByteType ? 4 : 16)), f, t); x.internalFormat = internal; x.needsUpdate = true; return oncePicture(x); };
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy()), px = surf.data, tSurf = new THREE.DataArrayTexture(px, surf.width, surf.width, surf.height / surf.width);
  tSurf.format = THREE.RGBAFormat; tSurf.colorSpace = THREE.SRGBColorSpace; tSurf.wrapS = tSurf.wrapT = THREE.RepeatWrapping; tSurf.minFilter = THREE.LinearMipmapLinearFilter; tSurf.magFilter = THREE.LinearFilter; tSurf.generateMipmaps = true; tSurf.anisotropy = aniso; tSurf.needsUpdate = true; oncePicture(tSurf); const tLeaf = sheet(leaf, true);
  return { shapes, base, species, imp: imp.map((v) => new THREE.Vector4(v[0], v[1], v[2], 0)), tVert: data(V, W, THREE.RGBAIntegerFormat, THREE.UnsignedIntType, 'RGBA32UI'), tTri: data(T, W, THREE.RGBAIntegerFormat, THREE.UnsignedByteType, 'RGBA8UI'), tPal: data(pal, 2, THREE.RGBAFormat, THREE.FloatType, 'RGBA32F'), tSurf, tLeaf, bytes: V.byteLength + T.byteLength + pal.byteLength + px.byteLength * 1.333 + 2048 * 1024 * 4 * 1.333 };
}
