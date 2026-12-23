/**
 * What a step of the simulation costs in the first seconds of a crash, and which part of it. Every run of a crash does exactly the same work, step by step, so of several runs the fastest time of each step counts: that works on a busy machine, too.
 *   npx tsx tools/lab/steps.ts [--runs 6] [--steps 300] [--places 2,1,3,4,6,7] [--parts] [--json file]
 *   node --cpu-prof --cpu-prof-dir /tmp/prof --import tsx tools/lab/steps.ts --places 2    and look at it by function: --look /tmp/prof/<file>
 * The last number is a fingerprint of everything at the end: the same before and after a change = the season goes on.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { hunter } from '../../scripts/measure.ts';
import { dive } from '../../src/sim/dive.ts';
import { layoutOf } from '../../src/sim/places/index.ts';
import { initPhysics } from '../../src/sim/sim.ts';

const S = (d: string) => ({ type: 'string' as const, default: d });
const { values: o } = parseArgs({ options: { runs: S('6'), steps: S('300'), places: S('2,1,3,4,6,7'), parts: { type: 'boolean', default: false }, json: S(''), look: S('') } });
type Any = Record<string, unknown>;

/** A profile of V8: functions by themselves, and added up by file. */
function look(path: string): void {
  interface Node { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }
  const p = JSON.parse(readFileSync(path, 'utf8')) as { nodes: Node[]; samples: number[]; timeDeltas: number[] };
  const by = new Map(p.nodes.map((n) => [n.id, n])), fn = new Map<string, number>(), file = new Map<string, number>(); let all = 0;
  p.samples.forEach((id, i) => {
    const f = by.get(id)!.callFrame, d = p.timeDeltas[i] / 1000; if (f.functionName === '(idle)') return;
    const wasm = f.url.includes('wasm') || f.functionName.startsWith('wasm'), u = wasm ? 'wasm' : f.url.split('/').slice(-2).join('/') || f.functionName, k = `${u}:${f.lineNumber + 1} ${f.functionName}`;
    all += d; fn.set(k, (fn.get(k) ?? 0) + d); file.set(u, (file.get(u) ?? 0) + d);
  });
  const show = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${((100 * v) / all).toFixed(1).padStart(5)} %  ${k}`).join('\n');
  console.log(`${all.toFixed(0)} ms in all\n${show(file, 22)}\n\n${show(fn, 70)}`);
}

/** Has the time of one method written down under a name. */
function clock(owner: unknown, method: string, name: string, now: Map<string, number>): void {
  const O = owner as Any, g = O[method] as (...a: unknown[]) => unknown;
  O[method] = function timed(this: unknown, ...a: unknown[]) { const t = performance.now(), x = g.apply(this, a); now.set(name, (now.get(name) ?? 0) + performance.now() - t); return x; };
}

async function bench(): Promise<void> {
  await initPhysics(); const N = +o.steps, out: Any[] = [];
  for (const place of o.places.split(',').map(Number)) {
    layoutOf(place); const best = new Float64Array(N).fill(1e9), parts = new Map<string, Float64Array>(); let hash = 0, bodies = 0, total = 0;
    for (let r = 0; r < +o.runs; r++) {
      const s = dive({ place, at: [0, 30, 0], yaw: 0.6, pitch: -0.65, fuel: 0.5 }), now = new Map<string, number>();
      if (o.parts) {
        const q = s as unknown as Record<string, Any>, p = q.phys, w = p.world as Any;
        clock(p, 'step', 'physics, all', now); clock(w.physicsPipeline, 'step', 'the engine (wasm)', now); clock(p.traffic, 'step', 'traffic', now);
        for (const m of ['furniture', 'bump', 'read', 'wheels', 'crashed', 'mark', 'visit']) clock(p, m, m, now);
        clock(q.destruct, 'step', 'falling parts', now); clock(q.destruct, 'review', 'what still stands', now); clock(q.hazard, 'step', 'fire', now); clock(q.wreck, 'step', 'wreck', now); clock(q.wreck, 'follow', 'wreck follows', now);
        clock(q.debris, 'crash', 'debris', now); clock(q.ring, 'step', 'ring', now); clock(s, 'spreadBlasts', 'blasts', now);
      }
      for (let k = 0; k < N && s.settledStep < 0; k++) {
        const i = hunter(s); now.clear(); const t = performance.now(); s.tick(i); const d = performance.now() - t;
        if (d < best[k]) { best[k] = d; for (const [n, v] of now) { let a = parts.get(n); if (!a) parts.set(n, (a = new Float64Array(N))); a[k] = v; } }
        s.drain(); bodies = Math.max(bodies, s.phys.activeCount);
      }
      hash = s.hash() >>> 0; total = s.total; s.free();
    }
    const b = [...best.filter((v) => v < 1e9)], mean = b.reduce((x, y) => x + y, 0) / b.length, sorted = [...b].sort((x, y) => x - y), p95 = sorted[Math.floor(b.length * 0.95)], worst = sorted[b.length - 1];
    out.push({ place, steps: b.length, mean, p95, worst, moving: bodies, total, hash });
    console.log(`place ${place}: ${mean.toFixed(3)} ms a step, 95 % below ${p95.toFixed(2)}, worst ${worst.toFixed(2)}, up to ${bodies} bodies moving, $${(total / 1e6).toFixed(1)} M, ${hash.toString(16)}`);
    if (o.parts) console.log(`   ${[...parts].map(([k, a]) => [k, a.reduce((x, y) => x + y, 0) / b.length] as const).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(' | ')}`);
  }
  if (o.json) writeFileSync(o.json, JSON.stringify(out));
}

if (o.look) look(o.look); else await bench();
