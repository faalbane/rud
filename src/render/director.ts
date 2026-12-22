/**
 * Camera director. One continuous camera for every mode: menu beauty shots, chase, impact cut, aftertouch follow, tally tour.
 * Presentation-only: reads SimView, owns the PerspectiveCamera, never touches the sim. Deterministic for a fixed dt sequence.
 */
import * as THREE from 'three';
import type { TourState } from '../contracts.ts';
import type { CameraMode, CityLayout, LedgerItem, SimEvent, SimView, StructureDef, Vec3 } from '../types.ts';
import { cellCenter } from '../sim/city.ts';
import { SUN_DIR } from './env.ts';
import { whiteoutAmount } from './space/util.ts';
import type { FrameCtx } from './module.ts';
import type { PostState } from './post.ts';

const { clamp, lerp, smoothstep: smooth, degToRad: rad } = THREE.MathUtils;
const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const ease = (t: number) => { const x = clamp(t, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };

/** Ray/point queries against the *current* state of the city, so a hole in a tower is really a hole for the camera. */
export class CityProbe {
  private c: Float64Array; private s: Float64Array;
  /** Local bounds of falling building pieces, by cluster id. */
  private falling = new Map<number, { lo: THREE.Vector3; hi: THREE.Vector3 }>(); private p0 = new THREE.Vector3(); private p1 = new THREE.Vector3(); private q = new THREE.Quaternion(); private cell: Vec3 = [0, 0, 0];
  constructor(private layout: CityLayout) {
    const L = layout.structures; this.c = new Float64Array(L.length); this.s = new Float64Array(L.length);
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
    for (const d of this.layout.structures) {
      const H = d.y + d.ny * d.sy; if (y > H + m || y < d.y - m || H <= top) continue;
      const dx = x - d.x, dz = z - d.z, c = this.c[d.id], s = this.s[d.id], lx = dx * c - dz * s, lz = dx * s + dz * c, hx = (d.nx * d.sx) / 2, hz = (d.nz * d.sz) / 2;
      if (Math.abs(lx) > hx + m || Math.abs(lz) > hz + m) continue;
      const cx = clamp(lx, -hx + 0.1, hx - 0.1), cz = clamp(lz, -hz + 0.1, hz - 0.1);
      for (let iy = d.ny - 1; iy >= 0; iy--) { const ly = (iy + 0.5) * d.sy; if (d.y + (iy + 1) * d.sy + m < y) break; if (this.alive(sim, d, cx, ly, cz)) { top = Math.max(top, d.y + (iy + 1) * d.sy); break; } }
    }
    return top;
  }
  /** First obstruction on segment a->b as a fraction of its length; 1 = clear. */
  ray(sim: SimView, ax: number, ay: number, az: number, bx: number, by: number, bz: number, skip = -1): number {
    let best = 1;
    const len = Math.hypot(bx - ax, by - ay, bz - az) || 1;
    for (const d of this.layout.structures) {
      if (d.id === skip) continue;
      const c = this.c[d.id], s = this.s[d.id], px = (ax - d.x) * c - (az - d.z) * s, pz = (ax - d.x) * s + (az - d.z) * c, vx = (bx - ax) * c - (bz - az) * s, vz = (bx - ax) * s + (bz - az) * c, py = ay - d.y, vy = by - ay;
      const hx = (d.nx * d.sx) / 2, hz = (d.nz * d.sz) / 2, H = d.ny * d.sy;
      let t0 = 0, t1 = best;
      const slab = (p: number, v: number, lo: number, hi: number) => { if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) t1 = -1; return; } const u = (lo - p) / v, w = (hi - p) / v; t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w)); };
      slab(px, vx, -hx, hx); if (t1 < t0) continue; slab(pz, vz, -hz, hz); if (t1 < t0) continue; slab(py, vy, 0, H); if (t1 < t0) continue;
      const dt = (Math.min(d.sx, d.sy, d.sz) * 0.45) / len;
      for (let t = t0 + dt * 0.1; t < t1; t += dt) if (this.alive(sim, d, px + vx * t, py + vy * t, pz + vz * t)) { best = t; break; }
    }
    for (const c of sim.clusters) if (!c.done && c.cells.length > 6) best = Math.min(best, this.hitsFalling(sim, c, ax, ay, az, bx, by, bz, 1));
    return best;
  }
}

/** Fixed shape of the tally in a clip: fly-by, then the wide shot with total, rank and end card. */
export const CLIP_TOUR = { seconds: 7.4, wide: 3.7 } as const;

interface Key { t: number; p: THREE.Vector3; l: THREE.Vector3; fov: number }
interface Shot { dur: number; space: 'city' | 'orbit'; fov: number; at(t: number, p: THREE.Vector3, l: THREE.Vector3): void }

