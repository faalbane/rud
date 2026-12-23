import { generateSecretKey } from 'nostr-tools/pure';
import { GAME } from '../config.ts';
import { isDoom } from '../sim/score.ts';
import type { Leaderboard } from '../contracts.ts';
import type { BoardEntry, Replay } from '../types.ts';
import { bucketOf, bucketTag, cleanName, DOOM_BUCKET, makeEvent, MAX_BUCKET, KIND, parseEvent, RELAYS, TOPIC, type Submission } from './protocol.ts';
import { publish, query } from './relay.ts';

/** Written to the repo's `data` branch by .github/workflows/board.yml after re-simulating every entry. */
export interface BoardFile { v: number; updated: number; top: BoardEntry[]; doom: BoardEntry[]; recent: BoardEntry[]; }

const RAW = `https://raw.githubusercontent.com/${GAME.GITHUB_USER}/${GAME.GITHUB_REPO}/data/board.json`;
const MIRROR = `https://cdn.jsdelivr.net/gh/${GAME.GITHUB_USER}/${GAME.GITHUB_REPO}@data/board.json`;
const KEEP_OWN = 20, SHOWN = 100, VERIFY_MAX = 6;
/** Per season: a run from an older simulation neither replays nor compares. */
const RUNS = `runs.v${GAME.SIM_VERSION}`;

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('rud.' + k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('rud.' + k, JSON.stringify(v)); } catch { /* private mode: play on */ } },
};

export interface LeaderboardOptions { relays?: string[]; sources?: string[]; verify?: (code: string) => Promise<{ ok: boolean; score: number; place: string }>; }

