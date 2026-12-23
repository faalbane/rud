/** What has been knocked over: rigid bodies just good enough to look at (gravity, eight corners against the ground, walls that stop them), stumps, leaves, papers, water. Nothing here has any effect on the game. */
import type { PlaceLayout } from '../../types.ts';
import type { Shape, Store } from './data.ts';
import type { Mover } from './draw.ts';
import { MODE } from './shader.ts';

export const BODIES = 132, STUMPS = 132, SWARMS = 40, JETS = 8;
const G = 9.8, CELL = 4, SPAN = 420;
interface Body { on: boolean; born: number; still: number; x: number; y: number; z: number; q: Float64Array; vx: number; vy: number; vz: number; wx: number; wy: number; wz: number; hx: number; hy: number; hz: number; cx: number; cy: number; cz: number; s: number; r: number; drag: number; soft: number }
/** Heights of the building blocks on a 4 m grid: nothing flies through a wall. */
export class Walls {
  readonly h = new Float32Array(SPAN * SPAN);
  *load(l: PlaceLayout): Generator<void, void, void> { this.h.fill(0); let n = 0; for (const s of l.structures) { const w = s.nx * s.sx, d = s.nz * s.sz, c = Math.cos(s.yaw), k = Math.sin(s.yaw); if (s.style === 'deck' || s.y > 3) continue; for (let a = -w / 2 + 2; a < w / 2; a += 3) for (let b = -d / 2 + 2; b < d / 2; b += 3) { const i = this.at(s.x + a * c + b * k, s.z - a * k + b * c); if (i >= 0) this.h[i] = Math.max(this.h[i], s.ny * s.sy); } if (++n % 24 === 0) yield; } }
  private at(x: number, z: number): number { const i = Math.floor(x / CELL) + SPAN / 2, j = Math.floor(z / CELL) + SPAN / 2; return i < 0 || j < 0 || i >= SPAN || j >= SPAN ? -1 : i + SPAN * j; }
  high(x: number, z: number): number { const i = this.at(x, z); return i < 0 ? 0 : this.h[i]; }
}

