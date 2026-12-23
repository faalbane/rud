/**
 * Where the camera is, seen from the centre of the Earth. The simulation has two spaces, the level frame over the globe and the axes of a town, and both are true pieces of one world;
 * here they become one: a unit vector, a height, a rotation. Worked out in doubles, handed to the shaders in pieces that survive single precision, so that
 * nothing moves when the game changes from one space to the other, and a house stands on its own spot of the picture from any height (tests/eye.test.ts).
 */
import * as THREE from 'three';
import { GLOBE } from '../../config.ts';
import { DEG, dot, EARTH, mix, smooth } from './geo.ts';
import { Home } from './home.ts';
import { PLACES_AT } from './places.ts';
import type { FrameCtx } from '../module.ts';
import type { Quat, Vec3 } from '../../types.ts';

/**
 * The ship is 24 metres long in both spaces, and on the globe a metre stands for 637: hanging behind it there, the lens is 23 kilometres away, over a town 300 metres. The picture would jump by that much where the one becomes the other.
 * So the lens draws up to the ship while that is still on the globe, between these two heights (metres of the globe), until a metre between them is the one of a town. Nobody can see it: the ground is six hundred kilometres away.
 */
const AWAY = 1_500, CLOSE = 950, NEAR = 8;
/** Straight up at the camera and the directions of the world's axes, in ball space; as a matrix: world directions to ball space. */
export class Axes { readonly up: Vec3 = [0, 1, 0]; readonly x: Vec3 = [1, 0, 0]; readonly y: Vec3 = [0, 1, 0]; readonly z: Vec3 = [0, 0, 1]; readonly toBall = new THREE.Matrix3(); }
export class Eye extends Axes {
  /** The same for the picture of the Earth and all that is fixed to it, sky included; another set only until a launch is under way (home.ts). */ seen: Axes = this;
  /** Height of the camera over the sphere / its radius, and in real kilometres. */ e = 0.2; km = 1274;
  /** Real metres per game metre on the way from the ship to the camera; in a town it is the same for everything. */ scaleCam: number = GLOBE.REAL;
  /** Number of the place whose axes the world has; 0 on the globe. */ place = 0;
  private q0 = new THREE.Quaternion(); private q1 = new THREE.Quaternion(); private v = new THREE.Vector3(); readonly home = new Home(); private turned = new Axes();

