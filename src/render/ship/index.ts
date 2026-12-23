/** The ship in every world: hull with folding fins and swivelling engines, exhaust, the glow and the vapour the air puts around it, and the three pieces it becomes. Fire and smoke behind the pieces belong to fx3. */
import * as THREE from 'three';
import { launched } from '../../boot/warm.ts';
import { DIVE } from '../../config.ts';
import { airAt, glowAt, past, WAY } from '../../descent.ts';
import { fallen, realHeight } from '../../fall.ts';
import type { BodyState, SimEvent } from '../../types.ts';
import { caster } from '../fx3/caster.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { pixels } from '../sight.ts';
import { volume } from './air.ts';
import { hullMaterial, type HullState, loadPicture, loadShapes, MIDS, pick, picture, refine, sharpen } from './hull.ts';

/** Seconds the vapour cone stands when the ship breaks the sound barrier. */
const PUFF = 0.36;
/** Refraction behind the engines, for post. */
export interface Shimmer { x: number; y: number; z: number; radius: number; width: number; strength: number }
export interface Ship extends PlaceModule { readonly shimmer: Shimmer; reset(): void }
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, ease = (from: number, to: number, rate: number, dt: number): number => to + (from - to) * Math.exp(-rate * dt);

export async function createShip(c: StageCtx): Promise<Ship> {
  const { renderer, quality } = c, low = quality.tier === 'low', aniso = Math.min(low ? 2 : 8, renderer.capabilities.getMaxAnisotropy()), object = new THREE.Group(), at = new THREE.Vector3(), eye = new THREE.Vector3(); object.name = 'ship';
  const u: HullState = { uFold: { value: 1 }, uFin: { value: new THREE.Vector4() }, uGimbal: { value: new THREE.Vector2() }, uHeat: { value: 0 }, uChar: { value: 0 }, uFlame: { value: 0 }, tSkin: { value: picture(true) }, tForm: { value: picture() }, tMask: { value: picture() } }, bells = { value: 0 }, torn = { value: 0 }, depth = caster(true, u);
  // three makes a different program for a shape without positions and normals: with both, the program asked for now is the one the hull needs in a moment
  const nothing = new THREE.BufferAttribute(new Float32Array(9), 3), empty = new THREE.BufferGeometry().setAttribute('position', nothing).setAttribute('normal', nothing), make = (glow: { value: number }, shift: number): THREE.Mesh => { const m = new THREE.Mesh(empty, hullMaterial(u, glow, shift)); m.customDepthMaterial = depth; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.onBeforeRender = (_r, _s, cam) => pick(m.geometry, at.setFromMatrixPosition(m.matrixWorld).distanceTo(eye.setFromMatrixPosition(cam.matrixWorld)) / pixels(cam as THREE.PerspectiveCamera)); m.onBeforeShadow = (_r, _o, _c, sun) => pick(m.geometry, 2 * ((sun.userData.texel as number | undefined) ?? 0.05)); return m; }; // a pixel in the picture, two texels in a shadow map: nobody sees which list it was
  const body = make(bells, 0), pieces = MIDS.map((z) => make(torn, z)); for (const p of pieces) p.visible = false; const plume = volume(0, [7.5, 11.9, 40], low), sheath = volume(1, [4.2, -13.2, 16], low), cone = volume(2, [8.2, -7.3, 1.2], low), ship = new THREE.Group(); ship.add(body, plume.mesh, sheath.mesh, cone.mesh); object.add(ship, ...pieces);
  c.early?.(object);
  const [{ shapes: [whole] }, skin, form, mask] = await Promise.all([loadShapes('ship.glb'), loadPicture('skin-s.webp', true, aniso), loadPicture('form-s.webp', false, aniso), loadPicture('mask-s.webp', false, aniso)]);
  body.geometry = whole; u.tSkin.value = skin; u.tForm.value = form; u.tMask.value = mask; pieces.forEach((p) => { p.geometry = whole; });
  void launched.then(() => loadShapes('wreck.glb', true)).then((g) => { refine(whole, g.ship); g.shapes.forEach((s, i) => { pieces[i].geometry = s; }); split = true; }).catch((e: unknown) => console.warn('[ship] pieces', e));
  if (!low) void (async () => { await launched; for (const [slot, name] of [[u.tSkin, 'skin'], [u.tForm, 'form'], [u.tMask, 'mask']] as const) { const t = await sharpen(renderer, `${name}.webp`, slot === u.tSkin, aniso), old = slot.value; slot.value = t; old.dispose(); } })().catch((e: unknown) => console.warn('[ship] sharp pictures', e)); // 86 kB show the ship at once, the other 480 follow

  const shimmer: Shimmer = { x: 0, y: 0, z: 0, radius: 3, width: 3, strength: 0 }, q = new THREE.Quaternion(), back = new THREE.Quaternion(); let split = false, time = 0, burn = 0, char = 0, heat = 0, /** How much air there is round the ship, 0..1. */ thick = 0, lastYaw = 0, lastPitch = 0, /** Seconds the water in the air still stands as a cloud behind the shock. */ vapour = 0, embers = 0, coals = 0, slipY = 0, slipP = 0, wasWrecked = false;
  const place = (o: THREE.Object3D, b: { pos: readonly number[]; prev: readonly number[]; quat: readonly number[]; prevQuat: readonly number[] }, a: number): void => { o.position.set(b.prev[0], b.prev[1], b.prev[2]).lerp(at.set(b.pos[0], b.pos[1], b.pos[2]), a); o.quaternion.set(b.prevQuat[0], b.prevQuat[1], b.prevQuat[2], b.prevQuat[3]).slerp(q.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]), a); };
  const local = (v: { mesh: THREE.Mesh; eye: THREE.Vector3; time: { value: number } }, f: FrameCtx): void => { v.time.value = time; v.eye.copy(f.camera.position).sub(ship.position).applyQuaternion(back); };
  const api: Ship = {
    object, shimmer,
    *load(): Generator<void, void, void> { api.reset(); },
    onEvents(events: readonly SimEvent[]): void { for (const e of events) if (e.t === 'arrive') { lastYaw += e.yaw; } else if (e.t === 'mach') { if (e.n === 1 && thick > 0.9) vapour = PUFF; } else if (e.t === 'boom') embers = 1; },
    update(f: FrameCtx): void {
      const { sim } = f, dt = (f.voyage ?? -1) >= 0 ? f.realDt : f.dt /* time stands still on the way to the Moon, the engine cools down all the same */, r = sim.rocket, there = sim.bodies.some((b) => b.kind === 'rocket' && !b.hidden), whole_ = !r.wrecked || !there; time = (time + dt) % 512; ship.visible = whole_;
      for (const p of pieces) p.visible = false;
      if (r.wrecked && !wasWrecked) embers = 1; wasWrecked = r.wrecked; embers = ease(embers, 0.04, 0.4, dt); coals = r.live ? 0.42 : ease(coals, 0.04, 0.5, dt); /* while somebody steers it the torn end goes on glowing: that one is mine */ torn.value = Math.max(embers, coals) * (0.86 + 0.14 * Math.sin(time * 9) * Math.sin(time * 5.3 + 1));
      if (!whole_) { u.uFold.value = 0; u.uHeat.value = 0.25 * embers; u.uFlame.value = 0; shimmer.strength = 0; for (const b of sim.bodies as readonly BodyState[]) if (b.kind === 'rocket' && !b.hidden && pieces[b.ref] && (split || b.ref === 1)) { /* a very slow line: the ship stays in one piece, it does not become three */ pieces[b.ref].visible = true; place(pieces[b.ref], b, f.alpha); } return; }
      place(ship, r, f.alpha); ship.updateMatrixWorld(); back.copy(ship.quaternion).invert(); const h_ = sim.world === 'moon' ? Infinity : realHeight(sim), air = (thick = airAt(h_)) /* by height alone: from orbit to the street is one way, whatever the simulation calls its parts */, flying = !r.wrecked;
      // steering: what the fins and the engines do about it is read off the way the ship turns
      const h = Math.max(dt, 1 / 240), dy = Math.atan2(Math.sin(r.yaw - lastYaw), Math.cos(r.yaw - lastYaw)) / h, dp = (r.pitch - lastPitch) / h; lastYaw = r.yaw; lastPitch = r.pitch; const Y = Math.max(-1, Math.min(1, dy * 1.6)), P = Math.max(-1, Math.min(1, dp * 1.6)), R = Math.max(-1, Math.min(1, (r.roll ?? 0) * 0.4)), k = 1 - Math.exp(-9 * dt), F = u.uFin.value, G = u.uGimbal.value;
      F.x += ((Y - P) * 0.24 + R * 0.12 - F.x) * k; F.y += ((Y + P) * 0.24 + R * 0.12 - F.y) * k; F.z += ((-Y + P) * 0.24 + R * 0.12 - F.z) * k; F.w += ((-Y - P) * 0.24 + R * 0.12 - F.w) * k; G.x += (P * 0.07 - G.x) * k; G.y += (Y * 0.07 - G.y) * k;
      { // It puts its nose into a turn before it goes there and swings its tail out: seen from behind, that is what steering looks like. Only looks: the path belongs to the simulation, and the stack with the ring ship is too heavy for it.
        const ease_ = 1 - Math.exp(-8 * dt), lean = !flying || sim.docked || f.phase === 'docking' ? 0 : 1 - 0.3 * fallen(sim); slipY += (Math.tanh(dy / 0.75) * 0.30 * lean - slipY) * ease_; slipP += (Math.tanh(dp / 0.75) * 0.18 * lean - slipP) * ease_;
        if (Math.abs(slipY) + Math.abs(slipP) > 1e-4) { ship.quaternion.premultiply(q.setFromAxisAngle(at.set(Math.cos(r.yaw), 0, -Math.sin(r.yaw)), slipP)).premultiply(q.setFromAxisAngle(at.set(0, 1, 0), slipY)); ship.updateMatrixWorld(); back.copy(ship.quaternion).invert(); }
      }
      u.uFold.value = ease(u.uFold.value, flying ? 1 - past(h_, WAY.fins) : 1, 5, dt);
      burn = ease(burn, r.burning && flying ? 1 : 0, r.burning ? 14 : 7, dt); heat = ease(heat, flying ? glowAt(h_) * (0.78 + 0.22 * Math.min(1, Math.max(0, (r.speed - DIVE.SPEED) / (DIVE.BURN_SPEED - DIVE.SPEED)))) : 0, 9, dt); char = f.phase === 'orbit' && !r.wrecked && sim.step < 60 ? 0 : Math.max(char, Math.min(1, heat * 1.2)); const flick = 0.93 + 0.07 * Math.sin(time * 71) * Math.sin(time * 43);
      u.uHeat.value = heat; u.uChar.value = char; u.uFlame.value = burn * flick * (0.45 + 0.55 * air); bells.value = Math.max(burn * 1.25, ease(bells.value, 0, 0.6, dt) * 0.98);
      const v = plume, on = burn > 0.01; v.mesh.visible = on; if (on) { v.look.set(burn * flick, air, 0, 0); v.box.x = 4 + 10 * (1 - air); local(v, f); }
      sheath.mesh.visible = heat > 0.004; if (sheath.mesh.visible) { sheath.look.set(heat, air, 0, time); local(sheath, f); }
      vapour = flying ? Math.max(0, vapour - dt) : 0; const fog = smooth(0, 0.05, PUFF - vapour) * smooth(0, 0.2, vapour); cone.mesh.visible = fog > 0.01; if (cone.mesh.visible) { cone.look.set(fog, 1, 0, 0); local(cone, f); }
      at.set(0, 0, 15).applyQuaternion(ship.quaternion).add(ship.position); shimmer.x = at.x; shimmer.y = at.y; shimmer.z = at.z; shimmer.strength = burn * air * 0.25;
    },
    reset(): void { burn = heat = char = vapour = embers = slipY = slipP = 0; bells.value = 0; torn.value = 0; wasWrecked = false; u.uFold.value = 1; u.uFin.value.set(0, 0, 0, 0); u.uGimbal.value.set(0, 0); u.uChar.value = u.uHeat.value = u.uFlame.value = 0; shimmer.strength = 0; for (const p of pieces) p.visible = false; },
  };
  return api;
}
