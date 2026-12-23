/**
 * Everything on wheels. Up to 1,500 vehicles, one instanced draw per type and level of detail; levels go by the pixels a car gets.
 * Cars that only drive or stand cost nothing but a look at their distance: the vertex shader works out where they are from the lane, the same way laneX() does.
 * Cars that have been hit get a row of numbers (wrecks.ts) that bends them in the vertex shader (glsl.ts).
 */
import * as THREE from 'three';
import { load, sheet } from '../../boot/webp/load.ts';
import { LIMITS, SIM_DT } from '../../config.ts';
import { inTunnel, laneX } from '../../sim/city.ts';
import { hash2 } from '../../sim/rng.ts';
import type { CityLayout, PlaceLayout, Quality, SimEvent } from '../../types.ts';
import { GROW } from '../land/grow.ts';
import { LIGHT, rudDepth, rudMaterial, standIns } from '../light/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { CLEAR, SOLID, VERTEX } from './glsl.ts';
import { floorAt, Loose } from './loose.ts';
import { loadPack } from './load.ts';
import { LODS, PART, SHUT, type CarType, type Range } from './pack.ts';
import { CAR_W, DrawList, ManyMesh, PER_LINE, Tables, line, whole } from './tables.ts';
import { pixels } from '../sight.ts';
import { Wrecks } from './wrecks.ts';

/** The first three levels together; what is further away costs little and cannot be cut. */
const N = LIMITS.VEHICLES, TRIANGLES = { low: 45_000, medium: 110_000, high: 150_000, ultra: 200_000 };
/** Length on the screen, in pixels, down to which each level is drawn. The last one is the stand-in, down to nothing much. */
const FROM = [190, 95, 44, 17, 8, 1.5];

/** Bodywork, glass, and what the sun sees of them. */
function skins(of: (pass: 'solid' | 'clear' | 'depth') => Record<string, THREE.IUniform>): { solid: THREE.ShaderMaterial; clear: THREE.ShaderMaterial; depth: THREE.ShaderMaterial } {
  const solid = rudMaterial({ name: 'cars', vertex: VERTEX, fragment: SOLID, uniforms: of('solid'), rest: { side: THREE.DoubleSide } }), depth = rudDepth('cars depth', VERTEX, of('depth'), 'void main() { gl_FragColor = vec4(1.0); }'); depth.defines = { DEPTH: 1 };
  return { solid, depth, clear: rudMaterial({ name: 'cars glass', vertex: VERTEX, fragment: CLEAR, uniforms: of('clear'), rest: { side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } }) };
}
export async function createCars(c: StageCtx): Promise<PlaceModule> {
  const first = skins(() => ({})); c.early?.(standIns({ material: first.solid, depth: first.depth, own: true }, { material: first.clear, own: true })); await c.files?.();
  const base = `${import.meta.env.BASE_URL}assets/cars/`, [pack, grit, skin] = await Promise.all([loadPack(base + 'cars.glb'), picture(base + 'grit.webp', false), picture(base + 'skins.webp', true, c.quality.tier === 'low')]);
  return new Cars(c, pack, new Tables(pack.types, pack.mats), grit, skin);
}
/** Real traffic is mostly white, silver, grey and black. The layout has more colours than that: some of its coloured cars turn grey here, the rest lose a little of their sweetness. */
const GREYS = [0xf0f1ef, 0xd9dbdd, 0xb9bdc1, 0x8d9297, 0x4a4f56, 0x1b1d20];
/** Coaches that stand somewhere belong to as many firms as there are coaches, and so do half of those that stand in for a train; the ones in traffic wear the colours of the town. */
const COACH = [0xf2f2ee, 0xe9e4d6, 0xc9ccd0, 0x1d2b4a, 0x6d1f2b, 0xc98a1c, 0x2c6f86, 0xf2f2ee, 0xa8341f, 0x35513a, 0xd7d9da, 0x3a3e45, 0x7f9fb8, 0xd9b48a];
export function paintOf(v: { type: string; color: number; mode?: number; onDeck?: boolean }, i: number): number {
  if (v.type === 'bus' && hash2(i, 41) < (v.mode === 0 ? 0.86 : v.onDeck ? 0.62 : 0)) return COACH[Math.floor(hash2(i, 43) * COACH.length)];
  const c = v.color, r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255, sweet = Math.max(r, g, b) - Math.min(r, g, b); if (sweet < 24 || !CIVIL.has(v.type)) return c;
  if (hash2(i, 31) < (sweet > 90 && r < 1.6 * b + 90 || sweet > 135 ? 0.75 : 0.32)) return GREYS[Math.floor(hash2(i, 37) * GREYS.length)]; const m = 0.18 * (r * 0.3 + g * 0.59 + b * 0.11), k = (x: number): number => Math.round(x * 0.82 + m); return (k(r) << 16) | (k(g) << 8) | k(b);
}
const CIVIL = new Set(['sedan', 'hatch', 'suv', 'pickup', 'van', 'sports', 'rv']);
async function picture(url: string, colour: boolean, twin = false): Promise<THREE.Texture> {
  const t = sheet(await load(url, { twin }), colour, 8); t.wrapS = t.wrapT = colour ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; return t;
}

