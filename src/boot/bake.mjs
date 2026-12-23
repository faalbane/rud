#!/usr/bin/env node
/**
 * Paints the picture index.html shows before there is a game: the first frame of the menu, at its best, without grain.
 *   node src/boot/bake.mjs [quality=ultra]      -> public/assets/poster.webp, poster-tall.webp, and the thumbnail inside index.html
 * Run it again whenever the city, the sky or the menu's first camera changes. Both are wider than any screen of their kind and as
 * high as the camera's picture, so whatever a window crops from them, the live view would have cropped as well.
 */
import { createRequire } from 'node:module';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const root = fileURLToPath(new URL('../../', import.meta.url)), tier = process.argv[2] ?? 'ultra';
const SHEETS = [{ file: 'poster', w: 2304, h: 960, kb: 150 }, { file: 'poster-tall', w: 1080, h: 1440, kb: 92 }];
/** Chromium wraps an sRGB profile around every picture; browsers assume sRGB anyway. */
const bare = (b) => { if (b.toString('latin1', 12, 16) !== 'VP8X') return b; const keep = []; for (let i = 12; i + 8 <= b.length; ) { const id = b.toString('latin1', i, i + 4), n = b.readUInt32LE(i + 4), end = i + 8 + n + (n & 1); if (id !== 'ICCP' && id !== 'VP8X') keep.push(b.subarray(i, end)); i = end; } const body = Buffer.concat(keep), head = Buffer.from('RIFF....WEBP', 'latin1'); head.writeUInt32LE(body.length + 4, 4); return Buffer.concat([head, body]); };
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false }, cacheDir: `node_modules/.vite-${process.pid}` }); await server.listen();
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 480, height: 200 } })).newPage(); page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort()); // no leaderboard needed
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=${tier}&freeze`); await page.waitForFunction('window.__ready === true', null, { timeout: 280_000, polling: 500 });
for (const s of SHEETS) {
  const r = await page.evaluate(async ({ w, h, kb }) => {
    const g = window.__rud.game, E = g.engine; E.setFixed({ w, h }); E.shadowDirty = true; for (const m of Object.values(E.chain.mats)) if (m.uniforms.uGrain) m.uniforms.uGrain.value = 0;
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); g.unveil(); x.drawImage(g.view, 0, 0);
    const pack = async (q) => new Promise((ok) => c.toBlob(ok, 'image/webp', q)), b64 = (b) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.readAsDataURL(b); });
    let lo = 0.3, hi = 0.95, best = await pack(lo); for (let i = 0; i < 7; i++) { const q = (lo + hi) / 2, b = await pack(q); if (b.size <= kb * 1000) { lo = q; best = b; } else hi = q; }
    const t = Object.assign(document.createElement('canvas'), { width: 24, height: Math.round(24 * h / w) }), y = t.getContext('2d'); y.imageSmoothingQuality = 'high'; let from = c; for (let k = w / 2; k > 48; k /= 2) { const n = Object.assign(document.createElement('canvas'), { width: k, height: k * h / w }); n.getContext('2d').drawImage(from, 0, 0, n.width, n.height); from = n; } y.drawImage(from, 0, 0, t.width, t.height);
    return { data: await b64(best), quality: lo, thumb: await b64(await new Promise((ok) => t.toBlob(ok, 'image/webp', 0.6))) };
  }, s);
  const out = bare(Buffer.from(r.data, 'base64')), thumb = bare(Buffer.from(r.thumb, 'base64')).toString('base64'); writeFileSync(`${root}public/assets/${s.file}.webp`, out); console.log(s.file, `${s.w}x${s.h}`, out.length, 'bytes, quality', r.quality.toFixed(2));
  if (s.file === 'poster') { const f = `${root}index.html`; writeFileSync(f, readFileSync(f, 'utf8').replace(/(#poster\{[^}]*url\(data:image\/webp;base64,)[^)]*/, `$1${thumb}`)); console.log('thumbnail', thumb.length, 'characters'); }
}
await browser.close(); await server.close(); rmSync(`${root}node_modules/.vite-${process.pid}`, { recursive: true, force: true }); process.exit(0);
