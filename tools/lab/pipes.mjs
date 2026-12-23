// What every program of the game costs a graphics driver that has never seen it: compiling and linking, and then the first draw, in which Metal and Direct3D build the last part of it while everything else waits.
// Nothing comes from a cache: every text gets a line that no machine has seen before. This is the state of every phone after a release with new shaders.
//   npx vite build && node tools/lab/pipes.mjs [--browser webkit] [--query q=low] [--rounds 3] [--only terrain,cars] [--try variants.mjs]
//     --try: export default { 'without x': (p) => ({ ...p, f: p.f.replace(...) }), ... }; p = { name, v, f }, the finished texts. Whatever a variant does not touch is not measured again.
//     --texts dir: writes the texts there, to look at
// On a Mac: anywhere.sh <worktree> <name> macos-26 "npx vite build | tail -1 && node tools/lab/pipes.mjs" webkit
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from '../serve.mjs';
const S = (d) => ({ type: 'string', default: d }), mac = process.platform === 'darwin', win = process.platform === 'win32', here = dirname(fileURLToPath(import.meta.url));
const { values: o } = parseArgs({ options: { dist: S('dist'), browser: S(mac ? 'webkit' : 'chromium'), query: S('q=low'), rounds: S('3'), only: S(''), try: S(''), texts: S(''), limit: S('300') } });
const pw = (() => { for (const base of [process.cwd(), join(process.cwd(), 'pw'), here, '/opt/node22/lib/node_modules']) try { return createRequire(join(base, 'x.js'))('playwright'); } catch { /* next */ } throw new Error('no playwright'); })();
const blink = /^chrom/.test(o.browser), args = blink ? ['--use-gl=angle', `--use-angle=${mac ? 'metal' : win ? 'd3d11' : 'swiftshader'}`, '--enable-gpu', '--ignore-gpu-blocklist', ...(mac || win ? [] : ['--enable-unsafe-swiftshader'])] : [];
const phone = { viewport: { width: 430, height: 745 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.108 Mobile/15E148 Safari/604.1' };
const open = () => pw[blink ? 'chromium' : o.browser].launch({ ...(o.browser === 'chrome' && { channel: 'chrome' }), headless: !mac, args });

/** The finished texts of everything three has made for this level of graphics, once the town stands. */
async function collect() {
  const server = await serve(resolve(o.dist)), b = await open();
  try {
    const ctx = await b.newContext(phone), page = await ctx.newPage(); await ctx.route((u) => !u.href.startsWith(server.url) && u.protocol.startsWith('http'), (r) => r.abort()); await page.goto(`${server.url}/?${o.query}`);
    const until = Date.now() + +o.limit * 1000; while (Date.now() < until && !(await page.evaluate(() => { const g = window.__rud?.game, W = g?.stage?.work; return !!g?.ready && g.stage.ready > 0 && !W.open.some((n) => !/^(moon|doom)/.test(n)); }).catch(() => false))) await new Promise((ok) => setTimeout(ok, 300));
    return await page.evaluate(() => { const r = window.__rud.game.stage.engine.renderer, gl = r.getContext(); return r.info.programs.map((p) => { const sh = gl.getAttachedShaders(p.program), text = (k) => gl.getShaderSource(sh.find((x) => gl.getShaderParameter(x, gl.SHADER_TYPE) === k)); return { name: p.name || p.type, v: text(gl.VERTEX_SHADER), f: text(gl.FRAGMENT_SHADER) }; }); });
  } finally { await b.close(); await server.close(); }
}
/** Self-contained, in an empty page. */
async function measure(list, rounds, seed) {
  const gl = document.createElement('canvas').getContext('webgl2', { antialias: false }); for (const x of gl.getSupportedExtensions()) gl.getExtension(x); const now = () => performance.now(), out = [];
  const info = gl.getExtension('WEBGL_debug_renderer_info'), T = [['sampler2D', gl.TEXTURE_2D], ['sampler3D', gl.TEXTURE_3D], ['samplerCube', gl.TEXTURE_CUBE_MAP], ['sampler2DArray', gl.TEXTURE_2D_ARRAY], ['sampler2DShadow', gl.TEXTURE_2D], ['sampler2DArrayShadow', gl.TEXTURE_2D_ARRAY], ['usampler2D', gl.TEXTURE_2D], ['isampler2D', gl.TEXTURE_2D]], unit = new Map([[gl.SAMPLER_2D, 0], [gl.SAMPLER_3D, 1], [gl.SAMPLER_CUBE, 2], [gl.SAMPLER_2D_ARRAY, 3], [gl.SAMPLER_2D_SHADOW, 4], [gl.SAMPLER_2D_ARRAY_SHADOW, 5], [gl.UNSIGNED_INT_SAMPLER_2D, 6], [gl.INT_SAMPLER_2D, 7]]);
  T.forEach(([name, target], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(target, gl.createTexture()); const [a, b, c] = /Shadow/.test(name) ? [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT] : name[0] === 'u' ? [gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT] : name[0] === 'i' ? [gl.R32I, gl.RED_INTEGER, gl.INT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    if (target === gl.TEXTURE_2D) gl.texImage2D(target, 0, a, 1, 1, 0, b, c, null); else if (target === gl.TEXTURE_CUBE_MAP) for (let k = 0; k < 6; k++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + k, 0, a, 1, 1, 0, b, c, null); else gl.texImage3D(target, 0, a, 1, 1, 1, 0, b, c, null); gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST); if (/Shadow/.test(name)) gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); });
  gl.activeTexture(gl.TEXTURE15); const color = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, color); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, 4, 4); const depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 4, 4); const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth); gl.viewport(0, 0, 4, 4); gl.enable(gl.DEPTH_TEST);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, 4096, gl.STATIC_DRAW); const px = new Float32Array(4), read = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px); read();
  const INT = new Map([[gl.INT, 1], [gl.INT_VEC2, 2], [gl.INT_VEC3, 3], [gl.INT_VEC4, 4]]), UINT = new Map([[gl.UNSIGNED_INT, 1], [gl.UNSIGNED_INT_VEC2, 2], [gl.UNSIGNED_INT_VEC3, 3], [gl.UNSIGNED_INT_VEC4, 4]]), FLOAT = new Map([[gl.FLOAT, 1], [gl.FLOAT_VEC2, 2], [gl.FLOAT_VEC3, 3], [gl.FLOAT_VEC4, 4]]);
  for (const p of list) {
    const link = [], first = [], second = []; let oops = ''; gl.drawBuffers([/\bout\s+(\w+\s+)?\w*vec\d\s|gl_FragColor|gl_FragData/.test(p.f) ? gl.COLOR_ATTACHMENT0 : gl.NONE]); // what shadows are drawn with has no colour
    for (let n = 0; n < rounds; n++) {
      const salt = seed + out.length * 100 + n, cold = (t, k) => t.replace(/void\s+main\s*\(\s*(void)?\s*\)\s*\{/, (m) => `${m} if (${k ? `gl_VertexID == -${salt}` : `gl_FragCoord.x == -${salt}.0`}) return;`), prog = gl.createProgram(); let t = now();
      for (const [k, text] of [[gl.VERTEX_SHADER, cold(p.v, true)], [gl.FRAGMENT_SHADER, cold(p.f, false)]]) { const s = gl.createShader(k); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(prog, s); } gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { oops = `${gl.getProgramInfoLog(prog)} ${gl.getAttachedShaders(prog).map((s) => gl.getShaderInfoLog(s)).join(' ')}`.slice(0, 300); break; } link.push(now() - t); gl.useProgram(prog);
      for (let i = 0, k = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i < k; i++) { const u = gl.getActiveUniform(prog, i), at = unit.get(u.type); if (at !== undefined) gl.uniform1iv(gl.getUniformLocation(prog, u.name), new Int32Array(u.size).fill(at)); }
      for (let i = 0; i < 16; i++) gl.disableVertexAttribArray(i); for (let i = 0, k = gl.getProgramParameter(prog, gl.ACTIVE_ATTRIBUTES); i < k; i++) { const a = gl.getActiveAttrib(prog, i), at = gl.getAttribLocation(prog, a.name); if (at < 0) continue; const f = FLOAT.get(a.type), z = INT.get(a.type), u = UINT.get(a.type); if (f) gl.vertexAttribPointer(at, f, gl.FLOAT, false, 0, 0); else if (z || u) gl.vertexAttribIPointer(at, z || u, z ? gl.INT : gl.UNSIGNED_INT, 0, 0); else { for (let c = 0; c < 4; c++) { gl.enableVertexAttribArray(at + c); gl.vertexAttribPointer(at + c, 4, gl.FLOAT, false, 64, c * 16); } continue; } gl.enableVertexAttribArray(at); }
      read(); while (gl.getError()); t = now(); gl.drawArrays(gl.TRIANGLES, 0, 3); read(); first.push(now() - t); const e = gl.getError(); if (e) oops = `error ${e} while drawing`; t = now(); gl.drawArrays(gl.TRIANGLES, 0, 3); read(); second.push(now() - t); gl.deleteProgram(prog);
      await new Promise((ok) => setTimeout(ok, 5));
    }
    const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? NaN; out.push({ name: p.name, link: mid(link), draw: mid(first) - mid(second), oops });
  }
  return { out, card: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '' };
}

