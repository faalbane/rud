/**
 * The first picture. Below the point where a flight begins there is nothing but ocean, so while the ship waits the ball under it stands turned: Gibraltar, Spain and the
 * edge of the Sahara in low sun, with the lights of Italy coming on behind them, creeping by. In the first seconds of the flight the ball slides into its true place, the way
 * it would run anyway under a ship that flies west, only faster: it feels like the kick of the engine. The simulation knows nothing of this.
 */
import * as THREE from 'three';
import { GLOBE, SIM_DT } from '../../config.ts';
import { ballOf, frameOf, unit3 } from '../../sim/globe.ts';
import type { Vec3 } from '../../types.ts';
import type { FrameCtx } from '../module.ts';
import { basisAt, DEG } from './geo.ts';
import { SPOTS } from './places.ts';

/** Over the south of Algeria, course as it is on the way to New York from there: the camera of the home screen (director/chase.ts) then looks straight at the strait. */
const HOME = { lat: 23.5, lon: -5, course: 305 }, /** Seconds of the slide. */ SLIDE = 2.6, /** The ship creeps this share of the way while nobody launches, most of it in the first minutes. */ CREEP = 0.45, CALM = 100;
export class Home {
  /** Turns ball space so that the picture stands where it should; `on` = it does turn. */ readonly q = new THREE.Quaternion(); on = false;
  private full = new THREE.Quaternion(); private from = 1; private idle = 0;
  constructor() {
    const S = basisAt(GLOBE.START[0], GLOBE.START[1]).u, to = ballOf(SPOTS[0].lat, SPOTS[0].lon), k = S[0] * to[0] + S[1] * to[1] + S[2] * to[2], H = basisAt(HOME.lat, HOME.lon), c = Math.cos(HOME.course * DEG), s = Math.sin(HOME.course * DEG);
    const there = new THREE.Quaternion().fromArray(frameOf(H.u, H.n.map((v, i) => v * c + H.e[i] * s) as Vec3)), here = new THREE.Quaternion().fromArray(frameOf(S, unit3(to.map((v, i) => v - S[i] * k) as Vec3)));
    this.full.copy(there).multiply(here.invert()); if (this.full.w < 0) this.full.set(-this.full.x, -this.full.y, -this.full.z, -this.full.w);
  }
  reset(): void { this.idle = 0; this.from = 1; }
  update(f: FrameCtx): void {
    const s = f.sim; let k = 0;
    if (s.globe && s.world === 'orbit' && !s.start.drop) {
      if (s.step === 0) { this.idle += Math.min(f.realDt, 0.1); k = this.from = 1 - CREEP * (1 - Math.exp(-this.idle / CALM)); }
      else { const u = Math.min(1, (s.time - SIM_DT * (1 - f.alpha)) / SLIDE); k = this.from * (1 - u * u * u * (u * (u * 6 - 15) + 10)); }
    }
    this.on = k > 1e-5; if (this.on) this.q.identity().slerp(this.full, k);
  }
}
