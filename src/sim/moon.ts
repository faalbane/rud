/** The secret branch: a very fast, very low flight over the Moon, and the crash at the end of it. Local coordinates, no rigid-body engine. */
import { FUEL, LUNAR, SHIP, SIM_DT, STACK } from '../config.ts';
import type { CraterDef, LunarLayout, LunarTargetDef, LunarTargetType, Quat, RockDef } from '../types.ts';
import { clamp, dasin, dcos, dsin, lerp, quatYPR, TAU } from './dmath.ts';
import { ease } from './helm.ts';
import type { Body } from './physics.ts';
import { Rng } from './rng.ts';
import type { RudSim, SampledInput } from './sim.ts';
import { copy3, copy4, len3, qSpin } from './vec.ts';

const HALF = SHIP.LENGTH / 2, W = STACK.RADIUS;
/** Most metres per second sideways and up or down, however fast it goes: the corridor is 500 m wide and full of things. Letting go, it slowly settles; that is part of the job. */
const ASIDE = 160, RISE = 112, SINK = 5;
/** There is only one way to go here, so the stick says how far the nose is off it: hold and it leans out, let go and it comes back. */
const LEAN = ease(3.6), ROLL = ease(5), SPOOL = ease(1.2);
/** Slower than this and the core only wobbles. */
export const CORE_SPEED = 1000;
/** Seconds between the core going up and the Moon visibly giving up on its orbit. */
export const FALL_DELAY = 3;
/** Anything lower than this is caught by a low pass all the same. */
const KERB = 20;
const RIDGE_HALF = 320;
/** Real lunar gravity would make this a very long film. */
const LOW_G = 11;

