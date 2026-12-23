/** Primitives for the kit. Vertex attribute aVk = rgb multiplier + surface kind (255 = per instance). */
import * as THREE from 'three';

export type V = [number, number, number];
export class Mesher {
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
  /** Square tube along a polyline, open at the start; every further point may bend it. */
  tube(path: V[], r: number, h = r): void {
    const ring = path.map((p, i) => {
      const a = new THREE.Vector3(...path[Math.max(0, i - 1)]), b = new THREE.Vector3(...path[Math.min(path.length - 1, i + 1)]), d = b.sub(a).normalize(), u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), w = d.clone().cross(u);
      return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]): V => [p[0] + u.x * x * r + w.x * y * h, p[1] + u.y * x * r + w.y * y * h, p[2] + u.z * x * r + w.z * y * h]);
    });
    for (let i = 0; i + 1 < ring.length; i++) for (let k = 0; k < 4; k++) this.poly([ring[i][k], ring[i][(k + 1) % 4], ring[i + 1][(k + 1) % 4], ring[i + 1][k]]);
    this.poly(ring[ring.length - 1]);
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
export const T = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);

/** The +x +y +z sides of a unit box (see flipBox). */
const halfBox = (): THREE.BufferGeometry => {
  const b = new THREE.BoxGeometry(1, 1, 1), g = new THREE.BufferGeometry(), at = [0, 8, 16].flatMap((o) => [0, 1, 2, 3].map((i) => o + i));
  for (const n of ['position', 'normal']) { const a = b.getAttribute(n); g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(at.flatMap((i) => [a.getX(i), a.getY(i), a.getZ(i)])), 3)); }
  g.setIndex([0, 1, 2].flatMap((f) => [0, 2, 1, 2, 3, 1].map((i) => f * 4 + i))); return g;
};
export const halfBoxGeo = (): THREE.InstancedBufferGeometry => fromGeometry(halfBox());
/** Keep triangles whose normal passes the test: nobody sees the underside of a water tank. */
const without = (g: THREE.BufferGeometry, drop: (ny: number) => boolean): THREE.BufferGeometry => { const i = g.getIndex()!, n = g.getAttribute('normal'), out: number[] = []; for (let k = 0; k < i.count; k += 3) if (!drop(n.getY(i.getX(k)))) out.push(i.getX(k), i.getX(k + 1), i.getX(k + 2)); g.setIndex(out); return g; };
export const cylinderGeo = (seg: number): THREE.InstancedBufferGeometry => fromGeometry(without(new THREE.CylinderGeometry(0.5, 0.5, 1, seg, 1), (y) => y < -0.5));
export const coneGeo = (): THREE.InstancedBufferGeometry => fromGeometry(new THREE.CylinderGeometry(0.02, 0.5, 1, 20, 1, true));
/** The four upright sides of a unit box, for railings and lattices. */
export const cageGeo = (): THREE.InstancedBufferGeometry => fromGeometry(without(new THREE.BoxGeometry(1, 1, 1), (y) => Math.abs(y) > 0.5));
/** Flat ragged shard about one unit across, both sides and a rim. */
export function shardGeo(): THREE.InstancedBufferGeometry { const m = new Mesher(), o: [number, number][] = [[-0.5, -0.38], [-0.42, 0.5], [0.12, 0.44], [0.5, 0.30], [0.36, -0.5]]; m.slab([...o].reverse().map(([x, z]) => [x, z]), -0.5, 0.5, new THREE.Matrix4().makeRotationX(Math.PI / 2)); return m.build(); }
/** Right prism: full height at z=-0.5, zero height at z=+0.5. */
export function wedgeGeo(): THREE.InstancedBufferGeometry {
  const m = new Mesher(), h = 0.5;
  m.poly([[-h, h, -h], [-h, -h, h], [h, -h, h], [h, h, -h]]); m.poly([[h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h]]); m.poly([[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]]);
  m.poly([[h, -h, -h], [h, h, -h], [h, -h, h]]); m.poly([[-h, -h, -h], [-h, -h, h], [-h, h, -h]]); return m.build();
}
/** Box for debris lumps that get broken up in the vertex shader, with the face index per vertex (0..5 = +x -x +y -y +z -z). */
export function lumpGeo(seg: number): THREE.InstancedBufferGeometry {
  const src = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg), g = new THREE.InstancedBufferGeometry(), n = src.getAttribute('position').count, f = new Float32Array(n);
  const nr = src.getAttribute('normal'); for (let i = 0; i < n; i++) f[i] = nr.getX(i) > 0.5 ? 0 : nr.getX(i) < -0.5 ? 1 : nr.getY(i) > 0.5 ? 2 : nr.getY(i) < -0.5 ? 3 : nr.getZ(i) > 0.5 ? 4 : 5;
  g.setAttribute('position', src.getAttribute('position')); g.setAttribute('normal', nr); g.setIndex(src.getIndex()); g.setAttribute('aFace', new THREE.BufferAttribute(f, 1)); return g;
}
/** Unit quad for the cell faces; the vertex shader puts it on the right side of the right cell. */
export function quadGeo(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g;
}
