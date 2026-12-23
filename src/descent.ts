/**
 * The programme of the way down: between which heights the instruments, the signs, the glow, the sound change. One look shows that no two of them do it together, and that is the point:
 * from orbit to the street is one shot, and nobody may be able to say in which picture the game went from one space to the other. No phase and no clock in here (fall.ts says why).
 */
import { DIVE, GLOBE } from './config.ts';
import { realHeight } from './fall.ts';
import type { SimView } from './types.ts';

/** Real metres above the ground: here it begins, here it is done. */
export type Span = readonly [from: number, to: number];
const KM = 1000, clamp = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0);
export const WAY = {
  /** Signs over the other places, the ring ship, the Moon and whatever floats up there go. */ others: [1_120 * KM, 740 * KM],
  /** Nobody needs to be told any more what the hands can do. */ hints: [980 * KM, 660 * KM],
  /** The sign of the place ahead goes. */ goal: [790 * KM, 590 * KM],
  /** The little globe goes. */ globe: [550 * KM, 310 * KM],
  /** The bar no longer says how far it is but what is left in the tank. */ range: [400 * KM, 190 * KM],
  /** The ship unfolds its fins. */ fins: [240 * KM, 95 * KM],
  /** From orbital speed to that of a rocket falling on a town. */ speed: [230 * KM, 8 * KM],
  /** The lines that a burn draws through space thin out. */ lines: [560 * KM, 250 * KM],
  /** Where the air is thick enough it becomes lines itself, */ streaks: [33 * KM, 8.4 * KM],
  /** and here shreds of cloud fly at the lens. */ shreds: [12.5 * KM, 7.7 * KM],
  /** The name of the town comes, and what gold costs there: once its clouds are where they belong (LOOK.cumulus). */ town: [46 * KM, 25 * KM],
  /** Coins hang in the sky. */ coins: [30 * KM, 14 * KM],
  /** Prices stand over whatever is worth hitting. */ prices: [17 * KM, 10 * KM],
  /** Where the nose will hit. */ mark: [13.5 * KM, 9 * KM],
  /** At the edge of the picture: which way the town is. */ arrow: [11 * KM, 7 * KM],
} as const satisfies Record<string, Span>;
/** 0 above the span .. 1 below it, soft at both ends and even on the scale on which a fall is felt, where every halving of the height counts the same. */
export function past(h: number, [from, to]: Span): number { const x = clamp(Math.log(from / Math.max(1, h)) / Math.log(from / to)); return x * x * (3 - 2 * x); }

/** How much air there is, the way eyes and ears count it: none above 140 km, all of it from 9 km down. */
export const airAt = (h: number): number => past(h, [140 * KM, 9 * KM]);
/** What the air does to the hull: begins to glow at 125 km, half of it is there at 87, is brightest at 55, half of it is left at 33 and nothing at 22. */
export const glowAt = (h: number): number => past(h, [125 * KM, 60 * KM]) * (1 - past(h, [50 * KM, 22 * KM]));

/** What the air sounds like, one after the other and each into the next: a thin hiss that nobody is sure of, */
export const hissAt = (h: number): number => past(h, [420 * KM, 88 * KM]) * (1 - past(h, [58 * KM, 19 * KM]));
/** the roar of a hull that is in its way, */
export const roarAt = (h: number): number => past(h, [112 * KM, 48 * KM]) * (1 - past(h, [34 * KM, 3.6 * KM]));
/** and wind, as one knows it. */
export const windAt = (h: number): number => past(h, [72 * KM, 10.5 * KM]);
/** How much of what is heard aboard, pumps and jets and a cooling hull, is still louder than all that. */
export const cabinAt = (h: number): number => 1 - past(h, [330 * KM, 62 * KM]);

/** Orbital speed, km/s, and what a full burn adds: just short of leaving for good. */
const ORBIT = 7.8, BURN = 3.2;
/** The dive's own metres per second for each one of the globe's above cruising (flight.ts, arrive). */
export const KEEP = 0.26;
const orbital = (v: number): number => (ORBIT + Math.min(1, Math.max(-2, (v - GLOBE.SPEED) / (GLOBE.BURN_SPEED - GLOBE.SPEED))) * BURN) * 3600;
/** km/h for the display. Up there what a stopwatch on the real Earth would say, over the town that of a falling rocket, and in between one count from the one to the other. */
export function shownSpeed(sim: SimView): number {
  const v = sim.rocket.speed, slow = v * 3.6; if (sim.globe) return orbital(v); if (sim.world !== 'city') return slow; const k = past(realHeight(sim), WAY.speed); return k >= 1 ? slow : Math.exp((1 - k) * Math.log(orbital(GLOBE.SPEED + (v - DIVE.SPEED) / KEEP)) + k * Math.log(Math.max(30, slow)));
}
/** Metres above the ground for the display: real ones up there, those of the town (each of which stands for seven to nine) near its streets. */
export function shownHeight(sim: SimView): number { if (sim.world === 'moon') return sim.rocket.altKm * 1000; const h = realHeight(sim); if (sim.globe || sim.world !== 'city') return h; const q = sim.layout.def.squeeze; return h / q ** past(h, [GLOBE.ENTRY * GLOBE.REAL, GLOBE.TOP * q]); }

/** And what the picture itself does (render/): the same rule, one thing after the other. */
export const LOOK = {
  /** The signs on the globe: rings, beams. */ signs: [940 * KM, 610 * KM],
  /** The ground gets the light of its own hour, and the ship with it. */ light: [440 * KM, 190 * KM],
  /** The clouds of the whole Earth thin out. */ clouds: [260 * KM, 60 * KM],
  /** The houses themselves come up through the photograph of their town. */ town: [205 * KM, 98 * KM],
  /** By night the eye gets used to it: what was a carpet of light becomes streets with lamps. */ lamps: [170 * KM, 12 * KM],
  /** Stars. */ stars: [150 * KM, 74 * KM],
  /** The clouds one falls through. */ cumulus: [86 * KM, 42 * KM],
  /** Black becomes blue, and the haze of the whole Earth that of a street. */ sky: [68 * KM, 9.5 * KM],
} as const satisfies Record<string, Span>;
