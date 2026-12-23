/**
 * Puts the picture together: owns the engine, the modules and their lives. The game asks for a frame; what is not there yet is simply not in it.
 *
 *   home()      space and the ship, nothing else: the first scene, and all a launch needs
 *   rest()      everything else, behind the picture, in the order of need
 *   prepare(n)  fill the city with this place while nobody sees it; the newest call wins
 *   ready       number of the place that is complete, -1 while there is none; finish(n) waits for it (films are cut after the fact, they can)
 *
 * The life of a module (SLOTS): made (its own files, its materials on meshes) -> programs handed to the
 * driver -> filled with a place -> pictures up, every program drawn once out of sight -> shown. So whatever is shown has nothing left that could hold up a frame.
 */
import * as THREE from 'three';
import type { PinView } from '../contracts.ts';
import type { QualityTier, SimEvent, SimView, World } from '../types.ts';
import { LOOK, past } from '../descent.ts';
import { realHeight } from '../fall.ts';
import { layoutOf } from '../sim/places/index.ts';
import { sure } from '../boot/net.ts';
import { Backlog, breath, Warmer, type Work } from '../boot/warm.ts';
import type { Director } from './director.ts';
import { Engine } from './engine.ts';
import { LIGHT, type LightPreset, PRESETS, setLight, sunVector } from './light/index.ts';
import type { FrameCtx, PlaceModule, PlaceModuleFactory, StageCtx } from './module.ts';
import type { Distortion } from './post.ts';
import { MAX_WAVES } from './post.ts';
import type { DoomModule } from './doom/index.ts';
import type { MoonModule } from './moon/index.ts';
import { smooth01 } from './voyage.ts';

export type Slot = 'space' | 'ship' | 'fx' | 'sky' | 'land' | 'buildings' | 'cars' | 'streetside';
/** What a module may have beyond PlaceModule. Looked up by name; nobody has to offer any of it. */
export interface StageModule extends PlaceModule {
  /** Overrides when it is seen (and updated). */
  shows?(f: FrameCtx): boolean;
  /** space: signs for the HUD, CSS pixels; light on the globe; "this place is probably next". */
  /** space: a picture of the Moon that bears being looked at from close by. */ sharp?: THREE.Texture | null;
  pins?(f: FrameCtx, w: number, h: number, out: PinView[]): PinView[]; globeLight?(f: FrameCtx): { preset: LightPreset; sun: THREE.Vector3 } | null; want?(place: number): void;
  /** fx: what blasts do to the lens. ship: the hot air behind it. */
  readonly flash?: number; readonly shake?: number; readonly distortions?: readonly Distortion[]; readonly shimmer?: Distortion;
}
interface Part { slot: Slot; rank: number; /** Has to be filled with a place, and is only seen there. */ local: boolean; city: boolean; m: StageModule | null; made: Promise<void> | null; /** Over as soon as the module exists, or will not. */ here: Promise<void>; come(): void; /** Its files did not come. */ lost: boolean; /** Every program has been drawn. */ built: boolean; /** Place it is filled with, -1 = none, or half of one. */ place: number; /** Place it could not be filled with. */ lame: number; filling: Promise<void> | null }

const FILES = import.meta.glob(['./space3/index.ts', './ship/index.ts', './fx3/index.ts', './sky/index.ts', './land/index.ts', './build/index.ts', './cars/index.ts', './street/index.ts']) as Record<string, () => Promise<Record<string, PlaceModuleFactory>>>;
/** File, factory, its turn (ranks up to 9 belong to the place somebody is falling towards), whether it is filled with a place, and whether it is only seen there. */
const SLOTS: Record<Slot, readonly [file: string, factory: string, rank: number, local: boolean, city: boolean]> = {
  space: ['./space3/index.ts', 'createSpace', 0, false, false], ship: ['./ship/index.ts', 'createShip', 0, false, false], sky: ['./sky/index.ts', 'createSky', 2, true, true],
  land: ['./land/index.ts', 'createLand', 3, true, true], buildings: ['./build/index.ts', 'createBuildings', 4, true, true], cars: ['./cars/index.ts', 'createCars', 5, true, true], fx: ['./fx3/index.ts', 'createFx', 6, true, false], streetside: ['./street/index.ts', 'createStreetside', 7, true, true],
};
const HIDDEN = 0.5, LENS = 1, DUSK = 9, EXTRA = 20;
/** Materials that nobody misses in the first picture: the fire of engines that are off, satellites on their way here, signs of pickups. */
const LATER = /^(ship air|hardware|glow)$/;
/** On the way to the Moon, which the simulation skips. */
const under = (f: FrameCtx): boolean => f.voyage !== undefined && f.voyage >= 0;
/** Docking happens in orbit, whatever the simulation calls it; so does the way to the Moon. */
const worldOf = (s: SimView): World => (s.phase === 'docking' ? 'orbit' : s.world), worldIn = (f: FrameCtx): World => (under(f) ? 'orbit' : worldOf(f.sim));

