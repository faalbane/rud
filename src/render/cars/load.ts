/** The cars as the graphics card wants them. A worker unpacks the file; where there are none, the page does. */
import * as THREE from 'three';
import { work } from '../../boot/crew.ts';
import { once } from '../../boot/once.ts';
import { pack, type Pack } from './pack.ts';

export async function loadPack(url: string): Promise<Pack & { geometry: THREE.BufferGeometry }> {
  const from = new URL(url, location.href).href; let p: Pack | undefined; await work('cars', from, (x) => { p = x; }).catch((e: unknown) => console.warn('[cars] worker', e)); p ??= await pack(from);
  const g = new THREE.BufferGeometry(); g.setAttribute('aPos', new THREE.BufferAttribute(p.pos, 4, true)); g.setAttribute('aNor', new THREE.BufferAttribute(p.nor, 2, true)); g.setAttribute('aUv', new THREE.BufferAttribute(p.uv, 2, true));
  g.setAttribute('aInfo', new THREE.BufferAttribute(p.info, 4, true)); // as fractions: Direct3D 11 cannot read whole numbers as floats, and Chrome would compile everything a second time at the first car
  g.setIndex(new THREE.BufferAttribute(p.index, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); return { ...p, geometry: once(g) };
}
