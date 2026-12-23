// The finished game on an iPhone that is not there: Apple's simulator (Xcode), driven by a small script in the page itself, so it works in Safari and in any app's web view alike.
// Runs on a Mac with Xcode only (GitHub's macos-26 and xcode-27 images). Says whether it starts, draws and survives, what the page's process holds in memory by kind, and photographs the screen.
//   node tools/phone.mjs --dist dist --out out [--device "iPhone 17"] [--os 26.5] [--query q=low] [--steps tools/phone.json] [--app path.app --bundle id] [--limit 900]
// Steps: a list of { say, js, wait, shot, mem, sim } done one after the other. js = an expression in the page (may be async), wait = one that has to become true, sim = arguments for simctl.
// Pictures go into the log as text (tools/mac-probe.mjs --unpack gets them out again).
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf(`--${n}`); return i < 0 ? d : a[i + 1]; }, has = (n) => a.includes(`--${n}`);
const DIST = resolve(opt('dist', 'dist')), OUT = resolve(opt('out', 'out')), T0 = Date.now(), secs = () => ((Date.now() - T0) / 1000).toFixed(1).padStart(6), say = (...x) => console.log(`[${secs()}s]`, ...x), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), LIMIT = +opt('limit', 900) * 1000;
mkdirSync(OUT, { recursive: true });
export const run = (cmd, args, ms = 60000) => new Promise((ok) => execFile(cmd, args, { timeout: ms, maxBuffer: 64e6 }, (e, out, err) => ok({ ok: !e, out: String(out ?? ''), err: String(err ?? '') + (e ? ` ${e.message.slice(0, 200)}` : '') })));

