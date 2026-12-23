/** The real Earth and everything around it: globe, fall, and the far ground of every town (earth.ts), its maps (maps.ts), the light on it (sky.ts), stars, hardware, pins. What changes on the way down goes by the height alone (LOOK in descent.ts). */
import * as THREE from 'three';
import type { PinView } from '../../contracts.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { LIGHT } from '../light/index.ts';
import type { PlaceLayout, Quality, SimEvent, Vec3 } from '../../types.ts';
import { LOOK, past } from '../../descent.ts';
import { realHeight } from '../../fall.ts';
import { spaceLayout } from '../../sim/places/space.ts';
import { Air, scattered } from './air.ts';
import { DISC, makeEarth } from './earth.ts';
import { Eye } from './eye.ts';
import { DEG, dot, EARTH, smooth } from './geo.ts';
import { Glow } from './glow.ts';
import { GROUND } from './ground.ts';
import { Hardware } from './hardware.ts';
import { Maps } from './maps.ts';
import { pins } from './pins.ts';
import { spotOf, STRAIT } from './places.ts';
import { GlobeLight } from './sky.ts';
import { makeStars } from './stars.ts';
import { earthAt, moonAt, Trip } from '../voyage.ts';

const DIR = `${import.meta.env.BASE_URL}assets/space3/`;
/** Turns a second by which the weather moves on: a thousand times too fast, and only just visible while the ship stands still. */
const DRIFT = 0.12 / 360;


export class Space implements PlaceModule {
  readonly object = new THREE.Group(); readonly eye = new Eye(); readonly maps: Maps; private disc = Object.assign(new THREE.Texture(), { flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter }); readonly air = new Air(); readonly light = new GlobeLight(); readonly earth: ReturnType<typeof makeEarth>; readonly stars: ReturnType<typeof makeStars>; readonly hardware: Hardware; readonly glow: Glow; readonly layout = spaceLayout();
  /** Pages that only move when they are told to (?freeze: tests, photographs): maps go to the card at once, or a second of fall goes by before the ground is sharp. */ eager = /[?&]freeze\b/.test(location.search);
  private m = new THREE.Matrix4(); private old = 0; /** Its direction, and what is right and up on its disc; ball space. */ private moon = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  constructor(private c: StageCtx) {
    this.object.name = 'space'; this.maps = new Maps(c.renderer, c.quality); this.earth = makeEarth(this.maps, this.air.target.texture, this.disc); const low = c.quality.tier === 'low'; this.stars = makeStars(low ? 2600 : 5200, this.earth.u); this.hardware = new Hardware(this.layout, this.maps.billow.tex, !low); this.glow = new Glow(this.layout, this.eager);
    this.object.add(this.earth.mesh, this.earth.over, this.stars.mesh, this.hardware.object, this.glow.mesh, this.air.mesh); const [m, x, y] = this.moon; m.fromArray(this.layout.moon).normalize(); x.crossVectors(new THREE.Vector3(0, 1, 0), m).normalize(); y.crossVectors(m, x);
  }
  /** What the first picture can do without. */
  rest(): void { this.maps.home(); void this.maps.rest(); void this.hardware.load(`${DIR}hardware.bin`).catch((e: unknown) => console.warn('[space] models', e)); new THREE.ImageLoader().load(`${DIR}moon.webp`, (i) => { this.disc.image = i; this.disc.needsUpdate = true; }); }
  *load(l: PlaceLayout): Generator<void, void, void> { this.want(l.def.n); yield; }
  /** On the Moon nothing of this but The Endurable, on the ship's nose or in the dust. What is left of the planet in the end is none of it: the stage knows. */
  shows(f: FrameCtx): boolean { return f.sim.world !== 'moon' || f.sim.docked; }
  want(place: number): void { this.maps.want(place); }
  /** For whoever jumps to a place instead of flying there (tests, photographs, replays): resolves when its close-ups are in the picture, whether frames are drawn or not. */
  async there(place: number): Promise<void> { this.want(place); for (const from = performance.now(); !this.maps.has(place) && performance.now() - from < 12_000;) { this.maps.update(this.eager ? 1 : 0.1, this.eager ? Infinity : 8 << 20); await new Promise((r) => setTimeout(r, 16)); } }
  /** Asked before anything is drawn or updated, so that no picture stands in the light of the one before it. */
  globeLight(f: FrameCtx): GlobeLight['out'] { if (!((f.voyage ?? -1) >= 0) && f.sim.world !== 'moon') { this.look(f); this.looked = true; } return this.light.out; }
  private looked = false; private look(f: FrameCtx): void { this.eye.update(f); this.light.update(f, this.eye, realHeight(f.sim)); }
  reset(): void { this.eye.home.reset(); this.light.reset(); this.hardware.reset(); this.glow.reset(); }
  pins(f: FrameCtx, w: number, h: number, out: PinView[]): PinView[] { return pins(f, this.eye, this.layout, w, h, out); }
  setQuality(_q: Quality): void {}
  onEvents(events: readonly SimEvent[], f: FrameCtx): void { for (const e of events) { if (e.t === 'lock' && e.place) this.want(e.place); else if (e.t === 'arrive') this.want(e.place); else if (e.t === 'satellite') this.hardware.hit(e, f); else if (e.t === 'impact') this.hardware.crash(e, f); else if (e.t === 'boom') this.hardware.blast(e.pos, f); this.glow.onEvent(e, f); } }

