// For /dev/place.html: takes a bite out of a building without a crash. const B = await import('/dev/bite.js'); return B.bite('Grand Hotel', { from: 0.35 })
/** The cells within a slanting bite on the side of the lens are gone. The lens looks for a free line of sight, d metres away. name = part of the name of a building, or its number in the list. */
export function bite(name, { from = 0.3, to = 1.4, deep = 0.55, d = 46, up = 6, fov = 55, secs = 1.5, skip = 0 } = {}) {
  const S = window.sim, list = S.layout.structures, tall = (q) => q.ny * q.sy, s = typeof name === 'number' ? list[name] : list.filter((q) => q.name.includes(name)).sort((a, b) => tall(b) - tall(a))[skip];
  if (!s) return { no: name, names: [...new Set(list.filter((q) => q.ny > 6).map((q) => q.name))].slice(0, 80) };
  const mid = s.y + tall(s) * Math.min(0.85, (from + Math.min(1, to)) / 2), R = Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + d, eye = mid + up;
  const free = (x, z) => { let n = 0; for (const q of list) { if (q === s || q.y + tall(q) < mid - 12) continue; const r = Math.hypot(q.nx * q.sx, q.nz * q.sz) / 2, dx = x - s.x, dz = z - s.z, l2 = dx * dx + dz * dz, t = Math.min(1, Math.max(0, ((q.x - s.x) * dx + (q.z - s.z) * dz) / l2)); if (Math.hypot(s.x + dx * t - q.x, s.z + dz * t - q.z) < r + (t > 0.9 ? 8 : 0)) n++; } return n; };
  let best = 99, a = 0; for (let i = 0; i < 32; i++) { const w = s.yaw + Math.PI / 4 + (i / 32) * 6.2832, n = free(s.x + Math.sin(w) * R, s.z + Math.cos(w) * R) + 0.01 * i; if (n < best) { best = n; a = w; } }
  const sun = null; void sun; const c = Math.cos(s.yaw), q = Math.sin(s.yaw), wx = Math.sin(a), wz = Math.cos(a), lx = wx * c - wz * q, lz = wx * q + wz * c; let n = 0;
  for (let y = 0, i = 0; y < s.ny; y++) for (let z = 0; z < s.nz; z++) for (let x = 0; x < s.nx; x++, i++) {
    const h = (y + 0.5) / s.ny, u = ((x + 0.5) / s.nx - 0.5) * 2, v = ((z + 0.5) / s.nz - 0.5) * 2, rag = 0.16 * Math.sin(y * 2.1 + x * 1.7) + 0.14 * Math.sin(z * 2.9 + y * 0.8), k = 2 * deep * Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (h - from) / (to - from))))) ** 0.6; if (h < from || h > to || u * lx + v * lz < 1 - k + rag) continue; S.cellAlive[s.cell0 + i] = 0; n++; }
  window.run(secs); window.cam(s.x + wx * R, eye, s.z + wz * R, s.x, mid - 3, s.z, fov);
  return { name: s.name, style: s.style, mat: s.mat, look: s.look, cells: s.cells, gone: n, size: [s.nx, s.ny, s.nz], at: [Math.round(s.x), Math.round(s.z)], blocked: Math.floor(best), sides: `${lx.toFixed(1)},${lz.toFixed(1)}` };
}
/** Looks at a building from `d` metres before its edge, h metres up; turn: from its own front (local +z), anticlockwise. */
export function view(name, { d = 40, h = 3, turn = 0.7, ty = null, fov = 60, skip = 0, secs = 0 } = {}) {
  const list = window.sim.layout.structures, s = list.filter((q) => q.name.includes(name))[skip]; if (!s) return { no: name }; const R = Math.hypot(s.nx * s.sx, s.nz * s.sz) / 2 + d, a = s.yaw + turn; if (secs) window.run(secs);
  window.cam(s.x + Math.sin(a) * R, h, s.z + Math.cos(a) * R, s.x, ty ?? s.y + (s.ny * s.sy) * 0.4, s.z, fov); return { name: s.name, at: [Math.round(s.x), Math.round(s.z)], yaw: s.yaw, size: [s.nx, s.ny, s.nz, s.sx, s.sy, s.sz] };
}
/** Takes a building down: only a few cells of its lowest floors stay (keep = share of the ground floor). Then the lens as in view(). */
export function fall(name, { keep = 0.2, secs = 2.5, ...o } = {}) {
  const S = window.sim, s = S.layout.structures.filter((q) => q.name.includes(name))[o.skip ?? 0]; if (!s) return { no: name }; const per = s.nx * s.nz;
  const ev = [], n = S.layout.structures.indexOf(s); for (let i = 0; i < s.cells; i++) { const y = Math.floor(i / per), r = Math.abs(Math.sin((s.cell0 + i) * 12.9898) * 43758.5453) % 1; if (r > keep / (1 + y * y * 3) && S.cellAlive[s.cell0 + i]) { S.cellAlive[s.cell0 + i] = 0; if (ev.length < 400) ev.push({ t: 'cell', s: n, c: s.cell0 + i, pos: [s.x, s.y + (y + 0.5) * s.sy, s.z], vel: [0, 0, 0], energy: 0, fate: 'dust' }); } }
  window.fire(ev);
  window.run(secs); return view(name, o);
}
