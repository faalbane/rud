/** The light on the globe. The sun is not where it would be: it glides so that every place is flown to in its own hour of the day, and the launch is always bright. */
import * as THREE from 'three';
import { GLOBE } from '../../config.ts';
import { type LightPreset, mixPreset, PRESETS } from '../light/index.ts';
import type { FrameCtx } from '../module.ts';
import type { Vec3 } from '../../types.ts';
import type { Eye } from './eye.ts';
import { basisAt, DEG, smooth } from './geo.ts';
import { DUSK, SPOTS, spotOf } from './places.ts';

const S = basisAt(GLOBE.START[0], GLOBE.START[1]);
/** Over the launch point: 25 degrees up in the south-west. The first picture looks north by west (director/chase.ts), so the light comes over its left shoulder and the edge of the night crosses the horizon on its right. */
const at = (el: number, az: number): Vec3 => { const h = Math.cos(el * DEG), e = Math.sin(az * DEG) * h, n = Math.cos(az * DEG) * h, u = Math.sin(el * DEG); return [0, 1, 2].map((i) => S.e[i] * e + S.n[i] * n + S.u[i] * u) as Vec3; };
export const START_SUN = at(25, 232), START_UP = S.u;
/** Above it all: hard sun, black sky, and from below the light of the day side. */
export const SPACE: LightPreset = { ...PRESETS.space, exposure: 1.1 };
export class GlobeLight {
  /** Ball space. */ readonly sun: Vec3 = [...START_SUN]; readonly out: { preset: LightPreset; sun: THREE.Vector3 } = { preset: SPACE, sun: new THREE.Vector3(0, 1, 0) };
  /** Sine of the sun's height below which the lamps are on. */ dusk = DUSK; private goal: Vec3 = [...START_SUN]; private fresh = true;
  reset(): void { this.fresh = true; }
  /** On the way to the Moon it is where the trip wants it (voyage.ts). */
  hold(sun: THREE.Vector3, eye: Eye): void { const s = this.sun, { x, y, z } = eye; for (let i = 0; i < 3; i++) s[i] = x[i] * sun.x + y[i] * sun.y + z[i] * sun.z; this.dusk = DUSK; this.out.sun.copy(sun); this.out.preset = SPACE; }
  update(f: FrameCtx, eye: Eye): void {
    const g = this.goal, U = eye.up, here = spotOf(f.sim.place); let w = 0, dusk = here?.dusk ?? 0;
    if (here) { g[0] = here.sun[0]; g[1] = here.sun[1]; g[2] = here.sun[2]; }
    else { // every place pulls the sun to where it wants it, the nearest by far the most; the launch point is one of them
      g[0] = g[1] = g[2] = 0; const pull = (at: Vec3, sun: Vec3, lamps: number) => { const d = Math.max(1 - (at[0] * U[0] + at[1] * U[1] + at[2] * U[2]), 1e-5), p = 1 / (d * d); dusk += lamps * p; g[0] += sun[0] * p; g[1] += sun[1] * p; g[2] += sun[2] * p; w += p; };
      pull(START_UP, START_SUN, DUSK); for (const s of SPOTS) pull(s.basis.u, s.sun, s.dusk); dusk /= w;
      const l = Math.hypot(g[0], g[1], g[2]) || 1; for (let i = 0; i < 3; i++) g[i] /= l;
      // never into the night: at least 8 degrees over the horizon of whoever flies there
      const up = g[0] * U[0] + g[1] * U[1] + g[2] * U[2], low = 0.14; if (up < low) { const h = Math.sqrt(Math.max(1 - up * up, 1e-6)), c = Math.sqrt(1 - low * low) / h; for (let i = 0; i < 3; i++) g[i] = (g[i] - U[i] * up) * c + U[i] * low; }
    }
    const s = this.sun, k = this.fresh ? 1 : 1 - Math.exp(-f.realDt * (here ? 4 : 1.2)); this.fresh = false; this.dusk += (dusk - this.dusk) * k; for (let i = 0; i < 3; i++) s[i] += (g[i] - s[i]) * k; const l = Math.hypot(s[0], s[1], s[2]) || 1; for (let i = 0; i < 3; i++) s[i] /= l;
    eye.toWorld(s, this.out.sun); const city = f.sim.globe ? 0 : smooth(0, 0.2, eye.k); /* the town lies at the bottom of the air: hard light under a black sky is only for the ship above it */ this.out.preset = city <= 0 ? SPACE : city >= 1 ? PRESETS[f.sim.layout.def.light] : mixPreset(SPACE, PRESETS[f.sim.layout.def.light], city);
  }
}
