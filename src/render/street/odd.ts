/** The things people take a picture of: what hangs in the air over a town, what nobody will confirm, a private person in the woods, and a donut. */
import * as THREE from 'three';
import { SIM_DT } from '../../config.ts';
import { visitorAt } from '../../sim/visitors.ts';
import type { AirborneDef, BodyState, PlaceLayout, SimEvent, Vec3, VisitorDef } from '../../types.ts';
import { groundY } from '../land/height.ts';
import type { FrameCtx } from '../module.ts';
import type { Shape, Store } from './data.ts';
import type { Mover } from './draw.ts';

export const ODD = 200;
const TAU = Math.PI * 2, smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a: number, b: number, t: number): number => a + (b - a) * t, hump = (a: number, b: number, c: number, d: number, t: number): number => smooth(a, b, t) * (1 - smooth(c, d, t)), wrap = (a: number): number => a - TAU * Math.round(a / TAU);
const Q = new THREE.Quaternion(), Q1 = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), V = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
interface Flyer { def: AirborneDef; at: number; n: number; fell: number; vx: number; vy: number; vz: number; x: number; y: number; z: number; floor: number; seed: number }
interface Craft { def: VisitorDef; at: number; gone: number; pos: [number, number, number]; was: [number, number, number]; lean: THREE.Vector3; yaw: number; ring: number }
const HUBS: readonly [number, number][] = [[3.45, 2.99], [-3.45, 2.99], [3.45, -2.99], [-3.45, -2.99]];

export class Odd {
  private n = 0; private flyers: Flyer[] = []; private craft: Craft[] = []; private biped: Biped | null = null; private donut = -1; private l: PlaceLayout | null = null; private donutBody = -1;
  constructor(private store: Store, private data: Float32Array, private movers: Mover[], private first: number) { const any = store.shapes.get('drone')!; for (let i = 0; i < ODD; i++) movers[first + i] = { shape: any, x: 0, y: 0, z: 0, r: 1, on: false, mode: -1, far: 4000, shadow: true }; }
  /** A slot for a model of ours; returns its number or -1. */
  private slot(name: string, scale = 1, o: { on?: number; spin?: number; far?: number; r?: number; shadow?: boolean } = {}): number {
    const s = this.store.shapes.get(name); if (!s || this.n >= ODD) return -1; const i = this.n++, M = this.movers[this.first + i], b = s[0].box, k = (this.first + i) * 16; M.shape = s as readonly Shape[]; M.on = true; M.far = o.far ?? 4000; M.shadow = o.shadow ?? true; M.r = o.r ?? Math.max(Math.hypot(b[0], b[1], b[2]), Math.hypot(b[3], b[4], b[5])) * scale; this.data.set([0, -900, 0, scale, 0, 0, 0, 1, 1, 1, 1, (i * 0.618) % 1, 0, o.spin ?? 0, o.on ?? 1, -999], k); return i;
  }
  private put(i: number, x: number, y: number, z: number, q: THREE.Quaternion): void { if (i < 0) return; const k = (this.first + i) * 16, d = this.data, M = this.movers[this.first + i]; d[k] = M.x = x; d[k + 1] = M.y = y; d[k + 2] = M.z = z; d[k + 4] = q.x; d[k + 5] = q.y; d[k + 6] = q.z; d[k + 7] = q.w; }
  private show(i: number, on: boolean): void { if (i >= 0) this.movers[this.first + i].on = on; }
  private set(i: number, k: number, v: number): void { this.data[(this.first + i) * 16 + k] = v; }

