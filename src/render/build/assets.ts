/** Brings the files of the buildings to the card: grey WebP pictures packed into texture arrays by a worker, quads into one float texture. Own work, CC0: made by tools/build/. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { signs } from './signs.ts';

export interface Model { first: number; count: number; cls: number; cut: boolean; }
export interface Bay { layer: number; first: number; count: number; w: number; h: number; room: number; span: number; blind: [number, number]; }
export interface Assets { quads: THREE.DataTexture; faceA: THREE.DataArrayTexture; faceB: THREE.DataArrayTexture; mats: THREE.DataArrayTexture; rooms: THREE.DataArrayTexture; signs: THREE.DataArrayTexture; models: Map<string, Model>; bays: Bay[]; bay: Map<string, number>; palette: Record<string, number[]>; bytes: number; }
export interface Sheet { name: string; /** Files and the channel each one fills; colour files fill three. */ files: { url: string; to: number; colour?: boolean }[]; w: number; h: number; cols: number; first: number; layers: number; scale: number; }

const at = (f: string): string => `${import.meta.env.BASE_URL}assets/build/${f}`;
const array = (data: Uint8Array | null, w: number, h: number, n: number, name: string, r: THREE.WebGLRenderer): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, w, h, n); t.name = name; t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(8, r.capabilities.getMaxAnisotropy()); return t; };

const gunzip = async (b: Response): Promise<ArrayBuffer> => new Response(b.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
/** One pack per array; the worker answers with the finished bytes. */
function unpack(sheets: Sheet[]): Promise<Map<string, Uint8Array>> {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./unpack.worker.ts', import.meta.url), { type: 'module' }), out = new Map<string, Uint8Array>(); w.onerror = (e) => no(new Error('unpack: ' + e.message)); // never ended: that takes the main thread half a second, idle it costs nothing
    w.onmessage = (e: MessageEvent<{ name: string; data?: Uint8Array; error?: string }>) => { if (e.data.error) { no(new Error(e.data.error)); return; } out.set(e.data.name, e.data.data!); if (out.size === sheets.length) { w.onmessage = w.onerror = null; ok(out); } }; w.postMessage(sheets);
  });
}
interface GlState { activeTexture(n: number): void; bindTexture(t: number, h: WebGLTexture): void; unbindTexture(): void; pixelStorei(k: number, v: number | boolean): void }
/** Lets the picture on screen go on between two uploads. */
const breath = (): Promise<void> => new Promise((ok) => (document.hidden ? setTimeout(ok, 0) : requestAnimationFrame(() => ok())));

