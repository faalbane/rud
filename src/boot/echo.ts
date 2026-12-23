/**
 * How far the graphics card is behind the page. A slow one is sent as many pictures as the browser lets through, and every one of them is time between a key and what it does:
 * in Edge without a card six were under way, half a second; in Chromium 153 twenty-eight, eight seconds.
 * So the card is asked once a second whether it has seen the last picture. If the answer takes long it is asked after each of them, and the next one is only drawn when the card is about to need it.
 */
type GL = Pick<WebGL2RenderingContext, 'fenceSync' | 'clientWaitSync' | 'deleteSync' | 'flush' | 'isContextLost' | 'SYNC_GPU_COMMANDS_COMPLETE' | 'TIMEOUT_EXPIRED'>;
/** ms: from question to question; an answer that took longer than this is looked into, for so long; work for this long may be under way; without any answer for this long there is no such thing, for a minute. */
const EVERY = 1000, SLOW = 150, LOOK = 2000, AHEAD = 120, PATIENCE = 15_000, SULK = 60_000;

export class Echo {
  private open: { s: WebGLSync; at: number }[] = []; private next = 0; private until = 0; private then = 0; private last = 0; /** A picture has been sent that no question has been asked about. */ private more = false;
  /** What the last pictures cost the card, ms: from answer to answer. */
  private cost: number[] = [];
  constructor(private gl: GL) {}
  /** Pictures that may be under way: two at least, or the card would run dry between them. Two hitches in eight are no habit. */
  private get room(): number { const c = [...this.cost].sort((a, b) => a - b), n = Math.max(1, c.length - 2); return Math.max(2, Math.floor(AHEAD / Math.max(1, c.slice(0, n).reduce((a, b) => a + b, 0) / n))); }

  /** A picture has just been drawn. */
  sent(): void { this.more = true; }
  /** Once per turn of the display, before anything is drawn: true = not this time, the card has enough to do. */
  full(now: number): boolean {
    const { gl, open } = this, gap = now - this.then; this.then = now; if (gl.isContextLost()) return false;
    if (gap > EVERY) for (const f of open) f.at += gap; // nobody was looking, or the page itself stood still
    while (open.length && gl.clientWaitSync(open[0].s, 0, 0) !== gl.TIMEOUT_EXPIRED) { const { s, at } = open.shift()!; gl.deleteSync(s); if (this.cost.push(now - Math.max(at, this.last)) > 8) this.cost.shift(); this.last = now; if (now - at > SLOW) this.until = now + LOOK; }
    const owed = open.length ? now - open[0].at : 0; if (owed > SLOW) this.until = now + LOOK;
    if (owed > PATIENCE) { for (const f of open.splice(0)) gl.deleteSync(f.s); this.until = 0; this.next = now + SULK; return false; }
    const close = now < this.until; if (this.more && (close || (now >= this.next && !open.length))) { this.more = false; const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (s) open.push({ s, at: now }); this.next = now + EVERY; }
    const room = close ? this.room : Infinity, skip = open.length >= room; if (close && (skip || room < 4)) this.until = now + LOOK; return skip;
  }
}
