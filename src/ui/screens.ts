/**
 * All DOM screens. Needs neither the engine nor the simulation nor a place, so the opening screen works within the first second:
 *
 *   const screens = createScreens(ui, host);      // host.board, muted(), name() must answer now; tier() may still throw
 *   screens.setLoading(0, '');                    // there is no game yet
 *   screens.show('menu');
 *   screens.setReady();                           // a flight is possible from now on
 *
 * Until setReady() neither host.start() nor host.watch() is ever called. Whoever presses LAUNCH before that sees the words leave and the picture
 * begin to move, and gets the call the moment setReady() comes in. Without setLoading() everything is ready from the start.
 */
import { outdated, peek } from '../boot/link.ts';
import { poster } from '../boot/poster.ts';
import { GAME } from '../config.ts';
import look from './styles.css?inline';
import type { GameHost, RunSummary, ScreenId, Screens } from '../contracts.ts';
import { createTrail, slides } from '../boot/back.ts';
import { drawer } from '../boot/bill.ts';
import type { FullBoard } from '../net/leaderboard.ts';
import type { BoardEntry } from '../types.ts';
import { isDoom } from '../sim/score.ts';
import { ATLAS, FIRST, isNowhere, placeInfo } from './atlas.ts';
import { el } from './dom.ts';
import { MEDALS, NAME_MAX, ago, commas, gapText, goalShare, isRude, money, moneyShort, moneyWords, nextGoal, publicPlace, safeName, tally, tidyName } from './format.ts';
import { loadFonts } from './fonts.ts';
import { createHome, type Watchable } from './home.ts';
import { keyOf, pad } from './input.ts';
import { classOf, prefs } from './prefs.ts';
import { invoiceModel, invoicePaper, rebill } from './invoice.ts';
import { asPng, boxed, canShareFiles, copyPicture, copyText, download, fileStem, paintShare, postToX, sendable, shareFile, shareText, shareUrl } from './share.ts';

/** Part of the script, not a file of its own: a module does not run before every stylesheet of the page has arrived, and the opening screen has its styles in index.html. */
document.head.append(Object.assign(document.createElement('style'), { textContent: look }));

type Challenge = { name: string; score: number; code: string };
type Sfx = 'hover' | 'click' | 'stamp' | 'tick' | 'cash' | 'record' | 'print';
/** Screens know nothing about audio: the game listens for this and calls AudioEngine.ui(detail). */
const sfx = (s: Sfx) => { dispatchEvent(new CustomEvent<Sfx>('rud:ui', { detail: s })); };

const svg = (d: string, stroke = false) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); p.setAttribute(stroke ? 'stroke' : 'fill', 'currentColor'); if (stroke) { p.setAttribute('fill', 'none'); p.setAttribute('stroke-width', '3'); } s.append(p); return s; };
const xMark = () => { const s = svg('M14.2 10.3 22.4 1h-2l-7.1 8L7.7 1H1l8.6 12.3L1 23h2l7.5-8.6 6 8.6H23l-8.8-12.7Zm-2.7 3-.9-1.2L3.7 2.4h3l5.6 7.8.9 1.2 7.2 10.1h-3l-5.9-8.2Z'); s.setAttribute('class', 'xmark'); return s; };
/** What the game may offer beyond GameHost. The screens make do without. */
export interface ReplayHost {
  /** Play the cinematic replay of any run asked for from an invoice, then show('invoice') without data. Default: watch(). */
  rewatch?(run: Pick<RunSummary, 'code' | 'name' | 'total'>): void;
  /** Cut that replay short: show('invoice') now. Default: menu(), with the invoice on top. */
  endReplay?(): void;
  /** The same run as a link that says somebody else did it. Default: the name stays what it was at launch. */
  sign?(code: string, name: string): string;
}
export interface GameScreens extends Screens {
  /** The game is not here yet. Nothing on screen says so: there is no bar. */
  setLoading(p: number, label: string): void;
  setReady(): void;
  readonly ready: boolean;
  /** The player has already asked for something (LAUNCH or a replay) that setReady() will start: do not start anything else, such as a #r= link. */
  readonly waiting: boolean;
}

