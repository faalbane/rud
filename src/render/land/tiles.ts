/**
 * The town's ground as instances of one square of 96 m: a plot with its pavement and kerb in the middle, half a street on every side. The vertex shader
 * bends it to what is really there (sides without a street, ramps, slopes, craters) from five texels per square, so a new place is 1,225 x 5 numbers.
 */
import * as THREE from 'three';
import type { PlaceLayout } from '../../types.ts';
import { isMirror } from '../passes.ts';
import { SIGHT } from '../sight.ts';
import { AWAY } from '../stretch.ts';
import { CORNER, diceOf, HALF, hash, KINDS, lowDecks, Plots, WALK } from './height.ts';

/** Most squares each way that fit on the land field. */
export const SPAN = 36;
const E = 48 - HALF, C = E - CORNER;
/** Zones of the mesh: carriageway, kerbstone, everything inside. */
const ROAD = 0, STONE = 1, PLOT = 2;

/** One quadrant is worked out, the other three are its mirror images. `along`: metres from the middle of a side towards the corner; `arc`: pieces of the corner; `road`, `walk`: distances of the rings from the kerb. */
function square(along: number[], arc: number, road: number[], walk: number[], fine: boolean | null, inner: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], zone: number[] = [], idx: number[] = [];
  /** Points of the kerb line of a quadrant: place, direction outwards, place on the outer square, metres along. */
  const line: { x: number; z: number; nx: number; nz: number; ox: number; oz: number; s: number; corner: boolean }[] = [];
  for (const a of along) line.push({ x: a, z: E, nx: 0, nz: 1, ox: a, oz: 48, s: a, corner: false });
  for (let i = 1; i < arc; i++) { const t = i / arc, g = (t * Math.PI) / 2, nx = Math.sin(g), nz = Math.cos(g); line.push({ x: C + CORNER * nx, z: C + CORNER * nz, nx, nz, ox: t <= 0.5 ? C + (48 - C) * t * 2 : 48, oz: t <= 0.5 ? 48 : 48 - (48 - C) * (t * 2 - 1), s: C + CORNER * g, corner: true }); }
  for (let i = along.length - 1; i >= 0; i--) line.push({ x: E, z: along[i], nx: 1, nz: 0, ox: 48, oz: along[i], s: C + CORNER * Math.PI / 2 + C - along[i], corner: false });
  type Ring = { d: number; y: number; n: number /** 1 = the normal points outwards, 0 = up. */; z: number };
  const at = (p: (typeof line)[number], r: Ring): [number, number, number, number] => { // x, z, and the normal's share outwards
    if (r.d >= 0) { const w = r.d / HALF; return [p.x + (p.ox - p.x) * w, p.z + (p.oz - p.z) * w, 0, 0]; }
    if (r.d > -CORNER) return [p.x + p.nx * r.d, p.z + p.nz * r.d, 0, 0];
    const h = E + r.d; return p.corner ? [h, h, 0, 0] : p.nz ? [Math.min(p.x, h), h, 0, 0] : [h, Math.min(p.z, h), 0, 0];
  };
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); };
  const band = (o: Ring, i: Ring) => {
    for (let q = 0; q < 4; q++) { const sx = q & 1 ? -1 : 1, sz = q & 2 ? -1 : 1, first = pos.length / 3;
      for (const p of line) for (const r of [o, i]) { const [x, z] = at(p, r); pos.push(x * sx, r.y, z * sz); const l = Math.hypot(r.n, 1 - r.n) || 1; nor.push((p.nx * r.n * sx) / l, (1 - r.n) / l, (p.nz * r.n * sz) / l); uv.push(p.s, r.d); zone.push(r.z); }
      for (let k = 0; k < line.length - 1; k++) { const a = first + k * 2; quad(a, a + 1, a + 2, a + 3, sx * sz < 0); }
    }
  };
  for (let k = 0; k < road.length - 1; k++) band({ d: road[k], y: 0, n: 0, z: ROAD }, { d: road[k + 1], y: fine === null ? 1 : 0, n: 0, z: ROAD });
  if (fine === null) { /* so far away that a kerb is a third of a pixel: the carriageway runs into the pavement */ } else if (fine) { const p: Ring[] = [{ d: 0, y: 0, n: 0.94, z: STONE }, { d: -0.010, y: 0.86, n: 0.94, z: STONE }, { d: -0.022, y: 0.955, n: 0.5, z: STONE }, { d: -0.045, y: 1, n: 0.0, z: STONE }, { d: -0.16, y: 1, n: 0, z: STONE }]; for (let k = 0; k < p.length - 1; k++) band(p[k], p[k + 1]); }
  else { band({ d: 0, y: 0, n: 0.94, z: STONE }, { d: -0.03, y: 1, n: 0.6, z: STONE }); band({ d: -0.03, y: 1, n: 0, z: STONE }, { d: -0.16, y: 1, n: 0, z: STONE }); }
  for (let k = 0; k < walk.length - 1; k++) band({ d: walk[k], y: 1, n: 0, z: PLOT }, { d: walk[k + 1], y: 1, n: 0, z: PLOT });
  { const h = E + walk[walk.length - 1], first = pos.length / 3, n = inner, whole = Math.ceil(h), line2 = Array.from({ length: n + 1 }, (_, i) => (n >= whole ? Math.max(-h, Math.min(h, (i * 2 * whole) / n - whole)) : -h + (2 * h * i) / n)); // the plot; with squares of one or two metres its edge has the points of the pavement's
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { pos.push(line2[i], 1, line2[j]); nor.push(0, 1, 0); uv.push(0, -20); zone.push(PLOT); }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = first + i + j * (n + 1); idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); } }
  band({ d: HALF, y: -4, n: 0, z: ROAD }, { d: HALF, y: 0, n: 0, z: ROAD }); // a skirt: hides the seam to neighbours of another fineness on a slope
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aZone', new THREE.Float32BufferAttribute(zone, 1)); g.setIndex(idx); return g;
}
/** From where a kerb is no longer to be seen: four quarters and the skirt, 24 triangles for 98. What is street and what is plot the small program finds out by itself. */
function flat(): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], at = [-48, 0, 48], rim = [0, 1, 2, 5, 8, 7, 6, 3]; for (const z of at) for (const x of at) pos.push(x, 0, z); for (const i of rim) pos.push(pos[i * 3], -4, pos[i * 3 + 2]);
  for (const a of [0, 1, 3, 4]) idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); rim.forEach((a, i) => { const b = rim[(i + 1) & 7], c = 9 + i, d = 9 + ((i + 1) & 7); idx.push(a, b, c, b, d, c); });
  const n = pos.length / 3, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute('aZone', new THREE.Float32BufferAttribute(new Float32Array(n).fill(ROAD), 1)); g.setIndex(idx); return g;
}
const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);
/** Squares of one or two metres only where a crater or a furrow has to be bent into the ground, or on a slope: 22,000 triangles or 7,000. Flat streets look the same with 1,200, from one metre away to the horizon. */
const LODS = [
  () => square(steps(C), 8, [HALF, 9.2, 8.2, 7.2, 6.2, 5.2, 4.2, 3.2, 2.2, 1.2, 0.45, 0], [-0.16, -0.7, -1.3, -2.1, -3.2, -WALK], true, 2 * Math.ceil(E - WALK)),
  () => square([...steps(Math.floor(C / 2)).map((i) => i * 2), C], 6, [HALF, 8.2, 6.2, 4.2, 2.2, 0.45, 0], [-0.16, -1.3, -3.2, -WALK], true, Math.ceil(E - WALK)),
  () => square([0, 4, 5, 12, 24, 31, 32, C], 8, [HALF, 0], [-0.16, -1.3, -WALK], true, 6),
  () => square([0, 12, 24, 31, 32, C], 4, [HALF, 0], [-0.16, -1.3, -WALK], true, 6),
  () => square([0, 31, 32, C], 2, [HALF, 0], [-0.16, -WALK], false, 2),
  () => square([0, C], 2, [HALF, 0], [0, -WALK], null, 1),
  flat,
];
/** Distances (m, for a 55 degree lens) at which the next coarser mesh takes over. The first two: only where the ground is bent. From AWAY on the squares are drawn with the small program (#ifdef FAR in street.ts). */
const REACH = [30, 95, 60], FLAT = LODS.length - 1, FAR = FLAT - 1, COARSE = FAR - 1;

