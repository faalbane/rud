#!/usr/bin/env node
// Packs what flies in orbit into public/assets/space3/hardware.bin: the models of public/assets/models/space.glb and orbit.glb (own work, Blender), already cut into the
// pieces they break into, and the lettering of The Endurable as triangles. All of this used to happen in the player's browser and took a second and a half of it.
// Run from the repository: node tools/earth/hardware.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { MeshoptDecoder as D, MeshoptEncoder as E } from 'meshoptimizer';
import { ShapeGeometry, ShapePath } from 'three';
await Promise.all([D.ready, E.ready]);

function glb(name) {
  const b = readFileSync(`public/assets/models/${name}.glb`), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n)), bin = 28 + n, out = new Map();
  const views = g.bufferViews.map((v) => { const e = v.extensions.EXT_meshopt_compression, t = new Uint8Array(e.count * e.byteStride); D.decodeGltfBuffer(t, e.count, e.byteStride, new Uint8Array(b.subarray(bin + e.byteOffset, bin + e.byteOffset + e.byteLength)), e.mode, e.filter); return t; });
  for (const node of g.nodes) {
    const p = g.meshes[node.mesh].primitives[0], A = p.attributes, part = (i, T, size) => { const a = g.accessors[i], o = a.byteOffset ?? 0; return new T(views[a.bufferView].slice(o, o + a.count * size).buffer); };
    out.set(node.name, { P: part(A.POSITION, Int16Array, 8), N: part(A.NORMAL, Int16Array, 8), C: part(A.COLOR_0, Uint8Array, 4), S: part(A._SURF, Uint8Array, 4), I: part(p.indices, Uint16Array, 2), s: node.scale[0] / 32767, t: node.translation });
  } return out;
}
/** Vertices take from all four streams in the order `src`. */
const pick = (m, src, I) => { const take = (A, T) => { const B = new T(src.length * 4); src.forEach((a, i) => { for (let k = 0; k < 4; k++) B[i * 4 + k] = A[a * 4 + k]; }); return B; }; return { ...m, P: take(m.P, Int16Array), N: take(m.N, Int16Array), C: take(m.C, Uint8Array), S: take(m.S, Uint8Array), I }; };
/** Taken apart where the model was put together, big parts in chunks of `cell` metres. Every vertex belongs to one piece (P.w); cut = per piece its middle, its size in decimetres + a random number. */
function dismantle(m, cell) {
  const nv = m.P.length / 4, nt = m.I.length / 3, I = m.I, X = new Float32Array(nv * 3), up = new Int32Array(nv), first = new Map(), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) X[i * 3 + k] = m.P[i * 4 + k] * m.s + m.t[k]; const key = [0, 1, 2].map((k) => Math.round(X[i * 3 + k] * 100)).join(), f = first.get(key); if (f === undefined) first.set(key, i); up[i] = f ?? i; }
  for (let t = 0; t < nt; t++) { const a = find(I[t * 3]); up[find(I[t * 3 + 1])] = a; up[find(I[t * 3 + 2])] = find(a); }
  const box = new Map(); for (let i = 0; i < nv; i++) { const r = find(i); let b = box.get(r); if (!b) box.set(r, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], X[i * 3 + k]); b[k + 3] = Math.max(b[k + 3], X[i * 3 + k]); } }
  const names = new Map(), of = new Uint32Array(nt), sum = [];
  for (let t = 0; t < nt; t++) {
    const r = find(I[t * 3]), b = box.get(r), big = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) > cell * 1.7, c = [0, 1, 2].map((k) => (X[I[t * 3] * 3 + k] + X[I[t * 3 + 1] * 3 + k] + X[I[t * 3 + 2] * 3 + k]) / 3), key = big ? `${r},${c.map((x) => Math.floor(x / cell))}` : r;
    let n = names.get(key); if (n === undefined) { n = sum.length; names.set(key, n); sum.push([0, 0, 0, 0, 1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); } of[t] = n; const s = sum[n]; s[0]++; for (let k = 0; k < 3; k++) { s[1 + k] += c[k]; s[4 + k] = Math.min(s[4 + k], c[k]); s[7 + k] = Math.max(s[7 + k], c[k]); }
  }
  const own = new Map(), src = [], who = [], out = new Uint32Array(nt * 3); for (let i = 0; i < nt * 3; i++) { const n = of[(i / 3) | 0], key = I[i] * sum.length + n; let j = own.get(key); if (j === undefined) { j = src.length; own.set(key, j); src.push(I[i]); who.push(n); } out[i] = j; }
  const o = pick(m, src, out); who.forEach((n, i) => { o.P[i * 4 + 3] = n; }); o.cut = new Float32Array(sum.flatMap((s, n) => [s[1] / s[0], s[2] / s[0], s[3] / s[0], Math.floor(Math.hypot(s[7] - s[4], s[8] - s[5], s[9] - s[6]) * 10) + ((n * 0.618034) % 1) * 0.98 + 0.01])); return o;
}

