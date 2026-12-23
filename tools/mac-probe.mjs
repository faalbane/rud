// Plays the built game in a real browser, in real time, with automatic quality, and writes down how it ran. Meant for GitHub's Mac runners
// (a real Apple GPU behind a virtual machine), works anywhere. The game itself is not changed: the served index.html gets one script tag.
//
//   node mac-probe.mjs --dist dist --out out [--browser chrome|chromium|shell|webkit|safari|stp] [--headed] [--runs 3]
//     --runs 3             1: LAUNCH the moment it works, over the globe to the first place, crash, tour, invoice.  2: R, the same dive again, R once more
//                          two seconds after the impact, and that one to its end.  3: home, LAUNCH, over the globe to the second place
//     --places 2,1         their numbers (src/sim/places)            --zone refinery      where the built-in autopilot crashes (a zone the place does not have = its first)
//     --query 'q=low'      extra address parameters. Without them quality is automatic, as for a visitor
//     --as M3              tell the game this is the graphics chip (its automatic quality goes by the name; the virtual Mac has a name it does not know)
//     --width 1440 --height 789 --dpr 2     the owner's window
//     --pictures 1,3       the runs to photograph (none = clean numbers)
//     --limit 540          seconds, after which it stops and reports what it has      --load-only   start-up and shader compile times only
//     --mbit 50 --ping 30  the line the files come over (Chrome only; 0 = as fast as this machine)
//     --angle metal|d3d11-warp|swiftshader   Chrome's graphics backend   --trace   Chrome trace of the first run, for ui.perfetto.dev
//     --bench              afterwards: milliseconds per frame of each quality tier, over the globe and in a city, as fast as the card can
//     --steady             hold the resolution: the game's own lowering of it is switched off (fair comparisons, best pictures)
//     --canvas-pictures    also read every picture back from the canvas (happens by itself where the browser's own pictures are empty)
//     --try look           say which call the page hangs in; with soft, keep, nostroke, nohud also change how its 2D canvases are used
//     --clip               film the first crash, wide and tall, load the files into a <video> and keep a few of their pictures
//     --log-pictures       print the pictures into the log as text, for whoever can read the log but not download the artifact
//   node mac-probe.mjs --unpack job.log --out dir     ... and get them back out of it
//   node mac-probe.mjs --compare dir                  one table from every report.json below dir
//
// Nothing leaves the machine: a page rule (CSP), a fetch guard and the browser's own request filter each block the leaderboard database.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { createRequire } from 'node:module';
import { arch, cpus, loadavg, platform, release, totalmem } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync, inflateSync } from 'node:zlib';

const { values: O } = parseArgs({ options: Object.fromEntries(['dist', 'out', 'browser', 'query', 'as', 'width', 'height', 'dpr', 'zone', 'places', 'runs', 'pictures', 'limit', 'mbit', 'ping', 'angle', 'title', 'unpack', 'compare', 'try'].map((k) => [k, { type: 'string' }]).concat(['headed', 'load-only', 'trace', 'bench', 'log-pictures', 'steady', 'canvas-pictures', 'clip'].map((k) => [k, { type: 'boolean' }]))) });
const opt = { dist: 'dist', out: 'mac-probe', browser: 'chrome', query: '', as: '', width: '1440', height: '789', dpr: '2', zone: 'refinery', places: '2,1', runs: '3', pictures: '1,3', limit: '540', mbit: '50', ping: '30', angle: platform() === 'darwin' ? 'metal' : '', title: '', ...O };
const W = +opt.width, H = +opt.height, DPR = +opt.dpr, RUNS = +opt.runs, PLACES = opt.places.split(',').map(Number), SAFARI = opt.browser === 'safari' || opt.browser === 'stp', DIST = resolve(opt.dist), OUT = resolve(opt.out), photograph = new Set(opt.pictures.split(',').map(Number));
mkdirSync(OUT, { recursive: true });
/** M3, 'M2 Pro' = what Chrome calls that chip; anything longer is taken as it stands. */
const chip = /^(Apple )?M\d/.test(opt.as) ? `ANGLE (Apple, ANGLE Metal Renderer: Apple ${opt.as.replace('Apple ', '')}, Unspecified Version)` : opt.as;
const T0 = Date.now(), secs = () => (Date.now() - T0) / 1000, say = (...a) => console.log(`[${secs().toFixed(1).padStart(6)}s]`, ...a), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what}: no answer in ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t)); };

