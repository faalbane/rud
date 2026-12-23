/**
 * Can the planet be destroyed at all, and how fast? npx tsx scripts/solve.ts [silo|donut|moon ...] [--seconds 120] [--workers 3] [--save]
 * Parameterised autopilots plus hill climbing: every worker keeps mutating its best run until time is up. --save updates tests/fixtures/doom.json.
 * --dock 200 lets careful people with a keyboard and reflexes from 100 to 250 ms try the docking.
 * --visitors 200 sends the same kind of people after the UFOs and the breath mints.
 * --novices 1000 plays that many simulated beginners and counts dooms; --skilled 100 [silo|donut|moon] plays people who know the trick but have a keyboard and reflexes.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { INPUT_EVERY, LUNAR, SIM_DT, STEER } from '../src/config.ts';
import type { DoomCause, InputFrame, Vec3, VisitorType } from '../src/types.ts';
import { clamp } from '../src/sim/dmath.ts';
import { stick } from '../src/sim/flight.ts';
import { lunarHeight } from '../src/sim/moon.ts';
import { Rng } from '../src/sim/rng.ts';
import { doomScore } from '../src/sim/score.ts';
import { createSim, defaultCity, encodeReplay, initPhysics, makeReplay, runReplay, type RecordingSim } from '../src/sim/sim.ts';
import { aim, bots, keyboard, lv, novice, play, q7, ring, spotter, toRing, type Bot } from './playtest.ts';

const FIXTURE = new URL('../tests/fixtures/doom.json', import.meta.url);
const city = defaultCity(), silo = city.structures.find((s) => s.style === 'silo')!, core = city.lunar.targets[city.lunar.core], spies = city.satellites.filter((s) => s.type === 'spy').sort((a, b) => b.z - a.z);
const idle = (): InputFrame => ({ sx: 0, sy: 0, burn: false, boom: false });
const bits = (m: number) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
const ready = (s: RecordingSim) => s.boomReady && s.step % 6 < 3;

/** One tunable number: start value, how far a mutation may push it, and its limits. */
interface Dial { at: number; by: number; lo: number; hi: number }
const D = (at: number, by: number, lo = -1e9, hi = 1e9): Dial => ({ at, by, lo, hi });
interface Seen { best: number }
interface Quest {
  dials: Dial[]; steps: number; bot(p: number[]): Bot;
  /** How close a run without a doom came; higher is better, always below zero. */
  near(s: RecordingSim, seen: Seen): number;
}

