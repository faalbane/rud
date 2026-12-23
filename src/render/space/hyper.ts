/** What the air does about it: condensation at every Mach number, shock lines off the hull, a white-hot bow, and a wall of spray (or street) along the ground. */
import * as THREE from 'three';
import type { Quality, SimEvent } from '../../types.ts';
import { CITY, MACH1, WATER_Y } from '../../config.ts';
import { SKY_GLSL } from '../env.ts';
import { damp, fxMaterial, fxMesh, HASH_GLSL, noiseVolume, smoothstep } from './util.ts';

const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
/** Cones that ride along. aCone = z of the apex, radius there, length, strength; slope from the Mach number. The first is the vapour collar, the rest are shock lines from nose, joint and bells. */
function makeCones() {
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 56, 10, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), g = new THREE.InstancedBufferGeometry(); g.index = cyl.index; g.setAttribute('position', cyl.attributes.position);
  g.setAttribute('aCone', new THREE.InstancedBufferAttribute(new Float32Array([-23.6, 0.1, 74, 1, -9, 2.3, 60, 0.62, 12, 2.4, 52, 0.8, -6, 2.4, 17, -1]), 4)); g.instanceCount = 4;
  const u = { uCollar: { value: 0 }, uLines: { value: 0 }, uHot: { value: 0 }, uSlope: { value: 1 }, uNoise: { value: noiseVolume() }, uFat: { value: 1 } };
  return { u, mesh: fxMesh(g, fxMaterial({ uniforms: u, vertexShader: /* glsl */ `attribute vec4 aCone; uniform float uSlope, uFat, uCollar; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vK; varying float vS; varying float vZ;
void main() { float k = position.z, vap = step(aCone.w, 0.0), l = aCone.z * mix(1.0, uFat, vap), r = mix(aCone.y + k * l * uSlope, aCone.y + (3.0 + 13.0 * k) * smoothstep(0.0, 0.5, k) * uFat, vap); vec3 p = vec3(position.xy * r, aCone.x + k * l), n = normalize(vec3(position.xy, mix(-uSlope, -0.6, vap)));
  vP = vec3(position.xy, k * l); vK = k; vS = aCone.w; vN = normalMatrix * n; vec4 v = modelViewMatrix * vec4(p, 1.0); vV = v.xyz; vZ = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform float uCollar, uLines, uHot, uTime; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vK; varying float vS; varying float vZ;
void main() { float nv = abs(dot(normalize(vN), normalize(vV))), f = 1.0 - nv, n = texture(uNoise, vec3(vP.xy * 0.42, vP.z * 0.020 - uTime * 2.3)).r, near = smoothstep(4.0, 40.0, vZ); 
  if (vS < 0.0) { float m = texture(uNoise, vec3(vP.xy * 0.8 + 0.3, vK * 0.9 - uTime * 3.7)).g, d = smoothstep(0.0, 0.16, vK) * pow(1.0 - vK, 1.4) * smoothstep(0.20, 0.72, n * 0.6 + m * 0.5) * (0.30 + 0.70 * f) * uCollar * 0.62 * near * rudSoft(vZ, 3.0); gl_FragColor = vec4(vec3(1.0, 0.80, 0.70) * d * (0.55 + 0.7 * f), d); return; }
  float line = pow(f, 7.0) * exp(-vK * 2.6) * (0.35 + 1.3 * n) * smoothstep(0.0, 0.03, vK) * vS * near; vec3 cool = vec3(0.50, 0.60, 0.85) * 0.75, hot = mix(vec3(1.0, 0.42, 0.14), vec3(1.0, 0.88, 0.74), exp(-vK * 5.0) * uHot) * (2.0 + 9.0 * exp(-vK * 9.0));
  gl_FragColor = vec4(mix(cool, hot, uHot) * line * uLines, line * uLines * 0.25 * (1.0 - uHot)); }` }), 39) };
}

