import type * as THREE from 'three';
import type { Phase, Quality, SimEvent, SimView } from '../types.ts';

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
