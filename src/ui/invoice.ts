import type { RunSummary } from '../contracts.ts';
import type { LedgerItem } from '../types.ts';
import { formatDoom, isDoom } from '../sim/score.ts';
import { placeInfo } from './atlas.ts';
import { compareTotal } from './compare.ts';
import { el } from './dom.ts';
import { COND, MONO, PAINT } from './fonts.ts';
import { MEDALS, SITE, commas, money, multiplierText, publicPlace, rankFor, redact } from './format.ts';
import type { Rank } from './format.ts';

export interface InvoiceRow { label: string; note?: string; qty: number; value: number; }
export interface InvoiceModel {
  claim: string; date: string; holder: string; place: string; /** ', New York', or '' where the place says it all. */ town: string; speed: string; rows: InvoiceRow[]; rest: { count: number; value: number };
  subtotal: number; multiplier: number; total: number; rank: Rank; hash: number;
  /** "2.6× the GDP of Fiji", or ''. */
  scale: string;
}

/** Who writes the remarks: remarks.ts, which comes with the game. The opening screen, where this file lives, has nothing to remark on. */
export const adjuster = {
  remark: (it: Pick<LedgerItem, 'key' | 'label' | 'note'>, _h: number): string | undefined => it.note,
  /** A line that costs nothing. */
  house: (_h: number): readonly [label: string, note?: string] | null => null,
  fine: (_h: number): string => 'Payment due: immediately.',
};
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** What everything on the bill is drawn from: the run, not its code, because that changes with the name on it. The picture for a post has to say what the paper said. */
export const seedOf = (s: Pick<RunSummary, 'total' | 'damage' | 'place' | 'stats'>): number => hash([s.total, s.damage, s.place, s.stats.impactSpeed, s.stats.vehicles, s.stats.props].join('|'));
/** The real-world comparison for a run. */
export const scaleOf = (s: Pick<RunSummary, 'total' | 'damage' | 'place' | 'stats'>): string => (isDoom(s.total) ? 'everything. There was only one' : compareTotal(s.total, seedOf(s) >>> 4).replace(/(\d)x /, '$1× '));
/** The figure at the bottom of the bill. */
const grand = (total: number): string => (isDoom(total) ? 'EVERYTHING' : money(total));
const subtotal = (m: InvoiceModel): string => (isDoom(m.total) ? 'Academic' : money(m.subtotal));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What the public may read. After a total loss that is cars, hot dogs and your own rocket; what happened on the Moon stays there. Brackets survive the marker, because they give nothing away except the tone. */
const HARMLESS = new Set(['b:ship', 'b:pileup', 'b:compound', 'b:cash']), NOTES = ['Redacted', 'Also redacted', 'You know what you did', 'Under seal'];
const secret = (it: LedgerItem, doom: boolean): boolean => (doom ? it.kind !== 'vehicle' && it.kind !== 'prop' && !HARMLESS.has(it.key) : /^m\d|^b:dust/.test(it.key));
const marker = (label: string): string => { const i = label.indexOf(' ('); return i < 0 ? redact(label) : redact(label.slice(0, i)) + (/\d|impact|moon|deliver|returned/i.test(label.slice(i)) ? '' : label.slice(i)); };

/** What the signs say where the rocket came down: miles in the States, kilometres elsewhere. */
const LIMIT: Record<number, string> = { 1: '35', 2: '25', 3: '25', 4: '70', 5: '50 km', 6: '30 km', 7: '40 km' };
function speedOf(v: number, place: number, doom: boolean): string {
  const z = doom ? '' : LIMIT[place]; if (!z) return `${commas(v)} m/s (${commas(v * 2.23694)} mph)`;
  return z.endsWith('km') ? `${commas(v * 3.6)} km/h in a ${z.slice(0, 2)} zone` : `${commas(v * 2.23694)} mph in a ${z} zone`;
}

