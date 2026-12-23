/** One message at a time: a few words and at most one dry line. Large beside the ship while flying, small at the upper edge while things break (the middle belongs to the ship, and then to the crash). What was picked up is said at the lower edge, in two words, and gone within a second. */
import type { HudFrame } from '../contracts.ts';
import { realHeight } from '../fall.ts';
import type { SimEvent } from '../types.ts';
import { money, multiplierText } from './format.ts';
import { CALM, clamp, easeOut, lerp, smooth, text, wrap, type Ctx, type Stage } from './ink.ts';
import { SANS } from './fonts.ts';
import { slam, slamWidth, type SlamStyle } from './slam.ts';

interface Msg { big: string; line: string; style: SlamStyle; rank: number; hold: number; at: number; key: string; n: number; value: number; /** Of the usual size. */ k: number; }
type Say = Partial<Omit<Msg, 'big' | 'at'>>;
/** What the insurance has to say about things that were up there. By satellite type. */
const ORBIT: Record<string, string> = { comsat: 'Four hundred channels. All of them static.', spy: 'Officially a weather satellite.', telescope: 'It saw you coming.', cubesat: 'That was somebody’s thesis.', station: 'Breakfast is no longer included.', dish: 'Your video call has dropped. So has the satellite.', roadster: 'It had one careful owner.', ringship: 'That was not docking.', toolbag: 'We have been looking for that.' };
const SKY: Record<string, string> = { blimp: 'The blimp has been discontinued.', weatherballoon: 'It was, in fact, a weather balloon.', drone: 'Your parcel has been delayed.', banner: 'The banner said WILL YOU MARRY ME.' };
/** How many cars, how many bangs in a row are worth a word, and which. */
const PILE: Record<number, string> = { 12: 'One claim form.', 30: 'Nobody exchanged details.', 60: 'Traffic is expected to improve.' }, CHAIN: Record<number, string> = { 5: '', 12: 'This was explained on the label.', 25: 'The fire department has gone home.' };
/** Bangs that go off because something else did. */
const LINKED = new Set(['tank', 'gas', 'vehicle', 'transformer', 'fireworks', 'propane', 'tnt', 'reactor']);
/** On the way down, between these heights (real metres), there is only the view: nobody says anything unless it is about something the player has just done himself. */
const QUIET = [620_000, 5_000] as const, DONE = new Set<SimEvent['t']>(['pickup', 'satellite', 'airborne', 'visitor', 'dry', 'impact', 'tli', 'tliDenied', 'dock', 'phase']);

export class Messages {
  private cur: Msg | null = null; private next: Msg | null = null; private got: Msg | null = null; private now = 0; private chain = 0; private chainAt = -9; private pile = 0; private pileAt = -9; private shook = -9; private nudged = -9; private denied = false; private late = false; private down = false;
  reset(): void { this.cur = this.next = this.got = null; this.chain = this.pile = 0; this.chainAt = this.pileAt = this.shook = this.nudged = -9; this.denied = this.late = this.down = false; }
  hush(): void { this.next = null; if (this.cur) this.cur.hold = Math.min(this.cur.hold, this.now - this.cur.at); }
  clear(): void { this.cur = this.next = this.got = null; }
  say(big: string, line = '', o: Say = {}): void {
    const m: Msg = { big, line, style: 'gold', rank: 1, hold: 1.5 + line.length * 0.022, key: big, n: 1, value: 0, k: 1, ...o, at: this.now }, c = this.cur; if (c && this.now - c.at < c.hold) {
      if (c.key === m.key && m.value) { c.n++; c.value += m.value; c.big = '+' + money(c.value); c.at = this.now - 0.1; return; } if (m.rank < c.rank || (m.rank === c.rank && this.now - c.at < 0.7)) { if (m.rank >= 2 && (!this.next || m.rank >= this.next.rank)) this.next = m; return; } } this.cur = m;
  }

