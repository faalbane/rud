/**
 * Camera director: one continuous camera for everything there is to see, from the home screen over the globe, the dive and the crash to the tour of the damage.
 * It decides who holds the camera (src/render/director/: chase, crash, tour; src/clip/film.ts for replays), hands over without jumps, and adds the hand that holds it.
 * Presentation only: reads SimView, owns the PerspectiveCamera, never touches the simulation. The same frames in give the same pictures out.
 */
import * as THREE from 'three';
import { START } from '../config.ts';
import type { TourState } from '../contracts.ts';
import type { CameraMode, SimEvent, SimView } from '../types.ts';
import type { Film } from '../clip/film.ts';
import { LOOK, past } from '../descent.ts';
import { ballR } from '../sim/globe.ts';
import { Chase, homePose, heightOf } from './director/chase.ts';
import { LunarCrash } from './director/lunar.ts';
import { Crash, type Scene } from './director/crash.ts';
import { Haze, hero } from './director/haze.ts';
import { clamp, copyRig, damp, ease, lerp, levelAt, lookTo, newRig, newSubject, rad, type Rig, smooth, type Subject, wrap } from './director/math.ts';
import { LunarProbe, OPEN, PlaceProbe, type Probe } from './director/probe.ts';
import { Street } from './director/street.ts';
import { Tour } from './director/tour.ts';
import type { FrameCtx } from './module.ts';
import type { PostState } from './post.ts';

export { homePose } from './director/chase.ts';
export { CLIP_TOUR } from './director/tour.ts';
export type { Probe } from './director/probe.ts';

/** Seconds from the home screen to the seat behind the ship: it is reached just before GO. */
const LAUNCH = START.BEAT * 2.7;
const UP = new THREE.Vector3(0, 1, 0), ACROSS = new THREE.Vector3(1, 0, 0);

/** The bill of a long house, a ship or a bridge is written at its middle, wherever it breaks. */
const wide = (sim: SimView, key: string): boolean => { if (key.charCodeAt(0) !== 115) return false; const S = sim.layout.structures[+key.slice(1)]; return !!S && Math.max(S.nx * S.sx, S.nz * S.sz) > 44; };

/** Whoever asked the device for less motion gets a fifth of the shaking. */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.2 : 1;

export class Director {
  mode: CameraMode = 'menu';
  /** What the camera is about: shadows, detail, smoke and sound centre here. */
  readonly focus = new THREE.Vector3(0, 40, 0);
  /** Which world the menu plays in: always up there, the home screen IS the first scene of the flight. */
  menuSpace: 'city' | 'orbit' = 'orbit';
  /** User preference: 0 = chase, 1 = close, 2 = nose camera. */
  view = 0;
  /** Continuous shake requested by the effects, 0..1. */
  tremor = 0;
  /** A discontinuity happened this frame (post history must be dropped). */
  cut = true;
  /** Playing back an edited run: the film picks the shots, this class only fills the gaps. */
  film: Film | null = null;
  /** 0..1: speed on screen, for wind and streaks. */
  rush = 0;
  /** Yaw the picture calls "away from me" during the crash. */
  steer = 0;

