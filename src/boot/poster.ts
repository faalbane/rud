/** The first scene as a finished picture, painted by index.html before any script runs. It covers the 3D view until there is something as good underneath. Taken by the live camera itself (homePose() in render/director), so a window crops both the same way. */
const el = (): HTMLElement | null => document.getElementById('poster');
export const poster = {
  get up(): boolean { const e = el(); return !!e && !e.classList.contains('off'); },
  /** Opaque again: back on the opening screen while the scene behind it is still being built. */
  show(): void { const e = el(); if (e) { e.style.transitionDuration = '.3s'; e.style.transitionDelay = '0s'; e.classList.remove('off', 'go'); } },
  /** LAUNCH was pressed and the game is not here yet: the camera starts without it, slowly. */
  go(): void { el()?.classList.add('go'); },
  /** Dissolve into whatever is being drawn. The slow way (the opening screen comes alive) it stays a moment longer: the sharp map under that scene is put on the card and faded in during its first frames (space3/maps.ts), and until then this is the better picture. Any longer and the drift of the live camera would show as a double image. */
  hide(seconds: number): void { const e = el(), wait = seconds > 0.5 ? 0.5 : 0; if (e) { e.style.transitionDuration = `${seconds}s`; e.style.transitionDelay = `${wait}s,${wait + seconds}s`; e.classList.add('off'); } },
};
