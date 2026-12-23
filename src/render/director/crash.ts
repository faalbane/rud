/**
 * The crash. One camera that stays with the wreck the whole time, at the height of the action, a few car lengths away: what flies past the lens is the show. It lives in polar coordinates about the wreck
 * (az = 0 is behind it, seen along the heading at first contact), because "up" on the stick pushes along that heading and must always mean "away from me": az never leaves CONE.
 * Ten times a second it asks which place around the wreck would be best now (air around the lens, a clear view, no smoke, depth behind the wreck, whatever is about to happen in the picture), and glides
 * there on critically damped springs. It cuts only when it has to: a wall closes in, or something so large falls that two seconds from far away are worth more than the wreck.
 */
import * as THREE from 'three';
import { SHIP, STACK } from '../../config.ts';
import type { BodyState, SimView, Vec3 } from '../../types.ts';
import type { Haze } from './haze.ts';
import { clamp, damp, headTo, lerp, newRig, rad, type Rig, smooth, Spring, Spring3, type Subject, wrap } from './math.ts';
import type { PlaceProbe, Probe } from './probe.ts';
import type { Street } from './street.ts';

/** Furthest the camera strays from straight behind. At 62 degrees "away" is still more away than sideways. */
export const CONE = rad(62);
const AZ = [0, 12, -12, 25, -25, 38, -38, 50, -50, 62, -62].map(rad), EL = [0.14, 0.26, 0.42, 0.64, -0.22, 0.9], ROUND = AZ.length * EL.length;
/** Metres: nearest, furthest, and how low the lens may go. */
const NEAR = 10, FAR = 35, FLOOR = 1.35;
/** Seconds of the audience between two cuts, at least. */
const CALM = 0.8;
/** Something the picture should have in it besides the wreck. */
export interface Interest { at: THREE.Vector3; w: number; /** Clock of this camera. */ until: number; size: number; cluster: number; body: number }

export class Crash {
  readonly rig = newRig(); /** A jump happened in this frame. */ cut = false; /** What the picture is about: focus for smoke, shadows, sound. */ readonly at = new THREE.Vector3();
  heading = 0; since = 0; /** Metres to the wreck, metres of wreck. */ range = 30; size: number = SHIP.LENGTH; /** Seconds since the last cut. */ calm = 9;
  private clock = 0; private side = 1; private az = new Spring(); private el = new Spring(0.3); private r = new Spring(30); private reach = 30; private wantAz = 0; private wantEl = 0.2; private wantR = 24; private score = 9; private hurry = 0;
  private hub = new Spring3(); private aim = new Spring3(); private dodge = new Spring3(); private pullY = new Spring(); private pullP = new Spring(); private fov = new Spring(58); private kick = 0; private hush = 0; private dead = 0; private lead = -1;
  private i = 0; private best = 9; private bAz = 0; private bEl = 0; private bR = 0; private blind = 0; private far: { p: THREE.Vector3; look: THREE.Vector3; fov: number; t: number; dur: number } | null = null; private rested = 9; private fars = 0;
  private readonly interests: Interest[] = Array.from({ length: 6 }, () => ({ at: new THREE.Vector3(), w: 0, until: -1, size: 0, cluster: -1, body: -1 })); private hot: Interest | null = null; private stage = new THREE.Vector3();
  private T = new THREE.Vector3(); private V = new THREE.Vector3(); private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3(); private d = new THREE.Vector3(); private eye = new THREE.Vector3(); private was = new THREE.Vector3();

