/**
 * The way to the Moon: three days in nine seconds. What lies behind gets small, what lies ahead gets large, and the stack turns slowly between them. The simulation knows nothing of it: its clock stands still
 * meanwhile (game.ts), and whoever presses a key is there. Films have it short: "3 days later".
 *
 * Everything that is not the ship hangs on two directions: the nose (F) and an upright that turns round it. space3 puts Earth, sky and Moon on them, the director the camera.
 */
import * as THREE from 'three';
import type { Quat } from '../types.ts';

/** Seconds; how many of them nobody can skip (SPACE is still down from the burn); kilometres. */
export const VOYAGE = { LENGTH: 9.6, HOLD: 0.6, KM: 384_400 } as const;
const EARTH = 6371, MOON = 1737.4, FROM = Math.log(0.0202 / (1 - 0.0202)), TO = Math.log(0.9905 / (1 - 0.9905)), /** Turns of the stack, radians a second: nobody wants one side done and the other raw. */ TURN = 0.17;
const clamp = (x: number) => Math.min(1, Math.max(0, x)), smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** How much of the way lies behind us at second t: every second adds the same share, first to what we have left, then to what is still ahead. */
export const wayAt = (t: number): number => { const u = clamp(t / VOYAGE.LENGTH); return 1 / (1 + Math.exp(-(FROM + (TO - FROM) * (u - 0.06 * Math.sin(2 * Math.PI * u))))); };
/** Height over the Earth in its radii, distance from the middle of the Moon in its radii. */
export const earthAt = (t: number): number => Math.max(0.15, (wayAt(t) * VOYAGE.KM) / EARTH - 1);
export const moonAt = (t: number): number => ((1 - wayAt(t)) * VOYAGE.KM) / MOON;

/** Nose, upright and right hand of the trip, in the axes of the world. The sun stands to the right and goes from ahead to behind, so that whatever the camera looks at has it in the face. */
export class Trip {
  readonly f = new THREE.Vector3(); readonly w = new THREE.Vector3(); readonly r = new THREE.Vector3(); readonly sun = new THREE.Vector3(); private q = new THREE.Quaternion();
  set(ship: Readonly<Quat>, t: number): this {
    const { f, w, r } = this; f.set(0, 0, -1).applyQuaternion(this.q.fromArray(ship)); w.set(0, 1, 0).addScaledVector(f, -f.y).normalize().applyQuaternion(this.q.setFromAxisAngle(f, -TURN * t)); r.crossVectors(f, w); this.sun.set(0, 0, 0).addScaledVector(r, 0.72).addScaledVector(w, 0.42).addScaledVector(f, 0.50 - 0.86 * smooth(3.4, 7.4, t)).normalize(); return this;
  }
}

/** Camera round the stack: seconds to angle off the nose (0 = in front, looking back at the Earth; 180 = behind, looking at the Moon), metres, lens. */
export function seat(t: number, out: { turn: number; far: number; rise: number; fov: number }): void {
  const u = smooth(3.0, 6.9, t); out.turn = 5 + 1.1 * Math.min(t, 3.5) + 164.5 * u + 3 * smooth(6.5, 9.6, t); out.rise = 3 + 10 * Math.sin(Math.PI * u) + 1.5 * u; out.far = 118 + 26 * Math.sin(Math.PI * u) + 12 * u - 10 * smooth(7, 9.6, t); out.fov = 52 - 4 * smooth(6.5, 9.6, t);
}
export const smooth01 = (x: number): number => smooth(0, 1, x);
