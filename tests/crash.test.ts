/** The rules of a crash, one by one: what vehicles do, what comes down on them, what the player gets for it. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CRASH, GAME, SIM_DT } from '../src/config.ts';
import type { InputFrame, SimEvent, VehicleType } from '../src/types.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
import { laneX } from '../src/sim/city.ts';
import { dive, rehearse, type Dive } from '../src/sim/dive.ts';
import type { Body } from '../src/sim/physics.ts';
import { layoutOf } from '../src/sim/places/index.ts';
import { initPhysics, RudSim } from '../src/sim/sim.ts';
import { collector, dives, hunter, idle, type Hand } from '../scripts/measure.ts';

await initPhysics();
const none: InputFrame = { sx: 0, sy: 0, burn: false, boom: false }, NY = 2;
type Of<T extends SimEvent['t']> = Extract<SimEvent, { t: T }>;
/** Nobody holds on to a body the engine has forgotten, and nobody talks about half a lorry. */
function sound(s: RudSim): void { const all = new Set(s.bodies); for (const f of (s as unknown as { fuses: { body: Body | null }[] }).fuses) assert.ok(!f.body || all.has(f.body), 'a fuse in something that is not in the list'); for (const b of s.bodies) for (const o of [b, b.cab]) if (o?.rb) assert.ok(s.phys.world.bodies.contains(o.rb.handle)); }
/** Plays a crash to the end, or for so many steps, and keeps what it said. */
function play(s: RudSim, hand: Hand, steps = 1e9, each?: () => void) { const log: SimEvent[] = []; for (let n = 0; n < steps && s.settledStep < 0 && s.phase !== 'doom'; n++) { s.tick(hand(s)); log.push(...s.drain()); each?.(); if (n % 30 === 0) sound(s); } return <T extends SimEvent['t']>(t: T) => log.filter((e): e is Of<T> => e.t === t); }
/** A quiet place where nothing has happened yet, and a vehicle of some type that stands on open ground in it. */
function quiet(type: VehicleType, z = 0): { s: RudSim; b: Body } {
  const s = dive({ place: 1, at: [0, 30, 0] }), v = s.layout.vehicles.find((q) => q.type === type && q.y < 1)!; for (const q of s.phys.bodies) if (q.driver) q.driver = null;
  const b = s.phys.make(v.id, 0, 0, z, 0); b.pos[0] = b.prev[0] = 2000; s.phys.solid(b); return { s, b };
}
/** Only the engine and the tyres, not the city. */
const roll = (s: RudSim, n: number, each?: () => void) => { for (let k = 0; k < n; k++) { s.step++; s.phys.step(); each?.(); } };
const up = (b: Body) => 1 - 2 * (b.quat[0] * b.quat[0] + b.quat[2] * b.quat[2]), named = (place: number, name: string): Dive => dives(place).find((d) => d.name.toLowerCase().includes(name))!;

