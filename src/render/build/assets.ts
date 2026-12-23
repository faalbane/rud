/** Brings the files of the buildings to the card: grey WebP pictures packed into texture arrays by a worker, quads into one float texture. Own work, CC0: made by tools/build/. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { type Patches, RUIN_ROWS } from './ruin.ts';
import { signs } from './signs.ts';

export interface Model { first: number; count: number; cls: number; cut: boolean; }
export interface Bay { layer: number; first: number; count: number; w: number; h: number; room: number; span: number; blind: [number, number]; }
export interface Assets { quads: THREE.DataTexture; /** Rows of it that are written while a building comes down. */ patches: Patches; faceA: THREE.DataArrayTexture; faceB: THREE.DataArrayTexture; mats: THREE.DataArrayTexture; rooms: THREE.DataArrayTexture; signs: THREE.DataArrayTexture; models: Map<string, Model>; bays: Bay[]; bay: Map<string, number>; palette: Record<string, number[]>; bytes: number; }
export interface Sheet { name: string; /** Files and the channel each one fills; colour files fill three. */ files: { url: string; to: number; colour?: boolean }[]; w: number; h: number; cols: number; first: number; layers: number; scale: number; }

const at = (f: string): string => `${import.meta.env.BASE_URL}assets/build/${f}`;
const array = (data: Uint8Array | null, w: number, h: number, n: number, name: string, r: THREE.WebGLRenderer): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, w, h, n); t.name = name; t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(8, r.capabilities.getMaxAnisotropy()); return t; };

const gunzip = async (b: Response): Promise<ArrayBuffer> => new Response(b.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
/** One pack per array; the worker answers with the finished bytes. */
function unpack(sheets: Sheet[]): Promise<Map<string, Uint8Array>> {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./unpack.worker.ts', import.meta.url), { type: 'module' }), out = new Map<string, Uint8Array>(); w.onerror = (e) => no(new Error('unpack: ' + e.message)); // never ended: that takes the main thread half a second, idle it costs nothing
    w.onmessage = (e: MessageEvent<{ name: string; data?: Uint8Array; error?: string }>) => { if (e.data.error) { no(new Error(e.data.error)); return; } out.set(e.data.name, e.data.data!); if (out.size === sheets.length) ok(out); }; w.postMessage(sheets);
  });
}
interface GlState { activeTexture(n: number): void; bindTexture(t: number, h: WebGLTexture): void; unbindTexture(): void; pixelStorei(k: number, v: number | boolean): void }
/** Lets the picture on screen go on between two uploads. */
const breath = (): Promise<void> => new Promise((ok) => (document.hidden ? setTimeout(ok, 0) : requestAnimationFrame(() => ok())));