/** Menu: slow dusk beauty passes, cross-dipped through black. u runs 0..1 over the shot. */
const MENU: Shot[] = [
  { dur: 13, space: 'city', fov: 38, at: (u, p, l) => { const a = lerp(0.42, 0.08, u); p.set(Math.sin(a) * 900 + 40, lerp(62, 96, u), 420 + Math.cos(a) * 560); l.set(-20, 92, -60); } },
  { dur: 12, space: 'orbit', fov: 40, at: (u, p, l) => { const a = lerp(-0.75, -0.2, u); p.set(Math.sin(a) * 74, lerp(-6, 16, u), Math.cos(a) * 74); l.set(0, 1, -4); } },
  { dur: 11, space: 'city', fov: 46, at: (u, p, l) => { p.set(lerp(410, 250, u), lerp(30, 52, u), lerp(452, 446, u)); l.set(lerp(150, -40, u), 40, 180); } },
  { dur: 12, space: 'city', fov: 42, at: (u, p, l) => { const a = lerp(2.4, 1.75, u); p.set(40 + Math.sin(a) * 460, lerp(230, 190, u), 20 + Math.cos(a) * 460); l.set(20, 70, 0); } },
];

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

  private probe!: CityProbe; private layout: CityLayout | null = null;
  private p = new THREE.Vector3(); private look = new THREE.Vector3(); private roll = 0; private fov = 58;
  private yaw = 0; private pitch = 0; private dist = 84; private latX = 0; private latY = 0; private burn = 0; private near = 1;
  private trauma = 0; private rumble = 0; private kick = 0; private clock = 0;
  // crash state: camera in spherical coordinates about a moving anchor; az = 0 is behind the impact heading
  private anchor = new THREE.Vector3(); private heading = 0; private az = 0; private el = 0.4; private r = 110; private view_ = VIEWS[0]; private aside = false; private tripod = false; private blind = 0; private cutAge = 9; private perched = false; private over = false; private reach = 110; private side = 1; private since = 0; private waiting = 0; private dead = 0; private probeIn = 0; private wide = 0; private wideAt = new THREE.Vector3();
  private centre = new THREE.Vector3(); private weight = 0;
  private keys: Key[] = []; private reveals: { item: LedgerItem; t: number }[] = []; private slamAt = 0; private damage = 0; private orbitAz = 0; private restR = 300; private restH = 150; private restLook = 50;
  private menuT = 0; private menuI = 0; private dip = 1;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3(); private fwd = new THREE.Vector3(); private up = new THREE.Vector3(); private rp = new THREE.Vector3(); private q = new THREE.Quaternion(); private e = new THREE.Euler();

  constructor(private camera: THREE.PerspectiveCamera) {}

  /** New run: back to the chase camera with no memory of the last crash. */
  reset(mode: CameraMode = 'chase'): void {
    this.mode = mode; this.cut = true; this.layout = null; this.tour = null; this.keys = []; this.reveals = [];
    this.trauma = this.rumble = this.kick = this.since = this.waiting = this.dead = this.weight = this.wide = this.latX = this.latY = this.burn = 0; this.aside = this.tripod = this.perched = false; this.r = 110; this.dist = 84; this.menuT = 0; this.menuI = 0; this.roll = 0; this.fov = 58; this.near = 0;
  }
  /** Peaks win, repeats only nudge: a chain of blasts must not turn into a permanent earthquake. */
  addTrauma(x: number): void { this.trauma = Math.min(1, Math.max(this.trauma, x) + Math.min(this.trauma, x) * 0.25); }
  cycleView(): void { this.view = (this.view + 1) % 3; }
  private snap(): void { this.cut = true; this.near = 0; }
  /** Portrait phones see a third of the width: stand further back and open the lens a little. */
  private get tall(): number { return clamp(1.5 / this.camera.aspect, 1, 3.4); }

  update(f: FrameCtx, events: readonly SimEvent[]): void {
    const { sim, realDt: dt } = f; this.clock += dt * (0.4 + 0.6 * Math.min(1, sim.timeScale)); this.cut = false;
    if (this.layout !== sim.layout) { this.layout = sim.layout; this.probe = new CityProbe(sim.layout); }
    const R = sim.rocket; this.rp.set(lerp(R.prev[0], R.pos[0], f.alpha), lerp(R.prev[1], R.pos[1], f.alpha), lerp(R.prev[2], R.pos[2], f.alpha));
    this.trauma = Math.max(0, this.trauma - dt * 1.15); this.kick = damp(this.kick, 0, 1.5, dt); this.rumble = 0;
    for (const e of events) this.react(e, f);
    if (this.mode === 'menu') this.menu(dt);
    else if (this.mode === 'tour') this.flyTour(f);
    else if (sim.phase === 'orbit' || sim.phase === 'entry' || sim.phase === 'approach') this.chase(f);
    else this.crash(f);
    this.apply(f);
  }

  private react(e: SimEvent, f: FrameCtx): void {
    switch (e.t) {
      case 'phase': if (e.phase === 'approach') this.near = -1; if (e.phase === 'crash' && this.mode === 'chase') this.mode = 'impact'; break;
      case 'impact': this.beginImpact(e.pos, e.vel); this.addTrauma(1); break;
      case 'satellite': this.addTrauma(0.7); this.kick = Math.max(this.kick, 0.4); break;
      case 'airborne': this.addTrauma(0.35); break;
      case 'boom': this.addTrauma(1); this.kick = 1; break;
      case 'explosion': { const d = this.a.fromArray(e.pos).distanceTo(this.camera.position); this.addTrauma(clamp(e.power * 0.27 * (1 - d / 360), 0, 0.7)); break; }
      case 'clusterHit': case 'slam': { const d = this.a.fromArray(e.pos).distanceTo(this.camera.position), s = e.t === 'slam' ? e.strength * 0.4 : Math.min(1, e.crushed / 10); this.addTrauma(clamp(s * (1 - d / 380), 0, 0.5)); break; }
      case 'cluster': if (e.cells >= 24 && f.sim.sinceImpact >= 0) { this.wide = Math.max(this.wide, clamp(1.6 + e.cells / 90, 1.8, 3.4)); this.wideAt.fromArray(e.pos); } break;
      case 'damage': if (f.sim.sinceImpact >= 0) { const w = Math.sqrt(e.add); this.weight = this.weight * 0.999 + w; this.centre.lerp(this.a.fromArray(e.pos), w / this.weight); } break;
    }
  }

  // ── Chase ────────────────────────────────────────────────────────────────────────────────────
  private chase(f: FrameCtx): void {
    const { sim, realDt: dt } = f, R = sim.rocket, orbit = sim.phase !== 'approach';
    if (this.near <= 0) { // first frame of a run, or the cut hidden inside the whiteout
      if (this.near < 0 || this.clock > 0) this.snap(); this.yaw = R.yaw; this.pitch = R.pitch; this.roll = 0; this.latX = this.latY = 0; this.near = 1; this.mode = 'chase';
    }
    if (this.mode === 'impact') { this.sideShot(dt); this.waiting += dt; if (this.waiting > 0.9) { this.mode = 'chase'; this.aside = false; this.snap(); } return; }
    this.waiting = 0;
    const k = orbit ? 3.4 : 4.2; this.yaw += wrap(R.yaw - this.yaw) * (1 - Math.exp(-k * dt)); this.pitch = damp(this.pitch, R.pitch, k, dt); this.roll = damp(this.roll, R.roll * 0.32, 4, dt);
    this.burn = damp(this.burn, R.burning ? 1 : 0, R.burning ? 3.2 : 1.8, dt);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch), fast = clamp((R.speed - 240) / 280, 0, 1.2) * (orbit ? 0.4 : 1);
    const fwd = this.fwd.set(-sy * cp, sp, -cy * cp), up = this.up.set(sy * sp, cp, cy * sp);
    // Lateral lag: the rocket leads the frame into the turn instead of being glued to the centre.
    this.latX = damp(this.latX, clamp((R.vel[0] * cy - R.vel[2] * sy) * 0.13, -13, 13), 2.6, dt); this.latY = damp(this.latY, clamp((R.vel[0] * up.x + R.vel[1] * up.y + R.vel[2] * up.z) * 0.1, -7, 7), 2.6, dt);
    const close = this.view === 1, nose = this.view === 2; this.dist = damp(this.dist, (close ? 52 : 68) + this.burn * 8 + this.kick * 10, 2.5, dt);
    const D = this.dist, H = close ? 12.5 : 17.5, p = this.p;
    if (nose) p.copy(this.rp).addScaledVector(fwd, 27).addScaledVector(up, 1.5);
    else {
      p.copy(this.rp).addScaledVector(fwd, -D).addScaledVector(up, H - this.latY); p.x -= cy * this.latX; p.z += sy * this.latX;
      if (!orbit && p.y < 420) { const t = this.probe.ray(sim, this.rp.x, this.rp.y + 3, this.rp.z, p.x, p.y, p.z); if (t < 1) p.lerp(this.a.copy(this.rp).setY(this.rp.y + 3), 1 - Math.max(0.28, t - 0.05)); p.y = Math.max(p.y, 4); }
    }
    this.look.copy(p).addScaledVector(fwd, 600); this.look.addScaledVector(up, orbit ? -18 : -26); // a touch below the axis so the impact point sits mid-frame
    this.fov = damp(this.fov, 55 + fast * 13 + this.burn * 5 + (orbit ? 3 : 0) + this.kick * 5, 3, dt);
    this.rumble = R.heat * R.heat * 0.85 + this.burn * 0.1 + fast * fast * 0.12;
    // Shadows/LOD care about where we are going, not where we are.
    if (orbit) this.focus.copy(this.rp); else { const t = Math.min(2600, fwd.y < -0.02 ? (this.rp.y - 20) / -fwd.y : 900); this.focus.copy(this.rp).addScaledVector(fwd, t); this.focus.set(clamp(this.focus.x, -520, 520), 20, clamp(this.focus.z, -420, 470)); }
    if (!orbit && this.rp.y < 700 && !nose) this.maybeCutToSide(sim);
  }

  /** Time to contact along the current velocity; under a quarter second, jump to a low side angle if one has a clean view. */
  private maybeCutToSide(sim: SimView): void {
    const R = sim.rocket, v = this.a.fromArray(R.vel), sp = v.length(); if (sp < 60) return;
    const T = 0.62, n = this.b.copy(this.rp).addScaledVector(v, 20 / sp), e = this.c.copy(n).addScaledVector(v, T);
    let t = this.probe.ray(sim, n.x, n.y, n.z, e.x, e.y, e.z); if (e.y < 0) t = Math.min(t, n.y / (n.y - e.y)); if (t * T > 0.27) return;
    const hit = n.addScaledVector(v, t * T), yaw = Math.atan2(-v.x, -v.z); let best = -1e9; const back = v.multiplyScalar(-1 / sp).clone(), cam = new THREE.Vector3(), pick = new THREE.Vector3();
    for (const s of [-1, 1]) for (const az of [62, 82, 44, 104]) for (const d of [88, 120, 64]) {
      const a = yaw + s * rad(az), dd = d * (0.6 + 0.4 * this.tall); cam.set(hit.x + Math.sin(a) * dd, Math.max(5, hit.y * 0.72 + 5), hit.z + Math.cos(a) * dd);
      if (this.probe.roof(sim, cam.x, cam.y, cam.z, 4) > -Infinity) continue;
      if (this.probe.ray(sim, cam.x, cam.y, cam.z, hit.x + back.x * 9, hit.y + back.y * 9 + 1, hit.z + back.z * 9) < 0.97) continue;
      if (this.probe.ray(sim, cam.x, cam.y, cam.z, hit.x + back.x * 55, hit.y + back.y * 55, hit.z + back.z * 55) < 0.99) continue;
      const vx = hit.x - cam.x, vz = hit.z - cam.z, score = (vx * SUN_DIR.x + vz * SUN_DIR.z) / dd - Math.abs(az - 62) / 90 - Math.abs(d - 88) / 90; // backlit smoke and rim light win
      if (score > best) { best = score; this.side = s; pick.copy(cam); }
    }
    if (best < -1e8) return;
    this.mode = 'impact'; this.aside = true; this.waiting = 0; this.p.copy(pick); this.anchor.copy(hit); this.heading = yaw; this.look.copy(hit).addScaledVector(back, 14); this.fov = 52; this.roll = 0; this.snap(); this.near = 1;
  }
  private sideShot(dt: number): void { this.look.lerp(this.anchor, 1 - Math.exp(-3 * dt)); this.focus.copy(this.anchor); this.rumble = 0.25; }

  // ── Crash ────────────────────────────────────────────────────────────────────────────────────
  private beginImpact(pos: Vec3, vel: Vec3): void {
    const h = Math.hypot(vel[0], vel[2]); this.heading = h > 5 ? Math.atan2(-vel[0], -vel[2]) : this.yaw;
    this.anchor.fromArray(pos); this.centre.copy(this.anchor); this.weight = 1; this.since = 0; this.dead = 0; this.probeIn = 0; this.view_ = VIEWS[0]; this.kick = 0.35;
    this.tripod = this.aside; this.aside = false; this.blind = 0; this.cutAge = 0; this.mode = 'impact';
    if (!this.tripod) { this.p.copy(this.camera.position); this.reach = 110; } this.toBoom();
  }
  /** Re-express the current camera position as a boom about the anchor. */
  private toBoom(): void {
    const d = this.a.copy(this.p).sub(this.anchor), l = d.length(); this.r = this.reach = clamp(l, 45, 230); this.el = Math.asin(clamp(d.y / Math.max(1, l), -0.2, 1)); this.az = wrap(Math.atan2(d.x, d.z) - this.heading); if (Math.abs(this.az) > 0.2) this.side = Math.sign(this.az);
  }

  private crash(f: FrameCtx): void {
    const { sim, realDt: dt } = f, R = sim.rocket; this.since += dt; if (this.since > 1.5 && this.mode === 'impact') this.mode = 'cinematic';
    const slow = sim.timeScale < 0.6, v = this.a.fromArray(R.vel), speed = v.length(); this.dead = R.live ? 0 : this.dead + dt;
    // Anchor: the live wreck, then the centre of the damage. During slow-mo hold on the hit point so the blast is the subject.
    const target = this.b.copy(this.rp).addScaledVector(v, R.live ? 0.02 + 0.2 * Math.min(1, sim.timeScale) ** 2 : 0); target.y = Math.max(3, target.y + 3);
    if (this.dead > 0.4) target.lerp(this.centre, smooth(this.dead, 0.4, 2.2) * 0.65);
    let radius = 86 + Math.min(70, speed * 0.7) + this.kick * 60 + smooth(this.dead, 0.3, 3) * 70, rate = slow ? 1.4 : 5;
    if (this.wide > 0) { // a tower is going over: step back and share the frame with it
      this.wide -= dt; const w = smooth(this.wide, 0, 0.9); let big: SimView['clusters'][number] | null = null; for (const c of sim.clusters) if (!c.done && (!big || c.cells.length > big.cells.length)) big = c;
      if (big) this.wideAt.fromArray(big.pos); target.lerp(this.wideAt, 0.42 * w); radius += (45 + target.distanceTo(this.rp) * 1.1) * w; rate = lerp(rate, 2, w);
    }
    this.anchor.x = damp(this.anchor.x, target.x, rate, dt); this.anchor.y = damp(this.anchor.y, target.y, rate * 0.8, dt); this.anchor.z = damp(this.anchor.z, target.z, rate, dt);
    this.look.copy(this.anchor); this.look.y += 5 + this.r * 0.03; this.roll = damp(this.roll, 0, 3, dt); this.focus.copy(this.anchor).setY(Math.min(60, this.anchor.y)); this.cutAge += dt;
    if (this.tripod) { // the low side angle was picked for this blast: hold it, creeping sideways, for as long as it can see the wreck
      const A = this.anchor, d = this.a.copy(this.p).sub(A), far = d.length(), seen = this.probe.ray(sim, this.p.x, this.p.y, this.p.z, A.x, A.y, A.z); this.blind = seen > 1 - 26 / far ? 0 : this.blind + dt;
      this.p.addScaledVector(this.c.set(d.z, 0, -d.x).normalize(), -this.side * 5 * dt).addScaledVector(d.setY(0).normalize(), 7 * dt); this.fov = damp(this.fov, clamp(5600 / far, 34, 62) + this.kick * 10, 3, dt);
      const inside = this.probe.roof(sim, this.p.x, this.p.y, this.p.z, 3) > -Infinity; if (this.since < 3.2 && this.blind < 0.3 && far < 230 && !inside) return;
      this.toBoom(); if (this.pickView(sim, radius, true) || inside || far > 420) this.tripod = false; return;
    }
    if ((this.probeIn -= dt) <= 0) { this.probeIn = 0.1; this.pickView(sim, radius, this.since < 0.05); }
    // Steering must read on screen: whatever the city allows, the camera stays within 66 degrees of the impact heading.
    const V = this.view_, azT = this.side * V.az + (R.live ? 0 : this.side * Math.min(1.1, this.dead * 0.09)); this.az = wrap(this.az + wrap(azT - this.az) * (1 - Math.exp(-1.7 * dt)));
    this.r = damp(this.r, radius * (0.72 + 0.28 * this.tall), 2, dt); this.el = damp(this.el, V.el, V.el > this.el ? 3 : 1.4, dt); this.fov = damp(this.fov, 50 + this.kick * 16 - (slow ? 4 : 0), 4, dt);
    // Third-person collision: slide in along the boom when a wall is in the way, ease back out when it is not. Boxed in: hold still, then cut.
    const free = this.boom(sim, this.heading + this.az, this.el, this.r, this.perched);
    if (free < 38 || this.over !== this.perched) { if (this.cutAge > 1.1) this.pickView(sim, radius, true); return; }
    this.reach = free < this.reach ? damp(this.reach, free, 14, dt) : damp(this.reach, free, 2.2, dt); this.place();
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
    const rate = (v: View, stay = false) => { const o = this.boom(sim, this.heading + this.side * v.az, v.el, want, stay); return o < 42 ? 9 : v.cost + (this.over ? 1.2 : Math.max(0, 0.85 - o / want) * 2.4); };
    let score = cut ? 8 : rate(best, this.perched) - 0.3;
    for (const v of VIEWS) { const s = rate(v) + (cut ? 0 : (Math.abs(wrap(this.side * v.az - this.az)) + Math.abs(v.el - this.el)) * 0.22 + (this.over !== this.perched ? 0.5 : 0)); if (s < score) { score = s; best = v; over = this.over; } }
    if (cut && score >= 8) return false; if (!cut && over !== this.perched && this.cutAge < 1.8) return true;
    cut ||= over !== this.perched; this.view_ = best;
    if (cut) { this.perched = over; this.az = this.side * best.az; this.el = best.el; this.r = want; this.reach = this.boom(sim, this.heading + this.az, this.el, want, over); this.cutAge = 0; this.place(); this.snap(); this.near = 1; }
    return true;
  }

  // ── Tally tour ───────────────────────────────────────────────────────────────────────────────
  /** Plan the flight through the wreckage. `short` squeezes it for clips. */
  startTour(sim: SimView, short = false): TourState {
    const earthly = [...sim.ledger.values()].filter((i) => i.kind !== 'satellite' && i.kind !== 'airborne' && i.kind !== 'bonus' && i.value > 0);
    const score = (i: LedgerItem) => Math.log10(i.value + 1) + (i.hero ? 2.2 : 0) + (i.kind === 'donut' ? 4 : 0) + (i.kind === 'vehicle' ? 1.6 : i.kind === 'prop' ? 2.1 : 0) - this.a.fromArray(i.pos).distanceTo(this.centre) / 260;
    const cap: Record<string, number> = short ? { structure: 4, vehicle: 3, prop: 1, donut: 1 } : { structure: 5, vehicle: 4, prop: 2, donut: 1 }, seen = new Map<string, number>(), chosen: LedgerItem[] = [];
    for (const i of earthly.sort((x, y) => score(y) - score(x) || (x.key < y.key ? -1 : 1))) {
      const n = seen.get(i.label) ?? 0; if ((cap[i.kind] ?? 0) <= 0 || n >= 1) continue; // one label per joke
      seen.set(i.label, n + 1); cap[i.kind]--; chosen.push(i); if (chosen.length >= (short ? 7 : 11)) break;
    }
    // Greedy grouping by proximity, biggest first; each group gets one arcing shot.
    const groups: { c: THREE.Vector3; items: LedgerItem[]; v: number }[] = [], P = (i: LedgerItem) => new THREE.Vector3(i.pos[0], Math.min(i.pos[1], 70), i.pos[2]);
    for (const i of chosen) { const p = P(i), g = groups.find((k) => k.c.distanceTo(p) < 95 && k.items.length < 5); if (g) { g.items.push(i); g.c.lerp(p, 1 / g.items.length); g.v += i.value; } else if (groups.length < (short ? 2 : 4)) groups.push({ c: p, items: [i], v: i.value }); }
    // Visit order: nearest first from where the camera already is.
    const order: typeof groups = []; let at = this.p.clone(); const left = [...groups];
    while (left.length) { left.sort((x, y) => x.c.distanceTo(at) - y.c.distanceTo(at)); const g = left.shift()!; order.push(g); at = g.c; }
    const keys: Key[] = [{ t: 0, p: this.p.clone(), l: this.look.clone(), fov: this.fov }], reveals: Director['reveals'] = []; let t = short ? 0.3 : 0.5, prev = this.p.clone(); const lead = short ? 0.55 : 0.8;
    for (const g of order) {
      const spread = Math.max(...g.items.map((i) => P(i).distanceTo(g.c))), R = clamp(spread * 1.25 + (g.items.some((i) => i.kind === 'structure') ? 62 : 34), 40, 135) * (0.7 + 0.3 * this.tall), from = Math.atan2(prev.x - g.c.x, prev.z - g.c.z);
      let best = -1e9, az = from, el = 0.35;
      for (let k = 0; k < 14; k++) for (const e of [0.26, 0.42, 0.62]) {
        const a = from + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 7, x = g.c.x + Math.sin(a) * Math.cos(e) * R, y = g.c.y + Math.sin(e) * R + 4, z = g.c.z + Math.cos(a) * Math.cos(e) * R;
        if (this.probe.roof(sim, x, y, z, 16) > -Infinity) continue; // no nose against a facade
        let vis = 0; for (const i of g.items) if (this.probe.ray(sim, x, y, z, i.pos[0], i.pos[1] + 2, i.pos[2]) > 0.86) vis++;
        const s = (vis / g.items.length) * 3 - Math.abs(wrap(a - from)) * 0.28 - e * 0.9 - (Math.sin(a) * SUN_DIR.x + Math.cos(a) * SUN_DIR.z) * 0.5;
        if (s > best) { best = s; az = a; el = e; }
      }
      const dir = Math.sign(wrap(az - from)) || this.side, dur = (short ? 0.62 : 0.8) + g.items.length * (short ? 0.36 : 0.46), at2 = (da: number, kr: number, ke: number) => { const a = az + da, e = el * ke; return new THREE.Vector3(g.c.x + Math.sin(a) * Math.cos(e) * R * kr, Math.max(5, g.c.y + Math.sin(e) * R * kr + 4), g.c.z + Math.cos(a) * Math.cos(e) * R * kr); };
      const hop = clamp(prev.distanceTo(g.c) / 300, 0, 1) * 0.5; t += hop + (keys.length > 1 ? 0.35 : 0);
      const p0 = at2(-dir * 0.26, 1.06, 1), p1 = at2(dir * 0.3, 0.9, 0.85), l = g.c.clone(); keys.push({ t: t + lead * 0.5, p: p0, l, fov: 46 }, { t: t + lead * 0.5 + dur, p: p1, l: l.clone(), fov: 43 });
      const sorted = g.items.map((i) => ({ i, d: P(i).distanceTo(p0) })).sort((x, y) => x.d - y.d); sorted.forEach(({ i }, n) => reveals.push({ item: i, t: t + lead * 0.4 + (n + 0.15) * (dur / g.items.length) * 0.92 }));
      t += lead * 0.5 + dur; prev = p1;
    }
    // Finish wide with the sunset behind the smoke.
    const c = this.weight > 0 ? this.centre : this.anchor, reach = clamp(140 + Math.max(0, ...chosen.map((i) => P(i).distanceTo(c))) * 1.1, 230, 360) * (0.75 + 0.25 * this.tall); let last = t + (short ? 1.0 : 1.2); const wideDur = short ? CLIP_TOUR.wide : 2.1;
    this.finale(sim, c, reach); const W = (a: number) => new THREE.Vector3(c.x + Math.sin(a) * reach, this.restH, c.z + Math.cos(a) * reach), lw = c.clone().setY(this.restLook);
    keys.push({ t: last, p: W(this.orbitAz), l: lw, fov: 48 }, { t: last + wideDur, p: W(this.orbitAz + 0.05 * wideDur), l: lw.clone(), fov: 46 });
    const fly = short ? CLIP_TOUR.seconds - CLIP_TOUR.wide : Math.min(last, 8.6), k = fly / last; for (const x of keys) x.t = x.t <= last ? x.t * k : fly + (x.t - last); for (const x of reveals) x.t *= k; last = fly; // clips have a fixed length, players a finite attention span
    this.keys = this.liftOver(sim, keys); this.reveals = reveals.sort((x, y) => x.t - y.t); this.damage = sim.damage; this.slamAt = last + 0.2;
    this.mode = 'tour'; return (this.tour = { active: true, t: 0, duration: last + wideDur, shown: [], counted: 0, final: sim.total });
  }

  /** Low enough to keep the horizon in frame, high enough to see the damage, as close to backlit as the towers allow. Also where the invoice camera drifts. */
  private finale(sim: SimView, c: THREE.Vector3, reach: number): void {
    const sun = Math.atan2(-SUN_DIR.x, -SUN_DIR.z); let best = 1e9; this.restR = reach; this.restLook = Math.min(c.y, 40) + 26; this.orbitAz = sun; this.restH = reach * 0.6;
    for (const da of [-0.35, 0.3, -0.7, 0.65, -1.05, 1, -1.5, 1.5]) for (const h of [0.27, 0.36, 0.48, 0.62]) {
      const x = c.x + Math.sin(sun + da) * reach, z = c.z + Math.cos(sun + da) * reach, y = 34 + reach * h; if (this.probe.roof(sim, x, y, z, 14) > -Infinity) continue;
      const s = Math.abs(da) * 0.5 + h * 3 + Math.max(0, 1 - 70 / reach - this.probe.ray(sim, x, y, z, c.x, 28, c.z)) * 2.6; if (s < best) { best = s; this.orbitAz = sun + da; this.restH = y; }
    }
  }

  /** Resample the spline densely and raise anything that would pass through a building, then smooth the correction. */
  private liftOver(sim: SimView, keys: Key[]): Key[] {
    const T = keys[keys.length - 1].t, N = Math.ceil(T * 12), out: Key[] = [], lift = new Float32Array(N + 1);
    const mono = (k: number, get: (k: Key) => number) => { // finite-difference tangents, flattened at turning points so the path never overshoots
      const a = keys[k - 1], b = keys[k], c = keys[k + 1]; if (!a || !c) return 0; const u = (get(b) - get(a)) / (b.t - a.t), v = (get(c) - get(b)) / (c.t - b.t); return u * v <= 0 ? 0 : (2 * u * v) / (u + v);
    };
    const val = (i: number, t: number, get: (k: Key) => number) => { const a = keys[i], b = keys[i + 1], h = b.t - a.t, s = clamp((t - a.t) / h, 0, 1), s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * get(a) + (s3 - 2 * s2 + s) * h * mono(i, get) + (3 * s2 - 2 * s3) * get(b) + (s3 - s2) * h * mono(i + 1, get); };
    for (let n = 0; n <= N; n++) {
      const t = (n / N) * T; let i = 0; while (i < keys.length - 2 && t > keys[i + 1].t) i++;
      const p = new THREE.Vector3(val(i, t, (k) => k.p.x), val(i, t, (k) => k.p.y), val(i, t, (k) => k.p.z)), l = new THREE.Vector3(val(i, t, (k) => k.l.x), val(i, t, (k) => k.l.y), val(i, t, (k) => k.l.z));
      const top = this.probe.roof(sim, p.x, p.y, p.z, 9); lift[n] = Math.max(top > -Infinity ? top + 7 - p.y : 0, 4 - p.y, 0); out.push({ t, p, l, fov: val(i, t, (k) => k.fov) });
    }
    const wide = Array.from(lift, (_, n) => { let m = 0; for (let k = -7; k <= 7; k++) m = Math.max(m, (lift[n + k] ?? 0) * Math.min(1, 1.35 - Math.abs(k) * 0.06)); return m; });
    out.forEach((k, n) => { let s = 0, w = 0; for (let j = -6; j <= 6; j++) { const g = 7 - Math.abs(j); s += (wide[n + j] ?? wide[n]) * g; w += g; } k.p.y += Math.max(s / w, n ? lift[n] : 0) * (n < 6 ? n / 6 : 1); });
    return out;
  }

  private flyTour(f: FrameCtx): void {
    const T = this.tour!, dt = f.realDt, K = this.keys; T.t += dt;
    if (T.active) {
      const s = clamp((T.t / T.duration) * (K.length - 1), 0, K.length - 1.001), i = Math.floor(s), u = s - i, a = K[i], b = K[i + 1], z = K[Math.max(0, i - 1)], c = K[Math.min(K.length - 1, i + 2)];
      const cr = (p: number, q: number, r: number, t: number) => q + 0.5 * u * (r - p + u * (2 * p - 5 * q + 4 * r - t + u * (3 * (q - r) + t - p)));
      this.p.set(cr(z.p.x, a.p.x, b.p.x, c.p.x), cr(z.p.y, a.p.y, b.p.y, c.p.y), cr(z.p.z, a.p.z, b.p.z, c.p.z)); this.look.set(cr(z.l.x, a.l.x, b.l.x, c.l.x), cr(z.l.y, a.l.y, b.l.y, c.l.y), cr(z.l.z, a.l.z, b.l.z, c.l.z)); this.fov = lerp(a.fov, b.fov, u);
      while (this.reveals.length && this.reveals[0].t <= T.t) T.shown.push({ item: this.reveals.shift()!.item, at: T.t });
      // Count: races ahead early, lands on the pre-multiplier sum as the wide shot opens, then the multiplier slams it home.
      const d = this.damage, m = T.final; T.counted = T.t < this.slamAt ? d * (1 - (1 - clamp(T.t / (this.slamAt - 0.15), 0, 1)) ** 2.2) : d + (m - d) * ease((T.t - this.slamAt) / 0.42);
      if (T.t - dt < this.slamAt && T.t >= this.slamAt && m > d * 1.001) { this.addTrauma(0.5); this.kick = 0.5; }
      if (T.t >= T.duration) { T.active = false; T.counted = m; }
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
    const T = this.tour; if (!T?.active) return; const k = this.keys[this.keys.length - 1]; for (const r of this.reveals.splice(0)) T.shown.push({ item: r.item, at: T.t });
    T.active = false; T.t = T.duration; T.counted = T.final; this.p.copy(k.p); this.look.copy(k.l); this.fov = k.fov; this.snap(); this.near = 1; this.skipCut = true;
  }
  private skipCut = false;
  /** Settle straight into the drifting wide shot over an already finished crash. */
  restOver(sim: SimView): void {
    let w = 0; for (const i of sim.ledger.values()) if (i.kind === 'structure' || i.kind === 'vehicle') { const k = Math.sqrt(i.value); w += k; this.centre.lerp(this.a.fromArray(i.pos), k / w); }
    if (this.layout !== sim.layout) { this.layout = sim.layout; this.probe = new CityProbe(sim.layout); }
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
    const c = this.camera, shake = Math.max(this.trauma, this.tremor), s = clamp(shake * shake + this.rumble * 0.16, 0, 1.1), grounded = this.mode !== 'menu' && f.sim.phase !== 'orbit' && f.sim.phase !== 'entry', amp = s * 1.1 * clamp(this.p.distanceTo(this.look) / 90, 0.5, 2.2);
    if (grounded) {
      this.p.y = Math.max(this.p.y, 2.2);
      if (!this.tour?.active) { const top = this.probe.roof(f.sim, this.p.x, this.p.y, this.p.z, 2.5); if (top > -Infinity) this.p.y = Math.min(top + 4, this.p.y + 60); }
    }
    c.position.set(this.p.x + this.noise(1, 21) * amp, this.p.y + this.noise(2, 23) * amp, this.p.z + this.noise(3, 20) * amp); if (grounded) c.position.y = Math.max(1.6, c.position.y);
    c.up.set(0, 1, 0); if (this.mode === 'chase' && this.fwd.y < -0.9) c.up.copy(this.up); c.lookAt(this.look);
    const drift = 0.0016; this.q.setFromEuler(this.e.set(this.noise(4, 19) * s * 0.024 + this.noise(7, 0.9) * drift, this.noise(5, 17) * s * 0.024 + this.noise(8, 0.7) * drift, this.noise(6, 15) * s * 0.034 + this.roll)); c.quaternion.multiply(this.q);
    const fov = clamp(this.fov * (this.mode === 'menu' ? 1 : c.aspect < 1 ? 1.2 : 1), 20, 96); if (Math.abs(fov - c.fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix(); }
    if (c.aspect < 1 && this.mode !== 'menu' && this.mode !== 'chase') c.rotateX(-rad(c.fov) * (this.mode === 'tour' ? 0.06 : 0.13) * smooth(1.05 - c.aspect, 0, 0.4)); // on a phone the lower half belongs to thumbs and the damage counter
    if (this.skipCut) { this.skipCut = false; this.cut = true; }
    c.updateMatrixWorld();
  }

  /** Drive the camera-related post parameters. Flash and waves come from FX. */
  applyPost(p: PostState, f: FrameCtx): void {
    const { sim, realDt: dt } = f, ph = sim.phase, R = sim.rocket, slow = sim.sinceImpact >= 0 && sim.timeScale < 0.75 ? 1 : 0;
    if (this.cut) p.cut = true;
    p.space = ph === 'orbit' ? 1 : ph === 'entry' ? 1 - smooth(sim.phaseTime, 1.6, 3.2) : 0;
    p.whiteout = this.mode === 'menu' ? 0 : whiteoutAmount(sim);
    p.aberration = damp(p.aberration, Math.min(1, smooth(this.trauma, 0.45, 1) * 0.9 + R.heat * R.heat * 0.2 * (ph === 'entry' ? 1 : 0) + this.kick * 0.25 * (sim.sinceImpact >= 0 ? 1 : 0)), 12, dt);
    const barsOn = this.mode === 'tour' ? (this.tour?.active ? 1 : 0) : this.mode === 'impact' ? 1 : this.mode === 'cinematic' && !R.live ? 1 : 0;
    p.bars = this.cut && this.mode === 'impact' ? 1 : damp(p.bars, barsOn, 5, dt); p.focus = damp(p.focus, slow, slow ? 9 : 2.5, dt); p.fade = this.mode === 'menu' ? this.dip : damp(p.fade, 0, 8, dt);
    p.sharpWithin = this.mode === 'chase' && this.view !== 2 ? this.dist + 40 : 8;
  }
}
