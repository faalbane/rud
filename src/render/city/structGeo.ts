/** Hand-built geometry for the kit: primitives, torn-edge dressing and rubble heaps. Vertex attribute aVk = rgb multiplier + surface kind (255 = per instance). */
import * as THREE from 'three';
import { Rng } from '../../sim/rng.ts';
import { KIND } from './structMaterials.ts';

type V = [number, number, number];
class Mesher {
  p: number[] = []; n: number[] = []; k: number[] = []; i: number[] = [];
  private tint: V = [1, 1, 1]; private kind = 255;
  as(kind: number, tint: V = [1, 1, 1]): this { this.kind = kind; this.tint = tint; return this; }
  poly(v: V[]): void { // flat convex polygon, counter-clockwise from outside
    const b = this.p.length / 3, [a, c, d] = v, u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let x = u[1] * w[2] - u[2] * w[1], y = u[2] * w[0] - u[0] * w[2], z = u[0] * w[1] - u[1] * w[0]; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    for (const q of v) { this.p.push(...q); this.n.push(x, y, z); this.k.push(...this.tint, this.kind); }
    for (let j = 1; j < v.length - 1; j++) this.i.push(b, b + j, b + j + 1);
  }
  /** Extrude a polygon given in the xz plane (counter-clockwise seen from above) between y0 and y1, then place it. */
  slab(outline: [number, number][], y0: number, y1: number, m: THREE.Matrix4): void {
    const v = new THREE.Vector3(), at = (x: number, y: number, z: number): V => { v.set(x, y, z).applyMatrix4(m); return [v.x, v.y, v.z]; };
    this.poly(outline.map(([x, z]) => at(x, y1, z))); this.poly([...outline].reverse().map(([x, z]) => at(x, y0, z)));
    outline.forEach(([x, z], i) => { const [x2, z2] = outline[(i + 1) % outline.length]; this.poly([at(x, y0, z), at(x2, y0, z2), at(x2, y1, z2), at(x, y1, z)]); });
  }
  /** Bar along a polyline: two crossed ribbons (the material is double-sided). */
  bar(path: V[], r: number): void {
    for (let s = 0; s + 1 < path.length; s++) {
      const a = new THREE.Vector3(...path[s]), b = new THREE.Vector3(...path[s + 1]), d = b.clone().sub(a).normalize(), u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize().multiplyScalar(r), w = d.clone().cross(u);
      for (const e of [u, w]) this.poly([[a.x - e.x, a.y - e.y, a.z - e.z], [a.x + e.x, a.y + e.y, a.z + e.z], [b.x + e.x, b.y + e.y, b.z + e.z], [b.x - e.x, b.y - e.y, b.z - e.z]]);
    }
  }
  build(): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aVk', new THREE.Float32BufferAttribute(this.k, 4)); g.setIndex(this.i);
    return g;
  }
}
const fromGeometry = (src: THREE.BufferGeometry): THREE.InstancedBufferGeometry => {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', src.getAttribute('position')); g.setAttribute('normal', src.getAttribute('normal')); g.setIndex(src.getIndex());
  const n = src.getAttribute('position').count, k = new Float32Array(n * 4); for (let i = 0; i < n; i++) k.set([1, 1, 1, 255], i * 4);
  g.setAttribute('aVk', new THREE.BufferAttribute(k, 4)); return g;
};
const T = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);