// ── The page does what this machine asks: a request that waits for the next order, one that brings the answer ──
const AGENT = `(()=>{const E=(window.__errs=[]);const note=(s)=>{if(E.length<80)E.push((performance.now()/1000).toFixed(1)+'s '+String(s).slice(0,400))};
addEventListener('error',(e)=>note(e.message||('could not load '+(e.target&&(e.target.src||e.target.href)))),true);addEventListener('unhandledrejection',(e)=>note('unhandled: '+((e.reason&&e.reason.message)||e.reason)));
for(const k of ['error','warn']){const f=console[k].bind(console);console[k]=(...x)=>{note(k+': '+x.map((v)=>(v&&v.message)||String(v)).join(' '));f(...x)}}
document.addEventListener('visibilitychange',()=>note('page '+document.visibilityState));addEventListener('webglcontextlost',()=>note('CONTEXT LOST'),true);addEventListener('pagehide',()=>note('pagehide'));
const beat=(window.__beat={n:0,last:0,longest:0,at:[]});const tick=(t)=>{if(beat.last){const d=t-beat.last;beat.n++;if(d>beat.longest)beat.longest=d;beat.at.push(d);if(beat.at.length>4000)beat.at.splice(0,2000)}beat.last=t;requestAnimationFrame(tick)};requestAnimationFrame(tick);
const W=window.Worker,mine=(window.__workers=[]);if(W)window.Worker=class extends W{constructor(u,o){super(u,o);this.what=String(u).split('/').pop();mine.push(this)}terminate(){const i=mine.indexOf(this);if(i>=0)mine.splice(i,1);super.terminate()}};
const id=Math.random().toString(36).slice(2,7);const loop=async()=>{for(;;){try{const r=await fetch('/__ask?id='+id,{cache:'no-store'});const o=await r.json();if(!o||!o.js)continue;let v,x;try{v=await (0,eval)('(async()=>('+o.js+'))()')}catch(e){x=String((e&&e.stack)||e)}await fetch('/__tell?n='+o.n,{method:'POST',body:JSON.stringify({v:v===undefined?null:v,x})})}catch(e){await new Promise((k)=>setTimeout(k,300))}}};loop()})();`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream' }, PACKED = /\.(html|js|css|wasm|glb|json|svg|bin)$/;
const waiting = []; const orders = []; const answers = new Map(); let count = 0, visits = 0, lastAsk = 0;
const give = () => { while (waiting.length && orders.length) { const r = waiting.shift(); if (r.destroyed) continue; const o = orders.shift(); r.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); r.end(JSON.stringify(o)); } };
const packed = new Map();
const server = createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), p = decodeURIComponent(u.pathname);
  if (p === '/__ask') { lastAsk = Date.now(); waiting.push(r); const t = setTimeout(() => { const i = waiting.indexOf(r); if (i >= 0) { waiting.splice(i, 1); r.writeHead(200, { 'content-type': 'application/json' }); r.end('{}'); } }, 20000); r.on('close', () => { clearTimeout(t); const i = waiting.indexOf(r); if (i >= 0) waiting.splice(i, 1); }); give(); return; }
  if (p === '/__tell') { const c = []; q.on('data', (x) => c.push(x)); q.on('end', () => { r.end('ok'); const f = answers.get(+u.searchParams.get('n')); answers.delete(+u.searchParams.get('n')); f?.(JSON.parse(Buffer.concat(c).toString('utf8'))); }); return; }
  const path = p.replace(/^\/rud/, '') || '/', f = path === '/' ? join(DIST, 'index.html') : resolve(DIST, `.${path}`); if (path === '/') { visits++; if (visits > 1) say('THE PAGE WAS LOADED AGAIN'); }
  if (!(f + sep).startsWith(DIST + sep) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); r.end('not here'); return; }
  const ext = extname(f), zip = PACKED.test(f) && /gzip/.test(q.headers['accept-encoding'] ?? ''); let b = path === '/' ? null : packed.get(f + zip);
  if (!b) { b = readFileSync(f); if (path === '/') b = Buffer.from(b.toString('utf8').replace(/<head>/i, () => `<head><script>${AGENT}</script>`).replace(/https:\/\/raw\.githubusercontent\.com[^"]*/g, '/board.json')); if (zip) b = gzipSync(b); packed.set(f + zip, b); }
  r.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'content-length': b.length, 'cache-control': path === '/' ? 'no-store' : 'max-age=600', ...(zip && { 'content-encoding': 'gzip' }), 'content-security-policy': "connect-src 'self' blob: data:" }); r.end(b);
});
await new Promise((ok) => server.listen(+opt('port', 8123), '127.0.0.1', ok)); const base = `http://127.0.0.1:${server.address().port}/`;
/** An expression in the page; its value. */
const page = (js, ms = 60000) => new Promise((ok, no) => { const n = ++count, t = setTimeout(() => { answers.delete(n); const i = orders.findIndex((o) => o.n === n); if (i >= 0) orders.splice(i, 1); no(new Error(`no answer in ${ms / 1000} s`)); }, ms); answers.set(n, (v) => { clearTimeout(t); if (v.x) no(new Error(v.x)); else ok(v.v); }); orders.push({ n, js }); give(); });

// ── The phone ──
const list = JSON.parse((await run('xcrun', ['simctl', 'list', '-j', 'devices', 'available'])).out).devices, want = opt('device', 'iPhone 17'), os = opt('os', '');
const all = Object.entries(list).flatMap(([k, v]) => v.map((d) => ({ ...d, os: k.replace(/.*SimRuntime\./, '') }))).filter((d) => d.os.startsWith('iOS') && (!os || d.os === `iOS-${os.replace('.', '-')}`)), dev = all.filter((d) => d.name === want).at(-1) ?? all.filter((d) => d.name.startsWith('iPhone')).at(-1);
if (!dev) { say('no such phone here:', all.map((d) => `${d.name} ${d.os}`).join(', ')); process.exit(1); }
const sim = (...x) => run('xcrun', ['simctl', ...x], 240000);
say(`${dev.name}, ${dev.os}`); await sim('boot', dev.udid); say((await sim('bootstatus', dev.udid, '-b')).out.trim().split('\n').at(-1)); if (has('malloc')) for (const [k, v] of [['Malloc', '1'], ['MallocStackLogging', has('stacks') ? '1' : '0'], ['__XPC_Malloc', '1'], ['__XPC_MallocStackLogging', has('stacks') ? '1' : '0']]) await sim('spawn', dev.udid, 'launchctl', 'setenv', k, v); if (has('window')) await run('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', dev.udid]);

