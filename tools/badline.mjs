/**
 * What becomes of the page on a bad line? A server of our own loses files the way a phone does when it changes cells, and every scene must end with a rocket that flies, by itself.
 *   node tools/badline.mjs [dist] [chromium|webkit] [scene ...]      about a minute; needs a finished build and Playwright
 */
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';

const args = process.argv.slice(2), dist = args[0] ?? 'dist', name = args[1] ?? 'chromium', only = args.slice(2); let pw; try { pw = createRequire(join(process.cwd(), 'x'))('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary' };
/** Scene: file, seconds since the page was asked for first, how often this file was asked for before -> 0 = fine, 1 = the connection breaks, 2 = nothing ever comes, or a status. */
const page = (f) => f === '/index.html', SCENES = {
  'everything lost in the first moment': { rule: (f, t) => +(!page(f) && t < 1.2) },
  'every file lost once': { rule: (f, t, n) => +(!page(f) && n < 1 + 1 /* the browser itself asks a second time on a connection it had */) },
  'no line for eight seconds, LAUNCH pressed': { rule: (f, t) => +(t > 0.05 && t < 8), launch: true },
  'only the code of the game lost': { rule: (f, t, n) => +(/\/game-/.test(f) && n < 2) },
  'too many requests, says the server': { rule: (f, t) => (!page(f) && t < 2.5 ? 429 : 0) },
  'a good line': { rule: () => 0 },
  'a slow line, 60 kB a second': { rule: () => 0, slow: 60 },
  'half a file': { rule: (f, t, n) => (/ship\.glb|day-2k|space3-|webp-/.test(f) && n < 1 ? 3 : 0) },
  'nothing comes for seventeen seconds': { rule: (f, t) => (!page(f) && t < 17 ? 2 : 0) },
};
/** One line for everybody: kB a second, small pieces, whoever asked first comes first (as far as a real line does that). */
const zipped = new Map(); let free = 0; const drip = async (r, data, rate) => { for (let i = 0; i < data.length && !r.destroyed; i += 8192) { const part = data.subarray(i, i + 8192), now = performance.now(), at = Math.max(now, free); free = at + part.length / rate; await wait(free - now); r.write(part); } r.end(); };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), browser = await pw[name].launch(name === 'chromium' ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } : {});
async function play(title, { rule, launch, slow }) {
  const asked = new Map(), times = new Map(); let t0 = 0, lost = 0, sent = 0; const server = createServer((q, r) => {
    let f = normalize(decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; const now = performance.now(); if (page(f)) t0 ||= now; const n = asked.get(f) ?? 0; asked.set(f, n + 1); times.set(f, [...(times.get(f) ?? []), ((now - t0) / 1000).toFixed(1)]); let how = 0, size = 0; try { size = statSync(join(dist, f)).size; how = rule(f, (now - t0) / 1000, n); } catch { how = 404; }
    const head = { 'content-type': MIME[extname(f)] ?? 'application/octet-stream', 'cache-control': 'max-age=600', 'content-length': size }; if (how) lost++;
    if (how === 1) q.socket.destroy(); else if (how === 2) return; else if (how === 3) { r.writeHead(200, head); createReadStream(join(dist, f), { end: size >> 1 }).on('data', (d) => r.write(d)).on('end', () => q.socket.destroy()); } else if (how) { r.writeHead(how); r.end(); } else { let d = readFileSync(join(dist, f)); if (/\.(js|css|html|json|wasm|svg)$/.test(f)) { d = zipped.get(f) ?? zipped.set(f, gzipSync(d, { level: 6 })).get(f); head['content-encoding'] = 'gzip'; head['content-length'] = d.length; } /* as GitHub Pages does it */ sent += d.length; r.writeHead(200, head); if (slow) drip(r, d, slow); else r.end(d); }
  }); await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const c = await browser.newContext({ viewport: { width: 390, height: 664 }, proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' } }), p = await c.newPage(), T = performance.now(), s = () => ((performance.now() - T) / 1000).toFixed(1); let loads = 0, said = new Set(), bad = 0, seen = 0 /* a failure is an event of its own, one look may come before it */; p.on('load', () => loads++);
  const look = () => p.evaluate(() => { const i = document.querySelector('#poster img'), b = document.getElementById('boot'); return { home: !!window.__home, launch: performance.getEntriesByName('rud:launch').length > 0, icon: !!i && i.complete && !i.naturalWidth && getComputedStyle(i).visibility !== 'hidden', poster: !!i?.naturalWidth, said: b?.className === 'dead' ? b.textContent.trim() : '', state: window.__rud?.game.state, waiting: window.__rud?.game.waiting, fatal: document.querySelector('.boot-in')?.textContent ?? '', styled: getComputedStyle(document.querySelector('.rud-ui') ?? document.body).position === 'absolute', fonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family + f.weight).length }; }).catch(() => null);
  let end = null, homeAt = '', launched = false, last = null; await p.goto(`http://127.0.0.1:${server.address().port}/?q=low`, { waitUntil: 'commit' }).catch(() => {});
  while (performance.now() - T < 75e3) { const l = await look(); if (l) { last = l; if (l.icon && ++seen > 1) bad++; else if (!l.icon) seen = 0; if (l.said) said.add(l.said); if (l.home && !homeAt) homeAt = s(); if (launch && !launched && +s() > 1) { launched = true; await p.click('#home .launch', { timeout: 2000 }).catch(() => (launched = false)); } if (l.fatal || (l.launch && l.poster && l.styled && l.fonts >= 7 && (!launch || l.state === 'flight'))) { end = l; break; } } await wait(150); }
  const ok = !!end && !end.fatal && !bad; console.log(`${ok ? 'ok  ' : 'BAD '} ${title}: home ${homeAt || '-'} s, LAUNCH ${end ? s() : '-'} s, ${loads} loads, ${lost} answers lost${slow || !lost ? `, ${(sent / 1e6).toFixed(1)} MB, more than once: ${[...times].filter(([, n]) => n.length > 1).map(([f, n]) => `${f.split('/').pop()} (${n.join(', ')} s)`).join(' ') || 'nothing'}` : ''}${bad ? `, broken picture shown ${bad}x` : ''}${said.size ? `, said: ${[...said].join(' / ')}` : ''}${ok ? '' : ` ${JSON.stringify(last)}`}`);
  await c.close(); server.closeAllConnections?.(); server.close(); return ok;
}
const list = Object.entries(SCENES).filter(([t]) => !only.length || only.some((o) => t.includes(o))), done = []; let next = 0; await Promise.all([0, 1, 2].map(async () => { while (next < list.length) { const [t, o] = list[next++]; done.push(await play(t, o)); } })); await browser.close(); process.exit(done.every(Boolean) ? 0 : 1);
