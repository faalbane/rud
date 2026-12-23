// Opens tools/lab/index.html in a real browser and prints what it measured: the price of every shader program in programs.json, of texture reads, of uploads.
//   node tools/lab/run.mjs [--browser chrome|webkit] [--headed] [--runs 2] [--sources 'https://...programs.json' or a file]
// programs.json(.gz), written by tools/lab/make.ts: [{ name, vs, fs, fill? }], complete sources as WebGL sees them (window.__rud or dev/place.html: sources()).
import { createServer } from 'node:http';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
const { values: o } = parseArgs({ options: { browser: { type: 'string', default: 'chrome' }, headed: { type: 'boolean' }, runs: { type: 'string', default: '2' }, sources: { type: 'string', default: '' }, limit: { type: 'string', default: '420' } } }), here = dirname(fileURLToPath(import.meta.url));
const pw = (() => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), here]) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } return createRequire('/')('playwright'); })();
const files = { '/': ['text/html', join(here, 'index.html')], '/programs.json': ['application/json', o.sources ? resolve(o.sources) : join(here, 'programs.json.gz')] };
const server = createServer((q, r) => { const f = files[q.url.split('?')[0]]; if (!f) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': f[0], 'cache-control': 'no-store' }).end(f[1].endsWith('.gz') ? gunzipSync(readFileSync(f[1])) : readFileSync(f[1])); }).listen(0, '127.0.0.1'); await new Promise((ok) => server.once('listening', ok));
const type = o.browser === 'webkit' ? pw.webkit : pw.chromium, args = o.browser === 'chrome' ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--disable-background-timer-throttling'] : [];
const ctx = await type.launchPersistentContext('', { headless: !o.headed, viewport: { width: 1440, height: 900 }, ...(o.browser === 'chrome' ? { channel: 'chrome', args } : {}) }); // one profile for all runs: the second one shows what a returning visitor pays
for (let run = 1; run <= +o.runs; run++) {
  const page = await ctx.newPage(); console.log(`\n== ${o.browser}, run ${run} ==`); page.on('console', (m) => { if (m.text().startsWith('[lab]')) console.log(m.text().slice(6)); }); page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForFunction(() => window.__lab?.done, null, { timeout: +o.limit * 1000 / +o.runs }).catch(() => console.log('out of time')); await page.close();
}
await ctx.close(); server.close();
