/**
 * Can the planet be destroyed at all, and how fast? npx tsx scripts/solve.ts [silo|donut|moon ...] [--seconds 120] [--workers 3]
 * Parameterised autopilots plus hill climbing: every worker keeps mutating its best run until time is up; the fastest one is printed as a replay code. tests/flight.test.ts does a short version of this.
 * --skilled 50 [silo|donut|moon] [--dials "[...]"] plays people who know the trick, but have a keyboard and reflexes. (An ending nobody but a machine can reach would not be fair.)
 * --practise 600 [silo|donut|moon] lets such a person practise for so many seconds, until his own late fingers get there most often, and then counts how often he does in flights he has not practised.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GLOBE, LAUNCH, LUNAR, SIM_DT, STEER } from '../src/config.ts';
import type { DoomCause, InputFrame, Start, Vec3 } from '../src/types.ts';
import { clamp } from '../src/sim/dmath.ts';
import { angleOf, ballOf, bearingOf, toLevel, turnBack } from '../src/sim/globe.ts';
import { Helm } from '../src/sim/helm.ts';
import { lunarHeight } from '../src/sim/moon.ts';
import { satelliteAt } from '../src/sim/orbital.ts';
import { layoutOf, placeOf, spaceLayout } from '../src/sim/places/index.ts';
import { encodeReplay, makeReplay, runReplay } from '../src/sim/replay.ts';
import { Rng } from '../src/sim/rng.ts';
import { doomScore } from '../src/sim/score.ts';
import { createSim, initPhysics, type RudSim } from '../src/sim/sim.ts';
import { at, Pilot, ringShip, to, type Seen, type Wish } from './pilot.ts';
import { aim, lv, q7, toRing } from './playtest.ts';

const TOWN = 1, L = layoutOf(TOWN), space = spaceLayout(), M = space.lunar, core = M.targets[M.core], home = ballOf(placeOf(TOWN).lat, placeOf(TOWN).lon);
const silo = L.structures[L.roles.silo![0]], plant = L.structures.find((s) => s.style === 'dome')!, spies = space.satellites.filter((s) => s.type === 'spy');
type Hand = (s: RudSim) => InputFrame;
const idle = (): InputFrame => ({ sx: 0, sy: 0, burn: false, boom: false }), bits = (m: number) => { let n = 0; for (; m; m &= m - 1) n++; return n; }, ready = (s: RudSim) => s.boomReady && s.step % 6 < 3;

/** One tunable number: start value, how far a mutation may push it, and its limits. */
interface Dial { at: number; by: number; lo: number; hi: number }
const D = (at: number, by: number, lo = -1e9, hi = 1e9): Dial => ({ at, by, lo, hi });
export interface Quest { start: Start; dials: Dial[]; /** Longest run worth waiting for, steps. */ steps: number; bot(p: number[]): Hand; /** How close a run without a doom came; higher is better, always below zero. */ near(s: RudSim, best: number): number }

