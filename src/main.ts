/** First chunk: put up the opening screen, then fetch the game behind it. index.html has painted the city already. */
import { secondChance } from './boot/net.ts';
import { openLobby } from './boot/lobby.ts';
import { settings } from './boot/settings.ts';
import { detectTier, lowerTier } from './render/quality.ts';

const flags = window as unknown as { __menu?: boolean }, get = (id: string) => document.getElementById(id)!;
const later = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** The page has done its part of the next picture; the rest is up to the graphics process. */
const frame = () => (document.hidden ? Promise.resolve() : new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok))));
/** The still picture is on the screen, not just ordered: the browser paints pages with the same graphics process that is about to build our shaders, and whoever comes first is served first. */
const painted = async (): Promise<void> => {
  if (document.hidden) return; const shown = new Promise<void>((ok) => { try { new PerformanceObserver((l, o) => { if (l.getEntriesByName('first-contentful-paint').length) { o.disconnect(); ok(); } }).observe({ type: 'paint', buffered: true }); } catch { requestAnimationFrame(() => setTimeout(ok)); } });
  const still = document.querySelector<HTMLImageElement>('#poster img')?.decode().catch(() => {}); await Promise.race([Promise.all([shown, still]).then(frame), later(1400)]);
};

async function main(): Promise<void> {
  secondChance();
  const lobby = openLobby(get('ui')); get('boot').remove(); flags.__menu = true; performance.mark('rud:menu'); const still = painted(); await frame();
  try {
    if (!('WebGL2RenderingContext' in window)) throw new NoGpu();
    const code = import('./game.ts').catch(() => reload()); code.catch(() => {});
    const { createGame } = await code; try { sessionStorage.removeItem('rud.again'); } catch { /* no storage */ }
    await still; performance.mark('rud:still'); let tier = settings.tier === 'auto' && !new URLSearchParams(location.search).get('q') ? detectTier() : 'medium'; // whoever has chosen need not be examined. First touch of the graphics card
    try { if (sessionStorage.getItem('rud.lost')) { tier = lowerTier(tier); sessionStorage.removeItem('rud.lost'); } } catch { /* no storage */ }
    await createGame(get('app'), get('view') as HTMLCanvasElement, get('hud') as HTMLCanvasElement, lobby, tier);
  } catch (e) {
    console.error(e); const why = String((e as Error)?.message ?? e), gpu = e instanceof NoGpu || /webgl/i.test(why), lost = /HTTP|fetch|load|arrive|network|wasm|webassembly/i.test(why) || e instanceof Event;
    lobby.screens.fatal(gpu ? 'This crash needs WebGL 2. Try a current Chrome, Edge, Firefox or Safari, and check that hardware acceleration is on.'
      : navigator.onLine === false ? 'The connection went down before the rocket did. Get back online and try again.' : lost ? 'Part of the rocket did not arrive. We asked twice.' : 'Rapid unscheduled disassembly of the web page itself. Trying again usually fixes it.');
  }
}
class NoGpu extends Error {}

/** The code itself did not arrive. A browser remembers a module that failed, and after an update the old file may be gone: start over, once. */
function reload(): Promise<never> {
  let again = false; try { again = !sessionStorage.getItem('rud.again'); sessionStorage.setItem('rud.again', '1'); } catch { /* no storage */ }
  if (!again) { try { sessionStorage.removeItem('rud.again'); } catch { /* no storage */ } return Promise.reject(new Error('the game did not arrive')); }
  return new Promise(() => { setTimeout(() => location.reload(), 900); });
}

void main();
