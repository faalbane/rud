// Collects the complete sources of every shader program a page of this project builds: node tools/lab/dump.mjs "/dev/place.html?q=high&light=gold" programs.json [--name-filter regex]
// Names come from "#define SHADER_NAME x" (three writes it). For tools/lab/run.mjs.
import { createRequire } from 'node:module';
import { closeSync, mkdirSync, openSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createServer } from 'vite';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const [page, out, , filter = '.'] = process.argv.slice(2), want = new RegExp(filter);
// the same two places in the queue as tools/shot.mjs: software rendering is hungry
const dir = '/tmp/rud-slots'; mkdirSync(dir, { recursive: true }); let slot; while (!slot) { for (let i = 0; i < 2 && !slot; i++) { const f = `${dir}/${i}`; try { closeSync(openSync(f, 'wx')); slot = f; } catch { try { if (Date.now() - statSync(f).mtimeMs > 240e3) unlinkSync(f); } catch { /* gone */ } } } if (!slot) await new Promise((ok) => setTimeout(ok, 400)); }
const release = () => { try { if (slot) unlinkSync(slot); } catch { /* gone */ } slot = null; }; process.on('exit', release); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
const cache = `node_modules/.vite-${process.pid}`, server = await createServer({ root: resolve(dirname(new URL(import.meta.url).pathname), '../..'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false }, cacheDir: cache }); await server.listen();
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await browser.newPage({ viewport: { width: 240, height: 135 } });
await p.addInitScript(() => { const G = WebGL2RenderingContext.prototype, link = G.linkProgram, all = (window.__sources = []); G.linkProgram = function (prog) { const s = { name: '', vs: '', fs: '' }; for (const x of this.getAttachedShaders(prog) ?? []) { const t = this.getShaderSource(x); if (this.getShaderParameter(x, this.SHADER_TYPE) === this.VERTEX_SHADER) s.vs = t; else s.fs = t; } s.name = /#define SHADER_NAME ([^\n]*)/.exec(s.fs)?.[1] || /#define SHADER_TYPE ([^\n]*)/.exec(s.fs)?.[1] || '?'; all.push(s); return link.call(this, prog); }; });
p.on('pageerror', (e) => console.log('PAGE ERROR', e.message)); await p.goto(`http://127.0.0.1:${server.httpServer.address().port}${page}`); await p.waitForFunction('window.__ready === true', null, { timeout: 110_000 });
await p.evaluate(() => window.frame?.(0)); // the first picture builds most of them
const list = (await p.evaluate(() => window.__sources)).filter((x) => want.test(x.name)); await browser.close(); await server.close(); release(); rmSync(cache, { recursive: true, force: true });
writeFileSync(out, JSON.stringify(list)); console.log(`${list.length} programs, ${Math.round(list.reduce((n, x) => n + x.fs.length + x.vs.length, 0) / 1024)} KB: ${list.map((x) => `${x.name} ${Math.round(x.fs.length / 1024)}k`).join(', ')}`); process.exit(0);
