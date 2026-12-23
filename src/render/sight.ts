/** What every module wants to know about the picture before it decides what to draw: how many pixels a thing gets. Written by the engine. */
import type * as THREE from 'three';

export const SIGHT = {
  /** Rows of the picture that is being shaded. */ rows: 1080,
  /** Nobody is waiting: photographs, films, tests. Work that a flight spreads over a few pictures is done at once. */ whole: false,
  /** Below 1 the machine is too slow for the picture: coarser things from closer by. The governor in quality.ts moves it, a little at a time. */ ease: 1,
};
/** Pixels that one metre seen face on takes up at a distance of one metre, in the middle of the picture. */
export const pixels = (c: THREE.PerspectiveCamera): number => SIGHT.rows * 0.5 * c.projectionMatrix.elements[5];
