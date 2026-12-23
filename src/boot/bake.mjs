#!/usr/bin/env node
/**
 * Writes into index.html what has to be there before there is a game.
 *   node src/boot/bake.mjs --atlas                     -> the strip of places in index.html and the table in src/ui/atlas.ts, out of src/sim/places (two seconds)
 *   node src/boot/bake.mjs [quality=high]              -> public/assets/poster.webp, poster-tall.webp, og.jpg and the thumbnail inside index.html: the first live picture of the opening screen
 *   node src/boot/bake.mjs --from wide.png tall.png    -> the same out of two pictures taken elsewhere (1600 x 1000 and 1000 x 1600, or larger), for instance on a machine with a real graphics card
 * Run the first whenever a place, its name or its prices change, the second or third whenever the Earth, the ship or the first camera does.
 * The camera is homePose() of the director: whatever a window crops from the still, the live view crops as well.
 */
import { createRequire } from 'node:module';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const root = fileURLToPath(new URL('../../', import.meta.url)), args = process.argv.slice(2), given = args.indexOf('--from') >= 0 ? args.slice(args.indexOf('--from') + 1) : null, tier = given || !args[0] ? 'high' : args[0];
const SHEETS = [{ file: 'poster', w: 1600, h: 1000, kb: 118 }, { file: 'poster-tall', w: 1000, h: 1600, kb: 108 }];
/** Chromium wraps an sRGB profile around every picture; browsers assume sRGB anyway. */
const bare = (b) => { if (b.toString('latin1', 12, 16) !== 'VP8X') return b; const keep = []; for (let i = 12; i + 8 <= b.length; ) { const id = b.toString('latin1', i, i + 4), n = b.readUInt32LE(i + 4), end = i + 8 + n + (n & 1); if (id !== 'ICCP' && id !== 'VP8X') keep.push(b.subarray(i, end)); i = end; } const body = Buffer.concat(keep), head = Buffer.from('RIFF....WEBP', 'latin1'); head.writeUInt32LE(body.length + 4, 4); return Buffer.concat([head, body]); };
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false }, cacheDir: `node_modules/.vite-${process.pid}` }); await server.listen();
if (process.argv.includes('--atlas')) {
  const done = async () => { await server.close(); rmSync(`${root}node_modules/.vite-${process.pid}`, { recursive: true, force: true }); process.exit(0); }, load = (f) => server.ssrLoadModule(f), table = `${root}src/ui/atlas.ts`, page = `${root}index.html`;
  const { ATLAS, FIRST } = await load('/src/ui/atlas.ts'), { insured } = await load('/src/ui/format.ts'), P = await load('/src/sim/places/index.ts').catch(() => null); let rows = ATLAS; /** The game shouts its names, sentences do not. CERN are initials. */ const said = (s) => s.toLowerCase().replace(/\S+/g, (w) => (w === 'cern' ? 'CERN' : w[0].toUpperCase() + w.slice(1)));
  if (P?.PLACES) { const order = ATLAS.map((a) => a.n), rank = (n) => (order.indexOf(n) + 99) % 99; rows = P.PLACES.filter((p) => p.n < 240).map((p) => ({ n: p.n, id: p.id, name: said(p.name), hint: p.hint, lat: p.lat, lon: p.lon, worth: Math.round(P.layoutOf(p.n).worth), medals: [...p.medals] })).sort((a, b) => rank(a.n) - rank(b.n));
    writeFileSync(table, readFileSync(table, 'utf8').replace(/(\/\* atlas \*\/)[^]*?(\s*\/\* \/atlas \*\/)/, (_, a, b) => `${a}\n${rows.map((r) => `  { n: ${r.n}, id: ${JSON.stringify(r.id)}, name: ${JSON.stringify(r.name)}, hint: ${JSON.stringify(r.hint)}, lat: ${r.lat}, lon: ${r.lon}, worth: ${r.worth}, medals: [${r.medals.join(', ')}] },`.replaceAll('"', "'")).join('\n')}${b}`)); }
  const strip = rows.map((p) => `<label><input type="radio" name="to" value="${p.n}"${p.n === FIRST ? ' checked' : ''}><span class="n">${p.name}</span><span class="w">Insured for ${insured(p.worth)}</span><span class="m"><i></i><i></i><i></i></span></label>`).join('\n');
  writeFileSync(page, readFileSync(page, 'utf8').replace(/<!--places-->[^]*?<!--\/places-->/, `<!--places-->\n${strip}\n<!--/places-->`)); console.log(rows.length, 'places,', P?.PLACES ? 'from src/sim/places' : 'from the table as it is (no src/sim/places yet)'); await done();
}
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 480, height: 200 } })).newPage(); page.on('pageerror', (e) => console.log('PAGEERROR', e.message)); page.setDefaultTimeout(900_000);
await page.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort()); // no leaderboard needed
const home = `http://127.0.0.1:${server.httpServer.address().port}/`; if (given) { await page.goto(`${home}dev/ui.html?s=none`); } else { await page.goto(`${home}?q=${tier}&freeze`); await page.waitForFunction('window.__ready === true', null, { timeout: 280_000, polling: 500 }); }
for (const [i, s] of SHEETS.entries()) {
  const url = given ? `data:image/png;base64,${readFileSync(given[i]).toString('base64')}` : '';
  const r = await page.evaluate(async ({ w, h, kb, url, og }) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    if (url) { const p = new Image(); p.src = url; await p.decode(); const k = Math.max(w / p.width, h / p.height); x.drawImage(p, (w - p.width * k) / 2, (h - p.height * k) / 2, p.width * k, p.height * k); }
    else { const R = window.__rud, E = R.game.engine; E.setFixed({ w, h }); for (let n = 0; n < 6; n++) { R.step(1e-3, 1); await new Promise((ok) => setTimeout(ok, 60)); } R.step(1e-3, 1); x.drawImage(E.canvas, 0, 0, w, h); }
    const pack = async (q) => new Promise((ok) => c.toBlob(ok, 'image/webp', q)), b64 = (b) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.readAsDataURL(b); });
    let lo = 0.3, hi = 0.95, best = await pack(lo); for (let n = 0; n < 7; n++) { const q = (lo + hi) / 2, b = await pack(q); if (b.size <= kb * 1000) { lo = q; best = b; } else hi = q; }
    const t = Object.assign(document.createElement('canvas'), { width: 24, height: Math.round(24 * h / w) }), y = t.getContext('2d'); y.imageSmoothingQuality = 'high'; let from = c; for (let k = w / 2; k > 48; k /= 2) { const n = Object.assign(document.createElement('canvas'), { width: k, height: k * h / w }); n.getContext('2d').drawImage(from, 0, 0, n.width, n.height); from = n; } y.drawImage(from, 0, 0, t.width, t.height);
    let card = ''; if (og) { // the picture under a link: the same scene, the name, one line
      const o = Object.assign(document.createElement('canvas'), { width: 1200, height: 675 }), z = o.getContext('2d'); z.imageSmoothingQuality = 'high'; z.drawImage(c, 0, h * 0.06, w, w * 675 / 1200, 0, 0, 1200, 675); const g = z.createLinearGradient(0, 0, 760, 0); g.addColorStop(0, 'rgba(3,12,28,.62)'); g.addColorStop(1, 'rgba(3,12,28,0)'); z.fillStyle = g; z.fillRect(0, 0, 1200, 675);
      await Promise.all(['italic 900 200px "Barlow Condensed"', '500 38px "Barlow"', 'italic 700 34px "Barlow Condensed"'].map((f) => document.fonts.load(f, 'R.U.D.'))); z.fillStyle = '#fff'; z.shadowColor = 'rgba(3,12,28,.7)'; z.shadowBlur = 14; z.font = 'italic 900 210px "Barlow Condensed"'; z.letterSpacing = '-5px'; z.fillText('R.U.', 52, 214); const at = 52 + z.measureText('R.U.').width; z.save(); z.translate(at + 6, 214); z.rotate(0.157); z.fillText('D.', 0, 0); z.restore(); z.letterSpacing = '0px';
      z.font = 'italic 700 36px "Barlow Condensed"'; z.fillText('RAPID UNSCHEDULED DISASSEMBLY', 56, 274); z.font = '500 40px "Barlow"'; z.fillText('Fly a rocket around the real Earth.', 56, 560); z.fillText('Crash it where it costs the most.', 56, 612); card = await b64(await new Promise((ok) => o.toBlob(ok, 'image/jpeg', 0.86)));
    }
    return { data: await b64(best), quality: lo, card, thumb: await b64(await new Promise((ok) => t.toBlob(ok, 'image/webp', 0.6))) };
  }, { ...s, url, og: i === 0 });
  if (r.card) { writeFileSync(`${root}public/assets/og.jpg`, Buffer.from(r.card, 'base64')); console.log('og.jpg', Buffer.from(r.card, 'base64').length, 'bytes'); }
  const out = bare(Buffer.from(r.data, 'base64')), thumb = bare(Buffer.from(r.thumb, 'base64')).toString('base64'); writeFileSync(`${root}public/assets/${s.file}.webp`, out); console.log(s.file, `${s.w}x${s.h}`, out.length, 'bytes, quality', r.quality.toFixed(2));
  if (s.file === 'poster') { const f = `${root}index.html`; writeFileSync(f, readFileSync(f, 'utf8').replace(/(#poster\{[^}]*url\(data:image\/webp;base64,)[^)]*/, `$1${thumb}`)); console.log('thumbnail', thumb.length, 'characters'); }
}
await browser.close(); await server.close(); rmSync(`${root}node_modules/.vite-${process.pid}`, { recursive: true, force: true }); process.exit(0);
