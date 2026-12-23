#!/usr/bin/env node
// node tools/ship/pack.mjs   $OUT/{body,nose,tank,engine}.bin -> public/assets/ship/{ship,wreck}.glb (quantised, EXT_meshopt_compression; read by src/render/ship/hull.ts).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MeshoptEncoder as E } from 'meshoptimizer';
await E.ready;
const root = resolve(dirname(new URL(import.meta.url).pathname), '../..'), src = process.env.OUT ?? `${root}/shots/.ship`, out = `${root}/public/assets/ship`; mkdirSync(out, { recursive: true });
for (const [file, keys] of Object.entries({ ship: ['body'], wreck: ['nose', 'tank', 'engine'] })) {
const ms = keys.map((key) => {
  const { v, i } = JSON.parse(readFileSync(`${src}/${key}.json`)), raw = readFileSync(`${src}/${key}.bin`), ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), F = new Float32Array(ab, 0, v * 8), B = new Uint8Array(ab, v * 32, v * 9), I = new Uint32Array(ab.slice(v * 41));
  if (I.length !== i) throw new Error(key + ' is cut short'); const [map, n] = E.reorderMesh(I, true, true); return { key, v, F, B, I, map, n };
});
const nv = ms.reduce((a, m) => a + m.n, 0), ni = ms.reduce((a, m) => a + m.I.length, 0), P = new Int16Array(nv * 4), N = new Float32Array(nv * 4), U = new Uint16Array(nv * 2), C = new Uint8Array(nv * 4), S = new Uint8Array(nv * 4), I = new Uint16Array(ni), HALF = 13;
const g = { asset: { version: '2.0', generator: 'rud tools/ship' }, extensionsUsed: ['KHR_mesh_quantization', 'EXT_meshopt_compression'], extensionsRequired: ['KHR_mesh_quantization', 'EXT_meshopt_compression'], scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [] };
let vo = 0, io = 0;
for (const m of ms) {
  if (m.n > 65535) throw new Error(m.key + ' has too many vertices');
  for (let i = 0; i < m.v; i++) { const j = m.map[i] + vo; if (m.map[i] === 0xffffffff) continue; for (let k = 0; k < 3; k++) { P[j * 4 + k] = Math.round((m.F[i * 8 + k] / HALF) * 32767); N[j * 4 + k] = m.F[i * 8 + 3 + k]; } P[j * 4 + 3] = m.B[i * 9 + 8]; for (let k = 0; k < 2; k++) U[j * 2 + k] = Math.round((m.F[i * 8 + 6 + k] / 2) * 65535); for (let k = 0; k < 4; k++) { C[j * 4 + k] = m.B[i * 9 + k]; S[j * 4 + k] = m.B[i * 9 + 4 + k]; } }
  I.set(m.I, io); const a = g.accessors.length, acc = (bufferView, byteOffset, componentType, count, type, x = {}) => g.accessors.push({ bufferView, byteOffset, componentType, count, type, ...x });
  acc(0, vo * 8, 5122, m.n, 'VEC4', { normalized: true }); acc(1, vo * 4, 5120, m.n, 'VEC3', { normalized: true }); acc(2, vo * 4, 5123, m.n, 'VEC2', { normalized: true }); acc(3, vo * 4, 5121, m.n, 'VEC4', { normalized: true }); acc(4, vo * 4, 5121, m.n, 'VEC4', { normalized: true }); acc(5, io * 2, 5123, m.I.length, 'SCALAR');
  g.meshes.push({ name: m.key, primitives: [{ attributes: { POSITION: a, NORMAL: a + 1, TEXCOORD_0: a + 2, COLOR_0: a + 3, _SURF: a + 4 }, indices: a + 5 }] }); g.scenes[0].nodes.push(g.nodes.length); g.nodes.push({ name: m.key, mesh: g.meshes.length - 1, scale: [HALF, HALF, HALF] }); vo += m.n; io += m.I.length; console.log(`${m.key.padEnd(8)} ${m.I.length / 3} triangles, ${m.n} vertices`);
}
const u8 = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength), parts = []; let off = 0, raw = 0;
const view = (data, count, stride, mode, filter) => { const enc = E.encodeGltfBuffer(data, count, stride, mode, 0); g.bufferViews.push({ buffer: 1, byteOffset: raw, byteLength: count * stride, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), target: mode === 'ATTRIBUTES' ? 34962 : 34963, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: off, byteLength: enc.length, byteStride: stride, count, mode, ...(filter && { filter }) } } }); const pad = (4 - (enc.length % 4)) % 4; parts.push(Buffer.from(enc), Buffer.alloc(pad)); off += enc.length + pad; raw += Math.ceil((count * stride) / 4) * 4; return enc.length; };
const sz = [view(u8(P), nv, 8, 'ATTRIBUTES'), view(E.encodeFilterOct(N, nv, 4, 8), nv, 4, 'ATTRIBUTES', 'OCTAHEDRAL'), view(u8(U), nv, 4, 'ATTRIBUTES'), view(C, nv, 4, 'ATTRIBUTES'), view(S, nv, 4, 'ATTRIBUTES'), view(u8(I), ni, 2, 'TRIANGLES')]; g.buffers = [{ byteLength: off }, { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } }];
let js = Buffer.from(JSON.stringify(g)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]); const bin = Buffer.concat(parts), head = Buffer.alloc(20), bh = Buffer.alloc(8); [0x46546c67, 2, 28 + js.length + bin.length, js.length, 0x4e4f534a].forEach((x, i) => head.writeUInt32LE(x, i * 4)); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
const glb = Buffer.concat([head, js, bh, bin]); writeFileSync(`${out}/${file}.glb`, glb); console.log(`${file}.glb ${(glb.length / 1024).toFixed(0)} KB (position/normal/uv/colour/surface/index ${sz.map((x) => (x / 1024).toFixed(0)).join('/')})`);
}
