// Is it still the same picture? Photographs the release (HEAD) and the work in this folder on one machine, with a software renderer (which always gives the same pixels), and compares pixel by pixel.
//   node tools/lab/pair.mjs tools/lab/ground.json [--part 1/3] [--all] [--first]     .../R/anywhere.sh <worktree> <name> ubuntu-latest "node tools/lab/pair.mjs tools/lab/ground.json" chromium
// --plain: not the release, but the small editions that Windows shows first (#ifdef PLAIN, src/boot/warm.ts) next to the full ones; with --earth that of the Earth instead of those of the ground.
// --all: print every pair, not only those that differ. --first: only the first shot of every page. A strip = release, work, difference eight times enlarged.
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf('--' + n); return i < 0 ? d : a[i + 1]; }, has = (n) => a.includes('--' + n), base = resolve(root, '../pair-base'), out = resolve(root, 'pair');
let list = JSON.parse(readFileSync(a[0], 'utf8')); if (opt('part')) { const [i, n] = opt('part').split('/').map(Number); list = list.filter((_, k) => k % n === i - 1); } if (has('first')) list = list.map((p) => ({ ...p, shots: p.shots.slice(0, 1) }));
const PLAIN = `if (!__rud.shot.plain) { const s = __rud.shot; __rud.shot = Object.assign((...a) => { __rud.game.stage.engine.scene.traverse((o) => { for (const m of [o.material].flat()) if (m?.userData?.plain && (m.userData.plain === true) === ${!has('earth')} && !('PLAIN' in m.defines)) { m.defines.PLAIN = 1; m.needsUpdate = true; } }); return s(...a); }, { plain: 1 }); }`;
if (!has('plain') && !existsSync(base)) { execSync(`git worktree add --detach "${base}" HEAD`, { cwd: root }); symlinkSync(join(root, 'node_modules'), join(base, 'node_modules')); if (existsSync(join(root, 'pw'))) symlinkSync(join(root, 'pw'), join(base, 'pw')); }
mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'list.json'), JSON.stringify(list));
const run = (dir, k, before = '') => new Promise((ok) => { const p = spawn('node', [join(root, 'tools/studio.mjs'), '--root', dir, '--before', before, '--shots', join(out, 'list.json'), '--out', join(out, `${k}`), '--browser', 'chromium', '--port', `${5301 + k}`, '--limit', '1300', '--png'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', (b) => process.stdout.write(`${b}`.replace(/^/gm, k ? 'work    ' : 'release ').replace(/(work {4}|release )$/, ''))); p.on('close', ok); });
await Promise.all(has('plain') ? [run(root, 0), run(root, 1, PLAIN)] : [run(base, 0), run(root, 1)]);

const pw = (() => { for (const f of [join(root, 'package.json'), join(root, 'pw/x.js'), '/opt/node22/lib/node_modules/']) try { return createRequire(f)('playwright'); } catch { /* next */ } })(), browser = await pw.chromium.launch(), page = await browser.newPage(), rows = [];
for (const f of readdirSync(join(out, '0')).filter((x) => x.endsWith('.png'))) {
  if (!existsSync(join(out, '1', f))) { console.log('no work picture', f); continue; }
  const r = await page.evaluate(async ([x, y]) => {
    const pic = async (b) => createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob()), A = await pic(x), B = await pic(y), w = A.width, h = A.height, c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }), px = (i) => { g.drawImage(i, 0, 0); return g.getImageData(0, 0, w, h); };
    const p = px(A), q = px(B), n = w * h, hist = new Uint32Array(256); let sum = 0; for (let i = 0; i < n * 4; i += 4) { let m = 0; for (let k = 0; k < 3; k++) { const d = Math.abs(p.data[i + k] - q.data[i + k]); sum += d; m = Math.max(m, d); q.data[i + k] = Math.min(255, d * 8); } hist[m]++; }
    const over = (v) => { let s = 0; for (let i = v; i < 256; i++) s += hist[i]; return (s / n) * 100; }, s = new OffscreenCanvas(w * 1.5, h * 0.5), t = s.getContext('2d'); g.putImageData(q, 0, 0); t.imageSmoothingQuality = 'high'; t.drawImage(A, 0, 0, w / 2, h / 2); t.drawImage(B, w / 2, 0, w / 2, h / 2); t.drawImage(c, w, 0, w / 2, h / 2);
    const u = new Uint8Array(await (await s.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer()); let str = ''; for (let i = 0; i < u.length; i += 8192) str += String.fromCharCode(...u.subarray(i, i + 8192)); return { mean: sum / n / 3, o4: over(4), o12: over(12), o40: over(40), strip: btoa(str) };
  }, [0, 1].map((k) => readFileSync(join(out, `${k}`, f)).toString('base64')));
  rows.push([f, r]);
}
await browser.close(); console.log('picture                     mean   pixels off by more than 4, 12, 40 of 255 (percent)');
for (const [f, r] of rows.sort((x, y) => y[1].o12 - x[1].o12)) {
  console.log(`${f.padEnd(26)} ${r.mean.toFixed(3)}   ${r.o4.toFixed(2)} ${r.o12.toFixed(2)} ${r.o40.toFixed(3)}`); if (!has('all') && r.o12 < 0.02) continue;
  console.log([`PIC-BEGIN ${f.replace('.png', '.webp')}`, ...(r.strip.match(/.{1,4000}/g) ?? []).map((l) => `PIC-DATA ${l}`), `PIC-END ${f.replace('.png', '.webp')}`].join('\n'));
}
