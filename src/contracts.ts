/** Interfaces between game.ts and the non-render modules (HUD, screens, audio, clips, net). */
import type * as THREE from 'three';
import type { BoardEntry, CameraMode, InputFrame, LedgerItem, Quality, QualityTier, Replay, RunStats, SimEvent, SimView } from './types.ts';

// ── HUD (src/ui/hud.ts): everything drawn over the 3D view during a run, tour or clip, on ONE 2D canvas ──
export interface TourState {
  active: boolean; t: number; duration: number;
  /** Labels revealed so far, newest last. `at` = tour time it appeared. */
  shown: { item: LedgerItem; at: number }[];
  /** Dollars counted up so far (what the big number shows), before and after multiplier. */
  counted: number; final: number;
}
/** Something on or above the globe with a sign on it, as seen on screen right now. */
export interface PinView {
  kind: 'place' | 'ring' | 'moon' | /** Out of fuel and nothing on course: where the ship comes down if nobody touches anything. */ 'fall'; /** PlaceDef.n for a place, for 'fall' the kind of ground there (240 to 243). */ place: number;
  /** CSS pixels. Ahead but behind the horizon: the point of the horizon above it (`limb`). Out of the picture: a point on its rim, at the side the shorter turn goes to, the lower the further behind. */ x: number; y: number; visible: boolean; limb: boolean;
  /** Which way an arrow there points, radians on the screen: 0 = right, a quarter turn = down. */ dir: number;
  /** Degrees along the ground (ring, moon: degrees from the nose). */ angle: number; /** Radians from the nose, right positive. */ bearing: number; /** Real kilometres, along the ground or through space. */ km: number;
  /** How a circle on the ground looks from here: height by width, 1 from straight above. */ flat: number;
}
export interface HudFrame {
  sim: SimView; events: readonly SimEvent[];
  camera: THREE.PerspectiveCamera; mode: CameraMode;
  w: number; h: number;             // CSS pixels of the canvas (ctx is pre-scaled for DPR)
  realDt: number; time: number;     // unscaled seconds
  /** Where between its last two steps the simulation is drawn, 0..1: at 1,200 m/s that is 20 metres. */ alpha: number;
  tour: TourState | null;
  touch: boolean;                   // draw touch controls instead of key hints
  clip: boolean;                    // rendering a video: no controls/hints, add the "beat me" sign-off + URL watermark
  /** In a video: the place it is going to come down in, for its title. */ where?: number;
  /** Watching a run: no hints and no touch controls (the DOM shows BEAT IT / EXIT), but also no clip branding. */
  replay?: boolean;
  /** The run is being counted in: figures left until GO, 3 down to 0 while time stands still, then below zero for a moment. Missing when nothing is counted. */
  count?: number;
  /** A flight, not a film: seconds of the way to the Moon (src/render/voyage.ts) while it lasts, otherwise -1. */
  voyage?: number;
  playerName: string;
  /** Empty unless phase is 'orbit'. */
  pins: readonly PinView[];
  /** Safe-area insets in CSS px. */
  inset: { t: number; r: number; b: number; l: number };
  /** What the hands ask of the wreck right now, -1..1, y = away from the camera, and where in the world it is. Missing while a film is on. */
  push?: { x: number; y: number; at: { x: number; y: number; z: number }; /** No building between the lens and this point. */ sees(x: number, y: number, z: number): boolean };
}
export interface Hud { draw(ctx: CanvasRenderingContext2D, f: HudFrame): void; reset(): void; /** Time passed that nobody saw (a jump in a clip). */ skip(seconds: number): void; }

// ── Input (src/ui/input.ts): keyboard, touch, gamepad ──
export interface Input {
  /** Current state; boom latches until read. */
  read(): InputFrame;
  readonly touch: boolean;
  /** Virtual stick/buttons state for the HUD to draw. */
  readonly pad: { stick: { active: boolean; ox: number; oy: number; x: number; y: number }; burn: boolean };
  /** One-shot UI actions. */
  onAction(cb: (a: 'retry' | 'skip' | 'menu' | 'camera' | 'mute' | 'confirm') => void): void;
  setEnabled(on: boolean): void;
}

