/** Draws places as pictures: node --import tsx scripts/map.ts [n ...]  ->  shots/map-<id>.svg, and says what is wrong with them. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { laneX } from '../src/sim/city.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
import { layoutOf, PLACES, streetsOf } from '../src/sim/places/index.ts';
import { coverAt, heightAt, landHalf, shoreAt } from '../src/sim/places/land.ts';
import { audit, reach } from './audit.ts';

const FILL: Record<string, string> = { glass: '#4aa3ff', concrete: '#c9c6bf', brick: '#b5543a', deco: '#e0b060', brutalist: '#777', retail: '#5fc08a', warehouse: '#8d9db0', parking: '#999', stadium: '#fff', deck: '#5b5f66', tank: '#ff4a3c', container: '#c70', billboard: '#fff', canopy: '#ff8a00', house: '#cda', crane: '#ff6a1a', ship: '#3f6fa0', greenhouse: '#7f9', cooling: '#ddd', dome: '#eee', silo: '#fff' };
const GROUND = ['#16405c', '#3b3d40', '#2c4a2c', '#46583a', '#6d6a3f', '#7d6f56', '#dfe8ee'], esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
for (const n of process.argv.length > 2 ? process.argv.slice(2).map(Number) : PLACES.map((p) => p.n)) {
  const t0 = performance.now(), L = layoutOf(n), ms = performance.now() - t0, b = L.bounds, x0 = b.x0 - 60, z0 = b.z0 - 60, W = b.x1 + 60 - x0, H = b.z1 + 60 - z0, half = landHalf(L.land), out: string[] = [];
  const at = (x: number, z: number, yaw: number, w: number, d: number, extra: string) => out.push(`<rect x="${-w / 2}" y="${-d / 2}" width="${w}" height="${d}" transform="translate(${x.toFixed(1)},${z.toFixed(1)}) rotate(${((-yaw * 180) / Math.PI).toFixed(1)})" ${extra}/>`);
  for (let z = Math.floor(z0 / 8) * 8; z < z0 + H; z += 8) for (let x = Math.floor(x0 / 8) * 8, from = x, last = ''; x <= x0 + W + 8; x += 8) { const wet = shoreAt(L.land, x + 4, z + 4) < 0, h = heightAt(L.land, x + 4, z + 4), c = Math.abs(x) > half || Math.abs(z) > half || x > x0 + W ? '' : wet ? GROUND[0] : h > 4 ? `hsl(35,22%,${(24 + Math.min(h, 120) / 3).toFixed(0)}%)` : GROUND[coverAt(L.land, x + 4, z + 4) || 1]; if (c !== last) { if (last) out.push(`<rect x="${from}" y="${z}" width="${x - from}" height="8.3" fill="${last}"/>`); from = x; last = c; } }
  for (const s of streetsOf(L)) out.push(s.axis === 0 ? `<rect x="${s.lo}" y="${s.line - 10}" width="${s.hi - s.lo}" height="20" fill="#1d1f22"/>` : `<rect x="${s.line - 10}" y="${s.lo}" width="20" height="${s.hi - s.lo}" fill="#1d1f22"/>`);
  for (const t of L.tunnels) out.push(t.axis === 0 ? `<rect x="${t.lo}" y="${t.line - 9}" width="${t.hi - t.lo}" height="18" fill="#000" stroke="#0ff" stroke-width=".7"/>` : `<rect x="${t.line - 9}" y="${t.lo}" width="18" height="${t.hi - t.lo}" fill="#000" stroke="#0ff" stroke-width=".7"/>`);
  for (const s of [...L.structures].sort((p, q) => p.y + p.ny * p.sy - q.y - q.ny * q.sy)) {
    const h = s.ny * s.sy, solid = (ix: number, iz: number) => { for (let iy = 0; iy < s.ny; iy++) if (!s.mask || s.mask[ix + s.nx * (iz + s.nz * iy)]) return true; return false; };
    if (s.mask && s.nx * s.nz < 120) { out.push(`<g transform="translate(${s.x.toFixed(1)},${s.z.toFixed(1)}) rotate(${((-s.yaw * 180) / Math.PI).toFixed(1)})" fill="${FILL[s.style]}" fill-opacity="${(0.4 + Math.min(0.6, h / 200)).toFixed(2)}">`); for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) if (solid(ix, iz)) out.push(`<rect x="${((ix - s.nx / 2) * s.sx).toFixed(1)}" y="${((iz - s.nz / 2) * s.sz).toFixed(1)}" width="${s.sx.toFixed(1)}" height="${s.sz.toFixed(1)}"/>`); out.push('</g>'); }
    at(s.x, s.z, s.yaw, s.nx * s.sx, s.nz * s.sz, `fill="${s.mask && s.nx * s.nz < 120 ? 'none' : FILL[s.style]}" fill-opacity="${(0.4 + Math.min(0.6, h / 200)).toFixed(2)}" stroke="${s.explosive ? '#f00' : s.hero ? '#fff' : '#000'}" stroke-width="${s.explosive ? 1.4 : 0.6}"`);
    if (s.explosive) out.push(`<circle cx="${s.x}" cy="${s.z}" r="${s.explosive.radius}" fill="none" stroke="#f33" stroke-width=".5" stroke-dasharray="3 3"/>`);
  }
  for (const v of L.vehicles) at(v.axis === 0 && v.mode ? laneX(v, 0) : v.x, v.axis === 2 && v.mode ? laneX(v, 0) : v.z, v.yaw, VEHICLES[v.type].w, VEHICLES[v.type].l, `fill="${v.type === 'tanker' ? '#f33' : v.mode === 1 ? '#7f7' : v.mode === 2 ? '#fa3' : '#ff5'}"`);
  for (const p of L.props) out.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.z.toFixed(1)}" r="1.3" fill="${p.type === 'tree' || p.type === 'palm' ? '#3b5' : '#f6f'}"/>`);
  for (const z of L.zones) out.push(`<circle cx="${z.x}" cy="${z.z}" r="${z.r}" fill="none" stroke="#fff" stroke-dasharray="5 4"/><text x="${z.x}" y="${z.z + z.r + 13}" fill="#fff" font-size="13" text-anchor="middle" font-family="sans-serif">${esc(z.name)}</text>`);
  for (const p of L.pickups) out.push(`<circle cx="${p.x}" cy="${p.z}" r="${p.stage === 'approach' ? 40 : 7.5}" fill="${p.type === 'x4' || p.type === 'x2' ? '#0f8' : p.type === 'heartbreaker' ? '#f0a' : p.type === 'crashbreaker' ? '#f80' : p.type === 'fuel' ? '#0cf' : '#fd0'}" fill-opacity=".8" stroke="#000"/><text x="${p.x}" y="${p.z - 10}" fill="#fff" font-size="10" text-anchor="middle" font-family="sans-serif">${p.type} ${p.y.toFixed(0)}</text>`);
  for (const a of L.airborne) out.push(`<circle cx="${a.x}" cy="${a.z}" r="4" fill="#fff"/>`); for (const v of L.visitors) out.push(`<polyline points="${v.path.map((p) => `${p[0]},${p[2]}`).join(' ')}" fill="none" stroke="#9ff" stroke-width=".6"/>`);
  mkdirSync('shots', { recursive: true }); writeFileSync(`shots/map-${L.def.id}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${z0} ${W} ${H}" width="${Math.round(W)}" height="${Math.round(H)}" style="background:#0c1a26">${out.join('')}</svg>`);
  console.log(`${n} ${L.def.name}: ${ms.toFixed(0)} ms, ${L.structures.length} structures, ${L.totalCells} cells, ${L.vehicles.length} vehicles, ${L.props.length} props, worth ${(L.worth / 1e9).toFixed(1)} B, highest ${(b.y1 - 4).toFixed(0)} m; moving ${L.vehicles.filter((v) => v.mode === 1).length}, crawling ${L.vehicles.filter((v) => v.mode === 2).length}`);
  const [fuel] = L.pickups, course = (Math.atan2(-fuel.x, fuel.z) * 180) / Math.PI; console.log('   straight dives that catch a sign:', L.pickups.filter((p) => p.stage === 'crash').map((p) => `${p.type} ${(100 * reach(L, p, course)).toFixed(0)} %`).join(', '));
  for (const w of audit(L)) console.log('  ', w);
}
