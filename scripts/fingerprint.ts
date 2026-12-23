/** One short word for everything in a layout that a run can depend on. node --import tsx scripts/fingerprint.ts --write puts the finished places into tests/places.json. */
import { readFileSync, writeFileSync } from 'node:fs';
import type { PlaceLayout } from '../src/types.ts';

export function fingerprint(L: PlaceLayout): string {
  let a = 0x811c9dc5, b = 0x1000193; const eat = (v: unknown): void => {
    if (typeof v === 'number') { const s = Number.isInteger(v) ? String(v) : v.toFixed(6); for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 0x01000193) >>> 0; b = Math.imul(b ^ s.charCodeAt(i) ^ (a >>> 9), 0x85ebca6b) >>> 0; } a = Math.imul(a ^ 44, 0x01000193) >>> 0; }
    else if (typeof v === 'string') { for (let i = 0; i < v.length; i++) { a = Math.imul(a ^ v.charCodeAt(i), 0x01000193) >>> 0; b = Math.imul(b ^ v.charCodeAt(i) ^ (a >>> 9), 0x85ebca6b) >>> 0; } }
    else if (v instanceof Uint8Array || v instanceof Int8Array || Array.isArray(v)) for (const x of v) eat(x); else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) if ((v as Record<string, unknown>)[k] !== undefined) { eat(k); eat((v as Record<string, unknown>)[k]); } else; else eat(String(v));
  };
  eat(L.structures); eat(L.vehicles); eat(L.props); eat(L.pickups); eat(L.airborne); eat(L.visitors); eat(L.tunnels); eat(L.land); eat(L.blocks); eat([L.donut, L.base, L.biped]); return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
if (process.argv[1]?.endsWith('fingerprint.ts')) {
  const { layoutOf, NOWHERES, PLACES } = await import('../src/sim/places/index.ts'), file = new URL('../tests/places.json', import.meta.url), old = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>, want = process.argv.slice(2).filter((s) => !s.startsWith('-'));
  for (const p of [...PLACES, ...NOWHERES]) { const f = fingerprint(layoutOf(p.n)); console.log(p.id, f, old[p.id] === f ? 'as released' : old[p.id] ? 'CHANGED' : 'new'); if (process.argv.includes('--write') && (!want.length || want.includes(p.id))) old[p.id] = f; }
  if (process.argv.includes('--write')) writeFileSync(file, JSON.stringify(old, null, 1) + '\n');
}
