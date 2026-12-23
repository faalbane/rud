/**
 * Everything on wheels. Up to 1,500 vehicles in three draw calls: one multi-draw each for bodywork, glass and the sun's view of them.
 * Cars that only drive or stand cost nothing but a look at their distance: the vertex shader works out where they are from the lane, the same way laneX() does.
 * Cars that have been hit get a row of numbers (wrecks.ts) that bends them in the vertex shader (glsl.ts).
 */
import * as THREE from 'three';
import { LIMITS, SIM_DT } from '../../config.ts';
import { inTunnel, laneX } from '../../sim/city.ts';
import { hash2 } from '../../sim/rng.ts';
import type { CityLayout, PlaceLayout, Quality, SimEvent } from '../../types.ts';
import { LIGHT, rudDepth, rudMaterial } from '../light/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { CLEAR, SOLID, VERTEX } from './glsl.ts';
import { Loose } from './loose.ts';
import { loadPack, type CarType } from './pack.ts';
import { CAR_W, DrawList, ManyMesh, PER_LINE, Tables } from './tables.ts';
import { Wrecks } from './wrecks.ts';

const N = LIMITS.VEHICLES, NEAR = 15, MID = 62, TRIANGLES = 230_000;
/** Types the file does not have yet stand in for each other. */
const LIKE: Record<string, string> = {};

export async function createCars(c: StageCtx): Promise<PlaceModule> {
  const base = `${import.meta.env.BASE_URL}assets/cars/`, [pack, grit, skin] = await Promise.all([loadPack(base + 'cars.glb'), picture(base + 'grit.webp', false), picture(base + 'skins.webp', true)]);
  return new Cars(c, pack.geometry, pack.types, new Tables(pack.types, pack.mats), grit, skin, pack.span);
}
async function picture(url: string, colour: boolean): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(url); t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = colour ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = 8; t.flipY = false; return t;
}

class Cars implements PlaceModule {
  readonly object = new THREE.Group();
  private readonly seen = new DrawList(); private readonly glass = new DrawList(); private readonly sun = new DrawList(); private readonly wrecks: Wrecks; private readonly solid: ManyMesh;
  private readonly u: Record<string, THREE.IUniform>; private layout: PlaceLayout | null = null; private n = 0; private readonly kind = new Uint8Array(N); private readonly seeds = new Float32Array(N); private readonly tunnel = new Uint8Array(N);
  /** Where every vehicle is this frame: x, y, z, and what the lists need to know: 0 = not there, 1 = in the traffic, 2 = hit. */
  private readonly at = new Float32Array(N * 3); private readonly state = new Uint8Array(N); private readonly alarm = new Float32Array(N).fill(-99); private lod = 1; private reach = NEAR; private readonly planes = Array.from({ length: 6 }, () => new THREE.Plane()); private readonly m = new THREE.Matrix4(); private readonly eye = new THREE.Vector3();

  constructor(c: StageCtx, geo: THREE.BufferGeometry, private readonly types: CarType[], private readonly t: Tables, grit: THREE.Texture, skin: THREE.Texture, span: number) {
    this.object.name = 'cars'; this.wrecks = new Wrecks(t, types); this.u = { tCar: { value: t.car }, tBody: { value: t.body }, tType: { value: t.type }, uMatA: { value: t.matA }, uMatB: { value: t.matB }, uLane: { value: 0 }, uSpan: { value: span }, uNight: { value: 0 }, tGrit: { value: grit }, tSkin: { value: skin } };
    const solid = rudMaterial({ name: 'cars', vertex: VERTEX, fragment: SOLID, uniforms: this.u, rest: { side: THREE.DoubleSide } });
    const clear = rudMaterial({ name: 'cars glass', vertex: VERTEX, fragment: CLEAR, uniforms: this.u, rest: { side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } });
    this.solid = new ManyMesh(geo, solid, t.car, this.seen); this.solid.castShadow = true; const depth = rudDepth('cars depth', VERTEX, this.u, 'void main() { gl_FragColor = vec4(1.0); }'); depth.defines = { DEPTH: 1 }; this.solid.customDepthMaterial = depth;
    this.solid.onBeforeShadow = (_r, _o, _c, cam) => { this.shine(cam as THREE.OrthographicCamera); this.solid.use(this.sun); };
    const g = new ManyMesh(geo, clear, t.car, this.glass); g.renderOrder = 5; this.object.add(this.solid, g); this.setQuality(c.quality);
  }
  setQuality(q: Quality): void { this.lod = q.lod; this.wrecks.loose.limit = q.tier === 'low' ? 50 : 160; }
  reset(): void { this.wrecks.reset(); this.alarm.fill(-99); }

