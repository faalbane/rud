/** Satellites, stations, a telescope with a bill, The Endurable. One material: flown hardware in hard sun, with the blue Earth below as its only lamp; whole or in tumbling pieces. */
import * as THREE from 'three';
import { SHIP, SIM_DT } from '../../config.ts';
import { SATELLITES } from '../../sim/catalog.ts';
import { satelliteAt } from '../../sim/orbital.ts';
import type { BodyState, SatelliteDef, SimEvent, SimView, SpaceLayout, Vec3 } from '../../types.ts';
import { AIR_GLSL, LIGHT } from '../light/index.ts';
import type { FrameCtx } from '../module.ts';
import type { Eye } from './eye.ts';
import { work } from '../../boot/crew.ts';
import { once } from '../../boot/once.ts';
import { models, type Shape } from './kit.ts';

const VERT = /* glsl */ `attribute vec4 color, aSurf, aPiece; uniform vec4 uHit, uFrom, uPart; varying vec3 vO, vNo, vN, vW; varying vec4 vC, vS; varying vec2 vHot; // uPart: pieces from here to there, 1 = they stay where they are, metres per second squared
vec3 h31(float p) { vec3 q = fract(vec3(p) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
void main() {
  vec3 p = position, n = normal; float keep = 1.0, fall = 0.0; vHot = vec2(9.0, 0.0);
  if (uHit.x >= 0.0) { // struck: the damage runs through it from where it was hit, and nothing slows down up here
    float far = distance(aPiece.xyz, uFrom.xyz), s = fract(aPiece.w), edge = far * (0.6 + 0.8 * s), t = max(uHit.x - far * uFrom.w, 0.0) * (1.0 - uPart.z), size = floor(aPiece.w) * 0.1; vec3 r = h31(s * 97.3 + uHit.y), q = h31(s * 41.9 + uHit.y + 7.0), ax = normalize(r - 0.5 + 1e-3);
    float a = t * (0.6 + 6.0 * q.x) / (0.6 + 0.18 * size), c = cos(a), i = sin(a), go = (1.0 - exp(-0.18 * t)) / 0.18; vec3 dir = normalize((aPiece.xyz - uFrom.xyz) * 0.14 + aPiece.xyz * 0.05 + (q - 0.5) * 2.0);
    #define ROT(v) ((v) * c + cross(ax, (v)) * i + ax * dot(ax, (v)) * (1.0 - c))
    n = ROT(n); p = aPiece.xyz + ROT(p - aPiece.xyz) * (1.0 - smoothstep(uHit.w * 0.75, uHit.w, uHit.x)) + dir * uHit.z * (0.12 + r.y * r.y * 1.2) * (0.55 + 1.5 * exp(-far * 0.09)) / (1.0 + 0.1 * size) * go; vHot = mix(vec2(t, 0.22 + 0.9 * exp(-far * 0.10)), vec2(9.0, 0.0), step(t, 0.0)); /* what the damage has not reached yet is whole */
    vHot = mix(vHot, vec2(uHit.x, 1.5 - far * 0.035), uPart.z); /* what stays is burnt where it is torn, and clean at the other side */ keep = step(uPart.x, edge) * step(edge, uPart.y); fall = 0.5 * uPart.w * t * t;
  }
  vO = position; vNo = normal; vC = color; vS = aSurf; vN = mat3(modelMatrix) * n; vec4 w = modelMatrix * vec4(p, 1.0); w.y -= fall; vW = w.xyz; gl_Position = mix(vec4(2.0, 2.0, 2.0, 1.0), projectionMatrix * viewMatrix * w, keep);
}`;
const FRAG = /* glsl */ `${AIR_GLSL}
uniform vec3 uSH[9], uEarth; uniform vec3 uPlace; // sine of the angle down to the horizon, 1 in a town, seconds
uniform sampler2D tBillow; uniform mat4 modelMatrix; varying vec3 vO, vNo, vN, vW; varying vec4 vC, vS; varying vec2 vHot;
vec3 sh(vec3 n) { return max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * (n.x * n.y) + uSH[5] * (n.y * n.z) + uSH[6] * (3.0 * n.z * n.z - 1.0) + uSH[7] * (n.x * n.z) + uSH[8] * (n.x * n.x - n.y * n.y), 0.0); }
/** What a polished thing sees: black, the bright line of the air, the day side with its clouds. */
vec3 around(vec3 r, float rough) {
  float h = r.y + uPlace.x, w = 0.015 + rough * 0.8; vec3 earth = uEarth * mix(0.75 + 1.6 * textureLod(tBillow, r.xz / max(0.35 - r.y, 0.3) * 0.7, 3.0 + rough * 6.0).r, 1.55, rough);
  return mix(mix(vec3(0.003), earth, smoothstep(w, -w, h)) + vec3(0.25, 0.42, 0.75) * exp(-h * h / (0.0006 + rough * 0.2)) * 0.5 / (1.0 + rough * 9.0), mix(uSH[0] * 0.5, rudSky(r), smoothstep(-0.1, 0.1, r.y)), uPlace.y);
}
/** Lines of half width w around the borders of unit squares; they fade before they shimmer. */
float edge(vec2 q, float w) { vec2 f = abs(fract(q) - 0.5), a = fwidth(q) + 1e-4, l = smoothstep(0.5 - w - a, 0.5 - w + a, f); return max(l.x, l.y) * clamp(0.35 / max(a.x, a.y), 0.0, 1.0); }
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW), al = vC.rgb, no = abs(vNo), emit = vec3(0.0); if (dot(n, v) < 0.0) n = -n; float ao = vC.a, rough = vS.y, metal = vS.z, code = vS.w;
  bool yz = no.x > max(no.y, no.z), xz = !yz && no.y > no.z; vec2 q = yz ? vO.yz : xz ? vO.xz : vO.xy; mat3 M = mat3(modelMatrix); vec3 A = normalize(yz ? M[1] : M[0]), B = normalize(xz || yz ? M[2] : M[1]); vec4 grain = texture2D(tBillow, q * 0.043 + no.xy * 0.3, 0.7);
  if (code > 0.1) { emit = code > 0.9 ? al * 14.0 * pow(max(0.0, sin(uPlace.z * 4.0 + (vO.x > 0.0 ? 3.14 : 0.0))), 6.0) : code > 0.6 ? al * 10.0 * vS.y : code > 0.4 ? al * 3.5 : al * vec3(5.0, 4.6, 4.0); al *= 0.4; rough = 0.25; }
  else if (metal < 0.6 && al.b > al.r * 1.5 && al.b > al.g * 1.12) { // solar cells: a dark blue mirror ruled with silver
    float g = edge(q * 1.6, 0.045), bus = edge(q * vec2(0.4, 0.8) + 0.5, 0.018), cell = fract(sin(dot(floor(q * 1.6), vec2(12.9898, 78.233))) * 43758.5); al = mix(al * (0.65 + 0.7 * cell), vec3(0.42, 0.43, 0.45), clamp(g * 0.55 + bus, 0.0, 1.0)); rough = mix(0.16, 0.5, g); metal = 0.35; n = normalize(n + (A * (cell - 0.5) + B * (fract(cell * 7.0) - 0.5)) * 0.05);
  } else if (metal > 0.5 && al.r > al.b * 1.35) { // gold foil, crumpled by hand
    vec2 k = (texture2D(tBillow, q * 0.11).gb - 0.5) * 1.5 + (texture2D(tBillow, q * 0.37 + 0.3).gb - 0.5) * 1.9 + (texture2D(tBillow, q * 1.3 + 0.7).gb - 0.5) * 1.1; n = normalize(n + A * k.x + B * k.y); rough = 0.22; ao = mix(1.0, ao, 0.7);
  } else { // panels: seams, a tone each, streaks of what thrusters breathe out
    float p = fract(sin(dot(floor(q * vec2(0.62, 0.9)), vec2(39.34, 11.13))) * 24634.6); al *= (0.86 + 0.20 * p) * (0.78 + 0.44 * grain.r) * (1.0 - 0.45 * edge(q * vec2(0.62, 0.9), 0.012)); rough = clamp(rough + (p - 0.5) * 0.18, 0.12, 1.0); n = normalize(n + (A * (grain.g - 0.5) + B * (grain.b - 0.5)) * 0.10);
  }
  if (vHot.x < 8.5) { // torn (whole things carry a 9, give or take what interpolation makes of it): burnt edges, a glow that dies in a second
    float off = distance(cameraPosition, vW), s = smoothstep(0.42, 0.60, 0.45 * grain.r + 0.55 * textureLod(tBillow, q * 0.15 + 0.4, clamp(log2(off * 0.025), 0.0, 6.0)).r + 0.20 * min(vHot.y, 1.0)); al = mix(al, vec3(0.018, 0.016, 0.015), s * 0.85); rough = mix(rough, 0.9, s); emit *= 0.15; float k = (0.16 * s + 3.0 * s * (1.0 - s)) * max(vHot.y, 0.0) * exp(-vHot.x * 1.8) * mix(0.05, 1.0, smoothstep(12.0, 100.0, off)); emit += vec3(1.0, 0.24, 0.04) * k * 4.5 + vec3(1.0, 0.6, 0.25) * k * k * 9.0 * exp(-vHot.x * 3.0); // it burns along the edge of what is burnt, like paper; what flies past the lens is dark
  }
  vec3 l = uSunDir, h = normalize(v + l), F0 = mix(vec3(0.04), al, metal), r = reflect(-v, n); float nl = max(dot(n, l), 0.0), nv = clamp(dot(n, v), 0.04, 1.0), nh = max(dot(n, h), 0.0), a = max(rough * rough, 0.012), a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0, fr = pow(1.0 - nv, 5.0) * (1.0 - rough * 0.7), direct = mix(1.0, smoothstep(0.15, 0.7, ao), 0.65);
  vec3 F = F0 + (max(vec3(1.0 - rough), F0) - F0) * fr, spec = (F0 + (1.0 - F0) * pow(1.0 - clamp(dot(h, v), 0.0, 1.0), 5.0)) * min(a2 / (3.14159 * d * d) * 0.25 / max(mix(nl * nv, 0.5 * (nl + nv), a), 0.02), 60.0);
  gl_FragColor = vec4(al * (1.0 - metal) * 0.31831 * (uSunColor * nl * direct + sh(n) * ao) + spec * uSunColor * nl * direct + around(r, rough) * F * ao + emit, 1.0); if (uPlace.y > 0.5) gl_FragColor.rgb = rudFog(gl_FragColor.rgb, vW, cameraPosition, 1.0);
}`;

