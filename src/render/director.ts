/**
 * Camera director. One continuous camera for every mode: menu beauty shots, chase, impact cut, aftertouch follow, tally tour.
 * Presentation-only: reads SimView, owns the PerspectiveCamera, never touches the sim. Deterministic for a fixed dt sequence.
 */
import * as THREE from 'three';
import type { TourState } from '../contracts.ts';
import type { CameraMode, CityLayout, LedgerItem, SimEvent, SimView, StructureDef, Vec3 } from '../types.ts';
import { APPROACH, ENTRY, LUNAR, MACH1, ORBIT, ROCKET } from '../config.ts';
import { cellCenter } from '../sim/city.ts';
import { groundHeight } from '../sim/ground.ts';
import { lunarHeight } from '../sim/moon.ts';
import { behindSprawl, Clutter, type Film, Haze } from '../clip/film.ts';
import { SUN_DIR } from './env.ts';
import { SUBJECT } from './fx/sprites.ts';
import { whiteoutAmount } from './space/util.ts';
import type { FrameCtx } from './module.ts';
import type { PostState } from './post.ts';

const { clamp, lerp, smoothstep: smooth, degToRad: rad } = THREE.MathUtils;
const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const ease = (t: number) => { const x = clamp(t, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };

/** So far out that nothing around the wreck is worth a picture, and too far from it to share one. */
const remote = (p: THREE.Vector3): boolean => Math.abs(p.x) > 760 || p.z > 600 || p.z < -640, FAR = 450;
/** The hills out of town; 0 in the city, at sea and on the Moon (which has its own probe). */
const land = (x: number, z: number): number => (x > 900 || x < -890 ? groundHeight(x, z) : 0);

/** What a camera needs to know about solid things: `roof` = height of whatever stands within m metres of a point (-Infinity: nothing), `ray` = share of a segment that is clear. */
export interface Probe { roof(sim: SimView, x: number, y: number, z: number, m: number): number; ray(sim: SimView, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number }

/** The same questions, asked on the Moon: craters, rocks and exhibits. */
export class LunarProbe implements Probe {
  constructor(private layout: CityLayout) {}
  roof(sim: SimView, x: number, y: number, z: number, m: number): number {
    const L = this.layout.lunar, g = lunarHeight(L, x, z); let top = y < g + m ? g : -Infinity;
    for (const t of L.targets) if (!sim.lunarHit[t.id] && y < t.y + t.h + m && Math.hypot(x - t.x, z - t.z) < t.r + m) top = Math.max(top, t.y + t.h);
    for (const k of L.rocks) { const h = k.h * (k.type === 'spire' ? 1 : 0.8); if (y < g + h + m && Math.hypot(x - k.x, z - k.z) < k.r + m) top = Math.max(top, g + h); }
    return top;
  }
  ray(sim: SimView, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    const n = Math.ceil(clamp(Math.hypot(bx - ax, by - ay, bz - az) / 14, 4, 40)); for (let i = 1; i < n; i++) { const t = i / n; if (this.roof(sim, lerp(ax, bx, t), lerp(ay, by, t), lerp(az, bz, t), 0) > -Infinity) return t; }
    return 1;
  }
}

/** Ray/point queries against the *current* state of the city, so a hole in a tower is really a hole for the camera. */
export class CityProbe implements Probe {
  private c: Float64Array; private s: Float64Array;
  /** x, z, radius, bottom, top of every structure: a query touches hundreds of buildings and rules nearly all of them out with these. */
  private hull: Float64Array;
  /** Local bounds of falling building pieces, by cluster id. */
  private falling = new Map<number, { lo: THREE.Vector3; hi: THREE.Vector3 }>(); private p0 = new THREE.Vector3(); private p1 = new THREE.Vector3(); private q = new THREE.Quaternion(); private cell: Vec3 = [0, 0, 0];
  constructor(private layout: CityLayout) {
    const L = layout.structures; this.c = new Float64Array(L.length); this.s = new Float64Array(L.length);
    this.hull = new Float64Array(L.length * 5); L.forEach((d, i) => this.hull.set([d.x, d.z, Math.hypot(d.nx * d.sx, d.nz * d.sz) / 2, d.y, d.y + d.ny * d.sy], i * 5));
    L.forEach((d, i) => { this.c[i] = Math.cos(d.yaw); this.s[i] = Math.sin(d.yaw); });
  }
  /** A toppling tower is a wall too: segment (a,b) in the frame of the cluster, against its bounds grown by `m`. */
  private hitsFalling(sim: SimView, c: SimView['clusters'][number], ax: number, ay: number, az: number, bx: number, by: number, bz: number, m: number): number {
    let B = this.falling.get(c.id);
    if (!B) { const d = this.layout.structures[c.struct], h = Math.max(d.sx, d.sz) / 2; B = { lo: new THREE.Vector3(1e9, 1e9, 1e9), hi: new THREE.Vector3(-1e9, -1e9, -1e9) }; for (const g of c.cells) { this.p0.fromArray(cellCenter(d, g - d.cell0, this.cell)); B.lo.min(this.p0); B.hi.max(this.p0); } B.lo.subScalar(h); B.hi.addScalar(h); this.falling.set(c.id, B); }
    this.q.fromArray(c.quat).conjugate(); const a = this.p0.set(ax - c.pos[0], ay - c.pos[1], az - c.pos[2]).applyQuaternion(this.q), b = this.p1.set(bx - c.pos[0], by - c.pos[1], bz - c.pos[2]).applyQuaternion(this.q); let t0 = 0, t1 = 1;
    for (let k = 0; k < 3; k++) { const p = a.getComponent(k) + c.origin[k], v = b.getComponent(k) - a.getComponent(k), lo = B.lo.getComponent(k) - m, hi = B.hi.getComponent(k) + m; if (Math.abs(v) < 1e-6) { if (p < lo || p > hi) return 1; continue; } const u = (lo - p) / v, w = (hi - p) / v; t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w)); if (t1 < t0) return 1; }
    return t0;
  }
  private alive(sim: SimView, d: StructureDef, lx: number, ly: number, lz: number): boolean {
    const ix = Math.floor(lx / d.sx + d.nx / 2), iy = Math.floor(ly / d.sy), iz = Math.floor(lz / d.sz + d.nz / 2);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= d.nx || iy >= d.ny || iz >= d.nz) return false;
    const g = d.cell0 + ix + d.nx * (iz + d.nz * iy); return sim.cellAlive[g] === 1 && sim.cellCluster[g] === 0;
  }
  /** Roof height of a structure standing within `m` metres of the point (and reaching up to it), else -Infinity. */
  roof(sim: SimView, x: number, y: number, z: number, m: number): number {
    let top = -Infinity;
    for (const c of sim.clusters) if (!c.done && c.cells.length > 6 && this.hitsFalling(sim, c, x, y, z, x, y + 0.01, z, m) < 1) top = Math.max(top, y + m);
    const S = this.layout.structures, B = this.hull;
    for (let i = 0, k = 0; i < S.length; i++, k += 5) {
      const H = B[k + 4], q = B[k + 2] + m * 1.42, ex = x - B[k], ez = z - B[k + 1]; if (y > H + m || y < B[k + 3] - m || H <= top || ex * ex + ez * ez > q * q) continue;
      const d = S[i], dx = x - d.x, dz = z - d.z, c = this.c[d.id], s = this.s[d.id], lx = dx * c - dz * s, lz = dx * s + dz * c, hx = (d.nx * d.sx) / 2, hz = (d.nz * d.sz) / 2;
      if (Math.abs(lx) > hx + m || Math.abs(lz) > hz + m) continue;
      const cx = clamp(lx, -hx + 0.1, hx - 0.1), cz = clamp(lz, -hz + 0.1, hz - 0.1);
      for (let iy = d.ny - 1; iy >= 0; iy--) { const ly = (iy + 0.5) * d.sy; if (d.y + (iy + 1) * d.sy + m < y) break; if (this.alive(sim, d, cx, ly, cz)) { top = Math.max(top, d.y + (iy + 1) * d.sy); break; } }
    }
    const g = land(x, z); return g > 0 && y < g + m ? Math.max(top, g) : top;
  }
  /** First obstruction on segment a->b as a fraction of its length; 1 = clear. */
  ray(sim: SimView, ax: number, ay: number, az: number, bx: number, by: number, bz: number, skip = -1): number {
    let best = 1;
    const len = Math.hypot(bx - ax, by - ay, bz - az) || 1;
    const S = this.layout.structures, B = this.hull, wx = bx - ax, wz = bz - az, l2 = wx * wx + wz * wz || 1, lo = Math.min(ay, by), hi = Math.max(ay, by);
    for (let i = 0, k = 0; i < S.length; i++, k += 5) {
      if (lo > B[k + 4] || hi < B[k + 3]) continue; const ex = B[k] - ax, ez = B[k + 1] - az, q = B[k + 2]; let u = (ex * wx + ez * wz) / l2; u = u < 0 ? 0 : u > best ? best : u; const fx = ex - wx * u, fz = ez - wz * u; if (fx * fx + fz * fz > q * q) continue;
      const d = S[i]; if (d.id === skip) continue;
      const c = this.c[d.id], s = this.s[d.id], px = (ax - d.x) * c - (az - d.z) * s, pz = (ax - d.x) * s + (az - d.z) * c, vx = (bx - ax) * c - (bz - az) * s, vz = (bx - ax) * s + (bz - az) * c, py = ay - d.y, vy = by - ay;
      const hx = (d.nx * d.sx) / 2, hz = (d.nz * d.sz) / 2, H = d.ny * d.sy;
      let t0 = 0, t1 = best;
      const slab = (p: number, v: number, lo: number, hi: number) => { if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) t1 = -1; return; } const u = (lo - p) / v, w = (hi - p) / v; t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w)); };
      slab(px, vx, -hx, hx); if (t1 < t0) continue; slab(pz, vz, -hz, hz); if (t1 < t0) continue; slab(py, vy, 0, H); if (t1 < t0) continue;
      const dt = (Math.min(d.sx, d.sy, d.sz) * 0.45) / len;
      for (let t = t0 + dt * 0.1; t < t1; t += dt) if (this.alive(sim, d, px + vx * t, py + vy * t, pz + vz * t)) { best = t; break; }
    }
    for (const c of sim.clusters) if (!c.done && c.cells.length > 6) best = Math.min(best, this.hitsFalling(sim, c, ax, ay, az, bx, by, bz, 1));
    if (Math.max(Math.abs(ax), Math.abs(bx)) > 890) for (let t = 0, dt = 9 / len; t < best; t += dt) if (ay + (by - ay) * t < land(ax + wx * t, az + wz * t)) { best = t; break; }
    return best;
  }
}

