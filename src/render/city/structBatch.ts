/** Instanced draws for the kit: the static parts by size and city tile, and dressing that swaps to a cheap version with distance. */
import * as THREE from 'three';
import { hash2 } from '../../sim/rng.ts';
import { KitArrays } from './structKit.ts';
import { FLAG, KIND } from './structMaterials.ts';

export interface Mats { mat: THREE.Material; depth: THREE.Material }
type Geo = THREE.InstancedBufferGeometry;
export const makeMesh = <G extends THREE.BufferGeometry>(g: G, m: Mats): THREE.Mesh<G> => { const o = new THREE.Mesh(g, m.mat); o.customDepthMaterial = m.depth; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; return o; };
const WIDTH = [['pos', 'kPos', 3], ['scl', 'kScl', 3], ['rot', 'kRot', 4], ['col', 'kCol', 4], ['inf', 'kInf', 4]] as const;
/** Copy part i of a to place j of b. */
function copy(a: KitArrays, i: number, b: KitArrays, j: number): void {
  for (let k = 0; k < 3; k++) { b.pos[j * 3 + k] = a.pos[i * 3 + k]; b.scl[j * 3 + k] = a.scl[i * 3 + k]; } for (let k = 0; k < 4; k++) { b.rot[j * 4 + k] = a.rot[i * 4 + k]; b.col[j * 4 + k] = a.col[i * 4 + k]; b.inf[j * 4 + k] = a.inf[i * 4 + k]; }
}

/** Mark instances [from, to) for upload on top of what is still waiting: a frame may be skipped, its data must not be. three clears the list when it uploads. */
export function addRange(t: THREE.InstancedBufferAttribute, from: number, to: number): void { if (!from || t.updateRanges.length > 12) { t.clearUpdateRanges(); from = 0; } t.addUpdateRange(from * t.itemSize, (to - from) * t.itemSize); t.needsUpdate = true; }
/** One instanced draw whose parts are written by the CPU. Upload what changed with flush. */
export class Batch {
  readonly mesh: THREE.Mesh<Geo>; readonly a: KitArrays; private attrs: THREE.InstancedBufferAttribute[];
  constructor(geo: Geo, cap: number, mat: Mats, extra?: Float32Array) {
    this.a = new KitArrays(cap); this.attrs = WIDTH.map(([n, at, w]) => { const t = new THREE.InstancedBufferAttribute(this.a[n], w); t.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(at, t); return t; });
    if (extra) { const t = new THREE.InstancedBufferAttribute(extra, 4); t.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('kVel', t); this.attrs.push(t); }
    this.mesh = makeMesh(geo, mat); this.mesh.castShadow = false; this.mesh.visible = false; geo.instanceCount = 0;
  }
  flush(from: number, to: number, count: number): void {
    this.mesh.geometry.instanceCount = count; this.mesh.visible = count > 0; if (to <= from) return;
    for (const t of this.attrs) addRange(t, from, to);
  }
}

/** Static kit part list. shadow[tier] = how many instances (largest first) cast shadows. */
export interface Tile { mesh: THREE.Mesh<Geo>; box: THREE.Box3; range: number; trim: boolean; n: number; shadow: number[] }
/** Thinnest side worth a shadow, per tier low..ultra. */
const CAST = [3, 1.5, 0.7, 0.3];
/** Big pieces always draw, trim up to ~600 m, small fittings only nearby (range scales with quality.lod). */
export function tiles(a: KitArrays, geo: () => Geo, mat: Mats, split: 'size' | 'cage' | 'thin' | 'none'): Tile[] {
  const lists = new Map<number, number[]>(), mid = (i: number): number => { const x = a.scl[i * 3], y = a.scl[i * 3 + 1], z = a.scl[i * 3 + 2]; return Math.max(Math.min(x, y), Math.min(Math.max(x, y), z)); };
  for (let i = 0; i < a.n; i++) {
    const [p, q, r] = [a.scl[i * 3], a.scl[i * 3 + 1], a.scl[i * 3 + 2]].sort((x, y) => y - x), kind = a.inf[i * 4 + 1], flags = a.inf[i * 4 + 2], x = a.pos[i * 3], z = a.pos[i * 3 + 2];
    const cls = split === 'none' || flags & (FLAG.beacon | FLAG.keep) || kind === KIND.sign || kind === KIND.box || kind === KIND.works || q >= 1.6 || (p >= 9 && q >= 0.6) || (p > 6 && q > 0.35 && Math.abs(q - r) < 0.3) ? 0 : split === 'thin' ? (p >= 9 ? 0 : 1) : split === 'cage' ? (q >= 0.6 ? 0 : 1) : p >= 2.5 ? 1 : 2;
    const key = cls === 0 ? 0 : cls === 1 ? 1 + (x > 0 ? 1 : 0) + (split === 'size' && z > 0 ? 2 : 0) : 5 + Math.min(2, Math.max(0, Math.floor((x + 480) / 320))) + 3 * Math.min(1, Math.max(0, Math.floor((z + 384) / 400)));
    let l = lists.get(key); if (!l) lists.set(key, (l = [])); l.push(i);
  }
  return [...lists].sort((x, y) => x[0] - y[0]).map(([key, l]) => {
    const size = (i: number): number => a.scl[i * 3] + a.scl[i * 3 + 1] + a.scl[i * 3 + 2], by = key ? size : mid; l.sort((i, j) => by(j) - by(i)); // largest first, so weaker machines can stop early
    const b = new KitArrays(l.length), box = new THREE.Box3(), v = new THREE.Vector3(), g = geo(); b.n = l.length; l.forEach((i, j) => { copy(a, i, b, j); box.expandByPoint(v.fromArray(a.pos, i * 3)); }); for (const [n, at, w] of WIDTH) g.setAttribute(at, new THREE.InstancedBufferAttribute(b[n], w));
    g.instanceCount = l.length; const mesh = makeMesh(g, mat), cast = key === 0 && split !== 'thin'; mesh.castShadow = cast;
    return { mesh, box, range: key === 0 ? Infinity : key < 5 ? (split === 'size' ? 600 : 320) : 240, trim: split === 'size' && key > 0 && key < 5, n: l.length, shadow: CAST.map((t) => { let k = 0; while (k < l.length && by(l[k]) >= t) k++; return cast ? k : l.length; }) };
  });
}
/** Let a mesh draw fewer instances into the shadow map than on screen. */
export function shadowCount(mesh: THREE.Mesh<Geo>, count: () => number): void { let n = 0; mesh.onBeforeShadow = () => { n = mesh.geometry.instanceCount; mesh.geometry.instanceCount = Math.min(n, count()); }; mesh.onAfterShadow = () => { mesh.geometry.instanceCount = n; }; }

