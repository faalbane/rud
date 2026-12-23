// For lists of photographs on the game page (tools/studio.mjs): const L = await import('/dev/look.js'); await L.after(1); return L.hit(0, 24, 3.2, 5, 0.6)
const G = () => window.__rud, sim = () => G().game.s.sim;
const bare = () => { if (!document.getElementById('bare')) document.head.appendChild(Object.assign(document.createElement('style'), { id: 'bare', textContent: '#hud,#ui,#poster,#boot{display:none!important}' })); };
const short = (o) => ({ tri: o.triangles, calls: o.calls, bodies: o.bodies, total: Math.round(o.total) });
/** The town as you arrive, `t` seconds into the dive, nothing on the screen but the town. light: other numbers for its preset (src/render/light/presets.ts), to try them; they count while the place is filled, so another place has to come in between. */
export async function arrive(p, zone, t = 0.4, light = null) {
  if (light) { const [{ PRESETS }, { layoutOf }] = await Promise.all([import('/src/render/light/presets.ts'), import('/src/sim/places/index.ts')]); Object.assign(PRESETS[layoutOf(p).def.light], light); }
  await G().all(p); G().dropIn(p, zone); G().until('approach'); bare(); return short(G().skip(t));
}
export const at = (eye, target, fov = 60) => short(G().shot(eye, target, fov));
/** Drops in, lets everything come down, and remembers what was hit, worst first. */
let hits = [];
export async function after(p, zone, wait = 0) {
  await G().all(p); G().dropIn(p, zone); G().until('crash'); G().until('tour'); if (wait) G().skip(wait); bare(); const s = sim();
  hits = s.layout.structures.map((q) => { let n = 0; for (let i = 0; i < q.cells; i++) { const c = q.cell0 + i; if ((!q.mask || q.mask[i]) && (!s.cellAlive[c] || s.cellCluster[c])) n++; } return { n, q }; }).filter((o) => o.n > 3 && o.q.style !== 'deck').sort((a, b) => b.n - a.n);
  return hits.slice(0, 5).map((o) => [o.q.name, o.n, o.q.cells, o.q.look || o.q.style, Math.round(o.q.x), Math.round(o.q.z)]);
}
/** Looks at a place from d metres, h metres up, from the first side (beginning with `turn`) that is not walled in. */
export function round(x, z, d, h, ty, turn = 0, fov = 60) {
  const s = sim(), p = Object.values(G().game.director).find((v) => v && typeof v.roof === 'function'); let best = null;
  for (let k = 0; k < 24 && !best; k++) { const a = turn + (k >> 1) * (k & 1 ? 1 : -1) * Math.PI / 12, X = x + Math.sin(a) * d, Z = z + Math.cos(a) * d; if (p && (p.roof(s, X, h, Z, 2.5) > -Infinity || p.ray(s, X, h, Z, x + (X - x) * 0.45, Math.max(3, ty), z + (Z - z) * 0.45) < 0.95)) continue; best = [X, h, Z]; }
  best ??= [x + Math.sin(turn) * d, h + 14, z + Math.cos(turn) * d]; return { at: best.map(Math.round), ...at(best, [x, ty, z], fov) };
}
/** The i-th worst hit building; d counts from its edge. */
export function hit(i, d, h, ty, turn = 0, fov = 60) { const o = hits[i]; if (!o) return 'none'; const { q } = o; return round(q.x, q.z, Math.max(q.nx * q.sx, q.nz * q.sz) * 0.5 + d, h, ty, turn, fov); }
export function top(i = 0, dx = 40, y = 95, dz = 85, fov = 62) { const o = hits[i]; if (!o) return 'none'; const { q } = o; return at([q.x + dx, y, q.z + dz], [q.x, 0, q.z], fov); }
export function wreck(d = 26, h = 3.4, ty = 3, turn = 1.2) { const r = sim().rocket.pos; return round(r[0], r[2], d, h, ty, turn); }
