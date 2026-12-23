/** Where smoke hangs, so that cameras can stay out of it or go round it. */
import * as THREE from 'three';
import { clamp } from './math.ts';

/** fx puts its own measure in here: 0 = a free view, 1 = nothing to see. Without it (the harness, a card that shows no smoke yet) the estimate below remembers where smoke has been made. */
export const smoke: { thickness: ((a: THREE.Vector3, b: THREE.Vector3) => number) | null } = { thickness: null };
/** The other way round: where the wreck is, and 0..1 whether the camera has it in the open. Fire and smoke are then drawn behind it, never over it (fx3/cloud.ts). */
export const hero = { x: 0, y: 0, z: 0, k: 0 };

const N = 96;
export class Haze {
  private a = new Float32Array(5 * N); private n = 0; private clock = 0;
  reset(): void { this.a.fill(0); this.n = 0; this.clock = 0; }
  /** Seconds of the world, not of the player: smoke hangs in the air in slow motion too. */
  tick(dt: number): void { this.clock += dt; }
  puff(p: readonly number[], r: number): void { const i = (this.n++ % N) * 5; this.a.set([p[0], p[1], p[2], r, this.clock], i); }
  /** Rough optical depth between two points, 0 = clear. Smoke rises, spreads, leans with the wind and thins out. */
  along(a: THREE.Vector3, b: THREE.Vector3): number {
    if (smoke.thickness) return clamp(-Math.log(1.02 - smoke.thickness(a, b)), 0, 4);
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz || 1, l = Math.sqrt(l2), A = this.a; let sum = 0;
    for (let i = 0; i < A.length; i += 5) {
      const r0 = A[i + 3]; if (!r0) continue; const age = this.clock - A[i + 4], live = Math.exp(-age / 9); if (live < 0.05) continue; const r = r0 + Math.min(14, age * 1.8), x = A[i] - 1.6 * age, y = A[i + 1] + Math.min(60, 4.5 * age) * 0.6 + r * 0.3, z = A[i + 2] + 0.5 * age;
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / l2, 0, 1), d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y, a.z + dz * t - z); if (d > r) continue;
      sum += live * (1 - (d / r) ** 2) * (t < 0.98 || r < l * 0.5 ? 1 : 0.4) * Math.min(1, r / 30);
    }
    return sum;
  }
}
