/**
 * All buildings. The CPU only ever touches cells whose state changed: one texel per cell says "standing / riding cluster n / gone", which sides are torn, which
 * face the open air and how battered it is; one texture row per cluster holds its rigid transform. Cell faces and every bolted-on part read those in the vertex
 * shader. An untouched building is a handful of wall-sized rectangles; the first cell it loses switches it to one quad per visible cell face. Idle cost is two
 * typed-array comparisons per cell. Structures with a `look` are drawn whole by oddities.ts; from here they only get the lumps and sheets that fly off them.
 */
import * as THREE from 'three';
import { CITY } from '../../config.ts';
import type { BodyState, CityLayout, Material, Quality, SimEvent, SimView, StructureDef, Vec3 } from '../../types.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import type { ModelLibrary } from '../models/index.ts';
import { cellCenter } from '../../sim/city.ts';
import { hash2 } from '../../sim/rng.ts';
import { isOddity } from './oddities.ts';
import { kitOnly, makeStructTexture, NEVER, TEXELS } from './facadeStyles.ts';
import { addRange, Lod, makeMesh, shadowCount, tiles } from './structBatch.ts';
import { dressOf, heapOf, makeDressing, makeHeaps, type DressId } from './structDress.ts';
import { Falling } from './structFall.ts';
import { cageGeo, coneGeo, cylinderGeo, halfBoxGeo, lumpGeo, quadGeo, wedgeGeo } from './structGeo.ts';
import { buildKit } from './structKit.ts';
import { FLAG, KIND, makeCellMaterial, makeKitMaterial, type Uniforms } from './structMaterials.ts';
import { makeNoiseTexture, makeSignAtlas, makeWindowTexture } from './structTextures.ts';
export { steamVents, type SteamVent } from './structPlant.ts';

const TEX_W = 128, GONE = 255, SLOTS = 254, MAX_CHUNKS = 512, MOUND = 6.5, MAX_FACES = 48000;
const DX = [1, -1, 0, 0, 0, 0], DY = [0, 0, 1, -1, 0, 0], DZ = [0, 0, 0, 0, 1, -1];
/** Damage a dying cell does to its neighbours: next door, two away. Glass panics, steel shrugs. */
const SPREAD: Record<Material, [number, number]> = { glass: [150, 80], concrete: [105, 45], brick: [115, 40], wood: [130, 60], steel: [95, 35], fuel: [95, 35], asphalt: [80, 20], dough: [80, 20] };
/** Shapes the vertex shader bends: their faces cannot be merged. */
const BENT = new Set(['stadium', 'ship', 'canopy']);
interface Mound { amount: number; shown: number; at: number }
/** What each tier affords: [near dressing, far dressing, near heaps, far heaps, falling pieces, chunks]. */
const AFFORD: Record<Quality['tier'], [number, number, number, number, number, number]> = { low: [10, 150, 5, 40, 200, 160], medium: [42, 420, 14, 100, 480, 512], high: [80, 700, 26, 140, 800, 512], ultra: [150, 1200, 50, 200, 1200, 512] };