  private chase = new Chase(); private crash = new Crash(); private round = new Tour(); private haze = new Haze(); private street = new Street();
  private place: PlaceProbe | null = null; private lunar: LunarProbe | null = null; private probe: Probe = OPEN; private known: SimView['layout'] | null = null;
  /** The pose of the last frame before the hand shook it, and the one of this frame. */
  private last = newRig(); private rig = newRig(); private home = newRig(); private s: Subject = newSubject(); private wasAt = new THREE.Vector3();
  /** What the hands ask of the wreck, -1..1, y = away, and where it is drawn. The camera leans into it, the HUD points. */
  readonly push = { x: 0, y: 0, at: this.s.p, sees: (x: number, y: number, z: number): boolean => { const c = this.last.p, w = this.stagehands?.sim; return !w || (1 - this.probe.ray(w, c.x, c.y, c.z, x, y, z)) * Math.hypot(x - c.x, y - c.y, z - c.z) < 4; } };
  private fresh = true; /** How much of the way to the seat is still ahead, 1 to 0, and in how many seconds. */ private idle = 0; private within = 1; private menuT = 0; private leaving = -1; private hit = false; private docking = false;
  /** What is left of the pose before a change of hands; melts away. */
  private soft = { p: new THREE.Vector3(), q: new THREE.Quaternion(), t: 9, w: 6 };
  /** The last blow to the camera itself: where it pushed, how hard, seconds ago. It lurches away from the blast, rolls and swings back twice, in the time of the audience, while the world stands still. */
  private blow = { d: new THREE.Vector3(), k: 0, t: 9, side: 1 };
  private trauma = 0; private clock = 0; private hush = 0; private lens = { focus: 100, aperture: 0, shake: 1 };
  private centre = new THREE.Vector3(); private weight = 0; private bangs = 0; private big: { at: THREE.Vector3; size: number; id: number; wait: number; until: number } = { at: new THREE.Vector3(), size: 0, id: -1, wait: 0, until: -1 };
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private q = new THREE.Quaternion(); private r = new THREE.Quaternion(); private e = new THREE.Euler();

  constructor(private camera: THREE.PerspectiveCamera) {}

  get tour(): TourState | null { return this.round.state; }
  /** New run: behind the ship (or on the home screen) with no memory of the last crash. */
  reset(mode: CameraMode = 'chase'): void {
    this.mode = mode; this.idle = 0; this.cut = this.fresh = true; this.known = null; this.round.reset(); this.film = null; this.haze.reset(); this.hit = this.docking = false; this.leaving = -1; this.menuT = this.trauma = this.hush = this.weight = this.bangs = this.rush = this.lens.aperture = 0; this.lens.shake = 1; this.big.until = -1; this.soft.t = this.blow.t = 9;
  }
  /** LAUNCH: out of the home pose into the seat behind the ship. The run must begin where the home screen stood. */
  launch(): void { if (this.mode !== 'menu') { this.reset('chase'); return; } const t = this.menuT; this.reset('chase'); this.menuT = t; this.leaving = 0; }
  /** Counted in without the way from the home screen, after a RETRY: time stands still for so many seconds, the camera does not. It comes up from behind, a little to the side, and sits when the run is off. */
  close(seconds: number): void { this.idle = 1; this.within = seconds; }
  /** Peaks win, repeats only nudge: a chain of blasts must not turn into a permanent earthquake. */
  addTrauma(x: number): void { this.trauma = Math.min(1, Math.max(this.trauma, x) + Math.min(this.trauma, x) * 0.25); }
  private strike(p: readonly number[], k: number): void { const B = this.blow; B.d.copy(this.rig.p).sub(this.a.fromArray(p)); const l = B.d.length(); if (l < 1) return; B.d.divideScalar(l); B.k = k * clamp(1.5 - l / 90, 0.25, 1); B.t = 0; B.side = -B.side; }
  cycleView(): void { this.view = (this.view + 1) % 3; }
  /** Portrait phones see a third of the width: stand further back. */
  private get tall(): number { return clamp(1.5 / this.camera.aspect, 1, 3.4); }