// ── Screens (src/ui/screens.ts): DOM overlays ──
export type ScreenId = 'boot' | 'menu' | 'run' | 'invoice' | 'board' | 'replay' | 'clip' | 'none';
export interface RunSummary {
  total: number; damage: number; multiplier: number; stats: RunStats; ledger: LedgerItem[];
  code: string; replay: Replay; isBest: boolean; mine: boolean; name: string;
  /** The player's best of the same class before this run. */
  best?: number;
  /** PlaceDef.n, the medal it earned there, and the player's best there before this run. */
  place: number; medal: 0 | 1 | 2 | 3; bestHere?: number;
  /** Grabbed from the 3D canvas at the most spectacular moment. */
  still?: string;
}
/** What screens may ask the game to do. Implemented by game.ts. */
export interface GameHost {
  /** LAUNCH: over the Atlantic, nose towards this place (default: the last one chosen). From there on the player goes wherever they like. */
  start(place?: number): void;
  /** Straight to the top of the dive onto a place that has been reached before. */
  dropIn(place: number): void;
  /** Once more: the same place, from the top of the dive, in the picture within 0.2 s. Allowed from the first contact on. */
  retry(): void;
  menu(): void; skipTour(): void;
  watch(entry: { code: string; name: string; score: number }): void;
  makeClip(o: { code: string; name: string; format: 'wide' | 'tall'; onProgress(p: number): void; signal: AbortSignal }): Promise<Blob>;
  setTier(t: QualityTier | 'auto'): void; tier(): { chosen: QualityTier | 'auto'; actual: QualityTier };
  setMuted(m: boolean): void; muted(): boolean;
  /** How the pictures came, as a short text for whoever asks why it was slow (boot/pulse.ts); '' = nothing yet. It is for the clipboard: nothing is sent. */
  report(): string;
  name(): string; setName(n: string): void;
  board: Leaderboard;
}
export interface Screens {
  show(id: ScreenId, data?: { summary?: RunSummary; challenge?: { name: string; score: number; code: string }; entry?: BoardEntry }): void;
  progress(p: number, label: string): void;
  fatal(message: string): void;
  readonly current: ScreenId;
}

// ── Audio (src/audio/engine.ts) ──
export interface AudioFrame {
  sim: SimView; events: readonly SimEvent[]; mode: CameraMode; screen: ScreenId;
  /** Listener. */
  cam: { x: number; y: number; z: number; fx: number; fy: number; fz: number };
  realDt: number; timeScale: number; tour: TourState | null;
  /** As in HudFrame: 0 at the end of the burn, VOYAGE.LENGTH (src/render/voyage.ts) over the Moon; the simulation stands still meanwhile. */
  voyage?: number;
  /** As in HudFrame: figures left until GO. */
  count?: number;
}
export interface AudioEngine {
  /** Works on a live AudioContext or an OfflineAudioContext: schedule everything relative to `now` (seconds on ctx's clock), never ctx.currentTime. */
  update(f: AudioFrame, now: number): void;
  ui(sound: 'hover' | 'click' | 'stamp' | 'tick' | 'cash' | 'record' | 'print', now?: number): void;
  setMuted(m: boolean): void;
  reset(now: number): void;
  readonly output: AudioNode;
}

// ── Clips (src/clip/export.ts) ──
/** Implemented by game.ts: deterministic frame-by-frame playback of a replay. */
export interface ClipHost {
  /** Load a replay at a fixed output size and seek to a few seconds before impact. Returns clip length in seconds. */
  begin(code: string, name: string, w: number, h: number, audio: BaseAudioContext | null, /** Cancelled: rejects at once, end() then puts everything back. */ signal?: AbortSignal): Promise<number>;
  /** Render the next frame (advance 1/fps) and return the composited canvas (3D + HUD). `t` = clip time, also the audio clock. */
  frame(t: number, dt: number): HTMLCanvasElement;
  end(): void;
}
export type ExportClip = (host: ClipHost, o: { code: string; name: string; w: number; h: number; fps: number; onProgress(p: number): void; signal: AbortSignal }) => Promise<Blob>;

// ── Net (src/net/leaderboard.ts) ──
export interface Leaderboard {
  /** Verified all-time top list (from the repo snapshot) merged with locally verified fresh entries and the player's own. Sorted by score desc. */
  top(limit?: number): Promise<BoardEntry[]>;
  /** The other class: runs that destroyed the planet, fastest first (the score encodes the time, see src/sim/score.ts). */
  doom(limit?: number): Promise<BoardEntry[]>;
  /** Best crashes in one place (PlaceDef.n). */
  at(place: number, limit?: number): Promise<BoardEntry[]>;
  /** Latest submissions, newest first. */
  recent(limit?: number): Promise<BoardEntry[]>;
  submit(r: Replay, code: string): Promise<{ ok: boolean; accepted: number; tried: number; id: string }>;
  /** The rank the score would have in its class, or among the runs that came down at a place (PlaceDef.n). 0 = too far down for the list to say, or nobody answered. */
  rank(score: number, place?: number): Promise<number>;
}
export type { InputFrame, Quality };
