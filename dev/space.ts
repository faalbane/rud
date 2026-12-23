/** Drives the space modules with a fake SimView. window.go(T, opts) jumps to second T of a scripted run: 0-8 orbit, 8-11.4 entry, then approach.
 *  opts: docked, dock = metres to the port, tli 0..1, speed = m/s, mach = [n] fired hitAt frames before the end, fall = satellite ids on their way down (fallT = seconds to go), ring = [x, y, z, lean] rolling through town. */
import * as THREE from 'three';
import { Engine } from '../src/render/engine.ts';
import type { FrameCtx, RenderModule } from '../src/render/module.ts';
import type { Phase, QualityTier, SimEvent } from '../src/types.ts';
import { layoutOf } from '../src/sim/places/index.ts';
import { APPROACH, ENTRY, MACH1, ORBIT } from '../src/config.ts';
import { createOrbit } from '../src/render/space/orbit.ts';
import '@fontsource/barlow-condensed/900-italic.css';
import '@fontsource/barlow-condensed/900.css';
import { createClouds } from '../src/render/space/clouds.ts';
import { createPickups } from '../src/render/space/pickups.ts';
import { createSky, makeEnvMap } from '../src/render/space/sky.ts';
import { createRocket } from '../src/render/space/rocket.ts';
import { spaceReady, whiteoutAmount } from '../src/render/space/util.ts';
import { loadModels, type ModelLibrary } from '../src/render/models/index.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const qs = new URLSearchParams(location.search), canvas = document.querySelector('canvas')!;
const engine = new Engine(canvas, (qs.get('tier') ?? 'high') as QualityTier), layout = layoutOf(1);
/** Real library when it has the mesh, coloured primitives until then. */
const paint = (g: THREE.BufferGeometry, r: number, gr: number, b: number, rough = 0.5, metal = 0, code = 0) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); const n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 4).map((_, i) => 255 * [r, gr, b, 1][i % 4]), 4, true)); g.setAttribute('aSurf', new THREE.BufferAttribute(new Uint8Array(n * 4).map((_, i) => 255 * [0, rough, metal, code][i % 4]), 4, true)); return g; };
const cyl = (r0: number, r1: number, l: number, z: number) => new THREE.CylinderGeometry(r0, r1, l, 40, 1).rotateX(-Math.PI / 2).translate(0, 0, z);
const standin = {
  body: () => { const nose = new THREE.LatheGeometry(Array.from({ length: 14 }, (_, i) => new THREE.Vector2(2.3 * Math.sin((i / 13) * Math.PI / 2) ** 0.8 + 1e-3, -7 * (i / 13))), 40).rotateX(-Math.PI / 2).translate(0, 0, -23); const bells = [[0, 0], ...Array.from({ length: 8 }, (_, i) => [1.45 * Math.cos(i * Math.PI / 4), 1.45 * Math.sin(i * Math.PI / 4)])].map(([x, y]) => paint(cyl(0.22, 0.46, 1.1, 22.6).translate(x, y, 0), 0.25, 0.2, 0.18, 0.35, 1));
    return mergeGeometries([paint(nose, 0.8, 0.8, 0.8, 0.35), paint(cyl(2.3, 2.3, 20, -6), 0.82, 0.82, 0.84, 0.3), paint(cyl(2.32, 2.32, 3, 5.5), 0.04, 0.04, 0.045, 0.6), paint(cyl(2.3, 2.3, 15, 14.5), 0.78, 0.78, 0.8, 0.32), ...bells])!; },
  sat: () => mergeGeometries([paint(new THREE.BoxGeometry(5, 5, 8), 0.8, 0.55, 0.2, 0.3, 1), paint(new THREE.BoxGeometry(26, 0.3, 6), 0.02, 0.04, 0.14, 0.15, 0.6), paint(new THREE.SphereGeometry(3, 20, 12).translate(0, 0, -6), 0.8, 0.8, 0.8)])!,
  air: () => paint(new THREE.SphereGeometry(6, 24, 16).scale(1, 1, 2.6), 0.8, 0.3, 0.2),
};
let real: ModelLibrary | null = null; try { real = await loadModels(); } catch (err) { console.log('[models] stand-ins', String(err)); }
const cache = new Map<string, THREE.BufferGeometry>(), pick = (k: string, alt: () => THREE.BufferGeometry) => { let g = real?.all.get(k) ?? cache.get(k); if (!g) { g = alt(); cache.set(k, g); console.log('[stand-in]', k); } return g; };
const models = { satellite: (t: any, r?: number) => real ? real.satellite(t, r) : pick('s_' + t, standin.sat), shipPart: (p: any, l: any) => real ? real.shipPart(p, l) : pick('k_' + p, standin.sat), airborne: (t: string) => pick('a_' + t, standin.air), rocket: () => real?.all.get('rocket:body') ? real.rocket() : { body: pick('rocket:body', standin.body), sections: [paint(cyl(2.3, 2.3, 14, 0), .8, .8, .8), paint(cyl(2.3, 2.3, 16, 0), .8, .8, .8), paint(cyl(2.3, 2.3, 14, 0), .7, .7, .7)], sectionOffsets: [-16, -1, 14] } } as unknown as ModelLibrary;
engine.setSize(innerWidth, innerHeight, 1);
await document.fonts.load('italic 900 40px "Barlow Condensed"'); await document.fonts.load('900 40px "Barlow Condensed"'); engine.scene.environment = makeEnvMap(engine.renderer);
/** Block-out city so the approach has something to dive at. */
function boxCity(): RenderModule {
  const object = new THREE.Group(), g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.6 }), layout.structures.length), o = new THREE.Object3D();
  layout.structures.forEach((s, i) => { o.position.set(s.x, s.y, s.z); o.rotation.y = s.yaw; o.scale.set(s.nx * s.sx, s.ny * s.sy, s.nz * s.sz); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, new THREE.Color(...s.tint).multiplyScalar(0.6)); }); m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40000, 20000).rotateX(-Math.PI / 2).translate(0, 0, 456 - 10000), new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.8 })), sea = new THREE.Mesh(new THREE.PlaneGeometry(40000, 20000).rotateX(-Math.PI / 2).translate(0, -3, 456 + 10000), new THREE.MeshStandardMaterial({ color: 0x050a10, roughness: 0.15 })); ground.receiveShadow = true; object.add(m, ground, sea);
  return { object, update: (f) => { object.visible = f.sim.world === 'city'; } };
}
const sim: any = { layout, step: 0, time: 0, phase: 'orbit' as Phase, phaseTime: 0, sinceImpact: -1, timeScale: 1, multiplier: 1, damage: 0, total: 0, ledger: new Map(), boomMeter: 0, boomReady: false, boomsUsed: 0, clusters: [], bodies: [],
  pickupTaken: new Uint8Array(layout.pickups.length), satelliteHit: new Uint8Array(layout.satellites.length), airborneHit: new Uint8Array(layout.airborne.length),
  world: 'orbit', orbital: [], docked: false, dock: null, tli: 0, fuelMax: 1, moonMeter: 0, failsafes: 0, doom: null, pools: [], meltdownIn: -1, launchIn: -1,
  rocket: { mach: 0, pos: [0, 0, 0], prev: [0, 0, 0], vel: [0, 0, -900], quat: [0, 0, 0, 1], prevQuat: [0, 0, 0, 1], yaw: 0, pitch: 0, roll: 0, speed: 900, fuel: 1, burning: false, heat: 0, altKm: 408, wrecked: false, live: false } };
