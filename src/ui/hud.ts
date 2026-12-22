import type { Hud, HudFrame } from '../contracts.ts';
import type { LedgerItem, SimEvent, Vec3, Zone } from '../types.ts';
import { SATELLITES, AIRBORNE } from '../sim/catalog.ts';
import { Captions } from './captions.ts';
import type { CaptionKey } from './captions.ts';
import { COND, SANS } from './fonts.ts';
import { SITE, commas, money, moneyShort, multiplierText, rankFor, tally } from './format.ts';
import { isDoom } from '../sim/score.ts';
import { burnButton, pad, stickHome, STICK_R } from './input.ts';
import { createRadar, drawIcon } from './radar.ts';
import { slam, slamWidth, warmSlam } from './slam.ts';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
/** prefers-reduced-motion: no shaking type. */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;
const smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };

/** A price tag on a vertical leader line. */
interface Flag { name: string; note: string; count: number; value: number; shown: number; pos: Vec3; born: number; touched: number; life: number; hero: boolean; tour: boolean; ty: number; alpha: number; side: 1 | -1; lift: number; pr: number; }
interface Callout { big: string; title: string; note: string; at: number; hold: number; style: 'gold' | 'white' | 'red'; key: string; count: number; value: number; }
interface Rect { x: number; y: number; w: number; h: number; }

