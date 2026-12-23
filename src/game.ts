/** Wires everything together: loading, the run state machine, replays, the clip renderer and the test hooks. */
import * as THREE from 'three';
import { ENTRY, GAME, INPUT_EVERY, SIM_DT } from './config.ts';
import type { AudioEngine, ClipHost, GameHost, Hud, RunSummary, ScreenId } from './contracts.ts';
import type { CameraMode, InputFrame, Phase, QualityTier, Quat, Replay, SimEvent, SimView, Vec3, World } from './types.ts';
import { buildCity } from './sim/city.ts';
import { createSim, initPhysics, rehearsePhysics, type RecordingSim } from './sim/sim.ts';
import { classOf, prefs } from './ui/prefs.ts';
import { decodeReplay, encodeReplay, makeReplay, replayInput } from './sim/replay.ts';
import { loadModels, type ModelLibrary } from './render/models/index.ts';
import { createOddities } from './render/city/oddities.ts';
import { createStructures } from './render/city/structures.ts';
import { createGround, setBlast } from './render/city/ground.ts';
import { createWater } from './render/city/water.ts';
import { createTerrain } from './render/city/terrain.ts';
import { createTraffic } from './render/city/traffic.ts';
import { createProps } from './render/city/props.ts';
import { makeOrbitEnv } from './render/space/orbitenv.ts';
import { createSky, makeEnvMap } from './render/space/sky.ts';
import { createOrbit } from './render/space/orbit.ts';
import { createClouds } from './render/space/clouds.ts';
import { createRocket } from './render/space/rocket.ts';
import { createPickups } from './render/space/pickups.ts';
import { createFx } from './render/fx/index.ts';
import { createHud } from './ui/hud.ts';
import { createInput } from './ui/input.ts';
import type { GameScreens, ReplayHost } from './ui/screens.ts';
import { loadFonts } from './ui/fonts.ts';
import { createAudio, loadAudioAssets } from './audio/engine.ts';
import { canExportClip, exportClip } from './clip/export.ts';
import { smoothstep, spaceReady } from './render/space/util.ts';
import type { MoonModule } from './render/moon/index.ts';
import type { DoomModule } from './render/doom/index.ts';
import { outdated, peek, readLink } from './boot/link.ts';
import type { Lobby } from './boot/lobby.ts';
import { atlasUrls } from './boot/net.ts';
import { poster } from './boot/poster.ts';
import { settings } from './boot/settings.ts';
import { sound } from './boot/sound.ts';
import { isDrawable, turn as breathe, Warmer, type Drawable, type Rehearsed } from './boot/warm.ts';
import { Film } from './clip/film.ts';
import { worldOf } from './clip/scout.ts';
import { Director } from './render/director.ts';
import { Engine } from './render/engine.ts';
import { MAX_WAVES } from './render/post.ts';
import type { FrameCtx, RenderModule } from './render/module.ts';
import { lowerTier } from './render/quality.ts';

type Challenge = { name: string; score: number; code: string };
type State = 'boot' | 'menu' | 'run' | 'tour' | 'invoice' | 'clip';
const NEUTRAL: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
/** Longest stretch of simulated time one frame may owe before the game slows down instead of spiralling. */
const MAX_TICKS = 6;

/** One playthrough: a sim plus where its inputs come from. */
interface Session {
  sim: RecordingSim;
  /** Recorded inputs to play back; null = live player. */
  feed: InputFrame[] | null;
  /** Watching: the edit of this run. Null = shown as it was flown. */
  film: Film | null;
  input: InputFrame; acc: number; alpha: number; name: string; code: string; mine: boolean;
  /** A film asked for on its own invoice: when it is over, that invoice comes back. */
  encore: boolean;
}
const session = (sim: RecordingSim, name: string, feed: InputFrame[] | null = null, code = '', mine = true): Session => ({ sim, feed, film: null, input: NEUTRAL, acc: 0, alpha: 0, name, code, mine, encore: false });

/** Run as many fixed steps as `simSeconds` allows. `read` supplies live input every INPUT_EVERY steps. */
function advance(s: Session, simSeconds: number, read: (() => InputFrame) | null, maxTicks = MAX_TICKS): void {
  s.acc += simSeconds;
  for (let n = 0; s.acc >= SIM_DT; n++) {
    if (n >= maxTicks) { s.acc = 0; break; }
    tick(s, read); s.acc -= SIM_DT;
  }
  s.alpha = s.acc / SIM_DT;
}
function tick(s: Session, read: (() => InputFrame) | null): void {
  if (s.sim.step % INPUT_EVERY === 0) s.input = settled(s.sim) ? NEUTRAL : s.feed ? replayInput(s.feed, s.sim.step) : read ? { ...read() } : NEUTRAL;
  s.sim.tick(s.input);
}
const settled = (s: SimView): boolean => s.phase === 'settled';
/** A malformed or foreign code is an ordinary event (links get truncated), not an exception. */
const parse = (code: string): Replay | null => { try { return decodeReplay(code); } catch { return null; } };

class Game implements GameHost, ReplayHost {
  state: State = 'boot';
  get board() { return this.lobby.board; }
  engine!: Engine; director!: Director; s: Session | null = null;
  readonly layout = buildCity();
  private modules: RenderModule[] = []; private where = new Map<RenderModule, readonly World[]>(); private rocket!: ReturnType<typeof createRocket>; private moon: MoonModule | null = null; private doom: DoomModule | null = null; private extras: Promise<void> | null = null; private moonLit = false; private models!: ModelLibrary; private pickups!: RenderModule; private fx!: ReturnType<typeof createFx>;
  private hud!: Hud; private hudCtx: CanvasRenderingContext2D; private input!: ReturnType<typeof createInput>; private screens: GameScreens; private warm!: Warmer;
  private audio: { ctx: AudioContext; engine: AudioEngine } | null = null; private spare: RecordingSim | null = null;
  private time = 0; private clock = 1; private last = 0; private frozen = false; private raf = 0; private wait = 0; private skipped = false; private hudOn = false;
  private events: SimEvent[] = []; private ctx!: FrameCtx; private menuCity!: SimView; private menuOrbit!: SimView;
  private still: { score: number; canvas: HTMLCanvasElement; at: number } = { score: 0, canvas: document.createElement('canvas'), at: 0 }; private heat = 0;
  clip: ClipRig | null = null;
  private inset = { t: 0, r: 0, b: 0, l: 0 }; private cssW = 1; private cssH = 1; private challenge: Challenge | null = null;
  autopilot: ((sim: SimView) => InputFrame) | null = null;

  constructor(private root: HTMLElement, private view: HTMLCanvasElement, private hudCanvas: HTMLCanvasElement, private lobby: Lobby) { this.hudCtx = hudCanvas.getContext('2d')!; this.screens = lobby.screens; this.linked = lobby.link; }

  // ── Loading ──────────────────────────────────────────────────────────────────────────────────
  /** Which half of the world is on the graphics card: with orbit there the flight can start, the city follows while nobody needs it. */
  private orbitReady = false; private cityReady = false; private cityThere!: () => void; private city = new Promise<void>((ok) => { this.cityThere = ok; });