  /** First contact. `from` = where the camera is now; it swings from there to the best place beside the wreck, or cuts if there is a wall in between. */
  begin(sim: SimView, s: Subject, vel: Vec3, from: Rig, probe: Probe, street: Street, haze: Haze, tall: number, aspect: number): void {
    const h = Math.hypot(vel[0], vel[2]); this.heading = h > 5 ? Math.atan2(-vel[0], -vel[2]) : s.yaw; this.since = this.dead = this.kick = this.hush = this.rested = this.fars = this.i = this.clock = this.blind = 0; this.best = 9; this.far = null; this.lead = -1; this.size = SHIP.LENGTH; this.hot = null; for (const q of this.interests) q.until = -1;
    this.T.copy(s.p); this.T.y += 1; this.hub.jump(this.T); this.aim.jump(this.T); this.dodge.jump(this.a.set(0, 0, 0)); this.pullY.jump(0); this.pullP.jump(0); this.stage.copy(s.p); this.fov.jump(clamp(from.fov, 50, 70)); this.was.copy(from.p);
    this.polar(from.p); this.reach = this.r.x; this.wantR = this.length(aspect, 58); this.calm = 9; street.survey((probe as PlaceProbe).layout ?? sim.layout, sim, s.p.x, s.p.z, 60); this.choose(sim, probe, street, haze, tall, aspect, ROUND);
    if (this.score < 8) { this.side = Math.sign(this.wantAz) || this.side; let free = true; for (let k = 1; k <= 6 && free; k++) { const u = k / 6; this.place(lerp(this.az.x, this.wantAz, u), lerp(this.el.x, this.wantEl, u), lerp(this.r.x, this.wantR, u), this.a); if (probe.roof(sim, this.a.x, this.a.y, this.a.z, 0.8) > -Infinity) free = false; } if (!free) this.jump(); }
  }
  /** The city around the wreck was swapped or the camera starts in the middle of a crash (films): stand in the best place at once. */
  enter(sim: SimView, s: Subject, heading: number, probe: Probe, street: Street, haze: Haze, tall: number, aspect: number): void { this.begin(sim, s, [-Math.sin(heading) * 10, 0, -Math.cos(heading) * 10], this.rig, probe, street, haze, tall, aspect); this.since = 9; this.size = 9; this.wantR = this.length(aspect, 58); this.choose(sim, probe, street, haze, tall, aspect, ROUND); this.jump(); }

  /** Something is about to happen, or happening, there: try to have it in the picture for so many seconds. */
  notice(x: number, y: number, z: number, w: number, seconds: number, size: number, cluster = -1, body = -1): void {
    let k = this.interests[0]; for (const q of this.interests) { if (q.until > this.clock && ((cluster >= 0 && q.cluster === cluster) || (body >= 0 && q.body === body) || (cluster < 0 && body < 0 && q.cluster < 0 && q.body < 0 && Math.hypot(q.at.x - x, q.at.z - z) < 14))) { k = q; break; } if ((q.until > this.clock ? q.w : 0) < (k.until > this.clock ? k.w : 0)) k = q; }
    if (k.until > this.clock && k.w > w && k.cluster !== cluster) return; k.at.set(x, y, z); k.w = w; k.until = this.clock + seconds; k.size = size; k.cluster = cluster; k.body = body;
  }
  /** The player fired: whatever we were looking at, look at that. */
  boom(): void { this.kick = 1; if (this.far && this.far.t > CALM) this.far.t = 99; this.rested = 0; }

  update(sim: SimView, s: Subject, dt: number, probe: Probe, street: Street, haze: Haze, tall: number, aspect: number, steer: number | undefined): Rig {
    this.cut = false; this.clock += dt; this.since += dt; this.calm += dt; this.rested += dt; const r = this.rig, R = sim.rocket; if (steer !== undefined) { this.az.x = wrap(this.az.x + this.heading - steer); this.heading = steer; }
    const slow = this.since < 2.4 ? 0 : clamp((0.62 - s.rate) / 0.3, 0, 1); this.hush = damp(this.hush, slow, slow > this.hush ? 9 : 5, dt); this.kick = damp(this.kick, 0, 1.7, dt); this.dead = R.live ? 0 : this.dead + dt;
    this.follow(sim, s, dt, street); const T = this.T, V = this.V, fast = V.length();
    // Framing: so many car lengths that the wreck takes a good quarter of the width.
    const f = 58 - 7 * this.hush + 11 * this.kick; this.fov.to(f, this.kick > 0.6 ? 10 : 4, dt); this.size = damp(this.size, this.wreckSize(sim), 3, dt * Math.max(0.3, s.rate)); this.wantRadius = this.length(aspect, 58 - 7 * this.hush) + Math.min(9, fast * 0.09) + 5 * this.kick;
    this.clockwork(sim, dt, probe, street, haze, tall, aspect);
    // The hub follows the wreck without lag at steady speed; when it is stopped dead, the camera swings a little too far, as something with weight would. Upwards it is slow: a wreck that is thrown into the sky leaves the frame's middle, and the lens has to look up at it.
    const up = T.y > this.hub.p.y + 2 && R.live; this.a.copy(V); if (up) this.a.y *= 0.35; this.hub.to(T, 7.5, dt, this.a, up ? 2.2 : 6); this.aim.to(T, 12, dt, V);
    const w = this.since < 2.6 ? 4.6 : this.hurry > 0 ? 7 : 2.6; this.hurry = Math.max(0, this.hurry - dt); this.az.to(this.wantAz, w, dt); this.az.x = clamp(this.az.x, -CONE - 0.1, CONE + 0.1); this.el.to(this.wantEl, w, dt); this.r.to(this.wantR, w * 0.8, dt);
    const E = this.eye; this.place(this.az.x, this.el.x, this.r.x, E); const free = this.boomLength(sim, probe, E); this.reach = free < this.reach ? damp(this.reach, free, 18, dt) : damp(this.reach, free, 2.6, dt); if (this.reach < this.r.x - 0.05) this.place(this.az.x, this.el.x, Math.min(this.r.x, this.reach), E);
    this.sidestep(sim, dt, s.rate, street, E); E.add(this.dodge.p); this.settle(sim, probe, E, dt); r.p.copy(E); this.was.copy(E); this.range = E.distanceTo(T);
    this.frame(dt, aspect, r); r.fov = this.fov.x; this.at.copy(this.dead > 0.6 ? this.T : s.p);
    if (this.far) this.distant(dt, r);
    return r;
  }
  private wantRadius = 24;

