/**
 * Graphics drivers fall over: too much to do at once, an update in the background, a laptop that changes cards. The browser then takes the picture away, sometimes before there is one. Only a fresh page helps,
 * with less to draw than before. But not for ever: a driver that has given up three times in a few minutes will do it a fourth time, and the visitor should be told.
 */
const LATELY = 180_000, ENOUGH = 3;
export const GIVEN_UP = 'The graphics driver keeps walking out. Closing other tabs may calm it down.';
/** Kept with the page's place in the history: that survives a reload, and works where storage is blocked. */
let [n, at] = (history.state as { fell?: [n: number, at: number] } | null)?.fell ?? [0, 0];
/** How often that has happened to this visitor in the last minutes. */
export const falls = (): number => (Date.now() - at < LATELY ? n : 0);
/** Over again, in so many ms. False: that has been tried often enough. */
export function startOver(ms: number): boolean {
  n = falls() + 1; at = Date.now(); try { history.replaceState({ ...(history.state as object | null), fell: [n, at] }, ''); } catch { return false; }
  if (n > ENOUGH) return false; setTimeout(() => location.reload(), ms); return true;
}
/** After a fall the browser may not give out pictures for a while: Chrome blocks a page for two minutes that took the driver down with it. Asks until there is one again; false = not within so many ms. */
export async function backUp(ms: number): Promise<boolean> {
  for (const end = performance.now() + ms; ; ) {
    const gl = document.createElement('canvas').getContext('webgl2'); if (gl && !gl.isContextLost()) { gl.getExtension('WEBGL_lose_context')?.loseContext(); return true; }
    if (performance.now() > end) return false; await new Promise((ok) => setTimeout(ok, 500));
  }
}
