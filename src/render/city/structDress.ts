/** What sticks out of a torn building, and what lies in front of it. One look per material, each in a detailed version and a cheap one for the distance. */
import type * as THREE from 'three';
import { Matrix4, Vector3 } from 'three';
import type { Material, StructStyle } from '../../types.ts';
import { Rng } from '../../sim/rng.ts';
import { Mesher, T, type V } from './structGeo.ts';
import { KIND } from './structMaterials.ts';

type Geo = THREE.InstancedBufferGeometry;
const W = 3.75;

/** Jagged outline of a floor plate torn off along z: spans x0..x1, back edge at z=-0.5, front edge ragged up to `reach`. */
function ragged(r: Rng, x0: number, x1: number, reach: number, step: number): [number, number][] {
  const out: [number, number][] = [[x0, -0.5]], n = Math.max(2, Math.round((x1 - x0) / step)); let z = r.range(0.1, reach);
  for (let i = 0; i <= n; i++) { z += (r.range(-0.1, reach) - z) * 0.65; out.push([x0 + ((x1 - x0) * (i + (i && i < n ? r.range(-0.3, 0.3) : 0))) / n, Math.max(0.03, z)]); }
  out.push([x1, -0.5]); return out.reverse();
}
/** Plate with a flat outline standing upright in the yz plane at x (partition ends, plaster). */
const upright = (x: number, y: number, z = 0): Matrix4 => new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)).setPosition(x, y, z);

