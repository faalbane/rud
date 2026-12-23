import type { Input } from '../contracts.ts';
import type { InputFrame } from '../types.ts';
import { prefs } from './prefs.ts';

export interface PadState {
  touch: boolean;
  stick: { active: boolean; ox: number; oy: number; x: number; y: number };
  burn: boolean;
  /** Steering keys held right now, for the on-screen keycaps. */
  keys: { up: boolean; down: boolean; left: boolean; right: boolean };
  /** Written by the HUD: after impact the stick shoves the wreck, up = forward, away from the camera. */
  crashed: boolean;
  /** Written by the HUD: closing in on a docking port, where up = closer. */
  docking: boolean;
  /** Written by the screens: a replay is on, so the HUD drops hints and controls. */
  watching: boolean;
  /** Written by the screens: DOM on top of a replay (the tag in the lower left corner first), CSS px. */
  cover: { x: number; y: number; w: number; h: number }[];
  /** Written by the screens: the way out during a flight by touch. */
  quit: { x: number; y: number; w: number; h: number } | null;
  /** Written by the HUD while it shows RETRY by touch: a tap in there is one. */
  retry: { x: number; y: number; w: number; h: number } | null;
}
/** One player, one pair of thumbs: the HUD reads this directly so HudFrame does not need to carry it. */
export const pad: PadState = { touch: false, stick: { active: false, ox: 0, oy: 0, x: 0, y: 0 }, burn: false, keys: { up: false, down: false, left: false, right: false }, crashed: false, docking: false, watching: false, cover: [], quit: null, retry: null };

export interface Box { t: number; r: number; b: number; l: number; }
/** Where the big round button sits (CSS px). Shared by the HUD (draws it) and the hit test (whole right half counts). */
export function burnButton(w: number, h: number, i: Box): { x: number; y: number; r: number } {
  const r = Math.min(62, Math.max(46, Math.min(w, h) * 0.145));
  return { x: w - i.r - r - (w > h ? 30 : 22), y: h - i.b - r - (w > h ? 24 : 34), r };
}
export function stickHome(w: number, h: number, i: Box): { x: number; y: number; r: number } {
  const r = STICK_R; return { x: i.l + r + (w > h ? 40 : 28), y: h - i.b - r - (w > h ? 28 : 38), r };
}
export const STICK_R = 54;

const KEYS: Record<string, keyof PadState['keys']> = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
/** Which key somebody means, as a KeyboardEvent.code. Steering goes by where a key lies: W A S D are a hand's shape, whatever they print in Paris. Commands go by what is printed on the key, because that is what the screen says; a layout without that letter falls back on the place. Remote desktops and keyboards on a screen send no place at all, or a wrong one: a space is a space. */
export function keyOf(e: KeyboardEvent, steering = false): string {
  const { code, key } = e; if (key === ' ') return 'Space'; if (steering && code in KEYS) return code;
  if (/^[rcmvl]$/i.test(key)) return `Key${key.toUpperCase()}`; return code && code !== 'Unidentified' ? code : /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
}
/** Gamepad buttons are replayed as key presses, so menus and flight share one code path. */
const PAD_KEYS: [button: number, code: string][] = [[0, 'Space'], [7, 'Space'], [1, 'Escape'], [9, 'Escape'], [3, 'KeyR'], [2, 'KeyC'], [8, 'KeyM'], [12, 'ArrowUp'], [13, 'ArrowDown'], [14, 'ArrowLeft'], [15, 'ArrowRight']];
type Action = 'retry' | 'skip' | 'menu' | 'camera' | 'mute' | 'confirm';

/** A finger on one of these is not at the controls. */
const onButton = (e: Event) => e.target instanceof Element && !!e.target.closest('button,a,input,label,[data-ui]');
const isTyping = (e: Event) => e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);

