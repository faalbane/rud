// How long the picture stands still after LAUNCH, two builds in turns on the same machine: a machine without a graphics card shows every program and every large job as a gap between two pictures.
//   node tools/still.mjs --dist dist [--other ../live/dist] [--browser chromium|webkit|firefox] [--times 3] [--seconds 45] [--query q=low]
// Per run: when LAUNCH works, how long until the flight is there, seconds spent in gaps over 250 ms within 0-5, 5-15, 15-30 and 30+ s after LAUNCH, the longest gap, when the town was complete.
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { serve } from './serve.mjs';

const { values: o } = parseArgs({ options: Object.fromEntries([['dist', 'dist'], ['other', ''], ['browser', 'chromium'], ['times', '3'], ['seconds', '45'], ['query', 'q=low'], ['size', '390x664']].map(([k, d]) => [k, { type: 'string', default: d }])) });
const pw = (() => { for (const base of [join(process.cwd(), 'pw'), process.cwd(), '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('playwright is not installed here'); })();
const [width, height] = o.size.split('x').map(Number), builds = [['this', o.dist], ...(o.other ? [['other', o.other]] : [])], sites = await Promise.all(builds.map(([, d]) => serve(resolve(d)))), all = builds.map(() => []);
for (let n = 0; n < +o.times; n++) for (let i = 0; i < builds.length; i++) {
  const b = await pw[o.browser].launch({ args: o.browser === 'chromium' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [] }), p = await b.newPage({ viewport: { width, height } }); p.on('pageerror', (e) => console.log('ERROR', e.message));
  await p.route((u) => !/^(localhost|127\.0\.0\.1)$/.test(new URL(u).hostname), (r) => r.abort());
  await p.addInitScript(() => {
    const G = (window.__gaps = []); let then = 0; const f = (t) => { if (then && t - then > 250) G.push([then, t - then]); then = t; requestAnimationFrame(f); }; requestAnimationFrame(f);
    const wait = setInterval(() => { if (!window.__ready || window.__at) return; window.__at = performance.now(); document.querySelector('.launch').click(); const go = setInterval(() => { if (window.__rud?.state?.().state === 'flight') { clearInterval(go); window.__flight = performance.now(); } }, 20); }, 20);
  });
  await p.goto(`${sites[i].url}/?${o.query}`); await new Promise((ok) => setTimeout(ok, +o.seconds * 1000));
  const r = await Promise.race([p.evaluate(() => ({ at: window.__at, flight: window.__flight, gaps: window.__gaps, done: performance.getEntriesByName('rud:ready')[0]?.startTime, now: performance.now() })), new Promise((ok) => setTimeout(() => ok(null), 60000))]); await b.close();
  if (!r?.at) { console.log(builds[i][0], 'no answer', JSON.stringify(r)?.slice(0, 200)); continue; }
  const part = (a, z) => r.gaps.reduce((s, [t, d]) => s + (t + d / 2 - r.at >= a * 1000 && t + d / 2 - r.at < z * 1000 ? d / 1000 : 0), 0), row = { launch: r.at / 1000, flight: (r.flight - r.at) / 1000, g5: part(0, 5), g15: part(5, 15), g30: part(15, 30), later: part(30, 1e6), longest: Math.max(0, ...r.gaps.filter(([t]) => t >= r.at).map((g) => g[1])) / 1000, done: r.done ? (r.done - r.at) / 1000 : NaN };
  all[i].push(row); console.log(builds[i][0].padEnd(6), Object.entries(row).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' | '), '| long:', r.gaps.filter(([t, d]) => t >= r.at && d > 900).map(([t, d]) => `${((t - r.at) / 1000).toFixed(1)}+${(d / 1000).toFixed(1)}`).join(' '));
}
for (const [i, [name]] of builds.entries()) if (all[i].length) console.log(`MEDIAN ${name.padEnd(6)}`, Object.keys(all[i][0]).map((k) => { const v = all[i].map((r) => r[k]).sort((a, b) => a - b); return `${k} ${v[v.length >> 1].toFixed(1)}`; }).join(' | '));
for (const s of sites) await s.close(); process.exit(0);