/** The ring ship after it has been torn off, rolling through a town. */
function torn(sim: SimView): BodyState | null { for (const b of sim.bodies) if (b.kind === 'ring' && !b.hidden) return b; return null; }
/** Metres: beyond this nobody sees more than the glint (glow.ts). */
const FAR = 6_500, POOL = 4;
/** What a kind does when it is hit: metres per second outwards, metres per second at which the damage travels. Where it breaks is in the models (tools/earth/hardware.mjs). */
const STYLE: Record<string, readonly [number, number]> = { station: [62, 95], hotel: [62, 95], ringship: [46, 110], toolbag: [26, 200], cubesat: [28, 200], roadster: [34, 160] }, PLAIN = [44, 130] as const;
/** The Endurable coming down: metres from where it touches to its hub, metres of it that go at once (slow, fast) and with a blast close by, how close that is, how fast what comes off falls (Moon, Earth). */
const BITE = { RIM: 36, SLOW: 20, FAST: 34, MORE: 15, MOST: 80, NEAR: 150, MOON: 8, EARTH: 20 } as const;
interface Thing { def: SatelliteDef; key: string; mesh: THREE.Mesh; axis: THREE.Vector3; spin: number; size: number; start: THREE.Quaternion; ball: Vec3 }
interface Burst { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; born: number; v: THREE.Vector3 }

