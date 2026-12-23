/** A planet cut into crust slabs: spherical Voronoi cells with fractal, shared edges, extruded to real thickness. One mesh, one id per slab. */
import * as THREE from 'three';
import { lcg } from '../space/util.ts';
import type { Slices } from '../moon/geo.ts';

export interface Slab {
  /** Unit direction of the seed point. */
  c: THREE.Vector3;
  /** Angular radius and thickness, both in planet radii. */
  size: number; thick: number;
}
export interface Shell { geometry: THREE.BufferGeometry; slabs: Slab[]; /** Equal-area disc map of the fracture network: 255 on an edge, falling to 0 a tenth of a radius away. */ gaps: THREE.DataTexture }
export interface ShellOptions {
  count: number; seed: number;
  /** Slab thickness range. */
  thick: [number, number];
  /** Shortest boundary segment, in radii: the level of detail. */
  segment: number;
  /** Slabs are smaller around this point, by this factor. */
  hit: THREE.Vector3; shatter: number;
}

/** Radial positions of the rings on the top face, then of the wall (inset, depth), then of the underside. */
const TOP = [1, 0.93, 0.68, 0.34], WALL = [[0, 0], [0.012, 0.10], [0.035, 0.34], [0.10, 0.68], [0.20, 0.94]] as const, UNDER = [0.55];

