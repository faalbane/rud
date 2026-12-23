/**
 * The crash on the Moon. No street and no houses to duck behind, but a ring of eighty metres in a blast of two hundred: this camera stands far enough away to see all of it, beside the line of flight, and
 * comes closer when the fire has gone out, to whatever is still rolling. As in town (crash.ts) "up" on the stick is always "away from me": it never leaves the cone behind the wreck.
 */
import * as THREE from 'three';
import type { SimView, Vec3 } from '../../types.ts';
import { CONE } from './crash.ts';
import { clamp, headTo, lerp, newRig, rad, type Rig, smooth, Spring, Spring3, type Subject, wrap } from './math.ts';
import { type Probe, walled } from './probe.ts';

const AZ = [46, -46, 34, -34, 60, -60, 20, -20, 6, -6].map(rad), EL = [0.24, 0.36, 0.14, 0.52, 0.8];
/** Ground is drawn as far as 640 m to either side (render/moon/common.ts REACH): the lens stays well inside. */
const WALL = 470;
/** Metres of blast at first contact, as the simulation has it (Moon.crash). */
const blast = (v: number) => 100 + 120 * clamp((v - 500) / 900, 0, 1);

export class LunarCrash {
  readonly rig = newRig(); /** A jump happened in this frame. */ cut = false; private leap = false; readonly at = new THREE.Vector3(); heading = 0; since = 0;
  private az = new Spring(); private el = new Spring(); private r = new Spring(); private wantAz = 0; private wantEl = 0.3; private wide = 260; private side = 1; private hub = new Spring3(); private spot = new THREE.Vector3(); private blind = 0; private calm = 0;
  /** The core has gone up: where, and how far away from it we are by now. */ private end: { at: THREE.Vector3; r: number; v: number } | null = null; private T = new THREE.Vector3(); private P = new THREE.Vector3(); private a = new THREE.Vector3(); private A = new THREE.Vector3();

