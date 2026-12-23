/** The state machine: home, flight, crash, tour, invoice, and the same for somebody else's run. What it looks like is up to the Stage. */
import * as THREE from 'three';
import { GAME, GLOBE, INPUT_EVERY, LAUNCH, SIM_DT, START } from './config.ts';
import type { AudioEngine, ClipHost, GameHost, Hud, RunSummary, ScreenId } from './contracts.ts';
import type { InputFrame, QualityTier, Replay, SimEvent, SimView, Start } from './types.ts';
import { buildLayout, placeOf } from './sim/places/index.ts';
import { landsOn } from './landing.ts';
import { dive } from './sim/dive.ts';
import { crates, loadEngine } from './boot/engine.ts';
import { createSim, prepare as preparePhysics } from './sim/sim.ts';
import { encodeReplay, makeReplay } from './sim/replay.ts';
import { NEUTRAL, advance, counted, expect, free, MAX_TICKS, parse, scout, session, settled, tick, type Session } from './session.ts';
import { classOf, prefs } from './ui/prefs.ts';
import { COND, loadFonts, PAINT, SANS } from './ui/fonts.ts';
import { buzz } from './ui/buzz.ts';
import { createHud } from './ui/hud.ts';
import { createInput } from './ui/input.ts';
import type { GameScreens, ReplayHost } from './ui/screens.ts';
import { delivered, measured, spend, warmSome } from './ui/slam.ts';
import { audioAssets, countAhead, createAudio, grave, loadAudioAssets, prepareAudio } from './audio/engine.ts';
import { outdated, peek, readLink } from './boot/link.ts';
import { GIVEN_UP, startOver } from './boot/driver.ts';
import type { Lobby } from './boot/lobby.ts';
import { sure } from './boot/net.ts';
import { Echo } from './boot/echo.ts';
import { Pacer } from './boot/pacer.ts';
import { poster } from './boot/poster.ts';
import { COST, Pulse } from './boot/pulse.ts';
import { settings } from './boot/settings.ts';
import { sound } from './boot/sound.ts';
import { turn as breathe, type Pace, type Work, launch } from './boot/warm.ts';
import { Film } from './clip/film.ts';
import { Director } from './render/director.ts';
import { VOYAGE } from './render/voyage.ts';
import type { FrameCtx } from './render/module.ts';
import { cardName, display, isMobile, isWebKit, lowerTier, tierAsked } from './render/quality.ts';
import { Stage } from './render/stage.ts';
import { expose } from './hooks.ts';

type Challenge = { name: string; score: number; code: string };
/** home: the ship over the ocean behind the menu. flight: until the first contact. crash: until the score is final. replay: somebody's run as a film, both of these. */
export type State = 'boot' | 'home' | 'flight' | 'crash' | 'replay' | 'tour' | 'invoice' | 'clip';
/** HUD on, stick live, and how much may be done behind the picture. */
const RULES: Record<State, { hud: boolean; stick: boolean; pace: Pace }> = {
  boot: { hud: false, stick: false, pace: 'blank' }, home: { hud: false, stick: false, pace: 'menu' }, flight: { hud: true, stick: true, pace: 'flight' }, crash: { hud: true, stick: true, pace: 'crash' },
  replay: { hud: true, stick: false, pace: 'flight' }, tour: { hud: true, stick: true, pace: 'tour' }, invoice: { hud: false, stick: false, pace: 'still' }, clip: { hud: false, stick: false, pace: 'blank' },
};
const PHONE = isMobile();
/** The third smallest of a few numbers. */
const third = (l: Float64Array): number => { let a = Infinity, b = Infinity, c = Infinity; for (const v of l) if (v < a) { c = b; b = a; a = v; } else if (v < b) { c = b; b = v; } else if (v < c) c = v; return c; };
/** From here on R means "again". */
const OVER = new Set<State>(['crash', 'tour', 'invoice']);
const NONE: SimEvent[] = [];
/** For tests: twin=no, the page counts everything itself; yes, not even when the autopilot flies; a number, the worker is so many times slower than he is. */
const TWIN = new URLSearchParams(location.search).get('twin') ?? '';
/** Whether anybody has touched the page yet. */
const touched = (): boolean => navigator.userActivation?.hasBeenActive ?? true;
/** ms a film that came with the page waits for its place; s it stays dark at most because the place is still being built. */
const PREMIERE = 6000, DARK = 4;
/** Steps of a crash in which nothing is built behind it, if all that belongs to it stands: four seconds. */
const QUIET = 240;
/** s of real time a ship may hang above a town that is not there yet. */
const SLACK = 3;
/** At the hit and at a crashbreaker the world crawls for this many seconds, at this fraction of its speed. */
const BLOW = 0.1, STILL = 0.04;
/** Hitting a satellite: what it has to be worth, how long everything stands still, how long it takes to be at full speed again, and how much of the speed is gone at first. At nearly two kilometres a second nobody would see it otherwise. */
const CATCH = { WORTH: 4e7, STOP: 0.06, SLOW: 0.45, SHARE: 0.72 };
/** Seconds until the globe becomes a town, at this rate of descent. */
const descent = (sim: SimView): number => { const G = sim.globe, sink = -sim.rocket.vel[1]; return G && sink > 5 ? Math.max(0, (G.height - GLOBE.ENTRY) / sink) : Infinity; };

export class Game implements GameHost, ReplayHost {
  state: State = 'boot'; stage!: Stage; director!: Director; s: Session | null = null; clip: ClipRig | null = null;
  get engine() { return this.stage.engine; } get board() { return this.lobby.board; } get screen(): ScreenId { return this.screens.current; }
  /** Tests fly by themselves. */
  autopilot: ((sim: SimView) => InputFrame) | null = null;
  /** ms from the key to the first picture of the last retry, and the longest frame since the state last changed. */
  readonly times = { retry: 0, reset: 0, longest: 0 };
  private hud!: Hud; private ink: CanvasRenderingContext2D; private input!: ReturnType<typeof createInput>; private screens: GameScreens; private audio: { ctx: AudioContext; engine: AudioEngine } | null = null;
  /** The run is counted in: figures left until GO, 3 down to 0 while time stands still, then below zero. What the hands hold at GO counts from the first step on: nobody crashes into anything before they are in control. */
  private left = -9; private beatOf: number = START.BEAT; get waiting(): boolean { return this.left > 0; }
  private parked!: SimView; private last: Start = LAUNCH;
  private ctx!: FrameCtx; private events: SimEvent[] = NONE; private time = 0; private clock = 1; private wait = 0; private launched = 9; private asked = 0;
  private frozen = false; private raf = 0; private own = 0; private calm = 0; private heat = 0; private smudged = false; private auto: QualityTier = 'medium'; private ready = false; private physics: Promise<void> | null = null; private solid = false;
  private shot = { score: 0, canvas: document.createElement('canvas'), at: 0, taken: false }; private inset = { t: 0, r: 0, b: 0, l: 0 }; private w = 1; private h = 1;
  private challenge: Challenge | null = null; /** The crash this page was opened with (#r=...): the menu keeps daring you to beat it. */ private linked: Challenge | null;