  *load(l: PlaceLayout): Generator<void, void, void> {
    this.reset(); this.layout = l; this.n = Math.min(N, l.vehicles.length); const d = this.t.car.image.data as Float32Array, index = new Map(this.types.map((t, i) => [t.name, i]));
    for (let i = 0; i < this.n; i++) {
      const v = l.vehicles[i], o = ((i / PER_LINE) | 0) * PER_LINE * CAR_W * 4 + (i % PER_LINE) * CAR_W * 4, k = index.get(v.type) ?? index.get(LIKE[v.type]) ?? 0; this.kind[i] = k; this.seeds[i] = hash2(i, 11); this.tunnel[i] = 0;
      if (v.mode === 1) for (const t of l.tunnels) if (t.axis === v.axis && Math.abs((v.axis === 0 ? v.z : v.x) - t.line) < 9) this.tunnel[i] = 1;
      d[o] = v.x; d[o + 1] = v.y; d[o + 2] = v.z; d[o + 3] = v.yaw; d[o + 4] = v.lo; d[o + 5] = v.hi; d[o + 6] = v.dir * v.speed; d[o + 7] = (v.axis === 0 ? 0 : 1) + v.mode * 2; d[o + 8] = k; d[o + 9] = this.seeds[i]; d[o + 10] = v.color; d[o + 11] = 0; d[o + 12] = 0;
      this.at[i * 3] = v.x; this.at[i * 3 + 1] = v.y + 0.8; this.at[i * 3 + 2] = v.z; if (i % 400 === 399) yield;
    }
    this.t.car.clearUpdateRanges(); this.t.car.needsUpdate = true; yield;
  }

  onEvents(events: readonly SimEvent[], f: FrameCtx): void {
    if (!this.layout) return; for (const e of events) if (e.t === 'explosion') this.startle(e.pos, e.radius * 1.5 + 12, f.time); else if (e.t === 'vehicle' || e.t === 'shards') this.startle((e as { pos: readonly [number, number, number] }).pos, 9, f.time);
  }
  /** Parked cars near a bang start flashing. */
  private startle(p: readonly number[], r: number, now: number): void { for (let i = 0; i < this.n; i++) { if (this.state[i] !== 1 || this.seeds[i] > 0.7 || this.layout!.vehicles[i].mode !== 0) continue; const x = this.at[i * 3] - p[0], z = this.at[i * 3 + 2] - p[2]; if (x * x + z * z < r * r && now - this.alarm[i] > 26) this.alarm[i] = now; } }

