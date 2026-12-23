/** The first scene as a finished picture, painted by index.html before any script runs. It covers the 3D view until there is something as good underneath. Taken by the live camera itself (homePose() in render/director), so a window crops both the same way. */
const el = (): HTMLElement | null => document.getElementById('poster');
export const poster = {
  get up(): boolean { const e = el(); return !!e && !e.classList.contains('off'); },
  /** Opaque again: back on the opening screen while the scene behind it is still being built. */
  show(): void { const e = el(); if (e) { e.style.transitionDuration = '.3s'; e.classList.remove('off', 'go'); } },
  /** LAUNCH was pressed and the game is not here yet: the camera starts without it, slowly. */
  go(): void { el()?.classList.add('go'); },
  /** Dissolve into whatever is being drawn. */
  hide(seconds: number): void { const e = el(); if (e) { e.style.transitionDuration = `${seconds}s`; e.classList.add('off'); } },
};
