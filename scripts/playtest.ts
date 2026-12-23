/**
 * Scripted players: balance, pacing and performance of the simulation. npx tsx scripts/playtest.ts [name filter] [--trace] [--ledger] [--code] [--random N]
 * --random plays N simulated beginners: keyboard-only full-lock steering, slow reactions, sloppy aim at some landmark, a coin flip for aftertouch.
 */
import { DOCK, INPUT_EVERY, LUNAR, ROCKET, SIM_DT, STEER } from '../src/config.ts';
import type { InputFrame, SimEvent, Vec3, VisitorType } from '../src/types.ts';
import { clamp } from '../src/sim/dmath.ts';
import { stick } from '../src/sim/flight.ts';
import { satelliteAt } from '../src/sim/orbital.ts';
import { lunarHeight } from '../src/sim/moon.ts';
import { createSim, defaultCity, encodeReplay, initPhysics, makeReplay, type RecordingSim } from '../src/sim/sim.ts';
import { Rng } from '../src/sim/rng.ts';
import { visitorAt } from '../src/sim/visitors.ts';
import { doomSeconds, isDoom } from '../src/sim/score.ts';

export type Bot = (s: RecordingSim) => InputFrame;
const idle = (): InputFrame => ({ sx: 0, sy: 0, burn: false, boom: false });
export const q7 = (v: number) => Math.round(clamp(v, -1, 1) * 7);
const LEVEL = [0, 1, 2, 3, 4, 5, 6, 7].map(stick);
/** Stick position for a wanted share (-1..1) of the full turn rate or slide. */
export const lv = (f: number) => { const a = Math.abs(f); let n = 7; while (n && LEVEL[n] + LEVEL[n - 1] > 2 * a) n--; return f < 0 ? -n : n; };
const city = defaultCity(), zone = (id: string) => city.zones.find((z) => z.id === id)!;

