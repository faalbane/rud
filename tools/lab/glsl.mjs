// Writes the finished sources of the game's materials the way three hands them to a Windows browser, for a compiler outside the browser (tools/lab/fxc).
//   node tools/lab/glsl.mjs <out folder> <folder with .vert/.frag of the running game> <what> [...]
//   what = name=file under src:factory[.part][+DEFINE...]@program    for example  plain=render/land/street.ts:streetMaterial+PLAIN@street
// The running game's sources lend everything that stands before our first line: it is three's and stays the same.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Windows', hardwareConcurrency: 8 }, configurable: true });
const [out, from, ...list] = process.argv.slice(2), vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } }); mkdirSync(out, { recursive: true });
const { encodeOutput } = await vite.ssrLoadModule('/src/render/light/encode.ts');
/** three's lines up to the name of the shader, our defines, three's lines up to our first one, ours. */
const build = (old, src, defs) => { const at = old.indexOf('\n', old.indexOf('#define SHADER_NAME')) + 1, rest = old.slice(at), first = src.split('\n').find((l) => l.trim().length > 12), end = rest.indexOf(first); if (end < 0) throw new Error(`not in the old source: ${first}`); const three = rest.slice(0, end).split('\n'), own = /^#define (?!DOUBLE_SIDED|OPAQUE|USE_|FLIP_|MAX_|RECIPROCAL|PI|NUM_|saturate)/; let i = 0; while (i < three.length && three[i].startsWith('#define ')) i++; return old.slice(0, at) + defs + [...three.slice(0, i).filter((l) => !own.test(l)), ...three.slice(i)].join('\n') + src; };
for (const what of list) {
  const [, name, file, factory, part, defines, program] = /^([^=]+)=([^:]+):(\w+)(?:\.(\w+))?((?:\+[\w=]+)*)@(.+)$/.exec(what), mod = await vite.ssrLoadModule(`/src/${file}`), made = mod[factory]({}), m = part ? made[part] : made; encodeOutput(m);
  const D = [...defines.split('+').filter(Boolean).map((d) => d.replace('=', ' ')), ...Object.entries(m.defines ?? {}).map(([k, v]) => `${k} ${v}`)].map((d) => `#define ${d}\n`).join('');
  for (const [ext, src] of [['vert', m.vertexShader], ['frag', m.fragmentShader]]) writeFileSync(`${out}/${name}.${ext}`, build(readFileSync(`${from}/${program}.${ext}`, 'utf8'), src, D)); console.log(name, m.vertexShader.length, m.fragmentShader.length);
}
await vite.close(); process.exit(0);
