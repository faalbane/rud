// Reads a Chrome trace of any size (tools/mac-probe.mjs --trace writes one) and says what the page and the graphics process did while the picture stood still.
//
//   node tools/trace.mjs trace.json [--from 0] [--to 45] [--long 60] [--top 14]
//
// Prints, for every second: how busy the page's main thread, the graphics process and the driver's compile threads were; then every task of the graphics
// process longer than --long milliseconds with what it spent its time on. The trace is read as a stream: a run of a minute is half a gigabyte.
import { createReadStream } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { from: { type: 'string', default: '0' }, to: { type: 'string', default: '45' }, long: { type: 'string', default: '60' }, top: { type: 'string', default: '14' } } });
const FROM = +o.from * 1e6, TO = +o.to * 1e6, LONG = +o.long * 1e3, TOP = +o.top, threads = new Map(), processes = new Map(), by = new Map(); let zero = Infinity, seen = 0, first = Infinity;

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
console.log('second   page   graphics   its other threads   (milliseconds busy of 1000)'); for (let i = Math.floor(FROM / 1e6); i < Math.min(TO / 1e6, 60); i++) console.log(`${String(i).padStart(4)} ${String(Math.round((m[i] ?? 0) / 1e3)).padStart(8)} ${String(Math.round((g[i] ?? 0) / 1e3)).padStart(10)}   ${p.map((x) => Math.round((x[i] ?? 0) / 1e3)).join(' ')}`);
/** Time by name inside a stretch of a thread, without what lies deeper. */
function own(l, a, b) { const sum = new Map(), stack = []; const leave = (until) => { while (stack.length && stack.at(-1)[0] + stack.at(-1)[1] <= until) { const e = stack.pop(); sum.set(e[2], (sum.get(e[2]) ?? 0) + e[1] - e[4]); if (stack.length) stack.at(-1)[4] += e[1]; } };
  for (const e of l) { if (e[0] < a) continue; if (e[0] >= b) break; leave(e[0]); stack.push([...e, 0]); } leave(Infinity); return [...sum.entries()].sort((x, y) => y[1] - x[1]); }
const brief = (a) => { try { return JSON.stringify(a).replace(/["{}]/g, '').slice(0, 110); } catch { return ''; } };
for (const [title, lane] of [['graphics process', gpu], ['page', main]]) {
  if (!lane) continue; const big = outer(lane.l).filter((e) => e[1] >= LONG && e[0] + e[1] >= FROM && e[0] <= TO); console.log(`\n== ${title}: ${big.length} tasks over ${LONG / 1e3} ms`);
  for (const e of big.slice(0, 90)) { const inside = own(lane.l, e[0], e[0] + e[1]).slice(0, 5).map(([n, t]) => `${n} ${Math.round(t / 1e3)}`).join(', '), deep = lane.l.filter((x) => x[0] >= e[0] && x[0] < e[0] + e[1] && x[3] && x[1] > e[1] * 0.25).slice(-2).map((x) => `${x[2]}(${brief(x[3])})`).join(' '); console.log(`${(e[0] / 1e6).toFixed(2).padStart(7)} s ${String(Math.round(e[1] / 1e3)).padStart(6)} ms  ${inside}   ${deep}`); }
  console.log(`   all of it by name: ${own(lane.l, FROM, TO).slice(0, TOP).map(([n, t]) => `${n} ${Math.round(t / 1e3)}`).join(', ')}`);
}
for (const x of pools) console.log(`\n== ${x.name}: ${own(x.l, FROM, TO).slice(0, 6).map(([n, t]) => `${n} ${Math.round(t / 1e3)}`).join(', ')}`);
