/**
 * The crash. One camera that stays with the wreck the whole time, at the height of the action, a few car lengths away: what flies past the lens is the show. It lives in polar coordinates about the wreck
 * (az = 0 is behind it, seen along the heading at first contact), because "up" on the stick pushes along that heading and must always mean "away from me": az never leaves CONE.
 * Ten times a second it asks which place around the wreck would be best now (air around the lens, a clear view, no smoke, depth behind the wreck, whatever is about to happen in the picture), and glides
 * there on critically damped springs. It cuts at first contact, to the side of the ship; after that only when it has to: a wall closes in, or something so large falls that two seconds from far away are worth
 * more than the wreck. The one place that is always free is the wreck's own trail: it has just ploughed through there.
 */
import * as THREE from 'three';
import { SHIP } from '../../config.ts';
import type { BodyState, SimView, Vec3 } from '../../types.ts';
import { LIGHT } from '../light/index.ts';
import type { Haze } from './haze.ts';
import { clamp, damp, headTo, lerp, newRig, rad, type Rig, smooth, Spring, Spring3, type Subject, wrap } from './math.ts';
import { PlaceProbe, type Probe, walled } from './probe.ts';
import type { Street } from './street.ts';
import { foresee, overRubble, rubbleAt, rubbleTop } from '../rubble.ts';

/** Furthest the camera strays from straight behind. At 62 degrees "away" is still clearly more away than sideways. */
export const CONE = rad(62);
const AZ = [0, 12, -12, 25, -25, 38, -38, 50, -50, 61, -61].map(rad), EL = [0.1, 0.19, 0.32, 0.5, -0.22, 0.8], TRAILS = 3, ROUND = AZ.length * EL.length + TRAILS;
/** The same for the picture of the hit. */
const FRONT = [52, -52, 42, -42, 61, -61, 30, -30, 16, -16, 4, -4].map(rad);
/** Every place from which the hit could be seen: what is wrong with it before anybody has looked at the town, metres, height, side. The best first: then most of the others need no looking at all, in the one frame that has the most to do anyway. */
const STANDS = [27, 32, 23, 40, 52].flatMap((d) => [0.16, 0.32, 0.03, 0.52, -0.12].flatMap((el) => FRONT.map((az) => [Math.abs(Math.abs(az) - rad(52)) * 0.8 + Math.abs(el - 0.18) * 0.7 + Math.abs(d - 27) * 0.016, d, el, az] as const))).sort((a, b) => a[0] - b[0]);
/** Metres: nearest, furthest, and how low the lens may go. */
const NEAR = 10, FAR = 34, FLOOR = 1.35;
/** Over a mound a good bit higher: from a metre above it, broken floor fills half of the picture. */
const over = (x: number, z: number): number => Math.min(1.6, rubbleAt(x, z) * 0.6);
/** Seconds of the audience between two cuts, at least. */
const CALM = 0.8;
/** Seconds after first contact in which the camera keeps the place it has chosen. */
const HOLD = 1.3;
/** Points of the wreck's path that are remembered, metres between them. */
const TRAIL = 40, STEP = 1.6;
/** Something the picture should have in it besides the wreck. */
export interface Interest { at: THREE.Vector3; w: number; /** Clock of this camera. */ until: number; size: number; cluster: number; body: number }
/** What the camera needs to know about its surroundings, and the shape of the picture. */
export interface Scene { sim: SimView; probe: Probe; street: Street; haze: Haze; aspect: number }

export class Crash {
  readonly rig = newRig(); /** A jump happened in this frame. */ cut = false; private leap = false; /** Reason of the last one, for the harness. */ why = ''; /** What the picture is about: focus for smoke, shadows, sound. */ readonly at = new THREE.Vector3();
  heading = 0; since = 0; /** Metres to the wreck, metres of wreck. */ range = 30; size: number = SHIP.LENGTH; /** Seconds since the last cut. */ calm = 9;
  private clock = 0; private side = 1; private az = new Spring(); private el = new Spring(0.3); private r = new Spring(30); private wantAz = 0; private wantEl = 0.2; private wantR = 24; private radius = 24; private score = 9;
  private lag = new THREE.Vector3(); private hub = new Spring3(); private aim = new Spring3(); private dodge = new Spring3(); /** The stick, softly: x = right, y = away. */ private sway = new Spring3(); private pullY = new Spring(); private pullP = new Spring(); private fov = new Spring(58); private kick = 0; private hush = 0; private dead = 0;
  private i = 0; private best = 9; private bAz = 0; private bEl = 0; private bR = 0; private got = 20; private blind = 0; private stuck = 0; private far: { p: THREE.Vector3; look: THREE.Vector3; fov: number; t: number; dur: number; /** Metres per second towards what it looks at. */ v: number } | null = null; private rested = 9; private fars = 0; /** Seconds since the player last pushed. */ private hands = 9; /** Which way the piece that is steered points, without its tumbling: short while it spins, a whole metre when it lies still. */ private axis = new THREE.Vector3(); private move = false; private idle = 0; /** Where it hit, while the lens still stands where the picture of the hit was taken. */ private spot = new THREE.Vector3(); private posed = false; /** Its velocity without the jolts. */ private lead = new THREE.Vector3(); /** Metres of wall between the lens and the wreck. */ private gap = 0; private wheel: BodyState | null = null; /** The player fired in this frame. */ private fire = false;
  private readonly interests: Interest[] = Array.from({ length: 6 }, () => ({ at: new THREE.Vector3(), w: 0, until: -1, size: 0, cluster: -1, body: -1 })); private hot: Interest | null = null; private hotW = 0; private stage = new THREE.Vector3();
  private trail = new Float64Array(TRAIL * 3); private trailN = 0;
  private T = new THREE.Vector3(); private V = new THREE.Vector3(); private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3(); private d = new THREE.Vector3(); private eye = new THREE.Vector3(); private was = new THREE.Vector3();

