/**
 * After the crash: a drive past what it cost, low and looking down on it, so that pile-up, fires and prices can be read. Every stop is one straight run along the street, from half a block before the damage to just past it, and an amount pops up in the moment its thing
 * comes into the picture. It stops where there is something to see: a hole with half a tower round it, a heap of cars, a fire; the price of a lot that is empty now goes to the last view. The dearest comes last, then one look at the whole of it while the total lands.
 * Six to nine seconds. The closing view stays, breathing slowly, behind the invoice.
 */
import * as THREE from 'three';
import type { TourState } from '../../contracts.ts';
import type { LedgerItem, SimView } from '../../types.ts';
import { cellCenter } from '../../sim/city.ts';
import { LIGHT } from '../light/index.ts';
import type { Haze } from './haze.ts';
import { clamp, ease, headTo, lerp, newRig, rad, type Rig, smooth, wrap } from './math.ts';
import { foresee } from '../rubble.ts';
import { PlaceProbe, type Probe, walled } from './probe.ts';
import { Street } from './street.ts';

/** Length of the closing shot of a clip: total, rank and end card. */
export const CLIP_TOUR = { seconds: 3.7 } as const;

/** One run past a group of things: a straight line, and what it is about. */
interface Leg { t0: number; t1: number; a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; fov: number }
interface Group { c: THREE.Vector3; items: LedgerItem[]; worth: number }
/** What is missing of a building: the share that still stands, cells gone, their middle. */
interface Hole { left: number; n: number; x: number; y: number; z: number }
const CELL: [number, number, number] = [0, 0, 0];
const DIRS = 16, FOV = 56, /** Metres above the street: as low as the trees allow, below the roofs. */ HIGH = [8, 13, 17], V = () => new THREE.Vector3();
/** Seconds of driving at most, and of the last look. */
const DRIVE = 6.4, LAST = 1.9, /** Radians the last look comes round. */ TURN = 0.36;
/** Where the label of a thing hangs once it lies on the ground. */
const at = (i: LedgerItem, moon: boolean, out: THREE.Vector3) => out.set(i.pos[0], moon ? i.pos[1] : clamp(i.pos[1], 1.5, 24), i.pos[2]);

export class Tour {
  state: TourState | null = null; readonly rig = newRig(); readonly look = V(); /** A jump in this frame. */ cut = false; /** The multiplier has just landed. */ slam = false; /** The tally of a clip: it ends with the clip. */ brief = false;
  /** Our own list of what stands about: while we plan, bit by bit, the crash camera keeps rewriting its own. */ private readonly street = new Street();
  private legs: Leg[] = []; private wideFrom = 0; private reveals: { item: LedgerItem; t: number }[] = []; private slamAt = 0; private damage = 0; private restP = V(); private restLook = V(); private restT = 0; /** The last look comes round the wreckage: from how far, radians. */ private restTurn = 0; private restLong = 1; private jumped = false; private aim = V();
  private planning: Generator<boolean, TourState> | null = null; private planned = false; private a = V(); private b = V(); private c = V(); private eye = V(); private trial: Leg | null = null; /** Planning has to stop here and take what it has found (performance.now(), 0 = no hurry). */ private until = 0;

  reset(): void { this.state = this.planning = null; this.planned = this.brief = this.jumped = false; this.legs = []; this.reveals = []; }

  /** Looking for good angles takes a while: do it bit by bit while the dust settles, at most `ms` per frame. */
  prepare(sim: SimView, centre: THREE.Vector3, probe: Probe, haze: Haze, tall: number, aspect: number, ms: number): void { const t = performance.now(); this.planning ??= this.plan(sim, centre, probe, haze, tall, aspect, false); foresee('all'); while (!this.planned && performance.now() - t < ms) this.planned = this.planning.next().value === true; foresee(''); }
  start(sim: SimView, centre: THREE.Vector3, probe: Probe, haze: Haze, tall: number, aspect: number, short: boolean): TourState { const g = short ? this.plan(sim, centre, probe, haze, tall, aspect, true) : (this.planning ?? this.plan(sim, centre, probe, haze, tall, aspect, false)); this.planning = null; this.until = short ? 0 : performance.now() + 12; foresee('all'); for (;;) { const r = g.next(); if (r.done) { this.until = 0; foresee(''); return r.value; } } }
  private late(): boolean { return this.until > 0 && performance.now() > this.until; }

