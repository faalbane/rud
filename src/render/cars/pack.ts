/** cars.glb (tools/cars) -> one vertex buffer and one index buffer for every type and every level of detail. Halves are mirrored and wheels multiplied here, so the file stays small. */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { free, once } from '../../boot/once.ts';

/** Parts by number, as in tools/cars/mats.py. The first ten are the bits of BodyState.lost. */
export const PART = { WHEEL: 0, BONNET: 4, BOOT: 5, FRONT: 6, REAR: 7, DOOR_L: 8, DOOR_R: 9, BODY: 10, MIRROR_L: 11, MIRROR_R: 12, ROOF: 13, DOOR_RL: 14, DOOR_RR: 15, COUNT: 26 } as const;
const SWAP: Record<number, number> = { 9: 8, 12: 11, 15: 14, 17: 16, 19: 18 };
/** Levels of detail: close by, across the street, a street away, far off, a dot in the traffic. From SHUT on nobody looks inside: the panes are dark and part of the bodywork. */
export const LODS = 5, SHUT = 2;
/** A stretch of the index buffer: first index, number of indices. */
export type Range = [start: number, count: number];
export interface CarType {
  name: string; L: number; W: number; H: number;
  /** Per level of detail; `clear` (panes one can look through) only for the first SHUT levels. */ solid: Range[]; clear: Range[];
  /** Per part, near level: bodywork, and where it sits on the car. */ parts: Range[]; at: THREE.Vector3[]; size: THREE.Vector3[];
  wheels: [x: number, y: number, z: number, steers: number][]; info: Info;
}
interface Info { L: number; W: number; H: number; ax: number[]; R: number; belt: number; hood: [number, number]; doorz: [number, number]; rdoorz: number; /** Along the car: foot of the windscreen, front and rear end of the roof, foot of the rear window. */ line: [number, number, number, number]; /** Pictures on the flanks, u0 v0 u1 v1: turned round on the left side so that they read. */ cells: number[][] }
type Piece = [kind: 'half' | 'whole' | 'wheel', vo: number, vn: number, io: number, in_: number, at?: [number, number, number, number][]];
interface View { byteOffset: number; byteLength: number; byteStride: number; count: number; mode: string }
export type Mat = [name: string, albedo: [number, number, number], rough: number, metal: number, coat: number, kind: number];
export interface Pack { geometry: THREE.BufferGeometry; types: CarType[]; mats: Mat[]; span: number; triangles: number; /** The soft shadow on the ground, the same six corners for every car (the shader knows how large it is), and with the light of the headlamps behind it. */ card: Range; beam: Range; /** The stand-in, see FAR. */ far: Range }

/** Materials that are drawn by the glass pass. */
const CLEAR = new Set(['GLASS', 'PRIVACY', 'LENS']);
const PICTURE = new Set(['SKINP', 'SKINW', 'SKINK', 'SKINO']);
export const SHADE = 63, BEAM = 62; // material numbers of the soft shadow under a car and of the light in front of it
/** Part number of the stand-in for cars that are a few pixels long: two boxes, the same 20 triangles for every type; the shader gives them the outline of the type in hand. */
export const FAR = 26;