/** (toLocaleDateString first loads a calendar of all the world, 10 ms on a phone, in the picture in which the bill appears.) */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Same labels are billed together; the big tickets come first, then a couple of rows that are there purely to hurt. */
export function invoiceModel(s: RunSummary, maxRows = 9, date = new Date()): InvoiceModel {
  type Row = InvoiceRow & { /** How much its remark is worth: the paper has no room for all of them. */ grade: number };
  const groups = new Map<string, Row>(), doom = isDoom(s.total), h = seedOf(s); let sealed = 0;
  for (const was of s.ledger) {
    const it = secret(was, doom) ? { ...was, label: marker(was.label), note: was.value > 5e7 ? NOTES[sealed++ % NOTES.length] : undefined } : { ...was, label: was.key === 'b:compound' ? was.label.replace('totalled twice', 'wrecks') : was.label, note: adjuster.remark(was, h) };
    const g = groups.get(it.label); if (g) { g.qty++; g.value += it.value; g.note ??= it.note; continue; }
    groups.set(it.label, { label: it.label, note: it.note, qty: 1, value: it.value, grade: HARMLESS.has(was.key) || was.key === 'b:chain' ? 2 : was.note ? 3 : 1 });
  }
  const all = [...groups.values()].sort((a, b) => b.value - a.value), jokes = Math.min(Math.floor(maxRows / (doom ? 2 : 3)), Math.max(0, all.length - maxRows + 2)), top = all.slice(0, maxRows - jokes), small = all.slice(maxRows - jokes).filter((r) => r.value < 5e6);
  /** Some of them, others for every run: rather one with a remark than one without. */
  const some = (from: Row[], n: number) => from.map((r) => ({ r, k: (hash(r.label + h) % 100) + (r.note ? 45 : 0) })).sort((a, b) => b.k - a.k).slice(0, n).map((x) => x.r);
  const kerb = small.filter((r) => r.value < 5000 * r.qty && r.label.includes('(')), odd = small.filter((r) => !kerb.includes(r) && (r.note || r.label.includes('('))), free = !doom && jokes && h % 5 < 3 ? adjuster.house(h) : null, last: Row[] = free ? [{ label: free[0], note: free[1], qty: 1, value: 0, grade: 4 }] : some(kerb, doom ? jokes : Math.min(1, jokes));
  const silly = [...some(odd, jokes - last.length), ...last]; for (const r of silly) r.grade = 4;
  const rows = [...top, ...silly].sort((a, b) => b.value - a.value), left = all.filter((r) => !rows.includes(r)); // as many remarks as the paper has room for, the ones everybody has seen go first
  const noted = rows.filter((r) => r.note).sort((a, b) => b.grade - a.grade || b.value - a.value); for (const r of noted.slice(Math.ceil(maxRows * 0.6))) r.note = undefined;
  const hex = h.toString(16).toUpperCase().padStart(8, '0'), v = s.stats.impactSpeed, at = cap(publicPlace(s.stats.impactPlace || 'Unknown')), town = placeInfo(s.place)?.name;
  return {
    claim: `RUD-${hex.slice(0, 4)}-${hex.slice(4)}`, date: `${MONTHS[date.getMonth()]} ${String(date.getDate()).padStart(2, '0')}, ${date.getFullYear()}`,
    holder: /^(ANON)?$/.test(s.name.trim()) ? 'Uninsured driver' : s.name.trim(), place: doom ? 'Classified' : at, town: doom || !town || at.includes(town) || at.length + town.length > 30 ? '' : `, ${town}`, speed: speedOf(v, s.place, doom),
    rows, rest: { count: left.reduce((n, r) => n + r.qty, 0), value: Math.max(0, s.damage - rows.reduce((n, r) => n + r.value, 0)) },
    subtotal: s.damage, multiplier: s.multiplier, total: s.total, rank: rankFor(s.total), hash: h, scale: scaleOf(s),
  };
}

/** Bars for the barcode, derived from the claim so every invoice has its own. */
const bars = (h: number): number[] => { const out: number[] = []; let x = h || 1; for (let i = 0; i < 46; i++) { x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0; x ^= x << 5; x >>>= 0; out.push(1 + (x % 3)); } return out; };