/** On the globe: nose on a point of ball space, as the crow flies. */
function towards(s: RudSim, at: Vec3, o: InputFrame): void {
  const g = s.globe!, h = Math.hypot(...at), up: Vec3 = [at[0] / h, at[1] / h, at[2] / h], H = GLOBE.R + s.rocket.pos[1], law = s.docked ? STEER.GLOBE_STACK : STEER.GLOBE, top = Helm.top(law, s.rocket.speed), far = angleOf(g.up, up) * H;
  o.sx = lv(bearingOf(g.up, g.ahead, up) * 5 / top); o.sy = lv((Math.atan2(h - H, far) - s.rocket.pitch) * 5 / (top * STEER.PITCH));
}
/** Shove the wreck towards a point, braking when it would overshoot. */
function shove(s: RudSim, x: number, z: number, o: InputFrame, lead: number): void {
  const w = s.wreck, r = s.rocket, ex = x - r.pos[0] - r.vel[0] * lead, ez = z - r.pos[2] - r.vel[2] * lead, l = Math.hypot(ex, ez) + 1, bx = ex / l, bz = ez / l;
  o.sx = q7(1.4 * (-w.hz * bx + w.hx * bz)); o.sy = q7(1.4 * (w.hx * bx + w.hz * bz));
}
const P: Vec3 = [0, 0, 0], wrapped = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
export const quests: Record<DoomCause, Quest> = {
  silo: {
    start: LAUNCH, steps: 2700,
    dials: [D(plant.x, 14), D(12.6, 10, 1, 60), D(plant.z - 4, 14), D(1250, 500, 0, 1600), D(0.4, 0.3, 0, 2.5), D(72, 70, 0, 500), D(36.7, 20, 5, 140), D(-5.4, 10), D(0, 10), D(-0.3, 1, -1, 1)],
    bot: (d) => (s) => {
      const o = idle(), r = s.rocket;
      if (s.phase === 'orbit') { const spy = spies.find((q) => !s.satelliteHit[q.id]); if (spy) { satelliteAt(spy, s.time + 0.1, P); towards(s, P, o); o.burn = true; } else { o.sx = lv(bearingOf(s.globe!.up, s.globe!.ahead, home) * 4 / Helm.top(STEER.GLOBE, r.speed)); o.burn = angleOf(s.globe!.up, home) > 0.3; } }
      else if (s.phase === 'approach') { aim(s, [d[0], d[1], d[2]], o); o.burn = r.pos[1] < d[3]; }
      else if (s.phase === 'crash') {
        const down = bits(s.failsafes), far = Math.hypot(r.pos[0] - silo.x, r.pos[2] - silo.z); if (down < 2 && d[9] > 0) shove(s, plant.x, plant.z, o, d[4]); else shove(s, silo.x + d[7], silo.z + d[8], o, d[4]);
        o.boom = ready(s) && (down >= 3 ? far < d[6] : s.sinceImpact > d[5]);
      }
      return o;
    },
    near: (s, best) => { const n = bits(s.failsafes), p = s.rocket.pos; return s.sinceImpact < 0 ? -9000 + bits(s.failsafes) * 1000 : Math.max(best, -1000 * Math.max(0, 3 - n) - Math.hypot(p[0] - silo.x, p[2] - silo.z)); },
  },
  donut: { // round the city to its far side, back along the line through donut and silo, and into the donut as fast as it goes: from there on one in twelve rolls all the way
    start: { drop: true, place: TOWN }, steps: 3600,
    dials: [D(-1000, 250, -1800, -300), D(520, 250, -300, 1500), D(520, 120, 250, 900), D(L.donut!.x - 3, 5), D(12, 5, 6, 20), D(L.donut!.z + 1, 5), D(500, 250, 0, 900), D(60, 40, 0, 400), D(32, 12, 8, 60), D(0.2, 0.2, 0, 1.5), D(4, 6, 0, 60), D(-1, 1, -1, 1)],
    bot: (d) => {
      let turned = false;
      return (s) => {
        const o = idle(), r = s.rocket;
        if (s.phase === 'approach') { turned ||= Math.hypot(r.pos[0] - d[0], r.pos[2] - d[1]) < 150; aim(s, turned ? [d[3], d[4], d[5]] : [d[0], d[2], d[1]], o); o.burn = turned && r.pos[1] < d[6]; }
        else if (s.phase === 'crash' && d[11] > 0) {
          const b = s.bodies.find((q) => q.kind === 'donut')!, gx = silo.x - b.pos[0], gz = silo.z - b.pos[2], l = Math.hypot(gx, gz) + 1; shove(s, b.pos[0] - gx / l * d[10], b.pos[2] - gz / l * d[10], o, d[9]);
          const ahead = ((b.pos[0] - r.pos[0]) * gx + (b.pos[2] - r.pos[2]) * gz) / l, gap = Math.hypot(b.pos[0] - r.pos[0], b.pos[2] - r.pos[2]); o.boom = ready(s) && s.sinceImpact > d[7] && gap < d[8] && ahead > gap * 0.7;
        }
        return o;
      };
    },
    near: (s, best) => {
      if (s.sinceImpact < 0) return best; const b = s.bodies.find((q) => q.kind === 'donut')!, r = s.rocket; if (s.stats.donutMetres > 0) return Math.max(best, -Math.hypot(b.pos[0] - silo.x, b.pos[2] - silo.z, Math.max(0, b.pos[1] - 34) * 1.5));
      const turn = Math.abs(wrapped(Math.atan2(-r.vel[0], -r.vel[2]) - Math.atan2(b.pos[0] - silo.x, b.pos[2] - silo.z))); return s.sinceImpact > 3 ? best : Math.max(best, -1000 - Math.hypot(b.pos[0] - r.pos[0], b.pos[2] - r.pos[2]) - turn * 400); // missed it: how far, and how crooked
    },
  },
  moon: {
    start: LAUNCH, steps: 1800,
    dials: [D(222, 20, 150, 240), D(150, 30, 90, 240), D(222, 12, 180, 240), D(110, 20, 60, 180), D(215, 12, 180, 240), D(85, 16, 50, 150), D(186, 8, 150, 210), D(80, 14, 45, 140), D(170, 8, 150, 190), D(66, 12, 42, 110), D(core.x, 6), D(core.y + core.r + 15, 10, 30, 90), D(0.7, 0.15, 0.35, 1.1), D(1250, 120, 900, 1700), D(1.25, 0.12, 1, 2)],
    bot: (d) => {
      const path: Vec3[] = [[d[0], d[1], -3750], [d[2], d[3], -4720], [d[4], d[5], -5300], [d[6], d[7], -5985], [d[8], d[9], -6250], [d[10], d[11], core.z]];
      return (s) => {
        const o = idle(), p = s.rocket.pos, v = s.rocket.speed;
        if (s.phase === 'docking' || (s.phase === 'orbit' && !s.docked)) return toRing(s, d[13], d[14]);
        if (s.globe) { const m = turnBack(s.globe.frame, space.moon); aim(s, [p[0] + m[0] * 1e6, p[1] + m[1] * 1e6, p[2] + m[2] * 1e6], o); o.burn = true; return o; }
        if (s.phase !== 'lunar') return o; o.burn = true; if (s.phaseTime < LUNAR.TRANSFER) return o;
        const g = path.find((q) => q[2] < p[2] - 20) ?? path[5], T = Math.max(0.08, (p[2] - g[2]) / v * d[12]);
        let climb = (g[1] - p[1]) / T; for (let q = 0.08; q < 1.3; q += 0.08) { const z = p[2] - v * q; if (z > core.z + 40) climb = Math.max(climb, (lunarHeight(M, p[0], z) + 46 - p[1]) / q); }
        o.sx = q7((g[0] - p[0]) / T / 160); o.sy = q7(climb / 112); return o;
      };
    },
    near: (s) => { const p = s.rocket.pos; return s.world === 'moon' ? -Math.hypot(p[0] - core.x, p[1] - core.y - core.r, (p[2] - core.z) * 0.5) - 1 : -20000; },
  },
};

