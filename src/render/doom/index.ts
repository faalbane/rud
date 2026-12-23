/** The end of the world: a missile out of a grain silo, a hard cut, and then the whole planet. Everything is a pure function of the time since sim.doom was set. */
import * as THREE from 'three';
import { DOOM_SHOW, SIM_DT } from '../../config.ts';
import type { CityLayout, DoomCause, Quality, SimEvent } from '../../types.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { smoothstep, spaceReady } from '../space/util.ts';
import { makeBits, type Bits } from './bits.ts';
import { DOOM_SUN, fetchMaps, Globe, moonMap, makeCore, makeUniforms, MAX_SLABS } from './globe.ts';
import { makeHaze, type Haze } from './haze.ts';
import type { Slices } from '../moon/geo.ts';
import { makeBackdrop } from './sky.ts';
import { buildShell } from './shell.ts';
import { makeSilo, type Silo } from './silo.ts';
import { makeSurvivor, type Survivor } from './survivor.ts';

export interface DoomModule extends RenderModule {
  /** Builds the scenery in small slices; nothing is made before this. Everything still works without it, after one long frame. */
  preload(): Promise<void>;
  /** The same, a millisecond or two at a time, for whoever knows what a frame can take (boot/warm.ts). */
  grow(): Generator<void | Promise<unknown>, void, unknown>;
  /** Call before update(). True while this module owns the camera (position, orientation, fov). */
  camera(f: FrameCtx, cam: THREE.PerspectiveCamera): boolean;
  /** 0..1, for post.flash and the camera/pad rumble. */
  readonly flash: number; readonly shake: number;
  /** city = the city is still visible behind the module, space = hide everything else. */
  readonly shot: 'city' | 'space';
  /** Seconds since doom, -1 when the world is fine. */
  readonly seconds: number;
  /** True on the first frame of a new shot: reset motion-blur and exposure history. */
  readonly cut: boolean;
  /** Its picture of the Moon, see moonMap() in globe.ts. */
  readonly moon: THREE.Texture;
}

/** World units per planet radius. */
const R = 100, MOON_R = 0.30;
/** Seconds since doom: hard cut to space, impact, break-up, the survivor drifts in. */
const TIMES: Record<DoomCause, { cut: number; hit: number; brk: number; guest: number }> = {
  silo: { cut: 1.6, hit: 2.5, brk: 4.4, guest: 5.0 }, donut: { cut: 1.6, hit: 2.5, brk: 4.4, guest: 5.0 }, moon: { cut: 0, hit: 1.75, brk: 3.7, guest: 4.6 },
};
/** Planet frame = world: +z faces the camera, +y north-ish. Both points are open ocean. */
const HIT = { bomb: new THREE.Vector3(0.24, -0.40, 0.88).normalize(), moon: new THREE.Vector3(-0.44, 0.42, 0.79).normalize() };
const MOON_FROM = new THREE.Vector3(-1.42, 0.62, 2.35);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x)), ease = (a: number, b: number, x: number) => smoothstep(a, b, x), out = (u: number, tau: number) => (u <= 0 ? 0 : 1 - Math.exp(-u / tau)), pulse = (u: number, up: number, down: number) => (u <= 0 ? 0 : u < up ? u / up : Math.exp(-(u - up) / down));

interface Move { rel: number; dir: THREE.Vector3; A: number; B: number; axis: THREE.Vector3; w: number; slow: number; seed: number; fly: number }

