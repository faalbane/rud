// What makes a picture late on a phone, from LAUNCH to the bill, on RETRY and in a second town. Plays the finished build in real time on a machine that is made as slow as a phone, and names the cause of every late picture.
//   npx vite build --sourcemap hidden && node tools/lab/phone.mjs [--dist dist | --dists before=../old/dist,after=dist] [--runs 3] [--slow 4] [--hz 30] [--then 1]
//     --browser chrome | chromium | webkit    --card: only small draws are drawn (a machine without a graphics card counts as one with an endlessly fast one: what is left is the page's own work)
//     --slow 4: the page's thread is stopped three quarters of the time (Chrome).  --hz 30: requestAnimationFrame comes every second time and timers every 30 ms, as on an iPhone in Low Power Mode; 60 = as it is
//     --wait 3: seconds somebody looks at the home screen before he presses LAUNCH.  --mbit 30 --ping 50: the line.  --then 1: afterwards a second flight, to that town
//     --width 430 --height 745 --dpr 3        --profile no: without the profiler (cleaner numbers, no names)     --list 24: how many of the late pictures are listed per run
//     --cold: every run gets shader texts that no cache of the browser, the driver or the system has seen: a phone's first flight after a release
//     --sample 0-3,3-6: what Safari's graphics process does in these seconds after LAUNCH works (Mac, --browser webkit): the threads that are busy, and with what
//     --trace: what the graphics process does on its main thread meanwhile (Chrome)      --shot file: a picture of the end      --out file.json: everything, for later
//   A Mac with a real graphics chip: anywhere.sh <worktree> <name> macos-26 "npx vite build --sourcemap hidden | tail -1 && node tools/lab/phone.mjs --runs 3" ""
//
// Late = more than 1.4 times the beat of the display (one more refresh than there should have been). The cause is what the page did between the two pictures: our own parts (sim = the physics, cam = the camera, the modules, draw = handing the picture to the
// graphics process, hud, sound, work = what is built behind the picture, by name), uploads, programs, garbage collection, or none of it: then the graphics process was not ready ("card").
import { execFile, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from '../serve.mjs';
const S = (d) => ({ type: 'string', default: d }), B = { type: 'boolean', default: false }, mac = process.platform === 'darwin', win = process.platform === 'win32';
const { values: o } = parseArgs({ options: { dist: S('dist'), dists: S(''), browser: S(mac || win ? 'chrome' : 'chromium'), runs: S('3'), slow: S('4'), hz: S('30'), wait: S('3'), mbit: S('30'), ping: S('50'), place: S('2'), then: S(''), zone: S('downtown'), width: S('430'), height: S('745'), dpr: S('3'), query: S('q=low'), card: B, trace: B, headed: B, headless: B, profile: S('yes'), list: S('24'), steps: S('24'), limit: S('200'), shot: S(''), out: S(''), first: S('5'), long: S('25'), cold: B, sample: S('') } }), here = dirname(fileURLToPath(import.meta.url));
const pw = (() => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), here, '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('no playwright'); })();
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), blink = o.browser !== 'webkit' && o.browser !== 'firefox', T0 = Date.now(), say = (...x) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0).padStart(4)}s]`, ...x);
const cost = (() => { let best = 1e9; for (let i = 0; i < 5; i++) { const t = performance.now(); let x = 1; for (let k = 0; k < 3e7; k++) x = (x * 1664525 + 1013904223) | 0; if (x === 7) console.log(''); best = Math.min(best, performance.now() - t); } return best; })();
console.log(`this machine: ${cpus().length} x ${cpus()[0].model.trim()}, a fixed piece of work takes ${cost.toFixed(0)} ms; the page ${o.slow} times slower, ${o.hz} pictures a second at most, ${o.width}x${o.height} points, ratio ${o.dpr}${o.card ? ', only small draws are drawn' : ''}`);

// ── In the page ──────────────────────────────────────────────────────────────────────────────────
const COLS = ['t', 'd', 'phase', 'own', 'sim', 'steps', 'cam', 'space', 'ship', 'sky', 'land', 'buildings', 'cars', 'fx', 'streetside', 'draw', 'hud', 'sound', 'work', 'rest', 'bytes', 'sending', 'links', 'firsts', 'reading', 'scale', 'calls', 'tris', 'bodies', 'shown', 'x', 'y', 'z', 'cx', 'cy', 'cz', 'since', 'late0', 'spent', 'dt'], AT = Object.fromEntries(COLS.map((k, i) => [k, i]));
/** Self-contained: runs in the page before anything of the game. */
function recorder(cfg) {
  const now = () => performance.now(), C = cfg.cols.length, N = 12000, R = (window.__rec = { rows: new Float64Array(N * C), n: 0, phases: [], did: {}, big: {}, prog: {}, asked: {}, leg: 1, errors: [], steps: [], held: [], on: false }), at = cfg.at, cur = new Float64Array(C);
  const real = window.requestAnimationFrame.bind(window);
  if (cfg.hz === 30) { // A phone that saves its battery or has got hot: every second refresh, and timers in steps of 30 ms. After a late picture an iPhone does not wait for the next turn, it begins the next one at once, and that one ends with the display again
    // (WebKit: AnimationFrameRate.cpp, halfSpeedThrottlingReasons; RemoteLayerTreeDrawingAreaProxy.mm, commitLayerTree, "sending missed didRefreshDisplay"). Here it begins with the next of the sixty turns of the real display: a little too late, never too early.
    let q = [], id = 0, first = 0, slot = -1, armed = false; const arm = () => { if (!armed) { armed = true; real(pump); } }, pump = (t) => { armed = false; first ||= t; const k = Math.floor((t - first) * 0.03 + 0.2); if (k <= slot) { arm(); return; } slot = k; const l = q; q = []; for (const x of l) if (x[1]) x[1](t); if (q.length) arm(); };
    window.requestAnimationFrame = (f) => { q.push([++id, f]); arm(); return id; }; window.cancelAnimationFrame = (i) => { for (const x of q) if (x[0] === i) x[1] = null; };
    const timer = window.setTimeout.bind(window); window.setTimeout = (f, ms = 0, ...a) => { const t = now(), due = t + Math.max(1, +ms || 0); return timer(f, Math.ceil(due / 30) * 30 - t, ...a); };
  }
  addEventListener('error', (e) => { R.errors.push(String(e.message)); }); addEventListener('unhandledrejection', (e) => { R.errors.push(String(e.reason?.message ?? e.reason)); });
  // ── the graphics card: what is sent, built, drawn first, read ──
  const G = WebGL2RenderingContext.prototype, bytes = (k, a) => (k === 'texSubImage3D' ? (a[8] && (ArrayBuffer.isView(a[10]) || a[10]?.width || typeof a[10] === 'number') ? a[5] * a[6] * a[7] * (a[8] === 0x1903 ? 1 : a[8] === 0x8227 ? 2 : 4) : 0) : k === 'texSubImage2D' && a.length > 7 ? a[4] * a[5] * (a[6] === 0x1903 ? 1 : a[6] === 0x8227 ? 2 : 4) : k === 'bufferSubData' && a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : k === 'bufferData' && a[4] ? a[4] * a[1].BYTES_PER_ELEMENT : a.reduce((n, v) => n || (ArrayBuffer.isView(v) ? v.byteLength : v?.width ? v.width * v.height * 4 : 0), 0));
  let bigB = 0, big = ''; for (const k of ['bufferSubData', 'bufferData', 'texSubImage2D', 'texSubImage3D', 'texImage2D', 'generateMipmap', 'compressedTexSubImage3D']) if (G[k]) { const f = G[k]; G[k] = function (...a) { const t = now(), r = f.apply(this, a), b = bytes(k, a); cur[at.sending] += now() - t; cur[at.bytes] += b; if (b > bigB) { bigB = b; big = `${k} ${Math.round(b / 1024)}K`; } return r; }; }
  // Questions: in Safari the page stands still until the graphics process has worked off everything before them.
  for (const k of ['readPixels', 'getBufferSubData', 'clientWaitSync', 'getSyncParameter', 'getError', 'finish', 'checkFramebufferStatus', 'getProgramParameter', 'getShaderParameter', 'getParameter', 'getQueryParameter', 'getActiveUniform', 'getUniformLocation', 'getActiveAttrib', 'getAttribLocation', 'getProgramInfoLog', 'getShaderInfoLog', 'getUniformBlockIndex'])
    if (G[k]) { const f = G[k], q = (R.asked[k] = [0, 0, 0]); G[k] = function (...a) { const t = now(), r = f.apply(this, a), d = now() - t; cur[at.reading] += d; q[0]++; q[1] += d; if (d > q[2]) q[2] = d; return r; }; }
  // The same for everything painted on flat canvases, and for what a page may ask about its own layout: only what takes long, and who asked.
  const slow = (O, k, get = '') => { const D = O && Object.getOwnPropertyDescriptor(O, k); if (!D) return; const on = get || 'value', f = D[on]; if (typeof f !== 'function') return; D[on] = function (...a) { const t = now(), r = f.apply(this, a), d = now() - t; if (d >= 4) R.held.push([k, d, t, window.__rud?.game?.state ?? '', d >= 8 ? new Error().stack.split('\n').slice(0, 7) : []]); return r; }; Object.defineProperty(O, k, D); };
  for (const O of [CanvasRenderingContext2D.prototype, window.OffscreenCanvasRenderingContext2D?.prototype]) { for (const k of ['drawImage', 'fillText', 'strokeText', 'measureText', 'fill', 'stroke', 'fillRect', 'clearRect', 'putImageData', 'getImageData', 'createPattern', 'clip', 'save', 'restore', 'setTransform']) slow(O, k); slow(O, 'font', 'set'); }
  for (const k of ['toDataURL', 'toBlob', 'getContext']) slow(HTMLCanvasElement.prototype, k); for (const k of ['width', 'height']) slow(HTMLCanvasElement.prototype, k, 'set'); for (const k of ['getBoundingClientRect', 'getClientRects']) slow(Element.prototype, k); for (const k of ['offsetWidth', 'offsetHeight']) slow(HTMLElement.prototype, k, 'get'); slow(ImageBitmap.prototype, 'close');
  if (cfg.cold) { const kinds = new WeakMap(), make = G.createShader, text = G.shaderSource; G.createShader = function (k) { const x = make.call(this, k); if (x) kinds.set(x, k); return x; }; // one more way out that nobody ever takes: another text, another key in every cache
    G.shaderSource = function (x, t) { return text.call(this, x, /^#version 300 es/.test(t) ? t.replace(/void\s+main\s*\(\s*(void)?\s*\)\s*\{/, (m) => `${m} if (${kinds.get(x) === 0x8b31 ? `gl_VertexID == -${cfg.cold}` : `gl_FragCoord.x == -${cfg.cold}.0`}) return;`) : t); }; }
  const names = new WeakMap(), drawn = new WeakSet(); let prog = null, firsts = '', links = ''; const link = G.linkProgram, src = G.getShaderSource, use = G.useProgram;
  G.linkProgram = function (p) { const n = this.getAttachedShaders(p).map((x) => /#define SHADER_NAME ([^\n]*)/.exec(src.call(this, x) ?? '')?.[1] ?? '?').pop(); names.set(p, n); cur[at.links]++; links += ` ${n}`; return link.call(this, p); }; G.useProgram = function (p) { prog = p; return use.call(this, p); };
  let area = 0; const view = G.viewport; G.viewport = function (x, y, w, h) { area = w * h; return view.call(this, x, y, w, h); };
  const wrap = (O, k) => { const f = O[k]; if (!f) return; O[k] = function (...a) { const small = area <= 4096; if (prog && !drawn.has(prog)) { drawn.add(prog); cur[at.firsts]++; firsts += ` ${names.get(prog)}${small ? '' : '!'}`; } if (cfg.card && !small) return; return f.apply(this, a); }; };
  for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) wrap(G, k); const ext = G.getExtension; G.getExtension = function (n) { const x = ext.call(this, n); if (n === 'WEBGL_multi_draw' && x && !x.__w) { x.__w = true; for (const k of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) wrap(x, k); } return x; };
  // ── the game: whose time it is ──
  const clock = (O, k, col) => { const f = O?.[k]; if (typeof f !== 'function' || f.__c) return; const g = function (...a) { const t = now(); try { return f.apply(this, a); } finally { cur[at[col]] += now() - t; } }; g.__c = true; O[k] = g; };
  let hooked = null, seen = null, sound = null; const hook = (g) => {
    hooked = g; const S = g.stage; clock(g, 'frame', 'own'); clock(g.director, 'update', 'cam'); clock(S.engine, 'render', 'draw'); clock(g.hud, 'draw', 'hud'); clock(S.work, 'tick', 'work'); clock(g, 'follow', 'rest'); clock(g, 'grab', 'rest'); clock(S, 'pins', 'hud');
    const step = S.work.step, nth = new WeakMap(); S.work.step = function (j) { const t = now(), n = (nth.get(j) ?? 0) + 1; nth.set(j, n); try { return step.call(this, j); } finally { const d = now() - t; if (d > 3) R.steps.push([j.name, n, t, d, g.state, g.s?.sim.phase ?? '']); } };
    const turn = S.turn; S.turn = function (m, f, e) { const t = now(); try { return turn.call(this, m, f, e); } finally { const c = at[m.object?.name] ?? (m === S.parts.fx.m ? at.fx : at.rest); cur[c] += now() - t; } };
    const frame = g.frame; g.frame = function (dt) { cur[at.dt] = dt * 1000; return frame.call(this, dt); };
  };
  const label = (g) => { const st = g.state, p = g.s?.sim.phase; return st === 'flight' || st === 'replay' ? (p === 'approach' ? 'dive' : p === 'entry' ? 'fall' : p) : st === 'invoice' ? 'bill' : st; };
  R.stop = () => { R.on = false; const n = R.n; return { cols: cfg.cols, steps: R.steps, rows: Array.from(R.rows.subarray(0, n * C), (v) => Math.round(v * 1000) / 1000), phases: R.phases, did: R.did, big: R.big, prog: R.prog, asked: R.asked, errors: R.errors, held: R.held, origin: performance.timeOrigin }; };
  let last = 0, lastShown = 0; const tick = (t) => {
    requestAnimationFrame(tick); const g = window.__rud?.game; if (!g?.stage?.engine) return; if (hooked !== g) hook(g); const s = g.s?.sim; if (s && s !== seen) { seen = s; const f = s.tick; s.tick = function (i) { const a = now(); try { return f.call(this, i); } finally { cur[at.sim] += now() - a; cur[at.steps]++; } }; } const A = g.audio?.engine; if (A && A !== sound) { sound = A; clock(A, 'update', 'sound'); }
    // what has been done since the last picture belongs to the interval that ends now
    if (last && R.on && R.n < N) {
      const i = R.n++, W = g.stage.work, E = g.engine, l = `${label(g)}${R.leg > 1 ? ` ${R.leg}` : ''}`; let p = R.phases.indexOf(l); if (p < 0) p = R.phases.push(l) - 1; cur[at.t] = last; cur[at.d] = t - last; cur[at.phase] = p; cur[at.scale] = E.stats.scale; cur[at.calls] = E.stats.calls; cur[at.tris] = E.stats.triangles; cur[at.bodies] = s?.bodies?.length ?? 0; cur[at.since] = s?.sinceImpact ?? -1; cur[at.spent] = W.spent;
      if (s) { const a = g.s.alpha, q = s.rocket.pos, b = s.rocket.prev, c = g.engine.camera.position; cur[at.shown] = s.time + a / 60; cur[at.x] = b[0] + (q[0] - b[0]) * a; cur[at.y] = b[1] + (q[1] - b[1]) * a; cur[at.z] = b[2] + (q[2] - b[2]) * a; cur[at.cx] = c.x; cur[at.cy] = c.y; cur[at.cz] = c.z; }
      R.rows.set(cur, i * C); if (W.did) R.did[i] = W.did; if (bigB > 65536) R.big[i] = big; if (firsts || links) R.prog[i] = `${links && `asked for${links}`}${firsts && ` drawn first${firsts}`}`;
    }
    cur.fill(0); bigB = 0; big = firsts = links = ''; last = t; void lastShown;
  };
  requestAnimationFrame(tick);
}

// ── Names out of a minified build ────────────────────────────────────────────────────────────────
const maps = new Map(), B64 = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
function mapOf(dist, file) {
  const f = join(dist, 'assets', `${file}.map`); if (maps.has(f)) return maps.get(f); if (!existsSync(f)) { maps.set(f, null); return null; }
  const m = JSON.parse(readFileSync(f, 'utf8')), lines = []; let src = 0, line = 0, col = 0; for (const l of m.mappings.split(';')) { const segs = []; let gen = 0; for (const s of l.split(',')) { if (!s) continue; const v = []; let shift = 0, n = 0; for (const c of s) { const d = B64[c]; n |= (d & 31) << shift; if (d & 32) shift += 5; else { v.push(n & 1 ? -(n >> 1) : n >> 1); n = shift = 0; } } gen += v[0]; if (v.length > 3) { src += v[1]; line += v[2]; col += v[3]; segs.push([gen, src, line, col]); } } lines.push(segs); }
  const r = { lines, sources: m.sources.map((x) => x.replace(/^(\.\.\/)+/, '').replace(/^src\//, '').replace(/.*node_modules\//, '')), text: m.sourcesContent?.map((x) => x?.split('\n')) }; maps.set(f, r); return r;
}
function where(dist, frame) {
  if (!frame.url) return frame.functionName || '(anonymous)'; const file = frame.url.split('/').pop().split('?')[0], m = mapOf(dist, file), own = frame.functionName || '';
  const segs = m?.lines[frame.lineNumber]; if (!segs?.length) return `${own || '(anonymous)'} ${file.replace(/-[\w-]{8}\.js/, '')}:${frame.lineNumber + 1}:${frame.columnNumber}`;
  let a = 0, b = segs.length - 1; while (a < b) { const c = (a + b + 1) >> 1; if (segs[c][0] <= frame.columnNumber) a = c; else b = c - 1; } const [, s, l, c] = segs[a], text = m.text?.[s]?.[l] ?? '', near = own.length > 2 ? own : (/([\w$]+)\s*(?:=|:|\()?\s*(?:function|\(|async)?[^\w]*$/.exec(text.slice(Math.max(0, c - 40), c))?.[1] ?? own);
  return `${m.sources[s].split('/').slice(-2).join('/')}:${l + 1} ${near || text.slice(c, c + 24)}`;
}

// ── What another process does (macOS, `sample`) ───────────────────────────────────────────────────
/** A thread that waits, and what makes its waiting somebody's business: it asked the compiler, the card or the sound for something. */
const IDLE = /^(mach_msg|__workq_kernreturn|semaphore_|__psynch_|__ulock_wait|kevent|start_wqthread|_pthread_wqthread|__semwait_signal|poll|__select|swtch_pri)/, ASKS = /newRenderPipeline|newLibrary|newComputePipeline|\b(rx|gl|egl|sh)::|\bCG[A-Z]|MTL|Metal|waitUntil|AudioUnit|AudioOutput|AudioComponent|AVAudio|IOSurface|IOAccel|IOGPU|RemoteDisplayList|RemoteImageBuffer|RemoteRenderingBackend::|sendSync|dispatch_sync|dispatch_once|reply_sync|BlockedOn/;
/** The call tree of every thread that did something: chains without a branch in one line. */
function busy(text, least = 0.04) {
  const out = [], all = text.split('\nCall graph:\n')[1]?.split('\n\n')[0].split('\n') ?? [], threads = []; let up = [];
  for (const l of all) { const m = /^([ +!:|]*)(\d+) (.*)$/.exec(l); if (!m) continue; const x = { d: m[1].length, n: +m[2], w: m[3].replace(/ {2}\[0x[^\]]*\].*$/, '').replace(/ \+ \d+.*$/, '').replace(/\(in (WebCore|WebKit|libobjc.A.dylib|JavaScriptCore)\)/, '').trim(), kids: [] }; while (up.length && up.at(-1).d >= x.d) up.pop(); if (up.length) up.at(-1).kids.push(x); else threads.push(x); up.push(x); }
  const own = new Map(), count = (x, asks) => { const on = asks || ASKS.test(x.w), v = IDLE.test(x.w) ? (on ? x.n : 0) : x.kids.length ? sum(x.kids.map((k) => count(k, on))) + Math.max(0, x.n - sum(x.kids.map((k) => k.n))) : x.n; own.set(x, v); return v; }, rest = (x) => own.get(x); for (const t of threads) count(t, false);
  for (const t of threads.map((t) => [t, rest(t)]).filter(([t, b]) => b > t.n * least).sort((a, b) => b[1] - a[1])) {
    out.push(`    ${t[0].w.slice(0, 110)}: busy ${Math.round((100 * t[1]) / t[0].n)} %`); const min = t[0].n * least;
    const walk = (x, depth) => { let y = x; while (y.kids.length && rest(y.kids[0]) > rest(y) * 0.93) y = y.kids[0]; if (rest(y) < min) return; if (y !== t[0]) out.push(`    ${' '.repeat(depth * 2)}${Math.round((100 * rest(y)) / t[0].n)} % ${y.w.slice(0, 150)}`); if (depth < 14) for (const k of [...y.kids].sort((a, b) => rest(b) - rest(a))) walk(k, depth + 1); }; walk(t[0], 0);
  }
  return out.join('\n');
}
/** One window after the other, each in a file of its own. */
async function sampling(windows, from) {
  const pid = execFileSync('pgrep', ['-f', 'WebKit.GPU']).toString().trim().split('\n').at(-1), all = [], ask = (cmd, args) => new Promise((ok) => { execFile(cmd, args, { maxBuffer: 1e8 }, (e, said, oops) => ok(e ? `${e.message} ${oops}`.slice(0, 400) : '')); });
  for (const [a, b] of windows) { const wait = from + a * 1000 - Date.now(); if (wait > 0) await sleep(wait); const file = join(tmpdir(), `gpu-${Date.now()}.txt`), t = (Date.now() - from) / 1000, args = [pid, String(b - a), '2', '-file', file]; all.push(ask('sample', args).then(async (oops) => (oops ? await ask('sudo', ['-n', 'sample', ...args]) : '')).then((oops) => [a, b, t, oops || readFileSync(file, 'utf8')])); await sleep((b - a) * 1000); }
  return Promise.all(all);
}

// ── One run ──────────────────────────────────────────────────────────────────────────────────────
const args = o.browser === 'chromium' || o.browser === 'chrome' ? ['--use-gl=angle', `--use-angle=${mac ? 'metal' : win ? 'd3d11-warp' : 'swiftshader'}`, '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...(mac || win ? [] : ['--enable-unsafe-swiftshader'])] : [];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.108 Mobile/15E148 Safari/604.1';
let shown = '';
async function run(dist, n) {
  const server = await serve(resolve(dist)), browser = await pw[blink ? 'chromium' : o.browser].launch({ ...(o.browser === 'chrome' && { channel: 'chrome' }), headless: o.headless || !(o.headed || mac), args });
  try {
    const ctx = await browser.newContext({ viewport: { width: +o.width, height: +o.height }, deviceScaleFactor: +o.dpr, isMobile: true, hasTouch: true, userAgent: UA }), page = await ctx.newPage(); page.setDefaultTimeout(120_000); const said = []; page.on('console', (m) => { if (/^(warning|error)$/.test(m.type()) && !/ERR_FAILED|Failed to load resource/.test(m.text())) said.push(m.text().slice(0, 300)); }); await ctx.route((u) => !u.href.startsWith(server.url) && u.protocol.startsWith('http'), (r) => r.abort());
    await ctx.addInitScript(recorder, { cols: COLS, at: AT, hz: +o.hz, card: o.card, cold: o.cold ? 1 + Math.floor(Math.random() * 1e6) : 0 }); const cdp = blink ? await ctx.newCDPSession(page) : null;
    if (cdp && +o.mbit) { await cdp.send('Network.enable'); const b = +o.mbit * 125000; await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: +o.ping, downloadThroughput: b, uploadThroughput: b }); }
    if (o.trace && blink) await browser.startTracing(page, { path: resolve('trace-phone.json'), categories: ['toplevel', 'gpu.angle', 'v8.gc', 'devtools.timeline.v8'] });
    if (cdp && +o.slow > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +o.slow });
    if (!shown) shown = await page.evaluate((late) => new Promise((ok) => { // what this machine does to a page that has nothing to do: two canvases of the game's size, wiped every time
      const put = (k, scale) => { const c = document.createElement('canvas'); c.width = innerWidth * scale; c.height = innerHeight * scale; c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%'; document.body.append(c); return c.getContext(k); }, gl = put('webgl2', 2), x = gl?.getExtension('WEBGL_debug_renderer_info'), ink = put('2d', 2), d = []; let then = 0;
      const f = (t) => { if (then) d.push(t - then); then = t; gl?.clearColor(0.1, 0.1, Math.random() * 0.2, 1); gl?.clear(16384); ink?.clearRect(0, 0, 1e4, 1e4); ink?.fillRect(9, 9, 99, 99); if (d.length < 240) { requestAnimationFrame(f); return; } const n = d.filter((v) => v > late).length; d.sort((a, b) => a - b); const name = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'no name for the card'; document.body.replaceChildren(); ok(`a page with nothing to do gets a picture every ${d[120].toFixed(1)} ms (${d[12].toFixed(1)} to ${d[228].toFixed(1)}), ${((100 * n) / 240).toFixed(1)} % of them late; ${name}`); }; requestAnimationFrame(f);
    }), beatOf() * LATE).then((x) => { say(x); return x; });
    await page.goto(`${server.url}/?${o.query}`, { waitUntil: 'commit' }); const is = (js, a) => page.evaluate(js, a).catch(() => false), until = async (js, a, ms = +o.limit * 1000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await is(js, a)) return true; await sleep(150); } return false; };
    if (!(await until(() => window.__ready === true && !!window.__rud?.game))) throw new Error('LAUNCH never worked'); const ready = await page.evaluate(() => Math.round(performance.now())), seen = o.sample ? sampling(o.sample.split(',').map((w) => w.split('-').map(Number)), Date.now()).catch((e) => [[0, 0, 0, String(e)]]) : null; await sleep(+o.wait * 1000);
    if (cdp && o.profile === 'yes') { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: Math.round(250 * Math.max(1, +o.slow)) }); await cdp.send('Profiler.start'); }
    // LAUNCH with a finger (so that there is sound), the rest by the pilot
    await page.evaluate(([z, p]) => { const r = window.__rud; r.game.autopilot = r.pilot(z, { place: p }); window.__rec.on = true; }, [o.zone, +o.place]); await page.locator('.launch').first().tap({ timeout: 20_000 }).catch(() => is((p) => window.__rud.game.start(p), +o.place));
    const over = (leg) => until(() => window.__rud.game.state === 'invoice', null), hit = await until(() => (window.__rud.game.s?.sim.sinceImpact ?? -1) >= 0); if (!hit) say('no crash in time'); if (!(await over())) say('no bill in time'); await sleep(1500);
    await page.evaluate(() => { window.__rec.leg = 2; window.__rud.game.retry(); }); await until(() => (window.__rud.game.s?.sim.sinceImpact ?? -1) >= 300 || window.__rud.game.state === 'invoice', null, 60_000);
    if (o.then) { await page.evaluate(([z, p]) => { const g = window.__rud.game; g.menu(); window.__rec.leg = 3; g.autopilot = window.__rud.pilot(z, { place: p }); g.start(p); }, [o.zone, +o.then]); await until(() => window.__rud.game.state === 'tour' || window.__rud.game.state === 'invoice', null); await sleep(1500); }
    const r = await page.evaluate(() => window.__rec.stop()); r.ready = ready; r.said = said; r.samples = seen && (await seen); r.marks = await is(() => performance.getEntriesByType('mark').filter((m) => m.name.startsWith('rud:')).map((m) => [m.name.slice(4), m.startTime])); r.bill = await is(() => window.__rud.bill()); r.built = await is(() => window.__rud.programs()); r.report = await is(() => window.__rud.report?.() ?? null); r.state = await is(() => window.__rud.state()); r.sound = await is(() => window.__rud.game.audio?.ctx.state ?? 'none'); if (o.shot) await page.screenshot({ path: o.shot }).catch(() => {});
    if (cdp && o.profile === 'yes') { const { profile } = await cdp.send('Profiler.stop'); await cdp.send('Performance.enable'); const born = ((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'NavigationStart')?.value ?? 0) * 1e6; r.profile = profile; r.born = born; }
    if (o.trace && blink) { await browser.stopTracing(); }
    return r;
  } finally { await browser.close().catch(() => {}); await server.close(); }
}

// ── What it says ─────────────────────────────────────────────────────────────────────────────────
const C = COLS.length, MODS = ['space', 'ship', 'sky', 'land', 'buildings', 'cars', 'fx', 'streetside'], OWN = ['sim', 'cam', ...MODS, 'draw', 'hud', 'sound', 'work', 'rest'], q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; }, f1 = (v) => (Math.abs(v) < 9.95 ? v.toFixed(1) : v.toFixed(0)), sum = (a) => a.reduce((x, y) => x + y, 0);
const LATE = 1.4, beatOf = () => (+o.hz === 30 ? 1000 / 30 : 1000 / 60);
function digest(r, dist) {
  const n = r.rows.length / C, row = (i) => Object.fromEntries(COLS.map((k, j) => [k, r.rows[i * C + j]])), P = r.profile, T = []; let by, up; const late = [], beat = beatOf(), all = []; for (let i = 0; i < n; i++) { const x = row(i); x.i = i; x.phase = r.phases[x.phase]; all.push(x); }
  if (P) { by = new Map(P.nodes.map((m) => [m.id, m])); up = new Map(); for (const m of P.nodes) for (const c of m.children ?? []) up.set(c, m.id); let t = P.startTime - r.born; P.samples.forEach((id, i) => { t += P.timeDeltas[i]; T.push(t / 1000); }); }
  const label = new Map(), name = (id) => { let v = label.get(id); if (v === undefined) { const f = by.get(id).callFrame; if (f.url || /^\(/.test(f.functionName)) v = where(dist, f); else { let p = up.get(id); while (p && !by.get(p).callFrame.url) p = up.get(p); v = `${f.functionName} < ${p ? where(dist, by.get(p).callFrame) : '?'}`; } label.set(id, v); } return v; };
  const span = (a, b) => { let lo = 0, hi = T.length; while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] < a) lo = m + 1; else hi = m; } const self = new Map(); let gc = 0, idle = 0, native = 0, ms = 0; for (let i = lo; i < T.length && T[i] < b; i++) { const w = Math.min((P.timeDeltas[i + 1] ?? 0) / 1000, b - T[i]), id = P.samples[i], fn = by.get(id).callFrame.functionName; if (fn === '(idle)') { idle += w; continue; } ms += w; if (fn === '(garbage collector)') { gc += w; continue; } if (fn === '(program)') { native += w; continue; } const k = name(id); self.set(k, (self.get(k) ?? 0) + w); } return { self, gc, idle, native, ms }; };
  for (const x of all) if (x.d > beat * LATE && x.phase !== 'home') {
    const parts = OWN.map((k) => [k, x[k]]).filter(([, v]) => v > 0.4).sort((a, b) => b[1] - a[1]), s = P ? span(x.t, x.t + x.d) : null, other = s ? Math.max(0, s.ms - x.own) : NaN; let why = '';
    const busy = s ? s.ms : x.own; if (busy < x.d * 0.45 && busy < beat * 0.85) why = 'card'; else if (s && s.gc > x.d * 0.3) why = 'garbage'; else if (s && other > x.own) why = 'between pictures'; else { const [k] = parts[0] ?? ['?']; why = k === 'work' ? `work: ${(r.did[x.i] ?? '').replace(/ \((card|program)\)/g, '')}` : k; }
    late.push({ ...x, why, parts, s, other });
  }
  return { all, late, span, name, T, dist, T0: Array.isArray(r.marks) ? (r.marks.find((m) => m[0] === 'flight')?.[1] ?? 0) : 0 };
}
/** The same time added up by source file; what the browser did for a file (a draw call, a letter painted) counts there. */
const files = (self) => { const by = new Map(); for (const [k, v] of self) { const w = k.includes(' < ') ? k.slice(k.indexOf(' < ') + 3) : k, f = /^wasm-function/.test(w) || /js-to-wasm|wasm-to-js/.test(w) ? 'physics (wasm)' : /^([\w./-]+?\.\w+):\d+/.exec(w)?.[1] ?? 'browser'; by.set(f, (by.get(f) ?? 0) + v); } return [...by].sort((a, b) => b[1] - a[1]); };
const legs = (l) => { const order = ['orbit', 'docking', 'fall', 'dive', 'crash', 'settled', 'tour', 'bill'], k = (p) => { const [a, b] = p.split(' '); return (+(b ?? 1)) * 100 + order.indexOf(a); }; return l.sort((a, b) => k(a) - k(b)); };
function table(runs) { // runs: digests of one build
  const phases = legs([...new Set(runs.flatMap((r) => r.all.map((x) => x.phase)))].filter((p) => p !== 'home' && p !== 'boot')), beat = beatOf(), rows = [];
  for (const p of phases) {
    const X = runs.map((r) => r.all.filter((x) => x.phase === p)).filter((l) => l.length > 3); if (!X.length) continue; const all = X.flat(), d = all.map((x) => x.d), share = X.map((l) => (100 * l.filter((x) => x.d > beat * LATE).length) / l.length), lost = X.map((l) => { const slots = sum(l.map((x) => Math.max(1, Math.round(x.d / beat)))); return (100 * (slots - l.length)) / slots; });
    rows.push([p, X.length, Math.round(all.length / X.length), f1(sum(share) / X.length), f1(Math.min(...share)) + '-' + f1(Math.max(...share)), f1(sum(lost) / X.length), f1(q(d, 0.5)), f1(q(d, 0.95)), f1(Math.max(...d)), f1(q(all.map((x) => x.own), 0.5)), f1(q(all.map((x) => x.own), 0.95)), f1(Math.max(...all.map((x) => x.own)))]);
  }
  return [['phase', 'runs', 'pictures', 'late %', 'from-to', 'lost %', 'median', 'p95', 'worst ms', 'own', 'own p95', 'own worst'], ...rows];
}
const show = (rows) => { const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length))); return rows.map((r) => r.map((c, i) => (i ? String(c).padStart(w[i]) : String(c).padEnd(w[i]))).join('  ')).join('\n'); };
function first5(r, leg) { const l = r.all.filter((x) => x.since >= 0 && x.since < 300 && x.phase === (leg > 1 ? `crash ${leg}` : 'crash')); const steps = sum(l.map((x) => x.steps)); return { ms: steps ? sum(l.map((x) => x.sim)) / steps : 0, steps, worst: Math.max(0, ...l.map((x) => x.sim)), per: l.length ? steps / l.length : 0, bodies: Math.max(0, ...l.map((x) => x.bodies)) }; }
/** How even the steps of time are that one sees: what the simulation moved between two pictures against what the clock did, while nothing slows the world down. 1 = perfect. */
function even(r) { const e = []; for (let i = 1; i < r.all.length; i++) { const a = r.all[i - 1], b = r.all[i]; if (!/^(orbit|dive)( |$)/.test(b.phase) || a.phase !== b.phase || !b.shown || b.shown < a.shown || b.since >= 0) continue; if (a.d > 0) e.push((b.shown - a.shown) * 1000 / a.d); } const m = e.length ? sum(e) / e.length : 0; return { n: e.length, mean: m, off: e.length ? (100 * e.filter((v) => Math.abs(v - 1) > 0.1).length) / e.length : 0, sd: e.length ? Math.sqrt(sum(e.map((v) => (v - m) ** 2)) / e.length) : 0 }; }

const builds = o.dists ? o.dists.split(',').map((x) => x.split('=')) : [['now', o.dist]], results = new Map(builds.map(([k]) => [k, []])), keep = [];
for (let n = 1; n <= +o.runs; n++) for (const [k, dist] of builds) {
  let r; try { r = await run(dist, n); } catch (e) { say(`${k}, run ${n}: ${String(e.message).split('\n')[0]}`); continue; } const g = digest(r, dist); results.get(k).push(g); keep.push({ build: k, n, ...r, profile: undefined });
  const c1 = first5(g, 1), c2 = first5(g, 2), c3 = first5(g, 3), ev = even(g); say(`${k}, run ${n}: LAUNCH worked after ${(r.ready / 1000).toFixed(1)} s, sound ${r.sound}, resolution now ${r.state?.scale} (${r.state?.w}x${r.state?.h}), ${g.late.length} late pictures of ${g.all.filter((x) => x.phase !== 'home').length}. Physics in the first 5 s of the crash: ${[c1, c2, c3].filter((c) => c.steps).map((c) => `${c.ms.toFixed(2)} ms a step, worst picture ${f1(c.worst)} ms, up to ${c.bodies} bodies`).join(' | ')}. Steps of time in flight: ${f1(ev.off)} % off by more than a tenth, sd ${ev.sd.toFixed(3)}`);
  if (Array.isArray(r.marks)) { const go = r.marks.find((m) => m[0] === 'flight')?.[1] ?? 0; console.log(`  seconds from LAUNCH: ${r.marks.filter((m) => /^(launch|ready|full |made |arrive|crash|tour|invoice|flight|home)/.test(m[0])).map(([w, t]) => `${w} ${((t - go) / 1000).toFixed(1)}`).join(', ')}`); }
  if (Array.isArray(r.built)) { // what a card needs for the first picture with a program: Metal and Direct3D build the last part of it only then, and everything else waits. Whoever has been here before has it from a cache: only a new machine tells the truth, and only once
    const go = r.marks?.find?.((m) => m[0] === 'flight')?.[1] ?? 0, B = r.built.filter((b) => b.drawn), cost = (l) => Math.round(sum(l.map((b) => b.cost)));
    console.log(`  first draws (asked for, linked, drawn: seconds from LAUNCH): ${B.length} programs, the card took ${cost(B)} ms for them, ${cost(B.filter((b) => b.drawn > go))} of it after LAUNCH: ${B.sort((a, b) => b.cost - a.cost).slice(0, +o.steps).map((b) => `${b.of} ${b.name} ${Math.round(b.cost)} (${[b.asked, b.linked, b.drawn].map((v) => ((v - go) / 1000).toFixed(1)).join(' ')})`).join(', ')}`);
  }
  if (Array.isArray(r.bill)) console.log(`  behind the picture, by the longest step: ${[...r.bill].sort((a, b) => b[2] - a[2]).slice(0, 26).map(([w, ms, most, steps]) => `${w} ${most} ms (${steps} steps, ${ms} ms)`).join(' | ')}`);
  if (r.steps?.length) console.log(`  long steps behind the picture (job, how manieth step, ms, when): ${[...r.steps].sort((a, b) => b[3] - a[3]).slice(0, +o.steps).map(([w, i, t, d, st, ph]) => `${w} #${i} ${f1(d)} (${st}${ph && ` ${ph}`})${r.profile ? ` ${[...g.span(t, t + d).self].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${f1(v)}`).join(', ')}` : ''}`).join('\n      ')}`);
  if (r.held?.length) { // Safari has no profiler for us: who asked, out of the page's own stack
    const by = new Map(); for (const [k, d] of r.held) { const e = by.get(k) ?? [0, 0]; e[0]++; e[1] += d; by.set(k, e); }
    console.log(`  flat canvases and layout, what took 4 ms and more: ${[...by].sort((a, b) => b[1][1] - a[1][1]).map(([k, [n, ms]]) => `${k} ${n}x ${Math.round(ms)} ms`).join(', ')}\n      ${[...r.held].sort((a, b) => b[1] - a[1]).slice(0, +o.steps >> 1).map(([k, d, t, st, stack]) => `${k} ${f1(d)} (${st}, ${((t - g.T0) / 1000).toFixed(2)}s) ${stack.map((l) => /^\s*(?:at )?(.*?)[@ (]*(https?:[^)\s]+?):(\d+):(\d+)\)?$/.exec(l)).filter(Boolean).map(([, f, url, line, col]) => where(g.dist, { url, lineNumber: line - 1, columnNumber: col - 1, functionName: f.trim() })).filter((x) => !/^addScript|eval/.test(x)).slice(0, 5).join(' < ')}`).join('\n      ')}`);
  }
  for (const [a, b, t, text] of r.samples ?? []) console.log(`  the graphics process from ${a} to ${b} s after LAUNCH began to work (${((r.ready / 1000 + t) - g.T0 / 1000).toFixed(1)} s from LAUNCH)\n${/Call graph/.test(text) ? busy(text) : text}`);
  if (r.asked) console.log(`  questions to the card (times, ms together, ms the longest): ${Object.entries(r.asked).filter(([, q]) => q[1] > 0.5).sort((a, b) => b[1][1] - a[1][1]).map(([k, q]) => `${k} ${q[0]} ${Math.round(q[1])} ${f1(q[2])}`).join(' | ')}; per picture ${['orbit', 'fall', 'dive', 'crash', 'tour'].map((p) => { const l = g.all.filter((x) => x.phase === p); return `${p} ${l.length ? (sum(l.map((x) => x.reading)) / l.length).toFixed(2) : '-'}`; }).join(', ')} ms`);
  if (typeof r.report === 'string' && n === +o.runs) console.log(r.report.split('\n').map((x) => `      | ${x}`).join('\n'));
  if (r.errors.length) console.log('  errors:', [...new Set(r.errors)].slice(0, 5).join(' | '));
  if (r.said.length) console.log('  the page said:', [...new Set(r.said)].slice(0, 8).join(' | '));
  for (const x of [...g.late].sort((a, b) => b.d - a.d).slice(0, +o.list).sort((a, b) => a.t - b.t)) {
    const s = x.s, top = s ? [...s.self].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${f1(v)}`).join(', ') : '';
    console.log(`  ${(x.t / 1000).toFixed(2).padStart(6)}s ${x.phase.padEnd(8)}${x.since >= 0 ? `+${(x.since / 60).toFixed(1)}`.padEnd(6) : '      '} ${f1(x.d).padStart(5)} ms  ${x.why}${s ? ` | page busy ${f1(s.ms)}, garbage ${f1(s.gc)}, between ${f1(x.other)}` : ''} | own ${f1(x.own)} = ${x.parts.slice(0, 6).map(([k, v]) => `${k}${k === 'sim' ? ` (${x.steps})` : ''} ${f1(v)}`).join(' + ')}${x.bytes > 65536 ? ` | sent ${(x.bytes / 1048576).toFixed(2)} MB in ${f1(x.sending)} ms, largest ${r.big[x.i] ?? ''}` : ''}${r.prog[x.i] ? ` | programs ${r.prog[x.i].slice(0, 160)}` : ''}${r.did[x.i] ? ` | work [${r.did[x.i]}]` : ''}${top ? ` | ${top}` : ''}`);
  }
  if (!r.profile) console.log(`  parts per picture, ms: ${legs([...new Set(g.all.map((x) => x.phase))].filter((x) => x !== 'home')).map((p) => { const L = g.all.filter((x) => x.phase === p), k = 1 / L.length; return `${p} ${f1(sum(L.map((x) => x.own)) * k)} (${OWN.map((c) => [c, sum(L.map((x) => x[c])) * k]).filter((x) => x[1] > 0.1).sort((x, y) => y[1] - x[1]).map(([c, v]) => `${c} ${f1(v)}`).join(', ')}; questions ${f1(sum(L.map((x) => x.reading)) * k)})`; }).join(' | ')}`);
  if (r.profile) { // where the page's time goes, phase by phase: functions by themselves
    const say5 = (p) => { const l = g.all.filter((x) => x.phase === p); if (l.length < 10) return; const a = l[0].t, b = l.at(-1).t + l.at(-1).d, s = g.span(a, b), k = 1 / l.length; console.log(`  ${p}, per picture: busy ${f1(s.ms * k)} ms of ${f1((b - a) * k)}; garbage ${f1(s.gc * k)}, browser ${f1(s.native * k)}; parts ${OWN.map((c) => [c, sum(l.map((x) => x[c])) * k]).filter((x) => x[1] > 0.15).sort((x, y) => y[1] - x[1]).map(([c, v]) => `${c} ${f1(v)}`).join(', ')}; functions ${[...s.self].sort((x, y) => y[1] - x[1]).slice(0, 22).map(([c, v]) => `${c} ${(v * k).toFixed(2)}`).join(' | ')}\n    files ${files(s.self).slice(0, 26).map(([c, v]) => `${c} ${(v * k).toFixed(2)}`).join(' | ')}`); };
    if (n === 1) for (const p of legs([...new Set(g.all.map((x) => x.phase))].filter((x) => x !== 'home'))) say5(p);
    r.profile = null;
  }
}
for (const [k, l] of results) if (l.length) {
  console.log(`\n== ${k}: ${l.length} runs, ${o.browser}, ${o.slow} times slower, ${o.hz} Hz`); console.log(show(table(l)));
  const why = new Map(); for (const r of l) for (const x of r.late) { const w = x.why.startsWith('work') ? 'work' : x.why, e = why.get(w) ?? [0, 0]; e[0]++; e[1] += x.d - beatOf(); why.set(w, e); } console.log('late pictures by cause (per run; ms lost):', [...why].sort((a, b) => b[1][1] - a[1][1]).map(([w, [n, ms]]) => `${w} ${f1(n / l.length)} (${Math.round(ms / l.length)})`).join(' | '));
  for (const leg of [1, 2, 3]) { const c = l.map((r) => first5(r, leg)).filter((x) => x.steps); if (c.length) console.log(`physics, first 5 s of crash ${leg}: ${(sum(c.map((x) => x.ms)) / c.length).toFixed(2)} ms a step (${c.map((x) => x.ms.toFixed(2)).join(' ')}), ${(sum(c.map((x) => x.per)) / c.length).toFixed(2)} steps a picture, worst picture ${c.map((x) => f1(x.worst)).join(' ')} ms`); }
  const e = l.map(even); console.log(`steps of time seen in flight: ${e.map((x) => `${f1(x.off)} % off, sd ${x.sd.toFixed(3)}`).join(' | ')}`);
}
if (o.out) writeFileSync(o.out, JSON.stringify(keep));
if (o.shot && existsSync(o.shot)) { const b = readFileSync(o.shot).toString('base64'); console.log([`PIC-BEGIN ${o.shot}`, ...(b.match(/.{1,4000}/g) ?? []).map((l) => `PIC-DATA ${l}`), `PIC-END ${o.shot}`].join('\n')); }
process.exit(0);
