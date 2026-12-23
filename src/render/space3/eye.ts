/**
 * Where the camera is, seen from the centre of the Earth. The simulation has two spaces (the level frame over the globe, the axes of a town) and three scales;
 * here they become one: a unit vector, a height, a rotation. Worked out in doubles, handed to the shaders in pieces that survive single precision, so that
 * nothing moves when the game changes from one space to the other.
 */
import * as THREE from 'three';
import { GLOBE } from '../../config.ts';
import { ARRIVE_SCALE } from '../../sim/globe.ts';
import { DEG, dot, EARTH, mix } from './geo.ts';
import { Home } from './home.ts';
import { PLACES_AT } from './places.ts';
import type { FrameCtx } from '../module.ts';
import type { Quat, Vec3 } from '../../types.ts';

/** At the moment of 'arrive' the height stays what it was: 1,400 m over the town are 900 m over the globe. */
const ARRIVE = ARRIVE_SCALE, STEP_UP = GLOBE.REAL / ARRIVE;
/** Straight up at the camera and the directions of the world's axes, in ball space; as a matrix: world directions to ball space. */
export class Axes { readonly up: Vec3 = [0, 1, 0]; readonly x: Vec3 = [1, 0, 0]; readonly y: Vec3 = [0, 1, 0]; readonly z: Vec3 = [0, 0, 1]; readonly toBall = new THREE.Matrix3(); }
export class Eye extends Axes {
  /** The same for the picture of the Earth and all that is fixed to it, sky included; another set only until a launch is under way (home.ts). */ seen: Axes = this;
  /** Height of the camera over the sphere / its radius, and in real kilometres. */ e = 0.2; km = 1274;
  /** 0 on the globe .. 1 in the town: how far the dive from one to the other has come. */ k = 0;
  /** Real metres per game metre, for the ship and (it lags behind, or the camera would jump at 'arrive') for the way from the ship to the camera. */ scale: number = GLOBE.REAL; scaleCam: number = GLOBE.REAL;
  /** Number of the place whose axes the world has; 0 on the globe. */ place = 0;
  private q0 = new THREE.Quaternion(); private q1 = new THREE.Quaternion(); private v = new THREE.Vector3(); private step = -1; readonly home = new Home(); private turned = new Axes(); private was: number = GLOBE.REAL; private is: number = GLOBE.REAL;

