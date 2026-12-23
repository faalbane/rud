/**
 * Shock fronts you can see: a thin shell of condensing haze racing outwards, and where it passes over streets, walls and roofs, the dust it shakes
 * out of them. The city needs no help for this: the scene depth says where every surface is. Drawn as the back faces of a ball, so standing inside works too.
 */
import * as THREE from 'three';
import { AIR_GLSL, LIGHT } from '../light/index.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending } from '../passes.ts';

const MAX = 6;
export interface Front { x: number; y: number; z: number; /** Now. */ radius: number; /** Fully faded here. */ reach: number; speed: number; /** Speed it settles at. */ slow: number; /** 0..1 */ haze: number; dust: number; glow: number; r: number; g: number; b: number; age: number; wait: number }

const VERT = /* glsl */ `
attribute vec4 aA, aB, aC; flat varying vec4 vA, vB, vC; varying vec3 vW;
void main() { vA = aA; vB = aB; vC = aC; vW = aA.xyz + position * aA.w * 1.09; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); if (aA.w <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`;
const FRAG = /* glsl */ `
uniform sampler2D tN; uniform float uFar, uSea;
flat varying vec4 vA, vB, vC; varying vec3 vW; // A = centre, radius; B = haze, dust, thickness, seed; C = own light, age
${AIR_GLSL}${DEPTH_GLSL}
float grain(vec3 p, vec3 w, float s) { w = abs(w); w /= w.x + w.y + w.z; vec2 o = vec2(vB.w * 5.3, vB.w * 2.9); return texture2D(tN, p.zy * s + o).a * w.x + texture2D(tN, p.xz * s + o).b * w.y + texture2D(tN, p.xy * s + o).a * w.z; }
void main() {
  vec3 d = normalize(vW - cameraPosition), oc = cameraPosition - vA.xyz, fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]); float R = vA.w, w = vB.z, far = rudSceneZ() / max(dot(d, fwd), 1e-3), b = dot(oc, d), p2 = dot(oc, oc) - b * b;
  if (p2 >= R * R) discard; float h0 = sqrt(R * R - p2), in2 = (R - w) * (R - w) - p2, h1 = in2 > 0.0 ? sqrt(in2) : 0.0, L = (h0 - h1) * (in2 > 0.0 ? 1.0 : 2.0) / w, a = 0.0; vec3 col = vec3(0.0);
  vec3 sky = rudSky(vec3(0.0, 1.0, 0.0)) * 0.7 + rudSky(normalize(vec3(uSunDir.x, 0.12, uSunDir.z))) * 0.3 + uSunColor * 0.10;
  float side = uFar > 0.5 ? 1.0 : -1.0, t = -b + side * h0, gap = (length(oc) - R) / R, near = gap > 0.0 ? smoothstep(0.0, 0.3, gap) : 0.4 * smoothstep(0.0, 0.35, -gap); // never a wall of fog in your face
  if (t > 0.0 && t < far && vB.x * near > 0.001) { // the shell, near or far half
    vec3 p = cameraPosition + d * t, n = (p - vA.xyz) / R; float g = grain(p - n * vC.w * 9.0, n, 0.011) * 0.6 + grain(p, n, 0.034) * 0.4, k = vB.x * near * (0.05 + 0.10 * min(L - 1.0, 1.8)) * mix(0.1, 1.0, smoothstep(0.38, 0.74, g)) * smoothstep(-2.0, 14.0, p.y) * exp(-max(p.y, 0.0) / (R * 0.10 + 7.0)) * clamp((far - t) / (w * 1.5), 0.0, 1.0);
    k = 1.0 - exp(-k * 0.8); vec3 c = mix(sky, vec3(dot(sky, vec3(0.3, 0.55, 0.15))), 0.5) + uSunColor * (0.08 + 0.16 * max(dot(n, uSunDir), 0.0) + 0.30 * pow(max(dot(d, uSunDir), 0.0), 3.0)) + vC.rgb * (0.35 + 0.65 * g); col = c * k; a = k; }
  if (uFar > 0.5 && vB.y > 0.001) { // the skirt: dust off every surface the front has just crossed
    vec3 p = cameraPosition + d * far; float x = (R - length(p - vA.xyz)) / (4.0 + R * 0.24) - 0.5 * texture2D(tN, p.xz * 0.017 + vB.w).a * smoothstep(20.0, 90.0, R), k = x < 0.0 ? 0.0 : smoothstep(0.0, 0.2, x) * exp(-x * 3.0) * smoothstep(1.05, 0.85, x);
    if (k > 0.004 && far < 9000.0 && p.y > uSea) { vec3 m = cross(dFdx(p), dFdy(p)); m = m * m / (dot(m, m) + 1e-9) + 0.01; float g = grain(p, m, 0.045) * 0.55 + grain(p + vec3(vC.w * 6.0), m, 0.13) * 0.45; k *= smoothstep(15.0, 90.0, far) * vB.y * mix(0.5, 1.0, m.y) * smoothstep(0.25, 0.7, g + 0.28 * exp(-x * 8.0)); k = min(k, 0.92); vec3 c = (vec3(0.42, 0.38, 0.33) * (mix(sky, vec3(dot(sky, vec3(0.3, 0.55, 0.15))), 0.5) + uSunColor * 0.10) + vC.rgb * vec3(0.42, 0.38, 0.33)) * (0.55 + 0.9 * g); col = col * (1.0 - k) + c * k; a = a + k - a * k; } }
  if (a < 0.003) discard; vec3 at = vA.xyz + (vW - vA.xyz) * 0.7; vec3 hz = rudFog(vec3(0.0), at, cameraPosition, 1.0); float T = rudFog(vec3(1.0), at, cameraPosition, 1.0).r - hz.r; gl_FragColor = vec4(col * T + hz * a, a);
}`;

