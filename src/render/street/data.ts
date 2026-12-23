/** Fetches and unpacks what tools/street/ built: models as clusters of 64 triangles, leaf cards, surfaces, leaf atlas. */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface Shape {
  name: string; lod: number;
  /** Clusters of the solid program and of the leaf program: first, count. */
  solid: [number, number]; leaf: [number, number];
  /** minX, minY, minZ, maxX, maxY, maxZ. */
  box: number[]; mode: number;
  /** Height at which it snaps, 0 = it does not. */
  cut: number;
}
interface Raw { n: string; l: number; mode?: number; cut?: number; s?: [number, number, number]; f?: [number, number, number]; c?: [number, number]; q?: [number, number]; cm?: number; b: number[]; p?: number }
interface Meta { vn: number[]; pal: number[][]; cells: number[][]; species: string[]; imp: number[][]; models: Raw[] }
export interface Store {
  shapes: Map<string, Shape[]>; /** First vertex of every cluster. */ base: Uint32Array; species: string[]; imp: THREE.Vector4[];
  tVert: THREE.DataTexture; tTri: THREE.DataTexture; tPal: THREE.DataTexture; tSurf: THREE.DataArrayTexture; tLeaf: THREE.Texture; bytes: number;
}
const W = 1024, URL_ = `${import.meta.env.BASE_URL}assets/street/`;
const picture = async (name: string, flip = false): Promise<ImageBitmap> => createImageBitmap(await (await get(name)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: flip ? 'flipY' : 'none' });
async function get(name: string): Promise<Response> { const r = await fetch(URL_ + name); if (!r.ok) throw new Error(`street/${name}: HTTP ${r.status}`); return r; }

