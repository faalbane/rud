import './styles.css';
import type { GameHost, RunSummary, ScreenId, Screens } from '../contracts.ts';
import type { BoardEntry, QualityTier } from '../types.ts';
import { GAME } from '../config.ts';
import { isDoom } from '../sim/score.ts';
import { el } from './dom.ts';
import { NAME_MAX, ago, commas, gapText, isRude, money, rankFor, safeName, tally, tidyName } from './format.ts';
import { pad } from './input.ts';
import { inkGrit, invoiceModel, invoicePaper } from './invoice.ts';
import { canShareFiles, copyText, download, fileStem, postToX, renderShareImage, shareFile, shareUrl } from './share.ts';

type Challenge = { name: string; score: number; code: string };
type Sfx = 'hover' | 'click' | 'stamp' | 'tick' | 'cash' | 'record' | 'print';
/** Screens know nothing about audio: the game listens for this and calls AudioEngine.ui(detail). */
const sfx = (s: Sfx) => { dispatchEvent(new CustomEvent<Sfx>('rud:ui', { detail: s })); };

const svg = (d: string, stroke = false) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); p.setAttribute(stroke ? 'stroke' : 'fill', 'currentColor'); if (stroke) { p.setAttribute('fill', 'none'); p.setAttribute('stroke-width', '3'); } s.append(p); return s; };
const xMark = () => { const s = svg('M14.2 10.3 22.4 1h-2l-7.1 8L7.7 1H1l8.6 12.3L1 23h2l7.5-8.6 6 8.6H23l-8.8-12.7Zm-2.7 3-.9-1.2L3.7 2.4h3l5.6 7.8.9 1.2 7.2 10.1h-3l-5.9-8.2Z'); s.setAttribute('class', 'xmark'); return s; };
const lockup = (tag: 'h1' | 'div' = 'div') => el(tag, { class: 'lockup', role: tag === 'div' ? 'img' : undefined, 'aria-label': GAME.TITLE }, el('span', {}, 'R.'), el('span', {}, 'U.'), el('span', { class: 'd' }, 'D.'));
const TIERS: (QualityTier | 'auto')[] = ['auto', 'low', 'medium', 'high', 'ultra'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function createScreens(root: HTMLElement, host: GameHost): Screens {
  const ui = el('div', { class: 'rud-ui' }), S = new Map<ScreenId, HTMLElement>();
  let current: ScreenId = 'none', back: ScreenId = 'menu', shownAt = 0, summary: RunSummary | null = null, challenge: Challenge | null = null, entry: BoardEntry | null = null, stampTimer = 0;
  root.append(ui);
  const screen = (id: ScreenId, cls: string, ...kids: Node[]) => { const s = el('section', { class: `scr scr-${id} ${cls}` }, ...kids); s.inert = true; S.set(id, s); ui.append(s); return s; };
  const btn = (cls: string, on: () => void, ...kids: (Node | string | null | false)[]) => el('button', { type: 'button', class: cls, onclick: () => { sfx('click'); on(); }, onpointerenter: ((e: PointerEvent) => { if (e.pointerType === 'mouse') sfx('hover'); }) as EventListener }, ...kids);
  const toastBox = el('div', { class: 'toast', role: 'status' }); let toastTimer = 0;
  const toast = (t: string) => { toastBox.textContent = t; toastBox.classList.add('on'); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => toastBox.classList.remove('on'), 3600); };

  // ── Boot ──
  const bootNum = el('span', {}, '0'), bootBar = el('i'), bootLabel = el('p', { role: 'status' }, 'Fuelling');
  const boot = screen('boot', '', lockup(), el('div', { class: 'boot-in' }, el('div', { class: 'num' }, bootNum, el('small', {}, '% ready')), el('div', { class: 'hair' }, bootBar), bootLabel));

  // ── Menu ──
  const chal = el('div', { class: 'challenge', hidden: true }), premise = el('p', { class: 'premise' }, 'Fall from orbit. Hit something expensive.', el('br'), 'Receive an itemised invoice.'), best = el('span', { class: 'best' }), podium = el('div', { class: 'podium', hidden: true });
  const soundBtn = btn('txt', () => { host.setMuted(!host.muted()); syncMenu(); }), tierBtn = btn('txt', () => { host.setTier(TIERS[(TIERS.indexOf(host.tier().chosen) + 1) % TIERS.length]); syncMenu(); });
  const key = (k: string) => el('span', { class: 'key' }, k), hint = (k: string, t: string) => el('span', {}, key(k), ` ${t}`);
  const launch = btn('slab launch', () => host.start(), 'Launch');
  screen('menu', '',
    el('div', { class: 'menu-main' }, lockup('h1'), el('p', { class: 'subtitle' }, GAME.SUBTITLE), premise, chal,
      el('div', { class: 'launch-row' }, launch, el('span', { class: 'press' }, 'Press', key('Space'))),
      el('p', { class: 'howto' }, el('span', { class: 'k' }, key('W A S D'), ' Steer'), el('span', { class: 'k' }, key('Space'), ' Burn. After impact: detonate.'), el('span', { class: 't' }, 'Left thumb: steer'), el('span', { class: 't' }, 'Right thumb: burn, then boom'))),
    podium,
    el('div', { class: 'menu-bar' }, best, btn('txt', () => go('board'), 'Leaderboard'), soundBtn, tierBtn,
      el('div', { class: 'credits' }, el('a', { href: GAME.GITHUB_URL, target: '_blank', rel: 'noopener' }, 'Made by Frank Albanese'), el('a', { href: GAME.COFFEE_URL, target: '_blank', rel: 'noopener' }, 'Buy me a coffee'))));
  const syncMenu = () => {
    const t = host.tier(), m = host.muted(); soundBtn.replaceChildren(el('b', {}, 'Sound '), m ? 'Off' : 'On'); soundBtn.setAttribute('aria-pressed', String(!m));
    tierBtn.replaceChildren(el('b', {}, 'Graphics '), t.chosen === 'auto' ? `Auto (${t.actual})` : cap(t.chosen)); best.replaceChildren(); if (host.best() > 0) best.append(el('small', {}, 'YOUR BEST'), tally(host.best()));
    chal.hidden = !challenge; premise.hidden = !!challenge; if (challenge) { const c = challenge; chal.replaceChildren(el('div', {}, `${safeName(c.name)} ${isDoom(c.score) ? 'ended the world in' : 'did'} `, el('b', {}, tally(c.score)), el('span', { class: 'dot' }, '. '), 'Beat it.'), btn('txt', () => host.watch(c), 'Watch how it happened')); }
  };
  const fillPodium = () => { host.board.top(3).then((l) => { podium.hidden = !l.length; podium.replaceChildren(el('h3', {}, 'Most expensive pilots'), ...l.slice(0, 3).map((e) => { const b = btn('', () => host.watch(e), safeName(e.name), el('i', {}, money(e.score))); b.setAttribute('aria-label', `Watch ${safeName(e.name)}, ${money(e.score)}`); return b; })); }).catch(() => { podium.hidden = true; }); };

  // ── Invoice ──
  const invoice = screen('invoice', '');
  const again = () => { if (summary && !summary.mine) host.start(); else host.retry(); };
  const saveImage = async () => {
    if (!summary) return; const s = summary; toast('Developing the evidence…');
    try { const b = await renderShareImage(s), f = new File([b], `${fileStem(s)}.png`, { type: 'image/png' }); if (matchMedia('(pointer: coarse)').matches && await shareFile(f, s)) return; download(b, f.name); toast('Image saved. Attach it to your post.'); } catch { toast('The image did not develop. Try a screenshot.'); }
  };
  const buildInvoice = (s: RunSummary) => {
    const short = innerHeight < 760, phone = innerWidth < innerHeight, m = invoiceModel(s, phone ? 7 : short ? 7 : 9), r = m.rank, who = safeName(s.name);
    const rival = s.mine && challenge && challenge.code !== s.code ? challenge : null, gap = rival ? s.total - rival.score : 0, gold = s.mine && (rival ? gap > 0 : s.isBest);
    const flag = el('p', { class: gold ? 'flag gold' : 'flag' }, !s.mine ? `Filed by ${who}` : rival ? (gap > 0 ? `You beat ${safeName(rival.name)} by ${gapText(s.total, rival.score)}` : `${safeName(rival.name)} still leads by ${gapText(s.total, rival.score)}`) : s.isBest ? 'New personal best' : host.best() > s.total ? `Your best: ${tally(host.best())}` : 'Claim assessed');
    const side = el('div', { class: 'inv-side' }, flag, el('h2', { class: `rank${r.title.length > 22 ? ' long' : ''}` }, r.title), el('p', { class: 'quip' }, r.quip),
      el('div', { class: 'acts' }, btn('slab big dock', again, s.mine ? 'Retry' : 'Beat this', el('kbd', {}, s.mine ? 'R' : 'Space')),
        btn('slab white dock', () => { postToX(s); toast('Posts with the clip attached do better. Save it, then drop it in.'); }, 'Post to', xMark()), btn('slab line clip', () => go('clip'), 'Save clip')),
      el('div', { class: 'links' }, btn('txt', async () => toast(await copyText(shareUrl(s.code)) ? 'Challenge link copied. Send it to someone competitive.' : shareUrl(s.code)), 'Copy challenge link'), btn('txt', () => void saveImage(), 'Save image'), btn('txt', () => go('board'), 'Leaderboard'), btn('txt', () => host.menu(), 'Menu')),
      s.mine && s.total > 0 ? submitForm(s) : null);
    [...side.children].forEach((c, i) => (c as HTMLElement).style.setProperty('--i', String(i)));
    invoice.replaceChildren(el('div', { class: 'inv-wrap' }, el('div', { class: 'inv-slot' }, invoicePaper(m)), side), el('div', { class: 'inv-shade' })); invoice.scrollTop = 0;
    invoice.classList.remove('printing'); void invoice.offsetWidth; invoice.classList.add('printing'); sfx('print'); clearTimeout(stampTimer); stampTimer = window.setTimeout(() => { if (current === 'invoice') sfx(s.isBest ? 'record' : 'stamp'); }, 1600);
  };
  const submitForm = (s: RunSummary) => {
    const input = el('input', { id: 'rud-name', type: 'text', maxlength: NAME_MAX, autocomplete: 'nickname', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'YOUR NAME', enterkeyhint: 'send' }), label = el('label', { for: 'rud-name' }, 'File this on the public leaderboard'), msg = el('p', { class: 'msg', role: 'status' }), send = el('button', { type: 'submit', class: 'slab' }, 'Submit');
    input.value = tidyName(host.name()); const say = (t: string, c = '') => { msg.textContent = t; msg.className = `msg ${c}`; };
    host.board.rank(s.total).then((n) => { if (n > 0 && !send.disabled) label.textContent = isDoom(s.total) ? `This would be the #${commas(n)} fastest end of the world. Put a name on it.` : `This would be #${commas(n)} worldwide. Put a name on it.`; }).catch(() => undefined);
    input.addEventListener('input', () => { const t = tidyName(input.value); if (t !== input.value) input.value = t; say(''); });
    return el('form', { class: 'submit', onsubmit: async (e: Event) => {
      e.preventDefault(); const name = tidyName(input.value).trim(); sfx('click');
      if (!name) { say('A name, please. It does not have to be yours.', 'bad'); input.focus(); return; } if (isRude(name)) { say('Compliance has rejected that name.', 'bad'); input.focus(); return; }
      host.setName(name); input.value = name; input.blur(); send.disabled = input.disabled = true; say('Filing with the authorities…');
      try {
        const r = await host.board.submit({ ...s.replay, name }, s.code); if (!r.ok) throw new Error('rejected');
        const n = await host.board.rank(s.total).catch(() => 0); s.name = name; sfx('cash'); say(`Filed${n ? `. You are #${commas(n)} worldwide` : ''}. The referee re-flies it before it is official.`, 'good'); send.textContent = 'Filed';
      } catch { send.disabled = input.disabled = false; say('The claims department did not pick up. Try again.', 'bad'); }
    } }, label, el('div', {}, input, send), msg);
  };

  // ── Leaderboard ──
  const list = el('ol', { class: 'board-list', tabindex: '-1' }), sub = el('p', { class: 'board-sub' });
  type Board = 'top' | 'doom' | 'recent'; let loadId = 0;
  const tabs = { top: btn('', () => loadBoard('top'), 'Damage'), doom: btn('', () => loadBoard('doom'), 'Total Loss'), recent: btn('', () => loadBoard('recent'), 'Just in') };
  const SUBS: Record<Board, string> = { top: 'Ranked by invoice.', doom: 'For ending the entire world. Ranked by time. Only a handful of ways are known.', recent: 'Fresh wreckage, newest first.' };
  screen('board', '', el('div', { class: 'board-in' }, el('div', { class: 'board-top' }, el('h2', {}, 'Leaderboard'), el('div', { class: 'tabs', role: 'tablist' }, ...Object.values(tabs)), btn('txt', () => leave(), 'Close', ' ', key('Esc'))), sub, list));
  for (const t of Object.values(tabs)) t.setAttribute('role', 'tab');
  const note = (title: string, body: string, ...kids: Node[]) => list.replaceChildren(el('li', { class: 'board-note' }, el('b', {}, title), body, el('br'), ...kids));
  const loadBoard = async (kind: Board) => {
    const id = ++loadId; for (const [k, t] of Object.entries(tabs)) t.setAttribute('aria-selected', String(k === kind)); sub.textContent = SUBS[kind]; list.scrollTop = 0; list.setAttribute('aria-busy', 'true');
    list.replaceChildren(...Array.from({ length: 8 }, (_, i) => { const g = el('li', { class: 'b-row ghost' }, el('span'), el('i'), el('i'), el('span')); g.style.setProperty('--n', String(i)); return g; }));
    try {
      const rows = await (kind === 'recent' ? host.board.recent(50) : host.board[kind](100)); if (id !== loadId) return;
      if (!rows.length && kind === 'doom' && navigator.onLine !== false) { note('The world is still here', 'Nobody has managed to end it yet. It can be done. We checked, and we are not happy about it.', btn('slab', () => host.start(), 'Launch')); return; }
      if (!rows.length) { note(navigator.onLine === false ? 'No signal' : 'No claims on file', navigator.onLine === false ? 'You appear to be offline. The damage still counts.' : 'Nobody has wrecked this city yet. That seems fixable.', btn('slab', () => host.start(), 'Launch')); return; }
      list.replaceChildren(...rows.map((e, i) => {
        const name = safeName(e.name), nm = el('span', { class: 'b-name' }, name); if (e.verified) { const v = svg('M2 13l7 7L22 4', true); v.removeAttribute('aria-hidden'); v.setAttribute('role', 'img'); v.setAttribute('aria-label', 'Verified by re-flight'); nm.append(v); }
        const w = btn('slab line', () => host.watch(e), el('i', { class: 'play' }), el('span', {}, 'Watch')); w.setAttribute('aria-label', `Watch ${name}`);
        return el('li', { class: `b-row${e.mine ? ' mine' : ''}` }, el('span', { class: 'b-rank' }, kind === 'recent' ? '' : String(i + 1)), nm, el('span', { class: 'b-place' }, isDoom(e.score) ? 'Location classified' : e.place ?? (e.verified ? '' : 'Awaiting referee')), el('span', { class: 'b-score' }, tally(e.score)), el('span', { class: 'b-age' }, ago(e.at)), w);
      })); if (kind !== 'recent') list.querySelector('.mine')?.scrollIntoView({ block: 'nearest' });
    } catch { if (id === loadId) note('No answer', 'The claims department is not picking up.', btn('slab', () => void loadBoard(kind), 'Redial')); } finally { if (id === loadId) list.removeAttribute('aria-busy'); }
  };

  // ── Clip ──
  const clip = screen('clip', ''), clipIn = el('div', { class: 'clip-in' }); clip.append(clipIn); let format: 'wide' | 'tall' = 'wide', job: AbortController | null = null, videoUrl = ''; const done = new Map<string, Blob>();
  const clipKey = () => `${format}|${summary?.code}`;
  const clipPick = () => {
    const opt = (f: 'wide' | 'tall', size: string, t: string) => { const b = btn(f, () => { format = f; clipPick(); }, el('i', {}, size), t); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(format === f)); return b; };
    clipIn.replaceChildren(el('h2', {}, 'Save the evidence'), el('p', {}, 'We re-fly your crash and film it frame by frame, with sound.'), el('div', { class: 'formats', role: 'radiogroup', 'aria-label': 'Clip format' }, opt('wide', '16:9', 'Wide'), opt('tall', '9:16', 'Tall')), el('div', { class: 'clip-acts' }, btn('slab', () => void render(), 'Film it'), btn('slab line', () => leave(), 'Back')));
  };
  const render = async () => {
    if (!summary) return; const s = summary, k = clipKey(), have = done.get(k); if (have) { clipDone(s, have); return; }
    const num = el('span', {}, '0'), bar = el('i'), eta = el('p', { role: 'status' }, 'Setting up the cameras. Keep this tab in front.'), t0 = performance.now(), ctl = (job = new AbortController());
    clipIn.replaceChildren(el('h2', {}, 'Filming'), el('div', { class: 'clip-go' }, el('div', { class: 'num' }, num, el('small', {}, ' %')), el('div', { class: 'hair' }, bar), eta, btn('slab line', () => { ctl.abort(); clipPick(); }, 'Cancel')));
    try {
      const b = await host.makeClip({ code: s.code, name: s.name, format, signal: ctl.signal, onProgress(p) { num.textContent = String(Math.round(p * 100)); bar.style.transform = `scaleX(${p})`; const left = (performance.now() - t0) / 1000 * (1 - p) / Math.max(p, 0.001); if (p > 0.06) eta.textContent = left > 90 ? `About ${Math.round(left / 60)} minutes left. Keep this tab in front.` : `${left < 1.5 ? 'One second' : `About ${Math.round(left)} seconds`} left. Keep this tab in front.`; } });
      if (ctl.signal.aborted) return; done.set(k, b); sfx('cash'); clipDone(s, b);
    } catch (e) { if (ctl.signal.aborted) return; console.warn('[clip]', e); clipIn.replaceChildren(el('h2', {}, 'Camera destroyed'), el('p', {}, 'This browser could not encode the video. The image still works, and so does a screen recording.'), el('div', { class: 'clip-acts' }, btn('slab', () => void saveImage(), 'Save image'), btn('slab line', () => clipPick(), 'Try again'), btn('slab line', () => leave(), 'Back'))); } finally { if (job === ctl) job = null; }
  };
  const clipDone = (s: RunSummary, b: Blob) => {
    const notes = (b as Blob & { notes?: readonly string[] }).notes ?? [], quiet = notes.includes('silent') ? 'This browser left the sound out. ' : '';
    URL.revokeObjectURL(videoUrl); videoUrl = URL.createObjectURL(b); const ext = b.type.includes('webm') ? 'webm' : 'mp4', f = new File([b], `${fileStem(s)}.${ext}`, { type: b.type || 'video/mp4' }), native = canShareFiles(f) && matchMedia('(pointer: coarse)').matches;
    const v = el('video', { src: videoUrl, controls: true, loop: true, muted: true, autoplay: true, playsinline: true, 'aria-label': 'Your clip' }); v.muted = true; const save = () => { download(b, f.name); };
    clipIn.replaceChildren(el('h2', {}, 'Got it on film'), el('p', {}, tally(s.total), el('br'), rankFor(s.total).title), v, el('div', { class: 'clip-acts' }, native ? btn('slab', async () => { if (!await shareFile(f, s)) save(); }, 'Share') : btn('slab', save, 'Download'), btn('slab white', () => { if (!native) save(); postToX(s); }, 'Post to', xMark()), native ? btn('slab line', save, 'Download') : null, btn('slab line', () => leave(), 'Back')),
      el('p', { class: 'fine' }, quiet + (notes.includes('webm') ? 'This browser can only film WebM, which X does not take. Current Chrome, Edge or Safari will give you an MP4.' : native ? 'Share sends the video straight to the app you pick.' : 'X cannot take the video from a link. The file downloads, X opens: drag the file into the post.')));
  };

  // ── Run & replay ──
  const menuBtn = btn('icon', () => host.menu(), svg('M4 4l16 16M20 4L4 20', true)); menuBtn.setAttribute('aria-label', 'Quit to menu'); screen('run', 'pass', menuBtn);
  const who = el('div', { class: 'who' }); screen('replay', 'pass', el('div', { class: 'replay-bar' }, who, el('div', { class: 'row' }, btn('slab line', () => host.menu(), 'Exit'), btn('slab', () => host.start(), 'Beat it'))));
  ui.append(toastBox);

  const leave = () => { job?.abort(); job = null; go(current === 'clip' ? (summary ? 'invoice' : 'menu') : back === 'invoice' && summary ? 'invoice' : 'menu'); };
  const go = (id: ScreenId) => api.show(id);
  const setTouch = (t: boolean) => ui.classList.toggle('touch', t); setTouch(matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches); addEventListener('pointerdown', (e) => setTouch(e.pointerType === 'touch'), true);
  ui.style.setProperty('--grit', `url(${inkGrit().toDataURL()})`);

  // While a full screen is up the keyboard belongs to it: capture phase, so Input never sees these keys.
  addEventListener('keydown', (e) => {
    if (current === 'run' || current === 'replay' || current === 'none' || current === 'boot' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target instanceof Element ? e.target : null; e.stopImmediatePropagation();
    if (t instanceof HTMLInputElement) { if (e.code === 'Escape') t.blur(); return; }
    const onControl = !!t?.closest('button,a,video') && ui.contains(t), go2 = e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter';
    if (go2 && !onControl) e.preventDefault(); if (e.repeat) return;
    if (e.code === 'Escape') { if (current === 'invoice') host.menu(); else if (current !== 'menu') leave(); return; }
    if (e.code === 'KeyM') { host.setMuted(!host.muted()); syncMenu(); return; }
    // Someone hammering SPACE through the tally must still get to see the invoice.
    if (current === 'menu') { if (go2 && !onControl) { sfx('click'); host.start(); } else if (e.code === 'KeyL') go('board'); }
    else if (current === 'invoice' && performance.now() - shownAt > 900 && (e.code === 'KeyR' || (go2 && !onControl))) { sfx('click'); again(); }
  }, true);

  const api: Screens = {
    get current() { return current; },
    show(id, data) {
      const fresh = !!data?.summary && data.summary !== summary; if (data?.summary) summary = data.summary; if (data && 'challenge' in data) challenge = data.challenge ?? null; if (data?.entry) entry = data.entry;
      if (id === 'board' && (current === 'menu' || current === 'invoice')) back = current;
      if (id === 'invoice' && !summary) id = 'menu';
      if (id === 'invoice' && fresh) { back = 'invoice'; done.clear(); buildInvoice(summary!); } else if (id === 'invoice') invoice.classList.remove('printing');
      if (id === 'menu') { back = 'menu'; syncMenu(); fillPodium(); } if (id === 'board') void loadBoard(current === 'invoice' && summary && isDoom(summary.total) ? 'doom' : 'top');
      if (id === 'clip') { format = innerHeight > innerWidth ? 'tall' : 'wide'; if (done.has(clipKey()) && summary) clipDone(summary, done.get(clipKey())!); else clipPick(); } else if (current === 'clip') clipIn.replaceChildren();
      if (id === 'replay') { const e = entry ?? challenge; who.replaceChildren(...(e ? [`Replay: ${safeName(e.name)}`, el('b', {}, tally(e.score))] : ['Replay'])); }
      const a = document.activeElement; if (a instanceof HTMLElement && ui.contains(a)) a.blur(); // a hidden button must not eat the next SPACE
      for (const [k, s] of S) { const on = k === id; s.classList.toggle('on', on); s.inert = !on; s.setAttribute('aria-hidden', String(!on)); }
      if (id !== current) shownAt = performance.now(); current = id; pad.watching = id === 'replay';
    },
    progress(p, label) { bootNum.textContent = String(Math.round(Math.min(1, Math.max(0, p)) * 100)); bootBar.style.transform = `scaleX(${p})`; bootLabel.textContent = label; },
    fatal(message) {
      api.show('boot'); boot.classList.add('dead'); boot.querySelector('.boot-in')!.replaceChildren(el('h2', {}, 'No go for launch'), el('p', { role: 'alert' }, message), btn('slab', () => location.reload(), 'Try again'));
    },
  };
  return api;
}
