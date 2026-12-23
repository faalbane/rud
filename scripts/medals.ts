/**
 * What the places are worth to somebody who plays them, and the three goals that follow from it.
 *   npx tsx scripts/medals.ts [place ...] [--quick] [--write]
 * Flies at the obvious target and at everything with a sign on it, straight in and from either side, with a player who knows where the money is (hunter in measure.ts). A good run = what the better quarter of those bring.
 * Bronze, silver, gold = 16, 55 and 100 % of it, rounded to something one can say aloud. --write puts them into the place. Also: which chains went off, and whether one place would own the board.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dive } from '../src/sim/dive.ts';
import { layoutOf, NOWHERES, placeOf, PLACES } from '../src/sim/places/index.ts';
import { initPhysics, type RudSim } from '../src/sim/sim.ts';
import { hunter, idle, watch, type Hand, type Report } from './measure.ts';

const args = process.argv.slice(2), quick = args.includes('--quick'), write = args.includes('--write'), list = args.filter((a) => !a.startsWith('--')).map(Number), RAD = Math.PI / 180;
/** 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 and their tens. */
export const round = (v: number): number => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].reduce((a, b) => (Math.abs(Math.log(b * p / v)) < Math.abs(Math.log(a * p / v)) ? b : a)) * p; };
const cash = (v: number) => (v >= 1e9 ? (v / 1e9).toFixed(2) + ' B' : (v / 1e6).toFixed(1) + ' M').padStart(9), at = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0;

export interface Try { sign: string; from: number; total: number; share: number; chain: number; booms: number; mult: number; lost: string[] }
/** One crash at (x, z), coming in `turn` degrees off the straight dive. */
function one(n: number, sign: string, x: number, y: number, z: number, turn: number, hand: Hand, pitch = -0.62): Try | null {
  const L = layoutOf(n), f = L.pickups[0], yaw = Math.atan2(f.x, f.z) + turn * RAD; let s: RudSim; try { s = dive({ place: n, at: [x, y, z], yaw, pitch, speed: 620 }); } catch { return null; }
  let r: Report; try { r = watch(s, hand); } catch (e) { console.log(`  ${sign} ${turn}: BROKE at step ${s.step}, ${e}`); return null; } const lost = [...s.ledger.values()].filter((i) => i.key[0] === 's' && i.value > r.total * 0.02).sort((a, b) => b.value - a.value).map((i) => i.label).slice(0, 5), mult = s.multiplier; s.free();
  return { sign, from: turn, total: r.total, share: r.share, chain: r.chain, booms: r.booms.length, mult, lost };
}
export function study(n: number, say = false): { good: number; best: number; median: number; idle: number; tries: Try[] } {
  const L = layoutOf(n), tries: Try[] = [], turns = quick ? [0] : [0, 28, -28], off: number[] = [];
  const high = (x: number, z: number) => Math.max(0, ...L.roads.filter((r) => { const [a, q] = r.axis === 0 ? [x, z] : [z, x]; return a > r.lo && a < r.hi && Math.abs(q - r.line) < r.width / 2 + 4; }).map((r) => r.y)); // a bridge is hit on its deck
  for (const [i, z] of L.zones.entries()) for (const t of turns) { const r = one(n, z.name, z.x, high(z.x, z.z) + (i ? 10 : 30), z.z, t, hunter); if (r) { tries.push(r); if (say) console.log(`  ${z.name.slice(0, 26).padEnd(26)} ${String(t).padStart(4)}  ${cash(r.total)}  x${r.mult}  chain ${String(r.chain).padStart(3)}  booms ${r.booms}  wrecked ${(r.share * 100).toFixed(0).padStart(3)} %  ${r.lost.join(', ')}`); } }
  for (const z of L.zones.slice(0, 3)) { const r = one(n, z.name, z.x, 12, z.z, 10, idle); if (r) off.push(r.total); }
  const all = tries.map((t) => t.total); return { good: at(all, 0.75), best: Math.max(...all), median: at(all, 0.5), idle: at(off, 0.5), tries };
}

if (process.argv[1]?.includes('medals')) {
  await initPhysics(); { const s = dive({ place: 1, at: [0, 30, 0] }); for (let k = 0; k < 200; k++) s.tick({ sx: 0, sy: 0, burn: false, boom: false }); s.free(); } const out: string[] = [];
  for (const p of [...PLACES, ...NOWHERES]) {
    if (list.length && !list.includes(p.n)) continue; console.log(`${p.n} ${p.name}`); const r = study(p.n, true), goals = [0.16, 0.55, 1].map((q) => round(r.good * q));
    const signs = new Map<string, number>(); for (const t of r.tries) signs.set(t.sign, Math.max(signs.get(t.sign) ?? 0, t.total)); const rank = [...signs].sort((a, b) => b[1] - a[1]);
    out.push(`${p.name.padEnd(12)} good ${cash(r.good)}  best ${cash(r.best)}  middle ${cash(r.median)}  hands off ${cash(r.idle)}  goals ${goals.map((g) => cash(g).trim()).join(' / ')}  (now ${p.medals.map((g) => cash(g).trim()).join(' / ')})  prices ${p.prices}  best at: ${rank.slice(0, 4).map(([a, b]) => `${a} ${cash(b).trim()}`).join(', ')}`); console.log('  ' + out[out.length - 1]);
    if (write) { const f = new URL(`../src/sim/places/${p.n >= 240 ? 'nowhere' : p.id}.ts`, import.meta.url), text = readFileSync(f, 'utf8'), old = p.n >= 240 ? null : /medals: \[[^\]]*\]/; if (old) writeFileSync(f, text.replace(old, `medals: [${goals.map((g) => `${g / 1e6}e6`).join(', ')}]`)); }
  }
  console.log('\n' + out.join('\n')); void placeOf;
}