export class Shocks {
  /** Far half and skirt go under the smoke, the near half over it. */
  readonly group = new THREE.Group(); readonly list: Front[] = [];
  private geo: THREE.InstancedBufferGeometry; private at: THREE.InstancedBufferAttribute[]; private readonly tex = { value: null as THREE.Texture | null }; /** Nothing to shake loose below this: open water. */ readonly sea = { value: -2.4 };
  constructor() {
    const ball = new THREE.IcosahedronGeometry(1, 3), g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', ball.attributes.position);
    this.at = ['aA', 'aB', 'aC'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; }); g.instanceCount = 0;
    for (let i = 0; i < 2; i++) {
      const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, name: 'fx shock', side: THREE.BackSide, uniforms: { ...LIGHT, ...DEPTH_UNIFORMS, tN: this.tex, uSea: this.sea, uFar: { value: 1 - i } } }); fxBlending(m); const s = new THREE.Mesh(g, m); s.frustumCulled = false; s.renderOrder = i ? 1 : -2; this.group.add(s);
    }
    this.group.visible = false;
  }
  setNoise(t: THREE.Texture): void { this.tex.value = t; }
  add(f: Omit<Front, 'age' | 'wait' | 'radius' | 'slow'> & { radius?: number; wait?: number; slow?: number }): void {
    if (this.list.length >= MAX) { let k = 0; for (let i = 1; i < MAX; i++) if (this.list[i].radius / this.list[i].reach > this.list[k].radius / this.list[k].reach) k = i; this.list.splice(k, 1); }
    this.list.push({ radius: 3, wait: 0, slow: 230, ...f, age: 0 });
  }
  update(dt: number): void {
    const L = this.list, [A, B, C] = this.at; let n = 0;
    for (let i = L.length - 1; i >= 0; i--) { const f = L[i]; if (f.wait > 0) { f.wait -= dt; continue; } f.age += dt; f.radius += f.speed * dt; f.speed += (f.slow - f.speed) * (1 - Math.exp(-dt * 3)); if (f.radius >= f.reach) L.splice(i, 1); }
    for (const f of L) { if (f.wait > 0) continue; const u = f.radius / f.reach, v = 1 - u, seed = (f.reach * 0.6180339 + f.x * 0.137) % 1; A.setXYZW(n, f.x, f.y, f.z, f.radius); B.setXYZW(n, f.haze * Math.max(0, 1 - f.age * 3.5), f.dust * Math.min(1, v * 1.6), 1.4 + f.radius * 0.036, Math.abs(seed)); const g = f.glow * Math.exp(-f.age * 5); C.setXYZW(n, f.r * g, f.g * g, f.b * g, f.age); n++; }
    this.geo.instanceCount = n; this.group.visible = n > 0; if (n) for (const a of this.at) a.needsUpdate = true;
  }
  clear(): void { this.list.length = 0; this.geo.instanceCount = 0; this.group.visible = false; }
}
