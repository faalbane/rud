// Reads a Chrome trace of any size (tools/mac-probe.mjs --trace writes one) and says what the page and the graphics process did while the picture stood still.
//
//   node tools/trace.mjs trace.json [--from 0] [--to 45] [--long 60] [--top 14] [--maps dist]
//
// Prints, for every second: how busy the page's main thread, the graphics process and the driver's compile threads were; then every task of the graphics
// process longer than --long milliseconds with what it spent its time on. With the profiler's samples in the trace and the build's source maps
// (vite build --sourcemap hidden) it names our own functions as well. The trace is read as a stream: a run of a minute is half a gigabyte.
import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { from: { type: 'string', default: '0' }, to: { type: 'string', default: '45' }, long: { type: 'string', default: '60' }, top: { type: 'string', default: '14' }, maps: { type: 'string', default: '' } } });
const FROM = +o.from * 1e6, TO = +o.to * 1e6, LONG = +o.long * 1e3, TOP = +o.top, threads = new Map(), processes = new Map(), by = new Map(), profiles = new Map(); let zero = Infinity, seen = 0, first = Infinity;

/** Every object at depth 2 of {"traceEvents":[{...},{...}]}, one after the other. */
async function* events(file) {
  let depth = 0, text = false, esc = false, parts = null;
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 22 })) {
    let start = parts ? 0 : -1;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (text) { if (esc) esc = false; else if (c === 92) esc = true; else if (c === 34) text = false; continue; }
      if (c === 34) text = true;
      else if (c === 123 || c === 91) { depth++; if (depth === 3 && c === 123) { parts = []; start = i; } }
      else if (c === 125 || c === 93) { if (depth === 3 && c === 125 && parts) { parts.push(chunk.subarray(start, i + 1)); yield Buffer.concat(parts); parts = null; start = -1; } depth--; }
    }
    if (parts) parts.push(Buffer.from(chunk.subarray(start)));
  }
}
const KEEP = /CrRendererMain|CrGpuMain|VizCompositor|ThreadPoolForegroundWorker|ThreadPoolSingle|ANGLE|metal|MTL/i;
for await (const raw of events(positionals[0])) {
  const s = raw.toString('latin1'); seen++;
  if (s.includes('"thread_name"')) { const e = JSON.parse(s); threads.set(`${e.pid}:${e.tid}`, e.args.name); continue; }
  if (s.includes('"process_name"')) { const e = JSON.parse(s); processes.set(e.pid, e.args.name); continue; }
  if (s.includes('"name":"Profile')) { // the profiler: call tree in pieces, one sample a millisecond
    const e = JSON.parse(s), d = e.args.data, k = `${e.pid}:${e.id}`, q = profiles.get(k) ?? profiles.set(k, { at: 0, nodes: new Map(), t: [], n: [] }).get(k); if (d.startTime) q.at = d.startTime;
    for (const n of d.cpuProfile?.nodes ?? []) q.nodes.set(n.id, { f: n.callFrame, up: n.parent }); (d.cpuProfile?.samples ?? []).forEach((n, i) => { q.at += d.timeDeltas[i]; q.t.push(q.at); q.n.push(n); }); continue;
  }
  const ph = s.match(/"ph":"(.)"/)?.[1]; if (ph !== 'X' && !(ph === 'R' || ph === 'I' || ph === 'n')) continue;
  const e = JSON.parse(s); if (e.name === 'navigationStart' && e.args?.data?.documentLoaderURL?.startsWith?.('http') && e.args.data.isOutermostMainFrame !== false) zero = Math.min(zero, e.ts);
  if (ph !== 'X' || !(e.dur > 200)) continue; first = Math.min(first, e.ts); const k = `${e.pid}:${e.tid}`; (by.get(k) ?? by.set(k, []).get(k)).push([e.ts, e.dur, e.name, e.args && Object.keys(e.args).length ? e.args : null]);
}
if (zero === Infinity) zero = first; console.log(`${seen} events, ${by.size} threads; seconds count from the navigation`);
const name = (k) => `${processes.get(+k.split(':')[0]) ?? '?'}/${threads.get(k) ?? k}`, lanes = [...by.entries()].map(([k, l]) => ({ k, name: name(k), l: l.map((e) => [e[0] - zero, e[1], e[2], e[3]]).sort((a, b) => a[0] - b[0] || b[1] - a[1]) }));
/** Top-level tasks of a thread (nothing around them), merged. */
const outer = (l) => { const r = []; let end = -1; for (const e of l) if (e[0] >= end) { r.push(e); end = e[0] + e[1]; } return r; };
const busy = (l) => { const s = new Float64Array(Math.ceil(TO / 1e6) + 1); for (const e of outer(l)) for (let t = Math.max(0, e[0]), end = e[0] + e[1]; t < end;) { const i = Math.floor(t / 1e6), stop = Math.min(end, (i + 1) * 1e6); if (i < s.length) s[i] += stop - t; t = stop; } return s; };
const main = lanes.filter((x) => /Renderer\/CrRendererMain/.test(x.name)).sort((a, b) => b.l.length - a.l.length)[0], gpu = lanes.filter((x) => /CrGpuMain/.test(x.name)).sort((a, b) => b.l.length - a.l.length)[0], pools = lanes.filter((x) => /GPU Process/.test(x.name) && x !== gpu && KEEP.test(x.name));
console.log('lanes:', lanes.map((x) => `${x.name} ${x.l.length}`).slice(0, 40).join(', '));
const m = main ? busy(main.l) : [], g = gpu ? busy(gpu.l) : [], p = pools.map((x) => busy(x.l));
console.log('second   page   graphics   its other threads   (milliseconds busy of 1000)'); for (let i = Math.floor(FROM / 1e6); i < Math.min(TO / 1e6, 240); i++) console.log(`${String(i).padStart(4)} ${String(Math.round((m[i] ?? 0) / 1e3)).padStart(8)} ${String(Math.round((g[i] ?? 0) / 1e3)).padStart(10)}   ${p.map((x) => Math.round((x[i] ?? 0) / 1e3)).join(' ')}`);
/** Time by name inside a stretch of a thread, without what lies deeper. */
function own(l, a, b) { const sum = new Map(), stack = []; const leave = (until) => { while (stack.length && stack.at(-1)[0] + stack.at(-1)[1] <= until) { const e = stack.pop(); sum.set(e[2], (sum.get(e[2]) ?? 0) + e[1] - e[4]); if (stack.length) stack.at(-1)[4] += e[1]; } };
  for (const e of l) { if (e[0] < a) continue; if (e[0] >= b) break; leave(e[0]); stack.push([...e, 0]); } leave(Infinity); return [...sum.entries()].sort((x, y) => y[1] - x[1]); }