/** The +x +y +z sides of a unit box (see flipBox). */
const halfBox = (): THREE.BufferGeometry => {
  const b = new THREE.BoxGeometry(1, 1, 1), g = new THREE.BufferGeometry(), at = [0, 8, 16].flatMap((o) => [0, 1, 2, 3].map((i) => o + i));
  for (const n of ['position', 'normal']) { const a = b.getAttribute(n); g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(at.flatMap((i) => [a.getX(i), a.getY(i), a.getZ(i)])), 3)); }
  g.setIndex([0, 1, 2].flatMap((f) => [0, 2, 1, 2, 3, 1].map((i) => f * 4 + i))); return g;
};
export const halfBoxGeo = (): THREE.InstancedBufferGeometry => fromGeometry(halfBox());
export const boxGeo = (): THREE.InstancedBufferGeometry => fromGeometry(new THREE.BoxGeometry(1, 1, 1));
export const cylinderGeo = (seg: number): THREE.InstancedBufferGeometry => fromGeometry(new THREE.CylinderGeometry(0.5, 0.5, 1, seg, 1));
export const coneGeo = (): THREE.InstancedBufferGeometry => fromGeometry(new THREE.CylinderGeometry(0.02, 0.5, 1, 20, 1));
/** Right prism: full height at z=-0.5, zero height at z=+0.5. */
export function wedgeGeo(): THREE.InstancedBufferGeometry {
  const m = new Mesher(), h = 0.5;
  m.poly([[-h, h, -h], [-h, -h, h], [h, -h, h], [h, h, -h]]); m.poly([[h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h]]); m.poly([[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]]);
  m.poly([[h, -h, -h], [h, h, -h], [h, -h, h]]); m.poly([[-h, -h, -h], [-h, -h, h], [-h, h, -h]]); return m.build();
}
/** Cell box: per-vertex face index (0..5 = +x -x +y -y +z -z). seg > 1 for debris lumps that get broken up in the vertex shader. */
export function cellGeo(seg: number, half = false): THREE.InstancedBufferGeometry {
  const src = half ? halfBox() : new THREE.BoxGeometry(1, 1, 1, seg, seg, seg), g = new THREE.InstancedBufferGeometry(), n = src.getAttribute('position').count, f = new Float32Array(n);
  const nr = src.getAttribute('normal'); for (let i = 0; i < n; i++) f[i] = nr.getX(i) > 0.5 ? 0 : nr.getX(i) < -0.5 ? 1 : nr.getY(i) > 0.5 ? 2 : nr.getY(i) < -0.5 ? 3 : nr.getZ(i) > 0.5 ? 4 : 5;
  g.setAttribute('position', src.getAttribute('position')); g.setAttribute('normal', nr); g.setIndex(src.getIndex()); g.setAttribute('aFace', new THREE.BufferAttribute(f, 1)); return g;
}

