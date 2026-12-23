/**
 * Everything drawn over the picture while something flies, falls or breaks. This file only decides what is on: the parts live next to it.
 *   flight   cockpit.ts (speed, height, tank): one place on the screen from the launch to the hit. What changes on the way down does it by height (descent.ts), each thing at its own
 *   globe    signs.ts (places, ring ship, Moon), worldmap.ts, tags.ts (satellites, pickups), coach.ts (hints, thumbs)
 *   dive     dive.ts (name and goal, signs over targets, where you will hit)
 *   crash    tally.ts (total, goals, multiplier, crashbreaker, last seconds), flags.ts (price tags), tags.ts (traffic, falling satellites)
 *   always   messages.ts: one at a time
 * Rules: nothing in the middle third of a dive, no radar in the crash, at most three price tags, no two things on top of each other (Stage.take, Stage.free).
 */
import { DOOM_SHOW, GLOBE, LUNAR, STACK } from '../config.ts';
import type { Hud, HudFrame } from '../contracts.ts';
import { past, WAY } from '../descent.ts';
import { realHeight } from '../fall.ts';
import { isDoom } from '../sim/score.ts';
import type { DoomCause, GlobeView, Vec3 } from '../types.ts';
import { Coach, SAID, hands as controls, keepThumbs, thumbs } from './coach.ts';
import { count } from './count.ts';
import { Cockpit } from './cockpit.ts';
import { Dive } from './dive.ts';
import { DockScope } from './dockscope.ts';
import { LAST, brand, endCard, replayTag, title, verdict } from './finale.ts';
import { Flags, wreckIn } from './flags.ts';
import { Gauges } from './gauges.ts';
import { CALM, Stage, clamp, lerp, easeOut, keycap, smooth, text, type Ctx } from './ink.ts';
import { pad } from './input.ts';
import { Messages } from './messages.ts';
import './remarks.ts';
import { Signs } from './signs.ts';
import { slam, slamWidth, tidyLetters, warmSlam, warmSome } from './slam.ts';
import { Tags } from './tags.ts';
import { Tally } from './tally.ts';
import { voyage } from './voyage.ts';
import { WorldMap } from './worldmap.ts';

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', FIGURES = '0123456789', SUM = `$${FIGURES},`;
/** What a crash writes and how large, most urgent first; the sizes are those of the parts that write it, near enough (see pick() in slam.ts). */
function vocabulary({ W, q, tall, p, u, ml, mr }: Stage): Parameters<typeof warmSlam>[1] {
  const em = slamWidth('$512,340,000', { tabular: true }), room = W - ml - mr, total = Math.min((tall ? 11.5 : 11) * q, (tall ? room : W * 0.48) / em), tag = tall ? p : Math.max(u, 0.72), goal = Math.max(14.5, 2.7 * q), strip = Math.max(17, 3.9 * q), count = Math.max(strip * 1.5, tall ? 50 : 0), last = Math.max(52, 13.5 * q), medal = Math.max(26, 5.4 * q);
  return [[SUM, 'gold', 900, total], [SUM, 'glint', 900, total], [SUM, 'gold', 900, 27 * tag], [ABC, 'sign', 900, Math.max(18, 3.4 * q)], ['CRASHBEKIN', 'sign', 700, strip], ['CRASHBEKIN', 'ink', 700, strip], [FIGURES, 'sign', 900, count], [FIGURES, 'ink', 900, count], [`${SUM}.MILON`, 'cash', 900, goal], ['TOBRNZESILVGDKP.', 'sign', 700, goal], [`${ABC.toLowerCase()}${ABC}${FIGURES}()&-.'`, 'sign', 700, 20 * tag], [`${ABC}${FIGURES}×-.`, 'gold', 900, (tall ? 6.4 : 5.8) * q], ['×1234.', 'white', 900, total * 0.85], ['BRONZE', 'bronze', 900, medal], ['SILVER', 'white', 900, medal], ['CRASHBEK', 'ink', 900, strip * 1.2], ['CRASHBEK', 'sign', 900, strip * 1.2], ['543', 'white', 900, last], ['21', 'red', 900, last], [SUM, 'gold', 900, Math.min((tall ? 17 : 16) * q, (room * 0.96) / em)]];
}

