#!/usr/bin/env node
// Screenshot helper: node tools/shot.mjs <page> <out.png> [--w 960] [--h 540] [--dpr 1] [--eval "js"]... [--wait ms] [--mobile] [--timeout 90]
// Starts its own Vite server, opens the page, waits for window.__ready === true, runs each --eval in order
// (awaited), then saves one screenshot. If an --eval is of the form "@name.png" it saves an intermediate screenshot there.
// At most 2 run at once machine-wide (software GL is CPU-hungry) - others queue.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, openSync, closeSync, unlinkSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf('--' + n); return i < 0 ? d : a[i + 1]; };
const [page, out] = a; const evals = []; a.forEach((x, i) => { if (x === '--eval') evals.push(a[i + 1]); });
const slotDir = '/tmp/rud-slots'; mkdirSync(slotDir, { recursive: true });
let slot; for (;;) { for (let i = 0; i < 2 && !slot; i++) { const f = `${slotDir}/${i}`; try { closeSync(openSync(f, 'wx')); slot = f; } catch { try { if (Date.now() - statSync(f).mtimeMs > 240e3) unlinkSync(f); } catch {} } } if (slot) break; await new Promise((r) => setTimeout(r, 400)); }
const release = () => { try { if (slot && existsSync(slot)) unlinkSync(slot); } catch {} slot = null; };
process.on('exit', release); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { release(); process.exit(1); });
const limit = +opt('timeout', 90) * 1000; const killer = setTimeout(() => { console.error('TIMEOUT after', limit, 'ms'); release(); process.exit(2); }, limit);
const server = await createServer({ root: resolve(dirname(new URL(import.meta.url).pathname), '..'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false }, cacheDir: `node_modules/.vite-${process.pid}` });
await server.listen(); const port = server.httpServer.address().port;
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: +opt('w', 960), height: +opt('h', 540) }, deviceScaleFactor: +opt('dpr', 1), hasTouch: a.includes('--mobile'), isMobile: a.includes('--mobile') });
const p = await ctx.newPage(); let errs = 0;
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) || m.text().startsWith('[')) console.log(m.type() + ':', m.text().slice(0, 1200)); }); p.on('pageerror', (e) => { errs++; console.log('PAGEERROR', e.stack?.slice(0, 1200)); });
const t0 = Date.now(); let code = 0;
try {
  await p.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'load' });
  await p.waitForFunction('window.__ready === true', null, { timeout: limit });
  for (const e of evals) { if (e.startsWith('@')) { mkdirSync(dirname(resolve(e.slice(1))), { recursive: true }); await p.screenshot({ path: e.slice(1), timeout: 60000 }); console.log('saved', e.slice(1)); } else { const r = await p.evaluate(`(async()=>{ return (${e}) })()`); if (r !== undefined) console.log('=>', JSON.stringify(r)?.slice(0, 3000)); } }
  await p.waitForTimeout(+opt('wait', 0)); mkdirSync(dirname(resolve(out)), { recursive: true });
  await p.screenshot({ path: out, timeout: 60000 }); console.log('saved', out, `${Date.now() - t0}ms`, errs ? `${errs} page errors` : 'no page errors');
} catch (e) { console.error('FAILED', e.message.slice(0, 800)); code = 1; }
clearTimeout(killer); await browser.close(); await server.close(); release();
const { rmSync } = await import('node:fs'); rmSync(`node_modules/.vite-${process.pid}`, { recursive: true, force: true }); process.exit(code || (errs ? 1 : 0));
