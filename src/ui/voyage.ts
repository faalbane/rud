/** What the display says on the way to the Moon: which day it is, how far it still is, and how to have it over with. */
import { VOYAGE, wayAt } from '../render/voyage.ts';
import { ICE, TAU, cased, clamp, easeOut, keycap, smooth, text, type Ctx, type Stage } from './ink.ts';
import { commas } from './format.ts';
import { slam, slamWidth } from './slam.ts';

const DAYS = [['DAY 1', 'The snacks are gone.'], ['DAY 2', 'Nothing to hit out here.'], ['DAY 3', 'Nobody ever insured the Moon.']] as const, DAY = VOYAGE.LENGTH / 3;

export function voyage(c: Ctx, st: Stage, t: number, touch: boolean): void {
  const { W, H, q, tall, dpr } = st, n = Math.min(2, Math.floor(t / DAY)), age = t - n * DAY - (n ? 0.1 : 0.35), a = smooth(age / 0.16) * (1 - smooth((age - DAY + (n ? 0.3 : 0.55)) / 0.18)), z = (tall ? 10 : 11) * q, y = tall ? H * 0.17 : H * 0.5, x = tall ? W / 2 : st.ml, align = tall ? 'center' as const : 'left' as const;
  if (a > 0) { const s = Math.max(16, 3 * q); c.save(); c.globalAlpha *= a; slam(c, dpr, DAYS[n][0], x - (1 - easeOut(age / 0.25)) * 4 * q, y, z, 'sign', { align }); text(c, DAYS[n][1], x, y + s * 1.45, s, { align, a: smooth((age - 0.35) / 0.2) }); c.restore(); }
  // The Earth, the Moon, and the only thing between them.
  const k = smooth(t / 0.5) * (1 - smooth((t - VOYAGE.LENGTH + 0.3) / 0.25)), way = wayAt(t), w = Math.min(W - 2 * st.ml - 8 * q, 84 * q), x0 = W / 2 - w / 2, x1 = W / 2 + w / 2, by = H - st.mb - (tall ? 13 : 6.4) * q, at = x0 + w * way, r = Math.max(5, 1.15 * q), s = Math.max(14, 2.3 * q); if (k <= 0) return; c.save(); c.globalAlpha *= k;
  c.beginPath(); c.moveTo(x0, by); c.lineTo(x1, by); cased(c, 'rgba(255,255,255,.35)', 2); c.beginPath(); c.moveTo(x0, by); c.lineTo(at, by); cased(c, '#fff', 2.4);
  c.beginPath(); c.arc(x0, by, r * 1.5, 0, TAU); c.fillStyle = '#2f7fd8'; c.fill(); cased(c, '#fff', 1.6); c.beginPath(); c.arc(x1, by, r, 0, TAU); c.fillStyle = '#9b9b98'; c.fill(); cased(c, '#fff', 1.6);
  c.beginPath(); c.moveTo(at + r * 1.7, by); c.lineTo(at - r, by - r * 1.15); c.lineTo(at - r * 0.45, by); c.lineTo(at - r, by + r * 1.15); c.closePath(); c.fillStyle = '#fff'; c.lineWidth = 4; c.strokeStyle = 'rgba(3,11,28,.8)'; c.lineJoin = 'round'; c.stroke(); c.fill();
  const km = `${commas(Math.max(0, Math.round((VOYAGE.KM * (1 - way) - 1737) / 100) * 100))} km to go`, half = s * 4.4; text(c, km, clamp((at - x0 - half) / Math.max(1, w - 2 * half)) * (w - 2 * half) + x0 + half, by - r * 2.4, s, { align: 'center', color: ICE });
  const o = clamp((t - VOYAGE.HOLD) / 0.3); if (o > 0) { const v = Math.max(18, 3 * q), cap = v * 1.18, word = touch ? 'TAP TO SKIP' : 'SKIP', ww = slamWidth(word) * v; c.globalAlpha *= o * 0.9; if (touch) slam(c, dpr, word, W / 2, H - st.mb - (tall ? 4 : 0) * q, v, 'sign', { align: 'center' }); else { const X = W - st.mr - ww, Y = H - st.mb - 0.6 * q; keycap(c, 'SPACE', X - cap * 2.55, Y - cap * 0.86, cap * 2.3, cap, false, false); slam(c, dpr, word, X, Y, v, 'sign'); } }
  c.restore();
}
