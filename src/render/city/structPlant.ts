/**
 * The round things: cooling towers, the containment dome, the grain silo, brick stacks and burst tanks. They are surfaces of revolution cut into one patch per
 * cell and baked into a single mesh that runs through the kit program, so a patch falls, tears and scorches with its cell like every other part.
 */
import * as THREE from 'three';
import type { CityLayout, StructureDef, Vec3 } from '../../types.ts';
import type { Rng } from '../../sim/rng.ts';
import { cellIndex } from '../../sim/city.ts';
import type { Add, Beam } from './structKit.ts';
import { FLAG, KIND } from './structMaterials.ts';
import { artSign, ROW_SIGNS } from './structTextures.ts';

const TAU = Math.PI * 2, WARM: Vec3 = [1, 0.62, 0.3], STEEL: Vec3 = [0.42, 0.43, 0.44], DARK: Vec3 = [0.07, 0.07, 0.075], RED: Vec3 = [1, 0.06, 0.03], PALE: Vec3 = [0.52, 0.51, 0.48];
const sign = (t: (typeof ROW_SIGNS)[number]): number => ROW_SIGNS.indexOf(t);
/** Radius of a cooling tower at height y. */
export function towerRadius(s: StructureDef, y: number): number { const R = (s.nx * s.sx) / 2 - 0.2, H = s.ny * s.sy, t = 0.61, yt = 0.76 * H, b = yt / Math.sqrt(1 / (t * t) - 1); return R * t * Math.sqrt(1 + ((y - yt) / b) ** 2); }

export class ShellMesh {
  private a = { position: [] as number[], normal: [] as number[], aVk: [] as number[], kPos: [] as number[], kScl: [] as number[], kRot: [] as number[], kCol: [] as number[], kVel: [] as number[], aEdge: [] as number[] }; private inf: number[] = []; private index: number[] = [];
  /**
   * Patch of a surface of revolution. at(v) gives radius and height for v 0..1 from bottom to top; a0..a1 is the angle (0 = +z, towards +x). sides = the faces across which the neighbours in angle lie.
   * R = radius the shader unrolls the wall with, H = nominal height of the whole thing.
   */
  patch(s: StructureDef, cell: number, kind: number, tint: Vec3, R: number, H: number, a0: number, a1: number, nu: number, nv: number, at: (v: number) => [number, number], sides: [number, number] = [7, 7], flags = 0): void {
    const b = this.inf.length / 4, y0 = at(0)[1], y1 = at(1)[1];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const v = j / nv, u = i / nu, [r, y] = at(v), [r2, y2] = at(Math.min(1, v + 0.01)), [r3, y3] = at(Math.max(0, v - 0.01)), a = a0 + (a1 - a0) * u, dr = r2 - r3, dy = y2 - y3, l = Math.hypot(dr, dy) || 1;
      this.push(s, cell, kind, tint, R, H, flags | FLAG.shell | (sides[0] << 8) | (sides[1] << 11), [Math.sin(a) * r, y, Math.cos(a) * r], [(Math.sin(a) * dy) / l, -dr / l, (Math.cos(a) * dy) / l], [(a - a0) * r, (a1 - a) * r, y - y0, y1 - y]);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const p = b + j * (nu + 1) + i, q = p + nu + 1; this.index.push(p, p + 1, q + 1, p, q + 1, q); }
  }
  private push(s: StructureDef, cell: number, kind: number, c: Vec3, R: number, H: number, flags: number, p: Vec3, n: Vec3, e: number[]): void {
    const a = this.a; a.position.push(...p); a.normal.push(...n); a.aVk.push(1, 1, 1, 255); a.kPos.push(s.x, s.y, s.z); a.kScl.push(1, 1, 1); a.kRot.push(0, Math.sin(s.yaw / 2), 0, Math.cos(s.yaw / 2)); a.kCol.push(c[0], c[1], c[2], R); a.kVel.push(0, H, 0, 0); a.aEdge.push(...e); this.inf.push(cell, kind, flags | FLAG.keep, ((s.id * 131) & 0xffff) + s.id * 65536);
  }
  /** What a tank looks like afterwards: a jagged collar with the wall peeled outwards in long curls. */
  burst(s: StructureDef, cell: number, R: number, h: number, c: Vec3, r: Rng): void {
    const n = 11, w = TAU / n, fl = FLAG.whenDead | FLAG.shell | (7 << 8) | (7 << 11); this.patch(s, cell, KIND.burst, c, R, h, 0, TAU, 22, 1, (v) => [R, v * h * 0.17], [7, 7], FLAG.whenDead);
    for (let k = 0; k < n; k++) {
      const L = h * r.range(0.25, 1.05), seg = 5, a = (k + 0.5) * w, curl = r.range(0.35, 1.5), b = this.inf.length / 4, twist = r.range(-0.25, 0.25); let rr = R, y = h * 0.16, tilt = r.range(-0.1, 0.35);
      for (let j = 0; j <= seg; j++) {
        const t = j / seg, half = w * 0.5 * (1 - t * t * r.range(0.35, 0.8)); for (const e of [-1, 1]) { const q = a + e * half + twist * t; this.push(s, cell, KIND.burst, c, R, h, fl, [Math.sin(q) * rr, y, Math.cos(q) * rr], [Math.sin(q) * Math.cos(tilt), -Math.sin(tilt), Math.cos(q) * Math.cos(tilt)], [9, 9, 9, 9]); }
        rr += Math.sin(tilt) * (L / seg); y = Math.max(0.3, y + Math.cos(tilt) * (L / seg)); tilt += (curl * 2.2) / seg;
      }
      for (let j = 0; j < seg; j++) { const p = b + j * 2; this.index.push(p, p + 1, p + 3, p, p + 3, p + 2); }
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), size: Record<string, number> = { position: 3, normal: 3, kPos: 3, kScl: 3 }; for (const [k, v] of Object.entries(this.a)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, size[k] ?? 4));
    g.setAttribute('kInf', new THREE.BufferAttribute(new Uint32Array(this.inf), 4)); g.setIndex(this.index); return g;
  }
}