/** What the keyboard makes of keys that are down or not (-1, 0, 1), in flight: the stick travels outwards over a few input frames and springs back at once. */
export function keyboard(): (s: RecordingSim, x: number, y: number, o: InputFrame) => void {
  const at = [0, 0], go = (k: number, v: number) => (at[k] = !v ? 0 : v > 0 ? Math.min(7, Math.max(0, at[k]) + (at[k] > 0 ? 2 : 3)) : Math.max(-7, Math.min(0, at[k]) - (at[k] < 0 ? 2 : 3)));
  return (s, x, y, o) => { if (s.phase === 'crash' || s.phase === 'docking') { o.sx = x * 7; o.sy = y * 7; at[0] = at[1] = 0; return; } if (s.step % INPUT_EVERY === 0) { go(0, x); go(1, y); } o.sx = at[0]; o.sy = at[1]; };
}
/** Point the nose at a spot; lag-compensated, a decent human. */
export function aim(s: RecordingSim, t: Vec3, out: InputFrame): void {
  const p = s.rocket.pos, dx = t[0] - p[0], dy = t[1] - p[1], dz = t[2] - p[2], h = Math.sqrt(dx * dx + dz * dz);
  let ey = Math.atan2(-dx, -dz) - s.rocket.yaw; if (ey > Math.PI) ey -= 2 * Math.PI; if (ey < -Math.PI) ey += 2 * Math.PI;
  const k = (s.docked ? 1.6 : 6) / ((s.docked ? STEER.STACK_RATE : STEER.RATE) * Math.PI / 180); out.sx = lv(-ey * Math.cos(s.rocket.pitch) * k); out.sy = lv((Math.atan2(dy, h) - s.rocket.pitch) * k);
}
/** Chase satellites, by id. full: burn all the way (some of them can only be caught that way). */
function chase(s: RecordingSim, ids: number[], full: boolean): InputFrame {
  const o = idle(), p = s.rocket.pos, at: Vec3 = [0, 0, 0]; o.burn = full; let best = Infinity;
  for (const id of ids) { if (s.satelliteHit[id]) continue; const d = city.satellites[id]; satelliteAt(d, s.time, at); const gap = p[2] - at[2], t = gap / (s.rocket.speed + (d.vel?.[2] ?? 0)); if (gap < 0 || t < 0 || t > best) continue; best = t; const T = Math.max(0.1, t * 0.6); o.sx = lv((at[0] - p[0]) / T / STEER.SLIDE_X); o.sy = lv((at[1] - p[1]) / T / STEER.SLIDE_Y); }
  return o;
}
export const ring = city.satellites.find((q) => q.ring)!;
/** Orbit and docking for somebody who wants the ring ship. until: metres before the port to stop burning; brake: how early to slow down, 1 = as late as physics allows. */
export function toRing(s: RecordingSim, until = 1250, brake = 1.25): InputFrame {
  const o = idle(), p = s.rocket.pos, gap = p[2] - ROCKET.LENGTH / 2 - ring.z - ring.ring!.port, d = s.dock;
  if (d) { o.sx = q7(d.rollError * 5); const goal = Math.sqrt(81 + 2 * DOCK.CLOSE_THRUST * Math.max(0, d.distance - 3) / brake); o.sy = d.distance > DOCK.HOLD + 3 ? 0 : q7((goal - d.closing) / 1.5); return o; }
  o.sx = lv((ring.x - p[0]) / 0.32 / STEER.SLIDE_X); o.sy = lv((ring.y - p[1]) / 0.32 / STEER.SLIDE_Y); o.burn = gap > until; return o;
}
/** Goes for the UFOs or the breath mints: heads for where they live, then for wherever the best placed one will be if it keeps doing what it is doing. */
export function spotter(type: VisitorType, burn = false): Bot {
  const mine = city.visitors.filter((v) => v.type === type), at: Vec3 = [0, 0, 0], was: Vec3 = [0, 0, 0], home: Vec3 = type === 'mint' ? [-430, 60, 860] : [city.base.x, 200, city.base.z];
  return (s) => {
    const o = idle(); if (s.phase !== 'approach') return s.phase === 'crash' ? hunter(null)(s) : o; const p = s.rocket.pos, v = s.rocket.vel, sp = Math.hypot(...v); let best = 0.12, to: Vec3 = home; o.burn = burn;
    if (mine.some((d) => s.visitorHit[d.id])) { aim(s, S('AI Startup', 0.25), o); o.burn = true; return o; } // that will do
    for (const d of mine) {
      if (s.visitorHit[d.id]) continue; visitorAt(d, s.time, at); visitorAt(d, s.time - 0.1, was); const l = Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]), t = Math.min(0.5, l / sp), q: Vec3 = [0, 1, 2].map((k) => at[k] + (at[k] - was[k]) * 10 * t) as Vec3;
      const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], c = (dx * v[0] + dy * v[1] + dz * v[2]) / (Math.hypot(dx, dy, dz) * sp), off = Math.acos(Math.min(1, c)) / (0.3 + l / sp); if (l < 1500 && off < best) { best = off; to = q; }
    }
    aim(s, to, o); if (to === home && type === 'mint' && p[2] < 1250) o.sy = Math.max(o.sy, lv((-0.06 - s.rocket.pitch) * 6)); return o;
  };
}
interface Plan { ride?: boolean; sats?: number[]; dash?: boolean; target: Vec3; via?: Vec3[]; burn?: (s: RecordingSim) => boolean; orbit?: number[]; after?: Bot }
/** orbit: ids of the pickups to thread. */
function pilot(p: Plan): Bot {
  let leg = 0;
  return (s) => {
    const o = idle(), r = s.rocket;
    if (p.ride && (s.phase === 'docking' || (s.phase === 'orbit' && !s.docked))) return toRing(s);
    if (s.phase === 'orbit' && p.sats) return chase(s, p.sats, !!p.dash);
    if (s.phase === 'orbit') {
      const goal = city.pickups.filter((k) => k.stage === 'orbit' && (p.orbit ?? []).includes(k.id) && k.z < r.pos[2] - 5).sort((a, b) => b.z - a.z)[0];
      if (goal) { o.sx = q7((goal.x - r.pos[0]) / 16); o.sy = q7((goal.y - r.pos[1]) / 16); }
      else if (p.orbit) { o.sx = q7(r.pos[0] > 40 ? -1 : r.pos[0] < 40 ? 0.6 : 0); }
      else { o.sx = q7((26 - r.pos[0]) / 12); o.sy = q7((-52 - r.pos[1]) / 12); } // slip under the briefing ring
    } else if (s.phase === 'approach') {
      while (p.via && leg < p.via.length && r.pos[2] < p.via[leg][2] + 20) leg++;
      aim(s, p.via && leg < p.via.length ? p.via[leg] : p.target, o); o.burn = p.burn ? p.burn(s) : false;
    } else if (s.phase === 'crash') Object.assign(o, p.after ? p.after(s) : hunter(null)(s));
    return o;
  };
}
/** Steers the wreck at the priciest standing thing nearby and booms whenever it can. */
function hunter(prefer: Vec3 | null, booms = true): Bot {
  return (s) => {
    const o = idle(), r = s.rocket; if (!r.live) return o;
    let best = -1, bx = 0, bz = 0; const alive = s.cellAlive;
    for (const S of city.structures) {
      const dx = S.x - r.pos[0], dz = S.z - r.pos[2], d = Math.hypot(dx, dz); if (d > 190 || d < 12) continue;
      let n = 0; for (let k = 0; k < S.cells; k += 3) n += alive[S.cell0 + k]; let v = n * S.cellValue / (60 + d); if (prefer && Math.hypot(S.x - prefer[0], S.z - prefer[2]) < 60) v *= 5;
      if (v > best) { best = v; bx = dx; bz = dz; }
    }
    if (best > 0) { const h = headingOf(s), l = Math.hypot(bx, bz) + 1e-6; bx /= l; bz /= l; o.sx = q7(-h[1] * bx + h[0] * bz); o.sy = q7(h[0] * bx + h[1] * bz); }
    o.boom = booms && s.boomReady && r.speed < 40 && r.pos[1] < 20 && s.sinceImpact % 6 < 3;
    return o;
  };
}
/** Keep the wreck on the freeway, eastbound. */
const skid: Bot = (s) => { const o = idle(), r = s.rocket, h = headingOf(s), x = 1, z = clamp((420 - r.pos[2]) / 12, -1, 1); o.sx = q7(-h[1] * x + h[0] * z); o.sy = q7(h[0] * x + h[1] * z); o.boom = s.boomReady && r.speed < 30 && s.sinceImpact % 6 < 3; return o; };
/** Into the upper right corner on full throttle, then low over the Moon towards a target. */
export function moonshot(id: number, burnFrom = -2600, via: [number, number, number][] = []): Bot {
  const t = city.lunar.targets[id], path: [number, number, number][] = [...via, [t.x, t.y + Math.min(t.h * 0.5, t.r), t.z]];
  return (s) => {
    const o = idle(), p = s.rocket.pos, v = s.rocket.vel;
    if (s.phase === 'docking' || (s.phase === 'orbit' && !s.docked)) return toRing(s); if (s.phase === 'orbit') { o.sx = o.sy = 7; o.burn = true; return o; }
    if (s.phase !== 'lunar' || s.phaseTime < LUNAR.TRANSFER) return s.phase === 'crash' ? hunter(null)(s) : o;
    const g = path.find((q) => q[2] < p[2] - 30) ?? path[path.length - 1], T = Math.max(0.12, (p[2] - g[2]) / -v[2] * 0.7);
    let climb = (g[1] - p[1]) / T; // whatever the ground ahead demands, if that is more
    for (let q = 0.08; q < 1.3; q += 0.08) { const z = p[2] + v[2] * q; if (z > g[2]) climb = Math.max(climb, (lunarHeight(city.lunar, p[0] + v[0] * q, z) + 52 - p[1]) / q); }
    o.sx = q7((g[0] - p[0]) / T / 150); o.sy = q7(climb / 105); o.burn = p[2] < burnFrom; return o;
  };
}
const headingOf = (s: RecordingSim) => { const w = (s as unknown as { wreck: { hx: number; hz: number } }).wreck; return [w.hx, w.hz]; };