  update(f: FrameCtx, events: readonly SimEvent[]): void {
    const { sim, realDt: dt } = f, s = this.s; this.clock += dt * (0.35 + 0.65 * Math.min(1, sim.timeScale)); this.cut = false; this.lens.aperture = 0; this.lens.shake = 1; this.survey(sim); this.wasAt.copy(s.p); this.follow(f); this.haze.tick(f.dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.35); this.bangs *= Math.exp(-1.6 * dt); const slow = sim.sinceImpact >= 0 && sim.phase !== 'settled' ? clamp((0.62 - s.rate) / 0.44, 0, 1) : 0; this.hush = damp(this.hush, slow, slow > this.hush ? 11 : 7, dt);
    for (const e of events) this.react(e, f);
    const r = this.rig, crashing = sim.sinceImpact >= 0 || sim.phase === 'crash';
    this.away = (f.voyage ?? -1) >= 0;
    if (this.mode === 'menu') this.atHome(dt, r);
    else if (this.mode === 'tour' && this.round.state) { copyRig(r, this.round.update(dt, sim, this.probe)); this.cut ||= this.round.cut; if (this.round.slam) this.addTrauma(0.45); this.focus.copy(this.round.look); }
    else if (this.film && this.reel(f, r)) this.rush = damp(this.rush, 0, 8, dt);
    else if (this.away) { const t = f.voyage!; if (this.mode !== 'chase') this.mode = 'chase'; if (!this.travelling) { this.travelling = true; this.addTrauma(0.7); } if (!this.fresh || t < 0.02) this.cut = true; this.fresh = true; copyRig(r, this.chase.voyage(s, sim, t, this.tall)); this.focus.copy(s.p); this.rush = 0; }
    else if (sim.phase === 'docking') { const first = !this.docking; if (first) { this.docking = true; this.mode = 'chase'; } copyRig(r, this.chase.dock(s, sim, dt, this.tall, first)); if (first && !this.fresh) this.melt(3.2); this.fresh = false; this.focus.copy(s.p); this.rush = this.chase.rush; }
    else if (!crashing) this.fly(f, r);
    else if (sim.world === 'moon') this.onMoon(f, r);
    else this.follows(f, r);
    this.blow.t += dt; for (const e of events) if (e.t === 'impact') this.strike(e.pos, 1); else if (e.t === 'boom') this.strike(e.pos, 0.85); else if (e.t === 'explosion' && e.radius > 26) this.strike(e.pos, clamp(e.radius / 90, 0.2, 0.7) * (this.blow.t > 0.5 ? 1 : 0));
    this.hold(dt, r); this.heed(sim, dt, r); copyRig(this.last, r); this.shoot(f, r);
  }
  /** Tell the effects where the wreck is and whether one could see it from here if it were not for the fire. */
  private heed(sim: SimView, dt: number, r: Rig): void {
    const p = this.s.p, c = r.p, on = sim.sinceImpact >= 0 && sim.phase !== 'settled' && this.mode !== 'tour' && sim.rocket.live && sim.world === 'city', k = on && (1 - this.probe.ray(sim, c.x, c.y, c.z, p.x, p.y + 0.5, p.z)) * c.distanceTo(p) < 2.5 ? 1 : 0;
    hero.k = this.cut ? k : damp(hero.k, k, 7, dt); hero.x = p.x; hero.y = p.y; hero.z = p.z;
  }