export { fetchMaps };
export function createDoom(layout: CityLayout, quality: Quality): DoomModule {
  const object = new THREE.Group(), space = new THREE.Group(); object.name = 'doom'; object.visible = false; space.scale.setScalar(R); object.add(space);
  const u = makeUniforms(), extra = { ...u, uBreak: { value: 9 }, uHitT: { value: 9 } }, q = new THREE.Quaternion(), v = new THREE.Vector3(), w = new THREE.Vector3(), eul = new THREE.Euler(), m4 = new THREE.Matrix4(), hitA = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), look = new THREE.Vector3(), clean = new THREE.Matrix4(), still = new THREE.PerspectiveCamera();
  let tier = quality.tier, earth!: Globe, moon!: Globe, core!: THREE.Mesh, bits!: Bits, haze!: Haze, back!: ReturnType<typeof makeBackdrop>, guest!: Survivor, silo!: Silo, moves: Move[][] = [[], []], moved: DoomCause | null = null, built = false;

  /** A yield is a good moment to breathe. Nothing joins the scene before all of it is there. */
  function* build(qual: Quality): Slices {
    tier = qual.tier; const seg = { low: 0.045, medium: 0.028, high: 0.020, ultra: 0.014 }[qual.tier];
    earth = new Globe(yield* buildShell({ count: tier === 'low' ? 54 : 66, seed: 5, thick: [0.11, 0.25], segment: seg, hit: HIT.bomb, shatter: 2.0 }), u, 0, qual); yield;
    moon = new Globe(yield* buildShell({ count: tier === 'low' ? 18 : 26, seed: 21, thick: [0.18, 0.42], segment: seg * 2.2, hit: HIT.moon.clone().negate(), shatter: 1.6 }), u, 1, qual); yield;
    core = yield* makeCore(u, qual); haze = makeHaze(u, earth.shell.gaps, qual); yield; bits = yield* makeBits({ ...extra, uRingN: haze.u.uRingN, uRingX: haze.u.uRingX, uRingR: haze.u.uRingR }, qual); yield; back = makeBackdrop(DOOM_SUN, qual); yield; guest = makeSurvivor(u, qual); silo = yield* makeSilo(layout, qual); silo.warm(); yield; yield* guest.warm(); yield; moved = null; choreograph('silo'); yield;
    object.add(guest.mesh, silo.group); space.add(core, earth.mesh, moon.mesh, bits.rocks, bits.sparks, haze.group, back.group); built = true;
  }
  /** What was never finished was never drawn either: the garbage collector may have it. */
  const drop = () => { if (!built) return; built = false; space.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); }); space.clear(); object.remove(guest.mesh, silo.group); guest.dispose(); silo.dispose(); };
  let job = build(quality); const step = (ms: number) => { const t = performance.now(); while (!built && performance.now() - t < ms) if (job.next().done && !built) throw new Error('doom: the scenery broke off half-way'); }, pump = async () => { while (!built) { step(4); if (!built) await new Promise((ok) => setTimeout(ok)); } };

  /** Who flies where. Front slabs are steered out of the line of sight so the core shows through. */
  const choreograph = (cause: DoomCause) => {
    if (moved === cause) return; moved = cause; const hit = cause === 'moon' ? HIT.moon : HIT.bomb;
    moves = [earth, moon].map((g, k) => g.shell.slabs.map((s, i) => {
      const r = (n: number) => { const x = Math.sin((i + 1) * 12.9898 * n + k * 78.233) * 43758.5453; return x - Math.floor(x); }, ang = s.c.angleTo(hit), dir = s.c.clone(), small = clamp01(1.25 - s.size * 2.4);
      // neighbours move alike, so rafts of crust hold together with canyons between them; the struck side is thrown, the far side only comes loose
      const raft = 0.5 + 0.5 * Math.sin(s.c.x * 3.1 + 1.3) * Math.sin(s.c.y * 3.7 + 0.4) * Math.cos(s.c.z * 2.9 - 0.8), near = 1 - smoothstep(0.2, 2.1, ang), far = 0.16 + 0.30 * raft + 0.42 * near + (0.10 + 0.55 * near) * small * r(8) + 0.10 * r(7), loose = 0.35 + 0.65 * near + 0.5 * small;
      if (k === 0) { dir.z *= dir.z > 0 ? 0.55 : 0.8; dir.x *= 1.2; } else { dir.multiplyScalar(1.25).addScaledVector(hit, 0.5); dir.x -= 0.75; dir.y += 0.45; dir.z -= 0.3; }
      dir.x += (r(1) - 0.5) * 0.30 * loose; dir.y += (r(2) - 0.5) * 0.30 * loose; dir.z += (r(3) - 0.5) * 0.25 * loose; if (dir.length() < 0.55) dir.setLength(0.55);
      const A = far * (k ? 2.1 : 1), B = 0.12 + far * (k ? 1.5 : 0.55), axis = new THREE.Vector3(r(4) - 0.5, r(5) - 0.5, r(6) - 0.5).normalize();
      if (k === 0 && s.c.z > 0) { const x = s.c.x + dir.x * (A + B), y = s.c.y + dir.y * (A + B), d = Math.hypot(x, y), miss = 0.62 - d; if (miss > 0) { dir.x += x / d * miss / (A + B); dir.y += y / d * miss / (A + B); } } // never park in front of the core
      return { rel: (k === 0 ? 0.10 * ang : 0.05) + 0.10 * r(9), dir, A, B, axis, w: (0.25 + 1.3 * r(10)) * loose * (r(11) < 0.5 ? -1 : 1), slow: (0.010 + 0.028 * r(12)) * loose * (r(13) < 0.5 ? -1 : 1), seed: r(14), fly: 0 };
    }));
    // three small pieces come straight past the lens
    const near = moves[0].map((_, i) => i).filter((i) => earth.shell.slabs[i].c.z > 0.35).sort((a, b) => earth.shell.slabs[a].size - earth.shell.slabs[b].size);
    ([[-1.9, 1.0], [2.1, 0.55], [0.9, -1.35]] as const).forEach(([x, y]) => { const j = near.findIndex((i) => earth.shell.slabs[i].c.x * x > 0 && earth.shell.slabs[i].c.y * y > -0.1), i = near.splice(Math.max(j, 0), 1)[0]; if (i === undefined) return; const m = moves[0][i], c = earth.shell.slabs[i].c; m.dir.set(x - c.x, y - c.y, 9 - c.z); m.fly = 1; m.rel = 0.04; m.w = 1.6 * (x > 0 ? 1 : -1); });
  };
  const pose = (g: Globe, list: Move[], t: number, brk: number, front: number, hit: THREE.Vector3, fever: number) => {
    const slabs = g.shell.slabs; for (let i = 0; i < list.length && i < MAX_SLABS; i++) {
      const m = list[i], s = slabs[i], ub = t - brk - m.rel, x = front - s.c.angleTo(hit), lift = ease(0.25, 1.5, x) * fever, sh = lift * 0.0016 * Math.sin(t * (47 + 20 * m.seed) + m.seed * 40), D = ub > 0 ? (m.fly ? out(ub, 2.1) : m.A * out(ub, 0.62) + m.B * out(ub, 14)) : 0, rise = lift * (0.006 + 0.014 * m.seed) + sh;
      q.setFromAxisAngle(m.axis, lift * (m.seed - 0.5) * 0.05 + (ub > 0 ? m.w * 1.5 * out(ub, 1.7) + m.slow * ub : 0));
      g.set(i, m.dir.x * D + s.c.x * rise, m.dir.y * D + s.c.y * rise, m.dir.z * D + s.c.z * rise, 1, q);
    }
  };

  let clock = -1, flash = 0, shake = 0, shot: 'city' | 'space' = 'city', lastShot = '', cut = false, cause: DoomCause = 'silo';
  /** Seconds since doom. The sim keeps stepping after it has settled, so the wreck keeps drifting behind the invoice. */
  const read = (f: FrameCtx): number => {
    const d = f.sim.doom; if (!d) return -1; cause = d.cause; const t = Math.max(0, (f.sim.step - d.step + f.alpha) * SIM_DT);
    return f.sim.phase === 'settled' ? Math.max(t, DOOM_SHOW) : t;
  };

  /** Planet framing: distance (radii) at which the globe fills `share` of whichever side of the frame is tighter. */
  const fit = (cam: THREE.PerspectiveCamera, tall: number, wide: number) => { const h = Math.tan(cam.fov * Math.PI / 360); return 1 / Math.sin(Math.min(Math.atan(h) * tall, Math.atan(h * cam.aspect) * wide)); };
  const spaceCam = (t: number, cam: THREE.PerspectiveCamera) => {
    const T = TIMES[cause], ub = t - T.brk, tall = cam.aspect < 1, s = t - T.cut; cam.fov = tall ? 40 : 34; cam.updateProjectionMatrix();
    const push = 1.02 - 0.10 * ease(0, T.brk - T.cut, s) + 0.34 * out(ub, 0.6) + 0.22 * out(ub, 5), az = -0.10 + 0.035 * Math.min(s, T.brk - T.cut) + 0.30 * out(ub, 7) + 0.10 * Math.sin(Math.max(ub, 0) * 0.05), el = 0.02 + 0.06 * out(ub, 3) + 0.03 * Math.sin(Math.max(ub, 0) * 0.045), d = fit(cam, 0.72, 0.86) * push;
    cam.position.set(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d); look.set(0, tall ? -0.12 : -0.02, 0);
    if (cause === 'moon') { const k = 1 - ease(0.2, T.hit + 0.5, t); cam.position.x -= 0.55 * k; cam.position.y += 0.25 * k; look.x -= 0.34 * k; look.y += 0.24 * k; }
    still.position.copy(cam.position).multiplyScalar(R); still.lookAt(v.copy(look).multiplyScalar(R)); still.updateMatrix(); clean.copy(still.matrix);
    // hand on the camera, then the jolt
    const j = shake * 0.030, a = 0.0035; look.x += a * (Math.sin(t * 1.3) + 0.6 * Math.sin(t * 2.9 + 1)) + j * Math.sin(t * 71); look.y += a * (Math.sin(t * 1.1 + 2) + 0.6 * Math.sin(t * 3.3)) + j * Math.sin(t * 83 + 1); up.set(j * 0.5 * Math.sin(t * 59) + 0.004 * Math.sin(t * 0.9), 1, 0).normalize();
    cam.position.multiplyScalar(R); cam.up.copy(up); cam.lookAt(look.multiplyScalar(R)); cam.up.set(0, 1, 0);
  };

  const cityCam = (t: number, cam: THREE.PerspectiveCamera) => {
    silo.camera(t, cam, look); cam.updateProjectionMatrix(); const j = 0.15 + shake * 0.9, a = 0.22; look.x += a * (Math.sin(t * 1.9) + 0.5 * Math.sin(t * 4.3)) + j * Math.sin(t * 67); look.y += a * Math.sin(t * 2.3 + 1) + j * Math.sin(t * 79 + 1); cam.position.x += j * 0.05 * Math.sin(t * 53); cam.position.y += j * 0.04 * Math.sin(t * 61);
    up.set(0.02 * j * Math.sin(t * 47) + 0.012, 1, 0).normalize(); cam.up.copy(up); cam.lookAt(look); cam.up.set(0, 1, 0);
  };

  const levels = (t: number) => {
    const T = TIMES[cause], uh = t - T.hit, ub = t - T.brk;
    if (shot === 'space') { flash = clamp01(0.95 * pulse(uh, 0.06, 0.12) + 0.9 * pulse(ub, 0.05, 0.12)); shake = clamp01(0.55 * pulse(uh, 0.05, 0.35) + (uh > 0 && ub < 0 ? 0.10 + 0.16 * ease(0.4, 1, uh / (T.brk - T.hit)) : 0) + pulse(ub, 0.04, 0.55)); }
    else { flash = 0.9 * ease(T.cut - 0.16, T.cut, t) ** 2; shake = 0.12 + 0.55 * ease(0.2, 1.3, t); }
  };

  const star = (id: 'uStarA' | 'uStarB', p: THREE.Vector3, cam: THREE.Camera, gain: number, size: number) => { v.copy(p).multiplyScalar(R).project(cam); (haze.u[id].value as THREE.Vector4).set(v.x, v.y, gain, size); };
  const drawSpace = (f: FrameCtx, t: number) => {
    const T = TIMES[cause], uh = t - T.hit, ub = t - T.brk, isMoon = cause === 'moon', H = haze.u, cam = f.camera; choreograph(cause); hitA.copy(isMoon ? HIT.moon : HIT.bomb);
    const k = uh / 1.7, front = uh <= 0 ? -1 : 0.03 + 3.55 * k * (0.78 + 0.22 * k), fever = ease(0.1, 1, uh / (T.brk - T.hit));
    u.uCam.value.copy(cam.position).divideScalar(R); u.uT.value = t; u.uHit.value.copy(hitA); u.uFront.value = front; extra.uBreak.value = T.brk; extra.uHitT.value = T.hit;
    u.uCrack.value = uh <= 0 ? 0 : 0.003 + 0.013 * fever * fever + 0.008 * pulse(ub, 0.05, 0.5) - 0.0125 * out(ub, 1.5); u.uLava.value = 0.80 + 0.25 * fever + 0.15 * pulse(ub, 0.05, 1.2); u.uCool.value = 0.92 * out(ub - 0.7, 6.5);
    u.uCore.value = uh <= 0 ? 0 : 0.5 + 0.5 * fever + 0.75 * pulse(ub, 0.08, 1.1) - 0.52 * out(ub - 1, 6) + 0.03 * Math.sin(t * 0.7) * out(ub - 2, 4); u.uSkin.value = 0.95 * out(ub - 0.5, 2.6); u.uCoreR.value = 0.70 - 0.32 * out(ub - 0.05, 0.9) + 0.03 * pulse(ub, 0.1, 0.3);
    eul.set(0, 0.012 * (t - T.cut) - 0.02, 0); earth.spin.setFromMatrix4(m4.makeRotationFromEuler(eul));

    moon.mesh.visible = isMoon; if (isMoon) {
      const fall = clamp01(t / T.hit), e = 0.55 * fall + 0.45 * fall * fall, from = w.copy(MOON_FROM); if (cam.aspect < 1) from.set(-0.86, 1.06, 2.5);
      const depth = 1 + MOON_R * 0.96 - 0.52 * out(uh, 0.75) - 0.10 * out(uh, 3) + 0.35 * out(ub, 3); v.copy(hitA).multiplyScalar(1 + MOON_R * 0.96); if (uh <= 0) v.lerpVectors(from, v, e); else v.copy(hitA).multiplyScalar(depth);
      moon.at.set(v.x, v.y, v.z, MOON_R); u.uMoon.value.set(v.x, v.y, v.z, MOON_R); eul.set(0.25 + 0.06 * t, -0.55 + 0.10 * t, 0.15); moon.spin.setFromMatrix4(m4.makeRotationFromEuler(eul)); pose(moon, moves[1], t, T.brk - 0.15, uh > 0 ? uh * 2.2 : -1, hitA, fever);
    } else u.uMoon.value.set(0, 0, 60, MOON_R);
    u.uGrind.value = isMoon ? pulse(uh + 0.03, 0.06, 1.6) * (1 - 0.8 * out(ub, 0.8)) : 0;
    pose(earth, moves[0], t, T.brk, front, hitA, fever); Globe.pose.needsUpdate = true;

    // the haze follows the break-up
    H.uReach.value = ub <= 0 ? 1.75 : 1.75 + 1.15 * out(ub, 0.8) + 0.25 * out(ub, 8); H.uGas.value = ub <= 0 ? 0 : ease(0, 0.35, ub) * (0.26 + 1.25 * Math.exp(-ub / 1.7)); H.uHot.value = 0.85 * Math.exp(-Math.max(ub, 0) / 1.2) + 0.10; H.uShaft.value = uh <= 0 ? 0 : fever * fever * 0.9 * (1 - 0.72 * out(ub, 1.6)) + 1.3 * pulse(ub, 0.05, 0.5); H.uPlume.value = uh <= 0 ? 0 : clamp01(uh / 2.6); H.uSunk.value = isMoon ? 0 : 1;
    haze.volume.visible = uh > 0; H.uAirOn.value = ub < 0.05 ? 1 : 0; H.uShed.value = uh <= 0 ? 0 : 0.55 * fever * (ub < 0 ? 1 : Math.exp(-ub / 0.85)); H.uShedR.value = 1.012 + 0.05 * fever * fever + 2.6 * out(ub, 1.25);
    H.uRing.value = ub <= 0 ? 0 : ease(0, 0.08, ub) * (0.9 * Math.exp(-ub / 1.5) + 0.075); H.uRingR.value = 0.8 + 3.3 * out(ub, 1.0) + 0.7 * out(ub, 9); H.uGlare.value = ub <= 0 ? 0 : 0.10 + 1.1 * Math.exp(-ub / 0.8) - 0.05 * out(ub - 2, 5); H.uHalo.value = ub <= 0 ? 0.30 * fever * fever : 0.30 + 1.3 * Math.exp(-ub / 0.7) - 0.16 * out(ub - 1, 6); H.uAsp.value = cam.aspect;
    star('uStarA', w.copy(hitA).multiplyScalar(1.01), cam, uh < -0.10 ? 0 : uh < 0 ? 0.30 * (1 + uh / 0.10) : 0.35 + 12 * pulse(uh, 0.07, 0.11) + 0.9 * Math.exp(-uh / 0.35) - 0.35 * ease(0.8, 1.4, uh), uh < 0 ? 0.12 : 0.25 + 1.4 * pulse(uh, 0.08, 0.22)); star('uStarB', w.set(0, 0, 0), cam, ub <= 0 ? 0 : 7 * pulse(ub, 0.04, 0.12) + 0.42 * Math.exp(-ub / 1.6) + 0.05, 0.6 + 1.6 * pulse(ub, 0.06, 0.4));
    bits.rocks.visible = ub > 0; bits.sparks.visible = uh > 0; guest.update(t - T.guest, cause, clean, cam.fov, cam.aspect, u.uCore.value); back.dim.value = 1 - 0.75 * clamp01(flash) - 0.2 * Math.exp(-Math.max(ub, 0));
  };

  return {
    object, moon: moonMap(quality),
    preload: async () => { await pump(); await spaceReady(); if (built) silo.warm(); }, // again, in case the models came later than we did
    *grow() { while (!built) { step(1); yield; } yield spaceReady(); if (built) silo.warm(); },
    camera(f, cam) {
      const t = read(f); if (t < 0) return false; step(1e9); clock = t; shot = t < TIMES[cause].cut ? 'city' : 'space'; levels(t);
      if (shot === 'space') spaceCam(t, cam); else cityCam(t, cam); cam.updateMatrixWorld(); return true;
    },
    update(f) {
      const t = read(f); object.visible = t >= 0; clock = t; if (t < 0) { lastShot = ''; flash = shake = 0; cut = false; return; } step(1e9);
      shot = t < TIMES[cause].cut ? 'city' : 'space'; levels(t); cut = lastShot !== shot; lastShot = shot; space.visible = shot === 'space'; silo.group.visible = shot === 'city'; if (shot === 'space') drawSpace(f, t); else { guest.mesh.visible = false; silo.update(t, cause === 'donut'); }
    },
    onEvents(_e: readonly SimEvent[]) { /* pose comes from sim.doom alone, so seeking works */ },
    reset() { object.visible = false; clock = -1; flash = shake = 0; lastShot = ''; cut = false; },
    setQuality(qual) { if (qual.tier === tier) return; drop(); tier = qual.tier; job = build(qual); void pump(); }, // the old one is gone, the new one grows quietly; if the end comes first, update() finishes it on the spot
    get flash() { return flash; }, get shake() { return shake; }, get shot() { return shot; }, get seconds() { return clock; }, get cut() { return cut; },
  };
}