  /** First contact. `from` = where the camera is now, behind the ship. If there is a good place beside it, the picture jumps there in the very frame of the hit. */
  begin(S: Scene, s: Subject, vel: Vec3, from: Rig, hit: readonly number[] = s.p.toArray()): void {
    const h = Math.hypot(vel[0], vel[2]), l = Math.hypot(vel[0], vel[1], vel[2]) || 1; this.heading = h > 5 ? Math.atan2(-vel[0], -vel[2]) : s.yaw; this.vain = this.since = this.dead = this.kick = this.hush = this.rested = this.fars = this.i = this.clock = this.blind = this.stuck = this.gap = this.idle = 0; this.hands = 9; this.axis.set(0, 0, 0); this.lag.set(0, 0, 0); this.best = 9; this.far = null; this.size = SHIP.LENGTH; this.hot = null; for (const q of this.interests) q.until = -1; for (const q of this.spots) q.v = 0;
    this.T.fromArray(hit); if (this.T.distanceTo(s.p) > 60) this.T.copy(s.p); this.T.y += 1; /* the hole, not the wreck: with two steps between two pictures that one is 15 m inside the house already */ this.V.set(0, 0, 0); this.lead.set(0, 0, 0); this.hub.jump(this.T); this.aim.jump(this.T); this.dodge.jump(this.a.set(0, 0, 0)); this.sway.jump(this.a); this.pullY.jump(0); this.pullP.jump(0); this.stage.copy(s.p); this.fov.jump(68); this.was.copy(from.p); this.trailN = 0; for (let k = 0; k < TRAIL; k++) this.mark(s.p.x - (vel[0] / l) * STEP * (TRAIL - k), s.p.y - (vel[1] / l) * STEP * (TRAIL - k), s.p.z - (vel[2] / l) * STEP * (TRAIL - k));
    this.polar(from.p); this.radius = this.length(S.aspect, 58); this.wantR = Math.min(this.r.x, 40); this.wantAz = this.az.x; this.wantEl = this.el.x; this.calm = 9; S.street.survey(S.sim.layout, S.sim, s.p.x, s.p.z, 60); this.score = 1; this.spot.copy(this.T); this.posed = this.impact(S, vel); if (this.posed) { this.jump('contact'); this.leap = true; }
  }
  /**
   * The frame of the hit, the one picture everybody will remember: from across the street, nothing but air between the lens and the hole, no wall close to the lens, and most of the picture street and sky, so that
   * one sees where the wreck will fall. No such place: then the seat behind the ship, which has just flown through there, stays.
   */
  private impact(S: Scene, vel: Vec3): boolean {
    const l = Math.hypot(vel[0], vel[1], vel[2]) || 1, u = this.d.set(vel[0] / l, vel[1] / l, vel[2] / l), A = this.ahead; let best = 2.6; const take = (k: number): void => { const c = this.judge(S, k, this.T, this.heading, u, best); if (c < best) { best = c; this.wantAz = STANDS[k][3]; this.wantEl = this.stand; this.wantR = STANDS[k][1]; } };
    if (A.at.distanceTo(this.T) < 14 && A.k > 40) for (const q of A.top) take(q.k); A.k = 0; A.top.length = 0; A.at.set(0, -1e6, 0); // looked for on the way down: only to be judged again, the hit was a few metres beside where it was expected
    if (best >= 2.6) for (let k = 0; k < STANDS.length && STANDS[k][0] < best; k++) take(k);
    this.i = 0; if (best < 2.6) this.score = 1; return best < 2.6;
  }
  /** What is wrong with watching a hit at T, flown in along u, from stand k; 9 = impossible, and once it is worse than `most` nobody asks any further. The angle above the hole, which the ground may have lifted, stays in `stand`. */
  private judge(S: Scene, k: number, T: THREE.Vector3, heading: number, u: THREE.Vector3, most: number): number {
    const { sim, probe, street, aspect } = S, P = this.a, H = this.b, sun = LIGHT.uSunDir.value, [flaw, d, el, az] = STANDS[k], a = heading + az, r = Math.cos(el) * d; let c = flaw; if (c >= most) return 9; H.set(T.x + u.x * 5, T.y + u.y * 5, T.z + u.z * 5);
    const gap = (x: number, y: number, z: number) => (1 - probe.ray(sim, P.x, P.y, P.z, x, y, z)) * Math.hypot(x - P.x, y - P.y, z - P.z), seen = (k: number) => gap(T.x - u.x * k, T.y - u.y * k, T.z - u.z * k) < 2.5;
    P.set(T.x + Math.sin(a) * r, T.y + Math.sin(el) * d, T.z + Math.cos(a) * r); const g = probe.ground(P.x, P.z) + 1.6; if (P.y < g) { c += (g - P.y) * 0.02; P.y = g; } this.stand = Math.asin(clamp((P.y - T.y) / d, -1, 1));
    if (probe.roof(sim, P.x, P.y, P.z, 4) > -Infinity || street.top(P.x, P.y, P.z, 1.2) > -Infinity || !seen(8) || !seen(3)) return 9;
    if (probe.roof(sim, P.x, P.y, P.z, 8) > -Infinity) c += 0.5; c += clamp(gap(H.x, H.y, H.z) - 7, 0, 6) * 0.35; if (c >= most) return 9; // the hole is on our side of the house, not behind the edge of its roof
    c += street.between(P, T) * 0.7 + street.corner(P, T, Math.tan(rad(29)) * aspect) * 0.35 + (Math.sin(a) * sun.x + Math.cos(a) * sun.z) * -0.2 + (gap(T.x + Math.sin(heading) * 9, 1.5, T.z + Math.cos(heading) * 9) < 2.5 ? 0 : 0.3); if (c >= most) return 9;
    c += Math.max(0, walled(sim, probe, P, T, 58, aspect, 25, false, (most - c) / 5 + 0.07) - 0.07) * 5; if (c >= most) return 9; return c + Math.max(0, walled(sim, probe, P, T, 58, aspect, d + 40, true, (most - c) / 2.5 + 0.27) - 0.27) * 2.5;
  }
  private stand = 0; private vain = 0;
  /** What is known of the hit before it happens: where, how many of the stands have been looked at, the best few of them. */
  private readonly ahead = { at: new THREE.Vector3(0, -1e6, 0), k: 0, top: [] as { k: number; c: number }[], u: new THREE.Vector3() };
  /** A few tenths of a second before the hit one knows where it will be. The place to see it from is looked for now, a little in every picture: the frame of the hit has enough to do. */
  expect(S: Scene, at: THREE.Vector3, along: THREE.Vector3): void {
    const A = this.ahead; if (A.at.distanceTo(at) > 11 || A.u.dot(along) < 0.985) { A.at.copy(at); A.u.copy(along); A.k = 0; A.top.length = 0; S.street.survey(S.sim.layout, S.sim, at.x, at.z, 60); }
    const h = Math.hypot(along.x, along.z), heading = h > 0.02 ? Math.atan2(-along.x, -along.z) : this.heading, t = performance.now(); while (A.k < STANDS.length && performance.now() - t < 0.9) { const k = A.k++, worst = A.top.length < 5 ? 2.6 : A.top[4].c, c = this.judge(S, k, A.at, heading, A.u, worst); if (c < worst) { A.top.push({ k, c }); A.top.sort((x, y) => x.c - y.c); if (A.top.length > 5) A.top.length = 5; } }
  }
  /** The camera starts in the middle of a crash (films, a scene that is already over): stand in the best place at once. */
  enter(S: Scene, s: Subject, heading: number): void { this.begin(S, s, [-Math.sin(heading) * 10, 0, -Math.cos(heading) * 10], this.rig); this.posed = false; this.V.copy(s.v); this.lead.copy(s.v); this.since = 9; this.size = 9; this.radius = this.length(S.aspect, 58); this.i = 0; this.calm = 9; this.choose(S, ROUND); this.jump('enter'); this.leap = true; }