if (opt.unpack) {
  let name = '', parts = []; for (const line of readFileSync(opt.unpack, 'utf8').split('\n')) { const m = /PIC-(BEGIN|END|DATA) (\S+)/.exec(line); if (!m) continue; if (m[1] === 'BEGIN') { name = basename(m[2]); parts = []; } else if (m[1] === 'DATA') parts.push(m[2]); else if (name && basename(m[2]) === name) { writeFileSync(join(OUT, name), Buffer.from(parts.join(''), 'base64')); console.log(join(OUT, name)); name = ''; } }
  process.exit(0);
}
if (opt.compare) {
  const found = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? found(join(d, e.name)) : e.name === 'report.json' ? [join(d, e.name)] : [])), rows = [['leg', 'browser', 'graphics', 'run', 'phase', 'median ms', 'p95', 'longest', '>20ms %', 'cpu ms', 'drawn at', 'tier']], starts = [['leg', 'done', 'empty page', 'first paint', 'menu', 'LAUNCH', 'all ready', 'retry ms', 'programs', 'sharpness, run 1: orbit dive crash', 'errors']];
  for (const f of found(resolve(opt.compare)).sort()) {
    const r = JSON.parse(readFileSync(f, 'utf8')), leg = r.title || basename(dirname(f)), gl = (r.page?.gl?.renderer ?? r.control?.renderer ?? '?').replace(/^ANGLE \(|, Unspecified Version\)$/g, '').replace('Apple, ANGLE Metal Renderer: ', 'Metal: ').slice(0, 44), m = r.page?.marks ?? {}, t = (k) => (m[k] === undefined ? '-' : (m[k] / 1000).toFixed(1)), fine = (n) => r.pictures.find((p) => p.name === n)?.crisp ?? '-';
    starts.push([leg, r.finished ? 'yes' : 'NO', r.control?.intervals ? `${r.control.intervals.median} ms, ${r.control.intervals.over20}% late` : '-', t('first-contentful-paint'), t('rud:menu'), t('rud:launch'), t('rud:ready'), (r.retries ?? []).join(' ') || '-', r.page?.link?.n, `${fine('1-orbit')} ${fine('1-dive')} ${fine('1-crash')}`, r.page?.errors?.length ?? '-']);
    for (const p of r.phases ?? []) if (/orbit|entry|dive|crash|tour|^home$/.test(p.phase)) rows.push([leg, (r.browser?.name ?? '').slice(0, 34), gl, p.run, p.phase, p.frames?.median, p.frames?.p95, p.frames?.longest, p.frames?.over20, p.cpu?.median, p.from === p.to ? p.to : `${p.from}>${p.to}`, p.tier]);
  }
  console.log(`\n${table(starts)}\n\n${table(rows)}\n`); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown(starts)}\n\n${markdown(rows)}\n`); process.exit(0);
}

// ── In the page, before anything of the game ─────────────────────────────────────────────────────
/** Records frames, marks, long tasks, compile times and quality changes. Self-contained: it is served as text. */
function recorder(cfg) {
  const now = () => performance.now(), P = (window.__probe = { cfg, frames: [], labels: [], marks: {}, long: [], loaf: [], heap: [], quality: [], errors: [], events: [], blocked: {}, gl: null, contexts: 0, link: { n: 0, first: 0, last: 0, askedMs: 0, longestAsk: 0 }, calls: {}, presses: [], due: [], shooting: 0, slow: [], atLaunch: null, grabs: {}, run: 0, sent: { buf: 0, tex: 0 }, flow: [] });
  if (cfg.dpr && Math.abs(devicePixelRatio - cfg.dpr) > 0.01) { Object.defineProperty(window, 'devicePixelRatio', { get: () => cfg.dpr, configurable: true }); P.events.push([now(), 'pixel ratio emulated']); }
  // ── the network ends here ──
  const own = (u) => { try { const x = new URL(String(u?.url ?? u), location.href); return x.origin === location.origin || x.protocol === 'blob:' || x.protocol === 'data:'; } catch { return false; } }, stop = (u) => { const h = (() => { try { return new URL(String(u?.url ?? u), location.href).host; } catch { return '?'; } })(); P.blocked[h] = (P.blocked[h] ?? 0) + 1; };
  const fetch0 = window.fetch.bind(window); window.fetch = (u, o) => (own(u) ? fetch0(u, o) : (stop(u), /board\.json/.test(String(u?.url ?? u)) ? Promise.resolve(new Response(JSON.stringify(cfg.board), { headers: { 'content-type': 'application/json' } })) : Promise.reject(new TypeError('blocked by the probe'))));
  const open0 = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { if (!own(u)) { stop(u); throw new TypeError('blocked by the probe'); } return open0.call(this, m, u, ...r); };
  if (navigator.sendBeacon) navigator.sendBeacon = (u) => { stop(u); return false; };
  for (const k of ['WebSocket', 'EventSource']) if (window[k]) window[k] = class { constructor(u) { stop(u); throw new TypeError('blocked by the probe'); } };
  // ── what goes wrong ──
  const err = (s) => { if (P.errors.length < 60) P.errors.push(`${(now() / 1000).toFixed(1)}s ${String(s).slice(0, 300)}`); };
  addEventListener('error', (e) => err(e.message || `could not load ${e.target?.src ?? e.target?.href ?? '?'}`), true); addEventListener('unhandledrejection', (e) => err('unhandled: ' + (e.reason?.message ?? e.reason)));
  for (const k of ['error', 'warn']) { const f = console[k].bind(console); console[k] = (...a) => { err(`${k}: ` + a.map((x) => x?.message ?? String(x)).join(' ')); f(...a); }; }
  document.addEventListener('visibilitychange', () => P.events.push([now(), 'page ' + document.visibilityState])); addEventListener('webglcontextlost', () => P.events.push([now(), 'GRAPHICS CONTEXT LOST']), true);
  addEventListener('keydown', (e) => { if (e.isTrusted) P.presses.push([now(), e.code]); }, true);
  // ── the browser's own notes ──
  const watch = (type, f) => { try { new PerformanceObserver((l) => l.getEntries().forEach(f)).observe({ type, buffered: true }); } catch { P.events.push([now(), `no ${type} entries here`]); } };
  watch('mark', (e) => { P.marks[e.name] ??= Math.round(e.startTime); }); watch('paint', (e) => { P.marks[e.name] ??= Math.round(e.startTime); });
  const types = PerformanceObserver.supportedEntryTypes ?? []; P.longSupported = types.includes('longtask'); if (P.longSupported) watch('longtask', (e) => P.long.push([Math.round(e.startTime), Math.round(e.duration)]));
  if (types.includes('long-animation-frame')) watch('long-animation-frame', (e) => { if (e.duration > 70 && P.loaf.length < 600) P.loaf.push([Math.round(e.startTime), Math.round(e.duration), Math.round(e.blockingDuration), (e.scripts ?? []).filter((s) => s.duration > 12).sort((a, b) => b.duration - a.duration).slice(0, 3).map((s) => `${Math.round(s.duration)} ${(s.sourceURL ?? '').split('/').pop().replace(/-[\w-]{8}\.js.*$/, '')}:${s.sourceCharPosition} ${s.sourceFunctionName || s.invoker || s.invokerType}`).join(' + '), P.labels[P.frames.at(-1)?.[2]] ?? '']); });
  setInterval(() => { P.flow.push([Math.round(now()), P.labels[P.frames.at(-1)?.[2]] ?? '', P.frames.length, Math.round(P.sent.buf / 1048576), Math.round(P.sent.tex / 1048576)]); }, 1000);
  if (performance.memory) setInterval(() => P.heap.push([Math.round(now()), Math.round(performance.memory.usedJSHeapSize / 1048576)]), 500);
  // ── the graphics card ──
  const G = window.WebGL2RenderingContext?.prototype;
  if (G) {
    const get = G.getParameter, NAME = 0x9246, blocking = {}; const timed = (k) => { const f = G[k]; blocking[k] = P.calls[k] = { n: 0, ms: 0, longest: 0 }; G[k] = function (...a) { const t = now(); try { return f.apply(this, a); } finally { const d = now() - t, c = P.calls[k]; c.n++; c.ms += d; if (d > c.longest) c.longest = d; } }; };
    const ctx0 = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
      const gl = ctx0.call(this, kind, ...a); if (kind !== 'webgl2' || !gl) return gl; P.contexts++;
      if (!P.gl) { const x = gl.getExtension('WEBGL_debug_renderer_info'), q = (p) => { const v = get.call(gl, p); return ArrayBuffer.isView(v) ? Array.from(v) : v; }; P.gl = { renderer: String(x ? q(NAME) : q(gl.RENDERER)), vendor: String(x ? q(0x9245) : q(gl.VENDOR)), version: String(q(gl.VERSION)), maxTexture: q(gl.MAX_TEXTURE_SIZE), maxRenderbuffer: q(gl.MAX_RENDERBUFFER_SIZE), maxSamples: q(gl.MAX_SAMPLES), maxViewport: q(gl.MAX_VIEWPORT_DIMS), maxLayers: q(gl.MAX_ARRAY_TEXTURE_LAYERS), maxUniformVectors: q(gl.MAX_FRAGMENT_UNIFORM_VECTORS), hdr: !!gl.getExtension('EXT_color_buffer_float'), firstCorner: !!gl.getExtension('WEBGL_provoking_vertex'), hdrSamples: Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? []), parallelCompile: !!gl.getExtension('KHR_parallel_shader_compile'), timer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2') }; }
      return gl; };
    P.told = 0; if (cfg.as) G.getParameter = function (p) { if (p !== NAME) return get.call(this, p); P.told++; return cfg.as; };
    const link0 = G.linkProgram, ask0 = G.getProgramParameter; G.linkProgram = function (p) { const t = now(); P.link.n++; P.link.first ||= t; P.link.last = t; return link0.call(this, p); };
    G.getProgramParameter = function (p, k) { const t = now(), v = ask0.call(this, p, k), d = now() - t; P.link.askedMs += d; if (d > P.link.longestAsk) P.link.longestAsk = d; return v; };
    const size = (k, a) => (k === 'texSubImage3D' ? a[5] * a[6] * a[7] * 4 : k === 'texSubImage2D' && a.length > 7 ? a[4] * a[5] * 4 : a.reduce((n, v) => n || (ArrayBuffer.isView(v) ? v.byteLength : v?.width ? v.width * v.height * 4 : 0), 0));
    for (const k of ['bufferSubData', 'bufferData', 'texSubImage2D', 'texSubImage3D', 'texImage2D']) if (G[k]) { const f = G[k]; G[k] = function (...a) { P.sent[k.slice(0, 3)] += k === 'bufferSubData' && a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : size(k, a); return f.apply(this, a); }; }
    for (const k of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texStorage3D', 'texSubImage3D', 'bufferData', 'renderbufferStorageMultisample', 'readPixels', 'generateMipmap']) if (G[k]) timed(k);
  }
  // ── which call the page hangs in, and experiments that might cure it: --try soft,keep,nostroke,nohud,look ──
  if (cfg.tricks) {
    const tricks = new Set(cfg.tricks.split(',')), kept = (window.__kept = []), dims = (c) => (c ? `${c.constructor?.name} ${c.width ?? ''}x${c.height ?? ''}${c.id ? ' #' + c.id : ''}` : '');
    const hung = (P.hung = (what, ms, from) => { const line = `${(now() / 1000).toFixed(1)}s hung ${Math.round(ms)} ms in ${what} (${P.labels[P.frames.at(-1)?.[2]] ?? ''}, ${P.made ?? 0} canvases made) ${from}`; try { sessionStorage.setItem('probe.hung', (sessionStorage.getItem('probe.hung') ?? '') + line + '\n'); } catch { /* then only here */ } err(line); });
    const clock = (o, k, what) => { const f = o?.[k]; if (typeof f !== 'function') return; o[k] = function (...a) { const t = now(); try { return f.apply(this, a); } finally { const d = now() - t; if (d > 1500) hung(`${k} ${what(this, a)}`, d, (new Error().stack ?? '').split('\n').slice(1, 9).map((x) => x.replace(/https?:\/\/[^/]+\//, '')).join(' < ')); } }; };
    const own2d = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, o, ...a) {
      if (kind !== '2d') return own2d.call(this, kind, o, ...a); P.made = (P.made ?? 0) + 1; if (tricks.has('keep')) kept.push(this); const c = own2d.call(this, kind, tricks.has('soft') ? { ...o, willReadFrequently: true } : o, ...a);
      if (c && tricks.has('nohud') && this.id === 'hud') for (const k of ['drawImage', 'fillText', 'strokeText', 'fill', 'stroke', 'fillRect', 'strokeRect']) c[k] = () => {}; return c; };
    if (window.OffscreenCanvas) { const off = OffscreenCanvas.prototype.getContext; OffscreenCanvas.prototype.getContext = function (...a) { if (tricks.has('keep')) kept.push(this); return off.apply(this, a); }; }
    const bitmap = window.createImageBitmap; window.createImageBitmap = (...a) => bitmap.apply(window, a).then((b) => { if (tricks.has('keep')) { kept.push(b); b.close = () => {}; } return b; });
    const D2 = [CanvasRenderingContext2D.prototype, window.OffscreenCanvasRenderingContext2D?.prototype]; if (tricks.has('nostroke')) for (const c of D2) if (c) c.stroke = c.strokeRect = () => {};
    for (const c of D2) for (const k of ['drawImage', 'getImageData', 'putImageData', 'fillText', 'strokeText', 'fill', 'stroke', 'fillRect', 'clearRect', 'measureText', 'clip', 'save', 'restore', 'createPattern']) clock(c, k, (me, a) => `on ${dims(me.canvas)} of ${dims(typeof a[0] === 'object' ? a[0] : null)}`);
    if (G) for (const k of Object.getOwnPropertyNames(G)) { const d = Object.getOwnPropertyDescriptor(G, k); if (typeof d?.value === 'function' && k !== 'constructor') clock(G, k, (_, a) => dims(a.find((x) => x && typeof x === 'object' && x.width))); }
    // --try trail: after everything that has to do with canvases and bitmaps, ask the browser's painting channel for one pixel. The first question that is not answered names what killed it.
    if (tricks.has('trail')) {
      const c = own2d.call(Object.assign(document.createElement('canvas'), { width: 4, height: 4 }), '2d', { willReadFrequently: true }), read = Object.getPrototypeOf(c).getImageData, fill = Object.getPrototypeOf(c).fillRect, trail = []; let asked = 0, dead = false;
      const mark = (what) => { trail.push(`${now().toFixed(0)} ${what}`); if (trail.length > 400) trail.splice(0, 200); }, check = (after) => { if (dead) return; const t = now(); fill.call(c, asked % 4, 0, 1, 1); read.call(c, 0, 0, 1, 1); asked++; const d = now() - t; if (d > 1500) { dead = true; hung(`the question after ${after} (number ${asked}); since the last answer: ${trail.slice(-60).join(' | ')}`, d, ''); } trail.length = 0; };
      const wrap = (o, k, what, ask) => { const f = o?.[k]; if (typeof f !== 'function') return; o[k] = function (...a) { const r = f.apply(this, a), w = `${k} ${what(this, a)}`; mark(w); if (ask(this, a)) check(w); return r; }; }, big = (x) => x && typeof x === 'object' && x.width;
      for (const o of D2) for (const k of ['drawImage', 'getImageData', 'putImageData', 'fillText', 'strokeText', 'fill', 'stroke', 'fillRect', 'strokeRect', 'clearRect', 'clip', 'createPattern', 'createLinearGradient', 'createRadialGradient']) wrap(o, k, (me, a) => `${dims(me.canvas)}${big(a[0]) ? ' of ' + dims(a[0]) : ''}`, (me, a) => k === 'drawImage' && (a[0]?.id === 'view' || !a[0]?.getContext));
      if (G) for (const k of ['texImage2D', 'texSubImage2D', 'texSubImage3D']) wrap(G, k, (_, a) => dims(a.find(big)), (_, a) => a.some(big));
      wrap(HTMLCanvasElement.prototype, 'getContext', (me, a) => `${a[0]} ${dims(me)}`, () => true); for (const k of ['toBlob', 'toDataURL']) wrap(HTMLCanvasElement.prototype, k, dims, () => true); const bm = window.createImageBitmap; window.createImageBitmap = (...a) => { const w = `createImageBitmap ${a[0]?.constructor?.name} ${a[0]?.width ?? a[0]?.size ?? ''}x${a[0]?.height ?? ''} ${a.length > 2 ? a.slice(1, 5).join(',') : ''}`; mark(w); const p = bm.apply(window, a); check(w); return p.then((b) => { mark(w + ' done'); check(w + ' done'); return b; }); };
      wrap(window.ImageBitmap?.prototype, 'close', dims, () => true); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf((t) => { mark('frame'); check('the pause before a frame'); f(t); mark('frame over'); check('a frame'); }); setInterval(() => check('a pause'), 100);
    }
    clock(HTMLCanvasElement.prototype, 'getContext', (me, a) => `${a[0]} ${dims(me)}`); let t0 = now(); setInterval(() => { const t = now(); if (t - t0 > 4000) hung('something between two timers', t - t0, `kept ${kept.length}`); t0 = t; }, 200);
  }
  // ── every frame ──
  const game = () => window.__rud?.game, label = (g) => { const st = g?.state, p = g?.s?.sim.phase; return !P.marks['rud:launch'] && !window.__ready ? 'loading' : st === 'home' ? (g.stage.ready > 0 ? 'home' : 'home, building') : st === 'flight' || st === 'crash' || st === 'replay' ? (p === 'approach' ? 'dive' : p) : st ?? 'loading'; };
  let cpu = 0, hooked = null, last = 0, was = '', q = '', since = {}, run = null, hit = 0, links = 0, sent = 0;
  /** A picture must not look like a slow computer to the game's automatic quality: those frames are kept from it. */
  const hook = (g) => { hooked = g; const frame = g.frame, E = g.engine, adapt = E.adapt; g.frame = function (...a) { const t = now(); try { return frame.apply(g, a); } finally { cpu += now() - t; if (P.wantGrab) { const n = P.wantGrab; P.wantGrab = null; grab(g, n); } } }; if (typeof adapt === 'function') E.adapt = function (...a) { if (P.shooting || cfg.steady) return; return adapt.apply(E, a); }; };
  const loop = (t) => {
    requestAnimationFrame(loop); const g = game(); if (g && g.engine && hooked !== g) hook(g); const l = label(g), s = g?.s?.sim, E = g?.engine;
    if (l !== was) { P.events.push([now(), `${was || 'start'} -> ${l}`]); was = l; since = { t: now() }; } if (g?.s && g.s !== run) { P.run++; hit = 0; } run = g?.s; if (s && !hit && s.sinceImpact >= 0) hit = now(); if (!P.atLaunch && P.marks['rud:launch']) P.atLaunch = { programs: P.link.n };
    if (E?.quality && E.stats) { const k = `${E.quality.tier} ${E.stats.w}x${E.stats.h} @${E.stats.scale}`; if (k !== q) { P.quality.push([Math.round(now()), P.run, l, E.quality.tier, E.stats.w, E.stats.h, E.stats.scale, E.canvas?.width ?? 0, E.canvas?.height ?? 0]); q = k; } }
    let i = P.labels.indexOf(l); if (i < 0) i = P.labels.push(l) - 1;
    if (last) P.frames.push([+t.toFixed(1), +(t - last).toFixed(2), i, P.run, P.shooting ? 1 : 0, +cpu.toFixed(1), E?.stats.scale ?? 0, E?.stats.calls ?? 0, E?.stats.triangles ?? 0]); let up = 0; for (const k in P.calls) up += P.calls[k].ms;
    // a frame is late because of what was done after the one before it
    if (last && t - last > 40 && l !== 'loading' && !P.shooting) P.slow.push([Math.round(t), Math.round(t - last), l, P.run, g?.stage?.work.did ?? '', P.link.n - links, Math.round(up - sent), Math.round(cpu)]); links = P.link.n; sent = up; last = t; cpu = 0;
    // moments worth a picture, by the clock of the simulation
    const after = hit ? now() - hit : -1; if (s && P.run) for (const [name, ok] of [['orbit', l === 'orbit' && s.phaseTime > 3], ['entry', l === 'entry' && s.phaseTime > 0.5], ['dive', l === 'dive' && s.phaseTime > 1.6], ['impact', after > 120], ['crash-1s', after > 1000 && l === 'crash'], ['crash-3s', after > 3000 && l === 'crash'], ['crash-8s', after > 8000 && l === 'crash'], ['tour', l === 'tour' && now() - since.t > 2500], ['invoice', l === 'invoice' && now() - since.t > 1500]]) { const k = `${P.run}-${name}`; if (ok && !(k in P.grabs)) { P.grabs[k] = null; P.due.push(k); } }
  };
  requestAnimationFrame(loop);
  // ── pictures without the browser's help: the exact frame, 3D and instruments, at the canvas's own resolution ──
  const flip = (gl) => { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8ClampedArray(w * h * 4), row = w * 4, fb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer)); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); const tmp = new Uint8ClampedArray(row); for (let y = 0; y < h >> 1; y++) { const a = y * row, b = (h - 1 - y) * row; tmp.set(px.subarray(a, a + row)); px.copyWithin(a, b, b + row); px.set(tmp, b); } for (let i = 3; i < px.length; i += 4) px[i] = 255; return new ImageData(px, w, h); };
  const grab = (g, name) => {
    P.shooting++; const v = g.engine.canvas, c = document.createElement('canvas'); c.width = v.width; c.height = v.height; const x = c.getContext('2d', { willReadFrequently: true }), note = { w: v.width, h: v.height, how: 'pixels read back', hud: true };
    try { x.putImageData(flip(g.engine.renderer.getContext()), 0, 0); try { x.drawImage(document.getElementById('hud'), 0, 0, c.width, c.height); } catch { note.hud = false; } note.url = c.toDataURL('image/jpeg', 0.92); } catch (e) { note.error = String(e?.message ?? e); }
    P.grabs[name] = note; setTimeout(() => P.shooting--, 60);
  };
  P.grab = (name) => { P.wantGrab = name; };
  /** Everything so far, without the pictures. */
  P.report = () => { const g = game(), n = performance.getEntriesByType('navigation')[0]; return JSON.stringify({ ...P, grabs: undefined, cfg: undefined, now: Math.round(now()), programs: window.__rud?.programs?.() ?? [], times: g?.times, timeline: performance.getEntriesByType('mark').filter((m) => m.name.startsWith('rud:')).map((m) => [Math.round(m.startTime), m.name.slice(4)]), arrivals: performance.getEntriesByType('resource').filter((e) => e.startTime < (P.marks['rud:launch'] ?? 1e9)).map((e) => [e.name.split('/').pop().replace(/-[\w-]{8}\.(js|css|woff2|wasm)$/, '.$1'), Math.round((e.encodedBodySize || 0) / 1024), Math.round(e.startTime), Math.round(e.responseEnd)]).sort((a, b) => a[3] - b[3]), early: (() => { const at = P.marks['rud:launch'] ?? 1e9, f = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')].filter((e) => e.startTime < at); return { files: f.length, kB: Math.round(f.reduce((s, e) => s + (e.encodedBodySize || 0), 0) / 1024), there: Math.round(f.filter((e) => e.responseEnd <= at).reduce((s, e) => s + (e.encodedBodySize || 0), 0) / 1024) }; })(), state: g ? { state: g.state, phase: g.s?.sim.phase, total: g.s?.sim.total, tier: g.engine?.quality.tier, stats: g.engine?.stats, overloaded: g.engine?.governor?.overloaded } : null, window: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, screen: [screen.width, screen.height], visible: document.visibilityState, focus: document.hasFocus() }, ua: navigator.userAgent, cores: navigator.hardwareConcurrency, deviceMemory: navigator.deviceMemory ?? null, nav: n ? { responseEnd: Math.round(n.responseEnd), dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) } : null, crash: g?.summary ? { total: g.summary.total, code: g.summary.code, place: g.summary.place } : null }); };
}

/**
 * Sharp or enlarged? Brightness curvature between neighbouring pixels against curvature two pixels apart, middle tile of all tiles with contrast.
 * Measured on frames of this game: 0.54 to 0.70 drawn pixel for pixel, 0.38 to 0.41 enlarged from three quarters of the pixels (each way), 0.34 to 0.37
 * from half, 0.29 to 0.31 from a third. That was at 1280x720; at 640x350 pixel for pixel gives only 0.45 to 0.52 and three quarters 0.43 to 0.49.
 * So: no absolute scale. Compare pictures of the same moment at the same window size.
 */
function crispOf(d, w, h, n) {
  const S = 32, out = [], L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = 0.299 * d[i * n] + 0.587 * d[i * n + 1] + 0.114 * d[i * n + 2];
  for (let ty = 2; ty + S + 2 <= h; ty += S) for (let tx = 2; tx + S + 2 <= w; tx += S) {
    let fine = 0, wide = 0; for (let y = ty; y < ty + S; y++) for (let x = tx, i = y * w + tx; x < tx + S; x++, i++) { const c = 2 * L[i]; fine += Math.abs(c - L[i - 1] - L[i + 1]) + Math.abs(c - L[i - w] - L[i + w]); wide += Math.abs(c - L[i - 2] - L[i + 2]) + Math.abs(c - L[i - 2 * w] - L[i + 2 * w]); }
    if (wide / (2 * S * S) > 2) out.push(fine / wide);
  }
  out.sort((x, y) => x - y); return { crisp: out.length ? +out[out.length >> 1].toFixed(2) : null, tiles: out.length };
}
/** Just enough of a PNG reader for screenshots. */
function readPng(buf) {
  let p = 8, w = 0, h = 0, bits = 8, kind = 6; const parts = []; while (p < buf.length) { const n = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), at = p + 8; if (t === 'IHDR') { w = buf.readUInt32BE(at); h = buf.readUInt32BE(at + 4); bits = buf[at + 8]; kind = buf[at + 9]; } else if (t === 'IDAT') parts.push(buf.subarray(at, at + n)); p += n + 12; }
  const n = kind === 6 ? 4 : kind === 2 ? 3 : 0, B = bits / 8; if (!n || B < 1) throw new Error(`PNG kind ${kind}, ${bits} bits`); const raw = inflateSync(Buffer.concat(parts)), bpp = n * B, row = w * bpp; let prev = new Uint8Array(row); const out = new Uint8Array(w * h * n);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], line = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1));
    if (f === 1) for (let i = bpp; i < row; i++) line[i] += line[i - bpp]; else if (f === 2) for (let i = 0; i < row; i++) line[i] += prev[i];
    else if (f === 3) for (let i = 0; i < row; i++) line[i] += ((i < bpp ? 0 : line[i - bpp]) + prev[i]) >> 1;
    else if (f === 4) for (let i = 0; i < row; i++) { const a = i < bpp ? 0 : line[i - bpp], b = prev[i], c = i < bpp ? 0 : prev[i - bpp], q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    if (B === 1) out.set(line, y * row); else for (let i = 0; i < w * n; i++) out[y * w * n + i] = line[i * B]; prev = line;
  }
  return { w, h, n, d: out };
}

// ── The site, from this machine only ─────────────────────────────────────────────────────────────
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream' }, PACKED = /\.(html|js|css|wasm|glb|json|svg|bin)$/;
const BOARD = { v: 2, updated: 1, top: [['MAVIS', 12.5e9], ['DUTCH', 9.77e9], ['KERB', 6.1e9]].map(([name, score], i) => ({ id: 't' + i, name, score, at: 1.79e9, code: 'A' + 'ABC'[i], verified: true, place: 'the Consulting Firm' })), doom: [], recent: [] };
/** Red element, green 2D canvas, blue WebGL canvas: does this machine keep 60 Hz with nothing to do, and does the browser draw at all? Without the 2D canvas in Safari: on GitHub's
 * virtual Macs its card refuses the memory for one (the canvas answers "invalid state"), and the page that comes next, in the same process, then waits 15 s for its first picture. */
const CONTROL = `<!doctype html><meta charset=utf-8><title>control</title><style>html,body{margin:0;height:100%;overflow:hidden}div,canvas{position:absolute;top:0;height:100%;width:33.4%}</style><div style="left:0;background:#e01818"></div><canvas id=a style="left:33.3%" width=300 height=300></canvas><canvas id=b style="left:66.6%" width=300 height=300></canvas><script>
const a=${SAFARI?'null':"document.getElementById('a').getContext('2d')"},gl=document.getElementById('b').getContext('webgl2'),t=[];function f(x){t.push(x);if(a){a.fillStyle='#18c018';a.fillRect(0,0,300,300)}if(gl){gl.clearColor(.1,.1,.9,1);gl.clear(gl.COLOR_BUFFER_BIT)}requestAnimationFrame(f)}requestAnimationFrame(f);
window.__control=()=>{const d=t.slice(10).map((x,i,v)=>i?x-v[i-1]:0).slice(1),e=gl&&gl.getExtension('WEBGL_debug_renderer_info');let read=a?'ok':'not asked';if(a)try{a.getImageData(1,1,1,1)}catch(x){read=String(x.message||x)}return{intervals:d,renderer:gl?String(gl.getParameter(e?e.UNMASKED_RENDERER_WEBGL:gl.RENDERER)):null,canvasReadback:read,screen:[screen.width,screen.height],dpr:devicePixelRatio,inner:[innerWidth,innerHeight],visible:document.visibilityState}}</script>`;
async function serve() {
  const cfg = { dpr: SAFARI ? DPR : 0, as: chip, steady: !!opt.steady, board: BOARD, tricks: opt.try ?? '' }, index = readFileSync(join(DIST, 'index.html'), 'utf8').replace(/<head>/i, '<head><script src="__probe.js"></script>');
  const guard = { 'content-security-policy': "connect-src 'self' blob: data:", 'cache-control': 'max-age=600' };
  const small = new Map(), pack = (f) => { let b = small.get(f); if (!b) small.set(f, (b = gzipSync(readFileSync(f)))); return b; };
  const srv = createServer((q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), send = (code, type, body) => { r.writeHead(code, { 'content-type': type, ...guard }); r.end(body); };
    if (p === '/rud/' || p === '/rud/index.html') return send(200, MIME['.html'], index);
    if (p === '/rud/__probe.js') return send(200, MIME['.js'], `window.__crispOf=${crispOf};(${recorder})(${JSON.stringify(cfg)});`);
    if (p === '/rud/__control') return send(200, MIME['.html'], CONTROL);
    const f = p.startsWith('/rud/') ? resolve(DIST, p.slice(5)) : ''; if (!f.startsWith(DIST + sep) || !existsSync(f) || statSync(f).isDirectory()) return send(404, 'text/plain', 'not here');
    if (PACKED.test(f)) { const b = pack(f); r.writeHead(200, { 'content-type': MIME[extname(f)], 'content-encoding': 'gzip', 'content-length': b.length, ...guard }); r.end(b); return; } // as GitHub Pages does
    send(200, MIME[extname(f)] ?? 'application/octet-stream', readFileSync(f));
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); return { srv, base: `http://127.0.0.1:${srv.address().port}/rud/` };
}

