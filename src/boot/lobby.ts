/**
 * The opening screen, standing on its own. index.html has painted it already; this small first chunk makes the board and the settings work while
 * the game behind them is still arriving. Everything the screens may ask for goes through here: from the settings while there is no game,
 * from the game once there is one. LAUNCH pressed early is remembered by the screens and carried out by ready().
 */
import type { GameHost, Leaderboard, RunSummary } from '../contracts.ts';
import { createScreens, type GameScreens, type ReplayHost } from '../ui/screens.ts';
import { drawer } from './bill.ts';
import { createBoard } from './board.ts';
import { readLink, type Link } from './link.ts';
import { settings } from './settings.ts';
import { sound } from './sound.ts';

export interface Lobby {
  readonly screens: GameScreens; readonly board: Leaderboard;
  /** The crash in the address bar, if any. */
  readonly link: Link | null;
  /** The invoice this page was thrown away with, up again already. */
  readonly bill: RunSummary | null;
  progress(p: number, label: string): void;
  /** The game takes over from the stand-in behind the buttons. */
  attach(game: GameHost & ReplayHost): void;
  /** A flight is possible from now on. */
  ready(): void;
  menu(challenge: { name: string; score: number; code: string } | null): void;
}

export function openLobby(ui: HTMLElement): Lobby {
  const board = createBoard({ open: () => screens.current === 'board' || screens.current === 'menu' }); let game: (GameHost & ReplayHost) | null = null;
  const host: GameHost & ReplayHost = {
    board, start: (place) => game?.start(place), dropIn: (place) => game?.dropIn(place), retry: () => game?.retry(), menu: () => game?.menu(), skipTour: () => game?.skipTour(), watch: (e) => game?.watch(e), rewatch: (r) => game?.rewatch?.(r), endReplay: () => game?.endReplay?.(),
    makeClip: (o) => (game ? game.makeClip(o) : Promise.reject(new Error('no game yet'))),
    setTier: (t) => { if (game) game.setTier(t); else settings.tier = t; }, tier: () => { if (!game) throw new Error('no engine yet'); return game.tier(); },
    setMuted: (m) => { if (game) game.setMuted(m); else settings.muted = m; }, muted: () => settings.muted,
    name: () => settings.name, setName: (n) => { settings.name = n; },
    sign: (code, name) => game?.sign?.(code, name) ?? code,
  };
  const bill = location.hash || (window as { __go?: number }).__go ? null : drawer.find(), screens = createScreens(ui, host), link = readLink(location.hash);
  if (!/[?&]freeze\b/.test(location.search)) requestAnimationFrame(() => setTimeout(sound.open)); // the still is ordered, the code on its way: nobody waits for this page now
  // The gesture that starts the sound may be the one that starts the countdown.
  const wake = () => sound.unlock(), gestures = ['pointerdown', 'keydown', 'touchend'] as const; for (const g of gestures) addEventListener(g, wake, { passive: true, capture: true });
  const lobby: Lobby = {
    screens, board, link, bill,
    progress: () => {}, // nobody is shown how far it is: the opening screen works, and that is all it says
    attach(g) { game = g; },
    ready() { for (const g of gestures) removeEventListener(g, wake, { capture: true }); screens.setReady(); },
    menu(c) { screens.show('menu', { challenge: c ?? undefined }); },
  };
  screens.setLoading(0, ''); if (bill) screens.show('invoice', { summary: bill }); else lobby.menu(link); if (location.hash === '#board') screens.show('board');
  return lobby;
}