  /** Yields false after each slice of work, true once when all that is left is to roll the camera. */
  private *plan(sim: SimView, centre: THREE.Vector3, probe: Probe, haze: Haze, tall: number, aspect: number, short: boolean): Generator<boolean, TourState> {
    this.planned = false; this.brief = short; const street = this.street, moon = sim.world === 'moon', wide = moon ? 2.2 : 1, sun = LIGHT.uSunDir.value, centreOf = centre.clone();
    // What there is to look at. A wreck lies where its price hangs. Of a building half must stand for the hole in it to be a sight; of one that has gone altogether there is a heap at best, and somebody else's label in front of open sky at worst.
    const heap: { x: number; z: number; w: number }[] = [], lying: number[] = []; for (const b of sim.bodies) if (!b.hidden && b.kind === 'vehicle' && b.pos[1] > 3) lying.push(b.pos[0], b.pos[1], b.pos[2], Math.min(6, b.hz * 0.8) + 2); for (const b of sim.bodies) if (!b.hidden && ((b.kind === 'vehicle' && b.crumple > 0.2) || b.kind === 'rocket' || b.kind === 'ring')) heap.push({ x: b.pos[0], z: b.pos[2], w: (b.burning ? 1.8 : 1) * (b.hz > 4 ? 1.8 : 1) });
    const holes = new Map<number, Hole>(); if (!moon) for (const S of sim.layout.structures) { // and where a house came down there is a field of rubble. The hole in it is what one wants to see, not its middle.
      let all = 0, n = 0, x = 0, y = 0, z = 0; const q = CELL; for (let c = 0; c < S.cells; c++) { if (S.mask && !S.mask[c]) continue; all++; if (sim.cellAlive[S.cell0 + c]) continue; n++; cellCenter(S, c, q); x += q[0]; y += q[1]; z += q[2]; } if (!n) continue; x /= n; y /= n; z /= n; holes.set(S.id, { left: 1 - n / all, n, x, y: clamp(y, 1.5, 24), z }); if (n > 14) heap.push({ x, z, w: Math.min(5, n / 30) });
    }
    const hole = (i: LedgerItem): Hole | undefined => (i.kind === 'structure' && !moon ? holes.get(+i.key.slice(1)) : undefined), spot = (i: LedgerItem, out: THREE.Vector3): THREE.Vector3 => { const h = hole(i); return h ? out.set(h.x, h.y, h.z) : at(i, moon, out); }, tagged = (i: LedgerItem): LedgerItem => { const h = hole(i); return h ? { ...i, pos: [h.x, h.y, h.z] } : i; };
    const pile = (x: number, z: number, r: number): number => { let n = 0; for (const h of heap) if ((h.x - x) ** 2 + (h.z - z) ** 2 < r * r) n += h.w; return n; };
    const sight = (i: LedgerItem): number => { if (i.kind !== 'structure' || moon) return 1; const h = hole(i); return h ? clamp(0.12 + 0.88 * smooth(h.left, 0.03, 0.2) * (0.3 + 0.7 * smooth(h.n, 1, 12)) /* a scratch on a long white wall is no sight either */ + 0.09 * Math.min(6, pile(h.x, h.z, 26)), 0, 1.3) : 0.2; };
    const price = (i: LedgerItem) => Math.log10(i.value + 1) + 1.7 * sight(i) + (i.hero ? 1.6 : 0) + (i.kind === 'donut' ? 4 : 0) + (i.kind === 'vehicle' ? 1.6 : i.kind === 'prop' ? 2.1 : 0) - this.a.fromArray(i.pos).distanceTo(centreOf) / 240;
    const cost = new Map<LedgerItem, number>(); for (const i of sim.ledger.values()) if (i.kind !== 'satellite' && i.kind !== 'airborne' && i.kind !== 'bonus' && i.value > 0) cost.set(i, price(i));
    const cap: Record<string, number> = short ? { structure: 3, vehicle: 1, donut: 1 } : { structure: 6, vehicle: 5, prop: 2, donut: 1 }, seen = new Set<string>(), chosen: LedgerItem[] = [];
    for (const i of [...cost.keys()].sort((x, y) => cost.get(y)! - cost.get(x)! || (x.key < y.key ? -1 : 1))) { if ((cap[i.kind] ?? 0) <= 0 || seen.has(i.label)) continue; seen.add(i.label); cap[i.kind]--; chosen.push(i); if (chosen.length >= (short ? 4 : 12)) break; } // one label per joke
    const legs: Leg[] = [], reveals: { item: LedgerItem; t: number }[] = [], rest: LedgerItem[] = []; let t = 0;
    { let top: LedgerItem | null = null; for (const i of chosen) if (sight(i) > 0.4 && (!top || i.value > top.value)) top = i; if (top && !moon) { const p = spot(top, this.b), k = 1.5 + 4 * sight(top); let n = k, x = p.x * k, z = p.z * k; for (const h of heap) if ((h.x - p.x) ** 2 + (h.z - p.z) ** 2 < 45 * 45) { n += h.w * 0.4; x += h.x * h.w * 0.4; z += h.z * h.w * 0.4; } centreOf.set(x / n, centreOf.y, z / n); } } // the last look goes to the dearest thing that is still there and the heap around it, not to the empty middle between two of them
    yield* this.closing(sim, centreOf, probe, haze, tall, heap); // the last view first: that one has to be there in any case
    if (!short) {
      const groups: Group[] = []; for (const i of chosen) { const p = spot(i, V()), g = groups.find((k) => k.c.distanceTo(p) < 62 * wide && k.items.length < 4); if (g) { g.items.push(i); g.c.lerp(p, 1 / g.items.length); g.worth += i.value; } else if (groups.length < 3) groups.push({ c: p, items: [i], worth: i.value }); }
      for (let i = groups.length - 1; i >= 0; i--) { const g = groups[i]; if (groups.length > 1 && !moon && !g.items.some((q) => q.kind === 'structure' || q.kind === 'donut') && g.items.length + pile(g.c.x, g.c.z, 30) < 4) { rest.push(...g.items); groups.splice(i, 1); } } // one bus in the desert is no reason to stop
      groups.sort((x, y) => x.worth - y.worth); // the dearest is what one remembers: it comes last
      for (const g of groups) { let n = 2, x = g.c.x * 2, z = g.c.z * 2; for (const h of heap) if ((h.x - g.c.x) ** 2 + (h.z - g.c.z) ** 2 < 26 * 26) { n += h.w * 0.5; x += h.x * h.w * 0.5; z += h.z * h.w * 0.5; } g.c.x = x / n; g.c.z = z / n; } // not the point between the labels, the heap itself
      const half = Math.atan(Math.tan(rad(FOV / 2)) * (aspect < 1 ? aspect * 1.18 : aspect)) * 0.86, eye = this.eye, sees = (L: Leg, u: number, i: LedgerItem): boolean => { // is it in the picture, and nothing in front of it?
        const p = this.ride(L, u, eye), q = spot(i, this.c), l = q.distanceTo(p), A = this.aim; if (l > 95 * wide || Math.abs(wrap(Math.atan2(q.x - p.x, q.z - p.z) - Math.atan2(A.x - p.x, A.z - p.z))) > half) return false; return (1 - probe.ray(sim, p.x, p.y, p.z, q.x, q.y, q.z)) * l < (i.kind === 'structure' ? 26 : 5) && street.between(p, q) < 0.7;
      };
      const crowd = (L: Leg): number => { const p = this.ride(L, 0.35, eye), A = this.aim, l = Math.hypot(A.x - p.x, A.z - p.z) || 1, dx = (A.x - p.x) / l, dz = (A.z - p.z) / l, k = Math.tan(half); let n = 0; for (const h of heap) { const x = h.x - p.x, z = h.z - p.z, f = x * dx + z * dz; if (f > 7 && f < 60 && Math.abs(x * dz - z * dx) < f * k) n += h.w * (1.3 - f / 60); } return n; }; // how much of the pile-up is in the picture, the nearer the better
      const found: (Leg | null)[] = groups.map(() => null); for (let G = groups.length - 1; G >= 0; G--) { // the dearest first: a slow phone may run out of time
        const g = groups[G], run = (moon ? 120 : 54) * (0.8 + 0.2 * tall), past = moon ? 30 : -3, dust = 0.9 * Math.exp(-0.42 * 1.8 * G); /* the air clears by a third every second once the crash is over */ street.survey(sim.layout, sim, g.c.x, g.c.z, 80); let best = -1.2, leg: Leg | null = null, n = 0;
        const L = (this.trial ??= { t0: 0, t1: 0, a: V(), b: V(), c: V(), fov: FOV }), line = (h: number, s: number, k: number, e: number): void => { const th = (k * 2 * Math.PI) / DIRS, dx = Math.sin(th), dz = Math.cos(th), ox = dz * e * s * wide, oz = -dx * e * s * wide, a = L.a, b = L.b; a.set(g.c.x + ox - dx * run, 0, g.c.z + oz - dz * run); b.set(g.c.x + ox + dx * past, 0, g.c.z + oz + dz * past); a.y = Math.max(0, probe.ground(a.x, a.z)) + h; b.y = Math.max(0, probe.ground(b.x, b.z)) + h * 0.86; L.c.copy(g.c); };
        // First what costs nothing: the sun, the height, how much of the pile-up lies ahead. Then the promising ones, best first, until none can beat what we have: a tenth of all the looking through walls.
        const tries: { v: number; h: number; s: number; k: number; e: number }[] = []; for (const h of HIGH) for (const s of [16, 24, 10, 34]) for (let k = 0; k < DIRS; k++) for (const e of [1, -1]) { const th = (k * 2 * Math.PI) / DIRS; line(h, s, k, e); tries.push({ v: 0.5 - Math.abs(s - 16) * 0.012 - Math.abs(h - 8) * 0.025 + (Math.sin(th) * sun.x + Math.cos(th) * sun.z) * -0.18 + Math.min(1, crowd(L) / 8) * 1.1, h, s, k, e }); } tries.sort((x, y) => y.v - x.v); yield false;
        for (const { v, h, s, k, e } of tries) {
          if (v + 1.4 <= best) break; if (probe instanceof PlaceProbe) probe.focus(g.c.x, g.c.z); if (++n % 6 === 0) { yield false; if (this.late()) break; } line(h, s, k, e); let free = true, score = v;
          for (let q = 0; q <= 7 && free; q++) { const u = q / 7, x = lerp(L.a.x, L.b.x, u), y = lerp(L.a.y, L.b.y, u), z = lerp(L.a.z, L.b.z, u); if (probe.roof(sim, x, y, z, 2.2) > -Infinity || street.top(x, y, z, 1.5) > -Infinity) free = false; } if (!free) continue;
          let vis = 0; for (const i of g.items) vis += sees(L, 0.35, i) ? 1 : sees(L, 0.6, i) ? 0.7 : sees(L, 0.06, i) ? 0.6 : 0;
          score += (vis / g.items.length) * 1.4; if (score <= best) continue; for (let q = 0; q < 16 && free; q++) { const p = this.ride(L, q / 15, this.c); if (street.top(p.x, p.y, p.z, 1.2) > -Infinity) free = false; for (let i = 0; i < lying.length && free; i += 4) if ((lying[i] - p.x) ** 2 + (lying[i + 1] - p.y) ** 2 + (lying[i + 2] - p.z) ** 2 < lying[i + 3] ** 2) free = false; } if (!free) continue; // not through a tree or a bus on its nose
          for (const u of [0.9, 0.05, 0.5, 0.28]) { const p = this.ride(L, u, this.c); score -= Math.min(1.5, haze.along(p, g.c)) * dust + street.cover(p, this.aim, Math.tan(half), Math.tan(rad(FOV / 2))) * 1.6; if (score <= best) break; score -= walled(sim, probe, p, this.aim, FOV, aspect, 20, false, (score - best) / 1.4) * 1.4; if (score <= best) break; } yield false; if (score > best) { best = score; leg = { t0: 0, t1: 0, a: L.a.clone(), b: L.b.clone(), c: g.c.clone(), fov: FOV }; }
        }
        if (!leg || (groups.length > 1 && !moon && crowd(leg) < 3.4 && !g.items.some((i) => sight(i) > 0.45))) continue; // a price tag over an empty lot is no stop
        found[G] = leg; yield false;
      }
      for (let G = 0; G < groups.length; G++) {
        const g = groups[G], leg = found[G]; if (!leg) { rest.push(...g.items); continue; } street.survey(sim.layout, sim, g.c.x, g.c.z, 80);
        const dur = 1.35 + g.items.length * 0.24; leg.t0 = t; leg.t1 = t + dur; legs.push(leg);
        const order: { i: LedgerItem; u: number }[] = []; for (const i of g.items) { let u = 0.05; while (u < 0.8 && !sees(leg, u, i)) u += 0.05; if (u < 0.8) order.push({ i, u }); else rest.push(i); } order.sort((x, y) => x.u - y.u); let last = t; for (const { i, u } of order) { last = Math.min(t + dur - 0.3, Math.max(last + (last === t ? 0.12 : 0.24), t + u * dur)); reveals.push({ item: tagged(i), t: last }); } t += dur; yield false;
      }
      const k = Math.min(1, DRIVE / Math.max(t, 1)); for (const l of legs) { l.t0 *= k; l.t1 *= k; } for (const r of reveals) r.t *= k; t *= k;
      yield true;
    }
    (short ? chosen : rest).forEach((i, n) => reveals.push({ item: tagged(i), t: t + 0.12 + n * 0.16 })); // what no drive could show is at least in the last view
    this.legs = legs; this.wideFrom = t; this.reveals = reveals.sort((x, y) => x.t - y.t); this.damage = sim.damage; this.slamAt = t + (short ? 0.7 : 0.25); this.restT = 0; this.restLong = short ? CLIP_TOUR.seconds : LAST; this.jumped = true; return (this.state = { active: true, t: 0, duration: t + (short ? CLIP_TOUR.seconds : LAST), shown: [], counted: 0, final: sim.total });
  }

