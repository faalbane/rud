/**
 * The things nobody can explain, and the people paid to say so: saucers over a dry lake with a weather station on it, grey ships in the harbour whose radars
 * cannot keep up with a handful of flying breath mints, and one large biped in the woods.
 *
 * Draws the structures with a `look` ('hangar', 'watchtower', 'navy') cell by cell, including the falling parts of them. structures.ts must leave those out.
 * Draw calls: ships, station, woods, lake bed, saucers, mints, pieces (7, three of them again for the shadow), and in the FX layer sprites, beams, chain-link, pulse (4).
 */
import * as THREE from 'three';
import { WATER_Y } from '../../config.ts';
import type { CityLayout, Quality, SimEvent, StructureDef } from '../../types.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { dressing, hangar, lakeBed, LAMPS, watchtower } from './oddBase.ts';
import { Biped, camp, campGlow, conifers, plant } from './oddBiped.ts';
import { makeCraft } from './oddCraft.ts';
import { Geo } from './oddGeo.ts';
import { Beams, chainLink, K, Pulse, Sprites } from './oddGlow.ts';
import { type Machinery, patrolShip } from './oddNavy.ts';
import { makePrints } from './oddPrint.ts';
import { Rig } from './oddRig.ts';
import { makeSolid } from './oddSolid.ts';

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2)), Y = new THREE.Vector3(0, 1, 0);
/** Structures this module draws. */
export const isOddity = (s: StructureDef): boolean => !!s.look;

