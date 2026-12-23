import { GAME } from '../config.ts';
import { formatDoom, isDoom } from '../sim/score.ts';

export const SITE = `${GAME.GITHUB_USER}.github.io/${GAME.GITHUB_REPO}`;

const GROUP = /\B(?=(\d{3})+(?!\d))/g;
export const commas = (n: number): string => Math.round(n).toString().replace(GROUP, ',');
export const money = (n: number): string => (n < 0 ? '−$' : '$') + commas(Math.abs(n));
/** $4.22B, $214M, $34K */
export function moneyShort(n: number): string {
  const f = (v: number, u: string) => `$${(v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.0+$/, '')}${u}`;
  return n >= 1e9 ? f(n / 1e9, 'B') : n >= 1e6 ? f(n / 1e6, 'M') : n >= 1e4 ? f(n / 1e3, 'K') : money(n);
}
/** What a score reads as: dollars, or for a run that ended the planet, how long the planet lasted. */
export const tally = (score: number): string => (isDoom(score) ? formatDoom(score) : money(score));
/** How far apart two scores are, in words that fit after "by". */
export function gapText(a: number, b: number): string {
  const da = isDoom(a), db = isDoom(b);
  return da !== db ? 'one planet' : da ? `${(Math.abs(a - b) / 60).toFixed(2)}s` : moneyShort(Math.abs(a - b));
}
export const multiplierText = (m: number): string => `×${m % 1 ? m.toFixed(1) : m}`;

export interface Rank { index: number; title: string; stamp: string; quip: string; }
/** Your own ship is $74M, so a field is a Minor Anomaly; an average first run lands around $1.6B, a good one between $5B and $20B, and only a multiplied one goes past that. */
const RANKS: [below: number, title: string, stamp: string, quip: string][] = [
  [60e6, 'Perfect Safety Record', 'Suspicious', 'Our adjusters have never seen one of these before.'],
  [110e6, 'Minor Anomaly', 'Denied', 'You only broke what you came in.'],
  [500e6, 'Hard Landing', 'Denied', 'Any landing you can invoice for is a good one.'],
  [1.5e9, 'Engine-Rich Combustion', 'Denied', 'The engine was, briefly, also the exhaust.'],
  [3.5e9, 'Lithobraking Specialist', 'Denied', 'Braking performed entirely by the ground.'],
  [8e9, 'Rapid Unscheduled Disassembly', 'Denied', 'Textbook. We are rewriting the textbook.'],
  [18e9, 'Urban Renewal', 'Absolutely not', 'The planning committee thanks you, off the record.'],
  [45e9, 'Uninsurable', 'Policy void', 'Every broker in the region has changed their number.'],
  [Infinity, 'Act of God (Pending Litigation)', 'See you in court', 'God’s attorneys have denied involvement.'],
];
const TOTAL_LOSS: Rank = { index: RANKS.length, title: 'Total Loss', stamp: 'Nobody left to sue', quip: 'Your policy did not cover the planet. In fairness, neither did anyone else’s.' };
export function rankFor(total: number): Rank {
  if (isDoom(total)) return TOTAL_LOSS;
  const index = RANKS.findIndex(([below]) => total < below), r = RANKS[index];
  return { index, title: r[1], stamp: r[2], quip: r[3] };
}

/** Where it happened, for anybody who was not there. Some places are not on the map we hand out. */
export const publicPlace = (place: string): string => (/\bmoon\b/i.test(place) ? 'Outside the policy area' : place);
/** Black marker. */
export const redact = (s: string): string => s.replace(/[^ ]/g, '█');

/** The run hurt nothing but the ship it came in. */
export const onlyTheShip = (items: Iterable<{ key: string; value: number }>): boolean => { let other = 0; for (const it of items) if (it.key !== 'b:ship') other += it.value; return other < 5e6; };

export function ago(unix: number, now = Date.now() / 1000): string {
  const s = Math.max(0, now - unix);
  return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : s < 86400 * 60 ? `${Math.floor(s / 86400)}d` : `${Math.floor(s / 86400 / 30)}mo`;
}

export const NAME_MAX = 16;
/** Drops anything a replay tag may not contain. */
export const tidyName = (s: string): string => s.replace(/[^A-Za-z0-9_ .-]/g, '').replace(/\s+/g, ' ').slice(0, NAME_MAX);

// ROT13 so the source stays civil. Matched against the de-leeted, letters-only name.
const BLOCKED = 'avttre avttn snttbg shpx phag snt ergneq encvfg uvgyre xvxr genaal juber cbea crqb puvax fcvp qlxr fuvg ovgpu qvpx cravf intvan anmv phz fyhg'.replace(/[a-z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97)).split(' ');
const EXACT = new Set(BLOCKED.filter((w) => w.length <= 4));
const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };
export function isRude(name: string): boolean {
  const plain = name.toLowerCase().replace(/[0-9]/g, (d) => LEET[d] ?? d);
  const joined = plain.replace(/[^a-z]/g, '').replace(/(.)\1{2,}/g, '$1$1');
  // Short words only count as whole words ("Scunthorpe" and "Dickens" may play); long ones count anywhere.
  return EXACT.has(joined) || plain.split(/[^a-z]+/).some((w) => EXACT.has(w)) || BLOCKED.some((w) => w.length > 4 && joined.includes(w)) || /f+u+c+k|n+i+g+g/.test(joined);
}
/** Names from the network: same rules, but never blank. */
export const safeName = (s: string): string => { const n = tidyName(String(s ?? '')).trim(); return !n ? 'ANON' : isRude(n) ? '[REDACTED]' : n; };
