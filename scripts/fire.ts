/**
 * The fire of the game on the grey pictures of the camera harness: the real particle systems run along (no card, no textures), and what they would draw is painted as soft discs in the order, size, place and thinness it has on the
 * screen. For questions of composition: is the fire where one looks, does something stand before the wreck, how much of the picture is flame, smoke, glow. scripts/camera.ts --fire
 */
import { registerHooks } from 'node:module';
import * as THREE from 'three';
import type { Fx3 } from '../src/render/fx3/index.ts';
import type { FrameCtx } from '../src/render/module.ts';
import type { PlaceLayout, SimEvent } from '../src/types.ts';
import { BOOKS, FRAMES, ROW } from '../src/render/fx3/books.ts';
import type { Grey } from './greybox.ts';

const three = import.meta.resolve('three'), STUB = `data:text/javascript,import * as T from "${three}"; export const loadSheets = async () => { const t = new T.Texture(); return { a: t, b: t, m: t, n: t, signs: t }; };`;
/** Fonts, pictures and sounds are names of files, as they are in the bundle: whoever imports this one first can import the houses afterwards. */
registerHooks({ load: (url, ctx, next) => (/\.(woff2|png|webp|jpg|mp3|bin|wasm)(\?|$)/.test(url) ? { format: 'module', source: `export default ${JSON.stringify(url)};`, shortCircuit: true } : next(url, ctx)) });
registerHooks({ resolve: (spec, ctx, next) => (spec === './sheets.ts' && (ctx.parentURL ?? '').includes('fx3/index.ts') ? { url: STUB, shortCircuit: true, format: 'module' } : next(spec, ctx)) });
const shelf = [BOOKS.blast, BOOKS.mushroom, BOOKS.fire, BOOKS.dust, BOOKS.water], step = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** What one picture consists of: shares of the picture, 0..1. */
export interface Fire { flame: number; smoke: number; white: number }

export class Pyre {
  private constructor(private fx: Fx3) {}
  static async light(tier: string): Promise<Pyre> { const { createFx } = await import('../src/render/fx3/index.ts'); return new Pyre(await createFx({ renderer: null, quality: { tier } } as never)); }
  load(l: PlaceLayout): void { const g = this.fx.load(l); if (g) for (const _ of g as Generator<void>); this.fx.reset(); }
  run(f: FrameCtx, ev: readonly SimEvent[]): void { this.fx.onEvents?.(ev, f); this.fx.update(f); }
  /** Far to near, as the card would. */
  paint(g: Grey, cam: THREE.PerspectiveCamera): Fire {
    const mesh = this.fx.object.children[0] as THREE.Mesh, geo = mesh.geometry as THREE.InstancedBufferGeometry, A = (geo.getAttribute('a0') as THREE.InterleavedBufferAttribute).data.array as Float32Array, n = mesh.visible ? geo.instanceCount : 0, c = cam.position, up = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3(), all = g.w * g.h, out: Fire = { flame: 0, smoke: 0, white: 0 }, kind = new Uint8Array(all);
    for (let i = 0, q = 0; i < n; i++, q += 28) {
      const look = A[q + 15], size = A[q + 3], x = A[q], y = A[q + 1], z = A[q + 2], dist = Math.hypot(x - c.x, y - c.y, z - c.z), book = look < 4.5; let alpha = A[q + 11]; const heart = Math.floor(A[q + 18]) / 64, glow = A[q + 24], hot = Math.min(1, heart * 2 + glow); alpha *= step(0.16 + 0.3 * hot, 0.62 + 0.7 * hot, dist / (size * (book ? FRAMES[Math.floor(A[q + 12] + 0.5) * ROW + 6] * 2.2 : 1))); if (alpha < 0.01) continue;
      up.set(0, 1, 0).applyQuaternion(cam.quaternion); side.set(1, 0, 0).applyQuaternion(cam.quaternion); let rx = size, ry = size, ox = 0, oy = 0; if (book) { const B = shelf[look], r = (Math.floor(A[q + 12] + 0.5)) * ROW, co = A[q + 4], si = A[q + 5]; rx = FRAMES[r + 6] * size; ry = FRAMES[r + 7] * size * A[q + 6]; const lx = (FRAMES[r + 4] - 0.5) * size, ly = (FRAMES[r + 5] - (B.floor ? 0 : 0.5)) * size * A[q + 6]; ox = lx * co - ly * si; oy = lx * si + ly * co; }
      p.set(x, y, z).addScaledVector(side, ox).addScaledVector(up, oy); const f = Math.min(1.6, glow * FRAMES[(book ? Math.floor(A[q + 12] + 0.5) : 0) * ROW + 9] * 2.2 + heart * 0.9), lit = 0.35 + 0.65 * Math.min(1, A[q + 19]);
      if (book) { const fire = Math.min(1, f * 1.4), s = [A[q + 8], A[q + 9], A[q + 10]].map((v) => 255 * Math.sqrt(Math.min(1, v)) * lit); g.sprite(p.x, p.y, p.z, rx, ry, Math.atan2(A[q + 5], A[q + 4]), [s[0] + (255 - s[0]) * fire, s[1] + (90 + 150 * Math.min(1, f) - s[1]) * fire, s[2] + (20 + 90 * Math.max(0, f - 0.6) - s[2]) * fire], alpha * Math.max(0, 1 - 0.6 * A[q + 25]) * (1 - 0.35 * A[q + 26]), false, fire > 0.35 ? 1 : 2, kind); }
      else g.sprite(p.x, p.y, p.z, rx * 0.5, ry * 0.5, 0, [A[q + 8] * 60, A[q + 9] * 60, A[q + 10] * 60], alpha, true, 3, kind);
    }
    for (let i = 0; i < all; i++) if (kind[i] === 1) out.flame++; else if (kind[i] === 2) out.smoke++; else if (kind[i] === 3 && g.rgb[i * 3 + 2] > 225) out.white++; out.flame /= all; out.smoke /= all; out.white /= all; return out;
  }
}
