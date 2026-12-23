/**
 * Scripted players for whole runs, from the launch or a drop-in to the invoice: balance, pacing, performance.
 *   npx tsx scripts/playtest.ts [name filter] [--trace] [--ledger] [--code] [--random N] [--zones place]
 * --random plays N simulated beginners: keyboard only, slow reactions, sloppy aim at something big, a coin flip for aftertouch. --zones flies at everything with a sign on it. scripts/measure.ts looks at the crash alone.
 */
import { DOCK, INPUT_EVERY, LAUNCH, LUNAR, SIM_DT, STEER } from '../src/config.ts';
import type { InputFrame, SimEvent, Start, Vec3, VisitorType } from '../src/types.ts';
import { clamp } from '../src/sim/dmath.ts';
import { stick } from '../src/sim/flight.ts';
import { ballOf, bearingOf, toLevel, turnBack } from '../src/sim/globe.ts';
import { Helm } from '../src/sim/helm.ts';
import { lunarHeight } from '../src/sim/moon.ts';
import { layoutOf, placeOf, PLACES, spaceLayout } from '../src/sim/places/index.ts';
import { encodeReplay, makeReplay } from '../src/sim/replay.ts';
import { Rng } from '../src/sim/rng.ts';
import { doomSeconds, isDoom } from '../src/sim/score.ts';
import { createSim, initPhysics, type RecordingSim, type RudSim } from '../src/sim/sim.ts';
import { visitorAt } from '../src/sim/visitors.ts';
import { hunter, line, TITLES, watch } from './measure.ts';

/** start: where the run has to begin for it to make sense. */
export type Bot = ((s: RecordingSim) => InputFrame) & { start?: Start };
const idle = (): InputFrame => ({ sx: 0, sy: 0, burn: false, boom: false }), wrap = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI, drop = (place: number): Start => ({ drop: true, place });
export const q7 = (v: number) => Math.round(clamp(v, -1, 1) * 7) + 0;
const LEVEL = [0, 1, 2, 3, 4, 5, 6, 7].map(stick);
/** Stick position for a wanted share (-1..1) of the full turn rate. */
export const lv = (f: number) => { const a = Math.abs(f); let n = 7; while (n && LEVEL[n] + LEVEL[n - 1] > 2 * a) n--; return f < 0 ? -n : n; };

