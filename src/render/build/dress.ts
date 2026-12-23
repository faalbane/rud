/** What makes an ordinary building out of walls: corners, parapets, cornices, roofs full of machines, awnings, signs, fire escapes, air conditioners. Every part belongs to a cell and goes when it goes. */
import type { StructureDef, Vec3 } from '../../types.ts';
import { MERGED, MODE } from './glsl.ts';
import { HERO_SIGN, SHOPS } from './signs.ts';
import { CROWN } from './store.ts';
import { d0, d1, d2, dice } from './styles.ts';
import { colour, type Extra, FACES, gridOf, has, local, pack, type Pen, planeOf, SIDES } from './town.ts';

const ACCENTS: Vec3[] = [[0.30, 0.03, 0.025], [0.03, 0.12, 0.09], [0.035, 0.07, 0.17], [0.42, 0.27, 0.05], [0.05, 0.05, 0.055], [0.48, 0.46, 0.41], [0.20, 0.05, 0.08], [0.06, 0.16, 0.20], [0.26, 0.12, 0.05], [0.10, 0.17, 0.07], [0.38, 0.10, 0.03], [0.09, 0.09, 0.10], [0.34, 0.32, 0.29], [0.02, 0.05, 0.10], [0.14, 0.02, 0.03], [0.23, 0.26, 0.27]];
export const accents = ACCENTS;
/** Colour of the shop front around bay `col` of face f: the same dice as in the wall shader. */
export const accentOf = (col: number, ground: boolean, seed: number, f: number): Vec3 => ACCENTS[Math.floor(d0(dice(col >> 1, ground ? 0 : 1, seed * 8 + f)) * 15.99)];
export const shaderSeed = (s: StructureDef): number => (s.seed ^ (s.id * 37)) & 1023;

/** Straight pieces of roof edge: open to the side and above. */
export function edges(s: StructureDef, visit: (f: number, plane: number, top: number, u0: number, n: number, cell: number) => void): void {
  const m = s.mask, up = s.nx * s.nz; for (const f of SIDES) { const { layers, nu, nv, at, dl, du, dv } = gridOf(s, f); for (let l = 0; l < (m ? layers : 1); l++) for (let v = m ? 0 : nv - 1; v < nv; v++) { let run = 0; for (let u = 0, c = at + l * dl + v * dv; u <= nu; u++, c += du) { if (u < nu && (!m || (m[c] && (l === 0 || !m[c - dl]) && (v === nv - 1 || !m[c + up])))) run++; else if (run) { visit(f, planeOf(s, f, l), v + 1, u - run, run, s.cell0 + c - run * du); run = 0; } } } }
}
/** Place on face f: along = metres from the middle of the building to the right as seen from outside, out = metres in front of the plane. */
export const onFace = (s: StructureDef, f: number, plane: number, along: number, out: number): [number, number] => { const F = FACES[f], d = plane * (f < 2 ? s.sx : s.sz) + out; return [F.n[0] * d + F.t[0] * along, F.n[2] * d + F.t[2] * along]; };

