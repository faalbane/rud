/**
 * What a crash is like, in numbers: how long nothing new happens, what the money comes from, whether the wreck stays where the action is, how much of the traffic gets it, what a tick costs.
 * npx tsx scripts/measure.ts [place] [name filter] [--bot idle|hunter|beginner|collector] [--ledger] [--trace]
 */
import { INPUT_EVERY } from '../src/config.ts';
import type { InputFrame, PickupDef, SimEvent } from '../src/types.ts';
import { laneX } from '../src/sim/city.ts';
import { dive, type Dive } from '../src/sim/dive.ts';
import { layoutOf } from '../src/sim/places/index.ts';
import { Rng } from '../src/sim/rng.ts';
import { initPhysics, type RudSim } from '../src/sim/sim.ts';

export type Hand = (s: RudSim) => InputFrame;
const none = (): InputFrame => ({ sx: 0, sy: 0, burn: false, boom: false }), full = (v: number) => Math.max(-7, Math.min(7, Math.round(v * 7)));
/** Nobody at the controls. */
export const idle: Hand = none;
/** Ploughs through whatever stands and drives closest together until the crashbreaker is ready, takes it to the most expensive thing nearby and uses it there. */
export const hunter: Hand = (s) => {
  const o = none(), p = s.rocket.pos, { hx, hz } = s.wreck; if (!s.rocket.live) return o; let best = 0, bx = 0, bz = 0; const w = waiting.get(s) ?? { since: -1, at: -1, x: 0, z: 0 }; waiting.set(s, w);
  if (!s.boomReady) {
    w.since = -1; if (s.step > w.at) { // look around twice a second
      w.at = s.step + 30; const cars: number[] = []; for (const v of s.layout.vehicles) { if (s.vehicleWrecked[v.id]) continue; const b = s.phys.car[v.id], a = b || !v.mode ? 0 : laneX(v, s.time), x = b ? b.pos[0] : v.mode && v.axis === 0 ? a : v.x, z = b ? b.pos[2] : v.mode && v.axis === 2 ? a : v.z; if (Math.hypot(x - p[0], z - p[2]) < 95 && (b ? b.pos[1] : v.y) < 7) cars.push(x, z); }
      for (let i = 0; i < cars.length; i += 2) { const dx = cars[i] - p[0], dz = cars[i + 1] - p[2], d = Math.hypot(dx, dz); let n = 0; for (let k = 0; k < cars.length; k += 2) if (Math.abs(cars[k] - cars[i]) < 13 && Math.abs(cars[k + 1] - cars[i + 1]) < 13) n++; const v = n / (18 + d); if (v > best) { best = v; w.x = cars[i]; w.z = cars[i + 1]; } }
      if (!best) w.x = w.z = 1e9;
    }
    const dx = w.x - p[0], dz = w.z - p[2], d = Math.hypot(dx, dz); if (d < 1e6) { if (d > 2) { bx = dx / d; bz = dz / d; o.sx = full(-hz * bx + hx * bz); o.sy = full(hx * bx + hz * bz); } if (d < 6) w.at = -1; return o; }
  }
  if (w.since < 0) w.since = s.crashSeconds; let near = 1e9;
  for (const S of s.layout.structures) { const dx = S.x - p[0], dz = S.z - p[2], d = Math.hypot(dx, dz); if (d > 170 || d < 8) continue; const v = s.destruct.count[S.id] * S.cellValue / (50 + d); if (v > best) { best = v; bx = dx / d; bz = dz / d; near = d - s.st.info[S.id].R; } }
  if (best) { o.sx = full(-hz * bx + hx * bz); o.sy = full(hx * bx + hz * bz); } o.boom = s.boomReady && (near < 16 || s.crashSeconds > w.since + 1.2) && s.sinceImpact % 6 < 3; return o;
};
/** Knows where the multipliers hang: goes there first, round the one nobody wants, and hunts on from there. */
export const collector: Hand = (s) => {
  const p = s.rocket.pos, { hx, hz } = s.wreck; let q: PickupDef | null = null, best = 1e9;
  for (const k of s.layout.pickups) { if (k.stage !== 'crash' || s.pickupTaken[k.id] || k.type === 'heartbreaker' || k.type === 'cash') continue; const d = Math.hypot(k.x - p[0], k.z - p[2]) * (k.type === 'x4' ? 0.6 : 1); if (d < best && d < 230 && (k.type !== 'x2' || s.multiplier < 2)) { best = d; q = k; } }
  if (!q) return hunter(s); const o = none(), v = s.rocket.vel, x = q.x - p[0] - v[0] * 0.25, z = q.z - p[2] - v[2] * 0.25, d = Math.hypot(x, z) + 1e-6; o.sx = full((-hz * x + hx * z) / d); o.sy = full((hx * x + hz * z) / d); o.boom = s.boomReady && s.sinceImpact % 6 < 3; return o;
};
const waiting = new WeakMap<RudSim, { since: number; at: number; x: number; z: number }>();
/** Presses something, holds it for a second or two, lets go, presses something else. */
export const beginner = (seed: number): Hand => {
  const r = new Rng(seed); let until = 0, x = 0, y = 0;
  return (s) => { if (s.crashSeconds > until) { until = s.crashSeconds + r.range(0.6, 2.2); const k = r.int(0, 5); x = k === 0 ? 7 : k === 1 ? -7 : 0; y = k === 2 || k === 3 ? 7 : k === 4 ? -7 : 0; } return { sx: x, sy: y, burn: false, boom: s.boomReady && s.step % 40 < 3 }; };
};