  /** Metres at which the wreck fills its share of the width. */
  private length(aspect: number, fov: number): number { const share = lerp(0.34, 0.27, smooth(this.since, 1.2, 3)); return clamp(this.size / (share * 2 * Math.tan(rad(fov / 2)) * clamp(aspect, 0.8, 1.78)), NEAR + 3, this.size > 40 ? 105 : FAR); }
  /** The piece that is steered: the whole ship at first, then its nose; and eighty metres of ring rolling down the avenue beat anything the ship could be doing. */
  private wheel: BodyState | null = null;
  private wreckSize(sim: SimView): number {
    this.wheel = null; if (sim.docked) for (const b of sim.bodies) if (b.kind === 'ring' && !b.asleep && !b.hidden && b.vel[0] ** 2 + b.vel[2] ** 2 > 30) { this.wheel = b; return b.hx * 2; }
    if (this.lead < 0 || sim.step % 30 === 0) { let d = 1e9; for (const b of sim.bodies) if (b.kind === 'rocket') { const q = Math.abs(b.pos[0] - sim.rocket.pos[0]) + Math.abs(b.pos[1] - sim.rocket.pos[1]) + Math.abs(b.pos[2] - sim.rocket.pos[2]); if (q < d) { d = q; this.lead = b.id; this.half = b.hz; } } }
    return this.since < 1.1 || this.lead < 0 ? SHIP.LENGTH : Math.max(7, this.half * 2);
  }
  private half = 5;

  /** Where the subject is and how fast it moves, in metres per second of the audience. */
  private follow(sim: SimView, s: Subject, dt: number, street: Street): void {
    const T = this.T, V = this.V; T.copy(s.p); V.copy(s.v).multiplyScalar(s.rate); if (V.length() > 260) V.setLength(260);
    if (this.wheel) { const b = this.wheel; T.fromArray(b.pos); T.y = Math.max(16, T.y * 0.8); V.fromArray(b.vel).multiplyScalar(s.rate); }
    // What matters most right now, besides the wreck.
    let hot: Interest | null = null; for (const q of this.interests) if (q.until > this.clock) { if (q.cluster >= 0) { let live = false; for (const c of sim.clusters) if (c.id === q.cluster && !c.done) { q.at.fromArray(c.pos); live = true; } if (!live) q.cluster = -1; } if (q.body >= 0) for (const b of sim.bodies) if (b.id === q.body) q.at.fromArray(b.pos); const away = q.at.distanceTo(T), v = q.w * (1 - smooth(away, 90, 190)); if (away > 5 && v > (hot ? this.hotW : 0.15)) { hot = q; this.hotW = v; } }
    this.hot = hot;
    // The wreck has come to rest for good (or sunk): the crash has not. Drift to where things still break.
    if (this.dead > 0.7 && !this.wheel) { const q = hot && this.hotW > 0.4 ? hot.at : null; if (q) this.stage.lerp(this.a.copy(q).setY(clamp(q.y, 1.5, 16)), 1 - Math.exp(-1.6 * dt)); T.copy(this.stage); V.set(0, 0, 0); void street; } else this.stage.copy(T);
    T.y += 1.1;
  }
  private hotW = 0;

