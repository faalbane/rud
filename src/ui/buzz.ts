/**
 * The crash in the hand, on telephones whose browser lets a page have the motor (Android; iPhones do not). Only what happens to the player's own ship and the largest bangs, each strong enough to be told
 * from the last one: a motor that never stops is felt as nothing, and it is warmth and battery.
 */
import { isMobile } from '../render/quality.ts';
import type { SimEvent } from '../types.ts';

const able = typeof navigator === 'object' && typeof navigator.vibrate === 'function' && isMobile() && !matchMedia('(prefers-reduced-motion: reduce)').matches;
let until = 0, rank = 0;
/** ms on, off, on. While one is going only a more important one gets through, and after it the hand has a moment of peace. */
function beat(weight: number, ...ms: number[]): void {
  const now = performance.now(); if (now < until && weight <= rank) return;
  rank = weight; until = now + 140; for (const m of ms) until += m; navigator.vibrate(ms);
}
/** Call it with what has just happened, once the page has been touched (before that browsers refuse, and say so). */
export function buzz(events: readonly SimEvent[]): void {
  if (!able) return;
  for (const e of events) switch (e.t) {
    case 'doom': beat(9, 160, 60, 700); break;
    case 'impact': if (e.surface === 'water') beat(8, 120); else beat(8, 70, 40, 240); break;
    case 'boom': beat(7, 25, 70, 280); break;
    case 'satellite': beat(5, 45); break;
    case 'dock': if (e.state === 'contact') beat(5, 20, 60, 35); break;
    case 'explosion': if (e.radius > 26) beat(4, Math.min(140, 20 + e.radius)); break;
    case 'slam': if (e.strength > 0.5) beat(3, 20 + 30 * Math.min(1, e.strength)); break;
    case 'mach': if (e.pos[1] < 1_300) beat(1, 14); break; // higher up there is no air to feel it in
  }
}