const BINS = 96;
/**
 * Pieces that come in a detailed and a cheap version. Everything placed is kept in one list; every few frames the nearest go to the detailed draws, the next
 * nearest to the cheap one, and what is behind the camera, over budget or attached to a cell that has gone is left out.
 */
export class Lod {
  readonly all: KitArrays; private kind: Uint8Array; private near: Batch[] = []; private far: Batch[]; private farOf: number[]; private first: number[] = []; private bin: Uint8Array; private hist = new Uint16Array(BINS + 1);
  private fresh = false; private wait = 0; private eye = new THREE.Vector3(); private look = new THREE.Vector3(); private was = new THREE.Vector3(); readonly meshes: THREE.Mesh[]; budget: [number, number] = [40, 400];
  constructor(cap: number, sets: readonly { near: Geo[]; far: number }[], far: Geo[], nearCap: number, farCap: number, mat: Mats, private closeUp = 130) {
    this.all = new KitArrays(cap); this.kind = new Uint8Array(cap); this.bin = new Uint8Array(cap); for (const s of sets) { this.first.push(this.near.length); for (const g of s.near) this.near.push(new Batch(g, nearCap, mat)); } this.first.push(this.near.length);
    this.far = far.map((g) => new Batch(g, farCap, mat)); this.farOf = sets.map((s) => s.far); this.meshes = [...this.near, ...this.far].map((b) => b.mesh);
  }
  /** Index of the new piece, -1 when full. */
  add(kind: number, ...part: Parameters<KitArrays['put']>): number { const a = this.all; if (a.n >= a.cap) return -1; this.kind[a.n] = kind; this.fresh = true; return a.put(...part); }
  touch(): void { this.fresh = true; }
  update(cam: THREE.PerspectiveCamera, gone: ((cell: number) => boolean) | null, lod: number): void {
    const a = this.all, p = cam.position; if (!a.n) return; this.look.set(0, 0, -1).applyQuaternion(cam.quaternion); const cut = this.eye.distanceToSquared(p) > 64 || this.look.dot(this.was) < 0.97;
    if (++this.wait < (this.fresh ? 3 : 8) && !cut) return; this.wait = 0; this.fresh = false; this.eye.copy(p); this.was.copy(this.look);
    const { x: cx, y: cy, z: cz } = p, { x: fx, y: fy, z: fz } = this.look, hist = this.hist, bin = this.bin, per = 1000 * lod; hist.fill(0); // bins are even in sqrt(distance): fine close by, coarse far off
    for (let i = 0; i < a.n; i++) {
      if (gone && gone(a.inf[i * 4])) { const l = --a.n; if (l !== i) { copy(a, l, a, i); this.kind[i] = this.kind[l]; } i--; continue; }
      const x = a.pos[i * 3] - cx, y = a.pos[i * 3 + 1] - cy, z = a.pos[i * 3 + 2] - cz, d = Math.sqrt(x * x + y * y + z * z); hist[(bin[i] = x * fx + y * fy + z * fz < -9 ? BINS : Math.min(BINS, Math.floor(BINS * Math.sqrt(d / per))))]++;
    }
    const close = Math.floor(BINS * Math.sqrt(this.closeUp / 1000)); let nearBin = 0, sum = 0; while (nearBin < close && sum + hist[nearBin] <= this.budget[0]) sum += hist[nearBin++]; let farBin = nearBin; sum = 0; while (farBin < BINS && sum + hist[farBin] <= this.budget[1]) sum += hist[farBin++]; let spare = this.budget[1] - sum;
    for (const b of this.near) b.a.n = 0; for (const b of this.far) b.a.n = 0;
    for (let i = 0; i < a.n; i++) {
      const q = bin[i]; if (q > farBin || q === BINS || (q === farBin && spare-- <= 0)) continue; const k = this.kind[i], f = this.first[k]; let b = q < nearBin ? this.near[f + Math.floor(hash2(a.inf[i * 4 + 3], 3) * (this.first[k + 1] - f))] : this.far[this.farOf[k]];
      if (b.a.n >= b.a.cap) b = this.far[this.farOf[k]]; if (b.a.n < b.a.cap) copy(a, i, b.a, b.a.n++);
    }
    for (const b of this.near) b.flush(0, b.a.n, b.a.n); for (const b of this.far) b.flush(0, b.a.n, b.a.n);
  }
  clear(): void { this.all.n = 0; for (const b of [...this.near, ...this.far]) b.flush(0, 0, 0); }
}