const hero = (n: string) => city.structures.find((s) => s.name.startsWith(n))!;
const S = (n: string, frac: number): Vec3 => { const s = hero(n); return [s.x, s.y + s.ny * s.sy * frac, s.z]; };
const sat = (n: string) => city.satellites.find((q) => q.label.startsWith(n))!.id;
const Z = (id: string, y = 2): Vec3 => [zone(id).x, y, zone(id).z];
const burnAll = () => true, burnLate = (s: RecordingSim) => s.rocket.pos[2] < 1500;
export const bots: Record<string, { bot: () => Bot; want: string }> = {
  'no input': { bot: () => idle, want: '$150M-600M' },
  'burn only': { bot: () => (s) => ({ ...idle(), burn: s.phase === 'approach' }), want: 'n/a' },
  'HQ, coast': { bot: () => pilot({ target: S('AI Startup', 0.25) }), want: '$1.5B-5B' },
  'HQ, burn': { bot: () => pilot({ target: S('AI Startup', 0.2), burn: burnAll }), want: '$1.5B-5B' },
  'HQ, no touch': { bot: () => pilot({ target: S('AI Startup', 0.25), after: idle }), want: '$1B-4B' },
  'Bank, burn late': { bot: () => pilot({ target: S('First National', 0.25), burn: burnLate }), want: '$1.5B-5B' },
  'Consultants': { bot: () => pilot({ target: S('Management', 0.3) }), want: '$1.5B-5B' },
  'Condos': { bot: () => pilot({ target: S('Luxury', 0.2) }), want: '$1B-5B' },
  'refinery, coast': { bot: () => pilot({ target: Z('refinery', 8) }), want: '$0.8B-4B' },
  'refinery, burn': { bot: () => pilot({ target: Z('refinery', 8), burn: burnLate }), want: '$0.8B-4B' },
  'fireworks': { bot: () => pilot({ target: Z('fireworks', 6) }), want: '$0.8B-4B' },
  'stadium': { bot: () => pilot({ target: [zone('stadium').x + 68, 12, zone('stadium').z + 10] }), want: '$0.8B-4B' },
  'tnt': { bot: () => pilot({ target: [432, 6, 38] }), want: '$1.5B-8B' },
  'tnt, burn': { bot: () => pilot({ target: [432, 6, 38], burn: burnAll }), want: '$1.5B-8B' },
  'nuclear': { bot: () => pilot({ target: [412, 12, -164], burn: burnLate }), want: '$1.5B-8B' },
  'cooling towers': { bot: () => pilot({ target: [412, 30, -123] }), want: '$1.5B-8B' },
  'grain silo': { bot: () => pilot({ target: [336, 14, -336], after: idle }), want: '<$300M' },
  'Mach 3 downtown': { bot: () => pilot({ target: S('AI Startup', 0.45), burn: burnAll }), want: '$2B-6B' },
  'moon, dirt': { bot: () => (s) => s.phase === 'docking' || (s.phase === 'orbit' && !s.docked) ? toRing(s) : s.phase === 'orbit' ? { sx: 7, sy: 7, burn: true, boom: false } : idle(), want: 'n/a' },
  'moon, mothership': { bot: () => moonshot(13, 0, [[-60, 150, -4760]]), want: '$3B-8B' },
  'moon, core': { bot: () => moonshot(17, 0, [[130, 190, -3750], [198, 130, -5000], [186, 95, -5985], [170, 72, -6250]]), want: 'doom' },
  'ring, rammed': { bot: () => (s) => { const o = pilot({ target: S('AI Startup', 0.25) })(s); if (s.phase !== 'orbit') return o; const i = toRing(s, 0); return { ...i, burn: true }; }, want: '$4B-9B' },
  'ring, downtown': { bot: () => pilot({ ride: true, target: S('AI Startup', 0.25), burn: burnAll }), want: '2-3x' },
  'ring, coast': { bot: () => pilot({ ride: true, target: S('First National', 0.25) }), want: '2-3x' },
  'ring, east': { bot: () => pilot({ ride: true, target: Z('refinery', 8), burn: burnAll }), want: '2-3x' },
  'space station': { bot: () => pilot({ sats: [sat('Space Station')], target: S('AI Startup', 0.25) }), want: '$4B-9B' },
  'telescope': { bot: () => pilot({ sats: [sat('Space Telescope')], target: Z('refinery', 8) }), want: '$4B-9B' },
  'orbital sweep': { bot: () => pilot({ sats: city.satellites.filter((q) => !q.vel).map((q) => q.id), target: S('First National', 0.25), burn: burnLate }), want: '$4B-12B' },
  'orbital chase': { bot: () => pilot({ sats: city.satellites.filter((q) => q.vel).map((q) => q.id), dash: true, target: S('First National', 0.25), burn: burnLate }), want: '$4B-12B' },
  'data center': { bot: () => pilot({ target: Z('datacenter', 8) }), want: '$0.8B-4B' },
  'freeway skid': { bot: () => pilot({ via: [[-520, 430, 1500], [-430, 140, 900]], target: [-160, 14, 425], after: skid }), want: '$0.8B-4B' },
  'freeway plunge': { bot: () => pilot({ target: [40, 10, 420] }), want: '$0.8B-4B' },
  'dealership': { bot: () => pilot({ target: Z('dealership', 1) }), want: 'n/a' },
  'port': { bot: () => pilot({ target: Z('port', 4) }), want: 'n/a' },
  'donut': { bot: () => pilot({ target: [city.donut.x, 4, city.donut.z + 14] }), want: 'n/a' },
  'suburb': { bot: () => pilot({ target: [170, 2, -336] }), want: 'n/a' },
  'harbour miss': { bot: () => pilot({ target: [-20, -20, 800] }), want: '<$5M' },
  'desert base': { bot: () => pilot({ target: [city.base.x + 40, 8, city.base.z], burn: burnLate }), want: '<$400M' },
  'desert base, dud': { bot: () => pilot({ target: [city.base.x - 60, 1, city.base.z + 90] }), want: '<$200M' },
  'navy': { bot: () => pilot({ target: [-430, 2, 760] }), want: '<$900M' },
  'biped': { bot: () => pilot({ target: [city.biped.x, city.biped.y, city.biped.z] }), want: '$74.0M' },
  'mint': { bot: () => spotter('mint'), want: 'n/a' },
  'ufo': { bot: () => spotter('ufo', true), want: 'n/a' },
  'fly past': { bot: () => (s) => ({ ...idle(), sy: s.phase === 'approach' ? 7 : 0 }), want: 'ends' },
  'hills': { bot: () => (s) => ({ ...idle(), sy: s.phase === 'approach' && s.rocket.pitch < -0.2 ? 7 : 0, sx: s.phase === 'approach' && s.rocket.yaw < 1 ? -7 : 0 }), want: 'ends' },
  'strong': { bot: () => pilot({ orbit: [8, 9, 10], via: [[-60, 1420, 1990], [142, 860, 1240], [30, 420, 760]], target: S('AI Startup', 0.16), burn: (s) => s.rocket.pos[2] < 1200 && s.rocket.fuel > 0.72, after: hunter(null) }), want: '$8B-25B' },
  'strong x5': { bot: () => pilot({ orbit: [8, 10], via: [[-60, 1420, 1990], [-300, 760, 1090], [-205, 205, 470]], target: S('Luxury', 0.12), after: hunter(null) }), want: '$8B-25B' },
};
/** A first-timer with a keyboard. */
export function novice(seed: number): Bot {
  const g = new Rng(1000 + seed), t = g.pick(city.structures.filter((x) => x.hero || x.cells > 150)), at: Vec3 = [t.x + g.range(-45, 45), g.range(0, 40), t.z + g.range(-45, 45)];
  const keen = g.chance(0.5), burns = g.chance(0.6), lag = g.int(12, 24), o = idle(); let boomAt = -1; const chase = hunter(null, false), key = (v: number) => (v > 2 ? 1 : v < -2 ? -1 : 0), keys = keyboard(); let kx = 0, ky = 0; const w = idle();
  return (s) => {
    if (s.phase !== 'crash') { if (s.step % lag === 0) { if (s.phase === 'approach') { aim(s, at, w); kx = key(w.sx); ky = key(w.sy); o.burn = burns && g.chance(0.6); } else { kx = g.pick([-1, 0, 0, 1]); ky = g.pick([-1, 0, 0, 1]); o.burn = burns && g.chance(0.5); } } keys(s, kx, ky, o); return o; }
    if (s.step % lag === 0) { const c = chase(s); o.sx = keen ? 7 * key(c.sx) : 0; o.sy = keen ? 7 * key(c.sy) : 0; }
    if (s.boomReady && boomAt < 0) boomAt = s.step + g.int(20, 90); o.boom = boomAt >= 0 && s.step >= boomAt; if (!s.boomReady) boomAt = -1; return o;
  };
}
const money = (n: number) => isDoom(n) ? `DOOM ${doomSeconds(n).toFixed(2)}s` : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : `$${(n / 1e6).toFixed(1)}M`;
export interface Result { name: string; total: number; mult: number; impact: number; crash: number; ticks: number[]; sim: RecordingSim; code: string; events: Record<string, number>; hashes: number[] }
export function play(name: string, bot: Bot, trace = false): Result {
  const s = createSim(city), ticks: number[] = [], events: Record<string, number> = {}, hashes: number[] = []; let impact = 0, next = 0;
  while (s.phase !== 'settled' && s.step < 60 * 80) {
    const i = bot(s), t = performance.now(); s.tick(i); const ms = performance.now() - t; if (s.sinceImpact >= 0) { ticks.push(ms); if (!impact) impact = s.time; }
    for (const e of s.drain()) { events[e.t] = (events[e.t] ?? 0) + 1; if (trace) log(s, e); }
    if (trace && s.sinceImpact >= next && s.sinceImpact >= 0) { next += 30; const r = s.rocket; console.log(`   t=${(s.sinceImpact * SIM_DT).toFixed(1)}s real=${s.crashSeconds.toFixed(1)} ts=${s.timeScale.toFixed(2)} wreck=(${r.pos.map((v) => v.toFixed(0))}) v=${r.speed.toFixed(0)} live=${+r.live} meter=${s.boomMeter.toFixed(2)} ${money(s.damage)} cars=${s.stats.vehicles} clusters=${s.clusters.filter((c) => !c.done).length}/${s.clusters.length} bodies=${s.bodies.length} active=${s.bodies.filter((b) => !b.asleep).length} ms=${ms.toFixed(1)}`); }
    if (s.step % 60 === 0) hashes.push(s.hash());
  }
  return { name, total: s.total, mult: s.multiplier, impact, crash: s.crashSeconds, ticks, sim: s, code: encodeReplay(makeReplay(s, 'Playtest')), events, hashes };
}
function log(s: RecordingSim, e: SimEvent): void {
  const t = `   +${(s.sinceImpact * SIM_DT).toFixed(2)}s`;
  if (e.t === 'cluster') console.log(`${t} cluster ${e.id} ${city.structures[e.s].name} cells=${e.cells} @${e.pos.map((v) => v.toFixed(0))}`);
  else if (e.t === 'explosion' && e.radius > 12) console.log(`${t} explosion ${e.kind} p=${e.power.toFixed(1)} R=${e.radius.toFixed(0)} @${e.pos.map((v) => v.toFixed(0))}`);
  else if (e.t === 'boom' || e.t === 'boomReady' || e.t === 'pickup' || e.t === 'satellite' || e.t === 'impact' || e.t === 'clusterEnd') console.log(t, JSON.stringify(e).slice(0, 200));
}
export function row(r: Result, want = ''): string {
  const T = [...r.ticks].sort((a, b) => a - b), avg = T.reduce((a, b) => a + b, 0) / Math.max(1, T.length), s = r.sim.stats;
  return [r.name.padEnd(16), money(r.total).padStart(9), `x${r.mult}`.padStart(5), money(r.sim.damage).padStart(9), `${r.impact.toFixed(1)}s`.padStart(6), `${r.crash.toFixed(1)}s`.padStart(6), String(s.vehicles).padStart(4), String(s.collapsed).padStart(4), String(s.booms).padStart(3), String(s.biggestChain).padStart(4), String(s.impactSpeed.toFixed(0)).padStart(4), avg.toFixed(2).padStart(5), (T[Math.floor(T.length * 0.99)] ?? 0).toFixed(1).padStart(5), (T[T.length - 1] ?? 0).toFixed(1).padStart(5), String(r.code.length).padStart(4), String(r.sim.bodies.length).padStart(4), want.padEnd(12), s.impactPlace].join(' ');
}
const HEAD = 'bot                  total  mult    damage impact crash cars clps bm chain m/s   avg   p99   max char body want         place';