/** The numbers the shaders read, five texels per square:
 *  0  street west, east, north, south: 0 = none, else 1 + class
 *  1  kind, random number 0..1, 1 = touches water, 1 = outside the block map
 *  2  middle and half size of the group of squares it belongs to (stadium)
 *  3  a random number for each of the four streets, the same on both sides of the street; + 2 = a bridge begins here, its deck lies under the street
 *  4  class of the four crossings: north-west, north-east, south-west, south-east */
export const TEXELS = 5;

export class Tiles {
  readonly tTile: THREE.DataTexture; /** One for each fineness, and coarse squares around the subject for the mirrors alone. */ readonly meshes: THREE.Mesh[] = []; readonly uTile = { value: new THREE.Vector4() };
  private readonly many = new Int32Array(LODS.length + 1); private readonly list: Float32Array[] = []; private readonly attr: THREE.InstancedBufferAttribute[] = [];
  /** Per used square: index, middle, lowest and highest point. */
  private ids = new Float32Array(SPAN * SPAN); private x = new Float32Array(SPAN * SPAN); private z = new Float32Array(SPAN * SPAN); private h = new Float32Array(SPAN * SPAN); private n = 0; /** 1 = it lies on a slope, 2 = something has dug into it, 4 = it has a beach, whose line hangs on the corners of the mesh, 8 = a bridge begins here. */ private readonly bent = new Uint8Array(SPAN * SPAN);
  constructor(material: THREE.Material, far: THREE.Material, /** All that burns: middle x, z, how far it reaches. Flames are only in the large program. */ private readonly fire: THREE.Vector3, private readonly small: boolean) {
    this.tTile = new THREE.DataTexture(new Float32Array(SPAN * TEXELS * SPAN * 4), SPAN * TEXELS, SPAN, THREE.RGBAFormat, THREE.FloatType); this.tTile.needsUpdate = true;
    const shapes = LODS.map((make) => make()); for (const b of [...shapes, shapes[COARSE]]) {
      const g = new THREE.InstancedBufferGeometry(); g.index = b.index; for (const k in b.attributes) g.setAttribute(k, b.attributes[k]);
      const a = new Float32Array(SPAN * SPAN), at = new THREE.InstancedBufferAttribute(a, 1); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTile', at); g.instanceCount = 0; this.list.push(a); this.attr.push(at);
      const m = new THREE.Mesh(g, this.meshes.length < COARSE ? material : far); m.frustumCulled = false; m.name = `land streets ${this.meshes.length}`; const last = this.meshes.length === LODS.length; m.userData.mirror = last; if (last) m.onBeforeRender = (_r, _s, c) => { g.instanceCount = isMirror(c) ? this.many[LODS.length] : 0; }; this.meshes.push(m);
    }
  }
  /** Writes a place into the texture. `lift`: height of the ground at a point. */
  *load(l: PlaceLayout, lift: (x: number, z: number) => number, shore: (x: number, z: number) => number): Generator<void> {
    const P = Plots.of(l), g = l.grid, d = this.tTile.image.data as unknown as Float32Array, W = SPAN * TEXELS * 4; d.fill(0); this.n = 0; const nc = Math.min(P.nc, SPAN), nr = Math.min(P.nr, SPAN), kindAt = (c: number, r: number) => (c < 0 || r < 0 || c >= nc || r >= nr ? -1 : P.kind[c + P.nc * r]);
    this.uTile.value.set(g.x0 + P.c0 * g.pitch, g.z0 + P.r0 * g.pitch, g.pitch, 0);
    const klass = (axis: number, i: number, a: number, b: number) => streetClass(l, axis, i, a, b), stadium = KINDS.indexOf('stadium'), decks = lowDecks(l), over = (x: number, z: number, along: boolean) => (decks.some((q) => q.w > q.d === along && Math.abs(along ? q.z - z : q.x - x) < 1 && Math.abs(along ? q.x - x : q.z - z) < Math.max(q.w, q.d) + 40) ? 2 : 0);
    /** Does something cross at the north-west corner of square (c, r), or does a street only run straight on? */
    const side = (c: number, r: number) => (c < 0 || r < 0 || c >= nc || r >= nr ? 0 : P.sides[c + P.nc * r]), joint = (c: number, r: number) => { const a = side(c - 1, r - 1), b = side(c, r - 1), d = side(c - 1, r), e = side(c, r); return ((a | d) & 2 || (b | e) & 1) && ((a | b) & 8 || (d | e) & 4); };
    for (let r = 0; r < nr; r++) {
      for (let c = 0; c < nc; c++) {
        const k = P.kind[c + P.nc * r]; if (k < 0) continue; const s = P.sides[c + P.nc * r], o = r * W + c * TEXELS * 4, C0 = c + P.c0, R0 = r + P.r0, x = g.x0 + (C0 + 0.5) * g.pitch, z = g.z0 + (R0 + 0.5) * g.pitch;
        const w = s & 1 ? 1 + klass(2, C0, kindAt(c - 1, r), k) : 0, e = s & 2 ? 1 + klass(2, C0 + 1, k, kindAt(c + 1, r)) : 0, n = s & 4 ? 1 + klass(0, R0, kindAt(c, r - 1), k) : 0, u = s & 8 ? 1 + klass(0, R0 + 1, k, kindAt(c, r + 1)) : 0;
        d[o] = w; d[o + 1] = e; d[o + 2] = n; d[o + 3] = u; let wet = 1e9, lo = 1e9, hi = -1e9; for (let a = -48; a <= 48; a += 24) for (let b = -48; b <= 48; b += 24) { wet = Math.min(wet, shore(x + a, z + b)); const y = lift(x + a, z + b); lo = Math.min(lo, y); hi = Math.max(hi, y); }
        d[o + 4] = k; d[o + 5] = diceOf(l, C0, R0); d[o + 6] = wet < 14 ? 1 : 0; d[o + 7] = C0 < 0 || R0 < 0 || C0 >= g.cols || R0 >= g.rows ? 1 : 0;
        let a0 = c, a1 = c, b0 = r, b1 = r; if (k === stadium) { while (kindAt(a0 - 1, r) === k) a0--; while (kindAt(a1 + 1, r) === k) a1++; while (kindAt(c, b0 - 1) === k) b0--; while (kindAt(c, b1 + 1) === k) b1++; }
        d[o + 8] = g.x0 + (P.c0 + (a0 + a1 + 1) / 2) * g.pitch; d[o + 9] = g.z0 + (P.r0 + (b0 + b1 + 1) / 2) * g.pitch; d[o + 10] = ((a1 - a0 + 1) * g.pitch) / 2; d[o + 11] = ((b1 - b0 + 1) * g.pitch) / 2;
        d[o + 12] = hash(C0 * 2, R0 * 91 + 5) + over(x - 48, z, false); d[o + 13] = hash(C0 * 2 + 2, R0 * 91 + 5) + over(x + 48, z, false); d[o + 14] = hash(C0 * 91 + 3, R0 * 2 + 1) + over(x, z - 48, true); d[o + 15] = hash(C0 * 91 + 3, R0 * 2 + 3) + over(x, z + 48, true);
        for (let q = 0; q < 4; q++) d[o + 16 + q] = joint(c + (q & 1), r + (q >> 1)) ? 1 + Math.floor(hash(C0 + (q & 1) + 400, R0 + (q >> 1) + 77) * 6) : 0;
        const i = this.n++; this.ids[i] = c + r * SPAN; this.x[i] = x; this.z[i] = z; this.h[i] = hi - Math.min(lo, 0) > 1 ? hi : 0; this.bent[i] = (hi - lo > 0.4 ? 1 : 0) | (wet < 14 && KINDS[k] === 'wild' ? 4 : 0) | (Math.max(d[o + 12], d[o + 13], d[o + 14], d[o + 15]) >= 2 ? 8 : 0);
      }
      yield;
    }
    this.tTile.needsUpdate = true;
  }
  /** Something digs into the ground here. */
  dig(x: number, z: number, r: number): void { r += 48; for (let i = 0; i < this.n; i++) if (Math.abs(this.x[i] - x) < r && Math.abs(this.z[i] - z) < r) this.bent[i] |= 2; }
  reset(): void { for (let i = 0; i < this.n; i++) this.bent[i] &= 13; }
  /** Picks fineness and throws out what is not in view; mirrors look at the surroundings of the subject from every side. `see(x, y, z, r)`: distance corrected for the lens, or -1. */
  cull(see: (x: number, y: number, z: number, r: number) => number, subject: THREE.Vector3): void {
    const { list, attr, meshes, many, fire } = this, plain = SIGHT.rows * 0.4, away = SIGHT.rows * AWAY * SIGHT.ease; many.fill(0); // plain: from here on a kerb, 16 centimetres, is less than 0.4 of a pixel
    for (let i = 0; i < this.n; i++) {
      const d = see(this.x[i], this.h[i] * 0.5, this.z[i], 69 + this.h[i] * 0.5); if (Math.max(Math.abs(this.x[i] - subject.x), Math.abs(this.z[i] - subject.z)) < 340) list[LODS.length][many[LODS.length]++] = this.ids[i]; if (d < 0) continue;
      const e = d - 48, b = this.bent[i], k = b & 3 && e < REACH[1] ? (this.small && e > REACH[0] ? 1 : 0) : e < REACH[2] ? 2 : e < away || (fire.z > 0 && e < 900 && Math.max(Math.abs(this.x[i] - fire.x), Math.abs(this.z[i] - fire.y)) < fire.z + 48) ? 3 : e < plain || b & 4 ? COARSE : b & 11 && e < plain * 4 ? FAR : FLAT; list[k][many[k]++] = this.ids[i];
    }
    for (let k = 0; k < many.length; k++) { const n = many[k]; (meshes[k].geometry as THREE.InstancedBufferGeometry).instanceCount = n; meshes[k].visible = n > 0; if (n) { attr[k].clearUpdateRanges(); attr[k].addUpdateRange(0, n); attr[k].needsUpdate = true; } }
  }
}
/** 0 ordinary, 1 avenue (new asphalt, bus lane), 2 old (patched; cobbles in Paris), 3 industrial (concrete), 4 residential, 5 country road. The same along a whole line unless the plots on both sides say otherwise. */
function streetClass(l: PlaceLayout, axis: number, i: number, a: number, b: number): number {
  const K = (k: number) => KINDS[k], yard = (k: number) => k >= 0 && (K(k) === 'refinery' || K(k) === 'port' || K(k) === 'substation'), home = (k: number) => k < 0 || K(k) === 'suburb' || k > 8;
  if (a === 9 && b === 9) return 5; if (yard(a) && yard(b)) return 3; if (home(a) && home(b)) return 4; const h = hash(i * 7 + axis * 131, l.def.n * 977 + 13); return h < 0.24 ? 1 : h < 0.52 ? 2 : 0;
}