/** In slices: a yield is a good moment to breathe. */
export function* buildShell(o: ShellOptions): Slices<Shell> {
  const rnd = lcg(o.seed), seeds: THREE.Vector3[] = [], v = new THREE.Vector3(), pool: THREE.Vector3[] = [], want: number[] = [], best: number[] = [];
  for (let i = 0; i < 2600; i++) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, k = Math.sqrt(1 - z * z), p = new THREE.Vector3(k * Math.cos(a), k * Math.sin(a), z); pool.push(p); best.push(9);
    want.push((0.38 + 1.3 * rnd() ** 1.6) * (1 / o.shatter + (1 - 1 / o.shatter) * Math.min(1, p.angleTo(o.hit) / 1.15))); if (i % 400 === 399) yield;
  }
  for (let next = 0; seeds.length < o.count;) {
    const p = pool[next]; seeds.push(p); let m = -1; for (let i = 0; i < pool.length; i++) { best[i] = Math.min(best[i], pool[i].distanceTo(p)); if (best[i] / want[i] > m) { m = best[i] / want[i]; next = i; } } if (seeds.length % 8 === 0) yield;
  }
  const corners: THREE.Vector3[] = [], corner = (p: THREE.Vector3) => { for (const c of corners) if (c.distanceToSquared(p) < 1e-9) return c; const c = p.clone(); corners.push(c); return c; };
  const edges = new Map<string, THREE.Vector3[]>();
  /** Midpoint displacement between two corners, generated once and shared by both neighbours. */
  const edge = (i: number, j: number, a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3[] => {
    const key = i < j ? `${i},${j}` : `${j},${i}`; let e = edges.get(key);
    if (!e) {
      const r = lcg(Math.min(i, j) * 7919 + Math.max(i, j) * 104729 + o.seed); e = [a, b];
      for (let amp = 0.25; e.length < 65 && a.distanceTo(b) / (e.length - 1) > o.segment * 1.35; amp *= 0.80) {
        const n: THREE.Vector3[] = [e[0]];
        for (let k = 1; k < e.length; k++) { const p = e[k - 1], q = e[k], m = p.clone().add(q).multiplyScalar(0.5), side = new THREE.Vector3().subVectors(q, p).cross(m).normalize(); n.push(m.addScaledVector(side, (r() * 2 - 1) * amp * p.distanceTo(q)).normalize(), q); }
        e = n;
      }
      edges.set(key, e);
    }
    return e[0] === a ? e : [...e].reverse();
  };

  const pos: number[] = [], info: number[] = [], index: number[] = [], slabs: Slab[] = [];
  const push = (p: THREE.Vector3, id: number, e: number, d: number) => { pos.push(p.x, p.y, p.z); info.push(id, e, d); return pos.length / 3 - 1; };
  for (let i = 0; i < seeds.length; i++) {
    const c = seeds[i], X = new THREE.Vector3(Math.abs(c.y) < 0.9 ? 0 : 1, Math.abs(c.y) < 0.9 ? 1 : 0, 0).cross(c).normalize(), Y = new THREE.Vector3().crossVectors(c, X);
    let poly = [[-3, -3, -1], [3, -3, -1], [3, 3, -1], [-3, 3, -1]]; // gnomonic plane, each vertex carries the neighbour behind the edge that starts there
    for (let j = 0; j < seeds.length; j++) {
      if (j === i || seeds[j].dot(c) < -0.2) continue; v.subVectors(c, seeds[j]); const A = v.dot(X), B = v.dot(Y), C = v.dot(c), side = poly.map((p) => A * p[0] + B * p[1] + C), out: number[][] = [];
      if (side.every((s) => s >= 0)) continue;
      for (let k = 0; k < poly.length; k++) {
        const p = poly[k], q = poly[(k + 1) % poly.length], s = side[k], t = side[(k + 1) % poly.length], f = s / (s - t);
        if (s >= 0) { out.push(p); if (t < 0) out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, j]); } else if (t >= 0) out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2]]);
      }
      poly = out;
    }
    const cs = poly.map((p) => corner(new THREE.Vector3().copy(c).addScaledVector(X, p[0]).addScaledVector(Y, p[1]).normalize())), rim: THREE.Vector3[] = [];
    for (let k = 0; k < poly.length; k++) { const a = cs[k], b = cs[(k + 1) % cs.length]; if (a !== b) rim.push(...edge(i, poly[k][2], a, b).slice(0, -1)); }
    const size = rim.reduce((s, p) => s + p.distanceTo(c), 0) / rim.length, thick = Math.min(o.thick[1], o.thick[0] + (o.thick[1] - o.thick[0]) * (0.35 * rnd() + size * 1.6)), n = rim.length, w = lcg(i * 31 + 7);
    slabs.push({ c, size, thick });
    const ring = (make: (p: THREE.Vector3, k: number) => THREE.Vector3, e: number, d: (r: number) => number): number => { const at = pos.length / 3; rim.forEach((p, k) => { const q = make(p, k); push(q, i, e, d(q.length())); }); return at; };
    const strip = (a: number, b: number, under = false) => { for (let k = 0; k < n; k++) { const m = (k + 1) % n; if (under) index.push(a + k, b + k, a + m, b + k, b + m, a + m); else index.push(a + k, a + m, b + k, b + k, a + m, b + m); } };
    const lie = (p: THREE.Vector3, f: number) => new THREE.Vector3().copy(c).multiplyScalar(1 - f).addScaledVector(p, f).normalize();
    // outside: smooth, sphere-exact
    let last = -1; for (const f of TOP) { const at = ring((p) => lie(p, f), size * (1 - f), () => -1); if (last >= 0) strip(last, at); last = at; }
    const mid = push(c.clone(), i, size, -1); for (let k = 0; k < n; k++) index.push(last + k, last + ((k + 1) % n), mid);
    // broken sides: ragged ledges, each step further in
    last = -1; const jag = rim.map(() => w());
    for (const [inset, depth] of WALL) { const at = ring((p, k) => { const j = (jag[k] - 0.5) * 0.5 + (jag[(k * 3 + 1) % n] - 0.5) * 0.35 + (w() - 0.5) * 0.35, z = depth * (1 + (inset ? j * 0.5 : 0)); return lie(p, 1 - inset * (1 + j * 1.6) - (inset ? 0.02 * w() : 0)).multiplyScalar(1 - thick * z); }, 0, (r) => 1 - r); if (last >= 0) strip(last, at, true); last = at; }
    // underside: a keel, thickest in the middle
    for (const f of UNDER) { const at = ring((p) => lie(p, f * (0.85 + 0.3 * w())).multiplyScalar(1 - thick * (1.12 + 0.30 * w())), 0, (r) => 1 - r); strip(last, at, true); last = at; }
    const keel = push(c.clone().multiplyScalar(1 - thick * 1.35), i, 0, thick * 1.35); for (let k = 0; k < n; k++) index.push(last + k, keel, last + ((k + 1) % n)); yield;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); yield; g.setAttribute('aSlab', new THREE.BufferAttribute(new Float32Array(info), 3)); yield;
  g.setIndex(new THREE.BufferAttribute(pos.length / 3 > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1)); yield;

  const N = 192, px = new Uint8Array(N * N), dark = (x: number, y: number) => {
    let qx = (x + 0.5) / N * 2 - 1, qy = (y + 0.5) / N * 2 - 1; const r = Math.hypot(qx, qy); if (r > 0.999) { qx *= 0.999 / r; qy *= 0.999 / r; } const r2 = qx * qx + qy * qy, s = 2 * Math.sqrt(1 - r2); v.set(qx * s, qy * s, 1 - 2 * r2);
    let a = -9, b = -9; for (const p of seeds) { const d = p.dot(v); if (d > a) { b = a; a = d; } else if (d > b) b = d; } const e = Math.sqrt(2 - 2 * b) - Math.sqrt(2 - 2 * a); return Math.max(0, 255 * (1 - e / 0.2));
  }; for (let y = 0, k = 0; y < N; y++) { for (let x = 0; x < N; x++, k++) px[k] = dark(x, y); if (y % 8 === 7) yield; }
  const gaps = new THREE.DataTexture(px, N, N, THREE.RedFormat); gaps.unpackAlignment = 1; gaps.minFilter = gaps.magFilter = THREE.LinearFilter; gaps.needsUpdate = true;
  return { geometry: g, slabs, gaps };
}