  // ── Who, where, what ──
  private survey(sim: SimView): void {
    if (this.known !== sim.layout) { this.known = sim.layout; this.place = sim.layout.structures.length || sim.world === 'city' ? new PlaceProbe(sim.layout) : null; this.lunar = null; } const moon = sim.space?.lunar ?? sim.layout.lunar;
    if (sim.world === 'moon') this.probe = this.lunar ??= new LunarProbe(moon); else this.probe = sim.world === 'city' && this.place ? this.place : OPEN;
  }
  /** The ship or its wreck between two steps. (Falling out of orbit it covers three kilometres of the town in one; anything else that moves by more than ninety metres has been put somewhere else.) */
  private follow(f: FrameCtx): void {
    const { sim } = f, R = sim.rocket, s = this.s, city = sim.world === 'city', falls = city && sim.sinceImpact < 0, far = !falls && Math.abs(R.pos[0] - R.prev[0]) + Math.abs(R.pos[1] - R.prev[1]) + Math.abs(R.pos[2] - R.prev[2]) > 90, a = far ? 1 : f.alpha; s.p.set(lerp(R.prev[0], R.pos[0], a), lerp(R.prev[1], R.pos[1], a), lerp(R.prev[2], R.pos[2], a)); s.v.fromArray(R.vel); s.speed = R.speed; s.rate = f.realDt > 0 ? clamp(f.dt / f.realDt, 0, 4) : sim.timeScale; s.high = Math.max(0, heightOf(sim, s.p)) * sim.scale;
    this.q.fromArray(R.prevQuat).slerp(this.r.fromArray(R.quat), a); s.f.set(0, 0, -1).applyQuaternion(this.q); if (sim.sinceImpact >= 0) return;
    if (city) levelAt(s.p, ballR(sim.scale), s.level); else s.level.identity(); const e = this.e.setFromQuaternion(this.q.premultiply(this.r.copy(s.level).invert()), 'YXZ'); s.pitch = e.x; s.yaw = e.y; s.roll = e.z;
  }
  private react(e: SimEvent, f: FrameCtx): void {
    const { sim } = f, C = this.crash, near = (p: readonly number[]) => this.a.fromArray(p).distanceTo(this.last.p);
    switch (e.t) {
      case 'arrive': { // the world has other axes from now on; relative to the ship nothing changes
        const T = this.q.fromArray(e.turn), s = this.s, S = this.soft, L = levelAt(this.a.fromArray(e.to), ballR(sim.scale), this.r).invert(); this.last.p.sub(this.wasAt).applyQuaternion(T).add(s.p); this.wasAt.copy(s.p); this.last.q.premultiply(T); S.p.applyQuaternion(T); S.q.premultiply(T).multiply(T.invert()); T.invert();
        const n = this.b.set(0, 0, -1).applyQuaternion(T).applyQuaternion(L); this.chase.turn(Math.atan2(-n.x, -n.z)); break; // where the old frame's north lies in the new one
      }
      case 'impact': this.addTrauma(0.95); this.haze.puff(e.pos, 20); this.contact(f, e.pos, e.vel); break;
      case 'mach': this.addTrauma(0.3); break;
      case 'dock': if (e.state !== 'start') this.addTrauma(e.state === 'failed' ? 1 : 0.3); break;
      case 'quake': this.addTrauma(0.7); break;
      case 'visitor': this.addTrauma(0.8); break;
      case 'moonNudge': if (e.value >= 1) { const L = sim.space.lunar, c = L.targets[L.core]; this.addTrauma(1); this.offer([c.x, c.y + c.r, c.z], 520, -1, 0); this.big.until = this.clock + 4; } break;
      case 'satellite': this.addTrauma(0.65); break;
      case 'airborne': this.addTrauma(0.35); break;
      case 'boom': this.addTrauma(1); this.haze.puff(e.pos, 24); C.boom(); break;
      case 'explosion': if (e.kind === 'fuel') break; if (e.radius > 9) this.haze.puff(e.pos, e.radius * 0.6); this.addTrauma(clamp(e.power * 0.24 * (1 - near(e.pos) / 170), 0, 0.7)); if (sim.sinceImpact < 0) break; if (e.radius > 15) C.notice(e.pos[0], e.pos[1], e.pos[2], clamp(e.radius / 55, 0.3, 0.9), 1.3, e.radius * 0.6);
        this.bangs += e.radius / 30; if (e.kind === 'reactor' || e.kind === 'tnt' || e.radius > 58 || this.bangs > 4.5) this.offer(e.pos, Math.max(45, e.radius), -1, 0.12); break;
      case 'clusterHit': case 'slam': this.addTrauma(clamp((e.t === 'slam' ? e.strength * 0.45 : Math.min(1, e.crushed / 10)) * (1 - near(e.pos) / 190), 0, 0.55)); break;
      case 'clusterEnd': this.haze.puff([e.pos[0], 10, e.pos[2]], 26); this.addTrauma(clamp(0.6 * (1 - near(e.pos) / 170), 0, 0.6)); break;
      case 'cluster': if (sim.sinceImpact >= 0 && e.cells >= 12) { C.notice(e.pos[0], e.pos[1], e.pos[2], clamp(e.cells / 60, 0.4, 1), 5, 30, e.id); if (e.cells >= 64) this.offer(e.pos, clamp(22 + e.cells * 0.2, 40, 100), e.id, 0.5); } break;
      case 'wave': for (const b of sim.bodies) if (b.kind === 'vehicle' && b.ref === e.lead) C.notice(e.pos[0], e.pos[1], e.pos[2], 0.75, e.eta + 1.6, 6, -1, b.id); break;
      case 'meltdown': C.notice(e.pos[0], e.pos[1], e.pos[2], 1, e.in + 1.5, 60); break;
      case 'silo': if (e.state === 'launch') { C.notice(e.pos[0], e.pos[1] + 20, e.pos[2], 1, 3, 60); this.offer(e.pos, 60, -1, 0.1); } break;
      case 'spill': C.notice(e.pos[0], e.pos[1], e.pos[2], 0.3, 2.5, e.radius); break;
      case 'damage': if (sim.sinceImpact >= 0 && e.add > 0) { /* the discount for goodwill is negative and has no place in town */ const w = Math.sqrt(e.add); this.weight = this.weight * 0.999 + w; this.centre.lerp(this.a.fromArray(e.pos), w / this.weight); if (!wide(sim, e.key)) C.loss(e.pos, e.add); } break;
    }
  }
  /** Something worth two seconds from far away. It gets them if the wreck is not in the middle of something itself and there is a place to stand. */
  private offer(p: readonly number[], size: number, id: number, wait: number): void { const B = this.big; if (B.until > this.clock && size < B.size) return; B.at.fromArray(p); B.size = size; B.id = id; B.wait = wait; B.until = this.clock + wait + 0.7; }

