import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { GAME } from './src/config.ts';

/**
 * The physics package carries its WebAssembly as four megabytes of base64, and both the game and the referee worker would
 * bundle it. Point them at one real .wasm file instead: a third smaller, compiled while it streams in, cached once. (The game itself has a hand in that: __physics, src/boot/engine.ts.)
 */
const sharedWasm = (): Plugin => ({
  name: 'shared-rapier-wasm', apply: 'build', enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0]; if (!file.endsWith('rapier3d-deterministic-compat/dist/rapier.mjs')) return null;
    const wasm = file.replace('rapier.mjs', 'rapier_wasm3d_bg.wasm'), sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    let found = 0;
    const out = code.replace(/\w+\.toByteArray\((["'])([A-Za-z0-9+/=]{100000,})\1\)\.buffer/g, (_, _q, b64: string) => {
      if (sha(Buffer.from(b64, 'base64')) !== sha(readFileSync(wasm))) this.error('embedded physics differs from the .wasm next to it');
      found++; return '(globalThis.__physics?.(__wasm) ?? __wasm)';
    });
    if (found !== 1) this.error(`expected one embedded physics binary, found ${found}`);
    return { code: `import __wasm from ${JSON.stringify(wasm + '?url')};\n${out}`, map: null };
  },
});

/** A module's own list of what the first picture cannot do without (paths below public/). */
const first = (slot: string): string[] => { try { return JSON.parse(readFileSync(new URL(`src/render/${slot}/first.json`, import.meta.url), 'utf8')) as string[]; } catch { return []; } };

/**
 * What the first scene needs is asked for by index.html itself, all at once and in this order, instead of in waves as one script discovers the
 * next: fonts, code of engine, space and ship, the picture decoder, their pictures. Nothing else: whatever comes later is fetched by the game when the first scene stands.
 * Styles move to the end of the page: the first picture must not wait for the looks of a button.
 */
/**
 * The graphics card is asked before the first picture is painted: afterwards the same process of the browser is busy with our page for a second or two (every kind of text and gradient is a program
 * to it as well), and the game would stand in that queue. Same wishes as in engine.ts: the renderer gets this very context. __card = its name, for the choice of quality.
 */
