import type { Input } from '../contracts.ts';
import type { InputFrame } from '../types.ts';

export interface PadState {
  touch: boolean;
  stick: { active: boolean; ox: number; oy: number; x: number; y: number };
  burn: boolean;
  /** Steering keys held right now, for the on-screen keycaps. */
  keys: { up: boolean; down: boolean; left: boolean; right: boolean };
  /** Written by the HUD: after impact W means "shove it forward", not "nose down". */
  crashed: boolean;
  /** Written by the screens: a replay is on, so the HUD drops hints and controls. */
  watching: boolean;
}
/** One player, one pair of thumbs: the HUD reads this directly so HudFrame does not need to carry it. */
export const pad: PadState = { touch: false, stick: { active: false, ox: 0, oy: 0, x: 0, y: 0 }, burn: false, keys: { up: false, down: false, left: false, right: false }, crashed: false, watching: false };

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
/** Gamepad buttons are replayed as key presses, so menus and flight share one code path. */
const PAD_KEYS: [button: number, code: string][] = [[0, 'Space'], [7, 'Space'], [1, 'Escape'], [9, 'Escape'], [3, 'KeyR'], [2, 'KeyC'], [8, 'KeyM'], [12, 'ArrowUp'], [13, 'ArrowDown'], [14, 'ArrowLeft'], [15, 'ArrowRight']];
type Action = 'retry' | 'skip' | 'menu' | 'camera' | 'mute' | 'confirm';

const isTyping = (e: Event) => e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
const q7 = (v: number) => { const a = Math.abs(v), d = 0.1; return a < d ? 0 : Math.sign(v) * Math.min(7, Math.max(1, Math.round(((a - d) / (1 - d)) ** 1.35 * 7))); };

export function createInput(root: HTMLElement): Input {
  const held = new Set<string>(), listeners: ((a: Action) => void)[] = [], { stick, keys } = pad;
  let enabled = true, boom = false, stickId = -1, burnId = -1, downAt = 0, gx = 0, gy = 0, padPrev = 0, polling = false;
  const emit = (a: Action) => { for (const l of listeners) l(a); };
  const sync = () => { keys.up = keys.down = keys.left = keys.right = false; for (const c of held) if (KEYS[c]) keys[KEYS[c]] = true; pad.burn = held.has('Space') || burnId >= 0; };
  const release = () => { held.clear(); stickId = burnId = -1; stick.active = false; stick.x = stick.y = 0; boom = false; sync(); };

  pad.touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  root.style.touchAction = 'none'; root.style.userSelect = 'none'; root.style.setProperty('-webkit-user-select', 'none'); root.style.setProperty('-webkit-touch-callout', 'none');

  addEventListener('keydown', (e) => {
    if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const steer = e.code in KEYS;
    if (steer || e.code === 'Space') e.preventDefault(); // no page scroll
    if (e.repeat) return;
    pad.touch = false;
    if (steer || e.code === 'Space') { if (enabled) { held.add(e.code); if (e.code === 'Space') boom = true; sync(); } if (e.code === 'Space') emit('skip'); return; }
    if (e.code === 'KeyR') emit('retry'); else if (e.code === 'Escape') emit('menu'); else if (e.code === 'KeyC') emit('camera'); else if (e.code === 'KeyM') emit('mute');
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { emit('confirm'); emit('skip'); }
  });
  addEventListener('keyup', (e) => { held.delete(e.code); sync(); });
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  const place = (e: PointerEvent) => {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const l = Math.hypot(dx, dy);
    if (l > STICK_R) { const over = (l - STICK_R) / l; stick.ox += dx * over; stick.oy += dy * over; dx -= dx * over; dy -= dy * over; } // the base follows a runaway thumb
    stick.x = dx / STICK_R; stick.y = dy / STICK_R;
  };
  root.addEventListener('pointerdown', (e) => {
    if (e.target instanceof Element && e.target.closest('button,a,input,label,[data-ui]')) return;
    if (e.pointerType === 'mouse') { emit('skip'); return; }
    pad.touch = true; downAt = e.timeStamp; e.preventDefault();
    if (!enabled) return;
    if (e.clientX < innerWidth / 2) { if (stickId < 0) { stickId = e.pointerId; stick.active = true; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0; } }
    else if (burnId < 0) { burnId = e.pointerId; boom = true; }
    sync();
  });
  addEventListener('pointermove', (e) => { if (e.pointerId === stickId) place(e); });
  const up = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.type === 'pointerup' && e.timeStamp - downAt < 260 && !(e.target instanceof Element && e.target.closest('button,a,input,label,[data-ui]'))) emit('skip');
    if (e.pointerId === stickId) { stickId = -1; stick.active = false; stick.x = stick.y = 0; }
    if (e.pointerId === burnId) burnId = -1;
    sync();
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const t of ['gesturestart', 'dblclick']) root.addEventListener(t, (e) => e.preventDefault());

  const poll = () => {
    const g = navigator.getGamepads?.().find((p) => p?.connected);
    if (!g) { polling = false; gx = gy = 0; padPrev = 0; return; }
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
      const b = boom; boom = false;
      if (!enabled) return { sx: 0, sy: 0, burn: false, boom: false };
      // The sim takes sy > 0 as nose up in flight and as "forward" for aftertouch. Keys and gamepad are a flight stick, so
      // forward (W) means dive until the crash and shove-away after it. A thumb drag points at the screen: up is up, then away.
      const fwd = pad.crashed ? 1 : -1; let sx = (keys.right ? 7 : 0) - (keys.left ? 7 : 0), sy = ((keys.up ? 7 : 0) - (keys.down ? 7 : 0)) * fwd;
      if (!sx && !sy) { if (stick.active) { sx = q7(stick.x); sy = q7(-stick.y); } else if (gx || gy) { sx = q7(gx); sy = q7(-gy * fwd); } }
      return { sx: sx || 0, sy: sy || 0, burn: pad.burn, boom: b };
    },
    get touch() { return pad.touch; },
    pad,
    onAction(cb) { listeners.push(cb); },
    setEnabled(on) { if (enabled !== on) release(); enabled = on; },
  };
}