export async function loadPack(url: string): Promise<Pack> {
  const [res] = await Promise.all([fetch(url), MeshoptDecoder.ready]); if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = await res.arrayBuffer(), n = new DataView(buf).getUint32(12, true), g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), bin = 28 + n;
  const [pos, nor, uv, info, idx] = g.bufferViews.map((b: { extensions: { EXT_meshopt_compression: View } }) => { const v = b.extensions.EXT_meshopt_compression, t = new Uint8Array(v.count * v.byteStride); MeshoptDecoder.decodeGltfBuffer(t, v.count, v.byteStride, new Uint8Array(buf, bin + v.byteOffset, v.byteLength), v.mode); return t; }) as Uint8Array[];
  const P = new Int16Array(pos.buffer), N = new Int16Array(nor.buffer), U = new Int16Array(uv.buffer), F = info, I = new Uint16Array(idx.buffer), { cars, mats, span } = g.extras as { cars: { name: string; info: Info; lods: Piece[][] }[]; mats: Mat[]; span: number };
  for (const c of cars) if (c.lods.length < LODS) c.lods = [c.lods[0], c.lods[1], c.lods[1], c.lods[2], c.lods[2]]; // a file tools/cars/more.mjs has not seen yet
  let nv = 48, ni = 72; for (const c of cars) for (const l of c.lods) { for (const p of l) { const k = p[0] === 'half' ? 2 : p[5]?.length ?? 1; nv += p[2] * k; ni += p[4] * k; } }
  const oP = new Int16Array(nv * 4), oN = new Int16Array(nv * 2), oU = new Int16Array(nv * 2), oF = new Uint8Array(nv * 4), oI = new Uint32Array(ni), clear = mats.map((m) => CLEAR.has(m[0])), picture = mats.map((m) => PICTURE.has(m[0])), K = 32767 / span; let vo = 0, io = 0;
  const types = cars.map((c): CarType => {
    const { L, W, H } = c.info, t: CarType = { name: c.name, L, W, H, solid: [], clear: [], parts: [], at: [], size: [], wheels: [], info: c.info };
    c.lods.forEach((pieces, l) => {
      const bins: number[][] = Array.from({ length: PART.COUNT * 2 }, () => []), wheel: CarType['wheels'] = l === 0 ? t.wheels : [], zs = pieces.flatMap((p) => p[5]?.map((a) => a[2]) ?? []), z0 = Math.min(...zs), z1 = Math.max(...zs), end = (z: number): number => (z < z0 + 0.01 ? 0 : z > z1 - 0.01 ? 2 : -1); // axles between the first and the last never come off
      // only pieces of kind 'wheel' turn; the wheels of the far level are part of the body, or all four would roll around the front axle
      const put = (p: Piece, flip: boolean, at: [number, number, number, number] | null, wi: number): void => {
        const sx = flip ? -1 : 1;
        for (let i = 0; i < p[2]; i++) {
          const s = p[1] + i, d = vo + i; oP[d * 4] = P[s * 4] * sx + (at ? at[0] * K : 0); oP[d * 4 + 1] = P[s * 4 + 1] + (at ? at[1] * K : 0); oP[d * 4 + 2] = P[s * 4 + 2] + (at ? at[2] * K : 0); oP[d * 4 + 3] = P[s * 4 + 3];
          oN[d * 2] = N[s * 2] * sx; oN[d * 2 + 1] = N[s * 2 + 1]; oU[d * 2] = U[s * 2]; oU[d * 2 + 1] = U[s * 2 + 1]; if (flip && picture[F[s * 4]]) { const u = U[s * 2] / 32767, w = U[s * 2 + 1] / 32767, q = c.info.cells.find((r) => u > r[0] - 1e-3 && u < r[2] + 1e-3 && w > r[1] - 1e-3 && w < r[3] + 1e-3); if (q) oU[d * 2] = Math.round((q[0] + q[2] - u) * 32767); } const part = at ? 0 : F[s * 4 + 1] < 4 ? PART.BODY : F[s * 4 + 1]; oF[d * 4] = F[s * 4]; oF[d * 4 + 1] = at ? (end(at[2]) < 0 ? 25 : end(at[2]) + (at[0] > 0 ? 1 : 0)) : flip ? SWAP[part] ?? part : part; oF[d * 4 + 2] = F[s * 4 + 2]; oF[d * 4 + 3] = wi;
        }
        for (let i = 0; i < p[4]; i += 3) { const a = vo + I[p[3] + i], b = vo + I[p[3] + i + (flip ? 2 : 1)], e = vo + I[p[3] + i + (flip ? 1 : 2)]; bins[oF[a * 4 + 1] + (l < SHUT && clear[oF[a * 4]] ? PART.COUNT : 0)].push(a, b, e); }
        vo += p[2];
      };
      for (const p of pieces) if (p[0] === 'half') { put(p, false, null, 0); put(p, true, null, 0); } else if (p[0] === 'wheel') p[5]!.forEach((a) => { wheel.push(a); put(p, a[0] < 0, a, wheel.length - 1); }); else put(p, false, null, 0);
      const from = io; for (let q = 0; q < PART.COUNT; q++) { if (l === 0) { t.parts.push([io, bins[q].length]); const box = new THREE.Box3(), v = new THREE.Vector3(); for (const i of bins[q]) box.expandByPoint(v.set(oP[i * 4], oP[i * 4 + 1], oP[i * 4 + 2]).divideScalar(K)); t.at.push(box.getCenter(new THREE.Vector3())); t.size.push(box.getSize(new THREE.Vector3())); } oI.set(bins[q], io); io += bins[q].length; }
      t.solid.push([from, io - from]); if (l >= SHUT) return; const c0 = io; for (let q = 0; q < PART.COUNT; q++) { oI.set(bins[q + PART.COUNT], io); io += bins[q + PART.COUNT].length; } t.clear.push([c0, io - c0]);
    });
    c.info.line = outline(t, oP, oI, K); return t;
  });
  // the soft shadow on the ground, then the light of the headlamps: corners only, the shader puts them where they belong
  for (const mat of [SHADE, BEAM]) for (const [x, z] of mat === SHADE ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { oU.set([x * 16384, z * 16384], vo * 2); oF.set([mat, PART.BODY, 255, 0], vo * 4); vo++; }
  const c0 = io; oI.set([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7].map((i) => vo - 8 + i), io); io += 12;
  // the stand-in: per corner its side, its height (0 sill, 1 belt, 2 roof) and its place along the outline (0 nose .. 5 tail)
  const f0 = io, paint = mats.findIndex((m) => m[0] === 'PAINT'), pane = mats.findIndex((m) => m[0] === 'GLASS'), face = (mat: number, nx: number, ny: number, nz: number, corners: [number, number, number][]): void => {
    const l = Math.abs(nx) + Math.abs(ny) + Math.abs(nz), q = nz < 0 ? [(1 - Math.abs(ny / l)) * (nx >= 0 ? 1 : -1), (1 - Math.abs(nx / l)) * (ny >= 0 ? 1 : -1)] : [nx / l, ny / l];
    for (const [x, y, z] of corners) { oP.set([x * 16384, y * 8192, z * 4096, 0], vo * 4); oN.set([q[0] * 32767, q[1] * 32767], vo * 2); oF.set([mat, FAR, 255, 0], vo * 4); vo++; } oI.set([0, 1, 2, 0, 2, 3].map((i) => vo - 4 + i), io); io += 6;
  };
  for (const x of [-1, 1]) { face(paint, x, 0, 0, [[x, 0, 0], [x, 0, 5], [x, 1, 5], [x, 1, 0]]); face(pane, x, 0.25, 0, [[x, 1, 1], [x, 1, 4], [x, 2, 3], [x, 2, 2]]); }
  face(paint, 0, 0, -1, [[-1, 0, 0], [1, 0, 0], [1, 1, 0], [-1, 1, 0]]); face(paint, 0, 0, 1, [[-1, 0, 5], [1, 0, 5], [1, 1, 5], [-1, 1, 5]]); face(paint, 0, 1, 0, [[-1, 1, 0], [1, 1, 0], [1, 1, 5], [-1, 1, 5]]);
  face(pane, 0, 0.8, -0.6, [[-1, 1, 1], [1, 1, 1], [1, 2, 2], [-1, 2, 2]]); face(paint, 0, 1, 0, [[-1, 2, 2], [1, 2, 2], [1, 2, 3], [-1, 2, 3]]); face(pane, 0, 0.7, 0.7, [[-1, 2, 3], [1, 2, 3], [1, 1, 4], [-1, 1, 4]]);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('aPos', new THREE.BufferAttribute(oP, 4, true)); geo.setAttribute('aNor', new THREE.BufferAttribute(oN, 2, true)); geo.setAttribute('aUv', new THREE.BufferAttribute(oU, 2, true)); geo.setAttribute('aInfo', new THREE.BufferAttribute(oF, 4, true)); /* as fractions: Direct3D 11 cannot read whole numbers as floats, and Chrome would compile everything a second time at the first car */ geo.setIndex(new THREE.BufferAttribute(oI, 1));
  free(buf, pos, nor, uv, info, idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); return { geometry: once(geo), types, mats, span, triangles: ni / 3, card: [c0, 6], beam: [c0, 12], far: [f0, 60] };
}

