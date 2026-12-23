/** The leaderboard on the opening screen: the best advert this game has. A fixed number of rows of a fixed height, whatever is known so far, so nothing on the menu ever moves. */
import type { Leaderboard } from '../contracts.ts';
import type { BoardEntry } from '../types.ts';
import { el } from './dom.ts';
import { commas, safeName, tally } from './format.ts';
import { classOf, prefs, type Class } from './prefs.ts';

export type Watchable = { code: string; name: string; score: number };
interface Deps {
  board: Leaderboard; button(cls: string, on: () => void, ...kids: (Node | string)[]): HTMLButtonElement; key(k: string): HTMLElement;
  /** row: what was clicked, so that it can say how long the world still needs. */
  watch(e: Watchable, row: HTMLElement): void; full(): void;
  /** Best score the game knows of, and the name it goes by. */
  best(): number; name(): string;
}
export interface MenuBoard { readonly el: HTMLElement; readonly tab: Class; /** Fetch again, keep showing what is there. force: something was filed just now. */ refresh(force?: boolean): void; /** Best and rank may have changed. */ you(): void; }

/** CSS shows the first 3 (phones) to 8 of them. */
const SLOTS = 8;
/** A board we have never seen gets this long before somebody apologises, ms. */
const PATIENCE = 5000, FRESH = 15_000;
/** While the menu is open, new crashes turn up by themselves: first look again soon (the quick list goes first, runs filed just now follow), then now and then, ms. */
const SOON = 4000, AGAIN = 21_000;
type Row = Pick<BoardEntry, 'name' | 'score' | 'code' | 'mine'>;
const NOBODY: Record<Class, [string, string]> = { top: ['Nobody has crashed anything yet.', 'That seems unlikely to last.'], doom: ['The world is still here.', 'Nobody has managed to end it yet. It can be done.'] };
const NOTHING: Record<Class, string> = { top: 'nothing on file. Suspicious.', doom: 'the world has survived you so far.' };
const NAMES: Record<Class, string> = { top: 'Damage', doom: 'Total Loss' }, SUBS: Record<Class, string> = { top: 'The most expensive landings on record.', doom: 'For ending the entire world. Fastest first.' };