test('tyres: a car rolls on, a locked one skids, sideways it scrubs its speed off, and hit at the rear it spins', () => {
  const far = (lock: boolean, vx: number, vz: number) => { const { s, b } = quiet('sedan'); b.locked = lock; s.phys.wrecked[b.ref] = 1; const x = b.pos[0], z = b.pos[2]; s.phys.push(b, vx, 0, vz); roll(s, 90); const d = Math.hypot(b.pos[0] - x, b.pos[2] - z); s.free(); return d; };
  const rolls = far(false, 0, -14), skids = far(true, 0, -14), side = far(false, 14, 0); assert.ok(rolls > skids * 1.15, `${rolls} ${skids}`); assert.ok(skids > 8 && skids < 16, String(skids)); assert.ok(side < rolls * 0.85, `${side} ${rolls}`);
  const { s, b } = quiet('sedan'); s.phys.push(b, 0, 0, -16); s.phys.spin(b, 0, 3.2, 0); let turned = 0; roll(s, 80, () => (turned += Math.abs(b.wy) * SIM_DT)); assert.ok(turned > 1.4, `${turned} rad`); assert.ok(up(b) > 0.9, 'flat on its wheels all the time'); s.free();
});
test('vehicles weigh what they weigh: a car bounces off a bus, the bus hardly notices', () => {
  const { s, b } = quiet('bus'), v = s.layout.vehicles.find((q) => q.type === 'hatch' && q.y < 1)!, c = s.phys.make(v.id, 0, 0, 0, 0); c.pos[0] = b.pos[0]; c.pos[2] = b.pos[2] + 14; s.phys.solid(c); s.phys.push(c, 0, 0, -20); roll(s, 45);
  assert.ok(c.dmg > 0.9, String(c.dmg)); assert.ok(b.dmg < 0.6, String(b.dmg)); assert.ok(Math.hypot(b.vel[0], b.vel[2]) < 5); assert.ok(c.dents.length > 0 && c.dents.every((d) => d.depth <= 1)); assert.ok(c.dents.some((d) => d.z < -VEHICLES.hatch.l * 0.2), 'the dent is at the front, where it hit'); assert.ok(c.lost & 64, 'and the bumper is gone'); s.free();
});
test('what hits the tractor hits the lorry: fire at the front burns the whole of it, and it sinks as a whole', () => {
  const { s, b } = quiet('semi'), cab = b.cab!, v = s.layout.vehicles.filter((q) => q.type === 'sedan' && q.y < 1); let k = 0;
  while (!b.burning && k < 12) { const c = s.phys.make(v[k++].id, 0, 0, 0, 0); c.pos[0] = cab.pos[0] + 9; c.pos[2] = cab.pos[2]; s.phys.solid(c); c.burning = true; s.phys.push(c, -17, 0, 0); roll(s, 45, () => sound(s)); s.phys.setVel(c, 0, 0, 30); roll(s, 30); }
  assert.ok(b.burning, `after ${k} burning cars`); assert.equal(cab.burning, false); s.free();
});
test('a lorry is two vehicles with a hinge, and folds up', () => {
  const { s, b } = quiet('semi'); assert.ok(b.cab, 'a tractor of its own'); let most = 0; s.phys.push(b, 0, 0, -20); roll(s, 20); assert.ok(Math.abs(b.bend) < 0.1, 'straight on it stays straight'); s.phys.push(b.cab!, 14, 0, 6); roll(s, 90, () => (most = Math.max(most, Math.abs(b.bend)))); assert.ok(most > 0.5 && most < 1.8, `${most} rad`); assert.equal(s.bodies.filter((q) => q.kind === 'vehicle' && q.ref === b.ref).length, 1, 'but one entry in the list'); s.free();
});
test('masonry falls on roofs: a hit high up on a tower reaches the street within the first seconds', () => {
  const s = dive(named(NY, 'centre from s')), y = s.rocket.pos[1]; assert.ok(y > 30, 'high up'); let at = 0; const said = play(s, hunter, 1e9, () => { if (s.crashSeconds > 5 && !at) at = s.stats.vehicles; });
  assert.ok(at >= 12, `${at} vehicles after five seconds`); assert.ok(s.phys.fates.crush >= 3, `${s.phys.fates.crush} under masonry`); const hit = s.bodies.filter((b) => b.how === 'hit by a building'); assert.ok(hit.length > 0 && hit.some((b) => b.squash < 1 && b.dents.some((d) => d.ny < -0.9)), 'dented from above'); assert.ok(said('shards').length > 10); s.free();
});
test('what was in the tank burns on the street, and a full tank burns in more places', () => {
  const count = (fuel: number) => { const s = dive({ ...named(NY, 'centre from s'), fuel }), said = play(s, idle, 100), n = said('spill').length; assert.ok(said('ignite').length > 0); for (const p of s.pools) assert.ok(s.destruct.cellAt(p.x, 2, p.z, 0) < 0 || p.r > 0); assert.ok(s.pools.length <= 28); s.free(); return n; }; const full = count(1), empty = count(0); assert.ok(full > empty && empty > 0, `${full} ${empty}`);
});
test('a tanker leaks first, the fire runs along the gutter, and then it goes up', () => {
  const s = dive({ place: 1, at: [0, 30, 0] }); play(s, idle, 30); const G = s.layout.grid, v = s.layout.vehicles.find((q) => q.type === 'tanker' && q.y < 1 && !s.phys.awake[q.id])!, x = G.x0 + 3 * G.pitch, b = s.phys.make(v.id, x + 6, 0, G.z0 + 2.5 * G.pitch, 0); s.phys.solid(b); s.phys.damage(b, 0.6, 50, 'crash'); assert.equal(s.phys.wrecked[v.id], 0, 'still whole');
  const said = play(s, idle, 420), near = said('spill').filter((e) => Math.abs(e.pos[0] - x) < 14 && Math.abs(e.pos[2] - b.pos[2]) < 60), gutter = near.filter((e) => Math.abs(Math.abs(e.pos[0] - x) - 8.4) < 0.01); assert.ok(near.length >= 4, `${near.length} pools`); assert.ok(gutter.length >= 3, `${gutter.length} along the kerb`);
  const lit = said('ignite').filter((e) => near.some((q) => q.id === e.id)); assert.ok(lit.length >= 3, 'the fire follows'); assert.ok(said('explosion').some((e) => e.kind === 'vehicle' && e.radius === VEHICLES.tanker.explosive!.radius), 'and then'); s.free();
});
test('a tower creaks before it goes: cells burst at the weak storey, then it leans, then it falls', () => {
  const s = dive({ place: NY, at: [0, 30, 0] }), D = s.destruct, S = s.layout.structures.filter((q) => q.ny > 9 && !q.mask && q.nx * q.nz >= 9 && Math.hypot(q.x, q.z) > 170).sort((a, b) => b.ny - a.ny || a.id - b.id)[0], n = S.nx * S.nz, base = 2 * n; let gone = 0;
  for (let i = 0; i < n && gone < n * 0.75; i++) if (D.alive[S.cell0 + base + i]) { D.break(S.cell0 + base + i, 5, 0, 0, 1, 'rocket'); gone++; } const t0 = s.step; let born = -1, burst = 0, lean = 0;
  play(s, idle, 260, () => { const cl = D.clusters.find((c) => c.struct === S.id); if (cl && born < 0) { born = s.step - t0; burst = n * S.ny - gone - D.count[S.id] - cl.cells.length; lean = Math.abs(cl.quat[0]) + Math.abs(cl.quat[2]); } });
  assert.ok(born >= 14 && born <= 60, `went after ${born} steps`); assert.ok(lean < 0.02, 'upright when it starts'); assert.ok(burst > 0); s.free();
});
test('the crashbreaker has a price: vehicles and buildings, more where more stands, twice as many every time, three at most', () => {
  const a = dive(named(NY, 'centre from s')), of = a.boomOf; assert.ok(of >= 12 && of <= 40, String(of)); assert.equal(a.boomIn, of); const steps: number[] = []; let last = of, ready = 0;
  const said = play(a, hunter, 1e9, () => { if (a.boomReady) ready = ready || a.crashSeconds; if (a.boomIn > last) steps.push(a.boomOf); last = a.boomIn; if (a.rocket.live && !a.boomReady && a.boomsUsed < 3) assert.ok(a.boomIn >= 1 && a.boomIn <= a.boomOf); });
  assert.ok(ready > 2 && ready < 9, `ready after ${ready} s`); steps.forEach((n, k) => assert.equal(n, of * 2 ** (k + 1))); const booms = said('boom'); assert.ok(booms.length >= 1 && booms.length <= CRASH.BOOMS); assert.ok(booms.every((e) => e.power >= 0.6 && e.power <= 1)); assert.equal(booms.length, a.boomsUsed); a.free();
  const b = dive(named(1, 'freeway')); assert.ok(b.boomOf > 25, 'a crowded street is dearer'); b.free();
});
test('three waves of traffic: announced, led by something heavy, on the player’s clock', () => {
  const s = dive(named(NY, 'avenue')), all: { at: number; e: Of<'wave'> }[] = []; while (s.settledStep < 0) { s.tick(idle(s)); for (const e of s.drain()) if (e.t === 'wave') { all.push({ at: s.crashSeconds, e }); assert.equal(s.vehicleAwake[e.lead], 1); assert.ok(s.bodies.some((b) => b.kind === 'vehicle' && b.ref === e.lead)); } }
  assert.equal(all.length, 3); all.forEach(({ at, e }, k) => { const due = CRASH.WAVES[k]; assert.ok(at > due - CRASH.WAVE_NOTICE - 1.6 && at < due + 0.6, `wave ${k} announced at ${at}`); assert.ok(at + e.eta > due - 1.6 && at + e.eta < due + 3, `wave ${k} arrives at ${at + e.eta}`); assert.ok(e.n >= 2 && e.n <= 12); assert.ok(['tanker', 'semi', 'bus', 'mixer', 'schoolbus', 'garbage'].includes(s.layout.vehicles[e.lead].type)); assert.match(e.label, /\+ \d+$/); }); s.free();
});
test('a held key means the nearest car: the wreck leans towards it, stays on the street, and out of the river', () => {
  const s = dive(dives(1)[0]), p = s.rocket.pos; let high = 0; while (s.crashSeconds < 7) { s.tick({ ...none, sy: s.crashSeconds > 2 ? 7 : 0 }); s.drain(); if (s.crashSeconds > 4.2) high = Math.max(high, p[1] - s.land.height(p[0], p[2])); }
  assert.ok(high < 8, `${high} m above the street`); const n = Number(/\d+/.exec(s.ledger.get('b:touch')?.label ?? '1')?.[0] ?? 1); assert.ok(n >= 5, `${n} rammed`); s.free();
  const q = dive(dives(6)[1]); while (q.crashSeconds < 9) { q.tick({ ...none, sy: q.crashSeconds > 2 ? 7 : 0 }); q.drain(); } assert.ok(q.rocket.live && q.rocket.pos[1] > 0, `still on land: ${q.rocket.pos}`); q.free();
});
test('water is not the end of it: the nose skips, floats, answers the stick and leaps ashore; left alone it lies in the water, and nothing else floats', () => {
  const ashore = (hand: Hand) => {
    const probe = dive(named(NY, 'square')), b = probe.layout.bounds; let at: [number, number] | null = null; for (let x = b.x0; x < b.x1 && !at; x += 24) for (let z = b.z0; z < b.z1; z += 24) { const d = probe.land.shore(x, z); if (d < -45 && d > -70 && probe.st.top > 0) { at = [x, z]; break; } } probe.free(); assert.ok(at, 'there is water');
    const s = dive({ place: NY, at: [at[0], -3, at[1]], pitch: -0.7 }); let first = '', dry = -1, low = 9, splashes = 0; const said = play(s, hand, 1e9, () => { const p = s.rocket.pos; low = Math.min(low, p[1]); if (dry < 0 && s.sinceImpact > 30 && !s.land.wet(p[0], p[2])) dry = s.crashSeconds; assert.ok(s.rocket.live || s.phase !== 'crash', 'it never goes under'); }); first = said('impact')[0].surface; splashes = said('splash').length;
    const out = { first, dry, low, splashes, vehicles: s.stats.vehicles, parts: s.bodies.filter((q) => q.kind === 'rocket' && !q.hidden).length, seconds: s.crashSeconds }; s.free(); return out;
  };
  const h = ashore(hunter), i = ashore(idle); assert.equal(h.first, 'water'); assert.ok(h.splashes >= 3, `${h.splashes} splashes`); assert.ok(h.low > -4.5, `${h.low} m`); assert.ok(h.dry > 0 && h.dry < 12, `ashore after ${h.dry} s`); assert.ok(h.vehicles > 3, `${h.vehicles} vehicles`); assert.ok(i.low > -4.5); assert.ok(i.seconds < 16);
});
test('drivers within earshot brake, swerve and pile up; those further away follow their lane', () => {
  const s = dive(named(NY, 'avenue')), V = s.layout.vehicles, x = s.wreck.ox, z = s.wreck.oz; let near = 0; for (const v of V) if (v.mode === 1 && v.y < 1) { const a = laneX(v, s.time), d = Math.hypot((v.axis === 0 ? a : v.x) - x, (v.axis === 2 ? a : v.z) - z); if (d < 200) { near++; assert.equal(s.vehicleAwake[v.id], 1); } else if (d > 320 && !s.bodies.some((b) => b.ref === v.id && b.driver?.wave !== -1)) assert.equal(s.vehicleAwake[v.id], 0); }
  assert.ok(near > 5, String(near)); let slow = 0; const D = s.bodies.filter((b) => { const d = b.driver; if (!d || d.wave >= 0) return false; const to = (d.axis ? z - b.pos[2] : x - b.pos[0]) * d.dir; return to > 15 && to < 110; }); assert.ok(D.length > 4); play(s, idle, 200); for (const b of D) if (!b.driver || b.driver.v < 5) slow++; assert.ok(slow > D.length * 0.6, `${slow} of ${D.length} on the way here`); assert.ok(s.stats.rams > 2); s.free();
});
test('the wreck stays where the action is, however hard somebody pushes', () => {
  for (const [sx, sy] of [[0, 7], [7, 0], [-5, -5]]) { const s = dive(named(1, 'cross')), x = s.wreck.ox, z = s.wreck.oz; let far = 0; play(s, () => ({ ...none, sx, sy, boom: s.boomReady && s.step % 6 < 3 }), 1e9, () => { far = Math.max(far, Math.hypot(s.rocket.pos[0] - x, s.rocket.pos[2] - z)); }); assert.ok(far > 90, `it moves: ${far} m`); assert.ok(far < 300, `${far} m`); s.free(); }
});
test('steering pays: hands off, hands on, hands on the multiplier', () => {
  const sum = (hand: Hand) => { let n = 0, most = 1, touch = 0; for (const name of ['centre from nw', 'avenue', 'data', 'substation']) { const s = dive(named(1, name)); play(s, hand); n += s.total; most = Math.max(most, s.multiplier); touch += s.ledger.get('b:touch')?.value ?? 0; s.free(); } return { n, most, touch }; }, off = sum(idle), on = sum(hunter), signs = sum(collector);
  assert.equal(off.touch, 0, 'nothing deliberate about it'); assert.ok(on.touch > 0); assert.ok(on.n > off.n * 1.1, `${on.n / 1e6} M against ${off.n / 1e6} M`); assert.ok(signs.most >= 2); assert.ok(signs.n > off.n * 1.4, `${signs.n / 1e6} M against ${off.n / 1e6} M`);
});
test('medals come in order, once each, at the prices of the place', () => {
  const s = dive(named(NY, 'windowless')), said = play(s, hunter), M = s.layout.def.medals, tiers = said('medal').map((e) => e.tier); assert.deepEqual(tiers, [1, 2, 3].slice(0, tiers.length)); assert.equal(s.medal, M.filter((m) => s.total >= m).length); assert.equal(tiers.length, s.medal); s.free();
});
test('what hangs on the same pipe goes up as well, one after the other, however far away', () => {
  const L = layoutOf(5), a = L.structures.find((q) => q.explosive?.lights?.length)!; assert.ok(a, 'CERN has some'); const s = dive(named(5, 'quiet')); play(s, idle, 5); s.destruct.break(a.cell0, 0, 0, 0, 1, 'rocket'); const l = a.explosive!.lights![0], S = L.structures[l.id], t0 = s.step; let t = -1;
  for (let k = 0; k < 600 && t < 0; k++) { s.tick(none); for (const e of s.drain()) if (e.t === 'explosion' && Math.hypot(e.pos[0] - S.x, e.pos[2] - S.z) < 1) t = (s.step - t0) * SIM_DT; } assert.ok(t > l.after && t < l.after + 2.5, `${t} s, ${l.after} s fuse`); s.free();
});
test('water takes vehicles, nowhere has ground as well, and is not worth much', () => {
  const s = dive(named(1, 'port')), v = s.layout.vehicles.find((q) => q.type === 'sedan' && q.y < 1)!, b = s.layout.bounds; let x = 0, z = 0; for (let a = b.x0; a < b.x1 && !x; a += 20) for (let c = b.z0; c < b.z1; c += 20) if (s.land.shore(a, c) < -25) { x = a; z = c; break; } assert.ok(x, 'there is a harbour');
  const c = s.phys.make(v.id, x, 0, z, 0); s.phys.solid(c); play(s, idle, 240); assert.equal(c.hidden, true); assert.equal(c.how, 'swimming'); assert.equal(s.vehicleWrecked[v.id], 1); s.free();
  const f = dive({ place: 241, at: [0, 0, 0], pitch: -0.4 }); play(f, hunter, 1e9, () => assert.ok(f.rocket.pos[1] > -1, 'on the ground')); assert.ok(f.damage < 450e6, `$${f.damage}`); f.free();
  const g = dive({ place: 242, at: [200, 0, -150], pitch: -0.4 }); play(g, hunter); assert.ok(g.damage < 100e6, `$${g.damage}`); assert.ok(g.crashSeconds < 9, 'and nobody has to look at a hole in the desert for long'); g.free();
});
test('steel beams spear: they stand in the street where they come down, and stay in the car they hit', () => {
  const s = dive(named(1, 'centre from s')), beams = () => s.bodies.filter((b) => b.kind === 'chunk' && b.mat === 'steel' && !b.hidden); let first: number[] | null = null, it: Body | null = null;
  play(s, idle, 1e9, () => { if (!it) { it = beams().find((b) => b.planted) ?? null; first = it && [...it.pos]; } else if (it.planted) assert.deepEqual([...it.pos], first, 'and it does not move'); });
  const up = beams().filter((b) => b.planted), stuck = beams().filter((b) => b.stuckIn?.rb); assert.ok(up.length >= 4, `${up.length} in the street`); for (const b of up) assert.ok(b.pos[1] < b.hz && Math.abs(2 * (b.quat[1] * b.quat[2] - b.quat[3] * b.quat[0])) > 0.6);
  for (const b of stuck) { const c = b.stuckIn!, far = Math.hypot(b.pos[0] - c.pos[0], b.pos[1] - c.pos[1], b.pos[2] - c.pos[2]); assert.ok(far < b.hz + c.hz, `${far} m away from the car it sticks in`); } s.free();
});
test('the giant donut leaves the way the ship pushes it, from wherever it comes', () => {
  for (const yaw of [-1.03, -0.78, 2.61, 2.86]) {
    const d = layoutOf(1).donut!, s = dive({ place: 1, at: [d.x, 12, d.z], yaw, pitch: -0.65, speed: 600 }), v = s.rocket.vel, l = Math.hypot(v[0], v[2]), hx = v[0] / l, hz = v[2] / l; play(s, idle, 130);
    const b = s.phys.donut!, dx = b.pos[0] - d.x, dz = b.pos[2] - d.z, far = Math.hypot(dx, dz); assert.ok(far > 40, `${far} m`); assert.ok((dx * hx + dz * hz) / far > 0.9, `yaw ${yaw}: ${dx}, ${dz}`); assert.ok(b.pos[1] < 60, `${b.pos[1]} m up`); s.free();
  }
});
test('the rarest ending is within reach of a straight shot, and not of a crooked one', () => {
  const L = layoutOf(1), d = L.donut!, S = L.structures[L.roles.silo![0]], line = Math.atan2(d.x - S.x, d.z - S.z), shot = (turn: number, pitch: number): number => {
    const s = dive({ place: 1, at: [d.x, 13, d.z], yaw: line + turn, pitch, speed: 640, fuel: 1 }); let best = 1e9; while (s.settledStep < 0 && !s.doom) { s.tick(idle(s)); s.drain(); const p = s.phys.donut!.pos; best = Math.min(best, Math.hypot(p[0] - S.x, p[2] - S.z)); } const at = s.doom ? 0 : best; s.free(); return at;
  };
  assert.ok(Math.min(shot(-0.1, -0.4), shot(-0.1, -0.6), shot(-0.05, -0.4), shot(0, -0.6)) < 45); assert.ok(Math.min(shot(1.4, -0.6), shot(-1.4, -0.6)) > 250);
});
test('a rehearsal goes through without anybody noticing, and changes nothing', () => {
  const run = () => { const s = dive(named(1, 'data')); play(s, hunter, 200); const h = s.hash(); s.free(); return h; }, before = run(); let n = 0; for (const g = rehearse(241); !g.next().done; ) n++; assert.ok(n > 200, `${n} slices`); assert.equal(run(), before);
});
test('a flight that never ends is over after 280 seconds, for the price of the ship', () => { const s = new RudSim({ drop: false, place: 0 } as never); s.step = 280 * 60; for (let k = 0; k < 3 && s.settledStep < 0; k++) s.tick(none); assert.ok(s.settledStep > 0); assert.ok(s.ledger.has('b:ship')); assert.equal(s.stats.impactPlace, 'thin air'); assert.ok(GAME.SIM_VERSION === 3); s.free(); });
