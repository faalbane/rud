#!/usr/bin/env node
// node tools/cars/more.mjs [--look] : two more levels of detail for public/assets/cars/cars.glb, made of what is in it, so nobody needs Blender for them.
//   near, middle, (new) a street away, far, (new) a dot in the traffic. Run it once on what pack.mjs has written (three levels); a file that has five already is taken back to its three first.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MeshoptDecoder as D, MeshoptEncoder as E, MeshoptSimplifier as S } from 'meshoptimizer';
await Promise.all([D.ready, E.ready, S.ready]);
const file = resolve(dirname(new URL(import.meta.url).pathname), '../../public/assets/cars/cars.glb'), buf = readFileSync(file), n = buf.readUInt32LE(12), g = JSON.parse(buf.subarray(20, 20 + n).toString()), bin = 28 + n;
const [pos, nor, uv, info, idx] = g.bufferViews.map((b) => { const v = b.extensions.EXT_meshopt_compression, t = new Uint8Array(v.count * v.byteStride); D.decodeGltfBuffer(t, v.count, v.byteStride, new Uint8Array(buf.buffer, buf.byteOffset + bin + v.byteOffset, v.byteLength), v.mode); return t; });
const P = new Int16Array(pos.buffer), N = new Int16Array(nor.buffer), U = new Int16Array(uv.buffer), F = info, I = new Uint16Array(idx.buffer), { cars, span, mats } = g.extras, K = span / 32767;
if (cars[0].lods.length === 5) for (const c of cars) c.lods = [c.lods[0], c.lods[1], c.lods[3]];
const oP = [], oN = [], oU = [], oF = [], oI = [];
const octa = (x, y) => { let z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const t = x; x = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(t)) * (y >= 0 ? 1 : -1); } const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }, q = (x) => Math.max(-32767, Math.min(32767, Math.round(x))), pack = (v) => { const s = Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]) || 1; let x = v[0] / s, y = v[1] / s; if (v[2] < 0) { const t = x; x = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(t)) * (y >= 0 ? 1 : -1); } return [q(x * 511) * 64, q(y * 511) * 64]; };
/** A piece as it is in the file, as floats. */
const open = (p) => { const [, vo, vn, io, inn] = p, A = { n: vn, P: new Float32Array(vn * 3), N: new Float32Array(vn * 3), U: new Float32Array(vn * 2), I: Uint32Array.from(I.subarray(io, io + inn)), vo }; for (let i = 0; i < vn; i++) { const s = vo + i; for (let k = 0; k < 3; k++) A.P[i * 3 + k] = P[s * 4 + k] * K; A.N.set(octa(N[s * 2] / 32704, N[s * 2 + 1] / 32704), i * 3); A.U[i * 2] = U[s * 2] / 32767; A.U[i * 2 + 1] = U[s * 2 + 1] / 32767; } return A; };
/** Normals of a coarser mesh: corners in one place with one normal lean towards the faces that are left. */
function settle(r, P, N) {
  const out = N.slice(), group = new Map(), of = new Map(); for (const i of r) if (!of.has(i)) { const k = [0, 1, 2].map((d) => `${Math.round(P[i * 3 + d] * 5e3)},${Math.round(N[i * 3 + d] * 20)}`).join(); let g = group.get(k); if (!g) group.set(k, g = [0, 0, 0]); of.set(i, g); }
  for (let t = 0; t < r.length; t += 3) { const [a, b, c] = [r[t] * 3, r[t + 1] * 3, r[t + 2] * 3], u = [0, 1, 2].map((d) => P[b + d] - P[a + d]), v = [0, 1, 2].map((d) => P[c + d] - P[a + d]), f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const g of new Set([of.get(r[t]), of.get(r[t + 1]), of.get(r[t + 2])])) for (let d = 0; d < 3; d++) g[d] += f[d]; }
  for (const [i, g] of of) { const l = Math.hypot(...g) || 1, c = (g[0] * N[i * 3] + g[1] * N[i * 3 + 1] + g[2] * N[i * 3 + 2]) / l, w = Math.min(1, Math.max(0, (.99 - c) / .12)); if (c < -.2) continue; const m = [0, 1, 2].map((d) => N[i * 3 + d] * (1 - w) + g[d] / l * w), s = Math.hypot(...m) || 1; for (let d = 0; d < 3; d++) out[i * 3 + d] = m[d] / s; }
  return out;
}
const copies = (p) => (p[0] === 'half' ? 2 : p[5] ? p[5].length : 1), sum = (l) => Math.round(l.reduce((s, p) => s + p[4] / 3 * copies(p), 0));
/** Writes a piece with these triangles; returns its line in the table. A triangle is of one material: where corners of two were joined, the one that has more of them. */
function put(p, A, r, N2, one) {
  const from = [], stuff = [], known = new Map(), I2 = new Uint32Array(r.length), of = (i) => F[(A.vo + i) * 4]; for (let i = 0; i < r.length; i += 3) { const [x, y, z] = [of(r[i]), of(r[i + 1]), of(r[i + 2])], m = y === z ? y : x; for (let k = 0; k < 3; k++) { const v = r[i + k], key = v * 256 + m; let j = known.get(key); if (j === undefined) { known.set(key, j = from.length); from.push(v); stuff.push(m); } I2[i + k] = j; } }
  const [remap, nn] = E.reorderMesh(I2, true, true), at = new Int32Array(nn), vo = oP.length / 4, io = oI.length; remap.forEach((x, i) => { if (x !== 0xffffffff) at[x] = i; });
  for (let i = 0; i < nn; i++) { const s = from[at[i]], t = A.vo + s; oP.push(P[t * 4], P[t * 4 + 1], P[t * 4 + 2], P[t * 4 + 3]); if (N2) oN.push(...pack([N2[s * 3], N2[s * 3 + 1], N2[s * 3 + 2]])); else oN.push(N[t * 2], N[t * 2 + 1]); oU.push(U[t * 2], U[t * 2 + 1]); oF.push(stuff[at[i]], one && F[t * 4 + 1] > 3 ? LOOSE(F[t * 4 + 1]) : F[t * 4 + 1], F[t * 4 + 2], F[t * 4 + 3]); }
  for (const x of I2) oI.push(x); return [p[0], vo, nn, io, I2.length, ...(p[5] ? [p[5]] : [])];
}
const keep = (p) => { const A = open(p), vo = oP.length / 4, io = oI.length; for (let i = 0; i < p[2]; i++) { const t = p[1] + i; oP.push(P[t * 4], P[t * 4 + 1], P[t * 4 + 2], P[t * 4 + 3]); oN.push(N[t * 2], N[t * 2 + 1]); oU.push(U[t * 2], U[t * 2 + 1]); oF.push(F[t * 4], F[t * 4 + 1], F[t * 4 + 2], F[t * 4 + 3]); } for (const x of A.I) oI.push(x); return [p[0], vo, p[2], io, p[4], ...(p[5] ? [p[5]] : [])]; };
/** Parts that can hang open or be gone; all others are one. */
const LOOSE = (p) => (p > 3 && p < 10 || p === 14 || p === 15 ? p : 10);
/** What the eye tells apart from across the street: paint from trim, dark from bright, red from white. */
const LOOKS = mats.map((m) => { const [r, g, b] = m[1], l = 0.3 * r + 0.6 * g + 0.1 * b; return (m[5] === 1 || m[5] === 8 ? 100 : 0) + (l < 0.09 ? (r > 4 * g + 0.1 ? 1 : 0) : l < 0.4 ? 2 : 3) * 10 + (m[0] === 'PAINT' ? 1 : m[5] === 8 ? 2 : 0); });
const NAME = mats.map((m) => m[0]), INNER = new Set(['UNDER', 'DISC', 'SEAT', 'DASH', 'SCREEN', 'AIRBAG', 'REDP', 'MOTOR', 'STEEL', 'IRON', 'TAG', 'ALU', 'LENS', 'GAP']);
/** For a car a street away: nothing that is inside or below it, and as few seams as possible. */
function skin(A) {
  const at = new Map(), to = new Uint32Array(A.n), r = []; for (let i = 0; i < A.n; i++) { const t = (A.vo + i) * 4, k = [F[t], LOOSE(F[t + 1]), ...[0, 1, 2].map((d) => Math.round(A.P[i * 3 + d] * 400)), ...[0, 1, 2].map((d) => Math.round(A.N[i * 3 + d] * 6)), Math.round(A.U[i * 2] * 60), Math.round(A.U[i * 2 + 1] * 60)].join(); let j = at.get(k); if (j === undefined) at.set(k, j = i); to[i] = j; }
  for (let i = 0; i < A.I.length; i += 3) { const [x, y, z] = [to[A.I[i]], to[A.I[i + 1]], to[A.I[i + 2]]]; if (x === y || y === z || x === z || INNER.has(NAME[F[(A.vo + x) * 4]])) continue; r.push(x, y, z); } return Uint32Array.from(r);
}
/** The pieces of a level with `goal` triangles in all, every piece in proportion. `steps`: allowed error in metres and how much the look of the surface counts against it. */
function coarser(pieces, goal, steps, floor, bare) {
  const open_ = pieces.map((p) => { const A = open(p); return [p, A, bare ? skin(A) : A.I]; }), all = open_.reduce((s, [p, , r]) => s + (bare && p[0] === 'wheel' ? 0 : r.length / 3 * copies(p)), 0), out = []; if (bare) steps = [...steps, [.10, .01]];
  for (const [p, A, r0] of open_) {
    const k = copies(p), share = bare && p[0] === 'wheel' ? (k > 4 ? 44 : 60) : Math.max(floor, Math.round((goal * (r0.length / 3 * k) / all) / k)), W = [.5, .5, .5, .35, .6, .6, .5, .5, .5, .5], X = new Float32Array(A.n * 10);
    for (let i = 0; i < A.n; i++) { const m = mats[F[(A.vo + i) * 4]]; X.set([A.N[i * 3], A.N[i * 3 + 1], A.N[i * 3 + 2], F[(A.vo + i) * 4 + 2] / 255, A.U[i * 2], A.U[i * 2 + 1], ...m[1].map((x) => Math.sqrt(x)), m[3]], i * 10); } // the colour counts: black trim may melt into black glass, but not into the paint
    const lock = new Uint8Array(A.n), first = new Map(); if (bare) for (let i = 0; i < A.n; i++) { const w = [0, 1, 2].map((d) => Math.round(A.P[i * 3 + d] * 2000)).join(), m = LOOSE(F[(A.vo + i) * 4 + 1]) * 1000 + LOOKS[F[(A.vo + i) * 4]], f = first.get(w); if (f === undefined) first.set(w, i); else if (LOOSE(F[(A.vo + f) * 4 + 1]) * 1000 + LOOKS[F[(A.vo + f) * 4]] !== m) lock[i] = lock[f] = 2; } // 2: this line stays: where a part ends that may come off, and where the eye sees one
    let r = r0; for (const [err, w] of steps) { if (r.length / 3 <= share * 1.05) break; r = S.simplifyWithAttributes(r, A.P, 3, X, 10, W.map((x, i) => (i > 5 ? x * Math.sqrt(w) : x * w)), lock, share * 3, err, ['Prune', 'ErrorAbsolute', 'Permissive'])[0]; }
    if (r.length) out.push(put(p, A, r, settle(r, A.P, A.N), bare));
  }
  return out;
}
const log = [];
for (const c of cars) {
  const [a, b, f] = c.lods, street = coarser(b, 800, [[.012, .3], [.025, .12], [.04, .05], [.06, .02]], 24, true), dot = coarser(f, 110, [[.06, .1], [.15, .03], [.3, .005], [.6, 0]], 24);
  c.lods = [a.map(keep), b.map(keep), street, f.map(keep), dot]; log.push([c.name.padEnd(12), ...c.lods.map((l) => String(sum(l)).padStart(6))].join(' '));
}
const u8 = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength), parts = [], views = []; let off = 0;
const view = (data, count, stride, mode) => { const enc = E.encodeGltfBuffer(data, count, stride, mode, 0); views.push({ buffer: 0, byteOffset: off, byteLength: enc.length, byteStride: stride, count, mode }); const pad = (4 - enc.length % 4) % 4; parts.push(Buffer.from(enc), Buffer.alloc(pad)); off += enc.length + pad; return enc.length; }, vn = oP.length / 4;
const sizes = [view(u8(Int16Array.from(oP)), vn, 8, 'ATTRIBUTES'), view(u8(Int16Array.from(oN)), vn, 4, 'ATTRIBUTES'), view(u8(Int16Array.from(oU)), vn, 4, 'ATTRIBUTES'), view(u8(Uint8Array.from(oF)), vn, 4, 'ATTRIBUTES'), view(u8(Uint16Array.from(oI)), oI.length, 2, 'TRIANGLES')];
g.bufferViews = views.map((v) => ({ buffer: 0, byteOffset: v.byteOffset, byteLength: v.byteLength, extensions: { EXT_meshopt_compression: v } })); g.buffers = [{ byteLength: off }];
let js = Buffer.from(JSON.stringify(g)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 32)]); const body = Buffer.concat(parts), head = Buffer.alloc(20), bh = Buffer.alloc(8); [0x46546c67, 2, 28 + js.length + body.length, js.length, 0x4e4f534a].forEach((x, i) => head.writeUInt32LE(x, i * 4)); bh.writeUInt32LE(body.length, 0); bh.writeUInt32LE(0x004e4942, 4);
const glb = Buffer.concat([head, js, bh, body]); if (!process.argv.includes('--look')) writeFileSync(file, glb); console.log(log.join('\n')); console.log(`cars.glb ${(buf.length / 1024).toFixed(0)} -> ${(glb.length / 1024).toFixed(0)} KB, ${vn} vertices, ${oI.length / 3} triangles; ${sizes.map((x) => (x / 1024).toFixed(0)).join(' / ')} KB`);