/** ?city=1 swaps the block-out for the real city modules. */
async function realCity(): Promise<RenderModule[]> {
  const [a, b, c, d, e2, g] = await Promise.all([import('../src/render/city/terrain.ts'), import('../src/render/city/ground.ts'), import('../src/render/city/water.ts'), import('../src/render/city/structures.ts'), import('../src/render/city/traffic.ts'), import('../src/render/city/props.ts')]), Q = engine.quality;
  sim.cellAlive = new Uint8Array(200000).fill(1); sim.cellCluster = new Uint16Array(200000); sim.vehicleAwake = new Uint8Array(5000); sim.vehicleWrecked = new Uint8Array(5000); sim.propGone = new Uint8Array(20000);
  return [a.createTerrain(layout, Q), b.createGround(layout, Q), c.createWater(layout, Q), d.createStructures(layout, real!, Q), e2.createTraffic(layout, real!, Q), g.createProps(layout, real!, Q)];
}
const modules: RenderModule[] = [createSky(layout, engine.quality), createOrbit(layout, models, engine.quality), createClouds(engine.quality), createRocket(models, engine.quality), createPickups(layout, engine.quality), ...(qs.get('city') ? await realCity() : [boxCity()])]; modules.forEach((m) => engine.add(m));

const ORBIT_T = ORBIT.LENGTH / ORBIT.SPEED, ENTRY_T = ENTRY.DURATION, q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), v = new THREE.Vector3();
type Opt = { x?: number; y?: number; burn?: boolean; yaw?: number; pitch?: number; roll?: number; hit?: number[]; hitAt?: number; take?: number[]; docked?: boolean; dock?: number; tli?: number; speed?: number; mach?: number[]; fall?: number[]; fallT?: number; ring?: number[]; air?: number[]; wreck?: boolean; cam?: { off?: number[]; look?: number[]; fov?: number; world?: number[]; at?: number[] }; warm?: number; dt?: number };
let time = 0, Tend = 0;
function pose(T: number, o: Opt) {
  const r = sim.rocket; r.prev = [...r.pos]; r.prevQuat = [...r.quat]; sim.docked = !!o.docked; sim.tli = o.tli ?? 0; sim.world = 'orbit'; r.mach = 0; const S = layout.satellites.find((s) => s.ring)!;
  if (T < ORBIT_T + ENTRY_T) {
    const orbit = T < ORBIT_T || o.dock !== undefined || o.tli !== undefined, k = orbit ? T / ORBIT_T : (T - ORBIT_T) / ENTRY_T; sim.phase = orbit ? 'orbit' : 'entry'; sim.phaseTime = orbit ? T : T - ORBIT_T;
    r.pos = [o.x ?? 0, o.y ?? 0, -ORBIT.SPEED * T]; r.vel = [0, 0, -900]; r.speed = 900; r.heat = orbit ? Math.max(0, k - 0.9) * 0.6 : Math.min(1, 0.06 + k * 1.5);
    r.altKm = orbit ? ORBIT.ALT_START_KM + (ORBIT.ALT_END_KM - ORBIT.ALT_START_KM) * k : ENTRY.ALT_START_KM + (ENTRY.ALT_END_KM - ENTRY.ALT_START_KM) * k; e.set(o.pitch ?? 0, o.yaw ?? 0, o.roll ?? 0);
    if (o.dock !== undefined) { sim.phase = 'docking'; const g = o.dock + 16 * (Tend - T); r.pos = [S.x, S.y, S.z + S.ring!.port + 23 + g]; e.set(0, 0, S.spin[2] * T); sim.dock = { distance: g, closing: 16, closingMax: 10, rollRate: 0.8, targetRate: 0.8, rollError: 0, rollMax: 0.2, offAxis: 0, state: 'approach' }; }
  } else {
    sim.world = 'city'; const t = T - ORBIT_T - ENTRY_T, sp = o.speed ?? (o.burn ? APPROACH.BURN_SPEED : APPROACH.SPEED), p = o.pitch ?? APPROACH.PITCH, y = o.yaw ?? 0; sim.phase = 'approach'; sim.phaseTime = t; r.speed = sp; r.mach = sp / MACH1; r.heat = 0.35 * Math.max(0, 1 - t / 1.6);
    v.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)); r.vel = [v.x * sp, v.y * sp, v.z * sp]; r.pos = [APPROACH.X + (o.x ?? 0) + v.x * sp * t, APPROACH.Y + (o.y ?? 0) + v.y * sp * t, APPROACH.Z + v.z * sp * t]; r.altKm = r.pos[1] / 1000; e.set(p, y, o.roll ?? 0);
  }
  r.pitch = e.x; r.yaw = e.y; r.roll = e.z; q.setFromEuler(e); r.quat = [q.x, q.y, q.z, q.w]; r.burning = !!o.burn; sim.time = T; r.wrecked = !!o.wreck; sim.bodies = [];
  sim.orbital = (o.fall ?? []).map((id, i) => { const l = 0.95, a = 0.5 * i - 0.9, d = [Math.sin(a) * Math.cos(l), Math.sin(l), -Math.cos(a) * Math.cos(l)], left = Math.max(0, (o.fallT ?? 2) + i * 0.6 + (Tend - T)), aim = [40 + 90 * Math.sin(i * 2.1), 1, 60 - 110 * i], at = (k: number) => aim.map((q, j) => q + d[j] * 270 * k); return { id: i, sat: id, r: i ? 5 : 7.8, landed: left <= 0, pos: at(left), prev: at(left), vel: d.map((q) => -q * 270) }; });
  if (o.ring) { sim.docked = true; r.wrecked = true; r.pos = r.prev = [o.ring[0], 20, o.ring[2] + 60]; sim.phase = 'crash'; const u = (T - Tend) * 90, p = [o.ring[0] + u, o.ring[1], o.ring[2]], qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.ring[3] ?? 0, 0, -u / 41, 'YXZ')), quat = [qq.x, qq.y, qq.z, qq.w]; sim.bodies.push({ id: 90, kind: 'ring', ref: S.id, pos: p, prev: p, quat, prevQuat: quat, vel: [90, 0, 0], hx: 41, hy: 41, hz: 5, asleep: (o.ring[3] ?? 0) > 1.4, burning: 1, hidden: false }); }
  if (o.wreck) { // three pieces tumbling above the harbour front
    sim.phase = 'crash'; r.burning = false; r.heat = 0;
    for (let i = 0; i < 3; i++) { const a = T * (1.1 + i * 0.7) + i * 2, qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(a, a * 0.7 + 1, i)), pos = [-60 + i * 24, 26 + 7 * i, 500 - i * 9], quat = [qq.x, qq.y, qq.z, qq.w]; sim.bodies.push({ id: i, kind: 'rocket', ref: i, pos, prev: pos, quat, prevQuat: quat, asleep: false, burning: 1, hidden: false }); }
    r.pos = r.prev = [-40, 30, 490];
  }
}
const f: FrameCtx = { sim, alpha: 1, dt: 0, realDt: 0, time: 0, camera: engine.camera, renderer: engine.renderer, quality: engine.quality, phase: 'orbit', focus: new THREE.Vector3() };
function camera(o: Opt) {
  const c = engine.camera, r = sim.rocket, k = o.cam ?? {}, p = new THREE.Vector3(...(r.pos as [number, number, number]));
  c.fov = k.fov ?? 58; c.updateProjectionMatrix();
  if (k.world) { c.position.set(...(k.world as [number, number, number])); c.lookAt(...((k.at ?? r.pos) as [number, number, number])); }
  else { q.set(...(r.quat as [number, number, number, number])); c.position.set(...((k.off ?? (sim.docked && !r.wrecked ? [0, 34, 118] : [0, 17.5, 68])) as [number, number, number])).applyQuaternion(q).add(p); v.set(...((k.look ?? (sim.docked && !r.wrecked ? [0, -10, -482] : [0, -0.5, -532])) as [number, number, number])).applyQuaternion(q).add(p); c.lookAt(v); }
  f.focus.copy(p); engine.camera.updateMatrixWorld();
}
(window as any).layout = layout;
(window as any).go = (T: number, o: Opt = {}) => {
  const n = o.warm ?? 6, dt = o.dt ?? 1 / 30; Tend = T; modules.forEach((m) => m.reset?.()); sim.satelliteHit.fill(0); sim.pickupTaken.fill(0); sim.airborneHit.fill(0); sim.dock = null;
  for (let i = n; i >= 0; i--) {
    pose(Math.max(0, T - i * dt), o); f.dt = f.realDt = dt; time += dt; f.time = time; f.phase = sim.phase; f.quality = engine.quality; camera(o); const ev: SimEvent[] = [];
    if (i === o.hitAt || (i === n && o.hitAt === undefined)) { for (const id of o.hit ?? []) { sim.satelliteHit[id] = 1; const s = layout.satellites[id]; ev.push({ t: 'deorbit', sat: id, pieces: s.r >= 24 ? 5 : s.r >= 13 ? 2 : 1, pos: [s.x, s.y, s.z] }); ev.push({ t: 'satellite', id, pos: [s.x, s.y, s.z], vel: sim.rocket.vel, value: s.value, label: s.label }); } for (const id of o.take ?? []) { sim.pickupTaken[id] = 1; const p = layout.pickups[id]; ev.push({ t: 'pickup', id, type: p.type, pos: [p.x, p.y, p.z], label: p.label }); } for (const k of o.mach ?? []) ev.push({ t: 'mach', n: k, pos: [...sim.rocket.pos] as [number, number, number] }); for (const id of o.air ?? []) { sim.airborneHit[id] = 1; const a = layout.airborne[id]; ev.push({ t: 'airborne', id, pos: [a.x, a.y, a.z], vel: sim.rocket.vel, value: a.value, label: a.label }); } }
    for (const m of modules) { m.onEvents?.(ev, f); m.update(f); }
  }
  engine.post.whiteout = whiteoutAmount(sim); engine.post.space = sim.world === 'orbit' ? 1 : 0; engine.post.cut = true;
  const t0 = performance.now(); for (let i = 0; i < 3; i++) { engine.render(f); if (i) engine.post.cut = false; } const gl = engine.renderer.getContext(); gl.finish();
  return { ms: Math.round((performance.now() - t0) / 3), calls: engine.stats.calls, tris: engine.stats.triangles };
};
await spaceReady(); (window as any).go(+(qs.get('t') ?? 0)); (window as any).__ready = true;
/** Rough relative cost: forces the pipeline to finish by reading one pixel back. */
(window as any).cost = (label: string, n = 3) => { const gl = engine.renderer.getContext() as WebGL2RenderingContext, px = new Uint8Array(4), run = () => { const t = performance.now(); for (let i = 0; i < n; i++) { engine.render(f); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t) / n; }; run(); const all = run(), out: Record<string, number> = { all: Math.round(all) }; for (const m of modules) for (const c of m.object.children.length ? [...m.object.children] : [m.object]) { if (!c.visible || !m.object.visible) continue; c.visible = false; out[`${m.object.name}/${c.name || c.type + c.renderOrder}`] = Math.round(all - run()); c.visible = true; } return label + JSON.stringify(out); };
