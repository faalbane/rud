/**
 * One number ranks both leaderboards. Ordinary runs score dollars. A run that destroys the planet scores
 * DOOM_BASE minus the sim steps it took, so sorting by score puts every Total Loss above every dollar figure, fastest first.
 */
export const DOOM_BASE = 1_000_000_000_000_000;
/** Longest run we could possibly see, in steps (10 minutes). */
const DOOM_SPAN = 36_000;
/** More than the whole city is worth at the maximum multiplier. */
export const MAX_DOLLARS = 900_000_000_000;

export const doomScore = (steps: number): number => DOOM_BASE - steps;
export const isDoom = (score: number): boolean => score > DOOM_BASE - DOOM_SPAN && score < DOOM_BASE;
/** Seconds of simulated time from launch to the end of the world. */
export const doomSeconds = (score: number): number => (DOOM_BASE - score) / 60;
export function formatDoom(score: number): string {
  const s = doomSeconds(score);
  return s >= 60 ? Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0') : s.toFixed(2) + 's';
}
export const plausible = (score: number): boolean => Number.isSafeInteger(score) && score > 0 && (score <= MAX_DOLLARS || isDoom(score));
