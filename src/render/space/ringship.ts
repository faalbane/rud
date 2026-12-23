/** "The Endurable": twelve modules, four spokes and a hub, assembled from the kit in orbit.glb. Drawn in orbit, on the nose of the rocket, rolling through town, and in pieces. */
import * as THREE from 'three';
import { ROCKET, SIM_DT } from '../../config.ts';
import type { LunarLayout, Quality, SatelliteDef, SimEvent } from '../../types.ts';
import { makeSurfMaterial, type ModelLibrary, type ShipPart } from '../models/index.ts';
import { lunarHeight } from '../../sim/moon.ts';
import type { FrameCtx } from '../module.ts';
import { damp, lcg, satelliteAt, smoothstep, worldOf } from './util.ts';
import { Streak, type Trails } from './trails.ts';

const RIM: ShipPart[] = ['hab', 'cargo', 'drive'], N = 12, HUB = 12, SPOKE = 13, PARTS = 17, KINDS: readonly [ShipPart, number][] = [['hab', 4], ['cargo', 4], ['drive', 4], ['hub', 1], ['spoke', 4], ['latch', 6]];
const Z = new THREE.Vector3(0, 0, 1), GONE = new THREE.Matrix4().makeScale(0, 0, 0), V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
/** Lamps on the four guide arms (hub frame), and the bells of a drive module (module frame). */
const ARM = { r0: 6.05, z0: 4.0, r1: 5.25, z1: 7.7, n: 6 }, BELLS = [3.75, -3.75], BELL_Y = -0.35, BELL_Z = 5.9;

/** Shared surface material plus hull plating, thermal tiles, work lights and re-entry heat on whatever faces the wind (local -Z). */
function shipMaterial(u: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const m = makeSurfMaterial({ crumple: true, feature: 3 }), base = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + 'ring';
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r); Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKN;').replace('vec3 transformed = rud', 'vKN = normal; vec3 transformed = rud');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vKN; uniform float uHeat; uniform vec4 uLamp[2]; uniform vec3 uLampC[2];')
      .replace('#include <alphamap_fragment>', /* glsl */ `
        float plate = 0.0; vec3 kn = abs(vKN); bool tile = vRTint.r < 0.05 && vRSurf.y > 0.6;
        if (rCode < 0.1 && !rGlass && rMetal < 0.6) { // rows of plates, staggered; black tiles are smaller
          vec2 q = kn.x > max(kn.y, kn.z) ? vRObj.zy : kn.y > kn.z ? vRObj.xz : vRObj.xy; vec2 sz = tile ? vec2(0.42) : vec2(2.3, 1.25); q /= sz; float row = floor(q.y); q.x += row * 0.37; vec2 id = vec2(floor(q.x), row), w = fwidth(q) * 1.1 + 0.014, e = min(fract(q), 1.0 - fract(q));
          float fine = 1.0 - smoothstep(0.18, 0.7, max(w.x, w.y)), h = rudH1(vec3(id, vRState.w * 9.0 + kn.y)), h2 = rudH1(vec3(id.yx, 4.0 + vRState.w)); plate = (1.0 - min(smoothstep(0.0, w.x, e.x), smoothstep(0.0, w.y, e.y))) * fine;
          diffuseColor.rgb *= (tile ? 0.55 + 1.3 * h * h : 0.91 + 0.12 * h) * (1.0 - (tile ? 0.55 : 0.34) * plate); rRough = clamp(rRough + (h2 - 0.5) * 0.22 * fine, 0.12, 1.0);
          float grime = smoothstep(0.45, 0.8, rudN1(vRObj * vec3(0.7, 0.25, 0.7) + 3.0) * 0.7 + rN * 0.3); diffuseColor.rgb *= 1.0 - 0.22 * grime; }`)
      .replace('#include <lights_fragment_begin>', /* glsl */ `
        { for (int i = 0; i < 2; i++) { vec3 l = uLamp[i].xyz + vViewPosition; float d = dot(l, l); totalEmissiveRadiance += diffuseColor.rgb * uLampC[i] * (0.18 + max(dot(normal, l / sqrt(d)), 0.0)) * mix(0.45, 1.0, vRTint.a) / (d + uLamp[i].w); }
          if (uHeat > 0.003) { float hn = rudN1(vRObj * vec3(0.5, 0.5, 0.2)) * 0.6 + rudN1(vRObj * 2.1) * 0.4, k = uHeat * (smoothstep(-0.2, 0.9, -vKN.z) * 0.85 + smoothstep(3.0, -4.5, vRObj.z) * 0.35) * (0.6 + 0.75 * hn) * (1.0 + plate * 0.8);
            totalEmissiveRadiance += vec3(1.0, 0.20, 0.035) * k * k * 5.5 + vec3(1.0, 0.62, 0.25) * pow(k, 5.0) * 13.0; } }
        #include <lights_fragment_begin>`);
  };
  return m;
}

