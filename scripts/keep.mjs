/**
 * Before a release is published: files of earlier ones stay on the server for two days. A page that was opened (or cached, GitHub allows ten minutes) before the update fetches the rest of
 * its code later, by the old names, and used to find nothing. Only files with a hash in their name, kept.json remembers since when nobody new asks for them.
 *   node scripts/keep.mjs dist
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dist = process.argv[2] ?? 'dist', DAYS = 2, now = Math.round(Date.now() / 1000), git = (...a) => execFileSync('git', a, { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
let old = []; try { git('fetch', '-q', '--depth=1', 'origin', 'gh-pages'); old = String(git('ls-tree', '-r', '--name-only', 'FETCH_HEAD', 'assets/')).split('\n'); } catch { console.log('keep: nothing published yet'); }
let since = {}; try { since = JSON.parse(String(git('show', 'FETCH_HEAD:kept.json'))); } catch { /* the first time */ }
const kept = {}; for (const f of old) {
  if (!/-[A-Za-z0-9_-]{8}\.\w+$/.test(f) || existsSync(join(dist, f))) continue; const t = since[f] ?? now; if (now - t > DAYS * 86400) continue;
  mkdirSync(dirname(join(dist, f)), { recursive: true }); writeFileSync(join(dist, f), git('show', `FETCH_HEAD:${f}`)); kept[f] = t;
}
writeFileSync(join(dist, 'kept.json'), JSON.stringify(kept)); console.log(`keep: ${Object.keys(kept).length} files of earlier releases stay`);