/** Discs of condensation left hanging where a Mach number was passed: the camera goes through the middle. */
function makeHoops() {
  const g = new THREE.InstancedBufferGeometry(), a = new THREE.InstancedBufferAttribute(new Float32Array(4 * 4), 4), d = new THREE.InstancedBufferAttribute(new Float32Array(4 * 4), 4), ring = new THREE.RingGeometry(0, 1, 72, 1); g.index = ring.index; g.setAttribute('position', ring.attributes.position); g.setAttribute('aAt', a); g.setAttribute('aDir', d); g.instanceCount = 4;
  const mesh = fxMesh(g, fxMaterial({ uniforms: { uNoise: { value: noiseVolume() } }, vertexShader: /* glsl */ `attribute vec4 aAt, aDir; uniform float uTime; varying vec2 vQ; varying float vT; varying float vZ; varying float vK;
void main() { float t = uTime - aAt.w; if (aDir.w <= 0.0 || t < 0.0 || t > 1.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } vec3 x = normalize(cross(aDir.xyz, vec3(0.0, 1.0, 0.0) + 1e-3)), y = cross(x, aDir.xyz); float R = (16.0 + 150.0 * (1.0 - exp(-t * 2.3))) * (0.8 + 0.2 * aDir.w); vQ = position.xy; vT = t; vK = aDir.w;
  vec3 p = aAt.xyz + (x * position.x + y * position.y) * R + aDir.xyz * (150.0 * t - R * 0.35 * dot(position.xy, position.xy)); vec4 v = viewMatrix * vec4(p, 1.0); vZ = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; varying vec2 vQ; varying float vT; varying float vZ; varying float vK; const float uSide = 1.0;
void main() { float r = length(vQ); vec2 q = vQ / max(r, 1e-3); float n = texture(uNoise, vec3(q * 0.9, r * 0.6 + vK * 0.3 - vT * 0.4)).r, m = texture(uNoise, vec3(q * 1.5, r * 1.6 - vT)).g, e = r + (n - 0.5) * 0.30, band = smoothstep(0.42, 0.80, e) * smoothstep(1.0, 0.86, e) * smoothstep(1.0, 0.95, r);
  float a = band * (0.25 + 1.1 * n * m + 0.3 * n) * exp(-vT * 3.1) * smoothstep(3.0, 30.0, vZ) * rudSoft(vZ, 10.0) * min(vK * 0.4, 1.0); gl_FragColor = vec4(mix(vec3(0.62, 0.52, 0.62), vec3(1.5, 0.95, 0.62), smoothstep(0.8, -0.9, vQ.x * uSide)) * a, a); }` }), 37);
  let i = 0; return { mesh, until: -1, add(x: number, y: number, z: number, dx: number, dy: number, dz: number, n: number, time: number) { a.setXYZW(i, x, y, z, time); d.setXYZW(i, dx, dy, dz, n); i = (i + 1) % 4; a.needsUpdate = d.needsUpdate = true; this.until = time + 1.6; }, clear() { (d.array as Float32Array).fill(0); d.needsUpdate = true; this.until = -1; } };
}

