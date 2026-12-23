/**
 * What became of every picture, for "Copy performance report" in the settings: how long each took, in which part of a run, and what the page was doing when one came late.
 * Counts in fixed arrays, written while the game runs and read only when somebody asks. They stay on this page: nothing is sent, and no name, place or address is in them.
 */
import { LATE } from './pacer.ts';

/** What the page does for a picture, in the order in which it does it. */
export const COST = { sim: 0, scene: 1, draw: 2, hud: 3, sound: 4, work: 5 } as const;
const NAMES = ['physics', 'scene', 'drawing', 'display', 'sound', 'building'], N = NAMES.length, BINS = 500, WORST = 10, RUNS = 12;
/** Parts of a run, as the report calls them. */
const PARTS = [['orbit', 'orbit'], ['entry', 'fall'], ['approach', 'dive'], ['crash', 'crash'], ['tour', 'tour'], ['invoice', 'bill'], ['home', 'menu']] as const;

interface Part { name: string; ms: Uint32Array; own: Uint32Array; n: number; late: number; most: number }
interface Late { ms: number; own: number; part: string; run: number; at: number; hit: number; did: string; cost: Float32Array }
interface Run { n: number; sum: number; late: number }
const quantile = (bins: Uint32Array, n: number, q: number): number => { let k = Math.floor(q * (n - 1)); for (let i = 0; i < BINS; i++) if ((k -= bins[i]) < 0) return i; return BINS - 1; };

export class Pulse {
  /** ms of the picture that is being made, by COST. */
  readonly cost = new Float64Array(N);
  private readonly parts = new Map<string, Part>(PARTS.map(([key, name]) => [key, { name, ms: new Uint32Array(BINS), own: new Uint32Array(BINS), n: 0, late: 0, most: 0 }]));
  private readonly worst: Late[] = Array.from({ length: WORST }, () => ({ ms: 0, own: 0, part: '', run: 0, at: 0, hit: -1, did: '', cost: new Float32Array(N) }));
  private readonly crashes: Run[] = Array.from({ length: RUNS }, () => ({ n: 0, sum: 0, late: 0 })); private run = 0; private began = 0; private played = 0;

  /** A run begins. */
  begin(): void { this.run++; this.began = this.played; const r = this.crashes[this.run % RUNS]; r.n = r.sum = r.late = 0; }
  /** The picture that was made in this part of a run has been on screen for `ms`, where `goal` would have been right; `own` of them were ours, `cost` says for what. hit: seconds since the impact, or below zero. did: what was built behind it. */
  note(key: string, ms: number, goal: number, own: number, hit: number, did: string): void {
    const p = this.parts.get(key); if (!p || ms <= 0 || ms > 5000) return; const late = ms > goal * LATE; p.ms[Math.min(BINS - 1, Math.round(ms))]++; p.own[Math.min(BINS - 1, Math.round(own))]++; p.n++; if (ms > p.most) p.most = ms; if (late) p.late++;
    if (key === 'home') return; this.played += ms; if (key === 'crash') { const r = this.crashes[this.run % RUNS]; r.n++; r.sum += ms; if (late) r.late++; }
    if (!late) return; let w = this.worst[0]; for (const x of this.worst) if (x.ms < w.ms) w = x; if (ms <= w.ms) return; w.ms = ms; w.own = own; w.part = p.name; w.run = this.run; w.at = (this.played - this.began) / 1000; w.hit = hit; w.did = did; w.cost.set(this.cost);
  }

  /** The report. facts: lines about browser, screen and card. */
  text(facts: readonly string[]): string {
    const f = (v: number, w = 5): string => String(Math.round(v)).padStart(w), out = ['R.U.D. PERFORMANCE REPORT', 'Browser, screen and picture times, counted on this page. Nothing personal is in it and nothing was sent.', '', ...facts, '', 'part    pictures  median    p95  worst   late  own median  own p95   (ms)'];
    for (const p of this.parts.values()) if (p.n) out.push(`${p.name.padEnd(8)}${f(p.n, 8)}${f(quantile(p.ms, p.n, 0.5), 8)}${f(quantile(p.ms, p.n, 0.95), 7)}${f(p.most, 7)}${f((100 * p.late) / p.n, 6)}%${f(quantile(p.own, p.n, 0.5), 12)}${f(quantile(p.own, p.n, 0.95), 9)}`);
    const runs = []; for (let i = Math.max(1, this.run - RUNS + 1); i <= this.run; i++) { const r = this.crashes[i % RUNS]; if (r.n) runs.push(`${i}: ${Math.round(r.sum / r.n)} ms, ${Math.round((100 * r.late) / r.n)}% late`); } if (runs.length) out.push('', `crash by run: ${runs.join(' | ')}`);
    const bad = this.worst.filter((w) => w.ms > 0).sort((a, b) => b.ms - a.ms); if (bad.length) out.push('', 'the worst pictures:');
    for (const w of bad) { const parts = [...w.cost].map((v, i) => [NAMES[i], v] as const).filter(([, v]) => v >= 3 && v > w.ms * 0.04).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v)}${k === 'building' && w.did ? ` (${w.did})` : ''}`), rest = w.ms - w.own; if (rest > w.ms * 0.3) parts.push(`browser and card ${Math.round(rest)}`); out.push(`${f(w.ms, 4)} ms  ${w.part}, run ${w.run}, ${w.hit >= 0 ? `${w.hit.toFixed(1)} s after the hit` : `at ${w.at.toFixed(1)} s`}: ${parts.join(', ')}`); }
    return out.join('\n');
  }
}