/** Cells around the axis: which slice of the circle each one owns. 1, 2 or 3 cells wide gives 1, 4 or 8 slices. */
function slices(s: StructureDef): { ix: number; iz: number; a: number; w: number; sides: [number, number] }[] {
  if (s.nx < 2) return [{ ix: 0, iz: 0, a: 0, w: TAU, sides: [7, 7] }];
  const ring = s.nx === 2 ? [[1, 1], [1, 0], [0, 0], [0, 1]] : [[1, 2], [2, 2], [2, 1], [2, 0], [1, 0], [0, 0], [0, 1], [0, 2]], n = ring.length, off = s.nx === 2 ? 0.5 : 0;
  const face = (p: number[], q: number[]): number => (q[0] > p[0] ? 0 : q[0] < p[0] ? 1 : q[1] > p[1] ? 4 : 5);
  return ring.map((p, k) => ({ ix: p[0], iz: p[1], a: ((k + off) / n) * TAU, w: TAU / n, sides: [face(p, ring[(k + n - 1) % n]), face(p, ring[(k + 1) % n])] }));
}

interface Tools { add: Add; beam: Beam; at: (ix: number, iy: number, iz: number) => void; layout: CityLayout }
/** Everything for one shell structure: its patches and the parts bolted to them. */
export function plant(s: StructureDef, m: ShellMesh, k: Tools): void { (s.style === 'cooling' ? cooling : s.style === 'dome' ? dome : s.style === 'silo' ? silo : stack)(s, m, k); }