/** Through both early-warning satellites at full throttle. */
function spyRun(s: RecordingSim, o: InputFrame): void {
  const p = s.rocket.pos, g = spies.find((q) => q.z < p[2] - 12); o.burn = true; if (!g) return;
  const T = Math.max(0.1, (p[2] - g.z) / s.rocket.speed * 0.6); o.sx = lv((g.x - p[0]) / T / STEER.SLIDE_X); o.sy = lv((g.y - p[1]) / T / STEER.SLIDE_Y);
}
/** Shove the wreck towards a point, braking when it would overshoot. */
function shove(s: RecordingSim, x: number, z: number, o: InputFrame, lead: number): void {
  const w = (s as unknown as { wreck: { hx: number; hz: number } }).wreck, r = s.rocket, ex = x - r.pos[0] - r.vel[0] * lead, ez = z - r.pos[2] - r.vel[2] * lead, l = Math.hypot(ex, ez) + 1, bx = ex / l, bz = ez / l;
  o.sx = q7(1.4 * (-w.hz * bx + w.hx * bz)); o.sy = q7(1.4 * (w.hx * bx + w.hz * bz));
}
const quests: Record<DoomCause, Quest> = {
  silo: { // both spy satellites, then the reactor (which takes the substation with it), then hop over to the farm
    dials: [D(412, 12), D(12, 10, 1, 60), D(-160, 14), D(3200, 500, 300, 3200), D(0.4, 0.3, 0, 2.5), D(60, 70, 0, 500), D(200, 90, 0, 900), D(35, 20, 5, 140), D(8, 10), D(6, 10)],
    bot: (d) => (s) => {
      const o = idle(), r = s.rocket;
      if (s.phase === 'orbit') spyRun(s, o);
      else if (s.phase === 'approach') { aim(s, [d[0], d[1], d[2]], o); o.burn = r.pos[2] < d[3]; }
      else if (s.phase === 'crash') {
        shove(s, silo.x + d[8], silo.z + d[9], o, d[4]); const down = bits(s.failsafes), far = Math.hypot(r.pos[0] - silo.x, r.pos[2] - silo.z);
        o.boom = ready(s) && (down >= 3 ? far < d[7] || (r.speed < 12 && s.sinceImpact > d[6]) : s.sinceImpact > d[5] && s.sinceImpact < 170 && far > 60);
      }
      return o;
    },
    near: (s, seen) => { const n = bits(s.failsafes), p = s.rocket.pos, far = Math.hypot(p[0] - silo.x, p[2] - silo.z); if (s.sinceImpact >= 0 && n >= 3) seen.best = Math.max(seen.best, -far); return seen.best > -1e8 ? seen.best : -1000 * (4 - n) - far; },
    steps: 1900,
  },
  donut: { // come in from the harbour side, so that the first push already points at the farm
    dials: [D(-760, 140, -1200, 0), D(1650, 200, 500, 2500), D(950, 160, 150, 1700), D(city.donut.x, 6), D(14, 6, 1, 30), D(city.donut.z + 5, 6), D(800, 200, 200, 3200), D(60, 40, 0, 400), D(32, 12, 8, 60), D(0.2, 0.2, 0, 1.5), D(4, 6, 0, 60), D(2500, 2500, 0, 7200)],
    bot: (d) => {
      let turned = false;
      return (s) => {
        const o = idle(), r = s.rocket;
        if (s.phase === 'orbit') o.burn = -r.pos[2] < d[11];
        else if (s.phase === 'approach') { if (r.pos[2] < d[1] + 60) turned = true; aim(s, turned ? [d[3], d[4], d[5]] : [d[0], d[2], d[1]], o); o.burn = r.pos[2] < d[6]; }
        else if (s.phase === 'crash') { // stay behind the donut and keep pushing
          const b = s.bodies.find((q) => q.kind === 'donut')!, gx = silo.x - b.pos[0], gz = silo.z - b.pos[2], l = Math.hypot(gx, gz) + 1; shove(s, b.pos[0] - gx / l * d[10], b.pos[2] - gz / l * d[10], o, d[9]);
          const ahead = ((b.pos[0] - r.pos[0]) * gx + (b.pos[2] - r.pos[2]) * gz) / l, gap = Math.hypot(b.pos[0] - r.pos[0], b.pos[2] - r.pos[2]); o.boom = ready(s) && s.sinceImpact > d[7] && gap < d[8] && ahead > gap * 0.7;
        }
        return o;
      };
    },
    near: (s, seen) => { const b = s.sinceImpact >= 0 && s.bodies.find((q) => q.kind === 'donut'); if (b) seen.best = Math.max(seen.best, -Math.hypot(b.pos[0] - silo.x, b.pos[2] - silo.z, Math.max(0, b.pos[1] - 34) * 1.5)); return seen.best; },
    steps: 2700,
  },
  moon: { // dock, corner, over the ridge, right of the tower, through the pylons, between the spires
    dials: [D(60, 50, -200, 200), D(130, 20, 90, 200), D(150, 40, -200, 240), D(95, 25, 45, 180), D(188, 8, 150, 245), D(80, 20, 45, 140), D(176, 9, 125, 214), D(62, 12, 42, 110), D(core.x, 7), D(core.y + core.r + 20, 12, 40, 90), D(0.7, 0.15, 0.35, 1.1), D(1250, 120, 900, 1700), D(1.25, 0.12, 1, 2)],
    bot: (d) => {
      const path: Vec3[] = [[d[0], d[1], -3750], [d[2], d[3], -5000], [d[4], d[5], -5985], [d[6], d[7], -6250], [d[8], d[9], core.z]];
      return (s) => {
        const o = idle(), p = s.rocket.pos, v = s.rocket.vel;
        if (s.phase === 'docking' || (s.phase === 'orbit' && !s.docked)) return toRing(s, d[11], d[12]);
        if (s.phase === 'orbit') { o.sx = o.sy = 7; o.burn = true; return o; }
        if (s.phase !== 'lunar' || s.phaseTime < LUNAR.TRANSFER) return o;
        const g = path.find((q) => q[2] < p[2] - 20) ?? path[4], T = Math.max(0.08, (p[2] - g[2]) / -v[2] * d[10]);
        let climb = (g[1] - p[1]) / T; for (let q = 0.08; q < 1.3; q += 0.08) { const z = p[2] + v[2] * q; if (z > core.z + 40) climb = Math.max(climb, (lunarHeight(city.lunar, p[0] + v[0] * q, z) + 46 - p[1]) / q); }
        o.sx = q7((g[0] - p[0]) / T / 150); o.sy = q7(climb / 105); o.burn = true; return o;
      };
    },
    near: (s) => { const p = s.rocket.pos; return s.world === 'moon' ? -Math.hypot(p[0] - core.x, p[1] - core.y - core.r, (p[2] - core.z) * 0.5) - 1 : -20000; },
    steps: 1300,
  },
};

