// Does anything pile up? Twenty runs in one page, round and round through all places, with films and clips in between. The second round must not need more than the first:
//   npx vite build && node tools/leaks.mjs [--runs 22] [--dist dist] [--q low]        Chromium only (it counts what others do not tell)
// Columns: heap after a collection (MB), DOM nodes and listeners, audio nodes, workers, and what is alive on the graphics card: buffers, textures (and MB of them), framebuffers, vertex arrays, programs.
import { createRequire } from 'node:module';
import { platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from './serve.mjs';
const { values: o } = parseArgs({ options: { runs: { type: 'string', default: '22' }, dist: { type: 'string', default: 'dist' }, q: { type: 'string', default: 'low' }, clips: { type: 'string', default: 'yes' } } }), root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pw = (() => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), root, '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('playwright is not installed here'); })();
const site = await serve(resolve(o.dist)), RUNS = JSON.parse(readFileSync(join(root, 'tests/fixtures/runs.json'), 'utf8')).runs;
const b = await pw.chromium.launch({ args: ['--js-flags=--expose-gc', '--autoplay-policy=no-user-gesture-required', ...(platform() === 'linux' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [])] });
const ctx = await b.newContext({ viewport: { width: 480, height: 300 } }), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p), errors = []; p.on('pageerror', (e) => errors.push(e.message)); await ctx.route(/raw\.githubusercontent|firebaseio/, (r) => r.fulfill({ status: 404, body: '' }));
await ctx.addInitScript(() => {
  const live = (window.__live = { buffers: 0, textures: 0, framebuffers: 0, arrays: 0, programs: 0, shaders: 0, renderbuffers: 0, workers: 0, urls: 0, mb: 0 }), P = WebGL2RenderingContext.prototype, size = new WeakMap(); let bound = null;
  for (const [n, k] of Object.entries({ Buffer: 'buffers', Texture: 'textures', Framebuffer: 'framebuffers', VertexArray: 'arrays', Program: 'programs', Shader: 'shaders', Renderbuffer: 'renderbuffers' })) { const made = P['create' + n], gone = P['delete' + n], dead = new WeakSet(); P['create' + n] = function () { const x = made.apply(this, arguments); if (x) live[k]++; return x; }; P['delete' + n] = function (x) { if (x && !dead.has(x)) { dead.add(x); live[k]--; if (size.has(x)) live.mb -= size.get(x); } return gone.call(this, x); }; }
  const bt = P.bindTexture; P.bindTexture = function (t, x) { bound = x; return bt.call(this, t, x); }; const ts = P.texStorage2D; P.texStorage2D = function (t, l, f, w, h) { if (bound) { const v = w * h * 4 * (l > 1 ? 1.33 : 1) / 1048576; live.mb += v - (size.get(bound) ?? 0); size.set(bound, v); } return ts.apply(this, arguments); };
  const W = window.Worker; window.Worker = class extends W { constructor(...a) { super(...a); live.workers++; } terminate() { live.workers--; super.terminate(); } }; const mk = URL.createObjectURL, rv = URL.revokeObjectURL; URL.createObjectURL = (x) => { live.urls++; return mk.call(URL, x); }; URL.revokeObjectURL = (x) => { live.urls--; return rv.call(URL, x); };
});
await cdp.send('Performance.enable'); await p.goto(`${site.url}/?q=${o.q}`); await p.waitForFunction('window.__ready === true', null, { timeout: 120_000, polling: 200 }); await p.mouse.click(5, 5);
const measure = async (what) => {
  for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await p.waitForTimeout(150); } const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])), l = await p.evaluate(() => ({ ...window.__live, info: { ...window.__rud.stage.engine.renderer.info.memory } }));
  const r = { what, heap: +(m.JSHeapUsedSize / 1048576).toFixed(1), nodes: m.Nodes, listeners: m.JSEventListeners, audio: m.AudioHandlers, workers: l.workers, buffers: l.buffers, textures: l.textures, mb: Math.round(l.mb), fbos: l.framebuffers, vaos: l.arrays, programs: l.programs, shaders: l.shaders, urls: l.urls, geometries: l.info.geometries }; if (!rows.length) console.log(['run'.padEnd(26), ...Object.keys(r).slice(1).map((k) => k.padStart(10))].join('')); rows.push(r); console.log([what.padEnd(26), ...Object.values(r).slice(1).map((v) => String(v).padStart(10))].join('')); return r;
}, rows = [];
await measure('opening screen'); const PLACES = [1, 2, 3, 4, 5, 6, 7], round = 11, n = +o.runs, FILMS = ['the ring, downtown', 'the Moon', 'the end, by land'].map((k) => RUNS.find((r) => r.name.toLowerCase().includes(k.toLowerCase())) ?? RUNS[0]);
for (let i = 0; i < n; i++) {
  const k = i % round; let what; if (k < 7) { what = `drop in ${PLACES[k]}`; await p.evaluate(async (pl) => { const r = window.__rud; await r.all(pl); r.dropIn(pl); r.until('crash'); await new Promise((ok) => setTimeout(ok, 800)); r.until('invoice'); }, PLACES[k]); }
  else if (k < 10) { const f = FILMS[k - 7]; what = `film: ${f.name}`; await p.evaluate(async (c) => { const r = window.__rud; r.play(c, false); await new Promise((ok) => setTimeout(ok, 1200)); r.until((s) => s.phase === 'settled' || s.phase === 'doom', 1 / 20, 3000); r.skip(2); }, f.code); }
  else { what = 'clip'; await p.evaluate(async (c) => { const r = window.__rud; r.dropIn(2); r.until('invoice'); await r.clipSheet(c, false, 2.5); r.unsheet(); }, RUNS.find((r) => r.name === 'New York').code); }
  await p.waitForTimeout(300); if (await p.evaluate(() => window.__rud.state().screen === 'invoice')) { await p.click('#ui .on button >> nth=0', { trial: true }).catch(() => {}); await p.evaluate(() => window.__rud.game.screens.show('board')); await p.waitForTimeout(300); } await p.evaluate(() => { window.__rud.game.autopilot = null; window.__rud.game.menu(); }); await p.waitForTimeout(600); await measure(`${i + 1} ${what}`);
}
const a = rows[round], z = rows[rows.length - 1 - ((rows.length - 1) % round || 0)] ?? rows.at(-1); let bad = 0; if (a && z && a !== z) for (const [k, most] of Object.entries({ heap: 6, nodes: 60, listeners: 8, audio: 12, workers: 0, buffers: 12, textures: 4, mb: 12, fbos: 2, vaos: 20, programs: 3, shaders: 6, urls: 1, geometries: 12 })) if (z[k] - a[k] > most) { bad++; console.log(`GROWS: ${k} ${a[k]} after one round, ${z[k]} after ${Math.floor((rows.length - 1) / round)} (allowed ${most} more)`); }
console.log(errors.length ? `page errors: ${[...new Set(errors)].join(' || ')}` : 'no page errors', bad ? `${bad} things pile up` : 'nothing piles up'); await b.close(); await site.close(); process.exit(bad || errors.length ? 1 : 0);
