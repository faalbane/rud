#!/usr/bin/env node
// Headless camera crew: node tools/audio/clip.mjs '{"via":"vp9/mp4"}' out.mp4 ['{...}' out2.webm ...]   ('-' as file: only print the result)
// Films the fake host of dev/clip.html with the real exporter.
import { createRequire } from 'node:module';
import { rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const argv = process.argv.slice(2);
const cacheDir = `node_modules/.vite-clip-${process.pid}`, server = await createServer({ root: resolve(import.meta.dirname, '../..'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false }, cacheDir, optimizeDeps: { include: ['mediabunny'] } }); await server.listen(); const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await pw.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await browser.newPage(); p.setDefaultTimeout(170e3); let bad = 0;
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 500)); }); p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.stack?.slice(0, 900)); });
try {
  await p.goto(`${url}/dev/clip.html`); await p.waitForFunction('window.__ready === true'); console.log('can', JSON.stringify(await p.evaluate('can()')));
  for (let i = 0; i + 1 < argv.length; i += 2) {
    const r = await p.evaluate(`run(${argv[i]})`); console.log(argv[i], JSON.stringify(r)); if (argv[i + 1] === '-' || r.error) continue;
    const parts = []; for (let n = 0; ; n++) { const s = await p.evaluate(`chunk(${n})`); if (!s) break; parts.push(Buffer.from(s, 'base64')); } writeFileSync(argv[i + 1], Buffer.concat(parts));
  }
} catch (e) { console.error('FAILED', e.message.slice(0, 900)); bad++; }
await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
