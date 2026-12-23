/**
 * The maps on the graphics card. Every texture is allocated once, in its final size, and filled in strips of at most a megabyte per frame, so that nothing
 * the player does ever waits for a picture. A better version of a map is written over the coarser one in the same texture; close-ups of a place fade in.
 */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { compose, type Job, type Made, type Part } from './compose.ts';
import { STRAIT } from './places.ts';
import WINDOWS from './windows.json';

const DIR = `${import.meta.env.BASE_URL}assets/space3/`, STRIP = 1 << 20;
/** One GL texture of our own; three only binds it. */
export class Sheet {
  readonly tex: THREE.ExternalTexture; private levels = 0; bytes = 0;
  constructor(private r: THREE.WebGLRenderer, readonly w: number, readonly h: number, readonly channels: 1 | 4, o: { srgb?: boolean; wrap?: 'x' | 'xy'; aniso: number; fill: readonly number[] }) {
    const gl = r.getContext() as WebGL2RenderingContext, t = gl.createTexture()!, T = gl.TEXTURE_2D; this.levels = Math.floor(Math.log2(Math.max(w, h))) + 1; this.bytes = Math.round(w * h * channels * 4 / 3);
    r.state.bindTexture(T, t); gl.texStorage2D(T, this.levels, channels === 1 ? gl.R8 : o.srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, w, h);
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_WRAP_S, o.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_WRAP_T, o.wrap === 'xy' ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x && o.aniso > 1) gl.texParameterf(T, x.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso, r.capabilities.getMaxAnisotropy()));
    // Until a file is there: one flat colour, set by looking only at the smallest level.
    gl.texParameteri(T, gl.TEXTURE_BASE_LEVEL, this.levels - 1); this.put(this.levels - 1, 0, 1, 1, new Uint8Array(o.fill)); r.state.unbindTexture();
    this.tex = new THREE.ExternalTexture(t);
  }
  put(level: number, y: number, w: number, rows: number, data: Uint8Array): void {
    const gl = this.r.getContext() as WebGL2RenderingContext, s = this.r.state; s.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); s.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); s.pixelStorei(gl.UNPACK_ALIGNMENT, 1); s.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); s.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); s.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.texSubImage2D(gl.TEXTURE_2D, level, 0, y, w, rows, this.channels === 1 ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  bind(): void { this.r.state.bindTexture(this.r.getContext().TEXTURE_2D, this.tex.sourceTexture as WebGLTexture); }
  /** All levels are there: look at them. */
  open(): void { const gl = this.r.getContext() as WebGL2RenderingContext; this.bind(); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0); this.r.state.unbindTexture(); }
}
interface Upload { sheet: Sheet; made: Made; level: number; row: number; done(): void; }
/** One close-up: a square of the Earth around a place, in radians from that place. */
export interface Close { sheet: Sheet; /** Number of the place it shows, 0 = nothing. */ of: number; /** Being fetched for. */ next: number; /** 0..1, fades. */ on: number; goal: number; /** scale and offset of u and v over (longitude, latitude) in radians from the place. */ map: THREE.Vector4; km: number; }
type Row = { km: number; file: string; box: [number, number, number, number] };
/** tools/earth/pack.py home: degrees from the point STRAIT stands for. */
const HOME: Row = { km: 1024, file: 'w/home', box: [-12, -8.5, 12, 8.5] };