  /** Something is about to happen, or happening, there: try to have it in the picture for so many seconds. */
  notice(x: number, y: number, z: number, w: number, seconds: number, size: number, cluster = -1, body = -1): void {
    let k = this.interests[0]; for (const q of this.interests) { if (q.until > this.clock && ((cluster >= 0 && q.cluster === cluster) || (body >= 0 && q.body === body) || (cluster < 0 && body < 0 && q.cluster < 0 && q.body < 0 && Math.hypot(q.at.x - x, q.at.z - z) < 14))) { k = q; break; } if ((q.until > this.clock ? q.w : 0) < (k.until > this.clock ? k.w : 0)) k = q; }
    if (k.until > this.clock && k.w > w && k.cluster !== cluster) return; k.at.set(x, y, z); k.w = w; k.until = this.clock + seconds; k.size = size; k.cluster = cluster; k.body = body;
  }
  /** Money is lost there. Once the wreck lies on the bottom of the harbour, the dearest spot of the last second or two is what the camera goes to. */
  loss(p: Vec3, add: number): void {
    let k = this.spots[0]; for (const q of this.spots) { if (q.v > 0 && Math.hypot(q.at.x - p[0], q.at.z - p[2]) < 42) { k = q; break; } if (q.v < k.v) k = q; } const w = Math.sqrt(add); if (!(k.v > 0) || Math.hypot(k.at.x - p[0], k.at.z - p[2]) >= 42) { k.at.set(p[0], p[1], p[2]); k.v = w; return; } k.v += w; k.at.lerp(this.c.set(p[0], p[1], p[2]), w / k.v);
  }
  private readonly spots = Array.from({ length: 8 }, () => ({ at: new THREE.Vector3(), /** Root of the money, fading. */ v: 0 }));
  /** The player fired: whatever we were looking at, look at that. */
  boom(): void { this.kick = 1; this.fire = true; if (this.far && this.far.t > CALM) this.far.t = 99; this.rested = 0; }

  update(S: Scene, s: Subject, dt: number, steer: number | undefined, push?: { x: number; y: number }): Rig {
    const { sim, probe, aspect } = S, r = this.rig, R = sim.rocket, T = this.T, V = this.V, E = this.eye; this.cut = this.leap; this.leap = false; this.clock += dt; this.since += dt; this.calm += dt; this.rested += dt; this.hands = push && Math.hypot(push.x, push.y) > 0.2 ? 0 : this.hands + dt; if (steer !== undefined && Math.abs(wrap(steer - this.heading)) > 1e-4) { const d = wrap(this.heading - steer); this.heading = steer; this.az.x = wrap(this.az.x + d); this.wantAz = clamp(wrap(this.wantAz + d), -CONE, CONE); }
    const slow = this.since < 2.4 ? 0 : clamp((0.62 - s.rate) / 0.3, 0, 1); this.hush = damp(this.hush, slow, slow > this.hush ? 9 : 5, dt); this.kick = damp(this.kick, 0, 1.7, dt); this.dead = R.live ? 0 : this.dead + dt;
    this.sway.to(this.a.set(push && R.live ? push.x : 0, push && R.live ? push.y : 0, 0), 6, dt); this.follow(sim, s, dt); const fast = V.length();
    // Framing: so many car lengths that the wreck takes a good quarter of the width.
    { const base = 58 - 7 * this.hush + 11 * this.kick, D = this.was.distanceTo(T), need = (2 * Math.atan(this.size / ((aspect < 1 ? 0.56 : 0.42) * D * clamp(aspect, 0.8, 1.78))) * 180) / Math.PI, long = this.since > 0.1 && this.size < 40 && this.gap < 4 ? clamp(need, 32, base) : base; this.fov.to(long, this.kick > 0.6 ? 10 : this.since < 0.1 ? 10 : 4, dt); } // it went through a house and the lens cannot follow for a moment: then the lens goes long, so that one never loses sight of oneself
    { const w = this.dead > 0.6 && !sim.docked ? 17 /* a corner of the town, not a dot in the water */ : this.wreckSize(sim); this.size = damp(this.size, w, w < this.size ? (this.since < 2 ? 2.6 : 1.1) : 2.2, dt); } this.radius = Math.min(this.size > 40 ? 110 : FAR, this.length(aspect, 58 - 7 * this.hush) + Math.min(4, fast * 0.03) + 5 * this.kick);
    this.think(S, dt);
    // The hub follows the wreck without lag at steady speed; when it is stopped dead, the camera swings a little too far, as something with weight would. Thrown into the sky, the wreck climbs out of the middle and the lens looks up at it.
    const up = T.y > this.hub.p.y + 2 && R.live; this.a.copy(V); if (up) this.a.y *= 0.5; if (this.since < HOLD && this.gap > 4 && !this.cut) { this.hub.v.multiplyScalar(Math.exp(-9 * dt)); this.hub.p.addScaledVector(this.hub.v, dt); this.aim.to(this.hub.p, 5, dt); } /* it is inside the house: keep the hole in the picture, it will come out again */ else { const go = this.posed ? smooth(this.since, 0.14, 0.95) : 1; /* the place was chosen for a free view of the hole: stand there while the wreck goes in, then go after it */ this.hub.to(go < 1 ? this.d.copy(this.spot).lerp(T, go) : T, 7.5, dt, this.a.multiplyScalar(go), up ? 3 : 6); const eye = this.posed ? smooth(this.since, 0, 0.7) : 1; if (eye < 1) this.aim.to(this.d.copy(this.spot).lerp(T, eye), 6, dt); else this.aim.to(T, 12, dt, V); }
    const w = this.blind > 0.1 ? 6 : 2.8; this.az.to(this.wantAz, w, dt); this.az.x = clamp(this.az.x, -CONE - 0.1, CONE + 0.1); this.el.to(this.wantEl, w, dt); this.r.to(this.wantR, w * 0.85, dt);
    this.place(this.az.x, this.el.x, this.r.x, E); this.lean(S, dt, s.rate, E); E.add(this.dodge.p); this.settle(S, E, dt); r.p.copy(E); this.was.copy(E); this.range = E.distanceTo(T);
    this.frame(dt, aspect, r); r.fov = this.fov.x; this.at.copy(T); if (this.far) this.distant(dt, r); return r;
  }