type Way = 'up' | 'down' | 'left' | 'right';
/** A held key asks for this much of 7 in its first, second, third and every later input frame (50 ms each). Let go and it is 0; what is left of the turn the ship rolls out by itself. */
const RAMP = [2, 4, 6, 7];
/** Two keys at once: 6 of 7 on both axes is the same turn rate as 7 on one (see RATE), so diagonals are neither faster nor slower. */
const BOTH = 6;
/** Share of the full turn rate the ship delivers at stick 0..7: curve() in src/sim/globe.ts, repeated here because the menu must not load the simulation. dev/ui.html?s=input checks that they agree. */
export const RATE = Array.from({ length: 8 }, (_, v) => { const u = v / 7; return u * (0.55 + 0.45 * u * u); });
const levelFor = (share: number): number => { let best = 0; for (let v = 1; v < 8; v++) if (Math.abs(RATE[v] - share) < Math.abs(RATE[best] - share)) best = v; return best; };
/** Dead zone and end stop as a share of the travel. Both round, not square: every direction feels the same. */
const THUMB = [0.1, 0.94], GAMEPAD = [0.15, 0.95], CURVE = 1.5;
/** Analog stick to -7..7 on both axes, y up. In flight a gentle curve for fine corrections; for docking and shoving a straight line. */
function analog(x: number, y: number, [dead, full]: number[], flight: boolean): [number, number] {
  const l = Math.hypot(x, y); if (l <= dead) return [0, 0]; const t = Math.min(1, (l - dead) / (full - dead)), one = (v: number) => { const q = Math.abs(v) / l; return Math.sign(v) * (flight ? levelFor(t ** CURVE * q) : Math.round(t * q * 7)); };
  return [one(x), one(y)];
}

