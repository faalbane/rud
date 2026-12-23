import { work } from '../boot/crew.ts';
import type { RunSummary } from '../contracts.ts';
import { formatDoom, isDoom } from '../sim/score.ts';
import { COND, PAINT, SANS, loadFonts } from './fonts.ts';
import { inPlace, isNowhere, placeInfo } from './atlas.ts';
import { SITE, commas, money, moneyShort, moneyWords, onlyTheShip, rankFor, tally, tidyName } from './format.ts';
import { invoiceModel, paintInvoice, paintSeal, scaleOf, seedOf } from './invoice.ts';
import { slam, slamWidth } from './slam.ts';

/** Challenge link: the whole run lives in the hash, so it works on any static host and never reaches a server log. */
export const shareUrl = (code: string): string => `${location.origin}${location.pathname}#r=${code}`;
/** `#r=<code>` from the current address, if any. */
export const codeFromUrl = (): string | null => /[#&]r=([A-Za-z0-9_-]+)/.exec(location.hash)?.[1] ?? null;

/** Short, varied, always with the number and the place in it. n: another one of them, for whoever asks for other words. */
export function shareText(s: RunSummary, n = 0): string {
  const $ = money(s.total), r = rankFor(s.total), v = s.stats.vehicles, scale = scaleOf(s), town = placeInfo(s.place), at = inPlace(s.place), wild = isNowhere(s.place), lines: string[] = [], who = tidyName(s.name) || 'Somebody';
  const h = seedOf(s) >>> 7;
  if (isDoom(s.total)) {
    const t = formatDoom(s.total);
    if (!s.mine) return `${who} ended the world in ${t} with one rocket. I would like to see their insurance.`;
    const ends = [
      `I ended the world in ${t} with one rocket. The invoice just says EVERYTHING. Beat my time.`,
      `There are only a few ways to destroy the entire planet in this game. I found one in ${t}.`,
      `Earth lasted ${t} against me and one rocket. My insurer has stopped existing.`,
    ];
    return ends[(h + n) % ends.length];
  }
  if (!s.mine) return `${who} landed a rocket${at && ` ${at}`}. The invoice is ${$}. I would like to see their insurance.`;
  if (wild || onlyTheShip(s.ledger)) return `I had one rocket and the whole Earth to land on, and I hit ${wild ? `${at.replace(/^[a-z]+ /, '')}` : 'a field'}. ${$}, nearly all of it mine. Please do worse.`;
  if (!town) lines.push(`I had one rocket and an entire planet to land on, and I missed the planet. ${$}.`, `One rocket. ${$} in damages, some of it outside the policy area. Your turn.`);
  else lines.push(
    `I landed a rocket ${at}. The invoice is ${$}. Beat it.`,
    `${town.name} was insured for ${moneyWords(town.worth)}. ${moneyWords(s.total)} of that was me, with one rocket. Your turn.`,
    `One rocket, ${town.name}, ${$} in damages. Claim DENIED. Can you do worse?`,
    `${$} in damages ${at} and the claims department says it was “avoidable”. Beat that.`,
    `Rapid unscheduled disassembly ${at}: ${$}. My official rank is “${r.title}”. Yours?`,
  );
  if (scale) lines.push(`I landed one rocket ${at || 'badly'} and did ${$} in damage. That is ${scale}. Beat it.`);
  if (v > 20 && town) lines.push(`${commas(v)} vehicles, one rocket, ${$} in damages ${at}. Technically a landing.`);
  if (s.medal === 3 && town) lines.push(`Gold ${at}: ${$} in damages with one rocket. There is a leaderboard, and I would not like you to be on it.`);
  return lines[(h + n) % lines.length];
}

/** The browser inside another app, which is where most people from X are: no new window opens there, nothing can be downloaded, and there may be no share sheet. */
export const boxed = (ua = navigator.userAgent): boolean => /\b(Twitter|FBAN|FBAV|Instagram|Snapchat|TikTok|musical_ly|Bytedance\w*|Pinterest|LinkedInApp|MicroMessenger)\b|\bLine\/|; wv\)/i.test(ua) || (/iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua));
export const intentUrl = (text: string, url: string): string => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
/** Must run inside a click handler, or the popup blocker eats it. Where no window opens the page itself goes to X; its address holds the run by then, so that the way back leads to the crash and not to an empty screen. */
export function postToX(s: RunSummary, text: string): void {
  const to = intentUrl(text, shareUrl(s.code)); let w: Window | null = null; if (!boxed()) try { w = open(to, '_blank'); } catch { /* same as null */ }
  if (w) { try { w.opener = null; } catch { /* it has gone there already */ } return; } history.replaceState(null, '', `#r=${s.code}`); location.href = to;
}
/** The picture onto the clipboard, to be pasted into the post. Call it inside a click; the picture may take its time. False where browsers do not do that. */
export async function copyPicture(b: Blob | Promise<Blob>): Promise<boolean> { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); return true; } catch { return false; } }

export const canShareFiles = (f: File): boolean => { try { return !!navigator.canShare?.({ files: [f] }); } catch { return false; } };
/** Would a file of this kind get through the share sheet of this device? */
export const sendable = (type: 'image/png' | 'video/mp4'): boolean => matchMedia('(pointer: coarse)').matches && canShareFiles(new File([new Uint8Array(8)], type === 'image/png' ? 'a.png' : 'a.mp4', { type }));
/** Native share sheet with the file attached. Resolves false when it could not be shown (true if the person just closed it). */
export async function shareFile(f: File, s: RunSummary, text: string): Promise<boolean> {
  if (!canShareFiles(f)) return false;
  try { await navigator.share({ files: [f], text: `${text} ${shareUrl(s.code)}` }); return true; } catch (e) { return (e as Error).name === 'AbortError'; }
}
export function download(b: Blob, name: string): void {
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* insecure context or denied */ }
  const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { t.remove(); }
}
export const fileStem = (s: RunSummary): string => isDoom(s.total) ? `rud-total-loss-${formatDoom(s.total).replace(/[:.]/g, '-')}` : `rud-${moneyShort(s.total).replace(/[$.]/g, (c) => (c === '.' ? '-' : '')).toLowerCase()}`;