export function createStructures(layout: CityLayout, _models: ModelLibrary | null, quality: Quality): RenderModule {
  const N = layout.totalCells, S = layout.structures, group = new THREE.Group(); group.name = 'structures';
  const exists = new Uint8Array(N), owner = new Uint16Array(N), ext = new Uint8Array(N), boxed = new Uint8Array(S.length), solid = new Uint16Array(S.length), mine = new Uint8Array(N), foreign = S.map(isOddity);
  for (const s of S) { boxed[s.id] = kitOnly(s) || foreign[s.id] ? 0 : 1; for (let i = 0; i < s.cells; i++) { owner[s.cell0 + i] = s.id; if (!s.mask || s.mask[i]) { exists[s.cell0 + i] = 1; mine[s.cell0 + i] = foreign[s.id] ? 0 : 1; solid[s.id]++; } } }
  /** Global index of the neighbour across side f, or -1 when there never was one. */
  const neighbour = (c: number, f: number): number => {
    const s = S[owner[c]], l = c - s.cell0, x = (l % s.nx) + DX[f], r = Math.floor(l / s.nx), z = (r % s.nz) + DZ[f], y = Math.floor(r / s.nz) + DY[f];
    if (x < 0 || y < 0 || z < 0 || x >= s.nx || y >= s.ny || z >= s.nz) return -1; const n = s.cell0 + x + s.nx * (z + s.nz * y); return exists[n] ? n : -1;
  };

  for (let c = 0; c < N; c++) if (exists[c]) { for (let f = 0; f < 6; f++) if (neighbour(c, f) < 0) ext[c] |= 1 << f; const s = S[owner[c]]; if (s.y <= 0 && c - s.cell0 < s.nx * s.nz) ext[c] &= ~8; }

  // ── GPU state ──
  const rows = Math.ceil(N / TEX_W), cellData = new Uint8Array(TEX_W * rows * 4), cellTex = new THREE.DataTexture(cellData, TEX_W, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  const freshCells = (): void => { for (let c = 0, o = 0; c < N; c++, o += 4) { cellData[o] = cellData[o + 1] = cellData[o + 2] = 0; cellData[o + 3] = exists[c] ? ext[c] : 255; } cellTex.needsUpdate = true; }; freshCells();
  const xf = new Float32Array(256 * 12), xfTex = new THREE.DataTexture(xf, 3, 256, THREE.RGBAFormat, THREE.FloatType); xfTex.needsUpdate = true;
  const structTex = makeStructTexture(layout), structData = structTex.image.data as Float32Array, noise = makeNoiseTexture(), win = makeWindowTexture(), sign = makeSignAtlas();
  const time = { value: 0 }, px = { value: 0.001 }, cull = { value: 1.2 }, oops = { value: 0 }, launch = { value: 0 }, dents = [0, 1, 2, 3].map(() => new THREE.Vector4());
  const base: Uniforms = { uCell: { value: cellTex }, uXf: { value: xfTex }, uStruct: { value: structTex }, uNoise: { value: noise }, uWin: { value: win }, uSign: { value: sign }, uT: time, uPx: px, uCull: cull, uOops: oops, uLaunch: launch, uDent: { value: dents } };
  const [cellMat, chunkMat] = [0, 1].map((c) => makeCellMaterial({ ...base, uChunk: { value: c } }, !quality.interiorMapping));
  const kitMat = makeKitMaterial({ ...base, uHalf: { value: 0 } }), kitHalf = makeKitMaterial({ ...base, uHalf: { value: 1 } });

  // ── Cell faces: merged rectangles for whole buildings, single faces for broken and bent ones ──
  const faces = new Uint32Array(MAX_FACES * 4), broken = new Uint8Array(S.length); let nFaces = 0, sent = 0, stale = 0;
  const face = (c: number, f: number): void => { if (nFaces >= MAX_FACES) return; const s = S[owner[c]], l = c - s.cell0, r = Math.floor(l / s.nx), o = nFaces++ * 4; faces[o] = s.id | (f << 16); faces[o + 1] = l % s.nx | (Math.floor(r / s.nz) << 8) | (r % s.nz << 16); faces[o + 2] = 1 | (1 << 8); faces[o + 3] = c; };
  /** Every visible face of a structure, one by one. */
  const faceAll = (s: StructureDef): void => { for (let c = s.cell0; c < s.cell0 + s.cells; c++) { if (!exists[c] || cellData[c * 4] === GONE) continue; const bits = ext[c] | cellData[c * 4 + 1]; for (let f = 0; f < 6; f++) if (bits & (1 << f)) face(c, f); } };
  const merged: number[] = [], bent = S.filter((s) => boxed[s.id] && BENT.has(s.style));
  for (const s of [...S].sort((a, b) => b.z - a.z)) { // south first: roughly front to back on the approach
    if (!boxed[s.id] || BENT.has(s.style)) continue; const n = [s.nx, s.ny, s.nz], done = new Uint8Array(s.cells), p = [0, 0, 0], step = [1, s.nx * s.nz, s.nx];
    for (let f = 0; f < 6; f++) {
      const ax = f >> 1, a = ax === 0 ? 2 : 0, b = ax === 1 ? 2 : 1, open = (l: number): boolean => !done[l] && exists[s.cell0 + l] === 1 && (ext[s.cell0 + l] & (1 << f)) !== 0; done.fill(0);
      for (p[ax] = 0; p[ax] < n[ax]; p[ax]++) for (p[b] = 0; p[b] < n[b]; p[b]++) for (p[a] = 0; p[a] < n[a]; p[a]++) {
        const l = p[0] + s.nx * (p[2] + s.nz * p[1]); if (!open(l)) continue; let w = 1, h = 1; while (p[a] + w < n[a] && open(l + w * step[a])) w++;
        for (; p[b] + h < n[b]; h++) { let ok = true; for (let i = 0; i < w && ok; i++) ok = open(l + h * step[b] + i * step[a]); if (!ok) break; } for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) done[l + j * step[b] + i * step[a]] = 1;
        merged.push(s.id | (f << 16), p[0] | (p[1] << 8) | (p[2] << 16), w | (h << 8) | (1 << 16), s.cell0 + l);
      }
    }
  }
  const wallG = quadGeo(), faceG = quadGeo(), faceA = new THREE.InstancedBufferAttribute(faces, 4).setUsage(THREE.DynamicDrawUsage); wallG.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Uint32Array(merged), 4)); wallG.instanceCount = merged.length / 4; faceG.setAttribute('aCell', faceA); group.add(makeMesh(wallG, cellMat), makeMesh(faceG, cellMat));
  const sendFaces = (): void => { if (nFaces > sent) addRange(faceA, sent, nFaces); sent = faceG.instanceCount = nFaces; };
  const recount = (): void => { nFaces = sent = stale = 0; for (const s of bent) faceAll(s); for (const s of S) if (broken[s.id] && boxed[s.id] && !BENT.has(s.style)) faceAll(s); sendFaces(); }; recount();

  // ── Loose chunks ──
  const chunkG = lumpGeo(2), chunkA = new THREE.InstancedBufferAttribute(new Uint32Array(MAX_CHUNKS * 4), 4), chunkP = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 3), 3), chunkQ = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 4), 4), chunkH = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 3), 3);
  for (const a of [chunkA, chunkP, chunkQ, chunkH]) a.setUsage(THREE.DynamicDrawUsage);
  chunkG.setAttribute('aCell', chunkA); chunkG.setAttribute('cPos', chunkP); chunkG.setAttribute('cQuat', chunkQ); chunkG.setAttribute('cHalf', chunkH); chunkG.instanceCount = 0;
  const chunks = makeMesh(chunkG, chunkMat); group.add(chunks);

  // ── Kit, torn-edge dressing, rubble ──
  const kit = buildKit({ ...layout, structures: S.filter((s) => !foreign[s.id]) }), low = quality.tier === 'low', parts = [...tiles(kit.box, halfBoxGeo, kitHalf, 'size'), ...tiles(kit.cage, cageGeo, kitMat, 'cage'), ...tiles(kit.wedge, wedgeGeo, kitMat, 'none'), ...tiles(kit.cyl, () => cylinderGeo(low ? 18 : 30), kitMat, 'none'), ...tiles(kit.pipe, () => cylinderGeo(low ? 6 : 8), kitMat, 'thin'), ...tiles(kit.cone, coneGeo, kitMat, 'none')];
  let tier = 0; for (const t of parts) { group.add(t.mesh); shadowCount(t.mesh, () => t.shadow[tier]); } group.add(makeMesh(kit.shells, kitMat));
  const D = makeDressing(), ids = Object.keys(D) as DressId[], H = makeHeaps(), most = AFFORD[quality.tier === 'ultra' ? 'ultra' : 'high'];
  const dress = new Lod(2600, ids.map((k, i) => ({ near: D[k].near, far: i })), ids.map((k) => D[k].far), most[0], most[1], kitMat), heaps = new Lod(200, H.near.map((g) => ({ near: [g], far: 0 })), [H.far], most[2], most[3], kitMat), fall = new Falling(most[4], kitMat);
  group.add(...dress.meshes, ...heaps.meshes, fall.mesh);

  // ── Runtime ──
  const wasAlive = mine.slice(), wasCluster = new Uint16Array(N), slotOf = new Uint8Array(65536), lost = new Uint16Array(S.length), dirty = new Int32Array(N), marked = new Uint8Array(N);
  let slots = 0, nDirty = 0, touched = false, relit = false, lod = quality.lod, maxChunks = MAX_CHUNKS, nDents = 0;
  const mounds = new Map<number, Mound>(), growing: Mound[] = [], tmp: Vec3 = [0, 0, 0], out: Vec3 = [0, 0, 0], vel: Vec3 = [0, 0, 0], q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion();
  const mark = (c: number): void => { if (!marked[c]) { marked[c] = 1; dirty[nDirty++] = c; } };
  const slotFor = (id: number): number => slotOf[id] || (slotOf[id] = (slots++ % SLOTS) + 1);
  const texel = (s: StructureDef, t: number, k: number, v: number): void => { const i = (s.id * TEXELS + t) * 4 + k; if (structData[i] !== v) { structData[i] = v; relit = true; } };
  const hurt = (c: number, v: number): void => { const i = c * 4 + 2; cellData[i] = Math.min(255, cellData[i] + v); texel(S[owner[c]], 13, 3, 1); touched = true; };
  const isGone = (c: number): boolean => cellData[c * 4] === GONE;
  const fail = (s: StructureDef): void => { if (structData[(s.id * TEXELS + 3) * 4 + 3] === NEVER) texel(s, 3, 3, time.value); };
  /** Shake everything within two cells of a dead one. */
  function shake(c: number): void {
    const s = S[owner[c]], l = c - s.cell0, x = l % s.nx, r = Math.floor(l / s.nx), z = r % s.nz, y = Math.floor(r / s.nz), [near, far] = SPREAD[s.mat];
    for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const d = Math.abs(dx) + Math.abs(dy) + Math.abs(dz), X = x + dx, Y = y + dy, Z = z + dz; if (!d || d > 2 || X < 0 || Y < 0 || Z < 0 || X >= s.nx || Y >= s.ny || Z >= s.nz) continue;
      const n = s.cell0 + X + s.nx * (Z + s.nz * Y); if (exists[n] && !isGone(n)) hurt(n, (d === 1 ? near : far) * (0.45 + 0.8 * hash2(n, 6)));
    }
  }
  /** Dressing takes the colour of what it is made of. */
  const paint = (s: StructureDef, h: number, k: number): number => { const t = s.tint[k]; return h === 1 ? t * 1.15 : h === 3 ? 0.3 + t * 0.7 : 0.78 + t * 0.22; };
  function dressFace(c: number, f: number): void {
    const s = S[owner[c]]; if (!boxed[s.id] || s.style === 'canopy') return; const level = f === 2 || f === 3, v = hash2(c, f), h = heapOf(s.mat, s.style), flip = f === 3; // underside: hang the same stubs from it
    cellCenter(s, c - s.cell0, tmp); const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw), hx = DX[f] * s.sx * 0.5, hz = DZ[f] * s.sz * 0.5, yaw = (s.yaw + (level ? ((v * 4) | 0) * Math.PI / 2 : f === 0 ? Math.PI / 2 : f === 1 ? -Math.PI / 2 : f === 5 ? Math.PI : 0)) / 2;
    const x = tmp[0] + hx * cs + hz * sn, y = tmp[1] + DY[f] * s.sy * 0.5, z = tmp[2] - hx * sn + hz * cs, w = f < 2 ? s.sz : s.sx, a = Math.cos(yaw), e = Math.sin(yaw);
    dress.add(ids.indexOf(dressOf(s.mat, s.style, level)), x, y, z, level ? s.sx / 7.5 : (v < 0.5 ? 1 : -1) * w / 7.5, level ? Math.min(1, s.sy / 6) * (flip ? 0.8 : 1) : s.sy / 7.4, level ? s.sz / 7.5 : Math.min(1, s.sy / 5), flip ? a : 0, flip ? 0 : e, flip ? -e : 0, flip ? 0 : a, paint(s, h, 0), paint(s, h, 1), paint(s, h, 2), 1, c, KIND.broken, FLAG.keep, c * 7, s.id);
  }

  function scan(sim: SimView): void {
    const A = sim.cellAlive, C = sim.cellCluster;
    for (let c = 0; c < N; c++) {
      if ((A[c] === wasAlive[c] && C[c] === wasCluster[c]) || !mine[c]) continue;
      if (wasAlive[c] && !A[c]) { const id = owner[c]; lost[id]++; if (C[c] || lost[id] * 9 > solid[id]) fail(S[id]); }
      wasAlive[c] = A[c]; wasCluster[c] = C[c]; const slot = A[c] ? 0 : C[c] ? slotFor(C[c]) : GONE; if (cellData[c * 4] === slot) continue; cellData[c * 4] = slot; touched = true;
      if (!broken[owner[c]]) { broken[owner[c]] = 1; const s = S[owner[c]]; if (boxed[s.id] && !BENT.has(s.style)) { texel(s, 13, 2, 1); faceAll(s); } }
      mark(c); if (slot === GONE) { shake(c); stale += 5; } for (let f = 0; f < 6; f++) { const n = neighbour(c, f); if (n >= 0) mark(n); }
    }
    if (!nDirty) return;
    for (let i = 0; i < nDirty; i++) {
      const c = dirty[i], o = c * 4; marked[c] = 0; if (cellData[o] === GONE) continue; let bits = cellData[o + 1];
      for (let f = 0; f < 6; f++) { if (bits & (1 << f)) continue; const n = neighbour(c, f); if (n >= 0 && cellData[n * 4] !== cellData[o]) { bits |= 1 << f; if (boxed[owner[c]]) face(c, f); dressFace(c, f); } }
      if (bits !== cellData[o + 1]) { cellData[o + 1] = bits; hurt(c, 30); }
    }
    nDirty = 0; if (stale > 3000 && stale * 3 > nFaces) recount(); else sendFaces();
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
      if (b.kind !== 'chunk' || b.hidden || n >= maxChunks) continue; const s = S[b.ref]; if (!s) continue; const l = b.cell >= 0 ? b.cell - s.cell0 : 0, r = Math.floor(l / s.nx), i3 = n * 3, i4 = n * 4;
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
      const h = heapOf(s.mat, s.style), dusty = h === 1 ? 0.8 : 0.5 + 0.15 * hash2(gx, gz + 4), yaw = hash2(gz, gx) * 3.1415, at = heaps.add(h, (gx + 0.2 + 0.6 * hash2(gx, gz + 9)) * MOUND, -0.1, (gz + 0.2 + 0.6 * hash2(gx + 9, gz)) * MOUND, 0.01, 0.01, 0.01, 0, Math.sin(yaw), 0, Math.cos(yaw), paint(s, h, 0) * dusty, paint(s, h, 1) * dusty, paint(s, h, 2) * dusty, 1, 0, KIND.broken, FLAG.free | FLAG.keep, gx * 31 + gz, s.id);
      if (at < 0) return; m = { amount: 0, shown: 0, at }; mounds.set(key, m);
    }
    if (m.amount === m.shown) growing.push(m); m.amount = Math.min(9, m.amount + amount);
  }
  function growMounds(dt: number): void {
    if (!growing.length) return; const a = heaps.all;
    for (let i = growing.length - 1; i >= 0; i--) { const m = growing[i], k = Math.min(1, dt * 3.5); m.shown += (m.amount - m.shown) * k; if (m.amount - m.shown < 0.02) { m.shown = m.amount; growing[i] = growing[growing.length - 1]; growing.pop(); } const w = 0.62 + 0.36 * Math.sqrt(m.shown), h = 0.16 + 0.22 * m.shown; a.scl[m.at * 3] = w; a.scl[m.at * 3 + 1] = h; a.scl[m.at * 3 + 2] = w * 1.06; }
    heaps.touch();
  }
  /** Middle of the outer wall of a cell that faces (x,z) most, into out; its outward normal into tmp. False if the cell has no outer wall. */
  function wallOf(c: number, x: number, z: number): boolean {
    const s = S[owner[c]], cs = Math.cos(s.yaw), sn = Math.sin(s.yaw); cellCenter(s, c - s.cell0, out); let best = -2, bx = 0, bz = 0; const dx = x - out[0], dz = z - out[2], l = Math.hypot(dx, dz) || 1;
    for (let f = 0; f < 6; f++) { if (f === 2 || f === 3 || !(ext[c] & (1 << f))) continue; const nx = DX[f] * cs + DZ[f] * sn, nz = -DX[f] * sn + DZ[f] * cs, k = (nx * dx + nz * dz) / l; if (k > best) { best = k; bx = nx; bz = nz; } }
    if (best < -1.5) return false; const h = (Math.abs(bx * cs - bz * sn) > 0.5 ? s.sx : s.sz) * 0.5; out[0] += bx * h; out[2] += bz * h; tmp[0] = bx; tmp[1] = 0; tmp[2] = bz; return true;
  }
  const floorAt = (z: number): number => (z > CITY.SHORE_Z ? -6 : 0);
  /** Blast wave: shattered panes and scorching on everything in reach. */
  function scorch(x: number, y: number, z: number, radius: number, force: number): void {
    let panes = 60;
    for (const s of S) {
      const w = Math.max(s.nx * s.sx, s.nz * s.sz) * 0.71 + radius; if (Math.abs(s.x - x) > w || Math.abs(s.z - z) > w || s.y - radius > y || s.y + s.ny * s.sy + radius < y) continue;
      for (let i = 0; i < s.cells; i++) {
        const c = s.cell0 + i; if (!ext[c] || !wasAlive[c]) continue; cellCenter(s, i, tmp); const d = Math.hypot(tmp[0] - x, tmp[1] - y, tmp[2] - z); if (d > radius) continue; const k = 210 * force * (1 - d / radius); hurt(c, k);
        if (s.mat === 'glass' && k > 45 && panes > 0 && hash2(c, 21) < 0.5 && wallOf(c, x, z)) { panes--; vel[0] = tmp[0] * 4; vel[1] = 1; vel[2] = tmp[2] * 4; fall.shed(s, 'glass', c, out, vel, 0.5, time.value + d / 160, floorAt(out[2])); }
      }
    }
  }

  /** Everything that follows quality without touching a shader. */
  const tune = (q: Quality): void => {
    const [a, b, c, d, e, n] = AFFORD[q.tier]; tier = ['low', 'medium', 'high', 'ultra'].indexOf(q.tier); dress.budget = [a, b]; heaps.budget = [c, d]; fall.limit = Math.min(e, fall.cap); maxChunks = n; chunks.castShadow = tier > 0; cull.value = 1.2 / (lod = q.lod);
    for (const t of parts) { t.mesh.geometry.instanceCount = tier ? t.n : t.range < Infinity ? Math.ceil(t.n * 0.32) : t.n > 1500 ? Math.ceil(t.n * 0.75) : t.n; if (t.trim) t.mesh.castShadow = tier > 1; }
  }; tune(quality);
  const setQuality = (q: Quality): void => { tune(q); for (const m of [cellMat, chunkMat]) { (m.mat.userData.setLow as (l: boolean) => void)(!q.interiorMapping); m.mat.needsUpdate = true; } };

  return {
    object: group,
    update(f: FrameCtx): void {
      time.value = f.time; px.value = (2 * Math.tan((f.camera.fov * Math.PI) / 360)) / Math.max(1, f.renderer.domElement.height);
      for (const t of parts) if (t.range < Infinity) t.mesh.visible = t.box.distanceToPoint(f.camera.position) < t.range * lod;
      oops.value = f.sim.sinceImpact >= 0 ? 1 : 0; launch.value = f.sim.launchIn >= 0 ? 1 / (1 + f.sim.launchIn * 0.35) : 0;
      scan(f.sim); moveClusters(f.sim, f.alpha); moveChunks(f.sim.bodies, f.alpha); growMounds(f.dt); dress.update(f.camera, isGone, lod); heaps.update(f.camera, null, lod); fall.flush();
      if (touched) { cellTex.needsUpdate = true; touched = false; } if (relit) { structTex.needsUpdate = true; relit = false; }
    },
    onEvents(events: readonly SimEvent[]): void {
      for (const e of events) {
        if (e.t === 'cell') {
          const s = S[e.s]; if (e.fate !== 'chunk' && wallOf(e.c, e.pos[0] + e.vel[0], e.pos[2] + e.vel[2])) { const k = tmp[0] * e.vel[0] + tmp[2] * e.vel[2] < 0 ? -0.35 : 1; vel[0] = e.vel[0] * k + tmp[0] * 2.5; vel[1] = e.vel[1]; vel[2] = e.vel[2] * k + tmp[2] * 2.5; fall.shed(s, s.mat, e.c, out, vel, tier ? 1 : 0.5, time.value, floorAt(out[2])); }
          if (foreign[e.s]) continue; const low = e.pos[1] < 13, k = low ? 0.25 : 0.55, R = Math.max(s.nx * s.sx, s.nz * s.sz) * 0.5; if (!low && e.fate === 'chunk') continue;
          if (!low && Math.hypot(e.pos[0] - s.x, e.pos[2] - s.z) < R * 1.3) { const a = hash2(e.c, 1) * 6.283, d = R * 1.12 + hash2(e.c, 2) ** 2 * 16; pile(s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, 0.7, s); } // from high up it lands around the foot
          else pile(e.pos[0] + Math.max(-14, Math.min(14, e.vel[0] * k)), e.pos[2] + Math.max(-14, Math.min(14, e.vel[2] * k)), low ? 1 : 0.5, s);
        }
        else if (e.t === 'explosion') scorch(e.pos[0], e.pos[1], e.pos[2], e.radius * 1.5, 0.8); else if (e.t === 'boom') scorch(e.pos[0], e.pos[1], e.pos[2], 60, 0.9); else if (e.t === 'impact') scorch(e.pos[0], e.pos[1], e.pos[2], 48, 0.9);
        else if (e.t === 'silo' && e.state === 'dented') { const s = S.find((q) => q.style === 'silo'); if (s) dents[nDents++ % 4].set(e.pos[0] - s.x, e.pos[1] - s.y, e.pos[2] - s.z, 5.5); }
      }
    },
    reset(): void {
      freshCells(); wasAlive.set(mine); wasCluster.fill(0); slotOf.fill(0); slots = 0; lost.fill(0); nDirty = 0; marked.fill(0); broken.fill(0); touched = false; nDents = 0; for (const d of dents) d.set(0, 0, 0, 0);
      for (const s of S) { const o = s.id * TEXELS * 4; structData[o + 15] = NEVER; structData[o + 54] = structData[o + 55] = 0; } structTex.needsUpdate = true; recount();
      dress.clear(); heaps.clear(); fall.clear(); mounds.clear(); growing.length = 0; chunkG.instanceCount = 0; chunks.visible = false;
    },
    setQuality,
  };
}