/** Hull lettering, cut out rather than blended, so it lives on the opaque layer. */
const SIGNS = ['THE ENDURABLE', 'GIFT SHOP', 'CRYO (FULL)', 'NO SMOKING, NO AIR', 'LOST PROPERTY', 'ESCAPE POD (STAFF)', 'QUIET CARRIAGE', 'GYM', 'EXIT: DO NOT'];
function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = 1024, H = 160; c.width = W; c.height = H * SIGNS.length; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  SIGNS.forEach((s, i) => { g.font = `900 ${i ? 128 : 152}px "Barlow Condensed", sans-serif`; g.fillText(s, W / 2, H * (i + 0.53), W - 24); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}
function makeSigns() {
  const list: { part: number; m: THREE.Matrix4 }[] = [], row: number[] = [], ink: number[] = [], place = (part: number, x: number, y: number, z: number, w: number, sign: number, dark: number) => { list.push({ part, m: new THREE.Matrix4().makeScale(w, w * 160 / 1024, 1).setPosition(x, y, z) }); row.push(sign); ink.push(dark); };
  for (let k = 0; k < 4; k++) { place(k * 3 + 2, 0, 2.1, 1.71, 6.2, 0, 1); place(k * 3, -4.6, 2.26, 4.28, 4.3, 1 + k * 2, 0); place(k * 3, 4.6, 2.26, 4.28, 4.3, 2 + k * 2, 0); }
  const g = new THREE.PlaneGeometry(1, 1), n = list.length; g.setAttribute('aSign', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((_, i) => [row[i], ink[i]])), 2));
  const mat = new THREE.MeshStandardMaterial({ map: signTexture(), alphaTest: 0.45, roughness: 0.6, envMapIntensity: 1 }); mat.customProgramCacheKey = () => 'shipsign';
  mat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSign; varying float vInk;').replace('#include <uv_vertex>', `#include <uv_vertex>\nvInk = aSign.y; vMapUv = vec2(uv.x, (${SIGNS.length}.0 - 1.0 - aSign.x + uv.y) / ${SIGNS.length}.0);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vInk;').replace('#include <map_fragment>', 'diffuseColor = vec4(mix(vec3(0.05), vec3(0.88, 0.86, 0.80), vInk), texture2D(map, vMapUv).a);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * 0.10;'); };
  const mesh = new THREE.InstancedMesh(g, mat, n); mesh.frustumCulled = false; return { mesh, list };
}

interface Loose { on: boolean; still: boolean; readonly p: THREE.Vector3; readonly v: THREE.Vector3; readonly q: THREE.Quaternion; readonly ax: THREE.Vector3; w: number }

