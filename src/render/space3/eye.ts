/**
 * Where the camera is, seen from the centre of the Earth. The simulation has two spaces (the level frame over the globe, the axes of a town) and three scales;
 * here they become one: a unit vector, a height, a rotation. Worked out in doubles, handed to the shaders in pieces that survive single precision, so that
 * nothing moves when the game changes from one space to the other.
 */
import * as THREE from 'three';
import { GLOBE } from '../../config.ts';
import { ARRIVE_SCALE } from '../../sim/globe.ts';
import { DEG, dot, EARTH, mix } from './geo.ts';
import { PLACES_AT } from './places.ts';
import type { FrameCtx } from '../module.ts';
import type { Quat, Vec3 } from '../../types.ts';

/** At the moment of 'arrive' the height stays what it was: 1,400 m over the town are 900 m over the globe. */
const ARRIVE = ARRIVE_SCALE, STEP_UP = GLOBE.REAL / ARRIVE;
export class Eye {
  /** Straight up at the camera, ball space. */ readonly up: Vec3 = [0, 1, 0];
  /** Height of the camera over the sphere / its radius, and in real kilometres. */ e = 0.2; km = 1274;
  /** World directions to ball space (columns = world axes). */ readonly x: Vec3 = [1, 0, 0]; readonly y: Vec3 = [0, 1, 0]; readonly z: Vec3 = [0, 0, 1];
  readonly toBall = new THREE.Matrix3();
  /** 0 on the globe .. 1 in the town: how far the dive from one to the other has come. */ k = 0;
  /** Real metres per game metre, for the ship and (it lags behind, or the camera would jump at 'arrive') for the way from the ship to the camera. */ scale: number = GLOBE.REAL; scaleCam: number = GLOBE.REAL;
  /** Number of the place whose axes the world has; 0 on the globe. */ place = 0;
  private q0 = new THREE.Quaternion(); private q1 = new THREE.Quaternion(); private v = new THREE.Vector3(); private step = -1; private was: number = GLOBE.REAL; private is: number = GLOBE.REAL;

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
    this.e = Math.max(this.e, 1e-7); this.km = this.e * EARTH / 1000; const X = this.x, Y = this.y, Z = this.z; this.toBall.set(X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]);
  }
  private axis(out: Vec3, q: THREE.Quaternion, x: number, y: number, z: number): void { const v = this.v.set(x, y, z).applyQuaternion(q); out[0] = v.x; out[1] = v.y; out[2] = v.z; }
  /** Globe only: turns level axes into ball axes; a point of ball space (metres, radius GLOBE.R) in the level frame; is it over the horizon of the camera? */
  readonly turn = new THREE.Quaternion(); private at = [0, 0];
  level(b: Vec3, out: THREE.Vector3): THREE.Vector3 { return out.set(dot(this.x, b) + this.at[0], dot(this.y, b) - GLOBE.R, dot(this.z, b) + this.at[1]); }
  above(b: Vec3): boolean {
    const R = GLOBE.R, U = this.up, h = R * (1 + this.e), l = Math.sqrt(dot(b, b)), c = dot(U, b) / l; return l > R && Math.acos(Math.min(1, Math.max(-1, c))) < Math.acos(Math.min(1, R / h)) + Math.acos(R / l);
  }
  /** Ball direction to world direction. */
  toWorld(b: Vec3, out: THREE.Vector3): THREE.Vector3 { return out.set(dot(this.x, b), dot(this.y, b), dot(this.z, b)); }
}
/** Metres (game) by which the picture lies below y = 0 in a town: the sea of the near terrain is at -3. */
export const SINK = 3;
