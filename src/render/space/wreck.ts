/** What was up comes down: chunks of real satellites (and stations, and ring ships) falling on the city with their fire behind them, and their bits keeping the rocket company on the way in. */
import * as THREE from 'three';
import { ENTRY } from '../../config.ts';
import type { CityLayout, Quality, SatelliteDef, SimEvent } from '../../types.ts';
import { makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import type { FrameCtx } from '../module.ts';
import { coarse } from './coarse.ts';
import { lcg, smoothstep, worldOf } from './util.ts';
import { Streak, type Trails } from './trails.ts';

const PER_KIND = 8, V = () => new THREE.Vector3();
/** Burnt surface material that only shows what lies within aChunk.w of a point of the original, torn along a noisy edge and still glowing there. */
function chunkMaterial(): THREE.MeshStandardMaterial {
  const m = makeSurfMaterial({ crumple: true, feature: 2.4 }), base = m.onBeforeCompile, key = m.customProgramCacheKey(); m.side = THREE.DoubleSide; m.customProgramCacheKey = () => key + 'chunk';
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aChunk; varying vec4 vChunk;').replace(/vec3 transformed = rudCrumple\([^;]*;/, (x) => `${x} transformed -= aChunk.xyz; vChunk = aChunk;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vChunk;').replace('#include <alphamap_fragment>', 'float cut = vChunk.w * (0.72 + 0.5 * rudN1(vRObj * 0.8 + 7.0) + 0.12 * rudN1(vRObj * 3.7)) - distance(vRObj, vChunk.xyz); if (cut < 0.0) discard;')
      .replace('totalEmissiveRadiance += rEmit;', 'totalEmissiveRadiance += rEmit + vRState.z * (vec3(1.0, 0.20, 0.03) * 7.0 * exp(-cut * 1.6) + vec3(1.0, 0.16, 0.02) * 1.6 * smoothstep(0.55, 0.85, rN));');
  };
  return m;
}
interface Bit { sat: number; r: number; seed: number; age: number; readonly o: THREE.Vector3; readonly v: THREE.Vector3 }