  update(f: FrameCtx): void {
    const l = this.layout, { sim } = f; this.object.visible = !!l && f.phase !== 'orbit' && (sim.world ?? 'city') === 'city'; if (!this.object.visible || !l) return;
    const t = sim.time - SIM_DT * (1 - f.alpha); this.u.uLane.value = t; this.u.uNight.value = LIGHT.uAir.value.z; this.wrecks.update(sim, l, this.kind, this.seeds, f.alpha, f.dt, f.time); this.where(l, sim.vehicleAwake, t); this.flash(f.time); this.look(f.camera);
  }
  private where(l: PlaceLayout, awake: Uint8Array, t: number): void {
    const { at, state, wrecks: w } = this; for (let i = 0; i < this.n; i++) {
      if (awake[i]) { const s = w.slot[i]; if (s >= 0 && w.has(s)) { state[i] = 2; at[i * 3] = w.at[s * 3]; at[i * 3 + 1] = w.at[s * 3 + 1]; at[i * 3 + 2] = w.at[s * 3 + 2]; } else state[i] = 0; continue; }
      const v = l.vehicles[i]; state[i] = 1; if (v.mode === 1) { const p = laneX(v, t); at[i * 3 + (v.axis === 0 ? 0 : 2)] = p; if (this.tunnel[i]) { const h = this.types[this.kind[i]].L / 2 + 1.5; const c = l as CityLayout; if (inTunnel(c, v, p + h) && inTunnel(c, v, p - h)) state[i] = 0; } }
    }
  }
  /** Alarm lights of parked cars; the table is only sent when one of them switches. */
  private flash(now: number): void {
    const d = this.t.car.image.data as Float32Array; for (let i = 0; i < this.n; i++) { const a = now - this.alarm[i], o = ((i / PER_LINE) | 0) * PER_LINE * CAR_W * 4 + (i % PER_LINE) * CAR_W * 4 + 12, v = a < 27 && a >= 0 && this.state[i] === 1 ? (a < 26 && (a * (1.25 + 0.35 * this.seeds[i])) % 1 < 0.5 ? 2 : 1) : 0; if (d[o] !== v) { d[o] = v; const line = ((i / PER_LINE) | 0) * PER_LINE * CAR_W * 4; if (!this.t.car.updateRanges.some((r) => r.start === line)) this.t.car.addUpdateRange(line, PER_LINE * CAR_W * 4); this.t.car.needsUpdate = true; } }
  }
  /** Which vehicles are in the picture, and how closely one can see them. */
  private look(cam: THREE.PerspectiveCamera): void {
    const { planes: P, seen, glass, at, state, types } = this; this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const e = this.m.elements; for (let i = 0; i < 3; i++) { P[i * 2].setComponents(e[3] + e[i], e[7] + e[4 + i], e[11] + e[8 + i], e[15] + e[12 + i]).normalize(); P[i * 2 + 1].setComponents(e[3] - e[i], e[7] - e[4 + i], e[11] - e[8 + i], e[15] - e[12 + i]).normalize(); }
    const eye = this.eye.setFromMatrixPosition(cam.matrixWorld), zoom = Math.tan((cam.fov * Math.PI) / 360) / 0.5774 / this.lod; seen.clear(); glass.clear();
    const level = (x: number, y: number, z: number, r: number): number => { for (let k = 0; k < 5; k++) { const p = P[k].normal; if (p.x * x + p.y * y + p.z * z + P[k].constant < -r) return -1; } const d = (Math.hypot(x - eye.x, y - eye.y, z - eye.z) - r) * zoom; return d < this.reach ? 0 : d < MID ? 1 : d < 1500 ? 2 : -1; };
    for (let i = 0; i < this.n; i++) { if (!state[i]) continue; const T = types[this.kind[i]], g = level(at[i * 3], at[i * 3 + 1], at[i * 3 + 2], T.L * 0.5); if (g < 0) continue; const s = state[i] === 2 ? this.wrecks.slot[i] + 1 : 0; seen.add(T.solid[g], i, s, 0, g); glass.add(T.clear[g], i, s, 0, g); }
    const L = this.wrecks.loose.pieces; for (let i = 0; i < L.length; i++) { const p = L[i]; if (p.on && level(p.x, p.y, p.z, 1) >= 0 && level(p.x, p.y, p.z, 1) < 2) seen.add(types[p.type].parts[p.part], p.from, Loose.row(i) + 1, p.part + 1, 0); }
    seen.done(); glass.done(); const n = (seen.indices + glass.indices) / 3, most = TRIANGLES * this.lod; this.reach = n > most ? Math.max(3, this.reach * 0.93) : n < most * 0.85 ? Math.min(NEAR, this.reach * 1.04) : this.reach;
  }
  /** The same for the sun: everything inside its box, one level coarser. */
  private shine(cam: THREE.OrthographicCamera): void {
    const { sun, at, state, types } = this, e = cam.matrixWorldInverse.elements, w = cam.right, h = cam.top, eye = this.eye; sun.clear();
    for (let i = 0; i < this.n; i++) { if (!state[i]) continue; const x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2], T = types[this.kind[i]], r = T.L * 0.6; if (Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) > w + r || Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) > h + r) continue; sun.add(T.solid[Math.hypot(x - eye.x, y - eye.y, z - eye.z) < 45 * this.lod ? 1 : 2], i, state[i] === 2 ? this.wrecks.slot[i] + 1 : 0, 0, 1); }
    const L = this.wrecks.loose.pieces; for (let i = 0; i < L.length; i++) { const p = L[i]; if (p.on && Math.hypot(p.x - eye.x, p.z - eye.z) < 30) sun.add(types[p.type].parts[p.part], p.from, Loose.row(i) + 1, p.part + 1, 0); } sun.done();
  }
}
