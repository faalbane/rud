/** Loads every place into the buffers of the buildings without a browser: missing parts, buffers that are too small, triangles, milliseconds.  node --import tsx tools/build/check.ts [place ...] */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Assets, Bay, Model } from '../../src/render/build/assets.ts';
import { Town } from '../../src/render/build/fill.ts';
import type { Store } from '../../src/render/build/store.ts';
import type { Pen } from '../../src/render/build/town.ts';
import { layoutOf } from '../../src/sim/places/index.ts';

const raw = gunzipSync(readFileSync(new URL('../../public/assets/build/quads.bin', import.meta.url))), hl = raw.readUInt32LE(0), head = JSON.parse(raw.subarray(4, 4 + hl).toString()) as { index: Record<string, number[]>; cut: string[]; palette: Record<string, number[]> }, models = new Map<string, Model>(), bays: Bay[] = [], bay = new Map<string, number>(), cut = new Set(head.cut);
for (const [name, [first, count, cls, ...x]] of Object.entries(head.index)) { if (name.startsWith('k:')) models.set(name.slice(2), { first, count, cls, cut: cut.has(name.slice(2)) }); else { bay.set(name, bays.length); bays.push({ layer: bays.length, first, count, w: x[0], h: x[1], room: x[2], span: x[3], blind: [x[4], x[5]] }); } }
const town = new Town(false), places = process.argv.slice(2).map(Number); town.arm({ models, bays, bay, palette: head.palette } as unknown as Assets); let bad = 0;
/** What the quads are spent on: PARTS=1. */
const spent = new Map<string, number>(), pen = (town as unknown as { pen: Pen }).pen, part = pen.part.bind(pen); if (process.env.PARTS) pen.part = (name, ...r): void => { const m = models.get(name); if (m) spent.set(name, (spent.get(name) ?? 0) + m.count * m.cls); part(name, ...r); };
const load = (n: number): [ms: number, worst: number, slices: number] => { const l = layoutOf(n), now = (): number => process.cpuUsage().user / 1000, t = now(); let a = t, worst = 0, k = 0; for (const _ of town.load(l, () => {})) { const b = now(); worst = Math.max(worst, b - a); a = b; k++; } return [now() - t, worst, k]; }; // time of the processor, because the machine has other things to do
for (const n of places.length ? places : [1, 2, 3, 4, 5, 6, 7, 240, 241, 242, 243]) {
  try {
    const first = load(n), again = load(n), l = layoutOf(n), st = town.st, quads = (Object.values(st) as Store[]).reduce((q, s) => q + s.n * s.quads, 0);
    console.log(`${String(n).padStart(3)} ${l.def.name.padEnd(14)} ${l.structures.length} structures ${l.totalCells} cells | ${town.state()} | ${Math.round((quads * 2) / 1000)}k triangles | ${first.map((x) => x.toFixed(1)).join(' / ')} ms, again ${again.map((x) => x.toFixed(1)).join(' / ')}`); if ((Object.values(st) as Store[]).some((s) => s.lost)) bad++; if (spent.size) { console.log('    ' + [...spent].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, v]) => `${k} ${Math.round(v / 1000)}k`).join(', ')); spent.clear(); }
  } catch (e) { bad++; console.log(`${n} FAILED ${(e as Error).stack}`); }
}
process.exit(bad ? 1 : 0);