export function createHud(): Hud {
  const st = new Stage(), map = new WorldMap(), signs = new Signs(), cockpit = new Cockpit(), dive = new Dive(), tally = new Tally(), flags = new Flags(), tags = new Tags(), said = new Messages(), dock = new DockScope(), gauges = new Gauges(), coach = new Coach();
  /** Seconds, all -1 until they happen: first contact, end of the tour's count, silence after the end of the world, end card. */
  let now = 0, warmed = 0, /** Until then no signs over the globe: something worth looking at is going on. */ mute = -1, /** The same for the small ones on what flies about. */ hush = -1, crashAt = -1, overAt = -1, silentAt = -1, endAt = -1, tourAt = -1, quiet = 0, last: DoomCause = 'silo', /** Space has been down since before there was anything to set off: that press does not count. */ stuck = false, /** Opacity of the instruments; -1: the first picture is still to come. */ flightA = -1, /** This run begins in the middle of the fall: there is no Earth to be shown first, and whatever belongs to the town is there from the first picture on. */ drop = false, /** The globe as it was last seen, for as long as it is still drawn. */ held: GlobeView | null = null, tourA = 0, /** The tour has counted everything. */ doneAt = -1, /** Upper margin; where the upper left begins, below the name over a replay; lower edge, above its buttons. */ top = 0, brow = 0, floor = 0;
  const reset = () => { tidyLetters(); for (const p of [map, signs, cockpit, dive, tally, tags, said, dock, gauges, coach]) p.reset(); flags.clear(); now = quiet = tourA = 0; flightA = -1; drop = false; held = null; mute = hush = crashAt = overAt = silentAt = endAt = tourAt = doneAt = -1; stuck = pad.crashed = pad.docking = false; pad.retry = null; };

  const events = (f: HudFrame) => {
    const { sim } = f;
    for (const e of f.events) {
      said.on(f, e, now); signs.on(e, now); tally.on(e, now); if (!f.tour) tags.on(e, now);
      if (e.t === 'impact') crashAt = now; else if (e.t === 'boomReady') stuck = pad.burn; else if (e.t === 'phase' && (e.phase === 'approach' || e.phase === 'lunar')) flags.clear();
      else if (e.t === 'dock') { if (e.state === 'start') { dock.start(now); said.clear(); } else { dock.loaded(sim.fuelMax ?? 1); dock.end(now, e.state === 'contact'); if (e.state === 'contact') mute = now + 1.9; } } else if (e.t === 'satellite') { hush = now + 0.9; if (e.value >= 1e9) mute = now + 1.2; } else if (e.t === 'moonNudge') gauges.nudge(now); else if (e.t === 'meltdown') { gauges.melt(e.pos); said.clear(); } else if (e.t === 'failsafe') gauges.failsafe(e.label, e.down, now);
      else if (e.t === 'damage' && sim.sinceImpact >= 0 && !f.tour) flags.damage(now, e.key, e.label, e.add, e.value, e.pos, !!sim.ledger.get(e.key)?.hero, e.key[0] === 's' ? wreckIn(sim, +e.key.slice(1)) : null);
    }
  };

  /** RETRY, from first contact on: a key at the upper right, or a button for a thumb. */
  const retry = (c: Ctx, f: HudFrame, a: number, tour: boolean) => {
    const { W, q, dpr } = st, z = Math.max(18, 3.4 * q); c.save(); c.globalAlpha *= a; const w = slamWidth('RETRY') * z;
    if (f.touch) { // upright, while things break, the only free spot is between the thumbs
      const quit = pad.quit, h = 44, bw = Math.max(96, w + 30), between = st.tall && !f.tour && f.sim.phase !== 'settled', x = between ? W / 2 - bw / 2 : (quit ? quit.x - 6 : W - st.mr) - bw, y = between ? st.H - f.inset.b - 34 - h : quit ? quit.y : st.mt, s = h * 0.21;
      const plate = (word: string, x: number, bw: number) => { c.beginPath(); c.moveTo(x + s, y); c.lineTo(x + bw, y); c.lineTo(x + bw - s, y + h); c.lineTo(x, y + h); c.closePath(); c.fillStyle = 'rgba(3,11,28,.42)'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = 'rgba(255,255,255,.75)'; c.stroke(); slam(c, dpr, word, x + bw / 2, y + h / 2 + z * 0.35, z, 'sign', { align: 'center' }); st.take(x, y, bw, h); };
      plate('RETRY', x, bw); pad.retry = { x: x - 4, y: y - 4, w: bw + 8, h: h + 8 }; if (tour) { const iw = slamWidth('INVOICE') * z + 30; plate('INVOICE', x - iw - 4, iw); } // a tap anywhere else does that
    }
    else { const cap = z * 1.2, x = W - st.mr - w - cap * 1.25, low = st.tall && !tour && f.sim.phase !== 'settled', y = low ? st.H - st.mb - 8.5 * q : st.mt + cap * 0.86; keycap(c, 'R', x, y - cap * 0.86, cap, cap, false); slam(c, dpr, 'RETRY', x + cap * 1.25, y, z, 'sign'); if (low) st.take(x - 6, y - cap, W, cap * 1.5); /* upright the sum needs the whole width up there */ else st.take(x - 6, 0, W, y + cap * 0.4); if (tour) { const kw = cap * 2.3, tw = slamWidth('INVOICE') * z, x2 = x - cap * 1.1 - tw - kw - cap * 0.25; keycap(c, 'SPACE', x2, y - cap * 0.86, kw, cap, false); slam(c, dpr, 'INVOICE', x2 + kw + cap * 0.25, y, z, 'sign'); st.take(x2 - 6, 0, W, y + cap * 0.4); } }
    c.restore();
  };
  /** How far above the lower edge the last five seconds stand: over the thumbs, or over the crashbreaker of an upright video. */
  const rise = (f: HudFrame, watching: boolean) => (st.tall ? (f.clip ? 17 : f.touch && !watching ? 20 : 8) * st.q : 0);
  /** How large our own ship is on screen: signs keep off it. */
  /** The ring ship on the Moon is the thing to look at: no price tag lies on it. */
  const wheel = (f: HudFrame) => { for (const b of f.sim.bodies) if (b.kind === 'ring' && !b.hidden && st.project(b.pos[0], b.pos[1], b.pos[2])) { const r = Math.min(st.H * 0.3, (36 * st.H * f.camera.projectionMatrix.elements[5] * 0.5) / st.d); st.take(st.x - r, st.y - r, r * 2, r * 2); } };
  /** Our own ship in the picture, where it is drawn. */
  const hull = (f: HudFrame, m = 13, most = 0.13) => { const { pos: p, prev: o } = f.sim.rocket, d = Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) > 90 ? 0 : 1 - f.alpha, ok = st.project(p[0] + (o[0] - p[0]) * d, p[1] + (o[1] - p[1]) * d, p[2] + (o[2] - p[2]) * d), r = ok ? clamp((m * st.H * f.camera.projectionMatrix.elements[5] * 0.5) / st.d, st.H * 0.05, st.H * most) : 0; return { x: ok ? st.x : -999, y: ok ? st.y : -999, r }; };
  /** What it covers from its nose to its tail, in four pieces: names keep off it and may still stand close beside it. */
  const keepHull = (f: HudFrame, at: { x: number; y: number; r: number }): void => {
    const { pos: p, prev: o, quat: [a, b, d, w] } = f.sim.rocket, k = 1 - f.alpha, F = [-2 * (a * d + w * b), -2 * (b * d - w * a), 2 * (a * a + b * b) - 1], end = (l: number): boolean => st.project(p[0] + (o[0] - p[0]) * k + F[0] * l, p[1] + (o[1] - p[1]) * k + F[1] * l, p[2] + (o[2] - p[2]) * k + F[2] * l);
    if (!end(12.5)) return st.take(at.x - at.r, at.y - at.r, at.r * 2, at.r * 2); const x0 = st.x, y0 = st.y; if (!end(-9.5)) return st.take(at.x - at.r, at.y - at.r, at.r * 2, at.r * 2);
    const x1 = st.x, y1 = st.y, m = Math.min(st.H * 0.1, (1.75 * st.H * f.camera.projectionMatrix.elements[5] * 0.5) / st.d) + 4, dx = (x1 - x0) / 4, dy = (y1 - y0) / 4; for (let i = 0; i < 4; i++) { const n = i ? m : m * 0.6, X = x0 + dx * i, Y = y0 + dy * i; st.take(Math.min(X, X + dx) - n, Math.min(Y, Y + dy) - 4, Math.abs(dx) + n * 2, Math.abs(dy) + 8); }
  };

  return {
    reset,
    skip(s) { now += s; said.clear(); },
    draw(c, f) {
      const { sim, tour, inset } = f, dt = Math.min(f.realDt, 0.1), W = (st.W = f.w), H = (st.H = f.h), dpr = (st.dpr = c.getTransform().a || 1), tall = (st.tall = H > W * 1.05), small = (st.small = Math.min(W, H) < 520); now += dt; st.now = now; st.dt = dt; st.p = W / 390;
      const q = (st.q = Math.min(H, W * (tall ? 1.72 : 0.72)) / 100), rim = tall ? Math.min(28, 16 * st.p) : clamp(4.2 * q, 14, 60); st.u = tall ? st.p * 0.72 : clamp(Math.min(W / 1280, H / 720), 0.6, 2.4); st.ml = Math.max(rim, inset.l + 10); st.mr = Math.max(rim, inset.r + 10); st.mt = Math.max(rim * 0.86, inset.t + 6); st.mb = Math.max(rim * 0.9, inset.b + 8);
      const size = W * 1e5 + H * 10 + dpr; if (warmed !== size) { warmed = size; warmSlam(dpr, vocabulary(st)); } warmSome();
      c.clearRect(0, 0, W, H); c.save(); c.textBaseline = 'alphabetic'; st.taken.length = 0; st.setCamera(f.camera.projectionMatrix.elements, f.camera.matrixWorldInverse.elements);

      const watching = !f.clip && (!!f.replay || pad.watching), hands = !f.clip && !watching, doomed = !!tour && isDoom(tour.final), over = doomed || !!sim.doom || sim.phase === 'doom' || (sim.launchIn ?? -1) >= 0;
      if (sim.sinceImpact >= 0 && crashAt < 0) crashAt = now; // joined in the middle of it
      if (over) { if (overAt < 0) { overAt = now; said.clear(); const S = sim.layout.structures.find((s) => s.style === 'silo'), D = sim.bodies.find((b) => b.kind === 'donut'); last = S && D && Math.hypot(D.pos[0] - S.x, D.pos[2] - S.z) < 26 ? 'donut' : 'silo'; } } else events(f);
      quiet = over ? Math.min(1, quiet + dt * 4) : 0; if ((doomed || (!!sim.doom && (sim.phase === 'settled' || (sim.phase === 'doom' && sim.phaseTime > DOOM_SHOW - 1.9)))) && silentAt < 0) silentAt = now;
      const crashed = crashAt >= 0, orbit = sim.phase === 'orbit', dive_ = sim.world === 'city' && !crashed, settled = sim.phase === 'settled' || !!tour; top = st.mt; brow = watching ? pad.cover.reduce((m, r) => (r.y < H / 2 ? Math.max(m, r.y + r.h + 14) : m), top) : top; floor = watching && tall ? pad.cover.reduce((m, r) => (r.y > H / 2 ? Math.min(m, r.y - 14) : m), H - st.mb) : H - st.mb; if (!crashed) st.mt = brow; /* until the hit the upper left belongs to place and speed: under the pilot's name, then */ if (!pad.burn) stuck = false; if (hands) { pad.crashed = crashed; pad.docking = sim.phase === 'docking'; } else pad.retry = null;
      cockpit.watch(f, dt); tally.watch(sim, dt, now); const left = f.count ?? -9; coach.watch(f, dt, hands && !over && left <= -SAID); if (sim.globe) map.follow(sim.globe, dt); if (cockpit.leaking && orbit && !over) said.delay(now, sim); if (tour && tourAt < 0) { tourAt = now; flags.clear(); } tourA = clamp(tourA + (settled ? dt * 5 : -1)); if (flightA < 0) drop = dive_ || (orbit && realHeight(sim) < 700_000); held = drop ? null : (sim.globe ?? held); flightA = flightA < 0 && drop ? 1 : clamp(Math.max(0, flightA) + (orbit || dive_ ? dt * 4 : -dt * 5));

      const ended = endAt >= 0 ? clamp((now - endAt) / 0.35) : 0, far = (f.voyage ?? -1) >= 0, cut = far ? 0 : sim.phase === 'lunar' && !crashed ? clamp((sim.phaseTime - (f.voyage === undefined ? LUNAR.TRANSFER * 0.8 : 0.3)) / 0.5) : 1, live = (1 - ended) * (1 - quiet) * cut, docking = dock.presence(now), up = f.touch || tall || small, quit = hands && !(tall && f.touch && crashed && !settled) ? pad.quit : null;
      if (live > 0.01) {
        c.save(); c.globalAlpha = live; if (!CALM && !tour && sim.quake > 0.02) c.translate(Math.sin(now * 67) * sim.quake * q * 0.9, Math.cos(now * 59) * sim.quake * q * 0.8);
        if (quit) st.take(quit.x - 4, quit.y - 4, quit.w + 8, quit.h + 8); for (const r of watching ? pad.cover : []) st.take(r.x - 6, r.y - 6, r.w + 12, r.h + 12); if (hands && f.touch && !settled) keepThumbs(st, f);
        let line = H * 0.62, side: 'left' | 'right' | null = null; const claim = (y: number, at: 'left' | 'right') => { line = y; side = at; if (said.busy || (said.brief && at === 'right')) st.take(at === 'left' ? 0 : tall ? W / 2 + 2 * q : W * 0.6 - q, y - q, at === 'left' && !tall ? W * 0.41 : 52 * q, (at === 'left' ? 14 : said.brief ? 7 : tall ? 26 : 20) * q); /* beside the ship a remark and what was picked up */ };
        if (hands && !f.touch && coach.on && !crashed) st.take(W / 2 - 20 * q, H - st.mb - 7 * q, 40 * q, 9 * q); /* what the hands are told: no sign may lie there */ const h = realHeight(sim); if (f.clip && !crashed && (sim.world === 'orbit' || dive_)) { // the first picture of a video is its cover
          const a = 1 - docking, z = Math.max(17, 3.3 * q), y = title(c, st, f, a); c.save(); c.globalAlpha *= a; cockpit.figures(c, st, f, st.ml, up ? y + z * 1.5 : H - st.mb - z * 0.1, z); c.restore(); st.take(0, up ? y : H - st.mb - z * 1.4, st.ml + z * 13, z * 1.9); if (dive_) claim(up ? y + z * 2.4 : y + 3 * q, 'left'); else { line = H * 0.36; side = null; }
        } else if (!crashed && (sim.world === 'orbit' || dive_) && flightA > 0.01) { claim(H * (tall ? lerp(0.27, 0.4, past(h, WAY.prices)) /* over a town the prices stand up there */ : 0.35), 'right'); flight(c, f, h, flightA * (1 - docking), up, quit, hands); }
        if (sim.phase === 'docking' || docking > 0) { dock.draw(c, st, sim, { touch: f.touch, coach: hands }); line = H * 0.14; side = null; }
        if (dive_) { if (h < WAY.prices[0]) dive.predict(f); dive.mark(c, st, f, past(h, WAY.mark)); dive.signs(c, st, past(h, WAY.prices)); if (!f.clip) { dive.way(c, st, f, past(h, WAY.arrow)); if (sim.phase === 'approach' && h < WAY.arrow[0] && dive.turning(f, dt)) said.say('TURNING BACK', 'Home is where the invoice is.', { style: 'white', rank: 3, k: 0.8, hold: 2.8 }); } dive.visitors(c, st, f, past(h, WAY.prices)); }
        let moonY = 0; if (sim.world === 'moon') { // the same places as round the Earth: figures and fuel at the lower left, or up where thumbs do not cover them
          if (f.clip && !crashed) { const y = title(c, st, f, 1); if (tall) st.mt = y + 2.4 * q; } // a cover here as well
          if (!crashed) { const z = up ? Math.max(20, 3.7 * q) : 4.7 * q, by = up ? st.mt + z * 2.35 : H - st.mb - 5.2 * q, bw = (up ? 30 : 36) * q; cockpit.gauge(c, st, f, st.ml, by, bw, up ? Math.max(7, q) : 1.7 * q); cockpit.figures(c, st, f, st.ml, up ? st.mt + z * 0.86 : by - 3.4 * q, z, up); st.take(0, up ? 0 : by - 9.4 * q, st.ml + Math.max(bw, z * 6.4), up ? by + z : H); }
          const low = crashed ? easeOut((now - crashAt) / 0.2) * (tall ? tally.box.y1 + 1.5 * q - st.mt : f.touch ? 56 : Math.max(18, 3.4 * q) * 1.75) : 0; line = H * 0.3; // once it is a crash the sum or RETRY stands there
          moonY = gauges.moon(c, st, sim, W - st.mr - (quit && !tall && !crashed ? quit.w + 10 : 0), (tall && quit ? quit.y + quit.h + 6 : tall ? st.mt : top) + low, 1 - tourA); if (!crashed) tags.moon(c, st, f, hull(f, STACK.RADIUS, 0.4));
        }
        if (crashed && said.busy && tall && sim.world === 'moon') st.take(W / 2 - 26 * q, moonY + q, 52 * q, 13 * q); // a remark stands there in a moment: no label may
        if (crashed && !tour && sim.world === 'city') said.landed(sim, now);
        if (crashed) { line = crash(c, f, hands, watching); side = null; if (tall && sim.world === 'moon') line = Math.max(line, moonY + 1.5 * q); }
        if (crashed && !tour) gauges.countdown(c, st, sim); if (!tour) gauges.notices(c, st, st.ml, H * (tall ? 0.36 : 0.42));
        const hint = f.touch ? (tall ? 178 : 12) : crashed ? (tall ? 15.5 : 9.5) * q : 1.2 * q, /* upright, RETRY stands right above the strip */ late = crashed && !settled && sim.crashLeft > 0 && sim.crashLeft <= 5, low = H - st.mb - floor + Math.max(f.touch && !watching && !f.clip ? (tall ? 196 : 6 * q) : (crashed ? (f.clip && tall ? 17 : 9) : 3) * q, late ? rise(f, watching) + Math.max(52, 13.5 * q) + q : 0); // what was picked up stands above the hint, if there is one, above the buttons of a replay and above the last seconds
        if (!settled) said.draw(c, st, now, line, 1 - gauges.alarm, crashed, H - st.mb - (hands && coach.on && !said.busy ? Math.max(low, hint + Math.max(19, 4 * q) * 1.75) : low), side);
        if (hands && !settled) { if (f.touch) { if (!over) thumbs(c, st, f, cockpit, stuck, coach.show()); } if (left > -9) { controls(c, st, f, left, up ? 0 : st.ml + 63 * q); count(c, st, left); } if (!said.busy || sim.phase === 'orbit') { c.save(); if (sim.sinceImpact < 0 && sim.world !== 'moon') c.globalAlpha *= 1 - past(realHeight(sim), WAY.hints); coach.draw(c, st, f, W / 2, H - st.mb - hint); c.restore(); } }
        c.restore();
      }
      if (far) voyage(c, st, f.voyage!, f.touch); else if (cut < 1 && f.voyage === undefined) gauges.cut(c, st, sim.phaseTime / LUNAR.TRANSFER);
      if (over && !tour) { const t = now - overAt - 1.3, a = smooth(t / 0.7) * (1 - smooth((t - 3) / 0.8)) * (silentAt < 0 ? 1 : 1 - clamp((now - silentAt) * 5)); if (a > 0) text(c, LAST[sim.doom?.cause ?? last], W / 2, H * (tall ? 0.72 : 0.9), Math.max(18, 3.4 * q), { align: 'center', a }); } // silence, one line, more silence
      if (silentAt >= 0 && ended < 1) { c.save(); c.globalAlpha = 1 - ended; verdict(c, st, tour?.final ?? sim.total, now - silentAt - (tour ? 0.3 : 0)); c.restore(); }
      if (f.clip) { if (endAt < 0 && ((tour && tourDone(f) && now - doneAt > 1.8) || (silentAt >= 0 && now - silentAt > 2.4) || (!tour && sim.phase === 'settled' && sim.phaseTime > 1))) endAt = now; if (ended < 1) brand(c, st, 1 - ended); if (endAt >= 0) endCard(c, st, f, tour?.final ?? sim.total, now - endAt); }
      c.restore();
    },
  };

  /**
   * From the launch to first contact. Speed, height and tank stand where they are, whatever lies below: at the lower left, or up where thumbs do not cover them. The upper corner opposite says where we are: first the little globe,
   * long after it the name of the town. h: real metres above the ground.
   */
  function flight(c: Ctx, f: HudFrame, h: number, a: number, up: boolean, quit: { x: number; y: number; w: number; h: number } | null, hands: boolean): void {
    if (a <= 0.01) return; const { sim } = f, { W, H, q, tall } = st, g = held, z = up ? Math.max(20, 3.7 * q) : 4.7 * q, by = up ? st.mt + z * 2.35 : H - st.mb - 5.2 * q, bw = (up ? 30 : 36) * q, k = past(h, WAY.range); c.save(); c.globalAlpha *= a;
    let left = by + z; cockpit.figures(c, st, f, st.ml, up ? st.mt + z * 0.86 : by - 3.4 * q, z, up); if (up && hands && f.touch) { /* what is in the tank stands round the button */ if (g && k < 0.99) { const t = Math.max(13, z * 0.62), low = sim.rocket.fuel / (sim.fuelMax || 1) < 0.15; text(c, cockpit.words(), st.ml, by + t * 0.4, t, { color: low || g.falling ? '#ffb7a4' : '#fff', a: 1 - k }); left = by + t * 0.7; } } else cockpit.gauge(c, st, f, st.ml, by, bw, up ? Math.max(7, q) : 1.7 * q, g, k); st.take(0, up ? 0 : by - 9.4 * q, st.ml + Math.max(up && f.touch ? 0 : bw, z * 6.4), up ? left : H);
    const right = up ? W - st.mr - (quit && !tall ? quit.w + 12 : 0) : st.ml, y0 = up && tall ? st.mt + (quit ? quit.h + 4 : 0) : up ? top : st.mt, r = up ? Math.max(38, tall ? 6.6 * q : 10.5 * q) : 10 * q, x = up ? right - r : right + r, y = y0 + r + (up && quit && tall ? 0 : 4), there = g ? 1 - past(h, WAY.globe) : 0;
    if (g && there > 0.01) { st.take(x - r - 8, y - r - 8, r * 2 + 16, r * 2 + 16); const ring = sim.space?.satellites.find((s) => s.ring), hidden = !ring || !!sim.satelliteHit[ring.id] || sim.docked; map.draw(c, g, sim.space, hidden ? null : ringAt(g, [ring.x, ring.y, ring.z]), x, y, r, there); }
    if (sim.world === 'city') dive.town(c, st, f, g ? past(h, WAY.town) : 1, right, y0, up, W * (tall ? 0.62 : up ? 0.4 : 0.42));
    if (sim.globe) { // while it counts there are the ship, the Earth and a figure; where one is heading turns up with the last one, and with it the two that are worth a detour, everything else as GO fades. On the way down they go in the other order
      const n = f.count ?? -9, say = smooth((now - mute) / 0.5), some = say * smooth((-n - 0.3) / 0.8), to = h > GLOBE.ENTRY * GLOBE.REAL * 1.4 ? Math.max(some, say * smooth((1 - n) / 0.7)) : some, rest = some * (1 - past(h, WAY.others)); if (n > -0.8) { const fig = Math.min((tall ? 30 : 34) * q, W * 0.6); st.take(W / 2 - fig * 0.44, H * (tall ? 0.37 : 0.34) - fig * 0.7, fig * 0.88, fig * 0.72); } /* the figure (count.ts) */ const ship = hull(f); keepHull(f, ship);
      signs.draw(c, st, f, to * (1 - past(h, WAY.goal)), ship, up && tall ? { x: x - r, y: y + r, left } : null, rest); if (sim.docked && f.pins.some((p) => p.kind === 'moon' && p.angle < 25)) hush = now; /* ten tanks and the Moon ahead: nobody shops for satellites */ const calm = rest * smooth((-n - 2.6) / 0.9) * smooth((now - hush) / 0.3); if (calm > 0) tags.globe(c, st, f, calm); /* first the three ways to go, then what lies on the way */
    } c.restore();
  }
  /** The Endurable moves; the flight says where it is if it can. */
  function ringAt(g: GlobeView, d: Vec3): Vec3 { return (g as unknown as { ring?: { at: Vec3 } | null }).ring?.at ?? d; }

  /** From first contact to the invoice. Returns where a message may stand. */
  function crash(c: Ctx, f: HudFrame, hands: boolean, watching: boolean): number {
    const { sim, tour } = f, { W, H, q, tall } = st, inn = easeOut((now - crashAt) / 0.3), side = tall ? 'center' as const : watching ? 'right' as const : 'left' as const, tag = tall ? brow : top, run = inn * (1 - tourA);
    let y = st.mt + 12 * q; if (run > 0.01) y = tally.running(c, st, f, run, side, tag); else if (hands && !f.clip) st.take(W * 0.3, 0, W * 0.4, 1);
    if (hands) retry(c, f, clamp((now - crashAt - 0.35) * 4), !!tour?.active); if (f.clip) { if (tall) { const bare = !((sim.layout.def?.medals?.[2] ?? 0) > 0) || sim.place >= 240 || !sim.place; /* no line about medals to stand beside */ replayTag(c, st, run, st.ml, y + (bare ? 3.7 : -1.1) * q); if (bare) y += 4.2 * q; replayTag(c, st, tourA, st.ml, st.mt + 3 * q); } else replayTag(c, st, inn, W - st.mr, st.mt + 3.8 * q, true); }
    if (tour) { const t = now - tourAt, sum = tour.final, mult = sim.damage > 0 ? sum / sim.damage : 1; if (!isDoom(sum)) { tally.final(c, st, f, tour.active || tour.t < tour.duration ? Math.min(sum, tour.counted * mult) : sum, sum, t, floor); for (const s of tour.shown) flags.tour(now, s.item); } }
    else if (sim.phase === 'settled') tally.final(c, st, f, sim.total, sim.total, sim.phaseTime, floor);
    else { gauges.source(c, st); gauges.hold(st, sim, tall ? W : tally.box.x1, tall ? y : tally.box.y1); if (!f.touch || f.clip || watching) tally.strip(c, st, f, inn, floor - (f.clip && tall ? 8.5 * q : 0), stuck, pad.burn && hands); tally.seconds(c, st, sim, floor - rise(f, watching)); tags.wreck(c, st, f); tags.traffic(c, st, f, now); tags.falling(c, st, f); }
    if (f.clip) st.take(tall ? 0 : W - 30 * q, H - st.mb - 7 * q, tall ? W : 30 * q, 9 * q); const B = tally.box, at = tall ? y + 1.5 * q : B.x1 > W / 2 - 26 * q && B.x0 < W / 2 + 26 * q ? Math.max(H * 0.125, B.y1 + 1.4 * q) : H * 0.125; /* a long amount reaches into the middle: below it, then */ if (!tour && said.busy) st.take(W / 2 - 26 * q, at, 52 * q, 11 * q); if (!tour) said.hold(st); if (hands && !tour) tags.goals(c, st, f, now); if (sim.world === 'moon' && !tour) wheel(f); flags.draw(c, st, st.taken.slice(), tour ? (tall || st.small ? 3 : 4) : tall ? 2 : 3); return at;
  }
  /** Everything has been counted. */
  function tourDone(f: HudFrame): boolean { const t = f.tour; if (!t) return false; const done = t.counted >= f.sim.damage * 0.9995 || t.t >= t.duration; if (done && doneAt < 0) doneAt = now; if (!done) doneAt = -1; return done; }
}
