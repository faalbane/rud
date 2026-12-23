/**
 * What rubble makes way for at once, long before a mound has been given a new shape: the wreck ploughs a furrow, of which the last second is open here, and nothing stands up between the lens and the wreck.
 * The same twice: in the vertex shader (WAY_GLSL, mode "ruin") and as numbers, for whatever lies on a mound and for everybody who asks how high it is (rubble.ts).
 */
interface Point { readonly x: number; readonly y: number; readonly z: number }
/** The furrow: half of its bottom, the height of that over the ground, the slope of its sides, and how far they reach. */
export const FLAT = 3, BOTTOM = 0.15, SLOPE = 0.9, REACH = 9;
/** Seconds between the points of the furrow. A mound is in its new shape after 0.4 at the latest. */
const EVERY = 0.2, POINTS = 5, NONE = 1e3;

export const WAY_GLSL = /* glsl */ `
uniform vec4 uWay[5]; // five points of the furrow (x, z), is there one?; the lens, open?; what it looks at
/** Metres up to which rubble may stand here, and how that rises to the east and to the south. */
vec3 rudWay(vec2 at) {
  vec3 o = vec3(${NONE.toFixed(1)}, 0.0, 0.0);
  if (uWay[2].z > 0.5) { vec2 a = uWay[0].xy, m = vec2(1e3); for (int i = 0; i < 4; i++) { vec2 b = i == 0 ? uWay[0].zw : i == 1 ? uWay[1].xy : i == 2 ? uWay[1].zw : uWay[2].xy, d = b - a, r = at - a; r -= d * clamp(dot(r, d) / max(dot(d, d), 1e-3), 0.0, 1.0); if (dot(r, r) < dot(m, m)) m = r; a = b; } float l = length(m); if (l < ${REACH.toFixed(1)}) o = l > ${FLAT.toFixed(1)} ? vec3(${BOTTOM} + (l - ${FLAT.toFixed(1)}) * ${SLOPE}, m / l * ${SLOPE}) : vec3(${BOTTOM}, 0.0, 0.0); }
  if (uWay[3].w > 0.0) { vec2 g = uWay[4].xz - uWay[3].xz; float L = max(length(g), 1.0); g /= L; vec2 r = at - uWay[3].xz, c = vec2(-g.y, g.x); float s = dot(r, g), k = dot(r, c), u = clamp(s / L, 0.0, 1.0), w = max(0.0, abs(k) - 1.0 - 3.0 * u), e = max(0.0, s - L - 2.0), h = mix(uWay[3].y, uWay[4].y, u) - 1.2 + w * 0.7 + e * ${SLOPE} + (1.0 - uWay[3].w) * 12.0; if (h < o.x) o = vec3(max(h, ${BOTTOM}), g * (e > 0.0 ? ${SLOPE} : (uWay[4].y - uWay[3].y) / L) + c * (w > 0.0 ? sign(k) * 0.7 : 0.0)); }
  return o;
}`;

export class Way {
  /** For the shader. */ readonly v = new Float32Array(20); private n = 0; private t = 0;
  reset(): void { this.v.fill(0); this.n = 0; this.t = 0; }
  /** The wreck is at x, z now, or it is somewhere where no rubble is in its way. */
  plough(x: number, z: number, dt: number): void {
    const { v } = this; if (!this.n) { for (let i = 0; i < POINTS; i++) { v[i * 2] = x; v[i * 2 + 1] = z; } this.n = 1; this.t = 0; v[10] = 1; return; } this.t += dt;
    if (this.t >= EVERY) { this.t = 0; for (let i = POINTS - 1; i > 0; i--) { v[i * 2] = v[i * 2 - 2]; v[i * 2 + 1] = v[i * 2 - 1]; } } v[0] = x; v[1] = z;
  }
  lifted(): void { if (this.n) { this.n = 0; this.v[10] = 0; } }
  /** From e to t nothing stands in the way; on = 0: it may. */
  look(e: Point | null, t: Point | null): void { const { v } = this; if (!e || !t) { v[15] = 0; return; } v[12] = e.x; v[13] = e.y; v[14] = e.z; v[15] = 1; v[16] = t.x; v[17] = t.y; v[18] = t.z; }
  /** Metres up to which rubble may stand here. */
  room(x: number, z: number): number {
    const { v } = this; let top = NONE;
    if (v[10] > 0.5) { let m = 1e6; for (let i = 0; i < 8; i += 2) { const dx = v[i + 2] - v[i], dz = v[i + 3] - v[i + 1], rx = x - v[i], rz = z - v[i + 1], u = Math.min(1, Math.max(0, (rx * dx + rz * dz) / Math.max(1e-3, dx * dx + dz * dz))), ex = rx - dx * u, ez = rz - dz * u; m = Math.min(m, ex * ex + ez * ez); } if (m < REACH * REACH) top = BOTTOM + Math.max(0, Math.sqrt(m) - FLAT) * SLOPE; }
    if (v[15] > 0) { const gx = v[16] - v[12], gz = v[18] - v[14], L = Math.max(1, Math.hypot(gx, gz)), rx = x - v[12], rz = z - v[14], s = (rx * gx + rz * gz) / L, u = Math.min(1, Math.max(0, s / L)); top = Math.min(top, Math.max(BOTTOM, v[13] + (v[17] - v[13]) * u - 1.2 + Math.max(0, Math.abs((rz * gx - rx * gz) / L) - 1 - 3 * u) * 0.7 + Math.max(0, s - L - 2) * SLOPE)); }
    return top;
  }
}
