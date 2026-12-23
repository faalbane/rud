/**
 * The opening screen comes alive. Its markup and looks are in index.html, where they arrive with the first bytes; this only fills in what a
 * browser remembers or the network says, and listens. Nothing here ever waits for the game: LAUNCH pressed early is passed on by the screens.
 */
import type { GameHost } from '../contracts.ts';
import { isDoom } from '../sim/score.ts';
import type { BoardEntry, QualityTier } from '../types.ts';
import { peek } from '../boot/link.ts';
import { FIRST, inPlace, placeInfo } from './atlas.ts';
import { el } from './dom.ts';
import { commas, insured, moneyWords, safeName, tally } from './format.ts';
import { prefs } from './prefs.ts';
import { copyText } from './share.ts';

export type Watchable = { code: string; name: string; score: number };
interface Deps {
  host: GameHost; click(): void; hover(): void; ready(): boolean;
  launch(place: number): void; drop(place: number): void; watch(e: Watchable): void; full(): void;
}
export interface Home {
  readonly el: HTMLElement;
  /** The place chosen on the strip. */
  place: number;
  /** Medals, best scores, settings and rank as they are now. */
  sync(): void;
  /** Ask the board again. force: something was filed just now. */
  refresh(force?: boolean): void;
  /** The words leave, the flight begins. */
  going(on: boolean): void;
  dare(c: Watchable | null, link: 'fine' | 'outdated' | 'torn'): void;
}
const TIERS: (QualityTier | 'auto')[] = ['auto', 'low', 'medium', 'high', 'ultra'], cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** Rows index.html has room for; its styles show fewer on small screens. */
const ROWS = 5;
/** New crashes turn up by themselves while the screen is open: soon after the first look, then now and then, ms. */
const SOON = 4000, AGAIN = 21_000, /** Nobody has answered by then: the own best and the goals are known without him. */ PATIENCE = 1100;