export interface Report {
  name: string; total: number; medal: number; damage: number; /** Player's seconds from the hit to the invoice. */ seconds: number; /** Longest wait for something new in the first ten seconds, and when it began. */ gap: number; gapAt: number; /** New things per second in the first ten. */ news: number;
  /** Millions, by where they came from. */ money: Record<string, number>; /** Metres from the hit: at the end, and at most. */ rest: number; far: number; /** Of the vehicles within 100 m of the hit: how many there were, how many are wrecks now. */ near: number; share: number;
  /** What wrecked the vehicles, in per cent. */ fates: Record<string, number>; /** When 10, 15, 20, 25, 30, 40 vehicles and buildings had been hit. */ count: number[];
  vehicles: number; buildings: number; down: number; booms: number[]; /** Milliseconds per tick. */ tick: number; worst: number; bodies: number; chain: number;
}
/** Milliseconds of processor time: the machine may be busy with other things. */
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const HEAVY = ['bus', 'semi', 'tanker', 'mixer', 'garbage', 'schoolbus', 'boxtruck'];
/** Something the player would call "and then". */
function news(e: SimEvent, s: RudSim, seen: Set<string>): string | null {
  const once = (k: string) => (seen.has(k) ? null : (seen.add(k), k));
  if (e.t === 'explosion') return e.radius >= 11 && e.kind !== 'fuel' ? e.kind : null;
  if (e.t === 'cluster') return e.cells >= 30 ? once('c' + e.s) : null; if (e.t === 'clusterHit') return e.crushed >= 3 ? once('h' + e.id) : null;
  if (e.t === 'boom' || e.t === 'boomReady' || e.t === 'medal' || e.t === 'wave' || e.t === 'ignite' || e.t === 'pickup' || e.t === 'spill' || e.t === 'slam') return e.t;
  if (e.t === 'damage') return e.first && e.key[0] === 's' ? once(e.key) : null;
  return e.t === 'vehicle' && e.first && HEAVY.includes(s.layout.vehicles[e.id].type) ? once('v' + e.id) : null;
}
export function watch(s: RudSim, hand: Hand, name = '', trace = false): Report {
  const x0 = s.wreck.ox, z0 = s.wreck.oz, near: number[] = [];
  for (const v of s.layout.vehicles) { const a = v.mode ? laneX(v, s.time) : 0, dx = (v.mode && v.axis === 0 ? a : v.x) - x0, dz = (v.mode && v.axis === 2 ? a : v.z) - z0; if (dx * dx + dz * dz < 1e4) near.push(v.id); }
  let counted = 0; const count: number[] = [], STEPS = [10, 15, 20, 25, 30, 40], seen = new Set<string>(), booms: number[] = [], at: number[] = [0], log: string[] = []; let o = none(), far = 0, spent = 0, worst = 0, n = 0, bodies = 0;
  while (s.settledStep < 0 && s.phase !== 'doom' && n++ < 6000) {
    if (s.step % INPUT_EVERY === 0) o = hand(s); const t = cpu(); s.tick(o); const ms = cpu() - t; spent += ms; if (ms > worst) worst = ms; bodies = Math.max(bodies, s.phys.activeCount);
    const p = s.rocket.pos, d = Math.hypot(p[0] - x0, p[2] - z0), heard: string[] = []; far = Math.max(far, d);
    for (const e of s.drain()) { if (e.t === 'boom') booms.push(+s.crashSeconds.toFixed(1)); const k = news(e, s, seen); if (k) { heard.push(k); if (s.crashSeconds > at[at.length - 1] + 0.12) at.push(s.crashSeconds); } }
    if (s.stats.vehicles > counted + 1) { counted = s.stats.vehicles; heard.push('cars'); if (s.crashSeconds > at[at.length - 1] + 0.12) at.push(s.crashSeconds); }
    while (count.length < 6 && s.stats.vehicles + s.stats.structures >= STEPS[count.length]) count.push(+s.crashSeconds.toFixed(1));
    if (trace && (heard.length || n % 30 === 0)) log.push([s.crashSeconds.toFixed(2) + ' s', 'x' + s.timeScale.toFixed(2), (s.total / 1e6).toFixed(0) + ' M', 'v' + s.stats.vehicles, 'd' + d.toFixed(0), 'y' + p[1].toFixed(0), s.rocket.speed.toFixed(0) + ' m/s', 'boom ' + s.boomIn, 'act ' + s.phys.activeCount, ...heard].join('  '));
  }
  if (trace) console.log(log.join('\n')); const early = at.filter((t) => t <= 10), ends = [...early, 10]; let gap = 0, gapAt = 0; for (let k = 1; k < ends.length; k++) if (ends[k] - ends[k - 1] > gap) { gap = ends[k] - ends[k - 1]; gapAt = ends[k - 1]; }
  const all = Object.values(s.phys.fates).reduce((a, b) => a + b, 0) || 1, fates = Object.fromEntries(Object.entries(s.phys.fates).map(([k, v]) => [k, Math.round(v / all * 100)]));
  const money: Record<string, number> = {}; for (const i of s.ledger.values()) { const k = i.kind === 'bonus' ? i.key.slice(2) : i.kind; money[k] = (money[k] ?? 0) + i.value / 1e6; } for (const k in money) money[k] = +money[k].toFixed(1);
  const p = s.rocket.pos; let w = 0; for (const v of near) w += s.vehicleWrecked[v];
  return { name, total: s.total, medal: s.medal, damage: s.damage, seconds: s.crashSeconds, gap, gapAt, fates, count, news: early.length / 10, money, rest: Math.hypot(p[0] - x0, p[2] - z0), far, near: near.length, share: near.length ? w / near.length : 0, vehicles: s.stats.vehicles, buildings: s.stats.structures, down: s.stats.collapsed, booms, tick: spent / n, worst, bodies, chain: s.stats.biggestChain };
}
/** The obvious target from three sides, everything with a sign on it, and two runs along a street. */
export function dives(place: number): (Dive & { name: string })[] {
  const L = layoutOf(place), out: (Dive & { name: string })[] = [];
  for (const [yaw, n] of [[0, 'S'], [1.2, 'E'], [-2, 'NW']] as const) out.push({ name: 'centre from ' + n, place, at: [0, 30, 0], yaw, pitch: -0.65, speed: 620 });
  for (const z of L.zones.slice(1)) out.push({ name: z.name, place, at: [z.x, 12, z.z], yaw: 0.35, pitch: -0.6, speed: 560 });
  const G = L.grid, x = G.x0 + Math.round(-G.x0 / G.pitch) * G.pitch, z = G.z0 + Math.round(-G.z0 / G.pitch) * G.pitch;
  out.push({ name: 'avenue, low', place, at: [x + 2, 1, 60], yaw: 0.02, pitch: -0.1, speed: 420 }, { name: 'cross street', place, at: [40, 1, z + 2], yaw: 1.57, pitch: -0.16, speed: 260 });
  return out;
}
const cash = (v: number) => (v >= 1e9 ? (v / 1e9).toFixed(2) + ' B' : (v / 1e6).toFixed(0) + ' M').padStart(8), num = (v: number, w: number, d = 0) => v.toFixed(d).padStart(w);
export const TITLES = `    total md   sec  gap  at  news  rest  far near wreck  veh bld dwn booms              ms   max  act`;
export const line = (r: Report, before: string, tail: string) => [r.name.slice(0, 22).padEnd(22) + before, cash(r.total), ' ' + +(+r.medal).toFixed(1), num(r.seconds, 5, 1), num(r.gap, 4, 1) + '@' + num(r.gapAt, 3, 1), num(r.news, 4, 1), num(r.rest, 5), num(r.far, 4), num(r.near, 4), num(r.share * 100, 4) + '%', num(r.vehicles, 4), num(r.buildings, 3), num(r.down, 3), r.booms.join(' ').padEnd(15), num(r.tick, 5, 2), num(r.worst, 5, 1), num(r.bodies, 4), tail].join(' ');

