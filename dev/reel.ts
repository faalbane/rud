/**
 * Motion on paper: contact sheets of a crash for whoever judges it. Every picture carries the seconds since the hit, the speed of the world, metres from the lens to the wreck, its share of the width, and a tick over the wreck.
 * In a page of the game: const { reel } = await import('/dev/reel.ts'); return reel(2, 'needle', { hands: 'hunt', from: -0.5, n: 24, every: 0.15 })
 * from: seconds before (negative) or after the first contact, in seconds of the player. hands: off | up | hunt | new | collect (scripts/measure.ts). The same dive every time: a dry run finds the moment of the hit first.
 */
import type { InputFrame, SimEvent, SimView, Vec3 } from '../src/types.ts';
import { encodeReplay, makeReplay } from '../src/sim/replay.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const W = window as any; W.process ??= { argv: [], cpuUsage: () => ({ user: 0, system: 0 }) };
type Hand = (s: any) => InputFrame;
export interface Reel { hands?: string; from?: number; n?: number; every?: number; cols?: number; dt?: number; /** Speed of the world on top of its own, 1 = as played. */ rate?: number; /** No display. */ bare?: boolean; /** Pixels of the longer side that are really drawn: 960, or as many as a phone has. */ px?: number; /** Replaces the camera. */ eye?: (s: SimView, i: number) => { p: Vec3; at: Vec3; fov: number } | null; seed?: number; burn?: boolean; /** Start at a phase instead ('settled' for the tour). */ phase?: string }

