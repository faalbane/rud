import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * The physics package carries its WebAssembly as four megabytes of base64, and both the game and the referee worker would
 * bundle it. Point them at one real .wasm file instead: a third smaller, compiled while it streams in, cached once.
 */
const sharedWasm = (): Plugin => ({
  name: 'shared-rapier-wasm', apply: 'build', enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0]; if (!file.endsWith('rapier3d-deterministic-compat/dist/rapier.mjs')) return null;
    const wasm = file.replace('rapier.mjs', 'rapier_wasm3d_bg.wasm'), sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    let found = 0;
    const out = code.replace(/\w+\.toByteArray\((["'])([A-Za-z0-9+/=]{100000,})\1\)\.buffer/g, (_, _q, b64: string) => {
      if (sha(Buffer.from(b64, 'base64')) !== sha(readFileSync(wasm))) this.error('embedded physics differs from the .wasm next to it');
      found++; return '__wasm';
    });
    if (found !== 1) this.error(`expected one embedded physics binary, found ${found}`);
    return { code: `import __wasm from ${JSON.stringify(wasm + '?url')};\n${out}`, map: null };
  },
});

/**
 * Everything the first flight needs is asked for by index.html itself, all at once and in this order, instead of in waves as one script
 * discovers the next. Styles move to the end of the page: the picture of the city must not wait for the looks of a button.
 */
const headStart = (): Plugin => ({
  name: 'head-start', apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      if (!bundle) return html;
      const files = Object.values(bundle), chunk = (part: string) => files.find((f) => f.type === 'chunk' && !!f.facadeModuleId?.includes(part)), out: string[] = [], done = new Set<string>();
      const hint = (file: string | undefined, rest: string, what: string) => { if (!file) throw new Error(`head-start: no ${what} in this build`); if (!done.has(file) && !html.includes(`"./${file}"`)) out.push(`<link rel="${rest}" href="./${file}">`); done.add(file); };
      const code = (name: string | undefined, what: string) => { const c = name ? bundle[name] : undefined; if (c?.type !== 'chunk') throw new Error(`head-start: no ${what} in this build`); if (done.has(c.fileName)) return; hint(c.fileName, 'modulepreload" crossorigin="', what); for (const i of c.imports) code(i, i); };
      const asset = (name: RegExp, what = String(name)) => files.find((f) => f.type === 'asset' && f.names.some((n) => name.test(n)) && !/^data:/.test(f.fileName))?.fileName ?? (() => { throw new Error(`head-start: no ${what} in this build`); })();
      const data = 'preload" as="fetch" crossorigin="', late = 'preload" as="fetch" fetchpriority="low" crossorigin="';
      for (const f of ['barlow-condensed-latin-900-italic', 'barlow-latin-500-normal', 'barlow-condensed-latin-700-italic', 'barlow-latin-300-normal']) hint(asset(new RegExp(`^${f}`)), 'preload" as="font" type="font/woff2" crossorigin="', f);
      code(chunk('/src/game.ts')?.fileName, 'game'); code(chunk('rapier3d-deterministic-compat')?.fileName, 'physics'); hint(asset(/rapier.*\.wasm$/), data, 'physics');
      for (const m of ['rocket', 'orbit', 'space', 'city']) hint(`assets/models/${m}.glb`, data, m);
      const map = (dir: string, name: string) => files.find((f) => f.type === 'asset' && f.originalFileNames.some((n) => n.endsWith(`render/${dir}/assets/${name}.webp`)))?.fileName;
      for (const m of ['land', 'clouds', 'lights', 'moondisc', 'metro', 'streets']) hint(map('space', m), data, m); for (const m of ['cirrus', 'cloudtile', 'cloudA', 'cloudB']) hint(map('space', m), late, m);
      const styles: string[] = []; html = html.replace(/\s*<link rel="stylesheet"[^>]*>/g, (l) => { styles.push(l.trim()); return ''; });
      return html.replace('</head>', `${out.join('\n')}\n</head>`).replace('</body>', `${styles.join('\n')}\n</body>`);
    },
  },
});

// Relative base: works at https://<user>.github.io/<repo>/ and at a custom domain unchanged.
export default defineConfig({
  base: './',
  plugins: [sharedWasm(), headStart()],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 2048 },
  worker: { format: 'es', plugins: () => [sharedWasm()] },
  server: { hmr: false, watch: { ignored: ['**/tools/**', '**/shots/**'] } },
});
