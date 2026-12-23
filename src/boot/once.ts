/**
 * What the graphics card is given once and for all need not stay in the page as well. three.js keeps every array it has passed on, in case the card forgets everything; this game loads again when
 * that happens, so nobody ever asks for them. On a phone these second copies were a third of what the page held, and a page that holds too much is ended by the phone without a word.
 */
import type * as THREE from 'three';
import { isWebKit } from '../render/quality.ts';

type Arr = THREE.TypedArray;
/**
 * Something large that nobody will ask for again: its memory goes now. Safari collects garbage only when what a page holds has doubled, so what the loading leaves behind would lie there for minutes.
 * Whoever still reads the array finds nothing in it, so only for one's own. A piece of a larger array stays, its neighbours may be in use.
 */
export function free(...all: (ArrayBufferView | ArrayBuffer | null | undefined)[]): void {
  if (QUICK) for (const x of all) { const b = !x ? null : x instanceof ArrayBuffer ? x : x.byteLength === x.buffer.byteLength ? x.buffer : null; if (b instanceof ArrayBuffer && b.byteLength > 4096) (b as unknown as { transfer(n: number): unknown }).transfer(0); }
}
const QUICK = isWebKit() && 'transfer' in ArrayBuffer.prototype;
/** Same kind of array, nothing in it: warm.ts and three.js still ask what kind it was. */
const empty = <T extends Arr>(a: T): T => new (a.constructor as new (n: number) => T)(0);

/** Still geometry: the numbers go as soon as they have been passed on. Nobody can read them after that, so not for shapes that are measured, merged or broken up later. */
export function once<T extends THREE.BufferGeometry>(g: T): T {
  if (!g.boundingSphere) g.computeBoundingSphere();
  for (const a of [...Object.values(g.attributes), g.index]) { if (!a) continue; const b = ((a as THREE.InterleavedBufferAttribute).data ?? a) as { array: Arr; onUpload(f: () => void): unknown }; b.onUpload(() => { const a = b.array; b.array = empty(a); free(a); }); }
  return g;
}
/** The same for a picture made of an array, or painted on a canvas that nobody paints on again. */
export function oncePicture<T extends THREE.Texture>(t: T): T { t.onUpdate = () => { const i = t.image as { data: Arr | null } | HTMLCanvasElement; if (i instanceof HTMLCanvasElement) { i.width = i.height = 0; return; } const d = i.data; i.data = null; free(d); }; return t; }
/** New contents for such a picture, of the same size. */
export function pass(t: THREE.DataTexture, data: Uint8Array): void { (t.image as { data: unknown }).data = data; t.needsUpdate = true; }