export class Stage {
  readonly engine: Engine; readonly work: Backlog; readonly warm: Warmer;
  private parts: Record<Slot, Part>; private want = -1; private lit = ''; private globe: { preset: LightPreset; sun: THREE.Vector3 } = { preset: PRESETS.dusk, sun: new THREE.Vector3(0, 0.3, -1).normalize() };
  private moon: MoonModule | null = null; private doom: DoomModule | null = null; private ends: Partial<Record<'moon' | 'doom', Promise<void>>> = {};
  /** The Moon will not come (offline, say): never wait for it. */
  stranded = false;
  /** 1 = dark. */
  curtain = 0;

  /** off = compile and draw everything when it is first seen (still pictures for tests). only = leave out all other modules (tests). */
  constructor(canvas: HTMLCanvasElement, tier: QualityTier, private off = false, private only: readonly string[] | null = null) {
    const E = (this.engine = new Engine(canvas, tier)); this.work = new Backlog(E.renderer.getContext() as WebGL2RenderingContext); this.warm = new Warmer(E, this.work, off, LATER); this.work.left = () => this.warm.pending; E.eager = E.build.impatient = off;
    this.parts = Object.fromEntries((Object.keys(SLOTS) as Slot[]).map((slot) => [slot, { slot, rank: SLOTS[slot][2], local: SLOTS[slot][3], city: SLOTS[slot][4], m: null, made: null, here: Promise.resolve(), come: () => {}, lost: false, built: false, place: -1, lame: 0, filling: null }])) as Record<Slot, Part>;
  }

