/** The player's rocket in every world: hull, soot and heat glow, exhaust, plasma, what the air does about it (hyper.ts), contrail, the three pieces it becomes, and the ring ship it may have on its nose. */
import * as THREE from 'three';
import type { Quality, SimEvent, World } from '../../types.ts';
import { SKY_GLSL } from '../env.ts';
import { makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { Hyper } from './hyper.ts';
import { makeOrbitEnv } from './orbitenv.ts';
import { Plume } from './plume.ts';
import { RingShip } from './ringship.ts';
import { Trails } from './trails.ts';
import { Wreck } from './wreck.ts';
import { coarse } from './coarse.ts';
import { damp, dusk, fxMaterial, fxMesh, HASH_GLSL, noiseVolume, shareModels, smoothstep, worldOf } from './util.ts';

const TAIL = 23;
const fq = new THREE.Quaternion();
interface HullUniforms { uHeat: THREE.IUniform; uSoot: THREE.IUniform; uFlame: THREE.IUniform; uFlameV: THREE.IUniform; uTorn: THREE.IUniform; uEnds?: THREE.IUniform }
/** The shared surface material plus what only a rocket needs. uZ shifts a broken section back to its place on the stack. */
function hullMaterial(u: HullUniforms, shift: number, crumple: boolean): THREE.MeshStandardMaterial {
  const m = makeSurfMaterial({ crumple, feature: 3 }), base = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + 'hull';
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r); Object.assign(s.uniforms, { uEnds: { value: new THREE.Vector2(-1e3, 1e3) } }, u, { uShift: { value: shift } });
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uHeat, uSoot, uFlame, uShift, uTorn; uniform vec2 uEnds; uniform vec3 uFlameV;`)
      .replace('#include <alphamap_fragment>', /* glsl */ `
        float hz = vRObj.z + uShift, ang = atan(vRObj.y, vRObj.x), hn = rudN1(vec3(ang * 5.0, hz * 0.22, 3.0)) * 0.6 + rudN1(vec3(ang * 17.0, hz * 0.55, 9.0)) * 0.4;
        float soot = uSoot * clamp(smoothstep(-6.0, 21.0, hz) * 0.95 + smoothstep(-15.0, -23.0, hz) * 0.5 * uSoot - 0.55 + hn * 0.95, 0.0, 1.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.10, 0.092, 0.088), soot * 0.86); rRough = mix(rRough, 0.82, soot * 0.7);`)
      .replace('#include <lights_fragment_begin>', /* glsl */ `
        { // hot nose, hot tail, light from our own exhaust
          float k = uHeat * (smoothstep(-15.5, -23.0, hz) * 0.95 + smoothstep(-6.0, -22.0, hz) * 0.32) * (0.65 + 0.7 * hn), belly = 0.75 + 0.25 * -inverseTransformDirection(normal, viewMatrix).y; k *= belly;
          totalEmissiveRadiance += vec3(1.0, 0.20, 0.035) * k * k * 5.0 + vec3(1.0, 0.62, 0.25) * pow(k, 5.0) * 16.0;
          vec3 fl = uFlameV + vViewPosition; float fd = dot(fl, fl); vec3 fn = fl / sqrt(fd);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.62, 0.34) * uFlame * (0.25 + max(dot(normal, fn), 0.0)) * 95.0 / (fd + 12.0);
          float bell = smoothstep(${(TAIL - 2.2).toFixed(1)}, ${TAIL.toFixed(1)}, hz); totalEmissiveRadiance += (vec3(1.0, 0.30, 0.06) * bell * bell * 3.2 + vec3(1.0, 0.72, 0.40) * pow(bell, 6.0) * 5.0) * min(uFlame, 1.0) * rMetal;
          if (uTorn > 0.0) { // glowing torn edges, a few hot scabs
            float en = min(vRObj.z - uEnds.x, uEnds.y - vRObj.z), pn = rudN1(vRObj * vec3(1.1, 1.1, 0.8) + uShift) * 0.65 + rudN1(vRObj * 3.4) * 0.35, edge = smoothstep(2.6 * pn + 0.5, 0.0, en), scab = smoothstep(0.70, 0.86, pn) * 0.5;
            float g = uTorn * max(edge * (0.25 + 0.95 * pn), scab); totalEmissiveRadiance += vec3(1.0, 0.20, 0.03) * g * g * 3.4 + vec3(1.0, 0.6, 0.22) * pow(g, 6.0) * 3.0; }
        }
        #include <lights_fragment_begin>`);
  };
  return m;
}