export function createInput(root: HTMLElement): Input {
  const held = new Set<string>(), listeners: ((a: Action) => void)[] = [], { stick, keys } = pad;
  /** When each way was last pressed (the latest wins if you hold both), and which were pressed since the last read: a tap shorter than an input frame still counts as one. */
  const since: Record<Way, number> = { up: 0, down: 0, left: 0, right: 0 }, tapped = new Set<Way>(); let press = 0;
  const axis = (minus: Way, plus: Way) => { let dir = 0, n = 0; return {
    /** Direction asked for right now, and how many input frames it has been held (0 = this is the first). */
    read(): { dir: number; n: number } { const m = keys[minus] || tapped.has(minus), p = keys[plus] || tapped.has(plus), d = m && p ? (since[plus] > since[minus] ? 1 : -1) : p ? 1 : m ? -1 : 0; n = d && d === dir ? n + 1 : 0; dir = d; return { dir, n }; },
    reset(): void { dir = n = 0; },
  }; }, across = axis('left', 'right'), updown = axis('down', 'up');
  /** The fingers on stick and button. Null = none: iPhones count from a random number, below zero in half of all sessions, so no number can mean that. */
  let stickId: number | null = null, burnId: number | null = null;
  let enabled = true, enabledAt = 0, boom = false, downAt = 0, gx = 0, gy = 0, padPrev = 0, polling = false;
  const emit = (a: Action) => { for (const l of listeners) l(a); };
  const sync = () => { keys.up = keys.down = keys.left = keys.right = false; for (const c of held) if (KEYS[c]) keys[KEYS[c]] = true; pad.burn = held.has('Space') || burnId !== null; };
  const release = () => { held.clear(); stickId = burnId = null; stick.active = false; stick.x = stick.y = 0; boom = false; tapped.clear(); across.reset(); updown.reset(); sync(); };

  pad.touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  root.style.touchAction = 'none'; root.style.userSelect = 'none'; root.style.setProperty('-webkit-user-select', 'none'); root.style.setProperty('-webkit-touch-callout', 'none');

  addEventListener('keydown', (e) => {
    if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = keyOf(e, true), steer = k in KEYS;
    if (steer || k === 'Space') e.preventDefault(); // no page scroll
    if (e.repeat) return;
    pad.touch = false; if (e.timeStamp < enabledAt) return; // the key that pressed LAUNCH is not yet a hand on the controls
    if (steer || k === 'Space') { if (enabled) { held.add(k); if (k === 'Space') boom = true; else { const way = KEYS[k]; since[way] = ++press; tapped.add(way); } sync(); } if (k === 'Space') emit('skip'); return; }
    if (k === 'KeyR') emit('retry'); else if (k === 'Escape') emit('menu'); else if (k === 'KeyC') emit('camera'); else if (k === 'KeyM') emit('mute');
    else if (k === 'Enter' || k === 'NumpadEnter') { emit('confirm'); emit('skip'); }
  });
  addEventListener('keyup', (e) => { held.delete(keyOf(e, true)); sync(); });
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  const place = (e: PointerEvent) => {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const l = Math.hypot(dx, dy);
    if (l > STICK_R) { const over = (l - STICK_R) / l; stick.ox += dx * over; stick.oy += dy * over; dx -= dx * over; dy -= dy * over; } // the base follows a runaway thumb
    stick.x = dx / STICK_R; stick.y = dy / STICK_R;
  };
  root.addEventListener('pointerdown', (e) => {
    if (onButton(e)) return;
    const box = pad.retry; if (box && e.clientX >= box.x && e.clientX <= box.x + box.w && e.clientY >= box.y && e.clientY <= box.y + box.h) { e.preventDefault(); emit('retry'); return; }
    if (e.pointerType === 'mouse') { emit('skip'); return; }
    pad.touch = true; downAt = e.timeStamp; e.preventDefault();
    if (!enabled) return;
    if (e.clientX < innerWidth / 2) { if (stickId === null) { stickId = e.pointerId; stick.active = true; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0; } }
    else if (burnId === null) { burnId = e.pointerId; boom = true; }
    sync();
  });
  addEventListener('pointermove', (e) => { if (e.pointerId === stickId) place(e); });
  const up = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.type === 'pointerup' && e.timeStamp - downAt < 260 && !onButton(e)) emit('skip');
    if (e.pointerId === stickId) { stickId = null; stick.active = false; stick.x = stick.y = 0; }
    if (e.pointerId === burnId) burnId = null;
    sync();
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const t of ['gesturestart', 'dblclick']) root.addEventListener(t, (e) => e.preventDefault());
  // While somebody flies a phone does nothing of its own: no magnifying glass over a resting thumb, no zoom after two quick taps, no page turned back by a thumb that comes in over the left edge
  root.addEventListener('touchstart', (e) => { if (enabled && e.cancelable && !onButton(e)) e.preventDefault(); }, { passive: false });

  const poll = () => {
    const g = navigator.getGamepads?.().find((p) => p?.connected);
    if (!g) { // unplugged, or flat: let go of whatever it was holding, or the engine burns for ever
      polling = false; gx = gy = 0; PAD_KEYS.forEach(([, code], i) => { if (padPrev & (1 << i)) dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); }); padPrev = 0; return;
    }
    let now = 0;
    PAD_KEYS.forEach(([b, code], i) => {
      const on = !!g.buttons[b] && (g.buttons[b].pressed || g.buttons[b].value > 0.4); if (on) now |= 1 << i;
      if (on !== !!(padPrev & (1 << i))) dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true }));
    });
    padPrev = now; gx = g.axes[0] ?? 0; gy = g.axes[1] ?? 0;
    requestAnimationFrame(poll);
  };
  addEventListener('gamepadconnected', () => { if (!polling) { polling = true; poll(); } });

  return {
    read(): InputFrame {
      const b = boom; boom = false; const x = across.read(), y = updown.read(); tapped.clear();
      if (!enabled) return { sx: 0, sy: 0, burn: false, boom: false };
      // One rule for every device and every phase: up is up on the screen. In flight that is nose up, after the crash away from the camera,
      // in docking closer. Whoever has flown planes may turn it round, in flight only.
      const flight = !pad.crashed && !pad.docking; let sx = 0, sy = 0;
      if (x.dir || y.dir) { const top = x.dir && y.dir ? BOTH : 7, v = (a: { dir: number; n: number }) => a.dir * (flight ? Math.min(top, RAMP[Math.min(a.n, RAMP.length - 1)]) : 7); sx = v(x); sy = v(y); }
      else if (stick.active) [sx, sy] = analog(stick.x, -stick.y, THUMB, flight); else if (gx || gy) [sx, sy] = analog(gx, -gy, GAMEPAD, flight);
      if (flight && prefs.invert) sy = -sy;
      return { sx: sx || 0, sy: sy || 0, burn: pad.burn, boom: b };
    },
    get busy() { return enabled && (stick.active || pad.burn || held.size > 0 || boom || tapped.size > 0 || Math.hypot(gx, gy) > GAMEPAD[0]); },
    get touch() { return pad.touch; },
    pad,
    onAction(cb) { listeners.push(cb); },
    setEnabled(on) { if (enabled !== on) { release(); enabledAt = performance.now(); } enabled = on; },
  };
}