  // ── Building ─────────────────────────────────────────────────────────────────────────────────
  async home(): Promise<void> { await Promise.all([this.basics(), this.make('space'), this.make('ship')]); }
  /** The driver has been told what the first picture needs. */
  get told(): boolean { return this.warm.heard('space') && this.warm.heard('ship'); }
  /** What light and lens need for a picture without a town. No files, so the driver has it before anything else. */
  private basics(): Promise<void> { const { chain, mirrors } = this.engine, M = chain.mats, first = [mirrors.material, M.small, M.final, M[chain.last]], work = function* (): Work { chain.ask(...first); yield; for (const m of first) yield* chain.first(m) as Work; }; return this.work.add('light', 0, this.warm.watch(work(), 'light')).catch((e: unknown) => console.warn('[stage] light', e)); }
  /** And all the rest of it. */
  private lenses(): Promise<void> { return this.work.add('lenses', LENS, this.warm.watch(this.engine.warm() as Work, 'light')).catch((e: unknown) => console.warn('[stage] lenses', e)); }
  /** Everything else. Resolves when the last lamp stands. */
  async rest(): Promise<void> {
    setTimeout(this.warm.stands, 40_000); // some file may never come
    for (const s of ['ship', 'space'] as const) { const o = this.parts[s].m!.object; void this.work.add(`${s}: later`, HIDDEN, this.warm.ready(o, s, true)).then(() => this.work.add(`${s}: shadows`, HIDDEN, this.warm.watch(this.engine.prime(o) as Work, s))).catch((e: unknown) => console.warn(`[stage] ${s}`, e)); } void this.lenses();
    // All of them at once as far as their programs go (the driver has the longest way of all), then their files in turn.
    const all = (Object.keys(SLOTS) as Slot[]).filter((s) => !this.parts[s].made && (!this.only || this.only.includes(s))); await Promise.all(all.map((s) => this.make(s).catch(() => {}))); this.warm.stands();
    for (const s of ['space', 'ship'] as const) void this.work.add(`${s}: models`, HIDDEN, this.warm.ready(this.parts[s].m!.object, s)).catch((e: unknown) => console.warn(`[stage] ${s}`, e)); // what came after them by itself
  }
  /** Files in the order of need, those of three modules at a time: a laptop has four quick cores, and decoding, parsing and shader building want all of them. Whoever comes to the gate before those he should follow waits for them, but not for long: their code may be lost on the way. And whoever is needed more than somebody inside does not wait at all. */
  private readonly line: { p: Part; since: number; go(): void }[] = []; private readonly past = new Set<Part>(); private readonly inside = new Set<Part>();
  private gate(p: Part): Promise<void> { return new Promise((go) => { this.line.push({ p, since: performance.now(), go }); this.line.sort((a, b) => a.p.rank - b.p.rank); this.admit(); }); }
  private admit(): void {
    while (this.line.length) {
      const { p, since, go } = this.line[0]; if (this.inside.size > 2 && ![...this.inside].some((q) => q.rank > p.rank)) return; if (performance.now() - since < 700 && Object.values(this.parts).some((q) => q.rank < p.rank && q.rank > 0 && q.made && !q.m && !q.lost && !this.past.has(q))) { setTimeout(() => this.admit(), 40); return; }
      this.line.shift(); this.past.add(p); this.inside.add(p); void p.here.then(() => { this.inside.delete(p); this.admit(); }); go();
    }
  }
  /** One module per frame: each of them makes its materials and empty buffers in one go, and from the cache they all arrive at once. */
  private births: Promise<void> = Promise.resolve();
  /** Files that do not come (a dead line) leave a hole in the picture and are asked for again with the next place. */
  private make(slot: Slot): Promise<void> {
    const p = this.parts[slot], [file, name] = SLOTS[slot]; p.lost = false; if (!p.made) p.here = new Promise((ok) => { p.come = ok; }); return (p.made ??= (async () => {
      const c: StageCtx = { renderer: this.engine.renderer, quality: this.engine.quality, early: (o) => this.warm.want(o, slot, p.rank), files: () => this.gate(p) };
      const create = (await sure(`render${file.slice(1)}`, FILES[file]))[name]; if (this.work.pace !== 'blank') await (this.births = this.births.then(breath)); const m: StageModule = await create(c);
      p.m = m; this.warm.want(m.object, slot, p.rank); m.object.name ||= slot; m.object.visible = false; this.engine.add(m); p.come(); performance.mark(`rud:made ${slot}`); await this.fill(p); performance.mark(`rud:full ${slot}`);
    })().catch((e: unknown) => { p.come(); if (!p.m) { p.made = null; p.lost = true; } console.warn(`[stage] ${slot}`, e); throw e; }));
  }
  /** A module that cannot take a place (lame) is left out of the picture there; trying it again and again would only stop the page. */
  private fill(p: Part): Promise<void> {
    if (this.off && !p.filling) { p.lame = 0; try { const all = this.filling(p); while (!all.next().done); } catch (e) { this.refuse(p, e); } return Promise.resolve(); } // a still picture has all the time in the world
    return (p.filling ??= this.work.add(p.slot, p.rank, this.filling(p)).then(() => { p.lame = 0; }, (e: unknown) => this.refuse(p, e))
      .finally(() => { p.filling = null; if (p.local && p.place !== this.want && p.lame !== this.want) void this.fill(p); else if (this.ready > 0 && this.settled !== this.want) { this.settled = this.want; void this.work.add('light of the streets', DUSK, this.dusk(this.want)); } }));
  }
  private refuse(p: Part, e: unknown): void { p.lame = this.want; console.error(`[stage] ${p.slot} cannot take place ${this.want}`, e); }
  private settled = -1;
  /** What the light has to work out for a town, under the sun that will be shining there and not the one over the globe. */
  private *dusk(n: number): Work {
    const E = this.engine, S = LIGHT.uSunDir.value, its = sunVector(PRESETS[layoutOf(n).def.light]), was = new THREE.Vector3(), work = E.settle();
    for (let first = true; ; first = false) { if (this.want !== n || this.looking) return; yield 'card'; was.copy(S); if (first || E.town.busy) S.copy(its); const over = work.next().done; S.copy(was); if (over) return; }
  }
  /** Somebody is in the town: the engine does this by itself now. */
  private looking = false;
  /** Programs, then the numbers of the place, then everything onto the card. Starts over when somebody wants another place in the meantime. */
  private *filling(p: Part): Work {
    const m = p.m!;
    for (let n = p.local ? this.want : 0; !p.built || p.place !== n; n = p.local ? this.want : 0) {
      p.place = -1; if (n > 0) { const load = m.load(layoutOf(n)); let cut = false; for (;;) { if (this.want !== n) { load.return(); cut = true; break; } if (load.next().done) break; yield; } if (cut) continue; }
      yield* this.warm.ready(m.object, p.slot); yield* this.warm.watch(this.engine.prime(m.object) as Work, p.slot); p.built = true; p.place = n;
    }
  }