  update(f: FrameCtx): void {
    const s = f.sim, a = f.alpha, r = s.rocket, cam = f.camera.matrixWorld.elements, px = mix(r.prev[0], r.pos[0], a), py = mix(r.prev[1], r.pos[1], a), pz = mix(r.prev[2], r.pos[2], a);
    if (s.step !== this.step) { this.was = s.step === this.step + 1 ? this.is : s.scale; this.is = s.scale; this.step = s.step; }
    const S = this.scale = this.was === this.is ? this.is : this.was * Math.pow(this.is / this.was, a), dx = cam[12] - px, dy = cam[13] - py, dz = cam[14] - pz;
    if (s.globe) { // level frame: the centre of the Earth is straight below the ship
      const g = s.globe, q = this.q0.fromArray(g.framePrev).slerp(this.q1.fromArray(g.frame), a), R = GLOBE.R, h = py + dy; this.place = 0; this.k = 0; this.scaleCam = S; this.turn.copy(q); this.at[0] = px; this.at[1] = pz;
      this.axis(this.x, q, 1, 0, 0); this.axis(this.y, q, 0, 1, 0); this.axis(this.z, q, 0, 0, 1);
      const l = Math.sqrt(dx * dx + (R + h) * (R + h) + dz * dz), U = this.up; for (let i = 0; i < 3; i++) U[i] = (this.x[i] * dx + this.y[i] * (R + h) + this.z[i] * dz) / l;
      this.e = (h * (2 * R + h) + dx * dx + dz * dz) / ((l + R) * R);
    } else { // town: x and z are ways along the ground from its centre, so that the horizon stays level wherever one stands
      const d = s.origin ?? s.layout.def, squeeze = s.layout.def.squeeze, k = this.k = squeeze >= ARRIVE ? 1 : Math.min(1, Math.max(0, Math.log(ARRIVE / S) / Math.log(ARRIVE / squeeze))), C = this.scaleCam = S * Math.pow(STEP_UP, 1 - k), B = PLACES_AT(s.place, d.lat, d.lon), t = d.turn * DEG, ct = Math.cos(t), st = Math.sin(t);
      this.place = s.place; const ox = px * S + dx * C, oz = pz * S + dz * C, o = Math.sqrt(ox * ox + oz * oz), w = o / EARTH, cw = Math.cos(w), sw = Math.sin(w), ax = o > 1e-6 ? ox / o : 1, az = o > 1e-6 ? oz / o : 0;
      for (let i = 0; i < 3; i++) {
        const X = B.e[i] * ct - B.n[i] * st, Z = -(B.n[i] * ct + B.e[i] * st), out = X * ax + Z * az, side = X * -az + Z * ax, u = cw * B.u[i] + sw * out, along = cw * out - sw * B.u[i];
        this.up[i] = u; this.y[i] = u; this.x[i] = along * ax - side * az; this.z[i] = along * az + side * ax;
      }
      this.e = (py * S + dy * C + SINK * S * k) / EARTH; // the picture lies a little below the ground of the town
    }
    this.e = Math.max(this.e, 1e-7); this.km = this.e * EARTH / 1000; pack(this); this.home.update(f); this.seen = this; if (!this.home.on) return;
    const A = (this.seen = this.turned), q = this.home.q; this.turn3(this.up, q, A.up); this.turn3(this.x, q, A.x); this.turn3(this.y, q, A.y); this.turn3(this.z, q, A.z); pack(A);
  }
  /** On the way to the Moon: straight up is where the nose points (f), north lies towards the upright of the trip (w, r: voyage.ts), and the Earth turns below, e of its radii away. */
  leave(f: THREE.Vector3, w: THREE.Vector3, r: THREE.Vector3, from: Readonly<Vec3>, turned: number, e: number): void {
    const c = Math.cos(turned), s = Math.sin(turned), U = this.up, lat = Math.hypot(from[0], from[2]) || 1; U[0] = from[0] * c - from[2] * s; U[1] = from[1]; U[2] = from[2] * c + from[0] * s;
    const nx = (-U[0] * U[1]) / lat, ny = lat, nz = (-U[2] * U[1]) / lat, ex = ny * U[2] - nz * U[1], ey = nz * U[0] - nx * U[2], ez = nx * U[1] - ny * U[0]; // north and east down there
    for (const [a, i] of [[this.x, 'x'], [this.y, 'y'], [this.z, 'z']] as const) { const R = -r[i], W = w[i], F = f[i]; a[0] = R * ex + W * nx + F * U[0]; a[1] = R * ey + W * ny + F * U[1]; a[2] = R * ez + W * nz + F * U[2]; }
    this.place = 0; this.k = 0; this.scale = this.scaleCam = GLOBE.REAL; this.step = -1; this.e = e; this.km = (e * EARTH) / 1000; pack(this); this.seen = this;
  }
  /** Ball space to the ball space of the picture. */
  turn3(v: Vec3, q: THREE.Quaternion, out: Vec3): void { const w = this.v.fromArray(v).applyQuaternion(q); out[0] = w.x; out[1] = w.y; out[2] = w.z; }
  private axis(out: Vec3, q: THREE.Quaternion, x: number, y: number, z: number): void { const v = this.v.set(x, y, z).applyQuaternion(q); out[0] = v.x; out[1] = v.y; out[2] = v.z; }
  /** Globe only: turns level axes into ball axes; a point of ball space (metres, radius GLOBE.R) in the level frame; is it over the horizon of the camera? A = eye.seen for what stands on the ground. */
  readonly turn = new THREE.Quaternion(); private at = [0, 0];
  level(b: Vec3, out: THREE.Vector3, A: Axes = this): THREE.Vector3 { return out.set(dot(A.x, b) + this.at[0], dot(A.y, b) - GLOBE.R, dot(A.z, b) + this.at[1]); }
  above(b: Vec3, A: Axes = this): boolean {
    const R = GLOBE.R, U = A.up, h = R * (1 + this.e), l = Math.sqrt(dot(b, b)), c = dot(U, b) / l; return l > R && Math.acos(Math.min(1, Math.max(-1, c))) < Math.acos(Math.min(1, R / h)) + Math.acos(R / l);
  }
  /** Ball direction to world direction. */
  toWorld(b: Vec3, out: THREE.Vector3, A: Axes = this): THREE.Vector3 { return out.set(dot(A.x, b), dot(A.y, b), dot(A.z, b)); }
}
const pack = (a: Axes): void => { const { x: X, y: Y, z: Z } = a; a.toBall.set(X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]); };
/** Metres (game) by which the picture lies below y = 0 in a town: the sea of the near terrain is at -3. */
export const SINK = 3;