// ── Two ways to hold a browser: Playwright (Chrome, Chromium, WebKit) and Apple's own driver (Safari) ─
function playwright() {
  for (const root of [process.env.PLAYWRIGHT_ROOT, join(process.cwd(), 'pw'), process.cwd(), import.meta.dirname, '/opt/node22/lib/node_modules'].filter(Boolean)) try { return createRequire(join(root, 'x.js'))('playwright'); } catch { /* next */ }
  throw new Error('playwright is not installed here (npm i --no-save playwright)');
}
async function openPlaywright(base) {
  const pw = playwright(), webkit = opt.browser === 'webkit', angle = opt.angle && !webkit ? ['--use-gl=angle', `--use-angle=${opt.angle}`, ...(opt.angle === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : ['--enable-gpu'])] : [], args = webkit ? [] : [...angle, '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--window-position=0,0'];
  const browser = await (webkit ? pw.webkit : pw.chromium).launch({ headless: !opt.headed, args, ...(opt.browser === 'chrome' ? { channel: 'chrome' } : opt.browser === 'chromium' ? { channel: 'chromium' } : {}) });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, reducedMotion: 'no-preference' }), page = await ctx.newPage(), said = new Set();
  if (!webkit && +opt.mbit) { const c = await ctx.newCDPSession(page); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: false, latency: +opt.ping, downloadThroughput: +opt.mbit * 125000, uploadThroughput: 1.25e6 }); }
  await ctx.route((u) => !u.href.startsWith(new URL(base).origin) && u.protocol.startsWith('http'), (r) => r.abort());
  page.on('crash', () => said.add('THE TAB CRASHED')); page.on('console', (m) => { if (/^(warning|error)$/.test(m.type()) && said.size < 40 && !/Content Security Policy|ERR_FAILED|preload/.test(m.text())) said.add(`${m.type()}: ${m.text().slice(0, 240)}`); });
  let gpu = null; if (!webkit) try { const c = await browser.newBrowserCDPSession(), i = await within(c.send('SystemInfo.getInfo'), 15000, 'SystemInfo'); gpu = { devices: i.gpu.devices, features: i.gpu.featureStatus, workarounds: i.gpu.driverBugWorkarounds, model: i.modelName }; } catch (e) { gpu = { error: e.message }; }
  return {
    name: `${webkit ? 'Playwright WebKit' : opt.browser === 'chrome' ? 'Chrome' : 'Chromium'} ${browser.version()} ${opt.headed ? 'headed' : 'headless'}`, args, gpu, said, goto: (u) => page.goto(u, { waitUntil: 'commit', timeout: 60000 }), eval: (js) => page.evaluate(js), press: (k) => page.keyboard.press(k), shot: () => page.screenshot({ scale: 'device', timeout: 45000, animations: 'allow', caret: 'initial' }),
    jpeg: async (buf) => { const p = await ctx.newPage(); try { return Buffer.from(await within(p.evaluate(async (b64) => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' })), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d', { willReadFrequently: true }).drawImage(i, 0, 0); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; }, buf.toString('base64')), 60000, 'jpeg'), 'base64'); } finally { await p.close(); } },
    trace: opt.trace && !webkit ? { start: () => browser.startTracing(page, { path: join(OUT, 'trace.json'), categories: ['gpu', 'viz', 'cc', 'toplevel', 'v8', 'blink.user_timing', 'devtools.timeline', 'disabled-by-default-gpu.service', 'disabled-by-default-devtools.timeline', 'gpu.angle', 'disabled-by-default-v8.cpu_profiler'] }), stop: () => browser.stopTracing() } : null, close: () => within(browser.close(), 15000, 'close').catch(() => {}),
  };
}
async function openSafari() {
  const stp = opt.browser === 'stp', bin = process.env.PROBE_DRIVER ?? (stp ? '/Applications/Safari Technology Preview.app/Contents/MacOS/safaridriver' : '/usr/bin/safaridriver'), caps = JSON.parse(process.env.PROBE_CAPS ?? 'null') ?? { browserName: stp ? 'Safari Technology Preview' : 'safari' } /* the two variables let chromedriver stand in where there is no Safari */, port = 4400 + (process.pid % 500), driver = spawn(bin, /chromedriver/.test(bin) ? [`--port=${port}`] : ['-p', String(port)], { stdio: 'inherit' });
  const call = (method, path, body, ms = 60000) => new Promise((ok, no) => { const data = body === undefined ? null : Buffer.from(JSON.stringify(body)), r = request({ host: '127.0.0.1', port, method, path, headers: data ? { 'content-type': 'application/json; charset=utf-8', 'content-length': data.length } : {} }, (res) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => { clearTimeout(t); let v; try { v = JSON.parse(Buffer.concat(c).toString('utf8') || '{}').value; } catch { no(new Error(`safaridriver ${path}: HTTP ${res.statusCode}`)); return; } if (res.statusCode >= 400 || v?.error) no(new Error(`safaridriver ${path.split('/').slice(3).join('/')}: ${v?.error} ${String(v?.message).slice(0, 200)}`)); else ok(v); }); }); const t = setTimeout(() => r.destroy(new Error(`safaridriver ${path}: no answer in ${ms / 1000} s`)), ms); r.on('error', (e) => { clearTimeout(t); no(e); }); if (data) r.write(data); r.end(); });
  for (let i = 0; ; i++) try { await call('GET', '/status', undefined, 5000); break; } catch (e) { if (i > 30) throw e; await sleep(500); }
  let s; for (let i = 0; ; i++) try { s = await call('POST', '/session', { capabilities: { alwaysMatch: caps } }, 90000); break; } catch (e) { say('no Safari session yet:', e.message); if (i > 2) { driver.kill(); throw e; } await sleep(4000); }
  const S = `/session/${s.sessionId}`, js = (script, args = []) => call('POST', `${S}/execute/sync`, { script, args }); await call('POST', `${S}/timeouts`, { script: 60000, pageLoad: 90000 });
  const KEY = { Space: ' ', Escape: '\uE00C', KeyR: 'r' }, name = `${s.capabilities.browserName} ${s.capabilities.browserVersion} (${s.capabilities['safari:platformBuildVersion'] ?? s.capabilities.platformName})`;
  // The page area, not the window, has to have the wanted size. Done on the control page: by the time the game opens it fits already.
  let w = W, h = H + 90; const fit = async () => { for (let i = 0; i < 4; i++) { const [iw, ih] = await js('return [innerWidth, innerHeight]'); if (iw === W && ih === H) return; if (i) { w += W - iw; h += H - ih; } await call('POST', `${S}/window/rect`, { x: 0, y: 0, width: w, height: h }); await sleep(500); } };
  return { name, args: [], gpu: null, said: new Set(), goto: async (u) => { await call('POST', `${S}/url`, { url: u }, 95000); await fit().catch((e) => say('window size:', e.message)); }, eval: (x) => js(`return (${x})`), press: async (k) => { await call('POST', `${S}/actions`, { actions: [{ type: 'key', id: 'k', actions: [{ type: 'keyDown', value: KEY[k] }, { type: 'pause', duration: 60 }, { type: 'keyUp', value: KEY[k] }] }] }); }, shot: async () => Buffer.from(await call('GET', `${S}/screenshot`, undefined, 45000), 'base64'), trace: null, close: async () => { await call('DELETE', S, undefined, 15000).catch(() => {}); driver.kill(); } };
}