  /** This place is next. While somebody is looking at another one, nothing happens to it: call this from the globe, or behind a cut. */
  prepare(n: number): void { if (n === this.want) return; this.want = n; this.parts.space.m?.want?.(n); for (const p of Object.values(this.parts)) if (p.lost) this.make(p.slot).catch(() => {}); else if (p.local && p.m) void this.fill(p); }
  get ready(): number { return Object.values(this.parts).every((p) => p.lost || (p.local && p.lame === this.want) || (p.built && (!p.local || p.place === this.want)) || (this.only && !p.made)) ? this.want : -1; }
  /** Enough of it to come down on: a sky, the ground, and something standing on it. What will not come is not waited for. */
  stands(n: number): boolean { return (['sky', 'land', 'buildings'] as const).every((s) => { const p = this.parts[s]; return p.lost || p.lame === n || (p.built && p.place === n) || (!!this.only && !p.made); }); }
  async finish(n: number): Promise<void> { this.prepare(n); while (this.ready !== n) { await Promise.allSettled(Object.values(this.parts).map((p) => p.made?.then(() => p.filling))); await new Promise((ok) => setTimeout(ok, 10)); } await Promise.all(Object.values(this.parts).map((p) => p.m?.there?.(n))); }

  // ── The two ends of the world ────────────────────────────────────────────────────────────────
  /** The Moon and the end of the world. They hold as much as all towns together and hardly any run gets to see them, so they come when one could: see foresee(). */
  extras(): Promise<void> { return Promise.all([this.bring('moon'), this.bring('doom')]).then(() => undefined); }
  private bring(what: 'moon' | 'doom', rank = EXTRA): Promise<void> { return (this.ends[what] ??= this.work.add(what, rank, what === 'moon' ? this.fetchMoon() : this.fetchDoom()).catch((e: unknown) => { console.warn(`[stage] ${what}`, e); this.stranded = true; delete this.ends[what]; })); }
  /** Both, as soon as a ship meets the ring ship: nobody leaves for the Moon without its fuel. The end of the world also for a place with a silo, once the place itself stands. */
  private foresee(s: SimView): void {
    if (this.off || this.stranded || (this.moon && this.doom)) return; if (s.phase === 'docking' || s.docked) { void this.bring('moon'); void this.bring('doom'); return; }
    if (this.seen !== this.want && this.ready > 0) { this.seen = this.want; if (layoutOf(this.want).structures.some((t) => t.style === 'silo')) { void sure('render/doom/index.ts', () => import('./doom/index.ts')).then((m) => m.fetchMaps(this.engine.quality), () => {}); void this.bring('doom', DUSK); } } // there it is a part of the place and has to stand before the first bomb falls: while somebody flies, too
  }
  /** The last place that has been searched for a silo. */ private seen = -1;
  private *fetchMoon(): Work {
    const E = this.engine, L = layoutOf(1), got: { M?: typeof import('./moon/index.ts') } = {}; yield sure('render/moon/index.ts', () => import('./moon/index.ts')).then((m) => { got.M = m; });
    if (!this.moon) { const moon = got.M!.createMoon(L, E.quality); (moon as { showDoom?: boolean }).showDoom = false; yield* moon.grow(); yield; moon.object.visible = false; E.add(moon); yield* this.warm.ask(moon.object, 'moon'); yield* this.warm.ready(moon.object, 'moon'); moon.setQuality?.(E.quality); this.moon = moon; }
  }
  private *fetchDoom(): Work {
    const E = this.engine, L = layoutOf(1), got: { D?: typeof import('./doom/index.ts') } = {}; yield sure('render/doom/index.ts', () => import('./doom/index.ts')).then((m) => { got.D = m; });
    if (!this.doom) { const doom = got.D!.createDoom(L, E.quality); yield* doom.grow(); yield; doom.object.visible = false; E.add(doom); yield* this.warm.ask(doom.object, 'doom'); yield* this.warm.ready(doom.object, 'doom'); doom.setQuality?.(E.quality); this.doom = doom; const s = this.parts.space.m; if (s) s.sharp = doom.moon; }
  }
  /** The run got to the Moon, or to the end of the world, before the scenery did. */
  missing(s: SimView): boolean { const moon = s.world === 'moon' && !this.moon, doom = !!s.doom && !this.doom; if (this.stranded || !(moon || doom)) return false; if (moon) void this.bring('moon'); if (doom) void this.bring('doom'); return true; }