/** Outlines out of a .woff with TrueType curves (Barlow Condensed, SIL Open Font License 1.1): just enough of the format for a line of capitals. */
function font(file) {
  const b = readFileSync(file), T = {}; for (let i = 0; i < b.readUInt16BE(12); i++) { const o = 44 + i * 20, at = b.readUInt32BE(o + 4), z = b.readUInt32BE(o + 8), raw = b.subarray(at, at + z); T[b.toString('latin1', o, o + 4)] = z < b.readUInt32BE(o + 12) ? inflateSync(raw) : raw; }
  const { head, cmap, loca, glyf, hmtx, hhea } = T, em = head.readUInt16BE(18), long = head.readInt16BE(50), wide = hhea.readUInt16BE(34); let sub = 0; for (let i = 0; i < cmap.readUInt16BE(2); i++) { const o = cmap.readUInt32BE(8 + i * 8); if (cmap.readUInt16BE(o) === 4) sub = o; }
  const n2 = cmap.readUInt16BE(sub + 6), gid = (c) => { for (let i = 0; i < n2; i += 2) { const end = cmap.readUInt16BE(sub + 14 + i); if (c > end) continue; const s = sub + 16 + n2 + i, start = cmap.readUInt16BE(s), delta = cmap.readUInt16BE(s + n2), r = cmap.readUInt16BE(s + 2 * n2); if (c < start) return 0; return r ? (cmap.readUInt16BE(s + 2 * n2 + r + (c - start) * 2) + delta) & 65535 : (c + delta) & 65535; } return 0; };
  const place = (i) => long ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2;
  const outline = (g, dx, dy) => {
    const at = place(g); if (place(g + 1) === at) return []; const n = glyf.readInt16BE(at); let p = at + 10;
    if (n < 0) { const all = []; for (let more = true; more;) { const fl = glyf.readUInt16BE(p), sub_ = glyf.readUInt16BE(p + 2), w = fl & 1, ax = w ? glyf.readInt16BE(p + 4) : glyf.readInt8(p + 4), ay = w ? glyf.readInt16BE(p + 6) : glyf.readInt8(p + 5); p += (w ? 8 : 6) + (fl & 8 ? 2 : fl & 64 ? 4 : fl & 128 ? 8 : 0); all.push(...outline(sub_, dx + ax, dy + ay)); more = !!(fl & 32); } return all; }
    const ends = []; for (let i = 0; i < n; i++, p += 2) ends.push(glyf.readUInt16BE(p)); p += 2 + glyf.readUInt16BE(p); const N = ends[n - 1] + 1, F = []; while (F.length < N) { const f = glyf[p++]; F.push(f); if (f & 8) for (let r = glyf[p++]; r > 0; r--) F.push(f); }
    const axis = (short, same) => { let v = 0; return F.map((f) => { if (f & short) v += f & same ? glyf[p++] : -glyf[p++]; else if (!(f & same)) { v += glyf.readInt16BE(p); p += 2; } return v; }); }, x = axis(2, 16), y = axis(4, 32);
    return ends.map((e, i) => { const from = i ? ends[i - 1] + 1 : 0; return Array.from({ length: e - from + 1 }, (_, k) => ({ x: x[from + k] + dx, y: y[from + k] + dy, on: F[from + k] & 1 })); });
  };
  return { em, adv: (g) => hmtx.readUInt16BE(Math.min(g, wide - 1) * 4), gid, outline };
}
/** One line of text, its middle at 0, facing +Z, `w` metres wide, in a grey of 0..255. */
function lettering(f, text, w, ink) {
  const path = new ShapePath(); let pen = 0;
  for (const ch of text) {
    const g = f.gid(ch.codePointAt(0)); for (const c of f.outline(g, pen, 0)) {
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), first = c.findIndex((q) => q.on), pts = [...c.slice(first), ...c.slice(0, first + 1)]; path.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) { if (pts[i].on) path.lineTo(pts[i].x, pts[i].y); else { const next = pts[i + 1], to = next.on ? next : mid(pts[i], next); path.quadraticCurveTo(pts[i].x, pts[i].y, to.x, to.y); if (next.on) i++; } }
    } pen += f.adv(g);
  }
  const g = new ShapeGeometry(path.toShapes(false), 2), X = g.attributes.position, n = X.count, s = w / pen, cap = f.em * 0.7, r = w / 2 / 32767, P = new Int16Array(n * 4), N = new Int16Array(n * 4), C = new Uint8Array(n * 4), S = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { P[i * 4] = Math.round((X.getX(i) - pen / 2) * s / r); P[i * 4 + 1] = Math.round((X.getY(i) - cap / 2) * s / r); N[i * 4 + 2] = 32767; C.set([ink, ink, ink, 255], i * 4); S.set([0, 150, 0, 0], i * 4); }
  return { P, N, C, S, I: Uint32Array.from(g.index.array), s: r, t: [0, 0, 0] };
}

