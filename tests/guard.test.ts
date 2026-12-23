/** What must stay true of the repository itself, whoever changes it: no third parties, no secrets, no private addresses, workflows that cannot be talked into anything, and one season everywhere. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { GAME } from '../src/config.ts';
import { DOOM_BASE, MAX_DOLLARS } from '../src/sim/score.ts';

const root = resolve(import.meta.dirname, '..'), read = (f: string) => readFileSync(join(root, f), 'utf8');
/** Every text file that git knows, or will know. */
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && !/\.(webp|glb|bin|woff2|wasm|png|jpe?g|mp3|m4a|opus|dat|br|gz|ico|heic|xz|npz)$/i.test(f)).filter((f) => { try { return statSync(join(root, f)).size < 3e6; } catch { return false; } });
const lines = (f: string, bad: RegExp) => read(f).split('\n').flatMap((l, i) => { const m = l.match(bad); return m ? [`${f}:${i + 1} ${m[0].slice(0, 60)}`] : []; });

test('the page talks to us, to our list on GitHub and to our database, and links to three more', () => {
  const ours = new Set(['www.w3.org', `${GAME.GITHUB_USER}.github.io`, 'raw.githubusercontent.com', new URL(GAME.DB_URL).host, /* links that somebody has to click */ 'github.com', 'x.com', 'buymeacoffee.com', /* made up, for tests */ '127.0.0.1', 'localhost', 'x']);
  for (const f of files.filter((f) => /^(src|public)\/|^index\.html$/.test(f))) for (const [, host] of read(f).matchAll(/\b(?:https?|wss?):\/\/([A-Za-z0-9.-]+)/g)) assert.ok(ours.has(host), `${f} mentions ${host}`);
});
test('no secrets, and nobody\'s address', () => {
  const secret = /AIza[0-9A-Za-z_-]{30}|gh[pousr]_[A-Za-z0-9]{30}|github_pat_[A-Za-z0-9_]{30}|-----BEGIN [A-Z ]*PRIVATE KEY|xox[abp]-[0-9A-Za-z-]{10}|AKIA[0-9A-Z]{16}|"private_key"/, mail = /[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com|anthropic\.com)(?:gmail|googlemail|outlook|hotmail|live|icloud|me|mac|yahoo|proton|protonmail|gmx|web|aol|fastmail|hey|qq|163)\.[a-z]{2,4}\b/i;
  for (const f of files.filter((f) => f !== 'tests/guard.test.ts' && f !== 'package-lock.json')) { assert.deepEqual(lines(f, secret), []); assert.deepEqual(lines(f, mail), []); }
});
test('workflows: no input is pasted into a script, and only two of them may write', () => {
  const flows = files.filter((f) => /^\.github\/workflows\/.*\.ya?ml$/.test(f)); assert.ok(flows.length > 3); for (const f of flows) {
    const text = read(f), rows = text.split('\n'); assert.match(text, /^permissions:/m, `${f} says what it may do`); if (!/\/(board|deploy)\.yml$/.test(f)) assert.ok(!/: write/.test(text), `${f} does not write`); assert.ok(!/write-all|pull_request_target/.test(text), f); if (/\/board\.yml$/.test(f)) assert.ok(!/actions: write/.test(text), 'the referee does not start himself');
    let deep = -1; rows.forEach((l, i) => { const at = l.search(/\S/); if (deep >= 0 && at >= 0 && at <= deep) deep = -1; const run = /^(\s*(?:- )?)run: *[^{\s]/.exec(l); if (run) deep = run[1].length; if (deep >= 0) assert.ok(!/\$\{\{\s*(inputs|github\.event|github\.head_ref|github\.ref_name)/.test(l), `${f}:${i + 1} would run whatever somebody types`); });
  }
});
test('one season everywhere, also where it is written by hand', () => {
  const page = read('index.html'), v = GAME.SIM_VERSION; for (const m of page.matchAll(/get\('([a-z.]+)\.v(\d+)'\)/g)) assert.equal(+m[2], v, `index.html reads ${m[0]}`); assert.ok(page.includes(`get('places.v${v}')`) && page.includes(`get('seen.top.v${v}')`), 'the opening screen shows what this season has');
  assert.ok(JSON.parse(read('tests/fixtures/runs.json')).runs.length >= 30); const rules = JSON.parse(read('database.rules.json')).rules.runs.$season; assert.ok(rules['.indexOn'].includes('s') && rules['.indexOn'].includes('t')); assert.match(rules.$id['.write'], /!data\.exists\(\)/); const most = +/< (\d+)/.exec(rules.$id.s['.validate'])![1]; assert.ok(most >= DOOM_BASE && MAX_DOLLARS < DOOM_BASE / 2, 'the database takes every score there is');
});

test('no comment swallows the code behind it', () => { // long lines: a // in the middle of one takes everything after it along, and the compiler does not mind. That has cost us the windscreens, the vapour cone and the touch controls after a crash
  const code = /;\s*(if|for|while) ?\(|;\s*(const|let|return)\b.*;|\w\.\w+(\.\w+)? = [^=;]+;|\}\s*else\b|=>/, bad: string[] = [];
  for (const f of files.filter((x) => /^(src|scripts|tools|tests)\/.*\.(ts|mjs|mts)$|^vite\.config\.ts$/.test(x) && !/guard\.test/.test(x))) for (const [i, l] of read(f).split('\n').entries()) {
    for (const m of l.matchAll(/(?<![:'"`\\/])\/\/(?!\/)/g)) { const before = l.slice(0, m.index); if (!before.trim()) break; if (!["'", '"', '`'].every((q) => before.split(q).length % 2)) continue; const said = l.slice(m.index + 2); if (code.test(said)) bad.push(`${f}:${i + 1}: //${said.slice(0, 160)}`); break; }
  }
  assert.deepEqual(bad, []);
});
test('half-size files are only asked for where there are any', () => { // tools/webp/half.py makes them, next to pictures in public/assets. A picture that is imported gets another name in the build and has none: on phones the Earth over the Moon and the last globe would have stayed black
  const all = new Set(files.length ? execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'public/assets'], { cwd: root, encoding: 'utf8' }).split('\n') : []), twins = [...all].filter((f) => /-s\.webp$/.test(f)); assert.ok(twins.length > 50);
  for (const f of twins) assert.ok(all.has(f.replace('-s.webp', '.webp')) || /\/ship\//.test(f), `${f} has lost its elder`);
  const asks = files.filter((f) => /^src\/.*\.ts$/.test(f) && /\btwin\b\s*[:}]/.test(read(f)) && !/boot\/webp\/load\.ts$/.test(f)); assert.ok(asks.length >= 2); for (const f of asks) { const text = read(f); assert.ok(!/\.webp\?url/.test(text), `${f} imports pictures: those have no half-size file`); for (const [, name] of text.matchAll(/([a-z]\w*)\.webp['"`](?:(?!\.webp)[^;\n]){0,60}(?:twin|tier === 'low')/g)) assert.ok(twins.some((t) => t.endsWith(`/${name}-s.webp`)), `${f}: no ${name}-s.webp`); }
});