// ── Memory of its processes ──
const MB = { KB: 1 / 1024, MB: 1, GB: 1024 }, kindsOf = (o, from, most) => [...o.matchAll(/^\s*([\d.]+) (KB|MB|GB)\s.*?\s\d+\s+(\S.*)$/gm)].map((m) => [m[3].trim(), Math.round(m[1] * MB[m[2]])]).filter((k) => k[1] >= from && !/TOTAL/i.test(k[0])).sort((x, y) => y[1] - x[1]).slice(0, most);
export async function processes() {
  const l = (await run('ps', ['-axo', 'pid=,rss=,command='])).out.split('\n').map((x) => x.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).filter((m) => /CoreSimulator|\/Runtimes\/|iOS\.simruntime/.test(m[3]) && /WebKit\.(WebContent|GPU|Networking)|MobileSafari/.test(m[3])), out = [];
  for (const m of l) { const o = (await run('sudo', ['-n', 'footprint', m[1]])).out, t = o.match(/Footprint:\s*([\d.]+) (KB|MB|GB)/); out.push({ pid: +m[1], what: m[3].match(/WebKit\.(WebContent|GPU|Networking)/)?.[1] ?? 'Safari', mb: t ? Math.round(t[1] * MB[t[2]]) : Math.round(m[2] / 1024), kinds: kindsOf(o, 6, 9) }); } return out.sort((x, y) => y.mb - x.mb);
}
const rows = []; let label = 'start', watching = true, peak = {}, heaviest = 0;
async function weigh(tag) { const p = await processes(), page0 = p.find((x) => x.what === 'WebContent'), gpu = p.find((x) => x.what === 'GPU'); rows.push([secs().trim(), tag, page0?.mb ?? 0, gpu?.mb ?? 0]); for (const [k, x] of [['page', page0], ['card', gpu]]) if (x && !(peak[k] > x.mb)) peak[k] = x.mb; if (page0) { heaviest = page0.pid; } say(`MEM ${tag}: page ${page0?.mb ?? '-'} [${(page0?.kinds ?? []).map((k) => k.join(' ')).join(', ')}] card ${gpu?.mb ?? '-'} [${(gpu?.kinds ?? []).slice(0, 4).map((k) => k.join(' ')).join(', ')}]`); return p; }
void (async () => { while (watching) { await sleep(+opt('every', 4000)); if (watching && !busy) await weigh(label).catch(() => {}); } })(); let busy = false;
/** Everything there is to know about the regions of the page's process. */
async function regions(name) { if (!heaviest) await weigh(label); busy = true; const s = (await run('sudo', ['-n', 'vmmap', '-summary', String(heaviest)], 90000)).out; writeFileSync(join(OUT, `${name}-summary.txt`), s); const from = s.indexOf('REGION TYPE'); console.log(`-- vmmap ${name}\n${s.slice(from, from + 6500)}`); const full = (await run('sudo', ['-n', 'vmmap', '-w', String(heaviest)], 120000)).out; writeFileSync(join(OUT, `${name}-full.txt`), full); const big = [...full.matchAll(/^(.*?)\s+([0-9a-f]+-[0-9a-f]+)\s+\[\s*([\d.]+)([KMG])\s+([\d.]+)([KMG])\s+([\d.]+)([KMG])/gm)].map((m) => ({ k: m[1].trim(), v: m[3] * { K: 1 / 1024, M: 1, G: 1024 }[m[4]], d: m[7] * { K: 1 / 1024, M: 1, G: 1024 }[m[8]] })).filter((x) => x.d >= 1.5 && /WebKit|JS|Wasm|WebAssembly|VM_ALL|Gigacage/i.test(x.k)).sort((x, y) => y.d - x.d); console.log(`-- large regions, dirty MB of MB: ${big.slice(0, 90).map((x) => `${x.k.replace('WebKit malloc', 'WM').replace('WebKit Malloc', 'WM')} ${x.d.toFixed(1)}/${x.v.toFixed(1)}`).join(', ')}`); busy = false; }

/** Who asked for the memory that is still in use: sums by the first pattern that fits anywhere in the chain of calls, then the largest chains, innermost caller first. */
const WHO = [['JS heap: blocks', /MarkedBlock::tryCreate|BlockDirectory::tryAllocateBlock/], ['JS heap: large objects', /PreciseAllocation|LargeAllocation::tryCreate/], ['wasm memory', /Wasm::(Memory|BufferMemory)|JSWebAssemblyMemory/], ['wasm code', /Wasm::/], ['array buffers', /ArrayBuffer(Contents)?::|JSArrayBufferView|JSGenericTypedArrayView/], ['JS code: parser and bytecode', /BytecodeGenerator|Parser<|ParserArena|UnlinkedCodeBlock|UnlinkedFunction|CodeCache|ScriptExecutable|ProgramExecutable|ModuleProgram/], ['JS code: compiled', /JSC::(DFG|FTL|JIT|B3|BaselineJIT|LLInt|CodeBlock|InlineCache|StructureStub|Yarr)|B3::|Air::/], ['JS property tables', /Butterfly|Structure::|PropertyTable|StructureChain/], ['JS heap: other', /JSC::Heap|JSC::VM::|HashMapImpl|JSC::/], ['sound', /Audio/i], ['WebGL', /GraphicsContextGL|WebGL/], ['pictures', /ImageDecoder|BitmapImage|ImageIO|CGImage|NativeImage/], ['drawing', /RemoteLayer|CoreAnimation|CA::|ImageBuffer|GraphicsContext|RenderLayer|Canvas/], ['files', /SharedBuffer|ResourceLoader|NetworkProcess|FetchBody|Loader/], ['messages', /IPC::/], ['text', /Font|CoreText|OTL|TextRun/], ['style', /Style|CSS/]];
function whose(o) {
  const sums = new Map(), rows = []; let all = 0;
  for (const m of o.matchAll(/^(\d+) calls? for (\d+) bytes: (.*)$/gm)) { const b = +m[2], f = m[3].split(' | ').map((x) => x.replace(/^0x[0-9a-f]+ \((?:com\.apple\.)?([^)]*)\) /, '').trim()).reverse(); if (b > 100e6) continue; const w = WHO.find(([, r]) => r.test(m[3]))?.[0] ?? 'other'; all += b; const s = sums.get(w) ?? [0, 0]; s[0] += b; s[1] += +m[1]; sums.set(w, s); rows.push([b, +m[1], w, f]); }
  return `in use ${(all / 1048576).toFixed(1)} MB\n${[...sums].sort((x, y) => y[1][0] - x[1][0]).map(([k, v]) => `${(v[0] / 1048576).toFixed(1).padStart(8)} MB ${String(v[1]).padStart(7)}x ${k}`).join('\n')}\n${rows.sort((x, y) => y[0] - x[0]).slice(0, 70).map(([b, n, w, f]) => `${(b / 1048576).toFixed(1)} MB ${n}x [${w}] ${f.filter((x) => !/^(malloc|calloc|realloc|_?posix_memalign|_malloc|WTF::(try)?fast|bmalloc|pas_|valloc|mach_vm|vm_alloc|0x)/i.test(x)).slice(0, 12).map((x) => x.slice(0, 110)).join(' < ')}`).join('\n')}`;
}

