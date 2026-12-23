/** The two endings that are not an invoice: the planet is gone, and a clip is over. */
import type { HudFrame } from '../contracts.ts';
import type { DoomCause } from '../types.ts';
import { isDoom } from '../sim/score.ts';
import { inPlace, isNowhere, placeInfo } from './atlas.ts';
import { COND } from './fonts.ts';
import { SITE, moneyWords, rankFor, tally } from './format.ts';
import { CALM, clamp, easeOut, lerp, smooth, text, type Ctx, type Stage } from './ink.ts';
import { slam, slamWidth } from './slam.ts';

/** The last thing anybody says. */
export const LAST: Record<DoomCause, string> = { silo: 'That was not grain.', donut: 'It fits perfectly.', moon: 'It was load-bearing.' };

/** No labels, no dollars: how long it lasted, and what that is called. t = seconds since silence. */
export function verdict(c: Ctx, st: Stage, total: number, t: number): void {
  if (t < 0) return; const { W, H, q, dpr, tall, now } = st, s = tally(total), maxW = W - st.ml - st.mr, z = Math.min(24 * q, maxW / slamWidth(s)), y = H * (tall ? 0.5 : 0.58), inn = easeOut(t / 0.16), pop = lerp(2.6, 1, inn), shake = t < 0.4 && !CALM ? (0.4 - t) * q * 4 : 0, rk = rankFor(total).title.toUpperCase();
  slam(c, dpr, 'THE PLANET LASTED', W / 2, y - z * 0.92, Math.max(16, 3.4 * q), 'sign', { weight: 700, align: 'center', alpha: smooth((t - 0.25) / 0.3) }); c.save(); c.translate(W / 2 + Math.sin(now * 88) * shake, y + Math.cos(now * 73) * shake); c.scale(pop, pop); slam(c, dpr, s, 0, 0, z, 'gold', { align: 'center', alpha: Math.min(1, t * 12) }); if (t < 0.12) slam(c, dpr, s, 0, 0, z, 'white', { align: 'center' }); c.restore();
  const a = easeOut((t - 0.75) / 0.2), r = Math.min(8.5 * q, maxW / slamWidth(rk)); if (a > 0) { c.save(); c.globalAlpha *= a; c.translate(W / 2, y + r * 1.25); c.scale(lerp(1.7, 1, a), lerp(1.7, 1, a)); slam(c, dpr, rk, 0, 0, r, 'white', { align: 'center' }); c.restore(); }
}

