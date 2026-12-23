/**
 * Fire, smoke, dust, water, sparks and rubble. This file is the choreography of a run: which event throws what, and everything that keeps burning, pouring or drifting
 * afterwards. Explosions are in blasts.ts, the building blocks in kit.ts, the particle systems in cloud.ts (flip-book sprites), streaks.ts, debris.ts and shock.ts.
 */
import * as THREE from 'three';
import { DIVE, GLOBE, GRAVITY } from '../../config.ts';
import { airAt, KEEP, past as below, WAY } from '../../descent.ts';
import { realHeight } from '../../fall.ts';
import type { BodyState, ClusterState, Material, PlaceLayout, Quality, SimEvent, SimView, StructStyle, StructureDef } from '../../types.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { LAYER_FX } from '../passes.ts';
import { TIERS } from '../quality.ts';
import { makeBlasts } from './blasts.ts';
import { LOOK, WIND } from './cloud.ts';
import { smoke as view } from '../director/haze.ts';
import { ANGLE, BLINDS, BRICK, CHAIR, CLUMP, DESK, FRAME, LUMP, ROD, SCREEN, SHARD, SHEET, SHELF, SLAB, SPLINTER, TUFT } from './pieces.ts';
import { E, makeKit, type Emitter, type Flash, type RGB, rnd, SOIL, SOOT, STEAM, STREET, TAU, TIER } from './kit.ts';
import { BLAST, LAMPS } from './lamps.ts';
import { loadSheets } from './sheets.ts';
import { ENAMEL, Signs } from './signs.ts';
import { EMBER, GLINT, SPARK } from './streaks.ts';
import { rubbleAt } from '../rubble.ts';

/** What post.ts reads: a refracting front. strength 0 = slot unused. */
export interface Wave { x: number; y: number; z: number; radius: number; width: number; strength: number }
export interface Fx3 extends PlaceModule {
  /** Fixed set of refraction sources for post. */
  readonly distortions: readonly Wave[];
  /** The strongest light right now. */
  readonly blast: { pos: THREE.Vector3; intensity: number; color: THREE.Color };
  shake: number; flash: number; readonly stats: { sprites: number; layers: number; debris: number; fires: number };
  /** What the smoke leaves of the view from one point to another: 0 = free, 1 = nothing to see. */
  thickness(from: THREE.Vector3, to: THREE.Vector3): number;
  /** One of everything in front of the camera, so that a warm-up picture uploads it; reset() afterwards. */
  prime(camera: THREE.PerspectiveCamera): void;
  reset(): void;
}
const METALWORK = new Set<StructStyle>(['tank', 'container', 'billboard', 'crane', 'ship', 'canopy']), OFFICE = new Set<StructStyle>(['glass', 'concrete', 'deco', 'brutalist', 'brick', 'retail']);
/** What stood in the rooms. */
const ROOM = [CHAIR, SCREEN, DESK, CHAIR, SHELF, BLINDS, FRAME, SCREEN, BLINDS];
/** What each material sheds, and the dust it makes. */
const RUBBLE: Record<Material, readonly number[]> = { steel: [SHEET, SHEET, ANGLE], glass: [SHEET, SLAB, ANGLE, TUFT, FRAME, SLAB], concrete: [SLAB, LUMP, SLAB, LUMP, SLAB, LUMP, ROD], brick: [BRICK, BRICK, BRICK, CLUMP, CLUMP, SLAB, LUMP, SPLINTER], wood: [SPLINTER, SPLINTER, SPLINTER, TUFT], fuel: [SHEET, ANGLE], asphalt: [LUMP], dough: [LUMP] };
const POWDER: Partial<Record<Material, RGB>> = { concrete: [0.55, 0.51, 0.46], brick: [0.46, 0.30, 0.23], asphalt: [0.26, 0.25, 0.24], dough: [0.66, 0.48, 0.30], wood: [0.42, 0.33, 0.24] };
const hexTint = (c: number): RGB => { const l = (v: number): number => (v / 255) ** 2.2; return [l((c >> 16) & 255), l((c >> 8) & 255), l(c & 255)]; };

