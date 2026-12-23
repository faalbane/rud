/** What makes an ordinary building out of walls: corners, parapets, cornices, roofs full of machines, awnings, signs, fire escapes, air conditioners. Every part belongs to a cell and goes when it goes. */
import type { StructureDef, Vec3 } from '../../types.ts';
import { MERGED } from './glsl.ts';
import { HERO_SIGN, SHOPS } from './signs.ts';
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

const CORNERS = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
function rim(p: Pen): void {
  const { s, look } = p.b, hue = colour(look.wall);
  edges(s, (f, plane, top, u0, n, cell) => {
    const w = f < 2 ? s.sz : s.sx, half = (f < 2 ? s.nz : s.nx) * w / 2, mid = (u0 + n / 2) * w - half, y = top * s.sy, yaw = FACES[f].q, whole = top === s.ny || n > 1, put = (name: string, sx: number, yy: number, flags: number, c: number, m: number, g = 0): void => { const [x, z] = onFace(s, f, plane, m, 0); p.part(name, c, x, yy, z, sx, 1, 1, { yaw, tint: hue, flags, group: g }); };
    if (look.edge !== 'none') put('parapet_' + look.edge, n * w + 0.02, y, MERGED, cell, mid); if (look.cornice && whole) { put(look.cornice, n * w + 1.1, y, MERGED, cell, mid); if (look.cornice !== 'cornice_deco' && s.look !== 'mansard') for (let k = 0; k < n; k++) put(look.cornice === 'cornice_wood' ? 'brackets' : 'dentils', w / 7.6, y, MERGED, cell, (u0 + k + 0.5) * w - half, 2); }
  });
  if (look.corner === 'none') return; const name = 'corner_' + look.corner, whole = !s.mask;
  for (let ix = 0; ix < s.nx; ix++) for (let iz = 0; iz < s.nz; iz++) for (const [dx, dz] of CORNERS) { if (whole && (ix !== (dx > 0 ? s.nx - 1 : 0) || iz !== (dz > 0 ? s.nz - 1 : 0))) continue; // posts as tall as the corner is free
    let from = -1; for (let iy = 0; iy <= s.ny; iy++) { const free = iy < s.ny && has(s, ix, iy, iz) && !has(s, ix + dx, iy, iz) && !has(s, ix, iy, iz + dz); if (free && from < 0) from = iy; else if (!free && from >= 0) { const x = (ix + (dx > 0 ? 1 : 0) - s.nx / 2) * s.sx, z = (iz + (dz > 0 ? 1 : 0) - s.nz / 2) * s.sz; p.part(name, s.cell0 + local(s, ix, from, iz), x, from * s.sy, z, 1, (iy - from) * s.sy, 1, { yaw: dx < 0 ? (dz > 0 ? 0 : -Math.PI / 2) : dz > 0 ? Math.PI / 2 : Math.PI, tint: hue, flags: MERGED }); from = -1; } }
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
    if (i === 0) at(r, 'stairhouse', ox * 0.5, oz * 0.5, { yaw, group: 0, tint: colour(p.b.look.wall) }); else if (a < 0.20) { at(r, 'chiller', ox, oz, { yaw, group: 1 }); at(r, 'duct', -ox * 0.6, -oz * 0.6 + 2, { yaw, group: 2 }); } else if (a < 0.32) at(r, 'coolers', ox, oz, { yaw, group: 1 }); else if (a < 0.44) { at(r, 'vents', ox, oz, { yaw, group: 2 }); at(r, 'split', -ox, -oz, { yaw, group: 2 }); } else if (a < 0.52) at(r, 'skylight', ox * 0.4, oz * 0.4, { yaw, group: 1 }); else if (a < 0.60) at(r, 'solar', ox * 0.2, oz * 0.2, { yaw: 0, group: 1 }); else if (a < 0.68) at(r, 'duct', ox * 0.3, oz * 0.3, { yaw, group: 1 }); else if (a < 0.8) { at(r, 'split', ox, oz, { yaw, group: 2 }); at(r, 'split', ox + 1.3, oz, { yaw, group: 2 }); at(r, 'dishes', -ox, -oz, { yaw, group: 2 }); }
    if ((s.style === 'brick' || s.style === 'deco') && i === 1 && tall > 14 && tall < 70 && d0(seed) < 0.75) { at(r, 'watertank', 0, 0, { group: 0 }); at(r, 'tanklegs', 0, 0, { group: 1 }); }
    if (!mast && r.iy === s.ny - 1 && tall > 45 && a > 0.7) { mast = true; at(r, 'mast', ox, oz, { group: 0 }, [1, 1.2 + b, 1]); at(r, 'panels', ox, oz, { group: 2 }, [1, 1, 1], 5); at(r, 'box_beacon', ox, oz, { group: 0, tint: pack(1, 0.06, 0.03) }, [0.25, 0.35, 0.25], 10 * (1.2 + b)); }
  });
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
function mansard(p: Pen): void {
  const { s, look } = p.b, h = 4.2, inset = 2.0, zinc = pack(0.24, 0.265, 0.29); // the grey roofs of Paris: steep below, dormers in every bay, chimneys on the party walls
  edges(s, (f, plane, top, u0, n, cell) => { const w = f < 2 ? s.sz : s.sx, half = (f < 2 ? s.nz : s.nx) * w / 2, y = top * s.sy, yaw = FACES[f].q, mid = (u0 + n / 2) * w - half, [x, z] = onFace(s, f, plane, mid, 0.1); p.part('slope_seam', cell, x, y + 0.1, z, n * w, h, inset, { yaw, tint: zinc, flags: MERGED });
    const bays = p.b.bays[f < 2 ? 1 : 3], bw = w / bays; for (let k = (u0 * bays) & 1; k < n * bays; k += 2) { const [dx, dz] = onFace(s, f, plane, (u0 * bays + k + 0.5) * bw - half, -0.1); p.part('dormer', cell, dx, y + 0.55, dz, 1, 1, 1, { yaw, tint: zinc, group: 1, flags: MERGED }); } });
  for (const r of roofs(s)) { const x = (r.ix + 0.5 - s.nx / 2) * s.sx, z = (r.iz + 0.5 - s.nz / 2) * s.sz, y = (r.iy + 1) * s.sy, hh = dice(r.ix, r.iz, s.id); p.part('box_seam', r.cell, x, y + h - 0.1, z, s.sx, 0.35, s.sz, { tint: zinc }); if (d0(hh) < 0.55) p.part('pots', r.cell, x, y + h - 0.6, z, 1, 1.1, 1, { yaw: d1(hh) < 0.5 ? 0 : Math.PI / 2, tint: colour(look.wall), group: 1 }); }
}
function houseRoof(p: Pen): void {
  const { s, look } = p.b, W = s.nx * s.sx, D = s.nz * s.sz, y = s.ny * s.sy, k = dice(s.id, s.seed, 5), clay = look.plan === 'mission' || look.plan === 'stucco', kind = clay ? 'claytile' : 'shingle', c: Vec3 = clay ? [0.34, 0.14, 0.075] : [[0.075, 0.073, 0.07], [0.13, 0.10, 0.08], [0.10, 0.115, 0.13], [0.17, 0.085, 0.06]][k & 3] as Vec3, along = W >= D, L = along ? W : D, B = along ? D : W, rise = B * (clay ? 0.22 : 0.34), cell = s.cell0 + local(s, 0, s.ny - 1, 0);
  p.part((k & 4 && !clay ? 'gable_' : 'hip_') + kind, cell, 0, y - 0.05, 0, L + 1.1, rise, B + 1.1, { yaw: along ? 0 : Math.PI / 2, tint: colour(c) }); if (!clay) p.part('chimney', cell, W * 0.22, y + rise * 0.45, D * 0.1, 0.9, 1.1, 0.9, { group: 1 });
  if (s.style === 'house') p.part('gutter', cell, 0, y - 0.03, 0, L + 1.2, 1, B + 1.2, { yaw: along ? 0 : Math.PI / 2, group: 2 });
}
function name(p: Pen, hero: number): void { // landmarks carry their name along the top
  const { s } = p.b; if (hero < 0) return; const f = s.nx * s.sx >= s.nz * s.sz ? 4 : 0; for (const side of [f, f + 1]) { const w = (side < 2 ? s.nz * s.sz : s.nx * s.sx) * 0.62, plane = side < 2 ? s.nx / 2 : s.nz / 2, [x, z] = onFace(s, side, plane, 0, 0.9), n = FACES[side].n, ix = n[0] > 0 ? s.nx - 1 : n[0] < 0 ? 0 : s.nx >> 1, iz = n[2] > 0 ? s.nz - 1 : n[2] < 0 ? 0 : s.nz >> 1; if (!has(s, ix, s.ny - 1, iz)) continue; p.part('letters', s.cell0 + local(s, ix, s.ny - 1, iz), x, s.ny * s.sy - 1.6, z, w, w / 8 * 1.0, 0.2, { yaw: FACES[side].q, extra: HERO_SIGN + hero, group: 1 }); }
}
export function dress(p: Pen, hero: number): void {
  const { s, look } = p.b; if (s.look === 'mansard') { rim(p); mansard(p); } else { rim(p); if (s.style === 'house' || s.look === 'mission') houseRoof(p); else if (look.plan !== 'blank') roofPlant(p); }
  streetLevel(p); onWalls(p); if (s.look === 'brownstone') { const [x, z] = onFace(s, 4, s.nz / 2, (0.5 - s.nx / 2) * s.sx + 1, 0.1); p.part('stoop', s.cell0 + local(s, 0, 0, s.nz - 1), x, 0, z, 1, 1, 1, { tint: colour(look.wall), group: 1 }); } name(p, hero);
}
