import { DOOM_SHOW, ENTRY, LUNAR } from '../config.ts';
import type { Hud, HudFrame } from '../contracts.ts';
import { SATELLITES, AIRBORNE } from '../sim/catalog.ts';
import { isDoom } from '../sim/score.ts';
import type { DoomCause, SimEvent, Vec3 } from '../types.ts';
import { Captions } from './captions.ts';
import type { CaptionKey } from './captions.ts';
import { DockScope } from './dockscope.ts';
import { Flags } from './flags.ts';
import { COND, SANS } from './fonts.ts';
import { SITE, commas, money, multiplierText, onlyTheShip, rankFor, tally } from './format.ts';
import { Gauges } from './gauges.ts';
import { Guide } from './guide.ts';
import { CALM, GOLD, ICE, RED, Stage, TAU, cased, clamp, easeOut, keycap, lerp, numeral, scrim, smooth, text, wrap, type Ctx, type Rect } from './ink.ts';
import { burnButton, pad, stickHome, STICK_R } from './input.ts';
import { Markers } from './markers.ts';
import { prefs } from './prefs.ts';
import { createRadar } from './radar.ts';
import { slam, slamWidth, warmSlam } from './slam.ts';

interface Callout { big: string; title: string; note: string; at: number; hold: number; style: 'gold' | 'white' | 'red'; key: string; count: number; value: number; /** Burnout does not let a trash can interrupt a refinery. */ rank: number; scale: number; }
interface Combo { word: string; n: number; at: number; pop: number; min: number; }
const EXPLOSION_LINES: Record<string, CaptionKey | undefined> = { tank: 'tank', gas: 'gas', fireworks: 'fireworks', transformer: 'transformer', propane: 'propane', tnt: 'tnt', reactor: 'reactor' };
/** Bangs that go off because something else did. */
const LINKED = new Set(['tank', 'gas', 'vehicle', 'transformer', 'fireworks', 'propane', 'tnt', 'reactor']);
/** The last thing anybody says. */
const LAST: Record<DoomCause, string> = { silo: 'That was not grain.', donut: 'It fits perfectly.', moon: 'It was load-bearing.' };
const plain = (s: string) => s.replace(/ \(.*/, '');

export function createHud(): Hud {
  const st = new Stage(), radar = createRadar(), captions = new Captions(), flags = new Flags(), marks = new Markers(st, radar), dock = new DockScope(), gauges = new Gauges(), guide = new Guide();
  let solid: Rect[] = [], now = 0, warmed = 0, callout: Callout | null = null, /** Waits for its turn. */ queued: Callout | null = null, shookAt = -9, shownDamage = 0, bump = 0, flash = 0, lastTotal = 0, crashAt = -1, multAt = -9, lastMult = 1, readyAt = -9, /** Space has been down since before there was anything to set off: that press does not count. */ stuck = false;
  let hintAt = 0, steered = 0, burnT = 0, hot = 0, hudPhase = '', slamAt = -1, slamFrom = 0, endAt = -1, tourA = 0, watching = false, machAt = -9, machN = 0, againAt = -9, bangAt = -99, down = 0, quiet = 0, doomAt = -1, last: DoomCause = 'silo', docked = 0, nudged = 0, tabEnd = 0, hintA = 0, cityAt = -1, aboard = false;
  const combo: Record<'pile' | 'ram' | 'chain', Combo> = { pile: { word: 'PILE-UP', n: 0, at: -9, pop: 0, min: 3 }, ram: { word: 'RAM', n: 0, at: -9, pop: 0, min: 4 }, chain: { word: 'CHAIN REACTION', n: 0, at: -9, pop: 0, min: 3 } }, order = Object.values(combo);

  const reset = () => {
    radar.reset(); captions.clear(); flags.clear(); marks.reset(); dock.reset(); gauges.reset(); guide.reset(); callout = queued = null; shookAt = -9; now = 0; shownDamage = bump = flash = lastTotal = 0; crashAt = -1; multAt = readyAt = machAt = againAt = -9; bangAt = -99;
    lastMult = 1; for (const o of order) { o.n = o.pop = 0; o.at = -9; } hintAt = steered = burnT = hot = down = quiet = docked = nudged = machN = 0; hintA = 0; cityAt = -1; hudPhase = ''; slamAt = endAt = doomAt = -1; tourA = 0; stuck = pad.crashed = pad.docking = false;
  };

  // ── Events ────────────────────────────────────────────────────────────────────────────────
  const call = (key: string, value: number, title: string, note: string, o: { style?: Callout['style']; big?: string; rank?: number; hold?: number; scale?: number; /** Never dropped: after you. */ wait?: boolean } = {}) => {
    const rank = o.rank ?? 1, fresh: Callout = { big: o.big ?? '+' + money(value), title, note, at: now, hold: o.hold ?? 1.7, style: o.style ?? 'gold', key, count: 1, value, rank, scale: o.scale ?? 1 }; if (callout) {
      if (o.wait && now - callout.at < callout.hold) { queued = fresh; return; }
      if (callout.key === key && now - callout.at < 2.6 && value) { callout.count++; callout.value += value; callout.big = '+' + money(callout.value); callout.title = `${title} ×${callout.count}`; callout.at = now; return; }
      if (rank < callout.rank && now - callout.at < callout.hold) return;
    }
    callout = fresh;
  };
  const link = (o: Combo, gap: number, clock = now) => { o.n = clock - o.at < gap ? o.n + 1 : 1; o.at = clock; o.pop = 1; return o.n; };
  /** The ground moved. Once per movement, whoever reports it first. */
  const tremor = (size: number, note: string, line: CaptionKey) => { const n = size.toFixed(1); if (now - shookAt < 3) return; shookAt = now; call('quake', 0, 'SEISMIC EVENT', note, { big: `MAGNITUDE ${n}`, rank: 4, scale: 0.72, style: 'red', hold: 2.1, wait: true }); captions.say(line, now, 4, { n }); };
  const onEvents = (f: HudFrame) => {
    const { sim } = f, L = sim.layout;
    for (const e of f.events as readonly SimEvent[]) switch (e.t) {
      case 'phase':
        hintAt = now;
        if (e.phase === 'orbit') { if (!docked && dock.presence(now) <= 0) captions.say('orbit', now, 2); } else if (e.phase === 'entry') captions.say('entry', now, 1); // short: 1.7 s of fire, then a city
        else if (e.phase === 'approach') { cityAt = now + 1; flags.clear(); } else if (e.phase === 'lunar') flags.clear();
        else if (e.phase === 'settled') captions.say(onlyTheShip(sim.ledger.values()) ? 'nothing' : 'settled', now, 3);
        break;
      case 'pickup': {
        const p = L.pickups.find((q) => q.id === e.id);
        if (e.type === 'fuel') { call('fuel', 0, 'PROPELLANT', 'Now, or later. Your choice.', { style: 'white', big: e.label.replace(/ FUEL$/, '') }); captions.say('fuel', now, 2); }
        else if (e.type === 'cash') { call('cash', p?.value ?? 0, e.label, 'Somebody in claims is getting fired'); captions.say('cash', now, 2); }
        else if (e.type === 'half') { call('half', 0, e.label, 'Multiplier halved. Everyone is safer.', { style: 'red', big: '×½' }); captions.say('half', now, 2); }
        else { call('mult', 0, 'MULTIPLIER', e.label === '+1 MULTIPLIER' ? 'Everything costs more now' : 'Accounting has been notified', { big: multiplierText(sim.multiplier) }); captions.say('mult', now, 2); }
        break;
      }
      case 'satellite': { const s = L.satellites.find((q) => q.id === e.id); call('s' + (s?.type ?? e.id), e.value, plain(e.label), s?.note ?? '', { rank: 2 }); if (s) captions.say(s.type as CaptionKey & keyof typeof SATELLITES, now, 3); break; }
      case 'deorbit': down += e.pieces; if (callout && e.pieces) callout.note = `${callout.note ? callout.note + '. ' : ''}${e.pieces > 1 ? `${e.pieces} pieces falling` : 'Falling'}`; if (e.pieces && sim.stats.satellites !== 1) captions.say('deorbit', now, 2); break;
      case 'orbitalHit': { // yours, from earlier
        const s = L.satellites[e.sat]; radar.mark(e.pos[0], e.pos[2]); if (!f.tour) { const it = sim.ledger.get('r' + e.sat); call('r' + e.sat, 0, plain(s?.label ?? 'Satellite'), it ? `${money(it.value)} on arrival` : 'Returned to sender', { big: 'DELIVERED', style: 'white', rank: (s?.value ?? 0) > 1e9 ? 3 : 2, scale: 0.72, hold: 1.3 }); captions.say('landing', now, 3); } break; }
      case 'airborne': { const a = L.airborne.find((q) => q.id === e.id); call('a' + (a?.type ?? e.id), e.value, e.label, a?.note ?? '', { rank: 2 }); if (a) captions.say(a.type as CaptionKey & keyof typeof AIRBORNE, now, 3); break; }
      case 'visitor': { const v = L.visitors[e.id]; call('u' + e.type, e.value, plain(e.label), v?.note ?? '', { rank: e.type === 'ufo' ? 5 : 3, hold: 2 }); captions.say(e.type, now, 4); break; }
      case 'quake': tremor(4.6 + e.strength * 3.6, sim.sinceImpact < 0 ? 'Unrelated, officially.' : 'Self-inflicted.', 'quake'); break;
      case 'biped': call('biped', L.biped.value, 'BLURRY PHOTOGRAPH', L.biped.note, { rank: 3, hold: 2.2, wait: true }); captions.say('biped', now, 4); break;
      case 'mach': machAt = now; machN = e.n; if (e.n > 0) { call('mach', 0, '', '', { big: `MACH ${e.n}`, style: 'white', rank: 0, scale: 0.62, hold: 0.7 }); captions.say(`mach${Math.min(4, e.n)}` as CaptionKey, now, 2); } break;
      case 'dock':
        if (e.state === 'start') { dock.start(now); callout = null; captions.say('dockStart', now, 3); }
        else { dock.loaded(sim.fuelMax ?? 1); dock.end(now, e.state === 'contact'); if (e.state === 'contact') captions.say('dockGood', now, 4, { n: Math.round(sim.fuelMax ?? 1) }); else captions.say('dockAte', now, 4); } break;
      case 'tli': captions.say('tli', now, 4); break;
      case 'tliDenied': call('tli', 0, 'DEPARTURE', 'One tank. It is a quarter of a million miles.', { big: 'DENIED', style: 'red', rank: 2, scale: 0.8 }); captions.say('tliDenied', now, 3); break;
      case 'lunarHit': { const t = L.lunar.targets[e.id]; if (!f.tour) call('m' + e.id, e.value, plain(e.label), t?.note ?? '', { rank: e.value > 5e8 ? 3 : 2 }); if (e.id !== L.lunar.core) captions.say('lunarHit', now, 3); break; }
      case 'moonNudge': gauges.nudge(now); if (now - nudged > 1.2 || e.value > 0.95) { nudged = now; captions.say(e.value >= 0.985 ? 'nudgeAll' : e.value > 0.65 ? 'nudgeHigh' : e.value > 0.25 ? 'nudgeMid' : 'nudgeLow', now, e.value > 0.65 ? 4 : 3); } break;
      case 'impact':
        crashAt = now; flash = 1; callout = null; radar.mark(e.pos[0], e.pos[2]);
        captions.say(sim.world === 'moon' ? 'lunar' : docked ? 'impactRing' : e.surface === 'building' ? 'impactBuilding' : e.surface === 'water' ? 'impactWater' : e.surface === 'vehicle' ? 'impactVehicle' : 'impactGround', now, 4); break;
      case 'cluster': if (e.cells > 24) captions.say('collapse', now, 3); break;
      case 'explosion': {
        radar.mark(e.pos[0], e.pos[2]); const line = EXPLOSION_LINES[e.kind], shook = e.kind === 'reactor' || (e.kind === 'tnt' && e.power > 4); if (LINKED.has(e.kind)) { const n = sim.time - bangAt < 4 ? link(combo.chain, 9) : link(combo.chain, 0); bangAt = sim.time; if (n === 5 || n === 15) captions.say('chain', now, 2, { n }); }
        if (shook) tremor(3.4 + Math.log10(e.power) * 2.9, 'Self-inflicted.', e.kind === 'reactor' && Math.random() < 0.5 ? 'quake' : line!); else if (line && e.power > 1) captions.say(line, now, 3); break; }
      case 'spill': if (e.radius > 5) captions.say('spill', now, 2); break;
      case 'meltdown': gauges.melt(e.pos); captions.say('meltdown', now, 4); callout = null; break;
      case 'failsafe': gauges.failsafe(e.label, e.down, now); captions.say('failsafe', now, 3); break;
      case 'silo': if (e.state === 'dented') { call('silo', 0, 'GRAIN SILO', e.failsafes ? 'It beeped.' : 'Unusually robust grain.', { big: 'DENTED', style: 'white', rank: 3, scale: 0.85 }); captions.say(e.failsafes ? 'siloStir' : 'siloCalm', now, 4); } break;
      case 'vehicle': if (e.first) { const n = link(combo.pile, 1.7); if (n === 12 || n === 40) captions.say('pileup', now, 2, { n }); } break;
      case 'contact': if (e.ram && e.strength > 0.15) link(combo.ram, 1.5); break;
      case 'boomReady': readyAt = now; stuck = pad.burn; captions.say('ready', now, 2); break;
      case 'boom': flash = 1; radar.mark(e.pos[0], e.pos[2]); captions.say('boom', now, 4); call('boom', 0, e.left ? 'CRASHBREAKER' : 'FINAL CRASHBREAKER', '', { big: 'BOOM', rank: 5, hold: 0.75 }); break;
      case 'damage':
        if (sim.sinceImpact < 0 || f.tour) break; flags.damage(now, e.key, e.label, e.add, e.value, e.pos, !!sim.ledger.get(e.key)?.hero); if (e.add > 2e5 && sim.world === 'city') radar.mark(e.pos[0], e.pos[2]);
        if (e.key === 'donut' && e.first) captions.say('donut', now, 3);
        if (e.key[0] === 'v' && /totalled (twice|three)|now a cube/.test(e.label) && (now - againAt > 3.4 || /cube/.test(e.label))) { againAt = now; const [, what, how] = /^(.*) \((.*)\)$/.exec(e.label) ?? ['', e.label, '']; call('again' + e.label, e.value, `${what}, ${how}`, how.includes('cube') ? 'Parking is no longer an issue' : how.includes('three') ? 'Third time is also a claim' : 'We will need a second form', { rank: 0, scale: 0.58, hold: 1.2, style: 'red' }); captions.say('compound', now, 1); }
        break;
    }
  };

  // ── Pieces ────────────────────────────────────────────────────────────────────────────────
  const telemetry = (c: Ctx, f: HudFrame, alpha: number) => {
    const { sim } = f, { tall, ml, mt, u, p } = st, r = sim.rocket, size = tall ? 25 * p : 43 * u, unit = size * 0.4, gap = size * (tall ? 0.5 : 0.72), x0 = ml, y = mt + size * 0.8, max = sim.fuelMax || 1, mach = r.mach ?? 0;
    scrim(c, x0 + size * 2, y, size * (tall ? 9 : 11), 0.42 * Math.max(alpha, 0.6), 0.42);
    if (sim.phase === 'entry') { const t = sim.phaseTime / ENTRY.DURATION, q = smooth(t / 0.25) * (1 - smooth((t - 0.85) / 0.15)) * (CALM ? 0.4 : 1); alpha *= 1 - q * 0.45 * (1 - Math.abs(Math.sin(now * 37) * Math.sin(now * 23.7))); }
    c.save(); c.globalAlpha *= alpha; let x = x0;
    if (sim.sinceImpact >= 0) {
      const t = sim.sinceImpact / 60; c.fillStyle = RED; if (now % 1 < 0.62) c.fillRect(x, y - size * 0.44, size * 0.22, size * 0.22);
      x += size * 0.42; x += text(c, 'LOSS OF SIGNAL', x, y - size * 0.18, size * 0.44, { w: 500, track: 0.08 }) + size * 0.4; numeral(c, `T+${t.toFixed(1)}`, x, y - size * 0.18, size * 0.5);
      st.take(0, 0, x + size, y + size); c.restore(); return y + size * 0.1;
    }
    const rush = clamp((mach - 1) / 3), q = CALM || !mach ? 0 : rush * size * 0.05; c.translate(Math.sin(now * 91) * q, Math.cos(now * 79) * q); // the whole panel rattles past Mach 1
    const km = r.altKm, alt = km >= 100 ? km.toFixed(0) : km >= 10 ? km.toFixed(1) : commas(km * 1000);
    x += numeral(c, alt, x, y, size) + size * 0.12; x += text(c, km >= 10 ? 'km' : 'm', x, y, unit, { a: 0.85 }) + gap;
    c.fillStyle = '#fff'; const t = size * 0.2; c.beginPath(); c.moveTo(x, y - size * 0.46); c.lineTo(x + t * 1.7, y - size * 0.46); c.lineTo(x + t * 0.85, y - size * 0.46 + t * 1.4); c.closePath(); c.fill(); x += t * 2.3;
    const fast = mach >= 1 && sim.phase === 'approach', warm = fast ? `rgb(255,${Math.round(236 - 90 * rush)},${Math.round(200 - 150 * rush)})` : '#fff';
    if (fast && tall) { x += text(c, 'Mach', x, y, unit, { a: 0.85 }) + size * 0.14; x += numeral(c, mach.toFixed(1), x, y, size, 'left', warm) + gap; } // phones: metres per second stopped being the point
    else { x += numeral(c, commas(r.speed), x, y, size, 'left', warm) + size * 0.12; x += text(c, 'm/s', x, y, unit, { a: 0.85 }) + gap; if (fast) { const s = size * (1 + 0.5 * (1 - easeOut((now - machAt) / 0.35))); x += text(c, 'Mach', x, y, unit, { a: 0.85 }) + size * 0.14; x += numeral(c, mach.toFixed(1), x, y, s, 'left', warm) + gap; } }
    if (max > 1) { x += numeral(c, r.fuel.toFixed(1), x, y, size) + size * 0.12; x += text(c, 'tanks', x, y, unit, { a: 0.85 }); } else { x += numeral(c, String(Math.ceil(r.fuel * 100)), x, y, size) + size * 0.1; x += text(c, '% fuel', x, y, unit, { a: 0.85 }); }
    const bw = x - x0, by = y + size * 0.36, fw = bw * clamp(r.fuel / max), th = Math.max(2, size * 0.055) * (max > 1 ? 1.8 : 1); c.fillStyle = 'rgba(255,255,255,.26)'; c.fillRect(x0, by, bw, th);
    if (hot > 0.02 && fw > 1) {
      const g = c.createLinearGradient(x0, 0, x0 + fw, 0); g.addColorStop(0, '#fff'); g.addColorStop(clamp(1 - 0.75 * hot), '#fff3d0'); g.addColorStop(clamp(1 - 0.3 * hot, 0, 0.98), '#ffb12b'); g.addColorStop(1, '#ff4d12'); c.fillStyle = g; c.fillRect(x0, by - th * 0.35 * hot, fw, th * (1 + 0.7 * hot));
      const fl = size * (0.5 + 0.16 * Math.sin(now * 61)) * (1 + rush), rg = c.createRadialGradient(x0 + fw, by + th / 2, 0, x0 + fw, by + th / 2, fl); rg.addColorStop(0, `rgba(255,214,120,${0.95 * hot})`); rg.addColorStop(0.25, `rgba(255,120,30,${0.55 * hot})`); rg.addColorStop(1, 'rgba(255,80,10,0)'); c.fillStyle = rg; c.fillRect(x0 + fw - fl, by - fl, fl * 2, fl * 2);
    } else { c.fillStyle = r.fuel < 0.15 ? (now % 0.5 < 0.3 ? RED : '#ffb7a4') : '#fff'; c.fillRect(x0, by, fw, th); }
    let end = by + th; if (max > 1) { // one notch per tank, and whose ship this is
      c.fillStyle = 'rgba(4,8,18,.8)'; for (let i = 1; i < max; i++) c.fillRect(x0 + (bw * i) / max - 1, by - 1, 2, th + 2); const s = Math.max(12, size * 0.38), name = plain(sim.layout.satellites.find((o) => o.ring)?.label ?? ''); end += s * 1.5; const w = text(c, name.toUpperCase(), x0, end, s, { w: 600, track: 0.16 }); text(c, 'on loan', x0 + w + s * 0.5, end, s, { a: 0.7 });
    }
    c.restore(); st.take(0, 0, x + 10, end + size * 0.9); return end;
  };

  /** Returns the y below it. */
  const caption = (c: Ctx, y: number, maxW: number): number => {
    const s = captions.current; if (!s) return y; const { ml, tall, p, u } = st, size = tall ? 14.5 * p : Math.max(13.5, 18 * u), age = now - s.at, a = Math.min(1, age * 8) * (1 - clamp((now - s.until) / 0.5));
    c.save(); c.globalAlpha *= a; c.font = `500 ${size}px ${SANS}`; const lines = wrap(c, s.text, maxW), h = size * (lines.length * 1.3 + 0.9); st.take(0, y, Math.min(maxW, c.measureText(s.text).width) + ml + size, h); // broken on the full text, so words never jump lines while typing
    c.fillStyle = '#ffb12b'; c.fillRect(ml, y + size * 0.55, 2, size * (lines.length * 1.3 - 0.15)); let left = Math.min(s.text.length, Math.floor(age * 52));
    lines.forEach((l, i) => { if (left <= 0) return; const part = l.slice(0, left); left -= l.length + 1; const w = text(c, part, ml + size * 0.7, y + size * (1.4 + i * 1.3), size, { a: 0.96 }); if (left < 0 && age * 52 < s.text.length) { c.fillStyle = '#fff'; c.fillRect(ml + size * 0.7 + w + 2, y + size * (0.62 + i * 1.3), size * 0.45, size * 0.9); } });
    c.restore(); return y + h;
  };

  /** The radar goes up where thumbs, or the buttons on top of a replay, need the lower right. */
  const corner = (f: HudFrame) => st.tall || (!f.clip && (f.touch || (st.small && watching)));
  /** Where the callout sits and how big it is. Low on small phones: up there is the telemetry, and on the Moon also the Moon. Aboard the ring ship it is modest and to the left: the sign for the Moon matters more. */
  const place = (o: Callout, moon: boolean) => { const { W, H, tall, small, p, u } = st; if (aboard) { const k0 = (tall ? p * 0.62 : Math.max(u, 0.6)) * (tall ? 0.8 : small ? 0.56 : 0.62); return { k0, k: k0 * lerp(1, o.scale, 0.6), x: tall ? W / 2 : W * 0.27, y: H * (tall ? 0.53 : small ? 0.54 : 0.34) }; } const k0 = tall ? p * 0.62 : Math.max(u, 0.6) * (small ? 0.86 : 1), k = k0 * lerp(1, o.scale, tall ? 0.6 : 1); return { k0, k, x: W / 2, y: tall ? H * (moon ? 0.45 : 0.31) /* below the orbit gauge */ : small ? H * (o.key === 'mach' ? 0.3 : moon ? 0.49 : 0.39) : H * (o.key === 'mach' ? 0.24 : 0.29) }; };
  const drawCallout = (c: Ctx, moon: boolean) => {
    const o = callout; if (!o) return; const age = now - o.at; if (age > o.hold + 0.3) { callout = queued; queued = null; if (callout) callout.at = now; return; } const { W, ml, mr } = st, { k0, k, x: px, y } = place(o, moon);
    const inn = easeOut(age / 0.15), out = smooth((age - o.hold) / 0.28), shake = age < 0.22 && !CALM ? (0.22 - age) * 40 * k : 0;
    const fit = clamp((W - ml - mr) / (slamWidth(o.big, { tabular: true }) * 96 * k * 1.02)), sz = 96 * k * fit * (o.big.length < 5 ? 1.35 : 1); scrim(c, px, y, 420 * k, 0.32 * inn * (1 - out), 0.4);
    c.save(); c.globalAlpha *= 1 - gauges.alarm; c.translate(px + Math.sin(now * 90) * shake - out * W * 0.12, y + Math.cos(now * 77) * shake); c.rotate(-0.042); const s = lerp(2.4, 1, inn); c.scale(s, s); c.globalAlpha *= Math.min(1, age * 14) * (1 - out);
    slam(c, st.dpr, o.big, 0, 0, sz, o.style, { align: 'center' }); if (age < 0.09) slam(c, st.dpr, o.big, 0, 0, sz, 'white', { align: 'center' });
    if (o.key === 'mach') { c.fillStyle = '#fff'; const w = slamWidth(o.big) * sz, ln = (st.small ? 90 : 200) * k0 * easeOut(age / 0.35); for (const d of [-1, 1]) for (let i = 0; i < 3; i++) c.fillRect(d > 0 ? w / 2 + (16 + i * 14) * k0 : -w / 2 - (16 + i * 14) * k0 - ln * (1 - i * 0.24), -sz * (0.56 - i * 0.2), ln * (1 - i * 0.24), 2.5 * k0); }
    const t2 = easeOut((age - 0.07) / 0.14), title = o.title.toUpperCase(), ts = Math.min(44 * k, (W - ml - mr) / Math.max(1, slamWidth(title, { weight: 700 }))); if (t2 > 0 && title) { slam(c, st.dpr, title, (1 - t2) * 160 * k, ts * 1.02, ts, 'white', { weight: 700, align: 'center', alpha: t2 }); if (o.note) text(c, o.note, 0, ts * 1.02 + 26 * Math.max(k, 0.8), Math.max(14, 20 * k), { align: 'center', a: t2 }); }
    if (o.key === 'quake' && t2 > 0) { // the needle has seen things
      const w = 230 * k0, y1 = ts * 1.02 + 66 * Math.max(k, 0.7), live = CALM ? 0 : now * 70; c.globalAlpha *= t2 * 0.9; c.beginPath(); for (let i = 0; i <= 92; i++) { const q = i + live, e = Math.exp(-(((i / 92 - 0.42) / 0.24) ** 2)) * (1 - 0.6 * clamp(age / o.hold)); c.lineTo(-w + (i / 92) * w * 2, y1 + (Math.sin(q * 1.9) + Math.sin(q * 3.7 + 1) * 0.8 + Math.sin(q * 0.83) * 0.5) * 15 * k0 * e); } cased(c, '#fff', 1.6);
    }
    c.restore();
  };

  /** Pre-impact running tab (small, top centre), then the monster bottom-left. */
  const counter = (c: Ctx, f: HudFrame) => {
    const { sim, tour } = f, { W, H, tall, p, u, ml, mr, mt, mb, dpr } = st, k = tall ? p * 0.66 : Math.max(u, 0.6), crash = clamp((now - crashAt) / 0.45) * (crashAt >= 0 ? 1 : 0), mult = sim.multiplier;
    if (crashAt < 0 && sim.sinceImpact < 0) {
      const a = (1 - dock.presence(now)) * (tall && callout && now - callout.at < callout.hold ? 0 : 1); if ((sim.damage <= 0 && mult === 1) || a <= 0) return; c.save(); c.globalAlpha *= a;
      const left = tall ? 0 : Math.min((st.taken[0]?.w ?? 0) + 26 * u, W * 0.62), right = corner(f) && !tall ? W - mr - 116 : W - mr, em = (sim.damage > 0 ? slamWidth(money(shownDamage), { tabular: true }) + 0.3 : 0) + (mult !== 1 ? slamWidth(multiplierText(mult)) * 1.15 : 0); // stay clear of the telemetry and the radar
      const y = tall ? mt + 118 * p : mt + 34 * u + 6, sz = Math.min(38 * k, (right - left) / em) * (1 + bump * 0.25), dw = sim.damage > 0 ? slamWidth(money(shownDamage), { tabular: true }) * sz : 0, all = em * sz, x = clamp(W / 2 - all / 2, left, right - all);
      if (dw) slam(c, dpr, money(shownDamage), x, y, sz, 'gold', { tabular: true });
      if (mult !== 1) slam(c, dpr, multiplierText(mult), x + (dw ? dw + sz * 0.3 : 0), y, sz * 1.15 * (1 + 0.8 * (1 - easeOut((now - multAt) / 0.3))), mult < 1 ? 'red' : 'white');
      if (!callout || now - callout.at > callout.hold) gauges.inbound(c, st, x + all / 2, y + 26 * Math.max(k, 0.7), sim.orbital?.length || down, 0, 1); c.restore(); return;
    }
    const film = watching && !f.clip, hands = f.touch && !f.clip && !tour && !film, tag = film ? pad.cover[0] : undefined; const cl = hands && !tall ? stickHome(W, H, f.inset).x + STICK_R + 26 : ml, maxW = W - cl - mr, lift = hands && tall ? 188 : 0, brand = f.clip && tall ? 58 * k : 0;
    const settle = slamAt >= 0 ? smooth((now - slamAt) / 0.5) : 0, val = tour ? (slamAt >= 0 ? lerp(slamFrom, tour.final, easeOut((now - slamAt - 0.12) / 0.7)) : f.clip ? Math.max(tour.counted, shownDamage) /* carry on from the last shot */ : tour.counted) : shownDamage, str = money(val), showMult = mult !== 1, em = slamWidth(money(Math.max(tour?.final ?? 0, val)), { tabular: true });
    const sz0 = Math.min(98 * k, (tall ? maxW * 0.95 /* room to swell, see pop */ : cl > ml ? W * 0.52 : (W - ml) * (st.small && !f.clip ? 0.5 : 0.58)) / (em + (showMult ? 0.3 + slamWidth(multiplierText(mult)) * 0.75 : 0.05))), sz1 = Math.min(150 * k, (W - ml - mr) * 0.97 / em), pop = 1 + bump * 0.09 + (slamAt >= 0 ? 0.35 * (1 - easeOut((now - slamAt - 0.1) / 0.35)) * (now - slamAt > 0.1 ? 1 : 0) : 0), sz = lerp(sz0, sz1, settle) * pop;
    const w = slamWidth(str, { tabular: true }) * sz, y0 = Math.min(H - mb - (tour ? 12 : 36) * k - lift - brand, tag ? tag.y - (tour ? 24 : 42) * k : Infinity) + (1 - easeOut(crash)) * 60, y1 = H * (tall ? 0.56 : 0.64), x = lerp(cl, (W - w) / 2, settle), y = lerp(y0, y1, settle), a = easeOut(crash);
    c.save(); c.globalAlpha *= a; scrim(c, x + w / 2, y - sz * 0.3, Math.max(w * 0.85, 220 * k), 0.5, 0.42); let top = y0 - sz0 * 0.86; const cap = Math.max(12, 17 * k);
    if (settle < 1) text(c, 'DAMAGE', cl + sz0 * 0.06, top, cap, { w: 600, track: 0.16, a: (1 - settle) * 0.92 }); top -= cap * 1.35;
    slam(c, dpr, str, x, y, sz, 'gold', { tabular: true }); if (flash > 0.02) slam(c, dpr, str, x, y, sz, 'white', { tabular: true, alpha: flash * 0.75 });
    if (showMult) { const fly = slamAt >= 0 ? easeOut((now - slamAt) / 0.14) : 0, mp = 1 + 0.7 * (1 - easeOut((now - multAt) / 0.3)); if (fly < 1) slam(c, dpr, multiplierText(mult), x + w + sz * lerp(0.14, -0.6, fly), y, sz * lerp(0.62, 1.5, fly) * mp, mult < 1 ? 'red' : 'white', { alpha: 1 - fly }); }
    // What is currently linking up rides on top of the counter, freshest at the bottom.
    let n = 0; if (!tour) { order.sort((q, r) => r.at - q.at); for (const o of order) { const ca = clamp((o.at + 1.9 - now) / 0.35); if (o.n < o.min || ca <= 0 || n > 1) continue; const cs = (n ? 29 : 42) * k, s = cs * (1 + o.pop * 0.16); slam(c, dpr, `${o.word} ×${o.n}`, cl, top, s, 'white', { alpha: ca * (n ? 0.85 : 1) }); top -= cs * 0.95; n++; } }
    tabEnd = x + w + sz; st.take(0, Math.min(y - sz * 1.5, top), x + w + sz, y + sz * 0.5 - Math.min(y - sz * 1.5, top)); c.restore();
    if (tour && settle > 0) { const rk = rankFor(tour.final), ra = easeOut((now - slamAt - 0.55) / 0.2); if (ra > 0) title(c, rk.title, y1, Math.min(58 * k, (W - ml - mr) / slamWidth(rk.title.toUpperCase())), ra); }
    if (!tour) meter(c, f, cl, y0, k, a);
  };
  const title = (c: Ctx, s: string, y: number, z: number, a: number) => { c.save(); c.globalAlpha *= a * (endAt >= 0 ? 1 - clamp((now - endAt) / 0.3) : 1); c.translate(st.W / 2, y + z * 1.25); c.scale(lerp(1.7, 1, a), lerp(1.7, 1, a)); slam(c, st.dpr, s.toUpperCase(), 0, 0, z, 'white', { align: 'center' }); c.restore(); };

  const meter = (c: Ctx, f: HudFrame, x0: number, y0: number, k: number, a: number) => {
    const { sim } = f, { W, H, tall, dpr } = st, ready = sim.boomReady, left = 3 - sim.boomsUsed, mw = (tall ? 300 : 330) * k, mh = 9 * k, x = x0 + 4 * k, y = y0 + 18 * k; if (left <= 0) return;
    c.save(); c.globalAlpha *= a; c.translate(x, y); c.transform(1, 0, -0.35, 1, 0, 0); c.fillStyle = 'rgba(4,8,18,.62)'; c.fillRect(-3, -3, mw + 6, mh + 6); c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(0, 0, mw, mh);
    const v = clamp(ready ? 1 : sim.boomMeter), g = c.createLinearGradient(0, 0, mw, 0); g.addColorStop(0, '#ff4d12'); g.addColorStop(0.6, '#ffa31a'); g.addColorStop(1, '#ffe169'); c.fillStyle = g; c.fillRect(0, 0, mw * v, mh);
    if (ready) { c.fillStyle = `rgba(255,255,255,${0.35 + 0.35 * Math.sin(now * 14)})`; c.fillRect(0, 0, mw, mh); } c.fillStyle = 'rgba(4,8,18,.75)'; for (let i = 1; i < 10; i++) c.fillRect((mw * i) / 10 - 0.75, 0, 1.5, mh); c.restore();
    const s = Math.max(11.5, 15 * k); c.save(); c.globalAlpha *= a; const dry = !ready && sim.rocket.fuel <= 0.03; text(c, dry ? 'NO FUEL LEFT' : 'CRASHBREAKER', x + mw + 10 * k, y + mh, s, { w: 600, track: 0.08, color: ready ? '#ffd766' : dry ? '#ff8a6b' : '#fff', a: ready ? 1 : 0.75 }); if (dry) { c.restore(); return; }
    for (let i = 0; i < 3; i++) { c.fillStyle = i < left ? '#ffb12b' : 'rgba(255,255,255,.25)'; const px = x + mw + 10 * k + s * 7.4 + i * s * 0.72; c.beginPath(); c.moveTo(px, y + mh); c.lineTo(px + s * 0.42, y + mh); c.lineTo(px + s * 0.42 + mh * 0.3, y); c.lineTo(px + mh * 0.3, y); c.fill(); }
    c.restore();
    if (ready && !f.clip && !watching && !f.touch) { // the one prompt nobody may miss
      const q = 1 + 0.045 * Math.sin(now * 9), inn = easeOut((now - readyAt) / 0.2), sz = 50 * k * q, cap = 46 * k, tw = slamWidth('CRASHBREAKER') * 50 * k, cw = cap * 2.5, tot = cw + 14 * k + tw, cx = W / 2 - tot / 2, cy = H * 0.76;
      c.save(); c.globalAlpha *= inn; scrim(c, W / 2, cy, tot * 0.7, 0.4, 0.3); c.translate(W / 2, cy); c.scale(lerp(1.8, 1, inn), lerp(1.8, 1, inn)); c.translate(-W / 2, -cy);
      if (stuck) text(c, 'Let go, then press', cx + cw / 2, cy - cap * 0.72 - 9 * k, Math.max(14, 21 * k), { align: 'center' }); keycap(c, 'SPACE', cx, cy - cap * 0.72, cw, cap, pad.burn && !stuck, !stuck || now % 0.4 < 0.2); slam(c, dpr, 'CRASHBREAKER', cx + cw + 14 * k + tw / 2, cy + 6 * k, sz, 'gold', { align: 'center' }); c.restore(); st.take(cx - 10, cy - cap * (stuck ? 1.5 : 1), tot + 20, cap * (stuck ? 2.1 : 1.6));
    }
  };

  const hints = (c: Ctx, f: HudFrame) => {
    const { sim } = f, { W, H, u, ml, mr, mb, dpr } = st, crashed = sim.sinceImpact >= 0, s = (crashed ? 27 : 31) * Math.max(u, 0.72), g = s * 0.16, age = now - hintAt, held = pad.keys; let a: number;
    if (crashed) a = clamp((now - crashAt - 0.25) * 4) * clamp((7 - (now - crashAt)) * 2) * clamp((1.6 - steered) * 2) * (sim.boomReady || !sim.rocket.live ? 0 : 1); else { hintA += ((sim.phase === 'entry' ? 0.3 : lerp(1, 0.55, clamp((age - 5) / 1.5))) - hintA) * Math.min(1, st.dt * 6); a = hintA; } if (a <= 0.01) return;
    let x = crashed ? W - mr - 184 * u - 26 * u - s * 9.1 : ml, y = H - mb - s * 2 - g; if (crashed && x < tabEnd + 12) { x = W - mr - s * 9.1; y -= 118; } const close = pad.docking; c.save(); c.globalAlpha *= a; scrim(c, x + s * 3, y + s, s * 7, 0.38, 0.42);
    keycap(c, 'W', x + s + g, y, s, s, held.up); keycap(c, 'A', x, y + s + g, s, s, held.left); keycap(c, 'S', x + s + g, y + s + g, s, s, held.down); keycap(c, 'D', x + (s + g) * 2, y + s + g, s, s, held.right);
    const tx = x + (s + g) * 3 + s * 0.3, big = s * 0.6, sub = s * 0.48, y1 = y + s + g + big * 0.92, y2 = y + s * 2 + g - 1;
    if (crashed) { slam(c, dpr, 'AFTERTOUCH', tx, y + s * 1.5, s * 1.12, 'white'); text(c, 'Shove the burning wreck', tx + 3, y + s * 2.12, sub); }
    else if (close) { text(c, 'A D  roll', tx, y1, big); text(c, 'W closer   S slower', tx, y2, sub, { a: 0.72 }); }
    else {
      text(c, 'Steer', tx, y1, big); text(c, prefs.invert ? 'W down   S up' : 'W up   S down', tx, y2, sub, { a: 0.95 }); const bx = tx + s * 4.1; scrim(c, bx + s * 5, y + s * 1.6, s * 6, 0.42, 0.3); keycap(c, 'Space', bx, y + s + g, s * 2.7, s, pad.burn, pad.burn); text(c, 'Burn', bx + s * 3, y1, big);
      text(c, sim.phase === 'lunar' ? 'Mind the rocks' : docked ? 'Plenty more where that came from' : sim.phase === 'orbit' ? 'Faster. Save some for later' : 'Fuel is speed now, boom later', bx + s * 3, y2, sub, { a: 0.95 });
    }
    c.restore();
  };

  const touchControls = (c: Ctx, f: HudFrame) => {
    const { sim } = f, { W, H, dpr } = st, home = stickHome(W, H, f.inset), b = burnButton(W, H, f.inset), crashed = sim.sinceImpact >= 0, close = pad.docking, k = pad.stick, ready = sim.boomReady;
    const x = k.active ? k.ox : home.x, y = k.active ? k.oy : home.y, a = k.active ? 0.95 : 0.55; c.save(); c.globalAlpha *= a; c.fillStyle = 'rgba(6,11,24,.28)'; c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, STICK_R, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.75)'; for (let i = 0; i < 4; i++) { c.save(); c.translate(x, y); c.rotate((i * TAU) / 4); c.beginPath(); c.moveTo(0, -STICK_R + 8); c.lineTo(5, -STICK_R + 15); c.lineTo(-5, -STICK_R + 15); c.fill(); c.restore(); }
    c.beginPath(); c.arc(x + k.x * STICK_R, y + k.y * STICK_R, 24, 0, TAU); c.fillStyle = k.active ? '#fff' : 'rgba(255,255,255,.55)'; c.fill(); c.restore();
    if (close) { const o = { w: 600 as const, track: 0.1, a: 0.85 }; text(c, 'ROLL', x + STICK_R + 9, y + 4, 12, o); text(c, 'CLOSER', x, y - STICK_R - 8, 12, { ...o, align: 'center' }); text(c, 'SLOWER', x, y + STICK_R + 17, 12, { ...o, align: 'center' }); } else if (!k.active) text(c, crashed ? 'SHOVE' : 'STEER', x, y + STICK_R + 17, 13, { w: 600, align: 'center', track: 0.12, a: 0.8 });
    if (crashed && sim.boomsUsed >= 3) return;
    const v = crashed ? (ready ? 1 : sim.boomMeter) : sim.rocket.fuel / (sim.fuelMax || 1), pulse = ready ? 1 + 0.05 * Math.sin(now * 11) : 1, r = b.r * pulse * (pad.burn ? 0.94 : 1), lit = crashed ? ready : pad.burn && v > 0;
    c.save(); if (crashed && !ready) c.globalAlpha *= 0.72; if (close && !pad.burn) c.globalAlpha *= 0.4; // still there, no longer a good idea
    if (lit) { const g = c.createRadialGradient(b.x, b.y, r * 0.7, b.x, b.y, r * 1.6); g.addColorStop(0, 'rgba(255,140,30,.6)'); g.addColorStop(1, 'rgba(255,90,10,0)'); c.fillStyle = g; c.fillRect(b.x - r * 1.6, b.y - r * 1.6, r * 3.2, r * 3.2); }
    const g = c.createLinearGradient(0, b.y - r, 0, b.y + r); if (lit) { g.addColorStop(0, '#ffd34d'); g.addColorStop(0.5, '#ff9a14'); g.addColorStop(1, '#ee3d0c'); } else { g.addColorStop(0, 'rgba(34,24,20,.62)'); g.addColorStop(1, 'rgba(12,10,16,.62)'); }
    c.fillStyle = g; c.beginPath(); c.arc(b.x, b.y, r - 7, 0, TAU); c.fill(); c.lineWidth = 5; c.strokeStyle = 'rgba(255,255,255,.24)'; c.beginPath(); c.arc(b.x, b.y, r - 2, 0, TAU); c.stroke();
    c.strokeStyle = v < 0.15 && !crashed ? RED : '#ffb12b'; c.beginPath(); c.arc(b.x, b.y, r - 2, -TAU / 4, -TAU / 4 + TAU * clamp(v)); c.stroke(); slam(c, dpr, crashed ? (stuck && ready ? 'LET GO' : 'BOOM') : 'BURN', b.x - 1, b.y + r * 0.2, r * (stuck && ready ? 0.42 : 0.56), 'white', { align: 'center' }); c.restore();
  };

  /** The planet is gone. No labels, no dollars: how long it lasted, and what that is called. */
  const verdict = (c: Ctx, total: number) => {
    const { W, H, tall, p, u, ml, mr, dpr } = st, t = now - slamAt, k = tall ? p * 0.66 : Math.max(u, 0.6), s = tally(total), maxW = W - ml - mr, z = Math.min(176 * k, maxW / slamWidth(s)), y = H * (tall ? 0.5 : 0.58), inn = easeOut(t / 0.16), pop = lerp(2.6, 1, inn), shake = t < 0.4 && !CALM ? (0.4 - t) * 34 * k : 0, rk = rankFor(total); if (t < 0) return;
    scrim(c, W / 2, y - z * 0.3, W * 0.5, 0.45 * inn, 0.5); text(c, 'PLANET LASTED', W / 2, y - z * 0.92, Math.max(13, 24 * k), { w: 600, align: 'center', track: 0.26, a: smooth((t - 0.25) / 0.3) * 0.9 });
    c.save(); c.translate(W / 2 + Math.sin(now * 88) * shake, y + Math.cos(now * 73) * shake); c.scale(pop, pop); slam(c, dpr, s, 0, 0, z, 'gold', { align: 'center', alpha: Math.min(1, t * 12) }); if (t < 0.12) slam(c, dpr, s, 0, 0, z, 'white', { align: 'center' }); c.restore();
    const ra = easeOut((t - 0.75) / 0.2); if (ra > 0) title(c, rk.title, y, Math.min(64 * k, maxW / slamWidth(rk.title.toUpperCase())), ra);
  };

  const endCard = (c: Ctx, f: HudFrame, total: number, t: number) => {
    const { W, H, tall, p, u, dpr } = st, a = smooth(t / 0.4), k = tall ? p * 0.74 : Math.max(u, 0.6), cx = W / 2, cy = H * (tall ? 0.45 : 0.44), rk = rankFor(total); c.save(); c.globalAlpha *= a; c.fillStyle = 'rgba(4,7,16,.72)'; c.fillRect(0, 0, W, H); scrim(c, cx, cy, W * 0.6, 0.5, 0.6);
    const maxW = W * 0.88, name = f.playerName.trim(), line = (s: string, y: number, size: number, style: 'gold' | 'white', d: number, o = {}) => { const q = easeOut((t - d) / 0.18); if (q <= 0) return; const z = Math.min(size, maxW / slamWidth(s, o)); c.save(); c.translate(cx, y); c.scale(lerp(1.5, 1, q), lerp(1.5, 1, q)); slam(c, dpr, s, 0, 0, z, style, { ...o, align: 'center', alpha: q }); c.restore(); };
    text(c, isDoom(total) ? (name ? `${name.toUpperCase()} ENDED THE WORLD IN` : 'PLANET DESTROYED IN') : name ? `${name.toUpperCase()} CAUSED` : 'DAMAGE CAUSED', cx, cy - Math.min(148 * k, maxW / slamWidth(tally(total))) * 0.93, 24 * k, { w: 600, align: 'center', track: 0.22, a: 0.85 });
    line(tally(total), cy, 148 * k, 'gold', 0.1); line(rk.title.toUpperCase(), cy + 64 * k, 52 * k, 'white', 0.28, { weight: 700 });
    const by = cy + (tall ? 190 : 158) * k, q = easeOut((t - 0.5) / 0.2) * (1 + 0.025 * Math.sin(now * 8)); if (q > 0) { const bw = slamWidth('BEAT THIS') * 72 * k + 56 * k, bh = 84 * k; c.save(); c.translate(cx, by); c.scale(q, q); c.transform(1, 0, -0.2, 1, 0, 0); const g = c.createLinearGradient(0, -bh / 2, 0, bh / 2); g.addColorStop(0, '#ffd34d'); g.addColorStop(1, '#ff7a0c'); c.fillStyle = g; c.fillRect(-bw / 2, -bh / 2, bw, bh); c.transform(1, 0, 0.2, 1, 0, 0); c.font = `italic 900 ${72 * k}px ${COND}`; c.textAlign = 'center'; c.fillStyle = '#150a04'; c.fillText('BEAT THIS', 0, 25 * k); c.restore(); }
    text(c, SITE, cx, by + 86 * k, 28 * k, { align: 'center', w: 500, track: 0.02 }); c.restore();
  };

  // ── Frame ─────────────────────────────────────────────────────────────────────────────────
  return {
    reset,
    skip(s: number) { now += s; callout = queued = null; },
    draw(c, f) {
      const { sim, tour, inset } = f, dt = Math.min(f.realDt, 0.1), W = (st.W = f.w), H = (st.H = f.h); now += dt; st.now = now; st.dt = dt; const dpr = (st.dpr = c.getTransform().a || 1), tall = (st.tall = H > W * 1.05), small = (st.small = Math.min(W, H) < 520), p = (st.p = W / 390);
      const u = (st.u = tall ? p * 0.72 : clamp(Math.min(W / 1280, H / 720), 0.6, 2.4)), pad0 = tall ? 16 * p : 30 * u, ml = (st.ml = Math.max(pad0, inset.l + 12)), mr = (st.mr = Math.max(pad0, inset.r + 12)), mt = (st.mt = Math.max(pad0 * 0.9, inset.t + 8)), mb = (st.mb = Math.max(pad0, inset.b + 12));
      if (warmed !== dpr) { warmed = dpr; warmSlam(dpr, tall ? [18 * p, 25 * p, 65 * p, 99 * p] : [25 * u, 40 * u, 98 * u, 150 * u]); }
      c.clearRect(0, 0, W, H); c.save(); c.textBaseline = 'alphabetic'; st.taken.length = 0; st.setCamera(f.camera.projectionMatrix.elements, f.camera.matrixWorldInverse.elements);
      if (hudPhase !== sim.phase) { if (!hudPhase && !f.events.some((e) => e.t === 'phase')) { hintAt = now; if (sim.phase === 'orbit') captions.say('orbit', now, 2); } hudPhase = sim.phase; }
      const end = !!tour && isDoom(tour.final), over = end || !!sim.doom || sim.phase === 'doom' || (sim.launchIn ?? -1) >= 0;
      const lost = end || (!!sim.doom && (sim.phase === 'settled' || (sim.phase === 'doom' && sim.phaseTime > DOOM_SHOW - 1.9))); if (lost && !end && slamAt < 0) { slamAt = now; flash = 1; } // a planet needs no tour
      if (sim.sinceImpact >= 0 && crashAt < 0) crashAt = now; // joined mid-crash (replay scrub)
      if (sim.docked && crashAt < 0) docked = 1; aboard = !!sim.docked && sim.phase === 'orbit'; if (over) { if (doomAt < 0) { doomAt = now; captions.hush(now); callout = queued = null; const S = sim.layout.structures.find((q) => q.style === 'silo'), D = sim.bodies.find((q) => q.kind === 'donut'); last = S && D && Math.hypot(D.pos[0] - S.x, D.pos[2] - S.z) < 26 ? 'donut' : 'silo'; } } else onEvents(f); if (cityAt >= 0 && now >= cityAt) { cityAt = -1; if (sim.phase === 'approach' && !over) captions.say('approach', now, 2); } captions.tick(now); quiet += ((over ? 1 : 0) - quiet) * Math.min(1, dt * 9); if (over && quiet > 0.98) quiet = 1;
      if (!pad.burn) stuck = false; const crashed = crashAt >= 0; watching = !!f.replay || pad.watching; guide.watch(f, !f.clip && !watching); if (!f.clip && !watching) { pad.crashed = crashed; pad.docking = sim.phase === 'docking'; }
      if (sim.damage > lastTotal) { bump = Math.min(1, bump + clamp((sim.damage - lastTotal) / 3e7, 0.12, 1)); lastTotal = sim.damage; } if (sim.multiplier !== lastMult) { lastMult = sim.multiplier; multAt = now; }
      shownDamage += (sim.damage - shownDamage) * Math.min(1, dt * 7); if (sim.damage - shownDamage < Math.max(1, sim.damage * 4e-4)) shownDamage = sim.damage; bump *= Math.exp(-dt * 9); flash *= Math.exp(-dt * 7); for (const o of order) o.pop *= Math.exp(-dt * 12);
      const burning = sim.rocket.burning && !crashed; hot += ((burning ? 1 : 0) - hot) * Math.min(1, dt * 8); burnT = burning ? burnT + dt : 0; if (burnT > 0.6 && burnT - dt <= 0.6 && sim.phase === 'approach') captions.say(sim.rocket.fuel < 0.02 ? 'dry' : 'burn', now, 1);
      if (sim.phase === 'orbit' && !captions.current && now - hintAt > 4.2 && now % 5 < dt) captions.say('orbitIdle', now, 1); if (sim.phase === 'lunar' && !captions.current && sim.phaseTime > 3.4) captions.say(sim.rocket.pos[2] < sim.layout.lunar.terminatorZ ? 'lunarDark' : 'lunar', now, 1);
      if (crashed && (pad.keys.up || pad.keys.down || pad.keys.left || pad.keys.right || pad.stick.active)) steered += dt; tourA += ((tour ? 1 : 0) - tourA) * Math.min(1, dt * 6);
      if (tour) {
        if (!end) for (const s of tour.shown) flags.tour(now, s.item);
        if (slamAt < 0 && (end ? tour.t > 0.5 : tour.t > 0.5 && (tour.counted >= sim.damage * 0.9999 || tour.t >= tour.duration - 1.2))) { slamAt = now; slamFrom = Math.min(f.clip ? Math.max(tour.counted, shownDamage) : tour.counted, sim.damage); flash = 1; }
        if (slamAt >= 0 && f.clip && endAt < 0 && now - slamAt > 1.7) endAt = now;
      } else if (f.clip && sim.phase === 'settled' && endAt < 0 && sim.phaseTime > 1) endAt = now;

      const ended = endAt >= 0 ? clamp((now - endAt) / 0.35) : 0, live = (1 - ended) * (1 - quiet), cut = sim.phase === 'lunar' && !crashed ? clamp((sim.phaseTime - LUNAR.TRANSFER * 0.8) / 0.5) : 1, inDock = dock.presence(now);
      if (live > 0.01) {
        c.save(); c.globalAlpha = live * cut; if (!CALM && !tour && sim.quake > 0.02) c.translate(Math.sin(now * 67) * sim.quake * 7 * u, Math.cos(now * 59) * sim.quake * 6 * u);
        const rr = tall ? 47 * p : small ? 50 : 92 * u, topRight = corner(f), rx = W - mr - rr, ry = topRight ? mt + rr + 4 : H - mb - rr, ra = (1 - tourA) * (1 - inDock);
        const teleA = crashed ? clamp(1 - tourA) * 0.95 : 1, y = teleA > 0.02 ? telemetry(c, f, teleA) : mt; if (ra > 0.02 || tall) st.take(rx - rr - 8, ry - rr - 8, rr * 2 + 16, rr * 2 + 16);
        const cy = caption(c, y, tall ? W - ml - mr - rr * 2 - 26 : Math.min(W * 0.4, 560 * u)); if (!tour) gauges.notices(c, st, ml, Math.max(cy, y + (tall ? 58 * p : 62 * u))); const quit = f.clip ? null : pad.quit; if (quit) st.take(quit.x - 4, quit.y - 4, quit.w + 8, quit.h + 8);
        if (!crashed && !f.clip && !watching) { // whatever floats by up there keeps its name off the controls
          if (f.touch) { const b = burnButton(W, H, inset), q = stickHome(W, H, inset); st.take(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2); st.take(q.x - q.r, q.y - q.r, q.r * 2, q.r * 2 + 20); } else { const s = 31 * Math.max(u, 0.72); st.take(0, H - mb - s * 2.3, ml + s * 17.4, s * 2.3 + mb); }
        }
        let shout: Rect | null = null; if (callout && !tour && now - callout.at < callout.hold) { const q = callout, { k, x: qx, y } = place(q, sim.world === 'moon'), w = Math.min(W, Math.max(slamWidth(q.big) * 100, slamWidth(q.title.toUpperCase()) * 46, q.key === 'quake' ? 660 : 0) * k + 30); shout = { x: qx - w / 2, y: y - 86 * k, w, h: (q.key === 'quake' ? 262 : q.title ? 176 : 100) * k }; if (q.key !== 'mach') st.taken.push(shout); }
        if (sim.world === 'moon') gauges.moon(c, st, sim, !topRight || tall ? W - mr : rx - rr - 22, tall ? ry + rr + 14 : f.clip ? mt + 62 * u /* below the name and the link */ : quit ? Math.max(mt, quit.y + quit.h + 6) : mt, 1 - tourA, tall && quit ? W - mr - quit.x + 8 : 0);
        if (sim.phase === 'approach' && !crashed) { marks.predict(f); const a = clamp((sim.phaseTime - 0.3) * 3); marks.reticle(c, f, a, clamp(((sim.rocket.mach ?? 0) - 1) / 3)); marks.zones(c, f, a); marks.visitors(c, f, a); } else if (sim.phase === 'orbit') { guide.approach(c, st, f); guide.exits(c, st, f, !f.clip && !watching); if ((sim.tli ?? 0) < 0.12) marks.orbit(c, f, guide.ring); } else if (sim.phase === 'lunar' && !crashed) marks.lunar(c, f);
        if (ra > 0.02) radar.draw(c, sim, rx, ry, rr, marks.target, marks.ok ? { x: marks.impact[0], z: marks.impact[2] } : null, dt, ra * (crashed ? 0.85 : 1), small || tall);
        const landed = crashed && sim.orbital ? sim.orbital.reduce((n, o) => n + (o.landed ? 1 : 0), 0) : 0, many = sim.orbital?.length ?? 0; if (crashed && !tour && many && sim.world === 'city') gauges.inbound(c, st, tall && quit ? quit.x - 52 * p : rx, topRight ? ry + rr + 24 : ry - rr - 30 * u - 6, many, landed, landed === many ? clamp(1 - (now - crashAt - 9)) : 1);
        gauges.source(c, st); const edge = st.taken.length; counter(c, f); solid = st.taken.slice(edge); if (ra > 0.5) solid.push({ x: rx - rr, y: ry - rr, w: rr * 2, h: rr * 2 });
        if (f.clip && !tall) { const s = 34 * u, w = s * 5.4 + mr; st.take(W - w, 0, w, mt + s * 1.7); }
        if (watching && !f.clip) for (const q of pad.cover) { st.take(q.x - 6, q.y - 6, q.w + 12, q.h + 12); solid.push(q); }
        if (f.touch && crashed && !tour && !f.clip && !watching) { const b = burnButton(W, H, inset), q = stickHome(W, H, inset); solid.push({ x: b.x - b.r, y: b.y - b.r, w: b.r * 2, h: b.r * 2 }); st.take(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2); st.take(q.x - q.r, q.y - q.r, q.r * 2, q.r * 2 + 20); }
        if (crashed && !tour) { gauges.countdown(c, st, sim); marks.falling(c, f); }
        const slowmo = crashed && !tour && sim.timeScale < 0.55 && !gauges.alarm, iu = Math.max(u, 0.62); if (slowmo) st.take(W / 2 - 170 * iu, 0, 340 * iu, (tall ? H * 0.2 : mt + 30 * u) + 14);
        if (crashed && !tour && !f.touch && !f.clip && !watching && !sim.boomReady && sim.rocket.live && steered < 1.6 && now - crashAt < 7) { const s = 27 * Math.max(u, 0.72); let x = W - mr - 210 * u - s * 9.1, y = H - mb - s * 2.16; if (x < tabEnd + 12) { x = W - mr - s * 9.1; y -= 118; } st.take(x - 8, y - 8, s * 9.1 + 16, s * 2.16 + 16); } // where hints() puts the aftertouch hint
        if (crashed && (slamAt < 0 || now - slamAt < 0.4)) { const g = c.globalAlpha; c.globalAlpha = g * (slamAt >= 0 ? 1 - (now - slamAt) / 0.4 : 1); flags.draw(c, st, solid, shout); c.globalAlpha = g; }
        if (slowmo) { const s = 30 * iu, a = clamp((0.6 - sim.timeScale) * 6) * clamp((now - crashAt) * 5), tw = slamWidth('IMPACT TIME') * s, yy = tall ? H * 0.2 : mt + s * 0.8, ln = tall && sim.world === 'moon' ? 0 : 90 * u; c.save(); c.globalAlpha *= a; slam(c, dpr, 'IMPACT TIME', W / 2, yy, s, 'white', { align: 'center' }); c.fillStyle = '#fff'; c.fillRect(W / 2 - tw / 2 - 14 - ln, yy - s * 0.36, ln, 1.5); c.fillRect(W / 2 + tw / 2 + 14, yy - s * 0.36, ln, 1.5); c.restore(); }
        if (inDock > 0 || sim.phase === 'docking') dock.draw(c, st, sim, { touch: f.touch, coach: !f.clip && !watching }); drawCallout(c, sim.world === 'moon');
        if (!f.clip && !watching && !tour && sim.phase !== 'settled') { if (f.touch) touchControls(c, f); else hints(c, f); }
        if (!f.clip && !watching && tour?.active && slamAt < 0) { const s = 26 * Math.max(u, 0.7); c.save(); c.globalAlpha *= 0.8; if (f.touch) text(c, 'TAP TO SKIP', W - mr, mt + 14, 14, { w: 600, align: 'right', track: 0.1 }); else { keycap(c, 'Space', W - mr - s * 2.7, H - mb - s, s * 2.7, s, false); text(c, 'Skip', W - mr - s * 3, H - mb - s * 0.32, s * 0.6, { align: 'right' }); } c.restore(); }
        c.restore();
      }
      if (cut < 1) gauges.cut(c, st, sim.phaseTime / LUNAR.TRANSFER);
      if (over && !tour) { // silence, one line, more silence
        const t = now - doomAt - 1.3, a = smooth(t / 0.7) * (1 - smooth((t - 3) / 0.8)) * (slamAt < 0 ? 1 : 1 - clamp((now - slamAt) * 5)), z = tall ? 19 * p : 25 * Math.max(u, 0.66), tag = watching && !f.clip && !tall ? pad.cover.reduce((m, q) => Math.min(m, q.y), H) : H, y = Math.min(H * (tall ? 0.7 : 0.953), tag < H ? tag - z * 1.1 : H); if (a > 0) { if (tall || tag < H) scrim(c, W / 2, y - z * 0.3, W * 0.5, 0.8 * a, 0.2); text(c, LAST[sim.doom?.cause ?? last], W / 2, y + z * 0.34, z, { align: 'center', a, track: 0.03 }); } // like a subtitle, in the black bar; over a replay the tag lives there, so one line up
      }
      if (lost && slamAt >= 0 && ended < 1) { c.save(); c.globalAlpha = 1 - ended; verdict(c, tour ? tour.final : sim.total); c.restore(); }
      if (f.clip && ended < 1) { c.save(); c.globalAlpha = 1 - ended; const s = tall ? 25 * p : 34 * u; if (tall) { const y1 = H - mb * 0.9, tw = slamWidth('R.U.D.') * s; text(c, SITE, ml + tw + s * 0.5, y1, s * 0.6, { a: 0.95 }); slam(c, dpr, 'R.U.D.', ml, y1, s, 'white'); } else { slam(c, dpr, 'R.U.D.', W - mr, mt + s * 0.8, s, 'white', { align: 'right' }); text(c, SITE, W - mr, mt + s * 1.42, s * 0.46, { align: 'right', a: 0.92 }); } c.restore(); }
      if (endAt >= 0) endCard(c, f, tour?.final ?? sim.total, now - endAt); c.restore();
    },
  };
}