  /**
   * The opening screen has been up for a while when this starts (src/boot). Order: whatever the first flight needs, then LAUNCH, then the city
   * in slices, behind the poster or behind the player's back in orbit. Of each half, all shaders are handed to the driver before any is waited for, and all of them before anybody flies.
   */
  async load(tier: QualityTier): Promise<void> {
    const q = new URLSearchParams(location.search), forced = q.get('q') as QualityTier | null, step = this.lobby.progress; this.frozen = q.has('freeze'); document.documentElement.classList.toggle('freeze', this.frozen); // a still picture has no half-faded menus
    this.auto = tier; const models_ = loadModels((p) => step(0.06 + p * 0.3, 'Loading payload')), physics = initPhysics(), fonts = loadFonts(), flames = unpack(atlasUrls(forced ?? (settings.tier === 'auto' ? tier : settings.tier))); models_.catch(() => {}); physics.catch(() => {});
    const E = (this.engine = new Engine(this.view, forced ?? (settings.tier === 'auto' ? tier : settings.tier))), L = this.layout, Q = E.quality; this.director = new Director(E.camera); this.warm = new Warmer(E, this.frozen);
    E.onLost = () => this.lost(); E.onRestored = () => location.reload();
    this.input = createInput(this.root); this.hud = createHud();
    this.resize(); addEventListener('resize', () => this.resize()); addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250)); await breathe();
    keepFilters(E.renderer); E.scene.environment = this.mirrors.orbit = makeOrbitEnv(E.renderer); this.warm.rehearse(() => makeEnvMap(E.renderer).renderTarget?.dispose());
    const lenses = this.warm.submit(new THREE.Group(), E.lenses);
    const models = (this.models = await models_); await fonts; // signs are painted with them

    const C: World[] = ['city'], ANY: World[] = ['orbit', 'city'], add = async (worlds: readonly World[], make: () => RenderModule) => { const m = make(); this.install(m, worlds); await breathe(); return m; };
    const fx = (this.fx = createFx(L, models, Q, E.renderer)), atlases = flames.then(() => fx.preload()).catch(() => fx.preload()); atlases.catch(() => {}); // one dropped image must not ground the flight
    step(0.4, 'Bribing inspectors');
    const near = [await add(['orbit'], () => createOrbit(L, models, Q)), await add(['orbit', 'city', 'moon'], () => (this.rocket = createRocket(models, Q))), await add(ANY, () => (this.pickups = createPickups(L, Q))), await add(ANY, () => fx)], sky = spaceReady().catch(() => {});
    await physics; rehearsePhysics(); await breathe(); this.spare = createSim(L); this.makeMenuViews(this.spare); await breathe();
    this.ctx = { sim: this.menuOrbit, alpha: 0, dt: 0, realDt: 0, time: 0, camera: E.camera, renderer: E.renderer, quality: Q, phase: 'orbit', focus: this.director.focus };
    for (const m of near) { m.reset?.(); m.update(this.ctx); }
    const sight = this.firstSight(), rest = near.map((m) => all(m.object).filter((o) => !sight.includes(o))); void this.warm.submit(sight); let drawn = 0;
    const first = sky.then(async () => { for (let i = 0; i < sight.length; i += 8) { await this.warm.draw(sight.slice(i, i + 8)); drawn = (i + 8) / sight.length; if (far.length === make.length) step(0.7 + 0.26 * drawn, 'Compiling excuses'); } }); first.catch(() => {});

    // Everything that takes the main thread for longer than a frame happens now, while the card is busy with the above: once somebody is flying it is too late.
    const make: (() => RenderModule)[] = [() => createSky(L, Q), () => createTerrain(L, Q), () => createGround(L, Q), () => createWater(L, Q), () => createStructures(L, models, Q), () => createTraffic(L, models, Q), () => createProps(L, models, Q), () => createClouds(Q), () => createOddities(L, Q)], far: RenderModule[] = [], bakes = new Map<RenderModule, Rehearsed>();
    const street: FrameCtx = { ...this.ctx, sim: this.menuCity, phase: 'approach' };
    for (const f of make) { step(0.44 + (0.24 * far.length) / make.length, 'Evacuating the city'); const m = await add(C, f); far.push(m); m.reset?.(); const own = this.warm.rehearse(() => m.update(street)); if (own.length) bakes.set(m, own); void this.warm.haul(m.object).then(() => { m.object.visible = false; }); await breathe(); }

    step(0.7 + 0.26 * drawn, 'Compiling excuses'); await atlases; void loadAudioAssets().catch(() => {}); // sound may arrive during the flight; createAudio asks again if this fails
    THREE.Cache.enabled = false; THREE.Cache.clear(); fx.prime(E.camera); fx.reset(); await breathe(); // the busiest loops get to know their numbers
    await first; await lenses;
    // One real frame up there: every buffer allocated, every lens used once.
    this.director.reset('chase'); await this.warm.run(() => { this.pose('orbit'); E.render(this.ctx); }); E.chain.reset();
    // Now the driver hears of everything else. Not sooner: one that compiles in single file would have done all of it before drawing the first star. Not later: translating a big shader takes longer than a frame.
    for (const l of rest) void this.warm.submit(l); await Promise.all(far.map((m) => this.warm.submit(m.object)));

    this.input.onAction((a) => this.action(a));
    for (const t of ['pointerdown', 'keydown', 'touchend']) addEventListener(t, () => this.unlockAudio(), { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(this.raf); this.raf = 0; void this.audio?.ctx.suspend(); this.pace('idle'); } else { void this.audio?.ctx.resume(); this.pace(this.s || this.cityReady ? 'flight' : 'idle'); this.loop(); } }); // nobody is looking: build on at full speed
    addEventListener('hashchange', () => this.route());
    addEventListener('rud:ui', (e) => { this.unlockAudio(); this.audio?.engine.ui((e as CustomEvent).detail); }); // screens announce, the game plays
    this.state = 'menu'; this.orbitReady = true; this.challenge = this.linked; this.director.reset('menu'); step(1, 'Ready'); performance.mark('rud:launch');
    if (!this.frozen) { this.lobby.ready(); if (this.state === 'menu') this.route(); this.loop(); } // whoever pressed LAUNCH in the meantime is flying by now

    // Then what may turn up during a flight, then the city.
    for (const l of rest) await this.warm.draw(l);
    await this.warm.run(() => { this.mirrors.city = makeEnvMap(E.renderer); }); await spaceReady().catch(() => {});
    for (const [m, own] of bakes) { await this.warm.perform(own); m.reset?.(); } // every world starts with a reset, that is when the maps are baked for good
    for (const m of far) await this.warm.draw(m.object);
    this.cityReady = true; this.cityThere(); performance.mark('rud:city'); this.pace('flight');
    if (this.frozen) { this.lobby.ready(); if (this.route()) for (let i = 0; i < 3; i++) this.frame(1 / 60); else { this.menu(); this.unveil(); } poster.hide(0); } else if (this.state === 'menu') this.unveil();
    (window as unknown as { __ready: boolean }).__ready = true; performance.mark('rud:ready');
    if (!this.frozen) setTimeout(() => void this.loadExtras().then(() => this.canClip()).then((ok) => document.documentElement.classList.toggle('no-clip', !ok)), 400); // index.html hides the button nobody could use
  }
  /** Point everything at one of the menu's two still worlds. */
  private pose(w: 'orbit' | 'city'): void {
    const f = this.ctx, sim = w === 'orbit' ? this.menuOrbit : this.menuCity; f.sim = sim; f.phase = sim.phase; f.focus = this.director.focus; this.director.update(f, NONE); this.updateModules(f, NONE); this.director.applyPost(this.engine.post, f);
  }
  /** The meshes on screen when a flight begins, with the engine off and on. */
  private firstSight(): Drawable[] {
    const seen = new Set<Drawable>(), look = () => this.engine.scene.traverseVisible((o) => { if (isDrawable(o) && !under(o, this.fx.object)) seen.add(o); }), R = this.menuOrbit.rocket as { burning: boolean }, f = this.ctx;
    this.director.reset('chase'); this.pose('orbit'); look(); R.burning = true; f.dt = f.realDt = 0.1; for (let i = 0; i < 4; i++) this.pose('orbit'); look(); R.burning = false; f.dt = f.realDt = 0; this.rocket.reset?.(); return [...seen];
  }
  /** The city is finished: three frames behind the poster (maps baked, exposure settled), then the painting comes alive. */
  private unveil(): void { this.resetWorld('menu'); this.dawn = 0; for (let i = 0; i < 3; i++) this.frame(1 / 60); poster.hide(1.1); }
  /** Seconds since the poster began to dissolve; the camera sets off only as the painting goes. */
  private dawn = 9;
  /** How much of the main thread warming up may take. Nothing is being drawn: a lot. */
  private pace(p: 'idle' | 'flight' | 'hold'): void { this.warm.setPace(this.frozen ? 'idle' : p); }
  private install(m: RenderModule, worlds: readonly World[]): void { this.where.set(m, worlds); this.modules.push(m); this.engine.add(m); }
  /** The Moon and the end of the world: hardly any run gets to see them, so they arrive in small slices while the menu is up (or, for the impatient, in orbit). */
  loadExtras(): Promise<void> {
    return (this.extras ??= (async () => {
      const { layout: L, engine: E } = this, [M, D] = await Promise.all([again(() => import('./render/moon/index.ts')), again(() => import('./render/doom/index.ts'))]); await this.city;
      if (!this.moon) { const moon = M.createMoon(L, E.quality, this.models); moon.showDoom = false; await moon.preload(); moon.envMaps(E.renderer); await breathe(); moon.update({ ...this.ctx }); void this.warm.submit(moon.object); await this.warm.draw(moon.object); this.install(moon, ['moon']); this.moon = moon; moon.setQuality?.(E.quality); }
      if (this.doom) return; await breathe(); const doom = D.createDoom(L, E.quality); await doom.preload(); void this.warm.submit(doom.object); await this.warm.draw(doom.object); this.install(doom, ['orbit', 'city', 'moon']); this.doom = doom; doom.setQuality?.(E.quality);
    })().catch((e: unknown) => { console.warn('[game] extras', e); this.stranded = true; this.extras = null; }));
  }
  /** The extras will not come (offline, say): never wait for them. */
  private stranded = false;
  /** The sim got somewhere the scenery has not arrived yet: hold the clock, on the Moon behind a fade, over the city behind the whiteout of re-entry. */
  private held(sim: SimView): boolean {
    const dark = !this.stranded && ((sim.world === 'moon' && !this.moon) || (!!sim.doom && !this.doom)), white = !this.cityReady && ((sim.phase === 'entry' && sim.phaseTime >= BLIND) || sim.phase === 'approach'); if (dark) void this.loadExtras();
    if (dark || white) this.pace('hold'); else if (this.waited) this.pace('flight'); this.blind = white; return dark || white;
  }
  /** Nothing but white outside, and no city yet. */
  private blind = false; private waited = 0;
  private auto: QualityTier = 'medium';
  /** The crash this page was opened with (#r=...): the menu keeps daring you to beat it. */
  private linked: Challenge | null;

  /** #r=<code> plays that crash, #board opens the leaderboard. */
  private route(): boolean {
    const h = location.hash; if (h === '#board') { this.menu(); this.screens.show('board'); return true; }
    const link = readLink(h); if (!link) { if (h.startsWith('#r=')) { if (this.state === 'menu' && this.screens.current === 'menu') this.lobby.menu((this.linked = null)); history.replaceState(null, '', location.pathname + location.search); } return false; } this.linked = link; this.watch(link); return true;
  }

  private lost(): void { cancelAnimationFrame(this.raf); this.raf = 0; try { sessionStorage.setItem('rud.lost', '1'); } catch { /* fine */ } this.screens.fatal('The graphics driver took the rest of the day off. Reloading.'); setTimeout(() => location.reload(), 4000); }

  /** The menu needs a living city (phase 'approach') and a quiet orbit without running a sim: thin views over a pristine one. */
  private makeMenuViews(sim: SimView): void {
    const { layout, multiplier, damage, total, ledger, boomMeter, boomReady, boomsUsed, clusters, bodies, stats, orbital, pools } = sim, u8 = (a: Uint8Array) => a.slice(); // copies: this very sim is flown (and wrecked) next
    const base = { layout, step: 60, time: 1, phaseTime: 20, sinceImpact: -1, timeScale: 1, multiplier, damage, total, ledger: new Map(ledger), boomMeter, boomReady, boomsUsed, clusters: [...clusters], bodies: [...bodies], stats, orbital: [...orbital], pools: [...pools], cellCluster: sim.cellCluster.slice(), cellAlive: u8(sim.cellAlive), vehicleAwake: u8(sim.vehicleAwake), vehicleWrecked: u8(sim.vehicleWrecked), vehicleGlass: u8(sim.vehicleGlass), propGone: u8(sim.propGone), pickupTaken: u8(sim.pickupTaken), satelliteHit: u8(sim.satelliteHit), airborneHit: u8(sim.airborneHit), lunarHit: u8(sim.lunarHit), visitorHit: u8(sim.visitorHit), quake: 0, bipedAt: sim.bipedAt, doom: null, failsafes: 0, meltdownIn: -1, launchIn: -1, dock: null, docked: false, fuelMax: 1, tli: 0, moonMeter: 0 };
    const rocket = (p: Vec3) => ({ pos: p, prev: [...p] as Vec3, vel: [0, 0, -900] as Vec3, quat: [0, 0, 0, 1] as Quat, prevQuat: [0, 0, 0, 1] as Quat, yaw: 0, pitch: 0, roll: 0, speed: 900, mach: 0, fuel: 1, burning: false, heat: 0, altKm: 400, wrecked: false, live: true });
    this.menuCity = { ...base, world: 'city', phase: 'approach', rocket: { ...rocket([0, 6000, 14000]), vel: [0, 0, 0], speed: 0 } /* parked: nothing streaks past a menu */ }; this.menuOrbit = { ...base, world: 'orbit', phase: 'orbit', rocket: rocket([0, 0, 0]) };
  }

  resize(): void {
    if (!this.engine) return;
    const w = (this.cssW = Math.max(1, innerWidth)), h = (this.cssH = Math.max(1, innerHeight)), dpr = Math.min(devicePixelRatio || 1, 2);
    this.engine.setSize(w, h, devicePixelRatio || 1);
    if (!this.clip) { this.hudCanvas.width = Math.round(w * dpr); this.hudCanvas.height = Math.round(h * dpr); this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    const cs = getComputedStyle(document.documentElement), px = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0; this.inset = { t: px('--sat'), r: px('--sar'), b: px('--sab'), l: px('--sal') };
  }

  // ── State machine ────────────────────────────────────────────────────────────────────────────
  private fresh(): RecordingSim { const s = this.spare ?? createSim(this.layout); this.spare = null; return s; }
  /** Build the next sim while nobody is looking, so retry is instant. */
  private stock(): void { if (this.spare) return; const go = () => { if (!this.spare && !this.clip) this.spare = createSim(this.layout); }; if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 200); }
  private resetWorld(mode: CameraMode): void {
    for (const m of this.modules) m.reset?.(); this.engine.chain.reset(); this.director.reset(mode); this.hud.reset(); this.audio?.engine.reset(this.audio.ctx.currentTime);
    this.time = 0; this.events = []; this.wait = 0; this.skipped = false; this.heat = 0; this.still.score = 0; this.blind = false; this.waited = 0;
  }
  private drop(): void { this.s?.sim.free(); this.s?.film?.dispose(); this.s = null; }
  private begin(s: Session): void {
    if (this.stranded) { this.stranded = false; void this.loadExtras(); } // the line was dead last time: ask again
    this.drop(); this.s = s; this.dawn = 9; this.resetWorld('chase'); this.pace('flight'); poster.hide(0.25); if (s.film) { s.film.open(); this.director.film = s.film; } this.state = 'run'; this.hudOn = true; this.input.read(); this.input.setEnabled(!s.feed);
    if (settings.tier === 'auto' && this.engine.governor.overloaded) { this.auto = lowerTier(this.engine.quality.tier); this.applyTier(); }
  }
  start(): void { if (!this.orbitReady || this.clip) return; this.unlockAudio(); this.begin(session(this.fresh(), this.name() || 'ANON')); this.screens.show('run', this.challenge ? { challenge: this.challenge } : undefined); }
  retry(): void { this.start(); }
  menu(): void {
    if (this.clip) return; this.drop(); this.challenge = this.linked; this.dawn = 9; this.resetWorld('menu'); this.state = 'menu'; this.hudOn = false; this.input.setEnabled(false); this.lobby.menu(this.linked);
    if (!this.cityReady) { this.pace('idle'); poster.show(); } // back sooner than the builders
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }
  /** Null = flown under other laws of physics (or no replay at all). It would end in a different crash, so it is not shown. */
  private playable(code: string): Replay | null { const r = parse(code); return r && r.v === GAME.SIM_VERSION ? r : null; }
  watch(e: Challenge): void {
    if (this.clip) return; const r = this.playable(e.code); if (!r) { this.linked = outdated(e.code) ? { ...peek(e.code)!, code: e.code } : null; this.menu(); return; }
    this.unlockAudio(); this.challenge = { name: e.name, score: e.score, code: e.code }; this.film(r, e.name, e.code, false); this.screens.show('replay', { challenge: this.challenge });
  }
  private film(r: Replay, name: string, code: string, encore: boolean): void { const s = session(this.fresh(), name, r.frames, code, false); s.encore = encore; s.film = new Film(this.layout, r.frames, false); this.begin(s); }
  /** The film of a run, asked for on its own invoice. */
  rewatch(run: Pick<RunSummary, 'code' | 'name' | 'total'>): void { const r = this.playable(run.code); if (!r || this.clip) return; this.unlockAudio(); this.film(r, run.name, run.code, true); this.screens.show('replay', { challenge: { name: run.name, score: run.total, code: run.code } }); }
  /** Seen enough: the paperwork again, with the rest of the film behind it. */
  endReplay(): void { if (!this.s) return; this.state = 'invoice'; this.hudOn = false; this.input.setEnabled(false); this.screens.show('invoice'); }
  /** Play recorded inputs through the live camera. */
  fly(code: string): void { const r = this.playable(code); if (r) { this.begin(session(this.fresh(), r.name, r.frames, code, false)); this.screens.show('run'); } }
  skipTour(): void {
    if (this.state !== 'tour') return;
    if (this.director.tour?.active) { this.director.skipTour(); this.skipped = true; this.wait = 1.5; } else this.wait = Math.min(this.wait, 0.05);
  }
  private action(a: 'retry' | 'skip' | 'menu' | 'camera' | 'mute' | 'confirm'): void {
    if (this.clip) return; const playing = this.state === 'run' || this.state === 'tour';
    if (a === 'mute') this.setMuted(!this.muted());
    else if (a === 'retry' && (playing || (this.state === 'invoice' && this.screens.current === 'invoice'))) this.retry();
    else if (a === 'menu' && (playing || (this.state === 'invoice' && this.screens.current === 'invoice'))) this.menu();
    else if (a === 'camera' && this.state === 'run') this.director.cycleView();
    else if (a === 'skip' && this.state === 'tour' && this.director.tour!.t > 0.5) this.skipTour();
  }
  private finish(): void {
    const s = this.s!, { sim } = s; if (s.encore) { this.endReplay(); return; } this.state = 'invoice'; this.hudOn = false; this.input.setEnabled(false);
    const replay = makeReplay(sim, s.name); if (!s.code) s.code = encodeReplay(replay);
    const best = prefs.own(classOf(sim.total))?.score ?? 0, isBest = s.mine && sim.total > best;
    const summary: RunSummary = { total: sim.total, damage: sim.damage, multiplier: sim.multiplier, stats: { ...sim.stats }, ledger: [...sim.ledger.values()], code: s.code, replay, isBest, best, mine: s.mine, name: s.name, still: this.still.score > 0 ? this.still.canvas.toDataURL('image/jpeg', 0.86) : undefined };
    this.lastSummary = summary; this.screens.show('invoice', { summary, ...(this.challenge ? { challenge: this.challenge } : {}) });
  }
  lastSummary: RunSummary | null = null;

  // ── Frame ────────────────────────────────────────────────────────────────────────────────────
  private loop = (): void => { if (this.frozen || this.raf) return; this.last = performance.now(); const f = (t: number) => { this.raf = requestAnimationFrame(f); const ms = t - this.last; this.last = t; if (ms <= 0) return; if (this.clip) return; if (this.state !== 'menu' && this.cityReady) this.engine.adapt(ms); this.frame(Math.min(0.1, ms / 1000)); }; this.raf = requestAnimationFrame(f); };

  /** One presentation frame of `dt` real seconds. */
  frame(dt: number): void {
    const { s } = this; if (!s && !this.cityReady) { if (this.hudDirty) { this.hudCtx.clearRect(0, 0, this.cssW, this.cssH); this.hudDirty = false; } return; } // the poster is up
    this.clock += dt; let sim: SimView, scale = 1, alpha = 0;
    if (s) {
      const film = s.film; film?.work(s.sim.step); scale = this.held(s.sim) ? 0 : film && !s.sim.doom && !settled(s.sim) ? film.speed(s.sim.step + s.alpha) : s.sim.timeScale; this.waited = scale ? 0 : this.waited + dt;
      if (!this.cityReady && s.sim.phase === 'entry' && dt * scale > 0) scale = Math.min(scale, Math.max(0, BLIND - s.sim.phaseTime + 2 * SIM_DT) / dt); // never overshoot the white
      advance(s, dt * scale, this.reader, film ? 9 : MAX_TICKS); this.events = s.sim.drain(); sim = s.sim; alpha = s.alpha;
    } else { const v = this.director.menuSpace === 'orbit' ? this.menuOrbit : this.menuCity, m = v as { time: number; step: number }; m.time = this.clock; m.step = Math.floor(this.clock * 60); if (v === this.menuOrbit) { const R = v.rocket; R.prev[2] = R.pos[2]; R.roll = this.clock * 0.05; } this.events = NONE; sim = v; }
    this.present(sim, this.events, alpha, dt, dt * scale, this.director);
    if (s) this.progressRun(s, dt);
    if (this.hudOn) this.drawHud(this.hudCtx, this.hud, sim, dt, this.cssW, this.cssH, this.director, false, s?.name ?? '');
    else if (this.hudDirty) { this.hudCtx.clearRect(0, 0, this.cssW, this.cssH); this.hudDirty = false; }
    if (this.blind && this.waited > 0.5) this.blackout();
    if (this.audio?.ctx.state === 'running') this.hear(this.audio.engine, this.audio.ctx.currentTime, sim, dt, scale, this.director);
    if (s && !this.spare && (sim.phase === 'settled' || (sim.phase === 'approach' && sim.phaseTime < 0.1))) this.stock(); // building the next city takes a moment: do it while everything is white, or lies still
    this.warm.tick();
  }
  /** Re-entry takes as long as it takes. */
  private blackout(): void {
    const c = this.hudCtx, w = this.cssW, h = this.cssH, u = Math.min(w, h) / 100; c.save(); c.globalAlpha = Math.min(1, (this.waited - 0.5) * 2); c.textAlign = 'center'; c.fillStyle = '#2b1a14'; this.hudDirty = true;
    c.font = `italic 900 ${6.4 * u}px "Barlow Condensed", "Arial Narrow", sans-serif`; c.fillText('COMMS BLACKOUT', w / 2, h * 0.52); c.font = `500 ${Math.max(12, 2.4 * u)}px "Barlow", Arial, sans-serif`; c.fillText('Normal during re-entry. The city is still being insured.', w / 2, h * 0.52 + 4.6 * u); c.restore();
  }
  private hudDirty = false;
  private reader = (): InputFrame => (this.autopilot && this.s ? this.autopilot(this.s.sim) : this.input.read());

  private present(sim: SimView, events: readonly SimEvent[], alpha: number, dt: number, simDt: number, dir: Director): void {
    this.time += simDt; const f = this.ctx, E = this.engine; f.sim = sim; f.alpha = alpha; f.dt = simDt; f.realDt = dt; f.time = this.time; f.phase = sim.phase; f.focus = dir.focus; f.quality = E.quality;
    if (dir.mode === 'menu' && this.dawn < 9) { this.dawn += dt; f.realDt = dt * smoothstep(0, 1.6, this.dawn); }
    const D = sim.doom ? this.doom : null, end = !!D && D.camera(f, f.camera); if (!end) dir.update(f, events); else dir.film = null;
    this.updateModules(f, events); if (dir.mode === 'menu') this.pickups.object.visible = false; dir.applyPost(E.post, f); this.applyFx(dir); f.realDt = dt; if (this.blind) E.post.whiteout = 1; if (dir.mode === 'menu' && this.dawn < 4) E.post.fade = 0; // no curtain: the poster was the first frame
    if (end) this.lastDays(D!, f); else if (sim.world === 'moon' || sim.tli > 0) E.post.fade = Math.max(E.post.fade, this.moon ? this.moon.transfer(f) : sim.world === 'moon' ? 1 : 0);
    if (events.length) for (const e of events) if (e.t === 'cell' || e.t === 'cluster' || e.t === 'explosion') { E.shadowDirty = true; break; }
    E.render(f); this.grabStill(sim, events, dt);
  }
  /** What shiny things see: black sky and a blue planet, or dusk over the city. */
  private mirrors: { orbit: THREE.Texture | null; city: THREE.Texture | null } = { orbit: null, city: null };
  /** One world at a time: orbit, city, Moon, or what is left of the planet. The rest is not even updated. */
  private updateModules(f: FrameCtx, events: readonly SimEvent[]): void {
    const world = worldOf(f.sim), D = this.doom, over = !!f.sim.doom && !!D, gone = over && D!.shot === 'space'; this.engine.scene.environment = (world === 'orbit' ? null : this.mirrors.city) ?? this.mirrors.orbit;
    for (const m of this.modules) { const on = m === D ? over : !gone && this.where.get(m)!.includes(world); m.object.visible = on; if (!on) continue; if (events.length) m.onEvents?.(events, f); m.update(f); }
    const lunar = world === 'moon' && !gone && this.moon;
    if (lunar) { const s = lunar.sun, day = s.day > 0.5; this.engine.relight(s); if (!this.moonLit || day !== this.moonDay) { this.moonDay = day; this.reflect(lunar.envMaps(f.renderer)[day ? 0 : 1]); } } else if (this.moonLit) this.engine.relight(null);
    this.moonLit = !!lunar;
  }
  /** The end of the world directs itself: its camera, its light, its cuts. */
  private lastDays(D: DoomModule, f: FrameCtx): void {
    const p = this.engine.post, space = D.shot === 'space'; p.flash = D.flash; p.space = space ? 1 : 0; p.bars = 1; p.rush = p.aperture = p.focus = p.whiteout = p.fade = 0; p.aberration = D.shake * 0.5; p.sharpWithin = 1e5; if (space) p.waves.length = 0; if (D.cut) p.cut = true;
    f.focus.copy(f.camera.position); if (!space) f.focus.addScaledVector(f.camera.getWorldDirection(AHEAD), 160).setY(20);
  }
  private moonDay = true;
  /** The ship mirrors where it is. rocket.ts takes over again as soon as a run is back in orbit. */
  private reflect(t: THREE.Texture): void { this.rocket.object.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m?.isMeshStandardMaterial) { m.envMap = t; m.envMapIntensity = 1; } }); }
  /** What the FX module wants from the lens and from the wet surfaces. */
  private applyFx(dir: Director): void {
    const p = this.engine.post, { flash, shake, distortions, blast } = this.fx; p.flash = flash * (dir.film && dir.mode === 'cinematic' ? 0.55 : 1); /* a replay stands closer than anyone should */ dir.tremor = shake * 0.8;
    for (let i = 0; i < distortions.length; i++) p.waves[i] = distortions[i];
    const hot = this.rocket.shimmer; if (hot.strength > 0 && this.rocket.object.visible) { let i = 0; while (i < p.waves.length && p.waves[i]?.strength > 0) i++; if (i < MAX_WAVES) p.waves[i] = hot; } // the air behind the engine
    setBlast(blast.pos, blast.color, blast.intensity);
  }

  private progressRun(s: Session, dt: number): void {
    const { sim } = s, D = this.director;
    if (this.state === 'run' && sim.phase === 'settled' && sim.doom) { this.wait += dt; if (this.wait > 2.4) this.finish(); } // nothing left to tour
    else if (this.state === 'run' && sim.phase === 'settled') { this.wait += dt; D.prepareTour(sim, 6); if (this.wait > 0.55) { D.startTour(sim); this.state = 'tour'; this.wait = 0.4; } }
    else if (this.state === 'invoice' && s.encore && settled(sim) && D.film && !D.tour && !sim.doom) { D.film = null; D.restOver(sim); }
    else if (this.state === 'tour' && !D.tour?.active) { this.wait -= dt; if (this.wait <= 0) this.finish(); }
  }

  private drawHud(ctx: CanvasRenderingContext2D, hud: Hud, sim: SimView, dt: number, w: number, h: number, dir: Director, clip: boolean, name: string): void {
    ctx.clearRect(0, 0, w, h); this.hudDirty = true;
    hud.draw(ctx, { sim, events: this.events, camera: this.engine.camera, mode: dir.mode, w, h, realDt: dt, time: this.clock, tour: dir.tour, touch: !clip && this.input.touch, clip, replay: !clip && !!this.s?.feed, playerName: name, inset: clip ? { t: 0, r: 0, b: 0, l: 0 } : this.inset });
  }
  private hear(a: AudioEngine, now: number, sim: SimView, dt: number, scale: number, dir: Director): void {
    const c = this.engine.camera.matrixWorld.elements; a.update({ sim, events: this.events, mode: dir.mode, screen: this.clip ? 'run' : this.screens.current, cam: { x: c[12], y: c[13], z: c[14], fx: -c[8], fy: -c[9], fz: -c[10] }, realDt: dt, timeScale: scale, tour: dir.tour }, now);
  }

  /** How much of what happens at q is in the picture: 0 = nothing, 1 = close by. */
  private inView(q: readonly number[]): number {
    const c = this.engine.camera, m = c.matrixWorldInverse.elements, P = c.projectionMatrix.elements, d = -(m[2] * q[0] + m[6] * q[1] + m[10] * q[2] + m[14]); if (d < 1) return 0;
    const x = (m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12]) * P[0] / d, y = (m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13]) * P[5] / d; return Math.abs(x) < 0.85 && Math.abs(y) < 0.85 ? Math.min(1, 250 / d) : 0;
  }
  /** Keep the most violent frame of the run for the invoice and the share card. */
  private grabStill(sim: SimView, events: readonly SimEvent[], dt: number): void {
    if (this.clip || sim.sinceImpact < 0 || this.state !== 'run') return; const S = this.still; S.at -= dt; this.heat *= Math.exp(-dt * 1.6);
    for (const e of events) this.heat += e.t === 'explosion' ? e.power * 1.2 * this.inView(e.pos) : e.t === 'cell' ? 0.12 * this.inView(e.pos) : e.t === 'cluster' ? Math.min(3, e.cells / 40) * this.inView(e.pos) : e.t === 'boom' ? 4 * this.inView(e.pos) : e.t === 'impact' ? 4 : 0;
    if (S.at > 0 || this.heat < Math.max(1.5, S.score * 1.15)) return;
    S.score = this.heat; S.at = 0.7; const c = S.canvas, w = 960, h = 540, asp = this.view.width / this.view.height, lit = asp < 1.2 ? 1 : 1 - this.engine.post.bars * Math.max(0, 1 - asp / 2.2) /* without the black bars, see post.ts */, k = Math.max(w / this.view.width, h / (this.view.height * lit)); if (c.width !== w) { c.width = w; c.height = h; }
    c.getContext('2d')!.drawImage(this.view, (w - this.view.width * k) / 2, (h - this.view.height * k) / 2, this.view.width * k, this.view.height * k);
  }

  // ── Settings ─────────────────────────────────────────────────────────────────────────────────
  private applyTier(): void { this.engine.setTier(settings.tier === 'auto' ? this.auto : settings.tier); this.ctx.quality = this.engine.quality; }
  setTier(t: QualityTier | 'auto'): void { settings.tier = t; this.applyTier(); }
  tier(): { chosen: QualityTier | 'auto'; actual: QualityTier } { return { chosen: settings.tier, actual: this.engine.quality.tier }; }
  setMuted(m: boolean): void { settings.muted = m; this.audio?.engine.setMuted(m); }
  muted(): boolean { return settings.muted; }
  name(): string { return settings.name; }
  setName(n: string): void { settings.name = n; }
  sign(code: string, name: string): string { const r = parse(code); return r ? encodeReplay({ ...r, name }) : code; }

  private unlockAudio(): void {
    const ctx = sound.unlock(); if (!ctx || this.audio) return;
    const engine = createAudio(ctx); engine.output.connect(ctx.destination); engine.setMuted(settings.muted); engine.reset(ctx.currentTime); this.audio = { ctx, engine };
  }

  // ── Clips ────────────────────────────────────────────────────────────────────────────────────
  /** Can this browser make a video at all? */
  canClip(): Promise<boolean> { return canExportClip().then((r) => r.video !== null, () => false); }
  makeClip(o: { code: string; name: string; format: 'wide' | 'tall'; onProgress(p: number): void; signal: AbortSignal }): Promise<Blob> {
    const tall = o.format === 'tall'; return exportClip(this.clipHost(), { code: o.code, name: o.name, w: tall ? 1080 : 1280, h: tall ? 1920 : 720, fps: 30, onProgress: o.onProgress, signal: o.signal });
  }

  clipHost(): ClipHost {
    return {
      begin: async (code, name, w, h, audio) => {
        const r = this.playable(code); if (!r) throw new Error('This crash is from another timeline (bad replay code).'); if (this.clip) throw new Error('Already rendering a clip.');
        if (!this.cityReady) { this.pace('hold'); await this.city; }
        if (this.audio) this.audio.engine.reset(this.audio.ctx.currentTime); await this.audio?.ctx.suspend().catch(() => {});
        const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; const k = Math.min(w, h) / 540;
        const film = await this.edit(r), hudCanvas = document.createElement('canvas'); hudCanvas.width = w; hudCanvas.height = h; const hudCtx = hudCanvas.getContext('2d')!; hudCtx.setTransform(k, 0, 0, k, 0, 0);
        if (audio) await loadAudioAssets(audio).catch(() => {}); const engine = audio ? createAudio(audio) : null; engine?.output.connect(audio!.destination); engine?.reset(0);
        const rig: ClipRig = { s: session(createSim(this.layout), name, r.frames, code, false), film, canvas, ctx: canvas.getContext('2d')!, hudCanvas, hudCtx, hud: createHud(), audio: engine, dir: new Director(this.engine.camera), k, keep: { s: this.s, state: this.state, tour: this.director.tour } };
        this.clip = rig; this.engine.setFixed({ w, h }); for (const m of this.modules) m.reset?.(); this.engine.chain.reset(); rig.dir.reset('chase'); rig.dir.film = film; this.time = 0; return film.seconds;
      },
      frame: (t, dt) => { const c = this.clip!; this.clipFrame(c, t, dt); return c.canvas; },
      end: () => this.endClip(),
    };
  }

  /** Advance visuals without drawing. */
  private settle(c: ClipRig, dt: number): void {
    const sim = c.s.sim, f = this.ctx, ev = sim.drain(); this.time += dt; f.sim = sim; f.alpha = 1; f.dt = f.realDt = dt; f.time = this.time; f.phase = sim.phase; f.focus = c.dir.focus; c.dir.update(f, ev);
    this.updateModules(f, ev);
  }

  /** Dry-run the replay and cut the film, a slice at a time. */
  private async edit(r: Replay): Promise<Film> {
    const film = new Film(this.layout, r.frames, true); while (!film.scout.work(24)) await breathe(); film.open();
    if (film.scout.lunar >= 0 || film.scout.doom >= 0) { this.pace('hold'); await this.loadExtras(); this.pace('flight'); } return film;
  }
  /** Fast-forward to a step, hidden by a cut. The modules still see every event, so holes, wrecks and smoke are where they should be. */
  private leap(c: ClipRig, to: number): void { const { sim } = c.s; if (to - sim.step > 30) c.hud.skip((to - sim.step) * SIM_DT); while (sim.step < to && !settled(sim)) { let k = 0; for (; k < 5 && sim.step < to && !settled(sim); k++) tick(c.s, null); this.settle(c, k * SIM_DT); } c.s.acc = c.s.alpha = 0; this.engine.post.cut = true; }

  private clipFrame(c: ClipRig, t: number, dt: number): void {
    const { sim } = c.s, over = () => settled(sim) && !sim.doom; this.clock += dt; let scale = 1;
    if (!c.dir.tour) {
      const to = sim.doom || settled(sim) ? -1 : c.film.skipTo(sim.step); if (to > sim.step) this.leap(c, to); if (over()) c.dir.startTour(sim, true); else { scale = sim.doom ? 1 : c.film.speed(sim.step + c.s.alpha); advance(c.s, dt * scale, null, 60); if (over()) c.dir.startTour(sim, true); }
    } else advance(c.s, dt, null, 60);
    this.events = sim.drain(); this.present(sim, this.events, c.s.alpha, dt, dt * Math.min(scale, 1.5), c.dir);
    this.drawHud(c.hudCtx, c.hud, sim, dt, c.canvas.width / c.k, c.canvas.height / c.k, c.dir, true, c.s.name);
    if (c.audio) this.hear(c.audio, t, sim, dt, scale, c.dir);
    c.ctx.drawImage(this.view, 0, 0, c.canvas.width, c.canvas.height); c.ctx.drawImage(c.hudCanvas, 0, 0);
  }

  private endClip(): void {
    const c = this.clip; if (!c) return; this.clip = null; c.film.dispose(); this.engine.setFixed(null); this.resize(); const K = c.keep;
    this.director.reset('menu'); this.engine.post.cut = true;
    if (!K.s) { c.s.sim.free(); for (const m of this.modules) m.reset?.(); this.time = 0; this.state = 'menu'; } // was in the menu or on the board
    else if (c.s.sim.phase === 'settled' && c.s.code === K.s.code) { K.s.sim.free(); c.s.mine = K.s.mine; c.s.name = K.s.name; this.s = c.s; this.state = K.state; if (!c.s.sim.doom) this.director.restOver(c.s.sim); } // the scene already shows this very crash
    else { // different crash, or cancelled half-way: replay ours at speed behind the invoice
      const again = session(createSim(this.layout), K.s.name, [...K.s.sim.frames], K.s.code, K.s.mine); K.s.sim.free(); c.s.sim.free(); for (const m of this.modules) m.reset?.(); this.time = 0; this.s = again; this.state = K.state; this.ctx.sim = again.sim;
      while (!settled(again.sim) && again.sim.step < again.feed!.length * INPUT_EVERY + 1200) { for (let i = 0; i < 8 && !settled(again.sim); i++) tick(again, null); this.settle({ ...c, s: again, dir: this.director }, 0.13); }
      if (!again.sim.doom) this.director.restOver(again.sim);
    }
    if (this.audio) { this.audio.engine.reset(this.audio.ctx.currentTime); void this.audio.ctx.resume(); }
    this.stock();
  }

  // ── Test hooks ───────────────────────────────────────────────────────────────────────────────
  freeze(on = true): void { this.frozen = on; this.pace('flight'); if (on) { cancelAnimationFrame(this.raf); this.raf = 0; } else this.loop(); }
  get screen(): ScreenId { return this.screens.current; }
  /** Zone-seeking pilot for tests and attract mode. */
  pilot(zone: string, o: { burn?: boolean; booms?: boolean } = {}): (sim: SimView) => InputFrame {
    const z = this.layout.zones.find((k) => k.id === zone) ?? this.layout.zones[0];
    return (sim) => {
      const R = sim.rocket, q7 = (v: number) => Math.max(-7, Math.min(7, Math.round(v)));
      if (sim.phase === 'approach') {
        const dx = z.x - R.pos[0], dy = 12 - R.pos[1], dz = z.z - R.pos[2], yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz)); let e = yaw - R.yaw; e -= Math.PI * 2 * Math.round(e / (Math.PI * 2));
        return { sx: q7(-e * 60), sy: q7((pitch - R.pitch) * 60), burn: o.burn ?? sim.phaseTime > 1.5, boom: false };
      }
      if (sim.sinceImpact >= 0) return { sx: 0, sy: 5, burn: false, boom: (o.booms ?? true) && sim.boomReady && sim.sinceImpact > 40 };
      return { sx: q7(-R.pos[0] * 0.2), sy: q7(-R.pos[1] * 0.2), burn: false, boom: false };
    };
  }
}
const NONE: SimEvent[] = [], AHEAD = new THREE.Vector3();
const all = (o: THREE.Object3D): Drawable[] => { const out: Drawable[] = []; o.traverse((x) => { if (isDrawable(x)) out.push(x); }); return out; }, under = (o: THREE.Object3D | null, top: THREE.Object3D): boolean => { for (; o; o = o.parent) if (o === top) return true; return false; };
/** From here on re-entry is a white screen (whiteoutAmount in render/space/util.ts). */
const BLIND = ENTRY.DURATION * 0.95;
/** One dropped file must not cost the Moon. */
const again = <T>(get: () => Promise<T>): Promise<T> => get().catch(() => new Promise<void>((ok) => setTimeout(ok, 1500)).then(get));
/** Fire and smoke are big pictures. The page's own way of loading them unpacks them on the main thread, a second in which nothing moves; here a worker does it. three's loader looks into its cache first. */
async function unpack(urls: string[]): Promise<void> {
  const got = await Promise.all(urls.map(async (u) => [u, await createImageBitmap(await (await fetch(u)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })] as const)).catch(() => []); // then the usual way
  THREE.Cache.enabled = got.length > 0; for (const [u, image] of got) THREE.Cache.add(`image:${u}`, Object.assign(image, { complete: true }));
}
/** three throws its reflection filters away with every map it has made. Keep one set, and the driver builds them once. */
function keepFilters(r: THREE.WebGLRenderer): void { const g = new THREE.PMREMGenerator(r); g.fromScene(new THREE.Scene(), 0.01, 0.1, 10, { size: 16 }).dispose(); }
interface ClipRig { s: Session; film: Film; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; hudCanvas: HTMLCanvasElement; hudCtx: CanvasRenderingContext2D; hud: Hud; audio: AudioEngine | null; dir: Director; k: number; keep: { s: Session | null; state: State; tour: unknown } }

