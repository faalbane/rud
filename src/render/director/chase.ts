/**
 * Behind the ship: over the globe, down the dive, between the towers, over the Moon, at the docking port; and the home screen, which is the same ship seen from a better place.
 * The picture is composed about two things: where the nose points, and the edge of the world. While the ship flies level the limb lies in the upper third and the Earth fills the rest, so from
 * 2,000 m (a quarter of the way up a real sky) the camera looks well down on it; in a dive it looks along the ship and the target stands in the middle.
 */
import * as THREE from 'three';
import { GLOBE, SHIP, STACK } from '../../config.ts';
import type { SimView } from '../../types.ts';
import { above, along, clamp, damp, headTo, lerp, lookTo, newRig, rad, type Rig, smooth, softMin, Spring, type Subject, wrap } from './math.ts';
import type { Probe } from './probe.ts';
import { seat, Trip } from '../voyage.ts';

/** How far the edge of the world lies below the horizontal at this height, radians. The Earth in the picture is as large as sim.scale says. */
export const dipOf = (sim: SimView, height: number): number => { if (sim.world === 'moon') return rad(1.5); const R = (GLOBE.R * GLOBE.REAL) / Math.max(1, sim.scale); return Math.acos(R / (R + Math.max(0, height))); };
/** Metres above the ground, wherever we are. */
export const heightOf = (sim: SimView, y: number): number => (sim.globe ? sim.globe.height : sim.world === 'orbit' ? GLOBE.START[2] : y);

/** How quickly the camera takes up the ship's heading and nose (1/s), and how much of the rest it looks ahead into the turn: 0.12 s of it. */
const FOLLOW = 10, AHEAD = 1 + FOLLOW * 0.12;

export class Chase {
  readonly rig = newRig(); /** 0..1: speed as the eye should feel it. */ rush = 0; /** Metres to the ship. */ dist = 36;
  private yaw = 0; private pitch = 0; private bank = 0; private fov = new Spring(58); private back = new Spring(36); private lift = new Spring(6); private lag = new Spring(); private stack = 0; private low = 0; private room = 1; private last = 0; private hold = new Spring();
  private f = new THREE.Vector3(); private u = new THREE.Vector3(); private a = new THREE.Vector3(); private dockAt = new THREE.Vector3();

  /** Straight behind the ship, everything at rest. */
  snap(s: Subject, sim: SimView): void { this.yaw = s.yaw; this.pitch = s.pitch; this.bank = s.roll; this.last = s.speed; this.stack = sim.docked ? 1 : 0; this.low = 0; this.room = 1; this.rush = 0; this.lag.jump(0); this.hold.jump(0); this.fresh = true; }
  private fresh = true;
  /** The world has been turned and moved under us (event 'arrive'). Lengths and angles to the ship stay what they were. */
  turn(yaw: number): void { this.yaw += yaw; }