// All side pieces are authored for a 7.5 × 7.4 m two-storey face; +z points out of the building.
/** Poured concrete: plates in lumps, long rusty bars, slabs that hang by them. */
function sideConcrete(seed: number, far: boolean): Geo {
  const r = new Rng(seed), m = new Mesher(), bar = far ? 0.07 : 0.045;
  for (const y of [-3.7, 0]) {
    let x = -W;
    while (x < W - 0.3) {
      const w = Math.min(W - x, r.range(1.9, 3.8) * (far ? 1.6 : 1)), droop = r.chance(0.35) ? r.range(0.25, 0.95) : r.range(-0.03, 0.06), reach = r.range(0.5, 2.1), g = r.range(1.0, 1.4);
      m.as(KIND.broken, [g, g * 0.97, g * 0.9]).slab(ragged(r, -w / 2, w / 2, reach, far ? 2.4 : 0.95), -0.19, 0.19, T(x + w / 2, y + 0.03, 0, droop, r.range(-0.05, 0.05), r.range(-0.05, 0.05)));
      for (let b = far ? 1 : r.int(1, 3); b > 0; b--) {
        const bx = x + r.range(0.1, w - 0.1), L = r.range(0.9, 2.8), z0 = reach * 0.5, bend = r.range(-0.5, 1.5), end: V = [bx + r.range(-0.6, 0.6), y - droop * z0 - bend * L, z0 + L * (0.95 - 0.3 * Math.abs(bend))]; m.as(KIND.rebar, [2.6, 1.7, 1.2]).bar(far ? [[bx, y, z0 * 0.5], end] : [[bx, y, 0], [bx + r.range(-0.35, 0.35), y - droop * z0 - bend * L * 0.4, z0 + L * 0.6], end], bar);
        if (b === 1 && r.chance(far ? 0.3 : 0.55)) { const q = r.range(0.7, 1.5); m.as(KIND.broken, [g, g * 0.97, g * 0.9]).slab([[-q, -0.5 * q], [q * 0.8, -0.6 * q], [q, 0.4 * q], [0.1, 0.7 * q], [-0.8 * q, 0.5 * q]].reverse() as [number, number][], -0.16, 0.16, T(end[0], end[1] - q * 0.4, end[2], r.range(1.1, 1.7), r.range(-0.7, 0.7), r.range(-0.4, 0.4))); }
      }
      x += w;
    }
    if (far) continue;
    if (r.chance(0.7)) { const h = r.range(1.6, 3.2); m.as(KIND.plaster, [0.9, 0.87, 0.8]).slab([[0, 0], [r.range(0.3, 1.1), 0.2], [r.range(0.2, 0.7), h * 0.6], [r.range(0.05, 0.5), h]].reverse() as [number, number][], -0.05, 0.05, upright(r.range(-2.6, 2.6), y + 0.2)); }
    if (r.chance(0.7)) { const cx = r.range(-W, W), L = r.range(0.8, 2.6); m.as(KIND.rebar, [0.5, 0.5, 0.6]).bar([[cx, y + 3.45, -0.3], [cx + r.range(-0.3, 0.3), y + 3.3 - L, r.range(0.25, 0.7)]], 0.022); }
  }
  return m.build();
}
/** Steel-framed tower: the frame outlives the glass. Bent beams with a column still on them, thin deck, a curtain-wall panel swinging from its last anchor. */
function sideGlass(seed: number, far: boolean): Geo {
  const r = new Rng(seed), m = new Mesher(), red: V = [0.62, 0.22, 0.10], grey: V = [0.50, 0.50, 0.49];
  for (const y of [-3.7, 0]) m.as(KIND.broken, [1.1, 1.08, 1.0]).slab(ragged(r, -W, W, 1.3, far ? 3.7 : 1.2), -0.08, 0.08, T(0, y + 0.03, 0, r.range(0, 0.16)));
  const tips: V[] = [];
  for (const y of [-0.4, 3.35]) for (const x of far ? [-3.5, 3.5] : [-3.5, 0, 3.5]) {
    if (r.chance(0.18)) continue; const L = r.range(1.8, 5.6), sag = r.range(0.0, 0.55), sw = r.range(-0.5, 0.5), tip: V = [x + sw * 1.6, y - sag * L, L]; tips.push(tip); m.as(KIND.metal, red).tube(far ? [[x, y, -0.5], tip] : [[x, y, -0.5], [x + sw * 0.35, y - sag * L * 0.2, L * 0.5], tip], 0.12, 0.24);
    if (r.chance(0.55)) { const d = r.range(1.2, 3.4), up = r.chance(0.3) ? 1 : -1; m.as(KIND.metal, grey).tube([[tip[0], tip[1] - up * 0.3, tip[2] - 0.2], [tip[0] + r.range(-0.7, 0.7), tip[1] + up * d, tip[2] + r.range(-0.3, 0.9)]], 0.16); }
  }
  for (let i = 0; i + 1 < tips.length; i += 2) if (r.chance(0.6)) m.as(KIND.metal, red).bar([tips[i], tips[i + 1]], 0.14);
  for (let i = 0; i < (far ? 1 : 2); i++) { // panel: frame, two thirds of the panes gone, the rest white
    const w = r.range(1.4, 2.0), M = T(r.range(-2.4, 2.4), r.range(-0.8, 3.0), r.range(0.5, 1.8), r.range(-0.7, 0.3), r.range(-0.9, 0.9), r.range(-0.35, 0.35)), at = (x: number, y: number): V => { const q = new Vector3(x, y - 1.8, 0).applyMatrix4(M); return [q.x, q.y, q.z]; };
    m.as(KIND.metal, [0.62, 0.62, 0.62]); for (const x of [-w, 0, w]) m.bar([at(x, -1.8), at(x, 1.8)], 0.06); for (const y of [-1.8, 0.1, 1.8]) m.bar([at(-w, y), at(w, y)], 0.05);
    m.as(KIND.pane); for (const [x0, y0] of [[-w, 0.1], [0, 0.1], [-w, -1.8]] as const) if (r.chance(0.6)) m.poly([at(x0, y0), at(x0 + w, y0), at(x0 + w, y0 + r.range(0.5, 1.7)), at(x0 + w * 0.4, y0 + 1.7), at(x0, y0 + 1.7)]);
  }
  if (!far) for (let i = 0; i < 4; i++) { const x = r.range(-W, W), y = r.pick([3.2, -0.6]), L = r.range(0.9, 2.8); m.as(KIND.rebar, [0.5, 0.5, 0.6]).bar([[x, y, 0.1], [x + r.range(-0.5, 0.5), y - L, r.range(0.4, 1.1)]], 0.025); }
  return m.build();
}
/** One stub of brick wall in the yz plane, its free edge toothed course by course. */
function brickEnd(m: Mesher, r: Rng, x: number, y0: number, h: number, far: boolean): void {
  const step = far ? 1.24 : 0.51; let reach = r.range(0.5, 1.6); m.as(KIND.brick, [1.25, 1.15, 1.1]);
  for (let y = y0; y < y0 + h - 0.2; y += step) { reach = Math.max(0.2, Math.min(2.4, reach + r.range(-0.9, 0.9))); const q = Math.round(reach / 0.25) * 0.25, t = 0.19, a: V = [x - t, y, -0.4], b = y + step; m.poly([[x + t, y, q], [x + t, y, a[2]], [x + t, b, a[2]], [x + t, b, q]]); m.poly([a, [x - t, y, q], [x - t, b, q], [x - t, b, a[2]]]); m.poly([[x - t, y, q], [x + t, y, q], [x + t, b, q], [x - t, b, q]]); m.poly([[x - t, b, a[2]], [x - t, b, q], [x + t, b, q], [x + t, b, a[2]]]); }
}
/** Walk-up: brick teeth, timber joists snapped like biscuits, floorboards, laths. */
function sideBrick(seed: number, far: boolean): Geo {
  const r = new Rng(seed), m = new Mesher(); brickEnd(m, r, -W + 0.2, -3.7, 7.4, far); if (!far || r.chance(0.5)) brickEnd(m, r, W - 0.2, -3.7, r.range(2.5, 7.4), far);
  joists(m, r, far, [-0.2, 3.5]); return m.build();
}
function joists(m: Mesher, r: Rng, far: boolean, ys: number[]): void {
  for (const y of ys) {
    for (let x = -3.3; x < 3.4; x += far ? 1.7 : 0.83) { const L = r.range(0.4, 2.7), sag = r.chance(0.3) ? r.range(0.3, 1.1) : r.range(0, 0.12), g = r.range(0.8, 1.25), e: V = [x + r.range(-0.15, 0.15), y - sag * L, L]; m.as(KIND.timber, [g, g, g]); if (far) m.bar([[x, y, -0.3], e], 0.13); else m.tube([[x, y, -0.3], [e[0], e[1], e[2] * 0.8], [e[0], e[1] + 0.05, e[2]]], 0.05, 0.14); }
    for (let i = far ? 1 : 3; i > 0; i--) { const w = r.range(1, 2.2), x = r.range(-W, W - w), g = r.range(0.75, 1.1); m.as(KIND.timber, [g, g * 0.95, g * 0.9]).slab(ragged(r, x, x + w, 1.7, 0.7), 0.17, 0.21, T(0, y, 0, r.range(0, 0.2))); }
  }
}
/** Light timber: studs, plywood, plasterboard and a lot of pink wool. */
function sideWood(seed: number, far: boolean): Geo {
  const r = new Rng(seed), m = new Mesher(); joists(m, r, far, [3.4]);
  for (const y of [-3.7, 0]) for (let x = -3.6; x < 3.7; x += far ? 2.4 : 1.2) { const h = r.range(0.7, 3.3), g = r.range(0.85, 1.3), top = r.chance(0.35), y0 = top ? y + 3.4 : y; m.as(KIND.timber, [g, g, g]).tube([[x, y0, r.range(-0.1, 0.4)], [x + r.range(-0.3, 0.3), y0 + (top ? -h : h), r.range(0.0, 1.1)]], 0.06, 0.09); }
  for (let i = far ? 2 : 6; i > 0; i--) { const pink = i % 3 === 0, w = r.range(0.6, 1.3), h = r.range(0.9, 2.2), x = r.range(-3, 3), y = r.range(-3, 2), z = r.range(0.1, 0.6), M = T(x, y, z, r.range(-0.5, 0.5), r.range(-0.7, 0.7), r.range(-0.4, 0.4)), v = (a: number, b: number): V => { const q = new Vector3(a, b, 0).applyMatrix4(M); return [q.x, q.y, q.z]; }; if (pink) m.as(KIND.plaster, [1.35, 0.55, 0.62]); else if (i % 3 === 1) m.as(KIND.plaster, [1.1, 1.07, 1.0]); else m.as(KIND.timber, [1.1, 1.1, 1.1]); m.poly([v(-w, -h), v(w * r.range(0.4, 1), -h * r.range(0.6, 1)), v(w, h * 0.5), v(0.1, h), v(-w * 0.8, h * 0.7)]); }
  return m.build();
}
/** Light steel: cladding peeled off like a tin lid, purlins and a portal frame bent out and hanging. */
function sideSteel(seed: number, far: boolean): Geo {
  const r = new Rng(seed), m = new Mesher();
  for (let i = 0; i < (far ? 4 : 8); i++) {
    const w = r.range(0.7, 2.2) * (far ? 1.4 : 1), h = r.range(1.4, 4.6), x = r.range(-W + 0.4, W - 0.4), top = r.chance(0.6), y = top ? 3.6 : -3.6, curl = r.range(0.4, 1.7), seg = far ? 2 : 4, s = top ? -1 : 1, tw = r.range(-0.4, 0.4); m.as(KIND.sheet, [r.range(0.8, 1.2), 1.1, 1.1]);
    let py = y, pz = -0.05, a = r.range(-0.1, 0.45);
    for (let k = 0; k < seg; k++) { const ny = py + s * Math.cos(a) * (h / seg), nz = pz + Math.sin(a) * (h / seg), t0 = 1 - (k / seg) * r.range(0.1, 0.5), t1 = 1 - ((k + 1) / seg) * r.range(0.2, 0.6); m.poly([[x - (w / 2) * t0, py, pz + tw * k * 0.1], [x + (w / 2) * t0, py, pz], [x + (w / 2) * t1, ny, nz], [x - (w / 2) * t1, ny, nz + tw * (k + 1) * 0.1]]); py = ny; pz = nz; a += curl / seg; }
  }
  for (let i = 0; i < (far ? 2 : 3); i++) { const x = r.range(-W, W), L = r.range(2.5, 5.5), b = r.range(0.4, 1.0), sx = r.range(-1.2, 1.2), y = 3.3; m.as(KIND.metal, [0.66, 0.24, 0.10]).tube(far ? [[x, y, -0.4], [x + sx * 0.5, y - b * L * 0.4, L * 0.7], [x + sx, y - b * L * 1.1, L * 0.8]] : [[x, y, -0.4], [x + sx * 0.15, y - b * L * 0.08, L * 0.35], [x + sx * 0.5, y - b * L * 0.4, L * 0.68], [x + sx, y - b * L * 1.1, L * 0.8]], 0.11, 0.2); }
  for (let i = 0; i < (far ? 1 : 5); i++) { const x = r.range(-W, W), y = r.pick([-3.6, 0.4, 3.5]), L = r.range(0.8, 2.4); m.as(KIND.rebar, [3, 2, 1.6]).bar([[x, y, -0.4], [x + r.range(-0.2, 0.2), y + r.range(-0.2, 0.1), L * 0.5], [x + r.range(-0.6, 0.6), y - r.range(0, 1.1), L]], 0.08); }
  return m.build();
}

