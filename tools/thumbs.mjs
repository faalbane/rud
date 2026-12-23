// A whole evening with two thumbs, on a finished build, as an iPhone in Safari's engine: LAUNCH, the start line, stick and BURN (also both at once), the way out, the crash with stick, crashbreaker and RETRY, the bill; upright and on its side.
//   npx vite build && node tools/thumbs.mjs [--browser webkit|chromium] [--dist dist] [--out folder for pictures] [--print pictures into the log]
// Fingers carry the numbers iPhones give them: random, in half of all sessions below zero. What a thumb did is read from the run's own record of inputs. Exit code 1 if anything is wrong.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { serve } from './serve.mjs';

const { values: o } = parseArgs({ options: { browser: { type: 'string', default: 'webkit' }, dist: { type: 'string', default: 'dist' }, out: { type: 'string', default: 'node_modules/.thumbs' }, print: { type: 'boolean', default: false }, device: { type: 'string', default: 'iPhone 15 Pro' } } });
const pw = (() => { for (const base of [join(process.cwd(), 'pw'), process.cwd(), '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('playwright is not installed here'); })();
const site = await serve(resolve(o.dist)), T0 = Date.now(), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)); let bad = 0, asked = 0; mkdirSync(o.out, { recursive: true });
const browser = await pw[o.browser].launch({ args: o.browser === 'chromium' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [] });

for (const side of [false, true]) {
  const name = side ? 'on its side' : 'upright', ok = (good, what) => { asked++; if (!good) bad++; console.log(`${((Date.now() - T0) / 1000).toFixed(0).padStart(4)}s ${good ? ' ok ' : ' BAD'} ${name}: ${what}`); return good; };
  const cx = await browser.newContext({ ...pw.devices[o.device + (side ? ' landscape' : '')], deviceScaleFactor: 1 }), p = await cx.newPage(), errors = []; p.setDefaultTimeout(90_000);
  await cx.route((u) => !/^(localhost|127\.0\.0\.1)$/.test(new URL(u).hostname), (r) => r.abort()); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load|due to access control|raw\.github|firebase/i.test(m.text())) errors.push(m.text().slice(0, 300)); });
  await p.addInitScript(() => { const said = (window.__session = []); let t = 'auto'; try { Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { get type() { return t; }, set type(v) { said.push(v); t = v; } } }); } catch { /* it is what it is */ } });
  const pic = async (n) => { const f = `thumbs-${side ? 'side' : 'up'}-${n}.png`, b = await p.screenshot({ timeout: 120_000 }).catch(() => null); if (!b) return; writeFileSync(join(o.out, f), b); if (o.print) console.log(`PIC-BEGIN ${f}\nPIC-DATA ${b.toString('base64').replace(/(.{4000})/g, '$1\nPIC-DATA ')}\nPIC-END ${f}`); };
  const look = () => p.evaluate(() => { const g = window.__rud.game, s = window.__rud.state(), k = g.input.pad, sim = g.s?.sim, F = sim?.frames ?? []; return { state: s.state, screen: s.screen, phase: s.phase, step: s.step ?? -1, total: s.total, waiting: g.waiting, burn: k.burn, stick: k.stick.active, crashed: k.crashed, quit: k.quit, retry: k.retry, fuel: sim?.rocket?.fuel, ready: sim?.boomReady, booms: sim?.boomsUsed, sound: g.audio?.ctx.state, session: window.__session, n: F.length, last: F.slice(-6).map((f) => ({ sx: f.sx, sy: f.sy, burn: f.burn, boom: f.boom })) }; });
  const until = async (what, js, ms = 60_000, arg) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(js, arg).catch(() => false)) return ok(true, what); await sleep(100); } return ok(false, `${what} (waited ${ms / 1000} s: ${JSON.stringify(await look().catch(() => null))})`); };
  const finger = (type, x, y, id) => p.evaluate(([type, x, y, id]) => { const e = document.elementFromPoint(x, y) ?? document.body; e.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: id, pointerType: 'touch', isPrimary: false, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 })); }, [type, x, y, id]);
  const tap = async (x, y) => { await finger('pointerdown', x, y, -91234567); await sleep(60); await finger('pointerup', x, y, -91234567); };
  /** Holds until the run has recorded n more inputs, and returns those. */
  const during = async (n, ms = 45_000) => { const a = await p.evaluate(() => window.__rud.game.s.sim.frames.length); const t = Date.now(); while (Date.now() - t < ms && (await p.evaluate(() => window.__rud.game.s.sim.frames.length)) < a + n) await sleep(80); return p.evaluate((a) => window.__rud.game.s.sim.frames.slice(a).map((f) => ({ sx: f.sx, sy: f.sy, burn: f.burn, boom: f.boom })), a); };
  try {
    await p.goto(`${site.url}/?q=low`); await until('LAUNCH works', () => window.__ready === true && !!window.__rud?.game, 120_000); const { width: w, height: h } = p.viewportSize(); await pic('home');
    // the start line
    await p.locator('.launch').first().tap(); await until('a tap on LAUNCH: the flight is there', () => window.__rud.state().state === 'flight'); await sleep(2500); let s = await look(); ok(s.step <= 0 && s.waiting, `nothing moves before the first touch (step ${s.step})`); ok(s.sound === 'running', `the sound is on (${s.sound})`); if (o.browser === 'webkit') ok(s.session?.at(-1) === 'playback', `the ring switch does not silence it (${s.session})`); await pic('line');
    // BURN
    await finger('pointerdown', w - 80, h - 92, -1737719093); let f = await during(8); s = await look(); ok(s.burn && f.length > 3 && f.slice(2).every((q) => q.burn), `a thumb on BURN burns (${f.map((q) => +q.burn).join('')})`); ok(s.step > 0, `and starts the run (step ${s.step})`);
    // stick, with BURN still held
    await finger('pointerdown', 90, h - 100, -551902233); await finger('pointermove', 90 + 50, h - 100, -551902233); f = await during(8); ok(f.slice(-3).every((q) => q.sx > 4 && q.burn), `the other thumb steers right at the same time (${f.map((q) => q.sx).join(' ')})`); await pic('burn');
    await finger('pointermove', 90 - 60, h - 100, -551902233); f = await during(6); ok(f.slice(-2).every((q) => q.sx < -4), `and left (${f.map((q) => q.sx).join(' ')})`); await finger('pointermove', 90, h - 100 - 70, -551902233); f = await during(6); ok(f.slice(-2).every((q) => q.sy > 4), `up is up (${f.map((q) => q.sy).join(' ')})`);
    await finger('pointerup', 90, h - 170, -551902233); await finger('pointerup', w - 80, h - 92, -1737719093); f = await during(6); ok(f.slice(-2).every((q) => !q.burn && !q.sx && !q.sy), `let go: nothing burns, nothing steers (${JSON.stringify(f.at(-1))})`);
    // the way out, and in again
    s = await look(); if (ok(!!s.quit, 'there is a way out')) { await p.touchscreen.tap(s.quit.x + s.quit.w / 2, s.quit.y + s.quit.h / 2); await until('it leads to the opening screen', () => window.__rud.state().state === 'home', 20_000); }
    // a crash: the machine flies there, from the hit on it is thumbs only
    await p.evaluate(async () => { const r = window.__rud; await r.all(2); r.dropIn(2); r.until('crash'); r.game.autopilot = null; }); await until('after the hit the controls know that there has been a crash', () => window.__rud.game.input.pad.crashed === true, 30_000); await pic('crash');
    await finger('pointerdown', 90, h - 100, 1203377); await finger('pointermove', 90 + 60, h - 100, 1203377); f = await during(6); ok(f.slice(-2).every((q) => q.sx === 7), `the stick shoves the wreck (${f.map((q) => q.sx).join(' ')})`); await finger('pointerup', 150, h - 100, 1203377);
    await p.evaluate(() => { window.__rud.until((q) => q.boomReady || q.phase === 'settled'); }); s = await look(); if (ok(s.ready, 'the crashbreaker is ready')) { const was = s.booms; await sleep(700); await finger('pointerdown', w - 80, h - 92, -77120455); await sleep(150); await finger('pointerup', w - 80, h - 92, -77120455); await until('a thumb on it sets it off', (n) => (window.__rud.game.s.sim.boomsUsed ?? 0) > n, 30_000, was); await pic('boom'); }
    await until('RETRY is offered', () => !!window.__rud.game.input.pad.retry, 40_000); s = await look(); if (s.retry) { await p.evaluate(() => { window.__old = window.__rud.game.s; }); await tap(s.retry.x + s.retry.w / 2, s.retry.y + s.retry.h / 2); await until('a tap on RETRY: a new run at the start line', () => { const g = window.__rud.game; return g.s !== window.__old && window.__rud.state().state === 'flight' && window.__rud.state().step < 200; }, 30_000); await pic('again'); }
    // the bill
    await p.evaluate(() => { const r = window.__rud; r.dropIn(2); r.until('crash'); r.game.autopilot = null; r.until('invoice'); r.skip(1.5); window.__old = r.game.s; }); await until('the bill is there', () => window.__rud.state().state === 'invoice', 60_000); await sleep(1500); await pic('bill');
    const again = p.locator('#ui button:visible', { hasText: 'RETRY' }).first(); ok(await again.isVisible().catch(() => false), 'with a RETRY'); await again.tap({ timeout: 40_000 }).catch((e) => ok(false, `RETRY on the bill cannot be tapped: ${e.message.split('\n')[0]}`)); await until('it starts a new run', () => window.__rud.game.s !== window.__old && window.__rud.state().state === 'flight', 40_000);
  } catch (e) { ok(false, `stopped: ${String(e.message ?? e).split('\n')[0]}`); await pic('stopped'); }
  ok(!errors.length, errors.length ? `errors: ${[...new Set(errors)].slice(0, 5).join(' | ')}` : 'no errors'); await cx.close();
}
await browser.close(); await site.close(); console.log(`${asked - bad} of ${asked} as they should be`); process.exit(bad ? 1 : 0);