class Cars implements PlaceModule {
  readonly object = new THREE.Group();
  private readonly seen: DrawList; private readonly glass: DrawList; private readonly sun: DrawList; private readonly wrecks: Wrecks; private readonly solid: ManyMesh; private readonly types: CarType[]; /** Numbers of the first loose part and of the stand-in in the list of ranges. */ private readonly parts: number; private readonly dot: number; private readonly cards: Range[]; private readonly card: Range;
  private readonly u: Record<string, THREE.IUniform>; private layout: PlaceLayout | null = null; private n = 0; private readonly kind = new Uint8Array(N); private readonly seeds = new Float32Array(N); private readonly tunnel = new Uint8Array(N);
  /** Where every vehicle is this frame: x, y, z, and what the lists need to know: 0 = not there, 1 = in the traffic, 2 = hit. */
  private readonly at = new Float32Array(N * 3); private readonly state = new Uint8Array(N); private readonly alarm = new Float32Array(N).fill(-99); /** One of the alarms is going. */ private loud = false; private fresh = true; private half = 0; private lod = 1; private most = 0; /** Share of the full distances, so that a street full of cars stays affordable. */ private reach = 1; private readonly planes = Array.from({ length: 6 }, () => new THREE.Plane()); private readonly F = new Float64Array(20); /** Pixels per metre at one metre. */ private px = 900; private readonly m = new THREE.Matrix4(); private readonly eye = new THREE.Vector3();

  constructor(c: StageCtx, { geometry: geo, types, span, card, beam, far }: Awaited<ReturnType<typeof loadPack>>, private readonly t: Tables, grit: THREE.Texture, skin: THREE.Texture) {
    this.types = types; this.parts = types.length * LODS; const bodies = [...types.flatMap((x) => x.solid), ...types.flatMap((x) => x.parts), far]; this.dot = bodies.length - 1; this.seen = new DrawList(bodies); this.sun = new DrawList(bodies); this.cards = [card, beam]; this.glass = new DrawList([(this.card = [...card]), ...types.flatMap((x) => x.clear)]);
    this.object.name = 'cars'; this.wrecks = new Wrecks(t, types); this.u = { ...GROW, tCar: { value: t.car }, tBody: { value: t.body }, tType: { value: t.type }, uMatA: { value: t.matA }, uMatB: { value: t.matB }, uLane: { value: 0 }, uFive: { value: 5 }, uSpan: { value: span }, uNight: { value: 0 }, tGrit: { value: grit }, tSkin: { value: skin } };
    const { solid, clear, depth } = skins((pass) => ({ ...this.u, tWho: { value: (pass === 'solid' ? this.seen : pass === 'clear' ? this.glass : this.sun).who }, uFirst: { value: 0 } }));
    this.solid = new ManyMesh(geo, solid, c.renderer, this.seen); this.solid.castShadow = true; this.solid.customDepthMaterial = depth;
    this.solid.onBeforeShadow = (_r, _o, _c, cam) => { this.shine(cam as THREE.OrthographicCamera); this.solid.first(this.sun); };
    const g = new ManyMesh(geo, clear, c.renderer, this.glass); g.renderOrder = 5; this.object.add(this.solid, g); this.setQuality(c.quality);
  }
  setQuality(q: Quality): void { this.lod = q.lod; this.most = TRIANGLES[q.tier] * 3; this.wrecks.loose.limit = q.tier === 'low' ? 50 : 160; }
  reset(): void { this.wrecks.reset(); this.alarm.fill(-99); this.fresh = true; }

