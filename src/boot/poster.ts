/** The finished picture of the city that index.html paints before any script runs. It covers the 3D view until there is something as good underneath. */
const el = (): HTMLElement | null => document.getElementById('poster');
export const poster = {
  get up(): boolean { const e = el(); return !!e && !e.classList.contains('off'); },
  /** Opaque again: back in the menu while the city is still being built. */
  show(): void { const e = el(); if (e) { e.style.transitionDuration = '.3s'; e.classList.remove('off'); } },
  /** Dissolve into whatever is being drawn. */
  hide(seconds: number): void { const e = el(); if (e) { e.style.transitionDuration = `${seconds}s`; e.classList.add('off'); } },
};
