/**
 * What the places are worth to somebody who plays them, and the three goals that follow from it.
 *   npx tsx scripts/medals.ts [place ...] [--quick] [--write]
 * Four players from measure.ts fly: the hunter at everything with a sign on it, straight in and from either side; at the obvious target also the collector, who gets the multipliers first, a beginner, and nobody at all.
 *   good     what the better quarter of the hunter's runs bring, nearly always without a multiplier
 *   skilled  what the collector usually gets
 * Gold lies half way between the two (and at least a third above what a beginner usually gets at the obvious target): it takes a good hit and a multiplier. Silver is 55 % of it, bronze 16 %: a first attempt nearly always gets that one. Rounded to something one can say aloud.
 * --write puts them into the place. The list says which chains went off, and the last lines whether one place would own the board.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dive } from '../src/sim/dive.ts';
import { layoutOf, NOWHERES, PLACES } from '../src/sim/places/index.ts';
import { initPhysics, type RudSim } from '../src/sim/sim.ts';
import { beginner, collector, type Hand, hunter, idle, type Report, watch } from './measure.ts';

const args = process.argv.slice(2), quick = args.includes('--quick'), write = args.includes('--write'), list = args.filter((a) => !a.startsWith('--')).map(Number), RAD = Math.PI / 180;
/** 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 and their tens. */
export const round = (v: number): number => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].reduce((a, b) => (Math.abs(Math.log(b * p / v)) < Math.abs(Math.log(a * p / v)) ? b : a)) * p; };
const cash = (v: number) => (v >= 1e9 ? (v / 1e9).toFixed(2) + ' B' : (v / 1e6).toFixed(1) + ' M').padStart(9), at = (a: readonly number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0;

interface Try { sign: string; total: number }
/** One crash at (x, y, z), coming in `turn` degrees off the straight dive. */
function one(n: number, sign: string, x: number, y: number, z: number, turn: number, who: string, hand: Hand): Try[] {
  const f = layoutOf(n).pickups[0]; let s: RudSim, r: Report; try { s = dive({ place: n, at: [x, y, z], yaw: Math.atan2(f.x, f.z) + turn * RAD, pitch: -0.64, speed: 620 }); } catch { return []; }
  try { r = watch(s, hand); } catch (e) { console.log(`  ${sign} ${turn}: BROKE at step ${s.step}, ${e}`); return []; }
  const mult = s.multiplier, lost = [...s.ledger.values()].filter((i) => i.key[0] === 's' && i.value > (r.total / mult) * 0.03).sort((a, b) => b.value - a.value).map((i) => i.label).slice(0, 4); s.free();
  console.log(`  ${who.padEnd(9)} ${sign.slice(0, 26).padEnd(26)} ${String(turn).padStart(4)}  ${cash(r.total)}  x${mult}  chain ${String(r.chain).padStart(3)}  booms ${r.booms.length}  vehicles ${String(r.vehicles).padStart(3)}  wrecked ${(r.share * 100).toFixed(0).padStart(3)} %  ${lost.join(', ')}`); return [{ sign, total: r.total }];
}
function study(n: number) {
  const L = layoutOf(n), T = L.zones[0], away = quick ? [0] : [0, 14, -14, 28, -28], aim = (who: string, hand: (i: number) => Hand) => away.flatMap((t, i) => one(n, T.name, T.x, 30, T.z, t, who, hand(i))).map((t) => t.total);
  const high = (x: number, z: number) => Math.max(0, ...L.roads.filter((r) => { const [a, q] = r.axis === 0 ? [x, z] : [z, x]; return a > r.lo && a < r.hi && Math.abs(q - r.line) < r.width / 2 + 4; }).map((r) => r.y)); // a bridge is hit on its deck
  const hunts = L.zones.flatMap((z, i) => (quick ? [0] : [0, 28, -28]).flatMap((t) => one(n, z.name, z.x, high(z.x, z.z) + (i ? 10 : 30), z.z, t, 'hunter', hunter)));
  return { hunts, signs: aim('collector', () => collector), first: aim('beginner', (i) => beginner(i + 1)), off: aim('nobody', () => idle) };
}

await initPhysics(); const out: string[] = [];
for (const p of [...PLACES, ...NOWHERES]) {
  if (list.length && !list.includes(p.n)) continue; console.log(`${p.n} ${p.name}`); const r = study(p.n), all = r.hunts.map((t) => t.total), good = at(all, 0.75), skilled = at(r.signs, 0.5), gold = Math.max(Math.sqrt(good * Math.max(good, skilled)), 1.3 * at(r.first, 0.5)), goals = [0.16, 0.55, 1].map((q) => round(gold * q));
  const signs = new Map<string, number>(); for (const t of r.hunts) signs.set(t.sign, Math.max(signs.get(t.sign) ?? 0, t.total)); const rank = [...signs].sort((a, b) => b[1] - a[1]), won = (runs: readonly number[]) => goals.map((g) => `${runs.filter((t) => t >= g).length}`).join('/');
  out.push(`${p.name.padEnd(12)} prices ${String(p.prices).padEnd(4)}  hunter ${cash(at(all, 0.5))} .. ${cash(good)} .. ${cash(Math.max(...all))}  collector ${cash(skilled)}  beginner ${cash(at(r.first, 0.5))}  nobody ${cash(at(r.off, 0.5))}  goals ${goals.map((g) => cash(g).trim()).join(' / ')}  (now ${p.medals.map((g) => cash(g).trim()).join(' / ')})`
    + `\n${' '.repeat(14)}medals: hunter ${won(all)} of ${all.length}, collector ${won(r.signs)} of ${r.signs.length}, beginner ${won(r.first)}, nobody ${won(r.off)}; best at ${rank.slice(0, 4).map(([a, b]) => `${a} ${cash(b).trim()}`).join(', ')}`); console.log(out[out.length - 1]);
  if (write && p.n < 240) { const f = new URL(`../src/sim/places/${p.id}.ts`, import.meta.url); writeFileSync(f, readFileSync(f, 'utf8').replace(/medals: \[[^\]]*\]/, `medals: [${goals.map((g) => `${g / 1e6}e6`).join(', ')}]`)); }
}
console.log('\n' + out.join('\n'));
