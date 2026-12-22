/**
 * All buildings. The CPU only ever touches cells whose state changed: one texel per cell says "standing / riding cluster n / gone" and which
 * sides are torn, one texture row per cluster holds its rigid transform, and both the cell boxes and every bolted-on part read those in the
 * vertex shader. Idle cost is two typed-array comparisons per cell.
 */
import * as THREE from 'three';
import { CITY } from '../../config.ts';
import type { BodyState, CityLayout, Quality, SimEvent, SimView, StructureDef } from '../../types.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import type { ModelLibrary } from '../models/index.ts';
import { cellCenter } from '../../sim/city.ts';
import { hash2 } from '../../sim/rng.ts';
import { kitOnly, makeStructTexture, NEVER, TEXELS } from './facadeStyles.ts';
import { boxGeo, cellGeo, halfBoxGeo, coneGeo, cylinderGeo, rubbleGeo, sheetDressing, sideDressing, topDressing, wedgeGeo } from './structGeo.ts';
import { buildKit, KitArrays } from './structKit.ts';
import { FLAG, KIND, makeCellMaterial, makeKitMaterial, type Uniforms } from './structMaterials.ts';
import { makeNoiseTexture, makeSignAtlas, makeWindowTexture } from './structTextures.ts';

const TEX_W = 128, GONE = 255, SLOTS = 254, MAX_CHUNKS = 512, MOUND = 6.5;
const DX = [1, -1, 0, 0, 0, 0], DY = [0, 0, 1, -1, 0, 0], DZ = [0, 0, 0, 0, 1, -1];
const METAL = new Set(['warehouse', 'container', 'ship', 'greenhouse', 'canopy', 'crane', 'tank']);

