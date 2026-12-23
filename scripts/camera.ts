/**
 * The camera as numbers: flies whole runs at 60 pictures a second, with the real director and no picture, and measures what a viewer would complain about.
 *   npx tsx scripts/camera.ts [filter] [--trace] [--tall] [--n 24]
 * First contact until the clock runs out: metres to the wreck (median, 5 %, 95 %), share of the picture's width the wreck takes (median; share of the time below 12 %; share of the time it is out of the picture),
 * share of the time it is hidden behind something and the same for the first 1.2 seconds, pictures with the lens in a wall or a vehicle, lens height above the ground (median) and above the wreck (median), cuts and the shortest time between two, largest unannounced
 * step (metres in one picture, by itself or beyond what the wreck did, whichever is less), fastest turn (degrees per second, 99 %), worst angle between "away from the camera" and "stick up" (98 %), milliseconds per picture (mean, 99.9 %).
 *   --places 3,6 [--each 5]: other places than New York and Los Angeles, and how many targets in each. --studio: the seven flights of the photo studio, __rud.dropIn(1..7).
 *   --special: the ring ship, the Moon, visitors, the sea (scripts/playtest.ts) instead of the landmarks of New York and Los Angeles.
 *   --fps 30: as on a slow machine, and as the photo studio does it (two steps of the simulation between two pictures).
 *   --film: makes the clip of every run instead and measures that: its length, the shots, pictures in walls, share of the time the subject is hidden, metres to it, first sight of it.
 *   --tour: runs every crash, then the round of the damage after it.
 *   --sheet out.png [--every 0.5] [--from 0] [--cols 5] [--size 384]: a contact sheet of the run, drawn as shaded boxes (greybox.ts); with --film of its clip. Seconds count from the first picture, --crash: from contact; --at wide (contact, blind, dash, track...): only shots of that name, --after 0.35 s and then --every 1 s, --max so many per run.
 * Before it: how far from the middle of the picture the point is that the ship flies at (90 %, 1 = the edge), and the largest step of the camera as seen from the ship, metres and degrees, the change of worlds included.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { Film } from '../src/clip/film.ts';
import { INPUT_EVERY, SHIP, SIM_DT } from '../src/config.ts';
import { Director } from '../src/render/director.ts';
import { PlaceProbe, walled } from '../src/render/director/probe.ts';
import { Street } from '../src/render/director/street.ts';
import { type Grove, planted } from '../src/render/director/trees.ts';
import type { FrameCtx } from '../src/render/module.ts';
import { plan as plant } from '../src/render/street/plan.ts';
import { createSim, initPhysics, makeReplay, type RecordingSim, replayInput } from '../src/sim/sim.ts';
import type { InputFrame, PlaceLayout, SimEvent, SimView, Start } from '../src/types.ts';
import { Grey, Sheet } from './greybox.ts';
import { bots, moonshot } from './playtest.ts';

const args = process.argv.slice(2), has = (f: string) => args.includes(f), num = (f: string, d: number) => (has(f) ? +args[args.indexOf(f) + 1] : d), filter = args[0] && !args[0].startsWith('--') ? args[0] : '', aspect = has('--tall') ? 0.5 : 16 / 9, D2 = 180 / Math.PI;
const med = (a: number[], q = 0.5) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : NaN), wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2)), q7 = (v: number) => Math.max(-7, Math.min(7, Math.round(v)));

const sheet = has('--sheet') ? args[args.indexOf('--sheet') + 1] : '', cols = num('--cols', aspect < 1 ? 10 : 5), size = num('--size', aspect < 1 ? 150 : 384), every = num('--every', 0.5), start = num('--from', 0), at = has('--at') ? args[args.indexOf('--at') + 1] : '';
/** Takes a picture every so often; the names of what is on it go to the console. */
class Photographer {
  private g = new Grey(size, Math.round(size / aspect)); private s = new Sheet(size, Math.round(size / aspect), cols, Math.max(1, Math.ceil(num('--pics', 20) / cols))); private next = start; private notes: string[] = []; private taken = 0;
  run(name: string): void { this.next = start; this.taken = 0; this.g.clear(); this.notes.push(`\n${name}:`); }
  see(t: number, sim: SimView, cam: THREE.PerspectiveCamera, alpha: number, ev: readonly SimEvent[], dt: number, note = ''): void { this.g.see(ev, dt); if (at) { if (!note.startsWith(at)) { this.next = -1; return; } if (this.next < 0) this.next = t + num('--after', 0.35); } if (t < this.next || this.s.full || ++this.taken > num('--max', 999)) return; this.next += at && !has('--every') ? 1 : every; this.g.draw(cam, sim, alpha); this.s.add(this.g.rgb); this.notes.push(`${t.toFixed(1)} ${note}`.trim()); }
  done(): void { this.s.save(sheet); console.log(`${sheet}: ${this.notes.join(' | ')}`); }
}
const photo = sheet ? new Photographer() : null;
/** What the hand does after the hit: forward, nothing, left and right in turns, a beginner's flailing. */
type Hand = 'up' | 'off' | 'weave' | 'wild';
export interface Plan { name: string; start: Start; at: [number, number, number]; burn: boolean; hand: Hand; bot?: (s: RecordingSim) => InputFrame }
/** Dives at a point of the place and uses its crashbreakers. */
/** The hand of __rud.dropIn(place) in src/hooks.ts, so that everything the photo studio takes can be looked into here. */
const studio = (s: SimView): InputFrame => {
  const R = s.rocket, o = { sx: 0, sy: 0, burn: false, boom: false }; if (s.sinceImpact >= 0) return { ...o, sy: 5, boom: s.boomReady && s.sinceImpact > 40 }; if (s.phase !== 'approach' && s.phase !== 'entry') return o;
  const z = s.layout.zones.find((k) => k.id === 'downtown') ?? s.layout.zones[0], dx = z.x - R.pos[0], dz = z.z - R.pos[2]; return { ...o, sx: q7(-wrap(Math.atan2(-dx, -dz) - R.yaw) * 60), sy: q7((Math.atan2(12 - R.pos[1], Math.hypot(dx, dz)) - R.pitch) * 60), burn: s.phaseTime > 1.5 };
};
export function pilot(p: Plan): (s: SimView) => InputFrame {
  if (p.bot) return p.bot as (s: SimView) => InputFrame;
  let r = 1; const rnd = () => ((r = (r * 48271) % 2147483647) / 2147483647), wild = { x: 0, y: 0 };
  return (s) => {
    const R = s.rocket, o: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
    if (s.sinceImpact >= 0) { o.boom = s.boomReady && s.sinceImpact > 60; if (p.hand === 'up') o.sy = 6; else if (p.hand === 'weave') { o.sx = Math.sin(s.sinceImpact / 90) > 0 ? 7 : -7; o.sy = 3; } else if (p.hand === 'wild') { if (s.step % 45 === 0) { wild.x = q7(rnd() * 16 - 8); wild.y = q7(rnd() * 16 - 8); } o.sx = wild.x; o.sy = wild.y; } return o; }
    if (s.phase === 'orbit') { o.burn = p.burn; return o; } if (s.phase !== 'approach') return o;
    const dx = p.at[0] - R.pos[0], dy = p.at[1] - R.pos[1], dz = p.at[2] - R.pos[2]; o.burn = p.burn; o.sx = q7(-wrap(Math.atan2(-dx, -dz) - R.yaw) * 40); o.sy = q7((Math.atan2(dy, Math.hypot(dx, dz)) - R.pitch) * 40); return o;
  };
}
/** The landmarks and the ordinary streets of every place there is, in turns coasting and burning, with every kind of hand. */
export function plans(): Plan[] {
  if (has('--studio')) return [1, 2, 3, 4, 5, 6, 7].map((place): Plan => ({ name: `studio ${place}`, start: { drop: true, place }, at: [0, 0, 0], burn: false, hand: 'up', bot: studio }));
  const out: Plan[] = [], hands: Hand[] = ['up', 'weave', 'wild', 'off', 'up', 'wild']; for (const place of has('--places') ? args[args.indexOf('--places') + 1].split(',').map(Number) : [2, 1]) {
    const s = createSim({ drop: true, place }); while (s.phase === 'orbit') s.tick({ sx: 0, sy: 0, burn: false, boom: false }); const L = s.layout, big = L.structures.filter((d) => d.name && d.ny * d.sy > 20).sort((a, b) => b.nx * b.ny * b.nz * b.sx * b.sy * b.sz - a.nx * a.ny * a.nz * a.sx * a.sy * a.sz), G = L.grid; s.free(); const seen = new Set<string>(); let n = 0;
    const add = (name: string, at: [number, number, number]) => { out.push({ name: `${place} ${name}`.slice(0, 22), start: { drop: n % 5 !== 0, place }, at, burn: n % 3 === 1, hand: hands[n % hands.length] }); n++; };
    const most = num('--each', 13); for (const z of L.zones) if (n < most) add(z.name ?? z.id, [z.x, 12, z.z]); for (const d of big) { if (n >= most) break; if (seen.has(d.name!)) continue; seen.add(d.name!); add(d.name!, [d.x, d.ny * d.sy * 0.55, d.z]); }
    if (n < most + 1) add('street', [G.x0 + Math.floor(G.cols / 2) * G.pitch, 3, G.z0 + (Math.floor(G.rows / 2) + 0.5) * G.pitch]);
  } return out;
}