  /** The view that says it all: 55 to 110 m off, as high as a street lamp to a fifth floor, the wreckage in front, open air behind it. */
  private *closing(sim: SimView, c: THREE.Vector3, probe: Probe, haze: Haze, tall: number, heap: readonly { x: number; z: number; w: number }[] = []): Generator<boolean, void> {
    const street = this.street;
    const full = (p: THREE.Vector3, d: number): number => { let n = 0; const dx = (c.x - p.x) / d, dz = (c.z - p.z) / d; for (const h of heap) { const x = h.x - p.x, z = h.z - p.z, f = x * dx + z * dz; if (f > 14 && f < 130 && Math.abs(x * dz - z * dx) < f * 0.62) n += h.w * (1.25 - f / 130); } return 1 - Math.exp(-n / 9); }; // is there anything in the picture?
    const sun = LIGHT.uSunDir.value, moon = sim.world === 'moon', g = Math.max(0, probe.ground(c.x, c.z)), P = V(), C = V().set(c.x, g + 5, c.z), Q = V(); let best = 1e9, n = 0; this.restTurn = 0; this.restLook.set(C.x, g + 9, C.z); this.restP.set(c.x + 60, g + 60, c.z + 60); while (probe.roof(sim, this.restP.x, this.restP.y, this.restP.z, 6) > -Infinity && this.restP.y < 500) this.restP.y += 20;
    for (const D of [66, 82, 50, 104]) for (const h of [11, 17, 27, 42]) for (let k = 0; k < 20; k++) {
      if (++n % 8 === 0) { yield false; if (this.late()) return; }
      const a = (k * Math.PI) / 10, d = D * (0.8 + 0.2 * tall) * (moon ? 2 : 1); P.set(c.x + Math.sin(a) * d, 0, c.z + Math.cos(a) * d); P.y = Math.max(g, probe.ground(P.x, P.z)) + h; let s = 1.1 + h * 0.022 + Math.abs(D - 68) * 0.006 + (Math.sin(a) * sun.x + Math.cos(a) * sun.z) * -0.25; if (s - 1.1 >= best || (s -= full(P, d) * 1.1) >= best || probe.roof(sim, P.x, P.y, P.z, 6) > -Infinity || probe.ray(sim, P.x, P.y, P.z, P.x, P.y - h + 1, P.z) < 0.9 || probe.ray(sim, P.x, P.y, P.z, lerp(P.x, C.x, 0.45), g + 3, lerp(P.z, C.z, 0.45)) < 0.9) continue; // open ground below and in front
      const rx = Math.cos(a), rz = -Math.sin(a); for (const u of [0, -0.22, 0.22, -0.42, 0.42]) { Q.set(C.x + rx * u * d, C.y + 1, C.z + rz * u * d); const gap = (1 - probe.ray(sim, P.x, P.y, P.z, Q.x, Q.y, Q.z)) * d; s += Math.min(1, gap / 34) * (u === 0 ? 1.6 : 0.6); if (s >= best) break; } if (s >= best) continue; s += Math.min(1.5, haze.along(P, C)) * 0.4; if (s >= best) continue; s += walled(sim, probe, P, C, 50, 1.6, 26, false, (best - s) / 1.5) * 1.5; if (s >= best) continue; street.survey(sim.layout, sim, P.x, P.z, 34); s += street.between(P, C) * 0.7 + street.corner(P, C, 0.8) * 0.5 + street.cover(P, C, 0.8, 0.45) * 1.2; if (s < best) { best = s; this.restP.copy(P); }
    }
    street.survey(sim.layout, sim, this.restP.x, this.restP.z, 60); for (const k of [1, 0.6, 0.3]) for (const e of [1, -1]) { // a drive that settles, not a photograph: as far round as the way is free
      if (this.restTurn) return; let free = true; for (let u = 0.1; u < 1.05; u += 0.1) { this.round(TURN * k * e * u, Q); const f = Math.max(g, probe.ground(Q.x, Q.z)); if (probe.roof(sim, Q.x, Q.y, Q.z, 4) > -Infinity || probe.roof(sim, Q.x, f + 2, Q.z, 2) > -Infinity /* open ground below: on a roof stand boards, tanks and masts nobody here knows of */ || street.top(Q.x, Q.y, Q.z, 1.5) > -Infinity || probe.ray(sim, Q.x, Q.y, Q.z, lerp(Q.x, C.x, 0.7), g + 4, lerp(Q.z, C.z, 0.7)) < 0.9) { free = false; break; } } if (free) this.restTurn = TURN * k * e;
    }
  }