function cooling(s: StructureDef, m: ShellMesh, { add, beam, at }: Tools): void {
  const H = s.ny * s.sy, foot = 4.6, R = towerRadius(s, 0), c = s.tint, rad = (y: number) => towerRadius(s, y);
  for (const q of slices(s)) {
    const a0 = q.a - q.w / 2, a1 = q.a + q.w / 2;
    for (let iy = 0; iy < s.ny; iy++) {
      const y0 = iy ? iy * s.sy : foot, y1 = (iy + 1) * s.sy, top = iy === s.ny - 1; m.patch(s, s.cell0 + cellIndex(s, q.ix, iy, q.iz), KIND.tower, c, 9.6, H, a0, a1, 4, 2, (v) => [rad(y0 + (y1 - y0) * v), y0 + (y1 - y0) * v], q.sides);
      if (top) { const rt = rad(H); m.patch(s, s.cell0 + cellIndex(s, q.ix, iy, q.iz), KIND.tower, c, 9.6, H, a0, a1, 4, 4, (v) => (v < 0.3 ? [rt - 0.1 + v * 3, H - 1.6] : v < 0.8 ? [rt + 0.75, H - 1.6 + (v - 0.3) * 4] : [rt + 0.75 - (v - 0.8) * 5.5, H + 0.4]), q.sides); }
      at(q.ix, iy, q.iz);
      if (top) { const rt = rad(H) + 0.5; for (const e of [-0.25, 0.25]) add(Math.sin(q.a + e * q.w * 2) * rt, H + 0.9, Math.cos(q.a + e * q.w * 2) * rt, 0.6, 0.6, 0.6, KIND.beacon, RED, { aux: 36, flags: FLAG.beacon }); }
      if (iy === 0) { // inlet: raking columns over a lit basin
        const n = 4, r0 = R + 0.9, r1 = rad(foot) + 0.05; for (let i = 0; i < n; i++) { const b = a0 + ((i + 0.5) / n) * q.w, d = q.w / n / 2; for (const e of [-1, 1]) beam(Math.sin(b) * r0, 0, Math.cos(b) * r0, Math.sin(b + e * d) * r1, foot + 0.4, Math.cos(b + e * d) * r1, 0.62, KIND.concrete, PALE); }
        add(Math.sin(q.a) * (R + 1.2), 0.55, Math.cos(q.a) * (R + 1.2), (R + 1.4) * q.w * 0.98, 1.1, 0.5, KIND.concrete, [0.40, 0.39, 0.36], { yaw: q.a }); add(Math.sin(q.a) * (R - 3.6), 2.3, Math.cos(q.a) * (R - 3.6), (R - 3.4) * q.w, 4.4, 0.2, KIND.louvre, [0.20, 0.23, 0.22], { yaw: q.a });
        add(Math.sin(q.a) * (R - 2.6), 4.3, Math.cos(q.a) * (R - 2.6), 3.2, 0.12, 0.4, KIND.light, [0.75, 0.95, 1], { aux: 7, yaw: q.a });
      }
    }
  }
  for (let iy = 0; iy < s.ny; iy++) { at(2, iy, 1); const y0 = iy ? iy * s.sy : 0.4, y1 = (iy + 1) * s.sy, x0 = rad(y0) + 0.5, x1 = rad(y1) + 0.5; beam(x0, y0, 0, x1, y1, 0, 0.75, KIND.rail, STEEL); if (iy % 2) add(x1 + 0.2, y1 - 0.4, 0, 1.6, 0.12, 2.2, KIND.metal, STEEL); }
}
function dome(s: StructureDef, m: ShellMesh, { add, beam, at, layout }: Tools): void {
  const R = (s.nx * s.sx) / 2 - 0.55, H = s.ny * s.sy, wall = H * 0.52, c = s.tint, cell = (iy: number, q: { ix: number; iz: number }) => s.cell0 + cellIndex(s, q.ix, iy, q.iz), P = (a: number, d: number): [number, number] => [Math.sin(a) * d, Math.cos(a) * d];
  const at_ = (a: number, iy: number): void => { at(Math.sin(a) >= 0 ? 1 : 0, iy, Math.cos(a) >= 0 ? 1 : 0); };
  for (const q of slices(s)) for (let iy = 0; iy < s.ny; iy++) {
    const y0 = iy * s.sy, y1 = (iy + 1) * s.sy, low = y1 <= wall + 0.01, prof = (y: number): [number, number] => (y <= wall ? [R, y] : [R * Math.sqrt(Math.max(0, 1 - ((y - wall) / (H - wall)) ** 2)), y]);
    m.patch(s, cell(iy, q), KIND.dome, c, R, H, q.a - q.w / 2, q.a + q.w / 2, 8, low ? 1 : 8, (v) => { if (low) return prof(y0 + (y1 - y0) * v); const t = v * v * (3 - 2 * v) * 0.35 + v * 0.65, a = t * Math.PI * 0.5, e = Math.max(y0, wall); return v === 0 ? [R, y0] : [R * Math.cos(a), e + (y1 - e) * Math.sin(a)]; }, q.sides);
  }
  for (let i = 0; i < 24; i++) { const a = ((i + 0.5) / 24) * TAU, [x, z] = P(a, R + 0.2); at_(a, 1); add(x, wall + 0.2, z, (TAU * (R + 0.7)) / 24, 1.0, 0.9, KIND.concrete, [0.62, 0.61, 0.57], { yaw: a }); if (i % 4 === 1) { const [p, w] = P(a, R + 0.45); at_(a, 0); add(p, wall / 2, w, 1.9, wall, 0.9, KIND.concrete, [0.60, 0.59, 0.55], { yaw: a }); } if (i % 6 === 3) { const [p, w] = P(a, R + 0.75); at_(a, 1); add(p, wall + 1.0, w, 0.5, 0.45, 0.5, KIND.beacon, RED, { aux: 30, flags: FLAG.beacon }); } }
  // the front door, facing the approach: an airlock the size of a bus, and the sign nobody reads
  at(1, 0, 1); add(0, 3.1, R + 1.2, 5.2, 4.4, 5.2, KIND.tank, [0.55, 0.57, 0.58], { shape: 'cyl', pitch: Math.PI / 2, aux: 1 }); add(0, 3.1, R + 3.4, 5.9, 0.5, 5.9, KIND.metal, [0.62, 0.45, 0.04], { shape: 'cyl', pitch: Math.PI / 2 }); add(0, 3.1, R + 3.72, 3.7, 0.3, 3.7, KIND.metal, [0.35, 0.36, 0.37], { shape: 'cyl', pitch: Math.PI / 2 }); for (const q of [0, Math.PI / 2]) add(0, 3.1, R + 3.98, 2.6, 0.22, 0.2, KIND.metal, [0.7, 0.08, 0.04], { roll: q + 0.4 }); add(0, 0.4, R + 2.4, 5.6, 0.8, 4, KIND.concrete, PALE);
  add(0, 6.6, R + 0.55, 2.4, 2.4, 0.18, KIND.sign, [1, 1, 1], { aux: 1.7, seed: artSign('trefoil') }); for (const x of [-3.6, 3.6]) { add(x, 1.0, R + 4.4, 0.5, 2, 0.5, KIND.hazard, [1, 1, 1]); add(x, 2.3, R + 4.4, 0.42, 0.42, 0.42, KIND.beacon, [1, 0.5, 0.05], { aux: 32, flags: FLAG.beacon }); }
  for (const x of [-R * 0.62, R * 0.62]) { add(x, 6, R + 3.2, 0.35, 12, 0.35, KIND.metal, DARK); beam(x, 9.8, R + 3.2, x, 4, R * 0.8, 0.24, KIND.metal, DARK); } add(0, 11.6, R + 3.2, 15.2, 3.8, 0.5, KIND.sign, [1, 1, 1], { aux: 4, seed: sign('FISSION-ISH') });
  // steam lines to the turbine hall, wherever that is
  const hall = layout.structures.find((q) => q.name === 'Turbine Hall');
  if (hall) { const dx = hall.x - s.x, side = Math.sign(dx), x0 = side * (R - 0.4), x1 = dx - (side * hall.nx * hall.sx) / 2; at(side > 0 ? 1 : 0, 0, 0); for (const [z, y] of [[-3.4, 6.6], [-6.2, 6.6], [-4.8, 8.6]] as const) { const e = side * Math.sqrt(Math.max(0, R * R - z * z)) - side * 0.4; beamPipe(add, e, y, z, x1, 1.25, [0.60, 0.61, 0.60]); } for (const t of [0.4, 0.8]) { const x = x0 + (x1 - x0) * t; add(x, 3, -4.8, 0.5, 6, 0.5, KIND.metal, STEEL); add(x, 5.8, -4.8, 0.4, 0.4, 5, KIND.metal, STEEL); } }
  // vent stack, and what is inside: always there, only ever seen once
  at(0, 0, 0); const [vx, vz] = P(-2.4, R + 1.6); add(vx, 13, vz, 1.3, 26, 1.3, KIND.concrete, [0.62, 0.60, 0.56], { shape: 'cyl', flags: FLAG.keep }); add(vx, 24.4, vz, 1.36, 1.4, 1.36, KIND.plain, [0.5, 0.05, 0.03], { shape: 'cyl' }); add(vx, 26.4, vz, 0.5, 0.5, 0.5, KIND.beacon, RED, { aux: 34, flags: FLAG.beacon });
  const F = FLAG.free | FLAG.keep; add(0, 3.6, 0, 6.4, 7.2, 6.4, KIND.metal, [0.20, 0.19, 0.18], { shape: 'cyl', flags: F }); add(0, 7.3, 0, 5.4, 0.5, 5.4, KIND.core, [1, 1, 1], { shape: 'cyl', flags: F }); for (let i = 0; i < 4; i++) { const a = 0.8 + (i * TAU) / 4, [x, z] = P(a, 6.2); add(x, 3.2, z, 2.4, 6.4, 2.4, KIND.metal, [0.34, 0.33, 0.31], { shape: 'cyl', flags: F }); beam(x, 5.4, z, 0, 5.4, 0, 0.9, KIND.metal, STEEL, F); }
}
/** Horizontal pipe along x from x0 to x1. */
const beamPipe = (add: Add, x0: number, y: number, z: number, x1: number, d: number, c: Vec3): void => add((x0 + x1) / 2, y, z, d, Math.abs(x1 - x0), d, KIND.metal, c, { shape: 'cyl', roll: Math.PI / 2 });