export class Wreck {
  readonly object = new THREE.Group(); readonly mats: THREE.MeshStandardMaterial[];
  private sets = new Map<string, { mesh: THREE.InstancedMesh; state: THREE.InstancedBufferAttribute; chunk: THREE.InstancedBufferAttribute; geo: THREE.BufferGeometry }>(); private bits: Bit[] = []; private nBits = 0;
  private landed = new Float32Array(64).fill(-1); private at = V(); private q = new THREE.Quaternion(); private ax = V(); private m = new THREE.Matrix4(); private one = new THREE.Vector3(1, 1, 1); private n = new Map<string, number>();
  constructor(private models: ModelLibrary, quality: Quality, private trails: Trails) {
    this.mats = [chunkMaterial()]; this.object.name = 'wreck'; this.low = quality.tier === 'low'; for (let i = 0; i < 24; i++) this.bits.push({ sat: 0, r: 0, seed: 0, age: 0, o: V(), v: V() });
  }
  private low: boolean;
  private kind(s: SatelliteDef): string { return s.type === 'station' && s.r < 20 ? 'hotel' : s.type; }
  /** One pool per kind of thing up there; all of them have to exist before the warm-up. */
  private build(L: CityLayout): void {
    for (const s of L.satellites) {
      const k = this.kind(s); if (this.sets.has(k)) continue; let src = s.ring ? this.models.shipPart('hab', this.low ? 1 : 0) : this.models.satellite(s.type, s.r); if ((src.index?.count ?? 0) > (this.low ? 1500 : 12000)) { src.computeBoundingSphere(); src = coarse(src, src.boundingSphere!.radius / (this.low ? 16 : 40)); } /* torn, glowing and tumbling: nobody reads the fine print */ const g = new THREE.BufferGeometry(); g.index = src.index; for (const a of Object.keys(src.attributes)) g.setAttribute(a, src.attributes[a]);
      const mk = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(PER_KIND * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; }, state = mk('aState'), chunk = mk('aChunk'), mesh = new THREE.InstancedMesh(g, this.mats[0], PER_KIND); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0)); mesh.count = 1; this.sets.set(k, { mesh, state, chunk, geo: src }); this.object.add(mesh);
    }
  }
  reset(): void { this.nBits = 0; this.landed.fill(-1); }
  onEvent(e: SimEvent, f: FrameCtx): void {
    if (e.t !== 'deorbit') return; const s = f.sim.layout.satellites[e.sat], r = lcg(e.sat * 31 + 7), p = f.sim.rocket.pos;
    for (let i = 0; i < e.pieces && this.nBits < this.bits.length; i++) { const b = this.bits[this.nBits++], side = r() < 0.5 ? -1 : 1; b.sat = e.sat; b.r = Math.max(1.2, s.r * 0.16 * (0.7 + 0.6 * r())); b.seed = r(); b.age = 0; b.o.set(e.pos[0] - p[0], e.pos[1] - p[1], e.pos[2] - p[2]); b.v.set(side * (20 + 46 * r()) + (e.pos[0] - p[0]) * 1.5, 16 * r() - 4, -80 - 90 * r()); }
  }
  update(f: FrameCtx, ship: THREE.Vector3): void {
    const { sim, dt, time } = f, world = worldOf(sim), T = this.trails, p = this.at; if (!this.sets.size) this.build(sim.layout);
    if (world === 'orbit') { // sinking ahead of us, and lighting up as the air finds them
      const entry = sim.phase === 'entry' ? sim.phaseTime / ENTRY.DURATION : 0;
      for (let i = 0; i < this.nBits; i++) {
        const b = this.bits[i]; b.age += dt; b.v.multiplyScalar(Math.exp(-0.22 * dt)); b.v.y -= 7 * dt * (1 - entry); b.o.addScaledVector(b.v, dt); if (b.o.y < -95) b.v.y *= Math.exp(-3 * dt);
        const hot = Math.max(smoothstep(1.2, 4.5, b.age) * 0.75, smoothstep(0, 0.35, entry)), l = (90 + 380 * hot) * (0.7 + 0.6 * b.seed); if (hot < 0.02) continue;
        p.copy(ship).add(b.o); T.add(Streak.Comet, p.x, p.y, p.z, b.r * (1.1 + 0.6 * hot), -b.v.x * 0.35 + (b.seed - 0.5) * 20, l * 0.13, l, hot * (1 + 0.25 * Math.sin(time * 23 + b.seed * 40)), 0.12 * entry, b.seed, Math.min(1, hot * 2));
      }
    }
    this.n.clear(); const pieces = world === 'city' ? sim.orbital : null;
    if (pieces) for (let i = 0; i < pieces.length; i++) {
      const o = pieces[i], s = sim.layout.satellites[o.sat], seed = (o.id * 0.618034 + 0.13) % 1, sp = Math.hypot(o.vel[0], o.vel[1], o.vel[2]) || 1, down = o.landed; if (down && this.landed[i] < 0) this.landed[i] = time; const t = down ? time - this.landed[i] : 0;
      const dx = -o.vel[0] / sp, dy = -o.vel[1] / sp, dz = -o.vel[2] / sp; if (down) p.set(o.pos[0], o.pos[1], o.pos[2]); else p.set(o.prev[0], o.prev[1], o.prev[2]).lerp(this.ax.set(o.pos[0], o.pos[1], o.pos[2]), f.alpha);
      const L = 620 + 60 * o.r, flick = 0.9 + 0.1 * Math.sin(time * 27 + i * 2.3), fade = Math.exp(-Math.max(0, t - 2) * 0.16);
      if (t < 26) T.add(Streak.Comet, p.x, p.y, p.z, o.r * 1.05, dx * L, dy * L, dz * L, down ? 1.1 * Math.exp(-t * 2.4) : 1.15 * flick, Math.min(1, 0.55 + o.r * 0.06), seed, fade);
      if (!down) { T.glow(p.x, p.y, p.z, o.r * 8, 2.4 * flick); for (let k = 0; k < 2; k++) { const a = seed * 40 + k * 3 + time * 0.3, w = o.r * (3 + 3 * k), b = 24 + 46 * k; T.add(Streak.Comet, p.x + dx * b + Math.cos(a) * w, p.y + dy * b + Math.sin(a) * w * 0.6, p.z + dz * b + Math.sin(a) * w, o.r * 0.32, dx * L * 0.3, dy * L * 0.3, dz * L * 0.3, 0.9 * flick, 0.25, seed + 0.3 * k); } } // it does not come alone
      else if (o.pos[1] > -2) T.add(Streak.Comet, p.x, p.y + 1, p.z, o.r * 0.75, 6, o.r * (5.5 + flick), 4, 0.62 * flick * Math.exp(-t * 0.03), 0.85, seed + 0.4, smoothstep(0.1, 0.8, t));
      const k = this.kind(s), set = this.sets.get(k)!, slot = this.n.get(k) ?? 0; if (slot >= PER_KIND) continue; this.n.set(k, slot + 1);
      const P = set.geo.attributes.position, v = Math.floor(((seed * 7919) % 1) * P.count); set.chunk.setXYZW(slot, P.getX(v), P.getY(v), P.getZ(v), o.r * 1.25); set.state.setXYZW(slot, 0.55, 0.8, down ? 0.15 + 0.85 * Math.exp(-t * 0.12) : 1, seed);
      const turn = down ? this.landed[i] * 3.1 : time * 3.1; this.ax.set(seed - 0.5, 0.3, ((seed * 5.3) % 1) - 0.5).normalize(); set.mesh.setMatrixAt(slot, this.m.compose(p, this.q.setFromAxisAngle(this.ax, turn + seed * 9), this.one));
    }
    for (const [k, s] of this.sets) { const n = this.n.get(k) ?? 0; s.mesh.visible = n > 0; if (n) { s.mesh.count = n; s.mesh.instanceMatrix.needsUpdate = s.state.needsUpdate = s.chunk.needsUpdate = true; } }
  }
}