  // ── Before the hit ──
  private atHome(dt: number, r: Rig): void {
    if (this.fresh) { this.fresh = false; this.cut = true; } this.menuT += dt; const s = this.s, H = homePose(this.camera.aspect, this.menuT, r); this.q.setFromAxisAngle(UP, s.yaw); H.p.applyQuaternion(this.q).add(s.p); H.q.premultiply(this.q); this.focus.copy(s.p); this.rush = 0;
  }
  private fly(f: FrameCtx, r: Rig): void {
    const { sim, realDt: dt } = f, s = this.s; if (this.mode !== 'chase') this.mode = 'chase'; this.travelling = false; this.docking = this.docking && (this.melt(3.2, true), false);
    if (this.fresh) { this.fresh = false; this.cut = this.leaving < 0; this.chase.snap(s, sim); } const G = sim.globe; if (G?.falling) this.trauma = Math.max(this.trauma, 0.2 + 0.32 * (1 - smooth(G.height, 500, 1_900))); // nothing holds it any more
    copyRig(r, this.chase.update(s, sim, dt, this.probe, this.view, this.tall)); this.rush = this.chase.rush; if (this.soft.t < 0) this.melt(this.soft.w);
    if (this.leaving >= 0) { // a sweep around the ship, not a line through it
      this.leaving += dt / LAUNCH; const u = ease(this.leaving), H = homePose(this.camera.aspect, this.menuT, this.home); this.q.setFromAxisAngle(UP, s.yaw); H.p.applyQuaternion(this.q); H.q.premultiply(this.q); const a = this.a.copy(H.p), b = this.b.copy(r.p).sub(s.p), la = a.length(), lb = b.length(); a.divideScalar(la); b.divideScalar(lb);
      this.r.setFromUnitVectors(a, b); this.q.identity().slerp(this.r, u); r.p.copy(a).applyQuaternion(this.q).multiplyScalar(lerp(la, lb, u)).add(s.p); r.q.slerp(H.q, 1 - u); r.fov = lerp(H.fov, r.fov, u); if (this.leaving >= 1) this.leaving = -1;
    }
    if (this.idle > 0.002) { this.idle = sim.step ? damp(this.idle, 0, 7, dt) : Math.max(0, this.idle - dt / this.within); const u = this.idle * this.idle * (3 - 2 * this.idle); this.q.setFromAxisAngle(UP, 0.2 * u); r.p.sub(s.p).applyQuaternion(this.q).multiplyScalar(1 + 0.45 * u).add(s.p); r.q.premultiply(this.q); }
    if (sim.world === 'city' && this.place && s.speed > 50) { const d = this.b.copy(s.v).normalize(), L = s.speed * 0.45; let u = this.place.ray(sim, s.p.x, s.p.y, s.p.z, s.p.x + d.x * L, s.p.y + d.y * L, s.p.z + d.z * L); if (d.y < -0.02) u = Math.min(u, (s.p.y - Math.max(0, this.place.ground(s.p.x + d.x * L, s.p.z + d.z * L))) / (-d.y * L)); if (u < 1) this.crash.expect(this.scene(sim), this.a.copy(s.p).addScaledVector(d, L * u).setY(s.p.y + d.y * L * u + 1), d); } // half a second to go
    // Shadows and detail care about where we are going, not where we are.
    if (sim.world !== 'city') this.focus.copy(s.p); else { const t = s.f.y < -0.02 ? Math.min(Math.max(2600, s.p.y * 3), (s.p.y - 20) / -s.f.y) : 500; this.focus.copy(s.p).addScaledVector(s.f, t); const B = sim.layout.bounds; this.focus.set(clamp(this.focus.x, B.x0, B.x1), 20, clamp(this.focus.z, B.z0, B.z1)); if (s.p.y < 120) this.focus.copy(s.p).addScaledVector(s.f, Math.min(t, 60)); }
  }

