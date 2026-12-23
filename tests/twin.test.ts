/** The twin (src/twin): a worker counts the crash, the page looks at a mirror of it. The mirror has to be the simulation in everything a picture may read, whatever the pace and however late the post is. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { SimEvent } from '../src/types.ts';
import { recorded } from '../scripts/same.ts';
import { createSim, decodeReplay, initPhysics, replayInput, type RecordingSim } from '../src/sim/sim.ts';
import { Mirror } from '../src/twin/mirror.ts';
import { Packer } from '../src/twin/pack.ts';

await initPhysics(); const tape = recorded(), types = ['../src/types.ts', '../src/sim/sim.ts'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');

/** The fields of an interface as they stand in the source, so that nobody can add one without this test. */
function fields(name: string): string[] {
  const at = types.search(new RegExp(`export interface ${name}\\b[^{]*\\{`)); assert.ok(at >= 0, `types.ts has no ${name}`); let deep = 0, own = ''; const text = types.slice(types.indexOf('{', at)).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  for (const c of text) { if (c === '}' && --deep === 0) break; if (deep === 1 && !'([<'.includes(c)) own += c; if (c === '{' || c === '(' || c === '[' || c === '<') deep++; else if (c === ')' || c === ']' || c === '>') deep--; }
  return [...own.matchAll(/(?:^|[;{\n])\s*(?:readonly\s+)?(\w+)\??\s*:/g)].map((m) => m[1]);
}
/** Which interface describes what a field of SimView holds, one of them or a list. */
const OF: Record<string, string> = { globe: 'GlobeView', dock: 'DockView', rocket: 'RocketState', stats: 'RunStats', bodies: 'BodyState', clusters: 'ClusterState', orbital: 'OrbitalPiece', pools: 'FuelPool', ledger: 'LedgerItem' };
const SEEN = Object.fromEntries(['SimView', ...Object.values(OF)].map((n) => [n, fields(n)])); SEEN.RecordingSim = [...SEEN.SimView, ...fields('RecordingSim')];
type Any = Record<string, unknown>;
/** The first thing that is not the same (a from the simulation, b from the mirror), or nothing. */
function other(a: unknown, b: unknown, as?: string): string {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return ''; if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return ` is ${String(b)} and not ${String(a)}`;
  if (a instanceof Map) return other([...a.keys()], [...(b as Map<unknown, unknown>).keys()]) || other([...a.values()], [...(b as Map<unknown, unknown>).values()], as);
  if (a instanceof Uint8Array || a instanceof Uint16Array) { if (a.constructor === b.constructor && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from((b as Uint8Array).buffer, (b as Uint8Array).byteOffset, (b as Uint8Array).byteLength))) return ''; }
  if (ArrayBuffer.isView(a) || Array.isArray(a)) { const A = a as ArrayLike<unknown>, B = b as ArrayLike<unknown>; if (A.constructor !== B.constructor) return ' is of another kind'; if (A.length !== B.length) return ` has ${B.length} and not ${A.length}`; for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) { const d = other(A[i], B[i], as); if (d) return `[${i}]${d}`; } return ''; }
  for (const k of as ? SEEN[as] : Object.keys(a)) { const d = other((a as Any)[k], (b as Any)[k]); if (d) return `.${k}${d}`; } return '';
}
/** Everything a picture may read, and what a run is saved with. */
function unlike(sim: RecordingSim, m: RecordingSim): string {
  for (const k of SEEN.RecordingSim) {
    const a = (sim as unknown as Any)[k], b = (m as unknown as Any)[k]; if (typeof a === 'function') continue; if (k === 'layout') { if (a !== b) return 'another layout'; continue; }
    if (k === 'origin') { const A = a as Any, B = b as Any; for (const q of ['lat', 'lon', 'turn']) if (A[q] !== B[q]) return `origin.${q}`; continue; } const d = other(a, b, OF[k]); if (d) return k + d;
  } return '';
}

test('types.ts can be read', () => { assert.ok(SEEN.SimView.length > 50 && SEEN.SimView.includes('vehicleGlass') && SEEN.SimView.includes('origin'), SEEN.SimView.join(' ')); assert.deepEqual(SEEN.BodyState.slice(0, 8), ['id', 'kind', 'ref', 'cell', 'hx', 'hy', 'hz', 'pos']); assert.ok(SEEN.GlobeView.includes('lock')); });

const told = (a: SimEvent[], b: SimEvent[]): string => { const d = other(a, b); return d && `events${d}`; };
test('the mirror is the simulation, in every field, one, two, three and six steps a picture', () => {
  for (const t of tape.runs) {
    const r = decodeReplay(t.code), sim = createSim(r.start), eyes = [1, 2, 3, 6].map((n) => ({ n, from: new Packer(sim), to: new Mirror(sim.start, sim.space), heard: [] as SimEvent[], told: [] as SimEvent[], held: null as ArrayBuffer | null })); let late = 0;
    while (late < 90) {
      sim.tick(sim.phase === 'settled' ? { sx: 0, sy: 0, burn: false, boom: false } : replayInput(r.frames, sim.step)); if (sim.phase === 'settled') late++; const ev = sim.drain();
      for (const e of eyes) {
        e.told.push(...ev); if (sim.step % e.n || (sim.sinceImpact < 0 && !ev.length && sim.step % (e.n * 5))) continue; const x = e.from.pack(e.told, e.held); e.to.read(x); e.held = x.buf; const said = told(e.told, e.to.drain()) || unlike(sim, e.to); e.told = [];
        if (said) assert.fail(`${t.name}, ${e.n} steps a picture, step ${sim.step} (${sim.phase}): ${said}`);
      }
    }
    assert.equal(sim.total, t.total, t.name); sim.free();
  }
});
