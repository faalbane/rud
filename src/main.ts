/** First chunk: put up the opening screen, then fetch the game behind it. index.html has painted the city already. */
import { atlasUrls, preload, secondChance } from './boot/net.ts';
import { openLobby } from './boot/lobby.ts';
import { settings } from './boot/settings.ts';
import { detectTier, lowerTier } from './render/quality.ts';
import type { QualityTier } from './types.ts';

const flags = window as unknown as { __menu?: boolean }, get = (id: string) => document.getElementById(id)!;
const painted = () => Promise.race([new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok))), new Promise<void>((ok) => setTimeout(ok, 250))]);

async function main(): Promise<void> {
  secondChance();
  const lobby = openLobby(get('ui')); get('boot').remove(); await painted(); flags.__menu = true; performance.mark('rud:menu');
  try {
    if (!('WebGL2RenderingContext' in window)) throw new NoGpu();
    const code = import('./game.ts').catch(() => reload()); code.catch(() => {});
    const forced = new URLSearchParams(location.search).get('q') as QualityTier | null; let tier = detectTier();
    try { if (sessionStorage.getItem('rud.lost')) { tier = lowerTier(tier); sessionStorage.removeItem('rud.lost'); } } catch { /* no storage */ }
    // The big pictures of fire and smoke come in two sizes, so index.html cannot ask for them.
    for (const u of atlasUrls(forced ?? (settings.tier === 'auto' ? tier : settings.tier))) preload(u, 'fetch');
    const { createGame } = await code; try { sessionStorage.removeItem('rud.again'); } catch { /* no storage */ }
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
