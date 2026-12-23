/**
 * Does a run give the same result everywhere? Thirty recorded ones (tests/fixtures/runs.json) with the state after every second.
 *   npx tsx scripts/same.ts [name]          flies them again here, in Node, in all the ways of dev/same/ways.ts
 *   npx tsx scripts/same.ts --write         records them anew: after a change in src/sim that is meant to change results, which ends the season
 *   node tools/same.mjs --browser firefox   the same runs in a real browser
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, arch, platform } from 'node:os';
import { fileURLToPath } from 'node:url';
import { GAME, LAUNCH, STEER } from '../src/config.ts';
import type { InputFrame, Vec3 } from '../src/types.ts';
import { angleOf, ballOf, bearingOf } from '../src/sim/globe.ts';
import { Helm } from '../src/sim/helm.ts';
import { encodeReplay, makeReplay } from '../src/sim/replay.ts';
import { Rng } from '../src/sim/rng.ts';
import { createSim, initPhysics, type RecordingSim, type RudSim } from '../src/sim/sim.ts';
import { fly, watched, WAYS, type Report, type Tape } from '../dev/same/ways.ts';
import { hunter } from './measure.ts';
import { aim, bots, lv, novice, pilot, type Bot } from './playtest.ts';
import { quests } from './solve.ts';

const FILE = new URL('../tests/fixtures/runs.json', import.meta.url), idle = (): InputFrame => ({ sx: 0, sy: 0, burn: false, boom: false });
/** Where nobody has built anything: over there, and then down. */
const yonder = (lat: number, lon: number): Bot => {
  const c = ballOf(lat, lon);
  return Object.assign((s: RecordingSim) => {
    const o = idle(), g = s.globe; if (s.sinceImpact >= 0) return hunter(s as RudSim); if (!g) { aim(s, [0, 0, 0], o); return o; }
    if (angleOf(g.up, c) < 0.12) { o.sy = -7; return o; } o.sx = lv(bearingOf(g.up, g.ahead, c) * 4 / Helm.top(STEER.GLOBE, s.rocket.speed)); o.burn = true; return o;
  }, { start: LAUNCH });
};
/** A small child with a gamepad. */
const child = (seed: number): Bot => { const g = new Rng(seed); let o = idle(); return Object.assign((s: RecordingSim) => { if (s.step % 3 === 0) o = { sx: g.int(-7, 7), sy: g.int(-7, 7), burn: g.chance(0.5), boom: g.chance(0.3) }; return o; }, { start: { drop: true, place: 6 } }); };
/** The ways to end the world, as scripts/solve.ts knows them. */
const doom = (cause: 'silo' | 'moon'): Bot => { const q = quests[cause], hand = q.bot(q.dials.map((d) => d.at)); return Object.assign((s: RecordingSim) => (s.phase === 'doom' ? idle() : hand(s as RudSim)), { start: q.start }); };
const middle = (): Vec3 => [0, 30, 0], from = (name: string) => () => bots[name].bot();

const LIST: Record<string, () => Bot> = {
  'New York': from('New York'), 'New York, burning': from('New York, burning'), 'New York, hands off': from('hands off'), 'Los Angeles, launched': from('Los Angeles, launched'), 'the reactor': from('nuclear'), 'the grain silo': from('grain silo'), 'the freeway': from('freeway'),
  'San Diego': from('San Diego'), Nevada: from('Nevada'), CERN: () => pilot({ place: 5, at: middle }), Paris: () => pilot({ place: 6, at: middle, burn: true }), Tokyo: () => pilot({ place: 7, at: middle }), 'Tokyo, launched': () => pilot({ place: 7, at: middle, launch: true }),
  'the sea': from('sea'), 'the desert': () => yonder(-24, 20), 'the ice': () => yonder(74, -40), 'the plains': () => yonder(-10, -55), 'flown past': from('fly past'), 'only burning': from('burn only'),
  'the ring, downtown': from('ring, downtown'), 'the ring, coast': from('ring, coast'), 'the ring, rammed': from('ring, rammed'), 'the Moon': from('moon, dirt'), 'the mothership': from('moon, mothership'), 'the visitor': from('ufo'),
  'the end, by land': () => doom('silo'), 'the end, by Moon': () => doom('moon'), 'a beginner in Geneva': () => novice(4), 'a beginner in Tokyo': () => novice(6), 'a small child': () => child(3),
};
function record(): Tape {
  const runs = Object.entries(LIST).map(([name, make]) => {
    const bot = make(), s = createSim(bot.start ?? LAUNCH), got = watched(s); while (s.phase !== 'settled') { s.tick(bot(s)); s.drain(); }
    const t = { name, code: encodeReplay(makeReplay(s, 'Recorded')), total: s.total, place: s.place, hashes: got.join('') };
    console.log(`${name.padEnd(24)} ${String(t.place).padStart(3)} ${(s.step / 60).toFixed(1).padStart(6)} s  ${s.doom ? `the end (${s.doom.cause})` : `$${(s.total / 1e6).toFixed(0)} M`}, ${t.code.length} characters, ${s.stats.impactPlace}`); s.free(); return t;
  });
  return { v: GAME.SIM_VERSION, runs };
}
export const recorded = (): Tape => JSON.parse(readFileSync(FILE, 'utf8')) as Tape;

/** Every way in a process of its own, a few at a time. */
async function check(only: string): Promise<boolean> {
  const all: Report[] = [], ways = Object.keys(WAYS), me = fileURLToPath(import.meta.url), t0 = Date.now(), want = recorded().runs.filter((q) => q.name.includes(only)).length * ways.length;
  const one = (way: string) => new Promise<void>((done) => { let buf = ''; const p = spawn(process.execPath, [...process.execArgv, me, '--way', way, only], { stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', (c: Buffer) => { buf += c; }); p.on('exit', () => { all.push(...buf.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Report)); done(); }); });
  const hand = async () => { for (let w = ways.shift(); w; w = ways.shift()) await one(w); }; await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, hand));
  for (const [w, { say }] of Object.entries(WAYS)) { const mine = all.filter((r) => r.way === w); console.log(`${say.padEnd(40)} ${mine.filter((r) => !r.bad).length} of ${mine.length} the same, ${(mine.reduce((n, r) => n + r.ms, 0) / mine.reduce((n, r) => n + r.steps, 0)).toFixed(2)} ms a step`); }
  const bad = all.filter((r) => r.bad); for (const r of bad) console.log(`  ${WAYS[r.way].say}: ${r.name}: ${r.bad}`);
  console.log(`Node ${process.version}, ${platform()} ${arch()}: ${all.length - bad.length} of ${want}, ${((Date.now() - t0) / 1000).toFixed(0)} s`); return !bad.length && all.length === want;
}

if (process.argv[1]?.endsWith('same.ts')) {
  const a = process.argv.slice(2); await initPhysics();
  if (a[0] === '--write') { const t = record(); writeFileSync(FILE, `{"v":${t.v},"runs":[\n${t.runs.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`); console.log(`${t.runs.length} runs written`); }
  else if (a[0] === '--way') { const t = recorded(); for (const r of fly(a[1], { ...t, runs: t.runs.filter((q) => q.name.includes(a[2] ?? '')) })) process.stdout.write(`${JSON.stringify(r)}\n`); }
  else if (!await check(a[0] ?? '')) process.exitCode = 1;
}