// How coarse a thing breaks, metres (how fast its pieces fly: STYLE in src/render/space3/hardware.ts)
const CELL = { s_truss: 5.5, s_station: 5, s_toolbag: 1.6, s_cubesat: 1.6, s_roadster: 2.4 }, all = new Map([...glb('space'), ...glb('orbit')]), list = [];
for (const [name, m] of all) { if (/^s_/.test(name)) list.push([name, dismantle(m, CELL[name] ?? 3)]); else if (/^k_.*@1$/.test(name) && !/latch/.test(name)) list.push([name, dismantle(m, 9)]); else if (/^k_.*@0$/.test(name) && !/latch/.test(name)) list.push([name, m]); }
const f = font('node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff'), SIGNS = ['GIFT SHOP', 'CRYO (FULL)', 'NO SMOKING, NO AIR', 'LOST PROPERTY', 'ESCAPE POD (STAFF)', 'QUIET CARRIAGE', 'GYM', 'EXIT: DO NOT'];
list.push(['t_name', lettering(f, 'THE ENDURABLE', 6.2, 225)]); SIGNS.forEach((t, i) => list.push([`t_${i}`, lettering(f, t, Math.min(4.3, t.length * 0.42), 14)]));

const parts = [], index = {}; let at = 0; const put = (u) => { parts.push(u); const o = at; at += u.length; return [o, u.length]; }, u8 = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
for (const [name, raw] of list) {
  const I = Uint32Array.from(raw.I), [remap, n] = E.reorderMesh(I, true, true), back = new Array(n); remap.forEach((to, from) => { if (to !== 0xffffffff) back[to] = from; }); if (n > 65535) throw new Error(`${name}: too many vertices`); const m = pick(raw, back, Uint16Array.from(I)), N4 = Float32Array.from(m.N, (x) => x / 32767);
  index[name] = { v: n, i: I.length, s: m.s, t: m.t, P: put(E.encodeGltfBuffer(u8(m.P), n, 8, 'ATTRIBUTES', 0)), N: put(E.encodeGltfBuffer(u8(E.encodeFilterOct(N4, n, 8, 9)), n, 8, 'ATTRIBUTES', 0)), C: put(E.encodeGltfBuffer(m.C, n, 4, 'ATTRIBUTES', 0)), S: put(E.encodeGltfBuffer(m.S, n, 4, 'ATTRIBUTES', 0)), I: put(E.encodeGltfBuffer(u8(m.I), I.length, 2, 'TRIANGLES', 0)), ...(raw.cut && { cut: put(u8(raw.cut)) }) };
  console.log(name.padEnd(12), String(raw.P.length / 4).padStart(6), 'vertices', String(I.length / 3).padStart(6), 'triangles', String(raw.cut ? raw.cut.length / 4 : 0).padStart(5), 'pieces');
}
const js = Buffer.from(JSON.stringify(index)), head = Buffer.alloc(4); head.writeUInt32LE(js.length); const file = Buffer.concat([head, js, ...parts]); writeFileSync('public/assets/space3/hardware.bin', file); console.log(`hardware.bin ${file.length} bytes, ${js.length} of them index`);
