/** The models of what flies up here as tools/earth/hardware.mjs packs them (own work, Blender): each once, already cut into the pieces it breaks into, so that the game only unpacks them. */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

type Span = readonly [number, number];
interface Entry { v: number; i: number; s: number; t: [number, number, number]; P: Span; N: Span; C: Span; S: Span; I: Span; cut?: Span }
/** P = place / 32767 of the box and number of the piece, N = normal, C = colour + corner shade, S = surface, cut = per piece its middle, its size in decimetres + a random number. */
export interface Model { v: number; s: number; t: [number, number, number]; P: Int16Array; N: Int16Array; C: Uint8Array; S: Uint8Array; I: Uint16Array; cut: Float32Array | null }

export class Kit {
  private constructor(private index: Record<string, Entry>, private data: Uint8Array) {}
  static async open(url: string): Promise<Kit> {
    const res = await fetch(url, { priority: 'low' } as RequestInit); if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`); const b = new Uint8Array(await res.arrayBuffer()), n = new DataView(b.buffer).getUint32(0, true); await MeshoptDecoder.ready;
    return new Kit(JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))), b.subarray(4 + n));
  }
  /** Unpacks one model: well under a millisecond. */
  model(name: string): Model {
    const e = this.index[name], raw = (s: Span): Uint8Array => this.data.subarray(s[0], s[0] + s[1]), open = (s: Span, count: number, size: number, mode: string, filter?: string): ArrayBuffer => { const t = new Uint8Array(count * size); MeshoptDecoder.decodeGltfBuffer(t, count, size, raw(s), mode, filter); return t.buffer; };
    return { v: e.v, s: e.s, t: e.t, P: new Int16Array(open(e.P, e.v, 8, 'ATTRIBUTES')), N: new Int16Array(open(e.N, e.v, 8, 'ATTRIBUTES', 'OCTAHEDRAL')), C: new Uint8Array(open(e.C, e.v, 4, 'ATTRIBUTES')), S: new Uint8Array(open(e.S, e.v, 4, 'ATTRIBUTES')), I: new Uint16Array(open(e.I, e.i, 2, 'TRIANGLES')), cut: e.cut ? new Float32Array(raw(e.cut).slice().buffer) : null };
  }
}

/** Models put together into one geometry, each turned around Z by `turn` after it has been moved by x, y, z. Can be fed over several frames. */
export class Weld {
  private pos: Float32Array; private nor: Int16Array; private col: Uint8Array; private surf: Uint8Array; private piece: Float32Array | null; private idx: Uint16Array | Uint32Array; private a = 0; private b = 0; private n = 0;
  constructor(v: number, i: number, cut: boolean) { this.pos = new Float32Array(v * 3); this.nor = new Int16Array(v * 4); this.col = new Uint8Array(v * 4); this.surf = new Uint8Array(v * 4); this.piece = cut ? new Float32Array(v * 4) : null; this.idx = v > 65535 ? new Uint32Array(i) : new Uint16Array(i); }
  add(m: Model, turn = 0, x = 0, y = 0, z = 0): this {
    const { pos, nor, idx, piece, a, b } = this, { P, N, I, s, cut } = m, c = Math.cos(turn), i_ = Math.sin(turn), tx = m.t[0] + x, ty = m.t[1] + y, tz = m.t[2] + z;
    for (let i = 0; i < m.v; i++) {
      const j = i * 4, o = (a + i) * 3, q = (a + i) * 4, px = P[j] * s + tx, py = P[j + 1] * s + ty; pos[o] = c * px - i_ * py; pos[o + 1] = i_ * px + c * py; pos[o + 2] = P[j + 2] * s + tz; nor[q] = c * N[j] - i_ * N[j + 1]; nor[q + 1] = i_ * N[j] + c * N[j + 1]; nor[q + 2] = N[j + 2];
      if (piece && cut) { const k = P[j + 3] * 4, cx = cut[k] + x, cy = cut[k + 1] + y; piece[q] = c * cx - i_ * cy; piece[q + 1] = i_ * cx + c * cy; piece[q + 2] = cut[k + 2] + z; const w = Math.floor(cut[k + 3]); piece[q + 3] = w + 0.01 + 0.98 * ((cut[k + 3] - w + this.n * 0.381966) % 1); }
    }
    this.col.set(m.C, a * 4); this.surf.set(m.S, a * 4); for (let i = 0; i < I.length; i++) idx[b + i] = I[i] + a; this.a += m.v; this.b += I.length; this.n++; return this;
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), put = (name: string, A: Float32Array | Int16Array | Uint8Array, size: number): void => { g.setAttribute(name, new THREE.BufferAttribute(A, size, !(A instanceof Float32Array))); }; put('position', this.pos, 3); put('normal', this.nor, 4); put('color', this.col, 4); put('aSurf', this.surf, 4); if (this.piece) put('aPiece', this.piece, 4); g.setIndex(new THREE.BufferAttribute(this.idx, 1)); g.computeBoundingSphere(); return g;
  }
}
export const single = (m: Model): THREE.BufferGeometry => new Weld(m.v, m.I.length, !!m.cut).add(m).done();

const RIM = ['k_hab', 'k_cargo', 'k_drive'] as const;
/** The Endurable: twelve modules in a ring, a hub (its docking port looks along +Z), four spokes; from close by also what is written on it. One step per part, `out` gets it at the last. */
export function ringShip(kit: Kit, lod: 0 | 1, out: (g: THREE.BufferGeometry) => void): (() => void)[] {
  let w: Weld; const m = new Map<string, Model>(), get = (k: string): Model => { let x = m.get(k); if (!x) m.set(k, x = kit.model(k)); return x; }, at = (i: number): number => i * Math.PI / 6 - Math.PI / 2;
  const open = (): void => { let v = 0, i = 0; const n = (k: string, times: number): void => { const x = get(k); v += x.v * times; i += x.I.length * times; }; for (const k of RIM) n(`${k}@${lod}`, 4); n(`k_hub@${lod}`, 1); n(`k_spoke@${lod}`, 4); if (!lod) { n('t_name', 4); for (let k = 0; k < 8; k++) n(`t_${k}`, 1); } w = new Weld(v, i, !!lod); };
  return [open, ...RIM.flatMap((k, r) => [0, 3, 6, 9].map((i) => () => { w.add(get(`${k}@${lod}`), at(r + i), 0, 36, 0); })), () => { w.add(get(`k_hub@${lod}`)); }, ...[0, 1, 2, 3].map((k) => () => { w.add(get(`k_spoke@${lod}`), k * Math.PI / 2, 18.7, 0, 0); }), () => {
    if (!lod) for (let i = 0; i < 4; i++) { w.add(get('t_name'), at(i * 3 + 2), 0, 38.1, 1.73); for (const k of [0, 1]) w.add(get(`t_${i * 2 + k}`), at(i * 3), k ? 4.6 : -4.6, 38.26, 4.30); } out(w.done());
  }];
}