/** Somebody who knows exactly what to do, but has a keyboard, reflexes and nerves. */
export function human(bot: Bot, g: Rng, ride: boolean): Bot {
  const pilot = careful(g), late: InputFrame[] = [], beat = g.int(6, 9), lag = g.int(9, 14), sense = g.range(0.5, 1), keys = keyboard(), out = idle(), hold = [0, 0]; let now = idle(), boom = false;
  /** In flight small corrections are taps: the key is down for a share of the beat. On the ground it is down or not. */
  const press = (s: RecordingSim, v: number) => (s.phase === 'crash' ? (Math.abs(v) > 2 ? beat : 0) : Math.abs(v) > 4 ? beat : Math.abs(v) > 2 ? 2 * INPUT_EVERY : v ? INPUT_EVERY : 0) * Math.sign(v);
  return (s) => {
    if (ride && (s.phase === 'docking' || (s.phase === 'orbit' && !s.docked && s.rocket.pos[2] > ring.z))) return pilot(s);
    // nobody forgets what they have just pressed: they aim from where that is going to take them
    const R = s.rocket, x = R.pos[0], y = R.pos[1], yaw = R.yaw, pitch = R.pitch; let ax = 0, ay = 0; for (const q of late) { ax += q.sx; ay += q.sy; } ax *= SIM_DT * sense; ay *= SIM_DT * sense;
    if (s.phase === 'orbit') { R.pos[0] += ax * STEER.SLIDE_X; R.pos[1] += ay * STEER.SLIDE_Y; } else if (s.phase === 'approach') { R.yaw -= ax * STEER.RATE * Math.PI / 180; R.pitch += ay * STEER.RATE * Math.PI / 180; }
    const i = bot(s); boom ||= i.boom; R.pos[0] = x; R.pos[1] = y; R.yaw = yaw; R.pitch = pitch;
    if (s.step % beat === 0) { const slip = g.chance(0.06); hold[0] = slip ? 0 : press(s, i.sx); hold[1] = slip ? 0 : press(s, i.sy); now.burn = i.burn; now.boom = boom; boom = false; }
    now.sx = Math.sign(hold[0]); now.sy = Math.sign(hold[1]); hold[0] -= now.sx; hold[1] -= now.sy;
    late.push({ ...now }); now.boom = false; const d = late.length > lag ? late.shift()! : idle(); out.burn = d.burn; out.boom = d.boom; keys(s, d.sx, d.sy, out); return out;
  };
}

