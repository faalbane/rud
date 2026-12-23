// Everything that can go wrong for a visitor, tried on a finished build in real browsers. Nothing leaves the machine: the referee's files and the database are stand-ins.
//   npx vite build && node tools/trouble.mjs [--browser chromium,firefox,webkit,chrome,msedge] [--case start,lost] [--not clip] [--dist dist] [--out folder for pictures] [--print pictures into the log]
// Prints one line per thing checked, exit code 1 if anything is wrong. On GitHub's machines: anywhere.yml with build = yes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { arch, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { inflateSync } from 'node:zlib';
import { tsImport } from 'tsx/esm/api';
import { startDatabase } from '../tests/database.ts';
import { serve } from './serve.mjs';

const { values: o } = parseArgs({ options: { browser: { type: 'string', default: 'chromium' }, case: { type: 'string', default: '' }, not: { type: 'string', default: '' }, dist: { type: 'string', default: 'dist' }, out: { type: 'string', default: '' }, print: { type: 'boolean', default: false }, headed: { type: 'boolean', default: false }, q: { type: 'string', default: 'low' } } });
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = o.out || join(root, 'node_modules/.trouble'); mkdirSync(out, { recursive: true });
const pw = (() => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), root, '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('playwright is not installed here'); })();
const site = await serve(resolve(o.dist)), RUNS = JSON.parse(readFileSync(join(root, 'tests/fixtures/runs.json'), 'utf8')).runs, tape = (name) => RUNS.find((r) => r.name === name) ?? RUNS[0];
const OLD = JSON.parse(readFileSync(join(root, 'tests/fixtures/old-links.json'), 'utf8'));

/** Mean and spread of the brightness of a screenshot, 0 to 255: a black page has neither. */
function look(png) {
  let at = 8, w = 0, h = 0, ch = 4; const parts = []; while (at < png.length) { const n = png.readUInt32BE(at), t = png.toString('latin1', at + 4, at + 8), d = png.subarray(at + 8, at + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ch = d[9] === 6 ? 4 : 3; } else if (t === 'IDAT') parts.push(d); at += n + 12; }
  const raw = inflateSync(Buffer.concat(parts)), row = w * ch, px = Buffer.alloc(row * h); let sum = 0, sq = 0, n = 0; const tones = new Set();
  for (let y = 0; y < h; y++) { const f = raw[y * (row + 1)]; for (let x = 0; x < row; x++) { const v = raw[y * (row + 1) + 1 + x], a = x >= ch ? px[y * row + x - ch] : 0, b = y ? px[(y - 1) * row + x] : 0, c = x >= ch && y ? px[(y - 1) * row + x - ch] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); px[y * row + x] = v + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]; } }
  for (let i = 0; i < px.length; i += ch * 7) { const l = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; sum += l; sq += l * l; n++; tones.add((px[i] >> 4) * 256 + (px[i + 1] >> 4) * 16 + (px[i + 2] >> 4)); } const mean = sum / n; return { mean: Math.round(mean), spread: Math.round(Math.sqrt(sq / n - mean * mean)), tones: tones.size, w, h };
}

/** What a finished clip holds, read here and not by the browser that made it. */
async function reel(bytes) {
  const { ALL_FORMATS, BufferSource, Input } = await import('mediabunny'), f = new Input({ formats: ALL_FORMATS, source: new BufferSource(bytes) }), v = await f.getPrimaryVideoTrack(), a = await f.getPrimaryAudioTrack(), n = await v.computePacketStats();
  return { video: await v.getCodecParameterString(), w: v.displayWidth, h: v.displayHeight, pictures: n.packetCount, seconds: +(await v.computeDuration()).toFixed(1), mbit: +(n.averageBitrate / 1e6).toFixed(1), audio: a && await a.getCodecParameterString(), sound: a ? +(await a.computeDuration()).toFixed(1) : 0 };
}