  /** Metres at which the wreck fills its share of the width. */
  private length(aspect: number, fov: number): number { const share = aspect < 1 ? 0.5 : 0.36; /* a phone held upright shows half as much street to the left and right: closer, or everything is small and half of the time a corner is in the way */ return clamp(this.size / (share * 2 * Math.tan(rad(fov / 2)) * clamp(aspect, 0.8, 1.78)), NEAR + 3, this.size > 40 ? 105 : FAR); }
  /**
   * Metres of wreck across the picture. The whole ship at first, then the piece that is steered, its nose, by the width it shows from here: seen from behind it is three metres across and the camera comes closer.
   * And eighty metres of ring rolling down the avenue beat anything the ship could be doing.
   */
  private wreckSize(sim: SimView): number {
    this.wheel = null; if (sim.docked) for (const b of sim.bodies) if (b.kind === 'ring' && !b.asleep && !b.hidden && b.vel[0] ** 2 + b.vel[2] ** 2 > 30) { this.wheel = b; return b.hx * 2; }
    const R = sim.rocket.pos; let d = 1e9, w: BodyState | null = null; for (const b of sim.bodies) if (b.kind === 'rocket') { const q = Math.abs(b.pos[0] - R[0]) + Math.abs(b.pos[1] - R[1]) + Math.abs(b.pos[2] - R[2]); if (q < d) { d = q; w = b; } }
    if (this.since < 0.3 || !w) return SHIP.LENGTH; const q = w.quat, fx = 2 * (q[0] * q[2] + q[1] * q[3]), fy = 2 * (q[1] * q[2] - q[0] * q[3]), fz = 1 - 2 * (q[0] * q[0] + q[1] * q[1]), e = this.c.copy(this.T).sub(this.was).normalize(), along = fx * e.x + fy * e.y + fz * e.z, X = this.axis, turn = X.x * fx + X.y * fy + X.z * fz < 0 ? -1 : 1; X.lerp(this.c.set(fx * turn, fy * turn, fz * turn), 0.05); return Math.max(6, 2 * w.hz * Math.sqrt(Math.max(0, 1 - along * along)) + 2 * w.hx);
  }
  private mark(x: number, y: number, z: number): void { const k = (this.trailN++ % TRAIL) * 3; this.trail[k] = x; this.trail[k + 1] = y; this.trail[k + 2] = z; }

  /** Where the subject is and how fast it moves, in metres per second of the audience; and what matters most right now besides it. */
  private follow(sim: SimView, s: Subject, dt: number): void {
    const T = this.T, V = this.V; T.copy(s.p); V.copy(s.v).multiplyScalar(s.rate); if (V.length() > 260) V.setLength(260); if (this.wheel) { const b = this.wheel; T.fromArray(b.pos); T.y = Math.max(16, T.y * 0.8); V.fromArray(b.vel).multiplyScalar(s.rate); }
    { const k = ((this.trailN - 1) % TRAIL) * 3, M = this.trail, l = Math.hypot(T.x - M[k], T.y - M[k + 1], T.z - M[k + 2]); if (l > STEP) { const n = Math.min(12, Math.floor(l / STEP)), x = M[k], y = M[k + 1], z = M[k + 2]; for (let i = 1; i <= n; i++) this.mark(lerp(x, T.x, i / n), lerp(y, T.y, i / n), lerp(z, T.z, i / n)); } }
    let hot: Interest | null = null; for (const q of this.interests) if (q.until > this.clock) {
      if (q.cluster >= 0) { let live = false; for (const c of sim.clusters) if (c.id === q.cluster && !c.done) { q.at.fromArray(c.pos); live = true; } if (!live) q.cluster = -1; } if (q.body >= 0) for (const b of sim.bodies) if (b.id === q.body) q.at.fromArray(b.pos);
      const away = q.at.distanceTo(T), v = q.w * (1 - smooth(away, 90, 190)); if (away > 5 && v > (hot ? this.hotW : 0.15)) { hot = q; this.hotW = v; }
    }
    this.hot = hot; const fade = Math.exp(-0.55 * dt); let top = this.spots[0], here = 0; for (const q of this.spots) { q.v *= fade; if (q.v > top.v) top = q; if (Math.hypot(q.at.x - this.stage.x, q.at.z - this.stage.z) < 42) here = Math.max(here, q.v); }
    // The wreck has come to rest for good, or sunk: the crash has not. On to where things still break, however far that is.
    if (this.dead > 0.6 && !this.wheel) {
      const to = top.v > 900 && (top.v > here * 1.7 || this.dead < 0.7) ? top.at : hot && this.hotW > 0.4 ? hot.at : null; if (to) { this.a.copy(to).setY(clamp(to.y, 1.5, 16)); if (this.a.distanceTo(this.stage) > 32) { if (this.calm > 1.8) { this.stage.copy(this.a); this.move = true; } } else this.stage.lerp(this.a, 1 - Math.exp(-1.6 * dt)); } T.copy(this.stage); V.set(0, 0, 0);
    } else this.stage.copy(T);
    T.y += 1.1;
  }

  /** From polar coordinates about the hub to a point. */
  private place(az: number, el: number, r: number, out: THREE.Vector3): THREE.Vector3 { const a = this.heading + az, c = Math.cos(el) * r, H = this.hub.p; return out.set(H.x + Math.sin(a) * c, H.y + Math.sin(el) * r, H.z + Math.cos(a) * c); }
  private polar(p: THREE.Vector3): void { const d = this.a.copy(p).sub(this.hub.p), l = Math.max(1, d.length()); this.r.jump(clamp(l, NEAR, 60)); this.el.jump(Math.asin(clamp(d.y / l, -0.6, 1))); this.az.jump(clamp(wrap(Math.atan2(d.x, d.z) - this.heading), -CONE, CONE)); }