  update(dt: number): Rig {
    const T = this.state!, was = T.t, r = this.rig; T.t += dt; this.cut = this.jumped; this.jumped = this.slam = false;
    if (T.active) {
      const L = this.legs.find((l) => T.t < l.t1), before = this.legs.find((l) => was < l.t1); if (L !== before) this.cut = true;
      if (L) { // along the street, eyes on the goods, then on the road ahead
        this.ride(L, clamp((T.t - L.t0) / (L.t1 - L.t0), 0, 1), r.p); this.turn(this.aim, L.fov, this.cut ? 1 : 1 - Math.exp(-9 * dt));
      } else { this.restT += dt; this.view((1 - Math.min(1, this.restT / this.restLong)) ** 2); }
      while (this.reveals.length && this.reveals[0].t <= T.t) T.shown.push({ item: this.reveals.shift()!.item, at: T.t });
      // Count: races ahead early, lands on the sum before the multiplier as the last shot opens, then the multiplier slams it home.
      const d = this.damage, m = T.final; T.counted = T.t < this.slamAt ? d * (1 - (1 - clamp(T.t / Math.max(0.1, this.slamAt - 0.15), 0, 1)) ** 2.2) : d + (m - d) * ease((T.t - this.slamAt) / 0.42); if (was < this.slamAt && T.t >= this.slamAt && m > d * 1.001) this.slam = true;
      if (T.t >= T.duration) { T.active = false; T.counted = m; }
    } else { this.restT += dt; this.view(0); } return r;
  }
  /** Where the camera is after the share u of a leg, and what it turns to (left in `aim`). */
  private ride(L: Leg, u: number, p: THREE.Vector3): THREE.Vector3 { const e = 1 - (1 - u) ** 1.18, l = L.a.distanceTo(L.b) || 1; p.lerpVectors(L.a, L.b, e); const k = 0.1 + 0.32 * smooth(e, 0.6, 1), x = p.x + ((L.b.x - L.a.x) / l) * 36, z = p.z + ((L.b.z - L.a.z) / l) * 36; this.aim.set(lerp(L.c.x, x, k), lerp(Math.min(L.c.y, 9), Math.max(1, p.y - 14), k), lerp(L.c.z, z, k)); return p; }
  /** Behind the invoice: the same view, breathing. It goes nowhere, so it never ends up in a wall. */
  private view(left: number): void { const t = this.restT; this.round(0.05 * Math.sin(t * 0.11) + this.restTurn * left, this.rig.p).y += 0.6 * Math.sin(t * 0.17); this.turn(this.restLook, 50, 1); }
  /** The last view, turned round what it is about: the further, the higher and the wider. */
  private round(turn: number, out: THREE.Vector3): THREE.Vector3 { const d = this.a.copy(this.restP).sub(this.restLook), c = Math.cos(turn), s = Math.sin(turn), k = 1 + 0.5 * Math.abs(turn); return out.set(this.restLook.x + (d.x * c + d.z * s) * k, this.restP.y + 9 * Math.abs(turn), this.restLook.z + (d.z * c - d.x * s) * k); }
  private turn(to: THREE.Vector3, fov: number, k: number): void { if (k >= 1) this.look.copy(to); else this.look.lerp(to, k); const r = this.rig, d = this.b.copy(this.look).sub(r.p); headTo(r, wrap(Math.atan2(-d.x, -d.z)), Math.atan2(d.y, Math.hypot(d.x, d.z)), 0); r.fov = fov; }

  /** A key was pressed: the last view, every label counted, in this very frame. */
  skip(): void { const T = this.state; if (!T?.active) return; for (const r of this.reveals.splice(0)) T.shown.push({ item: r.item, at: T.t }); T.active = false; T.t = T.duration; T.counted = T.final; this.legs = []; this.restT = 0; this.jumped = true; }
  /** Straight to the closing view of a crash that is over. */
  over(sim: SimView, centre: THREE.Vector3, probe: Probe, haze: Haze, tall: number): void { const g = this.closing(sim, centre, probe, haze, tall); while (!g.next().done); this.legs = []; this.reveals = []; this.restT = 0; this.jumped = true; this.state = { active: false, t: 99, duration: 1, shown: [], counted: sim.total, final: sim.total }; }
}