const RAMP = [0, 2, 4, 6, 7];
/** What the keyboard makes of keys that are down or not (-1, 0, 1): the stick travels outwards in steps of 50 ms and springs back at once; both axes together stop at 6 (src/ui/input.ts). */
export function keyboard(): (s: RecordingSim, x: number, y: number, o: InputFrame) => void {
  const at = [0, 0], held = [0, 0], go = (k: number, v: number) => { if (v !== held[k]) { held[k] = v; at[k] = 0; } if (v) at[k] = Math.min(4, at[k] + 1); };
  return (s, x, y, o) => { if (s.step % INPUT_EVERY === 0) { go(0, x); go(1, y); } const most = x && y ? 6 : 7; o.sx = x * Math.min(most, RAMP[at[0]]) + 0; o.sy = y * Math.min(most, RAMP[at[1]]) + 0; };
}
/** Point the nose at a spot in the space the ship is flying in; a decent human. */
export function aim(s: RecordingSim, t: Vec3, out: InputFrame): void {
  const r = s.rocket, p = r.pos, dx = t[0] - p[0], dy = t[1] - p[1], dz = t[2] - p[2], law = s.globe ? (s.docked ? STEER.GLOBE_STACK : STEER.GLOBE) : s.docked ? STEER.DIVE_STACK : STEER.DIVE, top = Helm.top(law, r.speed), k = s.docked ? 2 : 5;
  out.sx = lv(-wrap(Math.atan2(-dx, -dz) - r.yaw) * Math.max(0.35, Math.cos(r.pitch)) * k / top); out.sy = lv((Math.atan2(dy, Math.hypot(dx, dz)) - r.pitch) * k / (top * STEER.PITCH));
}
/** Along the ground towards a place, engine on until the dive begins by itself. */
function course(s: RecordingSim, n: number, burn: boolean): InputFrame {
  const o = idle(), g = s.globe!, d = placeOf(n); o.burn = burn; if (g.lock?.place === n && Math.abs(g.lock.bearing) < 0.05) return o; o.sx = lv(bearingOf(g.up, g.ahead, ballOf(d.lat, d.lon)) * 4 / Helm.top(s.docked ? STEER.GLOBE_STACK : STEER.GLOBE, s.rocket.speed)); return o;
}
export const ring = spaceLayout().satellites.find((q) => q.ring)!;
/** Orbit and docking for somebody who wants the ring ship. until: metres before the port to stop burning; brake: how early to slow down, 1 = as late as physics allows. */
export function toRing(s: RecordingSim, until = 1250, brake = 1.25): InputFrame {
  const o = idle(), d = s.dock, g = s.globe;
  if (d) { o.sx = q7(d.rollError * 5); const goal = Math.sqrt(81 + 2 * DOCK.CLOSE_THRUST * Math.max(0, d.distance - 3) / brake); o.sy = d.distance > DOCK.HOLD + 3 ? 0 : q7((goal - d.closing) / 1.5); return o; }
  if (!g?.ring) return o; const p = toLevel(g, s.rocket.pos, g.ring.at); aim(s, p, o); o.burn = Math.hypot(p[0] - s.rocket.pos[0], p[1] - s.rocket.pos[1], p[2] - s.rocket.pos[2]) > until; return o;
}
/** Goes for one kind of visitor, wherever the best placed one will be if it keeps doing what it is doing. */
export function spotter(type: VisitorType, burn = false): Bot {
  const at: Vec3 = [0, 0, 0], was: Vec3 = [0, 0, 0];
  return Object.assign((s: RecordingSim) => {
    const o = idle(); if (s.phase !== 'approach') return s.sinceImpact >= 0 ? hunter(s as RudSim) : o; const p = s.rocket.pos, v = s.rocket.vel, sp = Math.hypot(...v), mine = s.layout.visitors.filter((d) => d.type === type); let best = 9, to: Vec3 = [0, 30, 0]; o.burn = burn;
    if (!mine.some((d) => s.visitorHit[d.id])) for (const d of mine) {
      visitorAt(d, s.time, at); visitorAt(d, s.time - 0.1, was); const l = Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]), t = Math.min(1.5, l / sp), q = [0, 1, 2].map((k) => at[k] + (at[k] - was[k]) * 10 * t) as Vec3;
      const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], c = (dx * v[0] + dy * v[1] + dz * v[2]) / (Math.hypot(dx, dy, dz) * sp), off = Math.acos(clamp(c, -1, 1)) / (0.3 + l / sp); if (off < best) { best = off; to = q; }
    }
    aim(s, to, o); return o;
  }, { start: drop(1) });
}
/** at: what to dive at, in the space of the place. via: points to fly through first. ride: with the ring ship on. */
export interface Plan { place: number; at: () => Vec3; via?: Vec3[]; ride?: boolean; launch?: boolean; burn?: boolean; after?: (s: RudSim) => InputFrame }
export function pilot(p: Plan): Bot {
  let leg = 0, to: Vec3 | null = null;
  return Object.assign((s: RecordingSim) => {
    if (s.sinceImpact >= 0) return (p.after ?? hunter)(s as RudSim);
    if (s.phase === 'docking' || (p.ride && !s.docked && s.phase === 'orbit' && s.globe?.ring)) return toRing(s);
    if (s.phase === 'orbit') return s.start.drop ? idle() : course(s, p.place, true);
    const o = idle(); if (s.phase !== 'approach') return o; const v = p.via, q = s.rocket.pos; while (v && leg < v.length && Math.hypot(v[leg][0] - q[0], v[leg][1] - q[1], v[leg][2] - q[2]) < 90) leg++;
    aim(s, v && leg < v.length ? v[leg] : (to ??= p.at()), o); o.burn = !!p.burn; return o;
  }, { start: p.launch || p.ride ? { drop: false, place: p.place } : drop(p.place) });
}
/** With the ring ship up to the Moon, then low over it towards a target. */
export function moonshot(id = -1, burnFrom = 0, via: Vec3[] = []): Bot {
  let path: Vec3[] | null = null;
  return Object.assign((s: RecordingSim) => {
    const o = idle(), p = s.rocket.pos, v = s.rocket.vel, L = layoutOf(1).lunar; if (s.sinceImpact >= 0) return o;
    if (s.phase === 'docking' || (s.phase === 'orbit' && !s.docked)) return toRing(s); if (s.globe) { const m = turnBack(s.globe.frame, s.space.moon); aim(s, [p[0] + m[0] * 1e6, p[1] + m[1] * 1e6, p[2] + m[2] * 1e6], o); o.burn = true; return o; }
    if (s.phase !== 'lunar' || s.phaseTime < LUNAR.TRANSFER || id < 0) return o; if (!path) { const t = L.targets[id]; path = [...via, [t.x, t.y + Math.min(t.h * 0.5, t.r), t.z]]; }
    const g = path.find((q) => q[2] < p[2] - 30) ?? path[path.length - 1], T = Math.max(0.12, (p[2] - g[2]) / -v[2] * 0.7); let climb = (g[1] - p[1]) / T; // whatever the ground ahead demands, if that is more
    for (let q = 0.08; q < 1.3; q += 0.08) { const z = p[2] + v[2] * q; if (z > g[2]) climb = Math.max(climb, (lunarHeight(L, p[0] + v[0] * q, z) + 52 - p[1]) / q); }
    o.sx = q7((g[0] - p[0]) / T / 150); o.sy = q7(climb / 105); o.burn = p[2] < burnFrom; return o;
  }, { start: LAUNCH });
}