const step = (s: any): number => s.step as number;
export async function hand(name: string, seed = 5): Promise<Hand> {
  const M = await import('../scripts/measure.ts'), none = (): InputFrame => ({ sx: 0, sy: 0, burn: false, boom: false });
  return name === 'off' ? none : name === 'up' ? () => ({ sx: 0, sy: 7, burn: false, boom: false }) : name === 'hunt' ? (M.hunter as Hand) : name === 'collect' ? (M.collector as Hand) : name === 'new' ? (M.beginner(seed) as Hand) : name === 'left' ? () => ({ sx: -7, sy: 0, burn: false, boom: false }) : name === 'right' ? () => ({ sx: 7, sy: 0, burn: false, boom: false }) : none;
}
const known = new Map<string, number>();
/** Drops in and stops `from` seconds of the player before or after the first contact. */
export async function cue(place: number, zone: string | [number, number], o: Reel = {}): Promise<{ hit: number }> {
  const R = W.__rud, g = R.game, h = await hand(o.hands ?? 'off', o.seed), fly = R.pilot(zone, { place, burn: o.burn }), key = `${place} ${zone} ${o.burn}`, from = o.from ?? -0.5, go = () => { R.dropIn(place, zone); g.autopilot = (s: SimView) => (s.sinceImpact >= 0 ? h(s) : fly(s)); };
  await R.all(place); let hit = known.get(key); if (hit === undefined) { go(); R.until((s: any) => s.sinceImpact >= 0); hit = step(g.s.sim) - g.s.sim.sinceImpact; known.set(key, hit!); }
  go(); if (from < 0) R.until((s: any) => step(s) >= hit! + from * 60); else R.until((s: any) => s.sinceImpact >= 0 && s.crashSeconds >= from); return { hit: hit! };
}
/** n pictures, `every` seconds apart, on one sheet as large as the screen's own pixels. */
export async function reel(place: number, zone: string | [number, number], o: Reel = {}): Promise<string> {
  const R = W.__rud, g = R.game, at = await cue(place, zone, o); if (o.phase) R.until(o.phase); return strip({ ...o, hit: at.hit });
}
export function strip(o: Reel & { hit?: number }): string {
  const R = W.__rud, g = R.game, E = g.engine, n = o.n ?? 24, every = o.every ?? 0.15, cols = o.cols ?? 6, dt = o.dt ?? 1 / 60, K = innerWidth < innerHeight ? 4 : 2, view = E.canvas as HTMLCanvasElement, hud = document.getElementById('hud') as HTMLCanvasElement;
  R.unsheet(); const paper = document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'sheet' })), w = Math.floor((innerWidth * K) / cols), h = Math.round((w * innerHeight) / innerWidth); paper.width = innerWidth * K; paper.height = h * Math.ceil(n / cols); paper.style.cssText = `position:fixed;left:0;top:0;width:100%;z-index:999`; document.body.style.background = '#000';
  const x = paper.getContext('2d')!, D = g.director, up = D.update, draw = E.render, log: string[] = [], heard: string[] = []; x.fillStyle = '#000'; x.fillRect(0, 0, paper.width, paper.height); { const k = Math.max(1.3, (o.px ?? 960) / Math.max(w, h)); E.setFixed({ w: Math.round(w * k), h: Math.round(h * k) }); } // the shape of the screen: the camera of a phone held upright is another one
  let i = 0; if (o.eye) D.update = (f: any, ev: readonly SimEvent[]) => { up.call(D, f, ev); const e = o.eye!(f.sim, i), c = E.camera; if (e) { c.position.set(...e.p); c.up.set(0, 1, 0); c.lookAt(...e.at); c.fov = e.fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); D.focus.set(...e.at); } };
  const frame = (d: number) => { const k = o.rate && g.s ? o.rate / g.s.sim.timeScale : 1; g.frame(d * k); for (const e of g.events as SimEvent[]) if (['boom', 'boomReady', 'explosion', 'wave', 'cluster', 'clusterEnd', 'pickup', 'slam', 'impact', 'medal', 'settled'].includes(e.t)) heard.push(e.t === 'explosion' ? e.kind + Math.round(e.radius) : e.t); if (D.cut) heard.push('CUT ' + (D.crash?.why ?? '')); };
  for (; i < n; i++) {
    const k = i ? Math.max(1, Math.round(every / dt)) : 1; E.render = () => {}; for (let j = 0; j < k - 2; j++) frame(dt); E.render = draw; if (k > 1) frame(dt); frame(dt);
    const X = (i % cols) * w, Y = Math.floor(i / cols) * h; x.drawImage(view, X, Y, w - 2, h - 2); if (!o.bare) x.drawImage(hud, X, Y, w - 2, h - 2);
    const s = g.s?.sim as any, c = E.camera, p = s?.rocket.pos as Vec3; if (!s) continue; const T = s.sinceImpact >= 0 ? s.crashSeconds : (step(s) - (o.hit ?? step(s))) / 60, d = Math.hypot(p[0] - c.position.x, p[1] - c.position.y, p[2] - c.position.z), wide = (2 * d * Math.tan((c.fov * Math.PI) / 360) * c.aspect), size = D.crash?.size ?? 24;
    const v = c.position.clone().set(...p).project(c), seen = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; if (seen) { const a = X + (v.x * 0.5 + 0.5) * w, b = Y + (0.5 - v.y * 0.5) * h; x.fillStyle = '#0ff'; x.beginPath(); x.moveTo(a, Y + 9); x.lineTo(a - 6, Y); x.lineTo(a + 6, Y); x.fill(); x.fillRect(X, b - 5, 5, 10); }
    x.font = `600 ${Math.round(h * 0.052)}px sans-serif`; x.textAlign = 'right'; x.lineWidth = 4; x.strokeStyle = '#000'; x.fillStyle = '#0ff'; const t = `${T.toFixed(2)}s x${s.timeScale.toFixed(2)} ${d.toFixed(0)}m ${Math.round((size / wide) * 100)}%${seen ? '' : ' OUT'}`; x.strokeText(t, X + w - 8, Y + h - 10); x.fillText(t, X + w - 8, Y + h - 10);
    x.getImageData(0, 0, 1, 1); // wait for the card: without one of its own the machine would still be drawing when the picture is taken
    if (heard.length) log.push(`${T.toFixed(2)} ${[...new Set(heard)].join(',')}`); heard.length = 0;
  }
  E.setFixed(null); D.update = up; return `${g.s?.sim.total} ${log.join(' | ')}${g.s ? ` code ${encodeReplay(makeReplay(g.s.sim, 'Reel'))}` : ''}`; // npx tsx scripts/camera.ts --codes <code> flies the very same run
}
/** Single hits: a dry run lists the vehicles that get it and how hard; the n-th hardest within `within` seconds is then filmed from 8 m at one sixth of the speed. */
export async function hits(place: number, zone: string | [number, number], o: Reel & { nth?: number; far?: number; within?: number; type?: string; /** A thing of the street instead of a vehicle: hydrant, lamp, tree. */ prop?: string; lead?: number; side?: number } = {}): Promise<string> {
  const R = W.__rud, g = R.game, list: { step: number; pos: Vec3; vel: Vec3; k: number; type: string; id: number }[] = [], cueing = { ...o, from: 0 }; const a = await cue(place, zone, cueing), E = g.engine, draw = E.render; E.render = () => {};
  for (let i = 0; i < 60 * (o.within ?? 6) && g.s.sim.phase === 'crash'; i++) { g.frame(1 / 60); for (const e of g.events as SimEvent[]) if (e.t === 'vehicle' && e.first) list.push({ step: step(g.s.sim), pos: [...e.pos], vel: [...e.vel], k: e.impulse, type: g.s.sim.layout.vehicles[e.id].type, id: e.id }); else if (e.t === 'prop' && o.prop && g.s.sim.layout.props[e.id].type === o.prop) list.push({ step: step(g.s.sim), pos: [...e.pos], vel: [...e.vel], k: 1, type: o.prop, id: -1 }); } E.render = draw;
  const L = list.filter((q) => (o.prop ? q.type === o.prop : q.id >= 0 && (!o.type || q.type === o.type))).sort((p, q) => q.k - p.k), q = L[o.nth ?? 0]; if (!q) return `no hit; ${list.length} in all: ${list.map((v) => v.type).join(' ')}`;
  await cue(place, zone, cueing); E.render = () => {}; while (step(g.s.sim) < q.step - (o.lead ?? 6) && g.s.sim.phase === 'crash') g.frame(1 / 120); E.render = draw; g.director.cut = true;
  const far = o.far ?? 8, l = Math.hypot(q.vel[0], q.vel[2]) || 1, side = o.side ?? 1, eye: Vec3 = [q.pos[0] + (q.vel[2] / l) * far * side + (q.vel[0] / l) * far * 0.35, Math.max(1.7, q.pos[1] + 1.4), q.pos[2] - (q.vel[0] / l) * far * side + (q.vel[2] / l) * far * 0.35];
  const back = strip({ n: 12, every: 0.1, cols: 4, rate: 1 / 6, bare: true, ...o, eye: (s) => { const b = s.bodies.find((v) => v.kind === 'vehicle' && v.ref === q.id); return { p: eye, at: b && Math.hypot(b.pos[0] - eye[0], b.pos[2] - eye[2]) < 26 ? [...b.pos] as Vec3 : q.pos, fov: 62 }; }, hit: a.hit });
  return `${q.type} ${q.k.toFixed(2)} at ${q.pos.map(Math.round)}, ${((q.step - a.hit) / 60).toFixed(2)} s; ${back}`;
}
/** The film of a run: a contact sheet of what the clip or the replay shows, `every` seconds apart (of the film), from `from` on. */
export async function film(place: number, zone: string | [number, number], o: Reel & { tall?: boolean; /** Only shots of this name (kerb, dash, impact, tour...). */ at?: string } = {}): Promise<string> {
  const R = W.__rud, g = R.game; await cue(place, zone, { ...o, from: 0 }); R.until(() => g.summary, 1 / 30, 9000); const code = g.summary.code as string; R.unsheet();
  const H = g.clipHost(), tall = !!o.tall, w = tall ? 540 : 960, h = tall ? 960 : 540, secs = await H.begin(code, 'TEST', w, h, null), n = o.n ?? 24, cols = o.cols ?? 6, every = o.every ?? secs / n, from = o.from ?? 0, K = tall || innerWidth < innerHeight ? 4 : 2, paper = document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'sheet' })), cw = Math.floor((innerWidth * K) / cols), ch = Math.round((cw * h) / w), x = paper.getContext('2d')!, log: string[] = [];
  paper.width = innerWidth * K; paper.height = ch * Math.ceil(n / cols); paper.style.cssText = `position:fixed;left:0;top:0;z-index:99;width:${innerWidth}px`; x.fillStyle = '#000'; x.fillRect(0, 0, paper.width, paper.height);
  const E = g.engine, draw = E.render, dt = 1 / 30, label = () => (g.clip?.dir.tour ? 'tour' : g.clip?.film.label ?? '') as string; let next = from, was = '';
  for (let i = 0, k = 0; k < n && i * dt < secs; i++) {
    const t = i * dt, on = !o.at || label().includes(o.at), show = on && t >= next; if (!(on && t + dt >= next)) E.render = () => {}; const c = H.frame(t, dt); E.render = draw; if (o.at && label() !== was) { was = label(); next = t + 0.3; continue; } if (!show) continue; next = Math.max(next + every, t + dt);
    const X = (k % cols) * cw, Y = Math.floor(k / cols) * ch; x.drawImage(c, X, Y, cw - 2, ch - 2); x.font = `600 ${Math.round(ch * 0.05)}px sans-serif`; x.lineWidth = 4; x.strokeStyle = '#000'; x.fillStyle = '#0ff'; const say = `${t.toFixed(2)} ${label()}`; x.strokeText(say, X + 6, Y + ch - 10); x.fillText(say, X + 6, Y + ch - 10); x.getImageData(0, 0, 1, 1); log.push(say); k++;
  }
  H.end(); return `${secs.toFixed(1)} s: ${log.join(' | ')}`;
}
/** Up there: from so many seconds after LAUNCH on, with BURN held (burn: false = coasting). */
export async function orbit(place: number, zone: string | [number, number], o: Reel = {}): Promise<string> { const R = W.__rud; await R.all(place); R.autopilot(zone, { place, burn: o.burn ?? true }); R.skip(o.from ?? 3); return strip({ ...o, hit: 0 }); }
/** What a crash costs the main thread, module by module: median and the three dearest frames of the first `seconds`, with what happened in them. Everything is drawn. */
export async function prices(place: number, zone: string | [number, number], o: Reel & { seconds?: number } = {}): Promise<string> {
  const R = W.__rud, g = R.game; await cue(place, zone, { ...o, from: o.from ?? -0.5 }); const parts = Object.entries(g.stage.parts as Record<string, { m: any }>).filter(([, p]) => p.m), T = new Map<string, number[]>(), undo: (() => void)[] = [], what: string[] = []; let now: Record<string, number> = {};
  const watch = (name: string, m: any, f: string) => { const was = m[f]; if (typeof was !== 'function') return; const own = Object.hasOwn(m, f); m[f] = (...a: unknown[]) => { const t = performance.now(); try { return was.apply(m, a); } finally { now[name] = (now[name] ?? 0) + performance.now() - t; } }; undo.push(() => { if (own) m[f] = was; else delete m[f]; }); };
  for (const [k, p] of parts) { watch(k, p.m, 'update'); watch(k, p.m, 'onEvents'); } watch('director', g.director, 'update'); const px = g.engine.renderer.getContext() as WebGL2RenderingContext, one = new Uint8Array(4);
  for (let i = 0; i < 60 * (o.seconds ?? 8); i++) { now = {}; g.frame(1 / 60); px.readPixels(0, 0, 1, 1, px.RGBA, px.UNSIGNED_BYTE, one); what.push([...new Set((g.events as SimEvent[]).map((e) => (e.t === 'explosion' ? `${e.kind}${Math.round(e.radius)}` : e.t)))].join(',')); for (const [k, v] of Object.entries(now)) { let a = T.get(k); if (!a) T.set(k, (a = [])); a[i] = v; } }
  undo.forEach((f) => f()); return [...T].map(([k, a]) => { const L = Array.from(a, (v) => v ?? 0), s = [...L].sort((x, y) => y - x), top = s.slice(0, 3).map((v) => { const i = L.indexOf(v); return `${v.toFixed(1)} (${(i / 60 - 0.5).toFixed(2)} s ${what[i].slice(0, 60)})`; }); return { k, m: s[0], t: `${k} ${s[s.length >> 1].toFixed(2)} | ${top.join(' | ')}` }; }).sort((a, b) => b.m - a.m).map((r) => r.t).join('\n');
}
