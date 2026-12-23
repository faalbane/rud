/** Streetside: everything that stands around. Trees, lamps, signals, signs, what the evacuation left behind, the woods outside town, and the things that hang over it. See notes in shader.ts for how it is drawn. */
import * as THREE from 'three';
import { SIM_DT } from '../../config.ts';
import type { PlaceLayout, Quality, SimEvent } from '../../types.ts';
import { GROW } from '../land/grow.ts';
import { groundY } from '../land/height.ts';
import { LIGHT, standIns } from '../light/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { learn, planted } from '../director/trees.ts';
import { loadStore } from './data.ts';
import { Draw } from './draw.ts';
import { BODIES, JETS, Loose, STUMPS, SWARMS, Walls } from './loose.ts';
import { ODD, Odd } from './odd.ts';
import { type Field, type Plan, plan, ROWS } from './plan.ts';
import { DYN, materials } from './shader.ts';

const FALLEN = BODIES + STUMPS + SWARMS + JETS, REACH = 3.2, CELL = 8;

export async function createStreetside({ renderer, quality, early, files }: StageCtx): Promise<PlaceModule> {
  const texture = (d: Float32Array<ArrayBuffer>, h: number): THREE.DataTexture => { const t = new THREE.DataTexture(d, 1024, h, THREE.RGBAFormat, THREE.FloatType); t.internalFormat = 'RGBA32F'; t.needsUpdate = true; return t; };
  const still = new Float32Array(ROWS * 4096), moving = new Float32Array(1024 * 2 * 4), tObj = texture(still, ROWS), tDyn = texture(moving, 2), v4 = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());
  if (FALLEN + ODD > 512 || DYN + 512 > 65536) throw new Error('street: too many moving things');
  const lod = new THREE.Vector4(), eye = new THREE.Vector3(), pixel = { value: 0.001 }, of = { tVert: { value: null }, tTri: { value: null }, tPal: { value: null }, tSurf: { value: null }, tLeaf: { value: null } } as Record<'tVert' | 'tTri' | 'tPal' | 'tSurf' | 'tLeaf', THREE.IUniform<THREE.Texture | null>>, U = { ...LIGHT, ...GROW, ...of, tObj: { value: tObj }, tDyn: { value: tDyn }, uEye: { value: eye }, uSeen: { value: new THREE.Vector3() }, uSpan: { value: new THREE.Vector2() }, uLod: { value: lod }, uWind: { value: new THREE.Vector4(0.8, 0.6, 0.5, 0) }, uImp: { value: [] as THREE.Vector4[] }, uBlast: { value: v4(4) }, uPush: { value: Array.from({ length: 4 }, () => new THREE.Vector2()) }, uQuake: { value: 0 }, uPixel: pixel, uSig: { value: new Float32Array(6) }, uHard: { value: 0 }, uName: { value: 0 } };
  const mats = materials(U); early?.(standIns({ material: mats.solid, depth: mats.depth }, { material: mats.leaf })); await files?.();
  const store = await loadStore(renderer, quality.tier === 'low'); for (const k of Object.keys(of) as (keyof typeof of)[]) of[k].value = store[k]; U.uImp.value = store.imp;
  const draw = new Draw(store, renderer, mats, { lod, eye, pixel }), walls = new Walls(); let place: PlaceLayout | null = null, P: Plan | null = null, field: Field | null = null;
  const loose = new Loose(store, moving, draw.movers, 0, walls, (x, z) => (place ? groundY(place, x, z) : 0)), odd = new Odd(store, moving, draw.movers, FALLEN);
  // ── what is standing near a point: extras by squares of 8 m
  let grid = new Map<number, number[]>(), tall = new Map<number, number[]>(); const key = (x: number, z: number): number => Math.round(x / CELL) * 8192 + Math.round(z / CELL), hidden: number[] = []; let dirty = true, wave = 0, turn = 0;
  const gone = (i: number): void => { draw.hide(i, true); hidden.push(i); };
  /** Something is hit: what it was disappears, what is left of it flies. */
  const fell = (i: number, vx: number, vy: number, vz: number, now: number, scorch: number): void => {
    if (!field || i < 0 || field.flag[i] & 2) return; const s = field.shape[i], n = s[0].name; if (n === 'papers' || n === 'grate' || n === 'pit' || n === 'wires') return; gone(i); loose.knock(s, still, i * 16, vx, vy, vz, now, scorch); dirty = true;
    if (n === 'pole' && P) for (let k = 0; k < field.n; k++) if (field.shape[k][0].name === 'wires' && !(field.flag[k] & 2) && (field.data[k * 16 + 8] === i || field.data[k * 16 + 9] === i)) gone(k);
  };
  // ── fire: leaves turn brown and fall, lamps go out. Written into the big texture, which sends only those sixteen numbers
  const burnt = new Map<number, number>(); let whole = true; tObj.onUpdate = () => { whole = false; };
  const dusted = new Map<number, number>(), waiting: number[] = [], cells = new Uint16Array(512), leafy = (i: number): boolean => !!field && ((field.flag[i] & 1) > 0 || /^(shrub|hedge)/.test(field.shape[i][0].name));
  const paint = (i: number): void => { if (!field) return; const k = i * 16, d = field.data, h = burnt.get(i) ?? 0, q = (dusted.get(i) ?? 0) * (1 - h) * (/palm/.test(field.shape[i][0].name) ? 0.25 : 1); still[k + 8] = d[k + 8] * (1 - 0.25 * h) * (1 + 2.0 * q); still[k + 9] = d[k + 9] * (1 - 0.70 * h) * (1 + 0.45 * q); still[k + 10] = d[k + 10] * (1 - 0.62 * h) * (1 + 3.6 * q); if (field.flag[i] & 1) still[k + 13] = 0.45 * h; else still[k + 14] = h > 0.25 ? 0 : d[k + 14]; if (!whole) tObj.addUpdateRange(k, 16); tObj.needsUpdate = true; };
  /** What comes down as dust settles on leaves. */
  const dust = (x: number, z: number, r: number, much: number): void => { if (!field) return; const n = Math.ceil(r / CELL); for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) { const list = tall.get(key(x + a * CELL, z + b * CELL)); if (!list) continue; for (const i of list) { if (!leafy(i)) continue; const k = i * 16, d = Math.hypot(field.data[k] - x, field.data[k + 2] - z) / r, q = much * (1 - d * d) * (0.7 + 0.3 * field.data[k + 11]), was = dusted.get(i) ?? 0; if (q <= was + 0.08) continue; dusted.set(i, q); waiting.push(i); } } };
  const scorch = (x: number, y: number, z: number, r: number, hot: number, now: number): void => {
    if (!field || y > r + 8) return; const f = field, n = Math.ceil(r / CELL); let fly = 3; for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) { const list = tall.get(key(x + a * CELL, z + b * CELL)); if (!list) continue; for (const i of list) { const k = i * 16, d = Math.hypot(f.data[k] - x, f.data[k + 2] - z), h = Math.min(1, hot * 1.3 * (1 - d / r)); if (f.flag[i] & 2 || h <= 0.05 + (burnt.get(i) ?? 0)) continue; burnt.set(i, h); paint(i); if (h > 0.3 && fly > 0 && f.flag[i] & 1) { fly--; loose.swarm(f.data[k], f.data[k + 1] + 5 * f.data[k + 3], f.data[k + 2], (f.data[k] - x) * 0.4, 3, (f.data[k + 2] - z) * 0.4, 3, 0, f.data[k + 15], now, 1); } } }
  };
  /** Everything loose within r metres of (x, z) goes. */
  const sweep = (x: number, y: number, z: number, r: number, vx: number, vy: number, vz: number, burst: number, now: number, most: number): void => {
    if (!field) return; const f = field, n = Math.ceil(r / CELL); let left = most; for (let a = -n; a <= n && left > 0; a++) for (let b = -n; b <= n && left > 0; b++) { const list = grid.get(key(x + a * CELL, z + b * CELL)); if (!list) continue; for (const i of list) { if (f.flag[i] & 2) continue; const k = i * 16, dx = f.data[k] - x, dz = f.data[k + 2] - z, d = Math.hypot(dx, dz); if (d > r || y > f.data[k + 1] + 6 || (burst && f.flag[i] & 1 && d > r * 0.45)) continue; const q = burst ? burst * (1 - (0.7 * d) / r) : 0, u = q / Math.max(0.6, d); fell(i, vx + dx * u, vy + q * 0.6, vz + dz * u, now, burst ? 0.6 * (1 - d / r) : 0); if (--left <= 0) break; } }
  };
  const set = (q: Quality): void => { draw.quality(q); U.uHard.value = q.tier === 'low' ? 1 : 0; }; set(quality);
  const reset = (): void => { for (const i of hidden) draw.hide(i, false); hidden.length = 0; { const all = [...burnt.keys(), ...dusted.keys()]; burnt.clear(); dusted.clear(); waiting.length = 0; cells.fill(0); for (const i of all) paint(i); } loose.reset(); odd.reset(); for (const p of U.uPush.value) p.x = 0; U.uQuake.value = 0; dirty = true; };
  return {
    object: draw.object, setQuality: set, reset,
    *load(l) {
      place = null; draw.clear(); reset(); for (const m of draw.movers) if (m) m.on = false; const p = yield* plan(l, store); yield; still.set(p.field.data); whole = true; tObj.clearUpdateRanges(); tObj.needsUpdate = true; yield; yield* draw.take(p.field); yield* walls.load(l); grid = new Map(); for (const i of p.loose) { const k = key(p.field.data[i * 16], p.field.data[i * 16 + 2]), g = grid.get(k); if (g) g.push(i); else grid.set(k, [i]); }
      yield; tall = new Map(); for (let i = 0; i < p.field.n; i++) { const k = i * 16, x = p.field.data[k], z = p.field.data[k + 2]; if (Math.abs(x) > 560 || Math.abs(z) > 560 || !(p.field.flag[i] & 1 || p.field.data[k + 14] > 0)) continue; const q = key(x, z), g = tall.get(q); if (g) g.push(i); else tall.set(q, [i]); if (i % 4096 === 4095) yield; }
      yield; place = l; P = p; field = p.field; U.uName.value = (Math.max(0, ['paris', 'cern', 'tokyo'].indexOf(l.def.id) + 1) * 81) / 512; /* the names on the street signs: tools/street/surf.py */ planted.of = l; planted.field = field; odd.load(l); dirty = true; yield; learn(field);
    },
    onEvents(events) {
      if (!P) return; for (const e of events as readonly SimEvent[]) switch (e.t) {
        case 'prop': fell(P.props[e.id], e.vel[0], e.vel[1], e.vel[2], LIGHT.uTime.value, 0); break;
        case 'explosion': { if (e.kind === 'fuel' || e.kind === 'satellite') break; const B = U.uBlast.value[wave], r = Math.min(30, e.radius * 0.7); B.set(e.pos[0], e.pos[1], e.pos[2], 0); U.uPush.value[wave].x = Math.min(5, 0.4 + e.radius * 0.07); wave = (wave + 1) & 3; if (e.pos[1] < r + 6) sweep(e.pos[0], 0, e.pos[2], r, 0, 0, 0, 8 + 7 * Math.min(2, e.power), LIGHT.uTime.value, 18); scorch(e.pos[0], e.pos[1], e.pos[2], Math.min(46, 6 + e.radius), 0.6 + 0.3 * Math.min(1.5, e.power), LIGHT.uTime.value); break; }
        case 'ignite': scorch(e.pos[0], e.pos[1], e.pos[2], e.radius * 1.5 + 5, 0.9, LIGHT.uTime.value); break;
        case 'clusterEnd': dust(e.pos[0], e.pos[2], 26, 0.9); break;
        case 'clusterHit': if (e.pos[1] < 40 && e.crushed > 1) dust(e.pos[0], e.pos[2], 14 + Math.min(16, e.crushed), 0.8); break;
        case 'cell': { const q = place?.structures[e.s]; if (q && q.y < 4 && q.cells > 7 && ++cells[e.s & 511] === Math.ceil(q.cells * 0.4)) dust(q.x, q.z, Math.hypot(q.nx * q.sx, q.nz * q.sz) / 2 + Math.min(34, 8 + q.ny * q.sy * 0.3), 1); break; }
        case 'airborne': odd.down(e); break;
        case 'visitor': odd.hit(e.id); break;
        case 'biped': odd.leave(e.yaw); break;
      }
    },
    update(f: FrameCtx) {
      const on = !!place && f.phase !== 'orbit' && (f.sim.world ?? 'city') === 'city'; draw.object.visible = on; if (!on || !P || !field) return; const { sim } = f, now = LIGHT.uTime.value; eye.setFromMatrixPosition(f.camera.matrixWorld); { const q = sim.rocket.quat, p = sim.rocket.pos, near = Math.hypot(p[0] - f.focus.x, p[2] - f.focus.z) < 14 && sim.sinceImpact >= 0; U.uSeen.value.set(near ? p[0] : f.focus.x, 1, near ? p[2] : f.focus.z); U.uSpan.value.set(2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] * q[0] + q[1] * q[1])).multiplyScalar(near ? 11 : 0); }
      for (let i = 0; i < 4; i++) { const w = U.uBlast.value[i], p = U.uPush.value[i]; if (p.x > 0) { w.w += f.dt; if (w.w > 9) p.x = 0; } } U.uQuake.value = sim.quake ?? 0; U.uWind.value.z = 0.5 + 0.12 * Math.sin(now * 0.13) + 0.3 * LIGHT.uAir.value.w;
      { const c = (sim.time - SIM_DT * (1 - f.alpha) + 8) % 8, S = U.uSig.value; for (let k = 0; k < 2; k++) { const t = (c + k * 4) % 8; S[k * 3] = t > 4 ? 1 : 0; S[k * 3 + 1] = t > 3.15 && t <= 4 ? 1 : 0; S[k * 3 + 2] = t <= 3.15 ? 1 : 0; } }
      // what flies along the pavement takes the small things with it
      const r = sim.rocket, v = r.vel; if (r.live && r.pos[1] < 9) sweep(r.pos[0], Math.max(0, r.pos[1] - 3), r.pos[2], REACH + 1.5, v[0] * 0.5, 3, v[2] * 0.5, 0, now, 12);
      const B = sim.bodies, n = B.length; for (let i = turn++ % 3; i < n; i += 3) { const b = B[i]; if (b.asleep || b.hidden || b.pos[1] > 4) continue; const q = b.vel, s = q[0] * q[0] + q[2] * q[2]; if (s < 9) continue; sweep(b.pos[0], Math.max(0, b.pos[1] - 2), b.pos[2], Math.min(4, b.hz * 0.6 + 0.5), q[0] * 0.8, 2, q[2] * 0.8, 0, now, 4); }
      for (let i = 0; i < 8 && waiting.length; i++) paint(waiting.pop()!);
      loose.update(f.dt, now); if (odd.update(f) || loose.awake) dirty = true; if (dirty) { tDyn.needsUpdate = true; dirty = false; }
    },
  };
}