/** Knows exactly what to do, but is an ordinary person on the keyboard (scripts/pilot.ts): sees everything late, holds a key too long now and then, and in the wreck a key is down or it is not. */
export function person(c: DoomCause, d: number[], seed: number): Hand {
  let him: Pilot | null = null, round = false, z = 0; const bot = quests[c].bot(d), late: InputFrame[] = [], seen: number[][] = [], q: Vec3 = [0, 0, 0], town = placeOf(TOWN), to3 = (x: number, y: number, z: number, burn = false) => (o: Seen): Wish => ({ yaw: Math.atan2(o.x - x, o.z - z), pitch: Math.atan2(y - o.y, Math.hypot(x - o.x, z - o.z)), burn });
  const way = (s: RudSim): ((o: Seen) => Wish) => {
    const r = s.rocket, p = r.pos;
    if (c === 'silo') { if (!s.globe) return at(d[0], d[1], d[2]); const spy = spies.find((x) => !s.satelliteHit[x.id]); if (!spy || s.time > 7) return to(TOWN, town.lat, town.lon); satelliteAt(spy, s.time, P); /* nobody chases one round the planet */ const h = Math.hypot(...P), up: Vec3 = [P[0] / h, P[1] / h, P[2] / h]; return (o) => { const b = bearingOf(o.up!, o.ahead!, up), a = angleOf(o.up!, up) * h; return { yaw: o.yaw - b, pitch: a < 25_000 ? (toLevel(s.globe!, p, P, q), Math.atan2(q[1] - o.y, Math.hypot(q[0] - o.x, q[2] - o.z))) : Math.atan2(h - GLOBE.R - o.y, a), burn: true }; }; }
    if (c === 'donut') { round ||= Math.hypot(p[0] - d[0], p[2] - d[1]) < 250; const w = round ? at(d[3], d[4], d[5]) : to3(d[0], d[2], d[1]); return (o) => ({ ...w(o), burn: round && o.y < d[6] }); }
    if (s.globe) { if (!s.docked) return ringShip(s, d[13]); const m = turnBack(s.globe.frame, space.moon); return to3(p[0] + m[0] * 1e6, p[1] + m[1] * 1e6, p[2] + m[2] * 1e6, true); }
    if (s.phase !== 'lunar' || s.phaseTime < LUNAR.TRANSFER) return () => ({ yaw: null, pitch: null, burn: true }); z = [d[2] && -3750, -4720, -5300, -5985, -6250].findIndex((g) => g < p[2] - 150); const k = z < 0 ? 5 : z, g: Vec3 = k > 4 ? [d[10], d[11], core.z] : [d[k * 2], d[k * 2 + 1], [-3750, -4720, -5300, -5985, -6250][k]]; return to3(g[0], g[1], g[2], true);
  };
  return (s) => {
    him ??= new Pilot(s, seed); const b = bot(s), key = (v: number) => (Math.abs(v) > 2 ? Math.sign(v) * 7 : 0); late.push({ ...b }); const old = late.length > 15 ? late.shift()! : idle(), dock = s.dock; if (dock) seen.push([dock.rollError, dock.closing, dock.distance]);
    if (dock) { const [e, v, x] = seen[Math.max(0, seen.length - 20)]; return { ...idle(), sx: Math.abs(e) > 0.1 ? Math.sign(e) * (Math.abs(e) > 0.5 ? 7 : 3) : 0, sy: x < 60 && v > 8.5 ? -7 : 0 }; }
    if (s.phase === 'crash') return { ...idle(), sx: key(old.sx), sy: key(old.sy), boom: old.boom && s.boomReady }; return { ...him.hand(way(s)) };
  };
}

