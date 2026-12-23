/**
 * What a leaderboard entry is, shared by the browser and the GitHub Action that referees.
 *
 * A submission is a name, a claimed score and the encoded replay: the player's inputs. Anyone can claim anything, so nothing is
 * ranked until its inputs have been flown again and the result matches the claim.
 */
import { GAME } from '../config.ts';

/** Older simulations produce other crashes from the same inputs, so every version has a board of its own. */
export const SEASON = `v${GAME.SIM_VERSION}`;
export const MAX_CODE = 6000;

export interface Submission { id: string; /** Random per browser; tells players with the same name apart. */ pub: string; name: string; score: number; at: number; code: string; }

const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's' };
// Stems, rot13 so the source stays readable at work.
const BAD = 'shpx,fuvg,phag,avttre,avttn,snttbg,snt,ergneq,encvfg,encr,uvgyre,anmv,xvxr,fcvp,puvax,genaal,juber,fyhg,cbea,crqb,wvunq,vfvf,xxx,cravf,intvan,chffl,pbpx,qvpx,nany,phz'
  .split(',').map((w) => w.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97)));
/** Short words only count as whole names or tokens ("Dickson" and "Scunthorpe" are fine people). */
export function isRude(name: string): boolean {
  const n = name.toLowerCase().replace(/[013457@$8]/g, (c) => LEET[c]);
  const tokens = n.split(/[^a-z]+/), squashed = n.replace(/[^a-z]/g, '');
  return BAD.some((b) => tokens.includes(b) || tokens.includes(b + 's') || squashed === b || (b.length >= 5 && squashed.includes(b)) || (b === BAD[0] && squashed.includes(b)));
}
/** What a name looks like anywhere it is shown. */
export function cleanName(raw: string): string {
  const n = raw.normalize('NFKC').replace(/[^A-Za-z0-9_ .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return !n || isRude(n) ? 'ANONYMOUS' : n;
}