  // ── Choosing ──
  private think(S: Scene, dt: number): void {
    const { sim, probe, street } = S, T = this.T, W = this.was; if (this.i === 0) street.survey(sim.layout, sim, this.hub.p.x, this.hub.p.z, 48); const holds = this.since < HOLD && this.score < 2.6 && this.blind < 0.15; if (holds) { this.wantAz = clamp(this.wantAz + this.side * rad(5) * dt, -CONE, CONE); if (this.gap < 3 && this.since > 0.16) this.wantR = damp(this.wantR, Math.max(NEAR + 3, this.radius), 3.4, dt); } else { this.idle = this.V.lengthSq() < 4 ? this.idle + dt : 0; if (this.idle > 0.8) { if (Math.abs(this.wantAz) > rad(48)) this.side = -Math.sign(this.wantAz); this.wantAz += this.side * rad(6) * dt; } // it lies still: walk around it
      this.choose(S, Math.max(4, Math.min(ROUND, Math.ceil((ROUND * dt) / (this.score < 1 && this.blind === 0 ? 0.24 : 0.12) /* it stands well: no hurry */)))); }
    const l = W.distanceTo(T), gap = (this.gap = (1 - probe.ray(sim, W.x, W.y, W.z, T.x, T.y, T.z)) * l); this.blind = gap > 3 ? this.blind + dt : Math.max(0, this.blind - 4 * dt);
    if (this.far) { this.move = false; if ((this.far.t += dt) > this.far.dur || (this.hands === 0 && this.far.t > 0.45 && this.far.dur < 9)) { /* whoever takes the wheel gets the wreck back at once */ this.far = null; this.rested = this.calm = 0; this.cut = true; this.why = 'back'; } return; }
    if (this.move) { this.move = false; this.hub.jump(T); street.survey(sim.layout, sim, T.x, T.z, 48); this.i = 0; this.wantAz = this.az.x; this.choose(S, ROUND); if (this.score < 8) this.jump('next'); return; }
    // Fired: the loudest moment there is, in slow motion. Whatever hides the wreck now is not going to: the picture changes in the very frame of the flash.
    if (this.fire) { this.fire = false; if (this.calm > 0.35) {
      street.survey(sim.layout, sim, T.x, T.z, 48); this.best = 9; const hid = gap > 2.5 || street.between(W, T, false) > 0.4 || walled(sim, probe, W, T, this.fov.x, S.aspect, 13) > 0.42, now = this.rate(S, this.az.x, this.el.x, 0); this.i = 0; this.choose(S, ROUND);
      if (this.score < 8 && (hid || this.score < now - 1.1)) { const P = this.place(this.wantAz, this.wantEl, this.wantR, this.a); if ((1 - probe.ray(sim, P.x, P.y, P.z, T.x, T.y, T.z)) * P.distanceTo(T) < 2.5 && street.between(P, T, false) < 0.3) { this.jump('boom'); return; } }
    } }
    // Lost sight of it: if there is a better place, go there, on foot when the way is free, else by a cut.
    if (this.blind > (this.since < HOLD ? 0.7 : 0.22) && this.calm > CALM) { this.i = 0; this.choose(S, ROUND); if (this.score > 8) return; const P = this.place(this.wantAz, this.wantEl, this.wantR, this.a), clear = (1 - probe.ray(sim, P.x, P.y, P.z, T.x, T.y, T.z)) * P.distanceTo(T); if (clear < gap - 3 && (P.distanceTo(W) > 12 || probe.ray(sim, W.x, W.y, W.z, P.x, P.y, P.z) < 1)) this.jump('blind'); }
  }
  private jump(why: string): void { this.why = why; this.az.jump(this.wantAz); this.el.jump(this.wantEl); this.r.jump(this.wantR); this.hub.jump(this.T, this.V); this.aim.jump(this.T, this.V); this.pullY.jump(0); this.pullP.jump(0); this.dodge.jump(this.a.set(0, 0, 0)); this.cut = true; this.calm = this.blind = this.stuck = 0; this.side = Math.sign(this.wantAz) || this.side; }