export class RingShip {
  readonly object = new THREE.Group(); readonly mats: THREE.MeshStandardMaterial[] = [];
  /** Where it is right now, for whoever wants to light or film it. */
  readonly centre = V(); readonly quat = Q(); visible = false;
  /** 0..1 eased, 1 = it is being pushed for all it is worth. */
  throttle = 0;
  private u = { uHeat: { value: 0 }, uLamp: { value: [new THREE.Vector4(0, 0, 0, 1), new THREE.Vector4(0, 0, 0, 1)] }, uLampC: { value: [new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0)] } };
  private sets: Record<ShipPart, { mesh: THREE.InstancedMesh; state: THREE.InstancedBufferAttribute; near: THREE.BufferGeometry; far: THREE.BufferGeometry }>; private signs = makeSigns(); private def: SatelliteDef | null = null; private lunar: LunarLayout | null = null;
  private home: THREE.Matrix4[] = []; private world = Array.from({ length: PARTS }, () => new THREE.Matrix4()); private state = new Float32Array(PARTS * 4); private loose: Loose[] = Array.from({ length: PARTS }, () => ({ on: false, still: false, p: V(), v: V(), q: Q(), ax: V(), w: 0 }));
  private slots: { mesh: THREE.InstancedMesh; state: THREE.InstancedBufferAttribute; i: number }[] = [];
  private wrecked = false; private shattered = false; private latch = 0; private vac = 1; private age = 0;
  private a = V(); private b = V(); private c = V(); private qa = Q(); private qb = Q(); private base = Q(); private m = new THREE.Matrix4(); private m2 = new THREE.Matrix4(); private tmp = new THREE.Matrix4(); private vel = V(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private one = new THREE.Vector3(1, 1, 1); private at3: [number, number, number] = [0, 0, 0];

  constructor(models: ModelLibrary, quality: Quality, private trails: Trails) {
    const lod = quality.tier === 'low' ? 1 : 0, mat = shipMaterial(this.u), sets = {} as RingShip['sets']; this.mats.push(mat, this.signs.mesh.material as THREE.MeshStandardMaterial);
    for (const [k, n] of KINDS) {
      const state = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); state.setUsage(THREE.DynamicDrawUsage);
      const geo = (l: 0 | 1) => { const src = models.shipPart(k, l), g = new THREE.BufferGeometry(); g.index = src.index; for (const name of Object.keys(src.attributes)) g.setAttribute(name, src.attributes[name]); g.boundingSphere = src.boundingSphere; g.setAttribute('aState', state); return g; }, near = geo(lod), far = lod ? near : geo(1);
      const mesh = new THREE.InstancedMesh(near, mat, n); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = !lod || (near.index?.count ?? 0) > 3000; sets[k] = { mesh, state, near, far }; this.object.add(mesh);
    }
    this.sets = sets; for (let i = 0; i < PARTS; i++) this.slots.push({ ...sets[i < N ? RIM[i % 3] : i === HUB ? 'hub' : 'spoke'], i: i < N ? (i / 3) | 0 : i === HUB ? 0 : i - SPOKE });
    this.object.add(this.signs.mesh); this.object.name = 'ringship';
    for (let i = 0; i < N; i++) { const a = i * Math.PI / 6; this.home.push(new THREE.Matrix4().makeRotationZ(a - Math.PI / 2).multiply(this.m.makeTranslation(0, 36, 0))); }
    this.home.push(new THREE.Matrix4()); for (let k = 0; k < 4; k++) this.home.push(new THREE.Matrix4().makeRotationZ(k * Math.PI / 2).multiply(this.m.makeTranslation(18.7, 0, 0)));
    this.reset();
  }
  reset(): void { this.wrecked = this.shattered = false; this.latch = this.throttle = this.age = 0; for (const l of this.loose) l.on = l.still = false; for (let i = 0; i < PARTS; i++) this.state.set([0, 0, 1, (i * 0.618034) % 1], i * 4); }

  onEvent(e: SimEvent, f: FrameCtx): void { if (e.t === 'satellite' && this.def && e.id === this.def.id && !f.sim.docked) this.shatter(f, e.vel); }
  /** Comes apart at the joints; everything keeps most of the rocket's speed so that you get to watch. */
  private shatter(f: FrameCtx, vel: readonly number[]): void {
    this.shattered = this.wrecked = true; this.age = 0; const r = lcg(77), fast = Math.abs(vel[2]) > 200, from = this.c.fromArray(f.sim.rocket.pos); from.z = this.centre.z;
    for (let i = 0; i < PARTS; i++) {
      const l = this.loose[i], out = this.a; this.world[i].decompose(l.p, l.q, out); out.copy(l.p).sub(from); const d = Math.max(out.length(), 4), kick = (fast ? 26 : 12) * (0.5 + 34 / (d + 12)); out.multiplyScalar(kick / d);
      l.v.set(out.x + (r() - 0.5) * 14, out.y + (r() - 0.5) * 14, out.z * 0.5 + (r() - 0.6) * 22).addScaledVector(this.b.fromArray(vel as [number, number, number]), 0.9 - 0.06 * r()); l.ax.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize(); l.w = (0.3 + 1.6 * r()) * (i === HUB ? 0.4 : 1); l.on = true; l.still = false;
      this.hurt(i, Math.min(0.9, 22 / (d + 14) + 0.25 * r()), 0.25 + 0.6 * r() * (20 / (d + 10)), 0.15 * r());
    }
  }
  private hurt(i: number, crumple: number, burnt: number, lit: number): void { const s = this.state, k = i * 4; s[k] = Math.max(s[k], crumple); s[k + 1] = Math.max(s[k + 1], burnt); s[k + 2] = lit; }
  /** First contact with something that does not move: loses two modules, keeps rolling. */
  private crash(vx: number, vy: number, vz: number): void {
    this.wrecked = true; this.age = 0; const r = lcg(2024); for (let i = 0; i < PARTS; i++) this.hurt(i, i === HUB ? 0.2 : i >= SPOKE ? 0.15 + 0.2 * r() : 0.12 + 0.5 * r() * r(), 0.15 + 0.65 * r(), r() < 0.25 ? 0.6 : 0.05);
    for (const i of [4, 5, 10]) { const l = this.loose[i], s = this.a; this.world[i].decompose(l.p, l.q, s); s.copy(l.p).sub(this.centre).normalize(); l.v.set(vx * 0.10 + s.x * 26 + (r() - 0.5) * 30, 30 + 22 * r() + Math.abs(vy) * 0.03, vz * 0.10 + s.z * 26 + (r() - 0.5) * 30); l.ax.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize(); l.w = 1.5 + 2.5 * r(); l.on = true; l.still = false; this.hurt(i, 0.6 + 0.3 * r(), 0.85, 0); }
  }

  /** ship = interpolated pose of the rocket; heat 0..1 = how hard the air is pushing back. */
  update(f: FrameCtx, pos: THREE.Vector3, quat: THREE.Quaternion, vac: number, heat: number): void {
    const { sim, dt } = f, s = (this.def ??= sim.layout.satellites.find((q) => q.ring) ?? null), world = worldOf(sim), r = sim.rocket, C = this.centre; this.lunar = sim.layout.lunar; this.visible = this.object.visible = false; this.vac = vac; if (!s?.ring) return;
    const t = sim.time - (1 - f.alpha) * SIM_DT, spin = s.spin[2] * t; let body = false, flying = false, rolling = 0;
    if (this.shattered) { if (world !== 'orbit') return; }
    else if (sim.docked && !r.wrecked) { flying = true; this.e.setFromQuaternion(quat); this.e.z = 0; this.base.setFromEuler(this.e); C.set(0, 0, -(ROCKET.LENGTH / 2 + s.ring.port)).applyQuaternion(quat).add(pos); this.quat.copy(this.base).multiply(this.qa.setFromAxisAngle(Z, spin)); }
    else if (sim.docked) {
      for (const b of sim.bodies) if (b.kind === 'ring') { if (b.hidden) return; body = true; if (!this.wrecked) this.crash(r.vel[0], r.vel[1], r.vel[2]); C.fromArray(b.prev).lerp(this.a.fromArray(b.pos), f.alpha); this.quat.set(b.prevQuat[0], b.prevQuat[1], b.prevQuat[2], b.prevQuat[3]).slerp(this.qa.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]), f.alpha); rolling = b.asleep ? 0 : Math.hypot(b.vel[0], b.vel[2]); this.vel.fromArray(b.vel); break; }
      if (!body) return;
    } else { if (world !== 'orbit' || sim.satelliteHit[s.id]) return; satelliteAt(s, t, this.at3); C.fromArray(this.at3); this.base.identity(); this.quat.setFromAxisAngle(Z, spin); const d = f.camera.position.z - C.z; if (d < -160) return; }
    this.visible = this.object.visible = true; const far = this.wrecked && f.camera.position.distanceToSquared(C) > 110 * 110; for (const [k] of KINDS) { const S = this.sets[k]; S.mesh.geometry = far ? S.far : S.near; } // a burnt wreck in the smoke needs no rivets
    if (this.sets.hub.mesh.receiveShadow !== (world !== 'orbit')) for (const [k] of KINDS) this.sets[k].mesh.receiveShadow = world !== 'orbit'; if (this.wrecked) this.age += dt; this.latch = damp(this.latch, sim.docked ? 1 : 0, sim.docked ? 7 : 20, dt);
    this.throttle = damp(this.throttle, flying && r.burning ? 1 : 0, r.burning ? 6 : 9, dt); this.u.uHeat.value = flying ? heat : damp(this.u.uHeat.value, 0, 0.15, dt);

    // parts
    this.m.compose(C, this.quat, this.one);
    for (let i = 0; i < PARTS; i++) {
      const W = this.world[i], l = this.loose[i];
      if (l.on) { this.tumble(l, world, dt); W.compose(l.p, l.q, this.one); } else W.multiplyMatrices(this.m, this.home[i]);
      const S = this.slots[i], k = i * 4; S.mesh.setMatrixAt(S.i, W); S.state.setXYZW(S.i, this.state[k], this.state[k + 1], this.state[k + 2], this.state[k + 3]);
    }
    const L = this.sets.latch, open = 0.95 - 1.75 * (1 - this.latch), frame = this.latch > 0.5 && flying ? this.m2.compose(C, this.base, this.one) : this.m2.copy(this.m); // the port stands still while the ship turns around it
    for (let k = 0; k < 6; k++) { if (this.wrecked) { L.mesh.setMatrixAt(k, GONE); continue; } this.qa.setFromAxisAngle(Z, k * Math.PI / 3 + 0.26); this.qb.set(Math.sin(open / 2), 0, 0, Math.cos(open / 2)); this.a.set(0, 3.42, 9.7).applyQuaternion(this.qa); L.mesh.setMatrixAt(k, this.tmp.compose(this.a, this.qa.multiply(this.qb), this.one).premultiply(frame)); L.state.setXYZW(k, 0, 0, 1, 0.3); }
    for (const [k] of KINDS) { this.sets[k].mesh.instanceMatrix.needsUpdate = true; this.sets[k].state.needsUpdate = true; }
    const S = this.signs; S.mesh.visible = !this.wrecked; if (S.mesh.visible) { for (let i = 0; i < S.list.length; i++) S.mesh.setMatrixAt(i, this.tmp.multiplyMatrices(this.world[S.list[i].part], S.list[i].m)); S.mesh.instanceMatrix.needsUpdate = true; }
    this.lamps(f, pos, quat, flying, s.ring.port); this.fire(f, world, flying, body, rolling, heat);
  }
  private tumble(l: Loose, world: string, dt: number): void {
    if (l.still) return; const g = world === 'city' ? 19.6 : world === 'moon' ? 3.2 : 0; l.v.y -= g * dt; l.p.addScaledVector(l.v, dt); l.q.premultiply(this.qa.setFromAxisAngle(l.ax, l.w * dt));
    const floor = world === 'city' ? 4 : g && l.v.y < 0 ? lunarHeight(this.lunar!, l.p.x, l.p.z) + 4 : -1e9; if (g && l.p.y < floor && l.v.y < 0) { l.p.y = floor; l.v.y *= -0.32; l.v.x *= 0.6; l.v.z *= 0.6; l.w *= 0.5; if (l.v.lengthSq() < 30) l.still = true; }
  }
  /** Work lights at the port, the rocket's own floodlight during docking, and engine light on the hull while burning. */
  private put(o: THREE.Vector4, eye: THREE.Matrix4, soft: number): void { this.a.applyMatrix4(eye); o.set(this.a.x, this.a.y, this.a.z, soft); }
  private lamps(f: FrameCtx, pos: THREE.Vector3, quat: THREE.Quaternion, flying: boolean, port: number): void {
    const [A, B] = this.u.uLamp.value, [ca, cb] = this.u.uLampC.value, eye = f.camera.matrixWorldInverse;
    this.a.set(0, 0, port + 15).applyQuaternion(this.quat).add(this.centre); this.put(A, eye, 160); if (this.wrecked) ca.setRGB(0, 0, 0); else ca.setRGB(1.0, 0.86, 0.68).multiplyScalar(420);
    const T = this.throttle; if (flying) { this.a.set(0, 0, 64).applyQuaternion(this.quat).add(this.centre); this.put(B, eye, 500); cb.setRGB(1.0, 0.72, 0.50).multiplyScalar(1500 * T); }
    else { this.a.set(0, 1.5, -24).applyQuaternion(quat).add(pos); this.put(B, eye, 300); const near = f.phase === 'docking' && !this.wrecked ? 1 : 0; cb.setRGB(0.86, 0.93, 1.0).multiplyScalar(900 * near); }
  }
  /** Everything that glows or burns: guide lights, engines, the wind, and afterwards the fires. */
  private fire(f: FrameCtx, world: string, flying: boolean, body: boolean, rolling: number, heat: number): void {
    const T = this.trails, { a, b, c } = this, time = f.time, far = f.camera.position.distanceTo(this.centre);
    if (!this.wrecked && far < 2600) {
      const big = Math.min(3.4, 0.42 + far / 220), dock = f.sim.docked ? 0.25 : 1; // the row of lamps runs inwards: this way
      for (let k = 0; k < 4; k++) for (let j = 0; j < ARM.n; j++) { const u = j / (ARM.n - 1), an = (k + 0.5) * Math.PI / 2, r = ARM.r0 + (ARM.r1 - ARM.r0) * u, run = Math.pow(Math.max(0, Math.sin(time * 7 - j * 0.95)), 4); a.set(Math.cos(an) * r, Math.sin(an) * r, ARM.z0 + (ARM.z1 - ARM.z0) * u + 0.1).applyQuaternion(this.quat).add(this.centre); T.add(Streak.Glow, a.x, a.y, a.z, 0.85 * big, 0, 0, 1, (1.2 + 11 * run) * dock, 1, 0); }
      for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4; a.set(Math.cos(an) * 3.36, Math.sin(an) * 3.36, 10.05).applyQuaternion(this.quat).add(this.centre); T.glow(a.x, a.y, a.z, 0.7 * big, (k % 2 ? 5 : 3.4) * dock, k % 2); }
    }
    if (!this.wrecked && far < 700 && this.throttle < 0.5) for (let k = 0; k < 4; k++) for (const x of BELLS) { a.set(x, BELL_Y, 2.4).applyMatrix4(this.world[k * 3 + 2]); T.glow(a.x, a.y, a.z, 2.2, 0.55); } // pilot flames
    const thr = this.throttle * (1 + 0.06 * Math.sin(time * 61)); // eight engines
    if (flying && thr > 0.01) for (let k = 0; k < 4; k++) { const W = this.world[k * 3 + 2]; for (const x of BELLS) { a.set(x, BELL_Y, BELL_Z - 0.4).applyMatrix4(W); b.set(0, 0, (this.vac > 0.5 ? 74 : 46) * (0.4 + 0.6 * thr)).applyQuaternion(this.quat); T.add(Streak.Jet, a.x, a.y, a.z, 1.95, b.x, b.y, b.z, 1.15 * thr, this.vac > 0.5 ? 1 : 0.5, k * 0.13 + (x > 0 ? 0.4 : 0)); T.glow(a.x, a.y, a.z, 7, 3.2 * thr, 1); } }
    if (flying && heat > 0.03) { // each module drags its own fire: a burning wheel
      b.fromArray(f.sim.rocket.vel).normalize(); const w = this.def!.spin[2] * 36; for (let i = 0; i < N; i++) { const e = this.world[i].elements; c.set(e[0], e[1], e[2]); a.set(e[12], e[13], e[14]).addScaledVector(b, 3.5); const L = 45 + 115 * heat; T.add(Streak.Comet, a.x, a.y, a.z, 4.2, (-b.x + c.x * w * 0.012) * L, (-b.y + c.y * w * 0.012) * L, (-b.z + c.z * w * 0.012) * L, 0.6 * heat, world === 'city' ? 0.25 * heat : 0, i * 0.17, Math.min(1, heat * 1.6)); }
    }
    if (this.shattered) { const k = Math.exp(-this.age * 0.5); for (let i = 0; i < PARTS; i += 2) { const p = this.loose[i].p; T.glow(p.x, p.y, p.z, 11, 2.2 * k * (0.6 + 0.4 * Math.sin(time * 19 + i * 2.1))); } return; }
    if (!body || world !== 'city') return;
    const cool = Math.exp(-Math.max(0, this.age - 9) * 0.05), v = this.vel;
    for (let i = 0; i < N; i++) {
      const l = this.loose[i], e = this.world[i].elements; a.set(e[12], e[13], e[14]); if (!l.on && this.state[i * 4 + 1] < 0.42) continue; if (a.y < -2) continue; const fl = 0.8 + 0.2 * Math.sin(time * 11 + i * 1.7);
      if (l.on ? !l.still : rolling > 6) { if (l.on) c.copy(l.v); else { c.copy(a).sub(this.centre); const wx = v.x / 41, wz = v.z / 41; c.set(v.x + wx * c.y, -(wx * c.x + wz * c.z), v.z + wz * c.y); } c.multiplyScalar(-0.42); c.y += 5; if (c.lengthSq() < 90) c.y += 9; T.add(Streak.Comet, a.x, a.y, a.z, l.on ? 3.4 : 2.7, c.x, c.y, c.z, 0.7 * fl, 0.75, i * 0.13, cool); }
      else T.add(Streak.Comet, a.x, a.y + 1, a.z, 3, 5, 26 + 5 * fl, 3, 0.6 * fl, 0.8, i * 0.13, cool);
    }
    if (rolling > 8) { const y = Math.max(0.5, this.centre.y - 40.5); for (let k = 0; k < 7; k++) { const h = (Math.sin((Math.floor(time * 24) + k * 7.3) * 91.7) + 1) * 0.5, h2 = (Math.sin((Math.floor(time * 24) + k * 3.1) * 47.3) + 1) * 0.5, L = -0.10 - 0.16 * h; T.add(Streak.Comet, this.centre.x, y, this.centre.z, 0.35, v.x * L + (h2 - 0.5) * 9, 4 + 13 * h, v.z * L + (h - 0.5) * 9, 1.3, 0, k * 0.21); } T.glow(this.centre.x, y + 1, this.centre.z, 13, 3); }
  }
}
