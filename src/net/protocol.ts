/**
 * What a leaderboard entry is, shared by the browser and the GitHub Action that referees.
 *
 * A submission is a name, a claimed score and the encoded replay: the player's inputs. Anyone can claim anything, so nothing is
 * ranked until its inputs have been flown again and the result matches the claim.
 */
import { GAME } from '../config.ts';

/** Older simulations produce other crashes from the same inputs, so every version has a board of its own. */
export const SEASON = `v${GAME.SIM_VERSION}`;
/** Nothing can be taken off the board again, so only the real site writes on the real one. Development, tests in a browser and copies of the game share v0. */
export const boardFor = (host: string | undefined): string => (host === undefined || host === `${GAME.GITHUB_USER}.github.io` ? SEASON : 'v0');

export interface Submission { id: string; /** Random per browser; tells players with the same name apart. */ pub: string; name: string; score: number; at: number; code: string; }

// One list for the form, the board and the tag, in ROT13 so that the source stays civil. Matched against the letters alone, digits read as letters.
const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's' };
const BAD = 'shpx,fuvg,phag,avttre,avttn,snttbg,snt,ergneq,encvfg,encr,uvgyre,anmv,xvxr,fcvp,puvax,genaal,juber,fyhg,cbea,crqb,wvunq,xxx,cravf,intvan,chffl,pbpx,qvpx,nany,phz,ovgpu'
  .split(',').map((w) => w.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97)));
/** Short words only count as whole names or tokens ("Dickson", "Scunthorpe" and "Van Dyke" are fine people), long ones and the obvious one anywhere, stretched or not. */
export function isRude(name: string): boolean {
  const n = name.toLowerCase().replace(/[01345789@$]/g, (c) => LEET[c]), once = (w: string) => w.replace(/(.)\1+/g, '$1'), tokens = n.split(/[^a-z]+/), all = n.replace(/[^a-z]/g, ''), words = new Set([...tokens, all]);
  return BAD.some((b, i) => words.has(b) || words.has(b + 's') || ((b.length >= 5 || !i) && (all.includes(b) || (/(.)\1\1/.test(all) && once(all).includes(once(b))))));
}
/** What a name looks like anywhere it is shown. */
export function cleanName(raw: string): string {
  const n = raw.normalize('NFKC').replace(/[^A-Za-z0-9_ .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return !n || isRude(n) ? 'ANONYMOUS' : n;
}
