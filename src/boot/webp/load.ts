/** Pictures for the page: it fetches them (index.html has asked for the first ones already), a worker decodes them, and back come bytes for the graphics card, to be handed over at once or in strips. */
import * as THREE from 'three';
import { work } from '../crew.ts';
import { oncePicture } from '../once.ts';
import { bytes, pixels, type Pixels, type Way } from './read.ts';

export interface How extends Way { /** From the bottom up. */ flip?: boolean; how?: RequestInit; /** Its file of half the size, for small devices: only what tools/webp/half.py has made one of. For everything else there is half, which halves while decoding. */ twin?: boolean }
export async function load(url: string, { how, twin, ...way }: How = {}): Promise<Pixels> {
  if (twin) url = url.replace('.webp', '-s.webp'); const file = await bytes(url, how); let p: Pixels | null = null;
  try { await work('picture', { file, way }, (x) => { p = x; }, [file]); return p!; } catch { return pixels(bytes(url, how), way); } // by the page itself: no worker, or it failed. Fetches the file again, the worker has the first copy
}
/** Bytes as a texture with smaller levels. The page's copy goes as soon as the card has one. Without data: only the room for it. */
export function sheet(p: { data: Uint8Array<ArrayBuffer> | null; width: number; height: number }, colour: boolean, aniso = 1, mips = true): THREE.DataTexture {
  const t = oncePicture(new THREE.DataTexture(p.data, p.width, p.height)); t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mips; t.anisotropy = aniso;
  t.needsUpdate = true; return t;
}