// ───────────── the place ─────────────
export function buildMoon(seed: number): LunarLayout {
  const rng = new Rng(seed ^ 0x4d4f4f4e), craters: CraterDef[] = [], rocks: RockDef[] = [], targets: LunarTargetDef[] = [], terminatorZ = -3750;
  const T = (type: LunarTargetType, x: number, z: number, r: number, h: number, value: number, label: string, nudge: [number, number], note?: string, hero = false, y = 0) =>
    targets.push({ id: targets.length, type, x, y, z, r, h, yaw: rng.range(0, TAU), value, label, note, hero, nudge });
  // sunlit side: heritage
  T('reflector', -70, -520, 5, 4, 1_200_000, 'Laser Retroreflector', [0.02, 0.05], 'The Moon is now approximately somewhere');
  T('rover', 46, -980, 6, 4, 38_000_000, 'Vintage Rover (mint condition)', [0.03, 0.08], 'One careful owner. Low mileage.', true);
  T('golfballs', -118, -1490, 4, 2, 12, 'Two Golf Balls', [0.02, 0.05], 'Found them', true);
  T('deeds', 96, -2080, 26, 3, 1_160_000, 'Novelty Deeds, One Acre (x40,000)', [0.03, 0.08], '$29 each. Non-refundable.', true);
  T('lander', -40, -2620, 9, 8, 410_000_000, 'Antique Lander (bottom half)', [0.04, 0.1], 'The top half left without it', true);
  T('monolith', 150, -3180, 5, 14, 1, 'Unregistered Structure', [0.06, 0.12], 'It was here when we got here');
  // dark side: somebody else's problem
  T('dish', -165, -4560, 30, 46, 260_000_000, 'Very Large Listening Dish', [0.2, 0.32], 'They have heard your podcast');
  T('condos', 60, -4720, 34, 92, 480_000_000, 'Alien Condos (all vacant)', [0.22, 0.4], 'Owned by an LLC in another galaxy');
  T('garage', -60, -4960, 42, 34, 190_000_000, 'Alien Parking Garage (validated)', [0.2, 0.36], 'Saucers under 2 m only', true);
  T('mall', 176, -5080, 46, 22, 150_000_000, 'Alien Strip Mall', [0.2, 0.34], 'Also has a mattress store');
  T('tower', -190, -5290, 24, 170, 720_000_000, 'Ministry of Abductions', [0.28, 0.52], 'Closed for renovation', true);
  T('saucers', 40, -5380, 40, 14, 640_000_000, 'Saucer Dealership', [0.22, 0.42], '0% APR for 900 years', true);
  T('condos', 96, -5600, 26, 120, 520_000_000, 'Alien Condos (Phase II)', [0.24, 0.44]);
  T('mothership', -52, -5920, 104, 62, 3_900_000_000, 'Mothership (out of network)', [0.7, 0.9], 'Your plan does not cover this', true);
  T('tower', 112, -5985, 21, 150, 610_000_000, 'Unregistered Structure (Tall)', [0.26, 0.5], 'No permit on file');
  T('pylon', 92, -6250, 8, 118, 95_000_000, 'Power Pylon', [0.2, 0.3]); T('pylon', 246, -6250, 8, 118, 95_000_000, 'Power Pylon', [0.2, 0.3]);
  T('core', 168, -6480, 13, 26, 2_600_000_000, 'Power Core (do not touch)', [0.5, 0.97], 'You touched it', true, 14);
  const core = targets.length - 1;
  T('condos', 20, -6380, 36, 84, 450_000_000, 'Alien Condos (rent-controlled)', [0.22, 0.4]); T('dish', -180, -6500, 34, 50, 270_000_000, 'Karaoke Uplink', [0.2, 0.32]);
  // the core sits in a slot between two spires, a ring and a bit apart
  const R = (type: RockDef['type'], x: number, z: number, r: number, h: number) => rocks.push({ id: rocks.length, type, x, z, r, h });
  R('spire', 97, -6440, 17, 210); R('spire', 239, -6436, 17, 230); R('spire', 168, -6540, 26, 260); R('spire', 78, -6600, 24, 190);
  const free = (x: number, z: number, r: number) => targets.every((t) => (t.x - x) * (t.x - x) + (t.z - z) * (t.z - z) > (t.r + r + 26) * (t.r + r + 26)) && rocks.every((q) => (q.x - x) * (q.x - x) + (q.z - z) * (q.z - z) > (q.r + r + 14) * (q.r + r + 14));
  for (let k = 0; k < 90; k++) { const x = rng.range(-245, 245), z = rng.range(-6900, -420), dark = z < terminatorZ - RIDGE_HALF, r = rng.range(6, 20); if (Math.abs(z - terminatorZ) > RIDGE_HALF && free(x, z, r)) R(dark && rng.chance(0.3) ? 'spire' : 'boulder', x, z, r, r * rng.range(0.9, 1.5)); }
  for (const q of rocks) if (q.type === 'spire' && q.h < 40) { q.h = rng.range(70, 170); q.r = Math.min(q.r, 14); }
  for (let k = 0; k < 70 && craters.length < 26; k++) {
    const r = rng.range(40, 170), x = rng.range(-280, 280), z = rng.range(-6700, -260); if (Math.abs(z - terminatorZ) < RIDGE_HALF + r) continue;
    if (!targets.every((t) => (t.x - x) * (t.x - x) + (t.z - z) * (t.z - z) > (t.r + r * 1.6) * (t.r + r * 1.6)) || !craters.every((c) => (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z) > (c.r + r) * (c.r + r) * 1.5)) continue;
    craters.push({ x, z, r, depth: r * rng.range(0.1, 0.18), rim: r * rng.range(0.14, 0.26) });
  }
  return { length: LUNAR.LENGTH, terminatorZ, craters, rocks, targets, core };
}

/** Ground height. The renderer must use this same function, or people will complain about invisible hills. */
export function lunarHeight(L: LunarLayout, x: number, z: number): number {
  let h = 3 * dsin(x * 0.017 + z * 0.006) + 2 * dsin(z * 0.023);
  for (let i = 0; i < L.craters.length; i++) {
    const c = L.craters[i], dx = x - c.x, dz = z - c.z, q = c.r * 1.55; if (dx > q || dx < -q || dz > q || dz < -q) continue;
    const d = Math.sqrt(dx * dx + dz * dz) / c.r; if (d >= 1.55) continue;
    if (d < 1) { const e = d * d; h += -c.depth + (c.depth + c.rim) * e * e; } else { const t = 1 - (d - 1) / 0.55; h += c.rim * t * t; }
  }
  const t = 1 - Math.abs(z - L.terminatorZ) / RIDGE_HALF; if (t > 0) h += (74 + 20 * dsin(x * 0.021)) * t * t * (3 - 2 * t); // the ridge that hides the dark side
  const wall = Math.abs(x) - LUNAR.HALF_W - 25; if (wall > 0) h += Math.min(150, wall * 0.45);
  if (z < -L.length + 150) h += (-L.length + 150 - z) * 1.1;
  return h;
}

