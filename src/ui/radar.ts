import { CITY, LUNAR, ORBIT } from '../config.ts';
import { DRY, WOODS, groundHeight } from '../sim/ground.ts';
import { satelliteAt } from '../sim/orbital.ts';
import { visitorAt } from '../sim/visitors.ts';
import type { CityLayout, PickupDef, SatelliteDef, SimView, StructureDef, Vec3, Zone } from '../types.ts';
import { COND, SANS } from './fonts.ts';
import { EXIT } from './guide.ts';
import { TAU, type Ctx } from './ink.ts';

/** Small pictograms, stroked/filled with the current style. s = half size. */
export function drawIcon(c: Ctx, k: Zone['icon'], x: number, y: number, s: number): void {
  c.save(); c.translate(x, y); c.scale(s, s); c.lineWidth = 0.24; c.lineJoin = c.lineCap = 'round'; c.beginPath();
  if (k === 'tower') { c.rect(-0.72, -0.1, 0.56, 1); c.rect(-0.02, -0.95, 0.68, 1.85); c.fill(); }
  else if (k === 'fuel') { c.rect(-0.6, -0.8, 0.8, 1.6); c.fill(); c.beginPath(); c.moveTo(0.35, -0.4); c.lineTo(0.7, -0.1); c.lineTo(0.7, 0.5); c.stroke(); }
  else if (k === 'car') { c.moveTo(-0.95, 0.42); c.lineTo(-0.95, 0); c.lineTo(-0.55, -0.1); c.lineTo(-0.3, -0.55); c.lineTo(0.4, -0.55); c.lineTo(0.68, -0.08); c.lineTo(0.95, 0.05); c.lineTo(0.95, 0.42); c.closePath(); c.fill(); c.beginPath(); c.arc(-0.5, 0.45, 0.24, 0, TAU); c.arc(0.52, 0.45, 0.24, 0, TAU); c.fill(); }
  else if (k === 'star' || k === 'boom') { const n = k === 'star' ? 5 : 9, inner = k === 'star' ? 0.42 : 0.55; for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, r = i % 2 ? inner : 1; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath(); c.fill(); }
  else if (k === 'port') { c.arc(0, -0.68, 0.2, 0, TAU); c.moveTo(0, -0.48); c.lineTo(0, 0.85); c.moveTo(-0.45, -0.12); c.lineTo(0.45, -0.12); c.moveTo(-0.78, 0.2); c.quadraticCurveTo(-0.6, 0.88, 0, 0.88); c.quadraticCurveTo(0.6, 0.88, 0.78, 0.2); c.stroke(); }
  else if (k === 'stadium') { c.ellipse(0, 0, 0.98, 0.68, 0, 0, TAU); c.stroke(); c.beginPath(); c.ellipse(0, 0, 0.46, 0.26, 0, 0, TAU); c.fill(); }
  else if (k === 'tnt') { c.rect(-0.62, -0.32, 0.36, 1.2); c.rect(-0.18, -0.32, 0.36, 1.2); c.rect(0.26, -0.32, 0.36, 1.2); c.fill(); c.beginPath(); c.moveTo(0, -0.34); c.quadraticCurveTo(0.02, -0.82, 0.46, -0.74); c.stroke(); c.beginPath(); c.arc(0.66, -0.8, 0.22, 0, TAU); c.fill(); }
  else if (k === 'atom') { c.lineWidth = 0.17; for (let i = 0; i < 3; i++) { c.beginPath(); c.ellipse(0, 0, 1, 0.37, (i * TAU) / 6 + 0.52, 0, TAU); c.stroke(); } c.beginPath(); c.arc(0, 0, 0.21, 0, TAU); c.fill(); }
  else if (k === 'grain') { c.lineWidth = 0.17; c.moveTo(0, 1); c.lineTo(0, -0.45); c.stroke(); c.beginPath(); c.ellipse(0, -0.74, 0.17, 0.3, 0, 0, TAU); c.fill(); for (let i = 0; i < 3; i++) for (const d of [-1, 1]) { c.beginPath(); c.ellipse(d * 0.33, -0.36 + i * 0.44, 0.15, 0.31, d * 0.75, 0, TAU); c.fill(); } }
  else { c.lineWidth = 0.5; c.arc(0, 0, 0.62, 0, TAU); c.stroke(); }
  c.restore();
}