function silo(s: StructureDef, m: ShellMesh, { add, beam, at }: Tools): void {
  const R = (s.nx * s.sx) / 2 - 0.1, H = s.ny * s.sy, wall = H * 0.86, c: Vec3 = [0.60, 0.62, 0.61], P = (a: number, d: number): [number, number] => [Math.sin(a) * d, Math.cos(a) * d];
  for (let iy = 0; iy < s.ny; iy++) { const y0 = iy * s.sy, y1 = Math.min(wall, (iy + 1) * s.sy); m.patch(s, s.cell0 + iy, KIND.silo, c, R, wall, 0, TAU, 40, 1, (v) => [R, y0 + (y1 - y0) * v]); }
  at(0, s.ny - 1, 0); m.patch(s, s.cell0 + s.ny - 1, KIND.silo, c, R, wall, 0, TAU, 40, 1, (v) => [R + 0.55 - v * 0.7, wall + 0.05 + v * 0.35]); m.patch(s, s.cell0 + s.ny - 1, KIND.silo, c, R, wall, 0, TAU, 40, 3, (v) => [(R + 0.1) * (1 - v) + 0.02, wall + 0.4 + v * H * 0.17]); // eight petals, hinged at the eaves
  for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * TAU, [x, z] = P(a, R + 0.35); add(x, wall + 0.25, z, 2.6, 0.9, 0.9, KIND.metal, [0.16, 0.16, 0.17], { yaw: a }); const [p, q] = P(a, R + 0.45); add(p, wall - 2.4, q, 0.7, 4.4, 0.7, KIND.metal, [0.55, 0.42, 0.05], { shape: 'cyl' }); add(p, wall - 5, q, 1.3, 1, 1, KIND.metal, DARK, { yaw: a }); }
  // Grain silos need lamps. All of them.
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, [x, z] = P(a, R + 0.7); add(x, wall + 1.0, z, 0.42, 0.42, 0.42, KIND.beacon, i % 2 ? RED : [1, 0.45, 0.04], { aux: 34, flags: FLAG.beacon, seed: i * 5 }); }
  for (let i = 0; i < 8; i++) for (const t of [0.35, 0.68]) { const a = ((i + 0.5) / 8) * TAU, [x, z] = P(a, R * (1 - t)); add(x, wall + 0.75 + t * H * 0.17, z, 0.34, 0.34, 0.34, KIND.beacon, RED, { aux: 30, flags: FLAG.beacon, seed: i * 3 + t * 40 }); } add(0, wall + 0.9 + H * 0.17, 0, 0.7, 0.7, 0.7, KIND.beacon, RED, { aux: 44, flags: FLAG.beacon });
  for (let iy = 0; iy < 3; iy++) { at(0, iy, 0); for (let i = 0; i < 40; i++) { if (i % 10 === 0 && iy) continue; const a = (i / 40) * TAU, [x, z] = P(a, R + 0.16); if (i % 5 === 0) add(x, iy * s.sy + s.sy / 2 + 1.2, z, 0.34, s.sy - 0.1, 0.3, KIND.metal, [0.36, 0.37, 0.37], { yaw: a }); } }
  at(0, 0, 0); const door = 0.95, [dx, dz] = P(door, R + 0.25); add(dx, 2.1, dz, 3.6, 4.2, 1.1, KIND.hazard, [1, 1, 1], { yaw: door }); const [ex, ez] = P(door, R + 0.85); add(ex, 2, ez, 2.7, 3.6, 0.3, KIND.metal, [0.30, 0.31, 0.32], { yaw: door }); const [fx, fz] = P(door, R + 1.12); for (const q of [0, 1.05, 2.1]) add(fx, 2.1, fz, 1.5, 0.14, 0.14, KIND.metal, [0.7, 0.07, 0.03], { yaw: door, roll: q }); add(ex, 4.7, ez, 2.2, 0.4, 0.5, KIND.light, RED, { aux: 14, yaw: door });
  for (const a of [door - 0.42, door + 0.42, door - 0.62, door + 0.62]) { const [x, z] = P(a, R + 2.6); add(x, 0.7, z, 0.5, 1.4, 0.5, KIND.hazard, [1, 1, 1], { yaw: a }); }
  for (const a of [-0.8, 0.8]) { const [x, z] = P(a, R + 6); add(x, 0.8, z, 1, 1.6, 1, KIND.concrete, PALE); add(x, 1.9, z, 1.5, 0.9, 0.6, KIND.light, WARM, { aux: 16, yaw: a, pitch: 0.5 }); } // floodlit plaque
  const [lx, lz] = P(-1.9, R + 0.5); for (let iy = 0; iy < s.ny; iy++) { at(0, iy, 0); add(lx, iy * s.sy + s.sy / 2, lz, 0.9, s.sy, 0.9, KIND.rail, STEEL, { yaw: -1.9 }); }
  at(0, 0, 0); beam(-R - 8, 0.5, -4, -R * 0.2, wall + 3.4, -R * 0.4, 0.9, KIND.metal, [0.5, 0.5, 0.47]); beam(-R - 5, 0, -2.2, -R - 2.6, 8.5, -2.9, 0.3, KIND.metal, DARK); beam(-R - 5, 0, -5.2, -R - 2.6, 8.5, -3.6, 0.3, KIND.metal, DARK); add(-R - 8, 1.1, -4, 3, 2.2, 3, KIND.metal, [0.16, 0.30, 0.14]); // the auger, for appearances
  add(R * 0.2, 2.2, R + 9, 6.4, 1.6, 0.2, KIND.sign, [1, 1, 1], { aux: 2.4, seed: sign('GRAIN ONLY') }); for (const x of [-2.6, 2.6]) add(R * 0.2 + x, 0.9, R + 9 - 0.2, 0.18, 1.8, 0.18, KIND.metal, DARK);
}
function stack(s: StructureDef, m: ShellMesh, { add, at }: Tools): void {
  const H = s.ny * s.sy, r0 = s.sx * 0.48, r1 = r0 * 0.66, rad = (y: number) => r0 + (r1 - r0) * (y / H), c = s.tint;
  for (let iy = 0; iy < s.ny; iy++) {
    const y0 = iy * s.sy, y1 = y0 + s.sy, top = iy === s.ny - 1; m.patch(s, s.cell0 + iy, KIND.stack, c, (r0 + r1) / 2, H, 0, TAU, 18, 1, (v) => [rad(y0 + s.sy * v), y0 + s.sy * v]); at(0, iy, 0); add(0, y0 + s.sy * 0.55, 0, rad(y0) * 2.03, 0.28, rad(y0) * 2.03, KIND.metal, [0.10, 0.09, 0.09], { shape: 'cyl' });
    if (top) { m.patch(s, s.cell0 + iy, KIND.stack, c, (r0 + r1) / 2, H, 0, TAU, 18, 4, (v) => (v < 0.4 ? [r1 + 0.02 + v * 1.1, H - 1.9 + v] : v < 0.8 ? [r1 + 0.46, H - 1.5 + (v - 0.4) * 3.75] : [r1 + 0.46 - (v - 0.8) * 4.2, H])); add(0, H - 3, r1 + 0.5, 0.45, 0.45, 0.45, KIND.beacon, RED, { aux: 30, flags: FLAG.beacon }); }
    add(rad(y1) * 0.5 + rad(y0) * 0.5 + 0.35, y0 + s.sy / 2, 0, 0.7, s.sy, 0.6, KIND.rail, STEEL, { yaw: Math.PI / 2 });
  }
  at(0, 0, 0); add(0, 0.8, 0, s.sx * 1.12, 1.6, s.sx * 1.12, KIND.brick, c); add(0, 1.75, 0, s.sx * 1.16, 0.3, s.sx * 1.16, KIND.stone, [0.5, 0.47, 0.42]);
}

/** Mouths that steam or smoke while their cell stands. For the effects. */
export interface SteamVent { struct: number; /** Global index of the top cell nearest the mouth's rim; no steam once it is gone. */ cell: number; pos: Vec3; radius: number; kind: 'steam' | 'smoke' }
export function steamVents(layout: CityLayout): SteamVent[] {
  return layout.structures.filter((s) => s.style === 'cooling' || (s.style === 'brick' && s.nx === 1 && s.nz === 1 && s.ny > 3)).map((s) => { const H = s.ny * s.sy, steam = s.style === 'cooling'; return { struct: s.id, cell: s.cell0 + cellIndex(s, s.nx >> 1, s.ny - 1, s.nz - 1), pos: [s.x, s.y + H, s.z], radius: steam ? towerRadius(s, H) : s.sx * 0.3, kind: steam ? 'steam' : 'smoke' }; });
}
