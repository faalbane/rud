/** Wires everything together: loading, the run state machine, replays, the clip renderer and the test hooks. */
import * as THREE from 'three';
import { INPUT_EVERY, SIM_DT } from './config.ts';
import type { AudioEngine, ClipHost, GameHost, Hud, RunSummary, ScreenId } from './contracts.ts';
import type { CameraMode, InputFrame, Phase, QualityTier, Replay, SimEvent, SimView } from './types.ts';
import { buildCity } from './sim/city.ts';
import { createSim, initPhysics, type RecordingSim } from './sim/sim.ts';
import { decodeReplay, encodeReplay, makeReplay, replayInput } from './sim/replay.ts';
import { loadModels } from './render/models/index.ts';
import { createStructures } from './render/city/structures.ts';
import { createGround, setBlast } from './render/city/ground.ts';
import { createWater } from './render/city/water.ts';
import { createTerrain } from './render/city/terrain.ts';
import { createTraffic } from './render/city/traffic.ts';
import { createProps } from './render/city/props.ts';
import { createSky, makeEnvMap } from './render/space/sky.ts';
import { createOrbit } from './render/space/orbit.ts';
import { createClouds } from './render/space/clouds.ts';
import { createRocket } from './render/space/rocket.ts';
import { createPickups } from './render/space/pickups.ts';
import { createFx } from './render/fx/index.ts';
import { createHud } from './ui/hud.ts';
import { createInput } from './ui/input.ts';
import { createScreens } from './ui/screens.ts';
import { loadFonts } from './ui/fonts.ts';
import { createAudio, loadAudioAssets } from './audio/engine.ts';
import { exportClip } from './clip/export.ts';
import { spaceReady } from './render/space/util.ts';
import { createLeaderboard } from './net/leaderboard.ts';
import { CLIP_TOUR, Director } from './render/director.ts';
import { Engine } from './render/engine.ts';
import type { FrameCtx, RenderModule } from './render/module.ts';
import { detectTier, lowerTier } from './render/quality.ts';

type Challenge = { name: string; score: number; code: string };
type State = 'boot' | 'menu' | 'run' | 'tour' | 'invoice' | 'clip';
const NEUTRAL: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
/** Longest stretch of simulated time one frame may owe before the game slows down instead of spiralling. */
const MAX_TICKS = 5;

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('rud.' + k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set(k: string, v: unknown): void { try { localStorage.setItem('rud.' + k, JSON.stringify(v)); } catch { /* private mode: play on */ } },
};

/** One playthrough: a sim plus where its inputs come from. */
interface Session {
  sim: RecordingSim;
  /** Recorded inputs to play back; null = live player. */
  feed: InputFrame[] | null;
  input: InputFrame; acc: number; alpha: number; name: string; code: string; mine: boolean;
}
const session = (sim: RecordingSim, name: string, feed: InputFrame[] | null = null, code = '', mine = true): Session => ({ sim, feed, input: NEUTRAL, acc: 0, alpha: 0, name, code, mine });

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

/** Edit decision list for a clip, from a dry run of the replay. */
interface ClipPlan { from: number; to: number; speed: Float32Array; seconds: number }
const CLIP = { lead: 2.8, crash: 6.2, tail: 0.35, maxSpeed: 2.6 } as const;

class Game implements GameHost {
  state: State = 'boot';
  readonly board = createLeaderboard();
  engine!: Engine; director!: Director; s: Session | null = null;
  readonly layout = buildCity();
  private modules: RenderModule[] = []; private city = new Set<RenderModule>(); private pickups!: RenderModule; private fx!: ReturnType<typeof createFx>;
  private hud!: Hud; private hudCtx: CanvasRenderingContext2D; private input!: ReturnType<typeof createInput>; private screens!: ReturnType<typeof createScreens>;
  private audio: { ctx: AudioContext; engine: AudioEngine } | null = null; private spare: RecordingSim | null = null;
  private time = 0; private clock = 0; private last = 0; private frozen = false; private raf = 0; private wait = 0; private skipped = false; private hudOn = false;
  private events: SimEvent[] = []; private ctx!: FrameCtx; private menuCity!: SimView; private menuOrbit!: SimView;
  private still: { score: number; canvas: HTMLCanvasElement; at: number } = { score: 0, canvas: document.createElement('canvas'), at: 0 }; private heat = 0;
  private muted_ = store.get('muted', false); private tierChoice = store.get<QualityTier | 'auto'>('tier', 'auto'); private clip: ClipRig | null = null;
  private inset = { t: 0, r: 0, b: 0, l: 0 }; private cssW = 1; private cssH = 1; private challenge: Challenge | null = null;
  autopilot: ((sim: SimView) => InputFrame) | null = null;