  *load(l: PlaceLayout): Generator<void, void, void> {
    this.reset(); this.layout = l; this.n = Math.min(N, l.vehicles.length); const d = this.t.car.image.data as Float32Array, index = new Map(this.types.map((t, i) => [t.name, i]));
    for (let i = 0; i < this.n; i++) { // nearly every other sedan, hatch and SUV gets its type's second body
      const v = l.vehicles[i], o = ((i / PER_LINE) | 0) * PER_LINE * CAR_W * 4 + (i % PER_LINE) * CAR_W * 4, seed = hash2(i, 11), k = (hash2(i, 29) < 0.45 ? index.get(v.type + '2') : undefined) ?? index.get(v.type) ?? index.get('sedan') ?? 0; this.kind[i] = k; this.seeds[i] = seed; this.tunnel[i] = 0;
      if (v.mode === 1) for (const t of l.tunnels) if (t.axis === v.axis && Math.abs((v.axis === 0 ? v.z : v.x) - t.line) < 9) this.tunnel[i] = 1;
      const y = v.mode === 0 && !v.onDeck && v.y < 0.5 ? Math.max(v.y, floorAt(l, v.x, v.z)) : v.y; d[o] = v.x; d[o + 1] = y; d[o + 2] = v.z; d[o + 3] = v.yaw; d[o + 4] = v.lo; d[o + 5] = v.hi; d[o + 6] = v.dir * v.speed; d[o + 7] = (v.axis === 0 ? 0 : 1) + v.mode * 2; d[o + 8] = k; d[o + 9] = this.seeds[i]; d[o + 10] = paintOf(v, i); d[o + 11] = 0; d[o + 12] = 0;
      this.at[i * 3] = v.x; this.at[i * 3 + 1] = y + 0.8; this.at[i * 3 + 2] = v.z; if (i % 400 === 399) yield;
    }
    whole(this.t.car); yield;
  }

  onEvents(events: readonly SimEvent[], f: FrameCtx): void {
    if (!this.layout) return; for (const e of events) if (e.t === 'explosion') this.startle(e.pos, e.radius * 1.5 + 12, f.time); else if (e.t === 'vehicle' || e.t === 'shards') this.startle((e as { pos: readonly [number, number, number] }).pos, 9, f.time);
  }
  /** Parked cars near a bang start flashing. */
  private startle(p: readonly number[], r: number, now: number): void { for (let i = 0; i < this.n; i++) { if (this.state[i] !== 1 || this.seeds[i] > 0.7 || this.layout!.vehicles[i].mode !== 0) continue; const x = this.at[i * 3] - p[0], z = this.at[i * 3 + 2] - p[2]; if (x * x + z * z < r * r && now - this.alarm[i] > 26) { this.alarm[i] = now; this.loud = true; } } }