const FACTS = (m: InvoiceModel): [string, string, string?][] => [
  ['Policyholder', m.holder], ['Vehicle', 'Orbital rocket (1), used'], ['Cause of loss', 'Rapid Unscheduled Disassembly'], ['Point of impact', m.place, m.town], ['Impact speed', m.speed],
];

/** Long stamps are set in two lines, split near the middle. */
const stampLines = (s: string): string[] => { if (s.length <= 10) return [s]; const mid = s.length / 2, at = [...s.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]; return [s.slice(0, at), s.slice(at + 1)]; };

/** What the player has earned with it, as a second stamp. */
export interface Seal { tier: 0 | 1 | 2 | 3; place: string; }
const METAL = ['', '#94541f', '#5d6b7c', '#a87400'] as const;

/** Round the paper, for its shadow. */
const RIM = 34, TOOTH = 9;
/** The sheet itself, torn at both ends, with its shadow: a picture behind the type. Painted by the processor, once per size. */
function paintSheet(sheet: HTMLCanvasElement, w: number, h: number): void {
  const k = Math.min(2, Math.max(1, devicePixelRatio)), W = Math.ceil((w + RIM * 2) * k), H = Math.ceil((h + RIM * 2) * k); if (!w || (sheet.width === W && sheet.height === H)) return;
  sheet.width = W; sheet.height = H; const c = sheet.getContext('2d', PAINT)!, n = Math.round(w / TOOTH), t = w / n; c.scale(k, k); c.translate(RIM, RIM);
  c.beginPath(); c.moveTo(0, t / 2); for (let i = 0; i < n; i++) { c.lineTo((i + 0.5) * t, 0); c.lineTo((i + 1) * t, t / 2); } c.lineTo(w, h - t / 2); for (let i = n; i > 0; i--) { c.lineTo((i - 0.5) * t, h); c.lineTo((i - 1) * t, h - t / 2); } c.closePath();
  c.shadowColor = 'rgba(3,12,28,.55)'; c.shadowBlur = 26 * k; c.shadowOffsetY = 13 * k; c.fillStyle = '#f3eee2'; c.fill(); c.shadowColor = 'transparent';
  const g = c.createLinearGradient(0, 0, w, h * 0.5); g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(110,88,52,.1)'); c.fillStyle = g; c.fill();
}
/** Ink that falls onto the paper: a picture, twice as large as it is shown, so that it moves by transform alone. */
const inked = (c: HTMLCanvasElement, cls: string, label: string): HTMLCanvasElement => { c.className = cls; c.setAttribute('role', 'img'); c.setAttribute('aria-label', label); c.style.setProperty('--w', `${c.width / 2}px`); return c; };

const ink = (s: string) => s.split(/(█+)/).filter(Boolean).map((p) => (p[0] === '█' ? el('span', { class: 'inv-bar', role: 'img', 'aria-label': 'redacted', style: `width:${p.length * 0.6}em` }) : p));
const billRow = (r: InvoiceRow) => el('li', { class: 'inv-row' }, el('span', { class: 'inv-item' }, r.qty > 1 ? el('b', {}, `${commas(r.qty)}× `) : null, ...ink(r.label)), el('span', { class: 'inv-dots', 'aria-hidden': true }), el('span', { class: 'inv-amt' }, money(r.value)), r.note ? el('small', {}, r.note) : null);
const billRows = (m: InvoiceModel): HTMLElement[] => [...m.rows, ...(m.rest.count ? [{ label: `Miscellaneous (${commas(m.rest.count)} ${m.rest.count === 1 ? 'item' : 'items'})`, qty: 1, value: m.rest.value }] : [])].map(billRow);
/** The same bill with fewer rows: small screens. */
export const rebill = (paper: HTMLElement, m: InvoiceModel): void => paper.querySelector('.inv-rows')!.replaceChildren(...billRows(m));