export function createMenuBoard(d: Deps): MenuBoard {
  const state: Record<Class, { rows: Row[] | null; at: number; run: number; busy: boolean; failed: boolean; rank: number; ranked: number; stale: boolean }> = { top: blank('top'), doom: blank('doom') }; let tab: Class = 'top', late = 0;
  const watchMark = () => el('span', { class: 'watch' }, el('i', { class: 'play' }), el('span', { class: 'w' }, 'Watch'));
  const slots = Array.from({ length: SLOTS }, (_, i) => { const who = el('span', { class: 'who' }), sum = el('b'), b = d.button('', () => { const e = state[tab].rows?.[i]; if (e) d.watch(e, b); }, el('span', { class: 'rank' }, String(i + 1)), who, sum, watchMark()); return { li: el('li', { class: 'mb-row' }, b), b, who, sum }; });
  const say = el('p', { class: 'mb-say' }), sub = el('p', { class: 'mb-sub' }), list = el('ol', { class: 'mb-list' }, ...slots.map((s) => s.li));
  const tabs = Object.fromEntries((['top', 'doom'] as const).map((c) => { const b = d.button('', () => pick(c), NAMES[c]); b.setAttribute('role', 'tab'); return [c, b]; })) as Record<Class, HTMLButtonElement>;
  const youRank = el('span', { class: 'who' }), youSum = el('b'), youBtn = d.button('mb-you', () => { const o = prefs.own(tab); if (o) d.watch({ ...o, name: d.name() || 'You' }, youBtn); }, youRank, youSum, watchMark());
  const root = el('aside', { class: 'mb', 'aria-label': 'Leaderboard' }, el('div', { class: 'mb-top' }, el('h2', {}, 'Leaderboard'), el('div', { class: 'tabs', role: 'tablist' }, tabs.top, tabs.doom), d.button('txt mb-all', () => d.full(), el('span', {}, 'Full board'), d.key('L'))), sub, el('div', { class: 'mb-body' }, list, say), youBtn);

  const draw = () => {
    const s = state[tab], rows = s.rows ?? [], none = !!s.rows && !rows.length, waiting = !s.rows && !s.failed; for (const c of ['top', 'doom'] as const) tabs[c].setAttribute('aria-selected', String(c === tab)); sub.textContent = SUBS[tab]; list.setAttribute('aria-busy', String(waiting));
    slots.forEach((q, i) => {
      const e = rows[i], cls = `mb-row${e ? (e.mine ? ' mine' : '') : waiting ? ' ghost' : ' vacant'}`; if (q.li.className !== cls) q.li.className = cls; q.b.disabled = !e; q.who.textContent = e ? safeName(e.name) : waiting ? '' : 'Vacant'; q.sum.textContent = e ? tally(e.score) : ''; if (e) q.b.setAttribute('aria-label', `${i + 1}. ${safeName(e.name)}, ${tally(e.score)}. Watch`); else q.b.removeAttribute('aria-label');
    });
    const off = navigator.onLine === false; root.classList.toggle('none', none || s.failed);
    if (none || s.failed) say.replaceChildren(...(s.failed || off ? [el('b', {}, off ? 'No signal.' : 'No answer.'), off ? ' The damage still counts.' : ' The claims department is not picking up.'] : [el('b', {}, NOBODY[tab][0]), ` ${NOBODY[tab][1]}`]));
    else if (waiting && late) say.replaceChildren('Still adding it all up.'); else say.replaceChildren(); root.classList.toggle('late', waiting && !!late); you();
  };
  const you = () => {
    const s = state[tab], own = prefs.own(tab), known = d.best(), score = Math.max(own?.score ?? 0, known > 0 && classOf(known) === tab ? known : 0); youBtn.disabled = !own || own.score < score; youBtn.classList.toggle('blank', !score);
    if (!score) { youRank.replaceChildren(el('em', {}, 'You: '), NOTHING[tab]); youSum.textContent = ''; return; }
    youRank.replaceChildren(...(s.ranked === score ? [el('em', {}, 'You: '), s.rank > 100 ? '#100+' : `#${commas(s.rank)}`] : [el('em', {}, 'Your best')])); youSum.textContent = tally(score); youBtn.setAttribute('aria-label', `Your best: ${tally(score)}${s.ranked === score ? `, number ${s.rank}` : ''}. Watch`);
    if ((s.ranked !== score || s.stale) && s.at) { const c = tab; s.stale = false; d.board.rank(score).then((n) => { if (n > 0) { state[c].rank = n; state[c].ranked = score; if (c === tab) you(); } }).catch(() => undefined); }
  };
  const load = async (c: Class, force: boolean) => {
    const s = state[c]; if (!force && (s.busy || (s.rows && Date.now() - s.at < FRESH))) return; const run = ++s.run; s.busy = true;
    try { const rows = await d.board[c](SLOTS); if (run !== s.run) return; s.rows = rows.slice(0, SLOTS); s.at = Date.now(); s.stale = true; s.failed = false; prefs.see(c, s.rows as BoardEntry[]); } catch { if (run !== s.run) return; s.failed = !s.rows; }
    s.busy = false; if (c === tab) draw();
  };
  const pick = (c: Class) => { tab = c; root.classList.remove('swap'); void root.offsetWidth; root.classList.add('swap'); draw(); void load(c, false); };
  draw(); setTimeout(() => { late = 1; if (!state[tab].rows) draw(); }, PATIENCE);
  const watchful = () => { if (root.isConnected && !document.hidden && root.checkVisibility()) void load(tab, true); setTimeout(watchful, AGAIN); }; setTimeout(watchful, SOON);
  return { el: root, get tab() { return tab; }, refresh(force = false) { void load('top', force).then(() => load('doom', force)); draw(); }, you };
}
function blank(c: Class) { const seen = prefs.seen(c); return { rows: seen.length ? (seen as Row[]) : null, at: 0, run: 0, busy: false, failed: false, rank: 0, ranked: 0, stale: false }; }
