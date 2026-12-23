/** All recorded runs in this browser: the first way in the page itself, the others in workers, as the leaderboard does it. ?ways=plain,hz30 picks some, ?only=moon picks runs. The answer is in window.__same. */
import { GAME } from '../../src/config.ts';
import { initPhysics } from '../../src/sim/sim.ts';
import tape from '../../tests/fixtures/runs.json';
import { fly, WAYS, type Report, type Tape } from './ways.ts';

interface Same { of: number; reports: Report[]; done: boolean; agent: string; error: string }
declare global { interface Window { __same?: Same } }
const q = new URLSearchParams(location.search), all = tape as Tape, runs = q.get('only') ? { ...all, runs: all.runs.filter((r) => r.name.includes(q.get('only')!)) } : all, ways = q.get('ways')?.split(',') ?? Object.keys(WAYS);
const S: Same = (window.__same = { of: ways.length * runs.runs.length, reports: [], done: false, agent: navigator.userAgent, error: all.v === GAME.SIM_VERSION ? '' : `recorded with version ${all.v}` }), out = document.querySelector('pre')!;
const show = () => { const bad = S.reports.filter((r) => r.bad); out.textContent = `${S.reports.length} of ${S.of}, ${bad.length} different\n${S.error}\n${bad.map((r) => `${r.way.padEnd(8)} ${r.name.padEnd(24)} ${r.bad}`).join('\n')}`; }, take = (r: Report) => { S.reports.push(r); show(); };
const rest = () => new Promise((ok) => setTimeout(ok));

async function here(way: string): Promise<void> { for (const r of fly(way, runs)) { take(r); await rest(); } }
const away = (way: string) => new Promise<void>((ok, no) => {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); w.onerror = (e) => { w.terminate(); no(new Error(e.message || 'the worker did not start')); };
  w.onmessage = (e: MessageEvent<Report | null>) => { if (e.data) take(e.data); else { w.terminate(); ok(); } }; w.postMessage({ way, tape: runs });
});
try {
  await initPhysics(); const [first, ...others] = ways, hands = Math.max(1, Math.min(others.length, (navigator.hardwareConcurrency || 2) - 1));
  await Promise.all([here(first), ...Array.from({ length: hands }, async () => { for (let w = others.shift(); w; w = others.shift()) await away(w); })]);
} catch (e) { S.error ||= e instanceof Error ? e.message : String(e); }
S.done = true; show();