const CARD = `<script>try{const g=document.getElementById('view').getContext('webgl2',{alpha:true,depth:false,stencil:false,antialias:false,premultipliedAlpha:true,preserveDrawingBuffer:false,powerPreference:'high-performance',failIfMajorPerformanceCaveat:false}),e=g&&g.getExtension('WEBGL_debug_renderer_info');if(g){window.__card=String(g.getParameter(e?e.UNMASKED_RENDERER_WEBGL:g.RENDERER));g.clear(16384);g.flush()}}catch{}</script>`;
const headStart = (): Plugin => ({
  name: 'head-start', apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      if (!bundle) return html;
      const files = Object.values(bundle), chunk = (part: string) => files.find((f) => f.type === 'chunk' && !!f.facadeModuleId?.endsWith(part))?.fileName, out: string[] = [], done = new Set<string>();
      const hint = (file: string, rest: string) => { if (!done.has(file) && !html.includes(`"./${file}"`)) out.push(`<link rel="${rest}" href="./${file}">`); done.add(file); };
      const code = (name: string | undefined, what: string) => { const c = name ? bundle[name] : undefined; if (c?.type !== 'chunk') throw new Error(`head-start: no ${what} in this build`); if (done.has(c.fileName)) return; hint(c.fileName, 'modulepreload" crossorigin="'); for (const i of c.imports) code(i, i); };
      const data = 'preload" as="fetch'; // no crossorigin: Safari would fetch every one of them a second time, see boot/net.ts
      for (const name of ['barlow-condensed-latin-900-italic', 'barlow-latin-500-normal', 'barlow-condensed-latin-700-italic', 'barlow-latin-300-normal']) { const f = files.find((x) => x.type === 'asset' && x.names.some((n) => n.startsWith(name)))?.fileName; if (f) hint(f, 'preload" as="font" type="font/woff2" crossorigin="'); }
      code(chunk('/src/game.ts'), 'game'); code(chunk('/render/space3/index.ts'), 'space'); code(chunk('/render/ship/index.ts'), 'ship'); const reader = files.find((f) => f.type === 'asset' && f.names.includes('webp.wasm'))?.fileName; if (!reader) throw new Error('head-start: no picture decoder in this build'); hint(reader, data); for (const f of [...first('space3'), ...first('ship')]) hint(f, data);
      // What comes later, for boot/net.ts sure(): all files of every other piece of code that the first scene has not asked for already.
      const crew = files.map((f) => f.fileName).filter((n) => /\.worker-[^/]*\.js$/.test(n) && !/verify/.test(n)); // that one is large and comes when it is needed
      const all = (name: string, had = new Set<string>()): string[] => { const c = bundle[name]; if (c?.type !== 'chunk' || had.has(name)) return []; had.add(name); return [...(done.has(name) || html.includes(`"./${name}"`) ? [] : [name]), ...crew.filter((w) => !had.has(w) && c.code.includes(w.split('/').pop()!) && had.add(w)), ...c.imports.flatMap((i) => all(i, had))]; };
      const later = Object.fromEntries(files.flatMap((f) => { const from = f.type === 'chunk' && f.isDynamicEntry ? f.facadeModuleId?.split('/src/')[1] ?? (f.facadeModuleId?.includes('rapier3d') ? 'physics' : '') : ''; return from ? [[from, all(f.fileName).map((n) => `./${n}`)]] : []; }).filter(([, l]) => l.length));
      const styles: string[] = []; html = html.replace(/\s*<link rel="stylesheet"[^>]*>/g, (l) => { styles.push(l.trim()); return ''; });
      const view = '<canvas id="view"></canvas>'; if (!html.includes(view)) throw new Error('head-start: where is the canvas?');
      return html.replace(view, () => view + CARD).replace('</head>', () => `${out.join('\n')}\n<script>window.__code=${JSON.stringify(later)}</script>\n</head>`).replace('</body>', `${styles.join('\n')}\n</body>`);
    },
  },
});

/**
 * What this page may do, told to the browser: run its own files and the inline scripts that stand here (by their fingerprints), and talk to nobody but the referee's files and the board's database.
 * Whatever slips in through a name on the board stays text, and nothing that ever gets into a package can call home. GitHub Pages sends no headers of ours, so it stands in the page.
 * unsafe-eval is there for Safari 15 alone, which knows no other word for WebAssembly.
 */
const policy = (): Plugin => ({
  name: 'policy', apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const own = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`), db = new URL(GAME.DB_URL).origin; if (/<[^>]+\son\w+=/.test(html.replace(/<script>[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, ''))) throw new Error('policy: a handler inside the markup (onclick=) will not run, use a script');
      const says = { 'default-src': "'self'", 'script-src': `'self' 'wasm-unsafe-eval' 'unsafe-eval' ${own.join(' ')}`, 'style-src': "'self' 'unsafe-inline'", 'img-src': "'self' data: blob:", 'media-src': "'self' data: blob:", 'font-src': "'self' data:", 'connect-src': `'self' data: blob: https://raw.githubusercontent.com ${db}`, 'worker-src': "'self' blob:", 'object-src': "'none'", 'frame-src': "'none'", 'base-uri': "'none'", 'form-action': "'none'" };
      const at = '<meta charset="utf-8">'; if (!html.includes(at)) throw new Error('policy: where does the page begin?'); return html.replace(at, () => `${at}\n<meta http-equiv="Content-Security-Policy" content="${Object.entries(says).map(([k, v]) => `${k} ${v}`).join('; ')}">`);
    },
  },
});

// Relative base: works at https://<user>.github.io/<repo>/ and at a custom domain unchanged.
export default defineConfig({
  base: './',
  plugins: [sharedWasm(), headStart(), policy()],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 2048 },
  worker: { format: 'es', plugins: () => [sharedWasm()] },
  server: { hmr: false, watch: { ignored: ['**/tools/**', '**/shots/**'] } },
});
