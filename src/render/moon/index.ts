/**
 * THE MOON: the secret branch. Regolith, heritage and an Earth to look at on the near side; on the far side, a town.
 * Call preload() before the engine's warm-up. Visible in phase 'lunar' and while the crash plays out up here.
 */
import * as THREE from 'three';
import type { CityLayout, Quality, SimEvent } from '../../types.ts';
import { LUNAR, ROCKET } from '../../config.ts';
import type { ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { spaceReady } from '../space/util.ts';
import { alien, outskirts, ribs, saucer, spire } from './aliens.ts';
import { lcg, LIGHTS, makeUniforms, PALETTE, REACH, SCARS, smooth, SUN_AZ, sunTan } from './common.ts';
import { type Fx, makeFx } from './fx.ts';
import { fuse, Geo, type Lamp, type Pool, type Slices } from './geo.ts';
import { GlowMap } from './glow.ts';
import { buildGround, type Ground, groundMaterial } from './ground.ts';
import { boulder, heritage } from './heritage.ts';
import { makeSun, type MoonSun } from './light.ts';
import { makeSigns, signFonts } from './signs.ts';
import { EARTH_SIZE, makeSky, type Sky } from './sky.ts';
import { makeStones } from './stones.ts';
import { surfaceMaterials, type SurfaceSet } from './surface.ts';
import { bakeCells, bakeCraters, offscreen, Once } from './tiles.ts';

export type { MoonSun };
export interface MoonModule extends RenderModule {
  /** Key light, hemisphere light and day/night factor at the ship, refreshed by update(). sun.at(p) re-aims it for any other position. */
  readonly sun: MoonSun;
  /** Black for the 'three days later' cut: 1 = nothing to see yet. Pure function of the sim, usable for PostState.fade. */
  transfer(f: FrameCtx): number;
  /** Builds geometry in small slices. Everything still works without it, after one long frame. */
  preload(): Promise<void>;
  /** The same, a millisecond or two at a time, for whoever knows what a frame can take (boot/warm.ts). */
  grow(): Generator<void | Promise<unknown>, void, unknown>;
  /** Keep showing the Moon during phase 'doom' (and afterwards), with the Earth coming up to meet it. Off: some other module shows the end. */
  showDoom: boolean;
  /** Own fireballs, dust and glitter. Switch off if another module covers 'explosion' events on the Moon. */
  effects: boolean;
  /** Everything hidden except this, for debugging and cost measurements. */
  readonly parts: Record<string, THREE.Object3D>;
}

export function createMoon(layout: CityLayout, quality: Quality, _models?: ModelLibrary): MoonModule {
  const L = layout.lunar, S = makeUniforms(L), object = new THREE.Group(), root = new THREE.Group(), T = L.targets, C = T[L.core], low = quality.tier === 'low', town = new THREE.Vector2(L.terminatorZ - 430, REACH.NORTH(L) + 120); void _models;
  object.name = 'moon'; object.visible = false; object.add(root); root.matrixAutoUpdate = false; object.matrixAutoUpdate = false;
  const parts: Record<string, THREE.Object3D> = {}, holder: { ground?: Ground } = {}, HERITAGE = T.filter((t) => t.z > L.terminatorZ), tiles: { E: number; x: number; y: number; z: number; sun: THREE.Vector3; t: THREE.Vector4 }[] = [];
  let sky!: Sky, fx!: Fx, glow!: GlowMap, mats!: SurfaceSet, museum!: THREE.Mesh, city!: THREE.Mesh, traffic!: THREE.Mesh, stones!: THREE.Mesh, atlas: THREE.WebGLRenderTarget | null = null, built = false, bakes: Once[] = [];
  const lamps: Lamp[] = [], pools: Pool[] = [];
  const add = (name: string, o: THREE.Object3D) => { o.name ||= name; parts[name] = o; o.matrixAutoUpdate = false; root.add(o); };

  /** A yield is a good moment to breathe. No stretch between two of them should be worth noticing: a few thousand triangles, a few rows of ground. */
  function* build(): Slices {
    const signs = yield* makeSigns(); yield; mats = surfaceMaterials(S, signs, town); const gm = groundMaterial(S, quality); yield; yield* buildGround(L, quality, S, gm, holder); const G = holder.ground!, h = G.heightAt; S.uCore.value.y = C.y + C.r;
    add('near', G.near); add('ahead', G.ahead); add('behind', G.behind); add('far', G.far);
    const detail = low ? 0.62 : quality.tier === 'medium' ? 0.85 : 1, near: { geo: Geo; shards: number }[] = [], far: typeof near = [], lost = new Geo(S.slots - 1, detail);
    for (const t of T) { const day = t.z > L.terminatorZ, g = new Geo(t.id, day ? (low ? 0.75 : 1) : detail); if (day) yield* heritage(g, t, h(t.x, t.z)); else yield* alien(g, t, h(t.x, t.z), h); (day ? near : far).push({ geo: g, shards: Math.min(60, Math.round(22 + t.r * 0.5 + t.h * 0.2)) }); lamps.push(...g.lamps); pools.push(...g.pools); yield; }
    const rocks = new Geo(S.slots - 1, detail); for (const k of L.rocks) if (k.type === 'boulder') { boulder(rocks, k, h(k.x, k.z)); yield; } near.push({ geo: rocks, shards: 1 }); yield;
    for (const k of L.rocks) if (k.type === 'spire') { spire(lost, k, h(k.x, k.z), Math.hypot(k.x - C.x, k.z - C.z) < 175); yield; }
    const free = (x: number, z: number, r: number) => T.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r + 6) && L.rocks.every((k) => Math.hypot(k.x - x, k.z - z) > k.r + r + 4); yield* outskirts(lost, -L.length + 150, L.terminatorZ - 470, low ? 90 : quality.tier === 'medium' ? 200 : 300, h, free, G.seat); yield; for (const t of T) if (t.z < L.terminatorZ - 560) { if (t.type === 'mothership') for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.32; G.seat(t.x + Math.sin(a) * t.r * 0.76, t.z + Math.cos(a) * t.r * 0.76, 6); } else if (t.type !== 'mall' && t.type !== 'saucers' && t.type !== 'core') G.seat(t.x, t.z, t.r * (t.type === 'garage' ? 1 : 0.55)); } for (const k of L.rocks) G.seat(k.x, k.z, k.r); yield; yield* ribs(lost, L, h); lamps.push(...lost.lamps); pools.push(...lost.pools); yield;
    far.push({ geo: lost, shards: 240 }); museum = new THREE.Mesh(yield* fuse(near), mats.solid); yield; city = new THREE.Mesh(yield* fuse(far), mats.solid); yield; museum.frustumCulled = city.frustumCulled = false; add('heritage', museum); add('city', city);
    { const g = new Geo(0, 1); saucer(g, 1, 0, 0.4, low ? 7 : 12); const one = yield* fuse([{ geo: g, shards: 1 }]), ig = new THREE.InstancedBufferGeometry(); for (const k of Object.keys(one.attributes)) ig.setAttribute(k, one.attributes[k]); ig.setIndex(one.index); const n = low ? 60 : 150, r = lcg(505), a = new Float32Array(n * 4), b = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const cross = i % 5 === 0, s = r() < 0.5 ? -1 : 1, near1 = i % 7 === 0; a.set(cross ? [1, town.x - r() * (town.x - town.y), 130 + 190 * r(), s * (50 + 70 * r())] : [0, near1 ? (r() * 2 - 1) * 210 : s * (262 + 250 * r() * r()), (near1 ? 60 : 24) + 150 * r() ** 1.6 + (near1 ? 0 : Math.max(0, 60 * r())), (r() < 0.5 ? -1 : 1) * (55 + 95 * r())], i * 4); b.set([r(), 2.6 + 4.2 * r() ** 2, [0, 1, 4, 0, 3][Math.floor(r() * 5)], r()], i * 4); }
      ig.setAttribute('aLane', new THREE.InstancedBufferAttribute(a, 4)); ig.setAttribute('aWho', new THREE.InstancedBufferAttribute(b, 4)); ig.instanceCount = n; traffic = new THREE.Mesh(ig, mats.traffic); traffic.frustumCulled = false; add('traffic', traffic); yield; }
    stones = makeStones(S, quality); add('stones', stones); yield; sky = makeSky(S, quality); add('sky', sky.group); yield; fx = yield* makeFx(L, S, quality, signs, lamps, h); add('fx', fx.group); add('lumps', fx.lumps); yield; glow = new GlowMap(L, S, pools); yield; yield* bake();
    root.traverse((o) => { o.matrixAutoUpdate = false; }); built = true;
  }
  let job: Slices | null = null; const step = (ms: number) => { job ??= build(); const t = performance.now(); while (!built && performance.now() - t < ms) if (job.next().done && !built) throw new Error('moon: the scenery broke off half-way'); };

  /** GPU-side one-offs: crater and cell textures, and the exact shadow every exhibit throws. Painted ahead by whoever builds the programs, or in the first frame up here. */
  function* bake(): Slices {
    const craters = bakeCraters(low ? 512 : 1024); yield; const cells = bakeCells(512); S.uTile.value = craters.map; S.uCells.value = cells.map;
    const n = low ? 256 : 512, cols = Math.max(1, Math.ceil(Math.sqrt(HERITAGE.length))); atlas = new THREE.WebGLRenderTarget(cols * n, cols * n, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true }); S.uNear.value = atlas.texture;
    const scene = new THREE.Scene(), m = new THREE.Mesh(museum.geometry, mats.shadow), cam = new THREE.Camera(), deep = new THREE.Color(-1000, -1000, -1000), u = mats.shadow.uniforms; m.frustumCulled = false; scene.add(m); atlas.scissorTest = true;
    const shadows = new Once('shadows of the exhibits', scene, cam, atlas, m, (r) => HERITAGE.forEach((t, i) => { const E = Math.max(t.r * 1.35, t.h * 1.3) + 1.5, y = holder.ground!.heightAt(t.x, t.z) + Math.min(t.h * 0.45, E * 0.5), sun = new THREE.Vector3(SUN_AZ.x, sunTan(t.z, L.terminatorZ), SUN_AZ.y).normalize(), cx = i % cols, cy = Math.floor(i / cols); (u.uEye.value as THREE.Vector3).set(t.x, y, t.z); (u.uShip.value as THREE.Vector3).copy(sun); (u.uTown.value as THREE.Vector2).set(E, t.id);
      atlas!.viewport.set(cx * n, cy * n, n, n); atlas!.scissor.set(cx * n, cy * n, n, n); offscreen(r, atlas!, scene, cam, 1, deep); tiles.push({ E, x: t.x, y, z: t.z, sun, t: new THREE.Vector4(cx / cols, cy / cols, 1 / cols, 1 / cols) }); }));
    bakes = [...craters.work, ...cells.work, shadows, glow.work]; for (const x of bakes) object.add(x.stand);
  }

  // ── state ──
  const inv = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), pivot = new THREE.Vector3(), eul = new THREE.Euler(), m1 = new THREE.Matrix4(), last = new THREE.Vector3(0, 0, 1e9), one = new THREE.Vector3(1, 1, 1);
  const flashes = Array.from({ length: LIGHTS - 2 }, () => ({ t: -1e6, x: 0, y: 0, z: 0, R: 1, k: 0, hue: -1 })), scars = Array.from({ length: SCARS }, () => ({ t: -1e6, on: 0 })); const later = Array.from({ length: 12 }, () => ({ t: 1e9, x: 0, y: 0, z: 0, R: 0, hue: 0 })); let nextLater = 0;
  let coreT = -1, nextFlash = 0, nextScar = 0, nudgeT = -1e6, nudgeK = 0, wobble = 1, exhaust = 0, synced = false;
  const heightAt = (x: number, z: number) => holder.ground ? holder.ground.heightAt(x, z) : 0;
  const sun = makeSun(L, (x, z) => { const g = holder.ground; if (!g) return -1e4; const d = g.field.image as { data: Uint16Array; width: number; height: number }, B = S.uFieldBox.value, i = Math.round((x - B.x) * B.z * d.width - 0.5), j = Math.round((z - B.y) * B.w * d.height - 0.5); return i < 0 || j < 0 || i >= d.width || j >= d.height ? -1e4 : THREE.DataUtils.fromHalfFloat(d.data[(j * d.width + i) * 2 + 1]); }, () => coreT < 0 ? 1 : 0.15);
  const maker = layout.satellites.find((s) => s.type === 'ringship'), ringDef = maker?.ring ?? { R: 36, tube: 5, hub: 8, port: 9, modules: 12, spokes: 4 }; S.uRingB.value.set(ringDef.tube, ringDef.hub, ringDef.spokes, ringDef.modules);
  const ringAt = (p0: readonly number[], p1: readonly number[], q0: readonly number[], q1: readonly number[], ahead: number, k: number, t: number) => { q.set(q0[0], q0[1], q0[2], q0[3]).slerp(q2.set(q1[0], q1[1], q1[2], q1[3]), k); b.set(0, 0, 1).applyQuaternion(q); S.uRingA.value.set(b.x, b.y, b.z, -(maker?.spin[2] ?? 0) * t); S.uRing.value.set(p0[0] + (p1[0] - p0[0]) * k - b.x * ahead, p0[1] + (p1[1] - p0[1]) * k - b.y * ahead, p0[2] + (p1[2] - p0[2]) * k - b.z * ahead, ringDef.R); };
  const mark = (x: number, z: number, R: number, time: number, slot = -1) => { const i = slot >= 0 ? slot : 2 + (nextScar++ % (SCARS - 2)); S.uScar.value[i].set(x, z, R, 0); scars[i].t = time; scars[i].on = 1; };
  const flash = (x: number, y: number, z: number, R: number, k: number, hue: number, time: number) => { const f = flashes[nextFlash++ % flashes.length]; f.t = time; f.x = x; f.y = y; f.z = z; f.R = R; f.k = k; f.hue = hue; };
  const breakUp = (id: number, time: number, vx: number, vz: number, force: number) => { const t = T[id], l = Math.hypot(vx, vz) || 1, big = Math.max(t.r, t.h * 0.42); S.uHit.value[id].set(time, vx / l, vz / l, force * (big < 14 ? 2.1 : 1)); S.uHitO.value[id].set(last.z < 1e8 ? last.x : t.x, heightAt(t.x, t.z), last.z < 1e8 ? last.z : t.z, big); };
  /** Something this size does not stop at one bang. */
  const cookOff = (t: (typeof T)[number], time: number) => { const n = Math.min(5, Math.round(t.r / 18) + (t.h > 100 ? 2 : 0)), g = heightAt(t.x, t.z); for (let i = 0; i < n; i++) { const e = later[nextLater++ % later.length], a = t.id * 2.1 + i * 2.4; e.t = time + 0.22 + i * 0.27; e.x = t.x + Math.sin(a) * t.r * 0.7; e.z = t.z + Math.cos(a) * t.r * 0.7; e.y = g + t.h * (0.2 + 0.6 * ((i * 0.618 + 0.3) % 1)); e.R = 34 + Math.min(70, t.r * 0.6); e.hue = [-1, 0, 1][(i + t.id) % 3]; } };
  const shown = (f: FrameCtx) => f.sim.world === 'moon' && (f.phase === 'lunar' || f.phase === 'crash' || ((f.phase === 'doom' || (f.phase === 'settled' && !!f.sim.doom)) ? api.showDoom : f.phase === 'settled'));

  const api: MoonModule = {
    object, sun, parts, showDoom: false, effects: true,
    async preload() { await signFonts(); while (!built) { step(4); if (!built) await new Promise((ok) => setTimeout(ok)); } await spaceReady(); },
    *grow() { yield signFonts(); while (!built) { step(1); yield; } yield spaceReady(); },
    transfer(f) { const s = f.sim, t = s.phaseTime; if (f.phase === 'orbit') return smooth(0.86, 1, s.tli); if (f.phase !== 'lunar') return 0; return 1 - smooth(LUNAR.TRANSFER * 0.42, LUNAR.TRANSFER * 0.80, t); },
    update(f) {
      const on = shown(f), { sim, camera, alpha, renderer } = f, soon = sim.world === 'orbit' && sim.tli > 0.02; if (soon && !built) step(4); if (on && !built) step(1e9); if (built && bakes.length) { for (const x of bakes) { x.do(renderer); x.over(); } bakes = []; }
      object.visible = on; if (!on || !built) return; const G = holder.ground!, r = sim.rocket, time = f.time, w = S.uWave.value, k = sim.moonMeter;
      if (coreT >= 0 && time < coreT) coreT = -1; const ct = coreT < 0 ? -1 : time - coreT; S.uT.value = time;
      // anything destroyed that nobody told us about (seeking, late start) is simply gone already
      for (let i = 0; i < T.length; i++) if (sim.lunarHit[i] && S.uHit.value[i].x > 1e8) breakUp(i, synced ? time : time - 60, 0, -1, 1); synced = true;

      for (const e of later) if (time >= e.t) { e.t = 1e9; flash(e.x, e.y, e.z, e.R, 0.7, e.hue, time); if (api.effects) fx.blast(e.x, e.y, e.z, e.R, Math.max(0, e.hue), 1, time, false, false); }

      // the ground is no longer what it was
      a.fromArray(r.prev).lerp(b.fromArray(r.pos), alpha); const nt = time - nudgeT, sway = nudgeK * 0.075 * Math.exp(-nt * 1.1) * Math.sin(nt * 3.4) * wobble, fall = ct < 0 ? 0 : smooth(0.45, 3.4, ct), shake = ct < 0 ? 0 : Math.exp(-ct * 0.6) * 0.006; pivot.copy(a); if (r.wrecked) pivot.y = Math.min(pivot.y, heightAt(a.x, a.z) + 20);
      eul.set(-0.035 * fall + shake * Math.sin(time * 41), shake * Math.sin(time * 31), 0.165 * fall + sway + shake * Math.sin(time * 37)); q.setFromEuler(eul); root.matrix.compose(b.copy(pivot).applyQuaternion(q).negate().add(pivot), q, one); root.matrixWorldNeedsUpdate = true; root.updateWorldMatrix(true, false);
      inv.copy(root.matrixWorld).invert(); const eye = S.uEye.value.copy(camera.position).applyMatrix4(inv); sky.tilt.setFromMatrix4(inv); S.uShip.value.copy(a); sky.size.value = EARTH_SIZE * (1 + 0.55 * fall + (ct > 2 ? (ct - 2) * (ct - 2) * 0.22 : 0));

      const night = smooth(L.terminatorZ + 250, L.terminatorZ - 500, eye.z); sky.stars.value = 0.10 + 0.90 * night; G.aim(eye.z, f.quality.lod * (camera.fov < 40 ? 1.5 : 1));
      const beat = (time * 0.95) % 1, pulse = Math.exp(-(((beat - 0.10) / 0.07) ** 2)) + 0.65 * Math.exp(-(((beat - 0.34) / 0.08) ** 2)); w.x = ct; w.y = Math.min(1, pulse); w.z = ct >= 0 ? 1 : 1 - 0.75 * Math.exp(-nt * 3) * Math.min(1, nudgeK * 5) * (Math.sin(time * 60) > 0 ? 1 : 0.2); S.uWake.value = coreT >= 0 ? -1e5 : L.terminatorZ - 420 + (eye.z - (L.terminatorZ + 250)) * 7.5; for (let i = 0; i < T.length; i++) S.uPow.value[i] = T[i].z > L.terminatorZ ? 1 : smooth(S.uWake.value, S.uWake.value + 420, T[i].z); { const t = time - S.uHit.value[L.core].x; S.uCoreOn.value = coreT >= 0 || t < 0 ? 1 : Math.max(0, 1 - t / 1.8) * (Math.sin(t * 71) + Math.sin(t * 43) > 0.2 ? 1 : 0.15); S.uPow.value[L.core] *= S.uCoreOn.value; } sky.hint.value = smooth(-3900, -400, L.terminatorZ - eye.z) * smooth(L.terminatorZ + 60, L.terminatorZ + 500, eye.z) * 0.5; w.w = Math.min(1, k * 0.6 + smooth(1500, 200, a.distanceTo(b.set(C.x, C.y, C.z))));

      // shadows of the ship, or of what is left of it
      const A = S.uCapA.value, B = S.uCapB.value; for (let i = 0; i < 3; i++) A[i].w = 0; let parts1 = 0; S.uRing.value.w = 0; if (!r.wrecked && sim.docked) ringAt(r.prev, r.pos, r.prevQuat, r.quat, ROCKET.LENGTH / 2 + ringDef.port, alpha, sim.time);
      if (r.wrecked) for (const o of sim.bodies) { if (o.kind === 'ring' && !o.hidden) ringAt(o.prev, o.pos, o.prevQuat, o.quat, 0, alpha, 0); if (o.kind !== 'rocket' || o.hidden || parts1 > 2) continue; a.fromArray(o.prev).lerp(b.fromArray(o.pos), alpha); q.set(o.prevQuat[0], o.prevQuat[1], o.prevQuat[2], o.prevQuat[3]).slerp(q2.set(o.quat[0], o.quat[1], o.quat[2], o.quat[3]), alpha); b.set(0, 0, -o.hz).applyQuaternion(q); A[parts1].set(a.x + b.x, a.y + b.y, a.z + b.z, 2.3); B[parts1++].set(a.x - b.x, a.y - b.y, a.z - b.z, 0); }
      else { q.set(r.prevQuat[0], r.prevQuat[1], r.prevQuat[2], r.prevQuat[3]).slerp(q2.set(r.quat[0], r.quat[1], r.quat[2], r.quat[3]), alpha); b.set(0, 0, -ROCKET.LENGTH / 2).applyQuaternion(q); A[0].set(a.x + b.x, a.y + b.y, a.z + b.z, ROCKET.RADIUS * 1.12); B[0].set(a.x - b.x, a.y - b.y, a.z - b.z, 0); }

      // lights: exhaust or wreck, two blasts, and the core
      exhaust += ((r.burning && !r.wrecked ? 1 : 0) - exhaust) * Math.min(1, f.dt * 9); a.fromArray(r.pos); const lit = S.uLit.value, col = S.uLitC.value; if (r.wrecked) { lit[0].set(a.x, a.y + 7, a.z, 24); col[0].set(1, 0.55, 0.24).multiplyScalar((1 - sun.day) * smooth(0.6, 2.2, sim.sinceImpact) * (sim.boomReady ? 1.6 + 1.1 * pulse : 1.2) * (0.95 + 0.05 * Math.sin(time * 23))); } // on the dark side it glows, or nobody finds what the crashbreaker is about to blow up
      else { b.set(0, 0, 36).applyQuaternion(q); lit[0].set(a.x + b.x, a.y + b.y, a.z + b.z, 15); col[0].set(1, 0.62, 0.34).multiplyScalar((0.35 + 5 * exhaust) * (0.9 + 0.1 * Math.sin(time * 90))); }
      flashes.forEach((e, i) => { const t = time - e.t, p = e.hue >= 0 ? PALETTE[e.hue] : null, g = t < 0 ? 0 : e.k * (Math.exp(-t * 6.5) * 11 * Math.min(1, 0.25 + t * 20) + Math.exp(-t * 1.0) * 1.8); lit[i + 1].set(e.x, e.y + e.R * 0.12, e.z, e.R * 0.34); if (p) col[i + 1].set(p[0] + 0.25, p[1] + 0.25, p[2] + 0.25).multiplyScalar(g * 0.8); else col[i + 1].set(1, 0.60, 0.30).multiplyScalar(g); });
      const c = LIGHTS - 1, grow = 620 * (1 - Math.exp(-Math.max(0, ct) * 1.15)); lit[c].set(C.x, S.uCore.value.y, C.z, ct < 0 ? 34 : 60 + grow * 0.8); col[c].set(0.72, 0.56, 1).multiplyScalar(ct < 0 ? (sim.lunarHit[L.core] ? 0 : 1.2 + 1.5 * pulse) : 16 * Math.exp(-ct * 2.4) + 2.6 * Math.exp(-ct * 0.42) * (1 + 0.5 * Math.sin(time * 23)));
      for (let i = 0; i < SCARS; i++) { S.uScarOn.value[i] = scars[i].on; S.uScar.value[i].w = time - scars[i].t; }

      // exhibits: exact shadows for the two nearest
      let i0 = -1, i1 = -1, d0 = 1e9, d1 = 1e9; for (let i = 0; i < tiles.length; i++) { const d = Math.abs(tiles[i].z - eye.z + 70); if (d < d0) { d1 = d0; i1 = i0; d0 = d; i0 = i; } else if (d < d1) { d1 = d; i1 = i; } }
      for (let s = 0; s < 2; s++) { const i = s ? i1 : i0, o = tiles[i]; if (!o || S.uHit.value[HERITAGE[i].id].x < 1e8) { S.uHerT.value[s].x = -1; continue; } S.uHerA.value[s].set(o.x, o.y, o.z, o.E); S.uHerB.value[s].set(o.sun.x, o.sun.y, o.sun.z, 0); S.uHerT.value[s].copy(o.t); }

      const toTown = eye.z - L.terminatorZ; city.visible = !low || toTown < 1500 || eye.y > 120; traffic.visible = toTown < 900 || eye.y > 140; museum.visible = toTown > -3900; for (const o of fx.town) o.visible = toTown < (low ? 1500 : 4200); fx.update(time, ct); if (toTown < 4200) glow.update(renderer, time, ct >= 0 && ct < 12 || flashes.some((e) => time - e.t < 4)); sun.at(a);
    },
    onEvents(events: readonly SimEvent[], f: FrameCtx) {
      if (f.sim.world !== 'moon') return; if (!built) step(1e9); const time = f.time, v = f.sim.rocket.vel, dark = (z: number) => z < L.terminatorZ - 250; let struck = false; // the first bang after an impact is our own propellant
      for (const e of events) {
        if (e.t === 'impact') { last.set(e.pos[0], e.pos[1], e.pos[2]); struck = true; continue; }
        if (e.t === 'moonNudge') { nudgeT = time; nudgeK = Math.min(1, e.add + 0.05); wobble = -wobble; if (e.value >= 1 && coreT < 0) { coreT = time; last.set(C.x, S.uCore.value.y, C.z); mark(C.x, C.z, 120, time, 1); if (api.effects) fx.sweep(C.x, heightAt(C.x, C.z), C.z, time); } }
        else if (e.t === 'explosion') { const [x, y, z] = e.pos, g = heightAt(x, z), ours = struck, hue = e.kind === 'core' ? 2 : e.kind === 'crashbreaker' || ours || !dark(z) ? -1 : Math.sin(x * 12.9) > 0 ? 0 : 1; if (coreT >= 0 && time - coreT < 0.02 && e.radius > 300) continue; last.set(x, y, z); struck = false;
          flash(x, Math.max(y, g + 4), z, e.radius, Math.min(1.6, 0.5 + e.power * 0.12), hue, time); if (api.effects) fx.blast(x, Math.max(y, g + 1), z, e.radius, hue < 0 ? 0 : hue, Math.min(1.5, 0.6 + e.power * 0.1), time, !dark(z), true); if (y - g < Math.max(9, e.radius * 0.12)) { const first = scars[0].on === 0; mark(x, z, THREE.MathUtils.clamp(e.radius * 0.13, 6, 30), time, first ? 0 : -1); } }
        else if (e.t === 'lunarHit') { const t = T[e.id]; if (!t) continue; const direct = last.z < 1e8 && Math.hypot(last.x - t.x, last.z - t.z) < t.r + 12; breakUp(e.id, time, direct ? v[0] : t.x - last.x, direct ? v[2] || -1 : t.z - last.z, direct ? 1.25 : 0.85); if (api.effects && t.r <= 12 && t.h <= 40) fx.blast(t.x, heightAt(t.x, t.z) + 1, t.z, 26 + t.r * 2, 0, 0.7, time, !dark(t.z)); if (t.r > 12 || t.h > 40) cookOff(t, time); if (t.r > 12 && coreT < 0) mark(t.x, t.z, t.r * 0.62, time); }
        else if (e.t === 'slam' && e.strength > 0.18) { const R = 16 + 34 * e.strength; if (api.effects) fx.blast(e.pos[0], heightAt(e.pos[0], e.pos[2]) + 0.5, e.pos[2], R, 0, 0.35 + 0.5 * e.strength, time, !dark(e.pos[2])); if (e.strength > 0.4) mark(e.pos[0], e.pos[2], 4 + 7 * e.strength, time); }
      }
    },
    reset() { coreT = -1; nudgeT = -1e6; nudgeK = 0; exhaust = 0; synced = false; last.set(0, 0, 1e9); for (const h of S.uHit.value) h.set(1e9, 0, 0, 0); for (const e of flashes) e.t = -1e6; scars.forEach((s) => { s.on = 0; s.t = -1e6; }); nextScar = nextFlash = nextLater = 0; for (const e of later) e.t = 1e9; S.uWave.value.set(-1, 0, 1, 0); if (built) { fx.reset(); glow.reset(); } },
    setQuality(q1) { if (!built) return; const n = q1.tier === 'low' ? 420 : q1.tier === 'medium' ? 900 : 1500; (stones.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(n, stones.geometry.attributes.aId.count); (traffic.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(q1.tier === 'low' ? 60 : 150, traffic.geometry.attributes.aLane.count); },
  };
  return api;
}