/** Places the board knows. Beyond that nobody can say which one it would be. */
const LISTED = 200;
type Board = 'top' | 'doom' | 'recent' | number;
export function createScreens(root: HTMLElement, host: GameHost & ReplayHost): GameScreens {
  const ui = el('div', { class: 'rud-ui' }), S = new Map<ScreenId, HTMLElement>();
  let current: ScreenId = 'none', back: ScreenId = 'menu', shownAt = 0, /** When a run ended in its bill. */ landed = -1e4, summary: RunSummary | null = null, challenge: Challenge | null = null, stampTimer = 0;
  /** The run whose replay was asked for on its own invoice, and every run flown here so far. */
  let rewatching: RunSummary | null = null; const flown = new Set<string>();
  root.append(ui); void loadFonts();
  const screen = (id: ScreenId, cls: string, ...kids: Node[]) => { const s = el('section', { class: `scr scr-${id} ${cls}` }, ...kids); s.inert = true; S.set(id, s); ui.append(s); return s; };
  const btn = (cls: string, on: () => void, ...kids: (Node | string | null | false)[]) => el('button', { type: 'button', class: cls, onclick: () => { sfx('click'); on(); }, onpointerenter: ((e: PointerEvent) => { if (e.pointerType === 'mouse') sfx('hover'); }) as EventListener }, ...kids);
  const key = (k: string) => el('span', { class: 'key' }, k), toastBox = el('div', { class: 'toast', role: 'status' }); let toastTimer = 0;
  const toast = (t: string) => { toastBox.textContent = t; toastBox.classList.add('on'); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => toastBox.classList.remove('on'), 3600); };

  // ── Something went wrong before there was anything to break ──
  const boot = screen('boot', '');

  // ── Home ──
  let phase: 'fresh' | 'loading' | 'ready' = 'fresh'; let pending: (() => void) | null = null;
  const whenReady = (go: () => void, leaving = true) => { if (leaving) home.going(true); if (phase !== 'loading') { go(); return; } pending = go; if (leaving) poster.go(); };
  /** The game has arrived. An invoice from before the page was thrown away is there earlier than that: what its buttons ask for waits here. */
  let arrived = () => {}; const here = new Promise<void>((ok) => { arrived = ok; }), soon = (go: () => void) => { if (phase === 'loading') { pending = go; toast('One moment. The rocket is still on its way here.'); } else go(); }, homeward = () => { if (phase === 'loading') api.show('menu'); else host.menu(); };
  const launch = (place = home.place) => { if (phase === 'loading' && current !== 'menu') api.show('menu'); whenReady(() => host.start(place)); };
  const dropIn = (place: number) => whenReady(() => host.dropIn(place));
  /** From the board: when that was opened on an invoice, the film leads back there. An unfiled claim must not be lost for a look at the competition. */
  const watch = (e: Watchable) => whenReady(() => { if (current === 'board' && back === 'invoice' && summary && host.rewatch) { rewatching = summary; host.rewatch({ code: e.code, name: e.name, total: e.score }); } else host.watch({ code: e.code, name: e.name, score: e.score }); });
  const home = createHome({ host, click: () => sfx('click'), hover: () => sfx('hover'), ready: () => phase !== 'loading', launch, drop: dropIn, watch, full: () => go('board') }); S.set('menu', home.el); home.el.classList.add('away');

  // ── Invoice ──
  const invoice = screen('invoice', '');
  const again = () => { if (summary && phase === 'loading') { const n = summary.place; api.show('menu'); if (placeInfo(n)) dropIn(n); else launch(); } else if (summary && !summary.mine) host.start(summary.place || FIRST); else host.retry(); };
  /** The film of the run on this invoice. It comes back here when it is over. */
  const rewatch = () => soon(() => { if (!summary) return; const s = summary; rewatching = s; if (host.rewatch) host.rewatch(s); else host.watch({ code: s.code, name: s.name, score: s.total }); });
  /** The picture for a post, made once per run and name, and which of the words go with it. */
  let card: { of: string; drawn: Promise<HTMLCanvasElement>; made: Promise<Blob>; url?: string } | null = null, wording = 0;
  const picture = (s: RunSummary) => { if (card?.of !== s.code) { if (card?.url) URL.revokeObjectURL(card.url); const drawn = paintShare(s); card = { of: s.code, drawn, made: drawn.then(asPng) }; card.made.catch(() => { card = null; }); } return card; };
  const saveImage = async () => { if (!summary) return; if (boxed()) { posting = true; postPanel(); return; } const s = signed(summary); try { download(await picture(s).made, `${fileStem(s)}.png`); toast('Picture saved. Attach it to your post.'); } catch { toast('The picture did not develop. Try a screenshot.'); } };
  /** Some apps take the file from the share sheet and drop what was said about it: then it can be pasted. Call it inside the click, before the sheet opens. */
  const keepWords = (s: RunSummary) => void copyText(`${shareText(s, wording)} ${shareUrl(s.code)}`);
  const copyLink = async () => { if (!summary) return; const u = shareUrl(signed(summary).code); toast(await copyText(u) ? 'Link copied. Send it to someone competitive.' : u); };
  /** Whatever leaves the house carries the name the player goes by now, not the one from before the launch. */
  const signed = (s: RunSummary, name = tidyName(nameBox?.value ?? '').trim()): RunSummary => {
    if (!ours(s) || !name || isRude(name) || name === s.name || phase === 'loading') return s;
    const code = host.sign?.(s.code, name) ?? s.code; if (code !== s.code) { prefs.renamed(s.code, code); flown.add(code); s.code = code; } s.name = name; s.replay = { ...s.replay, name }; const dd = invoice.querySelector('.paper dl dd'); if (dd && s === summary) dd.textContent = name; if (s === summary) drawer.keep(s); return s;
  };
  const ours = (s: RunSummary) => s.mine || flown.has(s.code) || prefs.own(classOf(s.total))?.code === s.code; let nameBox: HTMLInputElement | null = null;
  /** The distance to the next goal, which is what makes anybody press Retry. */
  const goals = (s: RunSummary): Node[] => {
    const p = placeInfo(s.place); if (!p || isDoom(s.total)) return []; const [b, m, g] = p.medals, next = nextGoal(s.total, p.medals), at = (v: number) => `${goalShare(v, p.medals) * 100}%`;
    const head = next ? el('h2', { class: 'goal' }, el('b', {}, moneyWords(next.missing)), ` to ${MEDALS[next.tier]}`) : el('h2', { class: 'goal' }, el('b', {}, 'Gold.'), ' Now beat that');
    const bar = el('div', { class: 'bar', role: 'img', 'aria-label': `Bronze ${money(b)}, silver ${money(m)}, gold ${money(g)}` }, el('i', { style: `width:${at(s.total)}` }), ...[b, m, g].map((v, i) => el('span', { class: `mk ${'bsg'[i]}${s.total >= v ? ' got' : ''}`, style: `left:${at(v)}` }, el('em', {}, moneyShortWord(v)))));
    return [head, bar];
  };
  const moneyShortWord = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1).replace(/\.0$/, '')} B` : `$${Math.round(n / 1e6)} M`);
  const buildInvoice = (s: RunSummary) => {
    nameBox = null; const place = placeInfo(s.place), lost = isNowhere(s.place), doom = isDoom(s.total);
    const phone = innerWidth < innerHeight; let rows = phone ? (innerHeight < 760 ? 5 : 8) : innerHeight <= 480 ? 4 : innerHeight < 700 ? 6 : innerHeight < 760 ? 7 : innerHeight < 860 ? 8 : 9; const m = invoiceModel(s, rows), r = m.rank, who = safeName(s.name);
    const rival = s.mine && challenge && challenge.code !== s.code && !outdated(challenge.code) ? challenge : null, gap = rival ? s.total - rival.score : 0, here = s.bestHere ?? 0, record = s.mine && !doom && !!place && s.total > here, gold = s.mine && (rival ? gap > 0 : record || s.isBest);
    const flag = el('p', { class: gold ? 'flag gold' : 'flag' }, ...(place && !doom ? [el('b', {}, place.name), ' '] : []), !s.mine ? (ours(s) ? 'Your crash, once more' : `Filed by ${who}`) : rival ? (gap > 0 ? `You beat ${safeName(rival.name)} by ${gapText(s.total, rival.score)}` : `${safeName(rival.name)} still leads by ${gapText(s.total, rival.score)}`)
      : lost ? 'You missed. All of it.' : record ? (here ? `Your best here, up from ${moneyShort(here)}` : 'Your first claim here') : here > s.total ? `Your best here is ${moneyShort(here)}` : s.isBest ? 'Your best so far' : 'Claim assessed');
    const form = ours(s) && s.total > 0 && (s.mine || !prefs.filed(s.code)) ? submitForm(s) : null, /** On phones the form is below the fold: this says that there is something to sign, and goes there. */ stand = btn('txt stand', () => { if (form && nameBox && !nameBox.disabled) { nameBox.focus({ preventScroll: true }); form.scrollIntoView({ block: 'center', behavior: 'smooth' }); } else go('board'); }); stand.hidden = true;
    const side = el('div', { class: 'inv-side' }, el('div', { class: 'head' }, el('div', { class: 'top' }, flag, stand), ...goals(s)), el('p', { class: 'rank' }, el('b', {}, r.title), el('span', {}, lost ? 'There are no medals for open country.' : r.quip)),
      el('div', { class: 'acts' }, btn('slab big', () => { if (performance.now() - landed > 450) again(); /* else the thumb was still after the crashbreaker */ }, s.mine ? 'Retry' : 'Beat it', el('kbd', {}, s.mine ? 'R' : 'Space')),
        btn('slab line away2', () => { if (phase === 'loading') launch(); else host.start(); }, 'Fly somewhere else'), el('div', { class: 'two' }, btn('slab line film', rewatch, 'Watch the replay'), btn('slab line clip', () => { posting = false; go('clip'); }, 'Make a clip')),
        btn('slab white post', () => { posting = true; go('clip'); }, el('span', {}, 'Post on'), xMark())),
      el('div', { class: 'links' }, btn('txt', () => void copyLink(), 'Copy the link'), btn('txt', () => go('board'), 'Leaderboard'), btn('txt', homeward, 'Home')),
      form);
    if (s.total > 0) host.board.rank(s.total).then((n) => { if (!(n > 0 && n <= LISTED)) return; stand.hidden = false; stand.replaceChildren(el('b', {}, `#${commas(n)}`), doom ? ' of all time' : ' worldwide'); if (form && !form.querySelector('button:disabled')) form.querySelector('label')!.textContent = doom ? `This would be the #${commas(n)} fastest end of the world. Put a name on it.` : `This would be #${commas(n)} worldwide. Put a name on it.`; }).catch(() => undefined);
    for (const c of invoice.querySelectorAll('canvas')) c.width = c.height = 0; // the last bill: browsers take their time to give a canvas back
    const paper = invoicePaper(m, s.mine ? { tier: s.medal, place: place?.name ?? '' } : null), slot = el('div', { class: 'inv-slot' }, paper); invoice.replaceChildren(el('div', { class: 'inv-wrap' }, slot, side), el('div', { class: 'inv-shade' })); invoice.scrollTop = 0; invoice.classList.remove('printing');
    const end = phone ? side.querySelector('.big')!.getBoundingClientRect().top - 8 : innerHeight - 5, over = () => slot.getBoundingClientRect().bottom > end; if (over()) paper.classList.add('brief'); while (rows > 3 && over()) rebill(paper, invoiceModel(s, --rows)); // the whole bill in one look: the small print goes first, then row by row
    void invoice.offsetWidth; invoice.classList.add('printing'); tuck(); sfx('print'); clearTimeout(stampTimer); stampTimer = window.setTimeout(() => { if (current === 'invoice') sfx(record || s.isBest ? 'record' : 'stamp'); }, 720);
  };
  /** On phones the buttons lie over the end of the page: what stands below the paper is seen whole, or only after scrolling. */
  const tuck = () => {
    const r = invoice.querySelector<HTMLElement>('.rank'), b = invoice.querySelector('.acts .big'); if (!r || !b) return; r.style.removeProperty('margin-top'); if (innerWidth >= innerHeight) return;
    const a = r.getBoundingClientRect(), k = a.width / r.offsetWidth || 1 /* a tablet's zoom */, y = a.top + invoice.scrollTop, end = b.getBoundingClientRect().top; if (y < end && y + a.height > end - 10) r.style.setProperty('margin-top', `${Math.ceil(parseFloat(getComputedStyle(r).marginTop) + (end + 16 - y) / k)}px`, 'important');
  };
  addEventListener('resize', tuck);
  const submitForm = (s: RunSummary) => {
    const input = el('input', { id: 'rud-name', type: 'text', maxlength: NAME_MAX, autocomplete: 'nickname', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'YOUR NAME', enterkeyhint: 'send' }), label = el('label', { for: 'rud-name' }, 'Put it on the public leaderboard'), msg = el('p', { class: 'msg', role: 'status' }), send = el('button', { type: 'submit', class: 'slab' }, 'File it');
    nameBox = input; input.value = tidyName(host.name()); const say = (t: string, c = '') => { msg.textContent = t; msg.className = `msg ${c}`; };
    const tidy = () => { const was = input.value, t = tidyName(was); if (t !== was) input.value = t; say(t.replace(/ /g, '').length < was.replace(/\s/g, '').length && was.length <= NAME_MAX ? 'Latin letters only. The adjuster has one typewriter.' : ''); };
    input.addEventListener('input', (e) => { if (!(e as InputEvent).isComposing) tidy(); }); input.addEventListener('compositionend', tidy);
    const filed = () => { send.disabled = input.disabled = true; send.textContent = 'Filed'; label.replaceChildren('On the public leaderboard. ', btn('txt', () => go('board'), 'See it there')); }; if (prefs.filed(s.code)) { input.value = s.name; filed(); }
    return el('form', { class: 'submit', onsubmit: async (e: Event) => {
      e.preventDefault(); const name = tidyName(input.value).trim(); sfx('click');
      if (!name) { say('A name, please. It does not have to be yours.', 'bad'); input.focus(); return; } if (isRude(name)) { say('Compliance has rejected that name.', 'bad'); input.focus(); return; }
      host.setName(name); input.value = name; input.blur(); send.disabled = input.disabled = true; say('Filing with the authorities');
      try {
        if (phase === 'loading') await here; signed(s, name);
        const r = await host.board.submit(s.replay, s.code); home.refresh(true); /* this browser's own list has it either way */ if (!r.ok) throw new Error('rejected');
        const n = await host.board.rank(s.total).catch(() => 0); sfx('cash'); say(`Filed${n > LISTED ? `. The top ${LISTED} remain calm` : n ? `. You are #${commas(n)} worldwide` : ''}. The referee flies it again before it is official.`, 'good'); filed();
      } catch { send.disabled = input.disabled = false; say('Nobody picked up. Kept on this device. Try again.', 'bad'); }
    } }, label, el('div', {}, input, send), msg);
  };

  // ── Leaderboard ──
  const list = el('ol', { class: 'board-list', tabindex: '-1' }), sub = el('p', { class: 'board-sub' }); let loadId = 0, shownKind: Board = 'top', roll: HTMLElement; /* on a phone the credits scroll with the list, elsewhere they stand below it */
  /** Fresh runs have come in, or have been flown again. */
  let stale = false; addEventListener('rud:board', () => { if (current !== 'board') return; if (list.hasAttribute('aria-busy')) stale = true; else void loadBoard(shownKind, true); });
  const KINDS: [Board, string][] = [['top', 'Everywhere'], ...ATLAS.map((p): [Board, string] => [p.n, p.name]), ['doom', 'Total Loss'], ['recent', 'Just in']], tabs = new Map(KINDS.map(([k, name]) => [k, btn('', () => void loadBoard(k), name)]));
  const subs = (k: Board): string => (typeof k === 'number' ? ((p) => (p ? `${p.hint} Gold from ${moneyWords(p.medals[2])}.` : ''))(placeInfo(k)) : { top: 'The most expensive landings on record.', doom: 'For ending the entire world. Fastest first. A handful of ways exist.', recent: 'Fresh wreckage, newest first.' }[k]);
  screen('board', '', el('div', { class: 'board-in' }, el('div', { class: 'board-top' }, el('h2', {}, 'Leaderboard'), btn('txt close', () => leave(), 'Close', key('Esc'))), el('div', { class: 'tabs', role: 'tablist' }, ...tabs.values()), sub, roll = el('div', { class: 'board-roll' }, list, el('p', { class: 'credits' }, 'Earth: NASA, NOAA, USGS, Natural Earth, © ESA WorldCover / modified Copernicus Sentinel data 2021 (CC BY 4.0, colours adjusted). ', el('a', { href: `https://github.com/${GAME.GITHUB_USER}/${GAME.GITHUB_REPO}#readme`, target: '_blank', rel: 'noopener' }, 'Everything else we made ourselves, apart from the bangs, the splashes and two creaking planks (CC0).')))));
  for (const t of tabs.values()) t.setAttribute('role', 'tab');
  const note = (title: string, body: string, ...kids: Node[]) => list.replaceChildren(el('li', { class: 'board-note' }, el('b', {}, title), body, el('br'), ...kids));
  /** Far down the list of a place the board only knows the amounts: the run itself is fetched when somebody asks for it. */
  const tape = async (e: BoardEntry) => { const code = e.code || (await (host.board as Partial<FullBoard>).code?.(e.id).catch(() => null)); if (code) watch({ code, name: safeName(e.name), score: e.score }); else toast('That tape is missing. Claims says it never existed.'); };
  /** One line of the board. n: what stands in front. */
  const boardRow = (e: Pick<BoardEntry, 'id' | 'name' | 'score' | 'at' | 'code' | 'verified' | 'mine'> & Partial<BoardEntry>, n: string, kind: Board, spot?: string) => {
    const name = safeName(e.name), nm = el('span', { class: 'b-name' }, name); if (e.verified) { const v = svg('M2 13l7 7L22 4', true); v.removeAttribute('aria-hidden'); v.setAttribute('role', 'img'); v.setAttribute('aria-label', 'Flown again by the referee'); nm.append(v); }
    const where = placeInfo(e.where ?? 0)?.name; spot ??= isDoom(e.score) ? 'Location classified' : [typeof kind === 'number' ? '' : where, e.place ? publicPlace(e.place) : e.verified ? '' : 'awaiting the referee'].filter(Boolean).join(', '); spot = spot.charAt(0).toUpperCase() + spot.slice(1);
    const b = btn('b-row', () => void tape(e as BoardEntry), el('span', { class: 'b-rank' }, n), nm, el('span', { class: 'b-place' }, spot), el('span', { class: 'b-score' }, tally(e.score)), el('span', { class: 'b-age' }, e.at ? ago(e.at) : ''), el('span', { class: 'b-watch' }, el('i', { class: 'play' }), 'Watch')); b.setAttribute('aria-label', `${n ? `${n}. ` : ''}${name}, ${tally(e.score)}. Watch the replay`);
    return el('li', { class: e.mine ? 'mine' : undefined }, b);
  };
  /** The player's best of what this list is about, filed or not. */
  const ownBest = (kind: Board) => (typeof kind === 'number' ? prefs.best(kind) : kind === 'recent' ? null : prefs.own(kind));
  const ownRow = (kind: Board, spot: string) => { const o = ownBest(kind)!; return boardRow({ id: 'own', name: host.name() || 'You', score: o.score, at: 0, code: o.code, verified: false, mine: true }, '-', kind, spot); };
  /** A young season: the next line down is still to be had. */
  const vacant = (n: number, to: number) => el('li', { class: 'vacant' }, btn('b-row', () => { if (back === 'invoice' && summary) leave(); else launch(to); }, el('span', { class: 'b-rank' }, String(n)), el('span', { class: 'b-name' }, 'Vacant'), el('span', { class: 'b-place' }, 'This could be you. It takes one rocket.'), el('span', { class: 'b-score' }), el('span', { class: 'b-age' }), el('span', { class: 'b-watch' }, el('i', { class: 'play' }), 'Launch')));
  const nobody = (kind: Board, to: number) => {
    const fly = btn('slab', () => launch(to), 'Launch'); if (navigator.onLine === false) note('No signal', 'You appear to be offline. The damage still counts.', fly); else if (kind === 'doom') note('The world is still here', 'Nobody has managed to end it yet. It can be done. We checked, and we are not happy about it.', fly);
    else note('No claims on file', typeof kind === 'number' ? `Nobody has wrecked ${placeInfo(kind)?.name ?? 'this place'} yet. That seems fixable.` : 'Nobody has wrecked anything yet. That seems fixable.', fly);
  };
  /** more: the list is on screen already, and there is something new in it. Whoever is reading it keeps his place. */
  const loadBoard = async (kind: Board, more = false) => {
    const id = ++loadId, to = typeof kind === 'number' ? kind : FIRST, held = more ? [...list.children].findIndex((li) => li.contains(document.activeElement)) : -1; shownKind = kind; /** The short list, which the opening screen has had all along; null: it has not come either. */ let few: BoardEntry[] | null = null;
    if (!more) {
      for (const [k, t] of tabs) { t.setAttribute('aria-selected', String(k === kind)); if (k === kind) t.scrollIntoView({ block: 'nearest', inline: 'center' }); } sub.textContent = subs(kind); list.scrollTop = roll.scrollTop = 0; list.setAttribute('aria-busy', 'true');
      const ghosts = Array.from({ length: 8 }, (_, i) => { const g = el('li', { class: 'b-row ghost' }, el('span'), el('i'), el('i'), el('span')); g.style.setProperty('--n', String(i)); return g; }); list.replaceChildren(...ghosts);
      if (kind === 'top' || kind === 'doom') void host.board[kind](5).then((l) => { few = l; if (id !== loadId || !list.contains(ghosts[0])) return; if (l.length) list.replaceChildren(...l.map((e, i) => boardRow(e, String(i + 1), kind)), ...ghosts.slice(l.length)); else if (!ownBest(kind)) nobody(kind, to); }, () => undefined);
    }
    try {
      const rows = await (typeof kind === 'number' ? host.board.at(kind, 25) : kind === 'recent' ? host.board.recent(50) : host.board[kind](100)); if (id !== loadId) return; const own = ownBest(kind), listed = !own || rows.some((e) => e.mine && e.score >= own.score);
      if (!rows.length && !own) { nobody(kind, to); return; }
      if (kind === 'top' || kind === 'doom') prefs.see(kind, rows.slice(0, 10)); const lines = rows.map((e, i) => boardRow(e, kind === 'recent' ? '' : String(i + 1), kind));
      if (own && !listed) { const n = rows.filter((e) => e.score > own.score).length, sure = n < rows.length || rows.length < (typeof kind === 'number' ? 25 : 100); lines.splice(n, 0, ownRow(kind, prefs.filed(own.code) ? 'Your best' : sure ? `Not filed. Would be #${n + 1}` : 'Your best, not filed')); }
      if (kind !== 'recent' && rows.length < 10) lines.push(vacant(rows.length + 1, to)); list.replaceChildren(...lines);
      if (kind !== 'recent') list.querySelector('.mine')?.classList.add('pinned'); // the list opens at the top, one's own line stays in sight at its edge
      if (held >= 0) list.children[held]?.querySelector('button')?.focus({ preventScroll: true });
    } catch { // nobody picks up: what this browser remembers is better than an empty wall
      if (id !== loadId || more) return; const own = ownBest(kind), seen = kind === 'top' || kind === 'doom' ? prefs.seen(kind) : [], short = (few ?? []) as BoardEntry[], old = seen.length ? seen : short; if (few && !old.length && !own) { nobody(kind, to); return; } const lines = old.map((e, i) => boardRow(e, String(i + 1), kind, isDoom(e.score) ? undefined : '')); if (own && !old.some((e) => e.mine && e.score >= own.score)) lines.push(ownRow(kind, 'Your best'));
      note('No answer', `The claims department is not picking up.${lines.length ? ' This is what we remember.' : ''}`, btn('slab', () => void loadBoard(kind), 'Redial')); if (lines.length) { list.firstElementChild!.classList.add('brief'); list.append(...lines); }
    } finally { if (id === loadId) { list.removeAttribute('aria-busy'); if (stale) { stale = false; void loadBoard(kind, true); } } }
  };

  // ── Clip ──
  const clip = screen('clip', ''), clipIn = el('div', { class: 'clip-in' }); clip.append(clipIn); let format: 'wide' | 'tall' = 'wide', job: AbortController | null = null, videoUrl = ''; const done = new Map<string, Blob>();
  const clipKey = () => `${format}|${summary?.code}`;
  /** Which half of this screen: the picture with the words for a post, or the film. */
  let posting = false;
  const filming = () => { posting = false; if (done.has(clipKey()) && summary) clipDone(summary, done.get(clipKey())!); else clipPick(); };
  /** What people are going to see, exactly, and the ways it can leave. The picture is on the clipboard as soon as it exists, because X takes no picture from a link: this has to begin inside the click that brought us here. */
  const postPanel = () => {
    if (!summary) return; const s = signed(summary), c = picture(s), sheet = sendable('image/png'), box = boxed(), words = el('p', { class: 'words' }, shareText(s, wording)), pic = el('div', { class: 'shot' }), tip = el('p', { class: 'fine', role: 'status' }, 'Developing the evidence'), say = (t: string) => { if (tip.isConnected) tip.textContent = t; };
    const send = async () => { keepWords(s); try { if (!await shareFile(new File([await c.made], `${fileStem(s)}.png`, { type: 'image/png' }), s, shareText(s, wording))) toast('No luck. The buttons below still work.'); } catch { toast('The picture did not develop. Try a screenshot.'); } }, post = () => postToX(s, shareText(s, wording));
    clipIn.replaceChildren(el('div', { class: 'post' }, el('div', { class: 'card' }, words, pic), el('div', { class: 'ways' }, sheet ? btn('slab big', () => void send(), 'Share') : null, btn(sheet ? 'slab white' : 'slab big', post, 'Post on', xMark()), btn('slab line', () => { sfx('hover'); filming(); }, 'Make a clip'), el('div', { class: 'links' }, btn('txt', () => { words.textContent = shareText(s, ++wording); }, 'Other words'), btn('txt', () => void copyLink(), 'Copy link'), box ? null : btn('txt', () => void saveImage(), 'Save picture'), btn('txt', () => leave(), 'Back')), tip)));
    void c.drawn.then((cv) => { if (!pic.firstChild && cv.width) pic.append(cv); }, () => undefined); // to be seen at once; as soon as there is a file, a picture takes its place that can be held and saved
    c.made.then(async (b) => { const i = el('img', { alt: 'Your crash and the bill for it', src: c.url ??= URL.createObjectURL(b) }); await i.decode(); pic.replaceChildren(i); const cv = await c.drawn; cv.width = cv.height = 0; }).catch(() => say('The picture did not develop. A screenshot of the bill works too.'));
    if (sheet) void c.made.then(() => say('Share hands picture, words and link to the app you pick. If it loses the words, paste them: they are on your clipboard.'), () => undefined); else void copyPicture(c.made).then((ok) => { if (card === c) say(ok ? 'The picture is on your clipboard. Paste it into the post.' : box ? 'Hold the picture to save it, then add it to the post.' : 'Save the picture and add it to the post. It does better that way.'); });
    clipIn.querySelector<HTMLElement>('.big')?.focus({ preventScroll: true });
  };
  const clipPick = () => {
    const opt = (f: 'wide' | 'tall', size: string, t: string) => { const b = btn(f, () => { format = f; clipPick(); }, el('i', summary?.still ? { style: `background-image:url(${summary.still})` } : {}, size), t); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(format === f)); return b; };
    if (boxed() && !sendable('video/mp4')) { clipIn.replaceChildren(el('h2', {}, 'No cameras in here'), el('p', {}, 'The app you came from does not let files out. Open this crash in your browser and film it there.'), el('div', { class: 'clip-acts' }, btn('slab', () => void copyLink(), 'Copy the link'), btn('slab line', () => leave(), 'Back'))); return; } // nothing can be downloaded there
    clipIn.replaceChildren(el('h2', {}, 'Make a clip'), el('p', {}, 'We fly your crash again and film it properly, with sound.'), el('div', { class: 'formats', role: 'radiogroup', 'aria-label': 'Clip format' }, opt('wide', '16:9', 'Wide'), opt('tall', '9:16', 'Tall')), el('div', { class: 'clip-acts' }, btn('slab', () => void render(), 'Film it'), btn('slab line', () => leave(), 'Back')));
  };
  const render = async () => {
    if (!summary) return; const s = signed(summary), k = clipKey(), have = done.get(k); if (have) { clipDone(s, have); return; }
    const num = el('span', {}, '0'), bar = el('i'), eta = el('p', { role: 'status' }, 'Setting up the cameras. Keep this tab in front.'), t0 = performance.now(), ctl = (job = new AbortController());
    clipIn.replaceChildren(el('h2', {}, 'Filming'), el('div', { class: 'clip-go' }, el('div', { class: 'num' }, num, el('small', {}, ' %')), el('div', { class: 'hair' }, bar), eta, btn('slab line', () => { ctl.abort(); clipPick(); }, 'Cancel')));
    try {
      if (phase === 'loading') await here; if (ctl.signal.aborted) return; const b = await host.makeClip({ code: s.code, name: s.name, format, signal: ctl.signal, onProgress(p) { num.textContent = String(Math.round(p * 100)); bar.style.transform = `scaleX(${p})`; const left = (performance.now() - t0) / 1000 * (1 - p) / Math.max(p, 0.001); if (p > 0.06) eta.textContent = left > 90 ? `About ${Math.round(left / 60)} minutes left. Keep this tab in front.` : `${left < 1.5 ? 'One second' : `About ${Math.round(left)} seconds`} left. Keep this tab in front.`; } });
      if (ctl.signal.aborted) return; done.set(k, b); sfx('cash'); clipDone(s, b);
    } catch (e) { if (ctl.signal.aborted) return; console.warn('[clip]', e); clipIn.replaceChildren(el('h2', {}, 'Camera destroyed'), el('p', {}, 'This browser could not encode the video. The picture still works, and so does a screen recording.'), el('div', { class: 'clip-acts' }, btn('slab', () => void saveImage(), 'Save the picture'), btn('slab line', () => clipPick(), 'Try again'), btn('slab line', () => leave(), 'Back'))); } finally { if (job === ctl) job = null; }
  };
  const clipDone = (s: RunSummary, b: Blob) => {
    const notes = (b as Blob & { notes?: readonly string[] }).notes ?? [], quiet = notes.includes('silent') ? 'This browser left the sound out. ' : '';
    URL.revokeObjectURL(videoUrl); videoUrl = URL.createObjectURL(b); const ext = b.type.includes('webm') ? 'webm' : 'mp4', f = new File([b], `${fileStem(s)}.${ext}`, { type: b.type || 'video/mp4' }), native = canShareFiles(f) && matchMedia('(pointer: coarse)').matches;
    const v = el('video', { src: videoUrl, controls: true, loop: true, muted: true, autoplay: true, playsinline: true, 'aria-label': 'Your clip' }); v.muted = true; const save = () => { download(b, f.name); };
    clipIn.replaceChildren(el('h2', {}, tally(s.total)), v, el('div', { class: 'clip-acts' }, native ? btn('slab', async () => { keepWords(s); if (!await shareFile(f, s, shareText(s, wording))) save(); }, 'Share') : btn('slab', save, 'Download'), btn('slab white', () => { if (!native) save(); postToX(s, shareText(s, wording)); }, 'Post on', xMark()), native && !boxed() ? btn('slab line', save, 'Download') : null, btn('slab line', () => leave(), 'Back')),
      el('p', { class: 'fine' }, quiet + (notes.includes('webm') ? 'This browser can only film WebM, which X does not take. Current Chrome, Edge or Safari will give you an MP4.' : native ? 'Share sends the video straight to the app you pick. Words and link are on your clipboard, in case it loses them.' : 'X cannot take the video from a link. The file downloads, X opens: drag the file into the post.')));
  };

  // ── Run & replay ──
  const menuBtn = btn('icon', () => host.menu(), svg('M4 4l16 16M20 4L4 20', true)); menuBtn.setAttribute('aria-label', 'Leave the flight'); screen('run', 'pass', menuBtn);
  /** Leave the film: back to the invoice it was asked from, or into the cockpit. */
  const paperwork = (s: RunSummary) => { if (host.endReplay) host.endReplay(); else { host.menu(); api.show('invoice', { summary: s }); } }, takeOver = () => { if (rewatching) paperwork(rewatching); else host.start(filmPlace); }, quitFilm = () => { if (rewatching) paperwork(rewatching); else host.menu(); };
  /** Where the film on screen takes place; whoever wants to beat it is sent there. */
  let filmPlace: number | undefined;
  const tagWho = el('div', { class: 'rt-who' }), tag = el('div', { class: 'rt' }, el('div', { class: 'rt-tag' }, el('i'), 'Replay'), tagWho), tagBtns = el('div', { class: 'rt-btns' });
  screen('replay', 'pass', tag, tagBtns);
  const label = (e: Watchable & { where?: number }) => {
    const doom = isDoom(e.score), mine = flown.has(e.code) || prefs.own(doom ? 'doom' : 'top')?.code === e.code, back = !!rewatching, go2 = back ? 'Invoice' : mine ? 'Fly again' : 'Beat it'; filmPlace = e.where || peek(e.code)?.place || undefined;
    tagWho.replaceChildren(mine ? 'Your crash' : safeName(e.name), ' ', ...(doom ? [el('em', {}, 'Total Loss'), ' '] : []), el('b', {}, tally(e.score)));
    tagBtns.replaceChildren(btn('slab', takeOver, go2, el('kbd', {}, 'Space')), btn('slab line', back ? () => host.retry() : quitFilm, back ? 'Retry' : 'Leave', el('kbd', {}, back ? 'R' : 'Esc'))); measure();
  };
  /** The HUD keeps its numbers and price labels out of these. */
  const measure = () => { const at = ui.getBoundingClientRect(); pad.cover.length = 0; if (current === 'replay') for (const e of [tag, tagBtns]) { const r = e.getBoundingClientRect(); if (r.width) pad.cover.push({ x: r.x - at.x, y: r.y - at.y, w: r.width, h: r.height }); }
    const q = current === 'run' ? menuBtn.getBoundingClientRect() : null; pad.quit = q?.width ? { x: q.x - at.x, y: q.y - at.y, w: q.width, h: q.height } : null; };
  addEventListener('resize', measure); void loadFonts().then(measure);
  ui.append(toastBox);

  const leave = () => { job?.abort(); job = null; go(current === 'clip' ? (summary ? 'invoice' : 'menu') : back === 'invoice' && summary ? 'invoice' : 'menu'); };
  const go = (id: ScreenId) => api.show(id);
  /** How deep a screen lies below the opening one, for the browser's way back. */
  const level = (): number => (current === 'clip' || (current === 'board' && back === 'invoice') || rewatching ? 2 : current === 'run' ? +!slides() : +(current === 'board' || current === 'replay' || current === 'invoice'));
  const trail = createTrail({ flying: () => current === 'run', warn: () => toast('Once more to abandon the flight.'), up: () => { if (current === 'board' || current === 'clip') leave(); else if (current === 'replay') quitFilm(); else homeward(); } });
  const setTouch = (t: boolean) => { if (ui.classList.contains('touch') !== t) { ui.classList.toggle('touch', t); measure(); } }; setTouch(matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches); addEventListener('pointerdown', (e) => setTouch(e.pointerType === 'touch'), true);

  /** Arrow keys and D-pad: on to the nearest control in that direction. */
  const roam = (dx: number, dy: number) => {
    const s = S.get(current)!, all = [...s.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), summary')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden'), a = document.activeElement, from = a instanceof HTMLElement && s.contains(a) ? a : s.querySelector<HTMLElement>('.launch, .big, .tabs [aria-selected=true]') ?? all[0]; if (!from) return;
    const o = from.getBoundingClientRect(); let best: HTMLElement | null = null, bd = Infinity;
    for (const b of all) { // measured from edge to edge, and rather straight ahead than round the corner
      if (b === from) continue; const r = b.getBoundingClientRect(), gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, b0 - a1, a0 - b1), ahead = dx > 0 ? r.left - o.right : dx < 0 ? o.left - r.right : dy > 0 ? r.top - o.bottom : o.top - r.bottom, aside = dx ? gap(o.top, o.bottom, r.top, r.bottom) : gap(o.left, o.right, r.left, r.right); if (ahead < -6) continue;
      const d = Math.max(0, ahead) + aside * 3; if (d < bd) { bd = d; best = b; }
    }
    (best ?? from).focus(); if (best instanceof HTMLInputElement && best.type === 'radio') best.click(); sfx('hover');
  };
  const ARROWS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  /** Left and right on the opening screen change the place, wherever the focus is not. */
  const stroll = (by: number) => { const i = ATLAS.findIndex((p) => p.n === home.place); home.place = ATLAS[(i + by + ATLAS.length) % ATLAS.length].n; sfx('hover'); };

  // While a full screen is up the keyboard belongs to it: capture phase, so Input never sees these keys.
  addEventListener('keydown', (e) => {
    const k = keyOf(e), go2 = k === 'Space' || k === 'Enter' || k === 'NumpadEnter'; if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (current === 'replay' && (go2 || k === 'Escape')) { e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat || performance.now() - shownAt < 350) return; sfx('click'); if (go2) takeOver(); else quitFilm(); return; }
    if (current === 'run' || current === 'replay' || current === 'none' || current === 'boot') return;
    const a = document.activeElement, t = e.target instanceof Element ? e.target : a && a !== document.body ? a : null; e.stopImmediatePropagation(); // gamepad presses arrive without a target
    const typing = t instanceof HTMLInputElement && t.type === 'text', idle = !t || t === document.body || t instanceof HTMLInputElement || t.classList.contains('launch');
    if (ARROWS[k] && !(typing && ARROWS[k][0]) && !(t instanceof HTMLVideoElement)) { e.preventDefault(); if (current === 'menu' && idle && ARROWS[k][0]) stroll(ARROWS[k][0]); else roam(...ARROWS[k]); return; }
    if (typing) { if (k === 'Escape') (t as HTMLElement).blur(); return; }
    const onControl = !!t?.closest('button,a,video,summary') && (ui.contains(t) || home.el.contains(t));
    if (go2 && !onControl) e.preventDefault(); if (e.repeat) { if (go2) e.preventDefault(); return; }
    // Someone hammering SPACE through the last seconds of the crash must still get to see the invoice.
    if (current === 'invoice' && go2 && performance.now() - shownAt < 450) { e.preventDefault(); return; }
    if (go2 && onControl && !e.isTrusted) { (t as HTMLElement).click(); return; }
    if (k === 'Escape') { if (current === 'invoice') homeward(); else if (current !== 'menu') leave(); return; }
    if (k === 'KeyM') { host.setMuted(!host.muted()); home.sync(); toast(host.muted() ? 'Sound off' : 'Sound on'); return; }
    if (current === 'menu') { if (go2 && !onControl) { sfx('click'); launch(); } else if (k === 'KeyL') go('board'); }
    else if (current === 'invoice') { if (k === 'KeyR' || (go2 && !onControl)) { sfx('click'); again(); } else if (k === 'KeyV') { sfx('click'); rewatch(); } }
  }, true);

  const api: GameScreens = {
    get current() { return current; },
    get ready() { return phase !== 'loading'; },
    get waiting() { return !!pending; },
    show(id, data) {
      const film = data?.entry ?? data?.challenge ?? challenge; let bill = data?.summary; if (bill && rewatching && bill.code === rewatching.code) bill = rewatching; // the same claim again: keep the original paperwork
      const fresh = !!bill && bill !== summary; if (bill) summary = bill; if (bill?.mine) { flown.add(bill.code); prefs.keepOwn(bill.total, bill.code); }
      if (data && 'challenge' in data && !(data.challenge && flown.has(data.challenge.code))) challenge = data.challenge ?? null; // nobody is dared to beat a run they have just flown
      if (id === 'board' && (current === 'menu' || current === 'invoice')) back = current; if (id !== current && pending && id !== 'menu') pending = null;
      if (id === 'invoice' && !summary) id = 'menu'; if (id !== 'replay') rewatching = null;
      if (id === 'invoice' && fresh) { back = 'invoice'; done.clear(); wording = 0; buildInvoice(summary!); } else if (id === 'invoice') invoice.classList.remove('printing');
      if (id === 'menu') { back = 'menu'; if (!pending) home.going(false); home.dare(challenge, challenge ? (outdated(challenge.code) ? 'outdated' : 'fine') : location.hash.startsWith('#r=') ? 'torn' : 'fine'); home.sync(); home.refresh(); } if (id === 'board') void loadBoard(current === 'invoice' && summary ? (isDoom(summary.total) ? 'doom' : placeInfo(summary.place) ? summary.place : 'top') : 'top');
      if (id === 'clip') { format = innerHeight > innerWidth ? 'tall' : 'wide'; if (!posting) filming(); } else if (current === 'clip') clipIn.replaceChildren();
      const a = document.activeElement; if (a instanceof HTMLElement && (ui.contains(a) || home.el.contains(a)) && id !== current) a.blur(); // a hidden button must not eat the next SPACE
      for (const [k, s] of S) { const on = k === id; if (k === 'menu') s.classList.toggle('away', !on); else s.classList.toggle('on', on); s.inert = !on; s.setAttribute('aria-hidden', String(!on)); }
      if (id !== current) shownAt = performance.now(); if (id === 'invoice' && current === 'run') landed = shownAt; current = id; pad.watching = id === 'replay'; if (id === 'replay' && film) label(film); else measure();
      if (id === 'invoice') invoice.querySelector<HTMLElement>('.big')?.focus({ preventScroll: true }); // Retry is what Enter does
      if (id === 'clip' && posting) postPanel(); if (id === 'menu' || id === 'run') drawer.empty(); else if (id === 'invoice') drawer.keep(summary!); if (id !== 'boot') trail.at(level()); /* a page about to start over stays where it is in the history: the count of falls lies there */
    },
    setLoading() { if (phase === 'fresh') { phase = 'loading'; home.sync(); } },
    setReady() { const p = pending; phase = 'ready'; pending = null; home.sync(); arrived(); p?.(); },
    progress() { api.setLoading(0, ''); },
    fatal(message) {
      api.show('boot'); boot.replaceChildren(el('div', { class: 'boot-in' }, el('h2', {}, 'No go for launch'), el('p', { role: 'alert' }, message), btn('slab', () => location.reload(), 'Try again')));
    },
  };
  // LAUNCH was pressed before this file was here: index.html has let the words go already.
  const early = window as unknown as { __go?: number }; if (early.__go) { const n = early.__go; delete early.__go; queueMicrotask(() => { if (current === 'menu') { phase = phase === 'fresh' ? 'loading' : phase; launch(n); } }); }
  return api;
}