/** Steps to hold a key for a sideways move of e metres: nothing below 4 m, then as long as it takes. */
function tap(e: number, slide: number): number { let n = 0, far = 0; if (Math.abs(e) > 4) while (n < 12 && far < Math.abs(e) * 0.85) { far += slide * SIM_DT * INPUT_EVERY * stick(Math.min(7, 3 + 2 * n)); n++; } return Math.sign(e) * n * INPUT_EVERY; }
/** Careful, but only looks every fifth of a second, acts 100 ms later, and can only hold a key or not. */
export function careful(g: Rng, lag = 6, looks = 12): Bot {
  const late: InputFrame[] = [], until = g.range(1300, 1650), wanted = g.range(6.5, 9), eye = g.range(0.8, 1.2); let now = idle(), holdX = 0, holdY = 0, next = 0; const keys = keyboard(), out = idle();
  return (s) => {
    const d = s.dock, look = s.step % looks === 0;
    if (!d) {
      now = { ...idle(), burn: toRing(s, until).burn }; if (s.step >= next) { holdX = tap((ring.x - s.rocket.pos[0]) * eye + g.range(-3, 3), STEER.SLIDE_X); holdY = tap((ring.y - s.rocket.pos[1]) * eye + g.range(-3, 3), STEER.SLIDE_Y); next = s.step + Math.max(Math.abs(holdX), Math.abs(holdY), 3) + lag + 4; } // act, watch it happen, look again
      if (holdX) { now.sx = Math.sign(holdX); holdX -= now.sx; } if (holdY) { now.sy = Math.sign(holdY); holdY -= now.sy; }
    } else {
      now = idle(); if (look) { const e = d.rollError * eye + g.range(-0.05, 0.05), c = wanted - d.closing + g.range(-0.8, 0.8); holdX = Math.abs(e) < 0.08 ? 0 : Math.sign(e) * Math.min(12, Math.abs(e) / 1.5 * 60 * 0.8); holdY = Math.abs(c) < 1 || d.distance > 75 ? 0 : Math.sign(c) * Math.min(12, Math.abs(c) / 16 * 60 * 0.8); }
      if (holdX) { now.sx = Math.sign(holdX); holdX = Math.abs(holdX) < 1 ? 0 : holdX - Math.sign(holdX); } if (holdY) { now.sy = Math.sign(holdY); holdY = Math.abs(holdY) < 1 ? 0 : holdY - Math.sign(holdY); }
    }
    late.push({ ...now }); const h = late.length > lag ? late.shift()! : idle(); out.burn = h.burn; keys(s, h.sx, h.sy, out); return out;
  };
}