/** The sign-off of a video: what it cost, whose fault it was, where to do better. */
export function endCard(c: Ctx, st: Stage, f: HudFrame, total: number, t: number): void {
  const { W, H, q, dpr, tall } = st, a = smooth(t / 0.4), cx = W / 2, cy = H * (tall ? 0.44 : 0.43), rk = rankFor(total), maxW = W * 0.88, who = f.playerName.trim().toUpperCase(), where = f.sim.world === 'moon' ? 'ON THE MOON' : isNowhere(f.sim.place) || !placeInfo(f.sim.place) ? '' : inPlace(f.sim.place).toUpperCase(), doom = isDoom(total); c.save(); c.globalAlpha *= a; c.fillStyle = 'rgba(3,11,28,.74)'; c.fillRect(0, 0, W, H);
  const line = (s: string, y: number, size: number, style: 'gold' | 'white' | 'sign', d: number, o = {}) => { const k = easeOut((t - d) / 0.18); if (k <= 0) return; const z = Math.min(size, maxW / slamWidth(s, o)); c.save(); c.translate(cx, y); c.scale(lerp(1.5, 1, k), lerp(1.5, 1, k)); slam(c, dpr, s, 0, 0, z, style, { ...o, align: 'center', alpha: k }); c.restore(); };
  line(doom ? `${who || 'SOMEBODY'} ENDED THE WORLD IN` : where ? `${who || 'SOMEBODY'} ${where}` : `${who || 'SOMEBODY'} CAUSED`, cy - 17.4 * q, 5 * q, 'sign', 0, { weight: 700 }); line(tally(total), cy, 20 * q, 'gold', 0.1); line(rk.title.toUpperCase(), cy + 8.6 * q, 7 * q, 'white', 0.28, { weight: 700 });
  const by = cy + (tall ? 25 : 21.5) * q, k = easeOut((t - 0.5) / 0.2) * (1 + 0.025 * Math.sin(st.now * 8)), z = 9.6 * q; if (k > 0) { const bw = slamWidth('BEAT THIS') * z + 7 * q, bh = z * 1.16; c.save(); c.translate(cx, by); c.scale(k, k); c.beginPath(); const s = bh * 0.21; c.moveTo(-bw / 2 + s / 2, -bh / 2); c.lineTo(bw / 2 + s / 2, -bh / 2); c.lineTo(bw / 2 - s / 2, bh / 2); c.lineTo(-bw / 2 - s / 2, bh / 2); c.closePath(); c.fillStyle = '#ffc531'; c.fill(); c.font = `italic 900 ${z}px ${COND}`; c.textAlign = 'center'; c.fillStyle = '#0b1220'; c.fillText('BEAT THIS', 0, z * 0.35); c.restore(); }
  text(c, SITE, cx, by + 11.6 * q, 3.8 * q, { align: 'center' }); c.restore();
}
/** Whose game this is, in the corner of every video. */
export function brand(c: Ctx, st: Stage, a: number): void { const { W, H, q, dpr, tall } = st; c.save(); c.globalAlpha *= clamp(a); const z = (tall ? 6.2 : 5) * q; if (tall) { const y = H - st.mb * 0.9, w = slamWidth('R.U.D.') * z; slam(c, dpr, 'R.U.D.', st.ml, y, z, 'white'); text(c, SITE, st.ml + w + z * 0.5, y, z * 0.55); } else { slam(c, dpr, 'R.U.D.', W - st.mr, H - st.mb - z * 0.7, z, 'white', { align: 'right' }); text(c, SITE, W - st.mr, H - st.mb, z * 0.5, { align: 'right' }); } c.restore(); }
/** The opening of every video, and its cover, because the first picture is what people see before they press play. Whoever sees it knows neither the game nor the pilot: what is about to be shown, where, and what that is insured for. Returns the y below. */
export function title(c: Ctx, st: Stage, f: HudFrame, a: number): number {
  const { W, q, dpr, tall } = st, n = f.where || f.sim.place, p = placeInfo(n), lines = tall ? ['HOW TO LAND', 'A ROCKET'] : ['HOW TO LAND A ROCKET'], max = W - st.ml - st.mr, z = Math.min((tall ? 11 : 8.4) * q, max / slamWidth(lines[0])), at = inPlace(n).toUpperCase(), moon = f.sim.world === 'moon', head = moon ? 'ON THE MOON, ' : p ? `${at}, INSURED FOR ` : at, sum = moon ? 'UNINSURED' : p ? moneyWords(p.worth).toUpperCase() : '', thin = { weight: 700 as const }, s = Math.min(z * 0.5, max / (slamWidth(head, thin) + slamWidth(sum))); let y = st.mt + z * 0.72;
  c.save(); c.globalAlpha *= clamp(a); for (const l of lines) { slam(c, dpr, l, st.ml, y, z, 'white'); y += z * 0.9; } y += s * 0.86 - z * 0.62; const w = slam(c, dpr, head, st.ml, y, s, 'sign', thin); if (sum) slam(c, dpr, sum, st.ml + w, y, s, 'cash'); c.restore(); st.take(0, 0, Math.max(slamWidth(lines[0]) * z, (slamWidth(head, thin) + slamWidth(sum)) * s) + st.ml + 12, y + 8); return y;
}
/** As on television: this has happened already. (x, y): where the line begins, or ends with `right`. */
export function replayTag(c: Ctx, st: Stage, a: number, x: number, y: number, right = false): void {
  if (a <= 0.01) return; const z = Math.max(18, (st.tall ? 3.5 : 5) * st.q), r = z * 0.24, w = slamWidth('REPLAY') * z + r * 3.2, x0 = right ? x - w : x; c.save(); c.globalAlpha *= clamp(a);
  if (st.now % 1.1 < 0.68) { c.beginPath(); c.arc(x0 + r, y - z * 0.35, r, 0, 7); c.fillStyle = '#f03a1c'; c.fill(); c.lineWidth = Math.max(1.6, z * 0.07); c.strokeStyle = '#fff'; c.stroke(); } slam(c, st.dpr, 'REPLAY', x0 + r * 3.2, y, z, 'white'); c.restore(); st.take(x0 - 4, y - z, w + 8, z * 1.25);
}
