/** First chunk: put up the opening screen, then fetch the game behind it. index.html has painted the city already. */
import { secondChance, sure } from './boot/net.ts';
import { openLobby } from './boot/lobby.ts';
import { settings } from './boot/settings.ts';
import { sound } from './boot/sound.ts';
import { GIVEN_UP, backUp, falls, startOver } from './boot/driver.ts';
import * as quality from './render/quality.ts';
import type { QualityTier } from './types.ts';

const flags = window as unknown as { __menu?: boolean; __card?: string; /** index.html: fetch what is missing, then start over. False = that has been tried often enough. */ __again?(): boolean }, get = (id: string) => document.getElementById(id)!;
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
  quality.display.watch(); const lobby = openLobby(get('ui')); get('boot').className = ''; flags.__menu = true; performance.mark('rud:menu'); const still = painted(); await frame(); sound.wake();
  try {
    if (!('WebGL2RenderingContext' in window)) throw new Error('no WebGL 2');
    const code = import('./game.ts'); code.catch(() => {}); if (!/[?&]freeze\b/.test(location.search)) void Promise.race([code.then(() => true, () => true), later(700)]).then((here) => { if (!here) void sound.stirred.then(() => sound.open()); }); // a slow line: nobody waits for this page now. Otherwise game.ts finds the moment
    const wish = quality.tierAsked() ?? (settings.tier === 'auto' ? undefined : settings.tier); // the pictures of the Earth are put together by workers: they need not wait for the engine
    void sure('render/space3/head.ts', () => import('./render/space3/head.ts')).then((m) => m.headStartMaps()).catch(() => {});
    const { createGame } = await code;
    await still; performance.mark('rud:still'); let tier = wish ?? examine(); // whoever has chosen need not be examined. First touch of the graphics card
    for (let n = falls(); n > 0; n--) tier = quality.lowerTier(tier);
    await createGame(get('app'), get('view') as HTMLCanvasElement, get('hud') as HTMLCanvasElement, lobby, tier); if ((history.state as { rud?: unknown } | null)?.rud) history.replaceState({ ...(history.state as object), rud: undefined }, '');
  } catch (e) {
    console.error(e); const why = String((e as Error)?.message ?? e), gpu = /webgl/i.test(why), lost = /HTTP|fetch|load|import|module|arrive|network|wasm|webassembly/i.test(why) || e instanceof Event;
    if ('WebGL2RenderingContext' in window) { // the driver fell over at the first touch, or has not got up again since the last time: that is no reason to send anybody away
      const gl = (get('view') as HTMLCanvasElement).getContext('webgl2'), again = falls();
      if (!gl || gl.isContextLost()) {
        if (again) lobby.screens.fatal('The graphics driver is still on the floor. This goes on by itself as soon as it is up.');
        if ((await backUp(gl ? 10_000 : again ? 150_000 : 1500)) && startOver(0)) return; if (gl || again) return lobby.screens.fatal(GIVEN_UP);
      }
    }
    if (lost && !gpu && flags.__again?.()) return; // a browser remembers a module that failed, and after an update the old file may be gone: over again
    lobby.screens.fatal(gpu ? 'This crash needs WebGL 2. Try a current Chrome, Edge, Firefox or Safari, and check that hardware acceleration is on.'
      : navigator.onLine === false ? 'The connection went down before the rocket did. Get back online and try again.' : lost ? 'Part of the rocket did not arrive. We kept asking.' : 'Rapid unscheduled disassembly of the web page itself. Trying again usually fixes it.');
  }
}

/** index.html asked for the card's name before anything was painted (vite.config.ts). A second context, just to ask again, would stand in line behind the whole page. */
function examine(): QualityTier {
  const known = flags.__card && !((navigator as { deviceMemory?: number }).deviceMemory! <= 3) && (quality as { tierFromName?: (card: string, mobile: boolean) => QualityTier | null }).tierFromName?.(flags.__card, quality.isMobile());
  return known || quality.detectTier();
}

void main();