  /** From polar coordinates about the hub to a point, never lower than the lens may go. */
  private place(az: number, el: number, r: number, out: THREE.Vector3): THREE.Vector3 { const a = this.heading + az, c = Math.cos(el) * r, H = this.hub.p; out.set(H.x + Math.sin(a) * c, H.y + Math.sin(el) * r, H.z + Math.cos(a) * c); return out; }
  private polar(p: THREE.Vector3): void { const d = this.a.copy(p).sub(this.hub.p), l = Math.max(1, d.length()); this.r.jump(clamp(l, NEAR, 60)); this.el.jump(Math.asin(clamp(d.y / l, -0.6, 1))); this.az.jump(clamp(wrap(Math.atan2(d.x, d.z) - this.heading), -CONE, CONE)); }

  // ── Choosing ──
  private clockwork(sim: SimView, dt: number, probe: Probe, street: Street, haze: Haze, tall: number, aspect: number): void {
    if (this.i === 0) street.survey((probe as PlaceProbe).layout ?? sim.layout, sim, this.hub.p.x, this.hub.p.z, 48);
    this.choose(sim, probe, street, haze, tall, aspect, Math.max(4, Math.min(ROUND, Math.ceil((ROUND * dt) / 0.12))));
    const seen = probe.ray(sim, this.was.x, this.was.y, this.was.z, this.T.x, this.T.y, this.T.z), gap = (1 - seen) * this.was.distanceTo(this.T); this.blind = gap > 5.5 ? this.blind + dt : Math.max(0, this.blind - 3 * dt);
    if (this.blind > 0.45 && this.score < 8 && this.calm > CALM && !this.far) { this.i = 0; this.choose(sim, probe, street, haze, tall, aspect, ROUND); this.place(this.wantAz, this.wantEl, this.wantR, this.a); if (probe.ray(sim, this.a.x, this.a.y, this.a.z, this.T.x, this.T.y, this.T.z) > seen + 0.05 && this.a.distanceTo(this.was) > 5) this.jump(); this.blind = 0; }
    if (this.far) { this.far.t += dt; if (this.far.t > this.far.dur) { this.far = null; this.rested = 0; this.cut = true; this.calm = 0; } }
  }
  private jump(): void { this.az.jump(this.wantAz); this.el.jump(this.wantEl); this.r.jump(this.wantR); this.reach = this.wantR; this.hub.jump(this.T, this.V); this.aim.jump(this.T, this.V); this.pullY.jump(0); this.pullP.jump(0); this.dodge.jump(this.a.set(0, 0, 0)); this.cut = true; this.calm = 0; this.blind = 0; this.side = Math.sign(this.wantAz) || this.side; }