export function createHud(): Hud {
  const radar = createRadar(), captions = new Captions(), M = new Float64Array(16);
  let solid: Rect[] = [];
  const flags: Flag[] = [], owner = new Map<string, Flag>(), taken: Rect[] = [], tags: (() => void)[] = [];
  const P = { x: 0, y: 0, d: 0 };
  let now = 0, dpr = 1, W = 0, H = 0, ml = 0, mr = 0, mt = 0, mb = 0, tall = false, small = false, u = 1, warmed = 0;
  let callout: Callout | null = null, shownDamage = 0, bump = 0, flash = 0, lastTotal = 0, crashAt = -1, multAt = -9, lastMult = 1, readyAt = -9, boomAt = -9;
  let chain = 0, chainAt = -9, chainPop = 0, hintAt = 0, steered = 0, burnT = 0, hot = 0, target: Zone | null = null, targetAt = 0, impactT = 0, impactOk = false, hudPhase = '';
  let slamAt = -1, slamFrom = 0, endAt = -1, tourA = 0, watching = false;
  const impact: Vec3 = [0, 0, 0];

  const reset = () => {
    radar.reset(); captions.clear(); flags.length = 0; owner.clear(); callout = null; now = 0; shownDamage = bump = flash = lastTotal = 0; crashAt = -1; multAt = readyAt = boomAt = chainAt = -9;
    lastMult = 1; chain = chainPop = 0; hintAt = steered = burnT = hot = targetAt = 0; target = null; impactOk = false; hudPhase = ''; slamAt = endAt = -1; tourA = 0; pad.crashed = false;
  };

  // ── Small drawing vocabulary ──────────────────────────────────────────────────────────────
  const project = (x: number, y: number, z: number): boolean => {
    const cw = M[3] * x + M[7] * y + M[11] * z + M[15]; if (cw < 0.5) return false;
    P.x = ((M[0] * x + M[4] * y + M[8] * z + M[12]) / cw * 0.5 + 0.5) * W; P.y = (0.5 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / cw * 0.5) * H; P.d = cw; return true;
  };
  const setCamera = (f: HudFrame) => {
    const a = f.camera.projectionMatrix.elements, b = f.camera.matrixWorldInverse.elements;
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) M[r + 4 * c] = a[r] * b[4 * c] + a[r + 4] * b[4 * c + 1] + a[r + 8] * b[4 * c + 2] + a[r + 12] * b[4 * c + 3];
  };
  const text = (c: Ctx, s: string, x: number, y: number, size: number, o: { w?: 300 | 500 | 600; a?: number; align?: CanvasTextAlign; color?: string; track?: number } = {}) => {
    const wt = o.w ?? 500; c.font = `${wt} ${size}px ${wt === 600 ? COND : SANS}`; c.textAlign = o.align ?? 'left'; c.letterSpacing = `${(o.track ?? 0) * size}px`;
    const w = c.measureText(s).width, pa = c.globalAlpha; c.globalAlpha = pa * (o.a ?? 1);
    c.fillStyle = 'rgba(4,8,18,.55)'; c.fillText(s, x + 0.6, y + Math.max(1, size * 0.05)); c.fillStyle = o.color ?? '#fff'; c.fillText(s, x, y); c.globalAlpha = pa; c.letterSpacing = '0px'; return w;
  };
  /** Thin telemetry numerals in fixed cells. Returns the advance. */
  let cellEm = 0;
  const numeral = (c: Ctx, s: string, x: number, y: number, size: number) => {
    c.font = `300 ${size}px ${SANS}`; c.textAlign = 'left'; if (!cellEm) { for (const d of '0123456789') cellEm = Math.max(cellEm, c.measureText(d).width / size); }
    for (let pass = 0; pass < 2; pass++) { let cx = x; c.fillStyle = pass ? '#fff' : 'rgba(4,8,18,.5)';
      for (const ch of s) { const w = c.measureText(ch).width, dg = ch >= '0' && ch <= '9', cw = dg ? cellEm * size : w; c.fillText(ch, cx + (cw - w) / 2 + (pass ? 0 : 0.6), y + (pass ? 0 : 1.4)); cx += cw; }
      if (pass) return cx - x; }
    return 0;
  };
  const keycap = (c: Ctx, label: string, x: number, y: number, w: number, s: number, down: boolean, gold = false) => {
    c.beginPath(); c.roundRect(x, y, w, s, s * 0.16); c.fillStyle = down ? '#fff' : gold ? 'rgba(255,177,43,.96)' : 'rgba(6,11,24,.42)'; c.fill(); c.strokeStyle = gold ? '#ffe08a' : 'rgba(255,255,255,.75)'; c.lineWidth = 1.2; c.stroke();
    c.font = `500 ${s * 0.46}px ${SANS}`; c.textAlign = 'center'; c.fillStyle = down || gold ? '#0a0f1c' : '#fff'; c.fillText(label, x + w / 2, y + s * 0.66);
  };
  const scrim = (c: Ctx, x: number, y: number, r: number, a: number, sy = 1) => {
    c.save(); c.translate(x, y); c.scale(1, sy); const g = c.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, `rgba(4,8,18,${a})`); g.addColorStop(0.5, `rgba(4,8,18,${a * 0.55})`); g.addColorStop(1, 'rgba(4,8,18,0)'); c.fillStyle = g; c.fillRect(-r, -r, r * 2, r * 2); c.restore();
  };

  // ── Events ────────────────────────────────────────────────────────────────────────────────
  const call = (key: string, value: number, title: string, note: string, style: Callout['style'] = 'gold', big?: string) => {
    if (callout && callout.key === key && now - callout.at < 2.6 && value) { callout.count++; callout.value += value; callout.big = '+' + money(callout.value); callout.title = `${title} ×${callout.count}`; callout.at = now; return; }
    callout = { big: big ?? '+' + money(value), title, note, at: now, hold: 1.7, style, key, count: 1, value };
  };
  const damageFlag = (key: string, label: string, add: number, value: number, pos: Vec3, hero: boolean) => {
    let fl = owner.get(key);
    if (fl && now - fl.touched < fl.life + 0.3) { fl.value += add; fl.touched = now; return; }
    for (const o of flags) if (!o.tour && !o.hero && o.name === label && now - o.touched < 1.8 && Math.hypot(o.pos[0] - pos[0], o.pos[2] - pos[2]) < 75) {
      o.value += value; o.count++; o.touched = now; for (let i = 0; i < 3; i++) o.pos[i] += (pos[i] - o.pos[i]) / o.count; owner.set(key, o); return;
    }
    if (flags.length > 60) return;
    fl = { name: label, note: '', count: 1, value, shown: value * 0.35, pos: [pos[0], pos[1], pos[2]], born: now, touched: now, life: hero ? 3 : 2.1, hero, tour: false, ty: NaN, alpha: 0, side: 1, lift: 0.7 + ((flags.length * 0.37) % 0.6), pr: 0 };
    owner.set(key, fl); flags.push(fl);
  };
  const onEvents = (f: HudFrame) => {
    const { sim } = f, L = sim.layout;
    for (const e of f.events as readonly SimEvent[]) switch (e.t) {
      case 'phase':
        hintAt = now;
        if (e.phase === 'orbit') captions.say('orbit', now, 2); else if (e.phase === 'entry') captions.say('entry', now, 2);
        else if (e.phase === 'approach') { captions.say('approach', now, 2); flags.length = 0; owner.clear(); }
        else if (e.phase === 'settled') captions.say(sim.total < 1e6 ? 'nothing' : 'settled', now, 3);
        break;
      case 'pickup': {
        const p = L.pickups.find((q) => q.id === e.id);
        if (e.type === 'fuel') { call('fuel', 0, 'PROPELLANT', 'Now, or later. Your choice.', 'white', e.label.replace(/ FUEL$/, '')); captions.say('fuel', now, 2); }
        else if (e.type === 'cash') { call('cash', p?.value ?? 5e7, e.label, 'Somebody in claims is getting fired'); captions.say('cash', now, 2); }
        else if (e.type === 'half') { call('half', 0, e.label, 'Multiplier halved. Everyone is safer.', 'red', '×½'); captions.say('half', now, 2); }
        else { call('mult', 0, 'MULTIPLIER', e.label === '+1 MULTIPLIER' ? 'Everything costs more now' : 'Accounting has been notified', 'gold', multiplierText(sim.multiplier)); captions.say('mult', now, 2); }
        break;
      }
      case 'satellite': { const s = L.satellites.find((q) => q.id === e.id); call('s' + (s?.type ?? e.id), e.value, e.label, s?.note ?? ''); if (s) captions.say(s.type as CaptionKey & keyof typeof SATELLITES, now, 3); break; }
      case 'airborne': { const a = L.airborne.find((q) => q.id === e.id); call('a' + (a?.type ?? e.id), e.value, e.label, a?.note ?? ''); if (a) captions.say(a.type as CaptionKey & keyof typeof AIRBORNE, now, 3); break; }
      case 'impact':
        crashAt = now; flash = 1; callout = null; radar.mark(e.pos[0], e.pos[2]);
        captions.say(e.surface === 'building' ? 'impactBuilding' : e.surface === 'water' ? 'impactWater' : e.surface === 'vehicle' ? 'impactVehicle' : 'impactGround', now, 4); break;
      case 'cluster': if (e.cells > 24) captions.say('collapse', now, 3); break;
      case 'explosion': radar.mark(e.pos[0], e.pos[2]); if (e.kind in EXPLOSION_LINES && e.power > 1) captions.say(EXPLOSION_LINES[e.kind]!, now, 3); break;
      case 'vehicle': if (e.first) { chain = now - chainAt < 1.7 ? chain + 1 : 1; chainAt = now; chainPop = 1; if (chain === 12 || chain === 40) captions.say('pileup', now, 2, { n: chain }); } break;
      case 'boomReady': readyAt = now; captions.say('ready', now, 2); break;
      case 'boom': boomAt = now; flash = 1; radar.mark(e.pos[0], e.pos[2]); captions.say('boom', now, 4); call('boom', 0, e.left ? 'CRASHBREAKER' : 'FINAL CRASHBREAKER', '', 'gold', 'BOOM'); callout!.hold = 0.75; break;
      case 'damage': if (sim.sinceImpact >= 0 && !f.tour) { damageFlag(e.key, e.label, e.add, e.value, e.pos, !!sim.ledger.get(e.key)?.hero); if (e.add > 2e5) radar.mark(e.pos[0], e.pos[2]); if (e.key === 'donut' && e.first) captions.say('donut', now, 3); } break;
    }
  };

  // ── Pieces ────────────────────────────────────────────────────────────────────────────────
  const telemetry = (c: Ctx, f: HudFrame, alpha: number) => {
    const { sim } = f, r = sim.rocket, size = tall ? 25 * (W / 390) : 43 * u, unit = size * 0.4, gap = size * (tall ? 0.5 : 0.72), x0 = ml, y = mt + size * 0.8;
    scrim(c, x0 + size * 2, y, size * (tall ? 9 : 11), 0.42 * Math.max(alpha, 0.6), 0.42);
    if (sim.phase === 'entry') alpha *= 0.55 + 0.45 * Math.abs(Math.sin(now * 37) * Math.sin(now * 23.7));
    c.save(); c.globalAlpha *= alpha;
    const crashed = sim.sinceImpact >= 0; let x = x0;
    if (crashed) {
      const t = sim.sinceImpact / 60, blink = now % 1 < 0.62;
      c.fillStyle = '#ff5a36'; if (blink) c.fillRect(x, y - size * 0.44, size * 0.22, size * 0.22);
      x += size * 0.42; x += text(c, 'LOSS OF SIGNAL', x, y - size * 0.18, size * 0.44, { w: 500, track: 0.08 }) + size * 0.4;
      numeral(c, `T+${t.toFixed(1)}`, x, y - size * 0.18, size * 0.5);
      taken.push({ x: 0, y: 0, w: x + size, h: y + size }); c.restore(); return y + size * 0.1;
    }
    const km = r.altKm, m = km * 1000, alt = km >= 100 ? km.toFixed(0) : km >= 10 ? km.toFixed(1) : commas(m);
    x += numeral(c, alt, x, y, size) + size * 0.12; x += text(c, km >= 10 ? 'km' : 'm', x, y, unit, { a: 0.85 }) + gap;
    c.fillStyle = '#fff'; const t = size * 0.2; c.beginPath(); c.moveTo(x, y - size * 0.46); c.lineTo(x + t * 1.7, y - size * 0.46); c.lineTo(x + t * 0.85, y - size * 0.46 + t * 1.4); c.closePath(); c.fill(); x += t * 2.3;
    x += numeral(c, commas(r.speed), x, y, size) + size * 0.12; x += text(c, 'm/s', x, y, unit, { a: 0.85 }) + gap;
    x += numeral(c, String(Math.ceil(r.fuel * 100)), x, y, size) + size * 0.1; x += text(c, '% fuel', x, y, unit, { a: 0.85 });
    const bw = x - x0, by = y + size * 0.36, fw = bw * clamp(r.fuel), th = Math.max(2, size * 0.055);
    c.fillStyle = 'rgba(255,255,255,.26)'; c.fillRect(x0, by, bw, th);
    if (hot > 0.02 && fw > 1) {
      const g = c.createLinearGradient(x0, 0, x0 + fw, 0); g.addColorStop(0, '#fff'); g.addColorStop(clamp(1 - 0.75 * hot), '#fff3d0'); g.addColorStop(clamp(1 - 0.3 * hot, 0, 0.98), '#ffb12b'); g.addColorStop(1, '#ff4d12'); c.fillStyle = g; c.fillRect(x0, by - th * 0.35 * hot, fw, th * (1 + 0.7 * hot));
      const fl = size * (0.5 + 0.16 * Math.sin(now * 61)), rg = c.createRadialGradient(x0 + fw, by + th / 2, 0, x0 + fw, by + th / 2, fl); rg.addColorStop(0, `rgba(255,214,120,${0.95 * hot})`); rg.addColorStop(0.25, `rgba(255,120,30,${0.55 * hot})`); rg.addColorStop(1, 'rgba(255,80,10,0)'); c.fillStyle = rg; c.fillRect(x0 + fw - fl, by - fl, fl * 2, fl * 2);
    } else { c.fillStyle = r.fuel < 0.15 ? (now % 0.5 < 0.3 ? '#ff5a36' : '#ffb7a4') : '#fff'; c.fillRect(x0, by, fw, th); }
    c.restore(); taken.push({ x: 0, y: 0, w: x + 10, h: by + size * 1.3 });
    return by + th;
  };

  const caption = (c: Ctx, y: number, maxW: number) => {
    const s = captions.current; if (!s) return;
    const size = tall ? 14.5 * (W / 390) : Math.max(13.5, 18 * u), age = now - s.at, a = Math.min(1, age * 8) * (1 - clamp((now - s.until) / 0.5)), n = Math.min(s.text.length, Math.floor(age * 52));
    c.save(); c.globalAlpha *= a; c.font = `500 ${size}px ${SANS}`;
    // Break on the full text so words never jump lines while typing.
    const lines: string[] = []; let line = ''; for (const w of s.text.split(' ')) { if (line && c.measureText(line + ' ' + w).width > maxW) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w; } lines.push(line); taken.push({ x: 0, y, w: Math.min(maxW, c.measureText(s.text).width) + ml + size, h: size * (lines.length * 1.3 + 0.9) });
    c.fillStyle = '#ffb12b'; c.fillRect(ml, y + size * 0.55, 2, size * (lines.length * 1.3 - 0.15));
    let left = n; lines.forEach((l, i) => { if (left <= 0) return; const part = l.slice(0, left); left -= l.length + 1; const w = text(c, part, ml + size * 0.7, y + size * (1.4 + i * 1.3), size, { a: 0.96 }); if (left < 0 && age * 52 < s.text.length) { c.fillStyle = '#fff'; c.fillRect(ml + size * 0.7 + w + 2, y + size * (0.62 + i * 1.3), size * 0.45, size * 0.9); } });
    c.restore();
  };

  const predict = (f: HudFrame) => {
    // The flight path swings onto the nose within a fraction of a second, so aim along the nose, not the velocity.
    const { pos: p, vel: v, quat: q } = f.sim.rocket, sp = Math.hypot(v[0], v[1], v[2]); impactOk = false; if (sp < 5) return;
    const dx = -2 * (q[0] * q[2] + q[3] * q[1]), dy = 2 * (q[3] * q[0] - q[1] * q[2]), dz = 2 * (q[0] * q[0] + q[1] * q[1]) - 1; let s = 0;
    for (let i = 0; i < 900 && s < 6000; i++) {
      const y = p[1] + dy * s, h = radar.height(p[0] + dx * s, p[2] + dz * s);
      if (y <= Math.max(h, 0)) { impactOk = true; break; }
      s += y > 280 ? Math.max(8, dy < 0 ? (y - 270) / -dy : 60) : 6;
    }
    if (!impactOk) return;
    const k = impactT > 0 ? 0.4 : 1; impactT = s / sp; const t: Vec3 = [p[0] + dx * s, Math.max(0, p[1] + dy * s), p[2] + dz * s]; for (let i = 0; i < 3; i++) impact[i] += (t[i] - impact[i]) * k;
    let best: Zone | null = null, bd = Infinity; for (const z of f.sim.layout.zones) { const d = Math.hypot(z.x - t[0], z.z - t[2]) - z.r; if (d < bd) { bd = d; best = z; } }
    if (bd > 30) best = null; if (best !== target) { target = best; targetAt = now; }
  };

  const reticle = (c: Ctx, f: HudFrame, a: number) => {
    if (!impactOk || a <= 0) return;
    const cam = f.camera.matrixWorld.elements, dist = Math.hypot(cam[12] - impact[0], cam[13] - impact[1], cam[14] - impact[2]), r = Math.max(20, dist * 0.026), y = impact[1] + 1.5;
    const ring = (rad: number, a0: number, a1: number) => { let ok = false; for (let i = 0; i <= 20; i++) { const t = a0 + ((a1 - a0) * i) / 20; if (project(impact[0] + Math.cos(t) * rad, y, impact[2] + Math.sin(t) * rad)) { if (ok) c.lineTo(P.x, P.y); else c.moveTo(P.x, P.y); ok = true; } } };
    c.save(); c.globalAlpha *= a; c.lineCap = 'butt';
    for (let pass = 0; pass < 2; pass++) {
      c.strokeStyle = pass ? '#ffb12b' : 'rgba(10,6,2,.6)'; c.lineWidth = (small ? 1.6 : 2.2) + (pass ? 0 : 2); c.beginPath(); const spin = now * 0.7;
      for (let q = 0; q < 4; q++) ring(r, spin + q * TAU / 4 + 0.16, spin + (q + 1) * TAU / 4 - 0.16);
      for (let q = 0; q < 4; q++) { const t = (q * TAU) / 4; if (project(impact[0] + Math.cos(t) * r * 0.55, y, impact[2] + Math.sin(t) * r * 0.55)) { c.moveTo(P.x, P.y); project(impact[0] + Math.cos(t) * r * 0.12, y, impact[2] + Math.sin(t) * r * 0.12); c.lineTo(P.x, P.y); } }
      c.stroke();
    }
    if (project(impact[0], y, impact[2])) { const s = Math.max(12, 14 * u), px = P.x, py = P.y; project(impact[0], y, impact[2] + r); const by = Math.max(P.y, py) + s * 1.7; text(c, `IMPACT  ${impactT.toFixed(1)} s`, px, by, s * 1.05, { w: 600, align: 'center', track: 0.06, color: '#ffcf6b' }); taken.push({ x: px - s * 4, y: py - s * 2.4, w: s * 8, h: by - py + s * 2.8 });
      if (target) { // what you are about to ruin, spelled out next to the reticle
        const nm = s * 1.5, b = by - py - s * 0.6, q = easeOut((now - targetAt) / 0.2), lead = s * 1.6, right = px + b + lead + s * 11 < W, dir = right ? 1 : -1, x1 = px + dir * (b + lead), y1 = py - s * 1.5, al = right ? 'left' as const : 'right' as const;
        c.strokeStyle = '#ffc531'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(px + dir * b * 0.8, py - b * 0.35); c.lineTo(x1, y1); c.lineTo(x1 + dir * s * 11 * q, y1); c.stroke();
        text(c, target.name, x1 + dir * 4, y1 - s * 0.45, nm, { w: 600, track: 0.05, align: al, color: '#ffd766', a: q }); text(c, target.hint, x1 + dir * 4, y1 + s * 1.15, s * 0.98, { align: al, a: q * 0.95 }); taken.push({ x: right ? x1 : x1 - s * 11, y: y1 - s * 2, w: s * 11, h: s * 3.6 });
      } }
    c.restore();
  };

  const free = (x: number, y: number, w: number, h: number) => { for (const t of taken) if (x < t.x + t.w && x + w > t.x && y < t.y + t.h && y + h > t.y) return false; return true; };

  const zoneMarkers = (c: Ctx, f: HudFrame, a: number) => {
    if (a <= 0) return;
    const p = f.sim.rocket.pos, zones = f.sim.layout.zones, name = Math.max(12.5, 17 * u) * (tall ? W / 390 : 1);
    const order = zones.filter((z) => z !== target).map((z) => ({ z, s: z.heat * 1.2 - (impactOk ? Math.hypot(z.x - impact[0], z.z - impact[2]) / 420 : 0) })).sort((q, r) => r.s - q.s);
    let n = 0; const max = small ? 3 : 4;
    for (const { z, s } of order) {
      if (n >= max || s < -0.4) break;
      const top = Math.min(110, radar.height(z.x, z.z)) * 0.5 + 12; if (!project(z.x, top, z.z)) continue;
      const x = P.x, y = P.y, b = clamp((z.r * 0.8 * H) / P.d, small ? 11 : 14, small ? 40 : 64), d = Math.hypot(p[0] - z.x, p[1], p[2] - z.z);
      if (x < 20 || x > W - 20 || y < 20 || y > H - 30) continue;
      const label = z.name, tw = (() => { c.font = `600 ${name}px ${COND}`; return c.measureText(label).width * 1.08; })(), left = x + b + 8 + tw > W - 8, lx = left ? x - b - 8 - tw : x + b + 8, hgt = name * 2.1;
      if (!free(lx - 4, y - b, tw + 8, hgt) || !free(x - b, y - b, b * 2, b * 2)) continue;
      taken.push({ x: lx - 6, y: y - b - 2, w: tw + 12, h: hgt + 4 }, { x: x - b, y: y - b, w: b * 2, h: b * 2 }); n++;
      c.save(); c.globalAlpha *= a * 0.8; const q = b * 0.34, col = '#fff';
      for (let pass = 0; pass < 2; pass++) { c.strokeStyle = pass ? col : 'rgba(4,8,18,.5)'; c.lineWidth = 1.3 + (pass ? 0 : 2); c.beginPath(); for (const sx of [-1, 1]) for (const sy of [-1, 1]) { c.moveTo(x + sx * b, y + sy * (b - q)); c.lineTo(x + sx * b, y + sy * b); c.lineTo(x + sx * (b - q), y + sy * b); } c.stroke(); }
      if (b > 19) { c.fillStyle = c.strokeStyle = col; drawIcon(c, z.icon, x, y, small ? 6 : 8 * Math.max(1, u)); }
      text(c, label, lx, y - b + name * 0.86, name, { w: 600, track: 0.05 });
      text(c, d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`, lx, y - b + name * 1.85, name * 0.8, { a: 0.8 });
      c.restore();
    }
  };

  /** Orbit: the next few things worth hitting, with their sticker price. */
  const orbitMarkers = (c: Ctx, f: HudFrame) => {
    const p = f.sim.rocket.pos, s = Math.max(12.5, 16 * u) * (tall ? W / 390 : 1); let n = 0;
    const mark = (x: number, y: number, z: number, r: number, label: string, sub: string, col: string) => {
      const dz = p[2] - z; if (dz < 60 || dz > 1700 || n >= 3 || !project(x, y, z)) return;
      const b = clamp((r * 1.25 * H * f.camera.projectionMatrix.elements[5] * 0.5) / P.d, 9, H * 0.2), a = clamp((1700 - dz) / 500) * clamp((dz - 60) / 160), px = P.x, py = P.y; if (px < 0 || px > W || py < 0 || py > H) return; n++;
      c.save(); c.globalAlpha *= a; c.strokeStyle = col; c.lineWidth = 1.4; const q = b * 0.36; c.beginPath(); for (const sx of [-1, 1]) for (const sy of [-1, 1]) { c.moveTo(px + sx * b, py + sy * (b - q)); c.lineTo(px + sx * b, py + sy * b); c.lineTo(px + sx * (b - q), py + sy * b); } c.stroke();
      const ly = py - b + s * 0.8, lw = label.length * s * 0.52; let side = 1; if (!free(px + b + 7, ly - s, lw, s * 2.2)) side = -1;
      const lx = px + side * (b + 7), rx = side > 0 ? lx : lx - lw; if (free(rx, ly - s, lw, s * 2.2)) { const align = side > 0 ? 'left' as const : 'right' as const; text(c, label, lx, ly, s, { w: 600, track: 0.04, align }); text(c, sub, lx, ly + s * 1.02, s, { w: 600, color: col, align }); taken.push({ x: rx, y: ly - s, w: lw, h: s * 2.4 }); }
      taken.push({ x: px - b, y: py - b, w: b * 2, h: b * 2 });
      c.restore();
    };
    const ahead = [...f.sim.layout.satellites.filter((o) => !f.sim.satelliteHit[o.id]), ...f.sim.layout.pickups.filter((o) => o.stage === 'orbit' && !f.sim.pickupTaken[o.id])].sort((q, r) => r.z - q.z);
    for (const o of ahead) {
      if (!('stage' in o)) mark(o.x, o.y, o.z, o.r, o.label.replace(/ \(.*/, '').toUpperCase(), moneyShort(o.value), '#ffc531');
      else mark(o.x, o.y, o.z, o.r, o.type === 'half' ? 'AVOID' : o.type === 'fuel' ? 'FUEL' : 'MULTIPLIER', o.type === 'half' ? '×½' : o.type === 'fuel' ? '+15%' : '+' + o.value, o.type === 'half' ? '#ff6a4d' : '#8fe8ff');
    }
  };

  const drawFlags = (c: Ctx, f: HudFrame) => {
    const k = tall ? W / 390 : Math.max(u, 0.72), dt = f.realDt;
    for (let i = flags.length - 1; i >= 0; i--) { const l = flags[i]; if (now - l.touched > l.life + 0.4) { flags.splice(i, 1); for (const [key, o] of owner) if (o === l) owner.delete(key); } else l.pr = Math.log10(l.value + 1) + (l.hero ? 1.6 : 0) + (l.tour ? 20 - (now - l.born) : -(now - l.touched) * 1.2) + (l.alpha > 0.5 ? 0.7 : 0); }
    flags.sort((a, b) => b.pr - a.pr);
    let n = 0; const max = small ? 5 : tall ? 7 : 9;
    for (const l of flags) {
      l.shown += (l.value - l.shown) * Math.min(1, dt * 9); if (l.value - l.shown < Math.max(1, l.value * 1e-3)) l.shown = l.value;
      const age = now - l.born, newest = l.tour && l === flags[0], big = newest ? 1.55 : l.hero || l.value > 2e7 ? 1.18 : l.value < 3e4 ? 0.86 : 1, ns = 18.5 * k * big, vs = 25 * k * big, title = (l.count > 1 ? `${l.count}× ` : '') + l.name, val = money(l.shown);
      const fit = clamp((W - 28) / (slamWidth(title, { weight: 700 }) * ns)), nsz = ns * Math.min(1, fit), tw = Math.max(slamWidth(title, { weight: 700 }) * nsz, slamWidth(val, { tabular: true }) * vs), note = newest ? l.note : '', bh = nsz + vs * 1.02 + (note ? 19 * k : 0);
      let want = n < max && project(l.pos[0], l.pos[1], l.pos[2]) && P.x > -40 && P.x < W + 40 && P.y > 0 && P.y < H * 1.25 ? 1 : 0; const ax = P.x, ground = Math.min(P.y, H + 10); let ay = ground; for (const t of solid) if (ax > t.x && ax < t.x + t.w && ay > t.y) ay = t.y; // stop at the counter, not across it
      let ty = ay - bh - l.lift * 74 * k * big;
      if (want) {
        if (!l.alpha) l.side = ax + tw + 12 > W && ax > W * 0.45 ? -1 : 1;
        const x = l.side > 0 ? clamp(ax, 10, W - tw - 14) : clamp(ax, 14 + tw, W - 10) - tw - 8; ty = clamp(ty, mt, H - mb - bh); let ok = false;
        for (let i = 0; i < 10; i++) { if (free(x - 2, ty - 2, tw + 12, bh + 6)) { ok = true; break; } ty -= bh * 0.5; if (ty < mt) break; }
        if (ok) { taken.push({ x: x - 2, y: ty - 2, w: tw + 14, h: bh + 6 }); n++; } else want = 0;
      }
      const out = clamp((l.life + 0.35 - (now - l.touched)) / 0.35); l.alpha += (want * out - l.alpha) * Math.min(1, dt * 14); if (l.alpha < 0.02) { l.ty = NaN; continue; }
      if (Number.isNaN(l.ty)) l.ty = ty; else if (want) l.ty += (ty - l.ty) * Math.min(1, dt * 9);
      const top = l.ty, grow = easeOut(age / 0.16), x = l.side > 0 ? clamp(ax, 10, Math.max(10, W - tw - 14)) : clamp(ax, 14 + tw, W - 10), tx = l.side > 0 ? x + 8 * k : x - 8 * k, pop = 1 + 0.35 * (1 - easeOut(age / 0.2));
      c.save(); c.globalAlpha *= l.alpha;
      c.strokeStyle = 'rgba(4,8,18,.55)'; c.lineWidth = 4; c.beginPath(); c.moveTo(ax, ay); c.lineTo(x, lerp(ay, top + 2, grow)); c.stroke();
      c.strokeStyle = '#fff'; c.lineWidth = newest ? 2.4 : 1.7; c.stroke(); if (ay === ground) { c.fillStyle = '#fff'; c.beginPath(); c.arc(ax, ay, newest ? 4.5 : 3, 0, TAU); c.fill(); }
      c.restore();
      if (grow > 0.5) tags.push(() => { // text goes over every line, never under one
        const al = l.side > 0 ? 'left' as const : 'right' as const; c.save(); c.globalAlpha *= l.alpha;
        slam(c, dpr, title, tx, top + nsz * 0.86, nsz * pop, 'white', { weight: 700, align: al }); slam(c, dpr, val, tx, top + nsz + vs * 0.84, vs * pop, 'gold', { align: al, tabular: true });
        if (note) text(c, note, tx + (l.side > 0 ? 2 : -2), top + nsz + vs + 15 * k, 15 * k, { align: al, a: clamp((age - 0.25) * 4) });
        c.restore();
      });
    }
    for (const t of tags) t(); tags.length = 0;
  };

  const drawCallout = (c: Ctx) => {
    const o = callout; if (!o) return; const age = now - o.at; if (age > o.hold + 0.3) { callout = null; return; }
    const inn = easeOut(age / 0.15), out = smooth((age - o.hold) / 0.28), k = tall ? W / 390 * 0.62 : Math.max(u, 0.6), y = H * (tall ? 0.31 : 0.29), shake = age < 0.22 && !CALM ? (0.22 - age) * 40 * k : 0;
    const fit = clamp((W - ml - mr) / (slamWidth(o.big, { tabular: true }) * 96 * k * 1.02)), sz = 96 * k * fit * (o.big.length < 5 ? 1.35 : 1);
    scrim(c, W / 2, y, 420 * k, 0.32 * inn * (1 - out), 0.4);
    c.save(); c.translate(W / 2 + Math.sin(now * 90) * shake - out * W * 0.12, y + Math.cos(now * 77) * shake); c.rotate(-0.042); const s = lerp(2.4, 1, inn); c.scale(s, s); c.globalAlpha *= Math.min(1, age * 14) * (1 - out);
    slam(c, dpr, o.big, 0, 0, sz, o.style, { align: 'center' });
    if (age < 0.09) slam(c, dpr, o.big, 0, 0, sz, 'white', { align: 'center' });
    const t2 = easeOut((age - 0.07) / 0.14), title = o.title.toUpperCase(), ts = Math.min(44 * k, (W - ml - mr) / slamWidth(title, { weight: 700 })); if (t2 > 0) { slam(c, dpr, title, (1 - t2) * 160 * k, ts * 1.02, ts, 'white', { weight: 700, align: 'center', alpha: t2 }); if (o.note) text(c, o.note, 0, ts * 1.02 + 26 * Math.max(k, 0.8), Math.max(14, 20 * k), { align: 'center', a: t2 }); }
    c.restore();
  };

  /** Pre-impact running tab (small, top centre), then the monster bottom-left. */
  const counter = (c: Ctx, f: HudFrame) => {
    const { sim, tour } = f, k = tall ? W / 390 * 0.66 : Math.max(u, 0.6), crash = clamp((now - crashAt) / 0.45) * (crashAt >= 0 ? 1 : 0);
    if (crashAt < 0 && sim.sinceImpact < 0) {
      if (sim.damage <= 0 && sim.multiplier === 1) return;
      const y = tall ? mt + 118 * (W / 390) : mt + 34 * u + 6, sz = 38 * k * (1 + bump * 0.25), mw = slamWidth(multiplierText(sim.multiplier)) * sz * 1.15, dw = sim.damage > 0 ? slamWidth(money(shownDamage), { tabular: true }) * sz : 0;
      if (callout && now - callout.at < callout.hold && tall) return;
      const x = W / 2 - (dw + (dw ? sz * 0.3 : 0) + (sim.multiplier !== 1 ? mw : 0)) / 2;
      if (dw) slam(c, dpr, money(shownDamage), x, y, sz, 'gold', { tabular: true });
      if (sim.multiplier !== 1) slam(c, dpr, multiplierText(sim.multiplier), x + (dw ? dw + sz * 0.3 : 0), y, sz * 1.15 * (1 + 0.8 * (1 - easeOut((now - multAt) / 0.3))), sim.multiplier < 1 ? 'red' : 'white');
      return;
    }
    const cl = f.touch && !f.clip && !tour && !tall ? stickHome(W, H, f.inset).x + STICK_R + 26 : ml, maxW = W - ml - mr, touchLift = f.touch && !f.clip && !tour ? (tall ? 188 : 0) : 0, brand = f.clip && tall ? 58 * k : 0;
    const settle = slamAt >= 0 ? smooth((now - slamAt) / 0.5) : 0, doom = !!tour && isDoom(tour.final), val = tour ? (slamAt >= 0 && !doom ? lerp(slamFrom, tour.final, easeOut((now - slamAt - 0.12) / 0.7)) : tour.counted) : shownDamage, str = doom && slamAt >= 0 ? tally(tour!.final) : money(val);
    const mult = sim.multiplier, showMult = mult !== 1, em = slamWidth(doom && slamAt >= 0 ? str : money(Math.max(doom ? 0 : tour?.final ?? 0, val)), { tabular: true });
    const sz0 = Math.min(98 * k, (tall ? maxW : cl > ml ? W * 0.52 : (W - ml) * 0.58) / (em + (showMult ? 0.2 + slamWidth(multiplierText(mult)) * 0.66 : 0.05))), sz1 = Math.min(150 * k, maxW * 0.97 / em), pop = 1 + bump * 0.09 + (slamAt >= 0 ? 0.35 * (1 - easeOut((now - slamAt - 0.1) / 0.35)) * (now - slamAt > 0.1 ? 1 : 0) : 0), sz = lerp(sz0, sz1, settle) * pop;
    const w = slamWidth(str, { tabular: true }) * sz, y0 = H - mb - (tour ? 12 : 36) * k - touchLift - brand + (1 - easeOut(crash)) * 60, y1 = H * (tall ? 0.56 : 0.64), x = lerp(cl, (W - w) / 2, settle), y = lerp(y0, y1, settle);
    const a = easeOut(crash);
    c.save(); c.globalAlpha *= a; scrim(c, x + w / 2, y - sz * 0.3, Math.max(w * 0.85, 220 * k), 0.5, 0.42);
    taken.push({ x: 0, y: y - sz * 1.5, w: x + w + sz, h: sz * 2 });
    if (settle < 1) text(c, 'DAMAGE', cl + sz0 * 0.06, y0 - sz0 * 0.86, Math.max(12, 17 * k), { w: 600, track: 0.16, a: (1 - settle) * 0.92 });
    slam(c, dpr, str, x, y, sz, 'gold', { tabular: true });
    if (flash > 0.02) slam(c, dpr, str, x, y, sz, 'white', { tabular: true, alpha: flash * 0.75 });
    if (showMult) { const fly = slamAt >= 0 ? easeOut((now - slamAt) / 0.14) : 0, mp = 1 + 0.7 * (1 - easeOut((now - multAt) / 0.3)); if (fly < 1) slam(c, dpr, multiplierText(mult), x + w + sz * lerp(0.14, -0.6, fly), y, sz * lerp(0.62, 1.5, fly) * mp, mult < 1 ? 'red' : 'white', { alpha: 1 - fly }); }
    // Pile-up chain rides on top of the counter.
    const ca = clamp((chainAt + 1.9 - now) / 0.35); if (chain >= 3 && ca > 0 && !tour) { const cs = 42 * k * (1 + chainPop * 0.16); slam(c, dpr, `PILE-UP ×${chain}`, cl, y0 - sz0 * 0.86 - Math.max(12, 17 * k) * 1.35, cs, 'white', { alpha: ca, weight: 900 }); }
    c.restore();
    if (tour && settle > 0) {
      const rk = rankFor(tour.final), ra = easeOut((now - slamAt - 0.55) / 0.2);
      if (ra > 0 && !(endAt >= 0 && now > endAt + 0.3)) { const t = rk.title.toUpperCase(), rs = Math.min(58 * k, maxW / slamWidth(t)); c.save(); c.globalAlpha *= ra * (endAt >= 0 ? 1 - clamp((now - endAt) / 0.3) : 1); c.translate(W / 2, y1 + rs * 1.25); c.scale(lerp(1.7, 1, ra), lerp(1.7, 1, ra)); slam(c, dpr, t, 0, 0, rs, 'white', { align: 'center' }); c.restore(); }
    }
    if (!tour) meter(c, f, cl, y0, k, a);
  };

  const meter = (c: Ctx, f: HudFrame, x0: number, y0: number, k: number, a: number) => {
    const { sim } = f, ready = sim.boomReady, left = 3 - sim.boomsUsed, mw = (tall ? 300 : 330) * k, mh = 9 * k, x = x0 + 4 * k, y = y0 + 14 * k; if (left <= 0) return;
    c.save(); c.globalAlpha *= a; c.translate(x, y); c.transform(1, 0, -0.35, 1, 0, 0);
    c.fillStyle = 'rgba(4,8,18,.62)'; c.fillRect(-3, -3, mw + 6, mh + 6); c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(0, 0, mw, mh);
    const v = clamp(ready ? 1 : sim.boomMeter), g = c.createLinearGradient(0, 0, mw, 0); g.addColorStop(0, '#ff4d12'); g.addColorStop(0.6, '#ffa31a'); g.addColorStop(1, '#ffe169'); c.fillStyle = g; c.fillRect(0, 0, mw * v, mh);
    if (ready) { c.fillStyle = `rgba(255,255,255,${0.35 + 0.35 * Math.sin(now * 14)})`; c.fillRect(0, 0, mw, mh); }
    c.fillStyle = 'rgba(4,8,18,.75)'; for (let i = 1; i < 10; i++) c.fillRect((mw * i) / 10 - 0.75, 0, 1.5, mh);
    c.restore();
    const s = Math.max(11.5, 15 * k); c.save(); c.globalAlpha *= a; const dry = !ready && sim.rocket.fuel <= 0.03; text(c, dry ? 'NO FUEL LEFT' : 'CRASHBREAKER', x + mw + 10 * k, y + mh, s, { w: 600, track: 0.08, color: ready ? '#ffd766' : dry ? '#ff8a6b' : '#fff', a: ready ? 1 : 0.75 }); if (dry) { c.restore(); return; }
    for (let i = 0; i < 3; i++) { c.fillStyle = i < left ? '#ffb12b' : 'rgba(255,255,255,.25)'; const px = x + mw + 10 * k + s * 7.4 + i * s * 0.72; c.beginPath(); c.moveTo(px, y + mh); c.lineTo(px + s * 0.42, y + mh); c.lineTo(px + s * 0.42 + mh * 0.3, y); c.lineTo(px + mh * 0.3, y); c.fill(); }
    c.restore();
    if (ready && !f.clip && !watching && !f.touch) { // the one prompt nobody may miss
      const p = 1 + 0.045 * Math.sin(now * 9), inn = easeOut((now - readyAt) / 0.2), sz = 50 * k * p, cap = 46 * k, tw = slamWidth('CRASHBREAKER') * 50 * k, cw = cap * 2.5, tot = cw + 14 * k + tw, cx = W / 2 - tot / 2, cy = H * 0.76;
      c.save(); c.globalAlpha *= inn; scrim(c, W / 2, cy, tot * 0.7, 0.4, 0.3); c.translate(W / 2, cy); c.scale(lerp(1.8, 1, inn), lerp(1.8, 1, inn)); c.translate(-W / 2, -cy);
      keycap(c, 'SPACE', cx, cy - cap * 0.72, cw, cap, pad.burn, true); slam(c, dpr, 'CRASHBREAKER', cx + cw + 14 * k + tw / 2, cy + 6 * k, sz, 'gold', { align: 'center' }); c.restore();
    }
  };

  const hints = (c: Ctx, f: HudFrame) => {
    const { sim } = f, crashed = sim.sinceImpact >= 0, s = (crashed ? 27 : 31) * Math.max(u, 0.72), g = s * 0.16, age = now - hintAt, held = pad.keys;
    let a = clamp(age * 3) * (sim.phase === 'entry' ? 0.3 : 1);
    if (crashed) { a = clamp((now - crashAt - 0.25) * 4) * clamp((7 - (now - crashAt)) * 2) * clamp((1.6 - steered) * 2) * (sim.boomReady ? 0 : 1); } else a *= lerp(1, 0.55, clamp((age - 5) / 1.5));
    if (a <= 0.01) return;
    const x = crashed ? W - mr - 184 * u - 26 * u - s * 9.1 : ml, y = H - mb - s * 2 - g;
    c.save(); c.globalAlpha *= a; scrim(c, x + s * 3, y + s, s * 7, 0.38, 0.42);
    keycap(c, 'W', x + s + g, y, s, s, held.up); keycap(c, 'A', x, y + s + g, s, s, held.left); keycap(c, 'S', x + s + g, y + s + g, s, s, held.down); keycap(c, 'D', x + (s + g) * 2, y + s + g, s, s, held.right);
    const tx = x + (s + g) * 3 + s * 0.3, big = s * 0.6, sub = s * 0.42;
    if (crashed) { slam(c, dpr, 'AFTERTOUCH', tx, y + s * 1.5, s * 1.12, 'white'); text(c, 'Shove the burning wreck', tx + 3, y + s * 2.12, sub); }
    else {
      text(c, 'Steer', tx, y + s + g + big * 0.92, big); text(c, 'W dive   S climb', tx, y + s * 2 + g - 1, sub, { a: 0.72 });
      const bx = tx + s * 4.1; keycap(c, 'Space', bx, y + s + g, s * 2.7, s, pad.burn, pad.burn); text(c, 'Burn', bx + s * 3, y + s + g + big * 0.92, big); text(c, sim.phase === 'orbit' ? 'Faster. Save some for later' : 'Fuel is speed now, boom later', bx + s * 3, y + s * 2 + g - 1, sub, { a: 0.72 });
    }
    c.restore();
  };

  const touchControls = (c: Ctx, f: HudFrame) => {
    const { sim } = f, home = stickHome(W, H, f.inset), b = burnButton(W, H, f.inset), crashed = sim.sinceImpact >= 0, st = pad.stick, ready = sim.boomReady;
    const x = st.active ? st.ox : home.x, y = st.active ? st.oy : home.y, a = st.active ? 0.95 : 0.55;
    c.save(); c.globalAlpha *= a; c.fillStyle = 'rgba(6,11,24,.28)'; c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, STICK_R, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.75)'; for (let i = 0; i < 4; i++) { c.save(); c.translate(x, y); c.rotate((i * TAU) / 4); c.beginPath(); c.moveTo(0, -STICK_R + 8); c.lineTo(5, -STICK_R + 15); c.lineTo(-5, -STICK_R + 15); c.fill(); c.restore(); }
    c.beginPath(); c.arc(x + st.x * STICK_R, y + st.y * STICK_R, 24, 0, TAU); c.fillStyle = st.active ? '#fff' : 'rgba(255,255,255,.55)'; c.fill(); c.restore();
    if (!st.active) text(c, crashed ? 'SHOVE' : 'STEER', x, y + STICK_R + 17, 13, { w: 600, align: 'center', track: 0.12, a: 0.8 });
    if (crashed && sim.boomsUsed >= 3) return;
    const v = crashed ? (ready ? 1 : sim.boomMeter) : sim.rocket.fuel, pulse = ready ? 1 + 0.05 * Math.sin(now * 11) : 1, r = b.r * pulse * (pad.burn ? 0.94 : 1), lit = crashed ? ready : pad.burn && v > 0;
    c.save(); if (crashed && !ready) c.globalAlpha *= 0.72;
    if (lit) { const g = c.createRadialGradient(b.x, b.y, r * 0.7, b.x, b.y, r * 1.6); g.addColorStop(0, 'rgba(255,140,30,.6)'); g.addColorStop(1, 'rgba(255,90,10,0)'); c.fillStyle = g; c.fillRect(b.x - r * 1.6, b.y - r * 1.6, r * 3.2, r * 3.2); }
    const g = c.createLinearGradient(0, b.y - r, 0, b.y + r); if (lit) { g.addColorStop(0, '#ffd34d'); g.addColorStop(0.5, '#ff9a14'); g.addColorStop(1, '#ee3d0c'); } else { g.addColorStop(0, 'rgba(34,24,20,.62)'); g.addColorStop(1, 'rgba(12,10,16,.62)'); }
    c.fillStyle = g; c.beginPath(); c.arc(b.x, b.y, r - 7, 0, TAU); c.fill(); c.lineWidth = 5; c.strokeStyle = 'rgba(255,255,255,.24)'; c.beginPath(); c.arc(b.x, b.y, r - 2, 0, TAU); c.stroke();
    c.strokeStyle = v < 0.15 && !crashed ? '#ff5a36' : '#ffb12b'; c.beginPath(); c.arc(b.x, b.y, r - 2, -TAU / 4, -TAU / 4 + TAU * clamp(v)); c.stroke();
    slam(c, dpr, crashed ? 'BOOM' : 'BURN', b.x - 1, b.y + r * 0.2, r * 0.56, 'white', { align: 'center' }); c.restore();
  };

  const endCard = (c: Ctx, f: HudFrame, total: number, t: number) => {
    const a = smooth(t / 0.4), k = tall ? W / 390 * 0.74 : Math.max(u, 0.6), cx = W / 2, cy = H * (tall ? 0.45 : 0.44), rk = rankFor(total); c.save(); c.globalAlpha *= a;
    c.fillStyle = 'rgba(4,7,16,.72)'; c.fillRect(0, 0, W, H); scrim(c, cx, cy, W * 0.6, 0.5, 0.6);
    const maxW = W * 0.88, name = f.playerName.trim(), line = (s: string, y: number, size: number, st: 'gold' | 'white', d: number, o = {}) => { const q = easeOut((t - d) / 0.18); if (q <= 0) return; const z = Math.min(size, maxW / slamWidth(s, o)); c.save(); c.translate(cx, y); c.scale(lerp(1.5, 1, q), lerp(1.5, 1, q)); slam(c, dpr, s, 0, 0, z, st, { ...o, align: 'center', alpha: q }); c.restore(); };
    text(c, isDoom(total) ? (name ? `${name.toUpperCase()} ENDED THE WORLD IN` : 'PLANET DESTROYED IN') : name ? `${name.toUpperCase()} CAUSED` : 'DAMAGE CAUSED', cx, cy - Math.min(148 * k, maxW / slamWidth(tally(total))) * 0.93, 24 * k, { w: 600, align: 'center', track: 0.22, a: 0.85 });
    line(tally(total), cy, 148 * k, 'gold', 0.1); line(rk.title.toUpperCase(), cy + 64 * k, 52 * k, 'white', 0.28, { weight: 700 });
    const by = cy + (tall ? 190 : 158) * k, q = easeOut((t - 0.5) / 0.2) * (1 + 0.025 * Math.sin(now * 8)); if (q > 0) { const bw = slamWidth('BEAT THIS') * 72 * k + 56 * k, bh = 84 * k; c.save(); c.translate(cx, by); c.scale(q, q); c.transform(1, 0, -0.2, 1, 0, 0); const g = c.createLinearGradient(0, -bh / 2, 0, bh / 2); g.addColorStop(0, '#ffd34d'); g.addColorStop(1, '#ff7a0c'); c.fillStyle = g; c.fillRect(-bw / 2, -bh / 2, bw, bh); c.transform(1, 0, 0.2, 1, 0, 0); c.font = `italic 900 ${72 * k}px ${COND}`; c.textAlign = 'center'; c.fillStyle = '#150a04'; c.fillText('BEAT THIS', 0, 25 * k); c.restore(); }
    text(c, SITE, cx, by + 86 * k, 28 * k, { align: 'center', w: 500, track: 0.02 }); c.restore();
  };

  // ── Frame ─────────────────────────────────────────────────────────────────────────────────
  return {
    reset,
    draw(c, f) {
      const { sim, tour, inset } = f, dt = Math.min(f.realDt, 0.1); now += dt; W = f.w; H = f.h; dpr = c.getTransform().a || 1; tall = H > W * 1.05; small = Math.min(W, H) < 520;
      u = tall ? (W / 390) * 0.72 : clamp(Math.min(W / 1280, H / 720), 0.6, 2.4); const pad0 = tall ? 16 * (W / 390) : 30 * u;
      ml = Math.max(pad0, inset.l + 12); mr = Math.max(pad0, inset.r + 12); mt = Math.max(pad0 * 0.9, inset.t + 8); mb = Math.max(pad0, inset.b + 12);
      if (warmed !== dpr) { warmed = dpr; warmSlam(dpr, [25 * u, 40 * u, 98 * u, 150 * u]); }
      c.clearRect(0, 0, W, H); c.save(); c.textBaseline = 'alphabetic'; taken.length = 0;
      setCamera(f); if (hudPhase !== sim.phase) { if (!hudPhase && !f.events.some((e) => e.t === 'phase')) { hintAt = now; if (sim.phase === 'orbit') captions.say('orbit', now, 2); } hudPhase = sim.phase; }
      if (sim.sinceImpact >= 0 && crashAt < 0) crashAt = now; // joined mid-crash (replay scrub)
      onEvents(f); captions.tick(now);
      const crashed = crashAt >= 0; watching = !!f.replay || pad.watching; if (!f.clip && !watching) pad.crashed = crashed;
      if (sim.damage > lastTotal) { bump = Math.min(1, bump + clamp((sim.damage - lastTotal) / 3e7, 0.12, 1)); lastTotal = sim.damage; }
      if (sim.multiplier !== lastMult) { lastMult = sim.multiplier; multAt = now; }
      shownDamage += (sim.damage - shownDamage) * Math.min(1, dt * 7); if (sim.damage - shownDamage < Math.max(1, sim.damage * 4e-4)) shownDamage = sim.damage;
      bump *= Math.exp(-dt * 9); flash *= Math.exp(-dt * 7); chainPop *= Math.exp(-dt * 12);
      const burning = sim.rocket.burning && !crashed; hot += ((burning ? 1 : 0) - hot) * Math.min(1, dt * 8); burnT = burning ? burnT + dt : 0; if (burnT > 0.6 && burnT - dt <= 0.6) captions.say(sim.rocket.fuel < 0.02 ? 'dry' : 'burn', now, 1);
      if (sim.phase === 'orbit' && !captions.current && now - hintAt > 4.2 && now % 5 < dt) captions.say('orbitIdle', now, 1);
      if (crashed && (pad.keys.up || pad.keys.down || pad.keys.left || pad.keys.right || pad.stick.active)) steered += dt;
      tourA += ((tour ? 1 : 0) - tourA) * Math.min(1, dt * 6);

      if (tour) {
        for (const s of tour.shown) if (!owner.has('t' + s.item.key)) {
          const it: LedgerItem = s.item, fl: Flag = { name: it.label, note: it.note ?? '', count: 1, value: it.value, shown: 0, pos: [...it.pos], born: now, touched: now, life: 5.5, hero: true, tour: true, ty: NaN, alpha: 0, side: 1, lift: 0.9 + (owner.size % 3) * 0.25, pr: 0 };
          owner.set('t' + it.key, fl); flags.push(fl); for (const o of flags) if (!o.tour) o.touched = Math.min(o.touched, now - o.life);
        }
        if (slamAt < 0 && tour.t > 0.5 && (tour.counted >= sim.damage * 0.9999 || tour.t >= tour.duration - 1.2)) { slamAt = now; slamFrom = Math.min(tour.counted, sim.damage); flash = 1; }
        if (slamAt >= 0 && f.clip && endAt < 0 && now - slamAt > 1.7) endAt = now;
      } else if (f.clip && sim.phase === 'settled' && endAt < 0 && sim.phaseTime > 1) endAt = now;

      const ended = endAt >= 0 ? clamp((now - endAt) / 0.35) : 0;
      if (ended < 1) {
        c.save(); c.globalAlpha = 1 - ended;
        const rr = tall ? 47 * (W / 390) : small ? 50 : 92 * u, topRight = tall || (f.touch && !f.clip), rx = W - mr - rr, ry = topRight ? mt + rr + 4 : H - mb - rr, ra = 1 - tourA;
        const teleA = crashed ? clamp(1 - tourA) * 0.95 : 1, y = teleA > 0.02 ? telemetry(c, f, teleA) : mt;
        if (ra > 0.02) taken.push({ x: rx - rr - 8, y: ry - rr - 8, w: rr * 2 + 16, h: rr * 2 + 16 });
        if (tall && !crashed) caption(c, y, W - ml - mr - rr * 2 - 26); else caption(c, y, tall ? W - ml - mr - rr * 2 - 26 : Math.min(W * 0.4, 560 * u));
        if (sim.phase === 'approach' && !crashed) { predict(f); const a = clamp((sim.phaseTime - 0.7) * 2); reticle(c, f, a); zoneMarkers(c, f, a); } else if (sim.phase === 'orbit') orbitMarkers(c, f);
        if (ra > 0.02) radar.draw(c, sim, rx, ry, rr, target, impactOk ? { x: impact[0], z: impact[2] } : null, dt, ra * (crashed ? 0.85 : 1), small || tall);
        const edge = taken.length; counter(c, f); solid = taken.slice(edge); if (ra > 0.5) solid.push({ x: rx - rr, y: ry - rr, w: rr * 2, h: rr * 2 });
        const slowmo = crashed && !tour && sim.timeScale < 0.55; if (slowmo) taken.push({ x: W / 2 - 170 * Math.max(u, 0.62), y: 0, w: 340 * Math.max(u, 0.62), h: (tall ? H * 0.2 : mt + 30 * u) + 14 });
        if (crashed) { if (slamAt < 0 || now - slamAt < 0.4) { c.globalAlpha = (1 - ended) * (slamAt >= 0 ? 1 - (now - slamAt) / 0.4 : 1); drawFlags(c, f); c.globalAlpha = 1 - ended; } }
        if (slowmo) { const s = 30 * Math.max(u, 0.62), a = clamp((0.6 - sim.timeScale) * 6) * clamp((now - crashAt) * 5), tw = slamWidth('IMPACT TIME') * s, yy = tall ? H * 0.2 : mt + s * 0.8, ln = 90 * u; c.save(); c.globalAlpha *= a; slam(c, dpr, 'IMPACT TIME', W / 2, yy, s, 'white', { align: 'center' }); c.fillStyle = '#fff'; c.fillRect(W / 2 - tw / 2 - 14 - ln, yy - s * 0.36, ln, 1.5); c.fillRect(W / 2 + tw / 2 + 14, yy - s * 0.36, ln, 1.5); c.restore(); }
        drawCallout(c);
        if (!f.clip && !watching && !tour && sim.phase !== 'settled') { if (f.touch) touchControls(c, f); else hints(c, f); }
        if (!f.clip && tour?.active && slamAt < 0) { const s = 26 * Math.max(u, 0.7); c.save(); c.globalAlpha *= 0.8; if (f.touch) text(c, 'TAP TO SKIP', W - mr, mt + 14, 14, { w: 600, align: 'right', track: 0.1 }); else { keycap(c, 'Space', W - mr - s * 2.7, H - mb - s, s * 2.7, s, false); text(c, 'Skip', W - mr - s * 3, H - mb - s * 0.32, s * 0.6, { align: 'right' }); } c.restore(); }
        if (f.clip) { const s = tall ? 25 * (W / 390) : 34 * u; if (tall) { const y1 = H - mb * 0.9, tw = slamWidth('R.U.D.') * s; text(c, SITE, ml + tw + s * 0.5, y1, s * 0.6, { a: 0.95 }); slam(c, dpr, 'R.U.D.', ml, y1, s, 'white'); } else { slam(c, dpr, 'R.U.D.', W - mr, mt + s * 0.8, s, 'white', { align: 'right' }); text(c, SITE, W - mr, mt + s * 1.42, s * 0.46, { align: 'right', a: 0.92 }); } }
        c.restore();
      }
      if (endAt >= 0) endCard(c, f, tour?.final ?? sim.total, now - endAt);
      c.restore();
    },
  };
}
const EXPLOSION_LINES: Record<string, CaptionKey | undefined> = { tank: 'tank', gas: 'gas', fireworks: 'fireworks', transformer: 'transformer', propane: 'propane' };
