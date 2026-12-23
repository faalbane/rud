/**
 * Back (the key, the gesture along the edge of a phone, the button of the browser) goes up a level: from the board or a film to where it was opened, from a flight to the opening screen.
 * Without this it leaves the page, and a thumb that slides in from the edge of an Android phone takes the whole crash with it.
 */
/** Seconds within which the second Back in a flight is meant. */
const TWICE = 3;
/** iPhones push the whole page aside while the finger moves, but only if there is something to go back to: in flight there is nothing. */
export const slides = (): boolean => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const deep = (): number => (history.state as { level?: number } | null)?.level ?? 0, touched = (): boolean => navigator.userActivation?.hasBeenActive ?? true;

export interface Trail { /** A screen is up that lies this deep below the opening screen. */ at(level: number): void }
export function createTrail(o: { /** A run would be lost. */ flying(): boolean; /** Go up to this level. */ up(level: number): void; warn(): void }): Trail {
  let depth = deep(), wanted = 0, going = false, warned = -1e9;
  /** The link in the address stays there while its film is on, but not below it: coming back must not start the film again. */
  const push = () => { const page = location.pathname + location.search, h = location.hash; if (h) history.replaceState(history.state, '', page); history.pushState({ level: ++depth }, '', page + h); };
  const settle = () => { if (going || wanted === depth) return; try { if (wanted < depth) { going = true; history.go(wanted - depth); } else if (touched()) while (depth < wanted) push(); } catch { /* a browser that has had enough of us: then Back leaves the page */ } };
  addEventListener('popstate', () => {
    const was = depth; depth = deep(); if (going) { going = false; settle(); return; } if (/^#(r=|board)/.test(location.hash) || depth === was) return; // somebody has pasted a link: the game takes it from here
    if (depth > was) { settle(); return; } // forward: there is nothing there any more
    if (o.flying() && performance.now() - warned > TWICE * 1000) { warned = performance.now(); settle(); o.warn(); return; } o.up(depth);
  });
  return { at(level) { wanted = level; settle(); } };
}
