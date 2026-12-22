/** Cosmetic break-up: pooled bursts of spinning panels, foil and glitter. Motion lives entirely in the vertex shader. */
import * as THREE from 'three';
import { ENV_UNIFORMS } from '../env.ts';
import { HASH_GLSL, lcg } from './util.ts';

export interface BurstStyle { /** share of [solar panel, foil, hull plate]; the rest is glitter */ mix: [number, number, number]; tint: [number, number, number]; size: number; speed: number; gravity: number; drag: number; life: number }

const VERT = /* glsl */ `${HASH_GLSL}
attribute vec4 aSeed; attribute vec4 aFrom; attribute vec4 aVel; attribute vec4 aLook; attribute vec3 aTint;
uniform float uTime; varying vec3 vN; varying vec3 vW; varying vec2 vQ; varying vec4 vLook; varying vec3 vTint;
void main() {
  float t = uTime - aFrom.w, life = aLook.w; vec3 r = h31(aSeed.x * 91.7 + 3.0), r2 = h31(aSeed.x * 37.1 + 11.0);
  if (t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 dir = normalize(r - 0.5 + 1e-3); float sp = aSeed.y * (0.25 + r2.x), drag = aVel.w, mv = drag > 0.0 ? (1.0 - exp(-drag * t)) / max(drag, 1e-4) : t;
  vec3 c = aFrom.xyz + aVel.xyz * mv + dir * (sp * mv + aSeed.w) - vec3(0.0, aSeed.z * t * t * 0.5, 0.0);
  vec3 ax = normalize(r2 - 0.5 + 1e-3); float w = (2.0 + 9.0 * r.x) * (aLook.x > 2.5 ? 2.5 : 1.0), an = t * w + r.y * 6.28, cs = cos(an), sn = sin(an);
  float grow = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(life * 0.75, life, t)); vec3 p = position * vec3(aLook.y, aLook.z, min(aLook.y, aLook.z)) * grow;
  p.z += (aLook.x > 0.5 && aLook.x < 1.5) ? sin(position.x * 5.0 + r.x * 9.0) * cos(position.y * 4.0) * 0.18 * aLook.y * grow : 0.0; // foil crinkles
  vec3 n = vec3(0.0, 0.0, 1.0); if (aLook.x > 0.5 && aLook.x < 1.5) n = normalize(vec3(cos(position.x * 5.0 + r.x * 9.0) * -0.8, sin(position.y * 4.0) * 0.7, 1.0));
  #define ROT(v) (v * cs + cross(ax, v) * sn + ax * dot(ax, v) * (1.0 - cs))
  c += ROT(p); vN = ROT(n); vW = c; vQ = position.xy; vLook = aLook; vTint = aTint; gl_Position = projectionMatrix * viewMatrix * vec4(c, 1.0);
}`;
const FRAG = /* glsl */ `${HASH_GLSL} uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uBounce; varying vec3 vN; varying vec3 vW; varying vec2 vQ; varying vec4 vLook; varying vec3 vTint;
void main() {
  if (vLook.x > 0.5 && vLook.x < 2.5) { float an = atan(vQ.y, vQ.x) * 2.2282 + 7.0, i = floor(an), o = vTint.g * 917.0; if (length(vQ) > mix(h11(mod(i, 14.0) + o), h11(mod(i + 1.0, 14.0) + o), fract(an)) * 0.30 + 0.20) discard; } // torn, not cut
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN); if (dot(n, v) < 0.0) n = -n; vec3 alb = vTint; float gloss = 40.0, metal = 0.3;
  if (vLook.x < 0.5) { vec2 g = abs(fract(vQ * vec2(4.0, 3.0)) - 0.5); float l = smoothstep(0.42, 0.47, max(g.x, g.y)); alb = mix(vec3(0.012, 0.024, 0.085), vec3(0.55, 0.52, 0.45), l); gloss = 160.0; metal = 0.6; }
  else if (vLook.x < 1.5) { alb = mix(vec3(0.95, 0.62, 0.22), vec3(0.8), step(0.6, vTint.r)); gloss = 70.0; metal = 1.0; }
  else if (vLook.x > 2.5) { alb = vec3(0.9, 0.85, 0.75); gloss = 24.0; metal = 1.0; }
  else if (!gl_FrontFacing) { alb = vec3(0.32, 0.31, 0.30); gloss = 60.0; metal = 0.9; } // bare aluminium inside
  float d = max(dot(n, uSunDir) * 0.85 + 0.15, 0.0); alb *= 0.55 + 0.6 * h11(floor(vQ.x * 6.0) + 31.0 * floor(vQ.y * 5.0) + vTint.g * 57.0); vec3 h = normalize(uSunDir + v); float s = pow(max(dot(n, h), 0.0), gloss) * gloss * 0.05;
  vec3 r = reflect(-v, n); vec3 env = mix(uBounce * 0.45, vec3(0.01, 0.012, 0.02), smoothstep(-0.5, 0.25, r.y)) + uSunColor * pow(max(dot(r, uSunDir), 0.0), 6.0) * 0.10;
  gl_FragColor = vec4(alb * (uSunColor * d * 0.42 + uBounce * (0.35 - 0.35 * n.y)) + mix(vec3(0.05), alb, metal) * (uSunColor * s + env), 1.0);
}`;

