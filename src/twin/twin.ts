/**
 * The page's half of the twin. In flight the page counts for itself, as ever, and tells the worker what the hands do; the worker flies the same run behind it. At the hit the page's own simulation stops, and from then
 * on every picture asks for the steps of the next one and shows what was asked for by the one before: the worker counts while the page draws. The blow of the hit, a tenth of a second in which the world all but stands
 * still, hides the change. A run on record is known in advance: there the worker is a few steps ahead, and a picture takes what it needs.
 *
 * A run is its inputs. Whatever happens to the worker, the page's own simulation still stands where it stopped, and with the inputs since then it gets to the same place: nothing here waits for ever.
 * Used by session.ts; hired in hire.ts; nothing in here knows what a window is.
 */
import type { Known } from '../clip/scout.ts';
import { INPUT_EVERY, SIM_DT } from '../config.ts';
import { replayInput } from '../sim/replay.ts';
import type { RecordingSim } from '../sim/sim.ts';
import type { InputFrame } from '../types.ts';
import { Mirror } from './mirror.ts';
import { AHEAD, type Order, type Word } from './serve.ts';
import { code, frame, type Tape } from './tape.ts';

/** The dry run a film is cut from (clip/scout.ts). away: somebody else is at it. */
export interface Far { away: boolean; readonly done: boolean; learn(k: Known): void; home(): void }
/** What a session (session.ts) shows of itself here. */
export interface Shown { sim: RecordingSim; readonly feed: InputFrame[] | null; readonly film: { readonly scout: Far } | null; input: InputFrame; acc: number; alpha: number }
/** Whoever does the counting: takes orders, and can be sent away. */
export interface Hand { post(o: Order, give: ArrayBuffer[]): void; end(): void }
/** Hires somebody; null = nobody to be had. gone: he has died, or never came. */
export type Agency = (hear: (w: Word) => void, gone: (why: string) => void) => Hand | null;

const NEUTRAL: InputFrame = { sx: 0, sy: 0, burn: false, boom: false };
/** He hears from the flight every so many steps, and more often on the way down. */
const POST = 12, DIVE = 3;
/** Seconds of pictures. HIT: how long the hit may last until he has the crash; STEP: how long anything later. LOST: this long without an answer, and the page goes on by itself. BLINK: a picture counts for this much at most, because nobody was looking or the page itself was held up. */
const HIT = 0.25, STEP = 0.12, LOST = 0.4, BLINK = 0.05;
/** How far behind he may be to be asked for the crash at the hit, and later on, steps. Tries, and steps after the hit until nobody waits for him any more. */
const NEAR = 40, CLOSE = 4, TRIES = 4, GIVE_UP = 360;
/** Share of the time between two pictures that he gets for the steps of one, as a rule and at most: whatever does not fit in there the world is slower. */
const ROOM = 0.85, FULL = 0.97;
/** Share of a picture the page may take to get to where he was, and ms it has at least. */
const HURRY = 0.6, LEAST = 8;
/** So many steps in stock and a run on record goes on at its own speed; with less, more slowly. */
const STOCK = 4;

/** One run, counted here or there. */
export class Relay {
  /** page: here. asked: he is about to take over, the world holds its breath. worker: there. back: he is lost, and the page is on its way to where he was. */
  mode: 'page' | 'asked' | 'worker' | 'back' = 'page';
  private readonly own: RecordingSim; private mirror: Mirror | null = null;
  /** Everything the hands have done, one number for every third step, and how much of it he knows. The step he was sent to last, and the one he is known to have reached. */
  private readonly log: number[]; private sent = 0; private told = -1; private heard = -1; private begun = false;
  /** Tapes that have come and not been looked at. Read ones, on their way back to him. */
  private tapes: { step: number; tape: Tape; mark: number }[] = []; private spare: ArrayBuffer[] = [];
  /** What the next picture shows: so many steps more, and how far into the last one. The step he has been asked for. */
  private due = 0; private then = -1; private at = 0;
  /** Seconds the pictures have been waiting, and how long they will. */
  private wait = 0; private patience = 0; private tries = 0;
  /** Seconds from picture to picture, his ms for a step; steps and ms in the dive, here and there. */
  private beat = 1 / 60; cost = 0; readonly pace = { here: 0, there: 0 };

  constructor(private readonly twin: Twin, private readonly s: Shown, readonly id: number) { this.own = s.sim; this.log = s.sim.frames.map(code); }