  /** Rate the next n places. When all have been looked at, the best becomes the goal, unless the one we have is nearly as good. */
  private choose(S: Scene, n: number): void { foresee('mound'); this.weigh(S, n); foresee(''); }
  private weigh(S: Scene, n: number): void {
    if (this.i === 0) { this.best = 9; if (this.since > 0.05) { this.best = this.rate(S, this.wantAz, this.wantEl, 0) - 0.22; this.bAz = this.wantAz; this.bEl = this.wantEl; this.bR = this.got; } }
    while (n-- > 0) {
      let az = 0, el = 0, like = 0; const i = this.i - TRAILS; if (i >= 0) { az = AZ[i % AZ.length]; el = EL[Math.floor(i / AZ.length)]; } else { // where the wreck itself has been a moment ago
        const T = this.T, M = this.trail, want = this.radius * (1 - this.i * 0.26); let k = this.trailN - 1; const end = Math.max(0, this.trailN - TRAIL + 1); while (k > end && Math.hypot(M[(k % TRAIL) * 3] - T.x, M[(k % TRAIL) * 3 + 1] - T.y, M[(k % TRAIL) * 3 + 2] - T.z) < want) k--; k = (k % TRAIL) * 3; const x = M[k] - T.x, y = M[k + 1] + 1.6 - T.y, z = M[k + 2] - T.z; az = wrap(Math.atan2(x, z) - this.heading); el = Math.atan2(y, Math.hypot(x, z)); like = -0.2; if (Math.abs(az) > CONE || el < -0.5 || el > 1.1 || Math.hypot(x, z) < 5) az = 9;
      }
      if (az < 9) { const c = this.rate(S, az, el, like); if (c < this.best) { this.best = c; this.bAz = az; this.bEl = el; this.bR = this.got; } }
      if (++this.i >= ROUND) {
        if (this.best >= 8) { const r = this.radius; this.radius = Math.max(25, r); for (const el of [0.8, 1.1]) for (const az of AZ) if (Math.abs(az) < 1) { const c = this.rate(S, az, el, 1.5); if (c < this.best) { this.best = c; this.bAz = az; this.bEl = el; this.bR = this.got; } } this.radius = r; } // nowhere (it has slid in among the houses at the edge of the map): then from above their roofs
        this.i = 0; this.score = this.best; if (this.best < 8) { this.wantAz = this.bAz; this.wantEl = this.bEl; this.wantR = this.bR; if (Math.abs(this.wantAz) > 0.1) this.side = Math.sign(this.wantAz); } break; }
    }
  }
  /** What is wrong with standing there: 0 = ideal, 9 = impossible. Leaves the usable distance in `got`. */
  private rate(S: Scene, az: number, el: number, like: number): number {
    const { sim, probe, street, haze } = S, T = this.T, V = this.V, fast = V.length(), first = this.since < 2.1, high = T.y - probe.ground(T.x, T.z), a = this.heading + az, ca = Math.cos(el), dx = Math.sin(a) * ca, dy = Math.sin(el), dz = Math.cos(a) * ca, P = this.a, want = this.radius; if (el < 0 && high < 9) return 9;
    // Side-on while everything hangs in the air, behind the wreck when it runs, three-quarter when it slows down.
    const azP = this.idle > 0.8 ? clamp(Math.abs(this.wantAz), rad(6), CONE) /* it lies still: any side is right, the one we have reached on our walk round it most of all */ : first ? rad(54) : lerp(rad(33), rad(9), smooth(fast, 14, 60)), elP = first ? 0.15 : high > 22 && sim.rocket.vel[1] > 4 ? -0.05 : lerp(0.15, 0.2, smooth(fast, 10, 60)) + (S.aspect < 1 ? 0.09 : 0); /* upright there is room above and below: from a little higher the streets lie there like a map */ let cost = like + Math.abs(Math.abs(az) - azP) * 1.05 + Math.abs(el - elP) * 1.3 + (az !== 0 && Math.sign(az) !== this.side && !first ? 0.35 : 0) + (Math.abs(wrap(az - this.az.x)) + Math.abs(el - this.el.x)) * (this.since < 0.05 ? 0 : 0.22); if (cost > this.best) return 9;
    const lx = T.x + V.x * 0.16, ly = T.y + clamp(V.y * 0.16, -6, 3), lz = T.z + V.z * 0.16; let got = 0;
    for (const k of [1, 0.74, 0.52]) {
      const d = Math.max(NEAR * 0.8, this.size * 0.8, want * k); P.set(lx + dx * d, ly + dy * d, lz + dz * d); P.y = Math.max(P.y, probe.ground(P.x, P.z) + FLOOR + over(P.x, P.z)); const c = cost + (1 - k) * 1.5; if (c > this.best) return 9;
      if (probe.roof(sim, P.x, P.y, P.z, 1.5) > -Infinity || street.top(P.x, P.y, P.z, 0.8) > -Infinity) continue;
      const gap = (1 - probe.ray(sim, P.x, P.y, P.z, lx, ly + 0.4, lz)) * d; if (gap > 16) continue; cost = c + (gap > 3.5 ? 0.3 + gap * 0.11 : 0) + (overRubble(P.x, P.y, P.z, lx, ly - 0.5, lz) < 1 ? 1.2 : 0) + (P.y > 7 && probe.roof(sim, P.x, P.y - 2.5, P.z, 1.5) > -Infinity ? 0.6 : 0); /* skimming a roof one sees a roof */ got = d; break;
    }
    if (!got) return 9; this.got = got; if (cost > this.best) return 9; const L = this.b.set(lx, ly, lz);
    if (!first && fast > 5) { const t = Math.min(0.7, 16 / fast), x = T.x + V.x * t, z = T.z + V.z * t; cost += 0.55 * smooth((1 - probe.ray(sim, P.x, P.y, P.z, x, ly + 0.4, z)) * Math.hypot(x - P.x, z - P.z), 2, 9); if (cost > this.best) return 9; } // and where it is going to be: round that corner one would lose it
    cost += Math.min(1.6, haze.along(P, L)) * (first ? 0.25 : 0.85) + street.between(P, L) * (S.aspect < 1 ? 1.4 : 0.9); if (cost > this.best) return 9; cost += street.corner(P, L, Math.tan(rad(29)) * S.aspect) * 0.35;
    // Depth behind the wreck: a street or the sky, not a wall three metres away.
    const bx = -Math.sin(a), bz = -Math.cos(a), by = Math.max(ly, 3); cost += (1 - probe.ray(sim, lx + bx * 4, by + 2, lz + bz * 4, lx + bx * 95, by + 9, lz + bz * 95)) * (first ? 0.9 : 0.45); if (cost > this.best) return 9;
    const q = this.hot; if (q) { const A = Math.atan2(T.x - P.x, T.z - P.z), B = Math.atan2(q.at.x - P.x, q.at.z - P.z); cost += (smooth(Math.abs(wrap(A - B)), rad(16), rad(62)) - 0.5) * 0.9 * Math.min(1, this.hotW); }
    // Seen end on it is an egg, from the side it is a rocket. And the roof of a lorry is not what the lower third of the picture is for.
    if (!first) { const X = this.axis, d = this.c.copy(P).sub(L).normalize(), end = X.x * d.x + X.y * d.y + X.z * d.z; cost += end * end * 0.75 * (1 - smooth(fast, 8, 30)); } if (cost > this.best) return 9; for (const k of [4, 9]) { const h = rubbleTop(P.x + bx * k, P.z + bz * k); if (h > 0.8) cost += 0.5 * smooth(4.2 - P.y + h, 0, 3); } /* nor for the slab right before the lens */ cost += Math.max(0, street.cover(P, L, Math.tan(rad(29)) * S.aspect, Math.tan(rad(29))) - 0.05) * 3;
    if (cost > this.best) return 9; { const k = S.aspect < 1 ? 2.4 : 1.7; cost += Math.max(0, walled(sim, probe, P, L, 58, S.aspect, 13, false, (this.best - cost) / k + 0.07) - 0.07) * k; } if (cost > this.best) return 9;
    return cost + this.danger(sim, probe, P);
  }
  /** Is something large coming down on this spot? */
  private danger(sim: SimView, probe: Probe, p: THREE.Vector3): number {
    let bad = 0; for (const c of sim.clusters) if (!c.done && c.cells.length > 8) { const R = probe instanceof PlaceProbe ? probe.bounds(c).r : 20; for (const t of [0.4, 1.1]) { const x = c.pos[0] + c.vel[0] * t - p.x, y = Math.max(0, c.pos[1] + c.vel[1] * t - p.y), z = c.pos[2] + c.vel[2] * t - p.z; if (Math.hypot(x, y * 0.6, z) < R * 0.75 + 7) bad = Math.max(bad, 2.4 - t); } }
    return bad;
  }