const brief = (a) => { try { return JSON.stringify(a).replace(/["{}]/g, '').slice(0, 110); } catch { return ''; } };
for (const [title, lane] of [['graphics process', gpu], ['page', main]]) {
  if (!lane) continue; const big = outer(lane.l).filter((e) => e[1] >= LONG && e[0] + e[1] >= FROM && e[0] <= TO); console.log(`\n== ${title}: ${big.length} tasks over ${LONG / 1e3} ms`);
  for (const e of big.slice(0, 90)) { const inside = own(lane.l, e[0], e[0] + e[1]).slice(0, 5).map(([n, t]) => `${n} ${Math.round(t / 1e3)}`).join(', '), deep = lane.l.filter((x) => x[0] >= e[0] && x[0] < e[0] + e[1] && x[3] && x[1] > e[1] * 0.25).slice(-2).map((x) => `${x[2]}(${brief(x[3])})`).join(' '); console.log(`${(e[0] / 1e6).toFixed(2).padStart(7)} s ${String(Math.round(e[1] / 1e3)).padStart(6)} ms  ${inside}   ${deep}`); }
  console.log(`   all of it by name: ${own(lane.l, FROM, TO).slice(0, TOP).map(([n, t]) => `${n} ${Math.round(t / 1e3)}`).join(', ')}`);
}
for (const x of pools) {
  console.log(`\n== ${x.name}: ${own(x.l, FROM, TO).slice(0, 6).map(([n, t]) => `${n} ${Math.round(t / 1e3)}`).join(', ')}`);
  for (const e of outer(x.l).filter((e) => e[1] >= LONG && e[0] + e[1] >= FROM && e[0] <= TO).slice(0, 60)) console.log(`${(e[0] / 1e6).toFixed(2).padStart(9)} s ${String(Math.round(e[1] / 1e3)).padStart(6)} ms  ${own(x.l, e[0], e[0] + e[1]).slice(0, 3).map(([n, t]) => `${n} ${Math.round(t / 1e3)}`).join(', ')}   ${brief(e[3])}`);
}

// ---- our own functions
const maps = new Map(), B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function map(url) {
  const file = url.split('/').pop().split('?')[0]; if (maps.has(file)) return maps.get(file); let r = null; const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { const q = find(p); if (q) return q; } else if (e.name === `${file}.map`) return p; } return null; };
  const p = o.maps && file.endsWith('.js') && existsSync(o.maps) ? find(o.maps) : null;
  if (p) { const m = JSON.parse(readFileSync(p, 'utf8')); let src = 0, line = 0, col = 0, i = 0; const s = m.mappings, lines = [[]]; const num = () => { let v = 0, k = 0, c; do { c = B64.indexOf(s[i++]); v |= (c & 31) << k; k += 5; } while (c & 32); return v & 1 ? -(v >> 1) : v >> 1; }; let at = 0;
    while (i < s.length) { if (s[i] === ';') { lines.push([]); at = 0; i++; continue; } if (s[i] === ',') { i++; continue; } at += num(); if (i < s.length && s[i] !== ',' && s[i] !== ';') { src += num(); line += num(); col += num(); if (i < s.length && s[i] !== ',' && s[i] !== ';') num(); lines.at(-1).push(at, src, line, col); } }
    r = { m, lines, text: new Map() }; }
  maps.set(file, r); return r;
}
/** file:line and the first words of the function there. */
function where(f) {
  if (!f.url) return f.functionName || '(anonymous)'; const file = f.url.split('/').pop().split('?')[0], m = map(f.url), l = m?.lines[f.lineNumber]; if (!l?.length) return `${f.functionName || '(anonymous)'} ${file}:${f.lineNumber}:${f.columnNumber}`;
  let a = 0, b = l.length / 4 - 1; while (a < b) { const c = (a + b + 1) >> 1; if (l[c * 4] <= f.columnNumber) a = c; else b = c - 1; } const [, src, line, col] = l.slice(a * 4, a * 4 + 4), name = m.m.sources[src].replace(/^.*node_modules\//, '~').replace(/^.*?(src\/)/, (a, b) => (m.m.sources[src].includes('node_modules') ? a : b)); let t = m.text.get(src); if (!t) m.text.set(src, (t = (m.m.sourcesContent?.[src] ?? '').split('\n')));
  return `${name}:${line + 1} ${(t[line] ?? '').slice(Math.max(0, col - 26), col + 46).trim()}`;
}
const own0 = own;
const prof = [...profiles.values()].sort((a, b) => b.t.length - a.t.length)[0];
if (prof?.t.length) {
  const t = prof.t.map((x) => x - zero), memo = new Map(), name = (n) => { let s = memo.get(n); if (s === undefined) memo.set(n, (s = where(prof.nodes.get(n).f))); return s; }, idle = /^\((idle|program|root)\)/, own = (s) => /^src\//.test(s);
  /** Samples between a and b: self time by function, by file, and by the outermost function of ours. */
  const table = (a, b, n) => { const self = new Map(), file = new Map(), top = new Map(); let sum = 0; for (let i = 0; i + 1 < t.length; i++) { if (t[i] < a || t[i] >= b) continue; const d = Math.min(t[i + 1], b) - t[i]; let id = prof.n[i], s = name(id); if (idle.test(s)) continue; sum += d; self.set(s, (self.get(s) ?? 0) + d); let first = null, last = null; for (let k = id; k; k = prof.nodes.get(k)?.up) { const q = name(k); if (own(q)) { first ??= q; last = q; } } const f = (first ?? s).split(':')[0]; file.set(f, (file.get(f) ?? 0) + d); if (last) top.set(last, (top.get(last) ?? 0) + d); }
    const show = (m, k) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, k).map(([s, d]) => `${String(Math.round(d / 1e3)).padStart(6)} ms  ${s}`).join('\n'); return { sum, self: show(self, n), file: show(file, n), top: show(top, Math.ceil(n * 0.7)) }; };
  console.log(`\n== our own functions: ${prof.t.length} samples`); const cuts = (process.env.CUTS ?? '').split(',').filter(Boolean).map((x) => +x * 1e6), edges = [FROM, ...cuts, Math.min(TO, t.at(-1))];
  for (let i = 0; i + 1 < edges.length; i++) { const r = table(edges[i], edges[i + 1], 26); console.log(`\n---- ${(edges[i] / 1e6).toFixed(1)} to ${(edges[i + 1] / 1e6).toFixed(1)} s: ${Math.round(r.sum / 1e3)} ms of JavaScript\nby file\n${r.file}\nby function (itself)\n${r.self}\nstarted by\n${r.top}`); }
  const own_ = (e) => own0(main.l, e[0], e[0] + e[1]).slice(0, 6).map(([n, t]) => `${n} ${Math.round(t / 1e3)}`).join(', ');
  if (main) { console.log('\n---- the long tasks of the page'); for (const e of outer(main.l).filter((x) => x[1] >= 150e3 && x[0] >= FROM && x[0] <= TO).slice(0, 30)) { const r = table(e[0], e[0] + e[1], 5); console.log(`${(e[0] / 1e6).toFixed(2)} s ${Math.round(e[1] / 1e3)} ms, JavaScript ${Math.round(r.sum / 1e3)}${r.sum < e[1] * 0.7 ? `; the rest: ${own_(e)}` : ''}\n${r.self}\n   started by\n${r.top}`); } }
}