  /** Time passes: `seconds` of the world in `real` seconds of a picture. */
  advance(seconds: number, real: number, read: (() => InputFrame) | null, most: number): void {
    const { s, own } = this; this.beat += (Math.min(real, 0.1) - this.beat) * 0.1;
    if (this.mode === 'back' && !this.caughtUp(real)) return;
    if (this.mode === 'page' && s.feed && own.sinceImpact >= 0) this.taken();
    if (this.mode === 'asked' && !this.taken()) { if (this.waited(real) <= this.patience) { this.rest(s.acc + seconds); return; } this.mode = 'page'; this.twin.note(`not there at step ${own.step}`); }
    if (this.mode === 'worker') { if (s.feed) this.watch(seconds, real, most); else this.lead(seconds, real, read, most); } else if (this.mode === 'page') this.fly(seconds, read, most);
  }
  private waited(real: number): number { return (this.wait += Math.min(real, BLINK)); }
  /** What is left over after the last whole step; more than one is lost. */
  private rest(acc: number): void { this.s.acc = Math.min(acc, SIM_DT * 0.999); this.s.alpha = this.s.acc / SIM_DT; }

  // ───────────── the page counts ─────────────
  private fly(seconds: number, read: (() => InputFrame) | null, most: number): void {
    const { s, own } = this, dive = own.phase === 'approach', from = performance.now(), at = own.step; s.acc += seconds;
    for (let n = 0; s.acc >= SIM_DT; n++) {
      if (n >= most) { s.acc = 0; break; } const flying = own.sinceImpact < 0; this.count(read); s.acc -= SIM_DT;
      if (flying && own.sinceImpact >= 0) { if (!s.feed && this.heard >= own.step - NEAR) this.ask(HIT); this.rest(s.acc); break; }
    }
    s.alpha = s.acc / SIM_DT; if (this.mode !== 'page' || !this.begun) return; const since = own.sinceImpact;
    if (dive && since < 0 && own.step > at) this.pace.here += ((performance.now() - from) / (own.step - at) - this.pace.here) * 0.05;
    if (since > GIVE_UP) { this.quit(); return; } // he is of no use
    if (!s.feed && since > 0 && this.tries < TRIES && this.heard >= own.step - CLOSE) { this.ask(STEP); return; } // he was not there at the hit, but he is now
    if (s.feed ? since >= 0 : own.step - this.told >= (since >= 0 ? 1 : own.phase === 'orbit' ? POST : DIVE)) this.tell(false);
  }
  /** One step of the page's own simulation: with what the hands do, or did. */
  private count(read: (() => InputFrame) | null): void {
    const { s, own, log } = this; if (own.step % INPUT_EVERY === 0) { const k = own.step / INPUT_EVERY; s.input = k < log.length && own.phase !== 'settled' ? frame(log[k]) : this.hands(own, own.step, read); if (k >= log.length) log.push(code(s.input)); } own.tick(s.input);
  }
  private hands(sim: RecordingSim, step: number, read: (() => InputFrame) | null): InputFrame { return sim.phase === 'settled' ? NEUTRAL : this.s.feed ? replayInput(this.s.feed, step) : read ? { ...read() } : NEUTRAL; }
  /** Hands over what he does not know yet. */
  private tell(tape: boolean): void {
    const { own, s, log } = this, bufs = this.spare; this.spare = []; this.told = own.step; const add = s.feed ? [] : log.slice(this.sent); this.sent = log.length;
    this.twin.post({ t: 'on', id: this.id, to: s.feed ? own.step + AHEAD : own.step, add, tape, mark: tape, bufs }, bufs);
  }
  /** He is there and listens: everything from the beginning. */
  begin(): void { if (this.begun) return; this.begun = true; const { s, own } = this; this.twin.post({ t: 'run', id: this.id, start: own.start, feed: s.feed ? s.feed.map(code) : null }, []); if (!s.feed) this.tell(false); this.twin.scout(s); }

  // ───────────── from hand to hand ─────────────
  private ask(patience: number): void { this.mode = 'asked'; this.wait = 0; this.patience = patience; this.tries++; this.tell(true); }
  /** Has he got to the step the page is at? Then it looks at the mirror from now on. */
  private taken(): boolean {
    const { s, own, tapes } = this; while (tapes.length && tapes[0].step < own.step) this.turn(tapes.shift()!); if (!tapes.length || tapes[0].step !== own.step) return false;
    const t = tapes.shift()!; this.turn(t); if (t.mark && t.mark !== own.hash()) { this.twin.oops('two of one run, and they do not agree'); this.quit(); return false; }
    this.mirror!.drain(); this.at = own.step; this.wait = this.due = 0; this.then = -1; s.sim = this.mirror!; this.mode = 'worker'; this.twin.note(`took over ${own.sinceImpact} steps after the hit`); return true;
  }
  private turn(t: { tape: Tape }): void { const m = (this.mirror ??= new Mirror(this.own.start, this.own.space)); m.tape = t.tape; m.tick(); this.spare.push(t.tape.buf); }

