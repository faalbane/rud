/** The Earth under a town and the town on the Earth are one picture: the same eye, the same point, the same pixel, from orbit to the street. */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GLOBE, SIM_DT } from '../src/config.ts';
import { LOOK, past } from '../src/descent.ts';
import { realHeight } from '../src/fall.ts';
import { Director } from '../src/render/director.ts';
import type { FrameCtx } from '../src/render/module.ts';
import { Eye, SINK } from '../src/render/space3/eye.ts';
import { ballOf, bearingOf, cityToBall } from '../src/sim/globe.ts';
import { layoutOf, placeOf } from '../src/sim/places/index.ts';
import { createSim, initPhysics } from '../src/sim/sim.ts';
import type { Quat, SimEvent, Vec3 } from '../src/types.ts';

await initPhysics();
/** An upright phone, in pixels of its display. */
const W = 1290, H = 2236, v = new THREE.Vector3(), turned = new THREE.Matrix4();
/** Where a point of the Earth (ball space, radius 1 = the ground) stands in the picture that the shader draws, pixels from the middle; null = behind the lens. */
function onEarth(eye: Eye, cam: THREE.PerspectiveCamera, b: Vec3): [number, number] | null {
  const P = cam.projectionMatrix.elements, k = 1 + eye.e; eye.toWorld([b[0] - eye.up[0] * k, b[1] - eye.up[1] * k, b[2] - eye.up[2] * k], v).applyMatrix4(turned.copy(cam.matrixWorld).setPosition(0, 0, 0).invert()); return v.z < 0 ? [(-v.x / v.z) * P[0] * W / 2, (-v.y / v.z) * P[5] * H / 2] : null;
}
/** Where a point of the scene stands in it. */
function inScene(cam: THREE.PerspectiveCamera, x: number, y: number, z: number): [number, number] { v.set(x, y, z).project(cam); return [v.x * W / 2, v.y * H / 2]; }

test('a street corner of the town is on the same pixel as the same corner in the picture of the Earth, wherever the camera stands', () => {
  const eye = new Eye(), cam = new THREE.PerspectiveCamera(60, W / H, 1, 60_000), b: Vec3 = [0, 0, 0], q: Quat = [0, 0, 0, 1]; let worst = 0, seed = 7; const rnd = (): number => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let place = 1; place <= 7; place++) {
    const l = layoutOf(place), scale = l.def.squeeze, f = { sim: { globe: null, origin: null, layout: l, place, scale }, camera: cam, alpha: 1 } as unknown as FrameCtx;
    for (let i = 0; i < 400; i++) {
      const h = 20 * Math.exp(rnd() * Math.log(72_000 / 20)), far = h * (0.2 + rnd() * 1.6), a = rnd() * 7; cam.position.set(Math.sin(a) * far, h, Math.cos(a) * far); cam.up.set(rnd() - 0.5, 1, rnd() - 0.5).normalize(); cam.lookAt((rnd() - 0.5) * 1_000, 0, (rnd() - 0.5) * 1_000); cam.updateMatrixWorld(); eye.update(f);
      const x = (rnd() - 0.5) * 3_000, z = (rnd() - 0.5) * 3_000, y = rnd() * 340 - SINK, k = 1 / GLOBE.R; cityToBall(l.def, x, y + SINK, z, scale, b, q); const there = onEarth(eye, cam, [b[0] * k, b[1] * k, b[2] * k]); if (!there) continue; const here = inScene(cam, x, y, z); worst = Math.max(worst, Math.hypot(here[0] - there[0], here[1] - there[1]));
    }
  }
  assert.ok(worst < 0.25, `${worst.toFixed(3)} pixels apart`);
});

for (const [name, place, burn, drop] of [['New York', 2, false, false], ['Paris', 6, false, false], ['Tokyo, burning', 7, true, false], ['Nevada, from up in the air', 4, false, true], ['the open sea', 240, false, true]] as const) test(`no jerk on the way down, neither where the town's space begins nor where the dive does: ${name}`, () => {
  const to = placeOf(place), c = ballOf(to.lat, to.lon), sim = createSim({ drop, place }), cam = new THREE.PerspectiveCamera(58, W / H, 1, 30_000), dir = new Director(cam), eye = new Eye(), f = { sim, alpha: 1, dt: 0, realDt: 0, time: 0, camera: cam, renderer: null, quality: null, phase: sim.phase, focus: dir.focus } as unknown as FrameCtx;
  dir.reset('chase'); let points: Vec3[] = [], was: ([number, number] | null)[] = [], before = was, first = was, wide = 0, seen = 0, most = 0; const bad: string[] = [], events: SimEvent[] = [], marks: string[] = [];
  while (sim.sinceImpact < 0 && sim.step < 4_000) {
    const g = sim.globe; sim.tick({ sx: g ? Math.max(-7, Math.min(7, Math.round(bearingOf(g.up, g.ahead, c) * 14))) : 0, sy: 0, burn, boom: false }); if (sim.sinceImpact >= 0) break; const o = drop ? sim.origin ?? to : to; if (!points.length) points = [[0, 0], [0.3, 0], [0, -0.3], [0, 3], [-3, 0]].map(([a, b]) => ballOf(o.lat + a, o.lon + b)); /* the sea has no address of its own */ events.length = 0; events.push(...sim.drain()); f.phase = sim.phase; f.dt = f.realDt = SIM_DT; f.time += SIM_DT; dir.update(f, events); cam.updateMatrixWorld(); eye.update(f);
    const high = realHeight(sim), now = points.map((p) => onEarth(eye, cam, p)), turn = events.some((e) => e.t === 'arrive'), dive = events.some((e) => e.t === 'phase' && e.phase === 'approach'); if (turn || dive) marks.push(turn ? 'arrive' : 'dive');
    // Where a point is, and where it would be if it had gone on as it did, faster and faster towards the edge of the picture.
    if (high < 800_000 && high > 4_000) for (let i = 0; i < points.length; i++) { const a = now[i], b = was[i], d = before[i], e = first[i]; if (!a || !b || !d || !e || Math.abs(a[0]) > W / 2 || Math.abs(a[1]) > H / 2) continue; const j = Math.hypot(a[0] - 3 * b[0] + 3 * d[0] - e[0], a[1] - 3 * b[1] + 3 * d[1] - e[1]); seen++; most = Math.max(most, j); if (j > 5) bad.push(`point ${i} at ${(high / 1000).toFixed(1)} km: ${j.toFixed(1)} px`); }
    if (wide && Math.abs(cam.fov - wide) > 1.2) bad.push(`lens ${wide.toFixed(1)} > ${cam.fov.toFixed(1)} at ${(high / 1000).toFixed(1)} km`); wide = cam.fov; first = before; before = was; was = now;
    if (!sim.globe && past(high, LOOK.town) > 0) assert.ok(cam.far > cam.position.length() + 3_000 && cam.near < 20, `the town lies within what the lens can see (${cam.near}..${cam.far} at ${cam.position.length().toFixed(0)} m)`);
  }
  assert.deepEqual(marks, drop ? ['arrive', 'dive'].slice(marks.length === 1 ? 1 : 0) : ['arrive', 'dive']); assert.ok(seen > 100); assert.deepEqual(bad.slice(0, 8), [], `worst ${most.toFixed(1)} px`);
});
