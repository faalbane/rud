/** Are the letters a worker paints (src/ui/letters.ts) the ones the page paints, and what does each way cost? node tools/lab/letters.mjs [chromium webkit firefox] */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createServer } from 'vite';

const pw = (() => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('no playwright'); })(), names = process.argv.slice(2);
const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: 'error' }); await server.listen(); const home = server.resolvedUrls.local[0];
for (const name of names.length ? names : ['chromium']) {
  const b = await pw[name].launch(), p = await b.newPage(); p.on('console', (m) => { if (m.type() !== 'debug') console.log(`  [${m.type()}] ${m.text().slice(0, 300)}`); }); p.on('pageerror', (e) => console.log('  ' + e.message));
  await p.route('**/empty', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>letters</title>' })); await p.goto(home + 'empty');
  const r = await p.evaluate(async () => {
    const { letter, paper } = await import('/src/ui/letters.ts'), { work, diary } = await import('/src/boot/crew.ts'), { faces, loadFonts } = await import('/src/ui/fonts.ts'); await loadFonts();
    const codes = [...'0123456789$,.%ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => c.charCodeAt(0)), out = [], read = (c, w, h) => { const q = document.createElement('canvas'); q.width = w; q.height = h; const t = q.getContext('2d', { willReadFrequently: true }); t.drawImage(c, 0, 0); return t.getImageData(0, 0, w, h).data; };
    for (const f of ['900 40px "Barlow Condensed"', '700 40px "Barlow Condensed"']) { const c = paper().getContext('2d'); c.font = `italic ${f}`; c.measureText('0'); }
    for (const [style, weight] of [['gold', 900], ['white', 900], ['red', 900], ['sign', 700], ['cash', 900], ['glint', 900]]) for (const px of [22, 56, 116]) {
      const mine = []; let t = performance.now(); for (const code of codes) { const c = document.createElement('canvas'), s = letter(c, style, weight, px, code); c.getContext('2d').getImageData(0, 0, 1, 1); mine.push([c, s]); } const here = performance.now() - t; t = performance.now(); let all = [];
      try { await work('letters', { style, weight, px, codes, faces: faces('Barlow Condensed') }, (l) => { all = l; }); } catch (e) { out.push(`${style} ${px}: the worker cannot: ${e}`); continue; }
      const back = performance.now() - t; let worst = 0, off = 0, n = 0, shapes = 0;
      all.forEach(({ shape, c }, i) => { const [m, s] = mine[i]; if (JSON.stringify(s) !== JSON.stringify(shape) || m.width !== c.width || m.height !== c.height) { shapes++; return; } const A = read(m, m.width, m.height), B = read(c, m.width, m.height); for (let k = 0; k < A.length; k += 4) { n++; const a = A[k + 3] / 255, b = B[k + 3] / 255, d = Math.max(Math.abs(A[k] * a - B[k] * b), Math.abs(A[k + 1] * a - B[k + 1] * b), Math.abs(A[k + 2] * a - B[k + 2] * b), Math.abs(A[k + 3] - B[k + 3])); if (d > 3) off++; if (d > worst) worst = d; } });
      out.push(`${style} ${weight} ${px} px: page ${(here / codes.length).toFixed(2)} ms a letter, worker ${(diary.at(-1)[3] / codes.length).toFixed(2)}, back after ${back.toFixed(0)} ms; ${shapes} of ${codes.length} of another shape, ${((off / n) * 100).toFixed(3)} % of the pixels off by more than 3 of 255, worst ${worst.toFixed(0)}`);
    }
    return out;
  });
  console.log(`== ${name} ${b.version()}\n${r.join('\n')}`); await b.close();
}
await server.close(); process.exit(0);
