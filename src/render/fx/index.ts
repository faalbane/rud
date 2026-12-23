/**
 * Fire, smoke, dust, glass, sparks and rubble. This file is the choreography of a run: which event throws what, and everything that keeps burning, leaking or
 * drifting afterwards. Explosions are in blasts.ts, the building blocks and particle systems in kit.ts (sprites, streaks, scraps, debris, shock fronts, field).
 */
import * as THREE from 'three';
import { GRAVITY } from '../../config.ts';
import { cellCenter } from '../../sim/city.ts';
import type { CityLayout, Material, Quality, SimEvent, SimView, StructStyle } from '../../types.ts';
import { steamVents } from '../city/structPlant.ts';
import type { ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { LAYER_FX } from '../passes.ts';
import { isMobile } from '../quality.ts';
import { ATLAS_FILES } from './atlas.ts';
import { makeBlasts } from './blasts.ts';
import { BEAM, BRICK, LUMP, PANEL, PLANK, REBAR, SLAB, WHEEL } from './debris.ts';
import { E, makeKit, type RGB, rnd, STEAM, STREET, TAU, TIER } from './kit.ts';
import { makeNoise } from './noise.ts';
import { GLASS, LEAF, PAPER, SPLINTER } from './scraps.ts';
import * as P from './sprites.ts';
import { EMBER, SPARK } from './streaks.ts';

/** Matches post.ts' Distortion: a refracting shock front. strength 0 = slot unused. */
export interface Wave { x: number; y: number; z: number; radius: number; width: number; strength: number }
export interface Fx extends RenderModule {
  preload(onProgress?: (p: number) => void): Promise<void>;
  readonly lights: THREE.PointLight[];
  readonly blast: { pos: THREE.Vector3; intensity: number; color: THREE.Color };
  shake: number; flash: number;
  /** Fixed set of refraction sources for post; ignore entries with strength 0. */
  readonly distortions: readonly Wave[];
  /** Put one of everything in front of the camera so a warm-up render compiles and uploads it; call reset() afterwards. Also warms the CPU side. */
  prime(camera: THREE.PerspectiveCamera): void;
  readonly stats: { sprites: number; layers: number; debris: number; fires: number };
  reset(): void;
}

const METAL = new Set<StructStyle>(['tank', 'container', 'billboard', 'crane', 'ship', 'canopy']);
/** Buildings with windows and desks behind them. */
const OFFICE = new Set<StructStyle>(['glass', 'concrete', 'deco', 'brutalist', 'brick', 'retail']);
/** What each material sheds. */
const RUBBLE: Record<Material, readonly number[]> = {
  steel: [PANEL, PANEL, BEAM], glass: [PANEL, SLAB, BEAM, LUMP], concrete: [SLAB, LUMP, LUMP, REBAR, SLAB], brick: [BRICK, BRICK, BRICK, LUMP, PLANK], wood: [PLANK, PLANK, PLANK, LUMP], fuel: [PANEL, BEAM], asphalt: [LUMP], dough: [LUMP],
};
const POWDER: Partial<Record<Material, RGB>> = { concrete: [0.42, 0.39, 0.36], brick: [0.36, 0.2, 0.14], asphalt: [0.2, 0.19, 0.18], dough: [0.62, 0.45, 0.28], wood: [0.36, 0.27, 0.18] };
const SPRINKLES: readonly RGB[] = [[1, 0.25, 0.5], [0.2, 0.7, 1], [1, 0.85, 0.15], [0.3, 0.9, 0.35], [1, 1, 1]];

/** Merge a lossy greyscale image into the alpha of `rgb`; `columns` = 2 when it only covers the left half. Compression noise near zero is cut. */
function withAlpha(renderer: THREE.WebGLRenderer, rgb: THREE.Texture, grey: THREE.Texture, columns: 1 | 2): THREE.Texture {
  const { width, height } = rgb.image as HTMLImageElement, rt = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
  const mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { a: { value: rgb }, b: { value: grey } }, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D a, b; varying vec2 v; void main() { float x = v.x * ${columns}.0; gl_FragColor = vec4(texture2D(a, v).rgb, x < 1.0 ? clamp((texture2D(b, vec2(x, v.y)).r - 0.016) / 0.984, 0.0, 1.0) : 0.0); }` });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), old = renderer.getRenderTarget(); quad.frustumCulled = false;
  renderer.setRenderTarget(rt); renderer.render(quad, new THREE.Camera()); renderer.setRenderTarget(old);
  mat.dispose(); quad.geometry.dispose(); rgb.dispose(); grey.dispose(); return rt.texture;
}

export function createFx(layout: CityLayout, models: Pick<ModelLibrary, 'debris'>, quality: Quality, renderer: THREE.WebGLRenderer): Fx {
  const kit = makeKit(layout, models, quality), { S, K, F, W, D, d, field, flashes, emitters, waves, queue, recent, camPos, st, light, jolt, front, emitter, fireball, puff, glow, sparks, glitter, embers, rubble, panes, windows, litter, papers, leaves, splinters, dustRing, burn, kindle, detonate, spray } = kit;
  const blasts = makeBlasts(kit, layout), object = new THREE.Group(), T = kit.T;
  for (const m of [S.mesh, ...K.group.children, ...W.group.children]) { m.layers.set(LAYER_FX); m.renderOrder += 14; } // over the scattered clouds (10), under the rocket's own trail (38)
  const lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffffff, 0, 0, 2); l.castShadow = false; return l; });
  object.add(S.mesh, K.group, W.group, F.mesh, D.group, ...lights);
  const clusterSize = new Map<number, { cells: number; tint: RGB; mat: Material }>(), blast = { pos: new THREE.Vector3(), intensity: 0, color: new THREE.Color() };
  let lastBig = -9, wreckAcc = 0, fires = 0, driftAcc = 0; const trailAcc = new Float32Array(32);
  const c3: [number, number, number] = [0, 0, 0], tv = new THREE.Vector3(), tq = new THREE.Quaternion();

  // ── Things breaking ─────────────────────────────────────────────────────────────────────────
  const dustTint = (s: number): RGB => { const S0 = layout.structures[s], t = S0.tint, p = POWDER[S0.mat] ?? STREET; return [p[0] * 0.8 + t[0] * 0.2, p[1] * 0.8 + t[1] * 0.18, p[2] * 0.8 + t[2] * 0.16]; };
  const hexTint = (c: number): RGB => { const l = (v: number) => (v / 255) ** 2.2; return [l((c >> 16) & 255), l((c >> 8) & 255), l(c & 255)]; };
  const cellBatch: Extract<SimEvent, { t: 'cell' }>[] = [];
  const breakCells = () => {
    const n = cellBatch.length; if (!n) return; field.markDirty();
    const slots = Math.max(1, Math.min(n, Math.floor(st.dust * S.room), st.low ? 5 : 14)), step = n / slots, big = Math.min(2, Math.cbrt(step)); st.dust = Math.max(0, st.dust - slots);
    for (let k = 0; k < slots; k++) {
      const c = cellBatch[Math.min(n - 1, Math.floor((k + Math.random()) * step))], s = layout.structures[c.s], [x, y, z] = c.pos, [vx, vy, vz] = c.vel, e = Math.min(1.6, 0.5 + c.energy * 0.5), t = s.tint, metal = METAL.has(s.style), mat = metal ? 'steel' : s.mat;
      if (mat === 'steel' || mat === 'fuel') { sparks(18, x, y, z, vx * 0.01, 0.4, vz * 0.01, 0.9, 38, 1.1); rubble(4 * big, x, y, z, vx * 0.6, vy * 0.5 + 4, vz * 0.6, 9, 0.5, 1.8, RUBBLE.steel, t); puff(x, y, z, vx * 0.2, 1, vz * 0.2, 3, 9 * big, rnd(2, 3.4), 0.3, 0.28, 0.26, 0.5); continue; }
      const dust = dustTint(c.s), glass = mat === 'glass';
      for (let j = big > 1.3 && !st.low ? 2 : 1; j > 0; j--) puff(x + rnd(-3, 3), y + rnd(-3, 3), z + rnd(-3, 3), vx * rnd(0.12, 0.45) + rnd(-4, 4), vy * 0.25 + rnd(-1, 4), vz * rnd(0.12, 0.45) + rnd(-4, 4), 4.2 * big, rnd(9, 15) * big * Math.sqrt(e), rnd(2.6, 5.2), dust[0], dust[1], dust[2], glass ? 0.6 : 0.88);
      rubble((glass ? 3 : mat === 'brick' ? 11 : mat === 'wood' ? 8 : 6) * Math.min(big * 1.3, 2.4) * e, x, y, z, vx * 0.55, vy * 0.4 + 5, vz * 0.55, 10, 0.25, (c.fate === 'crush' ? 0.8 : mat === 'concrete' ? 1.5 : 1.1) * (0.7 + e), RUBBLE[mat], mat === 'wood' ? [0.5, 0.36, 0.22] : mat === 'brick' ? [0.46, 0.2, 0.13] : [dust[0] * 1.1, dust[1] * 1.1, dust[2] * 1.1]);
      if (glass || OFFICE.has(s.style)) { panes((glass ? 9 : 2.5) * big, x, y, z, vx * 0.5, vy * 0.4 + 2, vz * 0.5, 7, 0.12, glass ? 1.5 : 0.7); if (glass || Math.random() < 0.4) glitter((glass ? 14 : 5) * big, x, y, z, vx, vy, vz, 26, 3.2, 0.1); }
      if (mat === 'wood') splinters(5 * big, x, y, z, vx * 0.5, vy * 0.4 + 5, vz * 0.5, 11, 0.7); else if (OFFICE.has(s.style) && y > 8 && Math.random() < 0.5) papers(5 * big, x, y, z, vx * 0.4, 5, vz * 0.4, 9);
    }
    for (let i = 0; i < n; i += Math.max(1, n >> 2)) { const r = recent[(st.recentAt = (st.recentAt + 1) % recent.length)], p = cellBatch[i].pos; r.x = p[0]; r.y = p[1]; r.z = p[2]; r.on = true; }
    cellBatch.length = 0;
  };
  /** Two bodies touching. k = 0..1. What flies off depends on what they are made of. */
  const touch = (x: number, y: number, z: number, k: number, a: Material, b: Material, ram: boolean) => {
    const pair = (m: Material) => a === m || b === m, hard = (m: Material) => m === 'steel' || m === 'fuel', metal = hard(a) || hard(b), road = pair('asphalt'), stone = pair('concrete') || pair('brick');
    if (pair('dough')) { if (k > 0.1) { for (let i = 0; i < 3; i++) litter(PAPER, 4 * k, x, y + 1, z, 0, 6, 0, 9, 0.22, SPRINKLES[(Math.random() * SPRINKLES.length) | 0], 4); puff(x, y + 0.5, z, 0, 1, 0, 2, 7, 2, 0.62, 0.45, 0.28, 0.4); } return; }
    if (metal && !pair('wood')) { // steel on steel is brightest, on stone it is short and yellow, on the road it is a spray
      const both = hard(a) && hard(b), n = (both ? 10 : road ? 7 : 5) + (both ? 70 : 34) * k * k + (ram ? 26 * k : 0); sparks(n, x, y + 0.2, z, 0, 0.5, 0, 0.88, (both ? 20 : 13) + (both ? 44 : 30) * k, 0.45 + 0.75 * k, 0.05 + 0.07 * k);
      if (both && k > 0.35) { glow(P.FLARE, x, y + 0.4, z, 3 + 9 * k, 5 + 13 * k, 0.07, 20, 15, 9); if (k > 0.6) light(x, y + 1, z, 5000 * k, 0.16, 1, 0.72, 0.4, 1); } }
    if (ram && k > 0.25) { if (Math.random() < 0.5 + k) rubble(1 + 3 * k, x, y + 0.6, z, 0, 5, 0, 8, 0.2, 0.6, [PANEL], [0.16, 0.16, 0.17], 1); panes(1 + 5 * k, x, y + 0.9, z, 0, 4, 0, 7, 0.06, 0.2, 1); if (k > 0.75 && Math.random() < 0.4) rubble(1, x, y + 0.4, z, rnd(-14, 14), 6, rnd(-14, 14), 4, 0.42, 0.42, [WHEEL], [0.1, 0.1, 0.1], 1); }
    if (pair('glass') && k > 0.08) { glitter(6 + 26 * k, x, y + 0.4, z, 0, 14, 0, 6 + 16 * k, 1.4, 0.06); panes(1 + 7 * k, x, y + 0.4, z, 0, 4, 0, 6, 0.08, 0.35, 1); }
    if (pair('wood') && k > 0.12) splinters(2 + 9 * k, x, y + 0.5, z, 0, 6, 0, 8, 0.45);
    if ((stone || (road && !metal)) && k > (metal ? 0.3 : 0.18) && st.dust > 3) { st.dust--; const c = POWDER[pair('brick') ? 'brick' : pair('concrete') ? 'concrete' : 'asphalt']!; puff(x, y + 0.5, z, rnd(-2, 2), 1.5, rnd(-2, 2), 1.2 + 2 * k, 4 + 8 * k, rnd(1.8, 3), c[0], c[1], c[2], 0.35 + 0.35 * k); if (k > 0.4) rubble(1 + 4 * k, x, y + 0.4, z, 0, 5, 0, 6, 0.12, 0.4, pair('brick') ? [BRICK] : [LUMP], c, 1); }
  };

  const onEvents = (events: readonly SimEvent[], f: FrameCtx) => {
    camPos.copy(f.camera.position); if (f.sim.world === 'moon') return; // the Moon module brings its own fire
    for (const e of events) switch (e.t) {
      case 'phase': if (e.phase === 'approach') api.reset(); st.ground = isCity(f.sim); break;
      case 'impact': {
        const [x, y, z] = e.pos, [vx, vy, vz] = e.vel, v = Math.sqrt(vx * vx + vy * vy + vz * vz) + 1, s = Math.min(1.6, Math.max(0.95, 0.8 + v / 620)) * (0.75 + 0.25 * Math.min(1, f.sim.rocket.fuel)), k = 62 / v;
        lastBig = st.time; if (e.surface === 'water') { detonate(x, y + 4, z, s * 0.6, vx * k * 0.5, 14, vz * k * 0.5, { ring: 0 }); break; }
        const h = e.surface === 'ground' ? 0.8 : 1; detonate(x, y, z, s, vx * k * h, Math.max(-10, vy * k * 0.4), vz * k * h, { sparks: 1.6, front: 1.5 });
        for (let i = st.low ? 3 : 7; i > 0; i--) { const t = i / 7; fireball(x, y + 2, z, (vx * k * 2.4 + rnd(-14, 14)) * t, rnd(2, 16), (vz * k * 2.4 + rnd(-14, 14)) * t, rnd(18, 28) * s, rnd(2.2, 3.4), 1.1, rnd(0, 0.12), 1.6); } // tongue punched through the far side
        kit.spikes(e.surface === 'building' ? 9 : 14, x, y, z, 170, 3.2 * s, 3.4, e.surface === 'building' ? STREET : [0.24, 0.2, 0.17], 0.15, 1.3, 0, vx * k * 0.6, vz * k * 0.6); kit.spikes(7, x, y, z, 210, 3.4 * s, 3, STREET, 0.1, 1.2, 1.25, vx * k * 0.8, vz * k * 0.8);
        rubble(80, x, y + 5, z, vx * 0.14, 22, vz * 0.14, 46, 0.4, 2, [PANEL, BEAM, PANEL, LUMP, SLAB], [0.55, 0.55, 0.56], 9 * s); panes(40, x, y + 6, z, vx * 0.1, 18, vz * 0.1, 40, 0.1, 0.9, 6); if (e.surface === 'ground') leaves(14, x, y + 1, z, 0, 14, 0, 26, 12);
        windows(x, z, 170, 60, 420); burn(x, Math.max(0, Math.min(y, field.top(x, z))), z, 9 * s); kindle(x, y, z, 70, 4, 5); break; }
      case 'boom': {
        lastBig = st.time; const [x, y, z] = e.pos, s = Math.min(1.8, 0.95 + 0.55 * e.power); S.sweep(x, y, z, 95 * s, 85); detonate(x, y, z, s, 0, 12, 0, { heat: 1.25, life: 3.8, rise: 1.4, ring: 1.6, trail: 1.5, smoke: 0.7, front: 0 });
        glow(P.FLARE, x, y, z, 170 * s, 240 * s, 0.2, 26, 30, 40); light(x, y + 14, z, 260000 * s, 0.5, 0.75, 0.85, 1.1, 1.4); front(x, y, z, 380 * s, 560, 270, 0.55, 1.1, 4, [0.8, 0.9, 1.1]); front(x, y, z, 240 * s, 330, 200, 0, 0.6, 2, [1, 0.6, 0.3], 0.1);
        kit.wave(x, y, z, 380, 0.9, 1); jolt(x, y, z, 1, 420, 1); kit.spikes(12, x, y, z, 230, 3.6 * s, 3, STREET, 0.1, 1.4, 1.35); if (y - field.top(x, z) < 26) dustRing(x, z, 16 * s, 34, 110, 7, 19, 3.6, STREET, 0.6); burn(x, field.top(x, z), z, 7 * s); kindle(x, y, z, 90, 3, 5); windows(x, z, 240, 90, 480); break; }
      case 'explosion': blasts.explode(e, lastBig); break;
      case 'orbitalHit': { const v = f.sim.orbital?.[e.id]?.vel; if (v) { const l = Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) + 1e-3; blasts.incoming[0] = v[0] / l; blasts.incoming[1] = v[1] / l; blasts.incoming[2] = v[2] / l; } break; }
      case 'satellite': case 'airborne': blasts.knock(e); break;
      case 'cell': cellBatch.push(e); break;
      case 'cluster': clusterSize.set(e.id, { cells: e.cells, tint: dustTint(e.s), mat: layout.structures[e.s].mat }); field.markDirty(); break;
      case 'clusterHit': { const c = clusterSize.get(e.id), t = c?.tint ?? STREET, n = Math.min(3, Math.cbrt(e.crushed / 4)); if (st.dust < 6) break; st.dust -= 5; dustRing(e.pos[0], e.pos[2], 9 * n, 5 + 3 * n, 26 + 6 * n, 6 * n, 15 * n, 6, t, 0.85); jolt(e.pos[0], e.pos[1], e.pos[2], 0.1 * n, 110); if (c?.mat === 'glass') panes(5 * n, e.pos[0], 8, e.pos[2], 0, 6, 0, 18, 0.2, 1.4, 9 * n); break; }
      case 'clusterEnd': {
        const c = clusterSize.get(e.id), t = c?.tint ?? STREET, s = Math.min(1.6, Math.max(0.55, Math.cbrt((c?.cells ?? 60) / 90))), [x, , z] = e.pos; field.markDirty();
        dustRing(x, z, 14 * s, 38 * s, 56 * s, 11 * s, 32 * s, 12, t, 0.95); kit.later(0.3, () => dustRing(x, z, 10 * s, 24 * s, 34 * s, 14 * s, 38 * s, 14, t, 0.95)); kit.later(0.8, () => dustRing(x, z, 8 * s, 14 * s, 16 * s, 16 * s, 42 * s, 16, t, 0.9));
        for (let i = Math.round((st.low ? 4 : 10) * s); i > 0; i--) { const o = puff(x + rnd(-16, 16) * s, rnd(4, 16) * s, z + rnd(-16, 16) * s, rnd(-6, 6), rnd(7, 15) * s, rnd(-6, 6), 14 * s, rnd(32, 48) * s, rnd(9, 15), ...t, 0.85, rnd(0, 0.7), 1); if (o >= 0) { d[o + P.DRAG] = 0.45; d[o + P.BUOY] = 0.6; } }
        const b = emitter(E.Billow, x, 4, z, 0, 0, 0, 12 * s, 4); b.r = t[0]; b.g = t[1]; b.b = t[2]; jolt(x, e.pos[1], z, 0.75 * s, 260); front(x, 2, z, 150 * s, 90, 70, 0, 0.5); papers(26 * s, x, 16, z, 0, 14, 0, 26, 14 * s); if (c?.mat === 'glass') panes(24 * s, x, 14, z, 0, 10, 0, 28, 0.2, 1.4, 14 * s); break; }
      case 'visitor': if (e.type === 'ufo') { const [x, y, z] = e.pos; light(x, y, z, 160000, 1.4, 0.8, 0.6, 1.3); jolt(x, y, z, 0.7, 260, 0.4); kit.wave(x, y, z, 420, 0.8, 1); sparks(60, x, y, z, e.vel[0] * 0.002, 0, e.vel[2] * 0.002, 0.9, 70, 1.8, 0.12); } break;
      case 'quake': { // rolls out under the whole town and shakes ten years of dust out of it
        const [x, , z] = e.pos; front(x, 0, z, 1500, 1000, 700, 0, 1.2 * e.strength); front(x, 0, z, 800, 520, 300, 0, 0.8 * e.strength, 0, [0, 0, 0], 0.25); windows(x, z, 520, 90 * e.strength, 900); dustRing(x, z, 12, 26, 90, 6, 20, 6, STREET, 0.7);
        for (let i = 0; i < 9 * e.seconds; i++) kit.later((i / 9) * rnd(0.8, 1.2), () => { const s = layout.structures[(Math.random() * layout.structures.length) | 0], h = field.top(s.x, s.z); if (h < 6 || (s.x - camPos.x) ** 2 + (s.z - camPos.z) ** 2 > 420 * 420) return; const t = dustTint(s.id); for (let k = 0; k < 3; k++) puff(s.x + rnd(-0.6, 0.6) * s.nx * s.sx, h - rnd(0, 6), s.z + rnd(-0.6, 0.6) * s.nz * s.sz, 0, -rnd(1, 5), 0, 4, rnd(10, 17), rnd(3, 5), t[0], t[1], t[2], 0.45); }); break; }
      case 'biped': { const [x, y, z] = e.pos, a = -Math.sin(e.yaw), b = -Math.cos(e.yaw); leaves(26, x, y + 1.5, z, a * 6, 7, b * 6, 6, 2); splinters(6, x, y + 1, z, a * 5, 5, b * 5, 4, 0.5); break; }
      case 'slam': { const [x, y, z] = e.pos, k = Math.min(1.4, e.strength); sparks(110 * k, x, y + 0.6, z, e.vel[0] * 0.01, 0.35, e.vel[2] * 0.01, 0.7, 70, 1.5, 0.15); jolt(x, y, z, 0.4 * k, 130, 0.1 * k); dustRing(x, z, 3, 7 * k, 24, 4, 12, 3.5, STREET, 0.7); rubble(6 * k, x, y + 1, z, e.vel[0] * 0.2, 8, e.vel[2] * 0.2, 12, 0.2, 0.9, [PANEL, LUMP, LUMP, BEAM], [0.4, 0.39, 0.38]);
        if (k > 0.35) for (let i = 3; i > 0; i--) fireball(x + rnd(-3, 3), y + 2, z + rnd(-3, 3), e.vel[0] * 0.25 + rnd(-8, 8), rnd(4, 14), e.vel[2] * 0.25 + rnd(-8, 8), rnd(8, 15) * k, rnd(1.2, 2), 1.05); light(x, y + 3, z, 26000 * k, 0.8); break; }
      case 'vehicle': { if (!e.first && e.impulse < 0.4) break; const [x, y, z] = e.pos, k = Math.min(1, 0.4 + e.impulse * 0.3) * (S.room * 0.7 + 0.3); sparks(20 * k, x, y + 0.8, z, e.vel[0] * 0.03, 0.4, e.vel[2] * 0.03, 0.8, 34, 1);
        glitter(14 * k, x, y + 1.2, z, e.vel[0], 5, e.vel[2], 18, 1.8, 0.06); if (e.first) { rubble(2, x, y + 0.8, z, e.vel[0] * 0.4, 6, e.vel[2] * 0.4, 6, 0.2, 0.6, [PANEL], hexTint(layout.vehicles[e.id]?.color ?? 0x888888), 1); panes(4, x, y + 1.2, z, e.vel[0] * 0.4, 5, e.vel[2] * 0.4, 6, 0.06, 0.22, 1); if (e.crumple > 0.6 && Math.random() < 0.5) rubble(1 + (Math.random() * 2 | 0), x, y + 0.5, z, e.vel[0] * 0.8, 5, e.vel[2] * 0.8, 7, 0.42, 0.42, [WHEEL], [0.1, 0.1, 0.1], 1);
          puff(x, y + 0.8, z, e.vel[0] * 0.2, 1.5, e.vel[2] * 0.2, 1.6, 5, 1.8, 0.4, 0.37, 0.33, 0.4); } break; }
      case 'prop': { const p = layout.props[e.id], [x, y, z] = e.pos; if (!p) break;
        if (p.type === 'hydrant') emitter(E.Water, x, 0.4, z, 0, 21, 0, 1, 40); else if (p.type === 'tree' || p.type === 'palm' || p.type === 'planter') { leaves(16, x, y + 3.5, z, e.vel[0] * 0.3, 4, e.vel[2] * 0.3, 7, 2); splinters(5, x, y + 1, z, e.vel[0] * 0.4, 5, e.vel[2] * 0.4, 6, 0.5); }
        else if (p.type === 'bench') splinters(7, x, y + 0.6, z, e.vel[0] * 0.4, 5, e.vel[2] * 0.4, 6, 0.6); else if (p.type === 'mailbox' || p.type === 'trash') papers(12, x, y + 1, z, e.vel[0] * 0.3, 7, e.vel[2] * 0.3, 6, 1);
        else if (p.type === 'lamp' || p.type === 'signal' || p.type === 'billboardpost' || p.type === 'hotdog') { sparks(26, x, y + 2, z, e.vel[0] * 0.02, 0.4, e.vel[2] * 0.02, 0.8, 26, 1.2, 0.09); if (Math.random() < 0.4) glow(P.FLARE, x, y + 4, z, 5, 9, 0.1, 14, 16, 22); } else sparks(6, x, y + 1, z, 0, 0.5, 0, 0.8, 16, 0.7, 0.07); break; }
      case 'contact': touch(e.pos[0], e.pos[1], e.pos[2], e.strength, e.a ?? (e.mat === 'concrete' ? 'concrete' : 'steel'), e.b ?? 'asphalt', !!e.ram); break;
      case 'shards': { const [x, y, z] = e.pos; glitter(44, x, y + 0.7, z, 0, 22, 0, 13, 1.7, 0.075); panes(12, x, y + 0.8, z, 0, 5, 0, 8, 0.05, 0.2, 1); break; } // a car's worth of windows
      case 'spill': { const [x, y, z] = e.pos; spray(SPARK, 26, x, y + 1.4, z, 0, 0.6, 0, 0.7, 3, 13, 0.7, 1.5, 0.12, 0.05, GRAVITY, 0.4, 0.5, 0.4, 0.3, 0.3, 0.25, 0.2); break; }
      case 'ignite': emitter(E.Pool, e.pos[0], e.pos[1], e.pos[2], 0, 0, 0, e.radius, e.seconds + 2); break;
      case 'sonic': { // the street gets a slap: dust, leaves, whatever was lying about, and the last of the windows
        const [x, y, z] = e.pos, R = e.radius, g = field.top(x, z); front(x, y, z, R * 2.6, 340, 130, 0.3, Math.min(1.2, 0.6 + 0.2 * e.mach)); jolt(x, y, z, 0.16 * e.mach, 120); windows(x, z, R * 1.8, 7 + 4 * e.mach, 340); if (y > R) break;
        for (let i = st.dust > 8 ? 3 : 0; i > 0; i--) { st.dust--; const o = puff(x + rnd(-9, 9), g + 2, z + rnd(-9, 9), rnd(-14, 14), 1, rnd(-14, 14), 6, rnd(15, 22), rnd(2.4, 4), ...STREET, 0.32, rnd(0, 0.15)); if (o >= 0) { d[o + P.FLOORED] = 1; d[o + P.ASPECT] = 0.55; d[o + P.ROT] = rnd(-0.2, 0.2); } }
        leaves(12, x, g + 0.6, z, 0, 10, 0, 26, 9); papers(7, x, g + 0.6, z, 0, 11, 0, 26, 9); break; }
      case 'mach': vapour(e.n, f.sim); break;
      case 'meltdown': { const [x, , z] = e.pos; siren.x = x; siren.z = z; siren.y = Math.max(16, field.top(x, z)); siren.left = siren.of = e.in; for (let i = 0, n = st.low ? 4 : 8; i < n; i++) { const a = (i / n) * TAU + rnd(-0.2, 0.2), up = rnd(0.35, 1.3); emitter(E.Vent, x + Math.cos(a) * 11, rnd(3, siren.y), z + Math.sin(a) * 11, Math.cos(a) * 52 * Math.cos(up), 52 * Math.sin(up) + 4, Math.sin(a) * 52 * Math.cos(up), rnd(1.4, 2.2), e.in + rnd(-0.1, 0.3)).acc2 = -rnd(0, 0.3) * e.in; } break; }
      case 'silo': if (e.state === 'dented') { sparks(120, e.pos[0], e.pos[1], e.pos[2], 0, 0.4, 0, 0.9, 60, 1.6, 0.12); dustRing(e.pos[0], e.pos[2], 6, 6, 20, 3, 9, 3, STREET, 0.5); } break;
      case 'dock': if (e.state === 'contact') { const [x, y, z] = e.pos; for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, o = puff(x + Math.cos(a) * 1.6, y + Math.sin(a) * 1.6, z + 0.5, Math.cos(a) * 9, Math.sin(a) * 9, rnd(-1, 1), 0.4, 3.4, 1.1, ...STEAM, 0.4); if (o >= 0) { d[o + P.WIND] = d[o + P.TURB] = 0; d[o + P.DRAG] = 0.3; } } spray(SPARK, 24, x, y, z, 0, 0, 0.6, 0.8, 2, 14, 0.4, 1, 0.04, 0.05, 0, 0.2, 14, 16, 20, 8, 8, 10); } break;
      case 'splash': blasts.splash(e.pos[0], e.pos[2], Math.min(2, 0.25 + e.strength * 0.6)); break;
      case 'firework': { const m = emitter(E.Shell, e.pos[0], e.pos[1], e.pos[2], e.vel[0], e.vel[1], e.vel[2], 1, Math.max(0.1, e.fuse)); m.r = e.hue; break; }
    }
    breakCells();
  };
  /** Going supersonic low over the water: a disc of cloud snaps open around the ship and is left behind. */
  const vapour = (n: number, sim: SimView) => {
    const r = sim.rocket, v = r.speed + 1, D0 = tv.set(r.vel[0] / v, r.vel[1] / v, r.vel[2] / v), U = new THREE.Vector3(0, 1, 0).cross(D0).normalize(), V = new THREE.Vector3().crossVectors(D0, U), k = 0.86 + 0.02 * n, x = r.pos[0] + D0.x * 6, y = r.pos[1] + D0.y * 6, z = r.pos[2] + D0.z * 6, m = st.low ? 12 : 26;
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < m; i++) { const a = ((i + ring * 0.5) / m) * TAU, c = Math.cos(a), s = Math.sin(a), q = ring ? rnd(26, 38) : rnd(46, 62), X = U.x * c + V.x * s, Y = U.y * c + V.y * s, Z = U.z * c + V.z * s, b = ring ? -5 : 0, o = puff(x + X * 4 + D0.x * b, y + Y * 4 + D0.y * b, z + Z * 4 + D0.z * b, r.vel[0] * k + X * q, r.vel[1] * k + Y * q, r.vel[2] * k + Z * q, 2.4, rnd(8, 12), rnd(0.35, 0.7), ...STEAM, ring ? 0.2 : 0.3, 0, 1.2); if (o >= 0) { d[o + P.DRAG] = 0.5; d[o + P.WIND] = d[o + P.TURB] = 0; d[o + P.F0] = rnd(20, 34); d[o + P.FADEIN] = 0.1; d[o + P.FADEOUT] = 0.12; } }
    kit.wave(x, y, z, 300, 0.4, 0.8); st.shake = Math.min(1, st.shake + 0.5);
  };
  const siren = { x: 0, y: 0, z: 0, left: 0, of: 1 };

  // ── Industry at work ────────────────────────────────────────────────────────────────────────
  const vents = steamVents(layout).map((v) => ({ ...v, acc: Math.random() })); let working = false;
  /** One billow out of a tower or a chimney, `age` seconds after it left. Big, slow and few: they have to read from three kilometres away. */
  const billow = (v: (typeof vents)[number], age: number) => {
    const steam = v.kind === 'steam', R = v.radius, life = steam ? rnd(20, 27) : rnd(13, 18), k = steam ? 0.16 : 0.22, up = steam ? rnd(8, 10) : rnd(5, 7), c = steam ? rnd(0.72, 0.84) : rnd(0.13, 0.19); if (age > life * 0.95) return;
    let x = v.pos[0] + rnd(-0.3, 0.3) * R, y = v.pos[1] + (steam ? -R * 0.35 : 0), z = v.pos[2] + rnd(-0.3, 0.3) * R, vx = 0, vy = up, vz = 0; for (let t = 0; t < age; t += 0.5) { const h = Math.min(0.5, age - t), q = 1 - Math.exp(-k * h); vx += (P.windDir.x * 1.5 - vx) * q; vz += (P.windDir.z * 1.5 - vz) * q; vy += -vy * q + 0.5 * h; x += vx * h; y += vy * h; z += vz * h; }
    const o = S.add(P.PUFF, x, y, z, vx, vy, vz, steam ? R * 0.8 : R * 1.1 + 0.6, steam ? R * rnd(2.5, 3.3) : R * 3 + rnd(9, 13), life, 0.6); if (o < 0) return;
    d[o + P.AGE] = age; d[o + P.ROT] = rnd(-3, 3); d[o + P.SPIN] = rnd(-0.05, 0.05); d[o + P.DRAG] = k; d[o + P.WIND] = 1.5; d[o + P.TURB] = 0.35; d[o + P.BUOY] = 0.5; d[o + P.GROW] = 1.5; d[o + P.F0] = rnd(4, 19); d[o + P.ASPECT] = rnd(0.85, 1.15); d[o + P.FADEIN] = steam ? 0.07 : 0.03; d[o + P.FADEOUT] = 0.25; d[o + P.ERODE] = 0.8; d[o + P.ALPHA] = steam ? 0.8 : 0.6; S.tint(o, c, c * (steam ? 1.01 : 0.94), c * (steam ? 1.03 : 0.88));
  };
  const industry = (sim: SimView, dt: number) => {
    const rate = (v: { kind: string }) => (v.kind === 'steam' ? 0.62 : 0.85) * (st.low ? 0.6 : 1);
    for (const v of vents) {
      if (!sim.cellAlive[v.cell] || sim.cellCluster[v.cell]) continue; if (!working) { for (let a = Math.random(); a < 27; a += 1 / rate(v)) billow(v, a); continue; } // it did not start when you arrived
      if ((v.acc += dt * rate(v) * Math.min(1, S.room * 2)) > 1) { v.acc--; billow(v, 0); }
    }
    working = true;
  };

  // ── Continuous sources ──────────────────────────────────────────────────────────────────────
  const flame = (x: number, y: number, z: number, size: number, heat = 1) => { const o = S.add(P.FLAME, x, y, z, 0, 0, 0, size * 0.93, size * 1.05, rnd(2.4, 3.4), 1.2); if (o >= 0) { d[o + P.F0] = rnd(0, 64); d[o + P.F1] = d[o + P.F0] + 26 * d[o + P.LIFE] * rnd(0.8, 1.1); d[o + P.HEAT] = heat * rnd(0.95, 1.12); d[o + P.FADEIN] = 0.22; d[o + P.FADEOUT] = 0.7; S.tint(o, 0.06, 0.054, 0.05); d[o + P.SOFT] = 0.12; d[o + P.ASPECT] = rnd(0.95, 1.25); } return o; };
  const soot = (x: number, y: number, z: number, s: number, grow: number, vy = 8) => { const k = rnd(0.032, 0.05), o = puff(x, y, z, rnd(-1, 1), vy * rnd(0.85, 1.2), rnd(-1, 1), s * 0.75, s * grow + 4, rnd(11, 17), k * 1.08, k, k * 0.94, 0.82, 0, 0.7); if (o >= 0) { d[o + P.DRAG] = 0.16; d[o + P.BUOY] = 0.5; d[o + P.WIND] = 1.5; d[o + P.TURB] = 0.9; d[o + P.FADEIN] = 0.07; d[o + P.GROW] = 1.4; } return o; };
  const flicker = (e: { seed: number }, amt = 1) => 1 + amt * (0.18 * Math.sin(st.time * 9 + e.seed) + 0.13 * Math.sin(st.time * 23.7 + e.seed * 3));
  const runEmitters = (dt: number) => {
    const { q, low } = st; fires = 0; for (const e of emitters) if (e.kind === E.Fire) fires++; const share = Math.min(1, 7 / (fires + 1)) * (0.35 + 0.65 * S.room);
    for (const e of emitters) {
      if (e.kind === E.Off) continue; e.age += dt; if (e.age > e.life) { if (e.kind === E.Shell) blasts.starBurst(e.x, e.y, e.z, e.r, e.size); else if (e.kind === E.Pool) burn(e.x, e.y, e.z, 3); e.kind = E.Off; continue; }
      switch (e.kind) {
        case E.Fire: {
          const s = e.size, grow = Math.min(1, e.age / 1.5); if (((e.seed += dt * 2) | 0) & 1) { const top = Math.max(field.top(e.x, e.z), field.top(e.x + 4, e.z), field.top(e.x - 4, e.z), field.top(e.x, e.z + 4), field.top(e.x, e.z - 4)); if (e.y > top + 5) e.y = Math.max(top, e.y - 30 * dt); }
          e.flick = grow * 0.75 * flicker(e);
          if ((e.acc += dt * (low ? 0.7 : 1.25) * grow) > 0.5) { e.acc -= 1; flame(e.x + rnd(-0.7, 0.7) * s, e.y, e.z + rnd(-0.7, 0.7) * s, s * 1.42 * rnd(0.7, 1.25)); }
          if ((e.acc2 += dt * (1.1 + s * 0.07) * share * grow) > 1) { e.acc2 -= 1; soot(e.x + rnd(-0.4, 0.4) * s, e.y + s * 1.7, e.z + rnd(-0.4, 0.4) * s, s, rnd(2, 3)); if (Math.random() < 0.7) K.add(EMBER, e.x, e.y + s * 0.6, e.z, rnd(-3, 3), rnd(5, 10), rnd(-3, 3), rnd(2, 6), 0.1, 0.05, -2.5, 0.6, 15, 5, 1, 7, 1.3, 0.1); } break; }
        case E.Pool: { // spreads from the first spark to the rim, burns, then starves from the rim inwards
          const left = e.life - e.age, r = e.size * Math.min(1, 0.25 + e.age / 0.9) * Math.min(1, 0.3 + left / 2.2), full = Math.min(1, left / 2); e.flick = full * 1.25 * flicker(e);
          for (e.acc += dt * (low ? 3 : 7.5) * (0.4 + e.size * 0.05) * full; e.acc > 1; e.acc--) { const a = rnd(0, TAU), u = Math.sqrt(Math.random()) * r * 0.85, s = rnd(0.5, 0.85) * (3.4 + e.size * 0.5) * (1.25 - 0.5 * u / e.size), o = flame(e.x + Math.cos(a) * u, e.y, e.z + Math.sin(a) * u, s, 1.05); if (o >= 0) { d[o + P.LIFE] = rnd(1.3, 2.1); d[o + P.F1] = d[o + P.F0] + 30 * d[o + P.LIFE]; d[o + P.FADEIN] = 0.14; } }
          for (e.acc2 += dt * (0.8 + e.size * 0.09) * full * S.room; e.acc2 > 1; e.acc2--) { const a = rnd(0, TAU), u = Math.random() * r * 0.6, b = fireball(e.x + Math.cos(a) * u, e.y + 2, e.z + Math.sin(a) * u, Math.cos(a) * 5, rnd(3, 6), Math.sin(a) * 5, e.size * rnd(0.45, 0.65), rnd(1.6, 2.4), 1.15, 0, 0.9); if (b >= 0) { d[b + P.F0] = 5; d[b + P.FADEIN] = 0.1; d[b + P.FADEOUT] = 0.35; } soot(e.x + Math.cos(a) * u, e.y + 6 + e.size * 0.5, e.z + Math.sin(a) * u, e.size * 0.42, rnd(1.6, 2.4), 11); if (Math.random() < 0.8) K.add(EMBER, e.x + Math.cos(a) * u, e.y + 1, e.z + Math.sin(a) * u, rnd(-3, 3), rnd(6, 13), rnd(-3, 3), rnd(2, 7), 0.09, 0.05, -2.2, 0.6, 16, 5, 1, 7, 1.3, 0.1); } break; }
        case E.Trailer: {
          e.vy -= GRAVITY * dt; const k = 1 - 0.35 * dt; e.vx *= k; e.vz *= k; e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt; if (e.y < 0.5) { if (st.ground) { e.y = 0.5; if (e.age > 0.3) { e.kind = E.Off; if (Math.random() < 0.3) burn(e.x, 0, e.z, 2.2); sparks(14, e.x, 0.6, e.z, 0, 0.6, 0, 0.8, 20, 0.9, 0.08); break; } e.vy = Math.abs(e.vy); } }
          const sp = Math.sqrt(e.vx * e.vx + e.vy * e.vy + e.vz * e.vz), fade = 1 - e.age / e.life; let n = 0; e.acc += (sp * dt) / (e.size * (low ? 0.65 : 0.5));
          while (e.acc > 1 && n++ < 4) { e.acc -= 1; const b = (e.acc * e.size) / (sp + 1), o = fireball(e.x - e.vx * b, e.y - e.vy * b, e.z - e.vz * b, e.vx * 0.12, e.vy * 0.12 + 1, e.vz * 0.12, e.size * rnd(0.9, 1.6) * (0.5 + 0.5 * fade), rnd(0.8, 2), 1.05 * (0.5 + fade * 0.5), 0, 0.6); if (o >= 0) { d[o + P.F0] = 12; d[o + P.FADEIN] = 0.05; d[o + P.S0] = e.size * 0.5; d[o + P.ROT] = rnd(-3, 3); d[o + P.BUOY] = 1.5; d[o + P.FADEOUT] = 0.3; } } break; }
        case E.Shell: {
          e.vy -= GRAVITY * dt; e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt; for (e.acc += dt * 130 * Math.min(1, q + 0.2); e.acc > 1; e.acc--) { const b = Math.random() * dt; K.add(SPARK, e.x - e.vx * b, e.y - e.vy * b, e.z - e.vz * b, e.vx * 0.25 + rnd(-3, 3), e.vy * 0.25 + rnd(-3, 3), e.vz * 0.25 + rnd(-3, 3), rnd(0.3, 0.9), 0.17, 0.08, 7, 1.5, 24, 13, 4, 14, 4, 0.7); }
          for (e.acc2 += dt * 24 * Math.min(1, q + 0.2); e.acc2 > 1; e.acc2--) { const b = Math.random() * dt; puff(e.x - e.vx * b, e.y - e.vy * b, e.z - e.vz * b, rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), 1.2, rnd(3, 5.5), rnd(1.6, 2.8), 0.3, 0.3, 0.32, 0.22, 0, 0.3); } break; }
        case E.Jet: { const fade = 1 - e.age / e.life; for (e.acc += dt * 26 * (0.4 + 0.6 * Math.min(1, q)); e.acc > 1; e.acc--) { const o = fireball(e.x, e.y, e.z, e.vx * rnd(0.8, 1.2) + rnd(-3, 3), e.vy * rnd(0.8, 1.2) + rnd(-3, 3), e.vz * rnd(0.8, 1.2) + rnd(-3, 3), e.size * rnd(1, 1.7), rnd(0.6, 1), 1.15 * (0.6 + 0.4 * fade), 0, 0.8); if (o >= 0) { d[o + P.S0] = e.size * 0.35; d[o + P.DRAG] = 1.2; d[o + P.F0] = 3; d[o + P.F1] = 42; d[o + P.FADEOUT] = 0.4; } } break; }
        case E.Vent: { if (e.age < -e.acc2) break; const full = Math.min(1, (e.age + e.acc2) * 2); for (e.acc += dt * (low ? 13 : 24) * full; e.acc > 1; e.acc--) { const b = Math.random() * dt, k = rnd(0.9, 1.15), o = puff(e.x + e.vx * b, e.y + e.vy * b, e.z + e.vz * b, e.vx * k + rnd(-3, 3), e.vy * k + rnd(-2, 2), e.vz * k + rnd(-3, 3), e.size * 0.5, e.size * rnd(3.4, 5), rnd(1.1, 2), ...STEAM, 0.62, 0, 0.9); if (o >= 0) { d[o + P.DRAG] = 1.5; d[o + P.BUOY] = 3; d[o + P.F0] = rnd(10, 24); d[o + P.FADEIN] = 0.05; d[o + P.FADEOUT] = 0.25; } } break; }
        case E.Core: { e.flick = Math.min(1, e.age * 3) * (0.85 + 0.15 * Math.sin(st.time * 2.1)) * flicker(e, 0.3) * (0.35 + 0.65 * Math.exp(-e.age / 14)); if ((e.acc += dt * 1.5 * S.room) > 1) { e.acc--; const o = puff(e.x + rnd(-14, 14), 3, e.z + rnd(-14, 14), rnd(-2, 2), rnd(8, 13), rnd(-2, 2), 9, rnd(24, 36), rnd(8, 13), 0.5, 0.52, 0.52, 0.7, 0, 0.8); if (o >= 0) { d[o + P.BUOY] = 1; d[o + P.DRAG] = 0.3; } } break; }
        case E.Stem: { const fade = 1 - e.age / e.life; for (e.acc += dt * (low ? 5 : 10) * (0.5 + 0.5 * fade) * (0.3 + 0.7 * S.room); e.acc > 1; e.acc--) { const a = rnd(0, TAU), r = Math.sqrt(Math.random()) * e.size, hot = Math.random() < 0.9 * fade - 0.4, k = rnd(0.85, 1.15) * e.r, o = hot ? fireball(e.x + Math.cos(a) * r, e.y + rnd(0, 10), e.z + Math.sin(a) * r, 0, rnd(20, 50), 0, e.size * rnd(1, 1.4), rnd(3, 5), 1.15 * (0.5 + 0.5 * fade), 0, 1) : puff(e.x + Math.cos(a) * r, e.y + rnd(0, 12), e.z + Math.sin(a) * r, 0, rnd(16, 44), 0, e.size * 0.6, e.size * rnd(1.3, 1.9), rnd(12, 19), 0.22 * k, 0.185 * k, 0.16 * k, 0.94, 0, 1); if (o >= 0) { d[o + P.VTX] = e.ref; d[o + P.BUOY] = 1; d[o + P.DRAG] = 0.5; } } break; }
        case E.Water: { const fade = Math.min(1, (e.life - e.age) / 3); for (e.acc += dt * 70 * Math.min(1, q); e.acc > 1; e.acc--) K.add(SPARK, e.x, e.y, e.z, rnd(-1.6, 1.6), e.vy * rnd(0.75, 1.05) * fade, rnd(-1.6, 1.6), rnd(1.6, 2.7), 0.16, 0.05, GRAVITY, 0.25, 0.75, 0.8, 0.95, 0.5, 0.55, 0.68); if ((e.acc2 += dt * 2.2) > 1) { e.acc2 = 0; puff(e.x, e.y + 10 * fade, e.z, rnd(-1, 1), 1, rnd(-1, 1), 1.5, 5.5, 2.4, 0.55, 0.6, 0.66, 0.22, 0, 0.3); } break; }
        case E.Billow: for (e.acc += dt * 11 * (1 - e.age / e.life) * S.room; e.acc > 1; e.acc--) { const a = rnd(0, TAU), v = rnd(6, 24), o = puff(e.x + Math.cos(a) * e.size, rnd(2, 8), e.z + Math.sin(a) * e.size, Math.cos(a) * v, rnd(3, 9), Math.sin(a) * v, e.size * 0.7, e.size * rnd(1.8, 2.8), rnd(8, 13), e.r, e.g, e.b, 0.8); if (o >= 0) { d[o + P.DRAG] = 0.6; d[o + P.FLOORED] = 1; } } break;
      }
    }
    // Once something burns, the air never quite clears again: embers and ash come down past the lens for the rest of the run.
    if (fires && st.ground) for (driftAcc += dt * 16 * q * Math.min(1, fires / 3); driftAcc > 1; driftAcc--) {
      let e = emitters[(Math.random() * emitters.length) | 0]; for (let i = 0; i < 6 && e.kind !== E.Fire; i++) e = emitters[(Math.random() * emitters.length) | 0]; if (e.kind !== E.Fire) continue; const near = Math.random() < 0.5, x = near ? camPos.x + rnd(-45, 45) : e.x + rnd(-8, 8), y = near ? Math.max(2, camPos.y + rnd(-14, 26)) : e.y + e.size, z = near ? camPos.z + rnd(-45, 45) : e.z + rnd(-8, 8);
      K.add(EMBER, x, y, z, rnd(-3, 3), near ? rnd(-2, 2) : rnd(6, 14), rnd(-3, 3), rnd(5, 11), rnd(0.03, 0.09), 0.05, near ? rnd(-0.4, 0.8) : rnd(-1.6, -0.4), 0.6, 13, 4, 0.8, 6, 1.1, 0.1); if (near && Math.random() < 0.3 && st.scraps > 60) { st.scraps--; F.add(LEAF, x, y + 8, z, 0, 0, 0, rnd(0.05, 0.12), 2, 0.05, 0.05, 0.05); }
    }
  };
  /** Dust pouring off falling building sections, burning wrecks, satellites on their way down, and the rocket itself. */
  const followSim = (f: FrameCtx, dt: number) => {
    const sim = f.sim, { low } = st; let live = 0; for (const c of sim.clusters) if (!c.done && c.cells.length) live++;
    if (live) for (const c of sim.clusters) {
      if (c.done || !c.cells.length) continue; const sp = Math.abs(c.vel[1]) + Math.abs(c.vel[0]) + Math.abs(c.vel[2]); if (sp < 0.6) continue;
      const rate = (Math.min(1.5, 0.35 + c.cells.length / 120) * (low ? 13 : 34) * (0.25 + 0.75 * S.room)) / Math.sqrt(live); let n = dt * rate; n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); if (!n) continue;
      const s = layout.structures[c.struct], t = clusterSize.get(c.id)?.tint ?? STREET; tq.set(c.quat[0], c.quat[1], c.quat[2], c.quat[3]);
      while (n-- > 0) { cellCenter(s, c.cells[(Math.random() * Math.min(c.cells.length, Math.random() < 0.6 ? s.nx * s.nz : 1e9)) | 0] - s.cell0, c3); tv.set(c3[0] - c.origin[0] + rnd(-4, 4), c3[1] - c.origin[1] - 3, c3[2] - c.origin[2] + rnd(-4, 4)).applyQuaternion(tq); const x = tv.x + c.pos[0], y = tv.y + c.pos[1], z = tv.z + c.pos[2]; puff(x, y, z, c.vel[0] * 0.35 + rnd(-6, 6), c.vel[1] * 0.35 + rnd(-1, 3), c.vel[2] * 0.35 + rnd(-6, 6), 5, rnd(12, 20), rnd(3, 6), t[0], t[1], t[2], 0.82);
        if (Math.random() < 0.3) { if (s.mat === 'glass') panes(3, x, y, z, c.vel[0] * 0.6, c.vel[1] * 0.6, c.vel[2] * 0.6, 6, 0.2, 1.6); else if (OFFICE.has(s.style)) papers(2, x, y, z, c.vel[0] * 0.3, 2, c.vel[2] * 0.3, 6); rubble(1, x, y, z, c.vel[0] * 0.6, c.vel[1] * 0.6, c.vel[2] * 0.6, 5, 0.3, 1.2, RUBBLE[s.mat], t); } }
    }
    let hot = 0; for (const b of sim.bodies) { if (b.burning && !b.hidden) hot++; if (b.kind === 'ring' && !b.hidden && !b.asleep) roll(b.pos, b.vel, b.hx, dt); }
    if (hot) { const cap = low ? 10 : 26, thin = Math.min(1, cap / hot) * (0.3 + 0.7 * S.room);
      for (const b of sim.bodies) { if (!b.burning || b.hidden) continue; const big = b.kind === 'rocket' ? 2.4 : b.kind === 'ring' ? 4 : Math.min(2, 0.7 + b.hz * 0.17), x = b.pos[0], y = b.pos[1], z = b.pos[2];
        if (Math.random() < dt * 7 * thin) { const o = fireball(x + rnd(-1, 1) * b.hx, y + b.hy * 0.4, z + rnd(-1, 1) * Math.min(b.hz, b.hx * 2), b.vel[0] * 0.3 + rnd(-1, 1), b.vel[1] * 0.3 + rnd(3, 6), b.vel[2] * 0.3 + rnd(-1, 1), rnd(2.4, 3.8) * big, rnd(0.8, 1.3), 1.05, 0, 0.7); if (o >= 0) { d[o + P.F0] = 7; d[o + P.F1] = 46; d[o + P.FADEOUT] = 0.35; d[o + P.FADEIN] = 0.12; } }
        if (Math.random() < dt * 1.7 * thin) { const k = rnd(0.03, 0.05), o = puff(x, y + 2.5 * big, z, b.vel[0] * 0.15, rnd(5, 7), b.vel[2] * 0.15, 2 * big, rnd(6, 9) * big, rnd(5, 9), k, k, k, 0.72, 0, 0.5); if (o >= 0) { d[o + P.DRAG] = 0.2; d[o + P.WIND] = 1.4; } } } }
    // Satellites on their way down: a hot head and a trail that thins with distance.
    if (sim.orbital) for (let i = 0; i < sim.orbital.length && i < trailAcc.length; i++) {
      const p = sim.orbital[i]; if (p.landed || p.pos[1] > 2600) continue; const [vx, vy, vz] = p.vel, sp = Math.sqrt(vx * vx + vy * vy + vz * vz) + 1, dist = Math.sqrt((p.pos[0] - camPos.x) ** 2 + (p.pos[1] - camPos.y) ** 2 + (p.pos[2] - camPos.z) ** 2), w = Math.max(p.r, dist * 0.006), gap = w * (low ? 3.4 : 1.9);
      let n = 0; trailAcc[i] += (sp * dt) / gap; while (trailAcc[i] > 1 && n++ < 5) { trailAcc[i]--; const b = (trailAcc[i] * gap) / sp, x = p.pos[0] - vx * b, y = p.pos[1] - vy * b, z = p.pos[2] - vz * b, o = fireball(x, y, z, vx * 0.1, vy * 0.1, vz * 0.1, w * rnd(1.5, 2.1), rnd(0.9, 1.5), 1.3, 0, 0.8); if (o >= 0) { d[o + P.S0] = w * 1.1; d[o + P.F0] = 7; d[o + P.ROT] = rnd(-3, 3); d[o + P.BUOY] = 0; }
        const k = rnd(0.07, 0.1), m = puff(x, y, z, vx * 0.04, vy * 0.04, vz * 0.04, w, w * rnd(2.6, 3.8), rnd(3, 5), k * 1.1, k, k * 0.95, 0.75, 0.35, 0.6); if (m >= 0) d[m + P.TURB] = 1; if (dist < 900) sparks(5, x, y, z, vx / sp, vy / sp, vz / sp, 0.4, 90, 1, 0.16); }
    }
    const r = sim.rocket;
    if (r.wrecked && r.live && st.ground) { // the comet you are steering
      const sp = Math.sqrt(r.vel[0] ** 2 + r.vel[1] ** 2 + r.vel[2] ** 2); wreckAcc += dt * Math.min(low ? 16 : 40, (low ? 7 : 12) + sp * 0.35);
      for (let n = 0; wreckAcc > 1 && n < 4; n++) { wreckAcc -= 1; const a = Math.random(), x = r.prev[0] + (r.pos[0] - r.prev[0]) * a + rnd(-3, 3), y = r.prev[1] + (r.pos[1] - r.prev[1]) * a + rnd(-1, 2.5), z = r.prev[2] + (r.pos[2] - r.prev[2]) * a + rnd(-3, 3);
        const o = fireball(x, y, z, r.vel[0] * 0.3 + rnd(-4, 4), r.vel[1] * 0.3 + rnd(2, 7), r.vel[2] * 0.3 + rnd(-4, 4), rnd(6, 11), rnd(1, 1.7), 1.08, 0, 1); if (o >= 0) { d[o + P.F0] = 4; d[o + P.FADEOUT] = 0.4; }
        if (Math.random() < 0.45) { const k = rnd(0.032, 0.05); const m = puff(x, y + 2, z, r.vel[0] * 0.18, rnd(3, 7), r.vel[2] * 0.18, 5, rnd(14, 22), rnd(4, 7), k, k, k, 0.75, 0.25, 0.7); if (m >= 0) d[m + P.BUOY] = 1.5; } if (sp > 12 && r.pos[1] < 8) sparks(8, x, Math.max(0.3, y - 1.5), z, r.vel[0] * 0.02, 0.2, r.vel[2] * 0.02, 0.5, 30 + sp * 0.5, 0.9, 0.1); }
      heat.x = r.pos[0]; heat.y = r.pos[1] + 4; heat.z = r.pos[2]; heat.flick = 0.8 + 0.25 * Math.sin(st.time * 13) + 0.15 * Math.sin(st.time * 31); heat.size = 9;
    } else heat.size = 0;
  };
  /** The ring ship bowling through town: sparks and dust where the rim meets the road. */
  const roll = (p: readonly number[], v: readonly number[], R: number, dt: number) => {
    const sp = Math.sqrt(v[0] ** 2 + v[2] ** 2), g = field.top(p[0], p[2]); if (sp < 5 || p[1] - R > g + 6) return; const y = Math.max(0.3, p[1] - R), n = dt * Math.min(40, sp * 0.8);
    if (Math.random() < n * 0.4) { const o = puff(p[0] + rnd(-3, 3), y + 1.5, p[2] + rnd(-3, 3), v[0] * 0.25 + rnd(-6, 6), rnd(2, 8), v[2] * 0.25 + rnd(-6, 6), 4, rnd(11, 18), rnd(3, 5), ...STREET, 0.8, 0, 0.9); if (o >= 0) d[o + P.FLOORED] = 1; } if (Math.random() < n) { sparks(26, p[0], y + 0.4, p[2], -v[0] / sp, 0.5, -v[2] / sp, 0.55, 30 + sp, 1.2, 0.12); if (Math.random() < 0.4) rubble(2, p[0], y + 0.6, p[2], -v[0] * 0.3, 10, -v[2] * 0.3, 9, 0.2, 0.8, [LUMP, LUMP, SLAB], [0.3, 0.29, 0.28]); }
  };
  const bin = layout.structures.find((s) => s.style === 'silo');
  const heat = { x: 0, y: 0, z: 0, size: 0, flick: 0 };
  /** Lamps, heads and embers of this very frame. */
  const spots = (f: FrameCtx, dt: number) => {
    if (siren.left > 0) { // rotating beacons, a dome that lights up from inside, and rather too little time
      siren.left -= dt; const u = 1 - siren.left / siren.of, t = st.time * (7 + 5 * u);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.6, on = Math.max(0, Math.sin(t + i * 1.9)) ** 3, x = siren.x + Math.cos(a) * 15, z = siren.z + Math.sin(a) * 15, y = 9 + (i & 1) * 8; if (on > 0.02) { S.spot(P.GLOW, x, y, z, 14, 9 * on, 0.7 * on, 0.25 * on); S.spot(P.FLARE, x, y, z, 7, 12 * on, 1.2 * on, 0.5 * on, 0.3); } }
      const k = u * u * (0.7 + 0.3 * Math.sin(t * 2.3)); S.spot(P.GLOW, siren.x, siren.y * 0.6, siren.z, 34 + 30 * u, 0.5 * k, 4.5 * k, 3.8 * k); siren.left = Math.max(siren.left, 0);
    }
    if (f.sim.orbital) for (const p of f.sim.orbital) { if (p.landed || p.pos[1] > 3200) continue; const a = f.alpha, x = p.prev[0] + (p.pos[0] - p.prev[0]) * a, y = p.prev[1] + (p.pos[1] - p.prev[1]) * a, z = p.prev[2] + (p.pos[2] - p.prev[2]) * a, dist = Math.sqrt((x - camPos.x) ** 2 + (y - camPos.y) ** 2 + (z - camPos.z) ** 2), w = Math.max(p.r, dist * 0.007); S.spot(P.GLOW, x, y, z, w * 6, 5, 3.4, 2.1); S.spot(P.FLARE, x, y, z, w * 3.4, 22, 19, 15, (p.id * 0.37) % 1); }
    for (const e of emitters) if (e.kind === E.Core && e.flick > 0.02) { const k = e.flick; S.spot(P.GLOW, e.x, e.y + 6, e.z, e.size * 2.6, 0.4 * k, 3.6 * k, 3 * k); }
  };

  /** Three real lights for the scene plus four for the smoke, given to whatever matters most from here. */
  const slots = lights.map(() => ({ key: null as object | null, i: 0 })), cand: { key: object; x: number; y: number; z: number; r: number; g: number; b: number; i: number; w: number }[] = Array.from({ length: 6 }, () => ({ key: slots, x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, i: 0, w: 0 }));
  const offer = (key: object, x: number, y: number, z: number, r: number, g: number, b: number, i: number) => { const w = i / (4000 + (x - camPos.x) ** 2 + (y - camPos.y) ** 2 + (z - camPos.z) ** 2); let k = -1, lo = w; for (let j = 0; j < cand.length; j++) if (cand[j].w < lo) { lo = cand[j].w; k = j; } if (k >= 0) { const c = cand[k]; c.key = key; c.x = x; c.y = y; c.z = z; c.r = r; c.g = g; c.b = b; c.i = i; c.w = w; } };
  const runLights = (dt: number, realDt: number) => {
    for (const c of cand) { c.w = 0; c.i = 0; c.key = slots; }
    blast.intensity = 0;
    for (const f of flashes) { if (f.life <= 0) continue; f.age += dt + Math.max(0, realDt - dt) * 0.12; if (f.age >= f.life) { f.life = 0; f.now = 0; continue; } const u = f.age / f.life; f.now = f.power * Math.pow(1 - u, f.pow) * (u > 0.12 ? 0.88 + 0.12 * Math.sin(st.time * 37 + f.x) : 1); offer(f, f.x, f.y, f.z, f.r, f.g, f.b, f.now); if (f.now > blast.intensity) { blast.intensity = f.now; blast.pos.set(f.x, f.y, f.z); blast.color.setRGB(f.r, f.g, f.b); } }
    for (const e of emitters) if (e.flick > 0.02) { if (e.kind === E.Fire || e.kind === E.Pool) offer(e, e.x, e.y + (e.kind === E.Pool ? 5 : e.size * 0.9), e.z, 1, 0.42, 0.12, e.size * e.size * 90 * e.flick); else if (e.kind === E.Core) offer(e, e.x, e.y + 12, e.z, e.r, e.g, e.b, e.size * e.size * 100 * e.flick); }
    if (siren.left > 0) { const k = Math.max(0, Math.sin(st.time * 9)) ** 3; offer(siren, siren.x, siren.y + 9, siren.z, 1, 0.09, 0.03, 26000 * k); }
    if (heat.size) offer(heat, heat.x, heat.y, heat.z, 1, 0.46, 0.14, heat.size * heat.size * 130 * heat.flick);
    cand.sort(byWeight);
    for (let i = 0; i < 4; i++) { const c = cand[i]; S.lights.pos[i].set(c.x, c.y, c.z); const k = c.w > 0 ? c.i * 0.11 : 0; S.lights.col[i].set(c.r * k, c.g * k, c.b * k); }
    // Keep a source on its lamp while it stays in the top three; fresh sources fade in unless they are flashes.
    for (let s = 0; s < 3; s++) { const sl = slots[s]; let c = null; for (let i = 0; i < 3; i++) if (cand[i].w > 0 && cand[i].key === sl.key) c = cand[i]; if (!c) sl.key = null; }
    for (let i = 0; i < 3; i++) {
      const c = cand[i], quick = 'pow' in c.key; if (c.w <= 0) continue;
      let s = 0; while (s < 3 && slots[s].key !== c.key) s++;
      if (s === 3) { s = 0; while (s < 3 && slots[s].key) s++; if (s === 3) continue; slots[s].key = c.key; slots[s].i = quick ? c.i : 0; }
      const L = lights[s], sl = slots[s]; sl.i += (c.i - sl.i) * (quick ? 1 : Math.min(1, dt * 6)); L.position.set(c.x, c.y, c.z); L.color.setRGB(c.r, c.g, c.b); L.intensity = sl.i;
    }
    for (let s = 0; s < 3; s++) if (!slots[s].key) lights[s].intensity = 0;
  };
  const byWeight = (a: { w: number }, b: { w: number }) => b.w - a.w;
  const isCity = (sim: SimView) => (sim.world ? sim.world === 'city' : sim.phase !== 'orbit' && sim.phase !== 'entry');
  const simulate = (dt: number) => {
    const T0 = st.low ? 14 : 34; st.dust = Math.min(T0, st.dust + dt * 70 * st.q); st.rubble = Math.min(190, st.rubble + dt * 420); st.scraps = Math.min(T.scraps * 0.16, st.scraps + dt * T.scraps * 0.3); st.thuds = Math.min(10, st.thuds + dt * 40);
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].at <= st.time) { const k = queue[i]; queue.splice(i, 1); k.fn(); }
    for (const w of waves) if (w.strength > 0) { w.age += dt; const u = w.age / w.life; if (u >= 1) w.strength = 0; else { w.radius = 2 + w.speed * w.age; w.width = 3 + w.radius * 0.055; const far = Math.sqrt((w.x - camPos.x) ** 2 + (w.y - camPos.y) ** 2 + (w.z - camPos.z) ** 2); w.strength = w.peak * (1 - u) * (1 - u) * Math.min(1, Math.max(0, 1.25 - w.radius / (far * 0.8 + 1))); } }
  };

  const api: Fx = {
    object, lights, blast, distortions: waves, shake: 0, flash: 0, stats: { sprites: 0, layers: 0, debris: 0, fires: 0 },
    async preload(onProgress) {
      const small = st.low || isMobile(); let done = 0; const loader = new THREE.TextureLoader();
      const tex = await Promise.all(ATLAS_FILES.map(async (name) => {
        const t = await loader.loadAsync(`${import.meta.env.BASE_URL}assets/fx/${name}${small ? '-s' : ''}.webp`); onProgress?.(++done / ATLAS_FILES.length);
        t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = name === 'm'; t.minFilter = name === 'm' ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; if (name === 'o' || name === 'e') t.format = THREE.RedFormat; t.needsUpdate = true; return t;
      }));
      const noise = makeNoise(renderer); W.setNoise(noise); D.setNoise(noise); S.setTextures(withAlpha(renderer, tex[0], tex[3], 1), withAlpha(renderer, tex[1], tex[4], 2), tex[2], noise); renderer.initTexture(tex[2]);
    },
    onEvents,
    update(f) {
      const dt = Math.min(f.dt, 0.1); st.time += dt; camPos.copy(f.camera.position); object.visible = f.sim.world !== 'moon'; if (!object.visible) return; st.ground = isCity(f.sim);
      if (st.ground) field.refresh(f.sim, dt); simulate(dt);
      if (st.ground && (dt > 0 || !working)) industry(f.sim, dt);
      if (dt > 0) { runEmitters(dt); followSim(f, dt); D.update(dt, st.ground); S.simulate(dt, f.realDt, st.time, st.ground); }
      D.show(f.camera, st.low ? 13 : quality.tier === 'medium' ? 24 : 36);
      K.update(dt, st.ground); F.update(dt); W.update(dt); runLights(dt, f.realDt); spots(f, dt); if (bin && f.sim.doom && st.ground) { P.SUBJECT.x = bin.x; P.SUBJECT.y = bin.y + 26; P.SUBJECT.z = bin.z; P.SUBJECT.gain = 0.95; } /* the last thing this town ever sees: src/render/doom opens there */ S.build(f.camera); K.split(S.front);
      api.shake = st.shake; api.flash = st.flash; st.shake = 0; st.flash *= Math.exp(-f.realDt * 9); if (st.flash < 0.01) st.flash = 0;
      api.stats.sprites = S.n; api.stats.layers = S.layers; api.stats.debris = D.flying; api.stats.fires = fires;
    },
    prime(camera) {
      api.reset(); const p = new THREE.Vector3(0, 0, -30).applyMatrix4(camera.matrixWorld);
      for (let s = 0; s < 8; s++) { const o = S.add(s, p.x, p.y, p.z, 0, 0, 0, 3, 3, 5); d[o + P.OPAC] = 1; }
      sparks(8, p.x, p.y, p.z, 0, 1, 0, 1, 5, 9); for (let k = 0; k < 8; k++) D.add(k, p.x, p.y, p.z, 0, 0, 0, 0.5, 1, 1, 1); for (const k of [GLASS, PAPER, LEAF, SPLINTER]) F.add(k, p.x, p.y, p.z, 0, 0, 0, 0.5, 9); W.add({ x: p.x, y: p.y, z: p.z, radius: 5, reach: 400, speed: 0, slow: 0, haze: 1, dust: 1, glow: 1, r: 1, g: 1, b: 1 });
      for (let i = 0; i < 16; i++) { field.reset(); S.simulate(1e-4, 1e-4, 0, true); S.build(camera); } // let the JIT see the hot loops now, not at impact
      K.update(0.01, true); F.update(0.01); W.update(0.01); D.update(0.01, false); D.show(camera, 1e4);
    },
    reset() {
      working = false; S.clear(); K.clear(); D.clear(); F.clear(); W.clear(); field.reset(); blasts.reset(); queue.length = 0; cellBatch.length = 0; clusterSize.clear(); trailAcc.fill(0); siren.left = 0; for (const e of emitters) e.kind = E.Off; for (const c of flashes) { c.life = 0; c.now = 0; } for (const w of waves) w.strength = 0; for (const r of recent) r.on = false;
      for (const l of lights) l.intensity = 0; for (const s of slots) { s.key = null; s.i = 0; } heat.size = 0; blast.intensity = 0; st.shake = st.flash = api.shake = api.flash = 0; st.dust = 30; st.rubble = 160; st.scraps = T.scraps * 0.16; lastBig = -9; wreckAcc = driftAcc = 0; st.time = 0;
    },
    setQuality(n) { st.quality = quality = n; st.q = n.particles; st.low = n.tier === 'low'; S.maxLayers = TIER[n.tier].layers; D.setShadows(n.tier === 'high' || n.tier === 'ultra'); },
  };
  return api;
}
