// The photo studio: takes pictures of dev pages (or of the whole game) on a real graphics chip and says what each part of the picture costs there.
// Meant for GitHub's Mac runners (.github/workflows/studio.yml), works anywhere, slowly without a graphics card.
//
//   node tools/studio.mjs [--shots tools/studio.json | --json '[...]'] [--part 1/3] [--out studio] [--browser chrome|chromium|webkit] [--log-pictures]
//
// The list: [{ "page": "/dev/place.html?p=2&q=high&light=crisp&v=none", "w": 1440, "h": 789, "dpr": 2, "shots": [{ "name": "street", "eval": "cam(3,3.2,214, -14,4,120, 62)", "cost": true }] }]
//   eval   runs in the page before the picture and may be async;  cost   afterwards: GPU milliseconds of the picture and of every module in it (dev/place.html)
// Pictures land in --out and, with --log-pictures, in the log as text: node tools/mac-probe.mjs --unpack job.log --out dir
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({ options: Object.fromEntries([...['shots', 'json', 'part', 'out', 'browser', 'port', 'limit', 'root', 'before'].map((k) => [k, { type: 'string' }]), ['log-pictures', { type: 'boolean' }], ['headed', { type: 'boolean' }], ['png', { type: 'boolean' }]]) }), root = resolve(o.root ?? join(dirname(fileURLToPath(import.meta.url)), '..')); // --root: another working copy, --before: a line that runs in the page ahead of every eval (both for tools/lab/pair.mjs)
const T0 = Date.now(), say = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1).padStart(6)}s]`, ...a), out = resolve(o.out ?? 'studio'), port = +(o.port ?? 5199), LIMIT = +(o.limit ?? 540) * 1000; mkdirSync(out, { recursive: true });
let list = JSON.parse(o.json || readFileSync(o.shots ?? join(root, 'tools/studio.json'), 'utf8'));
if (o.part) { const [i, n] = o.part.split('/').map(Number), load = Array(n).fill(0), mine = []; for (const p of [...list].sort((a, b) => b.shots.length - a.shots.length)) { const k = load.indexOf(Math.min(...load)); load[k] += p.shots.length + 2; if (k === i - 1) mine.push(p); } list = mine; }
const need = createRequire(join(root, 'package.json')), pw = (() => { for (const f of [() => need('playwright'), () => createRequire(join(process.cwd(), 'x.js'))('playwright'), () => createRequire(join(process.cwd(), 'pw/x.js'))('playwright'), () => createRequire(join(execSync('npm root -g').toString().trim(), 'x.js'))('playwright')]) try { return f(); } catch { /* next */ } throw new Error('no playwright here'); })();
const { createServer } = await import(need.resolve('vite').replace(/index\.cjs$/, 'dist/node/index.js')), server = await createServer({ root, logLevel: 'error', ...(o.root && { cacheDir: join(root, `node_modules/.vite-${port}`) }), server: { port, strictPort: true, hmr: false, watch: null, ...(o.root && { fs: { strict: false } }) } }); await server.listen(); say('dev server up');
const mac = platform() === 'darwin', kind = o.browser ?? 'chrome', engine = kind === 'webkit' ? pw.webkit : pw.chromium, args = kind === 'webkit' ? [] : ['--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--force-color-profile=srgb', ...(mac ? ['--use-gl=angle', '--use-angle=metal', '--enable-gpu'] : platform() === 'linux' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])];
const browser = await engine.launch({ headless: !o.headed, args, ...(kind === 'chrome' && mac ? { channel: 'chrome' } : {}) }); say(kind, browser.version());

/** In the page: what a frame costs on the card, all in all and module by module. */
const measure = async () => {
  const { E, ctx, mods } = window; if (!E || !mods) return null; const gl = E.renderer.getContext(), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const time = (n) => { for (let i = 0; i < 2; i++) E.render({ ...ctx, realDt: 1 / 60 }); wait(); const t = performance.now(); for (let i = 0; i < n; i++) { E.shadowDirty = true; E.render({ ...ctx, realDt: 1 / 60 }); } wait(); return (performance.now() - t) / n; };
  const med = (f) => { const a = [f(), f(), f()].sort((x, y) => x - y); return a[1]; }, n = Math.max(3, Math.min(20, Math.round(250 / time(2)))), all = med(() => time(n)), r = { all: +all.toFixed(1), size: `${E.stats.w}x${E.stats.h}`, triangles: E.stats.triangles, calls: E.stats.calls };
  for (const [k, m] of Object.entries(mods)) { if (!m.object.visible) continue; m.object.visible = false; r[k] = +(all - med(() => time(n))).toFixed(1); m.object.visible = true; await new Promise((ok) => setTimeout(ok)); } window.frame?.(0); return r;
};
let failed = 0; const table = [];
for (const p of list) {
  if (Date.now() - T0 > LIMIT) { say(`out of time, skipped: ${p.page}`); failed++; continue; }
  const cx = await browser.newContext({ viewport: { width: p.w ?? 1440, height: p.h ?? 789 }, deviceScaleFactor: p.dpr ?? 2, isMobile: !!p.phone && kind !== 'webkit', hasTouch: !!p.phone }), page = await cx.newPage(); let broke; const dead = new Promise((_, no) => { broke = no; }); dead.catch(() => 0); page.on('pageerror', (e) => { say('PAGE ERROR', String(e.stack ?? e).slice(0, 600)); setTimeout(() => broke(new Error('the page broke before it was ready')), 12000); }); page.on('console', (m) => { const t = m.text(); if (/FAILED|missing|ready|error|studio/i.test(t) || m.type() === 'error') say('page:', t.replace(/\s*\n\s*/g, ' | ').slice(0, 900)); });
  await cx.route((u) => !/^(localhost|127\.0\.0\.1)$/.test(new URL(u).hostname), (r) => r.abort()); // nothing leaves the machine
  try {
    const t = Date.now(); await page.goto(`http://localhost:${port}${p.page}`, { waitUntil: 'commit', timeout: 60000 }); await Promise.race([dead, page.waitForFunction(p.ready ?? 'window.__ready === true', null, { timeout: 240000, polling: 100 })]); say(`${p.page} ready in ${((Date.now() - t) / 1000).toFixed(1)} s`);
    for (const s of p.shots) {
      if (Date.now() - T0 > LIMIT) { say('out of time, skipped:', s.name); failed++; continue; }
      try {
        const t1 = Date.now(); if (s.eval) { const back = await page.evaluate(`(async () => { ${o.before ?? ''} ${/\breturn\b|;/.test(s.eval) ? s.eval : `return ${s.eval}`} })()`); if (s.say) say(s.name, JSON.stringify(back)?.slice(0, 1500)); } await page.waitForTimeout(s.wait ?? 60);
        const sheet = o.png ? '' : await page.evaluate(() => { const c = document.getElementById('sheet'), u = c?.toDataURL('image/webp', 0.88) ?? ''; return u.startsWith('data:image/webp') ? u : ''; }); // a contact sheet is a canvas already, and may be larger than the window
        const png = sheet ? null : await page.screenshot({ type: 'png', timeout: 60000 }), url = sheet ? sheet : o.png ? '' : await page.evaluate(async (b) => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob()), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.88); }, png.toString('base64')).catch(() => '');
        const webp = url.startsWith('data:image/webp'), buf = webp ? Buffer.from(url.split(',')[1], 'base64') : png, file = `${s.name}.${webp ? 'webp' : 'png'}`; writeFileSync(join(out, file), buf); say(`${file} ${Math.round(buf.length / 1024)} KB, ${((Date.now() - t1) / 1000).toFixed(1)} s`);
        if (s.cost) { const c = await page.evaluate(measure); say('cost', s.name, JSON.stringify(c)); if (c) table.push({ shot: s.name, ...c }); }
        if (o['log-pictures']) { const b = buf.toString('base64'), lines = [`PIC-BEGIN ${file}`]; for (let i = 0; i < b.length; i += 4000) lines.push('PIC-DATA ' + b.slice(i, i + 4000)); lines.push(`PIC-END ${file}`); await new Promise((ok) => process.stdout.write(lines.join('\n') + '\n', ok)); }
      } catch (e) { failed++; say('FAILED', s.name, String(e.message ?? e).slice(0, 400)); }
    }
    const pr = await page.evaluate(() => window.programs?.()).catch(() => null); if (pr) say('programs', JSON.stringify(pr));
  } catch (e) { failed++; say('FAILED', p.page, String(e.message ?? e).slice(0, 400)); }
  await cx.close();
}
if (table.length) { say('GPU milliseconds per frame; a module = what the frame gets faster without it'); for (const r of table) console.log(Object.entries(r).map(([k, v]) => `${k} ${v}`).join(' | ')); }
await browser.close(); await server.close(); say(failed ? `${failed} things did not work` : 'all done'); process.exit(failed ? 1 : 0);
