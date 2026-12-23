/** A cheaper copy of a hull part for small or distant drawing: vertices that share a cell and face the same way become one, triangles that collapse disappear. Hard edges and paint survive, panel gaps do not. */
import * as THREE from 'three';

export function coarse(src: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const pos = src.attributes.position, nor = src.attributes.normal, names = Object.keys(src.attributes).filter((a) => !(src.attributes[a] as THREE.InstancedBufferAttribute).isInstancedBufferAttribute), n = pos.count, at = new Int32Array(n), seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const x = nor ? nor.getX(i) : 0, y = nor ? nor.getY(i) : 1, z = nor ? nor.getZ(i) : 0, X = Math.abs(x), Y = Math.abs(y), Z = Math.abs(z), side = X >= Y && X >= Z ? (x > 0 ? 0 : 1) : Y >= Z ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5;
    const k = `${Math.round(pos.getX(i) / cell)},${Math.round(pos.getY(i) / cell)},${Math.round(pos.getZ(i) / cell)},${side}`; let j = seen.get(k); if (j === undefined) seen.set(k, (j = seen.size)); at[i] = j;
  }
  const m = seen.size, count = new Float32Array(m), out = new THREE.BufferGeometry(); for (let i = 0; i < n; i++) count[at[i]]++;
  for (const name of names) {
    const a = src.attributes[name], w = a.itemSize, sum = new Float32Array(m * w); for (let i = 0; i < n; i++) for (let c = 0; c < w; c++) sum[at[i] * w + c] += a.getComponent(i, c) / count[at[i]];
    if (name === 'normal') for (let j = 0; j < m; j++) { const l = Math.hypot(sum[j * 3], sum[j * 3 + 1], sum[j * 3 + 2]) || 1; for (let c = 0; c < 3; c++) sum[j * 3 + c] /= l; }
    out.setAttribute(name, new THREE.BufferAttribute(sum, w));
  }
  const ix = src.index, tris = (ix ? ix.count : n) / 3, index: number[] = [], done = new Set<number>();
  for (let t = 0; t < tris; t++) {
    const a = at[ix ? ix.getX(t * 3) : t * 3], b = at[ix ? ix.getX(t * 3 + 1) : t * 3 + 1], c = at[ix ? ix.getX(t * 3 + 2) : t * 3 + 2]; if (a === b || b === c || a === c) continue;
    const lo = Math.min(a, b, c), key = lo === a ? (a * m + b) * m + c : lo === b ? (b * m + c) * m + a : (c * m + a) * m + b; if (done.has(key)) continue; done.add(key); index.push(a, b, c);
  }
  out.setIndex(index); out.computeBoundingBox(); out.computeBoundingSphere(); return out;
}