  update(s: Subject, sim: SimView, dt: number, probe: Probe, view: number, tall: number): Rig {
    const city = sim.world === 'city', moon = sim.world === 'moon', globe = !city && !moon, h = heightOf(sim, s.p.y), over = city ? s.p.y - probe.ground(s.p.x, s.p.z) : moon ? s.p.y - probe.ground(s.p.x, s.p.z) : 1e4, dive = sim.phase === 'entry' || (city && sim.phase === 'approach');
    const k = 1 - Math.exp(-FOLLOW * dt), dy = wrap(s.yaw - this.yaw), dp = s.pitch - this.pitch, yaw = this.yaw + dy * k, pitch = this.pitch + dp * k; this.yaw = yaw; this.pitch = pitch; this.bank = damp(this.bank, s.roll, 9, dt); this.stack = damp(this.stack, sim.docked ? 1 : 0, 1.6, dt);
    const slow = globe ? GLOBE.SPEED : moon ? 700 : 300, top = globe ? GLOBE.BURN_SPEED : moon ? 1500 : 800, fast = Math.pow(clamp((s.speed - slow * 1.05) / (top - slow * 1.05), 0, 1.15), 0.8); this.rush = damp(this.rush, fast, 5, dt);
    // Left behind for a moment when the engine lights: a few metres, not a jolt.
    const push = dt > 0 ? (s.speed - this.last) / Math.max(dt * s.rate, 1e-3) : 0; this.last = s.speed; this.lag.to(clamp(push / (globe || moon ? 220 : 40), -1.5, 4), 5, dt);
    this.low = damp(this.low, globe ? 0 : 1 - smooth(over, 45, moon ? 160 : 240), 3, dt);
    const dip = dipOf(sim, h), margin = globe ? rad(10.5) : rad(moon ? 7 : lerp(3.5, 10.5, smooth(over, 60, 900))), climb = 0.65, big = this.stack;
    // Round the globe the lens looks out, not down: what flies at the ship's own height (satellites, The Endurable) and the Moon must be in the picture. It looks down on a place once that is near.
    const lock = sim.globe?.lock, down = globe ? Math.max(1 - smooth(h, 1_000, 1_800), 0.6 * (lock ? 1 - smooth(lock.angle, 11, 26) : 0)) : 1, level = lerp(rad(5) + 0.55 * dip, dip + margin, down);
    const tilt = (p: number) => Math.max(rad(-88), softMin(p - rad(1.5), globe ? lerp(-level, p - rad(16 - 7 * big), smooth(p, rad(2), rad(28))) : -(dip + margin) + climb * Math.max(0, p), rad(12)) - big * rad(5));
    const L = tilt(pitch), E = pitch - L, side = smooth(E, rad(4), rad(38)); // side: how much of its back the ship shows
    // Faster = wider and closer, so the ship keeps its size while the world opens up around it.
    const wide = (globe ? 69 : 58) + 12 * fast + 3 * this.low, close = view === 1 ? 0.78 : 1, far = lerp(lerp(34, 38, side), 23, this.low) * close, keep = Math.tan(rad(29)) / Math.tan(rad(wide / 2)), ring = STACK.RADIUS * 2.7 * (0.6 + 0.4 * tall);
    const D = lerp(far * keep, ring, big), H = lerp(lerp(8, 2.5, side) * lerp(1, 0.6, this.low) * close, STACK.RADIUS * 0.75, big);
    if (this.fresh) { this.fresh = false; this.fov.jump(wide); this.back.jump(D); this.lift.jump(H); } else { this.fov.to(sim.phase === 'entry' ? 62 : wide, 4, dt); this.back.to(D, 4, dt); this.lift.to(H, 4, dt); }
    const f = along(yaw, L, this.f), u = above(yaw, L, this.u), r = this.rig; this.dist = this.back.x + this.lag.x; r.fov = this.fov.x;
    let ly = yaw + (dy - dy * k) * (AHEAD - 1), lp = tilt(pitch + (dp - dp * k) * (AHEAD - 1));
    if (view === 2) { r.p.copy(s.p).addScaledVector(s.f, big > 0.5 ? 30 : SHIP.LENGTH / 2 + 2).addScaledVector(above(s.yaw, s.pitch, u), 1.1); lp = s.pitch; ly = s.yaw; } else {
      r.p.copy(s.p).addScaledVector(f, -this.dist).addScaledVector(u, this.lift.x);
      if (!globe) { // a corner of a house between us and the ship: come closer at once, ease back later
        let t = 1; if (city && r.p.y < 420) { const y = s.p.y + 1.5; t = probe.ray(sim, s.p.x, y, s.p.z, r.p.x, r.p.y, r.p.z); if (t < 1) t = Math.max(0.22, t - 0.08); } this.room = t < this.room ? damp(this.room, t, 28, dt) : damp(this.room, t, 3, dt); if (this.room < 0.999) r.p.lerp(this.a.copy(s.p).setY(s.p.y + 1.5), 1 - this.room);
        r.p.y = Math.max(r.p.y, probe.ground(r.p.x, r.p.z) + (moon ? 4 : 1.6));
      }
    }
    // Planet to city in one zoom: whatever the hands are doing, the place itself is held near the middle until the streets are there.
    const want = sim.phase === 'entry' && view !== 2 ? Math.sin(Math.PI * clamp(sim.phaseTime / 1.2, 0, 1)) : 0; this.hold.to(dive ? want : 0, 9, dt);
    if (this.hold.x > 0.01 && city) { const t = this.a.set(0, 25, 0).sub(r.p), l = t.length() || 1, y = wrap(Math.atan2(-t.x, -t.z) - ly), e = Math.asin(clamp(t.y / l, -1, 1)) - lp, w = this.hold.x * 0.8 * (1 - smooth(Math.hypot(y * Math.cos(lp), e), rad(20), rad(40))); ly += y * w; lp += e * w; }
    headTo(r, ly, lp, this.bank * 0.4); return r;
  }