/** Jagged outline of a floor plate torn off along z: spans x0..x1, back edge at z=-0.5, front edge ragged up to `reach`. */
function tornEdge(r: Rng, x0: number, x1: number, reach: number): [number, number][] {
  const out: [number, number][] = [[x0, -0.5]], n = Math.max(3, Math.round((x1 - x0) / 0.8)); let z = r.range(0.1, reach);
  for (let i = 0; i <= n; i++) { z += (r.range(-0.1, reach) - z) * 0.65; out.push([x0 + ((x1 - x0) * (i + (i && i < n ? r.range(-0.3, 0.3) : 0))) / n, Math.max(0.03, z)]); }
  out.push([x1, -0.5]); return out.reverse();
}
/** Dressing for a vertical cut, authored for a 7.5 × 7.4 m two-storey face; +z points out of the building. */
export function sideDressing(seed: number): THREE.InstancedBufferGeometry {
  const r = new Rng(seed), m = new Mesher(); const conc = KIND.broken, W = 3.75;
  for (const y of [-3.7, 0]) {
    let x = -W;
    while (x < W - 0.3) {
      const w = Math.min(W - x, r.range(1.7, 3.6)), droop = r.chance(0.35) ? r.range(0.25, 0.95) : r.range(-0.03, 0.06), reach = r.range(0.35, 1.7), g = r.range(0.75, 1.1);
      m.as(conc, [g, g, g]).slab(tornEdge(r, -w / 2, w / 2, reach), -0.17, 0.17, T(x + w / 2, y + 0.03, 0, droop, r.range(-0.05, 0.05), r.range(-0.05, 0.05)));
      const bars = r.int(1, 3);
      for (let b = 0; b < bars; b++) { const bx = x + r.range(0.1, w - 0.1), L = r.range(0.5, 1.9), z0 = reach * 0.45, bend = r.range(-0.5, 1.4); m.as(KIND.rebar).bar([[bx, y, 0], [bx + r.range(-0.1, 0.1), y - droop * z0, z0 + L * 0.35], [bx + r.range(-0.35, 0.35), y - droop * z0 - bend * L * 0.45, z0 + L * 0.7], [bx + r.range(-0.5, 0.5), y - droop * z0 - bend * L, z0 + L * (0.95 - 0.3 * Math.abs(bend))]], 0.028); }
      x += w;
    }
    if (r.chance(0.7)) { // partition end, plasterboard in tatters
      const px = r.range(-2.6, 2.6), h = r.range(1.6, 3.2); m.as(KIND.plaster, [0.72, 0.69, 0.63]).slab([[0, 0], [r.range(0.3, 1.1), 0.2], [r.range(0.2, 0.7), h * 0.6], [r.range(0.05, 0.5), h]].reverse() as [number, number][], -0.05, 0.05, new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)).setPosition(px, y + 0.2, 0));
    }
    for (let c = 0; c < 2; c++) if (r.chance(0.7)) { const cx = r.range(-W, W), L = r.range(0.8, 2.6); m.as(KIND.rebar, [0.5, 0.5, 0.6]).bar([[cx, y + 3.45, -0.3], [cx + r.range(-0.1, 0.1), y + 3.3, r.range(0.2, 0.5)], [cx + r.range(-0.3, 0.3), y + 3.3 - L, r.range(0.25, 0.7)]], 0.022); }
  }
  for (const sx of [-1, 1]) if (r.chance(0.75)) { const h = r.range(1.4, 3.4), top = r.chance(0.5), y = top ? 3.7 - h / 2 : -3.7 + h / 2; m.as(conc, [0.9, 0.9, 0.9]).slab([[-0.35, -0.4], [0.35, -0.4], [0.32, 0.42], [-0.1, 0.5], [-0.33, 0.36]].reverse() as [number, number][], -h / 2, h / 2, T(sx * (W - 0.3), y, 0, r.range(-0.06, 0.06), 0, r.range(-0.08, 0.08))); for (let b = 0; b < 3; b++) { const e = top ? y - h / 2 : y + h / 2, s = top ? -1 : 1; m.as(KIND.rebar).bar([[sx * (W - 0.3) + r.range(-0.2, 0.2), e, r.range(-0.2, 0.3)], [sx * (W - 0.3) + r.range(-0.35, 0.35), e + s * 0.5, r.range(0, 0.5)], [sx * (W - 0.3) + r.range(-0.7, 0.7), e + s * r.range(0.6, 1.1), r.range(0.1, 0.9)]], 0.03); } }
  return m.build();
}
/** Same for light steel buildings: peeled cladding and bent purlins. */
export function sheetDressing(seed: number): THREE.InstancedBufferGeometry {
  const r = new Rng(seed), m = new Mesher(), W = 3.75;
  for (let i = 0; i < 9; i++) {
    const w = r.range(0.7, 2.2), h = r.range(1.2, 4.2), x = r.range(-W + 0.4, W - 0.4), top = r.chance(0.6), y = top ? 3.6 : -3.6, curl = r.range(0.3, 1.2); m.as(KIND.sheet, [r.range(0.7, 1.05), 1, 1]);
    let py = y, pz = -0.05, a = r.range(-0.1, 0.35); const s = top ? -1 : 1, seg = 4, tw = r.range(-0.4, 0.4);
    for (let k = 0; k < seg; k++) { const ny = py + s * Math.cos(a) * (h / seg), nz = pz + Math.sin(a) * (h / seg), t0 = 1 - (k / seg) * r.range(0.1, 0.5), t1 = 1 - ((k + 1) / seg) * r.range(0.2, 0.6); m.poly([[x - (w / 2) * t0, py, pz + tw * k * 0.1], [x + (w / 2) * t0, py, pz], [x + (w / 2) * t1, ny, nz], [x - (w / 2) * t1, ny, nz + tw * (k + 1) * 0.1]]); py = ny; pz = nz; a += curl / seg; }
  }
  for (let i = 0; i < 5; i++) { const x = r.range(-W, W), y = r.pick([-3.6, 0.4, 3.5]), L = r.range(0.8, 2.4); m.as(KIND.rebar, [1.6, 1.2, 1]).bar([[x, y, -0.4], [x + r.range(-0.2, 0.2), y + r.range(-0.2, 0.1), L * 0.5], [x + r.range(-0.6, 0.6), y - r.range(0, 1.1), L]], 0.08); }
  return m.build();
}
/** Dressing for a horizontal cut: wall stubs, column stumps, loose slabs. y = 0 is the fracture plane. */
export function topDressing(seed: number): THREE.InstancedBufferGeometry {
  const r = new Rng(seed), m = new Mesher();
  for (const [x, z] of [[-3.3, -3.3], [3.3, -3.3], [-3.3, 3.3], [3.3, 3.3]]) if (r.chance(0.8)) { const h = r.range(0.4, 2.6); m.as(KIND.broken, [0.9, 0.9, 0.9]).slab([[-0.34, -0.36], [0.35, -0.3], [0.31, 0.35], [-0.32, 0.31]].reverse() as [number, number][], -0.2, h, T(x, 0, z, r.range(-0.12, 0.12), 0, r.range(-0.12, 0.12))); for (let b = 0; b < 3; b++) m.as(KIND.rebar).bar([[x + r.range(-0.25, 0.25), h - 0.1, z + r.range(-0.25, 0.25)], [x + r.range(-0.4, 0.4), h + 0.5, z + r.range(-0.4, 0.4)], [x + r.range(-0.9, 0.9), h + r.range(0.6, 1.3), z + r.range(-0.9, 0.9)]], 0.03); }
  for (let i = 0; i < 5; i++) { // stubs of exterior and party walls
    const len = r.range(1.2, 4), h = r.range(0.5, 2.4), a = r.chance(0.5) ? 0 : Math.PI / 2, side = r.pick([-3.6, 3.6, r.range(-2, 2)]), at = r.range(-2, 2); const o: [number, number][] = [[-len / 2, 0]]; for (let k = 0; k <= 5; k++) o.push([-len / 2 + (len * k) / 5, h * r.range(0.35, 1)]); o.push([len / 2, 0]);
    m.as(i % 2 ? KIND.plaster : KIND.broken, i % 2 ? [0.7, 0.66, 0.6] : [0.85, 0.8, 0.74]).slab(o.map(([x, y]) => [x, -y] as [number, number]).reverse(), -0.09, 0.09, new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).setPosition(a ? side : at, 0, a ? at : side));
  }
  heap(m, r, 9, 3.4, 0.5); return m.build();
}
/** Pile of broken slabs, blocks and bent steel with a dusty base. */
function heap(m: Mesher, r: Rng, n: number, R: number, H: number): void {
  for (let i = 0; i < n; i++) {
    const t = Math.sqrt(r.next()), a = r.range(0, 6.283), d = t * R, h = H * (1 - t * t) * r.range(0.35, 1), s = r.range(0.35, 1.25) * (1.25 - 0.5 * t), k = r.int(4, 6), o: [number, number][] = [];
    for (let j = 0; j < k; j++) { const b = -(j / k) * 6.283 + r.range(-0.25, 0.25); o.push([Math.cos(b) * s * r.range(0.6, 1.15), Math.sin(b) * s * r.range(0.6, 1.15)]); }
    const g = r.range(0.65, 1.15), th = r.range(0.1, 0.34) * (r.chance(0.2) ? 2.2 : 1); m.as(KIND.broken, [g, g * r.range(0.95, 1), g * r.range(0.88, 1)]).slab(o, -th / 2, th / 2, T(Math.cos(a) * d, h + 0.08, Math.sin(a) * d, r.range(-0.65, 0.65), r.range(0, 6), r.range(-0.65, 0.65)));
  }
}
export function rubbleGeo(seed: number, metal: boolean): THREE.InstancedBufferGeometry {
  const r = new Rng(seed), m = new Mesher(), N = 11, rings = [0, 0.34, 0.68, 1], ht = [1, 0.74, 0.3, -0.05], pt: V[][] = rings.map((q, j) => Array.from({ length: N }, (_, i) => { const a = (i / N) * 6.283, k = j ? r.range(0.82, 1.18) : 0; return [Math.cos(a) * q * 4.6 * k, ht[j] * 1.5 * (j && j < 3 ? r.range(0.7, 1.25) : 1), Math.sin(a) * q * 4.6 * k] as V; }));
  m.as(KIND.broken, [0.55, 0.52, 0.49]);
  for (let j = 0; j < 3; j++) for (let i = 0; i < N; i++) { const a = pt[j][i], b = pt[j][(i + 1) % N], c = pt[j + 1][(i + 1) % N], d = pt[j + 1][i]; if (j) m.poly([a, b, c]); m.poly([a, c, d]); }
  heap(m, r, metal ? 9 : 19, 4.5, 1.75);
  const steel = metal ? 15 : 7;
  for (let i = 0; i < steel; i++) { const a = r.range(0, 6.283), d = r.range(0.3, 3.8), x = Math.cos(a) * d, z = Math.sin(a) * d, L = r.range(1, 3.4), b = r.range(0, 6.283), up = r.range(0.1, 0.9); m.as(KIND.rebar, metal ? [1.8, 1.4, 1.2] : [1, 1, 1]).bar([[x, 0.2, z], [x + Math.cos(b) * L * 0.5, 0.5 + up * L * 0.7, z + Math.sin(b) * L * 0.5], [x + Math.cos(b) * L * 1.1, 0.4 + up * L * r.range(0.3, 1), z + Math.sin(b) * L]], metal ? 0.07 : 0.035); }
  if (metal) for (let i = 0; i < 11; i++) { const a = r.range(0, 6.283), d = r.range(0, 3.6), w = r.range(0.6, 1.6), l = r.range(1, 3), M = T(Math.cos(a) * d, r.range(0.4, 1.7) * (1 - d / 6), Math.sin(a) * d, r.range(-0.7, 0.7), r.range(0, 6), r.range(-0.7, 0.7)), v = (x: number, y: number, z: number): V => { const q = new THREE.Vector3(x, y, z).applyMatrix4(M); return [q.x, q.y, q.z]; }; m.as(KIND.sheet, [r.range(0.6, 1), 1, 1]); m.poly([v(-w, 0, -l), v(-w, r.range(-0.2, 0.3), 0), v(w, r.range(-0.2, 0.3), 0), v(w, 0, -l)]); m.poly([v(-w, 0.05, 0), v(-w, r.range(0.2, 0.9), l), v(w, r.range(0.2, 0.9), l), v(w, 0.05, 0)]); }
  return m.build();
}
