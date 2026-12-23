// Does a run give the same result in this browser? Builds dev/same like the game itself is built, opens it, and compares thirty recorded runs with the recording (tests/fixtures/runs.json), second by second, in eight ways.
//   node tools/same.mjs [--browser chromium,chrome,msedge,firefox,webkit,safari] [--ways plain,hz30] [--only "New York"] [--limit 1500]
// On GitHub's machines: anywhere.yml with run = "node tools/same.mjs --browser firefox" (safari on a Mac, msedge on Windows). In Node itself: npx tsx scripts/same.ts
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { arch, cpus, platform, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build, loadConfigFromFile } from 'vite';
import { serve } from './serve.mjs';

const { values: o } = parseArgs({ options: { browser: { type: 'string', default: 'chromium' }, ways: { type: 'string', default: '' }, only: { type: 'string', default: '' }, limit: { type: 'string', default: '1500' } } }), root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const pw = () => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), root, '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('playwright is not installed here'); };

/** The same minifier and the same .wasm as the released game, without what belongs to its index.html. */
async function page() {
  const out = mkdtempSync(join(tmpdir(), 'rud-same-')), { config } = await loadConfigFromFile({ command: 'build', mode: 'production' }, join(root, 'vite.config.ts'));
  await build({ ...config, root, configFile: false, logLevel: 'error', publicDir: false, plugins: config.plugins.filter((p) => !/^(head-start|policy)$/.test(p.name)), build: { ...config.build, outDir: out, emptyOutDir: true, rollupOptions: { input: join(root, 'dev/same/index.html') } } });
  const s = await serve(out); return { url: `${s.url}/dev/same/index.html?${new URLSearchParams({ ...(o.ways && { ways: o.ways }), ...(o.only && { only: o.only }) })}`, close: async () => { await s.close(); rmSync(out, { recursive: true, force: true }); } };
}
/** { name, eval(js), close() } of a real browser with that page in it. */
async function open(name, url) {
  if (name !== 'safari') {
    const P = pw(), type = name === 'firefox' ? P.firefox : name === 'webkit' ? P.webkit : P.chromium, b = await type.launch(/^(chrome|msedge)$/.test(name) ? { channel: name } : {}), p = await b.newPage();
    p.on('pageerror', (e) => console.log('  page error:', e.message)); p.on('crash', () => console.log('  the tab crashed')); await p.goto(url); return { name: `${name} ${b.version()}`, eval: (js) => p.evaluate(js), close: () => b.close() };
  }
  const port = 4400 + (process.pid % 500), driver = spawn('/usr/bin/safaridriver', ['-p', String(port)], { stdio: 'inherit' });
  const call = async (method, path, body) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, ...(body && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) }), v = (await r.json()).value; if (!r.ok) throw new Error(`safaridriver ${path}: ${v?.error} ${v?.message}`); return v; };
  for (let k = 0; ; k++) try { await call('GET', '/status'); break; } catch (e) { if (k > 30) throw e; await sleep(500); }
  let s; for (let k = 0; !s; k++) try { s = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } }); } catch (e) { if (k > 2) { driver.kill(); throw e; } await sleep(4000); }
  await call('POST', `/session/${s.sessionId}/url`, { url });
  return { name: `Safari ${s.capabilities.browserVersion}`, eval: (js) => call('POST', `/session/${s.sessionId}/execute/sync`, { script: `return (${js})`, args: [] }), close: async () => { await call('DELETE', `/session/${s.sessionId}`).catch(() => {}); driver.kill(); } };
}

const P = await page(); let wrong = 0;
for (const name of o.browser.split(',')) {
  let b; const t0 = Date.now();
  try {
    b = await open(name, P.url); let r = null; while (Date.now() - t0 < +o.limit * 1000) { r = JSON.parse(await b.eval('JSON.stringify(window.__same ?? null)')); if (r?.done) break; await sleep(2000); }
    const bad = r?.reports.filter((q) => q.bad) ?? [], n = r?.reports.length ?? 0, by = new Map(); for (const q of r?.reports ?? []) { const w = by.get(q.way) ?? { n: 0, ms: 0, steps: 0 }; w.n++; w.ms += q.ms; w.steps += q.steps; by.set(q.way, w); }
    console.log(`${b.name}, ${platform()} ${arch()}, ${cpus()[0]?.model}: ${n - bad.length} of ${r?.of ?? '?'} the same, ${((Date.now() - t0) / 1000).toFixed(0)} s${r?.done ? '' : ', OUT OF TIME'}${r?.error ? `, ${r.error}` : ''}   ${[...by].map(([w, q]) => `${w} ${(q.ms / q.steps).toFixed(2)} ms`).join(', ')}`);
    for (const q of bad) console.log(`  ${q.way}: ${q.name}: ${q.bad}`); if (bad.length || !r?.done || r.error || n !== r.of) wrong++;
  } catch (e) { console.log(`${name}: ${e.message}`); wrong++; } finally { await b?.close().catch(() => {}); }
}
await P.close(); process.exitCode = wrong ? 1 : 0;