export async function loadStore(renderer: THREE.WebGLRenderer): Promise<Store> {
  const [glb, surf, leaf] = await Promise.all([get('street.glb').then((r) => r.arrayBuffer()), picture('surfaces.webp'), picture('leaves.webp'), MeshoptDecoder.ready]);
  const dv = new DataView(glb), jl = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jl))) as { extras: Meta; bufferViews: { name: string; extensions: { EXT_meshopt_compression: { byteOffset: number; byteLength: number; byteStride: number; count: number; mode: string } } }[] }, S: Record<string, Uint8Array> = {};
  for (const v of json.bufferViews) { const e = v.extensions.EXT_meshopt_compression, out = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, new Uint8Array(glb, 28 + jl + e.byteOffset, e.byteLength), e.mode, 'NONE'); S[v.name] = out; }
  const M = json.extras, i16 = (k: string) => new Int16Array(S[k].buffer), u16 = (k: string) => new Uint16Array(S[k].buffer), va = i16('va'), vaU = u16('va'), vb = S.vb, vc = i16('vc'), ix = new Uint32Array(S.ix.buffer), pm = S.pm, ca = i16('ca'), caU = u16('ca'), cb = new Int8Array(S.cb.buffer), cc = S.cc, qa = u16('qa'), qb = S.qb, qc = u16('qc');
  let nSol = 0, nCard = 0, nQuad = 0, solidV = 0; for (const n of M.vn) solidV += n; for (const m of M.models) { nSol += (m.s?.[1] ?? 0) + (m.f?.[1] ?? 0); if (m.c) nCard += Math.ceil(m.c[1] / 32); if (m.q) nQuad += Math.ceil(m.q[1] / 32); }
  const total = nSol + nCard + nQuad, nv = solidV + (nCard + nQuad) * 128, V = new Uint32Array(W * Math.ceil(nv / W) * 4), T = new Uint8Array(W * Math.ceil((total * 64) / W) * 4), base = new Uint32Array(total), shapes = new Map<string, Shape[]>();
  let cl = 0, at = 0, tri = 0; const w8 = (v5: number): number => Math.round((v5 * 255) / 31);
  /** Solid clusters keep the order of the file, so one walk through the streams is enough. */
  const soup = (n: number, tris: number, step: number): [number, number] => {
    const first = cl; for (let k = 0; k < n; k++, cl++) {
      base[cl] = at; const nt = Math.min(64, tris - k * 64), o = cl * 256; for (let i = 0; i < nt; i++, tri++) { T[o + i * 4] = ix[tri * 3] - at; T[o + i * 4 + 1] = ix[tri * 3 + 1] - at; T[o + i * 4 + 2] = ix[tri * 3 + 2] - at; T[o + i * 4 + 3] = pm[tri]; }
      for (let e = at + M.vn[cl]; at < e; at++) { const a = at * 4, q = vaU[a + 3], code = vb[a + 2], u = code === 4 ? 4 : 1; V[a] = ((va[a] * step) & 0xffff) | ((va[a + 1] * step) << 16); V[a + 1] = ((va[a + 2] * step) & 0xffff) | (vb[a] << 16) | (vb[a + 1] << 24); V[a + 2] = ((vc[at * 2] * u) & 0xffff) | ((vc[at * 2 + 1] * u) << 16); V[a + 3] = w8(q & 31) | (w8((q >> 8) & 31) << 8) | (w8(vb[a + 3]) << 16) | (code === 1 ? 255 << 24 : 0); }
    } return [first, n]; };
  const quads = (o: number, i: number, mat: number): void => { const t = o + i * 8, v = i * 4; T[t] = v; T[t + 1] = v + 1; T[t + 2] = v + 2; T[t + 4] = v; T[t + 5] = v + 2; T[t + 6] = v + 3; T[t + 3] = T[t + 7] = mat; };
  const card = (first: number, n: number, mat: number, high: number, wind: number): [number, number] => {
    const c0 = cl; for (let k = 0; k < n; k += 32, cl++) { base[cl] = at; const m = Math.min(32, n - k); for (let i = 0; i < m; i++) {
      const c = (first + k + i) * 4, x = cb[c] / 127, y = cb[c + 1] / 127, z = cb[c + 2] / 127, w = cb[c + 3] / 127, hw = (caU[c + 3] & 255) * 10, hh = (caU[c + 3] >> 8) * 10, [px, py, cw, ch] = M.cells[cc[c]], ph = (Math.imul(c + 77, 2654435761) >>> 24) & 255;
      const Xx = (1 - 2 * (y * y + z * z)) * hw, Xy = 2 * (x * y + z * w) * hw, Xz = 2 * (x * z - y * w) * hw, Ux = 2 * (x * y - z * w) * hh, Uy = (1 - 2 * (x * x + z * z)) * hh, Uz = 2 * (y * z + x * w) * hh, sway = Math.round(Math.min(1, Math.max(0, (0.35 * Math.max(0, ca[c + 1])) / high + (0.65 * Math.max(0, ca[c + 1]) ** 2) / high ** 2)) * 255 * wind);
      for (let j = 0; j < 4; j++, at++) { const sx = j === 1 || j === 2 ? 1 : -1, sy = j > 1 ? 1 : -1, a = at * 4; V[a] = (Math.round(ca[c] + sx * Xx + sy * Ux) & 0xffff) | (Math.round(ca[c + 1] + sx * Xy + sy * Uy) << 16); V[a + 1] = (Math.round(ca[c + 2] + sx * Xz + sy * Uz) & 0xffff) | (cc[c + 2] << 16) | (cc[c + 3] << 24); V[a + 2] = ((px + (sx * 0.5 + 0.5) * cw) * 8) | (((py + (0.5 - sy * 0.5) * ch) * 16) << 16); V[a + 3] = cc[c + 1] | ((j > 1 ? 255 : 40) << 8) | (sway << 16) | (ph << 24); }
      quads(cl * 256, i, mat); } } return [c0, cl - c0]; };
  const cloud = (first: number, n: number, mat: number): [number, number] => {
    const c0 = cl; for (let k = 0; k < n; k += 32, cl++) { base[cl] = at; for (let i = 0; i < Math.min(32, n - k); i++) { for (let j = 0; j < 4; j++, at++) { const s = ((first + k + i) * 4 + j) * 4, q = s / 2, a = at * 4; V[a] = qa[s] | (qa[s + 1] << 16); V[a + 1] = qa[s + 2] | (qb[s] << 16) | (qb[s + 1] << 24); V[a + 2] = qc[q] | (qc[q + 1] << 16); V[a + 3] = qa[s + 3] | (qb[s + 3] << 16) | (qb[s + 2] << 24); } quads(cl * 256, i, mat); } } return [c0, cl - c0]; };
  const list: Shape[] = M.models.map((m) => ({ name: m.n, lod: m.l, solid: [0, 0], leaf: [0, 0], box: m.b, mode: m.mode ?? 0, cut: m.cut ?? 0 })), none: [number, number] = [0, 0], loose: [number, number][] = M.models.map((m) => { // the clusters of the file first, in its order; the leaf clusters of a model lie right behind its solid ones
    void m; return none; });
  M.models.forEach((m, i) => { if (m.s) list[i].solid = soup(m.s[1], m.s[2], m.p ?? 1); if (m.f) loose[i] = soup(m.f[1], m.f[2], m.p ?? 1); });
  M.models.forEach((m, i) => { const L = list[i]; L.leaf = m.c ? card(m.c[0], m.c[1], m.cm ?? 0, Math.max(500, m.b[4] * 1000), 1) : m.q ? cloud(m.q[0], m.q[1], m.cm ?? 0) : loose[i]; const g = shapes.get(m.n); if (g) g.push(L); else shapes.set(m.n, [L]); });
  // ── textures
  const data = (d: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>, w: number, f: THREE.PixelFormat, t: THREE.TextureDataType, internal: THREE.PixelFormatGPU): THREE.DataTexture => { const x = new THREE.DataTexture(d, w, d.byteLength / (w * (t === THREE.UnsignedByteType ? 4 : 16)), f, t); x.internalFormat = internal; x.needsUpdate = true; return x; };
  const pal = new Float32Array(256 * 2 * 4); M.pal.forEach((p, i) => { pal.set([p[0], p[1], p[2], p[3]], i * 8); pal.set([p[4], p[5], p[6], p[7]], i * 8 + 4); });
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy()), cv = new OffscreenCanvas(surf.width, surf.height), g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(surf, 0, 0); const px = new Uint8Array(g.getImageData(0, 0, surf.width, surf.height).data.buffer), tSurf = new THREE.DataArrayTexture(px, 512, 512, surf.height / 512);
  tSurf.format = THREE.RGBAFormat; tSurf.colorSpace = THREE.SRGBColorSpace; tSurf.wrapS = tSurf.wrapT = THREE.RepeatWrapping; tSurf.minFilter = THREE.LinearMipmapLinearFilter; tSurf.magFilter = THREE.LinearFilter; tSurf.generateMipmaps = true; tSurf.anisotropy = aniso; tSurf.needsUpdate = true; surf.close();
  const tLeaf = new THREE.Texture(leaf as unknown as HTMLImageElement); tLeaf.colorSpace = THREE.SRGBColorSpace; tLeaf.flipY = false; tLeaf.premultiplyAlpha = false; tLeaf.minFilter = THREE.LinearMipmapLinearFilter; tLeaf.magFilter = THREE.LinearFilter; tLeaf.generateMipmaps = true; tLeaf.needsUpdate = true;
  return { shapes, base, species: M.species, imp: M.imp.map((v) => new THREE.Vector4(v[0], v[1], v[2], 0)), tVert: data(V, W, THREE.RGBAIntegerFormat, THREE.UnsignedIntType, 'RGBA32UI'), tTri: data(T, W, THREE.RGBAIntegerFormat, THREE.UnsignedByteType, 'RGBA8UI'), tPal: data(pal, 2, THREE.RGBAFormat, THREE.FloatType, 'RGBA32F'), tSurf, tLeaf, bytes: V.byteLength + T.byteLength + pal.byteLength + px.byteLength * 1.333 + 2048 * 1024 * 4 * 1.333 };
}