/** The paper itself. Purely presentational: animation classes are applied by the invoice screen. Plain type on pictures, nothing the graphics card has to learn first. */
export function invoicePaper(m: InvoiceModel, seal: Seal | null = null): HTMLElement {
  const line = (k: string, v: string, cls = '') => el('div', { class: `inv-sum ${cls}` }, el('span', {}, k), el('span', { class: 'inv-dots', 'aria-hidden': true }), el('span', { class: 'inv-amt' }, v));
  const code = el('div', { class: 'inv-bars', 'aria-hidden': true }); bars(m.hash).forEach((w, i) => { const b = el('i'); b.style.width = `${w * 1.35}px`; if (i % 2) b.style.background = 'none'; code.append(b); });
  const sheet = el('canvas', { class: 'sheet', 'aria-hidden': true }), n = m.rank.stamp;
  const paper = el('article', { class: `paper${seal?.tier ? ' sealed' : ''}`, 'aria-label': `Statement of damages, total ${grand(m.total)}` }, sheet,
    el('header', { class: 'inv-head' }, el('div', {}, el('strong', {}, 'R.U.D. MUTUAL'), el('span', {}, 'Orbital Liability Division')), code),
    el('h2', {}, 'STATEMENT OF DAMAGES'),
    el('div', { class: 'inv-claim' }, el('span', {}, `Claim ${m.claim}`), el('span', {}, m.date)), // the corner right of it belongs to the medal
    el('dl', {}, ...FACTS(m).flatMap(([k, v, more]) => [el('dt', {}, k), el('dd', {}, v, more ? el('span', { class: 'town' }, more) : null)])),
    seal?.tier ? inked(sealSheet(seal, 96), 'seal', `${MEDALS[seal.tier]} medal, ${seal.place}`) : '',
    el('ul', { class: 'inv-rows' }, ...billRows(m)),
    el('div', { class: 'inv-sums' }, line('Subtotal', subtotal(m)), line('Multiplier', multiplierText(m.multiplier)), line('Deductible', '$500 (met)'), isDoom(m.total) ? line('Planet lasted', formatDoom(m.total)) : '',
      inked(stampSheet(n, n.length > 10 ? 52 : 100 * Math.min(1, 7 / n.length)), `stamp${n.length > 10 ? ' long' : ''}`, `Stamped: ${n}`)),
    el('div', { class: 'inv-total' }, el('span', {}, 'TOTAL'), el('output', {}, grand(m.total))),
    m.scale ? el('p', { class: 'inv-scale' }, `That is ${m.scale}.`) : '',
    el('p', { class: 'inv-fine' }, adjuster.fine(m.hash)),
  );
  new ResizeObserver(() => paintSheet(sheet, paper.offsetWidth, paper.offsetHeight)).observe(paper); return paper;
}

