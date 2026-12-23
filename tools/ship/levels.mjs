#!/usr/bin/env node
// node tools/ship/levels.mjs : what the ship is drawn with from further away and in its shadows, made of what pack.mjs has written. Safe to run twice.
// wreck.glb gets shorter lists of triangles over the same corners, for its three pieces and for the whole ship of ship.glb (nobody needs those before the launch, so ship.glb stays as small as it is).
// Every list comes with the largest distance, in metres, between it and the finest one; see `pick` in src/render/ship/hull.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MeshoptDecoder as D, MeshoptEncoder as E, MeshoptSimplifier as S } from 'meshoptimizer';
await Promise.all([D.ready, E.ready, S.ready]);
const dir = resolve(dirname(new URL(import.meta.url).pathname), '../../public/assets/ship'), HALF = 13, STEPS = [0.025, 0.08], FLAGS = ['ErrorAbsolute', 'Prune', 'Permissive'];
const WIDE = [['P', 8], ['N', 4], ['U', 4], ['C', 4], ['S', 4]];
/** Meshes of a file as they lie there: bytes per corner, and the finest list. */
function open(file) {
  const buf = readFileSync(`${dir}/${file}`), n = buf.readUInt32LE(12), g = JSON.parse(buf.subarray(20, 20 + n).toString()), bin = 28 + n, view = g.bufferViews.map((b) => { const e = b.extensions.EXT_meshopt_compression, t = new Uint8Array(e.count * e.byteStride); D.decodeGltfBuffer(t, e.count, e.byteStride, new Uint8Array(buf.buffer, buf.byteOffset + bin + e.byteOffset, e.byteLength), e.mode, e.filter); return t; });
  return g.meshes.map(({ name, primitives: [p] }) => { const A = p.attributes, m = { name }; [A.POSITION, A.NORMAL, A.TEXCOORD_0, A.COLOR_0, A._SURF].forEach((k, i) => { const a = g.accessors[k], [key, w] = WIDE[i]; m.v = a.count; m[key] = view[a.bufferView].slice(a.byteOffset, a.byteOffset + a.count * w); }); const i = g.accessors[p.indices]; m.I = Uint32Array.from(new Uint16Array(view[i.bufferView].buffer, i.byteOffset, i.count)); return m; });
}
/** The same shape in fewer triangles over the same corners. What moves by itself (fins, engines) is done by itself, so that nothing is ever sewn to something else. */
function coarser(m, list, err) {
  const P = new Int16Array(m.P.buffer), N = new Int8Array(m.N.buffer), U = new Uint16Array(m.U.buffer), X = new Float32Array(m.v * 3), A = new Float32Array(m.v * 13), parts = new Map(); for (let i = 0; i < m.v; i++) for (let d = 0; d < 3; d++) X[i * 3 + d] = (P[i * 4 + d] / 32767) * HALF;
  for (let i = 0; i < m.v; i++) { const c = i * 4; A.set([N[c] / 127, N[c + 1] / 127, N[c + 2] / 127, U[i * 2] / 65535, U[i * 2 + 1] / 65535, ...[...m.C.subarray(c, c + 4), ...m.S.subarray(c, c + 4)].map((x) => x / 255)], i * 13); }
  const at = (d) => X.filter((_, i) => i % 3 === d), size = Math.max(...[0, 1, 2].map((d) => { const l = at(d); return l.reduce((a, x) => Math.max(a, x), -99) - l.reduce((a, x) => Math.min(a, x), 99); })), W = [0.1, 0.1, 0.1, 8, 8, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 1, 0.1].map((x) => x / size); // metres that a step from 0 to 1 weighs as much as: light, place in the picture, colour, what it is made of
  for (let t = 0; t < list.length; t += 3) { const k = P[list[t] * 4 + 3]; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(list[t], list[t + 1], list[t + 2]); }
  return Uint32Array.from([...parts.values()].flatMap((l) => [...S.simplifyWithAttributes(Uint32Array.from(l), X, 3, A, 13, W, null, 3, err, FLAGS)[0]]));
}
/** Triangles in an order the card likes; the numbers of the corners stay. */
const sorted = (list) => { const l = list.slice(), [map] = E.reorderMesh(l, true, true), back = []; map.forEach((x, k) => { if (x !== 0xffffffff) back[x] = k; }); return l.map((x) => back[x]); };
const levels = (m) => { let from = m.I; return STEPS.map((err) => { from = coarser(m, from, err); return [sorted(from), err]; }); };