export class Maps {
  readonly day: Sheet; readonly facts: Sheet; readonly cloud: Sheet; readonly billow: Sheet; readonly ground: Sheet;
  /** Close-ups of the place ahead: 1024, 205, 41 km; and the widest one of the place before. */ readonly close: Close[];
  /** Bytes asked for, by file, for the test page. */ readonly asked: string[] = [];
  private worker: Worker | null = null; private wait = new Map<number, (m: Made) => void>(); private id = 1; private up: Upload[] = []; private place = 0; private aim = 0;
  constructor(r: THREE.WebGLRenderer, q: Quality) {
    const low = q.tier === 'low', high = q.tier === 'high' || q.tier === 'ultra', aniso = low ? 4 : 8, W = low ? 2048 : 4096, F = high ? 4096 : 2048;
    this.day = new Sheet(r, W, W / 2, 4, { srgb: true, wrap: 'x', aniso, fill: [60, 66, 50, 0] }); this.facts = new Sheet(r, F, F / 2, 4, { wrap: 'x', aniso, fill: [128, 128, 0, 180] });
    this.cloud = new Sheet(r, W, W / 2, 1, { wrap: 'x', aniso: 4, fill: [0] }); this.billow = new Sheet(r, 1024, 1024, 4, { wrap: 'xy', aniso: 4, fill: [128, 128, 128, 128] }); this.ground = new Sheet(r, 1024, 1024, 4, { wrap: 'xy', aniso, fill: [128, 128, 128, 128] });
    const size = [high ? 2048 : 1024, high ? 2048 : 1024, low ? 1024 : 2048, high ? 2048 : 1024];
    this.close = size.map((s, i) => ({ sheet: new Sheet(r, s, s, 4, { srgb: true, aniso, fill: [60, 66, 50, 128] }), of: 0, next: 0, on: 0, goal: 0, map: new THREE.Vector4(), km: [1024, 205, 41, 1024][i] }));
    try { if (typeof OffscreenCanvas === 'undefined') throw 0; this.worker = new Worker(new URL('./maps.worker.ts', import.meta.url), { type: 'module' }); this.worker.onmessage = (e: MessageEvent<Made>) => { const f = this.wait.get(e.data.id); this.wait.delete(e.data.id); f?.(e.data); }; } catch { this.worker = null; }
    this.low = low; this.high = high;
  }
  private low: boolean; private high: boolean;
  get bytes(): number { return [this.day, this.facts, this.cloud, this.billow, this.ground, ...this.close.map((c) => c.sheet)].reduce((a, s) => a + s.bytes, 0); }
  private make(sheet: Sheet, parts: Part[], slopes?: number): Promise<Made> {
    const j: Job = { id: this.id++, w: sheet.w, h: sheet.h, channels: sheet.channels, parts: parts.map((p) => ({ ...p, url: new URL(DIR + p.url, location.href).href })), slopes }; for (const p of parts) if (!this.asked.includes(p.url)) this.asked.push(p.url);
    if (this.worker) { const w = this.worker; return new Promise((ok) => { this.wait.set(j.id, ok); w.postMessage(j); }); }
    return compose(j, (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true })!; }).catch((x) => ({ id: j.id, levels: [], error: String(x) }));
  }
  /** File(s) into a texture; resolves when the last strip is on the card. */
  private async fill(sheet: Sheet, parts: Part[], slopes?: number, still: () => boolean = () => true): Promise<boolean> {
    const made = await this.make(sheet, parts, slopes); if (made.error) { console.warn(`[space3] ${made.error}`); return false; } if (!still()) return false;
    await new Promise<void>((done) => { this.up.push({ sheet, made, level: made.levels.length - 1, row: 0, done }); }); sheet.open(); return true;
  }
  /** What the first picture needs. Nobody draws yet, so it brings its own clock for the uploads. */
  async first(): Promise<void> {
    const f = (k: number, to: Part['to']): Part => ({ url: 'maps-2k.webp', to, band: [k, 4] }); let on = true; const pump = () => { if (!on) return; this.update(0, STRIP * 6); setTimeout(pump); }; pump();
    await Promise.all([this.fill(this.day, [{ url: 'day-2k.webp', to: 'rgb' }, { url: 'coast-4k.webp', to: 'a' }]), this.fill(this.cloud, [{ url: 'cloud-2k.webp', to: 'r' }]), this.fill(this.billow, [{ url: 'billow.webp', to: 'r' }], 1.6), this.fill(this.facts, [f(0, 'r'), f(1, 'g'), f(2, 'b'), f(3, 'a')])]); on = false;
  }
  /** The sharper picture under the home screen; it goes where the place before has its own. */
  home(): void { const c = this.close[3]; if (c.next === STRAIT) return; c.goal = 0; c.next = STRAIT; this.aim = 0; void this.window(c, STRAIT, HOME); }
  /** Everything that only makes it sharper. */
  async rest(): Promise<void> {
    await this.fill(this.ground, (['r', 'g', 'b', 'a'] as const).map((to, k) => ({ url: 'ground.webp', to, band: [k, 4] }))); if (this.low) return;
    await this.fill(this.cloud, [{ url: 'cloud-4k.webp', to: 'r' }]); await this.fill(this.day, [{ url: 'day-4k.webp', to: 'rgb' }, { url: 'coast-4k.webp', to: 'a' }]);
    if (this.high) await this.fill(this.facts, [{ url: 'nx-4k.webp', to: 'r' }, { url: 'ny-4k.webp', to: 'g' }, { url: 'night-4k.webp', to: 'b' }, { url: 'maps-2k.webp', to: 'a', band: [3, 4] }]);
  }
  /** Close-ups of this place, please. The widest one of the place before stays, the others make room. */
  want(n: number): void {
    const rows = (WINDOWS as unknown as Record<string, Row[]>)[n]; if (n === this.aim || !rows) return; this.aim = n; const c = this.close;
    if (c[3].of === n) [c[0], c[3]] = [c[3], c[0]]; else if (c[0].of && c[0].of !== n) [c[0], c[3]] = [c[3], c[0]];
    for (let i = 0; i < 3; i++) if (c[i].of !== n) { c[i].goal = 0; c[i].next = n; void this.window(c[i], n, rows.find((q) => q.km === c[i].km)); } else { c[i].goal = 1; c[i].next = n; }
  }
  private async window(c: Close, n: number, row: Row | undefined): Promise<void> {
    if (!row) return; const still = () => c.next === n, made = this.make(c.sheet, [{ url: `${row.file}-day.webp`, to: 'rgb' }, { url: `${row.file}-coast.webp`, to: 'a' }]);
    while (c.on > 0 && still()) await new Promise((ok) => setTimeout(ok, 60)); const m = await made; if (!still()) return; if (m.error) { console.warn(`[space3] ${m.error}`); return; } // gone from the picture before the new one is written over it
    const [w, s, e, nn] = row.box, D = 180 / Math.PI; c.of = 0; // opened by update() itself: a page that is being hurried along by a test does not come back here in time
    this.up.push({ sheet: c.sheet, made: m, level: m.levels.length - 1, row: 0, done: () => { if (!still()) return; c.sheet.open(); c.map.set(D / (e - w), -w / (e - w), -D / (nn - s), nn / (nn - s)); c.of = n; c.goal = 1; } });
  }
  /** Once per frame: a few strips, and the fades. */
  update(dt: number, budget = STRIP): void {
    for (const c of this.close) c.on = c.goal > c.on ? Math.min(c.goal, c.on + dt * 2) : Math.max(c.goal, c.on - dt * 3);
    let left = budget;
    while (this.up.length && left > 0) {
      const u = this.up[0], { sheet: s, made } = u, w = Math.max(1, s.w >> u.level), h = Math.max(1, s.h >> u.level), line = w * s.channels, rows = Math.min(h - u.row, Math.max(1, Math.floor(left / line))); if (rows * line > left && left < budget) break;
      s.bind(); s.put(u.level, u.row, w, rows, made.levels[u.level].subarray(u.row * line, (u.row + rows) * line)); left -= rows * line; u.row += rows;
      if (u.row >= h) { u.row = 0; if (--u.level < 0) { this.up.shift(); u.done(); } }
    }
  }
  /** Nothing on its way any more. */
  get quiet(): boolean { return !this.up.length && !this.wait.size; }
}
