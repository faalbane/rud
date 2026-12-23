/** Everything around the rocket between orbit and the cloud deck: the planet, stars, satellites and their break-up, rushing dust and debris. */
import * as THREE from 'three';
import type { CityLayout, Quality, SimEvent } from '../../types.ts';
import { SATELLITES } from '../../sim/catalog.ts';
import { ENTRY } from '../../config.ts';
import { ENV_UNIFORMS } from '../env.ts';
import type { ModelLibrary } from '../models/index.ts';
import { makeSurfMaterial } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { EARTH_R } from './atmosphere.ts';
import { makeFlare } from './flare.ts';
import { makeMotes } from './motes.ts';
import { EARTH_BOUNCE, makeOrbitEnv } from './orbitenv.ts';
import { Planet } from './planet.ts';
import { Breakup } from './breakup.ts';
import { type BurstStyle, Shards } from './shards.ts';
import { makeMoonDisc } from './moondisc.ts';
import { makeStars } from './stars.ts';
import { HASH_GLSL, lcg, satelliteAt, smoothstep, worldOf } from './util.ts';

/** Bolts, paint flakes and lens caps: small lit solids in a longer wrap box, visible coming. */
function makeDebris(count: number) {
  const g = new THREE.InstancedBufferGeometry(), b = new THREE.BoxGeometry(1, 0.55, 0.12); g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('normal', b.attributes.normal);
  g.setAttribute('aId', new THREE.InstancedBufferAttribute(new Float32Array(count).map((_, i) => i), 1)); g.instanceCount = count;
  const uniforms = { ...ENV_UNIFORMS, uCamP: { value: new THREE.Vector3() }, uBounce: { value: EARTH_BOUNCE } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms, toneMapped: false, vertexShader: /* glsl */ `${HASH_GLSL} attribute float aId; uniform vec3 uCamP; uniform float uTime; varying vec3 vN; varying vec3 vW; varying float vK; const vec3 BOX = vec3(520.0, 380.0, 2600.0);
void main() { vec3 r = h31(aId * 2.71 + 1.0), r2 = h31(aId * 5.3 + 2.0); vec3 rel = mod(r * BOX - uCamP, BOX) - BOX * vec3(0.5, 0.5, 0.95); float q = length(rel.xy); rel.xy *= max(1.0, 34.0 / max(q, 0.1));
  float s = 0.35 + 2.1 * r2.x * r2.x * r2.x, a = uTime * (1.0 + 5.0 * r2.y) + r.x * 6.28; vec3 ax = normalize(r2 - 0.5 + 1e-3), p = position * s, n = normal; float cs = cos(a), sn = sin(a);
  p = p * cs + cross(ax, p) * sn + ax * dot(ax, p) * (1.0 - cs); n = n * cs + cross(ax, n) * sn + ax * dot(ax, n) * (1.0 - cs); vN = n; vW = uCamP + rel + p; vK = r.y; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec3 uSunDir, uSunColor, uBounce; varying vec3 vN; varying vec3 vW; varying float vK; void main() { vec3 n = normalize(vN), v = normalize(cameraPosition - vW), h = normalize(v + uSunDir); vec3 alb = vK < 0.3 ? vec3(0.75, 0.48, 0.18) : vK < 0.5 ? vec3(0.02, 0.03, 0.10) : vec3(0.6);
  gl_FragColor = vec4(alb * (uSunColor * (max(dot(n, uSunDir), 0.0) * 0.6) + uBounce * (0.7 - 0.5 * n.y)) + uSunColor * pow(max(dot(n, h), 0.0), 60.0) * 2.0, 1.0); }`,
  }));
  mesh.frustumCulled = false; return { mesh, uniforms };
}

/** Loose glitter, foil and scraps thrown out along with the real parts (see Breakup). */
const STYLE: Record<string, Partial<BurstStyle>> = {
  comsat: {}, spy: { mix: [0, 0.4, 0.15] }, telescope: { mix: [0.04, 0.36, 0.15], tint: [0.7, 0.72, 0.75] }, cubesat: { size: 0.8, speed: 26 }, station: { size: 2.6, speed: 60, mix: [0.06, 0.10, 0.3], tint: [0.85, 0.85, 0.82] },
  dish: { mix: [0.08, 0.1, 0.2] }, roadster: { mix: [0, 0, 0.3], tint: [0.62, 0.03, 0.04], size: 1.3 }, toolbag: { mix: [0, 0, 0.3], tint: [0.5, 0.5, 0.55], size: 0.6, speed: 24 },
};
const BASE: BurstStyle = { mix: [0.08, 0.14, 0.18], tint: [0.72, 0.73, 0.76], size: 1.9, speed: 48, gravity: 0, drag: 0.25, life: 5 };

