/** Small tools for moving cameras: critically damped springs that are exact for any frame time, angles, and the pose they all end in. */
import * as THREE from 'three';

export const { clamp, lerp, smoothstep: smooth, degToRad: rad } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3();
export const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
export const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export const ease = (t: number) => { const x = clamp(t, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };
/** The smaller of two numbers, handed over without a kink while they are within k of each other. */
export const softMin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** One number on a critically damped spring: gets there as fast as possible without overshooting, and without lagging behind a target that moves steadily (vt). */
export class Spring {
  v = 0; constructor(public x = 0) {}
  jump(x: number, v = 0): void { this.x = x; this.v = v; }
  to(target: number, omega: number, dt: number, vt = 0): number {
    const d = this.x - target + vt * dt, w = this.v - vt, k = (w + omega * d) * dt, e = Math.exp(-omega * dt); this.x = target + (d + k) * e; this.v = vt + (w - omega * k) * e; return this.x;
  }
  /** The same on a circle. */
  turn(target: number, omega: number, dt: number, vt = 0): number { this.x = target + wrap(this.x - target); return this.to(target, omega, dt, vt); }
}
export class Spring3 {
  readonly p = new THREE.Vector3(); readonly v = new THREE.Vector3(); private s = new Spring();
  jump(p: THREE.Vector3, v?: THREE.Vector3): void { this.p.copy(p); if (v) this.v.copy(v); else this.v.set(0, 0, 0); }
  to(t: THREE.Vector3, omega: number, dt: number, vt?: THREE.Vector3, omegaY = omega): THREE.Vector3 {
    const s = this.s; s.jump(this.p.x, this.v.x); s.to(t.x, omega, dt, vt?.x ?? 0); this.p.x = s.x; this.v.x = s.v; s.jump(this.p.y, this.v.y); s.to(t.y, omegaY, dt, vt?.y ?? 0); this.p.y = s.x; this.v.y = s.v;
    s.jump(this.p.z, this.v.z); s.to(t.z, omega, dt, vt?.z ?? 0); this.p.z = s.x; this.v.z = s.v; return this.p;
  }
}
/** Unit vector along a heading and an elevation (yaw 0 = -Z, positive = left), and the one that is "up" for it: never parallel, not even looking straight down. */
export const along = (yaw: number, pitch: number, out: THREE.Vector3) => { const c = Math.cos(pitch); return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c); };
export const above = (yaw: number, pitch: number, out: THREE.Vector3) => { const s = Math.sin(pitch); return out.set(Math.sin(yaw) * s, Math.cos(pitch), Math.cos(yaw) * s); };

/** What one camera wants: where, turned how, vertical angle of view in degrees. */
export interface Rig { readonly p: THREE.Vector3; readonly q: THREE.Quaternion; fov: number }
export const newRig = (): Rig => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 58 });
export const copyRig = (a: Rig, b: Rig): Rig => { a.p.copy(b.p); a.q.copy(b.q); a.fov = b.fov; return a; };
const E = new THREE.Euler(0, 0, 0, 'YXZ'), M = new THREE.Matrix4();
/** Turn a rig by heading, elevation and roll. */
export const headTo = (r: Rig, yaw: number, pitch: number, roll: number) => { r.q.setFromEuler(E.set(pitch, yaw, roll)); };
/** Turn a rig towards a point. */
export const lookTo = (r: Rig, at: THREE.Vector3) => { r.q.setFromRotationMatrix(M.lookAt(r.p, at, UP)); };

/** Whatever is steered or followed, between two steps of the simulation. */
export interface Subject {
  readonly p: THREE.Vector3; readonly v: THREE.Vector3; /** Unit vector along the nose. */ readonly f: THREE.Vector3; /** Heading, nose and lean over the ground straight below: the Earth is a ball, and a hundred kilometres before a town up is not the up of its streets. */ yaw: number; pitch: number; roll: number;
  /** Turns the axes in which that is meant (+Y away from the Earth) into those of the world: a tenth of a degree over the town, nothing on the globe. */ readonly level: THREE.Quaternion; /** Real metres above the ground. */ high: number;
  speed: number; /** Seconds of the world per second of the audience. */ rate: number;
}
export const newSubject = (): Subject => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), f: new THREE.Vector3(0, 0, -1), yaw: 0, pitch: 0, roll: 0, level: new THREE.Quaternion(), high: 0, speed: 0, rate: 1 });
/** Straight up at a point of a town (its ground is a ball of radius R), as the rotation that puts +Y there. */
export const levelAt = (p: THREE.Vector3, R: number, out: THREE.Quaternion): THREE.Quaternion => { const l = Math.hypot(p.x, R + p.y, p.z); return out.setFromUnitVectors(UP, V.set(p.x / l, (R + p.y) / l, p.z / l)); };
