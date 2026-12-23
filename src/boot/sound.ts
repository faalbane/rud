/** The one AudioContext. Browsers only allow sound after a gesture, and that gesture may well be LAUNCH, pressed long before the game is here. */
export const sound = {
  ctx: null as AudioContext | null,
  /** The first one waits until the browser has woken the sound card: a tenth of a second here, half of one on the Mac of the tests. So it is opened while the still stands, not between the key and the rocket. It sleeps until somebody touches something. */
  open(): AudioContext | null { if (!sound.ctx) try { sound.ctx = new AudioContext({ latencyHint: 'interactive' }); performance.mark('rud:sound'); } catch { return null; } return sound.ctx; },
  /** Call from a gesture. iOS also needs it again after every interruption. */
  unlock(): AudioContext | null {
    if (!sound.ctx && navigator.userActivation && !navigator.userActivation.hasBeenActive) return null; const ctx = sound.open();
    if (ctx && ctx.state !== 'running' && !document.hidden) void ctx.resume().catch(() => {}); return ctx;
  },
};