  load(l: PlaceLayout): void {
    this.l = l; this.n = 0; this.flyers = []; this.craft = []; this.biped = null; this.donut = -1; for (let i = 0; i < ODD; i++) this.movers[this.first + i].on = false;
    for (const def of l.airborne) { const at = this.n, S = { x: def.x, y: def.y, z: def.z }; if (def.type === 'drone') { this.slot('drone', 1, { far: 2200 }); for (let i = 0; i < 4; i++) this.slot('rotor', 1, { spin: 46 * (i === 0 || i === 3 ? 1 : -1), far: 500, shadow: false }); } else if (def.type === 'banner') { this.slot('banner'); this.slot('flag', 1, { r: 30 }); } else this.slot(def.type); this.flyers.push({ def, at, n: this.n - at, fell: -1, vx: 0, vy: 0, vz: 0, ...S, floor: groundY(l, S.x, S.z), seed: (def.id * 0.618) % 1 }); }
    for (const def of l.visitors) this.craft.push({ def, at: this.slot(def.type === 'ufo' ? 'saucer' : 'mint', def.r / (def.type === 'ufo' ? 9 : 6.5) > 0.5 ? Math.min(1.4, def.r / (def.type === 'ufo' ? 9 : 6.5)) : 1, { spin: def.type === 'ufo' ? 0.9 : 0, far: 3500 }), gone: -1, pos: [0, 0, 0], was: [0, 0, 0], lean: new THREE.Vector3(), yaw: 0, ring: 0 });
    if (l.donut) { this.donut = this.slot('donut', l.donut.R / 5.6); this.place(l); }
    if (l.base) { const F = l.base.fence, x = F.x - 0.36 * F.w, z = F.z + 0.34 * F.d, i = this.slot('dish', 1, { spin: 0.75, far: 1500 }); this.put(i, x, groundY(l, x, z) + 8.7, z, Q.identity()); }
    if (l.biped) { const s: number[] = []; for (const p of ['biTorso', 'biHead', 'biUpper', 'biUpper', 'biFore', 'biFore', 'biThigh', 'biThigh', 'biShin', 'biShin']) s.push(this.slot(p, SIZE, { far: 420 })); this.biped = new Biped(l, (i, p, q) => this.put(s[i], p.x, p.y, p.z, q), (on) => { for (const i of s) this.show(i, on); }); }
  }
  private place(l: PlaceLayout): void { const D = l.donut!; this.put(this.donut, D.x, D.y, D.z, Q.setFromAxisAngle(Y, D.yaw)); this.donutBody = -1; }
  /** Shot out of the sky: it comes down as what is left of it. */
  down(e: Extract<SimEvent, { t: 'airborne' }>): void { const F = this.flyers.find((f) => f.def.id === e.id); if (!F || F.fell >= 0) return; F.fell = 0; const v = Math.hypot(...e.vel), k = Math.min(1, 34 / Math.max(1, v)); F.vx = e.vel[0] * k; F.vy = e.vel[1] * k * 0.5; F.vz = e.vel[2] * k; if (F.def.type === 'weatherballoon') { this.set(F.at, 12, -3.2); F.vy = -2; } else for (let i = 0; i < F.n; i++) this.set(F.at + i, 13, F.def.type === 'drone' && i ? 0 : 0.8); }
  hit(id: number): void { const c = this.craft[id]; if (c && c.gone < 0) c.gone = 0; }
  leave(yaw: number): void { this.biped?.leave(yaw); }
  reset(): void { const l = this.l; if (l) this.load(l); }

