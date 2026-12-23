/**
 * Copies of the picture just drawn, as bytes. Never with drawImage(): in Safari the first copy of a WebGL canvas into another canvas can bring all painting of the page to a stop
 * (after 15 seconds the browser gives up on the page's graphics and throws them away; it happened in every run, at the first big bang). This way is cheaper too: the card shrinks the
 * picture and copies it while the next frames are drawn, and we collect it when it is ready.
 */
import type { WebGLRenderer } from 'three';
import { free } from '../boot/once.ts';

/** A part of the canvas in its own pixels, from the top left corner. */
export interface Crop { x: number; y: number; w: number; h: number }
interface Pad { fb: WebGLFramebuffer; rb: WebGLRenderbuffer; w: number; h: number }

export class Snap {
  private readonly gl: WebGL2RenderingContext; private readonly pads: (Pad | undefined)[] = []; private buffer: WebGLBuffer | null = null; private room = 0;
  private due: { sync: WebGLSync; w: number; h: number; done: (i: ImageData) => void } | null = null;
  constructor(private readonly r: WebGLRenderer) { this.gl = r.getContext() as WebGL2RenderingContext; }

  private pad(i: number, w: number, h: number): Pad {
    const { gl } = this, old = this.pads[i]; if (old && old.w === w && old.h === h) return old; if (old) { gl.deleteFramebuffer(old.fb); gl.deleteRenderbuffer(old.rb); }
    const p: Pad = { fb: gl.createFramebuffer()!, rb: gl.createRenderbuffer()!, w, h }; gl.bindRenderbuffer(gl.RENDERBUFFER, p.rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h); gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, p.rb); return (this.pads[i] = p);
  }
  /** The part, w x h pixels large and with its top row first, ready to be read. More than twice as large goes in two steps, or thin lines turn to dots. */
  private shrink(c: Crop, w: number, h: number): void {
    const { gl, r } = this, H = r.domElement.height, two = c.w > w * 2 || c.h > h * 2, half = two ? this.pad(1, w * 2, h * 2) : null, to = this.pad(0, w, h); r.setRenderTarget(null);
    const blit = (from: WebGLFramebuffer | null, into: Pad, a: number, b: number, x: number, y: number, flip: boolean) => { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, into.fb); gl.blitFramebuffer(a, b, x, y, 0, flip ? into.h : 0, into.w, flip ? 0 : into.h, gl.COLOR_BUFFER_BIT, gl.LINEAR); };
    blit(null, half ?? to, c.x, H - c.y - c.h, c.x + c.w, H - c.y, !two); if (half) blit(half.fb, to, 0, 0, half.w, half.h, true); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, to.fb);
  }
  private rest(): void { const { gl } = this; gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
  private page: ImageData | null = null;
  /** What is read goes into the same bytes every time: a clip reads eight megabytes per frame, and Safari would let hundreds of those lie around. So whoever is given a picture uses it at once and does not keep it. */
  private sheet(w: number, h: number): ImageData { const P = this.page; if (P && P.width === w && P.height === h) return P; free(P?.data); return (this.page = new ImageData(w, h)); }
  /** After a clip: nothing of its size is needed again. */
  tidy(): void { const { gl } = this; this.drop(); free(this.page?.data); this.page = null; for (const p of this.pads.splice(0)) if (p) { gl.deleteFramebuffer(p.fb); gl.deleteRenderbuffer(p.rb); } }

  /** Take a copy of the picture drawn in this very task; `done` gets it a few frames later (see poll). A second one before that replaces the first. */
  take(c: Crop, w: number, h: number, done: (i: ImageData) => void): void {
    const { gl } = this, n = w * h * 4; if (gl.isContextLost()) return; this.drop();
    this.shrink(c, w, h); this.buffer ??= gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer); if (this.room !== n) { gl.bufferData(gl.PIXEL_PACK_BUFFER, n, gl.STREAM_READ); this.room = n; }
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.rest(); const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (sync) this.due = { sync, w, h, done };
  }
  /** Once per frame: is a copy ready? */
  poll(): void {
    const { gl, due: D } = this; if (!D) return; const s = gl.clientWaitSync(D.sync, 0, 0); if (s === gl.TIMEOUT_EXPIRED) return; gl.deleteSync(D.sync); this.due = null; if (s === gl.WAIT_FAILED) return;
    const p = this.sheet(D.w, D.h); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, p.data); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); D.done(p);
  }
  /** Whoever asked for a copy does not want it any more. */
  drop(): void { if (this.due) this.gl.deleteSync(this.due.sync); this.due = null; }
  /** The whole picture at once, however long the card takes. For films. */
  now(w: number, h: number): ImageData {
    const { gl } = this, V = this.r.domElement, p = this.sheet(w, h); this.shrink({ x: 0, y: 0, w: V.width, h: V.height }, w, h); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p.data); this.rest(); return p;
  }
}