export async function createFx({ renderer, quality, early, files }: StageCtx): Promise<Fx3> {
  const kit = makeKit(quality), blasts = makeBlasts(kit), { S, K, D, W, ground, flashes, emitters, waves, queue, recent, eye, st, light, jolt, front, emitter, tint, fireball, puff, billow, glow, sparks, glitter, embers, rubble, panes, papers, skirt, burn, kindle, detonate, spray, drops, grit, bloom, past } = kit;
  const signs = new Signs(quality.tier === 'low' ? 32 : 56);
  const object = new THREE.Group(); object.name = 'fx'; for (const m of [W.group.children[0], S.mesh, W.group.children[1], K.mesh, K.motes]) m.layers.set(LAYER_FX); S.mesh.renderOrder = 14; K.mesh.renderOrder = 16; K.motes.renderOrder = 40; W.group.children[0].renderOrder = 12; W.group.children[1].renderOrder = 15; object.add(S.mesh, K.mesh, K.motes, W.group, D.group, signs.mesh); early?.(object);
  const sheets = await loadSheets(renderer, quality.tier === 'low', files); S.setSheets(sheets); W.setNoise(sheets.n); D.setNoise(sheets.n); signs.setPicture(sheets.signs);
  const blast = { pos: new THREE.Vector3(), intensity: 0, color: new THREE.Color() }, clusterOf = new Map<number, { cells: number; tint: RGB; mat: Material; acc: number }>(), trailAcc = new Float32Array(1024), hotness = new Float32Array(1024), last = new THREE.Vector3(), rush = new THREE.Vector3(), /** Where the lens has got to, as the lines in the air count it. */ drift = new THREE.Vector3(), v3 = new THREE.Vector3();
  let layout: PlaceLayout | null = null, lastBig = -9, over = 0, fires = 0, wakeAcc = 0, wispAcc = 0, haste = 0, warm = false, chains: StructureDef[] = []; const vents: { x: number; y: number; z: number; r: number; s: number; steam: boolean; acc: number }[] = [];

  // ── Things breaking ───────────────────────────────────────────────────────────────
  /** Scraps of cloud that rush past: water, so white even in a yellow sun. */ const CLOUD: RGB = [0.80, 0.90, 1.08];
  const dustOf = (s: number): RGB => { const S0 = layout?.structures[s]; if (!S0) return STREET; const t = S0.tint, p = POWDER[S0.mat] ?? STREET; return [p[0] * 0.8 + t[0] * 0.14, p[1] * 0.8 + t[1] * 0.13, p[2] * 0.8 + t[2] * 0.12]; };
  const batch: Extract<SimEvent, { t: 'cell' }>[] = [];
  const breakCells = (): void => {
    const n = batch.length; if (!n || !layout) return; const slots = Math.max(1, Math.min(n, Math.floor(st.dust * S.room), st.low ? 3 : 7)), step = n / slots, big = Math.min(2.2, Math.cbrt(step)); st.dust = Math.max(0, st.dust - slots);
    for (const c of batch) ground.touch(c.s);
    for (let k = 0; k < slots; k++) {
      const c = batch[Math.min(n - 1, Math.floor((k + Math.random()) * step))], s = layout.structures[c.s]; if (!s) continue; /* somebody has come down before this town was there: the last one had no such house */ const [x, y, z] = c.pos, [vx, vy, vz] = c.vel, e = Math.min(1.6, 0.5 + c.energy * 0.5), t = s.tint, mat: Material = METALWORK.has(s.style) ? 'steel' : s.mat, low = y - ground.land(x, z) < 7;
      if (mat === 'steel' || mat === 'fuel') { sparks(20, x, y, z, vx * 0.01, 0.4, vz * 0.01, 0.9, 38, 1.1); rubble(6 * big, x, y, z, vx * 0.6, vy * 0.5 + 4, vz * 0.6, 9, 0.4, 1.8, RUBBLE.steel, s.style === 'ship' ? (k & 1 ? [0.17, 0.10, 0.08] : [t[0] * 0.45, t[1] * 0.45, t[2] * 0.45]) /* paint outside, red lead inside */ : METALWORK.has(s.style) ? t : [0.24 + t[0] * 0.25, 0.24 + t[1] * 0.25, 0.235 + t[2] * 0.25] /* the colour of a hall is its trim, its walls are pale sheet metal */); puff(x, y, z, vx * 0.2, 1, vz * 0.2, 2, 5 * big, rnd(2, 3.4), STREET, 0.6); continue; }
      const dust = dustOf(c.s), glass = mat === 'glass';
      if (low) billow(x, z, vx * 0.35 + rnd(-6, 6), vz * 0.35 + rnd(-6, 6), 3.4 * big, rnd(8, 12) * big * Math.sqrt(e), rnd(3.5, 6), dust, 0.92); else { const p = puff(x, y, z, vx * rnd(0.15, 0.45), vy * 0.25 + rnd(-2, 1), vz * rnd(0.15, 0.45), 3 * big, rnd(6.5, 9.5) * big * Math.sqrt(e), rnd(3, 5.4), dust, glass ? 0.75 : 0.92); if (p) p.buoy = -1.6; }
      rubble((glass ? 6 : mat === 'brick' ? 22 : mat === 'wood' ? 12 : 12) * Math.min(big * 1.3, 2.6) * e, x, y, z, vx * 0.55, vy * 0.4 + 4, vz * 0.55, 9, 0.16, (c.fate === 'crush' ? 0.8 : mat === 'concrete' ? 1.5 : 1.1) * (0.7 + e), RUBBLE[mat], mat === 'wood' ? [0.46, 0.34, 0.22] : mat === 'brick' ? [0.25, 0.12, 0.09] : [0.06 + t[0] * 0.75, 0.06 + t[1] * 0.75, 0.06 + t[2] * 0.75]);
      if (OFFICE.has(s.style) && y > 3) rubble(1 + big, x, y, z, vx * 0.45, vy * 0.4 + 5, vz * 0.45, 8, 0.6, 1, ROOM, STREET);
      if (glass || OFFICE.has(s.style)) { panes((glass ? 26 : 7) * big, x, y, z, vx * 0.5, vy * 0.4 + 2, vz * 0.5, 7, 0.05, glass ? 1.2 : 0.5); if (glass || Math.random() < 0.4) glitter((glass ? 14 : 5) * big, x, y, z, vx, vy, vz, 26, 3.2, 0.09); }
      if (OFFICE.has(s.style) && y > 8 && Math.random() < 0.5) papers(6 * big, x, y, z, vx * 0.4, 5, vz * 0.4, 9); if (OFFICE.has(s.style) && Math.random() < 0.5) rubble(4, x, y, z, vx * 0.4, 2, vz * 0.4, 7, 0.15, 0.5, [TUFT], [0.62, 0.52, 0.30]);
    }
    for (let i = 0; i < n; i += Math.max(1, n >> 2)) { const r = recent[(st.recentAt = (st.recentAt + 1) % recent.length)], p = batch[i].pos; r.x = p[0]; r.y = p[1]; r.z = p[2]; r.on = true; }
    batch.length = 0;
  };
  /** Two bodies touching, k = 0..1. What flies off depends on what they are made of. */
  const touch = (x: number, y: number, z: number, k: number, a: Material, b: Material, ram: boolean): void => {
    const pair = (m: Material): boolean => a === m || b === m, hard = (m: Material): boolean => m === 'steel' || m === 'fuel', metal = hard(a) || hard(b), road = pair('asphalt'), stone = pair('concrete') || pair('brick');
    if (metal && !pair('wood') && !pair('dough')) { // steel on steel is brightest, on stone it is short and yellow, on the road it is a spray
      const both = hard(a) && hard(b), n = (both ? 10 : road ? 8 : 5) + (both ? 70 : 38) * k * k + (ram ? 26 * k : 0); sparks(n, x, y + 0.2, z, 0, 0.5, 0, 0.88, (both ? 20 : 13) + (both ? 44 : 30) * k, 0.45 + 0.75 * k, 0.05 + 0.07 * k); if (both && k > 0.4) { glow(LOOK.flare, x, y + 0.4, z, 2 + 5 * k, 3 + 7 * k, 0.06, 18, 13, 8); if (k > 0.6) light(x, y + 1, z, 2600 * k, 0.16, 1, 0.72, 0.4, 1); } }
    if (ram && k > 0.25) { if (Math.random() < 0.5 + k) rubble(1 + 4 * k, x, y + 0.6, z, 0, 5, 0, 8, 0.15, 0.6, [SHEET, ANGLE], [0.12, 0.12, 0.13], 1); panes(3 + 10 * k, x, y + 0.9, z, 0, 4, 0, 7, 0.03, 0.12, 1); }
    if (pair('glass') && k > 0.08) { glitter(6 + 26 * k, x, y + 0.4, z, 0, 14, 0, 6 + 16 * k, 1.4, 0.06); panes(3 + 14 * k, x, y + 0.4, z, 0, 4, 0, 6, 0.04, 0.3, 1); } if (pair('wood') && k > 0.12) rubble(3 + 10 * k, x, y + 0.5, z, 0, 6, 0, 8, 0.15, 0.6, [SPLINTER], [0.46, 0.34, 0.22], 1);
    if ((stone || pair('dough') || (road && !metal)) && k > (metal ? 0.3 : 0.18) && st.dust > 2) { st.dust--; const c = POWDER[pair('dough') ? 'dough' : pair('brick') ? 'brick' : pair('concrete') ? 'concrete' : 'asphalt']!, p = billow(x, z, rnd(-2, 2), rnd(-2, 2), 1 + 1.4 * k, 2.6 + 5 * k, rnd(1.8, 3), c, 0.45 + 0.4 * k, 0, 0.4); if (p) p.y = y - 0.3; rubble(2 + 9 * k, x, y + 0.4, z, 0, 5, 0, 6, 0.07, 0.4, pair('brick') ? [BRICK, LUMP] : [LUMP], [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7], 1); }
  };
  const tyres = (b: { pos: readonly number[]; vel: readonly number[] }, k: number): void => { const p = billow(b.pos[0], b.pos[2], b.vel[0] * 0.25, b.vel[2] * 0.25, 0.7, 2.6 + 2 * k, rnd(1.2, 2), [0.62, 0.62, 0.64], 0.42 * k, 0, 0.3); if (p) { p.soft = 0.8; p.y = b.pos[1] - 0.7; } };

  const onEvents = (events: readonly SimEvent[], f: FrameCtx): void => {
    eye.copy(f.camera.position); if (f.sim.world === 'moon') return; // the Moon brings its own fire
    for (const e of events) switch (e.t) {
      case 'phase': st.air = isCity(f.sim); break;
      case 'impact': {
        const [x, y, z] = e.pos, [vx, vy, vz] = e.vel, v = Math.hypot(vx, vy, vz) + 1, s = Math.min(1.35, Math.max(0.85, 0.7 + v / 700)) * (0.75 + 0.25 * Math.min(1, f.sim.rocket.fuel)), k = 46 / v; lastBig = st.time; st.dust = 14; st.rubble = 420;
        if (e.surface === 'water') { blasts.splash(x, z, 1.7 * s); detonate(x, y + 4, z, s * 0.5, vx * k * 0.5, 14, vz * k * 0.5, { ring: 0 }); break; }
        const soil = e.surface === 'ground' ? SOIL : STREET, wall = e.surface === 'building'; detonate(x, y, z, s, vx * k, Math.max(-8, vy * k * 0.3), vz * k, { sparks: 1.3, front: 1.4, ring: 1, dirt: STREET, open: 6.5 });
        for (let i = st.low ? 1 : 2; i > 0; i--) { const t = i / 2; bloom(fireball(x, y + 2, z, (vx * k * 2 + rnd(-10, 10)) * t, rnd(8, 18), (vz * k * 2 + rnd(-10, 10)) * t, rnd(10, 14) * s, rnd(2.2, 3), 1.05, rnd(0, 0.08), 1.6), 5); } // the tongue that goes on where the ship cannot
        past(16, x, y, z, 0.12, 0.40, [SHEET, SHEET, ANGLE, SHARD, LUMP], [0.44, 0.43, 0.42], 0.14, 0.5); past(14, x, y + 2, z, 0.10, 0.36, [SHARD], [0.2, 0.3, 0.3], 0.05, 0.3);
        kit.spikes(wall ? 4 : 9, x, y, z, 46 * s, 2.6 * s, 2.6, wall ? STREET : soil, 0.15, 1.2, (vx / v) * 0.6, (vz / v) * 0.6, 0.8); rubble(150, x, y + 4, z, vx * 0.14, 20, vz * 0.14, 38, 0.2, 2, [SHEET, ANGLE, SHEET, LUMP, SLAB, LUMP], [0.42, 0.41, 0.40], 7 * s); panes(90, x, y + 6, z, vx * 0.1, 18, vz * 0.1, 36, 0.04, 0.9, 6); grit(260, x, y + 1, z, vx * 0.004, 0.8, vz * 0.004, 0.7, 95, 3.4, [0.12, 0.10, 0.08], 0.18);
        blasts.windows(layout, x, z, 170, 36, 420); burn(x, Math.max(ground.land(x, z), Math.min(y, ground.top(x, z))), z, 6 * s); kindle(x, y, z, 70, 3, 3); break; }
      case 'boom': { // A breath first: all the light runs together on the wreck while the world stands still (Game.halt). Then it goes up.
        lastBig = st.time; const [x, y, z] = e.pos, s = Math.min(1.5, 0.8 + 0.45 * e.power), g = ground.top(x, z), q = glow(LOOK.glow, x, y, z, 30 * s, 1.5, 0.08, 9, 11, 15, 0.8); if (q) { q.real = 1; q.grow = 1.6; }
        kit.later(0.003, () => {
          S.sweep(x, y, z, 90 * s, 85); detonate(x, y, z, s, 0, 12, 0, { heat: 1.2, life: 2.7, rise: 1.7, ring: 1.2, trail: 1.5, front: 0, open: 10 });
          glow(LOOK.flare, x, y, z, 52 * s, 74 * s, 0.08, 18, 19, 22); light(x, y + 14, z, 48000 * s, 0.3, 0.75, 0.85, 1.1, 14); front(x, y, z, 340 * s, 560, 270, 0.5, 1.1, 3, [0.8, 0.9, 1.1]); front(x, y, z, 220 * s, 330, 200, 0, 0.7, 1.4, [1, 0.6, 0.3], 0.1); kit.wave(x, y, z, 380, 0.9, 1); jolt(x, y, z, 1, 420, 1);
          past(26, x, y, z, 0.08, 0.34, [SHEET, SHEET, ANGLE, SHARD, LUMP, SHARD], [0.40, 0.39, 0.38], 0.12, 0.55);
          kit.spikes(9, x, y, z, 60 * s, 2.4 * s, 1.5, STREET, 0.1, 1.4, 0, 0, 1.2); if (y - g < 26) skirt(x, z, 14 * s, 11, 105, 6, 14, 2.8, STREET, 0.7); burn(x, g, z, 5 * s); kindle(x, y, z, 90, 3, 3); blasts.windows(layout, x, z, 240, 44, 480);
        }); break; }
      case 'explosion': { blasts.explode(layout, e, lastBig); const [x, , z] = e.pos, S0 = chains.find((c) => Math.abs(c.x - x) < 1 && Math.abs(c.z - z) < 1); // what hangs on the same pipe: you can see it coming
        for (const c of S0?.explosive?.lights ?? []) { const T = layout?.structures[c.id]; if (!T) continue; const t = Math.max(0.3, c.after); emitter(E.Fuse, x, ground.land(x, z) + 0.3, z, (T.x - x) / t, 0, (T.z - z) / t, 1, t); } break; }
      case 'orbitalHit': { const v = f.sim.orbital?.[e.id]?.vel; if (v) { const l = Math.hypot(v[0], v[1], v[2]) + 1e-3; blasts.incoming[0] = v[0] / l; blasts.incoming[1] = v[1] / l; blasts.incoming[2] = v[2] / l; } break; }
      case 'satellite': blasts.knock(e, 16); break; case 'airborne': blasts.knock(e, layout?.airborne[e.id]?.r ?? 8); break;
      case 'cell': batch.push(e); break;
      case 'cluster': { const t = dustOf(e.s), n = Math.min(4, 1 + Math.cbrt(e.cells / 12)); clusterOf.set(e.id, { cells: e.cells, tint: t, mat: layout?.structures[e.s]?.mat ?? 'concrete', acc: 0 }); ground.touch(e.s); // dust shoots out of the crack
        const [x, y, z] = e.pos; for (let i = Math.round(n * Math.max(0.4, S.room)); i > 0; i--) { const a = rnd(0, TAU), p = puff(x + Math.cos(a) * 3 * n, y + rnd(-3, 3), z + Math.sin(a) * 3 * n, Math.cos(a) * rnd(8, 18), rnd(-3, 1), Math.sin(a) * rnd(8, 18), 2.4 * n, rnd(6, 9) * Math.sqrt(n), rnd(3.5, 5.5), t, 0.9); if (p) { p.buoy = -1.4; p.drag = 1.5; } } break; }
      case 'clusterHit': { const c = clusterOf.get(e.id), t = c?.tint ?? STREET, n = Math.min(2.6, Math.cbrt(e.crushed / 4)), [x, y, z] = e.pos; if (st.dust < 3) break; st.dust -= 3; skirt(x, z, 7 * n, 4 + 2 * n, 28 + 8 * n, 5 * n, 13 * n, 6.5, t, 0.9); jolt(x, y, z, 0.1 * n, 110); rubble(14 * n, x, ground.land(x, z) + 3, z, 0, 5, 0, 12, 0.2, 1.4, RUBBLE[c?.mat ?? 'concrete'], [t[0] * 0.75, t[1] * 0.75, t[2] * 0.75], 6 * n); if (c?.mat === 'glass') panes(12 * n, x, 8, z, 0, 6, 0, 16, 0.05, 1, 8 * n); break; }
      case 'clusterEnd': { // the front that rolls down the street and hides the ground for a while
        const c = clusterOf.get(e.id), t = c?.tint ?? STREET, s = Math.min(1.5, Math.max(0.5, Math.cbrt((c?.cells ?? 60) / 90))), [x, , z] = e.pos; skirt(x, z, 11 * s, 11 * s + 2, 60 * s, 10 * s, 27 * s, 9.5, t, 0.96); kit.later(0.35, () => skirt(x, z, 8 * s, 6 * s + 2, 30 * s, 12 * s, 31 * s, 11, t, 0.96));
        for (let i = Math.round((st.low ? 2 : 4) * s); i > 0; i--) { const p = puff(x + rnd(-12, 12) * s, ground.land(x, z) + rnd(5, 12) * s, z + rnd(-12, 12) * s, rnd(-5, 5), rnd(6, 12) * s, rnd(-5, 5), 9 * s, rnd(18, 26) * s, rnd(8, 12), t, 0.9, rnd(0, 0.5), 1); if (p) { p.drag = 0.5; p.buoy = 0.4; } }
        const b = emitter(E.Billow, x, ground.land(x, z) + 3, z, 0, 0, 0, 9 * s, 3.4); b.r = t[0]; b.g = t[1]; b.b = t[2]; jolt(x, e.pos[1], z, 0.75 * s, 260); front(x, 2, z, 130 * s, 90, 70, 0, 0.6); rubble(60 * s, x, ground.land(x, z) + 6, z, 0, 9, 0, 17, 0.2, 2, RUBBLE[c?.mat ?? 'concrete'], [t[0] * 0.75, t[1] * 0.75, t[2] * 0.75], 11 * s); papers(22 * s, x, 14, z, 0, 14, 0, 24, 12 * s); if (c?.mat === 'glass') panes(60 * s, x, 12, z, 0, 10, 0, 24, 0.05, 1.2, 12 * s); clusterOf.delete(e.id);
        if ((c?.cells ?? 0) > 30) kit.later(rnd(1.6, 3), () => { const X = x + rnd(-9, 9) * s, Z = z + rnd(-9, 9) * s; if (!ground.water(X, Z)) burn(X, ground.land(X, Z) + 0.4, Z, rnd(1.7, 2.6) * s); }); break; } // a small fire goes on burning on what is left
      case 'visitor': if (e.type === 'ufo') { const [x, y, z] = e.pos; light(x, y, z, 90000, 1.4, 0.8, 0.6, 1.3); jolt(x, y, z, 0.7, 260, 0.3); kit.wave(x, y, z, 420, 0.8, 1); glow(LOOK.flare, x, y, z, 50, 90, 0.14, 16, 12, 26); sparks(60, x, y, z, e.vel[0] * 0.002, 0, e.vel[2] * 0.002, 0.9, 70, 1.8, 0.12); } break;
      case 'quake': { // rolls out under the whole town and shakes ten years of dust out of it
        const [x, , z] = e.pos; front(x, 0, z, 1500, 1000, 700, 0, 1.2 * e.strength); front(x, 0, z, 800, 520, 300, 0, 0.8 * e.strength, 0, [0, 0, 0], 0.25); blasts.windows(layout, x, z, 520, 60 * e.strength, 900); skirt(x, z, 12, 12, 90, 7, 24, 7, STREET, 0.8);
        for (let i = 0; i < 4 * e.seconds; i++) kit.later((i / 4) * rnd(0.8, 1.2), () => { const L = layout?.structures; if (!L?.length) return; const s = L[(Math.random() * L.length) | 0], h = ground.top(s.x, s.z); if (h < 6 || (s.x - eye.x) ** 2 + (s.z - eye.z) ** 2 > 420 * 420) return; const p = puff(s.x + rnd(-0.5, 0.5) * s.nx * s.sx, h - rnd(0, 5), s.z + rnd(-0.5, 0.5) * s.nz * s.sz, 0, -2, 0, 2.5, rnd(6, 9), rnd(3, 5), dustOf(s.id), 0.75); if (p) p.buoy = -2.5; }); break; }
      case 'biped': { const [x, y, z] = e.pos; billow(x, z, -Math.sin(e.yaw) * 3, -Math.cos(e.yaw) * 3, 1, 3.4, 2, SOIL, 0.6); rubble(5, x, y + 1, z, 0, 4, 0, 4, 0.1, 0.4, [SPLINTER, LUMP], SOIL, 0.5); break; }
      case 'slam': { const [x, y, z] = e.pos, k = Math.min(1.4, e.strength); sparks(120 * k, x, y + 0.6, z, e.vel[0] * 0.01, 0.35, e.vel[2] * 0.01, 0.7, 70, 1.5, 0.14); jolt(x, y, z, 0.4 * k, 130, 0.08 * k); skirt(x, z, 3, 5, 26, 3.2, 10, 4, STREET, 0.8); rubble(18 * k, x, y + 1, z, e.vel[0] * 0.2, 8, e.vel[2] * 0.2, 12, 0.12, 0.9, [SHEET, LUMP, LUMP, ANGLE], [0.33, 0.32, 0.31]); if (k > 0.35) { fireball(x, y + 2, z, e.vel[0] * 0.25, rnd(4, 10), e.vel[2] * 0.25, rnd(7, 10) * k, rnd(1.8, 2.6), 1); light(x, y + 3, z, 15000 * k, 0.7); } break; }
      case 'vehicle': { if (!e.first && e.impulse < 0.4) break; const [x, y, z] = e.pos, [vx, vy, vz] = e.vel, k = Math.min(1, 0.4 + e.impulse * 0.3) * (S.room * 0.7 + 0.3); sparks(24 * k, x, y + 0.6, z, vx * 0.03, 0.4, vz * 0.03, 0.8, 34, 1, 0.08); glitter(14 * k, x, y + 1.2, z, vx, 5, vz, 18, 1.8, 0.05);
        if (e.first) { rubble(5, x, y + 0.8, z, vx * 0.4, 5, vz * 0.4, 6, 0.1, 0.5, [SHEET, ANGLE], hexTint(layout?.vehicles[e.id]?.color ?? 0x888888), 1); panes(22 * k, x, y + 1.1, z, vx * 0.5, vy * 0.3 + 4, vz * 0.5, 5, 0.025, 0.07, 1); tyres(e, 0.7); } break; }
      case 'prop': { const p = layout?.props[e.id], [x, y, z] = e.pos; if (!p) break; // what belongs to the thing itself flies off in streetside
        if (p.type === 'tree' || p.type === 'palm' || p.type === 'planter' || p.type === 'bench') rubble(8, x, y + 1, z, e.vel[0] * 0.4, 5, e.vel[2] * 0.4, 6, 0.12, 0.6, [SPLINTER], [0.40, 0.29, 0.19], 0.6); else if (p.type === 'lamp' || p.type === 'signal' || p.type === 'billboardpost' || p.type === 'hotdog') { sparks(28, x, y + 1, z, e.vel[0] * 0.02, 0.4, e.vel[2] * 0.02, 0.8, 26, 1.2, 0.08); if (Math.random() < 0.4) glow(LOOK.flare, x, y + 4, z, 3, 5, 0.08, 14, 16, 22); } else sparks(6, x, y + 1, z, 0, 0.5, 0, 0.8, 16, 0.7, 0.06); billow(x, z, e.vel[0] * 0.2, e.vel[2] * 0.2, 0.8, 2.6, 1.8, STREET, 0.45, 0, 0.2); break; }
      case 'contact': touch(e.pos[0], e.pos[1], e.pos[2], e.strength, e.a ?? (e.mat === 'concrete' ? 'concrete' : 'steel'), e.b ?? 'asphalt', !!e.ram); break;
      case 'shards': { const [x, y, z] = e.pos; glitter(40, x, y + 0.7, z, 0, 22, 0, 13, 1.7, 0.06); panes(46, x, y + 0.8, z, 0, 5, 0, 8, 0.025, 0.09, 1); break; } // a car's worth of windows
      case 'spill': { const [x, y, z] = e.pos; spray(4, 40, x, y + 1.2, z, 0, 0.6, 0, 0.7, 3, 13, 0.7, 1.5, 0.12, 0.05, 14, 0.4, [0.35, 0.28, 0.16], [0.35, 0.28, 0.16]); break; }
      case 'ignite': emitter(E.Pool, e.pos[0], e.pos[1], e.pos[2], 0, 0, 0, e.radius, e.seconds + 2); break;
      case 'sonic': { // the street gets a slap: dust and the last of the windows
        const [x, y, z] = e.pos, R = e.radius; front(x, y, z, R * 2.6, 340, 130, 0.45, Math.min(1.2, 0.7 + 0.2 * e.mach)); jolt(x, y, z, 0.16 * e.mach, 120); blasts.windows(layout, x, z, R * 1.8, 6 + 4 * e.mach, 340); if (y - ground.land(x, z) < R * 0.8 && st.dust > 4) { st.dust -= 2; skirt(x, z, 4, 4, 24, 4, 13, 3.6, STREET, 0.55); } papers(7, x, ground.land(x, z) + 0.6, z, 0, 11, 0, 26, 9); break; }
      case 'mach': { if (airAt(realHeight(f.sim)) < 0.9) break; /* faster than a sound that nobody carries */ const r = f.sim.rocket.pos; front(r[0], r[1], r[2], 46, 120, 60, 1.1, 0); kit.wave(r[0], r[1], r[2], 200, 0.4, 0.5); jolt(r[0], r[1], r[2], 0.3, 120); break; }
      case 'splash': blasts.splash(e.pos[0], e.pos[2], Math.min(2, 0.35 + e.strength)); break;
      case 'firework': { const m = emitter(E.Shell, ...e.pos, ...e.vel, 1, e.fuse); m.r = e.hue; break; }
      case 'pickup': { if (e.space) break; const [x, y, z] = e.pos, c = ENAMEL[e.type], big = e.pos[1] > 300 ? 5 : 1, C: RGB = [2 + c[0] * 26, 2 + c[1] * 26, 2 + c[2] * 26]; spray(GLINT, 90, x, y, z, 0, 0.1, 0, 1, 8 * big, 34 * big, 0.6, 1.5, 0.12 * big, 0.03, GRAVITY * 0.6, 0.8, C, [9, 9, 9], 0, 4 * big); spray(SPARK, 60, x, y, z, 0, 0, 0, 1, 14 * big, 40 * big, 0.3, 0.8, 0.10 * big, 0.06, 6, 1.6, C, C, 0, 4 * big); light(x, y, z, 5000 * big * big, 0.35, c[0], c[1], c[2], 4 * big); break; }
      case 'silo': if (e.state === 'launch') { const [x, , z] = e.pos; skirt(x, z, 6, 9, 46, 8, 24, 9, STEAM, 0.95); } break;
      case 'arrive': { sweep(true); /* what flew about in orbit stays there */ last.set(0, 0, 0); warm = false; const q = new THREE.Quaternion(...e.turn); rush.applyQuaternion(q); K.turn(q); break; } // the world has been turned under us: the lines go on in the direction of the flight
    }
    breakCells();
  };
  /** Under way, over the town or still far above it. */
  const falling = (s: SimView): boolean => isCity(s) && s.sinceImpact < 0;
  const isCity = (s: SimView): boolean => s.world === 'city' && s.phase !== 'orbit' && s.phase !== 'docking' && s.phase !== 'lunar';

  // ── Things that go on ─────────────────────────────────────────────────────────────
  /** Flames that stay: one looping sprite hands over to the next. */
  const flame = (x: number, y: number, z: number, s: number, life = 2.6): void => { const p = S.add(LOOK.fire, x, y, z, 0, 0, 0, s, s, life, 0.9); if (!p) return; tint(p, SOOT, 1.3); p.y = y; p.drag = 0; p.heat = rnd(1.6, 2); p.fadeIn = 0.22; p.fadeOut = 0.75; p.erode = 0; p.aspect = rnd(0.62, 0.8); p.soft = 0.1; };
  /** One length of a column of smoke, drawn out along the way it takes, `s` = half its width at the foot. Returns the seconds until the next one is due: each reaches into the one above it, never a row of balls. */
  const smoke = (x: number, y: number, z: number, s: number, life: number, c: RGB = SOOT, alpha = 0.92, along?: readonly number[]): number => {
    const up = 2.8 + s * 0.9, l = s * 1.9, X = along ? along[0] : WIND.x, Y = along ? along[1] : up, Z = along ? along[2] : WIND.z, v = Math.hypot(X, Y, Z) + 1e-3, p = puff(x + rnd(-0.2, 0.2) * s, y, z + rnd(-0.2, 0.2) * s, WIND.x * 0.3 + rnd(-0.3, 0.3), along ? up * 0.5 : up, WIND.z * 0.3 + rnd(-0.3, 0.3), l, l * rnd(2.1, 2.7), life, c, alpha, 0, 0.7);
    if (p) { p.slim = 0.55; p.ax = X / v; p.ay = Y / v; p.az = Z / v; p.drag = 0.28; p.buoy = up * 0.34; p.grow = 1.5; p.fadeOut = 0.5; p.fadeIn = 0.03; p.turb = 0.7; p.wind = 1.2; } return l / up;
  };
  const run = (m: Emitter, dt: number): void => {
    m.age += dt; if (m.age >= m.life) { if (m.kind === E.Shell) blasts.star(m.x, m.y, m.z, m.r, Math.max(0.35, m.size)); m.kind = E.Off; return; }
    const s = m.size, near = (m.x - eye.x) ** 2 + (m.y - eye.y) ** 2 + (m.z - eye.z) ** 2 < 900 * 900; if (!near) return;
    switch (m.kind) {
      case E.Fire: { fires++; m.acc -= dt; m.acc2 -= dt; const n = s > 3.5 ? 2 : 1, k = Math.min(1, m.age / 1.2);
        if (m.acc <= 0) { m.acc = 1.9 / n; const a = rnd(0, TAU), r = n > 1 ? s * 0.45 : 0, heap = rubbleAt(m.x, m.z); if (heap > 0.4) m.y = Math.max(m.y, ground.land(m.x, m.z) + heap); flame(m.x + Math.cos(a) * r, m.y - 0.3, m.z + Math.sin(a) * r, s * rnd(0.72, 0.95) * (0.5 + 0.5 * k)); }
        if (m.acc2 <= 0) { const end = Math.min(1, (m.life - m.age) / 4); m.acc2 = smoke(m.x, m.y + s * 0.9, m.z, (0.6 + s * 0.48) * (0.45 + 0.55 * end), rnd(7, 10), SOOT, 0.92 * end) / Math.max(0.7, S.room); if (Math.random() < 0.8) embers(3, m.x, m.y + s, m.z, s * 0.6, 4); } break; }
      case E.Pool: { fires++; m.acc -= dt; m.acc2 -= dt; const left = m.life - m.age, k = Math.min(1, m.age * 0.8) * Math.min(1, left / 2.5), n = Math.min(5, 1 + s * 0.32); if (k <= 0) break;
        if (m.acc <= 0) { m.acc = 1.8 / n; const a = rnd(0, TAU), r = Math.sqrt(Math.random()) * s * 0.75; flame(m.x + Math.cos(a) * r, m.y - 0.2, m.z + Math.sin(a) * r, rnd(2, 3.4) * (0.5 + s * 0.07) * k + 0.4); }
        if (m.acc2 <= 0) { const end = Math.min(1, left / 4); m.acc2 = smoke(m.x, m.y + 2.4, m.z, (0.9 + s * 0.26) * (0.45 + 0.55 * end), rnd(6, 9), SOOT, 0.92 * end) / Math.max(0.7, S.room); } break; }
      case E.Trail: { const k = m.age / m.life; m.vy -= 14 * dt; m.vx *= 1 - 0.25 * dt; m.vz *= 1 - 0.25 * dt; m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt; if (st.air && m.y < ground.land(m.x, m.z) + 0.4) { sparks(16, m.x, m.y + 0.3, m.z, 0, 0.6, 0, 0.8, 16, 0.9, 0.07); if (Math.random() < 0.35) burn(m.x, ground.land(m.x, m.z), m.z, s * 0.9); m.kind = E.Off; break; }
        const v = Math.hypot(m.vx, m.vy, m.vz) + 1e-3, X = m.vx / v, Y = m.vy / v, Z = m.vz / v, step = s * 2.4; m.acc += v * dt; m.acc2 += dt * 34 * (1 - k); // one unbroken line of smoke, burning where it is youngest
        while (m.acc > step) { m.acc -= step; const life = rnd(1.1, 1.7) * (1.15 - 0.5 * k), p = puff(m.x - X * m.acc, m.y - Y * m.acc, m.z - Z * m.acc, m.vx * 0.04, 0.5, m.vz * 0.04, s * 1.55, s * 3, life, SOOT, 0.8, 0, 0.6); if (!p) continue; p.slim = 0.24; p.ax = X; p.ay = Y; p.az = Z; p.f0 = 0.22; p.f1 = 0.9; p.fadeIn = 0.02; p.fadeOut = 0.2; p.drag = 1.5; p.wind = 0.5; p.heat = 1 - k; p.cool = life * Math.max(3, v / 5); } // it burns for the first five metres behind the piece, however slowly the world runs: a comet, not a sausage
        while (m.acc2 > 1) { m.acc2 -= 1; K.add(SPARK, m.x, m.y, m.z, m.vx * 0.75 + rnd(-4, 4), m.vy * 0.75 + rnd(-4, 4), m.vz * 0.75 + rnd(-4, 4), rnd(0.2, 0.6), 0.10, 0.07, 9, 0.8, 24, 11, 3, 16, 4, 0.6); } break; }
      case E.Fuse: { m.x += m.vx * dt; m.z += m.vz * dt; m.y = ground.land(m.x, m.z) + 0.4; m.acc += Math.hypot(m.vx, m.vz) * dt; if (m.acc < 1.8) break; m.acc = 0; const p = fireball(m.x, m.y + 0.6, m.z, m.vx * 0.1, 2, m.vz * 0.1, rnd(1.6, 2.4), rnd(0.5, 0.9), 1.3, 0, 0.6); if (p) p.pace = 1; if (Math.random() < 0.6) billow(m.x, m.z, rnd(-3, 3), rnd(-3, 3), 1, rnd(3, 4.5), rnd(1.4, 2.2), STREET, 0.7, 0, 0.4); sparks(8, m.x, m.y, m.z, m.vx * 0.004, 0.6, m.vz * 0.004, 0.7, 14, 0.6, 0.06); light(m.x, m.y + 2, m.z, 1600, 0.2, 1, 0.55, 0.2, 2); break; }
      case E.Shell: { m.vy -= 9 * dt; m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt; S.spot(LOOK.glow, m.x, m.y, m.z, 2.4, 14, 9, 4); m.acc += dt * 60; while (m.acc > 1) { m.acc -= 1; K.add(SPARK, m.x, m.y, m.z, m.vx * 0.2 + rnd(-2, 2), m.vy * 0.2 + rnd(-2, 2), m.vz * 0.2 + rnd(-2, 2), rnd(0.4, 1), 0.12, 0.08, 6, 1.4, 20, 11, 3, 14, 4, 0.6); } break; }
      case E.Jet: { const k = 1 - m.age / m.life; m.acc += dt * 22; while (m.acc > 1) { m.acc -= 1; const p = fireball(m.x, m.y, m.z, m.vx * rnd(0.8, 1.1), m.vy, m.vz * rnd(0.8, 1.1), s * rnd(0.9, 1.3), 0.7, 1.2 * k + 0.2, 0, 0.8); if (p) { p.drag = 2.2; p.f0 = 0.05; p.f1 = 0.75; p.s0 = s * 0.4; } } light(m.x + m.vx * 0.2, m.y + 4, m.z + m.vz * 0.2, 5000 * k, 0.12, 1, 0.55, 0.2, 3); break; }
      case E.Billow: { const k = 1 - m.age / m.life; m.acc += dt * 3.2 * k * Math.max(0.3, S.room); while (m.acc > 1) { m.acc -= 1; const a = rnd(0, TAU), v = rnd(10, 26); billow(m.x + Math.cos(a) * s * 0.6, m.z + Math.sin(a) * s * 0.6, Math.cos(a) * v, Math.sin(a) * v, s * 0.8, s * rnd(2, 2.8), rnd(6, 9), [m.r, m.g, m.b], 0.92); } break; }
      case E.Core: { const p = 0.75 + 0.25 * Math.sin(m.age * 2.3) * Math.sin(m.age * 0.7 + 1); S.spot(LOOK.glow, m.x, m.y + 3, m.z, s * 1.8 * p, 0.2, 1.2, 1.0); light(m.x, m.y + 6, m.z, 9000 * p, 0.12, 0.16, 1, 0.82, 8); m.acc += dt * 1.4; while (m.acc > 1) { m.acc -= 1; smoke(m.x, m.y + 2, m.z, s * 0.35, rnd(7, 10), STEAM, 0.8); } if (Math.random() < dt * 9) K.add(EMBER, m.x + rnd(-s, s) * 0.5, m.y + 2, m.z + rnd(-s, s) * 0.5, rnd(-3, 3), rnd(6, 16), rnd(-3, 3), rnd(2, 5), 0.12, 0.05, -1, 0.5, 2, 15, 12, 0.6, 5, 4); break; }
    }
  };
  const mid = (b: { pos: readonly number[]; prev: readonly number[] }, a: number): THREE.Vector3 => v3.set(b.prev[0] + (b.pos[0] - b.prev[0]) * a, b.prev[1] + (b.pos[1] - b.prev[1]) * a, b.prev[2] + (b.pos[2] - b.prev[2]) * a);
  /** What is falling, sliding or burning right now leaves something behind. */
  const follow = (f: FrameCtx, dt: number): void => {
    const { sim, alpha } = f; let k = 0;
    for (const c of sim.clusters as readonly ClusterState[]) { if (c.done) continue; const m = clusterOf.get(c.id); if (!m) continue; const v = Math.hypot(c.vel[0], c.vel[1], c.vel[2]), s = Math.min(1.7, Math.cbrt(m.cells / 40)); m.acc += dt * Math.min(5, 0.6 + v * 0.16) * Math.max(0.25, S.room); if (m.acc < 1) continue; m.acc = 0; const p = mid(c, alpha), q = puff(p.x + rnd(-6, 6) * s, p.y + rnd(-5, 4) * s, p.z + rnd(-6, 6) * s, c.vel[0] * 0.3 + rnd(-4, 4), c.vel[1] * 0.3, c.vel[2] * 0.3 + rnd(-4, 4), 4 * s, rnd(9, 13) * s, rnd(3.5, 5.5), m.tint, 0.88); if (q) q.buoy = -1; if (Math.random() < 0.5) rubble(8 * s, p.x, p.y, p.z, c.vel[0] * 0.7, c.vel[1] * 0.6, c.vel[2] * 0.7, 6, 0.15, 1, RUBBLE[m.mat], [m.tint[0] * 0.75, m.tint[1] * 0.75, m.tint[2] * 0.75], 7 * s); if (m.mat === 'glass') glitter(6 * s, p.x, p.y, p.z, c.vel[0], c.vel[1], c.vel[2], 14, 2, 0.08); }
    for (const b of sim.bodies as readonly BodyState[]) {
      const big = (S.mine = b.kind === 'rocket'), i = big ? b.ref % 8 : 8 + (b.id % 1016), on = b.burning && !b.hidden && (big || k++ < 4 + 10 * S.room), hot = hotness[i] = on ? Math.min(1, hotness[i] + dt * 1.2) : Math.max(0, hotness[i] - dt * 0.3); if (b.hidden || hot < 0.05) continue; /* dies down within three seconds: a column ends in wisps, nobody cuts it off */ const v = Math.hypot(b.vel[0], b.vel[1], b.vel[2]), p = mid(b, alpha), s = big ? 2.6 : 1.5; if (on) fires++;
      trailAcc[i] += dt * (big ? 2.2 + v * 0.5 : 1.4 + v * 0.3) * Math.max(0.7, S.room); if (trailAcc[i] < 1) continue; trailAcc[i] = 0;
      const quick = Math.min(1, Math.max(0, (v - 14) / 50)), way = 1 / (v + 1e-3);
      if (!on) { /* only the smoke is left */ } else if (v > 6) { // a tongue as long as the piece itself, however slowly the world runs, not a rope of fire from the hole to the wreck
        const o = fireball(p.x - b.vel[0] * way, p.y + 0.6, p.z - b.vel[2] * way, b.vel[0] * 0.3, 3, b.vel[2] * 0.3, s * rnd(1.0, 1.5), Math.min(1.4, Math.max(0.09, (big ? 17 : 9) * way * rnd(0.6, 1.2))), 1.15, 0, 0.8); if (o) { o.f0 = 0.06; o.f1 = 0.8; o.slim = 0.62; o.ax = b.vel[0] * way; o.ay = b.vel[1] * way; o.az = b.vel[2] * way; o.s0 = o.size = o.s1 * 0.8; o.buoy *= 1 - quick; }
      } else flame(p.x + rnd(-0.6, 0.6), p.y + (big ? 0.3 : 0), p.z + rnd(-0.6, 0.6), s * rnd(1.3, 1.9), 1.7);
      if (quick < 0.3 || Math.random() > 0.55 * quick) smoke(p.x, p.y + 1.3 * s * (1 - quick), p.z, s * (0.35 + 0.6 * hot) * (1 - 0.35 * quick), rnd(5, 8) * (1 - 0.74 * quick), SOOT, (0.92 - 0.3 * quick) * hot, v > 6 ? b.vel : undefined); if (big && v > 14) sparks(7, p.x, p.y - b.hy, p.z, b.vel[0] * 0.02, 0.35, b.vel[2] * 0.02, 0.6, 18, 0.8, 0.08);
    }
    S.mine = false;
    for (const o of sim.orbital ?? []) { if (o.landed || !st.air) continue; const p = mid(o, alpha); S.spot(LOOK.glow, p.x, p.y, p.z, o.r * 5, 9, 5.2, 2.6); S.spot(LOOK.flare, p.x, p.y, p.z, o.r * 3, 16, 14, 12); if (S.room > 0.2) { const q = puff(p.x, p.y, p.z, o.vel[0] * 0.05, o.vel[1] * 0.05, o.vel[2] * 0.05, o.r * 0.9, o.r * 3.6, rnd(3, 5), [0.5, 0.5, 0.52], 0.7, 0, 0.6); if (q) { q.soft = 0.5; q.drag = 2; } } for (let j = 0; j < 3; j++) K.add(SPARK, p.x, p.y, p.z, o.vel[0] * 0.4 + rnd(-12, 12), o.vel[1] * 0.4 + rnd(-12, 12), o.vel[2] * 0.4 + rnd(-12, 12), rnd(0.4, 1.1), 0.3, 0.1, 6, 0.8, 34, 17, 6, 20, 5, 1); }
    if (falling(sim)) { // low through a street: the wake tears dust off the ground on both sides
      const r = sim.rocket, x = r.pos[0], z = r.pos[2], h = r.pos[1] - ground.land(x, z), k = Math.min(1, (52 - h) / 34), fast = Math.min(1, Math.max(0, (r.speed - 290) / 260)), real = realHeight(sim), clouds = below(real, WAY.shreds);
      if (fast > 0) { // speed: shreds of cloud come at the lens and pass it on all sides, and the whole ship shakes, the harder the thicker the air
        st.shake = Math.max(st.shake, 0.56 * fast * airAt(real) * (0.45 + 0.55 * Math.min(1, 380 / Math.max(120, h)))); wispAcc += dt * 15 * fast * clouds; const v = Math.hypot(r.vel[0], r.vel[1], r.vel[2]) + 1, X = r.vel[0] / v, Y = r.vel[1] / v, Z = r.vel[2] / v, l = Math.hypot(X, Z) + 1e-3;
        while (wispAcc > 1) { wispAcc -= 1; const a = rnd(0, TAU), q = rnd(9, 26), c = Math.cos(a) * q, u = Math.sin(a) * q, d = v * rnd(0.32, 0.46), px = r.pos[0] + X * d + (Z / l) * c - (X * Y / l) * u, py = r.pos[1] + Y * d + l * u, pz = r.pos[2] + Z * d - (X / l) * c - (Z * Y / l) * u; if (py < ground.top(px, pz) + 6) continue; const p = S.add(LOOK.dust, px, py, pz, 0, 0, 0, rnd(2.5, 6), rnd(5, 9), 0.95, 0); if (!p) continue; tint(p, CLOUD, 1); p.alpha = rnd(0.10, 0.24) * clouds; p.soft = 1; p.fadeIn = 0.35; p.fadeOut = 0.8; p.drag = 0; p.wind = 0; p.f0 = rnd(0.3, 0.6); p.f1 = 0.9; p.rot = rnd(-3, 3); p.aspect = rnd(0.55, 0.9); p.erode = 0.3; }
      } if (k > 0 && r.speed > 60) { wakeAcc += dt * 16 * k * Math.max(0.3, S.room); while (wakeAcc > 1) { wakeAcc -= 1; const side = Math.random() < 0.5 ? 1 : -1, L = Math.hypot(r.vel[0], r.vel[2]) + 1, nx = r.vel[2] / L, nz = -r.vel[0] / L; if (ground.water(x, z)) { const p = billow(x + nx * side * 5, z + nz * side * 5, nx * side * 14, nz * side * 14, 2.4, 7, 2.2, [0.74, 0.78, 0.80], 0.7 * k); if (p) p.soft = 0.6; drops(10, x + nx * side * 5, ground.land(x, z) + 0.5, z + nz * side * 5, nx * side * 0.4, 0.8, nz * side * 0.4, 0.4, 18, 1.6, 0.12); } else { billow(x + nx * side * 5 - r.vel[0] * 0.02, z + nz * side * 5 - r.vel[2] * 0.02, nx * side * 18 + r.vel[0] * 0.08, nz * side * 18 + r.vel[2] * 0.08, 2.2, rnd(6, 9), rnd(1.8, 2.8), STREET, 0.65 * k, 0, 0.6); if (Math.random() < 0.4) papers(2, x + nx * side * 5, ground.land(x, z) + 0.4, z + nz * side * 5, nx * side * 14 + r.vel[0] * 0.1, 9, nz * side * 14 + r.vel[2] * 0.1, 5, 1); grit(5, x + nx * side * 4, ground.land(x, z) + 0.3, z + nz * side * 4, nx * side * 0.5, 0.6, nz * side * 0.5, 0.5, 24, 1.4, [0.2, 0.18, 0.16], 0.06); } } } }
    for (const w of vents) if ((w.acc -= dt) < 0) { w.acc = w.steam ? 1.1 : 1.6; if ((w.x - eye.x) ** 2 + (w.z - eye.z) ** 2 < 1100 * 1100 && ground.top(w.x, w.z) > w.y - 8 && S.room > 0.3) { const p = puff(w.x, w.y, w.z, WIND.x * 0.5, w.steam ? 7 : 5, WIND.z * 0.5, w.r * 0.8, w.r * 2.4, 9, w.steam ? STEAM : [0.5, 0.5, 0.5], w.steam ? 0.85 : 0.5, 0, 0.1); if (p) { p.drag = 0.2; p.buoy = 0.6; p.grow = 1.4; p.soft = 0.35; } } }
  };
  /** The four lights that matter most from here. */
  const lamps = (dt: number): void => {
    const P = BLAST.uBlastPos.value, C = BLAST.uBlastCol.value, best: (Flash | null)[] = [null, null, null, null], score = [0, 0, 0, 0];
    for (const f of flashes) { if (f.life <= 0) continue; f.age += dt; if (f.age >= f.life) { f.life = 0; f.now = 0; continue; } const u = 1 - f.age / f.life; f.now = f.power * Math.min(1, u * 3) * (0.9 * Math.exp(-f.age * 9) + 0.1 * u); /* two or three bright frames, then no more than a fire gives */ const w = f.now / ((f.x - eye.x) ** 2 + (f.y - eye.y) ** 2 + (f.z - eye.z) ** 2 + 2500); for (let i = 0; i < LAMPS; i++) if (w > score[i]) { for (let j = LAMPS - 1; j > i; j--) { best[j] = best[j - 1]; score[j] = score[j - 1]; } best[i] = f; score[i] = w; break; } }
    for (let i = 0; i < LAMPS; i++) { const f = best[i]; if (f) { P[i].set(f.x, f.y, f.z, f.size); const w = Math.exp(-f.age * 30); C[i].set(f.r + (1 - f.r) * w, f.g + (0.88 - f.g) * w, f.b + (0.7 - f.b) * w).multiplyScalar(f.now); } else C[i].set(0, 0, 0); } const f = best[0]; blast.intensity = f ? f.now : 0; if (f) { blast.pos.set(f.x, f.y, f.z); blast.color.setRGB(f.r, f.g, f.b); }
  };

  const sweep = (/** The flight goes on: only what lies about is swept away. */ on = false): void => { S.clear(); K.clear(on); D.clear(); W.clear(); queue.length = 0; batch.length = 0; clusterOf.clear(); hotness.fill(0); for (const m of emitters) m.kind = E.Off; for (const f of flashes) { f.life = 0; f.now = 0; } for (const w of waves) w.strength = 0; for (const r of recent) r.on = false; for (const c of BLAST.uBlastCol.value) c.set(0, 0, 0); st.time = 0; if (!on) st.shake = st.flash = haste = 0; st.dust = 14; st.rubble = 420; lastBig = -9; warm = false; blasts.reset(); blast.intensity = 0; };
  /** The browser compiles how explosions are made while the first ones are made, and that one frame would take 12 ms. So a dozen are thrown in the wings, small ones first and piece by piece. Every piece is swept away again before the next frame: nobody sees them. */
  let rehearsed = false; function* rehearse(l: PlaceLayout): Generator<void, void, void> {
    rehearsed = true; const B = l.bounds, x = (B.x0 + B.x1) / 2, z = (B.z0 + B.z1) / 2, y = 24, cam = new THREE.PerspectiveCamera(58, 1.78, 0.3, 3000); cam.position.set(x + 26, y + 6, z + 18); cam.lookAt(x, y, z); cam.updateMatrixWorld();
    const acts: ((n: number) => void)[] = [
      (n) => rubble(90 * n, x, y, z, 5, 20, 5, 38, 0.2, 2, [SHEET, ANGLE, LUMP, SLAB, ROD, BRICK], STREET, 7), (n) => { panes(60 * n, x, y, z, 0, 18, 0, 36, 0.04, 0.9, 6); past(16 * n, x, y, z, 0.1, 0.4, [SHEET, ANGLE, SHARD], STREET, 0.2, 0.5); },
      (n) => { grit(200 * n, x, y, z, 0, 0.8, 0, 0.7, 95, 3, SOIL, 0.1); sparks(100 * n, x, y, z, 0, 0.5, 0, 0.8, 90, 1.5); glitter(30 * n, x, y, z, 0, 3, 0, 20, 1); }, (n) => { fireball(x, y, z, 0, 9, 0, 12 * n, 2, 1, 0, 1); puff(x, y, z, 0, 2, 0, 3, 8, 2, SOOT, 0.8, 0, 0.6); billow(x, z, 3, 3, 2, 3, 2, STREET, 0.7, 0, 0.4); },
      (n) => { if (n > 0.2) detonate(x, y, z, 1, 20, 0, 20); }, (n) => kit.spikes(8 * n, x, y, z, 50, 3, 3, STREET, 0.1, 1.2), (n) => { touch(x, y, z, 0.3 + 0.4 * n, 'steel', 'concrete', true); touch(x, y, z, 0.5, 'glass', 'asphalt', false); },
    ];
    for (let i = 0; i < 14; i++) for (const act of acts) {
      eye.copy(cam.position); act(Math.min(1, 0.05 * 1.4 ** i)); S.simulate(0.02, 0.02, 0, true); S.build(cam, cam.position, 0.7); K.update(0.02, 0, true, 0, rush); D.update(0.02); sweep(); yield;
    }
  }

  view.thickness = (a, b) => S.thickness(a, b); // the cameras look for a free view
  const api: Fx3 = {
    object, distortions: waves, blast, shake: 0, flash: 0, stats: { sprites: 0, layers: 0, debris: 0, fires: 0 },
    *load(l: PlaceLayout): Generator<void, void, void> {
      layout = l; api.reset(); vents.length = 0; signs.load(l); chains = l.structures.filter((s) => s.explosive?.lights?.length); yield; yield* ground.load(l); yield;
      for (const s of l.structures) if (s.style === 'cooling' || (s.style === 'brick' && s.nx === 1 && s.nz === 1 && s.ny > 3)) { const steam = s.style === 'cooling'; if (vents.length < 10) vents.push({ x: s.x, y: s.y + s.ny * s.sy, z: s.z, r: steam ? s.nx * s.sx * 0.32 : 2.2, s: s.id, steam, acc: Math.random() }); } if (!rehearsed) { yield; yield* rehearse(l); }
    },
    onEvents, thickness: (a, b) => S.thickness(a, b),
    update(f: FrameCtx): void {
      const { sim, camera, realDt } = f, dt = Math.min(f.dt, 0.1), moon = sim.world === 'moon'; object.visible = !moon; if (moon) return; eye.copy(camera.position); st.air = isCity(sim); st.time += dt; fires = 0;
      st.dust = Math.min(14, st.dust + dt * 16); st.rubble = Math.min(420, st.rubble + dt * 420); st.thuds = Math.min(12, st.thuds + dt * 14); st.shake *= Math.exp(-realDt * 4.2); st.flash *= Math.exp(-realDt * 9);
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].at <= st.time) { const q = queue[i]; queue[i] = queue[queue.length - 1]; queue.pop(); q.fn(); }
      for (const m of emitters) if (m.kind !== E.Off) run(m, dt); follow(f, dt); lamps(dt); ground.refresh(sim);
      for (const w of waves) if (w.strength > 0) { w.age += dt; const u = w.age / w.life; if (u >= 1) { w.strength = 0; continue; } w.radius += w.speed * dt; w.width = 2 + w.radius * 0.05; w.strength = w.peak * (1 - u) * (1 - u); }
      const r = sim.rocket, dive = falling(sim), real = realHeight(sim), up = GLOBE.SPEED + (r.speed - DIVE.SPEED) / KEEP, k = dive ? below(real, WAY.lines) : 0; v3.copy(camera.position).sub(last); if (warm && realDt > 0) rush.copy(v3).divideScalar(Math.max(realDt, 1e-3)); last.copy(camera.position); warm = true;
      // high up a second of the way is a hundred kilometres. The lines run as fast as the ship flies, or they would be noise; after a cut they stand still
      { const v = rush.length(), most = dive ? 1.1 * Math.max(DIVE.SPEED, up + (r.speed - up) * k) : 2_000; if (v > most) { rush.multiplyScalar(dive ? most / v : 0); v3.multiplyScalar(most / v); } drift.add(v3); K.travel(drift); }
      const v = rush.length(), low = Math.min(1, 0.25 + 60 / Math.max(20, camera.position.y - ground.land(camera.position.x, camera.position.z))), burn_ = !r.burning || (st.air && !dive) ? 0 : Math.min(1, 0.4 + Math.max(0, (dive ? up : v) - 950) / 1100) * (1 - k); haste += (burn_ - haste) * (1 - Math.exp(-realDt * 7));
      const grit3 = sim.phase === 'crash' || sim.phase === 'settled' ? 0 : Math.max(haste > 0.02 ? haste : 0 /* in space they come with the fire and go with it */, st.air ? Math.max(Math.min(1, Math.max(0, (v - 45) / 160)) * low, Math.min(1, Math.max(0, (v - 260) / 300))) * (dive ? below(real, WAY.streaks) : 1) : 0); // go fast enough and the air itself becomes lines, as many as there is air
      S.simulate(dt, realDt, f.time, st.air); over = sim.phase === 'settled' ? over + realDt : 0; if (over > 0) S.settle(realDt, over); S.build(camera, f.focus, sim.phase === 'crash' ? 0.72 : over > 0 ? Math.min(0.97, 0.6 + over * 0.12) : 0); K.shape(camera.aspect); K.update(dt, ground.land(f.focus.x, f.focus.z), st.air, grit3, rush, realDt > 0 ? dt / realDt : 1); D.update(dt); W.update(dt); signs.update(f.time, sim.pickupTaken, !st.air ? 0 : dive ? 2 : sim.phase === 'crash' ? 1 : 0, dive ? below(real, WAY.coins) : 1);
      api.shake = st.shake; api.flash = st.flash; const s = api.stats; s.sprites = S.n; s.layers = S.layers; s.debris = D.count; s.fires = fires;
    },
    reset: () => sweep(),
    prime(camera: THREE.PerspectiveCamera): void { const p = camera.getWorldDirection(v3).multiplyScalar(60).add(camera.position), { x, y, z } = p; eye.copy(camera.position); st.air = true; blasts.explode(layout, { t: 'explosion', kind: 'transformer', pos: [x, y, z], radius: 20, power: 1 }, -9); blasts.explode(layout, { t: 'explosion', kind: 'tank', pos: [x, y, z], radius: 30, power: 1 }, -9); K.motes.visible = true; for (let i = 0; i < 3; i++) S.simulate(0.05, 0.05, 0, true); S.build(camera, p, 0); K.update(0.05, 0, true, 0.5, new THREE.Vector3(100, 0, 0)); D.update(0.05); W.update(0.05); },
    setQuality(q: Quality): void { const T = TIER[q.tier], k = q.particles / TIERS[q.tier].particles; /* below 1: the card is at its end (stage.ts) */ st.quality = q; st.q = T.q * k; st.low = q.tier === 'low'; S.limit = Math.max(3, Math.round(T.layers * k)); },
  };
  return api;
}
