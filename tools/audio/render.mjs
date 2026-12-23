#!/usr/bin/env node
// Headless ears: node tools/audio/render.mjs '{"place":1,"zone":"refinery"}' out.wav ['{"bot":"nuclear"}' out2.wav ...]
// {"bot":...} plays one of the scripted players of scripts/playtest.ts, {"place":2,"launch":true} flies there from the start. What happened when goes into out.json, for loud.py.
// Flies the real simulation through the real mixer in an OfflineAudioContext and writes 48 kHz float WAVs. '@boomL1' renders one sound, '~engine' a loop, '~.drive' a music stem.
import { createRequire } from 'node:module';
import { rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const cacheDir = `node_modules/.vite-audio-${process.pid}`, server = await createServer({ root: resolve(import.meta.dirname, '../..'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false }, cacheDir }); await server.listen();
const browser = await pw.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await browser.newPage(); p.setDefaultTimeout(280e3); let bad = 0;
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 600)); }); p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.stack?.slice(0, 900)); });
const wav = (pcm) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(48000, 24); h.writeUInt32LE(384000, 28); h.writeUInt16LE(8, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40); return Buffer.concat([h, pcm]); };
try {
  await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/dev/audio.html`); await p.waitForFunction('window.__ready === true');
  for (let i = 2; i + 1 < process.argv.length; i += 2) {
    const what = process.argv[i], out = process.argv[i + 1]; const r = await p.evaluate(what[0] === '~' ? `renderLoop(${JSON.stringify(what.slice(1))})` : what[0] === '@' ? `renderOne(${JSON.stringify(what.slice(1))})` : `renderRun(${what})`); console.log(what, JSON.stringify(r?.marks ? { ...r, heard: undefined, loops: undefined, plays: undefined, track: undefined, marks: r.marks.length } : r)); if (r?.marks) writeFileSync(out.replace(/\.wav$/, '.json'), JSON.stringify(r));
    const parts = []; for (let k = 0; ; k++) { const s = await p.evaluate(`chunk(${k})`); if (!s) break; parts.push(Buffer.from(s, 'base64')); } writeFileSync(out, wav(Buffer.concat(parts)));
  }
} catch (e) { console.error('FAILED', e.message.slice(0, 900)); bad++; }
await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