/** Length of the closing shot of a clip: total, rank and end card. */
export const CLIP_TOUR = { seconds: 3.7 } as const;

/** One drone shot of the tally: an arc about c, half of it either side of az. */
interface Leg { t0: number; t1: number; c: THREE.Vector3; az: number; el: number; R: number; dir: number; fov: number }
const LEG_ARC = 0.24;
/** Where covered() looks: sideways offset as a share of the distance, and how far towards the camera. */
const FAN = [[-0.3, 0], [-0.13, 0], [0.13, 0], [0.3, 0], [-0.17, 0.33], [0.17, 0.33], [0, 0.45]] as const;
const legAt = (c: THREE.Vector3, a: number, el: number, R: number, out: THREE.Vector3): THREE.Vector3 => out.set(c.x + Math.sin(a) * Math.cos(el) * R, Math.max(5, c.y + Math.sin(el) * R + 4), c.z + Math.cos(a) * Math.cos(el) * R);
interface Shot { dur: number; space: 'city' | 'orbit'; fov: number; at(t: number, p: THREE.Vector3, l: THREE.Vector3): void }

/** Menu: slow dusk beauty passes, cross-dipped through black. u runs 0..1 over the shot. */
const MENU: Shot[] = [
  { dur: 13, space: 'city', fov: 38, at: (u, p, l) => { const a = lerp(0.42, 0.08, u); p.set(Math.sin(a) * 900 + 40, lerp(62, 96, u), 420 + Math.cos(a) * 560); l.set(-20, 92, -60); } },
  { dur: 12, space: 'orbit', fov: 40, at: (u, p, l) => { const a = lerp(-0.75, -0.2, u); p.set(Math.sin(a) * 74, lerp(-6, 16, u), Math.cos(a) * 74); l.set(0, 1, -4); } },
  { dur: 11, space: 'city', fov: 46, at: (u, p, l) => { p.set(lerp(410, 250, u), lerp(30, 52, u), lerp(452, 446, u)); l.set(lerp(150, -40, u), 40, 180); } },
  { dur: 12, space: 'city', fov: 42, at: (u, p, l) => { const a = lerp(2.4, 1.75, u); p.set(40 + Math.sin(a) * 460, lerp(230, 190, u), 20 + Math.cos(a) * 460); l.set(20, 70, 0); } },
];

/** Something worth taking the eye off the wreck for: where, how large, how long (real seconds). The ordinary camera goes on underneath, so that coming back is one cut. */
interface Glance { t: number; dur: number; weight: number; at: THREE.Vector3; size: number; /** Falling piece to follow, -1 = none. */ id: number; p: THREE.Vector3; look: THREE.Vector3; fov: number; back: { p: THREE.Vector3; look: THREE.Vector3; fov: number; roll: number } }

/** Candidate framings about the wreck: azimuth off the impact heading, elevation, and how little we like them. */
interface View { az: number; el: number; cost: number }
const VIEWS: View[] = [0.17, -0.2, 0.5, -0.5, 0.82, -0.82, 1.15, -1.15].flatMap((az) => [0.26, 0.42, 0.62, 0.86, 1.1].map((el) => ({ az, el, cost: Math.abs(az - 0.17) * 0.45 + Math.abs(el - 0.34) * 1.1 })));

export class Director {
  mode: CameraMode = 'menu';
  /** What the camera is about: shadow box, LOD and audio centre here. */
  readonly focus = new THREE.Vector3(0, 40, 0);
  tour: TourState | null = null;
  /** Which world the menu shot plays in; the game picks the matching SimView. */
  menuSpace: 'city' | 'orbit' = 'city';
  /** User preference: 0 = far chase, 1 = close chase, 2 = nose camera. */
  view = 0;
  /** Continuous shake requested by the FX module, 0..1. */
  tremor = 0;
  /** A discontinuity happened this frame (post history must be dropped). */
  cut = true;
  /** Playing back an edited run: the film picks the shots, this class only fills the gaps. */
  film: Film | null = null;
  /** 0..1: speed on screen, for streaks and wind. */
  rush = 0;
  private glance: Glance | null = null; private rested = 9; private glances = 0; private queued: { at: THREE.Vector3; size: number; dur: number; weight: number; id: number; until: number } | null = null; private sinceBoom = 9; private melt = new THREE.Vector3(); private clutter = new Clutter();
  /** 0..1: how far into slow motion the picture is. */
  private hush = 0;
  private haze = new Haze(); private hot = new THREE.Vector3(); private hotN = 0; private punch = 0; private lag = 0; private stack = 0; private lastSpeed = 0; private lens = { focus: 100, aperture: 0 };

  private probe!: Probe; private cityProbe!: CityProbe; private moonProbe!: LunarProbe; private layout: CityLayout | null = null;
  private p = new THREE.Vector3(); private look = new THREE.Vector3(); private roll = 0; private fov = 58;
  private yaw = 0; private pitch = 0; private dist = 84; private latX = 0; private latY = 0; private burn = 0; private near = 1;
  private trauma = 0; private rumble = 0; private kick = 0; private clock = 0;
  // crash state: camera in spherical coordinates about a moving anchor; az = 0 is behind the impact heading
  private anchor = new THREE.Vector3(); private heading = 0; private az = 0; private el = 0.4; private r = 110; private view_ = VIEWS[0]; private aside = false; private tripod = false; private blind = 0; private cutAge = 9; private perched = false; private over = false; private reach = 110; private side = 1; private since = 0; private waiting = 0; private dead = 0; private probeIn = 0; private wide = 0; private wideAt = new THREE.Vector3();
  private centre = new THREE.Vector3(); private weight = 0; /** The wreck lies dead out of town and the damage is being done in the city: that is where we are now. */ private gone = false;
  private legs: Leg[] = []; private wideFrom = 0; private reveals: { item: LedgerItem; t: number }[] = []; private slamAt = 0; private damage = 0; private orbitAz = 0; private restR = 300; private restH = 150; private restLook = 50;
  private menuT = 0; private menuI = 0; private dip = 1;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3(); private fwd = new THREE.Vector3(); private up = new THREE.Vector3(); private rp = new THREE.Vector3(); private q = new THREE.Quaternion(); private e = new THREE.Euler();

  constructor(private camera: THREE.PerspectiveCamera) {}

  /** New run: back to the chase camera with no memory of the last crash. */
  reset(mode: CameraMode = 'chase'): void {
    this.mode = mode; this.cut = true; this.layout = null; this.tour = this.planning = null; this.planned = false; this.glance = this.queued = null; this.rested = this.sinceBoom = 9; this.glances = this.hush = 0; this.legs = []; this.reveals = [];
    this.gone = false; this.hotN = this.core = this.trauma = this.rumble = this.kick = this.since = this.waiting = this.dead = this.weight = this.wide = this.latX = this.latY = this.burn = 0; this.aside = this.tripod = this.perched = false; this.r = 110; this.dist = 84; this.film = null; this.haze.reset(); this.rush = this.punch = this.lag = this.stack = this.lens.aperture = 0; this.menuT = 0; this.menuI = 0; this.roll = 0; this.fov = 58; this.near = 0;
  }
  /** Peaks win, repeats only nudge: a chain of blasts must not turn into a permanent earthquake. */
  addTrauma(x: number): void { this.trauma = Math.min(1, Math.max(this.trauma, x) + Math.min(this.trauma, x) * 0.25); }
  cycleView(): void { this.view = (this.view + 1) % 3; }
  private snap(): void { this.cut = true; this.near = 0; }
  /** Portrait phones see a third of the width: stand further back and open the lens a little. */
  private get tall(): number { return clamp(1.5 / this.camera.aspect, 1, 3.4); }

