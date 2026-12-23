/**
 * window.__rud: what tests and photographers need (tools/shot.mjs, tools/mac-probe.mjs). With ?freeze the page only moves through step() and friends;
 * they run the simulation without drawing wherever nobody looks.
 */
import { letters } from './ui/slam.ts';
import type * as THREE from 'three';
import type { InputFrame, Phase, SimView } from './types.ts';
import { diary } from './boot/crew.ts';
import { twinned } from './session.ts';
import type { Game } from './game.ts';
import type { FrameCtx } from './render/module.ts';
import type { StageModule } from './render/stage.ts';
import { angleOf, ballOf, bearingOf } from './sim/globe.ts';
import { layoutOf, placeOf } from './sim/places/index.ts';

type Pilot = (sim: SimView) => InputFrame;
const q7 = (v: number) => Math.max(-7, Math.min(7, Math.round(v))), wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export function expose(g: Game): void {
  const ctx = () => (g as unknown as { ctx: FrameCtx }).ctx, sim = () => g.s?.sim;
  const state = () => ({ state: g.state, screen: g.screen, phase: sim()?.phase, place: sim()?.place, step: sim()?.step, time: +(sim()?.time ?? 0).toFixed(2), sinceImpact: sim()?.sinceImpact, total: sim()?.total, mode: g.director?.mode, tier: g.stage?.engine.quality.tier, ...g.stage?.engine.stats, bodies: sim()?.bodies.length, ready: g.stage?.ready, open: g.stage?.work.open.length, /** figures until GO, 0 = the run is on */ count: g.waiting ? +(g as unknown as { left: number }).left.toFixed(2) : 0, times: { ...g.times }, /** who counts the crash */ twin: twinned() });
  const mute = <T>(work: () => T): T => { const E = g.engine, was = E.render; E.render = () => {}; try { return work(); } finally { E.render = was; } };
  const step = (dt = 1 / 60, n = 1) => { for (let i = 0; i < n; i++) g.frame(dt); return state(); };
  const paper = () => { const s = (document.getElementById('sheet') ?? document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'sheet' }))) as HTMLCanvasElement; s.style.cssText = 'position:fixed;inset:0;z-index:999'; return s; };

  /** Flies round the globe to a place (default: the one the run began towards), dives at a zone of it (or at [x, z]) and uses its crashbreakers. */
  const pilot = (zone: string | [number, number] = 'downtown', o: { place?: number; burn?: boolean; booms?: boolean } = {}): Pilot => (s) => {
    const R = s.rocket, G = s.globe; if (s.sinceImpact >= 0) return { sx: 0, sy: 5, burn: false, boom: (o.booms ?? true) && s.boomReady && s.sinceImpact > 40 };
    if (G) { // the ship puts its nose down by itself once the place is close; until then: no other place, please
      const to = placeOf(o.place ?? s.start.place), c = ballOf(to.lat, to.lon), far = angleOf(G.up, c) * 57.3, other = !!G.lock && G.lock.place !== to.n && far > 12;
      return { sx: q7(bearingOf(G.up, G.ahead, c) * 14), sy: other && G.lock!.angle < 25 ? 4 : 0, burn: far > 30 && R.fuel > 0.3, boom: false };
    }
    if (s.phase !== 'approach' && s.phase !== 'entry') return { sx: 0, sy: 0, burn: false, boom: false };
    const z = Array.isArray(zone) ? { x: zone[0], z: zone[1] } : (s.layout.zones.find((k) => k.id === zone) ?? s.layout.zones[0] ?? { x: 0, z: 0 }), dx = z.x - R.pos[0], dy = 12 - R.pos[1], dz = z.z - R.pos[2];
    return { sx: q7(-wrap(Math.atan2(-dx, -dz) - R.yaw) * 60), sy: q7((Math.atan2(dy, Math.hypot(dx, dz)) - R.pitch) * 60), burn: o.burn ?? s.phaseTime > 1.5, boom: false };
  };

  Object.assign(window, { __rud: {
    game: g, get stage() { return g.stage; }, state, step, /** The performance report, as it goes onto the clipboard. */ report: () => g.report(), freeze: (on = true) => g.freeze(on), pilot,
    /** LAUNCH, and fly by itself. */
    autopilot(zone: string | [number, number] = 'downtown', o: { place?: number; burn?: boolean; booms?: boolean } = {}) { g.autopilot = pilot(zone, o); g.start(o.place); return state(); },
    dropIn(place: number, zone: string | [number, number] = 'downtown', o = {}) { g.autopilot = pilot(zone, o); g.dropIn(place); return state(); }, retry() { g.retry(); return state(); },
    /** Resolves when everything is built (place = also filled with that place). */
    async all(place?: number) { const S = g.stage; if (place) await S.finish(place); while (S.ready < 0) await new Promise((ok) => setTimeout(ok, 30)); return state(); },
    extras: () => g.stage.extras(),
    /** Fly a recorded run: live = with the camera a player would have had, otherwise the edited replay. */
    play(code: string, live = true) { if (live) g.fly(code); else g.watch({ code, name: 'TEST', score: 0 }); return state(); },
    /** Shot list of the film being shown. */
    film: () => { const f = g.s?.film ?? null; return f && f.cuts.map((c) => `${c.from}-${c.to} hit ${c.hit} ${c.m?.kind ?? ''} [${c.kinds.join(' ')}]`).join('\n'); },
    /** Run without drawing until a phase, a state of the game or a condition, then draw one frame. */
    until(p: Phase | string | ((s: SimView) => boolean), dt = 1 / 30, max = 6000) { const ok = () => (typeof p === 'function' ? !!g.s && p(g.s.sim) : g.s?.sim.phase === p || g.state === p); mute(() => { for (let i = 0; i < max && !ok(); i++) g.frame(dt); }); g.frame(dt); g.frame(dt); return state(); },
    /** Carry on for so many seconds without drawing, then draw. */
    skip(seconds: number, dt = 1 / 30) { mute(() => { for (let t = 0; t < seconds; t += dt) g.frame(dt); }); g.frame(dt); g.frame(1e-3); return state(); },
    /** Park the camera anywhere for a beauty shot. */
    shot(p: [number, number, number], l: [number, number, number], fov = 50) { const c = g.engine.camera, D = g.director, up = D.update.bind(D); D.update = () => { c.position.set(...p); c.up.set(0, 1, 0); c.lookAt(...l); c.fov = fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); D.focus.set(...l); }; g.engine.post.cut = true; g.frame(1 / 60); g.frame(1 / 60); D.update = up; return state(); },
    /** Contact sheet of n frames `every` seconds apart, over the page. */
    sheet(n: number, every: number, cols = 4, dt = 1 / 30, /** width of one picture: more than its share of the window, for a phone */ w = innerWidth / cols) {
      const s = paper(), h = (w * innerHeight) / innerWidth, x = s.getContext('2d')!, view = g.engine.canvas, hud = document.getElementById('hud') as HTMLCanvasElement, log: string[] = []; s.width = Math.round(w * cols); s.height = Math.ceil(h * Math.ceil(n / cols));
      if (cols > 1) g.engine.setFixed({ w: Math.round(w * 1.25), h: Math.round(h * 1.25) }); // no point shading pixels a thumbnail throws away
      for (let i = 0; i < n; i++) { const k = Math.max(1, Math.round(every / dt)); mute(() => { for (let j = 0; j < k - 2; j++) g.frame(dt); }); g.frame(dt); if (k > 1) g.frame(dt); const X = (i % cols) * w, Y = Math.floor(i / cols) * h; x.drawImage(view, X, Y, w - 1, h - 1); x.drawImage(hud, X, Y, w - 1, h - 1); log.push(`${sim()?.phase ?? ''}/${g.director.mode}`); }
      if (cols > 1) g.engine.setFixed(null); return log.join(' ');
    },
    /** Contact sheet of an exported clip, one frame every `every` seconds: the real pipeline without the encoder. */
    async clipSheet(code: string, tall = false, every = 1.2, cols = tall ? 8 : 4) {
      const H = g.clipHost(), w = tall ? 540 : 960, h = tall ? 960 : 540, secs = await H.begin(code, 'TEST', w, h, null), n = Math.ceil(secs / every), W = innerWidth / cols, K = (W * h) / w, s = paper(), x = s.getContext('2d')!, log: string[] = []; s.width = innerWidth; s.height = Math.ceil(K * Math.ceil(n / cols));
      for (let i = 0, k = 0; k < n; i++) { const t = i / 30, show = t >= k * every, soon = show || (i + 1) / 30 >= k * every, c = soon ? H.frame(t, 1 / 30) : mute(() => H.frame(t, 1 / 30)); if (show) { x.drawImage(c, (k % cols) * W, Math.floor(k / cols) * K, W - 1, K - 1); log.push(`${t.toFixed(1)} ${g.clip?.dir.tour ? 'tour' : g.clip?.film.label}`); k++; } }
      H.end(); return `${secs.toFixed(1)} s: ${log.join(' | ')}`;
    },
    unsheet() { document.getElementById('sheet')?.remove(); }, letters,
    /** Every program: what it belongs to, when it was asked for, compiled and drawn first, and what that cost the card (ms). */
    programs: () => g.stage.warm.built.map((b) => ({ ...b })),
    /** What the two workers have done: trade, asked for, finished, ms they were at it. */
    crew: () => diary,
    /** What the work behind the picture has cost the main thread so far, dearest first: ms, the longest step, steps. */
    bill: () => [...g.stage.work.bill].map(([k, b]) => [k, Math.round(b[0]), Math.round(b[1]), b[2]] as const).sort((a, b) => b[1] - a[1]),
    /** What filling every module with a place costs the main thread: ms in all, the longest slice (2 ms is the rule), slices. */
    loads(place: number) {
      const l = layoutOf(place), rows: string[] = []; for (const [slot, p] of Object.entries((g.stage as unknown as { parts: Record<string, { m: StageModule | null; local: boolean }> }).parts)) {
        if (!p.m || !p.local) continue; let all = 0, most = 0, n = 0; const work = p.m.load(l); for (;;) { const t = performance.now(), over = work.next().done, ms = performance.now() - t; all += ms; most = Math.max(most, ms); n++; if (over) break; } rows.push(`${slot} ${all.toFixed(1)} ms, longest ${most.toFixed(1)}, ${n} slices`); }
      return rows.join('\n');
    },
    /** Draw calls and triangles per module (including its shadow pass), dearest first. */
    cost() {
      const E = g.engine, mods = E.scene.children.filter((o) => !(o as THREE.Light).isLight && o !== E.sun.target), was = mods.map((o) => o.visible), rows: string[] = [];
      const hide = (keep: THREE.Object3D | null) => mods.forEach((o, i) => { o.visible = o === keep && was[i]; }), draw = () => { E.shadowDirty = true; E.render(ctx()); return { ...E.stats }; };
      hide(null); const zero = draw(); mods.forEach((o, i) => { if (!was[i]) return; hide(o); const c = draw(); rows.push(`${String(c.triangles - zero.triangles).padStart(8)} tris ${String(c.calls - zero.calls).padStart(4)} calls  ${o.name || `#${i}`}`); });
      mods.forEach((o, i) => { o.visible = was[i]; }); return rows.sort().reverse().join('\n');
    },
  } });
}