// Tops: y = 0 is the fracture plane.
function topConcrete(seed: number, far: boolean): Geo {
  const r = new Rng(seed), m = new Mesher();
  for (const [x, z] of [[-3.3, -3.3], [3.3, -3.3], [-3.3, 3.3], [3.3, 3.3]]) if (r.chance(0.8)) { const h = r.range(0.5, 2.8); m.as(KIND.broken, [1.25, 1.2, 1.1]).slab([[-0.34, -0.36], [0.35, -0.3], [0.31, 0.35], [-0.32, 0.31]].reverse() as [number, number][], -0.2, h, T(x, 0, z, r.range(-0.12, 0.12), 0, r.range(-0.12, 0.12))); for (let b = far ? 1 : 4; b > 0; b--) m.as(KIND.rebar, [2.6, 1.7, 1.2]).bar([[x + r.range(-0.25, 0.25), h - 0.1, z + r.range(-0.25, 0.25)], [x + r.range(-0.9, 0.9), h + r.range(0.7, 1.7), z + r.range(-0.9, 0.9)]], far ? 0.07 : 0.045); }
  if (!far) for (let i = 0; i < 4; i++) stubWall(m, r, i % 2 ? KIND.plaster : KIND.broken, i % 2 ? [0.95, 0.9, 0.82] : [1.15, 1.1, 1.02], 0.09, 5);
  heap(m, r, far ? 2 : 6, 3.4, 0.5); return m.build();
}
/** Stub of an outer or party wall. steps: 0 = toothed like brick, else ragged. */
function stubWall(m: Mesher, r: Rng, kind: number, tint: V, t: number, n: number, toothed = false): void {
  const len = r.range(1.4, 4.5), a = r.chance(0.5) ? 0 : Math.PI / 2, side = r.pick([-3.55, 3.55, r.range(-2, 2)]), at = r.range(-2, 2), h = r.range(0.6, 2.4), o: [number, number][] = [[-len / 2, 0]]; let y = h * 0.5;
  for (let k = 0; k <= n; k++) { const x = -len / 2 + (len * k) / n; if (toothed) { o.push([x, y]); y = Math.max(0.25, Math.round((h * r.range(0.3, 1)) / 0.255) * 0.255); if (k < n) o.push([x + 0.001, y]); } else o.push([x, h * r.range(0.35, 1)]); } o.push([len / 2, 0]);
  m.as(kind, tint).slab(o.map(([x, z]) => [x, -z] as [number, number]).reverse(), -t, t, new Matrix4().makeRotationY(a).multiply(new Matrix4().makeRotationX(Math.PI / 2)).setPosition(a ? side : at, 0, a ? at : side));
}
function topTimber(seed: number, far: boolean): Geo {
  const r = new Rng(seed), m = new Mesher(); for (let i = far ? 2 : 4; i > 0; i--) stubWall(m, r, KIND.brick, [1.25, 1.15, 1.1], 0.19, far ? 2 : 4, true);
  for (let i = far ? 4 : 10; i > 0; i--) { const x = r.range(-3, 3), z = r.range(-3, 3), L = r.range(1, 3.6), a = r.chance(0.7) ? r.range(-0.2, 0.2) : r.range(0, 3), up = r.range(0.0, 0.9), g = r.range(0.8, 1.25), p: V[] = [[x, 0.05, z], [x + Math.sin(a) * L, 0.1 + up * L * 0.8, z + Math.cos(a) * L]]; m.as(KIND.timber, [g, g, g]); if (far) m.bar(p, 0.12); else m.tube(p, 0.05, 0.13); }
  return m.build();
}
function topSteel(seed: number, far: boolean): Geo {
  const r = new Rng(seed), m = new Mesher(); for (const x of [-3.5, 3.5]) for (const z of far ? [0] : [-3.5, 3.5]) { const h = r.range(1.2, 3.8), b = r.range(-1.6, 1.6), c = r.range(-1.6, 1.6); m.as(KIND.metal, [0.66, 0.24, 0.10]).tube([[x, -0.3, z], [x + b * 0.15, h * 0.55, z + c * 0.15], [x + b, h, z + c]], 0.13, 0.2); }
  for (let i = far ? 2 : 6; i > 0; i--) sheetScrap(m, r, 3.2, 0.1, 0.9); return m.build();
}
function sheetScrap(m: Mesher, r: Rng, R: number, y0: number, y1: number): void {
  const a = r.range(0, 6.283), d = r.range(0, R), w = r.range(0.6, 1.6), l = r.range(1, 3), M = T(Math.cos(a) * d, r.range(y0, y1), Math.sin(a) * d, r.range(-0.7, 0.7), r.range(0, 6), r.range(-0.7, 0.7)), v = (x: number, y: number, z: number): V => { const q = new Vector3(x, y, z).applyMatrix4(M); return [q.x, q.y, q.z]; };
  m.as(KIND.sheet, [r.range(0.8, 1.2), 1.1, 1.1]); const k = r.range(-0.2, 0.3), e = r.range(0.2, 0.9); m.poly([v(-w, 0, -l), v(-w, k, 0), v(w, k, 0), v(w, 0, -l)]); m.poly([v(-w, k, 0), v(-w, e, l), v(w, e, l), v(w, k, 0)]);
}

