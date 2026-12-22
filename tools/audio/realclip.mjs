#!/usr/bin/env node
// Films a real crash with the real game: node tools/audio/realclip.mjs out.mp4 [zone] [w] [h] [fps]. Minutes on a machine without a GPU, so keep the picture small there. The browser is cut off from the network: a test must not talk to the leaderboard relays.
import { createRequire } from 'node:module';
import { closeSync, mkdirSync, openSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const [out, zone = 'downtown', w = 320, h = 180, fps = 8] = process.argv.slice(2), t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
mkdirSync('/tmp/rud-slots', { recursive: true }); let slot; while (!slot) { for (const i of [0, 1]) try { closeSync(openSync(`/tmp/rud-slots/${i}`, 'wx')); slot = `/tmp/rud-slots/${i}`; break; } catch {} if (!slot) await new Promise((ok) => setTimeout(ok, 500)); } // same queue as tools/shot.mjs
const beat = setInterval(() => { const n = new Date(); utimesSync(slot, n, n); }, 30e3), cacheDir = `node_modules/.vite-real-${process.pid}`; let server, browser, code = 1; const bye = () => rmSync(slot, { force: true }); process.on('exit', bye); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
try {
  server = await createServer({ root: resolve(import.meta.dirname, '../..'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false }, cacheDir }); await server.listen();
  browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--proxy-server=direct://', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] }); const p = await browser.newPage({ viewport: { width: +w, height: +h } }); p.setDefaultTimeout(900e3);
  p.on('pageerror', (e) => say('PAGEERROR', e.stack?.slice(0, 900))); p.on('console', (m) => { if (m.type() === 'error' || /^\[(clip|audio)/.test(m.text())) say(m.type(), m.text().slice(0, 500)); }); await p.exposeFunction('say', say);
  await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/`); await p.waitForFunction('window.__ready === true'); say('ready');
  const r = await p.evaluate(async ({ zone, w, h, fps }) => {
    const { game: g } = __rud; __rud.freeze(true); __rud.autopilot(zone); __rud.until('settled'); say('crashed', g.s.sim.total); const M = await import('/src/clip/export.ts'), R = await import('/src/sim/replay.ts'), code = R.encodeReplay(R.makeReplay(g.s.sim, 'TESTPILOT')), t = performance.now(); let next = 0;
    const b = await M.exportClip(g.clipHost(), { code, name: 'TESTPILOT', w, h, fps, signal: new AbortController().signal, onProgress(x) { if (x >= next) { next += 0.1; void say('progress', x.toFixed(2)); } } }); window.clip = b; return { type: b.type, size: b.size, notes: b.notes, ms: Math.round(performance.now() - t) };
  }, { zone, w: +w, h: +h, fps: +fps }); say(JSON.stringify(r)); const parts = []; for (let i = 0; i < r.size; i += 1 << 20) parts.push(Buffer.from(await p.evaluate(async (i) => { const u = new Uint8Array(await clip.slice(i, i + (1 << 20)).arrayBuffer()); let s = ''; for (let k = 0; k < u.length; k += 32768) s += String.fromCharCode(...u.subarray(k, k + 32768)); return btoa(s); }, i), 'base64')); writeFileSync(out, Buffer.concat(parts)); code = 0;
} catch (e) { say('FAILED', e.message.slice(0, 900)); }
clearInterval(beat); await browser?.close(); await server?.close(); rmSync(cacheDir, { recursive: true, force: true }); process.exit(code);
