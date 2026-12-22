#!/usr/bin/env node
// Packs shots/.models-build/*.bin into public/assets/models/<pack>.glb: simplify -> reorder -> quantise -> EXT_meshopt_compression.
// One shared buffer view per attribute; every mesh is one indexed primitive named after its key ("sedan@0").
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder as E, MeshoptSimplifier as S } from 'meshoptimizer';
await Promise.all([E.ready, S.ready]);
const root = resolve(dirname(new URL(import.meta.url).pathname), '../..'), src = `${root}/shots/.models-build`, out = `${root}/public/assets/models`;
mkdirSync(out, { recursive: true });
const packs = {};
for (const f of readdirSync(src).filter((f) => f.endsWith('.json')).sort()) {
  const j = JSON.parse(readFileSync(`${src}/${f}`)), raw = readFileSync(`${src}/${f.replace(/json$/, 'bin')}`), ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), v = j.v;
  let o = 0; const take = (T, n) => { const a = new T(ab, o, n); o += a.byteLength; return a; };
  const m = { ...j, P: take(Float32Array, v * 3), N: take(Float32Array, v * 3), C: take(Uint8Array, v * 4), S: take(Uint8Array, v * 4), I: take(Uint32Array, j.i), K: take(Uint8Array, v) };
  const t0 = m.I.length / 3;
  // 13 attributes: normal, colour+AO, surface. Weights tuned so material borders survive but coplanar slivers vanish.
  const A = new Float32Array(v * 11), W = [.25, .25, .25, 1, 1, 1, .35, 1.2, .25, .4, 3];
  for (let i = 0; i < v; i++) { for (let k = 0; k < 3; k++) { A[i * 11 + k] = m.N[i * 3 + k]; A[i * 11 + 3 + k] = Math.sqrt(m.C[i * 4 + k] / 255); } A[i * 11 + 6] = m.C[i * 4 + 3] / 255; for (let k = 0; k < 4; k++) A[i * 11 + 7 + k] = m.S[i * 4 + k] / 255; }
  if (m.budget && t0 > m.budget) { // locked triangles (wheels) are set aside, everything else is collapsed down to the budget
    const keep = [], rest = []; for (let i = 0; i < m.I.length; i += 3) (m.K[m.I[i]] ? keep : rest).push(m.I[i], m.I[i + 1], m.I[i + 2]);
    let lock = null;
    if (m.lockglass) { // window and lamp outlines may not move: they are what reads at a distance
      const key = (i) => `${m.P[i * 3].toFixed(3)},${m.P[i * 3 + 1].toFixed(3)},${m.P[i * 3 + 2].toFixed(3)}`, set = new Set(); lock = new Uint8Array(v);
      const trucks = m.lockglass === 'all', paint = new Set(); if (trucks) for (let i = 0; i < v; i++) if (m.S[i * 4] > 127) paint.add(key(i));
      for (let i = 0; i < v; i++) if (m.S[i * 4 + 3] > 25 || (trucks && ((m.S[i * 4 + 1] < 17 && m.S[i * 4] < 128 && m.S[i * 4 + 2] < 128) || (m.S[i * 4] < 128 && paint.has(key(i)))))) set.add(key(i));
      for (let i = 0; i < v; i++) lock[i] = +set.has(key(i));
    }
    let r = new Uint32Array(rest); const goal = m.budget * 3 - keep.length;
    for (const [err, w] of [[.006, 1], [.015, 1], [.03, .8], [.05, .6], [.08, .4]]) { if (r.length <= goal * 1.06) break; r = S.simplifyWithAttributes(r, m.P, 3, A, 11, W.map((x) => x * w), lock, goal, err, ['Prune'])[0]; }
    m.I = new Uint32Array([...r, ...keep]);
  } else if (!m.budget) {
    m.I = S.simplifyWithAttributes(m.I, m.P, 3, A, 11, W, null, 0, m.fine ? .0002 : .0012, [])[0];
    for (const [err, w] of m.cap ? [[.004, .5], [.006, .3], [.008, .15]] : []) if (m.I.length / 3 > m.cap * 1.03) m.I = S.simplifyWithAttributes(m.I, m.P, 3, A, 11, W.map((x) => x * w), null, m.cap * 3, err, ['Prune'])[0];
  }
  const [remap, n] = E.reorderMesh(m.I, true, true), g = (a, k, T) => { const b = new T(n * k); for (let i = 0; i < v; i++) if (remap[i] !== 0xffffffff) for (let q = 0; q < k; q++) b[remap[i] * k + q] = a[i * k + q]; return b; };
  m.P = g(m.P, 3, Float32Array); m.N = g(m.N, 3, Float32Array); m.C = g(m.C, 4, Uint8Array); m.S = g(m.S, 4, Uint8Array); m.n = n; m.t0 = t0; (packs[m.pack] ??= []).push(m);
}
const only = process.argv.slice(2); let total = 0;
for (const [name, ms] of Object.entries(packs)) {
  if (only.length && !only.includes(name)) continue;
  const nv = ms.reduce((a, m) => a + m.n, 0), ni = ms.reduce((a, m) => a + m.I.length, 0);
  const P = new Int16Array(nv * 4), N4 = new Float32Array(nv * 4), C = new Uint8Array(nv * 4), SF = new Uint8Array(nv * 4), I = new Uint16Array(ni);
  const g = { asset: { version: '2.0', generator: 'rud tools/models' }, extensionsUsed: ['KHR_mesh_quantization', 'EXT_meshopt_compression'], extensionsRequired: ['KHR_mesh_quantization', 'EXT_meshopt_compression'], scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [] };
  let vo = 0, io = 0;
  for (const m of ms) {
    if (m.n > 65535) throw new Error(m.key + ' too many vertices');
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < m.n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], m.P[i]); hi[i % 3] = Math.max(hi[i % 3], m.P[i]); }
    const c = lo.map((x, k) => (x + hi[k]) / 2), s = Math.max(...lo.map((x, k) => (hi[k] - x) / 2), 1e-6), bits = m.fine ? 32767 : 8191, sc = s * 32767 / bits;
    for (let i = 0; i < m.n; i++) { for (let k = 0; k < 3; k++) { P[(vo + i) * 4 + k] = Math.round((m.P[i * 3 + k] - c[k]) / s * bits); N4[(vo + i) * 4 + k] = m.N[i * 3 + k]; } }
    C.set(m.C, vo * 4); SF.set(m.S, vo * 4); I.set(m.I, io);
    const a = g.accessors.length, acc = (bufferView, byteOffset, componentType, count, type, x = {}) => g.accessors.push({ bufferView, ...(byteOffset && { byteOffset }), componentType, count, type, ...x });
    const q = (x, k) => Math.round((x - c[k]) / s * bits);
    acc(0, vo * 8, 5122, m.n, 'VEC3', { normalized: true, min: lo.map(q), max: hi.map(q) }); acc(1, vo * 8, 5122, m.n, 'VEC3', { normalized: true });
    acc(2, vo * 4, 5121, m.n, 'VEC4', { normalized: true }); acc(3, vo * 4, 5121, m.n, 'VEC4', { normalized: true }); acc(4, io * 2, 5123, m.I.length, 'SCALAR');
    g.meshes.push({ name: m.key, primitives: [{ attributes: { POSITION: a, NORMAL: a + 1, COLOR_0: a + 2, _SURF: a + 3 }, indices: a + 4 }], ...(m.meta && { extras: m.meta }) });
    g.scenes[0].nodes.push(g.nodes.length); g.nodes.push({ name: m.key, mesh: g.meshes.length - 1, translation: c.map((x) => +x.toFixed(5)), scale: [sc, sc, sc].map((x) => +x.toPrecision(8)) });
    vo += m.n; io += m.I.length;
  }
  const u8 = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength), parts = []; let off = 0, raw = 0;
  const view = (data, count, stride, mode, filter) => { const enc = E.encodeGltfBuffer(data, count, stride, mode, 0); g.bufferViews.push({ buffer: 1, byteOffset: raw, byteLength: count * stride, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), target: mode === 'ATTRIBUTES' ? 34962 : 34963, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: off, byteLength: enc.length, byteStride: stride, count, mode, ...(filter && { filter }) } } }); const pad = (4 - enc.length % 4) % 4; parts.push(Buffer.from(enc), Buffer.alloc(pad)); off += enc.length + pad; raw += count * stride + (4 - count * stride % 4) % 4; return enc.length; };
  const sz = [view(u8(P), nv, 8, 'ATTRIBUTES'), view(E.encodeFilterOct(N4, nv, 8, name === 'rocket' ? 11 : 9), nv, 8, 'ATTRIBUTES', 'OCTAHEDRAL'), view(C, nv, 4, 'ATTRIBUTES'), view(SF, nv, 4, 'ATTRIBUTES'), view(u8(I), ni, 2, 'TRIANGLES')];
  g.buffers = [{ byteLength: off }, { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  let js = Buffer.from(JSON.stringify(g)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 32)]); const bin = Buffer.concat(parts);
  const head = Buffer.alloc(20); [0x46546c67, 2, 28 + js.length + bin.length, js.length, 0x4e4f534a].forEach((x, i) => head.writeUInt32LE(x, i * 4)); const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  const glb = Buffer.concat([head, js, bh, bin]); writeFileSync(`${out}/${name}.glb`, glb); total += glb.length;
  for (const m of ms) console.log(`  ${m.key.padEnd(26)} ${String(m.t0).padStart(6)} -> ${String(m.I.length / 3).padStart(6)} tris ${String(m.n).padStart(6)} verts`);
  console.log(`${name}.glb ${(glb.length / 1024).toFixed(0)} KB (gzip ${(gzipSync(glb).length / 1024).toFixed(0)}), ${ms.length} meshes, ${nv} verts, ${ni / 3} tris; pos/nrm/col/surf/idx/json KB: ${[...sz, js.length].map((x) => (x / 1024).toFixed(0)).join('/')}`);
}
console.log(`total ${(total / 1024).toFixed(0)} KB`);
