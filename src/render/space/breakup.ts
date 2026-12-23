/** Takes library meshes apart along their own seams: every welded part (big ones cut into chunks) flies off as its own tumbling solid, on the GPU. */
import * as THREE from 'three';
import { makeSurfMaterial } from '../models/index.ts';
import { ENV_UNIFORMS } from '../env.ts';
import { HASH_GLSL } from './util.ts';

/** Same triangles, vertices split per piece, plus aPiece = centroid xyz and floor(size in dm) + seed. */
function dismantle(g: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const pos = g.attributes.position, idx = g.index, nt = (idx ? idx.count : pos.count) / 3, at = (i: number) => (idx ? idx.getX(i) : i), weld = new Map<string, number>(), root: number[] = [], id = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) { const k = `${Math.round(pos.getX(i) * 200)},${Math.round(pos.getY(i) * 200)},${Math.round(pos.getZ(i) * 200)}`; let w = weld.get(k); if (w === undefined) { w = root.length; weld.set(k, w); root.push(w); } id[i] = w; }
  const find = (a: number) => { while (root[a] !== a) a = root[a] = root[root[a]]; return a; };
  for (let t = 0; t < nt; t++) { const a = find(id[at(t * 3)]); for (let k = 1; k < 3; k++) { const b = find(id[at(t * 3 + k)]); if (b !== a) root[b] = a; } }
  const box = new Map<number, THREE.Box3>(), v = new THREE.Vector3(); for (let i = 0; i < pos.count; i++) { const r = find(id[i]); let b = box.get(r); if (!b) box.set(r, (b = new THREE.Box3())); b.expandByPoint(v.fromBufferAttribute(pos, i)); }
  const pieces = new Map<string, { n: number; c: THREE.Vector3; b: THREE.Box3 }>(), tri: { n: number; c: THREE.Vector3; b: THREE.Box3 }[] = [], c = new THREE.Vector3();
  for (let t = 0; t < nt; t++) {
    c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, at(t * 3 + k))); c.divideScalar(3); const r = find(id[at(t * 3)]), s = box.get(r)!.getSize(v), big = Math.max(s.x, s.y, s.z) > cell * 1.7;
    const key = big ? `${r}:${Math.round(c.x / cell)},${Math.round(c.y / cell)},${Math.round(c.z / cell)}` : String(r); let p = pieces.get(key); if (!p) pieces.set(key, (p = { n: pieces.size, c: new THREE.Vector3(), b: new THREE.Box3() })); for (let k = 0; k < 3; k++) p.b.expandByPoint(v.fromBufferAttribute(pos, at(t * 3 + k))); tri.push(p);
  }
  for (const p of pieces.values()) p.b.getCenter(p.c);
  const map = new Map<number, number>(), src: number[] = [], own: typeof tri = [], out = new Uint32Array(nt * 3); for (let i = 0; i < nt * 3; i++) { const a = at(i), p = tri[(i / 3) | 0], k = a * pieces.size + p.n; let j = map.get(k); if (j === undefined) { j = src.length; map.set(k, j); src.push(a); own.push(p); } out[i] = j; }
  const o = new THREE.BufferGeometry(); o.setIndex(new THREE.BufferAttribute(src.length > 65535 ? out : new Uint16Array(out), 1));
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) { const n = a.itemSize, A = a.array as Float32Array, B = new (A.constructor as Float32ArrayConstructor)(src.length * n); for (let i = 0; i < src.length; i++) for (let k = 0; k < n; k++) B[i * n + k] = A[src[i] * n + k]; o.setAttribute(name, new THREE.BufferAttribute(B, n, a.normalized)); }
  const P = new Float32Array(src.length * 4); own.forEach((p, i) => { const s = p.b.getSize(v).length(); P.set([p.c.x, p.c.y, p.c.z, Math.floor(s * 10) + ((p.n * 0.618034) % 1) * 0.98 + 0.01], i * 4); }); o.setAttribute('aPiece', new THREE.BufferAttribute(P, 4)); return o;
}

const MOVE = /* glsl */ `
float bAge = uBTime - aHit.x, bFar = distance(aPiece.xyz, aFrom.xyz), bT = max(bAge - bFar * aFrom.w, 0.0), bS = fract(aPiece.w), bSize = floor(aPiece.w) * 0.1; vec3 bR = h31(bS * 97.3 + aHit.y), bQ = h31(bS * 41.9 + aHit.y + 7.0), bAx = normalize(bR - 0.5 + 1e-3);
float bA = bT * (0.8 + 7.0 * bQ.x) / (0.6 + 0.18 * bSize), bC = cos(bA), bSn = sin(bA), bMv = (1.0 - exp(-aHit.z * bT)) / aHit.z, bG = (1.0 - smoothstep(aHit.w * 0.8, aHit.w, bAge)) * step(0.0, bAge), bCarry = dot(aGrav, aGrav) > 0.0 ? (1.0 - exp(-aHit.z * bAge)) / aHit.z : bAge; // nothing slows down up there
vBT = vec2(bT, step(bT, 0.0) + exp(-bFar * 0.10));
#define BROT(v) ((v) * bC + cross(bAx, (v)) * bSn + bAx * dot(bAx, (v)) * (1.0 - bC))
vec3 objectNormal = BROT(normal);`;
export interface BreakStyle { /** m/s, peak outward */ speed: number; drag: number; life: number; gravity: number; /** chunk edge for big parts, m */ cell: number; /** m/s at which the damage runs through it from where it was hit; everything at once if left out */ crack?: number }