  update(f: FrameCtx, events: readonly SimEvent[]): void {
    const { sim, realDt: dt } = f; this.clock += dt * (0.4 + 0.6 * Math.min(1, sim.timeScale)); this.cut = false;
    this.survey(sim);
    const R = sim.rocket; this.rp.set(lerp(R.prev[0], R.pos[0], f.alpha), lerp(R.prev[1], R.pos[1], f.alpha), lerp(R.prev[2], R.pos[2], f.alpha));
    this.trauma = Math.max(0, this.trauma - dt * 1.15); this.kick = damp(this.kick, 0, 1.5, dt); this.rumble = 0;
    { // time bends: the lens leans in while it is slow and is thrown back when it lets go
      const want = sim.sinceImpact >= 0 && sim.phase !== 'settled' ? clamp((0.62 - sim.timeScale) / 0.44, 0, 1) : 0, was = this.hush; this.hush = damp(was, want, want > was ? 11 : 7, dt);
      if (was > 0.5 && this.hush <= 0.5 && !this.film) { this.kick = Math.max(this.kick, 0.42); this.addTrauma(0.3); }
    }
    this.punch = damp(this.punch, 0, 4.2, dt); this.haze.tick(f.dt); this.lens.aperture = 0;
    for (const e of events) this.react(e, f);
    if (this.mode === 'menu') this.menu(dt);
    else if (this.mode === 'tour') this.flyTour(f);
    else if (this.film && this.roll35(f)) this.rush = damp(this.rush, 0, 8, dt);
    else if (sim.phase === 'docking') this.docking(f);
    else if (sim.sinceImpact < 0) this.chase(f);
    else this.crashing(f);
    { const s = this.glance ? this.glance.at : this.focus; SUBJECT.x = s.x; SUBJECT.y = s.y; SUBJECT.z = s.z; SUBJECT.gain = this.glance ? 0.9 : this.film && sim.sinceImpact >= 0 ? 0.6 : 0; } // smoke makes way for what the shot is about
    this.apply(f);
  }
  /** One frame of an edited film. False: this stretch is shown with the live camera. */
  private roll35(f: FrameCtx): boolean {
    const F = this.film!, r = F.frame(f.sim, f.sim.step + f.alpha - 1, f.realDt, this.probe, this.haze, this.camera.aspect);
    if (!r) { if (F.fresh) { this.near = f.sim.sinceImpact < 0 ? 0 : 1; this.cut = true; if (f.sim.sinceImpact >= 0) { this.toBoom(); this.pickView(f.sim, 130, true); } } return false; }
    if (F.fresh) { this.cut = true; this.roll = 0; } this.mode = 'cinematic'; this.p.copy(r.p); this.look.copy(r.look); this.fov = r.fov * (1 + this.kick * 0.05); this.lens.focus = r.focus; this.lens.aperture = r.aperture; this.trauma *= 0.35 + 0.65 * r.shake; this.steady = r.shake;
    if (f.sim.world === 'orbit' || f.sim.phase === 'docking') this.focus.copy(this.look); else this.focus.copy(this.look).setY(Math.min(60, this.look.y)); return true;
  }
  /** How hand-held the current shot is. */
  private steady = 1;

  private survey(sim: SimView): void {
    if (this.layout !== sim.layout) { this.layout = sim.layout; this.cityProbe = new CityProbe(sim.layout); this.moonProbe = new LunarProbe(sim.layout); }
    this.probe = sim.world === 'moon' ? this.moonProbe : this.cityProbe;
  }

  private react(e: SimEvent, f: FrameCtx): void {
    switch (e.t) {
      case 'phase': if (e.phase === 'approach') this.near = -1; if (e.phase === 'crash' && this.mode === 'chase') this.mode = 'impact'; break;
      case 'impact': this.beginImpact(e.pos, e.vel); this.addTrauma(1); this.haze.puff(e.pos, 34); break;
      case 'mach': this.punch = 1; this.kick = Math.max(this.kick, 0.5); this.addTrauma(0.5 + 0.12 * Math.min(3, e.n)); break;
      case 'dock': if (e.state !== 'start') { this.addTrauma(e.state === 'failed' ? 1 : 0.35); this.kick = Math.max(this.kick, 0.3); } break;
      case 'quake': this.addTrauma(0.8); break;
      case 'visitor': this.punch = 1; this.kick = 1; this.addTrauma(0.9); break;
      case 'tli': this.punch = 1; this.addTrauma(0.6); break;
      case 'moonNudge': if (e.value >= 1) { this.addTrauma(1); this.kick = 1; this.core = 0.01; } break;
      case 'satellite': this.addTrauma(0.7); this.kick = Math.max(this.kick, 0.4); break;
      case 'airborne': this.addTrauma(0.35); break;
      case 'boom': this.sinceBoom = 0; if (this.glance && this.glance.t > 0.3) this.glance.t = 1e9; /* the player did something: show it */ this.addTrauma(1); this.kick = 1; this.haze.puff(e.pos, 34); break;
      case 'explosion': { if (e.kind === 'reactor') this.notice(f, e.pos, 150, 2.3, 9); else if (e.kind === 'tnt' && e.radius > 60) this.notice(f, e.pos, 80, 1.5, 6); if (e.radius > 9) this.haze.puff(e.pos, e.radius * 0.95); const d = this.a.fromArray(e.pos).distanceTo(this.camera.position); this.addTrauma(clamp(e.power * 0.27 * (1 - d / 360), 0, 0.7)); break; }
      case 'clusterHit': case 'slam': { const d = this.a.fromArray(e.pos).distanceTo(this.camera.position), s = e.t === 'slam' ? e.strength * 0.4 : Math.min(1, e.crushed / 10); this.addTrauma(clamp(s * (1 - d / 380), 0, 0.5)); break; }
      case 'clusterEnd': this.haze.puff([e.pos[0], 14, e.pos[2]], 38); break;
      case 'meltdown': this.melt.fromArray(e.pos); break;
      case 'silo': if (e.state === 'launch') this.notice(f, e.pos, 62, 1.9, 8); break;
      case 'cluster': if (e.cells >= 90 && f.sim.sinceImpact >= 0 && Math.hypot(e.pos[0] - f.sim.rocket.pos[0], e.pos[2] - f.sim.rocket.pos[2]) > 170) this.notice(f, e.pos, clamp(20 + e.cells * 0.16, 40, 85), 1.7, 4, e.id); else if (e.cells >= 24 && f.sim.sinceImpact >= 0) { this.wide = Math.max(this.wide, clamp(1.6 + e.cells / 90, 1.8, 3.4)); this.wideAt.fromArray(e.pos); } break;
      case 'damage': if (f.sim.sinceImpact >= 0) { const w = Math.sqrt(e.add); if (!this.gone && e.add > 1e7 && !f.sim.rocket.live && f.sim.world === 'city' && remote(this.rp) && Math.hypot(e.pos[0] - this.rp.x, e.pos[2] - this.rp.z) > FAR) { this.gone = true; this.weight = 0; }
        const ship = f.sim.rocket.pos; if (!this.gone && f.sim.world === 'city' && e.add > 1e6 && Math.hypot(e.pos[0] - ship[0], e.pos[2] - ship[2]) > 150) { // a fortune burning somewhere else deserves a look
          this.hotN += e.add; this.hot.lerp(this.a.fromArray(e.pos), e.add / this.hotN); if (this.hotN > 2.5e8 && !this.glance) { if (!f.sim.boomReady && this.sinceBoom > 1) this.notice(f, this.hot, 95, 1.9, 5); this.hotN = 0; } } // but not while the crashbreaker waits for its moment, and not in place of its bang
        this.weight = this.weight * 0.999 + w; this.centre.lerp(this.a.fromArray(e.pos), w / this.weight); } break;
    }
  }

