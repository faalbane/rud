/**
 * A map in squares: who stands in which. The camera asks a thousand times a picture what is near a point or along a line, and three hundred buildings, a thousand cars and thirty thousand things on the pavement
 * are too many to go through for every answer. Built once for a place.
 */
export class Squares {
  /** Who near() has found: numbers, each once. Good until the next question. */
  readonly list: Int32Array;
  private from: Int32Array; private who: Int32Array; private cols = 0; private rows = 0; private x = 0; private z = 0; /** Number of the question somebody was handed out for last. */ private asked: Int32Array; private ask = 0;
  /** n things; box writes what number i covers, from (b[0], b[1]) to (b[2], b[3]). side = metres of a square. */
  constructor(n: number, box: (i: number, b: Float64Array) => void, private side = 48) {
    const B = new Float64Array(n * 4), b = new Float64Array(4); let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; this.list = new Int32Array(n); this.asked = new Int32Array(n);
    for (let i = 0; i < n; i++) { box(i, b); B.set(b, i * 4); x0 = Math.min(x0, b[0]); z0 = Math.min(z0, b[1]); x1 = Math.max(x1, b[2]); z1 = Math.max(z1, b[3]); }
    if (n) { this.x = x0; this.z = z0; this.cols = Math.floor((x1 - x0) / side) + 1; this.rows = Math.floor((z1 - z0) / side) + 1; } const from = (this.from = new Int32Array(this.cols * this.rows + 1)), cols = this.cols;
    const each = (f: (k: number, i: number) => void): void => { for (let i = 0; i < n; i++) { const k = i * 4, u0 = Math.floor((B[k] - x0) / side), u1 = Math.floor((B[k + 2] - x0) / side), v1 = Math.floor((B[k + 3] - z0) / side); for (let v = Math.floor((B[k + 1] - z0) / side); v <= v1; v++) for (let u = u0; u <= u1; u++) f(v * cols + u, i); } };
    each((k) => { from[k + 1]++; }); for (let k = 1; k < from.length; k++) from[k] += from[k - 1]; const who = (this.who = new Int32Array(from[from.length - 1])), at = from.slice(); each((k, i) => { who[at[k]++] = i; });
  }
  /** Everybody whose box may come within m metres (across and along, not as the crow flies) of the line from a to b, written into `list`. Returns how many. */
  near(ax: number, az: number, bx: number, bz: number, m: number): number {
    const { from, who, asked, list, cols, rows, x, z, side } = this, ask = ++this.ask, i1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx) + m - x) / side)), slope = Math.abs(bx - ax) > 1e-6 ? (bz - az) / (bx - ax) : 0; let n = 0;
    for (let i = Math.max(0, Math.floor((Math.min(ax, bx) - m - x) / side)); i <= i1; i++) { // from column to column, only the squares the line comes through there
      let z0 = Math.min(az, bz), z1 = Math.max(az, bz); if (slope !== 0) { const u = az + (x + i * side - m - ax) * slope, w = u + (side + 2 * m) * slope; z0 = Math.max(z0, Math.min(u, w)); z1 = Math.min(z1, Math.max(u, w)); }
      const j1 = Math.min(rows - 1, Math.floor((z1 + m - z) / side)); for (let j = Math.max(0, Math.floor((z0 - m - z) / side)); j <= j1; j++) for (let e = from[j * cols + i], end = from[j * cols + i + 1]; e < end; e++) { const w = who[e]; if (asked[w] !== ask) { asked[w] = ask; list[n++] = w; } }
    }
    return n;
  }
}