export function createHome(d: Deps): Home {
  const root = document.getElementById('home') as HTMLFormElement, q = <E extends HTMLElement>(s: string) => root.querySelector<E>(s)!, flags = window as unknown as { __home?: boolean; __go?: number }; flags.__home = true;
  const launch = q<HTMLButtonElement>('.launch'), drop = q<HTMLButtonElement>('.drop'), to = q('.to'), line = q('.line'), premise = [...line.childNodes], set = q('.set'), board = q('.board'), title = q('.board h2').firstChild!, list = q('.board ol'), radios = [...root.querySelectorAll<HTMLInputElement>('.places input')];
  let rows: Pick<BoardEntry, 'name' | 'score' | 'code' | 'mine'>[] = prefs.seen('top').slice(0, ROWS), asked = 0, /** The board has said something. */ known = false, rank = 0, ranked = 0, /** The dare whose place has been chosen already: after that the choice is the player's. */ dared = '';
  const place = () => +(radios.find((r) => r.checked)?.value ?? FIRST), press = (b: HTMLElement, on: () => void) => { b.addEventListener('click', () => { d.click(); on(); }); b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') d.hover(); }); };
  press(launch, () => d.launch(place())); press(drop, () => d.drop(place())); press(q('.all'), () => d.full());
  for (const r of radios) { r.addEventListener('change', () => { d.hover(); choose(); }); r.addEventListener('dblclick', () => d.launch(place())); }

  // ── Settings: three switches and one line ──
  const row = (name: string, on: () => void) => { const v = el('span'), b = el('button', { type: 'button' }, el('b', {}, name), v); press(b, () => { on(); settings(); }); set.append(b); return { b, v }; };
  const sound = row('Sound', () => d.host.setMuted(!d.host.muted())), graphics = row('Graphics', () => { const t = d.host.tier(); d.host.setTier(TIERS[(TIERS.indexOf(t.chosen) + 1) % TIERS.length]); }), flip = row('Stick forward is nose', () => { prefs.invert = !prefs.invert; });
  // for whoever says that it was slow: numbers to paste into a message. The click only copies
  const HERE = 'Nothing is sent', report = row('Copy performance report', () => { const text = d.host.report(); if (!text) { said('Fly first'); return; } void copyText(text).then((ok) => said(ok ? 'Copied' : 'Not allowed here')); }); report.v.textContent = HERE;
  let back = 0; const said = (what: string): void => { report.v.textContent = what; clearTimeout(back); back = window.setTimeout(() => { report.v.textContent = HERE; }, 2600); };
  const settings = () => {
    let t: ReturnType<GameHost['tier']> | null = null; try { t = d.host.tier(); } catch { /* no engine yet */ }
    sound.v.textContent = d.host.muted() ? 'Off' : 'On'; graphics.v.textContent = !t ? 'Auto' : t.chosen === 'auto' ? `Auto (${cap(t.actual)})` : cap(t.chosen); graphics.b.disabled = !t; flip.v.textContent = prefs.invert ? 'Down' : 'Up';
  };
  const box = q<HTMLDetailsElement>('details'); box.addEventListener('toggle', () => { if (box.open) settings(); }); document.addEventListener('pointerdown', (e) => { if (box.open && !box.contains(e.target as Node)) box.open = false; });

  // ── Where to ──
  const choose = () => {
    const n = place(), p = placeInfo(n), been = prefs.visited().includes(n), best = prefs.best(n), goal = p?.medals.findIndex((m) => m > (best?.score ?? 0)) ?? -1; drop.hidden = !been;
    to.replaceChildren(el('b', {}, `To ${p?.name ?? 'anywhere'}.`), ` ${best && p ? (goal < 0 ? 'Gold already. More is allowed.' : `${moneyWords(p.medals[goal] - best.score)} to ${['bronze', 'silver', 'gold'][goal]}.`) : p?.hint ?? ''}`);
    radios.find((r) => r.checked)?.closest('label')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); if (rows.length < 3) draw();
  };
  const medals = () => { for (const r of radios) { const n = +r.value, m = prefs.medal(n), best = prefs.best(n), box = r.closest('label')!; box.querySelectorAll('.m i').forEach((i, k) => { i.className = k < m ? 'bsg'[k] : ''; }); const w = box.querySelector('.w'), p = placeInfo(n); if (w && p) w.textContent = best ? `Your best ${insured(best.score)}` : `Insured for ${insured(p.worth)}`; } };

  // ── The most expensive so far ──
  const draw = () => {
    const own = prefs.own('top'), shown = rows.slice(0, ROWS), listed = own && shown.some((e) => e.mine && e.score === own.score), me = own && !listed ? { ...own, name: d.host.name() || 'You', mine: true } : null;
    const at = me ? shown.findIndex((e) => e.score < me.score) : -1; if (me && at >= 0) { shown.splice(at, 0, me); shown.length = Math.min(shown.length, ROWS); } // not filed, but it belongs here
    const line = (n: string, e: Watchable & { mine?: boolean }, cls = '') => { const b = el('button', { type: 'button', 'aria-label': `${n}. ${safeName(e.name)}, ${tally(e.score)}. Watch the replay` }, el('span', { class: 'r' }, n), el('span', { class: 'n' }, safeName(e.name)), el('b', {}, tally(e.score))); press(b, () => d.watch({ code: e.code, name: safeName(e.name), score: e.score })); return el('li', { class: cls || (e.mine ? 'mine' : undefined) }, b); };
    const out = shown.map((e, i) => line(String(i + 1), e, e === me ? 'mine you' : '')), p = placeInfo(place()), best = prefs.best(place())?.score ?? 0; title.textContent = shown.length || own ? 'Most expensive so far' : known ? 'No claims yet' : 'What there is to win';
    if (me && at < 0) { out.length = Math.min(out.length, ROWS - 1); out.push(line(ranked === me.score && rank ? (rank > 100 ? '+' : commas(rank)) : '-', me, 'mine you')); }
    if (p && out.length < 3) p.medals.forEach((m, i) => out.push(el('li', { class: 'goal' }, el('p', { class: best >= m ? 'won' : undefined }, el('i', { class: 'bsg'[i] }), el('span', { class: 'n' }, `${['Bronze', 'Silver', 'Gold'][i]}${i ? '' : ` in ${p.name}`}`), el('b', {}, insured(m)))))); // a young season: what there is to win, instead of empty rows
    list.replaceChildren(...out); if (out.length && (known || shown.length || asked)) board.classList.remove('blank');
    if (own && ranked !== own.score && known) { const s = own.score; d.host.board.rank(s).then((n) => { rank = n; ranked = s; draw(); }, () => undefined); }
  };
  const refresh = (force = false) => { if (!force && Date.now() - asked < 15_000) return; void d.host.board.top(ROWS).then((r) => { rows = r.slice(0, ROWS); asked = Date.now(); known = true; prefs.see('top', r); draw(); }, () => { asked ||= 1; draw(); }); };
  const again = () => { if (!root.classList.contains('away') && !document.hidden) refresh(true); setTimeout(again, AGAIN); }; setTimeout(again, SOON); setTimeout(() => { asked ||= 1; draw(); }, PATIENCE);

  /** No card at work: hardware acceleration is off, or its driver is on the browser's black list. (Our own robots know.) */
  const slow = !navigator.webdriver && /swiftshader|llvmpipe|softpipe|basic render|software/i.test((window as { __card?: string }).__card ?? '');
  const home: Home = {
    el: root,
    get place() { return place(); }, set place(n) { const r = radios.find((x) => +x.value === n); if (r) { r.checked = true; choose(); } },
    sync() { medals(); choose(); settings(); draw(); },
    refresh,
    going(on) { root.classList.toggle('going', on); if (on) box.open = false; },
    dare(c, link) {
      if (!c) { line.replaceChildren(...premise, ...(link === 'torn' ? [el('small', {}, 'The link you followed arrived in pieces.')] : slow ? [el('small', {}, 'This browser draws without your graphics card. Switch on hardware acceleration in its settings, or enjoy the slide show.')] : [])); return; }
      const where = isDoom(c.score) ? 0 : peek(c.code)?.place ?? 0, at = inPlace(where); if (c.code !== dared && link === 'fine' && placeInfo(where)) home.place = where; dared = c.code; // LAUNCH leads to where it happened
      line.replaceChildren(`${safeName(c.name)} ${isDoom(c.score) ? 'ended the world in' : 'did'} `, el('b', {}, tally(c.score)), `${at && ` ${at}`}. Beat it.`);
      if (link === 'outdated') { line.append(el('small', {}, 'That was under older laws of physics. It cannot be shown again.')); return; }
      const b = el('button', { type: 'button' }, 'Watch how it happened'); press(b, () => d.watch(c)); line.append(b);
    },
  };
  addEventListener('rud:stored', () => home.sync()); addEventListener('rud:board', () => { if (!root.classList.contains('away')) refresh(true); }); // another tab has flown; somebody has just filed a record
  home.sync(); return home;
}