/** Pile of broken slabs and blocks. */
function heap(m: Mesher, r: Rng, n: number, R: number, H: number): void {
  for (let i = 0; i < n; i++) {
    const t = Math.sqrt(r.next()), a = r.range(0, 6.283), d = t * R, h = H * (1 - t * t) * r.range(0.35, 1), s = r.range(0.35, 1.25) * (1.25 - 0.5 * t), k = r.int(4, 5), o: [number, number][] = [];
    for (let j = 0; j < k; j++) { const b = -(j / k) * 6.283 + r.range(-0.25, 0.25); o.push([Math.cos(b) * s * r.range(0.6, 1.15), Math.sin(b) * s * r.range(0.6, 1.15)]); }
    const g = r.range(0.85, 1.35), th = r.range(0.1, 0.34) * (r.chance(0.2) ? 2.2 : 1); m.as(KIND.broken, [g, g * r.range(0.95, 1), g * r.range(0.88, 1)]).slab(o, -th / 2, th / 2, T(Math.cos(a) * d, h + 0.08, Math.sin(a) * d, r.range(-0.65, 0.65), r.range(0, 6), r.range(-0.65, 0.65)));
  }
}
/** Dusty base every pile sits on. */
function mound(m: Mesher, r: Rng, N: number, tint: V, kind: number): void {
  const rings = [0, 0.34, 0.68, 1], ht = [1, 0.74, 0.3, -0.05], pt: V[][] = rings.map((q, j) => Array.from({ length: N }, (_, i) => { const a = (i / N) * 6.283, k = j ? (j < 3 ? r.range(0.82, 1.18) : r.range(0.55, 1.3)) : 0; return [Math.cos(a) * q * 4.6 * k, ht[j] * 1.5 * (j && j < 3 ? r.range(0.7, 1.25) : 1), Math.sin(a) * q * 4.6 * k] as V; }));
  for (let j = 0; j < 3; j++) for (let i = 0; i < N; i++) { const g = [1, 0.8, 0.45][j] * r.range(0.8, 1.15); m.as(kind, [tint[0] * g, tint[1] * g, tint[2] * g]); const a = pt[j][i], b = pt[j][(i + 1) % N], c = pt[j + 1][(i + 1) % N], d = pt[j + 1][i]; if (j) m.poly([a, b, c]); m.poly([a, c, d]); }
}
const spot = (r: Rng, R: number, H: number): V => { const t = Math.sqrt(r.next()), a = r.range(0, 6.283); return [Math.cos(a) * t * R, H * (1 - t * t) * r.range(0.6, 1) + 0.1, Math.sin(a) * t * R]; };
const spike = (m: Mesher, r: Rng, r0: number, tint: V): void => { const p = spot(r, 3.8, 0.5), L = r.range(1, 3.4), b = r.range(0, 6.283), up = r.range(0.1, 0.9); m.as(KIND.rebar, tint).bar([p, [p[0] + Math.cos(b) * L * 0.5, 0.5 + up * L * 0.7, p[2] + Math.sin(b) * L * 0.5], [p[0] + Math.cos(b) * L * 1.1, 0.4 + up * L * r.range(0.3, 1), p[2] + Math.sin(b) * L]], r0); };
const plank = (m: Mesher, r: Rng): void => { const p = spot(r, 3.6, 1.5), L = r.range(1.2, 3.4), b = r.range(0, 6.283), g = r.range(0.8, 1.25); m.as(KIND.timber, [g, g, g]).tube([p, [p[0] + Math.cos(b) * L, p[1] + r.range(-0.2, 0.55) * L, p[2] + Math.sin(b) * L]], 0.05, 0.13); };