export interface Found { cause: DoomCause; step: number; seconds: number; code: string }
/** A run's worth: dooms are positive and faster is better. */
function attempt(q: Quest, dials: number[]): { worth: number; sim: RecordingSim } {
  const s = createSim(city), b = q.bot(dials), seen: Seen = { best: -1e9 }; let worth = -1e9, landed = false;
  while (s.phase !== 'settled' && !s.doom && s.step < q.steps) { s.tick(b(s)); s.drain(); if (s.world === 'moon' && landed) continue; if (s.step % 3 === 0 || s.sinceImpact === 0) worth = q.near(s, seen); landed = s.sinceImpact >= 0; }
  if (s.doom) worth = 10000 - s.doom.step; return { worth, sim: s };
}
function climb(cause: DoomCause, seed: number, seconds: number): void {
  const q = quests[cause], g = new Rng(seed * 7919 + 13), end = Date.now() + seconds * 1000; let best = q.dials.map((d) => d.at), top = -1e9, n = 0, stale = 0, record = -1e9, dooms = 0;
  const mutate = (from: number[], heat: number) => from.map((v, i) => { const d = q.dials[i]; return g.chance(0.45) ? clamp(v + (g.next() + g.next() + g.next() - 1.5) * d.by * heat, d.lo, d.hi) : v; });
  while (Date.now() < end) {
    const heat = stale > 60 ? 2 : stale > 25 ? 1.2 : stale > 10 ? 0.4 : 0.8, dials = n ? mutate(best, heat) : seed % 3 ? mutate(best, 1.5) : best, { worth, sim } = attempt(q, dials); n++; if (worth > 0) dooms++;
    if (worth > top) { top = worth; best = dials; stale = 0; } else stale++;
    if (worth > record) { record = worth; process.stdout.write(`${JSON.stringify({ worth, n, dials: dials.map((v) => +v.toFixed(2)), ...(worth > 0 && { cause: sim.doom!.cause, step: sim.doom!.step, code: finish(sim) }) })}\n`); }
    sim.free(); if (stale > 140 && top < 0) { top = -1e9; stale = 0; best = mutate(q.dials.map((d) => d.at), 2); }
  }
  process.stdout.write(`${JSON.stringify({ runs: n, dooms })}\n`);
}
/** Somebody with a keyboard who has seen something and wants to hit it. */
function curious(k: number, type: VisitorType, burn: boolean): Bot { const g = new Rng(300 + k), w = g.int(0, 200), b = spotter(type, burn); return human((s) => (s.phase === 'orbit' && s.step < w ? { ...idle(), burn: true } : b(s)), g, false); }
const met = (s: RecordingSim, type: VisitorType) => city.visitors.some((v) => v.type === type && s.visitorHit[v.id]);
/** The first of them who manages it, all the way to the invoice. */
function oddity(type: VisitorType): { score: number; code: string } | null {
  let best: { score: number; code: string } | null = null, found = 0;
  for (let k = 0; k < 900 && found < 4; k++) {
    const s = createSim(city), b = curious(k, type, k % 2 > 0); while (s.sinceImpact < 0) { s.tick(b(s)); s.drain(); }
    if (met(s, type)) { found++; while (s.phase !== 'settled') { s.tick(b(s)); s.drain(); } if (!best || s.total > best.score) best = { score: s.total, code: encodeReplay(makeReplay(s, 'Solver')) }; } s.free();
  }
  return best;
}
/** Play the ending out so that the replay is complete. */
function finish(s: RecordingSim): string { while (s.phase !== 'settled') { s.tick(idle()); s.drain(); } return encodeReplay(makeReplay(s, 'Solver')); }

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
  const a = process.argv.slice(2), opt = (n: string, d: number) => a.includes(n) ? +a[a.indexOf(n) + 1] : d; await initPhysics();
  if (a[0] === '--climb') { climb(a[1] as DoomCause, +a[2], +a[3]); return; }
  if (a.includes('--dock')) {
    const n = opt('--dock', 200); for (const [lag, looks] of [[6, 12], [12, 18], [15, 24]]) { let started = 0, docked = 0, time = 0;
    for (let k = 0; k < n; k++) { const s = createSim(city), b = careful(new Rng(9000 + k), lag, looks); let at = 0, seen = false; while (s.step < 1500 && s.phase !== 'entry' && !(seen && s.phase === 'orbit')) { s.tick(b(s)); s.drain(); if (s.phase === 'docking') { seen = true; at += SIM_DT; } } if (seen) { started++; time += at; } if (s.docked) docked++; s.free(); }
    console.log(`docking, ${Math.round(lag / 0.06)} ms reflexes: ${started} of ${n} reached the port, ${docked} docked, ${(time / Math.max(1, started)).toFixed(1)} s on average`); } return;
  }
  if (a.includes('--visitors')) {
    const n = opt('--visitors', 200);
    for (const type of ['mint', 'ufo'] as const) for (const burn of [false, true]) { let hits = 0; for (let k = 0; k < n; k++) { const s = createSim(city), b = curious(k, type, burn); while (s.sinceImpact < 0) { s.tick(b(s)); s.drain(); } if (met(s, type)) hits++; s.free(); } console.log(`${type}, ${burn ? 'burning' : 'coasting'}: ${hits} of ${n}`); }
    return;
  }
  if (a.includes('--skilled')) {
    const n = opt('--skilled', 100);
    for (const c of ['silo', 'donut', 'moon'] as const) {
      if (a.some((q) => q in quests) && !a.includes(c)) continue; const q = quests[c], at = q.dials.map((d) => d.at), known = a.includes('--dials') ? (JSON.parse(a[a.indexOf('--dials') + 1]) as number[]) : at; let wins = 0, down = [0, 0, 0, 0, 0, 0]; const cost: Record<string, number> = {};
      for (let k = 0; k < n; k++) {
        const g = new Rng(5000 + k), b = human(q.bot(known.map((v, i) => clamp(v + (g.next() + g.next() - 1) * q.dials[i].by * 0.5, q.dials[i].lo, q.dials[i].hi))), g, c === 'moon'), s = createSim(city);
        while (s.phase !== 'settled' && !s.doom) { s.tick(b(s)); s.drain(); } if (s.doom) { wins++; cost[s.doom.cause] = (cost[s.doom.cause] ?? 0) + 1; } down[bits(s.failsafes)]++; if (a.includes('--why')) console.log(s.stats.impactPlace, s.rocket.pos.map((v) => v.toFixed(0)).join(' '), s.moonMeter.toFixed(2)); s.free();
      }
      console.log(`${c}: ${wins} of ${n} skilled attempts`, JSON.stringify(cost), 'failsafes down', JSON.stringify(down));
    }
    return;
  }
  if (a.includes('--novices')) {
    const n = opt('--novices', 1000), from = opt('--from', 0), totals: number[] = [], downs = [0, 0, 0, 0, 0, 0]; let dooms = 0, moons = 0, silos = 0, melts = 0, docks = 0, rammed = 0, capped = 0;
    for (let k = from; k < from + n; k++) { const r = play('', novice(k)); totals.push(r.total); if (r.sim.doom) { dooms++; console.log(`novice ${k}: ${r.sim.doom.cause}`); } if (r.sim.world === 'moon') moons++; if (r.sim.docked) docks++; else if (r.sim.satelliteHit[ring.id]) rammed++; if (r.crash > 15.95) capped++; if (r.events.silo) silos++; if (r.events.meltdown) melts++; downs[bits(r.sim.failsafes)]++; r.sim.free(); }
    totals.sort((x, y) => x - y); const at = (f: number) => (totals[Math.floor((n - 1) * f)] / 1e9).toFixed(3); console.log(JSON.stringify({ novices: n, from, dooms, docks, rammed, capped, moons, silos, melts, failsafesDown: downs, p10: at(0.1), median: at(0.5), p90: at(0.9), max: at(1) })); return;
  }
  const every = ['silo', 'donut', 'moon'] as const, asked = every.filter((c) => a.includes(c)), all: Found[] = existsSync(FIXTURE) ? (JSON.parse(readFileSync(FIXTURE, 'utf8')) as { runs: Found[] }).runs : [];
  for (const c of asked.length ? asked : every) {
    const f = await search(c, opt('--seconds', 120), opt('--workers', 3)); if (!f) continue; if (!replays(f)) throw new Error(`the replay of ${c} does not reproduce`);
    const old = all.findIndex((q) => q.cause === f.cause); if (old < 0) all.push(f); else if (f.step < all[old].step || !replays(all[old])) all[old] = f;
  }
  if (a.includes('--save')) { const r = play('', bots['ring, downtown'].bot()); mkdirSync(new URL('.', FIXTURE), { recursive: true }); writeFileSync(FIXTURE, JSON.stringify({ note: 'Regression fixtures for the rare endings. After a SIM_VERSION bump: scripts/solve.ts --save.', runs: all, stack: { score: r.total, code: r.code }, odd: { ufo: oddity('ufo'), mint: oddity('mint') } }, null, 1) + '\n'); }
}
if (process.argv[1]?.includes('solve')) await main();