// ── Numbers ──────────────────────────────────────────────────────────────────────────────────────
const spread = (v) => { const s = [...v].sort((a, b) => a - b), at = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return s.length ? { n: s.length, median: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1), longest: +s[s.length - 1].toFixed(0), over20: +((100 * s.filter((x) => x > 20).length) / s.length).toFixed(0), fps: +(1000 / (s.reduce((a, b) => a + b, 0) / s.length)).toFixed(0) } : null; };
/** One row per run and phase, in the order they happened. Frames during a picture do not count. */
function phases(r) {
  const rows = new Map(); for (const f of r.frames) { const run = f[3], l = r.labels[f[2]], k = `${run} ${l}`; if (!rows.has(k)) rows.set(k, { run, phase: l, from: f[0], to: f[0], all: [], cpu: [], calls: 0, tris: 0 }); const o = rows.get(k); o.to = f[0]; if (!f[4]) { o.all.push(f[1]); o.cpu.push(f[5]); } o.calls = Math.max(o.calls, f[7]); o.tris = Math.max(o.tris, f[8]); }
  return [...rows.values()].map((o) => { const inside = (t) => t >= o.from - 1 && t <= o.to, long = r.long.filter((l) => inside(l[0])), heap = r.heap.filter((h) => inside(h[0])).map((h) => h[1]), before = r.quality.filter((q) => q[0] <= o.from + 40).at(-1), during = r.quality.filter((q) => q[0] > o.from + 40 && q[0] <= o.to), q0 = before ?? during[0], q1 = during.at(-1) ?? before; const c = spread(o.cpu);
    return { run: o.run, phase: o.phase, seconds: +((o.to - o.from) / 1000).toFixed(1), frames: spread(o.all), cpu: c && { median: c.median, p95: c.p95, longest: c.longest }, drawCalls: o.calls, triangles: o.tris, longTasks: r.longSupported ? { n: long.length, ms: long.reduce((a, l) => a + l[1], 0), longest: Math.max(0, ...long.map((l) => l[1])) } : null, heapMB: heap.length ? Math.max(...heap) : null, tier: q1?.[3] ?? null, from: q0 ? `${q0[4]}x${q0[5]}` : null, to: q1 ? `${q1[4]}x${q1[5]}` : null, scale: q1?.[6] ?? null, canvas: q1 ? `${q1[7]}x${q1[8]}` : null, changes: during.length }; });
}
function table(rows) { const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i] ?? '-').length))); return rows.map((r) => r.map((c, i) => (i < 2 ? String(c ?? '-').padEnd(w[i]) : String(c ?? '-').padStart(w[i]))).join('  ')).join('\n'); }
function markdown(rows) { return [rows[0], rows[0].map(() => '---'), ...rows.slice(1)].map((r) => `| ${r.map((c) => c ?? '-').join(' | ')} |`).join('\n'); }

