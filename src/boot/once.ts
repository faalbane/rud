/**
 * What the graphics card is given once and for all need not stay in the page as well. three.js keeps every array it has passed on, in case the card forgets everything; this game loads again when
 * that happens, so nobody ever asks for them. On a phone these second copies were a third of what the page held, and a page that holds too much is ended by the phone without a word.
 */
import type * as THREE from 'three';

type Arr = THREE.TypedArray;
/** Same kind of array, nothing in it: warm.ts and three.js still ask what kind it was. */
const empty = <T extends Arr>(a: T): T => new (a.constructor as new (n: number) => T)(0);

/** Still geometry: the numbers go as soon as they have been passed on. Nobody can read them after that, so not for shapes that are measured, merged or broken up later. */
export function once<T extends THREE.BufferGeometry>(g: T): T {
  if (!g.boundingSphere) g.computeBoundingSphere();
  for (const a of [...Object.values(g.attributes), g.index]) { if (!a) continue; const b = ((a as THREE.InterleavedBufferAttribute).data ?? a) as { array: Arr; onUpload(f: () => void): unknown }; b.onUpload(() => { b.array = empty(b.array); }); }
  return g;
}
/** The same for a picture made of an array. */
export function oncePicture<T extends THREE.Texture>(t: T): T { t.onUpdate = () => { (t.image as { data: unknown }).data = null; }; return t; }
/** New contents for such a picture, of the same size. */
export function pass(t: THREE.DataTexture, data: Uint8Array): void { (t.image as { data: unknown }).data = data; t.needsUpdate = true; }
