/** The one AudioContext, and everything a browser can do to it. */
import { isMobile, isWebKit } from '../render/quality.ts';
import { settings } from './settings.ts';

let nothing: HTMLAudioElement | null = null, call: HTMLAudioElement | null = null, woken = false, at = 0, since = 0, nudged = 0;
/** Half a second of silence. */
const silence = (): string => { const n = 4000, le = (v: number, k: number) => String.fromCharCode(...Array.from({ length: k }, (_, i) => (v >> (8 * i)) & 255)); return 'data:audio/wav;base64,' + btoa(`RIFF${le(36 + n, 4)}WAVEfmt ${le(16, 4)}${le(1, 2)}${le(1, 2)}${le(8000, 4)}${le(8000, 4)}${le(1, 2)}${le(8, 2)}data${le(n, 4)}${'\x80'.repeat(n)}`); };
/**
 * An iPhone with its ring switch on silent plays nothing that a page synthesises, unless the page says that it is the programme and not the doorbell. Since iOS 16.4 it can say so. Before that an
 * <audio> element had to be playing, so one plays nothing, over and over. With the sound off, whoever listens to his own music goes on listening.
 */
function aloud(on: boolean): void {
  const s = (navigator as { audioSession?: { type: string } }).audioSession; if (s) { const t = on ? 'playback' : 'ambient'; try { if (s.type !== t) s.type = t; } catch { /* then as it was */ } return; }
  if (!nothing) { if (!on || !(/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))) return; nothing = new Audio(silence()); nothing.loop = true; nothing.disableRemotePlayback = true; }
  if (!on) nothing.pause(); else if (nothing.paused) void nothing.play().catch(() => {});
}

export const sound = {
  ctx: null as AudioContext | null,
  /**
   * What takes so long about opening a sound card is that the browser first starts its own process for sound and asks it what is plugged in, and the page stands still until it knows: 26 ms on Windows, a tenth of a second
   * here, up to a whole one on the Mac of the tests, 0.4 s in Safari. An <audio> element that has silence to load sets the same going behind the page, and then open() takes 1 to 5 ms (tools/lab/audio.mjs). Nothing is played.
   * Not on a phone: there it would only load after a touch, and the sound of an iPhone is a science of its own (aloud(), above).
   */
  wake(): void {
    if (sound.ctx || call || (isWebKit() && isMobile())) return; const a = (call = new Audio()); a.preload = 'auto'; a.src = silence();
    sound.stirred = new Promise((ok) => { a.onloadeddata = a.onerror = () => ok(); setTimeout(ok, 4000); }); a.load();
  },
  /** That is through; whoever can wait with open() waits for it. */
  stirred: Promise.resolve() as Promise<void>,
  /** Opened while the still stands, not between the key and the rocket. It sleeps until somebody touches something.
   *  A fiftieth of a second ahead: with 'interactive' (a two hundredth) the sound of a busy Mac had eight holes a minute, with this none, and nobody sees that the bang is 40 ms later. */
  open(): AudioContext | null { if (!sound.ctx) try { sound.ctx = new AudioContext({ latencyHint: 0.02 }); performance.mark('rud:sound'); } catch { return null; } call = null; return sound.ctx; },
  /** Call from a gesture: browsers only allow sound after one, and it may well be LAUNCH, pressed long before the game is here. iOS also needs it again after every interruption. */
  unlock(): AudioContext | null { if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null; const ctx = sound.open(); woken ||= !!ctx; sound.run(); return ctx; },
  /** Whenever something changes: it runs while somebody can hear it, not behind another tab and not with the sound off. */
  run(): void {
    const c = sound.ctx, on = !settings.muted && !document.hidden; if (!c || !woken) return; aloud(on); since = performance.now();
    if (on ? c.state !== 'running' : c.state === 'running') void (on ? c.resume() : c.suspend()).catch(() => {});
  },
  /**
   * Once a frame. After a call, a siren or a headset that walked away a context may say that it runs while its clock stands still, or stay interrupted for good. Then it gets a nudge, and if
   * two of them do not help, a successor. True = there is a new one to play to.
   */
  beat(): boolean {
    const c = sound.ctx, now = performance.now(); if (!c || !woken || settings.muted || document.hidden) return false; if (c.currentTime !== at) { at = c.currentTime; since = now; return false; }
    if (now - since < 1500) return false; since = now; if (c.state !== 'running' && c.state !== 'closed') { sound.run(); return false; }
    if (nudged < 2 && c.state === 'running') { nudged++; void c.suspend().then(() => c.resume()).catch(() => {}); return false; }
    if (nudged > 4) return false; nudged++; void c.close().catch(() => {}); sound.ctx = null; sound.open(); sound.run(); return true;
  },
};