  /** Rate the next n places. When all have been looked at, the best becomes the goal, unless the one we have is nearly as good. */
  private choose(sim: SimView, probe: Probe, street: Street, haze: Haze, tall: number, aspect: number, n: number): void {
    if (this.i === 0) { this.best = this.rate(sim, probe, street, haze, tall, aspect, this.wantAz, this.wantEl, true) - 0.22; this.bAz = this.wantAz; this.bEl = this.wantEl; this.bR = this.got; if (this.calm > 8) this.best = 9; }
    while (n-- > 0) {
      const az = AZ[this.i % AZ.length], el = EL[Math.floor(this.i / AZ.length)], c = this.rate(sim, probe, street, haze, tall, aspect, az, el, false); if (c < this.best) { this.best = c; this.bAz = az; this.bEl = el; this.bR = this.got; }
      if (++this.i >= ROUND) { this.i = 0; this.score = this.best; if (this.best < 8) { this.wantAz = this.bAz; this.wantEl = this.bEl; this.wantR = this.bR; if (Math.abs(this.wantAz) > 0.1) this.side = Math.sign(this.wantAz); } else { this.wantAz = this.side * rad(20); this.wantEl = 0.9; this.wantR = NEAR; } break; }
    }
  }
  private got = 20;
  /** What is wrong with standing there: 0 = ideal, 9 = impossible. Leaves the usable distance in `got`. */
  private rate(sim: SimView, probe: Probe, street: Street, haze: Haze, tall: number, aspect: number, az: number, el: number, mine: boolean): number {
    const T = this.T, V = this.V, fast = V.length(), first = this.since < 2.2, high = T.y - probe.ground(T.x, T.z), a = this.heading + az, ca = Math.cos(el), dx = Math.sin(a) * ca, dy = Math.sin(el), dz = Math.cos(a) * ca, P = this.a, want = this.wantRadius; void tall;
    if (el < 0 && high < 9) return 9;
    // Side-on while everything hangs in the air, behind the wreck when it runs, three-quarter when it slows down.
    const azP = first ? rad(54) : lerp(rad(33), rad(9), smooth(fast, 14, 60)), elP = first ? 0.15 : high > 22 && sim.rocket.vel[1] > 4 ? -0.1 : lerp(0.2, 0.26, smooth(fast, 10, 60)); let cost = Math.abs(Math.abs(az) - azP) * 1.05 + Math.abs(el - elP) * (el < elP ? 1.4 : 1.25) + (az !== 0 && Math.sign(az) !== this.side && !first ? 0.35 : 0) + (mine ? 0 : (Math.abs(wrap(az - this.az.x)) + Math.abs(el - this.el.x)) * (first ? 0.05 : 0.22)); if (cost > this.best) return 9;
    const lx = T.x + V.x * 0.18, ly = T.y + clamp(V.y * 0.18, -6, 3), lz = T.z + V.z * 0.18; let got = 0;
    for (const k of [1, 0.74, 0.52]) {
      const d = Math.max(NEAR * 0.75, want * k); P.set(lx + dx * d, ly + dy * d, lz + dz * d); P.y = Math.max(P.y, probe.ground(P.x, P.z) + FLOOR); const c = cost + (1 - k) * 1.5; if (c > this.best) return 9;
      if (probe.roof(sim, P.x, P.y, P.z, 1.4) > -Infinity || street.top(P.x, P.y, P.z, 0.8) > -Infinity) continue;
      const gap = (1 - probe.ray(sim, P.x, P.y, P.z, lx, ly + 0.8, lz)) * d; if (gap > (first ? 14 : 20)) continue; cost = c + (gap > 4 ? 0.35 + gap * 0.09 : 0); got = d; break;
    }
    if (!got) return 9; this.got = got; if (cost > this.best) return 9;
    cost += Math.min(1.6, haze.along(P, this.b.set(lx, ly, lz))) * (first ? 0.25 : 0.85) + street.between(P, this.b) * 0.8; if (cost > this.best) return 9; const half = Math.tan(rad(29)) * aspect; cost += street.corner(P, this.b, half) * 0.35;
    // Depth behind the wreck: a street or the sky, not a wall three metres away.
    const bx = -Math.sin(a), bz = -Math.cos(a); cost += (1 - probe.ray(sim, lx + bx * 4, Math.max(ly, 3) + 2, lz + bz * 4, lx + bx * 95, Math.max(ly, 3) + 9, lz + bz * 95)) * (first ? 0.9 : 0.45); if (cost > this.best) return 9;
    const q = this.hot; if (q) { const A = Math.atan2(T.x - P.x, T.z - P.z), B = Math.atan2(q.at.x - P.x, q.at.z - P.z); cost += (smooth(Math.abs(wrap(A - B)), rad(16), rad(62)) - 0.5) * 0.9 * Math.min(1, this.hotW); }
    return cost + this.danger(sim, probe, P);
  }
  /** Is something large coming down on this spot? */
  private danger(sim: SimView, probe: Probe, p: THREE.Vector3): number {
    let bad = 0; for (const c of sim.clusters) if (!c.done && c.cells.length > 8) { const R = (probe as PlaceProbe).bounds ? (probe as PlaceProbe).bounds(c).r : 20; for (const t of [0.4, 1.1]) { const x = c.pos[0] + c.vel[0] * t - p.x, y = Math.max(0, c.pos[1] + c.vel[1] * t - p.y), z = c.pos[2] + c.vel[2] * t - p.z; if (Math.hypot(x, y * 0.6, z) < R * 0.75 + 7) bad = Math.max(bad, 2.4 - t); } }
    return bad;
  }

