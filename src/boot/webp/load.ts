/** Pictures for the page: it fetches them (index.html has asked for the first ones already), a worker decodes them, and back come bytes for the graphics card, to be handed over at once or in strips. */
import * as THREE from 'three';
import type { Answer, Ask } from './pixels.worker.ts';
import { bytes, decoder, inWorker, pixels, type Pixels, type Way } from './read.ts';

export interface How extends Way { /** From the bottom up. */ flip?: boolean; how?: RequestInit }
interface Job { url: string; o: How; ok(p: Pixels): void; no(e: unknown): void }
const open = new Map<number, Job>(); let worker: Worker | null | undefined, last = 0;
/** By the page itself: no worker, or it failed. Fetches the file again, the worker has the first copy. */
const here = ({ url, o, ok, no }: Job): void => { pixels(bytes(url, o.how), o).then(ok, no); };
function hire(): Worker | null {
  if (!inWorker || typeof Worker === 'undefined') return null;
  try {
    const w = new Worker(new URL('./pixels.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<Answer>) => { const a = e.data, j = open.get(a.id); if (!j) return; open.delete(a.id); if ('error' in a) here(j); else j.ok(a); };
    w.onerror = () => { worker = null; const all = [...open.values()]; open.clear(); all.forEach(here); }; return w;
  } catch { return null; }
}
export function load(url: string, o: How = {}): Promise<Pixels> {
  if (worker === undefined) worker = hire(); const id = ++last;
  return new Promise((ok, no) => {
    const job: Job = { url, o, ok, no }; if (!worker) { here(job); return; } open.set(id, job);
    Promise.all([bytes(url, o.how), decoder()]).then(([file, code]) => { if (open.has(id)) worker!.postMessage({ id, file, way: { flip: o.flip, half: o.half, grey: o.grey }, code } satisfies Ask, [file]); }).catch((e: unknown) => { if (open.delete(id)) no(e); });
  });
}
/** Bytes as a texture with smaller levels. The page's copy goes as soon as the card has one. Without data: only the room for it. */
export function sheet(p: { data: Uint8Array<ArrayBuffer> | null; width: number; height: number }, colour: boolean, aniso = 1, mips = true): THREE.DataTexture {
  const t = new THREE.DataTexture(p.data, p.width, p.height); t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mips; t.anisotropy = aniso;
  t.onUpdate = () => { (t.image as { data: unknown }).data = null; }; t.needsUpdate = true; return t;
}
