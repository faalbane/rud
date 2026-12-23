/**
 * How far the fall from the globe into a town has come. Whatever changes on the way down (instruments, sound, light, lens) goes by this and never by a phase or a clock:
 * the way from orbit to the street is one shot, and nobody may be able to point at the picture in which the game changes from one space to the other.
 */
import { GLOBE } from './config.ts';
import { overGround } from './sim/globe.ts';
import type { SimView } from './types.ts';

/** Real metres above the ground, the same in both spaces: 1,274 km at the launch, 573 km at the edge of the air, where the space of the town begins, 11 km at 1,400 m over its streets (its metres stand for seven to nine real ones). The ground is a ball: far out the height is not rocket.pos[1]. */
export const realHeight = (sim: SimView): number => { if (sim.globe) return sim.globe.height * GLOBE.REAL; const p = sim.rocket.pos; return Math.max(0, overGround(p[0], p[1], p[2], sim.scale)) * sim.scale; };
const TOP = Math.log(1_500 * GLOBE.REAL), DOWN = Math.log(1_400 * 8);
/** 0 from 950 km up .. 1 from 11 km down, smooth and monotonous in the height. Nothing on the Moon. */
export function fallen(sim: SimView, height = realHeight(sim)): number { if (sim.world === 'moon') return 0; const x = Math.min(1, Math.max(0, (TOP - Math.log(Math.max(1, height))) / (TOP - DOWN))); return x * x * (3 - 2 * x); }