  constructor(private root: HTMLElement, private view: HTMLCanvasElement, private hudCanvas: HTMLCanvasElement) { this.hudCtx = hudCanvas.getContext('2d')!; }

  // ── Loading ──────────────────────────────────────────────────────────────────────────────────
  async load(report: (p: number, label: string) => void): Promise<void> {
    const q = new URLSearchParams(location.search), forced = q.get('q') as QualityTier | null, breathe = () => new Promise<void>((ok) => setTimeout(ok));
    this.frozen = q.has('freeze');
    report(0.04, 'Fuelling'); let auto = detectTier();
    try { if (sessionStorage.getItem('rud.lost')) { auto = lowerTier(auto); sessionStorage.removeItem('rud.lost'); } } catch { /* no storage */ }
    this.auto = auto; const tier = forced ?? (this.tierChoice === 'auto' ? auto : this.tierChoice);
    this.engine = new Engine(this.view, tier); this.director = new Director(this.engine.camera);
    this.engine.onLost = () => this.lost(); this.engine.onRestored = () => location.reload();
    this.input = createInput(this.root); this.screens = createScreens(this.root.querySelector<HTMLElement>('#ui')!, this); this.hud = createHud();
    this.resize(); addEventListener('resize', () => this.resize()); addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    const [models] = await Promise.all([loadModels((p) => report(0.06 + p * 0.34, 'Loading payload')), initPhysics(), loadFonts()]);
    const { layout: L, engine: E } = this, Q = E.quality;
    report(0.42, 'Bribing inspectors'); E.scene.environment = makeEnvMap(E.renderer); await breathe();
    const fx = (this.fx = createFx(L, models, Q, E.renderer)); await fx.preload().catch(() => fx.preload()); // one dropped image must not ground the flight
    const make: (() => RenderModule)[] = [() => createSky(L, Q), () => createTerrain(L, Q), () => createGround(L, Q), () => createWater(L, Q), () => createStructures(L, models, Q), () => createTraffic(L, models, Q), () => createProps(L, models, Q), () => createOrbit(L, models, Q), () => createClouds(Q), () => createRocket(models, Q), () => (this.pickups = createPickups(L, Q)), () => fx];
    for (let i = 0; i < make.length; i++) { report(0.44 + (0.26 * i) / make.length, 'Evacuating the city'); await breathe(); const m = make[i](); if (i >= 1 && i <= 6) this.city.add(m); this.modules.push(m); E.add(m); }
    this.spare = createSim(L); this.makeMenuViews(this.spare); await breathe();
    this.ctx = { sim: this.menuCity, alpha: 0, dt: 0, realDt: 0, time: 0, camera: E.camera, renderer: E.renderer, quality: Q, phase: 'approach', focus: this.director.focus };
    for (const m of this.modules) { m.reset?.(); m.update(this.ctx); }
    await spaceReady().catch(() => {}); // planet textures: uploading them mid-flight would hitch
    report(0.72, 'Compiling excuses'); fx.prime(E.camera); await E.warmup(this.ctx, (p) => report(0.72 + p * 0.27, 'Compiling excuses')); fx.reset();

    this.input.onAction((a) => this.action(a));
    for (const t of ['pointerdown', 'keydown', 'touchend']) addEventListener(t, () => this.unlockAudio(), { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(this.raf); this.raf = 0; void this.audio?.ctx.suspend(); } else { void this.audio?.ctx.resume(); this.loop(); } });
    addEventListener('hashchange', () => this.route());
    addEventListener('rud:ui', (e) => { this.unlockAudio(); this.audio?.engine.ui((e as CustomEvent).detail); }); // screens announce, the game plays
    report(1, 'Ready'); void loadAudioAssets().catch(() => {}); // sound arrives while the menu is up; createAudio retries if this fails
    if (!this.route()) this.menu();
    this.loop();
  }
  private auto: QualityTier = 'medium';
  /** The crash this page was opened with (#r=...): the menu keeps daring you to beat it. */
  private linked: Challenge | null = null;

  /** #r=<code> plays that crash, #board opens the leaderboard. */
  private route(): boolean {
    const h = location.hash; if (h === '#board') { this.menu(); this.screens.show('board'); return true; }
    const m = /^#r=([^&]+)/.exec(h); if (!m) return false;
    const code = m[1], r = parse(code); if (!r) return false; this.linked = { code, name: r.name, score: r.score }; this.watch(this.linked); return true;
  }

  private lost(): void { cancelAnimationFrame(this.raf); this.raf = 0; try { sessionStorage.setItem('rud.lost', '1'); } catch { /* fine */ } this.screens.fatal('The graphics driver took the rest of the day off. Reloading.'); setTimeout(() => location.reload(), 4000); }

  /** The menu needs a living city (phase 'approach') and a quiet orbit without running a sim: thin views over a pristine one. */
  private makeMenuViews(sim: SimView): void {
    const { layout, multiplier, damage, total, ledger, boomMeter, boomReady, boomsUsed, cellAlive, cellCluster, clusters, bodies, vehicleAwake, vehicleWrecked, propGone, pickupTaken, satelliteHit, airborneHit, stats } = sim;
    const base = { layout, step: 0, time: 0, phaseTime: 20, sinceImpact: -1, timeScale: 1, multiplier, damage, total, ledger, boomMeter, boomReady, boomsUsed, cellAlive, cellCluster, clusters, bodies, vehicleAwake, vehicleWrecked, propGone, pickupTaken, satelliteHit, airborneHit, stats };
    const rocket = (p: [number, number, number]) => ({ pos: p, prev: [...p] as [number, number, number], vel: [0, 0, -900] as [number, number, number], quat: [0, 0, 0, 1] as [number, number, number, number], prevQuat: [0, 0, 0, 1] as [number, number, number, number], yaw: 0, pitch: 0, roll: 0, speed: 900, fuel: 1, burning: false, heat: 0, altKm: 400, wrecked: false, live: true });
    this.menuCity = { ...base, phase: 'approach' as Phase, rocket: rocket([0, 6000, 14000]) }; this.menuOrbit = { ...base, phase: 'orbit' as Phase, rocket: rocket([0, 0, 0]) };
  }

  resize(): void {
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
    this.time = 0; this.events = []; this.wait = 0; this.skipped = false; this.heat = 0; this.still.score = 0;
  }
  private begin(s: Session): void {
    this.s?.sim.free(); this.s = s; this.resetWorld('chase'); this.state = 'run'; this.hudOn = true; this.input.read(); this.input.setEnabled(!s.feed);
    if (this.tierChoice === 'auto' && this.engine.governor.overloaded) { this.auto = lowerTier(this.engine.quality.tier); this.applyTier(); }
    this.stock();
  }
  start(): void { this.unlockAudio(); this.begin(session(this.fresh(), this.name() || 'ANON')); this.screens.show('run', this.challenge ? { challenge: this.challenge } : undefined); }
  retry(): void { if (this.state === 'boot' || this.clip) return; this.start(); }
  menu(): void {
    if (this.clip) return; this.s?.sim.free(); this.s = null; this.challenge = this.linked; this.resetWorld('menu'); this.state = 'menu'; this.hudOn = false; this.input.setEnabled(false); this.screens.show('menu', { challenge: this.linked ?? undefined });
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }
  watch(e: Challenge): void {
    const r = parse(e.code); if (!r || this.clip) return; this.unlockAudio(); this.challenge = { name: e.name, score: e.score, code: e.code };
    this.begin(session(this.fresh(), e.name, r.frames, e.code, false)); this.screens.show('replay', { challenge: this.challenge });
  }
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
    const s = this.s!, { sim } = s; this.state = 'invoice'; this.hudOn = false; this.input.setEnabled(false);
    const replay = makeReplay(sim, s.name); if (!s.code) s.code = encodeReplay(replay);
    const isBest = s.mine && sim.total > this.best(); if (isBest) store.set('best', sim.total);
    const summary: RunSummary = { total: sim.total, damage: sim.damage, multiplier: sim.multiplier, stats: { ...sim.stats }, ledger: [...sim.ledger.values()], code: s.code, replay, isBest, mine: s.mine, name: s.name, still: this.still.score > 0 ? this.still.canvas.toDataURL('image/jpeg', 0.86) : undefined };
    this.lastSummary = summary; this.screens.show('invoice', { summary, ...(this.challenge ? { challenge: this.challenge } : {}) });
  }
  lastSummary: RunSummary | null = null;

  // ── Frame ────────────────────────────────────────────────────────────────────────────────────
  private loop = (): void => { if (this.frozen || this.raf) return; this.last = performance.now(); const f = (t: number) => { this.raf = requestAnimationFrame(f); const ms = t - this.last; this.last = t; if (ms <= 0) return; if (this.clip) return; if (this.state !== 'menu') this.engine.adapt(ms); this.frame(Math.min(0.1, ms / 1000)); }; this.raf = requestAnimationFrame(f); };

  /** One presentation frame of `dt` real seconds. */
  frame(dt: number): void {
    const { s } = this; this.clock += dt; let sim: SimView, scale = 1, alpha = 0;
    if (s) {
      scale = s.sim.timeScale; advance(s, dt * scale, this.reader); this.events = s.sim.drain(); sim = s.sim; alpha = s.alpha;
    } else { const v = this.director.menuSpace === 'orbit' ? this.menuOrbit : this.menuCity, m = v as { time: number; step: number }; m.time = this.clock; m.step = Math.floor(this.clock * 60); if (v === this.menuOrbit) { const R = v.rocket; R.prev[2] = R.pos[2]; R.roll = this.clock * 0.05; } this.events = NONE; sim = v; }
    this.present(sim, this.events, alpha, dt, dt * scale, this.director);
    if (s) this.progressRun(s, dt);
    if (this.hudOn) this.drawHud(this.hudCtx, this.hud, sim, dt, this.cssW, this.cssH, this.director, false, s?.name ?? '');
    else if (this.hudDirty) { this.hudCtx.clearRect(0, 0, this.cssW, this.cssH); this.hudDirty = false; }
    if (this.audio?.ctx.state === 'running') this.hear(this.audio.engine, this.audio.ctx.currentTime, sim, dt, scale, this.director);
  }
  private hudDirty = false;
  private reader = (): InputFrame => (this.autopilot && this.s ? this.autopilot(this.s.sim) : this.input.read());

  private present(sim: SimView, events: readonly SimEvent[], alpha: number, dt: number, simDt: number, dir: Director): void {
    this.time += simDt; const f = this.ctx, E = this.engine; f.sim = sim; f.alpha = alpha; f.dt = simDt; f.realDt = dt; f.time = this.time; f.phase = sim.phase; f.focus = dir.focus; f.quality = E.quality;
    dir.update(f, events); this.updateModules(f, events); if (dir.mode === 'menu') this.pickups.object.visible = false;
    dir.applyPost(E.post, f); this.applyFx(dir);
    if (events.length) for (const e of events) if (e.t === 'cell' || e.t === 'cluster' || e.t === 'explosion') { E.shadowDirty = true; break; }
    E.render(f); this.grabStill(sim, events, dt);
  }
  /** The city does not exist yet up in orbit: skip it entirely until the whiteout hides the swap. */
  private updateModules(f: FrameCtx, events: readonly SimEvent[]): void {
    const space = f.phase === 'orbit' || f.phase === 'entry';
    for (const m of this.modules) { if (this.city.has(m)) { m.object.visible = !space; if (space) continue; } else if (m === this.pickups) m.object.visible = true; if (events.length) m.onEvents?.(events, f); m.update(f); }
  }
  /** What the FX module wants from the lens and from the wet surfaces. */
  private applyFx(dir: Director): void {
    const p = this.engine.post, { flash, shake, distortions, blast } = this.fx; p.flash = flash; dir.tremor = shake * 0.8;
    for (let i = 0; i < distortions.length; i++) p.waves[i] = distortions[i];
    setBlast(blast.pos, blast.color, blast.intensity);
  }

  private progressRun(s: Session, dt: number): void {
    const { sim } = s, D = this.director;
    if (this.state === 'run' && sim.phase === 'settled') { this.wait += dt; if (this.wait > 0.55) { D.startTour(sim); this.state = 'tour'; this.wait = 0.4; } }
    else if (this.state === 'tour' && !D.tour?.active) { this.wait -= dt; if (this.wait <= 0) this.finish(); }
  }

  private drawHud(ctx: CanvasRenderingContext2D, hud: Hud, sim: SimView, dt: number, w: number, h: number, dir: Director, clip: boolean, name: string): void {
    ctx.clearRect(0, 0, w, h); this.hudDirty = true;
    hud.draw(ctx, { sim, events: this.events, camera: this.engine.camera, mode: dir.mode, w, h, realDt: dt, time: this.clock, tour: dir.tour, touch: !clip && this.input.touch, clip, replay: !clip && !!this.s?.feed, playerName: name, best: this.best(), inset: clip ? { t: 0, r: 0, b: 0, l: 0 } : this.inset });
  }
  private hear(a: AudioEngine, now: number, sim: SimView, dt: number, scale: number, dir: Director): void {
    const c = this.engine.camera.matrixWorld.elements; a.update({ sim, events: this.events, mode: dir.mode, screen: this.clip ? 'run' : this.screens.current, cam: { x: c[12], y: c[13], z: c[14], fx: -c[8], fy: -c[9], fz: -c[10] }, realDt: dt, timeScale: scale, tour: dir.tour }, now);
  }

  /** Keep the most violent frame of the run for the invoice and the share card. */
  private grabStill(sim: SimView, events: readonly SimEvent[], dt: number): void {
    if (this.clip || sim.sinceImpact < 0 || this.state !== 'run') return; const S = this.still; S.at -= dt; this.heat *= Math.exp(-dt * 1.6);
    for (const e of events) this.heat += e.t === 'explosion' ? e.power * 1.2 : e.t === 'cell' ? 0.12 : e.t === 'cluster' ? Math.min(3, e.cells / 40) : e.t === 'impact' || e.t === 'boom' ? 4 : 0;
    if (S.at > 0 || this.heat < Math.max(1.5, S.score * 1.15)) return;
    S.score = this.heat; S.at = 0.7; const c = S.canvas, w = 960, h = 540, k = Math.max(w / this.view.width, h / this.view.height); if (c.width !== w) { c.width = w; c.height = h; }
    c.getContext('2d')!.drawImage(this.view, (w - this.view.width * k) / 2, (h - this.view.height * k) / 2, this.view.width * k, this.view.height * k);
  }

  // ── Settings ─────────────────────────────────────────────────────────────────────────────────
  private applyTier(): void { this.engine.setTier(this.tierChoice === 'auto' ? this.auto : this.tierChoice); this.ctx.quality = this.engine.quality; }
  setTier(t: QualityTier | 'auto'): void { this.tierChoice = t; store.set('tier', t); this.applyTier(); }
  tier(): { chosen: QualityTier | 'auto'; actual: QualityTier } { return { chosen: this.tierChoice, actual: this.engine.quality.tier }; }
  setMuted(m: boolean): void { this.muted_ = m; store.set('muted', m); this.audio?.engine.setMuted(m); }
  muted(): boolean { return this.muted_; }
  name(): string { return store.get('name', ''); }
  setName(n: string): void { store.set('name', n); }
  best(): number { return store.get('best', 0); }

  /** Browsers only allow sound after a gesture; iOS also needs a resume after every interruption. */
  private unlockAudio(): void {
    if (!this.audio) {
      if (!navigator.userActivation?.hasBeenActive && navigator.userActivation) return;
      try { const ctx = new AudioContext({ latencyHint: 'interactive' }), engine = createAudio(ctx); engine.output.connect(ctx.destination); engine.setMuted(this.muted_); engine.reset(ctx.currentTime); this.audio = { ctx, engine }; } catch { return; }
    }
    if (this.audio.ctx.state !== 'running') void this.audio.ctx.resume();
  }

  // ── Clips ────────────────────────────────────────────────────────────────────────────────────
  makeClip(o: { code: string; name: string; format: 'wide' | 'tall'; onProgress(p: number): void; signal: AbortSignal }): Promise<Blob> {
    const tall = o.format === 'tall'; return exportClip(this.clipHost(), { code: o.code, name: o.name, w: tall ? 1080 : 1280, h: tall ? 1920 : 720, fps: 30, onProgress: o.onProgress, signal: o.signal });
  }

  clipHost(): ClipHost {
    return {
      begin: async (code, name, w, h, audio) => {
        const r = parse(code); if (!r) throw new Error('This crash is from another timeline (bad replay code).'); if (this.clip) throw new Error('Already rendering a clip.');
        if (this.audio) this.audio.engine.reset(this.audio.ctx.currentTime); await this.audio?.ctx.suspend().catch(() => {});
        const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; const k = Math.min(w, h) / 540;
        const plan = await this.planClip(r), hudCanvas = document.createElement('canvas'); hudCanvas.width = w; hudCanvas.height = h; const hudCtx = hudCanvas.getContext('2d')!; hudCtx.setTransform(k, 0, 0, k, 0, 0);
        if (audio) await loadAudioAssets(audio).catch(() => {}); const engine = audio ? createAudio(audio) : null; engine?.output.connect(audio!.destination); engine?.reset(0);
        const rig: ClipRig = { s: session(createSim(this.layout), name, r.frames, code, false), plan, canvas, ctx: canvas.getContext('2d')!, hudCanvas, hudCtx, hud: createHud(), audio: engine, dir: new Director(this.engine.camera), k, keep: { s: this.s, state: this.state, tour: this.director.tour }, wait: 0 };
        this.clip = rig; this.engine.setFixed({ w, h }); for (const m of this.modules) m.reset?.(); this.engine.chain.reset(); rig.dir.reset('chase'); this.time = 0;
        // Silent fast-forward to the opening frame; modules still see the events so orbit damage and pickups are right.
        while (rig.s.sim.step < plan.from) { for (let i = 0; i < 4 && rig.s.sim.step < plan.from; i++) tick(rig.s, null); this.settle(rig, 1 / 15); }
        this.engine.post.cut = true; return plan.seconds;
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

  /** Dry-run the replay: where to start, which stretches to speed up, when to cut to the tally. */
  private async planClip(r: Replay): Promise<ClipPlan> {
    const sim = createSim(this.layout), s = session(sim, r.name, r.frames), scale: number[] = [], heat: number[] = []; let impact = -1, acc = 0, slice = performance.now();
    while (sim.phase !== 'settled' && sim.step < r.steps + 1200) {
      const ts = sim.timeScale; tick(s, null); let h = 0; for (const e of sim.drain()) if (e.t === 'damage') h += Math.sqrt(e.add); else if (e.t === 'explosion') h += e.power * 1500; else if (e.t === 'boom') h += 9000;
      if (impact < 0 && sim.sinceImpact >= 0) impact = scale.length; scale.push(ts); heat.push(h);
      if (performance.now() - slice > 40) { await new Promise((ok) => setTimeout(ok)); slice = performance.now(); }
    }
    sim.free(); if (impact < 0) impact = Math.max(0, scale.length - 60);
    let from = impact; for (acc = 0; from > 0 && acc < CLIP.lead; from--) acc += SIM_DT / scale[from - 1];
    // Activity envelope: half-second attack ahead of the action, slow release after it.
    const n = scale.length, act = new Float32Array(n); let e = 0; for (let i = 0; i < n; i++) { e = Math.max(e * 0.975, heat[i]); act[i] = e; } e = 0; for (let i = n - 1; i >= 0; i--) { e = Math.max(e * 0.93, heat[i]); act[i] = Math.max(act[i], e); }
    const sorted = [...act.subarray(impact)].sort((a, b) => a - b), ref = sorted[Math.floor(sorted.length * 0.75)] || 1, speed = new Float32Array(n).fill(1), length = (to: number) => { let t = 0; for (let i = impact; i < to; i++) t += SIM_DT / (scale[i] * speed[i]); return t; };
    for (let mx = 1; mx <= CLIP.maxSpeed && length(n) > CLIP.crash; mx += 0.1) for (let i = impact; i < n; i++) speed[i] = 1 + (mx - 1) * (1 - Math.min(1, act[i] / ref)) * Math.min(1, (i - impact) / 90);
    let to = n; while (to > impact + 120 && length(to) > CLIP.crash + 0.9) to--;
    return { from, to, speed, seconds: acc + length(to) + (to === n ? CLIP.tail : 0) + CLIP_TOUR.seconds };
  }

  private clipFrame(c: ClipRig, t: number, dt: number): void {
    const sim = c.s.sim; let scale = sim.timeScale; this.clock += dt;
    if (!c.dir.tour) {
      const i = Math.min(sim.step, c.plan.speed.length - 1); scale *= sim.phase === 'settled' ? 1 : c.plan.speed[i]; advance(c.s, dt * scale, null, 60);
      if (sim.phase === 'settled') c.wait += dt;
      else if (sim.step >= c.plan.to && c.plan.to < c.plan.speed.length) { while (!settled(sim)) { for (let k = 0; k < 6 && !settled(sim); k++) tick(c.s, null); this.settle(c, 0.1); } c.wait = CLIP.tail; c.dir.cut = true; } // hidden by the cut to the tally
      if (sim.phase === 'settled' && c.wait >= CLIP.tail - 1e-6) c.dir.startTour(sim, true);
    } else advance(c.s, dt, null, 60);
    this.events = sim.drain(); this.present(sim, this.events, c.s.alpha, dt, dt * Math.min(scale, 1.5), c.dir);
    this.drawHud(c.hudCtx, c.hud, sim, dt, c.canvas.width / c.k, c.canvas.height / c.k, c.dir, true, c.s.name);
    if (c.audio) this.hear(c.audio, t, sim, dt, scale, c.dir);
    c.ctx.drawImage(this.view, 0, 0, c.canvas.width, c.canvas.height); c.ctx.drawImage(c.hudCanvas, 0, 0);
  }

  private endClip(): void {
    const c = this.clip; if (!c) return; this.clip = null; this.engine.setFixed(null); this.resize(); const K = c.keep;
    this.director.reset('menu'); this.engine.post.cut = true;
    if (!K.s) { c.s.sim.free(); for (const m of this.modules) m.reset?.(); this.time = 0; this.state = 'menu'; } // was in the menu or on the board
    else if (c.s.sim.phase === 'settled' && c.s.code === K.s.code) { K.s.sim.free(); c.s.mine = K.s.mine; c.s.name = K.s.name; this.s = c.s; this.state = K.state; this.director.restOver(c.s.sim); } // the scene already shows this very crash
    else { // different crash, or cancelled half-way: replay ours at speed behind the invoice
      const again = session(createSim(this.layout), K.s.name, [...K.s.sim.frames], K.s.code, K.s.mine); K.s.sim.free(); c.s.sim.free(); for (const m of this.modules) m.reset?.(); this.time = 0; this.s = again; this.state = K.state; this.ctx.sim = again.sim;
      while (!settled(again.sim) && again.sim.step < again.feed!.length * INPUT_EVERY + 1200) { for (let i = 0; i < 8 && !settled(again.sim); i++) tick(again, null); this.settle({ ...c, s: again, dir: this.director }, 0.13); }
      this.director.restOver(again.sim);
    }
    if (this.audio) { this.audio.engine.reset(this.audio.ctx.currentTime); void this.audio.ctx.resume(); }
    this.stock();
  }

  // ── Test hooks ───────────────────────────────────────────────────────────────────────────────
  freeze(on = true): void { this.frozen = on; if (on) { cancelAnimationFrame(this.raf); this.raf = 0; } else this.loop(); }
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
const NONE: SimEvent[] = [];
interface ClipRig { s: Session; plan: ClipPlan; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; hudCanvas: HTMLCanvasElement; hudCtx: CanvasRenderingContext2D; hud: Hud; audio: AudioEngine | null; dir: Director; k: number; keep: { s: Session | null; state: State; tour: unknown }; wait: number }

export async function createGame(root: HTMLElement, view: HTMLCanvasElement, hud: HTMLCanvasElement, report: (p: number, label: string) => void): Promise<Game> {
  const g = new Game(root, view, hud); expose(g); await g.load(report); return g;
}

/** Headless test API (tools/shot.mjs). In freeze mode the page only advances through step(). */
function expose(g: Game): void {
  const step = (dt = 1 / 60, n = 1) => { for (let i = 0; i < n; i++) g.frame(dt); return state(); };
  const state = () => ({ state: g.state, screen: g.screen, phase: g.s?.sim.phase, step: g.s?.sim.step, time: +(g.s?.sim.time ?? 0).toFixed(2), sinceImpact: g.s?.sim.sinceImpact, total: g.s?.sim.total, mode: g.director.mode, tier: g.engine.quality.tier, ...g.engine.stats, bodies: g.s?.sim.bodies.length });
  Object.assign(window, { __rud: {
    game: g, state, step, freeze: (on = true) => g.freeze(on),
    /** Fly at a zone by itself. */
    autopilot(zone = 'downtown', o = {}) { g.autopilot = g.pilot(zone, o); g.start(); return state(); },
    /** Step cheaply (no drawing) until a predicate or phase, then draw one frame. */
    until(p: Phase | ((s: SimView) => boolean), dt = 1 / 30, max = 4000) { const ok = typeof p === 'string' ? (s: SimView) => s.phase === p : p, render = g.engine.render.bind(g.engine); g.engine.render = () => {}; try { for (let i = 0; i < max && g.s && !ok(g.s.sim); i++) g.frame(dt); } finally { g.engine.render = render; } g.frame(dt); g.frame(dt); return state(); },
    /** Park the camera anywhere for a beauty shot. */
    shot(p: [number, number, number], l: [number, number, number], fov = 50) { const c = g.engine.camera, D = g.director, up = D.update.bind(D); D.update = (f) => { c.position.set(...p); c.up.set(0, 1, 0); c.lookAt(...l); c.fov = fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); D.focus.set(...l); void f; }; g.engine.post.cut = true; g.frame(1 / 60); g.frame(1 / 60); D.update = up; return state(); },
    /** Contact sheet of n frames `every` seconds apart, over the page. */
    sheet(n: number, every: number, cols = 4, dt = 1 / 30) {
      const s = (document.getElementById('sheet') ?? document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'sheet' }))) as HTMLCanvasElement; const w = 1600 / cols, h = (w * innerHeight) / innerWidth; s.width = 1600; s.height = Math.ceil(h * Math.ceil(n / cols)); s.style.cssText = 'position:fixed;inset:0;z-index:999';
      const x = s.getContext('2d')!, view = g.engine.canvas, hud = document.getElementById('hud') as HTMLCanvasElement, log: string[] = [], render = g.engine.render.bind(g.engine);
      if (cols > 1) g.engine.setFixed({ w: Math.round(w * 1.25), h: Math.round(h * 1.25) }); // no point shading pixels a thumbnail throws away
      for (let i = 0; i < n; i++) { g.engine.render = () => {}; const k = Math.max(1, Math.round(every / dt)); for (let j = 0; j < k - 2; j++) g.frame(dt); g.engine.render = render; g.frame(dt); if (k > 1) g.frame(dt); const X = (i % cols) * w, Y = Math.floor(i / cols) * h; x.drawImage(view, X, Y, w - 1, h - 1); x.drawImage(hud, X, Y, w - 1, h - 1); log.push(`${g.s?.sim.phase ?? ''}/${g.director.mode}`); }
      if (cols > 1) g.engine.setFixed(null); return log.join(' ');
    },
    unsheet() { document.getElementById('sheet')?.remove(); },
    /** Draw calls and triangles per module (including its shadow pass), dearest first. */
    cost() {
      const E = g.engine, mods = g.engine.scene.children.filter((o) => o !== E.sun && o !== E.hemi && o !== E.sun.target), was = mods.map((o) => o.visible), rows: string[] = [];
      const hide = (keep: THREE.Object3D | null) => mods.forEach((o, i) => { o.visible = o === keep && was[i]; }), draw = () => { E.shadowDirty = true; E.render((g as unknown as { ctx: FrameCtx }).ctx); return { ...E.stats }; };
      hide(null); const zero = draw(); mods.forEach((o, i) => { if (!was[i]) return; hide(o); const c = draw(); rows.push(`${String(c.triangles - zero.triangles).padStart(8)} tris ${String(c.calls - zero.calls).padStart(4)} calls  ${o.name || `#${i}`}`); });
      mods.forEach((o, i) => { o.visible = was[i]; }); return rows.sort().reverse().join('\n');
    },
  } });
}