  // ── After it ──
  /** On the way to the Moon: this frame, and before. */
  private away = false; private travelling = false;
  private stagehands: Scene | null = null;
  private scene(sim: SimView): Scene { const S = (this.stagehands ??= { sim, probe: this.probe, street: this.street, haze: this.haze, aspect: 1 }); S.sim = sim; S.probe = this.probe; S.aspect = this.camera.aspect; return S; }
  private contact(f: FrameCtx, pos: readonly number[], vel: readonly number[]): void {
    const { sim } = f; this.hit = true; this.leaving = -1; this.mode = this.mode === 'tour' ? 'tour' : 'impact'; this.centre.fromArray(pos); this.weight = 1; if (this.fresh) { this.fresh = false; this.chase.snap(this.s, sim); copyRig(this.last, this.chase.update(this.s, sim, 0, this.probe, 0, this.tall)); this.cut = true; }
    if (sim.world === 'moon') { this.lunarCrash.begin(sim, this.probe, pos, [vel[0], vel[1], vel[2]], this.camera.aspect); return; } this.crash.begin(this.scene(sim), this.s, [vel[0], vel[1], vel[2]], this.last, pos); if (!this.film) this.soften(5.5);
  }
  private lunarCrash = new LunarCrash();
  private onMoon(f: FrameCtx, r: Rig): void {
    const { sim, realDt: dt } = f, C = this.lunarCrash, B = this.big; if (!this.hit) { this.hit = true; this.fresh = false; C.begin(sim, this.probe, sim.rocket.pos, sim.rocket.vel, this.camera.aspect); } if (this.mode === 'impact' && C.since > 2) this.mode = 'cinematic';
    if (B.until > this.clock && B.size > 300 && C.since > 1.3) { C.leave(B.at); B.until = -1; } copyRig(r, C.update(sim, this.probe, this.s, dt, sim.aim, this.camera.aspect)); if (C.cut) { this.cut = true; this.soft.t = 9; } this.steer = C.heading; this.focus.copy(C.at); this.lens.shake = 0.6; this.rush = damp(this.rush, 0, 10, dt);
  }
  private follows(f: FrameCtx, r: Rig): void {
    const { sim, realDt: dt } = f, C = this.crash, s = this.s; if (!this.hit) { this.hit = true; this.fresh = false; C.enter(this.scene(sim), s, wrap(Math.atan2(-s.v.x, -s.v.z))); this.cut = true; }
    if (this.mode === 'impact' && C.since > 2) this.mode = 'cinematic'; const B = this.big; if (B.until > this.clock && (B.wait -= dt * s.rate) <= 0) { if (B.id >= 0) for (const c of sim.clusters) if (c.id === B.id && !c.done) B.at.fromArray(c.pos); if (C.stepBack(this.scene(sim), B.at, B.size)) B.until = -1; }
    copyRig(r, C.update(this.scene(sim), s, dt, sim.aim, this.push)); if (C.cut) { this.cut = true; this.soft.t = 9; } this.steer = C.heading; this.focus.copy(C.at); this.lens.shake = C.steadiness; this.rush = damp(this.rush, 0, 10, dt);
  }
  /** One frame of an edited film. False: this stretch is shown with the live camera. */
  private reel(f: FrameCtx, r: Rig): boolean {
    const F = this.film!, shot = F.frame(f.sim, f.sim.step + f.alpha - 1, f.realDt, this.probe, this.street, this.haze, this.camera.aspect);
    if (!shot) { if (F.fresh) { this.cut = true; if (f.sim.sinceImpact < 0) this.fresh = true; else this.hit = false; } return false; }
    if (F.fresh) this.cut = true; this.mode = 'cinematic'; r.p.copy(shot.p); r.fov = shot.fov; lookTo(r, shot.look); const up = f.sim.world === 'orbit' ? 0 : 0.1 * smooth(1.05 - this.camera.aspect, 0, 0.4) * (1 - smooth((shot.look.y - shot.p.y) / (shot.focus + 1), 0.05, 0.4)); if (up) r.q.multiply(this.q.setFromAxisAngle(ACROSS, rad(shot.fov) * up)); /* an upright picture is half asphalt otherwise: from a metre above the road the horizon lies in its middle */ this.lens.focus = shot.focus; this.lens.aperture = shot.aperture; this.lens.shake = shot.shake; this.trauma *= 0.35 + 0.65 * shot.shake; this.soft.t = 9; this.focus.copy(shot.look); return true;
  }

