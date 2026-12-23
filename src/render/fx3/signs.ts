/** What can be picked up at a place: enamel coins, 80 m across in the sky and 10 m in the streets, but never more than a tenth of the picture: the town is the star. They always face whoever looks and nod a little, so that the rim and the sun on it show how solid they are. */
import * as THREE from 'three';
import type { PickupType, PlaceLayout } from '../../types.ts';
import { AIR_GLSL, LIGHT } from '../light/index.ts';

/** Same order as the cells of signs.webp (tools/fxbake/signs.py). */
const CELL: readonly PickupType[] = ['x2', 'x3', 'x5', 'half', 'fuel', 'cash', 'x4', 'heartbreaker', 'crashbreaker'];
/** Enamel. The same colours as the signs in space. */
export const ENAMEL: Record<PickupType, readonly [number, number, number]> = { x2: [1, 0.50, 0.08], x3: [1, 0.27, 0.03], x4: [1, 0.16, 0.02], x5: [0.86, 0.07, 0.02], half: [0.33, 0.045, 0.05], fuel: [0.05, 0.42, 0.13], cash: [0.02, 0.30, 0.07], heartbreaker: [0.62, 0.02, 0.10], crashbreaker: [0.05, 0.10, 0.52] };
const MAX = 24, RINGS: readonly (readonly [number, number])[] = [[0, 0.10], [0.85, 0.10], [0.87, 0.16], [0.965, 0.16], [1, 0.12], [1, -0.12], [0.965, -0.16], [0.87, -0.16], [0.85, -0.10], [0, -0.10]];

const VERT = /* glsl */ `
attribute vec4 iP, iC; attribute vec2 iS; uniform float uTime, uGrow; varying vec3 vW, vN; varying vec2 vU; varying float vR; flat varying vec4 vC;
void main() {
  vec3 to = cameraPosition - iP.xyz; float d = length(to), q = clamp((uTime - iS.x) * 2.6, 0.0, 1.0), a = 0.42 * sin(uTime * 0.9 + iS.y) + q * q * 9.0, b = 0.12 * sin(uTime * 0.7 + iS.y * 1.7);
  float size = uGrow * min(iP.w, 0.080 * d / projectionMatrix[1][1]) * (1.0 + 0.5 * q) * (1.0 - q * q) * smoothstep(iP.w > 20.0 ? 26.0 : 9.0, iP.w > 20.0 ? 62.0 : 19.0, d); // taken: spins away. Too close: makes room for the picture
  if (iP.w <= 0.0 || size <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 F = to / d, R = normalize(cross(vec3(0.0, 1.0, 0.0) + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * 0.01, F)), U = cross(F, R), f = normalize(F * cos(a) + R * sin(a) + U * b), r = normalize(cross(U, f)), u = cross(f, r);
  mat3 M = mat3(r, u, f); vU = position.xy; vR = length(position.xy); vN = M * normal; vW = iP.xyz + vec3(0.0, sin(uTime * 1.3 + iS.y) * iP.w * 0.05, 0.0) + M * position * size; vC = iC; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAG = /* glsl */ `
