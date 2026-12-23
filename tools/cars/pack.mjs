#!/usr/bin/env node
// node tools/cars/pack.mjs raw_dir : simplify to three levels of detail -> reorder -> quantise -> meshopt -> public/assets/cars/cars.glb
// Halves are stored once and mirrored in the game, wheels once per car. `extras` holds the table of pieces.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { MeshoptEncoder as E, MeshoptSimplifier as S } from 'meshoptimizer';
await Promise.all([E.ready, S.ready]);
const root = resolve(dirname(new URL(import.meta.url).pathname), '../..'), src = resolve(process.argv[2]), out = `${root}/public/assets/cars`; mkdirSync(out, { recursive: true });
const NEAR = .85; // share of the triangles export.py asks for: what fits into two megabytes
const SPAN = 10, cars = [], V = [], I = []; let vo = 0, io = 0; const log = [];
const MATS = JSON.parse(readFileSync(`${src}/../mats.json`)), BENDS = new Set([1, 8]); // painted sheet and pictures
const W = [.5, .5, .5, .35, .6, .6, .4]; // normal, occlusion, uv, distance to the frame
/** Normals for a simplified mesh: a corner that leans away from the faces that are left keeps the memory of a fold that is gone, and draws a crease across a flat roof. There the faces are right. */
function settle(r, P, N) {
  const out = N.slice(), group = new Map(), of = new Map(); // corners in one place with one normal belong together, whatever their part or material
  for (const i of r) if (!of.has(i)) { const k = [0, 1, 2].map((d) => `${Math.round(P[i * 3 + d] * 5e3)},${Math.round(N[i * 3 + d] * 50)}`).join(); let g = group.get(k); if (!g) group.set(k, g = [0, 0, 0]); of.set(i, g); }
  for (let t = 0; t < r.length; t += 3) { const [a, b, c] = [r[t] * 3, r[t + 1] * 3, r[t + 2] * 3], u = [0, 1, 2].map((d) => P[b + d] - P[a + d]), v = [0, 1, 2].map((d) => P[c + d] - P[a + d]), f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const g of new Set([of.get(r[t]), of.get(r[t + 1]), of.get(r[t + 2])])) for (let d = 0; d < 3; d++) g[d] += f[d]; }
  for (const [i, g] of of) { const l = Math.hypot(...g) || 1, c = (g[0] * N[i * 3] + g[1] * N[i * 3 + 1] + g[2] * N[i * 3 + 2]) / l, w = Math.min(1, Math.max(0, (.98 - c) / .10)); if (c < -.2) continue; const m = [0, 1, 2].map((d) => N[i * 3 + d] * (1 - w) + g[d] / l * w), s = Math.hypot(...m) || 1; for (let d = 0; d < 3; d++) out[i * 3 + d] = m[d] / s; }
  return out;
}
for (const f of readdirSync(src).filter((f) => f.endsWith('.json')).sort()) {
  const j = JSON.parse(readFileSync(`${src}/${f}`)), byHand = j.chunks.some((c) => c.full), raw = readFileSync(`${src}/${j.name}.bin`), ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), lods = [[], [], []], sums = [0, 0, 0];
  for (const c of j.chunks) {
    const F = (k) => new Float32Array(ab, c.o[k][0], c.o[k][1]), B = (k) => new Uint8Array(ab, c.o[k][0], c.o[k][1]), P = F('P'), N = F('N'), U = F('U'), e = F('e'), a = F('a'), m = B('m'), p = B('p'), idx0 = new Uint32Array(ab, c.o.I[0], c.o.I[1]), n = c.n;
    // positions are stored in steps of 0.6 mm: number plates (kind 12) stand two millimetres proud of their frames, or the frame shows through
    for (let i = 0; i < n; i++) if (MATS[m[i]][5] === 12) for (let k = 0; k < 3; k++) P[i * 3 + k] += N[i * 3 + k] * .002;
    const A = new Float32Array(n * 7); for (let i = 0; i < n; i++) { A.set([N[i * 3], N[i * 3 + 1], N[i * 3 + 2], a[i], U[i * 2], U[i * 2 + 1], Math.min(e[i], .15) * 4], i * 7); }
    const dent = new Uint8Array(n), best = new Map(), GRID = c.kind === 'wheel' ? 0 : j.info.L > 6.5 ? .5 : .3; // flat sheet metal keeps a point here and there, or a dent has nothing to bend
    if (GRID) for (let i = 0; i < n; i++) if (BENDS.has(MATS[m[i]][5])) { const g = [0, 1, 2].map((k) => Math.floor(P[i * 3 + k] / GRID)), d = g.reduce((s, x, k) => s + ((x + .5) * GRID - P[i * 3 + k]) ** 2, 0), key = g.join(), b = best.get(key); if (!b || d < b[0]) best.set(key, [d, i]); }
    for (const [, i] of best.values()) dent[i] = 1;
    const sign = /taxi|police/.test(j.name) ? p.map((x) => +(x === 13)) : null; // what says TAXI or POLICE from afar
    if (c.full) { // the far level has no arches: its wheels (parts below 4) stand a finger's breadth proud of the body, or nobody would see them
      let out = 0, top = 0, side = 0; for (let i = 0; i < n; i++) if (p[i] < 4) { out = Math.max(out, P[i * 3]); top = Math.max(top, P[i * 3 + 1]); }
      for (let i = 0; i < n; i++) if (p[i] > 3 && P[i * 3 + 1] > top * .15 && P[i * 3 + 1] < top * 1.1) side = Math.max(side, P[i * 3]);
      for (let i = 0; i < n; i++) if (p[i] < 4) P[i * 3] += Math.max(0, side + .012 - out);
    }
    let idx = idx0;
    for (let l = 0; l < 3; l++) {
      const goal = Math.round(c.budget[l] * (l ? 1 : NEAR)); if (!goal || (l === 2 && byHand && !c.full)) continue; let r = l === 0 ? idx0 : idx;
      // the middle level stops at 6 cm, whatever it costs: beyond that roofs sag and door lines wander
      if (!c.full) for (const [err, w] of l === 0 ? [[.0006, 1], [.0015, .8], [.004, .5], [.01, .3], [.03, .12]] : l === 1 ? [[.004, .5], [.01, .3], [.025, .2], [.06, .1]] : [[.01, .3], [.04, .1], [.2, .02]]) { if (r.length / 3 <= goal * 1.05) break; r = S.simplifyWithAttributes(r, P, 3, A, 7, W.map((x) => x * w), l < 2 && j.info.L > 6.5 || !l ? dent : l === 1 && sign ? sign : null, goal * 3, err, ['Prune', 'ErrorAbsolute'])[0]; }
      idx = r; const N2 = l && !c.full ? settle(r, P, N) : N, I2 = r.slice(), [remap, nn] = E.reorderMesh(I2, true, true), at = new Map(); for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) at.set(remap[i], i);
      for (let i = 0; i < nn; i++) { const s = at.get(i); V.push([P[s * 3], P[s * 3 + 1], P[s * 3 + 2], e[s], N2[s * 3], N2[s * 3 + 1], N2[s * 3 + 2], U[s * 2], U[s * 2 + 1], m[s], p[s], a[s]]); }
      for (const x of I2) I.push(x); if (nn > 65535) throw new Error(j.name + ': too many vertices');
      const copies = c.kind === 'half' ? 2 : c.at ? c.at.length : 1; sums[l] += I2.length / 3 * copies; lods[l].push([c.kind, vo, nn, io, I2.length, ...(c.at ? [c.at] : [])]); vo += nn; io += I2.length;
    }
  }
  cars.push({ name: j.name, info: j.info, lods }); log.push(`${j.name.padEnd(12)} ${sums.join(' / ')} triangles`);
}
const u8 = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength), q = (x) => Math.max(-32767, Math.min(32767, Math.round(x)));
const pos = new Int16Array(vo * 4), nor = new Int16Array(vo * 2), uv = new Int16Array(vo * 2), info = new Uint8Array(vo * 4), idx = new Uint16Array(I);
V.forEach((v, i) => {
  for (let k = 0; k < 3; k++) pos[i * 4 + k] = q(v[k] / SPAN * 16383) * 2; pos[i * 4 + 3] = q(Math.min(1, v[3]) * 255) * 128; const s = Math.abs(v[4]) + Math.abs(v[5]) + Math.abs(v[6]) || 1; let x = v[4] / s, y = v[5] / s; if (v[6] < 0) { const t = x; x = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(t)) * (y >= 0 ? 1 : -1); }
  nor[i * 2] = q(x * 511) * 64; nor[i * 2 + 1] = q(y * 511) * 64; uv[i * 2] = q(v[7] * 8191) * 4; uv[i * 2 + 1] = q(v[8] * 8191) * 4; info.set([v[9], v[10], Math.round(Math.round(v[11] * 31) * 255 / 31), 0], i * 4);
});
const parts = [], views = []; let off = 0;
const view = (data, count, stride, mode) => { const enc = E.encodeGltfBuffer(data, count, stride, mode, 0); views.push({ buffer: 0, byteOffset: off, byteLength: enc.length, byteStride: stride, count, mode }); const pad = (4 - enc.length % 4) % 4; parts.push(Buffer.from(enc), Buffer.alloc(pad)); off += enc.length + pad; return enc.length; };
const sizes = [view(u8(pos), vo, 8, 'ATTRIBUTES'), view(u8(nor), vo, 4, 'ATTRIBUTES'), view(u8(uv), vo, 4, 'ATTRIBUTES'), view(u8(info), vo, 4, 'ATTRIBUTES'), view(u8(idx), io, 2, 'TRIANGLES')];
const g = { asset: { version: '2.0', generator: 'rud tools/cars' }, extensionsUsed: ['EXT_meshopt_compression'], extensionsRequired: ['EXT_meshopt_compression'], buffers: [{ byteLength: off }], bufferViews: views.map((v) => ({ buffer: 0, byteOffset: v.byteOffset, byteLength: v.byteLength, extensions: { EXT_meshopt_compression: v } })), extras: { span: SPAN, mats: MATS, cars } };
let js = Buffer.from(JSON.stringify(g)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 32)]); const bin = Buffer.concat(parts), head = Buffer.alloc(20), bh = Buffer.alloc(8);
[0x46546c67, 2, 28 + js.length + bin.length, js.length, 0x4e4f534a].forEach((x, i) => head.writeUInt32LE(x, i * 4)); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4); const glb = Buffer.concat([head, js, bh, bin]); writeFileSync(`${out}/cars.glb`, glb);
console.log(log.join('\n')); console.log(`cars.glb ${(glb.length / 1024).toFixed(0)} KB, ${vo} vertices, ${io / 3} triangles; position/normal/uv/info/index/table KB: ${[...sizes, js.length].map((x) => (x / 1024).toFixed(0)).join(' / ')}`);
