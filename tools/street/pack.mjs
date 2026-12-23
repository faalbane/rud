// Squeezes the raw streams of build.py into street.bin: a glb (EXT_meshopt_compression; the model table sits in the extras) that has been through gzip as well, which saves another quarter. node tools/street/pack.mjs [out dir]
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder } from 'meshoptimizer';

const out = process.argv[2] ?? new URL('../../public/assets/street', import.meta.url).pathname, raw = process.env.STREET_RAW ?? `${out}/raw`, meta = JSON.parse(readFileSync(`${raw}/meta.json`, 'utf8')); await MeshoptEncoder.ready;
const parts = [], bufferViews = []; let at = 0, plain = 0;
for (const [name, [count, stride]] of Object.entries(meta.streams)) {
  const src = new Uint8Array(readFileSync(`${raw}/${name}.bin`)), mode = name === 'ix' ? 'TRIANGLES' : 'ATTRIBUTES', enc = mode === 'TRIANGLES' ? MeshoptEncoder.encodeGltfBuffer(src, count, stride, mode) : MeshoptEncoder.encodeVertexBufferLevel(src, count, stride, 3, 1), pad = (4 - (enc.length % 4)) % 4; parts.push(Buffer.from(enc), Buffer.alloc(pad)); plain += src.length;
  bufferViews.push({ name, buffer: 1, byteLength: count * stride, byteStride: stride, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: at, byteLength: enc.length, byteStride: stride, count, mode } } }); console.log(name.padEnd(3), String(count).padStart(7), 'x', stride, (src.length / 1024).toFixed(0).padStart(6), 'KB ->', (enc.length / 1024).toFixed(0), 'KB'); at += enc.length + pad;
}
const { streams, ...extras } = meta, json = { asset: { version: '2.0', generator: 'tools/street' }, extensionsUsed: ['EXT_meshopt_compression'], extensionsRequired: ['EXT_meshopt_compression'], buffers: [{ byteLength: at }, { byteLength: bufferViews.reduce((s, v) => s + v.byteLength, 0), extensions: { EXT_meshopt_compression: { fallback: true } } }], bufferViews, extras };
let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]); const bin = Buffer.concat(parts), head = Buffer.alloc(20), mid = Buffer.alloc(8); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16); mid.writeUInt32LE(bin.length, 0); mid.write('BIN\0', 4);
const glb = Buffer.concat([head, text, mid, bin]), small = gzipSync(glb, { level: 9 }); writeFileSync(`${out}/street.bin`, small); if (!process.env.STREET_RAW) rmSync(raw, { recursive: true }); console.log('street.bin', (small.length / 1024).toFixed(0), 'KB, unzipped', (glb.length / 1024).toFixed(0), 'KB (json', (text.length / 1024).toFixed(0), 'KB), raw', (plain / 1024).toFixed(0), 'KB');