/** Canvas version for the share image. Draws the paper with its top-left corner at the origin; returns its height. */
export function paintInvoice(c: CanvasRenderingContext2D, m: InvoiceModel, w: number, measureOnly = false): number {
  const pad = w * 0.065, s = w / 34, ink = '#1b1916', L = pad, R = w - pad; let y = pad * 1.05;
  const t = (str: string, x: number, size: number, o: { b?: boolean; r?: boolean; a?: number; color?: string } = {}) => {
    if (measureOnly) return; c.font = `${o.b ? 600 : 400} ${size}px ${MONO}`; c.textAlign = o.r ? 'right' : 'left'; c.globalAlpha = o.a ?? 1; c.fillStyle = o.color ?? ink; const em = c.measureText('0').width;
    for (const b of str.matchAll(/█+/g)) c.fillRect(x + b.index * em + 1, y - size * 0.76, b[0].length * em - 2, size * 0.98); c.fillText(str.replace(/█/g, ' '), x, y); c.globalAlpha = 1;
  };
  const rule = (a = 0.85, h = 1.5) => { if (!measureOnly) { c.globalAlpha = a; c.fillStyle = ink; c.fillRect(L, y, R - L, h); c.globalAlpha = 1; } };
  const fit = (str: string, max: number, size: number) => { if (measureOnly) return str; c.font = `400 ${size}px ${MONO}`; let o = str; while (o.length > 4 && c.measureText(o).width > max) o = o.slice(0, -2).trimEnd() + '…'; return o; };
  const leader = (k: string, v: string, size: number, from = L) => {
    const kk = fit(k, Math.max((R - from) * 0.64, R - from - v.length * size * 0.6 - size * 1.25), size); t(kk, from, size); t(v, R, size, { r: true });
    if (!measureOnly) { c.font = `400 ${size}px ${MONO}`; const a = from + c.measureText(kk).width + size * 0.6, z = R - c.measureText(v).width - size * 0.6; c.globalAlpha = 0.4; for (let x = a; x < z; x += size * 0.55) c.fillRect(x, y - size * 0.05, 1.3, 1.3); c.globalAlpha = 1; }
  };
  y += s * 0.9; t('R.U.D. MUTUAL', L, s * 1.15, { b: true }); if (!measureOnly) { let x = R; bars(m.hash).forEach((bw, i) => { x -= bw * 1.5; if (!(i % 2)) c.fillRect(x, y - s, bw * 1.5, s * 1.9); }); }
  y += s * 1.25; t('Orbital Liability Division', L, s * 0.82, { a: 0.7 });
  y += s * 1.15; rule(); y += s * 2; t('STATEMENT OF DAMAGES', L, s * 1.72, { b: true });
  y += s * 1.4; t(`Claim ${m.claim}   ${m.date}`, L, s * 0.86, { a: 0.75 });
  y += s * 0.7; for (const [k, v, more] of FACTS(m).slice(2)) { y += s * 1.3; t(k, L, s * 0.86, { a: 0.62 }); t(fit(v + (more ?? ''), (R - L) * 0.66, s * 0.86), L + (R - L) * 0.34, s * 0.86); }
  y += s * 0.85; rule(0.3, 1); y += s * 0.35;
  for (const r of m.rows) { y += s * 1.55; leader(`${r.qty > 1 ? commas(r.qty) + '× ' : ''}${r.label}`, money(r.value), s * 0.98); if (r.note) { y += s * 1.12; t(fit(r.note, (R - L) * 0.8, s * 0.76), L + s, s * 0.76, { a: 0.62 }); } }
  if (m.rest.count) { y += s * 1.55; leader(`Miscellaneous (${commas(m.rest.count)} ${m.rest.count === 1 ? 'item' : 'items'})`, money(m.rest.value), s * 0.98); }
  const M = L + (R - L) * 0.46; y += s * 0.85; rule(0.3, 1); y += s * 1.75; leader('Subtotal', subtotal(m), s * 0.98, M); y += s * 1.45; leader('Multiplier', multiplierText(m.multiplier), s * 0.98, M); y += s * 1.45;
  leader(...(isDoom(m.total) ? ['Planet lasted', formatDoom(m.total)] : ['Deductible', '$500 (met)']) as [string, string], s * 0.98, M); if (!measureOnly) { c.save(); c.translate(L + (R - L) * 0.215, y - s * 1.55); c.rotate(-0.15); const n = m.rank.stamp; paintStamp(c, n, n.length > 10 ? s * 2 : s * 3 * Math.min(1, 7 / n.length)); c.restore(); }
  y += s * 0.8; rule(1, 2.5); y += s * 2.15; t('TOTAL', L, s * 1.5, { b: true }); t(grand(m.total), R, Math.min(s * 2, ((R - L) * 0.76) / (grand(m.total).length * 0.6)), { r: true, b: true });
  if (m.scale) { y += s * 1.45; t(fit(`That is ${m.scale}.`, R - L, s * 0.92), L, s * 0.92, { b: true }); }
  y += s * 1.5; t('Payment due: immediately.', L, s * 0.82, { a: 0.7 }); t(SITE, R, s * 0.82, { r: true, a: 0.7 });
  return y + pad * 0.95;
}