  private trip = new Trip(); private place = { turn: 0, far: 0, rise: 0, fov: 50 };
  /** On the way to the Moon: once round the stack, from the Earth in its ring to the Moon in its ring. */
  voyage(s: Subject, sim: SimView, t: number, tall: number): Rig {
    const { f, w, r } = this.trip.set(sim.rocket.quat, t), P = this.place, g = this.rig; seat(t, P); const a = rad(P.turn), e = rad(P.rise), d = P.far * Math.pow(tall, 0.75), c = Math.cos(e);
    const mid = this.dockAt.copy(s.p).addScaledVector(f, lerp(30, 24, P.turn / 170)); g.p.copy(mid).addScaledVector(f, Math.cos(a) * c * d).addScaledVector(r, Math.sin(a) * c * d).addScaledVector(w, Math.sin(e) * d); g.fov = P.fov; this.m.lookAt(g.p, mid, w); g.q.setFromRotationMatrix(this.m); this.dist = d; this.rush = 0; return g;
  }
  private m = new THREE.Matrix4();

  /**
   * The docking mini-game: from above and behind, looking down so far that the edge of the Earth lies under ship and port (before pure black nobody sees that anything moves). Both are in the picture from the
   * first second on: the further apart, the further away the lens; at the end it is close, and out to the side, so that the gap can be judged. Along whatever axis the ship has lined up on.
   */
  dock(s: Subject, sim: SimView, dt: number, tall: number, first: boolean): Rig {
    const gap = sim.dock ? sim.dock.distance : 0, last = 1 - smooth(gap, 4, 70), r = this.rig, over = rad(4), look = Math.min(rad(-22), s.pitch - rad(9)), line = look + over, bend = s.pitch - line, long = Math.min(gap, 110) + SHIP.LENGTH, d = Math.max(long * (Math.cos(bend) + Math.sin(bend) / 0.4), lerp(100, 68, last)) * (0.72 + 0.28 * tall);
    const port = this.dockAt.copy(s.p).addScaledVector(along(s.yaw, s.pitch, this.f), SHIP.LENGTH / 2 + gap + 2), want = this.a.copy(port).addScaledVector(along(s.yaw + rad(lerp(5, 24, last)), line, this.u), -d);
    if (first) r.p.copy(want); else { const v = s.rate * dt; r.p.addScaledVector(s.v, v); r.p.set(damp(r.p.x, want.x, 3, dt), damp(r.p.y, want.y, 3, dt), damp(r.p.z, want.z, 3, dt)); }
    port.y -= Math.tan(over) * d; lookTo(r, port); this.fov.to(50 + 8 * last, 2, dt); r.fov = this.fov.x; this.yaw = s.yaw; this.pitch = s.pitch; this.last = s.speed; this.rush = damp(this.rush, 0, 4, dt); this.dist = d; this.lag.jump(0); return r;
  }
}

// ── Home ──
/** How the home screen is framed: angle of the view to the ship's heading (to the right of it, so that the nose points left into the picture), metres, lens at the shape of the still, where in the frame the ship stands and where the limb. */
interface Frame { turn: number; far: number; fov: number; shape: number; x: number; y: number; limb: number }
const WIDE: Frame = { turn: 50, far: 42, fov: 42, shape: 1.6, x: 0.25, y: 0.25, limb: 0.32 }, TALL: Frame = { turn: 44, far: 52, fov: 50, shape: 0.625, x: 0.02, y: 0.3, limb: 0.3 };
/** The pose of the home screen in the frame of the ship (it flies along -Z, +Y away from the Earth), at height GLOBE.START[2]. `t` = seconds the screen has been up: at 0 it is exactly the still, then it drifts. */
export function homePose(aspect: number, t = 0, out: Rig = newRig()): Rig {
  const F = aspect < 1 ? TALL : WIDE, tan = Math.tan(rad(F.fov / 2)), dip = Math.acos(GLOBE.R / (GLOBE.R + GLOBE.START[2])), yaw = -rad(F.turn + 5 * Math.sin(t * 0.09)), pitch = -(dip + Math.atan(F.limb * tan)), far = F.far * (1 + 0.03 * Math.sin(t * 0.13));
  const f = along(yaw, pitch, out.p), ux = Math.sin(yaw) * Math.sin(pitch), uy = Math.cos(pitch), uz = Math.cos(yaw) * Math.sin(pitch), rx = Math.cos(yaw), rz = -Math.sin(yaw), a = F.x * tan * F.shape, b = F.y * tan; f.set(f.x + rx * a + ux * b, f.y + uy * b, f.z + rz * a + uz * b).normalize().multiplyScalar(-far);
  headTo(out, yaw, pitch, 0); const crop = aspect < 1 ? F.shape / Math.max(aspect, 1e-3) : F.shape / aspect; out.fov = crop < 1 ? (2 * Math.atan(tan * crop) * 180) / Math.PI : F.fov; return out; // as a picture that covers its frame is cropped
}