/** One visitor: a browser context of his own, his page, what he complains about, and what the world answers him. */
class Visitor {
  constructor(name, browser, say) { this.name = name; this.browser = browser; this.say = say; this.errors = []; this.asked = []; this.files = {}; }
  async open(path = '/', { init, context = {}, wait = true, hold } = {}) {
    if (!this.ctx) {
      this.db ??= await startDatabase(); this.ctx = await this.browser.newContext({ viewport: { width: 560, height: 350 }, acceptDownloads: true, ...context }); this.ctx.setDefaultTimeout(60_000);
      await this.ctx.route(/raw\.githubusercontent\.com/, (r) => { const f = this.files[r.request().url().split('/').pop()]; this.asked.push(r.request().url()); return this.down ? r.abort() : r.fulfill(f ? { status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(f) } : { status: 404, headers: { 'access-control-allow-origin': '*' }, body: '404: Not Found' }); });
      await this.ctx.route(/firebaseio\.com/, async (r) => { const q = r.request(), u = new URL(q.url()); this.asked.push(`${q.method()} ${u.pathname}${u.search}`); if (this.down) return r.abort(); const a = await fetch(this.db.url.slice(0, -1) + u.pathname + u.search, { method: q.method(), body: q.postData() ?? undefined }), body = await a.text(); return r.fulfill({ status: a.status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body }); });
      if (hold) await hold(this.ctx); await this.ctx.addInitScript(() => {
        window.__told = []; addEventListener('securitypolicyviolation', (e) => window.__told.push(`policy: ${e.violatedDirective} ${e.blockedURI}`)); const P = window.WebGL2RenderingContext?.prototype; if (!P) return; // and whether every program of ours could be built here
        const made = (window.__programs = []), names = new WeakMap(), source = P.shaderSource, attach = P.attachShader, link = P.linkProgram, gone = P.deleteProgram; P.shaderSource = function (s, t) { names.set(s, /SHADER_NAME (\S+)/.exec(t)?.[1] ?? t.slice(-160).replace(/\s+/g, ' ')); return source.call(this, s, t); }; P.attachShader = function (p, s) { names.set(p, names.get(s) ?? '?'); return attach.call(this, p, s); };
        P.linkProgram = function (p) { made.push({ gl: this, p, name: names.get(p) }); return link.call(this, p); }; P.deleteProgram = function (p) { const i = made.findIndex((m) => m.p === p); if (i >= 0) made.splice(i, 1); return gone.call(this, p); };
      }); if (init) await this.ctx.addInitScript(init);
    }
    const p = await this.ctx.newPage(); this.p = p; p.on('pageerror', (e) => this.errors.push(`${e.message} ${(e.stack ?? '').split('\n').find((l) => l.includes('assets/')) ?? ''}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|status of 404|status=2152398850/.test(m.text())) /* the last: Firefox, a font it was still loading when the page was left */ this.errors.push(`console: ${m.text().slice(0, 300)}`); }); p.on('crash', () => this.errors.push('the tab crashed')); p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(site.url) && !r.url().includes('/board/')) /* the referee's lists are only on the real site */ this.errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
    await p.goto(site.url + (path.startsWith('/?q=') ? path : path.startsWith('/?') ? path.replace('/?', `/?q=${o.q}&`) : path.replace('/', `/?q=${o.q}`))); if (wait) await this.ready(); return p;
  }
  async ready(ms = 90_000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await this.p.evaluate('window.__ready === true').catch(() => false)) return; await sleep(120); } throw new Error(`not ready after ${ms / 1000} s: ${JSON.stringify(await this.state().catch(() => null))} ${this.errors.slice(0, 3).join(' || ')}`); }
  do(js, arg) { return this.p.evaluate(js, arg); }
  state() { return this.p.evaluate(() => { const r = window.__rud, s = r?.state(); return { state: s?.state, screen: s?.screen, phase: s?.phase, step: s?.step ?? -1, count: s?.count, total: s?.total, fatal: document.querySelector('.boot-in p')?.textContent ?? '' }; }); }
  /** Waits for something to become true, or says that it did not. */
  async until(what, js, ms = 30_000, arg) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await this.p.evaluate(js, arg).catch(() => false)) return this.ok(true, what); await sleep(120); } return this.ok(false, `${what} (waited ${ms / 1000} s, ${JSON.stringify(await this.state().catch(() => null))})`); }
  ok(good, what) { this.say(!!good, what); return !!good; }
  /** One claim stands in the database. A machine without a card takes its time. */
  async filed(ms = 30_000) { for (const t0 = Date.now(); Date.now() - t0 < ms; ) { if (this.db.db.size) return this.db.db.size === 1; await sleep(150); } return false; }
  file(name, data) { writeFileSync(join(out, name), data); if (o.print) console.log(`PIC-BEGIN ${name}\nPIC-DATA ${data.toString('base64').replace(/(.{4000})/g, '$1\nPIC-DATA ')}\nPIC-END ${name}`); }
  async pic(name, black = false) { const file = join(out, `${this.name}-${name}.png`), png = await this.p.screenshot({ path: file, timeout: 60_000 }), l = look(png); if (o.print) console.log(`PIC-BEGIN ${this.name}-${name}.png\nPIC-DATA ${png.toString('base64')}\nPIC-END ${this.name}-${name}.png`); if (!black) this.ok(l.spread > 8 && l.tones > 25, `there is a picture (${name}: brightness ${l.mean}, spread ${l.spread}, ${l.tones} tones)`); return l; }
  /** Straight to a phase of the game. */
  async to(phase, place = 2) {
    if (phase === 'home') return; if (phase === 'board') { await this.p.click('#home .all'); return; }
    if (phase === 'replay') { await this.do((c) => window.__rud.play(c, false), tape('New York').code); return; }
    if (phase === 'flight') { await this.do((n) => window.__rud.autopilot('downtown', { place: n }), place); return; }
    await this.do(async ([n, to]) => { const r = window.__rud; await r.all(n); r.dropIn(n); if (to !== 'dive') r.until(to === 'clip' ? 'invoice' : to); }, [place, phase]);
    if (phase === 'clip') { await this.p.click('#ui .clip-go, #ui button:has-text("clip")', { timeout: 20_000 }); }
  }
  /** Nobody complained: no exception, nothing the content security policy forbids. */
  async clean(allow = /^$/) {
    const built = await this.do(() => { const l = (window.__programs ?? []).filter((m) => !m.gl.isContextLost()); return { n: l.length, bad: l.filter((m) => !m.gl.getProgramParameter(m.p, m.gl.LINK_STATUS)).map((m) => `${m.name}: ${m.gl.getProgramInfoLog(m.p)} ${m.gl.getAttachedShaders(m.p).map((s) => m.gl.getShaderInfoLog(s)).join(' ').slice(0, 300)}`) }; }).catch(() => ({ n: 0, bad: [] })); this.programs = Math.max(this.programs ?? 0, built.n); if (built.n) this.ok(!built.bad.length, built.bad.length ? `${built.bad.length} of ${built.n} programs do not work here: ${built.bad.slice(0, 5).join(' || ')}` : `all ${built.n} programs work here`);
    const told = await this.do(() => window.__told ?? []).catch(() => []), all = [...this.errors, ...told].filter((e) => !allow.test(e)); this.ok(!all.length, all.length ? `complaints: ${[...new Set(all)].slice(0, 4).join(' || ')}` : 'no complaints');
  }
  async close() { await this.ctx?.close().catch(() => {}); this.db?.close(); }
}
const PHASES = ['home', 'board', 'flight', 'dive', 'crash', 'tour', 'invoice', 'replay'];
/** Playwright cannot put a tab behind another one; the page only knows what it is told anyway. */
const hide = (on) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (on ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); if (on) dispatchEvent(new Event('blur')); };

const CASES = {
  /** The first ten seconds: the page, LAUNCH, a flight by hand, a crash, sound. */
  async start(v) {
    const p = await v.open('/'); const marks = await v.do(() => Object.fromEntries(performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)]))); v.ok(true, `menu after ${marks['rud:menu']} ms, LAUNCH after ${marks['rud:launch']} ms`); v.ok(true, `the card: ${await v.do(() => window.__card)}`); await v.pic('home');
    await p.keyboard.press('Enter'); await v.until('LAUNCH by key', () => window.__rud.state().state === 'flight'); const a = await v.state(); v.ok(a.step === 0 && a.count > 0, `it is counted in, and nothing moves (${a.count} figures to go, step ${a.step})`);
    const yaw = () => v.do(() => { const r = window.__rud.game.s.sim.rocket; return [...r.q ?? [r.yaw, r.pitch]].map((x) => +x.toFixed(4)).join(); }), y0 = await yaw(); await v.until('at GO it sets off by itself', () => window.__rud.state().step > 0, 40_000); await p.keyboard.down('ArrowLeft'); await v.until('a held key steers', (s) => window.__rud.state().step > s + 40, 40_000, (await v.state()).step); await p.keyboard.up('ArrowLeft'); v.ok((await yaw()) !== y0, 'and the nose turns');
    await p.keyboard.down('Space'); await sleep(700); v.ok(await v.do(() => window.__rud.game.s.sim.rocket.burning ?? window.__rud.game.s.sim.frames?.some((f) => f.burn)), 'Space burns'); await p.keyboard.up('Space'); const pace = await v.do(() => new Promise((ok) => { const t0 = performance.now(); let n = 0; const f = () => { const t = performance.now() - t0; if (t > 4000) ok({ n, s: t / 1000 }); else { n++; requestAnimationFrame(f); } }; requestAnimationFrame(f); })); v.ok(true, `${(pace.n / pace.s).toFixed(1)} pictures a second in flight`); await v.pic('flight');
    v.ok(await v.do(() => window.__rud.game.audio?.ctx.state === 'running'), 'the sound is on'); const loud = await v.do(async () => { const { ctx, engine } = window.__rud.game.audio, a = ctx.createAnalyser(), b = new Float32Array(2048); engine.output.connect(a); let top = 0; for (let i = 0; i < 40; i++) { await new Promise((ok) => setTimeout(ok, 50)); a.getFloatTimeDomainData(b); for (const x of b) top = Math.max(top, Math.abs(x)); } return top; }); v.ok(loud > 0.004, `something can be heard (peak ${loud.toFixed(3)})`);
    await p.keyboard.press('Escape'); await v.until('Escape goes home', () => window.__rud.state().state === 'home'); await p.click('#home .launch'); await v.until('LAUNCH by mouse', () => window.__rud.state().state === 'flight');
    await v.to('crash'); await v.pic('crash'); await v.do(() => window.__rud.until('invoice')); await v.until('the invoice', () => window.__rud.state().screen === 'invoice'); await sleep(1500); await v.pic('invoice'); await v.do(() => { window.__rud.game.autopilot = null; }); /* from here on by hand */ await p.keyboard.press('r'); await v.until('R flies again', () => { const g = window.__rud.game, on = window.__rud.state().state === 'flight'; if (on) g.beatOf = 9; return on; }); /* it counts slowly until the key is down, however slow the machine */ await p.keyboard.down('Space'); await sleep(200); const early = await v.do(() => { const g = window.__rud.game, w = g.waiting; g.beatOf = 0.4; return w; }); await v.until('counted in, too', () => window.__rud.state().step > 9, 40_000); v.ok(early && await v.do(() => window.__rud.game.s.sim.frames.slice(0, 3).every((f) => f.burn)), 'and what is held down before GO counts from the first step on'); await p.keyboard.up('Space'); await v.clean();
  },
  async clip(v, visit) {
    const soft = platform() !== 'darwin'; await v.open('/', visit); const how = await v.do(async ([code, soft]) => { // without a card a picture of this size takes a second and more, so a small film has to do
      const g = window.__rud.game, t0 = performance.now(), say = (p) => { window.__clip = p; }, stop = new AbortController().signal, own = window.__code?.['clip/export.ts']?.[0], m = soft && own ? await import(new URL(own, location.href).href) : null;
      const b = m?.exportClip ? await m.exportClip(g.clipHost(), { code, name: 'TEST', w: 480, h: 270, fps: 30, onProgress: say, signal: stop }) : await g.makeClip({ code, name: 'TEST', format: 'wide', onProgress: say, signal: stop }), u = URL.createObjectURL(b), w = document.createElement('video'); w.muted = true; w.src = u;
      const said = await new Promise((ok) => { w.onloadeddata = () => ok('plays'); w.onerror = () => ok(`error ${w.error?.message}`); setTimeout(() => ok('no answer'), 15000); w.load(); }); window.__film = b; return { type: b.type, kb: Math.round(b.size / 1024), notes: b.notes, s: +((performance.now() - t0) / 1000).toFixed(1), said, long: +w.duration.toFixed(1), w: w.videoWidth, h: w.videoHeight };
    }, [tape(soft ? 'the sea' : 'New York').code, soft]).catch(async (e) => { throw new Error(`${e.message.split('\n')[0]} (at ${await v.do(() => window.__clip).catch(() => '?')})`); }); const film = Buffer.from(await v.do(() => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(window.__film); })), 'base64'), is = await reel(film).catch((e) => ({ error: e.message }));
    const live = how.notes.includes('realtime'); v.ok(is.pictures > (live ? 10 : 100) && is.seconds > 4 && (is.sound > 4 || (live && how.notes.includes('silent'))), `the file is a film: ${JSON.stringify(is)}`); v.ok(how.kb > 60 && how.w >= 480 && how.said === 'plays' && how.long > 4, `this browser plays it: ${JSON.stringify(how)}`); if (how.said !== 'plays') v.file(`${v.name}-clip.${how.type.includes('webm') ? 'webm' : 'mp4'}`, film); v.ok((await v.state()).state === 'home', 'and back home'); await v.clean();
  },
  /** The same in a browser that has no WebCodecs: played at normal speed and recorded. */
  async recorder(v) { await CASES.clip(v, { init: () => { delete window.VideoEncoder; } }); },
  /** Somebody changes his mind while a clip is being made, and flies again at once. */
  async cancel(v) {
    const p = await v.open('/'); await v.to('invoice'); for (const [what, ms] of [['at once', 120], ['after three seconds', 3000]]) {
      await p.click('#ui .on button:has-text("Make a clip")'); await p.click('#ui .on button:has-text("Film it")'); await sleep(ms); await p.click('#ui .on button:has-text("Cancel")'); await p.click('#ui .on button:has-text("Back")'); await v.until(`cancelled ${what}: the invoice again`, () => window.__rud.state().screen === 'invoice' && !window.__rud.game.clip, 20_000);
      await sleep(700); /* a bill does not hear a key in its first moment */ await p.keyboard.press('r'); await v.until(`cancelled ${what}: and off again`, () => window.__rud.state().state === 'flight', 10_000); await v.do(() => { window.__mine = window.__rud.game.s; }); await sleep(4000); const s = await v.state(); v.ok(['flight', 'crash'].includes(s.state) && await v.do(() => window.__rud.game.s === window.__mine && !window.__rud.game.clip), `cancelled ${what}: the new flight is left alone (${s.state}, ${s.phase}, step ${s.step})`); await v.do(() => window.__rud.game.menu()); await sleep(300); await v.to('invoice');
    } await v.clean(/AbortError|aborted/i);
  },
  /** What the screen says it cost is what the referee finds: flown by hand with every picture drawn, in all places, played back in the game and as a film; and the recorded runs cost what they always did. */
  async honest(v) {
    const { initPhysics, runReplay } = await tsImport('../src/sim/sim.ts', import.meta.url); await initPhysics(); const p = await v.open('/'), t0 = Date.now(), own = [], other = [];
    const bill = () => v.do(() => { const s = window.__rud.game.summary; return { code: s.code, total: s.total }; });
    const judge = (what, b) => { let r; try { r = runReplay(b.code); } catch (e) { r = { score: e.message }; } v.ok(r.ok && r.score === b.total, `${what}: $${b.total} on the screen, $${r.score} for the referee`); own.push(b); };
    await v.do(() => { window.__rud.game.dropIn(2); }); for (const [k, ms] of [['ArrowRight', 500], ['ArrowDown', 300], ['Space', 1300], ['ArrowLeft', 700], ['ArrowDown', 900], ['ArrowUp', 250], ['ArrowRight', 400]]) { await p.keyboard.down(k); await sleep(ms); await p.keyboard.up(k); }
    await v.until('somebody flies by hand and hits something', () => window.__rud.state().sinceImpact >= 0 || window.__rud.state().state === 'invoice', 150_000); for (const k of ['ArrowUp', 'Space', 'ArrowLeft', 'Space']) { await p.keyboard.down(k); await sleep(400); await p.keyboard.up(k); }
    await v.do(() => { window.__rud.until('invoice'); }); judge('by hand, every picture drawn', await bill());
    for (const [i, dt] of [1 / 30, 1 / 60, 0.1, 1 / 25, 1 / 48, 0.07, 1 / 30].entries()) { await v.do(([n, dt]) => { window.__rud.dropIn(n); window.__rud.until('invoice', dt); }, [i + 1, dt]); judge(`place ${i + 1}, a picture every ${Math.round(dt * 1000)} ms`, await bill()); }
    await v.do(async () => { await window.__rud.all(); await window.__rud.extras(); }); v.ok(true, 'everything has been built'); /* the Moon does not begin before its ground is there, and nothing arrives while a page flies without a break */
    const again = (code, live) => v.do(async ([code, live]) => { const r = window.__rud, over = (s) => s.phase === 'settled'; r.game.menu(); r.play(code, live); for (let i = 0; i < 80 && !over(r.game.s.sim); i++) { r.until(over, 0.1, 100); await new Promise((ok) => setTimeout(ok)); } return r.game.s.sim.total; }, [code, live]); // with breaks: the last coat of the Moon is painted while one is on the way
    for (const live of [true, false]) for (const [i, b] of own.entries()) { const t = await again(b.code, live); if (t !== b.total) other.push(`${live ? 'played back' : 'as a film'}: run ${i}, $${t} instead of $${b.total}`); } v.ok(!other.length, `played back and as films they cost the same ${other.join(' | ')}`);
    other.length = 0; for (const t of RUNS) { const got = await again(t.code, true); if (got !== t.total) other.push(`${t.name}: $${got} instead of $${t.total}`); } v.ok(!other.length, `${RUNS.length} recorded runs cost what they always did ${other.join(' | ')}`); v.ok(true, `${own.length * 3 + RUNS.length} runs in one page, ${Math.round((Date.now() - t0) / 1000)} s`); await v.clean();
  },
  /** What hardly anybody gets to see: the ring, the Moon, the mothership, both ends of the world. Everything for it has to be there, too. */
  async ends(v) {
    await v.open('/'); for (const [name, phase, more] of [['the ring, downtown', 'docking', 2], ['the Moon', 'lunar', 7], ['the mothership', 'lunar', 7], ['the end, by land', 'doom', 6], ['the end, by Moon', 'doom', 6]]) {
      const s = await v.do(async ([code, phase, more]) => { const r = window.__rud; await r.all(); await r.extras(); r.play(code); r.until((q) => q.phase === phase); const at = r.state().phase; r.skip(more); return at; }, [tape(name).code, phase, more]); v.ok(s === phase, `${name}: ${s}`); await sleep(1200); await v.pic(`ends-${name.replace(/\W+/g, '-')}`); await v.do(() => window.__rud.game.menu()); await sleep(400);
    } await v.clean();
  },
  /** The graphics driver goes away. */
  async lost(v) {
    for (const phase of PHASES) {
      const w = new Visitor(v.name, v.browser, v.say); try {
        await w.open('/'); await w.to(phase); await sleep(400); const was = await w.state(); await w.do(() => { window.__old = true; window.__rud.stage.engine.renderer.getContext().getExtension('WEBGL_lose_context').loseContext(); }); await w.until(`${phase}: says so`, () => /driver/.test(document.querySelector('.boot-in p')?.textContent ?? '') || !window.__rud, 8000);
        for (const t0 = Date.now(); Date.now() - t0 < 20_000 && await w.do(() => window.__old === true).catch(() => true); ) await sleep(200); await w.ready(60_000).catch(() => {}); const s = await w.state().catch(() => ({})); w.ok((phase === 'invoice' ? ['invoice'] : ['home', 'replay']).includes(s.state) && !s.fatal, `${phase}: starts again by itself (${was.state} > ${s.state})`); await w.clean(/lost|CONTEXT_LOST|WebGL/i);
      } finally { await w.close(); }
    }
  },
  /** The same before there is a game. times: so many of the first pages lose their picture at the first touch; blocked: afterwards the browser gives out none for so many ms. */
  async early(v) {
    const early = (o) => { const was = HTMLCanvasElement.prototype.getContext; let k = 0; try { k = +(sessionStorage.getItem('t.pages') ?? 0); sessionStorage.setItem('t.pages', String(k + 1)); } catch { /* fine */ } window.__pages = k + 1; let t0 = +(sessionStorage.getItem('t.block') ?? 0); if (k > 0 && !t0) sessionStorage.setItem('t.block', String((t0 = Date.now()))); HTMLCanvasElement.prototype.getContext = function (kind, a) { if (!/webgl2/.test(kind)) return was.call(this, kind, a); if (k > 0 && Date.now() - t0 < o.blocked) return null; const g = was.call(this, kind, a); if (g && k < o.times && this.id === 'view') g.getExtension('WEBGL_lose_context')?.loseContext(); return g; }; };
    for (const [what, times, blocked, want] of [['at the first touch', 1, 0, /^$/], ['twice at the first touch, and then nothing for four seconds', 2, 4000, /^$/], ['always', 99, 0, /walking out/]]) {
      const w = new Visitor(v.name, v.browser, v.say); try {
        await w.open('/', { wait: false, init: `(${early})(${JSON.stringify({ times, blocked })})` }); for (let i = 0; i < 600; i++) { const s = await w.state().catch(() => null); if (s && (s.state === 'home' || want.test(s.fatal || '-'))) break; await sleep(200); } await sleep(times > 9 ? 5000 : 300);
        const s = await w.state(), pages = await w.do(() => window.__pages); w.ok(want.test(s.fatal) && (want.source === '^$' ? s.state === 'home' : pages === 4), `lost ${what}: ${s.state}, ${pages} pages, "${s.fatal}"`); if (times > 9) await w.pic('lost-always'); await w.clean(/lost|CONTEXT_LOST|WebGL|precision|null|JSHandle|^console: Error$|downloadable font/i);
      } finally { await w.close(); }
    }
  },
  async hidden(v) {
    await v.open('/'); for (const phase of PHASES) {
      await v.to(phase); await sleep(500); await v.do(hide, true); await sleep(200); const a = await v.state(), sound = await v.do(() => window.__rud.game.audio?.ctx.state ?? 'none'); await sleep(1500); const b = await v.state(); v.ok(a.step === b.step && a.state === b.state, `${phase}: nothing moves behind another tab`); v.ok(sound !== 'running' || (await v.do(() => window.__rud.game.audio?.ctx.state)) !== 'running', `${phase}: and it is quiet`);
      await v.do(hide, false); await sleep(120); const c = await v.state(); v.ok(c.step - b.step < 40, `${phase}: no jump on the way back (${c.step - b.step} steps)`); if (!['home', 'board', 'invoice'].includes(a.state) && a.screen !== 'board') { await v.until(`${phase}: goes on`, ([s, st]) => window.__rud.state().step > s || window.__rud.state().state !== st, 25_000, [b.step, a.state]); } await v.do(() => { window.__rud.game.autopilot = null; window.__rud.game.menu(); });
    } await v.clean();
  },
  async sizes(v) {
    const p = await v.open('/'); for (const phase of PHASES) {
      await v.to(phase); for (const [width, height] of [[390, 700], [844, 390], [320, 480], [1400, 500], [640, 400]]) {
        await p.setViewportSize({ width, height }); await sleep(350); const s = await v.do(() => { const c = document.getElementById('view'), h = document.getElementById('hud'), r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)].join('x'); }; return { view: r(c), hud: r(h), ask: `${innerWidth}x${innerHeight}`, wide: document.documentElement.scrollWidth - innerWidth, shape: Math.abs(c.width / c.height - innerWidth / innerHeight) / (innerWidth / innerHeight) }; });
        if (s.view !== s.ask || s.hud !== s.ask || s.wide > 0 || s.shape > 0.03) v.ok(false, `${phase} at ${width}x${height}: ${JSON.stringify(s)}`); if (width === 390) await v.pic(`${phase}-tall`); }
      v.ok(true, `${phase}: five sizes`); await v.do(() => { window.__rud.game.autopilot = null; window.__rud.game.menu(); });
    } await v.clean();
  },
  /** The network goes away once the page is there, and comes back. */
  async offline(v) {
    const p = await v.open('/'); await v.until('everything has arrived', () => performance.getEntriesByName('rud:ready').length > 0, 60_000); await sleep(3000); await v.ctx.setOffline(true); v.down = true;
    await v.to('invoice', 2); await v.until('a whole run without a network', () => window.__rud.state().screen === 'invoice'); await v.pic('offline-invoice'); await claim(v, 'LONELY'); await sleep(2500); await v.pic('offline-claim'); v.ok(v.db.db.size === 0, 'nothing arrived');
    await p.keyboard.press('Escape'); await sleep(700); await p.click('#home .all'); await v.until('the board shows the own run', () => /LONELY/.test(document.querySelector('.board-list')?.textContent ?? '')); await v.pic('offline-board'); await p.keyboard.press('Escape');
    await v.do(async () => { const r = window.__rud; await r.all(7); }).catch(() => {}); v.ok(!(await v.state()).fatal, 'another place does not kill it'); await v.ctx.setOffline(false); await v.do(() => dispatchEvent(new Event('online'))); await sleep(1500); v.down = false; for (let i = 0; i < 100 && !v.db.db.size; i++) await sleep(250); /* the network is there a little later than the browser says */ v.ok(v.db.db.size === 1, 'and the claim goes out by itself when the network is back'); await v.clean(/fetch|network|Load failed|NetworkError|did not arrive|Cross-Origin Request Blocked/i);
  },
  async storage(v) {
    const p = await v.open('/', { init: () => { const no = { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } }; Object.defineProperty(window, 'localStorage', no); Object.defineProperty(window, 'sessionStorage', no); } });
    await v.to('invoice'); await v.until('a whole run without any storage', () => window.__rud.state().screen === 'invoice'); await claim(v, 'NOBODY'); v.ok(await v.filed(), 'and a claim'); await p.keyboard.press('Escape'); await sleep(500); v.ok(await v.do(() => !document.querySelector('#home .drop')?.hidden), 'the place just visited can be dropped into'); await v.clean();
  },
  /** Two tabs, one storage: neither forgets what the other has earned. */
  async tabs(v) {
    const a = await v.open('/'), b = await v.open('/'), front = async (p) => { v.p = p; await p.bringToFront(); await sleep(300); }; await front(a); await v.to('invoice', 2); await sleep(300); await front(b); await v.to('invoice', 1); await sleep(300); await front(a); await v.do(() => { window.__rud.game.menu(); }); await v.to('invoice', 3); await sleep(300);
    const s = await v.do(() => JSON.parse(localStorage.getItem('rud.places.v3') ?? '{}')); v.ok([1, 2, 3].every((n) => s[n]), `three places flown in two tabs, remembered: ${Object.keys(s)}`); await front(b); await v.do(() => window.__rud.game.menu()); await v.until('and the other tab shows them', () => [...document.querySelectorAll('#home .places input')].filter((r) => /Your best/.test(r.closest('label').textContent)).length >= 3, 5000); await v.clean();
  },
  async gamepad(v) {
    const p = await v.open('/', { init: () => { window.__pad = null; navigator.getGamepads = () => [window.__pad]; window.__plug = (on) => { window.__pad = on ? { connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) } : null; dispatchEvent(new Event(on ? 'gamepadconnected' : 'gamepaddisconnected')); }; } }), hold = (b, on) => v.do(([b, on]) => { window.__pad.buttons[b] = { pressed: on, value: +on }; }, [b, on]);
    await v.do(() => window.__plug(true)); await hold(0, true); await sleep(300); await hold(0, false); await v.until('A launches', () => window.__rud.state().state === 'flight'); await sleep(500); await v.do(() => { window.__pad.axes = [1, 0]; }); await v.until('the stick steers', () => window.__rud.state().step > 30 && window.__rud.game.s.sim.frames.some((f) => f.sx > 0)); await hold(7, true); await sleep(400); v.ok(await v.do(() => window.__rud.game.input.pad.burn), 'the trigger burns');
    await v.do(() => window.__plug(false)); await sleep(400); v.ok(await v.do(() => { const i = window.__rud.game.input, f = i.read(); return !i.pad.burn && !f.sx && !f.sy; }), 'pulled out in the middle of it: hands off'); await v.do(() => window.__plug(true)); await hold(9, true); await sleep(300); await v.until('plugged in again it still works', () => window.__rud.state().state === 'home', 8000); void p; await v.clean();
  },
  /** The way back: from a flight, the board, the invoice to the opening screen, never out of the page by accident. */
  async back(v) {
    const p = await v.open('/'); for (const phase of ['board', 'flight', 'crash', 'invoice', 'replay']) { await v.to(phase); await sleep(600); await p.goBack({ timeout: 4000 }).catch(() => {}); await sleep(500); if (/flight|crash/.test(phase)) { const s = await v.state(); v.ok(s.screen === 'run', `${phase}: the first Back only asks`); await v.do(async () => { for (let i = 0; i < 6 && window.__rud.state().state !== 'home'; i++) { history.back(); await new Promise((ok) => setTimeout(ok, i ? 700 : 1200)); } }).catch(() => {}); /* on a slow machine the second one can come too late to count as one */ await sleep(500); } const s = await v.state().catch(() => ({ state: 'gone' })); if (!v.ok(p.url().startsWith(site.url) && s.state === 'home' && s.screen === 'menu', `${phase}: back is the opening screen (${p.url().replace(site.url, '').slice(0, 60)} ${s.state} ${s.screen})`)) { await p.goto(`${site.url}/?q=${o.q}`); await v.ready(); } } await v.clean();
  },
  async paper(v) {
    const p = await v.open('/'); await v.to('invoice'); await sleep(1500); await p.emulateMedia({ media: 'print' }); await sleep(300); await v.pic('paper', true); const s = await v.do(() => { const r = document.querySelector('.scr-invoice .paper').getBoundingClientRect(), shown = (q) => [...document.querySelectorAll(q)].some((e) => e.getClientRects().length > 0); return { w: Math.round(r.width), h: Math.round(r.height), page: document.documentElement.scrollHeight, ground: getComputedStyle(document.body).backgroundColor, others: shown('#view, #hud, #home, .inv-side') }; }); v.ok(s.h > 300 && s.page > s.h && s.ground === 'rgb(255, 255, 255)' && !s.others, `the invoice prints as an invoice (${JSON.stringify(s)})`); await v.clean();
  },
  async reload(v) {
    const p = await v.open('/'); for (const phase of ['flight', 'crash', 'replay', 'invoice']) { await v.to(phase); await p.reload(); await v.ready(); const s = await v.state(); v.ok(s.state === (phase === 'invoice' ? 'invoice' : 'home') && !s.fatal, `${phase}: a reload ${phase === 'invoice' ? 'brings it back' : 'starts over'} (${s.state})`); } await p.goto('about:blank'); await p.goBack(); await sleep(500); await v.ready(); await v.to('crash'); v.ok((await v.state()).state === 'crash', 'away and back again'); await v.clean(/access control checks|Navigated away|aborted|cancelled/i);
  },
  /** The page was thrown away with an invoice on it (somebody posted in another app, a tab too many): it comes back, says the same, and everything on it works, also before the game is there again. */
  async bill(v) {
    const p = await v.open('/'); await v.to('invoice'); const was = await v.do(() => document.querySelector('.scr-invoice .paper').textContent), code = await v.do(() => window.__rud.game.summary.code);
    const back = async (what) => { await p.reload({ waitUntil: 'commit' }); const t0 = Date.now(); if (!await v.until(`${what}: the invoice is back`, () => !!document.querySelector('.scr-invoice.on .paper'), 30_000)) return; const ms = Date.now() - t0, now = await v.do(() => document.querySelector('.scr-invoice .paper').textContent); let k = 0; while (k < now.length && now[k] === was[k]) k++; v.ok(now === was, `after ${ms} ms, ${await v.do(() => window.__ready === true) ? 'the game was quicker' : 'before the game'}, and it says ${now === was ? 'the same' : `"${now.slice(Math.max(0, k - 20), k + 60)}" instead of "${was.slice(Math.max(0, k - 20), k + 60)}"`}`); };
    await back('reloaded'); await v.pic('back'); await p.keyboard.press('v'); await v.ready(); await v.until('the replay asked for meanwhile begins by itself', () => window.__rud.state().state === 'replay'); await sleep(800); await p.keyboard.press('Space'); await v.until('and leads back to it', () => window.__rud.state().screen === 'invoice');
    await back('reloaded again'); await claim(v, 'PATIENCE'); v.ok(await v.filed() && [...v.db.db.values()].some((r) => r.n === 'PATIENCE'), 'a claim filed at once arrives'); await v.until('and is confirmed', () => /See it there/.test(document.querySelector('.submit')?.textContent ?? '')); const name = await v.do(() => document.querySelector('.scr-invoice .paper dl dd').textContent); v.ok(name === 'PATIENCE', `under the new name (${name})`);
    await p.reload({ waitUntil: 'commit' }); await v.until('reloaded once more: it says that it has been filed', () => /See it there/.test(document.querySelector('.scr-invoice.on .submit')?.textContent ?? '')); await p.keyboard.press('r'); await v.ready(); await v.until('R pressed before the game is there flies again, to the same place', () => window.__rud.state().state === 'flight' && window.__rud.game.s.sim.start.drop && window.__rud.game.s.sim.start.place === 2);
    await v.to('invoice'); await p.reload(); await v.ready(); await p.click('#ui .on button:has-text("Make a clip")'); await p.click('#ui .on button:has-text("Film it")'); await v.until('a clip of it begins', () => +(document.querySelector('.clip-go .num span')?.textContent ?? 0) > 0, 120_000); await p.click('#ui .on button:has-text("Cancel")'); await p.click('#ui .on button:has-text("Back")'); await v.until('cancelled: the invoice', () => window.__rud.state().screen === 'invoice' && window.__rud.state().state === 'invoice');
    await p.keyboard.press('Escape'); await sleep(500); await p.reload(); await v.ready(); const s = await v.state(); v.ok(s.state === 'home' && s.screen === 'menu', `left for the opening screen, it is gone for good (${s.state}/${s.screen})`); void code; await v.clean(/access control checks|Navigated away|aborted|cancelled|AbortError/i);
  },
  async links(v) {
    const good = tape('New York').code, say = async (hash, want, what) => { const w = new Visitor(v.name, v.browser, v.say); try { const p = await w.open('/' + hash), t0 = Date.now(); let s = {}; while (Date.now() - t0 < 9000) { s = await w.state(); if (want.test(`${s.state}/${s.screen}`)) break; await sleep(150); } const line = await w.do(() => document.querySelector('#home .line')?.textContent ?? ''); w.ok(want.test(`${s.state}/${s.screen}`) && !s.fatal, `${what}: ${s.state}/${s.screen}, "${line.slice(0, 110)}"`); void p; await w.clean(); return line; } finally { await w.close(); } };
    await say(`#r=${good}`, /^replay\/replay/, 'a good link plays'); await say('#board', /home\/board/, 'the board'); for (const [n, c] of Object.entries(OLD)) v.ok(/older laws/.test(await say(`#r=${c}`, /home\/menu/, `a link from version ${n}`)), 'and it says why');
    for (const [what, h] of Object.entries({ 'half a link': `#r=${good.slice(0, good.length >> 1)}`, 'one wrong letter': `#r=${good.slice(0, 40)}${good[40] === 'A' ? 'B' : 'A'}${good.slice(41)}`, 'nothing in it': '#r=', 'percent signs': '#r=%E0%A4%A', 'markup': '#r=<img src=x onerror=alert(1)>' })) v.ok(/pieces/.test(await say(h, /home\/menu/, what)), 'and it says so');
    await say('#' + 'A'.repeat(60_000), /home\/menu/, 'sixty thousand letters'); await say('#r=' + 'A'.repeat(60_000), /home\/menu/, 'sixty thousand letters in a link'); await say('?q=nonsense&only=&place=99', /home\/menu/, 'unknown wishes'); await say(`?utm_source=x&fbclid=1#r=${good}&t=5`, /^replay\/replay/, 'a good link with luggage');
  },
  async nogl(v) {
    for (const [what, init] of Object.entries({ 'no WebGL 2 at all': () => { delete window.WebGL2RenderingContext; }, 'WebGL 2 switched off': () => { const was = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, a) { return /webgl/.test(k) ? null : was.call(this, k, a); }; if (window.OffscreenCanvas) { const w2 = OffscreenCanvas.prototype.getContext; OffscreenCanvas.prototype.getContext = function (k, a) { return /webgl/.test(k) ? null : w2.call(this, k, a); }; } } })) {
      const w = new Visitor(v.name, v.browser, v.say); try { await w.open('/', { init, wait: false }); await w.until(`${what}: says so`, () => /WebGL 2/.test(document.querySelector('.boot-in p')?.textContent ?? ''), 25_000); await sleep(400); await w.pic(what.replace(/\W+/g, '-')); await w.clean(/WebGL|webgl|NoGpu|^console: Error/i); } finally { await w.close(); }
    }
  },
  /** The whole life of a claim: two people, the referee's list, a hostile database. */
  async board(v) {
    const now = () => Math.floor(Date.now() / 1000), head = (updated) => ({ v: 3, updated, day: 5, top: [], doom: [], ask: { top: [1, 9e11], doom: [5e14, 1e15] }, out: [], ranks: { top: [], doom: [], places: {} } }), asks = (x) => x.asked.filter((u) => /GET .*runs/.test(u)); v.files['head.json'] = head(now());
    const p = await v.open('/'); await sleep(4500); await v.do(() => window.__rud.game.menu()); await sleep(600); v.ok(!asks(v).length, 'with a list of just now the opening screen does not ask the database'); await v.to('invoice'); await sleep(500); v.ok(!asks(v).length, 'nor does the invoice'); const total = await v.do(() => window.__rud.game.summary.total); await claim(v, 'FIRST'); v.ok((await v.filed()) && [...v.db.db.values()][0].s === total, 'a claim arrives'); await sleep(800); await v.pic('claimed');
    const w = new Visitor(`${v.name}-b`, v.browser, v.say); w.db = v.db; try {
      w.files['head.json'] = head(now() - 4000); const q = await w.open('/'); await sleep(3600); await w.do(() => window.__rud.game.menu()); await w.until('with an old list a new record stands on the opening screen of somebody else', () => /FIRST/.test(document.querySelector('#home')?.textContent ?? ''), 40_000); v.ok(asks(w).length <= 2, `${asks(w).length} small questions to the database`); await w.pic('home-record');
      await q.click('#home .all'); await w.until('somebody else sees it, flown again there', () => /FIRST/.test(document.querySelector('.board-list')?.textContent ?? ''), 40_000); await w.pic('board'); await q.click('.board-list button'); await w.until('and can watch it', () => window.__rud.state().state === 'replay'); await q.keyboard.press('Escape');
      const evil = 'x'.repeat(32).replace(/x/g, () => 'abcdef0123456789'[Math.floor(Math.random() * 16)]), code = [...v.db.db.values()][0].c; for (const [i, n] of ['<img src=x onerror=window.__hit=1>', '"><script>window.__hit=1</script>', '\u202Eevil', 'A'.repeat(500), '__proto__', 'constructor', '', null, 5, { a: 1 }].entries()) v.db.db.set(evil.slice(0, 30) + (10 + i), { n, s: 9e11 + i, t: Date.now() + i, c: i % 2 ? code : 'A'.repeat(100), p: 'f'.repeat(24) });
      const row = (i, n, code = '') => ({ id: String(i).padStart(32, '0'), name: n, score: 5e9 - i, at: 1, code, verified: true, place: '<b>x</b>', where: i % 9, pub: 'p' + i }), junk = [row(1, '<img src=x onerror=window.__hit=1>'), row(2, 'FINE'), { nonsense: true }, null, 7, row(3, '\u202Eevil'), { ...row(4, 'BAD SCORE'), score: 'many' }, { ...row(5, 'javascript:alert(1)'), code: '#' }];
      for (const f of ['head.json', 'board.json']) w.files[f] = { v: 3, updated: Math.floor(Date.now() / 1000), top: junk, doom: [null], recent: junk, places: { 2: junk, x: 5 }, ranks: { top: [5, 'x', null], doom: 7, places: null }, bad: [5], hide: 7, day: 'x' };
      await q.goto(`${site.url}/?q=${o.q}&again`); await w.ready(); await sleep(1200); await w.pic('hostile-home'); await q.click('#home .all'); await w.until('a hostile list still shows what is fine in it', () => /FINE/.test(document.querySelector('.board-list')?.textContent ?? ''), 15_000); await sleep(3000); await w.pic('hostile-board'); for (const t of await q.$$('.tabs button')) { await t.click(); await sleep(250); }
      v.ok(!(await w.do(() => window.__hit)), 'and nothing in it runs'); v.ok(!(await w.do(() => document.querySelector('.board-list img, .board-list script, #home .board img, .board-list b b'))), 'no markup either'); await w.clean(/Navigated away|access control checks/);
    } finally { await w.ctx?.close(); } void p; await v.clean();
  },
};
/** Files a claim from the invoice, under a name. */
async function claim(v, name) { const p = v.p, box = p.locator('#ui .invoice input, #ui input[type=text]').first(); await box.waitFor({ timeout: 15_000 }); await box.fill(name); await box.press('Enter'); }

const wanted = o.case ? o.case.split(',') : Object.keys(CASES).filter((c) => !o.not.split(',').includes(c)); let wrong = 0, all = 0;
for (const name of o.browser.split(',')) {
  const type = name === 'firefox' ? pw.firefox : name === 'webkit' ? pw.webkit : pw.chromium, gl = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'];
  const launch = () => type.launch({ headless: !o.headed, ...(/^(chrome|msedge)$/.test(name) && { channel: name }), ...(type === pw.chromium && platform() === 'linux' && { args: gl }), ...(name === 'firefox' && { firefoxUserPrefs: { 'webgl.force-enabled': true, 'media.autoplay.default': 1 } }) });
  let first = true; for (const c of wanted) {
    let b; try { b = await launch(); } catch (e) { console.log(`${name}: ${e.message.split('\n')[0]}`); wrong++; break; } if (first) console.log(`== ${name} ${b.version()}, ${platform()} ${arch()}`); first = false; // one for every case: whoever hangs takes nobody with him
    const t0 = Date.now(), most = c === 'clip' || c === 'recorder' ? 480_000 : c === 'honest' ? 900_000 : 300_000; let over = false; const say = (good, what) => { if (over) return; all++; if (!good) wrong++; console.log(`${good ? '   ok ' : '  BAD '} ${c}: ${what}${Date.now() - t0 > 60_000 ? `  (${Math.round((Date.now() - t0) / 1000)} s)` : ''}`); }, v = new Visitor(`${name}-${c}`, b, say); let kill;
    try { await Promise.race([CASES[c](v), new Promise((_, no) => { kill = setTimeout(() => no(new Error(`took more than ${most / 60000} minutes`)), most); })]); } catch (e) { say(false, `stopped: ${e.message.split('\n')[0]} ${(e.stack ?? '').split('\n').find((l) => l.includes('trouble.mjs')) ?? ''}`); if (c === 'clip') console.log(`       the film was at ${await Promise.race([v.do(() => window.__clip).catch(() => '?'), sleep(3000)])}`); console.log(`       there it was: ${await Promise.race([v.do(() => { const r = window.__rud, s = r?.state(), S = r?.stage; return JSON.stringify({ state: s?.state, screen: s?.screen, phase: s?.phase, step: s?.step, place: s?.place, ready: S?.ready, open: S?.work.open.slice(0, 12), pace: S?.work.pace, parts: S && Object.entries(S.parts).filter(([, q]) => !q.built || q.lost).map(([n, q]) => `${n}${q.m ? '' : ' (no code)'}${q.lost ? ' lost' : ''}`) }); }).catch((e) => e.message.split('\n')[0]), sleep(5000)])}`); await v.pic('stopped', true).catch(() => {}); if (v.errors.length) console.log('      ', v.errors.slice(0, 5).join(' || ')); } finally { over = true; clearTimeout(kill); await v.close(); await Promise.race([b.close().catch(() => {}), sleep(8000)]); }
    console.log(`      ${c}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
}
await site.close(); console.log(`${all - wrong} of ${all} as they should be`); process.exit(wrong ? 1 : 0);