export function createOddities(layout: CityLayout, quality: Quality): RenderModule {
  const object = new THREE.Group(), low = quality.tier === 'low', detail = low ? 0.5 : quality.tier === 'medium' ? 0.75 : 1, own = layout.structures.filter(isOddity), rig = new Rig(own), prints = makePrints(layout, low ? 1 : 2), M: Machinery = { spinners: [], dishes: [] }; object.name = 'oddities';
  const hard = makeSolid(rig, prints.tex), soft = makeSolid(rig, prints.tex, true), sprites = new Sprites(low ? 700 : 1100, rig), beams = new Beams(8, low ? 5 : 9), pulse = new Pulse(), base = layout.base, bip = layout.biped;
  const solid = (g: Geo, name: string, m: { mat: THREE.Material; depth: THREE.Material }, x: number, y: number, z: number, r: number, far = Infinity): THREE.Mesh => { const geo = g.build(); (geo.boundingSphere ??= new THREE.Sphere()).set(new THREE.Vector3(x, y, z), r); const mesh = new THREE.Mesh(geo, m.mat); mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; mesh.customDepthMaterial = m.depth; mesh.matrixAutoUpdate = false; object.add(mesh);
    // From afar: no shadow (the shadow box is long and would reach for other sites), and none of the small things (`far` = triangles that remain).
    const away = (c: THREE.Camera): number => Math.hypot(c.matrixWorld.elements[12] - x, c.matrixWorld.elements[14] - z) - r, range = geo.drawRange;
    mesh.onBeforeShadow = (_r, _o, c) => { range.count = away(c) > 420 ? 0 : Infinity; }; mesh.onBeforeRender = (_r, _s, c) => { range.count = far < Infinity && away(c) > 420 ? far * 3 : Infinity; };
    sprites.lamps(g.lamps); return mesh; };

  // the harbour
  const navy = own.filter((s) => s.look === 'navy'); if (navy.length) {
    const g = new Geo(detail); let x = 0, z = 0, r = 0; navy.forEach((s, i) => { patrolShip(g, rig, M, s, prints, i); x += s.x / navy.length; z += s.z / navy.length; }); for (const s of navy) r = Math.max(r, Math.hypot(s.x - x, s.z - z) + 90); solid(g, 'odd-navy', hard, x, 10, z, r);
    for (const s of navy) sprites.put(K.foam, s.x, WATER_Y + 0.10, s.z, (s.nx * s.sx) / 2 - 1.5, 0, 0, 0, 0.8, Math.cos(s.yaw), 0, -Math.sin(s.yaw), s.id * 7.3, (s.nx * s.sx) / 2 - 1.5, (s.nz * s.sz) / 2 - 0.4, 4.5);
  }
  // the lake
  const flood = Array.from({ length: LAMPS }, () => new THREE.Vector4(0, 5, 0, 0)), floodCell = new Int32Array(LAMPS); let tower: ReturnType<typeof watchtower> | null = null, bones: ReturnType<typeof dressing>['bones'] | null = null;
  if (base) {
    const g = new Geo(detail), sheds = own.filter((s) => s.look === 'hangar'); let n = 0; sheds.forEach((s, i) => { for (const l of hangar(g, rig, s, prints, i, [0, 0.42, 0.95][i % 3])) if (n < LAMPS) { flood[n].set(l.x, l.y, l.z, 1.5); floodCell[n++] = l.cell; } }); const t = own.find((s) => s.look === 'watchtower'); if (t) tower = watchtower(g, rig, M, t, prints);
    const d = dressing(g, rig, layout, prints, quality); bones = d.bones; solid(g, 'odd-base', hard, base.fence.x, 20, base.fence.z, Math.hypot(base.fence.w, base.fence.d) / 2 + 30, d.far); object.add(chainLink(d.fences, 2.6)); const lake = lakeBed(layout, quality, flood); object.add(lake);
  }
  // the woods
  const biped = bip ? ((): Biped => { const g = new Geo(detail), trees = plant(layout, low ? 14 : 24); conifers(g, trees); const far = g.triangles, at = camp(g, layout, prints), b = new Biped(g, rig, layout, trees); solid(g, 'odd-woods', soft, bip.x, bip.y + 6, bip.z, 190, far); campGlow(sprites, at); return b; })() : null;
  if (biped) object.userData.biped = biped.centre; // where he is just now, for whoever wants to point a camera
  sprites.seal(); const craft = makeCraft(layout, quality, sprites, beams, pulse); object.add(craft.object, sprites.mesh, beams.mesh, pulse.mesh);

  const m4 = new THREE.Matrix4(), t4 = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3(1, 1, 1), light = new THREE.Vector3(0, -0.2, -1), want = new THREE.Vector3(); let last = -1;
  const nearest = (type: 'mint' | 'ufo', x: number, y: number, z: number, out: THREE.Vector3): boolean => { let best = Infinity; for (const F of craft.fliers) if (F.def.type === type && F.gone < 0) { const d = (F.pos[0] - x) ** 2 + (F.pos[1] - y) ** 2 + (F.pos[2] - z) ** 2; if (d < best) { best = d; out.set(F.pos[0], F.pos[1], F.pos[2]); } } return best < Infinity; };

  return {
    object,
    onEvents(events: readonly SimEvent[], f: FrameCtx) { for (const ev of events) if (ev.t === 'visitor') craft.hit(ev, f.time); else if (ev.t === 'biped') biped?.leave(ev.yaw); },
    update(f: FrameCtx) {
      const t = f.time, dt = last < 0 ? 0 : Math.min(0.05, Math.max(0, t - last)); last = t; rig.follow(f.sim, f.alpha); sprites.begin(); beams.begin(); craft.update(f); pulse.update(t);
      for (const s of M.spinners) rig.set(s.bone, m4.multiplyMatrices(s.base, t4.makeRotationY((t * s.rate) % (Math.PI * 2))));
      // dishes: a stiff spring with hardly any damping, chasing something that does not obey the law of inertia
      for (let i = 0; i < M.dishes.length; i++) {
        const D = M.dishes[i], o = D.base.elements; let yaw = 0.6 * Math.sin(t * 0.4 + i), pitch = -0.25; if (nearest(D.after, o[12], o[13], o[14], v)) { v.applyMatrix4(D.inv); yaw = Math.atan2(-v.x, -v.z); pitch = Math.atan2(v.y - D.h, Math.hypot(v.x, v.z)); } pitch = Math.max(-0.35, Math.min(1.35, pitch));
        const k = 70 * D.nerve; for (let n = 0; n < 2; n++) { const h = dt / 2; D.vy += (wrap(yaw - D.yaw) * k - D.vy * 5.5) * h; D.vp += ((pitch - D.pitch) * k - D.vp * 5.5) * h; D.yaw += D.vy * h; D.pitch += D.vp * h; } if (D.pitch > 1.45 || D.pitch < -0.45) { D.pitch = Math.max(-0.45, Math.min(1.45, D.pitch)); D.vp *= -0.3; } const jit = 0.012 * D.nerve * Math.sin(t * 41 + i * 2);
        rig.set(D.pan, m4.multiplyMatrices(D.base, t4.makeRotationY(D.yaw + jit))); rig.set(D.tilt, m4.multiplyMatrices(D.base, t4.compose(v.set(0, D.h, 0), q.setFromEuler(e.set(D.pitch + jit, D.yaw + jit, 0)), one)));
      }
      if (bones) {
        const g = 0.5 + 0.3 * Math.sin(t * 0.31) + 0.2 * Math.sin(t * 0.83 + 1); rig.set(bones.balloon, m4.compose(v.copy(bones.balloonAt).setY(1.4), q.setFromEuler(e.set(0.13 * g + 0.02 * Math.sin(t * 1.7), 0.25 * Math.sin(t * 0.13), -0.10 * g + 0.03 * Math.sin(t * 1.1))), one));
        rig.set(bones.sock, m4.compose(bones.sockAt, q.setFromEuler(e.set(0.25 - 0.22 * g + 0.05 * Math.sin(t * 5.1), 0.6 + 0.35 * Math.sin(t * 0.21) + 0.05 * Math.sin(t * 3.3), 0)), one)); for (let i = 0; i < LAMPS; i++) if (floodCell[i]) flood[i].w = rig.state(floodCell[i]) ? 0 : 1.5;
      }
      if (tower && rig.state(tower.cell) === 0) { // the searchlight, always where it was a moment ago
        if (nearest('ufo', tower.x, tower.y, tower.z, want) && want.distanceToSquared(v.set(tower.x, tower.y, tower.z)) < 700 * 700) want.sub(v).normalize(); else want.set(Math.sin(t * 0.35), -0.12, Math.cos(t * 0.35)); light.lerp(want, 1 - Math.exp(-dt * 1.8)); if (light.lengthSq() < 0.01) light.copy(Y); v.copy(light).normalize(); beams.put(tower.x + v.x * 5, tower.y + 1.2, tower.z + v.z * 5, v.x, v.y, v.z, 330, 0.5, 13, 0.50, 0.47, 0.39); sprites.put(K.glow, tower.x + v.x * 5, tower.y + 1.2, tower.z + v.z * 5, 1.3, 7, 6.6, 5.6);
      }
      biped?.update(f); rig.flush(); sprites.end(); beams.end();
    },
    reset() { rig.reset(); craft.reset(); pulse.reset(); biped?.reset(); last = -1; for (const D of M.dishes) { D.yaw = D.vy = D.vp = 0; D.pitch = 0.2; } },
  };
}