// ── The visit ────────────────────────────────────────────────────────────────────────────────────
const R = { title: opt.title, when: new Date().toISOString(), commit: process.env.PROBE_COMMIT ?? process.env.GITHUB_SHA ?? null, options: opt, machine: { os: `${platform()} ${release()} ${arch()}`, image: [process.env.ImageOS, process.env.ImageVersion].filter(Boolean).join(' ') || null, cpu: cpus()[0]?.model, cores: cpus().length, memoryGB: +(totalmem() / 2 ** 30).toFixed(1) }, browser: null, control: null, start: {}, phases: [], pictures: [], notes: [] };
const { srv, base } = await serve(); let D = null, last = null, blind = !!opt['canvas-pictures'], finished = false;
const note = (s) => { R.notes.push(`${secs().toFixed(0)}s ${s}`); say('NOTE', s); };
const ask = (js, ms = 30000) => within(D.eval(js), ms, 'the page'), peek = async () => { asked = secs(); try { return JSON.parse(await ask(`JSON.stringify((()=>{const P=window.__probe,g=window.__rud?.game,s=g?.s?.sim;return{run:P?.run??0,label:P?.labels[P.frames.at(-1)?.[2]]??'',launch:!!(P?.marks['rud:launch']||window.__ready),built:!!P?.marks['rud:ready'],state:g?.state??'',step:s?.step??-1,hit:s?.sinceImpact??-1,place:s?.place??0,due:P?.due??[],dead:!!document.querySelector('.scr.on.fatal,#boot.dead')}})())`)); } finally { asked = 0; } };
/** The keyboard, as a player would. If the driver's key does not reach the page, by hand, and say so. */
async function key(k, by, ok) { await D.press(k); const t = secs(); for (let byHand = false; ; await sleep(40)) { const s = await peek(); if (ok(s)) return s; if (!byHand && secs() - t > 6) { byHand = true; note(`the ${k} key did nothing for 6 s: ${by} called instead`); await ask(`void window.__rud.game.${by}()`); } if (secs() - t > 40) throw new Error(`${k} did nothing`); } }
const collect = async () => { try { last = JSON.parse(await ask('window.__probe.report()', 60000)); } catch (e) { note('could not collect: ' + e.message); } return last; };
async function picture(name) {
  const file = join(OUT, name), t = secs();
  try {
    await ask('void window.__probe.shooting++'); let buf; try { buf = await within(D.shot(), 50000, 'screenshot'); } finally { await ask('void setTimeout(()=>window.__probe.shooting--,80)').catch(() => {}); }
    writeFileSync(file + '.png', buf); R.pictures.push({ name, file: name + '.png', took: +(secs() - t).toFixed(1), now: (await peek()).label });
  } catch (e) { note(`picture ${name}: ${e.message}`); }
  if (!SAFARI && !blind) return; // the browser's own picture is empty on some virtual Macs: read the pixels ourselves as well
  try { await ask(`void window.__probe.grab(${JSON.stringify(name)})`); let g = null; for (let i = 0; i < 40 && !g; i++) { await sleep(250); g = JSON.parse(await ask(`JSON.stringify(window.__probe.grabs[${JSON.stringify(name)}]||null)`, 60000)); } if (g?.url) { writeFileSync(file + '-canvas.jpg', Buffer.from(g.url.split(',')[1], 'base64')); R.pictures.push({ name: name + ' (canvas)', file: name + '-canvas.jpg', w: g.w, h: g.h, hud: g.hud, how: g.how }); } else note(`canvas ${name}: ${g?.error ?? 'nothing'}`); } catch (e) { note(`canvas ${name}: ${e.message}`); }
}
/** What the browser's processes hold, every few seconds: on a Mac by kind (IOAccelerator = the graphics card's share), and how much of the machine is left. */
const memory = []; let watching = platform() === 'darwin' && !opt['no-memory'];
async function watchMemory() {
  const run = (cmd, ...a) => new Promise((ok) => execFile(cmd, a, { timeout: 9000, maxBuffer: 4e6 }, (e, out) => ok(String(out ?? '')))), MB = { KB: 1 / 1024, MB: 1, GB: 1024 };
  const kindsOf = (o, from, most) => [...o.matchAll(/^\s*([\d.]+) (KB|MB|GB)\s.*?\s\d+\s+(\S.*)$/gm)].map((m) => [m[3].trim(), Math.round(m[1] * MB[m[2]])]).filter((k) => k[1] > from && !/TOTAL/i.test(k[0])).sort((a, b) => b[1] - a[1]).slice(0, most);
  while (watching) {
    const t = +secs().toFixed(1), row = { t }, list = (await run('ps', '-axo', 'pid=,rss=,command=')).split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean);
    const gpu = list.filter((m) => /WebKit\.GPU|--type=gpu-process/.test(m[3]) && !/safaridriver|ps -axo/.test(m[3])).sort((a, b) => b[2] - a[2])[0], page = list.filter((m) => /WebKit\.WebContent|--type=renderer/.test(m[3])).sort((a, b) => b[2] - a[2])[0];
    if (gpu) { const o = await run('sudo', '-n', 'footprint', gpu[1]), total = o.match(/Footprint:\s*([\d.]+) (KB|MB|GB)/); row.pid = +gpu[1]; row.gpu = total ? Math.round(total[1] * MB[total[2]]) : Math.round(gpu[2] / 1024); row.kinds = kindsOf(o, 7, 5); }
    if (gpu && row.gpu > 1200 && !memory.some((m) => m.sizes)) { const o = await run('sudo', '-n', 'vmmap', gpu[1]), n = {}; for (const m of o.matchAll(/^(IOAccelerator|IOSurface|MALLOC_LARGE|Owned)[^\n]*?\[\s*([\d.]+[KMG])/gm)) { const k = `${m[1]} ${m[2]}`; n[k] = (n[k] ?? 0) + 1; } row.sizes = Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, c]) => `${c} x ${k}`).join(', '); }
    if (page) { row.page = Math.round(page[2] / 1024); if (opt.browser !== 'chrome') { const o = await run('sudo', '-n', 'footprint', page[1]), m = o.match(/Footprint:\s*([\d.]+) (KB|MB|GB)/); if (m) row.page = Math.round(m[1] * MB[m[2]]); row.inPage = kindsOf(o, 15, 7); } } row.free = +((await run('memory_pressure', '-Q')).match(/free percentage:\s*(\d+)/)?.[1] ?? -1); row.label = was0; memory.push(row);
    if (gpu && page) pids = [page[1], gpu[1]];
    await sleep(2500);
  }
}
let was0 = '', since0 = 0, frozen = '', asked = 0, pids = null;
/** The page has not answered for a while: what do its two processes do? */
async function watchFreeze() {
  const run = (cmd, ...a) => new Promise((ok) => execFile(cmd, a, { timeout: 40000, maxBuffer: 4e6 }, (e, out, err) => ok(String(out ?? '') + (e ? String(err ?? e.message) : ''))));
  while (watching && opt.browser !== 'chrome') {
    await sleep(400); if (!asked || secs() - asked < 2.5 || !pids || !was0) continue; const at = asked; frozen = `the page has not answered since ${at.toFixed(1)} s (${was0})\n`;
    const look = async (what, pid) => { const f = join(OUT, `sample-${what}.txt`), said = await run('sudo', '-n', 'sample', pid, '1', '10', '-mayDie', '-file', f); await run('sudo', '-n', 'chmod', '644', f); let o = ''; try { o = readFileSync(f, 'utf8'); } catch { o = said; }
      const lines = o.split('Total number in stack')[0].split('\n').filter((l) => /^\s+[+!:| ]*\s*\d+ /.test(l)).map((l) => l.replace(/\s+\(in ([^)]+)\).*$/, ' ($1)')); return `-- ${what} ${pid}, looked at until ${secs().toFixed(1)} s, ${o.length} characters, taken ${o.match(/^Date\/Time:\s*(.*)$/m)?.[1] ?? '?'}\n${lines.length ? lines.slice(0, what === 'page' ? 170 : 420).join('\n') : o.slice(0, 1500)}`; };
    frozen += (await Promise.all([look('page', pids[0]), look('card', pids[1])])).join('\n'); while (asked === at) await sleep(200); frozen += `\nthe page answered again, or not, at ${secs().toFixed(1)} s`; return;
  }
}
const taken = new Set();
/** Follow the flight until `done` says so; pictures as they come due. */
async function follow(done, shoot) { let was = '', top = 0; while (secs() < +opt.limit) { let s; try { s = await peek(); } catch (e) { note(e.message); await sleep(1000); continue; } if (s.run < top) for (const l of (await ask(`sessionStorage.getItem('probe.hung')`).catch(() => ''))?.split('\n') ?? []) if (l) say(l.slice(0, 900)); if (s.run < top) throw new Error('the page started over: the browser threw it away, or the game reloaded itself'); top = s.run; if (s.label !== was) { was0 = `${s.run} ${s.label}`; since0 = secs(); if (opt.browser !== 'chrome') await collect(); say(`run ${s.run}: ${s.label}`, s.built ? '' : '(still building)'); was = s.label; } if (s.dead) throw new Error('the game gave up (its fatal screen is showing)'); for (const n of s.due) if (!taken.has(n)) { taken.add(n); if (shoot) await picture(n); } if (done(s)) return s; await sleep(120); } throw new Error(`time is up (${opt.limit} s) in phase ${was}`); }