  on(f: HudFrame, e: SimEvent, now: number): void {
    this.now = now; const { sim } = f, S = sim.space; if (f.tour || (!DONE.has(e.t) && this.view(sim))) return;
    switch (e.t) {
      case 'dry': this.say('TANK EMPTY', 'Gravity has the throttle. You have the steering.', { style: 'red', rank: 5, hold: 2.6 }); break;
      case 'pickup': {
        const n = e.type, take = (big: string, style: SlamStyle = 'gold') => { this.got = { big, line: '', style, rank: 1, hold: 0.8, key: '', n: 1, value: 0, k: 1, at: now }; };
        if (n === 'fuel') take('+ FUEL', 'white'); else if (n === 'cash') take(`+${e.label.toUpperCase().replace(/^\+ ?/, '')}`); else if (n === 'half') take('×½', 'red'); else if (n === 'heartbreaker') take('HEARTBREAKER. ALL HALVED', 'red'); else if (n === 'crashbreaker') take('CRASHBREAKER'); else take(`EVERYTHING ${multiplierText(sim.multiplier)}`); break;
      }
      case 'satellite': { const s = S?.satellites.find((q) => q.id === e.id) ?? sim.layout.satellites?.find((q) => q.id === e.id); this.say('+' + money(e.value), ORBIT[s?.type ?? ''] ?? s?.note ?? '', { rank: 2, value: e.value, key: 's' + (s?.type ?? e.id) }); break; }
      case 'airborne': { const a = sim.layout.airborne.find((q) => q.id === e.id); this.say('+' + money(e.value), SKY[a?.type ?? ''] ?? a?.note ?? '', { rank: 2, value: e.value }); break; }
      case 'visitor': this.say('+' + money(e.value), e.type === 'ufo' ? 'Nothing happened up there. Please drive on.' : 'It had no wings. It has an excellent lawyer.', { rank: 4, hold: 2.2 }); break;
      case 'orbitalHit': this.say('DELIVERED', 'That one is from earlier.', { style: 'white', rank: 2, k: 0.8 }); break;
      case 'biped': this.say('BLURRY PHOTOGRAPH', 'It has asked not to be named.', { rank: 3, k: 0.8, hold: 2.2 }); break;
      case 'quake': this.tremor(4.6 + e.strength * 3.6, sim.sinceImpact < 0 ? 'Unrelated, officially.' : 'Self-inflicted.'); break;
      case 'tli': if (f.voyage === undefined) this.say('LEAVING EARTH', 'This is not on the flight plan.', { style: 'white', rank: 5, k: 0.9 }); break;
      case 'tliDenied': if (!this.denied) { this.denied = true; this.say('TEN TANKS NEEDED', 'The Endurable has ten.', { style: 'red', rank: 4, hold: 2.6, k: 0.9 }); } break;
      case 'dock': if (e.state === 'failed') this.say('PORT DENTED', 'They will want that back in one piece.', { style: 'red', rank: 4 }); break;
      case 'lunarHit': this.say('+' + money(e.value), 'That was protected.', { rank: e.value > 5e8 ? 3 : 2, value: e.value, key: 'm' }); break;
      case 'moonNudge': if (now - this.nudged > 1.4) { this.nudged = now; this.say(e.value >= 0.985 ? 'IT GAVE WAY' : 'THE MOON MOVED', e.value >= 0.985 ? 'That was holding the Moon up.' : e.value > 0.65 ? 'One firm push short of a very bad day.' : 'Tides unaffected. For now.', { style: 'white', rank: 4, k: 0.8 }); } break;
      case 'silo': if (e.state === 'dented') this.say('DENTED', e.failsafes ? 'It beeped. Grain should not beep.' : 'Unusually robust grain.', { style: 'white', rank: 4, k: 0.9 }); break;
      case 'explosion': {
        if (LINKED.has(e.kind)) { this.chain = now - this.chainAt < 3.5 ? this.chain + 1 : 1; this.chainAt = now; if (CHAIN[this.chain] !== undefined) this.say(`CHAIN REACTION ×${this.chain}`, CHAIN[this.chain], { rank: 2, k: 0.85, hold: 1.2 }); }
        if (e.kind === 'reactor' || (e.kind === 'tnt' && e.power > 4)) this.tremor(3.4 + Math.log10(e.power) * 2.9, e.kind === 'reactor' ? 'Clean energy. Briefly.' : 'Everything in there worked as advertised.'); break; }
      case 'vehicle': if (e.first) { this.pile = now - this.pileAt < 1.7 ? this.pile + 1 : 1; this.pileAt = now; if (PILE[this.pile]) this.say(`PILE-UP ×${this.pile}`, PILE[this.pile], { rank: 2, k: 0.85, hold: 1.3 }); } break;
      case 'impact': this.clear(); break;
      case 'phase': if (e.phase === 'settled') this.clear(); else if (e.phase === 'entry') this.next = null; /* whoever still waits for his turn up there is too late now */ break;
    }
  }
  private view(sim: HudFrame['sim']): boolean { if (sim.sinceImpact >= 0 || sim.world === 'moon') return false; const h = realHeight(sim); return h < QUIET[0] && h > QUIET[1]; }
  /** Down in the sea, on the ice, in a field: once it is clear that nothing else was in the way, that is worth a word too. */
  landed(sim: HudFrame['sim'], now: number): void { if (this.down || sim.sinceImpact < 1.6) return; this.down = true; let rest = 0; for (const [k, l] of sim.ledger) if (k !== 'b:ship' && !/^[or]\d/.test(k)) rest += l.value; if (rest > 3e6) return; this.now = now; this.say('MINIMAL DAMAGE', 'Outside of the ship.', { style: 'white', rank: 2, k: 0.9, hold: 2.6 }); }
  /** Fuel is running out by itself: somebody has been sightseeing for too long. */
  delay(now: number, sim: HudFrame['sim']): void { if (this.late || this.view(sim)) return; this.late = true; this.now = now; this.say('TANK LEAKING', 'Insurance has noticed the delay.', { style: 'red', rank: 4, hold: 2.8, k: 0.9 }); }
  /** The ground moved. Once per movement, whoever reports it first. */
  private tremor(size: number, line: string): void { if (this.now - this.shook < 3) return; this.shook = this.now; this.say(`MAGNITUDE ${size.toFixed(1)}`, line, { style: 'red', rank: 3, hold: 2 }); }

