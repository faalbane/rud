// Does the worker that counts the crash (src/twin) do it unnoticed? The finished build, in real time, in real browsers, with real keys and with recorded runs; whatever comes out is flown again here, step by step, and has to cost the same.
//   npx vite build && node --import tsx tools/twin.mjs [--dist dist] [--browsers chromium,webkit,firefox] [--runs "the Moon,the sea" | all | none] [--drag 4] [--keys no] [--phone] [--pictures]
//     --drag 4: the worker is four times slower than he is; 0: nobody is hired, to compare with     --keys no: only the recorded runs     --phone: the size of one     --pictures: half a second after the hit and at the bill, into the log (tools/mac-probe.mjs --unpack)
//     --card: only small draws are drawn, for machines without a graphics card (as a rule on everything but a Mac): there a picture would take a second, and this is about the page's own work
// Recorded runs are flown in the live loop by somebody who presses the same keys at the same steps: the flight without drawing, the last second of it and everything after it as a player sees it.
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { recorded } from '../scripts/same.ts';
import { decodeReplay, initPhysics, runReplay } from '../src/sim/sim.ts';
import { serve } from './serve.mjs';

const S = (d) => ({ type: 'string', default: d }), B = { type: 'boolean', default: false }, here = dirname(fileURLToPath(import.meta.url)), mac = process.platform === 'darwin', win = process.platform === 'win32';
const { values: o } = parseArgs({ options: { dist: S('dist'), browsers: S('chromium,webkit,firefox'), runs: S('the end, by land;the end, by Moon;the Moon;the sea;the desert;the ring, downtown;the reactor;a small child'), drag: S('1'), keys: S('yes'), film: S('yes'), phone: B, pictures: B, headless: B, card: { type: 'boolean', default: !mac } } });
const pw = (() => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), here, '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('no playwright'); })();
const T0 = Date.now(), say = (...x) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0).padStart(4)}s]`, ...x), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)); await initPhysics(); let bad = 0;
const pack = (name, bytes) => { const b = bytes.toString('base64'); console.log(`PIC-BEGIN ${name}`); for (let i = 0; i < b.length; i += 4000) console.log(`PIC-DATA ${b.slice(i, i + 4000)}`); console.log(`PIC-END ${name}`); };
const all = recorded().runs, picked = o.runs === 'none' ? [] : o.runs === 'all' ? all : o.runs.split(';').map((n) => all.find((r) => r.name === n.trim()) ?? (() => { throw new Error(`no run called ${n}`); })());

/** In the page: every picture of a crash, and who has counted it. Self-contained. */
function watcher(card) {
  if (card) { // see tools/lab/phone.mjs
    const G = WebGL2RenderingContext.prototype, view = G.viewport, get = G.getExtension; let area = 0; G.viewport = function (x, y, w, h) { area = w * h; return view.call(this, x, y, w, h); };
    const wrap = (O, k) => { const f = O[k]; if (f) O[k] = function (...a) { if (area <= 4096) f.apply(this, a); }; }; for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) wrap(G, k);
    G.getExtension = function (n) { const x = get.call(this, n); if (n === 'WEBGL_multi_draw' && x && !x.__w) { x.__w = true; for (const k of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) wrap(x, k); } return x; };
  }
  const R = (window.__seen = { rows: [], hands: [], errors: [] }); addEventListener('error', (e) => R.errors.push(String(e.message))); addEventListener('unhandledrejection', (e) => R.errors.push(`unhandled: ${e.reason?.message ?? e.reason}`)); for (const k of ['error', 'warn']) { const f = console[k].bind(console); console[k] = (...x) => { R.errors.push(`${k}: ${x.map((v) => v?.message ?? String(v)).join(' ')}`.slice(0, 300)); f(...x); }; }
  let last = 0, was = -1, sim = null; const f = (t) => { requestAnimationFrame(f); const g = window.__rud?.game, s = g?.s; if (s && s.sim.sinceImpact >= 0 && !g.clip) { if (last) R.rows.push([t - last, s.sim === sim ? s.sim.step - was : 0, s.sim.phase === 'settled' ? 1 : 0, s.sim.timeScale, g.times.own ?? 0, s.alpha]); was = s.sim.step; sim = s.sim; last = t; for (const h of R.hands) if (!h[2] && s.sim.step > h[0]) h[2] = t; } else last = 0; }; requestAnimationFrame(f);
}

for (const name of o.browsers.split(',')) {
  const blink = name === 'chromium' || name === 'chrome', args = blink ? ['--use-gl=angle', `--use-angle=${mac ? 'metal' : win ? 'd3d11-warp' : 'swiftshader'}`, '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...(mac || win ? [] : ['--enable-unsafe-swiftshader'])] : [];
  const server = await serve(resolve(o.dist)), browser = await pw[blink ? 'chromium' : name].launch({ ...(name === 'chrome' && { channel: 'chrome' }), headless: o.headless || !mac || name !== 'chrome', args, ...(name === 'firefox' && { firefoxUserPrefs: { 'webgl.force-enabled': true, 'media.autoplay.default': 0 } }) }), oops = [];
  try {
    const ctx = await browser.newContext(o.phone ? { viewport: { width: 430, height: 745 }, deviceScaleFactor: 2 } : { viewport: { width: 960, height: 540 } }), page = await ctx.newPage(); page.setDefaultTimeout(120_000); await ctx.route((u) => !u.href.startsWith(server.url) && u.protocol.startsWith('http'), (r) => r.abort()); await ctx.addInitScript(watcher, o.card); page.on('pageerror', (e) => oops.push(String(e.message)));
    const is = (js, a) => page.evaluate(js, a), until = async (what, js, a, ms = 90_000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await is(js, a).catch(() => false)) return true; await sleep(60); } throw new Error(`waited ${ms / 1000} s for ${what}: ${JSON.stringify(await is(() => window.__rud.state()).catch(() => 'no answer')).slice(0, 700)}`); };
    await page.goto(`${server.url}/?q=low&twin=${+o.drag > 1 ? o.drag : +o.drag ? 'yes' : 'no'}`, { waitUntil: 'commit' }); await until('LAUNCH', () => window.__ready === true && !!window.__rud?.game, null, 180_000); await until('everything', () => window.__rud.stage.ready >= 0 && window.__rud.stage.work.open.length < 3, null, 240_000).catch((e) => say(name, e.message)); say(`${name} ${browser.version()}: everything is built`);

    /** What the page says about the run that has just ended, flown again. */
    const check = async (what, want) => {
      const r = await is(() => { const g = window.__rud.game, W = window.__seen, rows = W.rows.splice(0), hands = W.hands.splice(0), errors = W.errors.splice(0); return { total: g.summary?.total, code: g.summary?.code, lines: g.summary?.ledger.reduce((a, b) => a + b.value, 0), damage: g.summary?.damage, twin: window.__rud.state().twin, rows, hands, errors }; });
      const again = r.code ? runReplay(r.code) : { ok: false, score: 0 }, run = r.rows.filter((x) => !x[2] && x[3] > 0.5), d = r.rows.map((x) => x[0]).sort((a, b) => a - b), beat = d[d.length >> 1] || 16.7, held = run.filter((x) => x[1] === 0).length, most = Math.max(0, ...run.map((x) => x[1])), out = [];
      if (!again.ok || again.score !== r.total) out.push(`$${r.total} here, $${again.score} flown again`); if (want !== undefined && r.total !== want) out.push(`$${r.total} instead of $${want}`); if (r.lines !== r.damage) out.push(`a bill of ${r.lines} for ${r.damage}`); if (+o.drag && !r.twin?.diary.some((x) => /^took over/.test(x))) out.push('he never took over'); for (const e of r.errors) if (!/favicon|net::|Failed to load|NetworkError|Load failed|due to access control/.test(e)) out.push(e);
      bad += out.length ? 1 : 0; const lag = r.hands.filter((h) => h[2]).map((h) => h[2] - h[1]).sort((a, b) => a - b);
      say(`  ${out.length ? 'BAD ' : 'good'} ${what.padEnd(26)} $${r.total}; ${run.length} pictures at full speed, ${beat.toFixed(1)} ms each as a rule, ${held} showed the world of the last one again, ${most} steps at most${lag.length ? `, hands to picture ${lag[lag.length >> 1].toFixed(0)} ms` : ''}; ${JSON.stringify({ ...r.twin, diary: r.twin?.diary.splice(-3) })}${out.length ? `\n         ${out.join('\n         ')}` : ''}`);
    };
    const pic = async (n) => { if (o.pictures) pack(`${name}-${n.replace(/\W+/g, '-')}.png`, await page.screenshot({ timeout: 60_000 })); };
    const hit = () => until('the hit', () => (window.__rud.game.s?.sim.sinceImpact ?? -1) >= 0), bill = async () => { await until('the tour', () => ['tour', 'invoice'].includes(window.__rud.game.state)); const t = Date.now(); while (Date.now() - t < 60_000 && (await is(() => window.__rud.game.state)) !== 'invoice') { await is(() => window.__rud.game.skipTour()); await sleep(120); } await until('the bill', () => window.__rud.game.state === 'invoice', null, 5000); };
    const K = page.keyboard, hold = async (k, ms) => { await K.down(k); await sleep(ms); await K.up(k); }, drop = (n) => is((p) => { const g = window.__rud.game; g.autopilot = null; g.dropIn(p); }, n);
    /** Somebody plays: a little steering on the way down, then shoves the wreck about and hammers the crashbreaker. */
    const play = async (ms) => { const t = Date.now(), keys = ['ArrowUp', 'ArrowLeft', 'ArrowUp', 'ArrowRight']; for (let i = 0; Date.now() - t < ms && (await is(() => window.__rud.game.state)) === 'crash'; i++) { await hold(keys[i % 4], 260); if (await is(() => window.__rud.game.s?.sim.boomReady)) await K.press('Space'); } };

    if (o.keys !== 'no') {
      await drop(2); await hold('ArrowDown', 500); await hold('ArrowRight', 300); await hold('ArrowDown', 700); await hit(); await sleep(500); await pic('hit'); await play(40_000); await bill(); await pic('bill'); await check('keys: New York');
      await drop(3); await hold('ArrowDown', 900); await hit(); await play(1500); say(`  RETRY in the middle, he ${(await is(() => window.__rud.state().twin.is))}`); await K.press('KeyR'); await sleep(400); await hold('ArrowDown', 900); await hit(); await play(40_000); await bill(); await check('keys: RETRY in the middle');
      await drop(6); await hold('ArrowDown', 900); await hit(); await play(1200); await K.press('Escape'); await until('home', () => window.__rud.game.state === 'home'); await sleep(700); await drop(7); await hold('ArrowDown', 900); await hit(); await play(1500);
      // Another tab: the page is told that it is hidden, gets no pictures for two seconds, and comes back.
      await is(async () => { const hide = (v) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }; hide(true); await new Promise((ok) => setTimeout(ok, 2000)); hide(false); }); await play(40_000); await bill(); await check('keys: home, Tokyo, a nap');
      if (o.film === 'yes') { await is(() => { const g = window.__rud.game, m = g.summary; g.rewatch({ code: m.code, name: m.name, total: m.total }); }); await hit(); await sleep(400); await pic('film'); await until('the end of the film', () => window.__rud.game.state === 'invoice'); const f = await is(() => ({ total: window.__rud.game.s.sim.total, want: window.__rud.game.summary.total, twin: window.__rud.state().twin, errors: window.__seen.errors.splice(0) })); if (f.total !== f.want) bad++; say(`  ${f.total === f.want ? 'good' : 'BAD '} its film                   $${f.total}; ${JSON.stringify({ ...f.twin, diary: f.twin?.diary.splice(-2) })} ${f.errors.join(' | ')}`); }
    }
    for (const t of picked) {
      const r = decodeReplay(t.code); await is(() => { window.__seen.rows.length = window.__seen.hands.length = 0; window.__seen.errors.length = 0; });
      await is(async ([start, frames, place]) => {
        const g = window.__rud.game, W = window.__seen; let k = 0; g.autopilot = (s) => { const f = frames[k++] ?? { sx: 0, sy: 0, burn: false, boom: false }; if (s.sinceImpact >= 0 && W.hands.length < 200) W.hands.push([(k - 1) * 3, performance.now(), 0]); return { ...f }; }; g.go(start); if (place > 0) await g.stage.finish(place);
        window.__rud.until((s) => (s.phase === 'approach' && s.rocket.pos[1] < 900) || s.sinceImpact >= 0 || s.phase === 'settled' || (s.world === 'moon' && s.rocket.pos[1] < 2500), 1 / 20, 9000);
      }, [r.start, r.frames, t.place]);
      await bill(); await check(`${t.name}`, t.total);
    }
  } catch (e) { bad++; say(`  BAD  ${name}: ${e.message}`); } finally { if (oops.length) { bad++; say('  page errors:', [...new Set(oops)].join(' | ').slice(0, 600)); } await browser.close().catch(() => {}); await server.close(); }
}
say(bad ? `${bad} bad` : 'all good'); process.exit(bad ? 1 : 0);
