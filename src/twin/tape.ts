/**
 * What the worker that counts a run tells the page (pack.ts writes it, mirror.ts reads it): one long row of doubles, exact to the last bit, both sides going through the same lists in the same order, and next to
 * it the words that have not been said before. Every field of SimView has to be named here: a new one that is a plain value needs nothing but its line in the right table, anything else a few words in pack.ts and
 * mirror.ts. tsc complains about a field that is missing, and so does tests/twin.test.ts.
 */
import type { BodyState, ClusterState, Dent, DockView, FuelPool, GlobeView, InputFrame, LedgerItem, OrbitalPiece, RocketState, RunStats, SimView } from '../types.ts';
import type { RecordingSim } from '../sim/sim.ts';

/** n: the first so many doubles of buf count. words: new ones, in the order of their numbers. The buffer goes back when it has been read. */
export interface Tape { buf: ArrayBuffer; n: number; words: string[] }

/** n = number, b = yes or no, s = word, v = a few numbers in a row whose array stays the same. */
export type Kind = 'n' | 'b' | 's' | 'v';
type KindOf<T> = [T] extends [boolean] ? 'b' : [T] extends [string] ? 's' : [T] extends [number] ? 'n' : [T] extends [readonly number[]] ? 'v' : never;
/** Every field of T, except those that are looked after by hand. */
type Table<T, ByHand extends keyof T = never> = { readonly [K in Exclude<keyof T, ByHand>]-?: KindOf<NonNullable<T[K]>> };

