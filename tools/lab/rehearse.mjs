// How much rehearsal does a crash need, in every browser? Each case in a browser of its own: rehearse so many ticks, wait, then crash somewhere else and time every tick.
//   node tools/lab/rehearse.mjs [chromium webkit firefox]      .../R/anywhere.sh <worktree> <name> ubuntu-latest "node tools/lab/rehearse.mjs" "chromium webkit firefox"
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), pw = (() => { for (const f of [join(root, 'pw/x.js'), join(root, 'package.json'), '/opt/node22/lib/node_modules/x.js']) try { return createRequire(f)('playwright'); } catch { /* next */ } })();
const { createServer } = await import('vite'), server = await createServer({ root, logLevel: 'error', server: { port: 5388, strictPort: true, hmr: false, watch: null } }); await server.listen();
const list = process.argv.slice(2), kinds = list.length ? list : ['chromium', 'webkit', 'firefox'];
const test = async (N) => {
  const { dive } = await import('/src/sim/dive.ts'), { initPhysics, crates } = await import('/src/sim/physics.ts'), { prepare } = await import('/src/sim/sim.ts'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  await initPhysics(); await wait(500); const run = async (g, L) => { for (;;) { const t = performance.now(), d = g.next().done; L.push(performance.now() - t); await 0; if (d) return; } }, sum = (L) => L.reduce((a, b) => a + b, 0), top = (L, n = 5) => [...L].sort((a, b) => b - a).slice(0, n).map((x) => x.toFixed(0)).join(' ');
  const fly = async (at, ticks) => { const t1 = performance.now(), s = dive({ place: 2, at, yaw: 0.6, pitch: -0.65, fuel: 1 }), L = [performance.now() - t1]; for (let k = 0; k < ticks; k++) { const t = performance.now(); s.tick({ sx: k % 90 < 30 ? 7 : 0, sy: k % 90 > 60 ? 7 : 0, burn: false, boom: k % 50 === 0 && s.boomReady }); if (k === 60) s.boomOf = 1; s.drain(); L.push(performance.now() - t); if (k % 4 === 0) await wait(0); } s.free(); return L; };
  const a = [], b = [], c = []; if (N > -2) await run(crates(), a); await run(prepare(2), b); if (N >= 0) c.push(...await fly([0, 30, 0], N)); await wait(2500); const L = await fly([40, 60, 120], 360);
  return `crates ${sum(a).toFixed(0)} (${top(a, 3)}), prepare ${sum(b).toFixed(0)} (${top(b, 3)}), dive ${sum(c).toFixed(0)} (${top(c, 4)})  | then a crash: start ${L[0].toFixed(1)}, 30 ticks ${sum(L.slice(1, 31)).toFixed(0)}, all ${sum(L).toFixed(0)}, over 8 ms ${L.slice(1).filter((x) => x > 8).length}, longest ${top(L.slice(1), 6)}`;
};
for (const kind of kinds) for (const N of [-2, -1, 20, 40, 60, 120, 260, 40, 120]) { const br = await pw[kind].launch(), page = await br.newPage(); await page.goto('http://localhost:5388/dev/blank.html').catch(() => {}); await page.setContent('<p>'); try { console.log(kind.padEnd(9), (N === -2 ? 'nothing' : N === -1 ? 'crates' : `${N} ticks`).padEnd(10), await page.evaluate(test, N)); } catch (e) { console.log(kind, N, String(e).slice(0, 300)); } await br.close(); }
await server.close(); process.exit(0);