  // ── Moving ──
  /** Whatever comes at the lens: lean out of its way, over cars, beside everything else. The nearer it passes, the better the picture, so not a metre more than needed. Walls push too, from two metres on. */
  private lean(S: Scene, dt: number, rate: number, E: THREE.Vector3): void {
    const { sim, probe } = S, D = this.b.set(0, 0, 0), ev = this.hub.v; for (const b of sim.bodies) {
      const x = b.pos[0] - E.x, y = b.pos[1] - E.y, z = b.pos[2] - E.z, d2 = x * x + y * y + z * z; if (d2 > 1600 || b.hidden || b.asleep || b.kind === 'rocket') continue; const u = b.vel[0] * rate - ev.x, v = b.vel[1] * rate - ev.y, w = b.vel[2] * rate - ev.z, s2 = u * u + v * v + w * w, need = Math.max(b.hx, b.hy) + b.hz * 0.45 + 1.2; if (s2 < 9 && d2 > need * need) continue;
      const t = clamp(-(x * u + y * v + z * w) / Math.max(s2, 1e-3), 0, 0.5), mx = x + u * t, my = y + v * t, mz = z + w * t, m = Math.hypot(mx, my, mz); if (m > need) continue; const k = ((need - m) * (1 - t)) / Math.max(m, 0.3); D.x -= mx * k; D.z -= mz * k; D.y += b.pos[1] < E.y + 0.5 ? (need - m) * (1 - t) : -my * k * 0.3;
    }
    if (sim.rocket.live && this.since > 0.9 && !this.far) { // and what hangs between the lens and the wreck for longer than a blink: look past it
      const T = this.T, X = T.x - E.x, Y = T.y - E.y, Z = T.z - E.z, L2 = X * X + Y * Y + Z * Z, reach = (Math.sqrt(L2) + 12) ** 2; for (const b of sim.bodies) {
        const far = (b.pos[0] - E.x) ** 2 + (b.pos[2] - E.z) ** 2; if (far > reach || b.hidden || b.kind === 'rocket') continue; const r = (Math.max(b.hx, b.hy) + b.hz) * 0.5; if (r < 0.7) continue; const u = b.vel[0] * rate - ev.x, v = b.vel[1] * rate - ev.y, w = b.vel[2] * rate - ev.z, x = b.pos[0] - E.x + u * 0.15, y = b.pos[1] - E.y + v * 0.15, z = b.pos[2] - E.z + w * 0.15, t = (x * X + y * Y + z * Z) / L2; if (t < 0.08 || t > 0.8) continue;
        const px = x - X * t, py = y - Y * t, pz = z - Z * t, m = Math.hypot(px, py, pz), need = r + 0.8 + 2.4 * t; if (m >= need) continue; const k = (Math.min(5, (need - m) / (1 - t)) / Math.max(m, 0.4)) * (1 - smooth(Math.hypot(u, v, w), 14, 34)); D.x -= px * k; D.z -= pz * k; D.y -= py * k * (py < 0 ? 0.8 : 0.25);
      }
    }
    S.street.push(E, 0.75, D); const m = 1.9; if (probe.roof(sim, E.x, E.y, E.z, m) > -Infinity) for (let k = 0; k < 4; k++) { const x = k === 0 ? 1 : k === 1 ? -1 : 0, z = k === 2 ? 1 : k === 3 ? -1 : 0; if (probe.roof(sim, E.x + x * m, E.y, E.z + z * m, 0.3) > -Infinity) { D.x -= x * 1.6; D.z -= z * 1.6; } }
    if (D.length() > 6) D.setLength(6); this.dodge.to(D, 11, dt);
  }
  /**
   * Last word: not under the ground, not in a wall, not through one. Whatever a wall costs is remembered as a lag behind the place we want to be in, and melts away as soon as there is room: no wall ever makes the picture jump.
   * If the way stays barred and a cut is allowed again, take the best place there is. A wall that arrives where the camera already stands (a tower leans over) is the one reason to cut at any time.
   */
  private settle(S: Scene, E: THREE.Vector3, dt: number): void {
    const { sim, probe } = S, W = this.was, D = this.d, L = this.lag, floor = (p: THREE.Vector3) => { p.y = Math.max(p.y, probe.ground(p.x, p.z) + FLOOR + over(p.x, p.z)); }, free = (p: THREE.Vector3, m = 0.6) => probe.roof(sim, p.x, p.y, p.z, m) === -Infinity && !S.street.leaves(p.x, p.y, p.z, m * 0.5);
    if (this.cut) { L.set(0, 0, 0); floor(E); if (free(E)) return; } const caught = !free(W, 0.3), open = (p: THREE.Vector3) => free(p) && (caught || probe.ray(sim, W.x, W.y, W.z, p.x, p.y, p.z) >= 1);
    if (!this.cut) { L.multiplyScalar(Math.exp(-7 * dt)); const x = E.x + L.x, y = E.y + L.y, z = E.z + L.z; for (let i = 0; i < 5; i++) { D.set(i === 1 || i === 4 ? W.x : x, i === 3 ? W.y : y, i === 2 || i === 4 ? W.z : z); floor(D); if (open(D)) { L.copy(D).sub(E); E.copy(D); this.stuck = L.lengthSq() > 9 && i > 0 ? this.stuck + dt : 0; if (this.stuck < 0.4 || this.calm < CALM || this.far) return; break; } if (i === 4) { this.stuck += dt; L.copy(W).sub(E); E.copy(W); } } }
    if ((caught || (this.stuck >= 0.4 && this.calm > CALM && !this.far)) && this.clock > this.vain) { this.i = 0; this.choose(S, ROUND); if (this.score >= 8) this.vain = this.clock + 0.12; /* nowhere to go: no need to ask again in the very next picture */ if (this.score < 8) { this.jump(caught ? 'caught' : 'wall'); L.set(0, 0, 0); this.place(this.az.x, this.el.x, this.r.x, E); floor(E); if (free(E)) return; } } if (!caught && !this.cut) return;
    for (let k = 1; k <= 9; k++) { D.lerpVectors(E, this.T, k / 10); floor(D); if (free(D)) { L.copy(D).sub(E); E.copy(D); this.cut = true; this.calm = 0; return; } }
    const top = probe.roof(sim, E.x, E.y, E.z, 0.6); if (top < E.y + 30) E.y = top + 1;
  }
  /** Turn towards the wreck, a little ahead of it, and share the frame with whatever is about to happen: the wreck never leaves the middle half of the picture. */
  private frame(dt: number, aspect: number, r: Rig): void {
    const A = this.a.copy(this.aim.p), L = this.lead.lerp(this.V, 1 - Math.exp(-4.5 * dt)); A.addScaledVector(L, Math.min(0.14, 8 / Math.max(1, L.length()))); /* looks where it is going, but not after every kick: a hop is a jolt of 40 m/s for a sixtieth of a second */ A.y += this.range * 0.045;
    { /* where the hand pushes there is more to see, and the horizon tips into it: one feels the pull */ const P = this.sway.p, k = Math.min(4.2, this.range * 0.24), c = Math.cos(this.heading), n = Math.sin(this.heading); A.x += (c * P.x - n * P.y) * k; A.z += (-n * P.x - c * P.y) * k; }
    const d = A.sub(r.p), yaw = Math.atan2(-d.x, -d.z), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)), half = Math.atan(Math.tan(rad(r.fov / 2)) * aspect); let y = 0, p = 0; const q = this.hot;
    if (q && !this.far) { const e = this.b.copy(q.at).sub(r.p), a = wrap(Math.atan2(-e.x, -e.z) - yaw), b = Math.atan2(e.y + Math.min(q.size * 0.3, 14), Math.hypot(e.x, e.z)) - pitch, w = Math.min(1, this.hotW * 1.3) * (1 - smooth(Math.abs(a), half * 1.7, half * 2.6)); y = clamp(a * 0.5, -half * 0.5, half * 0.5) * w; p = clamp(b * 0.5, -rad(4), rad(r.fov * 0.24)) * w; }
    this.pullY.to(y, 3.4, dt); this.pullP.to(p, 3.4, dt); let Y = yaw + this.pullY.x, X = pitch + this.pullP.x;
    if (!this.far && this.since > 0.3) { // whatever else there is to see: the wreck stays in the middle half of the picture
      const w = smooth(this.since, 0.3, 1.2), e = this.b.copy(this.T).sub(r.p), tall = rad(r.fov / 2), a = wrap(Math.atan2(-e.x, -e.z) - Y), b = Math.atan2(e.y - 1, Math.hypot(e.x, e.z)) - X, ma = clamp(half - Math.atan(this.size * 0.54 / Math.max(6, this.range)), half * 0.06, half * 0.5) /* and neither end of it is cut off: upright it takes half of the width */, mb = tall * 0.46; Y += (a - clamp(a, -ma, ma)) * w; X += (b - clamp(b, -mb, mb * 1.3)) * w;
    }
    headTo(r, Y, clamp(X, rad(-75), rad(75)), -0.05 * this.sway.p.x);
  }

  // ── From far away, two seconds at most ──
  /** A tower comes down, or a chain goes up: look for a place far enough back to see all of it (75 to 175 m), along the same line of sight, so that away stays away. No such place: then the wreck is the better picture. */
  stepBack(S: Scene, at: THREE.Vector3, size: number): boolean {
    const { sim, probe, haze, street, aspect } = S;
    if (sim.world === 'moon') { // the core has gone up, and the Moon with it: nothing else is worth looking at any more
      if (this.far || size < 300 || this.since < 1.3) return false; const a = this.heading + this.az.x, x = at.x + Math.sin(a) * 330, z = at.z + Math.cos(a) * 330; this.far = { p: new THREE.Vector3(x, Math.max(probe.ground(x, z) + 45, at.y + 90), z), look: new THREE.Vector3(at.x, at.y + 45, at.z), fov: 54, t: 0, dur: 1e3, v: -200 }; this.leap = true; this.why = 'core'; this.calm = 0; return true;
    }
    if (this.far || this.since < 2.6 || this.rested < 4.5 || this.calm < CALM || this.fars >= 2 || sim.world !== 'city' || (this.hands < 1.6 && sim.rocket.live)) return false; /* never away from somebody who steers */ const T = this.T, p = this.a, top = this.b.copy(at), c = this.c; let best = 1.6; const out = { p: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, t: 0, dur: 1.75, v: 7 }, ideal = clamp(size * 1.9, 85, 160);
    top.y = Math.max(at.y, size * 0.6); if (top.distanceTo(T) > (sim.rocket.live ? 105 : 280)) return false; /* too far away to have anything to do with the wreck: nobody gives up the wheel for that, the round after the crash shows it */ const share = clamp(1 - top.distanceTo(T) / 70, 0.12, 0.42), mid = this.d.copy(top).lerp(T, share), slack = size * 0.25 + 4, sees = (x: number, y: number, z: number, m: number) => (1 - probe.ray(sim, p.x, p.y, p.z, x, y, z)) * Math.hypot(x - p.x, y - p.y, z - p.z) < m; // the wreck shares the picture if it is near
    for (const D of [ideal, ideal * 1.15, ideal * 0.86]) for (let k = 0; k < AZ.length; k++) for (const h of [7, 15, 28, 48]) {
      const az = AZ[k], base = Math.abs(wrap(az - this.az.x)) * 0.5 + h * 0.012 + Math.abs(D - ideal) * 0.006; if (base > best) continue; const a = this.heading + az, g = probe.ground(mid.x + Math.sin(a) * D, mid.z + Math.cos(a) * D); p.set(mid.x + Math.sin(a) * D, g + h, mid.z + Math.cos(a) * D);
      if (Math.abs(wrap(Math.atan2(p.x - T.x, p.z - T.z) - this.heading)) > rad(76) || probe.roof(sim, p.x, p.y, p.z, 3) > -Infinity || !sees(p.x, g + 1, p.z, 1) || !sees(top.x, top.y, top.z, slack) || !sees(top.x, Math.max(at.y - size * 0.4, probe.ground(at.x, at.z) + 5), top.z, slack)) continue; // not over a roof, and nothing in front of the show
      const dt = p.distanceTo(top), A = Math.atan2(T.x - p.x, T.z - p.z), B = Math.atan2(top.x - p.x, top.z - p.z), apart = Math.abs(wrap(A - B)); let s = base + (sees(T.x, T.y + 2, T.z, 14) ? 0 : 0.3) + Math.min(1, haze.along(p, top)) * 0.8 + Math.max(0, apart - rad(20)) * 0.6; if (s >= best) continue;
      c.copy(top).setY((top.y + size * 0.35) * 0.5).lerp(T, share); const l = c.distanceTo(p); street.survey(sim.layout, sim, p.x, p.z, 26); s += (street.top(p.x, p.y, p.z, 1.5) > -Infinity ? 9 : 0) + street.between(p, c) * 0.9 + street.corner(p, c, Math.tan(rad(25)) * aspect) * 0.6; for (const w of [-13, 0, 13]) { const x = Math.atan2(c.x - p.x, c.z - p.z) + rad(w); if (!sees(p.x + Math.sin(x) * 36, w ? p.y + 1 : Math.max(g + 1.5, p.y - 11), p.z + Math.cos(x) * 36, 2)) s += w ? 0.5 : 9; } // a roof or a wall in the lower half is no view if (s >= best) continue; best = s;
      out.p.copy(p); out.look.copy(c); const up = Math.atan2(top.y + size * 0.6 - p.y, dt) - Math.asin(clamp((out.look.y - p.y) / l, -1, 1)); out.fov = clamp((Math.max(up, share > 0.3 ? apart / aspect : 0, rad(18)) * 2.15 * 180) / Math.PI, 38, 62);
    }
    this.i = 0; street.survey(sim.layout, sim, this.hub.p.x, this.hub.p.z, 48); if (best >= 1.6) return false; this.far = out; this.fars++; this.leap = true; this.why = 'wide'; this.calm = 0; return true;
  }
  private distant(dt: number, r: Rig): void { const F = this.far!; F.p.addScaledVector(this.a.copy(F.look).sub(F.p).normalize(), F.v * dt); if (F.v < 0) F.v *= Math.exp(-0.6 * dt); r.p.copy(F.p); const d = this.a.copy(F.look).sub(F.p); headTo(r, Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)), 0); r.fov = F.fov; }
  /** How much of a blast the hand feels: all of it close up, a third from far away. */
  get steadiness(): number { return this.far ? 0.35 : 1; }
}
