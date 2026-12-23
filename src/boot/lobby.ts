/**
 * The opening screen, standing on its own. It is a small first chunk: menu, leaderboard and settings work in the first second, while the
 * game behind them is still arriving. Everything the screens may ask for goes through here: from the settings while there is no game,
 * from the game once there is one. LAUNCH pressed early is remembered by the screens and carried out by ready().
 */
import type { GameHost, Leaderboard } from '../contracts.ts';
import { createScreens, type GameScreens, type ReplayHost } from '../ui/screens.ts';
import { createQuickBoard } from './board.ts';
import { outdated, readLink, type Link } from './link.ts';
import { settings } from './settings.ts';
import { sound } from './sound.ts';

export interface Lobby {
  readonly screens: GameScreens; readonly board: Leaderboard;
  /** The crash in the address bar, if any. */
  readonly link: Link | null;
  progress(p: number, label: string): void;
  /** The game takes over from the stand-in behind the buttons. */
  attach(game: GameHost & ReplayHost): void;
  /** A flight is possible from now on. */
  ready(): void;
  menu(challenge: { name: string; score: number; code: string } | null): void;
}

export function openLobby(ui: HTMLElement): Lobby {
  const board = createQuickBoard(); let game: (GameHost & ReplayHost) | null = null;
  const host: GameHost & ReplayHost = {
    board, start: (place) => game?.start(place), dropIn: (place) => game?.dropIn(place), retry: () => game?.retry(), menu: () => game?.menu(), skipTour: () => game?.skipTour(), watch: (e) => game?.watch(e), rewatch: (r) => game?.rewatch?.(r), endReplay: () => game?.endReplay?.(),
    makeClip: (o) => (game ? game.makeClip(o) : Promise.reject(new Error('no game yet'))),
    setTier: (t) => { if (game) game.setTier(t); else settings.tier = t; }, tier: () => { if (!game) throw new Error('no engine yet'); return game.tier(); },
    setMuted: (m) => { if (game) game.setMuted(m); else settings.muted = m; }, muted: () => settings.muted,
    name: () => settings.name, setName: (n) => { settings.name = n; },
    sign: (code, name) => game?.sign?.(code, name) ?? code,
  };
  const screens = createScreens(ui, host), link = readLink(location.hash);
  // The gesture that starts the sound may be the one that starts the countdown.
  const wake = () => sound.unlock(), gestures = ['pointerdown', 'keydown', 'touchend'] as const; for (const g of gestures) addEventListener(g, wake, { passive: true, capture: true });
  const lobby: Lobby = {
    screens, board, link,
    progress: (p, label) => screens.setLoading(p, label),
    attach(g) { game = g; },
    ready() { for (const g of gestures) removeEventListener(g, wake, { capture: true }); screens.setReady(); },
    menu(c) { ui.classList.toggle('bygone', !!c && outdated(c.code)); ui.classList.toggle('torn', !c && location.hash.startsWith('#r=')); screens.show('menu', { challenge: c ?? undefined }); }, // index.html says why there is nothing to watch
  };
  screens.setLoading(0, 'Fuelling'); lobby.menu(link); if (location.hash === '#board') screens.show('board');
  return lobby;
}