export const VIEW: Table<SimView, 'layout' | 'space' | 'start' | 'globe' | 'origin' | 'rocket' | 'stats' | 'doom' | 'dock' | 'ledger' | 'clusters' | 'bodies' | 'orbital' | 'pools' | Lane> = {
  place: 'n', aim: 'n', scale: 'n', crashLeft: 'n', boomIn: 'n', boomOf: 'n', medal: 'n', step: 'n', time: 'n', phase: 's', phaseTime: 'n', sinceImpact: 'n', timeScale: 'n', multiplier: 'n', damage: 'n', total: 'n',
  boomMeter: 'n', boomReady: 'b', boomsUsed: 'n', quake: 'n', bipedAt: 'n', world: 's', failsafes: 'n', meltdownIn: 'n', launchIn: 'n', docked: 'b', fuelMax: 'n', tli: 'n', moonMeter: 'n',
};
/** What a run is saved with, beyond the picture. */
export const RECORD: Table<Omit<RecordingSim, keyof SimView | 'tick' | 'drain' | 'free' | 'hash' | 'frames'>> = { crashSeconds: 'n', settledStep: 'n' };
export const ROCKET: Table<RocketState> = { pos: 'v', prev: 'v', vel: 'v', quat: 'v', prevQuat: 'v', yaw: 'n', pitch: 'n', roll: 'n', speed: 'n', mach: 'n', fuel: 'n', burning: 'b', heat: 'n', altKm: 'n', wrecked: 'b', live: 'b' };
export const STATS: Table<RunStats> = { topSpeed: 'n', impactSpeed: 'n', impactPlace: 's', vehicles: 'n', structures: 'n', collapsed: 'n', props: 'n', booms: 'n', satellites: 'n', biggestChain: 'n', airtime: 'n', donutMetres: 'n', rams: 'n', totalledTwice: 'n' };
export const ORIGIN: Table<NonNullable<SimView['origin']>> = { lat: 'n', lon: 'n', turn: 'n' };
export const DOOM: Table<NonNullable<SimView['doom']>> = { cause: 's', step: 'n' };
export const DOCK: Table<DockView> = { distance: 'n', closing: 'n', closingMax: 'n', rollRate: 'n', targetRate: 'n', rollError: 'n', rollMax: 'n', offAxis: 'n', state: 's' };
export const GLOBE: Table<GlobeView, 'ring' | 'lock'> = { at: 'v', atPrev: 'v', frame: 'v', framePrev: 'v', up: 'v', ahead: 'v', height: 'n', lat: 'n', lon: 'n', range: 'n', falling: 'b' };
export const RING: Table<NonNullable<GlobeView['ring']>> = { at: 'v', quat: 'v' };
export const LOCK: Table<NonNullable<GlobeView['lock']>> = { place: 'n', angle: 'n', bearing: 'n', eta: 'n', reach: 'b' };
export const ITEM: Table<LedgerItem, 'note'> = { key: 's', kind: 's', label: 's', value: 'n', pos: 'v', step: 'n', hero: 'b' };
/** One small number for each cell, vehicle, prop, pickup ... of the place, or thing in space. */
export type Lane = 'cellAlive' | 'cellCluster' | 'vehicleAwake' | 'vehicleWrecked' | 'vehicleGlass' | 'propGone' | 'pickupTaken' | 'spaceTaken' | 'satelliteHit' | 'airborneHit' | 'visitorHit' | 'lunarHit';
export const LANES: { readonly [K in Lane]: SimView[K] extends Uint16Array ? 2 : 1 } = { cellAlive: 1, cellCluster: 2, vehicleAwake: 1, vehicleWrecked: 1, vehicleGlass: 1, propGone: 1, pickupTaken: 1, spaceTaken: 1, satelliteHit: 1, airborneHit: 1, visitorHit: 1, lunarHit: 1 };
/** There can be hundreds of these on the move: written and read by hand, moving = where it is (17 numbers), rare = the rest. The tables are only here so that nobody forgets one. */
export const BODY: { readonly [K in keyof Required<BodyState>]: 'moving' | 'rare' } = {
  pos: 'moving', prev: 'moving', quat: 'moving', prevQuat: 'moving', vel: 'moving',
  id: 'rare', kind: 'rare', ref: 'rare', cell: 'rare', hx: 'rare', hy: 'rare', hz: 'rare', asleep: 'rare', burning: 'rare', mat: 'rare', crumple: 'rare', squash: 'rare', dents: 'rare', lost: 'rare', bend: 'rare', hidden: 'rare',
};
export const CLUSTER: { readonly [K in keyof Required<ClusterState>]: 'moving' | 'rare' } = { pos: 'moving', prev: 'moving', quat: 'moving', prevQuat: 'moving', vel: 'moving', done: 'moving', id: 'rare', struct: 'rare', origin: 'rare', cells: 'rare' };
export const DENT: Table<Dent> = { x: 'n', y: 'n', z: 'n', nx: 'n', ny: 'n', nz: 'n', depth: 'n' };
export const PIECE: Table<OrbitalPiece> = { id: 'n', sat: 'n', pos: 'v', prev: 'v', vel: 'v', r: 'n', landed: 'b' };
export const POOL: Table<FuelPool> = { id: 'n', x: 'n', y: 'n', z: 'n', r: 'n', state: 's', since: 'n' };

/** The same as a list, for whoever goes through it. */
export type Rows = readonly (readonly [name: string, kind: Kind])[];
export const rows = (t: Readonly<Record<string, Kind>>): Rows => Object.entries(t);

/** What an event may be made of: as above, and 'u' nothing, '0' null, 'j' anything else, spelled out; a number = a row of so many numbers. */
export type Part = Exclude<Kind, 'v'> | 'u' | '0' | 'j' | number;
/** Stands for "there is no such field". */
export const NOTHING = -Number.MAX_VALUE;
/** At the end of every list, and of the whole tape. */
export const END = -1, FIN = 20.18;

/** One recorded input as a number, and back. */
export const code = (f: InputFrame): number => f.sx + 8 + (f.sy + 8) * 16 + (f.burn ? 256 : 0) + (f.boom ? 512 : 0);
export const frame = (n: number): InputFrame => ({ sx: (n & 15) - 8, sy: ((n >> 4) & 15) - 8, burn: (n & 256) > 0, boom: (n & 512) > 0 });