export function createLeaderboard(o: LeaderboardOptions = {}): Leaderboard {
  const relays = o.relays ?? RELAYS, sources = o.sources ?? [RAW, MIRROR];
  const verify = o.verify ?? workerVerify();
  let file: Promise<BoardFile> | null = null, fileAt = 0, fresh: Promise<Submission[]> | null = null, freshAt = 0;
  const checked = new Map<string, { ok: boolean; score: number; place: string }>();

  const key = (): Uint8Array => {
    const saved = store.get<number[] | null>('key', null);
    if (Array.isArray(saved) && saved.length === 32) return Uint8Array.from(saved);
    const k = generateSecretKey(); store.set('key', Array.from(k)); return k;
  };
  const own = (): BoardEntry[] => store.get<BoardEntry[]>(RUNS, []).filter((e) => e && typeof e.score === 'number' && typeof e.code === 'string');

  const snapshot = (): Promise<BoardFile> => {
    if (file && Date.now() - fileAt < 60_000) return file;
    fileAt = Date.now();
    return (file = (async () => {
      for (const url of sources) {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
          if (!r.ok) continue;
          const f = (await r.json()) as BoardFile;
          if (f.v === GAME.SIM_VERSION && Array.isArray(f.top) && Array.isArray(f.doom) && Array.isArray(f.recent)) return f;
        } catch { /* next source */ }
      }
      fileAt = 0; // do not cache a failure
      return { v: GAME.SIM_VERSION, updated: 0, top: [], doom: [], recent: [] };
    })());
  };

  /** Submissions the referee has not seen yet, straight from the relays. Unverified. */
  const pending = (): Promise<Submission[]> => {
    if (fresh && Date.now() - freshAt < 20_000) return fresh;
    freshAt = Date.now();
    return (fresh = (async () => {
      const f = await snapshot(), now = Math.floor(Date.now() / 1000);
      const since = f.updated ? f.updated - 900 : undefined;
      const cut = f.top.length >= SHOWN ? bucketOf(f.top[SHOWN - 1].score) : 0;
      const big = Array.from({ length: MAX_BUCKET - cut + 1 }, (_, i) => bucketTag(cut + i)).concat(bucketTag(DOOM_BUCKET));
      const got = await Promise.all(relays.map((r) => query(r, [{ kinds: [KIND], '#t': big, since, limit: 200 }, { kinds: [KIND], '#t': [TOPIC], since, limit: 60 }], 4000)));
      const seen = new Set([...f.top, ...f.doom, ...f.recent].map((e) => e.id)), out = new Map<string, Submission>();
      for (const g of got) for (const e of g.events) { if (seen.has(e.id) || out.has(e.id)) continue; const s = parseEvent(e, now); if (s) out.set(s.id, s); }
      return [...out.values()];
    })());
  };

  const entry = (s: Submission, verified: boolean, place?: string): BoardEntry => ({ id: s.id, name: s.name, score: s.score, at: s.at, code: s.code, verified, place });
  const merge = (lists: BoardEntry[][]): BoardEntry[] => {
    const mine = new Set(own().map((e) => e.id)), by = new Map<string, BoardEntry>(), codes = new Set<string>();
    for (const l of lists) for (const e of l) { if (by.has(e.id) || codes.has(e.code)) continue; codes.add(e.code); by.set(e.id, { ...e, name: cleanName(e.name), mine: e.mine || mine.has(e.id) }); }
    return [...by.values()];
  };

  /** One class of the board: the referee's list + fresh runs re-simulated right here + the player's own. */
  const ranked = async (doom: boolean, limit: number): Promise<BoardEntry[]> => {
    const [f, p] = await Promise.all([snapshot(), pending()]), list = doom ? f.doom : f.top;
    const cut = list.length >= limit ? list[limit - 1].score : 0;
    // Only a run that would make the list is worth re-simulating here; the rest wait for the referee.
    const hopeful = p.filter((s) => isDoom(s.score) === doom && s.score > cut).sort((a, b) => b.score - a.score).slice(0, VERIFY_MAX);
    const good: BoardEntry[] = [];
    for (const s of hopeful) {
      let r = checked.get(s.id);
      if (!r) {
        r = await verify(s.code).catch(() => ({ ok: false, score: 0, place: '' }));
        r = { ...r, ok: r.ok && r.score === s.score }; // running is not enough: it must earn what it claims
        checked.set(s.id, r);
      }
      if (r.ok) good.push(entry(s, true, r.place));
    }
    return merge([list, good, own().filter((e) => isDoom(e.score) === doom)]).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, limit);
  };

  const api: Leaderboard = {
    top: (limit = SHOWN) => ranked(false, limit),
    doom: (limit = SHOWN) => ranked(true, limit),
    async recent(limit = 50) {
      const [f, p] = await Promise.all([snapshot(), pending()]);
      return merge([f.recent, p.map((s) => entry(s, checked.get(s.id)?.ok ?? false, checked.get(s.id)?.place)), own()]).sort((a, b) => b.at - a.at).slice(0, limit);
    },
    async submit(r: Replay, code: string) {
      const at = Math.floor(Date.now() / 1000), name = cleanName(r.name);
      const ev = makeEvent(key(), { name, score: r.score, code, at });
      const runs = [{ id: ev.id, name, score: r.score, at, code, verified: true, mine: true } as BoardEntry, ...own().filter((e) => e.code !== code)];
      store.set(RUNS, runs.sort((a, b) => b.score - a.score).slice(0, KEEP_OWN));
      let accepted = 0;
      // One relay is enough to be on the board; give the others a moment, but never keep the player waiting for a slow one.
      await new Promise<void>((done) => {
        let left = relays.length;
        if (!left) done();
        for (const u of relays) void publish(u, ev).then((x) => { if (x.ok && ++accepted === 1) setTimeout(done, 1500); if (--left === 0) done(); });
      });
      fresh = null;
      return { ok: accepted > 0, accepted, tried: relays.length, id: ev.id };
    },
    async rank(score: number) {
      const t = await ranked(isDoom(score), SHOWN);
      return 1 + t.filter((e) => e.score > score).length;
    },
  };
  return api;
}

/** Re-simulates candidate replays off the main thread, one at a time. */
function workerVerify(): NonNullable<LeaderboardOptions['verify']> {
  let w: Worker | null = null, n = 0;
  const waiting = new Map<number, (r: { ok: boolean; score: number; place: string }) => void>();
  return (code) => new Promise((resolve) => {
    const id = ++n, fail = { ok: false, score: 0, place: '' };
    if (!w) {
      w = new Worker(new URL('../sim/verify.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (m: MessageEvent<{ id: number; ok: boolean; score: number; place: string }>) => { waiting.get(m.data.id)?.(m.data); waiting.delete(m.data.id); };
      w.onerror = () => { for (const f of waiting.values()) f(fail); waiting.clear(); w = null; };
    }
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve(fail); }, 45_000);
    w.postMessage({ id, code });
  });
}
