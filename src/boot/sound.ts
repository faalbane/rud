/** The one AudioContext. Browsers only allow sound after a gesture, and that gesture may well be LAUNCH, pressed long before the game is here. */
export const sound = {
  ctx: null as AudioContext | null,
  /** Call from a gesture. iOS also needs it again after every interruption. */
  unlock(): AudioContext | null {
    if (!sound.ctx) { if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null; try { sound.ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return null; } }
    if (sound.ctx.state !== 'running' && !document.hidden) void sound.ctx.resume().catch(() => {}); return sound.ctx;
  },
};