  update(f: FrameCtx): void {
    const { eye, earth, maps } = this, u = earth.u, s = f.sim, t = f.voyage ?? -1, trip = t >= 0, globe = trip || !!s.globe, away = s.world === 'moon' && !trip, high = trip ? Infinity : realHeight(s), blue = trip ? 0 : past(high, LOOK.sky); LIGHT.uThin.value = globe || away ? 0 : 1 - blue; LIGHT.uFar.value = away || trip ? 0 : 1 - past(high, LOOK.lamps); this.stars.mesh.visible = !away; if (away) { earth.mesh.visible = earth.over.visible = this.glow.mesh.visible = false; this.hardware.update(f, eye, 1); return; }
    u.uDrift.value = (u.uDrift.value + DRIFT * Math.min(f.realDt, 0.1)) % 1; if (trip) this.travel(f, t); else { this.since = Infinity; if (!this.looked) this.look(f); this.looked = false; } maps.update(this.eager ? 1 : f.realDt, this.eager || f.realDt > 0.3 ? Infinity : undefined); const L = this.light.sun, U = eye.up;
    this.air.update(f.renderer, eye.km, L[0] * U[0] + L[1] * U[1] + L[2] * U[2]);
    u.uUnproject.value.multiplyMatrices(this.m.copy(f.camera.matrixWorld).setPosition(0, 0, 0), f.camera.projectionMatrixInverse); const A = eye.seen; u.uToBall.value.copy(A.toBall); u.uUp.value.fromArray(A.up); u.uSun.value.fromArray(L); u.uDusk.value = this.light.dusk; { const N = this.light, l = N.lamp; u.uNight.value.set(l[0], l[1], l[2], trip ? 0.35 : N.dark); } if (!trip) { this.luna(this.moon[0], this.moon[1], this.moon[2], 1 / 0.0165); if (A !== eye) { for (const v of [u.uSun, u.uMoonX, u.uMoonY]) v.value.applyQuaternion(eye.home.q); this.v.copy(this.moon[0]).applyQuaternion(eye.home.q); this.luna(this.v, null, null, 1 / 0.0165); } } // sun and Moon stay where they are while the ball slides
    const up = L[0] * U[0] + L[1] * U[1] + L[2] * U[2]; u.uSunFlat.value.copy(u.uSun.value).addScaledVector(u.uUp.value, -up).normalize();
    u.uEye.value.set(eye.e, Math.atan(Math.sqrt(eye.e * (2 + eye.e))), 1 - Math.exp(-eye.km / 8.4), EARTH / eye.scaleCam); u.uCity.value = trip ? 0 : past(high, LOOK.light); u.uBlue.value = blue; u.uFall.value = trip ? 0 : past(high, LOOK.clouds) * 1.3; u.uStars.value = trip ? 1 : 1 - past(high, LOOK.stars); earth.uncover(globe ? 0 : f.town ?? past(high, LOOK.town), f.camera, !globe && f.dome !== false);
    const H = LIGHT.uSH.value as THREE.Vector3[]; u.uSkyUp.value.copy(H[0]).add(H[1]).sub(H[6]).sub(H[8]).max(ZERO);
    this.stars.px.value = Math.max(1, f.renderer.domElement.height / 1100); const day = smooth(-0.05, 0.5, up); this.hardware.update(f, eye, day); if (!trip) this.glow.update(f, eye, this.light.out.sun, this.hardware, 1 - blue, 1 - past(high, LOOK.signs));
    // the place ahead: thinner clouds, close-ups
    const lock = s.globe?.lock, n = s.globe ? lock?.place ?? 0 : s.place, spot = spotOf(n || maps.close[0].of); if (lock && lock.place !== this.old) { this.old = lock.place; this.want(lock.place); }
    if (spot) { const b = spot.basis.u; u.uAim.value.set(b[0], b[1], b[2], 0.75); }
    this.veil(f, up);
    this.axes(maps.close[0].of || maps.close[1].of || maps.close[2].of, u.uQ.value, u.uAxes.value, u.uLat.value); this.axes(maps.close[3].of, u.uQo.value, u.uAxesO.value, u.uLatO.value);
    if (eye.home.on && s.step === 0) maps.home(); const [w, m, near, old] = maps.close; u.uGrain.value = old.of === STRAIT ? 2.4 : 0.8; u.uOn.value.set(fade(near.on), fade(m.on), fade(w.on), fade(old.on)); u.tWide.value = w.sheet.tex; u.tOld.value = old.sheet.tex; u.uWide.value = w.map; u.uOld.value = old.map;
    if (!globe) { const o = s.origin ?? s.layout.def; this.ground(s.place, s.layout.def.squeeze, o.turn, o.lat, o.lon); }
  }
  /** The air of the whole Earth between the falling ship and its town: everything built stands behind the same blue as the ground around it, and no edge of the town shows. The sum is the one of earth.ts, for the direction of the town. */
  private veil(f: FrameCtx, sun: number): void {
    const u = this.earth.u, share = 1 - u.uBlue.value, V = LIGHT.uVeil.value; if (f.sim.globe || (f.voyage ?? -1) >= 0 || share < 0.002) { V.set(0, 0, 0, 0); return; }
    const c = f.camera.matrixWorld.elements, R = u.uEye.value.w, U = this.w, x = c[12], y = c[13], z = c[14], l = Math.hypot(x, y, z) || 1; U.set(x, y + R, z).normalize(); const cv = Math.max(0.05, y / l), el = -Math.asin(Math.min(1, (x * U.x + y * U.y + z * U.z) / l)), at = this.light.out.sun; // cv: how steeply it looks at the ground; el: how far down it looks
    const s0 = at.x * U.x + at.y * U.y + at.z * U.z, d0 = -(x * U.x + y * U.y + z * U.z), dx = -x - U.x * d0, dy = -y - U.y * d0, dz = -z - U.z * d0, sx = at.x - U.x * s0, sy = at.y - U.y * s0, sz = at.z - U.z * s0, az = Math.acos(Math.min(1, Math.max(-1, (dx * sx + dy * sy + dz * sz) / Math.max(1e-3, Math.hypot(dx, dy, dz) * Math.hypot(sx, sy, sz)))));
    const clear = 0.58 + 0.42 * smooth(1.5, 9, 1 / cv); /* as in earth.ts */ const S = scattered(this.eye.km, sun, az, el, this.v).multiply(u.uSunE.value).multiplyScalar(share * clear); V.set(S.x, S.y, S.z, share * (1 - Math.exp(-0.122 / (cv + 0.025 * Math.exp(-11 * cv)) * u.uEye.value.z * clear)));
  }
  private w = new THREE.Vector3();
  private v = new THREE.Vector3();
  /** The way to the Moon (voyage.ts). The sharp picture of it comes with the end of the world (doom), which needs it too; whoever is faster sees the small one. */
  sharp: THREE.Texture | null = null; private trip = new Trip(); private since = Infinity; private from: Vec3 = [0, 1, 0]; private x = new THREE.Vector3(); private y = new THREE.Vector3();
  private travel(f: FrameCtx, t: number): void {
    const { eye, trip } = this, u = this.earth.u; if (t < this.since) this.from = [...eye.up]; this.since = t; const d = trip.set(f.sim.rocket.quat, t); eye.leave(d.f, d.w, d.r, this.from, 0.30 * t, earthAt(t)); this.light.hold(d.sun, eye); this.glow.mesh.visible = false;
    const B = eye.toBall; this.luna(this.v.copy(d.f).applyMatrix3(B), this.x.copy(d.r).applyMatrix3(B).negate(), this.y.copy(d.w).applyMatrix3(B), moonAt(t)); if (this.sharp?.version) { u.tMoon.value = this.sharp; u.uDisc.value.set(0.5, (this.sharp.image as { height: number }).height / Math.SQRT2 / 2); }
  }
  /** Direction of the Moon, left and up on its disc, and its distance in its radii. */
  private luna(m: THREE.Vector3, x: THREE.Vector3 | null, y: THREE.Vector3 | null, far: number): void { const u = this.earth.u; u.uMoon.value.set(m.x, m.y, m.z, far); if (x) u.uMoonX.value.copy(x); if (y) u.uMoonY.value.copy(y); if (far > 60 && u.tMoon.value !== this.disc) { u.tMoon.value = this.disc; u.uDisc.value.set(...DISC); } }
  /** The eye and the axes of the world as seen from the middle of a place's close-ups. */
  private axes(n: number, q: THREE.Vector3, axes: THREE.Matrix3, lat: THREE.Vector2): void {
    const s = spotOf(n); if (!s) { q.set(9, 9, 9); return; } const { e, n: N, u: Up } = s.basis, E = this.eye.seen, high = this.eye.e, d = dot, U = E.up;
    const gx = U[0] - Up[0], gy = U[1] - Up[1], gz = U[2] - Up[2], h = -(gx * gx + gy * gy + gz * gz) / 2; // up . (U - up) without losing digits
    q.set(e[0] * gx + e[1] * gy + e[2] * gz + high * d(e, U), N[0] * gx + N[1] * gy + N[2] * gz + high * d(N, U), h + high * (1 + h));
    axes.set(d(e, E.x), d(e, E.y), d(e, E.z), d(N, E.x), d(N, E.y), d(N, E.z), d(Up, E.x), d(Up, E.y), d(Up, E.z)); lat.set(Math.sin(s.lat * DEG), Math.cos(s.lat * DEG));
  }
  private ground(n: number, squeeze: number, turn: number, lat: number, lon: number): void {
    const [w, m, near] = this.maps.close, t = turn * DEG, k = squeeze / EARTH, G = GROUND; G.uGroundAt.value.set(Math.cos(t) * k, Math.sin(t) * k, Math.sin(lat * DEG), Math.cos(lat * DEG));
    const on = (c: { of: number; on: number }): number => (c.of === n ? c.on : 0), wide = on(m) > 0 ? m : on(w) > 0 ? w : null; if (wide) { G.tGroundWide.value = wide.sheet.tex; G.uGroundWide.value.copy(wide.map); } else { G.tGroundWide.value = this.maps.day.tex; G.uGroundWide.value.set(0.5 / Math.PI, (lon * DEG + Math.PI) / (2 * Math.PI), -1 / Math.PI, 0.5 - lat * DEG / Math.PI); }
    G.tGroundNear.value = near.sheet.tex; G.uGroundNear.value.copy(near.map); G.uGroundK.value.set(fade(on(near)), 1.25 / squeeze, 0, (wide ? wide === m ? 6.25 : 31.25 : 610) / squeeze);
  }
}
const ZERO = new THREE.Vector3(), fade = (x: number): number => x * x * (3 - 2 * x);
export { headStartMaps } from './head.ts';
export async function createSpace(c: StageCtx): Promise<Space> { const s = new Space(c); c.early?.(s.object); await s.maps.first(); s.rest(); return s; } // the driver builds while the maps are being made