/** Announces itself to the lobby twice: when a flight is possible, and (window.__ready) when the whole world is there. */
export async function createGame(root: HTMLElement, view: HTMLCanvasElement, hud: HTMLCanvasElement, lobby: Lobby, tier: QualityTier): Promise<void> {
  const g = new Game(root, view, hud, lobby); expose(g); lobby.attach(g); await g.load(tier);
}

/** Headless test API (tools/shot.mjs). In freeze mode the page only advances through step(). */
function expose(g: Game): void {
  const step = (dt = 1 / 60, n = 1) => { for (let i = 0; i < n; i++) g.frame(dt); return state(); };
  const state = () => ({ state: g.state, screen: g.screen, phase: g.s?.sim.phase, step: g.s?.sim.step, time: +(g.s?.sim.time ?? 0).toFixed(2), sinceImpact: g.s?.sim.sinceImpact, total: g.s?.sim.total, mode: g.director.mode, tier: g.engine.quality.tier, ...g.engine.stats, bodies: g.s?.sim.bodies.length });
  Object.assign(window, { __rud: {
    game: g, state, step, freeze: (on = true) => g.freeze(on),
    /** Fly at a zone by itself. */
    autopilot(zone = 'downtown', o = {}) { g.autopilot = g.pilot(zone, o); g.start(); return state(); },
    /** Load the Moon and the doom sequence now. */
    extras: () => g.loadExtras(),
    /** Fly a recorded run: live = with the camera a player would have had, otherwise the edited replay. */
    play(code: string, live = true) { if (live) g.fly(code); else g.watch({ code, name: 'TEST', score: 0 }); return state(); },
    /** Shot list of the film being shown. */
    film: () => { const f = g.s?.film ?? null; return f && f.cuts.map((c) => `${c.from}-${c.to} hit ${c.hit} ${c.m?.kind ?? ''} [${c.kinds.join(' ')}]`).join('\n'); },
    /** Step cheaply (no drawing) until a predicate or phase, then draw one frame. */
    until(p: Phase | ((s: SimView) => boolean), dt = 1 / 30, max = 4000) { const ok = typeof p === 'string' ? (s: SimView) => s.phase === p : p, render = g.engine.render.bind(g.engine); g.engine.render = () => {}; try { for (let i = 0; i < max && g.s && !ok(g.s.sim); i++) g.frame(dt); } finally { g.engine.render = render; } g.frame(dt); g.frame(dt); return state(); },
    /** Park the camera anywhere for a beauty shot. */
    shot(p: [number, number, number], l: [number, number, number], fov = 50) { const c = g.engine.camera, D = g.director, up = D.update.bind(D); D.update = (f) => { c.position.set(...p); c.up.set(0, 1, 0); c.lookAt(...l); c.fov = fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); D.focus.set(...l); void f; }; g.engine.post.cut = true; g.frame(1 / 60); g.frame(1 / 60); D.update = up; return state(); },
    /** Contact sheet of n frames `every` seconds apart, over the page. */
    sheet(n: number, every: number, cols = 4, dt = 1 / 30) {
      const s = (document.getElementById('sheet') ?? document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'sheet' }))) as HTMLCanvasElement; const w = innerWidth / cols, h = (w * innerHeight) / innerWidth; s.width = innerWidth; s.height = Math.ceil(h * Math.ceil(n / cols)); s.style.cssText = 'position:fixed;inset:0;z-index:999';
      const x = s.getContext('2d')!, view = g.engine.canvas, hud = document.getElementById('hud') as HTMLCanvasElement, log: string[] = [], render = g.engine.render.bind(g.engine);
      if (cols > 1) g.engine.setFixed({ w: Math.round(w * 1.25), h: Math.round(h * 1.25) }); // no point shading pixels a thumbnail throws away
      for (let i = 0; i < n; i++) { g.engine.render = () => {}; const k = Math.max(1, Math.round(every / dt)); for (let j = 0; j < k - 2; j++) g.frame(dt); g.engine.render = render; g.frame(dt); if (k > 1) g.frame(dt); const X = (i % cols) * w, Y = Math.floor(i / cols) * h; x.drawImage(view, X, Y, w - 1, h - 1); x.drawImage(hud, X, Y, w - 1, h - 1); log.push(`${g.s?.sim.phase ?? ''}/${g.director.mode}`); }
      if (cols > 1) g.engine.setFixed(null); return log.join(' ');
    },
    /** Contact sheet of an exported clip, one frame every `every` seconds: the real pipeline without the encoder. */
    async clipSheet(code: string, tall = false, every = 1.2, cols = tall ? 8 : 4) {
      const H = g.clipHost(), w = tall ? 540 : 960, h = tall ? 960 : 540, secs = await H.begin(code, 'TEST', w, h, null), n = Math.ceil(secs / every), W = innerWidth / cols, K = (W * h) / w, s = document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'sheet' })), x = s.getContext('2d')!, render = g.engine.render.bind(g.engine), log: string[] = [];
      s.width = innerWidth; s.height = Math.ceil(K * Math.ceil(n / cols)); s.style.cssText = 'position:fixed;inset:0;z-index:999';
      for (let i = 0, k = 0; k < n; i++) { const t = i / 30, show = t >= k * every, soon = show || (i + 1) / 30 >= k * every; g.engine.render = soon ? render : () => {}; const c = H.frame(t, 1 / 30); if (show) { x.drawImage(c, (k % cols) * W, Math.floor(k / cols) * K, W - 1, K - 1); log.push(`${t.toFixed(1)} ${g.clip?.dir.tour ? 'tour' : g.clip?.film.label}`); k++; } }
      g.engine.render = render; H.end(); return `${secs.toFixed(1)} s: ${log.join(' | ')}`;
    },
    unsheet() { document.getElementById('sheet')?.remove(); },
    /** Draw calls and triangles per module (including its shadow pass), dearest first. */
    cost() {
      const E = g.engine, mods = g.engine.scene.children.filter((o) => !(o as THREE.Light).isLight && o !== E.sun.target), was = mods.map((o) => o.visible), rows: string[] = [];
      const hide = (keep: THREE.Object3D | null) => mods.forEach((o, i) => { o.visible = o === keep && was[i]; }), draw = () => { E.shadowDirty = true; E.render((g as unknown as { ctx: FrameCtx }).ctx); return { ...E.stats }; };
      hide(null); const zero = draw(); mods.forEach((o, i) => { if (!was[i]) return; hide(o); const c = draw(); rows.push(`${String(c.triangles - zero.triangles).padStart(8)} tris ${String(c.calls - zero.calls).padStart(4)} calls  ${o.name || `#${i}`}`); });
      mods.forEach((o, i) => { o.visible = was[i]; }); return rows.sort().reverse().join('\n');
    },
  } });
}