/** Smoke ribbon left on the sky, as overlapping soft puffs that keep growing. Ring buffer, one write per spacing step. */
class Contrail {
  readonly mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute; private next = 0; private last = new THREE.Vector3(1e9, 0, 0);
  constructor(private n: number, private gap: number) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aPuff', this.a); g.instanceCount = n;
    const s = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); s.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aStr', s); this.str = s;
    this.mesh = fxMesh(g, fxMaterial({
      uniforms: { uNoise: { value: noiseVolume() } },
      vertexShader: /* glsl */ `${HASH_GLSL} attribute vec4 aPuff; attribute float aStr; uniform float uTime; varying vec2 vQ; varying vec4 vI; varying vec3 vW; varying float vZ;
void main() { float t = uTime - aPuff.w; vec3 r = h31(float(gl_InstanceID) * 1.7 + 2.0); if (aStr <= 0.0 || t < 0.0 || t > 26.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float s = (3.2 + 11.0 * (1.0 - exp(-t * 0.30))) * (0.8 + 0.5 * r.x); vec3 c = aPuff.xyz + (r - 0.5) * vec3(2.0, 1.2, 2.0) * min(t, 6.0) + vec3(-1.6, 0.35, 0.5) * t;
  vec4 v = viewMatrix * vec4(c, 1.0); float a = r.y * 6.28 + (r.z - 0.5) * t * 0.3; vec2 p = position.xy; v.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * p * s; vZ = -v.z; vQ = p; vW = c;
  vI = vec4(aStr * exp(-t * 0.085) * smoothstep(0.0, 0.25, t) * smoothstep(26.0, 18.0, t) * smoothstep(45.0, 170.0, vZ), r.x, a, t); gl_Position = projectionMatrix * v; }`,
      fragmentShader: /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; ${SKY_GLSL} uniform vec3 uSunDir, uSunColor; uniform float uFogDensity; varying vec2 vQ; varying vec4 vI; varying vec3 vW; varying float vZ;
void main() { float r = length(vQ); if (r > 1.0) discard; float n = texture(uNoise, vec3(vQ * 0.32 + vI.y * 7.0, vI.y + vI.w * 0.03)).r; float d = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.9); float a = d * vI.x * 0.50 * rudSoft(vZ, 8.0); if (a < 0.003) discard;
  float c = cos(vI.z), s = sin(vI.z); vec2 q = vec2(c * vQ.x - s * vQ.y, s * vQ.x + c * vQ.y); vec3 nw = (vec4(q, sqrt(max(0.0, 1.0 - r * r)), 0.0) * viewMatrix).xyz; float l = 0.5 + 0.5 * dot(nw, uSunDir), back = pow(max(dot(normalize(vW - cameraPosition), uSunDir), 0.0), 5.0);
  vec3 col = uSunColor * (0.06 + 0.30 * l * l * (0.6 + 0.8 * n) + 0.55 * back * (1.0 - d * 0.6)) + vec3(0.13, 0.17, 0.30); gl_FragColor = vec4(rudFog(col, vW, cameraPosition, uFogDensity) * a, a); }`,
    }), 20);
  }
  private str: THREE.InstancedBufferAttribute;
  add(x: number, y: number, z: number, strength: number, time: number): void {
    const L = this.last, d = Math.hypot(x - L.x, y - L.y, z - L.z); if (d < this.gap) return; const m = d > 200 ? 1 : Math.floor(d / this.gap), ox = L.x, oy = L.y, oz = L.z; // fast frames lay several puffs so the ribbon never breaks
    for (let j = 1; j <= m; j++) {
      const k = d > 200 ? 1 : (j * this.gap) / d, i = this.next; this.next = (i + 1) % this.n; L.set(ox + (x - ox) * k, oy + (y - oy) * k, oz + (z - oz) * k);
      this.a.setXYZW(i, L.x, L.y, L.z, time); this.str.setX(i, strength); this.a.addUpdateRange(i * 4, 4); this.str.addUpdateRange(i, 1);
    }
    this.a.needsUpdate = this.str.needsUpdate = true; this.mesh.visible = true;
  }
  reset(): void { (this.str.array as Float32Array).fill(0); this.str.clearUpdateRanges(); this.a.clearUpdateRanges(); this.str.needsUpdate = true; this.last.set(1e9, 0, 0); this.next = 0; this.mesh.visible = false; }
}

/** Embers torn off the hull, stateless, streaming back in the rocket's frame. */
function makeEmbers(count: number) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aId', new THREE.InstancedBufferAttribute(new Float32Array(count).map((_, i) => i), 1)); g.instanceCount = count; const amt = { value: 0 };
  return { amt, mesh: fxMesh(g, fxMaterial({ uniforms: { uAmt: amt }, vertexShader: /* glsl */ `${HASH_GLSL} attribute float aId; uniform float uAmt, uTime; uniform vec2 uFxSize; varying vec2 vQ; varying float vI; varying float vH; varying float vZ;
vec3 at(float t, vec3 r, vec3 q) { float a = r.x * 6.2832 + (q.z - 0.5) * t * 3.0, z = -26.0 + 26.0 * r.y * r.y + t * (110.0 + 190.0 * r.z) + 160.0 * t * t, rad = 2.2 + 1.35 * sqrt(max(z + 26.0, 0.0)) * (0.35 + 0.75 * q.x) ; return vec3(cos(a) * rad, sin(a) * rad, z); }
void main() { float life = 0.32 + 0.5 * h11(aId * 7.7), ph = uTime / life + h11(aId * 3.3), n = floor(ph), t = fract(ph) * life; vec3 r = h31(aId * 1.9 + n * 13.7), q = h31(aId * 5.1 + n * 7.3 + 40.0);
  if (h11(aId * 2.2 + n) > uAmt) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 a = modelViewMatrix * vec4(at(t, r, q), 1.0), b = modelViewMatrix * vec4(at(t + 0.011, r, q), 1.0); if (a.z > -2.0 || b.z > -2.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 dir = normalize(b.xy / b.z - a.xy / a.z + 1e-6); vec4 v = mix(a, b, position.y); float wmin = -v.z * 1.5 / (projectionMatrix[1][1] * uFxSize.y), w = max(0.04 + 0.05 * q.y * q.y, wmin); v.xy += vec2(-dir.y, dir.x) * position.x * w;
  vQ = position.xy; vH = t / life; vZ = -v.z; vI = (1.0 - vH) * (0.4 + q.y * 1.6) * smoothstep(14.0, 60.0, -v.z) * uAmt; gl_Position = projectionMatrix * v; }`,
    fragmentShader: /* glsl */ `varying vec2 vQ; varying float vI; varying float vH; varying float vZ; void main() { float e = 1.0 - vQ.x * vQ.x; gl_FragColor = vec4(mix(vec3(1.0, 0.82, 0.5), vec3(1.0, 0.26, 0.05), vH) * e * (1.0 - vQ.y) * vI * 15.0 * rudSoft(vZ, 1.0), 0.0); }` }), 43) };
}

export interface RocketModule extends RenderModule {
  /** Heat haze around the bow above Mach 2, for one slot of PostState.waves. */
  readonly shimmer: Hyper['shimmer'];
  readonly ring: RingShip;
}

export function createRocket(models: ModelLibrary, quality: Quality): RocketModule {
  shareModels(models);
  const object = new THREE.Group(), ship = new THREE.Group(), model = models.rocket(), low = quality.tier === 'low'; object.name = 'rocket'; object.add(ship);
  const u: HullUniforms = { uHeat: { value: 0 }, uSoot: { value: 0.45 }, uFlame: { value: 0 }, uFlameV: { value: new THREE.Vector3() }, uTorn: { value: 0 } };
  const mat = hullMaterial(u, 0, false), body = new THREE.Mesh(model.body, mat); body.castShadow = body.receiveShadow = true; body.frustumCulled = false; ship.add(body);
  const plume = new Plume(quality), embers = makeEmbers(Math.round(260 * quality.particles) + 60), hyper = new Hyper(quality), trail = new Contrail(low ? 160 : 300, low ? 16 : 10);
  const streaks = new Trails(low ? 140 : 180), ring = new RingShip(models, quality, streaks), wreck = new Wreck(models, quality, streaks);
  ship.add(plume.flame, plume.plasma, embers.mesh, hyper.riding); object.add(trail.mesh, hyper.world, streaks.mesh, ring.object, wreck.object);
  const du: HullUniforms = { uHeat: { value: 0.35 }, uSoot: { value: 1 }, uFlame: { value: 0 }, uFlameV: u.uFlameV, uTorn: { value: 1 } };
  const parts = model.sections.map((g, i) => { g.computeBoundingBox(); const b = g.boundingBox!, ends = { value: new THREE.Vector2(i === 0 ? -1e3 : b.min.z, i === 2 ? 1e3 : b.max.z) }, m = new THREE.Mesh(g, hullMaterial({ ...du, uEnds: ends }, model.sectionOffsets[i], true)); m.castShadow = !low; m.receiveShadow = true; m.frustumCulled = false; m.visible = false; (m.material as THREE.MeshStandardMaterial).userData.uState.set(0.4 + 0.12 * i, 0.5, 0, 0.21 + i * 0.27); object.add(m); return m; });
  // [closest distance at which it will do, geometry]: a broken section is 15 000 triangles, four times over with its shadows, and from across the street nobody can count the rivets.
  const lods = model.sections.map((g): [number, THREE.BufferGeometry][] => (low ? [[0, coarse(g, 0.25)], [32, coarse(g, 0.5)]] : [[0, g], [95, coarse(g, 0.18)], [210, coarse(g, 0.4)]]));
  const all = [body, ...parts].map((m) => m.material as THREE.MeshStandardMaterial).concat(ring.mats, wreck.mats);
  let orbitEnv: THREE.Texture | null = null, lit: World | null = null, soot = 0.45, heat = 0; const pa = new THREE.Vector3(), qa = new THREE.Quaternion(), tail = new THREE.Vector3(), fl = new THREE.Vector3();
  const box = plume.f.uZ0; box.value = (model.body.boundingBox ?? (model.body.computeBoundingBox(), model.body.boundingBox!)).max.z - 0.15;

  return {
    object, shimmer: hyper.shimmer, ring,
    update(f: FrameCtx) {
      const { sim, alpha, dt } = f, r = sim.rocket, world = worldOf(sim), space = world !== 'city', flying = !r.wrecked;
      if (!orbitEnv) orbitEnv = makeOrbitEnv(f.renderer);
      if (world !== lit) { lit = world; if (world !== 'moon') for (const m of all) { m.envMap = space ? orbitEnv : dusk.map ?? orbitEnv; m.envMapIntensity = space ? 1.2 : 1; } } // on the Moon the game sets its own
      ship.visible = flying || !sim.bodies.some((b) => b.kind === 'rocket');
      pa.fromArray(r.prev).lerp(tail.fromArray(r.pos), alpha); qa.set(r.prevQuat[0], r.prevQuat[1], r.prevQuat[2], r.prevQuat[3]).slerp(fq.set(r.quat[0], r.quat[1], r.quat[2], r.quat[3]), alpha); ship.position.copy(pa); ship.quaternion.copy(qa);
      const alt = Number.isFinite(r.altKm) ? r.altKm : 408, vac = world === 'moon' ? 1 : space ? smoothstep(18, 95, alt) : 0, big = sim.docked && flying ? 1 : 0, air = f.phase === 'approach' && flying;
      hyper.update(air, pa, r.vel, r.speed, f.camera.position, vac, big, dt, f.time, sim.phaseTime);
      const wind = f.phase === 'entry' ? r.heat : air ? Math.max(r.heat * (1 - smoothstep(0.1, 1.1, sim.phaseTime)), 0.62 * hyper.hot) : f.phase === 'orbit' ? r.heat * 0.6 : 0, plasma = wind * (1 - 0.6 * big); plume.p.uWhite.value = air ? hyper.hot * 0.8 : 0;
      heat = Math.max(space ? r.heat * 0.9 : Math.max(r.heat, 0.75 * hyper.hot), damp(heat, 0, 0.35, dt)); if (f.phase === 'orbit') heat = r.heat; soot = f.phase === 'orbit' ? 0.45 : Math.max(soot, 0.45 + 0.5 * Math.min(1, r.heat * 1.2)); u.uHeat.value = flying ? heat : 0; u.uSoot.value = soot;
      plume.update(r.burning && flying, vac, flying ? plasma : 0, dt, f.time, hyper.fast); embers.amt.value = flying ? smoothstep(0.08, 0.7, plasma) * 0.9 * (1 - 0.5 * big) : 0; embers.mesh.visible = embers.amt.value > 0.01;
      // slip: the wake lags behind lateral motion
      fl.fromArray(r.vel).applyQuaternion(fq.copy(qa).invert()); const sp = Math.max(1, Math.abs(fl.z)); plume.p.uSlip.value.set(THREE.MathUtils.clamp(fl.x / sp, -0.4, 0.4), THREE.MathUtils.clamp(fl.y / sp, -0.4, 0.4)).multiplyScalar(6);
      const thr = plume.throttle; u.uFlame.value = thr * (vac > 0.5 ? 0.7 : 1); fl.set(0, 0, TAIL + 7).applyQuaternion(qa).add(pa).applyMatrix4(f.camera.matrixWorldInverse); u.uFlameV.value.copy(fl);
      if (air) { tail.set(0, 0, TAIL + 4 + thr * 16).applyQuaternion(qa).add(pa); trail.add(tail.x, tail.y, tail.z, r.burning ? 1 : 0.42, f.time); }
      streaks.begin(); ring.update(f, pa, qa, vac, wind); wreck.update(f, pa); streaks.end();
      for (const p of parts) p.visible = false;
      if (!flying) for (const b of sim.bodies) if (b.kind === 'rocket' && !b.hidden) { const m = parts[b.ref]; if (!m) continue; m.visible = true; m.position.fromArray(b.prev).lerp(tail.fromArray(b.pos), alpha); const far = m.position.distanceTo(f.camera.position) * Math.tan((f.camera.fov * Math.PI) / 360) * 1.6; for (const [from, g] of lods[b.ref]) if (far >= from) m.geometry = g; m.quaternion.set(b.prevQuat[0], b.prevQuat[1], b.prevQuat[2], b.prevQuat[3]).slerp(fq.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]), alpha); }
      if (!flying) { du.uTorn.value = damp(du.uTorn.value, 0.35, 0.10, dt); du.uHeat.value = damp(du.uHeat.value, 0, 0.12, dt); }
    },
    onEvents(events: readonly SimEvent[], f: FrameCtx) { for (const e of events) { hyper.onEvent(e, f.time, f.sim.rocket.vel); ring.onEvent(e, f); wreck.onEvent(e, f); } },
    reset() { trail.reset(); plume.reset(); hyper.reset(); ring.reset(); wreck.reset(); lit = null; soot = 0.45; heat = 0; du.uTorn.value = 1; du.uHeat.value = 0.35; for (const p of parts) p.visible = false; },
  };
}