/** The clip a player would post: made by the game, opened by the browser's own player, four moments of it kept. */
async function film() {
  for (const format of ['wide', 'tall']) try {
    say(`filming ${format}`); const r = JSON.parse(await ask(`(async()=>{const g=window.__rud.game,t=performance.now(),steps=[];const b=await g.makeClip({code:g.s.code,name:'MAVIS',format:'${format}',onProgress(p){steps.push(p)},signal:new AbortController().signal}),made=performance.now()-t,v=document.createElement('video');v.muted=true;v.playsInline=true;v.src=URL.createObjectURL(b);
      const until=(e,ms)=>new Promise((ok,no)=>{v.addEventListener(e,()=>ok(),{once:true});v.addEventListener('error',()=>no(new Error('the player says '+(v.error&&v.error.message||v.error&&v.error.code))),{once:true});setTimeout(()=>no(new Error('no '+e)),ms)});await until('loadeddata',20000);
      const c=document.createElement('canvas'),k=480/Math.max(v.videoWidth,v.videoHeight),x=c.getContext('2d',{willReadFrequently:true}),pics=[];c.width=v.videoWidth*k;c.height=v.videoHeight*k;for(const f of [.04,.3,.55,.97]){const seen=until('seeked',15000);v.currentTime=v.duration*f;await seen;await new Promise(r=>setTimeout(r,150));x.drawImage(v,0,0,c.width,c.height);pics.push(c.toDataURL('image/jpeg',.85))}
      return JSON.stringify({type:b.type,MB:+(b.size/1e6).toFixed(2),notes:b.notes,made:Math.round(made),duration:v.duration,w:v.videoWidth,h:v.videoHeight,steps:steps.length,sound:v.webkitAudioDecodedByteCount??(v.audioTracks&&v.audioTracks.length)??null,pics})})()`, 240000));
    r.pics.forEach((u, i) => { const file = `clip-${format}-${i + 1}.jpg`; writeFileSync(join(OUT, file), Buffer.from(u.split(',')[1], 'base64')); R.pictures.push({ name: `clip-${format}-${i + 1}`, file }); }); delete r.pics; (R.clips ??= {})[format] = r; say(`clip ${format}: ${JSON.stringify(r)}`);
  } catch (e) { note(`clip ${format}: ${e.message}`); }
}
const untrace = async () => { const t = D?.trace; if (!t) return; D.trace = null; await within(t.stop(), 60000, 'trace').then(() => say('trace.json written'), (e) => note(e.message)); };
async function visit() {
  D = SAFARI ? await openSafari() : await openPlaywright(base); R.browser = { name: D.name, args: D.args, gpu: D.gpu }; say(D.name, D.gpu?.devices?.[0]?.deviceString ?? '');
  await D.goto(base + '__control'); await sleep(3000); const c = JSON.parse(await ask('JSON.stringify(window.__control())')); R.control = { ...c, intervals: spread(c.intervals) };
  try { const i = readPng(await within(D.shot(), 45000, 'screenshot')), at = (x) => { const k = ((i.h >> 1) * i.w + Math.floor(i.w * x)) * i.n; return [...i.d.subarray(k, k + 3)]; }, is = (p, k) => p[k] > 110 && p.every((v, j) => j === k || v < p[k] * 0.6), p = [at(1 / 6), at(1 / 2), at(5 / 6)]; R.control.drawn = { element: is(p[0], 0), canvas2d: is(p[1], 1), webgl: is(p[2], 2), pixels: p, size: [i.w, i.h] }; blind = blind || !(R.control.drawn.element && R.control.drawn.canvas2d && R.control.drawn.webgl); } catch (e) { R.control.drawn = { error: e.message }; blind = true; }
  say('control page:', JSON.stringify(R.control)); if (blind && !opt['canvas-pictures']) note('this browser does not show what it draws in its own screenshots (known for Safari 27.2 on GitHub\'s virtual Macs, actions/runner-images#15474): pictures are read back from the canvas, timings still count');
  if (D.trace) await D.trace.start().catch((e) => note('trace: ' + e.message));
  const t0 = secs(); await D.goto(base + (opt.query ? '?' + opt.query : '')); let s = null; while (!(s = await peek().catch(() => null))?.launch) { if (secs() > +opt.limit || s?.dead) throw new Error(s?.dead ? 'the game gave up while loading' : 'LAUNCH never became ready'); await sleep(60); }
  R.start.launchSeen = +(secs() - t0).toFixed(1); say(`LAUNCH works after ${R.start.launchSeen} s`);
  if (opt['load-only']) { for (;;) { s = await peek().catch(() => s); if (s.built) break; if (secs() > +opt.limit) throw new Error('the world was never complete'); await sleep(250); } await sleep(1500); await picture('home'); await collect(); await untrace(); finished = true; return; }
  // 1: whoever is quick. LAUNCH the moment it works, with everything else still being built behind the picture.
  const fly = (place) => ask(`void (window.__rud.game.autopilot=window.__rud.pilot(${JSON.stringify(opt.zone)},{burn:true,place:${place}}))`), toTheEnd = async (run) => { const load = loadavg()[0]; await follow((x) => x.run === run && x.label === 'invoice', photograph.has(run)); const seen = secs(); await follow(() => secs() - seen > 2.5, photograph.has(run)); await collect(); say(`run ${run} is over: ${last?.crash?.total?.toLocaleString('en')} dollars at place ${last?.crash?.place}, load average ${load.toFixed(1)} -> ${loadavg()[0].toFixed(1)}`); };
  await fly(PLACES[0]); const pressed = secs(); await key('Space', 'start', (x) => x.state === 'flight'); R.start.flying = +(secs() - pressed).toFixed(2); await toTheEnd(1); await untrace(); if (opt.clip) await film();
  // 2: R on the invoice, R in the middle of the crash
  const retry = async (run) => { await key('KeyR', 'retry', (x) => x.run === run); await sleep(300); (R.retries ??= []).push(Math.round(await ask('window.__rud.game.times.retry'))); };
  if (RUNS > 1) { await retry(2); await follow((x) => x.hit > 120 || x.label === 'invoice', false); await retry(3); await toTheEnd(3); }
  // 3: home, and across the globe to somewhere else
  await key('Escape', 'menu', (x) => x.label.startsWith('home')); await sleep(4000); if (photograph.size) await picture('9-home'); await collect();
  if (RUNS > 2) { await fly(PLACES[1] ?? PLACES[0]); await ask(`void window.__rud.game.start(${PLACES[1] ?? PLACES[0]})`); photograph.add(4); await toTheEnd(4); }
  finished = true;
  if (opt.bench) try {
    say('bench'); R.bench = JSON.parse(await ask(`(async()=>{const R=window.__rud,g=R.game,E=g.engine,gl=E.renderer.getContext(),px=new Uint8Array(4),out=[],nap=(ms)=>new Promise(r=>setTimeout(r,ms));for(const t of ['low','medium','high','ultra']){g.freeze(false);g.menu();g.stage.setTier(t);await nap(2500);while(g.stage.work.open.length)await nap(100);g.freeze(true);
      for(const where of ['globe','city']){R.dropIn(${PLACES[0]});if(where==='globe'){g.menu();g.start();R.step(1/60,20);}else{R.until('approach');R.skip(2);}const v=[];for(let i=0;i<6;i++){const a=performance.now();for(let k=0;k<4;k++)g.frame(1/240);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);v.push((performance.now()-a)/4);await nap(0);}v.sort((a,b)=>a-b);out.push({tier:t+' '+where,size:E.stats.w+'x'+E.stats.h,ms:+v[3].toFixed(1)});}}g.freeze(false);g.menu();return JSON.stringify(out)})()`, 240000));
  } catch (e) { note('bench: ' + e.message); }
}
function publish() {
  const r = last; for (const p of R.pictures) if (p.file.endsWith('.png')) try { const i = readPng(readFileSync(join(OUT, p.file))); Object.assign(p, { w: i.w, h: i.h, ...crispOf(i.d, i.w, i.h, i.n) }); } catch (e) { p.error = e.message; }
  if (r) { const { frames, labels, long, loaf, heap, ...rest } = r; Object.assign(R, { page: { ...rest, longest: loaf.sort((a, b) => b[1] - a[1]).slice(0, 25) }, phases: phases(r) }); writeFileSync(join(OUT, 'frames.json'), JSON.stringify({ columns: ['time', 'interval', 'label', 'run', 'picture', 'cpu', 'scale', 'calls', 'triangles'], labels, frames, long, heap, quality: r.quality })); }
  R.said = [...(D?.said ?? [])]; R.memory = memory; R.finished = finished; writeFileSync(join(OUT, 'report.json'), JSON.stringify(R, null, 1));
  const gpu = r?.gl?.renderer ?? R.control?.renderer ?? '?', soft = /swiftshader|llvmpipe|basic render|software/i.test(gpu), m = r?.marks ?? {}, q = r?.quality ?? [], ms = (k) => (m[k] === undefined ? '-' : (m[k] / 1000).toFixed(1) + ' s');
  const head = [`${opt.title || 'probe'}: ${R.browser?.name ?? opt.browser}, ${R.machine.cpu}, ${R.machine.cores} cores, ${R.machine.memoryGB} GB, ${R.machine.image ?? R.machine.os}`, `graphics: ${gpu}${soft ? '   << SOFTWARE, NOT A REAL GRAPHICS CARD' : ''}${opt.as ? `   (the game asked ${r?.told ?? 0} times and was told: ${chip})` : ''}`, `limits: first corner ${r?.gl?.firstCorner}, texture ${r?.gl?.maxTexture}, samples ${r?.gl?.maxSamples}, half-float target ${r?.gl?.hdr}, parallel compile ${r?.gl?.parallelCompile}`,
    `empty page: ${JSON.stringify(R.control?.intervals)}, drawn: ${JSON.stringify(R.control?.drawn && { ...R.control.drawn, pixels: undefined })}`, `start: first paint ${ms('first-contentful-paint')}, menu ${ms('rud:menu')}, live scene ${ms('rud:scene')}, LAUNCH ${ms('rud:launch')}, everything built ${ms('rud:ready')}; before LAUNCH ${r?.early?.kB} kB in ${r?.early?.files} files (${r?.early?.there} kB there) over ${+opt.mbit && !SAFARI && opt.browser !== 'webkit' ? `${opt.mbit} Mbit/s, ${opt.ping} ms` : 'the local line'}; SPACE to flight ${R.start.flying ?? '-'} s; key R to picture ${(R.retries ?? []).join(', ') || '-'} ms`,
    `shaders: ${r?.atLaunch?.programs} programs asked for before LAUNCH, ${r?.link.n} in all, between ${((r?.link.first ?? 0) / 1000).toFixed(1)} and ${((r?.link.last ?? 0) / 1000).toFixed(1)} s, main thread waited ${Math.round(r?.link.askedMs ?? 0)} ms for them (longest ${Math.round(r?.link.longestAsk ?? 0)} ms)`, `quality: ${q.map((x) => `${(x[0] / 1000).toFixed(1)}s ${x[2]} ${x[3]} ${x[4]}x${x[5]} (${x[6]})`).join('  ->  ') || '-'}`];
  const rows = [['run', 'phase', 's', 'frames', 'median ms', 'p95', 'longest', '>20ms %', 'cpu ms', 'cpu p95', 'drawn at', 'tier', 'changes', 'long tasks', 'worst', 'heap MB', 'calls', 'tris k'], ...R.phases.map((p) => [p.run, p.phase, p.seconds, p.frames?.n, p.frames?.median, p.frames?.p95, p.frames?.longest, p.frames?.over20, p.cpu?.median, p.cpu?.p95, p.from === p.to ? p.to : `${p.from}>${p.to}`, p.tier, p.changes, p.longTasks?.n, p.longTasks?.longest, p.heapMB, p.drawCalls, Math.round(p.triangles / 1000)])];
  const pics = R.pictures.map((p) => `${p.name} ${p.w}x${p.h}${p.crisp != null ? ` sharpness ${p.crisp}` : ''}`).join(', '), late = (r?.slow ?? []).filter((x) => x[3]), slow = [...late.filter((x) => x[3] === 1 && x[1] > 75).sort((a, b) => b[1] - a[1]).slice(0, 70), ...late.filter((x) => x[3] > 1).sort((a, b) => b[1] - a[1]).slice(0, 15)].sort((a, b) => a[0] - b[0]), built = [...(r?.programs ?? [])].sort((a, b) => a.drawn - b.drawn), tail = [`frames over 40 ms once flying (${late.length}; here those over 75 ms in the first flight and the 15 longest after it): ${slow.map(([t, d, l, , did, links, up, own]) => `${(t / 1000).toFixed(1)}s ${d} ms ${l}${did ? ` [${did}]` : ''}${links ? ` +${links} programs` : ''}${up > 4 ? ` upload ${up}` : ''}${own > 20 ? ` own ${own}` : ''}`).join(' | ') || 'none'}`,
    `what kept the page busy (start s, ms, of that blocked; the scripts: ms chunk:position function; loading and the first flight, over 70 ms): ${(r?.loaf ?? []).slice(0, 90).map(([t, d, b, who, l]) => `${(t / 1000).toFixed(1)}s ${d}/${b} ${l} {${who}}`).join(' | ') || '-'}`, `files before LAUNCH (kB, start > end ms): ${(r?.arrivals ?? []).map(([n, kB, a, b]) => `${n} ${kB} ${a}>${b}`).join(' | ') || '-'}`,
    `programs as they were drawn first (whose/what asked>compiled>drawn, ms it held up the card): ${built.map((b) => `${b.of}/${b.name} ${[b.asked, b.linked, b.drawn].map((x) => (x / 1000).toFixed(1)).join('>')} ${b.cost}`).join(' | ') || '-'}`, `timeline: ${(r?.timeline ?? []).map(([t, n]) => `${n} ${(t / 1000).toFixed(1)}`).join(', ')}`,
    `memory (s, phase: graphics process MB [by kind], page MB, machine free %):\n${memory.map((m) => `        ${m.t} ${m.label}: ${m.gpu ?? '-'} [${(m.kinds ?? []).map((k) => k.join(' ')).join(', ')}] pid ${m.pid ?? '-'}, page ${m.page ?? '-'} [${(m.inPage ?? []).map((k) => k.join(' ')).join(', ')}], free ${m.free}${m.sizes ? `\n            regions: ${m.sizes}` : ''}`).join('\n')}`,
    `sent to the card (s, phase, frames so far, buffers MB, pictures MB, sums): ${(r?.flow ?? []).filter((_, i) => i % 2 === 0).map((f) => `${(f[0] / 1000).toFixed(0)} ${f[1]} ${f[2]} ${f[3]} ${f[4]}`).join(' | ')}`,
    `pictures: ${pics || 'none'}   (sharpness: no absolute scale, compare the same moment at the same window size only; whether the picture is enlarged is in the column drawn at)`, `errors: ${[...new Set([...(r?.errors ?? []), ...R.said])].slice(0, 12).join('\n        ') || 'none'}`, `blocked: ${JSON.stringify(r?.blocked ?? {})}`, ...(R.bench ? [`bench (no 60 Hz limit): ${R.bench.map((b) => `${b.tier} ${b.size} ${b.ms} ms`).join(', ')}`] : []), ...R.notes.map((n) => 'note: ' + n)];
  if (frozen) console.log(`what the graphics process does while the page hangs:\n${frozen}`);
  console.log(`\n${'='.repeat(120)}\n${head.join('\n')}\n\n${table(rows)}\n\n${tail.join('\n')}\n${'='.repeat(120)}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${head[0]}\n\n${head.slice(1).map((l) => `- ${l}`).join('\n')}\n\n${markdown(rows)}\n\n${tail.map((l) => `- ${l.replaceAll('\n', '<br>')}`).join('\n')}\n\n`);
}
/** The artifact store is out of reach from some networks, the log is not. */
async function printPictures() {
  for (const p of R.pictures) try {
    const f = join(OUT, p.file), out = p.file.replace(/\.png$/, '.jpg'); let b = readFileSync(f);
    if (p.file.endsWith('.png')) { if (D?.jpeg) b = await D.jpeg(b); else if (platform() === 'darwin') { execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', f, '--out', join(OUT, out)], { stdio: 'ignore' }); b = readFileSync(join(OUT, out)); } else continue; }
    const s = b.toString('base64'), lines = [`PIC-BEGIN ${opt.title ? opt.title + '-' : ''}${out}`]; for (let i = 0; i < s.length; i += 4000) lines.push('PIC-DATA ' + s.slice(i, i + 4000)); lines.push(`PIC-END ${opt.title ? opt.title + '-' : ''}${out}`); await new Promise((ok) => process.stdout.write(lines.join('\n') + '\n', ok));
  } catch (e) { say(`could not print ${p.file}: ${e.message}`); }
}
const dog = setTimeout(() => { note('hard stop'); publish(); process.exit(3); }, (+opt.limit + 75) * 1000);
void watchMemory(); const freeze = watchFreeze(); let code = 0; try { await visit(); } catch (e) { note('STOPPED: ' + e.message); code = 1; if (D && !/started over/.test(e.message)) await collect(); }
watching = false; await Promise.race([freeze, sleep(25000)]); clearTimeout(dog); publish(); if (opt['log-pictures']) await printPictures(); await D?.close(); srv.close(); process.exit(code);
