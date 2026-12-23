// What a crash report of macOS says, in thirty lines: node tools/ips.mjs file.ips
import { readFileSync } from 'node:fs';
const t = readFileSync(process.argv[2], 'utf8'), i = t.indexOf('\n'), r = JSON.parse(t.slice(i + 1)), im = r.usedImages ?? [];
console.log(`== ${process.argv[2].split('/').pop()}: ${JSON.stringify(r.exception ?? {})} ${JSON.stringify(r.termination ?? {})} ${JSON.stringify(r.asi ?? {})}`.slice(0, 1200));
const show = (th) => { for (const f of (th?.frames ?? []).slice(0, 28)) console.log(`   ${im[f.imageIndex]?.name ?? '?'}  ${f.symbol ?? '0x' + (f.imageOffset ?? 0).toString(16)}${f.symbolLocation ? ' + ' + f.symbolLocation : ''}`); };
const hit = (r.threads ?? []).find((x) => x.triggered) ?? r.threads?.[r.faultingThread ?? 0]; console.log(`thread ${hit?.name ?? hit?.queue ?? hit?.id}`); show(hit);