export class Loose {
  readonly bodies: Body[] = []; private nextStump = 0; private nextSwarm = 0; private nextJet = 0; private jetAt = new Float32Array(JETS).fill(-99); private swarmAt = new Float32Array(SWARMS).fill(-99); private acc = 0; awake = 0;
  /** `first`: the first of our slots in the small texture and among the movers. */
  constructor(private store: Store, private data: Float32Array, private movers: Mover[], private first: number, readonly walls: Walls, private floorAt: (x: number, z: number) => number) {
    for (let i = 0; i < BODIES; i++) this.bodies.push({ on: false, born: 0, still: 0, x: 0, y: 0, z: 0, q: new Float64Array([0, 0, 0, 1]), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, hx: 1, hy: 1, hz: 1, cx: 0, cy: 0, cz: 0, s: 1, r: 1, drag: 0.1, soft: 0 });
    const leaves = store.shapes.get('leaves')!, jet = store.shapes.get('jet')!; for (let i = 0; i < BODIES + STUMPS + SWARMS + JETS; i++) movers[first + i] = { shape: i < BODIES + STUMPS + SWARMS ? leaves : jet, x: 0, y: 0, z: 0, r: 1, on: false, mode: -1, far: 500, shadow: i < BODIES + STUMPS };
  }
  private write(slot: number, from: Float32Array, k: number): number { const o = (this.first + slot) * 16; for (let i = 0; i < 16; i++) this.data[o + i] = from[k + i]; return o; }
  /** Object k (offset in `from`) leaves its place with velocity v. Things with a cut height leave a stump. */
  knock(shape: readonly Shape[], from: Float32Array, k: number, vx: number, vy: number, vz: number, now: number, scorch: number): void {
    const s0 = shape[0], s = from[k + 3], tree = s0.name.length > 4 && TREE.test(s0.name), cut = tree ? 0.5 / s : s0.cut, b = s0.box, i = this.room(), B = this.bodies[i], M = this.movers[this.first + i], y0 = from[k + 1], sp = Math.hypot(vx, vy, vz), cap = Math.min(1, 42 / Math.max(1, sp)); let o = this.write(i, from, k);
    const seed = from[k + 11], lo = cut > 0 ? cut : b[1], h = (b[4] - lo) * s, r1 = (n: number) => { const v = Math.sin(seed * 91.7 + n * 13.7) * 4375.5; return v - Math.floor(v); }; const crown = tree ? 0.42 : 1;
    B.on = true; B.born = now; B.still = 0; B.s = s; B.cx = ((b[0] + b[3]) / 2) * (tree ? 0 : 1); B.cy = (lo + b[4]) / 2; B.cz = ((b[2] + b[5]) / 2) * (tree ? 0 : 1); B.hx = ((b[3] - b[0]) / 2) * s * crown; B.hy = h / 2; B.hz = ((b[5] - b[2]) / 2) * s * crown; if (h > 5 && !tree) { B.hx = Math.min(B.hx, 0.6); B.hz = Math.min(B.hz, 0.3); B.cx *= 0.5; }
    for (let j = 0; j < 4; j++) B.q[j] = from[k + 4 + j]; turn(B.q, B.cx * s, B.cy * s, B.cz * s, T); B.x = from[k] + T[0]; B.y = y0 + T[1]; B.z = from[k + 2] + T[2]; B.r = Math.hypot(B.hx, B.hy, B.hz); const floor = from[k + 15]; B.drag = tree ? 0.5 : h > 5 ? 0.12 : 0.18; B.soft = tree ? 1 : 0;
    const big = Math.max(B.hx, B.hy, B.hz), slow = tree ? 0.28 : h > 5 ? 0.55 : 0.8; B.vx = vx * cap * slow; B.vz = vz * cap * slow; B.vy = Math.max(1.5, vy * cap * 0.4) + Math.min(7, sp * 0.16) * (0.6 + 0.8 * r1(1)) * (tree ? 0.4 : 1); const push = Math.hypot(B.vx, B.vz), w = Math.min(9, (push * (tree ? 0.8 : 1)) / Math.max(0.6, big)), ax = vz / Math.max(1, Math.hypot(vx, vz)), az = -vx / Math.max(1, Math.hypot(vx, vz)), sg = h > 5 && !tree ? -1 : 1; B.wx = ax * w * sg + (r1(2) - 0.5) * 2; B.wy = (r1(3) - 0.5) * 5; B.wz = az * w * sg + (r1(4) - 0.5) * 2;
    M.shape = shape; M.on = true; M.r = B.r + 1.5 * (tree ? 2 : 1); M.mode = s0.mode === MODE.tube ? MODE.tube : -1; if (tree) M.mode = MODE.tree; M.far = 700; const d = this.data; d[o + 12] = cut; d[o + 13] = tree ? 1 : 0.35 + 0.6 * r1(5); d[o + 14] = tree ? from[k + 14] : 0; d[o + 15] = floor; if (!tree) for (let j = 0; j < 3; j++) d[o + 8 + j] *= 1 - 0.7 * scorch; this.place(i);
    if (cut > 0) { const j = this.nextStump++ % STUMPS, S = this.movers[this.first + BODIES + j]; o = this.write(BODIES + j, from, k); d[o + 12] = -cut; d[o + 13] = 0; d[o + 14] = tree ? from[k + 14] : 0; S.shape = shape; S.on = true; S.x = from[k]; S.y = y0; S.z = from[k + 2]; S.r = 2; S.mode = tree ? MODE.rigid : -1; S.far = 260; }
    if (tree) { const n = 4, R = Math.min(b[3] - b[0], b[4] - b[1]) * 0.4 * s; for (let q = 0; q < n; q++) this.swarm(from[k] + (r1(q) - 0.5) * R, y0 + (b[4] * 0.62 + (r1(q + 9) - 0.5) * 2) * s, from[k + 2] + (r1(q + 5) - 0.5) * R, vx * 0.35, vy * 0.2 + 2, vz * 0.35, R, s0.name.startsWith('cherry') ? 2 : 0, floor, now, 1); }
    else if (s0.name === 'mailbox' || s0.name === 'newsrow' || s0.name === 'trash') this.swarm(from[k], y0 + 0.8, from[k + 2], vx * 0.5, Math.max(3, vy) + 3, vz * 0.5, 0.4, 1, floor, now, s0.name === 'trash' ? 0.4 : 1);
    else if (s0.name === 'hydrant') { const j = this.nextJet++ % JETS, J = this.movers[this.first + BODIES + STUMPS + SWARMS + j], e = (this.first + BODIES + STUMPS + SWARMS + j) * 16; d.set([from[k], y0 + 0.06, from[k + 2], 1, 0, 0, 0, 1, 1, 1, 1, seed, 0, 0, 0, y0], e); this.jetAt[j] = now; J.on = true; J.x = from[k]; J.y = y0 + 4; J.z = from[k + 2]; J.r = 7; J.far = 600; }
  }
  /** Whose place the next one takes: a free one, else the oldest of the small things, last of all a tree or a lamp. */
  private room(): number { let i = 0, low = Infinity; for (let j = 0; j < BODIES; j++) { const b = this.bodies[j], w = b.on ? b.born + (b.r > 1.5 ? 1e6 : 0) : -1; if (w < low) { low = w; i = j; } } return i; }
  /** A puff of small flat things. sort: 0 leaves, 1 papers, 2 petals. */
  swarm(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, sort: number, floor: number, now: number, share: number): void {
    const j = this.nextSwarm++ % SWARMS, S = this.movers[this.first + BODIES + STUMPS + j], o = (this.first + BODIES + STUMPS + j) * 16, sp = Math.hypot(vx, vy, vz), c = Math.min(1, 26 / Math.max(1, sp)); this.data.set([x, y, z, 1, vx * c, vy * c, vz * c, share, 1, 1, 1, (j * 0.618) % 1, now, r, sort, floor], o); this.swarmAt[j] = now; S.shape = this.store.shapes.get(sort === 1 ? 'papers' : 'leaves')!; S.on = true; S.x = x; S.y = y - 2; S.z = z; S.r = 24; S.far = 260;
  }
  private place(i: number): void { const B = this.bodies[i], o = (this.first + i) * 16, d = this.data, M = this.movers[this.first + i]; turn(B.q, B.cx * B.s, B.cy * B.s, B.cz * B.s, T); d[o] = B.x - T[0]; d[o + 1] = B.y - T[1]; d[o + 2] = B.z - T[2]; for (let j = 0; j < 4; j++) d[o + 4 + j] = B.q[j]; M.x = B.x; M.y = B.y; M.z = B.z; }
  update(dt: number, now: number): void {
    this.awake = 0; this.acc = Math.min(this.acc + dt, 0.1); const h = 1 / 60; while (this.acc >= h) { this.acc -= h; for (let i = 0; i < BODIES; i++) if (this.bodies[i].on && this.bodies[i].still < 0.6) this.step(this.bodies[i], h); }
    for (let i = 0; i < BODIES; i++) if (this.bodies[i].on && this.bodies[i].still < 0.6) { this.awake++; this.place(i); }
    for (let j = 0; j < JETS; j++) { const M = this.movers[this.first + BODIES + STUMPS + SWARMS + j]; if (!M.on) continue; const t = now - this.jetAt[j]; this.awake++; this.data[(this.first + BODIES + STUMPS + SWARMS + j) * 16 + 7] = Math.min(1, t * 5) * (t < 70 ? 1 : Math.max(0, 1 - (t - 70) / 12)); if (t > 84) M.on = false; }
    for (let j = 0; j < SWARMS; j++) if (this.movers[this.first + BODIES + STUMPS + j].on && now - this.swarmAt[j] > 26) this.movers[this.first + BODIES + STUMPS + j].on = false;
  }
  private step(B: Body, h: number): void {
    B.vy -= G * h; const dr = Math.exp(-B.drag * h), q = B.q; B.vx *= dr; B.vz *= dr; B.vy *= dr; const wd = Math.exp(-(0.15 + B.drag) * h); B.wx *= wd; B.wy *= wd; B.wz *= wd;
    const ox = B.x, oz = B.z; B.x += B.vx * h; B.y += B.vy * h; B.z += B.vz * h; if (this.walls.high(B.x, B.z) > B.y - B.hy * 0.5) { if (this.walls.high(B.x, oz) > B.y) { B.vx *= -0.35; B.x = ox; } if (this.walls.high(ox, B.z) > B.y) { B.vz *= -0.35; B.z = oz; } B.wy += (B.vx - B.vz) * 0.05; }
    const nx = q[0] + 0.5 * h * (B.wx * q[3] + B.wy * q[2] - B.wz * q[1]), ny = q[1] + 0.5 * h * (B.wy * q[3] + B.wz * q[0] - B.wx * q[2]), nz = q[2] + 0.5 * h * (B.wz * q[3] + B.wx * q[1] - B.wy * q[0]), nw = q[3] - 0.5 * h * (B.wx * q[0] + B.wy * q[1] + B.wz * q[2]), l = 1 / Math.hypot(nx, ny, nz, nw); q[0] = nx * l; q[1] = ny * l; q[2] = nz * l; q[3] = nw * l;
    const floor = this.floorAt(B.x, B.z); let deep = 0, touch = 0, upright = false;
    if (B.y - floor < B.r) { // eight corners against the ground: the box's three half axes, turned, plus or minus each
      const { hx, hy, hz } = B, ix = 3 / (hy * hy + hz * hz + 0.01), iy = 3 / (hx * hx + hz * hz + 0.01), iz = 3 / (hx * hx + hy * hy + 0.01); turn(q, hx, 0, 0, X); turn(q, 0, hy, 0, Y); turn(q, 0, 0, hz, Z);
      const tree = B.soft > 0, up = Y[1] / hy, tall = tree && Math.abs(up) > 0.5; for (let c = 0; c < (tree ? 10 : 8); c++) { // a tree is a stick with two rings of branches: it can neither stand on its head nor stay upright
        const ring = c & 2 ? 0.55 : 0.8, k0 = !tree ? 1 : c > 7 ? 0 : ring, s0 = c & 1 ? k0 : -k0, s1 = !tree ? (c & 2 ? 1 : -1) : c > 7 ? (c & 1 ? 1 : -1) : c & 2 ? 0.6 : 0.1, s2 = c & 4 ? k0 : -k0, ry = s0 * X[1] + s1 * Y[1] + s2 * Z[1], y = B.y + ry - floor; if (y > 0) continue; const rx = s0 * X[0] + s1 * Y[0] + s2 * Z[0], rz = s0 * X[2] + s1 * Y[2] + s2 * Z[2]; touch++; deep = Math.max(deep, -y); const ux = B.vx + B.wy * rz - B.wz * ry, uy = B.vy + B.wz * rx - B.wx * rz, uz = B.vz + B.wx * ry - B.wy * rx; if (uy > 0) continue;
        // push along +Y: r x n = (-rz, 0, rx), through the inertia of the box
        inv(q, ix, iy, iz, -rz, 0, rx, V); const k = 1 + (V[2] * rx - V[0] * rz), e = B.soft ? 0.05 : uy < -1.2 ? 0.34 : 0, j = (-(1 + e) * uy) / k; B.vy += j; B.wx += V[0] * j; B.wy += V[1] * j; B.wz += V[2] * j;
        const ut = Math.hypot(ux, uz); if (ut > 1e-3) { const tx = ux / ut, tz = uz / ut, ax = ry * tz, ay = rz * tx - rx * tz, az = -ry * tx; inv(q, ix, iy, iz, ax, ay, az, V); const kt = 1 + (V[0] * ax + V[1] * ay + V[2] * az), f = Math.min(0.55 * j, ut / kt); B.vx -= tx * f; B.vz -= tz * f; B.wx -= V[0] * f; B.wy -= V[1] * f; B.wz -= V[2] * f; }
      }
      if (tall) { const l = Math.hypot(Y[0], Y[2]), a = l > 0.02 ? Y[0] / l : 1, b = l > 0.02 ? Y[2] / l : 0, k = 3 * h * Math.sign(up); B.wx += b * k; B.wz -= a * k; B.still = 0; upright = true; }
    }
    if (deep > 0) B.y += deep * 0.5; const e = B.vx * B.vx + B.vy * B.vy + B.vz * B.vz + (B.wx * B.wx + B.wy * B.wy + B.wz * B.wz) * 0.2; if (touch && e < 0.12 && !upright) B.still += h; else B.still = 0; if (touch > 1) { const s = Math.exp(-1.6 * h); B.wx *= s; B.wy *= s; B.wz *= s; }
  }
  reset(): void { for (const b of this.bodies) b.on = false; for (let i = 0; i < BODIES + STUMPS + SWARMS + JETS; i++) this.movers[this.first + i].on = false; this.nextStump = this.nextSwarm = this.nextJet = 0; this.acc = 0; }
}
export const TREE = /^(plane|maple|lime|young|conifer|fanpalm|datepalm|cherry)/;
const T = new Float64Array(3), V = new Float64Array(3), U = new Float64Array(3), X = new Float64Array(3), Y = new Float64Array(3), Z = new Float64Array(3);
/** out = q * v */
export function turn(q: ArrayLike<number>, x: number, y: number, z: number, out: Float64Array): void { const a = q[0], b = q[1], c = q[2], w = q[3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); out[0] = x + w * tx + b * tz - c * ty; out[1] = y + w * ty + c * tx - a * tz; out[2] = z + w * tz + a * ty - b * tx; }
/** Inverse inertia of a turned box times a vector. */
function inv(q: Float64Array, ix: number, iy: number, iz: number, x: number, y: number, z: number, out: Float64Array): void { back[0] = -q[0]; back[1] = -q[1]; back[2] = -q[2]; back[3] = q[3]; turn(back, x, y, z, U); turn(q, U[0] * ix, U[1] * iy, U[2] * iz, out); }
const back = new Float64Array(4);