  // ── Moving ──
  /** How far the boom can reach before something solid is between the wreck and the lens. A wreck INSIDE a building is another matter: then the lens waits outside, where it went in. */
  private boomLength(sim: SimView, probe: Probe, E: THREE.Vector3): number {
    const H = this.T, l = Math.max(1, E.distanceTo(H)), t = probe.ray(sim, H.x, H.y + 0.6, H.z, E.x, E.y, E.z) * l; if (t >= l - 0.01) return this.r.x; if (t > 6.5) return Math.max(NEAR * 0.6, t - 1.1);
    return this.r.x;
  }
  /** Whatever comes at the lens: lean out of its way, over cars, beside everything else. The nearer it passes, the better the picture, so not a metre more than needed. */
  private sidestep(sim: SimView, dt: number, rate: number, street: Street, E: THREE.Vector3): void {
    const D = this.b.set(0, 0, 0), ev = this.c.copy(this.hub.v); for (const b of sim.bodies) {
      if (b.hidden || b.asleep || b.kind === 'rocket') continue; const x = b.pos[0] - E.x, y = b.pos[1] - E.y, z = b.pos[2] - E.z, d2 = x * x + y * y + z * z; if (d2 > 1600) continue; const u = b.vel[0] * rate - ev.x, v = b.vel[1] * rate - ev.y, w = b.vel[2] * rate - ev.z, s2 = u * u + v * v + w * w, need = Math.max(b.hx, b.hy) + b.hz * 0.45 + 1.2; if (s2 < 9 && d2 > need * need) continue;
      const t = clamp(-(x * u + y * v + z * w) / Math.max(s2, 1e-3), 0, 0.5), mx = x + u * t, my = y + v * t, mz = z + w * t, m = Math.hypot(mx, my, mz); if (m > need) continue; const k = ((need - m) * (1 - t)) / Math.max(m, 0.3); D.x -= mx * k; D.z -= mz * k; D.y += b.pos[1] < E.y + 0.5 ? (need - m) * (1 - t) : -my * k * 0.3;
    }
    street.push(E, 0.75, D); if (D.length() > 6) D.setLength(6); this.dodge.to(D, 11, dt);
  }
  /** Last word: not under the ground, not in a wall. Out of a wall means towards the wreck, for that way is air. */
  private settle(sim: SimView, probe: Probe, E: THREE.Vector3, dt: number): void {
    E.y = Math.max(E.y, probe.ground(E.x, E.z) + FLOOR); if (probe.roof(sim, E.x, E.y, E.z, 0.55) === -Infinity) return; this.hurry = 0.5; const T = this.T;
    for (let k = 1; k <= 8; k++) { this.d.lerpVectors(E, T, k / 10); this.d.y = Math.max(this.d.y, probe.ground(this.d.x, this.d.z) + FLOOR); if (probe.roof(sim, this.d.x, this.d.y, this.d.z, 0.7) === -Infinity) { E.copy(this.d); this.reach = Math.min(this.reach, Math.max(NEAR * 0.5, E.distanceTo(T))); return; } }
    if (probe.roof(sim, this.was.x, this.was.y, this.was.z, 0.5) === -Infinity) { E.copy(this.was); return; } // the wreck itself is buried: stay where there was air
    if (this.calm > CALM && this.score < 8) { this.jump(); this.place(this.az.x, this.el.x, this.r.x, E); E.y = Math.max(E.y, probe.ground(E.x, E.z) + FLOOR); } else { const top = probe.roof(sim, E.x, E.y, E.z, 0.55); if (top < E.y + 14) E.y = damp(E.y, top + 1, 20, dt); }
  }
  /** Turn towards the wreck, a little ahead of it, and share the frame with whatever is about to happen: the wreck never leaves the middle half of the picture. */
  private frame(dt: number, aspect: number, r: Rig): void {
    const A = this.a.copy(this.aim.p), ahead = Math.min(8, this.V.length() * 0.14); if (ahead > 0.3) A.addScaledVector(this.b.copy(this.V).normalize(), ahead); A.y += this.range * 0.045;
    const d = A.sub(r.p), yaw = Math.atan2(-d.x, -d.z), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)), half = Math.atan(Math.tan(rad(r.fov / 2)) * aspect); let y = 0, p = 0; const q = this.hot;
    if (q && !this.far) { const e = this.b.copy(q.at).sub(r.p), a = wrap(Math.atan2(-e.x, -e.z) - yaw), b = Math.atan2(e.y + Math.min(q.size * 0.3, 14), Math.hypot(e.x, e.z)) - pitch, w = Math.min(1, this.hotW * 1.3) * (1 - smooth(Math.abs(a), half * 1.7, half * 2.6)); y = clamp(a * 0.5, -half * 0.5, half * 0.5) * w; p = clamp(b * 0.5, -rad(4), rad(r.fov * 0.24)) * w; }
    this.pullY.to(y, 3.4, dt); this.pullP.to(p, 3.4, dt); headTo(r, yaw + this.pullY.x, clamp(pitch + this.pullP.x, rad(-75), rad(75)), 0);
  }

  // ── From far away, two seconds at most ──
  /** A tower comes down, or a chain goes up: look for a place 140 to 180 m back along the same line of sight, so that away stays away. */
  stepBack(sim: SimView, at: THREE.Vector3, size: number, probe: Probe, haze: Haze, aspect: number): boolean {
    if (this.far || this.since < 2.6 || this.rested < 4.5 || this.calm < CALM || this.fars >= 3 || sim.world !== 'city') return false; const T = this.T, p = this.a, top = this.b.copy(at), c = this.c; let best = 1.6; const out = { p: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, t: 0, dur: 1.75 }; top.y = Math.max(at.y, size * 0.6);
    for (const D of [150, 170, 132]) for (let k = 0; k < AZ.length; k++) for (const h of [7, 15, 28, 48]) {
      const az = AZ[k], base = Math.abs(wrap(az - this.az.x)) * 0.5 + h * 0.012 + Math.abs(D - 150) * 0.006; if (base > best) continue; const a = this.heading + az; p.set(T.x + Math.sin(a) * D, 0, T.z + Math.cos(a) * D); p.y = probe.ground(p.x, p.z) + h; if (probe.roof(sim, p.x, p.y, p.z, 3) > -Infinity) continue;
      const dt = p.distanceTo(top), seeTop = (1 - probe.ray(sim, p.x, p.y, p.z, top.x, top.y, top.z)) * dt; if (seeTop > size * 0.8 + 12) continue; const A = Math.atan2(T.x - p.x, T.z - p.z), B = Math.atan2(top.x - p.x, top.z - p.z), apart = Math.abs(wrap(A - B)); if (apart > rad(46)) continue;
      const seeWreck = (1 - probe.ray(sim, p.x, p.y, p.z, T.x, T.y + 2, T.z)) * D, s = base + (seeWreck > 14 ? 0.8 : 0) + Math.min(1, haze.along(p, top)) * 0.8 + apart * 0.6; if (s >= best) continue; best = s;
      out.p.copy(p); c.copy(top).setY((top.y + size * 0.35) * 0.5).lerp(T, 0.42); out.look.copy(c); const l = c.sub(p).length(), up = Math.atan2(top.y + size * 0.6 - p.y, dt) - Math.asin(clamp((out.look.y - p.y) / l, -1, 1)); out.fov = clamp((Math.max(up, apart / aspect, rad(17)) * 2.15 * 180) / Math.PI, 38, 62);
    }
    if (best >= 1.6) return false; this.far = out; this.fars++; this.cut = true; this.calm = 0; return true;
  }
  private distant(dt: number, r: Rig): void { const F = this.far!; F.p.addScaledVector(this.a.copy(F.look).sub(F.p).normalize(), 7 * dt); r.p.copy(F.p); const d = this.a.copy(F.look).sub(F.p); headTo(r, Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)), 0); r.fov = F.fov; }
  get wide(): boolean { return this.far !== null; }
  /** How much something at a distance shakes this lens: everything, close up; nearly nothing through a long one. */
  get calmness(): number { return this.far ? 0.35 : 1; }
  static readonly WHEEL = STACK.RADIUS;
}
