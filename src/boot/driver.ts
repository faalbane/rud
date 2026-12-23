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
/**
 * Can this driver be asked whether a program is finished? Firefox cannot: one process does all its graphics, in the order in which it was told to, and a question waits until it gets there, for seconds behind a large program.
 * A fence behind every program answers the same question, so the extension for it is made up here, and nobody else has to know. False: whoever hands over programs should hand over one at a time.
 */
export function askable(gl: WebGL2RenderingContext): boolean {
  const name = 'KHR_parallel_shader_compile', DONE = 0x91b1; if (gl.getExtension(name)) return true;
  const open = new WeakMap<WebGLProgram, WebGLSync>(), { linkProgram: link, getProgramParameter: ask, getExtension: ext } = gl;
  gl.linkProgram = (p) => { link.call(gl, p); const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (f) open.set(p, f); };
  gl.getProgramParameter = (p: WebGLProgram, what: number): unknown => {
    if (what !== DONE) return ask.call(gl, p, what); const f = open.get(p); if (!f) return true;
    if (gl.clientWaitSync(f, 0, 0) === gl.TIMEOUT_EXPIRED && !gl.isContextLost()) return false; gl.deleteSync(f); open.delete(p); return true;
  };
  gl.getExtension = ((n: string) => (n === name ? { COMPLETION_STATUS_KHR: DONE } : (ext as (n: string) => unknown).call(gl, n))) as typeof gl.getExtension; return false;
}
