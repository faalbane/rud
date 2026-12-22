/**
 * Leaderboard wire format, shared by the browser and the GitHub Action that referees.
 *
 * A submission is a signed Nostr event (kind 30078, app data) whose content is the encoded replay: the player's inputs, not a
 * score to be trusted. Anyone can publish anything, so nothing is ranked until its inputs have been re-simulated and the
 * result matches the claim. Events carry a coarse score bucket tag so a client can ask relays for "only the big ones".
 */
import { finalizeEvent, verifyEvent } from 'nostr-tools/pure';
import type { NostrEvent } from 'nostr-tools/pure';
import { GAME } from '../config.ts';

export type { NostrEvent };
export const KIND = 30078;
export const TOPIC = `rud-crash-v${GAME.SIM_VERSION}`;
export const MAX_CODE = 6000;
/** More than the whole city is worth at the maximum multiplier: not worth simulating. */
export const MAX_SCORE = 400e9;
export const RELAYS = [
  'wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://offchain.pub', 'wss://relay.snort.social',
];

/** Half-octave buckets: ~70 cover $1 to $30B. */
export const bucketOf = (score: number): number => (score < 1 ? 0 : Math.floor(Math.log2(score) * 2));
export const MAX_BUCKET = 80;
export const bucketTag = (b: number): string => `${TOPIC}-b${b}`;

export interface Submission { id: string; pub: string; name: string; score: number; at: number; code: string; }

export function makeEvent(sk: Uint8Array, s: { name: string; score: number; code: string; at: number }): NostrEvent {
  return finalizeEvent({
    kind: KIND, created_at: s.at, content: s.code,
    tags: [['d', `${TOPIC}:${s.at}:${s.score}`], ['t', TOPIC], ['t', bucketTag(bucketOf(s.score))], ['score', String(s.score)], ['name', s.name], ['client', 'R.U.D.']],
  }, sk);
}

/** Structural + signature check. Says nothing about whether the score is real. */
export function parseEvent(e: unknown, now: number): Submission | null {
  try {
    const ev = e as NostrEvent;
    if (ev.kind !== KIND || typeof ev.content !== 'string' || ev.content.length > MAX_CODE || !/^[A-Za-z0-9_-]+$/.test(ev.content)) return null;
    const tag = (n: string) => ev.tags.find((t) => t[0] === n)?.[1];
    if (!ev.tags.some((t) => t[0] === 't' && t[1] === TOPIC)) return null;
    const score = Number(tag('score'));
    if (!Number.isSafeInteger(score) || score <= 0 || score > MAX_SCORE || !verifyEvent(ev)) return null;
    return { id: ev.id, pub: ev.pubkey, name: cleanName(tag('name') ?? ''), score, at: Math.min(ev.created_at, now), code: ev.content };
  } catch { return null; }
}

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