const all = (await collect()).filter((p) => !o.only || o.only.split(',').some((x) => p.name.includes(x))), key = (p) => `${p.name}\n${p.v}\n${p.f}`, seen = new Set(), list = all.filter((p) => !seen.has(key(p)) && seen.add(key(p))); console.log(`${all.length} programs, ${list.length} different texts, ${Math.round(list.reduce((n, p) => n + p.v.length + p.f.length, 0) / 1024)} KB`);
if (o.texts) { mkdirSync(o.texts, { recursive: true }); list.forEach((p, i) => { writeFileSync(join(o.texts, `${String(i).padStart(2, '0')}-${p.name.replace(/\W+/g, '-')}.vert`), p.v); writeFileSync(join(o.texts, `${String(i).padStart(2, '0')}-${p.name.replace(/\W+/g, '-')}.frag`), p.f); }); }
const b = await open(), page = await (await b.newContext(phone)).newPage(); page.setDefaultTimeout(1_500_000); await page.goto('about:blank'); let seed = 1000 + Math.floor(Math.random() * 1e6) * 1000;
const run = async (l) => { seed += 1e6; return page.evaluate(`(${measure})(${JSON.stringify(l)}, ${+o.rounds}, ${seed})`); }, f = (v) => v.toFixed(0).padStart(6), sum = (l, k) => l.reduce((n, x) => n + (x[k] || 0), 0);
await run(list.slice(0, 1)); const { out, card } = await run(list); console.log(`${o.browser} on ${card}, middle of ${o.rounds} rounds, ms; text: characters of the vertex and the fragment shader\n  link   draw   text`);
list.map((p, i) => ({ ...out[i], text: `${p.v.length} + ${p.f.length}` })).sort((a, b) => b.draw - a.draw).forEach((r) => console.log(`${f(r.link)} ${f(r.draw)}   ${r.name}, ${r.text}${r.oops ? `   ${r.oops}` : ''}`)); console.log(`${f(sum(out, 'link'))} ${f(sum(out, 'draw'))}   all of them`);
if (o.try) for (const [what, change] of Object.entries((await import(pathToFileURL(resolve(o.try)))).default)) {
  const pairs = list.map((p, i) => [p, { ...p, ...change({ ...p }) }, i]).filter(([a, z]) => a.v !== z.v || a.f !== z.f); if (!pairs.length) { console.log(`\n${what}: touches nothing`); continue; } const r = (await run(pairs.map(([, z]) => z))).out;
  console.log(`\n${what}: ${pairs.length} programs, first draws ${pairs.reduce((n, [, , i]) => n + out[i].draw, 0).toFixed(0)} -> ${sum(r, 'draw').toFixed(0)} ms, links ${pairs.reduce((n, [, , i]) => n + out[i].link, 0).toFixed(0)} -> ${sum(r, 'link').toFixed(0)} ms: ${pairs.map(([p, , i], k) => [p.name, out[i], r[k]]).sort((a, b) => b[1].draw - b[2].draw - (a[1].draw - a[2].draw)).map(([n, a, z]) => `${n} ${a.draw.toFixed(0)} -> ${z.draw.toFixed(0)}${z.oops ? ` (${z.oops})` : ''}`).join(', ')}`);
}
await b.close();