interface Found { cause: DoomCause; step: number; seconds: number; code: string }
/** A run's worth: dooms are positive and faster is better. */
export function attempt(q: Quest, bot: Hand, steps = q.steps): { worth: number; sim: RudSim } {
  const s = createSim(q.start) as RudSim; let worth = -1e9, landed = false;
  while (s.phase !== 'settled' && !s.doom && s.step < steps) { s.tick(bot(s)); s.drain(); if (s.world === 'moon' && landed) continue; if (s.step % 3 === 0 || s.sinceImpact === 0) worth = q.near(s, worth); landed = s.sinceImpact >= 0; }
  if (s.doom) worth = 10000 - s.doom.step; return { worth, sim: s };
}
/** Play the ending out so that the replay is complete. */
function finish(s: RudSim): string { while (s.phase !== 'settled') { s.tick(idle()); s.drain(); } return encodeReplay(makeReplay(s, 'Solver')); }
export const mutate = (q: Quest, g: Rng, from: number[], heat: number): number[] => from.map((v, i) => { const d = q.dials[i]; return g.chance(0.45) ? clamp(v + (g.next() + g.next() + g.next() - 1.5) * d.by * heat, d.lo, d.hi) : v; });
function climb(cause: DoomCause, seed: number, seconds: number): void {
  const q = quests[cause], g = new Rng(seed * 7919 + 13), end = Date.now() + seconds * 1000; let best = q.dials.map((d) => d.at), top = -1e9, n = 0, stale = 0, record = -1e9, dooms = 0;
  while (Date.now() < end) {
    const heat = stale > 60 ? 2 : stale > 25 ? 1.2 : stale > 10 ? 0.4 : 0.8, dials = n ? mutate(q, g, best, heat) : seed % 3 ? mutate(q, g, best, 1.5) : best, { worth, sim } = attempt(q, q.bot(dials)); n++; if (worth > 0) dooms++;
    if (worth > top) { top = worth; best = dials; stale = 0; } else stale++;
    if (worth > record) { record = worth; process.stdout.write(`${JSON.stringify({ worth, n, dials: dials.map((v) => +v.toFixed(2)), ...(worth > 0 && { cause: sim.doom!.cause, step: sim.doom!.step, code: finish(sim) }) })}\n`); }
    sim.free(); if (stale > 140 && top < 0) { top = -1e9; stale = 0; best = mutate(q, g, q.dials.map((d) => d.at), 2); }
  }
  process.stdout.write(`${JSON.stringify({ runs: n, dooms })}\n`);
}
/** The same person, over and over: what he keeps in his head is judged by how many of his flights end the world, and how close the others came. */
function practise(c: DoomCause, seed: number, seconds: number, flights = 6): void {
  const q = quests[c], g = new Rng(seed * 104729 + 7), end = Date.now() + seconds * 1000; let best = q.dials.map((d) => d.at), top = -1e9, stale = 0, n = 0;
  const judge = (dials: number[], from: number, many: number): { worth: number; hits: number } => { let worth = 0, hits = 0; for (let k = 0; k < many; k++) { const { worth: w, sim } = attempt(q, person(c, dials, from + k), q.steps * 2); if (sim.doom) hits++; worth += sim.doom ? 20000 : Math.max(-9000, w); sim.free(); } return { worth: worth / many, hits }; };
  while (Date.now() < end) {
    const dials = n++ ? mutate(q, g, best, stale > 40 ? 2 : stale > 12 ? 1.1 : 0.6) : best, first = judge(dials, 1000 + seed * 100, 2); if (n > 1 && first.worth < top - 6000) { stale++; continue; } // hopeless: he does not try that four more times
    const all = judge(dials, 1000 + seed * 100, flights); if (all.worth > top) { top = all.worth; best = dials; stale = 0; process.stdout.write(`${JSON.stringify({ n, hits: all.hits, of: flights, worth: Math.round(top), dials: dials.map((v) => +v.toFixed(2)) })}\n`); } else stale++;
  }
  const proof = judge(best, 50_000 + seed * 1000, 24); process.stdout.write(`${JSON.stringify({ practised: n, hits: proof.hits, of: 24, dials: best.map((v) => +v.toFixed(2)) })}\n`);
}
async function search(cause: DoomCause, seconds: number, workers: number): Promise<Found | null> {
  const got: Found[] = []; let near = -1e9, runs = 0, dooms = 0; const me = fileURLToPath(import.meta.url);
  await Promise.all(Array.from({ length: workers }, (_, k) => new Promise<void>((done) => {
    const p = spawn(process.execPath, [...process.execArgv, me, '--climb', cause, String(k), String(seconds)], { stdio: ['ignore', 'pipe', 'inherit'] }); let buf = '';
    p.stdout.on('data', (c: Buffer) => {
      buf += c; for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const m = JSON.parse(buf.slice(0, i)) as { worth?: number; n?: number; dials?: number[]; step?: number; cause?: DoomCause; code?: string; runs?: number; dooms?: number }; buf = buf.slice(i + 1);
        if (m.runs !== undefined) { runs += m.runs; dooms += m.dooms!; continue; }
        if (m.worth! > near) { near = m.worth!; console.log(`  ${cause} worker ${k} run ${m.n}: ${m.step ? `DOOM (${m.cause}) at ${(m.step * SIM_DT).toFixed(2)} s` : near.toFixed(1)}  [${m.dials!.join(', ')}]`); if (m.step) got.push({ cause: m.cause!, step: m.step, seconds: +(m.step * SIM_DT).toFixed(2), code: m.code! }); }
      }
    });
    p.on('exit', () => done());
  })));
  const best = got.pop() ?? null; console.log(`${cause}: ${runs} runs, ${dooms} dooms, ${best ? `best ${best.seconds} s` : `closest ${near.toFixed(1)}`}`); return best;
}
function replays(f: Found): boolean { try { const r = runReplay(f.code); return r.ok && r.score === doomScore(f.step); } catch { return false; } }