  // ───────────── the worker counts ─────────────
  /** Shows what the last picture has asked for, and asks for the next one. */
  private lead(seconds: number, real: number, read: (() => InputFrame) | null, most: number): void {
    const { s } = this, { twin } = this; if (this.due) {
      const t = this.tapes.shift(); if (!t) { twin.late++; if (this.waited(real) > LOST) this.lost('no answer'); return; } // the same picture of the world again: it gets slower, it does not jump
      this.wait = 0; this.turn(t);
    } if (this.then >= 0) s.alpha = this.then; twin.shown++;
    const beat = this.beat * 1000, { cost } = this, cap = cost ? Math.min(most, Math.max(1, Math.floor((beat * FULL) / cost))) : most; let n = 0; s.acc += cost ? Math.min(seconds, ((beat * ROOM) / cost) * SIM_DT) : seconds; while (s.acc >= SIM_DT && n < cap) { n++; s.acc -= SIM_DT; }
    s.acc = Math.min(s.acc, SIM_DT * 0.999); this.due = n; this.then = s.acc / SIM_DT; if (!n) return;
    const add: number[] = [], bufs = this.spare; this.spare = []; for (let k = this.at; k < this.at + n; k++) if (k % INPUT_EVERY === 0) { s.input = this.hands(s.sim, k, read); const c = code(s.input); this.log.push(c); add.push(c); }
    this.at += n; twin.post({ t: 'on', id: this.id, to: this.at, add, tape: true, mark: false, bufs }, bufs);
  }
  private watch(seconds: number, real: number, most: number): void {
    const { s, tapes } = this; let n = 0; s.acc += seconds * Math.min(1, (tapes.length + 1) / STOCK);
    while (s.acc >= SIM_DT && n < most) { const t = tapes.shift(); if (!t) { this.twin.late++; if (this.waited(real) > LOST) { this.lost('no answer'); return; } break; } this.wait = 0; this.turn(t); n++; s.acc -= SIM_DT; }
    this.twin.shown++; this.rest(s.acc); s.input = this.hands(s.sim, s.sim.step, null); if (!n) return; const bufs = this.spare; this.spare = []; this.twin.post({ t: 'on', id: this.id, to: s.sim.step + AHEAD, add: [], tape: true, mark: false, bufs }, bufs);
  }
  /** What he says. */
  hear(w: Word): void {
    if (w.t === 'sorry') this.lost(w.why); else if (w.t === 'here') { if (this.own.phase === 'approach' && w.step > this.heard && this.heard > 0) this.pace.there += (w.ms / (w.step - this.heard) - this.pace.there) * 0.05; this.heard = w.step; }
    else if (w.t === 'at') { this.tapes.push(w); this.heard = w.step; const n = this.s.feed ? 1 : this.mode === 'worker' ? this.due : 0; if (n) this.cost += (w.ms / n - this.cost) * (this.cost ? 0.2 : 1); }
  }

  // ───────────── and back ─────────────
  /** He does not come along any more. */
  private quit(): void { this.tapes = []; this.spare = []; this.begun = false; this.heard = -1; this.tries = TRIES; if (this.mode !== 'back') this.mode = 'page'; this.twin.leave(this); }
  /** Without him from now on. */
  lost(why: string): void { if (this.mode === 'back') return; const led = this.mode === 'worker'; this.quit(); if (led) this.mode = 'back'; this.twin.failed(why); }
  /** The page's own simulation goes to where the last picture was, a slice per picture: the world stands still meanwhile, everything else goes on. */
  private caughtUp(real: number, all = false): boolean {
    const { own, s } = this, seen = this.mirror!.step, to = all ? Math.max(this.at, seen) : seen, most = Math.max(LEAST, Math.min(real, BLINK) * 1000 * HURRY), t = performance.now(); while (own.step < to && (all || performance.now() - t < most)) { this.count(null); if (own.step <= seen) own.drain(); } if (own.step < to) return false;
    s.sim = own; this.mirror = null; this.mode = 'page'; return true;
  }
  /** Somebody turns the pages by hand (tests): the page counts for itself again, at once, with whatever the hands have done already. */
  home(): void { const led = this.mode === 'worker' || this.mode === 'back'; this.quit(); if (led) this.caughtUp(0, true); }
  /** The run is over, and whoever has it frees s.sim. */
  end(): void { this.twin.leave(this); if (this.s.sim !== this.own) this.own.free(); }
}