const MAP = 640, MX0 = -640, MZ0 = -560, MSPAN = 1280; // map bitmap covers 1280 m square
const HG = 8, HW = 264, HD = 192, HX0 = -720, HZ0 = -560;

export interface Radar {
  draw(c: Ctx, sim: SimView, cx: number, cy: number, r: number, target: Zone | null, impact: { x: number; z: number } | null, dt: number, alpha: number, small: boolean): void;
  /** Roof height at a world position (m). */
  height(x: number, z: number): number;
  mark(x: number, z: number): void;
  reset(): void;
}

export function createRadar(): Radar {
  let map: HTMLCanvasElement | null = null, scar: Ctx | null = null, built: CityLayout | null = null;
  const heights = new Float32Array(HW * HD);
  let far: StructureDef[] = []; // off the map bitmap: out of town and at sea
  let range = 1500, heading = 0, vx = 0, vz = 0, ahead = 0.55;

  const build = (L: CityLayout) => {
    built = L; heights.fill(0); far = L.structures.filter((s) => Math.abs(s.x) > MSPAN / 2 - 40 || s.z > MZ0 + MSPAN - 60 || s.z < MZ0 + 40);
    map = document.createElement('canvas'); map.width = map.height = MAP;
    const g = map.getContext('2d')!, k = MAP / MSPAN;
    g.scale(k, k); g.translate(-MX0, -MZ0);
    g.fillStyle = 'rgba(120,160,215,.10)'; g.fillRect(MX0, MZ0, MSPAN, CITY.SHORE_Z - MZ0);
    for (let row = 0; row < CITY.ROWS; row++) for (let col = 0; col < CITY.COLS; col++) {
      const b = L.blocks[col + CITY.COLS * row], w = CITY.PITCH - CITY.ROAD;
      g.fillStyle = b === 'park' ? 'rgba(90,200,150,.22)' : b === 'refinery' ? 'rgba(255,140,60,.26)' : 'rgba(130,165,220,.17)';
      g.fillRect(CITY.X0 + col * CITY.PITCH + CITY.ROAD / 2, CITY.Z0 + row * CITY.PITCH + CITY.ROAD / 2, w, w);
    }
    for (const s of L.structures) {
      const w = s.nx * s.sx, d = s.nz * s.sz, h = s.y + s.ny * s.sy, a = Math.min(1, 0.2 + h / 210);
      g.save(); g.translate(s.x, s.z); g.rotate(-s.yaw);
      g.fillStyle = s.style === 'tank' ? 'rgba(255,170,90,.9)' : s.style === 'deck' ? 'rgba(200,215,240,.5)' : `rgba(214,228,250,${a})`;
      g.fillRect(-w / 2, -d / 2, w, d); g.restore();
      const e = Math.max(w, d) / 2, sq = Math.abs(Math.sin(2 * s.yaw)) < 0.05;
      for (let i = Math.floor((s.x - (sq ? w / 2 : e) - HX0) / HG); i <= (s.x + (sq ? w / 2 : e) - HX0) / HG; i++) for (let j = Math.floor((s.z - (sq ? d / 2 : e) - HZ0) / HG); j <= (s.z + (sq ? d / 2 : e) - HZ0) / HG; j++)
        if (i >= 0 && i < HW && j >= 0 && j < HD) heights[i + HW * j] = Math.max(heights[i + HW * j], h);
    }
    g.strokeStyle = 'rgba(190,215,255,.75)'; g.lineWidth = 3; g.beginPath(); g.moveTo(MX0, CITY.SHORE_Z); g.lineTo(MX0 + MSPAN, CITY.SHORE_Z); g.stroke();
    const sc = document.createElement('canvas'); sc.width = sc.height = MAP; scar = sc.getContext('2d')!; scar.scale(k, k); scar.translate(-MX0, -MZ0);
  };

  const frame = (c: Ctx, cx: number, cy: number, r: number) => {
    c.fillStyle = 'rgba(5,10,22,.5)'; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
  };
  const bezel = (c: Ctx, cx: number, cy: number, r: number, spin: number, small: boolean) => {
    c.strokeStyle = 'rgba(255,255,255,.82)'; c.lineWidth = small ? 1 : 1.4; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke();
    c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.42)'; c.beginPath();
    for (let i = 0; i < 36; i++) { const a = spin + (i * TAU) / 36 - Math.PI / 2, l = i % 9 ? r * 0.035 : r * 0.085; c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); c.lineTo(cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l)); }
    c.stroke();
  };
  const rocketMark = (c: Ctx, x: number, y: number, s: number, a: number, hot: boolean) => {
    c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = hot ? '#ffb12b' : '#fff'; c.strokeStyle = 'rgba(5,10,22,.9)'; c.lineWidth = s * 0.35; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(0, -s * 1.25); c.lineTo(s * 0.82, s); c.lineTo(0, s * 0.5); c.lineTo(-s * 0.82, s); c.closePath(); c.stroke(); c.fill(); c.restore();
  };

  const at: Vec3 = [0, 0, 0];
  /** Orbit: a boresight scope. What is dead ahead sits in the middle; blips grow as they close in. */
  const scope = (c: Ctx, sim: SimView, cx: number, cy: number, r: number, small: boolean) => {
    const p = sim.rocket.pos, look = 2600, k = (r * 0.92) / 170, a0 = c.globalAlpha;
    frame(c, cx, cy, r);
    c.save(); c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.clip();
    c.strokeStyle = 'rgba(160,195,255,.2)'; c.lineWidth = 1; c.beginPath();
    for (const f of [0.33, 0.66]) { c.moveTo(cx + r * f, cy); c.arc(cx, cy, r * f, 0, TAU); }
    c.moveTo(cx - r, cy); c.lineTo(cx + r, cy); c.moveTo(cx, cy - r); c.lineTo(cx, cy + r); c.stroke();
    c.strokeStyle = 'rgba(160,195,255,.5)'; c.setLineDash([3, 4]); c.strokeRect(cx + (-ORBIT.HALF_W - p[0]) * k, cy - (ORBIT.HALF_H - p[1]) * k, ORBIT.HALF_W * 2 * k, ORBIT.HALF_H * 2 * k); c.setLineDash([]);
    if (sim.docked && -p[2] < EXIT.LAST) { const x = cx + (EXIT.X - p[0]) * k, y = cy - (ORBIT.HALF_H - p[1]) * k, w = (ORBIT.HALF_W - EXIT.X) * k, h = (ORBIT.HALF_H - EXIT.Y) * k; c.fillStyle = 'rgba(143,232,255,.32)'; c.fillRect(x, y, w, h); c.strokeStyle = '#8fe8ff'; c.lineWidth = 1.4; c.strokeRect(x, y, w, h); } // the way out
    const blip = (o: SatelliteDef | PickupDef, gold: boolean) => {
      if (gold) satelliteAt(o as SatelliteDef, sim.time, at); else { at[0] = o.x; at[1] = o.y; at[2] = o.z; } const dz = p[2] - at[2]; if (dz < -40 || dz > look) return;
      const near = 1 - Math.max(0, dz) / look, x = cx + (at[0] - p[0]) * k, y = cy - (at[1] - p[1]) * k, q = (small ? 1.4 : 2) + near * near * o.r * k * 1.5;
      c.globalAlpha = a0 * (0.25 + near * 0.75);
      if (gold && (o as SatelliteDef).ring) { const R = Math.max(small ? 4 : 6, q); c.strokeStyle = '#8fe8ff'; c.lineWidth = small ? 1.4 : 2; c.beginPath(); c.arc(x, y, R, 0, TAU); for (let i = 0; i < 4; i++) { const w = (i * TAU) / 4 + o.id + sim.time * (o as SatelliteDef).spin[2]; c.moveTo(x, y); c.lineTo(x + Math.cos(w) * R, y + Math.sin(w) * R); } c.stroke(); }
      else if (gold) { c.fillStyle = '#ffc531'; c.beginPath(); c.moveTo(x, y - q); c.lineTo(x + q, y); c.lineTo(x, y + q); c.lineTo(x - q, y); c.closePath(); c.fill(); }
      else { c.strokeStyle = 'type' in o && o.type === 'half' ? '#ff6a4d' : '#7fe3ff'; c.lineWidth = 1.6; c.beginPath(); c.arc(x, y, q + 1, 0, TAU); c.stroke(); }
      c.globalAlpha = a0;
    };
    for (const o of sim.layout.satellites) if (!sim.satelliteHit[o.id]) blip(o, true);
    for (const o of sim.layout.pickups) if (o.stage === 'orbit' && !sim.pickupTaken[o.id]) blip(o, false);
    c.restore(); bezel(c, cx, cy, r, 0, small);
    const s = small ? 4 : 6; c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx - s * 2, cy); c.lineTo(cx - s, cy); c.arc(cx, cy, s, Math.PI, 0, true); c.lineTo(cx + s * 2, cy); c.stroke();
    // Altitude ladder: a tape hugging the left of the bezel, entry interface at the bottom.
    const f = Math.min(1, Math.max(0, (ORBIT.ALT_START_KM - sim.rocket.altKm) / (ORBIT.ALT_START_KM - ORBIT.ALT_END_KM))), t0 = Math.PI * 1.3, t1 = Math.PI * 0.7, rr = r + (small ? 6 : 10);
    c.lineWidth = small ? 2 : 2.5; c.strokeStyle = 'rgba(255,255,255,.22)'; c.beginPath(); c.arc(cx, cy, rr, t1, t0); c.stroke();
    const am = t0 + (t1 - t0) * f;
    c.strokeStyle = '#ffb12b'; c.beginPath(); c.arc(cx, cy, rr, am, t0); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(cx + Math.cos(am) * rr, cy + Math.sin(am) * rr, small ? 2.5 : 3.6, 0, TAU); c.fill();
    if (!small) { c.font = `500 11px ${SANS}`; c.textAlign = 'right'; c.fillStyle = 'rgba(255,255,255,.66)'; c.fillText(String(ORBIT.ALT_START_KM), cx + Math.cos(t0) * rr - 8, cy + Math.sin(t0) * rr + 1); c.fillText(`${ORBIT.ALT_END_KM} km`, cx + Math.cos(t1) * rr - 8, cy + Math.sin(t1) * rr + 7); }
  };

  /** The Moon: a strip chart. Things to go around are grey, things that cost money are gold, night is dark. */
  const lunar = (c: Ctx, sim: SimView, cx: number, cy: number, r: number, dt: number, small: boolean) => {
    const L = sim.layout.lunar, p = sim.rocket.pos, crashed = sim.sinceImpact >= 0; range += ((crashed ? 420 : 850) - range) * Math.min(1, dt * 2.2); ahead += ((crashed ? 0 : 0.72) - ahead) * Math.min(1, dt * 2.2);
    const k = r / range, X = (x: number) => cx + (x - p[0]) * k, Y = (z: number) => cy + ahead * r + (z - p[2]) * k, near = (x: number, z: number, m: number) => Math.hypot(x - cx, z - cy) < r + m;
    frame(c, cx, cy, r); c.save(); c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.clip(); const ty = Y(L.terminatorZ);
    c.fillStyle = 'rgba(205,210,220,.2)'; c.fillRect(cx - r, Math.max(cy - r, ty), r * 2, r * 2); if (ty > cy - r) { c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1; c.setLineDash([2, 4]); c.beginPath(); c.moveTo(cx - r, ty); c.lineTo(cx + r, ty); c.stroke(); c.setLineDash([]); }
    c.strokeStyle = 'rgba(160,195,255,.4)'; c.lineWidth = 1; c.beginPath(); for (const s of [-1, 1]) { c.moveTo(X(s * LUNAR.HALF_W), cy - r); c.lineTo(X(s * LUNAR.HALF_W), cy + r); } c.stroke();
    c.strokeStyle = 'rgba(225,232,245,.38)'; for (const o of L.craters) { const x = X(o.x), y = Y(o.z); if (!near(x, y, o.r * k)) continue; c.beginPath(); c.arc(x, y, o.r * k, 0, TAU); c.stroke(); }
    c.fillStyle = 'rgba(235,240,250,.62)'; for (const o of L.rocks) { const x = X(o.x), y = Y(o.z); if (!near(x, y, 4)) continue; c.beginPath(); c.arc(x, y, Math.max(small ? 1 : 1.4, o.r * k), 0, TAU); c.fill(); }
    for (const t of L.targets) { const x = X(t.x), y = Y(t.z), q = Math.max(small ? 2.6 : 3.8, t.r * k); if (!near(x, y, q)) continue; if (sim.lunarHit[t.id]) { const g = c.createRadialGradient(x, y, 0, x, y, q * 2.2); g.addColorStop(0, 'rgba(255,190,70,.9)'); g.addColorStop(1, 'rgba(255,70,10,0)'); c.fillStyle = g; c.fillRect(x - q * 2.2, y - q * 2.2, q * 4.4, q * 4.4); } else { c.fillStyle = '#ffc531'; c.beginPath(); c.moveTo(x, y - q); c.lineTo(x + q, y); c.lineTo(x, y + q); c.lineTo(x - q, y); c.closePath(); c.fill(); } }
    rocketMark(c, X(p[0]), Y(p[2]), small ? 4.5 : 6.5, 0, crashed); c.restore(); bezel(c, cx, cy, r, 0, small);
  };

  return {
    height(x, z) { const i = Math.floor((x - HX0) / HG), j = Math.floor((z - HZ0) / HG); return Math.max(groundHeight(x, z), i >= 0 && i < HW && j >= 0 && j < HD ? heights[i + HW * j] : 0); },
    mark(x, z) { if (!scar) return; const g = scar.createRadialGradient(x, z, 0, x, z, 15); g.addColorStop(0, 'rgba(255,190,70,.85)'); g.addColorStop(1, 'rgba(255,70,10,0)'); scar.fillStyle = g; scar.fillRect(x - 15, z - 15, 30, 30); },
    reset() { range = 1500; heading = 0; ahead = 0.55; vx = vz = 0; if (scar) { scar.save(); scar.setTransform(1, 0, 0, 1, 0, 0); scar.clearRect(0, 0, MAP, MAP); scar.restore(); } },
    draw(c, sim, cx, cy, r, target, impact, dt, alpha, small) {
      if (built !== sim.layout) build(sim.layout);
      if (alpha <= 0.01) return;
      c.save(); c.globalAlpha *= alpha;
      if (sim.world === 'orbit' || sim.phase === 'orbit' || sim.phase === 'entry') { scope(c, sim, cx, cy, r, small); c.restore(); return; }
      if (sim.world === 'moon') { lunar(c, sim, cx, cy, r, dt, small); c.restore(); return; }
      const p = sim.rocket.pos, v = sim.rocket.vel, crashed = sim.sinceImpact >= 0, k0 = Math.min(1, dt * 4);
      if (!crashed) { vx += (v[0] - vx) * k0; vz += (v[2] - vz) * k0; if (vx * vx + vz * vz > 100) heading = Math.atan2(vx, -vz); }
      const dist = Math.hypot(p[0], p[2]), wantRange = crashed ? 300 : Math.min(2100, Math.max(360, dist * 0.78));
      range += (wantRange - range) * Math.min(1, dt * 2.2); ahead += ((crashed ? 0 : 0.5) - ahead) * Math.min(1, dt * 2.2);
      const k = r / range, co = Math.cos(-heading), si = Math.sin(-heading);
      const X = (x: number, z: number) => cx + ((x - p[0]) * co - (z - p[2]) * si) * k, Y = (x: number, z: number) => cy + ahead * r + ((x - p[0]) * si + (z - p[2]) * co) * k;
      frame(c, cx, cy, r);
      c.save(); c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.clip();
      c.save(); c.translate(cx, cy + ahead * r); c.rotate(-heading); c.scale(k, k); c.translate(-p[0], -p[2]);
      c.drawImage(map!, MX0, MZ0, MSPAN, MSPAN); if (crashed && scar) { c.globalCompositeOperation = 'lighter'; c.drawImage(scar.canvas, MX0, MZ0, MSPAN, MSPAN); c.globalCompositeOperation = 'source-over'; }
      if (range > 700 || Math.abs(p[0]) > 500 || p[2] > 450) { // the wider neighbourhood, if it can be seen at all
        const w = sim.layout.base.runway; c.strokeStyle = 'rgba(190,215,255,.3)'; c.lineWidth = 1.2 / k; c.beginPath(); c.ellipse(DRY.x, DRY.z, DRY.crest, DRY.crest / DRY.squash, 0, 0, TAU); c.moveTo(WOODS.x + WOODS.r * 0.8, WOODS.z); c.ellipse(WOODS.x, WOODS.z, WOODS.r * 0.8, (WOODS.r * 0.8) / WOODS.squash, 0, 0, TAU); c.stroke();
        c.lineWidth = Math.max(w.width, 2 / k); c.beginPath(); c.moveTo(w.x + Math.sin(w.yaw) * w.length / 2, w.z + Math.cos(w.yaw) * w.length / 2); c.lineTo(w.x - Math.sin(w.yaw) * w.length / 2, w.z - Math.cos(w.yaw) * w.length / 2); c.stroke();
        c.fillStyle = 'rgba(214,228,250,.8)'; for (const s of far) { c.save(); c.translate(s.x, s.z); c.rotate(-s.yaw); c.fillRect((-s.nx * s.sx) / 2, (-s.nz * s.sz) / 2, s.nx * s.sx, s.nz * s.sz); c.restore(); }
      }
      c.restore();
      const iconS = small ? 4 : 5.5;
      for (const z of sim.layout.zones) {
        const x = X(z.x, z.z), y = Y(z.x, z.z), on = z === target;
        if (Math.hypot(x - cx, y - cy) > r - iconS) continue;
        c.fillStyle = c.strokeStyle = 'rgba(5,10,22,.72)'; c.beginPath(); c.arc(x, y, iconS * 1.65, 0, TAU); c.fill();
        c.fillStyle = c.strokeStyle = on ? '#ffc531' : 'rgba(255,255,255,.92)'; drawIcon(c, z.icon, x, y, iconS);
      }
      for (const v of sim.layout.visitors) { // no transponder
        if (sim.visitorHit[v.id]) continue; visitorAt(v, sim.time, at); const x = X(at[0], at[2]), y = Y(at[0], at[2]); if (Math.hypot(x - cx, y - cy) > r + 20) continue; visitorAt(v, Math.max(0, sim.time - 0.1), at); const e = small ? 1.6 : 2.4;
        c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = e * 0.8; c.beginPath(); c.moveTo(X(at[0], at[2]), Y(at[0], at[2])); c.lineTo(x, y); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, e, 0, TAU); c.fill();
      }
      if (impact && !crashed) {
        const x = X(impact.x, impact.z), y = Y(impact.x, impact.z), x0 = X(p[0], p[2]), y0 = Y(p[0], p[2]), q = small ? 4 : 6;
        c.strokeStyle = '#ffb12b'; c.lineWidth = 1.5; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x, y); c.stroke(); c.setLineDash([]);
        c.lineWidth = 2; c.beginPath(); c.arc(x, y, q, 0, TAU); c.moveTo(x - q * 1.7, y); c.lineTo(x - q * 0.5, y); c.moveTo(x + q * 0.5, y); c.lineTo(x + q * 1.7, y); c.moveTo(x, y - q * 1.7); c.lineTo(x, y - q * 0.5); c.moveTo(x, y + q * 0.5); c.lineTo(x, y + q * 1.7); c.stroke();
      }
      if (crashed) for (const o of sim.orbital ?? []) { // yours, on its way down: the circle closes when it lands
        if (o.landed || o.vel[1] > -1) continue; const t = Math.max(0, o.pos[1]) / -o.vel[1]; if (t > 6) continue; const x = X(o.pos[0] + o.vel[0] * t, o.pos[2] + o.vel[2] * t), y = Y(o.pos[0] + o.vel[0] * t, o.pos[2] + o.vel[2] * t), q = (small ? 2 : 3) + t * (small ? 4 : 6);
        c.strokeStyle = '#8fe8ff'; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, q, 0, TAU); c.stroke(); c.fillStyle = '#8fe8ff'; c.beginPath(); c.arc(x, y, small ? 1.4 : 2, 0, TAU); c.fill();
      }
      rocketMark(c, X(p[0], p[2]), Y(p[0], p[2]), small ? 4.5 : 6.5, 0, crashed);
      c.restore(); bezel(c, cx, cy, r, -heading, small);
      // North marker rides the bezel.
      const na = -heading - Math.PI / 2, nr = r + (small ? 0 : 1); c.fillStyle = 'rgba(5,10,22,.9)'; c.beginPath(); c.arc(cx + Math.cos(na) * nr, cy + Math.sin(na) * nr, small ? 6 : 8.5, 0, TAU); c.fill();
      c.fillStyle = '#fff'; c.font = `600 ${small ? 9 : 12}px ${COND}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('N', cx + Math.cos(na) * nr, cy + Math.sin(na) * nr + 0.5); c.textBaseline = 'alphabetic';
      c.restore();
    },
  };
}
