/**
 * How fast the ground comes up, from the edge of the air to the roofs: one curve by height, no phase and no clock in it. City metres and seconds, at cruising speed; whoever burns goes through all of it faster (by the root, or there would be nothing to see).
 * What the eye feels is the share of the distance that goes in a second: 0.6 on the globe, 1.8 when the Earth has taken hold, then steadily less because the air gets thicker, 0.5 over the roofs. From CALM down the ship flies at
 * its own speed and nothing else: there a street is a street.
 */
import { DIVE, GLOBE } from '../config.ts';
import { clamp } from './dmath.ts';

/** Metres over the ground below which nothing is added. */
const CALM = 500;
/** How steeply the ordinary line comes in (GLIDE in orbit.ts): sine. */
export const STEEP = 0.616;
/** What the Earth adds at this height to the speed of a ship that does `v` by itself, metres per second. */
export function haste(h: number, v: number): number { if (h <= CALM) return 0; const w = h - CALM, u = Math.max(0, h - GLOBE.TOP); return w * w / (w + 150) * (1.1 + 2 * u / (u + 4_000)) * Math.sqrt(v / DIVE.SPEED); }

/** Seconds from a height down to CALM at cruising speed; heights in steps of a ninth. */
const STEP = 1.12, HEIGHTS: number[] = [CALM], TIMES: number[] = [0];
while (HEIGHTS[HEIGHTS.length - 1] < 120_000) { const k = HEIGHTS.length - 1, a = HEIGHTS[k], b = a * STEP; let t = TIMES[k]; for (let i = 0; i < 4; i++) t += (b - a) / 4 / (STEEP * (DIVE.SPEED + haste(a + (b - a) * (i + 0.5) / 4, DIVE.SPEED))); HEIGHTS.push(b); TIMES.push(t); }
/** Seconds until a ship `h` metres up is down at CALM, if it flies at `speed`. */
export function untilCalm(h: number, speed: number): number { let k = 0; while (k < HEIGHTS.length - 2 && HEIGHTS[k + 1] < h) k++; const a = HEIGHTS[k], f = clamp((h - a) / (HEIGHTS[k + 1] - a), 0, 1); return (TIMES[k] + (TIMES[k + 1] - TIMES[k]) * f) * Math.sqrt(DIVE.SPEED / Math.max(60, speed)); }
/** Seconds until it is on the ground, if it goes on sinking at `sink` metres per second of its own; taking a level flight for a slow fall. */
export const untilGround = (h: number, speed: number, sink: number): number => (h > CALM ? untilCalm(h, speed) : 0) + clamp(h, 0, CALM) / Math.max(60, sink);