/** The middle of a place, a landmark by name, or something with a sign on it. */
const centre = (): Vec3 => [0, 30, 0], zone = (n: number, id: string, y = 6) => (): Vec3 => { const z = layoutOf(n).zones.find((q) => q.id === id)!; return [z.x, y, z.z]; };
const role = (n: number, r: 'silo' | 'cooling' | 'power', up = 0.5) => (): Vec3 => { const L = layoutOf(n), S = L.structures[L.roles[r]![0]]; return [S.x, S.y + S.ny * S.sy * up, S.z]; };
export const bots: Record<string, { bot: () => Bot; want: string }> = {
  'hands off': { bot: () => idle, want: 'ends' }, 'burn only': { bot: () => (s) => ({ ...idle(), burn: s.sinceImpact < 0 }), want: '$0.3B-2B' },
  'New York': { bot: () => pilot({ place: 2, at: centre }), want: '$0.5B-4B' }, 'New York, burning': { bot: () => pilot({ place: 2, at: centre, burn: true }), want: '$1B-6B' }, 'New York, no touch': { bot: () => pilot({ place: 2, at: centre, after: idle }), want: '$0.3B-2B' },
  'Los Angeles': { bot: () => pilot({ place: 1, at: centre }), want: '$0.5B-4B' }, 'Los Angeles, launched': { bot: () => pilot({ place: 1, at: centre, launch: true }), want: '$0.5B-4B' },
  'nuclear': { bot: () => pilot({ place: 1, at: role(1, 'cooling') }), want: '$1B-6B' }, 'grain silo': { bot: () => pilot({ place: 1, at: role(1, 'silo'), after: idle }), want: '<$1B' }, 'freeway': { bot: () => pilot({ place: 1, at: zone(1, 'freeway', 12) }), want: '$0.5B-3B' },
  'San Diego': { bot: () => pilot({ place: 3, at: centre }), want: '$0.5B-4B' }, 'Nevada': { bot: () => pilot({ place: 4, at: centre }), want: '$0.5B-4B' },
  'sea': { bot: () => (s) => ({ ...idle(), sy: s.globe ? -7 : 0 }), want: '<$0.3B' }, 'fly past': { bot: () => Object.assign((s: RecordingSim) => ({ ...idle(), sy: s.phase === 'approach' ? 7 : 0 }), { start: drop(1) }), want: 'ends' },
  'ring, downtown': { bot: () => pilot({ place: 2, at: centre, ride: true, burn: true }), want: '2-3x' }, 'ring, coast': { bot: () => pilot({ place: 1, at: centre, ride: true }), want: '2-3x' },
  'ring, rammed': { bot: () => { const p = pilot({ place: 2, at: centre, launch: true }); return Object.assign((s: RecordingSim) => (s.phase === 'orbit' && s.globe?.ring ? { ...toRing(s, 0), burn: true } : p(s)), { start: LAUNCH }); }, want: 'n/a' },
  'moon, dirt': { bot: () => moonshot(), want: 'n/a' }, 'moon, mothership': { bot: () => moonshot(13, 0, [[-60, 150, -4760]]), want: '$3B-8B' }, 'mint': { bot: () => spotter('mint'), want: 'n/a' }, 'ufo': { bot: () => spotter('ufo', true), want: 'n/a' },
};
/** A first-timer with a keyboard: drops in somewhere, aims at something big and misses it by a bit, has heard of aftertouch or has not. */
export function novice(seed: number): Bot {
  const g = new Rng(1000 + seed), place = PLACES[seed % PLACES.length].n, big = layoutOf(place).structures.filter((x) => x.hero || x.cells > 90), t = g.pick(big), at: Vec3 = [t.x + g.range(-45, 45), g.range(0, 40), t.z + g.range(-45, 45)];
  const keen = g.chance(0.5), burns = g.chance(0.6), lag = g.int(12, 24), o = idle(), w = idle(), key = (v: number) => (v > 2 ? 1 : v < -2 ? -1 : 0), keys = keyboard(); let boomAt = -1, kx = 0, ky = 0;
  return Object.assign((s: RecordingSim) => {
    if (s.sinceImpact < 0) { if (s.step % lag === 0 && s.phase === 'approach') { aim(s, at, w); kx = key(w.sx); ky = key(w.sy); o.burn = burns && g.chance(0.6); } keys(s, kx, ky, o); return o; }
    o.burn = false; if (s.step % lag === 0) { const c = hunter(s as RudSim); kx = keen ? key(c.sx) : 0; ky = keen ? key(c.sy) : 0; } keys(s, kx, ky, o);
    if (s.boomReady && boomAt < 0) boomAt = s.step + g.int(20, 90); o.boom = boomAt >= 0 && s.step >= boomAt; if (!s.boomReady) boomAt = -1; return o;
  }, { start: drop(place) });
}

