/**
 * What the crash leaves on the ground. Every mark is one entry in a list (soot, dust, glass, crater, furrow, tyre, scrape); four maps of 1024 texels, 64 to 1,728 m
 * wide, are painted from that list around the action (512 on phones). The marks are combined with MAX, so their order does not matter and a map that has moved shows
 * exactly the same picture: nothing pops. A fifth, small map holds what is liquid, and is painted anew while it spreads or burns.
 * The maps take turns, sixty a second at most, the narrow ones more often: every change of the canvas is dear on the cards of phones, and a mark that shows up a few pictures late is hidden in its own dust.
 */
import * as THREE from 'three';
import { SIM_DT } from '../../config.ts';
import type { FuelPool, SimEvent, SimView } from '../../types.ts';
import type { FrameCtx } from '../module.ts';
import { SIGHT } from '../sight.ts';
import { hash } from './height.ts';
import { FILTER_GLSL, HURT } from './surface.ts';

const MARK = { scorch: 0, dust: 1, glass: 2, crater: 3, furrow: 4, tyre: 5, scrape: 6, rubble: 7, burnt: 8, fuel: 9, water: 10 } as const;
const BIG = 1024, MAX = 4096, WET = 512, WETS = 48, NEW = 512;

const VERTEX = /* glsl */ `
attribute vec4 aA, aB; uniform vec4 uWin; varying vec2 vQ, vP; flat varying vec4 vA, vB;
void main() { float c = cos(aA.z), s = sin(aA.z); vA = aA; vB = aB; vQ = position.xy * (aB.xy + uWin.w); vP = aA.xy + vec2(vQ.x * c + vQ.y * s, -vQ.x * s + vQ.y * c); gl_Position = vec4((vP - uWin.xy) * uWin.z, 0.0, 1.0); }`;
/** aA: x, z, turn, kind. aB: half width, half length, strength, a number of its own (tyres: half the distance between the two tracks). */
const FRAGMENT = /* glsl */ `
varying vec2 vQ, vP; flat varying vec4 vA, vB; uniform sampler2D tNoise; uniform vec4 uWin; // middle, 1 / half width, metres per texel
${FILTER_GLSL}
void main() {
  int k = int(vA.w + 0.5); vec2 h = max(vB.xy, vec2(0.01)), q = vQ / h; float r = length(q), w = uWin.w, s = vB.z, far = max(length(vQ), w); vec4 n = textureLod(tNoise, vP / 11.0 + vB.w, levelOf(w / 11.0)), m = textureLod(tNoise, vP / 3.3, levelOf(w / 3.3)), o = vec4(0.0); vec2 d = q / max(r, 1e-3);
  // two more looks at the clouds, along the edge or along the way: first where and how large, then one reading for all kinds
  vec3 u = k == 5 ? vec3(vQ.x * 3.1, dot(vP, vec2(0.02, 0.03)), 3.1) : k == 6 ? vec3(vQ.x * 0.9 + vB.w, dot(vP, vec2(0.013, 0.017)), 0.9) : k == 7 ? vec3(vP / 61.0 + vB.w, 0.0164) : vec3(d, 1.0 / far) * (k == 0 ? 0.21 : k == 1 ? 0.17 : 0.33) + vec3(vB.w, vB.w, 0.0), v = k == 6 ? vec3(vQ.x * 0.31 + vB.w, dot(vP, vec2(0.02, 0.011)), 0.31) : vec3(d * 0.55 + vB.w * 1.7, 0.55 / far);
  vec4 a = textureLod(tNoise, u.xy, levelOf(w * u.z)), c = textureLod(tNoise, v.xy, levelOf(w * v.z));
  if (k == 0) { float ray = a.g * 0.7 + c.r * 0.5; o.r = s * smoothstep(1.0, 0.30, r * (0.62 + 0.75 * ray) + (n.r - 0.5) * 0.35); }
  else if (k == 1) { float ray = a.g; o.g = s * pow(max(1.0 - r * (0.75 + 0.5 * ray), 0.0), 0.8) * (0.62 + 0.75 * n.g); }
  else if (k == 2) { o.b = s * smoothstep(1.0, 0.1, r) * smoothstep(0.25, 0.75, n.r * 0.5 + m.g * 0.6 + 0.35 * (1.0 - r)); }
  else if (k == 3) { float ray = a.r; o.a = s * clamp(1.0 - r * (0.86 + 0.30 * ray) + (n.g - 0.5) * 0.10, 0.0, 1.0); o.g = 0.75 * s * smoothstep(1.0, 0.5, r); }
  else if (k == 4) { vec2 e = vec2(vQ.x, max(abs(vQ.y) - (h.y - h.x), 0.0)); float x = length(e) / h.x; o.a = s * clamp(1.0 - x * 1.75 + (m.r - 0.5) * 0.22 + (n.g - 0.5) * 0.2, 0.0, 1.0); o.g = 0.85 * s * smoothstep(1.0, 0.45, x + (n.r - 0.5) * 0.6); o.r = 0.25 * s * smoothstep(0.6, 0.2, x) * n.g; }
  else if (k == 5) { float tw = vB.w, x = abs(vQ.x), rib = 0.72 + 0.5 * (a.r - 0.5); o.r = s * rib * clamp(bar(x - tw, 0.10, max(w, 0.02)), 0.0, 1.0) * (0.65 + 0.7 * m.g); }
  else if (k == 6) { float g = a.a, t = c.r, e = smoothstep(1.0, 0.7, abs(q.x)); o.r = s * e * smoothstep(0.42, 0.75, t * 0.8 + g * 0.5) * 0.75; o.b = 0.35 * s * e * smoothstep(0.55, 0.8, t); }
  else if (k == 7) { // what is left of a house, and its dust far over the kerbs
    vec2 e = abs(vQ) - h + 8.0; float x = 8.0 - length(max(e, 0.0)) - min(max(e.x, e.y), 0.0), y = x - 6.0 + (a.r - 0.5) * 15.0 + (n.g - 0.5) * 8.0, rim = smoothstep(0.0, 3.0, x);
    o.g = s * rim * (0.42 * smoothstep(-6.0, 4.0, y) + 0.58 * smoothstep(1.0, 11.0, y)) * (0.60 + 0.65 * n.r); o.b = 0.30 * s * rim * smoothstep(0.0, 8.0, y) * smoothstep(0.5, 0.7, m.r); }
  else { float x = vB.x * 0.80 - length(vQ) + (n.r - 0.5) * vB.x * 0.42 + (n.g - 0.5) * 1.2; if (k == 8) { o.r = s * smoothstep(-1.1, 0.7, x + (m.g - 0.5) * 1.1) * (0.85 + 0.3 * m.r); } else if (k == 9) { o.r = clamp(x / 8.0 + 0.5, 0.0, 1.0); o.g = s * smoothstep(-0.8, 1.6, vB.x * 0.80 - length(vQ) + 1.0); } else o.b = clamp(x / 8.0 + 0.5, 0.0, 1.0); }
  gl_FragColor = clamp(o, 0.0, 1.0);
}`;

