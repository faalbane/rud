import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bitrateFor, candidates, choose, levelsFor } from '../src/clip/codecs.ts';
import { AacEncoder } from '../src/clip/aac.ts';

const HD = { w: 1280, h: 720, fps: 30 }, TALL = { w: 1080, h: 1920, fps: 30 };
test('levels fit the picture', () => {
  assert.equal(levelsFor(HD, 10e6)[0], 31); assert.equal(levelsFor(TALL, 12e6)[0], 40); assert.equal(levelsFor({ w: 1920, h: 1080, fps: 60 }, 12e6)[0], 42); assert.equal(levelsFor({ ...HD, fps: 60 }, 12e6)[0], 32);
});
test('H.264 High first, WebM only at the end', () => {
  const c = candidates(HD); assert.equal(c[0].config.codec, 'avc1.64001f'); assert.equal(candidates(TALL)[0].config.codec, 'avc1.640028'); assert.deepEqual(c.slice(-2).map((p) => p.codec + p.container), ['vp9webm', 'vp8webm']);
  assert.ok(c.slice(0, -2).every((p) => p.codec === 'avc' && p.container === 'mp4' && /^avc1\.[0-9a-f]{6}$/.test(p.config.codec))); assert.throws(() => candidates({ ...HD, w: 1281 }), RangeError);
});
test('bitrate stays in the range X keeps', () => { assert.equal(bitrateFor(HD), 10e6); assert.equal(bitrateFor(TALL), 12e6); assert.ok(bitrateFor({ w: 640, h: 360, fps: 30 }) >= 4e6); });
test('falls through encoders that refuse or crash', async () => {
  const pick = (f: (codec: string) => boolean) => choose(candidates(HD), async (p) => { if (p.config.codec.startsWith('avc1.64')) throw new Error('driver'); return f(p.config.codec); });
  assert.equal((await pick(() => true))?.config.codec, 'avc1.4d001f'); assert.equal((await pick((c) => c.startsWith('avc1.42')))?.config.codec, 'avc1.42e01f'); assert.equal((await pick((c) => c === 'vp8'))?.container, 'webm'); assert.equal(await pick(() => false), null);
});
test('an encoder that keeps the pictures is asked once per profile, not once per level', async () => {
  const asked: string[] = [], p = await choose(candidates(TALL), async (c) => { asked.push(c.config.codec); return /^avc1\.(64|4d)/.test(c.config.codec) ? 'stuck' : true; });
  assert.deepEqual(asked, ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']); assert.equal(p?.config.codec, 'avc1.42e028');
});
test('AAC frames obey the format', () => {
  const n = 48000, L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i++) { L[i] = i === 24000 ? 1 : 0.9 * Math.sin(i * 0.05) * Math.sin(i / 9000); R[i] = i > 30000 ? (((i * 7919) % 1000) / 500 - 1) * 0.99 : 0; }
  const enc = new AacEncoder(48000), f = [...enc.encode(L, R)]; assert.deepEqual([...enc.config], [0x11, 0x90]); assert.equal(f.length, Math.ceil(n / 1024)); assert.ok(f.every((x) => x.length > 4 && x.length <= 1536)); assert.ok(f.every((x) => x[0] >> 5 === 1));
});