export async function fetchAssets(r: THREE.WebGLRenderer, q: Quality): Promise<Assets> {
  const small = q.tier === 'low' ? 2 : 1, url = (f: string): string => new URL(at(f), location.href).href, A = 41, M = 24, bins = ['quads.bin', 'ruin.bin'].map((f) => fetch(at(f)).then(gunzip)); for (const b of bins) b.catch(() => {}); // what stands, and what is left of it
  const sheets: Sheet[] = [
    { name: 'faceA', files: [['f_lum', 0], ['f_trim', 1], ['f_frame', 2], ['f_glass', 3]].map(([f, to]) => ({ url: url(f + '.webp'), to: to as number })), w: 256, h: 512, cols: 8, first: 0, layers: A, scale: small },
    { name: 'faceB', files: [['f_nx', 0], ['f_ny', 1], ['f_ao', 2], ['f_h', 3]].map(([f, to]) => ({ url: url(f + '.webp'), to: to as number })), w: 256, h: 512, cols: 8, first: 0, layers: A, scale: small },
    { name: 'mats', files: [['m_nx', 0], ['m_ny', 1], ['m_lum', 2], ['m_rough', 3]].map(([f, to]) => ({ url: url(f + '.webp'), to: to as number })), w: 512, h: 512, cols: 6, first: 0, layers: M, scale: small },
    { name: 'rooms', files: [{ url: url('r_day.webp'), to: 0, colour: true }, { url: url('r_lamp.webp'), to: 0, colour: true }], w: 256, h: 176, cols: 4, first: 0, layers: 16, scale: 1 },
  ];
  const [raws, data] = await Promise.all([Promise.all(bins), unpack(sheets)]), lists = raws.map((raw) => { const hl = new DataView(raw).getUint32(0, true); return { raw, o: 4 + hl, head: JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, hl))) as { n: number; index: Record<string, number[]>; cut: string[]; palette: Record<string, number[]> } }; });
  // ── quads: two texels per corner, 1024 to a row; behind them the rows of the mounds ──
  const w = 1024, own_ = Math.ceil(lists.reduce((n, l) => n + l.head.n, 0) / 128), h = own_ + RUIN_ROWS, px = new Float32Array(w * h * 4), models = new Map<string, Model>(), bays: Bay[] = [], bay = new Map<string, number>(); let q0 = 0;
  for (const { raw, o: at0, head } of lists) {
    const n = head.n * 4; let o = at0; const i16 = (): Int16Array => { const a = new Int16Array(raw, o, n); o += n * 2; return a; }, i8 = (): Int8Array => { const a = new Int8Array(raw, o, n); o += n; return a; }, u8 = (k: number): Uint8Array => { const a = new Uint8Array(raw, o, k); o += k; return a; };
    const P = [i16(), i16(), i16()], U = [i16(), i16()], N = [i8(), i8(), i8()], ao = u8(n), mat = u8(head.n), tint = u8(head.n), lum = u8(head.n), own = u8(head.n), cut = new Set(head.cut);
    for (let i = 0, p = q0 * 32; i < n; i++, p += 8) { const k = i >> 2; for (let c = 0; c < 3; c++) px[p + c] = P[c][i] / 600; px[p + 3] = N[0][i] + 127 + (N[1][i] + 127) * 256 + (N[2][i] + 127) * 65536; px[p + 4] = U[0][i] / 500; px[p + 5] = U[1][i] / 500; px[p + 6] = mat[k] | (tint[k] << 5) | (lum[k] << 11) | (own[k] << 18); px[p + 7] = ao[i] / 255; }
    for (const [name, [first, count, cls, ...x]] of Object.entries(head.index)) { if (name.startsWith('k:')) models.set(name.slice(2), { first: q0 + first, count, cls, cut: cut.has(name.slice(2)) }); else { bay.set(name, bays.length); bays.push({ layer: bays.length, first: q0 + first, count, w: x[0], h: x[1], room: x[2], span: x[3], blind: [x[4], x[5]] }); } } q0 += head.n;
  }
  const quads = new THREE.DataTexture(px, w, h, THREE.RGBAFormat, THREE.FloatType); quads.name = 'build quads'; quads.needsUpdate = true;
  // ── pictures, a layer or two per frame ──
  const gl = r.getContext() as WebGL2RenderingContext, S = r.state as unknown as GlState, handle = (t: THREE.Texture): WebGLTexture => (r.properties as unknown as { get(o: object): { __webglTexture: WebGLTexture } }).get(t).__webglTexture, plain = (): void => { S.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); S.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); S.pixelStorei(gl.UNPACK_ALIGNMENT, 4); }, tex: Record<string, THREE.DataArrayTexture> = {}; let bytes = px.byteLength;
  for (const s of sheets) {
    const layers = s.name === 'rooms' ? 32 : s.layers, W = s.w / s.scale, H = s.h / s.scale, d = data.get(s.name)!, t = (tex[s.name] = array(d, W, H, layers, 'build ' + s.name, r)); if (s.name === 'rooms') t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; bytes += d.byteLength * 1.333;
    // three allocates; the layers follow by hand, a megabyte or two per frame, because three would build all the smaller sizes again after every one of them
    t.addLayerUpdate(0); t.needsUpdate = true; r.initTexture(t); const T = gl.TEXTURE_2D_ARRAY, h = handle(t), size = W * H * 4, step = Math.max(1, Math.round(1.1e6 / size));
    for (let k = 1; k < layers; k += step) {
      await breath(); S.activeTexture(gl.TEXTURE0); S.bindTexture(T, h); plain();
      for (let j = k; j < Math.min(layers, k + step); j++) gl.texSubImage3D(T, 0, 0, 0, j, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, d.subarray(j * size, (j + 1) * size)); if (k + step >= layers) gl.generateMipmap(T); S.unbindTexture();
    }
    (t.image as { data: Uint8Array | null }).data = null; // the card has it now
  }
  const sg = await signs(r, breath); bytes += sg.image.width * sg.image.height * sg.image.depth * 5.33; r.initTexture(quads);
  // how far every meshlet reaches: whoever lays one on its side has to know, and px need not stay for it
  let nBox = 0; for (const m of models.values()) nBox += m.count; const reach = new Float32Array(nBox * 6), where = new Map<number, number>(); nBox = 0;
  for (const m of models.values()) for (let k = 0; k < m.count; k++) { const first = m.first + k * m.cls, B = reach.subarray(nBox * 6, nBox * 6 + 6); where.set(first, nBox++); B.fill(1e9, 0, 3); B.fill(-1e9, 3); for (let i = first * 32, e = i + m.cls * 32; i < e; i += 8) { if (!px[i + 6] && !px[i] && !px[i + 1] && !px[i + 2]) continue; for (let c = 0; c < 3; c++) { B[c] = Math.min(B[c], px[i + c]); B[c + 3] = Math.max(B[c + 3], px[i + c]); } } }
  let mounds: Float32Array<ArrayBuffer> | null = null; const patches: Patches = { first: own_ * 128, box: (first) => { const k = where.get(first); return k === undefined ? null : reach.subarray(k * 6, k * 6 + 6); }, get data() { return (mounds ??= new Float32Array(RUIN_ROWS * w * 4)); }, send: (row, rows, d) => { S.activeTexture(gl.TEXTURE0); S.bindTexture(gl.TEXTURE_2D, handle(quads)); plain(); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, own_ + row, w, rows, gl.RGBA, gl.FLOAT, d); S.unbindTexture(); } };
  return { quads, patches, faceA: tex.faceA, faceB: tex.faceB, mats: tex.mats, rooms: tex.rooms, signs: sg, models, bays, bay, palette: lists[0].head.palette, bytes };
}