// ───────────── the visit ─────────────
interface Pending { at: number; id: number }
export class Moon {
  clock = 0; crashed = false; coreAt = -1;
  /** Its own dice: what happened on the way here changes nothing. */ private rng = new Rng(0x6d6f6f6e); private boost = 0; private parts: Body[] = []; private spin: number[][] = [];
  private queue: Pending[] = []; private hx = 0; private hz = -1; private rest = 0; private readyAt = 0; private nudged = 0;
  /** Where each target stands. */
  private foot: number[];
  constructor(private sim: RudSim, private L: LunarLayout) { this.foot = L.targets.map((t) => t.y + (t.id === L.core ? 0 : Math.max(0, lunarHeight(L, t.x, t.z)))); }

  begin(): void {
    const r = this.sim.rocket, p = r.pos; p[0] = 0; p[1] = LUNAR.START_Y + 620; p[2] = LUNAR.TRANSFER * 1000;
    r.yaw = 0; r.pitch = -0.2; r.roll = 0; r.heat = 0; r.mach = 0; quatYPR(0, r.pitch, 0, r.quat); copy3(r.prev, p); copy4(r.prevQuat, r.quat);
  }
  /** Phase 'lunar'. */
  fly(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, p = r.pos, t = sim.phaseTime; copy3(r.prev, p); copy4(r.prevQuat, r.quat);
    if (t <= LUNAR.TRANSFER) { // on rails: falling out of the sky and levelling off
      const u = clamp(t / LUNAR.TRANSFER, 0, 1), w = 1 - u; r.burning = false; r.speed = lerp(1000, LUNAR.SPEED, u);
      p[0] = 0; p[1] = LUNAR.START_Y + 620 * w * w * w; p[2] = LUNAR.TRANSFER * (w * LUNAR.SPEED + 150 * w * w);
      r.pitch = -0.55 * w * w; r.altKm = p[1] / 1000 + 380_000 * w * w * w * w; quatYPR(0, r.pitch, 0, r.quat);
      r.vel[0] = 0; r.vel[1] = (p[1] - r.prev[1]) / SIM_DT; r.vel[2] = (p[2] - r.prev[2]) / SIM_DT; return;
    }
    r.burning = i.burn && r.fuel > 0; r.fuel = Math.max(0, r.fuel - SIM_DT * (r.burning ? 1 / FUEL.BURN_TIME : 0));
    this.boost += ((r.burning ? 1 : 0) - this.boost) * SPOOL; const v = (r.speed = lerp(LUNAR.SPEED, LUNAR.BURN_SPEED, this.boost)); if (v > sim.stats.topSpeed) sim.stats.topSpeed = v;
    // the ship goes where the nose points, as everywhere; but eighty metres of ring do not turn on a dime
    r.yaw += (-i.sx / 7 * dasin(ASIDE / v) - r.yaw) * LEAN; r.pitch += ((i.sy ? i.sy / 7 * dasin(RISE / v) : -SINK / v) - r.pitch) * LEAN; r.roll += (-i.sx / 7 * 0.5 - r.roll) * ROLL;
    if (Math.abs(p[0]) >= LUNAR.HALF_W && p[0] * r.yaw < 0) r.yaw *= 0.8; if (p[1] >= LUNAR.CEILING && r.pitch > 0) r.pitch *= 0.8; // the edge of the lane, and as high as it goes
    const c = dcos(r.pitch) * v; r.vel[0] = -dsin(r.yaw) * c; r.vel[1] = dsin(r.pitch) * v; r.vel[2] = -dcos(r.yaw) * c;
    p[0] = clamp(p[0] + r.vel[0] * SIM_DT, -LUNAR.HALF_W, LUNAR.HALF_W); p[1] = Math.min(LUNAR.CEILING, p[1] + r.vel[1] * SIM_DT); p[2] += r.vel[2] * SIM_DT;
    r.altKm = Math.max(0, p[1]) / 1000; quatYPR(r.yaw, r.pitch, r.roll, r.quat);
    this.sweep();
  }
  /** March the ring (it is in front, and it is wide) along this step's path until it touches something. */
  private sweep(): void {
    const { rocks, targets, core } = this.L, r = this.sim.rocket, a = r.prev, b = r.pos, n = Math.ceil(r.speed * SIM_DT / 5), d = HALF + 9, ny = dsin(r.pitch) * d;
    /** Half width of the ring's disc at height h above its centre. */
    const chord = (h: number) => h >= W || h <= -W ? 0 : Math.sqrt(W * W - h * h);
    for (let k = 1; k <= n; k++) {
      const t = k / n, x = lerp(a[0], b[0], t), y = lerp(a[1], b[1], t) + ny, z = lerp(a[2], b[2], t) - d;
      for (let i = 0; i < targets.length; i++) {
        const q = targets[i], dx = Math.abs(x - q.x), dz = z - q.z, reach = Math.sqrt(Math.max(0, (q.r + 5) * (q.r + 5) - dz * dz)); if (!reach || dx > reach + W) continue;
        if (i === core) { const dy = y - q.y - q.r; if (dx * dx + dy * dy < (reach + W) * (reach + W)) { this.crash(x + (q.x - x) * 0.6, q.y + q.r, z, i); return; } }
        else { const off = Math.max(0, dx - reach), top = this.foot[i] + q.h; if (off < W && y - chord(off) < Math.max(top, this.foot[i] + KERB)) { this.crash(x + clamp(q.x - x, -W, W) * 0.8, Math.min(y, top), z, i); return; } }
      }
      for (const q of rocks) {
        const dx = Math.abs(x - q.x), dz = Math.abs(z - q.z); if (dz > q.r + 2 || dx > q.r + W || y - W > q.h) continue;
        for (let h = -36; h <= 36; h += 12) { const up = Math.max(0, y + h); if (up > q.h) break; const c = q.r * (1 - 0.75 * up / q.h) + 1.5; if (dz < c && dx < chord(h) + Math.sqrt(c * c - dz * dz)) { this.crash(x + clamp(q.x - x, -W, W), up, z, -1); return; } }
      }
      for (let q = -30; q <= 30; q += 15) if (y - chord(q) < lunarHeight(this.L, x + q, z) + 1) { this.crash(x + q, y - chord(q), z, -1); return; }
    }
  }

