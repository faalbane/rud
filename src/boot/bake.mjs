#!/usr/bin/env node
/**
 * Writes into index.html what has to be there before there is a game.
 *   node src/boot/bake.mjs --atlas                     -> the strip of places in index.html and the table in src/ui/atlas.ts, out of src/sim/places (two seconds)
 *   node src/boot/bake.mjs --card photo.webp 4338774954 [x,y,width]
 *                                                      -> public/assets/og.jpg, the picture under a link: a photo of a crash in the game without its display, what it cost, and which part of the photo (fractions of its size). Then count up ?v= in index.html, or X goes on showing the old one
 *   node src/boot/bake.mjs --shoot [dist]              -> public/assets/poster.webp, poster-tall.webp and the thumbnail inside index.html: photographs the opening scene twice (of a finished build, if its folder is given), then the same as
 *   node src/boot/bake.mjs wide.png tall.png           -> with two pictures of that scene which are there already, 1600 x 1000 and 1000 x 1600 or larger
 * Run the first whenever a place, its name or its prices change, the second whenever the Earth, the ship or the first camera does: seconds with a real graphics card, ten minutes without.
 * The camera is homePose() of the director: whatever a window crops from the still, the live view crops as well.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const root = fileURLToPath(new URL('../../', import.meta.url)), given = process.argv.slice(2).filter((a) => !a.startsWith('--')); const shoot = process.argv.includes('--shoot'), card = process.argv.includes('--card'), made = []; if (!shoot && given.length < 2 && !process.argv.includes('--atlas')) { console.log('usage: bake.mjs --atlas | --card photo total [x,y,width] | --shoot [dist] | wide.png tall.png'); process.exit(1); }
const SHEETS = [{ file: 'poster', w: 1600, h: 1000, kb: 118 }, { file: 'poster-tall', w: 1000, h: 1600, kb: 108 }];
/** Run in the page: long steps put every map on the card at once and fade in the sharp one under the ship. When nothing is on its way any more, everything that moves goes back to the first moment (the camera drifts, the Earth creeps by), and a few frames smooth the edges. */
const SCENE = `for (const id of ['home', 'hud', 'poster', 'ui']) document.getElementById(id)?.style.setProperty('display', 'none', 'important');
const G = __rud.game, { maps } = G.stage.parts.space.m; for (let i = 0, calm = 0; i < 200 && calm < 8; i++) { __rud.step(0.35); await new Promise((ok) => setTimeout(ok, 250)); calm = maps.quiet ? calm + 1 : 0; }
G.stage.reset(); G.director.reset('menu'); return __rud.step(1e-5, 12);`;
if (shoot) for (const s of SHEETS) {
  const f = `${root}node_modules/.${s.file}-${process.pid}.png`, r = spawnSync(process.execPath, ['tools/shot.mjs', '/?q=high&freeze', f, '--w', s.w, '--h', s.h, '--timeout', 900, '--eval', SCENE, ...(given[0] ? ['--dist', given[0]] : [])].map(String), { cwd: root, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status || !existsSync(f)) { console.log(r.stdout.slice(-2000)); process.exit(1); } console.log(s.file, r.stdout.match(/^=> .*/m)?.[0].slice(0, 200)); made.push(f);
}
if (shoot) given.splice(0, given.length, ...made);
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
const browser = await pw.chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 480, height: 200 } })).newPage(); page.on('pageerror', (e) => console.log('PAGEERROR', e.message)); await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/dev/ui.html?s=none`); await page.waitForFunction('window.__ready === true');
if (card) { // it has to say in the size of a stamp what this is: a tutorial that went wrong, and the price
  const [photo, total, part = '0,0,1'] = given, jpg = await page.evaluate(async ({ url, total, part }) => {
    const { slam, slamWidth } = await import('/src/ui/slam.ts'), { money } = await import('/src/ui/format.ts'), W = 1200, H = 675, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = c.getContext('2d'), p = new Image(); await (await import('/src/ui/fonts.ts')).loadFonts(); p.src = url; await p.decode();
    const [px, py, pw] = part.split(',').map(Number), k = W / (p.width * pw); x.imageSmoothingQuality = 'high'; x.drawImage(p, -px * p.width * k, -py * p.height * k, p.width * k, p.height * k);
    for (const [x0, y0, x1, y1, a] of [[0, 0, 620, 0, 0.42], [0, H, 0, 360, 0.62]]) { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, `rgba(3,9,22,${a})`); g.addColorStop(1, 'rgba(3,9,22,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
    const sum = money(+total), gold = { tabular: true, exact: true }; slam(x, 1, 'HOW TO LAND', 40, 126, 118, 'white', { exact: true }); slam(x, 1, 'A ROCKET', 40, 234.6, 118, 'white', { exact: true }); slam(x, 1, sum, 40, H - 92, 1116 / slamWidth(sum, gold), 'gold', gold); slam(x, 1, 'R.U.D.', W - 40, H - 26, 56, 'white', { align: 'right', exact: true }); // the lower left stays free: that is where X writes the title
    return c.toDataURL('image/jpeg', 0.88).split(',')[1];
  }, { url: `data:image/${/[^.]*$/.exec(photo)[0].replace('jpg', 'jpeg')};base64,${readFileSync(photo).toString('base64')}`, total, part }); writeFileSync(`${root}public/assets/og.jpg`, Buffer.from(jpg, 'base64')); console.log('og.jpg', Buffer.from(jpg, 'base64').length, 'bytes');
} else for (const [i, s] of SHEETS.entries()) {
  const url = `data:image/png;base64,${readFileSync(given[i]).toString('base64')}`;
  const r = await page.evaluate(async ({ w, h, kb, url }) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    const p = new Image(); p.src = url; await p.decode(); const k = Math.max(w / p.width, h / p.height); x.drawImage(p, (w - p.width * k) / 2, (h - p.height * k) / 2, p.width * k, p.height * k);
    const pack = async (q) => new Promise((ok) => c.toBlob(ok, 'image/webp', q)), b64 = (b) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.readAsDataURL(b); });
    let lo = 0.3, hi = 0.95, best = await pack(lo); for (let n = 0; n < 7; n++) { const q = (lo + hi) / 2, b = await pack(q); if (b.size <= kb * 1000) { lo = q; best = b; } else hi = q; }
    const t = Object.assign(document.createElement('canvas'), { width: 24, height: Math.round(24 * h / w) }), y = t.getContext('2d'); y.imageSmoothingQuality = 'high'; let from = c; for (let k = w / 2; k > 48; k /= 2) { const n = Object.assign(document.createElement('canvas'), { width: k, height: k * h / w }); n.getContext('2d').drawImage(from, 0, 0, n.width, n.height); from = n; } y.drawImage(from, 0, 0, t.width, t.height);
    return { data: await b64(best), quality: lo, thumb: await b64(await new Promise((ok) => t.toBlob(ok, 'image/webp', 0.6))) };
  }, { ...s, url });
  const out = bare(Buffer.from(r.data, 'base64')), thumb = bare(Buffer.from(r.thumb, 'base64')).toString('base64'); writeFileSync(`${root}public/assets/${s.file}.webp`, out); console.log(s.file, `${s.w}x${s.h}`, out.length, 'bytes, quality', r.quality.toFixed(2));
  if (s.file === 'poster') { const f = `${root}index.html`; writeFileSync(f, readFileSync(f, 'utf8').replace(/(#poster\{[^}]*url\(data:image\/webp;base64,)[^)]*/, `$1${thumb}`)); console.log('thumbnail', thumb.length, 'characters'); }
}
for (const f of made) rmSync(f, { force: true }); await browser.close(); await server.close(); rmSync(`${root}node_modules/.vite-${process.pid}`, { recursive: true, force: true }); process.exit(0);