  update(f: FrameCtx): boolean {
    const l = this.l; if (!l) return false; const t = f.time, { sim } = f, dt = Math.min(f.dt, 0.05);
    for (const F of this.flyers) {
      const d = F.def, s = F.seed * TAU; let x = d.x, y = d.y, z = d.z; if (F.fell < 0 && sim.airborneHit[d.id] && f.phase !== 'approach') F.fell = 0;
      if (F.fell >= 0) { // drag, gravity, ground
        F.fell += dt; const light = d.type === 'weatherballoon' ? 0.7 : d.type === 'blimp' ? 0.22 : d.type === 'banner' ? 0.10 : 0.16, g = d.type === 'blimp' ? 3.2 : 9.8, low = F.floor + (d.type === 'blimp' ? 3.4 : d.type === 'weatherballoon' ? 8.8 : 0.8); if (F.y > low) { F.vy -= g * dt; const k = Math.exp(-light * dt); F.vx *= k; F.vy *= k; F.vz *= k; F.x += F.vx * dt; F.y = Math.max(low, F.y + F.vy * dt); F.z += F.vz * dt; if (F.y > low) F.floor = groundY(l, F.x, F.z); } x = F.x; y = F.y; z = F.z;
        const w = F.y > low ? F.fell : (F.vy = 0) + F.fell * 0; if (F.y > low) F.vx += 0; Q.setFromEuler(E.set(d.type === 'blimp' ? -Math.min(0.6, w * 0.12) : Math.min(1.1, w * 0.8), d.yaw + w * (d.type === 'drone' ? 7 : 0.5), d.type === 'drone' ? w * 3.1 : w * 0.3)); if (F.y <= low) Q.setFromEuler(E.set(0.25, d.yaw + F.seed * 5, d.type === 'drone' ? Math.PI + 0.2 : 0.35)); this.put(F.at, x, y, z, Q);
      } else {
        if (d.type === 'blimp') { x += Math.sin(t * 0.05 + s) * 5; y += Math.sin(t * 0.13 + s) * 1.2; Q.setFromEuler(E.set(Math.sin(t * 0.11) * 0.02, d.yaw + Math.sin(t * 0.05) * 0.05, Math.sin(t * 0.17) * 0.015)); }
        else if (d.type === 'weatherballoon') { x += Math.sin(t * 0.21 + s) * 1.6; y += Math.sin(t * 0.16 + s * 2) * 1.1; Q.setFromEuler(E.set(Math.sin(t * 0.5 + s) * 0.05, d.yaw + t * 0.05, Math.cos(t * 0.43 + s) * 0.05)); }
        else if (d.type === 'drone') { x += Math.sin(t * 0.9 + s) * 0.5; y += Math.sin(t * 1.3 + s * 3) * 0.3; z += Math.cos(t * 0.7 + s) * 0.5; Q.setFromEuler(E.set(Math.sin(t * 1.1 + s) * 0.05, d.yaw + Math.sin(t * 0.3 + s) * 0.15, Math.cos(t * 0.9 + s) * 0.05)); }
        else { const w = Math.sin(t * 0.22 + s) * 7; x += -Math.sin(d.yaw) * w; z += -Math.cos(d.yaw) * w; y += Math.sin(t * 0.6 + s) * 0.8; Q.setFromEuler(E.set(Math.sin(t * 0.6 + s) * 0.03, d.yaw, Math.sin(t * 0.47 + s) * 0.06)); }
        this.put(F.at, x, y, z, Q);
      }
      if (d.type === 'drone') for (let i = 0; i < 4; i++) { P.set(HUBS[i][0], 1.18, HUBS[i][1]).applyQuaternion(Q); this.put(F.at + 1 + i, x + P.x, y + P.y, z + P.z, Q); } else if (d.type === 'banner') this.put(F.at + 1, x, y, z, F.fell < 0 ? Q.setFromAxisAngle(Y, d.yaw) : Q);
    }
    const H = 0.02, st = sim.time - SIM_DT * (1 - f.alpha); for (const c of this.craft) {
      const d = c.def, k = (this.first + c.at) * 16; if (c.at < 0) continue; if (sim.visitorHit?.[d.id]) { if (c.gone < 0) c.gone = 0; } if (c.gone >= 0) { c.gone += dt; if (c.gone > 0.16) { this.show(c.at, false); continue; } } else { visitorAt(d, st, c.pos); visitorAt(d, Math.max(0, st - H), c.was); }
      const vx = (c.pos[0] - c.was[0]) / H, vy = (c.pos[1] - c.was[1]) / H, vz = (c.pos[2] - c.was[2]) / H, sp = Math.hypot(vx, vy, vz), hover = 1 - smooth(4, 130, sp), a = 1 - Math.exp(-dt * 9), size = c.gone < 0 ? 1 : Math.max(0.001, 1 - c.gone / 0.16); this.data[k + 3] = (d.type === 'ufo' ? 1 : 1) * size * (d.type === 'ufo' ? Math.max(0.6, d.r / 9) : Math.max(0.6, d.r / 6.5));
      if (d.type === 'ufo') { c.lean.lerp(V.set(vz, 0, -vx).multiplyScalar(Math.min(0.55, sp / 1500) / Math.max(1, sp)), a); V.copy(c.lean); V.x += hover * 0.05 * Math.sin(t * 1.3 + d.id * 2); V.z += hover * 0.05 * Math.cos(t * 1.1 + d.id); const an = V.length(); Q.setFromAxisAngle(an > 1e-5 ? V.multiplyScalar(1 / an) : Y, an); this.data[k + 14] = 0.35 + 0.65 * hover; }
      else { if (sp > 30) { c.yaw += wrap(Math.atan2(-vx, -vz) - c.yaw) * a; c.ring = 1; } else c.ring *= Math.exp(-dt * 1.4); Q.setFromEuler(E.set(Math.sin(t * 9) * 0.10 * c.ring * hover + 0.05 * Math.sin(t * 0.9 + d.id), c.yaw + hover * 0.25 * Math.sin(t * 0.35 + d.id), Math.cos(t * 7.6) * 0.12 * c.ring * hover)); }
      this.put(c.at, c.pos[0], c.pos[1] + hover * 0.4 * Math.sin(t * 1.7 + d.id), c.pos[2], Q);
    }
    if (l.donut) { // standing on its cradle until somebody wakes it, then wherever physics has it
      const B = sim.bodies; let b: BodyState | undefined = B[this.donutBody]; if (b?.kind !== 'donut') { this.donutBody = -1; for (let i = 0; i < B.length; i++) if (B[i].kind === 'donut') { this.donutBody = i; break; } b = B[this.donutBody]; }
      if (b) { this.show(this.donut, !b.hidden); const a = f.alpha, p = b.prev, q = b.pos; Q.set(b.prevQuat[0], b.prevQuat[1], b.prevQuat[2], b.prevQuat[3]).slerp(Q1.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]), a); this.put(this.donut, mix(p[0], q[0], a), mix(p[1], q[1], a), mix(p[2], q[2], a), Q); }
    }
    this.biped?.update(f); return this.flyers.length + this.craft.length > 0 || !!this.biped || this.donutBody >= 0;
  }
  /** For cameras and other people's light: where the visitors are. */
  get visitors(): readonly { pos: Vec3 }[] { return this.craft; }
}