/** Side view of a car, read off its coarsest level: how high it is in each of 48 slices. */
function outline(t: CarType, P: Int16Array, I: Uint32Array, K: number): [number, number, number, number] {
  const n = 48, top = new Float32Array(n), [a, c] = t.solid[LODS - 1], at = (z: number): number => (z / n - 0.5) * t.L, { belt } = t.info;
  for (let i = a; i < a + c; i += 3) for (let k = 0; k < 3; k++) { const p = I[i + k] * 4, q = I[i + ((k + 1) % 3)] * 4, y0 = P[p + 1] / K, y1 = P[q + 1] / K, z0 = (P[p + 2] / K / t.L + 0.5) * n, z1 = (P[q + 2] / K / t.L + 0.5) * n, m = Math.ceil(Math.abs(z1 - z0)) + 1; for (let j = 0; j <= m; j++) { const s = Math.max(0, Math.min(n - 1, Math.floor(z0 + ((z1 - z0) * j) / m))); top[s] = Math.max(top[s], y0 + ((y1 - y0) * j) / m); } }
  const over = (h: number): [number, number] => { const y = belt + (t.H - belt) * h; let l = 0, r = n - 1; while (l < n - 1 && top[l] < y) l++; while (r > l && top[r] < y) r--; return [at(l), at(r + 1)]; }, [foot, end] = over(0.12), [front, rear] = over(0.86); return [foot, Math.max(foot, front), Math.min(end, rear), end];
}
