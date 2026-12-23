/** The models of what flies up here (public/assets/models/space.glb, orbit.glb; Blender, own work), and the same models in pieces. */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type Kit = Map<string, THREE.BufferGeometry>;
interface View { byteOffset: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string }
/** Reads what tools/models/pack.mjs writes: one primitive per mesh, shared meshopt views, one scale per node. */
export async function loadKit(name: string, into: Kit, want: (key: string) => boolean): Promise<void> {
  await MeshoptDecoder.ready; const res = await fetch(`${import.meta.env.BASE_URL}assets/models/${name}.glb`, { priority: 'low' } as RequestInit); if (!res.ok) throw new Error(`${name}.glb: HTTP ${res.status}`);
  const buf = await res.arrayBuffer(), n = new DataView(buf).getUint32(12, true), g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), bin = 28 + n;
  const views = g.bufferViews.map((v: { extensions: { EXT_meshopt_compression: View } }) => { const e = v.extensions.EXT_meshopt_compression, t = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(t, e.count, e.byteStride, new Uint8Array(buf, bin + e.byteOffset, e.byteLength), e.mode, e.filter); return t; }) as Uint8Array[];
  for (const node of g.nodes) {
    if (!want(node.name)) continue; const prim = g.meshes[node.mesh].primitives[0], A = prim.attributes, acc = (i: number): { bufferView: number; byteOffset?: number; count: number } => g.accessors[i], count = acc(A.POSITION).count, s: number = node.scale[0] / 32767, t: number[] = node.translation;
    const part = (i: number, bytes: number): ArrayBuffer => { const a = acc(i), o = a.byteOffset ?? 0; return views[a.bufferView].slice(o, o + count * bytes).buffer; }, P = new Int16Array(part(A.POSITION, 8)), pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), N = new Int16Array(part(A.NORMAL, 8));
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) { pos[i * 3 + k] = P[i * 4 + k] * s + t[k]; nor[i * 3 + k] = N[i * 4 + k] / 32767; }
    const ia = acc(prim.indices), o = ia.byteOffset ?? 0; into.set(node.name, solid(pos, nor, new Uint8Array(part(A.COLOR_0, 4)), new Uint8Array(part(A._SURF, 4)), new Uint16Array(views[ia.bufferView].slice(o, o + ia.count * 2).buffer)));
  }
}
function solid(pos: Float32Array, nor: Float32Array, col: Uint8Array, surf: Uint8Array, idx: Uint16Array | Uint32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4, true)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); return g;
}
/** Several parts, each where it belongs, as one. */
export function weld(parts: readonly [THREE.BufferGeometry, THREE.Matrix4][]): THREE.BufferGeometry {
  let nv = 0, ni = 0; for (const [g] of parts) { nv += g.attributes.position.count; ni += g.index!.count; } const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Uint8Array(nv * 4), surf = new Uint8Array(nv * 4), idx = new Uint32Array(ni), v = new THREE.Vector3(); let a = 0, b = 0;
  for (const [g, m] of parts) {
    const P = g.attributes.position, N = g.attributes.normal, I = g.index!.array, r = new THREE.Matrix3().getNormalMatrix(m); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m).toArray(pos, (a + i) * 3); v.fromBufferAttribute(N, i).applyMatrix3(r).normalize().toArray(nor, (a + i) * 3); }
    col.set(g.attributes.color.array as Uint8Array, a * 4); surf.set(g.attributes.aSurf.array as Uint8Array, a * 4); for (let i = 0; i < I.length; i++) idx[b + i] = I[i] + a; a += P.count; b += I.length;
  } return solid(pos, nor, col, surf, idx);
}
/** Hull lettering without a texture: the word is written on a small canvas and read back as rectangles, a few triangles per letter. Middle at 0, facing +Z, w metres wide. ink = grey 0..255 */
function lettering(text: string, w: number, ink: number): THREE.BufferGeometry {
  const H = 34, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!, font = `900 ${H}px "Barlow Condensed", "Arial Narrow", sans-serif`; g.font = font; const W = (c.width = Math.ceil(g.measureText(text).width) + 2), h = (c.height = H + 6); g.font = font; g.textBaseline = 'middle'; g.fillText(text, 1, h / 2 + 1);
  const d = g.getImageData(0, 0, W, h).data, open = new Map<number, [number, number, number]>(), rects: [number, number, number, number][] = [], s = w / W;
  for (let y = 0; y <= h; y++) {
    const now = new Set<number>(); if (y < h) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 127) { const from = x; while (x < W && d[(y * W + x) * 4 + 3] > 127) x++; now.add(from * 4096 + x); }
    for (const [k, r] of open) if (!now.has(k)) { rects.push([r[0], r[1], r[2], y]); open.delete(k); } for (const k of now) if (!open.has(k)) open.set(k, [k >> 12, k & 4095, y]);
  }
  const n = rects.length, pos = new Float32Array(n * 12), nor = new Float32Array(n * 12), col = new Uint8Array(n * 16), surf = new Uint8Array(n * 16), idx = new Uint16Array(n * 6);
  rects.forEach(([x0, x1, y0, y1], i) => { const X = [x0, x1, x1, x0], Y = [y1, y1, y0, y0]; for (let k = 0; k < 4; k++) { pos.set([(X[k] - W / 2) * s, (h / 2 - Y[k]) * s, 0], i * 12 + k * 3); nor[i * 12 + k * 3 + 2] = 1; col.set([ink, ink, ink, 255], i * 16 + k * 4); surf.set([0, 150, 0, 0], i * 16 + k * 4); } idx.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6); });
  return solid(pos, nor, col, surf, idx);
}
const RIM = ['hab', 'cargo', 'drive'] as const, SIGNS = ['GIFT SHOP', 'CRYO (FULL)', 'NO SMOKING, NO AIR', 'LOST PROPERTY', 'ESCAPE POD (STAFF)', 'QUIET CARRIAGE', 'GYM', 'EXIT: DO NOT'];
/** The Endurable: twelve modules in a ring, a hub (its docking port looks along +Z), four spokes; from close by also what is written on it. */
export function ringShip(kit: Kit, lod: 0 | 1): THREE.BufferGeometry {
  const M = THREE.Matrix4, part = (k: string): THREE.BufferGeometry => kit.get(`k_${k}@${lod}`)!, list: [THREE.BufferGeometry, THREE.Matrix4][] = [[part('hub'), new M()]], name = lod ? null : lettering('THE ENDURABLE', 6.2, 225);
  for (let i = 0; i < 12; i++) {
    const at = new M().makeRotationZ(i * Math.PI / 6 - Math.PI / 2).multiply(new M().makeTranslation(0, 36, 0)), sign = (g: THREE.BufferGeometry, x: number, y: number, z: number): void => { list.push([g, at.clone().multiply(new M().makeTranslation(x, y, z))]); }; list.push([part(RIM[i % 3]), at]);
    if (name && i % 3 === 2) sign(name, 0, 2.1, 1.73); if (name && i % 3 === 0) for (const k of [0, 1]) { const t = SIGNS[(i / 3) * 2 + k]; sign(lettering(t, Math.min(4.3, t.length * 0.42), 14), k ? 4.6 : -4.6, 2.26, 4.30); }
  }
  for (let k = 0; k < 4; k++) list.push([part('spoke'), new M().makeRotationZ(k * Math.PI / 2).multiply(new M().makeTranslation(18.7, 0, 0))]); return weld(list);
}
/** The same triangles, taken apart where the model was put together (big parts in chunks of `cell` metres): aPiece = middle of the piece, its size in decimetres + a random number. */
export function dismantle(g: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const P = g.attributes.position.array as Float32Array, I = g.index!.array, nv = P.length / 3, nt = I.length / 3, up = new Int32Array(nv), first = new Map<number, number>(), find = (a: number): number => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let i = 0; i < nv; i++) { const k = (Math.round(P[i * 3] * 100) + 32768) * 4294967296 + (Math.round(P[i * 3 + 1] * 100) + 32768) * 65536 + Math.round(P[i * 3 + 2] * 100) + 32768, f = first.get(k); if (f === undefined) first.set(k, i); up[i] = f ?? i; }
  for (let t = 0; t < nt; t++) { const a = find(I[t * 3]); up[find(I[t * 3 + 1])] = a; up[find(I[t * 3 + 2])] = find(a); }
  const box = new Map<number, number[]>(); for (let i = 0; i < nv; i++) { const r = find(i); let b = box.get(r); if (!b) box.set(r, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); for (let k = 0; k < 3; k++) { const x = P[i * 3 + k]; if (x < b[k]) b[k] = x; if (x > b[k + 3]) b[k + 3] = x; } }
  const names = new Map<number, number>(), of = new Uint32Array(nt), sum: number[][] = []; // piece: count, middle, box
  for (let t = 0; t < nt; t++) {
    const r = find(I[t * 3]), b = box.get(r)!, big = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) > cell * 1.7, c = [0, 1, 2].map((k) => (P[I[t * 3] * 3 + k] + P[I[t * 3 + 1] * 3 + k] + P[I[t * 3 + 2] * 3 + k]) / 3), key = big ? r * 262144 + (Math.floor(c[0] / cell) + 32) * 4096 + (Math.floor(c[1] / cell) + 32) * 64 + Math.floor(c[2] / cell) + 32 : -1 - r;
    let n = names.get(key); if (n === undefined) { n = sum.length; names.set(key, n); sum.push([0, 0, 0, 0, 1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); } of[t] = n; const s = sum[n]; s[0]++; for (let k = 0; k < 3; k++) { s[1 + k] += c[k]; if (c[k] < s[4 + k]) s[4 + k] = c[k]; if (c[k] > s[7 + k]) s[7 + k] = c[k]; }
  }
  const own = new Map<number, number>(), src: number[] = [], who: number[] = [], out = new Uint32Array(nt * 3); for (let i = 0; i < nt * 3; i++) { const a = I[i], n = of[(i / 3) | 0], k = a * sum.length + n; let j = own.get(k); if (j === undefined) { j = src.length; own.set(k, j); src.push(a); who.push(n); } out[i] = j; }
  const take = <T extends Float32Array | Uint8Array>(name: string, size: number): T => { const A = g.attributes[name].array as T, B = new (A.constructor as new (n: number) => T)(src.length * size); for (let i = 0; i < src.length; i++) for (let k = 0; k < size; k++) B[i * size + k] = A[src[i] * size + k]; return B; };
  const o = solid(take('position', 3), take('normal', 3), take('color', 4), take('aSurf', 4), out), W = new Float32Array(src.length * 4); who.forEach((n, i) => { const s = sum[n]; W.set([s[1] / s[0], s[2] / s[0], s[3] / s[0], Math.floor(Math.hypot(s[7] - s[4], s[8] - s[5], s[9] - s[6]) * 10) + ((n * 0.618034) % 1) * 0.98 + 0.01], i * 4); }); o.setAttribute('aPiece', new THREE.BufferAttribute(W, 4)); return o;
}