let grit: HTMLCanvasElement | null = null;
/** Worn-ink mask: white with blotches knocked out. 1,500 of them: whoever knows that a stamp will be needed asks for it beforehand. */
export function inkGrit(): HTMLCanvasElement {
  if (grit) return grit;
  const c = document.createElement('canvas'); c.width = 320; c.height = 160; const g = c.getContext('2d', PAINT)!; g.fillStyle = '#fff'; g.fillRect(0, 0, 320, 160); g.globalCompositeOperation = 'destination-out'; let x = 7;
  const r = () => { x = Math.imul(x ^ (x >>> 13), 0x5bd1e995) >>> 0; x ^= x << 7; x >>>= 0; return x / 4294967296; };
  for (let i = 0; i < 1500; i++) { g.globalAlpha = 0.25 + r() * 0.65; const s = 0.4 + r() ** 5 * 5; g.beginPath(); g.ellipse(r() * 320, r() * 160, s * (1 + r()), s, r() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 9; i++) { g.globalAlpha = 0.4; g.lineWidth = 0.5 + r(); g.beginPath(); const y = r() * 160; g.moveTo(0, y); g.lineTo(320, y + (r() - 0.5) * 50); g.stroke(); }
  return (grit = c);
}

/** The medal as a round stamp of radius r, worn ink and all. */
function sealSheet(seal: Seal, r: number): HTMLCanvasElement {
  const t = document.createElement('canvas').getContext('2d', PAINT)!, n = Math.ceil(r * 2.2); t.canvas.width = t.canvas.height = n; t.translate(n / 2, n / 2); t.strokeStyle = t.fillStyle = METAL[seal.tier]; t.textAlign = 'center';
  t.lineWidth = r * 0.075; t.beginPath(); t.arc(0, 0, r * 0.96, 0, 7); t.stroke(); t.lineWidth = r * 0.025; t.beginPath(); t.arc(0, 0, r * 0.84, 0, 7); t.stroke();
  const line = (s: string, y: number, size: number, w: number, max: number) => { t.font = `italic ${w} ${size}px ${COND}`; const k = Math.min(1, max / t.measureText(s).width); t.font = `italic ${w} ${size * k}px ${COND}`; t.fillText(s, 0, y); };
  line(MEDALS[seal.tier].toUpperCase(), r * 0.2, r * 0.66, 900, r * 1.5); line(seal.place.toUpperCase(), -r * 0.36, r * 0.26, 700, r * 1.25); line('CERTIFIED', r * 0.5, r * 0.22, 700, r * 1.1);
  t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'destination-in'; t.globalAlpha = 0.9; t.drawImage(inkGrit(), 0, 0, n, n); return t.canvas;
}
/** Pressed onto a painted invoice, centred on the origin. */
const press = (c: CanvasRenderingContext2D, t: HTMLCanvasElement) => { c.save(); c.globalCompositeOperation = 'multiply'; c.drawImage(t, -t.width / 2, -t.height / 2); c.restore(); };
export function paintSeal(c: CanvasRenderingContext2D, seal: Seal, r: number): void { if (seal.tier) press(c, sealSheet(seal, r)); }

/** A rubber stamp. */
function stampSheet(word: string, size: number): HTMLCanvasElement {
  const t = document.createElement('canvas').getContext('2d', PAINT)!, f = `italic 900 ${size}px ${COND}`, lines = stampLines(word.toUpperCase()); t.font = f; const w = Math.max(...lines.map((l) => t.measureText(l).width)) + size * 0.7, h = size * (0.36 + lines.length * 0.88);
  t.canvas.width = Math.ceil(w + 20); t.canvas.height = Math.ceil(h + 20); t.font = f; t.textAlign = 'center'; t.fillStyle = t.strokeStyle = '#b8211a'; const cx = t.canvas.width / 2, cy = t.canvas.height / 2;
  t.lineWidth = size * 0.09; t.strokeRect(cx - w / 2 + 2, cy - h / 2 + 2, w - 4, h - 4); t.lineWidth = size * 0.025; t.strokeRect(cx - w / 2 + size * 0.13, cy - h / 2 + size * 0.13, w - size * 0.26, h - size * 0.26); lines.forEach((l, i) => t.fillText(l, cx, cy + size * (0.355 + (i - (lines.length - 1) / 2) * 0.88)));
  t.globalCompositeOperation = 'destination-in'; t.globalAlpha = 0.9; t.drawImage(inkGrit(), 0, 0, t.canvas.width, t.canvas.height); return t.canvas;
}
export function paintStamp(c: CanvasRenderingContext2D, word: string, size: number): void { press(c, stampSheet(word, size)); }