function write(file, meshes, extra) {
  const g = { asset: { version: '2.0', generator: 'rud tools/ship' }, extensionsUsed: ['KHR_mesh_quantization', 'EXT_meshopt_compression'], extensionsRequired: ['KHR_mesh_quantization', 'EXT_meshopt_compression'], scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [] }, acc = (x) => g.accessors.push(x) - 1, all = [], more = []; let vo = 0, io = 0, lo = 0;
  const lists = (l) => l.map(([list, err]) => { const a = acc({ bufferView: 6, byteOffset: lo * 2, componentType: 5123, count: list.length, type: 'SCALAR' }); more.push(list); lo += list.length; return [a, err]; });
  for (const m of meshes) {
    const at = [[5122, 'VEC4', 8], [5120, 'VEC3', 4], [5123, 'VEC2', 4], [5121, 'VEC4', 4], [5121, 'VEC4', 4]].map(([componentType, type, w], bufferView) => acc({ bufferView, byteOffset: vo * w, componentType, count: m.v, type, normalized: true })), indices = acc({ bufferView: 5, byteOffset: io * 2, componentType: 5123, count: m.I.length, type: 'SCALAR' });
    g.meshes.push({ name: m.name, primitives: [{ attributes: { POSITION: at[0], NORMAL: at[1], TEXCOORD_0: at[2], COLOR_0: at[3], _SURF: at[4] }, indices, extras: { levels: lists(m.levels) } }] }); g.scenes[0].nodes.push(g.nodes.length); g.nodes.push({ name: m.name, mesh: g.meshes.length - 1, scale: [HALF, HALF, HALF] }); all.push(m.I); vo += m.v; io += m.I.length;
  }
  if (extra) g.extras = { ship: lists(extra) };
  const join = (key, w) => { const t = new Uint8Array(vo * w); let o = 0; for (const m of meshes) { t.set(m[key], o); o += m[key].length; } return t; }, N = join('N', 4), F = new Float32Array(vo * 4), of = new Int8Array(N.buffer), u16 = (l) => new Uint8Array(Uint16Array.from(l.flatMap((x) => [...x])).buffer), parts = []; let off = 0, raw = 0;
  for (let i = 0; i < vo; i++) { const [x, y, z] = [of[i * 4], of[i * 4 + 1], of[i * 4 + 2]], l = Math.hypot(x, y, z) || 1; F.set([x / l, y / l, z / l], i * 4); }
  const view = (data, count, stride, mode, filter) => { if (!count) return 0; const enc = E.encodeGltfBuffer(data, count, stride, mode, 0); g.bufferViews.push({ buffer: 1, byteOffset: raw, byteLength: count * stride, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), target: mode === 'ATTRIBUTES' ? 34962 : 34963, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: off, byteLength: enc.length, byteStride: stride, count, mode, ...(filter && { filter }) } } }); const pad = (4 - (enc.length % 4)) % 4; parts.push(Buffer.from(enc), Buffer.alloc(pad)); off += enc.length + pad; raw += Math.ceil((count * stride) / 4) * 4; return enc.length; };
  const sz = [view(join('P', 8), vo, 8, 'ATTRIBUTES'), view(E.encodeFilterOct(F, vo, 4, 8), vo, 4, 'ATTRIBUTES', 'OCTAHEDRAL'), view(join('U', 4), vo, 4, 'ATTRIBUTES'), view(join('C', 4), vo, 4, 'ATTRIBUTES'), view(join('S', 4), vo, 4, 'ATTRIBUTES'), view(u16(all), io, 2, 'TRIANGLES'), view(u16(more), lo, 2, 'TRIANGLES')]; g.buffers = [{ byteLength: off }, { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  let js = Buffer.from(JSON.stringify(g)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]); const bin = Buffer.concat(parts), head = Buffer.alloc(20), bh = Buffer.alloc(8); [0x46546c67, 2, 28 + js.length + bin.length, js.length, 0x4e4f534a].forEach((x, i) => head.writeUInt32LE(x, i * 4)); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  writeFileSync(`${dir}/${file}`, Buffer.concat([head, js, bh, bin])); console.log(`${file.padEnd(12)} ${((28 + js.length + bin.length) / 1024).toFixed(0)} KB (position/normal/uv/colour/surface/index/levels ${sz.map((x) => (x / 1024).toFixed(0)).join('/')})\n${[...meshes.map((m) => `  ${m.name}: ${m.v} corners, triangles ${[m.I, ...m.levels.map((l) => l[0])].map((l) => l.length / 3).join(' ')}`), ...(extra ? [`  whole ship: ${extra.map((l) => l[0].length / 3).join(' ')}`] : [])].join('\n')}`);
}
const wreck = open('wreck.glb'); for (const m of wreck) m.levels = levels(m); write('wreck.glb', wreck, levels(open('ship.glb')[0]));