uniform sampler2D tSign; uniform vec3 uSH[9]; varying vec3 vW, vN; varying vec2 vU; varying float vR; flat varying vec4 vC; ${AIR_GLSL}
vec3 sh(vec3 n) { return max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * (n.x * n.y) + uSH[5] * (n.y * n.z) + uSH[6] * (3.0 * n.z * n.z - 1.0) + uSH[7] * (n.x * n.z) + uSH[8] * (n.x * n.x - n.y * n.y), 0.0); }
float ink(vec2 p) { vec2 c = clamp(vec2(p.x, p.y) / 1.44 + 0.5, 0.01, 0.99); return texture2D(tSign, (vec2(mod(vC.w, 4.0), 2.0 - floor(vC.w * 0.25 + 0.01)) + c) / vec2(4.0, 3.0)).r; }
void main() {
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN), g = normalize(cross(dFdx(vW), dFdy(vW))); float face = step(vR, 0.86) * step(0.5, abs(dot(n, g))), s = ink(vU), w = max(fwidth(s) * 0.7, 0.01), sign = face * smoothstep(0.5 - w, 0.5 + w, s);
  float e = 0.03, up = face * smoothstep(0.30, 0.46, s) * smoothstep(0.66, 0.5, s), ring = face * smoothstep(0.745, 0.76, vR) * smoothstep(0.80, 0.785, vR); vec2 lean = up * vec2(ink(vU + vec2(e, 0.0)) - s, ink(vU + vec2(0.0, e)) - s) * 7.0; // the symbol stands a finger's width proud of the enamel
  vec3 dx = dFdx(vW), dy = dFdy(vW); vec2 ux = dFdx(vU), uy = dFdy(vU); float det = ux.x * uy.y - ux.y * uy.x; if (abs(det) > 1e-12 && up > 0.0) n = normalize(n - normalize((dx * uy.y - dy * ux.y) / det) * lean.x - normalize((dy * ux.x - dx * uy.x) / det) * lean.y);
  float metal = 1.0 - face, white = max(sign, ring), nv = clamp(dot(n, v), 0.0, 1.0); vec3 paint = mix(vC.rgb, vec3(0.92), white) * (1.0 - 0.35 * face * smoothstep(0.62, 0.86, vR) * (1.0 - white)), r = reflect(-v, n); r.y = abs(r.y); vec3 sky = rudSky(normalize(r)), h = normalize(v + uSunDir);
  vec3 light = uSunColor * max(dot(n, uSunDir), 0.0) + sh(n), c = paint * light * 0.3183 * face + paint * (0.10 + 0.34 * white) * face; // a little light of its own: it has to read against the sun as well
  c += sky * mix(vec3(0.04 + 0.5 * pow(1.0 - nv, 5.0)), vec3(0.78, 0.76, 0.72), metal) + uSunColor * (pow(max(dot(n, h), 0.0), 220.0) * mix(0.06, 8.0, metal));
  gl_FragColor = vec4(rudFog(c, vW, cameraPosition, 1.0), 1.0);
}`;

export class Signs {
  readonly mesh: THREE.Mesh; private readonly geo = new THREE.InstancedBufferGeometry(); private readonly p = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); private readonly c = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); private readonly s = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  private readonly time = { value: 0 }; private readonly grow = { value: 1 }; private readonly pic = { value: null as THREE.Texture | null }; private ids: { id: number; sky: boolean; r: number }[] = [];
  constructor(round: number) {
    const pos: number[] = [], nor: number[] = [], ix: number[] = []; // every facet has its own normals across, shared ones around
    for (let k = 0; k + 1 < RINGS.length; k++) { const [r0, z0] = RINGS[k], [r1, z1] = RINGS[k + 1], l = Math.hypot(r1 - r0, z1 - z0), nr = (z0 - z1) / l, nz = (r1 - r0) / l, at = pos.length / 3; for (let i = 0; i <= round; i++) { const a = (i / round) * Math.PI * 2, C = Math.cos(a), S = Math.sin(a); pos.push(C * r0, S * r0, z0, C * r1, S * r1, z1); nor.push(C * nr, S * nr, nz, C * nr, S * nr, nz); if (i < round) { const q = at + i * 2; ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } } }
    const g = this.geo; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(ix); g.setAttribute('iP', this.p); g.setAttribute('iC', this.c); g.setAttribute('iS', this.s); g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'fx signs', vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...LIGHT, uTime: this.time, uGrow: this.grow, tSign: this.pic }, side: THREE.DoubleSide, toneMapped: false })); this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  setPicture(t: THREE.Texture): void { this.pic.value = t; }
  load(l: PlaceLayout): void {
    this.ids = []; for (const d of l.pickups) { if (d.stage === 'orbit' || this.ids.length >= MAX) continue; const i = this.ids.length, sky = d.stage === 'approach', r = sky ? 40 : 5, e = ENAMEL[d.type]; this.ids.push({ id: d.id, sky, r }); this.p.setXYZW(i, d.x, d.y, d.z, r); this.c.setXYZW(i, e[0], e[1], e[2], CELL.indexOf(d.type)); this.s.setXY(i, 1e9, i * 1.9); }
    this.geo.instanceCount = this.ids.length; this.p.needsUpdate = this.c.needsUpdate = this.s.needsUpdate = true;
  }
  /** show: 0 none, 1 those in the streets, 2 all. grow: 0..1, how much of their size they have: seen from space there are none, and none may pop up. */
  update(time: number, taken: Uint8Array | undefined, show: number, grow = 1): void {
    this.time.value = time; this.grow.value = grow; this.mesh.visible = show > 0 && grow > 0.01 && this.ids.length > 0; if (!this.mesh.visible) return; let news = false;
    for (let i = 0; i < this.ids.length; i++) { const s = this.ids[i], gone = !!taken?.[s.id] || (s.sky && show < 2), at = this.s.getX(i); if (gone !== at < 1e8) { this.s.setX(i, gone ? time : 1e9); news = true; } } if (news) this.s.needsUpdate = true;
  }
}