  update(f: FrameCtx): void {
    const l = this.layout, { sim } = f; this.object.visible = !!l && f.phase !== 'orbit' && (sim.world ?? 'city') === 'city'; if (!this.object.visible || !l) return;
    const t = sim.time - SIM_DT * (1 - f.alpha); this.u.uLane.value = t; this.u.uNight.value = THREE.MathUtils.smoothstep(LIGHT.uAir.value.z, 0.12, 0.6); this.wrecks.update(sim, l, this.kind, this.seeds, f.alpha, f.dt, f.time); this.where(l, sim.vehicleAwake, t); this.flash(f.time); this.look(f.camera);
  }
  /** Cars that nobody has hit: every other one per picture. They are looked up here only to know whether they are in it. */
  private where(l: PlaceLayout, awake: Uint8Array, t: number): void {
    const { at, state, wrecks: w } = this, all = this.fresh, half = (this.half ^= 1); this.fresh = false; for (let i = 0; i < this.n; i++) {
      if (awake[i]) { const s = w.slot[i]; if (s >= 0 && w.has(s)) { state[i] = 2; at[i * 3] = w.at[s * 3]; at[i * 3 + 1] = w.at[s * 3 + 1]; at[i * 3 + 2] = w.at[s * 3 + 2]; } else state[i] = 0; continue; }
      if ((i & 1) !== half && !all) continue; const v = l.vehicles[i]; state[i] = 1; if (v.mode === 1) { const p = laneX(v, t); at[i * 3 + (v.axis === 0 ? 0 : 2)] = p; if (this.tunnel[i]) { const h = this.types[this.kind[i]].L / 2 + 1.5; const c = l as CityLayout; if (inTunnel(c, v, p + h) && inTunnel(c, v, p - h)) state[i] = 0; } }
    }
  }
  /** Alarm lights of parked cars; the table is only sent when one of them switches. */
  private flash(now: number): void {
    if (!this.loud) return; this.loud = false; const d = this.t.car.image.data as Float32Array; for (let i = 0; i < this.n; i++) { const a = now - this.alarm[i], o = ((i / PER_LINE) | 0) * PER_LINE * CAR_W * 4 + (i % PER_LINE) * CAR_W * 4 + 12, v = a < 27 && a >= 0 && this.state[i] === 1 ? (a < 26 && (a * (1.25 + 0.35 * this.seeds[i])) % 1 < 0.5 ? 2 : 1) : 0; if (v) this.loud = true; if (d[o] !== v) { d[o] = v; line(this.t.car, (i / PER_LINE) | 0, PER_LINE * CAR_W * 4); } }
  }
  /** Which vehicles are in the picture, and how closely one can see them. */
  private look(cam: THREE.PerspectiveCamera): void {
    const { planes: P, seen, glass, at, state, types, kind, F } = this; this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const e = this.m.elements; for (let i = 0; i < 3; i++) { P[i * 2].setComponents(e[3] + e[i], e[7] + e[4 + i], e[11] + e[8 + i], e[15] + e[12 + i]).normalize(); P[i * 2 + 1].setComponents(e[3] - e[i], e[7] - e[4 + i], e[11] - e[8 + i], e[15] - e[12 + i]).normalize(); } for (let i = 0; i < 5; i++) { const p = P[i]; F[i * 4] = p.normal.x; F[i * 4 + 1] = p.normal.y; F[i * 4 + 2] = p.normal.z; F[i * 4 + 3] = p.constant; }
    this.eye.setFromMatrixPosition(cam.matrixWorld); this.px = pixels(cam) * Math.min(1, 0.55 + 0.45 * this.lod); seen.clear(); glass.clear(); let close = 0; const night = this.u.uNight.value >= 0.05; this.card[0] = this.cards[+night][0]; this.card[1] = this.cards[+night][1];
    for (let i = 0; i < this.n; i++) {
      if (!state[i]) continue; const k = kind[i], T = types[k], g = this.level(at[i * 3], at[i * 3 + 1], at[i * 3 + 2], T.L); if (g < 0) continue; const s = state[i] === 2 ? this.wrecks.slot[i] + 1 : 0;
      seen.add(g < LODS ? k * LODS + g : this.dot, i, s, 0, g); if (g < LODS - 1) glass.add(0, i, s, 0, g); if (g < SHUT) glass.add(1 + k * SHUT + g, i, s, 0, g); if (g < 3) close += T.solid[g][1];
    }
    const L = this.wrecks.loose.pieces; for (let i = 0; i < L.length; i++) { const p = L[i]; if (!p.on) continue; const g = this.level(p.x, p.y, p.z, 4.5); if (g >= 0 && g < 3) seen.add(this.parts + p.type * PART.COUNT + p.part, p.from, Loose.row(i) + 1, p.part + 1, 0); }
    seen.done(); glass.done(); const { most } = this; this.reach = close > most ? Math.max(0.55, this.reach * 0.93) : close < most * 0.85 ? Math.min(1, this.reach * 1.04) : this.reach;
  }
  /** Level of detail of something `long` metres at a place, -1 = not in the picture. */
  private level(x: number, y: number, z: number, long: number): number {
    const { F, eye } = this, r = long * 0.5; for (let k = 0; k < 20; k += 4) if (F[k] * x + F[k + 1] * y + F[k + 2] * z + F[k + 3] < -r) return -1;
    const d = Math.sqrt((x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2) - r, p = d > 1 ? (long * this.px * this.reach) / d : 1e9; for (let g = 0; g <= LODS; g++) if (p >= FROM[g]) return g; return -1;
  }
  /** The same for the sun: everything inside its box, one level coarser. */
  private shine(cam: THREE.OrthographicCamera): void {
    const { sun, at, state, types, kind, eye } = this, e = cam.matrixWorldInverse.elements, w = cam.right, h = cam.top, texel: number = cam.userData.texel ?? w / 1024; sun.clear();
    for (let i = 0; i < this.n; i++) {
      if (!state[i]) continue; const x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2], k = kind[i], long = types[k].L, r = long * 0.6; if (Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) > w + r || Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) > h + r) continue;
      const p = (long * this.px) / Math.max(1, Math.sqrt((x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2)), g = texel < 0.045 && p > FROM[0] ? 1 : texel < 0.09 && p > FROM[1] ? 2 : texel < 0.14 ? 3 : texel < 0.25 ? 4 : 5; sun.add(g < LODS ? k * LODS + g : this.dot, i, state[i] === 2 ? this.wrecks.slot[i] + 1 : 0, 0, g);
    }
    const L = this.wrecks.loose.pieces; if (texel < 0.12) for (let i = 0; i < L.length; i++) { const p = L[i]; if (p.on && (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 < 900) sun.add(this.parts + p.type * PART.COUNT + p.part, p.from, Loose.row(i) + 1, p.part + 1, 0); } sun.done();
  }
}