async function main(): Promise<void> {
  const a = process.argv.slice(2), opt = (n: string, d: number) => (a.includes(n) ? +a[a.indexOf(n) + 1] : d), every = ['silo', 'donut', 'moon'] as const, asked = every.filter((c) => a.includes(c)); await initPhysics();
  if (a[0] === '--climb') climb(a[1] as DoomCause, +a[2], +a[3]); else if (a[0] === '--alone') practise(a[1] as DoomCause, +a[2], +a[3]);
  else if (a.includes('--practise')) for (const c of asked.length ? asked : every) await Promise.all(Array.from({ length: opt('--workers', 3) }, (_, k) => new Promise<void>((done) => { const p = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), '--alone', c, String(k), String(opt('--practise', 600))], { stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', (d: Buffer) => { for (const l of String(d).trim().split('\n')) console.log(`  ${c}, person ${k}: ${l}`); }); p.on('exit', () => done()); })));
  else if (a.includes('--skilled')) for (const c of asked.length ? asked : every) {
    const n = opt('--skilled', 50), q = quests[c], known = a.includes('--dials') ? (JSON.parse(a[a.indexOf('--dials') + 1]) as number[]) : q.dials.map((d) => d.at), cost: Record<string, number> = {}, down = [0, 0, 0, 0, 0, 0], far: number[] = [], places: Record<string, number> = {};
    for (let k = 0; k < n; k++) { const g = new Rng(5000 + k), { sim } = attempt(q, person(c, known.map((v, i) => clamp(v + (g.next() + g.next() - 1) * q.dials[i].by * 0.3, q.dials[i].lo, q.dials[i].hi)), 5000 + k), q.steps * 2); far.push(+(sim.sinceImpact < 0 ? -1 : c === 'donut' ? sim.stats.donutMetres : bits(sim.failsafes)).toFixed(0)); places[sim.stats.impactPlace] = (places[sim.stats.impactPlace] ?? 0) + 1; if (sim.doom) cost[sim.doom.cause] = (cost[sim.doom.cause] ?? 0) + 1; down[bits(sim.failsafes)]++; sim.free(); }
    console.log(`${c}: of ${n} skilled attempts`, JSON.stringify(cost), 'failsafes down', JSON.stringify(down), 'came down at', JSON.stringify(places), ...(c === 'donut' ? ['the donut rolled, m', JSON.stringify(far.sort((x, y) => y - x))] : []));
  } else for (const c of asked.length ? asked : every) {
    const f = await search(c, opt('--seconds', 120), opt('--workers', 3)); if (!f) continue; if (!replays(f)) throw new Error(`the replay of ${c} does not reproduce`); console.log(f.code);
  }
}
if (process.argv[1]?.includes('solve')) await main();