export class Breakup {
  readonly group = new THREE.Group(); readonly mat: THREE.MeshStandardMaterial;
  private sets = new Map<string, { mesh: THREE.InstancedMesh; hit: THREE.InstancedBufferAttribute; drift: THREE.InstancedBufferAttribute; grav: THREE.InstancedBufferAttribute; from: THREE.InstancedBufferAttribute; next: number; until: number }>(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private size = new THREE.Vector3();
  constructor(kinds: { key: string; geometry: THREE.BufferGeometry; count: number }[], private style: (key: string) => BreakStyle, feature: number) {
    const m = (this.mat = makeSurfMaterial({ feature })), base = m.onBeforeCompile, key = m.customProgramCacheKey(); m.side = THREE.DoubleSide; m.customProgramCacheKey = () => key + 'breakup';
    m.onBeforeCompile = (s, r) => {
      base.call(m, s, r); s.uniforms.uBTime = ENV_UNIFORMS.uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${HASH_GLSL} attribute vec4 aPiece, aHit, aFrom; attribute vec4 aDrift; attribute vec3 aGrav; uniform float uBTime; varying vec2 vBT;`).replace('#include <beginnormal_vertex>', MOVE)
        .replace('#include <begin_vertex>', 'vec3 bDir = normalize((aPiece.xyz - aFrom.xyz) * 0.14 + aPiece.xyz * 0.05 + (bQ - 0.5) * 2.0); vec3 transformed = aPiece.xyz + BROT(position - aPiece.xyz) * bG + bDir * aDrift.w * (0.12 + bR.y * bR.y * 1.2) * (0.55 + 1.5 * exp(-bFar * 0.09)) / (1.0 + 0.10 * bSize) * bMv + aDrift.xyz * bCarry + aGrav * bT * bT * 0.5; if (bG <= 0.0) transformed = vec3(0.0);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vBT;').replace('totalEmissiveRadiance += rEmit;', 'totalEmissiveRadiance += rEmit * 0.2; { float h = smoothstep(0.58, 0.90, rudN1(vRObj * 0.9) * 0.6 + rudN1(vRObj * 4.1) * 0.4) * exp(-vBT.x * 1.3), k = h * min(vBT.y, 1.4); totalEmissiveRadiance += vec3(1.0, 0.20, 0.03) * h * 4.0 + vec3(1.0, 0.45, 0.12) * k * k * 22.0 * exp(-vBT.x * 2.5); }');
    };
    for (const k of kinds) {
      const g = dismantle(k.geometry, style(k.key).cell), mk = (n: number, name: string, fill = 0) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(k.count * n).fill(fill), n); g.setAttribute(name, a); return a; }, mesh = new THREE.InstancedMesh(g, m, k.count); mesh.frustumCulled = false; mesh.visible = false;
      this.sets.set(k.key, { mesh, hit: mk(4, 'aHit', 1e9), drift: mk(4, 'aDrift'), grav: mk(3, 'aGrav'), from: mk(4, 'aFrom'), next: 0, until: -1 }); this.group.add(mesh);
    }
  }
  /** Explode one instance standing at `world`, carried along at (vx, vy, vz); hit = where it was struck. */
  burst(key: string, world: THREE.Matrix4, vx: number, vy: number, vz: number, time: number, hit?: readonly number[]): void {
    const s = this.sets.get(key)!, st = this.style(key), i = s.next, v = this.v; s.next = (i + 1) % s.mesh.count; world.decompose(v, this.q, this.size); const k = 1 / this.size.x; if (hit) { v.set(hit[0] - v.x, hit[1] - v.y, hit[2] - v.z); } this.q.invert(); s.mesh.setMatrixAt(i, world); s.mesh.instanceMatrix.needsUpdate = true;
    if (hit) { v.applyQuaternion(this.q).multiplyScalar(k); s.from.setXYZW(i, v.x, v.y, v.z, st.crack ? 1 / (st.crack * k) : 0); } else s.from.setXYZW(i, 0, 0, 0, 0);
    v.set(vx, vy, vz).applyQuaternion(this.q).multiplyScalar(k); s.drift.setXYZW(i, v.x, v.y, v.z, st.speed * k); v.set(0, -st.gravity, 0).applyQuaternion(this.q).multiplyScalar(k); s.grav.setXYZ(i, v.x, v.y, v.z); s.hit.setXYZW(i, time, i * 13.7 + 1, st.drag, st.life);
    s.hit.needsUpdate = s.drift.needsUpdate = s.grav.needsUpdate = s.from.needsUpdate = true; s.mesh.visible = true; s.until = time + st.life;
  }
  update(time: number): void { for (const s of this.sets.values()) if (time > s.until) s.mesh.visible = false; }
  reset(): void { for (const s of this.sets.values()) { for (let i = 0; i < s.mesh.count; i++) s.hit.setX(i, 1e9); s.hit.needsUpdate = true; s.next = 0; s.until = -1; s.mesh.visible = false; } }
}