  // ── Handing over ──
  /** The next pose will differ from the last one: remember by how much, relative to the ship, and let that melt. later = the new pose is not known yet. */
  private melt(w: number, later = false): void { if (later) { this.soft.t = -1; this.soft.w = w; return; } const S = this.soft, r = this.rig; S.p.copy(this.last.p).sub(this.wasAt).add(this.s.p).sub(r.p); S.q.copy(this.last.q).multiply(this.q.copy(r.q).invert()); S.t = 0; S.w = w; }
  /** Only the direction of view: the crash camera takes over the position by itself. */
  private soften(w: number): void { this.turnOnly = w; }
  private turnOnly = 0;
  private hold(dt: number, r: Rig): void {
    const S = this.soft; if (this.turnOnly) { S.p.set(0, 0, 0); S.q.copy(this.last.q).multiply(this.q.copy(r.q).invert()); S.t = this.cut ? 9 : 0; S.w = this.turnOnly; this.turnOnly = 0; } if (this.cut) { S.t = 9; return; } if (S.t > 3 || S.t < 0) return;
    const x = S.w * S.t, k = (1 + x) * Math.exp(-x); S.t += dt; r.p.addScaledVector(S.p, k); this.q.identity().slerp(S.q, k); r.q.premultiply(this.q);
  }

  // ── Tour ──
  /** Plan the round of the wreckage. `short` keeps only the closing shot, for clips. */
  startTour(sim: SimView, short = false): TourState { this.survey(sim); this.film = null; this.mode = 'tour'; this.soft.t = 9; return this.round.start(sim, this.centre, this.probe, this.haze, this.tall, this.camera.aspect, short); }
  /** Looking for good angles takes a while: bit by bit while the dust settles, at most `ms` per frame. */
  prepareTour(sim: SimView, ms: number): void { this.survey(sim); this.round.prepare(sim, this.centre, this.probe, this.haze, this.tall, this.camera.aspect, ms); }
  /** Jump to the closing view with every label counted. */
  skipTour(): void { this.round.skip(); }
  /** Settle straight into the closing view over an already finished crash. */
  restOver(sim: SimView): void {
    this.survey(sim); let w = 0; for (const i of sim.ledger.values()) if (i.value > 0 && (i.kind === 'structure' || i.kind === 'vehicle')) { const k = Math.sqrt(i.value); w += k; this.centre.lerp(this.a.fromArray(i.pos), k / w); } this.weight = 1; this.mode = 'tour'; this.round.over(sim, this.centre, this.probe, this.haze, this.tall);
  }