function heapConcrete(): Geo { const r = new Rng(21), m = new Mesher(); mound(m, r, 10, [0.55, 0.52, 0.48], KIND.broken); heap(m, r, 17, 4.7, 1.75); for (let i = 0; i < 9; i++) spike(m, r, 0.05, [2.6, 1.7, 1.2]); return m.build(); }
function heapBrick(): Geo {
  const r = new Rng(22), m = new Mesher(); mound(m, r, 10, [0.85, 0.80, 0.76], KIND.brick);
  for (let i = 0; i < 21; i++) { const p = spot(r, 4.6, 1.7), s = r.range(0.16, 0.6), g = r.range(0.95, 1.5), o: [number, number][] = [[-s, -s * 0.55], [s, -s * 0.55], [s * r.range(0.5, 1), s * 0.55], [-s * r.range(0.6, 1), s * 0.55]]; m.as(KIND.brick, [g, g * 0.95, g * 0.9]).slab([...o].reverse() as [number, number][], -s * 0.4, s * 0.4, T(p[0], p[1] + 0.1, p[2], r.range(-0.8, 0.8), r.range(0, 6), r.range(-0.8, 0.8))); }
  for (let i = 0; i < 6; i++) plank(m, r); return m.build();
}
function heapWood(): Geo { const r = new Rng(24), m = new Mesher(); mound(m, r, 9, [0.40, 0.35, 0.29], KIND.broken); for (let i = 0; i < 15; i++) plank(m, r); heap(m, r, 4, 4.2, 1.2); for (let i = 0; i < 7; i++) { const p = spot(r, 3.8, 1.6), w = r.range(0.4, 1.1), M = T(p[0], p[1] + 0.15, p[2], r.range(-0.7, 0.7), r.range(0, 6), r.range(-0.7, 0.7)), v = (x: number, z: number): V => { const q = new Vector3(x, 0, z).applyMatrix4(M); return [q.x, q.y, q.z]; }; if (i % 3) m.as(KIND.plaster, [1.1, 1.07, 1]); else m.as(KIND.plaster, [1.35, 0.55, 0.62]); m.poly([v(-w, -w), v(-w * 0.8, w), v(w * 0.4, w * 1.3), v(w, -w * 0.4)]); } return m.build(); }
function heapSteel(): Geo { const r = new Rng(23), m = new Mesher(); mound(m, r, 8, [0.6, 0.55, 0.5], KIND.broken); heap(m, r, 4, 4.5, 1.4); for (let i = 0; i < 10; i++) spike(m, r, 0.08, [3, 2, 1.6]); for (let i = 0; i < 13; i++) sheetScrap(m, r, 3.6, 0.4, 1.5); return m.build(); }
function heapFar(): Geo { const r = new Rng(25), m = new Mesher(); mound(m, r, 7, [0.55, 0.52, 0.48], KIND.broken); heap(m, r, 9, 4.6, 1.7); for (let i = 0; i < 3; i++) spike(m, r, 0.07, [2, 1.3, 0.9]); return m.build(); }

