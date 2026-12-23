/**
 * The camera as numbers: flies the playtest bots through the simulation at 60 pictures a second, with the real director and no picture, and measures what a viewer would complain about.
 *   npx tsx scripts/camera.ts [filter] [--trace] [--tall] [--n 20]
 * Per run, first contact until the clock runs out: metres to the wreck (median), share of the picture's width the wreck takes (median; share of the time below 12 %), share of the time it is hidden behind something, lens in a wall or a
 * vehicle (frames), lens height (median), cuts and the shortest time between two, largest unannounced jump (metres in one frame beyond what the wreck itself did), fastest turn (degrees per second, 99th percentile),
 * worst angle between "away from the camera" and "stick up", milliseconds per frame.
 */
import * as THREE from 'three';
import { SHIP, SIM_DT } from '../src/config.ts';
import { Director } from '../src/render/director.ts';
import { PlaceProbe } from '../src/render/director/probe.ts';
import { Street } from '../src/render/director/street.ts';
import type { FrameCtx } from '../src/render/module.ts';
import { createSim, initPhysics } from '../src/sim/sim.ts';
import { bots, type Bot } from './playtest.ts';

const args = process.argv.slice(2), has = (f: string) => args.includes(f), num = (f: string, d: number) => (has(f) ? +args[args.indexOf(f) + 1] : d), filter = args[0] && !args[0].startsWith('--') ? args[0] : '', aspect = has('--tall') ? 0.5 : 16 / 9, D2 = 180 / Math.PI;
const LIST = ['HQ, coast', 'HQ, burn', 'HQ, no touch', 'Bank, burn late', 'Consultants', 'Condos', 'refinery, coast', 'refinery, burn', 'fireworks', 'stadium', 'tnt', 'nuclear', 'cooling towers', 'grain silo', 'Mach 3 downtown', 'data center', 'freeway skid', 'freeway plunge', 'dealership', 'port', 'donut', 'suburb', 'strong', 'strong x5'];
const med = (a: number[], q = 0.5) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : NaN), wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export interface Row { name: string; dist: number; near: number; far: number; share: number; small: number; off: number; hid: number; wall: number; car: number; high: number; top: number; cuts: number; gap: number; jump: number; turn: number; stick: number; ms: number; worst: number; dive: number }
export async function film(name: string, bot: Bot, trace: boolean): Promise<Row> {
  const sim = createSim(), cam = new THREE.PerspectiveCamera(58, aspect, 1, 30000), D = new Director(cam), focus = D.focus, f = { sim, alpha: 0, dt: 0, realDt: 0, time: 0, camera: cam, renderer: null, quality: null, phase: sim.phase, focus } as unknown as FrameCtx;
  D.reset('chase'); let acc = 0, t = 0, since = -1, lastCut = -9, still = 0; const dt = 1 / 60, probe = new PlaceProbe(sim.layout), street = new Street(), was = new THREE.Vector3(), wq = new THREE.Quaternion(), wreckWas = new THREE.Vector3(), w = new THREE.Vector3(), v = new THREE.Vector3(), q = new THREE.Quaternion(), dir = new THREE.Vector3();
  const dist: number[] = [], share: number[] = [], high: number[] = [], turn: number[] = [], ms: number[] = [], stick: number[] = [], dive: number[] = []; let hid = 0, wall = 0, car = 0, small = 0, off = 0, cuts = 0, gap = 99, jump = 0, n = 0;
  while (sim.phase !== 'settled' && t < 120) {
    t += dt; acc += dt * sim.timeScale; while (acc >= SIM_DT) { sim.tick(bot(sim)); acc -= SIM_DT; } for (const b of sim.bodies) if (b.kind === 'rocket') b.hz = Math.min(b.hz, 4.55); const ev = sim.drain(); f.alpha = acc / SIM_DT; f.dt = dt * sim.timeScale; f.realDt = dt; f.phase = sim.phase; f.time += f.dt;
    const a = performance.now(); D.update(f, ev); ms.push(performance.now() - a); const p = cam.position, R = sim.rocket; w.set(R.prev[0] + (R.pos[0] - R.prev[0]) * f.alpha, R.prev[1] + (R.pos[1] - R.prev[1]) * f.alpha, R.prev[2] + (R.pos[2] - R.prev[2]) * f.alpha);
    if (sim.phase === 'approach') { v.copy(w).project(cam); dir.fromArray(R.vel).normalize().multiplyScalar(400).add(w).project(cam); dive.push(Math.hypot(dir.x, dir.y)); }
    if (sim.sinceImpact >= 0) {
      if (since < 0) since = t; n++; const d = p.distanceTo(w); if (R.live || t - since < 1) { dist.push(d); let lo = 9, hi = -9, half: number = SHIP.LENGTH / 2, r: number = SHIP.RADIUS; q.fromArray(R.quat); for (const b of sim.bodies) if (b.kind === 'rocket' && Math.abs(b.pos[0] - R.pos[0]) + Math.abs(b.pos[2] - R.pos[2]) < 0.1 && t - since > 1) { half = b.hz; r = Math.max(b.hx, b.hy); }
        for (const z of [-half, half]) for (const x of [-r, r]) for (const y of [-r, r]) { v.set(x, y, z).applyQuaternion(q).add(w).project(cam); if (v.z < 1) { lo = Math.min(lo, v.x); hi = Math.max(hi, v.x); } } const s = Math.max(0, (Math.min(hi, 1) - Math.max(lo, -1)) / 2); share.push(s); if (s < 0.12) small++; v.copy(w).project(cam); if (v.z > 1 || Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95) off++;
        if ((1 - probe.ray(sim, p.x, p.y, p.z, w.x, w.y + 1, w.z)) * d > 5) hid++; stick.push(Math.abs(wrap(Math.atan2(p.x - w.x, p.z - w.z) - D.steer))); }
      if (probe.roof(sim, p.x, p.y, p.z, 0.25) > -Infinity) { wall++; if (trace) console.log(`   ## wall +${(t - since).toFixed(2)}s eye=(${p.toArray().map((x) => x.toFixed(1))}) d=${d.toFixed(1)}`); } if (n % 3 === 0) { street.survey(sim.layout, sim, p.x, p.z, 14); if (street.top(p.x, p.y, p.z, 0) > -Infinity) car += 3; } high.push(p.y - probe.ground(p.x, p.z));
      if (D.cut) { cuts++; if (t - lastCut < gap && cuts > 1) gap = t - lastCut; lastCut = t; } else { const j = v.copy(p).sub(was).sub(dir.copy(w).sub(wreckWas)).length(); if (trace && j > 3) console.log(`   !! jump ${j.toFixed(1)} at +${(t - since).toFixed(2)}s eye ${v.copy(p).sub(was).length().toFixed(1)} wreck ${w.distanceTo(wreckWas).toFixed(1)}`); jump = Math.max(jump, j); turn.push((2 * Math.acos(Math.min(1, Math.abs(cam.quaternion.dot(wq)))) * D2) / dt); }
      if (trace && (n % 12 === 1 || D.cut)) console.log(`   +${(t - since).toFixed(1)}s ts=${sim.timeScale.toFixed(2)} wreck=(${w.toArray().map((x) => x.toFixed(0))}) v=${R.speed.toFixed(0)} eye=(${p.toArray().map((x) => x.toFixed(1))}) d=${d.toFixed(1)} share=${((share[share.length - 1] ?? 0) * 100).toFixed(0)}% fov=${cam.fov.toFixed(0)} az=${(wrap(Math.atan2(p.x - w.x, p.z - w.z) - D.steer) * D2).toFixed(0)}${D.cut ? ' CUT ' + (D as unknown as { crash: { why: string } }).crash.why : ''}${probe.roof(sim, p.x, p.y, p.z, 0.25) > -Infinity ? ' WALL' : ''}`);
    }
    was.copy(p); wq.copy(cam.quaternion); wreckWas.copy(w); if (!R.live && sim.sinceImpact > 0 && ++still > 60 * 14) break;
  }
  sim.free(); return { name, dist: med(dist), near: med(dist, 0.05), far: med(dist, 0.95), share: med(share), small: small / Math.max(1, share.length), off: off / Math.max(1, share.length), hid: hid / Math.max(1, share.length), wall, car, high: med(high), top: med(high, 0.95), cuts, gap, jump, turn: med(turn, 0.99), stick: med(stick, 0.98) * D2, ms: ms.reduce((a, b) => a + b, 0) / ms.length, worst: med(ms, 0.999), dive: med(dive, 0.9) };
}
const cell = (x: number, d = 1, w = 6) => x.toFixed(d).padStart(w), pc = (x: number, w = 5) => `${(x * 100).toFixed(0)}%`.padStart(w);
if (process.argv[1]?.includes('camera')) {
  await initPhysics(); const rows: Row[] = [], names = filter ? Object.keys(bots).filter((k) => k.includes(filter)) : LIST.slice(0, num('--n', LIST.length));
  console.log('run                 dist   (5..95 %)   share <12% off  hid  wall car high  top  cuts gap  jump turn stick  ms  worst aim');
  for (const k of names) { if (!bots[k]) continue; const r = await film(k, bots[k].bot(), has('--trace')); rows.push(r); console.log(`${r.name.padEnd(18)}${cell(r.dist)}${cell(r.near)}${cell(r.far)}  ${pc(r.share)}${pc(r.small)}${pc(r.off)}${pc(r.hid)} ${String(r.wall).padStart(4)}${String(r.car).padStart(4)}${cell(r.high, 1, 5)}${cell(r.top, 1, 5)} ${String(r.cuts).padStart(4)}${cell(r.gap, 1, 5)}${cell(r.jump, 1, 5)}${cell(r.turn, 0, 5)}${cell(r.stick, 0, 5)}${cell(r.ms, 2, 5)}${cell(r.worst, 1, 5)}${cell(r.dive, 2, 5)}`); }
  const m = (g: (r: Row) => number, q = 0.5) => med(rows.map(g), q); console.log(`median: ${m((r) => r.dist).toFixed(1)} m from the wreck, ${(m((r) => r.share) * 100).toFixed(0)} % of the width, under 12 % for ${(m((r) => r.small) * 100).toFixed(0)} % of the time, hidden ${(m((r) => r.hid) * 100).toFixed(0)} %, lens ${m((r) => r.high).toFixed(1)} m high; walls ${rows.reduce((a, r) => a + r.wall, 0)}, vehicles ${rows.reduce((a, r) => a + r.car, 0)}, worst jump ${m((r) => r.jump, 1).toFixed(1)} m`);
}