/** Quads, one per mark. */
class Marks {
  readonly a: Float32Array; readonly b: Float32Array; readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>; private readonly at: THREE.InstancedBufferAttribute[]; n = 0;
  constructor(max: number, m: THREE.Material) {
    this.a = new Float32Array(max * 4); this.b = new Float32Array(max * 4); const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    this.at = [new THREE.InstancedBufferAttribute(this.a, 4), new THREE.InstancedBufferAttribute(this.b, 4)]; for (const x of this.at) x.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', this.at[0]); g.setAttribute('aB', this.at[1]); g.instanceCount = 0; this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false;
  }
  set(i: number, kind: number, x: number, z: number, yaw: number, hw: number, hl: number, s: number, e: number): void { const o = i * 4, { a, b } = this; a[o] = x; a[o + 1] = z; a[o + 2] = yaw; a[o + 3] = kind; b[o] = hw; b[o + 1] = hl; b[o + 2] = s; b[o + 3] = e; }
  send(from: number, to: number): void { for (const x of this.at) { x.clearUpdateRanges(); x.addUpdateRange(from * 4, (to - from) * 4); x.needsUpdate = true; } }
  set count(n: number) { this.mesh.geometry.instanceCount = n; }
}

export class Hurt {
  readonly uniforms = { tHurt: { value: null as THREE.Texture | null }, uHurt: { value: HURT.map((w) => new THREE.Vector4(0, 0, 1 / w, 0)) }, uHurts: { value: 0 }, tWet: { value: null as THREE.Texture | null }, uWet: { value: new THREE.Vector4(0, 0, 1 / 192, 0) }, uFire: { value: new THREE.Vector3() } };
  /** Keeps the painter's program in the list of what has to be built, and says where it paints (Easel in boot/warm.ts). */ readonly keep: THREE.Object3D;
  private readonly maps: THREE.WebGLArrayRenderTarget; private readonly wet = new THREE.WebGLRenderTarget(WET, WET, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
  private readonly win = { value: new THREE.Vector4() }; private readonly all: Marks; private readonly fresh: Marks; private readonly wets: Marks; private readonly scene = new THREE.Scene(); private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private readonly dir = new THREE.Vector3(); private readonly clear = new THREE.Color();
  /** Entries: 0..BIG for what matters, the rest a ring for tyre marks. */ private big = 0; private small = 0; private shown = 0; /** Marks made so far, the last of them, how many of them each map has got, and for how long it has been waiting for its turn. */ private made = 0; private readonly last = [new Float32Array(NEW * 4), new Float32Array(NEW * 4)]; private readonly got = new Float64Array(4); private readonly waits = new Uint8Array(4); private kept = -1; /** Liquids are on the move; the last picture was their turn, now it is that of the marks. */ private pours = false; private wetted = false;
  private readonly full = [true, true, true, true]; private wasWet = false; private readonly cells = new Uint16Array(512); private readonly trail = new Float32Array(4096 * 2); private readonly ids = new Int32Array(4096); private readonly plough = new Float32Array([1e9, 0]); private readonly spouts: number[] = []; private readonly lastHit = new Map<number, number>();
  constructor(tNoise: THREE.IUniform<THREE.Texture | null>, small = false) {
    const T = small ? 512 : 1024; this.maps = new THREE.WebGLArrayRenderTarget(T, T, HURT.length, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false }); HURT.forEach((w, i) => { this.uniforms.uHurt.value[i].w = w / T; });
    const m = new THREE.ShaderMaterial({ name: 'hurt', vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { tNoise, uWin: this.win }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false });
    this.all = new Marks(MAX, m); this.fresh = new Marks(NEW, m); this.wets = new Marks(WETS, m); this.scene.add(this.all.mesh, this.fresh.mesh, this.wets.mesh); this.scene.matrixWorldAutoUpdate = false; this.keep = new THREE.Mesh(this.all.mesh.geometry, m); this.keep.visible = false; this.keep.layers.set(31); this.keep.name = 'land marks';
    this.maps.texture.name = 'hurt'; this.uniforms.tHurt.value = this.maps.texture; this.uniforms.tWet.value = this.wet.texture;
    this.keep.userData.easel = { scene: this.scene, camera: this.eye, into: this.maps, dab: (r: THREE.WebGLRenderer) => { this.all.count = 1; this.all.mesh.visible = true; this.fresh.mesh.visible = this.wets.mesh.visible = false; r.setRenderTarget(this.maps, 3); r.render(this.scene, this.eye); this.full[3] = true; } }; // one mark without a size
  }
  /** Told of every mark that bends the ground: its middle and how far it reaches. */ onDig: ((x: number, z: number, r: number) => void) | null = null;
  private mark(kind: number, x: number, z: number, yaw: number, hw: number, hl: number, s: number, e = hash(this.big + 7, this.small)): void {
    if (kind === MARK.crater || kind === MARK.furrow) this.onDig?.(x, z, Math.max(hw, hl) + 1);
    const minor = kind === MARK.tyre || kind === MARK.scrape; let i; if (minor) { i = BIG + (this.small++ % (MAX - BIG)); } else { if (this.big >= (kind === MARK.dust || kind === MARK.glass ? BIG - 200 : BIG)) return; i = this.big++; } // the last places are for what must not be missing
    this.all.set(i, kind, x, z, yaw, hw, hl, s, e); this.all.n = Math.max(this.all.n, i + 1); const o = (this.made++ % NEW) * 4, { a, b } = this.all, [c, d] = this.last; i *= 4; for (let k = 0; k < 4; k++) { c[o + k] = a[i + k]; d[o + k] = b[i + k]; }
  }
  private round(kind: number, x: number, z: number, r: number, s: number): void { this.mark(kind, x, z, hash(this.big, 5) * 6.28, r, r, s); }
  events(ev: readonly SimEvent[], sim: SimView): void {
    for (const e of ev) switch (e.t) {
      case 'explosion': { const [x, y, z] = e.pos, R = e.radius, low = Math.max(0, 1 - y / Math.max(R * 0.9, 6)); if (low <= 0 || e.kind === 'firework' as string) break; this.round(MARK.scorch, x, z, Math.min(22, R * 0.55) * (0.5 + 0.5 * low), 0.88 * low); this.round(MARK.dust, x, z, Math.min(48, R * 1.0), 0.34 * low); if (y < 5 && R > 9) this.round(MARK.crater, x, z, Math.min(11, R * 0.30), Math.min(1, 0.5 + R / 60)); break; }
      case 'impact': if (e.surface !== 'water' && e.pos[1] < 8) { const [x, , z] = e.pos, v = Math.atan2(e.vel[0], e.vel[2]); this.round(MARK.crater, x, z, 7.5, 1); this.round(MARK.scorch, x, z, 13, 0.7); this.mark(MARK.dust, x + e.vel[0] * 0.03, z + e.vel[2] * 0.03, v, 15, 24, 0.7); } break;
      case 'slam': if (e.pos[1] < 5) { const k = Math.min(1, e.strength); this.round(MARK.crater, e.pos[0], e.pos[2], 2.2 + 3.2 * k, 0.45 + 0.5 * k); this.round(MARK.dust, e.pos[0], e.pos[2], 6 + 6 * k, 0.5); } break;
      case 'boom': if (e.pos[1] < 14) { this.round(MARK.scorch, e.pos[0], e.pos[2], 12.5, 0.92); this.round(MARK.crater, e.pos[0], e.pos[2], 6.5, 0.9); this.round(MARK.glass, e.pos[0], e.pos[2], 26, 0.5); } break;
      case 'cell': { const n = ++this.cells[e.s & 511], s = sim.layout.structures[e.s]; if (!s || s.y > 4) break; if (n === Math.ceil(s.cells * 0.4) && s.cells > 7) this.round(MARK.dust, s.x, s.z, Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + Math.min(34, 8 + s.ny * s.sy * 0.3), 1); /* what comes down as dust */ if (n === 3 || n === 14 || n === 50 || n === 160 || n === 480) { const k = [3, 14, 50, 160, 480].indexOf(n) / 4; this.mark(MARK.rubble, s.x, s.z, s.yaw, (s.nx * s.sx) / 2 + 9 + 9 * k, (s.nz * s.sz) / 2 + 9 + 9 * k, 0.40 + 0.6 * k); }
        if (n % 5 === 1) { const t = (e.vel[1] + Math.sqrt(Math.max(0, e.vel[1] ** 2 + 19.6 * e.pos[1]))) / 9.8, x = e.pos[0] + e.vel[0] * t * 0.7, z = e.pos[2] + e.vel[2] * t * 0.7; this.round(MARK.dust, x, z, 2.2 + 2.6 * hash(n, e.s), 0.78); if (s.style === 'glass' || n % 3 === 0) this.round(MARK.glass, x, z, 4.5, 0.8); } break; }
      case 'clusterHit': { const t = this.lastHit.get(e.id) ?? -1; if (sim.time - t < 0.3 || e.pos[1] > 40) break; this.lastHit.set(e.id, sim.time); this.round(MARK.dust, e.pos[0], e.pos[2], 11 + Math.min(12, e.crushed), 0.9); break; }
      case 'clusterEnd': this.round(MARK.dust, e.pos[0], e.pos[2], 17, 1); break;
      case 'vehicle': if (e.first || e.crumple > 0.6) this.round(MARK.glass, e.pos[0], e.pos[2], 1.6 + Math.min(2.4, e.crumple * 2.4), Math.min(1, 0.45 + e.crumple * 0.6)); break;
      case 'contact': if (e.pos[1] < 2 && e.strength > 0.35) this.round(e.mat === 'glass' || e.ram ? MARK.glass : MARK.dust, e.pos[0], e.pos[2], 1.2 + e.strength * 1.6, e.mat === 'concrete' ? 0.6 : 0.5); break;
      case 'shards': this.round(MARK.glass, e.pos[0], e.pos[2], 3.2, 0.95); break;
      case 'orbitalHit': this.round(MARK.crater, e.pos[0], e.pos[2], 5.5, 0.95); this.round(MARK.scorch, e.pos[0], e.pos[2], 9, 0.9); break;
      case 'ignite': if (e.pos[1] < 3) this.round(MARK.burnt, e.pos[0], e.pos[2], e.radius * 1.12, 0.92); break;
      case 'prop': { const p = sim.layout.props[e.id]; if (p?.type === 'hydrant' && p.y < 2 && this.spouts.length < 24) this.spouts.push(p.x, p.z, sim.time); break; }
    }
  }
  /** Marks that something draws while it moves: the wreck ploughs the street, cars slide on their wheels, sides and roofs. */
  private follow(sim: SimView): void {
    const r = sim.rocket, P = this.plough; if (r.wrecked && r.pos[1] < 4.2) { const dx = r.pos[0] - P[0], dz = r.pos[2] - P[1], d = Math.hypot(dx, dz); if (d > 2.2) { if (d < 30) this.mark(MARK.furrow, r.pos[0] - dx / 2, r.pos[2] - dz / 2, Math.atan2(dx, dz), 3.6, d / 2 + 3.6, 0.72 + 0.28 * hash(this.big, 3)); P[0] = r.pos[0]; P[1] = r.pos[2]; } } else if (!r.wrecked) P[0] = 1e9;
    for (const b of sim.bodies) {
      if (b.asleep || b.hidden || b.kind !== 'vehicle' || b.pos[1] > b.hy + 0.7) continue; const k = b.id & 4095, o = k * 2, t = this.trail, x = b.pos[0], z = b.pos[2]; if (this.ids[k] !== b.id) { this.ids[k] = b.id; t[o] = x; t[o + 1] = z; continue; }
      const dx = x - t[o], dz = z - t[o + 1], d = Math.hypot(dx, dz); if (d < 1.3) continue; t[o] = x; t[o + 1] = z; if (d > 14) continue;
      const q = b.quat, up = 1 - 2 * (q[0] * q[0] + q[2] * q[2]), cx = 1 - 2 * (q[1] * q[1] + q[2] * q[2]), cz = 2 * (q[0] * q[2] - q[1] * q[3]), side = Math.abs(cx * dz - cz * dx) / d, along = Math.sqrt(Math.max(0, 1 - side * side)), v = Math.min(1, Math.hypot(b.vel[0], b.vel[2]) / 10), yaw = Math.atan2(dx, dz), tw = Math.abs(b.hx * 0.80 * side + b.hz * 0.62 * along * (side < 0.3 ? 0 : 1)); // side = 1: it moves the way its wheels run; across it, or wrecked, it leaves black rubber
      if (up > 0.8) this.mark(MARK.tyre, x - dx / 2, z - dz / 2, yaw, tw + 0.4, d / 2 + 0.05, b.crumple > 0.2 || side < 0.9 ? 0.55 + 0.45 * v : 0.14 + 0.33 * v, tw); else this.mark(MARK.scrape, x - dx / 2, z - dz / 2, yaw, (up < -0.6 ? b.hx : b.hy) * 1.05, d / 2 + 0.05, 0.4 + 0.5 * v);
    }
  }
  /** How far map i is from where it should lie for this picture, as a share of its width: most of it in front of the camera. move = put it there. */
  private aim(i: number, c: THREE.PerspectiveCamera, move: boolean): number {
    const W = HURT[i], u = this.uniforms.uHurt.value[i], d = this.dir, h = Math.hypot(d.x, d.z) || 1, k = Math.min(W * 0.36, d.y < -0.02 ? (Math.max(c.position.y, 0) / -d.y) * h : 1e9), x = c.position.x + (d.x / h) * k, z = c.position.z + (d.z / h) * k, s = W / 16, off = Math.max(Math.abs(x - u.x), Math.abs(z - u.y)) / W; if (move) { u.x = Math.round(x / s) * s; u.y = Math.round(z / s) * s; } return off;
  }
  /** Brings map i up to date: with the marks it has not got yet, or from the beginning if it has moved. */
  private paint(i: number, f: FrameCtx, moved: boolean): void {
    const { all, fresh, wets, made } = this, r = f.renderer, n = made - this.got[i], whole = moved || this.full[i] || n > NEW; if (whole) { this.aim(i, f.camera, true); if (this.kept !== made && all.n) { this.kept = made; all.send(0, all.n); } all.count = all.n; }
    else { const [c, d] = this.last; for (let k = 0; k < n; k++) { const o = ((this.got[i] + k) % NEW) * 4, q = k * 4; for (let j = 0; j < 4; j++) { fresh.a[q + j] = c[o + j]; fresh.b[q + j] = d[o + j]; } } fresh.send(0, n); fresh.count = n; }
    const u = this.uniforms.uHurt.value[i]; this.win.value.set(u.x, u.y, 2 / HURT[i], u.w); all.mesh.visible = whole && all.n > 0; fresh.mesh.visible = !whole; wets.mesh.visible = false; r.setRenderTarget(this.maps, i); r.autoClear = whole; r.render(this.scene, this.eye); this.full[i] = false; this.got[i] = made; this.waits[i] = 0;
  }
  update(f: FrameCtx): void {
    const { sim } = f; if (sim.world !== undefined && sim.world !== 'city') return; if (sim.phase === 'crash' || sim.phase === 'settled') this.follow(sim); const U = this.uniforms, r = f.renderer, was = r.getRenderTarget(), auto = r.autoClear, alpha = r.getClearAlpha(); r.getClearColor(this.clear); r.setClearColor(0, 0); c0(f.camera, this.dir);
    const turns = SIGHT.whole || f.realDt > 0.3 ? 9 : f.realDt > 0.025 ? 2 : 1, both = turns > 1 || !this.pours;
    if (this.all.n === 0) { U.uHurts.value = 0; const i = this.full.indexOf(true); if (i >= 0) this.paint(i, f, true); } // washed before anybody needs them
    else {
      for (let i = 0; i < HURT.length; i++) if (this.full[i]) this.paint(i, f, true); U.uHurts.value = 1;
      for (let k = both || this.wetted ? turns : 0; k > 0; k--) { let next = -1, most = 0, far = false; for (let i = 0; i < HURT.length; i++) { const off = this.aim(i, f.camera, false); if (off < 1 / 7 && this.got[i] === this.made) continue; const w = (++this.waits[i] + (off > 0.4 ? 4 : 0)) * (HURT.length - i); if (w > most) { most = w; next = i; far = off >= 1 / 7; } } if (next < 0) break; this.paint(next, f, far); }
    }
    if (both || !this.wetted) { this.wetted = true; this.pours = this.pour(sim, f); if (this.pours) { this.all.mesh.visible = this.fresh.mesh.visible = false; this.wets.mesh.visible = true; const u = U.uWet.value; this.win.value.set(u.x, u.y, 2 * u.z, 1 / u.z / WET); r.setRenderTarget(this.wet); r.autoClear = true; r.render(this.scene, this.eye); } } else this.wetted = false;
    r.setRenderTarget(was); r.autoClear = auto; r.setClearColor(this.clear, alpha);
  }
  /** Lays out the liquids; true = something is still moving. */
  private pour(sim: SimView, f: FrameCtx): boolean {
    const u = this.uniforms.uWet.value, W = this.wets, px = f.focus.x, pz = f.focus.z; let n = 0, live = false, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of sim.pools) { if (n >= WETS || p.y > 3) continue; const R = poolRadius(p, sim.step); if (R < 0.2) continue; const dx = p.x - px, dz = p.z - pz; if (dx * dx + dz * dz > 170 * 170) continue; W.set(n++, MARK.fuel, p.x, p.z, 0, R * 1.25 + 2, R * 1.25 + 2, poolHeat(p, sim.step), hash(p.id, 61)); if (p.state === 'burning') { x0 = Math.min(x0, p.x - R); x1 = Math.max(x1, p.x + R); z0 = Math.min(z0, p.z - R); z1 = Math.max(z1, p.z + R); } if ((sim.step - p.since) * SIM_DT < 6) live = true; }
    this.uniforms.uFire.value.set((x0 + x1) / 2, (z0 + z1) / 2, x1 > x0 ? Math.hypot(x1 - x0, z1 - z0) / 2 + 2 : 0);
    for (let i = 0; i < this.spouts.length && n < WETS; i += 3) { const age = sim.time - this.spouts[i + 2], R = 6.5 * (1 - Math.exp(-age / 6)) + 0.8; W.set(n++, MARK.water, this.spouts[i], this.spouts[i + 1], 0, R * 1.25 + 2, R * 1.25 + 2, 1, hash(i, 91)); if (age < 24) live = true; }
    const any = n > 0; if (!any) { const c = this.wasWet; this.wasWet = false; u.w = 0; return c; } const moved = Math.max(Math.abs(px - u.x), Math.abs(pz - u.y)) > 30; if (!live && !moved && this.wasWet && this.shown === n) return false; if (moved || !this.wasWet) { u.x = Math.round(px / 6) * 6; u.y = Math.round(pz / 6) * 6; } this.wasWet = true; this.shown = n; W.send(0, n); W.count = n; u.w = 1; return true;
  }
  reset(): void { this.big = this.small = this.made = this.all.n = 0; this.all.b.fill(0); /* the first tyre mark raises the count past everything in front of it: the soot of the last crash would come back */ this.kept = -1; this.got.fill(0); this.waits.fill(0); this.pours = this.wetted = false; this.full.fill(true); this.cells.fill(0); this.ids.fill(0); this.plough[0] = 1e9; this.spouts.length = 0; this.lastHit.clear(); this.uniforms.uHurts.value = 0; this.uniforms.uWet.value.w = this.uniforms.uFire.value.z = 0; this.wasWet = false; }
}
const c0 = (c: THREE.PerspectiveCamera, out: THREE.Vector3) => { const e = c.matrixWorld.elements; out.set(-e[8], -e[9], -e[10]); };
const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
/** A spill spreads within a second and shrinks as it burns. */
export const poolRadius = (p: FuelPool, step: number): number => { const a = (step - p.since) * SIM_DT; return p.state === 'wet' ? p.r * (0.2 + 0.8 * (1 - Math.exp(-a / 0.6))) : p.state === 'burning' ? p.r * (0.82 + 0.22 * smooth(a / 0.7) - 0.75 * smooth((a - 2.6) / 2.2)) : 0; };
const poolHeat = (p: FuelPool, step: number): number => { if (p.state !== 'burning') return 0; const a = (step - p.since) * SIM_DT; return Math.min(1, a / 0.35) * (1 - 0.8 * smooth((a - 2.8) / 1.8)); };