const image = (src: string) => new Promise<HTMLImageElement | null>((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

/** 1200x675: the money shot, the number, and the paperwork. */
export async function paintShare(s: RunSummary): Promise<HTMLCanvasElement> {
  await loadFonts();
  const W = 1200, H = 675, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d', PAINT)!, still = s.still ? await image(s.still) : null, m = invoiceModel(s, 6);
  const sky = c.createLinearGradient(0, 0, 0, H); for (const [a, b] of [[0, '#0a1633'], [0.5, '#4a3458'], [0.72, '#d9682f'], [0.76, '#241c28'], [1, '#07090f']] as const) sky.addColorStop(a, b); c.fillStyle = sky; c.fillRect(0, 0, W, H);
  if (still) { // how a planet is lost is nobody's business: that photo goes out in 48 px squares
    const k = Math.max(W / still.width, H / still.height), w = still.width * k, h = still.height * k, doom = isDoom(s.total); c.imageSmoothingQuality = 'high';
    if (!doom) c.drawImage(still, (W - w) / 2, (H - h) / 2, w, h); else { const q = document.createElement('canvas'); q.width = 25; q.height = 14; const t = q.getContext('2d', PAINT)!; t.imageSmoothingQuality = 'high'; t.filter = 'saturate(1.3)'; t.drawImage(still, 0, 0, 25, 14.0625); c.imageSmoothingEnabled = false; c.drawImage(q, 0, 0, W, H + 3); c.imageSmoothingEnabled = true; }
  }
  let g = c.createLinearGradient(0, H * 0.35, 0, H); g.addColorStop(0, 'rgba(5,8,16,0)'); g.addColorStop(1, 'rgba(5,8,16,.86)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  g = c.createLinearGradient(W * 0.52, 0, W, 0); g.addColorStop(0, 'rgba(5,8,16,0)'); g.addColorStop(1, 'rgba(5,8,16,.55)'); c.fillStyle = g; c.fillRect(0, 0, W, H);

  const pw = 450, ph = paintInvoice(c, m, pw, true), k = Math.min(1, (H * 0.93) / ph);
  c.save(); c.translate(W - pw * k - 58, (H - ph * k) / 2 + 6); c.rotate(0.034); c.scale(k, k);
  c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 40; c.shadowOffsetY = 18; c.fillStyle = '#f3eee2'; c.fillRect(0, 0, pw, ph); c.shadowColor = 'transparent';
  g = c.createLinearGradient(0, 0, pw, ph); g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(120,100,70,.16)'); c.fillStyle = g; c.fillRect(0, 0, pw, ph);
  paintInvoice(c, m, pw); const town = placeInfo(s.place); if (town && s.medal) { c.save(); c.translate(pw * 0.852, pw * 0.226); c.rotate(0.16); paintSeal(c, { tier: s.medal, place: town.name }, pw * 0.088); c.restore(); } c.restore();

  const max = W - pw * k - 58 - 44 - 46, num = tally(s.total), size = Math.min(128, max / slamWidth(num, { tabular: true })), title = m.rank.title.toUpperCase(), ts = Math.min(50, max / slamWidth(title));
  const y = H - (m.scale ? 162 : 128); slam(c, 1, num, 40, y, size, 'gold', { tabular: true, exact: true }); slam(c, 1, title, 44, y + ts * 1.12, ts, 'white', { exact: true });
  c.font = `600 24px ${COND}`; c.letterSpacing = '4px'; c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText(isDoom(s.total) ? 'PLANET DESTROYED IN' : `DAMAGE ${inPlace(s.place) || 'CAUSED'}`.toUpperCase(), 46, y - size * 0.92); c.letterSpacing = '0px';
  if (isDoom(s.total)) { c.font = `600 21px ${COND}`; c.letterSpacing = '3px'; const label = 'IMAGE WITHHELD BY THE ADJUSTER', lw = c.measureText(label).width; c.fillStyle = '#0a0c12'; c.fillRect(40, H * 0.37 - 25, lw + 26, 36); c.fillStyle = '#fff'; c.fillText(label, 54, H * 0.37); c.letterSpacing = '0px'; }
  slam(c, 1, 'R.U.D.', 40, 74, 58, 'white', { exact: true }); c.font = `500 23px ${SANS}`; c.fillStyle = 'rgba(255,255,255,.95)'; c.fillText(`Beat it: ${SITE}`, 46, H - 30); if (m.scale) { const line = `That is ${m.scale}.`; c.font = `500 27px ${SANS}`; c.font = `500 ${27 * Math.min(1, (max - 12) / c.measureText(line).width)}px ${SANS}`; c.fillStyle = '#ffd766'; c.fillText(line, 46, H - 66); } // not under the paper
  return cv;
}
/** That as a file. Chrome puts canvas.toBlob off until the page has nothing to do, and one that draws all the time never has: it took seconds. A worker has nothing else to do. */
export async function asPng(cv: HTMLCanvasElement): Promise<Blob> {
  try { let b: Blob | null = null; const p = await createImageBitmap(cv); await work('png', p, (r) => { b = r; }, [p]); if (b) return b; } catch { /* no workers, or none that can draw */ }
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('PNG encoding failed'))), 'image/png'));
}