  /** Draws it and speaks for its area. small: something is breaking, keep to the edge. low: base line of what was picked up. side: beside the ship instead of over it, to its left in a dive, to its right round the globe (the left belongs to the place there), where what was picked up stands as well. */
  draw(c: Ctx, st: Stage, now: number, y0: number, a: number, small: boolean, low: number, side: 'left' | 'right' | null): void {
    this.now = now; let m = this.cur; if (m && now - m.at > m.hold + 0.25) { m = this.cur = this.next; this.next = null; if (m) m.at = now; } const right = side === 'right', { W, q, dpr } = st, x0 = right ? (st.tall ? W / 2 + 3 * q : W * 0.6) : st.ml, taken = (y: number): void => this.taken(c, st, now, right ? y0 + y : low, a, right ? x0 : null); if (a <= 0.01) return; if (!m) return taken(4 * q);
    const age = now - m.at, inn = easeOut(age / 0.14), out = smooth((age - m.hold) / 0.22), max = right ? W - st.mr - x0 : side && !st.tall ? W * 0.41 - st.ml : W - st.ml - st.mr, z = Math.min((small ? (st.tall ? 6.4 : 5.8) : right ? 7.6 : st.tall ? 8.4 : 8.6) * q * m.k, max / slamWidth(m.big)), shake = age < 0.2 && !CALM ? (0.2 - age) * z * 0.3 : 0, x = side ? x0 : W / 2, align = side ? 'left' as const : 'center' as const;
    c.save(); c.globalAlpha *= a * Math.min(1, age * 14) * (1 - out); c.save(); c.translate(x + Math.sin(now * 90) * shake, y0 + z * 0.74 + Math.cos(now * 77) * shake); const s = lerp(small ? 1.5 : side ? 1.3 : 1.9, 1, inn); c.scale(s, s); slam(c, dpr, m.big, 0, 0, z, m.style, { align }); c.restore(); let h = z;
    if (m.line) { const t = Math.max(right && st.tall ? 14 : 15, (small || right ? 2.3 : 2.7) * q); c.font = `500 ${t}px ${SANS}`; const la = clamp((age - 0.12) * 7); wrap(c, m.line, right ? Math.min(max, 46 * q) : max).forEach((l, i) => { text(c, l, x, y0 + z * 0.82 + t * (1.25 + i * 1.25), t, { align, a: la }); h = z * 0.82 + t * (1.5 + i * 1.25); }); }
    c.restore(); taken(h + 5.6 * q); const w = Math.max(slamWidth(m.big) * z, 40 * q); st.take(side ? x0 - 4 : W / 2 - w / 2, y0 - 4, side === 'left' ? st.ml + w : w, h + 10);
  }
  private low = { x: 0, y: 0, w: 0, h: 0 };
  /** What was picked up stands low in the middle, where it stood a moment ago: price tags, which are drawn before it, keep clear. */
  hold(st: Stage): void { const L = this.low; if (!this.got) L.w = 0; else if (L.w) st.take(L.x, L.y, L.w, L.h); }
  /** Rises out of the lower edge, where the thing went; round the globe beside the flight line. */
  private taken(c: Ctx, st: Stage, now: number, y: number, a: number, x: number | null): void {
    const m = this.got; if (!m) return; const age = now - m.at, { W, q, dpr } = st, z = Math.min((st.tall ? 5.6 : 5.2) * q, (x === null ? W - st.ml - st.mr : W - st.mr - x) / slamWidth(m.big)); if (age > m.hold + 0.2) { this.got = null; return; } if (x !== null) st.take(x - 4, y - z, slamWidth(m.big) * z + 8, z * 1.25); else { const w = slamWidth(m.big) * z, L = this.low; L.x = W / 2 - w / 2 - 6; L.y = y - z; L.w = w + 12; L.h = z * 1.3; }
    c.save(); c.globalAlpha *= a * Math.min(1, age * 12) * (1 - smooth((age - m.hold) / 0.2)); slam(c, dpr, m.big, x ?? W / 2, y + (1 - easeOut(age / 0.16)) * z * 0.7, z, m.style, { align: x === null ? 'center' : 'left' }); c.restore();
  }
  /** What was picked up is being named. */ get taking(): boolean { return !!this.got && this.now - this.got.at < this.got.hold + 0.2; }
  /** Until the last of it has faded: nothing else may stand there before. */ get busy(): boolean { return !!this.cur && this.now - this.cur.at < this.cur.hold + 0.2; }
}