  update(f: FrameCtx): void {
    const s = f.sim, a = f.alpha, cam = f.camera.matrixWorld.elements;
    if (s.globe) { // level frame: the centre of the Earth is straight below the ship
      const g = s.globe, r = s.rocket, q = this.q0.fromArray(g.framePrev).slerp(this.q1.fromArray(g.frame), a), px = mix(r.prev[0], r.pos[0], a), py = mix(r.prev[1], r.pos[1], a), pz = mix(r.prev[2], r.pos[2], a), S = (this.scaleCam = mix(GLOBE.REAL, NEAR, smooth(AWAY, CLOSE, py))), k = S / GLOBE.REAL;
      const x = cam[12] - px, y = cam[13] - py, z = cam[14] - pz; this.place = 0; this.turn.copy(q); this.at[0] = px; this.at[1] = pz; this.off.set(x, y, z).multiplyScalar(1 - k); this.axis(this.x, q, 1, 0, 0); this.axis(this.y, q, 0, 1, 0); this.axis(this.z, q, 0, 0, 1); this.over(x * k, py + y * k, z * k, GLOBE.R);
    } else { // town: a true piece of the ball that touches it at its middle, a little below its streets
      const d = s.origin ?? s.layout.def, B = PLACES_AT(s.place, d.lat, d.lon), t = d.turn * DEG, ct = Math.cos(t), st = Math.sin(t); this.scaleCam = s.scale; this.place = s.place; this.off.set(0, 0, 0);
      for (let i = 0; i < 3; i++) { this.x[i] = B.e[i] * ct - B.n[i] * st; this.y[i] = B.u[i]; this.z[i] = -(B.n[i] * ct + B.e[i] * st); } this.over(cam[12], cam[13] + SINK, cam[14], EARTH / s.scale);
    }
    this.e = Math.max(this.e, 1e-7); this.km = this.e * EARTH / 1000; pack(this); this.home.update(f); this.seen = this; if (!this.home.on) return;
    const A = (this.seen = this.turned), q = this.home.q; this.turn3(this.up, q, A.up); this.turn3(this.x, q, A.x); this.turn3(this.y, q, A.y); this.turn3(this.z, q, A.z); pack(A);
  }
  /** The eye stands at (x, h, z), h metres over the top of a ball of radius R that lies below the origin of the axes: what is straight up, and how high is that. (Written so that no digits are lost at the height of a man.) */
  private over(x: number, h: number, z: number, R: number): void {
    const l = Math.sqrt(x * x + (R + h) * (R + h) + z * z), U = this.up; for (let i = 0; i < 3; i++) U[i] = (this.x[i] * x + this.y[i] * (R + h) + this.z[i] * z) / l; this.e = (h * (2 * R + h) + x * x + z * z) / ((l + R) * R);
  }
  /** On the way to the Moon: straight up is where the nose points (f), north lies towards the upright of the trip (w, r: voyage.ts), and the Earth turns below, e of its radii away. */
  leave(f: THREE.Vector3, w: THREE.Vector3, r: THREE.Vector3, from: Readonly<Vec3>, turned: number, e: number): void {
    const c = Math.cos(turned), s = Math.sin(turned), U = this.up, lat = Math.hypot(from[0], from[2]) || 1; U[0] = from[0] * c - from[2] * s; U[1] = from[1]; U[2] = from[2] * c + from[0] * s;
    const nx = (-U[0] * U[1]) / lat, ny = lat, nz = (-U[2] * U[1]) / lat, ex = ny * U[2] - nz * U[1], ey = nz * U[0] - nx * U[2], ez = nx * U[1] - ny * U[0]; // north and east down there
    for (const [a, i] of [[this.x, 'x'], [this.y, 'y'], [this.z, 'z']] as const) { const R = -r[i], W = w[i], F = f[i]; a[0] = R * ex + W * nx + F * U[0]; a[1] = R * ey + W * ny + F * U[1]; a[2] = R * ez + W * nz + F * U[2]; }
    this.place = 0; this.scaleCam = GLOBE.REAL; this.off.set(0, 0, 0); this.e = e; this.km = (e * EARTH) / 1000; pack(this); this.seen = this;
  }
  /** Ball space to the ball space of the picture. */
  turn3(v: Vec3, q: THREE.Quaternion, out: Vec3): void { const w = this.v.fromArray(v).applyQuaternion(q); out[0] = w.x; out[1] = w.y; out[2] = w.z; }
  private axis(out: Vec3, q: THREE.Quaternion, x: number, y: number, z: number): void { const v = this.v.set(x, y, z).applyQuaternion(q); out[0] = v.x; out[1] = v.y; out[2] = v.z; }
  /** Globe only: turns level axes into ball axes; a point of ball space (metres, radius GLOBE.R) in the level frame; is it over the horizon of the camera? A = eye.seen for what stands on the ground. */
  readonly turn = new THREE.Quaternion(); private at = [0, 0]; private readonly off = new THREE.Vector3();
  level(b: Vec3, out: THREE.Vector3, A: Axes = this): THREE.Vector3 { return out.set(dot(A.x, b) + this.at[0], dot(A.y, b) - GLOBE.R, dot(A.z, b) + this.at[1]); }
  /** Where something that stands on the ground has to be drawn so that it stands there in the picture of the Earth, too: the lens of that picture draws up to the ship (AWAY, CLOSE) before the camera does. Things that fly are where they are. */
  stand(b: Vec3, out: THREE.Vector3): THREE.Vector3 { return this.level(b, out, this.seen).add(this.off); }
  above(b: Vec3, A: Axes = this): boolean {
    const R = GLOBE.R, U = A.up, h = R * (1 + this.e), l = Math.sqrt(dot(b, b)), c = dot(U, b) / l; return l > R && Math.acos(Math.min(1, Math.max(-1, c))) < Math.acos(Math.min(1, R / h)) + Math.acos(R / l);
  }
  /** Ball direction to world direction. */
  toWorld(b: Vec3, out: THREE.Vector3, A: Axes = this): THREE.Vector3 { return out.set(dot(A.x, b), dot(A.y, b), dot(A.z, b)); }
}
const pack = (a: Axes): void => { const { x: X, y: Y, z: Z } = a; a.toBall.set(X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]); };
/** Metres (game) by which the picture lies below y = 0 in a town: the sea of the near terrain is at -3. */
export const SINK = 3;