  private crash(x: number, y: number, z: number, hit: number): void {
    const sim = this.sim, r = sim.rocket, v = r.vel, sp = len3(v[0], v[1], v[2]), k = clamp((sp - 500) / 900, 0, 1), dark = z < this.L.terminatorZ, t = hit >= 0 ? this.L.targets[hit] : null, rng = this.rng;
    this.crashed = true; r.wrecked = true; r.live = true; r.burning = false; r.mach = 0; sim.impactStep = sim.step; sim.stats.impactSpeed = sp;
    sim.stats.impactPlace = t ? `the ${t.label.replace(/ \(.*/, '')} on the Moon` : dark ? 'the dark side of the Moon' : 'the Moon';
    const h = Math.sqrt(v[0] * v[0] + v[2] * v[2]); this.hx = v[0] / h; this.hz = v[2] / h;
    sim.setPhase('crash'); sim.emit({ t: 'impact', pos: [x, y, z], vel: [v[0], v[1], v[2]], energy: 500 * 60 * sp * sp, surface: t ? 'building' : 'ground' });
    sim.lunarBang(hit === this.L.core ? 'core' : 'lunar', x, y, z, 4 + 6 * k, 100 + 120 * k);
    sim.moonBill('dust', 'Moon Dust (protected site)', 2_400_000, x, y, z, 'Taken 4.5 billion years to settle');
    if (t && hit === this.L.core && sp >= CORE_SPEED) this.critical(x, z);
    else { this.nudge(t ? lerp(t.nudge[0], t.nudge[1], hit === this.L.core ? clamp(sp / CORE_SPEED, 0, 1) : k) : lerp(0.02, 0.12, k)); if (t) this.queue.push({ at: sim.step + 2, id: hit }); this.splash(x, y, z, 100 + 120 * k, hit); }
    r.fuel = Math.min(1, r.fuel); sim.fuelMax = 1; sim.shipLost(x, y, z);
    const back = [-7.45, 1, 8.45, -HALF - 9], half = [4.55, 3.9, 3.55, 5], mass = [24, 9, 10, 150], R = SHIP.RADIUS; // the same three pieces as down in the city, and the ring
    for (let i = 0; i < 4; i++) {
      const b = sim.phys.loose(i < 3 ? 'rocket' : 'ring', i < 3 ? i : sim.ringShip, mass[i], i < 3 ? R : W, i < 3 ? R : W, half[i], r.pos[0], Math.max(lunarHeight(this.L, r.pos[0], r.pos[2]) + 3, r.pos[1]), r.pos[2] + back[i], r.quat as Quat, 'steel'), q = (i ? 0.7 : 1) * (hit >= 0 ? 0.1 : 0.15);
      b.burning = true; b.vel[0] = v[0] * q + rng.range(-30, 30); b.vel[1] = 26 + rng.range(6, 26) * (1 + i * 0.5); b.vel[2] = v[2] * q + rng.range(-20, 20);
      this.parts.push(b); const w = i < 3 ? 1 : 0.25; this.spin.push([rng.range(-3, 3) * w, rng.range(-2, 2) * w, rng.range(-3, 3) * w]);
    }
    this.readyAt = sim.step + 40; copy3(r.pos, this.parts[0].pos); copy3(r.prev, r.pos);
  }
  /** Direct hit on the core, fast enough: the whole dark side goes, and the Moon with it. */
  private critical(x: number, z: number): void {
    const sim = this.sim, T = this.L.targets, core = this.L.core; this.coreAt = sim.step; this.nudge(1);
    sim.lunarBang('core', T[core].x, T[core].y + T[core].r, T[core].z, 20, 520);
    for (const t of T) if (t.z < this.L.terminatorZ) this.queue.push({ at: sim.step + 2 + Math.round(Math.sqrt((t.x - x) * (t.x - x) + (t.z - z) * (t.z - z)) / 700 / SIM_DT), id: t.id });
  }
  /** Knock over whatever is within R of a blast, nearest first. */
  private splash(x: number, y: number, z: number, R: number, except: number): void {
    for (const t of this.L.targets) {
      if (t.id === except || this.sim.lunarHit[t.id]) continue; const d = Math.sqrt((t.x - x) * (t.x - x) + (t.z - z) * (t.z - z)) - t.r * 0.8; if (d > R || y > this.foot[t.id] + t.h + R * 0.6) continue;
      this.queue.push({ at: this.sim.step + 4 + Math.round(Math.max(0, d) / 260 / SIM_DT), id: t.id }); this.nudge(t.nudge[0] * 0.35 * (1 - Math.max(0, d) / R), true);
    }
  }
  /** Momentum adds up, but only the core gets it over the line. */
  private nudge(a: number, extra = false): void {
    const sim = this.sim, was = sim.moonMeter, to = a >= 1 ? 1 : Math.min(0.97, extra || was > 0 ? was + a * (1 - was) : a); if (to <= was + 0.001) return;
    sim.moonMeter = to; this.nudged = sim.step; sim.emit({ t: 'moonNudge', value: to, add: to - was });
  }