/** The pressure wave over the harbour. Puffs are nailed to the ground track, so they stand still while we leave. */
function makeWake(rows: number) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(QUAD), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aId', new THREE.InstancedBufferAttribute(new Float32Array(rows * 4).map((_, i) => i), 1)); g.instanceCount = rows * 4;
  const u = { uAt: { value: new THREE.Vector4() }, uDir: { value: new THREE.Vector4(0, -1, 300, 0) }, uRun: { value: 0 }, uShore: { value: CITY.SHORE_Z }, uNoise: { value: noiseVolume() } };
  return { u, mesh: fxMesh(g, fxMaterial({ uniforms: u, vertexShader: /* glsl */ `${HASH_GLSL} attribute float aId; uniform vec4 uAt, uDir; uniform float uRun, uShore; varying vec2 vQ; varying vec4 vI; varying vec3 vW; varying float vZ;
void main() { float row = floor(aId / 4.0), lane = mod(aId, 4.0), gap = 5.5, back = row * gap + mod(uRun, gap), id = floor(uRun / gap) - row; vec3 r = h31(mod(id, 971.0) * 4.0 + lane + 3.0), r2 = h31(mod(id, 971.0) * 9.0 + lane * 3.0 + 50.0); vec2 dir = uDir.xy, side = vec2(-dir.y, dir.x);
  float t = back / uDir.z, s = lane < 2.0 ? -1.0 : 1.0, wall = mod(lane, 2.0), out_ = (5.0 + 310.0 * t / (1.0 + 1.1 * t)) * (wall > 0.5 ? 1.0 : 0.30 + 0.5 * r.x), sz = (2.4 + 34.0 * t / (0.35 + t)) * (0.7 + 0.7 * r.y); vec2 xz = uAt.xz - dir * (back - 55.0) + side * s * out_ + (r2.xy - 0.5) * 3.0; float wet = step(uShore, xz.y);
  float h = uAt.y + sz * 0.45 + (wall > 0.5 ? 46.0 : 24.0) * t * (1.0 - 0.45 * t) * (0.5 + r.z); vec3 c = vec3(xz.x, h, xz.y); vec4 v = viewMatrix * vec4(c, 1.0); float a = r2.z * 6.28 + t * (r.x - 0.5) * 2.0; v.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * sz; vZ = -v.z; vQ = position.xy; vW = c;
  vI = vec4(uDir.w * smoothstep(0.0, 0.03, t) * exp(-t * 2.4) * (wall > 0.5 ? 1.0 : 0.6) * smoothstep(5.0, 34.0, vZ) * (1.0 - 0.45 * (1.0 - wet)), r.x * 3.0, wet, wall); gl_Position = vI.x < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v; }`,
    fragmentShader: /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; ${SKY_GLSL}  uniform float uFogDensity; varying vec2 vQ; varying vec4 vI; varying vec3 vW; varying float vZ;
void main() { float r = length(vQ); if (r > 1.0) discard; float n = texture(uNoise, vec3(vQ * 0.36 + vI.y, vI.y * 1.7)).r, m = texture(uNoise, vec3(vQ * 1.1 + vI.y, vI.y)).g; float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 1.2 + (m - 0.5) * 0.5) * vI.x * 0.72 * rudSoft(vZ, 3.0); if (a < 0.004) discard;
  float l = clamp(0.5 + 0.8 * (n - 0.4) + 0.3 * vQ.y, 0.0, 1.0), back = pow(max(dot(normalize(vW - cameraPosition), uSunDir), 0.0), 4.0); vec3 alb = mix(vec3(0.40, 0.33, 0.27), vec3(0.92, 0.95, 1.0), vI.z), c = alb * (uSunColor * (0.05 + 0.20 * l + 0.45 * back * (1.0 - a)) + vec3(0.13, 0.15, 0.22) * (0.6 + 0.6 * l)); gl_FragColor = vec4(rudFog(c, vW, cameraPosition, uFogDensity) * a, a); }` }), 21) };
}

/** Air going past, fast: soft shreds of vapour, hair-thin streaks and hot sparks in a tube around the line of flight. World-fixed; all the motion is ours. */
function makeRush(count: number) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aId', new THREE.InstancedBufferAttribute(new Float32Array(count).map((_, i) => i), 1)); g.instanceCount = count;
  const u = { uRun: { value: 0 }, uAxis: { value: new THREE.Vector3(0, 0, -1) }, uFast: { value: 0 }, uHot: { value: 0 }, uSpeed: { value: 330 }, uNoise: { value: noiseVolume() }, uEye: { value: new THREE.Vector3() }, uDepth: { value: 620 } };
  return { u, mesh: fxMesh(g, fxMaterial({ uniforms: u, vertexShader: /* glsl */ `${HASH_GLSL} attribute float aId; uniform vec3 uAxis, uEye; uniform vec2 uFxSize; uniform float uRun, uFast, uHot, uSpeed, uDepth; varying vec2 vQ; varying vec4 vI; varying float vZ; varying float vL;
void main() { float b = h11(aId * 3.7 + 1.0), s = uRun + b * uDepth, lap = floor(s / uDepth), along = uDepth * 0.92 - mod(s, uDepth); vec3 r = h31(aId * 1.9 + mod(lap, 512.0) * 7.7 + 4.0), r2 = h31(aId * 4.3 + mod(lap, 512.0) * 3.1 + 90.0); float kind = mod(aId, 8.0) < 1.5 ? 0.0 : mod(aId, 8.0) < 6.5 ? 1.0 : 2.0; // wisp, hair, spark
  if (r2.z > (kind < 0.5 ? 0.25 + 0.75 * uFast : 0.20 + 0.25 * uFast) || (kind > 1.5 && r2.x > uHot)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 x = normalize(cross(uAxis, vec3(0.0, 1.0, 0.0))), y = cross(x, uAxis); float a = r.x * 6.2832, rad = kind < 0.5 ? 20.0 + 60.0 * r.y : kind < 1.5 ? 22.0 + 60.0 * r.y * r.y : 9.0 + 28.0 * r.y * r.y; vec3 o = uEye + x * cos(a) * rad + y * sin(a) * rad;
  float len = uSpeed * (kind < 0.5 ? 0.09 + 0.08 * r2.y : kind < 1.5 ? 0.030 + 0.075 * r2.y : 0.018 + 0.02 * r2.y), w = kind < 0.5 ? 1.6 + 3.4 * r.z : kind < 1.5 ? 0.035 + 0.05 * r.z : 0.05; vec4 va = viewMatrix * vec4(o + uAxis * along, 1.0), vb = viewMatrix * vec4(o + uAxis * (along + len), 1.0); float n0 = -1.6; if (va.z > n0 && vb.z > n0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (va.z > n0) va = mix(vb, va, (n0 - vb.z) / (va.z - vb.z)); vec4 v = mix(va, vb, position.y); vec2 side = normalize(vec2(-(vb.y / vb.z - va.y / va.z), vb.x / vb.z - va.x / va.z) + 1e-6); float d = -v.z, wp = max(w, d * (kind < 0.5 ? 2.0 : 1.35) / (projectionMatrix[1][1] * uFxSize.y)); v.xy -= side * position.x * wp;
  vL = len; vQ = position.xy; vZ = d; vI = vec4((kind < 0.5 ? 0.24 : kind < 1.5 ? 0.6 : 4.0) * (0.35 + 0.65 * r2.x) * min(1.0, w / wp * 1.5 + 0.12) * smoothstep(3.0, 20.0, d) * smoothstep(uDepth * 0.9, uDepth * 0.45, along) * uFast, kind, r.z * 7.0, r2.y); gl_Position = projectionMatrix * v; }`,
    fragmentShader: /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform vec3 uSunColor; varying vec2 vQ; varying vec4 vI; varying float vZ; varying float vL;
void main() { float e = 1.0 - vQ.x * vQ.x, l = smoothstep(0.0, 0.2, vQ.y) * smoothstep(1.0, 0.35, vQ.y); if (vI.y < 0.5) { float n = texture(uNoise, vec3(vQ.x * 0.22 + vI.z, vQ.y * vL * 0.012, vI.z)).r, m = texture(uNoise, vec3(vQ.x * 0.7 + vI.z, vQ.y * vL * 0.03, vI.w)).g, a = e * e * l * smoothstep(0.40, 0.85, n * 0.7 + m * 0.4) * vI.x * rudSoft(vZ, 6.0); gl_FragColor = vec4((uSunColor * 0.16 + vec3(0.26, 0.25, 0.32)) * a, a * 0.7); return; }
  vec3 c = vI.y < 1.5 ? mix(vec3(0.80, 0.84, 1.0), vec3(1.0, 0.74, 0.52), vI.w) : mix(vec3(1.0, 0.5, 0.18), vec3(1.0, 0.86, 0.6), vI.w); gl_FragColor = vec4(c * e * l * vI.x * rudSoft(vZ, 2.0), 0.0); }` }), 61) };
}