  // ── Output ──
  private noise(seed: number, hz: number): number { const t = this.clock * hz; return (Math.sin(t + seed * 12.9) + Math.sin(t * 1.71 + seed * 4.1) * 0.7 + Math.sin(t * 2.93 + seed * 7.7) * 0.45) / 2.15; }
  /** From the pose to the camera: the hand that holds it, the format, the lens. */
  private shoot(f: FrameCtx, r: Rig): void {
    const c = this.camera, { sim } = f, space = sim.world === 'orbit' || sim.phase === 'docking' || this.away, menu = this.mode === 'menu', x = Math.max(this.trauma, this.tremor, sim.quake * 0.6), hand = this.lens.shake * CALM, k = menu ? 0 : clamp(x * x, 0, 1) * hand, tele = Math.min(1, r.fov / 50);
    c.position.set(r.p.x + this.noise(1, 21) * k * 0.3, r.p.y + this.noise(2, 23) * k * 0.3, r.p.z + this.noise(3, 20) * k * 0.3); if (!space && !menu) c.position.y = Math.max(c.position.y, this.probe.ground(c.position.x, c.position.z) + 1.1);
    const B = this.blow, j = B.t < 1 && !space && !menu ? B.k * hand * Math.exp(-6.5 * B.t) * Math.cos(30 * B.t) : 0; if (j) c.position.addScaledVector(B.d, 0.8 * j);
    const drift = sim.sinceImpact >= 0 ? 0.0022 * tele : 0; c.quaternion.copy(r.q).multiply(this.q.setFromEuler(this.e.set(this.noise(4, 19) * k * 0.02 * tele + this.noise(7, 0.9) * drift, this.noise(5, 17) * k * 0.02 * tele + this.noise(8, 0.7) * drift, this.noise(6, 15) * k * 0.026 + 0.05 * B.side * j)));
    const upright = c.aspect < 1 && !menu && !this.film; const high = this.s.high / sim.scale, up_ = sim.world === 'city' && sim.sinceImpact < 0 ? smooth(high, 1_500, 6_000) : 0, low = this.probe !== OPEN && !up_ && c.position.y - this.probe.ground(c.position.x, c.position.z) < 45;
    // High over a town nothing is near but the ship's own tail, and every metre by which the lens may begin further out is one more by which a roof stands clear of its street in the depth buffer.
    const near = space ? 1 : low ? 0.3 : lerp(1.5, clamp((this.chase.dist - 15) * 0.6, 1.5, 9), up_), far = space || up_ ? 60_000 : 30_000, fov = clamp(upright ? (2 * Math.atan(Math.tan(rad(r.fov / 2)) * 1.18) * 180) / Math.PI : r.fov, 5, 100);
    if (upright && this.mode !== 'chase') c.rotateX(-rad(fov) * 0.12 * smooth(1.05 - c.aspect, 0, 0.4)); // on a phone the lower half belongs to thumbs and the damage counter
    if (Math.abs(fov - c.fov) > 0.01 || c.near !== near || c.far !== far) { c.fov = fov; c.near = near; c.far = far; c.updateProjectionMatrix(); } c.updateMatrixWorld();
  }

  /** Drive the camera-related post parameters. In play everything is sharp from the bumper to the horizon; depth of field and motion blur belong to films. */
  applyPost(p: PostState, f: FrameCtx): void {
    const { sim, realDt: dt } = f, ph = sim.phase, film = !!this.film && this.mode === 'cinematic', q = p as PostState & { shutter?: number }; if (this.cut) p.cut = true;
    p.space = sim.world === 'city' ? 1 - past(this.s.high, LOOK.sky) : 1; p.wet = sim.world === 'city' && p.space < 1 ? 1 : 0; p.mist = p.whiteout = p.rush = 0; p.exposure = 1; p.fade = damp(p.fade, 0, 8, dt);
    p.aberration = damp(p.aberration, smooth(this.trauma, 0.55, 1) * 0.45, 12, dt); p.aperture = film ? this.lens.aperture : 0; p.focusAt = this.lens.focus; if ('shutter' in q) q.shutter = film ? 1 : 0;
    const bars = this.mode === 'tour' ? (this.round.state?.active || this.round.brief ? 1 : 0) : this.film ? 1 : 0; p.bars = this.film?.clip && this.mode !== 'tour' ? 1 : damp(p.bars, bars, 6, dt); p.focus = damp(p.focus, 0.5 * this.hush, this.hush > 0.5 ? 9 : 4, dt); p.sharpWithin = this.mode === 'chase' && this.view !== 2 ? this.chase.dist + 40 : 8;
  }
}