export async function fetchAssets(r: THREE.WebGLRenderer, q: Quality): Promise<Assets> {
  const small = q.tier === 'low' ? 2 : 1, url = (f: string): string => new URL(at(f), location.href).href, A = 41, M = 24, bin = fetch(at('quads.bin')).then(gunzip);
  const sheets: Sheet[] = [
    { name: 'faceA', files: [['f_lum', 0], ['f_trim', 1], ['f_frame', 2], ['f_glass', 3]].map(([f, to]) => ({ url: url(f + '.webp'), to: to as number })), w: 256, h: 512, cols: 8, first: 0, layers: A, scale: small },
    { name: 'faceB', files: [['f_nx', 0], ['f_ny', 1], ['f_ao', 2], ['f_h', 3]].map(([f, to]) => ({ url: url(f + '.webp'), to: to as number })), w: 256, h: 512, cols: 8, first: 0, layers: A, scale: small },
    { name: 'mats', files: [['m_nx', 0], ['m_ny', 1], ['m_lum', 2], ['m_rough', 3]].map(([f, to]) => ({ url: url(f + '.webp'), to: to as number })), w: 512, h: 512, cols: 6, first: 0, layers: M, scale: small },
    { name: 'rooms', files: [{ url: url('r_day.webp'), to: 0, colour: true }, { url: url('r_lamp.webp'), to: 0, colour: true }], w: 256, h: 176, cols: 4, first: 0, layers: 16, scale: 1 },
  ];
  const [raw, data] = await Promise.all([bin, unpack(sheets)]), dv = new DataView(raw), hl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, hl))) as { n: number; index: Record<string, number[]>; cut: string[]; palette: Record<string, number[]> };
  // ── quads ──
  const n = head.n * 4, w = 1024, h = Math.ceil((n * 2) / w), px = new Float32Array(w * h * 4); let o = 4 + hl; const i16 = (): Int16Array => { const a = new Int16Array(raw, o, n); o += n * 2; return a; }, i8 = (): Int8Array => { const a = new Int8Array(raw, o, n); o += n; return a; }, u8 = (k: number): Uint8Array => { const a = new Uint8Array(raw, o, k); o += k; return a; };
  const P = [i16(), i16(), i16()], U = [i16(), i16()], N = [i8(), i8(), i8()], ao = u8(n), mat = u8(head.n), tint = u8(head.n), lum = u8(head.n), own = u8(head.n);
  for (let i = 0, p = 0; i < n; i++, p += 8) { const k = i >> 2; for (let c = 0; c < 3; c++) px[p + c] = P[c][i] / 600; px[p + 3] = N[0][i] + 127 + (N[1][i] + 127) * 256 + (N[2][i] + 127) * 65536; px[p + 4] = U[0][i] / 500; px[p + 5] = U[1][i] / 500; px[p + 6] = mat[k] | (tint[k] << 5) | (lum[k] << 11) | (own[k] << 18); px[p + 7] = ao[i] / 255; }
  const quads = new THREE.DataTexture(px, w, h, THREE.RGBAFormat, THREE.FloatType); quads.name = 'build quads'; quads.needsUpdate = true;
  const models = new Map<string, Model>(), bays: Bay[] = [], bay = new Map<string, number>(), cut = new Set(head.cut);
  for (const [name, [first, count, cls, ...x]] of Object.entries(head.index)) { if (name.startsWith('k:')) models.set(name.slice(2), { first, count, cls, cut: cut.has(name.slice(2)) }); else { bay.set(name, bays.length); bays.push({ layer: bays.length, first, count, w: x[0], h: x[1], room: x[2], span: x[3], blind: [x[4], x[5]] }); } }
  // ── pictures, a layer or two per frame ──
  const gl = r.getContext() as WebGL2RenderingContext, tex: Record<string, THREE.DataArrayTexture> = {}; let bytes = px.byteLength;
  for (const s of sheets) {
    const layers = s.name === 'rooms' ? 32 : s.layers, W = s.w / s.scale, H = s.h / s.scale, d = data.get(s.name)!, t = (tex[s.name] = array(d, W, H, layers, 'build ' + s.name, r)); if (s.name === 'rooms') t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; bytes += d.byteLength * 1.333;
    // three allocates; the layers follow by hand, a megabyte or two per frame, because three would build all the smaller sizes again after every one of them
    t.addLayerUpdate(0); t.needsUpdate = true; r.initTexture(t); const S = r.state as unknown as GlState, T = gl.TEXTURE_2D_ARRAY, h = (r.properties as unknown as { get(o: object): { __webglTexture: WebGLTexture } }).get(t).__webglTexture, size = W * H * 4, step = Math.max(1, Math.round(1.1e6 / size));
    for (let k = 1; k < layers; k += step) {
      await breath(); S.activeTexture(gl.TEXTURE0); S.bindTexture(T, h); S.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); S.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); S.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      for (let j = k; j < Math.min(layers, k + step); j++) gl.texSubImage3D(T, 0, 0, 0, j, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, d.subarray(j * size, (j + 1) * size)); if (k + step >= layers) gl.generateMipmap(T); S.unbindTexture();
    }
    (t.image as { data: Uint8Array | null }).data = null; data.delete(s.name); // the card has it now
  }
  const sg = await signs(r, breath); bytes += sg.image.width * sg.image.height * sg.image.depth * 5.33; r.initTexture(quads);
  return { quads, faceA: tex.faceA, faceB: tex.faceB, mats: tex.mats, rooms: tex.rooms, signs: sg, models, bays, bay, palette: head.palette, bytes };
}
