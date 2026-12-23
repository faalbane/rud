// What it costs the page to open the sound card, cold and after something that wakes it behind the page.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { join } from 'node:path';
const pw = (() => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } })();
const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>t</title><body>'); }).listen(0), url = await new Promise((ok) => srv.on('listening', () => ok(`http://localhost:${srv.address().port}/`)));
const wav = `(() => { const n = 4000, le = (v, k) => String.fromCharCode(...Array.from({ length: k }, (_, i) => (v >> (8 * i)) & 255)); return 'data:audio/wav;base64,' + btoa('RIFF' + le(36 + n, 4) + 'WAVEfmt ' + le(16, 4) + le(1, 2) + le(1, 2) + le(8000, 4) + le(8000, 4) + le(1, 2) + le(8, 2) + 'data' + le(n, 4) + '\\x80'.repeat(n)); })()`;
const ways = {
  cold: '', 'one second later': 'await sleep(1000);',
  'after an <audio> element': `const a = window.a = new Audio(); a.preload = 'auto'; a.src = ${wav}; a.load(); out.push('element ' + (performance.now() - t).toFixed(1)); await new Promise((ok) => { a.oncanplaythrough = ok; setTimeout(ok, 1500); }); out.push('ready ' + (performance.now() - t).toFixed(0)); await sleep(1000);`,
  'after enumerateDevices': `const p = navigator.mediaDevices.enumerateDevices(); out.push('call ' + (performance.now() - t).toFixed(1)); const d = await p; out.push(d.length + ' devices ' + (performance.now() - t).toFixed(0)); await sleep(300);`,
  'after an OfflineAudioContext': `new OfflineAudioContext(2, 4800, 48000); await sleep(1000);`,
};
for (const b of process.argv.slice(2)) for (let round = 0; round < 2; round++) for (const [name, js] of Object.entries(ways)) {
  const [kind, headed] = b.split(':'), browser = await (kind === 'webkit' || kind === 'firefox' ? pw[kind] : pw.chromium).launch({ headless: !headed, ...(kind === 'chrome' || kind === 'msedge' ? { channel: kind } : {}) }).catch((e) => (console.log(b, e.message.slice(0, 200)), null)); if (!browser) break;
  const p = await browser.newPage(); await p.goto(url); await p.waitForTimeout(700);
  const r = await p.evaluate(`(async () => { const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = [], t = performance.now(); ${js}
    const u = performance.now(), c = new AudioContext({ latencyHint: 0.02 }), v = performance.now(); out.push('CONTEXT ' + (v - u).toFixed(1)); const g = c.createGain(); g.connect(c.destination); out.push('node ' + (performance.now() - v).toFixed(1)); const w = performance.now(); const c2 = new AudioContext(); out.push('second one ' + (performance.now() - w).toFixed(1)); out.push(c.sampleRate + ' Hz, base ' + c.baseLatency.toFixed(3) + ', out ' + (c.outputLatency ?? 0).toFixed(3) + ', ' + c.state); return out.join(' | '); })()`).catch((e) => e.message.slice(0, 200));
  console.log(`${b.padEnd(14)} ${name.padEnd(30)} ${r}`); await browser.close();
}
srv.close(); process.exit(0);