/** Colour of house number ix in a row: the same dice as in the wall shader. */
export function houseHue(c: Vec3, ix: number, seed: number): Vec3 { const h = dice(ix, seed, 11), k = d0(h), y = d1(h) > 0.7 ? d2(h) : 0; return [c[0] * (0.72 + 0.70 * k), c[1] * (0.72 + 0.58 * k) * (1 + 0.34 * y), c[2] * (0.72 + 0.44 * k) * (1 + 0.55 * y)]; }
const CORNERS = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
function rim(p: Pen): void {
  const { s, look } = p.b, hue = colour(look.wall);
  const seed = shaderSeed(s);
  edges(s, (f, plane, top, u0, n, cell) => {
    const w = f < 2 ? s.sz : s.sx, half = (f < 2 ? s.nz : s.nx) * w / 2, y = top * s.sy, yaw = FACES[f].q, whole = top === s.ny || n > 1, step = look.rows && f > 1 ? 1 : n, du = f === 4 ? 1 : -1;
    for (let k = 0; k < n; k += step) { // a row of houses has as many edges as houses, none quite as high as the next
      const ix = f === 0 ? s.nx - 1 : f === 1 ? 0 : f === 4 ? u0 + k : s.nx - 1 - u0 - k, tint = look.rows ? colour(houseHue(look.wall, ix, seed)) : hue, c = cell + (step === 1 ? k * du : 0), mid = (u0 + k + step / 2) * w - half, tall = look.rows ? 1 + 0.7 * d2(dice(ix, seed, 12)) : 1, [x, z] = onFace(s, f, plane, mid, 0);
      if (look.edge !== 'none') p.part('parapet_' + look.edge, c, x, y, z, step * w + 0.02, tall, 1, { yaw, tint, flags: MERGED }); if (!look.cornice || !whole) continue; p.part(look.cornice, c, x, y, z, step * w + (step === n ? 1.1 : 0), 1, 1, { yaw, tint, flags: MERGED, group: CROWN });
      if (look.cornice !== 'cornice_deco' && s.look !== 'mansard') for (let i = 0; i < step; i++) { const [dx, dz] = onFace(s, f, plane, (u0 + k + i + 0.5) * w - half, 0); p.part(look.cornice === 'cornice_wood' ? 'brackets' : 'dentils', c, dx, y, dz, w / 7.6, 1, 1, { yaw, tint, flags: MERGED, group: 2 }); }
    }
  });
  if (look.rows && !s.mask) for (let ix = 1; ix < s.nx; ix++) { const c = s.cell0 + local(s, ix, s.ny - 1, 0), h = dice(ix, seed, 14), x = (ix - s.nx / 2) * s.sx, y = s.ny * s.sy, tint = colour(houseHue(look.wall, ix, seed)); p.part('box_brick', c, x, y + 0.4, 0, 0.35, 0.9, s.nz * s.sz - 0.6, { tint, group: 1 }); p.part('chimney', c, x + 0.3, y + 0.4, (d0(h) - 0.5) * s.nz * s.sz * 0.6, 0.9, 1, 0.8, { group: 1 }); }
  if (look.corner === 'none') return; const name = 'corner_' + look.corner, whole = !s.mask;
  for (let ix = 0; ix < s.nx; ix++) for (let iz = 0; iz < s.nz; iz++) for (const [dx, dz] of CORNERS) { if (whole && (ix !== (dx > 0 ? s.nx - 1 : 0) || iz !== (dz > 0 ? s.nz - 1 : 0))) continue; // posts as tall as the corner is free
    let from = -1; for (let iy = 0; iy <= s.ny; iy++) { const free = iy < s.ny && has(s, ix, iy, iz) && !has(s, ix + dx, iy, iz) && !has(s, ix, iy, iz + dz); if (free && from < 0) from = iy; else if (!free && from >= 0) { const x = (ix + (dx > 0 ? 1 : 0) - s.nx / 2) * s.sx, z = (iz + (dz > 0 ? 1 : 0) - s.nz / 2) * s.sz; p.part(name, s.cell0 + local(s, ix, from, iz), x, from * s.sy, z, 1, (iy - from) * s.sy, 1, { yaw: dx < 0 ? (dz > 0 ? 0 : -Math.PI / 2) : dz > 0 ? Math.PI / 2 : Math.PI, tint: look.rows ? colour(houseHue(look.wall, ix, seed)) : hue, flags: MERGED }); from = -1; } }
  }
}
/** Free roof cells, from the top down. */
function roofs(s: StructureDef): { ix: number; iz: number; iy: number; cell: number }[] { const out = []; for (let iy = s.ny - 1; iy >= 0; iy--) for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) if (has(s, ix, iy, iz) && !has(s, ix, iy + 1, iz)) out.push({ ix, iz, iy, cell: s.cell0 + local(s, ix, iy, iz) }); return out; }

