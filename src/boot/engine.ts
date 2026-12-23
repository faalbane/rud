/**
 * The physics engine, made ready so that no frame has to wait for it. Chrome compiles WebAssembly one function at a time, each when it is first called, and the one that takes a step is so long that it cost
 * a frame of 100 ms on a small PC. What has been compiled belongs to the module, not to whoever runs it, so a worker takes the very first step with the same module (step.ts). Then crates fall, one more
 * kind of contact per slice, before the game rehearses a real crash.
 */
import type * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { initPhysics } from '../sim/physics.ts';
import { work } from './crew.ts';

const PIECEWISE = /Chrom(e|ium)\//.test(navigator.userAgent);
/** The engine as this page has compiled it: whoever needs one as well (src/twin) does not have to do it again. */
export let compiled: WebAssembly.Module | null = null;
/** The physics package asks here for its code (vite.config.ts, sharedWasm). */
(globalThis as { __physics?: (url: string) => Promise<WebAssembly.Module | string> }).__physics = (url) =>
  WebAssembly.compileStreaming(fetch(url)).then(async (m) => { if (PIECEWISE) await work('step', m, () => {}).catch((e: unknown) => console.warn('[engine] worker', e)); return (compiled = m); }, () => url);

let R: typeof Rapier;
export async function loadEngine(): Promise<void> { await initPhysics(); const m = await import('@dimforge/rapier3d-deterministic-compat') as typeof Rapier & { default?: typeof Rapier }; R = m.default ?? m; }

/** In a world of their own, which is thrown away: what counts is that every kind has met every other, the ground and a wall, slowly and fast. */
export function* crates(): Generator<void, void, void> {
  const w = new R.World({ x: 0, y: -20, z: 0 }), D = R.ColliderDesc, box = (): Rapier.ColliderDesc => D.cuboid(0.7, 0.5, 0.9), can = (): Rapier.ColliderDesc => D.cylinder(0.6, 0.5), drum = (): Rapier.ColliderDesc => D.roundCylinder(0.5, 0.4, 0.1);
  const add = (x: number, y: number, c: Rapier.ColliderDesc, v = -2): void => { w.createCollider(c, w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, 0).setLinvel(0.5, v, 0).setCcdEnabled(v < -50))); };
  try {
    w.step(); yield; w.createCollider(D.heightfield(4, 4, new Float32Array(25), { x: 200, y: 1, z: 60 })); w.createCollider(D.cuboid(2, 3, 2).setTranslation(-60, 3, 0)); w.step(); yield;
    let x = -50; for (const c of [box, can, drum]) for (const on of [null, box, can, drum]) { x += 6; add(x, 0.55, c()); if (on) add(x, 1.5, on()); for (let i = 0; i < 2; i++) { w.step(); yield; } }
    add(-60, 6.6, box()); w.step(); yield; add(-60.8, 12, drum(), -150); add(60, 6, can(), -150); for (let i = 0; i < 4; i++) { w.step(); yield; }
  } finally { w.free(); }
}