export class Shards {
  readonly mesh: THREE.InstancedMesh;
  private next = 0; private a: THREE.InstancedBufferAttribute[]; private rnd = lcg(99);
  constructor(private per: number, private pool: number, bounce: THREE.Color) {
    const n = per * pool, g = new THREE.PlaneGeometry(1, 1, 3, 3), mk = (k: number, name: string) => { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, b); return b; };
    this.a = [mk(4, 'aSeed'), mk(4, 'aFrom'), mk(4, 'aVel'), mk(4, 'aLook'), mk(3, 'aTint')];
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ uniforms: { ...ENV_UNIFORMS, uBounce: { value: bounce } }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, toneMapped: false }), n);
    this.mesh.frustumCulled = false; this.reset();
  }
  burst(x: number, y: number, z: number, vx: number, vy: number, vz: number, time: number, r: number, s: BurstStyle): void {
    const [seed, from, vel, look, tint] = this.a, b = this.next * this.per, R = this.rnd; this.next = (this.next + 1) % this.pool;
    for (let i = b; i < b + this.per; i++) {
      const u = (i - b) / this.per, k = u < s.mix[0] ? 0 : u < s.mix[0] + s.mix[1] ? 1 : u < s.mix[0] + s.mix[1] + s.mix[2] ? 2 : 3, z0 = s.size * (k === 3 ? 0.04 + 0.09 * R() : k === 1 ? 0.2 + 0.7 * R() ** 2 : 0.12 + 0.55 * R() ** 2);
      seed.setXYZW(i, (i * 0.618) % 1 * 100 + this.next, s.speed * (k === 3 ? 1.7 : 1) * (0.4 + R()), s.gravity, r * 0.55 * R()); from.setXYZW(i, x, y, z, time);
      const f = 0.75 + 0.35 * R(); vel.setXYZW(i, vx * f, vy * f, vz * f, s.drag); look.setXYZW(i, k, z0, z0 * (k === 0 ? 0.55 : k === 3 ? 1 : 0.4 + R() * 0.8), s.life * (0.6 + 0.4 * R()));
      const w = 0.7 + 0.5 * R(); tint.setXYZ(i, s.tint[0] * w, s.tint[1] * w, s.tint[2] * w);
    }
    for (const q of this.a) { q.clearUpdateRanges(); q.needsUpdate = true; }
    this.mesh.visible = true;
  }
  reset(): void { const f = this.a[1]; for (let i = 0; i < f.count; i++) f.setW(i, 1e9); f.needsUpdate = true; this.mesh.visible = false; }
}
