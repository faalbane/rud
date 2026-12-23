import type * as THREE from 'three';
import type { Phase, PlaceLayout, Quality, SimEvent, SimView } from '../types.ts';

/** Passed to every render module each frame. */
export interface FrameCtx {
  sim: SimView;
  /** Interpolation factor between body.prev and body.pos (0..1). */
  alpha: number;
  /** Presentation seconds elapsed this frame, scaled by slow motion (use for FX) and unscaled (use for UI/camera). */
  dt: number; realDt: number;
  /** Accumulated scaled time. */
  time: number;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  quality: Quality;
  phase: Phase;
  /** Damaged-area focus point the director is looking at (for LOD/shadow centring). */
  focus: THREE.Vector3;
  /** A flight, not a film: seconds of the way to the Moon (voyage.ts) while it lasts, otherwise -1. */
  voyage?: number;
  /** How much of the town is in the picture, 0 to 1, and whether its sky is: on the way down it comes up through the photograph that the Earth has of it. The stage says so. */
  town?: number; dome?: boolean;
}

/** A visual module. Must be cheap when idle, must never allocate per frame in hot paths, must support reset() for instant retry. */
export interface RenderModule {
  readonly object: THREE.Object3D;
  update(f: FrameCtx): void;
  onEvents?(events: readonly SimEvent[], f: FrameCtx): void;
  /** Return to pristine state (new run / replay). */
  reset?(): void;
  setQuality?(q: Quality): void;
}

/**
 * Handed to every module when it is made. early(o): the driver may begin with the programs of these meshes. It needs seconds for some of them, so make materials first and hang them on meshes, call this, and only then ask for
 * files, after files(): that lets modules in by turns, in the order of need. (Uniforms can be filled in later, and what the meshes are made of, too: a program depends on the source, the defines, and whether there are normals.)
 */
export interface StageCtx { renderer: THREE.WebGLRenderer; quality: Quality; early?(o: THREE.Object3D): void; files?(): Promise<void> }
/**
 * A module of the city is made ONCE, at boot, for the biggest place there is: it fetches its own assets, builds its materials, and allocates its
 * buffers (limits: LIMITS in src/config.ts). load() then only writes numbers into what exists. It is a generator: every `yield` is a point where the
 * frame may be cut, with 2 ms of work or less in between; it never compiles, never awaits, never makes a new texture or buffer. Nobody sees the
 * city while it runs. Every material must hang on a mesh somewhere under `object` from the start (count = 0 or visible = false is fine), so
 * that the driver can be made to build its programs before anybody plays.
 */
export interface PlaceModule extends RenderModule {
  load(l: PlaceLayout): Generator<void, void, void>;
  /** What comes a moment after load() (the Earth around the place from close by, the names on the houses) is in the picture. For whoever cannot wait: photographs, films, tests. */
  there?(place: number): Promise<void>;
}
export type PlaceModuleFactory = (c: StageCtx) => Promise<PlaceModule>;