const money = (n: number) => (isDoom(n) ? `DOOM ${doomSeconds(n).toFixed(2)}s` : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : `$${(n / 1e6).toFixed(1)}M`);
export interface Result { name: string; total: number; mult: number; /** Seconds of flight. */ impact: number; crash: number; ticks: number[]; sim: RecordingSim; code: string; events: Record<string, number>; hashes: number[] }
export function play(name: string, bot: Bot, trace = false): Result {
  const s = createSim(bot.start ?? LAUNCH), ticks: number[] = [], events: Record<string, number> = {}, hashes: number[] = []; let impact = 0;
  while (s.phase !== 'settled' && s.step < 60 * 300) {
    const i = bot(s), t = performance.now(); s.tick(i); const ms = performance.now() - t; if (s.sinceImpact >= 0) { ticks.push(ms); if (!impact) impact = s.time; }
    for (const e of s.drain()) { events[e.t] = (events[e.t] ?? 0) + 1; if (trace) log(s, e); } if (s.step % 60 === 0) hashes.push(s.hash());
  }
  return { name, total: s.total, mult: s.multiplier, impact, crash: s.crashSeconds, ticks, sim: s, code: encodeReplay(makeReplay(s, 'Playtest')), events, hashes };
}
function log(s: RecordingSim, e: SimEvent): void {
  const t = `   ${(s.sinceImpact < 0 ? s.time : s.sinceImpact * SIM_DT).toFixed(2)}s ${s.phase}`;
  if (e.t === 'cluster') console.log(`${t} cluster ${e.id} ${s.layout.structures[e.s].name} cells=${e.cells} @${e.pos.map((v) => v.toFixed(0))}`);
  else if (['phase', 'lock', 'dry', 'arrive', 'dock', 'mach', 'boom', 'boomReady', 'pickup', 'satellite', 'impact', 'clusterEnd', 'wave', 'medal', 'silo', 'failsafe', 'meltdown', 'doom'].includes(e.t) || (e.t === 'explosion' && e.radius > 12)) console.log(t, JSON.stringify(e).slice(0, 200));
}

if (process.argv[1]?.includes('playtest')) {
  await initPhysics(); const args = process.argv.slice(2), has = (f: string) => args.includes(f), num = (f: string) => (has(f) ? +args[args.indexOf(f) + 1] : 0), filter = args[0] && !args[0].startsWith('--') ? args[0].toLowerCase() : '';
  console.log(`${'player'.padEnd(22)} flight${TITLES}`); const totals: number[] = [];
  /** The way there, then the same numbers as scripts/measure.ts. */
  const go = (name: string, bot: Bot, want: string) => {
    const s = createSim(bot.start ?? LAUNCH) as RudSim; while (s.sinceImpact < 0 && s.phase !== 'settled' && s.step < 60 * 300) { s.tick(bot(s)); for (const e of s.drain()) if (has('--trace')) log(s, e); } const t = s.time;
    const r = watch(s, bot, name, has('--trace')); totals.push(s.total); console.log(line(r, `${t.toFixed(1)} s`.padStart(7), `${want}  ${s.layout.def.name} ${s.stats.impactPlace} ${Math.round(s.stats.impactSpeed)} m/s${s.doom ? ' DOOM' : ''}`));
    if (has('--ledger')) for (const l of [...s.ledger.values()].sort((a, b) => b.value - a.value).slice(0, 16)) console.log(`      ${l.label.padEnd(44)} ${money(l.value).padStart(9)} ${l.kind}`); if (has('--code')) console.log(encodeReplay(makeReplay(s, 'Playtest'))); s.free();
  };
  const zones = num('--zones'), rand = num('--random'); if (zones) for (const z of layoutOf(zones).zones) go(z.name, pilot({ place: zones, at: () => [z.x, 6, z.z] }), '');
  else if (!rand) for (const [n, b] of Object.entries(bots)) if (n.toLowerCase().includes(filter)) go(n, b.bot(), b.want);
  for (let k = 0; k < rand; k++) go(`novice ${k}`, novice(k), '');
  if (rand) { totals.sort((a, b) => a - b); console.log(`novices: median ${money(totals[rand >> 1])}, min ${money(totals[0])}, max ${money(totals[rand - 1])}`); }
}
