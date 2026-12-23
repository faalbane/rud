/** The first scene as a finished picture, painted by index.html before any script runs. It covers the 3D view until there is something as good underneath. */
const el = (): HTMLElement | null => document.getElementById('poster');
/** The camera the still was taken with (src/boot/bake.mjs): vertical field of view in degrees and shape of each sheet. The live camera of the opening scene uses the same angle on the same shape. */
export const SHEETS = { wide: { w: 1600, h: 1000, fov: 50 }, tall: { w: 1000, h: 1600, fov: 62 } } as const;
/**
 * Vertical field of view (degrees) that shows on a w x h screen exactly what the still shows there. The still fills the screen and is cropped
 * (object-fit: cover), so a wider screen loses the top and the bottom of it, and the live camera has to see less high.
 */
export function coverFov(w: number, h: number): number {
  const s = w >= h ? SHEETS.wide : SHEETS.tall, k = Math.min(1, s.w / s.h / (w / h)); return (2 * Math.atan(Math.tan((s.fov * Math.PI) / 360) * k) * 180) / Math.PI;
}
export const poster = {
  get up(): boolean { const e = el(); return !!e && !e.classList.contains('off'); },
  /** Opaque again: back on the opening screen while the scene behind it is still being built. */
  show(): void { const e = el(); if (e) { e.style.transitionDuration = '.3s'; e.classList.remove('off', 'go'); } },
  /** LAUNCH was pressed and the game is not here yet: the camera starts without it, slowly. */
  go(): void { el()?.classList.add('go'); },
  /** Dissolve into whatever is being drawn. */
  hide(seconds: number): void { const e = el(); if (e) { e.style.transitionDuration = `${seconds}s`; e.classList.add('off'); } },
};