  // ── Elsewhere ────────────────────────────────────────────────────────────────────────────────
  /** Is this much of a spectacle already well in the picture? */
  private inFrame(sim: SimView, at: THREE.Vector3, size: number): boolean {
    const c = this.camera, d = c.position.distanceTo(at), v = this.a.copy(at).project(c); if (v.z > 1 || Math.abs(v.x) > 0.62 || Math.abs(v.y) > 0.62 || d > size * 3.6) return false;
    return this.probe.ray(sim, c.position.x, c.position.y, c.position.z, at.x, at.y, at.z) * d > d - size * 0.8;
  }
  /** Something big happens away from the wreck. Take a short look if it is worth it: letterboxed, one clean frame, then straight back. Aftertouch goes on meanwhile, so if at all possible the wreck stays in the foreground. */
  private notice(f: FrameCtx, pos: Vec3 | THREE.Vector3, size: number, dur: number, weight: number, id = -1): void {
    const { sim } = f; if (this.film || this.mode === 'tour' || this.mode === 'menu' || sim.world !== 'city' || sim.sinceImpact < 0 || sim.doom || sim.phase === 'settled') return;
    const G = this.glance, gx = pos instanceof THREE.Vector3 ? pos.x : pos[0], gz = pos instanceof THREE.Vector3 ? pos.z : pos[2];
    if (G && G.t <= G.dur && Math.hypot(G.at.x - gx, G.at.z - gz) < G.size * 1.2 && (weight <= G.weight || size <= G.size)) { if (weight > G.weight) { G.weight = weight; G.dur = Math.max(G.dur, G.t + dur); } return; } // the camera is on it already: no second look at the same ruin
    if (weight >= 8 && (this.glance ? weight <= this.glance.weight : this.sinceBoom < 1)) { this.queued = { at: pos instanceof THREE.Vector3 ? pos.clone() : new THREE.Vector3().fromArray(pos), size, dur, weight, id, until: sim.time + 1.5 }; return; } // one thing at a time: it gets its look in a moment
    if (this.glance ? weight <= this.glance.weight : weight < 8 && (this.rested < 2.8 || this.since < 1.4 || this.glances >= 6)) return;
    const at = pos instanceof THREE.Vector3 ? pos.clone() : new THREE.Vector3().fromArray(pos), aim = at.clone().setY(clamp(at.y, 8, 90) + (id < 0 ? size * 0.3 : 0)); if (!this.glance && this.inFrame(sim, aim, size)) return;
    const W = this.rp, home = Math.atan2(W.x - at.x, W.z - at.z), away = Math.hypot(W.x - at.x, W.z - at.z), p = new THREE.Vector3(), best = { s: -1.6, p: new THREE.Vector3(), share: false };
    const offer = (like: number, share: boolean) => {
      if (like <= best.s || p.y < 5 || (sim.world === 'city' && behindSprawl(p, aim)) || this.probe.roof(sim, p.x, p.y, p.z, 9) > -Infinity) return; const d = p.distanceTo(aim); if (d < size * 1.15 + 30 || this.probe.ray(sim, p.x, p.y, p.z, aim.x, aim.y, aim.z) * d < d - size * 0.55 - 10) return;
      let s = like - Math.min(1.5, this.haze.along(p, aim)); if (share && this.probe.ray(sim, p.x, p.y, p.z, W.x, W.y + 4, W.z) < 0.93) s -= 0.7; if (s > best.s) { best.s = s; best.p.copy(p); best.share = share; }
    };
    const tall = 0.7 + 0.3 * this.tall;
    if (away > size * 0.8 && away < (weight === 8 ? 250 : 560)) for (const el of [0.3, 0.46, 0.66, 0.92]) for (const az of [0.4, -0.4, 0.6, -0.6, 0.85, -0.85]) for (const D of [62, 95, 140]) { const a = home + az; p.set(W.x + Math.sin(a) * Math.cos(el) * D * tall, Math.max(W.y, 3) + 5 + Math.sin(el) * D * tall, W.z + Math.cos(a) * Math.cos(el) * D * tall); offer(1.1 - Math.abs(Math.abs(az) - 0.4) * 0.6 - Math.abs(el - 0.42) * 0.6 - D * 0.001, true); }
    for (const R of [size * 2 + 60, size * 2.8 + 90]) for (const el of [0.22, 0.38, 0.6, 0.85]) for (let k = 0; k < 14; k++) { const a = home + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 0.44, d = R * tall; p.set(at.x + Math.sin(a) * Math.cos(el) * d, 8 + Math.sin(el) * d, at.z + Math.cos(a) * Math.cos(el) * d); offer(0.45 - Math.abs(wrap(a - home)) * 0.22 - Math.abs(el - 0.38) * 0.5 - (R > size * 2 + 61 ? 0.15 : 0), false); }
    if (best.s <= -1.6) return; const d = best.p.distanceTo(aim), back = this.glance ? this.glance.back : { p: this.p.clone(), look: this.look.clone(), fov: this.fov, roll: this.roll };
    this.glance = { t: 0, dur, weight, at: aim, size, id, p: best.p, look: aim.clone(), fov: clamp(((2 * Math.atan((size * (best.share ? 1.15 : 1.05)) / d) * 180) / Math.PI) * (this.camera.aspect < 1 ? 1.4 : 1), 22, 60), back }; this.glances++; this.snap(); this.near = 1;
  }
  /** The crash camera, and whatever briefly deserves the picture more. */
  private crashing(f: FrameCtx): void {
    const { sim, realDt: dt } = f; this.sinceBoom += dt; this.hotN *= Math.exp(-0.9 * dt); const Q = this.queued; if (Q && !this.glance && this.sinceBoom >= 1) { this.queued = null; if (sim.time < Q.until) this.notice(f, Q.at, Q.size, Q.dur, Q.weight, Q.id); }
    let G = this.glance; if (!G) this.rested += dt; else { this.p.copy(G.back.p); this.look.copy(G.back.look); this.fov = G.back.fov; this.roll = G.back.roll; }
    const cut = this.cut; this.crash(f); if (sim.meltdownIn >= 0 && sim.meltdownIn < 0.4 * Math.max(0.16, sim.timeScale) && !(G && G.weight >= 9)) { this.notice(f, this.melt, 150, 2.6, 9); G = this.glance; } if (!G) return;
    if (G.t > G.dur || sim.phase === 'settled' || sim.doom) { this.glance = null; this.rested = 0; this.snap(); this.near = 1; return; } // the picture underneath never stopped
    if (G.t > 0) this.cut = cut; G.t += dt; const B = G.back; B.p.copy(this.p); B.look.copy(this.look); B.fov = this.fov; B.roll = this.roll;
    if (G.id >= 0) for (const c of sim.clusters) if (c.id === G.id && !c.done) G.at.set(c.pos[0], Math.max(8, c.pos[1]), c.pos[2]);
    G.look.lerp(G.at, 1 - Math.exp(-5 * dt)); G.p.addScaledVector(this.c.copy(G.look).sub(G.p).normalize(), G.size * 0.07 * dt); this.p.copy(G.p); this.look.copy(G.look); this.fov = G.fov * (1 - 0.05 * Math.min(1, G.t / G.dur)); this.roll = 0; this.focus.copy(G.at).setY(Math.min(60, G.at.y));
  }