if (process.argv[1]?.includes('playtest')) {
  await initPhysics(); const args = process.argv.slice(2), trace = args.includes('--trace'), ledger = args.includes('--ledger'), rand = args.includes('--random') ? +args[args.indexOf('--random') + 1] : args[0] && !args[0].startsWith('--') ? 0 : 20;
  const filter = args[0] && !args[0].startsWith('--') ? args[0] : '';
  play('warmup', idle).sim.free(); console.log(HEAD);
  for (const [n, b] of Object.entries(bots)) {
    if (!n.includes(filter)) continue; const r = play(n, b.bot(), trace); console.log(row(r, b.want));
    if (ledger) { const it = [...r.sim.ledger.values()].sort((a, b) => b.value - a.value); for (const l of it.slice(0, 14)) console.log(`      ${l.label.padEnd(34)} ${money(l.value).padStart(9)} ${l.kind}`); console.log('     ', JSON.stringify(r.events)); }
    if (args.includes('--code')) console.log(r.code);
    r.sim.free();
  }
  const totals: number[] = [];
  for (let k = 0; k < rand; k++) {
    const r = play(`novice ${k}`, novice(k), false);
    totals.push(r.total); console.log(row(r)); r.sim.free();
  }
  if (rand) { totals.sort((a, b) => a - b); console.log(`novices: median ${money(totals[rand >> 1])}, min ${money(totals[0])}, max ${money(totals[rand - 1])}`); }
}