/** Instanced kit batch: appended to until `limit`, then slots whose cell is gone are reused. */
class Batch {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>; private attrs: THREE.InstancedBufferAttribute[]; private uploaded = 0; private cursor = 0;
  constructor(geo: THREE.InstancedBufferGeometry, readonly a: KitArrays, mat: { mat: THREE.Material; depth: THREE.Material }, private dynamic: boolean) {
    this.attrs = ([['kPos', a.pos, 3], ['kScl', a.scl, 3], ['kRot', a.rot, 4], ['kCol', a.col, 4], ['kInf', a.inf, 4]] as const).map(([n, d, w]) => { const t = new THREE.InstancedBufferAttribute(d, w); if (dynamic) t.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, t); return t; });
    this.mesh = makeMesh(geo, mat); geo.instanceCount = dynamic ? 0 : a.n; this.uploaded = dynamic ? 0 : a.n;
  }
  /** Add one part; false when the batch is full of parts that are still in use. */
  add(limit: number, unused: (cell: number) => boolean, ...part: Parameters<KitArrays['put']>): boolean {
    const a = this.a, n = a.n; if (n < limit) { a.put(...part); return true; }
    for (let k = 0; k < 24; k++) {
      const i = (this.cursor = (this.cursor + 1) % n); if (!unused(a.inf[i * 4])) continue;
      a.n = i; a.put(...part); a.n = n; for (const t of this.attrs) { t.addUpdateRange(i * t.itemSize, t.itemSize); t.needsUpdate = true; } return true;
    }
    return false;
  }
  /** Upload instances [from, n) (new ones by default). */
  flush(from = this.uploaded): void {
    const n = this.a.n; this.mesh.geometry.instanceCount = n; if (from >= n) return;
    for (const t of this.attrs) { if (!from) t.clearUpdateRanges(); t.addUpdateRange(from * t.itemSize, (n - from) * t.itemSize); t.needsUpdate = true; } this.uploaded = n;
  }
  clear(): void { if (this.dynamic) { this.a.n = 0; this.uploaded = 0; this.mesh.geometry.instanceCount = 0; } }
}
/** Static kit is split by size and city tile: big pieces always draw, trim up to ~600 m, small fittings only nearby (range scales with quality.lod). */
interface Tile { mesh: THREE.Mesh; box: THREE.Box3; range: number; trim: boolean; n: number }
function tiles(a: KitArrays, geo: () => THREE.InstancedBufferGeometry, mat: { mat: THREE.Material; depth: THREE.Material }, split: 'size' | 'cage' | 'thin' | 'none'): Tile[] {
  const lists = new Map<number, number[]>();
  for (let i = 0; i < a.n; i++) {
    const [p, q, r] = [a.scl[i * 3], a.scl[i * 3 + 1], a.scl[i * 3 + 2]].sort((x, y) => y - x), kind = a.inf[i * 4 + 1], flags = a.inf[i * 4 + 2], x = a.pos[i * 3], z = a.pos[i * 3 + 2];
    const cls = split === 'none' || flags & (FLAG.beacon | FLAG.keep) || kind === KIND.sign || kind === KIND.box || q >= 1.6 || (p >= 9 && q >= 0.6) || (p > 6 && q > 0.35 && Math.abs(q - r) < 0.3) ? 0 : split === 'thin' ? (p >= 9 ? 0 : 1) : split === 'cage' ? (q >= 0.6 ? 0 : 1) : p >= 2.5 ? 1 : 2;
    const key = cls === 0 ? 0 : cls === 1 ? 1 + (x > 0 ? 1 : 0) + (split === 'size' && z > 0 ? 2 : 0) : 5 + Math.min(2, Math.max(0, Math.floor((x + 480) / 320))) + 3 * Math.min(1, Math.max(0, Math.floor((z + 384) / 400)));
    let l = lists.get(key); if (!l) lists.set(key, (l = [])); l.push(i);
  }
  return [...lists].sort((x, y) => x[0] - y[0]).map(([key, l]) => {
    const size = (i: number): number => a.scl[i * 3] + a.scl[i * 3 + 1] + a.scl[i * 3 + 2]; if (key) l.sort((i, j) => size(j) - size(i)); // largest first, so weaker machines can stop early
    const b = new KitArrays(l.length), box = new THREE.Box3(), v = new THREE.Vector3(); b.n = l.length;
    l.forEach((i, j) => { for (const [k, w] of [['pos', 3], ['scl', 3], ['rot', 4], ['col', 4], ['inf', 4]] as const) b[k].set(a[k].subarray(i * w, i * w + w), j * w); box.expandByPoint(v.fromArray(a.pos, i * 3)); });
    const mesh = new Batch(geo(), b, mat, false).mesh; mesh.castShadow = key === 0 && split !== 'thin'; return { mesh, box, range: key === 0 ? Infinity : key < 5 ? (split === 'size' ? 600 : 320) : 240, trim: split === 'size' && key > 0 && key < 5, n: l.length };
  });
}
const makeMesh = (g: THREE.InstancedBufferGeometry, m: { mat: THREE.Material; depth: THREE.Material }): THREE.Mesh<THREE.InstancedBufferGeometry> => {
  const o = new THREE.Mesh(g, m.mat); o.customDepthMaterial = m.depth; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; return o;
};
interface Mound { x: number; y: number; z: number; amount: number; shown: number; batch: number; at: number; yaw: number }

