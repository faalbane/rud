/** Where the signs of a place could stand: node --import tsx scripts/signs.ts <n>. Street corners and roofs 60 to 250 m around the obvious target, with the share of straight dives that would catch them. The four that matter are then written into the place by hand. */
import { layoutOf, streetsOf } from '../src/sim/places/index.ts';
import { shoreAt } from '../src/sim/places/land.ts';
import { reach } from './audit.ts';

for (const n of process.argv.slice(2).map(Number)) {
  const L = layoutOf(n), [fuel] = L.pickups, course = (Math.atan2(-fuel.x, fuel.z) * 180) / Math.PI, T = L.zones[0], sx = Math.sin((course * Math.PI) / 180), sz = -Math.cos((course * Math.PI) / 180), near = (x: number, z: number, r: number) => L.vehicles.filter((v) => (v.x - x) ** 2 + (v.z - z) ** 2 < r * r).length;
  const inside = (x: number, y: number, z: number) => L.structures.some((s) => { const c = Math.cos(s.yaw), q = Math.sin(s.yaw), ex = x - s.x, ez = z - s.z, lx = ex * c - ez * q, lz = ex * q + ez * c; return Math.abs(lx) < (s.nx * s.sx) / 2 + 5 && Math.abs(lz) < (s.nz * s.sz) / 2 + 5 && y - 5 < s.y + s.ny * s.sy && y + 5 > s.y && !(s.mask && s.look); });
  const spots = new Map<string, [number, number, number]>(); for (const s of streetsOf(L)) for (let a = s.lo; a <= s.hi; a += 16) { const x = s.axis === 0 ? a : s.line, z = s.axis === 0 ? s.line : a; spots.set(`${x},${z}`, [x, 8, z]); }
  const all = [...spots.values()].filter(([x, y, z]) => { const d = Math.hypot(x - T.x, z - T.z); return d > 60 && d < 260 && !inside(x, y, z) && shoreAt(L.land, x, z) > 3; }).map(([x, y, z]) => ({ x, y, z, down: Math.round((x - T.x) * sx + (z - T.z) * sz), cars: near(x, z, 40), open: reach(L, { x, y, z }, course) }));
  const show = (what: string, list: typeof all) => console.log(`  ${what}: ${list.slice(0, 12).map((s) => `(${s.x}, ${s.z}) ${(s.open * 100).toFixed(0)} % ${s.cars} cars ${s.down > 0 ? '+' : ''}${s.down}`).join('; ')}`);
  console.log(`${n} ${L.def.name}, course ${course.toFixed(0)}, ${all.length} spots`); show('hidden', all.filter((s) => s.open < 0.02).sort((a, b) => b.cars - a.cars)); show('half open', all.filter((s) => s.open > 0.08 && s.open < 0.35).sort((a, b) => b.cars - a.cars)); show('open', all.filter((s) => s.open > 0.6).sort((a, b) => b.cars - a.cars));
}