  constructor(private root: HTMLElement, private view: HTMLCanvasElement, private sheet: HTMLCanvasElement, private lobby: Lobby) { this.ink = sheet.getContext('2d')!; this.screens = lobby.screens; this.linked = lobby.link; }

  // ── Start ────────────────────────────────────────────────────────────────────────────────────
  /** The still of the first scene is up and the buttons work when this begins. First that scene comes alive, then LAUNCH works, then the rest of the world is built behind it. */
  async load(tier: QualityTier): Promise<void> {
    performance.mark('rud:code'); const q = new URLSearchParams(location.search), forced = tierAsked(); this.frozen = q.has('freeze'); document.documentElement.classList.toggle('freeze', this.frozen); // a still picture has no half-faded menus
    this.auto = tier; const S = (this.stage = new Stage(this.view, forced ?? (settings.tier === 'auto' ? tier : settings.tier), this.frozen, q.get('only')?.split(','))), E = S.engine; performance.mark('rud:engine'); this.director = new Director(E.camera);
    E.onLost = () => this.lost(); this.input = createInput(this.root); this.hud = createHud(); this.resize(); addEventListener('pointerdown', () => { this.felt = performance.now(); }, true); addEventListener('resize', () => this.resize()); addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    const scene = S.home(); this.parked = createSim(LAUNCH); if (!this.frozen) void S.work.add('sound card', 0.5, (function* (): Work { while (!S.told) yield new Promise((ok) => setTimeout(ok, 4)); yield sound.stirred; sound.open(); })()); // the driver has all it needs for the first picture: that takes it a moment, and this takes one, too
    this.ctx = { sim: this.parked, alpha: 0, dt: 0, realDt: 0, time: 0, camera: E.camera, renderer: E.renderer, quality: E.quality, phase: 'orbit', focus: this.director.focus };
    await scene;

    this.enter('home'); this.director.reset('menu'); this.input.onAction((a) => this.action(a)); this.listen();
    for (let i = 0; i < 2; i++) { this.frame(1 / 60); await breathe(); } poster.hide(this.frozen ? 0 : 0.7); performance.mark('rud:scene'); if (this.frozen) await this.loadPhysics(); // tests fly on at once
    const bill = this.lobby.bill; if (bill) { this.summary = bill; if (placeOf(bill.place).n === bill.place) this.last = { drop: true, place: bill.place }; if (this.screens.current !== 'menu') this.enter('invoice'); } // it is on the table already
    this.ready = true; this.challenge = this.linked; performance.mark('rud:launch'); launch(); (window as unknown as { __ready: boolean }).__ready = true; this.lobby.ready(); // whoever pressed LAUNCH in the meantime is flying by now
    if (this.state === 'home') this.route(); this.loop();
    if (!this.frozen) { void loadFonts().then(() => S.work.add('display', 0.7, this.inked(this.parked, NONE, E.camera, false))).catch((e: unknown) => console.warn('[game] display', e)); void S.work.add('sound', 0.8, this.overture()); } // both while somebody reads the menu: before LAUNCH they would only hold it up
    void this.loadPhysics(); void this.background();
  }
  /** Everything nobody has to wait for. */
  private async background(): Promise<void> {
    const S = this.stage, wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)); this.prepare(this.state === 'invoice' ? this.last.place : this.chosen()); const rest = S.rest();
    if (!settings.muted) void audioAssets().want('go', 'lift').catch(() => {}); // LAUNCH should be heard, by everybody
    await Promise.race([rest, wait(2500)]); if (!settings.muted) void prepareAudio().catch((e: unknown) => console.warn('[game] sound', e)); // the files of the town go first
    await rest; while (S.ready < 0) await wait(50); performance.mark('rud:ready');
    if (!this.frozen) void S.work.add('clip', 12, this.films()).catch((e: unknown) => console.warn('[game] clip', e));
  }
  /** Can this browser make a clip? Trying it out takes the page a tenth of a second, so not while somebody flies: at home, with a cut of the tour, or behind the bill. index.html hides the button nobody could use. */
  private *films(): Work {
    const hide = (yes: boolean): void => { document.documentElement.classList.toggle('no-clip', yes); }; hide(typeof VideoEncoder === 'undefined' && typeof MediaRecorder === 'undefined');
    let clip!: typeof import('./clip/export.ts'); yield sure('clip/export.ts', () => import('./clip/export.ts')).then((m) => { clip = m; }); yield 'program'; yield clip.canExportClip().then((r) => hide(r.video === null), () => hide(true));
  }
  /** Three megabytes nobody needs before the ground gets close. */
  private loadPhysics(): Promise<void> { return (this.physics ??= sure('physics', loadEngine).then(() => { this.solid = true; void this.stage.work.add('rehearsal', 4.5, this.rehearsal(Math.max(1, this.wanted))).catch((e: unknown) => console.warn('[game] rehearsal', e)); }, (e: unknown) => { this.physics = null; console.warn('[game] physics', e); setTimeout(() => void this.loadPhysics(), 4000); })); } // no crash without it: ask until it is here
  /**
   * A small crash nobody sees, a tick per slice: browsers compile code when it is used, and first use would be the moment of impact. One second of it is enough in all three engines
   * (tools/lab/rehearse.mjs: no tick over 8 ms in the first real one, and four seconds are no better). What happens in it is what the display is drawn with for the first time.
   */
  private *rehearsal(place: number): Work {
    yield* crates() as Work; yield; yield* preparePhysics(place) as Work; yield;
    const s = dive({ place, at: [0, 30, 0], yaw: 0.6, pitch: -0.65, fuel: 1 }), seen: SimEvent[] = [], eye = new THREE.PerspectiveCamera(60, this.w / this.h, 1, 4000);
    try {
      for (let i = 0; i < 60; i++) { yield; s.tick({ sx: i < 30 ? 7 : 0, sy: i > 45 ? 7 : 0, burn: false, boom: i % 50 === 0 && s.boomReady }); if (i === 30) s.boomOf = 1; seen.push(...s.drain()); } s.hash();
      eye.position.set(60, 90, 220); eye.lookAt(0, 20, 0); eye.updateMatrixWorld(); yield* this.inked(s, seen, eye, true);
    } finally { s.free(); }
  }
  /**
   * What a 2D canvas draws for the first time (text, outline, shadow, gradient) has the browser build pipelines for it, up to half a second each on a Mac, and the whole picture stands still meanwhile.
   * So the display is drawn once where nobody looks, a piece of the screen at a time; copying it into one point of the real one puts it through. Before that the faces are looked up one by one, and the letters it needs are painted a few at a time.
   */
  private *inked(sim: SimView, events: readonly SimEvent[], camera: THREE.PerspectiveCamera, replay: boolean): Work {
    const c = document.createElement('canvas'), ink = c.getContext('2d')!, hud = createHud(), { w, h } = this, k = (c.width = this.sheet.width) / w; c.height = this.sheet.height; ink.setTransform(k, 0, 0, k, 0, 0); const up = (): boolean => RULES[this.state].hud && (!replay || this.state !== 'flight'); // the real one is
    const draw = (events: readonly SimEvent[], x: number, y: number, w1: number, h1: number): void => { ink.save(); ink.beginPath(); ink.rect(x, y, w1, h1); ink.clip(); hud.draw(ink, { pins: replay ? [] : this.stage.pins(this.ctx, w, h), sim, events, camera, mode: 'chase', alpha: 1, w, h, realDt: 0.1, time: this.clock, tour: null, touch: this.input.touch, clip: false, replay, playerName: '', inset: this.inset }); ink.restore(); };
    try {
      for (const face of [`300 9px ${SANS}`, `500 9px ${SANS}`, `600 9px ${COND}`]) { yield; ink.font = face; ink.measureText('0'); } yield* measured() as Work;
      yield; if (up()) return; spend(0); try { draw(events, 0, 0, 0, 0); } finally { spend(); } while (warmSome(4)) { yield delivered(); if (up()) return; }
      for (let i = 0; i < 8; i++) { yield 'program'; if (up()) return; draw(NONE, i % 2 ? w / 2 : 0, ((i >> 1) * h) / 4, w / 2, h / 4); this.ink.drawImage(c, 0, 0, 1, 1); this.smudged = true; }
    } finally { c.width = c.height = 0; } // as large as the screen, and browsers take their time to give a canvas back
  }
  /** This place is probably next: its plan, its physics, and behind them its streets and houses. The newest call wins. */
  private prepare(place: number): void {
    if (place < 1 || place === this.wanted) return; this.wanted = place; expect(place); const me = this;
    void this.stage.work.add(`plan of ${place}`, 2.5, (function* () { for (const g of [buildLayout(place), preparePhysics(place)]) for (;;) { if (me.wanted !== place) return; if (g.next().done) break; yield; } })()).catch((e: unknown) => console.warn('[game] plan', e));
    this.stage.prepare(place);
  }
  private wanted = -1; private nose = 0; private held = 0;
  /** Where LAUNCH would fly to right now: the strip of places on the home screen. */
  private chosen(): number { return +(document.querySelector<HTMLInputElement>('#home .places input:checked')?.value ?? LAUNCH.place); }
  /** Whoever keeps his nose on something for a moment means it: get it ready. One that only sweeps past does not unload New York. */
  private head(to: number, dt: number, after: number): void { if (to !== this.nose) { this.nose = to; this.held = 0; } else if (to && (this.held += dt) > after) this.prepare(to); }
  private listen(): void {
    for (const t of ['pointerdown', 'keydown', 'touchend']) addEventListener(t, () => this.unlockAudio(), { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(this.raf); this.raf = 0; sound.run(); this.stage.work.pace = 'blank'; } else { sound.run(); this.loop(); } });
    addEventListener('hashchange', () => this.route()); addEventListener('rud:ui', (e) => { this.unlockAudio(); this.audio?.engine.ui((e as CustomEvent).detail); }); // screens announce, the game plays
  }
  private lost(): void { cancelAnimationFrame(this.raf); this.raf = 0; const again = startOver(4000); if (again) this.stage.engine.onRestored = () => setTimeout(() => location.reload(), 900); this.screens.fatal(again ? 'The graphics driver took the rest of the day off. Reloading.' : GIVEN_UP); }
  /** #r=<code> plays that crash, #board opens the leaderboard. */
  private route(): boolean {
    const h = location.hash; if (h === '#board') { this.menu(); this.screens.show('board'); return true; } const link = readLink(h);
    if (!link) { if (h.startsWith('#r=')) { if (this.state === 'home' && this.screens.current === 'menu') this.lobby.menu((this.linked = null)); history.replaceState(history.state, '', location.pathname + location.search); } return false; }
    this.linked = link; void this.premiere(link); return true;
  }
  /** A page opened with somebody's crash: the film begins by itself as soon as its place stands, or after a few seconds with what there is. Until then this is the home screen, dare and all, and whoever presses something else goes his own way. */
  private async premiere(link: Challenge): Promise<void> {
    const r = this.playable(link.code), home = () => this.state === 'home' && this.screens.current === 'menu' && this.linked === link; if (!r || !home()) { this.watch(link); return; }
    const n = (this.billed = this.placeOf(r)), from = performance.now(); this.prepare(n); while (this.stage.ready !== n && performance.now() - from < PREMIERE) { await new Promise((ok) => setTimeout(ok, 50)); if (!home()) break; }
    this.billed = 0; if (home()) this.watch(link);
  }
  private billed = 0;
  resize(): void {
    if (!this.stage) return; const w = (this.w = Math.max(1, innerWidth)), h = (this.h = Math.max(1, innerHeight)), dpr = Math.min(devicePixelRatio || 1, 2); this.engine.setSize(w, h, devicePixelRatio || 1);
    if (!this.clip) { this.sheet.width = Math.round(w * dpr); this.sheet.height = Math.round(h * dpr); this.ink.setTransform(dpr, 0, 0, dpr, 0, 0); }
    const cs = getComputedStyle(document.documentElement), px = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0; this.inset = { t: px('--sat'), r: px('--sar'), b: px('--sab'), l: px('--sal') };
  }

  // ── State machine ────────────────────────────────────────────────────────────────────────────
  private enter(to: State): void { this.state = to; document.documentElement.classList.toggle('crashing', to === 'crash'); const r = RULES[to]; this.input?.setEnabled(r.stick && !this.s?.feed); this.wait = 0; this.times.longest = 0; this.calm = 0; this.engine.governor.pause(); performance.mark(`rud:${to}`); }
  /** Nothing has happened yet. */
  private wipe(): void { const t = performance.now(); this.stage.reset(); this.hud.reset(); this.audio?.engine.reset(this.audio.ctx.currentTime); this.time = 0; this.trip = -1; this.events = NONE; this.heat = this.shot.score = this.slack = this.halt = 0; this.awe = -1; this.shot.taken = false; this.engine.snap.drop(); this.slow = 1; this.times.reset = performance.now() - t; }
  private drop(): void { this.left = -9; if (this.s) free(this.s); this.s?.film?.dispose(); this.s = null; }
  private begin(s: Session): void {
    const home = this.state === 'home' && !s.film && !s.sim.start.drop; this.drop(); this.wipe(); this.s = s; const counted = !s.feed && !this.frozen && !this.autopilot; this.left = counted ? 3 : -9; this.beatOf = home ? START.BEAT : START.AGAIN; if (home) this.director.launch(); else { this.director.reset('chase'); if (counted) this.director.close(START.AGAIN * 3); } this.launched = home || counted ? 0 : 9; poster.hide(0.25);
    this.curtain = 0; if (s.film) { scout(s); s.film.open(); this.director.film = s.film; this.curtain = 1; this.dark = 0; } this.input.read(); this.enter(s.film ? 'replay' : 'flight'); if (this.stage.stranded) { this.stage.stranded = false; void this.stage.extras(); } // the line was dead last time: ask again
  }
  private go(start: Start): void {
    if (!this.ready || this.clip) return; this.asked = performance.now(); performance.mark('rud:key'); this.pulse.begin(); this.unlockAudio(); this.last = start; this.prepare(start.place);
    this.begin(session(createSim(start), this.name() || 'ANON')); this.screens.show('run', this.challenge ? { challenge: this.challenge } : undefined);
  }
  start(place: number = LAUNCH.place): void { this.go({ drop: false, place }); }
  dropIn(place: number): void { this.go({ drop: true, place }); }
  /** The same place from the top of the dive; whoever never reached one starts over. */
  retry(): void { if (this.state !== 'flight') this.go(this.s ? this.again(this.s.sim) : this.last); }
  menu(): void {
    if (this.clip) return; this.drop(); this.challenge = this.linked; this.wipe(); this.director.reset('menu'); this.enter('home'); this.lobby.menu(this.linked); this.prepare(this.chosen());
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
  }
  /** Null = flown under other laws of physics (or no replay at all). It would end in a different crash, so it is not shown. */
  private playable(code: string): Replay | null { const r = parse(code); return r && r.v === GAME.SIM_VERSION ? r : null; }
  watch(e: Challenge): void {
    if (this.clip) return; const r = this.playable(e.code); if (!r) { this.linked = outdated(e.code) ? { ...peek(e.code)!, code: e.code } : null; this.menu(); return; }
    this.unlockAudio(); this.challenge = { name: e.name, score: e.score, code: e.code }; this.film(r, e.name, e.code, false); this.screens.show('replay', { challenge: this.challenge });
  }
  private film(r: Replay, name: string, code: string, encore: boolean): void {
    const s = session(createSim(r.start), name, r.frames, code, false); s.encore = encore; s.film = new Film(r.start, r.frames, false); this.prepare(this.placeOf(r)); this.begin(s);
  }
  /** Where a recorded run came down. */
  private placeOf(r: Replay): number { return r.place || r.start.place; }
  /** The film of a run, asked for on its own invoice. */
  rewatch(run: Pick<RunSummary, 'code' | 'name' | 'total'>): void { const r = this.playable(run.code); if (!r || this.clip) return; this.unlockAudio(); this.film(r, run.name, run.code, true); this.screens.show('replay', { challenge: { name: run.name, score: run.total, code: run.code } }); }
  /** Seen enough: the paperwork again, with the rest of the film behind it. */
  endReplay(): void { if (!this.s) return; this.enter('invoice'); this.screens.show('invoice'); }
  /** Play recorded inputs through the live camera (tests). */
  fly(code: string): void { const r = this.playable(code); if (!r) return; this.prepare(this.placeOf(r)); this.begin(session(createSim(r.start), r.name, r.frames, code, false)); this.screens.show('run'); }
  skipTour(): void { if (this.state !== 'tour') return; const T = this.director.tour; if (T?.active) { this.director.skipTour(); this.wait = 0.25; } else this.wait = Math.min(this.wait, 0.02); }
  /** When the last key or thumb came down that would say "seen enough". */
  private struck = 0;
  private action(a: 'retry' | 'skip' | 'menu' | 'camera' | 'mute' | 'confirm'): void {
    const now = performance.now(), hammering = now - this.struck < 700; if (a === 'skip') this.struck = now;
    if (this.clip) return; if (a === 'skip' && this.trip > VOYAGE.HOLD) this.trip = VOYAGE.LENGTH; const paper = this.state === 'invoice' && this.screens.current === 'invoice', on = this.state === 'flight' || this.state === 'crash' || this.state === 'tour' || this.state === 'replay';
    if (a === 'mute') this.setMuted(!this.muted()); else if (a === 'retry' && (this.state === 'invoice' ? paper : OVER.has(this.state))) this.retry(); else if (a === 'menu' && (on || paper)) this.menu();
    else if (a === 'camera' && (this.state === 'flight' || this.state === 'crash')) this.director.cycleView(); else if (this.state === 'tour' && a === 'skip' && (this.director.tour?.t ?? 9) > (hammering ? 2.5 : 0.6)) this.skipTour(); // whoever hammers the crashbreaker as the wreck comes to rest wants to see what it did
  }
  private finish(): void {
    const s = this.s!, { sim } = s; if (settings.tier === 'auto' && this.engine.governor.overloaded) { this.auto = lowerTier(this.engine.quality.tier); this.applyTier(); }
    if (s.encore) { this.endReplay(); return; } const n = sim.place, replay = makeReplay(sim, s.name); if (!s.code) s.code = encodeReplay(replay);
    const best = prefs.own(classOf(sim.total))?.score ?? 0, bestHere = prefs.best(n)?.score, isBest = s.mine && sim.total > best; if (s.mine) prefs.keepBest(n, sim.total, sim.medal, s.code);
    const summary: RunSummary = { total: sim.total, damage: sim.damage, multiplier: sim.multiplier, stats: { ...sim.stats }, ledger: [...sim.ledger.values()], code: s.code, replay, isBest, best, mine: s.mine, name: s.name, place: n, medal: sim.medal, ...(bestHere !== undefined && { bestHere }), still: this.shot.taken ? this.shot.canvas.toDataURL('image/jpeg', 0.86) : undefined };
    this.summary = summary; this.enter('invoice'); this.screens.show('invoice', { summary, ...(this.challenge ? { challenge: this.challenge } : {}) });
  }
  summary: RunSummary | null = null;
  /** What follows from what the simulation just did. */
  private follow(s: Session, dt: number): void {
    const { sim } = s, D = this.director, st = this.state;
    const G = sim.globe; if (G && !s.feed) { // where to? A place the nose points at, or, going down without one, whatever the Earth is made of there
      if (G.lock) this.head(G.lock.place, dt, 0.3); else this.head(G.falling || G.height < GLOBE.START[2] * 0.5 ? landsOn(sim) : 0, dt, 0.6);
    }
    for (const e of this.events) if (e.t === 'arrive') { this.prepare(e.place); if (s.mine && e.place < 240) prefs.visit(e.place); performance.mark('rud:arrive'); }
    if (st === 'flight' && sim.sinceImpact >= 0) { this.enter('crash'); return; }
    const over = settled(sim); if (over && (st === 'crash' || st === 'replay' || st === 'flight')) { this.wait += dt; if (sim.doom) { if (this.wait > 2.4) this.finish(); } else { D.prepareTour(sim, Math.min(10, 300 * dt)); /* a phone that draws 30 pictures a second has half as many to do it in */ if (this.wait > 0.55) { D.startTour(sim); this.enter('tour'); this.wait = 0.4; } } }
    else if (st === 'invoice' && s.encore && over && D.film && !D.tour && !sim.doom) { D.film = null; D.restOver(sim); }
    else if (st === 'tour' && !D.tour?.active) { this.wait -= dt; if (this.wait <= 0) this.finish(); }
  }
  private again(sim: SimView): Start { return placeOf(sim.place).n === sim.place ? { drop: true, place: sim.place } : LAUNCH; }

  /** The first picture of the menu, exactly as the still has to show it (src/boot/bake.mjs). */
  unveil(): void { this.director.reset('menu'); for (let i = 0; i < 2; i++) this.frame(1e-3); }

  // ── Frame ────────────────────────────────────────────────────────────────────────────────────
  private loop = (): void => {
    if (this.frozen || this.raf || document.hidden) return; this.pacer.start(performance.now()); if (!isWebKit()) this.echo ??= new Echo(this.engine.renderer.getContext() as WebGL2RenderingContext); // Safari sends no more than its card takes, and a question to it holds up the page
    const f = (t: number) => {
      this.raf = requestAnimationFrame(f); const t0 = performance.now(), P = this.pacer, step = P.tick(t, this.lazy, !this.clip && !!this.echo?.full(t)); display.tick(P.raw); if (!step || this.clip) return; const { ms } = P, playing = this.state === 'flight' || this.state === 'crash' || this.state === 'tour';
      this.pulse.note(this.was, ms, P.goal, this.own, this.hit, this.stage.work.did); this.gone = ms; this.beats[this.nth++ & 7] = ms; this.beat = Math.max(P.goal, third(this.beats)); if (ms > this.times.longest && ++this.calm > 3) this.times.longest = ms;
      if (playing) P.judge(this.was, this.own, this.engine.hold, this.engine.governor.helpless); this.engine.adapt(ms, this.own, playing, P.goal); this.live = true; this.frame(Math.min(0.1, step / 1000)); this.live = false; this.own = performance.now() - t0; // frames with work in them do not count, see Engine.hold
    };
    this.raf = requestAnimationFrame(f);
  };
  /** Which part of a run this is, for whoever compares pictures of the same kind. */
  private part(): string { const p = this.s?.sim.phase; return this.state === 'home' || this.state === 'invoice' || this.state === 'tour' ? this.state : p === 'entry' || p === 'approach' ? p : p === 'crash' || p === 'settled' ? 'crash' : 'orbit'; }
  private readonly pacer = new Pacer(PHONE); private echo?: Echo; private nth = 0; /** For the performance report: which part of a run the last picture belonged to, and seconds since the hit. */ private readonly pulse = new Pulse(); private was = 'home'; private hit = -1; /** When somebody last touched the page. */ private felt = 0;
  /** On a phone every picture is warmth, and a warm phone gets slow. Where nobody plays, half as many do: behind the bill, and behind the menu once it has not been touched for a while. */
  private get lazy(): boolean { return !this.clip && (this.state === 'invoice' || (this.state === 'home' && performance.now() - this.felt > 20_000)); }
  /** How much may be done behind this picture. */
  private pacing(): Pace {
    if (this.frozen || document.hidden) return 'blank'; const p = this.s?.sim.phase, st = this.state; if ((this.s && this.trip < 0 && this.stage.missing(this.s.sim)) || this.curtain === 1) return 'held'; if (p === 'docking' || this.trip >= 0 || (this.s?.sim.tli ?? 0) > 0) return 'still'; // on his way to the Moon: now it matters
    if (st !== 'flight' && st !== 'replay') return RULES[st].pace;
    if (this.launched < 1) return 'menu'; // the ship has hardly moved yet: the best moment for what would be a hitch later
    const dive = p === 'entry' || p === 'approach' || this.slow < 0.9, hit = this.s?.sim.sinceImpact ?? -1; if ((dive || (hit >= 0 && hit < QUIET)) && this.stage.ready > 0 && !this.stage.work.vital) return 'quiet'; return dive ? 'dive' : p === 'crash' || p === 'settled' ? 'crash' : 'flight';
  }
  /** This picture is one of the loop, nobody turns them by hand. */ private live = false; private hired = TWIN === 'no';
  /** The worker that counts the crash (src/twin): not before everything else is here, at the latest when a run gets close to the ground. Without him the page does it, as it always has. */
  private twinned(sim: SimView): void { if (this.hired || !this.live || !this.solid || (this.stage.ready < 0 && sim.phase === 'orbit')) return; this.hired = true; void sure('twin/hire.ts', () => import('./twin/hire.ts')).then((m) => m.hire(this.wanted, parseFloat(TWIN) || 1)).catch((e: unknown) => console.warn('[game] twin', e)); }
  /** One presentation frame of `dt` real seconds. */
  frame(dt: number): void {
    const { s } = this, S = this.stage, from = performance.now(), C = this.pulse.cost; let t = from; this.clock += dt; S.work.pace = this.pacing(); S.work.due = s && S.ready < 0 ? descent(s.sim) : Infinity; let sim = this.parked, rate = 1, alpha = 0;
    if (s) {
      const film = s.film; film?.work(s.sim.step); const away = this.voyage(s, dt); rate = S.missing(s.sim) && !away || this.airborne(s.sim) ? 0 : away ? (s.sim.phaseTime > 0.04 ? 0 : 1) : film && !s.sim.doom && !settled(s.sim) ? film.speed(s.sim.step + s.alpha) : s.sim.timeScale;
      if (this.curtain > 0) { if (this.curtain === 1 && s.sim.phase !== 'orbit' && S.ready !== s.sim.place && (this.dark += dt) < DARK) rate = 0; else this.curtain = Math.max(0, this.curtain - dt / 0.4); } // a film opens out of the dark, once there is something to see
      if (this.left > -9 && !S.missing(s.sim)) { const held = this.waiting; this.left = this.autopilot ? -9 : Math.max(-9, this.left - dt / this.beatOf); if (held && !this.waiting) { this.input.read(); /* a key struck and let go again meanwhile is forgotten */ performance.mark('rud:off'); } }
      rate *= this.brake(s.sim, dt); if (this.halt > 0) { this.halt -= dt; if (!film) rate *= STILL; } this.awe = Math.max(-1, this.awe - dt); if (this.awe > 0 && !film) rate *= 1 - CATCH.SHARE * THREE.MathUtils.smoothstep(this.awe, 0, CATCH.SLOW); if (this.waiting) rate = 0; else if (this.launched < 1) { this.launched += dt / 0.5; rate *= 0.25 + 0.75 * THREE.MathUtils.smoothstep(this.launched, 0, 1); } // the ship sets off, it does not jump
      this.twinned(s.sim); advance(s, dt * rate, this.reader, film ? 9 : MAX_TICKS, this.live && (!this.autopilot || TWIN) ? dt : 0); this.events = s.sim.drain(); sim = s.sim; alpha = s.alpha; if (!film && !s.feed && !settings.muted && touched()) buzz(this.events); for (const e of this.events) if (e.t === 'impact' || e.t === 'boom') this.halt = BLOW; else if (e.t === 'satellite' && e.value > CATCH.WORTH && this.awe < -0.4) { this.halt = CATCH.STOP; this.awe = CATCH.SLOW; } else if (e.t === 'tli' && !film && !s.feed) this.trip = 0;
    } else { this.events = NONE; if (this.state === 'home') this.head(this.billed || this.chosen(), dt, 0.5); }
    C[COST.sim] = -t + (t = performance.now());
    { const P = this.director.push, i = s && !s.film && s.sim.sinceImpact >= 0 && s.sim.phase === 'crash' ? s.input : NEUTRAL; P.x = i.sx / 7; P.y = i.sy / 7; } this.show(sim, alpha, dt, dt * rate, this.director); if (this.asked) { this.times.retry = performance.now() - this.asked; this.asked = 0; performance.mark('rud:again'); }
    this.was = this.part(); this.hit = sim.sinceImpact >= 0 ? sim.sinceImpact / 60 : -1; this.grab(sim, dt); if (s) this.follow(s, dt); C[COST.draw] = S.engine.took; C[COST.scene] = -t - S.engine.took + (t = performance.now());
    if (RULES[this.state].hud) this.draw(this.ink, this.hud, sim, dt, this.w, this.h, this.director, false, s?.name ?? ''); else if (this.smudged) { this.ink.clearRect(0, 0, this.w, this.h); this.smudged = false; }
    C[COST.hud] = -t + (t = performance.now()); if (sound.beat()) this.unlockAudio(); if (this.audio?.ctx.state === 'running') this.hear(this.audio.engine, this.audio.ctx.currentTime, sim, dt, this.waiting || this.trip >= 0 ? 1 : rate, this.director);
    C[COST.sound] = -t + (t = performance.now()); S.work.cut = this.director.cut; S.work.tick(t - from, this.beat, this.gone); C[COST.work] = performance.now() - t;
  }
  private reader = (): InputFrame => (this.autopilot && this.s ? this.autopilot(this.s.sim) : this.input.read());
  /** The town below is still being built: the last moment before the air grows long, a few seconds at most. An empty town would be worse. */
  private brake(sim: SimView, dt: number): number {
    if (this.frozen) return 1; const G = sim.globe, late = !!G && this.slack < SLACK && descent(sim) < 0.8 && !this.stage.stands(G.lock?.place ?? landsOn(sim));
    if (late) this.slack += dt; this.slow += ((late ? 0.2 : 1) - this.slow) * (1 - Math.exp(-dt * 7)); return this.slow > 0.99 ? 1 : this.slow;
  }
  private slack = 0; private slow = 1; /** Seconds left in which the world all but stands still: the blow of the hit, the breath of a crashbreaker. Only what is shown waits, a run counts its steps. */ private halt = 0; /** The same after a satellite, milder and longer; below zero until the next one counts. */ private awe = -1;
  /** On the way to the Moon, a trip the simulation does not know (render/voyage.ts): seconds, -1 = not now. */ private trip = -1;
  private voyage(s: Session, dt: number): boolean {
    if (this.trip < 0) return false; this.trip = Math.min(VOYAGE.LENGTH, this.trip + dt); if (this.trip < VOYAGE.LENGTH || this.stage.missing(s.sim)) return true; // whatever the Moon still needs, it gets this long
    this.trip = -1; return false;
  }
  /** About to touch the air of a place before the physics engine is here (a very slow line): time stands still for a moment, high above the clouds. */
  private airborne(sim: SimView): boolean { return !this.solid && sim.phase === 'orbit' && !!sim.globe && sim.globe.height < GLOBE.ENTRY + 200; }

  private curtain = 0; private dark = 0; /** ms from frame to frame lately, and as a rule: hitches do not count. */ private readonly beats = new Float64Array(8).fill(16.7); private beat = 16.7; /** ms since the last picture. */ private gone = 16.7;
  private show(sim: SimView, alpha: number, dt: number, simDt: number, dir: Director): void {
    this.time += simDt; const f = this.ctx; f.sim = sim; f.alpha = alpha; f.dt = simDt; f.realDt = dt; f.time = this.time; f.phase = sim.phase; f.voyage = this.s && !this.s.feed && !this.clip ? this.trip : undefined;
    this.stage.curtain = this.clip ? 0 : this.curtain; this.stage.present(f, this.events, dir);
  }
  private draw(ctx: CanvasRenderingContext2D, hud: Hud, sim: SimView, dt: number, w: number, h: number, dir: Director, clip: boolean, name: string): void {
    ctx.clearRect(0, 0, w, h); this.smudged = true; if (!clip && !this.frozen) spend(Math.max(5, dt * 250)); // new letters come in over a few frames, rather than all in one that comes late
    try { hud.draw(ctx, { pins: this.stage.pins(this.ctx, w, h), sim, events: this.events, camera: this.engine.camera, mode: dir.mode, w, h, realDt: dt, time: this.clock, alpha: this.ctx.alpha, tour: dir.tour, touch: !clip && this.input.touch, clip, where: clip ? this.clip?.film.scout.layout.def.n : 0, replay: !clip && !!this.s?.feed, count: clip || this.left <= -9 ? undefined : this.left, voyage: this.ctx.voyage, playerName: name, inset: clip ? { t: 0, r: 0, b: 0, l: 0 } : this.inset, push: clip || this.s?.feed ? undefined : this.director.push }); } finally { spend(); }
  }
  private hear(a: AudioEngine, now: number, sim: SimView, dt: number, scale: number, dir: Director): void {
    const c = this.engine.camera.matrixWorld.elements; a.update({ sim, events: this.events, mode: dir.mode, screen: this.clip ? 'run' : this.screens.current, cam: { x: c[12], y: c[13], z: c[14], fx: -c[8], fy: -c[9], fz: -c[10] }, realDt: dt, timeScale: scale, tour: dir.tour, voyage: this.ctx.voyage, count: this.clip || this.left <= -9 ? undefined : this.left }, now);
  }

  /** How much of what happens at q is in the picture: 0 = nothing, 1 = close by. */
  private inView(q: readonly number[]): number {
    const c = this.engine.camera, m = c.matrixWorldInverse.elements, P = c.projectionMatrix.elements, d = -(m[2] * q[0] + m[6] * q[1] + m[10] * q[2] + m[14]); if (d < 1) return 0;
    const x = (m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12]) * P[0] / d, y = (m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13]) * P[5] / d; return Math.abs(x) < 0.85 && Math.abs(y) < 0.85 ? Math.min(1, 250 / d) : 0;
  }
  /** Keep the most violent frame of the run for the invoice and the share card. */
  private grab(sim: SimView, dt: number): void {
    this.engine.snap.poll(); if (this.clip || sim.sinceImpact < 0 || (this.state !== 'crash' && this.state !== 'replay')) return; const S = this.shot; S.at -= dt; this.heat *= Math.exp(-dt * 1.6);
    for (const e of this.events) this.heat += e.t === 'explosion' ? e.power * 1.2 * this.inView(e.pos) : e.t === 'cell' ? 0.12 * this.inView(e.pos) : e.t === 'cluster' ? Math.min(3, e.cells / 40) * this.inView(e.pos) : e.t === 'boom' ? 4 * this.inView(e.pos) : e.t === 'impact' ? 4 : 0;
    if (S.at > 0 || this.heat < Math.max(1.5, S.score * 1.15)) return;
    S.score = this.heat; S.at = 0.7; const c = S.canvas, w = 960, h = 540, { width: W, height: H } = this.view, asp = W / H, lit = asp < 1.2 ? 1 : 1 - this.engine.post.bars * Math.max(0, 1 - asp / 2.2) /* without the black bars, see post.ts */, k = Math.max(w / W, h / (H * lit)), cw = Math.round(w / k), ch = Math.round(h / k);
    this.engine.snap.take({ x: (W - cw) >> 1, y: (H - ch) >> 1, w: cw, h: ch }, w, h, (i) => { if (c.width !== w) { c.width = w; c.height = h; } c.getContext('2d', PAINT)!.putImageData(i, 0, 0); S.taken = true; });
  }

  // ── Settings ─────────────────────────────────────────────────────────────────────────────────
  private applyTier(): void { this.stage.setTier(settings.tier === 'auto' ? this.auto : settings.tier); }
  setTier(t: QualityTier | 'auto'): void { settings.tier = t; this.applyTier(); }
  tier(): { chosen: QualityTier | 'auto'; actual: QualityTier } { return { chosen: settings.tier, actual: this.engine.quality.tier }; }
  /** What a slow phone could tell about itself (boot/pulse.ts). */
  report(): string {
    const E = this.engine, G = E.governor, P = this.pacer, n = navigator as Navigator & { deviceMemory?: number }, heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize, two = (v: number): string => v.toFixed(2);
    return this.pulse.text([
      `browser   ${n.userAgent}`, `screen    ${innerWidth}x${innerHeight} points, ratio ${two(devicePixelRatio)}, ${n.hardwareConcurrency || '?'} cores${n.deviceMemory ? `, ${n.deviceMemory} GB or more` : ''}`, `card      ${cardName(E.renderer.getContext() as WebGL2RenderingContext)}`,
      `game      ${/game-[\w-]+/.exec(import.meta.url)?.[0] ?? 'dev'}, graphics ${E.quality.tier}${settings.tier === 'auto' ? ' (auto)' : ''}`, `picture   ${E.stats.w}x${E.stats.h} now (${two(E.stats.scale)} of what is shown), lowest ${two(E.lowest)}`,
      `display   one every ${P.beat.toFixed(1)} ms, best ${display.best.toFixed(1)}${P.halves.length ? `; every second one left out in: ${P.halves.join(', ')}` : ''}`, `behind it ${this.stage.work.open.length} things still to be built, share ${two(this.stage.work.share)}${heap ? `; memory ${Math.round(heap / 1048576)} MB of JavaScript` : ''}`, `physics   ${counted()}`, ...(G.overloaded ? ['the graphics level was too high for this card'] : []),
    ]);
  }
  /** With the sound off nothing is mixed, and nothing is fetched. */
  setMuted(m: boolean): void { settings.muted = m; this.audio?.engine.setMuted(m); if (m) { setTimeout(sound.run, 250); return; } this.unlockAudio(); this.audio?.engine.reset(this.audio.ctx.currentTime); void prepareAudio().catch(() => {}); }
  muted(): boolean { return settings.muted; }
  name(): string { return settings.name; }
  setName(n: string): void { settings.name = n; }
  sign(code: string, name: string): string { const r = parse(code); return r ? encodeReplay({ ...r, name }) : code; }
  /** Browsers want a key or a tap before they make a sound. */
  private unlockAudio(): void { if (!touched() || settings.muted) return; const ctx = sound.unlock(); if (ctx) this.tune(ctx); }
  /** To open the sound card can take a third of a second and more, and nobody wants to wait for it between the key and the rocket: done as soon as LAUNCH works. It sleeps until somebody touches something. */
  private *overture(): Work { if (settings.muted) return; if (!sound.ctx) { yield; sound.open(); } yield* countAhead(); }
  private tune(ctx: AudioContext): void { if (this.audio?.ctx === ctx) return; const engine = createAudio(ctx); engine.output.connect(ctx.destination); engine.setMuted(settings.muted); engine.reset(ctx.currentTime); this.audio = { ctx, engine }; }

  // ── Clips ────────────────────────────────────────────────────────────────────────────────────
  async makeClip(o: { code: string; name: string; format: 'wide' | 'tall'; onProgress(p: number): void; signal: AbortSignal }): Promise<Blob> {
    const tall = o.format === 'tall', { exportClip } = await sure('clip/export.ts', () => import('./clip/export.ts')); return exportClip(this.clipHost(), { code: o.code, name: o.name, w: tall ? 1080 : 1280, h: tall ? 1920 : 720, fps: 30, onProgress: o.onProgress, signal: o.signal });
  }
  clipHost(): ClipHost {
    return {
      begin: async (code, name, w, h, audio, signal) => {
        const r = this.playable(code); if (!r) throw new Error('This crash is from another timeline (bad replay code).'); if (this.clip) throw new Error('Already rendering a clip.');
        if (this.audio) this.audio.engine.reset(this.audio.ctx.currentTime); await this.audio?.ctx.suspend().catch(() => {});
        const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), sheet = Object.assign(document.createElement('canvas'), { width: w, height: h }), k = Math.min(w, h) / 540, film = await this.edit(r), how = isWebKit() ? PAINT : undefined /* a film is read back frame by frame: Safari paints it better without its graphics process */, ink = sheet.getContext('2d', how)!; ink.setTransform(k, 0, 0, k, 0, 0);
        if (audio) { const S = film.scout; await loadAudioAssets(S.lunar >= 0 || S.doom >= 0 || grave(S.layout) || S.moments.some((m) => m.kind === 'dock')).catch(() => {}); } if (signal?.aborted) { film.dispose(); sound.run(); throw signal.reason as Error; } /* cancelled, and perhaps already on another flight: hands off */ const engine = audio ? createAudio(audio) : null; engine?.output.connect(audio!.destination); engine?.reset(0);
        this.clip = { s: session(createSim(r.start), name, r.frames, code, false), film, canvas, ctx: canvas.getContext('2d', how)!, sheet, ink, hud: createHud(), audio: engine, dir: new Director(this.engine.camera), k, keep: { s: this.s, state: this.state } };
        this.state = 'clip'; this.stage.work.pace = 'blank'; /* no frames now, and what is still to be built must not wait for them */ this.engine.eager = this.engine.build.impatient = true; this.engine.setFixed({ w, h }); await Promise.race([this.stage.finish(this.placeOf(r)), ...(signal ? [new Promise<never>((_, no) => signal.addEventListener('abort', () => no(signal.reason as Error), { once: true }))] : [])]); this.stage.reset(); this.clip.dir.reset('chase'); this.clip.dir.film = film; this.time = 0; return film.seconds;
      },
      frame: (t, dt) => { const c = this.clip!; this.clipFrame(c, t, dt); return c.canvas; },
      end: () => this.endClip(),
    };
  }
  /** Advance visuals without drawing. */
  private skim(s: Session, dir: Director, dt: number): void { const { sim } = s, f = this.ctx, ev = sim.drain(); this.time += dt; f.sim = sim; f.alpha = 1; f.dt = f.realDt = dt; f.time = this.time; f.phase = sim.phase; f.focus = dir.focus; dir.update(f, ev); this.stage.update(f, ev); }
  /** Dry-run the replay and cut the film, a slice at a time. */
  private async edit(r: Replay): Promise<Film> {
    const film = new Film(r.start, r.frames, true); while (!film.scout.work(24)) await breathe(); film.open();
    if (film.scout.lunar >= 0 || film.scout.doom >= 0) await this.stage.extras(); return film;
  }
  /** Fast-forward to a step, hidden by a cut. The modules still see every event, so holes, wrecks and smoke are where they should be. */
  private leap(c: ClipRig, to: number): void { const { sim } = c.s; if (to - sim.step > 30) c.hud.skip((to - sim.step) * SIM_DT); while (sim.step < to && !settled(sim)) { let k = 0; for (; k < 5 && sim.step < to && !settled(sim); k++) tick(c.s, null); this.skim(c.s, c.dir, k * SIM_DT); } c.s.acc = c.s.alpha = 0; this.engine.post.cut = true; }
  private clipFrame(c: ClipRig, t: number, dt: number): void {
    const { sim } = c.s, over = () => settled(sim) && !sim.doom; this.clock += dt; let rate = 1;
    if (!c.dir.tour) {
      const to = sim.doom || settled(sim) ? -1 : c.film.skipTo(sim.step); if (to > sim.step) this.leap(c, to); if (over()) c.dir.startTour(sim, true); else { rate = sim.doom ? 1 : c.film.speed(sim.step + c.s.alpha); advance(c.s, dt * rate, null, 60); if (over()) c.dir.startTour(sim, true); }
    } else advance(c.s, dt, null, 60);
    this.events = sim.drain(); this.show(sim, c.s.alpha, dt, dt * Math.min(rate, 1.5), c.dir);
    this.draw(c.ink, c.hud, sim, dt, c.canvas.width / c.k, c.canvas.height / c.k, c.dir, true, c.s.name); if (c.audio) this.hear(c.audio, t, sim, dt, rate, c.dir);
    if (isWebKit()) /* see snap.ts */ c.ctx.putImageData(this.engine.snap.now(c.canvas.width, c.canvas.height), 0, 0); else c.ctx.drawImage(this.view, 0, 0, c.canvas.width, c.canvas.height); c.ctx.drawImage(c.sheet, 0, 0);
  }
  private endClip(): void {
    const c = this.clip; if (!c) return; this.clip = null; c.film.dispose(); this.engine.snap.tidy(); for (const k of [c.canvas, c.sheet]) k.width = k.height = 0; /* thirty megabytes that Safari would keep until it cleans up */ this.engine.eager = this.engine.build.impatient = this.frozen; this.engine.setFixed(null); this.resize(); const K = c.keep, mine = K.s; this.state = K.state; this.director.reset('menu'); this.engine.post.cut = true;
    if (!mine) { c.s.sim.free(); this.stage.reset(); this.time = 0; } // was at home or on the board
    else if (settled(c.s.sim) && c.s.code === mine.code) { free(mine); c.s.mine = mine.mine; c.s.name = mine.name; this.s = c.s; if (!c.s.sim.doom) this.director.restOver(c.s.sim); } // the scene already shows this very crash
    else { // a different crash, or cancelled half-way: replay ours at speed behind the invoice
      const start = mine.sim.start, feed = [...mine.sim.frames], s = session(createSim(start), mine.name, feed, mine.code, mine.mine), place = mine.sim.place; free(mine); c.s.sim.free(); this.stage.reset(); this.time = 0; this.s = s; void this.stage.finish(place);
      while (!settled(s.sim) && s.sim.step < feed.length * INPUT_EVERY + 1200) { for (let i = 0; i < 8 && !settled(s.sim); i++) tick(s, null); this.skim(s, this.director, 0.13); } if (!s.sim.doom) this.director.restOver(s.sim);
    }
    if (this.audio) { this.audio.engine.reset(this.audio.ctx.currentTime); sound.run(); }
  }
  freeze(on = true): void { this.frozen = on; if (on) { cancelAnimationFrame(this.raf); this.raf = 0; } else this.loop(); }
}
export interface ClipRig { s: Session; film: Film; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; sheet: HTMLCanvasElement; ink: CanvasRenderingContext2D; hud: Hud; audio: AudioEngine | null; dir: Director; k: number; keep: { s: Session | null; state: State } }

export async function createGame(root: HTMLElement, view: HTMLCanvasElement, hud: HTMLCanvasElement, lobby: Lobby, tier: QualityTier): Promise<void> { const g = new Game(root, view, hud, lobby); expose(g); lobby.attach(g); await g.load(tier); }
