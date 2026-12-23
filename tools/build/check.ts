/** Loads every place into the buffers of the buildings without a browser: missing parts, buffers that are too small, triangles, milliseconds.  node --import tsx tools/build/check.ts [place ...] */
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { gunzipSync } from 'node:zlib';
import type { Assets, Bay, Model } from '../../src/render/build/assets.ts';
import type { Store } from '../../src/render/build/store.ts';
import type { Pen } from '../../src/render/build/town.ts';
import { layoutOf } from '../../src/sim/places/index.ts';
import type { FrameCtx } from '../../src/render/module.ts';
import type { SimView } from '../../src/types.ts';

registerHooks({ resolve: (at, from, next) => (/\.(woff2|wasm)(\?|$)/.test(at) ? { url: 'data:text/javascript,export default ""', shortCircuit: true } : next(at, from)) }); // the fonts of the signs are the page's business
const { Town } = await import('../../src/render/build/fill.ts'), { RUIN_ROWS } = await import('../../src/render/build/ruin.ts');
const models = new Map<string, Model>(), bays: Bay[] = [], bay = new Map<string, number>(); let palette: Record<string, number[]> = {}, q0 = 0;
for (const f of ['quads.bin', 'ruin.bin']) {
  const raw = gunzipSync(readFileSync(new URL('../../public/assets/build/' + f, import.meta.url))), hl = raw.readUInt32LE(0), head = JSON.parse(raw.subarray(4, 4 + hl).toString()) as { n: number; index: Record<string, number[]>; cut: string[]; palette: Record<string, number[]> }, cut = new Set(head.cut); if (!q0) palette = head.palette;
  for (const [name, [first, count, cls, ...x]] of Object.entries(head.index)) { if (name.startsWith('k:')) models.set(name.slice(2), { first: q0 + first, count, cls, cut: cut.has(name.slice(2)) }); else { bay.set(name, bays.length); bays.push({ layer: bays.length, first: q0 + first, count, w: x[0], h: x[1], room: x[2], span: x[3], blind: [x[4], x[5]] }); } } q0 += head.n;
}
const patches = { first: Math.ceil(q0 / 128) * 128, data: new Float32Array(RUIN_ROWS * 4096), send: (): void => { sent++; }, box: (): Float32Array => new Float32Array([-1, 0, -0.7, 1, 1.4, 0.7]) }; let sent = 0;
const town = new Town(false), places = process.argv.slice(2).map(Number); town.arm({ models, bays, bay, palette, patches } as unknown as Assets); let bad = 0;
/** What the quads are spent on: PARTS=1. */
const spent = new Map<string, number>(), pen = (town as unknown as { pen: Pen }).pen, part = pen.part.bind(pen); if (process.env.PARTS) pen.part = (name, ...r): void => { const m = models.get(name); if (m) spent.set(name, (spent.get(name) ?? 0) + m.count * m.cls); part(name, ...r); };
const load = (n: number): [ms: number, worst: number, slices: number] => { const l = layoutOf(n), now = (): number => process.cpuUsage().user / 1000, t = now(); let a = t, worst = 0, k = 0; for (const _ of town.load(l, () => {})) { const b = now(); worst = Math.max(worst, b - a); a = b; k++; } return [now() - t, worst, k]; }; // time of the processor, because the machine has other things to do
for (const n of places.length ? places : [1, 2, 3, 4, 5, 6, 7, 240, 241, 242, 243]) {
  try {
    const first = load(n), again = load(n), l = layoutOf(n), st = town.st, quads = (Object.values(st) as Store[]).reduce((q, s) => q + s.n * s.quads, 0);
    console.log(`${String(n).padStart(3)} ${l.def.name.padEnd(14)} ${l.structures.length} structures ${l.totalCells} cells | ${town.state()} | ${Math.round((quads * 2) / 1000)}k triangles | ${first.map((x) => x.toFixed(1)).join(' / ')} ms, again ${again.map((x) => x.toFixed(1)).join(' / ')}`); if ((Object.values(st) as Store[]).some((s) => s.lost)) bad++; if (spent.size) { console.log('    ' + [...spent].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, v]) => `${k} ${Math.round(v / 1000)}k`).join(', ')); spent.clear(); }
    if (process.env.FALL) { // everything comes down, one building after the other, a third of its cells per step from the ground up: missing parts, pools that run over, milliseconds
      const alive = new Uint8Array(l.totalCells).fill(1), sim = { cellAlive: alive, cellCluster: new Uint16Array(l.totalCells), clusters: [], bodies: [], rocket: { wrecked: true, pos: [0, 2, 0] }, layout: l } as unknown as SimView; for (const s of l.structures) if (s.mask) for (let i = 0; i < s.cells; i++) alive[s.cell0 + i] = s.mask[i];
      for (const s of process.env.FALL === 'all' ? l.structures : [...l.structures].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, +process.env.FALL)) {
        town.live.reset(); sent = 0; alive.fill(1); for (const q of l.structures) if (q.mask) for (let i = 0; i < q.cells; i++) alive[q.cell0 + i] = q.mask[i]; let worst = 0; const step = (dt: number): void => { sim.rocket.pos[0] += 0.4; const t = process.cpuUsage().user; town.live.update({ sim, alpha: 0, dt } as unknown as FrameCtx); worst = Math.max(worst, process.cpuUsage().user - t); };
        for (let k = 0; k < 3; k++) { for (let i = 0; i < s.cells; i++) if (Math.floor((i / s.cells) * 3) <= k) alive[s.cell0 + i] = 0; for (let j = 0; j < 30; j++) step(1 / 30); } for (let j = 0; j < 90; j++) step(1 / 30); const r = town.live.ruins.all.get(s.id), P = st as unknown as Record<string, Store>;
        console.log(`    ${s.name.slice(0, 26).padEnd(26)} ${(s.look ?? s.style).padEnd(10)} ${s.nx}x${s.ny}x${s.nz} of ${s.sx.toFixed(1)}x${s.sy.toFixed(1)} | ${r ? `${r.kind} ${r.high.toFixed(1)} m, columns ${r.columns}, slots ${r.lying.length}, rows ${r.row}` : 'no ruin'} | pages ${['k8', 'k32', 'c8', 'c32', 'walls'].map((q) => `${q} ${P[q].paged / 32}/${P[q].pages}`).join(' ')} | sent ${sent}, worst step ${(worst / 1000).toFixed(1)} ms`);
      }
    }
  } catch (e) { bad++; console.log(`${n} FAILED ${(e as Error).stack}`); }
}
process.exit(bad ? 1 : 0);
