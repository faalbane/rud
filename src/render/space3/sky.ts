/** The light on the globe, and on the way down from it that of the place. The sun is not where it would be: it glides so that every place is flown to in its own hour of the day, and the launch is always bright. */
import * as THREE from 'three';
import { GLOBE } from '../../config.ts';
import { LOOK, past } from '../../descent.ts';
import { type LightPreset, mixPreset, PRESETS, sunVector } from '../light/index.ts';
import type { FrameCtx } from '../module.ts';
import type { Vec3 } from '../../types.ts';
import type { Eye } from './eye.ts';
import { basisAt, DEG, mix, smooth } from './geo.ts';
import { DUSK, SPOTS, spotOf } from './places.ts';

const S = basisAt(GLOBE.START[0], GLOBE.START[1]);
/** Over the launch point: 25 degrees up in the south-west. The first picture looks north by west (director/chase.ts), so the light comes over its left shoulder and the edge of the night crosses the horizon on its right. */
const at = (el: number, az: number): Vec3 => { const h = Math.cos(el * DEG), e = Math.sin(az * DEG) * h, n = Math.cos(az * DEG) * h, u = Math.sin(el * DEG); return [0, 1, 2].map((i) => S.e[i] * e + S.n[i] * n + S.u[i] * u) as Vec3; };
export const START_SUN = at(25, 232), START_UP = S.u;
/** Above it all: hard sun, black sky, and from below the light of the day side. */
export const SPACE: LightPreset = { ...PRESETS.space, exposure: 1.1, zenith: [0.022, 0.026, 0.036] };
/** What a ship sees of the night: the Moon from one side, hardly anything from below. */
const NIGHT = { sun: [0.62, 0.80, 1.15], ground: [0.02, 0.03, 0.05] } as const;
/** So far ahead of the ship lies the middle of the ground one sees, as a share of the way to the edge of the world (0.59 radians from where a flight begins). */
const AHEAD = 0.61;
export class GlobeLight {
  /** The lamp of the night (ball space): a good way up over what the picture shows, opposite the sun, so that clouds have a bright side and the sea a glint. dark = how much of a night it is there, 0..1. */ readonly lamp: Vec3 = [0, 1, 0]; dark = 0; private ahead: Vec3 = [0, 1, 0]; private own: LightPreset = { ...SPACE, sun: [...SPACE.sun], ground: [...SPACE.ground] };
  /** Ball space. */ readonly sun: Vec3 = [...START_SUN]; readonly out: { preset: LightPreset; sun: THREE.Vector3 } = { preset: SPACE, sun: new THREE.Vector3(0, 1, 0) };
  /** Sine of the sun's height below which the lamps are on. */ dusk = DUSK; private goal: Vec3 = [...START_SUN]; private fresh = true; private v = new THREE.Vector3();
  reset(): void { this.fresh = true; }
  /** On the way to the Moon it is where the trip wants it (voyage.ts). */
  hold(sun: THREE.Vector3, eye: Eye): void { const s = this.sun, { x, y, z } = eye; for (let i = 0; i < 3; i++) s[i] = x[i] * sun.x + y[i] * sun.y + z[i] * sun.z; this.dusk = DUSK; this.out.sun.copy(sun); this.out.preset = SPACE; }
  /** high = real metres of the ship over the ground. */
  update(f: FrameCtx, eye: Eye, high: number): void {
    const g = this.goal, U = eye.up, A = this.ahead, town = f.sim.globe ? null : PRESETS[f.sim.layout.def.light], here = spotOf(f.sim.place), near = past(high, LOOK.light), y = f.sim.rocket.yaw, on = AHEAD * Math.acos(1 / (1 + eye.e)), ca = Math.cos(on), sa = -Math.sin(on), sy = Math.sin(y) * sa, cy = Math.cos(y) * sa; let w = 0, dusk = here?.dusk ?? (town ? DUSK : 0); for (let i = 0; i < 3; i++) A[i] = U[i] * ca + eye.x[i] * sy + eye.z[i] * cy;
    if (town) { const v = sunVector(town, this.v); for (let i = 0; i < 3; i++) g[i] = eye.x[i] * v.x + eye.y[i] * v.y + eye.z[i] * v.z; } // open sea has an hour of its own, too: from the edge of the air the sun is on its way there
    else { // every place pulls the sun to where it wants it, the nearest by far the most; the launch point is one of them
      g[0] = g[1] = g[2] = 0; let late = 0; const pull = (at: Vec3, sun: Vec3, lamps: number) => { const d = Math.max(1 - (at[0] * U[0] + at[1] * U[1] + at[2] * U[2]), 1e-5), p = 1 / (d * d); dusk += lamps * p; if (lamps > 0.15) late += p; g[0] += sun[0] * p; g[1] += sun[1] * p; g[2] += sun[2] * p; w += p; };
      pull(START_UP, START_SUN, DUSK); for (const s of SPOTS) pull(s.basis.u, s.sun, s.dusk); dusk /= w;
      const l = Math.hypot(g[0], g[1], g[2]) || 1; for (let i = 0; i < 3; i++) g[i] /= l;
      // Day in the picture: at least 12 degrees of sun over the ground one flies towards. Only round a place whose lamps are on (Tokyo, Paris) the night is allowed, and there it is the show.
      const up = g[0] * A[0] + g[1] * A[1] + g[2] * A[2], low = mix(0.21, -0.75, smooth(0.35, 0.8, late / w)); if (up < low) { const h = Math.sqrt(Math.max(1 - up * up, 1e-6)), c = Math.sqrt(1 - low * low) / h; for (let i = 0; i < 3; i++) g[i] = (g[i] - A[i] * up) * c + A[i] * low; }
    }
    const s = this.sun, k = this.fresh ? 1 : 1 - Math.exp(-f.realDt * mix(f.sim.rocket.burning ? 2 : 1.2, 5, near)); this.fresh = false; this.dusk += (dusk - this.dusk) * k; for (let i = 0; i < 3; i++) s[i] += (g[i] - s[i]) * k; const l = Math.hypot(s[0], s[1], s[2]) || 1; for (let i = 0; i < 3; i++) s[i] /= l;
    this.night(s, A); eye.toWorld(s, this.out.sun); this.ship(s[0] * U[0] + s[1] * U[1] + s[2] * U[2], eye); if (town && near > 0) this.out.preset = near < 1 ? mixPreset(this.out.preset, town, near) : town; // the town lies at the bottom of the air: hard light under a black sky is only for the ship high above it
  }
  private night(s: Vec3, A: Vec3): void {
    const up = s[0] * A[0] + s[1] * A[1] + s[2] * A[2], h = Math.sqrt(Math.max(1 - up * up, 1e-4)), l = this.lamp; this.dark = 1 - smooth(-0.16, 0.10, up); for (let i = 0; i < 3; i++) l[i] = A[i] * 0.78 - ((s[i] - A[i] * up) / h) * 0.625;
  }
  /** Up here the sun sets late: only 33 degrees below eye level the Earth is in front of it. Then the Moon takes over, from its own side. */
  private ship(up: number, eye: Eye): void {
    const day = smooth(-0.55, -0.40, up), moon = 1 - smooth(-0.70, -0.55, up), o = this.own, a = o.sun as [number, number, number], b = o.ground as [number, number, number]; if (day >= 1) { this.out.preset = SPACE; return; }
    for (let i = 0; i < 3; i++) { a[i] = SPACE.sun[i] * day + NIGHT.sun[i] * moon; b[i] = mix(NIGHT.ground[i], SPACE.ground[i], day); } if (up < -0.55) eye.toWorld(this.lamp, this.out.sun); this.out.preset = o;
  }
}
