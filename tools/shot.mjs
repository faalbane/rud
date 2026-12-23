#!/usr/bin/env node
// Screenshot helper: node tools/shot.mjs <page> <out.png> [--w 960] [--h 540] [--dpr 1] [--eval "js"]... [--wait ms] [--mobile] [--timeout 90]
//                    [--d3d]  as if on Windows   [--dist dir]  a finished build instead of the source   [--weigh]  what crossed the line until LAUNCH worked   [--mbit 20 --ping 30]  a slower line
// Starts its own Vite server (or serves that build), opens the page, waits for window.__ready === true, runs each --eval in order
// (awaited), then saves one screenshot. If an --eval is of the form "@name.png" it saves an intermediate screenshot there.
// At most 2 run at once machine-wide (software GL is CPU-hungry) - others queue.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, openSync, closeSync, unlinkSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { serve } from './serve.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf('--' + n); return i < 0 ? d : a[i + 1]; };
const [page, out] = a; const evals = []; a.forEach((x, i) => { if (x === '--eval') evals.push(a[i + 1]); });
const slotDir = '/tmp/rud-slots'; mkdirSync(slotDir, { recursive: true });
const since = +(process.env.RUD_SINCE ?? Date.now()); let slot; for (;;) { for (let i = 0; i < 2 && !slot; i++) { const f = `${slotDir}/${i}`; try { closeSync(openSync(f, 'wx')); slot = f; } catch { try { if (Date.now() - statSync(f).mtimeMs > 240e3) unlinkSync(f); } catch {} } } if (slot) break; await new Promise((r) => setTimeout(r, Date.now() - since > 60e3 ? 60 : 400)); } // whoever has waited longest looks most often
const release = () => { try { if (slot && existsSync(slot)) unlinkSync(slot); } catch {} slot = null; };
process.on('exit', release); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { release(); process.exit(1); });
const limit = +opt('timeout', 90) * 1000; const killer = setTimeout(() => { console.error('TIMEOUT after', limit, 'ms'); release(); process.exit(2); }, limit);
const dist = opt('dist'), dev = async () => { const { createServer } = await import('vite'), s = await createServer({ root: resolve(dirname(new URL(import.meta.url).pathname), '..'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false }, cacheDir: `node_modules/.vite-${process.pid}` }); await s.listen(); return { url: `http://127.0.0.1:${s.httpServer.address().port}`, close: () => s.close() }; };
const server = dist ? await serve(dist) : await dev();
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: +opt('w', 960), height: +opt('h', 540) }, deviceScaleFactor: +opt('dpr', 1), hasTouch: a.includes('--mobile'), isMobile: a.includes('--mobile') });
// --d3d: the page believes in a Windows PC (src/boot/warm.ts: everything is asked for at once, plain editions first)
if (a.includes('--d3d')) await ctx.addInitScript(() => { const P = WebGL2RenderingContext.prototype, get = P.getParameter; P.getParameter = function (k) { return k === 0x9246 || k === 0x1f01 ? 'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' : get.call(this, k); }; });
const p = await ctx.newPage(); let errs = 0;
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) || m.text().startsWith('[')) console.log(m.type() + ':', m.text().slice(0, 1200)); }); p.on('pageerror', (e) => { errs++; console.log('PAGEERROR', e.stack?.slice(0, 1200)); });
if (opt('mbit')) { const c = await ctx.newCDPSession(p); await c.send('Network.enable'); const b = +opt('mbit') * 125000; await c.send('Network.emulateNetworkConditions', { offline: false, latency: +opt('ping', 30), downloadThroughput: b, uploadThroughput: b }); }
/** An expression, or a few statements with a return. */
const body = (e) => { const x = `return (${e}\n)`; try { new (async () => {}).constructor(x); return x; } catch { return e; } };
const t0 = Date.now(); let code = 0;
try {
  await p.goto(`${server.url}${page}`, { waitUntil: 'load' });
  await p.waitForFunction('window.__ready === true', null, { timeout: limit });
  if (a.includes('--weigh')) { // by the page's own clock: everything that had begun to arrive when LAUNCH began to work
    const w = await p.evaluate(() => { const at = performance.getEntriesByName('rud:launch')[0]?.startTime ?? performance.now(), all = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')].filter((e) => e.startTime < at); return { marks: performance.getEntriesByType('mark').filter((m) => m.name.startsWith('rud:')).map((m) => `${m.name.slice(4)} ${Math.round(m.startTime)}`), files: all.map((e) => [e.name.replace(location.origin, ''), e.encodedBodySize, Math.round(e.startTime), Math.round(e.responseEnd), e.responseEnd > 0 && e.responseEnd <= at]) }; });
    for (const [n, b, from, to, whole] of w.files.sort((x, y) => x[2] - y[2])) console.log(`${String(Math.round(b / 1024)).padStart(6)} kB  ${String(from).padStart(5)} - ${String(to).padStart(5)} ms ${whole ? ' ' : '*'} ${n.slice(0, 90)}`);
    console.log('[weigh]', Math.round(w.files.reduce((s, f) => s + f[1], 0) / 1024), 'kB asked for before LAUNCH,', Math.round(w.files.filter((f) => f[4]).reduce((s, f) => s + f[1], 0) / 1024), 'kB of it there. Marks (ms):', w.marks.join(', '));
  }
  for (const e of evals) { if (e.startsWith('@')) { mkdirSync(dirname(resolve(e.slice(1))), { recursive: true }); await p.screenshot({ path: e.slice(1), timeout: 60000 }); console.log('saved', e.slice(1)); } else { const r = await p.evaluate(`(async()=>{ ${body(e)} })()`); if (r !== undefined) console.log('=>', JSON.stringify(r)?.slice(0, 3000)); } }
  await p.waitForTimeout(+opt('wait', 0)); mkdirSync(dirname(resolve(out)), { recursive: true });
  await p.screenshot({ path: out, timeout: 60000 }); console.log('saved', out, `${Date.now() - t0}ms`, errs ? `${errs} page errors` : 'no page errors');
} catch (e) { console.error('FAILED', e.message.slice(0, 800)); code = 1; }
clearTimeout(killer); await browser.close(); await server.close(); release();
if (!dist) { const { rmSync } = await import('node:fs'); rmSync(`node_modules/.vite-${process.pid}`, { recursive: true, force: true }); } process.exit(code || (errs ? 1 : 0));