/** Dressing geometries. near: variants, picked by hash. */
export interface Dress { near: Geo[]; far: Geo }
export type DressId = 'concrete' | 'glass' | 'brick' | 'wood' | 'steel' | 'top' | 'topTimber' | 'topSteel';
export const makeDressing = (): Record<DressId, Dress> => ({
  concrete: { near: [sideConcrete(3, false), sideConcrete(11, false)], far: sideConcrete(3, true) }, glass: { near: [sideGlass(5, false), sideGlass(12, false)], far: sideGlass(5, true) },
  brick: { near: [sideBrick(7, false)], far: sideBrick(7, true) }, wood: { near: [sideWood(9, false)], far: sideWood(9, true) }, steel: { near: [sideSteel(8, false)], far: sideSteel(8, true) },
  top: { near: [topConcrete(5, false)], far: topConcrete(5, true) }, topTimber: { near: [topTimber(6, false)], far: topTimber(6, true) }, topSteel: { near: [topSteel(4, false)], far: topSteel(4, true) },
});
/** One heap per kind of rubble, plus the plain one for the distance. */
export const makeHeaps = (): { near: Geo[]; far: Geo } => ({ near: [heapConcrete(), heapBrick(), heapWood(), heapSteel()], far: heapFar() });
const HOLLOW = new Set<StructStyle>(['warehouse', 'container', 'ship', 'greenhouse', 'canopy', 'crane', 'tank']);
export const heapOf = (m: Material, st: StructStyle): number => (m === 'brick' ? 1 : m === 'wood' ? 2 : m === 'steel' || m === 'fuel' || HOLLOW.has(st) ? 3 : 0);
export const dressOf = (m: Material, st: StructStyle, level: boolean): DressId => { const h = heapOf(m, st); return level ? (h === 3 ? 'topSteel' : h ? 'topTimber' : 'top') : h === 3 ? 'steel' : h === 1 ? 'brick' : h === 2 ? 'wood' : m === 'glass' ? 'glass' : 'concrete'; };