  // ── Chase ────────────────────────────────────────────────────────────────────────────────────
  private chase(f: FrameCtx): void {
    const { sim, realDt: dt } = f, R = sim.rocket, orbit = sim.world === 'orbit', moon = sim.world === 'moon', air = !orbit && !moon, stack = sim.docked ? 1 : 0;
    if (this.near <= 0) { // first frame of a run, or the cut hidden inside the whiteout
      if (this.near < 0 || this.clock > 0) this.snap(); this.yaw = R.yaw; this.pitch = R.pitch; this.roll = 0; this.latX = this.latY = this.lag = 0; this.lastSpeed = R.speed; this.stack = stack; this.near = 1; this.mode = 'chase';
    }
    if (this.mode === 'impact') { this.sideShot(dt); this.waiting += dt; if (this.waiting > 0.9) { this.mode = 'chase'; this.aside = false; this.snap(); } return; }
    this.waiting = 0;
    const k = orbit ? 3.4 : 4.2; this.yaw += wrap(R.yaw - this.yaw) * (1 - Math.exp(-k * dt)); this.pitch = damp(this.pitch, R.pitch, k, dt); this.roll = damp(this.roll, R.roll * 0.32, 4, dt);
    this.burn = damp(this.burn, R.burning ? 1 : 0, R.burning ? 3.2 : 1.8, dt); this.stack = damp(this.stack, stack, 1.6, dt);
    // Speed on screen: 0 at a coast, 1 at the top speed of a full burn.
    const lo = air ? APPROACH.SPEED : orbit ? ORBIT.SPEED : LUNAR.SPEED, hi = air ? APPROACH.BURN_SPEED : orbit ? ORBIT.BURN_SPEED : LUNAR.BURN_SPEED, u = clamp((R.speed - lo * 1.06) / (hi - lo * 1.06), 0, 1.25), fast = Math.pow(u, 0.75);
    this.rush = damp(this.rush, fast * (orbit ? 0.75 : 1), 6, dt);
    // The camera is left behind when the engine lights and has to catch up.
    const push = dt > 0 ? clamp((R.speed - this.lastSpeed) / Math.max(dt * Math.max(0.05, sim.timeScale), 1e-3), -200, 420) : 0; this.lastSpeed = R.speed; this.lag = damp(this.lag, push * 0.062, push > 0 ? 5 : 2, dt);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch), fwd = this.fwd.set(-sy * cp, sp, -cy * cp), up = this.up.set(sy * sp, cp, cy * sp);
    // Lateral lag: the rocket leads the frame into the turn instead of being glued to the centre.
    const swing = 1 + 0.6 * this.stack; this.latX = damp(this.latX, clamp((R.vel[0] * cy - R.vel[2] * sy) * 0.13, -13, 13) * swing, 2.6, dt); this.latY = damp(this.latY, clamp((R.vel[0] * up.x + R.vel[1] * up.y + R.vel[2] * up.z) * 0.1, -7, 7) * swing, 2.6, dt);
    // Faster = wider and closer, so the ship keeps its size while the world opens up around it. With eighty metres of ring in front: further back and higher.
    const close = this.view === 1, nose = this.view === 2, big = this.stack; this.fov = damp(this.fov, 55 + (orbit ? 3 : 0) + fast * (orbit ? 15 : 25) + big * 4 * (1 - fast) + this.kick * 4 + this.punch * 7, this.punch > 0.5 ? 12 : 3.2, dt);
    const keep = Math.tan(rad(27.5)) / Math.tan(rad(clamp(this.fov, 55, 84) / 2)), ring = 118 * (0.6 + 0.4 * this.tall); this.dist = damp(this.dist, lerp((close ? 52 : 68) + this.burn * 6, ring, big) * lerp(1, keep, 0.85 * Math.min(1, fast * 1.4)) + this.kick * 8, 3.5, dt);
    const D = this.dist + this.lag, H = lerp(close ? 12.5 : 17.5, moon ? 26 : 34, big) * lerp(1, 0.78, fast), p = this.p;
    if (nose) p.copy(this.rp).addScaledVector(fwd, big > 0.5 ? 40 : 27).addScaledVector(up, 1.5);
    else {
      p.copy(this.rp).addScaledVector(fwd, -D).addScaledVector(up, H - this.latY); p.x -= cy * this.latX; p.z += sy * this.latX;
      if (!orbit && p.y < 420) { const y0 = this.rp.y + 3, t = this.probe.ray(sim, this.rp.x, y0, this.rp.z, p.x, p.y, p.z); if (t < 1 && !moon) p.lerp(this.a.copy(this.rp).setY(y0), 1 - Math.max(0.28, t - 0.05)); if (moon) for (let q = 0.5; q <= 1.01; q += 0.25) { const g = lunarHeight(sim.layout.lunar, lerp(this.rp.x, p.x, q), lerp(this.rp.z, p.z, q)) + 7; if (p.y < g) p.y = g; } p.y = Math.max(p.y, 4); }
    }
    this.look.copy(p).addScaledVector(fwd, 600); this.look.addScaledVector(up, (orbit ? -18 : moon ? -40 : -26) - big * 26); // a touch below the axis so the impact point sits mid-frame
    // Buffeting: worst right at the speed of sound, then a hard steady rattle that grows with Mach.
    const M = air ? R.speed / MACH1 : 0, bump = Math.exp(-(((M - 0.99) / 0.09) ** 2)) * (R.burning ? 0.5 : 0.25); this.rumble = R.heat * R.heat * 0.85 + this.burn * 0.12 + bump + (air ? 0.62 * fast * fast : 0.14 * fast) + this.punch * 0.8;
    // Shadows/LOD care about where we are going, not where we are.
    if (orbit || moon) this.focus.copy(this.rp); else { const t = Math.min(2600, fwd.y < -0.02 ? (this.rp.y - 20) / -fwd.y : 900); this.focus.copy(this.rp).addScaledVector(fwd, t); this.focus.set(clamp(this.focus.x, -520, 520), 20, clamp(this.focus.z, -420, 470)); }
    if (air && !this.film && this.rp.y < 700 + R.speed * 0.3 && !nose) this.maybeCutToSide(sim);
  }

  /** The docking mini-game: over the shoulder, port in the middle, drifting out to the side at the end so that the gap can be judged. */
  private docking(f: FrameCtx): void {
    const { sim, realDt: dt } = f, R = sim.rocket, d = sim.dock, gap = d ? d.distance : 0, port = this.a.copy(this.rp); port.z -= ROCKET.LENGTH / 2 + gap; const s = this.layout!.satellites.find((q) => q.ring), wideR = s?.ring?.R ?? 36;
    if (this.near <= 0 || this.mode !== 'chase') { this.near = 1; this.mode = 'chase'; if (this.near < 0) this.snap(); }
    const last = 1 - smooth(gap, 4, 70), back = lerp(58, 46, last) * (0.75 + 0.25 * this.tall), want = this.b.set(this.rp.x + lerp(9, 27, last), this.rp.y + lerp(13, 12, last), this.rp.z + back), K = 2.2; void R;
    this.p.x = damp(this.p.x, want.x, K, dt); this.p.y = damp(this.p.y, want.y, K, dt); this.p.z = damp(this.p.z, want.z, 7, dt); const t = this.c.copy(port).lerp(this.rp, 0.3 * last); t.z -= 6 + wideR * 0.2;
    if (this.cut) this.look.copy(t); else { this.look.x = damp(this.look.x, t.x, 3, dt); this.look.y = damp(this.look.y, t.y, 3, dt); this.look.z = damp(this.look.z, t.z, 6, dt); }
    this.fov = damp(this.fov, 50 + 8 * last, 2, dt); this.roll = damp(this.roll, 0, 3, dt); this.dist = damp(this.dist, 90, 2, dt); this.rush = damp(this.rush, 0, 4, dt); this.focus.copy(this.rp); this.yaw = R.yaw; this.pitch = R.pitch; this.lastSpeed = R.speed; this.lag = this.latX = this.latY = 0; this.rumble = d && d.closing > d.closingMax ? 0.12 : 0.02;
  }

  /** Time to contact along the current velocity; under a quarter second, jump to a low side angle if one has a clean view. */
  private maybeCutToSide(sim: SimView): void {
    const R = sim.rocket, v = this.a.fromArray(R.vel), sp = v.length(); if (sp < 60) return;
    const T = 0.62, n = this.b.copy(this.rp).addScaledVector(v, 20 / sp), e = this.c.copy(n).addScaledVector(v, T);
    let t = this.probe.ray(sim, n.x, n.y, n.z, e.x, e.y, e.z); if (e.y < 0) t = Math.min(t, n.y / (n.y - e.y)); if (t * T > 0.27) return;
    const hit = n.addScaledVector(v, t * T), yaw = Math.atan2(-v.x, -v.z); let best = -1e9; this.clutter.survey(sim.layout, sim, hit); const back = v.multiplyScalar(-1 / sp).clone(), cam = new THREE.Vector3(), pick = new THREE.Vector3();
    for (const s of [-1, 1]) for (const az of [62, 82, 44, 104]) for (const d of [88, 120, 64]) {
      const a = yaw + s * rad(az), dd = d * (0.6 + 0.4 * this.tall); cam.set(hit.x + Math.sin(a) * dd, 0, hit.z + Math.cos(a) * dd); cam.y = Math.max(5 + land(cam.x, cam.z), hit.y * 0.72 + 5);
      if ((sim.world === 'city' && behindSprawl(cam, hit)) || this.probe.roof(sim, cam.x, cam.y, cam.z, 4) > -Infinity) continue;
      if (this.probe.ray(sim, cam.x, cam.y, cam.z, hit.x + back.x * 9, hit.y + back.y * 9 + 1, hit.z + back.z * 9) < 0.97) continue;
      if (this.probe.ray(sim, cam.x, cam.y, cam.z, hit.x + back.x * 55, hit.y + back.y * 55, hit.z + back.z * 55) < 0.99) continue;
      const wide = Math.tan(rad(26)) * this.camera.aspect; let junk = cam.y < 11 ? this.clutter.inTheWay(cam, hit) : 0; if (junk > 2.5) continue; // no hedges, no lamp posts, no buses in the first few metres
      junk += this.clutter.foreground(cam, hit, wide) * 1.6; for (const w of [-0.55, 0.55]) { const x = hit.x - cam.x, z = hit.z - cam.z, k = 48 / dd; junk += (1 - this.probe.ray(sim, cam.x, cam.y, cam.z, cam.x + (x + z * w * wide) * k, cam.y + 2, cam.z + (z - x * w * wide) * k)) * 0.8; } // nor the blank side of a house along the edge of the frame
      const vx = hit.x - cam.x, vz = hit.z - cam.z, score = (vx * SUN_DIR.x + vz * SUN_DIR.z) / dd - Math.abs(az - 62) / 90 - Math.abs(d - 88) / 90 - junk * 0.8; // backlit smoke and rim light win
      if (score > best) { best = score; this.side = s; pick.copy(cam); }
    }
    if (best < -1e8) return;
    this.mode = 'impact'; this.aside = true; this.waiting = 0; this.p.copy(pick); this.anchor.copy(hit); this.heading = yaw; this.look.copy(hit).addScaledVector(back, 14); this.fov = 52; this.roll = 0; this.snap(); this.near = 1;
  }
  private sideShot(dt: number): void { this.look.lerp(this.anchor, 1 - Math.exp(-3 * dt)); this.focus.copy(this.anchor); this.rumble = 0.25; }

  // ── Crash ────────────────────────────────────────────────────────────────────────────────────
  private beginImpact(pos: Vec3, vel: Vec3): void {
    const h = Math.hypot(vel[0], vel[2]); this.heading = h > 5 ? Math.atan2(-vel[0], -vel[2]) : this.yaw;
    this.anchor.fromArray(pos); this.centre.copy(this.anchor); this.weight = 1; this.gone = false; this.since = 0; this.dead = 0; this.probeIn = 0; this.view_ = VIEWS[0]; this.kick = 0.35;
    this.tripod = this.aside; this.aside = false; this.blind = 0; this.cutAge = 0; this.mode = 'impact';
    if (!this.tripod) { this.p.copy(this.camera.position); this.reach = 110; } this.toBoom();
  }
  /** Re-express the current camera position as a boom about the anchor. */
  private toBoom(): void {
    const d = this.a.copy(this.p).sub(this.anchor), l = d.length(); this.r = this.reach = clamp(l, 45, 230); this.el = Math.asin(clamp(d.y / Math.max(1, l), -0.2, 1)); this.az = wrap(Math.atan2(d.x, d.z) - this.heading); if (Math.abs(this.az) > 0.2) this.side = Math.sign(this.az);
  }

  private crash(f: FrameCtx): void {
    const { sim, realDt: dt } = f, R = sim.rocket; this.since += dt; if (this.since > 1.5 && this.mode === 'impact') this.mode = 'cinematic'; this.rush = damp(this.rush, 0, 10, dt);
    if (this.core > 0) { this.coreShot(sim, dt); return; }
    // Eighty metres of ring rolling down the avenue beat anything the rocket could be doing.
    let wheel: SimView['bodies'][number] | null = null; if (sim.docked && !this.tripod) for (const b of sim.bodies) if (b.kind === 'ring' && !b.asleep && !b.hidden && b.vel[0] ** 2 + b.vel[2] ** 2 > 30) wheel = b;
    if (wheel) this.rp.set(lerp(wheel.prev[0], wheel.pos[0], f.alpha), Math.max(18, lerp(wheel.prev[1], wheel.pos[1], f.alpha) * 0.8), lerp(wheel.prev[2], wheel.pos[2], f.alpha));
    const slow = sim.timeScale < 0.6, v = this.a.fromArray(wheel ? wheel.vel : R.vel), speed = v.length(); this.dead = R.live || wheel ? 0 : this.dead + dt;
    // Anchor: the live wreck, then the centre of the damage. During slow-mo hold on the hit point so the blast is the subject.
    if (this.gone && !wheel) { this.rp.copy(this.centre); if (this.anchor.distanceTo(this.rp) > FAR * 0.8) { this.tripod = false; /* one clean cut, no swish across the bay */ this.anchor.copy(this.rp); this.pickView(sim, 156, true); this.snap(); this.near = 1; } }
    const target = this.b.copy(this.rp).addScaledVector(v, R.live || wheel ? 0.02 + 0.2 * Math.min(1, sim.timeScale) ** 2 : 0); target.y = Math.max(3, target.y + 3);
    if (this.dead > 0.4 && Math.hypot(this.centre.x - this.rp.x, this.centre.z - this.rp.z) < FAR) target.lerp(this.centre, smooth(this.dead, 0.4, 2.2) * 0.65);
    let radius = (wheel ? 128 : 86) * (1 - 0.1 * this.hush) + Math.min(70, speed * 0.7) + this.kick * 60 + smooth(this.dead, 0.3, 3) * 70, rate = slow ? 1.4 : 5;
    if (this.wide > 0 && !wheel) { // a tower is going over: step back and share the frame with it
      this.wide -= dt; const w = smooth(this.wide, 0, 0.9); let big: SimView['clusters'][number] | null = null; for (const c of sim.clusters) if (!c.done && (!big || c.cells.length > big.cells.length)) big = c;
      if (big) this.wideAt.fromArray(big.pos); target.lerp(this.wideAt, 0.42 * w); radius += (45 + target.distanceTo(this.rp) * 1.1) * w; rate = lerp(rate, 2, w);
    }
    this.anchor.x = damp(this.anchor.x, target.x, rate, dt); this.anchor.y = damp(this.anchor.y, target.y, rate * 0.8, dt); this.anchor.z = damp(this.anchor.z, target.z, rate, dt);
    this.look.copy(this.anchor); this.look.y += 5 + this.r * 0.03; this.roll = damp(this.roll, 0, 3, dt); this.focus.copy(this.anchor).setY(Math.min(60, this.anchor.y)); this.cutAge += dt;
    if (this.tripod) { // the low side angle was picked for this blast: hold it, creeping sideways, for as long as it can see the wreck
      const A = this.anchor, d = this.a.copy(this.p).sub(A), far = d.length(), seen = this.probe.ray(sim, this.p.x, this.p.y, this.p.z, A.x, A.y, A.z); this.blind = seen > 1 - 26 / far ? 0 : this.blind + dt;
      this.p.addScaledVector(this.c.set(d.z, 0, -d.x).normalize(), -this.side * 5 * dt).addScaledVector(d.setY(0).normalize(), 7 * dt); this.p.y = Math.max(this.p.y, land(this.p.x, this.p.z) + 4); this.fov = damp(this.fov, clamp(5600 / far, 34, 62) * (1 - 0.17 * this.hush) + this.kick * 10, 3, dt);
      const inside = this.probe.roof(sim, this.p.x, this.p.y, this.p.z, 3) > -Infinity; if (this.since < 3.2 && this.blind < 0.3 && far < 230 && !inside) return;
      this.toBoom(); if (this.pickView(sim, radius, true) || inside || far > 420) this.tripod = false; return;
    }
    if ((this.probeIn -= dt) <= 0) { this.probeIn = 0.1; this.pickView(sim, radius, this.since < 0.05); }
    // Steering must read on screen: whatever the city allows, the camera stays within 66 degrees of the impact heading.
    const V = this.view_, azT = this.side * V.az + (R.live ? 0 : this.side * Math.min(1.1, this.dead * 0.09)); this.az = wrap(this.az + wrap(azT - this.az) * (1 - Math.exp(-1.7 * dt)));
    this.r = damp(this.r, radius * (0.72 + 0.28 * this.tall), 2, dt); this.el = damp(this.el, V.el, V.el > this.el ? 3 : 1.4, dt); this.fov = damp(this.fov, 51 + this.kick * 16 - 10 * this.hush, this.kick > 0.35 ? 9 : 4, dt);
    // Third-person collision: slide in along the boom when a wall is in the way, ease back out when it is not. Boxed in: hold still, then cut.
    const free = this.boom(sim, this.heading + this.az, this.el, this.r, this.perched);
    if (free < 38 || this.over !== this.perched) { if (this.cutAge > 1.1) this.pickView(sim, radius, true); return; }
    this.reach = free < this.reach ? damp(this.reach, free, 14, dt) : damp(this.reach, free, 2.2, dt); this.place();
  }
  private core = 0;
  /** The power core is going: get away from it, keep the horizon in the picture. */
  private coreShot(sim: SimView, dt: number): void {
    const L = sim.layout.lunar, c = L.targets[L.core]; if (this.core < 0.02) { this.az = Math.atan2(this.p.x - c.x, this.p.z - c.z); this.r = 330; this.snap(); this.near = 1; } this.core += dt;
    const r = this.r + 330 * (1 - Math.exp(-this.core * 0.6)), a = this.az + this.core * 0.03; this.anchor.set(c.x, c.y + c.r + 20, c.z); this.p.set(c.x + Math.sin(a) * r, 0, c.z + Math.cos(a) * r); this.p.y = Math.max(lunarHeight(L, this.p.x, this.p.z) + 40, 70 + r * 0.16);
    this.look.copy(this.anchor); this.look.y += r * 0.08; this.fov = damp(this.fov, 54, 3, dt); this.focus.copy(this.anchor); this.rumble = 0.5 * Math.exp(-this.core * 0.5); this.mode = 'cinematic';
  }
  private place(): void { const a = this.heading + this.az, c = Math.cos(this.el) * this.reach, A = this.anchor; this.p.set(A.x + Math.sin(a) * c, A.y + Math.sin(this.el) * this.reach, A.z + Math.cos(a) * c); }

  /** How far a boom of length r can extend from the wreck in this direction. The building the wreck sits in does not count, a second one does. */
  private open(sim: SimView, a: number, el: number, r: number): number {
    const A = this.anchor, c = Math.cos(el), dx = Math.sin(a) * c, dy = Math.sin(el), dz = Math.cos(a) * c, L = r + 6; let k = 9;
    while (k < 54 && this.probe.roof(sim, A.x + dx * k, A.y + dy * k, A.z + dz * k, 2) > -Infinity) k += 6; if (k >= 54 || k >= r) return 0;
    const hit = this.probe.ray(sim, A.x + dx * k, A.y + dy * k, A.z + dz * k, A.x + dx * L, A.y + dy * L, A.z + dz * L); return hit >= 1 ? r : k + hit * (L - k) - 6;
  }
  /** Usable boom length. With no clear view down in the canyons, a perch above the roofs counts too (sets `over`): the city, the smoke and the labels still tell the story. */
  private boom(sim: SimView, a: number, el: number, r: number, stay = false): number {
    const A = this.anchor, c = Math.cos(el) * r, x = A.x + Math.sin(a) * c, y = A.y + Math.sin(el) * r, z = A.z + Math.cos(a) * c, perch = () => this.probe.roof(sim, x, y, z, 8) === -Infinity && this.probe.ray(sim, x, y, z, A.x, A.y, A.z) * r > 48;
    this.over = false; if (stay && perch()) { this.over = true; return r; }
    const o = this.open(sim, a, el, r); if (o >= Math.max(42, r * 0.5)) return o; if (!stay && perch()) { this.over = true; return r; } return o;
  }
  /** Choose the framing with the most open air, near where we already are. Swing there if we can, cut if there is a wall between. False = nothing usable. */
  private pickView(sim: SimView, radius: number, cut = false): boolean {
    const want = radius * (0.72 + 0.28 * this.tall); let best = this.view_, over = this.perched;
    const rate = (v: View, stay = false) => { const o = this.boom(sim, this.heading + this.side * v.az, v.el, want, stay); if (o < 42) return 9; const a = this.heading + this.side * v.az, c = Math.cos(v.el) * o, A = this.anchor; return v.cost + (this.over ? 1.2 : Math.max(0, 0.85 - o / want) * 2.4) + Math.min(1.6, this.haze.along(this.b.set(A.x + Math.sin(a) * c, A.y + Math.sin(v.el) * o, A.z + Math.cos(a) * c), A) * 0.9); };
    let score = cut ? 8 : rate(best, this.perched) - 0.3;
    for (const v of VIEWS) { const s = rate(v) + (cut ? 0 : (Math.abs(wrap(this.side * v.az - this.az)) + Math.abs(v.el - this.el)) * 0.22 + (this.over !== this.perched ? 0.5 : 0)); if (s < score) { score = s; best = v; over = this.over; } }
    if (cut && score >= 8) return false; if (!cut && over !== this.perched && this.cutAge < 1.8) return true;
    cut ||= over !== this.perched; this.view_ = best;
    if (cut) { this.perched = over; this.az = this.side * best.az; this.el = best.el; this.r = want; this.reach = this.boom(sim, this.heading + this.az, this.el, want, over); this.cutAge = 0; this.place(); this.snap(); this.near = 1; }
    return true;
  }

  // ── Tally tour ───────────────────────────────────────────────────────────────────────────────
  /** Plan the round of the wreckage: a handful of drone shots, hard cuts between them. `short` keeps only the closing one, for clips. */
  startTour(sim: SimView, short = false): TourState { const g = short ? this.tourPlan(sim, true) : (this.planning ?? this.tourPlan(sim, false)); this.planning = null; for (;;) { const r = g.next(); if (r.done) return r.value; } }
  /** Looking for good angles takes a while: do it bit by bit while the dust settles, at most `ms` per frame. */
  prepareTour(sim: SimView, ms: number): void { const t = performance.now(); this.planning ??= this.tourPlan(sim, false); while (!this.planned && performance.now() - t < ms) this.planned = this.planning.next().value === true; }
  private planning: Generator<boolean, TourState> | null = null; private planned = false;
  /** Yields false after each slice of work, true once when all that is left is to roll the cameras. */
  private *tourPlan(sim: SimView, short: boolean): Generator<boolean, TourState> {
    this.survey(sim); this.planned = false; this.brief = short; const earthly = [...sim.ledger.values()].filter((i) => i.kind !== 'satellite' && i.kind !== 'airborne' && i.kind !== 'bonus' && i.value > 0);
    const score = (i: LedgerItem) => Math.log10(i.value + 1) + (i.hero ? 2.2 : 0) + (i.kind === 'donut' ? 4 : 0) + (i.kind === 'vehicle' ? 1.6 : i.kind === 'prop' ? 2.1 : 0) - this.a.fromArray(i.pos).distanceTo(this.centre) / 260;
    const cap: Record<string, number> = short ? { structure: 3, vehicle: 1, donut: 1 } : { structure: 6, vehicle: 4, prop: 2, donut: 1 }, seen = new Map<string, number>(), chosen: LedgerItem[] = [];
    for (const i of earthly.sort((x, y) => score(y) - score(x) || (x.key < y.key ? -1 : 1))) {
      const n = seen.get(i.label) ?? 0; if ((cap[i.kind] ?? 0) <= 0 || n >= 1) continue; // one label per joke
      seen.set(i.label, n + 1); cap[i.kind]--; chosen.push(i); if (chosen.length >= (short ? 4 : 12)) break;
    }
    const P = (i: LedgerItem) => new THREE.Vector3(i.pos[0], Math.min(i.pos[1], 70), i.pos[2]), legs: Leg[] = [], reveals: Director['reveals'] = []; let t = 0;
    const moon = sim.world === 'moon'; // up there most of what was hit hung in the sky and is gone: show the neighbourhood
    if (!short) {
      // Greedy grouping by proximity, biggest first; each group gets one arcing shot.
      const groups: { c: THREE.Vector3; items: LedgerItem[] }[] = []; for (const i of chosen) { const p = P(i), g = groups.find((k) => k.c.distanceTo(p) < 110 && k.items.length < 5); if (g) { g.items.push(i); g.c.lerp(p, 1 / g.items.length); } else if (groups.length < 4) groups.push({ c: p, items: [i] }); }
      const order: typeof groups = []; let at = this.p.clone(); const left = [...groups]; while (left.length) { left.sort((x, y) => x.c.distanceTo(at) - y.c.distanceTo(at)); const g = left.shift()!; order.push(g); at = g.c; }
      let from = Math.atan2(this.p.x - (order[0]?.c.x ?? 0), this.p.z - (order[0]?.c.z ?? 0));
      for (const g of order) {
        const spread = Math.max(...g.items.map((i) => P(i).distanceTo(g.c))), solid = g.items.some((i) => i.kind === 'structure'); let best: { s: number; az: number; el: number; R: number } | null = null;
        for (const R0 of [1, 1.4]) for (let k = 0; k < 16; k++) for (const el of moon ? [0.24, 0.34, 0.46, 0.64, 0.9] : [0.46, 0.64, 0.82, 1, 1.2]) {
          if (!short) yield false; let left = 3;
          const R = clamp(spread * 1.3 + (solid ? 84 : 46), 58, 170) * R0 * (moon ? 1.8 : 1) * (0.7 + 0.3 * this.tall), az = from + (k * Math.PI) / 8; let s = -Math.abs(wrap(az - from)) * 0.12 - Math.abs(el - (moon ? 0.34 : 0.74)) * 0.7 - (R0 - 1) * 0.8;
          for (const da of [0, -LEG_ARC, LEG_ARC]) { if (best && s + left-- + 0.4 < best.s) { s = -1e9; break; } // cannot win any more. The whole arc has to work: open air around the lens, eyes on the goods, no smoke in between
            const p = legAt(g.c, az + da, el, R, this.a); if (this.probe.roof(sim, p.x, p.y, p.z, 12) > -Infinity) { s = -1e9; break; }
            for (let q = 0; q < 8; q++) if (this.probe.roof(sim, p.x + Math.sin(q * 0.785) * 42, p.y, p.z + Math.cos(q * 0.785) * 42, 0) > -Infinity) s -= 0.12;
            let vis = 0; for (const i of g.items) if (this.probe.ray(sim, p.x, p.y, p.z, i.pos[0], i.pos[1] + 2, i.pos[2]) > 0.86) vis++; s += vis / g.items.length - this.haze.along(p, g.c) * 1.3 - this.covered(sim, p, g.c) * 2;
          }
          s -= (Math.sin(az) * SUN_DIR.x + Math.cos(az) * SUN_DIR.z) * 0.4; if (!best || s > best.s) best = { s, az, el, R };
        }
        if (!best || best.s < -5) continue; const dur = 0.95 + g.items.length * 0.5, dir = legs.length % 2 ? -1 : 1; legs.push({ t0: t, t1: t + dur, c: g.c, az: best.az, el: best.el, R: best.R, dir, fov: 44 }); from = best.az + 1.3;
        g.items.forEach((i, n) => reveals.push({ item: i, t: t + 0.18 + n * ((dur - 0.55) / g.items.length) })); t += dur;
      }
      const k = Math.min(1, 9 / Math.max(t, 1)); for (const l of legs) { l.t0 *= k; l.t1 *= k; } for (const r of reveals) r.t *= k; t *= k; // players have a finite attention span
    }
    if (!short) yield true;
    // Finish wide with the sunset behind the smoke.
    const c = this.weight > 0 ? this.centre : this.anchor, reach = clamp(150 + Math.max(0, ...chosen.map((i) => P(i).distanceTo(c))) * 1.1, 240, 380) * (0.75 + 0.25 * this.tall), wideDur = short ? CLIP_TOUR.seconds : 2.3;
    this.finale(sim, c, reach); if (short) chosen.forEach((i, n) => reveals.push({ item: i, t: 0.12 + n * 0.16 }));
    this.legs = legs; this.wideFrom = t; this.reveals = reveals.sort((x, y) => x.t - y.t); this.damage = sim.damage; this.slamAt = t + (short ? 0.7 : 0.25); this.film = null;
    this.snap(); this.near = 1; this.skipCut = true; this.mode = 'tour'; return (this.tour = { active: true, t: 0, duration: t + wideDur, shown: [], counted: 0, final: sim.total });
  }

  /** Low enough to keep the horizon in frame, high enough to see the damage, as close to backlit as the towers allow. Also where the invoice camera drifts. */
  /** Share of the picture that something in the foreground would cover: a target can be in plain sight and still have a roof across half the frame. */
  private covered(sim: SimView, p: THREE.Vector3, c: THREE.Vector3): number { // smoke counts as well, by its thickness
    const { x, y, z } = p, d = p.distanceTo(c), h = Math.hypot(c.x - x, c.z - z) || 1, rx = -(c.z - z) / h, rz = (c.x - x) / h; let n = 0;
    for (const [u, near] of FAN) { const X = lerp(c.x, x, near) + rx * u * d, Z = lerp(c.z, z, near) + rz * u * d, g = land(X, Z), t = this.probe.ray(sim, x, y, z, X, 3 + g, Z); n += t * (1 - near) < 0.55 ? 1 : Math.min(1, this.haze.along(p, this.c.set(X, 12 + g, Z)) * 0.6); }
    return n / FAN.length;
  }
  private finale(sim: SimView, c: THREE.Vector3, reach: number): void {
    const sun = Math.atan2(-SUN_DIR.x, -SUN_DIR.z), g = land(c.x, c.z); let best = 1e9; this.restR = reach; this.restLook = Math.min(c.y, 40) + 26; this.orbitAz = sun; this.restH = reach * 0.6;
    for (const da of [-0.35, 0.3, -0.7, 0.65, -1.05, 1, -1.5, 1.5]) for (const h of [0.27, 0.36, 0.48, 0.62, 0.8]) {
      const x = c.x + Math.sin(sun + da) * reach, z = c.z + Math.cos(sun + da) * reach, y = 34 + g + reach * h; if (this.probe.roof(sim, x, y, z, 14) > -Infinity) continue;
      const s = Math.abs(da) * 0.5 + h * 3 + Math.max(0, 1 - 70 / reach - this.probe.ray(sim, x, y, z, c.x, 28 + g, c.z)) * 2.6 + this.haze.along(this.a.set(x, y, z), this.b.set(c.x, 30 + g, c.z)) * 0.9 + this.covered(sim, this.a, c) * 2; if (s < best) { best = s; this.orbitAz = sun + da; this.restH = y; }
    }
  }

  private flyTour(f: FrameCtx): void {
    const T = this.tour!, dt = f.realDt, was = T.t; T.t += dt;
    if (T.active) {
      const L = this.legs.find((l) => T.t < l.t1), before = this.legs.find((l) => was < l.t1); if (L !== before) this.cut = true;
      if (L) { const u = clamp((T.t - L.t0) / (L.t1 - L.t0), 0, 1), e = 1 - (1 - u) ** 2.4; legAt(L.c, L.az + L.dir * LEG_ARC * (e * 2 - 1), L.el, L.R * lerp(1.12, 0.94, e), this.p); this.look.copy(L.c); this.fov = L.fov; this.trauma = Math.min(this.trauma, 0.3); }
      else { const c = this.weight > 0 ? this.centre : this.anchor, s = T.t - this.wideFrom, a = this.orbitAz + 0.045 * s - 0.05 * Math.exp(-s * 2), r = this.restR * (1 + 0.16 * Math.exp(-s * 2.2)); this.p.set(c.x + Math.sin(a) * r, this.restH, c.z + Math.cos(a) * r); this.look.set(c.x, this.restLook, c.z); this.fov = 47; }
      while (this.reveals.length && this.reveals[0].t <= T.t) T.shown.push({ item: this.reveals.shift()!.item, at: T.t });
      // Count: races ahead early, lands on the pre-multiplier sum as the wide shot opens, then the multiplier slams it home.
      const d = this.damage, m = T.final; T.counted = T.t < this.slamAt ? d * (1 - (1 - clamp(T.t / (this.slamAt - 0.15), 0, 1)) ** 2.2) : d + (m - d) * ease((T.t - this.slamAt) / 0.42);
      if (T.t - dt < this.slamAt && T.t >= this.slamAt && m > d * 1.001) { this.addTrauma(0.5); this.kick = 0.5; }
      if (T.t >= T.duration) { T.active = false; T.counted = m; this.orbitAz += 0.045 * (T.t - this.wideFrom) - 0.1; }
    } else this.rest(f.sim, dt);
    this.fov += this.kick * 3; this.roll = damp(this.roll, 0, 3, dt); this.focus.copy(this.look);
  }
  /** Slow drift over the burning city behind the invoice. */
  private rest(sim: SimView, dt: number): void {
    this.orbitAz += dt * 0.04; const c = this.centre, k = this.restR, a = this.orbitAz + 0.1, x = c.x + Math.sin(a) * k, z = c.z + Math.cos(a) * k, ahead = this.probe.roof(sim, c.x + Math.sin(a + 0.16) * k, this.restH, c.z + Math.cos(a + 0.16) * k, 22), y = ahead > -Infinity ? ahead + 24 : this.restH;
    this.p.set(damp(this.p.x, x, 1.5, dt), damp(this.p.y, y, 0.8, dt), damp(this.p.z, z, 1.5, dt)); this.look.set(damp(this.look.x, c.x, 1.5, dt), damp(this.look.y, this.restLook, 1.5, dt), damp(this.look.z, c.z, 1.5, dt)); this.fov = damp(this.fov, 46, 1.5, dt);
  }
  /** Jump to the wide shot with every label counted. */
  skipTour(): void {
    const T = this.tour; if (!T?.active) return; const c = this.weight > 0 ? this.centre : this.anchor, a = this.orbitAz; for (const r of this.reveals.splice(0)) T.shown.push({ item: r.item, at: T.t });
    T.active = false; T.t = T.duration; T.counted = T.final; this.p.set(c.x + Math.sin(a) * this.restR, this.restH, c.z + Math.cos(a) * this.restR); this.look.set(c.x, this.restLook, c.z); this.fov = 47; this.snap(); this.near = 1; this.skipCut = true;
  }
  private skipCut = false;
  /** The tally of a clip: it ends with the clip, and so do the bars. */
  private brief = false;
  /** Settle straight into the drifting wide shot over an already finished crash. */
  restOver(sim: SimView): void {
    let w = 0; for (const i of sim.ledger.values()) if (i.kind === 'structure' || i.kind === 'vehicle') { const k = Math.sqrt(i.value); w += k; this.centre.lerp(this.a.fromArray(i.pos), k / w); }
    this.survey(sim);
    this.weight = 1; this.mode = 'tour'; this.tour = { active: false, t: 99, duration: 1, shown: [], counted: sim.total, final: sim.total }; this.finale(sim, this.centre, 290);
    const a = this.orbitAz, c = this.centre; this.p.set(c.x + Math.sin(a) * 290, this.restH, c.z + Math.cos(a) * 290); this.look.copy(c).setY(this.restLook); this.near = 1; this.skipCut = true;
  }

  // ── Menu ─────────────────────────────────────────────────────────────────────────────────────
  private menu(dt: number): void {
    const S = MENU[this.menuI % MENU.length]; if (this.near === 0) { this.near = 1; this.cut = true; }
    this.menuT += dt; const u = this.menuT / S.dur; S.at(ease(u) * 0.35 + clamp(u, 0, 1) * 0.65, this.p, this.look); this.menuSpace = S.space; this.fov = S.fov * (this.camera.aspect < 1 ? 1.35 : 1); this.roll = 0;
    this.dip = Math.max(1 - smooth(this.menuT, 0, 0.9), smooth(this.menuT, S.dur - 0.7, S.dur)); this.focus.copy(this.look); if (S.space === 'city') this.focus.y = 20;
    if (u >= 1) { this.menuI++; this.menuT = 0; this.cut = true; this.menuSpace = MENU[this.menuI % MENU.length].space; }
  }

  // ── Output ───────────────────────────────────────────────────────────────────────────────────
  private noise(seed: number, hz: number): number { const t = this.clock * hz; return (Math.sin(t * 1.0 + seed * 12.9) + Math.sin(t * 1.71 + seed * 4.1) * 0.7 + Math.sin(t * 2.93 + seed * 7.7) * 0.45) / 2.15; }
  private apply(f: FrameCtx): void {
    const c = this.camera, cine = !!this.film && this.mode === 'cinematic', tele = Math.min(1, this.fov / 50), shake = Math.max(this.trauma, this.tremor, f.sim.quake * 0.6), s = clamp(shake * shake + this.rumble * 0.16, 0, 1.1) * (cine ? this.steady : 1), grounded = this.mode !== 'menu' && f.sim.world !== 'orbit' && f.sim.phase !== 'docking', amp = s * 1.1 * tele * clamp(this.p.distanceTo(this.look) / 90, 0.5, 2.2);
    if (grounded) {
      this.p.y = Math.max(this.p.y, 2.2); const g = land(this.p.x, this.p.z); if (g > 0) this.p.y = Math.max(this.p.y, g + 2.6);
      if (!this.tour?.active && !this.film) { const top = this.probe.roof(f.sim, this.p.x, this.p.y, this.p.z, 2.5); if (top > -Infinity) this.p.y = Math.min(top + 4, this.p.y + 60); }
    }
    c.position.set(this.p.x + this.noise(1, 21) * amp, this.p.y + this.noise(2, 23) * amp, this.p.z + this.noise(3, 20) * amp); if (grounded) c.position.y = Math.max(1.6 + land(c.position.x, c.position.z), c.position.y);
    c.up.set(0, 1, 0); if (this.mode === 'chase' && this.fwd.y < -0.9) c.up.copy(this.up); c.lookAt(this.look);
    const drift = 0.0016 * tele, turn = s * 0.024 * tele; this.q.setFromEuler(this.e.set(this.noise(4, 19) * turn + this.noise(7, 0.9) * drift, this.noise(5, 17) * turn + this.noise(8, 0.7) * drift, this.noise(6, 15) * s * 0.034 + this.roll)); c.quaternion.multiply(this.q);
    const near = grounded && this.mode !== 'chase' ? (cine ? 1.5 : 3.2) : 1; if (c.near !== near) { c.near = near; c.updateProjectionMatrix(); } // nothing worth seeing is this close: a post or a flying brick would only be a black bar across the picture
    const fov = cine ? clamp(this.fov, 6, 90) : clamp(this.fov * (this.mode === 'menu' ? 1 : c.aspect < 1 ? 1.2 : 1), 20, 96); // the film has fitted its lens to the format already
    if (Math.abs(fov - c.fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix(); }
    if (c.aspect < 1 && this.mode !== 'menu' && this.mode !== 'chase') c.rotateX(-rad(c.fov) * (cine || this.mode === 'tour' ? 0.06 : 0.13) * smooth(1.05 - c.aspect, 0, 0.4)); // on a phone the lower half belongs to thumbs and the damage counter
    if (this.skipCut) { this.skipCut = false; this.cut = true; }
    c.updateMatrixWorld();
  }

  /** Drive the camera-related post parameters. Flash and waves come from FX. */
  applyPost(p: PostState, f: FrameCtx): void {
    const { sim, realDt: dt } = f, ph = sim.phase, R = sim.rocket, slow = sim.sinceImpact >= 0 && sim.timeScale < 0.75 ? 1 : 0;
    if (this.cut) p.cut = true;
    p.space = ph === 'orbit' || ph === 'docking' || (sim.world === 'moon' && ph !== 'entry') ? 1 : ph === 'entry' ? 1 - smooth(sim.phaseTime / ENTRY.DURATION, 0.5, 0.95) : 0;
    p.wet = sim.world === 'city' ? 1 : 0; p.mist = sim.world === 'city' && ph !== 'entry' && !sim.doom ? 1 : 0;
    // The first instant of a crash is exposed for the fire, not for the street: silhouettes stay black and flames keep their colour. Then the eye adjusts.
    p.exposure = sim.sinceImpact >= 0 && this.mode !== 'tour' && !sim.doom && !this.film ? 1 - 0.3 * Math.exp(-this.since * 1.5) : 1;
    p.whiteout = this.mode === 'menu' ? 0 : whiteoutAmount(sim);
    p.aberration = damp(p.aberration, Math.min(1, smooth(this.trauma, 0.45, 1) * 0.9 + R.heat * R.heat * 0.2 * (ph === 'entry' ? 1 : 0) + this.kick * 0.25 * (sim.sinceImpact >= 0 ? 1 : 0) + this.punch * 0.8), 12, dt);
    if (!this.film && sim.sinceImpact >= 0 && this.mode !== 'tour' && (f.quality.tier === 'high' || f.quality.tier === 'ultra') && this.hush > 0.05 && !this.glance) { this.lens.focus = this.p.distanceTo(this.look); this.lens.aperture = 0.34 * this.hush; } // slow motion looks like a long, fast lens
    p.rush = this.mode === 'chase' ? Math.min(1.3, this.rush + this.punch * 0.35) : damp(p.rush, 0, 12, dt); p.aperture = this.lens.aperture; p.focusAt = this.lens.focus;
    const barsOn = this.glance ? 1 : this.mode === 'tour' ? (this.tour?.active || this.brief ? 1 : 0) : this.mode === 'impact' ? 1 : this.mode === 'cinematic' && !R.live ? 1 : 0;
    p.bars = (this.film?.clip && this.mode !== 'tour') || (this.cut && (this.mode === 'impact' || this.glance)) ? 1 : damp(p.bars, barsOn, 5, dt); p.focus = damp(p.focus, slow * (0.35 + 0.65 * this.hush), slow ? 9 : 4, dt); p.fade = this.mode === 'menu' ? this.dip : damp(p.fade, 0, 8, dt);
    p.sharpWithin = this.mode === 'chase' && this.view !== 2 ? this.dist + this.lag + 40 + this.stack * 60 : 8;
  }
}