  // ── Every frame ──────────────────────────────────────────────────────────────────────────────
  /** Camera, modules, lens, picture. */
  present(f: FrameCtx, events: readonly SimEvent[], dir: Director): void {
    const E = this.engine, P = E.post, { sim } = f, { strain } = E.governor; if (strain !== this.strain) { this.strain = strain; this.parts.fx.m?.setQuality?.({ ...E.quality, particles: E.quality.particles * (1 - 0.25 * strain) }); } const D = sim.doom ? this.doom : null, end = !!D && D.camera(f, f.camera); f.quality = E.quality; f.focus = dir.focus;
    if (end) dir.film = null; else dir.update(f, events);
    this.foresee(sim); this.update(f, events); dir.applyPost(P, f); this.lens(P, dir);
    if (end) this.lastDays(D!, f); else if (f.voyage !== undefined) { if (under(f)) P.fade = 0; else if (sim.world === 'moon') P.fade = this.moon ? Math.max(P.fade, sim.phase === 'lunar' ? 1 - smooth01(sim.phaseTime / 0.5) : 0) : 1; }
    else if (sim.world === 'moon' || sim.tli > 0) P.fade = Math.max(P.fade, this.moon ? this.moon.transfer(f) : sim.world === 'moon' ? 1 : 0); // a film has no time for three days
    for (const e of events) if (e.t === 'cell' || e.t === 'cluster' || e.t === 'explosion') { E.shadowDirty = true; break; }
    P.fade = Math.max(P.fade, this.curtain); E.hold = this.work.busy; E.render(f);
  }
  private strain = 0;
  /** One world at a time: the globe, a city, the Moon, or what is left of the planet. The others cost nothing, not even an update. */
  update(f: FrameCtx, events: readonly SimEvent[]): void {
    const w = worldIn(f), D = this.doom, over = !!f.sim.doom && !!D, gone = over && D!.shot === 'space'; this.looking = w === 'city'; this.open(f, w); this.lighten(f, w);
    for (const p of Object.values(this.parts)) { const m = p.m; if (!m) continue; const on = p.built && !gone && (m.shows?.(f) ?? this.shows(p, f, w)); m.object.visible = on; if (on) this.turn(m, f, events); }
    if (D) { D.object.visible = over; if (over) this.turn(D, f, events); }
    if (this.moon) { const on = w === 'moon' && !gone; this.moon.object.visible = on; if (on) this.turn(this.moon, f, events); }
  }
  private turn(m: { onEvents?(e: readonly SimEvent[], f: FrameCtx): void; update(f: FrameCtx): void }, f: FrameCtx, events: readonly SimEvent[]): void { if (events.length) m.onEvents?.(events, f); m.update(f); }
  /** The way down is one shot, so what comes into the picture goes by the height. A town that is late comes in as soon as it stands, in a third of a second; until then there is its photograph (space3/earth.ts). */
  private open(f: FrameCtx, w: World): void {
    const s = f.sim, here = w === 'city', S = this.parts.sky; this.come = here && this.stands(s.place) ? Math.min(1, this.cut ? 1 : this.come + f.realDt / 0.35) : 0; this.cut = false;
    f.town = here ? past(realHeight(s), LOOK.town) * smooth01(this.come) : 0; f.dome = here && S.built && S.place === s.place;
  }
  private come = 0; private cut = true;
  private shows(p: Part, f: FrameCtx, w: World): boolean { return p.slot === 'ship' || p.slot === 'space' ? true : p.slot === 'fx' ? w !== 'moon' && !under(f) : w === 'city' && p.place === f.sim.place && (p.slot === 'sky' ? realHeight(f.sim) < LOOK.cumulus[0] : f.town! > 0); }