function roofPlant(p: Pen): void {
  const { s } = p.b, R = roofs(s), top = R.filter((r) => r.iy === s.ny - 1), tall = s.ny * s.sy, big = top.length >= 6, seed = dice(s.id, s.seed, 31), Q = [0, Math.PI / 2, Math.PI, -Math.PI / 2]; let mast = false;
  const at = (r: { ix: number; iz: number; iy: number; cell: number }, name: string, ox: number, oz: number, e: Extra = {}, k: [number, number, number] = [1, 1, 1], y = 0): void => p.part(name, r.cell, (r.ix + 0.5 - s.nx / 2) * s.sx + ox, (r.iy + 1) * s.sy + y, (r.iz + 0.5 - s.nz / 2) * s.sz + oz, k[0], k[1], k[2], e);
  if (big && tall > 60 && top.length >= 9 && d2(seed) < 0.4) { const c = top.find((r) => r.ix === s.nx >> 1 && r.iz === s.nz >> 1); if (c && Math.min(s.nx * s.sx, s.nz * s.sz) >= 21) { at(c, 'helipad', 0, 0, { group: 0 }); at(c, 'helipad_ring', 0, 0, { group: 2 }); for (const [dx, dz] of [[-1, -1], [1, 1]]) if (top.some((r) => r.ix === c.ix + dx && r.iz === c.iz + dz)) at(top.find((r) => r.ix === c.ix + dx && r.iz === c.iz + dz)!, 'chiller', dx * 1.6, dz * 1.6, { group: 1, yaw: Math.PI / 2 }); return; } }
  if (big && p.b.look.edge === 'metal') { const c = top.filter((r) => r.ix > 0 && r.iz > 0 && r.ix < s.nx - 1 && r.iz < s.nz - 1), mid = c[0]; if (mid) { const w = Math.max(1, s.nx - 2) * s.sx, d = Math.max(1, s.nz - 2) * s.sz; p.part('plantroom', mid.cell, 0, s.ny * s.sy, 0, w, 4.4, d, { group: 0 }); at(mid, 'coolers', 0, 0, { group: 1 }, [1, 1, 1], 4.4); } }
  R.forEach((r, i) => {
    const h = dice(i, s.id, s.seed), a = d0(h), b = d1(h), c = d2(h), yaw = Q[h >>> 30], ox = (b - 0.5) * (s.sx - 4.6), oz = (c - 0.5) * (s.sz - 4.6); if (p.b.look.edge === 'metal' && r.iy === s.ny - 1 && big && r.ix > 0 && r.iz > 0 && r.ix < s.nx - 1 && r.iz < s.nz - 1) return;
    if (i === 0) at(r, 'stairhouse', ox * 0.5, oz * 0.5, { yaw, group: 0, tint: colour(p.b.look.wall) }); else if (a < 0.20) { at(r, 'chiller', ox, oz, { yaw, group: 1 }); at(r, 'duct', -ox * 0.6, -oz * 0.6 + 2, { yaw, group: 2 }); } else if (a < 0.32) at(r, 'coolers', ox, oz, { yaw, group: 1 }); else if (a < 0.44) { at(r, 'vents', ox, oz, { yaw, group: 2 }); at(r, 'split', -ox, -oz, { yaw, group: 2 }); } else if (a < 0.52) at(r, 'skylight', ox * 0.4, oz * 0.4, { yaw, group: 1 }); else if (a < 0.60) at(r, 'solar', ox * 0.2, oz * 0.2, { yaw: 0, group: 1 }); else if (a < 0.68) at(r, 'duct', ox * 0.3, oz * 0.3, { yaw, group: 1 }); else if (a < 0.76 && (s.style === 'concrete' || s.style === 'brick' || s.style === 'deco')) at(r, 'terrace', 0, 0, { yaw, group: 1 }, [s.sx / 8, 1, s.sz / 8]); else if (a < 0.86) { at(r, 'split', ox, oz, { yaw, group: 2 }); at(r, 'split', ox + 1.3, oz, { yaw, group: 2 }); at(r, 'dishes', -ox, -oz, { yaw, group: 2 }); }
    if ((s.style === 'brick' || s.style === 'deco') && i === 1 && tall > 14 && tall < 70 && d0(seed) < 0.75) { at(r, 'watertank', 0, 0, { group: 0 }); at(r, 'tanklegs', 0, 0, { group: 1 }); }
    if (!mast && r.iy === s.ny - 1 && tall > 45 && a > 0.7) { mast = true; at(r, 'mast', ox, oz, { group: 0 }, [1, 1.2 + b, 1]); at(r, 'panels', ox, oz, { group: 2 }, [1, 1, 1], 5); at(r, 'box_beacon', ox, oz, { group: 0, tint: pack(1, 0.06, 0.03) }, [0.25, 0.35, 0.25], 10 * (1.2 + b)); }
  });
}
/** What a tower wears on its head. Everything stands on the middle cell of the top floor. */
function crown(p: Pen): void {
  const { s, look } = p.b, tall = s.ny * s.sy; if (tall < 70 || s.look) return; let x0 = 99, x1 = -1, z0 = 99, z1 = -1; const iy = s.ny - 1; for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) if (has(s, ix, iy, iz)) { x0 = Math.min(x0, ix); x1 = Math.max(x1, ix); z0 = Math.min(z0, iz); z1 = Math.max(z1, iz); }
  const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1; if (x1 < 0 || !has(s, cx, iy, cz)) return; const c = s.cell0 + local(s, cx, iy, cz), X = ((x0 + x1 + 1) / 2 - s.nx / 2) * s.sx, Z = ((z0 + z1 + 1) / 2 - s.nz / 2) * s.sz, W = (x1 - x0 + 1) * s.sx, D = (z1 - z0 + 1) * s.sz, h = dice(s.id, s.seed, 41), hue = colour(look.wall), trim = colour(look.trim), beacon = pack(1, 0.06, 0.03), m = Math.min(W, D); let y = tall;
  const tier = (name: string, w: number, d: number, high: number, tint: number, group = 0): void => { p.part(name, c, X, y + high / 2, Z, w, high, d, { tint, group }); y += high; }, light = (yy: number): void => p.part('box_beacon', c, X, yy, Z, 0.5, 0.6, 0.5, { tint: beacon });
  if (s.style === 'deco') { // a wedding cake, then copper or a lantern
    const n = 2 + (h & 1); for (let i = 0; i < n; i++) { const k = 0.78 - i * 0.2; tier('box_stone', W * k, D * k, 4.2 - i * 0.6, hue); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const q of [-0.3, 0, 0.3]) p.part('box_glass', c, X + a * W * k * 0.5 + b * W * k * q, y - 1.9, Z + b * D * k * 0.5 + a * D * k * q, a ? 0.12 : W * k * 0.12, 2.3, a ? D * k * 0.12 : 0.12, { group: 1 }); p.part('box_stone', c, X, y, Z, W * k + 0.7, 0.45, D * k + 0.7, { tint: trim, group: 1 }); }
    const k = 0.78 - n * 0.2 + 0.1; if (h & 2) { p.part('hip_seam', c, X, y, Z, W * k, m * 0.42, D * k, { tint: pack(0.13, 0.27, 0.22) }); y += m * 0.42 - 1; } p.part('needle', c, X, y, Z, 1.6, 15, 1.6, { tint: pack(0.44, 0.40, 0.30) }); light(y + 15.2);
  } else if (s.style === 'glass') { // the glass goes on a storey above the roof, in it plant and masts
    if (h & 1) { const e = 5.2 + 3 * d1(h); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { p.part('box_louvre', c, X + a * (W / 2 - 0.9), y + e / 2, Z + b * (D / 2 - 0.9), a ? 0.3 : W - 1.8, e, a ? D - 1.8 : 0.3, { tint: colour(look.trim) }); p.part('box_metal', c, X + a * (W / 2 - 0.9), y + e, Z + b * (D / 2 - 0.9), a ? 0.6 : W - 1.2, 0.3, a ? D - 1.2 : 0.6, { tint: pack(0.42, 0.43, 0.44), group: 1 }); } y += e; }
    else if (m > 20) { tier('box_louvre', W * 0.62, D * 0.62, 5.5, colour(look.frame)); tier('box_metal', W * 0.64, D * 0.64, 0.35, pack(0.42, 0.43, 0.44)); }
    if (tall > 110) { const q = m * 0.18; for (const k of h & 4 ? [-1, 1] : [0]) { p.part('mast', c, X + k * q, tall + 4.4, Z, 1, 1.3 + d1(h), 1); p.part('box_beacon', c, X + k * q, tall + 4.4 + 10.2 * (1.3 + d1(h)), Z, 0.4, 0.5, 0.4, { tint: beacon }); } }
  } else if (tall > 90 && m > 20) { tier('box_concrete', W * 0.56, D * 0.5, 6.2, hue); tier('box_louvre', W * 0.4, D * 0.36, 3, pack(0.30, 0.31, 0.32)); light(y + 0.3); }
  for (const [a, b] of [[x0, z0], [x1, z1]] as const) if (has(s, a, iy, b)) p.part('box_beacon', s.cell0 + local(s, a, iy, b), (a + 0.5 - s.nx / 2) * s.sx + (a === x0 ? -1 : 1) * (s.sx / 2 - 0.5), tall + 1.4, (b + 0.5 - s.nz / 2) * s.sz + (b === z0 ? -1 : 1) * (s.sz / 2 - 0.5), 0.35, 0.5, 0.35, { tint: beacon, group: 1 });
}
function streetLevel(p: Pen): void {
  const { s, look } = p.b, sd = shaderSeed(s), shops = /retail|brick|walkup|loft|office|flats|paris|tokyo/.test(look.plan), sh = p.b.storeys > 0 ? s.sy / p.b.storeys : s.sy;
  for (const f of SIDES) {
    const { layers, nu: NU, at, dl, du } = gridOf(s, f), m = s.mask, w = f < 2 ? s.sz : s.sx, bays = p.b.bays[f < 2 ? 0 : 2], bw = w / bays, nb = NU * bays, half = NU * w / 2, z0 = look.plan === 'retail' ? 0.36 : look.plan === 'tokyo' ? 0.55 : look.plan === 'office' || look.plan === 'flats' ? 0.42 : 0.38;
    for (let l = 0; l < (m ? layers : 1); l++) for (let u = 0; u < NU; u++) { const c = at + l * dl + u * du; if (m && (!m[c] || (l > 0 && m[c - dl]))) continue; const cell = s.cell0 + c, plane = planeOf(s, f, l), yaw = FACES[f].q;
      for (let k = 0; k < bays; k++) {
        const col = u * bays + k; if (col < 1 || col > nb - 2 || !shops) continue; const h = dice(col >> 1, 4, sd * 8 + f), acc = accentOf(col, true, sd, f), along = (col + 0.5) * bw - half; if (d0(h) < 0.30 && look.plan !== 'paris' && look.plan !== 'tokyo') { const [ax, az] = onFace(s, f, plane, along, 0.02); p.part('awning', cell, ax, (sh / 3.75 - 1) * 2.6, az, bw * 0.98, 1, 0.9, { yaw, tint: colour(acc), group: 1 }); }
        if ((col & 1) === 0 && col + 1 <= nb - 1 && look.plan !== 'loft') { const id = Math.floor(d1(h) * 31.99), [ax, az] = onFace(s, f, plane, along + bw / 2, z0 + 0.06); p.part('sign', cell, ax, (look.plan === 'retail' || look.plan === 'tokyo' ? 3.32 : 3.02) * sh / 3.75, az, bw * 1.86, 0.52, 0.09, { yaw, tint: colour(acc), extra: id, group: 2 }); }
        if (d2(h) < (look.plan === 'tokyo' ? 0.8 : 0.1) && (col & 1) === 1) { const [ax, az] = onFace(s, f, plane, along - bw / 2, 0.2); const tall = look.plan === 'tokyo' ? 5.5 : 2.6; p.part('blade', cell, ax, sh + tall / 2 + 0.2, az, 1.6, tall, look.plan === 'tokyo' ? 1.25 : 0.8, { yaw, extra: (Math.floor(d0(h) * 97) + 5) % SHOPS.length, group: 1 }); }
      }
    }
  }
}
function onWalls(p: Pen): void {
  const { s, look } = p.b, sd = shaderSeed(s), sh = s.sy / p.b.storeys, ac = /brick|walkup|flats|tokyo|loft/.test(look.plan) ? (look.plan === 'tokyo' ? 0.35 : 0.13) : 0; if (!ac) return; const escape = look.plan === 'walkup' || (look.plan === 'brick' && sd % 3 !== 0);
  for (const f of SIDES) { const { layers, nu: NU, nv: NV, at, dl, du, dv } = gridOf(s, f), m = s.mask, w = f < 2 ? s.sz : s.sx, bays = p.b.bays[f < 2 ? 1 : 3], bw = w / bays, half = NU * w / 2, col0 = escape && f === [0, 4, 1, 5][sd & 3] ? NU >> 1 : -1;
    for (let l = 0; l < (m ? layers : 1); l++) for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) { const c = at + l * dl + u * du + v * dv; if (m && (!m[c] || (l > 0 && m[c - dl]))) continue; const cell = s.cell0 + c, plane = planeOf(s, f, l), yaw = FACES[f].q;
      for (let q = 0; q < p.b.storeys; q++) { const row = v * p.b.storeys + q; if (row < 1) continue; if (u === col0) { const [ax, az] = onFace(s, f, plane, (u + 0.5) * w - half, 0); p.part('escape', cell, ax, row * sh, az, Math.min(1, w / 6), sh / 3.75, 1, { yaw: yaw, group: 1 }); }
        for (let k = 0; k < bays; k++) { const col = u * bays + k, h = dice(col, row, sd * 8 + f + 3000); if (d0(h) < ac) { const [ax, az] = onFace(s, f, plane, (col + 0.5) * bw - half + (look.plan === 'tokyo' ? 0.8 : 0), look.plan === 'tokyo' ? 0.42 : 0.18); p.part('window_ac', cell, ax, row * sh + (look.plan === 'tokyo' ? 0.1 : 1.0), az, 1, 1, 1, { yaw, group: 3 }); } } } } }
}
const ATTIC = 4.2, INSET = 2.0, ZINC = pack(0.24, 0.265, 0.29); // the grey roofs of Paris: steep below, dormers in every other bay, flat on top, chimneys on the party walls
/** The steep part over n cells of face f, from column u0 on. */
export function slopes(p: Pen, f: number, plane: number, y: number, u0: number, n: number, cell: number, flags = 0): void {
  const { s } = p.b, w = f < 2 ? s.sz : s.sx, half = (f < 2 ? s.nz : s.nx) * w / 2, yaw = FACES[f].q, [x, z] = onFace(s, f, plane, (u0 + n / 2) * w - half, 0.1); p.part('slope_seam', cell, x, y + 0.1, z, n * w, ATTIC, INSET, { yaw, tint: ZINC, flags });
  const bays = p.b.bays[f < 2 ? 1 : 3], bw = w / bays; for (let k = (u0 * bays) & 1; k < n * bays; k += 2) { const [dx, dz] = onFace(s, f, plane, (u0 * bays + k + 0.5) * bw - half, -0.1); p.part('dormer', cell, dx, y + 0.55, dz, 1, 1, 1, { yaw, tint: ZINC, group: 1, flags }); }
}
/** What closes the attic where the roof next to it is gone: the masonry of a party wall. */
export function partyWall(p: Pen, f: number, plane: number, y: number, u: number, cell: number): void {
  const { s, look } = p.b, w = f < 2 ? s.sz : s.sx, nu = f < 2 ? s.nz : s.nx, lo = u ? 0 : INSET, hi = u < nu - 1 ? 0 : INSET, along = w - lo - hi, [x, z] = onFace(s, f, plane, (u + 0.5 - nu / 2) * w + (lo - hi) / 2, -0.2); // the slopes close what is left at the eaves
  p.part('box_brick', cell, x, y + ATTIC / 2, z, f < 2 ? 0.3 : along, ATTIC, f < 2 ? along : 0.3, { tint: colour(look.wall) });
}
function mansard(p: Pen): void {
  const { s, look } = p.b; edges(s, (f, plane, top, u0, n, cell) => slopes(p, f, plane, top * s.sy, u0, n, cell, MERGED));
  for (const r of roofs(s)) {
    const rim = (dx: number, dz: number): number => (has(s, r.ix + dx, r.iy, r.iz + dz) ? 0 : INSET - 0.1), x0 = rim(-1, 0), x1 = s.sx - rim(1, 0), z0 = rim(0, -1), z1 = s.sz - rim(0, 1), x = (r.ix - s.nx / 2) * s.sx, z = (r.iz - s.nz / 2) * s.sz, y = (r.iy + 1) * s.sy, hh = dice(r.ix, r.iz, s.id);
    p.part('box_seam', r.cell, x + (x0 + x1) / 2, y + ATTIC - 0.1, z + (z0 + z1) / 2, x1 - x0, 0.35, z1 - z0, { tint: ZINC }); if (d0(hh) < 0.55) p.part('pots', r.cell, x + s.sx / 2, y + ATTIC - 0.6, z + s.sz / 2, 1, 1.1, 1, { yaw: d1(hh) < 0.5 ? 0 : Math.PI / 2, tint: colour(look.wall), group: 1 });
  }
}
/** Every part of a house has a roof of its own: the highest one a gable or a hip, a wing that leans against a higher part a lean-to, wings that meet run into each other. */
function houseRoof(p: Pen): void {
  const { s, look } = p.b, k = dice(s.id, s.seed, 5), clay = look.plan === 'mission' || look.plan === 'stucco', kind = clay ? 'claytile' : 'shingle', tint = colour(clay ? [0.34, 0.14, 0.075] : [[0.075, 0.073, 0.07], [0.13, 0.10, 0.08], [0.10, 0.115, 0.13], [0.17, 0.085, 0.06]][k & 3] as Vec3), home = s.style === 'house', { nx, nz } = s; let top = true;
  for (let iy = s.ny - 1; iy >= 0; iy--) {
    const free = new Uint8Array(nx * nz), high = (x: number, z: number): boolean => has(s, x, iy + 1, z), y = (iy + 1) * s.sy - 0.05; let left = 0, all = true; for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { if (!has(s, x, iy, z)) all = false; else if (!high(x, z)) { free[x + nx * z] = 1; left++; } } if (!left) continue;
    if (all && left < nx * nz) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) if ((x === 0 || z === 0 || x === nx - 1 || z === nz - 1) && high(x, z)) all = false;
    while (left) {
      let a = 0, x0 = 0, x1 = nx - 1, z0 = 0, z1 = nz - 1; if (all) left = 0; else {
        for (let p0 = 0; p0 < nx * nz; p0++) { const u = p0 % nx, v = (p0 - u) / nx; let wide = nx; for (let w = v; w < nz && wide; w++) { let n = 0; while (n < wide && u + n < nx && free[u + n + nx * w]) n++; wide = n; const area = n * (w - v + 1); if (area > a) { a = area; x0 = u; x1 = u + n - 1; z0 = v; z1 = w; } } }
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) free[x + nx * z] = 0; left -= a;
      }
      const W = (x1 - x0 + 1) * s.sx, D = (z1 - z0 + 1) * s.sz, cx = ((x0 + x1 + 1) / 2 - nx / 2) * s.sx, cz = ((z0 + z1 + 1) / 2 - nz / 2) * s.sz, cell = s.cell0 + local(s, (x0 + x1) >> 1, iy, (z0 + z1) >> 1);
      /** What stands beside it at +x, -x, +z, -z: 2 = a higher wall all along, 1 = something as high, 0 = nothing. */
      const side = (dx: number, dz: number): number => { let up = true, any = false; for (let i = dx ? z0 : x0; i <= (dx ? z1 : x1); i++) { const x = dx > 0 ? x1 + 1 : dx < 0 ? x0 - 1 : i, z = dz > 0 ? z1 + 1 : dz < 0 ? z0 - 1 : i; if (!high(x, z)) up = false; if (has(s, x, iy, z)) any = true; } return up ? 2 : any ? 1 : 0; };
      const next = [side(1, 0), side(-1, 0), side(0, 1), side(0, -1)], wall = next.findIndex((v, i) => v === 2 && next[i ^ 1] === 0 && (i < 2 ? W <= D + 0.1 : D <= W + 0.1));
      if (wall >= 0) { // a lean-to, away from the wall
        const out = wall ^ 1, F = [[1, 0], [-1, 0], [0, 1], [0, -1]][out], yaw = [Math.PI / 2, -Math.PI / 2, 0, Math.PI][out], long = wall < 2 ? D : W, deep = (wall < 2 ? W : D) + 0.55, ex = cx + F[0] * (W / 2 + 0.55), ez = cz + F[1] * (D / 2 + 0.55); p.part('slope_' + kind, cell, ex, y, ez, long + 1.1, Math.min(1.05, deep * 0.2), deep, { yaw, tint });
        if (home) p.part('gutter', cell, ex - F[0] * (deep / 2 - 0.05), y + 0.02, ez - F[1] * (deep / 2 - 0.05), long + 1.2, 1, deep, { yaw, group: 2 }); continue;
      }
      const along = W === D ? next[0] + next[1] >= next[2] + next[3] : W > D, B = along ? D : W, [e1, e0] = along ? [next[0], next[1]] : [next[2], next[3]], grow = (v: number): number => (v ? B / 2 : 0.55), L = (along ? W : D) + grow(e0) + grow(e1), off = (grow(e1) - grow(e0)) / 2, rise = B * (clay ? 0.22 : 0.34), yaw = along ? 0 : Math.PI / 2, x = cx + (along ? off : 0), z = cz + (along ? 0 : off);
      p.part(((k & 4 && !clay) || (e0 && e1) ? 'gable_' : 'hip_') + kind, cell, x, y, z, L, all ? Math.min(rise, s.sy * 0.8) : rise, B + 1.1, { yaw, tint }); if (home) p.part('gutter', cell, x, y + 0.02, z, L + 0.1, 1, B + 1.2, { yaw, group: 2 });
      if (top && !clay) p.part('chimney', cell, cx + (along ? L * 0.22 : B * 0.1), y + 0.05 + rise * 0.45, cz + (along ? B * 0.1 : L * 0.22), 0.9, 1.1, 0.9, { group: 1 }); top = false;
    }
  }
}
function name(p: Pen, hero: number): void { // landmarks carry their name along the top, in pieces that go with the wall behind them
  const { s } = p.b; if (hero < 0) return; const first = s.nx * s.sx >= s.nz * s.sz ? 4 : 0;
  for (const f of [first, first + 1]) {
    const { nu, nv, at, du, dv } = gridOf(s, f), cw = f < 2 ? s.sz : s.sx, w = nu * cw * 0.62, n = Math.min(15, Math.ceil(nu * 0.62)), plane = planeOf(s, f, 0);
    for (let i = 0; i < n; i++) { const along = ((i + 0.5) / n - 0.5) * w, c = at + Math.floor(along / cw + nu / 2) * du + (nv - 1) * dv, [x, z] = onFace(s, f, plane, along, 0.9); if (!s.mask || s.mask[c]) p.part('letters', s.cell0 + c, x, s.ny * s.sy - 1.6, z, w / n, w / 8, 0.2, { yaw: FACES[f].q, extra: HERO_SIGN + hero, group: 1, mode: MODE.part, seed: i | (n << 8) | (1 << 12) }); }
  }
}
export function dress(p: Pen, hero: number): void {
  const { s, look } = p.b; if (s.look === 'mansard') { rim(p); mansard(p); } else { rim(p); if (s.style === 'house' || s.look === 'mission') houseRoof(p); else if (look.plan !== 'blank') { roofPlant(p); crown(p); } }
  streetLevel(p); onWalls(p); if (s.look === 'brownstone') for (const f of [4, 5]) for (let u = 0; u < s.nx; u++) { const ix = f === 4 ? u : s.nx - 1 - u, iz = f === 4 ? s.nz - 1 : 0; if (!has(s, ix, 0, iz)) continue; const [x, z] = onFace(s, f, s.nz / 2, (u + 0.5 - s.nx / 2) * s.sx - s.sx * 0.26, 0.05); p.part('stoop', s.cell0 + local(s, ix, 0, iz), x, 0, z, 1, 1, 1, { yaw: FACES[f].q, tint: colour(houseHue(look.wall, ix, shaderSeed(s))), group: 2 }); } name(p, hero);
}