/** With --malloc: what is alive in the page's process, by size and (with --stacks) by who asked for it. */
async function blocks(name) { busy = true; const pid = String(heaviest), h = (await run('sudo', ['-n', 'heap', '-s', '-H', pid], 120000)).out; writeFileSync(join(OUT, `${name}-heap.txt`), h); console.log(`-- heap ${name}\n${h.split('\n').slice(0, 90).join('\n').slice(0, 9000)}`); if (has('stacks')) { const m = await run('sudo', ['-n', 'malloc_history', pid, '-allBySize'], 420000); writeFileSync(join(OUT, `${name}-stacks.txt`), m.out); console.log(`-- stacks ${name} (${m.out.length} characters) ${m.err.slice(0, 300)}\n${whose(m.out)}`); } busy = false; }

let shots = 0; async function shot(name) { const f = join(OUT, `${String(++shots).padStart(2, '0')}-${name}.png`), r = await sim('io', dev.udid, 'screenshot', '--type=png', f); if (!r.ok) { say('no picture:', r.err.slice(0, 200)); return; } const j = f.replace('.png', '.jpg'); await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', opt('edge', '1400'), f, '--out', j]); const b = readFileSync(existsSync(j) ? j : f).toString('base64'), n = (existsSync(j) ? j : f).split('/').at(-1); console.log(`PIC-BEGIN ${n}`); for (let i = 0; i < b.length; i += 4000) console.log(`PIC-DATA ${b.slice(i, i + 4000)}`); console.log(`PIC-END ${n}`); }
const until = async (js, ms, why = js) => { const t = Date.now(); for (;;) { let v = false; try { v = await page(js, 20000); } catch (e) { if (Date.now() - t > ms) throw e; } if (v) return v; if (Date.now() - t > ms) throw new Error(`waited ${ms / 1000} s for ${why.slice(0, 120)}`); await sleep(250); } };

const STEPS = opt('steps', '') ? JSON.parse(readFileSync(opt('steps'), 'utf8')) : JSON.parse(process.env.STEPS ?? 'null') ?? [
  { say: 'LAUNCH works', wait: 'window.__ready === true', ms: 120000 }, { js: '({ gl: (() => { const g = document.getElementById("view").getContext("webgl2"), e = g && g.getExtension("WEBGL_debug_renderer_info"); return g ? String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : null; })(), state: window.__rud.state(), inner: [innerWidth, innerHeight, devicePixelRatio], ua: navigator.userAgent, errs: window.__errs })' }, { shot: 'home' }, { mem: 'home' },
];
let failed = 0; const url = `${base}${opt('query', '') ? `?${opt('query', '')}` : ''}`;
if (opt('app', '')) { say('app', (await sim('install', dev.udid, resolve(opt('app')))).err); say('app', (await sim('launch', dev.udid, opt('bundle', 'web.view'), url)).out.trim()); } else say('open', (await sim('openurl', dev.udid, url)).err || 'ok');
for (const s of STEPS) {
  if (Date.now() - T0 > LIMIT) { say('time is up'); break; } if (s.say) { label = s.say; }
  try {
    if (s.sim) { const r = await sim(...s.sim.map((x) => (x === 'UDID' ? dev.udid : x === 'URL' ? url : x))); say('simctl', s.sim.join(' '), (r.out + r.err).trim().slice(0, 300)); } if (s.run) { const r = await run('bash', ['-c', s.run.replaceAll('UDID', dev.udid)], 120000); say('run', (r.out + r.err).trim().slice(0, 1500)); }
    if (s.wait) { await until(s.wait, s.ms ?? 60000, s.say ?? s.wait); say(s.say ?? s.wait.slice(0, 80)); } if (s.js) { const v = await page(s.js, s.ms ?? 60000); say(s.say ?? 'js', JSON.stringify(v)?.slice(0, 3000)); }
    if (s.pause) await sleep(s.pause); if (s.shot) await shot(s.shot); if (s.mem) await weigh(s.mem); if (s.regions) await regions(s.regions); if (s.blocks) await blocks(s.blocks);
  } catch (e) { failed++; say('FAILED', s.say ?? s.js?.slice(0, 80) ?? s.wait?.slice(0, 80) ?? '', String(e.message ?? e).slice(0, 900)); if (s.must !== false && failed > 4) break; }
}
watching = false; try { say('errors in the page:', JSON.stringify(await page('window.__errs', 8000))); } catch (e) { say('the page is gone:', e.message); }
say(`peak: page ${peak.page} MB, card ${peak.card} MB; loaded ${visits} times`); console.log('MEMORY t phase page card\n' + rows.map((r) => r.join(' | ')).join('\n')); await sim('shutdown', dev.udid); server.close(); process.exit(0);