const HIP = 1.50, THIGH = 0.76, SHIN = 0.70, STRIDE = 2.7, SIZE = 1.16;
type Put = (i: number, p: THREE.Vector3, q: THREE.Quaternion) => void;
const enum B { torso, head, upperL, upperR, foreL, foreR, thighL, thighR, shinL, shinR }
/** Large, shaggy, private. Everything he does is a function of the time since somebody landed next to him, so a replay shows the same performance: he ducks, throws up his arms, turns round and walks off, looks back once, shakes his head. */
class Biped {
  private yaw1: number; private event = NaN; private gone = false; private q = Array.from({ length: 10 }, () => new THREE.Quaternion()); private p = Array.from({ length: 10 }, () => new THREE.Vector3()); private hip = new THREE.Vector3(); private knee = new THREE.Vector3(); private foot = new THREE.Vector3(); private d = new THREE.Vector3(); private f = new THREE.Vector3(); private x = new THREE.Vector3(); private y = new THREE.Vector3(); private m = new THREE.Matrix4();
  constructor(private l: PlaceLayout, private put: Put, private show: (on: boolean) => void) { this.yaw1 = l.biped!.yaw; }
  leave(yaw: number): void { this.event = yaw; this.yaw1 = yaw + 0.12; }
  private joint(i: number, parent: number, x: number, y: number, z: number, pitch: number, yaw: number, roll: number): void { this.p[i].set(x, y, z).multiplyScalar(SIZE).applyQuaternion(this.q[parent]).add(this.p[parent]); this.q[i].copy(this.q[parent]).multiply(Q.setFromEuler(E.set(pitch, yaw, roll))); this.put(i, this.p[i], this.q[i]); }
  /** A bone whose top is at A and whose far end is at C, front towards this.f. */
  private bar(i: number, A: THREE.Vector3, C: THREE.Vector3): void { const y = this.y.subVectors(A, C).normalize(), z = this.d.copy(this.f).negate().addScaledVector(y, this.f.dot(y)).normalize(), x = this.x.crossVectors(y, z); this.q[i].setFromRotationMatrix(this.m.makeBasis(x, y, z)); this.p[i].copy(A); this.put(i, A, this.q[i]); }
  update(c: FrameCtx): void {
    const b = this.l.biped!, at = c.sim.bipedAt ?? -1, T = at < 0 ? -1 : Math.max(0, (c.sim.step - at - 1 + c.alpha) * SIM_DT), t = c.time, k = SIZE; if (at < 0 && this.gone) { this.gone = false; this.show(true); } if (this.gone) return; if (T >= 0 && Number.isNaN(this.event)) this.leave(b.yaw + 2.2);
    const u = Math.max(0, T - 2.3), D = u < 1 ? 1.05 * u * u : 2.1 * (u - 0.5), turn = wrap(this.yaw1 - b.yaw), yaw = b.yaw + turn * smooth(1.25, 2.6, T), dx = -Math.sin(this.yaw1), dz = -Math.cos(this.yaw1), walk = smooth(0, 0.9, u), px = b.x + dx * D, pz = b.z + dz * D; if (D > 170) { this.gone = true; this.show(false); return; }
    const gy = groundY(this.l, px, pz), p = D / STRIDE, shock = T >= 0 ? hump(0, 0.10, 0.18, 0.42, T) : 0, rage = T >= 0 ? hump(0.30, 0.55, 1.25, 1.75, T) : 0, pose = T >= 0 ? hump(4.9, 5.5, 6.7, 7.4, T) : 0, bah = T >= 0 ? hump(9, 9.4, 10, 10.6, T) : 0, bob = walk * (0.045 * Math.cos(TAU * 2 * p + 0.5) - 0.085) - 0.2 * shock + 0.03 * rage - 0.012 * (1 - walk) * (1 - Math.cos(t * 1.7)), sway = walk * 0.06 * Math.sin(TAU * p + 0.4) + (1 - walk) * 0.035 * Math.sin(t * 0.43), sx = Math.cos(yaw), sz = -Math.sin(yaw);
    const hipYaw = walk * 0.13 * Math.sin(TAU * p), lean = walk * 0.2 + 0.1 * shock - 0.08 * rage + 0.05; this.p[B.torso].set(px + sx * sway * k, gy + (HIP + bob) * k, pz + sz * sway * k); this.q[B.torso].setFromEuler(E.set(-lean * 1.1 - 0.012 * Math.sin(t * 1.9) + 0.1 * rage, yaw - hipYaw * 0.4, walk * 0.03 * Math.sin(TAU * p) + 0.04 * bah)); this.put(B.torso, this.p[B.torso], this.q[B.torso]);
    // where he would like to look: about, at the commotion, straight ahead, or once over his shoulder at whoever is filming
    const cx = c.camera.position.x - px, cz = c.camera.position.z - pz, cy = c.camera.position.y - gy - 2.8 * k, cam = Math.max(-1.6, Math.min(1.6, wrap(Math.atan2(-cx, -cz) - yaw))), noise = Number.isNaN(this.event) ? 0 : Math.max(-1.2, Math.min(1.2, wrap(this.event + Math.PI - yaw))), idle = 0.55 * Math.sin(t * 0.31) * smooth(-0.2, 0.6, Math.sin(t * 0.17)), stare = T < 0 ? 0 : hump(0.05, 0.3, 1.5, 2.2, T), look = mix(mix(T < 0 ? idle : 0.08 * Math.sin(TAU * 2 * p), noise, stare), cam, pose), nod = mix(T < 0 ? 0.05 + 0.08 * Math.sin(t * 0.23) : 0.1, Math.max(-0.35, Math.min(0.3, -Math.atan2(cy, Math.hypot(cx, cz)))), Math.max(pose, stare)), shake = T >= 0 ? hump(7.1, 7.3, 8.2, 8.5, T) * 0.26 * Math.sin((T - 7.1) * 11) : 0;
    this.joint(B.head, B.torso, 0, 0.95, -0.06, lean * 0.95 - nod - 0.12 * rage, look * 0.9 + shake, 0.05 * Math.sin(t * 0.3) * (1 - walk));
    for (let s = -1; s < 2; s += 2) { // arms hang forward, swing against the legs, go up in despair
      const cs = Math.sin(TAU * p) * s, scratch = T < 0 && s > 0 ? smooth(0.55, 0.8, Math.sin(t * 0.37 + 1)) : 0, wave = s > 0 ? bah : 0, hurl = rage * 0.07 * Math.sin(T * 31);
      this.joint(s < 0 ? B.upperL : B.upperR, B.torso, s * 0.28, 0.82, 0, 0.16 + walk * 0.62 * cs + 0.1 * lean - 0.35 * shock + rage * (2.55 + 0.12 * s) + hurl * s + scratch * 0.35 + wave * 1.5, 0, s * (0.13 + 0.05 * walk + 0.42 * rage + 0.35 * shock + 0.25 * scratch + 0.75 * wave)); this.joint(s < 0 ? B.foreL : B.foreR, s < 0 ? B.upperL : B.upperR, 0, -0.40, 0, 0.34 + walk * (0.22 + 0.3 * Math.max(0, cs)) + 0.55 * shock + 0.42 * rage + 0.9 * scratch + 0.1 * scratch * Math.sin(t * 13) + wave * (0.9 + 0.7 * Math.sin(T * 9)), s * (0.25 + 0.65 * scratch), 0);
    }
    for (let s = -1; s < 2; s += 2) { // feet: planted while they carry him, no sliding
      const off = s < 0 ? 0.5 : 0, c0 = p + off, n = Math.floor(c0), e0 = c0 - n, W = 0.62, w = e0 < W ? 0 : (e0 - W) / (1 - W), e = w * w * (3 - 2 * w), L = (n + W / 2 - off + e) * STRIDE, gx = b.x + dx * L + Math.cos(this.yaw1) * s * 0.13 * k, gz = b.z + dz * L - Math.sin(this.yaw1) * s * 0.13 * k, st = s > 0 ? smooth(1.35, 1.85, T) : smooth(1.85, 2.35, T), fy = b.yaw + turn * st, hx = b.x + Math.cos(fy) * s * 0.27 * k, hz = b.z - Math.sin(fy) * s * 0.27 * k, go = smooth(0.02, s < 0 ? 0.75 : 1.5, D), x = mix(hx, gx, go), z = mix(hz, gz, go), lift = Math.sin(w * Math.PI) * 0.2 * go + Math.sin(st * Math.PI) * 0.16 * +(Math.abs(turn) > 0.2);
      const H = this.hip.set(s * 0.17, -0.02, 0).multiplyScalar(k).applyQuaternion(this.q[B.torso]).add(this.p[B.torso]), A = this.foot.set(x, groundY(this.l, x, z) + (0.09 + lift) * k, z), l1 = THIGH * k, l2 = SHIN * k, d = this.d.subVectors(A, H); let len = d.length(); d.divideScalar(len); len = Math.min(len, l1 + l2 - 0.012); A.copy(H).addScaledVector(d, len); const y1 = mix(fy, this.yaw1, go) - s * 0.1, a = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)); this.f.set(-Math.sin(y1), 0, -Math.cos(y1)); const dot = this.f.dot(d); this.knee.copy(this.f).addScaledVector(d, -dot).normalize().multiplyScalar(h).add(H).addScaledVector(d, a);
      this.bar(s < 0 ? B.thighL : B.thighR, H, this.knee); this.bar(s < 0 ? B.shinL : B.shinR, this.knee, A);
    }
  }
}