function geometry(s: Shape): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 4, true)); g.setAttribute('color', new THREE.BufferAttribute(s.col, 4, true)); g.setAttribute('aSurf', new THREE.BufferAttribute(s.surf, 4, true));
  if (s.cut) g.setAttribute('aPiece', new THREE.BufferAttribute(s.cut, 4)); g.setIndex(new THREE.BufferAttribute(s.idx, 1)); const [x, y, z, r] = s.ball; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r); return once(g);
}

export class Hardware {
  readonly object = new THREE.Group(); readonly things: Thing[] = [];
  private whole = new Map<string, THREE.BufferGeometry>(); private mat: THREE.ShaderMaterial; private pool: Burst[] = []; private next = 0; private time = 0;
  private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private v = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1); private near: THREE.BufferGeometry | null = null;
  /** What the ring ship has lost: everything nearer than r to `from`, since when. */ private rest: THREE.ShaderMaterial; private bite = { r: 0, from: new THREE.Vector3(), born: 0, down: false };
  readonly shared = { ...LIGHT, uEarth: { value: new THREE.Vector3(0.3, 0.4, 0.55) }, uPlace: { value: new THREE.Vector3(0.55, 0, 0) }, tBillow: { value: null as THREE.Texture | null } };
  constructor(space: SpaceLayout, billow: THREE.Texture, private fine: boolean) {
    this.shared.tBillow.value = billow; const make = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({ name: 'hardware', uniforms: { ...this.shared, uHit: { value: new THREE.Vector4(-1, 0, 0, 1) }, uFrom: { value: new THREE.Vector4() }, uPart: { value: new THREE.Vector4(-1, 1e9, 0, 0) } }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, toneMapped: false });
    this.mat = make(); this.rest = make(); this.object.name = 'hardware'; const none = new THREE.BufferGeometry(); for (const n of ['position', 'normal']) none.setAttribute(n, new THREE.BufferAttribute(new Float32Array(9), 3)); for (const n of ['color', 'aSurf']) none.setAttribute(n, new THREE.BufferAttribute(new Uint8Array(12), 4, true));
    for (const def of space.satellites) { // until its model is here, a thing is a triangle of size nothing: the driver has the program early
      const key = def.type === 'station' && def.r < 20 ? 'hotel' : def.type, mesh = new THREE.Mesh(none, this.mat), r = Math.sin(def.id * 77.7 + 5) * 43758.5, a = r - Math.floor(r); mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.name = def.label; this.object.add(mesh);
      const w = Math.hypot(...def.spin); this.things.push({ def, key, mesh, axis: new THREE.Vector3(...def.spin).divideScalar(w || 1), spin: w, size: def.ring ? 1 : def.r / (key === 'hotel' ? 18 : SATELLITES[def.type].r), start: new THREE.Quaternion().setFromEuler(new THREE.Euler(a * 1.2 - 0.6, a * 40, a * 7 % 0.8 - 0.4)), ball: [0, 0, 0] });
    }
    for (let i = 0; i < POOL; i++) { const mat = i ? make() : this.mat.clone(); mat.uniforms = { ...this.shared, uHit: { value: new THREE.Vector4(-1, 0, 0, 1) }, uFrom: { value: new THREE.Vector4() }, uPart: { value: new THREE.Vector4(-1, 1e9, 0, 0) } }; const mesh = new THREE.Mesh(none, mat); mesh.visible = false; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; this.object.add(mesh); this.pool.push({ mesh, mat, born: -1, v: new THREE.Vector3() }); }
  }
  /** Fetches the models. A worker unpacks them; where there are none, the page does. */
  load(url: string): Promise<void> {
    const give = (s: Shape): void => { const g = geometry(s); if (s.near) { this.near = g; return; } this.whole.set(s.key, g); for (const t of this.things) if (t.key === s.key) t.mesh.geometry = g; };
    const order = { url: new URL(url, location.href).href, keys: [...new Set(this.things.map((t) => t.key))], fine: this.fine }; return (this.ready = work('kit', order, give).catch((e: unknown) => { console.warn('[space] worker', e); return models(order, give); }));
  }
  ready: Promise<void> | null = null;

  /** Everything where it is right now. daylight = sun on the ground below, 0..1. */
  update(f: FrameCtx, eye: Eye, daylight: number): void {
    const { sim } = f, on = !!sim.globe, moon = sim.world === 'moon' && !((f.voyage ?? -1) >= 0), U = this.shared; U.uPlace.value.set(moon ? 0.02 : Math.sqrt(Math.max(0, 1 - 1 / ((1 + eye.e) * (1 + eye.e)))), sim.world === 'city' ? 1 : 0, f.time); if (moon) U.uEarth.value.set(0.30, 0.29, 0.27); else U.uEarth.value.set(0.36, 0.48, 0.66).multiplyScalar(0.06 + 0.94 * daylight); const T = sim.time - SIM_DT * (1 - f.alpha), c = f.camera.position; this.time = f.time;
    for (const t of this.things) {
      const m = t.mesh, ring = t.def.ring; let show = on && !sim.satelliteHit[t.def.id];
      const loose = ring && !on ? torn(sim) : null, nose = !!ring && sim.docked && !sim.rocket.wrecked; // `docked` stays true for the rest of the run, also when the ring has long gone its own way
      if (show || loose || nose) {
        if (loose) { if (this.bite.r && loose.asleep && sim.world === 'city' && !this.bite.down) { /* fell over */ this.bite.down = true; this.lose(this.bite.r + BITE.MORE, loose, 0, 30, 0, f); } this.q.fromArray(loose.prevQuat).slerp(this.q2.fromArray(loose.quat), f.alpha); this.v.fromArray(loose.prev).lerp(this.one.fromArray(loose.pos), f.alpha); show = true; }
        else if (nose) { const r = sim.rocket; this.q.fromArray(r.prevQuat).slerp(this.q2.fromArray(r.quat), f.alpha); this.v.set(0, 0, -(SHIP.LENGTH / 2 + ring!.port)).applyQuaternion(this.q); this.v.x += r.prev[0] + (r.pos[0] - r.prev[0]) * f.alpha; this.v.y += r.prev[1] + (r.pos[1] - r.prev[1]) * f.alpha; this.v.z += r.prev[2] + (r.pos[2] - r.prev[2]) * f.alpha; show = true; }
        else {
          const g = ring ? (sim.globe as { ring?: { at: Vec3; quat: number[] } | null }).ring : null; if (g) { t.ball[0] = g.at[0]; t.ball[1] = g.at[1]; t.ball[2] = g.at[2]; this.q.fromArray(g.quat); } else { satelliteAt(t.def, T, t.ball); this.q.setFromAxisAngle(t.axis, T * t.spin).multiply(t.start); }
          eye.level(t.ball, this.v); this.q.premultiply(this.q2.copy(eye.turn).invert()); show = this.v.distanceToSquared(c) < FAR * FAR && eye.above(t.ball);
        }
        if (ring) { const hurt = !!loose && this.bite.r > 0; m.material = hurt ? this.rest : this.mat; if (hurt) { m.geometry = this.whole.get('ringship')!; (this.rest.uniforms.uHit.value as THREE.Vector4).x = Math.min(8, Math.max(0, f.time - this.bite.born)); } }
        if (show) { if (ring && this.near && m.material !== this.rest) m.geometry = this.v.distanceToSquared(c) < 700 * 700 ? this.near : this.whole.get('ringship')!; m.matrix.compose(this.v, this.q, this.one.setScalar(t.size)); m.matrixWorldNeedsUpdate = true; }
      }
      m.visible = show;
    }
    for (const b of this.pool) if (b.mesh.visible) { const u = b.mat.uniforms.uHit.value as THREE.Vector4; u.x = f.time - b.born; if (u.x > u.w || u.x < 0) b.mesh.visible = false; else { const e = b.mesh.matrix.elements; e[12] += b.v.x * f.dt; e[13] += b.v.y * f.dt; e[14] += b.v.z * f.dt; b.mesh.matrixWorldNeedsUpdate = true; } }
  }
  /** Struck by the ship: apart it goes, and most of the ship's speed goes with it, so that one gets to watch. */
  hit(e: Extract<SimEvent, { t: 'satellite' }>, f: FrameCtx): void {
    const t = this.things.find((x) => x.def.id === e.id), g = t && this.whole.get(t.key); if (!t || !g || f.sim.docked) return; const b = this.pool[this.next = (this.next + 1) % POOL], s = STYLE[t.key] ?? PLAIN, k = 1 / t.size, M = b.mesh.matrix.copy(t.mesh.matrix), at = f.sim.rocket.pos; M.setPosition(e.pos[0], e.pos[1], e.pos[2]);
    b.mesh.geometry = g; b.born = f.time; b.v.set(e.vel[0], e.vel[1], e.vel[2]).multiplyScalar(0.90); (b.mat.uniforms.uHit.value as THREE.Vector4).set(0, t.def.id * 3.7, s[0] * k, t.key === 'ringship' ? 7 : 5); this.v.set(at[0], at[1], at[2]).applyMatrix4(new THREE.Matrix4().copy(M).invert()); (b.mat.uniforms.uFrom.value as THREE.Vector4).set(this.v.x, this.v.y, this.v.z, 1 / (s[1] * k)); (b.mat.uniforms.uPart.value as THREE.Vector4).set(-1, 1e9, 0, 0); b.mesh.visible = true; b.mesh.matrixWorldNeedsUpdate = true;
  }
  /** The ring ship comes down: the part that touches first flies off, the rest goes on without it. */
  crash(e: Extract<SimEvent, { t: 'impact' }>, f: FrameCtx): void {
    const b = torn(f.sim); if (!b || !this.whole.has('ringship')) return; const B = this.bite, back = this.q.fromArray(b.quat).invert(), sp = Math.hypot(...e.vel); B.from.set(e.pos[0] - b.pos[0], e.pos[1] - b.pos[1], e.pos[2] - b.pos[2]).applyQuaternion(back); B.from.z = 0; if (B.from.length() < BITE.RIM * 0.5) { B.from.set(0, -1, 0).applyQuaternion(back); B.from.z = 0; } // it came down on its hub: then what is lowest
    B.from.setLength(BITE.RIM); B.r = 0; B.down = false; this.lose(BITE.SLOW + (BITE.FAST - BITE.SLOW) * Math.min(1, Math.max(0, (sp - 300) / 900)), b, e.vel[0] * 0.2, 26, e.vel[2] * 0.2, f);
  }
  /** A blast close to it takes more. */
  blast(at: Vec3, f: FrameCtx): void { const b = this.bite.r > 0 && torn(f.sim); if (b && Math.hypot(at[0] - b.pos[0], at[1] - b.pos[1], at[2] - b.pos[2]) < BITE.NEAR) this.lose(this.bite.r + BITE.MORE, b, b.vel[0], 24, b.vel[2], f); }
  private lose(r: number, body: BodyState, vx: number, vy: number, vz: number, f: FrameCtx): void {
    const B = this.bite, to = Math.min(BITE.MOST, r); if (to <= B.r) return; const b = this.pool[this.next = (this.next + 1) % POOL], U = b.mat.uniforms, s = STYLE.ringship, R = this.rest.uniforms, moon = f.sim.world === 'moon';
    b.mesh.matrix.compose(this.v.fromArray(body.pos), this.q.fromArray(body.quat), this.one.setScalar(1)); b.mesh.geometry = this.whole.get('ringship')!; b.born = f.time; b.v.set(vx, vy, vz); (U.uHit.value as THREE.Vector4).set(0, r, s[0], 6); (U.uFrom.value as THREE.Vector4).set(B.from.x, B.from.y, B.from.z, 1 / 400); (U.uPart.value as THREE.Vector4).set(B.r > 0 ? B.r : -1, to, 0, moon ? BITE.MOON : BITE.EARTH); b.mesh.visible = true; b.mesh.matrixWorldNeedsUpdate = true;
    (R.uHit.value as THREE.Vector4).set(0, r, 0, 1e6); /* these do not fade away */ (R.uFrom.value as THREE.Vector4).set(B.from.x, B.from.y, B.from.z, 0); (R.uPart.value as THREE.Vector4).set(to, 1e9, 1, 0); B.r = to; B.born = f.time;
  }
  reset(): void { for (const b of this.pool) b.mesh.visible = false; this.bite.r = 0; this.bite.down = false; }
}