export function createStructures(layout: CityLayout, _models: ModelLibrary | null, quality: Quality): RenderModule {
  const N = layout.totalCells, S = layout.structures, group = new THREE.Group(); group.name = 'structures';
  const exists = new Uint8Array(N), owner = new Uint16Array(N), ext = new Uint8Array(N), boxed = new Uint8Array(S.length), solid = new Uint16Array(S.length);
  for (const s of S) { boxed[s.id] = kitOnly(s) ? 0 : 1; for (let i = 0; i < s.cells; i++) { owner[s.cell0 + i] = s.id; if (!s.mask || s.mask[i]) { exists[s.cell0 + i] = 1; solid[s.id]++; } } }
  /** Global index of the neighbour across side f, or -1 when there never was one. */
  const neighbour = (c: number, f: number): number => {
    const s = S[owner[c]], l = c - s.cell0, x = (l % s.nx) + DX[f], r = Math.floor(l / s.nx), z = (r % s.nz) + DZ[f], y = Math.floor(r / s.nz) + DY[f];
    if (x < 0 || y < 0 || z < 0 || x >= s.nx || y >= s.ny || z >= s.nz) return -1; const n = s.cell0 + x + s.nx * (z + s.nz * y); return exists[n] ? n : -1;
  };

  // ── GPU state ──
  const rows = Math.ceil(N / TEX_W), cellData = new Uint8Array(TEX_W * rows * 4), cellTex = new THREE.DataTexture(cellData, TEX_W, rows, THREE.RGBAFormat, THREE.UnsignedByteType); cellTex.needsUpdate = true;
  const xf = new Float32Array(256 * 12), xfTex = new THREE.DataTexture(xf, 3, 256, THREE.RGBAFormat, THREE.FloatType); xfTex.needsUpdate = true;
  const structTex = makeStructTexture(layout), structData = structTex.image.data as Float32Array, noise = makeNoiseTexture(), win = makeWindowTexture(), sign = makeSignAtlas();
  const time = { value: 0 }, px = { value: 0.001 }, cull = { value: 1.2 };
  const base: Uniforms = { uCell: { value: cellTex }, uXf: { value: xfTex }, uStruct: { value: structTex }, uNoise: { value: noise }, uWin: { value: win }, uSign: { value: sign }, uT: time, uPx: px, uCull: cull };
  const [cellMat, tornMat, chunkMat] = [[0, 1], [0, 0], [1, 0]].map(([c, h]) => makeCellMaterial({ ...base, uChunk: { value: c }, uHalf: { value: h } }, !quality.interiorMapping));
  const kitMat = makeKitMaterial({ ...base, uHalf: { value: 0 } }), kitHalf = makeKitMaterial({ ...base, uHalf: { value: 1 } });

  // ── Cells: intact ones as camera-facing half boxes; any cell with a torn side moves to a second, complete-box list ──
  const inst = new Uint32Array(N * 4), torn = new Uint32Array(N * 4); let count = 0, nTorn = 0;
  const putCell = (inst: Uint32Array, at: number, c: number): void => { const s = S[owner[c]], l = c - s.cell0, r = Math.floor(l / s.nx), o = at * 4; inst[o] = s.id; inst[o + 1] = l % s.nx | (Math.floor(r / s.nz) << 8) | (r % s.nz << 16); inst[o + 2] = ext[c]; inst[o + 3] = c; };
  for (let c = 0; c < N; c++) if (exists[c]) { for (let f = 0; f < 6; f++) if (neighbour(c, f) < 0) ext[c] |= 1 << f; const s = S[owner[c]]; if (s.y <= 0 && c - s.cell0 < s.nx * s.nz) ext[c] &= ~8; }
  for (const s of [...S].sort((a, b) => b.z - a.z)) if (boxed[s.id]) for (let c = s.cell0; c < s.cell0 + s.cells; c++) if (ext[c]) putCell(inst, count++, c); // south first: roughly front to back on the approach
  const cellG = cellGeo(1, true), tornG = cellGeo(1), tornAttr = new THREE.InstancedBufferAttribute(torn, 4).setUsage(THREE.DynamicDrawUsage); cellG.setAttribute('aCell', new THREE.InstancedBufferAttribute(inst.slice(0, count * 4), 4)); tornG.setAttribute('aCell', tornAttr);
  cellG.instanceCount = count; tornG.instanceCount = 0; group.add(makeMesh(cellG, cellMat), makeMesh(tornG, tornMat));

  // ── Loose chunks ──
  const chunkG = cellGeo(3), chunkA = new THREE.InstancedBufferAttribute(new Uint32Array(MAX_CHUNKS * 4), 4), chunkP = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 3), 3), chunkQ = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 4), 4), chunkH = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 3), 3);
  for (const a of [chunkA, chunkP, chunkQ, chunkH]) a.setUsage(THREE.DynamicDrawUsage);
  chunkG.setAttribute('aCell', chunkA); chunkG.setAttribute('cPos', chunkP); chunkG.setAttribute('cQuat', chunkQ); chunkG.setAttribute('cHalf', chunkH); chunkG.instanceCount = 0;
  const chunks = makeMesh(chunkG, chunkMat); group.add(chunks);

  // ── Kit, torn-edge dressing, rubble ──
  const kit = buildKit(layout), parts = [...tiles(kit.box, halfBoxGeo, kitHalf, 'size'), ...tiles(kit.cage, boxGeo, kitMat, 'cage'), ...tiles(kit.wedge, wedgeGeo, kitMat, 'none'), ...tiles(kit.cyl, () => cylinderGeo(40), kitMat, 'none'), ...tiles(kit.pipe, () => cylinderGeo(8), kitMat, 'thin'), ...tiles(kit.cone, coneGeo, kitMat, 'none')];
  for (const t of parts) group.add(t.mesh);
  const D = 400, dress = [new Batch(sideDressing(3), new KitArrays(D), kitMat, true), new Batch(sideDressing(11), new KitArrays(D), kitMat, true), new Batch(topDressing(5), new KitArrays(D), kitMat, true), new Batch(sheetDressing(8), new KitArrays(D), kitMat, true)];
  const heaps = [new Batch(rubbleGeo(21, false), new KitArrays(110), kitMat, true), new Batch(rubbleGeo(22, false), new KitArrays(110), kitMat, true), new Batch(rubbleGeo(23, true), new KitArrays(110), kitMat, true)];
  for (const b of [...dress, ...heaps]) { b.mesh.castShadow = false; group.add(b.mesh); }

  // ── Runtime ──
  const wasAlive = exists.slice(), wasCluster = new Uint16Array(N), slotOf = new Uint8Array(65536), lost = new Uint16Array(S.length), dirty = new Int32Array(N), marked = new Uint8Array(N);
  let slots = 0, nDirty = 0, touched = false, lod = quality.lod, dressCap = D, heapCap = 110;
  const mounds = new Map<number, Mound>(), growing: Mound[] = [], tmp: [number, number, number] = [0, 0, 0], q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion();
  const mark = (c: number): void => { if (!marked[c]) { marked[c] = 1; dirty[nDirty++] = c; } };
  const slotFor = (id: number): number => slotOf[id] || (slotOf[id] = (slots++ % SLOTS) + 1);
  const hurt = (c: number, v: number): void => { const i = c * 4 + 2; cellData[i] = Math.min(255, cellData[i] + v); };
  const isGone = (c: number): boolean => cellData[c * 4] === GONE;
  const fail = (s: StructureDef): void => { const i = (s.id * TEXELS + 3) * 4 + 3; if (structData[i] === NEVER) { structData[i] = time.value; structTex.needsUpdate = true; } };

  function dressFace(c: number, f: number): void {
    const s = S[owner[c]]; if (!boxed[s.id] || s.style === 'canopy') return;
    const v = hash2(c, f), k = f === 2 || f === 3 ? 2 : METAL.has(s.style) ? 3 : v < 0.5 ? 0 : 1, b = dress[k];
    cellCenter(s, c - s.cell0, tmp); const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw), hx = DX[f] * s.sx * 0.5, hz = DZ[f] * s.sz * 0.5, yaw = (s.yaw + (k === 2 ? (v * 4 | 0) * Math.PI / 2 : f === 0 ? Math.PI / 2 : f === 1 ? -Math.PI / 2 : f === 5 ? Math.PI : 0)) / 2;
    const x = tmp[0] + hx * cs + hz * sn, y = tmp[1] + DY[f] * s.sy * 0.5, z = tmp[2] - hx * sn + hz * cs, w = f < 2 ? s.sz : s.sx, a = Math.cos(yaw), e = Math.sin(yaw), g = s.style === 'brick' ? 0.75 : 1;
    const flip = f === 3; // underside: hang the same stubs from it
    b.add(dressCap, isGone, x, y, z, k === 2 ? s.sx / 7.5 : w / 7.5, k === 2 ? Math.min(1, s.sy / 6) * (flip ? 0.8 : 1) : s.sy / 7.4, k === 2 ? s.sz / 7.5 : Math.min(1, s.sy / 5), flip ? a : 0, flip ? 0 : e, flip ? -e : 0, flip ? 0 : a, 0.45 + s.tint[0] * 0.5 * g + 0.1, 0.45 + s.tint[1] * 0.5 + 0.08, 0.45 + s.tint[2] * 0.5 + 0.06, 1, c, KIND.broken, FLAG.keep, c * 7, s.id);
  }

  function scan(sim: SimView): void {
    const A = sim.cellAlive, C = sim.cellCluster;
    for (let c = 0; c < N; c++) {
      if ((A[c] === wasAlive[c] && C[c] === wasCluster[c]) || !exists[c]) continue;
      if (wasAlive[c] && !A[c]) { const id = owner[c]; lost[id]++; if (C[c] || lost[id] * 9 > solid[id]) fail(S[id]); }
      wasAlive[c] = A[c]; wasCluster[c] = C[c]; const slot = A[c] ? 0 : C[c] ? slotFor(C[c]) : GONE; if (cellData[c * 4] === slot) continue; cellData[c * 4] = slot; touched = true;
      mark(c); for (let f = 0; f < 6; f++) { const n = neighbour(c, f); if (n >= 0) { mark(n); if (slot === GONE) hurt(n, 70); } }
    }
    if (!nDirty) return;
    const first = nTorn;
    for (let i = 0; i < nDirty; i++) {
      const c = dirty[i], o = c * 4; marked[c] = 0; if (cellData[o] === GONE) continue; let bits = cellData[o + 1];
      for (let f = 0; f < 6; f++) { if (bits & (1 << f)) continue; const n = neighbour(c, f); if (n >= 0 && cellData[n * 4] !== cellData[o]) { bits |= 1 << f; dressFace(c, f); } }
      if (bits !== cellData[o + 1]) { if (!cellData[o + 1] && boxed[owner[c]]) putCell(torn, nTorn++, c); cellData[o + 1] = bits; hurt(c, 40); }
    }
    nDirty = 0; for (const b of dress) b.flush();
    if (nTorn > first) { tornAttr.addUpdateRange(first * 4, (nTorn - first) * 4); tornAttr.needsUpdate = true; tornG.instanceCount = nTorn; }
  }

  function moveClusters(sim: SimView, alpha: number): void {
    let any = false;
    for (const c of sim.clusters) {
      const slot = slotOf[c.id]; if (!slot) continue; any = true;
      q0.set(c.prevQuat[0], c.prevQuat[1], c.prevQuat[2], c.prevQuat[3]).slerp(q1.set(c.quat[0], c.quat[1], c.quat[2], c.quat[3]), alpha);
      const { x, y, z, w } = q0, o = slot * 12, [ox, oy, oz] = c.origin; xf[o] = 1 - 2 * (y * y + z * z); xf[o + 1] = 2 * (x * y - w * z); xf[o + 2] = 2 * (x * z + w * y); xf[o + 4] = 2 * (x * y + w * z); xf[o + 5] = 1 - 2 * (x * x + z * z); xf[o + 6] = 2 * (y * z - w * x); xf[o + 8] = 2 * (x * z - w * y); xf[o + 9] = 2 * (y * z + w * x); xf[o + 10] = 1 - 2 * (x * x + y * y);
      for (let i = 0; i < 3; i++) xf[o + i * 4 + 3] = c.prev[i] + (c.pos[i] - c.prev[i]) * alpha - (xf[o + i * 4] * ox + xf[o + i * 4 + 1] * oy + xf[o + i * 4 + 2] * oz);
    }
    if (any) xfTex.needsUpdate = true;
  }

  function moveChunks(bodies: readonly BodyState[], alpha: number): void {
    let n = 0; const a = chunkA.array as Uint32Array, p = chunkP.array as Float32Array, q = chunkQ.array as Float32Array, h = chunkH.array as Float32Array;
    for (const b of bodies) {
      if (b.kind !== 'chunk' || b.hidden || n >= MAX_CHUNKS) continue; const s = S[b.ref]; if (!s) continue; const l = b.cell >= 0 ? b.cell - s.cell0 : 0, r = Math.floor(l / s.nx), i3 = n * 3, i4 = n * 4;
      a[i4] = s.id; a[i4 + 1] = l % s.nx | (Math.floor(r / s.nz) << 8) | (r % s.nz << 16); a[i4 + 2] = b.cell >= 0 ? ext[b.cell] : 0; a[i4 + 3] = b.id * 7919 + l;
      for (let k = 0; k < 3; k++) p[i3 + k] = b.prev[k] + (b.pos[k] - b.prev[k]) * alpha; h[i3] = b.hx * 1.12; h[i3 + 1] = b.hy * 1.12; h[i3 + 2] = b.hz * 1.12;
      q0.set(b.prevQuat[0], b.prevQuat[1], b.prevQuat[2], b.prevQuat[3]).slerp(q1.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]), alpha); q[i4] = q0.x; q[i4 + 1] = q0.y; q[i4 + 2] = q0.z; q[i4 + 3] = q0.w; n++;
    }
    chunkG.instanceCount = n; chunks.visible = n > 0; if (!n) return;
    for (const t of [chunkA, chunkP, chunkQ, chunkH]) { t.clearUpdateRanges(); t.addUpdateRange(0, n * t.itemSize); t.needsUpdate = true; }
  }

  /** Debris settles where cells die: mounds on a coarse grid grow with every hit. */
  function pile(x: number, z: number, amount: number, s: StructureDef): void {
    if (z > CITY.SHORE_Z - 2) return; const gx = Math.floor(x / MOUND), gz = Math.floor(z / MOUND), key = gx * 4096 + gz; let m = mounds.get(key);
    if (!m) {
      const k = METAL.has(s.style) ? 2 : hash2(gx, gz) < 0.5 ? 0 : 1, a = heaps[k].a; if (a.n >= heapCap) return;
      const yaw = hash2(gz, gx) * 6.283, t = s.tint, d = k === 2 ? 0.25 : 0; m = { x: (gx + 0.2 + 0.6 * hash2(gx, gz + 9)) * MOUND, y: -0.1, z: (gz + 0.2 + 0.6 * hash2(gx + 9, gz)) * MOUND, amount: 0, shown: 0, batch: k, at: a.n, yaw };
      a.put(m.x, m.y, m.z, 0.01, 0.01, 0.01, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), 0.5 + t[0] * 0.5 - d, 0.48 + t[1] * 0.5 - d, 0.45 + t[2] * 0.5 - d, 1, 0, KIND.broken, FLAG.free | FLAG.keep, gx * 31 + gz, s.id); mounds.set(key, m);
    }
    if (m.amount === m.shown) growing.push(m); m.amount = Math.min(9, m.amount + amount);
  }
  function growMounds(dt: number): void {
    if (!growing.length) return;
    for (let i = growing.length - 1; i >= 0; i--) { const m = growing[i], a = heaps[m.batch].a, k = Math.min(1, dt * 3.5); m.shown += (m.amount - m.shown) * k; if (m.amount - m.shown < 0.02) { m.shown = m.amount; growing.splice(i, 1); } const w = 0.35 + 0.36 * Math.sqrt(m.shown), h = 0.22 + 0.21 * m.shown; a.scl[m.at * 3] = w; a.scl[m.at * 3 + 1] = h; a.scl[m.at * 3 + 2] = w * 1.06; }
    for (const h of heaps) h.flush(0);
  }
  /** Blast wave: shattered panes and scorching on everything in reach. */
  function scorch(x: number, y: number, z: number, radius: number, force: number): void {
    for (const s of S) {
      const w = Math.max(s.nx * s.sx, s.nz * s.sz) * 0.71 + radius; if (Math.abs(s.x - x) > w || Math.abs(s.z - z) > w || s.y - radius > y || s.y + s.ny * s.sy + radius < y) continue;
      for (let i = 0; i < s.cells; i++) { const c = s.cell0 + i; if (!ext[c] || !wasAlive[c]) continue; cellCenter(s, i, tmp); const d = Math.hypot(tmp[0] - x, tmp[1] - y, tmp[2] - z); if (d < radius) { hurt(c, 210 * force * (1 - d / radius)); touched = true; } }
    }
  }

  const applyQuality = (q: Quality): void => {
    tune(q);
    for (const m of [cellMat, tornMat, chunkMat]) { (m.mat.userData.setLow as (l: boolean) => void)(!q.interiorMapping); m.mat.needsUpdate = true; }
  };
  /** Everything that follows quality without touching a shader. */
  const tune = (q: Quality): void => { dressCap = { low: 60, medium: 180, high: 260, ultra: D }[q.tier]; heapCap = q.tier === 'low' ? 32 : 110; chunks.castShadow = q.tier !== 'low'; cull.value = 1.2 / (lod = q.lod); for (const t of parts) if (t.range < Infinity) (t.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = q.tier === 'low' ? Math.ceil(t.n * 0.4) : t.n;
    for (const t of parts) if (t.trim) t.mesh.castShadow = q.tier === 'high' || q.tier === 'ultra'; }; tune(quality);

  return {
    object: group,
    update(f: FrameCtx): void {
      time.value = f.time; px.value = (2 * Math.tan((f.camera.fov * Math.PI) / 360)) / Math.max(1, f.renderer.domElement.height);
      for (const t of parts) if (t.range < Infinity) t.mesh.visible = t.box.distanceToPoint(f.camera.position) < t.range * lod;
      scan(f.sim); moveClusters(f.sim, f.alpha); moveChunks(f.sim.bodies, f.alpha); growMounds(f.dt);
      if (touched) { cellTex.needsUpdate = true; touched = false; }
    },
    onEvents(events: readonly SimEvent[]): void {
      for (const e of events) {
        if (e.t === 'cell') {
          const s = S[e.s], low = e.pos[1] < 13, k = low ? 0.25 : 0.55, R = Math.max(s.nx * s.sx, s.nz * s.sz) * 0.5; if (!low && e.fate === 'chunk') continue;
          if (!low && Math.hypot(e.pos[0] - s.x, e.pos[2] - s.z) < R * 1.3) { const a = hash2(e.c, 1) * 6.283, d = R * 1.12 + hash2(e.c, 2) ** 2 * 16; pile(s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, 0.7, s); } // from high up it lands around the foot
          else pile(e.pos[0] + Math.max(-14, Math.min(14, e.vel[0] * k)), e.pos[2] + Math.max(-14, Math.min(14, e.vel[2] * k)), low ? 1 : 0.5, s);
        }
        else if (e.t === 'explosion') scorch(e.pos[0], e.pos[1], e.pos[2], e.radius * 1.5, 0.8); else if (e.t === 'boom') scorch(e.pos[0], e.pos[1], e.pos[2], 60, 0.9); else if (e.t === 'impact') scorch(e.pos[0], e.pos[1], e.pos[2], 48, 0.9);
      }
    },
    reset(): void {
      cellData.fill(0); cellTex.needsUpdate = true; wasAlive.set(exists); wasCluster.fill(0); slotOf.fill(0); slots = 0; lost.fill(0); nDirty = 0; marked.fill(0); touched = false;
      nTorn = tornG.instanceCount = 0; for (const s of S) structData[(s.id * TEXELS + 3) * 4 + 3] = NEVER; structTex.needsUpdate = true;
      for (const b of dress) b.clear(); for (const b of heaps) b.clear(); mounds.clear(); growing.length = 0; chunkG.instanceCount = 0; chunks.visible = false;
    },
    setQuality: applyQuality,
  };
}