  /** The hour goes with the place: the globe has its own light, which becomes that of the place on the way down (space3/sky.ts). The Moon brings its own sun. */
  private lighten(f: FrameCtx, w: World): void {
    const E = this.engine, moon = w === 'moon' ? this.moon : null;
    if (moon) { E.relight(moon.sun); this.lit = 'moon'; return; }
    const g = this.parts.space.m?.globeLight?.(f), G = this.globe, to = w === 'city' ? PRESETS[f.sim.layout.def.light] : null; if (g) { G.preset = g.preset; G.sun.copy(g.sun); }
    if (to && (!g || (g.preset === to && g.sun.dot(sunVector(to, SUN)) > 0.999998))) this.light(f.sim.layout.def.light, () => setLight(to));
    else this.light(to ? `fall ${Math.round(past(realHeight(f.sim), LOOK.light) * 80)} ${G.sun.toArray().map((v) => v.toFixed(3))}` : `globe ${G.sun.toArray().map((v) => v.toFixed(2))}`, () => setLight(G.preset, g ? G.sun : undefined));
  }
  private light(key: string, set: () => void): void { if (key !== this.lit) { this.lit = key; set(); } }
  /** What blasts and engines do to the lens. */
  private lens(P: Engine['post'], dir: Director): void {
    const fx = this.parts.fx.m, ship = this.parts.ship.m, waves = fx?.distortions; P.flash = (fx?.flash ?? 0) * (dir.film && dir.mode === 'cinematic' ? 0.55 : 1); /* a replay stands closer than anyone should */ dir.tremor = (fx?.shake ?? 0) * 0.8;
    P.waves.length = 0; if (waves) for (const w of waves) P.waves.push(w); const hot = ship?.shimmer;
    if (hot && hot.strength > 0 && ship!.object.visible) { let i = 0; while (i < P.waves.length && P.waves[i]?.strength > 0) i++; if (i < MAX_WAVES) P.waves[i] = hot; }
  }
  /** The end of the world directs itself: its camera, its light, its cuts. */
  private lastDays(D: DoomModule, f: FrameCtx): void {
    const p = this.engine.post, space = D.shot === 'space'; p.flash = D.flash; p.space = space ? 1 : 0; p.bars = 1; p.rush = p.aperture = p.focus = p.whiteout = p.fade = 0; p.aberration = D.shake * 0.5; p.sharpWithin = 1e5; if (space) p.waves.length = 0; if (D.cut) p.cut = true;
    f.focus.copy(f.camera.position); if (!space) f.focus.addScaledVector(f.camera.getWorldDirection(AHEAD), 160).setY(20);
  }
  /** Signs for what lies on and above the globe. */
  pins(f: FrameCtx, w: number, h: number): readonly PinView[] { this.signs.length = 0; return worldOf(f.sim) === 'orbit' ? (this.parts.space.m?.pins?.(f, w, h, this.signs) ?? this.signs) : this.signs; }
  private signs: PinView[] = [];

  /** Everything as it was before anybody crashed into it. */
  reset(): void { this.cut = true; for (const p of Object.values(this.parts)) p.m?.reset?.(); this.moon?.reset?.(); this.doom?.reset?.(); this.engine.chain.reset(); this.engine.shadowDirty = true; }
  /** With another number of samples every program is new to the driver again. */
  setTier(t: QualityTier): void {
    const E = this.engine, was = E.quality.tier, samples = E.twins.hdr.samples; E.setTier(t); if (E.quality.tier === was) return; if (E.twins.hdr.samples !== samples) this.warm.forget(); void this.lenses();
    for (const p of Object.values(this.parts)) if (p.m && p.built) void this.work.add(`${p.slot}: again`, p.rank, this.warm.ready(p.m.object, p.slot));
  }
}
const AHEAD = new THREE.Vector3(), SUN = new THREE.Vector3();
