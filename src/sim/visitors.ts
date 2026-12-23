/** Things in the sky that nobody will confirm. Their position is a pure function of time. */
import type { VisitorDef } from '../types.ts';

/** Where a visitor is at simulated time t (sim.time). It darts from point to point: `dash` of every leg is movement, the rest is waiting for you to notice. */
export function visitorAt(d: VisitorDef, t: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const n = d.path.length, u = Math.max(0, t) / d.leg + d.phase, k = Math.floor(u), f = Math.min(1, (u - k) / d.dash), e = f * f * (3 - 2 * f), a = d.path[k % n], b = d.path[(k + 1) % n];
  out[0] = a[0] + (b[0] - a[0]) * e; out[1] = a[1] + (b[1] - a[1]) * e; out[2] = a[2] + (b[2] - a[2]) * e; return out;
}