export class Hyper {
  /** Children of the ship. */
  readonly riding = new THREE.Group();
  readonly world = new THREE.Group();
  /** Heat haze for PostState.waves (same shape as an FX distortion); strength 0 when there is nothing to bend. */
  readonly shimmer = { x: 0, y: 0, z: 0, radius: 7, width: 9, strength: 0 };
  /** 0..1: how hypersonic, how incandescent. */
  fast = 0; hot = 0;
  private cones = makeCones(); private hoops = makeHoops(); private wake: ReturnType<typeof makeWake>; private rush: ReturnType<typeof makeRush>; private pop = 0; private run = 0; private track = 0; private d = new THREE.Vector3(); private was = new THREE.Vector3(1e9, 0, 0);
  constructor(q: Quality) { this.wake = makeWake(q.tier === 'low' ? 22 : 44); this.rush = makeRush(Math.round(300 * q.particles) + 90); this.riding.add(this.cones.mesh); this.world.add(this.hoops.mesh, this.wake.mesh, this.rush.mesh); }
  onEvent(e: SimEvent, time: number, vel: readonly number[]): void { if (e.t !== 'mach') return; this.pop = 1; this.d.set(vel[0], vel[1], vel[2]).normalize(); this.hoops.add(e.pos[0] + this.d.x * 20, e.pos[1] + this.d.y * 20, e.pos[2] + this.d.z * 20, this.d.x, this.d.y, this.d.z, e.n, time); }
  /** on = flying through air. pos is the rocket's; big = 1 with the ring ship on the nose. */
  update(on: boolean, pos: THREE.Vector3, vel: readonly number[], speed: number, eye: THREE.Vector3, vac: number, big: number, dt: number, time: number, t: number): void {
    const M = on ? speed / MACH1 : 0, d = this.d.set(vel[0], vel[1], vel[2]).normalize(), C = this.cones.u; this.fast = damp(this.fast, on ? smoothstep(0.98, 2.7, M) : 0, on ? 8 : 20, dt); this.hot = on ? smoothstep(1.85, 3.0, M) : 0; this.pop *= Math.exp(-3.4 * dt);
    const edge = M ? Math.max(Math.exp(-(((M - 1.02) / 0.075) ** 2)), 0.55 * Math.exp(-(((M - 2) / 0.10) ** 2)), 0.45 * Math.exp(-(((M - 3) / 0.10) ** 2))) * smoothstep(0.5, 1.2, t) : 0;
    C.uCollar.value = Math.min(1.3, edge + this.pop * 1.1) * (on ? 1 : 0) * (1 - 0.6 * Math.max(big, smoothstep(1.4, 2, M))); /* later booms must not hide the target */ C.uFat.value = (1 + 0.5 * this.pop) * (1 + 2.2 * big); C.uLines.value = on ? smoothstep(1.0, 1.35, M) * (0.45 + 0.65 * this.hot) : 0; C.uHot.value = this.hot; C.uSlope.value = Math.min(1.1, 1 / Math.sqrt(Math.max(M * M - 1, 0.6))) * 0.72; this.cones.mesh.visible = C.uCollar.value > 0.015 || C.uLines.value > 0.01;
    this.hoops.mesh.visible = time < this.hoops.until;
    const step = this.was.x > 1e8 ? 0 : this.was.distanceTo(pos), flat = this.was.x > 1e8 ? 0 : Math.hypot(pos.x - this.was.x, pos.z - this.was.z); this.was.copy(pos); if (step < 400) { this.run += step; this.track += flat; }
    const R = this.rush.u, k = on ? Math.max(0.10 * smoothstep(0.4, 1.2, t), 0.16 + 0.84 * smoothstep(1.02, 2.6, M)) : 0; this.rush.mesh.visible = k > 0.01; if (k > 0.01) { R.uRun.value = this.run; R.uAxis.value.copy(d); R.uFast.value = k; R.uHot.value = 0.15 * this.fast + 0.85 * this.hot; R.uSpeed.value = speed; R.uEye.value.copy(eye); }
    const wet = pos.z > CITY.SHORE_Z, h = pos.y - (wet ? WATER_Y : 0), W = this.wake.u, a = on ? smoothstep(230 + 170 * big, 35, h) * smoothstep(0.92, 1.5, M) : 0; this.wake.mesh.visible = a > 0.01; if (a > 0.01) { const l = Math.hypot(d.x, d.z) || 1; W.uAt.value.set(pos.x, wet ? WATER_Y : 0.3, pos.z, 0); W.uDir.value.set(d.x / l, d.z / l, speed * l, a); W.uRun.value = this.track; }
    const S = this.shimmer; S.strength = this.hot * 0.35 * (1 - vac); S.x = pos.x + d.x * 20; S.y = pos.y + d.y * 20; S.z = pos.z + d.z * 20; S.radius = 7 + Math.sin(time * 31) * 1.2;
  }
  reset(): void { this.pop = this.fast = this.hot = this.run = this.track = 0; this.was.set(1e9, 0, 0); this.hoops.clear(); }
}