/** The trees of a place where streetside will plant them, from the sizes of its models. */
const groves = new Map<PlaceLayout, Grove>(); let boxes: Map<string, { name: string; box: number[] }[]> | null = null;
function grow(l: PlaceLayout): PlaceLayout {
  if (!l.structures.length) return l; // the Moon has no gardeners
  if (!boxes) { boxes = new Map(); const b = gunzipSync(readFileSync(new URL('../public/assets/street/street.bin', import.meta.url))), J = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as { extras: { models: { n: string; b: number[] }[] } }; for (const m of J.extras.models) if (!boxes.has(m.n)) boxes.set(m.n, [{ name: m.n, box: m.b }]); }
  let g = groves.get(l); if (!g) { const w = plant(l, { shapes: boxes } as never); for (;;) { const r = w.next(); if (r.done) { const F = r.value.field; g = { data: F.data.slice(0, F.n * 16), flag: F.flag, shape: F.shape, n: F.n }; break; } } groves.set(l, g); } planted.of = l; planted.field = g; return l;
}
export interface Row { name: string; dist: number; near: number; far: number; share: number; small: number; off: number; hid: number; blind: number; wall: number; car: number; high: number; above: number; cuts: number; gap: number; jump: number; turn: number; stick: number; /** Share of the picture that is a wall nearer than 25 m, in the first 1.5 s; share of the time in which more than a third is a wall nearer than 12 m. */ front: number; boxed: number; /** Share of the picture that is a wall nearer than 70 m, in the first 0.7 s. */ face: number; ms: number; worst: number; dive: number; seat: number; look: number; at: number; total: number; why: string }
export function film(plan: Plan, trace: boolean): Row {
  const sim = createSim(plan.start), bot = pilot(plan), cam = new THREE.PerspectiveCamera(58, aspect, 1, 30000), D = new Director(cam), f = { sim, alpha: 0, dt: 0, realDt: 0, time: 0, camera: cam, renderer: null, quality: null, phase: sim.phase, focus: D.focus } as unknown as FrameCtx;
  D.reset(plan.start.drop ? 'chase' : 'menu'); let acc = 0, t = 0, since = -1, lastCut = -9, still = 0, probe: PlaceProbe | null = null; const dt = 1 / num('--fps', 60), street = new Street(), was = new THREE.Vector3(), wq = new THREE.Quaternion(), wreckWas = new THREE.Vector3(), w = new THREE.Vector3(), v = new THREE.Vector3(), q = new THREE.Quaternion(), dir = new THREE.Vector3(), seatWas = new THREE.Vector3(), lookWas = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const dist: number[] = [], share: number[] = [], high: number[] = [], above: number[] = [], turn: number[] = [], ms: number[] = [], stick: number[] = [], dive: number[] = [], why: string[] = []; const hole = new THREE.Vector3(); let front = 0, fronts = 0, face = 0, faces = 0, boxed = 0, boxes = 0, hid = 0, blind = 0, wall = 0, car = 0, small = 0, off = 0, cuts = 0, gap = 99, jump = 0, n = 0, seat = 0, look = 0, seen = 0, clock0 = -1; photo?.run(plan.name);
  if (!plan.start.drop) { for (let i = 0; i < 30; i++) { f.realDt = dt; f.dt = 0; D.update(f, []); } D.launch(); }
  while (sim.phase !== 'settled' && t < 150) {
    t += dt; acc += dt * sim.timeScale; while (acc >= SIM_DT) { sim.tick(bot(sim)); acc -= SIM_DT; } const ev = sim.drain(); f.alpha = acc / SIM_DT; f.dt = dt * sim.timeScale; f.realDt = dt; f.phase = sim.phase; f.time += f.dt; if (sim.phase !== 'orbit' && sim.phase !== 'docking') probe ??= new PlaceProbe(grow(sim.layout));
    const a = performance.now(); D.update(f, ev); ms.push(performance.now() - a); somewhere(cam, plan.name); if (photo && (!has('--crash') || sim.sinceImpact >= 0)) photo.see(has('--crash') ? (clock0 < 0 ? ((clock0 = t), 0) : t - clock0) : t, sim, cam, f.alpha, ev, f.dt, (D as unknown as { crash: { why: string } }).crash.why); const p = cam.position, R = sim.rocket, far = Math.abs(R.pos[0] - R.prev[0]) + Math.abs(R.pos[1] - R.prev[1]) + Math.abs(R.pos[2] - R.prev[2]) > 90 ? 1 : f.alpha; w.set(R.prev[0] + (R.pos[0] - R.prev[0]) * far, R.prev[1] + (R.pos[1] - R.prev[1]) * far, R.prev[2] + (R.pos[2] - R.prev[2]) * far);
    if (sim.sinceImpact < 0) { qa.fromArray(R.prevQuat).slerp(qb.fromArray(R.quat), far).invert(); v.copy(p).sub(w).applyQuaternion(qa); qb.copy(qa).multiply(cam.quaternion); if (seen++ > 1 && !D.cut) { const j = v.distanceTo(seatWas), g = 2 * Math.acos(Math.min(1, Math.abs(qb.dot(lookWas)))) * D2; if (trace && (j > 2.5 || g > 2.5)) console.log(`   ~~ ${sim.phase} ${sim.phaseTime.toFixed(2)} seat ${j.toFixed(2)} m ${g.toFixed(1)} deg`); seat = Math.max(seat, j); look = Math.max(look, g); } seatWas.copy(v); lookWas.copy(qb);
      if (sim.phase === 'approach') { v.fromArray(R.vel).normalize().multiplyScalar(400).add(w).project(cam); dive.push(Math.hypot(v.x, v.y)); } if (trace && seen % 24 === 0) { v.copy(w).project(cam); console.log(`   ${sim.phase} ${sim.phaseTime.toFixed(1)}s h=${w.y.toFixed(0)} v=${R.speed.toFixed(0)} eye ${seatWas.toArray().map((x) => x.toFixed(1))} fov=${cam.fov.toFixed(0)} ship at ${v.x.toFixed(2)},${v.y.toFixed(2)} aim ${(dive[dive.length - 1] ?? 0).toFixed(2)}`); } }
    if (sim.sinceImpact >= 0 && probe) {
      if (since < 0) { since = t; hole.copy(w); } n++; if (n % 4 === 1) { const to = v.set(0, 0, -1).applyQuaternion(cam.quaternion).add(p); boxes++; if (walled(sim, probe, p, to, cam.fov, aspect, 12) > 0.34) boxed++; if (t - since < 1.5) { fronts++; front += walled(sim, probe, p, to, cam.fov, aspect, 25); } if (t - since < 0.7) { faces++; face += walled(sim, probe, p, to, cam.fov, aspect, 70); } } const d = p.distanceTo(w); if (R.live || t - since < 1) { dist.push(d); let lo = 9, hi = -9, half: number = SHIP.LENGTH / 2, r: number = SHIP.RADIUS; q.fromArray(R.quat); for (const b of sim.bodies) if (b.kind === 'rocket' && Math.abs(b.pos[0] - R.pos[0]) + Math.abs(b.pos[2] - R.pos[2]) < 0.1 && t - since > 1) { half = b.hz; r = Math.max(b.hx, b.hy); q.fromArray(b.quat); }
        for (const z of [-half, half]) for (const x of [-r, r]) for (const y of [-r, r]) { v.set(x, y, z).applyQuaternion(q).add(w).project(cam); if (v.z < 1) { lo = Math.min(lo, v.x); hi = Math.max(hi, v.x); } } const s = Math.max(0, (Math.min(hi, 1) - Math.max(lo, -1)) / 2); share.push(s); if (s < 0.12) small++; v.copy(w).project(cam); if (v.z > 1 || Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95) off++;
        if ((1 - probe.ray(sim, p.x, p.y, p.z, w.x, w.y + 1, w.z)) * d > 5) { hid++; if (t - since < 1.5 && (1 - probe.ray(sim, p.x, p.y, p.z, hole.x, hole.y, hole.z)) * p.distanceTo(hole) > 5) blind++; } stick.push(Math.abs(wrap(Math.atan2(p.x - w.x, p.z - w.z) - (sim.aim ?? D.steer)))); above.push(p.y - w.y); }
      if (probe.roof(sim, p.x, p.y, p.z, 0.25) > -Infinity) { wall++; if (trace) console.log(`   ## wall +${(t - since).toFixed(2)}s eye=(${p.toArray().map((x) => x.toFixed(1))})`); } if (n % 3 === 0) { street.survey(sim.layout, sim, p.x, p.z, 14); if (street.top(p.x, p.y, p.z, 0) > -Infinity) car += 3; } high.push(p.y - probe.ground(p.x, p.z));
      const T = Math.max(1e-3, t - lastCut); if (D.cut) { cuts++; if (cuts > 1) gap = Math.min(gap, T); lastCut = t; why.push(`${(t - since).toFixed(1)}:${(D as unknown as { crash: { why: string } }).crash.why}`); } else { const j = Math.min(p.distanceTo(was), v.copy(p).sub(was).sub(dir.copy(w).sub(wreckWas)).length()); if (trace && j > 3) console.log(`   !! step ${j.toFixed(1)} at +${(t - since).toFixed(2)}s`); jump = Math.max(jump, j); turn.push((2 * Math.acos(Math.min(1, Math.abs(cam.quaternion.dot(wq)))) * D2) / dt); if (trace && turn[turn.length - 1] > 500) console.log(`   >> turn ${turn[turn.length - 1].toFixed(0)} deg/s at +${(t - since).toFixed(2)}s d=${d.toFixed(1)} v=${R.speed.toFixed(0)}`); }
      if (trace && (n % 12 === 1 || D.cut)) console.log(`   +${(t - since).toFixed(1)}s ts=${sim.timeScale.toFixed(2)} wreck=(${w.toArray().map((x) => x.toFixed(0))}) v=${R.speed.toFixed(0)} eye=(${p.toArray().map((x) => x.toFixed(1))}) d=${d.toFixed(1)} share=${((share[share.length - 1] ?? 0) * 100).toFixed(0)}% fov=${cam.fov.toFixed(0)} az=${(wrap(Math.atan2(p.x - w.x, p.z - w.z) - D.steer) * D2).toFixed(0)}${D.cut ? ' CUT ' + (D as unknown as { crash: { why: string } }).crash.why : ''}`);
    }
    was.copy(p); wq.copy(cam.quaternion); wreckWas.copy(w); if (!R.live && sim.sinceImpact > 0 && ++still > 60 * 14) break;
  }
  const m = Math.max(1, share.length), total = sim.total; sim.free(); return { name: plan.name, dist: med(dist), near: med(dist, 0.05), far: med(dist, 0.95), share: med(share), small: small / m, off: off / m, hid: hid / m, blind: blind / 90, front: front / Math.max(1, fronts), face: face / Math.max(1, faces), boxed: boxed / Math.max(1, boxes), wall, car, high: med(high), above: med(above), cuts, gap, jump, turn: med(turn, 0.99), stick: med(stick, 0.98) * D2, ms: ms.reduce((a, b) => a + b, 0) / ms.length, worst: med(ms, 0.999), dive: med(dive, 0.9), seat, look, at: since, total, why: why.join(' ') };
}
/** The clip of a run, played the way the exporter does it. */
function clip(plan: Plan, trace: boolean): string {
  const live = createSim(plan.start), bot = pilot(plan); let i0: InputFrame = bot(live); while ((live as SimView).phase !== 'settled' && live.step < 20000) { if (live.step % INPUT_EVERY === 0) i0 = bot(live); live.tick(i0); live.drain(); } const frames = makeReplay(live, 'TEST').frames; live.free();
  const t0 = performance.now(), F = new Film(plan.start, frames, true); F.open(); const planned = performance.now() - t0, sim = createSim(plan.start), cam = new THREE.PerspectiveCamera(58, aspect, 1, 30000), D = new Director(cam), f = { sim, alpha: 0, dt: 0, realDt: 0, time: 0, camera: cam, phase: sim.phase, focus: D.focus } as unknown as FrameCtx, dt = 1 / 30, look = new THREE.Vector3(), out: string[] = []; D.reset('chase'); D.film = F;
  let acc = 0, t = 0, wall = 0, hid = 0, n = 0, car = 0, worst = 0, probe: PlaceProbe | null = null, label = '', from = 0; photo?.run(plan.name); const street = new Street(), d: number[] = [], w = new THREE.Vector3(), tick = () => sim.tick(replayInput(frames, sim.step));
  while ((sim as SimView).phase !== 'settled' && t < 60) {
    const to = F.skipTo(sim.step); while (to > sim.step && (sim as SimView).phase !== 'settled') { for (let k = 0; k < 5 && sim.step < to; k++) tick(); f.alpha = 1; f.dt = f.realDt = 5 / 60; f.phase = sim.phase; D.update(f, sim.drain()); acc = 0; } if ((sim as SimView).phase === 'settled') break; const rate = F.speed(sim.step + acc / SIM_DT); acc += dt * rate; while (acc >= SIM_DT) { tick(); acc -= SIM_DT; }
    f.alpha = acc / SIM_DT; f.dt = dt * rate; f.realDt = dt; f.phase = sim.phase; f.time += f.dt; const a = performance.now(), ev = sim.drain(); D.update(f, ev); worst = Math.max(worst, performance.now() - a); somewhere(cam, `film of ${plan.name}`); photo?.see(t, sim, cam, f.alpha, ev, f.dt, F.label); t += dt; if (F.label !== label || F.fresh) { if (label) out.push(`${label} ${(t - from).toFixed(1)}`); label = F.label; from = t; }
    if (sim.phase === 'orbit' || sim.phase === 'docking') continue; probe ??= new PlaceProbe(grow(sim.layout)); const p = cam.position; look.copy(D.focus); n++; if (probe.roof(sim, p.x, p.y, p.z, 0.2) > -Infinity) wall++; street.survey(sim.layout, sim, p.x, p.z, 12); if (!label.includes('dash') && street.top(p.x, p.y, p.z, -0.1) > -Infinity) car++;
    if (sim.sinceImpact >= 0 || !label.includes('live')) { const l = p.distanceTo(look); d.push(l); if ((1 - probe.ray(sim, p.x, p.y, p.z, look.x, look.y, look.z)) * l > 14) hid++; if (trace) { w.fromArray(sim.rocket.pos).project(cam); console.log(`   ${t.toFixed(2)} ${label.padEnd(16)} rate ${rate.toFixed(2)} eye (${p.toArray().map((x) => x.toFixed(0))}) to subject ${l.toFixed(0)} m fov ${cam.fov.toFixed(0)}${D.cut ? ' CUT' : ''}`); } }
  }
  out.push(`${label} ${(t - from).toFixed(1)}`); sim.free(); return `${plan.name.padEnd(23)}${F.seconds.toFixed(1).padStart(5)} s  wall ${String(wall).padStart(3)} car ${String(car).padStart(3)} hid ${pc(hid / Math.max(1, d.length), 4)} dist ${med(d).toFixed(0).padStart(3)} plan ${planned.toFixed(0).padStart(5)} ms worst ${worst.toFixed(0).padStart(3)} ms | ${out.join(' | ')}`;
}
/** The round after the crash: how high, how long, what is in the way, and whether the thing a label belongs to is in the picture when the label pops up. */
function tour(plan: Plan): string {
  const sim = createSim(plan.start), bot = pilot(plan), cam = new THREE.PerspectiveCamera(58, aspect, 1, 30000), D = new Director(cam), f = { sim, alpha: 1, dt: 0, realDt: 1 / 30, time: 0, camera: cam, phase: sim.phase, focus: D.focus } as unknown as FrameCtx; D.reset('chase'); let acc = 0; while ((sim as SimView).phase !== 'settled' && sim.step < 20000) { acc += sim.timeScale / 30; while (acc >= SIM_DT) { sim.tick(bot(sim)); acc -= SIM_DT; } f.dt = sim.timeScale / 30; f.phase = sim.phase; f.alpha = acc / SIM_DT; D.update(f, sim.drain()); }
  grow(sim.layout); let slices = 0, slow = 0; for (let i = 0; i < 33; i++) { const t = performance.now(); D.prepareTour(sim, 5); const d = performance.now() - t; slow = Math.max(slow, d); slices++; sim.tick(bot(sim)); f.alpha = 1; f.dt = f.realDt = 1 / 60; D.update(f, sim.drain()); } const t0 = performance.now(), T = D.startTour(sim), start = performance.now() - t0, probe = new PlaceProbe(sim.layout), street = new Street(), v = new THREE.Vector3(), high: number[] = [], speed: number[] = [], was = new THREE.Vector3(); photo?.run(plan.name);
  let wall = 0, car = 0, cuts = 0, seen = 0, hid = 0, n = 0, t = 0; f.dt = f.realDt = 1 / 60; while (T.active && t < 20) { const k = T.shown.length; sim.tick(bot(sim)); D.update(f, sim.drain()); t += 1 / 60; somewhere(cam, `tour of ${plan.name}`); photo?.see(t, sim, cam, 1, [], 1 / 60); const p = cam.position; for (const q of T.shown.slice(k)) { n++; v.fromArray(q.item.pos); v.y = Math.min(Math.max(v.y, 1.5), 24); const l = p.distanceTo(v); if ((1 - probe.ray(sim, p.x, p.y, p.z, v.x, v.y, v.z)) * l > (q.item.kind === 'structure' ? 30 : 6)) hid++; v.project(cam); if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) seen++; }
    if (D.cut) cuts++; else if (cuts <= 0 || T.t < T.duration - 1.9) speed.push(p.distanceTo(was) * 60); was.copy(p); if (T.t < T.duration - 1.9) high.push(p.y - probe.ground(p.x, p.z)); if (probe.roof(sim, p.x, p.y, p.z, 0.3) > -Infinity) wall++; street.survey(sim.layout, sim, p.x, p.z, 12); if (street.top(p.x, p.y, p.z, 0) > -Infinity) car++; }
  const e = performance.now(); D.skipTour(); D.update(f, []); const skip = performance.now() - e; sim.free(); return `${plan.name.padEnd(23)}${t.toFixed(1)} s  legs ${cuts - 1}  height ${high.length ? `${med(high, 0).toFixed(1)}..${med(high, 1).toFixed(1)}` : '-'} m  speed ${med(speed).toFixed(0)} m/s  walls ${wall}  cars ${car}  labels ${n}, in the picture ${seen}, behind something ${hid}  plan ${slices} slices, worst ${slow.toFixed(1)} ms, rest ${start.toFixed(1)} ms, skip ${skip.toFixed(1)} ms`;
}
/** A camera that is nowhere shows a black picture, and no number above would notice. */
function somewhere(cam: THREE.PerspectiveCamera, what: string): void { if (![...cam.position.toArray(), ...cam.quaternion.toArray(), cam.fov].every(Number.isFinite)) throw new Error(`${what}: the camera is nowhere`); }
const cell = (x: number, d = 1, w = 6) => x.toFixed(d).padStart(w), pc = (x: number, w = 5) => `${(x * 100).toFixed(0)}%`.padStart(w);
if (process.argv[1]?.includes('camera')) {
  await initPhysics(); const rows: Row[] = [], special = { ...bots, 'moon, core': { bot: () => moonshot(createSim({ drop: false, place: 2 }).space.lunar.core, 1e9) } }, list = (has('--special') ? Object.entries(special).filter(([n]) => /ring|moon|ufo|sea|past/.test(n)).map(([name, b]): Plan => { const bot = b.bot(); return { name, start: (bot as { start?: Start }).start ?? { drop: false, place: 2 }, at: [0, 0, 0], burn: false, hand: 'up', bot }; }) : plans()).filter((p) => p.name.includes(filter)).slice(0, num('--n', 99));
  if (has('--tour')) { for (const p of list) console.log(tour(p)); photo?.done(); process.exit(0); }
  if (has('--film')) { for (const p of list) console.log(clip(p, has('--trace'))); photo?.done(); process.exit(0); }
  console.log('run                    hit at  dist   (5..95 %)  share<12%  off  hid  hit near face  box wall car high above cuts gap step turn stick  ms worst |  aim seat look   total  cuts');
  for (const p of list) { const r = film(p, has('--trace')); rows.push(r); console.log(`${r.name.padEnd(23)}${cell(r.at, 1, 5)}${cell(r.dist)}${cell(r.near)}${cell(r.far)}  ${pc(r.share, 4)}${pc(r.small)}${pc(r.off)}${pc(r.hid)}${pc(r.blind)}${pc(r.front)}${pc(r.face)}${pc(r.boxed)} ${String(r.wall).padStart(4)}${String(r.car).padStart(4)}${cell(r.high, 1, 5)}${cell(r.above, 1)}${String(r.cuts).padStart(5)}${cell(r.gap, 1, 5)}${cell(r.jump, 1, 5)}${cell(r.turn, 0, 5)}${cell(r.stick, 0, 5)}${cell(r.ms, 2, 5)}${cell(r.worst, 1, 5)} |${cell(r.dive, 2, 5)}${cell(r.seat, 2, 5)}${cell(r.look, 1, 5)} ${(r.total / 1e6).toFixed(0).padStart(6)}M  ${r.why}`); }
  photo?.done(); const m = (g: (r: Row) => number, q = 0.5) => med(rows.map(g), q), sum = (g: (r: Row) => number) => rows.reduce((a, r) => a + g(r), 0);
  console.log(`${rows.length} runs, median: ${m((r) => r.dist).toFixed(1)} m from the wreck (worst run ${m((r) => r.dist, 1).toFixed(1)}), ${(m((r) => r.share) * 100).toFixed(0)} % of the width, under 12 % for ${(m((r) => r.small) * 100).toFixed(0)} % of the time, hidden ${(m((r) => r.hid) * 100).toFixed(0)} % (worst ${(m((r) => r.hid, 1) * 100).toFixed(0)} %; in the first 1.5 s ${(sum((r) => r.blind) / rows.length * 100).toFixed(0)} % on average), wall nearer than 25 m in the picture of the hit ${(sum((r) => r.front) / rows.length * 100).toFixed(0)} % (worst ${(m((r) => r.front, 1) * 100).toFixed(0)} %), any wall up to 70 m away in the first 0.7 s ${(sum((r) => r.face) / rows.length * 100).toFixed(0)} % (worst ${(m((r) => r.face, 1) * 100).toFixed(0)} %), more than a third wall within 12 m for ${(sum((r) => r.boxed) / rows.length * 100).toFixed(0)} % of the time (worst ${(m((r) => r.boxed, 1) * 100).toFixed(0)} %), lens ${m((r) => r.high).toFixed(1)} m above the ground, ${m((r) => r.above).toFixed(1)} m above the wreck; ${m((r) => r.cuts)} cuts; pictures in walls ${sum((r) => r.wall)}, in vehicles ${sum((r) => r.car)}; worst step ${m((r) => r.jump, 1).toFixed(1)} m`);
}