  begin(sim: SimView, probe: Probe, hit: readonly number[], vel: Vec3, aspect: number): void {
    this.heading = Math.hypot(vel[0], vel[2]) > 5 ? Math.atan2(-vel[0], -vel[2]) : this.heading; this.since = this.blind = 0; this.calm = 9; this.end = null; this.spot.fromArray(hit); this.spot.y = Math.max(this.spot.y, probe.ground(hit[0], hit[2])); this.T.copy(this.spot); this.hub.jump(this.T); this.wide = clamp(blast(Math.hypot(vel[0], vel[1], vel[2])) * 1.55, 170, 340) * clamp(1.5 / aspect, 1, 1.35);
    this.choose(sim, probe, this.wide, aspect, 9); this.jump();
  }
  /** The best place to stand r metres from T: nothing in front of the lens, as little wall in the picture as possible. False: nothing better than `worst`. */
  private choose(sim: SimView, probe: Probe, r: number, aspect: number, worst: number): boolean {
    const { T, P } = this; let best = worst; for (const az of AZ) for (const el of EL) {
      let c = Math.abs(Math.abs(az) - rad(44)) * 0.8 + Math.abs(el - 0.26) * 1.1 + (this.since > 0.1 ? Math.abs(wrap(az - this.az.x)) * 0.5 : 0); if (c >= best) continue; this.place(az, el, r, T, P); const g = probe.ground(P.x, P.z) + 14; if (P.y < g) { c += (g - P.y) * 0.012; P.y = g; }
      if (probe.roof(sim, P.x, P.y, P.z, 12) > -Infinity) continue; const l = P.distanceTo(T), gap = (1 - probe.ray(sim, P.x, P.y, P.z, T.x, T.y + 12, T.z)) * l; c += clamp((gap - 24) / 40, 0, 4) + Math.max(0, walled(sim, probe, P, T, 56, aspect, l * 0.6) - 0.1) * 3; if (c < best) { best = c; this.wantAz = az; this.wantEl = Math.asin(clamp((P.y - T.y) / l, -0.2, 0.98)); }
    }
    return best < worst;
  }
  private place(az: number, el: number, r: number, c: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { const a = this.heading + az, k = Math.cos(el) * r; return out.set(c.x + Math.sin(a) * k, c.y + Math.sin(el) * r, c.z + Math.cos(a) * k); }
  private jump(): void { this.az.jump(this.wantAz); this.el.jump(this.wantEl); this.r.jump(this.wide); this.hub.jump(this.T); this.side = Math.sign(this.wantAz) || 1; this.leap = true; this.blind = this.calm = 0; }
  /** The core has gone up, and the Moon with it: nothing else is worth looking at any more. Backwards and over the middle of the valley: beyond its walls the Moon ends. */
  leave(at: THREE.Vector3): void { if (this.end) return; this.end = { at: at.clone(), r: 330, v: 200 }; this.wantAz = (at.x > 0 ? -1 : 1) * rad(36); this.az.jump(this.wantAz); this.leap = true; }

  update(sim: SimView, probe: Probe, s: Subject, dt: number, steer: number | undefined, aspect: number): Rig {
    const { T, P, A, rig: r } = this; this.cut = this.leap; this.leap = false; this.since += dt; this.calm += dt; if (steer !== undefined && Math.abs(wrap(steer - this.heading)) > 1e-4) { const d = wrap(this.heading - steer); this.heading = steer; this.az.x = wrap(this.az.x + d); this.wantAz = clamp(wrap(this.wantAz + d), -CONE, CONE); }
    if (this.end) { const E = this.end; E.r += E.v * dt; E.v *= Math.exp(-0.6 * dt); this.place(this.az.x, 0.27, E.r, E.at, P); P.x = clamp(P.x, -WALL, WALL); P.y = Math.max(P.y, probe.ground(P.x, P.z) + 45); r.p.copy(P); A.copy(E.at); A.y += 45; this.at.copy(E.at); return this.look(A, 54); }
    // The subject: between the piece in our hands and what is left of the ring. At first the place of the hit, then it moves over.
    T.copy(s.p); let far = 0; for (const b of sim.bodies) if (b.kind === 'ring' && !b.hidden) { this.a.fromArray(b.pos); far = this.a.distanceTo(T); if (far < 420) T.lerp(this.a, 0.66); else far = 0; } this.at.copy(T); const go = smooth(this.since, 0.5, 1.9); if (go < 1) T.lerp(this.spot, 1 - go);
    const near = clamp(108 + far * 0.8, 116, 270) * clamp(1.5 / aspect, 1, 1.35), want = lerp(this.wide, near, smooth(this.since, 1.1, 3.4)); this.wantAz = clamp(this.wantAz + this.side * rad(this.since < 1.4 ? 2 : 4) * dt, -CONE, CONE); if (Math.abs(this.wantAz) > CONE - 0.02) this.side = -this.side;
    this.hub.to(T, 4.5, dt); this.az.to(this.wantAz, 1.8, dt); this.el.to(this.wantEl, 1.8, dt); this.r.to(want, 2.2, dt); this.place(this.az.x, this.el.x, this.r.x, this.hub.p, P); P.x = clamp(P.x, -WALL, WALL); P.y = Math.max(P.y, probe.ground(P.x, P.z) + 9);
    const l = P.distanceTo(T), gap = (1 - probe.ray(sim, P.x, P.y, P.z, T.x, T.y + 6, T.z)) * l, inside = probe.roof(sim, P.x, P.y, P.z, 3) > -Infinity; this.blind = gap > 30 || inside ? this.blind + dt : Math.max(0, this.blind - 2 * dt);
    if ((this.blind > 0.45 || inside) && this.calm > 0.9) { const free = this.choose(sim, probe, want, aspect, 6); if (free) { this.place(this.wantAz, this.wantEl, want, T, this.a); const w = this.wide; if (inside || probe.ray(sim, P.x, P.y, P.z, this.a.x, this.a.y, this.a.z) < 1) { this.wide = want; this.jump(); this.wide = w; } this.calm = 0; } }
    r.p.copy(P); A.copy(this.hub.p); A.y += l * (0.05 + (aspect < 1 ? 0.27 : 0.15) * (1 - go)); /* the ring stands on the place of the hit: at first both are to be seen, below the headline */ return this.look(A, 56);
  }
  private look(at: THREE.Vector3, fov: number): Rig { const r = this.rig, d = this.a.copy(at).sub(r.p); headTo(r, Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)), 0); r.fov = fov; return r; }
}