export class Twin {
  /** What has happened lately; pictures of crashes he has counted, and how many of them had to show the world of the last one again. */
  readonly diary: string[] = []; shown = 0; late = 0;
  private hand: Hand | null = null; private up = false; private run: Relay | null = null; private runs = 0; private place = 0; private fails = 0; private bell: ReturnType<typeof setTimeout> | undefined; private far: { id: number; scout: Far } | null = null;
  /** engine: the physics engine, as this page has compiled it. drag: see serve.ts. nap: seconds without a run after which he goes home, and takes his memory with him. */
  constructor(private readonly agency: Agency, private readonly o: { engine?: unknown; drag?: number; nap?: number } = {}) {}

  private hire(): void {
    if (this.hand || this.fails > 1) return; const hand = this.agency((w) => { if (hand === this.hand) this.hear(w); }, (why) => { if (hand === this.hand) { const r = this.run; this.failed(why); r?.lost(why); } });
    if (!hand) { this.fails = 9; return; } this.hand = hand; hand.post({ t: 'up', engine: this.o.engine, drag: this.o.drag }, []); if (this.place) hand.post({ t: 'place', place: this.place }, []);
  }
  /** Somebody may come down there. */
  prepare(place: number): void { if (place === this.place || place < 1) return; this.place = place; this.hand?.post({ t: 'place', place }, []); }
  /** A run begins, or is on: he comes along. Null = this one the page does alone. */
  follow(s: Shown): Relay | null {
    if (this.fails > 1 || s.sim.sinceImpact >= 0 || s.sim.phase === 'settled') return null; clearTimeout(this.bell); this.hire(); if (!this.hand) return null;
    this.run = new Relay(this, s, ++this.runs); if (this.up) this.run.begin(); return this.run;
  }
  /** A film begins: what is going to happen in it? If he is there, he finds out, and the page need not. */
  scout(s: Shown): void { const S = s.film?.scout; if (!S || !s.feed || S.done || S.away || !this.up) return; this.recall(this.far?.scout); S.away = true; this.far = { id: ++this.runs, scout: S }; this.post({ t: 'scout', id: this.far.id, start: s.sim.start, feed: s.feed.map(code) }, []); }
  /** Nobody wants to know any more. */
  recall(S?: Far): void { if (!this.far || this.far.scout !== S) return; this.post({ t: 'end', id: this.far.id }, []); this.far = null; S.home(); }
  leave(r: Relay): void { if (this.run !== r) return; this.run = null; this.hand?.post({ t: 'end', id: r.id }, []); if (this.o.nap) this.bell = setTimeout(() => { if (!this.run) this.dismiss(); }, this.o.nap * 1000); }
  post(o: Order, give: ArrayBuffer[]): void { this.hand?.post(o, give); }

  private hear(w: Word): void {
    if (w.t === 'ready') { this.up = true; this.run?.begin(); } else if (w.t === 'sorry' && !w.id) { const r = this.run; this.failed(w.why); r?.lost(w.why); }
    else if (this.far?.id === w.id) { const { scout: S } = this.far; if (w.t === 'known') { S.learn(w.known); if (w.known.done) { S.away = false; this.far = null; } } else this.recall(S); } else if (this.run?.id === w.id) this.run.hear(w);
  }
  dismiss(): void { this.recall(this.far?.scout); this.hand?.end(); this.hand = null; this.up = false; }
  /** Twice, and he does not come again in this page. */
  failed(why: string): void { if (!this.hand) return; this.fails++; this.note(why); this.dismiss(); }
  oops(why: string): void { this.fails = 9; this.note(why); console.warn('[twin]', why); }
  note(what: string): void { this.diary.push(what); if (this.diary.length > 40) this.diary.shift(); }
  /** For the curious. cost: his ms for a step of the crash; here, there: ms for a step of the dive, by the page and by him. */
  get state(): { is: string; shown: number; late: number; cost: number; here: number; there: number } { const { run: r, shown, late } = this; if (r) Object.assign(this.last, { cost: r.cost, here: r.pace.here, there: r.pace.there }); return { is: r?.mode ?? (this.up ? 'ready' : this.hand ? 'coming' : this.fails > 1 ? 'gone' : 'away'), shown, late, ...this.last }; }
  private last = { cost: 0, here: 0, there: 0 };
}