if (process.argv[1]?.includes('measure')) {
  const args = process.argv.slice(2), opt = (n: string) => { const k = args.indexOf(n); return k < 0 ? null : args.splice(k, 2)[1]; }, bot = opt('--bot') ?? 'hunter', trace = args.includes('--trace'), counts = args.includes('--count'), ledger = args.includes('--ledger'), rest = args.filter((a) => !a.startsWith('--')), place = +(rest[0] ?? 1), want = rest[1]?.toLowerCase();
  await initPhysics(); { const s = dive({ place, at: [0, 30, 0] }); for (let k = 0; k < 200; k++) s.tick(none()); s.free(); }
  console.log(`place ${place}, ${bot}\n${'dive'.padEnd(22)}${TITLES} money (M)`);
  const all: Report[] = [];
  for (const d of dives(place)) {
    if (want && !d.name.toLowerCase().includes(want)) continue; let s: RudSim; try { s = dive(d); } catch { console.log(d.name, 'hits nothing'); continue; }
    const r = watch(s, bot === 'idle' ? idle : bot === 'beginner' ? beginner(d.name.length) : bot === 'collector' ? collector : hunter, d.name, trace); all.push(r);
    console.log(line(r, '', Object.entries(r.money).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ' ' + v).join(', ')));
    if (counts) console.log('   10 15 20 25 30 40 at', r.count.join(' '), 's; wrecked by', Object.entries(r.fates).filter(([, v]) => v).map(([k, v]) => `${k} ${v} %`).join(', '));
    if (ledger) for (const i of [...s.ledger.values()].sort((a, b) => b.value - a.value).slice(0, 25)) console.log('    ', cash(i.value), i.label); s.free();
  }
  if (all.length > 1) { const avg = { ...all[0], name: 'average', booms: [] as number[] }; for (const k of Object.keys(avg) as (keyof Report)[]) if (typeof avg[k] === 'number') (avg as unknown as Record<string, number>)[k] = all.reduce((a, r) => a + (r[k] as number), 0) / all.length; console.log(line(avg, '', '')); }
}