  /** Phase 'crash' (and 'doom') on the Moon. */
  after(i: SampledInput): void {
    const sim = this.sim, r = sim.rocket, L = this.L, g = LUNAR.GRAVITY * LOW_G, R = SHIP.RADIUS + 0.4; this.clock += SIM_DT;
    for (let k = 0; k < this.queue.length; k++) {
      const q = this.queue[k]; if (q.at > sim.step) continue; this.queue.splice(k--, 1); if (sim.lunarHit[q.id]) continue;
      const t = L.targets[q.id]; sim.lunarHit[q.id] = 1; const tall = this.foot[t.id] + t.h * 0.5; sim.moonBill('m' + t.id, t.label, t.value, t.x, tall, t.z, t.note, t.hero);
      sim.emit({ t: 'lunarHit', id: t.id, pos: [t.x, tall, t.z], value: t.value, label: t.label });
      if (t.r > 12 || t.h > 40) { sim.lunarBang(q.id === L.core ? 'core' : 'lunar', t.x, tall, t.z, 1.5 + t.r * 0.05, t.r * 1.5 + 24); if (this.coreAt < 0) this.splash(t.x, tall, t.z, 26 + t.r * 1.2, t.id); }
    }
    if (r.live && !sim.boomReady && sim.step > this.readyAt && sim.wreck.canBoom) { sim.boomMeter = Math.min(1, sim.boomMeter + 0.02); if (sim.boomMeter >= 1) { sim.boomReady = true; sim.emit({ t: 'boomReady' }); } }
    for (let k = 0; k < this.parts.length; k++) {
      const b = this.parts[k], v = b.vel, p = b.pos; copy3(b.prev, p); copy4(b.prevQuat, b.quat); if (b.asleep) continue;
      if (!k && r.live && sim.phase === 'crash') this.aftertouch(i, b);
      v[1] -= g * SIM_DT; p[0] += v[0] * SIM_DT; p[1] += v[1] * SIM_DT; p[2] += v[2] * SIM_DT; const s = this.spin[k]; qSpin(b.quat, s[0], s[1], s[2], SIM_DT);
      if (Math.abs(p[0]) > LUNAR.HALF_W + 60) { p[0] = clamp(p[0], -LUNAR.HALF_W - 60, LUNAR.HALF_W + 60); v[0] *= -0.4; }
      const ground = lunarHeight(L, p[0], p[2]) + (k < 3 ? R : 16);
      if (p[1] < ground) {
        p[1] = ground; const down = -v[1]; // skid and bounce, throwing dust
        if (down > 9) { sim.emit({ t: 'slam', pos: [p[0], ground - 2, p[2]], vel: [v[0], v[1], v[2]], strength: Math.min(1, down / 60) }); v[1] = down * 0.34; } else v[1] = 0;
        const drag = down > 9 ? 0.8 : 1 - SIM_DT * 2.2; v[0] *= drag; v[2] *= drag; for (let q = 0; q < 3; q++) s[q] *= down > 9 ? 0.75 : 0.95;
        if (len3(v[0], v[1], v[2]) < 3) { b.asleep = true; v[0] = v[1] = v[2] = 0; }
      }
      if (!k) for (const t of L.targets) if (!sim.lunarHit[t.id] && p[1] < this.foot[t.id] + Math.max(t.h, 5) && (p[0] - t.x) * (p[0] - t.x) + (p[2] - t.z) * (p[2] - t.z) < (t.r + 4) * (t.r + 4)) { this.queue.push({ at: sim.step, id: t.id }); this.nudge(t.nudge[0] * 0.5, true); v[0] *= 0.5; v[2] *= 0.5; }
    }
    const b = this.parts[0]; copy3(r.prev, b.prev); copy3(r.pos, b.pos); copy4(r.prevQuat, b.prevQuat); copy4(r.quat, b.quat); copy3(r.vel, b.vel); r.speed = len3(b.vel[0], b.vel[1], b.vel[2]); r.altKm = Math.max(0, b.pos[1]) / 1000;
    if (r.live) { sim.stats.airtime += SIM_DT; this.rest = b.asleep ? this.rest + SIM_DT : 0; if (this.rest > (sim.boomReady ? 3 : 0.8)) { r.live = false; sim.boomReady = false; } }
    if (this.coreAt >= 0 && !sim.doom) {
      const n = sim.step - this.coreAt; if (n % 40 === 20) sim.lunarBang('core', 168 + this.rng.range(-260, 60), 20, -6300 + this.rng.range(-300, 700), 9, this.rng.range(140, 320)); // it keeps going off
      if (n >= FALL_DELAY / SIM_DT) sim.triggerDoom('moon', r.pos[0], 0, r.pos[2]);
    }
  }
  private aftertouch(i: SampledInput, b: Body): void {
    const sim = this.sim, v = b.vel, a = 110 * SIM_DT / 7; v[0] += (-this.hz * i.sx + this.hx * i.sy) * a; v[2] += (this.hx * i.sx + this.hz * i.sy) * a;
    if (!i.boom || !sim.boomReady) return;
    const k = sim.wreck.spend(b.pos), p = b.pos, side = 120; this.readyAt = sim.step + 60; this.rest = 0;
    sim.lunarBang('crashbreaker', p[0], p[1], p[2], 3 + 2 * k, 60 + 50 * k); this.splash(p[0], p[1], p[2], 60 + 50 * k, -1); this.nudge(0.03 * k, true);
    v[0] = v[0] * 0.3 + (-this.hz * i.sx + this.hx * i.sy) / 7 * side; v[2] = v[2] * 0.3 + (this.hx * i.sx + this.hz * i.sy) / 7 * side; v[1] = 38 + 16 * k; b.asleep = false;
    for (let q = 0; q < 3; q++) this.spin[0][q] = this.rng.range(-4, 4);
  }
  /** Nothing left in the air and nothing left to say. */
  get quiet(): boolean { return !this.sim.rocket.live && !this.queue.length && this.coreAt < 0 && this.sim.step - this.nudged > 60; }
}