export function createOrbit(layout: CityLayout, models: ModelLibrary, quality: Quality): RenderModule & { init(r: THREE.WebGLRenderer): void; makeEnvMap(r: THREE.WebGLRenderer): THREE.Texture } {
  const object = new THREE.Group(), low = quality.tier === 'low', planet = new Planet(quality), dip = { value: 0.34 }, fade = { value: 1 };
  const stars = makeStars(low ? 2600 : 6500, 901, { uDip: dip, uFade: fade, uSunO: { value: planet.sun }, uTilt: { value: planet.tilt } }), flare = makeFlare({ value: planet.sunWorld }, 90), moon = makeMoonDisc(planet.sunWorld, low ? 1 : 4);
  const motes = makeMotes(Math.round(620 * quality.particles) + 80), debris = makeDebris(low ? 40 : 90), shards = new Shards(Math.round(230 * Math.min(1.2, quality.particles)) + 40, 5, EARTH_BOUNCE);
  object.add(planet.mesh, stars, moon.mesh, flare.mesh, motes.mesh, debris.mesh, shards.mesh); object.name = 'orbit';

  const mat = makeSurfMaterial({ feature: 2 }), sats = layout.satellites.filter((s) => !s.ring), group = new THREE.Group(), spin = sats.map((s) => new THREE.Vector3(...s.spin)); object.add(group);
  /** A pre-opening hotel is not the space station, and prices follow size. */
  const keyOf = (s: (typeof sats)[number]) => (s.type === 'station' && s.r < 20 ? 'hotel' : s.type), size = (s: (typeof sats)[number]) => s.r / (s.type === 'station' && s.r < 20 ? 18 : SATELLITES[s.type].r), at: [number, number, number] = [0, 0, 0];
  const meshes = sats.map((s, i) => {
    const m = new THREE.Mesh(models.satellite(s.type, s.r), mat); m.position.set(s.x, s.y, s.z); m.scale.setScalar(size(s)); m.castShadow = m.receiveShadow = false; m.matrixAutoUpdate = false; m.userData.w = spin[i].length(); spin[i].normalize(); group.add(m); return m;
  });
  const kinds = [...new Set(sats.map(keyOf))], big = (k: string) => k === 'station' || k === 'hotel', small = (k: string) => k === 'toolbag' || k === 'cubesat';
  const parts = new Breakup(kinds.map((key) => { const of = sats.filter((s) => keyOf(s) === key); return { key, geometry: models.satellite(of[0].type, of[0].r), count: of.length }; }), (k) => ({ speed: big(k) ? 62 : small(k) ? 26 : 42, drag: 0.2, life: 6.5, gravity: 0, cell: big(k) ? 5.5 : small(k) ? 1.6 : 3.2, crack: big(k) ? 95 : 120 }), 2); object.add(parts.group);
  const start = sats.map((s, i) => { const r = lcg(s.id * 77 + 5); return new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 1.2 - 0.6, r() * 6.28 * (i % 2), r() * 0.8 - 0.4)); }), q = new THREE.Quaternion();
  let env: THREE.Texture | null = null;
  const init = (r: THREE.WebGLRenderer) => { if (env) return; env = makeOrbitEnv(r); for (const m of [mat, parts.mat]) { m.envMap = env; m.envMapIntensity = 1.15; m.needsUpdate = true; } };

  return {
    object, init, makeEnvMap: (r) => { init(r); return env!; },
    update(f: FrameCtx) {
      const on = worldOf(f.sim) === 'orbit'; init(f.renderer);
      object.visible = on; if (!on) return;
      const { sim, camera } = f, alt = Number.isFinite(sim.rocket.altKm) ? sim.rocket.altKm : 408, entry = f.phase === 'entry' ? (sim.phaseTime / ENTRY.DURATION) * 3.4 : 0; /* choreographed over 3.4 beats, however long those last */
      planet.update(f.renderer, alt, f.time); dip.value = Math.acos(EARTH_R / (EARTH_R + Math.max(alt, 1.5))); flare.dip.value = 1.6; fade.value = smoothstep(40, 105, alt); flare.gain.value = 1 - 0.7 * smoothstep(0, 1.6, entry);
      moon.update(camera, sim.tli ?? 0, fade.value * (1 - smoothstep(0.3, 1.6, entry)), f.dt); const tli = sim.tli ?? 0;
      const p = camera.position; motes.uniforms.uCamP.value.copy(p); motes.uniforms.uVel.value.fromArray(sim.rocket.vel); motes.uniforms.uAmt.value = (f.phase === 'docking' ? 0.12 : 0.5 + 0.45 * (sim.rocket.burning ? 1 : 0)) + entry * 0.25 + tli * 0.8; motes.uniforms.uWarm.value = smoothstep(0, 1.2, entry);
      parts.update(f.time); parts.group.position.z = entry * entry * 900; // the first air sweeps the pieces away behind the rocket
      debris.uniforms.uCamP.value.copy(p); debris.mesh.visible = entry < 0.8;
      for (let i = 0; i < meshes.length; i++) {
        const m = meshes[i]; if (sats[i].vel) { satelliteAt(sats[i], sim.time, at); m.position.fromArray(at); } const d = p.z - m.position.z; m.visible = !sim.satelliteHit[sats[i].id] && d > -80 && d < 5200; if (!m.visible) continue;
        m.quaternion.setFromAxisAngle(spin[i], f.time * m.userData.w).multiply(start[i]); m.updateMatrix(); m.matrixWorldNeedsUpdate = true;
      }
    },
    onEvents(events: readonly SimEvent[], f: FrameCtx) {
      for (const e of events) if (e.t === 'satellite') {
        const i = sats.findIndex((x) => x.id === e.id); if (i < 0) continue; const s = sats[i], st = { ...BASE, ...STYLE[s.type] }, R = f.sim.rocket.pos, v = f.sim.rocket.vel; // debris is swept along so the player sees it
        shards.burst(e.pos[0], e.pos[1], e.pos[2], v[0] * 0.82, v[1] * 0.82, v[2] * 0.97, f.time, s.r, st);
        const m = meshes[i]; if (s.vel) { satelliteAt(s, f.sim.time, at); m.position.fromArray(at); } m.quaternion.setFromAxisAngle(spin[i], f.time * m.userData.w).multiply(start[i]); m.updateMatrix(); parts.burst(keyOf(s), m.matrix, v[0] * 0.82, v[1] * 0.82, v[2] * 0.94, f.time, R);
      }
    },
    reset() { shards.reset(); parts.reset(); moon.reset(); planet.atmosphere.invalidate(); },
  };
}
